# -*- coding: utf-8 -*-
"""條漫（長圖切段、韓文、貼邊的字）的案例，給 test/manga-local-webtoon.test.js 跑（plans/yakuru-webtoon.md）。
python -I -B manga_local_webtoon_cases.py <案例名>；stdout 印一行 JSON。不要 torch、不要模型：找字與讀字都是假的，圖用程式畫。
"""
import base64
import hashlib
import importlib.util
import io
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
RENDER = os.path.join(HERE, '..', 'render')
sys.path[:0] = [HERE, RENDER]

import numpy as np  # noqa: E402
from PIL import Image  # noqa: E402

import manga_local_cases as K  # noqa: E402
from mangalocal import boxes as B  # noqa: E402
from mangalocal import classify as C  # noqa: E402
from mangalocal import ocr as O  # noqa: E402


def load(name):
    spec = importlib.util.spec_from_file_location(name + '_under_test', os.path.join(RENDER, name + '.py'))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


W = load('manga_local_worker')


def png_b64(img):
    buf = io.BytesIO()
    Image.fromarray(img).save(buf, format='PNG', compress_level=1)
    return base64.b64encode(buf.getvalue()).decode('ascii')


def noise(w, h, bands=()):
    """整張都是雜訊（找不到空白）；bands 裡的列塗白。"""
    img = np.random.default_rng(7).integers(0, 256, (h, w, 3), dtype=np.uint8)
    for a, b in bands:
        img[a:b] = 255
    return img


class StripDetector:
    """假的找字：truth 是整張圖座標的框；第 n 次呼叫看到第 n 段，回落在那段裡的部分（被切到的框會貼著切線）。
    off：每段的框各偏幾 px [(上緣, 下緣), …]，模擬兩段回的座標有誤差。"""

    def __init__(self, parts, page=(), tiles=(), bubbles=(), off=None):
        self.parts, self.truth, self.sizes, self.off = parts, {'page': page, 'tiles': tiles, 'bubbles': bubbles}, [], off

    def detect(self, rgb):
        y0, y1 = self.parts[len(self.sizes)]
        dt, db = self.off[len(self.sizes) % len(self.off)] if self.off else (0, 0)
        self.sizes.append(list(rgb.shape[:2]))
        out = {'ms': {'page': 1, 'tiles': 1}}
        for key, boxes in self.truth.items():
            out[key] = []
            for x1, t, x2, b in boxes:
                t, b = max(t, y0) - y0, min(b, y1) - y0
                if b - t >= 12:
                    t, b = max(0, t + dt), min(y1 - y0, b + db)
                    out[key].append({'box': [float(x1), float(t), float(x2), float(b)], 'cls': 'text_bubble', 'score': 0.9})
        return out


class Reader:
    def __init__(self, texts, conf=0.9):
        self.texts, self.conf = texts, conf

    def read_batch(self, crops):
        texts = self.texts if isinstance(self.texts, list) else [self.texts] * len(crops)
        return [dict({'raw': '', 'conf': self.conf, 'hitLimit': False}, **(t if isinstance(t, dict) else {'text': t})) for t in texts]


class Models:
    device = 'cpu'

    def __init__(self, detector, texts, reader_name='paddle', conf=0.9):
        self.detector, self.reader, self.reader_name, self.want_reader = detector, Reader(texts, conf), reader_name, reader_name


def analyze(img, detector, texts, gate=None, **kw):
    h, w = img.shape[:2]
    req = {'imageBase64': png_b64(img), 'mediaType': 'image/png', 'width': w, 'height': h}
    return W.analyze(Models(detector, texts, **kw), req if gate is None else dict(req, comicGate=gate))


class FixedDetector:
    def __init__(self, page, bubbles=()):
        self.out = {'page': page, 'tiles': [], 'bubbles': [{'box': [float(v) for v in b], 'score': 0.9} for b in bubbles], 'ms': {}}

    def detect(self, rgb):
        return self.out


def free(box):
    return K.det(box, 'text_free')


# ---------------------------------------------------------------- 一般頁：和改之前逐位元相同

def ordinary():
    img = K.canvas(600, 860)
    inks = [K.vtext(img, 540, 60, 3, 5, 24), K.vtext(img, 380, 70, 2, 4, 24), K.htext(img, 60, 420, 2, 6, 26),
            K.htext(img, 290, 835, 1, 2, 12), K.vtext(img, 200, 90, 1, 3, 48)]
    page = [K.det(K.pad(inks[0], 8)), K.det(K.pad(inks[1], 8))] + [free(K.pad(b, 6)) for b in inks[2:]]
    det = FixedDetector(page, [K.pad(inks[0], 26), K.pad(inks[1], 26)])
    out = {}
    for reader in ('manga-ocr', 'paddle'):
        res = analyze(img, det, ['そうですか', 'わかりました', {'text': '한국어무늬'}, 'これは横書きのせりふ', '12'], reader_name=reader)
        out[reader] = hashlib.sha256(json.dumps(res['blocks'], ensure_ascii=True, sort_keys=True).encode()).hexdigest()
        out['skips'] = [b['skip'] for b in res['blocks']]
        out['extra'] = sorted(set(res) - {'ok', 'version', 'why', 'reader', 'device', 'color', 'blocks', 'ms'})
    return out


