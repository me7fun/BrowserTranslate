# -*- coding: utf-8 -*-
"""mangalocal/erase.py：漫畫本機翻譯 worker 的擦字（把要翻的那塊原文從圖上去掉、補回底下的畫面）。

職責：
  probe(rgb, block, others, keep=None)  不動圖、不用模型：判斷這塊的底是不是單色，算出要擦的遮罩、原字顏色、深底淺字。
                             keep＝這次不畫的塊的字框（硬禁區，和自己的框重疊的地方也不擦；見 probe）。
  Inpainter(lama_pt, lama_ckpt, device)  擦字模型：漫畫版 LaMa 權重（lama_large_512px.ckpt）載進 Apache-2.0 的
                             big-lama.pt（TorchScript）網路；第一次 run 才載入。
  erase(rgb, probes, inpainter)  單色底的塊直接填底色，其餘聯集成一張遮罩交給 Inpainter（None → OpenCV TELEA）。
  另有可單測的純函式：plan_groups／crop_box／prepare／restore／is_gray_crop／feather_alpha／paste／inpaint_crops。

介面（P3-5 的 interfaces.md；下游：draw.py 吃 probe 的 solid／bg／ink／light，manga_local_worker.py 呼叫 probe、erase、Inpainter）：
  probe → {'id', 'solid': bool, 'bg': [r,g,b]|None, 'ink': [r,g,b], 'light': bool, 'win': [x1,y1,x2,y2], 'mask': H'×W' bool}
    座標是原圖像素、左上含右下不含；mask 對應 win 這個視窗；rgb＝H×W×3 uint8 RGB。
  erase → (rgb, {'filled', 'inpainted', 'fallback', 'ms': {'fill', 'lama'}})；遮罩外一個像素都不變（有斷言）。

規則（P3-4 試驗定案，知識頁 decisions/manga-local-inpaint.md；做法照 tools/manga-inpaint-models 的試驗腳本重寫，
不 import 它們）：
  1. 單色底 → 填色（照 boxed_check.py 的「收緊到墨跡再填底色」）：每個成員框外擴 40px 的視窗裡分「字」與「畫面」，
     擦除範圍＝字的外接長方形外擴 0.3f、只在泡內（不碰畫面外擴 2px）；底色＝長方形外緊貼一圈的中位數色，
     各通道標準差 < 18 算單色（不是白也不是黑的底收緊到 8）。kind='free' 改看框外一圈、外圈墨水 ≥ 1% 一律不填。
     kind='bubble' 與 'free' 都先試填色，外圈不是單色才退到 2。
     框內字填色時，貼著框線、被反鋸齒淡線連到框線的標音小字另外加擦（ruby_parts，本包自訂、第一版）。
  2. 不是單色 → ink2 遮罩（照 masks.py「只蓋筆畫、含標音與白邊」）交給擦字模型；不吃到別塊的字框（others）。
     別塊字框和自己的成員框重疊的地方算自己的（兩塊都要畫時，重疊區的字由自己擦）；但這次不畫的塊（keep）
     的字框一律不擦，重疊區也一樣（複核量到：56 頁裡沒翻的塊在重疊區被擦掉的筆畫）。
  3. 擦字模型的 crop（照 crops.py）：遮罩聯集外擴 32px 的 8 連通元件＝一群；crop＝群外接框每邊留 max(96, 長邊×1.0)、
     夾在頁內；模型看到的洞＝crop 內全部遮罩像素，只貼回這一群；長邊 > 1280 才等比縮（影像 INTER_AREA、
     遮罩 INTER_AREA 後 > 0 算洞）；往右下 reflect 補到 8 的倍數（**不拉伸**：拉伸再縮回會把網點補糊）；
     輸出 0–1 ×255 四捨五入成 8 位元、裁回、（有縮才）INTER_CUBIC 放大；遮罩外是灰階的 crop 把補出來的轉灰階；
     貼回＝遮罩內往內羽化 2px；最後斷言遮罩外不變。
  4. 模型：torch.jit.load(big-lama.pt) → torch.load(ckpt, weights_only=True)['gen_state_dict'] 的 key 加前綴
     'model.generator.' → load_state_dict(strict=True)；fp32、torch.inference_mode()、關掉 TorchScript 的最佳化執行
     （crop 尺寸每次不同，也避免融合運算讓浮點結果和一般執行不同）。cuda 記憶體不夠時這個 crop 改用 CPU 重跑一次。
     驗收：同一批 crop、同樣補邊、fp32，對 manga-image-translator 原程式（repo 外的 clone 當黑盒）8 位元輸出完全相同
     （tools/manga-local-check/erase_check.py pixel）。

匯入：本模組只在頂層匯入 numpy、cv2；torch 只在 Inpainter 載入時才匯入（純影像的測試在沒有 torch 的 venv 跑）。
stdout 不印任何東西。
"""
import time

import numpy as np
import cv2

# ---------------------------------------------------------------------------
# 常數（來源：P3-4 試驗腳本 tools/manga-inpaint-models 的 boxed_check.py、masks.py、crops.py，數字照搬）
# ---------------------------------------------------------------------------
# 單色填色（boxed_check.py；INK_T、SOLID_SPREAD、ERASE_PAD 和 render/manga_render.py 同值）
INK_T = 140             # 灰階 < 140＝墨水
SOLID_SPREAD = 18       # 底色各通道標準差最大值 < 18＝單色
MID_SPREAD = 8          # 底色不是白（任一通道 < 235）也不是黑（任一通道 > 25）時收緊到 8（彩色半透明泡的紋理）
ERASE_PAD = 0.3         # 擦除範圍＝字的外接長方形外擴 0.3 字
DARK_BG = 100           # 框內灰階中位數 < 100＝深色底（字比底亮）
MID_BG = 195            # 底色 ≥ 195＝淺底，字一定比底暗
BG_GAP = 40             # 墨水門檻至少離底色 40 灰階
VOTE_GAP = 80           # 中間調的底判極性：看離底 80 以上的亮、暗像素
WIN_MARGIN = 40         # 分墨水／泡內／外圈的視窗：框外擴 40px
SPAN = 0.85             # 寬高都 ≥ 框的 85%＝橫跨整個框（框線），算畫面
OUTLINE_FRAC = 0.6      # 寬高都 ≥ 框的 60%、又稀疏（< 12%）＝細線圍起來的，算畫面
OUTLINE_DENS = 0.12
GLYPH_MAX = 8.0         # 字元件最長邊 ≤ 8 字（直書長波浪號實測到 6.8 字長）
EDGE_MAX = 1.5          # 碰框邊的元件：最長邊 ≤ 1.5 字、伸出框外 ≤ 0.5 字＝被框切到的字
EDGE_OUT = 0.5
DENSE_ART = 0.3         # 畫面元件的線像素佔外接長方形 ≥ 30%＝填滿的區塊（頭髮、網點），裡面有白邊的字可救回
HALO_RING = 0.6         # 墨水子元件外擴 1～3px 那圈 ≥ 60% 是底色＝字有白邊
FREE_RING_INK = 1.0     # kind='free'：框外一圈的墨水 ≥ 1%＝字壓在畫上，不填
ART_GUARD = 2           # 畫面外擴 2px 不動
RING_MIN = 20           # 判底色至少要 20 個像素
PART_COLOR_TOL = 16     # 一塊有好幾個成員框時，各框的底色和整塊底色各通道差 ≤ 16 才算同一個單色（本包自訂）

INK_SPLIT_MIN = 0.1     # 字色：core 分暗亮兩群、兩群都 ≥ 10% 才挑筆畫那群（見 stroke_pixels）
INK_DOMINATE = 2.0      #   一群和底的灰階差 ≥ 另一群 2 倍就是字
INK_INNER_EDGE = 0.1    #   差不多時：裡面那群貼外緣比例 ≤ 0.1
INK_ENCLOSED = 0.15     #   而且外面那群比它多 0.15 以上
PART_GROW = 8          # 填色判斷前成員框四邊外擴 8px：產品的框收緊到墨跡（四邊只留 3px），照試驗對貼字框（ctd）的
                        #   CTD_GROW＝8（boxed_check.py）；不外擴時框外的標音小字找不到，框線、頭髮的碎段也容易被當成「被框切到的字」
