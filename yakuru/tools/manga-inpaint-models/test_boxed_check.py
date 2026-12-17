# boxed_check.py 純函式的測試（合成小圖）。用共用 venv 直接跑：<venv>\Scripts\python.exe test_boxed_check.py
import importlib.util
import os
import unittest

import numpy as np
import cv2

_p = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'boxed_check.py')
_spec = importlib.util.spec_from_file_location('boxed_check', _p)
bc = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(bc)


def canvas(h, w, v=255):
    return np.full((h, w), v, np.uint8)


def rgb(g):
    return np.dstack([g, g, g]).copy()


def text_squares(g, x0, y0, n=4, s=12, gap=8, v=0):
    """直的一欄小方塊當字（每個字 s×s，中間有一條白縫讓它像字）。"""
    for k in range(n):
        y = y0 + k * (s + gap)
        g[y:y + s, x0:x0 + s] = v
        g[y + s // 2, x0 + 2:x0 + s - 2] = 255 - v if v < 128 else 0
    return g


class PolarityTest(unittest.TestCase):
    def test_white_bg_black_text(self):
        g = text_squares(canvas(100, 60), 20, 10)
        dark, bg, t = bc.polarity(g)
        self.assertFalse(dark)
        self.assertEqual(t, bc.INK_T)

    def test_black_bg_white_text(self):
        g = text_squares(canvas(100, 60, 0), 20, 10, v=255)
        dark, bg, t = bc.polarity(g)
        self.assertTrue(dark)
        self.assertTrue(bc.ink_of(np.array([[250]], np.uint8), dark, t)[0, 0])

    def test_midtone_white_text_with_black_frame(self):
        # 紅泡（灰階約 100）白字，黑色框線碰框邊：判成字比底亮
        g = canvas(100, 80, 105)
        g[:, 0:3] = 0
        g[0:3, :] = 0
        text_squares(g, 30, 15, v=250)
        self.assertTrue(bc.polarity(g)[0])

    def test_midtone_black_text_with_wide_halo(self):
        # 半透明泡（灰階約 160）黑字帶粗白邊：白邊面積比字大，仍判成字比底暗
        g = canvas(120, 80, 160)
        for k in range(4):
            y = 10 + k * 26
            g[y - 4:y + 16, 26:50] = 255
            g[y:y + 12, 30:46] = 10
        dark, bg, t = bc.polarity(g)
        self.assertFalse(dark)


class SplitTest(unittest.TestCase):
    def test_glyph_inside_art_crossing_edge(self):
        g = text_squares(canvas(120, 100), 40, 20)
        g[0:120, 10:12] = 0                    # 直線穿過框邊＝畫面
        ink = g < 140
        glyph, art, f, edge = bc.split_ink_box(ink, (5, 10, 80, 110))
        self.assertTrue(glyph[20:32, 40:52].any())
        self.assertFalse(glyph[:, 10:12].any())
        self.assertTrue(art[:, 10:12].all())
        self.assertGreater(f, 8)

    def test_outline_fully_inside_is_art(self):
        g = canvas(120, 120)
        cv2.ellipse(g, (60, 60), (50, 50), 0, 0, 360, 0, 1)     # 細線圍起來、整個在框內
        text_squares(g, 54, 25, n=3)
        ink = g < 140
        glyph, art, f, edge = bc.split_ink_box(ink, (2, 2, 118, 118))
        self.assertFalse(glyph[10, 60])
        self.assertTrue(art[10, 60])
        self.assertTrue(glyph[25:37, 54:66].any())

    def test_long_line_inside_merged_box_is_art(self):
        # 合併框裡兩個泡之間、整段落在框內的長框線：比 GLYPH_MAX 字長＝畫面
        g = text_squares(canvas(260, 160), 30, 20, n=5)
        text_squares(g, 110, 20, n=5)
        g[12:120 + 12 * 10, 75:77] = 0         # 長 228px，字 12px
        ink = g < 140
        glyph, art, f, edge = bc.split_ink_box(ink, (10, 5, 150, 255))
        self.assertTrue(art[100, 75])
        self.assertFalse(glyph[:, 75:77].any())
        self.assertTrue(glyph[20:32, 30:42].any())

    def test_small_ruby_does_not_shrink_glyph_size(self):
        # 一個大字＋一串標音小字：大字仍是字（字大小不被小元件拉小）
        g = canvas(140, 120)
        g[30:90, 30:80] = 0
        g[50:60, 40:70] = 255
        for k in range(4):
            g[30 + k * 14:30 + k * 14 + 8, 90:98] = 0
        ink = g < 140
        glyph, art, f, edge = bc.split_ink_box(ink, (10, 10, 112, 130))
        self.assertTrue(glyph[35, 35])
        self.assertTrue(glyph[32, 92])

    def test_edge_glyph_same_region_only(self):
        g = text_squares(canvas(140, 140), 60, 20, n=3)
        g[86:98, 60:72] = 0           # 被框下緣切到的字（同一個泡內）
        g[0:140, 20:22] = 0           # 框線（直線）
        g[60:70, 10:18] = 0           # 框線另一邊、碰框左緣的小字（不在同一區）
        ink = g < 140
        box = (14, 10, 130, 92)
        glyph, art, f, edge = bc.split_ink_box(ink, box)
        self.assertTrue(edge[90, 65])
        glyph, art = bc.accept_edge(ink, glyph, art, edge)
        self.assertTrue(glyph[90, 65])
        self.assertFalse(glyph[65, 15])


class SolidTest(unittest.TestCase):
    def test_solid(self):
        px = np.full((50, 3), 250, np.uint8)
        px[::7] = 246
        ok, spread, color = bc.solid_color(px)
        self.assertTrue(ok)
        self.assertEqual(color.tolist(), [250, 250, 250])

    def test_not_solid(self):
        rng = np.random.default_rng(0)
        px = rng.integers(100, 255, (200, 3)).astype(np.uint8)
        self.assertFalse(bc.solid_color(px)[0])

    def test_too_few(self):
        self.assertFalse(bc.solid_color(np.full((5, 3), 255, np.uint8))[0])


def bubble_page(dark=False):
    """灰色網點底上一個橢圓對話框（黑框線 2px），框裡一欄字；模型的框跨出框線。"""
    g = canvas(200, 200, 200)
    g[::4, ::4] = 120
    fillv, inkv = (0, 255) if dark else (255, 0)
    cv2.ellipse(g, (100, 100), (60, 85), 0, 0, 360, fillv, -1)
    cv2.ellipse(g, (100, 100), (60, 85), 0, 0, 360, 0 if not dark else 255, 2)
    text_squares(g, 94, 40, n=5, v=inkv)
    return g


class PlanTest(unittest.TestCase):
    def check_fill(self, dark):
        g = bubble_page(dark)
        img = rgb(g)
        box = [36, 30, 164, 150]                # 跨出泡的框線
        plan = bc.plan_block(img, g, box)
        self.assertEqual(plan['status'], 'fill')
        self.assertEqual(plan['dark'], dark)
        out = img.copy()
        E = bc.apply_plan(out, plan)
        X1, Y1, X2, Y2 = plan['win']
        changed = np.zeros(g.shape, bool)
        changed[Y1:Y2, X1:X2] = E
        # 字擦掉了
        og = out[..., 0]
        self.assertFalse(bc.ink_of(og[40:140, 94:106], dark, plan['t']).any())
        # 框線與網點一個像素都沒變
        art = np.zeros(g.shape, bool)
        art[Y1:Y2, X1:X2] = plan['art']
        self.assertTrue(art.any())
        self.assertFalse((changed & art).any())
        self.assertTrue((og[art] == g[art]).all())
        # 框線外（網點）沒動
        outside = np.ones(g.shape, bool)
        cv2.ellipse(outside.view(np.uint8), (100, 100), (62, 87), 0, 0, 360, 0, -1)
        self.assertFalse((changed & outside).any())
        self.assertEqual(int(plan['color'][0]), 0 if dark else 255)

    def test_fill_light(self):
        self.check_fill(False)

    def test_fill_dark_bubble(self):
        self.check_fill(True)

    def test_gradient_goes_inpaint(self):
        g = np.tile(np.linspace(150, 255, 160).astype(np.uint8)[:, None], (1, 120))
        text_squares(g, 54, 30, n=5)
        img = rgb(g)
        plan = bc.plan_block(img, g, [30, 20, 90, 140])
        self.assertEqual(plan['status'], 'inpaint')
        self.assertTrue(plan['inpaint'].any())
        out = img.copy()
        bc.apply_plan(out, plan)
        self.assertTrue((out == img).all())

    def test_midtone_texture_goes_inpaint_flat_color_fills(self):
        rng = np.random.default_rng(1)
        base = np.zeros((160, 120, 3), np.float32) + np.array([108, 143, 141], np.float32)
        tex = np.clip(base + rng.normal(0, 12, (160, 120, 1)), 0, 255).astype(np.uint8)   # 半透明泡的紋理
        flat = np.zeros((160, 120, 3), np.uint8) + np.array([230, 120, 120], np.uint8)    # 平塗的彩色泡
        for img, want in ((tex, 'inpaint'), (flat, 'fill')):
            img = img.copy()
            for k in range(5):
                img[30 + k * 20:42 + k * 20, 54:66] = 0
            g = cv2.cvtColor(img, cv2.COLOR_RGB2GRAY)
            self.assertEqual(bc.plan_block(img, g, [40, 20, 80, 140])['status'], want)

    def test_outlined_glyph_on_dense_art_rescued(self):
        # 字壓在灰色填滿的區塊（頭髮）邊上、只靠白邊隔開：用線分元件會連成一塊，要救回成字；灰色區塊不動
        g = canvas(160, 140)
        g[60:150, 75:140] = 170                  # 填滿的灰色區塊，從框右下伸出框外
        text_squares(g, 50, 20, n=5)
        g[78:96, 72:90] = 255                    # 字的白邊
        g[81:93, 75:87] = 0                      # 字（貼著灰色區塊，白邊 3px）
        g[87, 87:90] = 170                       # 一條細灰線穿過白邊，讓字和灰色區塊在「線」裡連成一塊
        img = rgb(g)
        plan = bc.plan_block(img, g, [40, 10, 100, 130])
        X1, Y1 = plan['win'][:2]
        self.assertGreater(plan['rescuedPx'], 0)
        self.assertTrue(plan['glyph'][87 - Y1, 81 - X1])
        self.assertFalse(plan['glyph'][120 - Y1, 95 - X1])
        self.assertTrue(plan['art'][120 - Y1, 95 - X1])

    def test_faint_broken_outline_kept(self):
        # 細框線被反鋸齒切成一段段（墨水段之間是淺灰）：整段算畫面，不能被當成字擦掉
        g = canvas(160, 160)
        cv2.line(g, (20, 150), (150, 120), 170, 1)
        for x in range(20, 150, 10):
            y = int(round(150 - (x - 20) * 30 / 130))
            g[y, x:x + 5] = 30
        text_squares(g, 74, 20, n=4)
        img = rgb(g)
        plan = bc.plan_block(img, g, [40, 10, 140, 140])
        self.assertEqual(plan['status'], 'fill')
        out = img.copy()
        bc.apply_plan(out, plan)
        line = g < 215
        line[10:110, 70:92] = False            # 字那一塊
        self.assertTrue((out[..., 0][line] == g[line]).all())

    def test_grow_catches_ruby_outside_tight_box(self):
        g = text_squares(canvas(140, 120), 50, 20, n=4)
        g[30:34, 66:70] = 0                    # 標音小字，在貼字的框外 4px
        img = rgb(g)
        tight = [50, 20, 62, 100]
        p0 = bc.plan_block(img, g, tight, grow=0)
        p8 = bc.plan_block(img, g, tight, grow=bc.CTD_GROW)
        o0, o8 = img.copy(), img.copy()
        bc.apply_plan(o0, p0)
        bc.apply_plan(o8, p8)
        self.assertTrue((o0[30:34, 66:70, 0] == 0).any())
        self.assertFalse((o8[30:34, 66:70, 0] < 140).any())
        self.assertFalse((o8[20:100, 50:62, 0] < 140).any())

    def test_naive_fill_covers_frame(self):
        g = bubble_page(False)
        img = rgb(g)
        out = img.copy()
        bc.naive_fill(out, img, g, [36, 30, 164, 150])
        self.assertTrue((out[30:150, 36:164, 0] == 255).all())   # 框線也被蓋掉（天真做法的問題）


if __name__ == '__main__':
    unittest.main()