# ---------------------------------------------------------------- 尺寸

def sizes():
    def worker(w, h, data='AAAA'):
        try:
            W.decode_image({'width': w, 'height': h, 'imageBase64': data})
            return 'ok'
        except W.WorkerError as e:
            return [e.code, e.reason]
    mr = load('manga_render')
    tall = np.full((4097, 60, 3), 255, np.uint8)
    b64 = png_b64(tall)

    def claude():
        try:
            mr.open_image(base64.b64decode(b64), 60, 4097)
            return 'ok'
        except mr.RenderError as e:
            return [e.code, e.reason]
    return {'tall': worker(60, 4097, b64), 'tooTall': worker(60, 13001), 'tooWide': worker(1457, 4097), 'wide': worker(4097, 60),
            'pixels': worker(1456, 13000), 'claude': claude(), 'maxSide': mr.MAX_SIDE}


# ---------------------------------------------------------------- 切段找字

def split_height():
    from mangalocal import strips as S
    return {'default': S.part_height(690), 'given': S.part_height(690, 1600), 'low': S.part_height(690, 100), 'high': S.part_height(690, 9999),
            'narrow': S.part_height(400), 'thin': S.part_height(100)}


def split_when():
    from mangalocal import strips as S

    def parts(w, h):
        got = S.plan(K.canvas(w, h))
        return got and len(got)
    return {'exact': parts(1300, 2600), 'above': parts(1300, 2601), 'short': parts(690, 2400), 'narrow': parts(400, 2500)}


def _split(img, height=None, off=None, **truth):
    from mangalocal import strips as S
    parts = S.plan(img, height)
    det = StripDetector([(p['y0'], p['y1']) for p in parts], off=off, **truth)
    out = S.detect(det, img, parts)
    return {'parts': [[p['y0'], p['y1'], p['end']] for p in parts], 'seen': det.sizes,
            'used': sorted([int(v) for v in d['box']] for d in B.merge_candidates(out['page'], out['tiles'])),
            **{k: sorted([int(v) for v in d['box']] for d in out[k]) for k in ('page', 'tiles', 'bubbles')}}


def split_blank():
    return _split(noise(400, 1750, [(560, 620), (1150, 1210)]), 600, page=[[50, 100, 150, 300], [50, 700, 150, 900], [50, 1300, 150, 1500]])


def split_hard():
    """完全沒空白：段界 0–600、360–960、720–1320、1080–1500。"""
    boxes = [[20, 400, 60, 500], [80, 450, 120, 700], [140, 300, 180, 580], [200, 200, 240, 900], [260, 100, 300, 1450], [320, 250, 360, 400]]
    img = noise(400, 1500)
    return {'want': sorted(boxes), **{name + key: _split(img, 600, off, **{key: boxes})
                                      for name, off in (('', None), ('off_', [(-2, 1), (1, -2), (2, 2)])) for key in ('page', 'tiles', 'bubbles')}}


def split_frame():
    """切點落在直框線的地方：對話框的框線與粗直筆畫會橫過切線，兩邊的半截要合回一個；左右不同的框不合。"""
    from mangalocal import strips as S
    parts = [{'y0': 0, 'y1': 600, 'hardTop': False, 'hardBottom': False, 'end': 'frame'},
             {'y0': 600, 'y1': 1200, 'hardTop': False, 'hardBottom': False, 'end': 'end'}]
    out = {}
    for end in ('frame', 'blank'):
        parts[0]['end'] = end
        got = S.detect(StripDetector([(0, 600), (600, 1200)], bubbles=[[50, 400, 300, 800], [320, 500, 390, 590]]), noise(400, 1200), parts)
        out[end] = sorted([int(v) for v in d['box']] for d in got['bubbles'])
    return out


