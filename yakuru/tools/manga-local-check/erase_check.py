# -*- coding: utf-8 -*-
"""erase_check.py：漫畫本機擦字（render/mangalocal/erase.py）的開發用檢查。不進產品路徑、伺服器不載入、打包不收。

子指令（樣本、模型、結果都在 repo 外；用 manga-local-venv 的 python，要 torch）：
  pixel  使用者指定的驗收：同一批 crop、同樣補邊（往右下 reflect 補到 8 的倍數、不拉伸）、fp32，
         產品 Inpainter 的載入方式（big-lama.pt＋漫畫版權重 key 加前綴 model.generator.）對它原程式
         （manga-image-translator 的 clone，只在執行時從 repo 外匯入、當黑盒）逐像素比對，8 位元輸出要完全相同。
         兩邊的浮點輸出都用 erase.to_u8（夾 0–1、×255、四捨五入）轉 8 位元。另把整頁流程（crop→補邊→模型→裁回→
         灰階→貼回）用兩邊的輸出各跑一次比整頁。印每個 crop 的最大差與是否全等，寫 out\\p35-erase\\pixel.json。
  net    repo 內建的網路（render/mangalocal/lama_net.py）對 big-lama.pt（TorchScript）換權重的舊載法，逐像素比對：同 pixel 的
         crop、補邊與整頁流程，兩邊都走 Inpainter.forward_u8。同一個裝置先跑完舊的、放掉顯存再跑新的（兩個網路不同時佔
         顯示卡）。cuda 記憶體不夠直接失敗（不退 CPU）。舊載法的程式留在這裡（_OldNet），不跟著產品改。
         比 8 位元、浮點最大差、餵進去的輸入、整頁結果，另核對 crop 清單和 --crops-ref 那份 pixel.json 是同一批。
         寫 out\\p35b-erase\\net-<裝置>.json。
  page   指定頁：用 runs\\p32-free-best 的框當 block（每框一塊；text_bubble→bubble、text_free→free），probe＋erase，
         寫「原圖｜遮罩｜結果」並排圖（整頁）與不是單色的塊的放大並排圖到 out\\p35-erase\\pages\\。
  count  56 頁全部框跑 probe（不用模型）：solid／ink2 各幾塊；另算和 P3-4 框內字填色試驗（boxed_check.py，
         ogkalu-t04 的 text_bubble 框對上要翻的參考塊：385 塊裡 373 填色）可比的子集。寫 out\\p35-erase\\count.json。
  speed  有框外字的頁（預設 10 頁），cuda 與 cpu 各量：載入時間、暖機後每頁 erase 秒數（重複 3 次取中位數；probe 另記）、
         cuda 顯存峰值。寫 out\\p35-erase\\speed-<裝置>.json。加 --net old|new 改量舊載法／內建網路，
         寫 out\\p35b-erase\\speed-<裝置>-<old|new>.json。

GPL：manga-image-translator 的程式一行都不進 repo。這裡只在執行時用 importlib 載入 clone 的
  manga_translator/inpainting/inpainting_lama_mpe.py（它相對匯入的三個名稱用自己寫的替身：空的 OfflineInpainter、
  空的 InpainterConfig、呼叫就報錯的 resize_keep_aspect——比對只用它的 load_lama_mpe 與模型，不呼叫它的 _infer），
  載入權重時 torch.load 強制 weights_only=True。

font（字級 f，ink2 用）：產品由 boxes.py 估；這裡沒有 boxes.py 的結果，照 P3-4 試驗（targets.py）用對上的參考塊估：
  sqrt(參考塊面積 ÷ 字數)×0.9，夾在 [8, 參考塊短邊]；沒對上參考塊就用框的短邊（夾在 [8, 64]）。

用法（PY＝manga-local-venv\\Scripts\\python.exe）：
  %PY% erase_check.py pixel [--device cuda|cpu|both] [--pages id,…]
  %PY% erase_check.py net [--device cuda|cpu|both] [--pages id,…] [--crops-ref <pixel.json>]
  %PY% erase_check.py page --pages cw-heian-p09,cw-kingyo-p26,… [--device cuda]
  %PY% erase_check.py count
  %PY% erase_check.py speed [--device cuda|cpu|both] [--pages id,…] [--repeat 3] [--net old|new]
共同選項：--root <樣本根>（預設 C:\\Work\\SideProject\\yakuru-image-samples\\manga-local）、--models <模型資料夾>
  （預設 樣本根旁的 manga-local-models）、--repo <clone>（預設 <模型>\\p34-inpaint\\mit\\repo）。
結束碼：0 正常（pixel、net：全部全等）；1 pixel、net 有不相等的（net 另含 crop 清單對不上）；2 參數或環境錯誤；
  3 net 在 cuda 記憶體不夠。
"""
import argparse
import hashlib
import json
import math
import os
import statistics
import sys
import time
import types

import numpy as np
import cv2

HERE = os.path.dirname(os.path.abspath(__file__))
RENDER = os.path.normpath(os.path.join(HERE, '..', '..', 'render'))
sys.path.insert(0, RENDER)
from mangalocal import erase as E  # noqa: E402

