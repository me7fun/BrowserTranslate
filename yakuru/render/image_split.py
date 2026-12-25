# Yakuru 長圖切段：把太高的圖切成幾條橫帶（plans/yakuru-image-long.md「切點」）。
#
# 協定（每次請求由 image-long.js 啟動一次）：
#   stdin 一行 JSON {imageBase64, mediaType, width, height, maxHeight, maxParts}
#   stdout 一行 JSON（只有 ASCII）：成功 {ok:true, parts:[{y0, y1, hardTop, hardBottom, end, mediaType, base64}]}，由上到下；
#     y0（含）、y1（不含）＝這段在原圖的上下界；hardTop／hardBottom＝那一邊是硬切（和鄰段重疊 OVERLAP）；
#     end＝下邊界怎麼來的：blank（整列同底色）｜frame（上下不變，容許直框線）｜smooth（平滑漸層）｜hard（硬切）｜end（圖的底）。
#   失敗 {ok:false, code, reason}。code 同 image_render.py；段數不夠蓋滿整張＝RENDER_FAILED／too-many-parts（不丟內容）。
# 規則：只用 numpy、PIL；不連網、不寫檔；stdout／stderr 不印圖與例外訊息（reason 只放固定短標記或例外類別名）。
# 開圖的檢查（格式、動圖、EXIF 轉向、尺寸）和 image_render.py 相同；那個檔缺套件時會在匯入當下結束行程，所以照抄不匯入。

import base64
import io
import json
import sys


def emit(obj):
    data = (json.dumps(obj, ensure_ascii=True, separators=(',', ':')) + '\n').encode('ascii')
    sys.stdout.buffer.write(data)
    sys.stdout.buffer.flush()


def fail(code, reason):
    emit({'ok': False, 'code': code, 'reason': reason})


try:
    import numpy as np
    from PIL import Image
except Exception:
    if __name__ != '__main__':      # 被 mangalocal/strips.py 匯入時交給匯入的那邊處理，不結束它的行程
        raise
    fail('RENDER_UNAVAILABLE', 'import')
    sys.exit(0)

MAX_INPUT_BYTES = 24 * 1024 * 1024
MAX_PIXELS = 12000000
MAX_WIDTH = 4096
MAX_HEIGHT = 13000
MAX_PART_BYTES = 3584 * 1024
MAX_OUT_BASE64 = 12 * 1024 * 1024
SUPPORTED_FORMATS = {'PNG', 'JPEG', 'GIF', 'WEBP'}
JPEG_SETTINGS = ((95, 0), (85, 2))

OVERLAP = 240
MIN_TAIL = 64
WIDE_BAND = 32
NARROW_BAND = {'blank': 8, 'frame': 16, 'smooth': 12}
BAND_KINDS = ('blank', 'frame', 'smooth')

SCAN_ROWS = 512
FRAME_LAG = 4


class SplitError(Exception):
    def __init__(self, code, reason):
        super().__init__(reason)
        self.code = code
        self.reason = reason


def is_int(v):
    return isinstance(v, int) and not isinstance(v, bool)


def validate_request(req):
    if not isinstance(req, dict):
        raise SplitError('RENDER_FAILED', 'request')
    W, H = req.get('width'), req.get('height')
    if not (is_int(W) and is_int(H) and W > 0 and H > 0):
        raise SplitError('RENDER_FAILED', 'dims')
    if W > MAX_WIDTH or H > MAX_HEIGHT or W * H > MAX_PIXELS:
        raise SplitError('IMAGE_TOO_LARGE', 'dims')
    max_height, max_parts = req.get('maxHeight'), req.get('maxParts')
    if not (is_int(max_height) and is_int(max_parts) and max_height > 2 * OVERLAP and max_parts > 0):
        raise SplitError('RENDER_FAILED', 'limits')
    data = req.get('imageBase64')
    if not isinstance(data, str) or not data:
        raise SplitError('RENDER_FAILED', 'image')
    if len(data) > MAX_INPUT_BYTES:
        raise SplitError('IMAGE_TOO_LARGE', 'bytes')
    return W, H, max_height, max_parts, data


def exif_orientation(im):
    try:
        return int(im.getexif().get(0x0112, 1) or 1)
    except Exception:
        return 1


def open_rgb_on_white(raw, W, H):
    Image.MAX_IMAGE_PIXELS = MAX_PIXELS
    try:
        im = Image.open(io.BytesIO(raw))
    except Exception:
        raise SplitError('IMAGE_UNSUPPORTED', 'decode')
    if im.format not in SUPPORTED_FORMATS:
        raise SplitError('IMAGE_UNSUPPORTED', 'format')
    if im.size != (W, H):
        raise SplitError('RENDER_FAILED', 'size-mismatch')
    if getattr(im, 'n_frames', 1) > 1 or getattr(im, 'is_animated', False):
        raise SplitError('IMAGE_UNSUPPORTED', 'animated')
    if im.format == 'JPEG' and exif_orientation(im) != 1:
        raise SplitError('IMAGE_UNSUPPORTED', 'exif-orientation')
    try:
        im.load()
    except Exception:
        raise SplitError('IMAGE_UNSUPPORTED', 'decode')
    if im.mode in ('I;16', 'I;16B', 'I;16L', 'I'):
        arr = np.asarray(im, dtype=np.uint32)
        im = Image.fromarray((arr >> 8 if arr.max() > 255 else arr).astype(np.uint8), 'L')
    if im.mode in ('RGBA', 'LA', 'PA') or 'transparency' in im.info:
        rgba = im.convert('RGBA')
        im = Image.new('RGB', im.size, (255, 255, 255))
        im.paste(rgba, mask=rgba.getchannel('A'))
    return np.asarray(im.convert('RGB'))


