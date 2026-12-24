# -*- coding: utf-8 -*-
"""ogkalu/comic-text-and-bubble-detector（RT-DETR v2，Apache-2.0）的試驗用執行腳本。

開發用：不進產品路徑、伺服器不載入、打包不收。對樣本集每頁跑找字，寫「原始偵測檔」
<樣本根>/raw/<名稱>/<id>.json 與 _info.json；再用 make_run.py 轉成 manga-compare 的結果檔。

類別（config 的 id2label）：0 bubble（對話框）、1 text_bubble（框內字）、2 text_free（框外字）。

兩種 backend：
  torch：transformers 的 RTDetrV2ForObjectDetection＋影像處理器，
         後處理用 image_processor.post_process_object_detection（sigmoid、300 個 query×3 類攤平取前 300；
         同一個 query 可能以兩個類別各出一次、框完全相同）。
         影像處理器預設 --processor pil：transformers 5 的 RTDetrImageProcessorPil（＝transformers 4.x 的
         RTDetrImageProcessor，模型訓練時的版本）。transformers 5 的 RTDetrImageProcessor 改成 torchvision 縮放
         （--processor tv），和 PIL 每個像素最多差 1/255。
  onnx ：onnxruntime 跑模型資料夾裡的 .onnx。前處理自己做、和 RTDetrImageProcessorPil 逐像素相同（實測最大差 6e-8）：
         RGB → PIL 雙線性縮放成 640×640（不保持比例、不補邊）→ /255 → CHW float32，不做 normalize。

ONNX 的輸入輸出（onnxruntime 1.32 實際查到的，三個檔名稱與意義相同，見 README）：
  輸入  images             float32 [N,3,H,W]（餵 640×640、0–1；detector-v4-s_int8.onnx 固定 [1,3,640,640]）
        orig_target_sizes  int64   [N,2]，內容是 (w, h)——注意是寬在前
  輸出  labels  int64   [N,300]
        boxes   float32 [N,300,4]：已乘上 orig_target_sizes 的原圖像素 xyxy
        scores  float32 [N,300]：已 sigmoid
  也就是 RT-DETR 官方 deploy 匯出的格式（後處理已在圖裡：300 query×3 類攤平取前 300）。
  (w, h) 的順序與 xyxy 已用 old10 對 torch 結果核對過（非正方形頁框對得上）。
  腳本在載入時檢查名稱；不是這個格式就報錯停下（不猜）。
"""
import argparse
import json
import os
import statistics
import subprocess
import sys
import time
from pathlib import Path

CLASSES = {0: 'bubble', 1: 'text_bubble', 2: 'text_free'}
REPO_ID = 'ogkalu/comic-text-and-bubble-detector'
SIZE = 640


def die(msg, code=1):
    print(f'錯誤：{msg}', file=sys.stderr)
    sys.exit(code)


def load_rgb(path):
    """讀圖並轉 RGB；有透明的先鋪白底（和 render/manga_detect.py 同一種處理）。"""
    from PIL import Image
    img = Image.open(path)
    img.load()
    if img.mode in ('RGBA', 'LA', 'PA') or 'transparency' in img.info:
        im = img.convert('RGBA')
        bg = Image.new('RGBA', im.size, (255, 255, 255, 255))
        bg.alpha_composite(im)
        return bg.convert('RGB')
    return img.convert('RGB')


def nvidia_smi_used():
    """跑之前整張卡已用的記憶體（MiB）；查不到回 None。"""
    try:
        out = subprocess.run(['nvidia-smi', '--query-gpu=memory.used,memory.total', '--format=csv,noheader,nounits'],
                             capture_output=True, text=True, timeout=30)
        if out.returncode != 0:
            return None
        used, total = [int(x.strip()) for x in out.stdout.strip().splitlines()[0].split(',')]
        return {'usedMiB': used, 'totalMiB': total}
    except Exception:
        return None


def clamp_box(b, w, h):
    x0, y0, x1, y1 = (float(v) for v in b)
    x0 = min(max(x0, 0.0), w); x1 = min(max(x1, 0.0), w)
    y0 = min(max(y0, 0.0), h); y1 = min(max(y1, 0.0), h)
    if x1 < x0: x0, x1 = x1, x0
    if y1 < y0: y0, y1 = y1, y0
    return [round(x0, 2), round(y0, 2), round(x1, 2), round(y1, 2)]


# ---------------------------------------------------------------- torch

