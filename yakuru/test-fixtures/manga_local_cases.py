# -*- coding: utf-8 -*-
"""漫畫本機翻譯 worker 的純影像測試驅動（test/manga-local-py.test.js 用）。

只依賴 numpy、cv2、PIL（不要 torch）：合成圖用程式畫，不放真實漫畫。
協定：stdin 每行一個案例名；每個案例印一行 JSON：{"case": 名稱, "ok": true, ...案例回的欄位}，
      案例丟例外時 {"case": 名稱, "ok": false, "error": 例外類別名}。stdout 只放這些行。
加案例：寫一個「不收參數、回 dict」的函式，登記進最下面的 CASES 表（名稱 → 函式），再到測試檔加對應的斷言。
"""
import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'render'))

import cv2  # noqa: E402
import numpy as np  # noqa: E402

from mangalocal import boxes as B  # noqa: E402
from mangalocal import classify as C  # noqa: E402

# ---------------------------------------------------------------- 畫圖小工具


def canvas(w, h, color=255):
    return np.full((h, w, 3), color, dtype=np.uint8)


def glyph(img, x, y, size, color=(0, 0, 0)):
    """畫一個「字」：size×size 的口字外框加一短橫（一個連通塊，墨跡約佔字格兩三成，像一個全形字）。左上 (x, y)。"""
    t = max(1, int(round(size / 16)))
    cv2.rectangle(img, (x, y), (x + size - 1, y + size - 1), color, t)
    cv2.line(img, (x, y + size // 2), (x + size // 2, y + size // 2), color, t)


def column(img, x, y, n, size, color=(0, 0, 0), step=None):
    """直排一欄 n 個字（字距 0.15 字）。回墨跡外框。"""
    step = step or int(round(size * 1.15))
    for k in range(n):
        glyph(img, x, y + k * step, size, color)
    return [x, y, x + size, y + (n - 1) * step + size]


def row(img, x, y, n, size, color=(0, 0, 0), step=None):
    step = step or int(round(size * 1.15))
    for k in range(n):
        glyph(img, x + k * step, y, size, color)
    return [x, y, x + (n - 1) * step + size, y]


def vtext(img, x_right, y, cols, n, size, gap=None, color=(0, 0, 0)):
    """直排好幾欄（右邊先）。回墨跡外框 [x0, y0, x1, y1]。"""
    gap = size // 2 if gap is None else gap
    x0 = x_right - cols * size - (cols - 1) * gap
    for c in range(cols):
        column(img, x_right - (c + 1) * size - c * gap, y, n, size, color)
    step = int(round(size * 1.15))
    return [x0, y, x_right, y + (n - 1) * step + size]


def htext(img, x, y, rows, n, size, gap=None, color=(0, 0, 0)):
    gap = size // 2 if gap is None else gap
    for r in range(rows):
        row(img, x, y + r * (size + gap), n, size, color)
    step = int(round(size * 1.15))
    return [x, y, x + (n - 1) * step + size, y + rows * size + (rows - 1) * gap]


def pad(b, m):
    return [b[0] - m, b[1] - m, b[2] + m, b[3] + m]


def near(a, b, tol):
    return all(abs(p - q) <= tol for p, q in zip(a, b))


def det(box, cls='text_bubble', score=0.9):
    return {'box': [float(v) for v in box], 'cls': cls, 'score': score}


def blk(**kw):
    """classify 用的 block：預設框內、字級 20、在頁中間。"""
    b = {'id': 1, 'box': [400, 400, 440, 480], 'parts': [], 'kind': 'bubble', 'bubble': None, 'dir': 'v', 'font': 20,
         'score': 0.9, 'neighbors': [], 'src': 'こんにちは', 'conf': 0.9, 'hitLimit': False}
    b.update(kw)
    if b['kind'] == 'bubble' and 'bubble' not in kw:
        b['bubble'] = list(b['box'])
    return b


def run_classify(target, others=None, W=1000, H=1500, reader=None):
    """classify 一頁：target 加上幾塊普通台詞（字級 20）當頁面字級的基準。回 target 的 skip。"""
    base = others if others is not None else [blk(id=10 + k, box=[100 + 60 * k, 600, 130 + 60 * k, 700]) for k in range(4)]
    blocks = base + [target]
    C.classify(blocks, W, H, reader)
    return target['skip']


# ---------------------------------------------------------------- 補漏去重

def merge_overlap_page():
    # ① 候選和整頁框交集 ≥ 自身 30% → 丟
    st = {}
    out = B.merge_candidates([det([100, 100, 200, 200])], [det([150, 150, 220, 220], 'text_free', 0.3)], st)
    return {'n': len(out), 'overlapPage': st['overlapPage']}


def merge_contains_drop():
    # ② 只包 1 個整頁框、面積 > 3 倍 → 丟候選
    st = {}
    out = B.merge_candidates([det([100, 100, 120, 120])], [det([90, 90, 200, 200], 'text_free', 0.3)], st)
    return {'n': len(out), 'containsDrop': st['containsDrop'], 'containsKeep': st['containsKeep'],
            'action': st['contains'][0]['action'] if st['contains'] else None}


def merge_contains_keep_two():
    # ② 包 2 個整頁框 → 留（交給套疊去重）
    st = {}
    page = [det([100, 100, 120, 120]), det([150, 100, 170, 120])]
    out = B.merge_candidates(page, [det([90, 90, 250, 200], 'text_free', 0.3)], st)
    return {'n': len(out), 'containsDrop': st['containsDrop'], 'containsKeep': st['containsKeep'],
            'srcs': sorted(d['src'] for d in out)}


def merge_contains_keep_small():
    # ② 只包 1 個、面積 ≤ 3 倍 → 留（整頁框 [0,0,10,10] 有 70% 在候選裡；候選 250 px² ＝ 2.5 倍、交集 70 < 候選的 30%）
    st = {}
    out = B.merge_candidates([det([0, 0, 10, 10])], [det([3, 0, 28, 10], 'text_free', 0.3)], st)
    return {'n': len(out), 'containsDrop': st['containsDrop'], 'containsKeep': st['containsKeep'],
            'ratio': st['contains'][0]['ratio'] if st['contains'] else None}


def merge_nms():
    # ③ 候選之間 NMS 0.5：留分數高的
    st = {}
    out = B.merge_candidates([], [det([0, 0, 100, 100], 'text_free', 0.3), det([5, 5, 100, 100], 'text_free', 0.6)], st)
    return {'n': len(out), 'nms': st['nms'], 'score': out[0]['score']}


def merge_nested():
    # ④ 候選之間套在一起（≥ 70%）：留大的，不看分數
    st = {}
    out = B.merge_candidates([], [det([0, 0, 100, 40], 'text_free', 0.3), det([60, 0, 100, 40], 'text_free', 0.8)], st)
    return {'n': len(out), 'nested': st['nested'], 'box': out[0]['box']}


# ---------------------------------------------------------------- 套疊去重

def dedupe_drop_big():
    big = {'box': [0, 0, 200, 100]}
    a = {'box': [10, 10, 90, 90]}
    b = {'box': [110, 10, 190, 90]}
    out = B.dedupe_nested([big, a, b])
    return {'boxes': [d['box'] for d in out]}


def dedupe_drop_small():
    big = {'box': [0, 0, 200, 100]}
    a = {'box': [10, 10, 90, 90]}
    out = B.dedupe_nested([a, big])
    return {'boxes': [d['box'] for d in out]}


# ---------------------------------------------------------------- 收緊

def tighten_white():
    img = canvas(400, 400)
    ink = vtext(img, 260, 100, 3, 5, 20)
    box, info = B.tighten(img, pad(ink, 40))
    return {'box': box, 'want': pad(ink, 3), 'tight': info['tight'], 'dark': info['dark']}


def tighten_dark():
    img = canvas(400, 400, 0)
    ink = vtext(img, 260, 100, 3, 5, 20, color=(255, 255, 255))
    box, info = B.tighten(img, pad(ink, 40))
    return {'box': box, 'want': pad(ink, 3), 'tight': info['tight'], 'dark': info['dark']}


def tighten_frame():
    # 對話框外框線壓在框邊（左邊、上邊各一段碰邊的長細線，角落斷開）→ 丟掉，收到字
    img = canvas(400, 400)
    ink = vtext(img, 260, 100, 3, 5, 20)
    frame = pad(ink, 30)
    cv2.line(img, (frame[0], frame[1] + 10), (frame[0], frame[3] - 1), (0, 0, 0), 2)
    cv2.line(img, (frame[0] + 10, frame[1]), (frame[2] - 1, frame[1]), (0, 0, 0), 2)
    box, info = B.tighten(img, frame)
    return {'box': box, 'want': pad(ink, 3), 'tight': info['tight'], 'line': info['dropped'].get('line', 0)}


def tighten_uneven():
    # 字壓在雜訊（網點、畫）上：底色不均 → 保留原框
    rng = np.random.default_rng(1)
    img = rng.integers(0, 256, size=(300, 300, 3), dtype=np.uint8)
    vtext(img, 200, 60, 2, 4, 20)
    box, info = B.tighten(img, [50, 40, 250, 200])
    return {'box': box, 'tight': info['tight'], 'reason': info['reason']}


# ---------------------------------------------------------------- 方向與字級

def dirfont_v():
    img = canvas(400, 400)
    ink = vtext(img, 300, 50, 3, 6, 24)
    d, f, rel = B.estimate_dir_font(img, pad(ink, 3))
    return {'dir': d, 'font': f, 'reliable': rel}


def dirfont_h():
    img = canvas(400, 400)
    ink = htext(img, 40, 80, 3, 7, 24)
    d, f, rel = B.estimate_dir_font(img, pad(ink, 3))
    return {'dir': d, 'font': f, 'reliable': rel}


def dirfont_single_v():
    img = canvas(200, 300)
    ink = vtext(img, 120, 40, 1, 5, 20)
    d, f, _ = B.estimate_dir_font(img, pad(ink, 3))
    return {'dir': d, 'font': f}


def dirfont_single_h():
    img = canvas(300, 200)
    ink = htext(img, 40, 80, 1, 5, 20)
    d, f, _ = B.estimate_dir_font(img, pad(ink, 3))
    return {'dir': d, 'font': f}


def dirfont_furigana():
    # 直排三欄（字 24）、每個字右邊貼一個振假名（11，和主字的墨跡只空 1 px、不相連）：投影時振假名和主欄連成一段（欄寬約 40），
    # 字級要回到主字的大小（實例 cw-kaito-p08 第 2 塊）。line＝第一版只看欄寬的值，留著對照。
    img = canvas(400, 400)
    size, furi, gap = 24, 11, 14
    step = int(round(size * 1.15))
    x_right = 330
    ink = None
    for c in range(3):
        x = x_right - (c + 1) * (size + furi + 3) - c * gap
        column(img, x, 60, 6, size)
        for k in range(6):   # 振假名筆畫粗 2 px、中間加一豎（太空心的話投影本來就會把它切掉，測不到要測的情況）
            fx, fy = x + size + 3, 60 + k * step
            cv2.rectangle(img, (fx, fy), (fx + furi - 1, fy + furi - 1), (0, 0, 0), 2)
            cv2.line(img, (fx + furi // 2, fy), (fx + furi // 2, fy + furi - 1), (0, 0, 0), 1)
        b = [x, 60, x + size + 3 + furi, 60 + 5 * step + size]
        ink = b if ink is None else B.union_box([ink, b])
    info = B.dir_font_info(img, pad(ink, 3))
    return {'dir': info['dir'], 'font': info['font'], 'line': info['line'], 'how': info['how']}


def _column_ruby(img, x, y, n, size, furi):
    """一欄 n 個字，第一個字右邊貼標音。回墨跡外框。"""
    b = column(img, x, y, n, size, step=int(round(size * 1.4)))
    glyph(img, x + size + 3, y + 2, furi)
    return [b[0], b[1], x + size + 3 + furi, b[3]]


def dirfont_ruby_column():
    # 單欄直排旁邊有標音：整欄寬超過 1.8 個字，只看投影段會變成「好幾行、每行一個字」的橫排。每行放得下 3 個字以上的真橫排不動。
    img = canvas(400, 400)
    a = _column_ruby(img, 60, 40, 4, 30, 27)
    b = htext(img, 160, 40, 6, 3, 24)
    return {'ruby': B.dir_font_info(img, pad(a, 3))['dir'], 'rows': B.dir_font_info(img, pad(b, 3))['dir']}


def dirfont_unsplit():
    # 筆畫、描邊全黏成一大片（投影切不出欄也切不出行）：寬明顯大於高是橫排；接近正方照日漫預設直排。
    out = {}
    for k, w in (('wide', 170), ('square', 110)):
        img = canvas(300, 200)
        cv2.rectangle(img, (43, 43), (40 + w - 4, 40 + 90 - 4), (0, 0, 0), 6)
        for i in range(30):
            x, y = 54 + (i % 6) * ((w - 28) // 6), 54 + (i // 6) * 13
            cv2.rectangle(img, (x, y), (x + 6, y + 6), (0, 0, 0), -1)
        out[k] = B.dir_font_info(img, [35, 35, 45 + w, 135])['dir']
    return out


def _loose_char(img, x, y, size):
    """筆畫鬆散的手寫字：一橫、一豎、一點三筆互不相連（筆畫之間空 3 px），size×size。"""
    t = max(2, int(round(size / 10)))
    cv2.line(img, (x, y + size // 4), (x + size // 2 - 3, y + size // 4), (0, 0, 0), t)
    cv2.line(img, (x + size // 2, y), (x + size // 2, y + size - 1), (0, 0, 0), t)
    cv2.line(img, (x + size // 2 + 4, y + size // 2), (x + size - 1, y + size // 2 + 4), (0, 0, 0), t)


def dirfont_loose_slant():
    # 手寫小字（20）筆畫鬆散、一個字比一個字往右偏 9 px（4 個字斜成一欄）：投影時整欄被斜度撐成約 40 px 寬，
    # 字級要接近 20（實例 cw-kingyo-p07 第 12 塊「だから」）。
    img = canvas(300, 300)
    size, step, drift = 20, 24, 9
    x0, y0 = 100, 60
    for k in range(4):
        _loose_char(img, x0 + k * drift, y0 + k * step, size)
    ink = [x0, y0, x0 + 3 * drift + size, y0 + 3 * step + size]
    info = B.dir_font_info(img, pad(ink, 3))
    return {'dir': info['dir'], 'font': info['font'], 'line': info['line'], 'how': info['how']}


# ---------------------------------------------------------------- 分塊

def _bubble(img, box):
    cv2.ellipse(img, ((box[0] + box[2]) // 2, (box[1] + box[3]) // 2), ((box[2] - box[0]) // 2 - 2, (box[3] - box[1]) // 2 - 2),
                0, 0, 360, (0, 0, 0), 2)


def blocks_same_bubble():
    # 模型把一個對話框的兩欄拆成兩框：中心都在同一個 bubble 框裡、間距 < 1.5 字 → 一塊
    img = canvas(500, 500)
    bub = [150, 80, 350, 400]
    _bubble(img, bub)
    a = column(img, 262, 150, 6, 20)
    b = column(img, 222, 150, 6, 20)
    d = {'page': [det(pad(a, 3)), det(pad(b, 3), score=0.8)], 'tiles': [], 'bubbles': [{'box': [float(v) for v in bub], 'score': 0.9}]}
    out = B.build_blocks(img, d)
    return {'n': len(out), 'kind': out[0]['kind'], 'bubble': out[0]['bubble'], 'parts': len(out[0]['parts']),
            'dir': out[0]['dir'], 'font': out[0]['font'], 'score': out[0]['score'], 'id': out[0]['id']}


def blocks_same_bubble_grounds():
    # 同一個對話框裡上下兩段橫排：標題的底色和內文不同。底色差很多、兩邊都均勻才分開；差一點的、其中一邊壓在漸層上的照併
    # partial：左半平的深色、右半漸亮，白字分得出來——只有「底色不均」擋得住，不是因為量不到墨跡
    def go(title, body=(255, 255, 255), mess=False, partial=False):
        img = canvas(500, 400)
        img[100:300, 80:420] = body
        img[100:160, 80:420] = title
        if mess:
            img[100:160, 80:420] = np.linspace(0, 255, 340).astype(np.uint8)[None, :, None]
        if partial:
            img[100:160, 80:420] = np.linspace(-102, 170, 340).clip(20).astype(np.uint8)[None, :, None]
        a = htext(img, 110, 118, 1, 8, 24, color=(255, 255, 255) if sum(title) < 380 else (0, 0, 0))
        b = htext(img, 110, 170, 1, 8, 24)
        d = {'page': [det(pad(a, 3)), det(pad(b, 3))], 'tiles': [], 'bubbles': [{'box': [78.0, 98.0, 422.0, 302.0], 'score': 0.9}]}
        out = B.build_blocks(img, d)
        return [[len(x['parts']) for x in out], [x['neighbors'] for x in out], [x['bubble'] for x in out]]
    return {'title': go((30, 60, 160)), 'tint': go((255, 225, 170)), 'same': go((255, 255, 255)), 'uneven': go((0, 0, 0), mess=True),
            'partial': go((0, 0, 0), partial=True)}


def nested_own_bubble():
    # 兩個相交的對話框各有一行字，大的字框被框線撐到壓住小的一半以上：小的有自己的框 → 大的讓開、兩塊都留；
    # 同一個框、或讓開會切掉大的那塊自己的字 → 照舊當套疊
    def go(second=True, own=False):
        img = canvas(500, 400)
        htext(img, 120, 100, 2, 8, 24)
        htext(img, 230, 200, 1, 6, 24)
        cv2.line(img, (110, 224), (300, 130), (0, 0, 0), 2)
        if own:
            glyph(img, 192, 197, 22)
        big, small = [112, 94, 360, 224], [226, 190, 394, 234]
        bubbles = [{'box': [90.0, 80.0, 380.0, 240.0], 'score': 0.9}] + ([{'box': [220.0, 188.0, 400.0, 238.0], 'score': 0.5}] if second else [])
        out = B.build_blocks(img, {'page': [det(big), det(small, score=0.6)], 'tiles': [], 'bubbles': bubbles})
        return [[x['box'], x['bubble']] for x in out]
    return {'own': go(), 'shared': go(second=False), 'cuts': go(own=True)}


def blocks_neighbors():
    # 兩個相連的對話框（bubble 框相交）→ 兩塊、互記 neighbors；第三個離很遠的不記
    img = canvas(900, 500)
    bubs = [[500, 50, 700, 350], [330, 80, 520, 380], [60, 80, 200, 300]]
    d = {'page': [], 'tiles': [], 'bubbles': []}
    for k, bb in enumerate(bubs):
        _bubble(img, bb)
        cx = (bb[0] + bb[2]) // 2
        ink = column(img, cx - 10, bb[1] + 60, 5, 20)
        d['page'].append(det(pad(ink, 3), score=0.9 - 0.01 * k))
        d['bubbles'].append({'box': [float(v) for v in bb], 'score': 0.9})
    out = B.build_blocks(img, d)
    return {'n': len(out), 'ids': [b['id'] for b in out], 'neighbors': [b['neighbors'] for b in out],
            'bubbles': [b['bubble'] for b in out]}


def blocks_free_merge():
    # 框外飄字：方向相同、字級相近、間距 < 1 字的兩欄 → 一塊；字級差很多的那欄另一塊
    img = canvas(600, 500)
    a = column(img, 400, 60, 5, 20)
    b = column(img, 372, 60, 5, 20)
    c = column(img, 300, 60, 3, 40)
    d = {'page': [det(pad(a, 3), 'text_free'), det(pad(b, 3), 'text_free'), det(pad(c, 3), 'text_free')],
         'tiles': [], 'bubbles': []}
    out = B.build_blocks(img, d)
    return {'n': len(out), 'parts': sorted(len(b['parts']) for b in out), 'kinds': [b['kind'] for b in out],
            'fonts': sorted(b['font'] for b in out)}


def _free_parts(img, *inks):
    out = B.build_blocks(img, {'page': [det(pad(b, 3), 'text_free') for b in inks], 'tiles': [], 'bubbles': []})
    return sorted(len(b['parts']) for b in out)


def _halftone(img, box):
    x0, y0, x1, y1 = box
    yy, xx = np.mgrid[y0:y1, x0:x1]
    img[y0:y1, x0:x1][((yy // 2 + xx // 2) % 2) == 0] = 90


def blocks_free_divider():
    # 框外字之間有框線、格間、表格線 → 不併；中間是空白、網點、沒有橫貫的線 → 照併
    out = {}
    for k in ('blank', 'line', 'slanted', 'gutter', 'stub', 'halftone', 'tableLine'):
        img = canvas(300, 500)
        if k in ('halftone', 'tableLine'):
            _halftone(img, [60, 176, 180, 190])
        a, b = column(img, 100, 40, 4, 30), column(img, 100, 193, 3, 30)
        if k == 'line':
            cv2.line(img, (60, 181), (180, 181), (0, 0, 0), 2)
        elif k == 'slanted':
            cv2.line(img, (60, 178), (180, 187), (0, 0, 0), 2)
        elif k == 'gutter':
            cv2.rectangle(img, (0, 178), (299, 187), (0, 0, 0), -1)
        elif k == 'stub':
            cv2.line(img, (60, 181), (112, 181), (0, 0, 0), 2)
        elif k == 'tableLine':
            cv2.line(img, (60, 182), (180, 182), (255, 255, 255), 2)
        out[k] = _free_parts(img, a, b)
    img = canvas(300, 300)
    a, b = column(img, 160, 40, 5, 20), column(img, 130, 40, 5, 20)
    out['sideBlank'] = _free_parts(img, a, b)
    cv2.line(img, (155, 20), (155, 200), (0, 0, 0), 1)
    out['sideLine'] = _free_parts(img, a, b)
    return out


def blocks_free_rows():
    # 上下兩行橫排：左緣或中線對齊才是同一段話；錯開的（標題與內文小標）各自一塊
    out = {}
    for k, x, n in (('left', 40, 4), ('center', 40 + 46, 4), ('offset', 150, 6)):
        img = canvas(500, 200)
        row(img, 40, 40, 8, 20)
        row(img, x, 72, n, 20)
        step = 23
        out[k] = _free_parts(img, [40, 40, 40 + 7 * step + 20, 60], [x, 72, x + (n - 1) * step + 20, 92])
    return out


def blocks_free_inflated():
    # 底不均時量不到欄距，欄寬會變成整塊的寬；距離門檻改用墨跡塊大小當上限，隔很遠的兩塊不併。底乾淨時照欄寬算
    def it(y, reliable):
        return {'box': [100, y, 260, y + 260], 'cls': 'text_free', 'score': 0.9, 'dir': 'v', 'font': 150, 'line': 150,
                'unit': B.gap_unit(150, 20, reliable)}
    return {'uneven': len(B.group_items([it(0, False), it(370, False)], [])), 'near': len(B.group_items([it(0, False), it(300, False)], [])),
            'clean': len(B.group_items([it(0, True), it(370, True)], []))}


def blocks_narration():
    # 框外旁白方框：第一版不偵測方框，照框外字處理——方框裡模型給的兩欄 text_free 照飄字併成一塊
    img = canvas(500, 500)
    cv2.rectangle(img, (180, 60), (330, 300), (0, 0, 0), 2)
    a = column(img, 270, 90, 6, 20)
    b = column(img, 240, 90, 6, 20)
    d = {'page': [det(pad(a, 3), 'text_free'), det(pad(b, 3), 'text_free')], 'tiles': [], 'bubbles': []}
    out = B.build_blocks(img, d)
    return {'n': len(out), 'kind': out[0]['kind'], 'bubble': out[0]['bubble'], 'parts': len(out[0]['parts'])}


def blocks_no_bubble():
    # text_bubble 但沒有 bubble 框：照飄字的幾何條件併，kind bubble、bubble None
    img = canvas(500, 500)
    a = column(img, 270, 90, 6, 20)
    b = column(img, 240, 90, 6, 20)
    d = {'page': [det(pad(a, 3)), det(pad(b, 3))], 'tiles': [], 'bubbles': []}
    out = B.build_blocks(img, d)
    return {'n': len(out), 'kind': out[0]['kind'], 'bubble': out[0]['bubble'], 'parts': len(out[0]['parts'])}


def blocks_tile_and_dedupe():
    # 整條：切塊補到整頁沒找到的字（補漏）、和整頁框重疊的切塊框丟掉；收緊後套疊的小框拿掉
    img = canvas(600, 600)
    a = column(img, 450, 60, 5, 20)
    b = column(img, 150, 300, 4, 20)
    page = [det(pad(a, 30)), det(pad(a, 5), score=0.5)]
    tiles = [det(pad(a, 20), 'text_bubble', 0.3), det(pad(b, 10), 'text_free', 0.3)]
    st = {}
    out = B.build_blocks(img, {'page': page, 'tiles': tiles, 'bubbles': []}, st)
    return {'n': len(out), 'items': st['items'], 'overlapPage': st['merge']['overlapPage'], 'nestedDrop': st['nestedDrop'],
            'boxes': [b['box'] for b in out]}


# ---------------------------------------------------------------- 閱讀順序

def _ob(name, box):
    return {'name': name, 'box': box}


def order_basic():
    bs = [_ob('TL', [100, 100, 150, 300]), _ob('BR', [700, 700, 760, 900]), _ob('TR', [700, 110, 760, 300]),
          _ob('BL', [100, 720, 150, 900])]
    return {'order': [b['name'] for b in B.reading_order(bs, 1000, 1400)]}


def order_spread():
    # 跨頁（寬 > 高 × 1.3）：右半頁的全部先讀，再讀左半頁（即使左半頁的塊比較高）
    bs = [_ob('L-top', [100, 50, 150, 200]), _ob('R-low', [1500, 600, 1550, 800]), _ob('R-top', [1600, 100, 1650, 300])]
    return {'order': [b['name'] for b in B.reading_order(bs, 2000, 1200)]}


# ---------------------------------------------------------------- 分類（每種 skip 一正一反）

def cls_empty_pos():
    return {'skip': run_classify(blk(src='……！？'))}


def cls_empty_neg():
    return {'skip': run_classify(blk(src='え…！'))}


def cls_empty_script():
    # 有字但假名、漢字、英文字母、數字一個都沒有 → empty（框內框外都算）；有一個就照翻
    drop = {'tibetan': 'སྐྱོང་བཅོ', 'tibetan2': 'ཀུ་མཱ་ར་ནི་ནཱན།་སརྦ', 'thai': 'สวัสดี'}
    keep = {'hira': 'あ', 'halfKata': 'ｱ', 'choon': 'ー', 'kanji': '頭', 'noma': '々', 'zero': '〇', 'latin': 'OK', 'fullLatin': 'Ａ',
            'digit': '12', 'fullDigit': '１２', 'mixed': 'སྐྱ頭'}
    return {'drop': {k: run_classify(blk(kind='free', src=v)) for k, v in drop.items()},
            'dropBubble': run_classify(blk(src=drop['tibetan'])),
            'keep': {k: run_classify(blk(src=v)) for k, v in keep.items()}}


def cls_runaway_pos():
    return {'skip': run_classify(blk(src='そうです' * 8)),
            'hit': run_classify(blk(src='普通の文', hitLimit=True))}


def cls_runaway_neg():
    # 重複 4～5 次的台詞不算失控（56 頁實例：「ゲロ」×5 照原文；「イヤだ」原文 3 次、PaddleOCR-VL 讀成 5 次）
    # 同一個字連續 8 次的短台詞（「ハハハハハハハハ」）也不算：那條只在整串 ≥20 字時用（框內也一樣）
    return {'skip': run_classify(blk(src='ああああ！')),
            'unit5': run_classify(blk(src='ゲロゲロゲロゲロゲロ！！')),
            'iya5': run_classify(blk(src='イヤだ' * 5)),
            'unit7': run_classify(blk(src='そうです' * 7)),
            'haha8': run_classify(blk(src='ハハハハハハハハ')),
            'haha12': run_classify(blk(src='ハハハハハハハハハハハハ！！')),
            # 16～19 個也不算：不可以因為「ハハ」重複 8 次被單位重複那條擋掉
            'haha16': run_classify(blk(src='ハ' * 16)),
            'haha19': run_classify(blk(src='ハ' * 19))}


def cls_runaway_single():
    # 同一個字連續 ≥8 次、整串 ≥20 字 → 失控
    return {'skip': run_classify(blk(src='え' + 'あ' * 24)),
            'haha20': run_classify(blk(src='ハ' * 20)),
            # 前面接一長串同一個字，後面真的有單位重複 → 照樣是失控（單位重複那條）
            'mixed': run_classify(blk(src='ハ' * 7 + 'ヒフ' * 8))}


def cls_pageno_pos():
    return {'skip': run_classify(blk(kind='free', src='１２', box=[940, 1440, 960, 1460], font=14))}


def cls_pageno_neg():
    return {'center': run_classify(blk(kind='free', src='12', box=[500, 700, 520, 720], font=14)),
            'bubble': run_classify(blk(kind='bubble', src='12', box=[940, 1440, 960, 1460], font=14))}


def cls_margin_pos():
    return {'skip': run_classify(blk(kind='free', src='小さい注釈', box=[10, 300, 30, 500], font=10))}


def cls_margin_neg():
    return {'center': run_classify(blk(kind='free', src='小さい注釈', box=[400, 300, 420, 500], font=10)),
            'big': run_classify(blk(kind='free', src='旁白です', box=[10, 300, 40, 500], font=20))}


PANGRAM = 'The quick brown fox jumps over the lazy dog.'
GIBBER = 'vellomqaribendovellomquaribendo'


def cls_garbage():
    # 讀字器在沒有字的地方吐出來的：英文打字範例句（空白、大小寫、標點不定，也會重複或截尾）；花紋讀成一長串拉丁字母（框外、信心很低）
    pan = {'spaced': PANGRAM, 'joined': PANGRAM.replace(' ', ''), 'upper': PANGRAM.upper().rstrip('.'), 'full': PANGRAM.replace(' ', '').translate(
        {c: c + 0xFEE0 for c in range(0x21, 0x7F)}), 'twice': PANGRAM * 2, 'cut': PANGRAM + PANGRAM[:20]}
    out = {'pos': {k: run_classify(blk(kind='free', src=v)) for k, v in pan.items()}}
    out['pos']['bubble'] = run_classify(blk(src=PANGRAM))
    f = lambda src, conf, reader='paddle', **kw: run_classify(blk(**dict({'kind': 'free', 'src': src, 'conf': conf}, **kw)), reader=reader)
    out['pos']['gibber'] = f(GIBBER, 0.29)
    out['neg'] = {'inSentence': f('He typed: ' + PANGRAM, 0.9), 'prefix': f(PANGRAM[:19], 0.9), 'sign': f('GRAND OPENING SALE', 0.45),
                  'surer': f(GIBBER, 0.4), 'short': f('WELCOME', 0.29), 'mixed': f('ようこそ' + GIBBER[:14], 0.29),
                  'digits': f('2026 0731 1234 5678 AB', 0.29), 'bubble': f(GIBBER, 0.29, kind='bubble'),
                  'noConf': f(GIBBER, None), 'otherReader': f(GIBBER, 0.29, 'manga-ocr')}
    return out


def cls_sfx_pos():
    # 頁面對話字級中位數＝20（run_classify 的 4 塊台詞）
    return {'repeat': run_classify(blk(kind='free', src='ドドド', font=20)),
            'big': run_classify(blk(kind='free', src='ガシャッ！', font=40)),
            # ⓑ 全片假名 ≤3 字、字級和對話差很多（手寫小擬聲：cw-kingyo-p07「スタ」20／22＝0.91 倍）
            'kata': run_classify(blk(kind='free', src='スタ', font=18)),
            'kataBig': run_classify(blk(kind='free', src='ドン', font=24)),
            'kataHalf': run_classify(blk(kind='free', src='ｶﾞｼｬ', font=26)),
            # ⓑ 全假名 ≤4 字、促音結尾（字級不限）
            'kataPunct': run_classify(blk(kind='free', src='スッ…', font=20)),
            'tsuHira': run_classify(blk(kind='free', src='はっ', font=20)),
            # ⓒ 單位 1 個假名重複 ≥3 次；2～3 個假名重複 ≥2 次、整串 ≥4 個假名（平假名也算）
            'unit1': run_classify(blk(kind='free', src='ゴゴゴ', font=20)),
            'unit2': run_classify(blk(kind='free', src='そわそわ', font=16)),
            'unit3': run_classify(blk(kind='free', src='きゅるきゅるきゅる〜', font=20)),
            'unitLong': run_classify(blk(kind='free', src='ゴーゴー！', font=20)),
            # 第一版接受：和對話字級差很多的 3 字以內片假名一般詞仍會擋（大字的「アリス」）；「ダメ」在 TALK_WORDS，不擋
            'acceptAlice': run_classify(blk(kind='free', src='アリス', font=30)),
            'talkDame': run_classify(blk(kind='free', src='ダメ', font=14))}


def cls_sfx_unsure_pos():
    # ⓓ 大字、短、信心低：56 頁實例（字級比 3.06、2.15、1.62，信心照量到的）
    return {'kohon': run_classify(blk(kind='free', src='山はい', font=61, conf=0.231)),
            'ka': run_classify(blk(kind='free', src='中心', font=43, conf=0.513)),
            'kaLatin': run_classify(blk(kind='free', src='ｍｗ', font=43, conf=0.56)),
            'digits': run_classify(blk(kind='free', src='9999', font=32, conf=0.292)),
            'edge': run_classify(blk(kind='free', src='山はい', font=30, conf=0.599))}


def cls_sfx_unsure_neg():
    # 標題、旁白、框外台詞：讀得準、不夠大、比較長、有刪節號、在對話框裡、沒給信心，都照翻
    return {'title': run_classify(blk(kind='free', src='第1話', font=48, conf=0.925)),
            'titleMisread': run_classify(blk(kind='free', src='第七話', font=48, conf=0.662)),
            'line': run_classify(blk(kind='free', src='黒い小人', font=31, conf=0.915)),
            'confEdge': run_classify(blk(kind='free', src='出でよ！', font=40, conf=0.6)),
            'small': run_classify(blk(kind='free', src='田姊', font=22, conf=0.33)),
            'long': run_classify(blk(kind='free', src='使っておきたい！！', font=61, conf=0.439)),
            'dots': run_classify(blk(kind='free', src='くそ．．．．．', font=40, conf=0.335)),
            'dotsKanji': run_classify(blk(kind='free', src='哀れね……', font=40, conf=0.372)),
            'bubble': run_classify(blk(kind='bubble', src='山はい', font=61, conf=0.231)),
            'noConf': run_classify(blk(kind='free', src='山はい', font=61, conf=None)),
            # 整頁沒有對話框：中位數改用全部的字，單獨一塊大字的比值是 1，不擋
            'alone': run_classify(blk(kind='free', src='山はい', font=61, conf=0.231), others=[])}


def cls_sfx_neg():
    return {'normal': run_classify(blk(kind='free', src='そうでしょうか', font=20)),
            'mixed': run_classify(blk(kind='free', src='バチか！？', font=20)),
            'kanji': run_classify(blk(kind='free', src='本当に', font=40)),
            'kataKanji': run_classify(blk(kind='free', src='ナベ鍋', font=20)),
            'bubble': run_classify(blk(kind='bubble', src='ドドド', font=40)),
            'bubbleKata': run_classify(blk(kind='bubble', src='スタスタ', font=20)),
            'kataLong': run_classify(blk(kind='free', src='スタンダードモード', font=20)),
            'notUnit': run_classify(blk(kind='free', src='すたすたっ', font=20)),
            'long': run_classify(blk(kind='free', src='ガシャガシャーンッ！', font=40))}


def cls_sfx_neg_words():
    # 複核列的框外一般詞（和對話一樣大）：Fix3 收窄後放行
    words = ['パパ', 'ママ', 'はいはい', 'そうそう', 'いい', 'ああ', 'うんうん', 'コーヒー', 'ストップ!', 'アリス', 'サンキュー',
             'テスト', 'ダメ', 'バカ', 'ハイハイ', 'まあまあ', 'もしもし']
    return {'words': {w: run_classify(blk(kind='free', src=w, font=20)) for w in words}}


def cls_sfx_adverbs():
    # 一般疊字副詞（和對話一樣大）放行，片假名寫法也是；「どんどん」本身也是擬聲，照擋
    words = ['そろそろ', 'まだまだ', 'いよいよ', 'なかなか', 'いろいろ', 'わざわざ', 'たまたま', 'ますます', 'そもそも', 'ぼちぼち',
             'そろそろ…', 'イロイロ']
    return {'words': {w: run_classify(blk(kind='free', src=w, font=20)) for w in words},
            'dondon': run_classify(blk(kind='free', src='どんどん', font=20))}


def cls_sfx_tsu():
    # 促音結尾（字級和對話相同）：片假名 ≤4 個字、平假名 ≤2 個字算擬聲；3 個字以上的平假名是喊出來的話
    def run(ws):
        return {w: run_classify(blk(kind='free', src=w, font=20)) for w in ws}
    return {'pos': run(['ザッ', 'ガシャッ', 'バタッ！', 'はっ', 'すっ', 'えっ', 'あっ']),
            'neg': run(['うそっ', 'やめてっ', 'だめっ', 'いやっ', 'ちょっ', 'まさかっ', 'だめっ！！', 'ガタガタッ'])}


def _free(reader, **kw):
    return run_classify(blk(kind='free', **kw), reader=reader)


def cls_notext_faint():
    # 框外、整頁那輪沒找到（分數 < 0.4）、讀字器也沒把握 → 沒有字（empty）；門檻分讀字器（數字照樣本量到的）
    return {'pos': {'flower': _free('paddle', src='焼き', font=26, score=0.272, conf=0.383),
                    'person': _free('paddle', src='あ', font=17, score=0.289, conf=0.182),
                    'lines': _free('paddle', src='II', font=16, score=0.307, conf=0.354),
                    'moSentence': _free('manga-ocr', src='いいのですが、', font=29, box=[400, 400, 634, 483], score=0.305, conf=0.327),
                    'moShort': _free('manga-ocr', src='それは', font=14, box=[400, 400, 440, 440], score=0.252, conf=0.596)},
            'neg': {'confEdge': _free('paddle', src='なんだあーっ', font=17, score=0.295, conf=0.423),
                    'scoreEdge': _free('paddle', src='わたしたこ', font=25, box=[400, 400, 429, 471], score=0.421, conf=0.307),
                    'sureReader': _free('paddle', src='だから', font=20, score=0.287, conf=0.987),
                    'sureDetector': _free('paddle', src='田姊', font=22, score=0.928, conf=0.33),
                    'moEdge': _free('manga-ocr', src='なんだありっ', font=17, score=0.295, conf=0.808),
                    'paddleMid': _free('paddle', src='それは', font=20, score=0.3, conf=0.5),
                    'dots': _free('manga-ocr', src='た．．．', font=20, score=0.284, conf=0.4),
                    'unknownReader': _free(None, src='焼き', font=26, score=0.272, conf=0.383),
                    'bubble': run_classify(blk(src='焼き', font=26, score=0.272, conf=0.383), reader='paddle'),
                    'noConf': _free('paddle', src='焼き', font=26, score=0.272, conf=None)}}


def cls_notext_crowded():
    # 框外、分數 < 0.4、讀出的字用量到的字級塞不進框（面積要 > 4 倍）→ 沒有字；不看信心、不看是哪一句
    trunk = dict(font=77, box=[624, 83, 715, 288], score=0.271, conf=0.705)
    return {'pos': {'latin': _free('paddle', src='Loremipsumdolorsitametconsectetur', **trunk),
                    'kana': _free('manga-ocr', src='おまえそんなことはないでしょうか？そうですか', font=16, box=[570, 480, 591, 538], score=0.376, conf=0.95),
                    'anyReader': _free(None, src='Loremipsumdolorsitametconsectetur', **trunk)},
            # 讀對的真字（cw-hon-p05「to drink -wine」，兩行斜排、字級量成 57，2.5 倍）不擋
            'neg': {'sign': _free('paddle', src='todrink-wine', font=57, box=[400, 400, 524, 457], score=0.321, conf=0.75),
                    'fits': _free('paddle', src='肉まん屋', font=40, box=[400, 400, 495, 444], score=0.251, conf=0.995),
                    'shortLatin': _free('paddle', src='OPEN', **trunk),
                    # 真字的字級常被估大（描邊、漸層底）：找字分數高就不套
                    'sureDetector': _free('paddle', src='ただ一度の敗北も許されることのない史上最強の頂点', font=132,
                                          box=[300, 300, 478, 517], score=0.945, conf=0.965),
                    'bubble': run_classify(blk(src='Loremipsumdolorsitametconsectetur', **trunk), reader='paddle')}}


def cls_notext_tiny():
    # 框外、字級不到對話的 0.6 倍、讀字器沒把握 → 讀不出的小字（書背、雜誌封面的筆畫）；找字分數不限
    spine = dict(font=10, box=[267, 229, 284, 402])
    return {'pos': {'date': _free('paddle', src='2023年12月1日', score=0.455, conf=0.362, **spine),
                    'edge': _free('paddle', src='あらこっおっちゃっ', score=0.455, conf=0.599, **spine),
                    'mo': _free('manga-ocr', src='なんでねえではなんか', score=0.455, conf=0.353, **spine)},
            'neg': {'sure': _free('paddle', src='小さい注釈', score=0.455, conf=0.9, **spine),
                    'confEdge': _free('paddle', src='小さい注釈', score=0.455, conf=0.6, **spine),
                    'fontEdge': _free('paddle', src='小さい注釈', font=12, box=[267, 229, 284, 402], score=0.455, conf=0.4),
                    'handwritten': _free('paddle', src='おしリ打った…', font=14, box=[866, 600, 890, 681], score=0.729, conf=0.534),
                    # 標題的粗黑大字筆畫斷成小塊，字級會量得很小（cw-kancolle4-p06「説」58×57、量到 8）
                    'bigGlyph': _free('manga-ocr', src='許', font=8, box=[546, 152, 604, 209], score=0.668, conf=0.431),
                    'dots': _free('manga-ocr', src='くそ．．．', score=0.455, conf=0.335, **spine),
                    'bubble': run_classify(blk(src='2023年12月1日', score=0.455, conf=0.362, **spine), reader='paddle')}}


def cls_notext_order():
    # 這條排在頁碼、小註、擬聲後面，也不改它們用的字級中位數：同一頁其他塊的結果不變
    noise = blk(id=2, kind='free', src='焼き', font=26, score=0.272, conf=0.383)
    sfx = blk(id=3, kind='free', src='山はい', font=61, score=0.3, conf=0.231)
    run_classify(sfx, others=[blk(id=10 + k) for k in range(4)] + [noise], reader='paddle')
    return {'noise': noise['skip'], 'sfx': sfx['skip']}


def font_by_text():
    # 欄併成一段（字壓在畫上、振假名填滿欄距）時字級會量成整塊寬；讀完字後用「字數 × 字級² 不可能比框大很多」修正
    f = B.font_by_text
    return {'merged': f(122, [[66, 560, 188, 809]], 24.0), 'twoParts': f(154, [[560, 58, 723, 321], [563, 435, 734, 697]], 65.0),
            'wide': f(158, [[0, 0, 171, 87]], 8.0),
            'normal': f(24, [[0, 0, 60, 240]], 16.0),
            # 大字旁邊有標音、讀字把標音也讀進來：字級是對的（56 頁實例「和」＋「なごむ」，1.52 倍），不改
            'rubyBig': f(52, [[0, 0, 79, 59]], 4.0),
            'one': f(58, [[0, 0, 58, 57]], 1.0), 'noText': f(40, [[0, 0, 50, 50]], 0.0),
            # 粗黑大字只量到筆畫之間的小塊 → 往上修；標點也佔位置（「あ〜〜〜」不能照一個字算）；單欄不超過框寬；沒給原文只往下修
            'tiny': f(6, [[0, 0, 58, 55]], 1.0, '番'), 'tinyLatin': f(6, [[0, 0, 168, 27]], 9.0, 'WESTGATEPARKINGLOT'),
            'dots': f(24, [[0, 0, 46, 173]], 1.0, 'あ〜〜〜'), 'narrow': f(4, [[0, 0, 15, 300]], 2.0, 'うえ'),
            'loose': f(20, [[0, 0, 114, 171]], 13.0, '今日はいい天気なので散歩する'), 'tinyNoSrc': f(6, [[0, 0, 58, 55]], 1.0)}


CASES = {
    'merge_overlap_page': merge_overlap_page,
    'merge_contains_drop': merge_contains_drop,
    'merge_contains_keep_two': merge_contains_keep_two,
    'merge_contains_keep_small': merge_contains_keep_small,
    'merge_nms': merge_nms,
    'merge_nested': merge_nested,
    'dedupe_drop_big': dedupe_drop_big,
    'dedupe_drop_small': dedupe_drop_small,
    'tighten_white': tighten_white,
    'tighten_dark': tighten_dark,
    'tighten_frame': tighten_frame,
    'tighten_uneven': tighten_uneven,
    'dirfont_v': dirfont_v,
    'dirfont_h': dirfont_h,
    'dirfont_single_v': dirfont_single_v,
    'dirfont_single_h': dirfont_single_h,
    'dirfont_furigana': dirfont_furigana,
    'dirfont_loose_slant': dirfont_loose_slant,
    'dirfont_unsplit': dirfont_unsplit,
    'dirfont_ruby_column': dirfont_ruby_column,
    'blocks_same_bubble': blocks_same_bubble,
    'blocks_same_bubble_grounds': blocks_same_bubble_grounds,
    'nested_own_bubble': nested_own_bubble,
    'blocks_neighbors': blocks_neighbors,
    'blocks_free_merge': blocks_free_merge,
    'blocks_free_inflated': blocks_free_inflated,
    'blocks_free_rows': blocks_free_rows,
    'blocks_free_divider': blocks_free_divider,
    'blocks_narration': blocks_narration,
    'blocks_no_bubble': blocks_no_bubble,
    'blocks_tile_and_dedupe': blocks_tile_and_dedupe,
    'order_basic': order_basic,
    'order_spread': order_spread,
    'cls_empty_pos': cls_empty_pos,
    'cls_empty_neg': cls_empty_neg,
    'cls_empty_script': cls_empty_script,
    'cls_runaway_pos': cls_runaway_pos,
    'cls_runaway_neg': cls_runaway_neg,
    'cls_pageno_pos': cls_pageno_pos,
    'cls_pageno_neg': cls_pageno_neg,
    'cls_margin_pos': cls_margin_pos,
    'cls_margin_neg': cls_margin_neg,
    'cls_garbage': cls_garbage,
    'cls_sfx_pos': cls_sfx_pos,
    'cls_sfx_neg': cls_sfx_neg,
    'cls_sfx_unsure_pos': cls_sfx_unsure_pos,
    'cls_sfx_unsure_neg': cls_sfx_unsure_neg,
    'cls_sfx_neg_words': cls_sfx_neg_words,
    'cls_sfx_adverbs': cls_sfx_adverbs,
    'cls_sfx_tsu': cls_sfx_tsu,
    'cls_runaway_single': cls_runaway_single,
    'cls_notext_faint': cls_notext_faint,
    'cls_notext_crowded': cls_notext_crowded,
    'cls_notext_tiny': cls_notext_tiny,
    'cls_notext_order': cls_notext_order,
    'font_by_text': font_by_text,
}


def main():
    out = sys.stdout
    for line in sys.stdin:
        name = line.strip()
        if not name:
            continue
        if name == '__list__':
            out.write(json.dumps({'case': name, 'ok': True, 'names': sorted(CASES)}) + '\n')
            continue
        fn = CASES.get(name)
        if fn is None:
            out.write(json.dumps({'case': name, 'ok': False, 'error': 'unknown-case'}) + '\n')
            continue
        try:
            res = fn()
            out.write(json.dumps(dict({'case': name, 'ok': True}, **res), ensure_ascii=False) + '\n')
        except Exception as e:  # 案例失敗不影響其他案例
            out.write(json.dumps({'case': name, 'ok': False, 'error': type(e).__name__}) + '\n')
        out.flush()


if __name__ == '__main__':
    main()
