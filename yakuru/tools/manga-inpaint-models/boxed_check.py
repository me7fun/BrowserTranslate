# 框內字填色試驗（P3-4）：確認「對話框裡的字用底色填掉」在找字模型給的框底下還行不行。兩個找字來源各做一份：
#   ogkalu＝ogkalu/comic-text-and-bubble-detector（門檻 0.4，首選；框偏鬆，有 text_bubble／text_free 類別與 bubble 框）
#   ctd＝comic-text-detector（次選；框貼字，沒有類別、沒有 bubble 框）
# 開發用試驗腳本，不進產品路徑；不改 yakuru/ 正式程式（只匯入 render/manga_render.py 讀 INK_T 等常數）。
#
# 用法（共用 venv；只要 numpy、cv2、PIL，不用顯示卡、不連網）：
#   <venv>\Scripts\python.exe boxed_check.py [--det ogkalu|ctd|both] [--root <樣本根>] [--out <樣本根>\out\p34-boxed]
#                                           [--pages id1,id2]
#   看結果：在樣本根跑 python -m http.server <埠>，開 http://127.0.0.1:<埠>/out/p34-boxed/index.html（兩個來源對照，
#     連到 ogkalu/index.html、ctd/index.html）
#   測試：<venv>\Scripts\python.exe test_boxed_check.py
# 讀（全部只讀）：<root>\pages.json、pages\、ref\<id>.json（參考答案）、runs\<run>\<id>.json（框：blocks[].box 左上含
#   右下不含）、raw\ogkalu-cuda\<id>.json（ogkalu 才讀：dets 裡 cls=bubble 的對話框框）。來源設定見 DETS。
# 寫：<out>\index.html（對照）、<out>\<det>\index.html、summary.json、pages\<id>_{o.jpg,a.png,b.png}、crops\<id>_<框>.png。
#
# 對象：框對上參考答案（交集面積最大、交集 ≥ 兩者較小面積 20%）translate==true 的塊。
#   ogkalu：text_bubble 框＝框內字；text_free 框裡「框外一圈單色、外圈墨水 < 1%」的也照 (b) 填、分開統計。
#   ctd：沒有類別，照參考答案分——note 以 free 開頭（壓在圖上）的不做，其餘（boxed、舊 10 頁沒標記的）都當框內字，
#     舊 10 頁靠 (b) 的「外圈是不是單色」分出要 inpaint 的。
# 兩種做法：
#   (a) 天真：框整個長方形填「框內非墨水像素的中位數色」。
#   (b) 收緊到墨跡（plan_block；P3-5 照這個接，兩個來源同一套程式，只差 grow：ogkalu 0、ctd CTD_GROW＝8px）：
#     0. 找墨水的框＝模型的框四邊外擴 grow（貼字的框，框外的標音小字、反鋸齒才找得到）；以下「框」都指外擴後的。
#     1. 極性（polarity）：框內灰階中位數＝底色。底 < 100 → 字比底亮；底 ≥ 195 → 字比底暗；中間調（紅泡、半透明泡）
#        看離底 80 以上、所在元件不碰框邊的亮／暗像素，兩邊都夠多就取離底更遠的那邊（黑字的粗白邊不會蓋過黑字）。
#        墨水門檻：字比底暗＝灰階 < min(140, 底−40)；字比底亮＝灰階 > max(115, 底+40)。
#     2. 分元件用「線」＝離底 40 以上的像素（含反鋸齒、淡灰線；細框線被反鋸齒切成一段段墨水時，整條仍是一個元件）。
#        視窗＝框外擴 WIN_MARGIN（40px）。字＝元件整個在框內、不碰框邊、不是橫跨整個框（寬高都 ≥ 85%）、
#        不是「寬高都 ≥ 60% 又稀疏（< 12%）」的細線圈、最長邊 ≤ 8f（整段落在框內的長線算畫面）；
#        字大小 f＝最大的三分之一個元件最長邊的中位數（標音小字、刪節號的點再多也不會把 f 拉小）。
#        被框切到的字（accept_edge）：碰框邊但最長邊 ≤ 1.5f、伸出框外 ≤ 0.5f，而且和字在同一個泡內（框線另一邊的背景
#        小字不算）。其餘（碰框邊的框線、伸出去的頭髮、泡裡的大圖）＝畫面。
#        救回白邊字（rescue_outlined）：字壓在頭髮、網點這種填滿的畫面邊上、只靠白邊隔開時會和畫面連成一個元件；
#        「密的」畫面元件（線佔外接長方形 ≥ 30%）裡，整個在框內、最長邊 ≤ 8f、外擴 1～3px 那圈 ≥ 60% 是底色的墨水
#        子元件改算字（細框線稀疏，碎段不會被救，淡框線保護照舊）。
#     3. 泡內範圍（interior_mask）：不是線、扣掉畫面外擴 1px 的像素做 4 連通分區，碰到字（外擴 1px）的區＝泡內。
#     4. 擦除範圍 E＝字的外接長方形外擴 0.3f（ERASE_PAD；夾在「框 ∪ 字的外接長方形」裡）∩（泡內 ∪ 字外擴 2px）
#        ∩ 不是畫面外擴 2px。
#     5. 底色看長方形外面緊貼一圈（0.5f 寬）裡「泡內、不是墨水、不是墨水畫面外擴 2px」的像素（這裡的泡內只用墨水當
#        隔牆，漸層、淡網點留在圈裡，才會被判成不是單色）；不到 20 個改看視窗裡整個泡內扣掉長方形，再不到看字縫。
#        各通道標準差最大值 < 18（SOLID_SPREAD；底色不是白也不是黑時收緊到 8，MID_SPREAD）＝單色 → E 填中位數色
#        （圈裡淡線的比例只記錄，見 ringLinePct）；
#        否則標「要 inpaint」：遮罩＝字外擴 0.12f
#        ＋字旁 0.25f 內比底亮 25 以上的白邊（字比底亮時反過來）、扣畫面外擴 2px（救回的白邊字本身與外擴 1px 不扣）；
#        這裡不補，交給擦字模型（並排頁洋紅色）。遮罩不到框面積 2% 也標「遮罩沒蓋到字」（字根本沒分出來）。
#        text_free（free_box）改看模型的框外一圈，外圈墨水 ≥ 1% 一律不填（字壓在效果線、碎片上）。
#     6. 斷言：E 不碰畫面外擴 2px、動到的墨水一定是字。
# 量的數字（每塊與彙總，分 set／黑白彩色頁／字比底亮／參考塊 note）：單色比例、要 inpaint、inpaint 遮罩蓋到的字比例；
#   殘字與「參考塊外線條被改」都用「線」量（離底 40 以上，含反鋸齒與淡灰線）：殘字看參考塊外擴 2px、扣掉伸出參考塊
#   外擴 max(4, 0.4f) 的元件（畫面）；參考塊外＝所有 translate 參考塊外擴 6px 以外。(a)(b) 都量；
#   框碰到或跨出 bubble 框的塊數（只有 ogkalu）；分不出字的塊；每頁耗時（(b) 的分墨水＋填色，CPU 單執行緒）。

import argparse
import html
import importlib.util
import json
import os
import sys
import time

import numpy as np
import cv2
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
_MR = os.path.normpath(os.path.join(HERE, '..', '..', 'render', 'manga_render.py'))


def _load_render():
    try:
        spec = importlib.util.spec_from_file_location('yakuru_manga_render_ref', _MR)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        return mod
    except Exception:
        return None


_mr = _load_render()
INK_T = getattr(_mr, 'INK_T', 140)                 # 灰階 < 140＝墨水（同 manga_render）
SOLID_SPREAD = getattr(_mr, 'SOLID_SPREAD', 18)    # 單色底：標準差 < 18
ERASE_PAD = getattr(_mr, 'ERASE_PAD', 0.3)         # 擦除範圍外擴 0.3 字
DARK_BG = 100           # 框內灰階中位數 < 100＝深色底（白字）
BG_GAP = 40             # 墨水門檻至少離底色 40 灰階
VOTE_GAP = 80           # 中間調的底判極性：看離底 80 以上的亮、暗像素
MID_BG = 195            # 底色 ≥ 195＝淺底，字一定比底暗
WIN_MARGIN = 40         # 分墨水／泡內／外圈的視窗：框外擴 40px
SPAN = 0.85             # 寬高都 ≥ 框的 85%＝橫跨整個框（框住整個泡時的框線），算畫面
OUTLINE_FRAC = 0.6      # 寬高都 ≥ 框的 60%、而且墨水只佔外接長方形 < 12%＝細線圍起來的（泡的框線、圖），算畫面
OUTLINE_DENS = 0.12
GLYPH_MAX = 8.0         # 字元件最長邊 ≤ 8 字（字大小見 split_ink_box；直書的長波浪號「〜〜〜」實測到 6.8 字長，
                        #   4 字會把它當畫面留下；只擋整段落在框內的長線）