def processor_class(kind):
    """pil：PIL 縮放（transformers 4.x 的 RTDetrImageProcessor 就是這種；5.x 改名 RTDetrImageProcessorPil）。
    tv：transformers 5.x 的 RTDetrImageProcessor（torchvision 縮放，antialias；和 PIL 每個像素最多差 1/255）。"""
    import transformers
    major = int(transformers.__version__.split('.')[0])
    if kind == 'pil':
        if major >= 5:
            from transformers.models.rt_detr.image_processing_pil_rt_detr import RTDetrImageProcessorPil
            return RTDetrImageProcessorPil
        from transformers import RTDetrImageProcessor
        return RTDetrImageProcessor
    if major >= 5:
        from transformers import RTDetrImageProcessor
        return RTDetrImageProcessor
    from transformers import RTDetrImageProcessorFast
    return RTDetrImageProcessorFast


class TorchDetector:
    def __init__(self, model_dir, device, processor='pil'):
        t_imp = time.perf_counter()
        import torch
        from transformers import RTDetrV2ForObjectDetection
        processor_cls = processor_class(processor)   # 一併匯入 transformers 的影像處理器模組
        self.import_ms = (time.perf_counter() - t_imp) * 1000   # 匯入套件；不計入 loadMs
        t_load = time.perf_counter()
        self.torch = torch
        self.device = device
        self.cuda = device == 'cuda'
        if self.cuda and not torch.cuda.is_available():
            die('指定 --device cuda，但 torch.cuda.is_available() 是 False')
        if self.cuda:
            torch.cuda.reset_peak_memory_stats()
        self.processor = processor_cls.from_pretrained(model_dir, local_files_only=True)
        self.model = RTDetrV2ForObjectDetection.from_pretrained(model_dir, local_files_only=True).to(device).eval()
        id2label = {int(k): v for k, v in self.model.config.id2label.items()}
        if id2label != CLASSES:
            die(f'模型的 id2label 和預期不同：{id2label}')
        self.sync()
        self.load_ms = (time.perf_counter() - t_load) * 1000
        self.model_file = 'model.safetensors'

    def sync(self):
        if self.cuda:
            self.torch.cuda.synchronize()

    def detect(self, path, min_score):
        torch = self.torch
        img = load_rgb(path)
        w, h = img.size
        inputs = self.processor(images=img, return_tensors='pt').to(self.device)
        with torch.inference_mode():
            out = self.model(**inputs)
        res = self.processor.post_process_object_detection(out, target_sizes=torch.tensor([(h, w)]), threshold=min_score)[0]
        boxes = res['boxes'].detach().cpu().tolist()
        scores = res['scores'].detach().cpu().tolist()
        labels = res['labels'].detach().cpu().tolist()
        return w, h, list(zip(boxes, scores, labels))


# ---------------------------------------------------------------- onnx

ONNX_IN = ('images', 'orig_target_sizes')
ONNX_OUT = ('labels', 'boxes', 'scores')


def onnx_io(sess):
    ins = [(i.name, i.type, list(i.shape)) for i in sess.get_inputs()]
    outs = [(o.name, o.type, list(o.shape)) for o in sess.get_outputs()]
    return ins, outs


class OnnxDetector:
    def __init__(self, model_dir, device, onnx_file):
        t_imp = time.perf_counter()
        import numpy as np
        import onnxruntime as ort
        self.import_ms = (time.perf_counter() - t_imp) * 1000   # 匯入套件；不計入 loadMs
        t_load = time.perf_counter()
        self.np = np
        path = Path(model_dir) / onnx_file
        if not path.is_file():
            die(f'找不到 ONNX 檔：{path}')
        if device == 'cuda':
            if 'CUDAExecutionProvider' not in ort.get_available_providers():
                die('指定 --device cuda，但這個 onnxruntime 沒有 CUDAExecutionProvider'
                    f'（可用：{ort.get_available_providers()}；要裝 onnxruntime-gpu）。不自動退回 CPU。')
            providers = ['CUDAExecutionProvider']
        else:
            providers = ['CPUExecutionProvider']
        self.sess = ort.InferenceSession(str(path), providers=providers)
        got = self.sess.get_providers()
        if device == 'cuda' and 'CUDAExecutionProvider' not in got:
            die(f'CUDAExecutionProvider 沒有載入成功（實際：{got}）。不自動退回 CPU。')
        ins, outs = onnx_io(self.sess)
        in_names = tuple(n for n, _, _ in ins)
        out_names = tuple(n for n, _, _ in outs)
        if set(in_names) != set(ONNX_IN) or set(out_names) != set(ONNX_OUT):
            die(f'ONNX 輸入輸出不是預期的格式：輸入 {ins}，輸出 {outs}')
        self.io = {'inputs': ins, 'outputs': outs}
        self.load_ms = (time.perf_counter() - t_load) * 1000
        self.model_file = onnx_file

    def sync(self):
        pass

    def preprocess(self, img):
        """和 RTDetrImageProcessor（do_resize 640×640 雙線性、do_rescale 1/255、不 normalize、不 pad）等價。"""
        from PIL import Image
        np = self.np
        im = img.resize((SIZE, SIZE), resample=Image.BILINEAR)
        arr = np.asarray(im, dtype=np.float32) * np.float32(1 / 255)
        return np.ascontiguousarray(arr.transpose(2, 0, 1)[None])

    def detect(self, path, min_score):
        np = self.np
        img = load_rgb(path)
        w, h = img.size
        x = self.preprocess(img)
        sizes = np.array([[w, h]], dtype=np.int64)
        labels, boxes, scores = self.sess.run(list(ONNX_OUT), {'images': x, 'orig_target_sizes': sizes})
        labels, boxes, scores = labels[0], boxes[0], scores[0]
        keep = scores >= min_score
        order = np.argsort(-scores[keep], kind='stable')
        dets = list(zip(boxes[keep][order].tolist(), scores[keep][order].tolist(), labels[keep][order].tolist()))
        return w, h, dets


