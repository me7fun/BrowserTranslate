# -*- coding: utf-8 -*-
"""產生漫畫頁偵測（render/manga_detect.py）的合成測試圖（見 plans/yakuru-manga-two-stage.md 第 1 階段）。

這些圖是本專案自製：畫格、人物、對話框、台詞全部用程式畫出來，台詞是自編的，不取自任何真實漫畫（真實漫畫頁不進 git）。

正樣本（漫畫樣式，進 git：test/fixtures/manga-*.png，每張附 manga-*.truth.json＝產生時就知道的每個框的位置）
  page     manga-page.png     灰階網點底、畫格線、白色橢圓泡（直書＋注音小字）、雙瓣泡、方框旁白、沒框的大字擬聲
  single   manga-single.png   一整格畫面、只有一個小泡（少字的正常漫畫頁）
  spread   manga-spread.png   跨頁（兩頁並排、中間白色中縫），兩頁各有泡
  small    manga-small.png    548 寬的小圖（同 page 的版面縮小，字約 16px）
負樣本（灰階、不是漫畫，不進 git；測試執行時產生到暫存資料夾）
  doc      neg-doc.png        文件段落（標題、橫書段落、引用框）
  novel    neg-novel.png      直書小說頁（整頁直書文字，沒有圖）
  table    neg-table.png      表格（格線、表頭底色）
  flow     neg-flow.png       流程圖（圓角框、橢圓框裡的字、箭頭）
  chat     neg-chat.png       聊天截圖（圓角對話泡、頭像、時間）
  slide    neg-slide.png      簡報頁（標題、條列、長條圖）
  article  neg-article.png    直式新聞頁（標題、深色的灰階照片、橫書段落）
  poster   neg-poster.png     直式灰階照片＋下方一行橫書說明
  lnovel   neg-lnovel.png     直書小說的插圖頁（上半灰階插圖、下半直書本文）

用法（只需要 Pillow）：
  python -I tools/gen-fixture-manga.py <名稱|pos|neg|all> [輸出資料夾]
正樣本不給輸出資料夾就寫到 test/fixtures/；負樣本一定要給輸出資料夾（不寫進 repo）。
結果可重現：不用亂數，固定參數、固定字型檔。字型用 Windows 11 內建的 Noto Sans JP（NotoSansJP-VF.ttf，可變字型，
用粗細軸取粗細）；找不到就以結束碼 3 結束（測試看到 3 就跳過），不改用別的字型。先畫 2 倍大再縮回來（反鋸齒）。
"""
import json
import math
import os
import sys

from PIL import Image, ImageDraw, ImageFont

S = 2                      # 先畫 2 倍大再縮回來
FONT_DIRS = [
    os.path.join(os.environ.get('WINDIR', r'C:\Windows'), 'Fonts'),
    os.path.join(os.environ.get('LOCALAPPDATA', ''), 'Microsoft', 'Windows', 'Fonts'),
]
FIXTURES = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'test', 'fixtures')


def font_file(name):
    tried = []
    for d in FONT_DIRS:
        p = os.path.join(d, name)
        tried.append(p)
        if os.path.isfile(p):
            return p
    sys.stderr.write('找不到字型檔 %s（找過：%s）；這支腳本只用這個字型，不改用別的\n' % (name, '、'.join(tried)))
    sys.exit(3)


NOTO = None


def font(weight, size):
    f = ImageFont.truetype(NOTO, int(round(size * S)))
    f.set_variation_by_axes([weight])
    return f


