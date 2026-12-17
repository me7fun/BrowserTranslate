# -*- coding: utf-8 -*-
"""首選模型（ogkalu/comic-text-and-bubble-detector）整頁一次＋切塊各一次，寫原始偵測檔。

開發用：不進產品路徑。模型載入、前處理、後處理都沿用 run_ogkalu.py（同資料夾）的 torch 路徑。

為什麼：模型把整頁不保持比例縮成 640×640 才偵測，1284×1826 的頁直書小字只剩約 12–20 px，
手寫旁註等框外小字分數常低於門檻。把頁面切成重疊的幾塊各自縮成 640×640，字就放大約 2 倍。

做法：
  1. 整頁跑一次（和 run_ogkalu.py 完全相同），dets 標 src:"full"。
  2. 頁面切成 --grid CxR 塊（預設 2x2），相鄰塊重疊 --overlap（佔頁寬／頁高的比例，預設 0.12）；
     全部塊一起當一個 batch 跑一次。塊內的框換回原圖座標，標 src:"tile"、tile:<塊編號>。
  3. 碰到「塊的內側切線」（不是頁緣）--edge px 以內的塊框丟掉（可能被切到一半）；重疊夠寬時，
     被切到的字在隔壁塊裡是完整的。切塊的框不和整頁的框合併——要不要補、怎麼補由 add_pass.py 決定。

計時（兩種做法在同一次執行裡交錯量，避免拿不同時段的數字比）：
  每頁跑 --repeat 輪，每輪各量一次
    A「只找一次」＝讀圖解碼＋整頁前處理＋推論＋後處理
    B「整頁＋切塊」＝A 的全部＋切圖＋切塊一個 batch 的前處理＋推論＋後處理＋換回原圖座標＋合併
  A、B 的先後每輪對調（第 1 輪 A→B、第 2 輪 B→A…）；各取中位數。
raw 格式同 run_ogkalu.py，每頁另記 msFull（A）、msFullTiles（B）、msAdd（B − A）；ms＝msFullTiles。
_info.json 另記跑之前與跑完的 nvidia-smi（顯存已用、使用率）。
"""
import argparse
import json
import math
import os
import re
import statistics
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from run_ogkalu import CLASSES, REPO_ID, TorchDetector, clamp_box, die, load_rgb, pctl  # noqa: E402


def gpu_state():
    """整張卡的顯存已用／總共（MiB）與使用率（%）；查不到回 None。"""
    import subprocess
    try:
        out = subprocess.run(['nvidia-smi', '--query-gpu=memory.used,memory.total,utilization.gpu',
                              '--format=csv,noheader,nounits'], capture_output=True, text=True, timeout=30)
        if out.returncode != 0:
            return None
        used, total, util = [int(x.strip()) for x in out.stdout.strip().splitlines()[0].split(',')]
        return {'usedMiB': used, 'totalMiB': total, 'utilPct': util}
    except Exception:
        return None


def tile_rects(w, h, cols, rows, overlap):
    """回傳 [(x0, y0, x1, y1)]；每塊寬＝(w + (cols-1)*ov)/cols，ov＝overlap*w（高同理）。"""
    def spans(L, n):
        if n == 1:
            return [(0, L)]
        ov = overlap * L
        t = (L + (n - 1) * ov) / n
        step = t - ov
        out = []
        for i in range(n):
            a = int(round(i * step))
            b = int(round(i * step + t)) if i < n - 1 else L
            out.append((a, min(b, L)))
        return out
    return [(x0, y0, x1, y1) for (y0, y1) in spans(h, rows) for (x0, x1) in spans(w, cols)]


def run_tiles(det, img, rects, min_score, edge):
    torch = det.torch
    crops = [img.crop(r) for r in rects]
    inputs = det.processor(images=crops, return_tensors='pt').to(det.device)
    with torch.inference_mode():
        out = det.model(**inputs)
    sizes = torch.tensor([(r[3] - r[1], r[2] - r[0]) for r in rects])
    res = det.processor.post_process_object_detection(out, target_sizes=sizes, threshold=min_score)
    w, h = img.size
    dets = []
    for ti, (r, rr) in enumerate(zip(rects, res)):
        x0, y0, x1, y1 = r
        for box, score, label in zip(rr['boxes'].cpu().tolist(), rr['scores'].cpu().tolist(), rr['labels'].cpu().tolist()):
            cls = CLASSES.get(int(label))
            if cls is None:
                continue
            bx0, by0, bx1, by1 = box[0] + x0, box[1] + y0, box[2] + x0, box[3] + y0
            # 碰到內側切線就丟（頁緣不算）
            if (x0 > 0 and bx0 <= x0 + edge) or (x1 < w and bx1 >= x1 - edge) \
                    or (y0 > 0 and by0 <= y0 + edge) or (y1 < h and by1 >= y1 - edge):
                continue
            dets.append({'box': clamp_box([bx0, by0, bx1, by1], w, h), 'cls': cls, 'score': round(float(score), 4),
                         'src': 'tile', 'tile': ti})
    return dets


