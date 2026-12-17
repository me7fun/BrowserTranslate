# -*- coding: utf-8 -*-
"""refkit.py 的測試（只用自造小圖與小 JSON，不用真漫畫頁）。

執行：python -I -B test_refkit.py   （或 python -m unittest，在這個資料夾）
需要 Pillow 的測試在沒有 Pillow 時跳過；驗 validateRef 的測試要 node（找不到就跳過）。
"""
import importlib.util
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stdout

HERE = os.path.dirname(os.path.abspath(__file__))
_spec = importlib.util.spec_from_file_location('refkit', os.path.join(HERE, 'refkit.py'))
refkit = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(refkit)

SCORE_JS = os.path.normpath(os.path.join(HERE, '..', 'manga-compare', 'score.js'))
NODE = shutil.which('node')

try:
    import PIL  # noqa: F401
    HAS_PIL = True
except Exception:
    HAS_PIL = False


def cands(*boxes):
    return [{'id': i + 1, 'box': [float(v) for v in b], 'from': ['r']} for i, b in enumerate(boxes)]


# 頁 200×300；四個候選：右上兩塊（1、2 上下相連的同一泡泡）、左上一塊、下面一塊
C4 = cands([150, 10, 180, 60], [150, 62, 180, 100], [20, 20, 50, 90], [80, 200, 120, 280])


def blk(**kw):
    b = {'kind': 'say', 'translate': True, 'text': 'あ'}
    b.update(kw)
    return b


def img_size(path):
    from PIL import Image
    with Image.open(path) as im:
        return im.size


def run_main(args):
    buf = io.StringIO()
    with redirect_stdout(buf):
        code = refkit.main(args)
    return code, buf.getvalue()


def validate_ref_with_node(obj, page_id):
    script = ("const S=require(process.argv[1]);const o=JSON.parse(require('fs').readFileSync(0,'utf8'));"
              "process.stdout.write(JSON.stringify(S.validateRef(o,{pageId:process.argv[2]})));")
    p = subprocess.run([NODE, '-e', script, SCORE_JS, page_id], input=json.dumps(obj, ensure_ascii=False),
                       capture_output=True, text=True, encoding='utf-8', timeout=30)
    if p.returncode != 0:
        raise AssertionError('node 失敗：' + p.stderr)
    return json.loads(p.stdout)


