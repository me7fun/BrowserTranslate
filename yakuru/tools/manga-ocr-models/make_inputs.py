# -*- coding: utf-8 -*-
"""讀字比較用的輸入框變體（P3-3）：寫成找字結果檔（step:"detect"），讓各讀字模型吃同一批框。

開發用：不進產品路徑。輸出一律寫在 <樣本根>/runs/p33-in-*/（名稱以 p33- 開頭）。

變體：
  p33-in-ref         參考答案 translate:true 的框原樣（id＝參考塊 id、kind＝參考的 kind、不帶 dir）
  p33-in-tight       --src（預設 ogkalu-t04）每個框收緊到墨跡外框
  p33-in-merge       --src 的 text_bubble 框，落在同一個對話框（raw 的 bubble 偵測）裡的併成一個
  p33-in-merge-tight 先併再收緊
（「原樣」直接用 --src，不另做。）

收緊（tighten_box）：估底色（框內灰階 16 階直方圖的眾數那一階的 RGB 中位數）→ 每像素和底色的 RGB 最大差
≥ --diff 的當墨跡 → 去掉貼著框邊的長細線（對話框外框線）→ 剩下墨跡的外框四周留 --margin px、夾回原框內。
保留原框（block 的 note 記原因）的情況：框太小、底色不均勻（接近底色的像素 < --bg-min）、沒有墨跡、收完面積
< --min-frac 原框。只會變小、不會變大；墨跡碰到框邊的那一邊維持原邊。

合併（merge_blocks）：text_bubble 框的中心落在某個 bubble 框（score ≥ --bubble-thr）裡、且自身面積 > --inside
在那個 bubble 裡 → 歸給它（同時在多個 bubble 裡取面積最小的）；同一個 bubble 的框 ≥ 2 個就併成聯集外框。
text_free 不併。

只用 numpy＋Pillow（有 cv2 就用它做連通元件，沒有就用純 Python 版）。
"""
import argparse
import json
import math
import random
import statistics
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ocrkit  # noqa: E402

try:
    import cv2  # 選用
except Exception:  # pragma: no cover
    cv2 = None

DEFAULTS = dict(margin=3, diff=80, bg_min=0.5, min_frac=0.1, min_side=6, line_len=0.5, line_thick=4.0, big_char=2.0)


# ---------------------------------------------------------------- 幾何

def area(b):
    return max(0.0, b[2] - b[0]) * max(0.0, b[3] - b[1])


def inter(a, b):
    x0, y0 = max(a[0], b[0]), max(a[1], b[1])
    x1, y1 = min(a[2], b[2]), min(a[3], b[3])
    return area([x0, y0, x1, y1]) if x1 > x0 and y1 > y0 else 0.0


def union_box(boxes):
    return [min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes)]


# ---------------------------------------------------------------- 連通元件

def components(mask):
    """8 連通元件。回 [(x, y, w, h, area)]（不含背景）。"""
    m = mask.astype(np.uint8)
    if cv2 is not None:
        n, _, stats, _ = cv2.connectedComponentsWithStats(m, connectivity=8)
        return [tuple(int(v) for v in stats[i][:5]) for i in range(1, n)]
    h, w = m.shape
    seen = np.zeros_like(m, dtype=bool)
    out = []
    ys, xs = np.nonzero(m)
    for sy, sx in zip(ys.tolist(), xs.tolist()):
        if seen[sy, sx]:
            continue
        stack = [(sy, sx)]
        seen[sy, sx] = True
        x0 = x1 = sx
        y0 = y1 = sy
        n = 0
        while stack:
            y, x = stack.pop()
            n += 1
            x0, x1, y0, y1 = min(x0, x), max(x1, x), min(y0, y), max(y1, y)
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    yy, xx = y + dy, x + dx
                    if 0 <= yy < h and 0 <= xx < w and m[yy, xx] and not seen[yy, xx]:
                        seen[yy, xx] = True
                        stack.append((yy, xx))
        out.append((x0, y0, x1 - x0 + 1, y1 - y0 + 1, n))
    return out


