# -*- coding: utf-8 -*-
"""RapidOCR（Apache-2.0）只跑「找字」（DBNet 文字行偵測，不讀字），寫原始偵測檔；鄰近的行合成塊。

開發用：不進產品路徑。要另一個 venv（rapidocr、onnxruntime、opencv-python-headless、numpy、pillow；見 README）。
模型檔用 --det-model 指定（預設 <樣本根上一層>/manga-local-models/p32-rapidocr/PP-OCRv6_det_small.onnx，
就是 rapidocr 3.10.1 套件內附的那個，複製出來放）；不讀字、不分方向（use_cls/use_rec 關掉）。

raw 每頁的 dets 有兩種 cls：
  line ：DBNet 的每個文字行（四點框取外接矩形），score＝DB 框內平均機率。
  block：line 合成的塊（union-find）。兩行連在一起的條件——
         兩行的「字寬」（直書取寬、橫書取高；分不出方向的方塊兩種都試）比 ≤ --size-ratio；
         直書：左右間隙 ≤ --gap × 字寬、上下重疊 ≥ --overlap × 較短那行；橫書：上下間隙、左右重疊同理。
         block 的 score＝成員最高分；dir＝多數成員的方向（v／h）；lines＝成員數。
每頁 ms＝讀圖＋偵測（前處理、推論、DB 後處理）＋合塊；raw 另記 msDet（不含合塊）。
"""
import argparse
import json
import re
import statistics
import sys
import time
from pathlib import Path


def die(msg, code=1):
    print(f'錯誤：{msg}', file=sys.stderr)
    sys.exit(code)


def pctl(vals, q):
    import math
    s = sorted(vals)
    return s[max(1, math.ceil(q * len(s))) - 1] if s else None


def line_dir(b):
    w, h = b[2] - b[0], b[3] - b[1]
    if h >= 1.3 * w:
        return 'v'
    if w >= 1.3 * h:
        return 'h'
    return '?'


def can_join(a, b, gap, overlap, size_ratio):
    da, db = line_dir(a), line_dir(b)
    for d in ('v', 'h'):
        if da not in (d, '?') or db not in (d, '?'):
            continue
        if d == 'v':
            sa, sb = a[2] - a[0], b[2] - b[0]
            g = max(a[0], b[0]) - min(a[2], b[2])            # 左右間隙（負＝重疊）
            ov = min(a[3], b[3]) - max(a[1], b[1])           # 上下重疊
            short = min(a[3] - a[1], b[3] - b[1])
        else:
            sa, sb = a[3] - a[1], b[3] - b[1]
            g = max(a[1], b[1]) - min(a[3], b[3])
            ov = min(a[2], b[2]) - max(a[0], b[0])
            short = min(a[2] - a[0], b[2] - b[0])
        if min(sa, sb) <= 0 or max(sa, sb) / min(sa, sb) > size_ratio:
            continue
        if g <= gap * max(sa, sb) and ov >= overlap * short:
            return True
    return False


def group_lines(lines, gap, overlap, size_ratio):
    n = len(lines)
    par = list(range(n))

    def find(i):
        while par[i] != i:
            par[i] = par[par[i]]
            i = par[i]
        return i
    for i in range(n):
        for j in range(i + 1, n):
            if can_join(lines[i]['box'], lines[j]['box'], gap, overlap, size_ratio):
                par[find(i)] = find(j)
    groups = {}
    for i in range(n):
        groups.setdefault(find(i), []).append(lines[i])
    out = []
    for mem in groups.values():
        bx = [min(m['box'][0] for m in mem), min(m['box'][1] for m in mem),
              max(m['box'][2] for m in mem), max(m['box'][3] for m in mem)]
        dirs = [line_dir(m['box']) for m in mem]
        nv, nh = dirs.count('v'), dirs.count('h')
        out.append({'box': [round(v, 2) for v in bx], 'cls': 'block', 'score': max(m['score'] for m in mem),
                    'dir': 'h' if nh > nv else 'v', 'lines': len(mem)})
    return out