DEFAULT_ROOT = r'C:\Work\SideProject\yakuru-image-samples\manga-local'
RUN = 'p32-free-best'
OUT = 'p35-erase'
OUT_NET = 'p35b-erase'      # net 與 speed --net 的結果
CROPS_REF = os.path.join('out', 'p35-erase-fix1', 'pixel.json')     # net 核對 crop 清單用
# 驗收頁（brief 指定看圖的 6 頁）與速度頁的預設
PAGE_SET = ['cw-heian-p09', 'cw-kingyo-p26', 'hr-kutsujoku', 'cw-harebare-p00', 'cw-kaito-p08', 'cw-kingyo-p07']
# 看過圖的底（pixel 表用；沒列的頁用自動粗分）
PAGE_NOTE = {'cw-heian-p09': '粗網點', 'cw-kingyo-p26': '細網點', 'hr-kutsujoku': '頭髮', 'cw-harebare-p00': '彩色',
             'cw-kaito-p08': '黑底', 'cw-kingyo-p07': '一般對話框'}


# ---------------------------------------------------------------------------
# 樣本
# ---------------------------------------------------------------------------
def read_json(p):
    with open(p, encoding='utf-8-sig') as f:
        return json.load(f)


def write_json(p, obj):
    os.makedirs(os.path.dirname(p), exist_ok=True)
    tmp = p + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(obj, f, ensure_ascii=False, indent=1)
        f.write('\n')
    os.replace(tmp, p)


def load_pages(root):
    return {p['id']: p for p in read_json(os.path.join(root, 'pages.json'))['pages']}


def read_rgb(path):
    from PIL import Image
    img = Image.open(path)
    img.load()
    if img.mode in ('RGBA', 'LA', 'PA') or 'transparency' in img.info:
        im = img.convert('RGBA')
        bg = Image.new('RGBA', im.size, (255, 255, 255, 255))
        bg.alpha_composite(im)
        img = bg
    return np.ascontiguousarray(np.asarray(img.convert('RGB'), dtype=np.uint8))


def save_img(path, arr, quality=90):
    from PIL import Image
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ('.tmp.jpg' if path.endswith('.jpg') else '.tmp.png')
    if path.endswith('.jpg'):
        Image.fromarray(arr).save(tmp, quality=quality)
    else:
        Image.fromarray(arr).save(tmp, compress_level=3)
    os.replace(tmp, path)


def area(b):
    return max(0, b[2] - b[0]) * max(0, b[3] - b[1])


def inter(a, b):
    return area([max(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), min(a[3], b[3])])


def match_ref(box, refs):
    """交集最大的參考塊，交集 ≥ 兩者較小面積 20% 才算（同 P3-4 試驗）。"""
    best, bi = None, 0
    for r in refs:
        i = inter(box, r['box'])
        if i > bi:
            best, bi = r, i
    if best is None or bi < 0.2 * min(area(box), area(best['box'])):
        return None
    return best


def font_of(box, ref):
    if ref is not None:
        n = len([c for c in (ref.get('text') or '') if not c.isspace()])
        rb = ref['box']
        if n:
            f = math.sqrt(area(rb) / n) * 0.9
            return float(min(max(8.0, f), max(8, min(rb[2] - rb[0], rb[3] - rb[1]))))
    return float(min(64, max(8, min(box[2] - box[0], box[3] - box[1]))))


def page_blocks(root, pid, W, H):
    """runs\\p32-free-best 的框 → blocks（每框一塊）。另回參考塊對照（ref、translate）。"""
    run = read_json(os.path.join(root, 'runs', RUN, pid + '.json'))
    rp = os.path.join(root, 'ref', pid + '.json')
    refs = read_json(rp).get('blocks') or [] if os.path.isfile(rp) else []
    out = []
    for b in run['blocks']:
        box = E._clamp_box(b['box'], W, H)
        if box is None:
            continue
        r = match_ref(box, refs)
        out.append({'id': b['id'], 'box': box, 'parts': [box], 'kind': 'bubble' if b['kind'] == 'text_bubble' else 'free',
                    'font': font_of(box, r), 'dir': (r or {}).get('dir') or 'v',
                    '_ref': r, '_kind': b['kind']})
    return out


def probe_page(img, blocks):
    ps = []
    for b in blocks:
        others = [o['box'] for o in blocks if o is not b]
        ps.append(E.probe(img, b, others))
    return ps


# ---------------------------------------------------------------------------
# 底的粗分（只當表上的標籤；門檻同 P3-4 targets.py 的 bg_class）
# ---------------------------------------------------------------------------
def bg_class(img, hole):
    ring = E._dil(hole, 24) & ~E._dil(hole, 4)
    if ring.sum() < 50:
        ring = ~hole
    gray = cv2.cvtColor(img, cv2.COLOR_RGB2GRAY)
    px = img[ring].astype(np.float32)
    g = gray[ring]
    nonink = px[g >= E.INK_T]
    if len(nonink) >= 20 and float(np.std(nonink, axis=0).max()) < E.SOLID_SPREAD and (g < 60).mean() < 0.5:
        solidish = True
    else:
        solidish = False
    hsv = cv2.cvtColor(img, cv2.COLOR_RGB2HSV)
    edges = cv2.Canny(gray, 50, 150) > 0
    blur = cv2.GaussianBlur(gray.astype(np.float32), (0, 0), 2.0)
    hf = float(np.abs(gray.astype(np.float32) - blur)[ring].mean())
    sat_b = cv2.GaussianBlur(hsv[..., 1].astype(np.float32), (0, 0), 2.0)
    white = float(((blur >= 225) & (sat_b < 40))[ring].mean())
    sat = float(hsv[..., 1][ring].mean())
    dark = float((g < 60).mean())
    edge = float(edges[ring].mean())
    if sat >= 45:
        c = 'color'
    elif dark >= 0.5:
        c = 'dark'
    elif white >= 0.6:
        c = 'white'
    elif hf >= 9 and edge < 0.35:
        c = 'tone'
    elif edge >= 0.12:
        c = 'lines'
    elif solidish:
        c = 'solid'
    else:
        c = 'gradient'
    return c, {'hf': round(hf, 2), 'edge': round(edge, 4), 'sat': round(sat, 1), 'dark': round(dark, 3), 'white': round(white, 3)}


