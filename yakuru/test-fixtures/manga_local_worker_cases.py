# -*- coding: utf-8 -*-
"""manga_local_worker_cases.py：render/manga_local_worker.py 與 mangalocal/detect.py 的純函式案例（不要 torch、不要模型），
給 test/manga-local-worker.test.js 跑：python -I -B manga_local_worker_cases.py <render 資料夾>
stdout 只印一行 JSON：{ok, cases: {名稱: 結果}}；斷言在 Node 那邊做。
worker 用 importlib 從檔案路徑載入；模型一律換成假的（擦字模型回 None 或假物件、讀字器回固定字、找字回固定框）。
圖都是這裡畫的合成圖（白底對話框、網點底、透明 PNG）。
"""
import base64
import importlib.util
import io
import json
import os
import sys
import tempfile

import numpy as np
import cv2
from PIL import Image

RENDER = os.path.abspath(sys.argv[1])
sys.path.insert(0, RENDER)


def load_worker():
    spec = importlib.util.spec_from_file_location('mlw_under_test', os.path.join(RENDER, 'manga_local_worker.py'))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


W = load_worker()


# ---------------------------------------------------------------------------
# 合成圖與請求
# ---------------------------------------------------------------------------
def png_b64(arr):
    buf = io.BytesIO()
    Image.fromarray(arr).save(buf, format='PNG')
    return base64.b64encode(buf.getvalue()).decode('ascii')


