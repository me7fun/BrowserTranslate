# Yakuru 漫畫頁譯圖：把譯文畫回漫畫頁的對話框裡（plans/yakuru-manga-two-stage.md「漫畫畫法」，第 2 階段）。
#
# 協定（獨立執行，每次請求啟動一次；plans「行程協定」）：
#   stdin 一行 JSON {imageBase64, mediaType, width, height, targetLang, items:[{id, dst}]}
#     id＝manga_detect.py 對同一張圖回的編號；items 裡沒有的編號（擬聲、標題、不是字、不用翻）完全不動。
#   stdout 一行 JSON（只有 ASCII）：成功 {ok:true, mediaType, base64, width, height, stats}（同 image_render.py）；
#     失敗 {ok:false, code, reason}。code：IMAGE_TOO_LARGE｜IMAGE_UNSUPPORTED｜RENDER_UNAVAILABLE｜RENDER_FAILED。
#     偵測回「不是漫畫」＝RENDER_FAILED／not-manga；偵測本身出錯＝RENDER_FAILED／detect。
#   stats：items（收到幾筆）、regions（偵測到幾塊）、drawn（畫上去的塊數）、missed（該畫沒畫上去的：
#     unmatched＋tooLong＋unrenderable）、unmatched（id 不在偵測結果裡）、tooLong（最小字級仍放不下，不擦不寫）、
#     unrenderable（譯文一個字都畫不出來）、vertical（直書畫的塊數）、shrunk（字級比原字小的塊數）、free（不在封閉泡裡的塊數）、
#     glyphFallback／missingGlyphs（同 image_render.py）、detector（偵測版本字串，例如 'detect-v1'）。
# 當模組用（測試用 importlib 從檔案路徑載入）：detect_for_render(work) → 偵測結果；draw(work, det, items, lang)
#   → (out, touched, info, stats)：編碼前的畫圖結果（見 draw()）。匯入時不執行 main、不印任何東西。
# 規則：只用 numpy、cv2、PIL；不連網、不寫檔（只讀系統字型）；stdout／stderr 不印圖、譯文、例外訊息
#      （reason 只放固定短標記或例外類別名）。
#
# 做法：對原圖重跑 manga_detect.detect()（同一張圖結果固定，編號和 Node 拿去問語言模型的標號圖一致），照 id 對上譯文：
#   1. 先排版（全部算完才動圖）：字級從原字大小開始（偵測的字寬換成字型大小；直書另用字高量一次取大的，見 orig_size），
#      放不下才每次縮 1px，最小 MIN_FONT；直書框（目標語是中文／日文）照直書排、其餘照橫書；
#      可排字的範圍＝泡內遮罩往內縮一圈（邊距跟著每一級字級算）、扣掉別塊的字區與擬聲；照原字的排法：欄長＝原字區的高
#      （橫書行寬＝原字區的寬），欄數取放得下的最少，字塊中心對準原字區中心（見 layout_one）；字塊（長方形）要整塊落在範圍裡。
#      換欄（manga-render-v2，見 fit_text）：譯文用半形「|」標可以換欄的位置（image-manga-v2 的提示要求；沒有「|」就用標點切段），
#      先照每個字都能換欄的排法求出放得下的字級 S0；那個排法把段切開了，就從 S0 往下到 S0 的 85% 找「只在段的邊界換欄」的排法，
#      找得到用最大的那一級，找不到用 S0 的排法（為了不拆詞最多只讓字小 15%）。一段比一欄長時只能在段裡切。
#      最小字級仍放不下 → 不擦不寫、算 missed。譯文拿掉看不見的字（見 visible_text）後沒有字、或畫出來沒有墨水
#      → 不擦不寫、算 unrenderable。
#   2. 擦字（見 _erase）：字區外擴 ERASE_PAD 字的範圍（注音在偵測時已併進字區），只在泡內遮罩裡（對話框再往內縮 2px）；
#      範圍外緊貼的一圈是單色 → 整片填那個顏色；不是 → 只擦字的墨水再 inpaint。不是這段字的墨水（畫面：頭髮、框線、
#      泡裡的小圖，見 split_ink）與別塊的字區一個像素都不動。
#   3. 寫字：粗體字型（同 image_render.py 的字型表取粗的那個），不加描邊；找不到粗體檔才用一般字型加基本的描邊仿粗
#      （見 stroke_for；v1 依原字粗細往上加描邊，粗體的泡「嘴」「道」筆畫黏成黑塊，v2 拿掉）；
#      直書的波浪號「～」轉成直的、放大成約一整格長（見 draw_wave）；全部畫在可排字範圍裡（超出的像素一律不寫）。
#   結果：泡內遮罩（free 是字區外擴的長方形）以外的像素一個都不變。
# 和 image_render.py 共用的東西（字型表、避頭尾字、直書字形、缺字退回、編碼）照抄最小限度並註明出處——
#   image_render.py 缺套件時在匯入當下就印失敗 JSON 並 sys.exit，不能當模組匯入。

import base64
import importlib.util
import io
import json
import math
import os
import sys
import unicodedata

try:
    import numpy as np
    import cv2
    from PIL import Image, ImageChops, ImageDraw, ImageFont
    _IMPORT_OK = True
except Exception:  # 直譯器裡缺套件：main() 回 RENDER_UNAVAILABLE；匯入這個模組本身不出錯、不印東西
    _IMPORT_OK = False

RENDER_VERSION = 'manga-render-v2'

# 同 image_render.py
MAX_INPUT_BYTES = 24 * 1024 * 1024
MAX_PIXELS = 12000000
MAX_SIDE = 4096
MAX_DST_CHARS = 2000
MAX_OUT_BASE64 = 12 * 1024 * 1024
SUPPORTED_FORMATS = {'PNG', 'JPEG', 'GIF', 'WEBP'}
MIN_FONT = 10           # 同 image_render.py 的 MIN_FONT：再小就算放不下
LINE_GAP = 1.18         # 橫書行距（字級的倍數，同 image_render.py）
COL_GAP = 1.2           # 直書欄距（同 image_render.py）
MAX_ITEMS = 200         # 同 manga_detect.MAX_REGIONS

VERT_LANGS = {'zh-TW', 'zh-CN', 'ja'}   # 直書框照直書排的目標語（韓文與其他語言一律橫書）
INK_T = 140             # 同 manga_detect.INK_T：灰階 < 140＝墨水
ERASE_PAD = 0.3         # 擦字範圍：字區外擴 0.3 個字
INNER_SHRINK = 2        # 擦字、寫字都不碰泡內遮罩最外 2px（框線的反鋸齒）
BUBBLE_MARGIN = 0.3     # 字塊和泡的邊至少隔 0.3 個字（最少 3px）
GUARD = 0.3             # 字塊和別塊的字區、擬聲至少隔 0.3 個字
SOLID_SPREAD = 18       # free：字區外圈非墨水像素的標準差小於此值＝單色底（同 image_render.SPREAD_SOLID）
INK_REF = '國的是我永'    # 量字型「字形寬佔字級幾成」的參考字

FONT_DIR = os.path.join(os.environ.get('WINDIR') or r'C:\Windows', 'Fonts')
# 出處：image_render.py 的 FONTS（一般, 粗體）
FONTS = {
    'zh-TW': ('msjh.ttc', 'msjhbd.ttc'),
    'zh-CN': ('msyh.ttc', 'msyhbd.ttc'),
    'ja': ('YuGothM.ttc', 'YuGothB.ttc'),
    'ko': ('malgun.ttf', 'malgunbd.ttf'),
    'latin': ('segoeui.ttf', 'segoeuib.ttf'),
    'cjk': ('msjh.ttc', 'msjhbd.ttc'),
    'hangul': ('malgun.ttf', 'malgunbd.ttf'),
}
# 出處：image_render.py 的 GLYPH_FALLBACKS／GLYPH_SUBSTITUTES／MISSING_MARK
GLYPH_FALLBACKS = ('YuGothM.ttc', 'seguisym.ttf', 'msjh.ttc', 'msyh.ttc', 'malgun.ttf', 'segoeui.ttf', 'seguiemj.ttf')
GLYPH_SUBSTITUTES = {'～': '~', '〜': '~', '‥': '..', '…': '...', '★': '*', '☆': '*', '♪': '*', '♫': '*', '♥': '*', '♡': '*'}
MISSING_MARK = '〓'
# 出處：image_render.py 的 NO_START／NO_END（不放欄首／行首、不放欄尾／行尾）
NO_START = set('。．，、！？：；」』）】〕〉》｝〙〗,.!?:;)]}…‥ー～・ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ々%％”’')
NO_END = set('「『（【〔〈《｛〘〖([{“‘')
# 直書字形（字型裡有才換；出處：image_render.py 的 VERTICAL_FORMS，補上半形標點、引號、破折號）
VERTICAL_FORMS = {
    'ー': '丨', '—': '︱', '―': '︱', '─': '︱', '－': '︱', '–': '︲', '…': '︙', '‥': '︰',
    '「': '﹁', '」': '﹂', '『': '﹃', '』': '﹄', '“': '﹁', '”': '﹂', '‘': '﹃', '’': '﹄',
    '（': '︵', '）': '︶', '(': '︵', ')': '︶', '【': '︻', '】': '︼', '〈': '︿', '〉': '﹀', '《': '︽', '》': '︾',
    '〔': '︹', '〕': '︺', '｛': '︷', '｝': '︸', '［': '﹇', '］': '﹈', '[': '﹇', ']': '﹈',
    '、': '︑', '。': '︒', '，': '︐', '：': '︓', '；': '︔', ',': '︐', '.': '︒', ':': '︓', ';': '︔',
}
ROTATE = set('～〜~')                       # 直書時轉 90 度畫（字型裡沒有直式字形的波浪號）
PAIRS = set('…‥—―─')                      # 「……」「——」兩個一組，不拆在兩欄
BANGS = set('!?！？')                       # 驚嘆號、問號：兩個一組橫排在同一格（縱中橫）
HALF = {'！': '!', '？': '?'}
FULL = {'!': '！', '?': '？'}
FAUX_BOLD = 24          # 找不到粗體字型檔時，用一般字型加 max(1, 字級/24) px 的同色描邊加粗
BREAK_MARK = '|'        # 譯文裡的換欄記號（image-manga-v2）：只在這些位置換欄（見 parse_breaks、fit_text）
SEG_SHRINK = 0.85       # 為了不在段裡換欄，字級最多比 S0（每個字都能換欄時放得下的字級）小 15%
# 譯文沒有「|」時用標點切段：前一個單位以這些字結尾＝段的邊界
SEG_PUNCT = set('，、。．！？!?…‥」』）】〕〉》｝,.;；:：～〜~—―')
WAVE_LEN = 0.8          # 直書的波浪號放大到約 0.8 格長（字型裡的「～」只有半格寬，轉成直的看起來像一個小點）
WAVE_MAX_SCALE = 2.5


