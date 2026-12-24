# -*- coding: utf-8 -*-
"""把一個找字 run 的框收緊到「字的墨跡」外框，寫成新的 run（試驗用，不進產品路徑）。

為什麼：ogkalu/comic-text-and-bubble-detector 的框常連對話框留白一起框（面積中位數約參考框的 1.6 倍），
看起來不貼字；收緊後才能和貼字的模型（comic-text-detector）公平比「框得準不準」。

做法（每個框各自做，只看框裡面，新框一定在原框內）：
1. 底色：框內像素灰階分 16 階，取像素最多那一階的 RGB 中位數。黑底白字、彩色底都一樣處理。
2. 墨跡：和底色的最大色差（R、G、B 取最大）≥ --diff 的像素。接近底色（色差 < diff/2）的像素
   不到 --bg-min 時，表示框內不是「一片底色上寫字」（字壓在畫上、網點很重），保留原框。
3. 8 連通找墨跡塊，丟掉：
   - 面積 < --min-area 的雜點；
   - 碰到框邊的長細線（對話框外框線、格線）：長邊 ≥ --line-len × 該方向框長、平均粗細 ≤ --line-thick；
   - 碰到框邊、又比字大很多的塊（對話框外框的弧、畫）：長邊 ≥ --big-char × 字的大小
     （字的大小＝不碰框邊、面積 ≥ 6 的塊長邊的第 90 百分位；這種塊少於 3 個時不做這條）；
   - 碰到框邊、離最近的「不碰框邊的塊」超過 --near-gap × 字的大小（對話框外框的一小段弧、框外的畫）；
   - 碰到框邊、位在字的範圍（不碰框邊的塊的外接矩形）斜角外側的塊：橫、縱兩個方向和字的範圍
     重疊都不到 0.25 × 字的大小（對話框四個角的弧、黑底的角）；
   - 把其他塊圍在裡面的細圈（整個對話框外框都在框內）：長寬都 ≥ 框的一半、填滿率 < 0.15、
     圍住過半其他塊、而且比字大 2 倍以上。
   振假名、標點、濁點都是獨立的小塊，不碰框邊就留著；碰到框邊、緊鄰字的塊（被框切到一點的字）也留著。
   丟掉的線或大塊若伸進字的範圍裡（畫的線條和字黏在一起，字會跟著被丟），它碰到的那幾邊不收、
   保留原框的邊（note 的 hold=），寧可鬆也不切到字。
4. 留下的塊取外接矩形，四邊各留 --margin px（夾在原框內）。
5. 收不出可靠結果就保留原框，note 寫原因：框太小、底色不均、沒有墨跡、收完太小
   （邊 < --min-side 或面積 < --min-frac × 原框）。

輸出：<樣本根>/runs/<--run>/<id>.json（格式同來源 run；每塊多 boxBefore＝原框、note＝tight… 或 kept:原因），
run.json 的 note 寫明是收緊過的與參數；每頁 ms＝來源 ms＋收緊耗時（收緊耗時不含讀圖，見 msNote）。
--run 已存在且不是空資料夾時不寫，要加 --overwrite（避免蓋到別人在用的 run）。
"""
import argparse
import json
import math
import re
import sys
import time
from pathlib import Path

import numpy as np

try:
    import cv2
except ImportError:  # 沒有 cv2 也能跑（慢）
    cv2 = None
from PIL import Image

DEFAULTS = dict(margin=3, diff=80, bg_min=0.5, min_area=3, line_len=0.5, line_thick=4.0, big_char=2.0,
                near_gap=0.5, min_side=6, min_frac=0.05)


def die(msg, code=1):
    print(f'錯誤：{msg}', file=sys.stderr)
    sys.exit(code)


def load_json(p):
    return json.loads(Path(p).read_text(encoding='utf-8'))


def int_box(box, w, h):
    """四捨五入成整數、夾在圖內，保證 x1>x0、y1>y0。"""
    x0, y0, x1, y1 = (int(round(v)) for v in box)
    x0 = min(max(x0, 0), w - 1); y0 = min(max(y0, 0), h - 1)
    x1 = min(max(x1, x0 + 1), w); y1 = min(max(y1, y0 + 1), h)
    return [x0, y0, x1, y1]