# ---------------------------------------------------------------- main

def pctl(vals, q):
    """最近序位法（和 manga-compare 一樣）。"""
    if not vals:
        return None
    s = sorted(vals)
    import math
    k = max(1, math.ceil(q * len(s)))
    return s[k - 1]


def main():
    ap = argparse.ArgumentParser(description='ogkalu/comic-text-and-bubble-detector 試跑（寫 raw 偵測檔）')
    ap.add_argument('--set', required=True, help='樣本根目錄（含 pages.json）')
    ap.add_argument('--raw', required=True, help='raw 名稱（輸出到 <set>/raw/<名稱>/）')
    ap.add_argument('--device', required=True, choices=['cuda', 'cpu'])
    ap.add_argument('--backend', default='torch', choices=['torch', 'onnx'])
    ap.add_argument('--onnx-file', default='detector.onnx')
    ap.add_argument('--processor', default='pil', choices=['pil', 'tv'],
                    help='torch 路徑的前處理：pil（預設，和 onnx 路徑完全相同）或 tv（transformers 5 的 torchvision 版）')
    ap.add_argument('--model-dir', default=None, help='預設 <set 的上一層>/manga-local-models/ogkalu-ctbd')
    ap.add_argument('--only', default=None, help='只跑 pages.json 裡 set 等於這個值的頁')
    ap.add_argument('--min-score', type=float, default=0.05)
    ap.add_argument('--repeat', type=int, default=1, help='每頁跑 N 次取 ms 中位數（偵測結果取最後一次）')
    a = ap.parse_args()

    import re
    if not re.fullmatch(r'[A-Za-z0-9._-]+', a.raw):
        die('--raw 只能用英數字與 . _ -', 2)
    if a.repeat < 1:
        die('--repeat 要 ≥ 1', 2)
    root = Path(a.set)
    model_dir = Path(a.model_dir) if a.model_dir else root.parent / 'manga-local-models' / 'ogkalu-ctbd'
    if not (model_dir / 'config.json').is_file():
        die(f'模型資料夾沒有 config.json：{model_dir}（下載方式見 README）')
    # 一律從本機載入，不連網
    os.environ['HF_HUB_OFFLINE'] = '1'
    os.environ['TRANSFORMERS_OFFLINE'] = '1'

    pj = json.loads((root / 'pages.json').read_text(encoding='utf-8'))
    pages = [p for p in pj['pages'] if a.only is None or p.get('set') == a.only]
    if not pages:
        die(f'沒有頁（--only {a.only}）')
    missing = [p['id'] for p in pages if not (root / p['file']).is_file()]
    pages = [p for p in pages if p['id'] not in missing]
    if missing:
        print(f'！！原圖不存在、略過：{", ".join(missing)}')
    if not pages:
        die('沒有可跑的頁')

    gpu_before = nvidia_smi_used() if a.device == 'cuda' else None
    det = (TorchDetector(model_dir, a.device, a.processor) if a.backend == 'torch'
           else OnnxDetector(model_dir, a.device, a.onnx_file))
    load_ms, import_ms = det.load_ms, det.import_ms   # loadMs 只算建立模型／載入權重／搬到裝置；匯入另記
    out_dir = root / 'raw' / a.raw  # 模型載入成功才建資料夾
    out_dir.mkdir(parents=True, exist_ok=True)
    print(f'載入 {a.backend}/{a.device}：{load_ms:.0f} ms（另：匯入套件 {import_ms:.0f} ms）')
    if a.backend == 'onnx':
        print(f'ONNX 輸入：{det.io["inputs"]}')
        print(f'ONNX 輸出：{det.io["outputs"]}')

    # 暖機：第一頁跑一次（不計入每頁時間）
    det.sync()
    t0 = time.perf_counter()
    det.detect(root / pages[0]['file'], a.min_score)
    det.sync()
    first_ms = (time.perf_counter() - t0) * 1000
    print(f'暖機（{pages[0]["id"]}）：{first_ms:.0f} ms')

    all_ms, failed = [], []
    for p in pages:
        try:
            times = []
            for _ in range(a.repeat):
                det.sync()
                t0 = time.perf_counter()
                w, h, dets = det.detect(root / p['file'], a.min_score)
                det.sync()
                times.append((time.perf_counter() - t0) * 1000)
        except Exception as e:  # 單頁失敗不中止其他頁
            failed.append(p['id'])
            print(f'！！{p["id"]} 失敗：{type(e).__name__}: {e}')
            continue
        ms = statistics.median(times)
        if (p.get('w'), p.get('h')) != (w, h):
            print(f'注意：{p["id"]} 實際尺寸 {w}×{h} 和 pages.json 的 {p.get("w")}×{p.get("h")} 不同（以實際為準）')
        out = []
        for box, score, label in dets:
            cls = CLASSES.get(int(label))
            if cls is None:
                continue
            out.append({'box': clamp_box(box, w, h), 'cls': cls, 'score': round(float(score), 4)})
        out.sort(key=lambda d: -d['score'])
        (out_dir / f'{p["id"]}.json').write_text(
            json.dumps({'page': p['id'], 'w': w, 'h': h, 'ms': round(ms, 1), 'dets': out}, ensure_ascii=False),
            encoding='utf-8')
        all_ms.append(ms)
        n = {c: sum(1 for d in out if d['cls'] == c) for c in CLASSES.values()}
        print(f'{p["id"]}: {ms:.0f} ms  dets={len(out)} {n}')

    import importlib.metadata as md
    def ver(pkg):
        try:
            return md.version(pkg)
        except Exception:
            return None
    info = {
        'model': f'{REPO_ID} ({det.model_file}, {a.backend})',
        'repo': REPO_ID,
        'modelFile': det.model_file,
        'modelDir': str(model_dir),
        'backend': a.backend,
        'device': a.device,
        'classes': list(CLASSES.values()),
        'minScore': a.min_score,
        'repeat': a.repeat,
        'versions': {'python': sys.version.split()[0], 'torch': ver('torch'), 'transformers': ver('transformers'),
                     'onnxruntime': ver('onnxruntime') or ver('onnxruntime-gpu'), 'pillow': ver('pillow'),
                     'numpy': ver('numpy')},
        'importMs': round(import_ms, 1),
        'loadMs': round(load_ms, 1),
        'firstMs': round(first_ms, 1),
        'firstPage': pages[0]['id'],
        'pages': len(all_ms),
        'msMedian': round(statistics.median(all_ms), 1) if all_ms else None,
        'msP90': round(pctl(all_ms, 0.9), 1) if all_ms else None,
        'msNote': ('同一行程內、模型已載入且已用第一頁暖機一次；每頁 ms＝讀圖解碼＋前處理＋推論＋後處理'
                   + ('（前後 torch.cuda.synchronize）' if a.backend == 'torch' and a.device == 'cuda' else '')
                   + (f'，每頁跑 {a.repeat} 次取中位數' if a.repeat > 1 else '')
                   + '；不含行程啟動與模型載入（loadMs 另記）；loadMs 不含匯入套件，匯入另記 importMs'),
        'failed': failed,
        'skippedNoImage': missing,
    }
    if a.backend == 'onnx':
        info['onnxIO'] = det.io
    if a.backend == 'torch':
        info['imageProcessor'] = f'{type(det.processor).__name__} (--processor {a.processor})'
    if a.device == 'cuda':
        info['gpuBefore'] = gpu_before
        if a.backend == 'torch':
            import torch
            info['torchMaxMemoryAllocatedMiB'] = round(torch.cuda.max_memory_allocated() / 2**20, 1)
            info['gpuName'] = torch.cuda.get_device_name(0)
    (out_dir / '_info.json').write_text(json.dumps(info, ensure_ascii=False, indent=2), encoding='utf-8')
    print(f'寫 {len(all_ms)} 頁到 {out_dir}；ms 中位數 {info["msMedian"]}、p90 {info["msP90"]}')
    if failed or missing:
        sys.exit(1)


if __name__ == '__main__':
    main()
