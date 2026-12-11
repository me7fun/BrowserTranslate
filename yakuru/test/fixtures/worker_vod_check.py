# 測試用：YouTube 一般影片的語音字幕（plans/imt-lite-vod-speech.md 包 1、修訂 1 的 R1／R2）。載入真的 live/whisper_worker.py：
#   - Segmenter＋真的 faster_whisper.vad.get_speech_timestamps，只把 Silero 模型換成假的（同 worker_segment_check.py：
#     每 512 樣本一窗，窗內平均絕對值 ≥ 0.25 → 語音）
#   - 每個樣本值都不同（語音 0.3–0.8 遞增、靜音 0.0001–0.0101 遞增，假 VAD 照樣當靜音）→ 切出來的段可以用樣本值反查
#     它在哪一塊的第幾個樣本，算出「真實起訖」來比對 span（容許 0 誤差）
#   - 主迴圈 run_loop 用假時鐘、假收件匣、假引擎（同 worker_interim_check.py），攔下 emit 的每一則訊息
# 結果以一行 JSON 印到 stdout，由 test/live-worker.test.js 斷言。引數：whisper_worker.py 的路徑。
import base64
import importlib.util
import json
import queue
import sys

import numpy as np
import faster_whisper.vad as fvad

spec = importlib.util.spec_from_file_location('whisper_worker', sys.argv[1])
ww = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ww)
ww.warn = lambda msg: None

SR = ww.SAMPLE_RATE
BLOCK = SR // 2
T0 = 1000.0


def fake_model(padded):
    w = padded.reshape(-1, 512)
    return (np.abs(w).mean(axis=1) >= 0.25).astype(np.float32)


fvad.get_vad_model = lambda: fake_model


def new_seg():
    return ww.Segmenter(np, fvad.get_speech_timestamps, fvad.VadOptions(**ww.vad_kwargs()))


def build(parts):
    n_s = sum(int(round(sec * SR)) for k, sec in parts if k == 's')
    n_q = sum(int(round(sec * SR)) for k, sec in parts if k == 'q')
    ramp_s = (0.3 + 0.5 * np.arange(n_s) / max(1, n_s)).astype(np.float32)
    ramp_q = (0.0001 + 0.01 * np.arange(n_q) / max(1, n_q)).astype(np.float32)
    out, us, uq = [], 0, 0
    for k, sec in parts:
        n = int(round(sec * SR))
        if k == 's':
            out.append(ramp_s[us:us + n])
            us += n
        else:
            out.append(ramp_q[uq:uq + n])
            uq += n
    return np.concatenate(out)


