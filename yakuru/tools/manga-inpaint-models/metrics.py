#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""metrics.py：擦字結果的輔助數字（只當輔助，畫質要看圖）。寫 out/p34-inpaint/<來源>/summary.json。

每個 target × 方法 × 遮罩：
  resid    ：把輸出整頁重新餵首選找字模型（manga-detect-models/run_ogkalu.py 的 TorchDetector，不改它；兩個找字來源都用它當裁判），
             text_bubble／text_free、分數 ≥ 0.4、而且框面積 ≥ 50% 落在「殘字範圍」內的偵測數。原圖同樣算一次當對照。
             殘字範圍＝target 框與它對上的參考塊的外接框外擴 8px。
  maxScore ：與殘字範圍交集 ≥ 30% 偵測框面積的文字偵測（分數 ≥ 0.05）最高分。
  stillInk ：ink_core（masks/core，限 target 視窗）像素裡，輸出和原圖 RGB 最大差 < 24 的比例（字還在＝沒擦掉；
             遮罩沒蓋到的筆畫也會算進來）。ink_core 本身有錯的塊（見 masks.json）這個數字不準。
  edge     ：遮罩邊界一圈（外擴 1 減內縮 1）的 Sobel 梯度平均 ÷ 遮罩外 5～10px 那圈的梯度平均（限 target 框外擴 24px）。
             > 1 表示接縫比周圍明顯；周圍本來就很平（梯度 < 1）時不算。
  small    ：小殘留（第二輪加；resid 量不到標音、刪節號、半個字）。「參考塊外擴 8px」內原圖屬於字的像素
             （ctd 文字遮罩∩和框外一圈平均色 RGB 最大差 > 48；ctd 只當量測參考）裡，輸出和原圖 RGB 最大差 < 24 的比例
             （sameFrac）與 8 連通元件數（≥ 6px，sameComps）。彙總另列「有小殘留的塊數」（sameComps ≥ 1）。
  只算該做法實際跑過的塊與遮罩（coverage：LaMa（ONNX 512）第二輪沒重跑，只有集合 A、B 與第一輪五種遮罩）。
合成洞（run_inpaint.py --synthetic 寫的 runs/synth-<method>.json；這裡只彙總）：
  psnr     ：洞內像素 RGB 的 PSNR（dB；完全相同記 99）。
  ssim     ：灰階 SSIM（高斯窗 σ=1.5、11×11，C1=(0.01·255)²、C2=(0.03·255)²，自己用 cv2 算），取洞內像素的平均。
  hf       ：洞內 Laplacian（3×3）變異數 輸出 ÷ 原圖；< 1 表示網點／細節被抹平，> 1 表示多出雜訊；原圖變異數 < 1 不算。
  依洞底下原圖的特徵（targets.region_features → bg_class）分組。

用法：
  python metrics.py --set <樣本根> --det ogkalu|ctd [--device cuda] [--og-model-dir <ogkalu 模型資料夾>]
