'use strict';
// render/manga_render.py：漫畫頁譯圖（plans/yakuru-manga-two-stage.md 第 2 階段）。全部是真 Python，本機有 venv 才跑。
//   像素檢查直接呼叫模組裡「編碼前」的 draw()（臨時腳本用 importlib 從檔案路徑載入，像第 1 階段那樣），不拿壓縮後的圖比；
//   協定另外照正式啟動方式（python -I -B、cwd 在暫存資料夾、stdin 一行 JSON、stdout 最後一行 JSON）跑。
//   測試圖：第 1 階段的合成漫畫樣式圖 test/fixtures/manga-*.png。找不到畫字用的字型（Windows 的微軟正黑體）就跳過。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const ir = require('../image-render');
const { parseImageHeader } = require('../image-fetch');

// IMT_TEST_PYTHON：測試專用，指定要用哪個 python.exe；沒設就用預設位置（同 image-render.test.js）
const VENV = process.env.IMT_TEST_PYTHON || ir.defaultInterpreterPath(process.env);
const HAS_VENV = !!VENV && fs.existsSync(VENV);
const SKIP = !HAS_VENV && '本機沒有 venv';
const ROOT = path.join(__dirname, '..');
const SCRIPT = path.join(ROOT, 'render', 'manga_render.py');
const FIXDIR = path.join(__dirname, 'fixtures');
const FIX = (n) => fs.readFileSync(path.join(FIXDIR, n));

let tmp;
test.before(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-manga-render-')); });
test.after(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

function runPy(args, input, { timeout = 120000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(VENV, ['-I', '-B', ...args], { cwd: tmp, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    const out = [];
    const err = [];
    const timer = setTimeout(() => { child.kill(); reject(new Error('python 逾時')); }, timeout);
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => err.push(d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      const stdout = Buffer.concat(out).toString('utf8');
      const lines = stdout.split('\n').filter((l) => l.trim() !== '');
      let last = null;
      try { last = lines.length ? JSON.parse(lines[lines.length - 1]) : null; } catch { last = null; }
      resolve({ code, stdout, stderr: Buffer.concat(err).toString('utf8'), last, lines });
    });
    child.stdin.end(input);
  });
}

function renderBuf(buf, over = {}) {
  let hdr = null;
  try { hdr = parseImageHeader(buf); } catch { hdr = null; }
  const req = { imageBase64: buf.toString('base64'), mediaType: hdr && hdr.mediaType, width: hdr && hdr.width, height: hdr && hdr.height,
    targetLang: 'zh-TW', items: [], ...over };
  return runPy([SCRIPT], JSON.stringify(req) + '\n');
}

// 臨時腳本：importlib 載入 manga_render，對一張圖跑偵測＋draw()，在 Python 裡做逐像素檢查，回結果。
//   items 的產生方式（job.plan）：每個偵測到的 id 給一段中文（長度約等於原字數）；skip 裡的 id 不給；long 裡的 id 給一段放不下的長文。
const HELPER = `
import importlib.util, json, sys
import numpy as np
from PIL import Image
job = json.loads(sys.stdin.readline())
spec = importlib.util.spec_from_file_location('manga_render', job['module'])
mr = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mr)
if mr.font_paths('zh-TW', '中')[0] is None:
    print(json.dumps({'ok': True, 'nofont': True}))
    sys.exit(0)
TXT = '今天先回去吧，等等我馬上就來。那天晚上發生的事真的很奇怪，這樣真的好嗎？咦，到底是誰在那裡呢。'


def runs(flags, gap):
    idx = np.flatnonzero(np.diff(np.concatenate([[0], flags.astype(np.int8), [0]])))
    out = []
    for k in range(0, len(idx), 2):
        a, b = int(idx[k]), int(idx[k + 1])
        if out and a - out[-1][1] < gap:
            out[-1][1] = b
        else:
            out.append([a, b])
    return out


def heights(mask, f):
    # 直書的逐字字形高：先切欄（左右間隔 ≥ 0.3f 才算兩欄），每欄只看左邊 f 寬（避開右邊的注音），
    #   上下有空白列就切開；段高在 0.5f–1.3f 的算一個字（注音、濁點、拆開的筆畫比這小）
    hs = []
    for a, b in runs(mask.any(axis=0), max(2, int(0.3 * f))):
        for y1, y2 in runs(mask[:, a:a + max(1, min(b - a, int(round(f))))].any(axis=1), 1):
            if 0.5 * f <= y2 - y1 <= 1.3 * f:
                hs.append(y2 - y1)
    return hs


res = []
for job1 in job['files']:
    im = Image.open(job1['path'])
    im.load()
    work = mr.detector().to_rgb_array(im)
    det = mr.detect_for_render(work)
    items, k = [], 0
    for r in det['regions']:
        if r['id'] in job1.get('skip', []):
            continue
        if r['id'] in job1.get('long', []):
            items.append({'id': r['id'], 'dst': TXT * 6})
            continue
        if str(r['id']) in job1.get('texts', {}):
            items.append({'id': r['id'], 'dst': job1['texts'][str(r['id'])]})
            continue
        if job1.get('skipOthers'):
            continue
        n = max(2, int(round(r['chars'])))
        while TXT[k % len(TXT)] in mr.NO_START:
            k += 1
        items.append({'id': r['id'], 'dst': (TXT * 3)[k % len(TXT):k % len(TXT) + n]})
        k += n
    items += [{'id': i, 'dst': '不存在'} for i in job1.get('ghost', [])]
    out, touched, info, stats = mr.draw(work, det, items, job1.get('lang', 'zh-TW'))
    out2, _, info2, stats2 = mr.draw(work, det, items, job1.get('lang', 'zh-TW'))
    H, W = work.shape[:2]
    changed = (out != work).any(axis=2)
    gray0 = np.asarray(Image.fromarray(work).convert('L'), np.int16)
    gray1 = np.asarray(Image.fromarray(out).convert('L'), np.int16)
    regs = {r['id']: r for r in det['regions']}
    def full(r):
        m = np.zeros((H, W), bool)
        ib = r['innerBox']
        m[ib[1]:ib[3], ib[0]:ib[2]] = r['inner']
        return m
    allowed = np.zeros((H, W), bool)
    per = []
    for q in info:
        r = regs.get(q['id'])
        rec = {'id': q['id'], 'status': q['status']}
        if r is not None:
            rec.update(box=r['box'], dir=r['dir'], kind=r['kind'])
            m = full(r)
            rec['innerChanged'] = int((changed & m).sum())
            if q['status'] == 'drawn':
                allowed |= m
                x1, y1, x2, y2 = q['rect']
                s = q['size']
                rect = np.zeros((H, W), bool)
                rect[max(0, y1 - 3):y2 + 3, max(0, x1 - 3):x2 + 3] = True
                newdark = m & (gray1 < 100) & ~(gray0 < 100)
                bx1, by1, bx2, by2 = r['box']
                inkbox = np.zeros((H, W), bool)
                inkbox[by1:by2, bx1:bx2] = gray0[by1:by2, bx1:bx2] < 140
                left = inkbox & ~rect
                oh = heights(inkbox[by1:by2, bx1:bx2], mr.glyph_px(gray0 < 140, r))
                dh = heights((gray1 < 140)[y1:y2, x1:x2], s)
                rec.update(origH=float(np.percentile(oh, 90)) if oh else None, nOrig=len(oh),
                           drawnH=float(np.percentile(dh, 90)) if dh else None, nDrawn=len(dh))
                rec.update(mode=q['mode'], size=s, orig=q['orig'], lines=q['lines'], rect=q['rect'],
                           newDark=int(newdark.sum()), newDarkInRect=int((newdark & rect).sum()),
                           origInkOutsideRect=int(left.sum()), erasedOutsideRect=int((left & (gray1 > 200)).sum()),
                           rectInInner=bool(m[y1:y2, x1:x2].all()))
        per.append(rec)
    keepboxes = [{'id': r['id'], 'box': r['box']} for r in det['regions'] if r['id'] not in [q['id'] for q in info if q['status'] == 'drawn']]
    keepboxes += [{'id': None, 'box': s['box']} for s in det['sfx']]
    for kb in keepboxes:
        x1, y1, x2, y2 = kb['box']
        kb['changed'] = int(changed[y1:y2, x1:x2].sum())
    checks = [int(changed[b[1]:b[3], b[0]:b[2]].sum()) for b in job1.get('check', [])]
    res.append({'name': job1['name'], 'size': [W, H], 'outSize': [out.shape[1], out.shape[0]],
                'outsideChanged': int((changed & ~allowed).sum()), 'touchedOutside': int((touched & ~allowed).sum()),
                'untouchedButChanged': int((changed & ~touched).sum()),
                'items': [i['dst'] for i in items], 'info': per, 'stats': stats, 'keep': keepboxes, 'checks': checks,
                'cut': det.get('cut'), 'same': bool(out.tobytes() == out2.tobytes() and info == info2 and stats == stats2)})
cells = {}
fsx = mr.FontSet(mr.font_paths('zh-TW', '中')[0], True)
for t in job.get('cells', []):
    cs = mr.v_cells(t, fsx)
    us = mr.units_of(cs)
    cells[t] = {'cells': [[c['k'], c['t']] for c in cs], 'units': [''.join(c['t'] for c in u) for u in us]}
print(json.dumps({'ok': True, 'results': res, 'cells': cells}, ensure_ascii=False))
`;

async function drawFiles(files, extra = {}) {
  const helper = path.join(tmp, 'load_manga_render.py');
  fs.writeFileSync(helper, HELPER);
  const r = await runPy([helper], JSON.stringify({ module: SCRIPT, files, ...extra }) + '\n', { timeout: 300000 });
  assert.equal(r.code, 0, r.stderr.slice(-800));
  assert.equal(r.lines.length, 1, '模組匯入與 draw() 不印任何東西：stdout 只有臨時腳本自己印的一行');
  assert.equal(r.last.ok, true);
  return r.last;
}

const fx = (n) => path.join(FIXDIR, `manga-${n}.png`);
const inter = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));

