#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""run_ctd.py：用 comic-text-detector（dmMaze，GPL-3.0）對樣本集跑找字，寫原始偵測檔（raw）。

只給開發比對用，不進產品路徑。授權注意：
- comic-text-detector 是 GPL-3.0。本腳本**不含**它的任何程式碼，只在執行時從 repo 外的 clone
  （--repo）匯入；模型檔（.pt／.onnx）也放 repo 外、不進 git。
- 下載來的 .pt 是 pickle：本腳本強制 torch.load(weights_only=True)，並在模型建構前檢查
  checkpoint 裡的 yolov5 cfg（clone 的 parse_model 會對 cfg 字串做 eval），只放行已知的名稱。

用法（在任何資料夾都可）：
  python run_ctd.py --set <樣本根> --raw <名稱> --device cuda|cpu --repo <clone 路徑>
                    --model <.pt 或 .onnx> [--only <set>[,<set>…]] [--repeat 1] [--save-mask]
                    [--input-order rgb|repo] [--conf-thresh 0.4] [--nms-thresh 0.35]

輸出：
  <樣本根>/raw/<名稱>/<id>.json   {page, w, h, ms, msNoRefine, dets:[{box, cls, score, dir, lines, fontSize, lang}]}
  <樣本根>/raw/<名稱>/_info.json  模型、版本、載入／暖機時間、ms 中位數與 p90、量法說明
  <樣本根>/raw/<名稱>/mask/<id>.png（--save-mask 時）
