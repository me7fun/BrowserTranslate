# 測試用：目標繁中時「zh 而且含簡體專用字」的段重轉一次（plans/yakuru-live-hant-retry.md）。
# 載入真的 live/whisper_worker.py，用真的 Engine 配假模型（不載入 faster-whisper、不需 numpy），跑 transcribe_segment／
# transcribe_interim 的各情況，記下每次傳給模型的 language 與其他參數；結果以一行 JSON 印到 stdout，由 test/live-worker.test.js 斷言。
# 引數：whisper_worker.py 的路徑。
import importlib.util
import json
import sys

spec = importlib.util.spec_from_file_location('whisper_worker', sys.argv[1])
ww = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ww)
warns = []
ww.warn = lambda msg: warns.append(msg)
emitted = []
ww.emit = lambda o: emitted.append(o)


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
    """script：{key: (text, lang, prob, probs[, avg_logprob＝-0.5]) 或 Exception}。key＝language（None＝自動偵測），
    帶了 initial_prompt 時是 'P:' + language。每次轉文字讓假時鐘往前走：自動偵測 first_ms、帶提示 190 ms、其他 300 ms。
    fail_once：第一次呼叫丟 CUDA 錯誤（Engine.transcribe 會降級到 CPU 再轉一次）。"""

    def __init__(self, script, clock, first_ms, fail_once=False):
        self.script = script
        self.calls = []
        self.clock = clock
        self.first_ms = first_ms
        self.fail_once = fail_once
        self.supported_languages = ['en', 'zh', 'ja', 'ko', 'yue']

    def transcribe(self, audio, language=None, **kw):
        self.calls.append(dict(kw, language=language))
        if self.fail_once:
            self.fail_once = False
            raise RuntimeError('CUDA failed with error out of memory')
        prompted = kw.get('initial_prompt') is not None
        self.clock['t'] += (190 if prompted else self.first_ms if language is None else 300) / 1000.0
        r = self.script[('P:' + str(language)) if prompted else language]
        if isinstance(r, Exception):
            raise r
        text, lang, prob, probs = r[:4]
        lp = r[4] if len(r) > 4 else -0.5
        return iter([Seg(text, lp)] if text else []), Info(lang, prob, probs)


def make(script, device='cuda', first_ms=400, fail_once=False):
    clock = {'t': 0.0}
    model = FakeModel(script, clock, first_ms, fail_once)
    eng = ww.Engine(None, lambda *a, **k: model, 'x')   # 降級時 build('cpu') 拿回同一個假模型
    eng.model = model
    eng.device = device
    eng.compute = 'float16' if device == 'cuda' else 'int8'
    return eng, model, clock


def seg(script, languages=(), language=None, hant=True, **kw):
    eng, model, clock = make(script, **kw)
    extra = {'hant': True} if hant else {}
    try:
        out = ww.transcribe_segment(eng, b'audio', language, list(languages), clock=lambda: clock['t'], **extra)
    except Exception as e:
        out = {'raised': type(e).__name__}
    out['calls'] = model.calls
    out['device'] = eng.device
    return out


def interim(script, hant=True, **kw):
    eng, model, clock = make(script, **kw)
    extra = {'hant': True} if hant else {}
    out = ww.transcribe_interim(eng, b'audio', None, lambda: clock['t'], **extra)
    out['calls'] = model.calls
    out['device'] = eng.device
    return out


SIMP = ('就在这里', 'zh', 0.89, None)
HANT = ('在這裡。', 'zh', 1, None)
P = {'P:zh': HANT}
cases = {
    'used': seg({None: SIMP, **P}),
    'noSimplified': seg({None: ('就在這裡', 'zh', 0.9, None), **P}),
    'ja': seg({None: ('这个すごい', 'ja', 0.9, None), **P}),
    'en': seg({None: ('And... 那个...', 'en', 0.9, None), **P}),
    'noHant': seg({None: SIMP, **P}, hant=False),
    'noHantInterim': interim({None: SIMP, **P}, hant=False),
    'retryEmpty': seg({None: SIMP, 'P:zh': ('', 'zh', 1, None)}),
    'notFewer': seg({None: SIMP, 'P:zh': ('就在这里吧', 'zh', 1, None)}),
    'leak': seg({None: SIMP, 'P:zh': ('以下是繁體中文的句子。', 'zh', 1, None)}),
    'leakInOriginal': seg({None: ('以下是这样', 'zh', 0.9, None), 'P:zh': ('以下是這樣。', 'zh', 1, None)}),
    'retryRaises': seg({None: SIMP, 'P:zh': RuntimeError('boom')}),
    'shrunk': seg({None: ('大家好这里是今天的直播内容', 'zh', 0.9, None), 'P:zh': ('大家', 'zh', 1, None)}),
    'grown': seg({None: SIMP, 'P:zh': ('在這裡在這裡在這裡在這裡', 'zh', 1, None)}),
    'punctOneChar': seg({None: ('这', 'zh', 0.9, None), 'P:zh': ('。', 'zh', 1, None)}),
    'punctLong': seg({None: ('就在这里说话', 'zh', 0.9, None), 'P:zh': ('。。', 'zh', 1, None)}),
    'oneChar': seg({None: ('这', 'zh', 0.9, None), 'P:zh': ('這。', 'zh', 1, None)}),
    'cpu': seg({None: SIMP, **P}, device='cpu'),
    'slow': seg({None: SIMP, **P}, first_ms=3000),
    'degraded': seg({None: SIMP, **P}, fail_once=True),
    'hinted': seg({'zh': SIMP, **P}, language='zh'),
    'redetectZh': seg({None: ('random english', 'en', 0.5, [('en', 0.5), ('zh', 0.4)]), 'zh': ('找安华对不起', 'zh', 1, None),
                       'P:zh': ('找安華對不起。', 'zh', 1, None)}, languages=['zh']),
    'interimUsed': interim({None: SIMP, **P}),
    'interimDegraded': interim({None: SIMP, **P}, fail_once=True),
    'interimSlow': interim({None: SIMP, **P}, first_ms=3000),
    'count': [ww.count_simplified(t) for t in ('就在这里', '後里台', '', '这们个')],
    'consts': [ww.HANT_PROMPT, list(ww.HANT_LEAKS), ww.HANT_MAX_PRIOR_MS],
}


# Haas（name＝'haas'）就算回 zh 簡體也不重轉
class FakeHaas:
    name = 'haas'
    device = 'haas'
    compute = None

    def __init__(self):
        self.calls = []

    def transcribe(self, audio, language=None):
        self.calls.append('transcribe')
        return ('这个', 'zh', 1.0, None, None)

    def transcribe_interim(self, audio):
        self.calls.append('interim')
        return ('这个', 'zh', 1.0, None, None)

    def run(self, *a, **k):
        self.calls.append('run')
        return ('這個', 'zh', 1.0, None, None)


h = FakeHaas()
hs = ww.transcribe_segment(h, b'audio', None, [], clock=lambda: 0.0, hant=True)
hi = ww.transcribe_interim(h, b'audio', None, lambda: 0.0, hant=True)
cases['haas'] = {'calls': h.calls, 'seg': 'hantRetry' in hs, 'interim': 'hantRetry' in hi}
cases['devices'] = [m.get('device') for m in emitted if m.get('type') == 'device']
sys.stdout.write(json.dumps(cases, ensure_ascii=False) + '\n')