class Canvas:
    """2 倍大的灰階畫布；座標一律用 1x（浮點可），畫的時候乘 S。"""

    def __init__(self, w, h, bg=255):
        self.w, self.h = w, h
        self.im = Image.new('L', (w * S, h * S), bg)
        self.d = ImageDraw.Draw(self.im)

    def r(self, box):
        return [v * S for v in box]

    def rect(self, box, fill=None, outline=None, width=0):
        self.d.rectangle(self.r(box), fill=fill, outline=outline, width=int(round(width * S)))

    def rrect(self, box, rad, fill=None, outline=None, width=0):
        self.d.rounded_rectangle(self.r(box), radius=rad * S, fill=fill, outline=outline, width=int(round(width * S)))

    def ellipse(self, box, fill=None, outline=None, width=0):
        self.d.ellipse(self.r(box), fill=fill, outline=outline, width=int(round(width * S)))

    def line(self, pts, fill=0, width=1):
        self.d.line([(x * S, y * S) for x, y in pts], fill=fill, width=int(round(width * S)))

    def poly(self, pts, fill=None, outline=None):
        self.d.polygon([(x * S, y * S) for x, y in pts], fill=fill, outline=outline)

    def text(self, left, top, s, f, fill=0):
        """字形的左上角對齊 (left, top)（1x）；回字形範圍（1x：左、上、右、下）。"""
        l, t, r, b = self.d.textbbox((0, 0), s, font=f)
        self.d.text((left * S - l, top * S - t), s, font=f, fill=fill)
        return (left, top, left + (r - l) / S, top + (b - t) / S)

    def ctext(self, cx, cy, s, f, fill=0):
        """字形中心對齊 (cx, cy)。"""
        l, t, r, b = self.d.textbbox((0, 0), s, font=f)
        w, h = (r - l) / S, (b - t) / S
        return self.text(cx - w / 2, cy - h / 2, s, f, fill)

    def tsize(self, s, f):
        l, t, r, b = self.d.textbbox((0, 0), s, font=f)
        return (r - l) / S, (b - t) / S

    def tone(self, box, step=4, rad=1.0, val=150):
        # 網點：固定間距的小點（縮小後是中間灰的點狀底，和網頁上顯示的網點一樣不是純黑）
        x1, y1, x2, y2 = box
        y, row = y1 + step / 2, 0
        while y < y2:
            x = x1 + step / 2 + (step / 2 if row % 2 else 0)
            while x < x2:
                self.d.ellipse([(x - rad) * S, (y - rad) * S, (x + rad) * S, (y + rad) * S], fill=val)
                x += step
            y += step
            row += 1

    def hatch(self, box, gap=7, width=1, val=0):
        # 斜線排線（陰影）
        x1, y1, x2, y2 = box
        k = -(y2 - y1)
        while k < (x2 - x1):
            a = (x1 + max(0, k), y1 + max(0, -k))
            b = (x1 + min(x2 - x1, k + (y2 - y1)), y1 + min(y2 - y1, (x2 - x1) - k))
            self.line([a, b], val, width)
            k += gap

    def save(self, path):
        im = self.im.resize((self.w, self.h), Image.LANCZOS)
        im.save(path, optimize=True)
        return im


def union(boxes):
    boxes = [b for b in boxes if b]
    return [int(math.floor(min(b[0] for b in boxes))), int(math.floor(min(b[1] for b in boxes))),
            int(math.ceil(max(b[2] for b in boxes))), int(math.ceil(max(b[3] for b in boxes)))]


# ---------------------------------------------------------------------------
# 漫畫的零件
# ---------------------------------------------------------------------------

def vtext(c, cols, x_right, y_top, size, ruby=None, weight=700, pitch=1.08, colgap=1.35):
    """直書：cols＝每欄的字串（由右而左）；ruby＝{(欄, 字的位置): '注音'}，注音畫在那個字的右邊。回字區範圍。"""
    f = font(weight, size)
    fr = font(500, size * 0.45)
    boxes = []
    for ci, col in enumerate(cols):
        cx = x_right - size / 2 - ci * size * colgap
        for k, ch in enumerate(col):
            cy = y_top + size / 2 + k * size * pitch
            boxes.append(c.ctext(cx, cy, ch, f))
            if ruby and (ci, k) in ruby:
                rs = ruby[(ci, k)]
                rsz = size * 0.45
                for j, rc in enumerate(rs):
                    boxes.append(c.ctext(cx + size * 0.5 + rsz * 0.65, cy - size * 0.35 + j * rsz * 1.05, rc, fr))
    return union(boxes)