test('合成漫畫頁（page、single、small）每塊都畫：尺寸不變、泡內遮罩以外一個像素都不變、泡裡有新的深色筆畫、原字（字塊外的部分）九成以上變回底色、字塊整塊在泡內、直書照直書；同輸入兩次結果相同', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await drawFiles(['page', 'single', 'small'].map((n) => ({ name: n, path: fx(n) })));
  if (o.nofont) { t.skip('找不到畫字用的字型'); return; }
  for (const r of o.results) {
    assert.deepEqual(r.outSize, r.size, `${r.name} 尺寸不變`);
    assert.equal(r.outsideChanged, 0, `${r.name} 泡內遮罩以外改到的像素`);
    assert.equal(r.touchedOutside, 0, `${r.name} touched 只在泡內遮罩裡`);
    assert.equal(r.untouchedButChanged, 0, `${r.name} 改過的像素都記在 touched`);
    assert.ok(r.same, `${r.name} 同輸入兩次 draw() 結果相同`);
    assert.ok(r.info.length > 0);
    assert.equal(r.stats.drawn, r.info.length, `${r.name} 全部畫上：${JSON.stringify(r.stats)}`);
    assert.equal(r.stats.missed, 0);
    assert.equal(r.stats.detector, 'detect-v1');
    for (const q of r.info) {
      const label = `${r.name} #${q.id}`;
      assert.equal(q.status, 'drawn', label);
      assert.ok(q.newDark > 20 && q.newDarkInRect === q.newDark, `${label} 新的深色筆畫都在字塊裡：${q.newDark}/${q.newDarkInRect}`);
      if (q.origInkOutsideRect > 20) assert.ok(q.erasedOutsideRect >= 0.9 * q.origInkOutsideRect, `${label} 原字擦掉 ${q.erasedOutsideRect}/${q.origInkOutsideRect}`);
      assert.ok(q.rectInInner, `${label} 字塊 ${q.rect} 整塊在泡內遮罩裡`);
      assert.equal(q.mode, q.dir, `${label} 直書的泡照直書畫、橫書的照橫書`);
      assert.ok(q.size <= q.orig && q.size >= 10, `${label} 字級 ${q.size}（原字 ${q.orig}）`);
    }
    t.diagnostic(`${r.name}: ${JSON.stringify(r.stats)} sizes=${r.info.map((q) => `${q.size}/${q.orig}`).join(',')}`);
  }
});

test('直書的排版資訊：每欄的字照順序接起來就是譯文（標點換成直式）、欄首沒有標點、各欄長度差不超過 2 字；原字級放得下就不縮', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await drawFiles([{ name: 'page', path: fx('page') }]);
  if (o.nofont) { t.skip('找不到畫字用的字型'); return; }
  const r = o.results[0];
  const V = { '，': '︐', '。': '︒', '、': '︑', '？': '？' };
  r.info.forEach((q, k) => {
    const want = [...r.items[k]].map((c) => V[c] || c).join('');
    assert.equal(q.lines.join(''), want, `#${q.id} 欄的內容`);
    for (const line of q.lines) assert.ok(!/^[︐︒︑？！]/.test(line), `#${q.id} 欄首是標點：${JSON.stringify(q.lines)}`);
    const lens = q.lines.map((l) => [...l].length);
    assert.ok(Math.max(...lens) - Math.min(...lens) <= 2, `#${q.id} 各欄長度 ${lens}`);
  });
  assert.ok(r.stats.shrunk <= 1, `原字級放得下就不縮：${JSON.stringify(r.stats)}`);
});

