"""P3-3 讀字模型比較：RapidOCR（PP-OCR 系列轉 ONNX，用 onnxruntime 跑）。

只給開發用，不進產品路徑。環境、模型下載與雜湊寫在檔尾的 ENV_NOTES；
用 `python -I run_rapidocr.py --help` 看參數。

RapidOCR 的辨識模型是「橫排一行」的模型，漫畫多半是直排，所以讀字前要先處理：
  a  整塊丟給 RapidOCR 完整流程（偵測＋方向分類＋辨識），回來的行照直排順序接起來
  b  自己切欄，每欄逆時針轉 90 度只跑辨識（字是躺著的；PaddleOCR 完整流程遇到高瘦的行框也是這樣轉，
     PP-OCRv5／v6 的辨識模型學過這種圖，所以反而最好）
  c  自己切欄，再把每欄切成一個個字，字由上到下橫著排成一行圖再只跑辨識（字是正的）
  bc b、c 都做，每欄取辨識信心高的
切欄用連通塊分配（見 layout），振假名（主欄右邊、橫排時主列上方的小字）丟掉不讀；
直排／橫排用長寬比＋投影判斷（guess_dir），橫排的塊切列後直接辨識。
預設（P3-3 比較後選的）：method b、辨識模型 PP-OCRv6 medium。

入口是 ocrkit 共用骨架（README「ocrkit：辨識器介面」）：
    python -I -B run_rapidocr.py --set <樣本根> --in-run p33-in-ref --run p33-rapidocr-ref --device cpu|cuda
           [ocrkit 共用參數：--only --pages --repeat --pad(px) --batch --model-dir] [本檔參數：--method --rec …]
  --model-dir 預設 <樣本根的上一層>/manga-local-models/p33-rapidocr；cuda 要用 onnxruntime-gpu 的 venv。
  每塊回 text、raw（各行用 | 接）、lines（框是裁圖座標）、modelDir（自己判的方向）、
  conf（各行辨識分數依字數加權平均，見 block_conf）、furiBlobs。
  （舊版的獨立入口讀 ref/ 的框；接骨架後拿掉。和骨架撞名的參數改名：c 的行圖留白 --pad → --c-pad、
   辨識 batch --batch → --rec-batch；--device dml 不再支援（骨架只收 cuda／cpu）。）
Recognizer 類別本身照舊可單獨用：r = Recognizer(method="b", rec="v6-medium"); r.load("cpu"); r.read(crop, block)。
"""

import argparse
import json
import math
import os
import statistics
import sys
import time

import numpy as np

SAMPLES = r"C:\Work\SideProject\yakuru-image-samples"
DEFAULT_ROOT = os.path.join(SAMPLES, "manga-local")
DEFAULT_MODEL_DIR = os.path.join(SAMPLES, "manga-local-models", "p33-rapidocr")

# 辨識模型：名稱 → (檔名, RapidOCR 的 ocr_version, lang_type, model_type)
REC_MODELS = {
    "v6-small": ("PP-OCRv6_rec_small.onnx", "PP-OCRv6", "japan", "small"),
    "v6-medium": ("PP-OCRv6_rec_medium.onnx", "PP-OCRv6", "japan", "medium"),
    "v5-mobile": ("ch_PP-OCRv5_rec_mobile.onnx", "PP-OCRv5", "ch", "mobile"),
    "v5-server": ("ch_PP-OCRv5_rec_server.onnx", "PP-OCRv5", "ch", "server"),
    "v4-japan": ("japan_PP-OCRv4_rec_mobile.onnx", "PP-OCRv4", "japan", "mobile"),
}
DET_MODELS = {
    "v6-small": ("PP-OCRv6_det_small.onnx", "PP-OCRv6", "ch", "small"),
    "v5-mobile": ("ch_PP-OCRv5_det_mobile.onnx", "PP-OCRv5", "ch", "mobile"),
}
CLS_MODELS = {
    "v4": ("ch_ppocr_mobile_v2.0_cls_mobile.onnx", "PP-OCRv4", "ch", "mobile"),
    "v5": ("ch_PP-LCNet_x0_25_textline_ori_cls_mobile.onnx", "PP-OCRv5", "ch", "mobile"),
}

# 做法 a（完整流程回來的行框）判振假名用：行寬 < 主行寬中位數 × 0.6、和主行的間隙 ≤ 主行寬 × 0.6
FURI_RATIO = 0.6
FURI_GAP = 0.6


# ---------------------------------------------------------------- 影像前處理

def to_gray(crop):
    a = np.asarray(crop.convert("RGB"), dtype=np.uint8)
    return (0.299 * a[..., 0] + 0.587 * a[..., 1] + 0.114 * a[..., 2]).astype(np.uint8)


def ink_mask(gray):
    """Otsu 二值化，決定哪一邊是字。回 (ink bool 陣列, 是否反相＝白字)。

    字那一邊的連通塊都是字大小；底那一邊會有一塊很大的（白底、或黑框裡的黑底）。
    所以取「最大連通塊佔面積比例」比較小的那一邊當字；差不多時取像素少的那一邊。
    （只看像素多寡的話，黑色獨白框只佔裁圖一半多一點時會把黑底當成字。）
    """
    import cv2
    t, bw = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    dark = bw == 0
    tot = max(1, dark.size)

    def largest(m):
        n, _, st, _ = cv2.connectedComponentsWithStats(m.astype(np.uint8), connectivity=8)
        return st[1:, cv2.CC_STAT_AREA].max() / tot if n > 1 else 0.0

    ld, ll = largest(dark), largest(~dark)
    if abs(ld - ll) < 0.05:
        inverted = dark.mean() > 0.5
    else:
        inverted = ld > ll
    ink = ~dark if inverted else dark
    # 去掉 1–2 px 的雜點（網點）
    n, lab, stats, _ = cv2.connectedComponentsWithStats(ink.astype(np.uint8), connectivity=8)
    if n > 1:
        keep = np.zeros(n, dtype=bool)
        keep[1:] = stats[1:, cv2.CC_STAT_AREA] > 2
        ink = keep[lab]
    return ink, inverted


def runs_of(profile, min_val=1, merge_gap=0):
    """profile ≥ min_val 的連續區段 [(a, b)]（b 不含）；間隙 ≤ merge_gap 的併起來。"""
    on = profile >= min_val
    out = []
    i, n = 0, len(on)
    while i < n:
        if on[i]:
            j = i
            while j < n and on[j]:
                j += 1
            if out and i - out[-1][1] <= merge_gap:
                out[-1] = (out[-1][0], j)
            else:
                out.append((i, j))
            i = j
        else:
            i += 1
    return out


