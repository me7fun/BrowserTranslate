# imt-lite 譯圖產生器：一次性執行（每次請求由 image-render.js 啟動一次）。
#
# 協定：stdin 一行 JSON {imageBase64, mediaType, width, height, blocks:[{box,dir,src,dst}], targetLang}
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
MAX_BLOCKS = 80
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


def get_font(path, size):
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


def ring_pixels(rgb, alpha, r, W, H, width=4):
    """r 外面一圈 width 寬的像素；另回四邊各自的像素（上、下、左、右，圖邊那一側是空的）。"""
    x1, y1, x2, y2 = r
    X1, Y1, X2, Y2 = max(0, x1 - width), max(0, y1 - width), min(W, x2 + width), min(H, y2 + width)
    m = np.ones((Y2 - Y1, X2 - X1), bool)
    m[(y1 - Y1):(y2 - Y1), (x1 - X1):(x2 - X1)] = False
    px = rgb[Y1:Y2, X1:X2][m].astype(np.float32)
    a = alpha[Y1:Y2, X1:X2][m] if alpha is not None else None
    sides = [rgb[Y1:y1, x1:x2], rgb[y2:Y2, x1:x2], rgb[y1:y2, X1:x1], rgb[y1:y2, x2:X2]]
    sides = [s.reshape(-1, 3).astype(np.float32) for s in sides]
    return px, a, sides


def snap_to_badge(rgb, box, W, H):
    """小框（高 ≤ 30px）蓋到一塊實心色塊（徽章、按鈕）的一部分時，回那塊色塊的外框；否則 None。
    色塊＝和框內主要的「非底色」顏色相近的連通區（閉運算補上裡面的字）；要夠實心、大小和框相近。"""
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
    return [int(cx + wx1), int(cy + wy1), int(cx + cw + wx1), int(cy + ch + wy1)]