test('直書的格：「!?」「!!」兩個一組橫排在一格、單一個「！」直立；刪節號／破折號換直式而且兩個一組不拆；開頭括號黏到下一個字；兩位數字併一格、英文字轉向', { skip: SKIP }, async (t) => {
  const o = await drawFiles([], { cells: ['你說什麼？！我才不要……這樣，「等一下」——好！', '第12話OK嗎!!!'] });
  if (o.nofont) { t.skip('找不到畫字用的字型'); return; }
  const a = o.cells['你說什麼？！我才不要……這樣，「等一下」——好！'];
  assert.deepEqual(a.cells.filter((c) => c[0] === 'tcy'), [['tcy', '?!']]);
  assert.deepEqual(a.cells.filter((c) => c[1] === '︙').length, 2);
  assert.ok(a.units.includes('麼?!'), `「?!」黏在前一個字：${a.units}`);
  assert.ok(a.units.includes('要︙︙'), `刪節號兩個一組黏在前一個字：${a.units}`);
  assert.ok(a.units.includes('樣︐'), `逗號黏在前一個字：${a.units}`);
  assert.ok(a.units.includes('﹁等'), `開頭括號黏到下一個字：${a.units}`);
  assert.ok(a.units.includes('下﹂'), `收尾括號黏在前一個字：${a.units}`);
  assert.ok(a.units.includes('︱︱'), `破折號兩個一組：${a.units}`);
  assert.deepEqual(a.cells[a.cells.length - 1], ['ch', '！'], '單一個驚嘆號直立');
  const b = o.cells['第12話OK嗎!!!'];
  assert.deepEqual(b.cells, [['ch', '第'], ['tcy', '12'], ['ch', '話'], ['rot', 'OK'], ['ch', '嗎'], ['tcy', '!!'], ['ch', '！']]);
});

test('放不下（譯文長到最小字級仍放不下）→ 那一塊不擦不寫、算 missed，泡內遮罩一個像素都不變；別塊照畫', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await drawFiles([{ name: 'page', path: fx('page'), long: [6] }]);
  if (o.nofont) { t.skip('找不到畫字用的字型'); return; }
  const r = o.results[0];
  const q = r.info.find((x) => x.id === 6);
  assert.equal(q.status, 'tooLong');
  assert.equal(q.innerChanged, 0, '放不下的泡一個像素都沒改');
  assert.equal(r.stats.tooLong, 1);
  assert.equal(r.stats.missed, 1);
  assert.equal(r.stats.drawn, r.info.length - 1);
  assert.equal(r.outsideChanged, 0);
});

test('items 沒列的 id、擬聲大字完全不變；items 裡偵測不到的 id 算 missed（unmatched）', { skip: SKIP, timeout: 300000 }, async (t) => {
  // 擬聲大字（「ドカン」）：偵測根本不標號（不在 regions）；用產生測試圖時的真值範圍檢查
  const truth = JSON.parse(FIX('manga-page.truth.json').toString('utf8'));
  const o = await drawFiles([{ name: 'page', path: fx('page'), skip: [1, 3], ghost: [99], check: truth.sfx.map((s) => s.box) }]);
  if (o.nofont) { t.skip('找不到畫字用的字型'); return; }
  const r = o.results[0];
  const kept = r.keep.filter((k) => k.id === 1 || k.id === 3);
  assert.equal(kept.length, 2);
  for (const k of kept) assert.equal(k.changed, 0, `#${k.id} 沒列在 items：字區一個像素都不動`);
  assert.ok(truth.sfx.length >= 1, '合成頁有擬聲大字');
  r.checks.forEach((n, i) => assert.equal(n, 0, `擬聲 ${truth.sfx[i].box} 不動`));
  for (const k of r.keep.filter((x) => x.id === null)) assert.equal(k.changed, 0, `判成擬聲的 ${k.box} 不動`);
  assert.equal(r.stats.unmatched, 1);
  assert.equal(r.stats.missed, 1);
  assert.equal(r.info.find((x) => x.id === 99).status, 'unmatched');
  assert.equal(r.outsideChanged, 0);
});

test('跨頁：中縫兩邊的泡都畫上、字塊都不跨過中縫', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await drawFiles([{ name: 'spread', path: fx('spread') }]);
  if (o.nofont) { t.skip('找不到畫字用的字型'); return; }
  const r = o.results[0];
  const truth = JSON.parse(FIX('manga-spread.truth.json').toString('utf8'));
  const [g1, g2] = truth.gutter;
  const drawn = r.info.filter((q) => q.status === 'drawn');
  assert.equal(drawn.length, r.info.length);
  assert.ok(drawn.some((q) => q.rect[0] >= g2), '右頁有畫');
  assert.ok(drawn.some((q) => q.rect[2] <= g1), '左頁有畫');
  for (const q of drawn) assert.ok(q.rect[2] <= g1 || q.rect[0] >= g2, `#${q.id} 字塊 ${q.rect} 沒跨過中縫`);
  assert.equal(r.outsideChanged, 0);
  for (const s of truth.sfx) for (const q of drawn) assert.equal(inter(q.rect, s.box), 0, '字塊不蓋到擬聲');
});

test('目標語不是中日文：直書的泡改橫書畫（英文不直排）', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await drawFiles([{ name: 'page', path: fx('page'), lang: 'en' }]);
  if (o.nofont) { t.skip('找不到畫字用的字型'); return; }
  const r = o.results[0];
  for (const q of r.info.filter((x) => x.status === 'drawn')) assert.equal(q.mode, 'h', `#${q.id}`);
  assert.equal(r.stats.vertical, 0);
  assert.equal(r.outsideChanged, 0);
});

