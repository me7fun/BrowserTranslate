# -*- coding: utf-8 -*-
"""漫畫本機翻譯：讀字前把標音小字（振假名）塗成底色（計畫 plans/yakuru-manga-lettering.md 步驟 6）。

只給送讀字的裁圖用，擦字遮罩不能用這張圖（標音也要擦掉）。只依賴 numpy、cv2。
原則：寧可漏塗也不可塗到正文，任何一關不確定就整段不塗。
橫排先轉成「標音在右側」的直排再判，兩種方向走同一套規則。
"""
import cv2
import numpy as np

from . import boxes as B

MAIN_FONT = (0.7, 1.35)    # 主欄寬 ÷ 塊字級：在這外面＝欄寬或字級量錯、或標音已和主欄連成一段
RUBY_WIDTH = (0.25, 0.62)  # 標音欄寬 ÷ 主欄寬：小於＝點與細線，大於＝另一欄正文
THIN = (0.18, 4)           # 更窄一點也收，但整欄要有這麼多個墨跡塊（字小的大標題標音）；頓號、驚嘆號湊不到
RUBY_GAP = 0.25            # 標音和主欄的空隙 ÷ 主欄寬：正文欄之間通常更開
NEARER = 0.1               # 標音離右邊那欄可以比離主欄近多少（÷ 主欄寬）：行距窄時標音常在正中間
CHAR_LONG = 0.62           # 標音墨跡塊長邊 ÷ 主欄寬：更長的是正文的筆畫、破折號、驚嘆號
CHAR_MIN = 0.2             # 一段標音裡最大的墨跡塊至少這麼長，否則是刪節號、著重號、濁點
SPLIT = 0.6                # 上下空白 ≥ 主欄寬 × 這個就當成兩段標音，各自判
OVERHANG = 0.2             # 標音可以比旁邊主欄的字多伸出去多少（÷ 主欄寬）；大字旁邊的小字正文常從更高處開始
LINE_LONG = 2.5            # 主欄裡有比這更長的一筆（÷ 主欄寬）＝混進畫的線或手寫，整欄不塗
PAD = 2                    # 塗的範圍上下多留幾 px，蓋掉筆畫的淡邊
BG_CHROMA = 30             # 底色三色差超過這個＝彩色底
DOT_FILL = 0.65            # 墨跡塊接近正方、實心到這個比例＝圓點（正圓是 0.79）；整段都是圓點＝著重號，不是假名
BG_NEAR = 16               # 標音以外的地方和底色差的中位數超過這個＝灰底或畫，不塗
FLAT = 0.92                # 要塗的範圍裡，標音以外接近底色的比例


def _columns(ink):
    """投影到欄寬方向；隔 1 px 空白就算分開（標音常只離主欄 1～2 px）。"""
    return B._runs(ink.any(axis=0), 1)


def mask_ruby(crop_rgb, dir, font):
    """回 (新圖, 資訊)。crop_rgb＝block['box'] 裁出的 H×W×3 uint8 RGB，不會被改到。
    資訊：{'reason': None|'uneven-bg'|'no-ink'|'color-bg'|'no-ruby', 'boxes': [[x1,y1,x2,y2]…（裁圖座標）], 'skipped': {原因: 段數}}"""
    info = {'reason': None, 'boxes': [], 'skipped': {}}
    h = dir == 'h'
    img = np.ascontiguousarray(np.rot90(crop_rgb, -1) if h else crop_rgb)
    ti = B.text_ink(img)
    if ti['reason']:
        info['reason'] = ti['reason']
        return crop_rgb.copy(), info
    diff, bg, _ = B.ink_diff(img)
    if bg.max() - bg.min() > BG_CHROMA:
        info['reason'] = 'color-bg'
        return crop_rgb.copy(), info
    rects = _find(ti, diff, font, info['skipped'])
    if not rects:
        info['reason'] = 'no-ruby'
        return crop_rgb.copy(), info
    out = img.copy()
    H = crop_rgb.shape[0]
    for x0, y0, x1, y1 in rects:
        out[y0:y1, x0:x1] = np.round(bg).astype(np.uint8)
        info['boxes'].append([y0, H - x1, y1, H - x0] if h else [x0, y0, x1, y1])
    return (np.ascontiguousarray(np.rot90(out, 1)) if h else out), info


