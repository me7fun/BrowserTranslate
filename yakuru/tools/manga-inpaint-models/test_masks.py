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
import common as C  # noqa: E402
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
        self.assertEqual(set(ms), {'box', 'boxpad', 'tight', 'ink', 'ink2', 'ctd'})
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


def halo_text(img, x, y, scale=1.2, thick=3, text='AB', halo=4, halo_val=255):
    """白邊黑字：字的筆畫外擴 halo px 塗白（halo_val），再畫黑字。"""
    m = np.zeros(img.shape[:2], np.uint8)
    cv2.putText(m, text, (x, y), cv2.FONT_HERSHEY_SIMPLEX, scale, 255, thick, cv2.LINE_8)
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * halo + 1, 2 * halo + 1))
    img[cv2.dilate(m, k) > 0] = halo_val
    img[m > 0] = 0


class Ink2Test(unittest.TestCase):
    """ink2：小而完整的元件（標音、一串點）不靠是否貼近大元件都收；白邊要蓋；不吃隔壁框。"""

    def test_ruby_and_dots_far_from_text(self):
        img = page(240, 300, (255, 255, 255))
        draw_text(img, 100, 100)                                   # 主文字（字級約 30）
        cv2.putText(img, 'ab', (205, 72), cv2.FONT_HERSHEY_SIMPLEX, 0.35, (0, 0, 0), 1, cv2.LINE_8)  # 標音：離主文字 > 0.25f
        dots = [(130, 130 + 16 * i) for i in range(4)]              # 刪節號：一串點，最近一點也離主文字 > 0.25f
        for (cx, cy) in dots:
            cv2.circle(img, (cx, cy), 2, (0, 0, 0), -1)
        box = [90, 55, 235, 200]
        f = 30.0
        _, ink, _ = Mk.ink_core(img, box, f)
        core2, ink2, info = Mk.ink2_core(img, box, f)
        ruby = np.zeros(img.shape[:2], bool)
        ruby[60:75, 200:235] = img[60:75, 200:235].max(axis=2) < 128
        self.assertGreater(ruby.sum(), 5)
        self.assertTrue((ink2 >= ruby).all(), '標音沒蓋到')
        for (cx, cy) in dots:
            self.assertTrue(ink2[cy, cx], '刪節號的點 (%d,%d) 沒蓋到' % (cx, cy))
        self.assertFalse(ink[dots[-1][1], dots[-1][0]], '對照：第一輪 ink 收不到最遠的點（這條測試的前提）')
        self.assertGreaterEqual(info['smallAdded'], 4)

    def test_white_halo_covered(self):
        # 白邊比底亮、但沒亮到被當成字（不在 core 裡）：ink2 要靠「併入緊鄰的白邊」蓋到
        img = page(220, 320, (150, 150, 150))
        halo_text(img, 100, 120, halo=8, halo_val=200)   # 白邊 8px，比外擴 r＝max(3, 0.12f)＝4 寬
        box = [92, 85, 200, 132]
        core2, ink2, info = Mk.ink2_core(img, box, 30.0)
        halo = img[..., 0] == 200
        self.assertGreater(halo.sum(), 100)
        self.assertGreater((ink2 & halo).sum() / halo.sum(), 0.97, '白邊沒蓋滿')
        self.assertGreater(info['haloW'], 4)
        far = np.zeros(img.shape[:2], bool)
        far[:40, :] = True
        self.assertFalse((ink2 & far).any())                     # 底（灰）不會整片被當白邊

    def test_white_paper_is_not_halo(self):
        """字周圍本來就是白紙（框外才是網點）時，不把整片白紙當白邊。"""
        img = tone(240, 320)
        img[40:200, 60:260] = 255
        draw_text(img, 100, 130)
        box = [70, 50, 250, 190]
        _, ink2, info = Mk.ink2_core(img, box, 30.0)
        self.assertLess(ink2[50:190, 70:250].mean(), 0.5)
        self.assertEqual(info.get('haloPx', 0), 0)

    def test_not_into_neighbor_box(self):
        img = page(200, 320)
        draw_text(img, 100, 100)
        draw_text(img, 100, 150, text='CD')                       # 隔壁框的字，就在視窗外擴範圍內
        box = [90, 65, 175, 110]
        other = [90, 118, 175, 160]
        forbid = Mk.other_boxes_mask(img.shape, [other], box)
        _, ink2, _ = Mk.ink2_core(img, box, 30.0, forbid)
        self.assertFalse(ink2[118:160, 90:175].any(), '擦進隔壁框')
        _, ink2b, _ = Mk.ink2_core(img, box, 30.0, None)
        self.assertTrue((img[118:160, 90:175].max(axis=2) < 128).any())

    def test_target_masks_has_ink2(self):
        img = page()
        draw_text(img, 100, 110)
        t = {'box': [90, 70, 170, 125], 'font': 30.0, 'id': 1}
        ms, core, ctd_ref, info = Mk.target_masks(img, t, None, [[90, 126, 170, 180]])
        self.assertIn('ink2', ms)
        self.assertIn('ink2', info)
        self.assertFalse(ms['ink2'][126:180, 90:170].any())


