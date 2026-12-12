# 測試用：暫定字幕（plans/imt-lite-live-interim.md 包 2、修訂 2）。載入真的 live/whisper_worker.py：
#   - Segmenter＋真的 faster_whisper.vad.get_speech_timestamps，只把 Silero 模型換成假的（同 worker_segment_check.py：
#     每 512 樣本一窗，窗內平均絕對值 ≥ 0.25 → 語音）
#   - 主迴圈 run_loop 用假時鐘、假收件匣（依假時鐘交付訊息）、假引擎（推論＝把假時鐘往前撥）跑，攔下 emit 的每一則訊息
#   - HaasEngine.transcribe_interim 換掉 _recognize（不連網）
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
warns = []
ww.warn = lambda msg: warns.append(msg)

SR = ww.SAMPLE_RATE
BLOCK = SR // 2
T0 = 1000.0


def fake_model(padded):
    w = padded.reshape(-1, 512)
    return (np.abs(w).mean(axis=1) >= 0.25).astype(np.float32)


fvad.get_vad_model = lambda: fake_model


def vad_options():
    return fvad.VadOptions(**ww.vad_kwargs())


def build(parts):
    """parts：[('s'|'q', 秒數)]；語音樣本值單調遞增（0.3–0.8），用來檢查有沒有掉或重複。"""
    n_speech = sum(int(round(sec * SR)) for k, sec in parts if k == 's')
    ramp = (0.3 + 0.5 * np.arange(n_speech) / max(1, n_speech)).astype(np.float32)
    out, used = [], 0
    for k, sec in parts:
        n = int(round(sec * SR))
        if k == 's':
            out.append(ramp[used:used + n])
            used += n
        else:
            out.append(np.zeros(n, dtype=np.float32))
    return np.concatenate(out), ramp


def new_seg():
    return ww.Segmenter(np, fvad.get_speech_timestamps, vad_options())


def lossless(pieces, ramp):
    got = np.concatenate([p for p in pieces]) if pieces else np.zeros(0, dtype=np.float32)
    speech = got[got >= 0.25]
    return bool(len(speech) == len(ramp) and np.array_equal(speech, ramp))


# ---------------------------------------------------------------------------
# Segmenter：語段編號、peek_interim、送出時間
# ---------------------------------------------------------------------------

