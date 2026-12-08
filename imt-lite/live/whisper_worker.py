# imt-lite 直播字幕：常駐 Whisper 工作行程（由 live-whisper.js 啟動；一次只服務一個會話）。
#
# 協定：stdin／stdout 各一行一則 JSON（UTF-8）。
#   收：{"type":"audio","session":<整數>,"seq":<整數>,"sentAt":<毫秒>,"pcmBase64":"<16 kHz 單聲道 16-bit LE>","language"?:"ja"}
#       連續的短音訊塊（腳本約每 0.5–1 秒送一塊，不切句）；session 變了就換一份新的緩衝。
#       language（選填，^[a-z]{2,3}$）：切出來的段用最近一塊帶的語言轉（不帶＝自動偵測）；何時固定由 Node 端（live.js）決定。
#       {"type":"reset","session":<整數>}：丟掉這個（含更早）會話的緩衝與還沒處理的音訊。
#       {"type":"shutdown"}，或 stdin 結束：結束（結束碼 0）。
#   吐：{"type":"status","state":"loading","model":...}
#       {"type":"ready","device":"cuda"|"cpu","computeType":...,"loadMs":...}
#       {"type":"fatal","code":"WHISPER_DEPS_MISSING"|"WHISPER_MODEL_MISSING"|"WHISPER_LOAD_FAILED","reason":...}（之後以 1 結束）
#       {"type":"ack","session","seq"}：這一塊已處理（放進緩衝或丟掉）
#       {"type":"transcribing","session","seq"}：開始轉一段（Node 端以此計單段時限）
#       {"type":"result","session","seq","text","language","languageProbability","hint","audioMs","whisperMs","device"}
#       （hint＝這段轉的時候用的語言提示，沒有是 null；指定了 language 時 languageProbability 是 1，不是獨立偵測）
#       {"type":"error","session","seq","code":"WHISPER_TRANSCRIBE_ERROR"}
#       {"type":"dropped","session","seq","ms"}：落後太多，丟掉太舊的音訊
#       {"type":"device","device":"cpu","computeType":"int8"}：推論時 CUDA 出錯，已降級到 CPU（只會降一次）
#
# 切句：faster-whisper 內建的 Silero VAD（faster_whisper.vad.get_speech_timestamps；模型檔隨套件安裝，不下載）。
#   一段語音後面接到 ≥ 500 ms 靜音、或一段長過 8 秒（VadOptions.max_speech_duration_s），就把那一段切出來轉文字
#   （transcribe 用 vad_filter=False，不重複做 VAD），其餘留在緩衝；沒有語音時只留最後 0.6 秒當前置緩衝。
#   不到 1 秒的短段若與下一段間隔不到 1 秒就併進下一段一起轉；下一段遲遲不來時最晚 1.5 秒後單獨送（見 Segmenter）。
# 隱私：音訊只在記憶體（base64 → numpy），不建立任何檔案；stdout 只有協定訊息、stderr 不印辨識文字。
# 模型只讀本機快取（HF_HUB_OFFLINE=1＋local_files_only=True），缺模型回 WHISPER_MODEL_MISSING、不下載。

import base64
import gc
import glob
import json
import os
import queue
import re
import site
import sys
import threading
import time
from pathlib import Path

SAMPLE_RATE = 16000
MODELS = ('large-v3-turbo', 'large-v3', 'medium', 'small')
MAX_BLOCK_BYTES = 2 * SAMPLE_RATE * 2      # 單塊最多 2 秒
PREROLL_SAMPLES = int(0.6 * SAMPLE_RATE)   # 沒有語音時保留的尾巴（語音開頭的前置緩衝）
MAX_UTTERANCE_S = 8.0
MAX_BUFFER_SAMPLES = 30 * SAMPLE_RATE
LAG_DROP_MS = 8000                          # 音訊塊從 Node 送出到這裡處理超過這麼久就丟（落後丟舊）
SHORT_S = 1.0                               # 短段：不到這麼長的段試著併進下一段
MERGE_GAP_S = 1.0                           # 與下一段（真實）間隔不到這麼久才合併
HOLD_MAX_S = 1.5                            # 下一段遲遲不來（音訊停了）時，短段最晚等這麼久就單獨送
LANG_RE = re.compile(r'^[a-z]{2,3}$')       # 協定裡的 language（Whisper 的語言代碼）
CUDA_ERROR_RE = re.compile(r'cuda|cublas|cudnn|nvrtc|cufft|curand|gpu|out of memory', re.IGNORECASE)