class BuildPageTest(unittest.TestCase):
    def build(self, blocks, drop=None, unsure=None, W=200, H=300, cs=C4, **extra):
        labels = {'page': 'p1', 'blocks': blocks, 'drop': drop or [], 'unsure': unsure or [], 'notes': 'n'}
        labels.update(extra)
        return refkit.build_page('p1', cs, labels, W, H)

    def test_from_union_trim_box_drop(self):
        r = self.build([
            blk(**{'from': [1, 2], 'text': '上下'}),                         # 聯集 [150,10,180,100]
            blk(**{'from': [3], 'trim': [2, 0, -3, -10.4], 'text': '左'}),   # [22,20,47,79.6→80]
            blk(box=[10, 150, 40, 190.6], kind='sfx', translate=False, text=None),
        ], drop=[4])
        self.assertEqual(r['errors'], [])
        ref = r['ref']
        self.assertEqual(ref['page'], 'p1')
        self.assertEqual(ref['source'], 'claude')
        self.assertEqual(ref['notes'], 'n')
        boxes = {b['text']: b['box'] for b in ref['blocks']}
        self.assertEqual(boxes['上下'], [150, 10, 180, 100])
        self.assertEqual(boxes['左'], [22, 20, 47, 80])
        self.assertEqual(boxes[None], [10, 150, 40, 191])
        for b in ref['blocks']:
            self.assertTrue(all(isinstance(v, int) for v in b['box']))
            self.assertEqual(set(b), {'id', 'box', 'kind', 'translate', 'text', 'dir', 'note'})
        # 閱讀順序：上段右到左（上下 → 左），再下段
        self.assertEqual([b['text'] for b in ref['blocks']], ['上下', '左', None])
        self.assertEqual([b['id'] for b in ref['blocks']], [1, 2, 3])
        self.assertEqual(r['stats']['drop'], 1)

    def test_candidate_missing_duplicate_unknown(self):
        r = self.build([blk(**{'from': [1, 2]}), blk(**{'from': [2, 9]})], drop=[1])
        self.assertIsNone(r['ref'])
        msg = '\n'.join(r['errors'])
        self.assertIn('候選沒有列到', msg)
        self.assertIn('3, 4', msg)                       # 3、4 漏列
        self.assertIn('候選 1 出現 2 次', msg)           # 1 在 from 也在 drop
        self.assertIn('候選 2 出現 2 次', msg)
        self.assertIn('不存在的候選編號：9', msg)

    def test_from_and_box_rules(self):
        r = self.build([blk(**{'from': [1], 'box': [0, 0, 5, 5]}), blk(box=[0, 0, 5, 5], trim=[0, 0, 0, 0]),
                        blk(), blk(**{'from': []})], drop=[2, 3, 4])
        msg = '\n'.join(r['errors'])
        self.assertIn('from 和 box 只能給一個', msg)
        self.assertIn('trim 只能配 from', msg)
        self.assertIn('要給 from', msg)
        self.assertIn('非空的候選編號', msg)

    def test_box_checks(self):
        r = self.build([blk(box=[190, 10, 210, 50]), blk(box=[50, 50, 50, 60]),
                        blk(**{'from': [4], 'trim': [0, 0, 0, 30]})], drop=[1, 2, 3])
        msg = '\n'.join(r['errors'])
        self.assertIn('[190, 10, 210, 50] 超出圖（200×300）', msg)
        self.assertIn('右下要大於左上', msg)
        self.assertIn('[80, 200, 120, 310] 超出圖', msg)    # trim 推出圖外

    def test_overlap_only_for_translate_true(self):
        # 兩個該翻塊重疊：交集 10×40＝400，較小塊 30×40＝1200 → 33% > 15%
        r = self.build([blk(box=[0, 0, 30, 40]), blk(box=[20, 0, 60, 40])], drop=[1, 2, 3, 4])
        self.assertTrue(any('重疊 33%' in e for e in r['errors']), r['errors'])
        # 一塊中性：不查
        r = self.build([blk(box=[0, 0, 30, 40]), blk(box=[20, 0, 60, 40], translate=False, kind='sfx')], drop=[1, 2, 3, 4])
        self.assertEqual(r['errors'], [])
        # 小於 15%：交集 4×40＝160／1200＝13% → 不報
        r = self.build([blk(box=[0, 0, 30, 40]), blk(box=[26, 0, 60, 40])], drop=[1, 2, 3, 4])
        self.assertEqual(r['errors'], [])

    def test_field_checks_and_text_cleanup(self):
        r = self.build([blk(**{'from': [1], 'kind': 'bubble'}), blk(**{'from': [2], 'translate': 'yes'}),
                        blk(**{'from': [3], 'dir': 'x'})], drop=[4])
        msg = '\n'.join(r['errors'])
        self.assertIn('kind 只能是', msg)
        self.assertIn('translate 要是 true 或 false', msg)
        self.assertIn('dir 只能是 v 或 h', msg)
        r = self.build([blk(**{'from': [1], 'text': ' あい\nう　え '}), blk(**{'from': [2], 'text': None}),
                        blk(**{'from': [3], 'text': ''}), blk(**{'from': [4], 'translate': False, 'kind': 'sfx', 'text': None, 'trnslate': 1})])
        self.assertEqual(r['errors'], [])
        self.assertEqual(r['ref']['blocks'][0]['text'], 'あいうえ')
        self.assertTrue(any('去掉了空白' in m for m in r['infos']))
        warn = '\n'.join(r['warnings'])
        self.assertIn('blocks[1] 是該翻的塊，但 text 是 null', warn)
        self.assertIn('blocks[2] 是該翻的塊，但 text 是 空字串', warn)
        self.assertNotIn('blocks[3] 是該翻', warn)         # 中性塊 text null 不警告
        self.assertIn('不認得的欄位「trnslate」', warn)

    def test_page_mismatch(self):
        r = refkit.build_page('p1', C4, {'page': 'p2', 'blocks': [], 'drop': [1, 2, 3, 4]}, 200, 300)
        self.assertTrue(any('和檔名的「p1」不同' in e for e in r['errors']))

    def test_unsure_ref_ids(self):
        r = self.build([blk(**{'from': [3]}), blk(**{'from': [1, 2]})], drop=[4],
                       unsure=[{'ids': [1, 4], 'question': '要拆嗎'}, {'ids': [3], 'question': 'q2'}])
        self.assertEqual(r['errors'], [])
        self.assertEqual(r['unsure'], [{'page': 'p1', 'ids': [1, 4], 'refIds': [1], 'question': '要拆嗎'},
                                       {'page': 'p1', 'ids': [3], 'refIds': [2], 'question': 'q2'}])
        r = self.build([blk(**{'from': [1, 2, 3, 4]})], unsure=[{'ids': [7], 'question': 'x'}, {'ids': [1], 'question': ''}])
        msg = '\n'.join(r['errors'])
        self.assertIn('unsure[0].ids 有不存在的候選編號：7', msg)
        self.assertIn('unsure[1].question 要寫問題', msg)

    @unittest.skipUnless(NODE, '找不到 node')
    def test_output_passes_validate_ref(self):
        r = self.build([blk(**{'from': [1, 2], 'dir': 'v'}), blk(**{'from': [3], 'text': None}),
                        blk(box=[10, 150, 40, 190], kind='sfx', translate=False, text='ドン', dir='h', note='擬聲')], drop=[4])
        self.assertEqual(r['errors'], [])
        v = validate_ref_with_node(r['ref'], 'p1')
        self.assertEqual(v, {'ok': True, 'errors': []})