def split_frame_near():
    """直框線切在 y=1200：上下兩個不同的對話框離切線各 10 px、中間是素底 → 維持兩個；真的有一個橫過去（框短報了幾 px）→ 合成一個。"""
    from mangalocal import strips as S
    parts = [{'y0': 0, 'y1': 1200, 'hardTop': False, 'hardBottom': False, 'end': 'frame'},
             {'y0': 1200, 'y1': 2400, 'hardTop': False, 'hardBottom': False, 'end': 'end'}]

    class Two:
        def __init__(self, a, b, key):
            self.key, self.out = key, [a, [b[0], b[1] - 1200, b[2], b[3] - 1200]]

        def detect(self, rgb):
            return {'page': [], 'tiles': [], 'bubbles': [], self.key: [{'box': [float(v) for v in self.out.pop(0)], 'cls': 'text_free', 'score': 0.9}]}

    def go(a, b, draw=(), bg=255, key='bubbles', line=None, panel=None):
        img = K.canvas(400, 2400, bg)
        if panel:
            img[:, panel[0]:panel[1]] = 150
        img[:, 10:14] = img[:, 386:390] = 0        # 格子的直框線
        if line:
            img[:, line:line + 4] = 0
        for x1, y1, x2, y2 in draw:
            img[y1:y2, x1:x2] = 0
            if key == 'bubbles':
                img[y1 + 3:y2 - 3, x1 + 3:x2 - 3] = 255
        return sorted([int(v) for v in d['box']] for d in S.detect(Two(a, b, key), img, parts)[key])
    a, b, whole = [50, 900, 300, 1190], [60, 1210, 310, 1500], [50, 900, 300, 1500]
    half = [52, 900, 299, 1192], [51, 1209, 300, 1500]
    return {'two': go(a, b, [a, b]), 'twoGray': go(a, b, [a, b], 150), 'crossing': go(*half, [whole]),
            'crossingGray': go(*half, [whole], 150),
            'jitter': go([50, 900, 300, 1198], [51, 1202, 300, 1500], [whole]),
            # 直框線穿過兩個框中間；格子的灰底只有中間那一條，整列的中位數是外面的白
            'lineThrough': go(a, b, [a, b], line=170), 'grayPanel': go(a, b, [a, b], panel=(40, 190)), 'crossingLine': go(*half, [whole], line=170),
            # 字：很長的直筆畫（長音）橫過切線要合；直框線穿過上下兩個字框不合
            'stroke': go([150, 1100, 180, 1190], [150, 1210, 180, 1300], [[163, 1140, 167, 1260]], key='page'),
            'textLine': go([150, 1100, 180, 1190], [150, 1210, 180, 1300], line=163, key='page')}


def split_analyze():
    """長圖頂端的數字台詞與兩句並排的橫排；同樣的內容、剛好 2 倍高的不切。"""
    def go(h):
        img = K.canvas(300, h)
        inks = [K.htext(img, 100, 60, 1, 2, 22)] + [K.htext(img, x, 180, 2, 4, 22) for x in (20, 170)] + [K.htext(img, 90, 380, 1, 5, 22)]
        det = StripDetector([(0, h)] if h == 600 else [(p['y0'], p['y1']) for p in _plan(img)])
        det.truth = {'page': [K.pad(b, 6) for b in inks], 'tiles': [], 'bubbles': []}
        real = det.detect

        def as_free(rgb):
            out = real(rgb)
            for d in out['page']:
                d['cls'] = 'text_free'
            return out
        det.detect = as_free
        res = analyze(img, det, ['12', 'これはせりふです', 'これはせりふです', 'これはせりふです'])
        return {'calls': len(det.sizes), 'x': [b['box'][0] for b in res['blocks']], 'ids': [b['id'] for b in res['blocks']],
                'skips': [b['skip'] for b in res['blocks']]}
    return {'split': go(2700), 'whole': go(600)}


def slice_analyze():
    """高過寬 2 倍但只有一段的切片：頭尾的數字、小字照翻，同列由左到右；同樣的內容、剛好 2 倍高的照一般頁。"""
    def go(w, h=2400):
        img = K.canvas(w, h)
        inks = [K.htext(img, 300, 100, 1, 2, 30), K.htext(img, 200, 60, 1, 8, 12)]
        inks += [K.htext(img, x, 600, 2, 6, 30) for x in (60, 380)] + [K.htext(img, 120, 1200, 1, 8, 30), K.htext(img, 300, h - 130, 1, 2, 30)]
        texts = {i: t for i, t in enumerate(['12', 'ちいさいせりふです', 'ひだりのせりふです', 'みぎのせりふです', 'したのせりふです', '34'])}
        det = FixedDetector([free(K.pad(b, 6)) for b in inks])

        class ByPlace(Reader):
            def read_batch(self, crops):
                return Reader([texts[i] for i in order]).read_batch(crops)
        work = B.build_blocks(img, det.detect(img))
        order = [min(range(len(inks)), key=lambda i: abs(inks[i][0] - b['box'][0]) + abs(inks[i][1] - b['box'][1])) for b in work]
        models = Models(det, None)
        models.reader = ByPlace(None)
        res = W.analyze(models, {'imageBase64': png_b64(img), 'mediaType': 'image/png', 'width': w, 'height': h})
        return [[b['src'], b['skip']] for b in res['blocks']]
    return {'slice': go(690), 'page': go(1200)}