def vtext_size(cols, size, pitch=1.08, colgap=1.35):
    n = max(len(s) for s in cols)
    return size + (len(cols) - 1) * size * colgap, n * size * pitch


def bubble(c, cx, cy, rx, ry, cols, size, tail=None, ruby=None, lw=2.0):
    """白色橢圓泡＋黑框＋尾巴，直書文字置中。回 {box（字區）, bubble（泡的外框）}。"""
    # 尾巴：先畫黑色三角形（底邊兩點在橢圓上），再畫橢圓（白底黑框），最後用縮小的白色三角形擦掉開口的框線、
    #   填白尾巴內部——白三角形整個在黑三角形與橢圓裡面，泡的白底不會從尾巴漏到外面（泡是封閉的）
    if tail:
        tx, ty = tail
        t = math.atan2((ty - cy) / ry, (tx - cx) / rx)

        def E(a, k=1.0):
            return (cx + k * rx * math.cos(a), cy + k * ry * math.sin(a))
        b1, b2 = E(t + 0.22), E(t - 0.22)
        c.poly([b1, (tx, ty), b2], fill=0)
        g = ((b1[0] + b2[0] + tx) / 3, (b1[1] + b2[1] + ty) / 3)
        wt = (g[0] + 0.7 * (tx - g[0]), g[1] + 0.7 * (ty - g[1]))
    c.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=255, outline=0, width=lw)
    if tail:
        c.poly([E(t + 0.15, 0.9), wt, E(t - 0.15, 0.9)], fill=255)
    # 有注音的泡欄距放寬（注音排在每欄右邊、夾在兩欄之間，照一般漫畫的排法留出位置）
    gap = 1.8 if ruby else 1.35
    w, h = vtext_size(cols, size, colgap=gap)
    tb = vtext(c, cols, cx + w / 2, cy - h / 2, size, ruby=ruby, colgap=gap)
    return {'box': tb, 'bubble': [int(cx - rx), int(cy - ry), int(math.ceil(cx + rx)), int(math.ceil(cy + ry))],
            'font': int(round(size)), 'text': ''.join(cols)}


def double_bubble(c, e1, e2, cols1, cols2, size, lw=2.0):
    """雙瓣泡：兩個重疊的橢圓，外框連成一個、裡面是同一片白底；兩瓣各一段直書。"""
    for (cx, cy, rx, ry) in (e1, e2):
        c.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=0)
    for (cx, cy, rx, ry) in (e1, e2):
        c.ellipse([cx - rx + lw, cy - ry + lw, cx + rx - lw, cy + ry - lw], fill=255)
    out = []
    for (cx, cy, rx, ry), cols in ((e1, cols1), (e2, cols2)):
        w, h = vtext_size(cols, size)
        out.append({'box': vtext(c, cols, cx + w / 2, cy - h / 2, size), 'kind': 'bubble',
                    'font': int(round(size)), 'text': ''.join(cols),
                    'bubble': union([[e1[0] - e1[2], e1[1] - e1[3], e1[0] + e1[2], e1[1] + e1[3]],
                                     [e2[0] - e2[2], e2[1] - e2[3], e2[0] + e2[2], e2[1] + e2[3]]])})
    return out


def narration(c, box, cols, size):
    """方框旁白：白底黑框的長方形，直書文字貼右上。"""
    c.rect(box, fill=255, outline=0, width=2)
    tb = vtext(c, cols, box[2] - size * 0.6, box[1] + size * 0.6, size, weight=500)
    return {'box': tb, 'bubble': [int(v) for v in box], 'kind': 'narration', 'font': int(round(size)), 'text': ''.join(cols)}


def sfx(c, x, y, chars, sizes, offs):
    """沒框的大字擬聲：每個字大小、左右位置都不一樣（排得不整齊），由上往下。"""
    boxes = []
    for ch, sz, (dx, dy) in zip(chars, sizes, offs):
        f = font(900, sz)
        boxes.append(c.text(x + dx, y + dy, ch, f))
        y += sz * 0.95
    return union(boxes)


