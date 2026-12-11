# -*- coding: utf-8 -*-
"""產生 test/fixtures/render-dense-cards-borders.png（譯圖 renderer 的「字多的密集圖」測試圖之二：字貼著細框線）。

這張圖是本專案自製：版面、文字、數字、配色全部用程式畫出來，地名是虛構的，不取自任何真實網頁或圖片。

畫的是「字很密的多卡片大圖」的一角（248×195）：2×2 張統計小卡、卡片之間只隔 8px；
每張卡上緣是深色實心標題列＋白色粗體地名，卡身白底、細邊框、圓角，卡裡由上而下是
小字（登録 N件）、特大粗體數字（沒有文字框的那種）、緊貼卡片下框線的彩色小字（千人あたり N位）。
左上那張的標題列與邊框是藍色，其他三張是酒紅色；右上方還露出上一排卡片的底邊（大圖裁切的樣子）。
test/image-render.test.js 的「0.14.4 密集圖・框線」測試照這個版面寫死座標——改了這裡就要跟著重量座標。
（另一張密集圖 render-dense-cards.png 是第三方 MIT 授權的截圖，不由這支腳本產生，見 THIRD-PARTY.md。）

用法（只需要 Pillow）：
  python -I tools/gen-fixture-dense-cards.py [輸出路徑]
不給輸出路徑就寫到 test/fixtures/render-dense-cards-borders.png。結果可重現：不用亂數，固定參數、固定字型檔
（同一版 Pillow／FreeType 與同一個字型檔下逐位元組相同）。
字型用 Windows 11 內建的 Noto Sans JP（NotoSansJP-VF.ttf，可變字型，用粗細軸取 700 粗體與 600 半粗）；找不到就報錯結束，
不改用別的字型（換字型會讓字的位置與大小跟測試裡寫死的座標對不上）。
"""
import os
import sys

from PIL import Image, ImageDraw, ImageFont

W, H = 248, 195
S = 4                      # 先畫 4 倍大再縮回來（box 縮小），邊緣有和網頁截圖相近的反鋸齒

WHITE = (255, 255, 255)
# 配色：(標題列與下方小字, 邊框)——邊框比標題列暗、灰一點
BLUE = ((54, 94, 164), (72, 82, 116))      # 左上那張卡
WINE = ((138, 68, 90), (96, 70, 80))       # 其他卡片
INK = (40, 40, 40)         # 「登録 N件」
BLACK = (14, 14, 14)       # 大數字

# 卡片的外框（含邊框，1x 座標；右、下是不含的終點）
COLS = [(13.0, 122.0), (130.4, 239.3)]   # 右欄的左右框線落在 131、238 欄（測試的框線座標照這個）
ROWS = [(11.0, 95.0), (103.0, 187.0)]
ABOVE = (-81.0, 3.0)       # 上一排卡片（只露出右欄那張的底邊）
RADIUS = 4.0
BORDER = 1.25
HEAD_H = 20.0              # 標題列高度（從卡片上緣起算）

# 每一行字的「字形上緣」y（相對卡片上緣）與字級（1x px）
HEAD_TOP, HEAD_SIZE = 3.0, 13.0
LINE1_TOP, LINE1_SIZE = 25.0, 10.0
BIG_TOP, BIG_SIZE = 47.0, 25.5
LINE3_TOP, LINE3_SIZE = 74.0, 9.0

CARDS = [   # (欄, 列, 地名, 件數, 大數字, 名次, 顏色)
    (0, 0, '北町', 186, '31.6', 12, BLUE),
    (1, 0, '南町', 243, '18.9', 35, WINE),
    (0, 1, '東町', 317, '25.3', 17, WINE),
    (1, 1, '西町', 452, '40.2', 21, WINE),
]
ABOVE_CARD = (1, None, '中町', 129, '16.5', 40, WINE)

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
BOLD, MEDIUM = 700, 600    # 可變字型的粗細軸


def font(weight, size):
    f = ImageFont.truetype(NOTO, int(round(size * S)))
    f.set_variation_by_axes([weight])
    return f


def text_centered(d, cx, top, s, f, fill):
    """字形（不含行距）的上緣對齊 top、水平置中於 cx（4x 座標）。"""
    l, t, r, b = d.textbbox((0, 0), s, font=f)
    d.text((cx - (l + r) / 2, top - t), s, font=f, fill=fill)


def card(d, x0, x1, y0, y1, name, count, big, rank, color):
    X0, X1, Y0, Y1 = x0 * S, x1 * S, y0 * S, y1 * S
    r, bw = RADIUS * S, BORDER * S
    # 卡身（邊框色的圓角矩形，裡面再挖一個白色圓角矩形）＋標題列
    head, edge = color
    d.rounded_rectangle([X0, Y0, X1 - 1, Y1 - 1], radius=r, fill=edge)
    d.rounded_rectangle([X0 + bw, Y0 + bw, X1 - 1 - bw, Y1 - 1 - bw], radius=r - bw, fill=WHITE)
    d.rounded_rectangle([X0, Y0, X1 - 1, Y0 + HEAD_H * S - 1], radius=r, fill=head, corners=(True, True, False, False))
    cx = (X0 + X1) / 2
    text_centered(d, cx, Y0 + HEAD_TOP * S, name, font(BOLD, HEAD_SIZE), WHITE)
    text_centered(d, cx, Y0 + LINE1_TOP * S, '登録 %d件' % count, font(MEDIUM, LINE1_SIZE), INK)
    text_centered(d, cx, Y0 + BIG_TOP * S, big, font(BOLD, BIG_SIZE), BLACK)
    text_centered(d, cx, Y0 + LINE3_TOP * S, '千人あたり %d位' % rank, font(MEDIUM, LINE3_SIZE), head)


def draw():
    im = Image.new('RGB', (W * S, H * S), WHITE)
    d = ImageDraw.Draw(im)
    col, _, *rest = ABOVE_CARD
    card(d, *COLS[col], *ABOVE, *rest)
    for col, row, *rest in CARDS:
        card(d, *COLS[col], *ROWS[row], *rest)
    return im.reduce(S)


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(here, '..', 'test', 'fixtures', 'render-dense-cards-borders.png')
    draw().save(out, format='PNG')
    print('wrote', os.path.normpath(out), '(%dx%d)' % (W, H))


if __name__ == '__main__':
    main()