RUBY_NEAR = 1.0        # 標音（ruby_parts，本包 Fix1 自訂、第一版）：整個落在正文墨跡外擴 1 字以內
RUBY_SIDE = 0.5        #   元件最長邊 ≤ 0.5 字（標音約正文一半大；一個假名的筆畫常分成幾個元件）
RUBY_MIN_PX = 3        #   面積 ≥ 3 px（更小的是雜點，不管）
RUBY_RING_IN = 1       #   元件外擴 1～3px 那圈不是線的像素裡，落在泡外（不是泡內、也不在畫面外擴 1px 裡）的
RUBY_RING_OUT = 3      #   ≤ 2%：框線另一側（泡外）的網點、排線碎段擋掉
RUBY_OUTSIDE = 0.02
RUBY_INK_GAP = 30      #   元件最深的像素和底的灰階差 ≥ 正文墨水（中位數）和底的差 − 30（同一種墨；網點、速度線多半較淡）
FREE_FAR_GAP = 0.25   # kind='free' 另量的第二圈：框外隔 max(3, 0.25f) 再量 max(3, 0.5f) 寬（本包自訂，見 plan_fill）

# ink2 遮罩（masks.py）
CORE_FRAC_MIN = 0.01    # ink_core 候選留下面積佔框 1%～70% 才合格
CORE_FRAC_MAX = 0.7
INK2_CTX = 0.5          # ink2 視窗：框外擴 max(m, round(0.5f))
INK2_SMALL_MAX = 1.0    # 小而完整的元件：外接框長邊 ≤ 1.0f
INK2_TOPHAT = 0.35      # top-hat 核 max(5, 0.35f)
INK2_TH_WEAK = 40       # top-hat ≥ 40 的像素連成元件
INK2_TH_PEAK = 70       # 元件內 top-hat 最大值 ≥ max(70, 0.5×字筆畫 top-hat 第 90 百分位)
INK2_TH_REL = 0.5
INK2_HALO_REACH = 0.5   # 白邊最多從字往外 max(6, round(0.5f))
INK2_HALO_FRAC = 0.5    # 離字 d px 那一圈「像白邊」的比例 < 0.5 的第一個 d＝白邊寬
INK2_SMALL_PARTIAL = 0.5  # 小而完整的元件和已選的字重疊、但重疊不到元件的一半時也收（試驗是「有重疊就不收」：
                          #   字底只抓到標音的幾個像素時，標音整個沒進遮罩、擦完留半個標音；cw-kingyo-p26 #4）

# crop 與貼回（crops.py）
GROUP_GAP = 32
CTX_MIN = 96
CTX_MULT = 1.0
MAX_SIDE = 1280
MULT = 8
FEATHER = 2
GRAY_P90 = 4            # 灰階 crop：遮罩外「各通道最大差」第 90 百分位 ≤ 4、第 99 百分位 ≤ 24
GRAY_P99 = 24

# 模型（README「漫畫版權重不用它的程式也能跑」；arch_diff.py／swap_check.py 查證）
KEY_PREFIX = 'model.generator.'     # 漫畫版 gen_state_dict 的 key 加這個前綴＝big-lama.pt 的 key
CKPT_KEY = 'gen_state_dict'
TELEA_RADIUS = 3


# ---------------------------------------------------------------------------
# 小工具
# ---------------------------------------------------------------------------
def _disk(r):
    r = max(0, int(r))
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))


def _dil(m, r):
    if r <= 0:
        return m.copy()
    return cv2.dilate(m.astype(np.uint8), _disk(r)) > 0