test('正式啟動方式（python -I -B、cwd 在暫存資料夾、stdin 一行 JSON、stdout 最後一行）：ok、PNG 進 PNG 出、尺寸不變、stats 的鍵；同輸入兩次輸出位元組相同', { skip: SKIP, timeout: 300000 }, async () => {
  const buf = FIX('manga-page.png');
  const items = [{ id: 1, dst: '今天先回去吧' }, { id: 2, dst: '等等我' }, { id: 4, dst: '那天晚上' }, { id: 5, dst: '這樣真的好嗎？' }];
  const a = await renderBuf(buf, { items });
  assert.equal(a.code, 0, a.stderr.slice(-500));
  assert.equal(a.lines.length, 1, 'stdout 只有一行');
  assert.ok(/^[\x20-\x7e\n]*$/.test(a.stdout), 'stdout 只有 ASCII');
  const o = a.last;
  assert.equal(o.ok, true, JSON.stringify(o).slice(0, 300));
  assert.deepEqual(Object.keys(o).sort(), ['base64', 'height', 'mediaType', 'ok', 'stats', 'width']);
  assert.equal(o.mediaType, 'image/png');
  assert.deepEqual([o.width, o.height], [760, 1100]);
  const h = parseImageHeader(Buffer.from(o.base64, 'base64'));
  assert.deepEqual([h.mediaType, h.width, h.height], ['image/png', 760, 1100]);
  for (const k of ['drawn', 'missed', 'vertical', 'shrunk', 'unmatched', 'tooLong', 'unrenderable', 'items', 'regions', 'free']) assert.ok(Number.isInteger(o.stats[k]) && o.stats[k] >= 0, `stats.${k}`);
  assert.equal(o.stats.detector, 'detect-v1');
  assert.equal(o.stats.drawn, 4);
  assert.equal(o.stats.items, 4);
  const b = await renderBuf(buf, { items });
  assert.equal(b.last.base64, o.base64, '同輸入兩次輸出位元組相同');
});

// 帶透明的 PNG：頁面外圍 25px 是透明的（底下的顏色是洋紅）。偵測照合成白底看（編號和偵測行程一致），
//   輸出仍是 RGBA PNG：沒改到的像素 RGB 與 alpha 都和原圖一樣（透明的外圍照舊透明、洋紅照舊在），改過的像素不透明。
const ALPHA_CHECK = `
import base64, importlib.util, io, json, sys
import numpy as np
from PIL import Image
job = json.loads(sys.stdin.readline())
spec = importlib.util.spec_from_file_location('manga_render', job['module'])
mr = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mr)
g = np.array(Image.open(job['src']).convert('L'))
H, W = g.shape
m = np.zeros((H, W), bool)
m[:25, :] = m[-25:, :] = True
m[:, :25] = m[:, -25:] = True
rgb = np.dstack([g, g, g])
rgb[m] = (255, 0, 255)
a = np.dstack([rgb, np.where(m, 0, 255).astype(np.uint8)])
buf = io.BytesIO()
Image.fromarray(a, 'RGBA').save(buf, format='PNG')
src = buf.getvalue()
req = {'imageBase64': base64.b64encode(src).decode('ascii'), 'mediaType': 'image/png', 'width': W, 'height': H,
       'targetLang': 'zh-TW', 'items': [{'id': 1, 'dst': '今天先回去吧'}, {'id': 5, 'dst': '這樣真的好嗎'}]}
o = mr.render(req)
out = np.array(Image.open(io.BytesIO(base64.b64decode(o['base64']))))
changed = (out != a).any(axis=2)
print(json.dumps({'ok': o['ok'], 'mediaType': o['mediaType'], 'shape': list(out.shape), 'drawn': o['stats']['drawn'],
                  'changed': int(changed.sum()), 'changedInBorder': int((changed & m).sum()),
                  'changedNotOpaque': int((changed & (out[:, :, 3] != 255)).sum())}))
`;

test('帶透明的 PNG：照合成白底偵測，輸出 RGBA PNG，沒改到的像素（含透明外圍）RGB 與 alpha 原樣、改過的像素不透明', { skip: SKIP, timeout: 300000 }, async (t) => {
  const chk = path.join(tmp, 'alpha_check.py');
  fs.writeFileSync(chk, ALPHA_CHECK);
  const r = await runPy([chk], JSON.stringify({ module: SCRIPT, src: path.join(FIXDIR, 'manga-page.png') }) + '\n');
  assert.equal(r.code, 0, r.stderr.slice(-800));
  const o = r.last;
  if (o.drawn === 0) { t.skip('沒畫上（找不到字型？）'); return; }
  assert.equal(o.ok, true);
  assert.equal(o.mediaType, 'image/png');
  assert.deepEqual(o.shape, [1100, 760, 4]);
  assert.equal(o.drawn, 2);
  assert.ok(o.changed > 100, `有改到像素：${o.changed}`);
  assert.equal(o.changedInBorder, 0, '透明外圍一個像素都沒變');
  assert.equal(o.changedNotOpaque, 0, '改過的像素都不透明');
});

test('(k) 譯文只有看不見的字（只有 U+200B、只有零寬與空白類的字）→ 那一塊不擦不寫、算 missed（unrenderable），泡內一個像素都不變；別塊照畫', { skip: SKIP, timeout: 300000 }, async (t) => {
  // blank\uff1aU+034F\uff08\u7d44\u5b57\u7528\u7684\u770b\u4e0d\u898b\u7684\u8a18\u865f\uff0c\u5b57\u578b\u88e1\u6709\u3001\u756b\u51fa\u4f86\u662f\u7a7a\u767d\uff1b\u4e0d\u5728\u300c\u770b\u4e0d\u898b\u7684\u5b57\u300d\u6e05\u55ae\u88e1\uff09\u2192 \u9760\u300c\u5be6\u969b\u58a8\u6c34\u300d\u6aa2\u67e5\u64cb\u4e0b
  const cases = { zwsp: '\u200b', mixed: '\u200b\u200c\u2060\ufeff\u3000\u00a0\u3164\ufe0f', blank: '\u034f' };
  const o = await drawFiles(Object.entries(cases).map(([name, s]) => ({ name, path: fx('page'), texts: { 1: s } })));
  if (o.nofont) { t.skip('找不到畫字用的字型'); return; }
  for (const r of o.results) {
    const q = r.info.find((x) => x.id === 1);
    assert.equal(q.status, 'unrenderable', `${r.name}：狀態 ${q.status}`);
    assert.equal(q.innerChanged, 0, `${r.name}：那一塊泡內改到的像素`);
    assert.equal(r.stats.unrenderable, 1, `${r.name}：${JSON.stringify(r.stats)}`);
    assert.equal(r.stats.missed, 1);
    assert.equal(r.stats.drawn, r.info.length - 1, `${r.name}：drawn 不算這一塊`);
    assert.equal(r.outsideChanged, 0);
  }
  // 看得見的字夾著零寬字：零寬字不畫（不會變成缺字方框），其他字照畫
  const o2 = await drawFiles([{ name: 'inner', path: fx('page'), texts: { 1: '今天\u200b先回\u2060去吧' } }]);
  const q2 = o2.results[0].info.find((x) => x.id === 1);
  assert.equal(q2.status, 'drawn');
  assert.equal(q2.lines.join(''), '今天先回去吧');
  assert.equal(o2.results[0].stats.missingGlyphs, 0, '零寬字沒有被畫成缺字記號');
});

