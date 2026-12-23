# -*- coding: utf-8 -*-
"""開發用檢查：用產品的讀字層（render/mangalocal/ocr.py）讀樣本根裡一個找字 run 的框，寫 manga-compare 讀字結果檔，
並可和試驗的讀字 run 逐塊比 text（P3-5 包 C）。不進產品路徑、伺服器不載入、打包不收。

    %PY% -I -B ocr_check.py --set <樣本根> --in-run p32-free-best --reader manga-ocr|paddle --device cuda|cpu
                            --run p35-ocr-<名稱> [--model-dir <資料夾>] [--pages a,b] [--limit N] [--repeat N]
                            [--block torchvision,accelerate] [--compare <試驗 run>]
    %PY% -I -B ocr_check.py --set <樣本根> --run <run> --compare <試驗 run>        （不跑模型，只比）

- 讀框：runs\\<--in-run>\\<頁>.json 的 blocks；裁圖照產品（框原樣、不留白；小數框往外取整、夾在圖內，和試驗骨架相同）。
  原圖照 pages.json 的 file；有透明先鋪白底（同找字）。
- 一頁的塊一次 read_batch（產品就是這樣叫）；先用第一個有框的頁暖機一次（不計）；cuda 時計時前後同步。
  每頁 ms＝裁圖＋read_batch（不含讀圖解碼）；--repeat N 取中位數。每塊 ms＝該頁 ms 平均分攤。
- 寫 runs\\<--run>\\<頁>.json（step "ocr"；每塊 id、box、kind、score、dir（有的話）、text、raw、conf、hitLimit、ms）、
  run.json、_info.json（匯入／載入／暖機毫秒、每頁 ms 中位數與 p90、torch 顯存峰值、跑之前 nvidia-smi 的整卡佔用、
  實際讀了模型資料夾的哪些檔、實際匯入的第三方套件）。
- --block a,b：在匯入任何東西之前把這些模組設成 None（模擬產品 venv 沒裝；看讀字器少了它還能不能載入、結果變不變）。
- --compare：逐塊比 text（以 --run 有的頁為準），列出不同的塊；兩邊塊數或框不同也列出。結束碼 1＝有不同。
- --run 必須 p35- 開頭（不寫試驗的 p33- run）。
"""
import argparse
import json
import math
import os
import re
import statistics
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
RENDER = HERE.parent.parent / 'render'
NAME_RE = re.compile(r'^[A-Za-z0-9._-]+$')
DEFAULT_MODEL = {'manga-ocr': ('p33-manga-ocr',), 'paddle': ('p33-paddleocr-vl', 'vl15')}


def die(msg, code=2):
    print(f'錯誤：{msg}', file=sys.stderr)
    sys.exit(code)


def read_json(p):
    return json.loads(Path(p).read_text(encoding='utf-8-sig'))


def write_json(p, obj, indent=None):
    Path(p).parent.mkdir(parents=True, exist_ok=True)
    Path(p).write_text(json.dumps(obj, ensure_ascii=False, indent=indent), encoding='utf-8')


def load_rgb(path):
    from PIL import Image
    img = Image.open(path)
    img.load()
    if img.mode in ('RGBA', 'LA', 'PA') or 'transparency' in img.info:
        im = img.convert('RGBA')
        bg = Image.new('RGBA', im.size, (255, 255, 255, 255))
        bg.alpha_composite(im)
        return bg.convert('RGB')
    return img.convert('RGB')


def int_box(box, w, h):
    x0 = min(max(math.floor(float(box[0])), 0), w - 1)
    y0 = min(max(math.floor(float(box[1])), 0), h - 1)
    x1 = min(max(math.ceil(float(box[2])), x0 + 1), w)
    y1 = min(max(math.ceil(float(box[3])), y0 + 1), h)
    return (x0, y0, x1, y1)


def page_file(root, p):
    f = str(p.get('file', ''))
    if not f or '\\' in f or f.startswith('/') or re.match(r'^[A-Za-z]:', f) or '..' in f.split('/'):
        die(f'{p.get("id")} 的 file 不是安全的相對路徑')
    return Path(root).joinpath(*f.split('/'))


def pctl(vals, q):
    if not vals:
        return None
    s = sorted(vals)
    return s[max(1, math.ceil(q * len(s))) - 1]


def r1(x):
    return None if x is None else round(float(x), 1)


def nvidia_smi_used():
    try:
        out = subprocess.run(['nvidia-smi', '--query-gpu=memory.used,memory.total', '--format=csv,noheader,nounits'],
                             capture_output=True, text=True, timeout=30)
        used, total = [int(x.strip()) for x in out.stdout.strip().splitlines()[0].split(',')]
        return {'usedMiB': used, 'totalMiB': total}
    except Exception:
        return None


def third_party_modules():
    """目前已匯入的第三方頂層模組 → 所屬套件（distribution）與版本。"""
    import importlib.metadata as md
    std = set(sys.stdlib_module_names)
    tops = sorted({k.split('.')[0] for k, v in list(sys.modules.items()) if v is not None})
    tops = [t for t in tops if t not in std and not t.startswith('_') and t not in ('mangalocal', '__main__')]
    p2d = md.packages_distributions()
    out = {}
    for t in tops:
        for d in p2d.get(t, ['?' + t]):
            try:
                out[d] = md.version(d)
            except Exception:
                out[d] = None
    return out