def run_full(det, img, min_score):
    torch = det.torch
    w, h = img.size
    inputs = det.processor(images=img, return_tensors='pt').to(det.device)
    with torch.inference_mode():
        out = det.model(**inputs)
    res = det.processor.post_process_object_detection(out, target_sizes=torch.tensor([(h, w)]), threshold=min_score)[0]
    dets = []
    for box, score, label in zip(res['boxes'].cpu().tolist(), res['scores'].cpu().tolist(), res['labels'].cpu().tolist()):
        cls = CLASSES.get(int(label))
        if cls is not None:
            dets.append({'box': clamp_box(box, w, h), 'cls': cls, 'score': round(float(score), 4), 'src': 'full'})
    return dets


def main():
    ap = argparse.ArgumentParser(description='ogkalu 整頁＋切塊偵測（寫 raw）')
    ap.add_argument('--set', required=True)
    ap.add_argument('--raw', required=True)
    ap.add_argument('--device', required=True, choices=['cuda', 'cpu'])
    ap.add_argument('--processor', default='pil', choices=['pil', 'tv'])
    ap.add_argument('--model-dir', default=None)
    ap.add_argument('--only', default=None)
    ap.add_argument('--pages', default=None, help='只跑這些頁 id（逗號分隔）')
    ap.add_argument('--grid', default='2x2', help='切塊數 CxR（欄×列），例 2x2、2x3')
    ap.add_argument('--overlap', type=float, default=0.12, help='相鄰塊重疊佔頁寬／頁高的比例')
    ap.add_argument('--edge', type=float, default=3, help='碰內側切線幾 px 以內的塊框丟掉')
    ap.add_argument('--min-score', type=float, default=0.05)
    ap.add_argument('--repeat', type=int, default=1)
    a = ap.parse_args()

    if not re.fullmatch(r'[A-Za-z0-9._-]+', a.raw):
        die('--raw 只能用英數字與 . _ -', 2)
    m = re.fullmatch(r'(\d+)x(\d+)', a.grid)
    if not m or int(m.group(1)) < 1 or int(m.group(2)) < 1:
        die('--grid 要寫成 CxR，例 2x2', 2)
    cols, rows = int(m.group(1)), int(m.group(2))
    if not 0 <= a.overlap < 0.5 or a.repeat < 1:
        die('--overlap 要在 0–0.5、--repeat ≥ 1', 2)
    root = Path(a.set)
    model_dir = Path(a.model_dir) if a.model_dir else root.parent / 'manga-local-models' / 'ogkalu-ctbd'
    if not (model_dir / 'config.json').is_file():
        die(f'模型資料夾沒有 config.json：{model_dir}')
    os.environ['HF_HUB_OFFLINE'] = '1'
    os.environ['TRANSFORMERS_OFFLINE'] = '1'

    pj = json.loads((root / 'pages.json').read_text(encoding='utf-8'))
    pages = [p for p in pj['pages'] if a.only is None or p.get('set') == a.only]
    if a.pages:
        want = set(a.pages.split(','))
        pages = [p for p in pages if p['id'] in want]
    pages = [p for p in pages if (root / p['file']).is_file()]
    if not pages:
        die('沒有可跑的頁')

    gpu_before = gpu_state() if a.device == 'cuda' else None
    det = TorchDetector(model_dir, a.device, a.processor)
    out_dir = root / 'raw' / a.raw
    out_dir.mkdir(parents=True, exist_ok=True)
    print(f'載入 torch/{a.device}：{det.load_ms:.0f} ms；切塊 {cols}x{rows}、重疊 {a.overlap}')

    def only_full(path):
        """A：只找一次。"""
        img = load_rgb(path)
        return img, run_full(det, img, a.min_score)

    def full_tiles(path):
        """B：整頁＋切塊（含切圖與合併）。"""
        img = load_rgb(path)
        full = run_full(det, img, a.min_score)
        rects = tile_rects(*img.size, cols, rows, a.overlap)
        tiles = run_tiles(det, img, rects, a.min_score, a.edge)
        return img, rects, full, tiles, sorted(full + tiles, key=lambda d: -d['score'])

    def timed(fn, path):
        det.sync(); t0 = time.perf_counter()
        r = fn(path)
        det.sync()
        return (time.perf_counter() - t0) * 1000, r

    # 暖機：第一頁 A、B 各一次
    first_ms = timed(only_full, root / pages[0]['file'])[0] + timed(full_tiles, root / pages[0]['file'])[0]

    ms_a_all, ms_b_all = [], []
    for p in pages:
        path = root / p['file']
        ta, tb = [], []
        for k in range(a.repeat):
            order = (('A', only_full), ('B', full_tiles)) if k % 2 == 0 else (('B', full_tiles), ('A', only_full))
            for name, fn in order:
                ms, r = timed(fn, path)
                if name == 'A':
                    ta.append(ms)
                else:
                    tb.append(ms); res = r
        img, rects, full, tiles, dets = res
        w, h = img.size
        ma, mb = statistics.median(ta), statistics.median(tb)
        (out_dir / f'{p["id"]}.json').write_text(json.dumps(
            {'page': p['id'], 'w': w, 'h': h, 'ms': round(mb, 1), 'msFull': round(ma, 1), 'msFullTiles': round(mb, 1),
             'msAdd': round(mb - ma, 1), 'tiles': [list(r) for r in rects], 'dets': dets}, ensure_ascii=False), encoding='utf-8')
        ms_a_all.append(ma); ms_b_all.append(mb)
        print(f'{p["id"]}: 只找一次 {ma:.0f} ms ({len(full)})  整頁＋切塊 {mb:.0f} ms (+{len(tiles)})')

    import importlib.metadata as md
    info = {
        'model': f'{REPO_ID} (model.safetensors, torch) 整頁＋切塊 {cols}x{rows}',
        'device': a.device, 'grid': [cols, rows], 'overlap': a.overlap, 'edge': a.edge, 'minScore': a.min_score,
        'repeat': a.repeat, 'loadMs': round(det.load_ms, 1), 'importMs': round(det.import_ms, 1), 'firstMs': round(first_ms, 1),
        'versions': {'torch': md.version('torch'), 'transformers': md.version('transformers')},
        'pages': len(pages),
        'msFullMedian': round(statistics.median(ms_a_all), 1), 'msFullP90': round(pctl(ms_a_all, 0.9), 1),
        'msFullTilesMedian': round(statistics.median(ms_b_all), 1), 'msFullTilesP90': round(pctl(ms_b_all, 0.9), 1),
        'ratioOfMedians': round(statistics.median(ms_b_all) / statistics.median(ms_a_all), 3),
        'medianRatio': round(statistics.median([b / x for x, b in zip(ms_a_all, ms_b_all)]), 3),
        'msNote': ('同一行程內、模型已載入且已用第一頁暖機一次；兩種做法同一頁交錯量（每輪先後對調）。'
                   'msFull＝只找一次：讀圖解碼＋整頁前處理＋推論＋後處理；'
                   f'msFullTiles＝整頁＋切塊：msFull 的全部＋切 {cols}x{rows} 塊＋一個 batch 前處理＋推論＋後處理＋換回原圖座標＋合併'
                   + ('（前後 torch.cuda.synchronize）' if a.device == 'cuda' else '')
                   + f'；每頁各跑 {a.repeat} 次取中位數；ms＝msFullTiles；不含行程啟動與模型載入'),
    }
    if a.device == 'cuda':
        import torch
        info['gpuBefore'] = gpu_before
        info['gpuAfter'] = gpu_state()
        info['gpuName'] = torch.cuda.get_device_name(0)
        info['torchMaxMemoryAllocatedMiB'] = round(torch.cuda.max_memory_allocated() / 2**20, 1)
    (out_dir / '_info.json').write_text(json.dumps(info, ensure_ascii=False, indent=2), encoding='utf-8')
    print(f'只找一次 中位數 {info["msFullMedian"]} ms、整頁＋切塊 中位數 {info["msFullTilesMedian"]} ms'
          f'（中位數比 {info["ratioOfMedians"]}、逐頁比的中位數 {info["medianRatio"]}）')


if __name__ == '__main__':
    main()
