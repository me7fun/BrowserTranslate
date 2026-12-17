# -*- coding: utf-8 -*-
"""crops.py：把一頁的遮罩切成 crop、送模型前後的縮放補邊、只貼回遮罩內的像素（純函式，test_masks.py 測）。

規則（所有模型共用同一批 crop、同一份遮罩）：
  分群：遮罩外擴 GROUP_GAP（32px）後的 8 連通元件＝一群（同一塊的各個字、相鄰的塊會併成一群）。
  crop：群的外接框（原遮罩的，不含外擴）每邊再留 max(96, 外接框長邊 × 1.0) px 脈絡，夾在頁內。
  送模型：長邊 > 1280 才等比縮小（影像 INTER_AREA；遮罩 INTER_AREA 後 > 0 就算洞，寧可大不可小），
          再往右、往下 reflect 補到 8 的倍數；補完的輸出裁回、放大回原尺寸（INTER_CUBIC）。
  模型看到的洞：crop 裡「整頁遮罩聯集」的全部像素（別群的字也挖掉，避免模型照抄旁邊的字）。
  灰階後處理（第二輪加，所有做法都套）：crop 的遮罩外像素是灰階（各通道最大差第 90 百分位 ≤ 4、第 99 百分位 ≤ 24）
        時，模型補出來的 crop 先轉灰階再貼回；彩色 crop 不動。
  貼回：只貼「這一群」的遮罩像素；邊緣往內羽化 FEATHER（2px）：alpha＝min(1, 到遮罩外最近距離 / 2)，
        遮罩最外一圈 alpha 0.5、往內 1；遮罩外 alpha 0，一個像素都不改（paste 後有斷言）。
"""
import numpy as np

GROUP_GAP = 32
CTX_MIN = 96
CTX_MULT = 1.0
MAX_SIDE = 1280
MULT = 8
FEATHER = 2


def plan_groups(mask, gap=GROUP_GAP):
    """遮罩 → [(群遮罩 bool, 外接框 [x0,y0,x1,y1])]，依外接框左上排序。"""
    import cv2
    if not mask.any():
        return []
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * gap + 1, 2 * gap + 1))
    big = cv2.dilate(mask.astype(np.uint8), k) > 0
    n, lab = cv2.connectedComponents(big.astype(np.uint8), connectivity=8)
    out = []
    for i in range(1, n):
        g = mask & (lab == i)
        if not g.any():
            continue
        ys, xs = np.nonzero(g)
        out.append((g, [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1]))
    out.sort(key=lambda t: (t[1][1], t[1][0]))
    return out


def crop_box(bbox, shape, ctx_min=CTX_MIN, ctx_mult=CTX_MULT):
    H, W = shape[:2]
    x0, y0, x1, y1 = bbox
    m = int(max(ctx_min, round(max(x1 - x0, y1 - y0) * ctx_mult)))
    return [max(0, x0 - m), max(0, y0 - m), min(W, x1 + m), min(H, y1 + m)]


def plan_crops(mask, shape=None):
    """遮罩 → [{'crop':[x0,y0,x1,y1], 'bbox':..., 'group': bool 頁尺寸}]。"""
    shape = shape or mask.shape
    return [{'crop': crop_box(bb, shape), 'bbox': bb, 'group': g} for g, bb in plan_groups(mask)]


def prepare(img, hole, max_side=MAX_SIDE, mult=MULT):
    """img：crop 的 RGB uint8；hole：crop 的 bool。→ (x uint8 H'×W'×3, m bool H'×W', meta)。
    max_side=None 表示不縮。"""
    import cv2
    h, w = img.shape[:2]
    s = 1.0
    if max_side and max(h, w) > max_side:
        s = max_side / float(max(h, w))
    if s < 1.0:
        nw, nh = max(1, int(round(w * s))), max(1, int(round(h * s)))
        x = cv2.resize(img, (nw, nh), interpolation=cv2.INTER_AREA)
        m = cv2.resize(hole.astype(np.uint8) * 255, (nw, nh), interpolation=cv2.INTER_AREA) > 0
    else:
        nw, nh = w, h
        x, m = img, hole
    ph = (-nh) % mult
    pw = (-nw) % mult
    if ph or pw:
        x = pad_reflect(x, ph, pw)
        m = np.pad(m, ((0, ph), (0, pw)), mode='constant', constant_values=False)
    return np.ascontiguousarray(x), m, {'orig': (h, w), 'scaled': (nh, nw), 'scale': s, 'pad': (ph, pw)}


def pad_reflect(x, ph, pw):
    """往下、往右 reflect 補邊；邊長比補的量還小時改用 symmetric 重複（np.pad reflect 要求 pad < 邊長）。"""
    h, w = x.shape[:2]
    pads = ((0, ph), (0, pw)) + (((0, 0),) if x.ndim == 3 else ())
    if ph < h and pw < w:
        return np.pad(x, pads, mode='reflect')
    return np.pad(x, pads, mode='symmetric')


