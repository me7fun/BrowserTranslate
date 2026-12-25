# -*- coding: utf-8 -*-
"""接縫（上下兩張圖靠縫的一條接起來找字、讀字、貼字）的案例，給 test/manga-local-join.test.js 跑（plans/yakuru-webtoon-join.md〈設計一〉第 4、8 節）。
python -I -B manga_local_join_cases.py <案例名>；stdout 印一行 JSON。不要 torch、不要模型：找字與讀字都是假的，圖用程式畫。
場景：先畫一張 600×1200 的圖，再從中間切成上下兩張；格子的直框線與灰底橫過縫，讓縫的上下兩列看得出是同一張圖。
"""
import base64
import io
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, '..', 'render')]

import cv2  # noqa: E402
import numpy as np  # noqa: E402
from PIL import Image  # noqa: E402

import manga_local_cases as K  # noqa: E402
import manga_local_webtoon_cases as T  # noqa: E402
from mangalocal import join as J  # noqa: E402

W = T.W
SEAM = 600


def scene():
    img = K.canvas(600, 1200)
    img[:, 30:570] = (205, 215, 225)
    img[:, 420:470] = (120, 90, 80)
    img[:, 26:30] = img[:, 570:574] = 0
    return img


def balloon(img, box):
    x1, y1, x2, y2 = box
    at = ((x1 + x2) // 2, (y1 + y2) // 2), ((x2 - x1) // 2 - 2, (y2 - y1) // 2 - 2), 0, 0, 360
    cv2.ellipse(img, *at, (255, 255, 255), -1)
    cv2.ellipse(img, *at, (0, 0, 0), 3)
    return list(box)


def talk(img, cx, y, n, cols=2, size=24):
    """置中的直排字；回字框。"""
    w = cols * size + (cols - 1) * (size // 2)
    return K.pad(K.vtext(img, cx + w // 2, y, cols, n, size), 5)


def side(img):
    return {'imageBase64': T.png_b64(img), 'mediaType': 'image/png', 'width': img.shape[1], 'height': img.shape[0]}


class Models(T.Models):
    """讀字照裁圖的順序回 texts；calls 記找字幾次、看到多大的圖。"""

    def __init__(self, page, bubbles, texts, conf=0.9):
        super().__init__(T.FixedDetector(page, bubbles), texts, conf=conf)
        self.seen, inner = [], self.detector

        class Spy:
            def detect(_, rgb):
                self.seen.append(list(rgb.shape[:2]))
                return inner.detect(rgb)
        self.detector = Spy()

    def inpainter(self):
        return None


def cut(img, at=SEAM):
    return img[:at], img[at:]


def analyze(above, below, page=(), bubbles=(), texts='これはせりふです', conf=0.9, **more):
    models = Models(list(page), list(bubbles), texts, conf)
    res = W.join_analyze(models, {'above': side(above), 'below': side(below), **more})
    return res, models


def short(res):
    return {'joined': res['joined'], 'why': res['why'], 'canvas': res['canvas'], 'blocks': [[b['box'], b['skip']] for b in res['blocks']]}


def draw(above, below, res, dst=None, sides=None):
    items = [{'id': b['id'], 'dst': dst or '這是翻譯好的句子'} for b in res['blocks'] if b['skip'] is None]
    return W.join_render(Models([], [], []), {'above': side(above), 'below': side(below), 'targetLang': 'zh-TW', 'blocks': res['blocks'], 'items': items, **(sides or {})})


def patch(p, shape):
    """補丁 → 整張大小的 RGBA（框外全透明）。"""
    out = np.zeros((*shape[:2], 4), np.uint8)
    if p:
        im = Image.open(io.BytesIO(base64.b64decode(p['base64'])))
        assert (im.format, im.mode) == ('PNG', 'RGBA')
        x1, y1, x2, y2 = p['box']
        out[y1:y2, x1:x2] = np.asarray(im)
    return out


def put(img, rgba):
    out = img.copy()
    on = rgba[..., 3] > 0
    out[on] = rgba[..., :3][on]
    return out


def dark(img, box):
    x1, y1, x2, y2 = box
    return int((img[y1:y2, x1:x2].max(axis=2) < 90).sum())


# ---------------------------------------------------------------- 接不接

def crossing():
    """對話框橫過縫，同一個框裡還有另一塊字；框外另有一塊飄字、下張有另一個對話框。"""
    img = scene()
    b1, b2 = balloon(img, [100, 420, 400, 800]), balloon(img, [80, 900, 300, 1140])
    a, c = talk(img, 320, 490, 6), talk(img, 170, 640, 4, 1)
    other, floating = talk(img, 190, 950, 5), talk(img, 520, 250, 4, 1)
    res, models = analyze(*cut(img), [K.det(a), K.det(c), K.det(other), T.free(floating)], [b1, b2], ['一つ目のせりふ', '二つ目のせりふ'])
    keys = sorted(set(res) - {'ok', 'version', 'reader', 'device', 'ms'})
    return {**short(res), 'keys': keys, 'seen': models.seen, 'ids': [b['id'] for b in res['blocks']], 'src': [b['src'] for b in res['blocks']]}


def two_near():
    """上下各一個對話框、離縫各幾 px；找字把兩個框成一個，字的間距也近到會併成一塊。"""
    img = scene()
    balloon(img, [100, 330, 400, 594]), balloon(img, [100, 606, 400, 870])
    a, b = talk(img, 250, 440, 5), talk(img, 250, 622, 6)
    return short(analyze(*cut(img), [K.det(a), K.det(b)], [[100, 330, 400, 870]])[0])


def between_chars():
    """縫落在兩個字中間：對話框橫過縫就接；飄字沒有筆畫橫過縫，不接。"""
    out = {}
    for name in ('bubble', 'free'):
        img = scene()
        b = balloon(img, [100, 420, 400, 800]) if name == 'bubble' else None
        size, step = 24, 28
        y = SEAM - 2 - size - 3 * step            # 第 4 個字的底離縫 2 px，第 5 個字的頂在縫下 2 px
        box = K.pad(K.column(img, 240, y, 7, size), 5)
        det = K.det(box) if b else T.free(box)
        out[name] = short(analyze(*cut(img), [det], [b] if b else [], fonts={'above': 24})[0])
    return out


def free_text():
    """飄字的筆畫橫過縫：有字級才接；字級大很多的擬聲不翻。"""
    def go(size, text, **more):
        img = scene()
        n = 5
        box = K.pad(K.column(img, 240, SEAM - size // 2 - 2 * (size + 4), n, size, step=size + 4), 4)
        return short(analyze(*cut(img), [T.free(box)], [], text, **more)[0])
    return {'noFonts': go(24, 'これはせりふです'), 'fonts': go(24, 'これはせりふです', fonts={'above': 24}), 'below': go(24, 'これはせりふです', fonts={'below': 22.5}),
            'sfx': go(48, 'ざわざわ', fonts={'above': 24, 'below': 25}), 'bigTalk': go(48, 'ドアノマエデス', fonts={'above': 24})}


def outer():
    """對話框橫過縫，又碰到這兩條的外側邊（跨三張、或比一條還高）。"""
    img = scene()
    b = balloon(img, [100, 420, 400, 1240])
    a = talk(img, 250, 500, 12)
    page = [K.det(a)]
    tall = short(analyze(*cut(img), page, [[100, 420, 400, 1200]])[0])
    whole = scene()
    b = balloon(whole, [100, 200, 400, 800])
    t = talk(whole, 250, 300, 10)
    return {'below': tall, 'fits': short(analyze(*cut(whole), [K.det(t)], [b])[0]),
            'thin': short(analyze(whole[500:600], whole[600:], [K.det([t[0], 0, t[2], t[3] - 500])], [[100, 0, 400, 300]])[0])}


def rows():
    """像素接不起來：不相干的兩張、只有上張有框；整列同色不確定，但沒有東西橫過縫。都不必找字。"""
    img, other = scene(), K.canvas(600, 1200, 240)
    balloon(img, [100, 420, 400, 800])
    for k in range(9):
        other[:, 20 + 60 * k:50 + 60 * k] = (30 * k, 60, 200 - 20 * k)
    half = scene()
    half[SEAM:] = 255
    balloon(half[:SEAM], [100, 420, 400, 800])
    blank = K.canvas(600, 1200)
    talk(blank, 250, 500, 3)
    dark_sheet = K.canvas(600, 600, 20)
    out = {}
    for name, (above, below) in {'same': cut(img), 'strangers': (img[:SEAM], other[SEAM:]), 'half': cut(half), 'flat': cut(blank),
                                 'colors': (blank[:SEAM], dark_sheet)}.items():
        res, models = analyze(above, below)
        out[name] = [res['joined'], res['why'], len(models.seen)]
    return out


def jpeg_rows():
    """兩張各自壓成 JPEG、寬度不同（縮放過）：接得起來；同一張圖錯開 40 px 高的斜線對不上：接不起來。"""
    img = scene()
    for k in range(-30, 30):
        cv2.line(img, (40 * k, 0), (40 * k + 1200, 1200), (40, 60, 90), 5)

    def squeeze(im, w=600, q=70):
        buf = io.BytesIO()
        Image.fromarray(im).resize((w, im.shape[0] * w // im.shape[1]), Image.LANCZOS).save(buf, 'JPEG', quality=q)
        return np.asarray(Image.open(buf).convert('RGB'))
    out = {}
    for name, below in (('same', squeeze(img[600:])), ('wide', squeeze(img[600:], 900)), ('narrow', squeeze(img[600:], 420)), ('shifted', squeeze(img[620:]))):
        out[name] = analyze(squeeze(img[:600]), below)[0]['why']
    return out


def skipped():
    """跨縫的塊都不該翻：只有標點。"""
    img = scene()
    b = balloon(img, [100, 420, 400, 800])
    a = talk(img, 250, 500, 6)
    return {'marks': short(analyze(*cut(img), [K.det(a)], [b], '……')[0]), 'korean': short(analyze(*cut(img), [K.det(a)], [b], '한국어로 말해요', conf=0.4)[0])}


class Sides:
    """假的找字：接起來那條、上張、下張各回各的框（框都用接起來那條的座標寫，下張的自動減掉縫）。"""

    def __init__(self, canvas, above, below, joined, up, low, bubbles=()):
        self.seen = []
        self.rows = [(canvas, 0, joined, bubbles), (above, 0, up, ()), (below, above.shape[0], low, ())]

    def detect(self, rgb):
        self.seen.append(list(rgb.shape[:2]))
        for im, y0, page, bubbles in self.rows:
            if im.shape == rgb.shape and np.array_equal(im, rgb):
                move = [dict(d, box=[d['box'][0], d['box'][1] - y0, d['box'][2], d['box'][3] - y0]) for d in page]
                return {'page': move, 'tiles': [], 'bubbles': [K.det(b, 'bubble') for b in bubbles], 'ms': {'page': 1, 'tiles': 1}}
        raise AssertionError('unknown image')


def alone():
    """框外的字：縫切過下面那行大字，上面緊貼著一行標題（plans/yakuru-webtoon-join.md〈設計一〉第 4 節）。
    title＝標題在上張自成一塊；half＝直排兩欄，短的那欄整欄在上張，但在上張本來就和切到的那欄是一塊；bubble＝兩行在同一個跨縫的對話框裡；
    unseen＝上張沒找到標題；inside＝接起來那條把兩行框成一個；stuck＝同上，但上張只找到標題的前兩個字，切不開；below＝標題換到縫的下面。"""
    def go(kind):
        img = scene()
        img[:, 30:570] = 255
        img[:, 420:470] = (120, 90, 80)
        size, x = 48, 100
        box = K.pad(K.htext(img, x, SEAM - 24, 1, 5, size), 4)
        ty = SEAM + 24 + 36 if kind == 'below' else SEAM - 24 - 36 - size
        title = K.pad(K.htext(img, x, ty, 1, 5, size), 4)
        if kind == 'half':
            img = scene()
            img[:, 30:570] = 255
            img[:, 420:470] = (120, 90, 80)
            box, title = (K.pad(K.column(img, x + dx, SEAM - 24 - 3 * 55, n, size), 4) for dx, n in ((72, 6), (0, 3)))
        both = [min(box[0], title[0]), min(box[1], title[1]), max(box[2], title[2]), max(box[3], title[3])]
        above, below = cut(img)
        half_up, half_low = [box[0], box[1], box[2], SEAM], [box[0], SEAM, box[2], box[3]]
        up = {'title': [T.free(title), K.det(half_up)], 'inside': [T.free(title), K.det(half_up)], 'stuck': [T.free([title[0], title[1], title[0] + 112, title[3]]), K.det(half_up)],
              'half': [T.free(title), T.free(half_up)],
              'bubble': [T.free(title), K.det(half_up)], 'unseen': [T.free(half_up)], 'below': [T.free(half_up)]}[kind]
        low = [T.free(title), K.det(half_low)] if kind == 'below' else [T.free(half_low)]
        make = K.det if kind == 'bubble' else T.free
        joined = [make(both)] if kind in ('inside', 'stuck') else [make(title), make(box)]
        models = Models([], [], '大きい文字')
        models.detector = Sides(img, above, below, joined, up, low, [[60, 440, 410, 720]] if kind == 'bubble' else ())
        res = W.join_analyze(models, {'above': side(above), 'below': side(below), 'fonts': {'above': 48}})
        out = {'joined': res['joined'], 'why': res['why'], 'finds': len(models.detector.seen), 'ids': [b['id'] for b in res['blocks']],
               'blocks': sorted([[len(b['parts']), b['skip'], b['box'][1] < SEAM < b['box'][3], b['src'] != ''] for b in res['blocks']], key=str)}
        if kind in ('title', 'below', 'inside'):
            got = W.join_render(Models([], [], []), {'above': side(above), 'below': side(below), 'targetLang': 'zh-TW', 'blocks': res['blocks'],
                                                     'items': [{'id': b['id'], 'dst': '好的'} for b in res['blocks'] if b['skip'] is None]})
            alpha = np.concatenate([patch(got['patches'][n], im.shape) for n, im in (('above', above), ('below', below))])[..., 3]
            out['onTitle'] = int((alpha[title[1]:title[3], title[0]:title[2]] > 0).sum())
            out['onText'] = bool((alpha[box[1] + 8:box[3] - 8, box[0] + 8:box[2] - 8] > 0).any())
        return out
    return {k: go(k) for k in ('title', 'half', 'bubble', 'unseen', 'inside', 'stuck', 'below')}


def alone_widths():
    """標題在下張、下張和上張不同寬：單張找到的框是下張自己的像素，換到接起來那條的座標才認得出同一段字
    （plans/yakuru-webtoon-join.md〈設計一〉第 4 節）。"""
    def go(w):
        img = scene()
        img[:, 30:570] = 255
        img[:, 420:470] = (120, 90, 80)
        size, x = 48, 100
        box = K.pad(K.htext(img, x, SEAM - 24, 1, 5, size), 4)
        title = K.pad(K.htext(img, x, SEAM + 24 + 36, 1, 5, size), 4)
        above, low = cut(img)
        below = J.resize(low, w, low.shape[0] * w // low.shape[1])

        def own(b):                                                       # 接起來那張的座標 → 下張自己的像素
            return [round(v * w / 600) for v in (b[0], b[1] - SEAM, b[2], b[3] - SEAM)]

        class Own(Sides):
            def detect(self, rgb):
                if rgb.shape == below.shape and np.array_equal(rgb, below):
                    return {'page': [T.free(own(title)), K.det(own([box[0], SEAM, box[2], box[3]]))], 'tiles': [], 'bubbles': [], 'ms': {'page': 1, 'tiles': 1}}
                return super().detect(rgb)
        models = Models([], [], '大きい文字')
        models.detector = Own(J.Seam(above, below).canvas, above, low, [T.free(title), T.free(box)], [T.free([box[0], box[1], box[2], SEAM])], [])
        res = W.join_analyze(models, {'above': side(above), 'below': side(below), 'fonts': {'above': 48}})
        return [res['joined'], res['why'], sorted([[len(b['parts']), b['skip'], b['box'][1] < SEAM < b['box'][3], b['src'] != ''] for b in res['blocks']], key=str)]
    return {'wide': go(900), 'narrow': go(420)}


# ---------------------------------------------------------------- 補丁

def patches():
    """框外全透明；框內不透明、原字擦掉、譯文橫過縫；別塊的字一個像素都不在補丁裡；兩張單張譯圖上已貼的半句整個蓋掉。"""
    img = scene()
    b = balloon(img, [100, 420, 400, 800])
    a = talk(img, 250, 490, 7)
    near = talk(img, 500, 520, 6, 1)
    above, below = cut(img)
    res, _ = analyze(above, below, [K.det(a), T.free(near)], [b])
    out = draw(above, below, res)
    up, lo = patch(out['patches']['above'], above.shape), patch(out['patches']['below'], below.shape)
    alpha = np.concatenate([up, lo])[..., 3]
    x1, y1, x2, y2 = b
    outside = np.ones(alpha.shape, bool)
    outside[y1:y2, x1:x2] = False
    dirty = img.copy()
    dirty[540:596, 200:300] = (255, 0, 0)             # 單張把半句翻了貼在框裡
    dirty[604:660, 200:300] = (255, 0, 0)
    done = np.concatenate([put(dirty[:SEAM], up), put(dirty[SEAM:], lo)])
    red = int(((done[..., 0] > 200) & (done[..., 1] < 60)).sum())
    text = np.abs(done.astype(int) - img.astype(int)).max(axis=2) > 40
    frame = np.abs(done.astype(int) - img.astype(int)).max(axis=2)
    ring = np.zeros(alpha.shape, np.uint8)
    cv2.ellipse(ring, ((x1 + x2) // 2, (y1 + y2) // 2), ((x2 - x1) // 2 - 2, (y2 - y1) // 2 - 2), 0, 0, 360, 1, 3)
    return {'drawnIds': out['drawnIds'], 'alphas': sorted(int(v) for v in np.unique(alpha)), 'outside': int(alpha[outside].sum()), 'corner': int(alpha[y1:y1 + 20, x1:x1 + 20].sum()),
            'center': [int(alpha[SEAM - 1, 200:300].min()), int(alpha[SEAM, 200:300].min())], 'near': int(alpha[near[1]:near[3], near[0]:near[2]].sum()), 'red': red,
            'changed': [bool(text[:SEAM].any()), bool(text[SEAM:].any())], 'ring': int(frame[ring > 0].max()), 'tight': [p['box'] for p in out['patches'].values()],
            'keys': [sorted(out), sorted(out['patches']['above'])], 'stats': [out['stats']['items'], out['stats']['drawn']]}


def notch():
    """有東西從框外蓋住一段框線、伸進框裡，單張擦字時弄髒了它：補丁要把它蓋回原樣；框的四角、框外的不蓋。"""
    img = scene()
    b = balloon(img, [100, 420, 400, 800])
    a = talk(img, 250, 490, 7)
    cv2.circle(img, (112, 560), 14, (40, 90, 160), -1)
    above, below = cut(img)
    res, _ = analyze(above, below, [K.det(a)], [b])
    out = draw(above, below, res)
    dirty = above.copy()
    cv2.circle(dirty, (118, 560), 7, (255, 0, 0), -1)
    done = put(dirty, patch(out['patches']['above'], above.shape))
    alpha = patch(out['patches']['above'], above.shape)[..., 3]
    x1, y1, x2, _y = b
    return {'joined': res['joined'], 'red': int(((done[..., 0] > 200) & (done[..., 1] < 60)).sum()), 'back': bool(np.array_equal(done[550:571, 110:127], img[550:571, 110:127])),
            'corner': int(alpha[y1:y1 + 20, x1:x1 + 20].sum()), 'outside': int(alpha[:, :x1].sum() + alpha[:, x2:].sum() + alpha[:y1].sum())}


def widths():
    """下張寬 900、上張寬 600：下張的補丁是它自己的像素；沒改的地方照原圖、不是縮過再放大的。"""
    img = scene()
    b = balloon(img, [100, 420, 400, 800])
    a = talk(img, 250, 490, 7)
    above = img[:SEAM]
    big = cv2.resize(img[SEAM:], (900, 900), interpolation=cv2.INTER_CUBIC)
    big = np.clip(big.astype(int) + np.random.default_rng(5).integers(-6, 7, big.shape), 0, 255).astype(np.uint8)
    res, _ = analyze(above, big, [K.det(a)], [b])
    out = draw(above, big, res)
    lo = patch(out['patches']['below'], big.shape)
    on = lo[..., 3] > 0
    same = (lo[..., :3] == big).all(axis=2)[on].mean()
    ys, xs = np.nonzero(on)
    return {**short(res), 'box': out['patches']['below']['box'], 'span': [int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())], 'same': round(float(same), 3)}


def one_side():
    """只剩一邊有東西要改的，另一邊是 null；一塊都沒畫的兩邊都是 null。"""
    img = scene()
    b = balloon(img, [100, 420, 400, 800])
    a = talk(img, 250, 490, 7)
    above, below = cut(img)
    res, _ = analyze(above, below, [K.det(a)], [b])
    none = W.join_render(Models([], [], []), {'above': side(above), 'below': side(below), 'targetLang': 'zh-TW', 'blocks': res['blocks'], 'items': []})
    lone = json.loads(json.dumps(res['blocks']))
    lone[0].update(kind='free', bubble=None, box=[a[0], a[1], a[2], 560], parts=[[a[0], a[1], a[2], 560]])
    up = W.join_render(Models([], [], []), {'above': side(above), 'below': side(below), 'targetLang': 'zh-TW', 'blocks': lone, 'items': [{'id': lone[0]['id'], 'dst': '好'}]})
    return {'none': [none['patches'], none['originals']], 'noneDrawn': none['drawnIds'], 'up': [[up[k]['above'] is not None, up[k]['below'] is None] for k in ('patches', 'originals')]}


def transparent():
    """透明底的圖（對話框裡面、框外的白地都是透明的，單張譯圖上已貼了半句）：補丁和同一張不透明圖的逐像素相同，
    貼上去之後舊譯文、白色字形都不剩（plans/yakuru-webtoon-join.md〈設計一〉第 4 節）。"""
    def clear(half):
        a = np.where((half == 255).all(axis=2), 0, 255).astype(np.uint8)
        return np.dstack([np.where(a[..., None] > 0, half, 0), a])          # 透明處的 RGB 是黑的：不能直接拿來用

    def go(img, det, bubbles, box, **more):
        above, below = cut(img)
        res, _ = analyze(above, below, [det], bubbles, **more)
        solid = draw(above, below, res, '好')['patches']
        rgba = [clear(above), clear(below)]
        sides = {n: dict(side(h), imageBase64=T.png_b64(v)) for n, h, v in zip(('above', 'below'), (above, below), rgba)}
        out = W.join_render(Models([], [], []), {**sides, 'targetLang': 'zh-TW', 'blocks': res['blocks'],
                                                 'items': [{'id': x['id'], 'dst': '好'} for x in res['blocks'] if x['skip'] is None]})['patches']
        up, lo = patch(out['above'], above.shape), patch(out['below'], below.shape)
        done = np.concatenate(rgba)
        x1, y1, x2, y2 = box
        done[540:596, 220:280] = done[604:660, 220:280] = (255, 0, 0, 255)     # 單張把半句翻了貼在框裡
        both = np.concatenate([up, lo])
        done[both[..., 3] > 0] = both[both[..., 3] > 0]
        inner = done[y1:y2, x1:x2]
        return {'same': bool(np.array_equal(up, patch(solid['above'], above.shape)) and np.array_equal(lo, patch(solid['below'], below.shape))),
                'alphas': sorted(int(v) for v in np.unique(both[..., 3])), 'red': int(((inner[..., 0] > 200) & (inner[..., 1] < 60) & (inner[..., 3] > 0)).sum()),
                'holes': int((both[540:660, 220:280, 3] < 255).sum()), 'corner': int(both[..., 3][y1:y1 + 12, x1:x1 + 12].max())}

    img = scene()
    b = balloon(img, [100, 420, 400, 800])
    a = talk(img, 250, 490, 7)
    loose = scene()
    loose[380:820, 150:350] = 255
    n, size = 5, 24
    t = K.pad(K.column(loose, 240, SEAM - size // 2 - 2 * (size + 4), n, size, step=size + 4), 4)
    return {'bubble': go(img, K.det(a), [b], b), 'free': go(loose, T.free(t), [], [150, 380, 350, 820], fonts={'above': 24})}


def originals():
    """originals 和 patches 同框、同不透明範圍，內容是收到的那張原圖（透明處合成白底）：疊在貼了半句的單張譯圖上，範圍內和原圖一樣
    （plans/yakuru-webtoon-join.md〈設計一〉第 9 節）。"""
    def go(above, below, rgba=(None, None)):
        res, _ = analyze(above, below, [K.det(a)], [b])
        sides = {n: dict(side(h), **({} if v is None else {'imageBase64': T.png_b64(v)})) for n, h, v in zip(('above', 'below'), (above, below), rgba)}
        out = draw(above, below, res, '好', sides)
        row = []
        for name, img, clear in zip(('above', 'below'), (above, below), rgba):
            new, old = (patch(out[k][name], img.shape) for k in ('patches', 'originals'))
            on = old[..., 3] > 0
            base = np.dstack([img, np.full(img.shape[:2], 255, np.uint8)]) if clear is None else clear.copy()
            y, x = (int(v) for v in np.argwhere(on).mean(axis=0))
            base[y - 20:y + 20, x - 30:x + 30] = (255, 0, 0, 255)               # 單張把半句翻了貼在框裡
            back = base.copy()
            back[on] = old[on]
            red = (back[..., 0] > 200) & (back[..., 1] < 60) & (back[..., 3] > 0)
            row.append({'box': out['originals'][name]['box'] == out['patches'][name]['box'], 'alpha': bool(np.array_equal(old[..., 3], new[..., 3])),
                        'pixels': bool(np.array_equal(old[on][:, :3], img[on])), 'blank': int(old[~on].sum()), 'drawn': bool((new[..., :3] != old[..., :3]).any()),
                        'red': int(red.sum()), 'keys': sorted(out['originals'][name])})
        return row

    img = scene()
    b = balloon(img, [100, 420, 400, 800])
    a = talk(img, 250, 490, 7)
    above, below = cut(img)
    big = cv2.resize(below, (900, 900), interpolation=cv2.INTER_CUBIC)
    clear = [np.dstack([np.where((h == 255).all(axis=2)[..., None], 0, h), np.where((h == 255).all(axis=2), 0, 255).astype(np.uint8)]) for h in (above, below)]
    return {'plain': go(above, below), 'wide': go(above, big), 'clear': go(above, below, clear)}


def short_images():
    """高不到寬的圖整張拿；高過寬的只取一條，補丁的位置要加回去。"""
    img = scene()
    b = balloon(img, [100, 420, 400, 800])
    a = talk(img, 250, 490, 7)
    tall = np.concatenate([np.full((500, 600, 3), 90, np.uint8), img[:SEAM]])
    res, models = analyze(tall, img[SEAM:SEAM + 260], [K.det(a)], [b])
    out = draw(tall, img[SEAM:SEAM + 260], res)
    return {**short(res), 'seen': models.seen, 'above': out['patches']['above']['box'], 'below': out['patches']['below']['box']}


# ---------------------------------------------------------------- 協定

def protocol():
    img = scene()
    b = balloon(img, [100, 420, 400, 800])
    a = talk(img, 250, 490, 7)
    above, below = cut(img)
    st = W.State({})
    st.main = Models([K.det(a)], [b], 'これはせりふです')

    def call(cmd, **req):
        try:
            return W.handle(st, {'cmd': cmd, **req})
        except W.WorkerError as e:
            return [e.code, e.reason]
    both = {'above': side(above), 'below': side(below)}
    got = call('join-analyze', **both)
    drawn = call('join-render', **both, targetLang='zh-TW', blocks=got['blocks'], items=[{'id': 1, 'dst': '好'}])
    plain = call('render', **side(above), targetLang='zh-TW', items=[],
                 blocks=[dict(got['blocks'][0], box=[1, 1, 9, 9], parts=[[1, 1, 9, 9]], bubble=None, skip='outside')])
    return {'joined': got['joined'], 'drawn': drawn['drawnIds'], 'missing': call('join-analyze', above=both['above']),
            'size': call('join-analyze', above=dict(both['above'], width=599), below=both['below']),
            'fonts': [call('join-analyze', **both, fonts=f) for f in ([], {'above': 0}, {'above': 'x'})],
            'blocks': call('join-render', **both, blocks=[dict(got['blocks'][0], box=[0, 0, 10, 5000])], items=[]), 'plain': plain}


CASES = {f.__name__: f for f in (crossing, two_near, between_chars, free_text, outer, rows, jpeg_rows, skipped, alone, alone_widths, patches, notch, widths, one_side, transparent, originals,
                                 short_images, protocol)}


if __name__ == '__main__':
    sys.stdout.write(json.dumps(CASES[sys.argv[1]](), ensure_ascii=True) + '\n')