def figure(c, cx, cy, s):
    """簡單的人物：頭（圓）、頭髮（黑塊＋排線）、身體輪廓。"""
    c.ellipse([cx - s, cy - s, cx + s, cy + s * 1.1], fill=255, outline=0, width=2.5)
    c.poly([(cx - s * 1.05, cy - s * 0.1), (cx - s * 0.6, cy - s * 1.15), (cx + s * 0.7, cy - s * 1.1),
            (cx + s * 1.05, cy - s * 0.05), (cx + s * 0.4, cy - s * 0.55), (cx - s * 0.3, cy - s * 0.5)], fill=0)
    c.ellipse([cx - s * 0.45, cy + s * 0.1, cx - s * 0.2, cy + s * 0.35], fill=0)
    c.ellipse([cx + s * 0.2, cy + s * 0.1, cx + s * 0.45, cy + s * 0.35], fill=0)
    c.line([(cx - s * 0.15, cy + s * 0.7), (cx + s * 0.15, cy + s * 0.7)], 0, 2)
    c.line([(cx - s * 0.5, cy + s * 1.05), (cx - s * 1.6, cy + s * 2.6)], 0, 3)
    c.line([(cx + s * 0.5, cy + s * 1.05), (cx + s * 1.6, cy + s * 2.6)], 0, 3)
    c.hatch([cx - s * 1.5, cy + s * 1.9, cx + s * 1.5, cy + s * 2.5], gap=6, width=1.2)


def panel(c, box, tone=None):
    if tone:
        c.tone([box[0] + tone[0], box[1] + tone[1], box[0] + tone[2], box[1] + tone[3]])
    c.rect(box, outline=0, width=3)


# ---------------------------------------------------------------------------
# 正樣本
# ---------------------------------------------------------------------------

def page_a(c, ox, oy, k):
    """版面 A（760×1100 的 k 倍，放在 (ox, oy)）：4 格；回 regions、sfx。"""
    def P(x, y):
        return ox + x * k, oy + y * k
    regs, sfxs = [], []
    # 畫格
    panel(c, [*P(30, 30), *P(730, 380)], tone=(0, 0, 700 * k, 120 * k))
    panel(c, [*P(30, 395), *P(360, 760)])
    panel(c, [*P(375, 395), *P(730, 760)], tone=(0, 200 * k, 355 * k, 365 * k))
    panel(c, [*P(30, 775), *P(730, 1070)])
    figure(c, *P(400, 225), 55 * k)
    figure(c, *P(200, 600), 45 * k)
    figure(c, *P(560, 900), 50 * k)
    c.hatch([*P(390, 410), *P(470, 560)], gap=5 * k, width=1)
    # 第 1 格：泡（直書＋注音）、雙瓣泡
    b = bubble(c, *P(620, 200), 70 * k, 120 * k, ['今日はもう', '帰ろうか'], 22 * k, tail=P(520, 290),
               ruby={(0, 0): 'きょう', (1, 0): 'かえ'})
    regs.append(dict(b, kind='bubble'))
    regs += double_bubble(c, (*P(165, 150), 70 * k, 95 * k), (*P(260, 255), 62 * k, 80 * k),
                          ['待って', 'くれよ'], ['すぐ行く'], 21 * k)
    # 第 2 格：方框旁白
    regs.append(narration(c, [*P(285, 405), *P(350, 620)], ['その夜の', 'できごと'], 20 * k))
    # 第 3 格：泡（三欄）
    b = bubble(c, *P(560, 520), 80 * k, 105 * k, ['本当に', 'それで', 'いいの'], 21 * k, tail=P(480, 640))
    regs.append(dict(b, kind='bubble'))
    # 第 4 格：沒框的大字擬聲（白底上、大小位置不齊）、短句的泡
    sfxs.append({'box': sfx(c, *P(110, 800), ['ド', 'カ', 'ン'], [75 * k, 100 * k, 62 * k], [(0, 0), (34 * k, 6 * k), (-14 * k, 10 * k)])})
    b = bubble(c, *P(380, 880), 48 * k, 70 * k, ['えっ', '誰'], 22 * k, tail=P(470, 940))
    regs.append(dict(b, kind='bubble'))
    return regs, sfxs


