# -*- coding: utf-8 -*-
"""做漫畫參考答案（ref/<id>.json）的輔助工具。

開發用：不進產品路徑、伺服器不載入、打包不收。真漫畫頁有著作權，輸出一律寫在 repo 外。
只用 Pillow（build 不需要 Pillow；只有 sheets、grid、build --preview 要）。

三個子指令（座標一律是原圖像素，左上含、右下不含）：
  sheets：每個候選框的放大裁切圖（給 agent 讀小字）＋整頁標號圖＋info.txt
      python refkit.py sheets --set <樣本根> --draft <ref-draft 名稱> --out <資料夾> [--only <set>] [--pages a,b]
  grid  ：帶原圖像素刻度的局部圖（給候選框沒框到的字定座標）
      python refkit.py grid --set <樣本根> --page <id> [--box x0,y0,x1,y1] --out <檔.jpg> [--step N] [--draft <名稱>]
  build ：標註檔 → 參考答案（框用候選編號指定，避免手抄座標）
      python refkit.py build --set <樣本根> --draft <名稱> --labels <標註檔資料夾>
             [--out <ref 資料夾>] [--pages a,b] [--source claude] [--force] [--preview <資料夾>]

結束碼：0 正常；1 有頁出錯（其他沒錯的頁照寫）；2 參數錯誤。
格式與檢查規則見同資料夾 README.md「做參考答案：refkit.py」一節。
"""
import argparse
import json
import math
import os
import re
import sys

KINDS = ('say', 'narr', 'card', 'sfx', 'hand', 'title', 'sign', 'note')
SOURCES = ('claude', 'human', 'old-trial')
OVERLAP_MAX = 0.15          # 兩個該翻塊的交集面積／較小那塊面積 > 這個值就報錯
LABEL_BLOCK_KEYS = {'from', 'box', 'trim', 'kind', 'translate', 'text', 'dir', 'note'}
LABEL_TOP_KEYS = {'page', 'blocks', 'drop', 'unsure', 'notes'}

PAGE_MAX = 1600             # page.jpg 長邊上限（只縮顯示）
CROP_PAD_RATIO = 0.25       # 裁切時四周多留框寬高的 25%
CROP_PAD_MIN = 12           # 至少 12px
CELL_SHORT_MIN = 220        # 單格短邊放大到至少約這麼大
CELL_LONG_MAX = 700         # 單格長邊不超過
SHEET_MAX = 1500            # 每張拼圖寬高上限
GRID_LONG = 1400            # grid 圖區域長邊放大到約這麼大
GRID_STEPS = (5, 10, 20, 50, 100, 200, 500)

RED = (220, 30, 30)
GREEN = (20, 150, 60)
GRAY = (120, 120, 120)


class ArgError(Exception):
    pass


# ---------------------------------------------------------------------------
# 共用：樣本集
# ---------------------------------------------------------------------------

def read_json(path):
    with open(path, 'r', encoding='utf-8-sig') as f:
        return json.load(f)