class GrayFixTest(unittest.TestCase):
    def test_gray_crop_converted(self):
        img = tone(64, 64)
        hole = np.zeros((64, 64), bool)
        hole[20:40, 20:40] = True
        res = img.copy()
        res[hole] = (180, 120, 90)                                 # 模型補出帶顏色的像素
        out, g = K.gray_fix(img, hole, res)
        self.assertTrue(g)
        self.assertTrue((out[..., 0] == out[..., 1]).all() and (out[..., 1] == out[..., 2]).all())
        self.assertEqual(int(out[30, 30, 0]), int(cv2.cvtColor(np.uint8([[[180, 120, 90]]]), cv2.COLOR_RGB2GRAY)[0, 0]))

    def test_color_crop_untouched(self):
        img = page(64, 64, (200, 120, 60))
        hole = np.zeros((64, 64), bool)
        hole[20:40, 20:40] = True
        res = img.copy()
        out, g = K.gray_fix(img, hole, res)
        self.assertFalse(g)
        self.assertTrue(np.array_equal(out, res))

    def test_jpeg_like_noise_still_gray(self):
        rng = np.random.default_rng(3)
        img = tone(80, 80).astype(np.int16)
        img[..., 0] += rng.integers(-1, 2, (80, 80))               # 少量色雜訊
        img[5, 5] = (40, 200, 220)                                 # 極少數彩色小點
        img = img.clip(0, 255).astype(np.uint8)
        hole = np.zeros((80, 80), bool)
        hole[30:50, 30:50] = True
        self.assertTrue(K.is_gray_crop(img, hole))

    def test_paste_after_gray_fix_keeps_outside(self):
        img = page(100, 100, (120, 120, 120))
        out = img.copy()
        g = np.zeros((100, 100), bool)
        g[40:60, 40:60] = True
        res = np.zeros((100, 100, 3), np.uint8)
        res[:] = (250, 10, 10)
        r2, _ = K.gray_fix(img, g, res)
        K.paste(out, [0, 0, 100, 100], r2, g)
        K.assert_outside_unchanged(img, out, g)


