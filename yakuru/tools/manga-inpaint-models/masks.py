#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""masks.py：每個 target 做五種擦字遮罩（box／boxpad／tight／ink／ctd），同頁取聯集；另挑合成洞的位置。

遮罩一律是 bool、和原圖同尺寸（True＝要補）。五種（找字框＝--det 來源的框）：
  box  ：找字框直接當長方形。
  boxpad：找字框固定外擴 max(4, round(0.15·f)) px（ctd 框貼字，box 可能蓋不住描邊與反鋸齒；首選來源用同值以便對照）。
  tight：ink_core（下面）的外接長方形，再外擴 max(4, round(0.15·f)) px，夾在框外擴 m 的範圍內；
         ink_core 是空的就退回 box。
  ink  ：像素級字遮罩＝ink_core 外擴 max(3, round(0.1·f))（上限 8）px，再視邊界顏色最多多擴 3×2px（見下），
         夾在框外擴 m 的範圍內。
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

用法：
  python masks.py --set <樣本根> --det ogkalu|ctd         寫 out/p34-inpaint/<來源>/masks/<種類>/<id>.png（含 core＝ink_core 聯集）、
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


def boxpad_px(f):
    """boxpad：框固定外擴 max(4, round(0.15·f))；兩個找字來源同一個值（首選框本來就鬆，照樣外擴以便對照）。"""
    return int(max(4, round(0.15 * f)))


def tight_pad(f):
    return int(max(4, round(0.15 * f)))


def target_masks(img, t, ctd_page=None):
    """一個 target 的五種遮罩（bool 頁尺寸）與 ink_core、資訊。"""
    H, W = img.shape[:2]
    box = t['box']
    f = float(t['font'])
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


def build_page(img, page_targets, ctd_page):
    """一頁全部 target → (每種遮罩的聯集, 每塊資料, ink_core 聯集)。"""
    H, W = img.shape[:2]
    union = {k: np.zeros((H, W), bool) for k in C.MASK_KINDS}
    core_u = np.zeros((H, W), bool)
    per = {}
    for t in page_targets:
        ms, core, ctd_ref, info = target_masks(img, t, ctd_page)
        for k in C.MASK_KINDS:
            union[k] |= ms[k]
        core_u |= core
        st, n_ref = mask_stats(ms, ctd_ref)
        per[t['key']] = {'stats': st, 'ctdRefPx': n_ref, 'ink': info, 'corePx': int(core.sum()),
                         'masks': ms, 'core': core}
    return union, per, core_u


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
              'ctd': (0, 200, 80)}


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
    for pid in sorted(by_page):
        img = C.read_rgb(C.page_path(root, pages[pid]))
        H, W = img.shape[:2]
        ctd_page = load_ctd_mask(root, pid, img.shape)
        union, per, core_u = build_page(img, by_page[pid], ctd_page)
        for k in C.MASK_KINDS:
            C.save_mask_png(os.path.join(out, 'masks', k, pid + '.png'), union[k])
        C.save_mask_png(os.path.join(out, 'masks', 'core', pid + '.png'), core_u)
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
        print('%-20s %d 塊  面積 box=%d boxpad=%d tight=%d ink=%d ctd=%d' % (
            pid, len(by_page[pid]), *[rec_pages[pid]['area'][k] for k in C.MASK_KINDS]))
    C.write_json(os.path.join(out, 'masks.json'), {
        'rules': {
            'box': '找字框長方形',
            'boxpad': '找字框固定外擴 max(4, round(0.15f))（兩個來源同值）',
            'tight': 'ink_core 外接長方形外擴 max(4, round(0.15f))，夾在框外擴 m＝max(4, round(0.25f)) 內；ink_core 空就退回 box',
            'ink': 'ink_core 外擴 min(8, max(3, round(0.1f)))，再視邊界顏色最多多擴 3×2px，夾在框外擴 m 內',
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
