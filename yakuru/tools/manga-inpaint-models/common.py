# -*- coding: utf-8 -*-
"""manga-inpaint-models 各腳本共用的小工具（讀樣本、讀圖、寫 JSON、雜湊、顯存）。

只給開發比對用，不進產品路徑。所有影像在記憶體裡一律是 RGB、uint8、H×W×3（numpy）；
寫檔用 PIL（不經 cv2 的 BGR），避免通道順序搞錯。
"""
import hashlib
import json
import os
import re
import subprocess

import numpy as np

ID_RE = re.compile(r'^[^\\/:*?"<>|]+$')
OUT_NAME = 'p34-inpaint'          # 結果資料夾：<樣本根>/out/p34-inpaint/<找字來源>/
# 找字來源（--det）→ 來源框的結果檔 runs/<run>/<id>.json
DET_RUNS = {'ogkalu': 'ogkalu-t04', 'ctd': 'ctd'}
OG_TEXT_FREE_RUN = 'ogkalu-t04'   # 定義要擦的參考塊集合 R 用（被首選 text_free 框對上）
CTD_MASK_RAW = 'ctd-cuda'         # ctd 文字遮罩：raw/ctd-cuda/mask/<id>.png；ctd 框的 dir/lines/fontSize 也在 raw/ctd-cuda
OG_RAW = 'ogkalu-cuda'            # 合成洞避開的框：raw/ogkalu-cuda/<id>.json（全部類別）

MASK_KINDS = ('box', 'boxpad', 'tight', 'ink', 'ink2', 'ctd')
# 第一輪就有的遮罩與集合（第二輪沒重跑的做法——LaMa（ONNX 512）——只有這些的結果）
MASK_KINDS_R1 = ('box', 'boxpad', 'tight', 'ink', 'ctd')
SETS_R1 = ('A', 'B')
# 欄序固定：現行做法 → LaMa → LaMa（ONNX 512）→ 漫畫版・照原程式 → 漫畫版・補邊不拉伸
METHODS = ('telea', 'lama', 'lama-onnx512', 'mit', 'mit-pad')
METHOD_LABEL = {
    'telea': '現行 TELEA',
    'lama': 'LaMa',
    'lama-onnx512': 'LaMa-ONNX512',
    'mit': '漫畫版（MIT lama_large，照它原程式拉伸）',
    'mit-pad': '漫畫版（MIT lama_large，補邊不拉伸）',
}
BOXED_OUT = 'p34-boxed'           # 框內字填色試驗的結果（集合 C 從它的 summary.json 取「底不是單色→要 inpaint」的塊）


def default_models_dir(root):
    return os.path.join(os.path.dirname(os.path.abspath(root)), 'manga-local-models', 'p34-inpaint')


def top_dir(root):
    return os.path.join(root, 'out', OUT_NAME)


def out_dir(root, det):
    if det not in DET_RUNS:
        raise ValueError('不認得的找字來源 %r' % (det,))
    return os.path.join(root, 'out', OUT_NAME, det)


def write_json(p, obj, indent=1):
    os.makedirs(os.path.dirname(p), exist_ok=True)
    tmp = p + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(obj, f, ensure_ascii=False, indent=indent)
        f.write('\n')
    os.replace(tmp, p)


def read_json(p):
    with open(p, encoding='utf-8-sig') as f:
        return json.load(f)


def sha256_file(p):
    h = hashlib.sha256()
    with open(p, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def load_pages(root):
    """pages.json → {id: page}；做和 manga-detect-models 相同的基本檢查。"""
    data = read_json(os.path.join(root, 'pages.json'))
    pages = data.get('pages') if isinstance(data, dict) else None
    if not isinstance(pages, list):
        raise ValueError('pages.json 格式不對：沒有 pages 陣列')
    out = {}
    for p in pages:
        pid, file = p.get('id'), p.get('file')
        if not isinstance(pid, str) or not ID_RE.match(pid) or pid.startswith('_'):
            raise ValueError('pages.json：id 不合格：%r' % (pid,))
        if pid in out:
            raise ValueError('pages.json：id 重複：%s' % pid)
        if not isinstance(file, str) or '\\' in file or file.startswith('/') or ':' in file or '..' in file.split('/'):
            raise ValueError('pages.json：%s 的 file 不合格：%r' % (pid, file))
        out[pid] = p
    return out


def page_path(root, page):
    return os.path.join(root, *page['file'].split('/'))


def read_rgb(path):
    """讀圖成 RGB uint8；有透明的鋪白底（和 render/manga_detect.py、run_ogkalu.py 一樣）。"""
    from PIL import Image
    img = Image.open(path)
    img.load()
    if img.mode in ('RGBA', 'LA', 'PA') or 'transparency' in img.info:
        im = img.convert('RGBA')
        bg = Image.new('RGBA', im.size, (255, 255, 255, 255))
        bg.alpha_composite(im)
        img = bg
    return np.ascontiguousarray(np.asarray(img.convert('RGB'), dtype=np.uint8))


def save_png(path, arr, compress=3):
    from PIL import Image
    path = os.path.abspath(path)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + '.tmp.png'
    Image.fromarray(arr).save(tmp, compress_level=compress)
    os.replace(tmp, path)


def save_jpg(path, arr, quality=92):
    from PIL import Image
    path = os.path.abspath(path)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + '.tmp.jpg'
    Image.fromarray(arr).save(tmp, quality=quality)
    os.replace(tmp, path)


def read_mask_png(path):
    """8 位元灰階 PNG → bool。"""
    from PIL import Image
    m = Image.open(path)
    m.load()
    return np.asarray(m.convert('L')) > 127


def save_mask_png(path, mask):
    save_png(path, (mask.astype(np.uint8) * 255))


def nvidia_smi():
    """整張卡已用／總量（MiB）；查不到回 None。"""
    try:
        out = subprocess.run(['nvidia-smi', '--query-gpu=name,memory.used,memory.total',
                              '--format=csv,noheader,nounits'], capture_output=True, text=True, timeout=20)
        if out.returncode == 0:
            rows = []
            for line in out.stdout.strip().splitlines():
                parts = [s.strip() for s in line.split(',')]
                if len(parts) == 3:
                    rows.append({'name': parts[0], 'usedMiB': int(parts[1]), 'totalMiB': int(parts[2])})
            return rows
    except Exception:
        pass
    return None


def r2(x):
    return None if x is None else round(float(x), 2)


def r4(x):
    return None if x is None else round(float(x), 4)


def box_area(b):
    return max(0, b[2] - b[0]) * max(0, b[3] - b[1])


def box_inter(a, b):
    return box_area([max(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), min(a[3], b[3])])


def int_box(b, w, h):
    """小數框 → 整數框（往外取整，夾在圖內）；左上含右下不含。"""
    import math
    x0 = max(0, int(math.floor(b[0])))
    y0 = max(0, int(math.floor(b[1])))
    x1 = min(w, int(math.ceil(b[2])))
    y1 = min(h, int(math.ceil(b[3])))
    return [x0, y0, max(x0, x1), max(y0, y1)]
