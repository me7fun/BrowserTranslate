# -*- coding: utf-8 -*-
"""產生譯圖 renderer「擦字擦錯地方」的合成測試圖（test/fixtures/render-*.png，見 plans/imt-lite-image-render-destructive.md）。

這些圖是本專案自製：版面、文字、數字、配色全部用程式畫出來，文字是自編的，不取自任何真實網頁或圖片。
每張圖重現一類 renderer 的問題（或鎖住一個原有行為），test/image-render.test.js 的「四類擦錯（A120）」照這裡的版面
寫死座標——改了這裡的版面就要跟著重量測試裡的座標（執行時會印出各塊字形的範圍，方便對照）。

  bold-line    render-bold-line.png     類 1：粗黑小字的整行（不是徽章）＋深色膠囊上的白字（真的徽章，框貼著字）

用法（只需要 Pillow）：
  python -I tools/gen-fixture-render-cases.py <名稱> [輸出路徑]
不給輸出路徑就寫到 test/fixtures/ 下對應的檔名。結果可重現：不用亂數，固定參數、固定字型檔
（同一版 Pillow／FreeType 與同一個字型檔下逐位元組相同）。
字型用 Windows 11 內建的 Noto Sans JP（NotoSansJP-VF.ttf，可變字型，用粗細軸取粗細）；找不到就報錯結束，
不改用別的字型（換字型會讓字的位置與大小跟測試裡寫死的座標對不上）。先畫 4 倍大再縮回來，邊緣有和網頁截圖相近的反鋸齒。
"""
import os
import sys

from PIL import Image, ImageDraw, ImageFont

S = 4                      # 先畫 4 倍大再縮回來（box 縮小）

WHITE = (255, 255, 255)

FONT_DIRS = [
    os.path.join(os.environ.get('WINDIR', r'C:\Windows'), 'Fonts'),
    os.path.join(os.environ.get('LOCALAPPDATA', ''), 'Microsoft', 'Windows', 'Fonts'),
]


def font_file(name):
    tried = []
    for d in FONT_DIRS:
        p = os.path.join(d, name)
        tried.append(p)
        if os.path.isfile(p):
            return p
    sys.exit('找不到字型檔 %s（找過：%s）；這支腳本只用這個字型，不改用別的' % (name, '、'.join(tried)))


NOTO = font_file('NotoSansJP-VF.ttf')


def font(weight, size):
    f = ImageFont.truetype(NOTO, int(round(size * S)))
    f.set_variation_by_axes([weight])
    return f


def text_at(d, left, top, s, f, fill, **kw):
    """字形（不含行距）的左上角對齊 (left, top)（1x 座標）；回字形範圍（1x 浮點：左、上、右、下）。"""
    l, t, r, b = d.textbbox((0, 0), s, font=f, stroke_width=kw.get('stroke_width', 0))
    d.text((left * S - l, top * S - t), s, font=f, fill=fill, **kw)
    return (left, top, left + (r - l) / S, top + (b - t) / S)


def text_size(s, f, **kw):
    l, t, r, b = ImageDraw.Draw(Image.new('L', (1, 1))).textbbox((0, 0), s, font=f, **kw)
    return (r - l) / S, (b - t) / S


def ink_bbox(im, rect, near, tol=90):
    """縮小後的圖裡，rect（1x）範圍內和 near 顏色相近（三色絕對差和 ≤ tol）的像素範圍（右下不含）；印給測試寫座標用。"""
    x1, y1, x2, y2 = rect
    px = im.load()
    xs, ys = [], []
    for y in range(y1, y2):
        for x in range(x1, x2):
            c = px[x, y]
            if sum(abs(c[i] - near[i]) for i in range(3)) <= tol:
                xs.append(x)
                ys.append(y)
    return [min(xs), min(ys), max(xs) + 1, max(ys) + 1] if xs else None


# ---------------------------------------------------------------------------
# 類 1：粗黑小字的整行被當成徽章
# ---------------------------------------------------------------------------

BOLD_LINE_TEXT = 'Ab-Cレンタル不要'   # 「不要」兩個粗字閉運算後黏成一塊、筆畫佔六成以上（現行吸附會把框縮成這一塊）
BOLD_INK = (34, 34, 34)
CAPSULE_COLOR = (28, 58, 132)
CAPSULE_TEXT = '会員限定'
CAPSULE_PAD = (4, 2)                   # 膠囊比字左右各寬 4px、上下各高 2px（字幾乎塞滿膠囊）


