# 測試用：載入真的 live/whisper_worker.py 的 Segmenter 與真的 faster_whisper.vad.get_speech_timestamps（切段邏輯照真的跑），
# 只把 Silero 模型換成假的（每 512 樣本一窗：窗內平均絕對值 ≥ 0.25 → 機率 1，否則 0），用合成訊號＋模擬時鐘
# 每 0.5 秒 push 一塊。結果以一行 JSON 印到 stdout，由 test/live-worker.test.js 斷言。引數：whisper_worker.py 的路徑。
import importlib.util
import json
import sys

import numpy as np
import faster_whisper.vad as fvad

spec = importlib.util.spec_from_file_location('whisper_worker', sys.argv[1])
ww = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ww)
ww.warn = lambda msg: None

SR = ww.SAMPLE_RATE
BLOCK = SR // 2


def fake_model(padded):
    w = padded.reshape(-1, 512)
    return (np.abs(w).mean(axis=1) >= 0.25).astype(np.float32)


fvad.get_vad_model = lambda: fake_model


def vad_options():
    kw = ww.vad_kwargs() if hasattr(ww, 'vad_kwargs') else dict(
        threshold=0.5, min_speech_duration_ms=250, max_speech_duration_s=ww.MAX_UTTERANCE_S,
        min_silence_duration_ms=500, speech_pad_ms=200)
    return fvad.VadOptions(**kw)


def build(parts):
    """parts：[('s'|'q', 秒數)]；語音樣本值單調遞增且各不相同（0.3–0.8），用來檢查有沒有掉或重複。"""
    n_speech = sum(int(round(sec * SR)) for k, sec in parts if k == 's')
    ramp = (0.3 + 0.5 * np.arange(n_speech) / max(1, n_speech)).astype(np.float32)
    out, used, ends, t = [], 0, [], 0
    for k, sec in parts:
        n = int(round(sec * SR))
        if k == 's':
            out.append(ramp[used:used + n])
            used += n
            ends.append((t + n) / SR)
        else:
            out.append(np.zeros(n, dtype=np.float32))
        t += n
    return np.concatenate(out), ramp, ends


def run(parts):
    audio, ramp, ends = build(parts)
    seg = ww.Segmenter(np, fvad.get_speech_timestamps, vad_options())
    pieces = []
    for i in range(0, len(audio), BLOCK):
        now = (i + BLOCK) / SR                  # 模擬時鐘＝這塊送完時的音訊時間
        for p, _ in seg.push(audio[i:i + BLOCK], i // BLOCK, now=now):
            pieces.append((p, now))
        for p, _ in seg.flush_stale(now):
            pieces.append((p, now))
    got = np.concatenate([p for p, _ in pieces]) if pieces else np.zeros(0, dtype=np.float32)
    speech = got[got >= 0.25]
    return {
        'speechEnds': [round(e, 3) for e in ends],
        'pieces': [{'sec': round(len(p) / SR, 3), 'at': round(at, 3),
                    'first': float(p[p >= 0.25][0]) if (p >= 0.25).any() else None,
                    'last': float(p[p >= 0.25][-1]) if (p >= 0.25).any() else None} for p, at in pieces],
        'lossless': bool(len(speech) == len(ramp) and np.array_equal(speech, ramp)),
        'speechSamples': [int(len(speech)), int(len(ramp))],
        'ramp': [float(ramp[0]), float(ramp[-1])],
    }


cases = {
    'consts': {'MIN_SILENCE_MS': getattr(ww, 'MIN_SILENCE_MS', None), 'MAX_UTTERANCE_S': ww.MAX_UTTERANCE_S,
               'vad': ww.vad_kwargs() if hasattr(ww, 'vad_kwargs') else None},
    # 一句 2.1 秒講完接靜音：靜音 ≥ 350 ms（＋留白）就切 → 2.5 秒那一塊送完時就出段（500 ms 要等到 3.0 秒）
    'endOfSentence': run([('q', 0.0), ('s', 2.1), ('q', 2.0)]),
    # 連續 12 秒沒停頓：每段 ≤ 5 秒、全部接起來不掉不重複
    'longNoPause': run([('q', 0.3), ('s', 12.0), ('q', 2.0)]),
    # 長句中間有 200 ms 小停頓（不到靜音門檻；Silero 到上限時會找 ≥ 98 ms 的停頓）：在小停頓切，不切在語音中間
    'longWithBreath': run([('q', 0.3), ('s', 3.9), ('q', 0.2), ('s', 3.0), ('q', 2.0)]),
    # 短段合併照舊：0.6 秒＋0.4 秒間隔＋1.5 秒 → 一段
    'shortMerge': run([('q', 0.3), ('s', 0.6), ('q', 0.4), ('s', 1.5), ('q', 2.0)]),
    # 短段＋下一段合起來超過 5 秒上限 → 各自送（在兩段之間切）
    'shortMergeCap': run([('q', 0.3), ('s', 0.6), ('q', 0.4), ('s', 4.3), ('q', 2.0)]),
    # 到上限切開後只剩不到 250 ms（Silero 的 min_speech_duration）就接靜音：尾巴不能被當成雜訊丟掉
    'capTail': {str(sec): run([('q', 0.3), ('s', sec), ('q', 2.0)]) for sec in (4.8, 4.85, 9.4)},
    # 尾巴之後 0.5 秒又開口：尾巴併進下一段（短段合併），也不掉
    'capTailThenSpeech': run([('q', 0.3), ('s', 4.8), ('q', 0.5), ('s', 1.5), ('q', 2.0)]),
    # 一般句子結束後的極短雜訊（< 250 ms）照舊不出段
    'blipAfterSentence': run([('q', 0.3), ('s', 2.0), ('q', 0.6), ('s', 0.1), ('q', 2.0)]),
    # 靠靜音結束、但長度接近上限的句子（加留白後 ≥ Silero 上限）之後的極短雜訊：也照舊不出段
    'blipAfterLongSentence': {str(g): run([('q', 0.3), ('s', 4.3), ('q', g), ('s', 0.1), ('q', 2.0)]) for g in (0.4, 0.45, 0.5, 0.6)},
    # Codex#1：Silero 到上限時切在較早的小停頓（第一段比上限短），剩下最後一個短字（240 ms）＋靜音：不能被當太短丟掉
    'capEarlyPause': {'%s+%s+%s' % (a, g, b): run([('q', 0.3), ('s', a), ('q', g), ('s', b), ('q', 2.0)])
                      for a, g, b in ((4.05, 0.18, 0.24), (4.0, 0.26, 0.2), (4.1, 0.22, 0.16))},
    # Codex#2：靠靜音結束的長句（4.45 秒）之後 530 ms 的孤立雜訊（100 ms）：不是接續，照舊不出段
    'isolatedNoise': run([('q', 0.25), ('s', 4.45), ('q', 0.53), ('s', 0.1), ('q', 2.0)]),
}
sys.stdout.write(json.dumps(cases, ensure_ascii=False) + '\n')