EDGE_MAX = 1.5         # 碰框邊的元件：最長邊 ≤ 1.5 字、伸出框外 ≤ 0.5 字＝被框切到的字
EDGE_OUT = 0.5
DENSE_ART = 0.3         # 畫面元件的線像素佔外接長方形 ≥ 30%＝填滿的區塊（頭髮、網點），裡面有白邊的字可救回
HALO_RING = 0.6         # 墨水子元件外擴 1～3px 那圈 ≥ 60% 是底色＝字有白邊
MID_SPREAD = 8         # 底色不是白（任一通道 < 235）也不是黑（任一通道 > 25）時，單色門檻收緊到 8
CTD_GROW = 8           # ctd 的框貼字：找墨水前框四邊先外擴 8px（框外的標音小字、反鋸齒、描邊）
FREE_RING_INK = 1.0    # text_free：框外一圈的墨水 ≥ 1%＝字壓在畫上，不走填色
HALO_UP = 25          # 要 inpaint 的塊：字旁邊比底色亮 25 以上的像素＝字的白邊（光暈），一起進遮罩
ART_GUARD = 2           # 畫面外擴 2px 不動
RING_MIN = 20

DEFAULT_ROOT = r'C:\Work\SideProject\yakuru-image-samples\manga-local'


# ---------------------------------------------------------------------------
# 純函式（test_boxed_check.py 測這些）
# ---------------------------------------------------------------------------

def disk(r):
    r = max(0, int(r))
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))


def dil(m, r):
    if r <= 0:
        return m.copy()
    return cv2.dilate(m.astype(np.uint8), disk(r)).astype(bool)


def polarity(gray_box):
    """框內灰階 → (dark, 底色灰階, 墨水門檻)。dark＝字比底亮（黑底白字、紅泡白字）：墨水＝灰階 > 門檻；
    否則墨水＝灰階 < 門檻。底色＝框內灰階中位數（模型的框偏鬆，底佔多數）。
    底色 < DARK_BG 一律算字比底亮；底色 ≥ MID_BG 一律算字比底暗。中間調的底（紅泡約 100、半透明泡約 160）：
    亮、暗兩邊各取離底 VOTE_GAP 以上、而且所在元件不碰框邊的像素（框線、伸進來的畫會碰框邊），
    不到框面積 0.5% 的那邊不算；兩邊都夠就取「離底更遠」（第 95 百分位）的那邊——
    彩色泡裡的黑字常帶粗白邊，白邊面積比字大、但離底沒有字那麼遠。"""
    bg = float(np.median(gray_box)) if gray_box.size else 255.0
    t_light = float(max(255 - INK_T, bg + BG_GAP))
    t_dark = float(min(INK_T, bg - BG_GAP))
    if bg < DARK_BG:
        return True, bg, t_light
    if bg < MID_BG and gray_box.size:
        h, w = gray_box.shape
        g = gray_box.astype(np.int16)
        far = {}
        for side, m, d in (('light', g > bg + VOTE_GAP, g - bg), ('dark', g < bg - VOTE_GAP, bg - g)):
            n, lab, st, _ = cv2.connectedComponentsWithStats(m.astype(np.uint8), connectivity=8)
            x, y, ww, hh = st[1:, 0], st[1:, 1], st[1:, 2], st[1:, 3]
            ok = np.concatenate([[False], (x > 0) & (y > 0) & (x + ww < w) & (y + hh < h)])
            sel = ok[lab]
            if sel.sum() >= 0.005 * h * w:
                far[side] = float(np.percentile(d[sel], 95))
        if 'light' in far and ('dark' not in far or far['light'] > far['dark']):
            return True, bg, t_light
    return False, bg, t_dark


def ink_of(gray, dark, t):
    return (gray > t) if dark else (gray < t)


def split_ink_box(ink, box):
    """ink：視窗裡的墨水（bool）；box：(x1, y1, x2, y2) 視窗座標，右下不含。
    回 (glyph, art, f)：字、畫面（bool，視窗大小）、估的字大小（px；沒有字元件時 0）。見檔頭 (b) 第 2 步。"""
    x1, y1, x2, y2 = box
    n, lab, st, _ = cv2.connectedComponentsWithStats(ink.astype(np.uint8), connectivity=8)
    if n <= 1:
        z = np.zeros(ink.shape, bool)
        return z, z.copy(), 0.0
    x, y, w, h = st[1:, 0], st[1:, 1], st[1:, 2], st[1:, 3]
    inside = (x > x1) & (y > y1) & (x + w < x2) & (y + h < y2)
    bw, bh = x2 - x1, y2 - y1
    span = (w >= SPAN * bw) & (h >= SPAN * bh)
    # 框住大半個框、又很稀疏（細線圍起來的）＝泡的框線或圖，不是字
    dens = st[1:, 4] / np.maximum(1, w * h)
    ring_like = (w >= OUTLINE_FRAC * bw) & (h >= OUTLINE_FRAC * bh) & (dens < OUTLINE_DENS)
    side = np.maximum(w, h)
    ok = inside & ~span & ~ring_like
    sizes = np.sort(side[ok & (side >= 3)])[::-1]
    if len(sizes) == 0:
        f = float(side[ok].max()) if ok.any() else 0.0
    else:
        # 字大小＝最大的三分之一個元件最長邊的中位數（標音小字、刪節號的點再多也不會把字大小拉小）
        f = float(np.median(sizes[:max(1, int(np.ceil(len(sizes) / 3.0)))]))
    # 比 GLYPH_MAX 字大的整條元件（兩個泡之間、整段落在框裡的框線，合併框常見）＝畫面
    ok = ok & (side <= GLYPH_MAX * max(f, 1.0))
    edge = np.zeros(len(ok), bool)
    if f > 0:
        # 被框切到的字（模型的框少框了一點）的候選：碰框邊、但不比 EDGE_MAX 字大、伸出框外不超過 EDGE_OUT 字。
        #   要不要算字由 plan_block 看它有沒有和字在同一個泡內（框線另一邊的背景小字不算）
        o = EDGE_OUT * f
        edge = ~inside & ~span & ~ring_like & (side <= EDGE_MAX * f) & \
            (x >= x1 - o) & (y >= y1 - o) & (x + w <= x2 + o) & (y + h <= y2 + o) & \
            (x < x2) & (y < y2) & (x + w > x1) & (y + h > y1)
    keep = np.concatenate([[False], ok])
    glyph = keep[lab]
    art = (lab > 0) & ~glyph
    edge_m = np.concatenate([[False], edge])[lab]
    return glyph, art, f, edge_m


def accept_edge(ink, glyph, art, edge_m):
    """被框切到的字的候選（edge_m）裡，和字在同一個泡內的（元件外擴 2px 碰到只用框內字算的泡內）併進字。
    回 (glyph, art)。"""
    if not edge_m.any():
        return glyph, art
    inter0 = dil(interior_mask(ink, art, glyph), 2)
    n, lab = cv2.connectedComponents(edge_m.astype(np.uint8), connectivity=8)
    hit = np.unique(lab[inter0 & edge_m])
    hit = hit[hit > 0]
    if len(hit) == 0:
        return glyph, art
    add = np.isin(lab, hit)
    glyph = glyph | add
    return glyph, art & ~add


def rescue_outlined(line, ink, glyph, art, box, f):
    """字壓在畫面（頭髮、網點這類填滿的區塊）邊上、只靠一圈白邊隔開時，用「線」分元件會和畫面連成一塊被當畫面。
    從「密的」畫面元件（線像素 / 外接長方形 ≥ DENSE_ART）裡，把符合下列條件的墨水子元件救回成字：
      整個在框內、最長邊 ≤ GLYPH_MAX 字、外擴 1～3px 那圈有 ≥ HALO_RING 是底色（不是線）＝字有白邊。
    細框線（稀疏）的碎段不救，淡框線保護照舊。回 (glyph, art, rescued)。"""
    if f <= 0 or not art.any():
        return glyph, art, np.zeros(art.shape, bool)
    x1, y1, x2, y2 = box
    n, lab, st, _ = cv2.connectedComponentsWithStats(art.astype(np.uint8), connectivity=8)
    dens = st[:, 4] / np.maximum(1, st[:, 2] * st[:, 3])
    dense = np.zeros(n, bool)
    dense[1:] = dens[1:] >= DENSE_ART
    if not dense.any():
        return glyph, art, np.zeros(art.shape, bool)
    cand = dense[lab] & ink
    m, cl, cs, _ = cv2.connectedComponentsWithStats(cand.astype(np.uint8), connectivity=8)
    rescued = np.zeros(art.shape, bool)
    for i in range(1, m):
        x, y, w, h, a = (int(v) for v in cs[i])
        if not (x > x1 and y > y1 and x + w < x2 and y + h < y2) or max(w, h) > GLYPH_MAX * f or a < 4:
            continue
        sl = (slice(max(0, y - 4), y + h + 4), slice(max(0, x - 4), x + w + 4))
        c = cl[sl] == i
        ring = dil(c, 3) & ~dil(c, 1)
        if ring.sum() and float((ring & ~line[sl]).sum()) / float(ring.sum()) >= HALO_RING:
            rescued[sl] |= c
    if not rescued.any():
        return glyph, art, rescued
    return glyph | rescued, art & ~rescued, rescued