class Pushed:
    """送進 Segmenter 的每個樣本：值 → (seq, 塊內第幾個樣本)。"""

    def __init__(self):
        self.vals, self.seqs, self.offs = [], [], []

    def add(self, blk, seq):
        self.vals.append(blk)
        self.seqs.append(np.full(len(blk), seq))
        self.offs.append(np.arange(len(blk)))

    def where(self, v):
        vals = np.concatenate(self.vals)
        hit = np.nonzero(vals == v)[0]
        if len(hit) != 1:
            return None
        i = int(hit[0])
        return int(np.concatenate(self.seqs)[i]), int(np.concatenate(self.offs)[i])

    def truth(self, piece):
        a, b = self.where(piece[0]), self.where(piece[-1])
        if a is None or b is None:
            return None
        return {'startSeq': a[0], 'startMs': a[1] * 1000 // SR, 'endSeq': b[0], 'endMs': (b[1] + 1) * 1000 // SR}


def check(pieces, pushed):
    rows = []
    for p in pieces:
        want = pushed.truth(p[0])
        rows.append({'span': p.span, 'want': want, 'ok': want is not None and p.span == want, 'sec': round(len(p[0]) / SR, 3)})
    return {'n': len(rows), 'ok': bool(rows) and all(r['ok'] for r in rows), 'rows': rows}


def run_seg(parts, skip=(), hook=None, tail_idle=None):
    audio = build(parts)
    seg = new_seg()
    seg.clear(1)
    pushed = Pushed()
    pieces = []
    now = 0.0
    for k, i in enumerate(range(0, len(audio), BLOCK)):
        blk = audio[i:i + BLOCK]
        now = (i + BLOCK) / SR
        if k in skip:
            continue                       # 模擬 Node 端拒收這一塊（worker 看到的 seq 不連續）
        if hook:
            hook(seg, k)
        pushed.add(blk, k)
        pieces.extend(seg.push(blk, k, now=now))
        pieces.extend(seg.flush_stale(now))
    if tail_idle is not None:
        pieces.extend(seg.flush_stale(now + tail_idle))
    return check(pieces, pushed)


spans = {
    'endOfSentence': run_seg([('q', 0.3), ('s', 2.1), ('q', 2.0)]),
    'longNoPause': run_seg([('q', 0.3), ('s', 12.0), ('q', 2.0)]),
    'longWithBreath': run_seg([('q', 0.3), ('s', 3.9), ('q', 0.2), ('s', 3.0), ('q', 2.0)]),
    'shortMerge': run_seg([('q', 0.3), ('s', 0.6), ('q', 0.4), ('s', 1.5), ('q', 2.0)]),
    'shortMergeCap': run_seg([('q', 0.3), ('s', 0.6), ('q', 0.4), ('s', 4.3), ('q', 2.0)]),
    'holdStale': run_seg([('q', 0.3), ('s', 0.6), ('q', 0.6)], tail_idle=2.0),   # 短段等下一段、音訊停了 → flush_stale 單獨送
    'capTail': run_seg([('q', 0.3), ('s', 4.8), ('q', 2.0)]),
    'seqGap': run_seg([('q', 0.3), ('s', 3.0), ('q', 2.0)], skip=(3,)),
}
# clear 之後（換會話、VAD 例外、落後丟舊都走 clear）：之後切出的段照樣對到正確的塊
spans['afterClear'] = run_seg([('s', 1.0), ('s', 1.5), ('q', 1.5)], hook=lambda seg, k: seg.clear(1) if k == 2 else None)
# MAX_BUFFER_SAMPLES 截斷（正常參數下碰不到：暫時把上限調成 1 秒）
_orig_max = ww.MAX_BUFFER_SAMPLES
ww.MAX_BUFFER_SAMPLES = SR
spans['maxBuffer'] = run_seg([('q', 0.3), ('s', 4.0), ('q', 2.0)])
ww.MAX_BUFFER_SAMPLES = _orig_max


def flush_case(parts):
    audio = build(parts)
    seg = new_seg()
    seg.clear(1)
    pushed = Pushed()
    out = []
    for k, i in enumerate(range(0, len(audio), BLOCK)):
        blk = audio[i:i + BLOCK]
        pushed.add(blk, k)
        out.extend(seg.push(blk, k, now=(i + BLOCK) / SR))
    utt_before = seg.utt
    last_val = float(audio[-1])
    got = seg.flush_all()
    r = check(got, pushed)
    r.update({'before': len(out), 'bufAfter': int(len(seg.buf)), 'peek': seg.peek_interim() is None,
              'uttBefore': utt_before, 'pieceUtt': [p.utt for p in got], 'uttAfter': seg.utt,
              'endsAtBufferEnd': bool(got) and float(got[-1][0][-1]) == last_val,
              'speechIn': [int((p[0] >= 0.25).sum()) for p in got], 'base': list(seg.base_pos() or []),
              'lastChunk': [len(pushed.vals) - 1, len(pushed.vals[-1]) * 1000 // SR]})
    return r


flush = {
    'midSpeech': flush_case([('q', 0.3), ('s', 1.7)]),             # 講到一半 → 語音開頭到緩衝結尾一段
    'noSpeech': flush_case([('q', 1.0)]),                          # 沒有語音 → 只清空
    'held': flush_case([('q', 0.3), ('s', 0.4), ('q', 0.5)]),      # 短段（< 1 秒）等下一段中 → 也切出來
}


# ---------------------------------------------------------------------------
# run_loop：假時鐘＋假收件匣＋假引擎（同 worker_interim_check.py）
# ---------------------------------------------------------------------------

class Clock:
    def __init__(self, t=T0):
        self.t = t

    def __call__(self):
        return self.t


class SimInbox:
    def __init__(self, clock, msgs):
        self.clock = clock
        self.msgs = sorted(msgs, key=lambda m: m['_rx'])

    def empty(self):
        return not self.msgs or self.msgs[0]['_rx'] > self.clock.t

    def get(self, timeout=None):
        if not self.msgs:
            return {'type': 'eof'}
        m = self.msgs[0]
        if m['_rx'] > self.clock.t:
            if timeout is not None and m['_rx'] - self.clock.t > timeout:
                self.clock.t += timeout
                raise queue.Empty
            self.clock.t = m['_rx']
        return self.msgs.pop(0)


class FakeEngine:
    def __init__(self, clock, fail_final=False):
        self.clock, self.name, self.device, self.compute = clock, 'whisper', 'cuda', None
        self.fail_final = fail_final

    def transcribe(self, audio, language=None):
        self.clock.t += 0.05
        if self.fail_final:
            raise RuntimeError('boom')
        return ('T%d' % len(audio), 'ja', 0.9, None, -0.3)

    def transcribe_interim(self, audio):
        return self.transcribe(audio)

    run = transcribe

    def supported(self):
        return None


def audio_msgs(parts, start, seq0=0, session=1, extra=None, pre_arrived=False):
    audio = build(parts)
    pcm = (np.clip(audio, -1, 1) * 32767).astype('<i2')
    out = []
    for k, i in enumerate(range(0, len(pcm), BLOCK)):
        m = {'type': 'audio', 'session': session, 'seq': seq0 + k, 'sentAt': int((start + k * 0.5) * 1000),
             'pcmBase64': base64.b64encode(pcm[i:i + BLOCK].tobytes()).decode('ascii'),
             '_rx': start if pre_arrived else start + (k + 1) * 0.5}
        if extra:
            m.update(extra(k))
        out.append(m)
    return out


def run(msgs, **kw):
    clock = Clock()
    emitted = []
    ww.emit = lambda o: emitted.append(dict(o, _t=round(clock.t - T0, 3)))
    seg = new_seg()
    try:
        ww.run_loop(SimInbox(clock, msgs), FakeEngine(clock, **kw), seg, lambda s: s <= -1, None, clock)
    except SystemExit:
        pass
    return emitted


def pick(e, *types):
    return [{k: v for k, v in m.items() if k != '_t'} for m in e if m['type'] in types]


vod = lambda k: {'vod': True}
loop = {}
# 不丟舊：sentAt 很舊（落後超過 LAG_DROP_MS）的塊，一般影片照樣處理；直播照舊丟
old = lambda k: {'vod': True, 'sentAt': 0}
e = run(audio_msgs([('s', 1.5), ('q', 1.0)], T0, extra=old))
loop['lagVod'] = {'dropped': len(pick(e, 'dropped')), 'results': len(pick(e, 'result'))}
e = run(audio_msgs([('s', 1.5), ('q', 1.0)], T0, extra=lambda k: {'sentAt': 0}))
loop['lagLive'] = {'dropped': len(pick(e, 'dropped')), 'results': len(pick(e, 'result'))}

# 切斷指令排在之前的音訊後面（stdin 順序）：所有塊先到、flush 最後到 → 切出的段涵蓋到最後一塊
seg1 = lambda k: {'vod': True, 'seg': 1}
msgs = audio_msgs([('q', 0.3), ('s', 1.7)], T0, extra=seg1, pre_arrived=True)
msgs.append({'type': 'flush', 'session': 1, 'seg': 1, '_rx': T0})
e = run(msgs)
types = [m['type'] for m in e]
loop['flushOrder'] = {'results': pick(e, 'result'), 'lastAck': len(types) - 1 - types[::-1].index('ack'),
                      'resultAt': types.index('result') if 'result' in types else -1, 'nChunks': len(msgs) - 1,
                      'settled': [m['pos'] for m in pick(e, 'settled')]}

# 換段先切（R1）：新段的塊先到、沒有任何切斷指令 → 仍是兩句，span 不跨段
a = audio_msgs([('q', 0.3), ('s', 1.2)], T0, extra=lambda k: {'vod': True, 'seg': 1})
b = audio_msgs([('s', 1.5), ('q', 1.0)], T0 + 1.5, seq0=len(a), extra=lambda k: {'vod': True, 'seg': 2})
e = run(a + b)
loop['segSwitch'] = {'spans': [m['span'] for m in pick(e, 'result')], 'aSeqs': [m['seq'] for m in a], 'bSeqs': [m['seq'] for m in b]}

# flushSeg 晚到（已換段）→ 不切、不清緩衝：第二段照常講完才出一句（總共兩句）
fl = [{'type': 'flush', 'session': 1, 'seg': 1, '_rx': T0 + 2.6}]
b2 = audio_msgs([('s', 1.5), ('q', 1.0)], T0 + 1.5, seq0=len(a), extra=lambda k: {'vod': True, 'seg': 2})
e = run(a + b2 + fl)
loop['lateFlush'] = {'spans': [m['span'] for m in pick(e, 'result')], 'bSeqs': [m['seq'] for m in b2]}

# 連續三次快速換段 → 三段各自成句；最後一段靠 flush 切出
segs = []
t, seq = T0, 0
for n in (1, 2, 3):
    m = audio_msgs([('s', 1.0)], t, seq0=seq, extra=lambda k, n=n: {'vod': True, 'seg': n})
    segs.append(m)
    t += 1.0
    seq += len(m)
e = run([x for m in segs for x in m] + [{'type': 'flush', 'session': 1, 'seg': 3, '_rx': t + 0.1}])
loop['threeSegs'] = {'spans': [m['span'] for m in pick(e, 'result')], 'seqs': [[x['seq'] for x in m] for m in segs]}

# 暫停後沒有新塊：flush 把最後一句切出來；之後 settled 推到最後一塊的結尾
p = audio_msgs([('q', 0.3), ('s', 1.7)], T0, extra=seg1)
e = run(p + [{'type': 'flush', 'session': 1, 'seg': 1, '_rx': T0 + 2.2}])
loop['pauseFlush'] = {'results': len(pick(e, 'result')), 'settled': [m['pos'] for m in pick(e, 'settled')],
                      'lastSeq': p[-1]['seq'], 'types': [m['type'] for m in e]}

# 直播（不帶 vod／seg、沒有 flush）：result 的欄位只多 span；沒有 settled
e = run(audio_msgs([('s', 1.5), ('q', 1.0)], T0))
loop['liveKeys'] = sorted(pick(e, 'result')[0].keys())
loop['liveSettled'] = len(pick(e, 'settled'))
loop['transcribingSpan'] = [('span' in m) for m in pick(e, 'transcribing')]
# 辨識失敗的段：error 也帶 span
e = run(audio_msgs([('s', 1.5), ('q', 1.0)], T0, extra=vod), fail_final=True)
loop['errorSpan'] = [m.get('span') for m in pick(e, 'error')]
# 暫定：interim 帶 startSeq（語段第一塊的序號）
e = run(audio_msgs([('s', 2.5), ('q', 1.0)], T0, extra=lambda k: {'vod': True, 'interim': True}))
loop['interimStart'] = [m.get('startSeq') for m in pick(e, 'interim')]
loop['interimResultSpan'] = [m['span'] for m in pick(e, 'result')]

sys.stdout.write(json.dumps({'spans': spans, 'flush': flush, 'loop': loop}, ensure_ascii=False) + '\n')
