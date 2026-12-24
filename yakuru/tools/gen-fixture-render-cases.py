# -*- coding: utf-8 -*-
"""產生譯圖 renderer「擦字擦錯地方」的合成測試圖（test/fixtures/render-*.png，見 plans/imt-lite-image-render-destructive.md）。

這些圖是本專案自製：版面、文字、數字、配色全部用程式畫出來，文字是自編的，不取自任何真實網頁或圖片。
每張圖重現一類 renderer 的問題（或鎖住一個原有行為），test/image-render.test.js 的「四類擦錯（A120）」照這裡的版面
寫死座標——改了這裡的版面就要跟著重量測試裡的座標（執行時會印出各塊字形的範圍，方便對照）。

  bold-line    render-bold-line.png     類 1：粗黑小字的整行（不是徽章）＋深色膠囊上的白字（真的徽章，框貼著字）
  outlined     render-outlined.png      類 4：帶黑描邊、陰影的大標誌字＋黑色膠囊上的白字（真的徽章）
  alpha-badge  render-alpha-badge.png   透明底上的不透明徽章（透明像素底下的 RGB 黑白相間；鎖住透明底的原行為）
  thin-lines   render-thin-lines.png    類 3：時間軸的點線與刻度貼著標籤的框＋框外一筆的對照組＋一欄直書（直書固定值）
  cut-skip     render-cut-skip.png      一行字的最後一筆連到粗大的實心字形（鎖住「沿文字方向碰到實心字就整塊跳過」）
  box-drift    render-box-drift.png     render-v6：電子報活動圖的版面（模型的框整段往上偏時，先把框對齊到那一行字）
  drift-guards render-drift-guards.png  render-v6：框不該被搬的情形（格線表格、密排、注音、膠囊、漸層）與兩行一塊、沒框的一行
  busy-edges   render-busy-edges.png    render-v8：花底上的粗描邊標題、帶陰影的字、深色海報上字很密的說明
  busy-medal   render-busy-medal.png    render-v8：金牌（中間暗、外圈亮的圓）上的白字，暗的那塊是底不是字
  busy-color   render-busy-color.png    render-v8：花底（漸層、照片般的紋理）上的彩色字、淺色字、描邊字、直書、小框（照原字色寫）

用法（只需要 Pillow）：
  python -I tools/gen-fixture-render-cases.py <名稱> [輸出路徑]
不給輸出路徑就寫到 test/fixtures/ 下對應的檔名。結果可重現：不用亂數，固定參數、固定字型檔
（同一版 Pillow／FreeType 與同一個字型檔下逐位元組相同）。
字型用 Windows 11 內建的 Noto Sans JP（NotoSansJP-VF.ttf，可變字型，用粗細軸取粗細）；找不到就報錯結束，
不改用別的字型（換字型會讓字的位置與大小跟測試裡寫死的座標對不上）。先畫 4 倍大再縮回來，邊緣有和網頁截圖相近的反鋸齒。
"""
import math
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


