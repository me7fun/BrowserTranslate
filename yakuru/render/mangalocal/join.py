# -*- coding: utf-8 -*-
"""漫畫本機翻譯 worker：接縫——對話框被網站切在上下兩張圖中間時，兩張靠縫的一條接成一張來處理（plans/yakuru-webtoon-join.md〈設計一〉第 4、8 節）。

職責：怎麼接、像素接不接得起來、哪些塊跨縫、補丁不透明的範圍、補丁換回各自那張圖的像素。找字、讀字、擦字、貼字由 worker 用既有的模組做。
介面：
  Seam(above, below)          above、below＝整張圖 H×W×3 RGB。.canvas＝接起來的圖（寬＝上張的寬）、.seam＝縫的位置（下張的第一列）。
                              只看兩張圖就決定怎麼接，所以 join-analyze 與 join-render 接出來的一定相同。
  rows_match(a, b)            縫的上下兩列像素：'yes'｜'no'｜'flat'（兩列都整列同色，看不出來）
  crossing(canvas, seam, blocks, free)  跨縫的塊，加上同一個跨縫對話框裡的其他塊；free＝框外的字要不要看
  keep_alone(canvas, seam, cross, singles)  框外的跨縫塊裡，單張本來就自成一塊的字拆出來；回 (跨縫的塊, 拆出來的塊)
  touches_outer(block, H)     塊的對話框碰到接起來那張的上下緣（框太大，或跨三張圖）
  cover(canvas, drawn, others, probes, changed)  補丁不透明的範圍（接起來那張的 bool 遮罩）
  Seam.patches(out, mask, changed)  → {'above', 'below'}，各是 ([x1,y1,x2,y2], 補丁 RGBA, 原圖 RGBA) 或 None，座標是那張圖自己的像素；
                              兩份 RGBA 的不透明範圍相同
"""
import cv2
import numpy as np
from PIL import Image

from . import boxes as B
from . import draw
from . import erase
from . import strips

INK = strips.FRAME_INK    # 和整列的中位數差 ≥ 40 才算有東西；上下兩列差 ≥ 40 才算對不上
ROW_SHIFT = 3             # 斜線每一列會橫移，左右 3 px 內找得到同色的就算對上
# 兩列都有東西時，兩個條件都過才算同一張圖切開的（56 個真縫裡兩列都有東西的 30 個；對照 456 組同作品不相鄰、3540 組一般漫畫頁兩兩、
#   15865 組任意兩列）：
ROW_CORR = 0.7            # 整列明暗走勢的相關：代打「同樣的東西在同樣的橫向位置」。真縫 0.76～1.00；對照裡對不上的像素夠少的，最高 0.41……
ROW_OFF = 0.15            # 對不上的像素佔幾成：代打「顏色也一樣」。真縫 0～0.13；對照裡走勢相關過 0.7 的，最低 0.38。任意兩列只有 1 組兩條都過（同一個版型的兩頁）
CROSS_MIN = 3             # 對話框要伸過縫 3 px 以上：找字的框位置本來就有幾 px 誤差，縫剛好在框的上下緣時不算橫過
EDGE_SLIP = 0.03          # 縫的上下兩列，框內底色的左右端各差不到框寬的 3%（至少 4 px）：代打「同一條框線接得上」
EDGE_SLIP_MIN = 4
EDGE_LOOK = 6             # 底色一路到對話框的框邊時，往外 6 px 內要看得到不同的顏色才算有邊
OUTER_NEAR = B.PAGE_EDGE_BUBBLE
SAME_TEXT = 0.5           # 接起來那條的字框和單張的字框相交 ≥ 較小那個的一半，當成同一段字
REGION_MIN = 0.6          # 找到的框內範圍要蓋住六成以上的字框才用；同 draw.L1_REGION_MIN


# ---------------------------------------------------------------- 接起來

def resize(img, w, h):
    """縮小用 LANCZOS、放大用 BICUBIC：固定的算法，同一張圖每次結果相同。"""
    if (img.shape[1], img.shape[0]) == (w, h):
        return img
    how = Image.LANCZOS if w < img.shape[1] else Image.BICUBIC
    return np.asarray(Image.fromarray(img).resize((w, h), how))