def bold_line():
    W, H = 320, 120
    im = Image.new('RGB', (W * S, H * S), WHITE)
    d = ImageDraw.Draw(im)
    # 上半：一行粗黑小字（粗細 900、18px），英數與假名混排，字與字之間有空隙
    text_at(d, 20, 16, BOLD_LINE_TEXT, font(900, 18), BOLD_INK)
    # 下半：深色圓角膠囊配白字（真的徽章）；膠囊照字的大小畫，框（測試裡）貼著白字
    f = font(700, 16)
    tw, th = text_size(CAPSULE_TEXT, f)
    tx, ty = 100, 76
    px, py = CAPSULE_PAD
    cap = (tx - px, ty - py, round(tx + tw + px), round(ty + th + py))
    d.rounded_rectangle([cap[0] * S, cap[1] * S, cap[2] * S - 1, cap[3] * S - 1], radius=(cap[3] - cap[1]) * S // 2, fill=CAPSULE_COLOR)
    tb = text_at(d, tx, ty, CAPSULE_TEXT, f, WHITE)
    im = im.reduce(S)
    return im, {'bold': ink_bbox(im, (0, 0, W, 60), BOLD_INK, 300), 'capsule': list(cap),
                'capsule_text': ink_bbox(im, (int(tb[0]), int(tb[1]), int(tb[2]) + 1, int(tb[3]) + 1), WHITE, 300)}


# ---------------------------------------------------------------------------
# 類 4：帶黑描邊、陰影的大標誌字
# ---------------------------------------------------------------------------

PINK = (240, 174, 205)
BLACK = (0, 0, 0)
# 兩行（字、內層顏色、字級、左緣、字形上緣；1x）：內層第一行藍、第二行白
LOGO_LINES = (('まるとく', (40, 110, 230), 46, 16, 12), ('セール', WHITE, 46, 16, 58))
LOGO_STROKE = 8            # 黑描邊粗細（1x px；描邊要粗到框裡大半不是粉紅底，現行 renderer 才會走進徽章分支）
LOGO_SHADOW = 3            # 黑陰影往右下偏移（1x px）
PILL_TEXT = '詳しくはこちら'


def outlined():
    W, H = 300, 200
    im = Image.new('RGB', (W * S, H * S), PINK)
    d = ImageDraw.Draw(im)
    info = {}
    for s, inner, size, left, top in LOGO_LINES:
        f = font(900, size)
        # 先畫陰影（描邊字整個往右下偏移），再畫描邊＋內層
        text_at(d, left + LOGO_SHADOW, top + LOGO_SHADOW, s, f, BLACK, stroke_width=LOGO_STROKE * S, stroke_fill=BLACK)
        text_at(d, left, top, s, f, inner, stroke_width=LOGO_STROKE * S, stroke_fill=BLACK)
    # 對照組：黑色圓角膠囊配白字（真的徽章，膠囊外是同樣的粉紅底）
    fp = font(700, 14)
    tw, th = text_size(PILL_TEXT, fp)
    tx, ty = 150, 160
    cap = (tx - 6, ty - 3, round(tx + tw + 6), round(ty + th + 3))
    d.rounded_rectangle([cap[0] * S, cap[1] * S, cap[2] * S - 1, cap[3] * S - 1], radius=(cap[3] - cap[1]) * S // 2, fill=BLACK)
    tb = text_at(d, tx, ty, PILL_TEXT, fp, WHITE)
    im = im.reduce(S)
    info['logo'] = ink_bbox(im, (0, 0, W, 150), BLACK, 120)
    info['pill'] = list(cap)
    info['pill_text'] = ink_bbox(im, (int(tb[0]), int(tb[1]), int(tb[2]) + 1, int(tb[3]) + 1), WHITE, 300)
    return im, info


# ---------------------------------------------------------------------------
# 透明底徽章（修訂 1-3 的回歸：透明底不做凸形檢查）
# ---------------------------------------------------------------------------

ALPHA_PILL_COLOR = (200, 40, 60)
ALPHA_PILL_TEXT = '限定セール'
ALPHA_STRIPE = 3           # 透明像素底下黑白直條的寬度（1x px）


def alpha_badge():
    W, H = 200, 80
    # 透明像素底下的 RGB 刻意畫成黑白相間的直條（每條 ALPHA_STRIPE px，和 render-alpha-edge.png 一樣是「透明像素底下
    # 有深有淺」，只是改成細條）：拿 RGB 當背景時，膠囊上下那幾列的另一色直條會黏在膠囊邊上、算出梳子狀的凹形
    # （縮小時 Pillow 會把全透明像素的 RGB 算成黑，所以直條在縮小後才蓋上去）
    im = Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    f = font(700, 16)
    tw, th = text_size(ALPHA_PILL_TEXT, f)
    tx, ty = (W - tw) / 2, (H - th) / 2
    cap = (int(tx - 4), int(ty - 2), int(round(tx + tw + 4)), int(round(ty + th + 2)))
    d.rounded_rectangle([cap[0] * S, cap[1] * S, cap[2] * S - 1, cap[3] * S - 1], radius=(cap[3] - cap[1]) * S // 2,
                        fill=ALPHA_PILL_COLOR + (255,))
    tb = text_at(d, tx, ty, ALPHA_PILL_TEXT, f, WHITE + (255,))
    im = im.reduce(S)
    stripes = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    ds = ImageDraw.Draw(stripes)
    for x in range(ALPHA_STRIPE, W, 2 * ALPHA_STRIPE):
        ds.rectangle([x, 0, x + ALPHA_STRIPE - 1, H - 1], fill=(255, 255, 255, 0))
    im.paste(stripes, mask=im.getchannel('A').point(lambda a: 255 if a == 0 else 0))
    return im, {'pill': list(cap), 'pill_text': ink_bbox(im, (int(tb[0]), int(tb[1]), int(tb[2]) + 1, int(tb[3]) + 1), WHITE, 300)}


CASES = {
    'bold-line': ('render-bold-line.png', bold_line),
    'outlined': ('render-outlined.png', outlined),
    'alpha-badge': ('render-alpha-badge.png', alpha_badge),
}


def main():
    if len(sys.argv) < 2 or sys.argv[1] not in CASES:
        sys.exit('用法：python -I tools/gen-fixture-render-cases.py <%s> [輸出路徑]' % '|'.join(CASES))
    name, fn = CASES[sys.argv[1]]
    here = os.path.dirname(os.path.abspath(__file__))
    out = sys.argv[2] if len(sys.argv) > 2 else os.path.join(here, '..', 'test', 'fixtures', name)
    im, info = fn()
    im.save(out, format='PNG')
    print('wrote', os.path.normpath(out), '(%dx%d)' % im.size)
    for k, v in info.items():
        print('  %s: %s' % (k, v))


if __name__ == '__main__':
    main()