class RenderError(Exception):
    def __init__(self, code, reason):
        super().__init__(reason)
        self.code = code
        self.reason = reason


# ---------------------------------------------------------------------------
# 載入同資料夾的偵測模組（-I 隔離模式下腳本所在資料夾不在匯入路徑裡；不改 sys.path）
# ---------------------------------------------------------------------------

_detector = []


def detector():
    if not _detector:
        p = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'manga_detect.py')
        if not os.path.isfile(p):
            raise RenderError('RENDER_UNAVAILABLE', 'detector')
        spec = importlib.util.spec_from_file_location('yakuru_manga_detect', p)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        _detector.append(mod)
    return _detector[0]


# ---------------------------------------------------------------------------
# 字元與字型（出處：image_render.py 的 is_hangul／is_cjk／font_path_for／has_glyph，改成按檔案路徑快取）
# ---------------------------------------------------------------------------

def is_hangul(ch):
    o = ord(ch)
    return 0xAC00 <= o <= 0xD7AF or 0x1100 <= o <= 0x11FF or 0x3130 <= o <= 0x318F


def is_cjk(ch):
    o = ord(ch)
    return (0x2E80 <= o <= 0x9FFF or 0xF900 <= o <= 0xFAFF or 0xFE10 <= o <= 0xFE4F
            or 0xFF00 <= o <= 0xFFEF or 0x20000 <= o <= 0x3FFFF or is_hangul(ch))


def is_ascii_alnum(ch):
    return ch.isascii() and ch.isalnum()


def font_paths(lang, text):
    """(主字型路徑, 是不是粗體檔)：同 image_render.font_path_for(bold=True)——先找粗體檔、沒有就一般、再沒有就中文字型。"""
    key = lang if lang in FONTS else 'latin'
    if key == 'latin' and any(is_hangul(c) for c in text):
        key = 'hangul'
    elif key == 'latin' and any(is_cjk(c) for c in text):
        key = 'cjk'
    elif key in ('zh-TW', 'zh-CN', 'ja') and any(is_hangul(c) for c in text):
        key = 'hangul'
    names = FONTS[key]
    for name, bold in ((names[1], True), (names[0], False), (FONTS['cjk'][1], True), (FONTS['cjk'][0], False)):
        p = os.path.join(FONT_DIR, name)
        if os.path.isfile(p):
            return p, bold
    return None, False


_fonts = {}
_glyphs = {}


def tt(path, size):
    k = (path, max(1, int(size)))
    f = _fonts.get(k)
    if f is None:
        f = ImageFont.truetype(path, k[1], index=0)
        _fonts[k] = f
    return f


def has_glyph(path, ch):
    k = (path, ch)
    v = _glyphs.get(k)
    if v is None:
        f = tt(path, 48)
        try:
            v = bytes(f.getmask(ch)) != bytes(f.getmask('\uffff'))
        except Exception:
            v = False
        _glyphs[k] = v
    return v


class FontSet:
    """主字型＋逐字退回（出處：image_render.TextFont）。piece(ch) → [(字型路徑, 字串)]；缺字換替代字或「〓」。"""

    def __init__(self, path, bold):
        self.path = path
        self.bold = bold
        self.chain = [path] + [p for p in (os.path.join(FONT_DIR, n) for n in GLYPH_FALLBACKS)
                               if p != path and os.path.isfile(p)]
        self.counts = {'fallback': 0, 'missing': 0}
        self._ink = None
        self._ink_h = None

    def path_for(self, ch):
        for p in self.chain:
            if has_glyph(p, ch):
                return p
        return None

    def kind(self, ch):
        if ch.isspace():
            return 'space'
        if self.path_for(ch):
            return 'font'
        sub = GLYPH_SUBSTITUTES.get(ch)
        if sub and all(self.path_for(c) for c in sub):
            return 'sub'
        return 'missing'

    def pieces(self, ch, count=False):
        p = self.path_for(ch)
        if p:
            if count and p != self.path:
                self.counts['fallback'] += 1
            return [(p, ch)]
        sub = GLYPH_SUBSTITUTES.get(ch)
        if sub and all(self.path_for(c) for c in sub):
            return [(self.path_for(c), c) for c in sub]
        if count:
            self.counts['missing'] += 1
        return [(self.path_for(MISSING_MARK) or self.path, MISSING_MARK)]

    def length(self, s, size):
        return sum(tt(p, size).getlength(t) for ch in s for p, t in self.pieces(ch))

    def ink_em(self):
        # 參考字的字形寬佔字級幾成（偵測給的 font 是原字的字形寬，換成字型大小要除以這個比例）
        if self._ink is None:
            f = tt(self.path, 200)
            ws = []
            for ch in INK_REF:
                if has_glyph(self.path, ch):
                    bb = f.getmask(ch).getbbox()
                    if bb:
                        ws.append((bb[2] - bb[0]) / 200.0)
            self._ink = float(np.median(ws)) if ws else 0.9
        return self._ink

    def ink_em_h(self):
        # 參考字的字形高佔字級幾成（直書原字的字形高換成字型大小用，見 orig_size）
        if self._ink_h is None:
            f = tt(self.path, 200)
            hs = []
            for ch in INK_REF:
                if has_glyph(self.path, ch):
                    bb = f.getmask(ch).getbbox()
                    if bb:
                        hs.append((bb[3] - bb[1]) / 200.0)
            self._ink_h = float(np.median(hs)) if hs else 0.9
        return self._ink_h

    def mid(self, size):
        # anchor='mm' 的中線和中文字形中心的差（px）：畫的時候往上補，讓字形落在格子正中
        bb = tt(self.path, size).getbbox(INK_REF[0], anchor='mm')
        return (bb[1] + bb[3]) / 2.0


# ---------------------------------------------------------------------------
# 斷字單位：直書的「格」與橫書的「字塊」，再照避頭尾規則黏成不能拆的單位
# ---------------------------------------------------------------------------

def clean_text(s):
    return ' '.join(s.replace('\r', ' ').replace('\n', ' ').replace('\t', ' ').replace('\u3000', ' ').split())


# \u770b\u4e0d\u898b\u7684\u5b57\uff1a\u683c\u5f0f\u5b57\u5143\uff08\u96f6\u5bec\u7a7a\u767d U+200B\u3001\u96f6\u5bec\u9023\u63a5 U+200C/D\u3001U+2060\u3001BOM U+FEFF\u3001\u8edf\u9023\u5b57\u865f\u2026\uff09\u3001\u63a7\u5236\u5b57\u5143\u3001
#   \u884c\uff0f\u6bb5\u5206\u9694\u3001\u7570\u9ad4\u5b57\u9078\u64c7\u5668\uff08\u8868\u60c5\u7b26\u865f\u5f8c\u9762\u5e38\u8ddf\u7684 U+FE0F\uff09\uff0c\u4ee5\u53ca\u5b57\u578b\u88e1\u756b\u6210\u7a7a\u767d\u7684\u586b\u5145\u5b57\uff08\u97d3\u6587\u586b\u5145\u5b57\u3001\u9ede\u5b57\u7a7a\u767d\u3001
#   \u8499\u53e4\u6587\u6bcd\u97f3\u5206\u9694\uff09\u3002\u6392\u7248\u524d\u62ff\u6389\u2014\u2014\u4e0d\u7136\u6703\u88ab\u7576\u6210\u4e00\u822c\u5b57\u6392\u9032\u6b04\u88e1\u3001\u4f54\u4e00\u683c\u7a7a\u767d\uff08\u5b57\u578b\u88e1\u6c92\u6709\u5c31\u756b\u6210\u7f3a\u5b57\u8a18\u865f\uff09\uff1b
#   \u62ff\u6389\u5f8c\u6c92\u6709\u770b\u5f97\u898b\u7684\u5b57\uff1d\u756b\u4e0d\u51fa\u4f86\uff08unrenderable\uff09\u3002\u9019\u88e1\u6c92\u5217\u5230\u3001\u5b57\u578b\u88e1\u537b\u662f\u7a7a\u767d\u7684\u5b57\uff0c\u7531 draw() \u7684\u300c\u5be6\u969b\u58a8\u6c34\u300d\u6aa2\u67e5\u64cb\u4e0b\u3002
INVISIBLE_EXTRA = set('\u115f\u1160\u3164\uffa0\u2800\u180e')