BG_LABEL = {'color': '彩色', 'dark': '黑底／暗底', 'white': '白底夾線', 'tone': '網點', 'lines': '線條密', 'gradient': '漸層／淡',
            'solid': '近單色'}


# ---------------------------------------------------------------------------
# 原程式（黑盒）：執行時從 repo 外的 clone 匯入
# ---------------------------------------------------------------------------
def load_reference(repo, ckpt, device):
    """回傳 callable(xt, mt) → 浮點輸出（N×3×H×W，0–1）。照它原程式：洞內先清 0（img·(1−mask)）再進模型；fp32、不用 autocast。"""
    import importlib.util
    import torch
    lama_py = os.path.join(repo, 'manga_translator', 'inpainting', 'inpainting_lama_mpe.py')
    if not os.path.isfile(lama_py):
        raise SystemExit('clone 裡找不到 %s' % lama_py)

    def mod(name, pkg=False):
        m = types.ModuleType(name)
        m.__file__ = '<erase_check 替身>'
        if pkg:
            m.__path__ = []
        sys.modules[name] = m
        return m
    mod('manga_translator', True)
    mod('manga_translator.inpainting', True)
    cfg = mod('manga_translator.config')
    cfg.InpainterConfig = type('InpainterConfig', (), {})
    com = mod('manga_translator.inpainting.common')
    com.OfflineInpainter = type('OfflineInpainter', (), {})
    ut = mod('manga_translator.utils')

    def _no(*a, **k):
        raise RuntimeError('比對不呼叫它的前處理')
    ut.resize_keep_aspect = _no
    spec = importlib.util.spec_from_file_location('manga_translator.inpainting.inpainting_lama_mpe', lama_py)
    m = importlib.util.module_from_spec(spec)
    m.__package__ = 'manga_translator.inpainting'
    sys.modules[spec.name] = m
    spec.loader.exec_module(m)
    orig = torch.load

    def safe_load(f, *a, **k):
        k['weights_only'] = True
        return orig(f, *a, **k)
    torch.load = safe_load
    try:
        model = m.load_lama_mpe(ckpt, device='cpu', use_mpe=False, large_arch=True)
    finally:
        torch.load = orig
    model.eval()
    model.to(device)

    def fwd(xt, mt):
        with torch.inference_mode():
            return model(xt * (1 - mt), mt)
    return fwd


def git_commit(repo):
    try:
        import subprocess
        r = subprocess.run(['git', '-C', repo, 'rev-parse', 'HEAD'], capture_output=True, text=True, timeout=20)
        return r.stdout.strip() or None
    except Exception:
        return None


def model_paths(a):
    models = a.models or os.path.join(os.path.dirname(os.path.abspath(a.root)), 'manga-local-models')
    pt = os.path.join(models, 'p34-inpaint', 'lama', 'big-lama.pt')
    ck = os.path.join(models, 'p34-inpaint', 'mit', 'ckpt', 'lama_large_512px.ckpt')
    repo = a.repo or os.path.join(models, 'p34-inpaint', 'mit', 'repo')
    for p in (pt, ck):
        if not os.path.isfile(p):
            raise SystemExit('找不到模型檔 %s' % p)
    return pt, ck, repo


def free_pages(root, pages):
    """有框外字（p32-free-best 有 text_free 框）的頁。"""
    out = []
    for pid in pages:
        p = os.path.join(root, 'runs', RUN, pid + '.json')
        if os.path.isfile(p) and any(b['kind'] == 'text_free' for b in read_json(p)['blocks']):
            out.append(pid)
    return out


def devices_of(a):
    return ['cuda', 'cpu'] if a.device == 'both' else [a.device]


# ---------------------------------------------------------------------------
# pixel：逐像素比對
# ---------------------------------------------------------------------------
class _Dual(E.Inpainter):
    """產品 Inpainter（照產品的載入方式與 forward_u8），每個 crop 另用原程式算一次、記差；回傳產品的輸出。"""

    def __init__(self, pt, ck, device, ref_fwd, rows, ctx):
        super().__init__(pt, ck, device)
        self.ref_fwd = ref_fwd
        self.rows = rows
        self.ctx = ctx
        self.ref_outs = []

    def _infer(self, x, m):
        import torch
        if self.device == 'cuda':
            torch.cuda.synchronize()
        t0 = time.perf_counter()
        ya = self.forward_u8(x, m)                         # 產品的路徑（同 run 用的那個）
        if self.device == 'cuda':
            torch.cuda.synchronize()
        t1 = time.perf_counter()
        xt = torch.from_numpy(np.ascontiguousarray(x)).to(self.device).permute(2, 0, 1)[None].float().div_(255.0)
        mt = torch.from_numpy(np.ascontiguousarray(m).astype(np.float32)).to(self.device)[None, None]
        yb = E.to_u8(self.ref_fwd(xt, mt)[0].permute(1, 2, 0), torch)
        if self.device == 'cuda':
            torch.cuda.synchronize()
        t2 = time.perf_counter()
        d = np.abs(ya.astype(np.int16) - yb.astype(np.int16)).max(axis=2)
        self.ref_outs.append(yb)
        self.rows.append(dict(self.ctx, **{
            'device': self.device, 'inShape': [int(x.shape[1]), int(x.shape[0])], 'holePx': int(m.sum()),
            'maxDiff': int(d.max()), 'diffPx': int((d > 0).sum()), 'diffInHole': int((d[m] > 0).sum()),
            'equal': bool(np.array_equal(ya, yb)), 'msProduct': round((t1 - t0) * 1000, 1), 'msRef': round((t2 - t1) * 1000, 1)}))
        return ya


