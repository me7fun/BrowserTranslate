# Yakuru 漫畫本機翻譯：貼譯文（plans/yakuru-manga-local.md 第 4 節「貼字規則」，包 E）。
#
# 職責：worker `render` 的最後一步——把譯文排進原文的位置（plan），再畫到已擦掉原文的圖上（paint）。
#   排字本身（斷字單位、避頭尾、換欄、欄數、放法、畫字）重用 render/manga_render.py 的 FontSet／parse_breaks／
#   layout_one／draw_fit（用 importlib 從檔案路徑載入一份「本機路線私有」的模組，見 _m()）；這裡只管：
#   可排字範圍（兩級）、字級流程（放大填滿／六成下限／框內空白／MIN_FONT）、字色、反差描邊、直排的縱中橫補規則。
#   manga_render.py 一個字都不改，Claude 版（manga_render.draw()）的輸出不受影響。
#
# 介面（interfaces.md「draw.py」）：
#   plan(rgb, blocks, items, lang, probes, report=None) -> (plans, stats)
#     rgb：原圖（還沒擦字；H×W×3 uint8 RGB）；blocks：analyze 回的 block（見 interfaces.md）；items：[{id, dst}]；
#     probes：{id: erase.probe(...)}（至少含要畫的每一塊）。只排版、不動圖。plans 只放排得下的塊（照 items 順序）；
#     排不下的記進 stats（tooLong／unrenderable／unmatched）。report＝list 時每個沒排上的塊追加 {id, status}（開發用）。
#   paint(out_rgb, plans) -> (out, stats, info)
#     在「已擦完字」的圖上寫字（不改傳入的陣列，回新陣列）；info 每塊 {id, status:'drawn', mode:'v'|'h', size, orig,
#     rect:[x1,y1,x2,y2]（字塊，不含描邊）, stroke（反差描邊寬，0＝沒描邊）, level（1｜2）, lines, kind}。
#   stats：plan 與 paint 回同一組鍵（STAT_KEYS），各自只填自己那一步的數；worker 用 merge_stats(st1, st3) 逐鍵相加。
#     plan 填 items、planned、tooLong、unrenderable、unmatched、missed（＝前三者和）、glyphFallback、missingGlyphs；
#     paint 填 drawn、vertical、shrunk（字級 < 原字）、enlarged（字級 > 原字）、free、stroked、level2（用到第二級範圍）。
#   錯誤：找不到任何可用字型 → DrawError('RENDER_UNAVAILABLE', 'font')；manga_render.py 載不起來 →
#     DrawError('RENDER_UNAVAILABLE', 'renderer')。不印任何東西。
#
# 規則（使用者拍板，逐條對應）：
#   1. 字級（size_flow）：原字級 S＝block['font']（原字的字形邊長）÷ 我們字型的字形佔比（同 manga_render.orig_size 的換法），
#      至少 MIN_FONT。先在第一級範圍排：S 排得下、而且字塊面積 < 第一級範圍的 FILL_RATIO → 每次 +1px 往上放大，
#      直到再大就排不下或字塊面積達到原文範圍（block['box']）面積，最多 ENLARGE_MAX×S；S 排不下 → 縮到 FLOOR_RATIO×S
#      （無條件進位、至少 MIN_FONT）；真的有對話框的框時，每個字級第一級排不下就先試第二級（框內空白；字塊搬離原文位置、拆成高低不齊的短欄的不算，見 HOME_MIN、STAGGER_MAX），都不行才縮；
#      還不下 → 改第二級範圍，從 S 往下試到 FLOOR_RATIO×S；還不下 → 第二級繼續縮到 MIN_FONT；
#      還不下＝tooLong（不擦不寫）。比範圍外接框橫向寬（橫書：高）還大的字級一定排不下，直接跳過；字級大時跳著試
#      （步長 字級/STEP_DIV）再逐 px 找回最大的（只省時間，結果同逐 px）。每一關找到的排法若在段（標點切的子句，或譯文裡「|」標的段）中間換欄，照
#      manga_render.fit_text 的做法往下最多 SEG_SHRINK（15%）找只在段的邊界換欄的排法（不低於那一關的下限）。
#      對話框裡的字放大到 KEEP_ENLARGED（1.1）×S 以上時，往下找也不低於 1.1×S（和放大上限一樣無條件捨去到整數 px）；這個下限以內找不到就保留
#      原排法（在段的中間換欄）。例外：找到的排法只有一欄（橫書一行）、而且還比 S 大，就用它（一口氣讀完，不必為了大幾 px 拆成兩欄）。框外字沒有這個下限。
#   2. 直橫排跟原文（block['dir']）；目標語不在 VERT_LANGS（zh-TW／zh-CN／ja）一律橫書，這時不照原字的欄形（ref＝None）。
#   3. 可排字範圍（window 座標的 bool 遮罩，見 _Ranges）：
#      第一級＝原文範圍 block['box'] 四周各放寬 L1_PAD 個字；bubble 再限在「框內底色區」往內 INNER_SHRINK px（框線反鋸齒）
#        ——底不是單色時一樣限，但底色區太碎（蓋不到原文框的 L1_REGION_MIN）就退回原文框本身（不放寬，有對話框的框
#        再交集框往內縮 INNER_SHRINK，也扣掉細框線）；free 扣掉旁邊的畫面（見第二級）。
#      第二級＝bubble：在 block['bubble']（沒有就 box 四周外擴 BUBBLE_PAD_NONE 個字）裡，和原字框重疊、「和底色接近」
#        （probe['bg']；非單色時改用字框外圈中位數色、容差放寬）的像素連通區域（原字筆畫的洞補回，見 _bg_region），
#        往內縮 INNER_SHRINK＋邊距（字級×BUBBLE_MARGIN、至少 3px）；底不是單色時另用框四角的色當「框外」，
#        比較接近框外色的像素不算（放寬的容差會吃到框外的淺色背景），細框線另外找出來扣掉（見 _thin_lines；兩級同一個來源）；
#        free：box 四周外擴 FREE_PAD 個字的長方形，
#        扣掉旁邊的畫面（自己字框外擴 FREE_OWN_PAD 字以外、和底色差 > BG_TOL_SOLID 的非雜點元件，外擴 FREE_ART_GROW px）；
#        畫面太多（> FREE_ART_MAX，網點不均、扣下去很碎）時第二級退回 box 外擴 FREE_FALLBACK_PAD 個字，
#        兩級只扣掉細框線（見 _cut_lines），字停在框線這一側。
#        第二級一定包含第一級。
#      probe['inner']（粗黑框的旁白，框線整圈落在字框裡）：兩級都只留框線以內——框線在字框裡會被當成原字的筆畫補成底色。
#      框相交的對話框，第二級只留靠自己字框這半邊（_Ranges.half），兩塊的譯文都變大也不互疊。
#      兩級都扣掉別塊（blocks 裡其他全部，含 skip 的）的字框 parts 外擴 GUARD 個字（跟著字級算），且夾在圖內。
#      字（含描邊）整塊落在範圍裡；寫字時範圍外的像素一律不寫——寧可 tooLong 也不畫出框。
#   4. 直排的英數（v_cells，換掉私有那份 manga_render 的 v_cells）：manga_render 原本已做到「兩位數字打橫擠一格、
#      三位以上數字與兩個字以上的英文轉 90 度、單一個英數直立」；這裡補「兩個半形英數（含字母）打橫擠一格」，
#      「帶符號的拉丁字母（Café）算同一個英文字」，以及「空白隔開的幾個英文字算一整段：每個字都轉 90 度、字間的空白保留」（原本空白被丟掉、字黏在一起）。
#      全形英數（１２、ＯＫ）照一般字直立。
#      譯文先整理（tidy_text）：中日文裡連續的「...」「。。。」「・・・」換成「…」（逐字直排會變成分開的「。。。」）、
#      直排時「！ ？」這種全形標點之間的空白拿掉（不然「!?」不會擠成一格、多佔一格）。
#   5. 字色＝probe['ink']（黑底白字時就是淺色）；描邊：probe['solid'] 為 False，而且是 kind 'free' 或字色和底太近
#      （low_contrast：原圖字框裡、擦除範圍以外的底）→ 反差色描邊（見 outline_color：字深→白邊、字淺→黑邊、淺底上的彩色字→白邊），
#      白邊寬 max(OUTLINE_MIN, round(字級/OUTLINE_DIV))、黑邊較細（字級/OUTLINE_DARK_DIV），描邊寬算進字塊大小；其餘不描邊。
#      對話框加了描邊就排不下時退回不描邊。
#      probe['missed']（原文擦不掉）的塊不排、不畫，算 unrenderable：原文留著，不把譯文疊上去。
#   6. 橫排多行（place_cols，換掉私有那份 manga_render 的 place_cols）：整塊長方形放不下時，各行仍在同一條中線或同一條左緣上，
#      放不下就縮字；縮到排不下、或錯開能大很多（LOOSE_GAIN）才各行錯開。直排照舊。
#      字型照 manga_render 的字型表（粗體優先；Windows 字型，不隨 repo 散佈）。
#
# 只用 numpy、cv2、PIL；不連網、不寫檔（只讀系統字型）；沒有 torch 也能 import。

