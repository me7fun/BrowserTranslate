# -*- coding: utf-8 -*-
"""找完字就能確定不是漫畫的不讀字（plans/yakuru-image-route-gate.md），給 test/manga-local-page-gate.test.js 跑。
python -I -B manga_local_page_gate_cases.py <案例名>；stdout 印一行 JSON。不要 torch、不要模型：分好的塊直接給，讀字是假的。
"""
import itertools
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import manga_local_webtoon_cases as T  # noqa: E402

W, B, K = T.W, T.B, T.K
WIDTH, HEIGHT = 800, 600
JA, KO = 'これはせりふ', '한국어로말해요'


def blk(dir, kind, src=JA, box=(100, 100, 140, 200), wide=100, score=0.9):
    """分好、還沒讀字的塊；src 是假讀字器會讀出的字。wide：對話框的寬。"""
    return {'box': list(box), 'parts': [list(box)], 'kind': kind, 'bubble': [50, 80, 50 + wide, 260] if kind == 'bubble' else None,
            'dir': dir, 'font': 30, 'score': score, 'neighbors': [], 'text': src}


def vb(**kw):
    return blk('v', 'bubble', **kw)


def hb(**kw):
    return blk('h', 'bubble', **kw)


def vf(**kw):
    return blk('v', 'free', **kw)


def hf(**kw):
    return blk('h', 'free', **kw)


def number_row(words, dir='h', y=500):
    """框外同一列：字、數字交錯，相鄰的隔 10 px。"""
    return [blk(dir, 'free', src=w, box=(50 + 50 * k, y, 90 + 50 * k, y + 40)) for k, w in enumerate(words)]


class Models:
    """記下讀字器有沒有被碰到：碰了，還沒載入的就會載入。"""
    device = 'cpu'
    detector = T.FixedDetector([])

    def __init__(self, texts, want='paddle', loaded=True):
        self.texts, self.want_reader, self.reader_name, self.touched = texts, want, want if loaded else None, 0

    @property
    def reader(self):
        self.touched += 1
        self.reader_name = self.want_reader
        return T.Reader(self.texts)


def analyze(blocks, color=0.0, reader='paddle', loaded=True, **req):
    """真的 analyze，只把分塊的結果與顏色換成給定的。回 (回應, 讀字器被碰幾次)。"""
    models, md = Models([b['text'] for b in blocks][:W.MAX_BLOCKS], reader, loaded), W.manga_render().detector()
    real = B.build_blocks, md.colorful_frac
    B.build_blocks = lambda work, det: [dict({k: v for k, v in b.items() if k != 'text'}, id=i) for i, b in enumerate(blocks, 1)]
    md.colorful_frac = lambda rgb: color
    try:
        img = T.png_b64(K.canvas(WIDTH, HEIGHT))
        return W.analyze(models, dict({'imageBase64': img, 'mediaType': 'image/png', 'width': WIDTH, 'height': HEIGHT}, **req)), models.touched
    finally:
        B.build_blocks, md.colorful_frac = real


def stops(blocks, gate, **kw):
    res, touched = analyze(blocks, pageGate=gate, **kw)
    gated = res.get('gated') is True
    assert gated == (touched == 0) and (not gated or res['blocks'] == []), 'gated、讀字、塊對不上'
    return gated


# ---------------------------------------------------------------- 回應

def reply():
    page = [hb(), hb(), vf()]
    fields = {}
    for name, blocks, req in (('plain', page, {}), ('gated', page, {'pageGate': 'single'}), ('overPlain', [hf()] * 201, {}), ('overGated', [hf()] * 201, {'pageGate': 'single'}),
                              ('comic', [vb(), vb()], {}), ('comicPass', [vb(), vb()], {'pageGate': 'single'}), ('empty', [], {'pageGate': 'stacked'})):
        res, touched = analyze(blocks, color=0.31234, **req)
        ocr = res['ms'].pop('ocr')
        del res['ms']
        fields[name] = {'res': res, 'touched': touched, 'ocr': ocr if touched == 0 else None}
    lazy, touched = analyze(page, pageGate='stacked', reader='manga-ocr', loaded=False)
    return {**fields, 'lazy': [lazy['reader'], touched]}


def errors():
    def go(**req):
        try:
            return 'gated' if analyze([hb()], **req)[0].get('gated') else 'read'
        except W.WorkerError as e:
            return [e.code, e.reason]
    return {'bad': [go(pageGate=v) for v in ('', 'long', 'Single', True, 1, ['single'], {})],
            'both': [go(pageGate=v, comicGate=0.2) for v in ('single', 'stacked')], 'none': go(pageGate=None)}


# ---------------------------------------------------------------- 邊界：True＝擋下、不讀字

