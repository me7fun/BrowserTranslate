'use strict';
// render/manga_detect.py：漫畫頁偵測（plans/yakuru-manga-two-stage.md 第 1 階段）。全部是真 Python，本機有 venv 才跑。
//   正式啟動方式：python -I -B <腳本>、cwd 在暫存資料夾、stdin 一行 JSON、stdout 取最後一行 JSON。
//   之後的畫圖腳本用 importlib 從檔案路徑載入這個模組取 detect() 的完整結果（含泡內遮罩），這裡也照那樣載一次。
//   合成正樣本：test/fixtures/manga-*.png（tools/gen-fixture-manga.py 產生，附 *.truth.json）。
//   負樣本：repo 既有的 render-*、image-sample（原樣＋轉灰階）＋工具產生到暫存資料夾的灰階文件／截圖／圖表：0 張判成漫畫。
//   本機真實樣本回歸：YAKURU_MANGA_SAMPLES 指到資料夾才跑（<key>.jpg|png 配 <key>.json {manga, boxes}），否則跳過。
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
const SCRIPT = path.join(ROOT, 'render', 'manga_detect.py');
const GEN = path.join(ROOT, 'tools', 'gen-fixture-manga.py');
const FIXDIR = path.join(__dirname, 'fixtures');
const POS = ['page', 'single', 'spread', 'small'];
const FIX = (n) => fs.readFileSync(path.join(FIXDIR, n));

