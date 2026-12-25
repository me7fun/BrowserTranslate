# yakuru/test/manga-local-draw.test.js 用的案例：程式畫合成漫畫圖（對話框、框外字、黑底、網點底），
#   對 render/mangalocal/draw.py 跑 plan＋paint，量畫出來的像素與 info，一行 JSON 印到 stdout（Node 端斷言）。
# 用法：python -I -B manga_local_draw_cases.py   （只依賴 numpy、cv2、PIL；沒有畫字用的字型 → {"ok":true,"nofont":true}）
# 每個案例對應一條貼字規則（brief-E「要做的」第 2 點）；量法：
#   changed＝paint 前後不同的像素（paint 的輸入是「擦完」的圖：原字框填回底色）；
#   inside＝對話框內部（畫框前的白色連通區域）往內 2px；L1＝原文範圍 box 四周放寬 round(0.15×font)；
#   runs＝直排字塊裡，沿欄方向用空白列切開的墨跡段（看縱中橫／轉向）。

import json
import os
import sys

import numpy as np
import cv2

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'render'))

from mangalocal import draw as D  # noqa: E402

W, H = 640, 640


def page(bg=255):
    return np.full((H, W, 3), bg, np.uint8)


def bubble(img, c, axes, fill=255, line=0, th=3):
    cv2.ellipse(img, c, axes, 0, 0, 360, (fill, fill, fill), -1)
    cv2.ellipse(img, c, axes, 0, 0, 360, (line, line, line), th)


def inside_mask(c, axes, th=3):
    m = np.zeros((H, W), np.uint8)
    cv2.ellipse(m, c, (axes[0] - th, axes[1] - th), 0, 0, 360, 1, -1)
    return cv2.erode(m, np.ones((5, 5), np.uint8)).astype(bool)   # 再往內 2px（框線反鋸齒不碰）


