# Yakuru 譯圖產生器：一次性執行（每次請求由 image-render.js 啟動一次）。
#
# 協定：stdin 一行 JSON {imageBase64, mediaType, width, height, blocks:[{box,dir,src,dst}], keep?:[{box,dir}], targetLang}
#       keep＝純保護框（原文＝譯文的同文塊、伺服器截斷的塊）：不擦不寫，別塊也不擦進來（當成跳過的塊）。
#       stdout 一行 JSON（只有 ASCII）：成功 {ok:true, mediaType, base64, width, height, stats}；
#       失敗 {ok:false, code, reason}。code：IMAGE_TOO_LARGE｜IMAGE_UNSUPPORTED｜RENDER_UNAVAILABLE｜RENDER_FAILED。
# 規則：只用 numpy、cv2、PIL；不連網、不寫檔（只讀系統字型）；stdout／stderr 不印圖、原文、譯文、例外訊息
#      （reason 只放固定短標記或例外類別名）。
#
# 做法（plans/imt-lite-image-render.md 步驟 A 與審查後修訂 4、5）：
#   先規劃再畫——全部從未修改的原圖取樣，算出每塊的擦除區 E 與文字區 T；再統一擦除（花背景先 inpaint，
#   單色底再整塊填底色），最後統一寫字（後一塊不會擦掉前一塊的譯文）。
#   單色底：E 從外擴框開始，旁邊一列／一行還有字形像素就往外長（不進別塊的擦除區），Claude 的框偏小也擦得乾淨。
#   排版：橫排二分搜尋最大字級（避頭點、防孤字）；放不下 → 往下（再往上）擴到不碰別塊；仍放不下 → 9px＋截斷「…」。
#   直排只在 dir=v、框夠瘦長、目標語是中日韓時；放不下改橫排。
#   RGBA：只在擦除區與文字區寫入不透明像素，其餘 alpha 不動（底是透明的塊改成把字形像素清成透明）。

import base64
import io
import json
import math
import os
import sys
import unicodedata


def emit(obj):
    data = (json.dumps(obj, ensure_ascii=True, separators=(',', ':')) + '\n').encode('ascii')
    sys.stdout.buffer.write(data)
    sys.stdout.buffer.flush()


def fail(code, reason):
    emit({'ok': False, 'code': code, 'reason': reason})


try:
    import numpy as np
    import cv2
    from PIL import Image, ImageDraw, ImageFont
except Exception:  # 直譯器裡缺套件：當成「不能產生譯圖」
    fail('RENDER_UNAVAILABLE', 'import')
    sys.exit(0)

MAX_INPUT_BYTES = 24 * 1024 * 1024
MAX_PIXELS = 12000000
MAX_SIDE = 4096
MAX_LONG_WIDTH = 1456
MAX_LONG_HEIGHT = 13000
BUSY_NEAR = 90          # 花底：和字色差（三色差的和）在這以內算同一色
BUSY_MIN_SCORE = 0.25   # 花底：低於這個分數當成分不出字色
BUSY_MIN_FLAT = 0.26    # 花底：筆畫裡和字色幾乎同色的像素少於這個比例，是柔邊陰影不是字
BUSY_MIN_CONTRAST = 2.2 # 花底：字和底的對比低於這個算看不清楚
MAX_BLOCKS = 200        # 同 image.js 的 MAX_BLOCKS（密集圖約 150 塊；伺服器先截斷，不會送超過的）
MAX_KEEP = 400          # 純保護框（同文塊、截斷塊）上限，同 image.js 的 MAX_KEEP
MAX_DST_CHARS = 2000
MAX_OUT_BASE64 = 12 * 1024 * 1024
SUPPORTED_FORMATS = {'PNG', 'JPEG', 'GIF', 'WEBP'}
CJK_LANGS = {'zh-TW', 'zh-CN', 'ja', 'ko'}

MIN_FONT = 10           # 二分搜尋的下限
LAST_FONT = 9           # 擴框仍放不下時的字級（再放不下就截斷）
LINE_GAP = 1.18         # 行距（字級的倍數）
COL_GAP = 1.2           # 直排欄距
SPREAD_SOLID = 18       # 外圈平均絕對差小於此值＝單色底
TEXT_DIFF = 60          # 與底色差（三色版絕對差和）大於此值＝字形像素
EXPAND_MAX = 2.5        # 擴框最多到原框高的倍數

FONT_DIR = os.path.join(os.environ.get('WINDIR') or r'C:\Windows', 'Fonts')
FONTS = {
    'zh-TW': ('msjh.ttc', 'msjhbd.ttc'),
    'zh-CN': ('msyh.ttc', 'msyhbd.ttc'),
    'ja': ('YuGothM.ttc', 'YuGothB.ttc'),
    'ko': ('malgun.ttf', 'malgunbd.ttf'),
    'latin': ('segoeui.ttf', 'segoeuib.ttf'),
    'cjk': ('msjh.ttc', 'msjhbd.ttc'),
    'hangul': ('malgun.ttf', 'malgunbd.ttf'),
}

# 不放行首（避頭點）與不放行尾的字
NO_START = set('。．，、！？：；」』）】〕〉》｝〙〗,.!?:;)]}…‥ー～・ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ々%％')
NO_END = set('「『（【〔〈《｛〘〖([{“‘')
# 直排時換成直排字形（字型裡有才換）
VERTICAL_FORMS = {
    'ー': '丨', '—': '︱', '－': '︱', '…': '︙', '‥': '︰', '「': '﹁', '」': '﹂', '『': '﹃', '』': '﹄',
    '（': '︵', '）': '︶', '(': '︵', ')': '︶', '【': '︻', '】': '︼', '〈': '︿', '〉': '﹀', '《': '︽', '》': '︾',
    '〔': '︹', '〕': '︺', '｛': '︷', '｝': '︸', '、': '︑', '。': '︒', '，': '︐', '：': '︓', '；': '︔',
    '～': '≀', '~': '≀',
}


class RenderError(Exception):
    def __init__(self, code, reason):
        super().__init__(reason)
        self.code = code
        self.reason = reason


# ---------------------------------------------------------------------------
# 字元與字型
# ---------------------------------------------------------------------------

def is_hangul(ch):
    o = ord(ch)
    return 0xAC00 <= o <= 0xD7AF or 0x1100 <= o <= 0x11FF or 0x3130 <= o <= 0x318F


def is_cjk(ch):
    o = ord(ch)
    return (0x2E80 <= o <= 0x9FFF or 0xF900 <= o <= 0xFAFF or 0xFE10 <= o <= 0xFE4F
            or 0xFF00 <= o <= 0xFFEF or 0x20000 <= o <= 0x3FFFF or is_hangul(ch))


_font_cache = {}
_glyph_cache = {}
stats_font_fallback = [0]


def font_path_for(lang, text, bold):
    key = lang if lang in FONTS else 'latin'
    if key == 'latin' and any(is_hangul(c) for c in text):
        key = 'hangul'
    elif key == 'latin' and any(is_cjk(c) for c in text):
        key = 'cjk'
    elif key in ('zh-TW', 'zh-CN', 'ja') and any(is_hangul(c) for c in text):
        key = 'hangul'
    names = FONTS[key]
    for name in ((names[1], names[0]) if bold else (names[0],)) + FONTS['cjk']:
        p = os.path.join(FONT_DIR, name)
        if os.path.isfile(p):
            return p
    return None


def raw_font(path, size):
    size = max(1, int(round(size)))
    k = (path, size)
    f = _font_cache.get(k)
    if f is None:
        if path is None:
            stats_font_fallback[0] += 1
            f = ImageFont.load_default(size=size)
        else:
            f = ImageFont.truetype(path, size, index=0)
        _font_cache[k] = f
    return f


# 主字型缺字時依序找的字型（例如微軟正黑沒有 ♪）；全都沒有就換成相近的字，再沒有就畫「〓」（不畫豆腐方框）。
# 整段譯文都畫不出來時，那一塊保留原文不擦（見 layout_blocks）
MISSING_MARK = '〓'
GLYPH_FALLBACKS = ('YuGothM.ttc', 'seguisym.ttf', 'msjh.ttc', 'msyh.ttc', 'malgun.ttf', 'segoeui.ttf', 'seguiemj.ttf')
# 有意義的替代（畫得出來就算這個字畫得出來）；不在表裡、或替代也畫不出來的才用「〓」佔位
GLYPH_SUBSTITUTES = {'～': '~', '〜': '~', '‥': '..', '…': '...', '★': '*', '☆': '*', '♪': '*', '♫': '*', '♥': '*', '♡': '*'}
stats_glyph = {'fallback': 0, 'missing': 0, 'substituted': 0}


def glyph_plan(font, ch):
    """一個字怎麼畫：('font', 字型)｜('sub', 替代字串)｜('missing', None)。font 要有 font_for(ch)。"""
    f = font.font_for(ch)
    if f is not None:
        return 'font', f
    sub = GLYPH_SUBSTITUTES.get(ch)
    if sub and all(font.font_for(c) is not None for c in sub):
        return 'sub', sub
    return 'missing', None


def renderability(text, font):
    """整段譯文畫不畫得出來：'full'（每個字都有字型或有意義的替代）｜'partial'（有字要用〓佔位）｜
    'none'（一個字都畫不出來；只靠〓佔位不算畫得出來）。空白不算。"""
    kinds = [glyph_plan(font, c)[0] for c in text if not c.isspace()]
    if not kinds:
        return 'none'
    missing = kinds.count('missing')
    if missing == len(kinds):
        return 'none'
    return 'partial' if missing else 'full'


class TextFont:
    """主字型＋逐字退回的字型組。介面和 PIL 字型相近（size、getlength），畫字用 draw()。"""

    def __init__(self, path, size):
        self.path = path
        self.primary = raw_font(path, size)
        self.size = self.primary.size
        self._chain = None

    def chain(self):
        if self._chain is None:
            self._chain = []
            for name in GLYPH_FALLBACKS:
                p = os.path.join(FONT_DIR, name)
                if p != self.path and os.path.isfile(p):
                    try:
                        self._chain.append(raw_font(p, self.size))
                    except Exception:
                        pass
        return self._chain

    def font_for(self, ch):
        if ch.isspace() or has_glyph(self.primary, ch):
            return self.primary
        for f in self.chain():
            if has_glyph(f, ch):
                return f
        return None

    def has(self, ch):
        return self.font_for(ch) is not None

    def runs(self, text, count=False):
        """[(字型, 字串)]：同一字型的連續字併成一段；沒有任何字型有的字換成有意義的替代字，
        再不行用「〓」標出缺字（不留空、不畫豆腐）。"""
        out = []
        for ch in text:
            kind, v = glyph_plan(self, ch)
            if kind == 'font':
                if count and v is not self.primary:
                    stats_glyph['fallback'] += 1
                out.append((v, ch))
                continue
            if count:
                stats_glyph['substituted' if kind == 'sub' else 'missing'] += 1
            for c2 in (v if kind == 'sub' else MISSING_MARK):
                f2 = self.font_for(c2)
                if f2 is not None:
                    out.append((f2, c2))
        merged = []
        for f, s in out:
            if merged and merged[-1][0] is f:
                merged[-1] = (f, merged[-1][1] + s)
            else:
                merged.append((f, s))
        return merged

    def getlength(self, text):
        return sum(f.getlength(s) for f, s in self.runs(text))

    def draw(self, d, xy, text, anchor='lm', count=True, **kw):
        x, y = xy
        runs = self.runs(text, count=count)
        if anchor == 'mm':   # 直排的單一個字
            for f, s in runs:
                d.text((x, y), s, font=f, anchor='mm', **kw)
            return
        for f, s in runs:
            d.text((x, y), s, font=f, anchor='lm', **kw)
            x += f.getlength(s)


def get_font(path, size):
    k = ('text', path, max(1, int(round(size))))
    f = _font_cache.get(k)
    if f is None:
        f = TextFont(path, size)
        _font_cache[k] = f
    return f


def has_glyph(font, ch):
    k = (id(font), ch)
    v = _glyph_cache.get(k)
    if v is None:
        try:
            v = bytes(font.getmask(ch)) != bytes(font.getmask('\uffff'))
        except Exception:
            v = False
        _glyph_cache[k] = v
    return v


# ---------------------------------------------------------------------------
# 換行
# ---------------------------------------------------------------------------

def tokenize(text):
    out = []
    i = 0
    n = len(text)
    while i < n:
        ch = text[i]
        if ch in ' \t\u3000':
            if out and out[-1] != ' ':
                out.append(' ')
            i += 1
        elif is_cjk(ch) or ch in NO_START or ch in NO_END:
            out.append(ch)
            i += 1
        else:
            j = i
            while j < n and not (text[j] in ' \t\u3000' or is_cjk(text[j])):
                j += 1
            out.append(text[i:j])
            i = j
    return out


def line_text(tokens):
    return ''.join(tokens).strip()


def wrap_paragraph(text, font, maxw):
    toks = []
    for t in tokenize(text):
        if len(t) > 1 and t != ' ' and font.getlength(t) > maxw:
            toks.extend(list(t))   # 比一行還長的詞：逐字斷
        else:
            toks.append(t)
    lines = []
    cur = []
    for tok in toks:
        if tok == ' ' and not cur:
            continue
        if not cur or font.getlength(line_text(cur + [tok])) <= maxw:
            cur.append(tok)
            continue
        if tok == ' ':
            lines.append(cur)
            cur = []
            continue
        if tok[0] in NO_START and font.getlength(line_text(cur + [tok])) <= maxw * 1.1:
            cur.append(tok)        # 避頭點：允許上一行超出到 110%
            continue
        carry = []
        while len(cur) > 1 and cur[-1] in NO_END:
            carry.insert(0, cur.pop())  # 開括號不留在行尾
        if tok[0] in NO_START and len(cur) > 1 and cur[-1] != ' ':
            carry.insert(0, cur.pop())  # 擠不進上一行：帶一個字下來，標點不落單在行首
        lines.append(cur)
        cur = carry + [tok]
    if cur:
        lines.append(cur)
    lines = [ln for ln in lines if line_text(ln)]
    # 防孤字：最後一行只有 1 個字 → 併回上一行（放得下 110%）；放不下就從上一行帶一個字下來
    if len(lines) >= 2 and len(line_text(lines[-1])) == 1:
        merged = lines[-2] + lines[-1]
        if font.getlength(line_text(merged)) <= maxw * 1.1:
            lines[-2:] = [merged]
        else:
            prev = lines[-2]
            k = 1
            while k < len(prev) and prev[-k] in NO_START:
                k += 1
            if k < len(prev):
                lines[-2:] = [prev[:-k], prev[-k:] + lines[-1]]
    return [line_text(ln) for ln in lines]


def wrap_text(text, font, maxw):
    out = []
    for para in text.replace('\r', '').split('\n'):
        if para.strip():
            out.extend(wrap_paragraph(para.strip(), font, maxw))
    return out


def block_height(n_lines, size):
    return (n_lines - 1) * size * LINE_GAP + size if n_lines else 0


def try_horizontal(text, fpath, w, h, size):
    font = get_font(fpath, size)
    lines = wrap_text(text, font, w)
    if not lines:
        return None
    widest = max(font.getlength(ln) for ln in lines)
    if block_height(len(lines), size) <= h + 0.5 and widest <= w * 1.1 + 0.5:
        return {'font': font, 'size': font.size, 'lines': lines}
    return None


def fit_one_line(text, fpath, w, h, lo, hi):
    """整段放一行的最大字級（寬可到 110%、高不超過框）；放不下回 None。"""
    line = ' '.join(text.split())
    best = None
    a, b = lo, max(lo, int(hi))
    while a <= b:
        mid = (a + b) // 2
        font = get_font(fpath, mid)
        if font.getlength(line) <= w * 1.1 + 0.5 and mid <= h + 0.5:
            best = {'font': font, 'size': font.size, 'lines': [line]}
            a = mid + 1
        else:
            b = mid - 1
    return best


def fit_horizontal(text, fpath, w, h, lo, hi):
    hi = max(lo, int(hi))
    best = try_horizontal(text, fpath, w, h, lo)
    if best is None:
        return None
    a, b = lo + 1, hi
    while a <= b:
        mid = (a + b) // 2
        r = try_horizontal(text, fpath, w, h, mid)
        if r:
            best = r
            a = mid + 1
        else:
            b = mid - 1
    return best


def vertical_columns(chars, per_col):
    cols = []
    cur = []
    for ch in chars:
        if len(cur) >= per_col:
            if ch in NO_START:
                cur.append(ch)     # 避頭點：掛在上一欄尾
                continue
            cols.append(cur)
            cur = []
        cur.append(ch)
    if cur:
        cols.append(cur)
    return cols