def comic_gate():
    """一塊在對話框裡、一塊框外，字框一樣大：好對話框佔一半。門檻比一半高就不讀字；框外那塊的字比較多。"""
    img = K.canvas(400, 1500)
    boxes = [K.pad(K.htext(img, 100, y, 2, 6, 24), 6) for y in (200, 900)]
    texts = ['これはせりふ', 'これはわくのそとのながいせつめいです。']

    def go(bubble=(60, 150, 340, 330), score=0.9, gate=0.2, texts=texts, page=None, whole=False):
        det = FixedDetector([K.det(boxes[0], score=score), free(boxes[1])] if page is None else page, [bubble] if bubble else [])
        try:
            res = analyze(img, det, texts, gate)
        except W.WorkerError as e:
            return [e.code, e.reason]
        return res if whole else [res.get('comic'), res.get('gated'), len(res['blocks'])]
    plain, gated = go(gate=None, whole=True), go(gate=0.6, whole=True)
    same = go(whole=True)
    return {'pass': go(), 'edge': go(gate=0.5), 'stop': go(gate=0.6), 'wide': go(bubble=(5, 150, 395, 330)), 'unsure': go(score=0.8), 'noBubble': go(bubble=None),
            'garbled': go(texts=['', '']), 'runaway': go(texts=[texts[0], {'text': 'あ' * 500, 'hitLimit': True}]), 'blank': go(page=[]),
            'bad': [go(gate=v) for v in ('0.2', True, -0.1, 1.5)], 'extra': [sorted(set(r) - set(plain)) for r in (same, gated)],
            'plainKeys': sorted(plain), 'sameBlocks': same['blocks'] == plain['blocks'], 'gatedOcr': gated['ms']['ocr']}


def _plan(img):
    from mangalocal import strips as S
    return S.plan(img)


# ---------------------------------------------------------------- 切了段的分類

def split_classify():
    def f(box, src='12', font=20, **kw):
        return K.blk(kind='free', bubble=None, box=box, src=src, font=font, **kw)

    def run(target, strip, far=60):
        blocks = [K.blk(id=10 + k, box=[100, 300 + 200 * k, 200, 400 + 200 * k]) for k in range(3)]
        blocks += [K.blk(id=20 + k, box=[100, 9000 + 200 * k, 200, 9100 + 200 * k], font=far) for k in range(6)]
        C.classify(blocks + [target], 800, 12000, 'paddle', strip=strip)
        return target['skip']
    return {
        'digits': [run(f([300, 500, 340, 540]), s) for s in (None, 1200)], 'topNumber': run(f([300, 10, 340, 40]), 1200),
        'bottomNumber': run(f([300, 11950, 340, 11990]), 1200),
        'smallLine': [run(f([300, 400, 340, 440], 'ちいさいせりふです', 11), s, 20) for s in (None, 1200)],
        'nearFont': [run(f([300, 700, 400, 800], 'わあい', 40), s) for s in (None, 1200)],
    }


# ---------------------------------------------------------------- 韓文

KO = '안녕하세요 반갑습니다'


def korean_clean():
    raw = '안녕하세요\n  오늘은　날씨가 \n좋네요 '
    return {'spaced': O.paddle_clean(raw, keep_spaces=True)[0], 'plain': O.paddle_clean(raw)[0],
            'result': [sorted(O.paddle_result(r, 0.9, False)) for r in (raw, 'なんで \n ぇ')], 'spacedField': O.paddle_result(raw, 0.9, False)['spaced']}


def korean_classify():
    def run(target, korean):
        blocks = [K.blk(id=10 + k, box=[100 + 60 * k, 600, 130 + 60 * k, 700], src=KO) for k in range(3)] + [target]
        C.classify(blocks, 1000, 1500, 'paddle', korean=korean)
        return target['skip']
    big = dict(kind='free', bubble=None, font=40, conf=0.5)
    return {'korean': run(K.blk(src=KO), True), 'other': run(K.blk(src=KO), False), 'jamo': run(K.blk(src='ㅋㅋㅋ'), True),
            'tibetan': run(K.blk(src='སྐྱོང་བཅོ'), True), 'bigKorean': run(K.blk(src='쾅쾅', **big), True), 'bigKana': run(K.blk(src='コホン', **big), True),
            'majority': [C.is_korean_page([{'src': s} for s in t]) for t in ([KO, KO, 'あ'], [KO, 'あ'], [KO, '……', '!?'], [KO, 'あ', 'い'], [KO, '100', 'OK'],
                                                                         ['한글', 'あい'], ['これは日本語', '이'], ['100', 'OK'], ['……', '!?'], [])],
            'runaway': C.is_korean_page([{'src': 'これは日本語のせりふ'}, {'src': '하' * 30}])}


