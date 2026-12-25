# -*- coding: utf-8 -*-
"""漫畫本機翻譯 worker：找字之後的框規則（只依賴 numpy、cv2）。

職責：把 detect.Detector.detect() 的原始框變成一頁的「塊」（block，格式見下），交給讀字、分類、擦字、貼字。
順序（計畫 plans/yakuru-manga-local.md 第 2 節）：
  補漏去重（對還沒收緊的框）→ 收緊到墨跡 → 套疊去重 → 分塊 → 方向與字級 → 閱讀順序（id 從 1 連號）。

座標：原圖像素 [x1, y1, x2, y2]，左上含、右下不含；進這裡之後一律整數並夾在圖內。
影像：rgb＝H×W×3 uint8 RGB numpy 陣列（透明已合成白底）。

block（全流程共用；這裡產生前 10 個欄位，src／conf／hitLimit 由讀字加，skip 由 classify 加）：
  {'id': int（閱讀順序 1..N）, 'box': [x1,y1,x2,y2]（成員字框聯集）, 'parts': [[x1,y1,x2,y2], …]（成員字框，收緊後）,
   'kind': 'bubble'|'free', 'bubble': [x1,y1,x2,y2]|None, 'dir': 'v'|'h', 'font': int（全形字邊長 px）,
   'score': float（成員最高分）, 'neighbors': [id, …]}

規則來源：
  - 補漏去重：知識頁 decisions/manga-local-text-detector.md〈決定〉第 2 步；②依計畫第 2 節「補漏去重（重定）」改寫
    （試驗腳本 add_pass.py 是一律丟，這裡只在「只包 1 個整頁框而且面積超過它 3 倍」才丟）。
  - 收緊：同一頁〈決定〉第 3 步、試驗腳本 tools/manga-detect-models/tighten.py 的做法（重寫，參數同它的預設）。
  - 套疊去重：decisions/manga-local-ocr-model.md〈決定〉（tools/manga-ocr-models/mix.py 的 rule 模式）。
  - 分塊、方向與字級、閱讀順序：計畫第 2 節「分塊（使用者拍板的 8 條）」1～5 與退路、「閱讀順序」
    （閱讀順序照 render/manga_detect.py 的 reading_order 重寫，另加跨頁先右半頁）。
"""
import math
import unicodedata

import cv2
import numpy as np

from . import classify

# ---------------------------------------------------------------- 常數

# 補漏去重（知識頁〈決定〉第 2 步；②見計畫第 2 節）
OVERLAP_PAGE = 0.3        # ① 候選和整頁框交集總和 ≥ 候選面積 × 0.3 → 丟（原本就框到）
CONTAIN = 0.7             # ② 候選把整頁框 ≥ 70% 包住；④ 候選之間任一方向 ≥ 70% 套在一起
CONTAIN_DROP_RATIO = 3.0  # ② 只包 1 個、而且候選面積 > 那個整頁框 × 3 → 丟；其餘留給套疊去重
CAND_NMS_IOU = 0.5        # ③ 候選之間不分類別 NMS

# 收緊（tighten.py 的預設值，56 頁試驗定的）
T_MARGIN = 3              # 墨跡外接矩形四邊留的 px
T_DIFF = 80               # 和底色最大色差 ≥ 這個值算墨跡
T_BG_MIN = 0.5            # 接近底色（色差 < T_DIFF/2）的像素比例不到這個 → 底色不均，保留原框
T_MIN_AREA = 3            # 比這個小的墨跡塊當雜點
T_LINE_LEN = 0.5          # 碰邊細線：長邊 ≥ 框長 × 0.5
T_LINE_THICK = 4.0        # 碰邊細線：平均粗細（像素數／長邊）≤ 4
T_BIG_CHAR = 2.0          # 碰邊、長邊 ≥ 字的大小 × 2 的塊（外框的弧、畫）丟
T_NEAR_GAP = 0.5          # 碰邊、離最近的字 > 字的大小 × 0.5 的塊丟
T_MIN_SIDE = 6            # 框邊 < 2 倍這個值不收；收完邊 < 這個值保留原框
T_MIN_FRAC = 0.05         # 收完面積 < 原框 × 0.05 保留原框

# 套疊去重（manga-local-ocr-model〈決定〉）
NEST_INSIDE = 0.5         # 小框面積 ≥ 50% 在大框裡算套疊

# 分塊（計畫第 2 節）
BUBBLE_GAP_CHARS = 1.5    # 規則 1：同一個 bubble 框裡、間距 < 1.5 個字的字框併一塊
GROUND_DIFF = 100         #   ……兩個字框的底色都均勻、但差這麼多的不併（說明卡的標題和內文；plans/yakuru-webtoon-join.md〈設計三〉）。
                          #   73 張條漫只有 1 塊因此改變、60 頁一般漫畫沒有；門檻 30～150 結果相同
FREE_GAP_CHARS = 1.0      # 規則 4：框外飄字間距 < 1 個字
FREE_FONT_DIFF = 0.30     # 規則 4：字級差 ≤ 30%
FREE_UNIT_BLOB = 3.0      # 底不均的字框，算距離的「一個字」最多取墨跡塊大小的 3 倍：代打「量到的是整塊寬，不是一欄寬」。82 頁 851 個字框
                          #   欄寬÷墨跡塊的中位數 0.96、p95 2.5；併錯的兩塊（字壓在漸層底上）是 6.6、8.1 倍
STYLE_WIDTH = 0.5         # 上下兩行橫排、窄的不到寬的一半，而且字色差 ≥ STYLE_TINT → 標題的不同行，不併。只看寬度會拆掉同一段的最後一行……
STYLE_TINT = 50           #   ……條漫標題的三對：寬 0.25～0.41、色差 56～66；同一句的短行：寬 0.34、色差 16
STYLE_COLOR = 100         # 字色差這麼多的，不管寬度都不併：條漫裡的 5 對（不同人的話、黑板上的標題與內文）色差 108～181。
                          #   60 頁一般漫畫會併的框外字對色差最高 72、寬度比最低 0.78，沒有一對因此改變
ROW_OVERLAP = 0.7         # 夾著數字的一行（「第1話」）：上下重疊 ≥ 較矮那塊的 70%、高度差不到 1.5 倍，左右各隔不到 1 個字
ROW_HEIGHT = 1.5
DIVIDER_SOLID = 0.95      # 分隔線：兩框之間有一條橫貫的線，≥ 95% 的像素是同一個顏色……
DIVIDER_NEAR = 40         #   ……（和這條線的中位數差 < 40）
DIVIDER_DIFF = 60         #   ……而且它的兩側（還在兩框之間）都有平行的線，切 8 段後至少 7 段的平均灰階和它差 ≥ 60（全是空白、只有短線、字的白邊接到網點都不算）。
DIVIDER_CHUNKS = 8        #   網點底上的白格線差約 75
DIVIDER_SLOPE = 0.1       #   格線最多斜這麼多（每 10 px 偏 1 px）
NEIGHBOR_GAP_CHARS = 0.5  # 規則 2：兩個 bubble 框相交或相距 < 0.5 個字 → neighbors
BUBBLE_NMS_IOU = 0.5      # bubble 框自己先去重（同一個對話框兩個 query 都出框時）

# 方向與字級
MIN_FONT = 6              # 字級下限（brief：至少 6）
RUN_MERGE_CHARS = 0.25    # 判方向時，投影的空隙 < 0.25 個字視為同一欄（行）
RUN_NOISE_CHARS = 0.3     # 判方向時，短於 0.3 個字的投影段當雜點
LINE_MAX_CHARS = 1.8      # 寬 ≤ 1.8 個字的投影段才像一欄（一行）；第一版、56 頁對參考答案方向定的
LINE_SHARE = 0.6          # 像一欄（一行）的段佔總長 ≥ 60% 才可能是直排（橫排）；同上
UNSPLIT_H = 1.4           # 投影切不出欄也切不出行時，墨跡寬 ≥ 高 × 1.4 當橫排。82 頁看圖：≥ 1.46 的都是橫排（描邊刊名、斜排手寫），
                          #   真的直排最寬 1.26