const ctr = (x) => [(x[0] + x[2]) / 2, (x[1] + x[3]) / 2];

test('(l) 直書的欄長照原字區的高：原字一欄的泡譯成 4 字 → 一欄（不排成 2×2）；原字兩欄、三欄的泡譯文長度相近 → 欄數差不超過 1、欄不比原字區長一格以上；字塊中心離原字區中心不到一格', { skip: SKIP, timeout: 300000 }, async (t) => {
  // manga-page：#3「すぐ行く」一欄 4 字；#4 方框旁白「その夜の／できごと」兩欄；#5「本当に／それで／いいの」三欄
  const texts = { 3: '請多指教', 4: '那晚發生的事', 5: '真的這樣就好嗎' };
  const o = await drawFiles([{ name: 'page', path: fx('page'), texts }]);
  if (o.nofont) { t.skip('找不到畫字用的字型'); return; }
  const r = o.results[0];
  const want = { 3: 1, 4: 2, 5: 3 };
  for (const id of [3, 4, 5]) {
    const q = r.info.find((x) => x.id === id);
    assert.equal(q.status, 'drawn', `#${id}`);
    assert.equal(q.mode, 'v');
    t.diagnostic(`#${id} 欄 ${JSON.stringify(q.lines)} 字塊 ${q.rect} 原字區 ${q.box} 字級 ${q.size}`);
    if (id === 3) assert.equal(q.lines.length, 1, `#3 一欄的泡譯成 4 字：欄 ${JSON.stringify(q.lines)}`);
    else assert.ok(Math.abs(q.lines.length - want[id]) <= 1, `#${id} 原字 ${want[id]} 欄：欄 ${JSON.stringify(q.lines)}`);
    assert.ok(q.rect[3] - q.rect[1] <= q.box[3] - q.box[1] + q.size, `#${id} 欄長 ${q.rect[3] - q.rect[1]} 比原字區高 ${q.box[3] - q.box[1]} 長了一格以上`);
    const [ax, ay] = ctr(q.rect);
    const [bx, by] = ctr(q.box);
    assert.ok(Math.abs(ax - bx) <= q.size && Math.abs(ay - by) <= q.size, `#${id} 字塊中心 ${[ax, ay]} 離原字區中心 ${[bx, by]} 超過一格（${q.size}）`);
  }
});

// 字形高取逐字字高的第 90 百分位：原文的假名比漢字矮（「の」「う」），中位數會被假名拉低；譯文全是漢字，
//   要和原字裡「整格大的字」（漢字、高的假名）一樣大
test('(m) 畫出來的字形高和原圖的字形高、字級和原字的真值字級都相差 8% 以內（合成頁，原字級放得下、沒縮字的塊）', { skip: SKIP, timeout: 300000 }, async (t) => {
  const truth = JSON.parse(FIX('manga-page.truth.json').toString('utf8'));
  const texts = { 1: '今天就先回去吧', 2: '等等我啦', 3: '我馬上去', 4: '那晚發生的事', 5: '真的這樣就好嗎', 6: '咦？是誰' };
  const o = await drawFiles([{ name: 'page', path: fx('page'), texts }]);
  if (o.nofont) { t.skip('找不到畫字用的字型'); return; }
  let n = 0;
  for (const q of o.results[0].info) {
    const tr = truth.regions.find((x) => inter(x.box, q.box) > 0);
    t.diagnostic(`#${q.id} 真值字級 ${tr && tr.font} 原字字形高 ${q.origH}（${q.nOrig} 字）畫出來 ${q.drawnH}（${q.nDrawn} 字）字級 ${q.size}/${q.orig}`);
    if (q.size < q.orig) continue;
    assert.ok(q.nOrig >= 2 && q.nDrawn >= 2, `#${q.id} 量到的字數 ${q.nOrig}/${q.nDrawn}`);
    assert.ok(q.origH >= 0.8 * tr.font && q.origH <= 1.05 * tr.font, `#${q.id} 原字字形高 ${q.origH} 對得上真值字級 ${tr.font}（量法本身沒量錯）`);
    assert.ok(Math.abs(q.size / tr.font - 1) <= 0.08, `#${q.id} 字級 ${q.size}，原字真值字級 ${tr.font}`);
    const k = q.drawnH / q.origH;
    assert.ok(k >= 0.92 && k <= 1.08, `#${q.id}：畫出來的字形高 ${q.drawnH} ÷ 原字 ${q.origH} = ${k.toFixed(3)}`);
    n += 1;
  }
  assert.ok(n >= 4, `沒縮字的塊 ${n}`);
});

// 臨時腳本：用產生測試圖的工具（tools/gen-fixture-manga.py，importlib 載入、同一個字型）在暫存資料夾畫一張
//   「假名多、欄比字窄」的圖（像真的漫畫「よろしく」「いらっしゃいませ」那種泡）；回圖檔路徑與每段字的真值。
const GEN_KANA = `
import importlib.util, json, os, sys
job = json.loads(sys.stdin.readline())
spec = importlib.util.spec_from_file_location('gen_fixture_manga', job['gen'])
gen = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gen)
try:
    gen.NOTO = gen.font_file('NotoSansJP-VF.ttf')
except SystemExit:
    print(json.dumps({'ok': True, 'nofont': True}))
    sys.exit(0)
c = gen.Canvas(760, 1100)
gen.panel(c, [30, 30, 730, 1070], tone=(0, 0, 700, 380))
gen.figure(c, 380, 640, 110)
c.hatch([60, 880, 700, 1040], gap=6, width=1.3)
regs = [gen.bubble(c, 170, 220, 70, 115, ['よろしく'], 22, tail=(260, 330)),
        gen.bubble(c, 560, 230, 95, 125, ['いらっしゃい', 'ませ'], 22, tail=(450, 360))]
p = os.path.join(job['tmp'], 'kana.png')
c.save(p)
print(json.dumps({'ok': True, 'path': p, 'regions': [{'box': r['box'], 'font': r['font'], 'text': r['text']} for r in regs]}, ensure_ascii=False))
`;