def unread():
    """翻了會是怪字的塊：韓文頁上信心低的、對話框裡看起來有字卻讀成空的；讀字器的固定回絕句是 runaway。"""
    refusal = 'Theimageistooblurrytorecognizeanytextcontent.'

    def run(target, korean=False):
        blocks = [K.blk(id=10 + k, box=[100 + 60 * k, 600, 130 + 60 * k, 700], src=KO if korean else 'これはせりふです') for k in range(3)] + [target]
        C.classify(blocks, 1000, 1500, 'paddle', korean=korean)
        return target['skip']

    def box(w, h, **kw):
        return K.blk(box=[300, 300, 300 + w, 300 + h], bubble=[280, 280, 320 + w, 320 + h], src='', **kw)
    free = dict(kind='free', bubble=None)
    return {'korean': [run(K.blk(src=KO, conf=c, **kw), True) for kw in ({}, free) for c in (0.64, 0.65)],
            'garbled': run(K.blk(src='iii.i.No.~40', conf=0.45, **free), True), 'japanese': run(K.blk(conf=0.3)),
            'refusal': [run(K.blk(src=refusal, conf=0.77, **kw)) for kw in ({}, free)],
            'spaced': run(K.blk(src='The image is too blurry to recognize any text content.')), 'talk': run(K.blk(src='The image is too blurry.')),
            'blank': [run(box(120, 100, score=0.85)), run(box(24, 24, score=0.85)), run(box(120, 100, score=0.3))],
            'dots': run(dict(box(120, 100, score=0.85), src='……')), 'blankFree': run(dict(box(120, 100, score=0.85), kind='free', bubble=None))}


def korean_odd():
    """韓文頁上翻了只會是怪字的塊：框外只有一兩個音節、沒有韓文；讀出假名的不分框內外。"""
    def run(src, korean=True, **kw):
        b = K.blk(src=src, conf=kw.pop('conf', 0.9), **{'kind': 'free', 'bubble': None, 'font': 30, 'score': 0.8, **kw})
        blocks = [K.blk(id=10 + k, box=[100 + 60 * k, 600, 130 + 60 * k, 700], src=KO if korean else 'これはせりふです') for k in range(3)] + [b]
        C.classify(blocks, 1000, 1500, 'paddle', korean=korean)
        return b['skip']
    inside = dict(kind='bubble', bubble=[280, 280, 420, 420])
    return {'short': [run(s) for s in ('쿵', '쾅!', '쿵쿵…!!', '휙~')], 'latin': [run(s) for s in ('OK', 'wow~', 'A_{1}B_{2}', '大')],
            'kept': [run(s) for s in ('+강화', '쿵쿵쿵', '1층', '시작 버튼', 'TV 보자')],
            'figures': [run(s) for s in ('37', '1,500', '$30', 'US$30', '2025.01.02', '10:30', 'AM 10:30', '12月24日', '5mm', '50%', '+3')],
            'inside': [run(s, **inside) for s in ('네', 'OK')], 'japanese': [run(s, korean=False) for s in ('OK', '大')],
            'lowOdd': [run(s, conf=0.62) for s in ('쿵', 'OK', '大')],   # 0.62：沒有韓文的大字低於 0.6 會先被擬聲 ⓓ 擋成 sfx
            'kana': [run('とん！とん！？'), run('ふわふわと'), run('はは', conf=0.35, score=0.3), run('これはせりふ', **inside), run('이건 ノート', **inside)],
            'dash': run('우와ーー', **inside), 'kanaRunaway': run('はい' * 9), 'kanaJapanese': run('とん！とん！？', korean=False)}


def unread_reply():
    img = K.canvas(600, 700)
    inks = [K.htext(img, 40, 100 + 140 * k, 1, 5, 22) for k in range(3)]
    det = FixedDetector([K.det(K.pad(b, 6)) for b in inks], [K.pad(b, 20) for b in inks])
    res = analyze(img, det, ['한국어하나', {'text': '한국어둘', 'conf': 0.4}, {'text': '한국어셋', 'conf': 0.5}])
    return [[b['skip'] for b in res['blocks']], res.get('unread'), res.get('edge')]


def korean_few_blocks():
    """切片：一句韓文加一塊只有標點的；多塊日文裡一塊花紋被讀成韓文。"""
    img = K.canvas(600, 700)
    inks = [K.htext(img, 40, 100 + 140 * k, 1, 5, 22) for k in range(4)]
    boxes = [K.pad(b, 6) for b in inks]

    def go(texts):
        n = len(texts)
        det = FixedDetector([K.det(b) for b in boxes[:n]], [K.pad(b, 14) for b in inks[:n]])
        return [b['skip'] for b in analyze(img, det, texts)['blocks']]
    ko = {'text': '한국어하나', 'spaced': '한국어 하나'}
    return {'dots': go([ko, '……']), 'marks': go([ko, '……', '!?']), 'tie': go([ko, 'ひとつめ']), 'stray': go(['ひとつめ', 'ふたつめ', ko, 'よっつめ'])}