結束碼：0 正常；1 有頁失敗（其餘照跑）；2 參數或環境錯誤。
"""
import argparse
import hashlib
import json
import math
import os
import platform
import re
import statistics
import subprocess
import sys
import time
import types
import warnings

# ---------------------------------------------------------------------------
# 相容墊片：clone 是 2023 年的程式，要在 Python 3.13／numpy 2.x／torch 2.x 跑需要的繞法。
# 全部在這裡做、不改 clone 裡的檔。套用了哪些記進 _info.json 的 shims。
# ---------------------------------------------------------------------------
SHIMS = []


def install_shims():
    import numpy as np

    # utils/io_utils.py 在 import 時引用 np.bool8、np.float_（numpy 2.0 已移除）
    if not hasattr(np, 'bool8'):
        np.bool8 = np.bool_
        SHIMS.append('numpy: np.bool8 = np.bool_（io_utils 匯入時用到，numpy 2 已移除）')
    if not hasattr(np, 'float_'):
        np.float_ = np.float64
        SHIMS.append('numpy: np.float_ = np.float64（io_utils 匯入時用到，numpy 2 已移除）')

    # 只在 import 時被引用、推論用不到的訓練／網路套件：沒裝就塞空模組
    def stub(name, **attrs):
        try:
            __import__(name)
            return
        except ImportError:
            pass
        m = types.ModuleType(name)
        m.__dict__.update(attrs)
        m.__file__ = '<run_ctd stub>'
        sys.modules[name] = m
        SHIMS.append('假模組 %s（只在 import 時引用，推論不用）' % name)

    stub('wandb')                                              # utils/general.py
    stub('torchsummary', summary=lambda *a, **k: None)         # basemodel.py
    stub('requests')                                           # models/yolov5/common.py
    stub('tqdm', tqdm=lambda it=None, *a, **k: it)             # inference.py
    try:
        with warnings.catch_warnings():
            warnings.simplefilter('ignore')
            import pkg_resources  # noqa: F401  utils/yolov5_utils.py
    except ImportError:
        from packaging.version import parse as _parse
        m = types.ModuleType('pkg_resources')
        m.parse_version = _parse
        sys.modules['pkg_resources'] = m
        SHIMS.append('假模組 pkg_resources（parse_version 用 packaging 代替）')


# yolov5 cfg 裡允許出現的字串（parse_model 會 eval 它們）。值來自 comictextdetector.pt 的 blk_det.cfg。
CFG_ALLOWED_STR = {'Conv', 'C3', 'SPPF', 'nn.Upsample', 'Concat', 'Detect', 'None', 'nc', 'anchors', 'nearest'}


def check_cfg(obj, path='cfg'):
    """遞迴走 cfg，任何不在允許清單的字串都擋下（防 eval 被塞任意程式）。"""
    if isinstance(obj, str):
        if obj not in CFG_ALLOWED_STR:
            raise RuntimeError('checkpoint 的 yolov5 cfg 有不認得的字串 %r（%s），為安全不載入' % (obj, path))
    elif isinstance(obj, dict):
        for k, v in obj.items():   # 鍵不會被 eval，只檢查值
            if not isinstance(k, str):
                raise RuntimeError('checkpoint 的 yolov5 cfg 鍵不是字串（%s）' % path)
            check_cfg(v, '%s.%s' % (path, k))
    elif isinstance(obj, (list, tuple)):
        for i, v in enumerate(obj):
            check_cfg(v, '%s[%d]' % (path, i))
    elif obj is None or isinstance(obj, (bool, int, float)):
        pass
    else:
        raise RuntimeError('checkpoint 的 yolov5 cfg 有不認得的型別 %s（%s）' % (type(obj).__name__, path))


def install_safe_torch_load():
    """把 torch.load 包一層：強制 weights_only=True；載到含 blk_det.cfg 的 dict 就先檢查 cfg。"""
    import torch
    orig = torch.load

    def safe_load(f, *args, **kwargs):
        kwargs['weights_only'] = True
        obj = orig(f, *args, **kwargs)
        if isinstance(obj, dict):
            for v in obj.values():
                if isinstance(v, dict) and 'cfg' in v:
                    check_cfg(v['cfg'])
            if 'cfg' in obj:
                check_cfg(obj['cfg'])
        return obj

    torch.load = safe_load
    SHIMS.append('torch.load 強制 weights_only=True，並檢查 yolov5 cfg 字串（clone 原本沒帶 weights_only）')


# ---------------------------------------------------------------------------
# 小工具
# ---------------------------------------------------------------------------
ID_RE = re.compile(r'^[^\\/:*?"<>|]+$')


def sha256_file(p):
    h = hashlib.sha256()
    with open(p, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def repo_commit(repo):
    try:
        out = subprocess.run(['git', '-C', repo, 'rev-parse', 'HEAD'], capture_output=True, text=True, timeout=20)
        if out.returncode == 0:
            return out.stdout.strip()
    except Exception:
        pass
    return None


def nvidia_smi_used():
    try:
        out = subprocess.run(['nvidia-smi', '--query-gpu=name,memory.used,memory.total',
                              '--format=csv,noheader,nounits'], capture_output=True, text=True, timeout=20)
        if out.returncode == 0:
            rows = []
            for line in out.stdout.strip().splitlines():
                parts = [s.strip() for s in line.split(',')]
                if len(parts) == 3:
                    rows.append({'name': parts[0], 'usedMB': int(parts[1]), 'totalMB': int(parts[2])})
            return rows
    except Exception:
        pass
    return None


def pctl_nearest(vals, p):
    """最近序位法（和 manga-compare 一致）。"""
    if not vals:
        return None
    s = sorted(vals)
    k = max(1, math.ceil(p / 100.0 * len(s)))
    return s[k - 1]


def r2(x):
    return round(float(x), 2)


def write_json(p, obj):
    tmp = p + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(obj, f, ensure_ascii=False, indent=1)
        f.write('\n')
    os.replace(tmp, p)


class PagesError(Exception):
    pass


def load_pages(root, only):
    try:
        with open(os.path.join(root, 'pages.json'), encoding='utf-8-sig') as f:   # 容許 BOM
            data = json.load(f)
    except ValueError as e:
        raise PagesError('pages.json 不是合格的 JSON：%s' % e)
    pages = data.get('pages') if isinstance(data, dict) else None
    if not isinstance(pages, list):
        raise PagesError('pages.json 格式不對：沒有 pages 陣列')
    sets = set(s for s in only.split(',') if s) if only else None
    out, seen = [], set()
    for p in pages:
        if not isinstance(p, dict):
            raise PagesError('pages.json：pages 裡有不是物件的項目')
        pid, file = p.get('id'), p.get('file')
        if not isinstance(pid, str) or not ID_RE.match(pid) or pid == '_info':
            raise PagesError('pages.json：id 不合格：%r' % (pid,))
        if pid in seen:
            raise PagesError('pages.json：id 重複：%s' % pid)
        seen.add(pid)
        if not isinstance(file, str) or '\\' in file or file.startswith('/') or ':' in file or '..' in file.split('/'):
            raise PagesError('pages.json：%s 的 file 不合格：%r' % (pid, file))
        if sets is None or p.get('set') in sets:
            out.append(p)
    return out


# ---------------------------------------------------------------------------
def main():
    ap = argparse.ArgumentParser(description='comic-text-detector 找字 → 原始偵測檔')
    ap.add_argument('--set', required=True, help='樣本根目錄（有 pages.json）')
    ap.add_argument('--raw', required=True, help='raw 名稱（英數字與 . _ -）')
    ap.add_argument('--device', required=True, choices=['cuda', 'cpu'])
    ap.add_argument('--repo', required=True, help='comic-text-detector 的 clone 路徑（repo 外）')
    ap.add_argument('--model', required=True, help='comictextdetector.pt 或 comictextdetector.pt.onnx')
    ap.add_argument('--only', default=None, help='只跑這些 set（逗號分隔）')
    ap.add_argument('--repeat', type=int, default=1, help='每頁跑 N 次，ms 取中位數')
    ap.add_argument('--save-mask', action='store_true', help='另存 mask_refined 到 raw/<名稱>/mask/<id>.png')
    ap.add_argument('--input-order', choices=['rgb', 'repo'], default='rgb',
                    help='rgb（預設）：讓網路收到 RGB（和訓練一致）；repo：照 clone 的 inference.py 直接餵 BGR'
                         '（.pt 路徑網路會收到 BGR、.onnx 路徑收到 RGB）')
    ap.add_argument('--conf-thresh', type=float, default=0.4, help='YOLO 信心門檻（預設 0.4，clone 預設）')
    ap.add_argument('--nms-thresh', type=float, default=0.35, help='YOLO NMS IoU 門檻（預設 0.35，clone 預設）')
    args = ap.parse_args()

    if not re.match(r'^[A-Za-z0-9._-]+$', args.raw) or set(args.raw) == {'.'}:
        print('--raw 只能用英數字與 . _ -', file=sys.stderr)
        return 2
    if args.repeat < 1:
        print('--repeat 要 ≥ 1', file=sys.stderr)
        return 2
    if not (0.0 <= args.conf_thresh <= 1.0) or not (0.0 <= args.nms_thresh <= 1.0):
        print('--conf-thresh、--nms-thresh 要在 0～1 之間', file=sys.stderr)
        return 2
    root = os.path.abspath(args.set)
    repo = os.path.abspath(args.repo)
    model_path = os.path.abspath(args.model)
    is_onnx = model_path.lower().endswith('.onnx')
    for p, what in ((os.path.join(root, 'pages.json'), '樣本根的 pages.json'),
                    (os.path.join(repo, 'inference.py'), 'clone 的 inference.py'),
                    (model_path, '模型檔')):
        if not os.path.isfile(p):
            print('找不到%s：%s' % (what, p), file=sys.stderr)
            return 2
    if is_onnx and args.device == 'cuda':
        print('.onnx 在 clone 裡走 cv2.dnn（只有 CPU），請改 --device cpu', file=sys.stderr)
        return 2

    try:
        pages = load_pages(root, args.only)
    except PagesError as e:
        print(str(e), file=sys.stderr)
        return 2
    if not pages:
        print('沒有符合 --only 的頁', file=sys.stderr)
        return 2

    smi_before = nvidia_smi_used() if args.device == 'cuda' else None

    t_imp = time.perf_counter()
    install_shims()
    import numpy as np
    import cv2
    import torch
    install_safe_torch_load()

    # 從 repo 外的 clone 匯入（不複製程式碼）
    sys.path.insert(0, repo)
    import inference as ctd_inf  # noqa: E402  （clone 的模組）
    import_ms = (time.perf_counter() - t_imp) * 1000   # 匯入套件（numpy、cv2、torch、clone 模組等）；不計入 loadMs
    if args.device == 'cuda' and not torch.cuda.is_available():
        print('torch 看不到 CUDA', file=sys.stderr)
        return 2

    # 量 mask 精修耗時：把 inference 模組裡的 refine_mask 名稱換成計時包裝（行為不變）
    refine_acc = [0.0]
    orig_refine = ctd_inf.refine_mask

    def timed_refine(*a, **k):
        t = time.perf_counter()
        try:
            return orig_refine(*a, **k)
        finally:
            refine_acc[0] += time.perf_counter() - t

    ctd_inf.refine_mask = timed_refine

    cuda = args.device == 'cuda'

    def sync():
        if cuda:
            torch.cuda.synchronize()

    if cuda:
        torch.cuda.reset_peak_memory_stats()
    t0 = time.perf_counter()
    det = ctd_inf.TextDetector(model_path=model_path, input_size=1024, device=args.device, half=False,
                               nms_thresh=args.nms_thresh, conf_thresh=args.conf_thresh, mask_thresh=0.3, act='leaky')
    sync()
    load_ms = (time.perf_counter() - t0) * 1000

    # 網路收到的色彩順序：clone 的 preprocess_img 對 .pt 路徑是「BGR→RGB 再 [::-1]」＝原順序；
    # 對 .onnx 路徑是 BGR→RGB 後 blobFromImage 不換＝反順序。訓練資料是 RGB。
    if args.input_order == 'rgb':
        feed_rgb = (det.backend == 'torch')   # torch：餵 RGB；opencv：餵 BGR（它自己會轉成 RGB）
    else:
        feed_rgb = False                      # 照 clone 的 inference.py：一律餵 cv2 讀到的 BGR
    net_gets = ('RGB' if (feed_rgb == (det.backend == 'torch')) else 'BGR')

    def read_img(path):
        buf = np.fromfile(path, dtype=np.uint8)      # 中文路徑也能讀
        img = cv2.imdecode(buf, cv2.IMREAD_UNCHANGED)
        if img is None:
            raise RuntimeError('cv2.imdecode 解不開')
        if img.dtype != np.uint8:                    # 16 位元 PNG 之類
            img = (img.astype(np.float32) / (np.iinfo(img.dtype).max / 255.0)).round().clip(0, 255).astype(np.uint8)
        if img.ndim == 2:
            img = cv2.cvtColor(img, cv2.COLOR_GRAY2BGR)
        elif img.shape[2] == 4:                      # 有透明：鋪白底（和 README 的共通約定、manga_detect.py 一致）
            a = img[:, :, 3:4].astype(np.float32) / 255.0
            img = (img[:, :, :3].astype(np.float32) * a + 255.0 * (1.0 - a)).round().astype(np.uint8)
        elif img.shape[2] != 3:
            raise RuntimeError('不認得的通道數 %d' % img.shape[2])
        if feed_rgb:
            img = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
        return img

    def run_once(path):
        refine_acc[0] = 0.0
        sync()
        t = time.perf_counter()
        img = read_img(path)
        mask, mask_refined, blks = det(img)          # clone 的預設：refine_mode=REFINEMASK_INPAINT
        sync()
        ms = (time.perf_counter() - t) * 1000
        return img, mask_refined, blks, ms, ms - refine_acc[0] * 1000

    out_dir = os.path.join(root, 'raw', args.raw)
    os.makedirs(out_dir, exist_ok=True)
    if args.save_mask:
        os.makedirs(os.path.join(out_dir, 'mask'), exist_ok=True)

    def page_path(p):
        return os.path.join(root, *p['file'].split('/'))

    # 暖機：第一頁跑一次，不計入每頁
    first_ms = None
    try:
        _, _, _, first_ms, _ = run_once(page_path(pages[0]))
    except Exception as e:  # 暖機失敗照樣往下跑，該頁在正式迴圈會再報
        print('暖機失敗：%s: %s' % (type(e).__name__, e), file=sys.stderr)

    ms_list, ms_nr_list, errors, notes = [], [], [], []
    per_page = []
    dropped_total = 0
    for p in pages:
        pid = p['id']
        path = page_path(p)
        try:
            if not os.path.isfile(path):
                raise RuntimeError('原圖不存在：%s' % path)
            runs = [run_once(path) for _ in range(args.repeat)]
            img, mask_refined, blks, _, _ = runs[-1]
            ms = statistics.median(r[3] for r in runs)
            ms_nr = statistics.median(r[4] for r in runs)
            h, w = img.shape[:2]
            if (p.get('w'), p.get('h')) != (w, h):
                notes.append('%s：pages.json 寫 %sx%s，實際 %dx%d' % (pid, p.get('w'), p.get('h'), w, h))
            dets, dropped = [], 0
            for b in blks:
                x0, y0, x1, y1 = [float(v) for v in b.xyxy]
                x0, x1 = min(max(x0, 0.0), w), min(max(x1, 0.0), w)
                y0, y1 = min(max(y0, 0.0), h), min(max(y1, 0.0), h)
                if x1 <= x0 or y1 <= y0:
                    dropped += 1
                    continue
                dets.append({
                    'box': [r2(x0), r2(y0), r2(x1), r2(y1)],
                    'cls': 'text',
                    'score': 1,  # TextBlock 不帶分數（YOLO 的 conf 在分組成塊時就丟了）
                    'dir': 'v' if bool(b.vertical) else 'h',
                    'lines': len(b.lines),
                    'fontSize': r2(b.font_size),
                    'lang': str(b.language),
                })
            dropped_total += dropped
            rec = {'page': pid, 'w': w, 'h': h, 'ms': r2(ms), 'msNoRefine': r2(ms_nr), 'dets': dets}
            if dropped:
                rec['droppedDegenerate'] = dropped
            write_json(os.path.join(out_dir, pid + '.json'), rec)
            if args.save_mask:
                ok, enc = cv2.imencode('.png', mask_refined)
                if ok:
                    enc.tofile(os.path.join(out_dir, 'mask', pid + '.png'))
            ms_list.append(ms)
            ms_nr_list.append(ms_nr)
            per_page.append({'page': pid, 'n': len(dets), 'ms': r2(ms)})
            print('%-20s %3d 框  %8.1f ms（不含精修 %8.1f）' % (pid, len(dets), ms, ms_nr))
        except Exception as e:
            errors.append({'page': pid, 'error': '%s: %s' % (type(e).__name__, e)})
            print('%-20s 失敗：%s: %s' % (pid, type(e).__name__, e), file=sys.stderr)

    info = {
        'model': os.path.basename(model_path),
        'modelSha256': sha256_file(model_path),
        'repo': 'https://github.com/dmMaze/comic-text-detector',
        'repoCommit': repo_commit(repo),
        'license': 'GPL-3.0（程式只在執行時從 repo 外的 clone 匯入；模型檔不進 git）',
        'backend': det.backend,
        'device': args.device if det.backend == 'torch' else 'cpu',
        'inputOrder': args.input_order,
        'networkReceives': net_gets,
        'params': {'input_size': 1024, 'conf_thresh': args.conf_thresh, 'nms_thresh': args.nms_thresh, 'mask_thresh': 0.3, 'half': False,
                   'act': 'leaky', 'refine_mode': 'REFINEMASK_INPAINT（clone 預設）', 'keep_undetected_mask': False},
        'versions': {'python': platform.python_version(), 'torch': torch.__version__, 'cv2': cv2.__version__,
                     'numpy': np.__version__},
        'importMs': r2(import_ms),
        'loadMs': r2(load_ms),
        'firstMs': r2(first_ms) if first_ms is not None else None,
        'pages': len(pages),
        'pagesOk': len(ms_list),
        'repeat': args.repeat,
        'msMedian': r2(statistics.median(ms_list)) if ms_list else None,
        'msP90': r2(pctl_nearest(ms_list, 90)) if ms_list else None,
        'msNoRefineMedian': r2(statistics.median(ms_nr_list)) if ms_nr_list else None,
        'msNoRefineP90': r2(pctl_nearest(ms_nr_list, 90)) if ms_nr_list else None,
        'msNote': ('同一行程內、模型已載入且已用第一頁暖機一次之後；每頁 ms＝讀檔解碼＋TextDetector 完整呼叫'
                   '（前處理、推論、NMS、DB 行偵測、行分組成塊、mask 精修 REFINEMASK_INPAINT）；'
                   + ('cuda 計時前後 torch.cuda.synchronize()；' if cuda else '')
                   + 'msNoRefine＝ms 減去 refine_mask 的耗時（clone 的 API 沒有「不精修」的開關，'
                     '用包裝 inference.refine_mask 量它）；--repeat>1 時取中位數。不含行程啟動與模型載入；loadMs 不含匯入套件，匯入另記 importMs。'),
        'scoreNote': 'TextBlock 不帶信心分數，score 一律 1',
        'boxNote': '一個 TextBlock 一個框（文字塊層級；同一 YOLO 塊若行距離太大會被 clone 拆成多塊）；座標夾在圖內，空框丟掉',
        'droppedDegenerate': dropped_total,
        'perPage': per_page,
        'shims': SHIMS,
        'errors': errors,
        'notes': notes,
    }
    if cuda:
        info['cudaMaxMemoryAllocatedMB'] = r2(torch.cuda.max_memory_allocated() / 1048576)
        info['cudaMaxMemoryReservedMB'] = r2(torch.cuda.max_memory_reserved() / 1048576)
        info['nvidiaSmiBefore'] = smi_before
        info['gpu'] = torch.cuda.get_device_name(0)
    write_json(os.path.join(out_dir, '_info.json'), info)
    print('寫好 %d 頁 → %s（失敗 %d）' % (len(ms_list), out_dir, len(errors)))
    for n in notes:
        print('注意：' + n)
    return 1 if errors else 0


if __name__ == '__main__':
    sys.exit(main())