test('(m) 假名多的欄（欄寬比字級窄）：字級和原字的真值字級、畫出來的字形高和原字的字形高都相差 8% 以內', { skip: SKIP, timeout: 300000 }, async (t) => {
  const g = path.join(tmp, 'gen_kana.py');
  fs.writeFileSync(g, GEN_KANA);
  const gr = await runPy([g], JSON.stringify({ gen: path.join(ROOT, 'tools', 'gen-fixture-manga.py'), tmp }) + '\n');
  assert.equal(gr.code, 0, gr.stderr.slice(-800));
  if (gr.last.nofont) { t.skip('找不到產生測試圖的字型'); return; }
  const dst = ['請多指教', '歡迎光臨您好'];
  const o = await drawFiles([{ name: 'kana', path: gr.last.path }]);
  if (o.nofont) { t.skip('找不到畫字用的字型'); return; }
  const r0 = o.results[0];
  // 每段真值對上偵測的一塊（字區重疊），給那一塊譯文，重畫一次
  const texts = {};
  gr.last.regions.forEach((tr, i) => {
    const q = r0.info.find((x) => x.box && inter(x.box, tr.box) > 0);
    assert.ok(q, `偵測找到「${tr.text}」：${JSON.stringify(r0.info.map((x) => x.box))}`);
    texts[q.id] = dst[i];
  });
  const o2 = await drawFiles([{ name: 'kana', path: gr.last.path, texts, skipOthers: true }]);
  for (const tr of gr.last.regions) {
    const q = o2.results[0].info.find((x) => x.box && inter(x.box, tr.box) > 0);
    t.diagnostic(`「${tr.text}」真值字級 ${tr.font} 原字字形高 ${q.origH}（${q.nOrig} 字）畫出來 ${q.drawnH}（${q.nDrawn} 字）字級 ${q.size}/${q.orig} 欄 ${JSON.stringify(q.lines)}`);
    assert.equal(q.status, 'drawn');
    assert.equal(q.size, q.orig, '沒縮字');
    // 字級和原字的真值字級（兩個字型的漢字都約佔字級九成高）相差 8% 以內：欄寬只有假名寬，只照欄寬換字級會小一成
    assert.ok(Math.abs(q.size / tr.font - 1) <= 0.08, `「${tr.text}」字級 ${q.size}，原字真值字級 ${tr.font}`);
    assert.ok(q.nOrig >= 3 && q.nDrawn >= 3, `量到的字數 ${q.nOrig}/${q.nDrawn}`);
    const k = q.drawnH / q.origH;
    assert.ok(k >= 0.92 && k <= 1.08, `「${tr.text}」：畫出來的字形高 ${q.drawnH} ÷ 原字 ${q.origH} = ${k.toFixed(3)}`);
  }
});

// ---------------------------------------------------------------------------
// 第 5 階段（manga-render-v2）：只在「|」（沒有就在標點）換欄、小泡字級、粗體不描邊、直書波浪號
// ---------------------------------------------------------------------------

// 每欄的字數累加起來的位置（欄的結尾在譯文裡的位置；欄的內容＝譯文的字，標點換直式一對一）
const colEnds = (lines) => { let n = 0; return lines.map((l) => (n += [...l].length)); };
// 譯文裡「|」的位置換算成去掉「|」之後的字的位置
function breakPos(dst) {
  const out = new Set();
  let n = 0;
  for (const ch of dst) { if (ch === '|') out.add(n); else n += 1; }
  return out;
}

test('(n) 譯文帶「|」：每一欄的結尾都落在「|」的位置（不把詞切成兩半，例如「先回去吧」不拆成「先／回去吧」）、欄裡沒有「|」、字照順序', { skip: SKIP, timeout: 300000 }, async (t) => {
  const texts = { 1: '今天就|先回去吧', 4: '那天晚上|發生的事', 5: '真的|這樣做|就好了嗎', 6: '咦？|到底是誰', 2: '等等|我啦', 3: '馬上|就到' };
  const o = await drawFiles([{ name: 'page', path: fx('page'), texts, skipOthers: true }]);
  if (o.nofont) { t.skip('找不到畫字用的字型'); return; }
  const r = o.results[0];
  assert.equal(r.stats.drawn, 6, JSON.stringify(r.stats));
  for (const q of r.info) {
    const dst = texts[q.id];
    t.diagnostic(`#${q.id} ${dst} → 欄 ${JSON.stringify(q.lines)} 字級 ${q.size}/${q.orig}`);
    assert.equal(q.status, 'drawn');
    assert.ok(!q.lines.join('').includes('|'), `#${q.id} 欄裡沒有「|」`);
    assert.equal([...q.lines.join('')].length, [...dst.replace(/\|/g, '')].length, `#${q.id} 字數`);
    const ok = breakPos(dst);
    const ends = colEnds(q.lines);
    ends.slice(0, -1).forEach((e, i) => assert.ok(ok.has(e), `#${q.id} 第 ${i + 1} 欄在段的中間換欄：${JSON.stringify(q.lines)}（「|」在 ${[...ok]}）`));
  }
  assert.equal(r.outsideChanged, 0);
});

test('(n) 沒有「|」的譯文：在標點換欄（「今天就這樣，」「先回去吧」），不在詞的中間換；一段比一欄還長（縮到 85% 也放不下）→ 段裡照樣切、照樣畫上', { skip: SKIP, timeout: 300000 }, async (t) => {
  const texts = { 1: '今天就這樣，先回去吧', 5: '好啊，那走吧，快點', 3: '請多多指教我們走吧|好' };
  const o = await drawFiles([{ name: 'page', path: fx('page'), texts, skipOthers: true }]);
  if (o.nofont) { t.skip('找不到畫字用的字型'); return; }
  const r = o.results[0];
  const P = /[︐︑︒？！]$/;
  for (const id of [1, 5]) {
    const q = r.info.find((x) => x.id === id);
    t.diagnostic(`#${id} → 欄 ${JSON.stringify(q.lines)} 字級 ${q.size}/${q.orig}`);
    assert.equal(q.status, 'drawn');
    q.lines.slice(0, -1).forEach((l) => assert.ok(P.test(l), `#${id} 欄 ${JSON.stringify(q.lines)}：「${l}」不在標點換欄`));
  }
  // #3 是一欄 4 字的小泡：「請多多指教我們走吧」一段 9 字，比一欄長 → 段裡切開，照樣畫上（不算放不下）
  const q3 = r.info.find((x) => x.id === 3);
  t.diagnostic(`#3 → 欄 ${JSON.stringify(q3.lines)} 字級 ${q3.size}/${q3.orig}`);
  assert.equal(q3.status, 'drawn');
  assert.equal(q3.lines.join(''), '請多多指教我們走吧好');
  assert.ok(q3.lines.length >= 2);
  assert.equal(r.stats.missed, 0);
});