def fake_glyphs(img, box, f, vertical, color=(0, 0, 0)):
    """在 box 裡畫假的原字（每格一個方框加十字），直排由右往左一欄欄排。"""
    x1, y1, x2, y2 = box
    g = int(round(0.8 * f))
    step = int(round(1.1 * f))
    if vertical:
        x = x2 - f
        while x >= x1:
            y = y1
            while y + g <= y2:
                cv2.rectangle(img, (x, y), (x + g, y + g), color, 2)
                cv2.line(img, (x, y + g // 2), (x + g, y + g // 2), color, 2)
                y += step
            x -= int(round(1.25 * f))
    else:
        y = y1
        while y + g <= y2:
            x = x1
            while x + g <= x2:
                cv2.rectangle(img, (x, y), (x + g, y + g), color, 2)
                cv2.line(img, (x + g // 2, y), (x + g // 2, y + g), color, 2)
                x += step
            y += int(round(1.3 * f))


def block(i, box, kind='bubble', bub=None, d='v', f=24, parts=None, skip=None):
    return {'id': i, 'box': list(box), 'parts': [list(p) for p in (parts or [box])], 'kind': kind, 'bubble': bub,
            'dir': d, 'font': f, 'score': 0.9, 'neighbors': [], 'src': 'x', 'conf': 1.0, 'hitLimit': False, 'skip': skip}


def probe(i, solid=True, bg=(255, 255, 255), ink=(0, 0, 0), light=False, box=None):
    return {'id': i, 'solid': solid, 'bg': list(bg) if bg is not None else None, 'ink': list(ink), 'light': light,
            'win': list(box or [0, 0, 1, 1]), 'mask': np.zeros((1, 1), bool)}


def erase_boxes(img, boxes, color):
    out = img.copy()
    for b in boxes:
        out[b[1]:b[3], b[0]:b[2]] = color
    return out


def runs(flags):
    idx = np.flatnonzero(np.diff(np.concatenate([[0], flags.astype(np.int8), [0]])))
    return [[int(idx[k]), int(idx[k + 1])] for k in range(0, len(idx), 2)]


def measure(name, rgb, erased, blocks, items, lang, probes, extra=None):
    report = []
    rgb0, erased0 = rgb.copy(), erased.copy()
    plans, st1 = D.plan(rgb, blocks, items, lang, probes, report=report)
    out, st2, info = D.paint(erased, plans)
    st = D.merge_stats(st1, st2)
    # 同輸入再跑一次：結果相同
    plans2, _ = D.plan(rgb, blocks, items, lang, probes)
    out2, _, info2 = D.paint(erased, plans2)
    changed = (out != erased).any(axis=2)
    g0 = cv2.cvtColor(erased, cv2.COLOR_RGB2GRAY).astype(np.int16)
    g1 = cv2.cvtColor(out, cv2.COLOR_RGB2GRAY).astype(np.int16)
    res = {'name': name, 'stats': st, 'statsPlan': st1, 'statsPaint': st2, 'info': info, 'report': report,
           'changed': int(changed.sum()), 'same': bool(out.tobytes() == out2.tobytes() and info == info2),
           'inputUntouched': bool((rgb == rgb0).all() and (erased == erased0).all()),
           'newDark': int((changed & (g1 < 100) & (g0 >= 100)).sum()),
           'newLight': int((changed & (g1 > 180) & (g0 <= 180)).sum()),
           'newWhite': int((changed & (g1 >= 240) & (g0 < 240)).sum())}
    ys, xs = np.nonzero(changed)
    res['changedBox'] = [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1] if len(xs) else None
    if extra:
        extra(res, out, changed, g1)
    return res


def outside(changed, box, pad):
    m = np.zeros(changed.shape, bool)
    x1, y1, x2, y2 = box
    m[max(0, y1 - pad):y2 + pad, max(0, x1 - pad):x2 + pad] = True
    return int((changed & ~m).sum())


def ink_wh(ink):
    ys = np.flatnonzero(ink.any(axis=1))
    xs = np.flatnonzero(ink.any(axis=0))
    if len(xs) == 0:
        return {'w': 0, 'h': 0, 'gap': 0}
    rs = runs(ink[ys[0]:ys[-1] + 1].any(axis=1))
    gap = max([rs[k + 1][0] - rs[k][1] for k in range(len(rs) - 1)] or [0])
    return {'w': int(xs[-1] - xs[0] + 1), 'h': int(ys[-1] - ys[0] + 1), 'gap': int(gap)}


def col_parts(res, g1):
    # 直排一欄：字塊（rect）去掉頭尾各一格後，中間那段墨跡的寬高與最大空白列（縱中橫／轉向的字在這段）
    q = res['info'][0]
    x1, y1, x2, y2 = q['rect']
    s = q['size']
    ink = g1[y1:y2, x1:x2] < 128
    t = max(2, int(round(0.15 * s)))     # 頭尾兩格的字形可能貼到格線：中間那段兩端各去掉 0.15 格
    return {'mid': ink_wh(ink[s + t:(y2 - y1) - s - t]), 'first': ink_wh(ink[:s]), 'last': ink_wh(ink[(y2 - y1) - s:])}


def alpha_mask(shape, plans):
    """譯文（含描邊）alpha > 0 的像素（整頁）。框線、線條是黑的，畫黑字改不到像素，要看 alpha。"""
    M = np.zeros(shape[:2], bool)
    for p in plans:
        x1, y1, x2, y2 = p['win']
        a = p['alpha'] > 0
        if p['oalpha'] is not None:
            a = a | (p['oalpha'] > 0)
        M[y1:y2, x1:x2] |= a
    return M


def tone_frame_case(name, dst, th=4, bub=True, invert=False):
    Hh, Ww = 700, 500
    img = np.full((Hh, Ww, 3), 235, np.uint8)            # 框外：淺灰
    X1, Y1, X2, Y2 = 204 - th, 154 - th, 250 + th, 476 + th     # 框外緣；框線 th px，內部固定 204..250 × 154..476
    inner = np.zeros((Hh, Ww), bool)
    inner[Y1 + th:Y2 - th, X1 + th:X2 - th] = True
    tone = np.full((Hh, Ww, 3), 255, np.uint8)
    for y in range(2, Hh, 5):
        for x in range(2 + (y // 5 % 2) * 2, Ww, 5):
            cv2.circle(tone, (x, y), 1, (60, 60, 60), -1, cv2.LINE_AA)
    img[inner] = tone[inner]
    frame = np.zeros((Hh, Ww), bool)
    frame[Y1:Y2, X1:X2] = True
    frame &= ~inner
    img[frame] = 0
    erased = img.copy()
    for k in range(5):
        y = 200 + 44 * k
        cv2.rectangle(img, (209, y + 2), (245, y + 38), (0, 0, 0), 3)
    if invert:                                           # 黑底白字、白框線
        img, erased = 255 - img, 255 - erased
    box = [204, 197, 250, 419]
    blk = block(1, box, 'bubble', [X1, Y1, X2, Y2] if bub else None, 'v', 40)
    pr = probe(1, solid=False, bg=None, ink=(255, 255, 255) if invert else (0, 0, 0), light=invert, box=box)
    plans, st = D.plan(img, [blk], [{'id': 1, 'dst': dst}], 'zh-TW', {1: pr})
    # 兩級的可排字範圍本身也不可以碰到框線、跨到框外（字剛好沒畫到那裡不算數）
    rg = D._Ranges(img, blk, pr, [])
    wx1, wy1, wx2, wy2 = rg.win
    U = np.zeros((Hh, Ww), bool)
    U[wy1:wy2, wx1:wx2] = rg.U(1, 40) | rg.U(2, 40)
    out, st2, info = D.paint(erased, plans)
    A = alpha_mask(img.shape, plans)
    return {'name': name, 'stats': D.merge_stats(st, st2), 'statsPlan': st, 'statsPaint': st2, 'info': info, 'report': [],
            'changed': int(np.any(out != erased, axis=2).sum()), 'same': True, 'inputUntouched': True,
            'alphaOnFrame': int((A & frame).sum()), 'alphaOutside': int((A & ~frame & ~inner).sum()), 'alphaPx': int(A.sum()),
            'rangeBad': int((U & ~inner).sum()), 'rangePx': int((U & inner).sum())}


def free_line_case(name, solid, f2, gap):
    img = page()
    box = [280, 200, 280 + f2 + 6, 200 + 4 * (f2 + 4) + 6]       # 直排一欄 4 字
    for k in range(4):
        y = box[1] + 3 + (f2 + 4) * k
        cv2.rectangle(img, (box[0] + 4, y + 2), (box[0] + f2, y + f2 - 2), (0, 0, 0), 2)
    erased = img.copy()
    erased[box[1]:box[3], box[0]:box[2]] = 255
    line = np.zeros((H, W), bool)
    lx = box[2] + gap
    line[box[1] - 60:box[3] + 60, lx:lx + 3] = True              # 3px 直線（人物輪廓）
    line[box[1] - 60:box[1] - 57, box[0] - 60:lx + 3] = True     # 上面一條橫線
    img[line] = 0
    erased[line] = 0
    pr = probe(1, solid=solid, bg=(255, 255, 255) if solid else None, box=box)
    plans, st = D.plan(img, [block(1, box, 'free', None, 'v', f2)], [{'id': 1, 'dst': '今天天氣很好我們一起去公園'}], 'zh-TW',
                       {1: pr})
    out, st2, info = D.paint(erased, plans)
    A = alpha_mask(img.shape, plans)
    return {'name': name, 'stats': D.merge_stats(st, st2), 'statsPlan': st, 'statsPaint': st2, 'info': info, 'report': [],
            'changed': int(np.any(out != erased, axis=2).sum()), 'same': True, 'inputUntouched': True,
            'alphaOnLine': int((A & line).sum()), 'linePx': int(line.sum())}


def free_frame_case(name, dst, th=2, invert=False, tone_only=False, halo=False, dense=False):
    """框外字在窄長方框裡（頁邊的廣告欄）、框外的畫面很碎（網點加雜線）：_free_art 放棄避開、走退路。
    tone_only＝沒有框、整頁都是連成片的密網點：分不出哪條是框線，退路的範圍不該被扣碎。
    halo＝字有白邊（字框裡是白的，網點從字框邊開始；cw-heian-p09 的金字塔圖）。
    dense＝有框，框外換成同樣的密網點（貼著框線）：網點在框線外側，照舊要擋。"""
    Hh, Ww, f2 = 700, 500, 40
    rs = np.random.RandomState(11)
    img = np.full((Hh, Ww, 3), 255, np.uint8)
    for y in range(2, Hh, 5):
        for x in range(2 + (y // 5 % 2) * 2, Ww, 5):
            cv2.circle(img, (x, y), 1, (60, 60, 60), -1, cv2.LINE_AA)
    for _ in range(900):                                 # 雜線：長 20～60px、粗 1～3px、方向不定
        x, y, a, n = rs.randint(0, Ww), rs.randint(0, Hh), rs.uniform(0, np.pi), rs.randint(20, 61)
        cv2.line(img, (int(x), int(y)), (int(x + n * np.cos(a)), int(y + n * np.sin(a))), (0, 0, 0), int(rs.randint(1, 4)))
    X1, Y1, X2, Y2 = 200 - th, 170 - th, 254 + th, 460 + th     # 框外緣；內部固定 200..254 × 170..460
    box = [204, 197, 250, 419]                           # 直排一欄 5 字，離左右框線 4px
    inner = np.zeros((Hh, Ww), bool)
    frame = np.zeros((Hh, Ww), bool)
    if tone_only or dense:
        yy, xx = np.mgrid[0:Hh, 0:Ww]
        img[:] = np.where(((xx // 2 + yy // 2) % 2 == 0)[..., None], 0, 255)    # 2px 棋盤格：斜著全連在一起
    if tone_only:
        if halo:
            img[box[1]:box[3], box[0]:box[2]] = 255
        inner[:] = True
    else:
        inner[Y1 + th:Y2 - th, X1 + th:X2 - th] = True
        frame[Y1:Y2, X1:X2] = True
        frame &= ~inner
        img[inner] = 255
        img[frame] = 0
    erased = img.copy()
    for k in range(5):
        y = 200 + 44 * k
        cv2.rectangle(img, (209, y + 2), (245, y + 38), (0, 0, 0), 3)
    if invert:                                           # 黑底白字、白框線
        img, erased = 255 - img, 255 - erased
    blk = block(1, box, 'free', None, 'v', f2)
    pr = probe(1, solid=False, bg=None, ink=(255, 255, 255) if invert else (0, 0, 0), light=invert, box=box)
    plans, st = D.plan(img, [blk], [{'id': 1, 'dst': dst}], 'zh-TW', {1: pr})
    rg = D._Ranges(img, blk, pr, [])
    wx1, wy1, wx2, wy2 = rg.win
    U = np.zeros((Hh, Ww), bool)
    U[wy1:wy2, wx1:wx2] = rg.U(1, f2) | rg.U(2, f2)
    pad = int(round(D.FREE_FALLBACK_PAD * f2))
    out, st2, info = D.paint(erased, plans)
    A = alpha_mask(img.shape, plans)
    return {'name': name, 'stats': D.merge_stats(st, st2), 'statsPlan': st, 'statsPaint': st2, 'info': info, 'report': [],
            'changed': int(np.any(out != erased, axis=2).sum()), 'same': True, 'inputUntouched': True,
            'gaveUp': rg._free_art(img, pr, [box]) is None,
            'alphaOnFrame': int((A & frame).sum()), 'alphaOutside': int((A & ~frame & ~inner).sum()), 'alphaPx': int(A.sum()),
            'rangeBad': int((U & ~inner).sum()), 'rangePx': int((U & inner).sum()),
            'fallbackPx': (box[2] - box[0] + 2 * pad) * (box[3] - box[1] + 2 * pad),
            'l1InL2': bool(not (rg.U(1, f2) & ~rg.U(2, f2)).any())}


def joined_case(f, name='joined', lang='zh-TW'):
    rgb = page()
    L, R, AXJ = (200, 320), (380, 320), (110, 170)
    for c in (L, R):
        cv2.ellipse(rgb, c, AXJ, 0, 0, 360, (0, 0, 0), 3)
    for c in (L, R):
        cv2.ellipse(rgb, c, (AXJ[0] - 2, AXJ[1] - 2), 0, 0, 360, (255, 255, 255), -1)
    boxes = [[333, 242, 387, 398], [193, 242, 247, 398]]
    for b in boxes:
        fake_glyphs(rgb, b, f, True)
    erased = erase_boxes(rgb, boxes, (255, 255, 255))
    bubs = [[c[0] - AXJ[0], c[1] - AXJ[1], c[0] + AXJ[0], c[1] + AXJ[1]] for c in (R, L)]
    dst = '今天天氣很好我們一起去公園散步然後再去吃飯晚上一起看電影回家'
    return measure(name, rgb, erased, [block(i + 1, boxes[i], 'bubble', bubs[i], 'v', f) for i in (0, 1)],
                   [{'id': 1, 'dst': dst}, {'id': 2, 'dst': dst}], lang, {i + 1: probe(i + 1, box=boxes[i]) for i in (0, 1)})


def beside_case():
    """彩色底的旁白框，正中一欄原字，背景的深色塊從兩側伸到字旁邊：原欄位長度不夠排原字級的譯文，框裡旁邊的空白卻夠長。"""
    rgb = page(150)
    rgb[185:520, 160:480] = (205, 200, 215)
    cv2.rectangle(rgb, (160, 185), (479, 519), (255, 255, 255), 3)
    box = [300, 200, 340, 440]
    rgb[360:395, 250:390] = (70, 80, 110)
    erased = erase_boxes(rgb, [[300, 200, 340, 360], [300, 395, 340, 440]], (205, 200, 215))
    fake_glyphs(rgb, box, 32, True)
    return measure('beside', rgb, erased, [block(1, box, 'bubble', [160, 185, 480, 520], 'v', 32)],
                   [{'id': 1, 'dst': '美味的點心'}], 'zh-TW', {1: probe(1, solid=False, bg=None, box=box)})


def stagger_case(f):
    """圓的對話框，一條灰帶從左右兩側伸進來、中間斷開：原字級只排得成很多短欄、有的在帶子上面有的在下面。"""
    rgb = page()
    bubble(rgb, (320, 320), (115, 115))
    rgb[345:357, 208:270] = 120
    rgb[345:357, 355:432] = 120
    box = [262, 262, 379, 382]
    erased = rgb.copy()
    fake_glyphs(rgb, box, f, True)
    return measure('stagger', rgb, erased, [block(1, box, 'bubble', [205, 205, 435, 435], 'v', f)],
                   [{'id': 1, 'dst': '這是一段沒有標點而且比原文長上許多的測試用'}], 'zh-TW', {1: probe(1, box=box)},
                   lambda res, out, ch, g1: res.update(tops=col_tops(ch, res['info'][0])))


def col_tops(changed, q):
    """直排每欄（用全空的直行切開）第一個墨點的 y。"""
    x1, y1, x2, y2 = q['rect']
    m = changed[y1:y2, x1:x2]
    return [int(np.flatnonzero(m[:, a:b].any(axis=1))[0]) + y1 for a, b in runs(m.any(axis=0)) if b - a >= 0.4 * q['size']]


def line_spans(changed, q):
    """橫排：畫上去的每一行（一行高＝字級，行距裡沒有墨跡）的左右邊。"""
    ys = np.flatnonzero(changed.any(axis=1))
    out, y = [], None
    for v in ys:
        if y is None or v - y > 1.02 * q['size']:
            y = v
            xs = np.flatnonzero(changed[v:v + int(1.02 * q['size'])].any(axis=0))
            out.append([int(xs[0]), int(xs[-1]) + 1])
    return out


def rows_case(name, blobs):
    """橫排的框外字，兩個角被別塊佔住（blobs）：各行各自找位置就會一行偏左、一行偏右。"""
    rgb = page()
    box = [180, 240, 440, 372]
    fake_glyphs(rgb, box, 30, False)
    erased = erase_boxes(rgb, [box], (255, 255, 255))
    blocks = [block(1, box, 'free', None, 'h', 30)] + [block(2 + k, b, 'free', None, 'h', 30, skip='x') for k, b in enumerate(blobs)]

    def extra(res, out, changed, g1):
        res['spans'] = line_spans(changed, res['info'][0]) if res['info'] else []
    return measure(name, rgb, erased, blocks, [{'id': 1, 'dst': '今天天氣很好我們一起去公園散步吧'}], 'zh-TW', {1: probe(1, box=box)}, extra)


def outline_case(name, bg, ink, f=24):
    """框外小字、底不是單色（bg 上下差 24 階）：描邊的顏色與粗細。"""
    rgb = page()
    rgb[:] = np.clip(bg + np.linspace(-12, 12, H), 0, 255).astype(np.uint8)[:, None, None]
    erased = rgb.copy()
    box = [200, 280, 440, 340]
    fake_glyphs(rgb, box, f, False, ink)
    pr = dict(probe(1, solid=False, bg=(bg, bg, bg), ink=ink, light=bg < 128, box=box), mask=np.zeros((60, 240), bool))
    pr['mask'][:] = (rgb[280:340, 200:440] != erased[280:340, 200:440]).any(axis=2)
    return measure(name, rgb, erased, [block(1, box, 'free', None, 'h', f)], [{'id': 1, 'dst': '今天天氣很好'}], 'zh-TW', {1: pr})


def ko_column_case(name, art_x=None):
    """原文一欄直排、譯成橫書韓文：大的白底對話框裡譯文一定比原文欄寬。art_x＝欄右邊貼著一塊畫，寬譯文只能整塊擺到左邊。"""
    rgb = page()
    bubble(rgb, (320, 320), (230, 250))
    box = [304, 268, 336, 372]
    if art_x:
        rgb[150:500, art_x:art_x + 150] = 120
    erased = rgb.copy()
    fake_glyphs(rgb, box, 32, True)
    return measure(name, rgb, erased, [block(1, box, 'bubble', [90, 70, 550, 570], 'v', 32)],
                   [{'id': 1, 'dst': '그러니까…'}], 'ko', {1: probe(1, box=box)})


def flow_case(fits, seg, room, home=None, S=40, side=90, bubble=True, n=2):
    """size_flow 的假排版：fits[級]＝那一級排得下的最大字級；seg[級]＝只在段的邊界換欄時的最大字級（None＝排不出）；
    home＝第二級的字塊還在原文位置的最大字級（None＝不檢查）；side＝字塊邊長（90＝已經夠滿、不放大）；
    bubble＝對話框裡的字；n＝修正後的欄數（修正前固定 2 欄）。回 [字級, 級]。"""
    def try_at(lv, s):
        return {'size': s, 'w': side, 'h': side, 'n': 2} if s <= fits[lv] else None

    def refine(lv, fit, floor):
        g = seg.get(lv)
        lo = max(floor, int(np.ceil(fit['size'] * 0.85)))
        return dict(fit, size=min(g, fit['size']), n=n) if g is not None and min(g, fit['size']) >= lo else fit
    r = D.size_flow(S, try_at, refine, 10000, 10000, 9, room=room, bubble=bubble,
                    home=None if home is None else lambda fit, first: fit['size'] <= home)
    return None if r is None else [r[0]['size'], r[1]]


def huge_case():
    import time
    rs = np.random.RandomState(5)
    Hh, Ww = 900, 640
    img = rs.randint(0, 256, (Hh, Ww, 3)).astype(np.uint8)
    box = [40, 60, 600, 840]
    out = {'name': 'huge', 'ms': {}}
    for kind, bub in (('bubble', [0, 0, Ww, Hh]), ('free', None)):
        t0 = time.perf_counter()
        plans, st = D.plan(img, [block(1, box, kind, bub, 'v', 705)], [{'id': 1, 'dst': '今天天氣很好我們一起去公園散步'}],
                           'zh-TW', {1: probe(1, solid=False, bg=None, box=box)})
        out['ms'][kind] = int(round((time.perf_counter() - t0) * 1000))
        out['planned_' + kind] = st['planned']
    out.update(stats=D._empty_stats(), statsPlan=D._empty_stats(), statsPaint=D._empty_stats(), info=[], report=[],
               changed=0, same=True, inputUntouched=True)
    return out


def main():
    if D._m().font_paths('zh-TW', '中')[0] is None:
        print(json.dumps({'ok': True, 'nofont': True}))
        return
    cases = []
    C, AX = (320, 320), (150, 210)          # 大對話框
    CS, AXS = (320, 320), (62, 112)         # 小對話框（剛好包住原字）
    VBOX = [293, 242, 347, 398]              # 直排兩欄、每欄 6 字（font 24）
    f = 24
    l1pad = int(round(D.L1_PAD * f))

    def bubble_case(name, dst, axes=AX, lang='zh-TW', d='v', box=VBOX, has_bub=True, gbox=None, kind='bubble'):
        rgb = page()
        bubble(rgb, C, axes)
        inside = inside_mask(C, axes)
        fake_glyphs(rgb, gbox or box, f, d == 'v')
        erased = erase_boxes(rgb, [gbox or box], (255, 255, 255))
        bub = [C[0] - axes[0], C[1] - axes[1], C[0] + axes[0], C[1] + axes[1]]
        blocks = [block(1, box, kind, bub if has_bub else None, d, f)]

        def extra(res, out, changed, g1):
            res['outsideBubble'] = int((changed & ~inside).sum())
            res['outsideL1'] = outside(changed, box, l1pad + 1)
        return measure(name, rgb, erased, blocks, [{'id': 1, 'dst': dst}], lang, {1: probe(1, box=box)}, extra)

    # 規則 1：字少放大（≤1.5 倍、不出原文範圍）
    cases.append(bubble_case('enlarge', '好啊'))
    # 規則 1：放大過的短句，為了只在標點換欄往下縮不低於 1.1 倍（欄長差一點放不下後半句／剛好放得下）
    cases.append(bubble_case('keepEnlarged', '不行，我們快回家', box=[282, 254, 358, 386]))
    cases.append(bubble_case('keepEnlargedFits', '不行，我們快回家', box=[282, 246, 358, 394]))
    # 規則 1：下限只管對話框裡的字（沒有對話框的框也算）；框外字照舊縮。縮完只有一欄（橫書一行）、還比原字大的也照舊縮
    cases.append(bubble_case('keepEnlargedNoBub', '不行，我們快回家', box=[282, 254, 358, 386], has_bub=False))
    cases.append(bubble_case('keepEnlargedFree', '不行，我們快回家', box=[282, 254, 358, 386], has_bub=False, kind='free'))
    cases.append(bubble_case('keepEnlargedOne', '我們快回家', box=[282, 254, 358, 386]))
    cases.append(bubble_case('keepEnlargedOneH', '我們回家', box=[268, 282, 372, 358], d='h'))
    # 規則 1／3：對話框裡還空 → 原字級不縮，用框內空白；沒有對話框的框、框外字照舊在原文範圍裡縮；框很小時也照舊
    LINE15 = '今天天氣很好我們一起去公園散步'
    cases.append(bubble_case('keepSize', LINE15))
    cases.append(bubble_case('shrinkL1', LINE15, has_bub=False))
    cases.append(bubble_case('keepWord', '一個', box=[308, 306, 332, 330]))
    cases.append(bubble_case('tightL1', LINE15, axes=(46, 100)))
    # 規則 3：六成還不下 → 第二級（框內空白處），字級回到比六成大
    cases.append(bubble_case('level2', '今天天氣很好我們一起去公園散步然後再去吃飯晚上一起看電影回家之前買點水果明天見'))
    # 規則 3：小對話框，第二級也要縮到六成以下（不低於 MIN_FONT）
    cases.append(bubble_case('minFont', '今天天氣很好我們一起去公園散步然後再去吃飯晚上一起看電影回家之前買點水果'
                             '明天見後天也見大後天也見', axes=AXS))
    # 規則 3：真的放不下＝tooLong（不寫任何像素）
    cases.append(bubble_case('tooLong', '今天天氣很好我們一起去公園散步' * 30, axes=AXS))
    # 規則 2：直排保持直排、橫排保持橫排、目標語英文時直排框改橫書
    cases.append(bubble_case('keepV', '今天天氣很好我們一起去'))
    HBOX = [230, 296, 410, 344]
    cases.append(bubble_case('keepH', '今天天氣很好我們一起去', d='h', box=HBOX))
    cases.append(bubble_case('enH', 'Good morning, see you later', lang='en'))

    # 規則 5：黑底白字 → 淺色字
    rgb = page()
    bubble(rgb, C, AX, fill=0, line=255)
    fake_glyphs(rgb, VBOX, f, True, color=(255, 255, 255))
    erased = erase_boxes(rgb, [VBOX], (0, 0, 0))
    bub = [C[0] - AX[0], C[1] - AX[1], C[0] + AX[0], C[1] + AX[1]]
    cases.append(measure('light', rgb, erased, [block(1, VBOX, 'bubble', bub, 'v', f)],
                         [{'id': 1, 'dst': '今天天氣很好我們一起去'}], 'zh-TW',
                         {1: probe(1, bg=(0, 0, 0), ink=(250, 250, 250), light=True, box=VBOX)}))

    # 規則 5：框外字在非單色底（雜訊網點）→ 反差描邊；單色底 → 不描邊
    rs = np.random.RandomState(7)
    tone = np.clip(128 + rs.randint(-40, 41, (H, W)), 0, 255).astype(np.uint8)
    rgb = np.dstack([tone] * 3)
    FBOX = [300, 220, 340, 420]
    fake_glyphs(rgb, FBOX, f, True)
    erased = erase_boxes(rgb, [FBOX], (128, 128, 128))
    cases.append(measure('freeTone', rgb, erased, [block(1, FBOX, 'free', None, 'v', f)],
                         [{'id': 1, 'dst': '今天天氣很好我們'}], 'zh-TW', {1: probe(1, solid=False, bg=None, box=FBOX)},
                         lambda res, out, ch, g1: res.update(outsideL2=outside(ch, FBOX, int(round(D.FREE_PAD * f)) + 1))))
    rgb = page(200)
    fake_glyphs(rgb, FBOX, f, True)
    erased = erase_boxes(rgb, [FBOX], (200, 200, 200))
    cases.append(measure('freeSolid', rgb, erased, [block(1, FBOX, 'free', None, 'v', f)],
                         [{'id': 1, 'dst': '今天天氣很好我們'}], 'zh-TW', {1: probe(1, bg=(200, 200, 200), box=FBOX)}))

    # 規則 4：縱中橫（兩位數字、兩個英文字母）與長英文轉 90 度
    OBOX = [308, 200, 332, 440]              # 直排一欄
    for name, dst in (('tcyDigits', '第12話'), ('tcyLetters', '第AB話'), ('rotWord', '第Hello話'),
                      ('rotPhrase', '我說Hello World吧')):
        rgb = page()
        bubble(rgb, C, AX)
        fake_glyphs(rgb, OBOX, f, True)
        erased = erase_boxes(rgb, [OBOX], (255, 255, 255))
        bub = [C[0] - AX[0], C[1] - AX[1], C[0] + AX[0], C[1] + AX[1]]
        cases.append(measure(name, rgb, erased, [block(1, OBOX, 'bubble', bub, 'v', f)], [{'id': 1, 'dst': dst}],
                             'zh-TW', {1: probe(1, box=OBOX)},
                             lambda res, out, ch, g1: res.update(col=col_parts(res, g1))))

    # 規則 3：字框幾乎和對話框一樣大（斜寫的手寫字）→ 框外的四角、框線不當成字的筆畫補進範圍
    cases.append(bubble_case('snugBox', '好……吧……', axes=(58, 60), box=[266, 264, 374, 376], gbox=[290, 285, 350, 355]))

    # 規則 1：框內空白只在原文旁邊 → 不搬過去，留在原欄位縮字
    cases.append(beside_case())
    cases.append(stagger_case(24))

    # 規則 3：相連的兩個對話框（各有自己的框、兩塊譯文都長）→ 都用到框內空白，也不跑到隔壁那半邊、互不相疊
    cases.append(joined_case(f))
    cases.append(joined_case(f, 'joinedH', 'en'))

    # 規則 3：不畫到別塊的字區（同一個對話框裡左右兩塊；只畫右邊那塊、譯文長到要用第二級）
    rgb = page()
    bubble(rgb, C, AX)
    RB, LB = [330, 242, 384, 398], [230, 242, 284, 398]
    fake_glyphs(rgb, RB, f, True)
    fake_glyphs(rgb, LB, f, True)
    erased = erase_boxes(rgb, [RB], (255, 255, 255))
    bub = [C[0] - AX[0], C[1] - AX[1], C[0] + AX[0], C[1] + AX[1]]
    inside = inside_mask(C, AX)

    def ex_guard(res, out, changed, g1):
        x1, y1, x2, y2 = LB
        res['inOther'] = int(changed[max(0, y1 - 2):y2 + 2, max(0, x1 - 2):x2 + 2].sum())
        res['otherSame'] = bool((out[y1:y2, x1:x2] == rgb[y1:y2, x1:x2]).all())
        res['outsideBubble'] = int((changed & ~inside).sum())
    cases.append(measure('guard', rgb, erased, [block(1, RB, 'bubble', bub, 'v', f), block(2, LB, 'bubble', bub, 'v', f)],
                         [{'id': 1, 'dst': '今天天氣很好我們一起去公園散步然後再去吃飯晚上一起看電影回家之前買點水果明天見'}],
                         'zh-TW', {1: probe(1, box=RB), 2: probe(2, box=LB)}, ex_guard))

    # 規則 3：彩色漸層的菱形旁白框（底不是單色、框外是淺色背景，放寬的顏色容差分不出框裡框外）→ 第二級也不出框
    rgb = page(235)
    hexp = np.array([[320, 170], [470, 320], [320, 470], [170, 320]], np.int32)
    hexm = np.zeros((H, W), np.uint8)
    cv2.fillPoly(hexm, [hexp], 1)
    xs = np.arange(W, dtype=np.float32)
    grad = np.stack([190 - 40 * xs / W, np.full(W, 170.0), 215 - 20 * xs / W], axis=1)
    rgb[hexm.astype(bool)] = np.broadcast_to(grad[None], (H, W, 3))[hexm.astype(bool)].astype(np.uint8)
    fake_glyphs(rgb, VBOX, f, True)
    erased = rgb.copy()
    erased[VBOX[1]:VBOX[3], VBOX[0]:VBOX[2]] = np.broadcast_to(grad[None, VBOX[0]:VBOX[2]],
                                                                (VBOX[3] - VBOX[1], VBOX[2] - VBOX[0], 3)).astype(np.uint8)
    hin = cv2.erode(hexm, np.ones((5, 5), np.uint8)).astype(bool)
    cases.append(measure('tintHex', rgb, erased, [block(1, VBOX, "bubble", [170, 170, 471, 471], "v", f)],
                         [{'id': 1, 'dst': '今天天氣很好我們一起去公園散步然後再去吃飯晚上一起看電影回家之前買點水果明天見'}],
                         'zh-TW', {1: probe(1, solid=False, bg=None, box=VBOX)},
                         lambda res, out, ch, g1: res.update(outsideBubble=int((ch & ~hin).sum()))))

    # 規則 3（複核 #1）：窄長方形對話框（框線 4px）、網點底（probe solid=False）、字離左右框線 3px、字級 40：
    #   短譯文放大、長譯文用第二級，譯文（含描邊）的 alpha 都不落在框線上與框外
    for name, dst in (('toneFrame', '好啊你'), ('toneFrameLong', '今天天氣很好我們一起去公園散步')):
        cases.append(tone_frame_case(name, dst))

    # 同一個框、框線只有 1／2 px（5×5 多數決會把它抹成底色）：有／沒有 bubble、短／長譯文；invert＝黑底白字、白框線
    for th in (1, 2):
        for bub in (True, False):
            for ln, dst in (('Short', '好啊你'), ('Long', '今天天氣很好我們一起去公園散步')):
                cases.append(tone_frame_case('thin%d%s%s' % (th, 'Bub' if bub else 'NoBub', ln), dst, th, bub))
    cases.append(tone_frame_case('thinInvert', '今天天氣很好我們一起去公園散步', 1, False, invert=True))

    # 規則 3（複核 #3）：框外字旁邊 4～8px 有 3px 的輪廓線（單色白底、網點底各一）、長譯文 → 譯文與描邊不蓋到線
    for name, solid, f2, gap in (('freeLine', True, 40, 6), ('freeLineTone', False, 24, 4)):
        cases.append(free_line_case(name, solid, f2, gap))

    # 規則 3：框外字在窄長方框裡（頁邊廣告欄，cw-kingyo-p09）、框外畫面很碎（_free_art 放棄避開）、譯文比原文長
    #   → 退路的範圍也停在框線內；整片密網點（沒有框）→ 範圍不扣碎
    LONG = '今天天氣很好我們一起去公園散步'
    for name, kw in (('freeFrame2', {'th': 2}), ('freeFrame4', {'th': 4}), ('freeFrameInvert', {'th': 2, 'invert': True}),
                     ('freeFrameDense', {'th': 2, 'dense': True}),
                     ('freeToneOnly', {'tone_only': True}), ('freeToneHalo', {'tone_only': True, 'halo': True})):
        cases.append(free_frame_case(name, LONG, **kw))

    # 規則 1（複核 #9）：字級估得很大（640×900 雜訊頁、字級 705）時 plan 不能跑很久
    cases.append(huge_case())

    # 對不上／畫不出來／skip 的塊
    rgb = page()
    bubble(rgb, C, AX)
    cases.append(measure('misc', rgb, rgb.copy(),
                         [block(1, VBOX, 'bubble', bub, 'v', f), block(2, LB, 'bubble', bub, 'v', f, skip='sfx')],
                         [{'id': 1, 'dst': '\u200b\u200b'}, {'id': 2, 'dst': '好'}, {'id': 99, 'dst': '好'}], 'zh-TW',
                         {1: probe(1, box=VBOX), 2: probe(2, box=LB)}))

    # 規則 4：刪節號——直排、橫排各畫一次；量中間那格（直排）的墨跡：三個點排成一直行、在格子正中，不是三個「︒」佔三格
    for name, dst, d, box in (('dotsV', '好...啊', 'v', OBOX), ('dotsRefV', '好…啊', 'v', OBOX),
                              ('dotsH', '好...啊', 'h', HBOX), ('dotsRefH', '好…啊', 'h', HBOX)):
        rgb = page()
        bubble(rgb, C, AX)
        fake_glyphs(rgb, box, f, d == 'v')
        erased = erase_boxes(rgb, [box], (255, 255, 255))
        cases.append(measure(name, rgb, erased, [block(1, box, 'bubble', bub, d, f)], [{'id': 1, 'dst': dst}], 'zh-TW',
                             {1: probe(1, box=box)}))

    # 規則 5：對話框的底是深灰、不是單色、字是黑的（cw-kekkai-p02 #9）→ 描白邊；底是淺灰或淺底密網點 → 不描
    for name, lo, hi, dots in (('dimBubble', 50, 100, False), ('paleBubble', 200, 235, False), ('dotBubble', 255, 255, True)):
        rgb = page()
        rgb[:] = np.linspace(lo, hi, H)[:, None, None].astype(np.uint8)
        if dots:
            rgb[::4, ::4] = 0
        cv2.ellipse(rgb, C, AX, 0, 0, 360, (0, 0, 0), 3)
        erased = rgb.copy()
        fake_glyphs(rgb, VBOX, f, True)
        pr = probe(1, solid=False, bg=None, box=VBOX)
        pr['mask'] = cv2.dilate((rgb != erased).any(axis=2)[VBOX[1]:VBOX[3], VBOX[0]:VBOX[2]].astype(np.uint8), np.ones((5, 5))) > 0
        cases.append(measure(name, rgb, erased, [block(1, VBOX, 'bubble', bub, 'v', f)], [{'id': 1, 'dst': '今天天氣很好'}],
                             'zh-TW', {1: pr}))

    # 小對話框：加了描邊就排不下 → 退回不描邊照畫，不能因為描邊就整塊沒翻（cw-keroro-p02 #4）
    TB = [306, 290, 328, 350]
    rgb = page()
    rgb[:] = 70
    cv2.rectangle(rgb, (TB[0] - 3, TB[1] - 3), (TB[2] + 2, TB[3] + 2), (0, 0, 0), 2)
    erased = rgb.copy()
    fake_glyphs(rgb, TB, 12, True)
    pr = probe(1, solid=False, bg=None, box=TB)
    pr['mask'] = (rgb != erased).any(axis=2)[TB[1]:TB[3], TB[0]:TB[2]]
    for name, n in (('tightDim', 9), ('tightDimLong', 60)):
        cases.append(measure(name, rgb, erased, [block(1, TB, 'bubble', [TB[0] - 3, TB[1] - 3, TB[2] + 3, TB[3] + 3], 'v', 12)],
                             [{'id': 1, 'dst': '天' * n}], 'zh-TW', {1: pr}))

    # 手寫大字的筆畫連到框線（probe 的 joined）：這些筆畫會被填成底色，排版不能再當成障礙、把譯文擠到角落（cw-shimmai-p23 #11）
    big = [C[0] - AX[0] - 6, C[1] - AX[1] - 6, C[0] + AX[0] + 6, C[1] + AX[1] + 6]      # 連框線一起包進來
    for name, joined in (('joinedRoom', True), ('joinedWall', False)):
        rgb = page()
        bubble(rgb, C, AX)
        erased = rgb.copy()
        jb = list(VBOX)
        cv2.line(rgb, (C[0] - AX[0], C[1]), (jb[2] - 4, C[1]), (0, 0, 0), 8)
        cv2.line(rgb, (jb[0] + 26, jb[1] + 6), (jb[0] + 26, jb[3] - 6), (0, 0, 0), 8)
        pr = probe(1, box=jb)
        pr['mask'] = np.ones((jb[3] - jb[1], jb[2] - jb[0]), bool)
        pr['joined'] = joined
        cases.append(measure(name, rgb, erased, [block(1, jb, 'bubble', big, 'v', 40)], [{'id': 1, 'dst': '嗯？'}], 'zh-TW', {1: pr}))

    # 粗黑框的旁白、字框收緊到框線外緣（probe 的 inner＝框線以內）：譯文只排在框裡，不壓到框線
    FB = [260, 200, 316, 400]
    for name, kind, inner in (('frameInBubble', 'bubble', True), ('frameInFree', 'free', True), ('frameInNo', 'free', False)):
        rgb = page()
        cv2.rectangle(rgb, (FB[0], FB[1]), (FB[2] - 1, FB[3] - 1), (0, 0, 0), -1)
        cv2.rectangle(rgb, (FB[0] + 7, FB[1] + 7), (FB[2] - 8, FB[3] - 8), (255, 255, 255), -1)
        erased = rgb.copy()
        fake_glyphs(rgb, [FB[0] + 14, FB[1] + 14, FB[2] - 14, FB[3] - 14], 26, True)
        pr = probe(1, box=FB)
        pr['mask'] = np.zeros((FB[3] - FB[1], FB[2] - FB[0]), bool)
        if inner:
            pr['inner'] = {'win': [FB[0] + 9, FB[1] + 9, FB[2] - 9, FB[3] - 9], 'mask': np.ones((FB[3] - FB[1] - 18, FB[2] - FB[0] - 18), bool)}
        c = measure(name, rgb, erased, [block(1, FB, kind, list(FB) if kind == 'bubble' else None, 'v', 26)],
                    [{'id': 1, 'dst': '放學後的社辦裡面'}], 'zh-TW', {1: pr})
        r = c['info'][0]['rect'] if c['info'] else None
        c['inFrame'] = bool(r and r[0] >= FB[0] + 9 and r[1] >= FB[1] + 9 and r[2] <= FB[2] - 9 and r[3] <= FB[3] - 9)
        cases.append(c)

    # 原文擦不掉的塊（probe 的 missed）：不排、不畫
    rgb = page()
    bubble(rgb, C, AX)
    cases.append(measure('eraseMissed', rgb, rgb.copy(), [block(1, VBOX, 'bubble', big, 'v', 24)], [{'id': 1, 'dst': '好啊'}],
                         'zh-TW', {1: dict(probe(1, box=VBOX), missed=True)}))
    # 規則 1：橫書譯文比直排原文欄寬，置中在原文上就算在原位；整塊擺到欄旁邊的仍不算
    cases.append(rows_case('rowsClear', []))
    cases.append(rows_case('rowsBlocked', [[170, 230, 226, 280], [394, 332, 450, 380]]))
    # 對齊得縮字：錯開只大一點（26 對 30）的維持對齊；大很多（22 對 30）的錯開
    cases.append(rows_case('rowsShrunk', [[170, 230, 280, 270], [340, 342, 450, 382]]))
    cases.append(rows_case('rowsLoose', [[170, 230, 260, 300], [360, 312, 450, 382]]))
    cases.append(outline_case('goldOnPale', 236, (232, 150, 30)))
    cases.append(outline_case('blueOnPale', 236, (40, 160, 235)))
    cases.append(outline_case('blueOnDark', 60, (40, 160, 235)))
    cases.append(outline_case('whiteOnGray', 120, (255, 255, 255)))
    cases.append(ko_column_case('koColumn'))
    cases.append(ko_column_case('koBeside', art_x=342))

    tidy = [[s, D.tidy_text(s, 'zh-TW')] for s in ('我認為...', '這。。。', '可口的...！ ？', '啊……', '好......', '嗯・・・', '嗯．．．？', '3.5 公里。', '你好。我是', '真的！ ！ ！', '好 啊', '嗯. . .')]
    tidy_en = D.tidy_text('Well... ok', 'en')

    # 規則 1：先試框內空白再縮（room），用假排版驗順序
    flow = {'keep': flow_case({1: 30, 2: 50}, {}, True), 'old': flow_case({1: 30, 2: 50}, {}, False),
            'less': flow_case({1: 30, 2: 34}, {}, True), 'same': flow_case({1: 30, 2: 30}, {}, True),
            'segBack': flow_case({1: 30, 2: 31}, {2: 28}, True), 'segRoom': flow_case({1: 50, 2: 50}, {1: 35, 2: 40}, True),
            'homeBack': flow_case({1: 30, 2: 50}, {}, True, 30), 'homeLess': flow_case({1: 30, 2: 50}, {}, True, 35),
            'homeFloor': flow_case({1: 10, 2: 30}, {}, True, 5), 'floor': flow_case({1: 10, 2: 20}, {}, True), 'none': flow_case({1: 5, 2: 6}, {}, True)}

    # 規則 1：放大後修正段的邊界的下限（原字的 1.1 倍）；字塊小（side=30）才會放大
    def grow(fit, seg, S=40, room=True, two=None, bubble=True, n=2):
        return flow_case({1: fit, 2: two or fit}, {1: seg, 2: seg}, room, S=S, side=30, bubble=bubble, n=n)
    flow_keep = {'back': grow(60, 41), 'below': grow(60, 38), 'edge': grow(44, 40), 'above': grow(60, 45), 'at': grow(60, 44),
                 'little': grow(43, 41), 'littleBelow': grow(43, 37, room=False), 'gate': grow(17, 15, S=16, room=False),
                 'floorDown': grow(60, 19, S=18), 'floorDownBack': grow(60, 18, S=18),
                 'shrink': grow(30, 26, room=False), 'same': grow(40, 35, room=False), 'level2': grow(10, 26, two=30),
                 'noRoom': grow(60, 41, room=False), 'free': grow(60, 41, room=False, bubble=False), 'freeSame': grow(47, 40, room=False, bubble=False),
                 'one': grow(60, 41, n=1), 'oneSame': grow(47, 40, n=1), 'three': grow(60, 41, n=3)}
    # 下限不比原字小、也不超過放大上限：S 從 MIN_FONT 到 300，只在段的邊界換欄要縮回 S
    flow_small = [[S, grow(2 * S, S, S=S)[0]] for S in range(D._m().MIN_FONT, 301)]

    # Claude 版不受影響：另外載入一份 manga_render，它的 v_cells 照舊（「AB」轉向、不是打橫）
    import importlib.util
    spec = importlib.util.spec_from_file_location('mr_fresh', os.path.join(HERE, '..', 'render', 'manga_render.py'))
    mr = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mr)
    fsx = mr.FontSet(mr.font_paths('zh-TW', '中')[0], True)
    claude = [[c['k'], c['t']] for c in mr.v_cells('第AB話', fsx)]
    local = [[c['k'], c['t']] for c in D.v_cells('第AB話', fsx)]
    latin = [[[c['k'], c['src']] for c in D.v_cells(t, fsx)] for t in ('是“Tōkyō”。', 'É', '去Café Noël吧', 'ＯＫ吧')]
    print(json.dumps({'ok': True, 'cases': cases, 'flow': flow, 'flowKeep': flow_keep, 'flowSmall': flow_small, 'latin': latin, 'claudeCells': claude, 'localCells': local, 'tidy': tidy, 'tidyEn': tidy_en, 'tidyH': D.tidy_text('真的...！ ！', 'zh-TW', False),
                      'minFont': D._m().MIN_FONT, 'l1pad': l1pad, 'font': f}, ensure_ascii=False))


if __name__ == '__main__':
    main()