def guess_dir(ink):
    """直排 v／橫排 h（長寬比＋投影）。

    - 高 ≥ 1.3 倍寬 → 直排（漫畫裡比寬還高的橫排塊幾乎沒有）。
    - 其餘：用連通塊估字級 em，只拿主字塊（0.55–1.6 em；振假名、標點不算）的外框比兩個方向：
      假設直排時，x 投影的每一段是一欄，「行間空白」＝欄與欄之間的空白，「行內空白」＝欄內字與字的空白；
      假設橫排時反過來。對的方向行間空白大、行內空白小（直排欄與欄之間常隔著振假名，
      字與字幾乎貼著），所以取（行間 − 行內）大的那個方向。只有一行時行間空白當 0.5 em。
    """
    import cv2
    h, w = ink.shape
    if h >= 1.3 * w:
        return "v"
    n, _, st, _ = cv2.connectedComponentsWithStats(ink.astype(np.uint8), connectivity=8)
    if n <= 1:
        return "v"
    X, Y, Wd, Ht = st[1:, 0], st[1:, 1], st[1:, 2], st[1:, 3]
    md = np.maximum(Wd, Ht)
    em = float(np.percentile(md, 80))
    core = np.nonzero((md >= 0.55 * em) & (md <= 1.6 * em))[0]
    if len(core) == 0:
        return "h" if w >= 2.0 * h else "v"

    def score(pos, size, opos, osize, length):
        prof = np.zeros(length, dtype=np.int32)
        for i in core:
            prof[pos[i]:pos[i] + size[i]] += 1
        rs = runs_of(prof, min_val=1, merge_gap=0)
        inter = [b0 - a1 for (a0, a1), (b0, b1) in zip(rs, rs[1:])]
        intra = []
        for a, b in rs:
            ids = [i for i in core if a <= pos[i] + size[i] / 2.0 < b]
            if len(ids) < 2:
                continue
            p2 = np.zeros(int(max(opos[i] + osize[i] for i in ids)) + 1, dtype=np.int32)
            for i in ids:
                p2[opos[i]:opos[i] + osize[i]] += 1
            r2 = runs_of(p2, min_val=1, merge_gap=0)
            intra += [b0 - a1 for (a0, a1), (b0, b1) in zip(r2, r2[1:])]
        g_inter = statistics.median(inter) / em if inter else 0.5
        g_intra = statistics.median(intra) / em if intra else 0.0
        return g_inter - g_intra

    sv = score(X, Wd, Y, Ht, w)
    sh = score(Y, Ht, X, Wd, h)
    return "v" if sv >= sh - 0.05 else "h"