// 臨時腳本：用產生測試圖的工具畫一頁小泡（原字 14px、兩欄，泡從很擠到稍寬共 12 個），回圖檔路徑
const GEN_SMALL = `
import importlib.util, json, os, sys
job = json.loads(sys.stdin.readline())
spec = importlib.util.spec_from_file_location('gen_fixture_manga', job['gen'])
gen = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gen)
try:
    gen.NOTO = gen.font_file('NotoSansJP-VF.ttf')
except SystemExit:
    print(json.dumps({'ok': True, 'nofont': True}))
    sys.exit(0)
c = gen.Canvas(760, 1100)
gen.panel(c, [30, 30, 730, 1070])
gen.figure(c, 380, 560, 90)
c.hatch([60, 900, 700, 1040], gap=6, width=1.3)
for j, (rx, ry) in enumerate([(30, 40), (32, 42), (34, 44), (36, 46), (38, 48), (40, 50)]):
    for i, cols in enumerate([['違う', 'わかった'], ['そうじゃ', 'なくて']]):
        x, y = 110 + j * 105, 140 + i * 160
        gen.bubble(c, x, y, rx, ry, cols, 14, tail=(x + 20, y + ry + 25))
p = os.path.join(job['tmp'], 'small-bubbles.png')
c.save(p)
print(json.dumps({'ok': True, 'path': p}))
`;

test('(o) 小泡的字級（L548 左下「不對，是「我知道了」」縮成 8px 的回歸）：原字 14–15px 的 12 個小橢圓泡譯成 10 格的句子，每個都畫上、字級都在原字的 70% 以上、沒有縮到最小字級 10', { skip: SKIP, timeout: 300000 }, async (t) => {
  const g = path.join(tmp, 'gen_small.py');
  fs.writeFileSync(g, GEN_SMALL);
  const gr = await runPy([g], JSON.stringify({ gen: path.join(ROOT, 'tools', 'gen-fixture-manga.py'), tmp }) + '\n');
  assert.equal(gr.code, 0, gr.stderr.slice(-800));
  if (gr.last.nofont) { t.skip('找不到產生測試圖的字型'); return; }
  const o0 = await drawFiles([{ name: 'small', path: gr.last.path }]);
  if (o0.nofont) { t.skip('找不到畫字用的字型'); return; }
  const texts = {};
  for (const q of o0.results[0].info) if (q.orig <= 16) texts[q.id] = '不對，是「我知道了」';
  assert.equal(Object.keys(texts).length, 12, `找到 12 個小泡：${JSON.stringify(o0.results[0].info.map((q) => [q.id, q.orig]))}`);
  const o = await drawFiles([{ name: 'small', path: gr.last.path, texts, skipOthers: true }]);
  const r = o.results[0];
  t.diagnostic(r.info.map((q) => `#${q.id} ${q.size}/${q.orig} ${JSON.stringify(q.lines)}`).join(' '));
  assert.equal(r.stats.drawn, 12, JSON.stringify(r.stats));
  for (const q of r.info) {
    assert.ok(q.size >= 0.7 * q.orig, `#${q.id} 字級 ${q.size} 不到原字 ${q.orig} 的 70%`);
    assert.ok(q.size > 10, `#${q.id} 縮到最小字級 ${q.size}`);
  }
  assert.equal(r.outsideChanged, 0);
});

// 臨時腳本：粗體原字（字重 900）的泡＋找字級的單元檢查（長方形的可排字範圍）＋直書波浪號
const BOLD_FIT = `
import importlib.util, json, os, sys
import numpy as np
from PIL import Image, ImageDraw
job = json.loads(sys.stdin.readline())
spec = importlib.util.spec_from_file_location('manga_render', job['module'])
mr = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mr)
path, bold = mr.font_paths('zh-TW', '中')
if path is None:
    print(json.dumps({'ok': True, 'nofont': True}))
    sys.exit(0)
fs = mr.FontSet(path, bold)
res = {'ok': True, 'bold': bold}
# 1. 找字級：可排字範圍是 60 寬的長方形；「甲乙丙|丁戊己庚辛」原字級 20
try:
    fits = {}
    for h in (90, 84):
        U = np.ones((h, 60), bool)
        text, brk = mr.parse_breaks('甲乙丙|丁戊己庚辛')
        f = mr.fit_text(text, brk, fs, lambda s, U=U: U, 20, True, None)
        fits[h] = {'size': f['size'], 'seg': f['seg'], 'lines': [''.join(''.join(c['t'] for c in f['units'][i]) for i in L) for L in f['lines']]}
    res['fits'] = fits
except Exception as e:
    res['fits'] = {'error': type(e).__name__ + ': ' + str(e)}
# 2. 粗體原字（字重 900）的泡：畫出來的墨水量和同字型、同字級不描邊逐字畫的墨水量比
gspec = importlib.util.spec_from_file_location('gen_fixture_manga', job['gen'])
gen = importlib.util.module_from_spec(gspec)
gspec.loader.exec_module(gen)
try:
    gen.NOTO = gen.font_file('NotoSansJP-VF.ttf')
except SystemExit:
    gen = None
if gen is not None:
    _vt = gen.vtext
    gen.vtext = lambda *a, **k: _vt(*a, **{**k, 'weight': 900})
    c = gen.Canvas(600, 800)
    gen.panel(c, [20, 20, 580, 780])
    gen.figure(c, 300, 560, 100)
    gen.bubble(c, 300, 230, 110, 150, ['黙れ', '黙れよ'], 34, tail=(380, 420))
    p = os.path.join(job['tmp'], 'bold.png')
    c.save(p)
    work = mr.detector().to_rgb_array(Image.open(p))
    det = mr.detect_for_render(work)
    dst = '閉嘴閉嘴啦'
    out, touched, info, stats = mr.draw(work, det, [{'id': det['regions'][0]['id'], 'dst': dst}], 'zh-TW')
    q = info[0]
    g1 = np.asarray(Image.fromarray(out).convert('L'))
    x1, y1, x2, y2 = q['rect']
    drawn = int((g1[max(0, y1 - 4):y2 + 4, max(0, x1 - 4):x2 + 4] < 128).sum())
    f = mr.tt(path, q['size'])
    ref = 0
    for ch in dst:
        cv = Image.new('L', (q['size'] * 3, q['size'] * 3), 0)
        ImageDraw.Draw(cv).text((q['size'] * 1.5, q['size'] * 1.5), ch, font=f, anchor='mm', fill=255)
        ref += int((np.asarray(cv) >= 128).sum())
    res['boldBubble'] = {'regions': len(det['regions']), 'status': q['status'], 'size': q.get('size'), 'orig': q.get('orig'),
                         'stroke': q.get('stroke'), 'drawn': drawn, 'ref': ref}
# 3. 直書的波浪號：畫出來是直的（高比寬大），長度約 0.8 格
try:
    size = 30
    cov = Image.new('L', (size * 3, size * 3), 0)
    mr.draw_wave(cov, fs, '～', size * 1.5, size, size, size, 0)
    a = np.asarray(cov) >= 128
    ys, xs = np.nonzero(a)
    res['wave'] = {'h': int(ys.max() - ys.min() + 1), 'w': int(xs.max() - xs.min() + 1), 'size': size} if len(ys) else None
except Exception as e:
    res['wave'] = {'error': type(e).__name__ + ': ' + str(e)}
print(json.dumps(res, ensure_ascii=False))
`;