def components(mask):
    """8 連通塊：回 [(x, y, w, h, 像素數)]，不含背景。"""
    m = mask.astype(np.uint8)
    if cv2 is not None:
        n, _, st, _ = cv2.connectedComponentsWithStats(m, connectivity=8)
        return [tuple(int(v) for v in st[i][:5]) for i in range(1, n)]
    h, w = m.shape
    seen = np.zeros(m.shape, dtype=bool)
    out = []
    for sy, sx in zip(*np.nonzero(m)):
        if seen[sy, sx]:
            continue
        stack = [(sy, sx)]
        seen[sy, sx] = True
        x0 = x1 = sx; y0 = y1 = sy; n = 0
        while stack:
            y, x = stack.pop(); n += 1
            x0, x1, y0, y1 = min(x0, x), max(x1, x), min(y0, y), max(y1, y)
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    yy, xx = y + dy, x + dx
                    if 0 <= yy < h and 0 <= xx < w and m[yy, xx] and not seen[yy, xx]:
                        seen[yy, xx] = True
                        stack.append((yy, xx))
        out.append((int(x0), int(y0), int(x1 - x0 + 1), int(y1 - y0 + 1), n))
    return out


def estimate_bg(sub):
    """底色：灰階分 16 階取像素最多那階，回那些像素的 RGB 中位數。"""
    q = (sub.sum(axis=2, dtype=np.uint16) // 48).astype(np.uint8)   # 灰階（三色平均）÷16，0～15
    k = int(np.bincount(q.ravel(), minlength=16).argmax())
    sel = sub[q == k]
    # 同一階的像素彼此差不到 16，中位數和平均差很小；中位數取每色的直方圖中點，比 np.median 快
    out = []
    for ch in range(3):
        cum = np.cumsum(np.bincount(sel[:, ch], minlength=256))
        out.append(float(np.searchsorted(cum, cum[-1] / 2)))
    return np.array(out)


def touches(c, w, h):
    return c[0] == 0 or c[1] == 0 or c[0] + c[2] >= w or c[1] + c[3] >= h


def _crosses(c, cbox, tol):
    """塊 c 和字的範圍 cbox 在橫、縱兩個方向都重疊超過 tol（伸進字的範圍裡面，不只是擦到邊）。"""
    ox = min(c[0] + c[2], cbox[2]) - max(c[0], cbox[0])
    oy = min(c[1] + c[3], cbox[3]) - max(c[1], cbox[1])
    return ox > tol and oy > tol


def min_gap(c, arr):
    """塊 c 到 arr（N×5：x, y, w, h, 像素數）裡最近一塊的外接矩形距離
    （橫向、縱向空隙取大的；重疊或相鄰是 0）。"""
    dx = np.maximum(0, np.maximum(arr[:, 0] - (c[0] + c[2]), c[0] - (arr[:, 0] + arr[:, 2])))
    dy = np.maximum(0, np.maximum(arr[:, 1] - (c[1] + c[3]), c[1] - (arr[:, 1] + arr[:, 3])))
    return int(np.maximum(dx, dy).min())


def tighten_box(arr, box, p=None):
    """arr：整頁 RGB（H×W×3 uint8）；box：[x0,y0,x1,y1]。回 (新框, note)。
    note 以 'tight' 開頭＝有收；'kept:' 開頭＝保留原框（整數化、夾在圖內）。"""
    p = dict(DEFAULTS, **(p or {}))
    H, W = arr.shape[:2]
    x0, y0, x1, y1 = orig = int_box(box, W, H)
    w, h = x1 - x0, y1 - y0
    if w < 2 * p['min_side'] or h < 2 * p['min_side']:
        return orig, f'kept:small {w}x{h}'
    sub = arr[y0:y1, x0:x1]
    bg = estimate_bg(sub)
    d = np.abs(sub.astype(np.int16) - bg.astype(np.int16)[None, None, :]).max(axis=2)
    near = float((d < p['diff'] / 2).mean())
    if near < p['bg_min']:
        return orig, f'kept:uneven-bg near={near:.2f}'
    comps = [c for c in components(d >= p['diff']) if c[4] >= p['min_area']]
    if not comps:
        return orig, 'kept:no-ink'
    # 字的大小
    core = [c for c in comps if not touches(c, w, h)]
    inner = sorted(max(c[2], c[3]) for c in core if c[4] >= 6)
    s_any = inner[max(0, math.ceil(0.9 * len(inner)) - 1)] if inner else None
    s = s_any if len(inner) >= 3 else None
    cbox = ([min(c[0] for c in core), min(c[1] for c in core),
             max(c[0] + c[2] for c in core), max(c[1] + c[3] for c in core)] if core else None)
    core_arr = np.array(core, dtype=np.int64).reshape(-1, 5)
    keep, dropped, hold = [], [], set()

    def hold_sides(c):
        # 丟掉的線／大塊伸進字的範圍裡（畫的線條可能和字黏在一起，字會被一起丟掉）：
        # 它碰到的那幾邊不收，保留原框的邊，寧可鬆也不切到字
        if cbox and s_any and _crosses(c, cbox, 0.25 * s_any):
            for side, hit in (('L', c[0] == 0), ('T', c[1] == 0), ('R', c[0] + c[2] >= w), ('B', c[1] + c[3] >= h)):
                if hit:
                    hold.add(side)

    for c in comps:
        cx, cy, cw, ch, n = c
        t = touches(c, w, h)
        if t and (cw >= p['line_len'] * w or ch >= p['line_len'] * h) and n / max(cw, ch) <= p['line_thick']:
            hold_sides(c)
            dropped.append('line'); continue
        if t and s and max(cw, ch) >= p['big_char'] * s:
            hold_sides(c)
            dropped.append('big'); continue
        if t and s_any and core:
            if min_gap(c, core_arr) > p['near_gap'] * s_any:
                dropped.append('far'); continue
            tol = 0.25 * s_any
            ox = min(cx + cw, cbox[2]) - max(cx, cbox[0])
            oy = min(cy + ch, cbox[3]) - max(cy, cbox[1])
            if ox <= tol and oy <= tol:
                dropped.append('corner'); continue
        if s and cw >= w / 2 and ch >= h / 2 and n < 0.15 * cw * ch and max(cw, ch) >= 2 * s:
            others = [o for o in comps if o is not c]
            inside = sum(1 for o in others
                         if cx <= o[0] + o[2] / 2 <= cx + cw and cy <= o[1] + o[3] / 2 <= cy + ch)
            if others and inside > len(others) / 2:
                dropped.append('ring'); continue
        keep.append(c)
    if not keep:
        return orig, f'kept:no-ink (dropped {len(dropped)})'
    ix0 = min(c[0] for c in keep); iy0 = min(c[1] for c in keep)
    ix1 = max(c[0] + c[2] for c in keep); iy1 = max(c[1] + c[3] for c in keep)
    m = p['margin']
    nb = [max(x0, x0 + ix0 - m), max(y0, y0 + iy0 - m), min(x1, x0 + ix1 + m), min(y1, y0 + iy1 + m)]
    for side, k in (('L', 0), ('T', 1), ('R', 2), ('B', 3)):
        if side in hold:
            nb[k] = orig[k]
    nw, nh = nb[2] - nb[0], nb[3] - nb[1]
    if nw < p['min_side'] or nh < p['min_side']:
        return orig, f'kept:too-small {nw}x{nh}'
    frac = nw * nh / (w * h)
    if frac < p['min_frac']:
        return orig, f'kept:too-small frac={frac:.2f}'
    note = f'tight frac={frac:.2f} bg={"dark" if bg.mean() < 128 else "light"}'
    if dropped:
        note += ' dropped=' + ','.join(f'{k}{dropped.count(k)}' for k in sorted(set(dropped)))
    if hold:
        note += ' hold=' + ''.join(sd for sd in 'LTRB' if sd in hold)
    return nb, note


def main(argv=None):
    ap = argparse.ArgumentParser(description='把找字 run 的框收緊到墨跡外框，寫成新的 run')
    ap.add_argument('--set', required=True, help='樣本根目錄（有 pages.json、runs/）')
    ap.add_argument('--src', required=True, help='來源 run，例 ogkalu-t04')
    ap.add_argument('--run', required=True, help='新 run 名稱，例 ogkalu-t04-tight')
    ap.add_argument('--only', default=None, help='只做某個 set')
    ap.add_argument('--overwrite', action='store_true', help='--run 已存在時照寫（只蓋這次處理的頁與 run.json）')
    for k, v in DEFAULTS.items():
        ap.add_argument('--' + k.replace('_', '-'), type=type(v), default=v)
    a = ap.parse_args(argv)

    for name, v in (('--src', a.src), ('--run', a.run)):
        if not re.fullmatch(r'[A-Za-z0-9._-]+', v):
            die(f'{name} 只能用英數字與 . _ -', 2)
    if a.src == a.run:
        die('--run 不能和 --src 一樣', 2)
    root = Path(a.set)
    src_dir, run_dir = root / 'runs' / a.src, root / 'runs' / a.run
    if not src_dir.is_dir():
        die(f'來源 run 不存在：{src_dir}')
    if run_dir.is_dir() and any(run_dir.iterdir()) and not a.overwrite:
        die(f'{run_dir} 已有檔案；確定要蓋掉就加 --overwrite')
    params = {k: getattr(a, k) for k in DEFAULTS}
    src_info = load_json(src_dir / 'run.json') if (src_dir / 'run.json').is_file() else {}

    pages = [pg for pg in load_json(root / 'pages.json')['pages'] if a.only is None or pg.get('set') == a.only]
    outs, no_src, tms, notes = {}, [], [], {}
    for pg in pages:
        f = src_dir / f'{pg["id"]}.json'
        if not f.is_file():
            no_src.append(pg['id']); continue
        r = load_json(f)
        arr = np.asarray(Image.open(root / pg['file']).convert('RGB'))
        t0 = time.perf_counter()
        blocks = []
        for b in r.get('blocks', []):
            nb, note = tighten_box(arr, b['box'], params)
            nbk = dict(b)
            nbk['boxBefore'] = b['box']
            nbk['box'] = nb
            nbk['note'] = note
            blocks.append(nbk)
            key = note.split(' ')[0]
            notes[key] = notes.get(key, 0) + 1
        tms.append((time.perf_counter() - t0) * 1000)
        out = dict(r)
        out['run'] = a.run
        out['blocks'] = blocks
        out['tightenMs'] = round(tms[-1], 1)
        out['ms'] = round(r['ms'] + tms[-1], 1) if isinstance(r.get('ms'), (int, float)) else None
        outs[pg['id']] = out

    run_dir.mkdir(parents=True, exist_ok=True)
    for pid, out in outs.items():
        (run_dir / f'{pid}.json').write_text(json.dumps(out, ensure_ascii=False), encoding='utf-8')
    pstr = ' '.join(f'{k.replace("_", "-")}={v}' for k, v in params.items())
    info = {
        'model': (src_info.get('model') or a.src) + ' + tighten.py',
        'msNote': f'每頁 ms＝來源 run（{a.src}）的 ms＋收緊耗時。來源的量法：{src_info.get("msNote") or "未說明"}。'
                  '收緊耗時＝同一行程、圖已解碼成 RGB 陣列後，把那頁所有框收緊的時間（CPU、numpy＋OpenCV，不含再讀一次圖）；'
                  '每頁另記在結果檔的 tightenMs',
        'note': f'收緊過的框：src={a.src}；每框收緊到墨跡外框（tighten.py：{pstr}）；'
                '收不出可靠結果就保留原框；每塊 boxBefore＝原框、note＝tight… 或 kept:原因',
    }
    for k in ('device', 'loadMs'):
        if k in src_info:
            info[k] = src_info[k]
    (run_dir / 'run.json').write_text(json.dumps(info, ensure_ascii=False, indent=2), encoding='utf-8')

    tms.sort()
    print(f'寫 {len(outs)} 頁到 {run_dir}；框的結果：{dict(sorted(notes.items()))}')
    if tms:
        print(f'收緊耗時每頁：中位數 {tms[len(tms) // 2]:.1f} ms、最大 {tms[-1]:.1f} ms')
    if no_src:
        print(f'注意：來源 run 沒有這些頁、沒寫：{", ".join(no_src)}')


if __name__ == '__main__':
    main()
