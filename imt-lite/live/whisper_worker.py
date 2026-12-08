# imt-lite 直播字幕：常駐 Whisper 工作行程（由 live-whisper.js 啟動；一次只服務一個會話）。
#
# 協定：stdin／stdout 各一行一則 JSON（UTF-8）。
#   收：{"type":"audio","session":<整數>,"seq":<整數>,"sentAt":<毫秒>,"pcmBase64":"<16 kHz 單聲道 16-bit LE>"}
#       連續的短音訊塊（腳本約每 0.5–1 秒送一塊，不切句）；session 變了就換一份新的緩衝。
#       {"type":"reset","session":<整數>}：丟掉這個（含更早）會話的緩衝與還沒處理的音訊。
#       {"type":"shutdown"}，或 stdin 結束：結束（結束碼 0）。
#   吐：{"type":"status","state":"loading","model":...}
#       {"type":"ready","device":"cuda"|"cpu","computeType":...,"loadMs":...}
#       {"type":"fatal","code":"WHISPER_DEPS_MISSING"|"WHISPER_MODEL_MISSING"|"WHISPER_LOAD_FAILED","reason":...}（之後以 1 結束）
#       {"type":"ack","session","seq"}：這一塊已處理（放進緩衝或丟掉）
#       {"type":"transcribing","session","seq"}：開始轉一段（Node 端以此計單段時限）
#       {"type":"result","session","seq","text","language","audioMs","whisperMs","device"}
#       {"type":"error","session","seq","code":"WHISPER_TRANSCRIBE_ERROR"}
#       {"type":"dropped","session","seq","ms"}：落後太多，丟掉太舊的音訊
#       {"type":"device","device":"cpu","computeType":"int8"}：推論時 CUDA 出錯，已降級到 CPU（只會降一次）
#
# 切句：faster-whisper 內建的 Silero VAD（faster_whisper.vad.get_speech_timestamps；模型檔隨套件安裝，不下載）。
#   一段語音後面接到 ≥ 500 ms 靜音、或一段長過 8 秒（VadOptions.max_speech_duration_s），就把那一段切出來轉文字
#   （transcribe 用 vad_filter=False，不重複做 VAD），其餘留在緩衝；沒有語音時只留最後 0.6 秒當前置緩衝。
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
        return text, getattr(info, 'language', None)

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
    """一個會話的滾動緩衝＋Silero VAD 切句。push() 回傳切好的 [(audio, seq)]。"""

    def __init__(self, np, get_speech_timestamps, vad_options):
        self.np = np
        self.vad = get_speech_timestamps
        self.opts = vad_options
        self.session = None
        self.buf = np.zeros(0, dtype=np.float32)

    def clear(self, session=None):
        self.session = session
        self.buf = self.np.zeros(0, dtype=self.np.float32)

    def push(self, audio, seq):
        np = self.np
        self.buf = np.concatenate([self.buf, audio])
        out = []
        max_utt = int(MAX_UTTERANCE_S * SAMPLE_RATE)
        while len(self.buf) >= 512:
            n = len(self.buf)
            spans = self.vad(self.buf, self.opts)
            if not spans:
                if n > PREROLL_SAMPLES:
                    self.buf = self.buf[n - PREROLL_SAMPLES:]
                break
            s0 = spans[0]
            start, end = int(s0['start']), int(s0['end'])
            if end < n:                       # 後面已接到足夠的靜音（或因長度上限被切開）：這段結束了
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
    while True:
        msg = inbox.get()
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
        for piece, piece_seq in pieces:
            if stale(session):
                break
            emit({'type': 'transcribing', 'session': session, 'seq': piece_seq})
            t1 = time.time()
            try:
                text, language = engine.transcribe(piece)
            except Exception as e:
                warn('轉文字失敗：' + type(e).__name__)
                emit({'type': 'error', 'session': session, 'seq': piece_seq, 'code': 'WHISPER_TRANSCRIBE_ERROR'})
                continue
            emit({'type': 'result', 'session': session, 'seq': piece_seq, 'text': text, 'language': language,
                  'audioMs': int(len(piece) * 1000 / SAMPLE_RATE), 'whisperMs': int((time.time() - t1) * 1000),
                  'device': engine.device})
    sys.exit(0)


if __name__ == '__main__':
    main()