def interior_mask(ink, art, glyph):
    """非墨水、扣掉畫面外擴 1px，4 連通分區；碰到字（外擴 1px）的區＝泡內。回 bool（視窗大小）。"""
    free = ~ink & ~dil(art, 1)
    n, fl = cv2.connectedComponents(free.astype(np.uint8), connectivity=4)
    touch = fl[dil(glyph, 1) & free]
    ids = np.unique(touch)
    ids = ids[ids > 0]
    if len(ids) == 0:
        return np.zeros(ink.shape, bool)
    return np.isin(fl, ids)


def solid_color(px):
    """px：N×3。回 (是不是單色, 標準差最大值, 中位數色)。"""
    if len(px) < RING_MIN:
        return False, None, None
    spread = float(np.std(px.astype(np.float32), axis=0).max())
    return spread < SOLID_SPREAD, spread, np.round(np.median(px, axis=0)).astype(np.uint8)


def plan_block(img, gray, box, free_box=False, grow=0):
    """img：H×W×3 uint8 RGB；gray：H×W uint8；box：模型的框 [x1, y1, x2, y2]（原圖像素，右下不含）。
    free_box＝text_free（看框外一圈判單色）；否則 text_bubble（ctd 的框也走這條）。
    grow＝找字墨水的範圍先把框四邊外擴幾 px（貼字的框——ctd——用；框外的標音小字、反鋸齒也要算這段字）。
      之後的「整個落在框內」「碰框邊」「被框切到的字」都以外擴後的框為準。
    回 plan（dict）：win（視窗 X1,Y1,X2,Y2）、box_w（視窗座標的框）、dark、bg、t、f、glyph、art、ink、interior、
      rect（擦除長方形，視窗座標）、E（填色範圍）、solid、spread、ringN、ringSrc、color、inpaint（要 inpaint 的遮罩）、status。
    status：'fill'｜'inpaint'｜'noglyph'。"""
    H, W = gray.shape
    bx1, by1, bx2, by2 = (int(round(v)) for v in box)
    bx1, by1, bx2, by2 = max(0, bx1 - grow), max(0, by1 - grow), min(W, bx2 + grow), min(H, by2 + grow)
    X1, Y1, X2, Y2 = max(0, bx1 - WIN_MARGIN), max(0, by1 - WIN_MARGIN), min(W, bx2 + WIN_MARGIN), min(H, by2 + WIN_MARGIN)
    g = gray[Y1:Y2, X1:X2]
    sub = img[Y1:Y2, X1:X2]
    lb = (bx1 - X1, by1 - Y1, bx2 - X1, by2 - Y1)
    dark, bg, t = polarity(gray[by1:by2, bx1:bx2])
    ink = ink_of(g, dark, t)
    # 分元件用「線」＝離底色 BG_GAP 以上的像素（含反鋸齒、淡的灰線；一定包含墨水）：
    #   細框線常被反鋸齒切成一段段墨水，用墨水門檻分元件，整段落在框內的碎段會被當成字擦掉、框線出現缺口
    line = ((g > bg + BG_GAP) if dark else (g < bg - BG_GAP)) | ink
    glyph, art, f, edge_m = split_ink_box(line, lb)
    if glyph.any():
        glyph, art = accept_edge(line, glyph, art, edge_m)
    glyph, art, rescued = rescue_outlined(line, ink, glyph, art, lb, f)
    art_ink = art & ink
    plan = {'win': (X1, Y1, X2, Y2), 'box_w': lb, 'dark': dark, 'bg': bg, 't': t, 'f': f, 'glyph': glyph, 'art': art,
            'ink': ink, 'free': free_box, 'ringInkPct': None, 'ringLinePct': None, 'rescuedPx': int(rescued.sum())}
    shape = g.shape
    empty = np.zeros(shape, bool)
    if not glyph.any():
        plan.update(interior=empty, rect=None, E=empty, solid=False, spread=None, ringN=0, ringSrc=None, color=None,
                    inpaint=empty, status='noglyph')
        return plan
    art2 = dil(art, ART_GUARD)
    interior = interior_mask(line, art, glyph)
    # 判底色用的範圍不扣淡的線（漸層、淡網點要讓它判成不是單色，不能被當成畫面扣掉）
    ai2 = dil(art_ink, ART_GUARD)
    interior_raw = interior_mask(ink, art_ink, glyph)
    ys, xs = np.nonzero(glyph)
    pad = max(2, int(round(ERASE_PAD * f)))
    # 夾在「框 ∪ 字的外接長方形」裡（被框切到的字伸出框外的部分也要擦）
    cx1, cy1 = min(lb[0], int(xs.min())), min(lb[1], int(ys.min()))
    cx2, cy2 = max(lb[2], int(xs.max()) + 1), max(lb[3], int(ys.max()) + 1)
    rx1, ry1 = max(cx1, int(xs.min()) - pad), max(cy1, int(ys.min()) - pad)
    rx2, ry2 = min(cx2, int(xs.max()) + 1 + pad), min(cy2, int(ys.max()) + 1 + pad)
    rectm = np.zeros(shape, bool)
    rectm[ry1:ry2, rx1:rx2] = True
    gd2 = dil(glyph, 2)
    E = rectm & (interior | gd2) & ~art2
    # 底色
    e = max(3, int(round(0.5 * f)))
    if free_box:
        # text_free：看模型的框外面一圈（框本身就是字的範圍）
        ringm = np.zeros(shape, bool)
        ringm[max(0, lb[1] - e):lb[3] + e, max(0, lb[0] - e):lb[2] + e] = True
        ringm[lb[1]:lb[3], lb[0]:lb[2]] = False
        srcs = [('outer', ringm & ~ink & ~ai2 & ~gd2)]
        plan['ringInkPct'] = round(100.0 * float((ringm & ink).sum()) / max(1, int(ringm.sum())), 2)
    else:
        ringm = np.zeros(shape, bool)
        ringm[max(0, ry1 - e):ry2 + e, max(0, rx1 - e):rx2 + e] = True
        ringm &= ~rectm
        srcs = [('ring', ringm & interior_raw & ~ink & ~ai2),
                ('interior', interior_raw & ~rectm & ~ink & ~ai2),
                ('gaps', rectm & interior_raw & ~gd2 & ~ink & ~ai2)]
    solid, spread, color, src, rn, bgv = False, None, None, None, 0, None
    for name, m in srcs:
        rn = int(m.sum())
        if rn >= RING_MIN:
            solid, spread, color = solid_color(sub[m])
            bgv = float(np.median(g[m]))
            src = name
            # 圈裡淡的線（網點、花紋、淡框線）佔幾 %：只記錄。試過 ≥ 2% 就不填，正常的泡（效果線框、框線反鋸齒）
            #   也有 2～5%，被誤判成要 inpaint 的比擋到的多，沒採用
            plan['ringLinePct'] = round(100.0 * float((m & line).sum()) / rn, 2)
            break
    if solid and int(color.min()) < 235 and int(color.max()) > 25 and spread >= MID_SPREAD:
        # 不是白也不是黑的底（彩色、半透明的泡）：標準差 16 就看得出紋理，填一塊平的顏色會變成色塊
        solid = False
    if free_box and plan['ringInkPct'] >= FREE_RING_INK:
        solid = False   # 字壓在畫上（框外一圈有效果線、碎片）：框裡完整落進框的小筆畫分不出是字還是畫，不填
    plan.update(interior=interior, rect=(rx1, ry1, rx2, ry2), ringN=rn, ringSrc=src, spread=spread, color=color,
                solid=solid)
    if solid:
        plan.update(E=E, inpaint=empty, status='fill')
    else:
        r = max(2, int(round(0.12 * f)))
        inp = dil(glyph, r)
        if bgv is not None:
            # 字的白邊（光暈）：字旁邊比底色亮很多（白字是暗很多）的像素也進遮罩，不然補完會留一圈字形
            near = dil(glyph, max(3, int(round(0.25 * f))))
            halo = near & ((g < bgv - HALO_UP) if dark else (g > min(250.0, bgv + HALO_UP)))
            inp |= dil(halo, 1)
        # 救回的字（白邊外就是畫面）本身和外擴 1px 也要補，不然字緣留一圈；inpaint 會照周圍重畫，碰到畫面的那 1px 可接受
        inp &= ~art2 | dil(rescued, 1)
        inp[:cy1, :] = False
        inp[cy2:, :] = False
        inp[:, :cx1] = False
        inp[:, cx2:] = False
        plan.update(E=empty, inpaint=inp, status='inpaint')
    return plan


