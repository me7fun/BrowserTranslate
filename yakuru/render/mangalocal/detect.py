# -*- coding: utf-8 -*-
"""漫畫本機翻譯 worker：找字（ogkalu/comic-text-and-bubble-detector，RT-DETR v2，Apache-2.0）。

職責：一頁 RGB 圖 → 整頁的字框、切 2×2 補找的字框、對話框（bubble 類別）。去重、收緊、分塊在 boxes.py。
介面（interfaces.md）：
  Detector(model_dir, device)：device 'cuda'|'cpu'；model_dir 只需要 config.json、preprocessor_config.json、model.safetensors。
  Detector.detect(rgb) → {'page':  [{'box':[x1,y1,x2,y2] float, 'cls':'text_bubble'|'text_free', 'score'}],  整頁，≥0.4，不分類別 NMS 0.5
                          'tiles': [{'box', 'cls', 'score'}],      切 2×2，≥0.25，已換回原圖座標、已丟碰內側切線的
                          'bubbles': [{'box', 'score'}],           bubble 類別，整頁，≥0.4
                          'ms': {'page': int, 'tiles': int}}
規則與門檻（知識頁 decisions/manga-local-text-detector.md〈決定〉；試驗腳本 tools/manga-detect-models/run_ogkalu*.py）：
  - 前處理自己寫、不用 transformers 的影像處理器：RGB → PIL 雙線性縮成 640×640（不保持比例、不補邊）→ ×(1/255)（先轉 float64 再轉 float32，
    和 transformers 的 RTDetrImageProcessorPil 逐像素相同）、不 normalize。門檻 0.4／0.25 是在 model.safetensors＋PIL 前處理上定的：
    不換 ONNX、不換 torchvision 縮放（venv 有 torchvision 時 transformers 會自動挑到 torchvision 版，所以不經它的處理器）。
  - 後處理照 transformers 的 post_process_object_detection（focal loss）：sigmoid → 300 query×3 類攤平取前 300；
    同一個 query 可能以兩個類別各出一次、框相同，所以字框要不分類別 NMS。
  - 切塊：2×2、相鄰塊重疊頁寬／頁高的 12%，4 塊一批；碰到塊的內側切線 3 px 內的框丟（隔壁塊有完整的；頁緣不算）。
  - 框座標四捨五入到小數兩位、夾在圖內；分數四捨五入到小數四位後才比門檻（同試驗的原始偵測檔）。
torch／transformers 在建構 Detector 時才匯入（純影像測試的環境沒有 torch）。只讀本機檔（local_files_only、離線環境變數）。
transformers 5 載模型預設會找 kernels 套件：匯入前設 USE_HUB_KERNELS=NO（產品 venv 不保證有 kernels）。
"""
import os
import time

import numpy as np
from PIL import Image

CLASSES = {0: 'bubble', 1: 'text_bubble', 2: 'text_free'}
TEXT_CLASSES = ('text_bubble', 'text_free')
SIZE = 640                         # preprocessor_config.json：size 640×640、resample 2（雙線性）
RESCALE = 0.00392156862745098      # preprocessor_config.json：rescale_factor（1/255）
PAGE_THR = 0.4                     # 整頁字框門檻（知識頁〈決定〉1）
TILE_THR = 0.25                    # 切塊字框門檻（知識頁〈決定〉2）
BUBBLE_THR = 0.4                   # bubble 類別門檻（計畫第 2 節）
NMS_IOU = 0.5                      # 整頁字框不分類別 NMS
GRID = (2, 2)                      # 切塊欄×列
OVERLAP = 0.12                     # 相鄰塊重疊佔頁寬／頁高的比例
EDGE = 3                           # 碰內側切線幾 px 以內的塊框丟
MODEL_FILES = ('config.json', 'preprocessor_config.json', 'model.safetensors')


def preprocess(images):
    """PIL 圖（RGB）串列 → float32 [N,3,640,640]（0–1）。和 RTDetrImageProcessorPil 逐像素相同。"""
    arrs = []
    for im in images:
        r = im.resize((SIZE, SIZE), resample=Image.BILINEAR)
        a = np.asarray(r, dtype=np.uint8).astype(np.float64) * RESCALE
        arrs.append(a.astype(np.float32).transpose(2, 0, 1))
    return np.ascontiguousarray(np.stack(arrs, axis=0))


def tile_rects(w, h, cols=GRID[0], rows=GRID[1], overlap=OVERLAP):
    """[(x0, y0, x1, y1)]，列優先；每塊寬＝(w + (cols-1)×ov)/cols，ov＝overlap×w（高同理）。"""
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


def clamp_box(b, w, h):
    x0, y0, x1, y1 = (float(v) for v in b)
    x0 = min(max(x0, 0.0), w); x1 = min(max(x1, 0.0), w)
    y0 = min(max(y0, 0.0), h); y1 = min(max(y1, 0.0), h)
    if x1 < x0:
        x0, x1 = x1, x0
    if y1 < y0:
        y0, y1 = y1, y0
    return [round(x0, 2), round(y0, 2), round(x1, 2), round(y1, 2)]