let tmp;
test.before(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-manga-')); });
test.after(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

// python -I -B <args>，cwd＝暫存資料夾；stdin 送 input（字串），回 { code, stdout, stderr, last（最後一行 JSON） }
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

// 照協定送一張圖（buf）；寬高、mediaType 預設從檔頭讀
function detectBuf(buf, over = {}) {
  let hdr = null;
  try { hdr = parseImageHeader(buf); } catch { hdr = null; }
  const req = { imageBase64: buf.toString('base64'), mediaType: hdr && hdr.mediaType, width: hdr && hdr.width, height: hdr && hdr.height, ...over };
  return runPy([SCRIPT], JSON.stringify(req) + '\n');
}

// 用 importlib 從檔案路徑載入模組、對一批檔案呼叫 detect() 的臨時腳本（之後的畫圖腳本就是這樣載入的）
const HELPER = `
import importlib.util, json, sys
job = json.loads(sys.stdin.readline())
spec = importlib.util.spec_from_file_location('manga_detect', job['module'])
md = importlib.util.module_from_spec(spec)
spec.loader.exec_module(md)
from PIL import Image
res = []
for item in job['files']:
    im = Image.open(item['path'])
    im.load()
    if item.get('gray'):
        im = im.convert('LA') if ('A' in im.mode or 'transparency' in im.info) else im.convert('L')
    r = md.detect(im)
    rec = {'manga': r['manga'], 'why': r['why'], 'version': r['version'], 'metrics': r['metrics'],
           'regions': [{k: q[k] for k in ('id', 'box', 'dir', 'kind', 'font')} for q in r['regions']]}
    if item.get('masks'):
        ms = []
        for q in r['regions']:
            ib, m = q['innerBox'], q['inner']
            x1, y1, x2, y2 = q['box']
            cx, cy = (x1 + x2) // 2, (y1 + y2) // 2
            ms.append({'id': q['id'], 'innerBox': ib, 'shape': list(m.shape), 'dtype': str(m.dtype),
                       'centerInside': bool(ib[0] <= cx < ib[2] and ib[1] <= cy < ib[3] and m[cy - ib[1], cx - ib[0]]),
                       'filled': int(m.sum()), 'boxArea': (x2 - x1) * (y2 - y1)})
        rec['masks'] = ms
        rec['sfx'] = [s['box'] for s in r['sfx']]
    if item.get('labels'):
        f, labels = md.label_layout(r['regions'], r['width'], r['height'])
        rec['labelSize'] = f.size
        rec['labels'] = [b for _, b, _ in labels]
    res.append(rec)
print(json.dumps({'ok': True, 'results': res}))
`;

async function detectFiles(files) {
  const helper = path.join(tmp, 'load_manga_detect.py');
  fs.writeFileSync(helper, HELPER);
  const r = await runPy([helper], JSON.stringify({ module: SCRIPT, files }) + '\n', { timeout: 300000 });
  assert.equal(r.code, 0, r.stderr.slice(-500));
  assert.equal(r.lines.length, 1, '模組匯入與 detect() 不印任何東西：stdout 只有臨時腳本自己印的一行');
  assert.equal(r.last.ok, true);
  return r.last.results;
}

const area = (a) => Math.max(0, a[2] - a[0]) * Math.max(0, a[3] - a[1]);
const inter = (a, b) => area([Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]);
const iou = (a, b) => { const i = inter(a, b); return i ? i / (area(a) + area(b) - i) : 0; };
// 「框住這段字」的判定：偵測框四邊都落在真值字區四邊的 tol 以內（tol＝max(3px, 0.25 個字)）——
//   整段字（含注音）都框到、也沒有大到吃進泡外或旁邊另一段字。真值字區＝產生時每個字形的範圍聯集。
const covers = (D, T, font) => { const tol = Math.max(3, 0.25 * font); return [0, 1, 2, 3].every((i) => Math.abs(D[i] - T[i]) <= tol); };

function checkRegionShape(out, W, H) {
  out.regions.forEach((r, k) => {
    assert.equal(r.id, k + 1, 'id 從 1 連號、照順序');
    assert.deepEqual(Object.keys(r).sort(), ['box', 'dir', 'font', 'id', 'kind']);
    assert.ok(r.box.every(Number.isInteger) && r.box[0] >= 0 && r.box[1] >= 0 && r.box[0] < r.box[2] && r.box[1] < r.box[3]
      && r.box[2] <= W && r.box[3] <= H, `框在圖內：${r.box}`);
    assert.ok(r.dir === 'v' || r.dir === 'h');
    assert.ok(r.kind === 'bubble' || r.kind === 'free');
    assert.ok(Number.isInteger(r.font) && r.font > 0);
  });
}

test('正式啟動方式（python -I -B、cwd 在暫存資料夾、stdin 一行 JSON、stdout 最後一行）：合成漫畫頁 → ok、版本、manga:true、id 1 起連號、標號圖是 JPEG 且和原圖一樣大', { skip: SKIP }, async () => {
  const buf = FIX('manga-page.png');
  const r = await detectBuf(buf);
  assert.equal(r.code, 0);
  assert.equal(r.lines.length, 1, 'stdout 只有一行');
  assert.ok(/^[\x20-\x7e\n]*$/.test(r.stdout), 'stdout 只有 ASCII');
  const o = r.last;
  assert.equal(o.ok, true);
  assert.equal(o.version, 'detect-v3');
  assert.equal(o.manga, true);
  assert.equal(o.why, 'manga');
  assert.ok(Number.isInteger(o.ms) && o.ms >= 0);
  assert.deepEqual(Object.keys(o).sort(), ['manga', 'marked', 'ms', 'ok', 'regions', 'version', 'why']);
  checkRegionShape(o, 760, 1100);
  assert.equal(o.marked.mediaType, 'image/jpeg');
  const mk = Buffer.from(o.marked.base64, 'base64');
  const mh = parseImageHeader(mk);
  assert.equal(mh.mediaType, 'image/jpeg');
  assert.deepEqual([mh.width, mh.height], [760, 1100], '標號圖和原圖一樣大（不放大不縮小）');
  assert.ok(mk.length < 1024 * 1024, `標號圖大小合理：${mk.length} bytes`);
});

test('合成正樣本：每個該抓的台詞／旁白框都有一個偵測框框住（四邊誤差 ≤ max(3px, 0.25 字)）；擬聲大字不在 regions；多出來的框不超過真值的四分之一；跨頁兩頁都有、右頁先編號', { skip: SKIP }, async (t) => {
  for (const name of POS) {
    const buf = FIX(`manga-${name}.png`);
    const truth = JSON.parse(FIX(`manga-${name}.truth.json`).toString('utf8'));
    const r = await detectBuf(buf);
    const o = r.last;
    assert.equal(o.ok, true, name);
    assert.equal(o.manga, true, `${name} 判成漫畫`);
    checkRegionShape(o, truth.width, truth.height);
    const used = new Set();
    for (const tr of truth.regions) {
      const hits = o.regions.filter((q) => covers(q.box, tr.box, tr.font));
      assert.equal(hits.length, 1, `${name}：「${tr.text}」${JSON.stringify(tr.box)} 要剛好一個框，實際 ${JSON.stringify(o.regions.map((q) => q.box))}`);
      assert.equal(hits[0].dir, 'v', `${name}：「${tr.text}」是直書`);
      used.add(hits[0].id);
    }
    const extra = o.regions.filter((q) => !used.has(q.id));
    assert.ok(extra.length <= Math.max(1, Math.ceil(truth.regions.length / 4)), `${name}：多出來的框 ${extra.length} 個`);
    for (const q of extra) for (const tr of truth.regions) assert.equal(inter(q.box, tr.box), 0, `${name}：多出來的框 ${q.box} 不和台詞重疊`);
    for (const s of truth.sfx) for (const q of o.regions) assert.equal(inter(q.box, s.box), 0, `${name}：擬聲 ${s.box} 不在 regions（撞到 #${q.id} ${q.box}）`);
    if (truth.gutter) {
      const [g1, g2] = truth.gutter;
      const right = o.regions.filter((q) => q.box[0] >= g2);
      const left = o.regions.filter((q) => q.box[2] <= g1);
      assert.ok(right.length > 0 && left.length > 0, '跨頁兩頁都有框');
      assert.equal(right.length + left.length, o.regions.length, '沒有跨過中縫的框');
      assert.ok(Math.max(...right.map((q) => q.id)) < Math.min(...left.map((q) => q.id)), '右頁先編號（日漫跨頁右頁先讀）');
    }
    t.diagnostic(`${name}: truth=${truth.regions.length} hit=${used.size} extra=${extra.length} sfx=${truth.sfx.length} ms=${o.ms}`);
  }
});

// 泡框線被切斷：在 manga-small 的「えっ誰」泡左邊框線上，把 rows 這幾列、x 範圍內的墨水改成淡灰（170：不是墨水也不是
//   白底，和反鋸齒細線在擷取尺寸差 1px 時斷開的樣子一樣），切出一段 2px 寬的短碎片。
//   x≈239–243 那段框線是直的（detect-v2 起就判得出來）；y≈598–616 那段是斜的（x≈241–251），切下來的碎片外接框不細，
//   要用和方向無關的粗細才判得出來（detect-v3）。
const SLIVER_CHECK = `
import importlib.util, json, sys
import numpy as np
from PIL import Image
job = json.loads(sys.stdin.readline())
spec = importlib.util.spec_from_file_location('manga_detect', job['module'])
md = importlib.util.module_from_spec(spec)
spec.loader.exec_module(md)
g = np.array(Image.open(job['image']).convert('L'))
out = []
for cut in job['cuts']:
    a = g.copy()
    x1, x2 = cut['x']
    for y in cut['rows']:
        seg = a[y, x1:x2]
        seg[seg < 140] = 170
    r = md.detect(a)
    out.append({'manga': r['manga'], 'regions': [{k: q[k] for k in ('box', 'dir', 'kind')} for q in r['regions']]})
print(json.dumps({'ok': True, 'results': out}))
`;

test('泡框線斷下來的短碎片不當成字（直的 detect-v2、斜的 detect-v3）：碎片在字旁邊時，那段字的框、方向、bubble 都和框線沒斷時完全相同（v1 會把框拉寬到框線、變成 free）', { skip: SKIP }, async () => {
  const chk = path.join(tmp, 'sliver_check.py');
  fs.writeFileSync(chk, SLIVER_CHECK);
  const straight = [234, 246];   // 直的那段框線（同 detect-v2 的測試）
  const slanted = [234, 252];    // 斜的那段框線（y≈598–616 的框線在 x≈241–251）
  const cuts = [{ rows: [], x: straight },
    { rows: [618, 619, 631, 632], x: straight }, { rows: [614, 615, 626, 627], x: straight }, { rows: [622, 623, 633, 634], x: straight },
    { rows: [603, 604, 615, 616], x: slanted }, { rows: [598, 599, 611, 612], x: slanted }];
  const r = await runPy([chk], JSON.stringify({ module: SCRIPT, image: path.join(FIXDIR, 'manga-small.png'), cuts }) + '\n');
  assert.equal(r.code, 0, r.stderr.slice(-800));
  const [whole, ...broken] = r.last.results;
  const inBubble = (o) => o.regions.filter((q) => inter(q.box, [235, 580, 315, 690]) > 0);
  const ref = inBubble(whole);
  assert.equal(ref.length, 1, `框線沒斷：泡裡一段字 ${JSON.stringify(ref)}`);
  assert.equal(ref[0].kind, 'bubble');
  assert.ok(ref[0].box[0] > 245, `框線沒斷：框不含框線 ${ref[0].box}`);
  broken.forEach((o, i) => {
    assert.equal(o.manga, true);
    assert.deepEqual(inBubble(o), ref, `切法 ${JSON.stringify(cuts[i + 1])}`);
    assert.deepEqual(o.regions, whole.regions, `切法 ${JSON.stringify(cuts[i + 1])}：整頁的框都不變`);
  });
});

// 合成頁：兩格、兩個小人物，4 個泡（字級 16）。strokes＝泡裡放 ー、一、…、！ 這類細筆畫；small2＝另外 3 個泡＋左上一個
//   只放兩個字的小泡（泡內白底約 1300px²，不到 WALL_SIDE＝6 個字的面積），小泡左邊框線切兩處（同上的淡灰）。
//   每張圖各跑兩次：照常、和把 wall_pieces 換成「沒有碎片」（＝detect-v2 之前的做法）。
const GEN_WALL = `
import importlib.util, json, os, sys
import numpy as np
from PIL import Image
job = json.loads(sys.stdin.readline())
def load(p, n):
    s = importlib.util.spec_from_file_location(n, p); m = importlib.util.module_from_spec(s); s.loader.exec_module(m); return m
gen = load(job['gen'], 'gen_fixture_manga')
md = load(job['module'], 'manga_detect')
try:
    gen.NOTO = gen.font_file('NotoSansJP-VF.ttf')
except SystemExit:
    print(json.dumps({'ok': True, 'nofont': True}))
    sys.exit(0)
def page():
    c = gen.Canvas(548, 800)
    gen.panel(c, [15, 15, 533, 390])
    gen.panel(c, [15, 405, 533, 785])
    gen.figure(c, 270, 250, 30)
    gen.figure(c, 270, 650, 30)
    return c
def run(g):
    out = {}
    marked = []
    for name in ('walls', 'nowall'):
        orig = md.wall_pieces
        if name == 'nowall':
            md.wall_pieces = lambda *a, **kw: set()
        else:
            # 照常跑，另外記下 wall_pieces 每次標出幾個碎片（直接量判斷本身，不只看最後的框：退路會把框補回來）
            md.wall_pieces = lambda *a, **kw: marked.append(len(orig(*a, **kw))) or orig(*a, **kw)
        try:
            r = md.detect(g)
        finally:
            md.wall_pieces = orig
        out[name] = {'manga': r['manga'], 'regions': [{k: q[k] for k in ('box', 'dir', 'kind')} for q in r['regions']]}
    out['marked'] = sum(marked)
    return out
res = {}
c = page()
B = [(440, 110, 50, 70, ['えー！', 'そう…'], (330, 200)), (110, 110, 50, 70, ['一つだけ', 'ー！！'], (220, 200)),
     (440, 520, 45, 66, ['……', 'はい'], (330, 600)), (110, 520, 52, 72, ['三一！', 'ちー…'], (220, 600))]
truth = [gen.bubble(c, x, y, rx, ry, cols, 16, tail=t)['box'] for (x, y, rx, ry, cols, t) in B]
p = os.path.join(job['tmp'], 'strokes.png')
c.save(p)
res['strokes'] = {'truth': truth, **run(np.array(Image.open(p).convert('L')))}
c = page()
for (x, y, rx, ry, cols, t) in [(440, 110, 50, 70, ['あのさ', 'ちょっと'], (330, 200)), (110, 520, 52, 72, ['待って', 'くれよ'], (220, 600)),
                                (440, 520, 45, 66, ['そうか', 'だな'], (330, 600))]:
    gen.bubble(c, x, y, rx, ry, cols, 16, tail=t)
sm = gen.bubble(c, 120, 120, 17, 27, ['誰だ'], 16, lw=1.2)
p = os.path.join(job['tmp'], 'small2.png')
c.save(p)
g = np.array(Image.open(p).convert('L'))
res['small2'] = {'truth': sm['box'], 'bubble': sm['bubble'], 'whole': run(g)}
for y in (108, 109, 118, 119):
    seg = g[y, 100:110]
    seg[seg < 140] = 170
res['small2']['broken'] = run(g)
print(json.dumps({'ok': True, 'res': res}))
`;

async function genWall(t) {
  const g = path.join(tmp, 'gen_wall.py');
  fs.writeFileSync(g, GEN_WALL);
  const r = await runPy([g], JSON.stringify({ gen: GEN, module: SCRIPT, tmp }) + '\n', { timeout: 300000 });
  assert.equal(r.code, 0, r.stderr.slice(-800));
  if (r.last.nofont) { t.skip('找不到產生測試圖用的字型（NotoSansJP-VF.ttf）'); return null; }
  return r.last.res;
}

test('真筆畫不當成框線碎片（detect-v3）：泡裡的 ー、一、…、！ 這類細筆畫，wall_pieces 一個碎片都不標；每個泡都剛好一個框框住整段字、bubble、直書；框和把碎片判斷整個關掉（detect-v2 之前）時完全相同', { skip: SKIP, timeout: 300000 }, async (t) => {
  const res = await genWall(t);
  if (!res) return;
  const s = res.strokes;
  // 直接量 wall_pieces：這張頁的框線都沒斷，一個碎片都不該標（只比最後的框不夠——把筆畫標成牆時，退路會把框補回來）
  assert.equal(s.marked, 0, `wall_pieces 標出的碎片數：${s.marked}`);
  assert.equal(s.walls.manga, true);
  assert.deepEqual(s.walls, s.nowall, '和不判碎片時完全相同');
  for (const tb of s.truth) {
    const hits = s.walls.regions.filter((q) => covers(q.box, tb, 16));
    assert.equal(hits.length, 1, `字區 ${JSON.stringify(tb)} 要剛好一個框：${JSON.stringify(s.walls.regions)}`);
    assert.equal(hits[0].kind, 'bubble');
    assert.equal(hits[0].dir, 'v');
  }
});

test('已知限制（不處理）：兩個字的小泡（泡內白底不到 6 個字的面積）框線斷開時，碎片不算牆、照舊當成字——框拉寬到框線、變成 free，和 detect-v2 之前完全相同', { skip: SKIP, timeout: 300000 }, async (t) => {
  const res = await genWall(t);
  if (!res) return;
  const s = res.small2;
  const inSmall = (o) => o.regions.filter((q) => inter(q.box, s.bubble) > 0);
  const whole = inSmall(s.whole.walls);
  assert.equal(whole.length, 1, `框線沒斷：小泡裡一段字 ${JSON.stringify(whole)}`);
  assert.equal(whole[0].kind, 'bubble');
  assert.ok(covers(whole[0].box, s.truth, 16), `框線沒斷：框住兩個字 ${whole[0].box} vs ${s.truth}`);
  const broken = inSmall(s.broken.walls);
  assert.deepEqual(s.broken.walls, s.broken.nowall, '框線斷開：和不判碎片（detect-v2 之前）時完全相同');
  assert.equal(broken.length, 1, JSON.stringify(broken));
  assert.equal(broken[0].kind, 'free', '目前的行為：變成 free');
  assert.ok(broken[0].box[0] <= s.bubble[0] + 3, `目前的行為：框拉寬到框線 ${broken[0].box}（泡 ${s.bubble}）`);
});

// 退路取捨第 6 條（detect_page 的 M）：新做法在大字輪收下、舊做法照小字優先不會收的一塊，照舊做法。
//   真實樣本不能進 repo、合成頁又很難剛好斷出那幾個碎片，所以直接換掉 group_pass／wall_pieces，餵各輪各做法的群
//   （空白頁 548×800：主字級 13.2px，共 3 級），只量 detect_page 的取捨。成員編號 9x＝框線碎片（只有退路的群有）。
const FAKE_PASS = `
import importlib.util, json, sys
import numpy as np
job = json.loads(sys.stdin.readline())
s = importlib.util.spec_from_file_location('manga_detect', job['module']); md = importlib.util.module_from_spec(s); s.loader.exec_module(md)
def blk(box, ids, scale, kind='bubble'):
    return {'box': box, 'dir': 'v', 'kind': kind, 'scale': scale, 'regular': 0.0, 'sizecv': 0.0, 'charPx': 13.2,
            '_ids': frozenset(ids), '_ink': 10 * len([i for i in ids if i < 90]), '_wdep': False, '_grew': False,
            '_big': {i: 10 for i in ids if i < 90}}
def run(groups):
    md.wall_pieces = lambda *a, **kw: {98, 99}
    md.group_pass = lambda gray, ink, white, lab, comps, char, k, W, H, base, wall, fallback=False: [
        blk(*g) for g in groups.get(('fb' if fallback else 'new', k), [])]
    r = md.detect_page(np.zeros((800, 548, 3), np.uint8), np.full((800, 548), 255, np.uint8))
    return [{'box': b['box'], 'scale': b['scale'], 'internal': sorted(k for k in b if k.startswith('_'))} for b in r['blocks']]
F1, F2 = [145, 100, 160, 140], [100, 110, 115, 165]
out = {
    # a：新做法主字級那一輪沒找到、大字輪把兩欄的幾個筆畫拼成一框；退路主字級那一輪兩欄各一框、收了那框的全部成員
    'a': run({('new', 1): [([100, 100, 160, 150], [1, 2, 3, 4, 5], 1)],
              ('fb', 0): [(F1, [5, 6], 0, 'free'), (F2, [1, 2, 3, 4, 7, 99], 0, 'free')]}),
    # 反例一：大字輪那框有一個成員（8）退路沒框到 → 不換
    'a_neg': run({('new', 1): [([100, 100, 160, 150], [1, 2, 3, 4, 5, 8], 1)],
                  ('fb', 0): [(F1, [5, 6], 0, 'free'), (F2, [1, 2, 3, 4, 7, 99], 0, 'free')]}),
    # 反例二：退路的框和那框同一級（不是舊做法小字輪找到的）→ 不換（同一級的取捨照第 5 條）
    'a_same': run({('new', 1): [([100, 100, 160, 150], [1, 2, 3, 4, 5], 1)],
                   ('fb', 1): [(F1, [5, 6], 1, 'free'), (F2, [1, 2, 3, 4, 7, 99], 1, 'free')]}),
    # 反例三：收了成員的退路框（F2）還撞到新做法另一塊（P）→ 換了 F2 也收不進來、成員 1–4 會沒有框 → 不換
    'a_block': run({('new', 0): [([100, 150, 115, 185], [40, 41], 0)],
                    ('new', 1): [([100, 100, 160, 150], [1, 2, 3, 4, 5], 1)],
                    ('fb', 0): [(F1, [5, 6], 0, 'free'), (F2, [1, 2, 3, 4, 7, 99], 0, 'free')]}),
}
print(json.dumps({'ok': True, 'out': out}))
`;

test('退路取捨第 6 條：新做法大字輪拼出的一框，成員全被退路小字輪的框收了（舊做法照小字優先就是那些框）→ 換成那些框；有成員沒被收、退路的框同一級、或那些框換了也收不進來時不換；內部欄位不外流', { skip: SKIP }, async () => {
  const g = path.join(tmp, 'fake_pass.py');
  fs.writeFileSync(g, FAKE_PASS);
  const r = await runPy([g], JSON.stringify({ module: SCRIPT }) + '\n');
  assert.equal(r.code, 0, r.stderr.slice(-800));
  const o = r.last.out;
  const boxes = (k) => o[k].map((b) => b.box).sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  assert.deepEqual(boxes('a'), [[100, 110, 115, 165], [145, 100, 160, 140]], '換成退路主字級那一輪的兩欄');
  assert.deepEqual(boxes('a_neg'), [[100, 100, 160, 150]], '有成員退路沒框到：用新做法的框');
  assert.deepEqual(boxes('a_same'), [[100, 100, 160, 150]], '退路的框同一級：用新做法的框');
  assert.deepEqual(boxes('a_block'), [[100, 100, 160, 150], [100, 150, 115, 185]], '退路的框換了也收不進來：用新做法的框');
  for (const k of Object.keys(o)) for (const b of o[k]) assert.deepEqual(b.internal, [], `${k} ${b.box} 內部欄位要刪掉`);
});

test('同一張圖跑兩次結果完全相同（ms 以外，含標號圖的每個位元組）', { skip: SKIP }, async () => {
  const buf = FIX('manga-spread.png');
  const a = (await detectBuf(buf)).last;
  const b = (await detectBuf(buf)).last;
  delete a.ms;
  delete b.ms;
  assert.deepEqual(a, b);
});

test('不走漫畫路線 → manga:false、regions 空、marked null、why 說明理由（彩色、字比畫多）', { skip: SKIP }, async () => {
  const color = (await detectBuf(FIX('render-badge.png'))).last;
  assert.deepEqual({ ...color, ms: 0 }, { ok: true, version: 'detect-v3', manga: false, why: 'color', regions: [], marked: null, ms: 0 });
  const doc = (await detectBuf(FIX('image-sample.png'))).last;
  assert.deepEqual({ ...doc, ms: 0 }, { ok: true, version: 'detect-v3', manga: false, why: 'text-heavy', regions: [], marked: null, ms: 0 });
});

test('錯誤：寬高和圖不符、壞 JSON、壞 base64、動圖、不是圖、超過大小上限、缺圖 → {ok:false, code, reason}（reason 是固定短標記）', { skip: SKIP }, async () => {
  const buf = FIX('manga-small.png');
  const err = (r) => { assert.equal(r.code, 0); assert.equal(r.lines.length, 1); return r.last; };
  assert.deepEqual(err(await detectBuf(buf, { width: 549 })), { ok: false, code: 'DETECT_FAILED', reason: 'size-mismatch' });
  assert.deepEqual(err(await runPy([SCRIPT], '{not json\n')), { ok: false, code: 'DETECT_FAILED', reason: 'json' });
  assert.deepEqual(err(await detectBuf(buf, { imageBase64: '@@@@' })), { ok: false, code: 'DETECT_FAILED', reason: 'base64' });
  assert.deepEqual(err(await detectBuf(FIX('render-anim.gif'), { mediaType: 'image/gif' })), { ok: false, code: 'IMAGE_UNSUPPORTED', reason: 'animated' });
  assert.deepEqual(err(await detectBuf(Buffer.from('not an image at all'), { width: 10, height: 10, mediaType: 'image/png' })), { ok: false, code: 'IMAGE_UNSUPPORTED', reason: 'decode' });
  assert.deepEqual(err(await detectBuf(buf, { width: 5000, height: 5000 })), { ok: false, code: 'IMAGE_TOO_LARGE', reason: 'dims' });
  assert.deepEqual(err(await detectBuf(buf, { imageBase64: '' })), { ok: false, code: 'DETECT_FAILED', reason: 'image' });
  assert.deepEqual(err(await detectBuf(buf, { width: true })), { ok: false, code: 'DETECT_FAILED', reason: 'dims' });
});

test('importlib 從另一支臨時腳本（-I -B、cwd 在暫存資料夾）載入模組：匯入不印東西、detect() 回完整結果（每塊的泡內遮罩、擬聲清單），框和協定輸出一樣', { skip: SKIP }, async () => {
  const [full] = await detectFiles([{ path: path.join(FIXDIR, 'manga-page.png'), masks: true }]);
  const viaProto = (await detectBuf(FIX('manga-page.png'))).last;
  assert.equal(full.manga, true);
  assert.equal(full.version, 'detect-v3');
  assert.deepEqual(full.regions, viaProto.regions, 'importlib 載入的 detect() 和獨立執行的框、順序一樣');
  assert.equal(full.masks.length, full.regions.length);
  for (const m of full.masks) {
    assert.equal(m.dtype, 'bool');
    assert.deepEqual(m.shape, [m.innerBox[3] - m.innerBox[1], m.innerBox[2] - m.innerBox[0]], '遮罩大小＝innerBox');
    assert.ok(m.centerInside, `#${m.id} 字區中心在泡內遮罩裡`);
    assert.ok(m.filled >= m.boxArea, `#${m.id} 泡內遮罩比字區大`);
  }
  assert.ok(Array.isArray(full.sfx));
  for (const s of full.sfx) for (const q of full.regions) assert.equal(inter(s, q.box), 0, '判成擬聲的大字不和 regions 重疊');
});

test('標號圖的編號：548×800 的小圖上字級 ≥ 15px；每個編號標籤都在圖內、不蓋住任何一塊的紅框與字、標籤之間不重疊', { skip: SKIP }, async () => {
  const res = await detectFiles(POS.map((n) => ({ path: path.join(FIXDIR, `manga-${n}.png`), labels: true })));
  res.forEach((r, i) => {
    const truth = JSON.parse(FIX(`manga-${POS[i]}.truth.json`).toString('utf8'));
    assert.ok(r.labelSize >= 15, `${POS[i]} 編號字級 ${r.labelSize}`);
    assert.equal(r.labels.length, r.regions.length);
    r.labels.forEach((lb, k) => {
      assert.ok(lb[0] >= 0 && lb[1] >= 0 && lb[2] <= truth.width && lb[3] <= truth.height, `${POS[i]} #${k + 1} 標籤在圖內`);
      for (const q of r.regions) {
        const red = [q.box[0] - 3, q.box[1] - 3, q.box[2] + 3, q.box[3] + 3];
        assert.equal(inter(lb, red), 0, `${POS[i]} #${k + 1} 標籤 ${lb} 蓋到 #${q.id} 的框 ${red}`);
      }
      for (const tr of truth.regions) assert.equal(inter(lb, tr.box), 0, `${POS[i]} #${k + 1} 標籤蓋到「${tr.text}」`);
      r.labels.slice(k + 1).forEach((o) => assert.equal(inter(lb, o), 0, `${POS[i]} 標籤重疊`));
    });
  });
});
// 同一張圖的三種「帶透明」編碼：RGB＋tRNS（指定洋紅色透明）、L＋tRNS（指定一個灰階值透明）、RGBA。
//   透明的部分＝頁面外圍 25px 的白邊，底下的顏色是洋紅／那個灰階值；合成到白底後三張都和原圖一樣。
const TRNS_GEN = `
import json, sys
import numpy as np
from PIL import Image
job = json.loads(sys.stdin.readline())
g = np.array(Image.open(job['src']).convert('L'))
H, W = g.shape
m = np.zeros((H, W), bool)
m[:25, :] = m[-25:, :] = True
m[:, :25] = m[:, -25:] = True
assert (g[m] >= 250).all()
# L＋tRNS 要一個灰階值當透明色：圖裡 256 個值都有用到，挑 250–254 裡最少見的一個，那些像素三種編碼都一起當透明（合成後 ≥250→255，不影響墨水／白底門檻）
cnt = np.bincount(g.ravel(), minlength=256)
v = 250 + int(np.argmin(cnt[250:255]))
m |= g == v
rgb = np.dstack([g, g, g])
rgb[m] = (255, 0, 255)
Image.fromarray(rgb, 'RGB').save(job['out'] + '-rgb-trns.png', transparency=(255, 0, 255))
lg = g.copy()
lg[m] = v
Image.fromarray(lg, 'L').save(job['out'] + '-l-trns.png', transparency=v)
a = np.dstack([rgb, np.where(m, 0, 255).astype(np.uint8)])
Image.fromarray(a, 'RGBA').save(job['out'] + '-rgba.png')
print(json.dumps({'ok': True, 'unused': v}))
`;

test('帶透明的圖不分編碼都先合成到白底（Codex #1）：manga-page 的 RGB＋tRNS、L＋tRNS、RGBA 三種編碼，manga／why／框都和原圖完全相同', { skip: SKIP }, async () => {
  const gen = path.join(tmp, 'gen_trns.py');
  fs.writeFileSync(gen, TRNS_GEN);
  const base = path.join(tmp, 'trns');
  const g = await runPy([gen], JSON.stringify({ src: path.join(FIXDIR, 'manga-page.png'), out: base }) + '\n');
  assert.equal(g.code, 0, g.stderr.slice(-500));
  const orig = (await detectBuf(FIX('manga-page.png'))).last;
  assert.equal(orig.manga, true);
  for (const v of ['rgb-trns', 'l-trns', 'rgba']) {
    const o = (await detectBuf(fs.readFileSync(`${base}-${v}.png`))).last;
    assert.equal(o.ok, true, v);
    assert.deepEqual({ manga: o.manga, why: o.why, regions: o.regions }, { manga: orig.manga, why: orig.why, regions: orig.regions }, `${v} 和原圖結果相同`);
  }
});

// 標號圖（mark() 回的未壓縮圖；JPEG 是之後另一步，會有壓縮誤差，所以直接比 mark() 的像素、不容許任何差異）：
//   每個字區方框裡的像素都和原圖相同（紅框整條線在字區外、編號標籤也不蓋到字）；字區外面確實有畫紅框。
const MARK_CHECK = `
import importlib.util, json, sys
import numpy as np
from PIL import Image
job = json.loads(sys.stdin.readline())
spec = importlib.util.spec_from_file_location('manga_detect', job['module'])
md = importlib.util.module_from_spec(spec)
spec.loader.exec_module(md)
out = []
def check(name, rgb, regions):
    mk = np.array(md.mark(rgb, regions))
    H, W = rgb.shape[:2]
    bad, framed = [], []
    for q in regions:
        x1, y1, x2, y2 = q['box']
        d = int((mk[y1:y2, x1:x2] != rgb[y1:y2, x1:x2]).any(axis=2).sum())
        if d:
            bad.append([q['id'], d])
        X1, Y1, X2, Y2 = max(0, x1 - 20), max(0, y1 - 20), min(W, x2 + 20), min(H, y2 + 20)
        ring = mk[Y1:Y2, X1:X2]
        red = (ring[:, :, 0] > 200) & (ring[:, :, 1] < 60) & (ring[:, :, 2] < 60)
        framed.append(bool(red.any()))
    out.append({'name': name, 'size': [W, H], 'regions': len(regions), 'bad': bad, 'framed': all(framed)})
small = md.to_rgb_array(Image.open(job['small']))
check('small', small, md.detect(small)['regions'])
page = Image.open(job['page']).convert('RGB')
big = np.array(page.resize((2763, 4000), Image.LANCZOS))
check('max', big, md.detect(big)['regions'])
# 手做的框：貼左上圖邊、兩框只隔 2px、貼右下圖邊（3000×4000，線寬 7px）
canvas = np.full((4000, 3000, 3), 255, np.uint8)
boxes = [[0, 0, 60, 200], [62, 0, 122, 200], [400, 400, 460, 700], [2940, 3800, 3000, 4000]]
for b in boxes:
    canvas[b[1]:b[3], b[0]:b[2]] = 0
check('edges', canvas, [{'id': k + 1, 'box': b} for k, b in enumerate(boxes)])
print(json.dumps({'ok': True, 'results': out}))
`;

test('標號圖的紅框整條線在字區外（Codex #2）：548 寬的小圖、支援的最大尺寸（2763×4000，線寬 7px）、貼圖邊與只隔 2px 的相鄰框，每個字區方框裡的像素都和原圖相同、框外有紅框', { skip: SKIP, timeout: 300000 }, async () => {
  const chk = path.join(tmp, 'mark_check.py');
  fs.writeFileSync(chk, MARK_CHECK);
  const r = await runPy([chk], JSON.stringify({ module: SCRIPT, small: path.join(FIXDIR, 'manga-small.png'), page: path.join(FIXDIR, 'manga-page.png') }) + '\n', { timeout: 300000 });
  assert.equal(r.code, 0, r.stderr.slice(-800));
  for (const c of r.last.results) {
    assert.ok(c.regions > 0, `${c.name} 有框`);
    assert.deepEqual(c.bad, [], `${c.name}（${c.size.join('×')}）字區裡被改到的像素（[id, 個數]）`);
    assert.ok(c.framed, `${c.name} 每個框外都有紅框`);
  }
});

test('負樣本：repo 既有的 render-*（png／jpg）與 image-sample.png，原樣＋轉灰階，0 張判成漫畫', { skip: SKIP }, async (t) => {
  const names = fs.readdirSync(FIXDIR).filter((n) => (/^render-.*\.(png|jpg)$/.test(n) || n === 'image-sample.png')).sort();
  assert.ok(names.length >= 30, `負樣本數 ${names.length}`);
  const files = names.flatMap((n) => [{ path: path.join(FIXDIR, n) }, { path: path.join(FIXDIR, n), gray: true }]);
  const res = await detectFiles(files);
  const why = {};
  res.forEach((r, i) => {
    assert.equal(r.manga, false, `${names[i >> 1]}${files[i].gray ? '（灰階）' : ''} 不能判成漫畫：${JSON.stringify(r.metrics)}`);
    assert.deepEqual(r.regions, []);
    why[r.why] = (why[r.why] || 0) + 1;
  });
  t.diagnostic(`負樣本 ${res.length} 張，理由：${JSON.stringify(why)}`);
});

test('合成負樣本（工具產生到暫存資料夾：文件、直書小說、表格、流程圖、聊天、簡報、新聞頁、照片說明、小說插圖頁）0 張判成漫畫；工具重產的正樣本真值和 repo 裡的一樣', { skip: SKIP }, async (t) => {
  const out = path.join(tmp, 'gen');
  const g = await runPy([GEN, 'all', out]);
  if (g.code === 3) { t.skip('找不到產生測試圖用的字型（NotoSansJP-VF.ttf）'); return; }
  assert.equal(g.code, 0, g.stderr.slice(-500));
  for (const name of POS) {
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(out, `manga-${name}.truth.json`), 'utf8')),
      JSON.parse(FIX(`manga-${name}.truth.json`).toString('utf8')), `manga-${name}.truth.json 可重現`);
  }
  const negs = fs.readdirSync(out).filter((n) => /^neg-.*\.png$/.test(n)).sort();
  assert.ok(negs.length >= 9, `合成負樣本 ${negs.length} 張`);
  const res = await detectFiles(negs.map((n) => ({ path: path.join(out, n) })));
  res.forEach((r, i) => {
    assert.equal(r.manga, false, `${negs[i]} 不能判成漫畫：${JSON.stringify(r.metrics)}`);
    t.diagnostic(`${negs[i]}: ${r.why} ${JSON.stringify(r.metrics)}`);
  });
});

