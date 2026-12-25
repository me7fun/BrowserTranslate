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
    return {'solid': p['solid'], 'bg': p['bg'], 'ink': p['ink'], 'light': p['light'], 'missed': bool(p.get('missed')),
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
    cv2.ellipse(base, (200, 130), (170, 86), 0, 0, 360, (0, 0, 0), 3, cv2.LINE_AA)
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


def case_dots_big():
    """網點底上的大字、分塊當成對話框（cw-kuchibeta-p01 #7）：網點的點數比字的筆畫多很多。不能把網點量成字、填成一塊白、字留著：
    要判成不是單色，遮罩蓋住字、不碰離字遠的網點。"""
    H, W = 620, 260
    base = tone_page(H, W, period=8, r=2)
    img = base.copy()
    for k, ch in enumerate('ABCDE'):
        text(img, ch, (90, 110 + 105 * k), (0, 0, 0), scale=3.0, th=9)
    diff = np.any(img != base, axis=2)
    p = E.probe(img, block(1, ink_box(diff), 'bubble', 72), [])
    r = summary(p, img.shape, diff)
    r['farTouched'] = int((mask_full(img.shape, p) & ~E._dil(diff, 36)).sum())
    return r


def case_joined_bits():
    """同上，但粗筆畫旁有乾筆刷出的細碎墨（比框線細、不連框線）：筆畫擦掉後碎墨也要不見，框線不動。"""
    H, W = 300, 300
    base = np.full((H, W, 3), 255, np.uint8)
    cv2.rectangle(base, (60, 50), (240, 250), (0, 0, 0), 2)
    img = base.copy()
    for a, b in (((60, 90), (134, 124)), ((100, 140), (190, 95)), ((100, 140), (195, 150)), ((195, 150), (105, 190)), ((105, 190), (200, 190))):
        cv2.line(img, a, b, (0, 0, 0), 8, cv2.LINE_AA)
    bits = np.zeros((H, W), bool)
    for k in range(6):
        x = 116 + 12 * k
        cv2.line(img, (x, 191), (x, 199), (0, 0, 0), 1)       # 從粗筆畫底邊刷出去的細毛邊（和筆畫相連、比框線細）
        bits[197:200, x] = True
    text(img, 'c', (140, 232), (0, 0, 0), scale=0.7, th=2)
    p = E.probe(img, dict(block(1, [72, 88, 206, 236], 'bubble', 90), bubble=[60, 50, 241, 251]), [])
    M = mask_full(img.shape, p)
    frame = np.any(base != 255, axis=2)
    return {'inner': p.get('inner') is not None, 'missed': p.get('missed'), 'joined': p.get('joined'), 'bitsCovered': round(float((M & bits).sum()) / int(bits.sum()), 4),
            'frameTouched': int((M & frame).sum())}


def case_joined_nobubble():
    """同 case_joined 的粗筆畫，但沒偵測到對話框（bubble 是空的）、字框直接壓在框線上：不知道框線在哪，擦字會連框線一起擦破
    （cw-keroro-p19「ボテッ」）→ 不分開，標 missed、原文留著。"""
    H, W = 300, 300
    img = np.full((H, W, 3), 255, np.uint8)
    cv2.ellipse(img, (150, 150), (56, 78), 0, 0, 360, (0, 0, 0), 3, cv2.LINE_AA)
    for a, b in (((97, 120), (200, 112)), ((150, 80), (150, 220)), ((110, 160), (190, 160)), ((190, 160), (112, 205))):
        cv2.line(img, a, b, (0, 0, 0), 9, cv2.LINE_AA)
    text(img, 'c', (166, 206), (0, 0, 0), scale=0.7, th=2)
    p = E.probe(img, dict(block(1, [94, 72, 206, 228], 'bubble', 40), bubble=None), [])
    return {'missed': p.get('missed'), 'joined': p.get('joined')}


def case_joined(stroke):
    """手寫大字的一筆連到對話框框線（cw-shimmai-p23「えっ」），旁邊另有一個沒連到的小字。stroke＝筆畫粗細（框線 2px）。
    粗筆畫：填色範圍要蓋到字、框外的框線不動。和框線一樣粗：分不開 → missed（這塊不畫）。"""
    H, W = 300, 300
    base = np.full((H, W, 3), 255, np.uint8)
    cv2.rectangle(base, (60, 50), (240, 250), (0, 0, 0), 2)
    img = base.copy()
    cv2.line(img, (60, 90), (134, 124), (0, 0, 0), stroke, cv2.LINE_AA)
    for a, b in (((100, 140), (190, 95)), ((100, 140), (195, 150)), ((195, 150), (105, 190)), ((105, 190), (200, 190))):
        cv2.line(img, a, b, (0, 0, 0), stroke, cv2.LINE_AA)
    text(img, 'c', (140, 226), (0, 0, 0), scale=0.7, th=2)
    diff = np.any(img != base, axis=2)
    box = [72, 88, 206, 232]
    own = np.zeros(diff.shape, bool)
    own[box[1]:box[3], box[0]:box[2]] = True
    p = E.probe(img, dict(block(1, box, 'bubble', 90), bubble=[60, 50, 241, 251]), [])
    r = summary(p, img.shape, diff & own)
    frame = np.any(base != 255, axis=2)
    r.update(inner=p.get('inner') is not None, missed=p.get('missed'), frameTouched=int((mask_full(img.shape, p) & frame).sum()))
    return r


def case_plate():
    """框外字其實在白底黑框的小名牌裡、名牌外是黑色的畫（cw-kancolle4-p01 #7、cw-kingyo-p09 #9）：照對話框填色，
    名牌的框線與外面的畫不動、字色是深的。對照：同樣的字直接壓在黑白相間的畫上，不能當成名牌。"""
    H, W = 200, 360
    rng = np.random.RandomState(5)
    art = np.full((H, W, 3), 255, np.uint8)
    for _ in range(60):
        a, b = rng.randint(0, W, 2), rng.randint(0, H, 2)
        cv2.line(art, (int(a[0]), int(b[0])), (int(a[1]), int(b[1])), (0, 0, 0), 5)
    out = {}
    for name in ('plate', 'art'):
        base = art.copy()
        if name == 'plate':
            cv2.rectangle(base, (90, 70), (270, 116), (255, 255, 255), -1)
            cv2.rectangle(base, (90, 70), (270, 116), (0, 0, 0), 2)
        img, diff = with_text(base, 'PLATE', (112, 104), (0, 0, 0), scale=1.0, th=2)
        p = E.probe(img, block(1, [92, 72, 269, 115], 'free', 24), [])
        r = summary(p, img.shape, diff)
        M = mask_full(img.shape, p)
        inside = np.zeros(M.shape, bool)
        inside[72:115, 92:269] = True
        r['outsideMask'] = int((M & ~inside).sum())
        out[name] = r
    return out


def case_thin_ink():
    """白底上的細小字，筆畫大半是反鋸齒的灰（cw-sekai1-p17 #6）：字色要是墨的黑，不是灰。
    淺色的細字（黑底）同樣取最亮的。"""
    out = {}
    for name, bg, fg in (('dark', 255, 0), ('light', 0, 255)):
        img = np.full((120, 300, 3), bg, np.uint8)
        for k in range(8):                          # 「田」形的字：直畫落在一個像素裡（全黑），橫畫跨兩個像素（半灰）
            x = 40 + 27 * k
            for y in (48, 57, 66):
                img[y:y + 2, x:x + 20] = 128
            for dx in (0, 19):
                img[48:68, x + dx] = fg
        diff = np.any(img != bg, axis=2)
        box = ink_box(diff)
        p = E.probe(img, block(1, box, 'free', 22), [])
        out[name] = {'solid': p['solid'], 'ink': p['ink'], 'light': p['light']}
    return out


def case_halo_thin(art=False):
    """漸層底、帶白邊的字，其中一個字只有三條細淡的橫線（cw-sekai1-p05 #3 的「三」）：筆畫抓不到，要靠白邊找到整個字。
    對照：框裡一個純白的亮點（裡面沒有筆畫）不擦；art＝字旁邊是黑髮之類的畫，同樣夾著細線的白塊當成畫、不擦。"""
    H, W = 260, 300
    g = np.broadcast_to(np.linspace(165, 225, H)[:, None], (H, W))
    base = np.repeat(g[..., None], 3, axis=2).astype(np.uint8)
    img = base.copy()
    if art:
        cv2.rectangle(base, (0, 0), (84, H - 1), (0, 0, 0), -1)
        cv2.rectangle(img, (0, 0), (84, H - 1), (0, 0, 0), -1)
    letters = base.copy()
    for k in range(4):
        text(letters, 'M', (150, 70 + 45 * k), (0, 0, 0), scale=0.9)
    ink = letters.min(axis=2) < base.min(axis=2) - 30
    img[E._dil(ink, 4)] = 255                       # 白邊用外擴畫：OpenCV 5 的 putText 不理粗細參數，疊粗白字畫不出白邊
    img[ink] = letters[ink]
    thin = np.zeros((H, W), bool)
    for k in range(3):
        y = 52 + 7 * k
        cv2.line(img, (100, y), (119, y), (255, 255, 255), 5)
    for k in range(3):
        y = 52 + 7 * k
        cv2.line(img, (100, y), (119, y), (165, 165, 165), 1)
        thin[y, 100:120] = True
    cv2.circle(img, (110, 170), 5, (255, 255, 255), -1)
    spot = np.zeros((H, W), bool)
    spot[165:176, 105:116] = True
    p = E.probe(img, block(1, [92, 40, 182, 215], 'free', 26), [])
    M = mask_full(img.shape, p)
    return {'solid': p['solid'], 'thinCovered': round(float((M & thin).sum()) / int(thin.sum()), 4), 'spotTouched': int((M & spot).sum())}


def _run(img, box, font, bubble, kind='bubble'):
    """probe＋erase（沒有擦字模型）。回 (probe, 整頁遮罩, 擦完的圖)；missed 的塊照 worker 的做法不擦。"""
    p = E.probe(img, dict(block(1, box, kind, font), bubble=bubble), [])
    out = img if p['missed'] else E.erase(img, [p], None)[0]
    return p, mask_full(img.shape, p), out


def case_two_tone():
    """對話框上半白底黑字、下半黑底白字（cw-kuchibeta-p00 #4 的標題徽章）：底色判黑、字判白，上半的白底不是字的筆畫，
    不能塗黑。上半的黑字擦不到（只有一個底色）→ 整塊留原文。"""
    H, W = 420, 360
    img = np.full((H, W, 3), 255, np.uint8)
    cv2.rectangle(img, (78, 100), (282, 340), (0, 0, 0), 4)
    cv2.rectangle(img, (78, 170), (282, 340), (0, 0, 0), -1)
    white = (img.min(axis=2) == 255) & (np.arange(H)[:, None] < 166)
    white[:104] = white[:, :82] = white[:, 279:] = False
    text(img, 'ABCD', (110, 150), (0, 0, 0), scale=1.4, th=4)
    text(img, 'EFGHK', (92, 280), (255, 255, 255), scale=1.6, th=5)
    p, M, out = _run(img, [94, 118, 266, 300], 34, [76, 98, 285, 343])
    return {'missed': p['missed'], 'joined': p['joined'], 'light': p['light'],
            'whiteBlackened': int((white & (img.min(axis=2) > 200) & (out.max(axis=2) < 80)).sum())}


def case_silhouette():
    """黑色人影伸進字框（和框線連著）：人影不能被挖白；字和人影沒有相連、擦得掉，要照常擦（不能因為人影也是墨就當成沒擦到）。"""
    H, W = 460, 420
    img = np.full((H, W, 3), 255, np.uint8)
    cv2.ellipse(img, (210, 220), (170, 190), 0, 0, 360, (0, 0, 0), 4, cv2.LINE_AA)
    shape = np.zeros((H, W), np.uint8)
    cv2.fillPoly(shape, [np.array([[90, 235], [245, 225], [270, 380], [120, 380]])], 1)
    img[shape > 0] = 0
    before = img.copy()
    text(img, 'AB', (214, 180), (0, 0, 0), scale=1.0, th=3)
    diff = np.any(img != before, axis=2)
    p, M, out = _run(img, [180, 150, 262, 290], 26, [38, 28, 383, 413])
    return {'missed': p['missed'], 'artTouched': int((M & (shape > 0)).sum()), 'textLeft': int(((out.min(axis=2) < 128) & diff).sum())}


def case_thick_frame(bw, kind='bubble', dx=0, em=26, panel=False):
    """粗黑框的旁白小框，字框收緊到框線外緣（dx＞0：往內縮 dx px，框線一部分在字框外）：框線不是字。panel＝框線右半邊疊在黑色的畫上、和它連成一片。
    字要擦掉（不能標 missed），框線不能跟著擦掉、也不能把底判成不是單色。"""
    H, W = 560, 260
    img = np.full((H, W, 3), 255, np.uint8)
    n = 8                                           # 比 GLYPH_MAX 個字長的框；短的見 case_short_frame
    x0, y0 = 90, 90
    x1, y1 = x0 + em + 2 * (bw + 7), y0 + n * (em + 6) + 2 * (bw + 7)
    cv2.rectangle(img, (x0, y0), (x1, y1), (0, 0, 0), -1)
    if panel:
        cv2.rectangle(img, (x0 + 20, y0 - 60), (W - 1, y0 + 120), (0, 0, 0), -1)
    cv2.rectangle(img, (x0 + bw, y0 + bw), (x1 - bw, y1 - bw), (255, 255, 255), -1)
    frame = img.max(axis=2) == 0                    # panel 時含黑底
    base = img.copy()
    for k in range(n):                              # 「田」形的字
        a, b = x0 + bw + 8, y0 + bw + 9 + k * (em + 6)
        cv2.rectangle(img, (a, b), (a + em - 2, b + em - 2), (0, 0, 0), 2)
        cv2.line(img, (a, b + em // 2), (a + em - 2, b + em // 2), (0, 0, 0), 1)
        cv2.line(img, (a + em // 2, b), (a + em // 2, b + em - 2), (0, 0, 0), 1)
    diff = np.any(img != base, axis=2)
    box = [x0 - 2 + dx, y0 - 2 + dx, x1 + 3 - dx, y1 + 3 - dx]
    p, M, out = _run(img, box, em, list(box) if kind == 'bubble' else None, kind)
    inner = np.zeros(frame.shape, bool)
    if p.get('inner'):
        a0, b0, a1, b1 = p['inner']['win']
        inner[b0:b1, a0:a1] = p['inner']['mask']
    return {'inner': bool(p.get('inner')), 'innerOnFrame': int((inner & E._dil(frame, 1)).sum()), 'innerText': round(float((inner & diff).sum()) / int(diff.sum()), 4),
            'missed': p['missed'], 'solid': p['solid'], 'joined': p['joined'], 'frameTouched': int((M & frame).sum()),
            'textLeft': int(((out.min(axis=2) < 128) & diff).sum())}


def case_short_frame(n, bw, em=24, cols=1, kind='bubble', style='', horiz=False, glyph='tian', on=255, tone=False):
    """n 個字的旁白小框（一欄 n 字、cols 欄；horiz＝橫排），字框連框線一起框進來：框長不到 GLYPH_MAX 個字時框線也不能當成字。
    style：round 圓角、double 雙線、gap 一邊有斷口。glyph：kou＝每個字都是「口」（字要擦、框線不擦）。on：框外的底（0＝框疊在黑底上）。tone：框內是有紋理的灰底（不是單色）。"""
    H, W = 420, 420
    img = np.full((H, W, 3), on, np.uint8)
    nx, ny = (n, cols) if horiz else (cols, n)
    x0, y0 = 80, 80
    x1, y1 = x0 + nx * (em + 4) + 2 * (bw + 5), y0 + ny * (em + 4) + 2 * (bw + 5)
    if on == 255 and kind == 'free':                # 框外是畫：框外字靠框內的底判成小框
        img[:] = tone_page(H, W, 9, 3)
    r = 12 if style == 'round' else 0

    def box_fill(d, c):
        a = (x0 + d, y0 + d, x1 - d, y1 - d)
        q = max(0, r - d)
        cv2.rectangle(img, (a[0] + q, a[1]), (a[2] - q, a[3]), c, -1)
        cv2.rectangle(img, (a[0], a[1] + q), (a[2], a[3] - q), c, -1)
        for cx, cy in ((a[0] + q, a[1] + q), (a[2] - q, a[1] + q), (a[0] + q, a[3] - q), (a[2] - q, a[3] - q)):
            cv2.circle(img, (cx, cy), q, c, -1)
    if on == 0:
        box_fill(-3, (255, 255, 255))
    box_fill(0, (0, 0, 0))
    box_fill(bw, (255, 255, 255))
    pad = bw + 5
    if style == 'double':                           # 外粗內細
        cv2.rectangle(img, (x0 + bw + 3, y0 + bw + 3), (x1 - bw - 3, y1 - bw - 3), (0, 0, 0), 1)
        pad = bw + 7
    if style == 'gap':
        img[y0 + 30:y0 + 36, x1 - bw + 1:x1 + 1] = 255
    if tone:
        t = np.clip(200 + np.random.RandomState(2).normal(0, 10, (H, W, 1)), 175, 225).astype(np.uint8).repeat(3, axis=2)
        img[y0 + bw:y1 - bw + 1, x0 + bw:x1 - bw + 1] = t[y0 + bw:y1 - bw + 1, x0 + bw:x1 - bw + 1]
    frame = np.zeros((H, W), bool)
    frame[y0:y1 + 1, x0:x1 + 1] = img[y0:y1 + 1, x0:x1 + 1].max(axis=2) == 0
    base = img.copy()
    for i in range(nx):
        for j in range(ny):
            a, b, s = x0 + pad + 2 + i * (em + 4), y0 + pad + 2 + j * (em + 4), em - (6 if style == 'double' else 2)
            cv2.rectangle(img, (a, b), (a + s, b + s), (0, 0, 0), 2)
            if glyph == 'tian':
                cv2.line(img, (a, b + s // 2), (a + s, b + s // 2), (0, 0, 0), 1)
                cv2.line(img, (a + s // 2, b), (a + s // 2, b + s), (0, 0, 0), 1)
    diff = np.any(img != base, axis=2)
    box = [x0 - 2, y0 - 2, x1 + 3, y1 + 3]
    p, M, out = _run(img, box, em, list(box) if kind == 'bubble' else None, kind)
    inner = np.zeros(frame.shape, bool)
    if p.get('inner'):
        a0, b0, a1, b1 = p['inner']['win']
        inner[b0:b1, a0:a1] = p['inner']['mask']
    return {'inner': bool(p.get('inner')), 'innerOnFrame': int((inner & E._dil(frame, 1)).sum()), 'innerText': round(float((inner & diff).sum()) / int(diff.sum()), 4),
            'missed': p['missed'], 'solid': p['solid'], 'light': p['light'], 'textLeft': int(((np.abs(out.astype(int) - base).max(axis=2) > 40) & diff).sum()),
            'frameChanged': int((np.any(out != img, axis=2) & frame).sum()), 'frameTouched': int((M & frame).sum()), 'textCovered': round(float((M & diff).sum()) / int(diff.sum()), 4)}


def case_ring_glyph(name, s, th):
    """本身就是方框的字，單獨一塊或排成一行：要照字擦，不能當成框線留下來。kou 口、hui 回、guo 國字框裡裝一個大部件、
    tuan 部件和外框相連只剩一點分開、line 一行「田口田」。s＝字的大小、th＝筆畫粗細。"""
    img = np.full((3 * s + 120, s + 120, 3), 255, np.uint8)

    def sq(x, y, d, t=th):
        cv2.rectangle(img, (x, y), (x + d, y + d), (0, 0, 0), t)
    if name == 'line':
        for k in range(3):
            y = 60 + k * (s + 5)
            sq(60, y, s)
            if k != 1:
                cv2.line(img, (60, y + s // 2), (60 + s, y + s // 2), (0, 0, 0), th)
                cv2.line(img, (60 + s // 2, y), (60 + s // 2, y + s), (0, 0, 0), th)
    else:
        sq(60, 60, s)
        a, m = 60, 60 + s // 2
        if name == 'hui':
            sq(a + int(s * .22), a + int(s * .22), int(s * .56))
        elif name == 'guo':
            g = int(s * .18)
            for y in (a + g, m, a + s - g):
                cv2.line(img, (a + g, y), (a + s - g, y), (0, 0, 0), th)
            cv2.line(img, (m, a + g), (m, a + s - g), (0, 0, 0), th)
        elif name == 'tuan':
            cv2.line(img, (a, a + s // 3), (a + s - s // 5, a + s // 3), (0, 0, 0), th)
            cv2.line(img, (a + 2 * s // 3, a + s // 6), (a + 2 * s // 3, a + s - s // 5), (0, 0, 0), th)
            cv2.circle(img, (a + s // 3, a + 2 * s // 3), max(2, th // 2 + 1), (0, 0, 0), -1)
    diff = img.max(axis=2) == 0
    p, M, out = _run(img, ink_box(diff), s, None)
    return {'missed': p['missed'], 'inner': bool(p.get('inner')), 'solid': p['solid'], 'textLeft': int(((out.min(axis=2) < 128) & diff).sum())}


def case_faint_ruby(art):
    """框外字交給擦字模型時，旁邊細而淡的標音也要進遮罩：峰值不到正文的一半。
    art＝同樣的小筆畫旁邊是深淺不一的畫：分不出是字還是畫，照舊不擦。"""
    base = np.full((300, 260, 3), 250, np.uint8)
    cv2.rectangle(base, (60, 256), (200, 262), (0, 0, 0), -1)      # 框外一圈有墨：不走填色
    if art:
        cv2.rectangle(base, (134, 40), (150, 250), (205, 205, 205), -1)
        cv2.rectangle(base, (134, 40), (141, 250), (150, 150, 150), -1)
    img = base.copy()
    ruby = np.zeros(img.shape[:2], bool)
    for k in range(6):
        y = 50 + 32 * k
        cv2.rectangle(img, (90, y), (114, y + 24), (0, 0, 0), 3)
        cv2.line(img, (90, y + 12), (114, y + 12), (0, 0, 0), 3)
        for dy in (4, 14):
            ruby[y + dy:y + dy + 1, 122:127] = True
            ruby[y + dy:y + dy + 6, 124:125] = True
    img[ruby] = 95
    p = E.probe(img, block(1, [84, 44, 156, 246], 'free', 26), [])
    M = mask_full(img.shape, p)
    return {'solid': p['solid'], 'rubyCovered': round(float((M & ruby).sum()) / int(ruby.sum()), 4)}


def case_edge_sliver(side):
    """成員框貼著頁邊、窄到不足兩倍的外擴（找字模型在頁邊切出的殘條）：不能丟例外讓整頁失敗，也不能認成框線。"""
    H, W = 500, 400
    img = np.full((H, W, 3), 255, np.uint8)
    for p in range(120, 300, 30):
        cv2.rectangle(img, (0, p), (2, p + 20), (0, 0, 0), -1)
    cv2.line(img, (12, 100), (12, 420), (0, 0, 0), 3)       # 旁邊的格線：和殘條一起落進外擴後的框
    box = [0, 118, 4, 294]
    if side != 'left':                                      # 其餘三邊：轉方向
        k = {'top': 3, 'right': 2, 'bottom': 1}[side]
        m = np.zeros(img.shape[:2], bool)
        m[box[1]:box[3], box[0]:box[2]] = True
        img, m = np.ascontiguousarray(np.rot90(img, k)), np.rot90(m, k)
        box = ink_box(m, 0)
    p, _, _ = _run(img, box, 4, None)
    return {'inner': bool(p.get('inner'))}


def case_white_glyph(boxed):
    """黑底上一個白色粗字（像「番」下半的「田」：白筆畫圍著幾塊黑）：反過來看像白底黑框，不能當成框線留著。
    boxed＝黑底是白紙上的小黑框（黑底整塊在字框附近）。"""
    img = np.full((220, 220, 3), 255 if boxed else 0, np.uint8)
    cv2.rectangle(img, (72, 72), (148, 148), (0, 0, 0), -1)
    base = img.copy()
    cv2.rectangle(img, (82, 82), (138, 138), (255, 255, 255), -1)
    for x, y in ((92, 92), (114, 92), (92, 114), (114, 114)):
        cv2.rectangle(img, (x, y), (x + 14, y + 14), (0, 0, 0), -1)
    diff = np.any(img != base, axis=2)
    p, M, out = _run(img, ink_box(diff), 56, None)
    return {'missed': p['missed'], 'inner': bool(p.get('inner')), 'light': p['light'], 'textCovered': round(float((M & diff).sum()) / int(diff.sum()), 4)}


def case_big_sigma():
    """大字級、大視窗：不能把 σ 上百的 GaussianBlur 直接套在整個視窗上（OpenCV 會吃掉 10 GB 以上）。
    攔下 GaussianBlur 記「像素數 × σ」的最大值；另比大小字級的結果：和「直接模糊」的亮度差多少（縮小做的誤差）。"""
    H, W = 1500, 1500
    g = np.broadcast_to(np.linspace(150, 210, W)[None, :], (H, W))
    img = np.repeat(g[..., None], 3, axis=2).astype(np.uint8)
    text(img, 'M', (520, 980), (255, 255, 255), scale=14, th=90)
    text(img, 'M', (520, 980), (0, 0, 0), scale=14, th=40)
    seen = []
    og = cv2.GaussianBlur

    def spy(src, k, sig, *a, **kw):
        seen.append((float(sig), int(src.shape[0] * src.shape[1])))
        return og(src, k, sig, *a, **kw)
    cv2.GaussianBlur = spy
    try:
        p = E.probe(img, block(1, [480, 560, 1010, 1010], 'free', 400), [])
    finally:
        cv2.GaussianBlur = og
    out = {'solid': p['solid'], 'maxSigma': max(s for s, _ in seen), 'maxWork': max(s * n for s, n in seen)}
    rng = np.random.RandomState(3)
    base = cv2.GaussianBlur(rng.rand(420, 500).astype(np.float32) * 255, (0, 0), 6)
    base = (base - base.min()) / (base.max() - base.min()) * 255
    w = np.ones(base.shape, np.float32)
    w[120:260, 150:330] = 0
    for sig in (12.0, 30.0, 60.0):
        ref = og(base * w, (0, 0), sig) / np.maximum(og(w, (0, 0), sig), 1e-3)
        d = np.abs(E.local_mean(base, w, sig) - ref)
        out['err%d' % sig] = round(float(d.max()), 3)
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
    inp = E.Inpainter('nope.ckpt', 'cuda')
    return {'torchImported': 'torch' in sys.modules, 'device': inp.device, 'loaded': inp.load_ms}


class SpotInpainter:
    """假的擦字模型：洞裡畫灰點（真模型在平滑的底上會自己畫出灰點）。記下交給它幾個像素。"""
    def __init__(self):
        self.px = 0

    def run(self, rgb, mask):
        self.px += int(mask.sum())
        out = rgb.copy()
        out[mask] = (90, 90, 90)
        return out


def case_oval_corner():
    """橢圓泡、字框很寬：字框四角與量底色的長方形圈都落在泡外的天空，框線反鋸齒在泡外留下幾個 1～2px 的雜點（不是字）。"""
    H, W = 300, 420
    base = np.full((H, W, 3), (190, 235, 255), np.uint8)
    inside = np.zeros((H, W), np.uint8)
    cv2.ellipse(inside, (210, 150), (170, 86), 0, 0, 360, 1, -1)
    cv2.ellipse(base, (210, 150), (170, 86), 0, 0, 360, (255, 255, 255), -1)
    cv2.ellipse(base, (210, 150), (170, 86), 0, 0, 360, (0, 0, 0), 3, cv2.LINE_AA)
    for x, y in ((84, 86), (90, 92), (330, 86), (326, 92), (84, 212), (330, 212)):
        base[y, x:x + 2] = (150, 185, 200)
    img = base.copy()
    for s, org in (('ABCD', (150, 105)), ('EFGHIJKLM', (72, 160)), ('NOPQ', (150, 215))):
        text(img, s, org, (0, 0, 0))
    diff = np.any(img != base, axis=2)
    b = dict(block(1, ink_box(diff), 'bubble', 26), bubble=[38, 53, 383, 248])
    p = E.probe(img, b, [])
    out, st = E.erase(img, [p], SpotInpainter())
    return dict(summary(p, img.shape, diff), outsideChanged=int((np.any(out != img, axis=2) & (inside == 0)).sum()),
                left=int((np.abs(out.astype(int) - base).max(axis=2) > 12)[inside > 0].sum()))


def case_smooth(kind):
    """要交給模型的塊，筆畫周圍其實是平滑的底（白底有幾條線、漸層）→ 照周圍的顏色補，不給模型；網點底照舊給模型。"""
    H, W = 260, 460
    if kind == 'tone':
        base = tone_page(H, W)
    elif kind == 'grad':
        base = np.repeat(np.linspace(120, 230, W).round().astype(np.uint8)[None, :, None], H, 0).repeat(3, 2)
    else:
        base = np.full((H, W, 3), 255, np.uint8)
        cv2.line(base, (20, 92), (440, 86), (0, 0, 0), 3, cv2.LINE_AA)
    base = base.copy()
    img, diff = with_text(base, 'ABCDEF', (90, 150), (0, 0, 0), scale=2, th=5)
    p = E.probe(img, block(1, ink_box(diff), 'free', 45), [])
    inp = SpotInpainter()
    out, st = E.erase(img, [p], inp)
    M = mask_full(img.shape, p)
    return dict(summary(p, img.shape, diff), modelPx=inp.px, worst=int(np.abs(out.astype(int) - base).max(axis=2)[M].max()),
                outsideChanged=int((np.any(out != img, axis=2) & ~M).sum()))


def sparse_dots(H, W, per, r):
    """白底、交錯排的小黑點（週期 per、半徑 r px，反鋸齒）。"""
    big = np.full((H * 8, W * 8), 255, np.uint8)
    for j, y in enumerate(np.arange(per / 2, H, per)):
        for x in np.arange(per / 2 + (per / 2 if j % 2 else 0), W, per):
            cv2.circle(big, (int(x * 8), int(y * 8)), int(round(r * 8)), 0, -1)
    return cv2.resize(big, (W, H), interpolation=cv2.INTER_AREA)[..., None].repeat(3, 2)


def case_sparse(per, r, q, word='ABCDEF'):
    """per＝0：同樣的字壓在平滑的漸層上（對照）。q＝JPEG 品質（None＝不壓）。回遮罩有幾成交給模型。"""
    H, W = 260, 460
    base = sparse_dots(H, W, per, r) if per else np.repeat(np.linspace(120, 230, W).round().astype(np.uint8)[None, :, None], H, 0).repeat(3, 2)
    img, diff = with_text(base, word, (90, 150), (0, 0, 0), scale=2, th=5)
    if q:
        img = cv2.imdecode(cv2.imencode('.jpg', img, [cv2.IMWRITE_JPEG_QUALITY, q])[1], cv2.IMREAD_COLOR)
    p = E.probe(img, block(1, ink_box(diff), 'free', 45), [])
    inp = SpotInpainter()
    E.erase(img, [p], inp)
    return {'solid': bool(p['solid']), 'model': round(inp.px / max(1, int(p['mask'].sum())), 3)}


def case_sparse_small():
    """左半是週期 16 的小網點、右半純白，兩邊的底一樣白。big 壓在網點上；dot 在頁角，圈裡只有幾粒、自己判不出來；
    plain 緊鄰 big、但四周全白。回每一片有幾成交給模型（together＝一起、alone＝只有自己）。"""
    base = sparse_dots(200, 300, 16, 1.2)
    base[:, 130:] = 255
    boxes = {'big': (24, 24, 134, 64), 'dot': (2, 2, 8, 8), 'plain': (156, 24, 162, 30)}
    mask = np.zeros(base.shape[:2], bool)
    for x1, y1, x2, y2 in boxes.values():
        mask[y1:y2, x1:x2] = True
    _, rest = E.smooth_fill(base, mask)
    alone = {}
    for k, (x1, y1, x2, y2) in boxes.items():
        one = np.zeros_like(mask)
        one[y1:y2, x1:x2] = True
        alone[k] = float(E.smooth_fill(base, one)[1][y1:y2, x1:x2].mean())
    return {'together': {k: float(rest[y1:y2, x1:x2].mean()) for k, (x1, y1, x2, y2) in boxes.items()}, 'alone': alone}


SPARSE = ([(per, r, q) for per in (10, 12, 14, 16) for r in (1.0, 1.4) for q in (None, 95, 85, 75) if (per, r) != (16, 1.4)]
          + [(14, 1.2, 85, 'A.B:C.'), (16, 1.0, 75, 'A.B:C.')])


def case_see_through():
    """半透明泡：上半 254、下半 236，標準差不到門檻；整塊填一色會留下方塊。"""
    H, W = 420, 260
    base = np.full((H, W, 3), 200, np.uint8)
    cv2.ellipse(base, (130, 210), (100, 180), 0, 0, 360, (254, 250, 249), -1)
    low = base[210:]
    low[(low == (254, 250, 249)).all(axis=2)] = (236, 236, 236)
    cv2.ellipse(base, (130, 210), (100, 180), 0, 0, 360, (0, 0, 0), 2, cv2.LINE_AA)
    img = base.copy()
    for k, c in enumerate('ABCDEFG'):
        text(img, c, (116, 110 + 36 * k), (0, 0, 0))
    diff = np.any(img != base, axis=2)
    b = dict(block(1, ink_box(diff), 'bubble', 28), bubble=[30, 30, 230, 390])
    p = E.probe(img, b, [])
    out, st = E.erase(img, [p], None)
    return dict(summary(p, img.shape, diff), changedBg=int(((np.abs(out.astype(int) - base).max(axis=2) > 10) & ~E._dil(diff, 4)).sum()))


def case_left_strokes(cover):
    """補圖遮罩只抓到一部分字：cover='part' 只蓋左邊幾個字（右邊同色的字要補進遮罩）；'none' 遮罩落在別的地方（字幾乎沒蓋到 → missed）；
    'art' 同 part，但整張圖都是同色、同大小的筆觸（右邊那些是畫，不是漏擦的字）。"""
    H, W = 200, 460
    base = np.repeat(np.linspace(150, 235, W).round().astype(np.uint8)[None, :, None], H, 0).repeat(3, 2).copy()
    img, diff = with_text(base, 'ABCDEFGH', (60, 120), (0, 0, 0), scale=1.8, th=5)
    box = ink_box(diff)
    if cover == 'art':
        for y in (72, 147):
            for x in range(4, W - 20, 17):
                text(img, 'K', (x, y), (0, 0, 0), scale=0.8, th=5)
    real = E.ink2_mask

    def part(rgb, b, f, *a, **kw):
        M, win, info = real(rgb, b, f, *a, **kw)
        cut = np.zeros(M.shape, bool)
        if cover in ('part', 'art'):
            cut[:, :int(M.shape[1] * 0.5)] = True
            return M & cut, win, dict(info, core=info['core'] & cut)
        cut[:14, :60] = True
        return cut, win, dict(info, core=cut & ~info['core'])
    E.ink2_mask = part
    try:
        p = E.probe(img, block(1, box, 'free', 40), [])
    finally:
        E.ink2_mask = real
    return summary(p, img.shape, diff)


# 筆畫分開的字（帶濁點的、三橫的、上面有短點的、右邊有小圈的）與比較矮、一體的字；每筆 (x1, y1, x2, y2)，字高 30
BITS = (((0, 10, 18, 10), (9, 6, 4, 28), (18, 10, 16, 28), (23, 0, 24, 3), (30, 0, 31, 3)), ((3, 2, 25, 2), (6, 14, 22, 14), (0, 27, 28, 27)),
        ((8, 0, 18, 1), (2, 11, 24, 11), (24, 11, 4, 28), (13, 20, 26, 28)), ((2, 9, 3, 26), (3, 26, 18, 27), (12, 0, 16, 2)))
WHOLE = ((2, 8, 2, 28), (2, 8, 20, 8), (2, 18, 18, 18), (2, 28, 20, 28))


def with_bits(base, x, y):
    """從 (x, y) 起畫一行筆畫分開的字（第四個帶半濁點的小圈），最後一個是一體的字。"""
    img = base.copy()
    cv2.circle(img, (x + 42 * 3 + 28, y + 15), 4, (0, 0, 0), 3, cv2.LINE_AA)
    for k, g in enumerate(BITS + (WHOLE,)):
        for x1, y1, x2, y2 in g:
            cv2.line(img, (x + 42 * k + x1, y + y1), (x + 42 * k + x2, y + y2), (0, 0, 0), 4, cv2.LINE_AA)
    return img, np.any(img != base, axis=2)


def case_left_line(art, vertical=False, same_line=False, bits=False, dash=False):
    """一塊兩行字，補圖遮罩只抓到第一行，第二行整行漏掉。art='tail' 第二行最後一個字連著下方伸出字框的格線（分不出來、補不完）；
    'crease' 一條細摺線、'cross' 一條和筆畫一樣粗的直線、'bow' 一樣粗的折線、'x' 兩條交叉的線從第二行的字縫穿過，沒碰到字（照樣補得完）；'' 沒有畫。
    bits：第二行改成筆畫分開的字（濁點、短橫、小碎片）。same_line：遮罩改成只抓到左半邊（漏的字和抓到的在同一行）。
    dash：第一行最後多一個短橫，遮罩沒抓到它（回傳的 dash＝它被蓋到的比例）。
    vertical：整張轉置成直排的兩欄。回兩行（two 不含連著格線的那個字，那個字是 last）各自被遮罩蓋到的比例。"""
    H, W = 220, 460
    base = np.repeat(np.linspace(150, 235, W).round().astype(np.uint8)[None, :, None], H, 0).repeat(3, 2).copy()
    first, one = with_text(base, 'ABCDEF', (110, 90), (0, 0, 0), scale=1.4, th=5)
    short = np.zeros(one.shape, bool)
    if dash:
        a = first.copy()
        cv2.line(first, (300, 84), (318, 84), (0, 0, 0), 5)
        short = np.any(first != a, axis=2)
    wide = art in ('bow', 'x')        # 折線、交叉的線比較寬，字縫留大一點
    img, two = with_bits(first, 112, 110) if bits else with_text(first, 'HKL    PE' if wide else 'HKL NPE', (110, 140), (0, 0, 0), scale=1.4, th=5)
    box = ink_box(one | two | short)
    xs = np.nonzero(two.any(axis=0))[0]
    before, last = img.copy(), np.zeros(two.shape, bool)
    if art == 'tail':
        cv2.line(img, (0, 145), (W - 1, 145), (0, 0, 0), 3)
        cv2.rectangle(img, (int(xs.max()) - 18, 138), (int(xs.max()) - 2, 145), (0, 0, 0), -1)     # 最後一個字的底和格線黏在一起
        last[:, xs.max() - 24:] = two[:, xs.max() - 24:]
        two &= ~last
    elif art:
        r = 15 if wide else 4
        gap = next(x for x in range(int(xs.min()) + 20, int(xs.max())) if not two[:, x - r:x + r + 1].any())
        if art == 'x':
            for q in (-12, 12):
                cv2.polylines(img, [np.array([[gap - q, 0], [gap - q, 106], [gap + q, 144], [gap + q, H]])], False, (0, 0, 0), 4)
        elif art == 'bow':
            cv2.polylines(img, [np.array([[gap - 12, 0], [gap - 12, 106], [gap + 12, 125], [gap - 12, 144], [gap - 12, H]])], False, (0, 0, 0), 4)
        else:
            cv2.line(img, (gap, 0), (gap, H - 1), (0, 0, 0), 1 if art == 'crease' else 4)
    line = np.any(img != before, axis=2)
    if vertical:
        img, one, two, last, line, short = np.ascontiguousarray(img.transpose(1, 0, 2)), one.T, two.T, last.T, line.T, short.T
        box = [box[1], box[0], box[3], box[2]]
    real = E.ink2_mask

    def part(rgb, b, f, *a, **kw):
        M, win, info = real(rgb, b, f, *a, **kw)
        cut = np.zeros(M.shape, bool)
        if same_line != vertical:
            cut[:, :M.shape[1] // 2] = True
        else:
            cut[:M.shape[0] // 2] = True
        cut &= ~E._dil(short, 6)[win[1]:win[3], win[0]:win[2]]
        return M & cut, win, dict(info, core=info['core'] & cut)
    E.ink2_mask = part
    try:
        p = E.probe(img, dict(block(1, box, 'free', 40), dir='v' if vertical else 'h'), [])
    finally:
        E.ink2_mask = real
    m = mask_full(img.shape, p)
    return {'solid': p['solid'], 'missed': p['missed'], 'one': round(float(m[one].mean()), 4), 'two': round(float(m[two].mean()), 4),
            'last': round(float(m[last & ~line].mean()), 4) if last.any() else None, 'dash': round(float(m[short].mean()), 4) if dash else None}


def case_halo_row(vertical=False, ink=True):
    """深色漸層底上帶白邊的細黑字（筆畫和底差不多黑，只有白邊分得出來），同一行相鄰的字白邊連成一長條；補圖遮罩只抓到第一行，第二行整行漏掉。
    ink=False：第二行只有細的白色筆觸、裡面沒有黑色筆畫（白色的畫，不是字的白邊）。回兩行各自被遮罩蓋到的比例。"""
    H, W = 200, 460
    base = np.stack([np.repeat(np.linspace(*r, W).round().astype(np.uint8)[None], H, 0) for r in ((20, 30), (25, 40), (70, 110))], axis=2)
    img, rows = base.copy(), []
    for y, inner in ((50, True), (110, ink)):
        a = img.copy()
        for color, th in (((255, 255, 255), 10), ((25, 25, 40), 4)):
            for x, (x1, y1, x2, y2) in ((110 + 27 * k, g) for k in range(8) for g in WHOLE):
                if inner or th == 10:
                    cv2.line(img, (x + x1, y + y1), (x + x2, y + y2), color, th if inner else 5, cv2.LINE_AA)
        rows.append(np.any(img != a, axis=2))
    box = ink_box(rows[0] | rows[1])
    if vertical:
        img, rows, box = np.ascontiguousarray(img.transpose(1, 0, 2)), [r.T for r in rows], [box[1], box[0], box[3], box[2]]
    real = E.ink2_mask

    def part(rgb, b, f, *a, **kw):
        M, win, info = real(rgb, b, f, *a, **kw)
        cut = np.zeros(M.shape, bool)
        turn = cut.T if vertical else cut
        turn[:turn.shape[0] // 2] = True
        return M & cut, win, dict(info, core=info['core'] & cut)
    E.ink2_mask = part
    try:
        p = E.probe(img, dict(block(1, box, 'free', 34), dir='v' if vertical else 'h'), [])
    finally:
        E.ink2_mask = real
    m = mask_full(img.shape, p)
    return {'solid': p['solid'], 'missed': p['missed'], 'one': round(float(m[rows[0]].mean()), 4), 'two': round(float(m[rows[1]].mean()), 4)}


def case_line_dots(vertical=False):
    """兩行小字，補圖遮罩只抓到第一行；第二行壓在網點上，字和碰到的點連成一塊，但沒有伸到字框外（不是和畫的線連著）→ 照舊補。回第二行被遮罩蓋到的比例。"""
    H, W = 160, 460
    base = np.repeat(np.linspace(150, 235, W).round().astype(np.uint8)[None, :, None], H, 0).repeat(3, 2).copy()
    first, one = with_text(base, 'ABCDEFGHKL', (110, 60), (0, 0, 0), scale=0.5, th=1)
    _, two = with_text(first, 'HKL NPE BRSH', (110, 77), (0, 0, 0), scale=0.5, th=1)
    img, box = first.copy(), ink_box(one | two)
    for y in range(63, 81, 6):
        for x in range(3 + (y // 6 % 2) * 3, W, 6):
            cv2.circle(img, (x, y), 1, (0, 0, 0), -1, cv2.LINE_AA)
    text(img, 'HKL NPE BRSH', (110, 77), (0, 0, 0), scale=0.5, th=1)
    if vertical:
        img, two, box = np.ascontiguousarray(img.transpose(1, 0, 2)), two.T, [box[1], box[0], box[3], box[2]]
    real = E.ink2_mask

    def part(rgb, b, f, *a, **kw):
        M, win, info = real(rgb, b, f, *a, **kw)
        cut = np.zeros(M.shape, bool)
        (cut.T if vertical else cut)[:63 - win[0 if vertical else 1]] = True
        return M & cut, win, dict(info, core=info['core'] & cut)
    E.ink2_mask = part
    try:
        p = E.probe(img, dict(block(1, box, 'free', 15), dir='v' if vertical else 'h'), [])
    finally:
        E.ink2_mask = real
    return {'solid': p['solid'], 'two': round(float(mask_full(img.shape, p)[two].mean()), 4)}


def case_rim_line(cut=12, art=False, at=(236, 240)):
    """橢圓對話框，最後一行帶白邊、伸到框外的天空上，字框右邊少框了 cut px（最後那個字只框到一部分）；右上角有顏色不同的畫伸進字框。
    art：伸進來的畫上有和字一樣黑的線條。at：最後一行的位置，靠右時對話框的框線也會被遮罩蓋到。"""
    img = np.full((330, 460, 3), (175, 238, 250), np.uint8)
    img = np.clip(img.astype(int) + (np.arange(330) // 8 - 20)[:, None, None], 0, 255).astype(np.uint8)
    cv2.ellipse(img, (200, 140), (150, 110), 0, 0, 360, (255, 255, 255), -1, cv2.LINE_AA)
    cv2.ellipse(img, (200, 140), (150, 110), 0, 0, 360, (15, 15, 15), 3, cv2.LINE_AA)
    cv2.circle(img, (330, 90), 40, (235, 190, 160), -1, cv2.LINE_AA)
    if art:
        for k in range(12):
            cv2.line(img, (292 + 6 * k, 66), (300 + 6 * k, 116), (20, 20, 20), 2, cv2.LINE_AA)
    word = 'HEFAEH'
    seed = np.zeros(img.shape, np.uint8)
    text(seed, word, at, (255, 255, 255), 0.9, 2)
    img[E._dil(seed[:, :, 0] > 60, 6)] = 255
    base = img.copy()
    for s, y in (('ABCDEF', 110), ('GHKLMN', 150), ('PQRSTU', 190)):
        text(img, s, (120, y), (20, 20, 20), 0.9, 2)
    text(img, word, at, (20, 20, 20), 0.9, 2)
    diff = np.abs(img.astype(int) - base).max(axis=2) > 60
    x1, y1, x2, y2 = ink_box(diff)
    b = dict(block(1, [x1, y1, x2 - cut, y2], font=24), bubble=[48, 28, x2 + 4, 252])
    p = E.probe(img, b, [])
    m = mask_full(img.shape, p)
    out, _ = E.erase(img, [p], None)
    return {'solid': p['solid'], 'bg': p['bg'], 'missed': p['missed'], 'covered': round(float(m[diff].mean()), 4),
            'far': int((m & ~E._dil(diff, 5)).sum()), 'worst': int(np.abs(out.astype(int) - base)[E._dil(diff, 3)].max()),
            'art': int((m & (base.max(axis=2) < 60)).sum())}


def main():
    cases = {}
    for name, fn in (('noTorch', case_no_torch), ('whiteBubble', case_white_bubble), ('rubyOutline', case_ruby_outline),
                     ('blackBg', case_black_bg),
                     ('colorFlat', lambda: case_color(0)), ('colorTexture', lambda: case_color(12)),
                     ('tone', case_tone), ('haloTone', case_halo_tone), ('inkHalo', case_ink_halo), ('inkOutline', case_ink_outline), ('strokePixels', case_stroke_pixels), ('others', case_others), ('keep', case_keep), ('fallback', case_fallback),
                     ('dotsBig', case_dots_big), ('joined', lambda: case_joined(8)), ('joinedSame', lambda: case_joined(2)),
                     ('joinedBits', case_joined_bits), ('joinedNoBubble', case_joined_nobubble), ('plate', case_plate), ('thinInk', case_thin_ink), ('haloThin', case_halo_thin), ('haloArt', lambda: case_halo_thin(True)),
                     ('twoTone', case_two_tone), ('silhouette', case_silhouette), ('bigSigma', case_big_sigma),
                     ('frame3', lambda: case_thick_frame(3)), ('frame5', lambda: case_thick_frame(5)), ('frame6', lambda: case_thick_frame(6)),
                     ('frame6in', lambda: case_thick_frame(6, dx=3)), ('frame8', lambda: case_thick_frame(8)), ('frame5big', lambda: case_thick_frame(5, em=40)),
                     ('framePanel', lambda: case_thick_frame(5, em=20, panel=True)), ('frame5free', lambda: case_thick_frame(5, 'free', em=16)), ('frame6free', lambda: case_thick_frame(6, 'free', em=20)),
                     *((f'short{n}x{c}{o}-{bw}', lambda n=n, c=c, o=o, bw=bw: case_short_frame(n, bw, cols=c, horiz=o == 'h'))
                       for n, c, o in ((2, 1, 'v'), (3, 1, 'v'), (6, 1, 'v'), (5, 3, 'v'), (4, 1, 'h'), (6, 2, 'h')) for bw in (2, 4, 8)),
                     ('shortSmall', lambda: case_short_frame(3, 8, em=20)), ('shortRound', lambda: case_short_frame(4, 3, style='round')),
                     ('shortDouble', lambda: case_short_frame(4, 4, style='double')), ('shortGap', lambda: case_short_frame(4, 4, style='gap')),
                     ('shortKou', lambda: case_short_frame(3, 5, glyph='kou')), ('shortPanel', lambda: case_short_frame(4, 5, on=0)),
                     ('shortFree', lambda: case_short_frame(4, 5, kind='free')), ('shortFreeThick', lambda: case_short_frame(3, 8, em=20, kind='free')),
                     ('shortTone', lambda: case_short_frame(4, 4, tone=True)),
                     ('faintRuby', lambda: case_faint_ruby(False)), ('faintRubyArt', lambda: case_faint_ruby(True)),
                     ('whiteGlyph', lambda: case_white_glyph(False)), ('whiteGlyphBox', lambda: case_white_glyph(True)),
                     *((f'ring-{k}-{z}', lambda k=k, z=z, t=t: case_ring_glyph(k, z, t))
                       for k in ('kou', 'hui', 'guo', 'tuan', 'line') for z, t in ((30, 3), (110, 12))),
                     *((f'sliver-{s}', lambda s=s: case_edge_sliver(s)) for s in ('left', 'top', 'right', 'bottom')),
                     ('ovalCorner', case_oval_corner), ('seeThrough', case_see_through),
                     *((f'smooth-{k}', lambda k=k: case_smooth(k)) for k in ('white', 'grad', 'tone')),
                     ('sparse', lambda: [dict(case_sparse(*a), at=a) for a in SPARSE]),
                     ('sparseSmall', case_sparse_small),
                     ('sparseSmooth', lambda: [dict(case_sparse(0, 0, q), at=q) for q in (None, 95, 85, 75, 50)]),
                     *((f'left-{k}', lambda k=k: case_left_strokes(k)) for k in ('part', 'none', 'art')),
                     *((f'line-{k or "plain"}-{"v" if v else "h"}', lambda k=k, v=v: case_left_line(k, v)) for k in ('tail', 'crease', '') for v in (False, True)),
                     *((f'line-{k}-{"v" if v else "h"}', lambda a=a, b=b, v=v: case_left_line(a, v, bits=b))
                       for k, a, b in (('cross', 'cross', False), ('bow', 'bow', False), ('x', 'x', False), ('bits', '', True), ('bitsCross', 'cross', True), ('bitsTail', 'tail', True)) for v in (False, True)),
                     *((f'line-dash-{"v" if v else "h"}', lambda v=v: case_left_line('tail', v, dash=True)) for v in (False, True)),
                     *((f'line-same-{"v" if v else "h"}', lambda v=v: case_left_line('tail', v, True)) for v in (False, True)),
                     *((f'halo-{k}-{"v" if v else "h"}', lambda k=k, v=v: case_halo_row(v, k == 'text')) for k in ('text', 'art') for v in (False, True)),
                     ('line-dots-h', case_line_dots), ('line-dots-v', lambda: case_line_dots(True)),
                     ('rimLine', case_rim_line), ('rimWhole', lambda: case_rim_line(0)), ('rimArt', lambda: case_rim_line(art=True)), ('rimFrame', lambda: case_rim_line(at=(260, 232))),
                     ('featherPaste', case_feather_paste), ('crops', case_crops), ('padReflect', case_pad_reflect)):
        try:
            cases[name] = fn()
        except Exception as e:        # 案例本身壞掉：把錯誤類別回給 Node（只是測試，訊息不含圖或使用者資料）
            cases[name] = {'error': '%s: %s' % (type(e).__name__, e)}
    print(json.dumps({'ok': True, 'torchImported': 'torch' in sys.modules, 'cases': cases}, ensure_ascii=False,
                     default=lambda o: o.tolist() if hasattr(o, 'tolist') else str(o)))


if __name__ == '__main__':
    main()