def layout(ink, vertical, keep_furigana=False):
    """切欄（直排，右到左）或切列（橫排，上到下），用連通塊（字塊）分配，振假名分開。

    1. 連通塊的 max(寬,高) 取 80 百分位當字級 em 的初估。
    2. 「主字塊」（≥ 0.55 em、不太大、不是細長曲線）的外框沿跨行方向投影 → 每一段是一欄的核心；
       間隙小、併起來仍是一字寬的段併回去（「別」的「另」和「刂」）；em 改用段寬的中位數
       （不算特別窄的段），主字塊門檻提高到 0.62 em 再做一次。
    3. 窄（< 0.7 em）、字塊都小、緊貼正常寬度欄振假名那一邊的段（大號標題字的振假名）不算欄。
    4. 每個字塊：碰到框邊的細長曲線、特別大的塊 → 雜訊（泡泡邊線）；中心在某欄核心半寬（≥ 0.5 em）
       ＋0.1 em 內 → 屬於那欄；否則是小字塊（< 0.72 em）、在某欄的振假名那一邊（直排右邊、
       橫排上面）0.85 em 內、行方向有重疊 → 振假名，丟掉；都不是 → 剩下的字塊另外投影成欄
       （例如整欄只有「…っ」的小字；只有一塊又碰到框邊的丟掉）。
    回 (lines, n_furi_blocks, em)；lines 依閱讀順序，每項 {"box": 原圖座標 [x0,y0,x1,y1],
    "mask": 和 ink 同大小、只含這行字塊的 bool 陣列, "width": 跨行方向寬}。
    """
    import cv2
    m = ink if vertical else ink.T          # 轉成「欄」的座標：x＝跨行方向，y＝行方向
    n, lab, st, _ = cv2.connectedComponentsWithStats(m.astype(np.uint8), connectivity=8)
    if n <= 1:
        return [], 0, 0
    X, Y, Wd, Ht = st[1:, 0], st[1:, 1], st[1:, 2], st[1:, 3]
    md = np.maximum(Wd, Ht)
    em = float(np.percentile(md, 80))
    W = m.shape[1]
    fill = st[1:, cv2.CC_STAT_AREA] / np.maximum(1, Wd * Ht)
    for k_pass, lo in enumerate((0.55, 0.62, 0.62)):
        core = (md >= lo * em) & (md <= 3.0 * em) & (Wd <= 1.5 * em) & ~((fill < 0.08) & (md > em))
        prof = np.zeros(W, dtype=np.int32)
        for i in np.nonzero(core)[0]:
            prof[X[i]:X[i] + Wd[i]] += 1
        cores = runs_of(prof, min_val=1, merge_gap=0)
        # 一個字左右分開的部件（「別」的「另」和「刂」）會在投影上斷開：間隙很小、併起來仍是一個字寬 → 併回去
        merged = cores[:1]
        for a, b in cores[1:]:
            if a - merged[-1][1] <= max(1, 0.3 * em) and b - merged[-1][0] <= 1.2 * em:
                merged[-1] = (merged[-1][0], b)
            else:
                merged.append((a, b))
        cores = merged
        if not cores or k_pass == 2:
            break
        # 字級＝欄寬的中位數，但不算特別窄的段（振假名自己成一段時很窄，不能拉低字級；
        # 也不用最大值：某欄和它的振假名在第一輪黏成一段時特別寬）
        ws = [b - a for a, b in cores]
        mw = statistics.median(ws)
        em2 = float(statistics.median([x for x in ws if x >= 0.6 * mw]))
        if abs(em2 - em) < 0.5:
            break
        em = em2
    side = 1 if vertical else -1            # 振假名在哪一邊：直排在右（x 大），橫排在上（轉置後 x 小）
    CX = X + Wd / 2.0
    # 振假名比較大時（標題字的振假名）自己也算主字塊、自成一段：窄（< 0.7 em）、字塊都小（< 0.75 em）、
    # 緊貼在一個正常寬度欄的振假名那一邊 → 這段不算欄
    if not keep_furigana and len(cores) > 1:
        keep_c = []
        for k, (a, b) in enumerate(cores):
            ids = [i for i in np.nonzero(core)[0] if a <= CX[i] < b]
            narrow = (b - a) < 0.7 * em and ids and max(md[i] for i in ids) < 0.75 * em
            host = False
            if narrow:
                for k2, (a2, b2) in enumerate(cores):
                    if k2 == k or (b2 - a2) < 0.8 * em:
                        continue
                    gap = (a - b2) if side > 0 else (a2 - b)
                    if -1 <= gap <= 0.6 * em:
                        host = True
                        break
            if not host:
                keep_c.append((a, b))
        cores = keep_c
    # 每欄的中心＝核心段的中點、半寬＝max(0.5 em, 段寬/2)；段寬超過 1.4 em（被別的東西撐寬）時
    # 改用該欄主字塊中心的中位數、半寬 0.5 em
    centers, halfs = [], []
    for a, b in cores:
        if b - a <= 1.4 * em:
            centers.append((a + b) / 2.0)
            halfs.append(max(0.5 * em, (b - a) / 2.0))
        else:
            ids = [i for i in np.nonzero(core)[0] if a <= CX[i] < b]
            centers.append(float(np.median(CX[ids])) if ids else (a + b) / 2.0)
            halfs.append(0.5 * em)
    owner = np.full(n - 1, -2, dtype=np.int32)   # -2 未分配、-1 振假名、-3 雜訊、k 第 k 欄
    big = md > 1.6 * em
    Hm, Wm = m.shape
    touch = (X == 0) | (Y == 0) | (X + Wd >= Wm) | (Y + Ht >= Hm)
    fill = st[1:, cv2.CC_STAT_AREA] / np.maximum(1, Wd * Ht)
    for i in range(n - 1):
        if (big[i] and Wd[i] > 1.3 * em) or (touch[i] and fill[i] < 0.1 and md[i] >= 0.8 * em) \
                or (fill[i] < 0.1 and md[i] >= 1.0 * em):
            owner[i] = -3                       # 泡泡邊線、背景的細線（又長又稀疏）、塗黑的大塊
            continue
        dist = [abs(CX[i] - c) - hw for c, hw in zip(centers, halfs)]
        if dist and min(dist) <= 0.1 * em:
            owner[i] = int(np.argmin(dist))
            continue
        if md[i] >= 0.72 * em or keep_furigana:
            continue
        for k, (c, hw) in enumerate(zip(centers, halfs)):
            off = (CX[i] - c) * side - hw
            if 0.0 < off <= 0.85 * em:
                mem = [j for j in np.nonzero(core)[0] if abs(CX[j] - c) <= 0.6 * em]
                y0 = min(Y[j] for j in mem) - 0.6 * em if mem else -1e9
                y1 = max(Y[j] + Ht[j] for j in mem) + 0.6 * em if mem else 1e9
                if Y[i] < y1 and Y[i] + Ht[i] > y0:
                    owner[i] = -1
                    break
    groups = {k: list(np.nonzero(owner == k)[0]) for k in range(len(cores))}
    # 剩下的字塊另外成欄（例如整欄只有「…っ」的小字）；太大或太小的丟掉
    left = [i for i in np.nonzero(owner == -2)[0] if md[i] <= 1.5 * em]
    if len(left):
        prof = np.zeros(W, dtype=np.int32)
        for i in left:
            prof[X[i]:X[i] + Wd[i]] += 1
        for a, b in runs_of(prof, min_val=1, merge_gap=0):
            ids = [i for i in left if a <= CX[i] < b]
            if not ids or (len(ids) == 1 and touch[ids[0]]):
                continue                        # 只有一塊、又碰到框邊：多半是泡泡尾巴
            ext = max(Y[i] + Ht[i] for i in ids) - min(Y[i] for i in ids)
            if ext >= 0.45 * em and max(md[i] for i in ids) >= 0.2 * em:
                groups[len(groups)] = ids
    lines = []
    for k, ids in groups.items():
        if not ids:
            continue
        ids = np.array(ids)
        x0, x1 = int(X[ids].min()), int((X[ids] + Wd[ids]).max())
        y0, y1 = int(Y[ids].min()), int((Y[ids] + Ht[ids]).max())
        mask = np.isin(lab, ids + 1)
        if vertical:
            lines.append({"box": [x0, y0, x1, y1], "mask": mask, "width": x1 - x0, "c": (x0 + x1) / 2.0})
        else:
            lines.append({"box": [y0, x0, y1, x1], "mask": mask.T, "width": x1 - x0, "c": (x0 + x1) / 2.0})
    lines.sort(key=(lambda l: -l["c"]) if vertical else (lambda l: l["c"]))
    return lines, int((owner == -1).sum()), em