// 對話很密的漫畫頁（comic-walker 實測字區墨水 17%）：第 5 階段試過放寬、讓它走漫畫路線，但這類頁的框常只框到一段話的一部分，
//   擦掉原文卻沒翻（Claude 也標不出 cut）→ 收回放寬，這類頁照舊判 text-heavy、走一段式（計畫第 5 階段）。工具在暫存資料夾畫一頁：
//   兩格、兩個小人物、兩塊斜線、8 個三欄的直書泡（字級 24）→ 字區墨水約 23%
const GEN_DENSE = `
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
gen.panel(c, [30, 30, 730, 540])
gen.panel(c, [30, 555, 730, 1070])
gen.figure(c, 380, 330, 40)
gen.figure(c, 380, 860, 40)
c.hatch([300, 440, 460, 530], gap=6, width=1.3)
c.hatch([300, 965, 460, 1060], gap=6, width=1.3)
B = [(620, 150, 105, ['ねえちょっと', '聞いてよ', '昨日の話']), (150, 150, 105, ['どうしたの', 'そんなに', '慌てて']),
     (620, 410, 105, ['先生が急に', '来週から', '休むって']), (150, 410, 105, ['本当なの', '誰から', '聞いたの']),
     (620, 680, 105, ['さっき職員', '室の前で', '聞こえた']), (150, 680, 105, ['じゃあ明日', 'みんなに', '話そうか']),
     (620, 950, 100, ['うんでも', '内緒だよ', '絶対に']), (150, 950, 100, ['分かった', '約束する', 'からね'])]
regs = [gen.bubble(c, x, y, 85, ry, cols, 24, tail=(380, y + 20)) for (x, y, ry, cols) in B]
p = os.path.join(job['tmp'], 'dense.png')
c.save(p)
print(json.dumps({'ok': True, 'path': p, 'boxes': [r['box'] for r in regs]}))
`;