def apply_plan(out, plan):
    """把 plan 的填色寫進 out（原地）。回改到的 bool 遮罩（視窗大小）。斷言不動畫面外擴 2px。"""
    if plan['status'] != 'fill':
        return np.zeros(plan['glyph'].shape, bool)
    X1, Y1, X2, Y2 = plan['win']
    E = plan['E']
    assert not (E & dil(plan['art'], ART_GUARD)).any(), 'E 碰到畫面墨水外擴 2px'
    assert not (E & plan['ink'] & ~plan['glyph']).any(), 'E 動到不是字的墨水'
    o = out[Y1:Y2, X1:X2]
    o[E] = plan['color']
    return E


def naive_fill(out, img, gray, box):
    """(a)：整個框填框內非墨水像素的中位數色（極性同 polarity）。回 (填色, dark)。"""
    H, W = gray.shape
    x1, y1, x2, y2 = (int(round(v)) for v in box)
    x1, y1, x2, y2 = max(0, x1), max(0, y1), min(W, x2), min(H, y2)
    gb = gray[y1:y2, x1:x2]
    dark, bg, t = polarity(gb)
    nonink = ~ink_of(gb, dark, t)
    px = img[y1:y2, x1:x2][nonink]
    if len(px) == 0:
        px = img[y1:y2, x1:x2].reshape(-1, 3)
    c = np.round(np.median(px, axis=0)).astype(np.uint8)
    out[y1:y2, x1:x2] = c
    return c, dark


# ---------------------------------------------------------------------------
# 對參考答案、bubble 框
# ---------------------------------------------------------------------------

def area(b):
    return max(0, b[2] - b[0]) * max(0, b[3] - b[1])


def inter(a, b):
    return area((max(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), min(a[3], b[3])))


def match_ref(box, refs):
    """交集最大的參考塊，交集 ≥ 兩者較小面積 20% 才算。回參考塊或 None。"""
    best, bi = None, 0
    for r in refs:
        i = inter(box, r['box'])
        if i > bi:
            best, bi = r, i
    if best is None or bi < 0.2 * min(area(box), area(best['box'])):
        return None
    return best


def bubble_rel(box, bubbles):
    """模型的 text 框和 bubble 框的關係：('inside'|'touch'|'cross'|'none', 離 bubble 框邊最近的距離)。
    取和 text 框交集最大的 bubble 框；交集 < text 框面積一半＝none。touch＝離邊 ≤ 2px；cross＝跨出去。"""
    best, bi = None, 0
    for b in bubbles:
        i = inter(box, b)
        if i > bi:
            best, bi = b, i
    if best is None or bi < 0.5 * area(box):
        return 'none', None
    gap = min(box[0] - best[0], box[1] - best[1], best[2] - box[2], best[3] - box[3])
    if gap < 0:
        return 'cross', round(float(gap), 1)
    if gap <= 2:
        return 'touch', round(float(gap), 1)
    return 'inside', round(float(gap), 1)


def ref_zone(shape, refs, margin):
    """參考塊（translate）外擴 margin 的聯集（bool）：這以外被改掉的墨水＝畫面被動到（不看分墨水的量法）。"""
    H, W = shape
    m = np.zeros(shape, bool)
    for r in refs:
        x1, y1, x2, y2 = r['box']
        m[max(0, y1 - margin):min(H, y2 + margin), max(0, x1 - margin):min(W, x2 + margin)] = True
    return m


def ref_text_mask(ink, rbox, f):
    """參考塊裡的字墨水（原圖墨水 ∩ 參考塊，扣掉伸出參考塊外擴 max(4, 0.4 字) 的元件與它外擴 2px）。
    ink：原圖整張的墨水（極性已處理）。回 (mask 在參考塊座標, 參考塊外擴後的座標偏移)。"""
    H, W = ink.shape
    m = max(4, int(round(0.4 * f)))
    x1, y1, x2, y2 = rbox
    X1, Y1, X2, Y2 = max(0, x1 - m - 2), max(0, y1 - m - 2), min(W, x2 + m + 2), min(H, y2 + m + 2)
    sub = ink[Y1:Y2, X1:X2]
    n, lab, st, _ = cv2.connectedComponentsWithStats(sub.astype(np.uint8), connectivity=8)
    lx1, ly1, lx2, ly2 = x1 - m - X1, y1 - m - Y1, x2 + m - X1, y2 + m - Y1
    out_ok = np.zeros(n, bool)
    for i in range(1, n):
        x, y, w, h = (int(v) for v in st[i][:4])
        out_ok[i] = x <= lx1 or y <= ly1 or x + w >= lx2 or y + h >= ly2   # 伸出外擴範圍＝畫面
    artm = dil(out_ok[lab], 2)
    rm = np.zeros(sub.shape, bool)
    rm[y1 - Y1:y2 - Y1, x1 - X1:x2 - X1] = True
    return rm & ~artm, (X1, Y1, X2, Y2)


# ---------------------------------------------------------------------------
# 跑全部
# ---------------------------------------------------------------------------

def load_json(p):
    with open(p, encoding='utf-8') as fh:
        return json.load(fh)


def color_pct(img):
    c = img.max(axis=2).astype(np.int16) - img.min(axis=2).astype(np.int16)
    return float((c > 40).mean() * 100)


def note_cat(r):
    n = (r.get('note') or '').strip()
    if n.startswith('boxed'):
        return 'boxed'
    if n.startswith('free'):
        return 'free'
    return 'unmarked'


CJK_FONT_PATH = r'C:\Windows\Fonts\msjh.ttc'
_font_cache = {}


def _label_font(size=14):
    """標籤用的中文字型；找不到就回 None（退回 cv2.putText，中文會變問號，印一次警告）。"""
    if size not in _font_cache:
        try:
            from PIL import ImageFont
            _font_cache[size] = ImageFont.truetype(CJK_FONT_PATH, size)
        except Exception as ex:
            print('警告：找不到中文字型 %s（%s），圖內標籤退回 cv2.putText' % (CJK_FONT_PATH, ex), file=sys.stderr, flush=True)
            _font_cache[size] = None
    return _font_cache[size]


def _draw_label(head, lab):
    font = _label_font()
    if font is None:
        cv2.putText(head, lab, (4, 16), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 0, 0), 1, cv2.LINE_AA)
        return head
    from PIL import ImageDraw
    pim = Image.fromarray(head)
    ImageDraw.Draw(pim).text((4, 2), lab, font=font, fill=(0, 0, 0))
    return np.asarray(pim).copy()


def crop_panel(imgs, box, labels, pad=24, scale_to=260):
    H, W = imgs[0].shape[:2]
    x1, y1, x2, y2 = (int(round(v)) for v in box)
    X1, Y1, X2, Y2 = max(0, x1 - pad), max(0, y1 - pad), min(W, x2 + pad), min(H, y2 + pad)
    k = max(1.0, min(3.0, scale_to / max(1, Y2 - Y1)))
    panels = []
    for im, lab in zip(imgs, labels):
        c = np.ascontiguousarray(im[Y1:Y2, X1:X2])
        c = cv2.resize(c, (int((X2 - X1) * k), int((Y2 - Y1) * k)), interpolation=cv2.INTER_NEAREST)
        head = np.full((22, c.shape[1], 3), 255, np.uint8)
        head = _draw_label(head, lab)
        panels.append(np.vstack([head, c]))
    gap = np.full((panels[0].shape[0], 8, 3), 200, np.uint8)
    row = []
    for i, p in enumerate(panels):
        if i:
            row.append(gap)
        row.append(p)
    return np.hstack(row)


