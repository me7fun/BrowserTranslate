# -*- coding: utf-8 -*-
"""manga_local_erase_cases.py：render/mangalocal/erase.py 的純影像案例（不用 torch、不用模型），給
test/manga-local-erase.test.js 跑：python -I -B manga_local_erase_cases.py <render 資料夾>
stdout 只印一行 JSON：{ok, torchImported, cases: {名稱: {數字…}}}；斷言在 Node 那邊做。
圖都是在這裡自己畫的合成圖（白底泡、黑底、彩色底、網點底、相鄰兩塊…），字用 cv2.putText 的粗筆畫代替。
"""
import json
import os
import sys

import numpy as np
import cv2

sys.path.insert(0, os.path.abspath(sys.argv[1]))
from mangalocal import erase as E  # noqa: E402


def text(img, s, org, color, scale=1.2, th=3):
    cv2.putText(img, s, org, cv2.FONT_HERSHEY_SIMPLEX, scale, color, th, cv2.LINE_AA)


def ink_box(diff, pad=3):
    """diff（bool）的外接框外擴 pad（收緊框的寫法：四邊留 3px）。"""
    ys, xs = np.nonzero(diff)
    return [int(xs.min()) - pad, int(ys.min()) - pad, int(xs.max()) + 1 + pad, int(ys.max()) + 1 + pad]


def with_text(base, s, org, color, **kw):
    img = base.copy()
    text(img, s, org, color, **kw)
    diff = np.any(img != base, axis=2)
    return img, diff


def block(bid, box, kind='bubble', font=30):
    return {'id': bid, 'box': box, 'parts': [box], 'kind': kind, 'font': font}


def mask_full(shape, p):
    M = np.zeros(shape[:2], bool)
    x0, y0, x1, y1 = p['win']
    M[y0:y1, x0:x1] = p['mask']
    return M


def summary(p, shape, diff):
    M = mask_full(shape, p)
    return {'solid': p['solid'], 'bg': p['bg'], 'ink': p['ink'], 'light': p['light'],
            'maskPx': int(M.sum()), 'textPx': int(diff.sum()), 'textCovered': round(float((M & diff).sum()) / max(1, int(diff.sum())), 4)}