def fit_vertical(text, fpath, w, h, lo, hi):
    chars = [c for c in text.replace('\r', '').replace('\n', '') if c not in ' \t\u3000']
    if not chars:
        return None
    for size in range(max(lo, int(hi)), lo - 1, -1):
        per_col = max(1, int(h // size))
        cols = vertical_columns(chars, per_col)
        if any(len(c) * size > h + size * 0.6 for c in cols):
            continue
        need_w = (len(cols) - 1) * size * COL_GAP + size
        if need_w <= w + 0.5:
            return {'font': get_font(fpath, size), 'size': size, 'cols': cols}
    return None


def truncate_lines(text, font, w, h, size):
    lines = wrap_text(text, font, w)
    max_lines = max(1, int((h - size) // (size * LINE_GAP)) + 1)
    if len(lines) <= max_lines:
        return lines, False
    lines = lines[:max_lines]
    last = lines[-1]
    while last and font.getlength(last + '…') > w * 1.1:
        last = last[:-1]
    lines[-1] = last.rstrip() + '…'
    return lines, True


# ---------------------------------------------------------------------------
# 取樣
# ---------------------------------------------------------------------------

def clamp_rect(r, W, H):
    x1, y1, x2, y2 = r
    x1 = max(0, min(W - 1, int(x1)))
    y1 = max(0, min(H - 1, int(y1)))
    x2 = max(x1 + 1, min(W, int(x2)))
    y2 = max(y1 + 1, min(H, int(y2)))
    return [x1, y1, x2, y2]


def intersects(a, b):
    return a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]


def ring_pixels(rgb, alpha, r, W, H, width=4, exclude=()):
    """r 外面一圈 width 寬的像素；另回四邊各自的像素（上、下、左、右，圖邊那一側是空的）。
    exclude：不算進外圈的矩形（例如框線）。"""
    x1, y1, x2, y2 = r
    X1, Y1, X2, Y2 = max(0, x1 - width), max(0, y1 - width), min(W, x2 + width), min(H, y2 + width)
    m = np.ones((Y2 - Y1, X2 - X1), bool)
    m[(y1 - Y1):(y2 - Y1), (x1 - X1):(x2 - X1)] = False
    for ex in exclude:
        m[max(0, ex[1] - Y1):max(0, ex[3] - Y1), max(0, ex[0] - X1):max(0, ex[2] - X1)] = False
    px = rgb[Y1:Y2, X1:X2][m].astype(np.float32)
    a = alpha[Y1:Y2, X1:X2][m] if alpha is not None else None
    sides = [rgb[Y1:y1, x1:x2], rgb[y2:Y2, x1:x2], rgb[y1:y2, X1:x1], rgb[y1:y2, x2:X2]]
    sides = [s.reshape(-1, 3).astype(np.float32) for s in sides]
    return px, a, sides


def snap_to_badge(rgb, box, W, H):
    """小框（高 ≤ 30px）蓋到一塊實心色塊（徽章、按鈕）的一部分時，回那塊色塊的外框；否則 None。
    色塊＝和框內主要的「非底色」顏色相近的連通區（閉運算補上裡面的字）；要夠實心、大小和框相近。
    A120：上面的字要被色塊整個圍住、框裡的字不能被丟在新框外（見函式最後）。已知不處理：徽章上的字貼到色塊邊緣
    （字通到外面）時不吸附（安全方向）；框裡只有單獨一個粗大、洞是封閉的字（例如「回」）時仍可能被當成徽章
    （原本就有的風險，只有六成條件擋著）。"""
    x1, y1, x2, y2 = box
    bw, bh = x2 - x1, y2 - y1
    if bh > 30 or bw < 8 or bh < 6:
        return None
    ring, _, _ = ring_pixels(rgb, None, box, W, H)
    if len(ring) == 0:
        return None
    bg = dominant_color(ring)
    inside = rgb[y1:y2, x1:x2].reshape(-1, 3).astype(np.float32)
    nonbg = inside[np.abs(inside - bg).sum(axis=1) > TEXT_DIFF]
    if len(nonbg) < 0.25 * len(inside):
        return None
    pill = dominant_color(nonbg)
    if float(np.abs(pill - bg).sum()) <= TEXT_DIFF:
        return None
    wx1, wy1 = max(0, x1 - bw // 2), max(0, y1 - bh)
    wx2, wy2 = min(W, x2 + bw // 2), min(H, y2 + bh)
    win = rgb[wy1:wy2, wx1:wx2].astype(np.float32)
    raw = (np.abs(win - pill).sum(axis=2) <= 45).astype(np.uint8)
    m = cv2.morphologyEx(raw, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8), iterations=1)
    n, labels, st, _ = cv2.connectedComponentsWithStats(m, connectivity=8)
    bx1, by1, bx2, by2 = x1 - wx1, y1 - wy1, x2 - wx1, y2 - wy1
    best, best_ov = None, 0
    for k in range(1, n):
        ov = int((labels[by1:by2, bx1:bx2] == k).sum())
        if ov > best_ov:
            best, best_ov = k, ov
    if best is None or best_ov < 0.15 * bw * bh:
        return None
    cx, cy, cw, ch, area = st[best]
    if cw * ch > 2.5 * bw * bh or ch > 2 * bh or cw > 1.6 * bw or area < 0.45 * cw * ch:
        return None
    # 0.14.4：色塊本身要佔閉運算後那一塊的六成以上（徽章上的字只是小部分）；粗黑的小字閉運算後也會黏成一塊，
    # 但筆畫只佔一半左右（密集圖的「届出 299件」曾被當成黑色徽章、整塊塗黑）
    if int(raw[labels == best].sum()) < 0.6 * area:
        return None
    if cx <= 0 or cy <= 0 or cx + cw >= m.shape[1] or cy + ch >= m.shape[0]:
        return None   # 碰到搜尋範圍的邊：不是一塊獨立的徽章
    # 色塊裡的「洞」（閉運算補上的部分＝徽章上的字）顏色要和外面的底色不同；
    # 一般的深色字在淺底上閉運算也會黏成一塊，但洞就是底色，不是徽章
    holes = (labels == best) & (raw == 0)
    around = np.zeros(m.shape, bool)
    around[max(0, cy - 3):cy + ch + 3, max(0, cx - 3):cx + cw + 3] = True
    around &= labels != best
    if int(holes.sum()) < 5 or int(around.sum()) < 5:
        return None
    outside = dominant_color(win[around])   # 色塊外面緊鄰的底色
    # 徽章：色塊和外面的亮度差得多，洞（徽章上的字）比色塊更接近外面的亮度那一側。
    # 一般文字：「主色」其實是反鋸齒的中間色，和外面差不多亮，洞是更深的筆畫——兩條都不成立
    lp, lo, lh = luminance(pill), luminance(outside), luminance(np.median(win[holes], axis=0))
    if abs(lp - lo) < 80 or (lh - lp) * (lo - lp) <= 0:
        return None
    # A120 類 1：粗黑小字的整行（字很粗：閉運算把幾個字黏成一塊、筆畫就超過六成；字與字的空隙就是外面的白底，
    # 亮度條件也成立）不是徽章。改成直接判「框底下是一塊實心色塊、字寫在色塊上」的兩個狀態（安全方向：寧可不吸附）：
    # ① 洞（閉運算補上的像素＝徽章上的字）要被色塊整個圍住：不是色塊色的像素取 4 連通，連到色塊外輪廓外面的
    #    就是「通到外面的洞」——字與字的空隙從一行字的上下緣通出去，徽章上的字四周都是色塊
    blob = labels == best
    _, gaps = cv2.connectedComponents((raw == 0).astype(np.uint8), connectivity=4)
    open_ids = np.unique(gaps[outside_of(blob) & (raw == 0)])
    open_holes = int((np.isin(gaps, open_ids[open_ids > 0]) & holes).sum())
    if open_holes > BADGE_OPEN_HOLE_MAX * int(holes.sum()):
        return None
    snapped = [int(cx + wx1), int(cy + wy1), int(cx + cw + wx1), int(cy + ch + wy1)]
    # ② 吸附只能把框補大，不能丟掉框裡的字：框裡的非底色像素落在新框外面的不能超過一成
    ink = np.abs(rgb[y1:y2, x1:x2].astype(np.float32) - bg).sum(axis=2) > TEXT_DIFF
    kept = np.zeros(ink.shape, bool)
    kept[max(0, snapped[1] - y1):max(0, snapped[3] - y1), max(0, snapped[0] - x1):max(0, snapped[2] - x1)] = True
    if int((ink & ~kept).sum()) > BADGE_INK_OUTSIDE_MAX * int(ink.sum()):
        return None
    return snapped


# A120 類 1 的兩個門檻（snap_to_badge）
BADGE_INK_OUTSIDE_MAX = 0.1   # 框裡的字最多一成落在吸附後的框外（反鋸齒、框偏移的容差）；超過＝框裡有不在色塊上的字
BADGE_OPEN_HOLE_MAX = 0.25    # 通到色塊外面的洞最多佔全部洞的四分之一；本機實測真徽章 0、粗黑字行 0.73～0.87


def outside_of(mask):
    """mask 的外輪廓外面（從範圍邊上 4 連通走得到、不經過 mask 的像素）；mask 圍住的洞不算外面。"""
    h, w = mask.shape
    pad = np.ones((h + 2, w + 2), np.uint8)
    pad[1:-1, 1:-1] = ~mask
    _, lab = cv2.connectedComponents(pad, connectivity=4)
    return (lab == lab[0, 0])[1:-1, 1:-1]


# A120 類 4：徽章是一塊凸的實心形狀（長方形、膠囊、圓角）。本機實測真徽章（含框偏上、框貼字的白字膠囊）0.99～1.00，
# 帶黑描邊的大標誌字 0.75、另一個描邊小字 0.74
BADGE_MIN_CONVEXITY = 0.85


def not_badge_shape(rgb, alpha, P, bg, clear):
    """徽章分支的形狀檢查（A120 類 4）：外擴框 P 裡「不是外圈底色」的區域（補上被它圍住的洞、取最大的一塊）
    不夠凸 → True（不是徽章）。要在 P 上算：框貼著白字膠囊時，白字和外面的白底同色又碰到框邊，在框上算會變成凹的。
    透明底不檢查（外圈透明、或 P 裡有 alpha < 128 的像素）：透明像素底下的 RGB 不是背景，不能拿來算形狀。
    已知不處理：外輪廓剛好是凸形的描邊字（例如圓圈裡一個字）、透明底上的描邊字仍走徽章分支；
    爆炸圖、對話框之類不規則的色塊上的字會因為不夠凸而保留原文不翻（安全方向）。"""
    if clear or (alpha is not None and bool((alpha[P[1]:P[3], P[0]:P[2]] < 128).any())):
        return False
    region = np.abs(rgb[P[1]:P[3], P[0]:P[2]].astype(np.float32) - bg).sum(axis=2) > 36   # 36：同「接近底色」
    return shape_convexity(region) < BADGE_MIN_CONVEXITY


def shape_convexity(mask):
    """mask（補上被它整個圍住的洞）最大一塊的「凸包周長 ÷ 輪廓周長」：1＝凸形；描邊字的外輪廓沿著每個字凹凸，比值小。"""
    filled = (~outside_of(mask)).astype(np.uint8)
    n, lab, st, _ = cv2.connectedComponentsWithStats(filled, connectivity=8)
    if n <= 1:
        return 1.0
    k = 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA]))
    contours, _ = cv2.findContours((lab == k).astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    c = max(contours, key=cv2.contourArea)
    per = cv2.arcLength(c, True)
    return float(cv2.arcLength(cv2.convexHull(c), True) / per) if per > 0 else 1.0


_rule_mask = [None]   # 這張圖所有框線的像素（plan_blocks 找完框線後設定；object_mask 不把框線當成物體）


def object_mask(rgb, rect, bg, unit, detail=False):
    """rect 範圍內屬於「跨出 rect 的實心物體」（商品照片、背景裝飾色塊）的像素（布林陣列，形狀同 rect）。
    做法：不是底色的像素做開運算（核比筆畫粗：約 0.35 行高、至少 5px），細的筆畫消失、實心的物體留下；
    留下的連通區只要跨出 rect 2px 以上就是物體（字被擦除區整個包住、不會跨出去）。再補回 1px 的邊緣。
    黏在物體上的筆畫因為細，開運算後不屬於物體，照樣會被擦掉。
    detail＝True 時另回 (整個搜尋範圍的物體、開運算後的實心部分、搜尋範圍左上角)，給 object_parts 判斷區域用。"""
    H, W = rgb.shape[:2]
    x1, y1, x2, y2 = rect
    pad = 8
    wx1, wy1, wx2, wy2 = max(0, x1 - pad), max(0, y1 - pad), min(W, x2 + pad), min(H, y2 + pad)
    win = rgb[wy1:wy2, wx1:wx2].astype(np.float32)
    nonbg = (np.abs(win - bg).sum(axis=2) > TEXT_DIFF * 0.75).astype(np.uint8)
    if _rule_mask[0] is not None:
        nonbg[_rule_mask[0][wy1:wy2, wx1:wx2]] = 0   # 框線（rule_trim）不算物體：碰到框線的字才不會和它黏成一塊「照片」
    keep = np.zeros((y2 - y1, x2 - x1), bool)
    none = (keep, None) if detail else keep
    if not nonbg.any():
        return none
    k = max(5, int(round(0.35 * unit)) | 1)
    opened = cv2.morphologyEx(nonbg, cv2.MORPH_OPEN, np.ones((k, k), np.uint8))
    if not opened.any():
        return none
    n, labels, st, _ = cv2.connectedComponentsWithStats(opened, connectivity=8)
    rx1, ry1, rx2, ry2 = x1 - wx1, y1 - wy1, x2 - wx1, y2 - wy1
    good = [c for c in range(1, n)
            if max(rx1 - st[c][0], ry1 - st[c][1], st[c][0] + st[c][2] - rx2, st[c][1] + st[c][3] - ry2) >= 2]
    if not good:
        return none
    solid = np.isin(labels, good)
    obj = (cv2.dilate(solid.astype(np.uint8), np.ones((3, 3), np.uint8), iterations=1) > 0) & (nonbg > 0)
    if detail:
        return obj[ry1:ry2, rx1:rx2], (obj, solid, (wx1, wy1))
    return obj[ry1:ry2, rx1:rx2]


def aligned_with_text(on, off, need, direction):
    """區域上的深色像素（on）是不是原文筆畫的證據：大半落在區域外的框內原文（off）同樣有筆畫的那幾列
    （橫排看列、直排看欄）——也就是和原文同一行、在原文的行高範圍裡。物件自己的花紋、細節在原文行的上面或
    下面（照片在字的上方伸進框裡），對不上。"""
    if direction == 'v':
        on, off = on.T, off.T
    rows_off = off.any(axis=1)
    aligned = int((on & rows_off[:, None]).sum())
    return aligned >= need and aligned >= 0.5 * int(on.sum())


def object_parts(rgb, rect, bg, fg, unit, box, direction='h'):
    """把 rect 範圍內擦除時要保留的實心物體（object_mask）分成兩種，回 (obj, deco, strokes)：
    deco＝「裝飾」：以整塊區域判斷，三件都要成立——①那塊實心區域從框裡連到框外一大片（實心部分伸出原框 4px 以上，
    不是只有邊上幾個像素）②框裡的原文筆畫疊在它上面：筆畫落在區域實心部分往內縮 2px 的範圍裡，
    緊貼在區域邊上、或只疊到邊上一兩 px 的筆畫不算 ③區域本身是比字淡的中間色（大半不是字色，筆畫以外的
    主色介於底色和字色之間；整塊區域的主色，不是逐像素的顏色——只用來再縮小例外）④區域上的筆畫和區域外的
    原文在同一行（見 aligned_with_text）。四件都成立才算。
    例如背景的花瓣；原文旁邊的照片、商品（字在它旁邊、就算貼得很近）不論深淺都不是，伸進框裡的深色商品也不是。
    strokes＝疊在裝飾上的原文筆畫（裝飾裡的深色像素外加 1px）：要擦掉、用周圍的裝飾顏色補回。"""
    obj, det = object_mask(rgb, rect, bg, unit, detail=True)
    deco = np.zeros(obj.shape, bool)
    if det is None or not obj.any():
        return obj, deco, deco.copy()
    obj_w, solid_w, (wx1, wy1) = det
    hh, ww = obj_w.shape
    px = rgb[wy1:wy1 + hh, wx1:wx1 + ww].astype(np.float32)
    _, _, core = classify(px.reshape(-1, 3), bg, fg, with_core=True)
    core = core.reshape(obj_w.shape)
    bx1, by1, bx2, by2 = box[0] - wx1, box[1] - wy1, box[2] - wx1, box[3] - wy1
    inbox = np.zeros(obj_w.shape, bool)
    inbox[max(0, by1):max(0, by2), max(0, bx1):max(0, bx2)] = True
    text_core = core & inbox
    need = max(8, int(0.02 * int(text_core.sum())))
    v = fg - bg
    v2 = max(float(v @ v), 1.0)
    deco_w = np.zeros(obj_w.shape, bool)
    n, labels = cv2.connectedComponents(obj_w.astype(np.uint8), connectivity=8)
    for c in range(1, n):
        comp = labels == c
        sb = bbox_of(comp & solid_w)
        if sb is None or max(bx1 - sb[0], by1 - sb[1], sb[2] - bx2, sb[3] - by2) < 4:
            continue   # ① 沒有一大片在框外
        inner = cv2.erode((comp & solid_w).astype(np.uint8), np.ones((5, 5), np.uint8)) > 0   # 往內縮 2px
        on = inner & text_core
        if int(on.sum()) < need:
            continue   # ② 框裡的筆畫不在它上面（只貼在旁邊，或只疊到邊上一兩 px）
        if not aligned_with_text(on, text_core & ~comp, need, direction):
            continue   # ④ 區域上的深色像素和區域外的原文不在同一行：是物件自己的花紋、細節
        rest = comp & ~core
        if int(rest.sum()) <= 0.5 * int(comp.sum()):
            continue   # ③ 大半是字色：是深色的物件，不是淡的裝飾
        # ③ 整塊區域（筆畫以外）的主色介於底色和字色之間（比字淡）：深色的商品、照片（例如領帶、包包的下緣）
        #    就算框裡有和字色相近的像素，也不是「原文疊在上面的裝飾」
        tm = float((np.median(px[rest], axis=0) - bg) @ v) / v2
        if not 0.1 <= tm <= 0.65:
            continue
        deco_w |= comp
    strokes_w = (cv2.dilate((core & deco_w).astype(np.uint8), np.ones((3, 3), np.uint8), iterations=1) > 0) & deco_w
    x1, y1, x2, y2 = rect
    ry1, rx1 = y1 - wy1, x1 - wx1
    crop = (slice(ry1, ry1 + (y2 - y1)), slice(rx1, rx1 + (x2 - x1)))
    return obj, deco_w[crop], strokes_w[crop]


def blocking_mask(rgb, rect, bg, fg, unit, box, direction='h'):
    """擦除時保留、而且譯文不能寫上去的像素：保留物件裡不是「裝飾」的部分（見 object_parts）。"""
    obj, deco, _ = object_parts(rgb, rect, bg, fg, unit, box, direction)
    return obj & ~deco


def logo_like(rgb, E, box, bg, fg, unit, direction):
    """框裡的字主要是粗大、深色的實心字形（標誌字、logo），而且有這種字形沿著文字方向跨出擦除區 → True。
    一般文字筆畫細（開運算後消失）；商品照片多半從上下（垂直於文字方向）伸進來、不算跨出。"""
    H, W = rgb.shape[:2]
    x1, y1, x2, y2 = E
    pad = 8
    wx1, wy1, wx2, wy2 = max(0, x1 - pad), max(0, y1 - pad), min(W, x2 + pad), min(H, y2 + pad)
    win = rgb[wy1:wy2, wx1:wx2].astype(np.float32)
    _, _, core = classify(win.reshape(-1, 3), bg, fg, with_core=True)
    core = core.reshape(win.shape[:2]).astype(np.uint8)
    k = max(5, int(round(0.25 * unit)) | 1)
    opened = cv2.morphologyEx(core, cv2.MORPH_OPEN, np.ones((k, k), np.uint8))
    if not opened.any():
        return False
    n, labels, st, _ = cv2.connectedComponentsWithStats(opened, connectivity=8)
    rx1, ry1, rx2, ry2 = x1 - wx1, y1 - wy1, x2 - wx1, y2 - wy1
    letters = []   # 粗字形；從上下（垂直於文字方向）一路伸到搜尋範圍邊上的是照片、商品，不算
    crossing = False
    hh, ww = opened.shape
    bx1, by1, bx2, by2 = box[0] - wx1, box[1] - wy1, box[2] - wx1, box[3] - wy1
    ink = core[by1:by2, bx1:bx2] > 0
    # 「同一個字形」用沒做開運算的筆畫算連通（開運算會把跨在框邊上的字切成幾塊）
    n_raw, raw_labels = cv2.connectedComponents(core, connectivity=8)
    in_box_raw = set(np.unique(raw_labels[by1:by2, bx1:bx2][ink]).tolist()) - {0}
    for c in range(1, n):
        cx, cy, cw, ch = st[c][0], st[c][1], st[c][2], st[c][3]
        along = max(rx1 - cx, cx + cw - rx2) if direction == 'h' else max(ry1 - cy, cy + ch - ry2)
        photo = (cy == 0 or cy + ch >= hh) if direction == 'h' else (cx == 0 or cx + cw >= ww)
        if photo:
            continue
        letters.append(c)
        # 跨出去的必須和框裡的原文筆畫是同一個字形（連在一起）；旁邊另一條深色裝飾條跨出去不算
        if along >= 2:
            raw_ids = set(np.unique(raw_labels[labels == c]).tolist()) - {0}
            if raw_ids & in_box_raw:
                crossing = True
    if not crossing:
        return False
    # 框裡的深色筆畫有一半以上是這種粗字形（開運算後還在）
    thick = np.isin(labels[by1:by2, bx1:bx2], letters)   # 只算框內
    return int(ink.sum()) > 0 and float((thick & ink).sum()) / float(ink.sum()) >= 0.5


def border_share(inside, bg, width=2):
    """框內貼著四邊 width 寬的像素裡，接近底色的比例。"""
    h, w = inside.shape[:2]
    if h <= 2 * width or w <= 2 * width:
        return 0.0
    m = np.zeros((h, w), bool)
    m[:width, :] = m[-width:, :] = True
    m[:, :width] = m[:, -width:] = True
    return float((np.abs(inside[m] - bg).sum(axis=1) <= 36).mean())


def dominant_color(px):
    q = (px * 0.0625).astype(np.int32)
    keys = q[:, 0] * 256 + q[:, 1] * 16 + q[:, 2]
    return px[keys == np.argmax(np.bincount(keys))].mean(axis=0)


def luminance(c):
    return 0.299 * float(c[0]) + 0.587 * float(c[1]) + 0.114 * float(c[2])


def classify(px, bg, fg, with_core=False):
    """回 (glyph, foreign[, core]) 布林陣列：glyph＝落在底色到字色那條線段附近（含反鋸齒；筆畫中心可能比
    字色更深，所以線段往字色那頭延長），foreign＝別的東西，core＝接近字色的筆畫中心。"""
    d_bg = np.abs(px - bg).sum(axis=-1)
    v = fg - bg
    L2 = max(float(v @ v), 1.0)
    t = np.clip(((px - bg) @ v) / L2, 0.0, 2.0)
    d_seg = np.sqrt(((px - (bg + t[..., None] * v)) ** 2).sum(axis=-1))
    not_bg = d_bg > TEXT_DIFF * 0.75
    glyph = not_bg & (d_seg <= 48)
    if with_core:
        return glyph, not_bg & ~glyph, glyph & (t >= 0.55) & (d_seg <= 40)
    return glyph, not_bg & ~glyph


# A120 類 2、3：「框裡這一行字」的量測（只用在橫書、要擦的塊）
TEXT_BAND_MIN_SHARE = 0.5   # 框裡有字的列連成的段，比最高那一段的一半還矮的不算一行字（框邊沾到的刻度線頭、底線）


def text_components(rgb, box, P, bg, fg, max_grow, gap_strict, across):
    """擦除區可能長到的範圍裡，哪些字形像素屬於「框裡這一行字」（A120 類 2、3）。對字形像素（classify 的 glyph，
    含反鋸齒）取 8 連通：
    - 框裡的字＝在框裡、而且落在字帶上的連通塊。字帶＝框裡有字的列連成的段；比最高那一段的一半還矮的段不算一行字
      （框邊沾到的刻度線頭、底線）。從框邊伸出去、沒和字相連的刻度、點線不是框裡的字。
    - 被框切掉、整個落在框外的一筆（「三」的上橫、濁點）：離字帶 ≤ gap_strict 列、本身高度 ≤ across、水平位置在框的
      寬度範圍內的連通塊也算。刻度（高一整行）、點線的點（離字帶很遠）都不符合。
    回 dict（座標是整張圖的）：win＝量測範圍、text＝範圍內屬於這一行字的像素（布林陣列）、labels／stats＝連通塊、
    band＝字帶的 [上, 下)、em＝最高那一段字帶的高度；框裡沒有字時回 None（照現行規則）。"""
    H, W = rgb.shape[:2]
    m = max(max_grow) + 2
    wx1, wy1, wx2, wy2 = max(0, P[0] - m), max(0, P[1] - m), min(W, P[2] + m), min(H, P[3] + m)
    win = rgb[wy1:wy2, wx1:wx2].astype(np.float32)
    glyph, _ = classify(win.reshape(-1, 3), bg, fg)
    glyph = glyph.reshape(win.shape[:2])
    bx1, by1, bx2, by2 = box[0] - wx1, box[1] - wy1, box[2] - wx1, box[3] - wy1
    inbox = glyph[by1:by2, bx1:bx2]
    runs = _runs(inbox.any(axis=1))
    if not runs:
        return None
    tallest = max(b - a for a, b in runs)
    bands = [(a, b) for a, b in runs if b - a >= TEXT_BAND_MIN_SHARE * tallest]
    on_band = np.zeros(inbox.shape, bool)
    for a, b in bands:
        on_band[a:b] = inbox[a:b]
    n, labels, st, _ = cv2.connectedComponentsWithStats(glyph.astype(np.uint8), connectivity=8)
    ids = set(np.unique(labels[by1:by2, bx1:bx2][on_band]).tolist()) - {0}
    framed = sorted(ids)   # 落在字帶上的連通塊（不含下面補的「被切掉的一筆」）
    top, bot = by1 + bands[0][0], by1 + bands[-1][1]
    for c in range(1, n):
        if c in ids:
            continue
        cx, cy, cw, ch = (int(v) for v in st[c][:4])
        if ch > across or cx < bx1 or cx + cw > bx2:
            continue
        if (cy + ch <= by1 and top - (cy + ch) <= gap_strict) or (cy >= by2 and cy - bot <= gap_strict):
            ids.add(c)
    return {'win': (wx1, wy1, wx2, wy2), 'text': np.isin(labels, sorted(ids)), 'labels': labels, 'stats': st,
            'band': (top + wy1, bot + wy1), 'em': tallest, 'framed': framed,
            'bands': [(by1 + a + wy1, by1 + b + wy1) for a, b in bands]}


# A120 類 2：框外還缺原文嗎（用 src 估這一行應有的寬度，和框裡實際看到的字寬比）。估計故意偏小（安全方向：寧可少擦）
WIDE_EM = 1.0             # 中日韓字、假名、全形字一個字寬（字高 em 用框裡字帶的高度；中日韓字形約 0.9 em，估計偏小）
NARROW_EM = 0.4           # 半形英數：偏小的下限（比例字型裡最窄的 i、l 不算在內）
SPACE_EM = 0.2            # 半形空白
EDGE_PUNCT_EM = 0.5       # 行首、行尾的全形標點：字形只佔半格，墨跡量不到另一半
ALONG_MISSING_MIN = 0.75  # 缺口 ≥ 0.75 em 才算「框外至少還有大半個字的原文」，准許沿文字方向跨過空白
BAND_OVERSHOOT = 0.25     # 沿文字方向新找到的筆畫，所屬連通塊超出字帶 > 0.25 em 就不是同一行的字（框線、刻度、比字高的圖示）；
                          # 同一行的字（含括號、下伸部）超出字帶不到四分之一個字高
ALONG_CUT_MIN = 0.25      # 框的左／右緣切過一個字：這一行最外面那個字伸出那一邊 ≥ 0.25 em、而且框裡也有它 ≥ 0.25 em（或它和
                          # 這一行其他字之間的空白不比字距寬）。框只是貼得緊時，反鋸齒、字形邊緣伸出去不到 0.1 em（樣本與夾具實測 ≤ 0.07）；
                          # 框緣只沾到旁邊另一個字的反鋸齒時，框裡只有那個字的一兩 px，而且隔著比字距寬的空白（那是鄰物，不是被切的字）
CUT_GAP_FACTOR = 1.5      # 因為框切過字而准許跨空白時，最多只跨過「這一行字距的 1.5 倍」的空白（字距＝框裡相鄰字之間空白的中位數）：
                          # 被切的字後面緊接的同一行字（樣本 05「残」「高」隔 2px）跨得過去；隔著較寬空白的鄰物（日期、框線、圖示，
                          # 6～12px）跨不過去。安全方向：寧可留殘字，不擦掉鄰物


def src_line_em(line):
    """一行原文的估計寬度（em）。"""
    line = line.strip()
    w = 0.0
    # render-v6：中日韓的行裡，東亞寬度「模糊」（A）的字（■●※①、…）照全形排（日文字型的這些字是一個全形字格）
    cjk = any(is_cjk(c) for c in line)
    for i, ch in enumerate(line):
        eaw = unicodedata.east_asian_width(ch)
        wide = eaw in ('W', 'F') or (cjk and eaw == 'A')
        if ch.isspace() and ch != '\u3000':   # 全形空白算一個全形字
            w += SPACE_EM
        elif wide and i in (0, len(line) - 1) and unicodedata.category(ch).startswith('P'):
            w += EDGE_PUNCT_EM
        else:
            w += WIDE_EM if wide else NARROW_EM
    return w


def _seen_em(text, box, rows):
    """rows（整張圖座標的 [上, 下)）裡「框裡這一行字」在框的寬度範圍內看得到多寬（em）。"""
    wx1, wy1, _, _ = text['win']
    seg = text['text'][rows[0] - wy1:rows[1] - wy1, box[0] - wx1:box[2] - wx1]
    cols = np.where(seg.any(axis=0))[0]
    return (float(cols[-1] + 1 - cols[0]) if len(cols) else 0.0) / max(1, text['em'])


def along_missing_em(text, box, src):
    """框外還缺多少原文（em）＝原文的估計寬度 − 框裡實際看到的字寬。原文行數和框裡的字帶數：
    - 對得上（而且不只一行）：每一行分別量、對應各自那一行原文，取缺最多的一行（第一行縮排時，所有行的水平聯集會把
      縮排那一行露在框裡的寬度高估）；
    - 原文只有一行：所有字帶的聯集對那一行量（框裡被量成好幾個字帶的一行字，例如「二三ミニ」這種有橫向空隙的字）；
    - 框裡只有一個字帶、原文有好幾行：聯集對「各行原文串起來」量；
    - 兩邊都不只一個、數目又不同：聯集對最長那一行量（保守：缺口估小）。"""
    lines = [ln for ln in src.replace('\r', '').split('\n') if ln.strip()] or ['']
    bands = text['bands']
    if len(lines) == len(bands) and len(lines) > 1:
        return max(src_line_em(line) - _seen_em(text, box, rows) for line, rows in zip(lines, bands))
    seen = _seen_em(text, box, (bands[0][0], bands[-1][1]))
    if len(lines) == 1:
        return src_line_em(lines[0]) - seen
    if len(bands) == 1:
        return src_line_em(''.join(ln.strip() for ln in lines)) - seen
    return max(src_line_em(line) for line in lines) - seen


def along_cross(text, box, src, along_sides):
    """沿文字方向的兩邊各自准不准跨過空白（A120 類 2）：回 {邊: 最多跨過幾列空白（gap 上限）}，None＝不准跨。
    - 框外還缺大半個字以上的原文（along_missing_em ≥ ALONG_MISSING_MIN）：兩邊都照原有上限跨（None 以外的 'limit'）。
    - 只是框的那一邊切過一個字（ALONG_CUT_MIN）：那一邊只准跨過不比這一行字距寬太多的空白（CUT_GAP_FACTOR）。
    框緣只沾到旁邊另一個字（框裡只有它一兩 px、又隔著比字距寬的空白）：那個字不算這一行的字，從「框裡這一行字」拿掉
    （不沿著它擦過去）。"""
    em = max(1, text['em'])
    wx1, wy1 = text['win'][0], text['win'][1]
    # 這一行的字（不超出字帶的連通塊）依水平位置併成一個個「字」：水平範圍重疊的連通塊算同一個
    iv = []
    for c in text['framed']:
        cx, cy, cw, ch = (int(v) for v in text['stats'][c][:4])
        cy += wy1
        if text['band'][0] - cy > BAND_OVERSHOOT * em or cy + ch - text['band'][1] > BAND_OVERSHOOT * em:
            continue   # 超出字帶的（黏到框線、圖形的筆畫）不算字
        iv.append((cx + wx1, cx + cw + wx1, c))
    iv.sort()
    clusters = []
    for x1, x2, c in iv:
        if clusters and x1 <= clusters[-1][1]:
            clusters[-1][1] = max(clusters[-1][1], x2)
            clusters[-1][2].append(c)
        else:
            clusters.append([x1, x2, [c]])
    inside = [k for k in clusters if k[0] >= box[0] and k[1] <= box[2]]
    gaps = [b[0] - a[1] for a, b in zip(inside, inside[1:])]
    spacing = float(np.median(gaps)) if gaps else 0.0
    cut_limit = int(CUT_GAP_FACTOR * spacing) + 1   # 連續這麼多列空白就停（_grow_scan 的 gap 上限）
    lo, hi = along_sides
    cut = {lo: False, hi: False}
    if clusters:
        for s, edge, nxt in ((lo, clusters[0], clusters[1] if len(clusters) > 1 else None),
                             (hi, clusters[-1], clusters[-2] if len(clusters) > 1 else None)):
            out = box[0] - edge[0] if s == lo else edge[1] - box[2]
            if out < ALONG_CUT_MIN * em:
                continue
            seen_in = min(edge[1], box[2]) - max(edge[0], box[0])
            gap = 0 if nxt is None else (nxt[0] - edge[1] if s == lo else edge[0] - nxt[1])
            if seen_in < ALONG_CUT_MIN * em and gap > CUT_GAP_FACTOR * spacing:
                # 框緣只沾到鄰物：不是這一行的字
                text['text'] &= ~np.isin(text['labels'], edge[2])
                continue
            cut[s] = True
    missing = along_missing_em(text, box, src)
    short = missing >= ALONG_MISSING_MIN
    # render-v6：框外還缺多少原文（px）；'limit' 的邊在找回這麼寬之前可以跨過一個全形字格的空白（見 _gap_cap）
    text['need_px'] = missing * em if short else 0.0
    text['box'] = list(box)
    out = {s: ('limit' if short else (cut_limit if cut[s] else None)) for s in along_sides}
    if out.get(hi) is None and inside and clusters[-1] is inside[-1]:
        reach = edge_punct_reach(text, box, src, clusters[-1], spacing, em)
        if reach is not None:
            out[hi] = reach
    return out


# render-v6（包 4）：原文的最後一個字是全形標點（「：」「、」「。」），框右緣剛好停在它前面時，它的字形只佔半格、和前一個字之間
# 隔著半個字格的空白，既不和框裡的字相連、缺口也不到 ALONG_MISSING_MIN，於是留在譯文旁邊。條件全部成立才准跨過去、只到它為止：
# 原文只有一行、最後一個字是全形標點；框外緊接著的那一塊（水平範圍重疊的連通塊併成一塊）寬 ≤ EDGE_PUNCT_MAX_W、不超出字帶，
# 和框裡最後一個字之間的空白 ≤ 這一行字距 × CUT_GAP_FACTOR ＋ EDGE_PUNCT_EM 個字格（標點字形空著的那半格）；
# 它後面若還有東西，要隔得比准跨的空白寬（掃描到它就停，不會再往外跨）。安全方向：任何一條不成立就不跨（留標點殘字）
EDGE_PUNCT_MAX_W = 0.6    # 行尾全形標點的字形最寬 0.6 em（「：」「、」「。」都不到半個字格）


def edge_punct_reach(text, box, src, last, spacing, em):
    """橫書右緣：原文以全形標點結尾、標點緊接在框外時，回准跨的空白列數（_grow_scan 的 gap 上限）；否則 None。"""
    lines = [ln.strip() for ln in src.replace('\r', '').split('\n') if ln.strip()]
    if len(lines) != 1 or len(text['bands']) != 1:
        return None
    ch = lines[0][-1]
    if unicodedata.east_asian_width(ch) not in ('W', 'F') or not unicodedata.category(ch).startswith('P'):
        return None
    wx1, wy1 = text['win'][0], text['win'][1]
    b0, b1 = text['band']
    lim = BAND_OVERSHOOT * em
    iv = []
    for c in range(1, len(text['stats'])):
        cx, cy, cw, chh = (int(v) for v in text['stats'][c][:4])
        cx += wx1
        cy += wy1
        if cx < last[1] or cy + chh <= b0 or cy >= b1 or b0 - cy > lim or cy + chh - b1 > lim:
            continue
        iv.append((cx, cx + cw))
    iv.sort()
    groups = []
    for x1, x2 in iv:
        if groups and x1 <= groups[-1][1]:
            groups[-1][1] = max(groups[-1][1], x2)
        else:
            groups.append([x1, x2])
    if not groups:
        return None
    g = groups[0]
    gap = g[0] - last[1]
    if g[0] < box[2] or g[1] - g[0] > EDGE_PUNCT_MAX_W * em or gap > CUT_GAP_FACTOR * spacing + EDGE_PUNCT_EM * em:
        return None
    reach = int(gap) + 1
    if len(groups) > 1 and groups[1][0] - g[1] <= reach:
        return None   # 標點後面緊接著別的東西：跨過去會一路長下去
    return reach


# render-v6（plans/imt-lite-image-box-align.md A4）：全形括號、全形標點的字形只佔半格，加上字距，一行裡的空白可到 0.85 em
# （「（水）」的「）」到下一個字 14px／em 20），比 'limit' 原有的空白上限（0.6 行高）寬。原文已經說框外還缺 ≥ ALONG_MISSING_MIN
# 時，在「框外已經找回的字寬」還不到缺口之前，可跨的空白放寬到一個全形字格；找回夠了就收回原本的上限。
# 安全方向：估寬故意偏小、「找回的字寬」從框緣量起（含外擴框那幾 px），都讓上限早一點收回。
# 已知不處理：原文估寬偏大（模型把兩行併成一塊、原文裡有圖上沒有的字）時，找回估計寬度之前會跨過 1 em 以內的空白，
# 旁邊同高的鄰物可能被擦（危險方向）；估寬偏小時，找回之後再遇到全形括號的空白就停，留後面幾個字（安全方向）。
FULLWIDTH_GAP_EM = 1.0


def _gap_cap(text, s, limit, last_ink):
    """沿文字方向第 s 邊連續幾列空白就停。只有 text['cross'][s] == 'limit'、而且框外找回的字寬（兩邊 last_ink 超出框緣的量加總）
    還小於 need_px 時，放寬到 ceil(FULLWIDTH_GAP_EM × em)；其餘（含垂直方向、切字放行、只補相連）照原本的 limit。"""
    if text is None or s not in text.get('along', ()) or text['cross'].get(s) != 'limit' or not text.get('need_px'):
        return limit
    b = text['box']
    found = max(0, b[0] - last_ink[0]) + max(0, last_ink[2] - b[2])
    if found >= text['need_px']:
        return limit
    return max(limit, int(math.ceil(FULLWIDTH_GAP_EM * text['em'])))


def overshoots(text, rect, only_text, band):
    """rect（整張圖座標）裡的筆畫，有沒有哪個所屬的連通塊在垂直於文字的方向上超出字帶 band 太多（A120 類 2）。
    only_text＝只看「框裡這一行字」的連通塊（不准跨空白時）；否則看 rect 裡所有字形像素的連通塊。"""
    wx1, wy1, wx2, wy2 = text['win']
    x1, y1, x2, y2 = max(rect[0], wx1), max(rect[1], wy1), min(rect[2], wx2), min(rect[3], wy2)
    if x2 <= x1 or y2 <= y1:
        return False
    lab = text['labels'][y1 - wy1:y2 - wy1, x1 - wx1:x2 - wx1]
    if only_text:
        lab = lab[text['text'][y1 - wy1:y2 - wy1, x1 - wx1:x2 - wx1]]
    limit = BAND_OVERSHOOT * text['em']
    for c in np.unique(lab):
        if c == 0:
            continue
        cy, ch = int(text['stats'][c][1]) + wy1, int(text['stats'][c][3])
        if band[0] - cy > limit or cy + ch - band[1] > limit:
            return True
    return False


def text_in(text, rect):
    """rect（整張圖座標）裡有沒有「框裡這一行字」的像素。"""
    wx1, wy1, wx2, wy2 = text['win']
    x1, y1, x2, y2 = max(rect[0], wx1), max(rect[1], wy1), min(rect[2], wx2), min(rect[3], wy2)
    if x2 <= x1 or y2 <= y1:
        return False
    return bool(text['text'][y1 - wy1:y2 - wy1, x1 - wx1:x2 - wx1].any())


def grow_erase(rgb, E, bg, fg, guard, W, H, max_grow, gap_limit, box=None, strict=(), gap_strict=1, text=None):
    """單色底：E 的某一邊外面一列／一行還有筆畫就往外長。停的條件：有別的東西（照片等）、這一列大半不是底色、
    碰到別塊的文字區、圖邊、長到上限、或連續 gap_limit 列沒有筆畫（退回到最後有筆畫的位置外 2px）。
    碰不碰別塊只看這一列落在「原框（加上已經長出去的部分）」橫跨範圍的那一段：外擴的邊角碰到斜對角的鄰塊不算，
    不然下方／上方有鄰塊時連左右都長不出去（外擴邊角實際擦除時另外避開別塊的文字區，見 paint）。
    看筆畫、照片也只看這一段（外擴邊角碰到旁邊的照片不會擋住沿著字長出去）。
    strict＝垂直於文字方向的邊（0.14.4 密集圖）：只補被框切到、和框裡筆畫連著的那一截——連續 gap_strict 列沒有筆畫
    就停（不跨過空白長進上下另一行沒有框的字，例如卡片上的大數字）；長到上限時還在筆畫上＝碰到的是比一行字更大的
    東西（大數字、圖形），那一邊整個退回不長。
    text＝text_components 的結果（A120：只有橫書、要擦的塊才給）：strict 邊的一列只有含「框裡這一行字」的像素才算有筆畫
    （不只看這一列有沒有字色：從框邊伸出去、沒和字相連的刻度與點線不算），安全方向是寧可少擦。
    沿文字方向（text['along']）：text['cross'][邊] 是 None（框外不缺原文、框的那一邊也沒切過字，見 along_cross）時只補和
    框裡的字相連的那一截；是數字時最多跨過那麼多列空白（框切過字）；'limit' 照原有上限跨。不論哪一種，新找到的筆畫
    所屬的連通塊超出字帶太多就停（見 overshoots）。這次掃描設出的 cut 由呼叫端丟掉（cut 的決定用舊規則的保護探測）。
    回 (E, 長了幾邊, cut)：cut[s]＝那一邊緊接著筆畫碰到深色的實心字（標誌字），字沒擦完。"""
    E = list(E)
    start = list(E)
    last_ink = list(E)
    cbox = list(box) if box is not None else list(E)
    gap = [0, 0, 0, 0]
    active = [True, True, True, True]
    cut = [False, False, False, False]
    overrun = [False, False, False, False]
    limits = [gap_strict if s in strict else gap_limit for s in range(4)]
    if text is not None:
        for s in text['along']:
            v = text['cross'][s]
            if v is None:
                limits[s] = gap_strict   # A120 類 2：不准跨空白時，沿文字方向和垂直方向一樣只補相連的那一截
            elif v != 'limit':
                limits[s] = min(v, gap_limit)   # 只因框切過字而准：最多跨過字距那麼寬的空白
    grown_sides = 0

    def core_strip(strip, s):
        x1, y1, x2, y2 = last_ink   # 已經確定長出去（有筆畫）的範圍；空白處試探性長出去的不算
        if s in (0, 2):   # 左右：只看原框（含已往上下長出去的部分）的高度範圍
            lo = y1 if y1 < start[1] else cbox[1]
            hi = y2 if y2 > start[3] else cbox[3]
            return [strip[0], lo, strip[2], hi]
        lo = x1 if x1 < start[0] else cbox[0]
        hi = x2 if x2 > start[2] else cbox[2]
        return [lo, strip[1], hi, strip[3]]

    def blocked(strip, s):
        probe = core_strip(strip, s)
        return any(intersects(probe, g) for g in guard)

    # 「整列幾乎都不是底色」（標誌字、實心圖形）的判斷看外擴後的整條：只有一段式時，垂直方向那兩邊會試探性地
    # 長過空白（最多 gap_limit 列），那一條自然比框高；兩段式時垂直方向先定了（不再試探），沿著文字方向看的那一條
    # 照一段式的高度補回 gap_limit——不然一個字的長直筆畫（佔框高七成）就會被當成沒擦完的標誌字
    span = None
    if strict:
        lo_s, hi_s = strict
        span = (lo_s, hi_s, gap_limit)

    def scan_sides(active):
        _grow_scan(rgb, E, start, last_ink, gap, cut, overrun, limits, strict, active, bg, fg, W, H, max_grow, core_strip, blocked, span,
                   text)

    # 有 strict 邊時分兩段：先長完 strict 邊（上限仍在筆畫上的退回），再沿著文字方向長——
    # 沿著文字方向看的範圍才不會含到 strict 邊試探性長進去、後來退回的那一截（大數字）
    phases = [[s in strict for s in range(4)], [s not in strict for s in range(4)]] if strict else [list(active)]
    for phase in phases:
        active = phase
        scan_sides(active)
        for s in strict:
            if overrun[s]:
                last_ink[s] = start[s]
            E[s] = last_ink[s]
    for s in range(4):
        E[s] = last_ink[s]
        if last_ink[s] != start[s]:
            grown_sides += 1
    # 最後有筆畫的位置外再留 3px 內距（筆畫邊緣的淡反鋸齒）；內距和掃描一樣不能越過擋住的邊界（別塊的文字區、圖邊）
    for s in range(4):
        if last_ink[s] == start[s]:
            continue
        for _ in range(3):
            x1, y1, x2, y2 = E
            strip = ([x1 - 1, y1, x1, y2], [x1, y1 - 1, x2, y1], [x2, y1, x2 + 1, y2], [x1, y2, x2, y2 + 1])[s]
            if strip[0] < 0 or strip[1] < 0 or strip[2] > W or strip[3] > H or blocked(strip, s):
                break
            E[s] += -1 if s < 2 else 1
    return clamp_rect(E, W, H), grown_sides, cut


def _grow_scan(rgb, E, start, last_ink, gap, cut, overrun, limits, strict, active, bg, fg, W, H, max_grow, core_strip, blocked, span=None,
               text=None):
    """grow_erase 的掃描迴圈（active 的邊一列一列往外長）；就地更新 E、last_ink、gap、cut、overrun。
    span＝(垂直方向的兩邊, 補多少)：沿著文字方向判斷「整列幾乎都不是底色」時，那一條往垂直方向兩端各補這麼多。
    text＝見 grow_erase。"""
    while any(active):
        for s in range(4):
            if not active[s]:
                continue
            x1, y1, x2, y2 = E
            if s == 0:
                strip = [x1 - 1, y1, x1, y2]
            elif s == 1:
                strip = [x1, y1 - 1, x2, y1]
            elif s == 2:
                strip = [x2, y1, x2 + 1, y2]
            else:
                strip = [x1, y2, x2, y2 + 1]
            dist = abs(E[s] - start[s])
            if strip[0] < 0 or strip[1] < 0 or strip[2] > W or strip[3] > H or blocked(strip, s):
                active[s] = False
                continue
            if dist >= max_grow[s]:
                active[s] = False
                overrun[s] = s in strict and dist > 0 and gap[s] == 0
                continue
            c = core_strip(strip, s)
            px = rgb[c[1]:c[3], c[0]:c[2]].reshape(-1, 3).astype(np.float32)
            glyph, foreign, core = classify(px, bg, fg, with_core=True)
            if int(foreign.sum()) > max(2, 0.04 * len(px)):
                active[s] = False
                continue
            fs = list(strip)
            if span is not None and s not in strict:
                lo_s, hi_s, extra = span
                fs[lo_s] = max(0, min(fs[lo_s], start[lo_s] - extra))
                fs[hi_s] = min(W if hi_s == 2 else H, max(fs[hi_s], start[hi_s] + extra))
            full = rgb[fs[1]:fs[3], fs[0]:fs[2]].reshape(-1, 3).astype(np.float32)
            g_full, _, c_full = classify(full, bg, fg, with_core=True)
            if float(g_full.mean()) > 0.65:   # 連外擴的邊角都算進去，整列幾乎都不是底色：大塊實心的圖形或標誌字
                active[s] = False
                # 緊接著筆畫、而且大半是字色（深的實心字，例如標誌字）才算字沒擦完；
                # 中間色的色塊（背景裝飾）或隔了空白才碰到的是旁邊的東西
                cut[s] = gap[s] == 0 and float(c_full.mean()) > 0.5
                if cut[s]:
                    # 0.14.4：再往外 3px 又是底色＝細的框線（卡片邊框），不是標誌字，只是停在這裡
                    k = -3 if s < 2 else 3
                    fs2 = [fs[0] + k, fs[1], fs[2] + k, fs[3]] if s in (0, 2) else [fs[0], fs[1] + k, fs[2], fs[3] + k]
                    if fs2[0] >= 0 and fs2[1] >= 0 and fs2[2] <= W and fs2[3] <= H:
                        g2, _ = classify(rgb[fs2[1]:fs2[3], fs2[0]:fs2[2]].reshape(-1, 3).astype(np.float32), bg, fg)
                        if float(g2.mean()) < 0.35:
                            cut[s] = False
                continue
            E[s] += -1 if s < 2 else 1
            if text is not None and s in strict:
                # A120 類 3：只有「框裡這一行字」（和框裡的字相連、或緊貼字帶的被切掉的一筆）的像素才算筆畫
                inked = text_in(text, c)
            elif text is not None and s in text['along']:
                # A120 類 2：框外還缺原文（cross）才照舊跨過空白找筆畫；不然只補和框裡的字相連的那一截。
                # 不論哪一種，新找到的筆畫所屬的連通塊超出字帶太多（框線、刻度、比字高的圖示）就停在上一個有筆畫的位置
                crossing = text['cross'][s] is not None
                inked = int(core.sum()) > 0 if crossing else text_in(text, c)
                if inked:
                    band = (min(text['band'][0], last_ink[1]) if last_ink[1] < start[1] else text['band'][0],
                            max(text['band'][1], last_ink[3]) if last_ink[3] > start[3] else text['band'][1])
                    if overshoots(text, c, not crossing, band):
                        active[s] = False
                        continue
            else:
                # strict 邊：筆畫邊緣的淡反鋸齒（字頂端那一列常只有淡色）也算這一行字，但零星一兩點雜訊不算
                inked = int(core.sum()) > 0 or (s in strict and int(glyph.sum()) >= max(3, 0.05 * len(px)))
            if inked:
                gap[s] = 0
                last_ink[s] = E[s]
            else:
                gap[s] += 1
                if gap[s] >= _gap_cap(text, s, limits[s], last_ink):   # render-v6：'limit' 在找回缺字前可跨一個全形字格
                    active[s] = False


def bbox_of(mask):
    ys = np.where(mask.any(axis=1))[0]
    xs = np.where(mask.any(axis=0))[0]
    if len(ys) == 0:
        return None
    return [int(xs[0]), int(ys[0]), int(xs[-1]) + 1, int(ys[-1]) + 1]


# ---------------------------------------------------------------------------
# 規劃
# ---------------------------------------------------------------------------

RULE_EXT = 4            # 框線要跨出框外兩側各這麼多 px 才算
RULE_MAX_THICK = 6      # 框線（含反鋸齒）最粗幾 px


def _runs(flags):
    """布林序列裡連續 True 的區段 [(起, 迄)]（迄不含）。"""
    out = []
    start = None
    for i, v in enumerate(list(flags) + [False]):
        if v and start is None:
            start = i
        elif not v and start is not None:
            out.append((start, i))
            start = None
    return out


def _ink_rows(rgb, x1, x2, r1, r2, bg):
    """[r1, r2) 每一列在 [x1, x2) 裡有沒有不是底色的像素（布林陣列）。"""
    if r2 <= r1:
        return np.zeros(0, bool)
    seg = rgb[r1:r2, x1:x2].astype(np.float32)
    return (np.abs(seg - bg).sum(axis=2) > TEXT_DIFF * 0.75).any(axis=1)


def _line_bands(cov, full, keep_range):
    """full 的連續區段往兩側補上反鋸齒（cov ≥ 0.6）；粗過 RULE_MAX_THICK 的（色塊、照片）不要；
    和 keep_range（索引範圍）不相交的不要。回 [(起, 迄)]。"""
    out = []
    for a, b2 in _runs(full):
        while a > 0 and cov[a - 1] >= 0.6:
            a -= 1
        while b2 < len(cov) and cov[b2] >= 0.6:
            b2 += 1
        if b2 - a > RULE_MAX_THICK or b2 <= keep_range[0] or a >= keep_range[1]:
            continue
        out.append((a, b2))
    return out


def rule_trim(rgb, box, P, bg, W, H, pad):
    """框或外擴框蓋到細長的框線（卡片邊框、表格線：≤ RULE_MAX_THICK px 粗、一路跨出框外的直線）時校正框
    （0.14.4 密集圖：Claude 的框常偏下幾 px、包到卡片的下框線，甚至大半落在框線另一側的空白裡）：
    - 橫線穿過框：框裡的字在框線哪一側就把框移到那一側——框的這一邊縮到框線前，另一邊從框線起沿著有字的列
      往外找到字的盡頭（遇到整列空白就停，最多原框高＋3），框就貼著實際的字；外擴框也不越過框線。
    - 橫線只在外擴的範圍裡、直線（卡片左右框線）在框或外擴框裡：框與外擴框縮到框線之前。
    - 緊貼在外擴框外面的直線不縮框，只當成擦除區沿著字往左右長時擋住的邊界（不會被當成「沒擦完的標誌字」）。
    框線不擦、譯文不寫上去（paint 最後照原圖蓋回），擦除區也不沿著框線（常和字同色）一路長出去。
    框裡的字不會同時「幾乎佔滿一整列（一整行）、又一路跨出框外」。回 (box, P, 框線的矩形清單)。"""
    box, P = list(box), list(P)
    rules = []
    e = RULE_EXT
    T = RULE_MAX_THICK
    orig_h = box[3] - box[1]
    # ---- 橫線：[x1-4, x2+4) 這段九成以上不是底色、而且左右兩端也是 ----
    x1, x2 = box[0], box[2]
    if x1 - e >= 0 and x2 + e <= W:
        r1, r2 = max(0, P[1] - T - 2), min(H, P[3] + T + 2)
        seg = rgb[r1:r2, x1 - e:x2 + e].astype(np.float32)
        nb = np.abs(seg - bg).sum(axis=2) > TEXT_DIFF * 0.75
        cov = nb.mean(axis=1)
        full = (cov >= 0.9) & (nb[:, :e].mean(axis=1) >= 0.75) & (nb[:, -e:].mean(axis=1) >= 0.75)
        for a, b2 in _line_bands(cov, full, (P[1] - r1, P[3] - r1)):
            ra, rb = r1 + a, r1 + b2
            if ra < box[3] and rb > box[1]:
                # 框線穿過框：字在框線哪一側（緊貼框線那側有一段字的才算；兩側都有時看框裡哪側的字多）
                n_up = _ink_extent(_ink_rows(rgb, x1, x2, max(0, ra - orig_h - 3), ra, bg)[::-1])   # 從框線往上
                n_dn = _ink_extent(_ink_rows(rgb, x1, x2, rb, min(H, rb + orig_h + 3), bg))         # 從框線往下
                if n_up == 0 and n_dn == 0:
                    continue
                if n_up and n_dn:
                    up_side = int(_ink_rows(rgb, x1, x2, box[1], ra, bg).sum()) >= int(_ink_rows(rgb, x1, x2, rb, box[3], bg).sum())
                else:
                    up_side = n_up > 0
                if up_side:
                    box[1], box[3] = ra - n_up, ra
                    P[1], P[3] = max(0, box[1] - pad), ra
                else:
                    box[1], box[3] = rb, rb + n_dn
                    P[1], P[3] = rb, min(H, box[3] + pad)
            elif rb <= box[1]:
                P[1] = max(P[1], rb)                    # 框線在框上方的外擴範圍裡
            else:
                P[3] = min(P[3], ra)                    # 框線在框下方的外擴範圍裡
            rules.append([x1 - e, ra, x2 + e, rb])
    # ---- 直線：外擴框左右再寬 6px 範圍內，框的高度範圍九成以上不是底色、而且往上（或往下）一路延伸超過框高的六成
    #      （卡片的左右框線；字的直筆畫就算框偏了也只多出一兩 px） ----
    Y1, Y2 = box[1], box[3]
    reach = max(8, int(round(0.8 * (Y2 - Y1))))
    # 框貼著橫框線時，靠那條框線的 3 列不算（卡片的圓角：左右框線在那裡彎掉），往那一側的延伸也不看
    # （延伸範圍會含到橫框線本身，字的直筆畫接著橫框線就被當成直線）
    k1 = 3 if any(r[3] == Y1 for r in rules) else 0
    k2 = 3 if any(r[1] == Y2 for r in rules) else 0
    y1, y2 = (Y1 + k1, Y2 - k2) if Y2 - Y1 - k1 - k2 >= 3 else (Y1, Y2)
    w1, w2 = max(0, P[0] - e - 2), min(W, P[2] + e + 2)
    c1, c2 = max(0, w1 - T - 2), min(W, w2 + T + 2)

    def column_cover(q1, q2):
        if q1 < 0 or q2 > H or q2 <= q1:
            return np.zeros(c2 - c1, np.float32)
        seg = rgb[q1:q2, c1:c2].astype(np.float32)
        return (np.abs(seg - bg).sum(axis=2) > TEXT_DIFF * 0.75).mean(axis=0)
    if c2 > c1 and y2 > y1:
        cov = column_cover(y1, y2)
        up = column_cover(Y1 - reach, Y1) >= 0.9 if not k1 else np.zeros(c2 - c1, bool)
        dn = column_cover(Y2, Y2 + reach) >= 0.9 if not k2 else np.zeros(c2 - c1, bool)
        full = (cov >= 0.9) & (up | dn)
        for a, b2 in _line_bands(cov, full, (w1 - c1, w2 - c1)):
            ra, rb = c1 + a, c1 + b2
            if (ra + rb) / 2 >= (box[0] + box[2]) / 2:
                if ra - box[0] < 4:
                    continue                            # 縮了框就幾乎不剩：不是框線壓在框邊
                box[2] = min(box[2], ra)
                P[2] = min(P[2], ra)
            else:
                if box[2] - rb < 4:
                    continue
                box[0] = max(box[0], rb)
                P[0] = max(P[0], rb)
            rules.append([ra, y1 - e, rb, y2 + e])
    return box, P, rules


def _ink_extent(ink):
    """從框線那一側起算的「有字的列」延伸多遠：中間可隔 1 列空白，遇到連續 2 列空白就停；回列數（0＝沒有字）。"""
    n = 0
    blank = 0
    for i, v in enumerate(ink):
        if v:
            n = i + 1
            blank = 0
        else:
            blank += 1
            if blank >= 2 and n:
                break
            if blank >= 2 and not n and i >= 3:
                break   # 框線旁邊 3 列都沒有字：不是這一側
    return n

def across_sides(direction):
    """垂直於文字方向的兩邊（grow_erase 的邊索引：0 左、1 上、2 右、3 下）。"""
    return (1, 3) if direction == 'h' else (0, 2)


def keep_block(k):
    """純保護框（keep）→ 和一般塊同形的內部物件：不擦不寫，當成跳過的塊。"""
    return {'box': list(k['box']), 'dir': k['dir'], 'src': '', 'dst': '', 'keep': True}


# ---------------------------------------------------------------------------
# 框對齊（render-v6；plans/imt-lite-image-box-align.md）
# ---------------------------------------------------------------------------
# 模型給的橫書框有時整段往上（或往下）偏半行到一行：框只包到字的上半、或落在兩行之間。後面的規劃把框當真
# （空框跳過、字級看框裡的墨水高、擦字只補一點），結果少翻、字小、殘字。align_boxes 在 plan_blocks 之前把這種框
# 上下平移到它那一行字。每個門檻代表的狀態寫在常數旁。
#
# 安全方向：寧可不搬。該搬不搬＝退回 render-v5 的行為（少翻一句、字小、殘字——看得出來，而且空框會提示「有些沒翻」）；
# 不該搬卻搬了＝一行原文被擦掉換成別行的譯文、真正那一行留原文（內容看錯）。所以只有「框緣明確切過字、框裡完整的行
# 比該有的少、搬過去剛好包住、不切任何字」才搬；看不出明確的行（花背景、照片、漸層、色塊、框線、密排、注音）一律不動；
# 往上、往下搬一樣遠（方向相反的兩個合法候選位移一樣大；要搬的塊被留在原位時看它最近的可行搬法）時也不動——模稜兩可就不搬，
# 而且這塊當成沒翻（不擦不寫、不保護、
# 算進 missed，伺服器回 partial）：框夾在兩行中間、上一行又沒有框時，搬錯會把別行的原文換掉，照原框畫則兩行都擦壞。
# 已知不處理（危險方向）：兩塊都夾在兩行正中間、整組往上與整組往下總成本相同時，逐塊檢查抓不到，仍可能整組搬錯一行。
# 已知不處理（危險方向）：框偏超過半個行距、偏向的那一行沒有框而且字寬相近時，可能搬到那一行；整組框都偏到彼此的行上
# （整組錯一行）時，順序限制仍成立，可能整組一起搬錯。
# 已知不處理（安全方向）：偏移 < max(2px, 0.15 行高) 或 > 1.25 行的不搬；框整個落在行距空白裡不搬（照空框跳過）；
# 密排的行、帶注音的行、窗裡有橫線、底色不單純、徽章與色塊上的字、比那一行字矮的框、直書、透明底都不搬。
ALIGN_CUT_EM = 0.15         # 框緣切過一行字＝那一行在框外的部分 ≥ max(2px, 0.15 行高)；比這小的是框貼得緊、反鋸齒
ALIGN_CUT_MIN_PX = 2
ALIGN_MAX_SHIFT = 1.25      # 最多搬 1.25 行高：框還碰著它那一行、或只隔不到四分之一行；再遠就是框落在別處，不是「偏了」
ALIGN_MERGE_GAP = 0.2       # 一行字裡的空隙（「三」的橫畫之間、濁點、上標）≤ 0.2 行高，不把一行拆開；一般行距 ≥ 0.3 行高
ALIGN_LINE_MAX = 1.5        # 比 1.5 行高還高的段不是一行（大數字、圖、密排黏住的兩行）；一行字（含括號、下伸部）不到 1.3 行高
ALIGN_SOLID_FILL = 0.65     # 段內墨水過六成五＝實心色塊（徽章、色條、按鈕），不是字（同 _grow_scan 的 0.65；粗體小標 0.5～0.6）
ALIGN_PLAIN_MIN = 0.5       # 窗裡至少一半是底色＝單純底色（字的墨水佔一行面積三到五成，加上行距一定過半）
ALIGN_MIN_FILL = 0.5        # 換到的那一組行，在框寬範圍裡的字至少橫跨框寬一半（框寬是照它那一行字量的）
ALIGN_STAY_COST = 1.5       # 「切字卻不動」的成本：比這一塊自己任何合法搬動的位移成本（≤ ALIGN_MAX_SHIFT 行）貴；加上和鄰塊的
                            # 平滑項後不保證一定搬（鄰塊往反方向搬很多時、或上下鄰居都不搬而這塊要搬將近一行時，不動也會贏；
                            # 後者若兩個方向一樣遠，align_boxes 照「分不出」處理）
ALIGN_SMOOTH = 0.5          # 上下相鄰兩塊的位移每差一行高加 0.5：同一區域的框偏得差不多（只在接近同分時起作用）
ALIGN_KEEP_SINGLE_MAX = 1.6  # 沒有原文的保護框，高度不到 1.6 個參考行高才看得出是單行（單行約 1.0～1.3 行高、兩行至少 2）
ALIGN_AREA_BUDGET = 4.0     # 對齊最多掃「4 倍圖面積」的像素，之後的塊不量（框可以互相重疊，塊數再多掃描量也有上限）
ALIGN_NEAR = 36             # 接近底色（同 plan_blocks 的 near）
ALIGN_BG_SAMPLES = 60000    # 估窗的底色最多取這麼多點（一般的窗每隔一列一欄就不到這個數；只有接近滿版的大窗會取得更疏）


def _int_box(b, W, H):
    x1, y1, x2, y2 = b['box']
    return clamp_rect([math.floor(x1), math.floor(y1), math.ceil(x2), math.ceil(y2)], W, H)


def measure_lines(rgb, alpha, box, unit0, W, H):
    """框上下外加 ceil(ALIGN_MAX_SHIFT × unit0)＋3 列的窗裡，找出一行一行的字（只用在橫書）。
    回 None（看不出明確的行：透明、底色不單純、窗裡有橫線、有實心色塊）或 dict：
    lines＝完整看得到的行 [(上, 下)]（整張圖座標，下不含）、blocks＝其他不是行、但夠高的段（太高、碰到窗邊；
    框搬過去不能切到它們）、ink＝窗裡的墨水（拿掉整欄幾乎都是墨水的直線）、wy1＝窗的上緣、area＝窗的像素數。"""
    x1, y1, x2, y2 = box
    m = int(math.ceil(ALIGN_MAX_SHIFT * unit0)) + 3
    wy1, wy2 = max(0, y1 - m), min(H, y2 + m)
    if alpha is not None and bool((alpha[wy1:wy2, x1:x2] < 128).any()):
        return None   # 透明像素底下的 RGB 不是背景
    # 底色在取樣過的窗上估（至少每隔一列一欄、取樣最多約 ALIGN_BG_SAMPLES 點）；和底色的差用整數算（底色四捨五入到整數，
    # 省記憶體與時間）
    step = max(2, int(math.ceil(math.sqrt((wy2 - wy1) * (x2 - x1) / ALIGN_BG_SAMPLES))))
    bg = np.round(dominant_color(rgb[wy1:wy2:step, x1:x2:step].reshape(-1, 3).astype(np.float32))).astype(np.int16)
    e = RULE_EXT
    rx1, rx2 = max(0, x1 - e), min(W, x2 + e)
    # 窗左右各多 RULE_EXT（橫線要跨出框外）。逐色的 |值−底色| 查表（和 np.abs 逐像素算的結果相同，快得多）
    lut = np.abs(np.arange(256, dtype=np.int16)[:, None] - bg[None, :]).astype(np.uint8).reshape(1, 256, 3)
    dif = cv2.LUT(np.ascontiguousarray(rgb[wy1:wy2, rx1:rx2]), lut)
    dw = dif[:, :, 0].astype(np.int16) + dif[:, :, 1] + dif[:, :, 2]
    d = dw[:, x1 - rx1:x2 - rx1]
    if float((d <= ALIGN_NEAR).mean()) < ALIGN_PLAIN_MIN:
        return None   # 照片、漸層、花紋：不是單純底色
    # 橫線（表格格線、卡片框線；同 rule_trim 的定義）在窗裡：交給 rule_trim，框不動
    nb = dw > TEXT_DIFF * 0.75
    cov = nb.mean(axis=1)
    full = (cov >= 0.9) & (nb[:, :e].mean(axis=1) >= 0.75) & (nb[:, -e:].mean(axis=1) >= 0.75)
    if _line_bands(cov, full, (0, len(cov))):
        return None
    ink = d > TEXT_DIFF
    ink[:, ink.mean(axis=0) >= 0.9] = False   # 表格直線、卡片左右框線（同 rule_trim 的 0.9）不算字
    bw = x2 - x1
    rows = ink.sum(axis=1) >= max(2, 0.01 * bw)
    segs = []
    gap_max = max(1, int(ALIGN_MERGE_GAP * unit0))
    for a, c in _runs(rows):
        if segs and a - segs[-1][1] <= gap_max:
            segs[-1] = (segs[-1][0], c)
        else:
            segs.append((a, c))
    lines, blocks = [], []
    if segs:
        tallest = max(c - a for a, c in segs)
        for a, c in segs:
            if c - a < TEXT_BAND_MIN_SHARE * tallest:
                continue   # 框邊沾到的線頭、分開的小注音
            if float(ink[a:c].mean()) > ALIGN_SOLID_FILL:
                return None   # 實心色塊（徽章、色條）：交給 snap_to_badge／徽章分支
            if a == 0 or c == len(rows) or c - a > ALIGN_LINE_MAX * unit0:
                blocks.append((a + wy1, c + wy1))   # 看不到整行、或比一行高：不是候選，但搬過去不能切到它
            else:
                lines.append((a + wy1, c + wy1))
    return {'lines': lines, 'blocks': blocks, 'ink': ink, 'wy1': wy1, 'area': (wy2 - wy1) * bw}


def line_state(lines, top, bot):
    """框的上下緣 [top, bot) 對這些行：回 (完整在框裡的行數, 框緣切過的行數)。容差 tol＝max(ALIGN_CUT_MIN_PX, ALIGN_CUT_EM × 行高)：
    行在框外的部分不到 tol 算完整（框貼得緊、反鋸齒）。"""
    full = cut = 0
    for a, c in lines:
        if min(c, bot) - max(a, top) <= 0:
            continue
        tol = max(ALIGN_CUT_MIN_PX, ALIGN_CUT_EM * (c - a))
        if a >= top - tol and c <= bot + tol:
            full += 1
        else:
            cut += 1
    return full, cut


def _align_candidates(info, box, unit0, n_src, H):
    """一塊的候選位移 [(dy, 成本)]。錨點（不動）回 [(0, 0.0)]；要動的塊另有「不動」(0, ALIGN_STAY_COST)。"""
    lines = info['lines']
    if not lines:
        return [(0, 0.0)]
    x1, y1, x2, y2 = box
    hs = sorted(c - a for a, c in lines)
    line_h = float(np.median(hs))
    pitch = float(np.median([b[0] - a[0] for a, b in zip(lines, lines[1:])])) if len(lines) >= 2 else line_h * LINE_GAP
    n_exp = max(n_src, int(round((y2 - y1) / max(1.0, pitch))))
    full, cut = line_state(lines, y1, y2)
    if not cut or full >= n_exp:
        return [(0, 0.0)]   # 錨點：沒切字，或已經包住該包的行（框太高、沾到鄰行由既有的 strict 規則處理）
    out = [(0, ALIGN_STAY_COST)]
    ink, wy1 = info['ink'], info['wy1']
    for k in range(len(lines) - n_exp + 1):
        grp = lines[k:k + n_exp]
        dy = int(round((grp[0][0] + grp[-1][1]) / 2.0 - (y1 + y2) / 2.0))
        if dy == 0 or abs(dy) > ALIGN_MAX_SHIFT * unit0 or y1 + dy < 0 or y2 + dy > H:
            continue
        f, c = line_state(lines, y1 + dy, y2 + dy)
        if c or f != n_exp:
            continue   # 搬過去還切字、或放不進（只平移、不放大框）
        if line_state(info['blocks'], y1 + dy, y2 + dy)[1]:
            continue   # 搬過去切到比一行高的東西（大數字、圖）
        cols = np.where(ink[grp[0][0] - wy1:grp[-1][1] - wy1].any(axis=0))[0]
        if len(cols) == 0 or cols[-1] + 1 - cols[0] < ALIGN_MIN_FILL * (x2 - x1):
            continue   # 那組行在框寬範圍裡的字太短：不是這塊的那一行
        out.append((dy, abs(dy) / unit0))
    return out if len(out) > 1 else [(0, 0.0)]


def _area(a, b):
    w = min(a[2], b[2]) - max(a[0], b[0])
    h = min(a[3], b[3]) - max(a[1], b[1])
    return w * h if w > 0 and h > 0 else 0


def _sign(v):
    return (v > 0) - (v < 0)


def align_boxes(rgb, alpha, blocks, W, H):
    """在 plan_blocks 之前把橫書框上下對齊到真正那一行字（安全方向與已知不處理見上面的區段說明）。
    回 (新的塊清單, 每塊的 dy, 因掃描量預算沒量的塊數)。沒移動的塊原樣傳回同一個 dict；移動的塊換成新 dict、
    box 換成整數框（plan_blocks 的 floor／ceil 後只改 y）；因模稜兩可而不搬的塊（保護框除外）換成帶 ambiguous=True 的新 dict、
    框不變（plan_blocks 當成沒翻）。
    做法：每塊找窗裡的行（measure_lines）→ 只有「框緣切過字、框裡完整的行比該有的少」的塊有候選位移 →
    上下鏈（每塊連到正上方最近、左右重疊過窄者一半的塊）上動態規劃求總成本最小的一組位移
    （硬限制：上下順序不變、上一塊的下緣不比原本更深入下一塊）→ 最後每一對塊都檢查相交面積沒變大、
    上下順序不變，違反就把那一對所屬的整棵樹退回 dy＝0。"""
    n = len(blocks)
    boxes = [_int_box(b, W, H) for b in blocks]
    horiz = [b.get('dir') != 'v' for b in blocks]
    units = []
    for b, box in zip(blocks, boxes):
        n_src = max(1, b.get('src', '').count('\n') + 1)
        units.append((box[3] - box[1]) / n_src)
    ref = [units[i] for i in range(n) if horiz[i] and not blocks[i].get('keep') and blocks[i].get('src', '').strip()]
    ref_unit = float(np.median(ref)) if ref else None
    budget = ALIGN_AREA_BUDGET * W * H
    spent = 0
    capped = 0
    cands = []
    for i, b in enumerate(blocks):
        cands.append([(0, 0.0)])
        if not horiz[i]:
            continue
        box = boxes[i]
        n_src = max(1, b.get('src', '').count('\n') + 1)
        unit0 = units[i]
        if b.get('keep'):
            # 保護框沒有原文、行數無從得知：只在看得出是單行時對齊；其餘不動（維持現行行為）
            if ref_unit is None or box[3] - box[1] > ALIGN_KEEP_SINGLE_MAX * ref_unit:
                continue
            n_src, unit0 = 1, float(box[3] - box[1])
        m = int(math.ceil(ALIGN_MAX_SHIFT * unit0)) + 3
        area = (min(H, box[3] + m) - max(0, box[1] - m)) * (box[2] - box[0])
        if capped or spent + area > budget:
            capped += 1
            continue
        spent += area
        info = measure_lines(rgb, alpha, box, unit0, W, H)
        if info is not None:
            cands[i] = _align_candidates(info, box, unit0, n_src, H)
    if all(len(c) == 1 for c in cands):
        return list(blocks), [0] * n, capped

    # 上下鏈（只連橫書）：父＝上緣在它之上（或相同、排在前面）最近、左右重疊過窄者一半的塊
    order = sorted((i for i in range(n) if horiz[i]), key=lambda i: (boxes[i][1], i))
    parent = {}
    for k, i in enumerate(order):
        bi = boxes[i]
        for j in reversed(order[:k]):
            bj = boxes[j]
            ov = min(bi[2], bj[2]) - max(bi[0], bj[0])
            if ov >= 0.5 * min(bi[2] - bi[0], bj[2] - bj[0]):
                parent[i] = j
                break
    children = {i: [] for i in order}
    for c, p in parent.items():
        children[p].append(c)

    def ok(p, pdy, c, cdy):
        a, b = boxes[p], boxes[c]
        allow = max(0, a[3] - b[1])   # 原本就重疊的那幾 px
        return a[3] + pdy <= b[1] + cdy + allow and _sign((b[1] + cdy) - (a[1] + pdy)) == _sign(b[1] - a[1])

    def key(cost, dy):
        return (round(cost, 9), abs(dy), dy)

    table = {}   # i → [(dy, 子樹總成本, {子: 選的 dy})]
    for i in reversed(order):
        rows = []
        for dy, cost in cands[i]:
            tot, pick = cost, {}
            for c in children[i]:
                best = None
                for cdy, ccost, _ in table[c]:
                    if not ok(i, dy, c, cdy):
                        continue
                    v = ccost + ALIGN_SMOOTH * abs(cdy - dy) / max(1.0, units[c])
                    if best is None or key(v, cdy) < key(*best):
                        best = (v, cdy)
                if best is None:
                    tot = float('inf')
                    break
                tot += best[0]
                pick[c] = best[1]
            rows.append((dy, tot, pick))
        table[i] = rows
    dys = [0] * n
    tree = {}

    def assign(i, dy, root):
        tree[i] = root
        dys[i] = dy
        row = next(r for r in table[i] if r[0] == dy)
        for c, cdy in row[2].items():
            assign(c, cdy, root)
    for r in order:
        if r in parent:
            continue
        best = min(table[r], key=lambda row: key(row[1], row[0]))
        assign(r, best[0], r)

    # 模稜兩可就不搬：在鏈上其他塊的位移都已定的前提下，若另有一個「方向相反」、過得了和上一塊與下一塊硬限制的候選，
    # 而且兩者的位移一樣遠（|dy| 相同；只比這一塊自己搬多遠，不含平滑項——鄰塊的位移不能把明顯較近的那一行抵銷成平手）
    # → 這塊不搬，而且當成沒翻（plan_blocks 照空框跳過那條路：不擦不寫、不保護、算進 missed）：框緣切過兩行、分不出是哪一行，
    # 照它畫一定是壞的。例如模型漏了上一行的框、這塊的框正好夾在兩行中間。候選 dy 是四捨五入成整數後才比的：取整後相等就算
    # 平手，真實距離最多差 1px（例如 17.5 對 18.5，安全方向）。被上一塊占住而排除的候選不算（user-cache 的 ② 照舊搬）。
    # 被 DP 留在 0 的要搬的塊（上下鄰居都不搬時，平滑項讓兩個等距的搬法都比不搬貴）也照同一個條件看它最近的可行搬法
    def feasible(i, dy):
        p = parent.get(i)
        return (p is None or ok(p, dys[p], i, dy)) and all(ok(i, dy, c, dys[c]) for c in children[i])
    ambiguous = []
    for i in order:
        if dys[i]:
            if any(d == -dys[i] and feasible(i, d) for d, _ in cands[i]):
                ambiguous.append(i)
        elif len(cands[i]) > 1:
            # 要搬的塊（框緣切字、不是錨點）被留在 0：上下鄰居都不搬時，平滑項會讓兩個等距的搬法都比不搬貴。這時看它最近的
            # 可行搬法——往上、往下各有一個、一樣遠才算分不出；只有一邊最近（明顯比較靠近某一行、只是被硬限制或平滑項留在 0）不算
            ok_d = [d for d, _ in cands[i] if d and feasible(i, d)]
            if ok_d:
                m = min(abs(d) for d in ok_d)
                if m in ok_d and -m in ok_d:
                    ambiguous.append(i)
    for i in ambiguous:
        dys[i] = 0   # 和鄰塊的限制若因此不成立，下面的最後檢查會把整棵樹退回

    # 最後檢查：每一對（含直書、保護框、原本就相交的）移動後相交面積不比原本大、上下順序（左右有重疊的）不變；
    # 違反 → 這一對所屬的整棵樹退回 0（只退一塊會讓「一起搬才成立」的限制失效）。每輪至少一棵樹歸零，一定會停
    while True:
        moved = [i for i in range(n) if dys[i]]
        bad = set()
        for i in moved:
            ni = [boxes[i][0], boxes[i][1] + dys[i], boxes[i][2], boxes[i][3] + dys[i]]
            for j in range(n):
                if j == i or (dys[j] and j < i):
                    continue
                nj = [boxes[j][0], boxes[j][1] + dys[j], boxes[j][2], boxes[j][3] + dys[j]]
                worse = _area(ni, nj) > _area(boxes[i], boxes[j])
                if not worse and min(boxes[i][2], boxes[j][2]) > max(boxes[i][0], boxes[j][0]):
                    worse = _sign(nj[1] - ni[1]) != _sign(boxes[j][1] - boxes[i][1])
                if worse:
                    bad.update(t for t in (tree.get(i), tree.get(j)) if t is not None)
        if not bad:
            break
        for k in range(n):
            if tree.get(k) in bad:
                dys[k] = 0
    out = []
    marked = set(i for i in ambiguous if not blocks[i].get('keep'))   # 保護框本來就不擦不寫，不用標
    for i, b in enumerate(blocks):
        if dys[i]:
            nb = dict(b)
            x1, y1, x2, y2 = boxes[i]
            nb['box'] = [x1, y1 + dys[i], x2, y2 + dys[i]]
            out.append(nb)
        elif i in marked:
            out.append(dict(b, ambiguous=True))   # 框不動、只帶標記（plan_blocks 當成沒翻）
        else:
            out.append(b)
    return out, dys, capped


def busy_text(rgb, box, others, src, W, H):
    """花底（照片、漸層、紋理）上的原字色（render-v8）。回 (fg, bg, mask, edge, foreign 的結果)，分不出哪個是字就回 None；edge＝原字的描邊色，沒描邊是 None。

    花底的外圈主色不能當底色：照片每一處都不同色，漸層會被切散、反而是平塗的字最集中。所以改成把框內的顏色分群，
    找「框裡多、框外圈少、筆畫細、離周圍底色遠」的那一群當字。"""
    x1, y1, x2, y2 = box
    bw, bh = x2 - x1, y2 - y1
    if bw < 4 or bh < 4:
        return None
    line = max(6.0, min(bw, bh) / max(1, src.count('\n') + 1))
    m = max(4, int(round(0.35 * line)))
    ox1, oy1, ox2, oy2 = clamp_rect([x1 - m, y1 - m, x2 + m, y2 + m], W, H)
    around = np.ones((oy2 - oy1, ox2 - ox1), bool)
    for r in [box] + others:   # 別塊的框裡是別塊的字，不算周圍的底
        around[max(0, r[1] - oy1):max(0, r[3] - oy1), max(0, r[0] - ox1):max(0, r[2] - ox1)] = False
    ring = rgb[oy1:oy2, ox1:ox2][around].astype(np.float32)
    if len(ring) < 16:
        return None
    inside = rgb[y1:y2, x1:x2].astype(np.float32)
    flat = inside.reshape(-1, 3)
    rim = np.concatenate([inside[:2].reshape(-1, 3), inside[-2:].reshape(-1, 3), inside[:, :2].reshape(-1, 3), inside[:, -2:].reshape(-1, 3)])
    plate = dominant_color(rim)
    if float((apart(rim, plate) <= BUSY_NEAR).mean()) >= 0.6:
        ring = rim   # 畫面上的色塊（漫畫的白底說明框）：框內最外圈幾乎同色，那是底板；框外的畫面不能當底，不然字和底會對調
    sample = np.ascontiguousarray(flat[::max(1, len(flat) // 12000)])
    cv2.setRNGSeed(1)   # 同一張圖每次結果要一樣
    _, labels, _ = cv2.kmeans(sample, min(6, len(sample)), None,
                              (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 20, 1.0), 2, cv2.KMEANS_PP_CENTERS)
    labels = labels.reshape(-1)
    ground = np.median(ring, axis=0)
    k = max(3, int(round(0.4 * line)))
    centers = [np.median(sample[labels == i], axis=0) for i in range(int(labels.max()) + 1) if (labels == i).any()]
    reach = max([float(np.abs(c - ground).sum()) for c in centers] + [1.0])
    best = None
    flats = []
    for c in centers:
        near_c = None
        # 兩種量法取高的：①和字色幾乎同色（照片裡的亮處不會混進來）②從底色往字色走過一半（小字大半是反鋸齒的中間色）
        for near, ring_near in ((apart(inside, c) <= BUSY_NEAR, apart(ring, c) <= BUSY_NEAR),
                                (toward(inside, ground, c), toward(ring, ground, c))):
            s_in = float(near.mean())
            if s_in < 0.03:
                continue
            on_rim = float(np.concatenate([near[:2].ravel(), near[-2:].ravel(), near[:, :2].ravel(), near[:, -2:].ravel()]).mean())
            if near_c is None:   # 每色的第一種量法（幾乎同色）：認描邊、陰影用
                near_c = near
                if s_in >= 0.05:
                    flats.append((c, near, on_rim < 0.45 and float(ring_near.mean()) < 0.5 * s_in, on_rim < 0.45 and float(ring_near.mean()) < 0.8 * s_in))
            if on_rim > 0.35 or s_in > 0.5 or float(np.abs(c - ground).sum()) < 120:
                continue   # 框邊很多、或佔了框的一半以上：那是底，被字切碎了才顯得細
            # 比筆畫粗的整片（衣服、天空）不是字；邊界外當成沒有，框邊切到的筆畫才不會被算成整片
            solid = cv2.morphologyEx(near.astype(np.uint8), cv2.MORPH_OPEN, np.ones((k, k), np.uint8),
                                     borderType=cv2.BORDER_CONSTANT, borderValue=0)
            thin = 1.0 - float(solid.sum()) / max(1, int(near.sum()))
            far = float(np.abs(c - ground).sum()) / reach   # 字的邊緣也自成一群：取離底最遠的，不取邊緣色
            score = min(s_in, 0.2) / 0.2 * thin * max(0.0, 1.0 - float(ring_near.mean()) / s_in) * (0.5 + 0.5 * far)
            if best is None or score > best[0]:
                best = (score, c, near)
    if best is None or best[0] < BUSY_MIN_SCORE:
        return None
    _, c, mask = best
    edge = None
    mine = apart(inside, c) <= BUSY_NEAR
    rare = [q[2] for q in flats if q[0] is c]
    for o, near, o_rare, o_seldom in flats:
        if float(np.abs(o - c).sum()) < 200:
            continue
        if (between(o, ground, c) or between(c, ground, o)) and max(hug(near, mine), hug(mine, near)) < 0.7:
            continue   # 底和字之間的中間色是反鋸齒，不是描邊
        if wraps(mine, near, line) and any(rare) or shadow_of(near, mine, line):
            c, edge = o, c     # 最像字的其實是外圈的描邊或陰影，裡面、上層那色才是字
        elif wraps(near, mine, line) and o_rare or shadow_of(mine, near, line):
            edge = o
        elif o_seldom and hug(near, mine) >= 0.25 and hug(mine, near) >= 0.25:
            return None   # 兩色一路貼在一起（字和陰影），分不出哪個是字
        else:
            continue
        mask = mask | near | mine
        break
    d = apart(inside, ground)
    if edge is not None:
        fg = np.median(inside[apart(inside, c) <= BUSY_NEAR], axis=0)
    else:
        fg = np.median(inside[mask & (d >= np.percentile(d[mask], 70))], axis=0)   # 筆畫中心
    # 細筆畫較淡、不算同色：緊貼著字的也要擦
    mask = mask | (toward(inside, ground, c) & (cv2.dilate(mask.astype(np.uint8), np.ones((7, 7), np.uint8)) > 0))
    rest = flat[~mask.reshape(-1)]
    bg = np.median(rest if len(rest) >= 16 else ring, axis=0)
    if edge is None and float(np.abs(fg - bg).sum()) <= BUSY_NEAR:
        return None   # 和框裡其他地方幾乎同色：挑到的是底的紋理
    if edge is None and float((apart(inside, fg)[mask] <= BUSY_NEAR / 2).mean()) < BUSY_MIN_FLAT:
        return None   # 顏色一路漸變、沒有平塗的筆畫：挑到的是柔邊陰影
    return fg, bg, mask, edge, foreign(inside, ring)


def on_border(rgb, box, color):
    """框的最外 2 px 有多少是這個顏色。"""
    x1, y1, x2, y2 = box
    near = apart(rgb[y1:y2, x1:x2].astype(np.float32), color) <= BUSY_NEAR
    return float(np.concatenate([near[:2].ravel(), near[-2:].ravel(), near[:, :2].ravel(), near[:, -2:].ravel()]).mean())


def foreign(inside, ring):
    """框內哪些像素的顏色在周圍找不到（多色標題的其他字色、光暈、陰影）：字擦掉時一起擦，不然會留在譯文底下。"""
    cv2.setRNGSeed(1)
    pick = np.ascontiguousarray(ring[::max(1, len(ring) // 6000)])
    _, _, palette = cv2.kmeans(pick, min(12, len(pick)), None,
                               (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 20, 1.0), 1, cv2.KMEANS_PP_CENTERS)
    far = np.ones(inside.shape[:2], bool)
    for c in palette:
        near = apart(inside, c) <= BUSY_NEAR
        if float(near.mean()) <= 4 * float((apart(pick, c) <= BUSY_NEAR).mean()):   # 框裡多好幾倍的：伸出框外一點的筆畫
            far &= ~near
    return far


def between(o, a, b):
    v = b - a
    t = float((o - a) @ v) / max(float(v @ v), 1.0)
    return 0.15 < t < 0.9 and float(np.linalg.norm(o - (a + t * v))) <= 48


def hug(a, b):
    """b 的外圍（隔開 1 px 的反鋸齒）有多少是 a。"""
    b = b.astype(np.uint8)
    band = (cv2.dilate(b, np.ones((7, 7), np.uint8)) > 0) & (cv2.dilate(b, np.ones((3, 3), np.uint8)) == 0)
    return float((a & band).sum()) / max(1, int(band.sum()))


def wraps(a, b, line):
    """a 是不是 b 的描邊：b 的外圍幾乎都是 a（描邊細到量不出來時，看合起來的圖形最外一圈），而且 a 都緊貼著 b（整片的底色不會）。"""
    both = cv2.morphologyEx((a | b).astype(np.uint8), cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
    rim = (both > 0) & (cv2.erode(both, np.ones((3, 3), np.uint8)) == 0)
    total = max(1, int((rim & (a | b)).sum()))
    if not (hug(a, b) >= 0.7 and hug(b, a) < 0.6) and ((rim & a).sum() < 0.5 * total or (rim & b).sum() > 0.12 * total):
        return False
    r = max(2, int(round(0.2 * line)))
    close = cv2.dilate(b.astype(np.uint8), np.ones((2 * r + 1, 2 * r + 1), np.uint8)) > 0
    return float((a & close).sum()) >= 0.9 * float(a.sum())


def shadow_of(a, b, line):
    """b 是不是 a 的陰影：a 平移一點就蓋得住 b，反過來蓋不住（陰影被字擋掉一部分）。"""
    step = max(1, int(line // 32))   # 大字先縮小再比：位移格數和面積都跟著字級長，不縮會逾時
    a, b, line = a[::step, ::step], b[::step, ::step], line / step
    na, nb = int(a.sum()), int(b.sum())
    if nb < 0.15 * na or nb > na:
        return False
    r = max(2, int(round(0.12 * line)))
    H, W = a.shape
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            if not dx and not dy:
                continue
            ya, yb = max(0, dy), max(0, -dy)
            xa, xb = max(0, dx), max(0, -dx)
            h, w = H - abs(dy), W - abs(dx)
            if h < 4 or w < 4:
                continue
            if int((b[ya:ya + h, xa:xa + w] & a[yb:yb + h, xb:xb + w]).sum()) >= 0.85 * nb:
                return True
    return False


def spilled(rgb, box, P, fg, mask, line):
    """伸出框外的筆畫：外擴框裡和字色同色、而且和框內的字連著的像素。不擦的話，補底會把它的顏色暈回框裡。"""
    near = apart(rgb[P[1]:P[3], P[0]:P[2]].astype(np.float32), fg) <= BUSY_NEAR
    x1, y1 = box[0] - P[0], box[1] - P[1]
    inner = np.zeros(near.shape, bool)
    inner[y1:y1 + mask.shape[0], x1:x1 + mask.shape[1]] = mask
    outside = near.copy()
    outside[y1:y1 + mask.shape[0], x1:x1 + mask.shape[1]] = False
    n, labels = cv2.connectedComponents(outside.astype(np.uint8), connectivity=8)
    touch = np.zeros(n, bool)
    touch[np.unique(labels[cv2.dilate(inner.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0])] = True
    reach = max(14, int(round(0.25 * line)))   # 伸出去太遠、或一路連到外擴框邊緣的是畫面（輪廓線、框線），不是筆畫
    far = np.ones(near.shape, bool)
    far[max(0, y1 - reach):y1 + mask.shape[0] + reach, max(0, x1 - reach):x1 + mask.shape[1] + reach] = False
    far[0] = far[-1] = far[:, 0] = far[:, -1] = True
    touch[np.unique(labels[far])] = False
    touch[0] = False
    return touch[labels]


def apart(px, c):
    """每個像素和 c 的色差（三個色版差的總和）。一塊字要算幾十次，用 OpenCV 比 np.abs(px - c).sum(axis=-1) 快好幾倍。"""
    c = [float(q) for q in c]
    d = cv2.transform(px.reshape(-1, 1, 3), np.array([[1, 0, 0, -c[0]], [0, 1, 0, -c[1]], [0, 0, 1, -c[2]]], np.float32))
    return cv2.transform(np.abs(d, out=d), np.ones((1, 3), np.float32)).reshape(px.shape[:-1])


def toward(px, ground, c):
    """像素落在底色到 c 的線段附近、而且走過一半。"""
    g = [float(q) for q in ground]
    v = [float(q) - w for q, w in zip(c, g)]
    L2 = max(sum(q * q for q in v), 1.0)
    flat = px.reshape(-1, 1, 3)
    t = cv2.transform(flat, np.array([[q / L2 for q in v] + [-sum(q * w for q, w in zip(v, g)) / L2]], np.float32))
    np.clip(t, 0.0, 2.0, out=t)
    off = cv2.transform(cv2.merge([flat, t]), np.array([[1, 0, 0, -v[0], -g[0]], [0, 1, 0, -v[1], -g[1]], [0, 0, 1, -v[2], -g[2]]], np.float32))
    return ((t >= 0.5) & (cv2.transform(cv2.multiply(off, off), np.ones((1, 3), np.float32)) <= 48 * 48)).reshape(px.shape[:-1])


def contrast(a, b):
    """兩色（或一堆顏色對一色）的亮度對比，1～21（WCAG 的算法）。"""
    def lum(c):
        c = np.asarray(c, np.float32) / 255.0
        c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
        return c @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    la, lb = lum(a), lum(b)
    return (np.maximum(la, lb) + 0.05) / (np.minimum(la, lb) + 0.05)


def plan_blocks(rgb, alpha, blocks, W, H):
    plans = []
    for b in blocks:
        x1, y1, x2, y2 = b['box']
        box = clamp_rect([math.floor(x1), math.floor(y1), math.ceil(x2), math.ceil(y2)], W, H)
        snapped = None if b.get('keep') else snap_to_badge(rgb, box, W, H)
        if snapped is not None:
            box = snapped   # 框只蓋到徽章的一部分（小框常偏幾 px）：改用整個徽章
        bw, bh = box[2] - box[0], box[3] - box[1]
        pad = max(3, int(round(0.15 * min(bw, bh))))
        P = clamp_rect([box[0] - pad, box[1] - pad, box[2] + pad, box[3] + pad], W, H)
        plans.append({'block': b, 'box': box, 'pad': pad, 'P': P})

    for p in plans:
        box, P = p['box'], p['P']
        ring, ring_a, sides = ring_pixels(rgb, alpha, P, W, H)
        clear = bool(ring_a is not None and len(ring_a) and float((ring_a < 128).mean()) > 0.5)  # 底是透明的
        if len(ring) == 0:
            ring = rgb[P[1]:P[3], P[0]:P[2]].reshape(-1, 3).astype(np.float32)
        if ring_a is not None and not clear:
            opaque = ring[ring_a >= 128]
            if len(opaque) >= 8:
                ring = opaque
        bg = dominant_color(ring)
        ring_d = np.abs(ring - bg)
        spread = float(np.mean(ring_d))
        near = float((ring_d.sum(axis=1) <= 36).mean())
        clean_sides = sum(1 for s in sides if len(s) and float((np.abs(s - bg).sum(axis=1) <= 36).mean()) >= 0.8)
        p['rules'] = []
        if not p['block'].get('keep') and not clear:
            box2, P2, p['rules'] = rule_trim(rgb, box, P, bg, W, H, p['pad'])
            if P2 != P:
                # 框校正過（移到框線另一側、縮到框線前）：外圈改照新的外擴框重取，框線本身不算外圈
                box, P = box2, P2
                ring, ring_a, sides = ring_pixels(rgb, alpha, P, W, H, exclude=p['rules'])
                if ring_a is not None:
                    opaque = ring[ring_a >= 128]
                    if len(opaque) >= 8:
                        ring = opaque
                if len(ring) >= 8:
                    bg = dominant_color(ring)
                    ring_d = np.abs(ring - bg)
                    spread = float(np.mean(ring_d))
                    near = float((ring_d.sum(axis=1) <= 36).mean())
                    clean_sides = sum(1 for s in sides if len(s) and float((np.abs(s - bg).sum(axis=1) <= 36).mean()) >= 0.8)
            box = box2
            p['box'], p['P'] = box, P
        inside = rgb[box[1]:box[3], box[0]:box[2]].astype(np.float32)
        d = np.abs(inside - bg).sum(axis=2)
        tmask = (alpha[box[1]:box[3], box[0]:box[2]] >= 128) if clear else d > TEXT_DIFF
        inner = None
        found = tried = None
        if float(tmask.mean()) > 0.45 and (clear or float((d <= 36).mean()) <= 0.3):
            # 框裡大半是另一個底色（徽章、按鈕上的字；透明圖上的不透明色塊）：底色改取框內主色，
            # 字＝框內和兩種底色都不像的像素
            other = tmask if clear else d > 36
            bg_in = dominant_color(inside[other])
            d_in = np.abs(inside - bg_in).sum(axis=2)
            m_in = (d_in > TEXT_DIFF) & other
            # 字只取比底色亮（或暗）的那一邊：徽章旁邊黏著的圖示（例如深色的玫瑰）不當成字
            lum = inside @ np.array([0.299, 0.587, 0.114], np.float32)
            lb = luminance(bg_in)
            lighter = int(((lum > lb + 40) & m_in).sum()) >= int(((lum < lb - 40) & m_in).sum())
            m_in &= (lum > lb + 20) if lighter else (lum < lb - 20)
            if not clear and near < 0.45 and not p['block'].get('keep'):
                # render-v8：外圈沒有主色（漸層、紋理）時，「和外圈不像」的那一大半可能就是粗筆畫本身。框裡的主色是細筆畫、
                # 又沒有描邊 → 那是字不是徽章，不然字色和底色會對調；真的徽章是整片，busy_text 會挑到徽章裡的字
                others = [q['box'] for q in plans if q is not p]
                found = busy_text(rgb, box, others, p['block'].get('src', ''), W, H)
                tried = (box, others, found)
                if found is not None and (found[3] is not None or float(np.abs(found[0] - bg_in).sum()) >= 120 or on_border(rgb, box, found[0]) > 0.2):   # 字幾乎不碰框邊；碰很多的是徽章的底（金牌）
                    found = None
            if found is None and 5 < int(m_in.sum()) < 0.6 * m_in.size and (clear or float(np.abs(bg_in - bg).sum()) > TEXT_DIFF):
                if not_badge_shape(rgb, alpha, P, bg, clear):
                    # A120 類 4：框裡大半不是外面的底色，但那不是一塊凸的色塊（帶黑描邊、陰影的大標誌字）：
                    # 不當成徽章（不然黑邊被當成徽章色、字的內層被塗黑，整塊變成黑影）。比照標誌字（logo_like）
                    # 保留原圖不翻、整個外擴框保護起來（安全方向：寧可不翻）
                    p['outlined'] = True
                else:
                    inner = bg_in
                    bg, d, tmask, clear = bg_in, d_in, m_in, False
        fg = None
        if int(tmask.sum()) > 5:
            if clear:
                fg = np.median(inside[tmask], axis=0)
            else:
                # 字色取筆畫中心（離底色最遠的那 30%）：小字的反鋸齒像素多，整體中位數會偏淡
                core = inside[tmask & (d >= np.percentile(d[tmask], 90 if inner is not None else 70))]   # 徽章裡的小字更淡，取更極端的
                fg = np.median(core, axis=0)
        measured = fg is not None and (clear or float(np.abs(fg - bg).sum()) >= 120)
        if not measured:
            fg = np.array([0, 0, 0], np.float32) if luminance(bg) > 128 else np.array([255, 255, 255], np.float32)
        # 單色底：外圈平均差小，或外圈七成以上是底色，或至少兩邊幾乎全是底色（框旁邊貼著照片也算），
        # 或外圈將近一半是底色、而框內四邊（2px）大多是底色——框稍大、外圈一邊碰到照片或旁邊一行字時
        # 或框裡六成以上就是底色（框外圈一邊貼著照片、另一邊是別行字，外圈不準時看框裡）
        inner_share = border_share(inside, bg) if inner is None and not clear else 0.0
        inside_bg = float((d <= 36).mean()) if inner is None and not clear else 0.0
        # 0.14.4 密集圖：或外圈除了底色就只有和字同色的筆畫（框偏了碰到上下沒有框的大數字、別行字）——不是照片
        ring_plain = 0.0
        if measured and inner is None and not clear and len(ring):
            _, ring_foreign = classify(ring, bg, fg)
            ring_plain = 1.0 - float(ring_foreign.mean())
        solid = (spread < SPREAD_SOLID or near >= 0.7 or (clean_sides >= 2 and near >= 0.4)
                 or (near >= 0.45 and inner_share >= 0.6) or (near >= 0.25 and inside_bg >= 0.6)
                 or (near >= 0.25 and ring_plain >= 0.95)) and not clear and inner is None and found is None
        ink = bbox_of(tmask) if int(tmask.sum()) >= 30 else None
        if ink is not None:
            ink = [ink[0] + box[0], ink[1] + box[1], ink[2] + box[0], ink[3] + box[1]]
        p.update({'bg': bg, 'fg': fg, 'measured': measured, 'solid': solid, 'clear': clear, 'inner': inner is not None,
                  'busy': not solid and not clear and inner is None,
                  'mask': tmask, 'E': list(P), 'grown': 0, 'ink': ink,
                  'bands': ink_bands(tmask, p['block']['dir']),
                  'skip': False})
        # 譯文與原文相同（例如價格 ¥4,500 → ￥4,500）、照片上的小裝飾字：不動那一塊。但框裡的字行比原文行數多時
        # （框歪了、包到別塊漏掉的一行）照常擦掉重寫，不然那一行別人的原文會被當成「不動」而留下來
        b = p['block']
        n_src = max(1, b.get('src', '').count('\n') + 1)
        # 框裡幾乎沒有字（框放錯地方）：沒有東西可擦，寫上去只會在空白處多一段重複的譯文
        empty = not clear and float((d > TEXT_DIFF).mean()) < 0.03
        # render-v6：align_boxes 判定模稜兩可（框夾在兩行正中間、分不出是哪一行）的塊照它畫一定是壞的：和空框走同一條路
        empty = empty or bool(b.get('ambiguous'))
        p['keep'] = bool(b.get('keep'))   # 純保護框：一律不動
        deliberate = p['keep'] or rotated_tiny(b) or (same_text(b) and p['bands'] <= n_src) or bool(p.get('outlined'))
        p['skip'] = deliberate or empty
        # render-v6：空框跳過（框對齊之後仍落在空白處——模型給的位置是錯的）不是刻意保留原文：記成 missed（伺服器回 partial），
        # 它的範圍也不保護（框是錯的；保護它會擋住別塊擦自己的原文、甚至把別塊的原文補回來）
        p['empty'] = bool(empty) and not deliberate

        if p['busy'] and not p['skip']:
            others = [q['box'] for q in plans if q is not p]
            if tried is not None and tried[:2] == (box, others):
                found = tried[2]   # 上面算過同一個框：大圖上每塊重算一次會讓整張慢一倍
            elif found is None:
                found = busy_text(rgb, box, others, b.get('src', ''), W, H)
            p['tinted'] = found is not None   # 沒找到＝分不出字色：draw_block 照舊白字黑邊
            if found is not None:
                if float(np.abs(found[0] - bg).sum()) < 120 or float(tmask.mean()) > 0.7 or found[3] is not None:
                    p['mask'] = found[2] | found[4]   # 原本把字當成底、或整個框都當成字：照字色重取要擦的筆畫
                p['fg'], p['bg'] = found[0], found[1]
                p['spill'] = spilled(rgb, box, P, found[0] if found[3] is None else found[3], found[2],
                                     min(box[2] - box[0], box[3] - box[1]) / max(1, b.get('src', '').count('\n') + 1))
                p['edge'] = found[3]
                ys, xs = np.where(found[2])
                p['strokes'] = (float(found[2].sum()) / max(1, (np.ptp(ys) + 1) * (np.ptp(xs) + 1)), int(np.ptp(ys)) + 1)

    _rule_mask[0] = None
    if any(p['rules'] for p in plans):
        m = np.zeros((H, W), bool)
        for p in plans:
            for r in p['rules']:
                rx1, ry1, rx2, ry2 = clamp_rect(r, W, H)
                m[ry1:ry2, rx1:rx2] = True
        _rule_mask[0] = m

    # 單色底且量得到字色：擦除區往外長；文字區 T＝原框，長出去的邊跟到最後有筆畫的位置。
    # 不能長進任何別塊的文字區（還沒處理的是原框、處理過的是長過的 T；包括已經和自己外擴框相交的），
    # 兩塊不會沿著同一行筆畫互相長進對方、把譯文畫在同一處
    for p in plans:
        p['T'] = list(p['box'])
    # 跳過的塊（原文留著）：文字區＝原框 ∪ 它自己伸出框外的筆畫（框常偏一點；照擦除區往外長的規則找，
    # 沿文字方向最多 2.5 個字、垂直方向 0.3 行）。這塊範圍別塊不擦、擦到的也會補回
    for p in plans:
        if p.get('outlined'):
            # 描邊的標誌字（類 4）：比照 logo_like，整個外擴框當成跳過的塊保護起來——但大框的外擴框常伸進旁邊別塊的框
            # （例如標誌字上下緊貼的小字），那幾邊縮回到別塊的框之前：別塊照常擦自己的原文、寫自己的譯文
            p['T'] = trim_against(list(p['P']), [q['box'] for q in plans if q is not p and not q['skip']])
            continue
        if p['skip'] and p['measured'] and p['solid'] and not p['empty']:   # 空框（render-v6）不保護
            box = p['box']
            unit = max(1, (box[3] - box[1]) if p['block']['dir'] == 'h' else (box[2] - box[0]))
            along, across = max(4, int(round(2.5 * unit))), max(3, int(round(0.3 * unit)))
            mg = [along, across, along, across] if p['block']['dir'] == 'h' else [across, along, across, along]
            others = [q['box'] for q in plans if q is not p and not q['empty']] + p['rules']   # 不長進別塊的原框、不沿著框線長
            E, _, _ = grow_erase(rgb, box, p['bg'], p['fg'], others, W, H, mg, max(3, int(round(0.6 * unit))), box,
                                 strict=across_sides(p['block']['dir']), gap_strict=max(1, int(round(0.12 * unit))))
            p['T'] = clamp_rect([min(box[0], E[0]), min(box[1], E[1]), max(box[2], E[2]), max(box[3], E[3])], W, H)
    for i, p in enumerate(plans):
        if p['skip']:
            continue   # 文字區上面已經定了
        box = p['box']
        T = list(box)
        if p['solid'] and p['measured']:
            guard = [q['T'] for j, q in enumerate(plans) if j != i and not q['empty']] + p['rules']
            bw, bh = box[2] - box[0], box[3] - box[1]
            b = p['block']
            n_lines = max(1, b.get('src', '').count('\n') + 1)
            bands = p['bands']
            seen = min(n_lines, bands) if bands else n_lines
            unit = (bw if b['dir'] == 'v' else bh) / seen   # 一行（直排一欄）有多高：用框裡實際看到的行數算
            p['unit'] = unit
            gap_limit = max(3, int(round(0.6 * unit)))
            P = p['P']
            if logo_like(rgb, P, box, p['bg'], p['fg'], unit, b['dir']):
                # 標誌字（粗大的實心字形、沿著文字方向跨出框外）：擦不乾淨也不該換掉，保留原圖並保護起來
                p['skip'] = True
                p['unerasable'] = True
                p['T'] = list(P)
                continue
            # 沿著文字方向最多長 2.5 個字（框太窄的殘字）；垂直方向最多 0.3 行（只補被切到的筆畫），
            # 不會把框旁邊另一行沒被翻譯的字（例如本來就是目標語言）一起擦掉——
            # 只有原文的行數比框裡看到的多（框漏了幾行）時，才放寬到漏掉的行數
            along = max(4, int(round(2.5 * unit)), int(round(0.6 * (bw if b['dir'] == 'h' else bh))))   # 長的一行可長到框長的 60%
            across = max(3, int(round(0.3 * unit)))
            if bands and n_lines > bands:
                across = max(across, int(round((n_lines - bands + 0.5) * unit)))
            max_grow = [along, across, along, across] if b['dir'] == 'h' else [across, along, across, along]
            # 筆畫碰到框的上／下緣（直排是左／右緣）：那一行被框切到，垂直方向那一邊放寬到一行
            m = p['mask']
            if m.size:
                edges = (m[0, :].any(), m[-1, :].any()) if b['dir'] == 'h' else (m[:, 0].any(), m[:, -1].any())
                lo_s, hi_s = (1, 3) if b['dir'] == 'h' else (0, 2)
                if edges[0]:
                    max_grow[lo_s] = max(max_grow[lo_s], int(round(unit)))
                if edges[1]:
                    max_grow[hi_s] = max(max_grow[hi_s], int(round(unit)))
            # 垂直方向只補和框裡筆畫連著的那一截（見 grow_erase 的 strict）；框漏了幾行時照舊放寬（行與行之間有空白）
            missing_lines = bool(bands and n_lines > bands)
            strict = () if missing_lines else across_sides(b['dir'])
            gap_strict = max(1, int(round(0.12 * unit)))
            # 直書：只跑這一次（現行規則）。橫書：這一次是 cut 的保護探測（A120 修訂 1-1）——只用來決定要不要整塊跳過，
            # 參數和結果都和改版前逐位元相同；沒有 cut 時，下面再用新規則重算真正的擦除區
            E, grown, cut = grow_erase(rgb, P, p['bg'], p['fg'], guard, W, H, max_grow, gap_limit, box,
                                       strict=strict, gap_strict=gap_strict)
            along_sides = (0, 2) if b['dir'] == 'h' else (1, 3)
            if any(cut[s] for s in along_sides):
                # 沿著文字方向緊接著是擦不掉的深色實心字（標誌字）：寫上去只會和殘塊疊在一起，
                # 這塊保留原圖；它的筆畫範圍當成跳過的塊保護起來
                p['skip'] = True
                p['unerasable'] = True
                p['T'] = clamp_rect([min(box[0], E[0]), min(box[1], E[1]), max(box[2], E[2]), max(box[3], E[3])], W, H)
                continue
            if b['dir'] == 'h':
                # A120 類 2、3：新規則（只認「框裡這一行字」）重算擦除區；這次掃描自己設出的 cut 不採用
                text = text_components(rgb, box, P, p['bg'], p['fg'], max_grow, gap_strict, max(3, int(round(0.3 * unit))))
                if text is not None:
                    text['along'] = along_sides
                    text['cross'] = along_cross(text, box, b.get('src', ''), along_sides)
                    E, grown, _ = grow_erase(rgb, P, p['bg'], p['fg'], guard, W, H, max_grow, gap_limit, box,
                                             strict=strict, gap_strict=gap_strict, text=text)
            p['E'], p['grown'] = E, grown
            T = [E[0] + 2 if E[0] < P[0] else T[0], E[1] + 2 if E[1] < P[1] else T[1],
                 E[2] - 2 if E[2] > P[2] else T[2], E[3] - 2 if E[3] > P[3] else T[3]]
            T = trim_objects(rgb, clamp_rect(T, W, H), p['bg'], p['fg'], unit, box, b['dir'])
        T = trim_against(T, [q['T'] for j, q in enumerate(plans) if j != i and q['skip'] and not q['empty']])
        p['T'] = clamp_rect(T, W, H)
    return plans


def trim_objects(rgb, T, bg, fg, unit, box, direction='h'):
    """文字區的邊緣有伸進來的實心物體（照片一角）時，從那一邊縮回來，譯文不寫到照片上（每邊最多縮到剩一半）。
    原文本來就疊在上面的裝飾不算（見 blocking_mask）。"""
    obj = blocking_mask(rgb, T, bg, fg, unit, box, direction)
    if not obj.any():
        return T
    x1, y1, x2, y2 = T
    t, b, l, r = 0, obj.shape[0], 0, obj.shape[1]
    while t < b - 1 and t < obj.shape[0] // 2 and obj[t, l:r].mean() > 0.15:
        t += 1
    while b - 1 > t and obj.shape[0] - b < obj.shape[0] // 2 and obj[b - 1, l:r].mean() > 0.15:
        b -= 1
    while l < r - 1 and l < obj.shape[1] // 2 and obj[t:b, l].mean() > 0.15:
        l += 1
    while r - 1 > l and obj.shape[1] - r < obj.shape[1] // 2 and obj[t:b, r - 1].mean() > 0.15:
        r -= 1
    return [x1 + l, y1 + t, x1 + r, y1 + b]


def trim_against(T, others):
    """文字區的邊伸進跳過的塊（原文留著）的筆畫範圍時，從那一邊縮回來（只縮重疊的那一邊、最多縮到剩一半）。"""
    T = list(T)
    for o in others:
        if not intersects(T, o):
            continue
        ov_h = min(T[3], o[3]) - max(T[1], o[1])
        ov_w = min(T[2], o[2]) - max(T[0], o[0])
        if ov_h <= ov_w:   # 上下相疊
            if (o[1] + o[3]) / 2 > (T[1] + T[3]) / 2:
                T[3] = max((T[1] + T[3]) // 2, o[1])
            else:
                T[1] = min((T[1] + T[3]) // 2, o[3])
        else:              # 左右相疊
            if (o[0] + o[2]) / 2 > (T[0] + T[2]) / 2:
                T[2] = max((T[0] + T[2]) // 2, o[0])
            else:
                T[0] = min((T[0] + T[2]) // 2, o[2])
    return T


def band_runs(mask, direction):
    """框裡每一行字（橫排看列、直排看欄）的高度：連續有字形像素的一段算一行，太薄（不到 2px）的不算。"""
    if mask.size == 0:
        return []
    lines = mask.any(axis=1) if direction == 'h' else mask.any(axis=0)
    runs = []
    run = 0
    for v in list(lines) + [False]:
        if v:
            run += 1
        else:
            if run >= 2:
                runs.append(run)
            run = 0
    return runs


def ink_bands(mask, direction):
    return len(band_runs(mask, direction))


def norm_text(s):
    """比較原文與譯文用：全形／半形統一（NFKC：￥→¥、／→/、！→!、，→,）、拿掉空白與千分位逗號。"""
    s = unicodedata.normalize('NFKC', s)
    return ''.join(ch for ch in s if not ch.isspace() and ch not in ',、')


def same_text(b):
    return norm_text(b.get('src', '')) == norm_text(b['dst'])


def rotated_tiny(b):
    """很小、比寬還高的「橫排」塊：通常是照片上斜放或直放的裝飾字（例如商品上的 open!），重寫只會變成碎字，不動。"""
    x1, y1, x2, y2 = b['box']
    w, h = x2 - x1, y2 - y1
    return b['dir'] == 'h' and h > 1.3 * w and max(w, h) < 48


def is_missed(p):
    """跳過的塊算不算「沒翻」（missed，伺服器回 partial）：模型給了譯文、圖上卻還是原文，又不是刻意保留的。
    空框、譯文一個字都畫不出；render-v7 起加上擦不乾淨而保留原圖的標誌字（描邊、logo_like、沿文字方向 cut）——
    譯文等於原文、照片上的小裝飾字（rotated_tiny）本來就不用動，不算。"""
    if p.get('empty') or p.get('unrenderable'):
        return True
    b = p['block']
    return bool(p.get('outlined') or p.get('unerasable')) and not same_text(b) and not rotated_tiny(b)


def alignment_of(i, plans, W):
    p = plans[i]
    if p['block']['dir'] != 'h':
        return 'center'
    a = p['box']
    tol = max(4, 0.01 * W)
    left = right = 0
    for j, q in enumerate(plans):
        if j == i or q['block']['dir'] != 'h' or q.get('empty'):   # 空框（框是錯的）不當對齊的參考
            continue
        b = q['box']
        if a[1] < b[3] and b[1] < a[3]:
            continue      # 同一高度：不是上下疊的
        gap = max(b[1] - a[3], a[1] - b[3])
        if gap > 1.5 * min(a[3] - a[1], b[3] - b[1]):
            continue
        same_l = abs(a[0] - b[0]) <= tol
        same_r = abs(a[2] - b[2]) <= tol
        if same_l and not same_r:
            left += 1
        elif same_r and not same_l:
            right += 1
    if left and not right:
        return 'left'
    if right and not left:
        return 'right'
    return 'center'


def expand_down_up(T, need_h, occupied, W, H, max_h, row_ok=None):
    """把 T 往下（不夠再往上）長到 need_h 高；只能長進「圖內、不碰 occupied、row_ok(y) 成立」的空間。回新的 T。
    每長一列都和所有別塊的佔用區比（包括已經和 T 相交的：相鄰框的外擴擦除框常和 T 重疊幾 px）。"""
    x1, y1, x2, y2 = T
    target = min(max_h, need_h)

    def free(y):
        row = [x1, y, x2, y + 1]
        return not any(intersects(row, r) for r in occupied) and (row_ok is None or row_ok(y))
    extra = max(0, int(math.ceil(target - (y2 - y1))))
    while extra > 0 and y2 < H and free(y2):
        y2 += 1
        extra -= 1
    while extra > 0 and y1 > 0 and free(y1 - 1):
        y1 -= 1
        extra -= 1
    return [x1, y1, x2, y2]


def clean_row_checker(rgb, p):
    """單色底擴框只長進乾淨的列（幾乎全是底色：不蓋到照片，也不蓋到不在任何一塊裡的字）；
    自己擦除區裡的列，只要預定文字寬度內沒有擦除時會保留的照片就算乾淨。"""
    x1, x2 = p['T'][0], p['T'][2]
    E = p['E']
    keep = []   # 擦除時會保留的實心物體（照片），只在需要時算一次

    def ok(y):
        if E[1] <= y < E[3]:
            # 自己的擦除區：殘筆畫會被擦掉、不算佔用，但擦除時保留的照片仍是佔用
            if not keep:
                keep.append(blocking_mask(rgb, E, p['bg'], p['fg'], p.get('unit') or max(1, p['box'][3] - p['box'][1]), p['box'],
                                          p['block']['dir']))
            row = keep[0][y - E[1], max(0, x1 - E[0]):max(0, x2 - E[0])]
            return int(row.sum()) <= max(2, 0.02 * len(row))
        px = rgb[y, x1:x2].astype(np.float32)
        return int((np.abs(px - p['bg']).sum(axis=1) > TEXT_DIFF * 0.75).sum()) <= max(2, 0.02 * len(px))
    return ok


def layout_blocks(rgb, plans, lang, W, H, stats):
    # 佔用區＝各塊的文字區（原框＋長出去的邊；擴框後換成擴後的框；略過的塊＝原文留著的原框）。
    # 擴框不能碰到任何一塊的佔用區，兩段譯文才不會畫在同一處。不用擦除框：外擴的邊常和旁邊的框重疊幾 px，
    # 用它會讓旁邊（左右）那塊也擋住往下擴；擦除區重疊只是同一片底色被填兩次，不會疊字
    occupied = [list(p['T']) for p in plans]
    for i, p in enumerate(plans):
        if p['skip']:
            continue
        b = p['block']
        text = b['dst']
        T = p['T']
        tw, th = T[2] - T[0], T[3] - T[1]
        bold = False
        if p['solid'] and p['ink'] is not None:
            ink = p['ink']
            area = max(1, (ink[2] - ink[0]) * (ink[3] - ink[1]))
            density = float(p['mask'].sum()) / area
            line_px = (ink[3] - ink[1]) / max(1, b.get('src', '').count('\n') + 1)
            bold = density > 0.36 and line_px >= 18
        elif p.get('tinted') and b['dir'] == 'h':
            density, tall = p['strokes']
            bold = density > 0.36 and tall / max(1, b.get('src', '').count('\n') + 1) >= 18
        fpath = font_path_for(lang, text, bold)
        p['fpath'] = fpath
        # 擦掉原文之前先確認譯文畫得出來：一個字都畫不出（例如罕見漢字的人名）→ 保留原文不擦；
        # 部分缺字 → 缺的字畫「〓」，stats 記一筆部分渲染
        state = renderability(text, get_font(fpath, MIN_FONT))   # 有意義的替代字（‥→..）也算畫得出來
        if state == 'none':
            p['skip'] = True
            p['unrenderable'] = True   # render-v6（D2＝b）：模型給了譯文、圖上卻還是原文，算進 missed
            continue
        if state == 'partial':
            stats['partial'] += 1
        p['align'] = alignment_of(i, plans, W)
        others = [r for j, r in enumerate(occupied) if j != i and not plans[j].get('empty')]   # 空框（render-v6）不佔位

        # 字級上限：框高（單行 0.85）與原文墨水高度（單行 ×1.2、多行取行距）取小
        n_src = max(1, b.get('src', '').count('\n') + 1)
        # 單行：以原框高為準（文字區往上下長過時，長出去的多半是殘筆畫或旁邊的圖形，不代表字更大）；
        # 徽章裡的字比徽章矮一截（上下有留白）
        cap = min(th, p['box'][3] - p['box'][1]) * (0.7 if p['inner'] else 0.85) if n_src == 1 else th
        if p['ink'] is not None and b['dir'] == 'h' and not p['busy']:
            n_ink = max(n_src, p['bands'])   # 框裡看到的行比原文多（框包到別的行）：照看到的行數算每行多高
            cap = min(cap, (p['ink'][3] - p['ink'][1]) * (1.2 if n_ink == 1 else 1.0 / n_ink))
            runs = band_runs(p['mask'], 'h')
            if len(runs) >= 2:   # 多行：每行字的實際高度取中位數（黏到圖形而變高的那一行不影響）
                cap = min(cap, float(np.median(runs)) * 1.3)
        cap = max(MIN_FONT, cap)

        vertical = b['dir'] == 'v' and th > 1.5 * tw and lang in CJK_LANGS
        if vertical:
            vcap = max(MIN_FONT, min(tw * 0.95, (p['ink'][2] - p['ink'][0]) * 1.25 if p['ink'] else tw))
            r = fit_vertical(text, fpath, tw, th, MIN_FONT, vcap)
            if r:
                p['mode'] = 'v'
                p['fit'] = r
                p['Tf'] = T
                stats['vertical'] += 1
                continue
        r = fit_horizontal(text, fpath, tw, th, MIN_FONT, cap)
        if n_src == 1 and '\n' not in text.strip():
            # 原文一行：寧可小一點也維持一行（小框裡斷成兩行會擠成看不懂的直排碎字），除非一行要縮到不到換行字級的 3/4
            one = fit_one_line(text, fpath, tw, th, LAST_FONT, cap)
            if one and (r is None or (len(r['lines']) > 1 and one['size'] >= 0.75 * r['size'])):
                r = one
        if r:
            p['mode'] = 'h'
            p['fit'] = r
            p['Tf'] = T
            continue
        # 放不下：用下限字級算需要多高，往下／往上擴（不碰別塊、最多原框高 2.5 倍）
        font = get_font(fpath, MIN_FONT)
        need = block_height(len(wrap_text(text, font, tw)), MIN_FONT) + 2
        T2 = T if p['inner'] else expand_down_up(T, need, others, W, H, max(th * EXPAND_MAX, MIN_FONT * 1.5),
                                                 clean_row_checker(rgb, p) if p['solid'] else None)
        p['expanded'] = T2 != T
        if p['expanded']:
            stats['expanded'] += 1
            occupied[i] = [min(occupied[i][0], T2[0]), min(occupied[i][1], T2[1]),
                           max(occupied[i][2], T2[2]), max(occupied[i][3], T2[3])]
        th2 = T2[3] - T2[1]
        r = fit_horizontal(text, fpath, tw, th2, MIN_FONT, MIN_FONT)
        if r is None:
            font = get_font(fpath, LAST_FONT)
            lines, cut = truncate_lines(text, font, tw, th2, LAST_FONT)
            if cut:
                stats['truncated'] += 1
            r = {'font': font, 'size': LAST_FONT, 'lines': lines}
        p['mode'] = 'h'
        p['fit'] = r
        p['Tf'] = T2


# ---------------------------------------------------------------------------
# 繪製
# ---------------------------------------------------------------------------

def paint(rgb, alpha, plans, W, H):
    out = rgb.copy()
    out_a = alpha.copy() if alpha is not None else None

    # ① 花背景：字形遮罩只取框內、膨脹後仍夾在框內，逐塊在附近一小塊做 inpaint（遮罩是全部花背景塊合起來的）
    text_areas = [(i, p.get('Tf', p['T'])) for i, p in enumerate(plans) if not p.get('empty')]   # 含跳過的塊（原文留著）；空框不算
    for i, p in enumerate(plans):
        p['_i'] = i
    skipped = [p for p in plans if p['skip']]
    plans = [p for p in plans if not p['skip']]
    busy_mask = np.zeros((H, W), np.uint8)
    for p in plans:
        if not p['busy']:
            continue
        x1, y1, x2, y2 = p['box']
        m = cv2.dilate(p['mask'].astype(np.uint8) * 255, np.ones((5, 5), np.uint8), iterations=1)
        busy_mask[y1:y2, x1:x2] = np.maximum(busy_mask[y1:y2, x1:x2], m)
        if p.get('spill') is not None and p['spill'].any():
            x1, y1, x2, y2 = p['P']
            m = cv2.dilate(p['spill'].astype(np.uint8) * 255, np.ones((5, 5), np.uint8), iterations=1)
            for j, t in text_areas:   # 別塊的字區不動（跳過的塊原文要留著，其他塊自己會擦）
                if j != p['_i']:
                    m[max(0, t[1] - y1):max(0, t[3] - y1), max(0, t[0] - x1):max(0, t[2] - x1)] = 0
            busy_mask[y1:y2, x1:x2] = np.maximum(busy_mask[y1:y2, x1:x2], m)
    for p in plans:
        if not p['busy']:
            continue
        A = p['P'] if p.get('spill') is not None else p['box']
        x1, y1, x2, y2 = clamp_rect([A[0] - 12, A[1] - 12, A[2] + 12, A[3] + 12], W, H)
        m = busy_mask[y1:y2, x1:x2]
        if not m.any():
            continue
        crop = np.ascontiguousarray(out[y1:y2, x1:x2])
        filled = cv2.inpaint(crop, m, 4, cv2.INPAINT_TELEA)
        sel = m > 0
        out[y1:y2, x1:x2][sel] = filled[sel]
        if out_a is not None:
            out_a[y1:y2, x1:x2][sel] = 255

    # ② 單色底：只填「接近底色」或「字形」的像素——跨出擦除區的實心物體（商品照片、背景裝飾色塊）
    #    不論在框內框外一律保留，框不會在照片上切出直邊（判斷用原圖，見 object_mask）。
    #    框外的擦除區（外擴、長出去、擴框）更嚴：和字色不像的「別的東西」也保留；也不填進別塊的文字區
    #   （跳過的塊原文要留著，其他塊自己會擦）
    deco_strokes = np.zeros((H, W), np.uint8)   # 疊在裝飾（花瓣等）上的原文筆畫：最後用周圍顏色補
    for p in plans:
        if not p['solid']:
            continue
        color = np.clip(np.round(p['bg']), 0, 255).astype(np.uint8)
        unit = p.get('unit') or max(1, p['box'][3] - p['box'][1])
        bx = p['box']
        rects = [p['E']]
        if p.get('expanded'):
            rects.append(p['Tf'])
        for x1, y1, x2, y2 in rects:
            obj, _, strokes = object_parts(rgb, [x1, y1, x2, y2], p['bg'], p['fg'], unit, bx, p['block']['dir'])
            px = rgb[y1:y2, x1:x2].astype(np.float32)
            _, foreign = classify(px.reshape(-1, 3), p['bg'], p['fg'])
            keep = foreign.reshape(px.shape[:2])
            keep = cv2.erode(keep.astype(np.uint8), np.ones((3, 3), np.uint8), iterations=1) > 0  # 零星雜點照樣擦
            for j, t in text_areas:
                if j != p['_i'] and intersects(t, [x1, y1, x2, y2]):
                    keep[max(0, t[1] - y1):max(0, t[3] - y1), max(0, t[0] - x1):max(0, t[2] - x1)] = True
            keep[max(0, bx[1] - y1):max(0, bx[3] - y1), max(0, bx[0] - x1):max(0, bx[2] - x1)] = False   # 框內：別色的字也擦
            keep |= obj & ~strokes
            keep &= ~strokes
            sel = ~keep & ~strokes
            out[y1:y2, x1:x2][sel] = color
            if out_a is not None:
                out_a[y1:y2, x1:x2][sel] = 255
            deco_strokes[y1:y2, x1:x2][strokes] = 255

    if deco_strokes.any():
        # 只在筆畫附近一小塊做 inpaint：用周圍的裝飾顏色補，不會在花瓣上留下底色的洞或殘字
        ys, xs = np.where(deco_strokes > 0)
        r = clamp_rect([int(xs.min()) - 8, int(ys.min()) - 8, int(xs.max()) + 9, int(ys.max()) + 9], W, H)
        crop = np.ascontiguousarray(out[r[1]:r[3], r[0]:r[2]])
        m = deco_strokes[r[1]:r[3], r[0]:r[2]]
        filled = cv2.inpaint(crop, m, 3, cv2.INPAINT_TELEA)
        out[r[1]:r[3], r[0]:r[2]][m > 0] = filled[m > 0]
        if out_a is not None:
            out_a[r[1]:r[3], r[0]:r[2]][m > 0] = 255

    # ③ 透明底：框內不透明的字形像素清成透明；框內另有底色（徽章）：字形像素填那個底色
    for p in plans:
        if not (p['clear'] or p['inner']):
            continue
        x1, y1, x2, y2 = p['box']
        m = cv2.dilate(p['mask'].astype(np.uint8), np.ones((3, 3), np.uint8), iterations=1) > 0
        if p['clear']:
            out_a[y1:y2, x1:x2][m] = 0
        else:
            out[y1:y2, x1:x2][m] = np.clip(np.round(p['bg']), 0, 255).astype(np.uint8)
            if out_a is not None:
                out_a[y1:y2, x1:x2][m] = 255

    # ④ 花背景擴框：文字區加 60% 底板。字色照原圖時底板用原底色，兩色太接近才改用和字色反差大的黑或白
    for p in plans:
        if not p['busy'] or not p.get('expanded'):
            continue
        x1, y1, x2, y2 = p['Tf']
        plate = np.zeros(3, np.float32)
        if p.get('tinted'):
            white = np.full(3, 255, np.float32)
            plate = p['bg'] if contrast(p['fg'], p['bg']) >= 3 else max(plate, white, key=lambda c: float(contrast(p['fg'], c)))
        out[y1:y2, x1:x2] = (out[y1:y2, x1:x2].astype(np.float32) * 0.4 + plate * 0.6).astype(np.uint8)
        if out_a is not None:
            out_a[y1:y2, x1:x2] = 255

    # ④' 跳過的塊（原文＝譯文）：它文字區（含框外 3px）裡的原文筆畫從原圖補回來——Claude 的框常偏一點，
    #     筆畫伸進旁邊那塊的框裡、被旁邊那塊整框填底色時切掉
    for p in skipped:
        if not p['measured'] or p.get('empty'):   # 空框（render-v6）：框是錯的，不補回
            continue
        T = p['T']
        x1, y1, x2, y2 = clamp_rect([min(T[0], p['box'][0] - 3), min(T[1], p['box'][1] - 3), max(T[2], p['box'][2] + 3), max(T[3], p['box'][3] + 3)], W, H)
        px = rgb[y1:y2, x1:x2].astype(np.float32)
        glyph, _ = classify(px.reshape(-1, 3), p['bg'], p['fg'])
        m = cv2.dilate(glyph.reshape(px.shape[:2]).astype(np.uint8), np.ones((3, 3), np.uint8), iterations=1) > 0
        if p.get('outlined'):
            # 描邊的標誌字（A120 類 4）：不補回到別塊自己的框裡（框互相蓋到幾 px 時，別塊的原文照常擦掉、不被補回來）
            for q in plans:
                bx = q['box']
                m[max(0, bx[1] - y1):max(0, bx[3] - y1), max(0, bx[0] - x1):max(0, bx[2] - x1)] = False
        out[y1:y2, x1:x2][m] = rgb[y1:y2, x1:x2][m]
        if out_a is not None:
            out_a[y1:y2, x1:x2][m] = alpha[y1:y2, x1:x2][m]

    # ⑤ 寫字
    for p in plans:
        draw_block(out, out_a, p, W, H)
    # ⑥ 框線（rule_trim 找到的卡片邊框、表格線，含兩側反鋸齒的那幾列）一律照原圖蓋在最上層：
    #    字形邊緣或擴框不會蓋掉框線
    for p in plans:
        for r in p.get('rules') or []:
            x1, y1, x2, y2 = clamp_rect(r, W, H)
            out[y1:y2, x1:x2] = rgb[y1:y2, x1:x2]
            if out_a is not None:
                out_a[y1:y2, x1:x2] = alpha[y1:y2, x1:x2]
    # ⑦ 純保護框（同文塊、截斷塊）：整個框照原圖蓋回去——模型的框互相蓋到幾 px 時，旁邊那塊的擦字與寫字都不留在保護框裡
    for p in skipped:   # 純保護框都是跳過的塊（plans 這時只剩要畫的）
        if not p.get('keep'):
            continue
        x1, y1, x2, y2 = clamp_rect(p['block']['box'], W, H)
        out[y1:y2, x1:x2] = rgb[y1:y2, x1:x2]
        if out_a is not None:
            out_a[y1:y2, x1:x2] = alpha[y1:y2, x1:x2]
    return out, out_a


def text_items(p):
    """回 [(x, y, 字串, anchor)]，座標是整張圖的座標。"""
    T = p['Tf']
    fit = p['fit']
    font = fit['font']
    size = fit['size']
    items = []
    if p['mode'] == 'v':
        cols = fit['cols']
        total_w = (len(cols) - 1) * size * COL_GAP + size
        right = T[2] - max(0.0, (T[2] - T[0]) - total_w) / 2
        for k, col in enumerate(cols):
            cx = right - size / 2 - k * size * COL_GAP
            for j, ch in enumerate(col):
                v = VERTICAL_FORMS.get(ch)
                if v and has_glyph(font.primary, v):
                    ch = v
                items.append((cx, T[1] + j * size + size / 2, ch, 'mm'))
        return items
    lines = fit['lines']
    tw, th = T[2] - T[0], T[3] - T[1]
    top = T[1] + max(0.0, (th - block_height(len(lines), size)) / 2)
    for k, ln in enumerate(lines):
        lw = font.getlength(ln)
        if lw >= tw or p['align'] == 'center':
            x = T[0] + (tw - lw) / 2
        elif p['align'] == 'left':
            x = T[0]
        else:
            x = T[2] - lw
        items.append((x, top + k * size * LINE_GAP + size / 2, ln, 'lm'))
    return items


def draw_block(out, out_a, p, W, H):
    fit = p['fit']
    font = fit['font']
    size = fit['size']
    busy = p['busy']
    stroke = (1 if size < 14 else 2) if busy else 0
    color = tuple(int(round(c)) for c in p['fg'])
    edge_color = (0, 0, 0)
    if busy and not p.get('tinted'):
        color = (255, 255, 255)
    elif busy:
        # render-v8：照原字色寫；擦完字的底上有一成五以上的地方看不清楚才描邊（深字白邊、淺字黑邊）
        T = p['Tf']
        under = out[T[1]:T[3], T[0]:T[2]].reshape(-1, 3)
        if float((contrast(under, p['fg']) < BUSY_MIN_CONTRAST).mean()) > 0.15:
            stroke = 1 if size < 24 else 2
            if float(contrast(p['fg'], (255, 255, 255))) > float(contrast(p['fg'], (0, 0, 0))):
                edge_color = (255, 255, 255)
        else:
            stroke = 0
        if p.get('edge') is not None and float(contrast(p['fg'], p['edge'])) >= 3:   # 原字有描邊：照原圖的描邊色
            stroke = 1 if size < 24 else 2
            edge_color = tuple(int(round(c)) for c in p['edge'])
    margin = int(size * 1.2) + stroke + 4
    T = p['Tf']
    x0, y0 = max(0, T[0] - margin), max(0, T[1] - margin)
    x1, y1 = min(W, T[2] + margin), min(H, T[3] + margin)
    if x1 <= x0 or y1 <= y0:
        return
    items = text_items(p)
    fill = Image.new('L', (x1 - x0, y1 - y0), 0)
    df = ImageDraw.Draw(fill)
    edge = None
    if stroke:
        edge = Image.new('L', fill.size, 0)
        de = ImageDraw.Draw(edge)
    for x, y, s, anchor in items:
        font.draw(df, (x - x0, y - y0), s, anchor=anchor, fill=255)
        if edge is not None:
            font.draw(de, (x - x0, y - y0), s, anchor=anchor, count=False, fill=255, stroke_width=stroke, stroke_fill=255)
    inked = (edge if edge is not None else fill).getbbox() if out_a is None else (0, 0) + fill.size   # 只疊有筆畫的範圍，邊界外本來就不變
    if inked is None:
        return
    fill, edge = fill.crop(inked), edge.crop(inked) if edge is not None else None
    x0, y0, x1, y1 = x0 + inked[0], y0 + inked[1], x0 + inked[2], y0 + inked[3]
    region = out[y0:y1, x0:x1].astype(np.float32)
    layers = []
    if edge is not None:
        layers.append((np.asarray(edge, np.float32) / 255.0, edge_color))
    layers.append((np.asarray(fill, np.float32) / 255.0, color))
    # source-over（直接 alpha，同瀏覽器）：描邊、再填字，一層層疊上去。不透明的圖 dst alpha 固定是 1。
    dst_a = out_a[y0:y1, x0:x1].astype(np.float32) / 255.0 if out_a is not None else np.ones(region.shape[:2], np.float32)
    for a, c in layers:
        out_alpha = a + dst_a * (1 - a)
        num = np.array(c, np.float32) * a[..., None] + region * (dst_a * (1 - a))[..., None]
        region = np.where(out_alpha[..., None] > 0, num / np.maximum(out_alpha, 1e-6)[..., None], region)
        dst_a = out_alpha
    out[y0:y1, x0:x1] = np.clip(np.round(region), 0, 255).astype(np.uint8)
    if out_a is not None:
        out_a[y0:y1, x0:x1] = np.clip(np.round(dst_a * 255), 0, 255).astype(np.uint8)


# ---------------------------------------------------------------------------
# 輸入輸出
# ---------------------------------------------------------------------------

def too_large(w, h):
    max_height = MAX_LONG_HEIGHT if w <= MAX_LONG_WIDTH else MAX_SIDE
    return w > MAX_SIDE or h > max_height or w * h > MAX_PIXELS


def validate_request(req):
    if not isinstance(req, dict):
        raise RenderError('RENDER_FAILED', 'request')
    W, H = req.get('width'), req.get('height')
    if not (isinstance(W, int) and isinstance(H, int) and W > 0 and H > 0):
        raise RenderError('RENDER_FAILED', 'dims')
    if too_large(W, H):
        raise RenderError('IMAGE_TOO_LARGE', 'dims')
    blocks = req.get('blocks')
    if not isinstance(blocks, list) or len(blocks) > MAX_BLOCKS:
        raise RenderError('RENDER_FAILED', 'blocks')
    clean = []
    for b in blocks:
        if not isinstance(b, dict):
            raise RenderError('RENDER_FAILED', 'block')
        box = b.get('box')
        if (not isinstance(box, list) or len(box) != 4
                or not all(isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) for v in box)):
            raise RenderError('RENDER_FAILED', 'box')
        x1, y1, x2, y2 = box
        if not (0 <= x1 < x2 <= W and 0 <= y1 < y2 <= H):
            raise RenderError('RENDER_FAILED', 'box')
        dst = b.get('dst')
        src = b.get('src', '')
        if not isinstance(dst, str) or not dst.strip() or len(dst) > MAX_DST_CHARS or not isinstance(src, str):
            raise RenderError('RENDER_FAILED', 'text')
        clean.append({'box': [x1, y1, x2, y2], 'dir': 'v' if b.get('dir') == 'v' else 'h', 'src': src[:1000], 'dst': dst})
    keep = req.get('keep', [])
    if not isinstance(keep, list) or len(keep) > MAX_KEEP:
        raise RenderError('RENDER_FAILED', 'keep')
    kept = []
    for k in keep:
        box = k.get('box') if isinstance(k, dict) else None
        if (not isinstance(box, list) or len(box) != 4
                or not all(isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) for v in box)
                or not (0 <= box[0] < box[2] <= W and 0 <= box[1] < box[3] <= H)):
            raise RenderError('RENDER_FAILED', 'keep')
        kept.append(keep_block({'box': box, 'dir': 'v' if k.get('dir') == 'v' else 'h'}))
    lang = req.get('targetLang') if isinstance(req.get('targetLang'), str) else ''
    data = req.get('imageBase64')
    if not isinstance(data, str) or not data:
        raise RenderError('RENDER_FAILED', 'image')
    return W, H, clean, kept, lang, data


def exif_orientation(im):
    try:
        return int(im.getexif().get(0x0112, 1) or 1)
    except Exception:
        return 1


def open_image(raw, W, H):
    Image.MAX_IMAGE_PIXELS = MAX_PIXELS
    try:
        im = Image.open(io.BytesIO(raw))   # 只讀標頭，不解碼
    except Exception:
        raise RenderError('IMAGE_UNSUPPORTED', 'decode')
    if im.format not in SUPPORTED_FORMATS:
        raise RenderError('IMAGE_UNSUPPORTED', 'format')
    w, h = im.size
    if too_large(w, h):
        raise RenderError('IMAGE_TOO_LARGE', 'dims')
    if (w, h) != (W, H):
        raise RenderError('RENDER_FAILED', 'size-mismatch')
    if getattr(im, 'n_frames', 1) > 1 or getattr(im, 'is_animated', False):
        raise RenderError('IMAGE_UNSUPPORTED', 'animated')
    if im.format == 'JPEG' and exif_orientation(im) != 1:
        raise RenderError('IMAGE_UNSUPPORTED', 'exif-orientation')
    try:
        im.load()
    except Exception:
        raise RenderError('IMAGE_UNSUPPORTED', 'decode')
    fmt = im.format
    if im.mode in ('I;16', 'I;16B', 'I;16L', 'I'):
        arr = np.asarray(im, dtype=np.uint32)
        im = Image.fromarray((arr >> 8 if arr.max() > 255 else arr).astype(np.uint8), 'L')
    has_alpha = im.mode in ('RGBA', 'LA', 'PA') or (im.mode == 'P' and 'transparency' in im.info) \
        or (im.mode in ('RGB', 'L') and 'transparency' in im.info)
    if has_alpha:
        rgba = np.array(im.convert('RGBA'))
        return fmt, np.ascontiguousarray(rgba[:, :, :3]), np.ascontiguousarray(rgba[:, :, 3])
    return fmt, np.array(im.convert('RGB')), None


def encode(fmt, out, out_a):
    def png():
        if out_a is not None:
            img = Image.fromarray(np.dstack([out, out_a]), 'RGBA')
        else:
            img = Image.fromarray(out, 'RGB')
        buf = io.BytesIO()
        img.save(buf, format='PNG', compress_level=6)
        return 'image/png', buf.getvalue()

    def jpeg(quality=92, subsampling=0):
        buf = io.BytesIO()
        Image.fromarray(out, 'RGB').save(buf, format='JPEG', quality=quality, subsampling=subsampling)
        return 'image/jpeg', buf.getvalue()

    too_big = lambda d: len(d) * 4 / 3 > MAX_OUT_BASE64
    media, data = jpeg() if (fmt == 'JPEG' and out_a is None) else png()
    if too_big(data) and out_a is None and media == 'image/png':
        media, data = jpeg()   # 沒有透明的大 PNG 改存 JPEG
    if too_big(data) and media == 'image/jpeg':
        media, data = jpeg(85, 2)
    b64 = base64.b64encode(data).decode('ascii')
    if len(b64) > MAX_OUT_BASE64:
        raise RenderError('RENDER_FAILED', 'output-too-large')
    return media, b64


def render(req):
    W, H, blocks, keep, lang, data = validate_request(req)
    if len(data) > MAX_INPUT_BYTES:
        raise RenderError('IMAGE_TOO_LARGE', 'bytes')
    try:
        raw = base64.b64decode(data, validate=True)
    except Exception:
        raise RenderError('RENDER_FAILED', 'base64')
    fmt, rgb, alpha = open_image(raw, W, H)
    stats = {'blocks': len(blocks), 'solid': 0, 'busy': 0, 'clear': 0, 'inner': 0, 'grown': 0, 'expanded': 0,
             'truncated': 0, 'vertical': 0, 'skipped': 0, 'overlap': 0, 'partial': 0, 'fontFallback': 0,
             'kept': len(keep), 'rules': 0, 'aligned': 0, 'alignCapped': 0, 'missed': 0}
    if blocks:
        # render-v6：框整段偏掉時先把橫書框上下對齊到那一行字（只在 render 當下，不寫回文字框快取）
        aligned, dys, capped = align_boxes(rgb, alpha, blocks + keep, W, H)
        stats['aligned'] = sum(1 for d in dys if d)          # 搬動過的塊數（含保護框）
        stats['alignCapped'] = capped                        # 超過掃描量預算、沒量的塊數（只進 log）
        plans = plan_blocks(rgb, alpha, aligned, W, H)
        layout_blocks(rgb, plans, lang, W, H, stats)
        drawn = [p['Tf'] for p in plans if not p['skip']]
        stats['overlap'] = sum(1 for i in range(len(drawn)) for j in range(i + 1, len(drawn)) if intersects(drawn[i], drawn[j]))  # 文字區互相重疊的對數
        out, out_a = paint(rgb, alpha, plans, W, H)
        for p in plans:
            stats['rules'] += 1 if p['rules'] else 0   # 框縮到框線之前的塊數
            if p['keep']:
                continue
            if p['skip']:
                stats['skipped'] += 1
                stats['missed'] += 1 if is_missed(p) else 0
                continue
            stats['solid' if p['solid'] else ('clear' if p['clear'] else ('inner' if p['inner'] else 'busy'))] += 1
            stats['grown'] += 1 if p['grown'] else 0
    else:
        out, out_a = rgb, alpha
    stats['fontFallback'] = stats_font_fallback[0]
    stats['glyphFallback'] = stats_glyph['fallback']   # 主字型缺字、改用別的字型畫的字數
    stats['missingGlyphs'] = stats_glyph['missing']    # 所有字型都沒有、也沒有可畫的替代，畫成「〓」的字數
    stats['substitutedGlyphs'] = stats_glyph['substituted']   # 所有字型都沒有、改畫有意義替代字（‥→..）的字數
    media, b64 = encode(fmt, out, out_a)
    return {'ok': True, 'mediaType': media, 'base64': b64, 'width': W, 'height': H, 'stats': stats}


def main():
    try:
        line = sys.stdin.buffer.readline(MAX_INPUT_BYTES + 1024 * 1024)
        try:
            req = json.loads(line.decode('utf-8'))
        except Exception:
            raise RenderError('RENDER_FAILED', 'json')
        emit(render(req))
    except RenderError as e:
        fail(e.code, e.reason)
    except MemoryError:
        fail('RENDER_FAILED', 'memory')
    except Exception as e:  # 不印例外訊息（可能含內容）；只回類別名
        fail('RENDER_FAILED', 'exc:' + type(e).__name__[:40])


if __name__ == '__main__':
    main()