test('對話很密的漫畫頁（8 個三欄直書泡，字區墨水超過 15%）→ 照舊判 text-heavy、不走漫畫路線（放寬已收回）；8 個泡偵測本身都找得到', { skip: SKIP, timeout: 300000 }, async (t) => {
  const g = path.join(tmp, 'gen_dense.py');
  fs.writeFileSync(g, GEN_DENSE);
  const gr = await runPy([g], JSON.stringify({ gen: GEN, tmp }) + '\n');
  assert.equal(gr.code, 0, gr.stderr.slice(-800));
  if (gr.last.nofont) { t.skip('找不到產生測試圖用的字型（NotoSansJP-VF.ttf）'); return; }
  const [r] = await detectFiles([{ path: gr.last.path }]);
  t.diagnostic(`${r.why} ${JSON.stringify(r.metrics)}`);
  assert.ok(r.metrics.textInk > 0.15 && r.metrics.textInk <= 0.30, `這張圖的字區墨水在 15%–30%（測的是對話密集的情況）：${r.metrics.textInk}`);
  assert.equal(r.manga, false, `不走漫畫路線：${r.why} ${JSON.stringify(r.metrics)}`);
  assert.equal(r.why, 'text-heavy');
  assert.deepEqual(r.metrics.fails, ['text-heavy'], '只有 text-heavy 這一條擋下');
  assert.ok(r.metrics.talk >= 8 && r.metrics.vertical === r.metrics.talk, `8 個直書泡都找得到：${JSON.stringify(r.metrics)}`);
});