# os.add_dll_directory 的回傳物件要一直留著：物件被回收時目錄就從搜尋路徑移除
_DLL_HANDLES = []
_proto = sys.stdout
_proto_lock = threading.Lock()


def emit(obj):
    line = json.dumps(obj, ensure_ascii=False)
    with _proto_lock:
        _proto.write(line + '\n')
        _proto.flush()


def warn(msg):
    # 只寫固定文字與例外類別／訊息，不寫辨識文字
    try:
        sys.stderr.write('[whisper_worker] ' + msg + '\n')
        sys.stderr.flush()
    except Exception:
        pass


def short_reason(e):
    return ('%s: %s' % (type(e).__name__, e))[:300]


def fatal(code, e):
    emit({'type': 'fatal', 'code': code, 'reason': short_reason(e) if e is not None else code})
    sys.exit(1)


def register_cuda_dlls():
    if sys.platform != 'win32':
        return
    roots = set()
    try:
        roots.update(site.getsitepackages())
    except Exception:
        pass
    roots.add(str(Path(sys.prefix) / 'Lib' / 'site-packages'))
    for root in sorted(roots):
        for d in glob.glob(os.path.join(root, 'nvidia', '*', 'bin')):
            if not os.path.isdir(d):
                continue
            try:
                _DLL_HANDLES.append(os.add_dll_directory(d))
            except OSError:
                pass
            os.environ['PATH'] = d + os.pathsep + os.environ.get('PATH', '')


def parse_args(argv):
    out = {'model': 'large-v3-turbo', 'device': 'auto'}
    i = 0
    while i < len(argv):
        if argv[i] == '--model' and i + 1 < len(argv):
            out['model'] = argv[i + 1]
            i += 2
        elif argv[i] == '--device' and i + 1 < len(argv):
            out['device'] = argv[i + 1]
            i += 2
        else:
            i += 1
    return out