def _invisible(c):
    o = ord(c)
    return (c in INVISIBLE_EXTRA or 0xFE00 <= o <= 0xFE0F or 0xE0100 <= o <= 0xE01EF
            or unicodedata.category(c) in ('Cf', 'Cc', 'Zl', 'Zp'))


def visible_text(s):
    out = []
    for c in s:
        if c.isspace():
            out.append(' ')
        elif _invisible(c):
            continue
        else:
            out.append(c)
    return clean_text(''.join(out))


def parse_breaks(text):
    """譯文裡的換欄記號「|」（image-manga-v2）→ (拿掉記號、空白整理過的字串, 可以換欄的位置)。
    位置＝字串裡的索引 i：可以在第 i 個字之前換欄（開頭、結尾的記號不算）。字串和 clean_text 的結果一樣
    （空白併成一個、頭尾不留），v_cells／h_cells 每格的 'i' 就是這個字串裡的索引。原文裡真的有「|」的情形不處理（當成記號）。"""
    out, brk, sp = [], set(), False
    for c in text:
        if c == BREAK_MARK:
            brk.add(len(out) + (1 if (sp and out) else 0))
            continue
        if c.isspace():
            sp = True
            continue
        if sp and out:
            out.append(' ')
        sp = False
        out.append(c)
    s = ''.join(out)
    return s, frozenset(b for b in brk if 0 < b < len(s))


def v_cells(text, fs):
    """直書的格：[{k:'ch'|'tcy'|'rot', t:畫的字, src:原字, cls:'end'|'start'|None, glue:bool, i:在 clean_text(text) 裡的起點}]
    ch＝直立一格（標點換直式字形）；tcy＝兩個半形字橫排在一格（「!?」「!!」、兩位數字）；rot＝轉 90 度（英文字、三位以上數字、波浪號）。"""
    t = clean_text(text)
    out = []
    i, n = 0, len(t)
    while i < n:
        ch = t[i]
        if ch == ' ':
            i += 1
            continue
        if ch in BANGS:
            j = i
            while j < n and t[j] in BANGS:
                j += 1
            run = ''.join(HALF.get(c, c) for c in t[i:j])
            k = 0
            while k < len(run):
                part = run[k:k + 2]
                if len(part) == 2:
                    out.append({'k': 'tcy', 't': part, 'src': part, 'cls': 'end', 'glue': k > 0, 'i': i + k})
                else:
                    out.append({'k': 'ch', 't': FULL[part], 'src': part, 'cls': 'end', 'glue': k > 0, 'i': i + k})
                k += 2
            i = j
            continue
        if is_ascii_alnum(ch):
            j = i
            while j < n and (is_ascii_alnum(t[j]) or (t[j] in ".'&-" and j + 1 < n and is_ascii_alnum(t[j + 1]))):
                j += 1
            run = t[i:j]
            if len(run) == 1:
                out.append({'k': 'ch', 't': run, 'src': run, 'cls': None, 'glue': False, 'i': i})
            elif len(run) == 2 and run.isdigit():
                out.append({'k': 'tcy', 't': run, 'src': run, 'cls': None, 'glue': False, 'i': i})
            else:
                out.append({'k': 'rot', 't': run, 'src': run, 'cls': None, 'glue': False, 'i': i})
            i = j
            continue
        cls = 'end' if ch in NO_START else ('start' if ch in NO_END else None)
        glue = bool(out) and ch in PAIRS and out[-1]['src'] == ch
        v = VERTICAL_FORMS.get(ch)
        if v and fs.path_for(v):
            out.append({'k': 'ch', 't': v, 'src': ch, 'cls': cls, 'glue': glue, 'i': i})
        elif ch in ROTATE or (v and ch in PAIRS):
            out.append({'k': 'rot', 't': ch, 'src': ch, 'cls': cls, 'glue': glue, 'i': i})
        else:
            out.append({'k': 'ch', 't': ch, 'src': ch, 'cls': cls, 'glue': glue, 'i': i})
        i += 1
    return out


def h_cells(text):
    """橫書的字塊：中日韓字與標點一字一塊，英數字一個字一塊（不拆），空白一塊。'i'＝在 clean_text(text) 裡的起點。"""
    t = clean_text(text)
    out = []
    i, n = 0, len(t)
    while i < n:
        ch = t[i]
        if ch == ' ':
            out.append({'t': ' ', 'src': ' ', 'cls': None, 'glue': False, 'space': True, 'i': i})
            i += 1
        elif is_cjk(ch) or ch in NO_START or ch in NO_END:
            cls = 'end' if ch in NO_START else ('start' if ch in NO_END else None)
            out.append({'t': ch, 'src': ch, 'cls': cls, 'glue': bool(out) and ch in PAIRS and out[-1]['src'] == ch, 'space': False,
                        'i': i})
            i += 1
        else:
            j = i
            while j < n and not (t[j] == ' ' or is_cjk(t[j]) or t[j] in NO_START or t[j] in NO_END):
                j += 1
            out.append({'t': t[i:j], 'src': t[i:j], 'cls': None, 'glue': False, 'space': False, 'i': i})
            i = j
    return out


def units_of(cells):
    """黏成不能拆的單位：不放欄首的字（收尾標點、拗音、「!?」…）黏到前一個；開頭的括號黏到後一個；成對的符號黏在一起。"""
    units = []
    for c in cells:
        if units and not c.get('space') and (c['cls'] == 'end' or c['glue'] or units[-1][-1]['cls'] == 'start') \
                and not units[-1][-1].get('space'):
            units[-1].append(c)
        else:
            units.append([c])
    return units


def seg_starts(units, brk):
    """每個單位前面是不是段的邊界（可以換欄）：[bool]（第 0 個固定 True）。
    有「|」（brk 非空）：單位的第一格剛好從記號的位置開始才算（記號落在單位中間——例如「對|，」標點黏在前一個字——不算）；
    沒有「|」：前一個單位以標點結尾才算（SEG_PUNCT）。空白的前後一律算（橫書的英文照字換行）。"""
    ok = [True] * len(units)
    for k in range(1, len(units)):
        u, p = units[k], units[k - 1]
        if u[0].get('space') or p[-1].get('space'):
            ok[k] = True
        elif brk:
            ok[k] = u[0]['i'] in brk
        else:
            ok[k] = p[-1]['src'][-1:] in SEG_PUNCT
    return ok


def merge_segs(units, lens, spaces, ok, limit):
    """照段的邊界把單位併成段（一段＝一個不能拆的單位）；一段比 limit 長（比一欄長）就不併、照原本的單位（段裡也能換欄）。
    回 (段的單位, 長度, 是不是空白)。"""
    groups = []
    for k in range(len(units)):
        if k == 0 or ok[k] or spaces[k] or spaces[k - 1]:
            groups.append([k])
        else:
            groups[-1].append(k)
    nu, nl, ns = [], [], []
    for g in groups:
        L = sum(lens[k] for k in g)
        if len(g) > 1 and L > limit + 1e-6:
            for k in g:
                nu.append(units[k])
                nl.append(lens[k])
                ns.append(spaces[k])
        else:
            nu.append([c for k in g for c in units[k]])
            nl.append(L)
            ns.append(len(g) == 1 and spaces[g[0]])
    return nu, nl, ns


def breaks_segment(fit, ok):
    """排好的欄（行）有沒有在段的中間換欄（fit 是每個字都能換欄的排法，lines 是單位索引）。"""
    for line in fit['lines'][1:]:
        if line and not ok[line[0]]:
            return True
    return False


# ---------------------------------------------------------------------------
# 排版
# ---------------------------------------------------------------------------

def cell_len_v(c, fs, size):
    if c['k'] == 'rot':
        return max(float(size), fs.length(c['t'], size) + 0.1 * size)
    return float(size)


def unit_lens(units, measure):
    return [sum(measure(c) for c in u) for u in units]