def edges():
    pair = [vb(), vb()]
    single = {
        '沒有塊': stops([], 'single'), '沒有直排': stops([hb(), hf()], 'single'),
        '直排剛好一半': stops(pair + [hb()] * 2, 'single'), '直排不到一半': stops(pair + [hb()] * 3, 'single'),
        '框外 1 塊不會併': stops(pair + [hb()] * 2 + [hf()], 'single'), '框外 2 塊不會併': stops(pair + [hb()] + [hf()] * 2, 'single'),
        '框外 3 塊可能併成 1 塊': stops(pair + [hb()] + [hf()] * 3, 'single'), '框外 4 塊最少剩 2 塊': stops(pair + [hb()] + [hf()] * 4, 'single'),
        '框外 5 塊可能併成 1 塊': stops(pair + [hb()] + [hf()] * 5, 'single'),
        '1 塊直排對話框、顏色 0.0499': stops([vb()], 'single', color=0.0499), '1 塊直排對話框、顏色 0.05': stops([vb()], 'single', color=0.05),
        '1 塊直排對話框、顏色四捨五入成 0.05': stops([vb()], 'single', color=0.04996), '1 塊直排對話框、顏色四捨五入成 0.0499': stops([vb()], 'single', color=0.04994),
        '2 塊直排對話框、彩色': stops(pair, 'single', color=0.5), '框外的直排不算對話框': stops([vb(), vf()], 'single', color=0.5),
        '橫排的對話框不算': stops([vb(), hb()], 'single', color=0.5), '單獨一張不看好對話框': stops([hb()], 'single'),
    }
    stacked = {
        '1 塊直排對話框、彩色': stops([vb()], 'stacked', color=0.5, reader='manga-ocr'), '沒有直排對話框、顏色 0.05': stops([vf()], 'stacked', color=0.05),
        '沒有直排對話框、顏色 0.0499': stops([vf()], 'stacked', color=0.0499), '好對話框、PaddleOCR-VL': stops([hb()], 'stacked', color=0.5),
        '好對話框、manga-ocr': stops([hb()], 'stacked', color=0.5, reader='manga-ocr'),
        '好對話框、PaddleOCR-VL 還沒載入': stops([hb()], 'stacked', color=0.5, loaded=False), '好對話框、只有一塊': stops([hf()] * 5 + [hb()], 'stacked', color=0.5),
        '都在框外': stops([hf()], 'stacked', color=0.5),
        '分數 0.85': stops([hb(score=0.85)], 'stacked'), '分數 0.8499': stops([hb(score=0.8499)], 'stacked'),
        '分數四捨五入成 0.85': stops([hb(score=0.84996)], 'stacked'), '框寬剛好八成': stops([hb(wide=640)], 'stacked'), '框寬超過八成': stops([hb(wide=641)], 'stacked'),
    }
    return {'single': single, 'stacked': stacked}


def _lean(blocks):
    return [{k: b[k] for k in ('kind', 'dir', 'bubble', 'score', 'src', 'skip')} for b in blocks]


def chain():
    """一塊直排對話框＋一列 5 個框外塊（字、數字交錯）：讀完字連環併成一塊，直排過半。"""
    page = [vb()] + number_row(['第', '1', '話', '2', '章'])
    res, _ = analyze(page, pageGate='single')
    return {'gated': res.get('gated', False), 'src': sorted(b['src'] for b in res['blocks']), 'page': {'blocks': _lean(res['blocks']), 'color': res['color'], 'reader': res['reader'], 'width': WIDTH}}


# ---------------------------------------------------------------- 一致性：擋下的，讀完字也一定不是漫畫

def _layouts():
    goods = [dict(score=0.9), dict(score=0.84996), dict(score=0.8499), dict(wide=700)]
    for nv, nh, wide, row, row_dir, nf, lang, good in itertools.product((0, 1, 2), (0, 1, 3), (0, 1), (0, 1, 3, 5, 7), 'hv', (0, 1), (JA, KO), goods):
        if row == 0 and row_dir == 'v':
            continue
        words = ['제', '1', '화', '2', '장', '3', '권'] if lang == KO else ['第', '1', '話', '2', '章', '3', '巻']
        blocks = [vb(src=lang, **good)] * nv + [hb(src=lang, **good)] * nh + [vb(src=lang, box=(100, 100, 300, 150), **good)] * wide
        yield blocks + number_row(words[:row], row_dir) + [vf(src=lang)] * nf


def consistency():
    """每種組合：真的先行判斷說擋不擋，真的 read_blocks（併「第1話」、韓文改橫排、分類）給讀完字的塊。"""
    W.read_crop = lambda work, b: None       # 讀字是假的，不用裁圖
    work, out, count = K.canvas(WIDTH, HEIGHT), [], {'joined': 0, 'turned': 0}
    for raw in _layouts():
        for reader in ('paddle', 'manga-ocr'):
            blocks = [dict(b, id=i, parts=[list(b['box'])]) for i, b in enumerate(raw, 1)]
            before = sum(b['dir'] == 'v' for b in blocks)
            verdicts = [[gate, color, W.sure_not_comic(blocks, round(color, 4), WIDTH, reader, gate)]
                        for gate in ('single', 'stacked') for color in (0.0, 0.0499, 0.04996, 0.05, 0.5)]
            read, joined, _ltr = W.read_blocks(Models([b['text'] for b in blocks], reader), work, blocks, None)
            count['joined'] += joined
            count['turned'] += not joined and sum(b['dir'] == 'v' for b in read) < before
            out.append({'blocks': _lean(W.blocks_out(read, WIDTH, HEIGHT)), 'reader': reader, 'verdicts': [[g, round(c, 4), s] for g, c, s in verdicts]})
    return {'width': WIDTH, 'pages': out, **count}


CASES = {f.__name__: f for f in (reply, errors, edges, chain, consistency)}


if __name__ == '__main__':
    sys.stdout.write(json.dumps(CASES[sys.argv[1]](), ensure_ascii=True) + '\n')
