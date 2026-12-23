#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""masks.py：每個 target 做六種擦字遮罩（box／boxpad／tight／ink／ink2／ctd），同頁取聯集；另挑合成洞的位置。

遮罩一律是 bool、和原圖同尺寸（True＝要補）。六種（找字框＝--det 來源的框）：
  box  ：找字框直接當長方形。
  boxpad：找字框固定外擴 max(4, round(0.15·f)) px（ctd 框貼字，box 可能蓋不住描邊與反鋸齒；首選來源用同值以便對照）。
  tight：ink_core（下面）的外接長方形，再外擴 max(4, round(0.15·f)) px，夾在框外擴 m 的範圍內；
         ink_core 是空的就退回 box。
  ink  ：像素級字遮罩＝ink_core 外擴 max(3, round(0.1·f))（上限 8）px，再視邊界顏色最多多擴 3×2px（見下），
         夾在框外擴 m 的範圍內。
  ink2 ：第二輪加的「只蓋筆畫（含標音與白邊）」，見 ink2_core（視窗＝框外擴 max(m, round(0.5f))，
         限在別塊找字框外）。第一輪 ink 會漏標音小字、刪節號（小元件離大字太遠被當網點丟掉）和白邊。
  ctd  ：raw/ctd-cuda/mask/<id>.png（comic-text-detector 的 mask_refined，GPL 來源只當比對）
         限制在框外擴 8 px 內，再外擴 3 px。
f＝估計字級（targets.py），m＝max(4, round(0.25·f))。

ink_core（寬鬆授權下自己做的字遮罩，沒用任何模型）：
  在「框外擴 m」的視窗裡做三個候選前景，各自清理後挑一個：
    c1 bgdist：視窗最外 2px 一圈的 Lab 中位數當底色；影像先 σ=1.2 高斯模糊（把網點抹成灰）再算
               每個像素到底色的 Lab 距離，Otsu（下限 30）以上＝前景。黑字、白字、彩色字、帶描邊的字都會亮。
    c2 dark  ：灰階 Otsu 以下（黑字）。
    c3 light ：灰階 Otsu 以上（白字）。
  清理：8 連通元件；碰到視窗邊（背景會碰、字通常不碰——找字框偏鬆）的丟掉；落在框內的像素 < 60% 的丟掉；
        面積 < max(6, 0.02·f²) 的小元件只在「離留下來的大元件 0.25·f 以內」才留（濁點、標點留，孤立網點丟）。
  挑選：留下面積佔框面積 1%～70% 的候選裡，「內部比」（留下面積／該候選全部前景面積）最高的；
        c1 和最高的差 0.1 以內就用 c1。三個都不合格 → 退回 box，記 fallback。
  描邊：三個候選裡「不碰視窗邊、≥60% 在框內、離已選字 ≤ 2px、外接框不超出已選字外接框外擴 max(4, 0.3·f)」的元件
        併進來（白邊黑字、黑邊白字的另一色）。
  最後把「不連到視窗邊、面積 < (0.6·f)² 的洞」補起來（口字的內部、描邊和字之間的縫）。
  外擴：ink_core 先外擴 r；若遮罩外 2px 那圈和 5～8px 那圈的顏色（模糊後 Lab 中位數）差 > max(12, 0.3·Otsu 門檻)
        （邊界還壓在描邊或光暈上），再外擴 2px，最多 3 次（growPx 記在 masks.json）。

遮罩外剩下的字（stats 的 leftPx／leftComps，第二輪加）：參考塊外擴 8px 內 ctd 文字遮罩∩和框外一圈平均色
  RGB 最大差 > 48∩亮度在字那一側（ink2 判的字比底暗或亮，白邊不算）的像素（textPx），
  落在同頁遮罩聯集外、≥ 6px 的 8 連通元件（ctd 只當量測參考）。

用法：
  python masks.py --set <樣本根> --det ogkalu|ctd         寫 out/p34-inpaint/<來源>/masks/<種類>/<id>.png（含 core＝ink_core 聯集、core2＝ink2 的字聯集）、
                                          masks.json、synthetic.json（合成洞位置）