def greedy(lens, spaces, cap):
    """把單位依序放進長度上限 cap 的欄（行）裡；回 [[單位索引...]...]，有單位比 cap 長就回 None。
    spaces[i]＝第 i 個單位是空白（換行時放在行尾、不算長度）。"""
    lines, cur, cl, pend = [], [], 0.0, []
    for i, L in enumerate(lens):
        if spaces[i]:
            if cur:
                pend.append(i)        # 行中的空白：後面還有字放進同一行才算進去
            continue
        if L > cap + 1e-6:
            return None
        pw = sum(lens[j] for j in pend)
        if cur and cl + pw + L > cap + 1e-6:
            lines.append(cur)
            cur, cl, pend, pw = [], 0.0, [], 0.0
        cur.extend(pend)
        cl += pw
        pend = []
        cur.append(i)
        cl += L
    if cur:
        lines.append(cur)
    return lines


def line_len(line, lens, spaces):
    return sum(lens[i] for i in line) if line else 0.0


def balanced(lens, spaces, n):
    """排成最多 n 欄（行）時，讓最長那欄最短的上限（二分搜尋）；回 (欄, 最長的長度) 或 None。"""
    real = [L for L, s in zip(lens, spaces) if not s]
    if not real:
        return None
    lo = max(max(real), sum(lens) / n)
    hi = sum(lens) + 1.0
    if greedy(lens, spaces, lo) is not None and len(greedy(lens, spaces, lo)) <= n:
        hi = lo
    else:
        for _ in range(24):
            mid = (lo + hi) / 2
            g = greedy(lens, spaces, mid)
            if g is not None and len(g) <= n:
                hi = mid
            else:
                lo = mid
            if hi - lo < 0.25:
                break
    g = greedy(lens, spaces, hi)
    if g is None:
        return None
    return g, max(line_len(x, lens, spaces) for x in g)


def place_rect(U, bw, bh, pref=None):
    """長方形 bw×bh 整塊落在 U（bool）裡的左上角 → (x, y, 可放的位置數)；放不下回 None。
    pref＝(cx, cy)：字塊中心最靠近這一點的位置（原字區的中心；超出可放範圍就落在範圍裡最近的位置）；
    沒給就取最靠近「所有可放位置的中心」的位置。"""
    bw, bh = int(math.ceil(bw)), int(math.ceil(bh))
    H, W = U.shape
    if bw > W or bh > H or bw < 1 or bh < 1:
        return None
    ok = cv2.erode(U.astype(np.uint8), np.ones((bh, bw), np.uint8), anchor=(0, 0),
                   borderType=cv2.BORDER_CONSTANT, borderValue=0)
    # anchor=(0,0)：ok[y,x]＝左上角放在 (x,y) 時整塊都在 U 裡；右下角超出範圍的位置不算
    ok[H - bh + 1:, :] = 0
    ok[:, W - bw + 1:] = 0
    ys, xs = np.nonzero(ok)
    if len(xs) == 0:
        return None
    if pref is None:
        cy, cx = ys.mean(), xs.mean()
    else:
        cx, cy = pref[0] - bw / 2.0, pref[1] - bh / 2.0
    k = int(np.argmin((ys - cy) ** 2 + (xs - cx) ** 2))
    return int(xs[k]), int(ys[k]), int(len(xs))


def place_cols(U, Ls, size, pitch, vertical, pref, stroke):
    """整塊長方形放不下時的放法（manga-render-v2）：欄（行）照欄距排好，每一欄沿欄的方向各自找放得下的位置——
    雲朵形、有凹口的泡，長方形的角會撞到凹口，原作的欄也是各自順著泡的形狀上下錯開。
    Ls＝每欄長度（px）；直書的欄由右往左、盡量頂端對齊；橫書的行由上往下、各行置中。每欄（含描邊）整條落在 U 裡。
    回 ([每欄左上角 (x, y)（U 座標，不含描邊）], 可放的位置數) 或 None。"""
    V = U if vertical else U.T                    # V 裡的「欄」一律是直的
    Hv, Wv = V.shape
    sw = int(math.ceil(size + 2 * stroke))
    Lp = [int(math.ceil(L + 2 * stroke)) for L in Ls]
    K = len(Ls)
    if K == 0 or sw > Wv or max(Lp) > Hv or sw < 1:
        return None
    A = cv2.erode(V.astype(np.uint8), np.ones((1, sw), np.uint8), anchor=(0, 0),
                  borderType=cv2.BORDER_CONSTANT, borderValue=0)
    A[:, Wv - sw + 1:] = 0                        # A[y,x]＝寬 sw 的欄左緣放在 x 時，這一列整條在 U 裡
    B = {}
    for L in set(Lp):
        b = cv2.erode(A, np.ones((L, 1), np.uint8), anchor=(0, 0), borderType=cv2.BORDER_CONSTANT, borderValue=0)
        b[Hv - L + 1:, :] = 0                     # b[y,x]＝長 L 的欄頂端放在 y 時整條在 U 裡
        B[L] = b
    if pref is None:
        ys, xs = np.nonzero(V)
        if len(xs) == 0:
            return None
        pa, pl = float(xs.mean()), float(ys.mean())
    else:
        pa, pl = (float(pref[0]), float(pref[1])) if vertical else (float(pref[1]), float(pref[0]))
    sgn = -1 if vertical else 1
    lmax = max(Lp)
    best, count = None, 0
    for x0 in range(0, Wv - sw + 1):
        xk = [int(round(x0 + sgn * k * pitch)) for k in range(K)]
        if min(xk) < 0 or max(xk) > Wv - sw:
            continue
        yk, cost = [], 0.0
        for k in range(K):
            col = np.flatnonzero(B[Lp[k]][:, xk[k]])
            if len(col) == 0:
                break
            ideal = (pl - lmax / 2.0) if vertical else (pl - Lp[k] / 2.0)
            j = int(np.argmin(np.abs(col - ideal)))
            yk.append(int(col[j]))
            cost += float(col[j] - ideal) ** 2
        else:
            count += 1
            ca = (min(xk) + max(xk) + sw) / 2.0
            score = (ca - pa) ** 2 + cost / K
            if best is None or score < best[0] - 1e-9:
                best = (score, xk, yk)
    if best is None:
        return None
    _, xk, yk = best
    pos = [(x + stroke, y + stroke) if vertical else (y + stroke, x + stroke) for x, y in zip(xk, yk)]
    return pos, count


# ---------------------------------------------------------------------------
# 畫字
# ---------------------------------------------------------------------------

def draw_wave(cov, fs, ch, cx, y, cell, size, stroke):
    """直書的波浪號（「～」「〜」「~」）：橫的字形轉 90 度變成直的，再放大到約 WAVE_LEN 格長（最多 WAVE_MAX_SCALE 倍），
    置中在這一格（cx＝欄中線、y＝格頂、cell＝格長）。字型裡的「～」只有半格寬，只轉不放大看起來像一個小點（v1 的觀察）。"""
    tile = Image.new('L', (4 * size, 2 * size), 0)
    td = ImageDraw.Draw(tile)
    x = size
    for p, t in fs.pieces(ch, count=True):
        f = tt(p, size)
        td.text((x, size), t, font=f, anchor='lm', fill=255, stroke_width=stroke, stroke_fill=255)
        x += f.getlength(t)
    bb = tile.getbbox()
    if not bb:
        return
    tile = tile.crop(bb).rotate(-90, expand=True)   # 順時針 90 度：波浪由上往下
    w, h = tile.size
    k = min(WAVE_MAX_SCALE, (WAVE_LEN * size) / max(1, h))
    if k > 1:
        tile = tile.resize((max(1, int(round(w * k))), max(1, int(round(h * k)))), Image.LANCZOS)
        w, h = tile.size
    layer = Image.new('L', cov.size, 0)
    layer.paste(tile, (int(round(cx - w / 2.0)), int(round(y + (cell - h) / 2.0))))
    cov.paste(ImageChops.lighter(cov, layer))