class SmallResidueTest(unittest.TestCase):
    def test_text_pixels_and_residue(self):
        img = page(100, 100)
        img[40:46, 40:60] = 0                                       # 一條字的筆畫
        img[70:72, 70:72] = 0                                       # 一顆 2×2 的點（小於 6px，不算元件）
        ctd = np.zeros((100, 100), bool)
        ctd[38:48, 38:62] = True                                    # ctd 遮罩比筆畫寬（含白底）
        ctd[69:73, 69:73] = True
        t = {'box': [30, 30, 80, 80], 'ref': {'box': [35, 35, 75, 75]}}
        tp = Q.text_pixels(img, ctd, Q.ref_region(t, 100, 100), [255, 255, 255])
        self.assertEqual(int(tp.sum()), 6 * 20 + 4)                 # 白底像素扣掉
        out = img.copy()
        out[40:46, 40:50] = 255                                     # 擦掉一半
        r = Q.small_residue(img, out, tp)
        self.assertEqual(r['sameComps'], 1)                         # 剩半條（60px）＝1 個元件；2×2 點不算
        self.assertAlmostEqual(r['sameFrac'], (60 + 4) / 124.0, places=3)
        out[40:46, 40:60] = 255
        r = Q.small_residue(img, out, tp)
        self.assertEqual(r['sameComps'], 0)

    def test_residue_needs_contrast(self):
        """給了字級：沒變的字像素要在輸出裡和周圍的底不同才算殘留（黑描邊落在黑底上不算）。"""
        img = page(100, 100)
        img[:, 50:] = 0                                             # 右半是黑底
        img[40:46, 30:70] = 20                                      # 一條暗的筆畫，跨過白底和黑底
        tp = np.zeros((100, 100), bool)
        tp[40:46, 30:70] = True
        out = img.copy()
        out[40:46, 30:50] = 255
        out[40:46, 50:70] = 0                                       # 都擦了；右半擦完還是黑（和原圖差 20，算沒變）
        self.assertEqual(Q.small_residue(img, out, tp)['sameComps'], 1)          # 不看周圍：誤算一個殘留
        self.assertEqual(Q.small_residue(img, out, tp, f=20)['sameComps'], 0)    # 看周圍：不算
        out2 = img.copy()
        out2[40:46, 50:70] = 0
        r = Q.small_residue(img, out2, tp, f=20)                    # 左半沒擦（白底上還有字）：算
        self.assertEqual(r['sameComps'], 1)
        self.assertGreaterEqual(r['samePx'], 6 * 10)                 # 貼著黑底那幾px 的周圍算暗的，會少算一點

    def test_text_pixels_polarity(self):
        """ctd 遮罩把白邊一起標進來時：給了「字比底暗」就只算暗的那側，白邊不算字。"""
        img = np.full((60, 60, 3), 200, np.uint8)                   # 灰底
        img[20:40, 20:40] = 255                                     # 白邊
        img[26:34, 26:34] = 0                                       # 黑字
        ctd = np.zeros((60, 60), bool)
        ctd[20:40, 20:40] = True
        t = {'box': [18, 18, 42, 42], 'ref': {'box': [20, 20, 40, 40]}}
        reg = Q.ref_region(t, 60, 60)
        self.assertEqual(int(Q.text_pixels(img, ctd, reg, [200, 200, 200]).sum()), 400)  # 不給方向：白邊和底差 55 也算進來
        self.assertEqual(int(Q.text_pixels(img, ctd, reg, [200, 200, 200], dark=True).sum()), 64)
        self.assertEqual(int(Q.text_pixels(img, ctd, reg, [200, 200, 200], dark=False).sum()), 400 - 64)
        img2 = img.copy()
        img2[20:40, 20:40] = 200                                   # 沒有白邊時兩者相同
        img2[26:34, 26:34] = 0
        self.assertEqual(int(Q.text_pixels(img2, ctd, reg, [200, 200, 200], dark=True).sum()), 64)
        self.assertIsNone(Q.text_dark({'fallback': 'box'}))
        self.assertTrue(Q.text_dark({'ink2': {'textDark': True}}))

    def test_coverage(self):
        """runs json 有 targetKeys／masks 就照它；沒有（第一輪沒重跑的做法）＝只有集合 A、B 與第一輪五種遮罩。"""
        import json
        import tempfile
        ts = [{'key': 'p#1', 'set': 'A'}, {'key': 'p#2', 'set': 'B'}, {'key': 'p#3', 'set': 'C'}]
        with tempfile.TemporaryDirectory() as d:
            os.makedirs(os.path.join(d, 'runs'))
            with open(os.path.join(d, 'runs', 'old-cpu.json'), 'w', encoding='utf-8') as f:
                json.dump({'method': 'old'}, f)
            with open(os.path.join(d, 'runs', 'new-cuda.json'), 'w', encoding='utf-8') as f:
                json.dump({'targetKeys': ['p#1', 'p#3'], 'masks': ['ink2']}, f)
            with open(os.path.join(d, 'runs', 'new-pad-cuda.json'), 'w', encoding='utf-8') as f:
                json.dump({'targetKeys': ['p#2'], 'masks': ['box']}, f)     # 別的做法（new-pad）不能混進 new
            keys, kinds = Q.coverage(d, 'old', ts)
            self.assertEqual(keys, {'p#1', 'p#2'})
            self.assertEqual(kinds, set(C.MASK_KINDS_R1) | {'whole-ink'})
            keys, kinds = Q.coverage(d, 'new', ts)
            self.assertEqual(keys, {'p#1', 'p#3'})
            self.assertEqual(kinds, {'ink2', 'whole-ink'})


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

    def test_bg_class_order(self):
        # 彩度高又偏暗：算彩色（第二輪改，例：深藍帶）
        self.assertEqual(T.bg_class({'ringPx': 100, 'solid': False, 'sat': 160, 'dark': 0.7, 'hf': 4, 'edge': 0.03,
                                     'white': 0.1}), 'color')
        # 白紙上夾著字或線：白底，不是網點
        self.assertEqual(T.bg_class({'ringPx': 100, 'solid': False, 'sat': 5, 'dark': 0.1, 'hf': 12, 'edge': 0.05,
                                     'white': 0.75}), 'white')
        self.assertEqual(T.bg_class({'ringPx': 100, 'solid': False, 'sat': 0, 'dark': 0.05, 'hf': 15, 'edge': 0.1,
                                     'white': 0.2}), 'tone')
        # 實際量：網點模糊後不白，白紙夾線白
        img = tone(200, 300, period=3)
        draw_text(img, 100, 110)
        self.assertLess(T.bg_features(img, [90, 70, 170, 125], 30.0, [])['white'], 0.3)
        img2 = page()
        img2[::24, :] = 0
        draw_text(img2, 100, 110)
        self.assertGreater(T.bg_features(img2, [90, 70, 170, 125], 30.0, [])['white'], 0.6)

    def test_load_set_c(self):
        import json
        import tempfile
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, 'out', T.C.BOXED_OUT, 'ogkalu')
            os.makedirs(p)
            with open(os.path.join(p, 'summary.json'), 'w', encoding='utf-8') as fh:
                json.dump({'blocks': [{'page': 'a', 'boxId': 3, 'status': 'inpaint', 'ref': 1},
                                      {'page': 'a', 'boxId': 4, 'status': 'fill', 'ref': 2}]}, fh)
            got = T.load_set_c(d, 'ogkalu')
            self.assertEqual(list(got), ['a'])
            self.assertEqual(list(got['a']), [3])
            self.assertEqual(T.load_set_c(d, 'ctd'), {})


if __name__ == '__main__':
    unittest.main()