class Seam:
    def __init__(self, above, below):
        self.above, self.below = above, below
        W = above.shape[1]
        self.seam = min(above.shape[0], W)
        self.top = above.shape[0] - self.seam
        self.depth = min(below.shape[0], below.shape[1])           # 下張取幾列（它自己的像素）
        h = max(1, int(round(self.depth * W / below.shape[1])))
        self.canvas = np.ascontiguousarray(np.concatenate([above[self.top:], resize(below[:self.depth], W, h)]))

    def singles(self, find):
        """上張、下張各自當單張分塊（find(圖)＝找字的結果）→ [(這塊有沒有碰到縫, 成員框)]，座標是接起來那張；不在取的那一條裡的框不要。
        有沒有碰到縫看收緊前的框：字被切到時，收緊會丟掉碰邊的那半行（半個字），同一段的其他行看起來就像離縫很遠。"""
        H, W = self.canvas.shape[:2]
        out = []
        for img, k, dy in ((self.above, 1, -self.top), (self.below, W / self.below.shape[1], self.seam)):
            h, w = img.shape[:2]
            det = find(img)
            cut = set()
            for c in B.merge_candidates(det.get('page', []), det.get('tiles', [])):
                box = B.int_box(c['box'], w, h)
                if (h - box[3] if img is self.above else box[1]) <= B.PAGE_EDGE_NEAR:
                    cut.add(tuple(B.tighten(img, box)[0]))
            for b in B.build_blocks(img, det):
                parts = [[p[0] * k, p[1] * k + dy, p[2] * k, p[3] * k + dy] for p in b['parts']]
                out.append((any(tuple(p) in cut for p in b['parts']), [B.int_box(p, W, H) for p in parts if p[3] > 0 and p[1] < H]))
        return out

    def patches(self, out, mask, changed):
        """out＝畫好的接圖；mask＝不透明的範圍；changed＝改過的像素。沒改過的像素一律用原圖的：下張縮放過，照抄接圖會變糊。
        above、below 是透明處已合成白底的圖，範圍內整片不透明、不看原圖的透明度：透明的地方不蓋住，
        單張貼好的半句會和譯文疊在一起、擦掉的原字會變成白色字形；原圖那一份也一樣，不然撤補丁後半句還在
        （plans/yakuru-webtoon-join.md〈設計一〉第 4、9 節）。"""
        s = self.seam
        up = _patch(self.above[self.top:], out[:s], mask[:s], changed[:s])
        w, h = self.below.shape[1], self.depth
        part = [np.ascontiguousarray(v[s:]) for v in (out, mask, changed)]
        if part[0].shape[:2] != (h, w):
            part = [resize(part[0], w, h)] + [resize(m.astype(np.uint8) * 255, w, h) > t for m, t in zip(part[1:], (127, 0))]
        low = _patch(self.below[:h], *part)
        if up is not None:
            up[0][1] += self.top
            up[0][3] += self.top
        return {'above': up, 'below': low}


def _patch(src, out, mask, changed):
    on = mask | changed
    if not on.any():
        return None
    ys, xs = np.flatnonzero(on.any(axis=1)), np.flatnonzero(on.any(axis=0))
    x1, y1, x2, y2 = int(xs[0]), int(ys[0]), int(xs[-1]) + 1, int(ys[-1]) + 1
    cut = np.s_[y1:y2, x1:x2]
    old = np.dstack([src[cut], on[cut] * np.uint8(255)])
    old[~on[cut]] = 0
    new = old.copy()
    new[..., :3][changed[cut]] = out[cut][changed[cut]]
    return [x1, y1, x2, y2], new, old


# ---------------------------------------------------------------- 像素接不接得起來

def _least(a, b):
    """a 的每個像素和 b 左右 ROW_SHIFT px 內最接近的差（各通道最大的）。"""
    best = np.abs(a - b).max(axis=1)
    for s in range(1, min(ROW_SHIFT, len(a) - 1) + 1):
        best[s:] = np.minimum(best[s:], np.abs(a[s:] - b[:-s]).max(axis=1))
        best[:-s] = np.minimum(best[:-s], np.abs(a[:-s] - b[s:]).max(axis=1))
    return best


def row_stats(a, b):
    """→ (兩列各有沒有東西, 走勢的相關, 對不上的比例)。"""
    a, b = a.astype(np.float32), b.astype(np.float32)
    ink = [bool((np.abs(r - np.median(r, axis=0)).max(axis=1) >= INK).any()) for r in (a, b)]
    p, q = a - a.mean(axis=0), b - b.mean(axis=0)
    size = float(np.sqrt((p * p).sum() * (q * q).sum()))
    corr = float((p * q).sum() / size) if size > 0 else 0.0
    return ink, corr, float((np.maximum(_least(a, b), _least(b, a)) >= INK).mean())


def rows_match(a, b):
    ink, corr, off = row_stats(a, b)
    if not any(ink):
        return 'flat' if np.abs(np.median(a, axis=0) - np.median(b, axis=0)).max() < INK else 'no'
    return 'yes' if all(ink) and corr >= ROW_CORR and off <= ROW_OFF else 'no'