class _Replay(E.Inpainter):
    """把原程式的輸出照順序餵回同一個整頁流程（比整頁結果）。"""

    def __init__(self, outs):
        super().__init__('-', '-', 'cpu')
        self.outs = list(outs)

    def load(self):
        return self

    def _infer(self, x, m):
        y = self.outs.pop(0)
        assert y.shape[:2] == x.shape[:2]
        return y


def cmd_pixel(a):
    import torch
    root = a.root
    pt, ck, repo = model_paths(a)
    pages = load_pages(root)
    pids = a.pages.split(',') if a.pages else free_pages(root, sorted(pages))
    res = {'rule': ('同一批 crop、同樣補邊（往右下 reflect 補到 8 的倍數、不拉伸、長邊 > 1280 才縮）、fp32；產品＝erase.Inpainter.forward_u8'
                    '（torch.jit.load(big-lama.pt)＋漫畫版 gen_state_dict 的 key 加 model.generator.、strict=True、inference_mode、'
                    'jit.optimized_execution(False)）；原程式＝clone 的 load_lama_mpe(use_mpe=False, large_arch=True)，輸入 img·(1−mask)；'
                    '兩邊浮點輸出都用 erase.to_u8（夾 0–1、×255、四捨五入）。整頁＝同一個整頁流程分別用兩邊的 crop 輸出。'),
           'blocks': '每頁 runs/%s 的全部框當 block（每框一塊），probe 判成不是單色的塊的遮罩聯集＝要給模型補的' % RUN,
           'repo': repo, 'repoCommit': git_commit(repo), 'torch': torch.__version__, 'devices': {}, 'rows': [], 'pages': []}
    all_ok = True
    for dev in devices_of(a):
        if dev == 'cuda' and not torch.cuda.is_available():
            raise SystemExit('torch 看不到 CUDA')
        ref = load_reference(repo, ck, dev)
        rows = []
        prod = None
        n_eq = 0
        for pid in pids:
            img = read_rgb(os.path.join(root, *pages[pid]['file'].split('/')))
            H, W = img.shape[:2]
            blocks = page_blocks(root, pid, W, H)
            ps = probe_page(img, blocks)
            filled = img.copy()
            for p in ps:
                if p['solid']:
                    x0, y0, x1, y1 = p['win']
                    filled[y0:y1, x0:x1][p['mask']] = np.array(p['bg'], np.uint8)
            M = E.page_mask(img.shape, [p for p in ps if not p['solid']])
            if not M.any():
                continue
            crops = E.plan_crops(M)
            labels = []
            for c in crops:
                x0, y0, x1, y1 = c['crop']
                cls, feat = bg_class(filled[y0:y1, x0:x1], M[y0:y1, x0:x1])
                labels.append({'page': pid, 'crop': c['crop'], 'size': [x1 - x0, y1 - y0], 'bg': cls,
                               'note': PAGE_NOTE.get(pid), 'feat': feat})
            # 每個 crop 的 ctx 照 plan_crops 的順序（inpaint_crops 也照這個順序呼叫 _infer）
            seq = iter(labels)
            dual =_Dual(pt, ck, dev, ref, rows, {})
            if prod is not None:
                dual._nets = prod._nets          # 同一份已載入的網路（載入方式就是產品的 build）
                dual._torch = prod._torch
            prod = dual
            orig_infer = dual._infer

            def infer(x, m, orig_infer=orig_infer, dual=dual):
                dual.ctx = next(seq)
                return orig_infer(x, m)
            dual._infer = infer
            out_a = dual.run(filled, M)
            out_b = _Replay(dual.ref_outs).run(filled, M)
            same = bool(np.array_equal(out_a, out_b))
            d = int(np.abs(out_a.astype(np.int16) - out_b.astype(np.int16)).max())
            res['pages'].append({'page': pid, 'device': dev, 'crops': len(crops), 'pageEqual': same, 'pageMaxDiff': d,
                                 'blocks': len(blocks), 'inpaintBlocks': sum(1 for p in ps if not p['solid'])})
            for r in rows[-len(crops):]:
                print('%-5s %-18s crop %-22s %-10s 輸入 %4dx%-4d 最大差 %d %s' % (
                    dev, pid, r['crop'], BG_LABEL.get(r['bg'], r['bg']) + ('/' + r['note'] if r['note'] else ''),
                    r['inShape'][0], r['inShape'][1], r['maxDiff'], '全等' if r['equal'] else '不同 %d px' % r['diffPx']), flush=True)
            print('%-5s %-18s 整頁 %s（最大差 %d）' % (dev, pid, '全等' if same else '不同', d), flush=True)
        n_eq = sum(1 for r in rows if r['equal'])
        pe = [p for p in res['pages'] if p['device'] == dev]
        res['devices'][dev] = {'crops': len(rows), 'equal': n_eq, 'maxDiff': max([r['maxDiff'] for r in rows] or [0]),
                               'pages': len(pe), 'pagesEqual': sum(1 for p in pe if p['pageEqual']),
                               'byBg': {k: {'n': sum(1 for r in rows if r['bg'] == k),
                                            'equal': sum(1 for r in rows if r['bg'] == k and r['equal'])}
                                        for k in sorted({r['bg'] for r in rows})}}
        if dev == 'cuda':
            res['devices'][dev]['gpu'] = torch.cuda.get_device_name(0)
        res['rows'] += rows
        all_ok &= (n_eq == len(rows)) and all(p['pageEqual'] for p in pe)
        print('== %s：%d 個 crop，全等 %d；最大差 %d；整頁 %d/%d 全等' % (
            dev, len(rows), n_eq, res['devices'][dev]['maxDiff'], res['devices'][dev]['pagesEqual'], len(pe)), flush=True)
        del ref, prod
        if dev == 'cuda':
            torch.cuda.empty_cache()
    res['allEqual'] = bool(all_ok)
    write_json(os.path.join(root, 'out', OUT, 'pixel.json'), res)
    return 0 if all_ok else 1