結束碼：0 正常；2 參數或環境錯誤。
"""
import argparse
import math
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as C  # noqa: E402

CTD_LIMIT = 8
CTD_DILATE = 3


def disk(r):
    import cv2
    r = max(0, int(r))
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))


def dilate(m, r):
    import cv2
    if r <= 0:
        return m.copy()
    return cv2.dilate(m.astype(np.uint8), disk(r)) > 0


def window_of(box, f, shape):
    H, W = shape[:2]
    m = max(4, int(round(0.25 * f)))
    x0, y0, x1, y1 = box
    return [max(0, x0 - m), max(0, y0 - m), min(W, x1 + m), min(H, y1 + m)], m


def otsu(vals_u8):
    import cv2
    v = np.ascontiguousarray(vals_u8.reshape(-1, 1).astype(np.uint8))
    t, _ = cv2.threshold(v, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    return float(t)


def _clean(fg, inbox, f):
    """候選前景 → 留下的字元件（bool，視窗座標）與統計。"""
    import cv2
    h, w = fg.shape
    n, lab, st, _ = cv2.connectedComponentsWithStats(fg.astype(np.uint8), connectivity=8)
    if n <= 1:
        return np.zeros_like(fg), {'fg': 0, 'kept': 0}
    xs, ys, ws, hs, area = st[:, 0], st[:, 1], st[:, 2], st[:, 3], st[:, 4]
    touch = (xs == 0) | (ys == 0) | (xs + ws >= w) | (ys + hs >= h)
    # 每個元件落在框內的像素數
    inb = np.bincount(lab[inbox].ravel(), minlength=n)
    ok = (~touch) & (inb >= 0.6 * area)
    ok[0] = False
    amin = max(6.0, 0.02 * f * f)
    big = ok & (area >= amin)
    small = ok & (area < amin)
    kept = big[lab]
    if small.any() and kept.any():
        near = dilate(kept, max(1, int(round(0.25 * f))))
        # 小元件只要有任何像素在大元件附近就留
        hit = np.bincount(lab[near].ravel(), minlength=n) > 0
        kept |= (small & hit)[lab]
    return kept, {'fg': int(area[1:].sum()), 'kept': int(kept.sum())}


def _attach(kept, fg, inbox, f):
    """描邊：fg（任一候選）裡不碰視窗邊、≥60% 在框內、和 kept 相距 ≤ 2px、
    而且外接框不超出 kept 外接框外擴 max(4, 0.3·f) 的元件 → 併進來。回傳要加的像素。"""
    import cv2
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
    hit = np.bincount(lab[dilate(kept, 2)].ravel(), minlength=n) > 0
    ok = (~touch) & (inb >= 0.6 * area) & inside & hit
    ok[0] = False
    return ok[lab] & ~kept


def _fill_holes(kept, f):
    import cv2
    h, w = kept.shape
    inv = (~kept).astype(np.uint8)
    n, lab, st, _ = cv2.connectedComponentsWithStats(inv, connectivity=4)
    if n <= 1:
        return kept
    xs, ys, ws, hs, area = st[:, 0], st[:, 1], st[:, 2], st[:, 3], st[:, 4]
    touch = (xs == 0) | (ys == 0) | (xs + ws >= w) | (ys + hs >= h)
    fill = (~touch) & (area < (0.6 * f) ** 2)
    fill[0] = False
    return kept | fill[lab]


def ink_core(img, box, f):
    """回傳 (core bool 頁尺寸, info)。見檔頭說明。"""
    import cv2
    H, W = img.shape[:2]
    win, m = window_of(box, f, img.shape)
    X0, Y0, X1, Y1 = win
    sub = img[Y0:Y1, X0:X1]
    h, w = sub.shape[:2]
    inbox = np.zeros((h, w), bool)
    inbox[box[1] - Y0:box[3] - Y0, box[0] - X0:box[2] - X0] = True
    border = np.ones((h, w), bool)
    if h > 4 and w > 4:
        border[2:-2, 2:-2] = False

    blur = cv2.GaussianBlur(sub, (0, 0), 1.2)
    lab = cv2.cvtColor(blur, cv2.COLOR_RGB2LAB).astype(np.float32)
    bgc = np.median(lab[border], axis=0)
    dist = np.sqrt(((lab - bgc) ** 2).sum(axis=2))
    d8 = np.clip(dist, 0, 255).astype(np.uint8)
    t1 = max(30.0, otsu(d8))
    gray = cv2.cvtColor(sub, cv2.COLOR_RGB2GRAY)
    tg = otsu(gray)
    cands = {
        'bgdist': d8 > t1,
        'dark': gray <= tg,
        'light': gray > tg,
    }
    barea = max(1, inbox.sum())
    res = {}
    for k, fg in cands.items():
        kept, st = _clean(fg, inbox, f)
        frac = st['kept'] / barea
        interior = st['kept'] / st['fg'] if st['fg'] else 0.0
        res[k] = (kept, {'frac': round(frac, 4), 'interior': round(interior, 4)})
    valid = {k: v for k, v in res.items() if 0.01 <= v[1]['frac'] <= 0.7}
    info = {'window': win, 'thresholds': {'bgdist': round(t1, 1), 'gray': round(tg, 1)},
            'bgLab': [round(float(v), 1) for v in bgc],
            'cands': {k: v[1] for k, v in res.items()}}
    core = np.zeros((H, W), bool)
    ink = np.zeros((H, W), bool)
    if not valid:
        info['chosen'] = None
        info['fallback'] = 'box'
        core[box[1]:box[3], box[0]:box[2]] = True
        ink[box[1]:box[3], box[0]:box[2]] = True
        return core, ink, info
    best = max(valid, key=lambda k: valid[k][1]['interior'])
    if 'bgdist' in valid and valid['bgdist'][1]['interior'] >= valid[best][1]['interior'] - 0.1:
        best = 'bgdist'
    kept = valid[best][0].copy()
    added = 0
    for k, fg in cands.items():
        add = _attach(kept, fg, inbox, f)
        added += int(add.sum())
        kept |= add
    kept = _fill_holes(kept, f)
    info['chosen'] = best
    info['outlinePx'] = added
    core[Y0:Y1, X0:X1] = kept
    # 外擴：先 r，再看遮罩邊外 2px 那圈和 5～8px 那圈的顏色（模糊後 Lab 中位數）差多少；
    # 差 > max(12, 0.3·t1) 表示邊界還壓在描邊／光暈上，再外擴 2px，最多 3 次。視窗外不擴。
    M = dilate(kept, ink_dilate_r(f))
    grow = 0
    for _ in range(GROW_STEPS):
        ring = dilate(M, 2) & ~M
        outer = dilate(M, 8) & ~dilate(M, 5)
        if ring.sum() < 10 or outer.sum() < 10:
            break
        d = float(np.linalg.norm(np.median(lab[ring], axis=0) - np.median(lab[outer], axis=0)))
        if d <= max(12.0, 0.3 * t1):
            break
        M = dilate(M, 2)
        grow += 2
    info['growPx'] = grow
    ink[Y0:Y1, X0:X1] = M
    return core, ink, info


GROW_STEPS = 3


def ink_dilate_r(f):
    return int(min(8, max(3, round(0.1 * f))))


def ink_mask(img, box, f):
    """(ink 遮罩, ink_core, info)；run_inpaint.py 計時也走這條。"""
    core, ink, info = ink_core(img, box, f)
    return ink, core, info


# ---------------------------------------------------------------------------
# ink2：只蓋筆畫（含標音、刪節號、白邊）。第一輪 ink 的三個缺點：小元件要貼近大元件才收（一串點、離得稍遠的
# 標音收不進來）、白邊字的白邊沒蓋、會吃到隔壁別塊的字。ink2 以 ink_core 為底，加三步：
# ---------------------------------------------------------------------------
INK2_CTX = 0.5          # ink2 的視窗：框外擴 max(m, round(0.5f))（白邊、框邊上的標音要放得下）
INK2_SMALL_MAX = 1.0    # 小而完整的元件：外接框長邊 ≤ 1.0f（兩個標音假名黏在一起時約 0.8f）
INK2_TOPHAT = 0.35      # 局部對比（top-hat）的核：max(5, 0.35f)
INK2_TH_WEAK = 40       # top-hat ≥ 40 的像素連成元件
INK2_TH_PEAK = 70       # 元件內 top-hat 最大值 ≥ max(70, 0.5×字筆畫 top-hat 的第 90 百分位) 才算墨跡
INK2_TH_REL = 0.5
INK2_HALO_REACH = 0.5   # 白邊最多從字往外 max(6, round(0.5f))
INK2_HALO_FRAC = 0.5    # 離字 d px 那一圈「像白邊」的比例 < 0.5 的第一個 d＝白邊寬；到最遠都還 ≥ 0.5＝那是底不是白邊


def other_boxes_mask(shape, boxes, own):
    """同頁別塊的找字框（整數框）聯集，扣掉自己的框（自己的框內一律可以擦，兩框重疊的地方算自己的）。"""
    H, W = shape[:2]
    m = np.zeros((H, W), bool)
    for b in boxes:
        x0, y0, x1, y1 = C.int_box(b, W, H)
        m[y0:y1, x0:x1] = True
    m[own[1]:own[3], own[0]:own[2]] = False
    return m


def _drop_forbidden(kept, fb, frac=0.5):
    """kept 裡一半以上落在別塊框內的元件整個丟掉（不切半個字）。回傳 (留下的, 丟掉的像素數)。"""
    import cv2
    if not kept.any() or not fb.any():
        return kept, 0
    n, lab = cv2.connectedComponents(kept.astype(np.uint8), connectivity=8)
    area = np.bincount(lab.ravel(), minlength=n)
    inf = np.bincount(lab[fb].ravel(), minlength=n)
    bad = inf > frac * area
    bad[0] = False
    if not bad.any():
        return kept, 0
    drop = bad[lab]
    return kept & ~drop, int(drop.sum())


def _small_complete(gray, dark_text, inbox, fb, kept, f, boxrel):
    """小而完整的墨跡元件（標音、濁點、刪節號的每一點、驚嘆號的點）。不看離大元件多遠。
    對比用「局部」：σ1.0 模糊後的灰階做形態學 top-hat（黑字用 closing−影像、白字用影像−opening，核 max(5, 0.35f)），
    小而比周圍暗（亮）的東西會亮起來；網點在模糊後大多抹平。弱門檻 ≥ 40 的 8 連通元件，元件內最大值 ≥ 70。
    元件內最大值 ≥ max(70, 0.5×已選字筆畫上 top-hat 的第 90 百分位)（細的畫面線、網點比字淡，這條擋掉大部分）。
    收：不碰視窗邊；≥ 60% 在框（外擴 2px）內；外接框長邊 ≤ 1.0f；細長（長邊 ≥ 0.5f 且 ≥ 4×短邊）的線不收；
        一半以上在別塊框內的不收；和已選的字重疊的不另收（那是大元件的一部分）。
    網點太亂時（框外那一圈也有很多同樣的小元件：每 (0.5f)² 超過 1 個）只收元件最大值高於框外小元件第 90 百分位 +20 的。
    回傳 (bool 視窗座標, 收了幾個, 統計)。"""
    import cv2
    h, w = gray.shape
    g = cv2.GaussianBlur(gray, (0, 0), 1.0)
    k = max(5, int(round(INK2_TOPHAT * f)) | 1)
    ker = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))
    if dark_text:
        th = cv2.morphologyEx(g, cv2.MORPH_CLOSE, ker) - g
    else:
        th = g - cv2.morphologyEx(g, cv2.MORPH_OPEN, ker)
    weak = th >= INK2_TH_WEAK
    n, lab, st, _ = cv2.connectedComponentsWithStats(weak.astype(np.uint8), connectivity=8)
    if n <= 1:
        return np.zeros_like(weak), 0, {}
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
    ok = shape_ok & (inb >= 0.6 * area) & (inf <= 0.5 * area) & (ink == 0)
    ok[0] = False
    # 框外一圈的同類小元件（網點、別的雜點）：太多就提高門檻
    outside = shape_ok & (inb == 0) & (inf == 0)
    outside[0] = False
    ring_px = int((~inbox).sum())
    dens = float(outside.sum()) / max(1.0, ring_px / max(1.0, (0.5 * f) ** 2))
    stat = {'ringSmall': int(outside.sum()), 'ringDensity': round(dens, 2), 'peakMin': round(pk_lim, 1)}
    if dens > 1.0 and outside.sum() >= 5:
        lim = float(np.percentile(peak[outside], 90)) + 20.0
        ok &= peak >= lim
        stat['peakLimit'] = round(lim, 1)
    return ok[lab], int(ok.sum()), stat


def _geo_grow(seed, allowed, limit, steps):
    """從 seed 往 allowed 像素一格一格長（8 連通），最多 steps 次、不出 limit。"""
    import cv2
    k = np.ones((3, 3), np.uint8)
    g = seed.copy()
    ok = allowed & limit
    for _ in range(steps):
        n = (cv2.dilate(g.astype(np.uint8), k) > 0) & ok
        n |= g
        if np.array_equal(n, g):
            break
        g = n
    return g


def ink2_core(img, box, f, forbid=None):
    """ink2（只蓋筆畫，含標音、刪節號與白邊）：回傳 (core2 頁尺寸, 遮罩 頁尺寸, info)。
    1. 底：ink_core 留下的字（第一輪 ink 的 core），一半以上落在別塊找字框內的元件整個丟掉。
    2. 小而完整的元件全收（_small_complete；不靠是否貼近大元件）。
    3. 外擴 r＝max(3, round(0.12f))；再把「緊鄰的白邊」併進來：字比底暗時，σ1.5 模糊後灰階比底亮
       max(18, 0.35×(255−底)) 以上的像素算「像白邊」（白字則反過來：比底暗）。白邊寬用距離帶估：
       離字 d px 那一圈像白邊的比例 ≥ 0.5 的起點要在 d ≤ r+2 內（白邊緊貼字），之後第一個比例 < 0.5 的 d＝白邊寬；
       一直到 max(6, round(0.5f)) 都還像白邊＝字周圍本來就是那個顏色（白紙），不另外加（haloOpen）。
       白邊寬內、和遮罩連著的白邊像素一格一格長進來。底已經很白（≥ 230）或很黑（≤ 25）時沒有白邊可找。
    4. 補洞（不連到視窗邊、面積 < (0.6f)² 的洞：白邊裡的標音、字和白邊之間的縫），再外擴 1px（反鋸齒）；
       邊界顏色檢查同 ink（外 2px 那圈和 5～8px 那圈差 > max(12, 0.3·t1) 再擴 2px，最多 2 次）。
    5. 限制在框外擴 max(m, round(0.5f)) 內、別塊找字框外。"""
    import cv2
    H, W = img.shape[:2]
    core, _, info0 = ink_core(img, box, f)
    m0 = max(4, int(round(0.25 * f)))
    e = max(m0, int(round(INK2_CTX * f)))
    x0, y0, x1, y1 = box
    X0, Y0, X1, Y1 = max(0, x0 - e), max(0, y0 - e), min(W, x1 + e), min(H, y1 + e)
    sub = img[Y0:Y1, X0:X1]
    h, w = sub.shape[:2]
    fb = (forbid[Y0:Y1, X0:X1] if forbid is not None else np.zeros((h, w), bool))
    info = {'window': [X0, Y0, X1, Y1], 'base': info0.get('chosen')}
    core2 = np.zeros((H, W), bool)
    out = np.zeros((H, W), bool)
    if info0.get('fallback'):
        info['fallback'] = 'box'
        core2[y0:y1, x0:x1] = True
        out[y0:y1, x0:x1] = True
        if forbid is not None:
            out &= ~forbid
        return core2, out, info
    kept = core[Y0:Y1, X0:X1].copy()
    kept, dropped = _drop_forbidden(kept, fb)
    info['droppedForbidPx'] = dropped
    inbox = np.zeros((h, w), bool)
    inbox[max(0, y0 - Y0 - 2):y1 - Y0 + 2, max(0, x0 - X0 - 2):x1 - X0 + 2] = True
    # 底色：視窗最外 2px 一圈（同 ink_core 的做法，只是視窗大一點）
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
    t1 = max(30.0, otsu(np.clip(dist, 0, 255).astype(np.uint8)))
    gray = cv2.cvtColor(sub, cv2.COLOR_RGB2GRAY).astype(np.float32)
    g15 = cv2.GaussianBlur(gray, (0, 0), 1.5)
    bgG = float(np.median(g15[border]))
    textG = float(np.median(gray[kept])) if kept.any() else 0.0
    dark_text = textG < bgG
    info['textDark'] = bool(dark_text)
    info['bgGray'] = round(bgG, 1)
    small, nsmall, sst = _small_complete(gray, dark_text, inbox, fb, kept, f, [x0 - X0, y0 - Y0, x1 - X0, y1 - Y0])
    info['smallAdded'] = nsmall
    info['smallPx'] = int((small & ~kept).sum())
    info.update(sst)
    K2 = kept | small
    if not K2.any():
        info['fallback'] = 'box'
        core2[y0:y1, x0:x1] = True
        out[y0:y1, x0:x1] = True
        if forbid is not None:
            out &= ~forbid
        return core2, out, info
    # 白邊：先外擴 r，再估白邊寬（離字 d px 那一圈「像白邊」的比例 < 0.5 的第一個 d），只把這個寬度內、
    # 和遮罩連著的白邊像素併進來；一直到最遠都還像白邊＝字周圍本來就是那個顏色（白紙），不另外加
    r = int(max(3, round(0.12 * f)))
    D = dilate(K2, r)
    reach = int(max(6, round(INK2_HALO_REACH * f)))
    halo_px, halo_w = 0, 0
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
                    start = d          # 白邊要緊貼字（反鋸齒那 1～2px 之後就開始）
                elif d > r + 2:
                    break
            elif fr < INK2_HALO_FRAC:
                halo_w = d
                break
        else:
            if start is not None:
                halo_w = -1            # 一直到最遠都像白邊：那是底，不是白邊
        if start is not None and halo_w > 0:
            G = _geo_grow(D, halo_like, (dk <= halo_w + 1) & valid, halo_w + r + 2)
            halo_px = int((G & ~D).sum())
            M = G
        info['haloOpen'] = bool(start is not None and halo_w < 0)
    info['haloPx'] = halo_px
    info['haloW'] = max(0, halo_w)
    M = _fill_holes(M, f)
    M = dilate(M, 1)
    grow = 0
    for _ in range(2):
        ring = dilate(M, 2) & ~M
        outer = dilate(M, 8) & ~dilate(M, 5)
        if ring.sum() < 10 or outer.sum() < 10:
            break
        d = float(np.linalg.norm(np.median(lab[ring], axis=0) - np.median(lab[outer], axis=0)))
        if d <= max(12.0, 0.3 * t1):
            break
        M = dilate(M, 2)
        grow += 2
    info['growPx'] = grow
    M &= ~fb
    core2[Y0:Y1, X0:X1] = K2
    out[Y0:Y1, X0:X1] = M
    return core2, out, info


def ink2_mask(img, box, f, forbid=None):
    """(ink2 遮罩, core2, info)；run_inpaint.py 計時也走這條。"""
    core2, m, info = ink2_core(img, box, f, forbid)
    return m, core2, info


def boxpad_px(f):
    """boxpad：框固定外擴 max(4, round(0.15·f))；兩個找字來源同一個值（首選框本來就鬆，照樣外擴以便對照）。"""
    return int(max(4, round(0.15 * f)))


def tight_pad(f):
    return int(max(4, round(0.15 * f)))


def target_masks(img, t, ctd_page=None, others=None):
    """一個 target 的六種遮罩（bool 頁尺寸）與 ink_core、資訊。others＝同頁別塊找字框（ink2 不擦進去）。"""
    H, W = img.shape[:2]
    box = t['box']
    f = float(t['font'])
    forbid = other_boxes_mask(img.shape, others, box) if others else None
    win, m = window_of(box, f, img.shape)
    X0, Y0, X1, Y1 = win
    winm = np.zeros((H, W), bool)
    winm[Y0:Y1, X0:X1] = True
    out = {}
    bm = np.zeros((H, W), bool)
    bm[box[1]:box[3], box[0]:box[2]] = True
    out['box'] = bm
    bp = boxpad_px(f)
    bpm = np.zeros((H, W), bool)
    bpm[max(0, box[1] - bp):min(H, box[3] + bp), max(0, box[0] - bp):min(W, box[2] + bp)] = True
    out['boxpad'] = bpm
    out['ink'], core, info = ink_mask(img, box, f)
    out['ink2'], core2, info2 = ink2_mask(img, box, f, forbid)
    info = dict(info)
    info['ink2'] = info2
    info['_core2'] = core2
    if core.any() and not info.get('fallback'):
        ys, xs = np.nonzero(core)
        p = tight_pad(f)
        tm = np.zeros((H, W), bool)
        tm[max(Y0, ys.min() - p):min(Y1, ys.max() + 1 + p), max(X0, xs.min() - p):min(X1, xs.max() + 1 + p)] = True
        out['tight'] = tm
    else:
        out['tight'] = bm.copy()
    lim = np.zeros((H, W), bool)
    lim[max(0, box[1] - CTD_LIMIT):min(H, box[3] + CTD_LIMIT), max(0, box[0] - CTD_LIMIT):min(W, box[2] + CTD_LIMIT)] = True
    if ctd_page is not None:
        ctd_ref = ctd_page & lim
        out['ctd'] = dilate(ctd_ref, CTD_DILATE)
    else:
        ctd_ref = np.zeros((H, W), bool)
        out['ctd'] = np.zeros((H, W), bool)
    return out, core, ctd_ref, info


def mask_stats(masks, ctd_ref):
    """面積與相對 ctd 遮罩的覆蓋率（ctd_ref＝ctd 原始遮罩限制在框外擴 8px，不外擴）。"""
    ctd_dil = dilate(ctd_ref, CTD_DILATE)
    n_ref = int(ctd_ref.sum())
    st = {}
    for k, M in masks.items():
        a = int(M.sum())
        st[k] = {
            'area': a,
            'coverCtd': C.r4((M & ctd_ref).sum() / n_ref) if n_ref else None,   # 蓋住 ctd 遮罩的比例
            'extraVsCtd': C.r4((M & ~ctd_dil).sum() / a) if (a and n_ref) else None,  # 遮罩裡不在 ctd（外擴 3px）裡的比例
        }
    return st, n_ref


def build_page(img, page_targets, ctd_page, det_boxes=None):
    """一頁全部 target → (每種遮罩的聯集, 每塊資料, ink_core 聯集, ink2 core 聯集)。
    det_boxes＝[(框 id, 框)]（該來源同頁全部找字框；ink2 不擦進別塊的框）。"""
    import metrics as Q
    H, W = img.shape[:2]
    union = {k: np.zeros((H, W), bool) for k in C.MASK_KINDS}
    core_u = np.zeros((H, W), bool)
    core2_u = np.zeros((H, W), bool)
    per = {}
    for t in page_targets:
        others = [b for i, b in (det_boxes or []) if i != t['id']]
        ms, core, ctd_ref, info = target_masks(img, t, ctd_page, others)
        core2 = info.pop('_core2')
        for k in C.MASK_KINDS:
            union[k] |= ms[k]
        core_u |= core
        core2_u |= core2
        st, n_ref = mask_stats(ms, ctd_ref)
        per[t['key']] = {'stats': st, 'ctdRefPx': n_ref, 'ink': info, 'corePx': int(core.sum()),
                         'core2Px': int(core2.sum()), 'masks': ms, 'core': core}
    # 參考塊外擴 8px 內「屬於字的像素」（ctd 文字遮罩∩和底差很多；只當量測）有多少落在遮罩外、成幾個元件。
    # 擦的是同頁聯集，所以和聯集比（同一個參考塊被拆成兩個框時，另一個框擦掉的不算留下）
    if ctd_page is not None:
        for t in page_targets:
            tp = Q.text_pixels(img, ctd_page, Q.ref_region(t, W, H), t['bg'].get('mean'), Q.text_dark(per[t['key']]['ink']))
            st = per[t['key']]['stats']
            for k in C.MASK_KINDS:
                st[k].update(Q.left_stats(tp & ~union[k]))
            per[t['key']]['textPx'] = int(tp.sum())
    return union, per, core_u, core2_u


def load_ctd_mask(root, pid, shape):
    p = os.path.join(root, 'raw', C.CTD_MASK_RAW, 'mask', pid + '.png')
    if not os.path.isfile(p):
        return None
    m = C.read_mask_png(p)
    if m.shape != shape[:2]:
        import cv2
        m = cv2.resize(m.astype(np.uint8), (shape[1], shape[0]), interpolation=cv2.INTER_NEAREST) > 0
    return m


# ---------------------------------------------------------------------------
# 合成洞：把每塊遮罩形狀平移到同頁沒有字的地方（有標準答案）
# ---------------------------------------------------------------------------
def avoid_boxes(root, pid, W, H):
    boxes = []
    p = os.path.join(root, 'raw', C.OG_RAW, pid + '.json')
    if os.path.isfile(p):
        for d in C.read_json(p).get('dets') or []:
            if d.get('score', 0) >= 0.2:
                boxes.append(C.int_box(d['box'], W, H))
    p = os.path.join(root, 'raw', C.CTD_MASK_RAW, pid + '.json')
    if os.path.isfile(p):
        for d in C.read_json(p).get('dets') or []:
            boxes.append(C.int_box(d['box'], W, H))
    rp = os.path.join(root, 'ref', pid + '.json')
    if os.path.isfile(rp):
        for b in C.read_json(rp).get('blocks') or []:
            boxes.append(C.int_box(b['box'], W, H))
    return [[b[0] - 8, b[1] - 8, b[2] + 8, b[3] + 8] for b in boxes]


def place_synthetic(gray, footprint, avoid, n_max=2, step=8, std_min=10.0, edge=8):
    """footprint＝[x0,y0,x1,y1]（遮罩形狀的外接框）。回傳最多 n_max 個 (dx, dy, std)。
    規則：平移後的 footprint 外擴 8px 不碰任何 avoid 框、不出頁（留 edge px）；
    該處灰階標準差 ≥ std_min、而且平均不是幾乎全白或全黑（5～250）；離原位置近的優先；
    兩個位置彼此不重疊。"""
    H, W = gray.shape
    x0, y0, x1, y1 = footprint
    fw, fh = x1 - x0, y1 - y0
    cands = []
    for ny in range(edge, H - fh - edge + 1, step):
        for nx in range(edge, W - fw - edge + 1, step):
            cands.append(((nx - x0) ** 2 + (ny - y0) ** 2, nx, ny))
    cands.sort()
    out, used = [], []
    for _, nx, ny in cands:
        r = [nx - 8, ny - 8, nx + fw + 8, ny + fh + 8]
        if any(C.box_inter(r, a) > 0 for a in avoid):
            continue
        if any(C.box_inter([nx, ny, nx + fw, ny + fh], u) > 0 for u in used):
            continue
        g = gray[ny:ny + fh, nx:nx + fw]
        sd = float(g.std())
        if sd < std_min:
            continue
        if g.mean() > 250 or g.mean() < 5:
            continue
        out.append((nx - x0, ny - y0, round(sd, 2)))
        used.append([nx, ny, nx + fw, ny + fh])
        if len(out) >= n_max:
            break
    return out


def shift_mask(m, dx, dy):
    H, W = m.shape
    out = np.zeros_like(m)
    ys, xs = np.nonzero(m)
    ys2, xs2 = ys + dy, xs + dx
    ok = (ys2 >= 0) & (ys2 < H) & (xs2 >= 0) & (xs2 < W)
    out[ys2[ok], xs2[ok]] = True
    return out


def overlay(img, layers):
    """layers：[(mask, (r,g,b)), ...] → 半透明疊色＋輪廓。"""
    import cv2
    o = img.astype(np.float32).copy()
    for m, col in layers:
        if m is None or not m.any():
            continue
        o[m] = o[m] * 0.55 + np.array(col, np.float32) * 0.45
    o = o.clip(0, 255).astype(np.uint8)
    for m, col in layers:
        if m is None or not m.any():
            continue
        cs, _ = cv2.findContours(m.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
        cv2.drawContours(o, cs, -1, tuple(int(c) for c in col), 1)
    return o


MASK_COLOR = {'box': (255, 200, 0), 'boxpad': (255, 120, 0), 'tight': (0, 160, 255), 'ink': (255, 0, 80),
              'ink2': (255, 0, 160), 'ctd': (0, 200, 80)}


def main():
    ap = argparse.ArgumentParser(description='五種擦字遮罩與合成洞位置')
    ap.add_argument('--set', required=True, help='樣本根目錄')
    ap.add_argument('--det', required=True, choices=sorted(C.DET_RUNS), help='找字來源')
    a = ap.parse_args()
    root = os.path.abspath(a.set)
    out = C.out_dir(root, a.det)
    tp = os.path.join(out, 'targets.json')
    if not os.path.isfile(tp):
        print('先跑 targets.py：找不到 %s' % tp, file=sys.stderr)
        return 2
    import cv2
    tj = C.read_json(tp)
    pages = C.load_pages(root)
    by_page = {}
    for t in tj['targets']:
        by_page.setdefault(t['page'], []).append(t)
    rec_targets, rec_pages, synth = {}, {}, []
    import targets as T
    for pid in sorted(by_page):
        img = C.read_rgb(C.page_path(root, pages[pid]))
        H, W = img.shape[:2]
        ctd_page = load_ctd_mask(root, pid, img.shape)
        det_boxes = [(b['id'], b['box']) for b in (T.load_det_blocks(root, a.det, pid) or [])]
        union, per, core_u, core2_u = build_page(img, by_page[pid], ctd_page, det_boxes)
        for k in C.MASK_KINDS:
            C.save_mask_png(os.path.join(out, 'masks', k, pid + '.png'), union[k])
        C.save_mask_png(os.path.join(out, 'masks', 'core', pid + '.png'), core_u)
        C.save_mask_png(os.path.join(out, 'masks', 'core2', pid + '.png'), core2_u)
        rec_pages[pid] = {'w': W, 'h': H, 'ctd': ctd_page is not None,
                          'area': {k: int(union[k].sum()) for k in C.MASK_KINDS}}
        gray = cv2.cvtColor(img, cv2.COLOR_RGB2GRAY)
        avoid = avoid_boxes(root, pid, W, H)
        for t in by_page[pid]:
            p = per[t['key']]
            rec_targets[t['key']] = {k: v for k, v in p.items() if k not in ('masks', 'core')}
            # 合成洞：footprint＝boxpad 與 ink 遮罩外接框的聯集
            ms = p['masks']
            ys, xs = np.nonzero(ms['ink'] | ms['boxpad'])
            fp = [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1]
            for j, (dx, dy, sd) in enumerate(place_synthetic(gray, fp, avoid)):
                synth.append({'key': t['key'], 'page': pid, 'id': t['id'], 'n': j, 'dx': dx, 'dy': dy, 'std': sd,
                              'footprint': [fp[0] + dx, fp[1] + dy, fp[2] + dx, fp[3] + dy]})
        print('%-20s %d 塊  面積 %s' % (pid, len(by_page[pid]),
                                       ' '.join('%s=%d' % (k, rec_pages[pid]['area'][k]) for k in C.MASK_KINDS)))
    C.write_json(os.path.join(out, 'masks.json'), {
        'rules': {
            'box': '找字框長方形',
            'boxpad': '找字框固定外擴 max(4, round(0.15f))（兩個來源同值）',
            'tight': 'ink_core 外接長方形外擴 max(4, round(0.15f))，夾在框外擴 m＝max(4, round(0.25f)) 內；ink_core 空就退回 box',
            'ink': 'ink_core 外擴 min(8, max(3, round(0.1f)))，再視邊界顏色最多多擴 3×2px，夾在框外擴 m 內',
            'ink2': ('ink_core（一半以上在別塊找字框內的元件丟掉）＋框內所有小而完整的元件（不看離大元件多遠）→ 外擴 max(3, round(0.12f)) '
                     '→ 併入緊鄰的白邊（σ1.5 灰階比底亮 max(18, 0.35×(255−底)) 以上、離字 ≤ max(6, round(0.5f))；白字反過來）→ 補洞、'
                     '外擴 1px、邊界顏色檢查最多 2×2px；限框外擴 max(m, round(0.5f)) 內、別塊找字框外'),
            'leftPx/leftComps': ('參考塊外擴 8px 內「字的像素」（ctd 文字遮罩∩和底（框外一圈平均色）RGB 最大差 > 48∩亮度在字那一側，白邊不算）落在遮罩外的像素數'
                                 '與 8 連通元件數（≥ 6px 才算）；只當量測'),
            'ctd': 'raw/%s/mask 限制在框外擴 %d px 內，再外擴 %d px' % (C.CTD_MASK_RAW, CTD_LIMIT, CTD_DILATE),
            'coverCtd': '遮罩 ∩ ctd 原始遮罩（框外擴 8px 內、不外擴）／ctd 原始遮罩',
            'extraVsCtd': '遮罩裡不在 ctd 遮罩（外擴 3px）裡的比例',
        },
        'pages': rec_pages, 'targets': rec_targets,
    })
    C.write_json(os.path.join(out, 'synthetic.json'), {
        'rules': 'footprint＝boxpad 與 ink 遮罩外接框的聯集；平移後外擴 8px 不碰 raw/%s 分數 ≥0.2 的框、raw/%s 的框與參考塊（各外擴 8px）；'
                 '灰階標準差 ≥ 10、灰階平均在 5～250；離原位置近的優先（步長 8px）；每塊最多 2 個；形狀用 ink 與 box 兩種' % (C.OG_RAW, C.CTD_MASK_RAW),
        'holes': synth})
    fb = [k for k, v in rec_targets.items() if v['ink'].get('fallback')]
    print('寫好 %d 頁、%d 塊；ink 退回 box：%s；合成洞 %d 個（%d 塊有位置）' % (
        len(rec_pages), len(rec_targets), fb or '無', len(synth), len(set(s['key'] for s in synth))))
    return 0


if __name__ == '__main__':
    sys.exit(main())
