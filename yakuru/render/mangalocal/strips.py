# -*- coding: utf-8 -*-
"""漫畫本機翻譯 worker：瘦長圖分段找字（plans/yakuru-webtoon.md〈切段只用在找字〉）。

為什麼：找字模型把整張縮成 640×640，高大於寬的 2 倍時字會被壓扁而漏掉。只有找字分段；分塊、讀字、擦字、貼字都對整張做。
介面：
  strip_height(W, H) → 段高，或 None（高不到寬的 2 倍，是一般頁）。「算不算條漫」只看這個：分類與順序的規則照它，和切不切無關
  plan(rgb, height=None) → 各段，或 None（不用切：是一般頁，或高不超過段高）
  detect(detector, rgb, parts) → 和 Detector.detect() 同樣的格式，座標是整張圖的
切點用 ../image_split.py 的規則；worker 把 render\\ 加進匯入路徑，所以能直接匯入。
"""
import numpy as np

import image_split
from . import detect as D

MIN_RATIO = 2.0           # 高 > 寬 × 2 算條漫
MIN_PART = 2 * image_split.OVERLAP + 1    # plan_parts 不檢查下限，這裡保證重疊小於半段
MAX_PART = 2576           # 預設的段高。7 張長圖比過：漏的字比 1.5 倍寬、2 倍寬少，多出的框少一半，找字時間也少一半；要試別的就給 plan() 的 height
PART_RATIO = 4            # 段高也不超過寬的 4 倍：很窄的圖（寬 300～400）壓成正方形時字才不會太扁
FRAME_TOLERANCE = 4       # 切在直框線上時，上下兩個框都離切線 ≤ 4 px 就當成同一個被切開的（框的位置有幾 px 誤差）……
FRAME_INK = 40            #   ……更遠的要看圖：和底色差 ≥ 40 的像素算有東西，見 _crosses_cut
FRAME_SIDE = 0.1          # 對話框的外框線：在框的左右兩邊往內 10% 寬（至少 FRAME_TOLERANCE）的範圍裡找
FRAME_LINE = 0.95         # 直框線：從上框的頂到下框的底，≥ 95% 的列都有東西的那幾欄
CUT_NEAR = 4              # 離切線這麼近算碰到切線……
CUT_NEAR_SHARE = 0.01     #   ……或段高的 1%（模型只看 640 px 高，框的位置本來就有幾個像素的誤差）
SAME_SHARE = 0.5          # 同一個字：在重疊區裡相交 ≥ 較小那個的一半
SAME_WIDTH = 0.5          # 切線上下的兩個半截：左右重疊 ≥ 較寬那個的一半


def part_height(W, height=None):
    return max(MIN_PART, min(MAX_PART, PART_RATIO * W, MAX_PART if height is None else int(height)))


def strip_height(W, H, height=None):
    return part_height(W, height) if H > MIN_RATIO * W else None


def plan(rgb, height=None):
    H, W = rgb.shape[:2]
    height = strip_height(W, H, height)
    if height is None or H <= height:
        return None
    bands = {kind: image_split.runs(flags) for kind, flags in image_split.row_flags(rgb).items()}
    # 段數只防無窮迴圈：plan_parts 選的切點離上一刀至少段高的 3/10
    return image_split.plan_parts(bands, H, height, H * 10 // (3 * height) + 2)


def _width_share(a, b):
    return max(0.0, min(a[2], b[2]) - max(a[0], b[0])) / max(1e-6, max(a[2] - a[0], b[2] - b[0]))


def _shares(a, b, top, bottom):
    """a、b 夾到重疊區 top～bottom 之後的交集，各佔 a、b 的幾成。"""
    h = min(a[3], b[3], bottom) - max(a[1], b[1], top)
    w = min(a[2], b[2]) - max(a[0], b[0])
    if h <= 0 or w <= 0:
        return 0.0, 0.0
    return tuple(h * w / ((x[2] - x[0]) * (min(x[3], bottom) - max(x[1], top))) for x in (a, b))


def _join(group):
    best = max(group, key=lambda d: d['score'])
    boxes = [d['box'] for d in group]
    out = dict(best, box=[min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes)])
    if any(d.get('page') for d in group):
        out['page'] = True
    return out


def _crosses_cut(rgb, a, b, cut, is_bubble):
    """上框 a 與下框 b 是不是同一個東西橫過切線：看兩框之間、左右交集的範圍，底色＝那一列在這個範圍裡的中位數（整列的會被格子外面帶偏）。
    這種切點附近只有直的線，格子的框線也可能從兩框中間穿過去，所以要分：
    對話框要左右兩邊都有外框線（或框外的底）；靠著圖的左右緣、那一邊看不到的，看另一邊。
    字是每一列都有筆畫，但從頭到尾貫穿兩個字框的直線是框線，不算。"""
    x1, x2 = max(0, int(max(a[0], b[0])) - FRAME_TOLERANCE), min(rgb.shape[1], int(min(a[2], b[2])) + FRAME_TOLERANCE)

    def ink(y1, y2):
        rows = rgb[y1:y2, x1:x2].astype(np.int16)
        return np.abs(rows - np.median(rows, axis=1, keepdims=True)).max(axis=2) >= FRAME_INK
    off = ink(max(0, min(int(a[3]), cut - 1)), max(int(b[1]), cut + 1))
    if is_bubble:
        side = FRAME_TOLERANCE + max(FRAME_TOLERANCE, int(FRAME_SIDE * (x2 - x1)))
        seen = [off[:, part].any(axis=1).all() for part, shown in ((slice(None, side), x1 > 0), (slice(-side, None), x2 < rgb.shape[1])) if shown]
        return bool(seen) and all(seen)
    line = ink(max(0, int(a[1])), int(b[3])).mean(axis=0) >= FRAME_LINE
    return bool(off[:, ~line].any(axis=1).all())


