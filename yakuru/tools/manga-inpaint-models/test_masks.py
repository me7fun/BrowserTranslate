# -*- coding: utf-8 -*-
"""masks.py、crops.py、metrics.py 純函式的測試（只用自造小圖，不用真漫畫頁、不載模型）。

執行：python -I -B test_masks.py   （或在這個資料夾 python -m unittest test_masks）
需要 numpy、opencv（共用 venv 都有）。
"""
import os
import sys
import unittest

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import crops as K  # noqa: E402
import masks as Mk  # noqa: E402
import metrics as Q  # noqa: E402
import targets as T  # noqa: E402

import cv2  # noqa: E402


def page(h=200, w=300, color=(255, 255, 255)):
    img = np.zeros((h, w, 3), np.uint8)
    img[:] = color
    return img


def draw_text(img, x, y, color=(0, 0, 0), scale=1.2, thick=3, text='AB'):
    cv2.putText(img, text, (x, y), cv2.FONT_HERSHEY_SIMPLEX, scale, color, thick, cv2.LINE_8)


def tone(h, w, period=4):
    """黑白網點：每 period px 一個 2×2 黑點。"""
    img = page(h, w)
    for yy in range(0, h, period):
        for xx in range(0, w, period):
            img[yy:yy + 2, xx:xx + 2] = 0
    return img


class InkCoreTest(unittest.TestCase):
    def test_black_on_white(self):
        img = page()
        draw_text(img, 100, 110)
        box = [90, 70, 170, 125]
        core, ink, info = Mk.ink_core(img, box, 30.0)
        dark = (img.max(axis=2) < 128)
        dark_in = dark.copy()
        dark_in[:, :] = False
        dark_in[box[1]:box[3], box[0]:box[2]] = dark[box[1]:box[3], box[0]:box[2]]
        self.assertGreater((core & dark_in).sum() / dark_in.sum(), 0.95)   # 筆畫幾乎都蓋到
        self.assertTrue((ink >= core).all())                                # ink 包住 core
        self.assertFalse(ink[:, :60].any())                                  # 框外遠處不動
        self.assertIsNone(info.get('fallback'))

    def test_white_on_black(self):
        img = page(color=(0, 0, 0))
        draw_text(img, 100, 110, color=(255, 255, 255))
        box = [90, 70, 170, 125]
        core, ink, info = Mk.ink_core(img, box, 30.0)
        white = img.min(axis=2) > 128
        self.assertGreater((core & white).sum() / white.sum(), 0.95)
        # 黑底不該被當成字：core 裡黑像素很少（只有 _fill_holes 補的字內小洞）
        self.assertLess((core & ~white).sum(), 0.5 * (core & white).sum())

    def test_text_on_tone_ignores_dots(self):
        img = tone(200, 300)
        img[60:130, 80:180] = 255     # 字周圍一塊白（描邊／白底）
        draw_text(img, 95, 110)
        img2 = tone(200, 300)
        draw_text(img2, 95, 110)      # 直接壓在網點上
        box = [85, 75, 175, 120]
        for im in (img, img2):
            core, ink, info = Mk.ink_core(im, box, 30.0)
            self.assertIsNone(info.get('fallback'))
            # 框外的網點區不該被選：離框 > 視窗的範圍一定是 False
            self.assertFalse(core[:, :60].any())
            self.assertFalse(core[150:, :].any())

    def test_colored_text(self):
        img = page(color=(230, 230, 230))
        draw_text(img, 100, 110, color=(220, 40, 40))
        box = [90, 70, 170, 125]
        core, _, info = Mk.ink_core(img, box, 30.0)
        red = (img[..., 0] > 150) & (img[..., 1] < 120)
        self.assertGreater((core & red).sum() / red.sum(), 0.9)

    def test_fallback_when_nothing(self):
        img = page()
        box = [90, 70, 170, 125]
        core, ink, info = Mk.ink_core(img, box, 30.0)
        self.assertEqual(info.get('fallback'), 'box')
        self.assertEqual(int(ink.sum()), 80 * 55)

    def test_target_masks_kinds(self):
        img = page()
        draw_text(img, 100, 110)
        t = {'box': [90, 70, 170, 125], 'font': 30.0}
        ctd = np.zeros(img.shape[:2], bool)
        ctd[85:115, 98:160] = True
        ctd[0:10, 0:10] = True                              # 框外很遠：要被限制掉
        ms, core, ctd_ref, info = Mk.target_masks(img, t, ctd)
        self.assertEqual(set(ms), {'box', 'boxpad', 'tight', 'ink', 'ctd'})
        self.assertEqual(int(ms['boxpad'].sum()), (80 + 2 * 4) * (55 + 2 * 4))   # f=30 → max(4, round(4.5))=4
        self.assertEqual(int(ms['box'].sum()), 80 * 55)
        self.assertFalse(ms['ctd'][0:10, 0:10].any())
        self.assertTrue(ms['ctd'][85:115, 98:160].all())
        # tight 是長方形、包住 core、比 box 外擴範圍小
        ys, xs = np.nonzero(ms['tight'])
        self.assertEqual(ms['tight'].sum(), (ys.max() - ys.min() + 1) * (xs.max() - xs.min() + 1))
        self.assertTrue((ms['tight'] >= core).all())
        st, n = Mk.mask_stats(ms, ctd_ref)
        self.assertEqual(st['ctd']['coverCtd'], 1.0)
        self.assertGreater(n, 0)