import importlib.util
import math
import os
import re

import numpy as np
import cv2
from PIL import Image

L1_PAD = 0.15           # 第一級：原文範圍四周放寬 0.15 個字
BUBBLE_PAD_NONE = 1.0   # bubble 但沒有對話框的框：box 四周外擴 1 個字當上限
FREE_PAD = 0.5          # free 的第二級：box 四周外擴 0.5 個字
GUARD = 0.3             # 和別塊的字框至少隔 0.3 個字（同 manga_render.GUARD）
BUBBLE_MARGIN = 0.3     # 第二級和框的邊距：字級的 0.3 倍、至少 3px（同 manga_render.BUBBLE_MARGIN）
INNER_SHRINK = 2        # 框內底色區最外 2px 不碰（框線反鋸齒；同 manga_render.INNER_SHRINK）
FILL_RATIO = 0.55       # 原字級排完的字塊面積 < 第一級範圍的 55% 才往上放大（plans/yakuru-manga-local.md 第 4 節）
ENLARGE_MAX = 1.2       # 最多放大到原字級的 1.2 倍：1.5 倍時短句偶爾比旁邊的標題還大（plans/yakuru-manga-lettering.md 步驟 1）
KEEP_ENLARGED = 1.1     # 對話框裡放大到 1.1 倍以上的字，為了只在段的邊界換欄往下縮時不低於 1.1 倍：縮回原字大小，大框會顯得很空；縮完只有一欄而且還比原字大的除外（plans/yakuru-manga-lettering.md 步驟 1）
FLOOR_RATIO = 0.6       # 最小字級＝原字六成（使用者拍板）
HOME_MIN = 0.5          # 框內空白的排法要有一半以上疊在原文框上（取字塊、原文框面積小的當分母）才算還在原位（橫書另見 home()）；60 頁 66 塊：搬走的 0、其餘 ≥ 0.71
STAGGER_MAX = 1.0       # 同上：欄數比第一級多、起點又高低差到一個字的不收（框內空白被畫切開，拆成一堆高低不齊的短欄）；同一批欄數變多的：要擋的 2.0、其餘 ≤ 0.7
OUTLINE_DIV = 8         # 反差描邊寬＝字級/8，至少 2px（plans/yakuru-manga-local.md 第 4 節）
OUTLINE_MIN = 2
OUTLINE_DARK_DIV = 12   # 黑描邊比白描邊細：字級/12、至少 1px（黑邊疊在小字上，筆畫的空隙會糊掉）
OUTLINE_PALE_INK = 155  # 字色的灰階 128～155（亮藍、綠）、周圍的底 ≥ OUTLINE_PALE_BG＝淺底上的彩色字，描白邊；更亮的（金、黃）配白邊看不清，照舊黑邊
OUTLINE_PALE_BG = 150
ROW_ALIGN = 0.15        # 橫排各行的中線差 ≤ 0.15 字（至少 2px）算對齊
LOOSE_GAIN = 1.25       # 各行對齊得縮字、錯開排卻能大 1.25 倍以上，就照舊錯開（實際的頁：有差的 6 塊都在 1.18 倍以內，全部維持整齊）
CONTRAST_MIN = 90       # 對話框裡非單色的底：和字色的灰階差 < 90 的底佔 CONTRAST_FRAC 以上＝看不清，要描邊
CONTRAST_FRAC = 0.1
CONTRAST_BLUR = 4       #   底先模糊（σ 4px）再比：網點看的是整體灰度，不是一顆顆黑點
BG_TOL_SOLID = 48       # 「和底色接近」：各通道最大差（單色底；JPEG 雜訊與淡網點在 48 以內，框線反鋸齒的灰在外）
BG_TOL_LOOSE = 80       # 非單色底放寬（漸層、淡網點）
RING = 0.5              # 非單色時量底色的外圈寬（個字）
CORNER = 0.08           # 非單色底：取框四角邊長 8% 的小塊當「框外的色」（多邊形、圓角的框四角落在框外）
HOLE_IN = 0.85          # 底色區的洞有 85% 以上在自己字框（外擴 0.3 字）裡＝原字筆畫或光暈，補回來
SPECK = 0.25          # 底色區裡比 0.25 字見方還小的雜點（網點、JPEG 殘影）當成底色，不在範圍裡挖洞
L1_REGION_MIN = 0.6     # bubble 非單色底：第一級∩底色區蓋得到原文框 60% 以上才用；否則退回原文框本身（本包 Fix3 自訂）
LINE_K = 5              # 非單色底找細框線：比 5px 細的線（同底色區 5×5 多數決的大小；更粗的線多數決抹不掉，不用另外找）
LINE_TONE = 9            # 框外字的退路：線之間補滿 LINE_K 後還有 9px 見方以上的實心處＝密網點、排線，不是線（線最粗 4px）
LINE_TONE_RING = 0.1     # 字框外 2px 那圈有 10% 以上是密網點＝字就壓在網點上，網點不當框線（56 頁：壓在網點上的 0.13～0.89、其餘 ≤ 0.05）
LINE_LEN = 1.0          # 細線在自己字框外的部分長或寬 ≥ 1 個字才算框線（網點、雜點、字露出框的筆畫都比這短）
FREE_OWN_PAD = 0.1      # 框外字找旁邊的畫面時，自己字框外擴 0.1 字（至少 1px）不算（原字的白邊、殘點）
FREE_ART_GROW = 2       # 畫面外擴 2px 不寫（描邊、反鋸齒不貼上線條）
FREE_ART_MAX = 0.25     # 畫面佔 window（扣自己字框）超過 25%＝底色不均、扣下去太碎 → 第二級退回小範圍（本包 Fix3 自訂）
FREE_FALLBACK_PAD = 0.25  # 那時的第二級＝自己字框外擴 0.25 字（第一級 0.15 字；只多一點點）
STEP_DIV = 40           # 字級大時逐級試的步長 max(1, 字級/40)，找到排得下的再往回逐 px 找最大的（結果和逐 px 試相同）
ERODE_EXACT_MAX = 16    # 第二級往內縮的半徑 ≤ 16px 用圓盤核侵蝕；更大用距離轉換（邊上差不到 1px，省時間）
CACHE_KEEP = 4          # 每種範圍遮罩最多留幾個字級的快取（字級很大時每級一張整個 window 的遮罩，不留會吃光記憶體）

STAT_KEYS = ('items', 'planned', 'drawn', 'missed', 'unmatched', 'tooLong', 'unrenderable', 'vertical', 'shrunk',
             'enlarged', 'free', 'stroked', 'level2', 'glyphFallback', 'missingGlyphs')


class DrawError(Exception):
    def __init__(self, code, reason):
        super().__init__(reason)
        self.code = code
        self.reason = reason


# ---------------------------------------------------------------------------
# 載入 manga_render.py（私有的一份；-I 隔離模式下不靠 sys.path）
# ---------------------------------------------------------------------------

_MR_PATH = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'manga_render.py')
_mr = []


def _m():
    """本機路線私有的 manga_render 模組。模組名和 Claude 版不同，換掉它的 v_cells 不影響 Claude 版
    （Claude 版本來就是另一個行程跑 manga_render.py main）。"""
    if not _mr:
        if not os.path.isfile(_MR_PATH):
            raise DrawError('RENDER_UNAVAILABLE', 'renderer')
        spec = importlib.util.spec_from_file_location('yakuru_manga_render_local', _MR_PATH)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        if not getattr(mod, '_IMPORT_OK', False):
            raise DrawError('RENDER_UNAVAILABLE', 'renderer')
        mod._yakuru_v_cells_orig = mod.v_cells
        mod._yakuru_place_cols_orig = mod.place_cols
        mod.place_cols = place_cols  # 橫排各行對齊（規則 6）
        mod.v_cells = v_cells        # layout_one 用模組全域的 v_cells 切格：換成下面補過規則的版本
        _mr.append(mod)
    return _mr[0]