def _otsu(vals_u8):
    v = np.ascontiguousarray(vals_u8.reshape(-1, 1).astype(np.uint8))
    t, _ = cv2.threshold(v, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    return float(t)


def _clamp_box(b, W, H):
    """整數框夾在圖內（左上含右下不含）；壞框回 None。"""
    x1 = max(0, min(W, int(round(b[0]))))
    y1 = max(0, min(H, int(round(b[1]))))
    x2 = max(0, min(W, int(round(b[2]))))
    y2 = max(0, min(H, int(round(b[3]))))
    if x2 <= x1 or y2 <= y1:
        return None
    return [x1, y1, x2, y2]


def _forbid_window(win, others, own, keep=()):
    """別塊字框在視窗 win 內的聯集（視窗座標 bool），扣掉自己的成員框（兩框重疊的地方算自己的）；
    keep（這次不畫的塊的字框）是硬禁區：和自己的成員框重疊的地方也不算自己的（不畫的塊原圖一個像素都不動）。"""
    X1, Y1, X2, Y2 = win
    fb = np.zeros((Y2 - Y1, X2 - X1), bool)

    def put(rects, v):
        for b in rects:
            x1, y1, x2, y2 = max(X1, b[0]), max(Y1, b[1]), min(X2, b[2]), min(Y2, b[3])
            if x2 > x1 and y2 > y1:
                fb[y1 - Y1:y2 - Y1, x1 - X1:x2 - X1] = v
    put(others, True)
    put(own, False)
    put(keep, True)
    return fb


# ---------------------------------------------------------------------------
# 1. 單色填色（照 boxed_check.py 的 plan_block 重寫；只留填色要的部分，不是單色時改用 ink2）
# ---------------------------------------------------------------------------
def polarity(gray_box):
    """框內灰階 → (dark, 底色灰階, 墨水門檻)。dark＝字比底亮（黑底白字、紅泡白字）。
    底色＝框內灰階中位數。< DARK_BG 一律字比底亮；≥ MID_BG 一律字比底暗；中間調看離底 VOTE_GAP 以上、所在元件
    不碰框邊的亮／暗像素，兩邊都夠（≥ 框面積 0.5%）就取離底更遠（第 95 百分位）的那邊（黑字的粗白邊不會蓋過黑字）。"""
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


def split_ink_box(line, box):
    """line：視窗裡的「線」（bool）；box：視窗座標的框。回 (glyph, art, f, edge)：字、畫面、估的字大小、被框切到的字候選。
    字＝元件整個在框內、不碰框邊、不是橫跨整個框、不是細線圍起來的、最長邊 ≤ GLYPH_MAX 字；
    字大小＝最大的三分之一個元件最長邊的中位數。"""
    x1, y1, x2, y2 = box
    n, lab, st, _ = cv2.connectedComponentsWithStats(line.astype(np.uint8), connectivity=8)
    if n <= 1:
        z = np.zeros(line.shape, bool)
        return z, z.copy(), 0.0, z.copy()
    x, y, w, h = st[1:, 0], st[1:, 1], st[1:, 2], st[1:, 3]
    inside = (x > x1) & (y > y1) & (x + w < x2) & (y + h < y2)
    bw, bh = x2 - x1, y2 - y1
    span = (w >= SPAN * bw) & (h >= SPAN * bh)
    dens = st[1:, 4] / np.maximum(1, w * h)
    ring_like = (w >= OUTLINE_FRAC * bw) & (h >= OUTLINE_FRAC * bh) & (dens < OUTLINE_DENS)
    side = np.maximum(w, h)
    ok = inside & ~span & ~ring_like
    sizes = np.sort(side[ok & (side >= 3)])[::-1]
    if len(sizes) == 0:
        f = float(side[ok].max()) if ok.any() else 0.0
    else:
        f = float(np.median(sizes[:max(1, int(np.ceil(len(sizes) / 3.0)))]))
    ok = ok & (side <= GLYPH_MAX * max(f, 1.0))
    edge = np.zeros(len(ok), bool)
    if f > 0:
        o = EDGE_OUT * f
        edge = ~inside & ~span & ~ring_like & (side <= EDGE_MAX * f) & \
            (x >= x1 - o) & (y >= y1 - o) & (x + w <= x2 + o) & (y + h <= y2 + o) & \
            (x < x2) & (y < y2) & (x + w > x1) & (y + h > y1)
    keep = np.concatenate([[False], ok])
    glyph = keep[lab]
    art = (lab > 0) & ~glyph
    edge_m = np.concatenate([[False], edge])[lab]
    return glyph, art, f, edge_m


def interior_mask(ink, art, glyph):
    """非墨水、扣掉畫面外擴 1px，4 連通分區；碰到字（外擴 1px）的區＝泡內。"""
    free = ~ink & ~_dil(art, 1)
    n, fl = cv2.connectedComponents(free.astype(np.uint8), connectivity=4)
    ids = np.unique(fl[_dil(glyph, 1) & free])
    ids = ids[ids > 0]
    if len(ids) == 0:
        return np.zeros(ink.shape, bool)
    return np.isin(fl, ids)


def accept_edge(line, glyph, art, edge_m):
    """被框切到的字的候選裡，和字在同一個泡內的（外擴 2px 碰到只用框內字算的泡內）併進字。"""
    if not edge_m.any():
        return glyph, art
    inter0 = _dil(interior_mask(line, art, glyph), 2)
    n, lab = cv2.connectedComponents(edge_m.astype(np.uint8), connectivity=8)
    hit = np.unique(lab[inter0 & edge_m])
    hit = hit[hit > 0]
    if len(hit) == 0:
        return glyph, art
    add = np.isin(lab, hit)
    return glyph | add, art & ~add


def rescue_outlined(line, ink, glyph, art, box, f):
    """字壓在頭髮、網點這種填滿的畫面邊上、只靠白邊隔開時會和畫面連成一個元件：「密的」畫面元件（線佔外接長方形
    ≥ DENSE_ART）裡，整個在框內、最長邊 ≤ GLYPH_MAX 字、外擴 1～3px 那圈 ≥ HALO_RING 是底色的墨水子元件改算字。"""
    empty = np.zeros(art.shape, bool)
    if f <= 0 or not art.any():
        return glyph, art, empty
    x1, y1, x2, y2 = box
    n, lab, st, _ = cv2.connectedComponentsWithStats(art.astype(np.uint8), connectivity=8)
    dens = st[:, 4] / np.maximum(1, st[:, 2] * st[:, 3])
    dense = np.zeros(n, bool)
    dense[1:] = dens[1:] >= DENSE_ART
    if not dense.any():
        return glyph, art, empty
    cand = dense[lab] & ink
    m, cl, cs, _ = cv2.connectedComponentsWithStats(cand.astype(np.uint8), connectivity=8)
    rescued = empty.copy()
    for i in range(1, m):
        x, y, w, h, a = (int(v) for v in cs[i])
        if not (x > x1 and y > y1 and x + w < x2 and y + h < y2) or max(w, h) > GLYPH_MAX * f or a < 4:
            continue
        sl = (slice(max(0, y - 4), y + h + 4), slice(max(0, x - 4), x + w + 4))
        c = cl[sl] == i
        ring = _dil(c, 3) & ~_dil(c, 1)
        if ring.sum() and float((ring & ~line[sl]).sum()) / float(ring.sum()) >= HALO_RING:
            rescued[sl] |= c
    if not rescued.any():
        return glyph, art, rescued
    return glyph | rescued, art & ~rescued, rescued


def plan_fill(rgb, gray, box, free=False, others=(), own=(), grow=PART_GROW, keep=()):
    """一個成員框的填色判斷。box：整數框（原圖座標）。free＝kind 'free'（看框外一圈）。
    grow：找墨水前框四邊先外擴幾 px（產品的框收緊過，照試驗對貼字的 ctd 框的做法外擴 8；試驗的 ogkalu 框是 0）。
    回 dict：win（視窗）、status 'fill'|'nofill'|'noglyph'、solid、spread、color（uint8×3 或 None）、ringPx（N×3，判底色的像素）、
    E（填色範圍，視窗座標 bool；已扣別塊字框）、dark（字比底亮）、glyph、inkpx（字的墨水像素 RGB，N×3）、f。"""
    H, W = gray.shape
    bx1, by1, bx2, by2 = box
    bx1, by1, bx2, by2 = max(0, bx1 - grow), max(0, by1 - grow), min(W, bx2 + grow), min(H, by2 + grow)
    X1, Y1 = max(0, bx1 - WIN_MARGIN), max(0, by1 - WIN_MARGIN)
    X2, Y2 = min(W, bx2 + WIN_MARGIN), min(H, by2 + WIN_MARGIN)
    win = [X1, Y1, X2, Y2]
    g = gray[Y1:Y2, X1:X2]
    sub = rgb[Y1:Y2, X1:X2]
    lb = (bx1 - X1, by1 - Y1, bx2 - X1, by2 - Y1)
    fb = _forbid_window(win, others, own, keep)
    dark, bg, t = polarity(gray[by1:by2, bx1:bx2])
    ink = (g > t) if dark else (g < t)
    # 分元件用「線」＝離底色 BG_GAP 以上的像素（含反鋸齒、淡灰線；細框線被反鋸齒切成一段段墨水時整條仍是一個元件）
    line = ((g > bg + BG_GAP) if dark else (g < bg - BG_GAP)) | ink
    glyph, art, f, edge_m = split_ink_box(line, lb)
    if glyph.any():
        glyph, art = accept_edge(line, glyph, art, edge_m)
    glyph, art, rescued = rescue_outlined(line, ink, glyph, art, lb, f)
    shape = g.shape
    empty = np.zeros(shape, bool)
    plan = {'win': win, 'dark': bool(dark), 'f': f, 'glyph': glyph, 'solid': False, 'spread': None, 'color': None,
            'ringPx': np.zeros((0, 3), np.uint8), 'E': empty, 'inkpx': sub[glyph & ink & ~fb], 'status': 'noglyph'}
    if not glyph.any():
        return plan
    art_ink = art & ink
    art2 = _dil(art, ART_GUARD)
    interior = interior_mask(line, art, glyph)
    # 判底色的範圍不扣淡的線（漸層、淡網點要讓它判成不是單色）
    ai2 = _dil(art_ink, ART_GUARD)
    interior_raw = interior_mask(ink, art_ink, glyph)
    ys, xs = np.nonzero(glyph)
    pad = max(2, int(round(ERASE_PAD * f)))
    # 擦除長方形夾在「框 ∪ 字的外接長方形」裡（被框切到的字伸出框外的部分也要擦）
    cx1, cy1 = min(lb[0], int(xs.min())), min(lb[1], int(ys.min()))
    cx2, cy2 = max(lb[2], int(xs.max()) + 1), max(lb[3], int(ys.max()) + 1)
    rx1, ry1 = max(cx1, int(xs.min()) - pad), max(cy1, int(ys.min()) - pad)
    rx2, ry2 = min(cx2, int(xs.max()) + 1 + pad), min(cy2, int(ys.max()) + 1 + pad)
    rectm = np.zeros(shape, bool)
    rectm[ry1:ry2, rx1:rx2] = True
    gd2 = _dil(glyph, 2)
    E = rectm & (interior | gd2) & ~art2 & ~fb
    e = max(3, int(round(0.5 * f)))
    ring_ink_pct = None
    if free:
        ringm = np.zeros(shape, bool)
        ringm[max(0, lb[1] - e):lb[3] + e, max(0, lb[0] - e):lb[2] + e] = True
        ringm[lb[1]:lb[3], lb[0]:lb[2]] = False
        ringm &= ~fb
        srcs = [ringm & ~ink & ~ai2 & ~gd2]
        ring_ink_pct = 100.0 * float((ringm & ink).sum()) / max(1, int(ringm.sum()))
    else:
        ringm = np.zeros(shape, bool)
        ringm[max(0, ry1 - e):ry2 + e, max(0, rx1 - e):rx2 + e] = True
        ringm &= ~rectm
        base = interior_raw & ~ink & ~ai2 & ~fb
        srcs = [ringm & base, base & ~rectm, rectm & base & ~gd2]
    solid, spread, color, px = False, None, None, plan['ringPx']
    for m in srcs:
        if int(m.sum()) >= RING_MIN:
            px = sub[m]
            spread = float(np.std(px.astype(np.float32), axis=0).max())
            color = np.round(np.median(px, axis=0)).astype(np.uint8)
            solid = spread < SOLID_SPREAD
            break
    if solid and int(color.min()) < 235 and int(color.max()) > 25 and spread >= MID_SPREAD:
        solid = False
    if free and ring_ink_pct is not None and ring_ink_pct >= FREE_RING_INK:
        solid = False
    if free and solid:
        # 產品的框是收緊過的（四邊只留 3px），緊貼框外那一圈常落在字的白邊上、量不到底下的細網點；
        # 試驗量的是沒收緊的模型框。所以框外再隔 FREE_FAR_GAP 字量第二圈，兩圈都要是同一個單色才填。
        gap = max(3, int(round(FREE_FAR_GAP * f)))
        far = np.zeros(shape, bool)
        far[max(0, lb[1] - gap - e):lb[3] + gap + e, max(0, lb[0] - gap - e):lb[2] + gap + e] = True
        far[max(0, lb[1] - gap):lb[3] + gap, max(0, lb[0] - gap):lb[2] + gap] = False
        far &= ~fb
        mfar = far & ~ink & ~ai2 & ~gd2
        if int(far.sum()) and 100.0 * float((far & ink).sum()) / int(far.sum()) >= FREE_RING_INK:
            solid = False
        elif int(mfar.sum()) >= RING_MIN:
            pf = sub[mfar]
            sf = float(np.std(pf.astype(np.float32), axis=0).max())
            cf = np.round(np.median(pf, axis=0)).astype(np.int16)
            mid = int(cf.min()) < 235 and int(cf.max()) > 25
            if sf >= (MID_SPREAD if mid else SOLID_SPREAD) or \
                    int(np.abs(cf - color.astype(np.int16)).max()) > PART_COLOR_TOL:
                solid = False
    ruby = empty
    if solid and not free:
        own = np.zeros(shape, bool)
        own[max(0, box[1] - Y1):box[3] - Y1, max(0, box[0] - X1):box[2] - X1] = True
        ruby = ruby_parts(ink, line, glyph, art, interior, own, f, np.abs(g.astype(np.int16) - int(round(bg))))
        if ruby.any():
            # 標音本身外擴 1px（不含畫面）＋標音外接框裡、貼著標音 1px 的畫面淡線（把標音和框線連起來的反鋸齒）；
            # 都不碰畫面墨水外擴 ART_GUARD px、別塊字框，也不出這個成員框
            r1 = _dil(ruby, 1)
            hull = np.zeros(shape, bool)
            n_r, lab_r, st_r, _ = cv2.connectedComponentsWithStats(_dil(ruby, 2).astype(np.uint8), connectivity=8)
            for k in range(1, n_r):
                hx, hy, hw, hh = (int(v) for v in st_r[k, :4])
                hull[hy:hy + hh, hx:hx + hw] = True
            add = ((r1 & ~art) | (r1 & art & ~ink & hull)) & ~_dil(art & ink, ART_GUARD) & ~fb & own
            E = E | add
    plan.update(solid=bool(solid), spread=spread, color=color, ringPx=px, E=E if solid else empty,
                status='fill' if solid else 'nofill', ringInkPct=ring_ink_pct, ruby=ruby)
    return plan


def ruby_parts(ink, line, glyph, art, interior, own, f, contrast):
    """填色時貼框線的標音（本包 Fix1 自訂，第一版）。
    現象：標音小字貼著對話框框線時，反鋸齒的淡線（離底 BG_GAP 以上、還不到墨水門檻）把標音的幾筆和框線連成同一個
    「線」元件、被算成畫面；擦除範圍又扣掉畫面外擴 ART_GUARD px，標音其餘幾筆也落在裡面，整個字留在圖上
    （cw-kaito-p08「全部」的「ぶ」）。
    標音（回傳的元件）＝字（glyph）裡的小元件，條件全部要中（拿不準就不加擦）：
      - 最長邊 ≤ RUBY_SIDE 字、面積 ≥ RUBY_MIN_PX；整個落在正文墨跡（較大的字元件）外擴 RUBY_NEAR 字以內、也在成員框（own，
        沒外擴的收緊框）裡；
      - 同一種墨：元件最深的像素和底的差 ≥ 正文墨水和底的差（中位數）− RUBY_INK_GAP（速度線、排線的尖端多半較淡）；
      - 在泡內：外擴 RUBY_RING_IN～RUBY_RING_OUT px 那圈不是線的像素，落在泡外的 ≤ RUBY_OUTSIDE（框線另一側的排線擋掉）。
    呼叫端（plan_fill）加擦的範圍：標音外擴 1px 裡不是畫面的像素＋標音外接框裡、貼著標音 1px 的畫面淡線；
    一律不碰畫面墨水外擴 ART_GUARD px、別塊字框，也不出成員框。只限填色（單色底）的框內字。
    56 頁實測（out 用產品分塊）：改到的塊 4 個（kaito-p08 的「ぶ」與「！」的點、另 3 塊 1～2 px 的殘點），沒有擦到框線或畫。
    回視窗座標 bool。"""
    empty = np.zeros(glyph.shape, bool)
    if f <= 0 or not glyph.any():
        return empty
    n, lab, st, _ = cv2.connectedComponentsWithStats(glyph.astype(np.uint8), connectivity=8)
    side = np.maximum(st[:, 2], st[:, 3])
    small = np.zeros(n, bool)
    small[1:] = (side[1:] <= RUBY_SIDE * f) & (st[1:, 4] >= RUBY_MIN_PX)
    big = np.zeros(n, bool)
    big[1:] = ~small[1:] & (side[1:] > RUBY_SIDE * f)
    if not small.any() or not big.any():
        return empty
    body = big[lab] & ink
    if not body.any():
        return empty
    ink_c = float(np.median(contrast[body]))
    near = _dil(body, max(1, int(round(RUBY_NEAR * f)))) & own
    art1 = _dil(art, 1)
    out = empty.copy()
    h0, w0 = glyph.shape
    r = RUBY_RING_OUT
    for i in np.nonzero(small)[0]:
        x, y, w, h = (int(v) for v in st[i, :4])
        sl = (slice(max(0, y - r - 1), min(h0, y + h + r + 1)), slice(max(0, x - r - 1), min(w0, x + w + r + 1)))
        c = lab[sl] == i
        if (c & ~near[sl]).any():
            continue
        if float(contrast[sl][c].max()) < ink_c - RUBY_INK_GAP:
            continue
        ring = _dil(c, r) & ~_dil(c, RUBY_RING_IN) & ~line[sl]
        nb = int(ring.sum())
        if not nb or int((ring & ~interior[sl] & ~art1[sl]).sum()) > RUBY_OUTSIDE * nb:
            continue
        out[sl] |= c
    return out


# ---------------------------------------------------------------------------
# 2. ink2 遮罩：只蓋筆畫（含標音、刪節號、白邊）。照 masks.py 的 ink_core＋ink2_core 重寫（視窗座標）
# ---------------------------------------------------------------------------
def _clean(fg, inbox, f):
    """候選前景 → 留下的字元件：8 連通；碰視窗邊的丟；落在框內 < 60% 的丟；面積 < max(6, 0.02f²) 的小元件
    只有離留下的大元件 0.25f 內才留。回 (kept, 全部前景面積, 留下面積)。"""
    h, w = fg.shape
    n, lab, st, _ = cv2.connectedComponentsWithStats(fg.astype(np.uint8), connectivity=8)
    if n <= 1:
        return np.zeros_like(fg), 0, 0
    xs, ys, ws, hs, area = st[:, 0], st[:, 1], st[:, 2], st[:, 3], st[:, 4]
    touch = (xs == 0) | (ys == 0) | (xs + ws >= w) | (ys + hs >= h)
    inb = np.bincount(lab[inbox].ravel(), minlength=n)
    ok = (~touch) & (inb >= 0.6 * area)
    ok[0] = False
    amin = max(6.0, 0.02 * f * f)
    big = ok & (area >= amin)
    small = ok & (area < amin)
    kept = big[lab]
    if small.any() and kept.any():
        near = _dil(kept, max(1, int(round(0.25 * f))))
        hit = np.bincount(lab[near].ravel(), minlength=n) > 0
        kept |= (small & hit)[lab]
    return kept, int(area[1:].sum()), int(kept.sum())


def _attach(kept, fg, inbox, f):
    """描邊：fg 裡不碰視窗邊、≥60% 在框內、和 kept 相距 ≤ 2px、外接框不超出 kept 外接框外擴 max(4, 0.3f) 的元件。"""
    if not kept.any():
        return np.zeros_like(kept)
    h, w = fg.shape
    n, lab, st, _ = cv2.connectedComponentsWithStats(fg.astype(np.uint8), connectivity=8)
    if n <= 1:
        return np.zeros_like(kept)
    xs, ys, ws, hs, area = st[:, 0], st[:, 1], st[:, 2], st[:, 3], st[:, 4]
    touch = (xs == 0) | (ys == 0) | (xs + ws >= w) | (ys + hs >= h)
    inb = np.bincount(lab[inbox].ravel(), minlength=n)
    ky, kx = np.nonzero(kept)
    e = max(4, int(round(0.3 * f)))
    inside = (xs >= kx.min() - e) & (ys >= ky.min() - e) & (xs + ws <= kx.max() + 1 + e) & (ys + hs <= ky.max() + 1 + e)
    hit = np.bincount(lab[_dil(kept, 2)].ravel(), minlength=n) > 0
    ok = (~touch) & (inb >= 0.6 * area) & inside & hit
    ok[0] = False
    return ok[lab] & ~kept


def _fill_holes(kept, f):
    """不連到視窗邊、面積 < (0.6f)² 的洞補起來（口字的內部、描邊和字之間的縫）。"""
    h, w = kept.shape
    n, lab, st, _ = cv2.connectedComponentsWithStats((~kept).astype(np.uint8), connectivity=4)
    if n <= 1:
        return kept
    xs, ys, ws, hs, area = st[:, 0], st[:, 1], st[:, 2], st[:, 3], st[:, 4]
    touch = (xs == 0) | (ys == 0) | (xs + ws >= w) | (ys + hs >= h)
    fill = (~touch) & (area < (0.6 * f) ** 2)
    fill[0] = False
    return kept | fill[lab]


def ink_core(rgb, box, f):
    """像素級字遮罩（沒用任何模型）。視窗＝框外擴 m＝max(4, round(0.25f))。三個候選前景（σ1.2 模糊後到視窗最外 2px
    一圈 Lab 中位數的距離 Otsu（下限 30）、灰階 Otsu 以下、以上），各自 _clean，挑「留下面積 ÷ 全部前景」最高的
    （佔框 1%～70% 才合格；bgdist 和最高的差 0.1 內就用 bgdist）；再併描邊、補洞。
    回 (kept 視窗座標 bool 或 None（三個都不合格）, 視窗)。"""
    H, W = rgb.shape[:2]
    m = max(4, int(round(0.25 * f)))
    x0, y0, x1, y1 = box
    X0, Y0, X1, Y1 = max(0, x0 - m), max(0, y0 - m), min(W, x1 + m), min(H, y1 + m)
    sub = rgb[Y0:Y1, X0:X1]
    h, w = sub.shape[:2]
    inbox = np.zeros((h, w), bool)
    inbox[y0 - Y0:y1 - Y0, x0 - X0:x1 - X0] = True
    border = np.ones((h, w), bool)
    if h > 4 and w > 4:
        border[2:-2, 2:-2] = False
    blur = cv2.GaussianBlur(sub, (0, 0), 1.2)
    lab = cv2.cvtColor(blur, cv2.COLOR_RGB2LAB).astype(np.float32)
    bgc = np.median(lab[border], axis=0)
    d8 = np.clip(np.sqrt(((lab - bgc) ** 2).sum(axis=2)), 0, 255).astype(np.uint8)
    t1 = max(30.0, _otsu(d8))
    gray = cv2.cvtColor(sub, cv2.COLOR_RGB2GRAY)
    tg = _otsu(gray)
    cands = (('bgdist', d8 > t1), ('dark', gray <= tg), ('light', gray > tg))
    barea = max(1, int(inbox.sum()))
    valid = {}
    for k, fg in cands:
        kept, n_fg, n_kept = _clean(fg, inbox, f)
        frac = n_kept / barea
        interior = n_kept / n_fg if n_fg else 0.0
        if CORE_FRAC_MIN <= frac <= CORE_FRAC_MAX:
            valid[k] = (kept, interior)
    if not valid:
        return None, [X0, Y0, X1, Y1]
    best = max(valid, key=lambda k: valid[k][1])
    if 'bgdist' in valid and valid['bgdist'][1] >= valid[best][1] - 0.1:
        best = 'bgdist'
    kept = valid[best][0].copy()
    for _, fg in cands:
        kept |= _attach(kept, fg, inbox, f)
    return _fill_holes(kept, f), [X0, Y0, X1, Y1]


def _drop_forbidden(kept, fb, frac=0.5):
    """kept 裡一半以上落在別塊框內的元件整個丟掉（不切半個字）。"""
    if not kept.any() or not fb.any():
        return kept
    n, lab = cv2.connectedComponents(kept.astype(np.uint8), connectivity=8)
    area = np.bincount(lab.ravel(), minlength=n)
    inf = np.bincount(lab[fb].ravel(), minlength=n)
    bad = inf > frac * area
    bad[0] = False
    if not bad.any():
        return kept
    return kept & ~bad[lab]


def _small_complete(gray, dark_text, inbox, fb, kept, f):
    """小而完整的墨跡元件（標音、濁點、刪節號的每一點）。σ1.0 模糊灰階的 top-hat（黑字用 black-hat，核 max(5, 0.35f)）
    ≥ 40 連成元件、元件峰值 ≥ max(70, 0.5×字筆畫 top-hat p90)；不碰視窗邊、≥60% 在框（外擴 2）內、長邊 ≤ 1.0f、
    不是細長線、一半以上在別框的不收、和已選的字重疊到元件一半以上的不另收（不到一半的照收，見 INK2_SMALL_PARTIAL）。框外同類小元件每 (0.5f)² 超過 1 個且 ≥ 5 個（網點）時，
    峰值門檻提到框外 p90＋20。"""
    h, w = gray.shape
    g = cv2.GaussianBlur(gray, (0, 0), 1.0)
    k = max(5, int(round(INK2_TOPHAT * f)) | 1)
    ker = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))
    th = (cv2.morphologyEx(g, cv2.MORPH_CLOSE, ker) - g) if dark_text else (g - cv2.morphologyEx(g, cv2.MORPH_OPEN, ker))
    weak = th >= INK2_TH_WEAK
    n, lab, st, _ = cv2.connectedComponentsWithStats(weak.astype(np.uint8), connectivity=8)
    if n <= 1:
        return np.zeros_like(weak)
    pk_lim = float(INK2_TH_PEAK)
    if kept.any():
        pk_lim = max(pk_lim, INK2_TH_REL * float(np.percentile(th[kept], 90)))
    xs, ys, ws, hs, area = st[:, 0], st[:, 1], st[:, 2], st[:, 3], st[:, 4]
    touch = (xs == 0) | (ys == 0) | (xs + ws >= w) | (ys + hs >= h)
    peak = np.zeros(n, np.float32)
    np.maximum.at(peak, lab.ravel(), th.ravel().astype(np.float32))
    inb = np.bincount(lab[inbox].ravel(), minlength=n)
    inf = np.bincount(lab[fb].ravel(), minlength=n) if fb.any() else np.zeros(n, np.int64)
    ink = np.bincount(lab[kept].ravel(), minlength=n) if kept.any() else np.zeros(n, np.int64)
    L = np.maximum(ws, hs)
    S = np.minimum(ws, hs)
    line = (L >= 0.5 * f) & (L >= 4 * S)
    shape_ok = (~touch) & (L <= INK2_SMALL_MAX * f) & ~line & (area >= 3) & (peak >= pk_lim)
    ok = shape_ok & (inb >= 0.6 * area) & (inf <= 0.5 * area) & (ink < INK2_SMALL_PARTIAL * area)
    ok[0] = False
    outside = shape_ok & (inb == 0) & (inf == 0)
    outside[0] = False
    ring_px = int((~inbox).sum())
    dens = float(outside.sum()) / max(1.0, ring_px / max(1.0, (0.5 * f) ** 2))
    if dens > 1.0 and outside.sum() >= 5:
        ok &= peak >= float(np.percentile(peak[outside], 90)) + 20.0
    return ok[lab]