def restore(y, meta):
    """模型輸出（uint8，和 prepare 的 x 同尺寸）→ 裁掉補邊、放大回 crop 原尺寸。"""
    import cv2
    nh, nw = meta['scaled']
    y = y[:nh, :nw]
    h, w = meta['orig']
    if (nh, nw) != (h, w):
        y = cv2.resize(y, (w, h), interpolation=cv2.INTER_CUBIC)
    return np.ascontiguousarray(y)


def square_prepare(img, hole, size=512):
    """固定方形輸入（LaMa-ONNX512 用）：reflect 補成正方形 → 縮放到 size。"""
    import cv2
    h, w = img.shape[:2]
    S = max(h, w)
    x = pad_reflect(img, S - h, S - w)
    m = np.pad(hole, ((0, S - h), (0, S - w)), mode='constant', constant_values=False)
    interp = cv2.INTER_AREA if S > size else cv2.INTER_CUBIC
    xs = cv2.resize(x, (size, size), interpolation=interp)
    ms = cv2.resize(m.astype(np.uint8) * 255, (size, size), interpolation=cv2.INTER_AREA if S > size else cv2.INTER_LINEAR) > 0
    return np.ascontiguousarray(xs), ms, {'orig': (h, w), 'square': S, 'size': size}


def square_restore(y, meta):
    import cv2
    S = meta['square']
    h, w = meta['orig']
    if y.shape[0] != S:
        y = cv2.resize(y, (S, S), interpolation=cv2.INTER_CUBIC)
    return np.ascontiguousarray(y[:h, :w])


GRAY_P90 = 4     # 灰階 crop：遮罩外像素「各通道最大差」第 90 百分位 ≤ 4、
GRAY_P99 = 24    #             第 99 百分位 ≤ 24（容許 JPEG 色雜訊與極少數彩色小點）


def is_gray_crop(img, hole):
    """crop 的遮罩外像素是不是灰階（各通道最大差很小）。遮罩外太少（< 50px）時回 False（不動）。"""
    out = ~hole
    if int(out.sum()) < 50:
        return False
    sp = (img.max(axis=2).astype(np.int16) - img.min(axis=2).astype(np.int16))[out]
    return bool(np.percentile(sp, 90) <= GRAY_P90 and np.percentile(sp, 99) <= GRAY_P99)


def to_gray3(res):
    """補出來的 crop 轉灰階（ITU-R 601 亮度，同 cv2 RGB2GRAY），三通道相同。"""
    import cv2
    g = cv2.cvtColor(np.ascontiguousarray(res), cv2.COLOR_RGB2GRAY)
    return np.ascontiguousarray(np.repeat(g[..., None], 3, axis=2))


def gray_fix(img, hole, res):
    """共通後處理（所有做法都套）：crop 的遮罩外是灰階時，補出來的像素轉灰階（LaMa 在純灰階頁會補出帶一點顏色的像素）。
    彩色 crop 不動。回傳 (結果, 有沒有轉)。"""
    if is_gray_crop(img, hole):
        return to_gray3(res), True
    return res, False


def feather_alpha(m, feather=FEATHER):
    """遮罩內往內羽化：alpha＝min(1, 到遮罩外的距離 / feather)；遮罩外 0。"""
    import cv2
    if feather <= 0:
        return m.astype(np.float32)
    mm = np.pad(m.astype(np.uint8), 1, mode='constant')   # 頁邊也算遮罩外，邊緣一樣羽化
    d = cv2.distanceTransform(mm, cv2.DIST_L2, cv2.DIST_MASK_PRECISE)[1:-1, 1:-1]
    a = np.clip(d / float(feather), 0.0, 1.0).astype(np.float32)
    a[~m] = 0.0
    return a


def paste(out, crop, result, group_mask, feather=FEATHER):
    """out：整頁（就地改）；crop：[x0,y0,x1,y1]；result：crop 尺寸的 RGB uint8；group_mask：整頁 bool。
    只改 group_mask 內的像素。回傳改了幾個像素。"""
    x0, y0, x1, y1 = crop
    gm = group_mask[y0:y1, x0:x1]
    if not gm.any():
        return 0
    a = feather_alpha(gm, feather)[..., None]
    o = out[y0:y1, x0:x1]
    blend = np.round(result.astype(np.float32) * a + o.astype(np.float32) * (1.0 - a)).clip(0, 255).astype(np.uint8)
    o[gm] = blend[gm]
    return int(gm.sum())


def assert_outside_unchanged(orig, out, mask):
    """斷言：遮罩外一個像素都沒變。"""
    diff = np.any(orig != out, axis=2)
    bad = diff & ~mask
    if bad.any():
        ys, xs = np.nonzero(bad)
        raise AssertionError('遮罩外有 %d 個像素被改了（例：x=%d y=%d）' % (int(bad.sum()), xs[0], ys[0]))