def without_margin(rgb, share):
    m = max(1, int(rgb.shape[1] * share))
    return rgb[:, m:-m] if rgb.shape[1] > 2 * m + FRAME_LAG else rgb


def row_flags(rgb):
    H = rgb.shape[0]
    flags = {kind: np.zeros(H, bool) for kind in BAND_KINDS}
    inner, nearly_full = without_margin(rgb, .04), without_margin(rgb, .01)
    for top in range(0, H, SCAN_ROWS):
        end = min(H, top + SCAN_ROWS)
        rows = inner[top:end].astype(np.int16)
        off_background = np.abs(rows - np.median(rows, axis=1, keepdims=True)).max(2) > 12
        flags['blank'][top:end] = off_background.mean(1) <= .002
        side_steps = np.abs(rows[:, 3:] - rows[:, :-3]).max(2) > 22
        flags['smooth'][top:end] = side_steps.mean(1) <= .001
        first = max(top, FRAME_LAG)
        if first < end:
            rows = nearly_full[first - FRAME_LAG:end].astype(np.int16)
            changed = np.abs(rows[FRAME_LAG:] - rows[:-FRAME_LAG]).max(2) > 14
            flags['frame'][first:end] = changed.mean(1) <= .0015
    return flags


def runs(flags):
    edges = np.flatnonzero(np.diff(np.concatenate(([0], flags.astype(np.int8), [0]))))
    return [(int(s), int(e)) for s, e in zip(edges[::2], edges[1::2])]


def best_cut(bands, lo, hi, ideal, min_band):
    best = None
    for s, e in bands:
        s, e = max(s, lo), min(e, hi)
        if e - s < min_band:
            continue
        cut = (s + e) // 2
        score = min(e - s, 60) / 60 - .8 * abs(cut - ideal) / (hi - lo)
        if best is None or score > best[0]:
            best = (score, cut)
    return best and best[1]


def find_blank_cut(bands, windows, hi, ideal):
    every_kind = [(lo, kind) for lo in windows for kind in BAND_KINDS]
    blank_first = [(lo, 'blank') for lo in windows] + every_kind
    for order, min_band in ((blank_first, dict.fromkeys(BAND_KINDS, WIDE_BAND)), (every_kind, NARROW_BAND)):
        for lo, kind in order:
            cut = best_cut(bands[kind], lo, hi, ideal, min_band[kind])
            if cut is not None:
                return cut, kind
    return None


def height_covered_by_hard_cuts(parts, max_height):
    return parts * max_height - (parts - 1) * OVERLAP if parts > 0 else 0


def plan_parts(bands, H, max_height, max_parts):
    if H > height_covered_by_hard_cuts(max_parts, max_height):
        raise SplitError('RENDER_FAILED', 'too-many-parts')
    parts = []
    y, hard_top = 0, False
    while H - y > max_height:
        rest = H - y
        fewest = -(-rest // max_height)
        parts_after = max_parts - len(parts) - 1
        lowest = H - height_covered_by_hard_cuts(parts_after, max_height)
        keeps_fewest = max(y + max_height * 3 // 10, H - (fewest - 1) * max_height)
        half = y + max_height // 2
        found = find_blank_cut(bands, [max(lowest, keeps_fewest), max(lowest, half)],
                               min(y + max_height, H - MIN_TAIL), y + rest // fewest)
        cut, kind = found or (y + max_height, 'hard')
        parts.append({'y0': y, 'y1': cut, 'hardTop': hard_top, 'hardBottom': kind == 'hard', 'end': kind})
        hard_top = kind == 'hard'
        y = cut - OVERLAP if hard_top else cut
    parts.append({'y0': y, 'y1': H, 'hardTop': hard_top, 'hardBottom': False, 'end': 'end'})
    return parts


def encode_parts(rgb, parts):
    for quality, subsampling in JPEG_SETTINGS:
        encoded = []
        for p in parts:
            buf = io.BytesIO()
            Image.fromarray(rgb[p['y0']:p['y1']]).save(buf, format='JPEG', quality=quality, subsampling=subsampling)
            encoded.append(buf.getvalue())
        if max(map(len, encoded)) <= MAX_PART_BYTES and sum(map(len, encoded)) * 4 / 3 <= MAX_OUT_BASE64:
            return [{**p, 'mediaType': 'image/jpeg', 'base64': base64.b64encode(d).decode('ascii')} for p, d in zip(parts, encoded)]
    raise SplitError('RENDER_FAILED', 'output-too-large')


def split(req):
    W, H, max_height, max_parts, data = validate_request(req)
    try:
        raw = base64.b64decode(data, validate=True)
    except Exception:
        raise SplitError('RENDER_FAILED', 'base64')
    rgb = open_rgb_on_white(raw, W, H)
    bands = {kind: runs(flags) for kind, flags in row_flags(rgb).items()}
    return {'ok': True, 'parts': encode_parts(rgb, plan_parts(bands, H, max_height, max_parts))}


def main():
    try:
        line = sys.stdin.buffer.readline(MAX_INPUT_BYTES + 1024 * 1024)
        try:
            req = json.loads(line.decode('utf-8'))
        except Exception:
            raise SplitError('RENDER_FAILED', 'json')
        emit(split(req))
    except SplitError as e:
        fail(e.code, e.reason)
    except MemoryError:
        fail('RENDER_FAILED', 'memory')
    except Exception as e:
        fail('RENDER_FAILED', 'exc:' + type(e).__name__[:36])


if __name__ == '__main__':
    main()