class SyntheticTest(unittest.TestCase):
    def test_place_avoids_boxes_and_flat(self):
        img = tone(200, 300)
        img[:, :100] = 255                                   # 左邊純白：不能選
        gray = cv2.cvtColor(img, cv2.COLOR_RGB2GRAY)
        fp = [150, 80, 190, 110]
        avoid = [[140, 70, 200, 120]]                        # 原位置本身要避開
        got = Mk.place_synthetic(gray, fp, avoid, n_max=2)
        self.assertEqual(len(got), 2)
        for dx, dy, sd in got:
            nb = [fp[0] + dx, fp[1] + dy, fp[2] + dx, fp[3] + dy]
            self.assertGreaterEqual(nb[0], 100)               # 不在純白區
            self.assertEqual(Mk.C.box_inter([nb[0] - 8, nb[1] - 8, nb[2] + 8, nb[3] + 8], avoid[0]), 0)
            self.assertGreaterEqual(sd, 10)
        a, b = got
        r1 = [fp[0] + a[0], fp[1] + a[1], fp[2] + a[0], fp[3] + a[1]]
        r2 = [fp[0] + b[0], fp[1] + b[1], fp[2] + b[0], fp[3] + b[1]]
        self.assertEqual(Mk.C.box_inter(r1, r2), 0)

    def test_shift_mask(self):
        m = np.zeros((20, 20), bool)
        m[2:5, 3:6] = True
        s = Mk.shift_mask(m, 10, 4)
        self.assertTrue(s[6:9, 13:16].all())
        self.assertEqual(s.sum(), 9)


class CropTest(unittest.TestCase):
    def test_groups_and_context(self):
        m = np.zeros((400, 600), bool)
        m[50:60, 50:70] = True
        m[50:60, 90:100] = True       # 離上一個 20px < 32：同一群
        m[300:320, 500:520] = True    # 很遠：另一群
        cs = K.plan_crops(m)
        self.assertEqual(len(cs), 2)
        self.assertEqual(cs[0]['bbox'], [50, 50, 100, 60])
        self.assertEqual(cs[0]['crop'], [0, 0, 196, 156])     # 每邊 96（長邊 50 < 96），夾在頁內
        total = np.zeros_like(m)
        for c in cs:
            self.assertFalse((total & c['group']).any())       # 每個遮罩像素只屬於一群
            total |= c['group']
        self.assertTrue(np.array_equal(total, m))
        big = np.zeros((1000, 1000), bool)
        big[400:600, 450:550] = True
        c = K.plan_crops(big)[0]
        self.assertEqual(c['crop'], [250, 200, 750, 800])      # 長邊 200 → 每邊留 200

    def test_prepare_restore_roundtrip(self):
        rng = np.random.default_rng(0)
        img = rng.integers(0, 255, (101, 157, 3), dtype=np.uint8)
        hole = np.zeros((101, 157), bool)
        hole[30:40, 30:50] = True
        x, m, meta = K.prepare(img, hole)
        self.assertEqual(x.shape[0] % 8, 0)
        self.assertEqual(x.shape[1] % 8, 0)
        self.assertTrue(np.array_equal(x[:101, :157], img))   # 不縮時原圖不變，只往右下補
        self.assertTrue(np.array_equal(m[:101, :157], hole))
        self.assertFalse(m[101:].any())
        y = K.restore(x, meta)
        self.assertTrue(np.array_equal(y, img))

    def test_prepare_downscale(self):
        img = np.full((1500, 900, 3), 128, np.uint8)
        hole = np.zeros((1500, 900), bool)
        hole[700:701, 400:401] = True                           # 單一像素的洞縮小後也不能消失
        x, m, meta = K.prepare(img, hole)
        self.assertLessEqual(max(meta['scaled']), 1280)
        self.assertTrue(m.any())
        y = K.restore(x, meta)
        self.assertEqual(y.shape, img.shape)

    def test_square_prepare(self):
        img = np.full((300, 200, 3), 50, np.uint8)
        hole = np.zeros((300, 200), bool)
        hole[100:120, 50:80] = True
        x, m, meta = K.square_prepare(img, hole, 512)
        self.assertEqual(x.shape, (512, 512, 3))
        self.assertTrue(m.any())
        y = K.square_restore(x, meta)
        self.assertEqual(y.shape, img.shape)

    def test_paste_only_inside_mask(self):
        img = np.full((100, 100, 3), 200, np.uint8)
        out = img.copy()
        g = np.zeros((100, 100), bool)
        g[40:60, 40:60] = True
        res = np.zeros((50, 50, 3), np.uint8)                   # crop [30,30,80,80] 全黑
        n = K.paste(out, [30, 30, 80, 80], res, g)
        self.assertEqual(n, 400)
        K.assert_outside_unchanged(img, out, g)
        self.assertTrue((out[45:55, 45:55] == 0).all())         # 內部 alpha=1
        self.assertTrue((out[40, 45] > 0).all() and (out[40, 45] < 200).all())   # 最外一圈羽化（alpha 0.5）
        bad = out.copy()
        bad[10, 10] = 0
        with self.assertRaises(AssertionError):
            K.assert_outside_unchanged(img, bad, g)

    def test_feather_alpha(self):
        m = np.zeros((20, 20), bool)
        m[5:15, 5:15] = True
        a = K.feather_alpha(m, 2)
        self.assertEqual(float(a[0, 0]), 0.0)
        self.assertAlmostEqual(float(a[5, 10]), 0.5)
        self.assertEqual(float(a[10, 10]), 1.0)
        self.assertTrue((a[~m] == 0).all())