def korean_order():
    """一列三個對話框，只有中間和右邊相連；下面還有一塊。"""
    img = K.canvas(600, 700)
    inks = [K.htext(img, x, 100, 2, 4, 22) for x in (40, 260, 415)] + [K.htext(img, 100, 400, 1, 5, 22)]
    bubbles = [K.pad(inks[0], 20), K.pad(inks[1], 28), K.pad(inks[2], 28), K.pad(inks[3], 20)]
    det = FixedDetector([K.det(K.pad(b, 6)) for b in inks], bubbles)

    def go(texts):
        bl = analyze(img, det, texts)['blocks']
        return {'x': [b['box'][0] for b in bl], 'ids': [b['id'] for b in bl], 'neighbors': [b['neighbors'] for b in bl], 'src': [b['src'] for b in bl],
                'skips': [b['skip'] for b in bl]}

    def ko(n):
        word = '하둘셋넷'[n - 1]
        return {'text': '한국어' + word, 'spaced': '한국어 ' + word}
    return {'korean': go([ko(1), ko(2), 'OK', ko(4)]), 'japanese': go(['ひとつめ', 'ふたつめ', ko(3), 'よっつめ'])}


def korean_dir():
    """壓在不均勻底色上的韓文橫排被量成直排：讀完知道是韓文後固定橫排，字級照行高重量；直排的韓文、日文不動。"""
    img = K.canvas(600, 700)
    box, tall = [100, 100, 275, 162], [400, 100, 440, 240]
    real = B.dir_font_info

    def as_vertical(rgb, b, force=None):
        info = real(rgb, b, force) if force else real(rgb, b)
        return info if force else dict(info, dir='v', font=6, line=6)
    K.htext(img, 110, 110, 1, 5, 30)
    K.vtext(img, 435, 105, 1, 4, 30)

    def go(texts):
        B.dir_font_info = as_vertical
        try:
            return [[b['dir'], b['font']] for b in sorted(analyze(img, FixedDetector([free(box), free(tall)]), texts)['blocks'], key=lambda b: b['box'][0])]
        finally:
            B.dir_font_info = real
    return {'korean': go(['한국어로', '한국어요']), 'japanese': go(['これはせり', 'せりふで'])}


# ---------------------------------------------------------------- 夾著數字的一行、標題

def number_row():
    """「第1話」找成三塊、數字那塊字級量得小：併成一行。兩邊不是同一列的字、只有一邊、離得遠、在對話框裡的不併。"""
    img = K.canvas(720, 947)
    left, num, right = [539, 32, 579, 74], [590, 19, 615, 70], [634, 34, 676, 73]
    for x1, y1, x2, y2 in (left, num, right):
        img[y1 + 4:y2 - 4, x1 + 4:x2 - 4] = 0
    talk = [K.det([300, 400, 360, 560])]

    def go(boxes, texts, cls='text_free'):
        det = FixedDetector([K.det(b, cls) for b in boxes] + talk, [[280, 380, 380, 580]] + ([[500, 5, 700, 100]] if cls == 'text_bubble' else []))
        ordered = sorted(zip(boxes, texts), key=lambda p: -p[0][2]) + [(talk[0]['box'], 'これはせりふです')]
        bl = analyze(img, det, [t for _, t in ordered])['blocks']
        return [[b['id'], b['src'], b['skip'], b['dir'], len(b['parts'])] for b in bl]
    down = [634, 120, 676, 160]
    img[124:156, 638:672] = 0
    return {'row': go([left, num, right], ['第', '1', '話']), 'oneSide': go([left, num], ['第', '1']), 'otherRow': go([left, num, down], ['第', '1', '話']),
            'digits': go([left, num, right], ['12', '1', '14'])}


def number_row_limits():
    """左右都是直排的欄（中間夾著的數字是另一句）不併；單獨一個字量不準方向，照併。併完剛好 1000 字的併，再多不併。"""
    def go(left, right, dirs, w=40, h=42):
        texts, xs = (left, '1', right), (100, 104 + w, 134 + w)
        blocks = [K.blk(id=k + 1, kind='free', bubble=None, box=[x, 100, x + (26 if k == 1 else w), 100 + h], font=40, src=s, dir=d)
                  for k, (x, s, d) in enumerate(zip(xs, texts, (dirs[0], 'v', dirs[1])))]
        return len(B.join_number_rows(blocks, W.MAX_SRC_CHARS))
    return {'columns': go('これは', 'せりふ', 'vv', h=130), 'oneLong': go('これは', '話', 'vv', h=130), 'mixed': go('これは', '話です', 'hv'),
            'single': go('第', '話', 'vv'), 'fits': go('あ' * 600, 'い' * 399, 'hh'), 'tooLong': go('あ' * 600, 'い' * 400, 'hh')}


