# -*- coding: utf-8 -*-
"""P3-3 讀字工具的單元測試（自造小圖與小 JSON，暫存資料夾）。

    python -I -B test_ocrkit.py

需要 numpy、Pillow；有 cv2 時另測純 Python 版連通元件和 cv2 版結果相同；有 node 時測 analyze.js 的 selftest
（用暫存樣本根）與 manga-compare 的 validateRun 驗骨架寫出的結果檔。
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import make_inputs as M  # noqa: E402
import ocrkit  # noqa: E402
import reffix  # noqa: E402


def blank(w=200, h=200, color=255):
    return np.full((h, w, 3), color, np.uint8)


def draw_text_block(arr, x0, y0, cols=2, rows=4, ch=14, gap=4, color=0):
    """在 arr 上畫「字」：cols 欄 × rows 個 ch×ch 的實心小方塊加一條橫線（模擬字形），回墨跡外框。"""
    for c in range(cols):
        for r in range(rows):
            x = x0 + c * (ch + gap)
            y = y0 + r * (ch + gap)
            arr[y:y + ch, x + 3:x + ch - 3] = color
            arr[y + ch // 2, x:x + ch] = color
    return [x0, y0, x0 + cols * (ch + gap) - gap, y0 + rows * (ch + gap) - gap]


def covers(outer, inner):
    return outer[0] <= inner[0] and outer[1] <= inner[1] and outer[2] >= inner[2] and outer[3] >= inner[3]


class TightenTest(unittest.TestCase):
    def test_white_bg_shrinks_and_keeps_ink(self):
        a = blank()
        ink = draw_text_block(a, 80, 60)
        nb, note = M.tighten_box(a, [40, 20, 170, 180])
        self.assertTrue(note.startswith('tight'), note)
        self.assertTrue(covers(nb, ink), (nb, ink))
        self.assertEqual(nb, [ink[0] - 3, ink[1] - 3, ink[2] + 3, ink[3] + 3])

    def test_dark_bg_white_text(self):
        a = blank(color=0)
        ink = draw_text_block(a, 70, 50, color=255)
        nb, note = M.tighten_box(a, [30, 20, 170, 180])
        self.assertTrue(note.startswith('tight'), note)
        self.assertIn('bg=dark', note)
        self.assertTrue(covers(nb, ink))

    def test_border_line_ignored(self):
        a = blank()
        ink = draw_text_block(a, 80, 60)
        a[20:180, 40:42] = 0          # 框左邊一條貼邊的長線（對話框外框線）
        nb, note = M.tighten_box(a, [40, 20, 170, 180])
        self.assertTrue(note.startswith('tight'), note)
        self.assertGreater(nb[0], 60)  # 沒被那條線撐開
        self.assertTrue(covers(nb, ink))

    def test_char_touching_edge_kept(self):
        """字貼著框邊：那一邊不能往內收（不切字）。"""
        a = blank()
        ink = draw_text_block(a, 40, 60)   # 墨跡從框的左邊緣開始
        nb, note = M.tighten_box(a, [40, 20, 170, 180])
        self.assertEqual(nb[0], 40)
        self.assertTrue(covers(nb, ink))

    def test_uneven_bg_kept(self):
        rng = np.random.default_rng(0)
        a = rng.integers(0, 256, (200, 200, 3), dtype=np.uint8)   # 雜訊底（像壓在畫上的框外字）
        nb, note = M.tighten_box(a, [40, 20, 170, 180])
        self.assertTrue(note.startswith('kept:uneven-bg'), note)
        self.assertEqual(nb, [40, 20, 170, 180])

    def test_no_ink_kept(self):
        nb, note = M.tighten_box(blank(), [40, 20, 170, 180])
        self.assertEqual(note, 'kept:no-ink')
        self.assertEqual(nb, [40, 20, 170, 180])

    def test_tiny_result_kept(self):
        a = blank(400, 400)
        a[200:203, 200:203] = 0   # 一個小點：收完面積不到原框的 10%
        nb, note = M.tighten_box(a, [20, 20, 380, 380])
        self.assertTrue(note.startswith('kept:too-small'), note)
        self.assertEqual(nb, [20, 20, 380, 380])

    def test_small_box_kept(self):
        nb, note = M.tighten_box(blank(), [10, 10, 20, 50])
        self.assertTrue(note.startswith('kept:small'))

    def test_float_box_and_never_grows(self):
        a = blank()
        draw_text_block(a, 60, 40, cols=1, rows=2)
        nb, _ = M.tighten_box(a, [50.4, 30.6, 100.2, 90.9])
        self.assertTrue(covers([50, 30, 101, 91], nb), nb)

    def test_big_corner_blob_dropped_but_chars_kept(self):
        """框角落的大黑塊（對話框外面）不算墨跡；字照留。"""
        a = blank()
        ink = draw_text_block(a, 90, 70, cols=2, rows=3)
        a[20:80, 40:70] = 0           # 左上角貼邊的大塊（比字大 2 倍以上）
        nb, note = M.tighten_box(a, [40, 20, 170, 180])
        self.assertTrue(covers(nb, ink))
        self.assertGreater(nb[0], 70, note)

    def test_column_cut_by_box_edge_not_dropped(self):
        """框邊剛好切過一欄字：貼邊的碎片連成細長條，不能當外框線丟掉（實例：sjp-B-monologue 的 ctd 框）。"""
        a = blank()
        ink = draw_text_block(a, 60, 30, cols=2, rows=4)
        # ink 欄在 x 60–92；下一欄緊鄰（間距 4 px），被框右邊（x=99）切到：框內只剩 3 px 寬的細條
        a[30:150, 96:99] = 0
        a[30:150, 99:110] = 0             # （框外的部分）
        nb, note = M.tighten_box(a, [40, 20, 99, 160])
        self.assertEqual(nb[2], 99, note)    # 右邊維持原邊
        self.assertTrue(covers(nb, ink))
        self.assertLessEqual(nb[1], 30 - 0)  # 上下不能收到細條裡面
        self.assertGreaterEqual(nb[3], 150)

    def test_components_python_matches_cv2(self):
        if M.cv2 is None:
            self.skipTest('沒有 cv2')
        rng = np.random.default_rng(1)
        mask = rng.random((40, 50)) > 0.7
        got_cv = sorted(M.components(mask))
        saved = M.cv2
        try:
            M.cv2 = None
            got_py = sorted(M.components(mask))
        finally:
            M.cv2 = saved
        self.assertEqual(got_cv, got_py)


class MergeTest(unittest.TestCase):
    def test_merge_same_bubble(self):
        blocks = [
            {'id': 1, 'box': [10, 10, 30, 60], 'kind': 'text_bubble', 'score': 0.9},
            {'id': 2, 'box': [35, 12, 55, 58], 'kind': 'text_bubble', 'score': 0.8},
            {'id': 3, 'box': [200, 10, 220, 60], 'kind': 'text_bubble', 'score': 0.7},
            {'id': 4, 'box': [12, 70, 28, 90], 'kind': 'text_free', 'score': 0.6},
        ]
        bubbles = [[0, 0, 70, 100], [190, 0, 240, 80]]
        out, merges = M.merge_blocks(blocks, bubbles)
        self.assertEqual(merges, [[1, 2]])
        self.assertEqual([b['id'] for b in out], [1, 3, 4])
        self.assertEqual(out[0]['box'], [10, 10, 55, 60])
        self.assertEqual(out[0]['score'], 0.9)
        self.assertEqual(out[0]['mergedFrom'], [1, 2])
        self.assertNotIn('mergedFrom', out[1])

    def test_text_free_not_merged(self):
        blocks = [{'id': 1, 'box': [10, 10, 30, 60], 'kind': 'text_free'},
                  {'id': 2, 'box': [35, 12, 55, 58], 'kind': 'text_free'}]
        out, merges = M.merge_blocks(blocks, [[0, 0, 70, 100]])
        self.assertEqual(merges, [])
        self.assertEqual(len(out), 2)

    def test_smallest_bubble_wins(self):
        blocks = [{'id': 1, 'box': [10, 10, 30, 40], 'kind': 'text_bubble'},
                  {'id': 2, 'box': [40, 10, 60, 40], 'kind': 'text_bubble'},
                  {'id': 3, 'box': [110, 10, 130, 40], 'kind': 'text_bubble'}]
        big = [0, 0, 150, 100]          # 兩個泡泡被一個大 bubble 框住
        small_a = [0, 0, 70, 50]
        small_b = [100, 0, 150, 50]
        out, merges = M.merge_blocks(blocks, [big, small_a, small_b])
        self.assertEqual(merges, [[1, 2]])   # 1、2 歸 small_a；3 自己在 small_b，不會被大的併在一起
        self.assertEqual(len(out), 2)

    def test_center_outside_or_mostly_outside_not_assigned(self):
        self.assertIsNone(M.assign_bubble([60, 10, 100, 40], [[0, 0, 70, 50]]))   # 中心 x=80 在外
        # 中心在裡面但自身面積只有一半在裡面（> 0.5 才算）
        self.assertIsNone(M.assign_bubble([40, 10, 100, 40], [[0, 0, 70, 50]]))
        self.assertEqual(M.assign_bubble([10, 10, 30, 40], [[0, 0, 70, 50]]), 0)


class OcrkitTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix='p33-test-'))
        root = self.tmp / 'root'
        (root / 'pages').mkdir(parents=True)
        (root / 'runs' / 'in').mkdir(parents=True)
        im = Image.new('RGBA', (100, 80), (0, 0, 0, 0))   # 透明底 → 要鋪白
        ImageDraw.Draw(im).rectangle([20, 20, 40, 60], fill=(0, 0, 0, 255))
        im.save(root / 'pages' / 'p1.png')
        Image.new('RGB', (50, 50), 'white').save(root / 'pages' / 'p2.png')
        (root / 'pages.json').write_text(json.dumps({'version': 1, 'pages': [
            {'id': 'p1', 'file': 'pages/p1.png', 'w': 100, 'h': 80, 'set': 'a'},
            {'id': 'p2', 'file': 'pages/p2.png', 'w': 50, 'h': 50, 'set': 'b'},
            {'id': 'p3', 'file': 'pages/p3.png', 'w': 50, 'h': 50, 'set': 'b'}]}), encoding='utf-8')
        (root / 'runs' / 'in' / 'p1.json').write_text(json.dumps({'page': 'p1', 'blocks': [
            {'id': 5, 'box': [18.5, 18, 42, 62], 'kind': 'text_bubble', 'score': 0.9, 'dir': 'v'},
            {'id': 6, 'box': [60, 10, 90, 30], 'kind': 'text_free', 'score': 0.5}]}), encoding='utf-8')
        (root / 'runs' / 'in' / 'p2.json').write_text(json.dumps({'page': 'p2', 'blocks': []}), encoding='utf-8')
        self.root = root

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def make_rec(self, batch=True):
        calls = []

        class Rec:
            name = 'fake 1.0'
            model_subdir = 'fake'

            def load(self, device, args):
                calls.append(('load', device, args.pad))

            def read(self, crop, block):
                calls.append(('read', crop.size, block['id']))
                px = crop.convert('L').getpixel((crop.size[0] // 2, crop.size[1] // 2))
                return {'text': f'{block["id"]}:{px}', 'raw': [crop.size[0], crop.size[1]], 'conf': 0.5, 'dir': 'h'}

        if batch:
            def read_batch(self, crops, blocks):
                calls.append(('batch', len(crops)))
                return [self.read(c, b) for c, b in zip(crops, blocks)]
            Rec.read_batch = read_batch
        return Rec, calls

    def run_main(self, Rec, *extra):
        argv = ['--set', str(self.root), '--in-run', 'in', '--run', 'p33-t', '--device', 'cpu', '--only', 'a', *extra]
        return ocrkit.main(Rec, argv=argv)

    def test_writes_result_files(self):
        Rec, calls = self.make_rec()
        self.assertEqual(self.run_main(Rec), 0)
        out = self.root / 'runs' / 'p33-t'
        doc = json.loads((out / 'p1.json').read_text(encoding='utf-8'))
        self.assertEqual(doc['step'], 'ocr')
        self.assertEqual(doc['model'], 'fake 1.0')
        b5, b6 = doc['blocks']
        self.assertEqual((b5['id'], b5['box'], b5['kind'], b5['score'], b5['dir']), (5, [18.5, 18, 42, 62], 'text_bubble', 0.9, 'v'))
        self.assertEqual(b5['text'], '5:0')       # 框中間是黑
        self.assertEqual(b6['text'], '6:255')     # 透明底鋪成白
        self.assertEqual(b5['raw'], [24, 44])     # floor(18.5)=18 … ceil(42)=42 → 24 寬
        self.assertEqual(b5['conf'], 0.5)
        self.assertEqual(b5['modelDir'], 'h')     # 辨識器回的 dir 不蓋掉輸入的 dir
        self.assertNotIn('dir', b6)
        self.assertIn('ms', b5)
        self.assertIn(('batch', 2), calls)
        info = json.loads((out / '_info.json').read_text(encoding='utf-8'))
        for k in ('importMs', 'loadMs', 'firstMs', 'blockMsMedian', 'blockMsP90', 'pageMsMedian', 'pageMsP90', 'cpuCount', 'versions'):
            self.assertIn(k, info)
        self.assertIn('processPeakMiB', info)
        run = json.loads((out / 'run.json').read_text(encoding='utf-8'))
        self.assertEqual(run['device'], 'cpu')
        self.assertIn('msNote', run)

    def test_pad_and_per_block(self):
        Rec, calls = self.make_rec(batch=True)
        self.assertEqual(self.run_main(Rec, '--pad', '3', '--batch', '1'), 0)
        self.assertNotIn(('batch', 2), calls)
        doc = json.loads((self.root / 'runs' / 'p33-t' / 'p1.json').read_text(encoding='utf-8'))
        self.assertEqual(doc['blocks'][0]['raw'], [30, 50])   # 四周各 3 px
        self.assertEqual(doc['blocks'][1]['raw'], [36, 26])   # 右邊夾在圖內：60-3=57 … min(93,100)=93

    def test_run_name_must_start_with_p33(self):
        Rec, _ = self.make_rec()
        with self.assertRaises(SystemExit) as cm:
            ocrkit.main(Rec, argv=['--set', str(self.root), '--in-run', 'in', '--run', 'x-t', '--device', 'cpu'])
        self.assertEqual(cm.exception.code, 2)

    def test_missing_input_and_image_exit_1(self):
        Rec, _ = self.make_rec()
        with self.assertRaises(SystemExit) as cm:
            ocrkit.main(Rec, argv=['--set', str(self.root), '--in-run', 'in', '--run', 'p33-t', '--device', 'cpu'])
        self.assertEqual(cm.exception.code, 1)   # p3 沒有原圖
        self.assertTrue((self.root / 'runs' / 'p33-t' / 'p2.json').is_file())

    def test_output_passes_validate_run(self):
        node = shutil.which('node')
        if not node:
            self.skipTest('沒有 node')
        Rec, _ = self.make_rec()
        self.run_main(Rec)
        score = (HERE.parent / 'manga-compare' / 'score.js').as_posix()
        f = (self.root / 'runs' / 'p33-t' / 'p1.json').as_posix()
        js = (f"const S=require({json.dumps(score)});const d=JSON.parse(require('fs').readFileSync({json.dumps(f)},'utf8'));"
              "const v=S.validateRun(d,{pageId:'p1'});if(!v.ok){console.log(v.errors.join(';'));process.exit(1)}")
        r = subprocess.run([node, '-e', js], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)


class ReffixTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix='p33-reffix-'))
        r = self.tmp / 'root'
        for d in ('pages', 'runs/x', 'out', 'raw', 'ref'):
            (r / d).mkdir(parents=True)
        (r / 'runs' / 'x' / 'keep.json').write_text('{}', encoding='utf-8')
        (r / 'pages' / 'keep.png').write_bytes(b'x')
        (r / 'pages.json').write_text(json.dumps({'version': 1, 'pages': [{'id': 'A', 'file': 'pages/A.png'}]}), encoding='utf-8')
        self.ref = {'page': 'A', 'blocks': [
            {'id': 1, 'box': [0, 0, 5, 5], 'translate': True, 'text': 'あ', 'note': 'boxed 泡'},
            {'id': 2, 'box': [5, 5, 9, 9], 'translate': True, 'text': None, 'note': '手寫', 'kind': 'hand'},
            {'id': 3, 'box': [9, 9, 12, 12], 'translate': True, 'text': 'う', 'dir': 'h', 'note': ''}]}
        (r / 'ref' / 'A.json').write_text(json.dumps(self.ref, ensure_ascii=False), encoding='utf-8')
        self.root = r

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def fix(self, name, blocks):
        d = self.root / 'p33-reffix'
        d.mkdir(exist_ok=True)
        (d / name).write_text(json.dumps({'version': 1, 'by': 't', 'blocks': blocks}, ensure_ascii=False), encoding='utf-8')

    def ref_out(self):
        return json.loads((self.root / 'p33-root' / 'ref' / 'A.json').read_text(encoding='utf-8'))

    def test_no_fixes_copies_ref_and_links(self):
        dest, s = reffix.build(self.root, 'p33-root')
        self.assertEqual(s['applied'], [])
        self.assertEqual(self.ref_out()['blocks'][0]['text'], 'あ')
        for n in reffix.LINKS:
            self.assertTrue(reffix.is_link(dest / n), n)
        self.assertTrue((dest / 'runs' / 'x' / 'keep.json').is_file())

    def test_apply_rules_and_order(self):
        self.fix('a.json', [
            {'page': 'A', 'id': 1, 'was': 'あ', 'text': 'あい', 'changed': True, 'where': 'free'},
            {'page': 'A', 'id': 2, 'was': None, 'text': 'い', 'changed': True, 'dir': 'v', 'where': 'free'},
            {'page': 'A', 'id': 3, 'was': 'う', 'text': 'ignored', 'changed': False, 'dir': 'v'},
            {'page': 'A', 'id': 3, 'was': 'ちがう', 'text': 'x', 'changed': True}])
        self.fix('b.json', [{'page': 'A', 'id': 1, 'was': 'あい', 'text': 'あいう', 'changed': True}])  # 蓋前面的
        dest, s = reffix.build(self.root, 'p33-root')
        b = {x['id']: x for x in self.ref_out()['blocks']}
        self.assertEqual(b[1]['text'], 'あいう')
        self.assertEqual(b[1]['note'], 'boxed 泡')            # 原本開頭就是 boxed → 不加
        self.assertEqual(b[2]['text'], 'い')
        self.assertEqual(b[2]['dir'], 'v')
        self.assertEqual(b[2]['note'], 'free 手寫')
        self.assertEqual(b[3]['text'], 'う')                  # changed:false 不換字
        self.assertEqual(b[3]['dir'], 'h')                    # 原本有 dir 不改
        self.assertEqual(len(s['skipped']), 1)
        self.assertIn('was', s['skipped'][0]['reason'])
        self.assertEqual(len(s['applied']), 4)
        self.assertEqual(len(s['notes']), 1)
        # ref 正本沒被改
        orig = json.loads((self.root / 'ref' / 'A.json').read_text(encoding='utf-8'))
        self.assertEqual(orig, self.ref)

    def test_only_sure_skips_sure_false(self):
        self.fix('a.json', [
            {'page': 'A', 'id': 1, 'was': 'あ', 'text': 'あい', 'changed': True, 'sure': False, 'where': 'free'},
            {'page': 'A', 'id': 2, 'was': None, 'text': 'い', 'changed': True, 'sure': True},
            {'page': 'A', 'id': 3, 'was': 'う', 'text': 'うえ', 'changed': True}])          # 沒有 sure → 當成確定、照套
        self.assertEqual(reffix.main(['build', '--set', str(self.root), '--out', 'p33-root-sure', '--only-sure']), 0)
        dest = self.root / 'p33-root-sure'
        b = {x['id']: x for x in json.loads((dest / 'ref' / 'A.json').read_text(encoding='utf-8'))['blocks']}
        self.assertEqual(b[1]['text'], 'あ')                  # sure:false 整條不套（字與 where 都不動）
        self.assertEqual(b[1]['note'], 'boxed 泡')
        self.assertNotIn('reffix', b[1])
        self.assertEqual(b[2]['text'], 'い')
        self.assertEqual(b[3]['text'], 'うえ')
        s = json.loads((dest / '_reffix.json').read_text(encoding='utf-8'))
        self.assertTrue(s['onlySure'])
        self.assertEqual([(x['page'], x['id']) for x in s['excluded']], [('A', 1)])
        self.assertEqual(s['skipped'], [])
        # 不加 --only-sure 時全套
        _, s2 = reffix.build(self.root, 'p33-root')
        self.assertEqual(self.ref_out()['blocks'][0]['text'], 'あい')
        self.assertEqual(s2['excluded'], [])
        self.assertFalse(s2['onlySure'])

    def test_rebuild_is_safe(self):
        reffix.build(self.root, 'p33-root')
        reffix.build(self.root, 'p33-root')
        # 透過連結看得到的 ROOT 東西都還在
        self.assertTrue((self.root / 'runs' / 'x' / 'keep.json').is_file())
        self.assertTrue((self.root / 'pages' / 'keep.png').is_file())
        self.assertTrue((self.root / 'ref' / 'A.json').is_file())

    def test_refuses_foreign_dir(self):
        (self.root / 'p33-root').mkdir()
        (self.root / 'p33-root' / 'mine.txt').write_text('x', encoding='utf-8')
        with self.assertRaises(reffix.FixError):
            reffix.build(self.root, 'p33-root')
        self.assertTrue((self.root / 'p33-root' / 'mine.txt').is_file())

    def test_refuses_plain_dir_where_link_expected(self):
        dest, _ = reffix.build(self.root, 'p33-root')
        reffix.remove_link(dest / 'runs')
        (dest / 'runs').mkdir()
        (dest / 'runs' / 'stuff.json').write_text('{}', encoding='utf-8')
        with self.assertRaises(reffix.FixError):
            reffix.build(self.root, 'p33-root')
        self.assertTrue((dest / 'runs' / 'stuff.json').is_file())

    def test_bad_name(self):
        with self.assertRaises(reffix.FixError):
            reffix.build(self.root, 'root2')

    def test_ref_dir_no_fixes_and_sub_fixes(self):
        # 寫回後的配置：ref-old\＝寫回前的備份、修正檔搬到 p33-reffix\applied\、p33-reffix\ 底下沒有檔
        shutil.copytree(self.root / 'ref', self.root / 'ref-old')
        (self.root / 'ref-old' / 'README.txt').write_text('x', encoding='utf-8')   # 非 .json 不讀
        d = self.root / 'p33-reffix' / 'applied'
        d.mkdir(parents=True)
        (d / 'a.json').write_text(json.dumps({'version': 1, 'blocks': [
            {'page': 'A', 'id': 1, 'was': 'あ', 'text': 'あい', 'changed': True, 'sure': False}]}, ensure_ascii=False), encoding='utf-8')
        self.assertEqual(reffix.main(['build', '--set', str(self.root), '--out', 'p33-root-orig', '--ref-dir', 'ref-old', '--no-fixes']), 0)
        o = json.loads((self.root / 'p33-root-orig' / 'ref' / 'A.json').read_text(encoding='utf-8'))
        self.assertEqual(o, self.ref)
        s = json.loads((self.root / 'p33-root-orig' / '_reffix.json').read_text(encoding='utf-8'))
        self.assertEqual(s['fixFiles'], [])
        self.assertTrue(s['refDir'].endswith('ref-old'))
        self.assertEqual(reffix.main(['build', '--set', str(self.root), '--out', 'p33-root', '--ref-dir', 'ref-old', '--fixes', str(Path('p33-reffix') / 'applied')]), 0)
        self.assertEqual(self.ref_out()['blocks'][0]['text'], 'あい')
        _, s2 = reffix.build(self.root, 'p33-root', fixes_name=str(Path('p33-reffix') / 'applied'), only_sure=True, ref_dir='ref-old')
        self.assertEqual(self.ref_out()['blocks'][0]['text'], 'あ')
        self.assertEqual(len(s2['excluded']), 1)
        # 預設（ref、p33-reffix\*.json）：applied\ 子資料夾不讀
        _, s3 = reffix.build(self.root, 'p33-root')
        self.assertEqual(s3['fixFiles'], [])
        for bad in (['--ref-dir', '..'], ['--ref-dir', 'p33-root'], ['--ref-dir', 'nope'], ['--fixes', '..\\x']):
            self.assertEqual(reffix.main(['build', '--set', str(self.root), '--out', 'p33-root'] + bad), 1, bad)


class AnalyzeSelftest(unittest.TestCase):
    def test_selftest_on_small_root(self):
        node = shutil.which('node')
        if not node:
            self.skipTest('沒有 node')
        tmp = Path(tempfile.mkdtemp(prefix='p33-an-'))
        try:
            (tmp / 'ref').mkdir()
            (tmp / 'pages.json').write_text(json.dumps({'version': 1, 'pages': [
                {'id': 'A', 'file': 'pages/A.png', 'set': 'new', 'genre': 'shoujo'}]}), encoding='utf-8')
            (tmp / 'ref' / 'A.json').write_text(json.dumps({'page': 'A', 'blocks': [
                {'id': 1, 'box': [0, 0, 10, 40], 'translate': True, 'kind': 'say', 'text': 'あいう…', 'note': 'boxed'},
                {'id': 2, 'box': [20, 0, 30, 40], 'translate': True, 'kind': 'hand', 'text': 'えお', 'note': 'free', 'dir': 'h'},
                {'id': 3, 'box': [40, 0, 50, 40], 'translate': True, 'kind': 'say', 'text': None},
                {'id': 4, 'box': [60, 0, 70, 40], 'translate': False, 'kind': 'sfx', 'text': 'ドン'}]}, ensure_ascii=False), encoding='utf-8')
            r = subprocess.run([node, str(HERE / 'analyze.js'), '--set', str(tmp), '--selftest', '--tmp', str(self_tmp(tmp))],
                               capture_output=True, text=True, encoding='utf-8')
            self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
            self.assertIn('群組 2', r.stdout)
        finally:
            shutil.rmtree(tmp, ignore_errors=True)


def self_tmp(base):
    p = Path(base) / 'work'
    p.mkdir(exist_ok=True)
    return p


if __name__ == '__main__':
    unittest.main(verbosity=1)