# ---------------------------------------------------------------------------
# 橫排的放法：各行對齊（規則 6）
# ---------------------------------------------------------------------------
_loose = [False]        # True＝照 manga_render 原本的放法，各行可以錯開（對齊排不下、縮太多時的退路，見 _plan_rows）
_aligned = [False]      # 這次排版有沒有哪一級因為要對齊而改了位置或放不下（沒有的話，錯開也不會比較大）


def place_cols(U, Ls, size, pitch, vertical, pref, stroke):
    """manga_render.place_cols 的橫排版本：直排照舊；橫排各行要在同一條中線上，不行就同一條左緣，都放不下回 None
    （外面會縮字再試）。各行各自找位置的話，繞開旁邊的東西時會排成一行比一行偏的樓梯。"""
    m = _m()
    r = m._yakuru_place_cols_orig(U, Ls, size, pitch, vertical, pref, stroke)
    if r is None or vertical or _loose[0] or len(Ls) < 2:
        return r
    mids = [x + L / 2.0 for (x, _), L in zip(r[0], Ls)]
    if max(mids) - min(mids) <= max(2.0, ROW_ALIGN * size):
        return r
    _aligned[0] = True
    Hu, Wu = U.shape
    sw = int(math.ceil(size + 2 * stroke))
    Lp = [int(math.ceil(L + 2 * stroke)) for L in Ls]
    dy = [int(round(k * pitch)) for k in range(len(Ls))]
    rows = Hu - dy[-1] - sw + 1
    if rows < 1 or max(Lp) > Wu:
        return None
    # fits[k][y, x]＝第 k 行（含描邊）左上角放在 (x, y) 時整條在 U 裡
    fits = []
    for L in Lp:
        b = cv2.erode(U.astype(np.uint8), np.ones((sw, L), np.uint8), anchor=(0, 0),
                      borderType=cv2.BORDER_CONSTANT, borderValue=0).astype(bool)
        b[:, Wu - L + 1:] = False
        fits.append(b)
    if pref is None:
        ys, xs = np.nonzero(U)
        px, py = float(xs.mean()), float(ys.mean())
    else:
        px, py = float(pref[0]), float(pref[1])
    for centered in (True, False):
        ok = np.ones((rows, Wu), bool)          # ok[y, c]：第一行在 y、共同的中線（或左緣）在 c
        for b, L, d in zip(fits, Lp, dy):
            part = b[d:d + rows]
            if centered:
                h = L // 2
                q = np.zeros_like(ok)
                q[:, h:] = part[:, :Wu - h]
                part = q
            ok &= part
        ys, cs = np.nonzero(ok)
        if len(ys):
            mid = cs if centered else cs + max(Lp) / 2.0
            i = int(np.argmin((mid - px) ** 2 + (ys + (dy[-1] + sw) / 2.0 - py) ** 2))
            y, c = int(ys[i]), int(cs[i])
            return [((c - L // 2 if centered else c) + stroke, y + d + stroke) for L, d in zip(Lp, dy)], len(ys)
    return None


# ---------------------------------------------------------------------------
# 直排的格：補「兩個半形英數打橫」「英文整段轉向、保留字間空白」（規則 4）
# ---------------------------------------------------------------------------

LATIN = r'[0-9A-Za-zÀ-ÖØ-öø-ɏḀ-ỿ]'          # 不含全形英數（照一般字直立）
LATIN_WORD = re.compile(LATIN + r'+(?:[.\'&-]' + LATIN + '+)*')


def _latin_word(c):
    s = c['src']
    return c['k'] in ('ch', 'tcy', 'rot') and bool(LATIN_WORD.fullmatch(s))


def _join_latin(cells, t):
    """帶符號的拉丁字母（Café、Noël）：manga_render 只認 ASCII，會在 é 前後切開、分到兩欄；整個字併成一格轉 90 度。"""
    for w in LATIN_WORD.finditer(t):
        if len(w.group()) < 2 or w.group().isascii():
            continue
        at = [k for k, c in enumerate(cells) if w.start() <= c['i'] < w.end()]
        cells[at[0]:at[-1] + 1] = [{'k': 'rot', 't': w.group(), 'src': w.group(), 'cls': None, 'glue': False, 'i': w.start()}]
    return cells


def v_cells(text, fs):
    """manga_render.v_cells 的結果再補三條：
    ・帶符號的拉丁字母和英文字母算同一個字（_join_latin）；
    ・單獨一個英數字串（前後不是空白隔開的另一個英數字串）剛好 2 個半形英數 → 'tcy'（打橫擠一格；原本只有兩位數字）；
    ・空白隔開的幾個英數字串＝一整段英文：每個都轉 90 度（'rot'，連單一個字母），字後面的空白併進那一格（字間距保留）。
    其餘（標點直式字形、「!?」兩個一組、波浪號轉向、三個字以上的英數轉向）照原本。"""
    m = _m()
    t = m.clean_text(text)
    cells = _join_latin(m._yakuru_v_cells_orig(text, fs), t)
    groups, cur = [], []
    for c in cells:
        if _latin_word(c):
            if cur:
                p = cur[-1]
                e = p['i'] + len(p['src'])
                if e < len(t) and t[e] == ' ' and c['i'] == e + 1:
                    cur.append(c)
                    continue
                groups.append(cur)
            cur = [c]
        else:
            if cur:
                groups.append(cur)
                cur = []
    if cur:
        groups.append(cur)
    for g in groups:
        if len(g) == 1:
            c = g[0]
            if len(c['src']) == 2 and c['src'].isascii() and c['src'].isalnum():
                c['k'] = 'tcy'
                c['t'] = c['src']
            continue
        for k, c in enumerate(g):
            word = c['src'] + (' ' if k < len(g) - 1 else '')
            c['k'] = 'rot'
            c['t'] = word
            c['src'] = word
    return cells


DOTS = re.compile(r'[.．](?:\s?[.．])+|[。｡](?:\s?[。｡])+|[・･·](?:\s?[・･·])+|⋯+|‥{2,}')
PUNCT_GAP = re.compile(r'(?<=[！？!?…，。、～])\s+(?=[！？!?…，。、～」』）】》〉])')


def tidy_text(text, lang, vertical=True):
    """譯文排版前的整理（只對中日文；規則 4）。連續的點 → 「…」，每 3 點一個（「......」＝「……」；最多兩個）。
    翻譯回來的「...」是半形句點，直排會逐字換成直式的「︒」；數字裡的單一個點（3.5）、單一個句號不動。
    直排（vertical）另把標點之間的空白拿掉；橫排留著：「！ ！ ！」沒有空白就不能拆行，窄長的框會被迫縮得很小。"""
    if lang not in _m().VERT_LANGS:
        return text

    def dots(mt):
        s = mt.group(0)
        n = len(re.sub(r'\s', '', s))
        n = n if s[0] == '⋯' else int(round(n * (2 if s[0] == '‥' else 1) / 3.0))
        return '…' * max(1, min(2, n))
    text = DOTS.sub(dots, text)
    return PUNCT_GAP.sub('', text) if vertical else text


# ---------------------------------------------------------------------------
# 可排字範圍（規則 3）
# ---------------------------------------------------------------------------

def _disk(r):
    r = max(0, int(r))
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))


def _clip(b, W, H):
    x1, y1, x2, y2 = (int(round(v)) for v in b)
    return [max(0, min(W, x1)), max(0, min(H, y1)), max(0, min(W, x2)), max(0, min(H, y2))]


def _expand(b, p):
    return [b[0] - p, b[1] - p, b[2] + p, b[3] + p]


def _rect_mask(shape, win, rects, pad=0):
    h, w = shape
    m = np.zeros(shape, bool)
    for r in rects:
        x1, y1 = max(0, int(r[0]) - pad - win[0]), max(0, int(r[1]) - pad - win[1])
        x2, y2 = min(w, int(r[2]) + pad - win[0]), min(h, int(r[3]) + pad - win[1])
        if x1 < x2 and y1 < y2:
            m[y1:y2, x1:x2] = True
    return m


def _lum(c):
    return 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]