def page_b(c, ox, oy, k):
    """版面 B：上下兩格、三個泡、一段方框旁白。"""
    def P(x, y):
        return ox + x * k, oy + y * k
    regs = []
    panel(c, [*P(30, 30), *P(730, 560)], tone=(0, 330 * k, 700 * k, 530 * k))
    panel(c, [*P(30, 575), *P(730, 1070)], tone=(420 * k, 0, 700 * k, 495 * k))
    figure(c, *P(250, 330), 70 * k)
    figure(c, *P(330, 830), 60 * k)
    b = bubble(c, *P(560, 200), 85 * k, 130 * k, ['ここから先は', '一人で', '行くんだ'], 23 * k, tail=P(420, 300))
    regs.append(dict(b, kind='bubble'))
    regs.append(narration(c, [*P(40, 40), *P(110, 260)], ['三年後', '春'], 22 * k))
    b = bubble(c, *P(600, 760), 70 * k, 110 * k, ['分かって', 'いるさ'], 22 * k, tail=P(450, 860))
    regs.append(dict(b, kind='bubble'))
    b = bubble(c, *P(130, 920), 62 * k, 95 * k, ['また', '会おう'], 22 * k, tail=P(250, 900))
    regs.append(dict(b, kind='bubble'))
    return regs, []


def page_single(c):
    regs = []
    panel(c, [30, 30, 730, 1070], tone=(0, 0, 700, 380))
    figure(c, 380, 600, 120)
    c.hatch([60, 850, 700, 1040], gap=6, width=1.3)
    b = bubble(c, 610, 170, 55, 85, ['よし'], 24, tail=(500, 260))
    regs.append(dict(b, kind='bubble'))
    return regs, []


def write_truth(path, w, h, regs, sfxs, extra=None):
    d = {'width': w, 'height': h,
         'regions': [{'box': r['box'], 'dir': 'v', 'kind': r['kind'], 'bubble': r['bubble'], 'font': r['font'], 'text': r['text']}
                     for r in regs],
         'sfx': [{'box': s['box']} for s in sfxs]}
    if extra:
        d.update(extra)
    # 一個框一行（好讀、diff 好看）
    lines = ['{']
    for k, v in d.items():
        if isinstance(v, list) and v and isinstance(v[0], dict):
            lines.append(' %s: [' % json.dumps(k))
            lines.append(',\n'.join('  ' + json.dumps(x, ensure_ascii=False) for x in v))
            lines.append(' ],')
        else:
            lines.append(' %s: %s,' % (json.dumps(k), json.dumps(v, ensure_ascii=False)))
    lines[-1] = lines[-1].rstrip(',')
    lines.append('}')
    with open(path, 'w', encoding='utf-8', newline='\n') as fp:
        fp.write('\n'.join(lines) + '\n')


def gen_pos(name, out):
    if name == 'page':
        c = Canvas(760, 1100)
        regs, sfxs = page_a(c, 0, 0, 1.0)
        extra = None
    elif name == 'small':
        k = 548 / 760
        c = Canvas(548, 794)
        regs, sfxs = page_a(c, 0, 0, k)
        extra = None
    elif name == 'single':
        c = Canvas(760, 1100)
        regs, sfxs = page_single(c)
        extra = None
    elif name == 'spread':
        # 左頁＝版面 B、右頁＝版面 A（縮成 0.8 倍），中間留 40px 白色中縫
        k = 0.8
        pw, ph = int(760 * k), int(1100 * k)
        c = Canvas(pw * 2 + 40, ph)
        rb, sb = page_b(c, 0, 0, k)
        ra, sa = page_a(c, pw + 40, 0, k)
        regs, sfxs = ra + rb, sa + sb
        extra = {'gutter': [pw, pw + 40]}
    else:
        raise KeyError(name)
    png = os.path.join(out, 'manga-%s.png' % name)
    c.save(png)
    write_truth(os.path.join(out, 'manga-%s.truth.json' % name), c.w, c.h, regs, sfxs, extra)
    return png