def compare(root, run, ref):
    a_dir, b_dir = root / 'runs' / run, root / 'runs' / ref
    if not b_dir.is_dir():
        die(f'沒有 run：{ref}')
    diffs, struct, n, pages = [], [], 0, 0
    for f in sorted(a_dir.glob('*.json')):
        if f.name in ('run.json',) or f.name.startswith('_'):
            continue
        a = read_json(f)
        bf = b_dir / f.name
        if not bf.is_file():
            struct.append(f'{a["page"]}：{ref} 沒有這頁')
            continue
        b = read_json(bf)
        pages += 1
        bb = {x['id']: x for x in b['blocks']}
        if len(a['blocks']) != len(b['blocks']):
            struct.append(f'{a["page"]}：塊數 {len(a["blocks"])} 對 {len(b["blocks"])}')
        for x in a['blocks']:
            y = bb.get(x['id'])
            if y is None or list(y['box']) != list(x['box']):
                struct.append(f'{a["page"]}#{x["id"]}：框不同或沒有')
                continue
            n += 1
            if (x.get('text') or '') != (y.get('text') or ''):
                diffs.append({'page': a['page'], 'id': x['id'], 'kind': x.get('kind'),
                              'ours': x.get('text'), 'ref': y.get('text'),
                              'oursRaw': x.get('raw'), 'refRaw': y.get('raw'),
                              'oursHit': x.get('hitLimit'), 'refHit': y.get('hitLimit')})
    print(f'比對 {run} 對 {ref}：{pages} 頁、{n} 塊，text 不同 {len(diffs)} 塊')
    for d in diffs:
        print(f'  {d["page"]}#{d["id"]}（{d["kind"]}）：{d["ours"]!r}  ←→  {d["ref"]!r}')
    for s in struct:
        print(f'  結構：{s}')
    write_json(a_dir / f'_compare-{ref}.json', {'run': run, 'ref': ref, 'pages': pages, 'blocks': n,
                                                'diffs': diffs, 'struct': struct}, indent=1)
    return 1 if (diffs or struct) else 0