def draw_fit(cov, fit, fs, ox, oy):
    """把排好的字畫進 cov（L 圖，innerBox 大小，255＝字）。ox, oy＝字塊在 cov 裡的左上角。回每欄（行）的字串。"""
    size = fit['size']
    d = ImageDraw.Draw(cov)
    stroke = fit.get('stroke', 0)
    mid = fs.mid(size)
    texts = []
    cols = fit.get('cols')        # 每欄各自錯開的放法（place_cols）：每欄的左上角；None＝整塊長方形
    if fit['mode'] == 'v':
        pitch = size * COL_GAP
        right = ox + fit['w']
        for k, line in enumerate(fit['lines']):
            cx = right - size / 2.0 - k * pitch
            y = float(oy)
            if cols:
                cx, y = cols[k][0] + size / 2.0, float(cols[k][1])
            s = ''
            for ui in line:
                for c in fit['units'][ui]:
                    L = cell_len_v(c, fs, size)
                    s += c['src'] if c['k'] != 'ch' else c['t']
                    if c['k'] == 'ch':
                        for p, t in fs.pieces(c['t'], count=True):
                            d.text((cx, y + size / 2.0 - mid), t, font=tt(p, size), anchor='mm', fill=255,
                                   stroke_width=stroke, stroke_fill=255)
                    elif c['k'] == 'rot' and len(c['t']) == 1 and c['t'] in ROTATE:
                        draw_wave(cov, fs, c['t'], cx, y, L, size, stroke)
                    elif c['k'] == 'tcy':
                        w = fs.length(c['t'], size)
                        sz = size if (c['t'][0] in BANGS or w <= size) else max(6, int(size * size / w))
                        d.text((cx, y + size / 2.0 - fs.mid(sz)), c['t'], font=tt(fs.path, sz), anchor='mm', fill=255,
                               stroke_width=stroke, stroke_fill=255)
                    else:
                        tw = int(math.ceil(fs.length(c['t'], size))) + 2 * size
                        tile = Image.new('L', (tw, 2 * size), 0)
                        td = ImageDraw.Draw(tile)
                        x = size
                        for ch in c['t']:
                            for p, t in fs.pieces(ch, count=True):
                                td.text((x, size - mid), t, font=tt(p, size), anchor='lm', fill=255,
                                        stroke_width=stroke, stroke_fill=255)
                                x += tt(p, size).getlength(t)
                        tile = tile.rotate(-90, expand=True)   # 順時針轉 90 度：字頭朝右（直書裡的橫向文字）
                        # 轉完後原本的 size 留白在上下：字的起點對齊格子頂端
                        px = int(round(cx - tile.size[0] / 2.0))
                        py = int(round(y + 0.05 * size)) - size
                        layer = Image.new('L', cov.size, 0)
                        layer.paste(tile, (px, py))
                        cov.paste(ImageChops.lighter(cov, layer))
                    y += L
            texts.append(s)
    else:
        pitch = size * LINE_GAP
        for k, line in enumerate(fit['lines']):
            Ls = line_len(line, fit['lens'], fit['spaces'])
            x = ox + (fit['w'] - Ls) / 2.0
            cy = oy + size / 2.0 + k * pitch
            if cols:
                x, cy = float(cols[k][0]), cols[k][1] + size / 2.0
            s = ''
            for ui in line:
                for c in fit['units'][ui]:
                    for ch in c['t']:
                        for p, t in fs.pieces(ch, count=True):
                            f = tt(p, size)
                            if not t.isspace():
                                d.text((x, cy - mid), t, font=f, anchor='lm', fill=255,
                                       stroke_width=stroke, stroke_fill=255)
                            x += f.getlength(t)
                    s += c['t']
            texts.append(s)
    return texts


# ---------------------------------------------------------------------------
# 偵測＋畫圖（編碼前）
# ---------------------------------------------------------------------------

def detect_for_render(work):
    md = detector()
    return md.detect(work)


def _box_mask(shape, ib, boxes, pad):
    H, W = shape
    m = np.zeros(shape, bool)
    for b in boxes:
        x1, y1, x2, y2 = (int(v) for v in b)
        x1, y1 = max(0, x1 - pad - ib[0]), max(0, y1 - pad - ib[1])
        x2, y2 = min(W, x2 + pad - ib[0]), min(H, y2 + pad - ib[1])
        if x1 < x2 and y1 < y2:
            m[y1:y2, x1:x2] = True
    return m


def _disk(r):
    r = max(0, int(r))
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))


def draw(work, det, items, lang):
    """work：H×W×3 uint8 RGB（帶透明的圖已合成白底，同 manga_detect.to_rgb_array）；det：detect_for_render(work)。
    items：[{id, dst}]。回 (out, touched, info, stats)：
      out＝畫好的 RGB 陣列（同尺寸）；touched＝bool 陣列，改過的像素（擦字或寫字）；
      info＝每筆 {id, status:'drawn'|'unmatched'|'tooLong'|'unrenderable', mode, size, orig, lines, rect, kind}；
      stats＝見檔頭（不含 detector 以外的版本字串）。"""
    H, W = work.shape[:2]
    gray = cv2.cvtColor(work, cv2.COLOR_RGB2GRAY)
    ink = gray < INK_T
    regions = {r['id']: r for r in det['regions']}
    stats = {'items': len(items), 'regions': len(regions), 'drawn': 0, 'missed': 0, 'unmatched': 0, 'tooLong': 0,
             'unrenderable': 0, 'vertical': 0, 'shrunk': 0, 'free': 0, 'glyphFallback': 0, 'missingGlyphs': 0,
             'detector': det['version']}
    out = work.copy()
    touched = np.zeros((H, W), bool)
    info = []
    plans = []
    fsets = {}
    all_boxes = [(r['id'], r['box']) for r in det['regions']] + [(None, s['box']) for s in det['sfx']]
    for it in items:
        r = regions.get(it['id'])
        if r is None:
            stats['unmatched'] += 1
            info.append({'id': it['id'], 'status': 'unmatched'})
            continue
        text, brk = parse_breaks(visible_text(it['dst']))
        if not text:
            stats['unrenderable'] += 1
            info.append({'id': r['id'], 'status': 'unrenderable'})
            continue
        path, bold = font_paths(lang, text)
        if path is None:
            raise RenderError('RENDER_UNAVAILABLE', 'font')
        fs = fsets.get(path)
        if fs is None:
            fs = fsets[path] = FontSet(path, bold)
        kinds = [fs.kind(c) for c in text if not c.isspace()]
        if not kinds or kinds.count('missing') == len(kinds):
            stats['unrenderable'] += 1
            info.append({'id': r['id'], 'status': 'unrenderable'})
            continue
        ib = r['innerBox']
        inner = r['inner']
        orig = orig_size(ink, r, fs)
        vertical = r['dir'] == 'v' and lang in VERT_LANGS
        # 可排字範圍：泡內遮罩往內縮、扣掉別塊的字區與擬聲。邊距跟字級成比例，每一級字級各算各的（v1 是每縮約兩成
        #   共用那段最大字級的邊距，小一級的字也得留大字的邊距——L548 左下的小泡因此從 11 縮到 10，見計畫第 5 階段）
        #   畫面（不是這段字的墨水：泡裡的小圖、free 範圍裡的頭髮與背景）也扣掉，字不寫在畫上
        others = [b for (i, b) in all_boxes if i != r['id']]
        glyph, art = split_ink(ink, r)
        # 照原字的排法（見 layout_one）：直書欄長＝原字區的高、橫書行寬＝原字區的寬；字塊中心對準原字區中心。
        #   直書的框改橫書畫（目標語不直書）時原字的形狀不能照搬，不給
        bx1, by1, bx2, by2 = r['box']
        ref = None
        if vertical == (r['dir'] == 'v'):
            ref = ((by2 - by1) if vertical else (bx2 - bx1), ((bx1 + bx2) / 2.0 - ib[0], (by1 + by2) / 2.0 - ib[1]))
        ucache = {}

        def U_at(s, r=r, inner=inner, ib=ib, others=others, art=art, ucache=ucache):
            g = max(2, int(round(GUARD * s)))
            mg = max(3, int(round(BUBBLE_MARGIN * s))) if r['kind'] == 'bubble' else 1
            U = ucache.get((g, mg))
            if U is None:
                U = cv2.erode(inner.astype(np.uint8), _disk(INNER_SHRINK + mg), borderType=cv2.BORDER_CONSTANT,
                              borderValue=0).astype(bool) if r['kind'] == 'bubble' else _shrink_rect(inner, mg)
                U &= ~_box_mask(inner.shape, ib, others, g)
                U &= ~cv2.dilate(art.astype(np.uint8), _disk(g)).astype(bool)
                ucache[(g, mg)] = U
            return U
        fit = fit_text(text, brk, fs, U_at, orig, vertical, ref)
        if fit is None:
            stats['tooLong'] += 1
            info.append({'id': r['id'], 'status': 'tooLong', 'orig': orig, 'kind': r['kind']})
            continue
        # 先把字畫在覆蓋圖上：實際墨水（可排字範圍裡夠深的像素）一點都沒有＝畫不出來（字型裡的字形是空白），
        #   這一塊不擦不寫、算 unrenderable——不能擦掉原字卻什麼都沒寫上
        h_, w_ = inner.shape
        cov = Image.new('L', (w_, h_), 0)
        texts = draw_fit(cov, fit, fs, fit['pos'][0], fit['pos'][1])
        U = U_at(fit['size'])
        a = np.asarray(cov, np.float32) / 255.0
        a[~U] = 0.0                       # 可排字範圍以外一個像素都不寫
        if not (a >= 0.5).any():
            stats['unrenderable'] += 1
            info.append({'id': r['id'], 'status': 'unrenderable'})
            continue
        plans.append((r, fs, fit, orig, U, glyph, art, a, texts))
    # 擦字（全部要畫的塊先擦完再寫字：後一塊不會擦掉前一塊的譯文）
    for r, fs, fit, orig, U, glyph, art, a, texts in plans:
        _erase(out, touched, work, ink, r, all_boxes, glyph, art)
    for r, fs, fit, orig, U, glyph, art, a, texts in plans:
        ib = r['innerBox']
        color = _ink_color(work, ink, r)
        reg = out[ib[1]:ib[3], ib[0]:ib[2]].astype(np.float32)
        reg = reg * (1 - a[..., None]) + np.array(color, np.float32) * a[..., None]
        out[ib[1]:ib[3], ib[0]:ib[2]] = np.clip(np.round(reg), 0, 255).astype(np.uint8)
        touched[ib[1]:ib[3], ib[0]:ib[2]] |= a > 0
        x, y = fit['pos']
        info.append({'id': r['id'], 'status': 'drawn', 'mode': fit['mode'], 'size': fit['size'], 'orig': orig,
                     'lines': texts, 'kind': r['kind'], 'seg': fit['seg'], 'stroke': fit['stroke'],
                     'rect': [ib[0] + x, ib[1] + y, ib[0] + x + int(math.ceil(fit['w'])), ib[1] + y + int(math.ceil(fit['h']))]})
        stats['drawn'] += 1
        stats['vertical'] += 1 if fit['mode'] == 'v' else 0
        stats['shrunk'] += 1 if fit['size'] < orig else 0
        stats['free'] += 1 if r['kind'] == 'free' else 0
    for fs in fsets.values():
        stats['glyphFallback'] += fs.counts['fallback']
        stats['missingGlyphs'] += fs.counts['missing']
    stats['missed'] = stats['unmatched'] + stats['tooLong'] + stats['unrenderable']
    info.sort(key=lambda q: q['id'] if isinstance(q['id'], int) else 0)
    return out, touched, info, stats