# ---------------------------------------------------------------------------
# 負樣本（灰階、不是漫畫）
# ---------------------------------------------------------------------------

PARA = ('この資料では新しい仕組みの使い方を説明します。最初に設定画面を開き、必要な項目を入力してください。'
        '入力が終わったら保存を押すと、次の画面に進みます。うまく動かないときは、もう一度最初からやり直してください。')


def wrap(s, n):
    return [s[i:i + n] for i in range(0, len(s), n)]


def photo(c, box):
    """灰階「照片」：上亮下暗的漸層天空、深色的建築剪影與樹（有大片深色像素，像真的照片一樣不是字）。"""
    x1, y1, x2, y2 = box
    for k in range(int(y2 - y1)):
        v = int(225 - 120 * k / (y2 - y1))
        c.line([(x1, y1 + k), (x2, y1 + k)], v, 1.2)
    for k, (bx, bw, bh, v) in enumerate([(0.05, 0.18, 0.55, 70), (0.25, 0.12, 0.35, 95), (0.4, 0.22, 0.7, 55),
                                         (0.66, 0.1, 0.45, 85), (0.8, 0.16, 0.6, 65)]):
        X1 = x1 + bx * (x2 - x1)
        c.rect([X1, y2 - bh * (y2 - y1), X1 + bw * (x2 - x1), y2], fill=v)
        for wy in range(int(y2 - bh * (y2 - y1) + 15), int(y2 - 20), 28):
            for wx in range(int(X1 + 10), int(X1 + bw * (x2 - x1) - 15), 24):
                c.rect([wx, wy, wx + 10, wy + 14], fill=180)
    for tx in (0.15, 0.55, 0.9):
        X = x1 + tx * (x2 - x1)
        c.ellipse([X - 45, y2 - 170, X + 45, y2 - 60], fill=40)
        c.rect([X - 6, y2 - 70, X + 6, y2], fill=30)