COLUMN_ROW_CHARS = 2.1    # 看起來像橫排、但每「行」放不下 2.1 個字，而且……
COLUMN_ROWS = 3           #   ……≥ 3 行、墨跡高 ≥ 寬 × 1.5 → 其實是旁邊帶標音的單欄直排。82 頁中的 4 塊每行 1.7～2.0 個字，
COLUMN_ASPECT = 1.5       #   同樣瘦高的真橫排（排行榜分數欄）4.2 個字
PROFILE_MIN = 0.1         # 投影每欄（列）墨跡 ≥ 第 90 百分位 × 0.1 才算有字（56 頁看圖定的，第一版）
SLANT_MIN = 0.15          # 一欄墨跡的斜率（每往下 1 px 橫移幾 px）≥ 這個值才推平（56 頁 1090 欄：|斜率| 中位 0.006、p90 0.05；
                          # ≥ 0.15 的 37 欄裡推平後真的窄到 0.8 以下的 8 欄）
SLANT_GAIN = 0.8          # 推平後欄寬 < 原寬 × 0.8 才採用（沒窄多少代表不是斜度撐大的）
SLANT_FLOOR = 0.6         # 推平後欄寬 < 墨跡塊大小 × 0.6 不採用（斜體的單個「！」推平後只剩一條線；56 頁 3 例）
SLANT_S_MIN = 0.7         # 推平後再用墨跡塊大小當上限時，最多縮到推平欄寬的 0.7（手寫筆畫斷成小塊時 s 會偏小）
SEG_MIN = 0.25            # 字段短於欄寬 × 0.25 的（濁點、句讀、刪節號的點）不算
SEG_MIN_N = 3             # 字段至少 3 段才拿來交叉檢查（單字、「！」只有一兩段，量不出字距）
SEG_RATIO = 0.8           # 字段長第 75 百分位 < 欄寬 × 0.8 …
SEG_S_RATIO = 0.85        # … 而且墨跡塊大小 < 欄寬 × 0.85 → 欄寬被撐大，改取 max(字段長, 墨跡塊大小)
                          # （SLANT_*、SEG_*：56 頁字級有變的 29 塊逐塊看圖定的，第一版）

# 讀完字後的字級上下限（font_by_text）
FONT_CROWD = 1.6          # 量到的字級 > √(框面積 ÷ 字數) 的 1.6 倍 → 量錯。96 頁＋別的圖 1109 塊：超過的 30 塊看圖，有字的都是量得過大；
                          # 量對的最高 1.52（大字「和」連旁邊的標音一起讀進來，字數變多）
FONT_FILL = 0.8           # 改成 √(框面積 ÷ 字數) × 0.8：同一批塊裡，框外字量到的比值中位數 0.78（框內 0.66，行距較寬）
FONT_SPARSE = 0.3         # 量到的字級 < √(框面積 ÷ 字數，標點也算) 的 0.3 倍 → 只量到筆畫之間的小塊。82 頁要翻的塊：低於的 9 塊沒有一塊
                          #   量對；量對的最低 0.44（鬆的框、行距寬的台詞多在 0.5 以上）

# 碰到圖的上下緣
PAGE_EDGE_NEAR = 6        # 成員框離圖的邊這麼近才看墨跡：收緊時四邊留 3 px，再加找字框的誤差
PAGE_EDGE_BUBBLE = 2      # 對話框離圖的上下緣 ≤ 2 px 算碰到，而且……
PAGE_EDGE_CHARS = 0.3     #   ……字的筆畫離那個邊不到 0.3 個字 → 切線多半落在兩個字中間，也算貼邊。條漫被切開的 3 塊都 ≤ 0.14 個字，字完整、最近的
                          #   0.36 個字；60 頁一般漫畫碰到邊的對話框最近 0.71 個字（plans/yakuru-webtoon.md）
PAGE_EDGE_MID_WORD = 2.0  # 讀出的字以長音開頭、對話框碰到上緣：字離上緣 ≤ 2 個字就算貼邊。只有一塊樣本（1.6 個字；短句的字級常量小）
PAGE_EDGE_BAND = 0.8      # 貼邊的塊橫跨成員框寬 ≥ 80% 是黑帶、框線，不是筆畫……
PAGE_EDGE_BAND_CHARS = 1.5   #   ……而且往框外看，寬度 > 1.5 個字：單欄直排的一個字也會佔滿框寬，但不會伸到框外
PAGE_EDGE_SPECKS = 4      # 框裡不碰框邊的塊，碎塊（小於最大那個字的一半，或實心的圓點）有 ≥ 4 個，而且……
PAGE_EDGE_SPECK_SHARE = 2 / 3   #   ……佔 2/3 以上 → 可能是網點底（也可能是碎筆畫），貼邊的塊要夠大才算筆畫：
PAGE_EDGE_SPECK_SIZE = 0.5   #   ≥ 最大那個字的一半，而且……
PAGE_EDGE_DOT_SIZE = 1.5  #   ……≥ 圓點的 1.5 倍（圓點取中位數）
PAGE_EDGE_DOT_FILL = 0.6  # 實心的圓點：像素佔外框 ≥ 60%……
PAGE_EDGE_DOT_ASPECT = 1.4   #   ……而且長邊 ≤ 短邊 × 1.4。以上 PAGE_EDGE_* 用合成的網點與兩種字型的切字定的，還沒用真的圖比過

# 閱讀順序
SPREAD_RATIO = 1.3        # 寬 > 高 × 1.3 視為跨頁，右半頁先讀（同 manga_detect.py）


# ---------------------------------------------------------------- 幾何小工具

def area(b):
    return max(0.0, float(b[2]) - float(b[0])) * max(0.0, float(b[3]) - float(b[1]))


def inter(a, b):
    ix = max(0.0, min(float(a[2]), float(b[2])) - max(float(a[0]), float(b[0])))
    iy = max(0.0, min(float(a[3]), float(b[3])) - max(float(a[1]), float(b[1])))
    return ix * iy


def iou(a, b):
    i = inter(a, b)
    u = area(a) + area(b) - i
    return i / u if u > 0 else 0.0


def gap(a, b):
    """兩個框外接矩形之間的距離：橫向、縱向空隙取大的；重疊或相鄰是 0。"""
    dx = max(0.0, float(b[0]) - float(a[2]), float(a[0]) - float(b[2]))
    dy = max(0.0, float(b[1]) - float(a[3]), float(a[1]) - float(b[3]))
    return max(dx, dy)


def union_box(boxes):
    return [min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes)]


def int_box(box, W, H):
    """四捨五入成整數、夾在圖內，保證 x2>x1、y2>y1（退化時往能擴的方向補 1 px）。同試驗的 make_run.int_box。"""
    x0, y0, x1, y1 = (int(round(float(v))) for v in box)
    x0 = min(max(x0, 0), W); x1 = min(max(x1, 0), W)
    y0 = min(max(y0, 0), H); y1 = min(max(y1, 0), H)
    if x1 <= x0:
        if x0 < W:
            x1 = x0 + 1
        else:
            x0, x1 = W - 1, W
    if y1 <= y0:
        if y0 < H:
            y1 = y0 + 1
        else:
            y0, y1 = H - 1, H
    return [x0, y0, x1, y1]


def nms(dets, thr):
    """不分類別的貪婪 NMS：分數高的先留，和已留的任一框 IoU > thr 的丟掉。"""
    kept = []
    for d in sorted(dets, key=lambda d: -float(d['score'])):
        if all(iou(d['box'], k['box']) <= thr for k in kept):
            kept.append(d)
    return kept


def _bump(st, key, n=1):
    st[key] = st.get(key, 0) + n


# ---------------------------------------------------------------- 補漏去重