// route() 的單元檢查：直接給台詞塊與灰階圖（字塊全黑、另外一塊「畫」的墨水），量字區墨水比例的邊界
const ROUTE_CHECK = `
import importlib.util, json, sys
import numpy as np
job = json.loads(sys.stdin.readline())
spec = importlib.util.spec_from_file_location('manga_detect', job['module'])
md = importlib.util.module_from_spec(spec)
spec.loader.exec_module(md)
out = []
for c in job['cases']:
    H, W = 1100, 760
    gray = np.full((H, W), 255, np.uint8)
    talk = []
    for k in range(c['n']):
        x, y = 40 + (k % 4) * 170, 40 + (k // 4) * 200
        gray[y:y + 100, x:x + 40] = 0
        talk.append({'box': [x, y, x + 40, y + 100], 'dir': 'v' if k < c['nv'] else 'h', 'chars': 8, 'kind': 'bubble'})
    text = c['n'] * 4000
    art = int(round(text / c['tink'])) - text
    rows = art // 700
    gray[500:500 + rows, 30:730] = 0
    gray[500 + rows, 30:30 + art - rows * 700] = 0
    m, why, metrics = md.route(0.0, talk, gray, W, H, 1)
    out.append({'name': c['name'], 'manga': m, 'why': why, 'textInk': metrics['textInk']})
print(json.dumps({'ok': True, 'results': out}))
`;