class Engine:
    """WhisperModel 外包：建構＋實際推論暖機才算就緒；推論時 CUDA 出錯只降級一次到 CPU int8。"""

    def __init__(self, np, WhisperModel, path):
        self.np = np
        self.WhisperModel = WhisperModel
        self.path = path
        self.model = None
        self.device = None
        self.compute = None
        self.degraded = False

    def build(self, device):
        compute = 'float16' if device == 'cuda' else 'int8'
        self.model = None
        gc.collect()
        self.model = self.WhisperModel(self.path, device=device, compute_type=compute, local_files_only=True)
        self.device = device
        self.compute = compute

    def run(self, audio, language=None):
        segments, info = self.model.transcribe(
            audio, language=language, beam_size=1, vad_filter=False,
            condition_on_previous_text=False, no_speech_threshold=0.6,
        )
        # segments 是產生器：真正的推論（與 CUDA 錯誤）發生在這裡逐段取出時
        text = ''.join(s.text for s in segments).strip()
        return text, getattr(info, 'language', None), getattr(info, 'language_probability', None)

    def warmup(self):
        np = self.np
        tone = 0.3 * np.sin(2 * np.pi * 440 * np.arange(SAMPLE_RATE // 2) / SAMPLE_RATE)
        audio = np.concatenate([np.zeros(SAMPLE_RATE), tone]).astype(np.float32)
        self.run(audio)

    def load(self, pref):
        if pref in ('auto', 'cuda'):
            try:
                self.build('cuda')
                self.warmup()
                return
            except Exception as e:
                if pref == 'cuda':
                    raise
                warn('CUDA 無法使用，改用 CPU：' + short_reason(e))
                self.degraded = True
        self.build('cpu')
        self.warmup()

    def transcribe(self, audio, language=None):
        try:
            return self.run(audio, language)
        except Exception as e:
            if self.device != 'cuda' or self.degraded or not CUDA_ERROR_RE.search(str(e) + type(e).__name__):
                raise
            warn('推論時 CUDA 出錯，降級到 CPU：' + short_reason(e))
            self.degraded = True
            try:
                self.build('cpu')
            except Exception as e2:
                # CPU 也建不起來：不留一個 ready 但不能用的 worker，回報後結束，交給 Node 端處理
                fatal('WHISPER_LOAD_FAILED', e2)
            emit({'type': 'device', 'device': self.device, 'computeType': self.compute})
            return self.run(audio, language)


class Segmenter:
    """一個會話的滾動緩衝＋Silero VAD 切句。push() 回傳切好的 [(audio, seq)]。
    短段合併：不到 SHORT_S 秒的段，若和下一段（真實）間隔不到 MERGE_GAP_S 秒就併進下一段一起轉；
    確定沒有下一段（後面靜音已滿 MERGE_GAP_S）就單獨送；音訊停了（暫停）時 flush_stale() 最晚 HOLD_MAX_S 秒後單獨送。"""

    def __init__(self, np, get_speech_timestamps, vad_options):
        self.np = np
        self.vad = get_speech_timestamps
        self.opts = vad_options
        self.pad = int(SAMPLE_RATE * getattr(vad_options, 'speech_pad_ms', 0) / 1000)
        self.session = None
        self.buf = np.zeros(0, dtype=np.float32)
        self.hold_since = None   # 正在等「下一段」的短段從何時開始等（下一段已開始講時為 None，不逾時）
        self.hold_end = 0        # 等待中的短段在 buf 裡的結尾（buf 已裁到短段開頭）
        self.hold_seq = None

    def clear(self, session=None):
        self.session = session
        self.buf = self.np.zeros(0, dtype=self.np.float32)
        self.hold_since = None

    def flush_stale(self, now):
        """音訊停了太久時，把等待中的短段單獨送出。"""
        if self.hold_since is None or now - self.hold_since < HOLD_MAX_S:
            return []
        piece = self.buf[:self.hold_end]
        self.buf = self.buf[self.hold_end:]
        self.hold_since = None
        return [(piece, self.hold_seq)] if len(piece) else []

    def push(self, audio, seq, now=None):
        np = self.np
        if now is None:
            now = time.time()
        self.buf = np.concatenate([self.buf, audio])
        out = []
        max_utt = int(MAX_UTTERANCE_S * SAMPLE_RATE)
        short = int(SHORT_S * SAMPLE_RATE)
        merge_gap = int(MERGE_GAP_S * SAMPLE_RATE)
        while len(self.buf) >= 512:
            n = len(self.buf)
            spans = self.vad(self.buf, self.opts)
            if not spans:
                self.hold_since = None
                if n > PREROLL_SAMPLES:
                    self.buf = self.buf[n - PREROLL_SAMPLES:]
                break
            s0 = spans[0]
            start, end = int(s0['start']), int(s0['end'])
            if end < n and end - start < short:   # 結束了但很短：看能不能併進下一段
                nxt = spans[1] if len(spans) > 1 else None
                nend = int(nxt['end']) if nxt is not None else 0
                if nxt is not None and int(nxt['start']) - end + 2 * self.pad < merge_gap and (
                        (nend < n and nend - start <= max_utt) or (nend >= n and n - start < max_utt)):
                    if nend < n:                  # 下一段也結束了、合起來不超過上限：一起送
                        self.hold_since = None
                        out.append((self.buf[start:nend], seq))
                        self.buf = self.buf[nend:]
                        continue
                    self.hold_since = None        # 下一段正在講：等它講完（不逾時）
                    self.buf = self.buf[start:]
                    break
                if nxt is None and n - end + self.pad < merge_gap and (
                        self.hold_since is None or now - self.hold_since < HOLD_MAX_S):
                    if self.hold_since is None:   # 還不確定有沒有下一段：先等
                        self.hold_since = now
                    self.buf = self.buf[start:]
                    self.hold_end = end - start
                    self.hold_seq = seq
                    break
                # 間隔太大／合起來會超過 8 秒上限（在兩段之間切開，不硬切句尾）／確定沒有下一段／等太久：單獨送
                self.hold_since = None
                out.append((self.buf[start:end], seq))
                self.buf = self.buf[end:]
                continue
            if end < n:                       # 後面已接到足夠的靜音（或因長度上限被切開）：這段結束了
                self.hold_since = None
                out.append((self.buf[start:end], seq))
                self.buf = self.buf[end:]
                continue
            if n - start >= max_utt:          # 還在講但已經太長：先切 8 秒
                out.append((self.buf[start:start + max_utt], seq))
                self.buf = self.buf[start + max_utt:]
                continue
            if start > 0:
                self.buf = self.buf[start:]   # 丟掉語音前的靜音（start 已含前置留白）
            break
        if len(self.buf) > MAX_BUFFER_SAMPLES:
            self.buf = self.buf[len(self.buf) - MAX_BUFFER_SAMPLES:]
        return out


def main():
    try:
        sys.stdin.reconfigure(encoding='utf-8')
        sys.stdout.reconfigure(encoding='utf-8', newline='\n')
    except Exception:
        pass
    global _proto
    _proto = sys.stdout
    sys.stdout = sys.stderr  # 第三方套件的 print 不准混進協定

    args = parse_args(sys.argv[1:])
    model_name = args['model']
    emit({'type': 'status', 'state': 'loading', 'model': model_name})
    if model_name not in MODELS:
        fatal('WHISPER_LOAD_FAILED', ValueError('不支援的模型'))

    os.environ['HF_HUB_OFFLINE'] = '1'
    os.environ['HF_HUB_DISABLE_TELEMETRY'] = '1'
    register_cuda_dlls()
    try:
        import numpy as np
        from faster_whisper import WhisperModel
        from faster_whisper.utils import download_model
        from faster_whisper.vad import VadOptions, get_speech_timestamps
    except Exception as e:
        fatal('WHISPER_DEPS_MISSING', e)

    t0 = time.time()
    try:
        model_path = download_model(model_name, local_files_only=True)
    except Exception as e:
        fatal('WHISPER_MODEL_MISSING', e)

    vad_options = VadOptions(
        threshold=0.5, min_speech_duration_ms=250, max_speech_duration_s=MAX_UTTERANCE_S,
        min_silence_duration_ms=500, speech_pad_ms=200,
    )
    try:
        get_speech_timestamps(np.zeros(SAMPLE_RATE, dtype=np.float32), vad_options)  # 載入 Silero（需要 onnxruntime）
    except Exception as e:
        fatal('WHISPER_DEPS_MISSING', e)

    engine = Engine(np, WhisperModel, model_path)
    try:
        engine.load(args['device'])
    except Exception as e:
        fatal('WHISPER_LOAD_FAILED', e)
    emit({'type': 'ready', 'device': engine.device, 'computeType': engine.compute,
          'loadMs': int((time.time() - t0) * 1000)})

    inbox = queue.Queue()
    floor = {'session': -1}   # session ≤ 這個值的音訊一律丟掉（reset 一到就生效，不必排隊）
    floor_lock = threading.Lock()

    def reader():
        try:
            for raw in sys.stdin:
                line = raw.strip()
                if not line:
                    continue
                try:
                    msg = json.loads(line)
                except Exception:
                    continue
                if not isinstance(msg, dict):
                    continue
                if msg.get('type') == 'reset' and isinstance(msg.get('session'), int):
                    with floor_lock:
                        floor['session'] = max(floor['session'], msg['session'])
                inbox.put(msg)
        finally:
            inbox.put({'type': 'eof'})

    threading.Thread(target=reader, daemon=True).start()

    def stale(session):
        with floor_lock:
            return session <= floor['session']

    seg = Segmenter(np, get_speech_timestamps, vad_options)
    lagging = False
    cur_lang = None   # 這個會話最近一塊音訊帶的 language（None＝自動偵測）

    def transcribe_pieces(session, pieces, language):
        for piece, piece_seq in pieces:
            if stale(session):
                break
            emit({'type': 'transcribing', 'session': session, 'seq': piece_seq})
            t1 = time.time()
            try:
                text, lang, prob = engine.transcribe(piece, language)
            except Exception as e:
                warn('轉文字失敗：' + type(e).__name__)
                emit({'type': 'error', 'session': session, 'seq': piece_seq, 'code': 'WHISPER_TRANSCRIBE_ERROR'})
                continue
            emit({'type': 'result', 'session': session, 'seq': piece_seq, 'text': text, 'language': lang,
                  'languageProbability': round(float(prob), 3) if isinstance(prob, (int, float)) else None,
                  'hint': language,
                  'audioMs': int(len(piece) * 1000 / SAMPLE_RATE), 'whisperMs': int((time.time() - t1) * 1000),
                  'device': engine.device})

    while True:
        try:
            msg = inbox.get(timeout=0.25)
        except queue.Empty:
            # 音訊停了：等待中的短段最晚 HOLD_MAX_S 秒後單獨送
            if seg.session is not None and not stale(seg.session):
                transcribe_pieces(seg.session, seg.flush_stale(time.time()), cur_lang)
            continue
        kind = msg.get('type')
        if kind in ('eof', 'shutdown'):
            break
        if kind == 'reset':
            if seg.session is not None and stale(seg.session):
                seg.clear()
            continue
        if kind != 'audio':
            continue
        session, seq = msg.get('session'), msg.get('seq')
        if not isinstance(session, int) or not isinstance(seq, int):
            continue
        if stale(session):
            emit({'type': 'ack', 'session': session, 'seq': seq})
            continue
        try:
            raw = base64.b64decode(msg.get('pcmBase64') or '', validate=True)
        except Exception:
            raw = b''
        if len(raw) == 0 or len(raw) % 2 or len(raw) > MAX_BLOCK_BYTES:
            emit({'type': 'ack', 'session': session, 'seq': seq})
            continue
        if seg.session != session:
            seg.clear(session)
            lagging = False
        lang = msg.get('language')
        cur_lang = lang if isinstance(lang, str) and LANG_RE.match(lang) else None
        sent_at = msg.get('sentAt')
        if isinstance(sent_at, (int, float)) and time.time() * 1000 - sent_at > LAG_DROP_MS:
            # 落後丟舊：太舊的音訊直接丟，緩衝也清掉（接不起來了）
            emit({'type': 'dropped', 'session': session, 'seq': seq, 'ms': len(raw) // 2 * 1000 // SAMPLE_RATE})
            if not lagging:
                seg.clear(session)
                lagging = True
            emit({'type': 'ack', 'session': session, 'seq': seq})
            continue
        lagging = False
        audio = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
        try:
            pieces = seg.push(audio, seq)
        except Exception as e:
            warn('VAD 失敗：' + short_reason(e))
            seg.clear(session)
            pieces = []
        emit({'type': 'ack', 'session': session, 'seq': seq})
        transcribe_pieces(session, pieces, cur_lang)
    sys.exit(0)


if __name__ == '__main__':
    main()