def merge_candidates(page, tiles, stats=None):
    """整頁框全留；切塊框（候選）依序丟：
      ① 和整頁框交集總和 ≥ 自身 30%（原本就框到）；
      ② 把整頁框 ≥ 70% 包在裡面的候選：只包 1 個、而且面積 > 那個整頁框 3 倍 → 丟（多半連眼睛、速度線一起框）；
         包 2 個以上、或不到 3 倍 → 留，交給收緊後的套疊去重；
      ③ 候選之間 NMS 0.5；
      ④ 候選之間大小框套在一起（任一方向 ≥ 70%）只留面積大的（小框多半只框到同一段字的一部分，分數常比較高，所以不看分數）。
    回傳 [{'box', 'cls', 'score', 'src': 'page'|'tile'}]（box 原樣，未整數化）。
    stats（dict）有給時累計：overlapPage／containsDrop／containsKeep／nms／nested 各丟（留）幾個，
    contains＝②每次觸發的明細 [{'action': 'drop'|'keep', 'box', 'held': [整頁框…], 'ratio'}]。"""
    st = stats if stats is not None else {}
    for k in ('overlapPage', 'containsDrop', 'containsKeep', 'nms', 'nested'):
        st.setdefault(k, 0)
    st.setdefault('contains', [])
    out = [dict(d, src='page') for d in page]
    pboxes = [d['box'] for d in page]
    cands = []
    for d in tiles:
        b = d['box']
        ar = area(b)
        if ar <= 0:
            _bump(st, 'degenerate')
            continue
        if sum(inter(b, p) for p in pboxes) >= OVERLAP_PAGE * ar:
            st['overlapPage'] += 1
            continue
        held = [p for p in pboxes if area(p) > 0 and inter(b, p) >= CONTAIN * area(p)]
        if held:
            ratio = ar / area(held[0])
            if len(held) == 1 and ratio > CONTAIN_DROP_RATIO:
                st['containsDrop'] += 1
                st['contains'].append({'action': 'drop', 'box': list(b), 'held': [list(p) for p in held], 'ratio': round(ratio, 2)})
                continue
            st['containsKeep'] += 1
            st['contains'].append({'action': 'keep', 'box': list(b), 'held': [list(p) for p in held],
                                   'ratio': round(ratio, 2) if len(held) == 1 else None})
        cands.append(d)
    n0 = len(cands)
    cands = nms(cands, CAND_NMS_IOU)
    st['nms'] += n0 - len(cands)
    kept = []
    for d in sorted(cands, key=lambda d: (-area(d['box']), -float(d['score']))):
        if any(_nested_either(d['box'], k['box'], CONTAIN) for k in kept):
            st['nested'] += 1
            continue
        kept.append(d)
    kept.sort(key=lambda d: -float(d['score']))
    return out + [dict(d, src='tile') for d in kept]


def _nested_either(a, b, contain):
    """a、b 其中一個有 ≥ contain 的面積落在另一個裡（兩個方向都看）。"""
    i = inter(a, b)
    return i > 0 and i >= contain * min(area(a), area(b))


# ---------------------------------------------------------------- 墨跡