DETS = {
    # 找字來源：結果檔（runs\<run>）、原始偵測檔（raw\<raw>，ogkalu 讀 bubble 框）、找墨水時框先外擴幾 px
    'ogkalu': {'run': 'ogkalu-t04', 'raw': 'ogkalu-cuda', 'grow': 0,
               'label': 'ogkalu/comic-text-and-bubble-detector（門檻 0.4，首選）'},
    'ctd': {'run': 'ctd', 'raw': 'ctd-cuda', 'grow': CTD_GROW,
            'label': 'comic-text-detector（ctd，次選）'},
}


def block_mode(det, b, r):
    """這個框要怎麼處理：'bubble'（框內填色；(a)(b) 都做）｜'free'（ogkalu 的 text_free：外圈單色才填）｜None（不處理）。
    ogkalu 照模型的類別；ctd 沒有類別，照參考答案：note 以 free 開頭（壓在圖上）的不做，其餘（boxed、舊 10 頁沒標記的）都做。"""
    if r is None or not r.get('translate'):
        return None
    if det == 'ogkalu':
        return 'bubble' if b['kind'] == 'text_bubble' else 'free'
    return None if note_cat(r) == 'free' else 'bubble'


def line_of(gray, dark, bg):
    return (gray > bg + BG_GAP) if dark else (gray < bg - BG_GAP)


def run(args, det):
    cfg = DETS[det]
    root = args.root
    out_root = args.out or os.path.join(root, 'out', 'p34-boxed')
    out_dir = os.path.join(out_root, det)
    os.makedirs(os.path.join(out_dir, 'pages'), exist_ok=True)
    os.makedirs(os.path.join(out_dir, 'crops'), exist_ok=True)
    if not args.pages:
        for fn in os.listdir(os.path.join(out_dir, 'crops')):   # 上一次留下的放大圖（只刪這個腳本寫的 .png）
            if fn.endswith('.png'):
                os.remove(os.path.join(out_dir, 'crops', fn))
    cv2.setNumThreads(1)
    pages = load_json(os.path.join(root, 'pages.json'))['pages']
    if args.pages:
        want = set(args.pages.split(','))
        pages = [p for p in pages if p['id'] in want]
    blocks_out, page_rows, unmatched_boxed = [], [], []
    skipped_free = 0
    for p in pages:
        pid = p['id']
        img = np.array(Image.open(os.path.join(root, p['file'])).convert('RGB'))
        gray = cv2.cvtColor(img, cv2.COLOR_RGB2GRAY)
        H, W = gray.shape
        ref = load_json(os.path.join(root, 'ref', pid + '.json'))
        trefs = [r for r in ref['blocks'] if r.get('translate')]
        allrefs = ref['blocks']
        runj = load_json(os.path.join(root, 'runs', cfg['run'], pid + '.json'))
        rawp = os.path.join(root, 'raw', cfg['raw'], pid + '.json')
        bubbles = []
        if det == 'ogkalu' and os.path.isfile(rawp):
            bubbles = [d['box'] for d in load_json(rawp)['dets'] if d['cls'] == 'bubble' and d['score'] >= 0.4]
        cp = p.get('colorPct')
        if cp is None:
            cp = color_pct(img)
        is_color = ('color' in (p.get('tags') or [])) or cp >= 8
        out_a = img.copy()
        out_b = img.copy()
        tint = np.zeros((H, W), bool)
        zone = ref_zone((H, W), trefs, 6)
        t_b = t_a = 0.0
        recs = []
        for b in runj['blocks']:
            r = match_ref(b['box'], allrefs)
            mode = block_mode(det, b, r)
            if mode is None:
                if r is not None and r.get('translate') and det == 'ctd':
                    skipped_free += 1
                continue
            t0 = time.perf_counter()
            plan = plan_block(img, gray, b['box'], free_box=(mode == 'free'), grow=cfg['grow'])
            if mode == 'free' and plan['status'] != 'fill':
                t_b += time.perf_counter() - t0
                recs.append((b, r, plan, mode))
                continue
            apply_plan(out_b, plan)
            t_b += time.perf_counter() - t0
            X1, Y1, X2, Y2 = plan['win']
            if plan['status'] == 'inpaint':
                tint[Y1:Y2, X1:X2] |= plan['inpaint']
            if mode == 'bubble':
                t0 = time.perf_counter()
                naive_fill(out_a, img, gray, b['box'])
                t_a += time.perf_counter() - t0
            recs.append((b, r, plan, mode))
        # 計數（用整頁擦完的結果）
        gray_a = cv2.cvtColor(out_a, cv2.COLOR_RGB2GRAY)
        gray_b = cv2.cvtColor(out_b, cv2.COLOR_RGB2GRAY)
        for b, r, plan, mode in recs:
            X1, Y1, X2, Y2 = plan['win']
            x1, y1, x2, y2 = (int(round(v)) for v in b['box'])
            x1, y1, x2, y2 = max(0, x1), max(0, y1), min(W, x2), min(H, y2)
            f = plan['f'] or 20.0
            ink_full = ink_of(gray, plan['dark'], plan['t'])
            line_full = line_of(gray, plan['dark'], plan['bg'])     # 線（含反鋸齒、淡的灰線）
            gb = np.zeros((H, W), bool)
            gb[Y1:Y2, X1:X2] = plan['glyph']
            ab = np.zeros((H, W), bool)
            ab[Y1:Y2, X1:X2] = plan['art']
            boxm = np.zeros((H, W), bool)
            boxm[y1:y2, x1:x2] = True
            Eb = np.zeros((H, W), bool)
            if plan['status'] == 'fill':
                Eb[Y1:Y2, X1:X2] = plan['E']
            ib = np.zeros((H, W), bool)
            ib[Y1:Y2, X1:X2] = plan['inpaint']
            # 參考塊：主要對上的，加上被這個框蓋住一半以上的 translate 塊。殘字看整個參考塊（外擴 2px 收反鋸齒），
            #   不只看模型的框裡——貼字的框（ctd）整框填色會留下框外的反鋸齒、標音小字
            rs = [r] + [q for q in trefs if q is not r and inter(b['box'], q['box']) >= 0.5 * area(q['box'])]
            text_px = res_a = res_b = cover = 0
            line_a = line_of(gray_a, plan['dark'], plan['bg'])
            line_b = line_of(gray_b, plan['dark'], plan['bg'])
            for q in rs:
                qb = q['box']
                qb2 = [max(0, qb[0] - 2), max(0, qb[1] - 2), min(W, qb[2] + 2), min(H, qb[3] + 2)]
                tm, (QX1, QY1, QX2, QY2) = ref_text_mask(line_full, qb2, f)
                sl = (slice(QY1, QY2), slice(QX1, QX2))
                tmask = line_full[sl] & tm
                text_px += int(tmask.sum())
                res_a += int((line_a[sl] & tm).sum())
                res_b += int((line_b[sl] & tm).sum())
                cover += int((tmask & ib[sl]).sum())
            rec = {
                'det': det, 'page': pid, 'set': p['set'], 'color': bool(is_color), 'boxId': b['id'], 'kind': b['kind'],
                'mode': mode, 'score': b.get('score'), 'box': b['box'], 'ref': r['id'], 'refs': [q['id'] for q in rs],
                'refNote': note_cat(r), 'refText': r.get('text') or '',
                'dark': bool(plan['dark']), 'bg': round(plan['bg'], 1), 'inkT': plan['t'], 'f': round(plan['f'], 1),
                'status': plan['status'], 'solid': bool(plan['solid']),
                'spread': None if plan['spread'] is None else round(plan['spread'], 1),
                'ringSrc': plan['ringSrc'], 'ringN': plan['ringN'], 'ringInkPct': plan['ringInkPct'],
                'ringLinePct': plan['ringLinePct'], 'rescuedPx': plan['rescuedPx'], 'fill': None if plan['color'] is None else [int(v) for v in plan['color']],
                'glyphPx': int(plan['glyph'].sum()), 'textPx': text_px,
            }
            if det == 'ogkalu':
                rel, gap = bubble_rel(b['box'], bubbles)
            else:
                rel, gap = 'n/a', None
            rec['bubble'] = rel
            rec['bubbleGap'] = gap
            if mode == 'bubble':
                # (a)：框裡的畫面（分墨水結果）、參考塊外的墨水與線條（不看分墨水）、殘字
                rec['aArtPx'] = int((ab & boxm).sum())
                rec['aOutsideRefInkPx'] = int((ink_full & boxm & ~zone).sum())
                rec['aOutsideRefLinePx'] = int((line_full & boxm & ~zone).sum())
                rec['aResidualPx'] = res_a
                rec['aResidualPct'] = round(100.0 * res_a / text_px, 1) if text_px else 0.0
            # (b)
            moved_art = int((Eb & ab).sum())
            assert moved_art == 0, (det, pid, b['id'], moved_art)
            assert int((Eb & ink_full & ~gb).sum()) == 0, (det, pid, b['id'])
            rec['bMovedArtPx'] = moved_art
            rec['bErasePx'] = int(Eb.sum())
            rec['bOutsideRefInkPx'] = int((Eb & ink_full & ~zone).sum())
            rec['bOutsideRefLinePx'] = int((Eb & line_full & ~zone).sum())
            rec['bInpaintPx'] = int(plan['inpaint'].sum())
            rec['bResidualPx'] = res_b if plan['status'] == 'fill' else None
            rec['bResidualPct'] = (round(100.0 * res_b / text_px, 1) if text_px else 0.0) \
                if plan['status'] == 'fill' else None
            rec['bInpaintCoverPct'] = (round(100.0 * cover / text_px, 1) if text_px else None) \
                if plan['status'] == 'inpaint' else None
            probs = []
            if mode == 'free' and plan['status'] != 'fill':
                rec['status'] = 'free-not-solid'      # 不在這次的範圍（框外不是單色的 text_free），不算問題
            else:
                if plan['status'] == 'noglyph':
                    probs.append('noglyph')
                if plan['status'] == 'inpaint':
                    probs.append('inpaint')
                    # 遮罩蓋不到參考塊裡的字 85%，或遮罩小到不到框面積 2%（字根本沒分出來；這時參考塊的字量法也可能失準）
                    if (rec['bInpaintCoverPct'] is not None and rec['bInpaintCoverPct'] < 85) or \
                            rec['bInpaintPx'] < 0.02 * area(b['box']):
                        probs.append('inpaint-miss')
                if plan['status'] == 'fill' and res_b >= 15 and text_px and res_b >= 0.03 * text_px:
                    probs.append('residual')
                if rec['bOutsideRefInkPx'] >= 15 or rec['bOutsideRefLinePx'] >= 30:
                    probs.append('b-art')
            rec['problems'] = probs
            rec['aDamage'] = mode == 'bubble' and (rec['aOutsideRefInkPx'] >= 15 or rec['aOutsideRefLinePx'] >= 30)
            rec['aResid'] = mode == 'bubble' and res_a >= 15 and bool(text_px) and res_a >= 0.03 * text_px
            blocks_out.append(rec)
        # 參考答案說 boxed、卻沒有被當框內字處理的塊（給參考）
        hit = {rec['ref'] for rec in blocks_out if rec['page'] == pid and rec['mode'] == 'bubble'}
        for rec in blocks_out:
            if rec['page'] == pid and rec['mode'] == 'bubble':
                hit.update(rec['refs'])
        for q in trefs:
            if note_cat(q) == 'boxed' and q['id'] not in hit:
                unmatched_boxed.append({'page': pid, 'ref': q['id'], 'text': q.get('text', '')})
        # 圖
        ov = img.copy()
        for bb in bubbles:
            cv2.rectangle(ov, (int(bb[0]), int(bb[1])), (int(bb[2]) - 1, int(bb[3]) - 1), (60, 120, 255), 1)
        modes = {b['id']: mode for b, r, plan, mode in recs}
        for b in runj['blocks']:
            x1, y1, x2, y2 = (int(v) for v in b['box'])
            md = modes.get(b['id'])
            if md == 'bubble':
                col, th = (0, 200, 0), 2
            elif md == 'free':
                col, th = (0, 190, 220), 2
            else:
                col, th = ((255, 150, 0) if b['kind'] == 'text_free' else (170, 170, 170)), 1
            cv2.rectangle(ov, (x1, y1), (x2 - 1, y2 - 1), col, th)
            cv2.putText(ov, str(b['id']), (x1 + 2, y1 + 14), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (220, 0, 0), 1, cv2.LINE_AA)
        vb = out_b.copy()
        vb[tint] = (vb[tint].astype(np.float32) * 0.45 + np.array([255, 0, 255], np.float32) * 0.55).astype(np.uint8)
        pdir = os.path.join(out_dir, 'pages')
        Image.fromarray(ov).save(os.path.join(pdir, pid + '_o.jpg'), quality=90)
        Image.fromarray(out_a).save(os.path.join(pdir, pid + '_a.png'))
        Image.fromarray(vb).save(os.path.join(pdir, pid + '_b.png'))
        for rec in blocks_out:
            if rec['page'] == pid and (rec['problems'] or rec['aDamage'] or rec['aResid']):
                ob = img.copy()
                x1, y1, x2, y2 = (int(v) for v in rec['box'])
                cv2.rectangle(ob, (x1, y1), (x2 - 1, y2 - 1), (0, 200, 0), 1)
                c = crop_panel([ob, out_a, vb], rec['box'], ['原圖（綠框＝找字框）', '整框直接填', '收緊到墨跡再填'])
                Image.fromarray(c).save(os.path.join(out_dir, 'crops', '%s_%d.png' % (pid, rec['boxId'])))
        n_b = sum(1 for rec in blocks_out if rec['page'] == pid)
        page_rows.append({'page': pid, 'set': p['set'], 'color': bool(is_color), 'w': W, 'h': H, 'blocks': n_b,
                          'msB': round(t_b * 1000, 1), 'msA': round(t_a * 1000, 1)})
        print('[%s] %-20s blocks=%2d (b) %.1f ms' % (det, pid, n_b, t_b * 1000), flush=True)
    summary = summarize(blocks_out, page_rows, unmatched_boxed, det, cfg, skipped_free)
    with open(os.path.join(out_dir, 'summary.json'), 'w', encoding='utf-8') as fh:
        json.dump(summary, fh, ensure_ascii=False, indent=1)
    write_html(out_dir, summary)
    return summary