def title_split():
    """框外上下兩行橫排：寬度差很多又不同色的（標題）、顏色差很多的不併；只有最後一行短的、同色的照併。"""
    def go(cols, second, color, bg=255):
        img = K.canvas(700, 400, bg)
        a = K.htext(img, 60, 100, 1, cols, 40, color=(20, 90, 200))
        b = K.htext(img, 60 if second == cols else 60 + (cols - second) * 20, 160, 1, second, 40, color=color)
        det = {'page': [free(K.pad(a, 4)), free(K.pad(b, 4))], 'tiles': [], 'bubbles': []}
        return len(B.build_blocks(img, det))
    same, near, far = (20, 90, 200), (90, 90, 200), (230, 90, 40)
    return {'narrowOther': go(12, 3, near), 'narrowSame': go(12, 3, same), 'wideNear': go(12, 12, near), 'wideFar': go(12, 12, far)}


# ---------------------------------------------------------------- 碰到上下緣

def _edge(draw, box, text='これはせりふです', cls='text_bubble', bg=255, size=(300, 400), conf=0.9, bubble=None):
    img = K.canvas(*size, bg)
    draw(img)
    det = FixedDetector([K.det(box, cls)], [bubble or box] if cls == 'text_bubble' else [])
    res = analyze(img, det, text, conf=conf)
    return [res['blocks'][0]['skip'], res.get('edge')]


def edge_touch():
    def rows(y, x=60):
        return lambda img: K.htext(img, x, y, 2, 5, 24)

    def framed(img):
        img[0:3] = 0
        K.htext(img, 60, 12, 2, 5, 24)
    top, bottom = [54, 0, 210, 76], [54, 330, 210, 400]
    return {'top': _edge(rows(-10), top), 'topTight': _edge(rows(-10), [54, 2, 210, 76]), 'bottom': _edge(rows(350), bottom), 'nearTop': _edge(rows(3), top, cls='text_free'),
            'nearBottom': _edge(rows(336), bottom, cls='text_free'), 'left': _edge(rows(100, -10), [0, 94, 146, 170]), 'frame': _edge(framed, top),
            'white': _edge(lambda img: K.htext(img, 60, -10, 2, 5, 24, color=(255, 255, 255)), top, bg=0),
            'sfx': _edge(rows(-10), top, 'ドキドキ', 'text_free'), 'unread': _edge(rows(-10), top, ''), 'noise': _edge(rows(-10), top, '', 'text_free')}


def _both(img, box, **kw):
    """同一張圖正著、上下顛倒各判一次：[上緣, 下緣]。"""
    h, w = img.shape[:2]
    return [_edge(lambda im, src=src: im.__setitem__(slice(None), src), b, size=(w, h), **kw)[0]
            for src, b in ((img, box), (img[::-1], [box[0], h - box[3], box[2], h - box[1]]))]