def main():
    ap = argparse.ArgumentParser(description='RapidOCR 文字行偵測（不讀字）→ raw')
    ap.add_argument('--set', required=True)
    ap.add_argument('--raw', required=True)
    ap.add_argument('--det-model', default=None)
    ap.add_argument('--only', default=None)
    ap.add_argument('--pages', default=None)
    ap.add_argument('--repeat', type=int, default=1)
    ap.add_argument('--box-thresh', type=float, default=0.5, help='DB 框內平均機率門檻（rapidocr 預設 0.5）')
    ap.add_argument('--limit-side', type=int, default=736, help='rapidocr 的 limit_side_len（limit_type=min）')
    ap.add_argument('--gap', type=float, default=0.6)
    ap.add_argument('--overlap', type=float, default=0.3)
    ap.add_argument('--size-ratio', type=float, default=1.6)
    a = ap.parse_args()
    if not re.fullmatch(r'[A-Za-z0-9._-]+', a.raw):
        die('--raw 只能用英數字與 . _ -', 2)
    root = Path(a.set)
    model = Path(a.det_model) if a.det_model else root.parent / 'manga-local-models' / 'p32-rapidocr' / 'PP-OCRv6_det_small.onnx'
    if not model.is_file():
        die(f'找不到偵測模型：{model}')

    t_imp = time.perf_counter()
    import numpy as np
    from PIL import Image
    from rapidocr import RapidOCR
    import_ms = (time.perf_counter() - t_imp) * 1000
    t_load = time.perf_counter()
    eng = RapidOCR(params={'Global.use_cls': False, 'Global.use_rec': False, 'Global.log_level': 'error',
                           'Det.model_path': str(model), 'Det.box_thresh': a.box_thresh,
                           'Det.limit_side_len': a.limit_side})
    load_ms = (time.perf_counter() - t_load) * 1000

    pj = json.loads((root / 'pages.json').read_text(encoding='utf-8'))
    pages = [p for p in pj['pages'] if a.only is None or p.get('set') == a.only]
    if a.pages:
        want = set(a.pages.split(','))
        pages = [p for p in pages if p['id'] in want]
    pages = [p for p in pages if (root / p['file']).is_file()]
    if not pages:
        die('沒有可跑的頁')
    out_dir = root / 'raw' / a.raw
    out_dir.mkdir(parents=True, exist_ok=True)

    def load(path):
        im = Image.open(path)
        im.load()
        if im.mode in ('RGBA', 'LA', 'PA') or 'transparency' in im.info:
            rgba = im.convert('RGBA')
            bg = Image.new('RGBA', rgba.size, (255, 255, 255, 255))
            bg.alpha_composite(rgba)
            im = bg
        return np.asarray(im.convert('RGB'))[:, :, ::-1].copy()   # rapidocr 吃 BGR

    def detect(path):
        img = load(path)
        h, w = img.shape[:2]
        res = eng(img)
        lines = []
        if res.boxes is not None:
            for poly, sc in zip(res.boxes, res.scores if res.scores is not None else [1.0] * len(res.boxes)):
                xs = [float(p[0]) for p in poly]; ys = [float(p[1]) for p in poly]
                bx = [max(0.0, min(xs)), max(0.0, min(ys)), min(float(w), max(xs)), min(float(h), max(ys))]
                if bx[2] > bx[0] and bx[3] > bx[1]:
                    lines.append({'box': [round(v, 2) for v in bx], 'cls': 'line', 'score': round(float(sc), 4)})
        return w, h, lines

    t0 = time.perf_counter()
    detect(root / pages[0]['file'])
    first_ms = (time.perf_counter() - t0) * 1000

    all_ms, det_ms = [], []
    for p in pages:
        times, tdet = [], []
        for _ in range(a.repeat):
            t0 = time.perf_counter()
            w, h, lines = detect(root / p['file'])
            t1 = time.perf_counter()
            blocks = group_lines(lines, a.gap, a.overlap, a.size_ratio)
            t2 = time.perf_counter()
            times.append((t2 - t0) * 1000); tdet.append((t1 - t0) * 1000)
        for l in lines:
            l['dir'] = line_dir(l['box']) if line_dir(l['box']) != '?' else 'v'
        ms = statistics.median(times)
        (out_dir / f'{p["id"]}.json').write_text(json.dumps(
            {'page': p['id'], 'w': w, 'h': h, 'ms': round(ms, 1), 'msDet': round(statistics.median(tdet), 1),
             'dets': sorted(lines + blocks, key=lambda d: -d['score'])}, ensure_ascii=False), encoding='utf-8')
        all_ms.append(ms); det_ms.append(statistics.median(tdet))
        print(f'{p["id"]}: {ms:.0f} ms  lines={len(lines)} blocks={len(blocks)}')

    import hashlib
    import importlib.metadata as md
    info = {'model': f'RapidOCR {md.version("rapidocr")} det-only ({model.name})', 'device': 'cpu',
            'modelFile': str(model), 'modelSha256': hashlib.sha256(model.read_bytes()).hexdigest(),
            'params': {'box_thresh': a.box_thresh, 'limit_side_len': a.limit_side, 'limit_type': 'min',
                       'gap': a.gap, 'overlap': a.overlap, 'sizeRatio': a.size_ratio},
            'versions': {'rapidocr': md.version('rapidocr'), 'onnxruntime': md.version('onnxruntime')},
            'importMs': round(import_ms, 1), 'loadMs': round(load_ms, 1), 'firstMs': round(first_ms, 1),
            'pages': len(pages), 'repeat': a.repeat,
            'msMedian': round(statistics.median(all_ms), 1), 'msP90': round(pctl(all_ms, 0.9), 1),
            'msNote': ('同一行程內、模型已載入且已用第一頁暖機一次；每頁 ms＝讀圖解碼＋RapidOCR 偵測（前處理、推論、DB 後處理）＋合塊，'
                       'onnxruntime CPU' + (f'；每頁跑 {a.repeat} 次取中位數' if a.repeat > 1 else '') + '；不含行程啟動與模型載入')}
    (out_dir / '_info.json').write_text(json.dumps(info, ensure_ascii=False, indent=2), encoding='utf-8')
    print(f'ms 中位數 {info["msMedian"]}、p90 {info["msP90"]}')


if __name__ == '__main__':
    main()
