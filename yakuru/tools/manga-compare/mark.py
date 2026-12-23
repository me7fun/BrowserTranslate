# 開發用（不在伺服器執行、不進打包）：漫畫比較工具的標號圖——把框畫上編號，給之後請 Claude 讀字、人看用。
# 由 cli.js 的 mark 指令呼叫：python -I -B mark.py <工作檔.json>
#   工作檔：{"jobs":[{"src":原圖路徑, "dst":輸出 .jpg 路徑, "boxes":[{"id":1, "box":[x0,y0,x1,y1], "neutral":false}]}]}
#   每張完成印一行「ok <dst>」，失敗印「fail <src> <例外類別>」；有失敗以結束碼 1 結束。
# 只用 PIL；框線紅色（參考答案的中性塊用藍色），編號標籤放框外左上、白底（框貼著上緣時放框內）。

import json
import sys

from PIL import Image, ImageDraw, ImageFont

RED = (220, 30, 30)
BLUE = (30, 90, 220)


def load_font(size):
    for name in ('arialbd.ttf', 'arial.ttf', 'segoeui.ttf', 'DejaVuSans-Bold.ttf'):
        try:
            return ImageFont.truetype(name, size)
        except Exception:
            pass
    return ImageFont.load_default()


def draw_one(job):
    im = Image.open(job['src'])
    im.load()
    im = im.convert('RGB')
    W, H = im.size
    d = ImageDraw.Draw(im)
    lw = max(2, round(min(W, H) / 400))
    fs = max(14, round(max(W, H) / 55))
    font = load_font(fs)
    for b in job['boxes']:
        x0, y0, x1, y1 = [float(v) for v in b['box']]
        color = BLUE if b.get('neutral') else RED
        d.rectangle([x0, y0, x1 - 1, y1 - 1], outline=color, width=lw)
        label = str(b['id'])
        l, t, r, btm = d.textbbox((0, 0), label, font=font)
        tw, th = r - l + 6, btm - t + 4
        lx = min(max(0, x0), W - tw)
        ly = y0 - th if y0 - th >= 0 else y0 + lw
        d.rectangle([lx, ly, lx + tw, ly + th], fill=(255, 255, 255), outline=color, width=1)
        d.text((lx + 3 - l, ly + 2 - t), label, fill=color, font=font)
    im.save(job['dst'], 'JPEG', quality=90)


def main():
    sys.stdout.reconfigure(encoding='utf-8')   # -I 會略過 PYTHONIOENCODING；路徑可能有非 ASCII 字
    with open(sys.argv[1], 'r', encoding='utf-8') as f:
        jobs = json.load(f)['jobs']
    bad = 0
    for job in jobs:
        try:
            draw_one(job)
            print('ok ' + job['dst'], flush=True)
        except Exception as e:
            bad += 1
            print('fail %s %s' % (job['src'], type(e).__name__), flush=True)
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    main()
