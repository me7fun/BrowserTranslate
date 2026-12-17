#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""run_inpaint.py：用一個擦字方法跑全部 target 頁，寫輸出圖、計時、合成洞分數。

方法（--method）：
  telea        現行做法 cv2.inpaint(…, 3, cv2.INPAINT_TELEA)，crop 原解析度（不縮、不補邊），CPU。
  lama         big-lama TorchScript（big-lama.pt，Apache-2.0）。輸入 image 0–1 RGB N×3×H×W、mask N×1×H×W（1＝要補），
               輸出 0–1 RGB（模型裡已做 mask·pred + (1−mask)·image）。crop 照 crops.py 縮放、reflect 補到 8 的倍數；fp32。
  lama-onnx512 Carve/LaMa-ONNX 的 lama_fp32.onnx（固定 1×3×512×512 輸入 0–1、輸出 0–255）。crop reflect 補成正方形
               → 縮到 512（縮小 INTER_AREA、放大 INTER_CUBIC）→ 補完放大回去（INTER_CUBIC）。onnxruntime CPU。
  mit          manga-image-translator 的預設 inpainter lama_large（lama_large_512px.ckpt；程式 GPL-3.0，只在執行時從
               repo 外的 clone 匯入 manga_translator/inpainting/inpainting_lama_mpe.py，其他套件用替身擋掉）。
               前後處理全照它的 LamaLargeInpainter._infer：遮罩 ≥127＝洞；長邊 > inpainting_size 才
               resize_keep_aspect（INTER_LINEAR_EXACT）；用 cv2.resize（INTER_LINEAR）把邊長「拉伸」成 8 的倍數（不是補邊）；
               輸入 0–1、先把洞內清成 0；cuda 用 torch.autocast(bf16)（它的預設 inpainting_precision=bf16），CPU 是 fp32；
               輸出 ×255 轉 uint8（截斷不四捨五入）、INTER_LINEAR 縮回、以二值遮罩和原圖混合。
               crop 模式 inpainting_size＝1280（和共用 crop 規則一致）；整頁模式＝2048（它 config 的預設）。
               它 pipeline 在擦字之後另有 clean_balloon_residue（只處理對話框白底上 LaMa 的小殘渣，要 OCR 行資料），這裡沒跑。
  mit-pad      漫畫版・補邊不拉伸：同一份權重與模型定義，前處理改成和 LaMa 一樣（crops.prepare：長邊 > 1280 才縮、
               reflect 補到 8 的倍數、不重取樣，推論後裁回）。推論照它原程式的行為自己寫（輸入 0–1、洞內清 0、
               cuda bf16 autocast、輸出 ×255 截斷），不呼叫它的 _infer。複核發現它原程式把 crop「拉伸」成 8 的倍數再縮回，
               兩次重取樣把網點補糊，所以兩種前處理並列。

所有方法共用 crops.py 的分群、crop、灰階後處理（遮罩外是灰階就把補出來的轉灰階）、貼回
（只貼遮罩內、羽化 2px、遮罩外一個像素不變——每頁都斷言）。

用法：
  python run_inpaint.py --set <樣本根> --det ogkalu --method lama --device cuda --save --synthetic --whole cw3-tone,cw-hbr4-p01,sjp-B-monologue
  python run_inpaint.py --set <樣本根> --det ogkalu --method lama --device cpu --whole cw3-tone,cw-hbr4-p01,sjp-B-monologue
選項：
  --masks box,boxpad,tight,ink,ink2,ctd  要跑的遮罩（預設全部）
  --time-mask ink2           計時用的遮罩（預設 ink2；第一輪是 ink）
  --save                     寫輸出圖 out/p34-inpaint/<來源>/pages/<method>/<mask>/<id>.png（不加只計時）
  --repeat 3                 計時每頁重複次數（取中位數）
  --synthetic                跑合成洞（synthetic.json；ink、box 兩種形狀），寫分數與局部圖
  --whole id,…               這幾頁另做「整頁送進去」（ink 遮罩），計時並（--save 時）存圖
  --threads N                CPU 執行緒（torch.set_num_threads 與 onnxruntime intra_op；預設 torch 的預設值）