def glyph_px(ink, r):
    """原字的字形大小（px）。偵測的 font 是主欄的寬度——注音貼得很近時會併進主欄、比字大（合成頁實測大三成）。
    這裡另外量字區裡的墨水元件：比 font 一半大的（注音、濁點、碎筆畫都比這小）取第 90 百分位當字形大小；
    不比 font 大（量不到三個這種元件就用 font）。"""
    f = float(r['font'])
    x1, y1, x2, y2 = r['box']
    sub = ink[y1:y2, x1:x2].astype(np.uint8)
    if sub.size == 0:
        return f
    n, _, st, _ = cv2.connectedComponentsWithStats(sub, connectivity=8)
    sizes = [max(int(st[i][2]), int(st[i][3])) for i in range(1, n)]
    big = [s for s in sizes if s >= 0.5 * f]
    if len(big) < 3:
        return f
    return min(f, float(np.percentile(big, 90)))


def _runs(flags, gap):
    """bool 一維陣列裡連續 True 的段 [(起, 迄)]；中間的空隙小於 gap 的併成一段。"""
    idx = np.flatnonzero(np.diff(np.concatenate([[0], flags.astype(np.int8), [0]])))
    out = []
    for k in range(0, len(idx), 2):
        a, b = int(idx[k]), int(idx[k + 1])
        if out and a - out[-1][1] < gap:
            out[-1][1] = b
        else:
            out.append([a, b])
    return out


def glyph_h(ink, r, gw):
    """直書原字的字形高（px）：字區切成欄（左右空隙 ≥ 0.3 字才算兩欄），每欄只看左邊一個字寬（避開欄右邊的注音），
    上下有空白列就切開，段高在 0.5～1.3 字寬之間的算一個字（注音、濁點、拆開的筆畫比這小；黏在一起的兩個字比這大），
    取第 75 百分位；量不到三個字回 None。gw＝glyph_px 量到的字形寬。"""
    x1, y1, x2, y2 = r['box']
    sub = ink[y1:y2, x1:x2]
    if sub.size == 0 or gw < 4:
        return None
    w = max(1, int(round(gw)))
    hs = []
    for a, b in _runs(sub.any(axis=0), max(2, int(0.3 * gw))):
        col = sub[:, a:a + min(b - a, w)]
        for c, d in _runs(col.any(axis=1), 1):
            xs = np.flatnonzero(col[c:d].any(axis=0))
            # 細長的記號（「！」「｜」直書的長音）不算：寬不到半個字
            if 0.5 * gw <= d - c <= 1.3 * gw and xs[-1] - xs[0] + 1 >= 0.5 * gw:
                hs.append(d - c)
    if len(hs) < 3:
        return None
    return float(np.percentile(hs, 75))


def orig_size(ink, r, fs):
    """原字的字級（換成我們字型的字級）：字形寬 ÷ 我們字型的字寬比例；直書再用字形高 ÷ 字高比例量一次，取大的——
    偵測的 font 是欄寬：假名比漢字窄（「く」「し」「い」），假名多的欄量出來比原字的字級小一成多，字高不受這個影響。
    字高量出來的最多比字寬量的大 15%（假名欄補回來的量；再多多半是兩個字黏在一起量成一個）。"""
    gw = glyph_px(ink, r)
    size = gw / fs.ink_em()
    if r['dir'] == 'v':
        gh = glyph_h(ink, r, gw)
        if gh is not None:
            size = max(size, min(gh / fs.ink_em_h(), 1.15 * size))
    return max(MIN_FONT, int(round(size)))


def stroke_for(fs, size):
    """寫字要加多粗的同色描邊（px）：粗體字型檔＝0（v1 依原字粗細往上加描邊，粗體的泡「嘴」「道」筆畫黏成黑塊）；
    找不到粗體檔、用一般字型＝基本的仿粗 max(1, 字級/FAUX_BOLD)，不再依原字粗細往上加。"""
    return 0 if fs.bold else max(1, int(round(size / FAUX_BOLD)))


def fit_text(text, brk, fs, U_at, orig, vertical, ref):
    """找字級與排法（見檔頭第 1 步）。text＝parse_breaks 整理過的字串、brk＝「|」的位置；U_at(size)＝那一級的可排字範圍。
    1. 每個單位都能換欄（v1 的排法），從原字級每次縮 1px 到 MIN_FONT，第一個放得下的＝S0 的排法；都放不下回 None。
    2. S0 的排法在段的中間換欄 → 從 S0 往下到 S0×SEG_SHRINK（不低於 MIN_FONT）找只在段的邊界換欄的排法，
       找得到用最大的那一級；找不到用 S0 的排法。"""
    fit0 = None
    for s in range(orig, MIN_FONT - 1, -1):
        fit0 = layout_one(text, fs, U_at(s), s, vertical, stroke_for(fs, s), ref)
        if fit0 is not None:
            break
    if fit0 is None:
        return None
    ok = seg_starts(fit0['units'], brk)
    if not breaks_segment(fit0, ok):
        return fit0
    s0 = fit0['size']
    lo = max(MIN_FONT, int(math.ceil(s0 * SEG_SHRINK - 1e-9)))
    for s in range(s0, lo - 1, -1):
        fit = layout_one(text, fs, U_at(s), s, vertical, stroke_for(fs, s), ref, seg=(ok, bool(brk), lo))
        if fit is not None:
            return fit
    return fit0