class OrderTest(unittest.TestCase):
    def test_page_order_tiers_then_right_to_left(self):
        bs = [{'n': n, 'box': b} for n, b in [
            ('下右', [150, 200, 170, 260]), ('上左', [10, 10, 30, 80]), ('上右', [160, 20, 180, 60]),
            ('上中', [90, 40, 110, 90]), ('下左', [20, 210, 40, 250])]]
        self.assertEqual([b['n'] for b in refkit.page_order(bs)], ['上右', '上中', '上左', '下右', '下左'])

    def test_same_column_top_to_bottom(self):
        bs = [{'n': n, 'box': b} for n, b in [('下', [100, 60, 120, 100]), ('上', [102, 0, 118, 50])]]
        self.assertEqual([b['n'] for b in refkit.column_order(bs)], ['上', '下'])


class HelperTest(unittest.TestCase):
    def test_auto_step(self):
        self.assertEqual(refkit.auto_step(30), 5)          # 太小：最小的 step
        self.assertEqual(refkit.auto_step(60), 5)
        self.assertEqual(refkit.auto_step(100), 10)
        self.assertEqual(refkit.auto_step(120), 10)
        self.assertEqual(refkit.auto_step(200), 20)
        self.assertEqual(refkit.auto_step(400), 20)
        self.assertEqual(refkit.auto_step(1000), 100)
        self.assertEqual(refkit.auto_step(1826), 100)
        self.assertEqual(refkit.auto_step(2550), 200)
        for span in (60, 100, 120, 200, 400, 1000, 1826, 2550, 4000):
            self.assertTrue(10 <= span / refkit.auto_step(span) <= 20, span)

    def test_cell_scale_and_crop(self):
        self.assertEqual(refkit.crop_region([100, 100, 120, 200], 1000, 1000), [88, 75, 132, 225])   # 寬 20→留 12、高 100→留 25
        self.assertEqual(refkit.crop_region([0, 0, 20, 20], 15, 1000), [0, 0, 15, 32])              # 夾在圖內
        k = refkit.cell_scale(44, 150)
        self.assertAlmostEqual(44 * k, 205.3, places=1)        # 長邊先碰到 700 上限
        self.assertAlmostEqual(150 * k, 700)
        k = refkit.cell_scale(60, 80)
        self.assertAlmostEqual(60 * k, 220)                    # 短邊放大到 220
        k = refkit.cell_scale(1000, 600)
        self.assertAlmostEqual(1000 * k, 700)                  # 大框縮小