class _Ranges:
    """一塊的兩級可排字範圍。座標＝window（原圖座標的長方形，含第二級上限）；U(level, size) 回 bool 遮罩。"""

    def __init__(self, rgb, blk, probe, other_parts, joined=()):
        H, W = rgb.shape[:2]
        f = max(1.0, float(blk['font']))
        self.f = f
        box = [int(v) for v in blk['box']]
        self.box = box
        self.kind = blk.get('kind')
        r1 = _clip(_expand(box, int(round(L1_PAD * f))), W, H)
        if self.kind == 'bubble':
            bb = blk.get('bubble')
            lim = _clip(bb, W, H) if bb else _clip(_expand(box, int(round(BUBBLE_PAD_NONE * f))), W, H)
            win = [min(lim[0], r1[0]), min(lim[1], r1[1]), max(lim[2], r1[2]), max(lim[3], r1[3])]
        else:
            win = _clip(_expand(box, int(round(FREE_PAD * f))), W, H)
        self.win = win
        shape = (win[3] - win[1], win[2] - win[0])
        self.shape = shape
        rect1 = _rect_mask(shape, win, [r1])
        parts = [[int(v) for v in p] for p in (blk.get('parts') or [box])]
        self.parts = parts
        own = _rect_mask(shape, win, parts)
        if self.kind == 'bubble':
            self.lim = lim
            self.lines = None
            region = self._bg_region(rgb, probe, own)
            self.region = region
            inner = cv2.erode(region.astype(np.uint8), _disk(INNER_SHRINK), borderType=cv2.BORDER_CONSTANT,
                              borderValue=0).astype(bool)
            # 第一級一律限在框內（譯文不可畫出框）：
            #   單色底＝原文範圍放寬的長方形 ∩ 框內底色區（原字框蓋到框外的畫時不寫在畫上）；
            #   非單色底（網點、漸層、水彩）同樣先交集底色區；底色區太碎（交集後蓋不到原文框的 L1_REGION_MIN）時
            #   ——水彩、字有白色光暈，顏色分不出字的光暈和框外背景，裁了原文範圍只剩一半（cw-harebare-p00）——
            #   退回原文框本身（不加 0.15 字放寬：原文框是收緊到墨跡的，字本來就在框內）。
            #   退回時有對話框的框就再交集「框往內縮 INNER_SHRINK」。（複核：網點底、字貼框線時，放寬的長方形把短譯文
            #   放大畫到框線上。）
            solid = bool(probe.get('solid')) and probe.get('bg') is not None
            cand = rect1 & inner
            if not solid:
                boxm = _rect_mask(shape, win, [box])
                if int((cand & boxm).sum()) < L1_REGION_MIN * max(1, int(boxm.sum())):
                    cand = boxm
                    if bb:
                        cand = cand & _rect_mask(shape, win, [_expand(lim, -INNER_SHRINK)])
                    cand = self._cut_lines(cand)
            self.L1 = cand
        else:
            self.region = None
            # 框外字：自己字框（外擴 FREE_OWN_PAD）以外、和外圈底色差很多的像素＝畫面（人物輪廓、背景線），
            #   外擴 FREE_ART_GROW 後兩級都扣掉（複核：輪廓線在字框旁 4–8px，長譯文與描邊蓋掉線條）。
            #   比 SPECK 字見方小的元件（網點、雜點）不算。畫面佔 window（扣自己字框）超過 FREE_ART_MAX＝底色不均、
            #   扣下去範圍很碎：第二級退回自己的字框外擴 FREE_FALLBACK_PAD 個字（寧可字小或 tooLong），第一級照舊；
            #   兩級仍扣掉細框線、只留字框那一側——字在窄框裡（頁邊的廣告欄）時，外擴的那一圈會跨過框線（cw-kingyo-p09）。
            art = self._free_art(rgb, probe, parts)
            if art is None:
                self.lines = self._drop_tone(
                    self._thin_lines(rgb[win[1]:win[3], win[0]:win[2]], own, bool(probe.get('light'))), own)
                rect2 = _rect_mask(shape, win, [_expand(box, max(2, int(round(FREE_FALLBACK_PAD * f))))])
                self.L2free = self._cut_lines(rect2, own)
                if self.L2free is not rect2:
                    self.L2free = self.L2free & self._line_sides()
                self.L1 = rect1 & self.L2free
            else:
                self.L1 = rect1 & ~art
                self.L2free = ~art
        if probe.get('inner'):
            a1, b1, a2, b2 = probe['inner']['win']
            x1, y1, x2, y2 = max(win[0], a1), max(win[1], b1), min(win[2], a2), min(win[3], b2)
            m = np.zeros(shape, bool)
            if x1 < x2 and y1 < y2:
                m[y1 - win[1]:y2 - win[1], x1 - win[0]:x2 - win[0]] = probe['inner']['mask'][y1 - b1:y2 - b1, x1 - a1:x2 - a1]
            self.L1 = self.L1 & m
            if self.kind == 'bubble':
                self.region = self.region & m
            else:
                self.L2free = self.L2free & m
        # 別塊的字框：只留碰得到 window 的
        self.others = [p for p in other_parts if p[2] > win[0] - f and p[0] < win[2] + f
                       and p[3] > win[1] - f and p[1] < win[3] + f]
        self.joined = joined        # 相連的對話框（框相交）裡別塊的字框，見 half
        self._guard = {}
        self._dt = None
        self._half = None
        self._l2 = {}
        self._u = {}

    def _bg_region(self, rgb, probe, own):
        """bubble 的框內底色區：window 裡和底色接近的像素、和自己字框重疊的 4 連通區域，再補回被它包住、
        整個落在自己字框（外擴 GUARD 字）裡的洞（原字的筆畫）。字框本身不整塊算進來——字框常蓋到框外的畫
        （頭髮、樹），整塊算進來會把字寫在黑色的畫上（cw-kaito-p08 的「全部アイツのせいだ！」）。
        非單色底（彩色半透明、漸層的旁白框）：底色＝字框外圈中位數、容差放寬；另取框（lim）四角的中位數當「框外的色」，
        兩者差得夠多時，比較接近框外色的像素不算底色——光靠放寬的容差，框外的淺色背景也會被算進來
        （cw-harebare-p00 的六角形框）。"""
        x1, y1, x2, y2 = self.win
        sub = rgb[y1:y2, x1:x2].astype(np.int16)
        solid = bool(probe.get('solid')) and probe.get('bg') is not None
        if solid:
            bg = np.array(probe['bg'], np.int16)
            tol = BG_TOL_SOLID
        else:
            bg = self._ring_median(rgb, own)
            tol = BG_TOL_LOOSE
        if bg is None:
            return np.zeros(self.shape, bool)
        dist = np.abs(sub - bg[None, None, :]).max(axis=2)
        like = dist <= tol
        if not solid:
            oc = self._corner_median(rgb)
            if oc is not None and int(np.abs(oc - bg).max()) > BG_TOL_SOLID:
                like &= dist < np.abs(sub - oc[None, None, :]).max(axis=2)
            # 漸層、水彩的底逐像素判會變成椒鹽狀（cw-harebare-p00：原文範圍只剩四成多、字排不進第一級）：
            #   5×5 多數決抹平（只對非單色底做；單色底的細框線 2px 會被抹掉、框會漏）
            like = cv2.medianBlur(like.astype(np.uint8) * 255, 5) > 127
            # 多數決會把 1～2px 的框線一起抹成底色、範圍跨過框線：細線在抹平前的原圖上另外找，抹平後再扣掉
            self.lines = self._thin_lines(rgb[y1:y2, x1:x2], own, bool(probe.get('light')))
        if solid and probe.get('joined'):
            # 字的筆畫連著框線（erase.joined_strokes）：筆畫和框線是同一片，補洞補不到；擦字會把它填成底色，這裡先當成底色
            like |= self._erased(probe) & own
        # 底色區裡的小雜點（網點、殘影）不挖洞：比 SPECK 字見方小的非底色元件當成底色
        nb = (~like & ~own).astype(np.uint8)
        n, lab, st, _ = cv2.connectedComponentsWithStats(nb, connectivity=8)
        lim = max(2, int(round(SPECK * self.f)))
        small = np.zeros(n, bool)
        for i in range(1, n):
            small[i] = st[i][2] <= lim and st[i][3] <= lim
        like |= small[lab]
        if self.lines is not None:
            # 分區時線先加粗 1px：壓縮、縮圖後的細線常有 1～2px 的斷口，不加粗會從斷口漏到框外；分完再長回來（見最後）
            free = like & ~self.lines
            like = like & ~cv2.dilate(self.lines.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool)
        n, lab = cv2.connectedComponents(like.astype(np.uint8), connectivity=4)
        ov = np.bincount(lab[own], minlength=n)
        ov[0] = 0
        if ov.max() == 0:
            return np.zeros(self.shape, bool)
        region = (ov >= max(1, 0.1 * ov.max()))[lab]
        if self.lines is not None:
            region |= cv2.dilate(region.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool) & free
        # 洞：region 以外、至少 HOLE_IN 落在自己字框外擴 GUARD 字裡的連通元件（原字筆畫、標音、字的白邊光暈），
        #   補回在字框外擴範圍裡的那部分。框外的畫（頭髮、樹）大半在字框外，不補
        g = max(2, int(round(GUARD * self.f)))
        ownx = cv2.dilate(own.astype(np.uint8), np.ones((2 * g + 1, 2 * g + 1), np.uint8)).astype(bool)
        n2, lab2, st2, _ = cv2.connectedComponentsWithStats((~region).astype(np.uint8), connectivity=4)
        inside = np.bincount(lab2[ownx], minlength=n2)
        fill = inside >= HOLE_IN * st2[:, 4]
        fill[0] = False
        # 碰到 window 邊的不是洞，是框線與框外：字框幾乎和對話框一樣大時，框外的四角也大半落在字框裡，補了字就壓到框線
        #   （筆畫連著框線的字會一起算進來：擦字遮罩裡的部分照補，框線不在遮罩裡）
        edge = np.zeros(n2, bool)
        for e in (lab2[0], lab2[-1], lab2[:, 0], lab2[:, -1]):
            edge[e] = True
        fill = (fill & ~edge)[lab2] | ((fill & edge)[lab2] & self._erased(probe))
        fill &= ownx
        if self.lines is not None:
            fill &= ~self.lines
        return region | fill

    def _erased(self, probe):
        """擦字遮罩（window 座標 bool）。"""
        x1, y1, x2, y2 = self.win
        ex1, ey1, ex2, ey2 = probe['win']
        out = np.zeros(self.shape, bool)
        a1, b1, a2, b2 = max(x1, ex1), max(y1, ey1), min(x2, ex2), min(y2, ey2)
        m = np.asarray(probe['mask'], bool)
        if a1 < a2 and b1 < b2 and m.shape == (ey2 - ey1, ex2 - ex1):
            out[b1 - y1:b2 - y1, a1 - x1:a2 - x1] = m[b1 - ey1:b2 - ey1, a1 - ex1:a2 - ex1]
        return out

    def _thin_lines(self, sub, own, light):
        """細框線（非單色底的對話框、框外字放棄避開畫面時用；window 座標 bool；線旁的反鋸齒由後面的往內縮 INNER_SHRINK 避開）。
        細線＝比四周 LINE_K 見方的底深很多的像素（各通道最大差 > BG_TOL_LOOSE，同底色區的容差：網點之間的淡暈不會連起來）；
        看的是和旁邊的差，不靠外圈底色——漸層底、外圈量到框外色的窄框都找得到。淺色字（light：黑底白字）時反過來找淺線；
        不兩種都找：網點之間的白縫也比 LINE_K 細，會整片當成線。連成一片（8 連通）、在自己字框外的部分長或寬 ≥ LINE_LEN 個字
        才算框線，其餘是網點、雜點、字的筆畫。
        大半在自己字框裡的那片＝字的筆畫碰到框線：只扣字框外的部分。"""
        hat = cv2.morphologyEx(np.ascontiguousarray(sub), cv2.MORPH_TOPHAT if light else cv2.MORPH_BLACKHAT,
                               np.ones((LINE_K, LINE_K), np.uint8))
        n, lab, st, _ = cv2.connectedComponentsWithStats((hat.max(axis=2) > BG_TOL_LOOSE).astype(np.uint8), connectivity=8)
        lab_out = np.where(own, 0, lab)
        ys, xs = np.nonzero(lab_out)
        k = lab_out[ys, xs]
        long = np.zeros(n, bool)
        for v in (ys, xs):
            lo, hi = np.full(n, v.max(initial=0) + 1), np.full(n, -1)
            np.minimum.at(lo, k, v)
            np.maximum.at(hi, k, v)
            long |= hi - lo + 1 >= LINE_LEN * self.f
        long[0] = False
        mostly_out = 2 * np.bincount(k, minlength=n) > st[:, 4]
        return long[lab_out] | (long & mostly_out)[lab]

    def _cut_lines(self, cand, ref=None):
        """退回原文框（bubble 第一級、框外字放棄避開時的兩級）時扣掉細框線（往外 INNER_SHRINK 也不碰），
        只留蓋到 ref（預設＝cand）最多的一塊——字框的角可能在框線另一邊。
        扣完蓋不到 ref 的 L1_REGION_MIN＝整片都是線（密網點、排線），分不出哪條是框線：不扣。"""
        if self.lines is None or not (cand & self.lines).any():
            return cand
        cut = cand & ~cv2.dilate(self.lines.astype(np.uint8), _disk(INNER_SHRINK)).astype(bool)
        n, lab = cv2.connectedComponents(cut.astype(np.uint8), connectivity=4)
        if n < 2:
            return cand
        ref = cand if ref is None else ref
        area = np.bincount(lab[ref], minlength=n)
        k = 1 + int(np.argmax(area[1:]))
        return lab == k if int(area[k]) >= L1_REGION_MIN * int(ref.sum()) else cand

    def _drop_tone(self, lines, own):
        """框外字常直接壓在密網點上：網點斜著連成一片，會被當成線、把範圍扣到只剩字框（cw-heian-p09）。
        字框緊鄰的一圈就是網點（LINE_TONE_RING）→ 網點的部分（連同剩下的碎段）不算線；網點只在框線外側時照舊全部擋。"""
        pad = LINE_TONE
        m = cv2.copyMakeBorder(lines.astype(np.uint8), pad, pad, pad, pad, cv2.BORDER_REPLICATE)
        m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((LINE_K, LINE_K), np.uint8))
        m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((LINE_TONE, LINE_TONE), np.uint8))
        tone = m[pad:-pad, pad:-pad].astype(bool)
        ring = cv2.dilate(own.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool) & ~own
        if int((tone & ring).sum()) < LINE_TONE_RING * max(1, int(ring.sum())):
            return lines
        rest = lines & ~cv2.dilate(tone.astype(np.uint8), np.ones((LINE_K, LINE_K), np.uint8)).astype(bool)
        n, lab, st, _ = cv2.connectedComponentsWithStats(rest.astype(np.uint8), connectivity=8)
        long = np.maximum(st[:, 2], st[:, 3]) >= LINE_LEN * self.f
        long[0] = False
        return long[lab]

    def _line_sides(self):
        """框外字的字框四邊外，有直的細線（同一行或同一列的線像素 ≥ LINE_LEN 個字）的那一邊，整邊擋在最靠近字框的那條線內。
        框線常被框外的黑塊蓋住幾段（那幾段比 LINE_K 粗、找不到），只扣線本身會從斷口漏到框外。"""
        ox, oy = self.win[0], self.win[1]
        n = LINE_LEN * self.f
        m = np.ones(self.shape, bool)
        for view, cnt, a, b in ((m.T, self.lines.sum(axis=0), self.box[0] - ox, self.box[2] - ox),
                                (m, self.lines.sum(axis=1), self.box[1] - oy, self.box[3] - oy)):
            at = np.flatnonzero(cnt >= n)
            lo, hi = at[at < a], at[at >= b]
            if len(lo):
                view[:lo[-1] + INNER_SHRINK + 1] = False
            if len(hi):
                view[hi[0] - INNER_SHRINK:] = False
        return m

    def _free_art(self, rgb, probe, parts):
        """框外字旁邊的畫面（window 座標 bool，已外擴 FREE_ART_GROW）；底色不均、扣下去太碎時回 None。
        底色＝probe['bg']（單色底）或字框外圈中位數；「差很多」＝各通道最大差 > BG_TOL_SOLID。"""
        x1, y1, x2, y2 = self.win
        own = _rect_mask(self.shape, self.win, parts, max(1, int(round(FREE_OWN_PAD * self.f))))
        if probe.get('solid') and probe.get('bg') is not None:
            bg = np.array(probe['bg'], np.int16)
        else:
            bg = self._ring_median(rgb, _rect_mask(self.shape, self.win, parts))
            if bg is None:
                return None
        dist = np.abs(rgb[y1:y2, x1:x2].astype(np.int16) - bg[None, None, :]).max(axis=2)
        art = (dist > BG_TOL_SOLID) & ~own
        n, lab, st, _ = cv2.connectedComponentsWithStats(art.astype(np.uint8), connectivity=8)
        lim = max(2, int(round(SPECK * self.f)))
        big = np.zeros(n, bool)
        big[1:] = (st[1:, 2] > lim) | (st[1:, 3] > lim)
        art = big[lab]
        if int(art.sum()) > FREE_ART_MAX * max(1, int((~own).sum())):
            return None
        return cv2.dilate(art.astype(np.uint8), _disk(FREE_ART_GROW)).astype(bool)

    def _corner_median(self, rgb):
        """框（lim）四角各一小塊（邊長＝短邊的 CORNER 倍、至少 3px）的中位數色；框太小回 None。"""
        X1, Y1, X2, Y2 = self.lim
        w, h = X2 - X1, Y2 - Y1
        c = max(3, int(round(CORNER * min(w, h))))
        if w < 3 * c or h < 3 * c:
            return None
        px = np.concatenate([rgb[y:y + c, x:x + c].reshape(-1, 3)
                             for x in (X1, X2 - c) for y in (Y1, Y2 - c)], axis=0)
        return np.round(np.median(px, axis=0)).astype(np.int16)

    def _ring_median(self, rgb, own):
        x1, y1, x2, y2 = self.win
        e = max(3, int(round(RING * self.f)))
        ring = _rect_mask(self.shape, self.win, [_expand(self.box, e)]) & ~_rect_mask(self.shape, self.win, [self.box])
        px = rgb[y1:y2, x1:x2][ring & ~own]
        if len(px) < 10:
            return None
        return np.round(np.median(px, axis=0)).astype(np.int16)

    @staticmethod
    def _put(cache, key, val):
        if len(cache) >= CACHE_KEEP:
            cache.clear()
        cache[key] = val
        return val

    def guard(self, g):
        m = self._guard.get(g)
        if m is None:
            m = self._put(self._guard, g, _rect_mask(self.shape, self.win, self.others, g))
        return m

    def half(self):
        """每個像素「離相連對話框的字框」減「離自己字框」的距離（px）；> 0＝靠自己這邊。guard 只擋別塊的原字框，擋不到別塊用框內空白
        變大後的譯文：相連的對話框兩塊都往中間長會疊在一起，所以第二級各留在自己這半邊。"""
        if self._half is None:
            ys, xs = np.ogrid[:self.shape[0], :self.shape[1]]

            def dist(rects):
                d = np.full(self.shape, np.inf, np.float32)
                for x1, y1, x2, y2 in rects:
                    dx = np.maximum(np.maximum(x1 - self.win[0] - xs, xs - (x2 - self.win[0] - 1)), 0)
                    dy = np.maximum(np.maximum(y1 - self.win[1] - ys, ys - (y2 - self.win[1] - 1)), 0)
                    d = np.minimum(d, np.hypot(dx, dy))
                return d
            self._half = dist(self.joined) - dist(self.parts)
        return self._half

    def cap(self, level, vertical):
        """這一級排得下的字級上限（不含）以上一定排不下：字塊至少一欄寬（橫書一行高）＝字級，
        所以字級 ≤ 範圍（不扣別塊、不往內縮之前）外接框的橫向寬（直書）或高（橫書）。"""
        if level == 1:
            base = self.L1
        elif self.kind == 'bubble':
            base = self.region | self.L1
        else:
            base = self.L2free
        bb = _bbox(base)
        if bb is None:
            return 0
        return (bb[2] - bb[0]) if vertical else (bb[3] - bb[1])

    def U(self, level, size):
        g = max(2, int(round(GUARD * size)))
        if level == 1 or self.kind != 'bubble':
            key = (level, g, 0)
        else:
            mg = max(3, int(round(BUBBLE_MARGIN * size)))
            key = (level, g, mg)
        u = self._u.get(key)
        if u is None:
            if level == 1:
                base = self.L1
            elif self.kind == 'bubble':
                mg = key[2]
                b2 = self._l2.get(mg)
                if b2 is None:
                    r = INNER_SHRINK + mg
                    if r <= ERODE_EXACT_MAX:
                        er = cv2.erode(self.region.astype(np.uint8), _disk(r), borderType=cv2.BORDER_CONSTANT,
                                       borderValue=0).astype(bool)
                    else:
                        # 字級很大時圓盤核很大、每級一次侵蝕要零點幾秒：改用一次算好的距離（離底色區外 > r）
                        if self._dt is None:
                            pad = np.pad(self.region.astype(np.uint8), 1)
                            self._dt = cv2.distanceTransform(pad, cv2.DIST_L2, cv2.DIST_MASK_PRECISE)[1:-1, 1:-1]
                        er = self._dt > r
                    b2 = self._put(self._l2, mg, er | self.L1)
                base = b2
            else:
                base = self.L2free
            if level == 2 and self.joined:
                base = base & ((self.half() > g) | self.L1)      # 兩塊各退一半，中間至少隔 g
            u = self._put(self._u, key, base & ~self.guard(g))
        return u