def layout_one(text, fs, U, size, vertical, stroke=0, ref=None, seg=None):
    """在可排字範圍 U（bool，innerBox 座標）裡用字級 size 排版；放不下回 None。stroke＝描邊加粗的 px（字塊四邊各多佔這麼多）。
    seg＝(ok, marked, s_lo)：只在段的邊界換欄（ok＝seg_starts 的結果；marked＝邊界來自「|」；s_lo＝這次允許的最小字級）。
      段比一欄長（縮到 s_lo 仍比一欄長）就在段裡切：「|」切的段（每段 2–6 字）以可排字範圍的長度為一欄；
      標點切的段（常是整個子句）以原字的欄長（ref）為一欄。
      None＝每個單位都能換欄（v1 的排法）。
    ref＝(原字區的欄長或行寬, (原字區中心 x, y))：照原字的排法——
      欄（行）數＝欄長不超過原字區的高（橫書：行寬不超過原字區的寬；容許多半格）所需的最少欄數；
      這個欄數放不下才加欄（欄變短），加到最多還放不下才減欄（欄比原字長、可能放得進泡的其他地方），都不行回 None（外層縮字）；
      字塊中心對準原字區中心，超出可放範圍就落在範圍裡最近的位置。
    沒給 ref（直書的框改橫書畫，原字的形狀不能照搬）：每種放得下的欄數都試，挑排好的字塊在 U 裡「可以放的位置最多」的
      （字塊形狀最貼合泡的形狀），一樣多時挑欄數少的，放在可放位置的正中間。
    挑好欄數之後把字平均分到各欄（不留只有一兩個字的最後一欄）。"""
    key = (fs.path, text, vertical)
    pre = _units_cache.get(key)
    if pre is None:
        cells = v_cells(text, fs) if vertical else h_cells(text)
        units = units_of(cells)
        spaces = [len(u) == 1 and bool(u[0].get('space')) for u in units]
        pre = _units_cache[key] = (units, spaces)
    units, spaces = pre
    if not [s for s in spaces if not s]:
        return None
    Hu, Wu = U.shape
    area = int(U.sum())
    pitch = size * COL_GAP if vertical else size * LINE_GAP
    if vertical:
        lens = unit_lens(units, lambda c: cell_len_v(c, fs, size))
    else:
        lens = unit_lens(units, lambda c: fs.length(c['t'], size))
    if seg is not None:
        # 段比一欄長＝縮到這次允許的最小字級 s_lo 仍比一欄長（長度跟字級成正比，換算到 s_lo 比）：只有這種段在段裡切；
        #   其餘的段寧可縮字也不切（在 s_lo 放得下的段，不能因為在大字級放不下就被切開）
        ok, marked, s_lo = seg
        along_px = float(Hu if vertical else Wu)
        limit = along_px if (marked or ref is None) else min(along_px, ref[0] + 0.5 * s_lo)
        units, lens, spaces = merge_segs(units, lens, spaces, ok, limit * size / float(s_lo))
    total = sum(L for L, s in zip(lens, spaces) if not s)
    if total * pitch > area:
        return None                # 字的總面積比可排字範圍還大：這一級一定放不下
    along = Hu if vertical else Wu
    across = Wu if vertical else Hu
    n_max = max(1, int((across - size) // pitch) + 1)
    n_min = max(1, int(total // (along + 1e-6)))
    n_hi = min(n_max, len(units))
    pref = None if ref is None else ref[1]

    def attempt(n):
        r = balanced(lens, spaces, n)
        if r is None:
            return None
        lines, longest = r
        k = len(lines)
        if k < n:
            return None            # 少於 n 欄就排得下的，在更小的 n 會試到
        p = place(lines)
        return None if p is None else (p['count'], k, longest, lines, p)

    def place(lines):
        # 先試整塊長方形（v1 的放法）；放不下再試每欄各自錯開（place_cols）。回 {pos, w, h, cols, count} 或 None
        Ls = [line_len(x, lens, spaces) for x in lines]
        k = len(lines)
        bw, bh = ((k - 1) * pitch + size, max(Ls)) if vertical else (max(Ls), (k - 1) * pitch + size)
        pl = place_rect(U, bw + 2 * stroke, bh + 2 * stroke, pref)
        if pl is not None:
            return {'pos': (pl[0] + stroke, pl[1] + stroke), 'w': bw, 'h': bh, 'cols': None, 'count': pl[2]}
        pc = place_cols(U, Ls, size, pitch, vertical, pref, stroke)
        if pc is None:
            return None
        cols, count = pc
        rects = [(x, y, x + size, y + L) if vertical else (x, y, x + L, y + size) for (x, y), L in zip(cols, Ls)]
        x1, y1 = min(q[0] for q in rects), min(q[1] for q in rects)
        x2, y2 = max(q[2] for q in rects), max(q[3] for q in rects)
        return {'pos': (x1, y1), 'w': x2 - x1, 'h': y2 - y1, 'cols': cols, 'count': count}
    best = None
    if ref is None:
        for n in range(n_min, n_hi + 1):
            a = attempt(n)
            if a is not None and (best is None or a[0] > best[0]):
                best = a
    elif n_min <= n_hi:
        cap = ref[0] + 0.5 * size
        n_t = n_hi
        for n in range(n_min, n_hi + 1):
            r = balanced(lens, spaces, n)
            if r is not None and r[1] <= cap + 1e-6:
                n_t = n
                break
        for n in list(range(n_t, n_hi + 1)) + list(range(n_t - 1, n_min - 1, -1)):
            best = attempt(n)
            if best is not None:
                break
    if best is None:
        return None
    _, k, cap, lines0, p0 = best
    # 欄長平均分（不留只有一兩個字的最後一欄）；平均分之後放不下（各欄錯開時可能）就用 balanced 的分法
    lines = even_split(lens, spaces, k, cap)
    p = place(lines)
    if p is None:
        lines, p = lines0, p0
    return {'size': size, 'mode': 'v' if vertical else 'h', 'units': units, 'lines': lines, 'lens': lens,
            'spaces': spaces, 'w': p['w'], 'h': p['h'], 'pos': p['pos'], 'cols': p['cols'], 'n': k, 'stroke': stroke,
            'seg': seg is not None}


def even_split(lens, spaces, k, cap):
    """把單位依序分成剛好 k 欄（行）、每欄不超過 cap，讓各欄長度盡量平均（每欄 (cap−長度)² 的和最小；動態規劃）。
    欄頭欄尾的空白不算。cap 是 balanced() 找到的上限，一定有解。"""
    n = len(lens)
    pre = [0.0]
    for L in lens:
        pre.append(pre[-1] + L)

    def seg(i, j):
        while i < j and spaces[i]:
            i += 1
        while j > i and spaces[j - 1]:
            j -= 1
        return i, j, pre[j] - pre[i]
    INF = float('inf')
    best = [[INF] * (k + 1) for _ in range(n + 1)]
    back = [[-1] * (k + 1) for _ in range(n + 1)]
    best[0][0] = 0.0
    for c in range(1, k + 1):
        for j in range(1, n + 1):
            for i in range(j - 1, -1, -1):
                a, b, L = seg(i, j)
                if L > cap + 1e-6:
                    break
                if a == b or best[i][c - 1] == INF:
                    continue
                v = best[i][c - 1] + (cap - L) ** 2
                if v < best[j][c] - 1e-9:
                    best[j][c] = v
                    back[j][c] = i
    if best[n][k] == INF:
        return greedy(lens, spaces, cap)
    out, j = [], n
    for c in range(k, 0, -1):
        i = back[j][c]
        a, b, _ = seg(i, j)
        out.append(list(range(a, b)))
        j = i
    return out[::-1]


_units_cache = {}


def _shrink_rect(inner, mg):
    m = np.zeros(inner.shape, bool)
    ys, xs = np.nonzero(inner)
    if len(xs):
        m[ys.min() + mg:ys.max() + 1 - mg, xs.min() + mg:xs.max() + 1 - mg] = True
    return m & inner


def _ink_color(work, ink, r):
    x1, y1, x2, y2 = r['box']
    px = work[y1:y2, x1:x2][ink[y1:y2, x1:x2]]
    if len(px) == 0:
        return (0, 0, 0)
    c = np.median(px, axis=0)
    # 原字的顏色（多半是黑）；反鋸齒讓中位數偏淺，取深一點：不比中位數淺、也不淺過 60
    return tuple(int(min(v, 60)) for v in c)


def _window(r, pad):
    ib = r['innerBox']
    h_, w_ = r['inner'].shape
    x1, y1, x2, y2 = r['box']
    win = np.zeros((h_, w_), bool)
    win[max(0, y1 - pad - ib[1]):max(0, y2 + pad - ib[1]), max(0, x1 - pad - ib[0]):max(0, x2 + pad - ib[0])] = True
    return win


def split_ink(ink, r):
    """泡內遮罩範圍（innerBox）裡的墨水分成「這段字」與「畫面」兩種（innerBox 座標的 bool 陣列；都只算泡內遮罩裡的）。
    字＝整個墨水元件落在字區外擴 ERASE_PAD 字的範圍裡、而且不比 2.5 個字大；其餘（框線、頭髮、背景、泡裡的小圖）是畫面。
    元件在 innerBox 再往外一個字的範圍裡量：伸出範圍外的長條（頭髮、背景）不會因為被裁掉而看起來像字。"""
    H, W = ink.shape
    ib = r['innerBox']
    inner = r['inner']
    f = float(r['font'])
    m = int(round(f))
    cx1, cy1, cx2, cy2 = max(0, ib[0] - m), max(0, ib[1] - m), min(W, ib[2] + m), min(H, ib[3] + m)
    n, lab, st, _ = cv2.connectedComponentsWithStats(ink[cy1:cy2, cx1:cx2].astype(np.uint8), connectivity=8)
    pad = max(2, int(round(ERASE_PAD * f)))
    x1, y1, x2, y2 = r['box']
    wx1, wy1, wx2, wy2 = x1 - pad - cx1, y1 - pad - cy1, x2 + pad - cx1, y2 + pad - cy1
    keep = np.zeros(n, bool)
    for i in range(1, n):
        x, y, w, h = (int(v) for v in st[i][:4])
        keep[i] = x >= wx1 and y >= wy1 and x + w <= wx2 and y + h <= wy2 and max(w, h) <= 2.5 * f
    ox, oy = ib[0] - cx1, ib[1] - cy1
    sl = lab[oy:oy + inner.shape[0], ox:ox + inner.shape[1]]
    inkc = sl > 0
    glyph = keep[sl] & inner
    art = inkc & ~keep[sl] & inner
    return glyph, art


def _ring_pixels(work, ink, r, pad, within, others):
    """字區外擴範圍（字區＋pad）外面緊貼的一圈（約半個字寬）裡、不是墨水的像素（N×3）。
    within：innerBox 座標的 bool 陣列，只取這裡面的（對話框＝泡內）；None＝不限（free：圈可以在泡內遮罩外，只讀不寫）。
    別塊的字區不取。"""
    H, W = ink.shape
    f = float(r['font'])
    e = max(3, int(round(0.5 * f)))
    x1, y1, x2, y2 = r['box']
    wx1, wy1, wx2, wy2 = max(0, x1 - pad), max(0, y1 - pad), min(W, x2 + pad), min(H, y2 + pad)
    X1, Y1, X2, Y2 = max(0, wx1 - e), max(0, wy1 - e), min(W, wx2 + e), min(H, wy2 + e)
    m = ~ink[Y1:Y2, X1:X2]
    m[wy1 - Y1:wy2 - Y1, wx1 - X1:wx2 - X1] = False
    for b in others:
        bx1, by1, bx2, by2 = (int(v) for v in b)
        bx1, by1, bx2, by2 = max(X1, bx1 - 1), max(Y1, by1 - 1), min(X2, bx2 + 1), min(Y2, by2 + 1)
        if bx1 < bx2 and by1 < by2:
            m[by1 - Y1:by2 - Y1, bx1 - X1:bx2 - X1] = False
    if within is not None:
        ib = r['innerBox']
        w = np.zeros(m.shape, bool)
        sx1, sy1, sx2, sy2 = max(X1, ib[0]), max(Y1, ib[1]), min(X2, ib[2]), min(Y2, ib[3])
        if sx1 < sx2 and sy1 < sy2:
            w[sy1 - Y1:sy2 - Y1, sx1 - X1:sx2 - X1] = within[sy1 - ib[1]:sy2 - ib[1], sx1 - ib[0]:sx2 - ib[0]]
        m &= w
    return work[Y1:Y2, X1:X2][m]


def _erase(out, touched, work, ink, r, all_boxes, glyph, art):
    """擦掉這段原文；畫面（split_ink 的 art，外擴 2px）和別塊的字區一個像素都不動。
    範圍：對話框（bubble）是泡內遮罩往內縮 2px，free 是泡內遮罩（字區外擴的長方形）。
    底色看「字區外擴範圍外面緊貼的一圈」（約半個字寬、扣掉墨水）：
      ・那一圈是單色 → 字區外擴範圍整片填那個顏色（字的反鋸齒、注音、濁點、JPEG 殘影一起擦乾淨）；
      ・不是單色（網點、漸層、畫面上的字）→ 只擦字的墨水（外擴約 0.12 字）再用 inpaint 從周圍補。"""
    ib = r['innerBox']
    inner = r['inner']
    f = float(r['font'])
    pad = max(2, int(round(ERASE_PAD * f)))
    win = _window(r, pad)
    others = [b for (i, b) in all_boxes if i != r['id']]
    keep_out = _box_mask(inner.shape, ib, others, 1) | cv2.dilate(art.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool)
    sub = work[ib[1]:ib[3], ib[0]:ib[2]]
    sink = ink[ib[1]:ib[3], ib[0]:ib[2]]
    o = out[ib[1]:ib[3], ib[0]:ib[2]]
    if r['kind'] == 'bubble':
        base = cv2.erode(inner.astype(np.uint8), _disk(INNER_SHRINK), borderType=cv2.BORDER_CONSTANT,
                         borderValue=0).astype(bool)
    else:
        base = inner
    bgpx = _ring_pixels(work, ink, r, pad, base if r['kind'] == 'bubble' else None, others)
    if len(bgpx) < 20 and r['kind'] == 'bubble':
        bgpx = sub[base & ~win & ~sink & ~keep_out]   # 字區外擴範圍已經碰到泡的邊：看整個泡
    if len(bgpx) >= 20 and float(np.std(bgpx.astype(np.float32), axis=0).max()) < SOLID_SPREAD:
        E = base & win & ~keep_out
        o[E] = np.round(np.median(bgpx, axis=0)).astype(np.uint8)
    else:
        gd = cv2.dilate(glyph.astype(np.uint8), _disk(max(2, int(round(0.12 * f))))).astype(bool)
        E = gd & base & ~keep_out
        if E.any():
            fixed = cv2.inpaint(np.ascontiguousarray(o), E.astype(np.uint8), 3, cv2.INPAINT_TELEA)
            o[E] = fixed[E]
    touched[ib[1]:ib[3], ib[0]:ib[2]] |= E


# ---------------------------------------------------------------------------
# 輸入輸出（出處：image_render.py 的 validate_request／open_image／encode，錯誤碼與上限相同）
# ---------------------------------------------------------------------------

def emit(obj):
    data = (json.dumps(obj, ensure_ascii=True, separators=(',', ':')) + '\n').encode('ascii')
    sys.stdout.buffer.write(data)
    sys.stdout.buffer.flush()


def fail(code, reason):
    emit({'ok': False, 'code': code, 'reason': reason})


def validate_request(req):
    if not isinstance(req, dict):
        raise RenderError('RENDER_FAILED', 'request')
    W, H = req.get('width'), req.get('height')
    if not (isinstance(W, int) and not isinstance(W, bool) and isinstance(H, int) and not isinstance(H, bool)
            and W > 0 and H > 0):
        raise RenderError('RENDER_FAILED', 'dims')
    if W > MAX_SIDE or H > MAX_SIDE or W * H > MAX_PIXELS:
        raise RenderError('IMAGE_TOO_LARGE', 'dims')
    items = req.get('items')
    if not isinstance(items, list) or len(items) > MAX_ITEMS:
        raise RenderError('RENDER_FAILED', 'items')
    clean, seen = [], set()
    for it in items:
        if not isinstance(it, dict):
            raise RenderError('RENDER_FAILED', 'item')
        i = it.get('id')
        if not isinstance(i, int) or isinstance(i, bool) or i < 1 or i in seen:
            raise RenderError('RENDER_FAILED', 'id')
        seen.add(i)
        dst = it.get('dst')
        if not isinstance(dst, str) or not dst.strip() or len(dst) > MAX_DST_CHARS:
            raise RenderError('RENDER_FAILED', 'text')
        clean.append({'id': i, 'dst': dst})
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


def open_image(raw, W, H, max_height=MAX_SIDE):
    """回 (格式, 原圖 RGB, alpha 或 None, 偵測用的 RGB)。偵測用的圖和 manga_detect.open_image 走同一條路
    （manga_detect.to_rgb_array：帶透明的先合成白底），編號才會和偵測行程給語言模型的一樣。
    max_height：高的上限；只有本機漫畫 worker 會放寬（plans/yakuru-webtoon.md）。"""
    Image.MAX_IMAGE_PIXELS = MAX_PIXELS
    try:
        im = Image.open(io.BytesIO(raw))   # 只讀標頭，不解碼
    except Exception:
        raise RenderError('IMAGE_UNSUPPORTED', 'decode')
    if im.format not in SUPPORTED_FORMATS:
        raise RenderError('IMAGE_UNSUPPORTED', 'format')
    w, h = im.size
    if w > MAX_SIDE or h > max_height or w * h > MAX_PIXELS:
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
    work = detector().to_rgb_array(im)
    has_alpha = im.mode in ('RGBA', 'LA', 'PA') or 'transparency' in im.info
    if has_alpha:
        rgba = np.array(im.convert('RGBA'))
        return fmt, np.ascontiguousarray(rgba[:, :, :3]), np.ascontiguousarray(rgba[:, :, 3]), work
    return fmt, work.copy(), None, work


def encode(fmt, out, out_a):
    # 出處：image_render.encode（JPEG 進 JPEG 出、其餘 PNG；太大時改 JPEG／降品質）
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
        media, data = jpeg()
    if too_big(data) and media == 'image/jpeg':
        media, data = jpeg(85, 2)
    b64 = base64.b64encode(data).decode('ascii')
    if len(b64) > MAX_OUT_BASE64:
        raise RenderError('RENDER_FAILED', 'output-too-large')
    return media, b64


def render(req):
    W, H, items, lang, data = validate_request(req)
    if len(data) > MAX_INPUT_BYTES:
        raise RenderError('IMAGE_TOO_LARGE', 'bytes')
    try:
        raw = base64.b64decode(data, validate=True)
    except Exception:
        raise RenderError('RENDER_FAILED', 'base64')
    fmt, rgb, alpha, work = open_image(raw, W, H)
    # 單執行緒（同 manga_detect：結果不跟 CPU 核心數有關）；inpaint、侵蝕也在這裡面
    threads = cv2.getNumThreads()
    cv2.setNumThreads(1)
    try:
        try:
            det = detect_for_render(work)
        except RenderError:
            raise
        except MemoryError:
            raise
        except Exception:
            raise RenderError('RENDER_FAILED', 'detect')
        if not det.get('manga'):
            raise RenderError('RENDER_FAILED', 'not-manga')
        out, touched, info, stats = draw(work, det, items, lang)
    finally:
        cv2.setNumThreads(threads)
    if alpha is not None:
        # 透明的圖：只有改過的像素換成畫好的（不透明），其餘 RGB 與 alpha 原樣
        res = rgb.copy()
        res[touched] = out[touched]
        out_a = alpha.copy()
        out_a[touched] = 255
        out = res
    else:
        out_a = None
    media, b64 = encode(fmt, out, out_a)
    return {'ok': True, 'mediaType': media, 'base64': b64, 'width': W, 'height': H, 'stats': stats}


def main():
    try:
        if not _IMPORT_OK:
            raise RenderError('RENDER_UNAVAILABLE', 'import')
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