def _find(ti, diff, font, skipped):
    keep = ti['keep']
    ink = np.isin(ti['label'], [c[5] for c in keep])
    faint = diff >= B.T_DIFF / 2   # 標音常印得淡，字身在 T_DIFF 只剩碎點；量寬度、大小用這張
    weight = diff.sum(axis=0)
    W = ink.shape[1]
    cols = _columns(ink)
    rects = []

    def skip(why):
        skipped[why] = skipped.get(why, 0) + 1

    def is_main(c):
        return MAIN_FONT[0] * font <= c[1] - c[0] <= MAIN_FONT[1] * font

    main_n = sum(map(is_main, cols))
    stray = sum(1 for i, c in enumerate(cols) if not is_main(c) and not (i and is_main(cols[i - 1])))
    if stray > main_n:   # 排得不像一欄一欄的字（畫裡的小字、手寫）
        skip('irregular')
        return rects
    for i in range(1, len(cols)):
        (ma, mb), (a, b) = cols[i - 1], cols[i]
        main, gap = mb - ma, a - mb
        near_next = i + 1 < len(cols) and not is_main(cols[i + 1]) and cols[i + 1][0] - b <= NEARER * main
        last = near_next and i + 2 == len(cols)
        if last:
            b = cols[i + 1][1]   # 最右邊的標音中間有縫（「い」「わ」）：右半也是它的
        end = cols[i + 1][0] if i + 1 < len(cols) and not last else W
        if not is_main(cols[i - 1]) or b - a > RUBY_WIDTH[1] * main:
            continue
        if gap > RUBY_GAP * main or (end < W and end - b + max(2, NEARER * main) < gap):
            skip('gap')
            continue
        if near_next and not last:   # 分不出是標音的右半還是右邊那欄的筆畫
            skip('split')
            continue
        if max(max(c[2], c[3]) for c in keep if ma <= c[0] < mb) > LINE_LONG * main:
            skip('line')
            continue
        x0 = mb + 1 + int(np.argmin(weight[mb + 1:a])) if a - mb > 1 else a   # 兩邊都切在墨最少的那一條
        near = min(end, b + max(3, gap))
        x1 = b + int(np.argmin(weight[b:near])) + (end == W) if near > b else b
        xs = np.flatnonzero(faint[:, x0:x1].any(axis=0))
        width = xs[-1] - xs[0] + 1
        inside = [c for c in keep if a <= c[0] and c[0] + c[2] <= b]
        if width < RUBY_WIDTH[0] * main and (width < THIN[0] * main or len(inside) < THIN[1]):
            continue
        for y0, y1 in B._runs(faint[:, x0:x1].any(axis=1), max(2, SPLIT * main)):
            y0, y1 = max(0, y0 - PAD), min(ink.shape[0], y1 + PAD)
            why = _reject(ink, diff, [c for c in inside if y0 <= c[1] < y1], (ma, mb), (slice(y0, y1), slice(x0, x1)), main)
            if why:
                skip(why)
            else:
                rects.append((x0, y0, x1, y1))
    return rects


def _is_dot(c):
    long, short = max(c[2], c[3]), min(c[2], c[3])
    return long <= 1.3 * short and c[4] >= DOT_FILL * long * short


def _reject(ink, diff, comps, mcol, at, main):
    """這一段（at＝要塗的範圍）不像標音的原因；像就回 None。"""
    if not comps:
        return 'faint'
    if max(max(c[2], c[3]) for c in comps) > CHAR_LONG * main:
        return 'long'
    d, own = diff[at], ink[at]
    lab, faint = B.components(d >= B.T_DIFF / 2)
    if all(max(c[2], c[3]) < CHAR_MIN * main or _is_dot(c) for c in faint):
        return 'dots'
    rows = np.flatnonzero(ink[:, mcol[0]:mcol[1]].any(axis=1))
    if at[0].start + PAD < rows[0] - OVERHANG * main or at[0].stop - PAD > rows[-1] + 1 + OVERHANG * main:
        return 'beside'
    _, other = B.components((d >= B.T_DIFF) & ~own)
    if any(c[4] >= B.T_MIN_AREA for c in other):
        return 'art'   # 被 text_ink 當成畫或框線的墨跡也在範圍裡
    # 淡到整個字都不到 T_DIFF 的假名也算字；網點太小、灰底的紋理連成大片，兩種都不算
    kana = [c[5] for c in faint if CHAR_MIN / 2 * main <= max(c[2], c[3]) <= CHAR_LONG * main]
    glyph = np.isin(lab, np.union1d(kana, np.unique(lab[own & (lab > 0)])))
    around = cv2.dilate(glyph.astype(np.uint8), np.ones((3, 3), np.uint8)) == 0
    if around.any() and ((d[around] < B.T_DIFF / 2).mean() < FLAT or np.median(d[around]) > BG_NEAR):
        return 'tone'
    return None