def ink_bbox(im, rect, near, tol=90, invert=False):
    """縮小後的圖裡，rect（1x）範圍內和 near 顏色相近（三色絕對差和 ≤ tol）的像素範圍（右下不含）；印給測試寫座標用。
    invert＝True：改找和 near（底色）差 > 60 的像素（同 renderer 的字形像素定義，tol 不用）。"""
    x1, y1, x2, y2 = rect
    px = im.load()
    xs, ys = [], []
    for y in range(y1, y2):
        for x in range(x1, x2):
            c = px[x, y]
            dist = sum(abs(c[i] - near[i]) for i in range(3))
            if (dist > 60) if invert else (dist <= tol):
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
NOTE_TEXT, NOTE_TOP = '※画像はイメージです', 117   # 標誌字正下方緊貼的一行小字（框在標誌字的外擴框裡）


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
    text_at(d, 24, NOTE_TOP, NOTE_TEXT, font(500, 12), BLACK)
    # 對照組：黑色圓角膠囊配白字（真的徽章，膠囊外是同樣的粉紅底）
    fp = font(700, 14)
    tw, th = text_size(PILL_TEXT, fp)
    tx, ty = 150, 160
    cap = (tx - 6, ty - 3, round(tx + tw + 6), round(ty + th + 3))
    d.rounded_rectangle([cap[0] * S, cap[1] * S, cap[2] * S - 1, cap[3] * S - 1], radius=(cap[3] - cap[1]) * S // 2, fill=BLACK)
    tb = text_at(d, tx, ty, PILL_TEXT, fp, WHITE)
    im = im.reduce(S)
    info['logo'] = ink_bbox(im, (0, 0, W, NOTE_TOP - 1), BLACK, 120)
    info['note'] = ink_bbox(im, (0, NOTE_TOP - 1, W, NOTE_TOP + 20), BLACK, 300)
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


# ---------------------------------------------------------------------------
# 類 3：擦字順著貼在框邊的細線往外長（時間軸的刻度、點線）；另有一欄直書（修訂 1-2 的直書固定值）
# ---------------------------------------------------------------------------

GRAY = (87, 88, 89)        # 時間軸、刻度、標籤同一個灰
DOT_Y = 54                 # 水平點線（1px 點、間隔 2px）的 y
TICK_TOP = DOT_Y - 15      # 直刻度（2px 寬）從點線上方 15px 開始
LABEL_TOP = 66             # 標籤字形的上緣
TICK_BOTTOM = LABEL_TOP - 2   # 刻度底端（框的上緣在它上面 2px：框邊沾到刻度的線頭，和字不相連）
LABELS = (('第2期', 50), ('第15期', 130), ('第30期', 210))   # (字, 中心 x)
CTRL_TEXT, CTRL_X, CTRL_SIZE = '三か月', 300, 26   # 對照組：框偏下時「三」的上橫整個落在框外（26px：上橫和第二橫之間夠寬）
VERT_TEXT, VERT_X, VERT_TOP = '縦書き', 372, 62   # 直書一欄（中心 x、第一個字的上緣）


def thin_lines():
    W, H = 400, 180
    im = Image.new('RGB', (W * S, H * S), WHITE)
    d = ImageDraw.Draw(im)
    for x in range(20, 340, 3):
        d.rectangle([x * S, DOT_Y * S, (x + 1) * S - 1, (DOT_Y + 1) * S - 1], fill=GRAY)
    f = font(700, 20)
    info = {}
    for s, cx in LABELS:
        tw, th = text_size(s, f)
        text_at(d, cx - tw / 2, LABEL_TOP, s, f, GRAY)
        d.rectangle([(cx - 1) * S, TICK_TOP * S, (cx + 1) * S - 1, TICK_BOTTOM * S - 1], fill=GRAY)
    fc = font(700, CTRL_SIZE)
    tw, th = text_size(CTRL_TEXT, fc)
    text_at(d, CTRL_X - tw / 2, LABEL_TOP, CTRL_TEXT, fc, GRAY)
    fv = font(700, 18)
    y = VERT_TOP
    for ch in VERT_TEXT:
        cw, chh = text_size(ch, fv)
        text_at(d, VERT_X - cw / 2, y, ch, fv, GRAY)
        y += 22
    im = im.reduce(S)
    for s, cx in LABELS:
        info[s] = ink_bbox(im, (cx - 34, LABEL_TOP - 1, cx + 34, LABEL_TOP + 30), GRAY, 200)
    info[CTRL_TEXT] = ink_bbox(im, (CTRL_X - 34, LABEL_TOP - 1, CTRL_X + 34, LABEL_TOP + 34), GRAY, 200)
    info[VERT_TEXT] = ink_bbox(im, (VERT_X - 15, VERT_TOP - 1, VERT_X + 15, H), GRAY, 200)
    vb = info[VERT_TEXT]
    # 直書那一欄右邊貼著框（框＝字形範圍外加 1px）的同色細線（1px）
    d2 = ImageDraw.Draw(im)
    d2.line([(vb[2] + 1, vb[1] - 6), (vb[2] + 1, vb[3] + 6)], fill=GRAY, width=1)
    info['vert_line_x'] = vb[2] + 1
    return im, info


# ---------------------------------------------------------------------------
# cut 跳過的回歸（修訂 1-1）：一行普通粗細的字，最後一個字的筆畫直接連到粗大的實心黑字形
# ---------------------------------------------------------------------------

CUT_TEXT = 'なのに'        # src 就是這 3 個字（框裡已看到全部原文，新規則不准跨空白）
CUT_INK = (20, 20, 20)
CUT_SHAPE = (0, 0, 0)


def cut_skip():
    W, H = 260, 90
    im = Image.new('RGB', (W * S, H * S), WHITE)
    d = ImageDraw.Draw(im)
    f = font(400, 24)
    tb = text_at(d, 20, 33, CUT_TEXT, f, CUT_INK)
    # 粗大的實心字形：比字帶上下各高出半個字以上，從框的右緣往右伸出框外；最後一個字的右邊用一筆（2px）連過去
    mid = (tb[1] + tb[3]) / 2
    sx1 = round(tb[2]) + 12   # 實心字形在外擴框外面：現行規則沿著那一筆走過去才碰到它
    d.rectangle([sx1 * S, 15 * S, (sx1 + 60) * S - 1, 75 * S - 1], fill=CUT_SHAPE)
    d.rectangle([(round(tb[2]) - 3) * S, round(mid - 1) * S, sx1 * S + S - 1, round(mid + 1) * S - 1], fill=CUT_INK)
    im = im.reduce(S)
    return im, {'text': ink_bbox(im, (0, 0, sx1 - 4, H), CUT_INK, 200), 'shape': [sx1, 15, sx1 + 60, 75]}


# ---------------------------------------------------------------------------
# 類 2：擦字沿文字方向跨過空白（旁邊沒有框的日期、按鈕框線、標題左邊的小圖示）＋框真的太短的對照組
# ---------------------------------------------------------------------------

LIGHT = (240, 240, 238)
RED = (200, 40, 40)
BLUE = (20, 90, 180)
DARK = (40, 40, 40)
DATE_TEXT, ARROW_TEXT, END_TEXT = '2031.7.4', '>', '受付終了'   # (a) 只有「受付終了」有框
GAP_A = 15                 # (a) 日期、「>」、「受付終了」之間的空白
BTN_TEXT = '店頭で受取'     # (b) 按鈕裡的字
BTN_MARGIN_X, BTN_MARGIN_Y = 15, 9   # (b) 按鈕框線離字左右 15px、上下 9px（框貼著字，框線比框上下各高出 4～5px）
TITLE_TEXT = '注目の新商品'   # (c) 標題（左邊 7px 是同色的折線小圖示）
LONG_TEXT, LONG_BOXED = '春の新作を順次入荷中', 7   # (d) 框只包到前 7 個字


def along_gap():
    W, H = 480, 200
    im = Image.new('RGB', (W * S, H * S), LIGHT)
    d = ImageDraw.Draw(im)
    info = {}
    # (a) 一行「2031.7.4 > 受付終了」，同色同字級、同一條基線
    f = font(700, 26)
    x = 20
    for s in (DATE_TEXT, ARROW_TEXT, END_TEXT):
        l, t, r, b = d.textbbox((x * S, 44 * S), s, font=f, anchor='ls')
        d.text((x * S - (l - x * S), 44 * S), s, font=f, fill=RED, anchor='ls')
        x = x + (r - l) / S + GAP_A
    # (b) 2px 藍色圓角按鈕框線＋藍字
    fb = font(700, 20)
    tw, th = text_size(BTN_TEXT, fb)
    bx, by = 318 + BTN_MARGIN_X, 18 + BTN_MARGIN_Y
    text_at(d, bx, by, BTN_TEXT, fb, BLUE)
    btn = (318, 18, round(bx + tw + BTN_MARGIN_X), round(by + th + BTN_MARGIN_Y))
    d.rounded_rectangle([btn[0] * S, btn[1] * S, btn[2] * S - 1, btn[3] * S - 1], radius=6 * S, outline=BLUE, width=2 * S)
    info['b:button'] = list(btn)
    # (c) 標題＋左邊 7px 的折線小圖示（和字同色、2px 粗）
    ft = font(700, 20)
    tb = text_at(d, 52, 92, TITLE_TEXT, ft, DARK)
    ix2 = 52 - 7
    pts = [(ix2 - 16, 92 + 16), (ix2 - 11, 92 + 7), (ix2 - 6, 92 + 12), (ix2, 92 + 2)]
    d.line([(px * S, py * S) for px, py in pts], fill=DARK, width=2 * S, joint='curve')
    info['c:icon'] = [ix2 - 17, 92 + 1, ix2 + 1, 92 + 17]
    # (d) 一行 10 個字，框只包到前 7 個字（字距正常）
    fl = font(400, 22)
    text_at(d, 20, 150, LONG_TEXT, fl, DARK)
    im = im.reduce(S)
    info['a:line'] = ink_bbox(im, (0, 0, 310, 70), RED, 200)
    for k, (x1, x2) in enumerate(((0, 150), (150, 182), (182, 310))):
        info['a:part%d' % k] = ink_bbox(im, (x1, 0, x2, 70), RED, 200)
    info['b:text'] = ink_bbox(im, (bx - 2, by - 2, btn[2] - 4, btn[3] - 4), BLUE, 200)
    info['c:title'] = ink_bbox(im, (50, 80, 300, 130), DARK, 200)
    info['c:icon_ink'] = ink_bbox(im, (0, 80, 49, 130), DARK, 200)
    info['d:line'] = ink_bbox(im, (0, 140, W, 190), DARK, 200)
    # 前 7 個字與後 3 個字的分界：逐字量字寬（同一字型、同一字級）
    lw = text_size(LONG_TEXT[:LONG_BOXED], fl)[0]
    info['d:boxed_right'] = round(20 + lw, 1)
    return im, info


# ---------------------------------------------------------------------------
# 類 2 的回歸（框真的太短時要照樣擦到底）：(e) 兩行、第一行縮排，框只包到第一行的前 7 個字；
# (f) 半形英數＋全形字混排的一行，框的右緣切過倒數第二個字、最後一個字整個在框外
# ---------------------------------------------------------------------------

MIXED_TEXT = 'ab CARD 残高'   # (f) 半形英數比 NARROW_EM 寬得多的粗體字
MIXED_INK = (36, 26, 23)


def along_short():
    W, H = 400, 150
    im = Image.new('RGB', (W * S, H * S), LIGHT)
    d = ImageDraw.Draw(im)
    info = {}
    fl = font(400, 22)
    text_at(d, 130, 14, LONG_TEXT, fl, DARK)   # (e) 第一行縮排
    text_at(d, 20, 44, LONG_TEXT, fl, DARK)    # (e) 第二行靠左
    fm = font(700, 20)
    text_at(d, 20, 100, MIXED_TEXT, fm, MIXED_INK)
    im = im.reduce(S)
    info['e:line1'] = ink_bbox(im, (100, 8, W, 40), DARK, 200)
    info['e:line2'] = ink_bbox(im, (0, 40, W, 70), DARK, 200)
    info['f:line'] = ink_bbox(im, (0, 92, W, 130), MIXED_INK, 200)
    return im, info


# ---------------------------------------------------------------------------
# 類 2 的鄰物保護（框裡的行數和原文行數對不上、框切過字）：每一列是一塊字＋旁邊一個沒有框的鄰物
# ---------------------------------------------------------------------------

NB_TEXT = '受付終了'
NB_NEIGHBOR = '12/25'


def parts_row(d, x, base, parts):
    """同一條基線上依序畫 (字, 字型, 後面的空白 px)；回每一段的字形範圍（1x 浮點）。"""
    out = []
    for s, f, gap in parts:
        l, t, r, b = d.textbbox((x * S, base * S), s, font=f, anchor='ls')
        d.text((x * S - (l - x * S), base * S), s, font=f, fill=DARK, anchor='ls')
        out.append((x, t / S, x + (r - l) / S, b / S))
        x = x + (r - l) / S + gap
    return out


def icon(d, x, y, size):
    """和字同色的折線小圖示（2px 粗），左上角 (x, y)。"""
    pts = [(x, y + size), (x + size * 0.3, y + size * 0.45), (x + size * 0.6, y + size * 0.75), (x + size, y)]
    d.line([(px * S, py * S) for px, py in pts], fill=DARK, width=2 * S, joint='curve')


def along_neighbor():
    W, H = 300, 420
    im = Image.new('RGB', (W * S, H * S), LIGHT)
    d = ImageDraw.Draw(im)
    f22, f12 = font(700, 22), font(700, 12)
    rows = {}
    # B1：兩行字（原文只有一行）；第一行右邊 10px 一根比字高的直線
    r1 = parts_row(d, 20, 30, [(NB_TEXT, f22, 0)])
    parts_row(d, 20, 60, [(NB_TEXT, f22, 0)])
    lx = r1[0][2] + 7
    d.rectangle([lx * S, 1 * S, (lx + 2) * S - 1, 40 * S - 1], fill=DARK)   # 上端比字帶高出 10px
    # B2：一行字（原文有換行）；右邊 10px 是沒有框的「12/25」
    parts_row(d, 20, 100, [(NB_TEXT, f22, 5), (NB_NEIGHBOR, f22, 0)])
    # B3：一行字、每個字都有橫向空隙（「二三ミニ」框裡會被量成好幾個字帶）；右邊 10px 是「12/25」
    parts_row(d, 20, 140, [('二三ミニ', f22, 6), (NB_NEIGHBOR, f22, 0)])
    # A1a：右邊 12px 是同色的「12/25」（框的右緣切進最後一個字 7px）
    parts_row(d, 20, 180, [(NB_TEXT, f22, 7), (NB_NEIGHBOR, f22, 0)])
    # A1b：右邊 10px 一根和字一樣高的直線（2px）
    a1b = parts_row(d, 20, 220, [(NB_TEXT, f22, 0)])
    lx2 = a1b[0][2] + 7
    d.rectangle([lx2 * S, (220 - 19) * S, (lx2 + 2) * S - 1, 220 * S - 1], fill=DARK)
    # A1c：右邊 10px 一個和字差不多高的小圖示
    a1c = parts_row(d, 20, 260, [(NB_TEXT, f22, 0)])
    icon(d, a1c[0][2] + 8, 241, 17)
    # A1d：12px 小字，右邊 6px 是 12px 的「12/25」
    parts_row(d, 20, 290, [(NB_TEXT, f12, 3), (NB_NEIGHBOR, f12, 0)])
    # A2：「2031.7.4」右邊 10px 是「受付終了」（框的左緣拉到日期的右緣）
    parts_row(d, 20, 330, [('2031.7.4', f22, 8), (NB_TEXT, f22, 0)])
    im = im.reduce(S)
    cut = lambda y1, y2: [ink_bbox(im, (x1, y1, x2, y2), DARK, 200) for x1, x2 in _col_runs(im, y1, y2)]
    for name, (y1, y2) in {'B1': (4, 66), 'B2': (78, 106), 'B3': (118, 146), 'A1a': (158, 186), 'A1b': (198, 226),
                           'A1c': (238, 266), 'A1d': (278, 296), 'A2': (308, 336)}.items():
        rows[name] = cut(y1, y2)
    return im, rows


def _col_runs(im, y1, y2, min_gap=5):
    """縮小後的圖裡，[y1, y2) 這幾列有字形的欄，隔 min_gap px 以上空白才分段；回 [(x1, x2)]（印給測試寫座標用）。"""
    px = im.load()
    W = im.size[0]
    cols = [any(sum(abs(px[x, y][i] - LIGHT[i]) for i in range(3)) > 90 for y in range(y1, y2)) for x in range(W)]
    out, start, blank = [], None, 0
    for x, v in enumerate(cols + [False] * min_gap):
        if v:
            if start is None:
                start = x
            blank = 0
            end = x + 1
        elif start is not None:
            blank += 1
            if blank >= min_gap:
                out.append((start, end))
                start = None
    return out


# ---------------------------------------------------------------------------
# 框整段偏移（render-v6，plans/imt-lite-image-box-align.md）：電子報活動圖的版面——上半三行說明、下半淡橘色區塊裡
# 粗體小標、日期、空一行、粗體小標、兩行條列；模型給的框在下半部一致往上偏（測試裡寫死框）
# ---------------------------------------------------------------------------

INK = (51, 51, 51)
MAGENTA = (196, 0, 110)
PANEL = (253, 245, 234)    # 淡橘色區塊
DRIFT_TOP = (('年末は、お部屋をすっきり片づけたくなる季節です', 400, 20),
             ('毎日のお手入れを、もっと手軽に楽しみませんか？', 700, 58))
DRIFT_LINE3 = ((('「', INK), ('CLEAN Pro 300＜CP-3X＞', MAGENTA), ('」を抽選でお届け、', INK)), 700, 98)
# (字, 粗細, 字形上緣)：照原圖 276／312／373／409／445 的節奏（行高 20、行距 36，日期與第二個小標之間空一行）
DRIFT_PANEL = (('■受付期間：', 700, 276),
               ('2031年3月4日（水）〜3月18日（水）21:00まで', 400, 312),
               ('■参加方法', 700, 373),
               ('①公式アプリ（@hanamaru）をダウンロードして登録', 400, 409),
               ('②対象の投稿をシェアしてください', 400, 445))
DRIFT_ALONG_TEXT, DRIFT_ALONG_TOP = '受付は本日の夜九時まで', 175
DRIFT_ICON_GAP = 16        # 字尾到小三角形的空白：比 'limit' 原有的空白上限（0.6 行高≈13px）寬、比一個全形字格（≈19px）窄
DRIFT_MARK_TEXT, DRIFT_MARK_TOP = '受付は本日まで', 212
DRIFT_MARK_GAP = 6         # 字尾到小圓點的空白：在外擴框（框外 3px）之外，比行尾標點和前一個字的空白還近


def segs_at(d, left, top, segs, f):
    """同一行依序畫幾段不同顏色的字（字形上緣對齊 top）；回整行字形範圍（1x 浮點）。"""
    whole = ''.join(s for s, _ in segs)
    l0, t0, _, _ = d.textbbox((0, 0), whole, font=f)
    x = left * S - l0
    for s, c in segs:
        d.text((x, top * S - t0), s, font=f, fill=c)
        x += d.textlength(s, font=f)
    w, h = text_size(whole, f)
    return (left, top, left + w, top + h)


def box_drift():
    W, H = 600, 520
    im = Image.new('RGB', (W * S, H * S), WHITE)
    d = ImageDraw.Draw(im)
    for s, wt, top in DRIFT_TOP:
        text_at(d, 14, top, s, font(wt, 20), INK)
    segs, wt, top = DRIFT_LINE3
    segs_at(d, 14, top, segs, font(wt, 20))
    # 包 3 對照：一行字（框在測試裡只包到前 4 個字），真正的字尾後面隔 DRIFT_ICON_GAP 有一個沒有框的同色小三角形
    tb = text_at(d, 40, DRIFT_ALONG_TOP, DRIFT_ALONG_TEXT, font(400, 20), INK)
    ix = tb[2] + DRIFT_ICON_GAP
    mid = (tb[1] + tb[3]) / 2
    d.polygon([(ix * S, (mid - 6) * S), ((ix + 10) * S, mid * S), (ix * S, (mid + 6) * S)], fill=INK)
    # 包 4 對照：原文不以標點結尾的一行，字尾後面隔 DRIFT_MARK_GAP 緊接一個沒有框、和行尾標點差不多大的同色小圓點
    tm = text_at(d, 320, DRIFT_MARK_TOP, DRIFT_MARK_TEXT, font(400, 20), INK)
    mx = tm[2] + DRIFT_MARK_GAP
    mmid = (tm[1] + tm[3]) / 2
    d.ellipse([mx * S, (mmid - 4) * S, (mx + 8) * S - 1, (mmid + 4) * S - 1], fill=INK)
    d.rounded_rectangle([10 * S, 247 * S, 590 * S - 1, 495 * S - 1], radius=6 * S, fill=PANEL)
    for s, wt, top in DRIFT_PANEL:
        text_at(d, 29, top, s, font(wt, 20), INK)
    im = im.reduce(S)
    info = {}
    for k, (s, wt, top) in enumerate(DRIFT_TOP + ((None, None, DRIFT_LINE3[2]),)):
        info['top%d' % (k + 1)] = ink_bbox(im, (0, top - 6, W, top + 28), WHITE, 0, invert=True)
    for k, (s, wt, top) in enumerate(DRIFT_PANEL):
        info['panel%d' % (k + 1)] = ink_bbox(im, (12, top - 6, 588, top + 28), PANEL, 0, invert=True)
    info['along_text'] = ink_bbox(im, (20, DRIFT_ALONG_TOP - 6, int(ix) - 2, DRIFT_ALONG_TOP + 28), WHITE, 0, invert=True)
    info['along_icon'] = ink_bbox(im, (int(ix) - 1, DRIFT_ALONG_TOP - 6, int(ix) + 14, DRIFT_ALONG_TOP + 28), WHITE, 0, invert=True)
    info['mark_text'] = ink_bbox(im, (300, DRIFT_MARK_TOP - 6, int(mx) - 2, DRIFT_MARK_TOP + 28), WHITE, 0, invert=True)
    info['mark'] = ink_bbox(im, (int(mx) - 1, DRIFT_MARK_TOP - 6, int(mx) + 12, DRIFT_MARK_TOP + 28), WHITE, 0, invert=True)
    return im, info


# 框偏移的防誤搬（每一區都是「框不該被搬」或「只該搬回自己那一行」的情形）
GRID = (170, 170, 170)


def drift_guards():
    W, H = 600, 490
    im = Image.new('RGB', (W * S, H * S), WHITE)
    d = ImageDraw.Draw(im)
    f16, f20, f9 = font(400, 16), font(400, 20), font(400, 9)
    # (1) 格線表格 2×3（1px 灰線）：x 10–280、y 10–82，每格 90×36，格內 16px 字
    for k in range(4):
        x = 10 + 90 * k
        d.rectangle([x * S, 10 * S, (x + 1) * S - 1, 83 * S - 1], fill=GRID)
    for k in range(3):
        y = 10 + 36 * k
        d.rectangle([10 * S, y * S, 281 * S - 1, (y + 1) * S - 1], fill=GRID)
    cells = ('受付日', '店舗名', '担当者', '三月四日', '本店', '山田')
    for k, s in enumerate(cells):
        cx, cy = 10 + 90 * (k % 3) + 8, 10 + 36 * (k // 3) + 10
        text_at(d, cx, cy, s, f16, INK)
    # (2) 密排段落（3 行、行與行的字形只隔 2px）：x 300–
    for k, s in enumerate(('密に組んだ段落の一行目です', '密に組んだ段落の二行目です', '密に組んだ段落の三行目です')):
        text_at(d, 300, 12 + 22 * k, s, f20, INK)
    # (3) 注音：20px 本文＋9px 注音貼在上方 2px
    text_at(d, 20, 120, 'ふりがな', f9, INK)
    text_at(d, 20, 131, '振仮名付きの本文です', f20, INK)
    # (4) 兩行一塊：兩組（左：框剛好；右：框偏上 8px），行高 20、行距 28
    for x in (20, 310):
        text_at(d, x, 180, '二行で書いた説明文の', f20, INK)
        text_at(d, x, 208, '一行目と二行目です', f20, INK)
    # (5) 沒框的一行：三行（行距 36），中間那行沒有框
    for k, s in enumerate(('上の行にだけ枠があります', '真ん中の行には枠がない', '下の行にも枠があります')):
        text_at(d, 20, 260 + 36 * k, s, f20, INK)
    # (6) 深色膠囊白字
    fb = font(700, 16)
    tw, th = text_size('会員限定', fb)
    tx, ty = 330, 268
    cap = (tx - 4, ty - 2, round(tx + tw + 4), round(ty + th + 2))
    d.rounded_rectangle([cap[0] * S, cap[1] * S, cap[2] * S - 1, cap[3] * S - 1], radius=(cap[3] - cap[1]) * S // 2, fill=CAPSULE_COLOR)
    text_at(d, tx, ty, '会員限定', fb, WHITE)
    # (7) 漸層底（左右由淡黃到深橘）上的一行字：x 300–590、y 320–370
    for x in range(300 * S, 590 * S):
        t = (x - 300 * S) / (290 * S)
        c = (255, int(round(235 - 130 * t)), int(round(190 - 150 * t)))
        d.line([(x, 320 * S), (x, 370 * S - 1)], fill=c)
    text_at(d, 312, 335, '漸層の上に書いた文字', f20, INK)
    # (8) 整體檢查的三塊回歸：兩行（行高 20、行距 28），框（測試裡）都偏上、上下兩框原本就相交，
    #     右下方另一個保護框擋住下面那塊的目標位置
    text_at(d, 20, 410, '整体検査の一行目です', f20, INK)
    text_at(d, 20, 438, '整体検査の二行目です', f20, INK)
    im = im.reduce(S)
    info = {'cells': [ink_bbox(im, (12 + 90 * (k % 3), 12 + 36 * (k // 3), 98 + 90 * (k % 3), 45 + 36 * (k // 3)), WHITE, 0, invert=True)
                      for k in range(6)]}
    info['dense'] = [ink_bbox(im, (298, 12 + 22 * k, 590, 12 + 22 * k + 22), WHITE, 0, invert=True) for k in range(3)]
    info['ruby'] = ink_bbox(im, (10, 112, 290, 130), WHITE, 0, invert=True)
    info['ruby_body'] = ink_bbox(im, (10, 130, 290, 160), WHITE, 0, invert=True)
    for x, name in ((20, 'two_left'), (310, 'two_right')):
        info[name] = [ink_bbox(im, (x - 4, 176, x + 280, 204), WHITE, 0, invert=True),
                      ink_bbox(im, (x - 4, 204, x + 280, 236), WHITE, 0, invert=True)]
    info['three'] = [ink_bbox(im, (10, 254 + 36 * k, 300, 288 + 36 * k), WHITE, 0, invert=True) for k in range(3)]
    info['capsule'] = list(cap)
    info['capsule_text'] = ink_bbox(im, (tx - 1, ty, cap[2] - 3, cap[3] - 2), WHITE, 300)
    info['gradient_text'] = ink_bbox(im, (305, 325, 588, 365), INK, 120)
    info['check'] = [ink_bbox(im, (10, 404 + 28 * k, 300, 432 + 28 * k), WHITE, 0, invert=True) for k in range(2)]
    return im, info


BUSY_COLORS = {'red': (190, 25, 35), 'white': WHITE, 'yellow': (255, 230, 0), 'blue': (20, 45, 150)}


def busy_color():
    """花底上的字：上排金屬般的漸層，下排照片般的紋理（幾個正弦波疊起來，不用亂數）。"""
    w, h = 640, 420
    im = Image.new('RGB', (w * S, h * S))
    px = Image.new('RGB', (w, h))
    pp = px.load()
    for y in range(h):
        for x in range(w):
            if y < 200:   # 金屬光澤：亮暗沿斜向來回，外圈沒有一個主色
                t = 0.5 + 0.5 * math.sin((x + 1.5 * y) / 38.0)
                pp[x, y] = (int(round(255 - 40 * t)), int(round(232 - 82 * t)), int(round(160 - 125 * t)))
            else:         # 照片般：三個色版各自起伏
                a = math.sin(x / 9.0) * math.sin(y / 8.0) + 0.7 * math.sin((x + y) / 21.0)
                b = math.sin(x / 14.0 + 1.0) * math.cos(y / 11.0) + 0.7 * math.sin((x - 2 * y) / 27.0)
                pp[x, y] = (int(round(118 + 42 * a)), int(round(84 + 30 * a + 14 * b)), int(round(66 + 34 * b)))
    im.paste(px.resize((w * S, h * S), Image.BICUBIC))
    d = ImageDraw.Draw(im)
    red, blue, yellow = BUSY_COLORS['red'], BUSY_COLORS['blue'], BUSY_COLORS['yellow']
    b44, b26, m13 = font(800, 44), font(700, 26), font(500, 13)
    info = {
        'red': text_at(d, 24, 30, '年に一度の大感謝祭', b44, red),
        'blue': text_at(d, 24, 120, '全品半額', b26, blue),
        'white': text_at(d, 24, 240, '山の朝はとても静かです', b26, WHITE),
        'outlined': text_at(d, 24, 310, '週末限定セール', b44, yellow, stroke_width=3 * S, stroke_fill=(0, 0, 0)),
        'small': text_at(d, 400, 246, '税込価格', m13, WHITE),
    }
    d.rectangle([540 * S, 230 * S, 620 * S - 1, 396 * S - 1], fill=WHITE)   # 紋理上的白底說明框，字佔滿整框
    for i, col in enumerate(('朝の光が静', 'かに窓辺を', '照らしてい')):
        for j, ch in enumerate(col):
            text_at(d, 594 - 25 * i, 234 + 32 * j, ch, font(800, 22), (0, 0, 0))
    for i, (ch, c) in enumerate(zip('花火大会', (WHITE, WHITE, (0, 235, 235), (0, 235, 235)))):   # 兩種字色的標題
        text_at(d, 366 + 40 * i, 325, ch, font(800, 38), c)
    top = 30
    cols = []
    for ch in '春の味覚':
        cols.append(text_at(d, 560, top, ch, font(800, 34), red))
        top += 40
    info['vertical'] = (min(c[0] for c in cols), cols[0][1], max(c[2] for c in cols), cols[-1][3])
    return im.reduce(S), info


def busy_edges():
    """花底上容易把描邊、陰影、深色底當成字的三種版面。"""
    w, h = 640, 300
    im = Image.new('RGB', (w * S, h * S))
    px = Image.new('RGB', (w, h))
    pp = px.load()
    for y in range(h):
        for x in range(w):
            pp[x, y] = (int(120 + 100 * math.sin(x / 100.0)), int(90 + 60 * math.cos(y / 64.0)), int(160 + 80 * math.sin((x + y) / 142.0)))
    im.paste(px.resize((w * S, h * S), Image.BICUBIC))
    d = ImageDraw.Draw(im)
    info = {'thick': text_at(d, 280, 20, '超お買得', font(800, 58), WHITE, stroke_width=5 * S, stroke_fill=(20, 40, 160))}
    text_at(d, 23, 123, '空の旅をもっと身近に', font(500, 28), (0, 0, 0))
    info['shadow'] = text_at(d, 20, 120, '空の旅をもっと身近に', font(500, 28), WHITE)
    text_at(d, 24, 200, 'しずかな朝の海', font(800, 30), WHITE)
    d.rectangle([242 * S, 180 * S, 245 * S - 1, 262 * S - 1], fill=WHITE)   # 畫面的白框線，貼著字的右邊
    d.rectangle([380 * S, 110 * S, w * S, h * S], fill=(236, 230, 222))
    ink = Image.new('L', (400 * S, 400 * S))
    pen = ImageDraw.Draw(ink)
    for i in range(-3, 14):
        text_at(pen, 60, 60 + 23 * i, '夏のダメージを徹底ケアまいにちの新しい習慣に', font(500, 13), 255)
    ink = ink.rotate(20, resample=Image.BICUBIC).crop((110 * S, 110 * S, 290 * S, 280 * S))
    poster = Image.new('RGB', ink.size, (12, 10, 14))
    poster.paste(WHITE, (0, 0), ink)
    im.paste(poster, (380 * S, 116 * S))
    return im.reduce(S), info


def busy_medal():
    """金牌：中間暗棕、外圈亮金，白字從亮的地方跨到暗的地方。"""
    w = h = 220
    dark, light, wall = (146, 108, 46), (250, 232, 170), (120, 120, 126)
    px = Image.new('RGB', (w, h))
    pp = px.load()
    for y in range(h):
        for x in range(w):
            t = min(1.0, max(0.0, (math.hypot(x - 122, y - 144) - 70) / 25.0))
            inside = math.hypot(x - 110, y - 110) < 104
            pp[x, y] = tuple(int(a + (b - a) * t) for a, b in zip(dark, light)) if inside else wall
    im = px.resize((w * S, h * S), Image.BICUBIC)
    d = ImageDraw.Draw(im)
    info = {'line1': text_at(d, 32, 62, '今年いちばん', font(500, 15.75), WHITE),
            'line2': text_at(d, 34, 92, 'ハイエンド', font(500, 21), WHITE),
            'line3': text_at(d, 56, 126, 'モデル', font(500, 21), WHITE)}
    return im.reduce(S), info


CASES = {
    'busy-medal': ('render-busy-medal.png', busy_medal),
    'busy-edges': ('render-busy-edges.png', busy_edges),
    'busy-color': ('render-busy-color.png', busy_color),
    'box-drift': ('render-box-drift.png', box_drift),
    'drift-guards': ('render-drift-guards.png', drift_guards),
    'along-gap': ('render-along-gap.png', along_gap),
    'along-neighbor': ('render-along-neighbor.png', along_neighbor),
    'along-short': ('render-along-short.png', along_short),
    'bold-line': ('render-bold-line.png', bold_line),
    'outlined': ('render-outlined.png', outlined),
    'alpha-badge': ('render-alpha-badge.png', alpha_badge),
    'thin-lines': ('render-thin-lines.png', thin_lines),
    'cut-skip': ('render-cut-skip.png', cut_skip),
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