test('route()：字區墨水超過 15% 一律 text-heavy（對話多、全直書也一樣；第 5 階段的放寬已收回）；15% 以內照舊走', { skip: SKIP }, async () => {
  const chk = path.join(tmp, 'route_check.py');
  fs.writeFileSync(chk, ROUTE_CHECK);
  const cases = [
    { name: '8 塊全直書 20%', n: 8, nv: 8, tink: 0.2, want: [false, 'text-heavy'] },
    { name: '5 塊 4 塊直書 29%', n: 5, nv: 4, tink: 0.29, want: [false, 'text-heavy'] },
    { name: '8 塊全直書 14%', n: 8, nv: 8, tink: 0.14, want: [true, 'manga'] },
    { name: '4 塊全直書 20%', n: 4, nv: 4, tink: 0.2, want: [false, 'text-heavy'] },
    { name: '8 塊 6 塊直書 20%', n: 8, nv: 6, tink: 0.2, want: [false, 'text-heavy'] },
    { name: '8 塊全直書 35%', n: 8, nv: 8, tink: 0.35, want: [false, 'text-heavy'] },
    { name: '3 塊全直書 10%', n: 3, nv: 3, tink: 0.1, want: [true, 'manga'] },
  ];
  const r = await runPy([chk], JSON.stringify({ module: SCRIPT, cases }) + '\n');
  assert.equal(r.code, 0, r.stderr.slice(-800));
  r.last.results.forEach((o, i) => {
    assert.ok(Math.abs(o.textInk - cases[i].tink) <= 0.005, `${o.name}：量到的字區墨水 ${o.textInk}`);
    assert.deepEqual([o.manga, o.why], cases[i].want, o.name);
  });
});

