"""讀字並排頁（page_p33.js）的裁圖與縮圖：照 node 寫的工作檔切圖、畫框、縮放、存 JPEG。

開發用（不進產品路徑）。只用標準庫＋Pillow。page_p33.js 預設會自己呼叫這支；要分兩步跑時：

    %PY% -I -B page_p33_crops.py --job <out>\\_job.json --out-dir <out>

工作檔（node 產）：
    { "version": 1, "quality": 85, "thumbQuality": 80,
      "pages": [ { "id": "...", "src": "<原圖絕對路徑>", "w": 原圖寬, "h": 原圖高,
                   "thumb": { "out": "pages/xx.jpg", "w": 720, "h": 1000, "font": 26,
                              "boxes": [ { "box": [x0,y0,x1,y1], "label": "3", "color": "#d92020" } ] },
                   "crops": [ { "out": "crops/xx.jpg", "region": [x0,y0,x1,y1], "w": 存檔寬, "h": 存檔高,
                                "outlines": [ [x0,y0,x1,y1] ] } ] } ] }
座標都是原圖像素。region 是整數、已夾在圖內；outlines 畫在縮放後的圖上（藍框，可超出 region，畫到邊為止）。
out 只能是 pages/ 或 crops/ 底下的單層檔名（.jpg），寫到 --out-dir 裡。
結束碼：0 正常；1 有頁失敗（其他頁照做）；2 參數或工作檔錯。
"""
import argparse
import json
import re
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

OUT_RE = re.compile(r'^(pages|crops)/[A-Za-z0-9._-]+\.jpg$')
OUTLINE = (30, 111, 255)


def load_rgb(path):
    im = Image.open(path)
    im.load()
    if im.mode in ('RGBA', 'LA') or (im.mode == 'P' and 'transparency' in im.info):
        im = im.convert('RGBA')
        bg = Image.new('RGBA', im.size, (255, 255, 255, 255))
        bg.alpha_composite(im)
        return bg.convert('RGB')
    return im.convert('RGB')


def get_font(size):
    for name in ('arialbd.ttf', 'arial.ttf', 'DejaVuSans-Bold.ttf'):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            pass
    try:
        return ImageFont.load_default(size)
    except TypeError:
        return ImageFont.load_default()


def hex_rgb(s):
    s = s.lstrip('#')
    return tuple(int(s[i:i + 2], 16) for i in (0, 2, 4))


def make_thumb(im, t):
    tw, th = int(t['w']), int(t['h'])
    sx, sy = tw / im.width, th / im.height
    out = im.resize((tw, th), Image.LANCZOS)
    d = ImageDraw.Draw(out)
    fs = max(10, int(t.get('font', 24)))
    font = get_font(fs)
    lw = max(2, round(fs / 9))
    for b in t['boxes']:
        x0, y0, x1, y1 = b['box']
        r = [x0 * sx, y0 * sy, x1 * sx, y1 * sy]
        col = hex_rgb(b['color'])
        d.rectangle(r, outline=col, width=lw)
    # 編號最後畫（不被別的框線蓋住）：框外左上，貼著上緣時放框內
    for b in t['boxes']:
        x0, y0 = b['box'][0] * sx, b['box'][1] * sy
        col = hex_rgb(b['color'])
        label = str(b['label'])
        bb = d.textbbox((0, 0), label, font=font)
        w = bb[2] - bb[0] + fs * 0.5
        h = fs * 1.2
        ly = y0 - h if y0 - h >= 0 else y0
        lx = min(max(0, x0), tw - w)
        d.rectangle([lx, ly, lx + w, ly + h], fill=col)
        d.text((lx + fs * 0.25 - bb[0], ly + (h - (bb[3] - bb[1])) / 2 - bb[1]), label, fill=(255, 255, 255), font=font)
    return out


def make_crop(im, c):
    x0, y0, x1, y1 = [int(v) for v in c['region']]
    if not (0 <= x0 < x1 <= im.width and 0 <= y0 < y1 <= im.height):
        raise ValueError(f'region 超出圖：{c["region"]}（圖 {im.width}×{im.height}）')
    w, h = int(c['w']), int(c['h'])
    out = im.crop((x0, y0, x1, y1))
    if (w, h) != out.size:
        out = out.resize((w, h), Image.LANCZOS)
    sx, sy = w / (x1 - x0), h / (y1 - y0)
    d = ImageDraw.Draw(out)
    lw = max(2, round(max(w, h) / 180))
    for bx in c.get('outlines', []):
        r = [(bx[0] - x0) * sx, (bx[1] - y0) * sy, (bx[2] - x0) * sx - 1, (bx[3] - y0) * sy - 1]
        r = [max(0, r[0]), max(0, r[1]), min(w - 1, r[2]), min(h - 1, r[3])]
        if r[2] > r[0] and r[3] > r[1]:
            # 外圈白、內圈藍：深色底（黑底、夜景）上也看得到
            d.rectangle([r[0] - 1, r[1] - 1, r[2] + 1, r[3] + 1], outline=(255, 255, 255), width=lw + 2)
            d.rectangle(r, outline=OUTLINE, width=lw)
    return out


def main():
    for st in (sys.stdout, sys.stderr):
        try:
            st.reconfigure(errors='replace')
        except (AttributeError, ValueError):
            pass
    ap = argparse.ArgumentParser(description='讀字並排頁的裁圖與縮圖')
    ap.add_argument('--job', required=True)
    ap.add_argument('--out-dir', required=True)
    a = ap.parse_args()
    out_dir = Path(a.out_dir).resolve()
    try:
        job = json.loads(Path(a.job).read_text(encoding='utf-8-sig'))
        pages = job['pages']
        q = int(job.get('quality', 85))
        tq = int(job.get('thumbQuality', 80))
    except (OSError, ValueError, KeyError, TypeError) as e:
        print(f'工作檔讀不了：{e}', file=sys.stderr)
        return 2
    # 先檢查所有輸出檔名，有不合格的整個不做
    for p in pages:
        outs = [p['thumb']['out']] + [c['out'] for c in p['crops']]
        for o in outs:
            if not OUT_RE.match(o):
                print(f'輸出檔名不合格（只能 pages/ 或 crops/ 底下的 .jpg）：{o}', file=sys.stderr)
                return 2
    (out_dir / 'pages').mkdir(parents=True, exist_ok=True)
    (out_dir / 'crops').mkdir(parents=True, exist_ok=True)
    failed = []
    n_crop = 0
    for p in pages:
        try:
            im = load_rgb(p['src'])
            if (im.width, im.height) != (int(p['w']), int(p['h'])):
                raise ValueError(f'原圖大小 {im.width}×{im.height} 和 pages.json 的 {p["w"]}×{p["h"]} 不同')
            make_thumb(im, p['thumb']).save(out_dir / p['thumb']['out'], 'JPEG', quality=tq, optimize=True)
            for c in p['crops']:
                make_crop(im, c).save(out_dir / c['out'], 'JPEG', quality=q, optimize=True)
                n_crop += 1
        except Exception as e:  # noqa: BLE001 — 一頁失敗不擋其他頁
            failed.append(p.get('id'))
            print(f'{p.get("id")}：失敗 {e}', file=sys.stderr)
    print(f'縮圖 {len(pages) - len(failed)} 張、裁圖 {n_crop} 張；失敗 {len(failed)} 頁' + (f'：{", ".join(map(str, failed))}' if failed else ''))
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