def _dots(img, step, r, color):
    """網點：每 step px 一個半徑 r 的點，第一列點的中心在 y=1。"""
    import cv2
    for j, y in enumerate(range(1, img.shape[0], step)):
        for x in range(step // 2 if j % 2 else 0, img.shape[1], step):
            cv2.circle(img, (x, y), r, color, -1)
    return img


def edge_texture():
    """雜訊、網點底，字完整、離圖的邊 30 px，找字框夾到圖的邊。"""
    box = [54, 0, 210, 96]
    rng = np.random.default_rng(3)
    grounds = {'noise': rng.integers(60, 256, (400, 300, 1), dtype=np.uint8).repeat(3, axis=2), 'denseDots': _dots(K.canvas(300, 400), 6, 2, (90, 90, 90)),
               'fineDots': _dots(K.canvas(300, 400), 7, 2, (60, 60, 60)), 'bigDots': _dots(K.canvas(300, 400), 13, 4, (60, 60, 60))}
    out = {}
    for name, img in grounds.items():
        K.htext(img, 60, 30, 2, 5, 24)
        out[name] = _both(img, box)
    return out


def edge_band():
    """圖的邊上有一條黑帶，緊接一欄直排（字完整）。"""
    out = {}
    for thick in (3, 6, 20):
        img = K.canvas(300, 400)
        img[:thick] = 0
        K.vtext(img, 160, thick + 6, 1, 5, 24)
        out[str(thick)] = _both(img, [128, 0, 168, thick + 6 + 136 + 4])
    img = K.canvas(300, 400)
    img[:6, 20:280] = 0
    K.htext(img, 60, 12, 2, 5, 24)
    out['rows'] = _both(img, [54, 0, 210, 78])
    return out


def edge_gradient():
    """深色漸層底、白字，字完整、離圖的邊 5 px。"""
    img = K.canvas(300, 400)
    out = {}
    for name, a, b in (('steep', 0, 170), ('gentle', 10, 70)):
        img[:] = np.linspace(a, b, 100).astype(np.uint8)[np.minimum(np.arange(400), 99)][:, None, None]
        img[:, :, 2] = np.minimum(255, img[:, :, 2].astype(int) + 30)
        im = img.copy()
        K.htext(im, 60, 5, 2, 5, 24, color=(255, 255, 255))
        out[name] = _both(im, [54, 0, 210, 71])
    return out


def edge_cut():
    """底是單色、字真的被切掉半個：橫排、單欄直排（找字框鬆、剛好貼著字）、白底、彩色底、深色底。"""
    out = {}
    for name, bg, ink in (('white', (255, 255, 255), (0, 0, 0)), ('colour', (250, 190, 120), (30, 20, 80)), ('dark', (40, 30, 90), (255, 240, 200))):
        img = K.canvas(300, 400)
        img[:] = bg
        rows, col = img.copy(), img.copy()
        K.htext(rows, 60, -12, 2, 5, 24, color=ink)
        K.vtext(col, 160, -12, 1, 5, 24, color=ink)
        out[name] = _both(rows, [54, 0, 210, 54]) + _both(col, [128, 0, 168, 128]) + _both(col, [136, 0, 160, 124])
    return out


def edge_bubble():
    """對話框被圖的上下緣切到，切線落在兩個字中間：筆畫沒碰到邊，離邊 3 px（字級 24）。"""
    def go(top, y, bubble, **kw):
        """top：字的上緣離圖的上緣 y px；bubble：對話框的上緣。下緣的案例上下對調。"""
        def draw(img):
            K.vtext(img, 160, y if top else 400 - y - 136, 1, 5, 24)
        box = [130, y, 166, y + 136] if top else [130, 400 - y - 136, 166, 400 - y]
        around = [96, bubble, 200, 190] if top else [96, 210, 200, 400 - bubble]
        return _edge(draw, box, bubble=around, **kw)[0]
    return {'cut': [go(t, 3, 0) for t in (True, False)], 'far': [go(t, 12, 0) for t in (True, False)], 'inside': [go(t, 5, 5) for t in (True, False)],
            'dots': [go(t, 3, 0, text='これはせりふ…') for t in (True, False)], 'free': [go(t, 3, 0, cls='text_free') for t in (True, False)]}


def edge_long_vowel():
    """對話框被圖的上緣切到，切線落在字與「ー」中間：剩下的字離上緣半個字以上，筆畫看不出來，看讀到的字。"""
    def go(text, y=12, bubble=0, top=True, **kw):
        def draw(img):
            K.vtext(img, 160, y if top else 400 - y - 136, 1, 5, 24)
        box = [130, y, 166, y + 136] if top else [130, 400 - y - 136, 166, 400 - y]
        around = [96, bubble, 200, y + 150] if top else [96, 400 - y - 150, 200, 400 - bubble]
        return _edge(draw, box, text=text, bubble=around, **kw)[0]
    return {'cut': [go(s) for s in ('ース！', 'ーは？', 'ｰス')], 'dash': go('ーーそうか'), 'plain': go('スープは'), 'inside': go('ース！', bubble=8),
            'low': go('ース！', y=90), 'bottom': go('ース！', top=False), 'free': go('ース！です', cls='text_free')}


def edge_unsure():
    """底色不均、網點底，字真的被切掉半個。"""
    img = K.canvas(300, 400)
    img[:] = np.linspace(0, 255, 100).astype(np.uint8)[np.arange(400) % 100][:, None, None]
    grounds = {'gradient': img, 'dots': _dots(K.canvas(300, 400), 6, 2, (90, 90, 90))}
    out = {}
    for name, im in grounds.items():
        K.htext(im, 60, -12, 2, 5, 24)
        out[name] = _both(im, [54, 0, 210, 54])
    return out


def over_limit():
    real = B.build_blocks

    def go(n):
        B.build_blocks = lambda work, det: [
            {'id': i + 1, 'box': [10, 10, 40, 60], 'parts': [[10, 10, 40, 60]], 'kind': 'free', 'bubble': None, 'dir': 'v', 'font': 20, 'score': 0.9,
             'neighbors': [i] if i else []} for i in range(n)]
        try:
            res = analyze(K.canvas(100, 100), FixedDetector([]), 'これはせりふです')
        finally:
            B.build_blocks = real
        return [len(res['blocks']), res.get('overLimit'), res.get('edge')]
    return {'n201': go(201), 'n200': go(200)}


CASES = {f.__name__: f for f in (
    ordinary, sizes, split_height, split_when, split_blank, split_hard, split_frame, split_frame_near, split_analyze, slice_analyze, comic_gate, split_classify,
    korean_clean, korean_classify, korean_few_blocks, korean_order, korean_dir, number_row, number_row_limits, title_split, unread, korean_odd, unread_reply, edge_touch, edge_texture, edge_band, edge_gradient, edge_cut, edge_bubble, edge_long_vowel, edge_unsure,
    over_limit)}


if __name__ == '__main__':
    sys.stdout.write(json.dumps(CASES[sys.argv[1]](), ensure_ascii=True) + '\n')