# ---------------------------------------------------------------------------
# 字級流程（規則 1）
# ---------------------------------------------------------------------------

def _largest(try_at, level, hi, lo):
    """hi 往下到 lo 第一個排得下的字級與排法（同逐 px 往下試）；沒有回 None。
    字級大時步長 max(1, s//STEP_DIV)：跳著試，排得下了再從上一個排不下的字級往下逐 px 找最大的那個
    （排得下的字級是連續往下的，結果和逐 px 試相同；只少試很多次）。"""
    s, failed = hi, None
    while s >= lo:
        f = try_at(level, s)
        if f is not None:
            if failed is not None:
                for s2 in range(failed - 1, s, -1):
                    g = try_at(level, s2)
                    if g is not None:
                        return s2, g
            return s, f
        failed = s
        s -= max(1, s // STEP_DIV)
    return None


def size_flow(S, try_at, refine, l1_area, box_area, min_font, cap=None, room=False, home=None, bubble=False):
    """使用者拍板的字級順序。try_at(level, s) → 排法或 None；refine(level, fit, floor) → 段的邊界修正後的排法。
    cap(level) → 那一級的字級上限（比它大一定排不下；None＝不限）：只拿來跳過一定排不下的字級，不改結果。
    回 (排法, level) 或 None（tooLong）。
      ① 第一級從 S 往下試到 lo（＝ceil(FLOOR_RATIO×S)，至少 min_font）：
         S 就排得下、字塊面積 < FILL_RATIO×第一級範圍 → 每次 +1px 放大，到再大就排不下、或字塊面積 ≥ 原文範圍面積、
         或 ENLARGE_MAX×S 為止（取最後一個排得下的）；
         bubble（對話框裡的字；和 room 不同，沒有對話框的框也算）：放大到 KEEP_ENLARGED×S 以上的，修正段的邊界後低於這個倍率就不修正，
         除非修正後只有一欄（橫書一行）而且比 S 大；框外字、放不大的一律用修正後的；
         room（真的有對話框的框，框內空白可以用）：第一級的結果比 S 小 → 第二級從 S 往下試，修正段的邊界後還是比較大就用第二級
         （等於每個字級先試第一級、再試第二級，取第一個排得下的；兩級各自掃完，範圍遮罩的快取才不會互相清掉）；
         home(第二級的排法, 第一級的結果)：字塊還在原文的位置、而且沒有拆成高低不齊的短欄，不是就當作那個字級排不下（只管這一步；②③ 第一級已經排不下，照舊）；
      ② 第一級到 lo 都排不下 → 第二級從 S 往下試到 lo；
      ③ 還不下 → 第二級從 lo−1 往下試到 min_font；
      ④ 還不下 → None。"""
    lo = max(min_font, int(math.ceil(FLOOR_RATIO * S - 1e-9)))
    c1 = S if cap is None else min(S, cap(1))
    c2 = S if cap is None else min(S, cap(2))
    r = _largest(try_at, 1, c1, lo)
    if r is not None:
        s, f = r
        if s == S and f['w'] * f['h'] < FILL_RATIO * l1_area:
            top = int(math.floor(ENLARGE_MAX * S + 1e-9))
            if cap is not None:
                top = min(top, cap(1))
            for s2 in range(S + 1, top + 1):
                g = try_at(1, s2)
                if g is None:
                    break
                f = g
                if g['w'] * g['h'] >= box_area:
                    break
        g = refine(1, f, lo)        # 從大往小找第一個：結果低於下限＝下限以內沒有
        keep = bubble and f['size'] >= KEEP_ENLARGED * S - 1e-9 and g['size'] < int(math.floor(KEEP_ENLARGED * S + 1e-9))
        if not keep or (g['n'] == 1 and g['size'] > S):
            f = g
        if room and f['size'] < S:
            def try_home(level, s):
                g = try_at(level, s)        # 看修正過段的邊界的排法：真正畫上去的是那個
                return g if g is None or home is None or home(refine(level, g, lo), f) else None
            r = _largest(try_home, 2, c2, f['size'] + 1)
            if r is not None:
                g = refine(2, r[1], lo)
                if g['size'] > f['size']:
                    return g, 2
        return f, 1
    r = _largest(try_at, 2, c2, lo)
    if r is not None:
        return refine(2, r[1], lo), 2
    r = _largest(try_at, 2, min(lo - 1, c2), min_font)
    if r is not None:
        return refine(2, r[1], min_font), 2
    return None


def orig_font(blk, fs, vertical_src):
    """原字級（換成我們字型的字級）：block['font'] 是原字的字形邊長（直排量欄寬、橫排量行高），
    除以我們字型的字形寬（直排）或字形高（橫排）佔字級的比例（同 manga_render.orig_size 的換法）。"""
    m = _m()
    em = fs.ink_em() if vertical_src else fs.ink_em_h()
    return max(m.MIN_FONT, int(round(float(blk['font']) / max(0.3, em))))


def low_contrast(rgb, box, probe):
    """非單色底上，字色和底是不是太近。底＝字框裡、擦除範圍外的像素（擦掉的地方會補成周圍的樣子），
    先模糊（只用底的像素平均，字不混進去）再取灰階。底的像素太少（< 20）＝不知道，回 True。"""
    x1, y1, x2, y2 = box
    ex1, ey1, ex2, ey2 = probe['win']
    keep = np.ones((y2 - y1, x2 - x1), np.float32)
    a1, b1, a2, b2 = max(x1, ex1), max(y1, ey1), min(x2, ex2), min(y2, ey2)
    m = np.asarray(probe['mask'], bool)
    if a1 < a2 and b1 < b2 and m.shape == (ey2 - ey1, ex2 - ex1):
        keep[b1 - y1:b2 - y1, a1 - x1:a2 - x1][m[b1 - ey1:b2 - ey1, a1 - ex1:a2 - ex1]] = 0
    if keep.sum() < 20:
        return True
    g = cv2.cvtColor(np.ascontiguousarray(rgb[y1:y2, x1:x2]), cv2.COLOR_RGB2GRAY).astype(np.float32)
    w = cv2.GaussianBlur(keep, (0, 0), CONTRAST_BLUR)
    v = cv2.GaussianBlur(g * keep, (0, 0), CONTRAST_BLUR) / np.maximum(w, 1e-3)
    near = np.abs(v - _lum(probe.get('ink') or (0, 0, 0))) < CONTRAST_MIN
    return float((near & (keep > 0)).sum()) >= CONTRAST_FRAC * float(keep.sum())


def outline_color(rgb, box, probe):
    """反差描邊的顏色：深字白邊、淺字黑邊；不太亮的彩色字看周圍的底，淺底用白邊（黑邊會把字色吃掉）。"""
    ink = _lum(probe.get('ink') or (0, 0, 0))
    if ink < 128:
        return (255, 255, 255)
    if ink < OUTLINE_PALE_INK:
        x1, y1, x2, y2 = box
        p = max(3, (y2 - y1) // 10)
        g = cv2.cvtColor(np.ascontiguousarray(rgb[max(0, y1 - p):y2 + p, max(0, x1 - p):x2 + p]), cv2.COLOR_RGB2GRAY)
        ring = np.concatenate([g[:p].ravel(), g[-p:].ravel(), g[:, :p].ravel(), g[:, -p:].ravel()])
        if float(np.median(ring)) >= OUTLINE_PALE_BG:
            return (255, 255, 255)
    return (0, 0, 0)


def outline_width(size, color=(255, 255, 255)):
    if color[0] == 0:
        return max(1, int(round(size / float(OUTLINE_DARK_DIV))))
    return max(OUTLINE_MIN, int(round(size / float(OUTLINE_DIV))))


# ---------------------------------------------------------------------------
# plan / paint
# ---------------------------------------------------------------------------

def _empty_stats():
    return {k: 0 for k in STAT_KEYS}


def merge_stats(*parts):
    out = _empty_stats()
    for p in parts:
        for k in STAT_KEYS:
            out[k] += int(p.get(k, 0) or 0)
    return out


def _bbox(U):
    ys = np.flatnonzero(U.any(axis=1))
    xs = np.flatnonzero(U.any(axis=0))
    if len(xs) == 0:
        return None
    return int(xs[0]), int(ys[0]), int(xs[-1]) + 1, int(ys[-1]) + 1


def _plan_one(m, rgb, blk, probe, text, brk, fs, lang, other_parts, joined, plain=False):
    """排一塊；回 plan dict、'tooLong' 或 'unrenderable'。plain＝對話框不加描邊。"""
    rng = _Ranges(rgb, blk, probe, other_parts, joined)
    src_v = blk.get('dir') == 'v'
    vertical = src_v and lang in m.VERT_LANGS
    S = orig_font(blk, fs, src_v)
    bx1, by1, bx2, by2 = rng.box
    wx1, wy1 = rng.win[0], rng.win[1]
    ref = None
    if vertical == src_v:
        ref = ((by2 - by1) if vertical else (bx2 - bx1), ((bx1 + bx2) / 2.0 - wx1, (by1 + by2) / 2.0 - wy1))
    outline = not probe.get('solid') and (
        blk.get('kind') == 'free' or (not plain and low_contrast(rgb, rng.box, probe)))
    ocolor = outline_color(rgb, rng.box, probe) if outline else None
    cache = {}
    room = blk.get('kind') == 'bubble' and bool(blk.get('bubble'))      # 框內空白可以用；其他塊的第二級會蓋到畫
    broken = set()       # 排出來在段的中間換欄的級

    def stroke_of(s):
        return m.stroke_for(fs, s) + (outline_width(s, ocolor) if outline else 0)

    def try_at(level, s, seg=None):
        key = (level, s, None if seg is None else seg[1:])
        if key in cache:
            return cache[key]
        U = rng.U(level, s)
        bb = _bbox(U)
        fit = None
        if bb is not None:
            cx, cy, cx2, cy2 = bb
            Uc = U[cy:cy2, cx:cx2]
            rc = None if ref is None else (ref[0], (ref[1][0] - cx, ref[1][1] - cy))
            fit = m.layout_one(text, fs, Uc, s, vertical, stroke_of(s), rc, seg)
            if fit is not None:
                fit['crop'] = (cx, cy, cx2, cy2)
                fit['level'] = level
        cache[key] = fit
        return fit

    def refine(level, fit, floor):
        # 同 manga_render.fit_text 第 2 步：在段的中間換欄 → 往下最多 15% 找只在段的邊界換欄的排法
        ok = m.seg_starts(fit['units'], brk)
        if not m.breaks_segment(fit, ok):
            return fit
        s0 = fit['size']
        lo = max(floor, int(math.ceil(s0 * m.SEG_SHRINK - 1e-9)))

        def by_seg(full):
            for s in range(s0, lo - 1, -1):
                g = try_at(level, s, seg=(ok, full or bool(brk), lo))
                if g is not None:
                    return g
            return None
        g = by_seg(False)
        if g is not None and not m.breaks_segment(g, m.seg_starts(g['units'], brk)):
            return g
        broken.add(level)
        if room and level == 2 and 1 not in broken:
            # 第一級沒被切開的句子，換到框內空白卻被切開：欄長上限是原字的欄長，兩個字的「一個」也會排成「個｜一」。
            #   這時欄長放寬到框內空白的長度再試一次
            h = by_seg(True)
            if h is not None and not m.breaks_segment(h, m.seg_starts(h['units'], brk)):
                return h
        return fit if g is None else g

    def home(fit, first):
        tops = [c[1] for c in fit['cols'] or ()] if vertical else ()
        if tops and fit['n'] > first['n'] and max(tops) - min(tops) >= STAGGER_MAX * fit['size']:
            return False
        x, y = wx1 + fit['crop'][0] + fit['pos'][0], wy1 + fit['crop'][1] + fit['pos'][1]
        # 橫書譯文常比原文的直欄寬很多，置中了重疊也不到門檻：中心落在原文框上就算在原位
        if not vertical and bx1 <= x + fit['w'] / 2 <= bx2 and by1 <= y + fit['h'] / 2 <= by2:
            return True
        w, h = min(bx2, x + fit['w']) - max(bx1, x), min(by2, y + fit['h']) - max(by1, y)
        return max(0, w) * max(0, h) >= HOME_MIN * min((bx2 - bx1) * (by2 - by1), fit['w'] * fit['h'])

    l1_area = int(rng.U(1, S).sum())
    # 放大的上限也用收過的第一級範圍算：原文框面積和第一級範圍面積取小的
    box_area = max(1, min((bx2 - bx1) * (by2 - by1), int(rng.L1.sum())))
    got = size_flow(S, try_at, refine, l1_area, box_area, m.MIN_FONT, cap=lambda lv: rng.cap(lv, vertical),
                    room=room, home=home, bubble=blk.get('kind') == 'bubble')
    if got is None:
        return 'tooLong', S
    fit, level = got
    size = fit['size']
    bold = m.stroke_for(fs, size)
    ol = outline_width(size, ocolor) if outline else 0
    cx, cy, cx2, cy2 = fit['crop']
    cw, ch = cx2 - cx, cy2 - cy
    # 先畫在覆蓋圖上（crop 座標）：字本身（同色仿粗 bold）與描邊外形（bold＋ol）
    ox, oy = fit['pos']
    cov = Image.new('L', (cw, ch), 0)
    texts = m.draw_fit(cov, dict(fit, stroke=bold), fs, ox, oy)
    U = rng.U(level, size)
    A = np.zeros(rng.shape, np.float32)
    A[cy:cy2, cx:cx2] = np.asarray(cov, np.float32) / 255.0
    A[~U] = 0.0                                   # 可排字範圍以外一個像素都不寫
    if not (A >= 0.5).any():
        return 'unrenderable', S
    AO = None
    if ol:
        saved = dict(fs.counts)
        covo = Image.new('L', (cw, ch), 0)
        m.draw_fit(covo, dict(fit, stroke=bold + ol), fs, ox, oy)
        fs.counts.update(saved)                   # 描邊外形是同一批字再畫一次：缺字／退回字型不重算
        AO = np.zeros(rng.shape, np.float32)
        AO[cy:cy2, cx:cx2] = np.asarray(covo, np.float32) / 255.0
        AO[~U] = 0.0
    ink = tuple(int(v) for v in (probe.get('ink') or (0, 0, 0)))
    rx, ry = wx1 + cx + int(ox), wy1 + cy + int(oy)
    return {'id': blk['id'], 'win': list(rng.win), 'alpha': A, 'oalpha': AO, 'color': ink, 'ocolor': ocolor,
            'mode': fit['mode'], 'size': size, 'orig': S, 'level': level, 'stroke': ol, 'lines': texts,
            'kind': blk.get('kind'),
            'rect': [rx, ry, rx + int(math.ceil(fit['w'])), ry + int(math.ceil(fit['h']))]}, S


def _plan_rows(m, rgb, blk, probe, text, brk, fs, lang, others, joined, plain=False):
    """_plan_one，橫排先要求各行對齊；為了對齊排不下、或縮了字而錯開能大很多（LOOSE_GAIN；只算到原字大小），才照舊讓各行錯開。"""
    before = dict(fs.counts)
    _aligned[0] = False
    res, S = _plan_one(m, rgb, blk, probe, text, brk, fs, lang, others, joined, plain)
    if blk.get('dir') == 'v' and lang in m.VERT_LANGS:
        return res                  # 直排沒有這條規則
    if not _aligned[0] or not (res == 'tooLong' or (isinstance(res, dict) and res['size'] < S)):
        return res
    kept = dict(fs.counts)
    fs.counts.update(before)
    _loose[0] = True
    try:
        alt, _ = _plan_one(m, rgb, blk, probe, text, brk, fs, lang, others, joined, plain)
    finally:
        _loose[0] = False
    if isinstance(alt, dict) and (res == 'tooLong' or min(alt['size'], S) >= LOOSE_GAIN * res['size']):
        return alt
    fs.counts.update(kept)          # 沒採用的那次不算進缺字／退回字型的數
    return res


def _bubbles_meet(a, b):
    p, q = (x.get('bubble') if x.get('kind') == 'bubble' else None for x in (a, b))
    return bool(p and q) and min(p[2], q[2]) > max(p[0], q[0]) and min(p[3], q[3]) > max(p[1], q[1])


def plan(rgb, blocks, items, lang, probes, report=None):
    """只排版、不動圖（見檔頭）。回 (plans, stats)。"""
    m = _m()
    m._units_cache.clear()        # 常駐 worker：排字單位的快取每次請求清掉，不無限長大
    stats = _empty_stats()
    stats['items'] = len(items)
    byid = {b['id']: b for b in blocks}
    plans, fsets, seen = [], {}, set()

    def fail(i, status):
        stats[status] += 1
        if report is not None:
            report.append({'id': i, 'status': status})
    for it in items:
        i = it.get('id')
        blk = byid.get(i)
        probe = probes.get(i) if probes else None
        if blk is None or probe is None or blk.get('skip') or i in seen:
            fail(i, 'unmatched')
            continue
        seen.add(i)
        text, brk = m.parse_breaks(tidy_text(m.visible_text(it.get('dst') or ''), lang, blk.get('dir') == 'v'))
        if not text or probe.get('missed'):
            fail(i, 'unrenderable')
            continue
        path, bold = m.font_paths(lang, text)
        if path is None:
            raise DrawError('RENDER_UNAVAILABLE', 'font')
        fs = fsets.get(path)
        if fs is None:
            fs = fsets[path] = m.FontSet(path, bold)
        kinds = [fs.kind(c) for c in text if not c.isspace()]
        if not kinds or kinds.count('missing') == len(kinds):
            fail(i, 'unrenderable')
            continue
        others = [p for b in blocks if b['id'] != i for p in (b.get('parts') or [b['box']])]
        joined = [p for b in blocks if b['id'] != i and _bubbles_meet(b, blk) for p in (b.get('parts') or [b['box']])]
        res = _plan_rows(m, rgb, blk, probe, text, brk, fs, lang, others, joined)
        if res == 'tooLong' and blk.get('kind') != 'free' and not probe.get('solid'):
            # 小對話框加了描邊才排不下：不描邊再排一次（看不太清楚也好過整塊沒翻）
            res = _plan_rows(m, rgb, blk, probe, text, brk, fs, lang, others, joined, plain=True)
        if isinstance(res, str):
            fail(i, res)
            continue
        plans.append(res)
    for fs in fsets.values():
        stats['glyphFallback'] += fs.counts['fallback']
        stats['missingGlyphs'] += fs.counts['missing']
    stats['planned'] = len(plans)
    stats['missed'] = stats['unmatched'] + stats['tooLong'] + stats['unrenderable']
    return plans, stats


def paint(out_rgb, plans):
    """在已擦完字的圖上寫字（回新陣列）。回 (out, stats, info)。"""
    out = np.array(out_rgb, dtype=np.uint8, copy=True)
    stats = _empty_stats()
    info = []
    for p in plans:
        x1, y1, x2, y2 = p['win']
        reg = out[y1:y2, x1:x2].astype(np.float32)
        if p['oalpha'] is not None:
            a = p['oalpha'][..., None]
            reg = reg * (1 - a) + np.array(p['ocolor'], np.float32) * a
        a = p['alpha'][..., None]
        reg = reg * (1 - a) + np.array(p['color'], np.float32) * a
        out[y1:y2, x1:x2] = np.clip(np.round(reg), 0, 255).astype(np.uint8)
        info.append({'id': p['id'], 'status': 'drawn', 'mode': p['mode'], 'size': p['size'], 'orig': p['orig'],
                     'rect': list(p['rect']), 'stroke': p['stroke'], 'level': p['level'], 'lines': list(p['lines']),
                     'kind': p['kind']})
        stats['drawn'] += 1
        stats['vertical'] += 1 if p['mode'] == 'v' else 0
        stats['shrunk'] += 1 if p['size'] < p['orig'] else 0
        stats['enlarged'] += 1 if p['size'] > p['orig'] else 0
        stats['free'] += 1 if p['kind'] == 'free' else 0
        stats['stroked'] += 1 if p['stroke'] else 0
        stats['level2'] += 1 if p['level'] == 2 else 0
    return out, stats, info