# ---------------------------------------------------------------------------
# net：內建網路對舊載法（TorchScript 檔換權重）
# ---------------------------------------------------------------------------
class _OldNet(E.Inpainter):
    """舊載法：big-lama.pt（TorchScript）當網路，漫畫版權重的 key 加前綴載進去。寫在這裡，產品改掉後照樣能比。"""

    def build(self, device):
        import torch
        self._torch = torch
        net = torch.jit.load(self.lama_pt, map_location=device)
        sd = torch.load(self.lama_ckpt, map_location='cpu', weights_only=True)['gen_state_dict']
        net.load_state_dict({'model.generator.' + k: v for k, v in sd.items()}, strict=True)
        net.eval()

        def fwd(xt, mt):
            with torch.jit.optimized_execution(False):
                return net(xt, mt)
        return fwd


class _NewNet(E.Inpainter):
    """內建網路（lama_net.py）直接載漫畫版權重；不讀 big-lama.pt。"""

    def build(self, device):
        import torch
        from mangalocal import lama_net
        self._torch = torch
        ck = torch.load(self.lama_ckpt, map_location='cpu', weights_only=True)
        return lama_net.build_net(ck['gen_state_dict'], device)


NETS = {'old': _OldNet, 'new': _NewNet}


def recording(cls):
    """記下每個 crop 的輸入、浮點輸出、8 位元輸出；直接呼叫 forward_u8，記憶體不夠時例外往外丟（不退 CPU）。"""
    class Rec(cls):
        def __init__(self, *a):
            super().__init__(*a)
            self.recs = []

        def build(self, device):
            net = super().build(device)

            def fwd(xt, mt):
                y = net(xt, mt)
                self.recs.append({'device': y.device.type, 'dtype': str(y.dtype), 'float': y[0].permute(1, 2, 0).cpu().numpy()})
                return y
            return fwd

        def _infer(self, x, m):
            y = self.forward_u8(x, m)
            self.recs[-1].update(u8=y, x=x.copy(), m=m.copy())
            return y
    return Rec


def net_pages(root, pages, pids):
    """要給模型補的頁：(頁, 填好單色塊的圖, 遮罩)；同 pixel。"""
    out = []
    for pid in pids:
        img = read_rgb(os.path.join(root, *pages[pid]['file'].split('/')))
        H, W = img.shape[:2]
        ps = probe_page(img, page_blocks(root, pid, W, H))
        img = img.copy()
        for p in ps:
            if p['solid']:
                x0, y0, x1, y1 = p['win']
                img[y0:y1, x0:x1][p['mask']] = np.array(p['bg'], np.uint8)
        M = E.page_mask(img.shape, [p for p in ps if not p['solid']])
        if M.any():
            out.append((pid, img, M))
    return out


def sha256_file(p):
    h = hashlib.sha256()
    with open(p, 'rb') as f:
        for b in iter(lambda: f.read(1 << 20), b''):
            h.update(b)
    return h.hexdigest()