def group_stats(rs):
    bub = [r for r in rs if r['mode'] == 'bubble']
    n = len(bub)
    fill = [r for r in bub if r['status'] == 'fill']
    inp = [r for r in bub if r['status'] == 'inpaint']
    ng = [r for r in bub if r['status'] == 'noglyph']
    tp = sum(r['textPx'] for r in fill)
    rp = sum(r['bResidualPx'] or 0 for r in fill)
    tpa = sum(r['textPx'] for r in bub)
    rpa = sum(r['aResidualPx'] for r in bub)
    return {
        'n': n, 'fill': len(fill), 'fillPct': round(100.0 * len(fill) / n, 1) if n else None,
        'inpaint': len(inp), 'inpaintMiss': sum(1 for r in inp if 'inpaint-miss' in r['problems']),
        'noglyph': len(ng),
        'aArtBlocks': sum(1 for r in bub if r['aArtPx'] >= 10), 'aArtPx': sum(r['aArtPx'] for r in bub),
        'aDamageBlocks': sum(1 for r in bub if r['aDamage']),
        'aOutsideRefPx': sum(r['aOutsideRefInkPx'] for r in bub),
        'aOutsideRefLinePx': sum(r['aOutsideRefLinePx'] for r in bub),
        'aResidBlocks': sum(1 for r in bub if r['aResid']),
        'aResidualPct': round(100.0 * rpa / tpa, 2) if tpa else None,
        'bMovedArtPx': sum(r['bMovedArtPx'] for r in bub),
        'bDamageBlocks': sum(1 for r in bub if 'b-art' in r['problems']),
        'bOutsideRefPx': sum(r['bOutsideRefInkPx'] for r in bub),
        'bOutsideRefLinePx': sum(r['bOutsideRefLinePx'] for r in bub),
        'bResidualBlocks': sum(1 for r in fill if 'residual' in r['problems']), 'bResidualPx': rp, 'bTextPx': tp,
        'bResidualPct': round(100.0 * rp / tp, 2) if tp else None,
        'bubbleTouchOrCross': sum(1 for r in bub if r['bubble'] in ('touch', 'cross')),
        'bubbleCross': sum(1 for r in bub if r['bubble'] == 'cross'),
        'bubbleNone': sum(1 for r in bub if r['bubble'] == 'none'),
        'dark': sum(1 for r in bub if r['dark']),
    }