class CliBuildTest(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp(prefix='refkit-test-')
        self.set = os.path.join(self.root, 'set')
        self.labels = os.path.join(self.root, 'labels')
        self.out = os.path.join(self.root, 'ref-out')
        os.makedirs(os.path.join(self.set, 'ref-draft', 'd1'))
        os.makedirs(self.labels)
        pages = [{'id': 'a', 'file': 'pages/a.png', 'w': 200, 'h': 300, 'set': 't'},
                 {'id': 'b', 'file': 'pages/b.png', 'w': 200, 'h': 300, 'set': 't'}]
        refkit.write_json(os.path.join(self.set, 'pages.json'), {'version': 1, 'pages': pages})
        for pid in ('a', 'b'):
            refkit.write_json(os.path.join(self.set, 'ref-draft', 'd1', pid + '.json'), {
                'page': pid, 'source': 'draft',
                'blocks': [{'id': c['id'], 'box': c['box'], 'from': ['r'], 'kind': None, 'translate': None, 'text': None} for c in C4]})

    def tearDown(self):
        shutil.rmtree(self.root, ignore_errors=True)

    def write_labels(self, pid, blocks, drop, unsure=None):
        refkit.write_json(os.path.join(self.labels, pid + '.json'),
                          {'page': pid, 'blocks': blocks, 'drop': drop, 'unsure': unsure or [], 'notes': ''})

    def build(self, *extra):
        return run_main(['build', '--set', self.set, '--draft', 'd1', '--labels', self.labels, '--out', self.out, *extra])

    def test_one_bad_page_others_written_and_unsure(self):
        self.write_labels('a', [blk(**{'from': [1, 2]}), blk(**{'from': [3]})], [4], [{'ids': [3], 'question': '這是旁白嗎'}])
        self.write_labels('b', [blk(**{'from': [1, 2]})], [3], [{'ids': [1], 'question': 'qb'}])    # 4 漏列
        code, out = self.build()
        self.assertEqual(code, 1, out)
        self.assertTrue(os.path.isfile(os.path.join(self.out, 'a.json')))
        self.assertFalse(os.path.exists(os.path.join(self.out, 'b.json')))
        self.assertIn('候選沒有列到（要放進某塊的 from 或 drop）：4', out)
        uns = refkit.read_json(os.path.join(self.labels, '_unsure.json'))
        self.assertEqual(uns, [{'page': 'a', 'ids': [3], 'refIds': [2], 'question': '這是旁白嗎'},
                               {'page': 'b', 'ids': [1], 'refIds': None, 'question': 'qb'}])
        # 只重跑 a（--pages）：a 的條目換新，b 的保留
        self.write_labels('a', [blk(**{'from': [1, 2]}), blk(**{'from': [3]})], [4], [{'ids': [1], 'question': '新問題'}])
        code, out = self.build('--pages', 'a', '--force')
        self.assertEqual(code, 0, out)
        uns = refkit.read_json(os.path.join(self.labels, '_unsure.json'))
        self.assertEqual(uns, [{'page': 'a', 'ids': [1], 'refIds': [1], 'question': '新問題'},
                               {'page': 'b', 'ids': [1], 'refIds': None, 'question': 'qb'}])

    def test_no_overwrite_without_force(self):
        self.write_labels('a', [blk(**{'from': [1, 2, 3, 4]})], [])
        code, out = self.build('--pages', 'a')
        self.assertEqual(code, 0, out)
        dst = os.path.join(self.out, 'a.json')
        with open(dst, 'w', encoding='utf-8') as f:
            f.write('{"page":"a","old":true}')
        code, out = self.build('--pages', 'a')
        self.assertEqual(code, 1)
        self.assertIn('已存在（要覆蓋加 --force）', out)
        with open(dst, encoding='utf-8') as f:
            self.assertIn('"old":true', f.read())
        code, out = self.build('--pages', 'a', '--force')
        self.assertEqual(code, 0, out)
        self.assertEqual(refkit.read_json(dst)['blocks'][0]['box'], [20, 10, 180, 280])

    def test_default_out_is_set_ref_and_source(self):
        self.write_labels('a', [blk(**{'from': [1, 2, 3, 4]})], [])
        code, out = run_main(['build', '--set', self.set, '--draft', 'd1', '--labels', self.labels, '--source', 'human'])
        self.assertEqual(code, 0, out)
        self.assertEqual(refkit.read_json(os.path.join(self.set, 'ref', 'a.json'))['source'], 'human')

    def test_arg_errors(self):
        self.assertEqual(run_main(['build', '--set', self.set, '--draft', 'd1', '--labels', self.labels, '--source', 'draft'])[0], 2)
        self.assertEqual(run_main(['build', '--set', self.set, '--draft', '../x', '--labels', self.labels])[0], 2)
        self.assertEqual(run_main(['build', '--set', self.set, '--draft', 'd1', '--labels', os.path.join(self.root, 'nope')])[0], 2)
        self.assertEqual(run_main([])[0], 2)

    def test_missing_draft_or_page(self):
        self.write_labels('zz', [], [])
        code, out = self.build('--pages', 'zz')
        self.assertEqual(code, 1)
        self.assertIn('pages.json 裡沒有這一頁', out)

    @unittest.skipUnless(NODE, '找不到 node')
    def test_cli_output_passes_validate_ref(self):
        self.write_labels('a', [blk(**{'from': [1, 2], 'text': 'あ い'}), blk(**{'from': [3], 'translate': False, 'kind': 'sign', 'text': None})], [4])
        code, out = self.build()
        self.assertEqual(code, 0, out)
        ref = refkit.read_json(os.path.join(self.out, 'a.json'))
        self.assertEqual(validate_ref_with_node(ref, 'a'), {'ok': True, 'errors': []})


@unittest.skipUnless(HAS_PIL, '沒有 Pillow')
class ImageCmdTest(unittest.TestCase):
    def setUp(self):
        from PIL import Image, ImageDraw
        self.root = tempfile.mkdtemp(prefix='refkit-img-')
        self.set = os.path.join(self.root, 'set')
        os.makedirs(os.path.join(self.set, 'pages'))
        os.makedirs(os.path.join(self.set, 'ref-draft', 'd1'))
        # 小圖 400×300，70 個候選（每格 20×30 的小框）；大圖 3000×2000，2 個候選（一個很大）
        im = Image.new('RGB', (400, 300), (255, 255, 255))
        d = ImageDraw.Draw(im)
        boxes = []
        for i in range(70):
            x, y = 10 + (i % 10) * 38, 10 + (i // 10) * 40
            d.rectangle([x + 4, y + 4, x + 14, y + 24], fill=(0, 0, 0))
            boxes.append([x, y, x + 20, y + 30])
        im.save(os.path.join(self.set, 'pages', 'small.png'))
        Image.new('RGB', (3000, 2000), (230, 230, 230)).save(os.path.join(self.set, 'pages', 'big.png'))
        pages = [{'id': 'small', 'file': 'pages/small.png', 'w': 400, 'h': 300, 'set': 't'},
                 {'id': 'big', 'file': 'pages/big.png', 'w': 3000, 'h': 2000, 'set': 'u'}]
        refkit.write_json(os.path.join(self.set, 'pages.json'), {'version': 1, 'pages': pages})
        refkit.write_json(os.path.join(self.set, 'ref-draft', 'd1', 'small.json'),
                          {'page': 'small', 'blocks': [{'id': i + 1, 'box': b, 'from': ['r1', 'r2']} for i, b in enumerate(boxes)]})
        refkit.write_json(os.path.join(self.set, 'ref-draft', 'd1', 'big.json'),
                          {'page': 'big', 'blocks': [{'id': 1, 'box': [100, 100, 2900, 1900], 'from': ['r1']},
                                                     {'id': 2, 'box': [10, 10, 20, 1990], 'from': ['r2']}]})
        self.out = os.path.join(self.root, 'out')

    def tearDown(self):
        shutil.rmtree(self.root, ignore_errors=True)

    def test_sheets_many_candidates_and_limits(self):
        code, out = run_main(['sheets', '--set', self.set, '--draft', 'd1', '--out', self.out])
        self.assertEqual(code, 0, out)
        sdir = os.path.join(self.out, 'small')
        crops = sorted(f for f in os.listdir(sdir) if f.startswith('crops-'))
        self.assertGreaterEqual(len(crops), 2)                       # 70 格放不進一張
        for f in crops:
            w, h = img_size(os.path.join(sdir, f))
            self.assertLessEqual(w, 1500)
            self.assertLessEqual(h, 1500)
        self.assertEqual(img_size(os.path.join(sdir, 'page.jpg')), (400, 300))   # 小圖不放大
        with open(os.path.join(sdir, 'info.txt'), encoding='utf-8') as f:
            info = f.read().splitlines()
        self.assertEqual(info[0], '頁 id：small')
        self.assertIn('400×300', info[1])
        self.assertIn('1\t[10, 10, 30, 40]\t20×30\tr1,r2', info)
        self.assertEqual(sum(1 for line in info if '\t' in line and line[0].isdigit()), 70)
        big = img_size(os.path.join(self.out, 'big', 'page.jpg'))
        self.assertEqual(max(big), 1600)
        for f in os.listdir(os.path.join(self.out, 'big')):
            if f.startswith('crops-'):
                w, h = img_size(os.path.join(self.out, 'big', f))
                self.assertLessEqual(max(w, h), 1500)

    def test_sheets_filters(self):
        code, out = run_main(['sheets', '--set', self.set, '--draft', 'd1', '--out', self.out, '--only', 'u'])
        self.assertEqual(code, 0, out)
        self.assertEqual(sorted(os.listdir(self.out)), ['big'])
        self.assertEqual(run_main(['sheets', '--set', self.set, '--draft', 'd1', '--out', self.out, '--pages', 'nope'])[0], 2)

    def test_grid_region_and_full(self):
        dst = os.path.join(self.out, 'g.jpg')
        code, out = run_main(['grid', '--set', self.set, '--page', 'small', '--box', '10,10,110,60', '--draft', 'd1', '--out', dst])
        self.assertEqual(code, 0, out)
        self.assertIn('格線每 10 px', out)
        w, h = img_size(dst)
        self.assertGreater(w, 1400)                                    # 區域長邊放大到 1400，再加兩側刻度
        self.assertLess(w, 1600)
        code, out = run_main(['grid', '--set', self.set, '--page', 'big', '--out', dst])
        self.assertEqual(code, 0, out)
        self.assertIn('格線每 200 px', out)
        self.assertEqual(run_main(['grid', '--set', self.set, '--page', 'small', '--box', '500,500,600,600', '--out', dst])[0], 2)


if __name__ == '__main__':
    unittest.main(verbosity=1)