def shape_mask(rgb, rect, bg, box):
    """rect 範圍內屬於「跨出 rect 的大塊實心圖形」的像素（布林陣列，形狀同 rect）。
    判斷：不是底色的連通區，框外延伸 3px 以上、面積夠大（框短邊平方的一半以上）、實心（佔外框 45% 以上）——
    文字筆畫細、面積小，不會被當成圖形。"""
    H, W = rgb.shape[:2]
    x1, y1, x2, y2 = rect
    wx1, wy1, wx2, wy2 = max(0, x1 - 6), max(0, y1 - 6), min(W, x2 + 6), min(H, y2 + 6)
    win = rgb[wy1:wy2, wx1:wx2].astype(np.float32)
    nonbg = (np.abs(win - bg).sum(axis=2) > TEXT_DIFF * 0.75).astype(np.uint8)
    keep = np.zeros((y2 - y1, x2 - x1), bool)
    if not nonbg.any():
        return keep
    n, labels, st, _ = cv2.connectedComponentsWithStats(nonbg, connectivity=8)
    short = min(box[2] - box[0], box[3] - box[1])
    min_area = max(150, 0.5 * short * short)
    rx1, ry1, rx2, ry2 = x1 - wx1, y1 - wy1, x2 - wx1, y2 - wy1
    good = []
    for k in range(1, n):
        cx, cy, cw, ch, area = st[k]
        out_by = max(rx1 - cx, ry1 - cy, (cx + cw) - rx2, (cy + ch) - ry2)
        if out_by >= 3 and area >= min_area and area >= 0.45 * cw * ch:
            good.append(k)
    if good:
        keep = np.isin(labels[ry1:ry2, rx1:rx2], good)
    return keep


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
    q = (px // 16).astype(np.int32)
    keys = q[:, 0] * 256 + q[:, 1] * 16 + q[:, 2]
    vals, counts = np.unique(keys, return_counts=True)
    top = vals[np.argmax(counts)]
    return px[keys == top].mean(axis=0)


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


def grow_erase(rgb, E, bg, fg, guard, W, H, max_grow, gap_limit, box=None):
    """單色底：E 的某一邊外面一列／一行還有筆畫就往外長。停的條件：有別的東西（照片等）、這一列大半不是底色、
    碰到別塊的文字區、圖邊、長到上限、或連續 gap_limit 列沒有筆畫（退回到最後有筆畫的位置外 2px）。
    碰不碰別塊只看這一列落在「原框（加上已經長出去的部分）」橫跨範圍的那一段：外擴的邊角碰到斜對角的鄰塊不算，
    不然下方／上方有鄰塊時連左右都長不出去（外擴邊角實際擦除時另外避開別塊的文字區，見 paint）。
    回 (E, 長了幾邊)。"""
    E = list(E)
    start = list(E)
    last_ink = list(E)
    cbox = list(box) if box is not None else list(E)
    gap = [0, 0, 0, 0]
    active = [True, True, True, True]
    grown_sides = 0

    def blocked(strip, s):
        x1, y1, x2, y2 = last_ink   # 已經確定長出去（有筆畫）的範圍；空白處試探性長出去的不算
        if s in (0, 2):   # 左右：只看原框（含已往上下長出去的部分）的高度範圍
            lo = y1 if y1 < start[1] else cbox[1]
            hi = y2 if y2 > start[3] else cbox[3]
            probe = [strip[0], lo, strip[2], hi]
        else:
            lo = x1 if x1 < start[0] else cbox[0]
            hi = x2 if x2 > start[2] else cbox[2]
            probe = [lo, strip[1], hi, strip[3]]
        return any(intersects(probe, g) for g in guard)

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
            if (strip[0] < 0 or strip[1] < 0 or strip[2] > W or strip[3] > H or dist >= max_grow[s]
                    or blocked(strip, s)):
                active[s] = False
                continue
            px = rgb[strip[1]:strip[3], strip[0]:strip[2]].reshape(-1, 3).astype(np.float32)
            glyph, foreign, core = classify(px, bg, fg, with_core=True)
            if int(foreign.sum()) > max(2, 0.04 * len(px)) or float(glyph.mean()) > 0.65:
                active[s] = False
                continue
            E[s] += -1 if s < 2 else 1
            if int(core.sum()) > 0:
                gap[s] = 0
                last_ink[s] = E[s]
            else:
                gap[s] += 1
                if gap[s] >= gap_limit:
                    active[s] = False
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
    return clamp_rect(E, W, H), grown_sides


def bbox_of(mask):
    ys = np.where(mask.any(axis=1))[0]
    xs = np.where(mask.any(axis=0))[0]
    if len(ys) == 0:
        return None
    return [int(xs[0]), int(ys[0]), int(xs[-1]) + 1, int(ys[-1]) + 1]


# ---------------------------------------------------------------------------
# 規劃
# ---------------------------------------------------------------------------

def plan_blocks(rgb, alpha, blocks, W, H):
    plans = []
    for b in blocks:
        x1, y1, x2, y2 = b['box']
        box = clamp_rect([math.floor(x1), math.floor(y1), math.ceil(x2), math.ceil(y2)], W, H)
        snapped = snap_to_badge(rgb, box, W, H)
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
        inside = rgb[box[1]:box[3], box[0]:box[2]].astype(np.float32)
        d = np.abs(inside - bg).sum(axis=2)
        tmask = (alpha[box[1]:box[3], box[0]:box[2]] >= 128) if clear else d > TEXT_DIFF
        inner = None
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
            if 5 < int(m_in.sum()) < 0.6 * m_in.size and (clear or float(np.abs(bg_in - bg).sum()) > TEXT_DIFF):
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
        solid = (spread < SPREAD_SOLID or near >= 0.7 or (clean_sides >= 2 and near >= 0.4)
                 or (near >= 0.45 and inner_share >= 0.6) or (near >= 0.25 and inside_bg >= 0.6)) and not clear and inner is None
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
        p['skip'] = rotated_tiny(b) or empty or (same_text(b) and p['bands'] <= n_src)

    # 單色底且量得到字色：擦除區往外長；文字區 T＝原框，長出去的邊跟到最後有筆畫的位置。
    # 不能長進任何別塊的文字區（還沒處理的是原框、處理過的是長過的 T；包括已經和自己外擴框相交的），
    # 兩塊不會沿著同一行筆畫互相長進對方、把譯文畫在同一處
    for p in plans:
        p['T'] = list(p['box'])
    # 跳過的塊（原文留著）：文字區＝原框 ∪ 它自己伸出框外的筆畫（框常偏一點；照擦除區往外長的規則找，
    # 沿文字方向最多 2.5 個字、垂直方向 0.3 行）。這塊範圍別塊不擦、擦到的也會補回
    for p in plans:
        if p['skip'] and p['measured'] and p['solid']:
            box = p['box']
            unit = max(1, (box[3] - box[1]) if p['block']['dir'] == 'h' else (box[2] - box[0]))
            along, across = max(4, int(round(2.5 * unit))), max(3, int(round(0.3 * unit)))
            mg = [along, across, along, across] if p['block']['dir'] == 'h' else [across, along, across, along]
            others = [q['box'] for q in plans if q is not p]   # 不長進別塊的原框
            E, _ = grow_erase(rgb, box, p['bg'], p['fg'], others, W, H, mg, max(3, int(round(0.6 * unit))), box)
            p['T'] = clamp_rect([min(box[0], E[0]), min(box[1], E[1]), max(box[2], E[2]), max(box[3], E[3])], W, H)
    for i, p in enumerate(plans):
        if p['skip']:
            continue   # 文字區上面已經定了
        box = p['box']
        T = list(box)
        if p['solid'] and p['measured']:
            guard = [q['T'] for j, q in enumerate(plans) if j != i]
            bw, bh = box[2] - box[0], box[3] - box[1]
            b = p['block']
            n_lines = max(1, b.get('src', '').count('\n') + 1)
            bands = p['bands']
            seen = min(n_lines, bands) if bands else n_lines
            unit = (bw if b['dir'] == 'v' else bh) / seen   # 一行（直排一欄）有多高：用框裡實際看到的行數算
            gap_limit = max(3, int(round(0.6 * unit)))
            P = p['P']
            # 沿著文字方向最多長 2.5 個字（框太窄的殘字）；垂直方向最多 0.3 行（只補被切到的筆畫），
            # 不會把框旁邊另一行沒被翻譯的字（例如本來就是目標語言）一起擦掉——
            # 只有原文的行數比框裡看到的多（框漏了幾行）時，才放寬到漏掉的行數
            along = max(4, int(round(2.5 * unit)), int(round(0.3 * (bw if b['dir'] == 'h' else bh))))   # 長的一行可長到框長的 30%
            across = max(3, int(round(0.3 * unit)))
            if bands and n_lines > bands:
                across = max(across, int(round((n_lines - bands + 0.5) * unit)))
            max_grow = [along, across, along, across] if b['dir'] == 'h' else [across, along, across, along]
            E, grown = grow_erase(rgb, P, p['bg'], p['fg'], guard, W, H, max_grow, gap_limit, box)
            p['E'], p['grown'] = E, grown
            T = [E[0] + 2 if E[0] < P[0] else T[0], E[1] + 2 if E[1] < P[1] else T[1],
                 E[2] - 2 if E[2] > P[2] else T[2], E[3] - 2 if E[3] > P[3] else T[3]]
        T = trim_against(T, [q['T'] for j, q in enumerate(plans) if j != i and q['skip']])
        p['T'] = clamp_rect(T, W, H)
    return plans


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


def alignment_of(i, plans, W):
    p = plans[i]
    if p['block']['dir'] != 'h':
        return 'center'
    a = p['box']
    tol = max(4, 0.01 * W)
    left = right = 0
    for j, q in enumerate(plans):
        if j == i or q['block']['dir'] != 'h':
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
    """單色底擴框只長進乾淨的列（幾乎全是底色：不蓋到照片，也不蓋到不在任何一塊裡的字）。"""
    x1, x2 = p['T'][0], p['T'][2]

    def ok(y):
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
        fpath = font_path_for(lang, text, bold)
        p['fpath'] = fpath
        p['align'] = alignment_of(i, plans, W)
        others = [r for j, r in enumerate(occupied) if j != i]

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
    text_areas = [(i, p.get('Tf', p['T'])) for i, p in enumerate(plans)]   # 含跳過的塊（原文留著）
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
    for p in plans:
        if not p['busy']:
            continue
        x1, y1, x2, y2 = clamp_rect([p['box'][0] - 12, p['box'][1] - 12, p['box'][2] + 12, p['box'][3] + 12], W, H)
        m = busy_mask[y1:y2, x1:x2]
        if not m.any():
            continue
        crop = np.ascontiguousarray(out[y1:y2, x1:x2])
        filled = cv2.inpaint(crop, m, 4, cv2.INPAINT_TELEA)
        sel = m > 0
        out[y1:y2, x1:x2][sel] = filled[sel]
        if out_a is not None:
            out_a[y1:y2, x1:x2][sel] = 255

    # ② 單色底：原框整塊填底色；框外的擦除區（外擴、長出去、擴框）只填不是「別的東西」的像素，
    #    框旁邊貼著的照片邊不會被切掉一角（判斷用原圖）；也不填進別塊的文字區（跳過的塊原文要留著，
    #    其他塊自己會擦）
    for p in plans:
        if not p['solid']:
            continue
        color = np.clip(np.round(p['bg']), 0, 255).astype(np.uint8)
        x1, y1, x2, y2 = p['box']
        # 框內也保留「跨出擦除區的大塊實心圖形」（背景的裝飾色塊、照片一角）：框稍大時不切出直邊
        E0 = p['E']
        shp = shape_mask(rgb, E0, p['bg'], p['box'])
        if shp.any():
            # 黏在圖形上的筆畫（比較像字色的像素，外加 1px）照樣擦掉
            reg = rgb[E0[1]:E0[3], E0[0]:E0[2]].astype(np.float32)
            inky = np.abs(reg - p['fg']).sum(axis=2) < np.abs(reg - p['bg']).sum(axis=2)
            inky = cv2.dilate(inky.astype(np.uint8), np.ones((3, 3), np.uint8), iterations=1) > 0
            shp &= ~inky
        inner_keep = shp[y1 - E0[1]:y2 - E0[1], x1 - E0[0]:x2 - E0[0]]
        out[y1:y2, x1:x2][~inner_keep] = color
        if out_a is not None:
            out_a[y1:y2, x1:x2][~inner_keep] = 255
        rects = [p['E']]
        if p.get('expanded'):
            rects.append(p['Tf'])
        for x1, y1, x2, y2 in rects:
            px = rgb[y1:y2, x1:x2].astype(np.float32)
            _, foreign = classify(px.reshape(-1, 3), p['bg'], p['fg'])
            keep = foreign.reshape(px.shape[:2])
            keep = cv2.erode(keep.astype(np.uint8), np.ones((3, 3), np.uint8), iterations=1) > 0  # 零星雜點照樣擦
            for j, t in text_areas:
                if j != p['_i'] and intersects(t, [x1, y1, x2, y2]):
                    keep[max(0, t[1] - y1):max(0, t[3] - y1), max(0, t[0] - x1):max(0, t[2] - x1)] = True
            bx = p['box']
            keep[max(0, bx[1] - y1):max(0, bx[3] - y1), max(0, bx[0] - x1):max(0, bx[2] - x1)] = False
            if [x1, y1, x2, y2] == list(E0):
                keep |= shp
            sel = ~keep
            out[y1:y2, x1:x2][sel] = color
            if out_a is not None:
                out_a[y1:y2, x1:x2][sel] = 255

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

    # ④ 花背景擴框：文字區加 60% 深色底板
    for p in plans:
        if not p['busy'] or not p.get('expanded'):
            continue
        x1, y1, x2, y2 = p['Tf']
        out[y1:y2, x1:x2] = (out[y1:y2, x1:x2].astype(np.float32) * 0.4).astype(np.uint8)
        if out_a is not None:
            out_a[y1:y2, x1:x2] = 255

    # ④' 跳過的塊（原文＝譯文）：它文字區（含框外 3px）裡的原文筆畫從原圖補回來——Claude 的框常偏一點，
    #     筆畫伸進旁邊那塊的框裡、被旁邊那塊整框填底色時切掉
    for p in skipped:
        if not p['measured']:
            continue
        T = p['T']
        x1, y1, x2, y2 = clamp_rect([min(T[0], p['box'][0] - 3), min(T[1], p['box'][1] - 3), max(T[2], p['box'][2] + 3), max(T[3], p['box'][3] + 3)], W, H)
        px = rgb[y1:y2, x1:x2].astype(np.float32)
        glyph, _ = classify(px.reshape(-1, 3), p['bg'], p['fg'])
        m = cv2.dilate(glyph.reshape(px.shape[:2]).astype(np.uint8), np.ones((3, 3), np.uint8), iterations=1) > 0
        out[y1:y2, x1:x2][m] = rgb[y1:y2, x1:x2][m]
        if out_a is not None:
            out_a[y1:y2, x1:x2][m] = alpha[y1:y2, x1:x2][m]

    # ⑤ 寫字
    for p in plans:
        draw_block(out, out_a, p, W, H)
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
                if v and has_glyph(font, v):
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
    color = (255, 255, 255) if busy else tuple(int(round(c)) for c in p['fg'])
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
        df.text((x - x0, y - y0), s, font=font, fill=255, anchor=anchor)
        if edge is not None:
            de.text((x - x0, y - y0), s, font=font, fill=255, anchor=anchor, stroke_width=stroke, stroke_fill=255)
    region = out[y0:y1, x0:x1].astype(np.float32)
    layers = []
    if edge is not None:
        layers.append((np.asarray(edge, np.float32) / 255.0, (0, 0, 0)))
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

def validate_request(req):
    if not isinstance(req, dict):
        raise RenderError('RENDER_FAILED', 'request')
    W, H = req.get('width'), req.get('height')
    if not (isinstance(W, int) and isinstance(H, int) and W > 0 and H > 0):
        raise RenderError('RENDER_FAILED', 'dims')
    if W > MAX_SIDE or H > MAX_SIDE or W * H > MAX_PIXELS:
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
    lang = req.get('targetLang') if isinstance(req.get('targetLang'), str) else ''
    data = req.get('imageBase64')
    if not isinstance(data, str) or not data:
        raise RenderError('RENDER_FAILED', 'image')
    return W, H, clean, lang, data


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
    if w > MAX_SIDE or h > MAX_SIDE or w * h > MAX_PIXELS:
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
    W, H, blocks, lang, data = validate_request(req)
    if len(data) > MAX_INPUT_BYTES:
        raise RenderError('IMAGE_TOO_LARGE', 'bytes')
    try:
        raw = base64.b64decode(data, validate=True)
    except Exception:
        raise RenderError('RENDER_FAILED', 'base64')
    fmt, rgb, alpha = open_image(raw, W, H)
    stats = {'blocks': len(blocks), 'solid': 0, 'busy': 0, 'clear': 0, 'inner': 0, 'grown': 0, 'expanded': 0,
             'truncated': 0, 'vertical': 0, 'skipped': 0, 'overlap': 0, 'fontFallback': 0}
    if blocks:
        plans = plan_blocks(rgb, alpha, blocks, W, H)
        layout_blocks(rgb, plans, lang, W, H, stats)
        drawn = [p['Tf'] for p in plans if not p['skip']]
        stats['overlap'] = sum(1 for i in range(len(drawn)) for j in range(i + 1, len(drawn)) if intersects(drawn[i], drawn[j]))  # 文字區互相重疊的對數
        out, out_a = paint(rgb, alpha, plans, W, H)
        for p in plans:
            if p['skip']:
                stats['skipped'] += 1
                continue
            stats['solid' if p['solid'] else ('clear' if p['clear'] else ('inner' if p['inner'] else 'busy'))] += 1
            stats['grown'] += 1 if p['grown'] else 0
    else:
        out, out_a = rgb, alpha
    stats['fontFallback'] = stats_font_fallback[0]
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