def summarize(blocks, page_rows, unmatched_boxed, det, cfg, skipped_free):
    groups = {'all': group_stats(blocks)}
    for key, fn in (('set', lambda r: r['set']), ('page', lambda r: 'color' if r['color'] else 'bw'),
                    ('bg', lambda r: 'dark' if r['dark'] else 'light'), ('note', lambda r: r['refNote'])):
        for v in sorted({fn(r) for r in blocks if r['mode'] == 'bubble'}):
            groups['%s=%s' % (key, v)] = group_stats([r for r in blocks if fn(r) == v])
    free = [r for r in blocks if r['mode'] == 'free']
    ms = [p['msB'] for p in page_rows]
    return {
        'det': det, 'label': cfg['label'], 'run': cfg['run'], 'raw': cfg['raw'], 'grow': cfg['grow'],
        'params': {'INK_T': INK_T, 'SOLID_SPREAD': SOLID_SPREAD, 'ERASE_PAD': ERASE_PAD, 'DARK_BG': DARK_BG,
                   'MID_BG': MID_BG, 'BG_GAP': BG_GAP, 'VOTE_GAP': VOTE_GAP, 'WIN_MARGIN': WIN_MARGIN, 'SPAN': SPAN,
                   'OUTLINE_FRAC': OUTLINE_FRAC, 'OUTLINE_DENS': OUTLINE_DENS, 'GLYPH_MAX': GLYPH_MAX,
                   'EDGE_MAX': EDGE_MAX, 'MID_SPREAD': MID_SPREAD, 'DENSE_ART': DENSE_ART, 'HALO_RING': HALO_RING,
                   'EDGE_OUT': EDGE_OUT, 'FREE_RING_INK': FREE_RING_INK, 'HALO_UP': HALO_UP, 'ART_GUARD': ART_GUARD,
                   'grow': cfg['grow']},
        'groups': groups,
        'skippedFreeRefs': skipped_free,
        'free': {'n': len(free), 'solid': sum(1 for r in free if r['status'] == 'fill'),
                 'colorSolidOnly': sum(1 for r in free if r['spread'] is not None and r['spread'] < SOLID_SPREAD),
                 'blocks': [{k: r[k] for k in ('page', 'boxId', 'ref', 'refNote', 'spread', 'ringInkPct',
                                               'bResidualPct', 'bOutsideRefLinePx', 'refText')}
                            for r in free if r['status'] == 'fill']},
        'timing': {'pages': len(page_rows), 'msBMedian': round(float(np.median(ms)), 1) if ms else None,
                   'msBMax': max(ms) if ms else None, 'msBTotal': round(sum(ms), 1)},
        'pages': page_rows,
        'unmatchedBoxedRefs': unmatched_boxed,
        'problems': [r for r in blocks if r['problems']],
        'aDamageTop': sorted([r for r in blocks if r['aDamage']], key=lambda r: -r['aOutsideRefLinePx'])[:12],
        'aResidTop': sorted([r for r in blocks if r['aResid']], key=lambda r: -r['aResidualPct'])[:12],
        'blocks': blocks,
    }


GROUP_COLS = [('n', '塊數'), ('fill', '單色→填色'), ('fillPct', '單色 %'), ('inpaint', '要 inpaint'),
              ('inpaintMiss', 'inpaint 遮罩蓋不到 85% 字'), ('noglyph', '分不出字'),
              ('aArtBlocks', '整框直接填：框內有畫面墨水 ≥10px 的塊'), ('aArtPx', '整框直接填：框內畫面墨水 px'),
              ('aDamageBlocks', '整框直接填：參考塊外線條被蓋的塊'), ('aOutsideRefPx', '整框直接填：參考塊外墨水 px'),
              ('aOutsideRefLinePx', '整框直接填：參考塊外線條 px'), ('aResidBlocks', '整框直接填：殘字塊'), ('aResidualPct', '整框直接填：殘字 %'),
              ('bMovedArtPx', '收緊到墨跡再填：動到畫面 px（斷言 0）'), ('bDamageBlocks', '收緊到墨跡再填：參考塊外線條被改的塊'),
              ('bOutsideRefPx', '收緊到墨跡再填：參考塊外墨水 px'), ('bOutsideRefLinePx', '收緊到墨跡再填：參考塊外線條 px'),
              ('bResidualBlocks', '收緊到墨跡再填：殘字塊'), ('bResidualPct', '收緊到墨跡再填：殘字 %'),
              ('bubbleTouchOrCross', '框碰到／跨出 bubble 框'), ('bubbleNone', '沒有 bubble 框'), ('dark', '字比底亮')]

PROB_NAMES = {'noglyph': '分不出字', 'inpaint': '底不是單色→要 inpaint', 'inpaint-miss': 'inpaint 遮罩蓋不到字',
              'residual': '收緊到墨跡再填：殘字', 'b-art': '收緊到墨跡再填：參考塊外線條被改'}

CSS = ('<style>body{font-family:system-ui,"Microsoft JhengHei",sans-serif;margin:16px;background:#fafafa;color:#222}'
       '.sc{overflow-x:auto;max-width:100%}table{border-collapse:collapse;font-size:13px;margin:6px 0}'
       'td,th{border:1px solid #ccc;padding:3px 6px;white-space:nowrap;text-align:right}th{background:#eee}'
       'td.l{text-align:left;white-space:normal;max-width:360px}'
       '.row{display:flex;gap:8px;margin:8px 0 24px}.row figure{margin:0;flex:1;min-width:0}'
       '.row img{width:100%;height:auto;border:1px solid #bbb}figcaption{font-size:12px;color:#555}'
       '.crop img{max-width:100%;height:auto;border:1px solid #bbb}.p{border-top:2px solid #888;padding-top:6px}'
       '</style>')


def _cell(v):
    return html.escape('' if v is None else str(v))