test('(o) 找字級（fit_text）：段的邊界換欄要縮字時最多縮 15%——60×90 的長方形放「甲乙丙|丁戊己庚辛」縮到 18 照段排；60×84 要縮超過 15% → 用每個字都能換欄時的字級 20（段裡換欄）', { skip: SKIP, timeout: 120000 }, async (t) => {
  const chk = path.join(tmp, 'bold_fit.py');
  fs.writeFileSync(chk, BOLD_FIT);
  const r = await runPy([chk], JSON.stringify({ module: SCRIPT, gen: path.join(ROOT, 'tools', 'gen-fixture-manga.py'), tmp }) + '\n');
  assert.equal(r.code, 0, r.stderr.slice(-800));
  if (r.last.nofont) { t.skip('找不到畫字用的字型'); return; }
  t.diagnostic(JSON.stringify(r.last.fits));
  assert.deepEqual(r.last.fits['90'], { size: 18, seg: true, lines: ['甲乙丙', '丁戊己庚辛'] });
  // 84 高：「丁戊己庚辛」縮到 85%（17）仍比一欄長 → 段裡切，字級不縮，排法和每個字都能換欄時相同
  const f84 = r.last.fits['84'];
  assert.deepEqual({ size: f84.size, lines: f84.lines }, { size: 20, lines: ['甲乙丙丁', '戊己庚辛'] });
});

test('(q) 直書的「～」畫成直的、約 0.8 格長（v1 雖然轉成直的，但字型裡的波浪號只有半格寬，看起來像一個小點）', { skip: SKIP, timeout: 120000 }, async (t) => {
  const chk = path.join(tmp, 'bold_fit.py');
  fs.writeFileSync(chk, BOLD_FIT);
  const r = await runPy([chk], JSON.stringify({ module: SCRIPT, gen: path.join(ROOT, 'tools', 'gen-fixture-manga.py'), tmp }) + '\n');
  assert.equal(r.code, 0, r.stderr.slice(-800));
  if (r.last.nofont) { t.skip('找不到畫字用的字型'); return; }
  const w = r.last.wave;
  t.diagnostic(`波浪號 ${JSON.stringify(w)}`);
  assert.ok(w && w.h > w.w, `直書的「～」是直的：${JSON.stringify(w)}`);
  assert.ok(w.h >= 0.6 * w.size && w.h <= 1.0 * w.size, `「～」長 ${w.h}（字級 ${w.size}）`);
});

test('(p) 粗體：字型檔是粗體時不加描邊——字重 900 的原字泡譯成「閉嘴閉嘴啦」，畫出來的墨水量不超過同字型同字級不描邊的 1.1 倍（v1 依原字粗細加描邊，筆畫黏成黑塊）', { skip: SKIP, timeout: 120000 }, async (t) => {
  const chk = path.join(tmp, 'bold_fit.py');
  fs.writeFileSync(chk, BOLD_FIT);
  const r = await runPy([chk], JSON.stringify({ module: SCRIPT, gen: path.join(ROOT, 'tools', 'gen-fixture-manga.py'), tmp }) + '\n');
  assert.equal(r.code, 0, r.stderr.slice(-800));
  if (r.last.nofont) { t.skip('找不到畫字用的字型'); return; }
  const b = r.last.boldBubble;
  if (!b) { t.skip('找不到產生測試圖的字型'); return; }
  if (!r.last.bold) { t.skip('沒有粗體字型檔（一般字型仿粗另有基本描邊）'); return; }
  t.diagnostic(JSON.stringify(b));
  assert.equal(b.status, 'drawn');
  assert.ok(b.drawn <= 1.1 * b.ref, `墨水量 ${b.drawn}，同字型不描邊 ${b.ref}（${(b.drawn / b.ref).toFixed(2)} 倍）`);
  assert.equal(b.stroke, 0, '粗體字型檔不描邊');
});

test('不是漫畫的圖 → RENDER_FAILED／not-manga；錯誤的請求 → {ok:false, code, reason}（reason 是固定短標記）', { skip: SKIP, timeout: 300000 }, async () => {
  const err = (r) => { assert.equal(r.code, 0); assert.equal(r.lines.length, 1); return r.last; };
  assert.deepEqual(err(await renderBuf(FIX('image-sample.png'), { items: [{ id: 1, dst: '測試' }] })), { ok: false, code: 'RENDER_FAILED', reason: 'not-manga' });
  assert.deepEqual(err(await renderBuf(FIX('render-badge.png'), { items: [] })), { ok: false, code: 'RENDER_FAILED', reason: 'not-manga' });
  const buf = FIX('manga-small.png');
  assert.deepEqual(err(await renderBuf(buf, { width: 549 })), { ok: false, code: 'RENDER_FAILED', reason: 'size-mismatch' });
  assert.deepEqual(err(await runPy([SCRIPT], '{not json\n')), { ok: false, code: 'RENDER_FAILED', reason: 'json' });
  assert.deepEqual(err(await renderBuf(buf, { items: [{ id: 1, dst: 'a' }, { id: 1, dst: 'b' }] })), { ok: false, code: 'RENDER_FAILED', reason: 'id' });
  assert.deepEqual(err(await renderBuf(buf, { items: [{ id: 1, dst: '  ' }] })), { ok: false, code: 'RENDER_FAILED', reason: 'text' });
  assert.deepEqual(err(await renderBuf(buf, { items: 'x' })), { ok: false, code: 'RENDER_FAILED', reason: 'items' });
  assert.deepEqual(err(await renderBuf(buf, { imageBase64: '@@@@' })), { ok: false, code: 'RENDER_FAILED', reason: 'base64' });
  assert.deepEqual(err(await renderBuf(FIX('render-anim.gif'), { mediaType: 'image/gif' })), { ok: false, code: 'IMAGE_UNSUPPORTED', reason: 'animated' });
  assert.deepEqual(err(await renderBuf(buf, { width: 5000, height: 5000 })), { ok: false, code: 'IMAGE_TOO_LARGE', reason: 'dims' });
});