class MetricsTest(unittest.TestCase):
    def test_psnr_ssim_identity(self):
        img = tone(80, 80)
        m = np.zeros((80, 80), bool)
        m[20:40, 20:40] = True
        sc = Q.hole_scores(img, img.copy(), m)
        self.assertEqual(sc['psnr'], 99.0)
        self.assertAlmostEqual(sc['ssim'], 1.0, places=4)
        self.assertAlmostEqual(sc['hf'], 1.0, places=4)

    def test_flat_fill_loses_hf(self):
        img = tone(80, 80)
        out = img.copy()
        m = np.zeros((80, 80), bool)
        m[20:40, 20:40] = True
        out[m] = 128
        sc = Q.hole_scores(img, out, m)
        self.assertLess(sc['hf'], 0.2)        # 網點被抹平
        self.assertLess(sc['psnr'], 15)

    def test_edge_ratio(self):
        img = np.full((100, 100, 3), 120, np.uint8)
        rng = np.random.default_rng(1)
        img = (img + rng.integers(-3, 4, img.shape)).clip(0, 255).astype(np.uint8)
        M = np.zeros((100, 100), bool)
        M[40:60, 40:60] = True
        seam = img.copy()
        seam[M] = 200                           # 補成很亮：邊界梯度大
        self.assertGreater(Q.edge_ratio(seam, M, [40, 40, 60, 60]), 3)

    def test_resid_for_box(self):
        dets = [{'box': [10, 10, 30, 30], 'score': 0.9, 'cls': 'text_free'},
                {'box': [0, 0, 100, 100], 'score': 0.95, 'cls': 'bubble'},
                {'box': [12, 12, 20, 20], 'score': 0.3, 'cls': 'text_bubble'}]
        n, s = Q.resid_for_box(dets, [5, 5, 40, 40])
        self.assertEqual(n, 1)
        self.assertEqual(s, 0.9)

    def test_still_ink(self):
        a = np.zeros((10, 10, 3), np.uint8)
        b = a.copy()
        core = np.zeros((10, 10), bool)
        core[2:4, 2:4] = True
        b[2:4, 2] = 255
        self.assertEqual(Q.still_ink(a, b, core), 0.5)


class TargetsTest(unittest.TestCase):
    def test_match_ref(self):
        refs = [{'id': 1, 'box': [0, 0, 10, 10]}, {'id': 2, 'box': [100, 100, 200, 200]}]
        self.assertEqual(T.match_ref([5, 5, 50, 50], refs)['id'], 1)       # 交集 25 ≥ 0.2×100
        self.assertIsNone(T.match_ref([9, 9, 60, 60], refs))              # 交集 1 < 20
        self.assertEqual(T.match_ref([150, 150, 160, 160], refs)['id'], 2)

    def test_solid_flag(self):
        img = page(color=(250, 250, 250))
        draw_text(img, 100, 110)
        bg = T.bg_features(img, [90, 70, 170, 125], 30.0, [])
        self.assertTrue(bg['solid'])
        self.assertEqual(T.bg_class(bg), 'solid')
        img2 = np.repeat(np.clip(140 + np.arange(300) - 60, 140, 255).astype(np.uint8)[None, :, None], 200, 0).repeat(3, 2)
        bg2 = T.bg_features(img2, [90, 70, 170, 125], 30.0, [])   # 橫向漸層：不是單色
        self.assertFalse(bg2['solid'])
        # 注意：manga_render 的判法扣掉墨水（灰階 < 140）才量標準差，黑白二值網點的非墨水像素全是白 → 會判成單色
        bg3 = T.bg_features(tone(200, 300), [90, 70, 170, 125], 30.0, [])
        self.assertTrue(bg3['solid'])


if __name__ == '__main__':
    unittest.main()