def merge_at_cut(upper, lower, cut_top, cut_bottom, near, frame_rgb=None, is_bubble=False):
    """上段與下段的框（整張圖座標）接起來。cut_top＝下段的上緣、cut_bottom＝上段的下緣；硬切時兩者之間是重疊區，其他切法兩者相等。
    硬切：一段切到、另一段看得到完整的 → 丟切到的；兩段都看不完整 → 合成一個；兩段都完整的留給之後的去重。
    其他切法沒有重疊；切在直框線上時（給 frame_rgb＝整張圖），切線上下對得上、而且真的橫過切線的兩個半截合成一個。
    切到而另一段沒找到的照留：寧可字不完整，也不要不出聲丟掉。"""
    covered, links = {}, []
    for i, a in enumerate(upper):
        for j, b in enumerate(lower):
            p, q = a['box'], b['box']
            a_cut, b_cut = p[3] >= cut_bottom - near, q[1] <= cut_top + near
            if cut_bottom <= cut_top:
                if frame_rgb is None or not (a_cut and b_cut) or _width_share(p, q) < SAME_WIDTH:
                    continue
                if max(cut_top - p[3], q[1] - cut_top) <= FRAME_TOLERANCE or _crosses_cut(frame_rgb, p, q, cut_top, is_bubble):
                    links.append((i, j))
                continue
            of_a, of_b = _shares(p, q, cut_top, cut_bottom)
            if not (a_cut or b_cut) or max(of_a, of_b) < SAME_SHARE:
                continue
            if not b_cut and p[1] > cut_top + near:
                covered['upper', i] = covered.get(('upper', i), 0.0) + of_a
            elif not a_cut and q[3] < cut_bottom - near:
                covered['lower', j] = covered.get(('lower', j), 0.0) + of_b
            else:
                links.append((i, j))
    # 完整的那些要蓋住切到的一半以上才丟：只蓋到一小角的不能取代它
    drop = {k for k, share in covered.items() if share >= SAME_SHARE}
    groups = []
    for i, j in links:
        if ('upper', i) in drop or ('lower', j) in drop:
            continue
        mine = {('upper', i), ('lower', j)}
        for g in [g for g in groups if g & mine]:
            mine |= g
            groups.remove(g)
        groups.append(mine)
    side = {'upper': upper, 'lower': lower}
    joined = set().union(*groups) if groups else set()
    kept = [d for name in ('upper', 'lower') for k, d in enumerate(side[name]) if (name, k) not in drop and (name, k) not in joined]
    return kept + [_join([side[name][k] for name, k in sorted(g)]) for g in groups]


def _moved(dets, y0, **extra):
    return [dict(d, box=[d['box'][0], d['box'][1] + y0, d['box'][2], d['box'][3] + y0], **extra) for d in dets]


def detect(detector, rgb, parts):
    texts, bubbles, ms = [], [], {'page': 0, 'tiles': 0}
    for k, p in enumerate(parts):
        det = detector.detect(np.ascontiguousarray(rgb[p['y0']:p['y1']]))
        for key in ms:
            ms[key] += int((det.get('ms') or {}).get(key, 0))
        # 整頁框與補找框一起接：同一個字可能上段是整頁框、下段是補找框
        text = _moved(det.get('page') or [], p['y0'], page=True) + _moved(det.get('tiles') or [], p['y0'], page=False)
        bubble = _moved(det.get('bubbles') or [], p['y0'])
        if k == 0:
            texts, bubbles = text, bubble
            continue
        above = parts[k - 1]
        near = max(CUT_NEAR, CUT_NEAR_SHARE * min(above['y1'] - above['y0'], p['y1'] - p['y0']))
        at = (p['y0'], above['y1'], near, rgb if above['end'] == 'frame' else None)
        texts, bubbles = merge_at_cut(texts, text, *at), merge_at_cut(bubbles, bubble, *at, is_bubble=True)

    def rows(want):
        out = [{key: v for key, v in d.items() if key != 'page'} for d in texts if d['page'] is want]
        return sorted(out, key=lambda d: -d['score'])
    return {'page': D.nms(rows(True), D.NMS_IOU), 'tiles': rows(False), 'bubbles': D.nms(bubbles, D.NMS_IOU), 'ms': ms}