# ---------------------------------------------------------------- 收緊

def estimate_bg(sub):
    """底色：灰階分 16 階取眾數那一階，回那些像素的 RGB 中位數與該階佔比。"""
    gray = sub.mean(axis=2)
    q = np.clip((gray // 16).astype(int), 0, 15)
    counts = np.bincount(q.ravel(), minlength=16)
    k = int(counts.argmax())
    sel = sub[q == k]
    return np.median(sel, axis=0), counts[k] / q.size


def is_border_line(c, w, h, line_len, line_thick):
    """貼著框邊的長細線（對話框外框線、格線）：碰到框邊、長邊 ≥ line_len×那個方向的框長、平均粗細 ≤ line_thick。"""
    x, y, bw, bh, n = c
    touches = x == 0 or y == 0 or x + bw == w or y + bh == h
    if not touches:
        return False
    long_ = bw >= line_len * w or bh >= line_len * h
    thick = n / max(bw, bh)
    return long_ and thick <= line_thick


def tighten_box(arr, box, margin=DEFAULTS['margin'], diff=DEFAULTS['diff'], bg_min=DEFAULTS['bg_min'],
                min_frac=DEFAULTS['min_frac'], min_side=DEFAULTS['min_side'],
                line_len=DEFAULTS['line_len'], line_thick=DEFAULTS['line_thick'], big_char=DEFAULTS['big_char']):
    """把框收緊到墨跡外框。arr：整頁 RGB（H×W×3 uint8）；box：[x0,y0,x1,y1]。
    回 (新框 [整數], note)；note 以 'tight' 開頭表示有收，'kept:' 開頭表示保留原框（整數化後的原框）。"""
    H, W = arr.shape[:2]
    x0, y0, x1, y1 = ocrkit.int_box(box, W, H)
    orig = [x0, y0, x1, y1]
    w, h = x1 - x0, y1 - y0
    if w < 2 * min_side or h < 2 * min_side:
        return orig, f'kept:small {w}x{h}'
    sub = arr[y0:y1, x0:x1].astype(np.int16)
    bg, frac = estimate_bg(sub)
    d = np.abs(sub - bg[None, None, :]).max(axis=2)
    near = float((d < diff / 2).mean())
    if near < bg_min:
        return orig, f'kept:uneven-bg near={near:.2f}'
    ink = d >= diff
    comps = components(ink)
    keep = [c for c in comps if not is_border_line(c, w, h, line_len, line_thick)]
    # 字的大小：不碰框邊、面積 ≥ 6 px 的元件長邊的第 90 百分位（一個字常拆成幾個元件，取高位數才接近整個字）。
    # 碰到框邊、長邊 ≥ big_char×字大小的元件當成對話框外框或畫（角落的弧線、框外的黑塊），不算墨跡。
    inner = [max(c[2], c[3]) for c in keep
             if not (c[0] == 0 or c[1] == 0 or c[0] + c[2] == w or c[1] + c[3] == h) and c[4] >= 6]
    if len(inner) >= 3 and big_char > 0:
        s = sorted(inner)[max(0, math.ceil(0.9 * len(inner)) - 1)]
        keep = [c for c in keep
                if not ((c[0] == 0 or c[1] == 0 or c[0] + c[2] == w or c[1] + c[3] == h)
                        and max(c[2], c[3]) >= big_char * s)]
    # 防切字：框邊剛好切過一行字時，被切開的字的碎片會連成貼邊的細長條（或一大塊），被上面兩條誤丟。
    # 丟掉的元件離留下的墨跡外框 ≤ near px（含重疊）就放回來，重複到不再變。真的外框線、角落弧線通常離字較遠。
    s_char = sorted(inner)[max(0, math.ceil(0.9 * len(inner)) - 1)] if inner else 0
    near = max(6, s_char / 2)
    kept_ids = {id(c) for c in keep}
    dropped_c = [c for c in comps if id(c) not in kept_ids]
    while keep and dropped_c:
        kx0 = min(c[0] for c in keep) - near
        ky0 = min(c[1] for c in keep) - near
        kx1 = max(c[0] + c[2] for c in keep) + near
        ky1 = max(c[1] + c[3] for c in keep) + near
        back = [c for c in dropped_c if c[0] < kx1 and c[0] + c[2] > kx0 and c[1] < ky1 and c[1] + c[3] > ky0]
        if not back:
            break
        keep += back
        dropped_c = [c for c in dropped_c if c not in back]
    dropped = len(comps) - len(keep)
    if not keep:
        return orig, 'kept:no-ink' + (f' (dropped {dropped} border lines)' if dropped else '')
    ix0 = min(c[0] for c in keep)
    iy0 = min(c[1] for c in keep)
    ix1 = max(c[0] + c[2] for c in keep)
    iy1 = max(c[1] + c[3] for c in keep)
    nb = [max(x0, x0 + ix0 - margin), max(y0, y0 + iy0 - margin),
          min(x1, x0 + ix1 + margin), min(y1, y0 + iy1 + margin)]
    if (nb[2] - nb[0]) < min_side or (nb[3] - nb[1]) < min_side:
        return orig, f'kept:too-small {nb[2]-nb[0]}x{nb[3]-nb[1]}'
    fr = area(nb) / area(orig)
    if fr < min_frac:
        return orig, f'kept:too-small frac={fr:.2f}'
    bgtxt = 'dark' if bg.mean() < 128 else 'light'
    return nb, f'tight frac={fr:.2f} bg={bgtxt}' + (f' dropped={dropped}' if dropped else '')


# ---------------------------------------------------------------- 合併

def assign_bubble(box, bubbles, inside=0.5):
    """框中心落在 bubble 裡、且框自身面積 > inside 在裡面 → 回面積最小的那個 bubble 的索引；沒有回 None。"""
    cx, cy = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
    a = area(box)
    cands = [i for i, bb in enumerate(bubbles)
             if bb[0] <= cx <= bb[2] and bb[1] <= cy <= bb[3] and a > 0 and inter(box, bb) / a > inside]
    if not cands:
        return None
    return min(cands, key=lambda i: (area(bubbles[i]), i))


def merge_blocks(blocks, bubbles, inside=0.5):
    """回 (新 blocks, merges)。只併 kind=='text_bubble'；併出來的塊放在第一個成員原本的位置，
    id 用第一個成員的 id，box 是整數聯集外框，score 取最大，另帶 mergedFrom、bubble。merges：[[成員 id…]…]。"""
    groups = {}
    for b in blocks:
        if b.get('kind') != 'text_bubble':
            continue
        k = assign_bubble(b['box'], bubbles, inside)
        if k is not None:
            groups.setdefault(k, []).append(b)
    member_of = {}
    for k, ms in groups.items():
        if len(ms) >= 2:
            for b in ms:
                member_of[id(b)] = k
    out, done, merges = [], set(), []
    for b in blocks:
        k = member_of.get(id(b))
        if k is None:
            out.append(dict(b))
            continue
        if k in done:
            continue
        done.add(k)
        ms = groups[k]
        u = union_box([m['box'] for m in ms])
        nb = {'id': ms[0]['id'], 'box': [math.floor(u[0]), math.floor(u[1]), math.ceil(u[2]), math.ceil(u[3])],
              'kind': 'text_bubble'}
        scores = [m['score'] for m in ms if isinstance(m.get('score'), (int, float))]
        if scores:
            nb['score'] = max(scores)
        nb['mergedFrom'] = [m['id'] for m in ms]
        nb['bubble'] = [round(v, 2) for v in bubbles[k]]
        out.append(nb)
        merges.append(nb['mergedFrom'])
    return out, merges


# ---------------------------------------------------------------- 統計

def area_ratios(blocks, ref):
    """每個框和它「主要歸屬」的該翻參考塊（交集面積最大）的面積比（框／參考）；只算蓋住該參考塊 ≥ 50% 的框。"""
    if not ref:
        return []
    want = [r for r in ref.get('blocks', []) if r.get('translate') is True]
    out = []
    for b in blocks:
        best, ia = None, 0.0
        for r in want:
            i = inter(b['box'], r['box'])
            if i > ia:
                best, ia = r, i
        if best is not None and ia / area(best['box']) >= 0.5:
            out.append(area(b['box']) / area(best['box']))
    return out


# ---------------------------------------------------------------- 檢視圖

def review_tiles(arr, items, out_path, scale_to=180):
    """items：[(標題, 原框, 新框, [成員框…])]。每格裁原框外擴 12 px、短邊放大到 scale_to；
    原框藍、成員框綠、新框紅。存成一張拼圖。"""
    from PIL import Image, ImageDraw
    tiles = []
    H, W = arr.shape[:2]
    for title, ob, nb, members in items:
        cb = ocrkit.int_box(union_box([ob, nb] + list(members)), W, H, 12)
        im = Image.fromarray(arr[cb[1]:cb[3], cb[0]:cb[2]])
        s = max(1.0, scale_to / min(im.size))
        s = min(s, 700 / max(im.size)) if max(im.size) * s > 700 else s
        im = im.resize((max(1, int(im.size[0] * s)), max(1, int(im.size[1] * s))), Image.LANCZOS)
        dr = ImageDraw.Draw(im)

        def rect(b, color, wd):
            dr.rectangle([(b[0] - cb[0]) * s, (b[1] - cb[1]) * s, (b[2] - cb[0]) * s - 1, (b[3] - cb[1]) * s - 1],
                         outline=color, width=wd)
        rect(ob, (40, 90, 255), 1)
        for m in members:
            rect(m, (0, 170, 0), 1)
        rect(nb, (230, 0, 0), 2)
        canvas = Image.new('RGB', (im.size[0], im.size[1] + 16), 'white')
        canvas.paste(im, (0, 16))
        ImageDraw.Draw(canvas).text((2, 2), title, fill='black')
        tiles.append(canvas)
    if not tiles:
        return
    cols = 4
    cw = max(t.size[0] for t in tiles)
    rows = [tiles[i:i + cols] for i in range(0, len(tiles), cols)]
    hh = [max(t.size[1] for t in r) for r in rows]
    sheet = Image.new('RGB', (cw * cols + 8 * cols, sum(hh) + 8 * len(rows)), (200, 200, 200))
    y = 0
    for r, rh in zip(rows, hh):
        x = 0
        for t in r:
            sheet.paste(t, (x, y))
            x += cw + 8
        y += rh + 8
    Path(out_path).parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path, quality=90)


# ---------------------------------------------------------------- 主流程

def write_variant(root, name, docs, note):
    out = Path(root) / 'runs' / name
    out.mkdir(parents=True, exist_ok=True)
    for pid, blocks in docs.items():
        ocrkit.write_json(out / f'{pid}.json', {'page': pid, 'run': name, 'step': 'detect',
                                                'model': f'p33 輸入框變體 {name}', 'ms': None, 'blocks': blocks})
    ocrkit.write_json(out / 'run.json', {'model': f'p33 輸入框變體 {name}',
                                         'msNote': '輸入框變體，ms 不適用', 'note': note}, indent=2)


def tighten_all(arr, blocks, params, notes_counter):
    out = []
    for b in blocks:
        nb, note = tighten_box(arr, b['box'], **params)
        o = dict(b)
        o['box'] = nb
        o['note'] = note + (f' ({o["note"]})' if b.get('note') else '')
        o['boxBefore'] = b['box']
        key = note.split(' ')[0]
        notes_counter[key] = notes_counter.get(key, 0) + 1
        out.append(o)
    return out


def cut_suspects(blocks, ref, keep=0.95):
    """收緊前蓋住某個參考塊（含中性塊）≥ keep 的框，收緊後蓋不到 keep → 可能切到字（或參考框比字鬆），列出來看圖。"""
    if not ref:
        return []
    out = []
    for b in blocks:
        before = b.get('boxBefore')
        if not before or before == b['box']:
            continue
        for r in ref.get('blocks', []):
            ra = area(r['box'])
            if ra <= 0:
                continue
            cb, ca = inter(before, r['box']) / ra, inter(b['box'], r['box']) / ra
            if cb >= keep and ca < keep:
                out.append({'id': b['id'], 'ref': r['id'], 'translate': r.get('translate'),
                            'coverBefore': round(cb, 3), 'coverAfter': round(ca, 3), 'box': b['box'], 'refBox': r['box']})
    return out


def median_or_none(v):
    return round(statistics.median(v), 3) if v else None


def main(argv=None):
    ap = argparse.ArgumentParser(description='P3-3 讀字比較的輸入框變體')
    ap.add_argument('--set', required=True)
    ap.add_argument('--src', default='ogkalu-t04', help='原樣框的 run（預設 ogkalu-t04）')
    ap.add_argument('--raw', default='ogkalu-cuda', help='bubble 偵測所在的 raw（預設 ogkalu-cuda）')
    ap.add_argument('--variants', default='ref,tight,merge,merge-tight')
    ap.add_argument('--bubble-thr', type=float, default=0.4)
    ap.add_argument('--inside', type=float, default=0.5)
    ap.add_argument('--margin', type=int, default=DEFAULTS['margin'])
    ap.add_argument('--diff', type=int, default=DEFAULTS['diff'])
    ap.add_argument('--bg-min', type=float, default=DEFAULTS['bg_min'])
    ap.add_argument('--min-frac', type=float, default=DEFAULTS['min_frac'])
    ap.add_argument('--big-char', type=float, default=DEFAULTS['big_char'],
                    help='碰框邊、長邊 ≥ 這個倍數×字大小的元件不算墨跡（0＝不用這條）')
    ap.add_argument('--tight-name', default='p33-in-tight',
                    help='tight 變體的輸出 run 名稱（例：--src ctd --variants tight --tight-name p33-in-ctd-tight）')
    ap.add_argument('--review', default=None, help='另存檢視拼圖的資料夾（收緊與合併各抽樣）')
    ap.add_argument('--review-n', type=int, default=24)
    ap.add_argument('--seed', type=int, default=1)
    a = ap.parse_args(argv)
    root = Path(a.set)
    variants = [v.strip() for v in a.variants.split(',') if v.strip()]
    bad = [v for v in variants if v not in ('ref', 'tight', 'merge', 'merge-tight')]
    if bad:
        ocrkit.die(f'不認得的變體：{bad}', 2)
    if not ocrkit.NAME_RE.match(a.tight_name) or not a.tight_name.startswith('p33-'):
        ocrkit.die('--tight-name 要以 p33- 開頭、只用英數字與 . _ -', 2)
    if not (root / 'runs' / a.src).is_dir():
        ocrkit.die(f'找不到 --src：{root / "runs" / a.src}', 2)
    pages = ocrkit.load_pages(root)
    params = dict(margin=a.margin, diff=a.diff, bg_min=a.bg_min, min_frac=a.min_frac, big_char=a.big_char)
    src_dir = root / 'runs' / a.src
    out = {v: {} for v in variants}
    stats = {v: {'boxes': 0, 'ratios': [], 'notes': {}, 'merges': 0, 'mergePages': {}} for v in variants}
    raw_ratios = []
    src_boxes = 0
    review_t, review_m = [], []
    missing = []
    for p in pages:
        pid = p['id']
        refp = root / 'ref' / f'{pid}.json'
        ref = ocrkit.read_json(refp) if refp.is_file() else None
        if 'ref' in variants:
            blocks = []
            if ref:
                for r in ref['blocks']:
                    if r.get('translate') is True:
                        blocks.append({'id': r['id'], 'box': r['box'], 'kind': r.get('kind')})
            out['ref'][pid] = blocks
            stats['ref']['boxes'] += len(blocks)
        need_src = any(v != 'ref' for v in variants)
        if not need_src:
            continue
        sf = src_dir / f'{pid}.json'
        if not sf.is_file():
            missing.append(pid)
            continue
        src = ocrkit.read_json(sf)['blocks']
        src_boxes += len(src)
        raw_ratios += area_ratios(src, ref)
        arr = None
        if 'tight' in variants or 'merge-tight' in variants:
            arr = np.asarray(ocrkit.load_rgb(ocrkit.page_file(root, p)))
        merged = None
        if 'merge' in variants or 'merge-tight' in variants:
            rawf = root / 'raw' / a.raw / f'{pid}.json'
            if not rawf.is_file():
                ocrkit.die(f'找不到 {rawf}（合併要 bubble 偵測）')
            dets = ocrkit.read_json(rawf)['dets']
            bubbles = [d['box'] for d in dets if d.get('cls') == 'bubble' and d.get('score', 0) >= a.bubble_thr]
            merged, merges = merge_blocks(src, bubbles, a.inside)
            for v in ('merge', 'merge-tight'):
                if v in variants:
                    stats[v]['merges'] += len(merges)
                    if merges:
                        stats[v]['mergePages'][pid] = merges
            if 'merge' in variants:
                out['merge'][pid] = merged
            by_id = {b['id']: b for b in src}
            for m in merged:
                if 'mergedFrom' in m:
                    review_m.append((pid, m, [by_id[i]['box'] for i in m['mergedFrom']]))
        if 'tight' in variants:
            t = tighten_all(arr, src, params, stats['tight']['notes'])
            out['tight'][pid] = t
            for b in t:
                review_t.append((pid, b))
        if 'merge-tight' in variants:
            out['merge-tight'][pid] = tighten_all(arr, merged, params, stats['merge-tight']['notes'])
        for v in ('tight', 'merge-tight'):
            if v in variants:
                stats[v].setdefault('cuts', []).extend(
                    dict(c, page=pid) for c in cut_suspects(out[v][pid], ref))
        for v in variants:
            if v != 'ref' and pid in out[v]:
                stats[v]['boxes'] += len(out[v][pid])
                stats[v]['ratios'] += area_ratios(out[v][pid], ref)
    if 'ref' in variants:
        stats['ref']['ratios'] = [1.0] * stats['ref']['boxes']   # 參考框本身，比值恆為 1
    if missing:
        print(f'！！{a.src} 沒有這些頁：{", ".join(missing)}')

    tnote = (f'margin={a.margin} diff={a.diff} bg-min={a.bg_min} min-frac={a.min_frac} '
             f'line-len={DEFAULTS["line_len"]} line-thick={DEFAULTS["line_thick"]} big-char={a.big_char}')
    mnote = f'raw={a.raw} bubble score≥{a.bubble_thr}；框中心在 bubble 內且自身面積 >{a.inside} 在裡面；多個取最小；text_free 不併'
    notes = {
        'ref': '參考答案 translate:true 的框原樣（id＝參考塊 id、kind＝參考的 kind、不帶 dir）',
        'tight': f'src={a.src}；每框收緊到墨跡外框（{tnote}）；收不出來保留原框，block.note 記原因、boxBefore 記原框',
        'merge': f'src={a.src}；同一對話框的 text_bubble 框併成聯集外框（{mnote}）；併出的塊帶 mergedFrom、bubble',
        'merge-tight': f'src={a.src}；先併（{mnote}）再收緊（{tnote}）',
    }
    names = {'ref': 'p33-in-ref', 'tight': a.tight_name, 'merge': 'p33-in-merge', 'merge-tight': 'p33-in-merge-tight'}
    for v in variants:
        write_variant(root, names[v], out[v], notes[v])

    print(f'{a.src}：框 {src_boxes}；和參考框的面積比中位數 {median_or_none(raw_ratios)}（n={len(raw_ratios)}）')
    for v in variants:
        s = stats[v]
        line = f'{names[v]}：框 {s["boxes"]}；面積比中位數 {median_or_none(s["ratios"])}（n={len(s["ratios"])}）'
        if v in ('merge', 'merge-tight'):
            line += f'；併了 {s["merges"]} 處（{len(s["mergePages"])} 頁）'
        if s['notes']:
            line += '；收緊結果 ' + '、'.join(f'{k} {n}' for k, n in sorted(s['notes'].items()))
        if 'cuts' in s:
            line += f'；收緊後蓋不住參考框 95% 的 {len(s["cuts"])} 處'
        print(line)
        for c in s.get('cuts', []):
            print(f'    {c["page"]} 框#{c["id"]} 參考#{c["ref"]}（translate={c["translate"]}）覆蓋 {c["coverBefore"]} → {c["coverAfter"]}')
    summary = {v: {'run': names[v], 'boxes': stats[v]['boxes'], 'areaRatioMedian': median_or_none(stats[v]['ratios']),
                   'areaRatioN': len(stats[v]['ratios']), 'merges': stats[v]['merges'], 'mergePages': stats[v]['mergePages'],
                   'tightNotes': stats[v]['notes'], 'cutSuspects': stats[v].get('cuts', [])} for v in variants}
    summary['src'] = {'run': a.src, 'boxes': src_boxes, 'areaRatioMedian': median_or_none(raw_ratios), 'areaRatioN': len(raw_ratios)}
    if 'merge' in summary:
        print('併的頁：' + '；'.join(f'{k} {v}' for k, v in summary['merge']['mergePages'].items()))
    for v in variants:
        ocrkit.write_json(root / 'runs' / names[v] / '_stats.json', summary[v], indent=2)

    if a.review:
        rv = Path(a.review)
        rnd = random.Random(a.seed)
        pages_by = {p['id']: p for p in pages}
        cache = {}

        def arr_of(pid):
            if pid not in cache:
                cache[pid] = np.asarray(ocrkit.load_rgb(ocrkit.page_file(root, pages_by[pid])))
            return cache[pid]
        tight = [x for x in review_t if x[1]['note'].startswith('tight')]
        # 收最多的 1/3＋隨機 2/3
        tight.sort(key=lambda x: area(x[1]['box']) / area(x[1]['boxBefore']))
        k = a.review_n // 3
        pick = tight[:k] + rnd.sample(tight[k:], min(len(tight) - k, a.review_n - k))
        by_page = {}
        for pid, b in pick:
            by_page.setdefault(pid, []).append((f'{pid}#{b["id"]} {b["note"][:22]}', b['boxBefore'], b['box'], []))
        n = 0
        for pid, items in by_page.items():
            review_tiles(arr_of(pid), items, rv / f'tight-{n:02d}-{pid}.jpg')
            n += 1
        by_page = {}
        for pid, m, members in review_m:
            by_page.setdefault(pid, []).append((f'{pid}#{m["id"]} {m["mergedFrom"]}', m['box'], m['box'], members))
        for pid, items in by_page.items():
            review_tiles(arr_of(pid), items, rv / f'merge-{pid}.jpg')
        print(f'檢視圖寫到 {rv}（收緊抽 {len(pick)} 個、合併 {len(review_m)} 處）')
    return 0


if __name__ == '__main__':
    sys.exit(main())