def _geo_grow(seed, allowed, limit, steps):
    """從 seed 往 allowed 像素一格一格長（8 連通），最多 steps 次、不出 limit。"""
    k = np.ones((3, 3), np.uint8)
    g = seed.copy()
    ok = allowed & limit
    for _ in range(steps):
        n = ((cv2.dilate(g.astype(np.uint8), k) > 0) & ok) | g
        if np.array_equal(n, g):
            break
        g = n
    return g


def ink2_mask(rgb, box, f, others=(), own=(), keep=()):
    """ink2：回 (遮罩 視窗座標 bool, 視窗, info{'textDark', 'core'（字的像素，視窗座標）, 'fallback'})。
    1. 底：ink_core，一半以上落在別塊字框內的元件整個丟掉。 2. 小而完整的元件全收。
    3. 外擴 r＝max(3, round(0.12f))；再併緊鄰的白邊（字比底暗時 σ1.5 灰階 ≥ 底＋max(18, 0.35×(255−底)) 算像白邊，
       白字反過來；白邊寬用離字 d px 那圈像白邊的比例估，一直到 max(6, 0.5f) 都像白邊＝白紙，不加）。
    4. 補洞、外擴 1px、邊界顏色檢查（外 2px 那圈和 5～8px 那圈 Lab 差 > max(12, 0.3·t1) 再擴 2px，最多 2 次）。
    5. 限在框外擴 max(m, round(0.5f)) 內、別塊字框外。ink_core 三個候選都不合格或沒有字 → 整個框（扣別塊）。"""
    H, W = rgb.shape[:2]
    f = float(max(1.0, f))
    core, cwin = ink_core(rgb, box, f)
    m0 = max(4, int(round(0.25 * f)))
    e = max(m0, int(round(INK2_CTX * f)))
    x0, y0, x1, y1 = box
    X0, Y0, X1, Y1 = max(0, x0 - e), max(0, y0 - e), min(W, x1 + e), min(H, y1 + e)
    win = [X0, Y0, X1, Y1]
    sub = rgb[Y0:Y1, X0:X1]
    h, w = sub.shape[:2]
    fb = _forbid_window(win, others, own, keep)
    boxm = np.zeros((h, w), bool)
    boxm[y0 - Y0:y1 - Y0, x0 - X0:x1 - X0] = True

    def fallback():
        return boxm & ~fb, win, {'textDark': None, 'core': np.zeros((h, w), bool), 'fallback': 'box'}

    if core is None:
        return fallback()
    kept = np.zeros((h, w), bool)
    cx0, cy0, cx1, cy1 = cwin
    kept[cy0 - Y0:cy1 - Y0, cx0 - X0:cx1 - X0] = core
    kept = _drop_forbidden(kept, fb)
    inbox = np.zeros((h, w), bool)
    inbox[max(0, y0 - Y0 - 2):y1 - Y0 + 2, max(0, x0 - X0 - 2):x1 - X0 + 2] = True
    border = np.ones((h, w), bool)
    if h > 4 and w > 4:
        border[2:-2, 2:-2] = False
    border &= ~fb
    if border.sum() < 10:
        border = np.ones((h, w), bool)
        border[2:-2, 2:-2] = False
    blur = cv2.GaussianBlur(sub, (0, 0), 1.2)
    lab = cv2.cvtColor(blur, cv2.COLOR_RGB2LAB).astype(np.float32)
    bgc = np.median(lab[border], axis=0)
    dist = np.sqrt(((lab - bgc) ** 2).sum(axis=2))
    t1 = max(30.0, _otsu(np.clip(dist, 0, 255).astype(np.uint8)))
    gray = cv2.cvtColor(sub, cv2.COLOR_RGB2GRAY).astype(np.float32)
    g15 = cv2.GaussianBlur(gray, (0, 0), 1.5)
    bgG = float(np.median(g15[border]))
    textG = float(np.median(gray[kept])) if kept.any() else 0.0
    dark_text = textG < bgG
    small = _small_complete(gray, dark_text, inbox, fb, kept, f)
    K2 = kept | small
    if not K2.any():
        return fallback()
    r = int(max(3, round(0.12 * f)))
    D = _dil(K2, r)
    reach = int(max(6, round(INK2_HALO_REACH * f)))
    if dark_text and bgG < 230:
        halo_like = g15 >= bgG + max(18.0, 0.35 * (255.0 - bgG))
    elif (not dark_text) and bgG > 25:
        halo_like = g15 <= bgG - max(18.0, 0.35 * bgG)
    else:
        halo_like = None
    M = D
    if halo_like is not None and halo_like.any():
        dk = cv2.distanceTransform((~K2).astype(np.uint8), cv2.DIST_L2, 3)
        valid = ~fb
        start, halo_w = None, 0
        for d in range(1, reach + 1):
            band = (dk > d - 1) & (dk <= d) & valid
            if band.sum() < 8:
                continue
            fr = float(halo_like[band].mean())
            if start is None:
                if fr >= INK2_HALO_FRAC and d <= r + 2:
                    start = d          # 白邊要緊貼字
                elif d > r + 2:
                    break
            elif fr < INK2_HALO_FRAC:
                halo_w = d
                break
        else:
            if start is not None:
                halo_w = -1            # 一直到最遠都像白邊：那是底，不是白邊
        if start is not None and halo_w > 0:
            M = _geo_grow(D, halo_like, (dk <= halo_w + 1) & valid, halo_w + r + 2)
    M = _fill_holes(M, f)
    M = _dil(M, 1)
    for _ in range(2):
        ring = _dil(M, 2) & ~M
        outer = _dil(M, 8) & ~_dil(M, 5)
        if ring.sum() < 10 or outer.sum() < 10:
            break
        d = float(np.linalg.norm(np.median(lab[ring], axis=0) - np.median(lab[outer], axis=0)))
        if d <= max(12.0, 0.3 * t1):
            break
        M = _dil(M, 2)
    M &= ~fb
    return M, win, {'textDark': bool(dark_text), 'core': K2, 'fallback': None}