def _iou(a, b):
    ix = max(0.0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
    i = ix * iy
    u = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i
    return i / u if u > 0 else 0.0


def nms(dets, thr):
    """不分類別的貪婪 NMS：分數高的先留，和已留的任一框 IoU > thr 的丟掉。"""
    kept = []
    for d in sorted(dets, key=lambda d: -d['score']):
        if all(_iou(d['box'], k['box']) <= thr for k in kept):
            kept.append(d)
    return kept


class Detector:
    def __init__(self, model_dir, device):
        os.environ.setdefault('USE_HUB_KERNELS', 'NO')
        os.environ.setdefault('HF_HUB_OFFLINE', '1')
        os.environ.setdefault('TRANSFORMERS_OFFLINE', '1')
        for f in MODEL_FILES:
            if not os.path.isfile(os.path.join(model_dir, f)):
                raise FileNotFoundError('detector-file-missing')
        import torch
        from transformers import RTDetrV2ForObjectDetection
        if device not in ('cuda', 'cpu'):
            raise ValueError('bad-device')
        if device == 'cuda' and not torch.cuda.is_available():
            raise RuntimeError('cuda-unavailable')
        self.torch = torch
        self.device = device
        model = RTDetrV2ForObjectDetection.from_pretrained(model_dir, local_files_only=True)
        id2label = {int(k): v for k, v in model.config.id2label.items()}
        if id2label != CLASSES:
            raise ValueError('detector-labels')
        self.model = model.to(device=device, dtype=torch.float32).eval()   # cuda 也用 fp32（門檻是 fp32 定的）

    def _sync(self):
        if self.device == 'cuda':
            self.torch.cuda.synchronize()

    def _infer(self, images, sizes):
        """images：PIL 串列；sizes：[(h, w)]（換回座標用）。回每張 [(box xyxy, score, label)]（分數高到低，前 300）。"""
        torch = self.torch
        x = torch.from_numpy(preprocess(images)).to(self.device)
        with torch.inference_mode():
            out = self.model(pixel_values=x)
            logits = out.logits.float()
            cx, cy, bw, bh = out.pred_boxes.float().unbind(-1)
            boxes = torch.stack([cx - 0.5 * bw, cy - 0.5 * bh, cx + 0.5 * bw, cy + 0.5 * bh], dim=-1)
            hw = torch.tensor(sizes, dtype=torch.float32, device=boxes.device)
            scale = torch.stack([hw[:, 1], hw[:, 0], hw[:, 1], hw[:, 0]], dim=1)
            boxes = boxes * scale[:, None, :]
            nq, nc = logits.shape[1], logits.shape[2]
            scores, index = torch.topk(torch.sigmoid(logits).flatten(1), nq, dim=-1)
            labels = index % nc
            index = index // nc
            boxes = boxes.gather(dim=1, index=index.unsqueeze(-1).repeat(1, 1, 4))
        res = []
        for b, s, l in zip(boxes.cpu().tolist(), scores.cpu().tolist(), labels.cpu().tolist()):
            res.append(list(zip(b, s, l)))
        return res

    def detect(self, rgb):
        rgb = np.ascontiguousarray(rgb, dtype=np.uint8)
        H, W = rgb.shape[:2]
        img = Image.fromarray(rgb, 'RGB')
        self._sync()
        t0 = time.perf_counter()
        page, bubbles = [], []
        for box, score, label in self._infer([img], [(H, W)])[0]:
            cls = CLASSES.get(int(label))
            sc = round(float(score), 4)
            if cls in TEXT_CLASSES and sc >= PAGE_THR:
                page.append({'box': clamp_box(box, W, H), 'cls': cls, 'score': sc})
            elif cls == 'bubble' and sc >= BUBBLE_THR:
                bubbles.append({'box': clamp_box(box, W, H), 'score': sc})
        page = nms(page, NMS_IOU)
        self._sync()
        t1 = time.perf_counter()
        rects = tile_rects(W, H)
        crops = [img.crop(r) for r in rects]
        res = self._infer(crops, [(r[3] - r[1], r[2] - r[0]) for r in rects])
        tiles = []
        for (x0, y0, x1, y1), dets in zip(rects, res):
            for box, score, label in dets:
                cls = CLASSES.get(int(label))
                sc = round(float(score), 4)
                if cls not in TEXT_CLASSES or sc < TILE_THR:
                    continue
                bx0, by0, bx1, by1 = box[0] + x0, box[1] + y0, box[2] + x0, box[3] + y0
                # 碰到內側切線就丟（頁緣不算）
                if (x0 > 0 and bx0 <= x0 + EDGE) or (x1 < W and bx1 >= x1 - EDGE) \
                        or (y0 > 0 and by0 <= y0 + EDGE) or (y1 < H and by1 >= y1 - EDGE):
                    continue
                tiles.append({'box': clamp_box([bx0, by0, bx1, by1], W, H), 'cls': cls, 'score': sc})
        tiles.sort(key=lambda d: -d['score'])
        self._sync()
        t2 = time.perf_counter()
        return {'page': page, 'tiles': tiles, 'bubbles': bubbles,
                'ms': {'page': int(round((t1 - t0) * 1000)), 'tiles': int(round((t2 - t1) * 1000))}}