def cmd_net(a):
    import torch
    root = a.root
    pt, ck, _ = model_paths(a)
    pages = load_pages(root)
    data = net_pages(root, pages, a.pages.split(',') if a.pages else free_pages(root, sorted(pages)))
    crops = [(pid, c['crop']) for pid, _, M in data for c in E.plan_crops(M)]
    ref_path = a.crops_ref or os.path.join(root, CROPS_REF)
    ref = read_json(ref_path)
    files = {'old': {'path': pt, 'sha256': sha256_file(pt)}, 'weights': {'path': ck, 'sha256': sha256_file(ck)}}
    ok_all = True
    for dev in devices_of(a):
        if dev == 'cuda' and not torch.cuda.is_available():
            raise SystemExit('torch 看不到 CUDA')
        sides, mem = {}, {}
        for name in ('old', 'new'):
            if dev == 'cuda':
                torch.cuda.empty_cache()
                torch.cuda.reset_peak_memory_stats()
                mem[name] = {'allocatedBefore': torch.cuda.memory_allocated(), 'gpuFreeBefore': torch.cuda.mem_get_info()[0]}
            inp = recording(NETS[name])(pt, ck, dev)
            try:
                outs = [inp.run(img, M) for _, img, M in data]
            except Exception as e:
                if not E._is_oom(e, torch):
                    raise
                print('%s 記憶體不夠（%s，跑到第 %d 個 crop）：不退 CPU，直接結束' % (dev, name, len(inp.recs)), file=sys.stderr)
                return 3
            sides[name] = {'recs': inp.recs, 'outs': outs, 'cpuRetries': inp.cpu_retries, 'loadMs': inp.load_ms}
            if dev == 'cuda':
                mem[name]['maxReserved'] = torch.cuda.max_memory_reserved()
            inp._nets.clear()       # fwd 抓著 inp（循環參照），只 del 不會馬上放掉顯存
            print('%-5s %s：%d 個 crop 跑完' % (dev, name, len(sides[name]['recs'])), flush=True)
        so, sn = sides['old'], sides['new']
        rows = []
        for (pid, crop), o, n in zip(crops, so['recs'], sn['recs']):
            d = np.abs(o['u8'].astype(np.int16) - n['u8'].astype(np.int16)).max(axis=2)
            rows.append({'page': pid, 'crop': crop, 'inShape': [int(o['x'].shape[1]), int(o['x'].shape[0])],
                         'holePx': int(o['m'].sum()), 'devices': [o['device'], n['device']], 'dtypes': [o['dtype'], n['dtype']],
                         'inputEqual': bool(np.array_equal(o['x'], n['x']) and np.array_equal(o['m'], n['m'])),
                         'equal': bool(np.array_equal(o['u8'], n['u8'])), 'maxDiff': int(d.max()), 'diffPx': int((d > 0).sum()),
                         'floatEqual': bool(np.array_equal(o['float'], n['float'])),
                         'floatMaxDiff': float(np.abs(o['float'].astype(np.float64) - n['float']).max())})
        prow = [{'page': pid, 'equal': bool(np.array_equal(p, q)),
                 'maxDiff': int(np.abs(p.astype(np.int16) - q.astype(np.int16)).max())}
                for (pid, _, _), p, q in zip(data, so['outs'], sn['outs'])]
        used = sorted({d for r in rows for d in r['devices']})
        key = [(r['page'], r['crop'], r['inShape'], r['holePx']) for r in rows]
        same_crops = key == [(r['page'], r['crop'], r['inShape'], r['holePx']) for r in ref['rows']
                             if r['device'] == ref['rows'][0]['device'] and r['page'] in {p for p, _, _ in data}]
        n = len(crops)
        s = {'device': dev, 'devicesUsed': used, 'cpu_retries': so['cpuRetries'] + sn['cpuRetries'],
             'crops': n, 'equal': sum(r['equal'] for r in rows), 'maxDiff': max(r['maxDiff'] for r in rows),
             'floatEqual': sum(r['floatEqual'] for r in rows), 'floatMaxDiff': max(r['floatMaxDiff'] for r in rows),
             'inputEqual': sum(r['inputEqual'] for r in rows), 'pages': len(prow), 'pagesEqual': sum(p['equal'] for p in prow),
             'cropsRef': ref_path, 'cropsSameAsRef': same_crops, 'loadMs': {'old': so['loadMs'], 'new': sn['loadMs']}}
        ok = (len(so['recs']) == len(sn['recs']) == len(rows) == n and s['equal'] == s['inputEqual'] == n
              and s['pagesEqual'] == len(prow) and used == [dev] and s['cpu_retries'] == 0 and same_crops)
        s['allEqual'] = bool(ok)
        ok_all &= ok
        write_json(os.path.join(root, 'out', OUT_NET, 'net-%s.json' % dev), {
            'rule': '舊＝torch.jit.load(big-lama.pt) 換漫畫版權重；新＝lama_net.build_net(gen_state_dict)。兩邊都走 '
                    'Inpainter.forward_u8（fp32、四捨五入成 8 位元），各跑一次完整的整頁流程',
            'summary': s, 'files': files, 'torch': torch.__version__,
            'gpu': torch.cuda.get_device_name(0) if dev == 'cuda' else None, 'mem': mem or None,
            'flags': {'cudnnBenchmark': torch.backends.cudnn.benchmark, 'cudnnDeterministic': torch.backends.cudnn.deterministic,
                      'cudaTf32': torch.backends.cuda.matmul.allow_tf32, 'cudnnTf32': torch.backends.cudnn.allow_tf32},
            'rows': rows, 'pages': prow})
        for r in rows:
            if not (r['equal'] and r['inputEqual']):
                print('不同 %s %s 最大差 %d、%d px、輸入%s' % (r['page'], r['crop'], r['maxDiff'], r['diffPx'],
                                                    '相同' if r['inputEqual'] else '不同'), flush=True)
        print('== ' + json.dumps(s, ensure_ascii=False), flush=True)
    return 0 if ok_all else 1


# ---------------------------------------------------------------------------
# page：並排圖
# ---------------------------------------------------------------------------
def overlay(img, solid_m, ink_m, boxes=None):
    o = img.astype(np.float32).copy()
    for m, col in ((solid_m, (0, 170, 255)), (ink_m, (255, 0, 200))):
        if m is not None and m.any():
            o[m] = o[m] * 0.45 + np.array(col, np.float32) * 0.55
    o = o.clip(0, 255).astype(np.uint8)
    for b, col in (boxes or []):
        cv2.rectangle(o, (b[0], b[1]), (b[2] - 1, b[3] - 1), col, 1)
    return o


def label_bar(w, text_s, h=26):
    from PIL import Image, ImageDraw, ImageFont
    bar = Image.new('RGB', (w, h), (255, 255, 255))
    try:
        font = ImageFont.truetype(r'C:\Windows\Fonts\msjh.ttc', 16)
    except Exception:
        font = None
    ImageDraw.Draw(bar).text((4, 3), text_s, fill=(0, 0, 0), font=font)
    return np.asarray(bar)


def side_by_side(panels, labels, max_h=None, scale=None):
    h, w = panels[0].shape[:2]
    k = scale if scale else (min(1.0, max_h / float(h)) if max_h else 1.0)
    out = []
    for p, lab in zip(panels, labels):
        q = cv2.resize(p, (max(1, int(round(w * k))), max(1, int(round(h * k)))),
                       interpolation=cv2.INTER_AREA if k < 1 else cv2.INTER_NEAREST) if k != 1 else p
        out.append(np.vstack([label_bar(q.shape[1], lab), q]))
    gap = np.full((out[0].shape[0], 6, 3), 160, np.uint8)
    row = []
    for i, p in enumerate(out):
        if i:
            row.append(gap)
        row.append(p)
    return np.hstack(row)