"""
import argparse
import math
import os
import statistics
import subprocess
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import common as C  # noqa: E402

RESID_MIN = 0.4
TEXT_CLS = ('text_bubble', 'text_free')


def git_commit(repo):
    try:
        out = subprocess.run(['git', '-C', repo, 'rev-parse', 'HEAD'], capture_output=True, text=True, timeout=20)
        if out.returncode == 0:
            return out.stdout.strip()
    except Exception:
        pass
    return None


# ---------------------------------------------------------------------------
# 純函式
# ---------------------------------------------------------------------------
def psnr_masked(a, b, m):
    d = (a.astype(np.float64) - b.astype(np.float64))[m]
    mse = float((d ** 2).mean()) if d.size else 0.0
    if mse <= 1e-12:
        return 99.0
    return min(99.0, 10.0 * math.log10(255.0 ** 2 / mse))


def ssim_map(x, y):
    """灰階 float64 → SSIM map（同尺寸）。"""
    import cv2
    x = x.astype(np.float64)
    y = y.astype(np.float64)
    C1, C2 = (0.01 * 255) ** 2, (0.03 * 255) ** 2

    def g(z):
        return cv2.GaussianBlur(z, (11, 11), 1.5, borderType=cv2.BORDER_REFLECT)
    mx, my = g(x), g(y)
    sxx = g(x * x) - mx * mx
    syy = g(y * y) - my * my
    sxy = g(x * y) - mx * my
    return ((2 * mx * my + C1) * (2 * sxy + C2)) / ((mx * mx + my * my + C1) * (sxx + syy + C2))


def to_gray(img):
    import cv2
    return cv2.cvtColor(img, cv2.COLOR_RGB2GRAY)


def hole_scores(orig, out, hole, pad=12):
    """合成洞：orig、out 整頁 RGB；hole 整頁 bool。"""
    import cv2
    ys, xs = np.nonzero(hole)
    if not len(xs):
        return {'px': 0}
    H, W = hole.shape
    x0, y0 = max(0, xs.min() - pad), max(0, ys.min() - pad)
    x1, y1 = min(W, xs.max() + 1 + pad), min(H, ys.max() + 1 + pad)
    a, b, m = orig[y0:y1, x0:x1], out[y0:y1, x0:x1], hole[y0:y1, x0:x1]
    ga, gb = to_gray(a), to_gray(b)
    s = ssim_map(ga, gb)
    la = cv2.Laplacian(ga.astype(np.float64), cv2.CV_64F, ksize=3)[m]
    lb = cv2.Laplacian(gb.astype(np.float64), cv2.CV_64F, ksize=3)[m]
    va, vb = float(la.var()), float(lb.var())
    return {
        'px': int(m.sum()),
        'psnr': C.r2(psnr_masked(a, b, m)),
        'ssim': C.r4(float(s[m].mean())),
        'hf': C.r4(vb / va) if va >= 1.0 else None,
        'mae': C.r2(float(np.abs(a.astype(np.float64) - b.astype(np.float64))[m].mean())),
    }


def edge_ratio(out, M, box, pad=24):
    import cv2
    H, W = M.shape
    x0, y0, x1, y1 = max(0, box[0] - pad), max(0, box[1] - pad), min(W, box[2] + pad), min(H, box[3] + pad)
    mm = M[y0:y1, x0:x1]
    if not mm.any():
        return None
    g = to_gray(out[y0:y1, x0:x1]).astype(np.float32)
    gx = cv2.Sobel(g, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(g, cv2.CV_32F, 0, 1, ksize=3)
    mag = np.sqrt(gx * gx + gy * gy)
    u8 = mm.astype(np.uint8)

    def dil(r):
        k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))
        return cv2.dilate(u8, k) > 0
    k3 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
    band = dil(1) & ~(cv2.erode(u8, k3) > 0)
    outer = dil(10) & ~dil(5)
    if not band.any() or not outer.any():
        return None
    mo = float(mag[outer].mean())
    if mo < 1.0:
        return None
    return C.r4(float(mag[band].mean()) / mo)


def still_ink(orig, out, core):
    if not core.any():
        return None
    d = np.abs(orig.astype(np.int16) - out.astype(np.int16)).max(axis=2)
    return C.r4(float((d[core] < 24).mean()))


def resid_for_box(dets, box):
    n, mx = 0, 0.0
    a = C.box_area
    for d in dets:
        if d['cls'] not in TEXT_CLS:
            continue
        inter = C.box_inter(d['box'], box)
        da = max(1e-6, a(d['box']))
        if inter >= 0.3 * da:
            mx = max(mx, d['score'])
        if d['score'] >= RESID_MIN and inter >= 0.5 * da:
            n += 1
    return n, round(mx, 4)


def resid_region(t, W, H):
    """殘字看的範圍：target 框與它對上的參考塊的外接框，外擴 8px（ctd 框貼字，殘字框常比它大；兩個來源同一規則）。"""
    bs = [t['box']] + [r['box'] for r in (t.get('refsAll') or [t['ref']]) if r.get('box')]
    x0 = min(b[0] for b in bs) - 8
    y0 = min(b[1] for b in bs) - 8
    x1 = max(b[2] for b in bs) + 8
    y1 = max(b[3] for b in bs) + 8
    return [max(0, x0), max(0, y0), min(W, x1), min(H, y1)]


SMALL_LEFT_MIN = 6      # 小殘留元件至少 6px（網點一顆 2×2～2×3 不算）
TEXT_BG_DIFF = 48       # 「字的像素」：和底（框外一圈平均色）RGB 最大差 > 48
UNCHANGED = 24          # 輸出和原圖 RGB 最大差 < 24＝沒變
LOCAL_K = (0.8, 7, 101)  # 擦完後「周圍的底」：輸出做中值模糊，核＝0.8×字級（奇數，夾在 7～101）


def ref_region(t, W, H, pad=8):
    """參考塊（refsAll 或主要參考塊）的外接框外擴 pad，夾在頁內。小殘留量這個範圍。"""
    bs = [r['box'] for r in (t.get('refsAll') or [t['ref']]) if r.get('box')] or [t['box']]
    x0 = int(math.floor(min(b[0] for b in bs))) - pad
    y0 = int(math.floor(min(b[1] for b in bs))) - pad
    x1 = int(math.ceil(max(b[2] for b in bs))) + pad
    y1 = int(math.ceil(max(b[3] for b in bs))) + pad
    return [max(0, x0), max(0, y0), min(W, x1), min(H, y1)]


def text_pixels(img, ctd_page, region, bg_mean, dark=None):
    """量測用「屬於字的像素」：ctd 文字遮罩 ∩ region ∩ 和底色 RGB 最大差 > TEXT_BG_DIFF（扣掉 ctd 遮罩裡其實是底的像素）。
    dark（字比底暗＝True、比底亮＝False、不知道＝None）給了時，只留亮度在字那一側的像素：ctd 遮罩常把白邊一起標進來，
    白邊在灰底上也和底差很多，但擦完本來就該是白的，不能算成「沒擦掉的字」。
    bg_mean 沒有時不扣。只當量測參考（ctd 是 GPL 模型的輸出，不進產品）。"""
    H, W = img.shape[:2]
    m = np.zeros((H, W), bool)
    if ctd_page is None:
        return m
    x0, y0, x1, y1 = region
    m[y0:y1, x0:x1] = ctd_page[y0:y1, x0:x1]
    if bg_mean is not None:
        sub = img[y0:y1, x0:x1].astype(np.int16)
        bg = np.array(bg_mean, np.int16)
        d = np.abs(sub - bg[None, None]).max(axis=2)
        m[y0:y1, x0:x1] &= d > TEXT_BG_DIFF
        if dark is not None:
            w = np.array([0.299, 0.587, 0.114], np.float32)
            lum = sub.astype(np.float32) @ w
            bl = float(bg.astype(np.float32) @ w)
            m[y0:y1, x0:x1] &= (lum < bl) if dark else (lum > bl)
    return m


def text_dark(mask_info):
    """masks.json 每塊的 ink 資訊 → 字比底暗（True）／亮（False）／不知道（None；ink2 退回整框時）。"""
    v = ((mask_info or {}).get('ink2') or {}).get('textDark')
    return None if v is None else bool(v)


def left_stats(left, min_area=SMALL_LEFT_MIN):
    """left（bool）→ {'leftPx', 'leftComps'（≥ min_area 的 8 連通元件數）}。"""
    import cv2
    if not left.any():
        return {'leftPx': 0, 'leftComps': 0}
    n, _, st, _ = cv2.connectedComponentsWithStats(left.astype(np.uint8), connectivity=8)
    return {'leftPx': int(left.sum()), 'leftComps': int((st[1:, 4] >= min_area).sum())}


def small_residue(orig, out, tp, f=None):
    """擦完後的小殘留：字的像素 tp 裡輸出和原圖幾乎沒變（RGB 最大差 < 24）的比例與元件數（≥ 6px）。tp 空回 None。
    f（字級）給了時，還要求那個像素在輸出裡「和周圍的底不同」（和輸出中值模糊 RGB 最大差 > 48）：
    黑描邊壓在黑底上、字邊的暗像素落在暗的頭髮上，擦完本來就該是暗的，不算殘留。"""
    import cv2
    n = int(tp.sum())
    if n == 0:
        return None
    d = np.abs(orig.astype(np.int16) - out.astype(np.int16)).max(axis=2)
    same = tp & (d < UNCHANGED)
    if f is not None and same.any():
        ys, xs = np.nonzero(tp)
        k = int(round(LOCAL_K[0] * float(f))) | 1
        k = min(LOCAL_K[2], max(LOCAL_K[1], k))
        H, W = out.shape[:2]
        x0, y0 = max(0, xs.min() - k), max(0, ys.min() - k)
        x1, y1 = min(W, xs.max() + k + 1), min(H, ys.max() + k + 1)
        sub = np.ascontiguousarray(out[y0:y1, x0:x1])
        med = cv2.medianBlur(sub, k)
        contrast = np.zeros(same.shape, bool)
        contrast[y0:y1, x0:x1] = np.abs(sub.astype(np.int16) - med.astype(np.int16)).max(axis=2) > TEXT_BG_DIFF
        same &= contrast
    r = left_stats(same)
    return {'textPx': n, 'sameFrac': C.r4(same.sum() / n), 'sameComps': r['leftComps'], 'samePx': r['leftPx']}


def coverage(out, meth, targets):
    """這個做法的輸出涵蓋哪些塊與遮罩：runs/<做法>-*.json 有 targetKeys／masks（第二輪起）就照它；
    沒有（第一輪的 LaMa（ONNX 512），第二輪沒重跑）就當作只有第一輪的集合 A、B 與第一輪的五種遮罩。"""
    rd = os.path.join(out, 'runs')
    keys, kinds = None, None
    if os.path.isdir(rd):
        for fn in sorted(os.listdir(rd)):
            if fn.startswith(meth + '-') and fn.endswith('.json') and not fn.startswith('synth-'):
                rest = fn[len(meth) + 1:-5]
                if rest not in ('cuda', 'cpu'):
                    continue
                r = C.read_json(os.path.join(rd, fn))
                if r.get('targetKeys') is not None:
                    keys = set(r['targetKeys']) if keys is None else keys | set(r['targetKeys'])
                    kinds = set(r.get('masks') or C.MASK_KINDS) if kinds is None else kinds | set(r.get('masks') or [])
    if keys is None:
        keys = {t['key'] for t in targets if t['set'] in C.SETS_R1}
        kinds = set(C.MASK_KINDS_R1)
    return keys, kinds | {'whole-ink'}


def _med(v):
    v = [x for x in v if x is not None]
    return C.r4(statistics.median(v)) if v else None


def _mean(v):
    v = [x for x in v if x is not None]
    return C.r4(sum(v) / len(v)) if v else None


def Q_text(img, ctd_page, t, W, H, dark=None):
    return text_pixels(img, ctd_page, ref_region(t, W, H), (t.get('bg') or {}).get('mean'), dark)


# ---------------------------------------------------------------------------
def main():
    ap = argparse.ArgumentParser(description='擦字輔助數字 → summary.json')
    ap.add_argument('--set', required=True)
    ap.add_argument('--det', required=True, choices=sorted(C.DET_RUNS), help='找字來源')
    ap.add_argument('--device', default='cuda', choices=['cuda', 'cpu'])
    ap.add_argument('--og-model-dir', default=None)
    a = ap.parse_args()
    root = os.path.abspath(a.set)
    out = C.out_dir(root, a.det)
    import targets as T
    tj = C.read_json(os.path.join(out, 'targets.json'))
    mj = C.read_json(os.path.join(out, 'masks.json'))
    pages = C.load_pages(root)
    by_page = {}
    for t in tj['targets']:
        by_page.setdefault(t['page'], []).append(t)

    # 有哪些輸出
    outputs = []   # (method, mask)
    pdir = os.path.join(out, 'pages')
    cov = {}
    for meth in C.METHODS:
        cov[meth] = coverage(out, meth, tj['targets'])
        for k in list(C.MASK_KINDS) + ['whole-ink']:
            if k in cov[meth][1] and os.path.isdir(os.path.join(pdir, meth, k)):
                outputs.append((meth, k))
    print('輸出組合：%s' % ', '.join('%s/%s' % o for o in outputs))

    sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'manga-detect-models'))
    os.environ['HF_HUB_OFFLINE'] = '1'
    os.environ['TRANSFORMERS_OFFLINE'] = '1'
    import run_ogkalu as OG
    og_dir = a.og_model_dir or os.path.join(os.path.dirname(root), 'manga-local-models', 'ogkalu-ctbd')
    det = OG.TorchDetector(og_dir, a.device, 'pil')

    per_target = {}
    import masks as Mk
    for pid in sorted(by_page):
        img = C.read_rgb(C.page_path(root, pages[pid]))
        H, W = img.shape[:2]
        core = C.read_mask_png(os.path.join(out, 'masks', 'core', pid + '.png'))
        mk = {k: C.read_mask_png(os.path.join(out, 'masks', k, pid + '.png')) for k in C.MASK_KINDS}
        ctd_page = Mk.load_ctd_mask(root, pid, img.shape)
        tps = {t['key']: Q_text(img, ctd_page, t, W, H, text_dark(mj['targets'][t['key']]['ink'])) for t in by_page[pid]}
        _, _, dets0 = det.detect(C.page_path(root, pages[pid]), 0.05)
        dets0 = [{'box': list(b), 'score': float(s), 'cls': OG.CLASSES.get(int(l))} for b, s, l in dets0]
        for t in by_page[pid]:
            n0, s0 = resid_for_box(dets0, resid_region(t, W, H))
            per_target[t['key']] = {'orig': {'resid': n0, 'maxScore': s0}}
        for meth, k in outputs:
            p = os.path.join(pdir, meth, k, pid + '.png')
            if not os.path.isfile(p):
                continue
            o = C.read_rgb(p)
            _, _, dd = det.detect(p, 0.05)
            dd = [{'box': list(b), 'score': float(s), 'cls': OG.CLASSES.get(int(l))} for b, s, l in dd]
            M = mk['ink'] if k == 'whole-ink' else mk[k]
            for t in by_page[pid]:
                if t['key'] not in cov[meth][0]:
                    continue
                win, _ = Mk.window_of(t['box'], float(t['font']), img.shape)
                wm = np.zeros((H, W), bool)
                wm[win[1]:win[3], win[0]:win[2]] = True
                n, s = resid_for_box(dd, resid_region(t, W, H))
                per_target[t['key']].setdefault(meth, {})[k] = {
                    'resid': n, 'maxScore': s,
                    'stillInk': still_ink(img, o, core & wm),
                    'edge': edge_ratio(o, M, t['box']),
                    'small': small_residue(img, o, tps[t['key']], float(t['font'])),
                }
        print('%-20s 殘字量完' % pid)

    # 彙總：方法 × 遮罩
    agg = {}

    def agg_rows(rows):
        sm = [r['small'] for r in rows if r.get('small')]
        return {
            'n': len(rows),
            'residTotal': sum(r['resid'] for r in rows),
            'residBlocks': sum(1 for r in rows if r['resid'] > 0),
            'maxScoreMean': _mean([r['maxScore'] for r in rows]),
            'stillInkMean': _mean([r['stillInk'] for r in rows]),
            'edgeMedian': _med([r['edge'] for r in rows]),
            'smallN': len(sm),
            'smallBlocks': sum(1 for x in sm if x['sameComps'] > 0),
            'smallComps': sum(x['sameComps'] for x in sm),
            'sameFracMean': _mean([x['sameFrac'] for x in sm]),
        }
    for meth, k in outputs:
        rows, by_set = [], {}
        for t in tj['targets']:
            r = per_target[t['key']].get(meth, {}).get(k)
            if r:
                rows.append(r)
                by_set.setdefault(t['set'], []).append(r)
        a_ = agg_rows(rows)
        a_['bySet'] = {sname: agg_rows(v) for sname, v in sorted(by_set.items())}
        a_['r1'] = agg_rows(by_set.get('A', []) + by_set.get('B', []))
        agg.setdefault(meth, {})[k] = a_
    orig_rows = [per_target[t['key']]['orig'] for t in tj['targets']]
    agg_orig = {'residTotal': sum(r['resid'] for r in orig_rows), 'residBlocks': sum(1 for r in orig_rows if r['resid'] > 0),
                'maxScoreMean': _mean([r['maxScore'] for r in orig_rows])}

    # 合成洞
    synth = {}
    sj = C.read_json(os.path.join(out, 'synthetic.json'))
    hole_bg = {}
    imgs = {}
    for h in sj['holes']:
        pid = h['page']
        if pid not in imgs:
            imgs[pid] = C.read_rgb(C.page_path(root, pages[pid]))
        img = imgs[pid]
        fx0, fy0, fx1, fy1 = h['footprint']
        m = np.zeros(img.shape[:2], bool)
        m[fy0:fy1, fx0:fx1] = True
        f = T.region_features(img, m)
        hole_bg['%s/%d' % (h['key'], h['n'])] = {'bg': f, 'bgClass': T.bg_class(f)}
    for meth in C.METHODS:
        p = os.path.join(out, 'runs', 'synth-%s.json' % meth)
        if not os.path.isfile(p):
            continue
        rows = C.read_json(p)['holes']
        r1keys = {t['key'] for t in tj['targets'] if t['set'] in C.SETS_R1}
        for shape in ('ink', 'box'):
            rs = [r for r in rows if r.get('shape') == shape and 'psnr' in r]
            groups = {'all': rs, 'r1': [r for r in rs if r['key'] in r1keys]}
            for r in rs:
                cls = hole_bg['%s/%d' % (r['key'], r['n'])]['bgClass']
                groups.setdefault(cls, []).append(r)
            synth.setdefault(meth, {})[shape] = {
                g: {'n': len(v), 'psnr': _mean([r['psnr'] for r in v]), 'ssim': _mean([r['ssim'] for r in v]),
                    'hfMedian': _med([r['hf'] for r in v]), 'mae': _mean([r['mae'] for r in v])}
                for g, v in groups.items()}
            synth[meth][shape + 'Errors'] = sum(1 for r in rows if r.get('shape') == shape and 'error' in r)
        for r in rows:
            if 'psnr' in r:
                per_target.setdefault(r['key'], {}).setdefault('synth', {}).setdefault(meth, {}).setdefault(
                    r['shape'], []).append({'n': r['n'], 'psnr': r['psnr'], 'ssim': r['ssim'], 'hf': r['hf']})

    # 速度
    speed = {}
    rdir = os.path.join(out, 'runs')
    for fn in sorted(os.listdir(rdir)) if os.path.isdir(rdir) else []:
        if fn.startswith('synth-') or not fn.endswith('.json'):
            continue
        r = C.read_json(os.path.join(rdir, fn))
        crops = [c for p in r.get('pages', {}).values() for c in p.get('crops', [])]
        speed[fn[:-5]] = {
            'method': r['method'], 'device': r['device'], 'precision': r.get('precision'),
            'pages': len(r.get('pages') or {}), 'timeMask': r.get('timeMask'),
            'msMedian': r.get('msMedian'), 'msSum': r.get('msSum'),
            'msMaskMedian': _med([p.get('msMask') for p in r.get('pages', {}).values()]),
            'cropMsMedian': _med([c['ms'] for c in crops]), 'cropPxMedian': _med([c['px'] for c in crops]),
            'crops': len(crops),
            'whole': r.get('whole'), 'loadMs': r.get('loadMs'), 'importMs': r.get('importMs'), 'firstMs': r.get('firstMs'),
            'modelBytes': r.get('modelBytes'), 'modelSha256': r.get('modelSha256'), 'threads': r.get('threads'),
            'cudaMaxMemoryAllocatedMiB': r.get('cudaMaxMemoryAllocatedMiB'),
            'cudaMaxMemoryReservedMiB': r.get('cudaMaxMemoryReservedMiB'), 'nvidiaSmi': r.get('nvidiaSmi'),
            'errors': r.get('errors'),
        }

    # 遮罩統計彙總
    mstats = {}
    for k in C.MASK_KINDS:
        rows = [v['stats'][k] for v in mj['targets'].values()]
        mstats[k] = {'areaSum': sum(r['area'] for r in rows), 'coverCtdMean': _mean([r['coverCtd'] for r in rows]),
                     'extraVsCtdMean': _mean([r['extraVsCtd'] for r in rows]),
                     'leftBlocks': sum(1 for r in rows if (r.get('leftComps') or 0) > 0),
                     'leftComps': sum(r.get('leftComps') or 0 for r in rows),
                     'leftPx': sum(r.get('leftPx') or 0 for r in rows)}

    C.write_json(os.path.join(out, 'summary.json'), {
        'det': a.det,
        'notes': {
            'resid': 'ogkalu（run_ogkalu.TorchDetector，pil 前處理）重新找字：text_bubble／text_free 分數 ≥ 0.4、框面積 ≥ 50% 在殘字範圍（target 框∪對上的參考塊，外擴 8px）內的個數',
            'maxScore': '與殘字範圍交集 ≥ 30% 偵測框面積的文字偵測最高分（分數 ≥ 0.05 才看）',
            'stillInk': 'ink_core 像素裡輸出和原圖 RGB 最大差 < 24 的比例（越低越好；ink_core 錯的塊不準）',
            'edge': '遮罩邊界 ±1px 的 Sobel 梯度平均 ÷ 遮罩外 5～10px 的梯度平均（限 target 框外擴 24px；周圍梯度 < 1 不算）',
            'synth': 'PSNR（RGB，洞內）、SSIM（灰階、高斯 11×11 σ1.5，洞內平均）、hf（洞內 Laplacian 變異數 輸出/原圖，原圖 < 1 不算）；'
                     'r1＝只算集合 A、B 的洞（和第一輪沒重跑的 LaMa（ONNX 512）同一批）',
            'small': '參考塊外擴 8px 內「字的像素」（ctd 文字遮罩∩和框外一圈平均色 RGB 最大差 > 48∩亮度在字那一側（ink2 判的字比底暗或亮；白邊不算））'
                     '輸出和原圖 RGB 最大差 < 24、且在輸出裡和周圍的底（中值模糊，核 0.8×字級，7～101）RGB 最大差 > 48 的比例'
                     '（sameFrac）與 8 連通元件數（≥ 6px，sameComps）；smallBlocks＝sameComps ≥ 1 的塊數',
            'coverage': '只算該做法實際跑過的塊與遮罩；LaMa（ONNX 512）第二輪沒重跑：只有集合 A、B 與第一輪五種遮罩，也沒有灰階後處理',
        },
        'coverage': {m: {'targets': len(v[0]), 'masks': sorted(v[1])} for m, v in cov.items()},
        'aggregate': agg, 'aggregateOrig': agg_orig, 'synthetic': synth, 'syntheticHoleBg': hole_bg,
        'speed': speed, 'maskStats': mstats, 'perTarget': per_target,
    })
    print('寫好 summary.json')
    return 0


if __name__ == '__main__':
    sys.exit(main())