def gen_neg(name, out):
    if name == 'doc':
        c = Canvas(1000, 1300)
        c.text(80, 70, '新しい仕組みの使い方', font(700, 34))
        c.line([(80, 130), (920, 130)], 0, 2)
        y = 170
        for p in range(3):
            for ln in wrap(PARA, 44):
                c.text(80, y, ln, font(400, 19))
                y += 34
            y += 26
        c.rect([80, y, 920, y + 150], fill=235, outline=150, width=1.5)
        for k, ln in enumerate(wrap(PARA[:80], 40)):
            c.text(110, y + 25 + k * 34, ln, font(400, 19), fill=60)
        y += 190
        for ln in wrap(PARA, 44)[:4]:
            c.text(80, y, ln, font(400, 19))
            y += 34
    elif name == 'novel':
        c = Canvas(1000, 1300)
        text = (PARA * 8)
        n = 46
        cols = wrap(text, n)[:24]
        f = font(400, 22)
        for ci, col in enumerate(cols):
            cx = 930 - ci * 36
            for k, ch in enumerate(col):
                c.ctext(cx, 80 + k * 25, ch, f)
        c.ctext(500, 1260, '― 12 ―', font(400, 16))
    elif name == 'table':
        c = Canvas(1100, 800)
        c.text(60, 40, '月ごとの利用状況', font(700, 28))
        xs = [60, 260, 460, 660, 860, 1040]
        ys = [110 + 52 * k for k in range(12)]
        c.rect([xs[0], ys[0], xs[-1], ys[1]], fill=210)
        for x in xs:
            c.line([(x, ys[0]), (x, ys[-1])], 0, 1.5)
        for y in ys:
            c.line([(xs[0], y), (xs[-1], y)], 0, 1.5)
        head = ['項目', '一月', '二月', '三月', '合計']
        for k, h in enumerate(head):
            c.ctext((xs[k] + xs[k + 1]) / 2, (ys[0] + ys[1]) / 2, h, font(700, 20))
        rows = ['利用者数', '新規登録', '問い合わせ', '解約', '平均時間', '有料会員', '無料会員', '返金', '障害件数', '満足度']
        for r, name_ in enumerate(rows):
            yc = (ys[r + 1] + ys[r + 2]) / 2
            c.ctext((xs[0] + xs[1]) / 2, yc, name_, font(400, 19))
            for k in range(1, 5):
                c.ctext((xs[k] + xs[k + 1]) / 2, yc, str(1200 + r * 37 + k * 113), font(400, 19))
    elif name == 'flow':
        c = Canvas(1100, 1000)
        nodes = [((550, 90), 'ellipse', '開始'), ((550, 250), 'rrect', '申し込みを受け付ける'),
                 ((550, 420), 'diamond', '書類はそろっている'), ((250, 600), 'rrect', '不足分を連絡する'),
                 ((850, 600), 'rrect', '審査に回す'), ((850, 780), 'ellipse', '結果を通知'), ((250, 780), 'rrect', '再提出を待つ')]
        for (a, b) in [(0, 1), (1, 2), (2, 3), (2, 4), (4, 5), (3, 6)]:
            (x1, y1), (x2, y2) = nodes[a][0], nodes[b][0]
            c.line([(x1, y1 + 45), (x2, y2 - 45)], 0, 2)
            c.poly([(x2 - 8, y2 - 60), (x2 + 8, y2 - 60), (x2, y2 - 45)], fill=0)
        for (x, y), kind, label in nodes:
            f = font(500, 21)
            w, h = c.tsize(label, f)
            if kind == 'ellipse':
                c.ellipse([x - w / 2 - 50, y - 42, x + w / 2 + 50, y + 42], fill=255, outline=0, width=2)
            elif kind == 'rrect':
                c.rrect([x - w / 2 - 30, y - 40, x + w / 2 + 30, y + 40], 18, fill=255, outline=0, width=2)
            else:
                c.poly([(x, y - 60), (x + w / 2 + 60, y), (x, y + 60), (x - w / 2 - 60, y)], fill=255, outline=0)
            c.ctext(x, y, label, f)
        c.text(330, 500, 'いいえ', font(400, 17))
        c.text(720, 500, 'はい', font(400, 17))
    elif name == 'chat':
        c = Canvas(640, 1200, bg=245)
        c.rect([0, 0, 640, 90], fill=225)
        c.text(250, 30, 'グループ', font(700, 24))
        msgs = [(0, 'おはよう、今日の集合は何時だっけ'), (1, '十時に駅の改札前だよ'), (0, '了解、少し遅れるかも'),
                (1, '大丈夫、先にお店に入っておくね'), (0, 'ありがとう、着いたら連絡する'), (1, '気をつけて来てね'),
                (0, '電車が止まってるみたい'), (1, 'じゃあ十一時にしようか')]
        y = 120
        for who, m in msgs:
            f = font(400, 20)
            lines = wrap(m, 12)
            h = 30 * len(lines) + 24
            w = max(c.tsize(l, f)[0] for l in lines) + 36
            if who == 0:
                c.ellipse([20, y, 70, y + 50], fill=170)
                c.rrect([86, y, 86 + w, y + h], 20, fill=255, outline=200, width=1)
                for k, l in enumerate(lines):
                    c.text(104, y + 14 + k * 30, l, f)
                c.text(92 + w, y + h - 18, '10:%02d' % (y % 60), font(400, 13), fill=120)
            else:
                c.rrect([620 - w, y, 620, y + h], 20, fill=215)
                for k, l in enumerate(lines):
                    c.text(638 - w, y + 14 + k * 30, l, f)
                c.text(560 - w, y + h - 18, '既読', font(400, 13), fill=120)
            y += h + 28
    elif name == 'article':
        # 直式的新聞頁：標題、一張深色的灰階照片、橫書段落（字只佔墨水的一小部分）
        c = Canvas(900, 1400)
        c.text(60, 50, '駅前の広場が新しくなりました', font(700, 36))
        c.text(60, 115, '地域ニュース　十二月十日', font(400, 16), fill=110)
        photo(c, [60, 160, 840, 700])
        c.text(60, 715, '新しくなった広場の様子', font(400, 15), fill=90)
        y = 770
        for ln in (wrap(PARA, 38) * 3)[:16]:
            c.text(60, y, ln, font(400, 19))
            y += 36
    elif name == 'poster':
        # 直式的灰階照片＋下方白邊一行橫書說明（幾乎全是畫面、字很少、沒有直書）
        c = Canvas(800, 1200)
        photo(c, [0, 0, 800, 1040])
        c.text(60, 1090, '冬の駅前　夕方の風景', font(500, 26))
        c.text(60, 1140, '撮影　山田', font(400, 18), fill=90)
    elif name == 'lnovel':
        # 直書小說的插圖頁：上半是灰階插圖（人物、排線、網點），下半是直書本文
        c = Canvas(1000, 1400)
        c.tone([60, 60, 940, 640])
        c.hatch([60, 60, 400, 640], gap=5, width=1.2)
        figure(c, 600, 300, 110)
        c.rect([60, 60, 940, 640], outline=0, width=2)
        f = font(400, 22)
        for ci, col in enumerate(wrap(PARA * 3, 28)[:24]):
            cx = 930 - ci * 36
            for k, ch in enumerate(col):
                c.ctext(cx, 690 + k * 25, ch, f)
    elif name == 'slide':
        c = Canvas(1280, 720)
        c.rect([0, 0, 1280, 110], fill=60)
        c.text(60, 32, '今期の振り返り', font(700, 40), fill=255)
        pts = ['利用者は前の期より二割増えた', '問い合わせの半分は設定画面', '来期は案内の文章を見直す']
        for k, p in enumerate(pts):
            c.ellipse([70, 182 + k * 80, 84, 196 + k * 80], fill=0)
            c.text(100, 175 + k * 80, p, font(500, 26))
        c.line([(760, 600), (1220, 600)], 0, 2)
        c.line([(760, 600), (760, 180)], 0, 2)
        for k, v in enumerate([180, 260, 220, 340]):
            c.rect([800 + k * 100, 600 - v, 860 + k * 100, 600], fill=90 + k * 30)
            c.ctext(830 + k * 100, 625, '第%d期' % (k + 1), font(400, 17))
    else:
        raise KeyError(name)
    png = os.path.join(out, 'neg-%s.png' % name)
    c.save(png)
    return png


POS = ['page', 'single', 'spread', 'small']
NEG = ['doc', 'novel', 'table', 'flow', 'chat', 'slide', 'article', 'poster', 'lnovel']


def main():
    global NOTO
    if len(sys.argv) < 2:
        sys.exit('用法：gen-fixture-manga.py <名稱|pos|neg|all> [輸出資料夾]')
    what = sys.argv[1]
    out = sys.argv[2] if len(sys.argv) > 2 else None
    names = POS + NEG if what == 'all' else POS if what == 'pos' else NEG if what == 'neg' else [what]
    for n in names:
        if n not in POS and n not in NEG:
            sys.exit('不認得的名稱：%s' % n)
    if any(n in NEG for n in names) and not out:
        sys.exit('負樣本要給輸出資料夾（不寫進 repo）')
    NOTO = font_file('NotoSansJP-VF.ttf')
    out = out or FIXTURES
    os.makedirs(out, exist_ok=True)
    for n in names:
        p = gen_pos(n, out) if n in POS else gen_neg(n, out)
        print(os.path.basename(p), os.path.getsize(p))


if __name__ == '__main__':
    main()