輸出：out/p34-inpaint/<來源>/runs/<method>-<device>.json（量法、版本、sha256、每頁與每個 crop 的耗時、顯存）
結束碼：0 正常；1 有頁失敗；2 參數或環境錯誤。
"""
import argparse
import ast
import importlib.util
import os
import platform
import statistics
import sys
import time
import types

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as C  # noqa: E402
import crops as K  # noqa: E402
import masks as Mk  # noqa: E402
import metrics as Q  # noqa: E402


# ---------------------------------------------------------------------------
# 方法
# ---------------------------------------------------------------------------
class Telea:
    name = 'telea'

    def __init__(self, device, models_dir, threads):
        t = time.perf_counter()
        import cv2
        self.cv2 = cv2
        self.import_ms = (time.perf_counter() - t) * 1000
        self.load_ms = 0.0
        self.model_file = None
        self.device = 'cpu'
        self.precision = 'uint8（OpenCV）'
        if threads:
            cv2.setNumThreads(threads)

    def sync(self):
        pass

    def infer_crop(self, img, hole):
        return self.cv2.inpaint(np.ascontiguousarray(img), hole.astype(np.uint8), 3, self.cv2.INPAINT_TELEA)

    def infer_whole(self, img, hole):
        return self.infer_crop(img, hole)


class TorchBase:
    def _torch(self, device, threads):
        t = time.perf_counter()
        import torch
        self.import_ms = (time.perf_counter() - t) * 1000
        self.torch = torch
        self.device = device
        self.cuda = device == 'cuda'
        if self.cuda and not torch.cuda.is_available():
            raise SystemExit('torch 看不到 CUDA')
        if threads:
            torch.set_num_threads(threads)
        if self.cuda:
            torch.cuda.reset_peak_memory_stats()

    def sync(self):
        if self.cuda:
            self.torch.cuda.synchronize()


class LamaJit(TorchBase):
    name = 'lama'

    def __init__(self, device, models_dir, threads):
        self._torch(device, threads)
        torch = self.torch
        self.model_file = os.path.join(models_dir, 'lama', 'big-lama.pt')
        if not os.path.isfile(self.model_file):
            raise SystemExit('找不到 %s（下載方式見 README）' % self.model_file)
        t = time.perf_counter()
        self.model = torch.jit.load(self.model_file, map_location=device).eval()
        self.sync()
        self.load_ms = (time.perf_counter() - t) * 1000
        self.precision = 'fp32'

    def _run(self, x, m):
        torch = self.torch
        xt = torch.from_numpy(x).to(self.device).permute(2, 0, 1)[None].float().div_(255.0)
        mt = torch.from_numpy(m.astype(np.float32)).to(self.device)[None, None]
        # TorchScript 的 profiling executor 會對每種輸入尺寸重新最佳化；crop 尺寸每次不同，關掉以免計時忽快忽慢
        with torch.inference_mode(), torch.jit.optimized_execution(False):
            y = self.model(xt, mt)
        y = (y[0].permute(1, 2, 0).clamp(0, 1) * 255.0).round().to(torch.uint8).cpu().numpy()
        return y

    def infer_crop(self, img, hole):
        x, m, meta = K.prepare(img, hole)
        return K.restore(self._run(x, m), meta)

    def infer_whole(self, img, hole):
        x, m, meta = K.prepare(img, hole, max_side=None)
        return K.restore(self._run(x, m), meta)


class LamaOnnx:
    name = 'lama-onnx512'

    def __init__(self, device, models_dir, threads):
        if device != 'cpu':
            raise SystemExit('lama-onnx512 只量 CPU（共用 venv 的 onnxruntime 沒有 CUDA）')
        t = time.perf_counter()
        import onnxruntime as ort
        self.import_ms = (time.perf_counter() - t) * 1000
        self.device = 'cpu'
        self.model_file = os.path.join(models_dir, 'lama-onnx', 'lama_fp32.onnx')
        if not os.path.isfile(self.model_file):
            raise SystemExit('找不到 %s（下載方式見 README）' % self.model_file)
        t = time.perf_counter()
        so = ort.SessionOptions()
        if threads:
            so.intra_op_num_threads = threads
        self.sess = ort.InferenceSession(self.model_file, sess_options=so, providers=['CPUExecutionProvider'])
        self.load_ms = (time.perf_counter() - t) * 1000
        ins = [(i.name, list(i.shape)) for i in self.sess.get_inputs()]
        outs = [(o.name, list(o.shape)) for o in self.sess.get_outputs()]
        if [n for n, _ in ins] != ['image', 'mask'] or [n for n, _ in outs] != ['output']:
            raise SystemExit('ONNX 輸入輸出不是預期的格式：%s → %s' % (ins, outs))
        self.io = {'inputs': ins, 'outputs': outs}
        self.intra_threads = so.intra_op_num_threads
        self.precision = 'fp32'

    def sync(self):
        pass

    def _run(self, x, m):
        xi = (x.astype(np.float32) / 255.0).transpose(2, 0, 1)[None]
        mi = m.astype(np.float32)[None, None]
        y = self.sess.run(['output'], {'image': np.ascontiguousarray(xi), 'mask': np.ascontiguousarray(mi)})[0]
        return np.ascontiguousarray(y[0].transpose(1, 2, 0).clip(0, 255).round().astype(np.uint8))

    def infer_crop(self, img, hole):
        x, m, meta = K.square_prepare(img, hole, 512)
        return K.square_restore(self._run(x, m), meta)

    def infer_whole(self, img, hole):
        return self.infer_crop(img, hole)


MIT_SHIMS = []


def load_mit_module(repo):
    """只載入 clone 的 manga_translator/inpainting/inpainting_lama_mpe.py；它相對匯入的三個名稱用替身：
      ..config.InpainterConfig（只用到 inpainting_precision）、.common.OfflineInpainter（空的基底類別）、
      ..utils.resize_keep_aspect（執行時從 clone 的 utils/generic.py 用 ast 取出這一個函式來 exec，不複製進 repo）。"""
    import cv2
    pkg = os.path.join(repo, 'manga_translator')
    lama_py = os.path.join(pkg, 'inpainting', 'inpainting_lama_mpe.py')
    gen_py = os.path.join(pkg, 'utils', 'generic.py')
    for p in (lama_py, gen_py):
        if not os.path.isfile(p):
            raise SystemExit('clone 裡找不到 %s' % p)

    def mod(name, is_pkg=False):
        m = types.ModuleType(name)
        m.__file__ = '<run_inpaint 替身>'
        if is_pkg:
            m.__path__ = []          # 空路徑：擋住真的子模組被匯入（它們會拉一堆相依）
        sys.modules[name] = m
        return m

    mod('manga_translator', True)
    mod('manga_translator.inpainting', True)
    cfg = mod('manga_translator.config')

    class InpainterConfig:
        inpainting_precision = 'bf16'   # 它 InpainterConfig 的預設（InpaintPrecision.bf16，str() 是 'bf16'）
    cfg.InpainterConfig = InpainterConfig
    com = mod('manga_translator.inpainting.common')

    class OfflineInpainter:
        pass
    com.OfflineInpainter = OfflineInpainter
    ut = mod('manga_translator.utils')
    src = open(gen_py, encoding='utf-8').read()
    tree = ast.parse(src)
    fn = [n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == 'resize_keep_aspect']
    if len(fn) != 1:
        raise SystemExit('clone 的 utils/generic.py 找不到 resize_keep_aspect')
    ns = {'cv2': cv2, 'np': np}
    exec(compile(ast.Module(body=fn, type_ignores=[]), gen_py, 'exec'), ns)
    ut.resize_keep_aspect = ns['resize_keep_aspect']
    MIT_SHIMS.extend([
        '替身套件 manga_translator、manga_translator.inpainting（__path__ 空，擋住其他子模組）',
        '替身 manga_translator.config.InpainterConfig（inpainting_precision="bf16"，同它的預設）',
        '替身 manga_translator.inpainting.common.OfflineInpainter（空基底；不呼叫 __init__，不走它的下載與 model_dir）',
        'manga_translator.utils.resize_keep_aspect：執行時從 clone 的 utils/generic.py 以 ast 取出 exec',
        'torch.load 在載入權重時強制 weights_only=True',
    ])
    spec = importlib.util.spec_from_file_location('manga_translator.inpainting.inpainting_lama_mpe', lama_py)
    m = importlib.util.module_from_spec(spec)
    m.__package__ = 'manga_translator.inpainting'
    sys.modules[spec.name] = m
    spec.loader.exec_module(m)
    return m, InpainterConfig


class _NullLog:
    def info(self, *a, **k):
        pass

    def warning(self, *a, **k):
        pass


def _run_coro(c):
    """_infer 是 async 但裡面沒有 await：直接推一步拿回傳值（不起事件迴圈）。"""
    try:
        c.send(None)
    except StopIteration as e:
        return e.value
    raise RuntimeError('_infer 不是一步就結束的 coroutine')


class MitLama(TorchBase):
    name = 'mit'

    def __init__(self, device, models_dir, threads, repo=None):
        self._torch(device, threads)
        torch = self.torch
        repo = repo or os.path.join(models_dir, 'mit', 'repo')
        t = time.perf_counter()
        self.mod, self.Config = load_mit_module(repo)
        self.import_ms += (time.perf_counter() - t) * 1000
        self.repo = repo
        self.model_file = os.path.join(models_dir, 'mit', 'ckpt', 'lama_large_512px.ckpt')
        if not os.path.isfile(self.model_file):
            raise SystemExit('找不到 %s（下載方式見 README）' % self.model_file)
        orig = torch.load

        def safe_load(f, *a, **k):
            k['weights_only'] = True
            return orig(f, *a, **k)
        t = time.perf_counter()
        torch.load = safe_load
        try:
            inp = object.__new__(self.mod.LamaLargeInpainter)
            inp.logger = _NullLog()
            inp.model = self.mod.load_lama_mpe(self.model_file, device='cpu', use_mpe=False, large_arch=True)
            inp.model.eval()
            inp.device = device
            if device == 'cuda':
                inp.model.to(device)
        finally:
            torch.load = orig
        self.sync()
        self.load_ms = (time.perf_counter() - t) * 1000
        self.inp = inp
        self.cfg = self.Config()
        self.precision = 'bf16 autocast（它的預設）' if device == 'cuda' else 'fp32（它在 CPU 不用 autocast）'

    def _infer(self, img, hole, size):
        mk = hole.astype(np.uint8) * 255
        y = _run_coro(self.inp._infer(np.ascontiguousarray(img), mk, self.cfg, size))
        return np.ascontiguousarray(np.asarray(y).astype(np.uint8))

    def infer_crop(self, img, hole):
        return self._infer(img, hole, K.MAX_SIDE)

    def infer_whole(self, img, hole):
        return self._infer(img, hole, 2048)


class MitPad(MitLama):
    """漫畫版・補邊不拉伸：同一份 lama_large_512px.ckpt 與 clone 的模型定義（load_mit_module 匯入），
    但前處理和 LaMa 一樣（crops.prepare：長邊 > 1280 才 INTER_AREA 縮小、往右下 reflect 補到 8 的倍數，不重取樣；
    推論後裁回）。推論本身照它原程式的行為自己寫（不呼叫它的 _infer）：輸入 0–1 RGB（LamaFourier 用 /255）、
    遮罩 1＝洞、洞內先清 0、cuda 用 torch.autocast(bf16)（它的預設 inpainting_precision）、CPU fp32；
    模型輸出 ×255 轉 uint8（截斷，同它原程式）。"""
    name = 'mit-pad'

    def __init__(self, device, models_dir, threads, repo=None):
        super().__init__(device, models_dir, threads, repo)
        self.precision = ('bf16 autocast（它的預設）；補邊不拉伸' if device == 'cuda'
                          else 'fp32（它在 CPU 不用 autocast）；補邊不拉伸')

    def _run(self, x, m):
        torch = self.torch
        img = torch.from_numpy(np.ascontiguousarray(x)).permute(2, 0, 1)[None].float() / 255.0
        mk = torch.from_numpy(m.astype(np.float32))[None, None]
        if self.cuda:
            img = img.to(self.device)
            mk = mk.to(self.device)
        with torch.no_grad():
            img = img * (1 - mk)
            if self.cuda:
                with torch.autocast(device_type='cuda', dtype=torch.bfloat16):
                    y = self.inp.model(img, mk)
            else:
                y = self.inp.model(img, mk)
        y = y.to(torch.float32).cpu()[0].permute(1, 2, 0).numpy()
        return np.ascontiguousarray((y * 255.0).astype(np.uint8))

    def infer_crop(self, img, hole):
        x, m, meta = K.prepare(img, hole)
        return K.restore(self._run(x, m), meta)

    def infer_whole(self, img, hole):
        x, m, meta = K.prepare(img, hole, max_side=2048)
        return K.restore(self._run(x, m), meta)


METHOD_CLS = {'telea': Telea, 'lama': LamaJit, 'lama-onnx512': LamaOnnx, 'mit': MitLama, 'mit-pad': MitPad}


# ---------------------------------------------------------------------------
# 一頁
# ---------------------------------------------------------------------------
def inpaint_page(method, img, mask, crop_log=None):
    """共用 crop 規則跑一頁；回傳輸出圖。crop_log：list，會 append 每個 crop 的 {crop, px, ms, gray}。
    每個 crop 補完先做灰階後處理（crops.gray_fix：遮罩外是灰階就把補出來的轉灰階），再只貼回這一群的遮罩內。"""
    out = img.copy()
    for c in K.plan_crops(mask, img.shape):
        x0, y0, x1, y1 = c['crop']
        method.sync()
        t = time.perf_counter()
        ci, ch = img[y0:y1, x0:x1], mask[y0:y1, x0:x1]
        res = method.infer_crop(ci, ch)
        method.sync()
        ms = (time.perf_counter() - t) * 1000
        if res.shape != (y1 - y0, x1 - x0, 3):
            raise RuntimeError('%s 輸出尺寸 %s 和 crop %s 不同' % (method.name, res.shape, c['crop']))
        res, g = K.gray_fix(ci, ch, res)
        K.paste(out, c['crop'], res, c['group'])
        if crop_log is not None:
            crop_log.append({'crop': c['crop'], 'px': (x1 - x0) * (y1 - y0), 'ms': C.r2(ms), 'gray': g})
    K.assert_outside_unchanged(img, out, mask)
    return out


def time_mask_page(img, page_targets, kind, det_boxes=None):
    """計時用：只做 ink 或 ink2 遮罩（和 masks.py 同一條路；ink2 不擦進別塊找字框）。"""
    H, W = img.shape[:2]
    u = np.zeros((H, W), bool)
    for t in page_targets:
        if kind == 'ink':
            m, _, _ = Mk.ink_mask(img, t['box'], float(t['font']))
        else:
            others = [b for i, b in (det_boxes or []) if i != t['id']]
            forbid = Mk.other_boxes_mask(img.shape, others, t['box']) if others else None
            m, _, _ = Mk.ink2_mask(img, t['box'], float(t['font']), forbid)
        u |= m
    return u


def main():
    ap = argparse.ArgumentParser(description='跑一個擦字方法：輸出圖、計時、合成洞')
    ap.add_argument('--set', required=True)
    ap.add_argument('--det', required=True, choices=sorted(C.DET_RUNS), help='找字來源')
    ap.add_argument('--method', required=True, choices=list(METHOD_CLS))
    ap.add_argument('--device', required=True, choices=['cuda', 'cpu'])
    ap.add_argument('--masks', default=','.join(C.MASK_KINDS))
    ap.add_argument('--save', action='store_true')
    ap.add_argument('--repeat', type=int, default=3)
    ap.add_argument('--synthetic', action='store_true')
    ap.add_argument('--whole', default='')
    ap.add_argument('--threads', type=int, default=0)
    ap.add_argument('--models-dir', default=None)
    ap.add_argument('--mit-repo', default=None)
    ap.add_argument('--only-pages', default=None)
    ap.add_argument('--time-mask', default='ink2', choices=['ink', 'ink2'],
                    help='計時用哪種遮罩（預設 ink2；第一輪是 ink）')
    a = ap.parse_args()
    root = os.path.abspath(a.set)
    out = C.out_dir(root, a.det)
    models_dir = a.models_dir or C.default_models_dir(root)
    kinds = [k for k in a.masks.split(',') if k]
    if any(k not in C.MASK_KINDS for k in kinds) or a.repeat < 1:
        print('--masks 只能是 %s；--repeat ≥ 1' % ','.join(C.MASK_KINDS), file=sys.stderr)
        return 2
    if a.method == 'telea' and a.device != 'cpu':
        print('telea 只有 CPU', file=sys.stderr)
        return 2
    tp = os.path.join(out, 'targets.json')
    if not os.path.isfile(os.path.join(out, 'masks.json')):
        print('先跑 targets.py、masks.py', file=sys.stderr)
        return 2
    tj = C.read_json(tp)
    pages = C.load_pages(root)
    by_page = {}
    for t in tj['targets']:
        by_page.setdefault(t['page'], []).append(t)
    pids = sorted(by_page)
    if a.only_pages:
        pids = [p for p in pids if p in set(a.only_pages.split(','))]
    whole = [p for p in a.whole.split(',') if p]
    for p in whole:
        if p not in by_page:
            print('--whole 的 %s 不是有 target 的頁' % p, file=sys.stderr)
            return 2

    smi_before = C.nvidia_smi() if a.device == 'cuda' else None
    kw = {'repo': a.mit_repo} if a.method in ('mit', 'mit-pad') else {}
    method = METHOD_CLS[a.method](a.device, models_dir, a.threads, **kw)
    smi_loaded = C.nvidia_smi() if a.device == 'cuda' else None
    tag = '%s-%s' % (a.method, a.device)
    print('%s：載入 %.0f ms（匯入 %.0f ms）' % (tag, method.load_ms, method.import_ms))

    imgs = {p: C.read_rgb(C.page_path(root, pages[p])) for p in pids}
    import targets as T
    det_boxes = {p: [(b['id'], b['box']) for b in (T.load_det_blocks(root, a.det, p) or [])] for p in pids}
    tk = a.time_mask
    # 暖機：第一頁跑一次（不計）
    method.sync()
    t = time.perf_counter()
    inpaint_page(method, imgs[pids[0]], time_mask_page(imgs[pids[0]], by_page[pids[0]], tk, det_boxes[pids[0]]))
    method.sync()
    first_ms = (time.perf_counter() - t) * 1000
    print('暖機（%s）：%.0f ms' % (pids[0], first_ms))

    per_page, errors = {}, []
    for pid in pids:
        img = imgs[pid]
        try:
            # 計時：遮罩（ink2 或 ink）製作＋分群＋推論＋貼回，重複 N 次取中位數
            times, last_log, last_out = [], None, None
            for _ in range(a.repeat):
                log = []
                method.sync()
                t0 = time.perf_counter()
                mk = time_mask_page(img, by_page[pid], tk, det_boxes[pid])
                t1 = time.perf_counter()
                o = inpaint_page(method, img, mk, log)
                method.sync()
                t2 = time.perf_counter()
                times.append(((t2 - t0) * 1000, (t1 - t0) * 1000))
                last_log, last_out = log, o
            rec = {'ms': C.r2(statistics.median(x[0] for x in times)),
                   'msMask': C.r2(statistics.median(x[1] for x in times)),
                   'msAll': [C.r2(x[0]) for x in times], 'crops': last_log,
                   'cropPx': sum(c['px'] for c in last_log), 'grayCrops': sum(1 for c in last_log if c.get('gray'))}
            # 存圖：各遮罩（計時那種用和計時同一份遮罩；應和 masks/<種類>/<id>.png 相同，順便核對）
            if a.save:
                for k in kinds:
                    saved = C.read_mask_png(os.path.join(out, 'masks', k, pid + '.png'))
                    if k == tk:
                        if not np.array_equal(saved, mk):
                            raise RuntimeError('計時用的 %s 遮罩和 masks/%s/%s.png 不同' % (tk, tk, pid))
                        o = last_out
                    else:
                        o = inpaint_page(method, img, saved)
                    C.save_png(os.path.join(out, 'pages', a.method, k, pid + '.png'), o)
            per_page[pid] = rec
            print('%-20s %8.1f ms（遮罩 %.1f）  crop %d 個 %d px' % (pid, rec['ms'], rec['msMask'], len(last_log), rec['cropPx']))
        except Exception as e:
            errors.append({'page': pid, 'error': '%s: %s' % (type(e).__name__, e)})
            print('%-20s 失敗：%s: %s' % (pid, type(e).__name__, e), file=sys.stderr)
            if 'out of memory' in str(e).lower() and getattr(method, 'cuda', False):
                method.torch.cuda.empty_cache()

    # 整頁送進去（ink 遮罩）
    whole_rec = {}
    for pid in whole:
        img = imgs[pid]
        mk = C.read_mask_png(os.path.join(out, 'masks', 'ink', pid + '.png'))
        try:
            times = []
            o = None
            for _ in range(a.repeat):
                method.sync()
                t0 = time.perf_counter()
                res = method.infer_whole(img, mk)
                res, _ = K.gray_fix(img, mk, res)
                o = img.copy()
                K.paste(o, [0, 0, img.shape[1], img.shape[0]], res, mk)
                method.sync()
                times.append((time.perf_counter() - t0) * 1000)
            K.assert_outside_unchanged(img, o, mk)
            whole_rec[pid] = {'ms': C.r2(statistics.median(times)), 'msAll': [C.r2(x) for x in times],
                              'px': int(img.shape[0] * img.shape[1])}
            if a.save:
                C.save_png(os.path.join(out, 'pages', a.method, 'whole-ink', pid + '.png'), o)
            print('整頁 %-16s %8.1f ms' % (pid, whole_rec[pid]['ms']))
        except Exception as e:
            whole_rec[pid] = {'error': '%s: %s' % (type(e).__name__, e)}
            print('整頁 %-16s 失敗：%s: %s' % (pid, type(e).__name__, e), file=sys.stderr)
            if getattr(method, 'cuda', False):
                method.torch.cuda.empty_cache()

    # 合成洞
    synth_rec = []
    if a.synthetic:
        sj = C.read_json(os.path.join(out, 'synthetic.json'))
        tmap = {t['key']: t for t in tj['targets']}
        cache = {}
        for h in sj['holes']:
            pid = h['page']
            if pid not in imgs:
                continue
            img = imgs[pid]
            if h['key'] not in cache:
                ms, _, _, _ = Mk.target_masks(img, tmap[h['key']], None)
                cache[h['key']] = ms
            for shape in ('ink', 'box'):
                hole = Mk.shift_mask(cache[h['key']][shape], h['dx'], h['dy'])
                try:
                    o = inpaint_page(method, img, hole)
                except Exception as e:
                    synth_rec.append({'key': h['key'], 'n': h['n'], 'shape': shape, 'error': '%s: %s' % (type(e).__name__, e)})
                    continue
                sc = Q.hole_scores(img, o, hole)
                sc.update({'key': h['key'], 'n': h['n'], 'shape': shape})
                synth_rec.append(sc)
                if a.save:
                    fx0, fy0, fx1, fy1 = h['footprint']
                    H, W = img.shape[:2]
                    X0, Y0, X1, Y1 = max(0, fx0 - 16), max(0, fy0 - 16), min(W, fx1 + 16), min(H, fy1 + 16)
                    C.save_png(os.path.join(out, 'synth', a.method, '%s-%d-%s-%s.png' % (pid, h['id'], h['n'], shape)),
                               o[Y0:Y1, X0:X1])
        print('合成洞 %d 筆' % len(synth_rec))

    import importlib.metadata as md

    def ver(p):
        try:
            return md.version(p)
        except Exception:
            return None
    info = {
        'det': a.det, 'method': a.method, 'device': a.device, 'precision': method.precision,
        'modelFile': method.model_file,
        'modelSha256': C.sha256_file(method.model_file) if method.model_file else None,
        'modelBytes': os.path.getsize(method.model_file) if method.model_file else None,
        'importMs': C.r2(method.import_ms), 'loadMs': C.r2(method.load_ms), 'firstMs': C.r2(first_ms),
        'firstPage': pids[0], 'repeat': a.repeat,
        'threads': {'cpuCount': os.cpu_count(),
                    'torch': (method.torch.get_num_threads() if hasattr(method, 'torch') else None),
                    'onnxIntraOp': getattr(method, 'intra_threads', None),
                    'cv2': (__import__('cv2').getNumThreads())},
        'versions': {'python': platform.python_version(), 'torch': ver('torch'), 'onnxruntime': ver('onnxruntime'),
                     'opencv': ver('opencv-python-headless'), 'numpy': ver('numpy'), 'pillow': ver('pillow')},
        'timeMask': tk, 'masks': kinds, 'targetKeys': sorted(t['key'] for p in pids for t in by_page[p]),
        'grayFix': '每個 crop 遮罩外各通道最大差 p90 ≤ %d 且 p99 ≤ %d 時把補出來的轉灰階' % (K.GRAY_P90, K.GRAY_P99),
        'msNote': ('同一行程、模型已載入、已用第一頁暖機一次之後；每頁 ms＝' + tk + ' 遮罩製作（該頁全部 target）＋分群＋每個 crop 的'
                   '前處理／推論／後處理＋貼回（不含讀圖、存圖）；每頁重複 %d 次取中位數；msMask 是其中遮罩製作的中位數；'
                   'crops[].ms 是最後一次各 crop 的前處理＋推論＋後處理（不含貼回）%s。loadMs 不含匯入套件（importMs 另記）。'
                   % (a.repeat, '；cuda 計時前後 torch.cuda.synchronize()' if a.device == 'cuda' else '')),
        'wholeNote': '整頁送進去：整頁（ink 遮罩聯集）一次推論＋灰階後處理＋貼回，重複 %d 次取中位數；lama 不縮（補到 8 的倍數）、'
                     'mit 用它的 inpainting_size=2048、mit-pad 長邊 > 2048 才縮並補到 8 的倍數、lama-onnx512 補成正方形縮到 512、'
                     'telea 原尺寸' % a.repeat,
        'pages': per_page, 'whole': whole_rec, 'errors': errors,
        'msMedian': C.r2(statistics.median(v['ms'] for v in per_page.values())) if per_page else None,
        'msSum': C.r2(sum(v['ms'] for v in per_page.values())) if per_page else None,
    }
    if a.method in ('mit', 'mit-pad'):
        info['mitRepo'] = method.repo
        info['mitCommit'] = Q.git_commit(method.repo)
        info['shims'] = MIT_SHIMS
    if a.method == 'lama-onnx512':
        info['onnxIO'] = method.io
    if a.device == 'cuda':
        torch = method.torch
        info['gpu'] = torch.cuda.get_device_name(0)
        info['cudaMaxMemoryAllocatedMiB'] = C.r2(torch.cuda.max_memory_allocated() / 2 ** 20)
        info['cudaMaxMemoryReservedMiB'] = C.r2(torch.cuda.max_memory_reserved() / 2 ** 20)
        info['nvidiaSmi'] = {'before': smi_before, 'afterLoad': smi_loaded, 'after': C.nvidia_smi()}
    if a.synthetic:
        C.write_json(os.path.join(out, 'runs', 'synth-%s.json' % a.method), {'method': a.method, 'device': a.device,
                                                                            'holes': synth_rec})
    C.write_json(os.path.join(out, 'runs', tag + '.json'), info)
    print('寫好 %s：%d 頁，ms 中位數 %s；失敗 %d' % (tag, len(per_page), info['msMedian'], len(errors)))
    return 1 if errors else 0


if __name__ == '__main__':
    sys.exit(main())