def write_json(path, obj):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    tmp = path + '.tmp'
    with open(tmp, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(obj, f, ensure_ascii=False, indent=2)
        f.write('\n')
    os.replace(tmp, path)


def load_pages(set_root):
    p = os.path.join(set_root, 'pages.json')
    if not os.path.isfile(p):
        raise ArgError('找不到 %s' % p)
    doc = read_json(p)
    pages = doc.get('pages') if isinstance(doc, dict) else None
    if not isinstance(pages, list):
        raise ArgError('pages.json 沒有 pages 陣列')
    return {pg['id']: pg for pg in pages if isinstance(pg, dict) and isinstance(pg.get('id'), str)}, pages


def pick_pages(pages_list, only=None, ids=None):
    out = []
    for pg in pages_list:
        if not isinstance(pg, dict) or not isinstance(pg.get('id'), str):
            continue
        if only and pg.get('set') != only:
            continue
        if ids is not None and pg['id'] not in ids:
            continue
        out.append(pg)
    return out


def split_ids(s):
    if s is None:
        return None
    return [x.strip() for x in s.split(',') if x.strip()]


def image_path(set_root, pg):
    f = pg.get('file')
    if not isinstance(f, str) or f == '' or '\\' in f or os.path.isabs(f) or '..' in f.split('/'):
        raise ValueError('pages.json 的 file 不合格：%r' % (f,))
    return os.path.join(set_root, *f.split('/'))


def draft_dir(set_root, draft):
    if not re.fullmatch(r'[A-Za-z0-9._-]+', draft or ''):
        raise ArgError('--draft 名稱只能用英數字與 . _ -')
    return os.path.join(set_root, 'ref-draft', draft)


def load_draft(set_root, draft, page_id):
    """回 [{id:int, box:[4], from:[run…]}]；檔不存在回 None。"""
    p = os.path.join(draft_dir(set_root, draft), page_id + '.json')
    if not os.path.isfile(p):
        return None
    doc = read_json(p)
    out = []
    for b in doc.get('blocks', []):
        out.append({'id': b['id'], 'box': [float(v) for v in b['box']], 'from': b.get('from') or []})
    return out


def parse_box(s):
    try:
        v = [float(x) for x in s.split(',')]
    except ValueError:
        raise ArgError('--box 要是 x0,y0,x1,y1')
    if len(v) != 4 or not (v[2] > v[0] and v[3] > v[1]):
        raise ArgError('--box 要是 x0,y0,x1,y1，而且右下大於左上')
    return v


def fmt_box(b):
    return '[%s]' % ', '.join(str(int(v)) if float(v).is_integer() else ('%.1f' % v) for v in b)


# ---------------------------------------------------------------------------
# 共用：畫圖（Pillow 延後載入，build 不需要）
# ---------------------------------------------------------------------------

_FONT_CACHE = {}


def load_font(size, bold=True):
    from PIL import ImageFont
    key = (size, bold)
    if key in _FONT_CACHE:
        return _FONT_CACHE[key]
    names = ('arialbd.ttf', 'arial.ttf', 'segoeui.ttf', 'DejaVuSans-Bold.ttf') if bold else ('arial.ttf', 'segoeui.ttf', 'DejaVuSans.ttf')
    font = None
    for name in names:
        try:
            font = ImageFont.truetype(name, size)
            break
        except Exception:
            pass
    if font is None:
        font = ImageFont.load_default()
    _FONT_CACHE[key] = font
    return font


def text_size(draw, s, font):
    l, t, r, b = draw.textbbox((0, 0), s, font=font)
    return r - l, b - t, l, t


def draw_label(draw, x, y, label, font, color, W, H, above=True):
    """白底編號標籤，放在 (x,y) 的左上外側（放不下就放框內），並夾在畫面內。"""
    tw, th, l, t = text_size(draw, label, font)
    bw, bh = tw + 6, th + 4
    lx = min(max(0, x), W - bw)
    ly = y - bh if (above and y - bh >= 0) else y + 2
    ly = min(max(0, ly), H - bh)
    draw.rectangle([lx, ly, lx + bw, ly + bh], fill=(255, 255, 255), outline=color, width=1)
    draw.text((lx + 3 - l, ly + 2 - t), label, fill=color, font=font)


def open_rgb(path):
    from PIL import Image
    im = Image.open(path)
    im.load()
    return im.convert('RGB')


# ---------------------------------------------------------------------------
# sheets
# ---------------------------------------------------------------------------

def crop_region(box, W, H):
    x0, y0, x1, y1 = box
    px = max(CROP_PAD_MIN, (x1 - x0) * CROP_PAD_RATIO)
    py = max(CROP_PAD_MIN, (y1 - y0) * CROP_PAD_RATIO)
    return [max(0, math.floor(x0 - px)), max(0, math.floor(y0 - py)), min(W, math.ceil(x1 + px)), min(H, math.ceil(y1 + py))]


def cell_scale(cw, ch):
    """短邊放大到至少 CELL_SHORT_MIN，但長邊不超過 CELL_LONG_MAX（大框會縮小）。"""
    k = max(1.0, CELL_SHORT_MIN / max(1, min(cw, ch)))
    return min(k, CELL_LONG_MAX / max(1, max(cw, ch)))


def make_cell(im, cand):
    from PIL import Image, ImageDraw
    W, H = im.size
    r = crop_region(cand['box'], W, H)
    crop = im.crop(tuple(r))
    k = cell_scale(r[2] - r[0], r[3] - r[1])
    cw, ch = max(1, round((r[2] - r[0]) * k)), max(1, round((r[3] - r[1]) * k))
    crop = crop.resize((cw, ch), Image.LANCZOS)
    d = ImageDraw.Draw(crop)
    x0, y0, x1, y1 = cand['box']
    # 原框位置（細紅線；box 右下不含，所以畫到 x1−1）
    d.rectangle([(x0 - r[0]) * k, (y0 - r[1]) * k, (x1 - r[0]) * k - 1, (y1 - r[1]) * k - 1], outline=RED, width=2)
    # 格子：上方一條標頭（編號＋座標），不蓋住裁切內容
    f_id = load_font(22)
    f_sm = load_font(13, bold=False)
    tmp = ImageDraw.Draw(crop)
    idw, idh, _, _ = text_size(tmp, '#%s' % cand['id'], f_id)
    info = fmt_box(cand['box'])
    iw, _, _, _ = text_size(tmp, info, f_sm)
    head = idh + 10
    width = max(cw, idw + iw + 20)
    cell = Image.new('RGB', (width, head + ch), (255, 255, 255))
    cell.paste(crop, (0, head))
    dc = ImageDraw.Draw(cell)
    l, t, _, _ = dc.textbbox((0, 0), '#%s' % cand['id'], font=f_id)
    dc.text((4 - l, 5 - t), '#%s' % cand['id'], fill=RED, font=f_id)
    dc.text((idw + 14, 8), info, fill=(60, 60, 60), font=f_sm)
    dc.rectangle([0, 0, width - 1, head + ch - 1], outline=(90, 90, 90), width=1)
    return cell


def pack_sheets(cells, gap=10):
    """依序排成格狀（一列一列放），每張不超過 SHEET_MAX×SHEET_MAX，滿了換下一張。回 [[(cell, x, y)…]…]。"""
    sheets, cur, x, y, row_h = [], [], gap, gap, 0
    for c in cells:
        w, h = c.size
        if x + w + gap > SHEET_MAX and x > gap:          # 換列
            x, y, row_h = gap, y + row_h + gap, 0
        if y + h + gap > SHEET_MAX and cur:              # 換張
            sheets.append(cur)
            cur, x, y, row_h = [], gap, gap, 0
        cur.append((c, x, y))
        x += w + gap
        row_h = max(row_h, h)
    if cur:
        sheets.append(cur)
    return sheets


def render_sheet(items, gap=10):
    from PIL import Image
    W = max(x + c.size[0] for c, x, _ in items) + gap
    H = max(y + c.size[1] for c, _, y in items) + gap
    sheet = Image.new('RGB', (W, H), (205, 205, 205))
    for c, x, y in items:
        sheet.paste(c, (x, y))
    return sheet


def draw_page_overview(im, cands, max_side=PAGE_MAX, color_of=None):
    """整頁標號圖：長邊縮到 max_side（只縮顯示），紅框＋白底編號。color_of(cand) 可改框色。"""
    from PIL import Image, ImageDraw
    W, H = im.size
    s = min(1.0, max_side / max(W, H))
    out = im.resize((max(1, round(W * s)), max(1, round(H * s))), Image.LANCZOS) if s < 1 else im.copy()
    dw, dh = out.size
    d = ImageDraw.Draw(out)
    lw = max(2, round(min(dw, dh) / 400))
    font = load_font(max(14, round(max(dw, dh) / 60)))
    for c in cands:
        x0, y0, x1, y1 = [v * s for v in c['box']]
        color = color_of(c) if color_of else RED
        d.rectangle([x0, y0, max(x0, x1 - 1), max(y0, y1 - 1)], outline=color, width=lw)
    for c in cands:   # 標籤最後畫，不被別的框線蓋住
        x0, y0 = c['box'][0] * s, c['box'][1] * s
        draw_label(d, x0, y0, str(c.get('label', c['id'])), font, color_of(c) if color_of else RED, dw, dh)
    return out


def cmd_sheets(a):
    set_root = a.set
    by_id, plist = load_pages(set_root)
    ids = split_ids(a.pages)
    if ids:
        unknown = [i for i in ids if i not in by_id]
        if unknown:
            raise ArgError('pages.json 裡沒有這些頁：%s' % ', '.join(unknown))
    pages = pick_pages(plist, a.only, ids)
    if not pages:
        raise ArgError('沒有符合條件的頁')
    bad = 0
    for pg in pages:
        pid = pg['id']
        try:
            cands = load_draft(set_root, a.draft, pid)
            if cands is None:
                print('%s：沒有候選檔 ref-draft\\%s\\%s.json，略過' % (pid, a.draft, pid))
                bad += 1
                continue
            im = open_rgb(image_path(set_root, pg))
            W, H = im.size
            odir = os.path.join(a.out, pid)
            os.makedirs(odir, exist_ok=True)
            for old in os.listdir(odir):           # 上次留下的拼圖（張數可能變少）
                if re.fullmatch(r'crops-\d+\.jpg', old):
                    os.remove(os.path.join(odir, old))
            draw_page_overview(im, cands).save(os.path.join(odir, 'page.jpg'), 'JPEG', quality=90)
            sheets = pack_sheets([make_cell(im, c) for c in cands])
            for i, items in enumerate(sheets, 1):
                render_sheet(items).save(os.path.join(odir, 'crops-%d.jpg' % i), 'JPEG', quality=92)
            lines = ['頁 id：%s' % pid, '原圖：%s（%d×%d）' % (pg.get('file'), W, H),
                     '候選：%d 個（來源 ref-draft\\%s）' % (len(cands), a.draft),
                     '拼圖：%d 張（crops-1.jpg…）' % len(sheets), '',
                     '編號\tbox [x0, y0, x1, y1]（原圖像素）\t寬×高\t來自']
            for c in cands:
                b = c['box']
                lines.append('%s\t%s\t%d×%d\t%s' % (c['id'], fmt_box(b), round(b[2] - b[0]), round(b[3] - b[1]), ','.join(c['from']) or '-'))
            with open(os.path.join(odir, 'info.txt'), 'w', encoding='utf-8', newline='\n') as f:
                f.write('\n'.join(lines) + '\n')
            print('%s：候選 %d 個 → %s（page.jpg、crops ×%d、info.txt）' % (pid, len(cands), odir, len(sheets)))
        except Exception as e:
            bad += 1
            print('%s：失敗 %s: %s' % (pid, type(e).__name__, e))
    return 1 if bad else 0


# ---------------------------------------------------------------------------
# grid
# ---------------------------------------------------------------------------

def auto_step(span):
    """格線約 10～20 條：從 GRID_STEPS 挑「條數 ≥ 10」裡最大的 step（線少一點、不擋字）；區域太小就用最小的。"""
    ok = [s for s in GRID_STEPS if span / s >= 10]
    return ok[-1] if ok else GRID_STEPS[0]


def cmd_grid(a):
    from PIL import Image, ImageDraw
    by_id, _ = load_pages(a.set)
    pg = by_id.get(a.page)
    if pg is None:
        raise ArgError('pages.json 裡沒有頁「%s」' % a.page)
    im = open_rgb(image_path(a.set, pg))
    W, H = im.size
    if a.box:
        b = parse_box(a.box)
        r = [max(0, math.floor(b[0])), max(0, math.floor(b[1])), min(W, math.ceil(b[2])), min(H, math.ceil(b[3]))]
        if not (r[2] > r[0] and r[3] > r[1]):
            raise ArgError('--box 和圖（%d×%d）沒有交集' % (W, H))
    else:
        r = [0, 0, W, H]
    rw, rh = r[2] - r[0], r[3] - r[1]
    step = a.step if a.step else auto_step(max(rw, rh))
    k = GRID_LONG / max(rw, rh)
    sw, sh = max(1, round(rw * k)), max(1, round(rh * k))
    region = im.crop(tuple(r)).resize((sw, sh), Image.LANCZOS)

    font = load_font(14, bold=False)
    probe = ImageDraw.Draw(region)
    lw_max, lh, _, _ = text_size(probe, str(max(r[2], r[3])), font)
    ml, mt = lw_max + 12, lh + 10            # 左、上（右、下同寬）留白放刻度
    canvas = Image.new('RGB', (sw + 2 * ml, sh + 2 * mt), (255, 255, 255))
    canvas.paste(region, (ml, mt))

    # 半透明格線（每 5 條一條深的）
    over = Image.new('RGBA', canvas.size, (0, 0, 0, 0))
    od = ImageDraw.Draw(over)
    X = lambda v: ml + (v - r[0]) * k
    Y = lambda v: mt + (v - r[1]) * k
    xs = list(range(math.ceil(r[0] / step) * step, r[2] + 1, step))
    ys = list(range(math.ceil(r[1] / step) * step, r[3] + 1, step))
    for v in xs:
        strong = (v // step) % 5 == 0
        od.line([(X(v), mt), (X(v), mt + sh)], fill=(0, 150, 255, 170 if strong else 95), width=2 if strong else 1)
    for v in ys:
        strong = (v // step) % 5 == 0
        od.line([(ml, Y(v)), (ml + sw, Y(v))], fill=(0, 150, 255, 170 if strong else 95), width=2 if strong else 1)
    canvas = Image.alpha_composite(canvas.convert('RGBA'), over).convert('RGB')
    d = ImageDraw.Draw(canvas)

    # 候選框
    if a.draft:
        cands = load_draft(a.set, a.draft, a.page)
        if cands is None:
            raise ArgError('沒有候選檔 ref-draft\\%s\\%s.json' % (a.draft, a.page))
        lf = load_font(16)
        shown = []
        for c in cands:
            x0, y0, x1, y1 = c['box']
            if x1 <= r[0] or x0 >= r[2] or y1 <= r[1] or y0 >= r[3]:
                continue
            d.rectangle([X(x0), Y(y0), X(x1) - 1, Y(y1) - 1], outline=RED, width=2)
            shown.append(c)
        for c in shown:
            draw_label(d, max(ml, X(c['box'][0])), max(mt, Y(c['box'][1])), str(c['id']), lf, RED, canvas.size[0], canvas.size[1])

    # 刻度數字（原圖像素）：上下緣標 x、左右緣標 y；太密就隔幾條標一次
    spacing = step * k
    def every(label_extent):
        return max(1, math.ceil((label_extent + 6) / spacing))
    nx = every(lw_max)
    ny = every(lh)
    for v in xs:
        if (v // step) % nx:
            continue
        s = str(v)
        tw, th, l, t = text_size(d, s, font)
        x = min(max(0, X(v) - tw / 2), canvas.size[0] - tw)
        d.text((x - l, (mt - th) / 2 - t), s, fill=(0, 0, 0), font=font)
        d.text((x - l, mt + sh + (mt - th) / 2 - t), s, fill=(0, 0, 0), font=font)
        d.line([(X(v), mt - 4), (X(v), mt)], fill=(0, 0, 0), width=1)
        d.line([(X(v), mt + sh), (X(v), mt + sh + 4)], fill=(0, 0, 0), width=1)
    for v in ys:
        if (v // step) % ny:
            continue
        s = str(v)
        tw, th, l, t = text_size(d, s, font)
        y = min(max(0, Y(v) - th / 2), canvas.size[1] - th)
        d.text((ml - 6 - tw - l, y - t), s, fill=(0, 0, 0), font=font)
        d.text((ml + sw + 6 - l, y - t), s, fill=(0, 0, 0), font=font)
        d.line([(ml - 4, Y(v)), (ml, Y(v))], fill=(0, 0, 0), width=1)
        d.line([(ml + sw, Y(v)), (ml + sw + 4, Y(v))], fill=(0, 0, 0), width=1)

    out = a.out
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    canvas.save(out, 'JPEG', quality=92)
    print('%s：區域 %s（%d×%d，原圖 %d×%d），放大 %.2f 倍，格線每 %d px → %s' % (a.page, fmt_box(r), rw, rh, W, H, k, step, out))
    return 0


# ---------------------------------------------------------------------------
# build（純函式部分可單獨測）
# ---------------------------------------------------------------------------

def box_area(b):
    return max(0.0, b[2] - b[0]) * max(0.0, b[3] - b[1])


def inter_area(a, b):
    w = min(a[2], b[2]) - max(a[0], b[0])
    h = min(a[3], b[3]) - max(a[1], b[1])
    return w * h if w > 0 and h > 0 else 0.0


def median(vals):
    v = sorted(vals)
    n = len(v)
    if n == 0:
        return 0
    return v[n // 2] if n % 2 else (v[n // 2 - 1] + v[n // 2]) / 2


def page_order(blocks):
    """整頁的大致閱讀順序（只用來編 id，不影響算分）：
    先把垂直範圍有重疊的塊併成一「段」（掃描線合併 [y0,y1]），段由上到下；段內用 column_order（右到左、欄內上到下）。
    限制：跨段的高塊會把兩段併在一起；跨頁（左右兩頁）的圖會左右頁交錯。"""
    items = sorted(blocks, key=lambda b: (b['box'][1], b['box'][3]))
    bands, end = [], None
    for b in items:
        if bands and b['box'][1] < end:
            bands[-1].append(b)
            end = max(end, b['box'][3])
        else:
            bands.append([b])
            end = b['box'][3]
    out = []
    for band in bands:
        out.extend(column_order(band))
    return out


def column_order(blocks):
    """直書閱讀順序：中心 x 大的在前；中心 x 差小於框寬中位數一半的算同一欄，欄內 y 小的在前。
    和 manga-compare score.js 的 readingOrder 同一個想法。"""
    items = [(b, (b['box'][0] + b['box'][2]) / 2, (b['box'][1] + b['box'][3]) / 2) for b in blocks]
    tol = median([b['box'][2] - b['box'][0] for b in blocks]) / 2
    items.sort(key=lambda it: (-it[1], it[2]))
    lines = []
    for it in items:
        if lines and (-it[1]) - (-lines[-1][0][1]) < tol:
            lines[-1].append(it)
        else:
            lines.append([it])
    out = []
    for line in lines:
        line.sort(key=lambda it: (it[2], -it[1]))
        out.extend(it[0] for it in line)
    return out


def _is_int(v):
    return isinstance(v, int) and not isinstance(v, bool)


def _is_num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def build_page(page_id, cands, labels, W, H, source='claude'):
    """一頁的標註 → 參考答案。
    cands：[{id, box}]（候選）；labels：標註檔內容；W、H：原圖寬高。
    回 dict：{ref（有錯時 None）, errors:[…], warnings:[…], infos:[…], unsure:[{page, ids, refIds, question}], stats}"""
    errors, warnings, infos = [], [], []
    res = {'ref': None, 'errors': errors, 'warnings': warnings, 'infos': infos, 'unsure': [], 'stats': {}}
    if not isinstance(labels, dict):
        errors.append('標註檔要是 JSON 物件')
        return res
    if labels.get('page') != page_id:
        errors.append('page 是 %r，和檔名的「%s」不同' % (labels.get('page'), page_id))
    for k in labels:
        if k not in LABEL_TOP_KEYS:
            warnings.append('不認得的欄位「%s」（忽略；打錯字？）' % k)
    cand_by_id = {}
    for c in cands:
        cand_by_id[c['id']] = c
    blocks_in = labels.get('blocks')
    if not isinstance(blocks_in, list):
        errors.append('blocks 必填（陣列）')
        blocks_in = []
    drop = labels.get('drop', [])
    if drop is None:
        drop = []
    if not isinstance(drop, list) or not all(_is_int(x) for x in drop):
        errors.append('drop 要是候選編號（整數）陣列')
        drop = [x for x in drop if _is_int(x)] if isinstance(drop, list) else []

    used = {}          # 候選編號 → [出現在哪…]
    def use(cid, where):
        used.setdefault(cid, []).append(where)

    built = []         # [{src:索引, box, kind, translate, text, dir, note, cands:[…]}]
    for i, b in enumerate(blocks_in):
        w = 'blocks[%d]' % i
        if not isinstance(b, dict):
            errors.append('%s 要是物件' % w)
            continue
        for k in b:
            if k not in LABEL_BLOCK_KEYS:
                warnings.append('%s 有不認得的欄位「%s」（忽略；打錯字？）' % (w, k))
        has_from, has_box = 'from' in b, 'box' in b
        box = None
        members = []
        if has_from and has_box:
            errors.append('%s 的 from 和 box 只能給一個' % w)
        elif not has_from and not has_box:
            errors.append('%s 要給 from（候選編號）或 box（座標）' % w)
        elif has_from:
            fr = b['from']
            if not isinstance(fr, list) or not fr or not all(_is_int(x) for x in fr):
                errors.append('%s.from 要是非空的候選編號（整數）陣列' % w)
            else:
                for cid in fr:
                    use(cid, w)
                members = [cid for cid in fr if cid in cand_by_id]
                if len(members) == len(fr):
                    bs = [cand_by_id[cid]['box'] for cid in fr]
                    box = [min(x[0] for x in bs), min(x[1] for x in bs), max(x[2] for x in bs), max(x[3] for x in bs)]
            if 'trim' in b:
                t = b['trim']
                if not isinstance(t, list) or len(t) != 4 or not all(_is_num(x) for x in t):
                    errors.append('%s.trim 要是 4 個數字 [dx0, dy0, dx1, dy1]' % w)
                    box = None
                elif box is not None:
                    box = [box[0] + t[0], box[1] + t[1], box[2] + t[2], box[3] + t[3]]
        else:
            bx = b['box']
            if 'trim' in b:
                errors.append('%s 的 trim 只能配 from（box 直接寫最後的座標）' % w)
            if not isinstance(bx, list) or len(bx) != 4 or not all(_is_num(x) for x in bx):
                errors.append('%s.box 要是 4 個數字 [x0, y0, x1, y1]' % w)
            else:
                box = [float(x) for x in bx]
        if box is not None:
            box = [int(round(v)) for v in box]
            if not (box[2] > box[0] and box[3] > box[1]):
                errors.append('%s 的框 %s 右下要大於左上' % (w, fmt_box(box)))
            elif box[0] < 0 or box[1] < 0 or box[2] > W or box[3] > H:
                errors.append('%s 的框 %s 超出圖（%d×%d）' % (w, fmt_box(box), W, H))
        kind = b.get('kind')
        if kind not in KINDS:
            errors.append('%s.kind 只能是 %s（拿到 %r）' % (w, '|'.join(KINDS), kind))
        tr = b.get('translate')
        if not isinstance(tr, bool):
            errors.append('%s.translate 要是 true 或 false（拿到 %r）' % (w, tr))
        text = b.get('text')
        if text is not None and not isinstance(text, str):
            errors.append('%s.text 要是字串或 null' % w)
            text = None
        if isinstance(text, str):
            clean = re.sub(r'\s+', '', text)
            if clean != text:
                infos.append('%s 的 text 去掉了空白／換行：%r → %r' % (w, text, clean))
            text = clean
        d = b.get('dir')
        if d is not None and d not in ('v', 'h'):
            errors.append('%s.dir 只能是 v 或 h' % w)
        note = b.get('note', '')
        if note is None:
            note = ''
        if not isinstance(note, str):
            errors.append('%s.note 要是字串' % w)
            note = ''
        if tr is True and not text:
            warnings.append('%s 是該翻的塊，但 text 是 %s（讀字時這一群不計分）' % (w, 'null' if text is None else '空字串'))
        built.append({'src': i, 'box': box, 'kind': kind, 'translate': tr, 'text': text, 'dir': d, 'note': note, 'cands': members})

    for cid in drop:
        use(cid, 'drop')

    # 每個候選恰好出現一次
    missing = sorted(cid for cid in cand_by_id if cid not in used)
    dup = sorted((cid, ws) for cid, ws in used.items() if len(ws) > 1)
    unknown = sorted(cid for cid in used if cid not in cand_by_id)
    if missing:
        errors.append('候選沒有列到（要放進某塊的 from 或 drop）：%s' % ', '.join(map(str, missing)))
    for cid, ws in dup:
        errors.append('候選 %s 出現 %d 次（%s）' % (cid, len(ws), '、'.join(ws)))
    if unknown:
        errors.append('不存在的候選編號：%s（這頁候選是 1～%d）' % (', '.join(map(str, unknown)), len(cands)))

    # 該翻的塊彼此不該重疊
    tr_blocks = [x for x in built if x['translate'] is True and x['box'] is not None and box_area(x['box']) > 0]
    for i in range(len(tr_blocks)):
        for j in range(i + 1, len(tr_blocks)):
            a, b = tr_blocks[i], tr_blocks[j]
            ia = inter_area(a['box'], b['box'])
            if ia <= 0:
                continue
            ratio = ia / min(box_area(a['box']), box_area(b['box']))
            if ratio > OVERLAP_MAX:
                errors.append('該翻的塊重疊 %.0f%%（> %.0f%%）：blocks[%d] %s 和 blocks[%d] %s'
                              % (ratio * 100, OVERLAP_MAX * 100, a['src'], fmt_box(a['box']), b['src'], fmt_box(b['box'])))

    # unsure
    unsure_in = labels.get('unsure', [])
    if unsure_in is None:
        unsure_in = []
    if not isinstance(unsure_in, list):
        errors.append('unsure 要是陣列')
        unsure_in = []
    unsure_ok = []
    for i, u in enumerate(unsure_in):
        w = 'unsure[%d]' % i
        if not isinstance(u, dict):
            errors.append('%s 要是物件' % w)
            continue
        ids = u.get('ids', [])
        if ids is None:
            ids = []
        if not isinstance(ids, list) or not all(_is_int(x) for x in ids):
            errors.append('%s.ids 要是候選編號（整數）陣列' % w)
            continue
        bad = [x for x in ids if x not in cand_by_id]
        if bad:
            errors.append('%s.ids 有不存在的候選編號：%s' % (w, ', '.join(map(str, bad))))
            continue
        q = u.get('question', '')
        if not isinstance(q, str) or not q.strip():
            errors.append('%s.question 要寫問題（非空字串）' % w)
            continue
        unsure_ok.append({'ids': ids, 'question': q})

    notes = labels.get('notes', '')
    if notes is None:
        notes = ''
    if not isinstance(notes, str):
        errors.append('notes 要是字串')
        notes = ''

    if errors:
        res['unsure'] = [{'page': page_id, 'ids': u['ids'], 'refIds': None, 'question': u['question']} for u in unsure_ok]
        return res

    ordered = page_order(built)
    cand_to_ref = {}
    out_blocks = []
    for n, x in enumerate(ordered, 1):
        for cid in x['cands']:
            cand_to_ref[cid] = n
        out_blocks.append({'id': n, 'box': x['box'], 'kind': x['kind'], 'translate': x['translate'],
                           'text': x['text'], 'dir': x['dir'], 'note': x['note']})
    res['ref'] = {'page': page_id, 'source': source, 'blocks': out_blocks, 'notes': notes}
    res['unsure'] = [{'page': page_id, 'ids': u['ids'],
                      'refIds': sorted({cand_to_ref[c] for c in u['ids'] if c in cand_to_ref}),
                      'question': u['question']} for u in unsure_ok]
    res['stats'] = {'blocks': len(out_blocks), 'translate': sum(1 for x in out_blocks if x['translate']),
                    'neutral': sum(1 for x in out_blocks if not x['translate']), 'drop': len(drop),
                    'byBox': sum(1 for x in built if not x['cands'])}
    return res


def cmd_build(a):
    if a.source not in SOURCES:
        raise ArgError('--source 只能是 %s' % '|'.join(SOURCES))
    set_root = a.set
    by_id, _ = load_pages(set_root)
    if not os.path.isdir(a.labels):
        raise ArgError('找不到標註檔資料夾 %s' % a.labels)
    draft_dir(set_root, a.draft)
    out_dir = a.out or os.path.join(set_root, 'ref')
    ids = split_ids(a.pages)
    if ids is None:
        ids = sorted(f[:-5] for f in os.listdir(a.labels) if f.endswith('.json') and not f.startswith('_'))
    if not ids:
        raise ArgError('標註檔資料夾裡沒有 <id>.json')
    bad = 0
    unsure_all = []
    for pid in ids:
        lp = os.path.join(a.labels, pid + '.json')
        pg = by_id.get(pid)
        problems = []
        if pg is None:
            problems.append('pages.json 裡沒有這一頁')
        if not os.path.isfile(lp):
            problems.append('沒有標註檔 %s' % lp)
        cands = load_draft(set_root, a.draft, pid) if pg is not None else None
        if pg is not None and cands is None:
            problems.append('沒有候選檔 ref-draft\\%s\\%s.json' % (a.draft, pid))
        W, H = (pg or {}).get('w'), (pg or {}).get('h')
        if pg is not None and not (_is_int(W) and _is_int(H)):
            try:
                from PIL import Image
                with Image.open(image_path(set_root, pg)) as im:
                    W, H = im.size
            except Exception as e:
                problems.append('拿不到原圖寬高（pages.json 沒有 w/h，讀圖也失敗：%s）' % type(e).__name__)
        if problems:
            bad += 1
            print('✗ %s：%s' % (pid, '；'.join(problems)))
            continue
        try:
            labels = read_json(lp)
        except Exception as e:
            bad += 1
            print('✗ %s：標註檔不是合格的 JSON（%s）' % (pid, e))
            continue
        r = build_page(pid, cands, labels, W, H, a.source)
        unsure_all.extend(r['unsure'])
        dst = os.path.join(out_dir, pid + '.json')
        if not r['errors'] and os.path.exists(dst) and not a.force:
            r['errors'].append('%s 已存在（要覆蓋加 --force）' % dst)
        if r['errors']:
            bad += 1
            print('✗ %s：%d 個錯，沒寫檔' % (pid, len(r['errors'])))
            for e in r['errors']:
                print('    錯：' + e)
        else:
            write_json(dst, r['ref'])
            s = r['stats']
            print('✓ %s → %s（%d 塊：該翻 %d、中性 %d；丟掉候選 %d；直接給座標 %d）'
                  % (pid, dst, s['blocks'], s['translate'], s['neutral'], s['drop'], s['byBox']))
            if a.preview:
                try:
                    im = open_rgb(image_path(set_root, pg))
                    pv = draw_page_overview(im, r['ref']['blocks'], color_of=lambda b: GREEN if b['translate'] else GRAY)
                    os.makedirs(a.preview, exist_ok=True)
                    pv.save(os.path.join(a.preview, pid + '.jpg'), 'JPEG', quality=90)
                except Exception as e:
                    print('    預覽圖失敗：%s: %s' % (type(e).__name__, e))
        for w in r['warnings']:
            print('    警告：' + w)
        for m in r['infos']:
            print('    提示：' + m)
    up = os.path.join(a.labels, '_unsure.json')
    # 只處理部分頁（--pages）時，保留檔裡其他頁的條目
    done = set(ids)
    try:
        old = read_json(up) if os.path.isfile(up) else []
        kept = [u for u in old if isinstance(u, dict) and u.get('page') not in done] if isinstance(old, list) else []
    except Exception:
        kept = []
    unsure_all = sorted(kept + unsure_all, key=lambda u: str(u.get('page')))
    write_json(up, unsure_all)
    print('拿不準：%d 條 → %s' % (len(unsure_all), up))
    print('結果：%d 頁成功、%d 頁有錯' % (len(ids) - bad, bad))
    return 1 if bad else 0


# ---------------------------------------------------------------------------

def main(argv=None):
    try:
        sys.stdout.reconfigure(encoding='utf-8')
    except Exception:
        pass
    ap = argparse.ArgumentParser(prog='refkit.py', description='做漫畫參考答案的輔助工具（sheets／grid／build）')
    sub = ap.add_subparsers(dest='cmd')
    s = sub.add_parser('sheets', help='每個候選框的放大裁切圖＋整頁標號圖＋info.txt')
    s.add_argument('--set', required=True)
    s.add_argument('--draft', required=True)
    s.add_argument('--out', required=True)
    s.add_argument('--only')
    s.add_argument('--pages')
    g = sub.add_parser('grid', help='帶原圖像素刻度的局部圖')
    g.add_argument('--set', required=True)
    g.add_argument('--page', required=True)
    g.add_argument('--box')
    g.add_argument('--out', required=True)
    g.add_argument('--step', type=int)
    g.add_argument('--draft')
    b = sub.add_parser('build', help='標註檔 → 參考答案')
    b.add_argument('--set', required=True)
    b.add_argument('--draft', required=True)
    b.add_argument('--labels', required=True)
    b.add_argument('--out')
    b.add_argument('--pages')
    b.add_argument('--source', default='claude')
    b.add_argument('--force', action='store_true')
    b.add_argument('--preview')
    try:
        a = ap.parse_args(argv)
    except SystemExit as e:
        return 2 if e.code else 0
    if not a.cmd:
        ap.print_help()
        return 2
    try:
        if a.cmd == 'grid' and a.step is not None and a.step <= 0:
            raise ArgError('--step 要是正整數')
        return {'sheets': cmd_sheets, 'grid': cmd_grid, 'build': cmd_build}[a.cmd](a)
    except ArgError as e:
        print('參數錯誤：%s' % e)
        return 2


if __name__ == '__main__':
    sys.exit(main())