def tone_page(H, W, period=6, r=1.6, val=0):
    """白底黑點的網點（規則排列）。"""
    img = np.full((H, W, 3), 255, np.uint8)
    for y in range(period // 2, H, period):
        for x in range(period // 2 + (y // period % 2) * (period // 2), W, period):
            cv2.circle(img, (x, y), int(round(r)), (val, val, val), -1, cv2.LINE_AA)
    return img


def case_white_bubble():
    """白底對話框：框線離字很近。solid、底白、字黑；遮罩蓋住字、不碰框線（外擴 1px）。"""
    H, W = 240, 360
    base = np.full((H, W, 3), 255, np.uint8)
    cv2.ellipse(base, (180, 120), (150, 70), 0, 0, 360, (0, 0, 0), 3, cv2.LINE_AA)
    outline = np.any(base != 255, axis=2)
    img, diff = with_text(base, 'ABCDE', (80, 138), (0, 0, 0))
    box = ink_box(diff)
    p = E.probe(img, block(1, box, 'bubble', 34), [])
    r = summary(p, img.shape, diff)
    M = mask_full(img.shape, p)
    r['outlineTouched'] = int((M & E._dil(outline, 1)).sum())
    # 填完：字不見了、框線還在
    out, st = E.erase(img, [p], None)
    r['stats'] = st
    r['leftDark'] = int(((out.min(axis=2) < 128) & diff).sum())
    r['outlineKept'] = bool(np.array_equal(out[outline], img[outline]))
    r['outsideChanged'] = int((np.any(out != img, axis=2) & ~M).sum())
    return r


def case_ruby_outline():
    """標音貼框線（cw-kaito-p08「全部」的「ぶ」）：白底泡、正文旁邊兩個小圈當標音，一條淡灰線（離底 > 40、不到墨水門檻）
    從框線伸過來、離標音 2px（同一個「線」元件被算成畫面，舊規則擦除範圍扣掉畫面外擴 2px → 標音留著）。
    新規則：標音擦掉、框線與淡線不動、遮罩外不變。對照：關掉規則（RUBY_SIDE=0）標音留著；標音是淡灰（不是同一種墨）也留著。"""
    H, W = 260, 400
    base = np.full((H, W, 3), 255, np.uint8)
    cv2.ellipse(base, (200, 130), (170, 95), 0, 0, 360, (0, 0, 0), 3, cv2.LINE_AA)
    outline = np.any(base != 255, axis=2)
    main, dmain = with_text(base, 'MN', (215, 150), (0, 0, 0), scale=1.4, th=4)

    def page(ruby_val):
        img = main.copy()
        # 標音：正文（x 218～273、y 121～149）右上方兩個小圈（x 278～298、y 110～118）
        cv2.circle(img, (282, 114), 3, (ruby_val,) * 3, 2, cv2.LINE_8)
        cv2.circle(img, (294, 114), 3, (ruby_val,) * 3, 2, cv2.LINE_8)
        ruby = np.any(img != main, axis=2)
        img2 = img.copy()
        # 淡線：從框線（x≈365）往左伸到標音上方、隔一列不相連（y＝108，標音最上緣 y＝110）
        cv2.line(img2, (276, 108), (372, 108), (170, 170, 170), 1, cv2.LINE_8)
        bridge = np.any(img2 != img, axis=2)
        return img2, ruby, bridge

    def run(img, ruby, bridge, side=None):
        keep = E.RUBY_SIDE
        if side is not None:
            E.RUBY_SIDE = side
        try:
            box = ink_box(dmain | ruby)
            p = E.probe(img, block(1, box, 'bubble', 34), [])
            out, st = E.erase(img, [p], None)
        finally:
            E.RUBY_SIDE = keep
        M = mask_full(img.shape, p)
        return {'solid': p['solid'], 'box': box,
                'rubyLeft': int(((out.min(axis=2) < 128) & ruby).sum()),
                'rubyChanged': int((np.any(out != img, axis=2) & ruby).sum()),
                'mainLeft': int(((out.min(axis=2) < 128) & dmain).sum()),
                'outlineKept': bool(np.array_equal(out[outline], img[outline])),
                'bridgeKept': bool(np.array_equal(out[bridge], img[bridge])),
                'outsideChanged': int((np.any(out != img, axis=2) & ~M).sum())}

    img, ruby, bridge = page(0)
    gimg, gruby, gbridge = page(150)
    return {'on': run(img, ruby, bridge), 'off': run(img, ruby, bridge, 0.0), 'gray': run(gimg, gruby, gbridge),
            'rubyPx': int(ruby.sum())}


def case_black_bg():
    """黑底白字：solid、底黑、light、字白。"""
    H, W = 200, 360
    base = np.zeros((H, W, 3), np.uint8)
    img, diff = with_text(base, 'HELLO', (60, 115), (255, 255, 255))
    box = ink_box(diff)
    p = E.probe(img, block(1, box, 'free', 34), [])
    return summary(p, img.shape, diff)


def case_color(noise):
    """彩色（粉紅）底：noise＝紋理的標準差。平的 → solid（底色＝粉紅）；有紋理（標準差 ≥ 8）→ 不是 solid（收緊到 8）。"""
    H, W = 220, 360
    rng = np.random.RandomState(7)
    base = np.empty((H, W, 3), np.float32)
    base[:] = (232, 160, 175)
    if noise:
        base += rng.normal(0, noise, (H, W, 1)).astype(np.float32)
    base = base.clip(0, 255).astype(np.uint8)
    img, diff = with_text(base, 'NOTE', (90, 125), (20, 20, 20))
    box = ink_box(diff)
    p = E.probe(img, block(1, box, 'bubble', 34), [])
    return summary(p, img.shape, diff)


def case_halo_tone():
    """字周圍一圈淡光、往外才漸漸變成細網點（cw-kingyo-p26 那種）、字帶白邊，框收緊到黑色筆畫（四邊 3px）：
    緊貼框外那一圈網點很淡、標準差 < 8；kind free 另量的第二圈量到網點 → 不是 solid（不能填一塊平的灰）。"""
    H, W = 240, 380
    img = np.full((H, W, 3), 255, np.uint8)
    text(img, 'HALO', (90, 135), (0, 0, 0), scale=1.4, th=4)
    box = ink_box(img.max(axis=2) < 128)
    dots = (tone_page(H, W, period=4, r=1, val=0)[..., 0] < 128).astype(np.float32)
    bm = np.zeros((H, W), np.uint8)
    bm[box[1]:box[3], box[0]:box[2]] = 1
    d = cv2.distanceTransform(1 - bm, cv2.DIST_L2, 3)
    g = 228 - np.clip(d / 40.0, 0, 1) * 30 * dots          # 離框 40px 內網點由淡漸濃
    img = np.repeat(g[..., None], 3, axis=2).clip(0, 255).astype(np.uint8)
    text(img, 'HALO', (90, 135), (255, 255, 255), scale=1.4, th=10)
    text(img, 'HALO', (90, 135), (0, 0, 0), scale=1.4, th=4)
    stroke = img.max(axis=2) < 128
    gray = cv2.cvtColor(img, cv2.COLOR_RGB2GRAY)
    pl = E.plan_fill(img, gray, box, True, (), (box,))
    p = E.probe(img, block(1, box, 'free', 34), [])
    return {'nearSpread': round(pl['spread'], 2) if pl['spread'] is not None else None,
            'nearColor': pl['color'].tolist() if pl['color'] is not None else None,
            'status': pl['status'], 'solid': p['solid'],
            'covered': round(float((mask_full(img.shape, p) & stroke).sum()) / max(1, int(stroke.sum())), 4)}


def textured(H, W, rgb, noise, seed=3):
    """單一顏色加雜訊的底（不是單色，走 ink2）。"""
    rng = np.random.RandomState(seed)
    base = np.empty((H, W, 3), np.float32)
    base[:] = rgb
    base += rng.normal(0, noise, (H, W, 1)).astype(np.float32)
    return base.clip(0, 255).astype(np.uint8)


def case_ink_halo():
    """彩色有紋理的中間調底上、深色字帶白色光暈（白邊）：不是 solid；字色要是深色（light False），不是白邊的淺色。"""
    H, W = 240, 420
    img = textured(H, W, (110, 150, 140), 14)
    glow = np.zeros((H, W), np.uint8)
    cv2.putText(glow, 'GLOW', (80, 150), cv2.FONT_HERSHEY_SIMPLEX, 1.8, 255, 14, cv2.LINE_AA)
    blur = cv2.GaussianBlur(glow.astype(np.float32) / 255.0, (0, 0), 3.0)[..., None]
    img = (img * (1 - np.clip(blur * 1.3, 0, 1)) + 250 * np.clip(blur * 1.3, 0, 1)).astype(np.uint8)
    base = img.copy()
    text(img, 'GLOW', (80, 150), (25, 25, 30), scale=1.8, th=4)
    diff = np.any(img != base, axis=2)
    p = E.probe(img, block(1, ink_box(diff, pad=10), 'bubble', 40), [])
    return {'solid': p['solid'], 'light': p['light'], 'ink': p['ink']}


def case_ink_outline():
    """暗色有紋理的底上、白字黑邊（粗黑描邊包住白字）：不是 solid；字色要是白（light True）。"""
    H, W = 240, 420
    img = textured(H, W, (70, 80, 100), 14)
    text(img, 'EDGE', (80, 150), (5, 5, 5), scale=1.8, th=14)
    base = img.copy()
    text(img, 'EDGE', (80, 150), (250, 250, 250), scale=1.8, th=5)
    diff = np.any(img != base, axis=2)
    p = E.probe(img, block(1, ink_box(diff, pad=10), 'bubble', 40), [])
    return {'solid': p['solid'], 'light': p['light'], 'ink': p['ink']}


def case_stroke_pixels():
    """字色用的筆畫像素（stroke_pixels）。core＝ink2 給的字像素（白邊連著補起來的整團），g＝灰階、bgG＝底。
    halo：深字（30）外圈整圈白邊（240）、底 128 → 回深色那群。outline：白字（250）外圈黑邊（10）、底 60 → 回白字。
    counters：沒有白邊的粗黑字（20），字裡的小洞是底色（230＝底）→ None（照試驗判法）。
    sideHalo：白邊只在一側、沒有整圈包住（字 22、白邊 240、底 178）→ 回深色那群（和底差得多的那群）。"""
    H, W = 120, 200
    strokes = np.zeros((H, W), np.uint8)
    cv2.putText(strokes, 'AB', (30, 85), cv2.FONT_HERSHEY_SIMPLEX, 2.0, 1, 5, cv2.LINE_AA)
    s = strokes > 0
    out = {}

    def med(sel, g):
        return None if sel is None else float(np.median(g[sel]))

    core = E._dil(s, 6)
    g = np.full((H, W), 128, np.int16); g[core] = 240; g[s] = 30
    out['halo'] = med(E.stroke_pixels(core, g, 128.0), g)
    fill = s
    core = E._dil(fill, 4)
    g = np.full((H, W), 60, np.int16); g[core] = 10; g[fill] = 250
    out['outline'] = med(E.stroke_pixels(core, g, 60.0), g)
    thick = E._dil(s, 3)
    core = E._fill_holes(thick, 40.0)
    g = np.full((H, W), 230, np.int16); g[thick] = 20
    out['counters'] = med(E.stroke_pixels(core, g, 230.0), g)
    core = E._dil(s, 6)
    halo = core & ~s
    halo[:, 100:] = False                          # 右半沒有白邊：筆畫在右半直接貼 core 外緣
    core = s | halo
    g = np.full((H, W), 178, np.int16); g[halo] = 240; g[s] = 22
    out['sideHalo'] = med(E.stroke_pixels(core, g, 178.0), g)
    return out


def case_tone():
    """網點底上的框外字（kind free）：不是 solid；ink2 遮罩蓋住字 ≥ 95%、遮罩面積不到字的 5 倍。"""
    H, W = 260, 420
    base = tone_page(H, W)
    img, diff = with_text(base, 'TONE', (110, 150), (0, 0, 0), scale=1.6, th=5)
    # 字筆畫加白邊（漫畫框外字常見）：先畫粗白字再畫黑字
    img2 = base.copy()
    text(img2, 'TONE', (110, 150), (255, 255, 255), scale=1.6, th=11)
    text(img2, 'TONE', (110, 150), (0, 0, 0), scale=1.6, th=5)
    diff2 = np.any(img2 != base, axis=2)
    box = ink_box(diff2)
    p = E.probe(img2, block(1, box, 'free', 46), [])
    r = summary(p, img2.shape, diff2)
    M = mask_full(img2.shape, p)
    core = np.any(img2 != base, axis=2) & (img2.max(axis=2) < 60) & ~(base.max(axis=2) < 200)
    r['coreCovered'] = round(float((M & core).sum()) / max(1, int(core.sum())), 4)
    r['areaRatio'] = round(float(M.sum()) / max(1, int(diff2.sum())), 3)
    return r


def case_others():
    """相鄰兩塊（網點底，ink2）：probe 第 1 塊時把第 2 塊的框當 others → 遮罩一個像素都不進第 2 塊的框；
    白底（填色）同樣不進。"""
    out = {}
    for name, base in (('tone', tone_page(260, 480)), ('white', np.full((260, 480, 3), 255, np.uint8))):
        img, d1 = with_text(base, 'AAA', (60, 140), (0, 0, 0), scale=1.4, th=4)
        x_end = int(np.nonzero(d1.any(axis=0))[0].max())
        img2, d2 = with_text(img, 'BBB', (x_end + 10, 140), (0, 0, 0), scale=1.4, th=4)   # 兩塊字只隔約 10px
        d2 &= ~d1
        b1, b2 = ink_box(d1), ink_box(d2)
        p1 = E.probe(img2, block(1, b1, 'free', 40), [b2])
        M = mask_full(img2.shape, p1)
        other = np.zeros(M.shape, bool)
        other[b2[1]:b2[3], b2[0]:b2[2]] = True
        p0 = E.probe(img2, block(1, b1, 'free', 40), [])
        M0 = mask_full(img2.shape, p0)
        out[name] = {'solid': p1['solid'], 'gap': b2[0] - b1[2], 'inOther': int((M & other).sum()),
                     'inOtherWithout': int((M0 & other).sum()),
                     'covered': round(float((M & d1).sum()) / max(1, int(d1.sum())), 4)}
    return out


def case_keep():
    """兩塊字框重疊約 25%（網點底，ink2；白底，填色），第 2 塊這次不畫：probe 第 1 塊時把第 2 塊的框當 keep（硬禁區）
    → 擦完第 2 塊框內 0 像素被改。對照：只當 others（重疊區算自己的）時會改到。"""
    out = {}
    for name, base, kind in (('tone', tone_page(260, 320), 'free'), ('white', np.full((260, 320, 3), 255, np.uint8), 'bubble')):
        img, da = with_text(base, 'AAAA', (60, 140), (0, 0, 0), scale=1.4, th=4)
        text(img, 'BBBB', (60, 175), (0, 0, 0), scale=1.4, th=4)
        b1, b2 = [55, 105, 250, 152], [55, 140, 250, 187]
        in2 = np.zeros(da.shape, bool)
        in2[b2[1]:b2[3], b2[0]:b2[2]] = True
        r = {}
        for k, kw in (('keep', {'keep': [b2]}), ('noKeep', {})):
            p = E.probe(img, block(1, b1, kind, 36), [b2], **kw)
            o, _ = E.erase(img, [p], None)
            ch = np.any(o != img, axis=2)
            r[k] = {'solid': p['solid'], 'inOther': int(ch[b2[1]:b2[3], b2[0]:b2[2]].sum()),
                    'covered': round(float(ch[da & ~in2].mean()), 4)}
        out[name] = r
    return out


def case_fallback():
    """inpainter=None：網點底的塊走 TELEA（stats.fallback）、遮罩外一個像素都不變、字被改掉；solid 的塊照填色。
    另用假的 inpainter（run 回傳遮罩內塗成 128 的圖）看 inpainted 計數與遮罩外不變。"""
    H, W = 300, 520
    base = tone_page(H, W)
    base[:, 300:] = 255                                  # 右半白底
    img, d1 = with_text(base, 'TONE', (40, 160), (0, 0, 0), scale=1.4, th=5)
    img, d2 = with_text(img, 'FILL', (340, 160), (0, 0, 0), scale=1.4, th=4)
    b1, b2 = ink_box(d1), ink_box(d2)
    ps = [E.probe(img, block(1, b1, 'free', 40), [b2]), E.probe(img, block(2, b2, 'free', 40), [b1])]
    U = E.page_mask(img.shape, ps)
    out, st = E.erase(img, ps, None)
    changed = np.any(out != img, axis=2)

    class Fake:
        calls = 0

        def run(self, rgb, mask):
            Fake.calls += 1
            o = rgb.copy()
            o[mask] = 128
            return o
    out2, st2 = E.erase(img, ps, Fake())
    changed2 = np.any(out2 != img, axis=2)
    return {'solid': [p['solid'] for p in ps], 'stats': st, 'outsideChanged': int((changed & ~U).sum()),
            'textChanged': round(float((changed & d1).sum()) / max(1, int(d1.sum())), 4),
            'fake': {'stats': st2, 'calls': Fake.calls, 'outsideChanged': int((changed2 & ~U).sum())}}


def case_feather_paste():
    """羽化與貼回：10×10 的方塊遮罩 → 最外一圈 alpha 0.5、往內 1、遮罩外 0；假的模型輸出（全白）只貼進遮罩，
    最外一圈＝round(0.5×255＋0.5×原值)。"""
    m = np.zeros((30, 30), bool)
    m[10:20, 10:20] = True
    a = E.feather_alpha(m)
    page = np.full((30, 30, 3), 40, np.uint8)
    orig = page.copy()
    res = np.full((30, 30, 3), 255, np.uint8)
    n = E.paste(page, [0, 0, 30, 30], res, m)
    edge = page[10, 15].tolist()
    inner = page[15, 15].tolist()
    return {'alphaEdge': float(a[10, 15]), 'alphaInner': float(a[15, 15]), 'alphaOut': float(a[9, 15]),
            'alphaMaxOutside': float(a[~m].max()), 'pasted': n, 'edge': edge, 'inner': inner,
            'outsideChanged': int((np.any(page != orig, axis=2) & ~m).sum())}


def case_crops():
    """inpaint_crops 的流程（假的模型）：
    - 兩群相距很遠 → 兩個 crop；infer 看到的邊長都是 8 的倍數；左上 crop 尺寸的部分和原 crop 逐像素相同（補邊不拉伸）；
      補出來的部分是 reflect；洞＝crop 裡整頁遮罩的全部像素；
    - 只貼回這一群、遮罩外不變；
    - 長邊 > 1280 的 crop 才縮；
    - 灰階頁：假模型回彩色 → 貼回的是灰階。"""
    H, W = 700, 900
    rng = np.random.RandomState(3)
    img = rng.randint(0, 256, (H, W, 1)).astype(np.uint8).repeat(3, axis=2)   # 灰階雜訊頁
    mask = np.zeros((H, W), bool)
    mask[100:131, 100:157] = True          # 31×57（補邊後不是 8 的倍數）
    mask[500:540, 700:745] = True
    seen = []

    def infer(x, m):
        seen.append({'shape': list(x.shape), 'holes': int(m.sum()), 'x': x.copy()})
        y = np.zeros_like(x)
        y[..., 0] = 250                    # 彩色：灰階頁要被轉回灰階
        y[..., 1] = 10
        y[..., 2] = 10
        return y
    log = []
    out = E.inpaint_crops(img, mask, infer, True, log)
    r = {'crops': len(log), 'mult8': all(s['shape'][0] % 8 == 0 and s['shape'][1] % 8 == 0 for s in seen)}
    same, refl, holes_ok = [], [], []
    for c, s in zip(log, seen):
        x0, y0, x1, y1 = c['crop']
        ci = img[y0:y1, x0:x1]
        h, w = ci.shape[:2]
        same.append(bool(np.array_equal(s['x'][:h, :w], ci)))
        ph, pw = s['shape'][0] - h, s['shape'][1] - w
        ok = True
        if pw:
            ok &= bool(np.array_equal(s['x'][:h, w:w + pw], ci[:, w - 2:w - 2 - pw:-1] if w - 2 - pw >= 0 else ci[:, w - 2::-1][:, :pw]))
        if ph:
            ok &= bool(np.array_equal(s['x'][h:h + ph, :w], ci[h - 2:h - 2 - ph:-1] if h - 2 - ph >= 0 else ci[h - 2::-1][:ph]))
        refl.append(ok)
        holes_ok.append(s['holes'] == int(mask[y0:y1, x0:x1].sum()))
    r.update(sameAsCrop=same, reflectPad=refl, holesAllMask=holes_ok, pads=[c['pad'] for c in log],
             scales=[c['scale'] for c in log], grayFlags=[c['gray'] for c in log])
    ch = np.any(out != img, axis=2)
    r['outsideChanged'] = int((ch & ~mask).sum())
    r['maskGray'] = bool((out[mask][:, 0] == out[mask][:, 1]).all() and (out[mask][:, 1] == out[mask][:, 2]).all())
    # 長邊 > 1280：一群很大的遮罩 → crop 縮到長邊 1280 再補邊
    big = np.zeros((1500, 1700, 3), np.uint8) + 128
    bm = np.zeros((1500, 1700), bool)
    bm[300:1200, 400:1300] = True
    seen.clear()
    log2 = []
    E.inpaint_crops(big, bm, lambda x, m: x.copy(), True, log2)
    r['bigScale'] = log2[0]['scale']
    shapes = []
    E.inpaint_crops(big, bm, lambda x, m: (shapes.append(list(x.shape)) or x.copy()), True, [])
    r['bigInferShape'] = shapes[0]
    # 兩個洞相距 60px（外擴 32px 後連上）→ 一群一個 crop；相距 80px → 兩群，
    #   第一群的 crop 包到第二群的一部分：模型看到的洞兩群都挖（別群的字也不給模型看），貼回時只貼自己這群
    img3 = np.full((400, 500, 3), 200, np.uint8)
    for name, x2 in (('near', 200), ('far', 220)):
        m3 = np.zeros((400, 500), bool)
        m3[100:120, 100:140] = True
        m3[100:120, x2:x2 + 40] = True
        holes3, log3, n_changed = [], [], []

        def inf3(x, m, holes3=holes3):
            holes3.append(int(m.sum()))
            return np.zeros_like(x)
        page = img3.copy()
        for c in E.plan_crops(m3):           # 逐群貼回，看每次改到的像素數＝這一群的遮罩
            x0, y0, x1, y1 = c['crop']
            res = inf3(*E.prepare(page[y0:y1, x0:x1], m3[y0:y1, x0:x1])[:2])
            before = page.copy()
            E.paste(page, c['crop'], res[:y1 - y0, :x1 - x0], c['group'])
            n_changed.append(int(np.any(page != before, axis=2).sum()))
            log3.append(int(c['group'].sum()))
        r['groups_' + name] = {'crops': len(log3), 'holes': holes3, 'groupPx': log3, 'changed': n_changed,
                               'maskPx': int(m3.sum())}
    return r


def case_pad_reflect():
    x = np.arange(3 * 5, dtype=np.uint8).reshape(3, 5)
    a = E.pad_reflect(x, 2, 2)
    b = E.pad_reflect(np.arange(2, dtype=np.uint8).reshape(1, 2), 7, 6)
    return {'shapeA': list(a.shape), 'rowA': a[0].tolist(), 'colA': a[:, 0].tolist(), 'shapeB': list(b.shape)}


def case_no_torch():
    inp = E.Inpainter('nope.pt', 'nope.ckpt', 'cuda')
    return {'torchImported': 'torch' in sys.modules, 'device': inp.device, 'loaded': inp.load_ms}


def main():
    cases = {}
    for name, fn in (('noTorch', case_no_torch), ('whiteBubble', case_white_bubble), ('rubyOutline', case_ruby_outline),
                     ('blackBg', case_black_bg),
                     ('colorFlat', lambda: case_color(0)), ('colorTexture', lambda: case_color(12)),
                     ('tone', case_tone), ('haloTone', case_halo_tone), ('inkHalo', case_ink_halo), ('inkOutline', case_ink_outline), ('strokePixels', case_stroke_pixels), ('others', case_others), ('keep', case_keep), ('fallback', case_fallback),
                     ('featherPaste', case_feather_paste), ('crops', case_crops), ('padReflect', case_pad_reflect)):
        try:
            cases[name] = fn()
        except Exception as e:        # 案例本身壞掉：把錯誤類別回給 Node（只是測試，訊息不含圖或使用者資料）
            cases[name] = {'error': '%s: %s' % (type(e).__name__, e)}
    print(json.dumps({'ok': True, 'torchImported': 'torch' in sys.modules, 'cases': cases}, ensure_ascii=False,
                     default=lambda o: o.tolist() if hasattr(o, 'tolist') else str(o)))


if __name__ == '__main__':
    main()