def cmd_page(a):
    root = a.root
    pt, ck, _ = model_paths(a)
    pages = load_pages(root)
    pids = a.pages.split(',') if a.pages else PAGE_SET
    inp = E.Inpainter(pt, ck, a.device)
    od = os.path.join(root, 'out', OUT, 'pages')
    summ = []
    for pid in pids:
        img = read_rgb(os.path.join(root, *pages[pid]['file'].split('/')))
        H, W = img.shape[:2]
        blocks = page_blocks(root, pid, W, H)
        t0 = time.perf_counter()
        ps = probe_page(img, blocks)
        t1 = time.perf_counter()
        out, st = E.erase(img, ps, inp)
        t2 = time.perf_counter()
        sm = E.page_mask(img.shape, ps, True)
        im = E.page_mask(img.shape, ps, False)
        boxes = [(b['box'], (0, 160, 0) if b['kind'] == 'bubble' else (255, 120, 0)) for b in blocks]
        ov = overlay(img, sm, im, boxes)
        side = side_by_side([img, ov, out], ['原圖 %s' % pid, '遮罩（藍＝填色、洋紅＝擦字模型；綠框 bubble、橘框 free）', '結果'],
                            max_h=1100)
        save_img(os.path.join(od, pid + '.jpg'), side)
        save_img(os.path.join(od, pid + '_out.png'), out)
        # 不是單色的塊放大並排（原圖｜遮罩｜結果），長邊縮到 ≤ 900
        zoom = []
        for b, p in zip(blocks, ps):
            if p['solid'] or not p['mask'].any():
                continue
            x0, y0, x1, y1 = p['win']
            pad = 40
            X0, Y0, X1, Y1 = max(0, x0 - pad), max(0, y0 - pad), min(W, x1 + pad), min(H, y1 + pad)
            k = min(3.0, 900.0 / max(1, 3 * (X1 - X0)), 700.0 / max(1, Y1 - Y0))
            z = side_by_side([img[Y0:Y1, X0:X1], ov[Y0:Y1, X0:X1], out[Y0:Y1, X0:X1]],
                             ['#%d %s 原圖' % (b['id'], b['kind']), '遮罩', '結果'], scale=k)
            fn = '%s_b%d.png' % (pid, b['id'])
            save_img(os.path.join(od, fn), z)
            zoom.append(fn)
        rec = {'page': pid, 'blocks': len(blocks), 'solid': sum(1 for p in ps if p['solid']),
               'ink2': sum(1 for p in ps if not p['solid']), 'stats': st, 'msProbe': round((t1 - t0) * 1000),
               'msErase': round((t2 - t1) * 1000), 'crops': len(inp.last_log), 'zoom': zoom}
        summ.append(rec)
        print('%-18s 塊 %d：填色 %d、ink2 %d；probe %d ms、erase %d ms（%s）' % (
            pid, rec['blocks'], rec['solid'], rec['ink2'], rec['msProbe'], rec['msErase'], json.dumps(st)), flush=True)
    write_json(os.path.join(root, 'out', OUT, 'pages.json'), {'device': a.device, 'pages': summ})
    return 0


# ---------------------------------------------------------------------------
# count：56 頁全部框的 solid／ink2
# ---------------------------------------------------------------------------
def cmd_count(a):
    root = a.root
    pages = load_pages(root)
    rows = []
    for pid in sorted(pages):
        rp = os.path.join(root, 'runs', RUN, pid + '.json')
        if not os.path.isfile(rp):
            continue
        img = read_rgb(os.path.join(root, *pages[pid]['file'].split('/')))
        H, W = img.shape[:2]
        blocks = page_blocks(root, pid, W, H)
        t0 = time.perf_counter()
        ps = probe_page(img, blocks)
        ms = (time.perf_counter() - t0) * 1000
        for b, p in zip(blocks, ps):
            r = b['_ref']
            rows.append({'page': pid, 'id': b['id'], 'kind': b['kind'], 'solid': p['solid'], 'light': p['light'],
                         'maskPx': int(p['mask'].sum()), 'ref': r['id'] if r else None,
                         'translate': bool(r and r.get('translate')),
                         'refNote': ((r or {}).get('note') or '').split(' ')[0][:8] if r else None})
        print('%-18s 塊 %2d：填色 %2d、ink2 %2d（%.0f ms）' % (
            pid, len(ps), sum(1 for p in ps if p['solid']), sum(1 for p in ps if not p['solid']), ms), flush=True)

    def cnt(rs):
        return {'n': len(rs), 'solid': sum(1 for r in rs if r['solid']), 'ink2': sum(1 for r in rs if not r['solid'])}
    summ = {'all': cnt(rows), 'bubble': cnt([r for r in rows if r['kind'] == 'bubble']),
            'free': cnt([r for r in rows if r['kind'] == 'free']),
            'bubbleTranslate': cnt([r for r in rows if r['kind'] == 'bubble' and r['translate']]),
            'freeTranslate': cnt([r for r in rows if r['kind'] == 'free' and r['translate']]),
            'translate': cnt([r for r in rows if r['translate']])}
    trial = os.path.join(root, 'out', 'p34-boxed', 'ogkalu', 'summary.json')
    if os.path.isfile(trial):
        s = read_json(trial)
        g = s['groups']['all']
        summ['trialBoxed'] = {'n': g['n'], 'fill': g['fill'], 'inpaint': g['inpaint'], 'noglyph': g['noglyph'],
                              'freeN': s['free']['n'], 'freeSolid': s['free']['solid'], 'run': s.get('run')}
    write_json(os.path.join(root, 'out', OUT, 'count.json'), {'run': RUN, 'summary': summ, 'rows': rows})
    print(json.dumps(summ, ensure_ascii=False, indent=1))
    return 0


