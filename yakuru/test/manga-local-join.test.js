'use strict';
// 接縫：上下兩張圖靠縫的一條接起來找字、讀字、貼字，回兩片補丁（plans/yakuru-webtoon-join.md〈設計一〉第 4、8 節）。真 Python、假模型，案例在 test-fixtures/manga_local_join_cases.py。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ir = require('../image-render');

const VENV = process.env.IMT_TEST_PYTHON || ir.defaultInterpreterPath(process.env);
const SKIP = !(VENV && fs.existsSync(VENV)) && '本機沒有 venv';
const CASES = path.join(__dirname, '..', 'test-fixtures', 'manga_local_join_cases.py');

function run(name) {
  const r = spawnSync(VENV, ['-I', '-B', CASES, name], { encoding: 'utf8', cwd: os.tmpdir(), windowsHide: true, timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}
const check = (title, name, fn) => test(title, { skip: SKIP }, () => fn(run(name)));

const skips = (r) => r.blocks.map((b) => b[1]).sort();
const no = (r, why) => assert.deepEqual([r.joined, r.why, r.blocks], [false, why, []]);

check('對話框橫過縫：接起來；同一個框裡的兩塊都翻，框外的塊都標 outside；一次找字、回應的欄位照介面', 'crossing', (r) => {
  assert.deepEqual([r.joined, r.why, r.canvas, r.seen], [true, null, { width: 600, height: 1200, seam: 600 }, [[1200, 600]]]);
  assert.deepEqual(r.keys, ['blocks', 'canvas', 'joined', 'why']);
  assert.deepEqual(skips(r), [null, null, 'outside', 'outside']);
  assert.deepEqual(r.ids, [1, 2, 3, 4]);
  r.blocks.forEach(([box, skip], i) => assert.equal(r.src[i] !== '', skip === null, String(box)));
  assert.ok(r.blocks.some(([box, skip]) => skip === null && box[1] < 600 && box[3] > 600));
});

check('上下兩個對話框只是靠得近、被框成一個：沒有東西橫過縫，不接', 'two_near', (r) => no(r, 'no-cross'));

check('縫落在兩個字中間：對話框橫過縫就接；飄字沒有筆畫橫過縫，不接', 'between_chars', (r) => {
  assert.deepEqual([r.bubble.joined, skips(r.bubble)], [true, [null]]);
  no(r.free, 'no-cross');
});

check('框外的字切在縫上：沒有字級就不接；有字級才分得出擬聲', 'free_text', (r) => {
  no(r.noFonts, 'no-cross');
  assert.deepEqual([r.fonts.joined, r.below.joined], [true, true]);
  no(r.sfx, 'skipped');
  no(r.bigTalk, 'skipped');
});

check('跨縫的框又碰到外側邊：不接；框在兩條裡面的照接', 'outer', (r) => {
  no(r.below, 'outer');
  no(r.thin, 'outer');
  assert.equal(r.fits.joined, true);
});

check('像素接不起來就不找字：不相干的兩張、只有上張有東西、兩邊不同色；整列同色也沒有東西橫過縫', 'rows', (r) => {
  assert.deepEqual(r, { same: [false, 'no-cross', 1], strangers: [false, 'rows', 0], half: [false, 'rows', 0], flat: [false, 'no-cross', 0], colors: [false, 'rows', 0] });
});

check('兩張各自壓過 JPEG、寬度不同也接得起來；同一張圖錯開就接不起來', 'jpeg_rows', (r) => {
  assert.deepEqual(r, { same: 'no-cross', wide: 'no-cross', narrow: 'no-cross', shifted: 'rows' });
});

check('跨縫的塊都不該翻（只有標點、讀不清的韓文）：不接', 'skipped', (r) => {
  no(r.marks, 'skipped');
  no(r.korean, 'skipped');
});

// plans/yakuru-webtoon-join.md〈設計一〉第 4 節
check('框外的字：完整落在一張裡、單張自成一塊的標題，不併進跨縫的那塊，補丁也不蓋到它；同一個對話框裡的照舊一起翻', 'alone', (r) => {
  const split = [[1, 'outside', false, false], [1, null, true, true]];
  for (const k of ['title', 'below', 'inside']) assert.deepEqual([r[k].joined, r[k].blocks, r[k].ids, r[k].onTitle, r[k].onText], [true, split, [1, 2], 0, true], k);
  // 單張裡和切到的半行本來就是一塊的、單張沒找到的：照接起來那條的分法（plans/yakuru-webtoon-join.md）
  for (const k of ['half', 'unseen', 'bubble']) assert.deepEqual([r[k].joined, r[k].blocks], [true, [[2, null, true, true]]], k);
  // 接起來那條把兩行框成一個（inside）也要切開；切不開的不接（plans/yakuru-webtoon-join.md）
  assert.deepEqual([r.stuck.joined, r.stuck.why, r.stuck.blocks], [false, 'no-cross', []]);
  // 只有框外的字才多看兩張單張（plans/yakuru-webtoon-join.md）
  assert.deepEqual([r.bubble.finds, r.title.finds], [1, 3]);
});

// plans/yakuru-webtoon-join.md〈設計一〉第 4 節
check('框外的字：下張比上張寬或窄，下張裡自成一塊的標題一樣認得出來、不併進跨縫的那塊', 'alone_widths', (r) => {
  const split = [true, null, [[1, 'outside', false, false], [1, null, true, true]]];
  assert.deepEqual(r, { wide: split, narrow: split });
});

check('補丁：框外與別塊的字全透明，框內整片不透明、蓋掉單張貼的半句，框線不變，譯文上下都有', 'patches', (r) => {
  assert.deepEqual([r.drawnIds.length, r.alphas, r.outside, r.corner, r.center, r.near, r.red], [1, [0, 255], 0, 0, [255, 255], 0, 0]);
  assert.deepEqual([r.changed, r.ring], [[true, true], 0]);
  const [up, lo] = r.tight;
  assert.ok(up[3] === 600 && lo[1] === 0 && up[1] > 415 && lo[3] < 205, JSON.stringify(r.tight));
  assert.deepEqual([r.keys, r.stats], [[['device', 'drawnIds', 'ok', 'originals', 'patches', 'stats'], ['base64', 'box']], [1, 1]]);
});

// plans/yakuru-webtoon-join.md〈設計一〉第 4 節
check('補丁：蓋住框線、伸進對話框的東西被單張弄髒了，也蓋回原樣；四角與框外不蓋', 'notch', (r) => {
  assert.deepEqual(r, { joined: true, red: 0, back: true, corner: 0, outside: 0 });
});

check('兩張寬度不同：下張的補丁用下張自己的像素，沒改的地方和原圖逐像素相同', 'widths', (r) => {
  assert.deepEqual([r.joined, r.canvas], [true, { width: 600, height: 1200, seam: 600 }]);
  assert.deepEqual(r.span, [r.box[0], r.box[1], r.box[2] - 1, r.box[3] - 1]);
  assert.ok(r.box[0] >= 150 && r.box[2] <= 600 && r.box[1] === 0 && r.box[3] > 200 && r.box[3] <= 300, JSON.stringify(r.box));
  assert.ok(r.same > 0.4, String(r.same));
});

check('沒有要改的那一邊是 null；一塊都沒畫的兩邊都是 null', 'one_side', (r) => {
  assert.deepEqual(r, { none: [{ above: null, below: null }, { above: null, below: null }], noneDrawn: [], up: [[true, true], [true, true]] });
});

check('透明底的圖：有畫的地方整片不透明、蓋掉單張貼的半句，補丁和不透明圖的逐像素相同，範圍外照樣透明', 'transparent', (r) => {
  const same = { same: true, alphas: [0, 255], red: 0, holes: 0, corner: 0 };
  assert.deepEqual(r.bubble, same);
  // 框外的字：補丁範圍只有字框外擴一點，半句那兩塊紅色超出範圍的部分不算（plans/yakuru-webtoon-join.md）
  assert.deepEqual([r.free.same, r.free.alphas, r.free.corner], [true, [0, 255], 0]);
});

check('originals：和補丁同框、同不透明範圍，內容是收到的原圖；疊在貼了半句的單張譯圖上就回到原文（兩張不同寬、透明底也一樣）', 'originals', (r) => {
  const same = { box: true, alpha: true, pixels: true, blank: 0, drawn: true, red: 0, keys: ['base64', 'box'] };
  for (const [name, sides] of Object.entries(r)) assert.deepEqual(sides, [same, same], name);
});

check('各取靠縫的一條：高過寬的只取一條、補丁的位置加回去；高不到寬的整張拿', 'short_images', (r) => {
  assert.deepEqual([r.joined, r.canvas, r.seen], [true, { width: 600, height: 860, seam: 600 }, [[860, 600]]]);
  assert.ok(r.above[1] > 900 && r.above[3] === 1100 && r.below[1] === 0 && r.below[3] < 260, JSON.stringify([r.above, r.below]));
});

check('協定：少一邊、尺寸不符、字級不對、框在圖外都回固定短標記；單張的 render 不收 outside', 'protocol', (r) => {
  assert.deepEqual([r.joined, r.drawn], [true, [1]]);
  assert.deepEqual([r.missing, r.size, r.blocks, r.plain], [['RENDER_FAILED', 'below'], ['RENDER_FAILED', 'size-mismatch'], ['RENDER_FAILED', 'box'], ['RENDER_FAILED', 'enum']]);
  for (const f of r.fonts) assert.deepEqual(f, ['RENDER_FAILED', 'fonts']);
});