# ---------------------------------------------------------------------------
# probe：每塊要怎麼擦（不動圖、不用模型）
# ---------------------------------------------------------------------------
def _median_rgb(px, default):
    if px is None or len(px) == 0:
        return list(default)
    return [int(v) for v in np.round(np.median(px.reshape(-1, 3), axis=0))]


def stroke_pixels(core, g, bgG):
    """core（bool）裡真正的筆畫像素；分不出來回 None（照試驗的做法取字那一側的像素）。g：視窗灰階（int）；bgG：底的灰階。
    core 的灰階用 Otsu 分成暗、亮兩群（兩群都要有 ≥ INK_SPLIT_MIN），只在兩群都和底差 BG_GAP 以上時才判
    （有一群接近底色＝字裡的小洞、或白底上的空心字，照試驗的判法）：
      1. 看誰被誰包住：一群貼 core 外緣（2px 內）的比例 ≤ INK_INNER_EDGE、另一群 ≥ 它＋INK_ENCLOSED：回裡面那群
         （cw-harebare-p00 #4：底 128、字 37、白邊 222，白邊整圈包住字；暗底上的白字黑邊時裡面是白字）。
      2. 一群和底的灰階差 ≥ INK_DOMINATE 倍另一群、且 ≥ 2·BG_GAP：回那群（#6：底 178、字 22、白邊 240，
         白邊沒有整圈包住）。"""
    v = g[core]
    if v.size == 0 or int(v.max()) - int(v.min()) < BG_GAP:
        return None
    t = _otsu(np.clip(v, 0, 255).astype(np.uint8).reshape(-1, 1))
    lo = core & (g <= t)
    hi = core & (g > t)
    n = float(v.size)
    if lo.sum() < INK_SPLIT_MIN * n or hi.sum() < INK_SPLIT_MIN * n:
        return None
    cl = abs(float(np.median(g[lo])) - bgG)
    ch = abs(float(np.median(g[hi])) - bgG)
    if min(cl, ch) < BG_GAP:
        return None
    edge = core & ~(cv2.erode(core.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0)
    fl = float((lo & edge).sum()) / float(lo.sum())
    fh = float((hi & edge).sum()) / float(hi.sum())
    if fl <= INK_INNER_EDGE and fh >= fl + INK_ENCLOSED:
        return lo
    if fh <= INK_INNER_EDGE and fl >= fh + INK_ENCLOSED:
        return hi
    if cl >= INK_DOMINATE * ch and cl >= 2 * BG_GAP:
        return lo
    if ch >= INK_DOMINATE * cl and ch >= 2 * BG_GAP:
        return hi
    return None


def probe(rgb, block, others, keep=None):
    """見檔頭。block：interfaces.md 的 block（用 id、box、parts、kind、font）；others：別塊的字框 [[x1,y1,x2,y2], …]。
    keep（選填）：這次不畫的塊（skip、沒翻成、排不下）的字框——硬禁區：和自己的成員框重疊的地方也不擦
    （others 裡和自己重疊的地方算自己的；不畫的塊原圖一個像素都不能動，所以另給）。None＝沒有。"""
    H, W = rgb.shape[:2]
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    parts = [b for b in (_clamp_box(p, W, H) for p in (block.get('parts') or [block['box']])) if b is not None]
    if not parts:
        bb = _clamp_box(block['box'], W, H) or [0, 0, 1, 1]
        parts = [bb]
    oth = [b for b in (_clamp_box(o, W, H) for o in (others or [])) if b is not None]
    kp = [b for b in (_clamp_box(o, W, H) for o in (keep or [])) if b is not None]
    free = block.get('kind') == 'free'
    font = float(block.get('font') or 0) or float(min(parts[0][2] - parts[0][0], parts[0][3] - parts[0][1]))

    # 1. 每個成員框試填色；全部單色、而且各框底色一致才算 solid
    plans = [plan_fill(rgb, gray, p, free, oth, parts, keep=kp) for p in parts]
    solid = all(pl['solid'] for pl in plans)
    bg = None
    if solid:
        ring = np.concatenate([pl['ringPx'] for pl in plans], axis=0)
        bg = _median_rgb(ring, (255, 255, 255))
        for pl in plans:
            if int(np.abs(pl['color'].astype(np.int16) - np.array(bg, np.int16)).max()) > PART_COLOR_TOL:
                solid = False
                bg = None
                break
    masks = []
    if solid:
        for pl in plans:
            masks.append((pl['win'], pl['E']))
        inkpx = np.concatenate([pl['inkpx'] for pl in plans], axis=0)
        nd = sum(int(pl['glyph'].sum()) for pl in plans if pl['dark'])
        nl = sum(int(pl['glyph'].sum()) for pl in plans if not pl['dark'])
        light = nd > nl
        ink = _median_rgb(inkpx, (255, 255, 255) if light else (0, 0, 0))
    else:
        # 2. 不是單色：ink2 遮罩（不吃別塊字框）。原字顏色取筆畫像素（stroke_pixels：core 分暗亮兩群，取不貼外緣的那群）
        #    的中位數，亮暗也照它和底比。帶白邊（光暈）的深色字，core 常是白邊連著補起來的字，
        #    整個 core 的中位數會落在白邊上、判成淺字（cw-harebare-p00 #4 #6）；白邊在外圈，筆畫在裡面。
        #    白字黑邊反過來：中心是白字。（ink2 遮罩本身照試驗用 textDark，不受影響。）
        inkpx, votes = [], [0, 0]
        for p in parts:
            M, win, info = ink2_mask(rgb, p, font, oth, parts, kp)
            masks.append((win, M))
            if info['textDark'] is None:
                continue
            X0, Y0, X1, Y1 = win
            sub = rgb[Y0:Y1, X0:X1]
            core = info['core']
            if not core.any():
                continue
            g = gray[Y0:Y1, X0:X1].astype(np.int16)
            bgG = float(np.median(g[~_dil(core, 3)])) if (~_dil(core, 3)).any() else 128.0
            sel = stroke_pixels(core, g, bgG)
            if sel is None:
                sel = core & ((g < bgG - 20) if info['textDark'] else (g > bgG + 20))
                if not sel.any():
                    sel = core
                light_p = not info['textDark']
            else:
                light_p = float(np.median(g[sel])) > bgG
            inkpx.append(sub[sel])
            votes[1 if light_p else 0] += int(core.sum())
        if votes[0] or votes[1]:
            light = votes[1] > votes[0]
        else:
            nd = sum(int(pl['glyph'].sum()) for pl in plans if pl['dark'])
            nl = sum(int(pl['glyph'].sum()) for pl in plans if not pl['dark'])
            light = nd > nl
            inkpx = [pl['inkpx'] for pl in plans]
        ink = _median_rgb(np.concatenate(inkpx, axis=0) if inkpx else None, (255, 255, 255) if light else (0, 0, 0))
    # 合成一個視窗：所有成員遮罩的聯集，視窗收緊到遮罩的外接框（沒有遮罩就用塊的框、遮罩全 False）
    full_win = [min(w[0] for w, _ in masks), min(w[1] for w, _ in masks),
                max(w[2] for w, _ in masks), max(w[3] for w, _ in masks)]
    FX0, FY0, FX1, FY1 = full_win
    U = np.zeros((FY1 - FY0, FX1 - FX0), bool)
    for (X0, Y0, X1, Y1), M in masks:
        U[Y0 - FY0:Y1 - FY0, X0 - FX0:X1 - FX0] |= M
    if U.any():
        ys, xs = np.nonzero(U)
        a0, b0, a1, b1 = int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1
        win = [FX0 + a0, FY0 + b0, FX0 + a1, FY0 + b1]
        U = np.ascontiguousarray(U[b0:b1, a0:a1])
    else:
        bb = _clamp_box(block['box'], W, H) or parts[0]
        win = list(bb)
        U = np.zeros((bb[3] - bb[1], bb[2] - bb[0]), bool)
    return {'id': block.get('id'), 'solid': bool(solid), 'bg': bg, 'ink': ink, 'light': bool(light),
            'win': win, 'mask': U}


def page_mask(shape, probes, solid=None):
    """probes 的遮罩聯集（整頁 bool）。solid：None＝全部；True／False＝只算填色／只算交給模型的塊。"""
    H, W = shape[:2]
    M = np.zeros((H, W), bool)
    for p in probes:
        if solid is not None and bool(p['solid']) != solid:
            continue
        x0, y0, x1, y1 = p['win']
        M[y0:y1, x0:x1] |= p['mask']
    return M


# ---------------------------------------------------------------------------
# 3. crop、補邊、貼回（照 crops.py 重寫；純函式）
# ---------------------------------------------------------------------------
def plan_groups(mask, gap=GROUP_GAP):
    """遮罩 → [(群遮罩 bool 整頁, 外接框 [x0,y0,x1,y1])]：外擴 gap 後的 8 連通元件＝一群，依外接框上、左排序。"""
    if not mask.any():
        return []
    big = cv2.dilate(mask.astype(np.uint8), _disk(gap)) > 0
    n, lab = cv2.connectedComponents(big.astype(np.uint8), connectivity=8)
    out = []
    for i in range(1, n):
        g = mask & (lab == i)
        if not g.any():
            continue
        ys, xs = np.nonzero(g)
        out.append((g, [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1]))
    out.sort(key=lambda t: (t[1][1], t[1][0]))
    return out


def crop_box(bbox, shape, ctx_min=CTX_MIN, ctx_mult=CTX_MULT):
    """群外接框每邊留 max(96, 長邊×1.0) px，夾在頁內。"""
    H, W = shape[:2]
    x0, y0, x1, y1 = bbox
    m = int(max(ctx_min, round(max(x1 - x0, y1 - y0) * ctx_mult)))
    return [max(0, x0 - m), max(0, y0 - m), min(W, x1 + m), min(H, y1 + m)]


def pad_reflect(x, ph, pw):
    """往下、往右 reflect 補邊；邊長比補的量還小時改用 symmetric（np.pad reflect 要求 pad < 邊長）。"""
    h, w = x.shape[:2]
    pads = ((0, ph), (0, pw)) + (((0, 0),) if x.ndim == 3 else ())
    if ph < h and pw < w:
        return np.pad(x, pads, mode='reflect')
    return np.pad(x, pads, mode='symmetric')


def prepare(img, hole, max_side=MAX_SIDE, mult=MULT):
    """crop（RGB uint8）、洞（bool）→ (x uint8, m bool, meta)：長邊 > max_side 才等比縮（影像 INTER_AREA；遮罩 INTER_AREA
    後 > 0 算洞），再往右下 reflect 補到 mult 的倍數。**不拉伸**。max_side=None 不縮。"""
    h, w = img.shape[:2]
    s = 1.0
    if max_side and max(h, w) > max_side:
        s = max_side / float(max(h, w))
    if s < 1.0:
        nw, nh = max(1, int(round(w * s))), max(1, int(round(h * s)))
        x = cv2.resize(img, (nw, nh), interpolation=cv2.INTER_AREA)
        m = cv2.resize(hole.astype(np.uint8) * 255, (nw, nh), interpolation=cv2.INTER_AREA) > 0
    else:
        nw, nh = w, h
        x, m = img, hole
    ph = (-nh) % mult
    pw = (-nw) % mult
    if ph or pw:
        x = pad_reflect(x, ph, pw)
        m = np.pad(m, ((0, ph), (0, pw)), mode='constant', constant_values=False)
    return np.ascontiguousarray(x), np.ascontiguousarray(m), {'orig': (h, w), 'scaled': (nh, nw), 'scale': s, 'pad': (ph, pw)}


def restore(y, meta):
    """模型輸出（uint8，和 prepare 的 x 同尺寸）→ 裁掉補邊、（有縮才）INTER_CUBIC 放大回 crop 原尺寸。"""
    nh, nw = meta['scaled']
    y = y[:nh, :nw]
    h, w = meta['orig']
    if (nh, nw) != (h, w):
        y = cv2.resize(y, (w, h), interpolation=cv2.INTER_CUBIC)
    return np.ascontiguousarray(y)


def is_gray_crop(img, hole):
    """crop 的遮罩外像素是不是灰階（各通道最大差 p90 ≤ 4 且 p99 ≤ 24）；遮罩外 < 50px 回 False。"""
    out = ~hole
    if int(out.sum()) < 50:
        return False
    sp = (img.max(axis=2).astype(np.int16) - img.min(axis=2).astype(np.int16))[out]
    return bool(np.percentile(sp, 90) <= GRAY_P90 and np.percentile(sp, 99) <= GRAY_P99)


def to_gray3(res):
    """轉灰階（BT.601，同 cv2 RGB2GRAY），三通道相同。"""
    g = cv2.cvtColor(np.ascontiguousarray(res), cv2.COLOR_RGB2GRAY)
    return np.ascontiguousarray(np.repeat(g[..., None], 3, axis=2))


def feather_alpha(m, feather=FEATHER):
    """遮罩內往內羽化：alpha＝min(1, 到遮罩外的精確歐氏距離 ÷ feather)；遮罩外 0（頁邊也算遮罩外）。"""
    if feather <= 0:
        return m.astype(np.float32)
    mm = np.pad(m.astype(np.uint8), 1, mode='constant')
    d = cv2.distanceTransform(mm, cv2.DIST_L2, cv2.DIST_MASK_PRECISE)[1:-1, 1:-1]
    a = np.clip(d / float(feather), 0.0, 1.0).astype(np.float32)
    a[~m] = 0.0
    return a


def paste(out, crop, result, group_mask, feather=FEATHER):
    """out：整頁（就地改）；crop：[x0,y0,x1,y1]；result：crop 尺寸 RGB uint8；group_mask：整頁 bool。
    只改 group_mask 內的像素（羽化混合、四捨五入）。回傳改了幾個像素。"""
    x0, y0, x1, y1 = crop
    gm = group_mask[y0:y1, x0:x1]
    if not gm.any():
        return 0
    a = feather_alpha(gm, feather)[..., None]
    o = out[y0:y1, x0:x1]
    blend = np.round(result.astype(np.float32) * a + o.astype(np.float32) * (1.0 - a)).clip(0, 255).astype(np.uint8)
    o[gm] = blend[gm]
    return int(gm.sum())


def assert_outside_unchanged(orig, out, mask):
    """斷言：遮罩外一個像素都沒變。"""
    bad = np.any(orig != out, axis=2) & ~mask
    if bad.any():
        raise AssertionError('mask-outside-changed:%d' % int(bad.sum()))


def plan_crops(mask):
    """遮罩 → [{'crop', 'bbox', 'group'}]。"""
    return [{'crop': crop_box(bb, mask.shape), 'bbox': bb, 'group': g} for g, bb in plan_groups(mask)]


def inpaint_crops(rgb, mask, infer, prep=True, log=None):
    """共用的 crop 流程：每群一個 crop，模型看到的洞＝crop 裡整頁遮罩的全部像素；infer(x uint8, m bool) → uint8 同尺寸。
    prep＝True 時照 prepare 縮放補邊、restore 裁回放大（infer 看到的邊長一定是 8 的倍數）；False 原尺寸（TELEA）。
    補完做灰階後處理、只貼回這一群（羽化 2px），最後斷言遮罩外不變。log（list）會 append 每個 crop 的資料。"""
    out = rgb.copy()
    for c in plan_crops(mask):
        x0, y0, x1, y1 = c['crop']
        ci = rgb[y0:y1, x0:x1]
        ch = mask[y0:y1, x0:x1]
        if prep:
            x, m, meta = prepare(ci, ch)
            res = restore(infer(x, m), meta)
        else:
            meta = None
            res = infer(np.ascontiguousarray(ci), np.ascontiguousarray(ch))
        if res.shape != ci.shape or res.dtype != np.uint8:
            raise RuntimeError('inpaint-shape')
        g = is_gray_crop(ci, ch)
        if g:
            res = to_gray3(res)
        paste(out, c['crop'], res, c['group'])
        if log is not None:
            log.append({'crop': c['crop'], 'px': (x1 - x0) * (y1 - y0), 'gray': g,
                        'scale': meta['scale'] if meta else 1.0, 'pad': list(meta['pad']) if meta else [0, 0]})
    assert_outside_unchanged(rgb, out, mask)
    return out


def telea_infer(x, m):
    """OpenCV TELEA（半徑 3）：沒有擦字模型時的退路。"""
    return cv2.inpaint(np.ascontiguousarray(x), m.astype(np.uint8), TELEA_RADIUS, cv2.INPAINT_TELEA)


# ---------------------------------------------------------------------------
# 4. 擦字模型
# ---------------------------------------------------------------------------
def _is_oom(e, torch):
    oom = getattr(torch.cuda, 'OutOfMemoryError', None)
    return (oom is not None and isinstance(e, oom)) or 'out of memory' in str(e).lower()


class Inpainter:
    """漫畫版 LaMa（lama_large_512px.ckpt 的權重）＋ big-lama.pt（TorchScript）的網路。延後載入：第一次 run 才載。"""

    def __init__(self, lama_pt, lama_ckpt, device):
        self.lama_pt = lama_pt
        self.lama_ckpt = lama_ckpt
        self.device = 'cuda' if device == 'cuda' else 'cpu'
        self._torch = None
        self._nets = {}
        self.load_ms = None
        self.cpu_retries = 0     # cuda 記憶體不夠、改用 CPU 重跑的 crop 數
        self.last_log = []

    def build(self, device):
        """建一份網路（device 上）：jit.load big-lama.pt → 漫畫版權重 key 加前綴 → load_state_dict(strict=True)。"""
        import torch
        self._torch = torch
        net = torch.jit.load(self.lama_pt, map_location=device)
        ck = torch.load(self.lama_ckpt, map_location='cpu', weights_only=True)
        sd = ck.get(CKPT_KEY) if isinstance(ck, dict) else None
        if not isinstance(sd, dict) or not sd:
            raise RuntimeError('lama-ckpt-format')
        net.load_state_dict({KEY_PREFIX + k: v for k, v in sd.items()}, strict=True)
        del ck, sd
        net.eval()
        return net

    def net(self, device=None):
        device = device or self.device
        if device not in self._nets:
            t = time.perf_counter()
            self._nets[device] = self.build(device)
            if device == self.device:
                self.load_ms = int(round((time.perf_counter() - t) * 1000))
        return self._nets[device]

    def load(self):
        self.net(self.device)
        return self

    def forward_u8(self, x, m, device=None):
        """x：H×W×3 uint8（邊長 8 的倍數）；m：H×W bool（True＝洞）→ 模型輸出 H×W×3 uint8（0–1 夾住、×255 四捨五入）。
        big-lama.pt 的 forward(image, mask) 自己會把洞清 0、接上遮罩，並輸出 mask·pred＋(1−mask)·image。"""
        device = device or self.device
        net = self.net(device)
        torch = self._torch
        xt = torch.from_numpy(np.ascontiguousarray(x)).to(device).permute(2, 0, 1)[None].float().div_(255.0)
        mt = torch.from_numpy(np.ascontiguousarray(m).astype(np.float32)).to(device)[None, None]
        with torch.inference_mode(), torch.jit.optimized_execution(False):
            y = net(xt, mt)
        return to_u8(y[0].permute(1, 2, 0), torch)

    def _infer(self, x, m):
        try:
            return self.forward_u8(x, m)
        except Exception as e:      # cuda 記憶體不夠：清顯存，這個 crop 改用 CPU 重跑一次
            torch = self._torch
            if self.device != 'cuda' or torch is None or not _is_oom(e, torch):
                raise
            torch.cuda.empty_cache()
            self.cpu_retries += 1
            return self.forward_u8(x, m, 'cpu')

    def run(self, rgb, mask):
        """整頁 rgb、整頁遮罩 → 補好的整頁（遮罩外一個像素不變）。"""
        self.load()
        log = []
        try:
            out = inpaint_crops(rgb, mask, self._infer, True, log)
        finally:
            self.last_log = log
            if self.device == 'cuda' and self._torch is not None:
                self._torch.cuda.empty_cache()
        return out


def to_u8(y, torch):
    """模型輸出（H×W×3 浮點 0–1）→ uint8：夾在 0–1、×255、四捨五入（比對腳本兩邊用同一個函式）。"""
    return (y.float().clamp(0, 1) * 255.0).round().to(torch.uint8).cpu().numpy()


# ---------------------------------------------------------------------------
# erase：擦掉 probes 的塊
# ---------------------------------------------------------------------------
def erase(rgb, probes, inpainter):
    """solid 的塊直接填 bg；其餘遮罩聯集交 inpainter.run（None → TELEA，記 fallback）。全部做完再回傳。"""
    t0 = time.perf_counter()
    out = rgb.copy()
    filled = 0
    allm = np.zeros(rgb.shape[:2], bool)
    rest = []
    for p in probes:
        x0, y0, x1, y1 = p['win']
        if p['solid'] and p['bg'] is not None:
            o = out[y0:y1, x0:x1]
            o[p['mask']] = np.array(p['bg'], np.uint8)
            allm[y0:y1, x0:x1] |= p['mask']
            filled += 1
        else:
            rest.append(p)
    t1 = time.perf_counter()
    M = page_mask(rgb.shape, rest)
    inpainted = fallback = 0
    if rest and M.any():
        if inpainter is not None:
            out = inpainter.run(out, M)
            inpainted = len(rest)
        else:
            out = inpaint_crops(out, M, telea_infer, prep=False)
            fallback = len(rest)
    t2 = time.perf_counter()
    assert_outside_unchanged(rgb, out, allm | M)
    return out, {'filled': filled, 'inpainted': inpainted, 'fallback': fallback,
                 'ms': {'fill': int(round((t1 - t0) * 1000)), 'lama': int(round((t2 - t1) * 1000))}}
