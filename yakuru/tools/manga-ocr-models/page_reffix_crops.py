"""參考答案修正前後對照頁（page_reffix.js）的裁圖：照 node 寫的工作檔切圖、放大、畫框、存 JPEG。

開發用（不進產品路徑）。只用標準庫＋Pillow。page_reffix.js 預設會自己呼叫這支；要分兩步跑時：

    %PY% -I -B page_reffix_crops.py --job <out>\\_job.json --out-dir <out>

工作檔（node 產）：
    { "version": 1, "quality": 88,
      "crops": [ { "out": "img/xx.jpg", "src": "<原圖絕對路徑>", "w": 原圖寬, "h": 原圖高,
                   "region": [x0,y0,x1,y1], "sw": 存檔寬, "sh": 存檔高,
                   "boxes": [ { "box": [x0,y0,x1,y1], "style": "thin" | "old" | "new" } ] } ] }
座標都是原圖像素（左上含、右下不含）。style：thin＝細藍線（外圈白）標參考框；old＝紅虛線（修前的框）；new＝綠實線（修後的框）。
out 只能是 img/ 底下的單層檔名（.jpg）。結束碼：0 正常；1 有圖失敗（其他照做）；2 參數或工作檔錯。
"""
import argparse
import json
import math
import re
import sys
from pathlib import Path

from PIL import Image, ImageDraw

OUT_RE = re.compile(r'^img/[A-Za-z0-9._-]+\.jpg$')
BLUE = (30, 111, 255)
RED = (220, 30, 30)
GREEN = (20, 150, 60)
WHITE = (255, 255, 255)


def load_rgb(path):
    im = Image.open(path)
    im.load()
    if im.mode in ('RGBA', 'LA') or (im.mode == 'P' and 'transparency' in im.info):
        im = im.convert('RGBA')
        bg = Image.new('RGBA', im.size, (255, 255, 255, 255))
        bg.alpha_composite(im)
        return bg.convert('RGB')
    return im.convert('RGB')


def dashed_line(d, p, q, col, w, dash, gap):
    L = math.hypot(q[0] - p[0], q[1] - p[1])
    if L <= 0:
        return
    t = 0.0
    while t < L:
        t1 = min(L, t + dash)
        a = (p[0] + (q[0] - p[0]) * t / L, p[1] + (q[1] - p[1]) * t / L)
        b = (p[0] + (q[0] - p[0]) * t1 / L, p[1] + (q[1] - p[1]) * t1 / L)
        d.line([a, b], fill=col, width=w)
        t = t1 + gap


def draw_box(d, r, style, lw):
    x0, y0, x1, y1 = r
    corners = [(x0, y0), (x1, y0), (x1, y1), (x0, y1), (x0, y0)]
    if style == 'thin':
        d.rectangle([x0 - 1, y0 - 1, x1 + 1, y1 + 1], outline=WHITE, width=lw + 2)
        d.rectangle(r, outline=BLUE, width=lw)
    elif style == 'new':
        d.rectangle([x0 - 1, y0 - 1, x1 + 1, y1 + 1], outline=WHITE, width=lw + 2)
        d.rectangle(r, outline=GREEN, width=lw)
    elif style == 'old':
        dash, gap = lw * 4, lw * 3
        for k in range(4):
            dashed_line(d, corners[k], corners[k + 1], WHITE, lw + 2, dash, gap)
        for k in range(4):
            dashed_line(d, corners[k], corners[k + 1], RED, lw, dash, gap)
    else:
        raise ValueError(f'不認得的 style：{style}')


def make_crop(im, c):
    x0, y0, x1, y1 = [int(v) for v in c['region']]
    if not (0 <= x0 < x1 <= im.width and 0 <= y0 < y1 <= im.height):
        raise ValueError(f'region 超出圖：{c["region"]}（圖 {im.width}×{im.height}）')
    w, h = int(c['sw']), int(c['sh'])
    out = im.crop((x0, y0, x1, y1))
    if (w, h) != out.size:
        out = out.resize((w, h), Image.LANCZOS)
    sx, sy = w / (x1 - x0), h / (y1 - y0)
    d = ImageDraw.Draw(out)
    lw = max(2, round(max(w, h) / 260))
    # 舊框先畫、新框後畫（重疊的邊看得到綠線）
    order = {'old': 0, 'thin': 1, 'new': 2}
    for b in sorted(c.get('boxes', []), key=lambda b: order.get(b.get('style'), 9)):
        bx = b['box']
        # 框線畫在框的外緣（框內的字不被線蓋住）
        r = [(bx[0] - x0) * sx - lw, (bx[1] - y0) * sy - lw, (bx[2] - x0) * sx + lw - 1, (bx[3] - y0) * sy + lw - 1]
        r = [max(0, r[0]), max(0, r[1]), min(w - 1, r[2]), min(h - 1, r[3])]
        if r[2] > r[0] and r[3] > r[1]:
            draw_box(d, r, b['style'], lw)
    return out


def main():
    for st in (sys.stdout, sys.stderr):
        try:
            st.reconfigure(errors='replace')
        except (AttributeError, ValueError):
            pass
    ap = argparse.ArgumentParser(description='參考答案修正前後對照頁的裁圖')
    ap.add_argument('--job', required=True)
    ap.add_argument('--out-dir', required=True)
    a = ap.parse_args()
    out_dir = Path(a.out_dir).resolve()
    try:
        job = json.loads(Path(a.job).read_text(encoding='utf-8-sig'))
        crops = job['crops']
        q = int(job.get('quality', 88))
    except (OSError, ValueError, KeyError, TypeError) as e:
        print(f'工作檔讀不了：{e}', file=sys.stderr)
        return 2
    for c in crops:
        if not OUT_RE.match(c.get('out', '')):
            print(f'輸出檔名不合格（只能 img/ 底下的 .jpg）：{c.get("out")}', file=sys.stderr)
            return 2
    (out_dir / 'img').mkdir(parents=True, exist_ok=True)
    cache = {}
    failed = []
    for c in crops:
        try:
            src = c['src']
            if src not in cache:
                im = load_rgb(src)
                if (im.width, im.height) != (int(c['w']), int(c['h'])):
                    raise ValueError(f'原圖大小 {im.width}×{im.height} 和 pages.json 的 {c["w"]}×{c["h"]} 不同')
                cache = {src: im}   # 照頁排序，一次只留一張原圖
            make_crop(cache[src], c).save(out_dir / c['out'], 'JPEG', quality=q, optimize=True)
        except Exception as e:  # noqa: BLE001 — 一張失敗不擋其他張
            failed.append(c.get('out'))
            print(f'{c.get("out")}：失敗 {e}', file=sys.stderr)
    print(f'裁圖 {len(crops) - len(failed)} 張；失敗 {len(failed)} 張' + (f'：{", ".join(map(str, failed))}' if failed else ''))
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
