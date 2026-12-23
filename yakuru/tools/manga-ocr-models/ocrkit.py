# -*- coding: utf-8 -*-
"""讀字模型共用骨架（P3-3）。

開發用：不進產品路徑、伺服器不載入、打包不收。各模型腳本只寫一個「辨識器」類別，
讀框、裁圖、計時、寫結果檔都由這裡做。骨架只用標準庫＋Pillow＋numpy（cv2 選用），
**不匯入 torch**——辨識器自己要用才匯入；有匯入 torch 時骨架才會順手做 cuda 同步與記顯存。

辨識器介面（詳見 README「ocrkit：辨識器介面」）：

    class Recognizer:
        name = 'manga-ocr (kha-white/manga-ocr-base)'   # 寫進結果檔與 run.json 的 model 字串（含版本）
        model_subdir = 'p33-manga-ocr'                  # --model-dir 預設 <樣本根的上一層>/manga-local-models/<這個>
        packages = ['torch', 'transformers']            # _info.json 記版本的套件（pillow、numpy 一定記）
        def imports(self, args): ...                    # 選填：匯入重套件（骨架計 importMs）
        def load(self, device, args): ...               # 必填：建立模型、載入權重、搬到裝置（骨架計 loadMs）
        def read(self, crop, block) -> dict: ...        # 必填：crop 是 PIL RGB；回 {"text": …, "raw": …, 其他自由欄位}
        def read_batch(self, crops, blocks) -> list: ...# 選填：一次讀多塊，回和輸入等長的 dict 陣列
        def sync(self): ...                             # 選填：計時前後的同步（沒有時：有匯入 torch 且 cuda 就 torch.cuda.synchronize()）
        def info(self) -> dict: ...                     # 選填：額外寫進 _info.json 的欄位

    if __name__ == '__main__':
        ocrkit.main(Recognizer, extra_args=lambda ap: ap.add_argument('--beam', type=int, default=1))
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

NAME_RE = re.compile(r'^[A-Za-z0-9][A-Za-z0-9._-]*$')
RUN_PREFIX = 'p33-'
# 辨識器回傳裡，這些鍵由骨架決定，不讓辨識器覆蓋（辨識器回 dir 時改記成 modelDir，不影響算分的接字順序）
RESERVED = {'id', 'box', 'kind', 'score', 'dir', 'ms', 'text', 'raw'}


class KitError(Exception):
    """參數或輸入錯：印訊息、結束碼 2。"""


def die(msg, code=1):
    print(f'錯誤：{msg}', file=sys.stderr)
    sys.exit(code)


# ---------------------------------------------------------------- 圖與框

def load_rgb(path):
    """讀圖並轉 RGB；有透明的先鋪白底（和 render/manga_detect.py、run_ogkalu.py 同一種處理）。"""
    from PIL import Image
    img = Image.open(path)
    img.load()
    if img.mode in ('RGBA', 'LA', 'PA') or 'transparency' in img.info:
        im = img.convert('RGBA')
        bg = Image.new('RGBA', im.size, (255, 255, 255, 255))
        bg.alpha_composite(im)
        return bg.convert('RGB')
    return img.convert('RGB')


def int_box(box, w, h, pad=0):
    """框轉整數像素（往外取整：左上 floor、右下 ceil），四周加 pad，夾在圖內；退化時補 1 px。"""
    x0 = math.floor(float(box[0])) - pad
    y0 = math.floor(float(box[1])) - pad
    x1 = math.ceil(float(box[2])) + pad
    y1 = math.ceil(float(box[3])) + pad
    x0 = min(max(x0, 0), w - 1)
    y0 = min(max(y0, 0), h - 1)
    x1 = min(max(x1, x0 + 1), w)
    y1 = min(max(y1, y0 + 1), h)
    return [x0, y0, x1, y1]


def crop_block(img, box, pad=0):
    """PIL RGB 圖的框內裁圖（int_box 規則）。"""
    w, h = img.size
    return img.crop(tuple(int_box(box, w, h, pad)))


# ---------------------------------------------------------------- 量測小工具

def pctl(vals, q):
    """最近序位法（和 manga-compare 一樣）。q 是 0–1。"""
    if not vals:
        return None
    s = sorted(vals)
    k = max(1, math.ceil(q * len(s)))
    return s[k - 1]


def r1(x):
    return None if x is None else round(float(x), 1)


def nvidia_smi_used():
    """整張卡已用／總共（MiB）；查不到回 None。"""
    try:
        out = subprocess.run(['nvidia-smi', '--query-gpu=memory.used,memory.total', '--format=csv,noheader,nounits'],
                             capture_output=True, text=True, timeout=30)
        if out.returncode != 0:
            return None
        used, total = [int(x.strip()) for x in out.stdout.strip().splitlines()[0].split(',')]
        return {'usedMiB': used, 'totalMiB': total}
    except Exception:
        return None


def peak_rss():
    """行程記憶體峰值（bytes）與量法。psutil（Windows 用 peak_wset）→ Windows API → 都沒有回 (None, 說明)。"""
    try:
        import psutil
        mi = psutil.Process().memory_info()
        if hasattr(mi, 'peak_wset'):
            return mi.peak_wset, 'psutil peak_wset（Windows 工作集峰值）'
        try:
            import resource
            return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss * 1024, 'resource ru_maxrss'
        except Exception:
            return mi.rss, 'psutil rss（目前值，不是峰值）'
    except ImportError:
        pass
    if sys.platform == 'win32':
        try:
            import ctypes
            from ctypes import wintypes

            class PMC(ctypes.Structure):
                _fields_ = [('cb', wintypes.DWORD), ('PageFaultCount', wintypes.DWORD),
                            ('PeakWorkingSetSize', ctypes.c_size_t), ('WorkingSetSize', ctypes.c_size_t),
                            ('QuotaPeakPagedPoolUsage', ctypes.c_size_t), ('QuotaPagedPoolUsage', ctypes.c_size_t),
                            ('QuotaPeakNonPagedPoolUsage', ctypes.c_size_t), ('QuotaNonPagedPoolUsage', ctypes.c_size_t),
                            ('PagefileUsage', ctypes.c_size_t), ('PeakPagefileUsage', ctypes.c_size_t)]
            pmc = PMC()
            pmc.cb = ctypes.sizeof(PMC)
            k32 = ctypes.WinDLL('kernel32')
            psapi = ctypes.WinDLL('psapi')
            k32.GetCurrentProcess.restype = wintypes.HANDLE
            ok = psapi.GetProcessMemoryInfo(k32.GetCurrentProcess(), ctypes.byref(pmc), pmc.cb)
            if ok:
                return pmc.PeakWorkingSetSize, 'Windows GetProcessMemoryInfo PeakWorkingSetSize'
        except Exception:
            pass
    return None, '沒有 psutil 也查不到 Windows API，略過'


def dir_bytes(path):
    """資料夾裡所有檔案的總位元組（不跟著連結走）；不存在回 None。"""
    p = Path(path)
    if not p.exists():
        return None
    if p.is_file():
        return p.stat().st_size
    total = 0
    for dp, dns, fns in os.walk(p, followlinks=False):
        for f in fns:
            try:
                total += os.lstat(os.path.join(dp, f)).st_size
            except OSError:
                pass
    return total


def pkg_versions(names):
    import importlib.metadata as md
    out = {'python': sys.version.split()[0]}
    for n in names:
        try:
            out[n] = md.version(n)
        except Exception:
            out[n] = None
    return out


def torch_if_loaded():
    """辨識器有匯入 torch 才回 torch 模組（骨架自己不匯入）。"""
    return sys.modules.get('torch')


# ---------------------------------------------------------------- 樣本集

def read_json(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def write_json(path, obj, indent=None):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    Path(path).write_text(json.dumps(obj, ensure_ascii=False, indent=indent), encoding='utf-8')


def load_pages(root, only=None, ids=None):
    pj = read_json(Path(root) / 'pages.json')
    pages = [p for p in pj['pages'] if isinstance(p, dict) and isinstance(p.get('id'), str)]
    if only:
        pages = [p for p in pages if p.get('set') == only]
    if ids:
        want = set(ids)
        unknown = sorted(want - {p['id'] for p in pages})
        if unknown:
            raise KitError(f'--pages 有不在清單裡的頁（或被 --only 篩掉）：{", ".join(unknown)}')
        pages = [p for p in pages if p['id'] in want]
    return pages


def page_file(root, p):
    f = str(p.get('file', ''))
    if not f or '\\' in f or f.startswith('/') or re.match(r'^[A-Za-z]:', f) or '..' in f.split('/'):
        raise KitError(f'{p.get("id")} 的 file 不是安全的相對路徑：{f!r}')
    return Path(root).joinpath(*f.split('/'))


# ---------------------------------------------------------------- 主流程

def _sync(rec, device):
    if hasattr(rec, 'sync'):
        rec.sync()
        return
    torch = torch_if_loaded()
    if device == 'cuda' and torch is not None and torch.cuda.is_available():
        torch.cuda.synchronize()


def _norm_result(res):
    if not isinstance(res, dict):
        raise TypeError(f'辨識器要回 dict，拿到 {type(res).__name__}')
    text = res.get('text')
    if text is None:
        text = ''
    if not isinstance(text, str):
        raise TypeError(f'text 要是字串，拿到 {type(text).__name__}')
    return res, text


def read_page(rec, img, blocks, pad, batch, device):
    """讀一頁的所有框。回 [(result_dict, text, blockMs)]，blockMs 在成批時是該批耗時平均分攤。"""
    out = []
    use_batch = batch != 1 and hasattr(rec, 'read_batch')
    if not use_batch:
        for b in blocks:
            _sync(rec, device)
            t0 = time.perf_counter()
            crop = crop_block(img, b['box'], pad)
            res = rec.read(crop, b)
            _sync(rec, device)
            ms = (time.perf_counter() - t0) * 1000
            res, text = _norm_result(res)
            out.append((res, text, ms))
        return out
    size = len(blocks) if batch <= 0 else batch
    for i in range(0, len(blocks), max(size, 1)):
        part = blocks[i:i + max(size, 1)]
        _sync(rec, device)
        t0 = time.perf_counter()
        crops = [crop_block(img, b['box'], pad) for b in part]
        results = rec.read_batch(crops, part)
        _sync(rec, device)
        ms = (time.perf_counter() - t0) * 1000
        if not isinstance(results, (list, tuple)) or len(results) != len(part):
            raise TypeError(f'read_batch 要回和輸入等長的陣列（輸入 {len(part)}，拿到 {len(results) if isinstance(results, (list, tuple)) else type(results).__name__}）')
        for res in results:
            res, text = _norm_result(res)
            out.append((res, text, ms / len(part)))
    return out


def build_parser(extra_args=None, description=None):
    ap = argparse.ArgumentParser(description=description or '讀字模型試跑（ocrkit 共用 CLI）')
    ap.add_argument('--set', required=True, help='樣本根目錄（含 pages.json、runs\\）')
    ap.add_argument('--in-run', required=True, help='輸入 run 名稱（讀 runs\\<名稱>\\<id>.json 的框）')
    ap.add_argument('--run', required=True, help='輸出 run 名稱（必須以 p33- 開頭）')
    ap.add_argument('--device', required=True, choices=['cuda', 'cpu'])
    ap.add_argument('--only', default=None, help='只跑 pages.json 裡 set 等於這個值的頁')
    ap.add_argument('--pages', default=None, help='只跑這些頁（逗號分隔）')
    ap.add_argument('--repeat', type=int, default=1, help='每頁跑 N 次取 ms 中位數（字取最後一次；各次不同會記在 _info.json）')
    ap.add_argument('--pad', type=int, default=0, help='裁圖四周多留幾 px（預設 0）')
    ap.add_argument('--batch', type=int, default=0,
                    help='0（預設）：辨識器有 read_batch 就一頁的框一次送；1：逐塊呼叫 read；N：每 N 塊一批')
    ap.add_argument('--model-dir', default=None, help='模型資料夾；預設 <樣本根的上一層>\\manga-local-models\\<辨識器的 model_subdir>')
    if extra_args:
        extra_args(ap)
    return ap


def main(Recognizer, extra_args=None, argv=None, description=None):
    ap = build_parser(extra_args, description)
    a = ap.parse_args(argv)
    try:
        return _main(Recognizer, a)
    except KitError as e:
        die(str(e), 2)


def _main(Recognizer, a):
    if not NAME_RE.match(a.run) or not a.run.startswith(RUN_PREFIX):
        raise KitError(f'--run 要以 {RUN_PREFIX} 開頭、只用英數字與 . _ -（拿到 {a.run!r}）')
    if not NAME_RE.match(a.in_run):
        raise KitError(f'--in-run 只能用英數字與 . _ -（拿到 {a.in_run!r}）')
    if a.run == a.in_run:
        raise KitError('--run 不能和 --in-run 相同')
    if a.repeat < 1:
        raise KitError('--repeat 要 ≥ 1')
    if a.pad < 0:
        raise KitError('--pad 要 ≥ 0')
    if a.batch < 0:
        raise KitError('--batch 要 ≥ 0')
    root = Path(a.set)
    if not (root / 'pages.json').is_file():
        raise KitError(f'找不到 {root / "pages.json"}')
    in_dir = root / 'runs' / a.in_run
    if not in_dir.is_dir():
        raise KitError(f'輸入 run 不存在：{in_dir}')
    ids = [x.strip() for x in a.pages.split(',') if x.strip()] if a.pages else None
    pages = load_pages(root, a.only, ids)
    if not pages:
        raise KitError(f'沒有頁（--only {a.only}）')
    rec = Recognizer()
    sub = getattr(rec, 'model_subdir', None)
    model_dir = Path(a.model_dir) if a.model_dir else (root.parent / 'manga-local-models' / sub if sub else None)
    a.model_dir = str(model_dir) if model_dir else None

    # 先確認輸入：原圖與輸入結果檔
    jobs, no_image, no_input = [], [], []
    for p in pages:
        f = page_file(root, p)
        if not f.is_file():
            no_image.append(p['id'])
            continue
        inf = in_dir / f'{p["id"]}.json'
        if not inf.is_file():
            no_input.append(p['id'])
            continue
        doc = read_json(inf)
        if not isinstance(doc.get('blocks'), list):
            raise KitError(f'{inf} 沒有 blocks 陣列')
        blocks = doc['blocks']
        has_id = [('id' in b) for b in blocks]
        if any(has_id) and not all(has_id):
            raise KitError(f'{inf} 的 blocks id 部分給、部分省略')
        if blocks and not all(has_id):
            blocks = [dict(b, id=i + 1) for i, b in enumerate(blocks)]
        jobs.append((p, f, blocks))
    if no_image:
        print(f'！！原圖不存在、略過：{", ".join(no_image)}')
    if no_input:
        print(f'！！輸入 run 沒有這些頁、略過：{", ".join(no_input)}')
    if not jobs:
        raise KitError('沒有可跑的頁')

    gpu_before = nvidia_smi_used() if a.device == 'cuda' else None
    t0 = time.perf_counter()
    if hasattr(rec, 'imports'):
        rec.imports(a)
    import_ms = (time.perf_counter() - t0) * 1000
    torch = torch_if_loaded()
    if a.device == 'cuda' and torch is not None:
        if not torch.cuda.is_available():
            die('指定 --device cuda，但 torch.cuda.is_available() 是 False')
        torch.cuda.reset_peak_memory_stats()
    t0 = time.perf_counter()
    rec.load(a.device, a)
    _sync(rec, a.device)
    load_ms = (time.perf_counter() - t0) * 1000
    torch = torch_if_loaded()   # 有的辨識器在 load 裡才匯入
    out_dir = root / 'runs' / a.run
    out_dir.mkdir(parents=True, exist_ok=True)
    # 這次要處理、但沒有輸入的頁：刪掉舊結果檔，免得留下和這次參數不符的檔（讓 score 報缺頁）
    for pid in no_input + no_image:
        old = out_dir / f'{pid}.json'
        if old.is_file():
            old.unlink()
            print(f'刪掉舊結果檔：{pid}（這次沒跑）')
    model_name = getattr(rec, 'name', Recognizer.__name__)
    print(f'{model_name}：載入 {a.device} {load_ms:.0f} ms（另：匯入 {import_ms:.0f} ms）')

    # 暖機：第一頁（有框的第一頁）跑一次，不計
    warm = next((j for j in jobs if j[2]), jobs[0])
    _sync(rec, a.device)
    t0 = time.perf_counter()
    img = load_rgb(warm[1])
    read_page(rec, img, warm[2], a.pad, a.batch, a.device)
    _sync(rec, a.device)
    first_ms = (time.perf_counter() - t0) * 1000
    print(f'暖機（{warm[0]["id"]}，{len(warm[2])} 塊）：{first_ms:.0f} ms')

    page_ms, block_ms, block_counts, failed, repeat_diff = [], [], [], [], []
    for p, f, blocks in jobs:
        pid = p['id']
        try:
            times, per_block, last, texts_seen = [], [], None, []
            for _ in range(a.repeat):
                _sync(rec, a.device)
                t0 = time.perf_counter()
                img = load_rgb(f)
                res = read_page(rec, img, blocks, a.pad, a.batch, a.device)
                _sync(rec, a.device)
                times.append((time.perf_counter() - t0) * 1000)
                per_block.append([r[2] for r in res])
                texts_seen.append([r[1] for r in res])
                last = res
        except Exception as e:  # 單頁失敗不中止其他頁
            failed.append(pid)
            print(f'！！{pid} 失敗：{type(e).__name__}: {e}')
            old = out_dir / f'{pid}.json'
            if old.is_file():
                old.unlink()
            continue
        if any(t != texts_seen[-1] for t in texts_seen):
            repeat_diff.append(pid)
        ms = statistics.median(times)
        out_blocks = []
        for i, b in enumerate(blocks):
            res, text, _ = last[i]
            bm = statistics.median([pb[i] for pb in per_block])
            ob = {'id': b['id'], 'box': b['box']}
            for k in ('kind', 'score', 'dir'):
                if b.get(k) is not None:
                    ob[k] = b[k]
            ob['text'] = text
            ob['raw'] = res.get('raw')
            ob['ms'] = r1(bm)
            for k, v in res.items():
                if k == 'dir':
                    ob['modelDir'] = v
                elif k not in RESERVED:
                    ob[k] = v
            out_blocks.append(ob)
            block_ms.append(bm)
        write_json(out_dir / f'{pid}.json', {
            'page': pid, 'run': a.run, 'step': 'ocr', 'model': model_name, 'ms': r1(ms),
            'blocks': out_blocks, 'note': f'in={a.in_run}',
        })
        page_ms.append(ms)
        block_counts.append(len(blocks))
        print(f'{pid}: {ms:.0f} ms  {len(blocks)} 塊')

    sync_note = '（前後 torch.cuda.synchronize）' if a.device == 'cuda' and torch is not None else ''
    batch_note = ('逐塊呼叫 read' if a.batch == 1 or not hasattr(rec, 'read_batch')
                  else ('一頁的框一次 read_batch' if a.batch == 0 else f'每 {a.batch} 塊一次 read_batch'))
    ms_note = ('同一行程內、模型已載入且已用第一頁暖機一次；每頁 ms＝讀圖解碼＋所有塊的裁圖、前處理、推論、解碼'
               + sync_note + f'；{batch_note}（成批時每塊 ms＝該批耗時平均分攤）'
               + (f'；每頁跑 {a.repeat} 次取中位數' if a.repeat > 1 else '')
               + '；不含行程啟動與模型載入（loadMs 另記，不含匯入套件，匯入另記 importMs）')
    note = (f'in-run={a.in_run}；pad={a.pad}；batch={a.batch}；repeat={a.repeat}'
            + (f'；only={a.only}' if a.only else '') + (f'；pages={a.pages}' if a.pages else ''))
    extra_note = getattr(rec, 'run_note', None)
    if callable(extra_note):
        extra_note = extra_note()
    if extra_note:
        note += f'；{extra_note}'
    write_json(out_dir / 'run.json', {'model': model_name, 'device': a.device, 'loadMs': r1(load_ms),
                                      'msNote': ms_note, 'note': note}, indent=2)
    info = {
        'model': model_name, 'device': a.device, 'inRun': a.in_run, 'pad': a.pad, 'batch': a.batch, 'repeat': a.repeat,
        'importMs': r1(import_ms), 'loadMs': r1(load_ms), 'firstMs': r1(first_ms), 'firstPage': warm[0]['id'],
        'pages': len(page_ms), 'blocks': len(block_ms),
        'blockMsMedian': r1(statistics.median(block_ms)) if block_ms else None, 'blockMsP90': r1(pctl(block_ms, 0.9)),
        'pageMsMedian': r1(statistics.median(page_ms)) if page_ms else None, 'pageMsP90': r1(pctl(page_ms, 0.9)),
        'blocksPerPageMedian': statistics.median(block_counts) if block_counts else None,
        'blocksPerPageMax': max(block_counts) if block_counts else None,
        'msNote': ms_note,
        'gpuBefore': gpu_before,
        'modelDir': a.model_dir, 'modelBytes': dir_bytes(a.model_dir) if a.model_dir else None,
        'versions': pkg_versions(['pillow', 'numpy'] + list(getattr(rec, 'packages', []))),
        'cpuCount': os.cpu_count(),
        'failed': failed, 'skippedNoImage': no_image, 'skippedNoInput': no_input,
        'repeatTextDiffers': repeat_diff,
    }
    if torch is not None:
        try:
            info['torchThreads'] = torch.get_num_threads()
            if a.device == 'cuda':
                info['torchMaxMemoryAllocatedMiB'] = round(torch.cuda.max_memory_allocated() / 2**20, 1)
                info['gpuName'] = torch.cuda.get_device_name(0)
        except Exception as e:
            info['torchInfoError'] = str(e)
    if a.device == 'cpu':
        peak, how = peak_rss()
        info['processPeakMiB'] = round(peak / 2**20, 1) if peak else None
        info['processPeakHow'] = how
    if hasattr(rec, 'info'):
        info.update(rec.info() or {})
    write_json(out_dir / '_info.json', info, indent=2)
    print(f'寫 {len(page_ms)} 頁到 {out_dir}；每頁 ms 中位數 {info["pageMsMedian"]}、p90 {info["pageMsP90"]}；'
          f'每塊 ms 中位數 {info["blockMsMedian"]}、p90 {info["blockMsP90"]}')
    if repeat_diff:
        print(f'注意：這些頁 --repeat 各次讀到的字不同：{", ".join(repeat_diff)}')
    code = 1 if (failed or no_image or no_input) else 0
    if code:
        sys.exit(code)
    return 0