def main():
    ap = argparse.ArgumentParser(description='用產品的讀字層讀樣本根的框、對回試驗 run（開發用）')
    ap.add_argument('--set', required=True)
    ap.add_argument('--run', required=True)
    ap.add_argument('--in-run')
    ap.add_argument('--reader', choices=['manga-ocr', 'paddle'])
    ap.add_argument('--device', choices=['cuda', 'cpu'], default='cuda')
    ap.add_argument('--model-dir')
    ap.add_argument('--pages')
    ap.add_argument('--limit', type=int, default=0, help='只跑前 N 頁（pages.json 順序）')
    ap.add_argument('--repeat', type=int, default=1)
    ap.add_argument('--block', default='', help='匯入前擋掉的模組（逗號分隔）')
    ap.add_argument('--compare')
    a = ap.parse_args()
    for m in [x.strip() for x in a.block.split(',') if x.strip()]:
        sys.modules[m] = None
    root = Path(a.set)
    if not NAME_RE.match(a.run):
        die('--run 只能用英數字與 . _ -')
    if not a.reader:
        if not a.compare:
            die('沒給 --reader 時要給 --compare')
        sys.exit(compare(root, a.run, a.compare))
    if not a.run.startswith('p35-'):
        die('--run 要以 p35- 開頭')
    if not a.in_run or not NAME_RE.match(a.in_run) or a.in_run == a.run:
        die('--in-run 不對')
    in_dir = root / 'runs' / a.in_run
    pages = [p for p in read_json(root / 'pages.json')['pages'] if isinstance(p, dict) and isinstance(p.get('id'), str)]
    if a.pages:
        want = {x.strip() for x in a.pages.split(',') if x.strip()}
        pages = [p for p in pages if p['id'] in want]
    jobs = []
    for p in pages:
        f, inf = page_file(root, p), in_dir / f'{p["id"]}.json'
        if f.is_file() and inf.is_file():
            jobs.append((p['id'], f, read_json(inf)['blocks']))
    if a.limit:
        jobs = jobs[:a.limit]
    if not jobs:
        die('沒有可跑的頁')
    md = Path(a.model_dir) if a.model_dir else root.parent.joinpath('manga-local-models', *DEFAULT_MODEL[a.reader])

    opened = set()
    md_s = str(md.resolve()).lower()

    def hook(ev, args):
        if ev == 'open' and args and isinstance(args[0], (str, bytes, os.PathLike)):
            try:
                p = os.path.abspath(os.fsdecode(args[0]))
            except Exception:
                return
            if p.lower().startswith(md_s):
                opened.add(os.path.relpath(p, md_s))
    sys.addaudithook(hook)

    gpu_before = nvidia_smi_used() if a.device == 'cuda' else None
    sys.path.insert(0, str(RENDER))
    t0 = time.perf_counter()
    from mangalocal import ocr
    os.environ.setdefault('USE_HUB_KERNELS', 'NO')
    import torch
    import_ms = (time.perf_counter() - t0) * 1000
    if a.device == 'cuda':
        torch.cuda.reset_peak_memory_stats()
    t0 = time.perf_counter()
    reader = ocr.make_reader(a.reader, str(md), a.device)
    if a.device == 'cuda':
        torch.cuda.synchronize()
    load_ms = (time.perf_counter() - t0) * 1000
    load_mem = round(torch.cuda.max_memory_allocated() / 2**20, 1) if a.device == 'cuda' else None
    print(f'{a.reader}：匯入 {import_ms:.0f} ms、載入 {load_ms:.0f} ms（{a.device}）')

    def sync():
        if a.device == 'cuda':
            torch.cuda.synchronize()

    def read_page(img, blocks):
        sync()
        t = time.perf_counter()
        crops = [img.crop(int_box(b['box'], img.width, img.height)) for b in blocks]
        res = reader.read_batch(crops) if crops else []
        sync()
        return res, (time.perf_counter() - t) * 1000

    warm = next((j for j in jobs if j[2]), jobs[0])
    _, first_ms = read_page(load_rgb(warm[1]), warm[2])
    print(f'暖機（{warm[0]}，{len(warm[2])} 塊）：{first_ms:.0f} ms')

    out_dir = root / 'runs' / a.run
    page_ms, counts = [], []
    model_name = f'yakuru mangalocal.ocr {a.reader}'
    for pid, f, blocks in jobs:
        img = load_rgb(f)
        times, res = [], None
        for _ in range(max(1, a.repeat)):
            res, ms = read_page(img, blocks)
            times.append(ms)
        if len(res) != len(blocks):
            die(f'{pid}：read_batch 回的筆數不對', 1)
        ms = statistics.median(times)
        ob = []
        for b, r in zip(blocks, res):
            x = {'id': b['id'], 'box': b['box']}
            for k in ('kind', 'score', 'dir'):
                if b.get(k) is not None:
                    x[k] = b[k]
            x.update(text=r['text'], raw=r['raw'], conf=r['conf'], hitLimit=r['hitLimit'],
                     ms=r1(ms / max(1, len(blocks))))
            ob.append(x)
        write_json(out_dir / f'{pid}.json', {'page': pid, 'run': a.run, 'step': 'ocr', 'model': model_name,
                                              'ms': r1(ms), 'blocks': ob, 'note': f'in={a.in_run}'})
        page_ms.append(ms)
        counts.append(len(blocks))
        print(f'{pid}: {ms:.0f} ms  {len(blocks)} 塊')
    info = {
        'reader': a.reader, 'device': a.device, 'inRun': a.in_run, 'modelDir': str(md), 'repeat': a.repeat,
        'blocked': [x for x in a.block.split(',') if x], 'importMs': r1(import_ms), 'loadMs': r1(load_ms),
        'firstMs': r1(first_ms), 'firstPage': warm[0], 'pages': len(page_ms), 'blocks': sum(counts),
        'pageMsMedian': r1(statistics.median(page_ms)), 'pageMsP90': r1(pctl(page_ms, 0.9)),
        'blocksPerPageMedian': statistics.median(counts), 'blocksPerPageMax': max(counts),
        'gpuBefore': gpu_before, 'gpuAfter': nvidia_smi_used() if a.device == 'cuda' else None,
        'torchMaxMemoryAllocatedMiB': round(torch.cuda.max_memory_allocated() / 2**20, 1) if a.device == 'cuda' else None,
        'torchMemAfterLoadMiB': load_mem, 'torchThreads': torch.get_num_threads(), 'cpuCount': os.cpu_count(),
        'modelFilesOpened': sorted(opened), 'thirdPartyImported': third_party_modules(),
        'processor': type(getattr(reader, 'processor', None)).__name__ if hasattr(reader, 'processor') else None,
        'imageProcessor': (type(reader.processor.image_processor).__name__
                           if hasattr(reader, 'processor') else 'own numpy (PIL bilinear)'),
        'msNote': '每頁 ms＝裁圖＋read_batch（模型已載入、已暖機；cuda 前後同步）；不含讀圖解碼',
    }
    write_json(out_dir / '_info.json', info, indent=2)
    write_json(out_dir / 'run.json', {'model': model_name, 'device': a.device, 'loadMs': r1(load_ms),
                                      'msNote': info['msNote'], 'note': f'in-run={a.in_run}；repeat={a.repeat}'},
               indent=2)
    print(f'寫 {len(page_ms)} 頁；每頁 ms 中位數 {info["pageMsMedian"]}、p90 {info["pageMsP90"]}；'
          f'顯存峰值 {info["torchMaxMemoryAllocatedMiB"]} MiB；讀的模型檔 {info["modelFilesOpened"]}')
    print('第三方套件：' + ', '.join(f'{k} {v}' for k, v in info['thirdPartyImported'].items()))
    code = compare(root, a.run, a.compare) if a.compare else 0
    sys.exit(code)


if __name__ == '__main__':
    main()