def seg_run(parts, peek=False):
    audio, ramp = build(parts)
    seg = new_seg()
    seg.clear(1)
    pieces, peeks, rows = [], [], []
    for i in range(0, len(audio), BLOCK):
        now = (i + BLOCK) / SR
        sent = T0 * 1000 + i * 1000 // SR          # 這一塊的 sentAt（毫秒）：音訊開頭的時間
        before = len(seg.buf)
        for p in seg.push(audio[i:i + BLOCK], i // BLOCK, now=now, sent_at=sent):
            a, s = p                                  # 照舊可以解包成 (audio, seq)
            pieces.append(a)
            rows.append({'at': round(now, 3), 'utt': p.utt, 'seq': s, 'first': p.first_at, 'last': p.last_at, 'sec': round(len(a) / SR, 3)})
        for p in seg.flush_stale(now):
            pieces.append(p[0])
            rows.append({'at': round(now, 3), 'utt': p.utt, 'seq': p[1], 'first': p.first_at, 'last': p.last_at, 'sec': round(len(p[0]) / SR, 3)})
        if peek:
            n = len(seg.buf)
            r = seg.peek_interim()
            peeks.append(None if r is None else {'at': round(now, 3), 'utt': r['utt'], 'sec': round(len(r['audio']) / SR, 3),
                                                 'first': r['firstSentAt'], 'last': r['lastSentAt'], 'kept': len(seg.buf) == n})
    return {'pieces': rows, 'peeks': peeks, 'lossless': lossless(pieces, ramp)}


segment = {}
# 一句 2.1 秒＋靜音：不 peek 與每塊都 peek → 切出的段一模一樣、不掉字；peek 不消耗緩衝；peek 的編號＝之後那段定稿的編號
plain = seg_run([('q', 0.0), ('s', 2.1), ('q', 2.0)])
peeked = seg_run([('q', 0.0), ('s', 2.1), ('q', 2.0)], peek=True)
segment['plain'] = plain
segment['peeked'] = peeked
# 兩句：編號遞增；第二句的 peek 編號＝第二段定稿
segment['two'] = seg_run([('q', 0.3), ('s', 1.6), ('q', 1.0), ('s', 1.6), ('q', 2.0)], peek=True)
# 尾端靜音（語音後 0.2 秒，還不到切句的 350 ms）→ 不做暫定；只講 0.3 秒（不到 400 ms）→ 不做
s = new_seg()
s.clear(1)
a, _ = build([('s', 1.3), ('q', 0.2)])
s.push(a, 0, now=1.5, sent_at=0)
segment['tailSilent'] = s.peek_interim() is None
s2 = new_seg()
s2.clear(1)
a, _ = build([('q', 0.2), ('s', 0.3)])
s2.push(a, 0, now=0.5, sent_at=0)
segment['tooShort'] = s2.peek_interim() is None
s3 = new_seg()
s3.clear(1)
a, _ = build([('q', 0.1), ('s', 0.4)])
s3.push(a, 0, now=0.5, sent_at=0)
segment['justLongEnough'] = s3.peek_interim() is not None
# clear() 不重設編號：清掉的進行中語段那個號碼作廢，下一段用新號
s4 = new_seg()
s4.clear(1)
first = s4.utt
s4.clear(1)
second = s4.utt
s4.clear(2)
third = s4.utt
segment['clearUtt'] = [first, second, third]
segment['consts'] = {'MIN_INTERIM_SPEECH_MS': ww.MIN_INTERIM_SPEECH_MS, 'INTERIM_TAIL_SILENCE_MS': ww.INTERIM_TAIL_SILENCE_MS,
                     'MIN_INTERIM_NEW_MS': ww.MIN_INTERIM_NEW_MS, 'MIN_INTERIM_MS': ww.MIN_INTERIM_MS, 'MAX_INTERIM_MS': ww.MAX_INTERIM_MS,
                     'INTERIM_DUTY_FACTOR': ww.INTERIM_DUTY_FACTOR, 'INTERIM_BUDGET_MS': ww.INTERIM_BUDGET_MS,
                     'INTERIM_PAUSE_MS': ww.INTERIM_PAUSE_MS, 'RAISED_MIN_INTERIM_MS': ww.RAISED_MIN_INTERIM_MS,
                     'HAAS_INTERIM_TIMEOUT_S': ww.HAAS_INTERIM_TIMEOUT_S}

# ---------------------------------------------------------------------------
# InterimPacer：間隔、預算、退避、waitedMs 統計
# ---------------------------------------------------------------------------

pacer = {}
p = ww.InterimPacer('haas')
p.done(T0, T0 + 0.03)
pacer['fast'] = [p.interval_ms(), p.ready(T0 + 0.49), p.ready(T0 + 0.5)]
p = ww.InterimPacer('whisper')
p.done(T0, T0 + 0.42)                                # 預算內（450）：420×2.5＝1050
pacer['slow'] = [p.interval_ms(), p.ready(T0 + 1.0), p.ready(T0 + 1.05)]
p = ww.InterimPacer('whisper')
ev1 = p.done(T0, T0 + 0.6)                          # 超過 Whisper 預算 450：間隔加倍（上限 1800）
iv = p.interval_ms()
ev2 = p.done(T0 + 2, T0 + 2.6)                       # 連續第二次超過 → 暫停 5 秒
pacer['budget'] = {'interval': iv, 'ev1': ev1, 'ev2': ev2, 'pausedAt': [p.ready(T0 + 2.6 + 4.9), p.ready(T0 + 2.6 + 5.0)]}
p = ww.InterimPacer('whisper')
p.done(T0, T0 + 0.6)
p.done(T0 + 2, T0 + 2.1)                             # 中間有一次沒超過 → 連續次數歸零、不暫停
ev3 = p.done(T0 + 4, T0 + 4.6)
pacer['budgetReset'] = [ev3, p.ready(T0 + 4.6 + 1.8)]
p = ww.InterimPacer('haas')
p.done(T0, T0 + 0.2)                                 # Haas 預算 150：0.2 秒＝超過 → 500×2
pacer['haasBudget'] = p.interval_ms()
p = ww.InterimPacer('whisper')
p.done(T0, T0 + 0.3)
pacer['waited'] = [p.waited_ms(T0 + 0.1), p.waited_ms(T0 - 0.5), p.waited_ms(T0 + 0.3), p.waited_ms(None)]
p = ww.InterimPacer('whisper')
raised = [p.note_final(w) for w in (0, 250, 0, 300, 0, 0, 201)]   # 最近 10 段裡第 3 段 > 200 ms → 下限提高到 1000
pacer['raise'] = {'events': raised, 'floor': p.floor}
p.done(T0, T0 + 0.1)
pacer['raisedInterval'] = p.interval_ms()

# ---------------------------------------------------------------------------
# run_loop：假時鐘＋假收件匣＋假引擎
# ---------------------------------------------------------------------------


class Clock:
    def __init__(self, t=T0):
        self.t = t

    def __call__(self):
        return self.t


class SimInbox:
    """依假時鐘交付：訊息帶 _rx（抵達時間）。empty()＝已抵達的都拿完了；get() 沒有已抵達的就把時鐘撥到下一則（等待），
    timeout 內等不到 → queue.Empty（主迴圈據此處理等待中的短段）。全部拿完回 eof。"""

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
    def __init__(self, clock, name='whisper', device='cuda', final_ms=100, interim_ms=100, fail_interim=False, on_interim=None):
        self.clock, self.name, self.device = clock, name, device
        self.final_ms, self.interim_ms, self.fail_interim, self.on_interim = final_ms, interim_ms, fail_interim, on_interim
        self.compute = None
        self.kind = 'final'
        self.calls = []
        self.fails = 0

    def _go(self, audio):
        kind, self.kind = self.kind, 'final'
        self.calls.append(kind)
        self.clock.t += (self.interim_ms if kind == 'interim' else self.final_ms) / 1000
        if kind == 'interim':
            if self.on_interim:
                self.on_interim()
            if self.fail_interim:
                raise RuntimeError('interim boom')
        return ('T%d' % len(audio), 'ja', 0.9, None, -0.3)

    def transcribe(self, audio, language=None):
        return self._go(audio)

    def transcribe_interim(self, audio):
        return self._go(audio)

    run = transcribe

    def supported(self):
        return None


_orig_interim = ww.transcribe_interim


def tagged_interim(engine, audio, language, clock=None, **kw):
    engine.kind = 'interim'
    return _orig_interim(engine, audio, language, clock, **kw) if clock is not None else _orig_interim(engine, audio, language, **kw)


ww.transcribe_interim = tagged_interim


def audio_msgs(parts, session=1, interim=True, start=T0, pre_arrived=False, extra=None):
    audio, _ = build(parts)
    pcm = (np.clip(audio, -1, 1) * 32767).astype('<i2')
    out = []
    for k, i in enumerate(range(0, len(pcm), BLOCK)):
        rx = start if pre_arrived else start + (k + 1) * 0.5
        m = {'type': 'audio', 'session': session, 'seq': k, 'sentAt': int((start + k * 0.5) * 1000),
             'pcmBase64': base64.b64encode(pcm[i:i + BLOCK].tobytes()).decode('ascii'), '_rx': rx}
        if interim:
            m['interim'] = True
        if extra:
            m.update(extra(k))
        out.append(m)
    return out


def run(msgs, engine_kw=None, floor=None, seg_hook=None):
    clock = Clock()
    emitted = []
    ww.emit = lambda o: emitted.append(dict(o, _t=round(clock.t - T0, 3)))
    eng = FakeEngine(clock, **(engine_kw or {}))
    fl = floor if floor is not None else {'s': -1}
    seg = new_seg()
    if seg_hook:
        seg_hook(seg)
    inbox = SimInbox(clock, msgs)
    try:
        ww.run_loop(inbox, eng, seg, lambda s: s <= fl['s'], None, clock)
    except SystemExit:
        pass
    return emitted, eng


def summary(emitted):
    starts = [m for m in emitted if m['type'] == 'transcribing' and m.get('interim')]
    return {
        'starts': [m['_t'] for m in starts],
        'attempts': [m['attempt'] for m in starts],
        'interims': [{k: m.get(k) for k in ('uttId', 'text', 'attempt', 'seq', 'audioMs', 'firstSentAt', 'lastSentAt')} for m in emitted if m['type'] == 'interim'],
        'done': [[m['attempt'], m['ok']] for m in emitted if m['type'] == 'interim-done'],
        'results': [{k: m.get(k) for k in ('uttId', 'waitedMs', 'seq', 'audioMs', 'firstSentAt', 'lastSentAt', 'text')} | {'_t': m['_t']} for m in emitted if m['type'] == 'result'],
        'types': [m['type'] for m in emitted],
        'backoff': [{k: v for k, v in m.items() if k != '_t'} for m in emitted if m['type'] == 'interim-backoff'],
        'errors': [m for m in emitted if m['type'] in ('error', 'fatal')],
    }


loop = {}
# 快的引擎（Haas 約 30 ms）：講話中每一塊（0.5 秒）都做一次暫定
e, _ = run(audio_msgs([('s', 4.0), ('q', 1.0)]), {'name': 'haas', 'device': 'haas', 'interim_ms': 30, 'final_ms': 30})
loop['fast'] = summary(e)
# 慢的引擎（Whisper 420 ms，還在預算 450 內）：間隔拉長到 1050 ms 以上（音訊每 0.5 秒一塊，實際間隔是 1.5 秒）
e, _ = run(audio_msgs([('s', 4.0), ('q', 1.0)]), {'interim_ms': 420, 'final_ms': 300})
loop['slow'] = summary(e)
# 收件匣有積壓（所有音訊一開始就到了）：處理到最後一塊之前都不做暫定
e, _ = run(audio_msgs([('s', 4.0)], pre_arrived=True), {'name': 'haas', 'device': 'haas', 'interim_ms': 30})
loop['backlog'] = summary(e)
loop['backlogLastSeq'] = len(audio_msgs([('s', 4.0)])) - 1
# CPU：不做暫定；音訊沒帶 interim：不做暫定（輸出沒有任何暫定訊息）
e, _ = run(audio_msgs([('s', 3.0), ('q', 1.0)]), {'device': 'cpu', 'interim_ms': 30})
loop['cpu'] = summary(e)
e, _ = run(audio_msgs([('s', 3.0), ('q', 1.0)], interim=False), {'interim_ms': 30})
loop['off'] = summary(e)
# 尾端靜音：講 1.3 秒、停 0.2 秒（還不到切句門檻）那一塊不做暫定（下一塊才切出定稿）
e, _ = run(audio_msgs([('s', 1.0), ('s', 0.3), ('q', 0.2), ('q', 1.5)]), {'name': 'haas', 'device': 'haas', 'interim_ms': 30})
loop['tail'] = summary(e)
# 暫定推論進行中收到句尾音訊：暫定 700 ms（超過預算）→ 句尾那塊在 0.5 秒時到、等到暫定結束（再 200 ms）才切出定稿 → waitedMs 200；
# 連續兩次超過預算 → 暫停 5 秒（第二句講話中也不做暫定）
e, _ = run(audio_msgs([('s', 2.5), ('q', 1.0), ('s', 3.0), ('q', 1.5)]), {'interim_ms': 700, 'final_ms': 100})
loop['waited'] = summary(e)
# 暫定失敗（例外）：送 transcribing(interim) 與 interim-done ok:false，不送 error、不算 Haas 的連續失敗；定稿照常
e, eng = run(audio_msgs([('s', 2.0), ('q', 1.0)]), {'name': 'haas', 'device': 'haas', 'interim_ms': 30, 'fail_interim': True})
loop['fail'] = summary(e)
loop['failHaasFails'] = eng.fails
# 推論期間會話被 reset（推論後發現過期）：不送 interim，但照樣送 interim-done
fl = {'s': -1}
e, _ = run(audio_msgs([('s', 2.0), ('q', 1.0)]), {'name': 'haas', 'device': 'haas', 'interim_ms': 30,
                                                     'on_interim': lambda: fl.__setitem__('s', 1)}, floor=fl)
loop['stale'] = summary(e)


# 目標繁中（plans/yakuru-live-hant-retry.md）：引擎回 zh 簡體；音訊帶 hant:true → 定稿與暫定都用 zh＋提示重轉一次、帶 hantRetry；
# 同樣的音訊不帶 hant → 沒有任何帶提示的呼叫、訊息沒有 hantRetry
class HantEngine(FakeEngine):
    def __init__(self, clock, **kw):
        super().__init__(clock, **kw)
        self.prompted = []

    def _go(self, audio):
        r = super()._go(audio)
        return ('T%d这里' % len(audio), 'zh', 0.9, None, -0.3)

    def run(self, audio, language=None, prompt=None):
        self.prompted.append([language, prompt])
        self.clock.t += 0.05
        return ('T%d這裡' % len(audio), 'zh', 1.0, None, -0.3)


def run_hant(msgs):
    clock = Clock()
    emitted = []
    ww.emit = lambda o: emitted.append(dict(o, _t=round(clock.t - T0, 3)))
    eng = HantEngine(clock, interim_ms=100, final_ms=100)
    seg = new_seg()
    try:
        ww.run_loop(SimInbox(clock, msgs), eng, seg, lambda s: s <= -1, None, clock)
    except SystemExit:
        pass
    pick = lambda t: [{k: m.get(k) for k in ('text', 'language', 'hantRetry')} | {'keys': sorted(k for k in m if k != '_t')}
                      for m in emitted if m['type'] == t]
    return {'results': pick('result'), 'interims': pick('interim'), 'prompted': eng.prompted, 'calls': eng.calls}


hant = {
    'on': run_hant(audio_msgs([('s', 2.5), ('q', 1.0)], extra=lambda k: {'hant': True})),
    'off': run_hant(audio_msgs([('s', 2.5), ('q', 1.0)])),
}
# 語段編號：同一會話裡 LAG_DROP 清空、VAD 例外清空、換會話之後，編號都繼續遞增（不重用）；同一句的暫定與定稿同號
msgs = audio_msgs([('s', 1.5), ('q', 1.0)])                                        # 第 1 句（0–2.5 秒）
lag_start = T0 + 2.5
lag = audio_msgs([('s', 1.0)], start=lag_start, extra=lambda k: {'seq': 50 + k})     # 第 2 句講到一半……
dropped = audio_msgs([('s', 0.5)], start=lag_start + 1.0, extra=lambda k: {'sentAt': 0, 'seq': 100 + k})   # 太舊的一塊 → 丟掉、清緩衝
after = audio_msgs([('s', 1.5), ('q', 1.0)], start=lag_start + 1.5, extra=lambda k: {'seq': 200 + k})      # 第 3 句
vad_err = audio_msgs([('s', 1.0)], start=lag_start + 4.0, extra=lambda k: {'seq': 300 + k})               # VAD 出錯那一塊（清緩衝）
after2 = audio_msgs([('s', 1.5), ('q', 1.0)], start=lag_start + 5.0, extra=lambda k: {'seq': 400 + k})   # 第 5 句
sess2 = audio_msgs([('s', 1.5), ('q', 1.0)], session=2, start=lag_start + 7.5, extra=lambda k: {'seq': k})  # 換會話


def hook(seg):
    orig = seg.vad
    state = {'armed': True}

    def vad(buf, opts):
        # seq 301 那一塊 push 時丟例外一次（模擬 VAD 例外 → 主迴圈清緩衝）
        if state['armed'] and getattr(seg, '_test_seq', None) == 301:
            state['armed'] = False
            raise RuntimeError('vad boom')
        return orig(buf, opts)
    seg.vad = vad
    orig_push = seg.push

    def push(audio, seq, now=None, sent_at=None):
        seg._test_seq = seq
        return orig_push(audio, seq, now=now, sent_at=sent_at)
    seg.push = push


e, _ = run(msgs + lag + dropped + after + vad_err + after2 + sess2, {'name': 'haas', 'device': 'haas', 'interim_ms': 30, 'final_ms': 30}, seg_hook=hook)
s = summary(e)
s['dropped'] = [m['seq'] for m in e if m['type'] == 'dropped']
s['interimBySession'] = [[m['session'], m['uttId'], m['seq']] for m in e if m['type'] == 'interim']
s['resultBySession'] = [[m['session'], m['uttId'], m['seq']] for m in e if m['type'] == 'result']
loop['utt'] = s

# ---------------------------------------------------------------------------
# HaasEngine.transcribe_interim：較短逾時、失敗不算連續失敗、不會 fatal
# ---------------------------------------------------------------------------
haas = {}
h = ww.HaasEngine(np, 'http://127.0.0.1:8080', 'Haas-ja-v1.0')
seen = []


def bad(audio, timeout):
    seen.append(timeout)
    raise ww.HaasError('http-500')


h._recognize = bad
outs = []
for _ in range(5):
    try:
        h.transcribe_interim(np.zeros(8000, dtype=np.float32))
        outs.append('ok')
    except SystemExit as ex:
        outs.append(['exit', ex.code])
    except Exception as ex:
        outs.append(['raise', type(ex).__name__])
haas['interimFails'] = outs
haas['fails'] = h.fails
haas['timeouts'] = seen
h._recognize = lambda audio, timeout: (seen.append(timeout), 'こんに')[1]
haas['interimOk'] = list(h.transcribe_interim(np.zeros(8000, dtype=np.float32)))
# 定稿的 transcribe 連續 3 次失敗照舊 fatal
h2 = ww.HaasEngine(np, 'http://127.0.0.1:8080', 'Haas-ja-v1.0')
h2._recognize = bad
outs = []
emitted = []
ww.emit = lambda o: emitted.append(o)
for _ in range(3):
    try:
        h2.transcribe(np.zeros(8000, dtype=np.float32))
    except SystemExit as ex:
        outs.append(['exit', ex.code])
    except Exception as ex:
        outs.append(['raise', type(ex).__name__])
haas['finalFails'] = outs
haas['finalFatal'] = [m.get('code') for m in emitted if m.get('type') == 'fatal']

sys.stdout.write(json.dumps({'segment': segment, 'pacer': pacer, 'loop': loop, 'haas': haas, 'hant': hant, 'warns': len(warns)}, ensure_ascii=False) + '\n')