def estimate_bg(sub):
    """底色：灰階（三色平均）分 16 階，取像素最多那一階的 RGB 中位數。黑底白字、彩色底都一樣。"""
    q = (sub.sum(axis=2, dtype=np.uint16) // 48).astype(np.uint8)
    k = int(np.bincount(q.ravel(), minlength=16).argmax())
    sel = sub[q == k]
    out = []
    for ch in range(3):
        cum = np.cumsum(np.bincount(sel[:, ch], minlength=256))
        out.append(float(np.searchsorted(cum, cum[-1] / 2)))
    return np.array(out)


def ink_diff(sub):
    """回 (每像素和底色的最大色差, 底色 RGB, 接近底色的像素比例)。"""
    bg = estimate_bg(sub)
    d = np.abs(sub.astype(np.int16) - bg.astype(np.int16)[None, None, :]).max(axis=2)
    near = float((d < T_DIFF / 2).mean())
    return d, bg, near


def components(mask):
    """8 連通塊：回 (標號圖, [(x, y, w, h, 像素數, 標號)])，不含背景。"""
    n, lab, st, _ = cv2.connectedComponentsWithStats(mask.astype(np.uint8), connectivity=8)
    return lab, [tuple(int(v) for v in st[i][:5]) + (i,) for i in range(1, n)]


def _touches(c, w, h):
    return c[0] == 0 or c[1] == 0 or c[0] + c[2] >= w or c[1] + c[3] >= h


def _crosses(c, cbox, tol):
    ox = min(c[0] + c[2], cbox[2]) - max(c[0], cbox[0])
    oy = min(c[1] + c[3], cbox[3]) - max(c[1], cbox[1])
    return ox > tol and oy > tol


def _min_gap(c, arr):
    dx = np.maximum(0, np.maximum(arr[:, 0] - (c[0] + c[2]), c[0] - (arr[:, 0] + arr[:, 2])))
    dy = np.maximum(0, np.maximum(arr[:, 1] - (c[1] + c[3]), c[1] - (arr[:, 1] + arr[:, 3])))
    return int(np.maximum(dx, dy).min())


def text_ink(sub):
    """框內（sub＝h×w×3）的字墨跡：收緊與方向字級估計共用。
    回 {'reason': None|'uneven-bg'|'no-ink', 'dark': bool, 'bg': 底色 RGB, 'label': 標號圖, 'keep': [塊…], 'hold': set('LTRB'), 'dropped': {原因: 個數}}。
    塊＝(x, y, w, h, 像素數, 標號)。做法見 tighten()。"""
    h, w = sub.shape[:2]
    d, bg, near = ink_diff(sub)
    out = {'reason': None, 'dark': bool(bg.mean() < 128), 'bg': bg, 'label': None, 'keep': [], 'hold': set(), 'dropped': {}}
    if near < T_BG_MIN:
        out['reason'] = 'uneven-bg'
        return out
    lab, allc = components(d >= T_DIFF)
    out['label'] = lab
    comps = [c for c in allc if c[4] >= T_MIN_AREA]
    if not comps:
        out['reason'] = 'no-ink'
        return out
    core = [c for c in comps if not _touches(c, w, h)]
    inner = sorted(max(c[2], c[3]) for c in core if c[4] >= 6)
    s_any = inner[max(0, math.ceil(0.9 * len(inner)) - 1)] if inner else None   # 字的大小：不碰邊的塊長邊第 90 百分位
    s = s_any if len(inner) >= 3 else None
    cbox = ([min(c[0] for c in core), min(c[1] for c in core),
             max(c[0] + c[2] for c in core), max(c[1] + c[3] for c in core)] if core else None)
    core_arr = np.array([c[:5] for c in core], dtype=np.int64).reshape(-1, 5)
    keep, hold, dropped = [], out['hold'], out['dropped']

    def hold_sides(c):
        # 丟掉的線／大塊伸進字的範圍裡（畫的線條可能和字黏在一起）：它碰到的那幾邊不收
        if cbox and s_any and _crosses(c, cbox, 0.25 * s_any):
            for side, hit in (('L', c[0] == 0), ('T', c[1] == 0), ('R', c[0] + c[2] >= w), ('B', c[1] + c[3] >= h)):
                if hit:
                    hold.add(side)

    def drop(kind):
        dropped[kind] = dropped.get(kind, 0) + 1

    for c in comps:
        cx, cy, cw, ch, n = c[:5]
        t = _touches(c, w, h)
        if t and (cw >= T_LINE_LEN * w or ch >= T_LINE_LEN * h) and n / max(cw, ch) <= T_LINE_THICK:
            hold_sides(c); drop('line'); continue
        if t and s and max(cw, ch) >= T_BIG_CHAR * s:
            hold_sides(c); drop('big'); continue
        if t and s_any and core:
            if _min_gap(c, core_arr) > T_NEAR_GAP * s_any:
                drop('far'); continue
            tol = 0.25 * s_any
            ox = min(cx + cw, cbox[2]) - max(cx, cbox[0])
            oy = min(cy + ch, cbox[3]) - max(cy, cbox[1])
            if ox <= tol and oy <= tol:
                drop('corner'); continue
        if s and cw >= w / 2 and ch >= h / 2 and n < 0.15 * cw * ch and max(cw, ch) >= 2 * s:
            others = [o for o in comps if o is not c]
            inside = sum(1 for o in others if cx <= o[0] + o[2] / 2 <= cx + cw and cy <= o[1] + o[3] / 2 <= cy + ch)
            if others and inside > len(others) / 2:
                drop('ring'); continue
        keep.append(c)
    out['keep'] = keep
    if not keep:
        out['reason'] = 'no-ink'
    return out


# ---------------------------------------------------------------- 收緊

def tighten(rgb, box):
    """把一個框收緊到框內字的墨跡外框（新框一定在原框內）。回 (框, info)。
    info：{'tight': bool（有沒有收）, 'reason': None|'small'|'uneven-bg'|'no-ink'|'too-small'（沒收的原因）,
           'hold': 'LTRB' 的子字串（線條伸進字、那幾邊不收）, 'dark': bool|None（底色是不是暗的）, 'dropped': {原因: 個數}}
    做法：底色＝框內像素最多那一階灰階（黑底白字一樣）；和底色差 ≥ T_DIFF 的是墨跡；8 連通塊裡丟掉
      碰框邊的長細線（對話框外框）、碰框邊又比字大很多的塊、離字太遠或在字的範圍斜角外側的碰邊塊（四角的弧）、
      把字圍住的細圈；剩下的取外接矩形、四邊留 T_MARGIN px。底色不均（字壓在畫或網點上）保留原框；
      丟掉的線或大塊伸進字的範圍時，它碰到的那幾邊不收——寧可鬆也不切到字。"""
    H, W = rgb.shape[:2]
    orig = int_box(box, W, H)
    x0, y0, x1, y1 = orig
    w, h = x1 - x0, y1 - y0
    info = {'tight': False, 'reason': None, 'hold': '', 'dark': None, 'dropped': {}}
    if w < 2 * T_MIN_SIDE or h < 2 * T_MIN_SIDE:
        info['reason'] = 'small'
        return orig, info
    ti = text_ink(rgb[y0:y1, x0:x1])
    info['dark'] = ti['dark']
    info['dropped'] = ti['dropped']
    if ti['reason']:
        info['reason'] = ti['reason']
        return orig, info
    keep, hold = ti['keep'], ti['hold']
    ix0 = min(c[0] for c in keep); iy0 = min(c[1] for c in keep)
    ix1 = max(c[0] + c[2] for c in keep); iy1 = max(c[1] + c[3] for c in keep)
    m = T_MARGIN
    nb = [max(x0, x0 + ix0 - m), max(y0, y0 + iy0 - m), min(x1, x0 + ix1 + m), min(y1, y0 + iy1 + m)]
    for side, k in (('L', 0), ('T', 1), ('R', 2), ('B', 3)):
        if side in hold:
            nb[k] = orig[k]
    nw, nh = nb[2] - nb[0], nb[3] - nb[1]
    if nw < T_MIN_SIDE or nh < T_MIN_SIDE or nw * nh < T_MIN_FRAC * w * h:
        info['reason'] = 'too-small'
        return orig, info
    info['tight'] = True
    info['hold'] = ''.join(sd for sd in 'LTRB' if sd in hold)
    return nb, info


# ---------------------------------------------------------------- 套疊去重

def dedupe_nested(boxes):
    """收緊後的字框去重。小框面積 ≥ 50% 在大框裡算套疊（面積相同時前面的當大框）；
    一個大框裡「最外層」的小框（不在同一個大框的其他小框裡的）≥ 2 個 → 拿掉大框（大框多半把兩段字框在一起），
    否則拿掉它裡面的小框（小框多半只框到同一段字的一部分）。回留下的（原順序）。"""
    n = len(boxes)
    kids = {}
    pair = set()
    for i in range(n):
        ai = area(boxes[i]['box'])
        if ai <= 0:
            continue
        for j in range(n):
            if i == j:
                continue
            aj = area(boxes[j]['box'])
            if ai > aj or (ai == aj and i < j):
                continue
            if inter(boxes[i]['box'], boxes[j]['box']) / ai + 1e-9 >= NEST_INSIDE:
                kids.setdefault(j, []).append(i)
                pair.add((i, j))
    drop = set()
    for j, ks in kids.items():
        outer = [k for k in ks if not any((k, t) in pair for t in ks if t != k)]
        if len(outer) >= 2:
            drop.add(j)
        else:
            drop.update(ks)
    return [b for i, b in enumerate(boxes) if i not in drop]


def give_way(rgb, items, bubbles):
    """兩個框內字各有自己的對話框、小的有五到七成被大的壓住時，把大的縮到小的旁邊（就地改）：兩段不同的字，不是重複框到
    （七成以上照舊當重複）。    壓到是因為大的那邊有框線伸進來、沒收緊（tighten 的 hold）。讓出去的地方有大的自己的字、或看不出墨跡（底色不均）就不動，
    照舊由套疊去重處理。73 張條漫只有 1 處、60 頁一般漫畫沒有（plans/yakuru-webtoon-join.md〈設計三〉）。"""
    H, W = rgb.shape[:2]
    talk = [it for it in items if it['cls'] == 'text_bubble']
    for big in talk:
        for it in talk:
            a, b = it['box'], big['box']
            if it is big or not NEST_INSIDE <= inter(a, b) / max(1.0, area(a)) < CONTAIN or area(a) >= area(b):
                continue
            mine, other = find_bubble(b, bubbles), find_bubble(a, bubbles)
            if mine is None or other is None or mine == other:
                continue
            # 小的從大的哪幾邊伸出去，大的就能從那一邊縮到小的旁邊；挑剩下最大的
            cuts = [b[:k] + [a[(k + 2) % 4]] + b[k + 1:] for k in range(4) if (a[k] > b[k] if k >= 2 else a[k] < b[k])]
            cut = max(cuts, key=area)
            ink = text_ink(rgb[b[1]:b[3], b[0]:b[2]])
            centers = [(b[0] + c[0] + c[2] / 2, b[1] + c[1] + c[3] / 2) for c in ink['keep']]
            if not ink['reason'] and all(any(r[0] <= x < r[2] and r[1] <= y < r[3] for r in (cut, a)) for x, y in centers):
                big['box'] = tighten(rgb, int_box(cut, W, H))[0]


# ---------------------------------------------------------------- 方向與字級

def _runs(flags, merge):
    """一維 bool 陣列 → 連續 True 的段 [(a, b)]（b 不含）；段之間空隙 < merge 的併起來。"""
    idx = np.flatnonzero(np.diff(np.concatenate([[0], flags.astype(np.int8), [0]])))
    out = []
    for k in range(0, len(idx), 2):
        a, b = int(idx[k]), int(idx[k + 1])
        if out and a - out[-1][1] < merge:
            out[-1] = (out[-1][0], b)
        else:
            out.append((a, b))
    return out


def _line_share(rs, limit):
    """投影段裡「寬度像一欄（一行）」（≤ limit）的段佔全部段總長的比例。"""
    tot = sum(b - a for a, b in rs)
    return sum(b - a for a, b in rs if b - a <= limit) / tot if tot else 0.0


def _dense(prof):
    """投影（每欄或每列的墨跡像素數）→ 算「有字」的 bool：≥ 投影第 90 百分位的 10%。
    對話框外框沒丟乾淨的一小段弧、細線每欄只有 2～3 px，不讓它把旁邊那欄拉寬（實測 cw-mushoku4-p13）。"""
    nz = prof[prof > 0]
    if not len(nz):
        return prof > 0
    return prof >= max(1.0, PROFILE_MIN * float(np.percentile(nz, 90)))


def _mode_size(sizes):
    """欄寬／行高的眾數：以最大值的 10%（至少 2 px）分箱，取最多的那箱（同數取大的那箱）的中位數。"""
    if not sizes:
        return None
    step = max(2, int(round(0.1 * max(sizes))))
    bins = {}
    for s in sizes:
        bins.setdefault(s // step, []).append(s)
    best = max(bins.items(), key=lambda kv: (len(kv[1]), kv[0]))[1]
    return float(np.median(best))


def estimate_dir_font(rgb, box):
    """估一個字框的方向與字級。回 (dir 'v'|'h', font int, reliable bool)；做法見 dir_font_info()。"""
    info = dir_font_info(rgb, box)
    return info['dir'], info['font'], info['reliable']


def dir_font_info(rgb, box, force=None):
    """估一個字框的方向與字級。回 {'dir': 'v'|'h', 'font': int, 'line': int, 'unit': float, 'reliable': bool, 'how': str, 'ink': [r, g, b]|None,
    'ground': [r, g, b]|None}。
    force：已經知道方向，只量字級。ink：字的顏色（墨跡的中位數）；量不到墨跡是 None。ground：底色；底色不均、量不到墨跡是 None。
    墨跡（同收緊：底色、色差、丟掉外框線等不是字的塊）投影成「欄」（橫向投影的段）與「行」（縱向投影的段）；
    段之間空隙 < 0.25 個字的併起來、短於 0.3 個字的段當雜點不算（字＝墨跡塊長邊的第 90 百分位）。
      - 寬 ≤ 1.8 個字的欄佔欄總寬 ≥ 60% 才可能是直排；行同理才可能是橫排（一欄／一行就是一個字寬）；
      - 只有一種可能 → 就是它（只像橫排、但其實是帶標音的單欄直排的除外，見 COLUMN_*）；兩種都可能（單字、單欄、單行、字距大）→ 比「墨跡高÷欄寬」與「墨跡寬÷行高」，大的那個（同值取直排）；
      - 兩種都不像（振假名把幾欄連在一起、框裡夾到畫）→ 直排（日漫預設），除非墨跡寬 ≥ 高 × UNSPLIT_H。
    line：直排取欄寬、橫排取行高的眾數（每欄墨跡 ≥ 第 90 百分位一成才算有字；窄於最寬那段一半的振假名、標點欄不算）＝第一版的字級，
      分塊與 neighbors 的距離門檻用它（那幾個門檻是用第一版的字級在 56 頁定的；改用 font 會改到分塊結果）。
    font：line 再經斜寫推平與字段交叉檢查（_font_size），貼字的起始字級與分類的字級門檻用它；兩者都至少 MIN_FONT。
    unit：框外字算距離用的「一個字」（gap_unit）。
    how：font 用了哪一步（'line'｜'deslant'｜'seg'｜'fallback'），開發檢查用。
    底色不均（彩色頁的漸層、水彩底）時改用灰階 Otsu 二值化、少數的那一邊當墨跡（丟掉碰框邊的大塊），reliable=False；
    再不行（太小、沒有墨跡）就退回長寬比判方向、短邊當字級，reliable=False。"""
    H, W = rgb.shape[:2]
    x0, y0, x1, y1 = int_box(box, W, H)
    w, h = x1 - x0, y1 - y0
    short = max(MIN_FONT, int(min(w, h)))
    fb = {'dir': force or ('v' if h >= w else 'h'), 'font': short, 'line': short, 'unit': float(short), 'reliable': False, 'how': 'fallback', 'ink': None, 'ground': None}
    if w < 4 or h < 4:
        return fb
    sub = rgb[y0:y1, x0:x1]
    ti = text_ink(sub)   # 同收緊：丟掉對話框外框線、四角的弧等不是字的塊
    reliable = True
    if ti['reason'] == 'uneven-bg':
        keep, label = _otsu_ink(sub)
        reliable = False
    elif ti['reason']:
        return fb
    else:
        keep, label = ti['keep'], ti['label']
    if not keep:
        return fb
    ink = np.isin(label, [c[5] for c in keep])
    longs = sorted(max(c[2], c[3]) for c in keep if c[4] >= 6)
    if not longs:
        return fb
    s = longs[max(0, math.ceil(0.9 * len(longs)) - 1)]
    mg = max(2, RUN_MERGE_CHARS * s)

    def runs(flags):
        rs = _runs(flags, mg)
        big = [r for r in rs if r[1] - r[0] >= RUN_NOISE_CHARS * s]
        return big or rs

    rx, ry = runs(ink.any(axis=0)), runs(ink.any(axis=1))
    ink_w = rx[-1][1] - rx[0][0]
    ink_h = ry[-1][1] - ry[0][0]
    colw = float(np.median([b - a for a, b in rx]))
    rowh = float(np.median([b - a for a, b in ry]))
    can_v = _line_share(rx, LINE_MAX_CHARS * s) >= LINE_SHARE
    can_h = _line_share(ry, LINE_MAX_CHARS * s) >= LINE_SHARE
    if force:
        dr = force
    elif can_v and not can_h:
        dr = 'v'
    elif can_h and not can_v:
        row = float(np.percentile([b - a for a, b in ry], 75))   # 「っ」「…」的行很矮，取大的才是一個字高
        column = len(ry) >= COLUMN_ROWS and ink_h >= COLUMN_ASPECT * ink_w and ink_w <= COLUMN_ROW_CHARS * row
        dr = 'v' if column else 'h'
    elif can_v and can_h:
        dr = 'v' if ink_h / colw >= ink_w / rowh else 'h'
    else:
        dr = 'h' if ink_w >= UNSPLIT_H * ink_h else 'v'
    font, line, how = _font_size(ink if dr == 'v' else ink.T, s)
    line = max(MIN_FONT, int(round(line)))
    return {'dir': dr, 'font': max(MIN_FONT, int(round(font))), 'line': line, 'unit': gap_unit(line, s, reliable),
            'reliable': reliable, 'how': how, 'ink': [float(v) for v in np.median(sub[ink], axis=0)],
            'ground': [float(v) for v in ti['bg']] if reliable else None}


def font_in_dir(rgb, parts, direction):
    """方向另外定了之後重量字級：各成員框的中位數。"""
    return max(MIN_FONT, int(round(float(np.median([dir_font_info(rgb, p, direction)['font'] for p in parts])))))


def gap_unit(line, s, reliable):
    """框外字算距離用的「一個字」：欄寬 line；底不均時看不到欄距，欄寬可能是整塊的寬，以墨跡塊大小 s 的 FREE_UNIT_BLOB 倍為上限。
    底乾淨的不設上限：粗黑大字的筆畫斷成小塊，s 只有幾 px，欄寬才是對的。"""
    return float(line) if reliable else max(float(MIN_FONT), min(float(line), FREE_UNIT_BLOB * s))


def _line_runs(m):
    """m＝「書寫方向 × 欄寬方向」的墨跡（直排原樣、橫排轉置）→ 欄（行）的投影段；窄於最寬那段一半的（振假名、標點）不算。"""
    fine = _runs(_dense(m.sum(axis=0)), 2)
    big = max(b - a for a, b in fine)
    return [(a, b) for a, b in fine if b - a >= 0.5 * big]


def _deslant_widths(m):
    """一欄（行）墨跡斜著走時（手寫字一個比一個偏），欄寬會被斜度撐大：用墨跡像素擬合「欄寬方向位置 ＝ a ＋ 斜率 × 書寫方向位置」，
    斜率 ≥ SLANT_MIN 就把每個像素往回推平再投影。回推平後的欄寬串列；不夠斜、或推平後沒有窄到原寬的 SLANT_GAIN 以下 → None。"""
    ys, xs = np.nonzero(m)
    if len(ys) < 20 or np.ptp(ys) < 2:
        return None
    yc = ys - ys.mean()
    slope = float((yc * (xs - xs.mean())).sum() / (yc * yc).sum())
    if abs(slope) < SLANT_MIN:
        return None
    xd = np.round(xs - slope * yc).astype(np.int64)
    xd -= xd.min()
    flat = np.zeros((int(ys.max()) + 1, int(xd.max()) + 1), dtype=bool)
    flat[ys, xd] = True
    widths = [b - a for a, b in _line_runs(flat)]
    if _mode_size(widths) >= SLANT_GAIN * m.shape[1]:
        return None
    return widths


def _font_size(m, s):
    """字級（一個全形字的邊長）。m＝「書寫方向（列）× 欄寬方向（行）」的墨跡 bool；s＝墨跡塊長邊第 90 百分位。
    回 (字級 float, 第一版的欄寬 float, 用了哪一步 'line'|'deslant'|'seg')。
    1. 欄寬（直排）／行高（橫排）的眾數＝第一版的估法；每一欄斜著走（手寫）時先推平再量（_deslant_widths）。
    2. 交叉檢查：每欄沿書寫方向再投影切成「字段」（字與字之間的空白切開），字段至少 SEG_MIN_N 段、
       字段長的第 75 百分位 L 和墨跡塊大小 s 都明顯比欄寬小（L < 欄寬 × SEG_RATIO、s < 欄寬 × SEG_S_RATIO）
       → 欄寬是被貼著的振假名、靠很近的兩欄、描邊撐大的，改取 max(L, s)。
       只有一邊小不改（大標題字的筆畫常斷成好幾塊，s 會偏小；假名多的欄字段會偏短；單字「！」只有一兩段）。
    實測（56 頁）：cw-kaito-p08 振假名貼欄、cw-harebare-p00 描邊字的欄靠很近、cw-kingyo-p07 手寫斜排小字。"""
    runs = _line_runs(m)
    line = _mode_size([b - a for a, b in runs])
    widths, how = [], 'line'
    for a, b in runs:
        dw = _deslant_widths(m[:, a:b])
        if dw and s and _mode_size(dw) < SLANT_FLOOR * s:
            dw = None   # 推平後比墨跡塊還窄很多：是單一個斜的「！」或一筆長畫，不是一串斜著排的字
        if dw:
            how = 'deslant'
        widths.extend(dw if dw else [b - a])
    width = _mode_size(widths)
    segs = []
    for a, b in runs:
        segs.extend(y1 - y0 for y0, y1 in _runs(_dense(m[:, a:b].sum(axis=1)), 2))
    segs = [z for z in segs if z >= SEG_MIN * width]
    if len(segs) >= SEG_MIN_N and s:
        L = float(np.percentile(segs, 75))
        if L < SEG_RATIO * width and s < SEG_S_RATIO * width:
            return max(L, float(s)), line, 'seg'
    if how == 'deslant' and s:
        # 推平後的欄寬還含手寫筆畫的左右擺動（濁點、往外甩的筆畫）：再以墨跡塊大小 s 當上限，但不低於推平欄寬的 SLANT_S_MIN
        width = max(min(width, float(s)), SLANT_S_MIN * width)
    return width, line, how


def _full_em(src):
    """原文排起來佔幾個全形字的位置，標點也算（半形字 0.5）。"""
    return sum(0.5 if unicodedata.east_asian_width(c) in ('Na', 'H') else 1.0 for c in src if not c.isspace())


def font_by_text(font, parts, em, src=''):
    """讀完字後修正量錯的字級。em＝讀出的字排起來等於幾個全形字（classify.text_em）；parts＝成員字框；src＝讀出的字，沒給就只往下修。回 int。
    量字級靠投影找欄與欄之間的空白；字壓在畫或網點上、或振假名填滿欄距時沒有空白，幾欄併成一段，字級變成整塊的寬
    （cw-sekai1-p04 四欄量成 171、兩欄量成 122）。圖上分不出欄，但讀完字就知道有幾個字：字數 × 字級² 不會比框大很多。
    反過來，粗黑大字、壓在網點上的字只量到筆畫之間的小塊（「番」58×55 量成 6）：遠小於字數該有的大小才往上修，
    標點也佔位置（用 _full_em），而且不超過成員框的短邊（單欄再大也只有框寬）。
    放在分類之後：分類的字級門檻是用沒修過的字級定的，擋不擋的結果不跟著變。"""
    total = sum(area(p) for p in parts)
    full = _full_em(src)
    if em > 0 and full > 0 and font < FONT_SPARSE * math.sqrt(total / full):
        short = min(min(p[2] - p[0], p[3] - p[1]) for p in parts)
        return max(int(font), int(round(min(FONT_FILL * math.sqrt(total / full), short))))
    size = math.sqrt(total / em) if em > 0 else 0.0
    if size <= 0 or font <= FONT_CROWD * size:
        return int(font)
    return max(MIN_FONT, int(round(FONT_FILL * size)))


def _otsu_ink(sub):
    """底色不均時的墨跡：灰階 Otsu 二值化，暗、亮兩邊各取連通塊（丟掉雜點與碰框邊、長邊 ≥ 框邊一半的塊：畫、底的色塊），
    塊數多的那一邊當墨跡（字的筆畫是很多小塊；描邊字的白邊、底的色塊是少數幾大塊——實測 cw-harebare-p00 的白邊字）。
    回 (塊串列, 標號圖)；塊同 components()。"""
    h, w = sub.shape[:2]
    gray = cv2.cvtColor(np.ascontiguousarray(sub), cv2.COLOR_RGB2GRAY)
    _, m = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    best = None
    for ink in (m == 0, m > 0):
        lab, comps = components(ink)
        keep = [c for c in comps if c[4] >= T_MIN_AREA
                and not (_touches(c, w, h) and (c[2] >= 0.5 * w or c[3] >= 0.5 * h))]
        n = sum(1 for c in keep if c[4] >= 6)
        if best is None or n > best[0]:
            best = (n, keep, lab)
    return best[1], best[2]


# ---------------------------------------------------------------- 分塊

class _UF:
    def __init__(self, n):
        self.p = list(range(n))

    def find(self, a):
        while self.p[a] != a:
            self.p[a] = self.p[self.p[a]]
            a = self.p[a]
        return a

    def union(self, a, b):
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            self.p[max(ra, rb)] = min(ra, rb)


def _font_close(fa, fb):
    return abs(fa - fb) <= FREE_FONT_DIFF * max(fa, fb)


def _gsize(it):
    """分塊與 neighbors 用的字級：第一版的欄寬（'line'，見 dir_font_info）；沒有就用 font（測試直接給的字框）。"""
    return it.get('line', it['font'])


def _geo_mergeable(a, b):
    """框外飄字（與沒對到 bubble 框的框內字）的併塊條件：方向相同、字級差 ≤ 30%、間距 < 1 個字；上下兩行橫排還要對齊；字色、寬度差很多的不併。"""
    ga, gb = _gsize(a), _gsize(b)
    return (a['dir'] == b['dir'] and _font_close(ga, gb) and not _styles_differ(a, b)
            and gap(a['box'], b['box']) < FREE_GAP_CHARS * max(a.get('unit', ga), b.get('unit', gb))
            and (a['dir'] != 'h' or _rows_aligned(a['box'], b['box'], max(ga, gb))))


def _color_diff(p, q):
    return max(abs(x - y) for x, y in zip(p, q))


def _grounds_differ(a, b):
    """兩個字框的底色都均勻、但差很多：說明卡的標題和內文。"""
    return bool(a.get('ground') and b.get('ground')) and _color_diff(a['ground'], b['ground']) >= GROUND_DIFF


def _styles_differ(a, b):
    if not a.get('ink') or not b.get('ink'):
        return False
    color = _color_diff(a['ink'], b['ink'])
    wa, wb = a['box'][2] - a['box'][0], b['box'][2] - b['box'][0]
    stacked = a['dir'] == 'h' and min(a['box'][3], b['box'][3]) <= max(a['box'][1], b['box'][1])
    return color >= STYLE_COLOR or (stacked and min(wa, wb) < STYLE_WIDTH * max(wa, wb) and color >= STYLE_TINT)


def _rows_aligned(a, b, ch):
    """上下兩行橫排像不像同一段：左緣或中線差不到 1 個字。左右並排的不管（回 True）。"""
    if min(a[3], b[3]) > max(a[1], b[1]):
        return True
    return min(abs(a[0] - b[0]), abs(a[0] + a[2] - b[0] - b[2]) / 2) < ch


def divided(rgb, a, b):
    """兩個字框之間有沒有橫貫的分隔線（框線、格間、表格線）：空隙裡有一條幾乎整條同色，而且它的兩側都有
    平行的線從頭到尾和它顏色差很多。線要橫貫兩框聯集的寬，畫裡的短線不算。"""
    dx = max(b[0] - a[2], a[0] - b[2])
    dy = max(b[1] - a[3], a[1] - b[3])
    if max(dx, dy) <= 0:
        return False
    u = union_box([a, b])
    if dy >= dx:
        band = rgb[min(a[3], b[3]):max(a[1], b[1]), u[0]:u[2]]
    else:
        band = rgb[u[1]:u[3], min(a[2], b[2]):max(a[0], b[0])].transpose(1, 0, 2)
    g = band.mean(axis=2)
    n, w = g.shape
    # 先排除不可能的（結果和整個掃過一樣）：平均與中位數都落在灰階範圍內，範圍不到 DIVIDER_DIFF 就不會有差那麼多的線
    if n < 3 or g.size == 0 or g.max() - g.min() < DIVIDER_DIFF:
        return False
    x = np.arange(w)
    cuts = np.linspace(0, w, DIVIDER_CHUNKS + 1).astype(np.int64)
    reach = int(DIVIDER_SLOPE * w)
    for off in range(-reach, reach + 1):
        shift = np.round(off * x / max(1, w - 1)).astype(np.int64)
        ys = np.arange(max(0, -off), min(n, n - off))
        if len(ys) < 3:
            continue
        lines = g[ys[:, None] + shift[None, :], x[None, :]]
        mid = np.median(lines, axis=1)
        solid = (np.abs(lines - mid[:, None]) < DIVIDER_NEAR).mean(axis=1) >= DIVIDER_SOLID
        if not solid.any():
            continue
        tone = np.stack([lines[:, p:q].mean(axis=1) for p, q in zip(cuts[:-1], cuts[1:])], axis=1)
        for i in np.flatnonzero(solid):
            far = (np.abs(tone - mid[i]) >= DIVIDER_DIFF).sum(axis=1) >= DIVIDER_CHUNKS - 1
            if far[:i].any() and far[i + 1:].any():
                return True
    return False


def find_bubble(box, bubbles):
    """字框中心落在哪個 bubble 框裡（好幾個時取面積最小的）；沒有回 None（回索引）。"""
    cx, cy = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
    hit = [i for i, b in enumerate(bubbles) if b[0] <= cx < b[2] and b[1] <= cy < b[3]]
    return min(hit, key=lambda i: (area(bubbles[i]), i)) if hit else None


def group_items(items, bubbles, rgb=None):
    """字框（已收緊、已去重、有 dir／font）→ 分組。items 每筆 {'box','cls','score','dir','font'[,'line']}；bubbles：整數框。
    字級差與框內字的距離用 _gsize（第一版的欄寬），不用修正過的 font——門檻是用第一版定的，分塊結果不跟著字級估法變。
    規則（計畫第 2 節）：
      1. text_bubble 的字框中心在同一個 bubble 框裡、彼此間距 < 1.5 個字、底色沒有差很多 → 併一塊（kind bubble，bubble＝那個框）。
      4. text_free 之間：方向相同、字級差 ≤ 30%、間距 < 1 個字（用 unit，見 gap_unit）、上下兩行橫排有對齊、
         中間沒有分隔線（divided；沒給 rgb 就不看）→ 併一塊（kind free）。
      退路：text_bubble 但沒對到任何 bubble 框的，彼此照 4 的條件併（kind bubble，bubble None）。
      3. 框外旁白方框第一版不另外偵測，照框外字處理（模型給 text_free 的就照 4 併）。
    字框的 kind 照模型的類別（框內字／框外字分對率 96.9%，知識頁〈結果〉）。回 [{'idx': [...], 'kind', 'bubble': 索引|None}]。"""
    n = len(items)
    owner = [find_bubble(it['box'], bubbles) if it['cls'] == 'text_bubble' else None for it in items]
    uf = _UF(n)
    for i in range(n):
        for j in range(i + 1, n):
            a, b = items[i], items[j]
            if a['cls'] != b['cls']:
                continue
            if a['cls'] == 'text_bubble' and owner[i] is not None:
                if (owner[j] == owner[i] and gap(a['box'], b['box']) < BUBBLE_GAP_CHARS * max(_gsize(a), _gsize(b))
                        and not _grounds_differ(a, b)):
                    uf.union(i, j)
                continue
            if a['cls'] == 'text_bubble' and owner[j] is not None:
                continue
            if uf.find(i) != uf.find(j) and _geo_mergeable(a, b) and not (rgb is not None and divided(rgb, a['box'], b['box'])):
                uf.union(i, j)
    groups = {}
    for i in range(n):
        groups.setdefault(uf.find(i), []).append(i)
    out = []
    for idx in groups.values():
        cls = items[idx[0]]['cls']
        out.append({'idx': idx, 'kind': 'bubble' if cls == 'text_bubble' else 'free',
                    'bubble': owner[idx[0]] if cls == 'text_bubble' else None})
    return out


def _block_dir_font(parts, key='font'):
    """一塊的方向＝成員面積加權多數；字級＝同方向成員字級（parts 的 key 欄）的中位數。"""
    wv = sum(area(p['box']) for p in parts if p['dir'] == 'v')
    wh = sum(area(p['box']) for p in parts if p['dir'] == 'h')
    dr = 'v' if wv >= wh else 'h'
    get = _gsize if key == 'line' else (lambda p: p['font'])
    fonts = [get(p) for p in parts if p['dir'] == dr] or [get(p) for p in parts]
    return dr, max(MIN_FONT, int(round(float(np.median(fonts)))))


def dedupe_bubbles(bubbles, W, H):
    """bubble 框：NMS 0.5 後整數化。回 [[x1,y1,x2,y2], …]（依分數高到低）。"""
    kept = nms([b for b in bubbles if area(b['box']) > 0], BUBBLE_NMS_IOU)
    return [int_box(b['box'], W, H) for b in kept]


def make_blocks(items, bubbles, rgb=None):
    """分組 → block（還沒有 id／neighbors）。另帶暫用的 '_line'（第一版字級，link_neighbors 用；build_blocks 最後拿掉）。"""
    blocks = []
    for g in group_items(items, bubbles, rgb):
        parts = sorted((items[i] for i in g['idx']), key=lambda p: (p['box'][1], -p['box'][2], p['box'][0]))
        dr, font = _block_dir_font(parts)
        _, line = _block_dir_font(parts, 'line')
        blocks.append({
            'id': 0,
            'box': union_box([p['box'] for p in parts]),
            'parts': [list(p['box']) for p in parts],
            'kind': g['kind'],
            'bubble': list(bubbles[g['bubble']]) if g['bubble'] is not None else None,
            'dir': dr,
            'font': font,
            'score': round(max(float(p['score']) for p in parts), 4),
            'neighbors': [],
            '_line': line,
        })
    return blocks


def link_neighbors(blocks):
    """相連的對話框記 neighbors（就地改）：兩塊的 bubble 框是同一個、相交、或相距 < 0.5 個字（字＝兩塊字級大的那個；
    有 '_line' 用它，同分塊理由）。blocks 要已有 id。"""
    for b in blocks:
        b['neighbors'] = []
    bb = [b for b in blocks if b.get('bubble')]
    for i in range(len(bb)):
        for j in range(i + 1, len(bb)):
            a, b = bb[i], bb[j]
            ch = max(a.get('_line', a['font']), b.get('_line', b['font']))
            if a['bubble'] == b['bubble'] or inter(a['bubble'], b['bubble']) > 0 \
                    or gap(a['bubble'], b['bubble']) < NEIGHBOR_GAP_CHARS * ch:
                a['neighbors'].append(b['id'])
                b['neighbors'].append(a['id'])
    for b in blocks:
        b['neighbors'].sort()


# ---------------------------------------------------------------- 閱讀順序

def _bands(blocks, ltr=False):
    """由上而下分帶（和最上面那塊的上半重疊的算同一帶），帶內由右而左（ltr 時由左而右）。排序鍵含完整座標，同一張圖順序固定。"""
    def across(b):
        return (b['box'][0], b['box'][2]) if ltr else (-b['box'][2], b['box'][0])
    rest = sorted(blocks, key=lambda b: (b['box'][1], *across(b), b['box'][3]))
    out = []
    while rest:
        top = rest[0]
        lim = top['box'][1] + 0.5 * (top['box'][3] - top['box'][1])
        band = [b for b in rest if b['box'][1] < lim]
        band.sort(key=lambda b: (across(b)[0], b['box'][1], across(b)[1], b['box'][3]))
        out.extend(band)
        rest = [b for b in rest if b['box'][1] >= lim]
    return out


def reading_order(blocks, W, H, ltr=False):
    """日漫右上到左下：由上而下分帶、帶內由右而左；寬 > 高 × 1.3 的跨頁先右半頁（塊中心在右半）再左半頁。
    ltr：由左到右讀的圖（韓文、橫排的條漫），帶內與跨頁的左右都反過來。回排好的新串列（不改 id）。"""
    if W > SPREAD_RATIO * H:
        mid = W / 2
        right = [b for b in blocks if (b['box'][0] + b['box'][2]) / 2 >= mid]
        left = [b for b in blocks if (b['box'][0] + b['box'][2]) / 2 < mid]
        return _bands(left, ltr) + _bands(right, ltr) if ltr else _bands(right) + _bands(left)
    return _bands(blocks, ltr)


def reorder(blocks, W, H, ltr):
    """讀完字才知道要由左到右、或塊併過之後：重排、id 從 1 重新連號、neighbors 換成新的 id（不在串列裡的拿掉）。回新的串列。"""
    out = reading_order(blocks, W, H, ltr=ltr)
    new_id = {b['id']: k for k, b in enumerate(out, 1)}
    for b in out:
        b['neighbors'] = sorted(new_id[v] for v in b['neighbors'] if v in new_id)
        b['id'] = new_id[b['id']]
    return out


# ---------------------------------------------------------------- 夾著數字的一行

def _same_row(a, b):
    """a 在 b 左邊、同一列、隔不到 1 個字。"""
    p, q = a['box'], b['box']
    ha, hb = p[3] - p[1], q[3] - q[1]
    return (p[0] < q[0] and -0.25 * ha <= q[0] - p[2] < FREE_GAP_CHARS * max(a['font'], b['font'])
            and min(p[3], q[3]) - max(p[1], q[1]) >= ROW_OVERLAP * min(ha, hb) and max(ha, hb) <= ROW_HEIGHT * min(ha, hb))


def _columns(a, b):
    """左右都是直排的欄，不是同一行字。各只有一個字的不算：一個字量不準方向（「第」「話」也會量成直排）。"""
    return a['dir'] == b['dir'] == 'v' and max(len(classify.letters(classify.norm(x['src']))) for x in (a, b)) > 1


def join_number_rows(blocks, max_chars):
    """框外同一列、左右都是字、中間夾著數字的（「第1話」）併成一塊。數字窄，字級量得小，分塊時併不起來，單獨留著會被當成頁碼。
    讀完字才知道哪塊是數字，所以放在讀字之後，原文直接接起來；
    接完超過 max_chars 個字的不併。回新的串列；有併的話 id 不連號，要再 reorder。"""
    def words(b):
        return b['kind'] == 'free' and classify.letters(classify.norm(b['src'])) and not classify.is_digits(b['src'])
    out = list(blocks)
    for num in blocks:
        if num['kind'] != 'free' or not classify.is_digits(num['src']):
            continue
        left = [b for b in out if words(b) and _same_row(b, num)]
        right = [b for b in out if words(b) and _same_row(num, b)]
        if not left or not right:
            continue
        row = [max(left, key=lambda b: b['box'][2]), num, min(right, key=lambda b: b['box'][0])]
        if _columns(row[0], row[2]) or not _font_close(row[0]['font'], row[2]['font']) or sum(len(b['src']) for b in row) > max_chars:
            continue
        out = [b for b in out if not any(b is r for r in row)]
        out.append(dict(row[0], box=union_box([b['box'] for b in row]), parts=[p for b in row for p in b['parts']], dir='h',
                        font=int(round((row[0]['font'] + row[2]['font']) / 2)), score=max(b['score'] for b in row), neighbors=[],
                        src=''.join(b['src'] for b in row), conf=min(b['conf'] for b in row), hitLimit=any(b['hitLimit'] for b in row)))
    return out


# ---------------------------------------------------------------- 碰到圖的上下緣

def _is_band(rgb, sub, x1, x2, c, label, font):
    """貼邊的塊 c 是不是橫貫的黑帶。rgb＝成員框那幾列、整張圖寬；sub＝它的 x1～x2。"""
    w = x2 - x1
    if c[2] < PAGE_EDGE_BAND * w:
        return False
    left = max(0, x1 - w)
    wide = rgb[:, left:x2 + w]
    d = np.abs(wide.astype(np.int16) - estimate_bg(sub).astype(np.int16)[None, None, :]).max(axis=2)
    lab, comps = components(d >= T_DIFF)
    y, x = np.argwhere(label == c[5])[0]
    size = {k[5]: k[2] for k in comps}
    return size[lab[y, x + x1 - left]] > PAGE_EDGE_BAND_CHARS * min(w, font)


def _is_dot(c):
    return c[4] >= PAGE_EDGE_DOT_FILL * c[2] * c[3] and max(c[2], c[3]) <= PAGE_EDGE_DOT_ASPECT * min(c[2], c[3])


def _stroke_size(label):
    """貼邊的塊至少要多大（長邊）才像筆畫：平常不限；滿是碎塊的底見 PAGE_EDGE_SPECK*。"""
    comps = [c for c in components(label > 0)[1] if c[4] >= T_MIN_AREA]
    half = PAGE_EDGE_SPECK_SIZE * max((max(c[2], c[3]) for c in comps if not _is_dot(c)), default=0)
    inner = [c for c in comps if not _touches(c, label.shape[1], label.shape[0])]
    dots = [max(c[2], c[3]) for c in inner if _is_dot(c)]
    specks = sum(_is_dot(c) or max(c[2], c[3]) < half for c in inner)
    if specks < PAGE_EDGE_SPECKS or specks < PAGE_EDGE_SPECK_SHARE * len(inner):
        return 0
    return max(half, PAGE_EDGE_DOT_SIZE * float(np.median(dots)) if dots else 0)


def lost_first_char(block, font):
    """讀出的字以長音開頭（呼叫的人先確認過）的塊：對話框碰到圖的上緣、字也在上緣附近，前一個字在上一張。"""
    bubble = block.get('bubble')
    return bool(bubble) and bubble[1] <= PAGE_EDGE_BUBBLE and block['box'][1] <= PAGE_EDGE_MID_WORD * font


def touches_page_edge(rgb, block, font=None, dots=False):
    """字的筆畫有沒有碰到圖的最上面或最下面一列（字可能被切在兩張圖中間）。只看框不準：字離邊幾 px 時框也會貼到邊。
    把靠邊的成員框延伸到圖的邊，用收緊同一套找字墨跡，看留下的塊有沒有碰到那一列；框線與畫由那一套排除。
    沒把握就當成沒碰到（照翻）：誤判會讓完整的台詞整塊不見。底色不均時分不出筆畫和畫、網點，一律當成沒碰到。
    對話框本身碰到那個邊的，筆畫離邊夠近也算（PAGE_EDGE_CHARS）。font：量那個距離用的字級，沒給用 block 的；
    dots：讀出的字以刪節號結尾，圖的下緣不套這條（切掉的只是幾個點，句子是完整的）。"""
    H, W = rgb.shape[:2]
    near = PAGE_EDGE_CHARS * (font or block['font'])
    bubble = block.get('bubble')
    for x1, y1, x2, y2 in block['parts']:
        for at_top, distance in ((True, y1), (False, H - y2)):
            cut = bubble and (bubble[1] <= PAGE_EDGE_BUBBLE if at_top else bubble[3] >= H - PAGE_EDGE_BUBBLE and not dots)
            if distance > (max(PAGE_EDGE_NEAR, near) if cut else PAGE_EDGE_NEAR):
                continue
            sub = rgb[0:y2, x1:x2] if at_top else rgb[y1:H, x1:x2]

            def at_edge(c, top=at_top, h=sub.shape[0], reach=near if cut else 0):
                away = c[1] if top else h - c[1] - c[3]
                return away <= 0 or away < reach
            ink = text_ink(sub)
            hits = [c for c in ink['keep'] if at_edge(c)]
            if not hits:
                continue
            least = _stroke_size(ink['label'])
            rows = rgb[0:y2] if at_top else rgb[y1:H]
            if any(max(c[2], c[3]) >= least and not _is_band(rows, sub, x1, x2, c, ink['label'], block['font']) for c in hits):
                return True
    return False


# ---------------------------------------------------------------- 整條

def build_blocks(rgb, det, stats=None):
    """detect() 的結果 → blocks（還沒有 src／conf／skip）。
    依序：補漏去重 → 收緊 → 相交的對話框讓開 → 套疊去重 → 方向與字級 → 分塊 → 閱讀順序（id 從 1 連號）→ neighbors。
    stats（dict）有給時另記：merge（補漏去重各規則）、tight（收／沒收原因的個數）、nestedDrop、items（去重後字框數）。"""
    st = stats if stats is not None else {}
    H, W = rgb.shape[:2]
    mst = st.setdefault('merge', {})
    cands = merge_candidates(det.get('page', []), det.get('tiles', []), mst)
    bubbles = dedupe_bubbles(det.get('bubbles', []), W, H)
    items = []
    tst = st.setdefault('tight', {})
    for c in cands:
        tb, info = tighten(rgb, int_box(c['box'], W, H))
        key = 'tight' if info['tight'] else 'kept:' + info['reason']
        tst[key] = tst.get(key, 0) + 1
        items.append({'box': tb, 'cls': c['cls'], 'score': float(c['score']), 'src': c.get('src')})
    n0 = len(items)
    give_way(rgb, items, bubbles)
    items = dedupe_nested(items)
    st['nestedDrop'] = n0 - len(items)
    st['items'] = len(items)
    for it in items:
        info = dir_font_info(rgb, it['box'])
        it.update((k, info[k]) for k in ('dir', 'font', 'line', 'unit', 'ink', 'ground'))
    blocks = reading_order(make_blocks(items, bubbles, rgb), W, H)
    for k, b in enumerate(blocks, 1):
        b['id'] = k
    link_neighbors(blocks)
    for b in blocks:
        b.pop('_line', None)
    return blocks