def write_html(out_dir, s):
    e = html.escape
    h = ['<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8">',
         '<meta name="viewport" content="width=device-width,initial-scale=1"><title>P3-4 框內填色 %s</title>' % e(s['det']),
         CSS, '</head><body>', '<p><a href="../index.html">← 兩個來源對照</a></p>',
         '<h1>P3-4 框內字填色試驗：%s</h1>' % e(s['label']),
         '<p><b>這頁在看什麼：</b>對話框裡的字用「填底色」擦，擦得乾不乾淨。每一列是一頁，由左到右固定三欄：'
         '「原圖（綠框＝找字框）」→「整框直接填」→「收緊到墨跡再填」。要看：①字有沒有擦乾淨；②對話框的框線有沒有缺口；'
         '③旁邊的畫有沒有被塗掉。壓在圖上的字、擬聲詞、招牌等不在這頁處理，還留著是正常的。</p>',
         ('<p><b>【對照用（找字已定案用首選 ogkalu）】</b></p>' if s['det'] == 'ctd' else ''),
         '<p>找墨水時框先外擴 %d px。原圖疊框：綠＝當框內字處理、青＝text_free（框外一圈單色才填）、灰／橘＝沒處理的框、'
         '藍細框＝模型的 bubble 框（只有 ogkalu 有）。「整框直接填」＝整個框長方形填底色；「收緊到墨跡再填」＝只擦字附近的墨跡；'
         '洋紅＝底不是單色、改交給擦字模型補的範圍（本腳本不補）。殘字、參考塊外線條都用「離底色 40 以上的像素」量'
         '（含反鋸齒與淡的灰線），參考塊外擴 2px 收反鋸齒，伸出參考塊外的元件算畫面不計。</p>' % s['grow'],
         '<h2>彙總（框內字）</h2><div class="sc"><table><tr><th>群組</th>']
    h += ['<th>%s</th>' % e(lbl) for _, lbl in GROUP_COLS]
    h.append('</tr>')
    for g, st in s['groups'].items():
        h.append('<tr><td class="l">%s</td>' % e(g) + ''.join('<td>%s</td>' % _cell(st[k]) for k, _ in GROUP_COLS) + '</tr>')
    h.append('</table></div>')
    t = s['timing']
    h.append('<p>收緊到墨跡再填：每頁耗時（CPU 單執行緒，只算分墨水＋填色）：中位數 %s ms、最大 %s ms、%d 頁共 %s ms。</p>'
             % (t['msBMedian'], t['msBMax'], t['pages'], t['msBTotal']))
    if s['det'] == 'ogkalu':
        h.append('<p>text_free 對上 translate 的 %d 塊：框外一圈非墨水像素單色 %d 塊；再加「外圈墨水 &lt; %s%%」'
                 '（字不是壓在效果線、碎片上）可以走填色的 %d 塊。</p>'
                 % (s['free']['n'], s['free']['colorSolidOnly'], FREE_RING_INK, s['free']['solid']))
    else:
        h.append('<p>參考答案標 free（壓在圖上）而沒處理的塊：%d。</p>' % s['skippedFreeRefs'])
    h.append('<p>參考答案標 boxed、卻沒有任何框當框內字處理的塊：%d。</p>' % len(s['unmatchedBoxedRefs']))
    h.append('<h2>有問題的塊（%d）</h2><div class="sc"><table><tr><th>頁</th><th>框</th><th>種類</th><th>問題</th>'
             '<th>字比底亮</th><th>spread</th><th>收緊到墨跡再填：殘字 %%</th><th>inpaint 蓋到 %%</th><th>收緊到墨跡再填：參考塊外線條 px</th>'
             '<th>整框直接填：殘字 %%</th><th>整框直接填：參考塊外線條 px</th><th>原文</th></tr>' % len(s['problems']))
    for r in s['problems']:
        h.append('<tr><td class="l"><a href="#%s">%s</a></td><td>%d</td><td>%s</td><td class="l">%s</td>' % (
            e(r['page']), e(r['page']), r['boxId'], e(r['kind']), e('、'.join(PROB_NAMES[x] for x in r['problems'])))
                 + ''.join('<td>%s</td>' % _cell(v) for v in (
                     'yes' if r['dark'] else '', r['spread'], r['bResidualPct'], r['bInpaintCoverPct'],
                     r['bOutsideRefLinePx'], r.get('aResidualPct'), r.get('aOutsideRefLinePx')))
                 + '<td class="l">%s</td></tr>' % e(r['refText'][:40]))
    h.append('</table></div>')
    h.append('<h2>問題塊放大（由左到右：原圖｜整框直接填｜收緊到墨跡再填）</h2>')
    for r in s['problems']:
        h.append('<div class="crop"><p>%s #%d：%s</p><img loading="lazy" src="crops/%s_%d.png" alt=""></div>' % (
            e(r['page']), r['boxId'], e('、'.join(PROB_NAMES[x] for x in r['problems'])), e(r['page']), r['boxId']))
    h.append('<h2>整框直接填：蓋到參考塊外線條最多的 %d 塊（共 %d 塊）</h2>'
             % (len(s['aDamageTop']), sum(1 for r in s['blocks'] if r['aDamage'])))
    for r in s['aDamageTop']:
        h.append('<div class="crop"><p>%s #%d：整框直接填蓋掉參考塊外線條 %d px（墨水 %d px）</p>'
                 '<img loading="lazy" src="crops/%s_%d.png" alt=""></div>' % (
                     e(r['page']), r['boxId'], r['aOutsideRefLinePx'], r['aOutsideRefInkPx'], e(r['page']), r['boxId']))
    h.append('<h2>整框直接填：殘字最多的 %d 塊（共 %d 塊）</h2>'
             % (len(s['aResidTop']), sum(1 for r in s['blocks'] if r['aResid'])))
    for r in s['aResidTop']:
        h.append('<div class="crop"><p>%s #%d：整框直接填殘字 %s%%</p><img loading="lazy" src="crops/%s_%d.png" alt=""></div>' % (
            e(r['page']), r['boxId'], r['aResidualPct'], e(r['page']), r['boxId']))
    h.append('<h2>每頁</h2>')
    for pr in s['pages']:
        pid = e(pr['page'])
        h.append('<div class="p" id="%s"><b>%s</b>（%s、%s、%d 塊、收緊到墨跡再填 %s ms）<div class="row">' % (
            pid, pid, e(pr['set']), 'color' if pr['color'] else 'bw', pr['blocks'], pr['msB']))
        for suf, cap in (('o.jpg', '原圖（綠框＝找字框）'), ('a.png', '整框直接填'), ('b.png', '收緊到墨跡再填（洋紅＝底不是單色、改交給擦字模型補的範圍）')):
            src = 'pages/%s_%s' % (pid, suf)
            h.append('<figure><a href="%s" target="_blank"><img loading="lazy" src="%s" alt=""></a>'
                     '<figcaption>%s</figcaption></figure>' % (src, src, cap))
        h.append('</div></div>')
    h.append('</body></html>')
    with open(os.path.join(out_dir, 'index.html'), 'w', encoding='utf-8') as fh:
        fh.write('\n'.join(h))


TOP_ROWS = [('n', '框內字塊數'), ('fillPct', '單色→填色 %'), ('inpaint', '要 inpaint'), ('inpaintMiss', 'inpaint 遮罩蓋不到字'),
            ('noglyph', '分不出字'), ('aDamageBlocks', '整框直接填：參考塊外線條被蓋的塊'), ('aResidBlocks', '整框直接填：殘字塊'),
            ('aResidualPct', '整框直接填：殘字 %'), ('bMovedArtPx', '收緊到墨跡再填：動到畫面 px（斷言 0）'),
            ('bDamageBlocks', '收緊到墨跡再填：參考塊外線條被改的塊'), ('bResidualBlocks', '收緊到墨跡再填：殘字塊'), ('bResidualPct', '收緊到墨跡再填：殘字 %'),
            ('dark', '字比底亮')]


def write_top(out_root, sums):
    e = html.escape
    h = ['<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8">',
         '<meta name="viewport" content="width=device-width,initial-scale=1"><title>P3-4 框內填色對照</title>', CSS,
         '</head><body><h1>P3-4 框內字填色：兩個找字來源對照</h1>',
         '<p>這頁在看對話框裡的字用「填底色」擦得乾不乾淨。進去每個來源的頁面，每列是一頁，由左到右固定三欄：'
         '「原圖（綠框＝找字框）」→「整框直接填」→「收緊到墨跡再填」；要看字有沒有擦乾淨、對話框的框線有沒有缺口、旁邊的畫有沒有被塗掉。'
         '壓在圖上的字、擬聲詞、招牌等不在這處理，還留著是正常的。表格的「整框直接填」「收緊到墨跡再填」就是這兩種做法的數字；'
         'ctd 那份是對照用（找字已定案用首選 ogkalu）。</p><ul>']
    for s in sums:
        h.append('<li><a href="%s/index.html">%s</a>（框外擴 %d px 找墨水）</li>' % (e(s['det']), e(s['label']), s['grow']))
    h.append('</ul>')
    for g in ('all', 'set=new', 'set=old10', 'page=color', 'page=bw', 'note=boxed', 'note=unmarked'):
        h.append('<h2>%s</h2><div class="sc"><table><tr><th>項目</th>%s</tr>' % (
            e(g), ''.join('<th>%s</th>' % e(s['det']) for s in sums)))
        for k, lbl in TOP_ROWS:
            h.append('<tr><td class="l">%s</td>%s</tr>' % (e(lbl), ''.join(
                '<td>%s</td>' % _cell(s['groups'].get(g, {}).get(k)) for s in sums)))
        h.append('</table></div>')
    h.append('<div class="sc"><table><tr><th>項目</th>%s</tr>' % ''.join('<th>%s</th>' % e(s['det']) for s in sums))
    h.append('<tr><td class="l">收緊到墨跡再填：每頁中位數 ms</td>%s</tr>' % ''.join('<td>%s</td>' % s['timing']['msBMedian'] for s in sums))
    h.append('<tr><td class="l">有問題的塊</td>%s</tr>' % ''.join('<td>%d</td>' % len(s['problems']) for s in sums))
    h.append('<tr><td class="l">boxed 參考塊沒被處理</td>%s</tr>' % ''.join(
        '<td>%d</td>' % len(s['unmatchedBoxedRefs']) for s in sums))
    h.append('</table></div></body></html>')
    with open(os.path.join(out_root, 'index.html'), 'w', encoding='utf-8') as fh:
        fh.write('\n'.join(h))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--root', default=DEFAULT_ROOT)
    ap.add_argument('--det', default='both', choices=['ogkalu', 'ctd', 'both'])
    ap.add_argument('--out', default=None)
    ap.add_argument('--pages', default=None)
    args = ap.parse_args()
    out_root = args.out or os.path.join(args.root, 'out', 'p34-boxed')
    dets = ['ogkalu', 'ctd'] if args.det == 'both' else [args.det]
    sums = []
    for d in dets:
        sums.append(run(args, d))
    # 入口頁：另一個來源這次沒跑就讀上次的 summary.json
    allsums = []
    for d in ('ogkalu', 'ctd'):
        s = next((x for x in sums if x['det'] == d), None)
        p = os.path.join(out_root, d, 'summary.json')
        if s is None and os.path.isfile(p):
            s = load_json(p)
        if s is not None:
            allsums.append(s)
    write_top(out_root, allsums)
    for s in sums:
        print('==', s['det'])
        for g in ('all', 'set=new', 'set=old10', 'page=color', 'page=bw', 'bg=dark'):
            if g in s['groups']:
                print(g, json.dumps(s['groups'][g], ensure_ascii=False))
        print('free', s['free']['n'], 'solid', s['free']['solid'], 'skippedFreeRefs', s['skippedFreeRefs'])
        print('timing', s['timing'])
        print('problems', len(s['problems']))


if __name__ == '__main__':
    main()
