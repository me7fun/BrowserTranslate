# 測試用：載入真的 live/whisper_worker.py，用假模型（不載入 faster-whisper、不需 numpy）跑重轉規則的各情況，
# 結果以一行 JSON 印到 stdout，由 test/live-worker.test.js 斷言。引數：whisper_worker.py 的路徑。
import importlib.util
import json
import sys

spec = importlib.util.spec_from_file_location('whisper_worker', sys.argv[1])
ww = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ww)
ww.warn = lambda msg: None  # 不往 stderr 寫


class Seg:
    def __init__(self, text, lp):
        self.text = text
        self.avg_logprob = lp
        self.tokens = [0] * max(1, len(text))


class Info:
    def __init__(self, language, prob, probs):
        self.language = language
        self.language_probability = prob
        self.all_language_probs = probs


class FakeModel:
    """script：{language 參數（None＝自動偵測）: (text, lang, prob, probs[, avg_logprob＝-0.5]) 或 Exception}。
    每次轉文字讓假時鐘往前走：自動偵測 first_ms、指定語言 300 ms。"""

    def __init__(self, script, supported, clock, first_ms):
        self.script = script
        self.calls = []
        self.clock = clock
        self.first_ms = first_ms
        if supported is not None:
            self.supported_languages = supported

    def transcribe(self, audio, language=None, **kw):
        self.calls.append(language)
        self.clock['t'] += (self.first_ms if language is None else 300) / 1000.0
        r = self.script[language]
        if isinstance(r, Exception):
            raise r
        text, lang, prob, probs = r[:4]
        lp = r[4] if len(r) > 4 else -0.5
        return iter([Seg(text, lp)] if text else []), Info(lang, prob, probs)


def run(script, languages, language=None, device='cuda', supported=('en', 'zh', 'ja', 'ko', 'yue'), first_ms=400):
    clock = {'t': 0.0}
    model = FakeModel(script, list(supported) if supported is not None else None, clock, first_ms)
    eng = ww.Engine(None, None, 'x')
    eng.model = model
    eng.device = device
    try:
        out = ww.transcribe_segment(eng, b'audio', language, languages, clock=lambda: clock['t'])
    except Exception as e:
        out = {'raised': type(e).__name__}
    out['calls'] = model.calls
    return out


EN_LOW = ('random english words', 'en', 0.5, [('en', 0.5), ('zh', 0.4), ('ja', 0.05)])
ZH = ('大家好歡迎來到直播', 'zh', 1, None)
cases = {
    'redetect': run({None: EN_LOW, 'zh': ZH}, ['zh']),
    'confidentOther': run({None: ('こんにちは', 'ja', 0.95, [('ja', 0.95), ('zh', 0.03)])}, ['zh']),
    'noList': run({None: EN_LOW}, []),
    'inList': run({None: ('嗯', 'zh', 0.3, [('zh', 0.3), ('en', 0.2)])}, ['zh']),
    'retryRaises': run({None: EN_LOW, 'zh': RuntimeError('boom')}, ['zh']),
    'retryEmpty': run({None: EN_LOW, 'zh': ('', 'zh', 1, None)}, ['zh']),
    'slowFirst': run({None: EN_LOW, 'zh': ZH}, ['zh'], first_ms=3500),
    'cpu': run({None: EN_LOW, 'zh': ZH}, ['zh'], device='cpu'),
    'unsupported': run({None: EN_LOW, 'yue': ZH}, ['yue'], supported=('en', 'zh', 'ja')),
    'noProbs': run({None: ('hmm', 'en', 0.4, None), 'ko': ('안녕', 'ko', 1, None)}, ['ko', 'zh']),
    'bestInList': run({None: ('hmm', 'en', 0.4, [('en', 0.4), ('zh', 0.3), ('ja', 0.1)]), 'zh': ZH}, ['ja', 'zh']),
    'hinted': run({'ja': ('hello', 'ja', 1, None)}, ['zh'], language='ja'),
    'emptyFirst': run({None: ('', 'en', 0.3, [('en', 0.3), ('zh', 0.2)]), 'zh': ZH}, ['zh']),
    'firstRaises': run({None: RuntimeError('x')}, ['zh']),
    # Codex#2：重轉要有正面證據——標籤語言在第一次偵測的機率 ≥ MIN_TAG_PROB、重轉的 avg_logprob 不比第一次差超過 LOGPROB_DELTA
    'noisySame': run({None: ('okay hot', 'en', 0.54, [('en', 0.54), ('zh', 0.17)], -0.90), 'zh': ('OK吧', 'zh', 1, None, -0.68)}, ['zh']),
    'noisySameSlightlyWorse': run({None: ('okay', 'en', 0.63, [('en', 0.63), ('zh', 0.31)], -0.95), 'zh': ('OK吧', 'zh', 1, None, -1.02)}, ['zh']),
    'otherLangLowTag': run({None: ('すごいですね', 'ja', 0.51, [('ja', 0.51), ('ko', 0.2), ('zh', 0.03)], -0.2), 'zh': ('很棒', 'zh', 1, None, -0.1)}, ['zh']),
    'logprobWorse': run({None: ('すごいですね', 'en', 0.5, [('en', 0.5), ('zh', 0.3)], -0.6), 'zh': ('不容易的', 'zh', 1, None, -1.1)}, ['zh']),
    'parse': ww.parse_languages(['zh', 'zh', 'EN', '../x', 3, 'ja', 'ko', 'en']),
    'parseBad': [ww.parse_languages(v) for v in (None, 'zh', {'a': 1})],
    'threshold': [ww.OVERRIDE_BELOW, ww.REDETECT_MAX_FIRST_MS],
    'evidence': [getattr(ww, 'MIN_TAG_PROB', None), getattr(ww, 'LOGPROB_DELTA', None)],
}
sys.stdout.write(json.dumps(cases, ensure_ascii=False) + '\n')