# ---------------------------------------------------------------- 哪些塊跨縫

def _spans(box, seam, least=1):
    return box[1] <= seam - least and box[3] >= seam + least


def _strokes(canvas, box):
    """字框裡每一筆的 (x, y, 寬, 高)。用收緊同一套找字的墨跡，框線與畫由那一套排除；底色不均時用分塊同一套二值化。"""
    x1, y1, x2, y2 = box
    sub = canvas[y1:y2, x1:x2]
    ink = B.text_ink(sub)
    return [(c[0] + x1, c[1] + y1, c[2], c[3]) for c in (B._otsu_ink(sub)[0] if ink['reason'] == 'uneven-bg' else ink['keep'])]


def strokes_cross(canvas, seam, block):
    """有沒有一筆字從縫的上面一直畫到下面。"""
    return any(y < seam < y + h for p in block['parts'] if _spans(p, seam) for _x, y, _w, h in _strokes(canvas, p))


def inside(canvas, block, probe, others):
    """塊所在的對話框裡面：和字底同色、連成一片的範圍，字與別的東西挖出的洞補滿。回 (視窗, 遮罩)；找不到（底色太碎）回 None。"""
    got = draw._Ranges(canvas, block, probe, others)
    region = got.region
    if region is None or not region.any():
        return None
    n, lab, _, _ = cv2.connectedComponentsWithStats((~region).astype(np.uint8), connectivity=4)
    hole = np.ones(n, bool)
    for line in (lab[0], lab[-1], lab[:, 0], lab[:, -1]):
        hole[line] = False
    region = region | hole[lab]
    own = draw._rect_mask(got.shape, got.win, block['parts'])
    return (got.win, region) if (region & own).sum() >= REGION_MIN * own.sum() else None


def outline_crosses(canvas, seam, block, others):
    """對話框的左右兩邊有沒有接過縫：縫的上下兩列都看得到框內的底色，左右端對得上，端點外是別的顏色。"""
    found = inside(canvas, block, erase.probe(canvas, block, others), others)
    if found is None:
        return False
    (x1, y1, x2, y2), region = found
    if not y1 < seam < y2:
        return False
    ends = []
    for y in (seam - 1, seam):
        at = np.flatnonzero(region[y - y1])
        if not len(at):
            return False
        lo, hi = x1 + int(at[0]), x1 + int(at[-1]) + 1
        ends.append((lo, hi))
        row = canvas[y].astype(np.int16)
        ground = np.median(row[x1 + at], axis=0)
        for beyond in (row[max(0, lo - EDGE_LOOK):lo], row[hi:hi + EDGE_LOOK]):
            if len(beyond) and np.abs(beyond - ground).max() < INK:
                return False
    slip = max(EDGE_SLIP_MIN, EDGE_SLIP * (x2 - x1))
    return all(abs(p - q) <= slip for p, q in zip(*ends))


def crossing(canvas, seam, blocks, free=True):
    """只因為上下兩塊字靠得近而併成一塊的不算：對話框要左右兩邊都接過縫，字要真的有筆畫橫過去。"""
    groups = {}
    for b in blocks:
        groups.setdefault(tuple(b['bubble']) if b['bubble'] else b['id'], []).append(b)
    out = []
    for g in groups.values():
        bubble = g[0]['bubble']
        if not bubble and not free:
            continue
        cross = any(strokes_cross(canvas, seam, b) for b in g)
        if not cross and bubble and _spans(bubble, seam, CROSS_MIN):
            x1, y1, x2, y2 = bubble
            cross = strips._crosses_cut(canvas, [x1, y1, x2, seam], [x1, seam, x2, y2], seam, True) or any(
                outline_crosses(canvas, seam, b, [p for o in blocks if o is not b for p in o['parts']]) for b in g)
        if cross:
            out += g
    return out


def _hits(a, b):
    return B.inter(a, b) >= SAME_TEXT * min(B.area(a), B.area(b)) > 0


def _with_parts(canvas, block, parts):
    """塊只留其中幾個成員框，方向與字級重算。"""
    direction, font = B._block_dir_font([dict(B.dir_font_info(canvas, p), box=p) for p in parts])
    return dict(block, box=B.union_box(parts), parts=parts, dir=direction, font=font)