# ---------------------------------------------------------------------------
# speed
# ---------------------------------------------------------------------------
def cmd_speed(a):
    import torch
    root = a.root
    pt, ck, _ = model_paths(a)
    pages = load_pages(root)
    pids = a.pages.split(',') if a.pages else free_pages(root, sorted(pages))[:10]
    data = []
    for pid in pids:
        img = read_rgb(os.path.join(root, *pages[pid]['file'].split('/')))
        H, W = img.shape[:2]
        data.append((pid, img, page_blocks(root, pid, W, H)))
    for dev in devices_of(a):
        if dev == 'cuda':
            torch.cuda.empty_cache()
            torch.cuda.reset_peak_memory_stats()
        inp = NETS.get(a.net, E.Inpainter)(pt, ck, dev)
        t = time.perf_counter()
        inp.load()
        if dev == 'cuda':
            torch.cuda.synchronize()
        load_ms = (time.perf_counter() - t) * 1000
        # 暖機：第一頁跑一次（不計；第一次用顯示卡要編譯運算核心）
        pid0, img0, b0 = data[0]
        t = time.perf_counter()
        E.erase(img0, probe_page(img0, b0), inp)
        warm_ms = (time.perf_counter() - t) * 1000
        rows = []
        for pid, img, blocks in data:
            tp, te, crops = [], [], 0
            for _ in range(a.repeat):
                t0 = time.perf_counter()
                ps = probe_page(img, blocks)
                t1 = time.perf_counter()
                out, st = E.erase(img, ps, inp)
                if dev == 'cuda':
                    torch.cuda.synchronize()
                t2 = time.perf_counter()
                tp.append((t1 - t0) * 1000)
                te.append((t2 - t1) * 1000)
                crops = len(inp.last_log)
            rows.append({'page': pid, 'size': [int(img.shape[1]), int(img.shape[0])], 'msProbe': round(statistics.median(tp)),
                         'msErase': round(statistics.median(te)), 'msEraseAll': [round(x) for x in te], 'crops': crops,
                         'cropPx': sum(c['px'] for c in inp.last_log), 'stats': st, 'cpuRetries': inp.cpu_retries})
            print('%-5s %-18s probe %5d ms  erase %6d ms（crop %d 個）' % (dev, pid, rows[-1]['msProbe'], rows[-1]['msErase'], crops),
                  flush=True)
        rec = {'device': dev, 'net': a.net or 'product', 'cpuRetries': inp.cpu_retries, 'loadMs': round(load_ms), 'warmMs': round(warm_ms), 'warmPage': pid0, 'repeat': a.repeat,
               'torchThreads': torch.get_num_threads(), 'cpuCount': os.cpu_count(), 'pages': rows,
               'msEraseMedian': round(statistics.median(r['msErase'] for r in rows)),
               'msProbeMedian': round(statistics.median(r['msProbe'] for r in rows))}
        if dev == 'cuda':
            rec['gpu'] = torch.cuda.get_device_name(0)
            rec['maxAllocatedMiB'] = round(torch.cuda.max_memory_allocated() / 2 ** 20, 1)
            rec['maxReservedMiB'] = round(torch.cuda.max_memory_reserved() / 2 ** 20, 1)
        write_json(os.path.join(root, 'out', OUT_NET, 'speed-%s-%s.json' % (dev, a.net)) if a.net else
                   os.path.join(root, 'out', OUT, 'speed-%s.json' % dev), rec)
        print('== %s：載入 %d ms、暖機 %d ms；每頁 erase 中位數 %d ms、probe %d ms%s' % (
            dev, rec['loadMs'], rec['warmMs'], rec['msEraseMedian'], rec['msProbeMedian'],
            '；顯存峰值 allocated %.0f MiB／reserved %.0f MiB' % (rec['maxAllocatedMiB'], rec['maxReservedMiB']) if dev == 'cuda' else ''),
            flush=True)
        del inp
        if dev == 'cuda':
            torch.cuda.empty_cache()
    return 0


def main():
    ap = argparse.ArgumentParser(description='漫畫本機擦字的開發用檢查')
    ap.add_argument('cmd', choices=['pixel', 'net', 'page', 'count', 'speed'])
    ap.add_argument('--root', default=DEFAULT_ROOT)
    ap.add_argument('--models', default=None)
    ap.add_argument('--repo', default=None)
    ap.add_argument('--device', default='cuda', choices=['cuda', 'cpu', 'both'])
    ap.add_argument('--pages', default=None)
    ap.add_argument('--repeat', type=int, default=3)
    ap.add_argument('--net', default=None, choices=sorted(NETS), help='speed：改量舊載法或內建網路（預設量產品的 Inpainter）')
    ap.add_argument('--crops-ref', default=None, help='net：核對 crop 清單的 pixel.json')
    a = ap.parse_args()
    a.root = os.path.abspath(a.root)
    if a.cmd == 'page' and a.device == 'both':
        print('page 只能選一個裝置', file=sys.stderr)
        return 2
    return {'pixel': cmd_pixel, 'net': cmd_net, 'page': cmd_page, 'count': cmd_count, 'speed': cmd_speed}[a.cmd](a)


if __name__ == '__main__':
    sys.exit(main())