def glyphs(img, box, f, color=(0, 0, 0)):
    """box 裡由右往左畫直排的假字（方框加十字）。"""
    x1, y1, x2, y2 = box
    g = int(round(0.8 * f))
    x = x2 - 3 - g
    while x >= x1 + 2:
        y = y1 + 3
        while y + g <= y2 - 3:
            cv2.rectangle(img, (x, y), (x + g, y + g), color, 2)
            cv2.line(img, (x, y + g // 2), (x + g, y + g // 2), color, 2)
            y += int(round(1.1 * f))
        x -= int(round(1.25 * f))


def tone(H, Wd, period=6):
    img = np.full((H, Wd, 3), 255, np.uint8)
    for y in range(period // 2, H, period):
        for x in range(period // 2 + (y // period % 2) * (period // 2), Wd, period):
            cv2.circle(img, (x, y), 2, (0, 0, 0), -1, cv2.LINE_AA)
    return img


def block(i, box, kind='bubble', bub=None, f=24, skip=None, parts=None):
    return {'id': i, 'box': list(box), 'parts': [list(p) for p in (parts or [box])], 'kind': kind, 'bubble': bub,
            'dir': 'v', 'font': f, 'score': 0.9, 'neighbors': [], 'src': 'テスト', 'conf': 0.9, 'hitLimit': False,
            'skip': skip}


def req(img, blocks, items, png=None):
    H, Wd = img.shape[:2]
    return {'cmd': 'render', 'imageBase64': png or png_b64(img), 'mediaType': 'image/png', 'width': Wd, 'height': H,
            'targetLang': 'zh-TW', 'blocks': blocks, 'items': items}


def decode(res):
    im = Image.open(io.BytesIO(base64.b64decode(res['base64'])))
    im.load()
    return im


class FakeInp:
    """假的擦字模型：遮罩內塗 200（只看流程，不看補得好不好）。"""
    def __init__(self):
        self.calls = 0

    def run(self, rgb, mask):
        self.calls += 1
        o = rgb.copy()
        o[mask] = 200
        return o


class FakeModels:
    """render 用的假模型組：擦字模型回 None（＝OpenCV TELEA）或給定的物件。"""
    def __init__(self, inp=None, device='cpu'):
        self.device = device
        self.reader_name = 'manga-ocr'
        self._inp = inp

    def inpainter(self):
        return self._inp


# ---------------------------------------------------------------------------
# (b) render
# ---------------------------------------------------------------------------
def two_bubbles():
    """白底兩個對話框各一塊直排字；只畫第 1 塊。"""
    img = np.full((480, 640, 3), 255, np.uint8)
    cv2.ellipse(img, (460, 240), (120, 190), 0, 0, 360, (0, 0, 0), 3)
    cv2.ellipse(img, (170, 240), (120, 190), 0, 0, 360, (0, 0, 0), 3)
    b1, b2 = [430, 150, 490, 330], [140, 150, 200, 330]
    glyphs(img, b1, 24)
    glyphs(img, b2, 24)
    return img, [block(1, b1, 'bubble', [340, 50, 580, 430]), block(2, b2, 'bubble', [50, 50, 290, 430])]


def case_render_basic():
    img, blocks = two_bubbles()
    res = W.render(FakeModels(), req(img, blocks, [{'id': 1, 'dst': '今天天氣很好'}]))
    out = np.asarray(decode(res).convert('RGB'))
    b1, b2 = blocks[0]['box'], blocks[1]['box']
    ch = np.any(out != img, axis=2)
    return {'ok': res['ok'], 'drawnIds': res['drawnIds'], 'size': [res['width'], res['height']], 'imgSize': list(out.shape[:2]),
            'mediaType': res['mediaType'], 'stats': {k: res['stats'].get(k) for k in ('items', 'drawn', 'missed', 'filled', 'inpainted', 'fallback')},
            'changedIn1': int(ch[b1[1]:b1[3], b1[0]:b1[2]].sum()), 'changedOutside1': int(ch.sum() - ch[b1[1] - 20:b1[3] + 20, b1[0] - 20:b1[2] + 20].sum()),
            'block2Same': bool((out[b2[1]:b2[3], b2[0]:b2[2]] == img[b2[1]:b2[3], b2[0]:b2[2]]).all()),
            'degraded': res.get('degraded', False)}


def overlap_page():
    """網點底上兩塊框外字、字框重疊約 25%（不是單色 → ink2 遮罩）。"""
    img = tone(300, 360)
    b1, b2 = [60, 60, 300, 140], [60, 120, 300, 200]
    cv2.putText(img, 'AAAA', (70, 115), cv2.FONT_HERSHEY_SIMPLEX, 1.6, (0, 0, 0), 5, cv2.LINE_AA)
    cv2.putText(img, 'BBBB', (70, 185), cv2.FONT_HERSHEY_SIMPLEX, 1.6, (0, 0, 0), 5, cv2.LINE_AA)
    return img, [block(1, b1, 'free', None, 40), block(2, b2, 'free', None, 40)]


def case_render_keep():
    """不畫的塊原圖一個像素都不動：(1) 第 2 塊不在 items；(2) 第 2 塊在 items 但譯文長到排不下（tooLong，
    排版後才知道 → 併進硬禁區重算第 1 塊的 probe）；(3) 第 2 塊 skip。三種都要第 2 塊框內 0 像素被改。"""
    img, blocks = overlap_page()
    b2 = blocks[1]['box']
    out = {}
    long_dst = '今天天氣很好我們一起去公園散步' * 12
    variants = (('notInItems', blocks, [{'id': 1, 'dst': '今天'}]),
                ('tooLong', blocks, [{'id': 1, 'dst': '今天'}, {'id': 2, 'dst': long_dst}]),
                ('skip', [blocks[0], dict(blocks[1], skip='sfx')], [{'id': 1, 'dst': '今天'}, {'id': 2, 'dst': '好'}]))
    for name, bl, items in variants:
        res = W.render(FakeModels(), req(img, bl, items))
        o = np.asarray(decode(res).convert('RGB'))
        ch = np.any(o != img, axis=2)
        out[name] = {'drawnIds': res['drawnIds'], 'inB2': int(ch[b2[1]:b2[3], b2[0]:b2[2]].sum()),
                     'changed': int(ch.sum()), 'tooLong': res['stats'].get('tooLong', 0), 'fallback': res['stats'].get('fallback', 0)}
    return out


def case_render_redo():
    """第 2 塊排版後才知道排不下 → 第 1 塊重算 probe，假裝重算後擦不掉（missed）或遮罩幾乎沒了：第 1 塊也不能畫、
    原圖一個像素都不動；第 3 塊疊著第 1 塊，要再重算一次才不會擦到第 1 塊。fine＝重算後沒事，照畫。"""
    img, blocks = overlap_page()
    cv2.putText(img, 'CCCC', (70, 60), cv2.FONT_HERSHEY_SIMPLEX, 1.6, (0, 0, 0), 5, cv2.LINE_AA)
    b3 = [60, 8, 300, 80]
    blocks.append(block(3, b3, 'free', None, 40))
    items = [{'id': 1, 'dst': '今天'}, {'id': 2, 'dst': '今天天氣很好我們一起去公園散步' * 12}, {'id': 3, 'dst': '好啊'}]
    er, out = W.mod('erase'), {}
    real = er.probe
    for name in ('missed', 'empty', 'fine'):
        def fake(rgb, b, others, keep=None, name=name):
            p = real(rgb, b, others, keep=keep)
            if b['id'] == 1 and keep:
                if name == 'missed':
                    p['missed'] = True
                elif name == 'empty':
                    p['mask'] = p['mask'].copy()
                    p['mask'][:, 6:] = False
            return p
        er.probe = fake
        try:
            res = W.render(FakeModels(), req(img, blocks, items))
        finally:
            er.probe = real
        ch = np.any(np.asarray(decode(res).convert('RGB')) != img, axis=2)
        x1, y1, x2, y2 = blocks[0]['box']
        out[name] = {'drawnIds': res['drawnIds'], 'inB1': int(ch[y1:y2, x1:x2].sum()), 'in3': int(ch[b3[1]:y1, x1:x2].sum()),
                     'stats': {k: res['stats'].get(k) for k in ('items', 'planned', 'drawn', 'missed', 'tooLong', 'unrenderable')}}
    return out


def case_render_alpha():
    """透明 PNG：底全透明、字是不透明的黑字（框外字）。擦字遮罩聯集 ∪ 譯文 alpha > 0 變不透明；
    其餘 alpha 照原樣（0）。舊做法只有像素差（原字的形狀）變不透明＝白色剪影、擦除範圍其餘仍透明。"""
    H, Wd = 300, 300
    rgba = np.zeros((H, Wd, 4), np.uint8)
    lay = np.zeros((H, Wd, 3), np.uint8)
    box = [120, 40, 180, 260]
    glyphs(lay, box, 24, (255, 255, 255))
    ink = lay[..., 0] > 0
    rgba[ink] = (0, 0, 0, 255)
    buf = io.BytesIO()
    Image.fromarray(rgba, 'RGBA').save(buf, format='PNG')
    b64 = base64.b64encode(buf.getvalue()).decode('ascii')
    work = np.full((H, Wd, 3), 255, np.uint8)
    work[ink] = 0
    res = W.render(FakeModels(), req(work, [block(1, box, 'free', None, 24)], [{'id': 1, 'dst': '好'}], png=b64))
    im = decode(res)
    a = np.asarray(im.convert('RGBA'))
    op = a[..., 3] > 0
    inner = np.zeros((H, Wd), bool)
    inner[box[1] + 3:box[3] - 3, box[0] + 3:box[2] - 3] = True
    far = np.ones((H, Wd), bool)
    far[box[1] - 30:box[3] + 30, box[0] - 30:box[2] + 30] = False
    ghost = ink & (a[..., :3].min(axis=2) > 200) & op
    return {'mode': im.mode, 'drawnIds': res['drawnIds'], 'opaqueInBox': round(float(op[inner].mean()), 4),
            'opaqueFar': int(op[far].sum()), 'inkPx': int(ink.sum()), 'opaquePx': int(op.sum()),
            'ghostOnlyGlyph': bool(op.sum() <= ink.sum() + 2000 and ghost.sum() > 0 and op[inner].mean() < 0.6)}


# ---------------------------------------------------------------------------
# #7／#8：擦字模型載入錯誤、退 CPU（可注入的假模型建法）
# ---------------------------------------------------------------------------
class Spy:
    def __init__(self):
        self.calls = []          # (種類, 裝置)
        self.clears = []         # empty_cache 被呼叫時有沒有例外還在處理中（True＝在 except 區塊裡）

    def install(self, det_oom=False, inp_oom=False, inp_broken=False):
        spy = self

        def mk_det(args, device):
            spy.calls.append(('detector', device))
            if det_oom and device == 'cuda':
                raise RuntimeError('CUDA out of memory (fake)')
            return object()

        def mk_reader(args, name, device):
            spy.calls.append(('reader:' + name, device))
            return object()

        def mk_inp(args, device):
            spy.calls.append(('inpainter', device))
            if inp_broken:
                raise RuntimeError('PytorchStreamReader failed (fake)')
            if inp_oom and device == 'cuda':
                raise RuntimeError('CUDA out of memory (fake)')
            return FakeInp()

        def clear():
            spy.clears.append(sys.exc_info()[0] is not None)
        W.make_detector, W.make_reader, W.make_inpainter = mk_det, mk_reader, mk_inp
        W.empty_cache = clear
        W.free_cuda = lambda: (True, 16 * W.GB)
        return self


def lama_args(d):
    """在 d（呼叫端的 TemporaryDirectory，用完就刪）放假的模型檔，回 worker 參數。"""
    ck = os.path.join(d, 'lama.ckpt')
    with open(ck, 'wb') as f:
        f.write(b'x')
    return {'detector_dir': d, 'ocr_dir': d, 'lama_ckpt': ck, 'vl_dir': None,
            'reader': 'manga-ocr', 'device': 'cuda'}


def with_tmp(fn):
    """給案例一個暫存資料夾，跑完（含案例丟例外）就刪。"""
    def run():
        with tempfile.TemporaryDirectory() as d:
            return fn(d)
    run.__doc__ = fn.__doc__
    return run


@with_tmp
def case_inpainter_errors(tmp):
    """#7：擦字模型檔壞 → RENDER_UNAVAILABLE/load:inpainter（不是 RENDER_FAILED exc:…）；檔不在 → hello 直接回錯。"""
    out = {}
    Spy().install(inp_broken=True)
    args = lama_args(tmp)
    m = W.Models(args, 'cpu', 'manga-ocr', eager=False)
    try:
        m.inpainter()
        out['broken'] = 'no error'
    except W.WorkerError as e:
        out['broken'] = [e.code, e.reason]
    # 走主迴圈的錯誤對應：handle → 回應
    st = W.State(args)
    st.main = m
    img, blocks = overlap_page()
    try:
        W.handle(st, dict(req(img, blocks, [{'id': 1, 'dst': '今天'}]), rid=1))
        out['renderBroken'] = 'no error'
    except W.WorkerError as e:
        out['renderBroken'] = [e.code, e.reason]
    Spy().install()
    args2 = lama_args(tmp)
    os.remove(args2['lama_ckpt'])
    try:
        W.State(args2).hello()
        out['helloMissing'] = 'no error'
    except W.WorkerError as e:
        out['helloMissing'] = [e.code, e.reason]
    return out


@with_tmp
def case_oom(tmp):
    """#8：(a) hello 時 cuda 建模型 OOM → 退 CPU；清顯存一律在 except 區塊外。
    (c) render 時擦字模型 OOM → 退 CPU 那組只建擦字模型（不建找字、讀字），回應 device cpu、degraded。"""
    out = {}
    spy = Spy().install(det_oom=True)
    args = lama_args(tmp)
    st = W.State(args)
    rep = st.hello()
    out['hello'] = {'device': rep['device'], 'reader': rep['reader'], 'calls': spy.calls, 'clearsInExcept': spy.clears}
    spy = Spy().install(inp_oom=True)
    st = W.State(args)
    st.main = W.Models(args, 'cuda', 'manga-ocr')
    spy.calls.clear()
    img, blocks = overlap_page()
    res = W.handle(st, req(img, blocks, [{'id': 1, 'dst': '今天'}]))
    out['render'] = {'ok': res['ok'], 'device': res.get('device'), 'degraded': res.get('degraded'), 'calls': spy.calls,
                     'clearsInExcept': spy.clears, 'drawnIds': res['drawnIds'], 'inpainted': res['stats'].get('inpainted')}
    return out


# ---------------------------------------------------------------------------
# (b) analyze（假的找字與讀字）
# ---------------------------------------------------------------------------
class FakeDet:
    def __init__(self, det):
        self.det = det

    def detect(self, rgb):
        return self.det


class FakeReader:
    calls = 0

    def __init__(self, conf=0.8, text='こんにちは'):
        self.conf, self.text = conf, text

    def read_batch(self, crops):
        self.calls += 1
        return [{'text': self.text, 'raw': self.text, 'conf': self.conf, 'hitLimit': False} for _ in crops]


def case_analyze():
    img, blocks = two_bubbles()
    r = {'imageBase64': png_b64(img), 'mediaType': 'image/png', 'width': 640, 'height': 480}
    word = [425.0, 145.0, 495.0, 335.0]

    def go(page, bubbles, reader=None, png=None, **attrs):
        m = FakeModels()
        m.detector = FakeDet({'page': page, 'tiles': [], 'bubbles': bubbles, 'ms': {}})
        m.reader = reader or FakeReader()
        for k, v in attrs.items():
            setattr(m, k, v)
        return W.analyze(m, dict(r, imageBase64=png or r['imageBase64']))

    def head(x):
        return [x['ok'], x['why'], x['reader'], len(x['blocks'])]

    def pick(x):
        return {k: x['blocks'][0][k] for k in ('id', 'kind', 'dir', 'src', 'skip', 'bubble')} if x['blocks'] else None
    bub = go([{'box': word, 'cls': 'text_bubble', 'score': 0.9}], [{'box': [340.0, 50.0, 580.0, 430.0], 'score': 0.9}])
    free = go([{'box': word, 'cls': 'text_free', 'score': 0.9}], [])
    rd = FakeReader()
    empty = go([], [], reader=rd)
    lazy = go([], [], reader_name=None, want_reader='manga-ocr')
    # 「沒有字」的信心門檻分讀字器：同一塊（找字分數 0.3、信心 0.5），manga-ocr 擋、paddle 不擋 → worker 有把讀字器名交給分類
    faint = [{'box': word, 'cls': 'text_free', 'score': 0.3}]
    by_reader = {n: go(faint, [], reader=FakeReader(0.5), reader_name=n)['blocks'][0]['skip'] for n in ('manga-ocr', 'paddle')}
    # 讀出的字用量到的字級塞不進框 → 字級改小（給擦字、貼字用）；被擋的塊讀到的字不可信，字級照原樣
    full = [{'box': word, 'cls': 'text_free', 'score': 0.9}]
    fonts = {'few': go(full, []), 'many': go(full, [], reader=FakeReader(text='本日は晴天なり' * 7)),
             'skipped': go(full, [], reader=FakeReader(text='そうです' * 35))}
    fonts = {k: [v['blocks'][0]['font'], v['blocks'][0]['skip']] for k, v in fonts.items()}
    md = W.manga_render().detector()
    tinted = img.copy()
    tinted[:, :160] = (230, 180, 40)
    clear = np.dstack([tinted, np.where(np.arange(640) < 160, 0, 255).astype(np.uint8)[None, :].repeat(480, axis=0)])
    colors = {}
    for name, arr in (('gray', img), ('tinted', tinted), ('transparent', clear)):
        c = go([], [], png=png_b64(arr))['color']
        colors[name] = [c, isinstance(c, float), c == round(c, 4)]
    colors['expect'] = round(md.colorful_frac(tinted), 4)
    return {'colors': colors, 'fonts': fonts, 'bubble': head(bub), 'block': pick(bub), 'freeOnly': head(free), 'freeBlock': pick(free),
            'empty': head(empty), 'emptyReads': rd.calls, 'lazyReader': lazy['reader'], 'faintByReader': by_reader,
            'mangaField': ['manga' in x for x in (bub, free, empty)]}


# ---------------------------------------------------------------------------
# analyze：讀字前塗掉標音（只換送讀字的裁圖）
# ---------------------------------------------------------------------------
def ruby_page():
    """左半頁有標音、右半頁沒有，各兩欄正文。回 (有標音的整頁, 只有正文的整頁)。"""
    img = np.full((260, 360, 3), 255, np.uint8)

    def col(x, y, n, size, step):
        for k in range(n):
            top = y + k * step
            cv2.rectangle(img, (x, top), (x + size - 1, top + size - 1), (0, 0, 0), max(1, int(round(size / 16))))
            cv2.line(img, (x, top + size // 2), (x + size // 2, top + size // 2), (0, 0, 0), max(1, int(round(size / 16))))
    for off in (0, 200):
        col(off + 90, 10, 5, 40, 46)
        col(off + 20, 10, 5, 40, 46)
    plain = img.copy()
    col(134, 12, 3, 16, 18)
    return img, plain


class RecordingReader(FakeReader):
    def read_batch(self, crops):
        self.seen = [np.asarray(c).copy() for c in crops]
        return FakeReader.read_batch(self, crops)


def case_analyze_ruby():
    img, plain = ruby_page()
    boxes = [[0, 0, 160, 260], [200, 0, 360, 260]]
    B, R = W.mod('boxes'), W.mod('ruby')
    real_build, real_mask = B.build_blocks, R.mask_ruby

    def build(work, det):
        return [{'id': i, 'box': list(b), 'parts': [list(b)], 'kind': 'free', 'bubble': None, 'dir': 'v', 'font': 40,
                 'score': 0.9, 'neighbors': []} for i, b in enumerate(boxes, 1)]

    def go(mask):
        calls, held = [], {}

        class Det(FakeDet):
            def detect(self, rgb):
                held['work'], held['before'] = rgb, rgb.copy()
                return self.det

        def spy(crop_rgb, dir, font):
            calls.append([list(crop_rgb.shape), dir, font])
            return mask(crop_rgb, dir, font)
        B.build_blocks, R.mask_ruby = build, spy
        m = FakeModels()
        m.detector = Det({'page': [], 'tiles': [], 'bubbles': [], 'ms': {}})
        m.reader = RecordingReader()
        try:
            res = W.analyze(m, {'imageBase64': png_b64(img), 'mediaType': 'image/png', 'width': 360, 'height': 260})
        finally:
            B.build_blocks, R.mask_ruby = real_build, real_mask

        def same(i, page):
            x1, y1, x2, y2 = boxes[i]
            return bool(np.array_equal(m.reader.seen[i], page[y1:y2, x1:x2]))
        return {'ok': res['ok'], 'calls': calls, 'boxes': [b['box'] for b in res['blocks']],
                'seenPlain': [same(0, plain), same(1, plain)], 'seenOriginal': [same(0, img), same(1, img)],
                'workIntact': bool(np.array_equal(held['work'], held['before']) and np.array_equal(held['work'], img))}

    def boom(crop_rgb, dir, font):
        crop_rgb[:] = 0        # 丟例外前先弄髒傳進去的陣列：原圖與送讀的圖都不能受影響
        raise ValueError('fake')
    return {'masked': go(real_mask), 'raises': go(boom)}


# ---------------------------------------------------------------------------
# (c) check_blocks 的拒絕案例
# ---------------------------------------------------------------------------
def case_check_blocks():
    good = block(1, [10, 10, 50, 90])
    out = {}

    def tryit(name, blocks):
        try:
            W.check_blocks(blocks, 100, 100)
            out[name] = 'ok'
        except W.WorkerError as e:
            out[name] = [e.code, e.reason]
    tryit('good', [good])
    tryit('boxOut', [dict(good, box=[10, 10, 101, 90])])
    tryit('boxNeg', [dict(good, box=[-1, 10, 50, 90])])
    tryit('boxEmpty', [dict(good, box=[50, 10, 50, 90])])
    tryit('boxFloat', [dict(good, box=[10.5, 10, 50, 90])])
    tryit('partOut', [dict(good, parts=[[10, 10, 50, 120]])])
    tryit('bubbleOut', [dict(good, bubble=[0, 0, 200, 100])])
    tryit('dupId', [good, dict(good)])
    tryit('idZero', [dict(good, id=0)])
    tryit('idBool', [dict(good, id=True)])
    tryit('fontBig', [dict(good, font=101)])
    tryit('fontZero', [dict(good, font=0)])
    tryit('partsMany', [dict(good, parts=[[10, 10, 50, 90]] * (W.MAX_PARTS + 1))])
    tryit('partsMax', [dict(good, parts=[[10, 10, 50, 90]] * W.MAX_PARTS)])
    tryit('partsEmpty', [dict(good, parts=[])])
    tryit('kind', [dict(good, kind='caption')])
    tryit('skip', [dict(good, skip='maybe')])
    tryit('tooMany', [dict(good, id=k + 1) for k in range(W.MAX_BLOCKS + 1)])
    tryit('srcLong', [dict(good, src='あ' * (W.MAX_SRC_CHARS + 1))])
    return out


# ---------------------------------------------------------------------------
# (d) detect.py 的純函式
# ---------------------------------------------------------------------------
def case_detect_pure():
    from mangalocal import detect as D
    rects = D.tile_rects(1000, 800)
    n = D.nms([{'box': [0, 0, 10, 10], 'score': 0.5}, {'box': [1, 1, 11, 11], 'score': 0.9},
               {'box': [20, 20, 30, 30], 'score': 0.4}, {'box': [0, 0, 10, 10], 'score': 0.45}], 0.5)
    n2 = D.nms([{'box': [0, 0, 10, 10], 'score': 0.5}, {'box': [5, 0, 15, 10], 'score': 0.9}], 0.5)
    return {'tiles': [list(r) for r in rects], 'tiles1': [list(r) for r in D.tile_rects(500, 300, 1, 1)],
            'nms': [d['score'] for d in n], 'nmsLowIou': [d['score'] for d in n2],
            'clamp': D.clamp_box([-5.123, 10.456, 1200.0, 7.0], 1000, 800),
            'clampSwap': D.clamp_box([50, 60, 40, 30], 100, 100),
            'torch': 'torch' in sys.modules}


CASES = {'renderBasic': case_render_basic, 'renderKeep': case_render_keep, 'renderRedo': case_render_redo, 'renderAlpha': case_render_alpha,
         'analyze': case_analyze, 'analyzeRuby': case_analyze_ruby, 'checkBlocks': case_check_blocks, 'detectPure': case_detect_pure,
         'inpainterErrors': case_inpainter_errors, 'oom': case_oom}


def main():
    res = {}
    for name, fn in CASES.items():
        try:
            res[name] = fn()
        except Exception as e:        # 案例本身壞掉：回錯誤類別（只是測試，訊息不含使用者資料）
            res[name] = {'error': '%s: %s' % (type(e).__name__, e)}
    print(json.dumps({'ok': True, 'cases': res}, ensure_ascii=True,
                     default=lambda o: o.tolist() if hasattr(o, 'tolist') else str(o)))


if __name__ == '__main__':
    main()