def _cut_free(canvas, seam, part, inner):
    """跨縫的字框 part 裡面包著單張自成一塊的字 inner（各在縫的一邊）：上下切得開就回只剩跨縫那段的框；
    有筆畫橫過切線、或切掉的那段裡還有別的字，回 None。"""
    x1, y1, x2, y2 = part
    top = max([w[3] for w in inner if w[3] <= seam], default=y1)
    bottom = min([w[1] for w in inner if w[1] >= seam], default=y2)
    for cx, cy, cw, ch in _strokes(canvas, part):
        if cy < top < cy + ch or cy < bottom < cy + ch:
            return None
        if (cy + ch <= top or cy >= bottom) and not any(w[0] <= cx + cw / 2 <= w[2] and w[1] <= cy + ch / 2 <= w[3] for w in inner):
            return None
    out = B.tighten(canvas, [x1, top, x2, bottom])[0]
    return out if _spans(out, seam) else None


def keep_alone(canvas, seam, cross, singles):
    """框外的字靠距離、字級、找字模型的類別併塊；接起來之後半行變整行、類別也會變，單張裡各自一塊的標題和內文就併成一塊。
    所以單張說了算：完整落在一張裡、在那張自成一塊（整塊都沒碰到縫）的字，不併進跨縫的塊，拆出來另成一塊；拆不開的整塊不接。
    對話框裡的不看：同一個跨縫的框本來就一起翻。
    singles＝Seam.singles 的結果（plans/yakuru-webtoon-join.md〈設計一〉第 4 節）。"""
    whole, cut = [], []
    for at_seam, parts in singles:
        (cut if at_seam else whole).extend(parts)
    out, freed = [], []
    for b in cross:
        if b['bubble']:
            out.append(b)
            continue
        alone, rest = [], []
        for p in b['parts']:
            if _spans(p, seam):
                inner = [w for w in whole if B.inter(w, p) >= SAME_TEXT * B.area(w)]
                alone += inner
                rest.append(_cut_free(canvas, seam, p, inner) if inner else p)
            else:
                mine = any(_hits(p, w) for w in whole) and not any(_hits(p, c) for c in cut)
                (alone if mine else rest).append(p)
        if None in rest:
            freed.append(b)
            continue
        if alone:
            freed.append(_with_parts(canvas, b, alone))
            b = _with_parts(canvas, b, rest)
        out.append(b)
    return out, freed


def touches_outer(block, H):
    bubble = block['bubble']
    return bool(bubble) and (bubble[1] <= OUTER_NEAR or bubble[3] >= H - OUTER_NEAR)


# ---------------------------------------------------------------- 補丁不透明的範圍

def _far(shape, win, rects):
    """視窗裡每個像素離最近一個字框幾 px。"""
    ys, xs = np.ogrid[win[1]:win[1] + shape[0], win[0]:win[0] + shape[1]]
    out = np.full(shape, np.inf, np.float32)
    for x1, y1, x2, y2 in rects:
        dx = np.maximum(np.maximum(x1 - xs, xs - (x2 - 1)), 0)
        dy = np.maximum(np.maximum(y1 - ys, ys - (y2 - 1)), 0)
        out = np.minimum(out, np.hypot(dx, dy))
    return out


def _hull(area):
    """對話框的框是往外鼓的：蓋住一段框線、伸進框裡的東西挖出的缺口也算框裡（plans/yakuru-webtoon-join.md〈設計一〉第 4 節）。"""
    out = np.zeros(area.shape, np.uint8)
    cv2.fillConvexPoly(out, cv2.convexHull(np.argwhere(area)[:, ::-1].astype(np.int32)), 1)
    return out > 0


def cover(canvas, drawn, others, probes, changed):
    """改過的像素，加上畫了的塊的對話框裡面（連框邊的缺口，見 _hull；沒有對話框、或框裡面找不出來的：字框外擴 draw.FREE_PAD 個字，單張譯圖貼字最遠到那裡），
    扣掉 others（這次沒畫的塊）的字框，和離它們的字比較近的地方：那裡可能有單張已經貼好的譯文。"""
    H, W = canvas.shape[:2]
    mask = np.zeros((H, W), bool)
    taken = [p for o in others for p in o['parts']]
    for b in drawn:
        near = [p for o in drawn + others if o is not b for p in o['parts']]
        found = inside(canvas, b, probes[b['id']], near) if b['bubble'] else None
        pad = int(round(draw.FREE_PAD * b['font']))
        reach = draw._clip(draw._expand(b['box'], pad), W, H)
        if found is None:
            found = reach, np.ones((reach[3] - reach[1], reach[2] - reach[0]), bool)
            win, area = found
        else:
            win, area = found[0], _hull(found[1])
        if taken:
            area = area & (_far(area.shape, win, b['parts']) <= _far(area.shape, win, taken))
        mask[win[1]:win[3], win[0]:win[2]] |= area
    for x1, y1, x2, y2 in taken:
        mask[y1:y2, x1:x2] = False
    return mask | changed