def line_gray(gray_n, ink, line, box):
    """這行的灰階裁圖，別行（含振假名）的字塊塗白。"""
    x0, y0, x1, y1 = box
    g = gray_n[y0:y1, x0:x1].copy()
    other = ink[y0:y1, x0:x1] & ~line["mask"][y0:y1, x0:x1]
    if other.any():
        import cv2
        other = cv2.dilate(other.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
        other &= ~line["mask"][y0:y1, x0:x1]
        g[other] = 255
    return g


def split_chars(ink_col, cw_ref=None, pitch_range=(0.88, 1.3)):
    """把一欄（ink_col：欄的墨跡，高×欄寬）切成一個個字格 [(y0, y1)]。

    直排印刷字是等距排的：每個字格（含字前後的空白）高度大約一樣（≈ 字級）。
    候選切點＝水平投影空白的中點；用 DP 選切點，讓每格高度最接近字距 p；
    p 在 cw（本欄欄寬與 cw_ref＝這塊各欄寬中位數取大者，≈ 字級）× pitch_range 之間試，取平均代價最小的
    （p 離 1.05×cw 越遠多一點代價；只用本欄欄寬的話，整欄都是窄假名時會把「…」切碎）。
    連續的小點三個一組當一個字（縱的「…」）；大於 0.8 字的空白當硬邊界，兩邊分開切。
    沒有空白的長段（字黏在一起）再加上投影最小值的位置當候選切點（多付一點代價）。
    """
    h, cw = ink_col.shape
    cw = max(cw, cw_ref or 0)
    prof = ink_col.sum(axis=1)
    segs = runs_of(prof, min_val=1, merge_gap=0)
    if not segs:
        return []
    # 很大的空白（> 0.8 字）當硬邊界，兩邊各自切（欄尾的雜點、詞組間的空格不會把字距算歪）
    chunks = [[segs[0]]]
    for sg in segs[1:]:
        if sg[0] - chunks[-1][-1][1] > 0.8 * cw:
            chunks.append([sg])
        else:
            chunks[-1].append(sg)
    if len(chunks) > 1:
        out = []
        for ch in chunks:
            a0, a1 = ch[0][0], ch[-1][1]
            sub = np.zeros_like(ink_col)
            sub[a0:a1] = ink_col[a0:a1]
            sp = sub.sum(axis=1)
            out += _split_chunk(sub, sp, runs_of(sp, min_val=1, merge_gap=0), cw, pitch_range)
        return out
    return _split_chunk(ink_col, prof, segs, cw, pitch_range)


def _split_chunk(ink_col, prof, segs, cw, pitch_range):
    top, bot = segs[0][0], segs[-1][1]
    # 縱的「…」是三個小點：連續的小點三個一組當一個字，組內不切
    def dotlike(a0, a1):
        xs = np.nonzero(ink_col[a0:a1].any(axis=0))[0]
        return (a1 - a0) < 0.3 * cw and len(xs) > 0 and (xs[-1] - xs[0] + 1) < 0.3 * cw
    dots = [dotlike(a0, a1) for a0, a1 in segs]
    # 候選切點：(位置, 額外代價)
    cands = [(top, 0.0)]
    run = 1
    for k, ((a0, a1), (b0, b1)) in enumerate(zip(segs, segs[1:])):
        if dots[k] and dots[k + 1] and b0 - a1 < 0.6 * cw:
            if run % 3 != 0:
                run += 1
                continue
            run += 1
        else:
            run = 1
        cands.append(((a1 + b0) / 2.0, 0.0))
    cands.append((bot, 0.0))
    # 黏在一起的長段：在投影低點加候選切點
    extra = []
    for a0, a1 in segs:
        if a1 - a0 > 1.25 * cw:
            n = max(2, int(round((a1 - a0) / cw)))
            for k in range(1, n):
                c = a0 + k * (a1 - a0) / n
                lo, hi = int(max(a0 + 1, c - 0.25 * cw)), int(min(a1 - 1, c + 0.25 * cw))
                if hi > lo:
                    y = lo + int(np.argmin(prof[lo:hi]))
                    extra.append((float(y), 0.3))
    cands = sorted(cands + extra)
    pos = [c[0] for c in cands]
    pen = [c[1] for c in cands]
    best = None
    for f in np.linspace(pitch_range[0], pitch_range[1], 14):
        p = cw * f
        n = len(pos)
        cost = [math.inf] * n
        prev = [-1] * n
        cnt = [0] * n
        cost[0] = 0.0
        for j in range(1, n):
            for i in range(j - 1, -1, -1):
                d = pos[j] - pos[i]
                if d > 2.6 * p:
                    break
                # 頭尾兩格少了半個字間空白，放寬一點
                edge = (i == 0) + (j == n - 1)
                dd = d + edge * 0.06 * p
                c = cost[i] + ((dd - p) / p) ** 2 + pen[j]
                if c < cost[j]:
                    cost[j], prev[j], cnt[j] = c, i, cnt[i] + 1
        if cost[-1] == math.inf:
            continue
        score = cost[-1] / max(1, cnt[-1]) + 0.05 * ((f - 1.05) / 0.25) ** 2
        if best is None or score < best[0]:
            best = (score, prev[:], p)
    if best is None:
        return [(top, bot)]
    _, prev, _ = best
    idx = [len(pos) - 1]
    while prev[idx[-1]] > 0:
        idx.append(prev[idx[-1]])
    idx.append(0)
    idx.reverse()
    cells = []
    for i, j in zip(idx, idx[1:]):
        y0, y1 = int(math.floor(pos[i])), int(math.ceil(pos[j]))
        if y1 > y0:
            cells.append((y0, y1))
    return cells


def glyph_bbox(ink):
    ys, xs = np.nonzero(ink)
    if len(ys) == 0:
        return None
    return int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1


def should_rotate(ink_cell, S=None):
    """直排專用的標點（ー、〜、縱的…）在橫排要轉 90 度；「！」（長條＋下面的點）不轉。"""
    bb = glyph_bbox(ink_cell)
    if bb is None:
        return False
    x0, y0, x1, y1 = bb
    gw, gh = x1 - x0, y1 - y0
    cw = S or ink_cell.shape[1]
    # 縱的「ー」「〜」「…」又細又長；「く」「し」「り」也偏窄，所以門檻要嚴
    if gh < 3.0 * gw or gw > 0.36 * cw or gh < 0.45 * cw:
        return False
    pieces = runs_of(ink_cell[y0:y1, x0:x1].sum(axis=1), min_val=1, merge_gap=0)
    if len(pieces) == 1:
        return True
    hs = [b - a for a, b in pieces]
    return max(hs) < 0.35 * gh


def dots_only(mask_line, vertical):
    """整行只有一排同樣大小的小圓點（「…」「……」）→ 回點數，否則 0。

    單獨一塊只有刪節號時字級估不出來（em 就是點的大小），所以不靠 em：
    每塊都近似正方、填滿度高、彼此大小差不多，沿行方向彼此分開（間距 ≥ 0.25 個點）。
    """
    import cv2
    n, _, st, _ = cv2.connectedComponentsWithStats(mask_line.astype(np.uint8), connectivity=8)
    if n - 1 < 2:
        return 0
    w, h, area = st[1:, 2], st[1:, 3], st[1:, 4]
    md = np.maximum(w, h)
    if np.any(np.maximum(w, h) > 1.7 * np.minimum(w, h) + 1) or np.any(area < 0.45 * w * h):
        return 0
    if md.max() > 1.6 * md.min() + 1:
        return 0
    pos = np.sort(st[1:, 1] if vertical else st[1:, 0])
    gaps = np.diff(pos) - md.max()
    if np.any(gaps < max(1, 0.25 * md.max())):
        return 0
    return n - 1


def build_hline(g_line, m_line, cells, S, cell_gap=0.12, pad=0.2, clean=False, smart_place=True,
                small_scale=1.0):
    """把一欄的字格由上到下橫著排成一張行圖（白底黑字的灰階）。

    g_line／m_line：這一欄的灰階裁圖（字深色、別欄已塗白）與字塊遮罩；cells：欄內的字格 [(y0, y1)]。
    clean=True 時改用遮罩畫純黑白。每個字放進 S×S 的格（S≈字級），字格間隔 cell_gap×S，四周留 pad×S。
    smart_place：小字（小假名、、。）靠下放（橫排的習慣），其餘置中；small_scale：小字再縮放的倍數
    （直排的小假名在格子裡偏右上、本身就不太小，橫過來後辨識常把「っ」讀成「つ」）。
    """
    gap = int(round(cell_gap * S))
    P = int(round(pad * S))
    tiles = []
    for y0, y1 in cells:
        ic = m_line[y0:y1]
        bb = glyph_bbox(ic)
        if bb is None:
            continue
        x0, gy0, x1, gy1 = bb
        if clean:
            g = np.where(ic[gy0:gy1, x0:x1], 0, 255).astype(np.uint8)
        else:
            g = g_line[y0 + gy0:y0 + gy1, x0:x1]
        if should_rotate(ic, S):
            g = np.rot90(g, 1)  # 逆時針：縱的長音／波浪／刪節號變橫的
        gh, gw = g.shape
        if smart_place and small_scale != 1.0 and 0.35 * S <= max(gh, gw) < 0.7 * S:
            import cv2
            g = cv2.resize(np.ascontiguousarray(g), (max(1, int(round(gw * small_scale))),
                                                     max(1, int(round(gh * small_scale)))),
                           interpolation=cv2.INTER_AREA)
            gh, gw = g.shape
        T = max(S, gh, gw)
        tile = np.full((T, T), 255, dtype=np.uint8)
        ox = (T - gw) // 2
        oy = (T - gh) // 2
        if smart_place and gh < 0.7 * S * small_scale and gw < 0.7 * S * small_scale:
            oy = T - gh - max(1, int(0.08 * T))     # 靠下
            if gh < 0.35 * S and gw < 0.35 * S:
                ox = max(1, int(0.1 * T))            # 、。靠左下
        tile[oy:oy + gh, ox:ox + gw] = g
        tiles.append(tile)
    if not tiles:
        return None
    H = max(t.shape[0] for t in tiles)
    W = sum(t.shape[1] for t in tiles) + gap * (len(tiles) - 1)
    canvas = np.full((H + 2 * P, W + 2 * P), 255, dtype=np.uint8)
    x = P
    for t in tiles:
        oy = P + (H - t.shape[0]) // 2
        canvas[oy:oy + t.shape[0], x:x + t.shape[1]] = t
        x += t.shape[1] + gap
    return canvas


def normalize_gray(gray, inverted):
    """字深色、底淺色。"""
    return (255 - gray) if inverted else gray


def pad_img(g, frac):
    P = max(2, int(round(frac * min(g.shape[:2]))))
    return np.pad(g, ((P, P), (P, P)), constant_values=255)


# ---------------------------------------------------------------- 辨識器

class Recognizer:
    """RapidOCR 讀字。method：a（完整流程）／b（切欄轉 90 度）／c（切欄切字排成橫行）／bc（兩者取信心高的）。"""

    def __init__(self, method="b", rec="v6-medium", det="v6-small", cls="v4",
                 model_dir=DEFAULT_MODEL_DIR, dir_mode="auto", cell_gap=0.12, pad=0.2,
                 clean=False, rot="ccw", keep_furigana=False, target_h=0, threads=-1,
                 batch=6, smart_place=True, small_scale=1.0, b_pad=0.15):
        self.method = method
        self.rec_key, self.det_key, self.cls_key = rec, det, cls
        self.model_dir = model_dir
        self.dir_mode = dir_mode
        self.cell_gap, self.pad, self.clean = cell_gap, pad, clean
        self.rot = rot
        self.keep_furigana = keep_furigana
        self.target_h = target_h
        self.threads = threads
        self.batch = batch
        self.smart_place = smart_place
        self.small_scale = small_scale
        self.b_pad = b_pad
        self.cudnn_search = "HEURISTIC"
        self.engine = None
        self.rec = None
        self.stats = {"blocks": 0, "dirGuess": {}, "furiLines": 0, "mainLines": 0}
        from rapidocr._version import __version__ as rv
        self.name = f"RapidOCR {rv} + {REC_MODELS[rec][0].replace('.onnx', '')} (method {method})"

    def describe(self):
        return {"method": self.method, "rec": self.rec_key, "det": self.det_key if self.method == "a" else None,
                "cls": self.cls_key if self.method == "a" else None, "dirMode": self.dir_mode,
                "cellGap": self.cell_gap, "pad": self.pad, "clean": self.clean, "rot": self.rot,
                "keepFurigana": self.keep_furigana, "targetH": self.target_h, "threads": self.threads,
                "batch": self.batch, "smartPlace": self.smart_place, "smallScale": self.small_scale,
                "bPad": self.b_pad}

    def load(self, device, args=None):
        from rapidocr import RapidOCR, OCRVersion, ModelType
        rf, rv, rl, rt = REC_MODELS[self.rec_key]
        df, dv, dl, dt = DET_MODELS[self.det_key]
        cf, cv, cl, ct = CLS_MODELS[self.cls_key]
        md = self.model_dir
        params = {
            "Global.log_level": "warning",
            "Global.model_root_dir": md,
            "Rec.model_path": os.path.join(md, rf), "Rec.ocr_version": OCRVersion(rv), "Rec.lang_type": rl,
            "Rec.model_type": ModelType(rt), "Rec.rec_batch_num": self.batch,
            "Det.model_path": os.path.join(md, df), "Det.ocr_version": OCRVersion(dv), "Det.lang_type": dl,
            "Det.model_type": ModelType(dt),
            "Cls.model_path": os.path.join(md, cf), "Cls.ocr_version": OCRVersion(cv), "Cls.lang_type": cl,
            "Cls.model_type": ModelType(ct),
            "EngineConfig.onnxruntime.intra_op_num_threads": self.threads,
        }
        if device == "cuda":
            import onnxruntime as ort
            if hasattr(ort, "preload_dlls"):
                ort.preload_dlls()   # onnxruntime-gpu[cuda,cudnn] 裝的 nvidia-* wheel 裡的 DLL
            params["EngineConfig.onnxruntime.use_cuda"] = True
            # 行圖寬度每次不同；預設 EXHAUSTIVE 每遇到新形狀就重找 cuDNN 演算法（一次數百毫秒）
            params["EngineConfig.onnxruntime.cuda_ep_cfg.cudnn_conv_algo_search"] = self.cudnn_search
        elif device == "dml":
            params["EngineConfig.onnxruntime.use_dml"] = True
        for p in (params["Rec.model_path"], params["Det.model_path"], params["Cls.model_path"]):
            if not os.path.isfile(p):
                raise FileNotFoundError(p)
        self.engine = RapidOCR(params=params)
        # 3.10 起模型是第一次用到才載入；這裡主動載入，載入時間才算在 load 裡
        self.rec = self.engine._load_rec_model()
        if self.method == "a":
            self.engine._load_det_model()
            self.engine._load_cls_model()
        self.providers = self.rec.session.session.get_providers()

    # -- 小工具
    def _rec(self, imgs):
        """只跑辨識。imgs：灰階或 RGB 的 ndarray 清單 → [(text, score)]。"""
        if not imgs:
            return []
        from rapidocr.ch_ppocr_rec.typings import TextRecInput
        rgb = []
        for g in imgs:
            if g.ndim == 2:
                g = np.stack([g] * 3, axis=-1)
            if self.target_h and g.shape[0] != self.target_h:
                import cv2
                s = self.target_h / g.shape[0]
                g = cv2.resize(g, (max(1, int(round(g.shape[1] * s))), self.target_h),
                               interpolation=cv2.INTER_AREA if s < 1 else cv2.INTER_CUBIC)
            rgb.append(np.ascontiguousarray(g))
        out = self.rec(TextRecInput(img=rgb))
        return [(t, float(s)) for t, s in zip(out.txts, out.scores)]

    def _dir(self, ink, block):
        if self.dir_mode == "block" and block and block.get("dir") in ("v", "h"):
            return block["dir"]
        return guess_dir(ink)

    # -- 主介面
    def read(self, crop, block=None):
        crop = crop.convert("RGB")
        gray = to_gray(crop)
        ink, inv = ink_mask(gray)
        d = self._dir(ink, block)
        self.stats["blocks"] += 1
        self.stats["dirGuess"][d] = self.stats["dirGuess"].get(d, 0) + 1
        if self.method == "a":
            return self._read_full(crop, ink, d)
        return self._read_split(gray, ink, inv, d)

    def _line_images(self, gray, ink, inv, d, kind=None):
        """切行並做出要送辨識的行圖。回 (imgs, boxes, n_furi)。

        kind：直排的做法（"b" 轉 90 度／"c" 切字排成橫行）；None＝self.method。
        imgs 的元素是行圖（ndarray）；整行只有一排小點時直接給字串「…」（每三點一個），不送辨識——
        辨識模型看到一排點常讀成亂碼（v6 會讀成「BEGGSSEED」之類）。
        """
        kind = kind or self.method
        vertical = d == "v"
        gray_n = normalize_gray(gray, inv)
        lines, n_furi, em = layout(ink, vertical, self.keep_furigana)
        widths = [l["width"] for l in lines]
        S = int(round(statistics.median(widths))) if widths else 0
        imgs, boxes = [], []
        for l in lines:
            x0, y0, x1, y1 = l["box"]
            g = line_gray(gray_n, ink, l, l["box"])
            mk = l["mask"][y0:y1, x0:x1]
            if self.clean:
                g = np.where(mk, 0, 255).astype(np.uint8)
            nd = dots_only(mk, vertical)
            if nd:
                imgs.append("…" * max(1, int(round(nd / 3))))
                boxes.append(l["box"])
                continue
            if vertical and kind == "b":
                img = pad_img(np.rot90(g, 1 if self.rot == "ccw" else -1), self.b_pad)
            elif vertical:
                cells = split_chars(mk, S)
                img = build_hline(g, mk, cells, max(S, x1 - x0), self.cell_gap, self.pad,
                                  self.clean, self.smart_place, self.small_scale)
            else:
                img = pad_img(g, 0.2)
            if img is None:
                continue
            imgs.append(img)
            boxes.append(l["box"])
        return imgs, boxes, n_furi

    def _rec_lines(self, imgs):
        res = iter(self._rec([im for im in imgs if not isinstance(im, str)]))
        return [(im, 1.0) if isinstance(im, str) else next(res) for im in imgs]

    def _read_split(self, gray, ink, inv, d):
        if self.method == "bc" and d == "v":
            # 同一份切欄做出 b、c 兩種行圖，每欄取辨識信心高的那個
            imgs_b, boxes, n_furi = self._line_images(gray, ink, inv, d, "b")
            imgs_c, boxes_c, _ = self._line_images(gray, ink, inv, d, "c")
            rb = dict(zip(map(tuple, boxes), self._rec_lines(imgs_b)))
            rc = dict(zip(map(tuple, boxes_c), self._rec_lines(imgs_c)))
            res = []
            for bx in boxes:
                cand = [r for r in (rb.get(tuple(bx)), rc.get(tuple(bx))) if r is not None]
                res.append(max(cand, key=lambda r: r[1]))
            self.stats["pickC"] = self.stats.get("pickC", 0) + sum(
                1 for bx, r in zip(boxes, res) if rc.get(tuple(bx)) is r and rb.get(tuple(bx)) is not r)
        else:
            imgs, boxes, n_furi = self._line_images(gray, ink, inv, d, "b" if self.method == "bc" else None)
            res = self._rec_lines(imgs)
        self.stats["furiLines"] += n_furi
        self.stats["mainLines"] += len(boxes)
        lines = [{"box": bx, "text": t, "score": round(s, 4)} for bx, (t, s) in zip(boxes, res)]
        text = "".join(l["text"] for l in lines)
        return {"text": text, "raw": "|".join(l["text"] for l in lines), "lines": lines, "dir": d,
                "furiBlobs": n_furi, "conf": block_conf(lines)}

    def _read_full(self, crop, ink, d):
        a = np.asarray(crop)
        # 四周補白邊，偵測比較不會切到邊上的字
        P = max(8, int(0.15 * min(a.shape[:2])))
        a = np.pad(a, ((P, P), (P, P), (0, 0)), constant_values=255)
        out = self.engine(a, use_det=True, use_cls=True, use_rec=True)
        boxes = getattr(out, "boxes", None)
        txts = getattr(out, "txts", None)
        if boxes is None or txts is None or len(txts) == 0:
            return {"text": "", "raw": "", "lines": [], "dir": d, "conf": None}
        items = []
        for bx, t, s in zip(boxes, txts, out.scores):
            xs, ys = [float(p[0]) - P for p in bx], [float(p[1]) - P for p in bx]
            items.append({"box": [round(min(xs), 1), round(min(ys), 1), round(max(xs), 1), round(max(ys), 1)],
                          "text": t, "score": round(float(s), 4)})
        raw_items = order_lines(items, d == "v")
        kept = raw_items if self.keep_furigana else drop_furigana_boxes(raw_items, d == "v")
        self.stats["furiLines"] += len(raw_items) - len(kept)
        self.stats["mainLines"] += len(kept)
        return {"text": "".join(i["text"] for i in kept), "raw": "|".join(i["text"] for i in raw_items),
                "lines": kept, "dir": d, "conf": block_conf(kept)}


def block_conf(lines):
    """塊的信心＝各行辨識分數（PP-OCR CTC 解碼的每字最大機率平均）依該行字數加權平均；
    整行只有刪節號、不送辨識的行分數記 1.0 一樣算。沒有任何字 → None。"""
    num = den = 0.0
    for l in lines:
        n = len(l.get("text") or "")
        if n:
            num += float(l["score"]) * n
            den += n
    return round(num / den, 4) if den else None


def order_lines(items, vertical):
    """直排：右欄先、欄內上到下；橫排：上列先、列內左到右。分欄門檻＝框寬（高）中位數的一半。"""
    if not items:
        return []
    if vertical:
        thr = statistics.median([i["box"][2] - i["box"][0] for i in items]) / 2
        key_main = lambda i: -(i["box"][0] + i["box"][2]) / 2
        key_sub = lambda i: (i["box"][1] + i["box"][3]) / 2
    else:
        thr = statistics.median([i["box"][3] - i["box"][1] for i in items]) / 2
        key_main = lambda i: (i["box"][1] + i["box"][3]) / 2
        key_sub = lambda i: (i["box"][0] + i["box"][2]) / 2
    rest = sorted(items, key=key_main)
    out = []
    while rest:
        first = rest[0]
        grp = [i for i in rest if abs(key_main(i) - key_main(first)) < thr]
        rest = [i for i in rest if i not in grp]
        out += sorted(grp, key=key_sub)
    return out


def drop_furigana_boxes(items, vertical):
    """完整流程回來的行框：比主行窄很多、緊貼主行右邊（橫排是上方）的當振假名丟掉。"""
    if len(items) < 2:
        return items
    k = (lambda b: b[2] - b[0]) if vertical else (lambda b: b[3] - b[1])
    widths = [k(i["box"]) for i in items]
    wmax = max(widths)
    med = statistics.median([w for w in widths if w >= 0.6 * wmax])
    keep = []
    for i in items:
        b = i["box"]
        if k(b) < FURI_RATIO * med:
            near = False
            for j in items:
                c = j["box"]
                if j is i or k(c) < FURI_RATIO * med:
                    continue
                if vertical:
                    gap = b[0] - c[2]
                    overlap = min(b[3], c[3]) - max(b[1], c[1])
                else:
                    gap = c[1] - b[3]
                    overlap = min(b[2], c[2]) - max(b[0], c[0])
                if -0.3 * med <= gap <= FURI_GAP * med and overlap > 0:
                    near = True
                    break
            if near:
                continue
        keep.append(i)
    return keep


# ---------------------------------------------------------------- 接 ocrkit 共用骨架

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ocrkit  # noqa: E402


def gpu_dedicated_mb():
    """這個行程目前佔的顯存（Windows「GPU Process Memory」效能計數器；WDDM 下 nvidia-smi 查不到單一行程）。"""
    import subprocess
    cmd = ("(Get-Counter -ErrorAction SilentlyContinue '\\GPU Process Memory(pid_%d_*)\\Dedicated Usage')"
           ".CounterSamples | Measure-Object -Property CookedValue -Sum | ForEach-Object { $_.Sum }") % os.getpid()
    try:
        out = subprocess.run(["powershell", "-NoProfile", "-Command", cmd], capture_output=True, text=True,
                             timeout=60).stdout.strip()
        return round(float(out) / 2 ** 20, 1) if out else None
    except Exception:
        return None


class RapidRecognizer:
    """ocrkit 用的外殼：參數從骨架的 argparse 結果拿，讀字交給 Recognizer。"""
    model_subdir = "p33-rapidocr"
    packages = ["rapidocr", "onnxruntime", "onnxruntime-gpu", "opencv-python", "opencv-python-headless", "psutil"]
    name = "RapidOCR"

    def imports(self, args):
        import cv2  # noqa: F401
        import rapidocr  # noqa: F401
        import onnxruntime  # noqa: F401

    def load(self, device, args):
        import onnxruntime as ort
        self.args = args
        self.device = device
        self.r = Recognizer(method=args.method, rec=args.rec, det=args.det, cls=args.cls, model_dir=args.model_dir,
                            dir_mode=args.dir_mode, cell_gap=args.cell_gap, pad=args.c_pad, clean=args.clean,
                            rot=args.rot, keep_furigana=args.keep_furigana, target_h=args.target_h,
                            threads=args.threads, batch=args.rec_batch, smart_place=not args.no_smart_place,
                            small_scale=args.small_scale, b_pad=args.b_pad)
        self.r.cudnn_search = args.cudnn_search
        self.r.load(device, args)
        self.name = self.r.name
        self.ort_version = ort.__version__
        if args.dump:
            os.makedirs(args.dump, exist_ok=True)

    def read(self, crop, block):
        res = self.r.read(crop, block)
        if self.args.dump and self.r.method != "a":
            dump_block(self.args.dump, "b", block, crop, self.r)
        return res

    def run_note(self):
        return "config=" + json.dumps(self.r.describe(), ensure_ascii=False)

    def info(self):
        thr = self.args.threads
        return {
            "config": self.r.describe(), "providers": self.r.providers, "onnxruntime": self.ort_version,
            "intraOpThreads": thr if thr > 0 else f"預設（{os.cpu_count()} 邏輯核）",
            "modelBytes": os.path.getsize(os.path.join(self.r.model_dir, REC_MODELS[self.r.rec_key][0])),
            "modelFile": REC_MODELS[self.r.rec_key][0],
            "stats": self.r.stats,
            "statsNote": "stats 含骨架暖機那一頁",
            "gpuDedicatedMB": gpu_dedicated_mb() if self.device != "cpu" else None,
            "confNote": "conf＝各行辨識分數（CTC 每字最大機率的平均）依該行字數加權平均；沒有字＝null",
        }


def extra_args(ap):
    ap.add_argument("--method", choices=["a", "b", "c", "bc"], default="b",
                    help="bc：b、c 都做，每欄取辨識信心高的")
    ap.add_argument("--rec", choices=sorted(REC_MODELS), default="v6-medium")
    ap.add_argument("--det", choices=sorted(DET_MODELS), default="v6-small")
    ap.add_argument("--cls", choices=sorted(CLS_MODELS), default="v4")
    ap.add_argument("--threads", type=int, default=-1, help="onnxruntime intra_op 執行緒數（-1＝預設）")
    ap.add_argument("--rec-batch", type=int, default=6, help="辨識的 batch 大小（舊版叫 --batch）")
    ap.add_argument("--dir-mode", choices=["auto", "block"], default="auto",
                    help="auto：長寬比＋投影判斷；block：用輸入塊的 dir（參考答案才有）")
    ap.add_argument("--cell-gap", type=float, default=0.12, help="c：字格間隔（欄寬的倍數）")
    ap.add_argument("--c-pad", type=float, default=0.2, help="c：行圖四周留白（欄寬的倍數；舊版叫 --pad）")
    ap.add_argument("--clean", action="store_true", help="c／橫排：用二值化後的純黑白圖")
    ap.add_argument("--no-smart-place", action="store_true", help="c：小字不靠下，一律置中")
    ap.add_argument("--small-scale", type=float, default=1.0, help="c：小字（小假名）再縮放的倍數")
    ap.add_argument("--rot", choices=["ccw", "cw"], default="ccw", help="b：欄的轉向")
    ap.add_argument("--b-pad", type=float, default=0.15, help="b：轉向後的行圖四周留白（短邊的倍數）")
    ap.add_argument("--target-h", type=int, default=0, help="送辨識前把行圖縮放到這個高度（0＝不縮放）")
    ap.add_argument("--keep-furigana", action="store_true", help="不丟振假名（對照用）")
    ap.add_argument("--dump", help="把每塊的行圖存到這個資料夾（檢查前處理用；檔名用塊 id，不分頁，建議配 --pages）")
    ap.add_argument("--cudnn-search", choices=["EXHAUSTIVE", "HEURISTIC", "DEFAULT"], default="HEURISTIC",
                    help="cuda：cuDNN 卷積演算法的找法")


def main():
    return ocrkit.main(RapidRecognizer, extra_args=extra_args, description="RapidOCR 讀字試驗（P3-3）")


def dump_block(dump_dir, pid, b, crop, r):
    """存這塊的原裁圖、行與振假名標記圖、送進辨識的行圖（重算一次前處理，不影響計時）。"""
    from PIL import Image
    gray = to_gray(crop)
    ink, inv = ink_mask(gray)
    d = r._dir(ink, b)
    tag = f"{pid}_{b['id']}"
    crop.save(os.path.join(dump_dir, tag + "_0crop.png"))
    imgs, boxes, _ = r._line_images(gray, ink, inv, d, "b" if r.method == "bc" else None)
    for k, img in enumerate(imgs):
        if isinstance(img, str):
            continue
        Image.fromarray(np.ascontiguousarray(img)).save(os.path.join(dump_dir, f"{tag}_{k + 1}{d}.png"))
    # 標記圖：每行的字塊綠色、沒分到任何行的字塊（振假名、雜點）紅色
    lines, _, _ = layout(ink, d == "v", r.keep_furigana)
    vis = np.stack([normalize_gray(gray, inv)] * 3, axis=-1).astype(np.int32)
    used = np.zeros_like(ink)
    for l in lines:
        used |= l["mask"]
    vis[used] = [0, 150, 0]
    vis[ink & ~used] = [220, 0, 0]
    Image.fromarray(vis.astype(np.uint8)).save(os.path.join(dump_dir, tag + "_0lines.png"))


ENV_NOTES = r"""
環境重建（Windows、Python 3.13；venv 與模型都在 repo 外）：
  python -m venv C:\Work\SideProject\yakuru-image-samples\manga-local-venv-ocr-rapid
  ...\Scripts\python.exe -m pip install rapidocr==3.10.1 onnxruntime==1.32.0 psutil
  GPU（NVIDIA）另建 ...-gpu：pip install rapidocr==3.10.1 "onnxruntime-gpu[cuda,cudnn]==1.32.0" psutil，跑時 --device cuda
  DirectML 另建 ...-dml：pip install rapidocr==3.10.1 onnxruntime-directml==1.24.4 psutil，跑時 --device dml
模型（RapidOCR default_models.yaml v3.10.0 的 ModelScope 網址，sha256 與 yaml 相同）放
  C:\Work\SideProject\yakuru-image-samples\manga-local-models\p33-rapidocr\
  https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/onnx/<下列路徑>
  PP-OCRv6/det/PP-OCRv6_det_small.onnx                     9929594  090f04abcd9d9a7498bc4ebf677e4cb9bdce1fe4197ddb7e529f1ef44e1ff94f
  PP-OCRv6/rec/PP-OCRv6_rec_small.onnx                    21234383  6f327246b50388f3c176ae304bd95767ea6dc0c9ae92153ef8cbe210b3c14884
  PP-OCRv6/rec/PP-OCRv6_rec_medium.onnx                   76629984  eef444829dbbe18d7fea59a3f6eb75647518d2b3a9568d27c92e42940204894b
  PP-OCRv5/rec/ch_PP-OCRv5_rec_mobile.onnx                16631306  5825fc7ebf84ae7a412be049820b4d86d77620f204a041697b0494669b1742c5
  PP-OCRv5/rec/ch_PP-OCRv5_rec_server.onnx                84577022  e09385400eaaaef34ceff54aeb7c4f0f1fe014c27fa8b9905d4709b65746562a
  PP-OCRv4/rec/japan_PP-OCRv4_rec_mobile.onnx              9753335  e1075a67dba758ecfc7ebc78a10ae61c95ac8fb66a9c86fab5541e33f085cb7a
  PP-OCRv5/det/ch_PP-OCRv5_det_mobile.onnx                 4819576  4d97c44a20d30a81aad087d6a396b08f786c4635742afc391f6621f5c6ae78ae
  PP-OCRv4/cls/ch_ppocr_mobile_v2.0_cls_mobile.onnx         585532  e47acedf663230f8863ff1ab0e64dd2d82b838fceb5957146dab185a89d6215c
  PP-OCRv5/cls/ch_PP-LCNet_x0_25_textline_ori_cls_mobile.onnx 1018508 54379ae5174d026780215fc748a7f31910dee36818e63d49e17dc598ecc82df7
辨識模型的字典內嵌在 ONNX 的 metadata（character），不另外下載。
"""

if __name__ == "__main__":
    main()