// 本機真實樣本（不進 git）：資料夾裡 <key>.jpg|png 配 <key>.json {manga: 原型 v2 是否走漫畫路線, boxes: v2 的台詞／旁白框}
const SAMPLES = process.env.YAKURU_MANGA_SAMPLES;
const HAS_SAMPLES = !!SAMPLES && fs.existsSync(SAMPLES);
test('本機真實樣本回歸（YAKURU_MANGA_SAMPLES）：原型走漫畫路線的頁至少 85% 仍走；仍走的頁台詞框逐框 IoU ≥ 0.8 保留 95% 以上；原型不走的仍不走', { skip: (SKIP || (!HAS_SAMPLES && '沒設 YAKURU_MANGA_SAMPLES')), timeout: 600000 }, async (t) => {
  const keys = fs.readdirSync(SAMPLES).filter((n) => /\.(jpe?g|png)$/i.test(n) && fs.existsSync(path.join(SAMPLES, n.replace(/\.[^.]+$/, '.json')))).sort();
  assert.ok(keys.length > 0, '資料夾裡沒有樣本');
  const res = await detectFiles(keys.map((n) => ({ path: path.join(SAMPLES, n) })));
  let base = 0, still = 0, boxes = 0, kept = 0, boxesStill = 0, keptStill = 0;
  const blocked = [];
  res.forEach((r, i) => {
    const key = keys[i].replace(/\.[^.]+$/, '');
    const b = JSON.parse(fs.readFileSync(path.join(SAMPLES, `${key}.json`), 'utf8'));
    if (!b.manga) { assert.equal(r.manga, false, `${key}：原型不走漫畫路線的仍不走`); return; }
    base += 1;
    const hit = b.boxes.filter((x) => r.regions.some((q) => iou(x, q.box) >= 0.8)).length;
    boxes += b.boxes.length;
    kept += hit;
    if (r.manga) { still += 1; boxesStill += b.boxes.length; keptStill += hit; } else blocked.push(`${key}(${r.why})`);
  });
  t.diagnostic(`走漫畫路線 ${still}/${base}；被擋 ${blocked.join(' ') || '無'}；台詞框保留（全部）${kept}/${boxes}、（仍走的頁）${keptStill}/${boxesStill}`);
  assert.ok(still >= Math.ceil(base * 0.85), `走漫畫路線 ${still}/${base}`);
  assert.ok(keptStill >= Math.ceil(boxesStill * 0.95), `仍走的頁台詞框保留 ${keptStill}/${boxesStill}`);
});
