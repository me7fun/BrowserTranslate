'use strict';
// tools/manga-compare（開發用的漫畫比較工具，不進產品路徑）：算分、格式檢查、合成候選框、圖檔頭、並排頁。
// 全部用自編的小資料，不讀 repo 外的樣本、不跑 Python。
const test = require('node:test');
const assert = require('node:assert/strict');

const S = require('../tools/manga-compare/score');
const { buildPage, esc } = require('../tools/manga-compare/page');
const { parseArgs, strWidth } = require('../tools/manga-compare/cli');

const T = (id, box, extra = {}) => ({ id, box, kind: 'say', translate: true, text: null, ...extra });
const N = (id, box, extra = {}) => ({ id, box, kind: 'sfx', translate: false, text: null, ...extra });
const ref = (blocks) => ({ page: 'p', source: 'human', blocks });
const run = (blocks, extra = {}) => ({ page: 'p', run: 'r', blocks, ...extra });

test('聯集面積：重疊只算一次；包含、相鄰、零面積都對；覆蓋率先裁到目標裡再算聯集', () => {
  assert.equal(S.unionArea([]), 0);
  assert.equal(S.unionArea([[0, 0, 10, 10]]), 100);
  assert.equal(S.unionArea([[0, 0, 10, 10], [5, 0, 15, 10]]), 150, '重疊的 50 不算兩次');
  assert.equal(S.unionArea([[0, 0, 10, 10], [2, 2, 4, 4]]), 100, '被包含');
  assert.equal(S.unionArea([[0, 0, 10, 10], [10, 0, 20, 10]]), 200, '相鄰');
  assert.equal(S.unionArea([[0, 0, 10, 10], [0, 0, 10, 10], [0, 0, 10, 10]]), 100, '三個一樣的');
  assert.equal(S.unionArea([[0, 0, 10, 10], [5, 5, 5, 20]]), 100, '零面積的框不算');
  assert.equal(S.unionArea([[0, 0, 2.5, 4], [1.5, 0, 4, 4]]), 16, '小數座標');
  // 目標 0..10，兩框各蓋左半與中段（重疊 2..5）→ 聯集蓋住 0..8 → 0.8
  assert.equal(S.coverByUnion([0, 0, 10, 10], [[-5, 0, 5, 10], [2, 0, 8, 10]]), 0.8);
  assert.equal(S.coverByUnion([0, 0, 10, 10], [[20, 20, 30, 30]]), 0);
  assert.equal(S.cover([0, 0, 10, 10], [5, 5, 20, 20]), 0.25);
  assert.equal(S.iou([0, 0, 10, 10], [5, 0, 15, 10]), 50 / 150);
});

test('找字：剛好蓋住一半＝found、差一點＝missed；多個框的聯集也算（重疊不重複計）', () => {
  const r = ref([T(1, [0, 0, 10, 10]), T(2, [100, 0, 110, 10]), T(3, [200, 0, 210, 10])]);
  const d = run([
    { id: 1, box: [0, 0, 5, 10] },                           // 剛好 0.5
    { id: 2, box: [100, 0, 104.9, 10] },                     // 0.49
    { id: 3, box: [200, 0, 204, 10] }, { id: 4, box: [202, 0, 206, 10] },   // 聯集 0..6 → 0.6（單框都只有 0.4）
  ]);
  const s = S.scoreDetect(r, d);
  assert.equal(s.refN, 3);
  assert.equal(s.found, 2);
  assert.deepEqual(s.missed, [2]);
  assert.ok(Math.abs(s.covers[3] - 0.6) < 1e-12);
  assert.equal(s.recall, 2 / 3);
  // 中性塊（translate:false）不計入應找，沒框到也不算漏
  const s2 = S.scoreDetect(ref([T(1, [0, 0, 10, 10]), N(2, [50, 50, 60, 60])]), run([{ box: [0, 0, 10, 10] }]));
  assert.equal(s2.refN, 1);
  assert.deepEqual(s2.missed, []);
});

test('找字：split＝一個參考塊被 ≥2 個框各蓋住 ≥20%；merged＝一個框各蓋住 ≥2 個該翻的塊 ≥50%（中性塊不算）', () => {
  const r = ref([T(1, [0, 0, 10, 10]), T(2, [20, 0, 30, 10]), T(3, [40, 0, 50, 10]), N(4, [60, 0, 70, 10])]);
  const d = run([
    { id: 1, box: [0, 0, 2, 10] }, { id: 2, box: [2, 0, 10, 10] },    // 塊 1：0.2＋0.8 → split
    { id: 3, box: [20, 0, 21.9, 10] }, { id: 4, box: [22, 0, 30, 10] }, // 塊 2：0.19＋0.8 → 不算 split
    { id: 5, box: [45, 0, 70, 10] },                                   // 蓋住塊 3 一半、中性塊 4 全部 → 不算 merged
    { id: 6, box: [0, 20, 10, 30] },
  ]);
  const s = S.scoreDetect(r, d);
  assert.deepEqual(s.split, [1]);
  assert.deepEqual(s.merged, []);
  const s2 = S.scoreDetect(ref([T(1, [0, 0, 10, 10]), T(2, [20, 0, 30, 10]), T(3, [40, 0, 50, 10])]), run([{ id: 9, box: [5, 0, 25, 10] }, { id: 8, box: [0, 0, 50, 10] }]));
  assert.deepEqual(s2.merged, [[9, [1, 2]], [8, [1, 2, 3]]]);
  assert.equal(s2.found, 3, 'merged 不影響 found');
});

test('找字：extra＝框被所有參考塊聯集蓋住 <20%；框到中性塊的算 neutral 不算 extra；其餘是 hit', () => {
  const r = ref([T(1, [0, 0, 10, 10]), N(2, [100, 0, 110, 10])]);
  const d = run([
    { id: 1, box: [0, 0, 10, 10] },          // hit
    { id: 2, box: [100, 0, 110, 10] },       // neutral
    { id: 3, box: [200, 0, 210, 10] },       // 空白處 → extra
    { id: 4, box: [8, 0, 18, 10] },          // 20% 在參考塊上 → 剛好不是 extra（hit）
    { id: 5, box: [8.1, 0, 18.1, 10] },      // 19% → extra
    { id: 6, box: [95, 0, 105, 10] },        // 一半在中性塊 → neutral
  ]);
  const s = S.scoreDetect(r, d);
  assert.deepEqual(s.hit, [1, 4]);
  assert.deepEqual(s.neutral, [2, 6]);
  assert.deepEqual(s.extra, [3, 5]);
  assert.equal(s.detN, 6);
});

test('找字：沒有參考答案的頁回 noRef、不計入總分；run 的框沒帶 id 時依序補 1、2、3', () => {
  assert.deepEqual(S.scoreDetect(null, run([{ box: [0, 0, 1, 1] }, { box: [2, 2, 3, 3] }])), { noRef: true, detN: 2 });
  assert.deepEqual(S.scoreOcr(null, run([])), { noRef: true });
  const s = S.scoreDetect(ref([T('a', [0, 0, 10, 10])]), run([{ box: [50, 50, 60, 60] }, { box: [0, 0, 10, 10] }]));
  assert.deepEqual(s.extra, [1]);
  assert.deepEqual(s.hit, [2]);
  const sum = S.summarize([
    { present: true, det: S.scoreDetect(null, run([{ box: [0, 0, 1, 1] }])), ocr: null, ms: 10 },
    { present: true, det: s, ocr: null, ms: 30 },
  ]);
  assert.equal(sum.scored, 1);
  assert.equal(sum.refN, 1);
  assert.equal(sum.detN, 3);
});

test('normalizeText：NFKC、去空白換行、點點與省略號、波浪號、長音與橫線；平假名片假名不互轉、不去標點', () => {
  const n = S.normalizeText;
  assert.equal(n('ＡＢＣ１２３'), 'ABC123');
  assert.equal(n('ｶﾞｯ'), 'ガッ', '半形片假名 → 全形（NFKC）');
  assert.equal(n(' あ い\nう\r\n\tえ　お '), 'あいうえお');
  assert.equal(n('そんな…'), 'そんな…');
  assert.equal(n('そんな……'), 'そんな…', '兩個省略號（NFKC 拆成 6 個點）合成一個');
  assert.equal(n('そんな‥'), 'そんな…');
  assert.equal(n('そんな・・・'), 'そんな…');
  assert.equal(n('そんな...'), 'そんな…');
  assert.equal(n('そんな..'), 'そんな…');
  assert.equal(n('ア・イ'), 'ア・イ', '單一個中點不動');
  assert.equal(n('3.14'), '3.14', '單一個點不動');
  assert.equal(n('えー〜'), 'えー〜');
  assert.equal(n('えー～'), 'えー〜');
  assert.equal(n('え―'), 'えー');
  assert.equal(n('え—'), 'えー');
  assert.equal(n('え－'), 'えー');
  assert.equal(n('なに！？'), 'なに!?');
  assert.equal(n('なに!?'), 'なに!?');
  assert.notEqual(n('あ'), n('ア'));
  assert.equal(n('「え、」'), '「え、」');
  assert.equal(n(null), '');
});

test('編輯距離：以 Unicode 字元為單位（代理對算一個字）', () => {
  assert.equal(S.editDistance('', ''), 0);
  assert.equal(S.editDistance('abc', ''), 3);
  assert.equal(S.editDistance('', 'あい'), 2);
  assert.equal(S.editDistance('kitten', 'sitting'), 3);
  assert.equal(S.editDistance('𠮷野家', '吉野家'), 1, '𠮷 是代理對，換成吉只差 1');
  assert.equal(S.editDistance('𠮷', ''), 1);
  assert.equal(S.editDistance('あいう', 'あう'), 1);
  const marks = S.diffMarks('あいう', 'あxうy');
  assert.deepEqual(marks.map((m) => m.bad), [false, true, false, true]);
  assert.deepEqual(S.diffMarks('𠮷野', '𠮷野').map((m) => m.ch), ['𠮷', '野']);
});

test('閱讀順序：直書由右而左；同一欄（中心 x 差小於框寬中位數的一半）由上而下', () => {
  const b = (id, x0, y0) => ({ id, box: [x0, y0, x0 + 20, y0 + 50] });
  // 框寬中位數 20 → 門檻 10：中心 x 差 < 10 視為同一欄
  const order = S.readingOrder([b('left', 0, 0), b('rightLow', 100, 200), b('rightHigh', 105, 0), b('mid', 50, 0)]);
  assert.deepEqual(order.map((x) => x.id), ['rightHigh', 'rightLow', 'mid', 'left']);
  const order2 = S.readingOrder([b('a', 100, 200), b('b', 89, 0)]);
  assert.deepEqual(order2.map((x) => x.id), ['a', 'b'], '差 11 ≥ 10 → 不同欄，x 大的在前');
});

test('讀字：參考塊對到蓋住它 ≥20% 的框、照閱讀順序接字；漏塊、text:null 與中性塊不計分；CER、扣漏塊 CER、全對率', () => {
  const r = ref([
    T(1, [100, 0, 140, 100], { text: 'あいうえ' }),     // 兩個框（右欄「あい」、左欄「うえ」）
    T(2, [0, 0, 20, 100], { text: 'かき' }),           // 讀錯一字
    T(3, [300, 0, 320, 100], { text: 'さしす' }),       // 沒框 → 漏塊
    T(4, [400, 0, 420, 100], { text: null }),          // 不算讀字
    N(5, [500, 0, 520, 100], { text: 'ドン' }),         // 中性塊不算讀字
    T(6, [600, 0, 620, 100], { text: 'たち' }),          // 全對
  ]);
  const d = run([
    { id: 1, box: [100, 0, 120, 100], text: 'うえ' },
    { id: 2, box: [120, 0, 140, 100], text: 'あい' },
    { id: 3, box: [0, 0, 20, 100], text: 'かく' },
    { id: 4, box: [400, 0, 420, 100], text: 'xx' },
    { id: 5, box: [500, 0, 520, 100], text: 'yy' },
    { id: 6, box: [600, 0, 620, 100], text: 'た ち' },
    { id: 7, box: [139, 0, 160, 100], text: 'zz' },   // 只蓋住塊 1 的 2.5% → 不接進來
  ]);
  const o = S.scoreOcr(r, d);
  assert.deepEqual(o.blocks.map((b) => [b.refId, b.got, b.dist, b.len, b.missing]), [
    [1, 'あいうえ', 0, 4, false], [2, 'かく', 1, 2, false], [3, null, 3, 3, true], [6, 'たち', 0, 2, false],
  ]);
  assert.equal(o.n, 4);
  assert.equal(o.chars, 11);
  assert.equal(o.errors, 4);
  assert.equal(o.cer, 4 / 11);
  assert.equal(o.cerFound, 1 / 8);
  assert.equal(o.missingBlocks, 1);
  assert.equal(o.exact, 2);
  assert.equal(o.exactRate, 0.5);
  assert.equal(S.hasText(d), true);
  assert.equal(S.hasText(run([{ box: [0, 0, 1, 1] }])), false);
});

test('彙總與分組：找字只合計有參考的頁、讀字合計字數；耗時中位數與 p90；set／genre／每個 tag 各算一次', () => {
  assert.equal(S.median([3, 1, 2]), 2);
  assert.equal(S.median([4, 1, 2, 3]), 2.5);
  assert.equal(S.percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 90), 9);
  assert.equal(S.percentile([5], 90), 5);
  assert.equal(S.median([]), null);
  const pages = [
    { id: 'p1', file: 'pages/p1.png', w: 100, h: 100, set: 'old', genre: 'shounen', tags: ['dark', 'sfx'] },
    { id: 'p2', file: 'pages/p2.png', w: 100, h: 100, set: 'new', genre: null, tags: ['dark'], extra: '沒看過的欄位' },
    { id: 'p3', file: 'pages/p3.png', w: 100, h: 100, set: 'new', genre: null, tags: [] },
  ];
  const refs = {
    p1: { page: 'p1', blocks: [T(1, [0, 0, 10, 10], { text: 'あい' }), T(2, [50, 0, 60, 10], { text: 'う' })] },
    p2: { page: 'p2', blocks: [T(1, [0, 0, 10, 10], { text: 'かき' })] },
    p3: null,
  };
  const runs = {
    A: {
      p1: { doc: { page: 'p1', ms: 100, blocks: [{ box: [0, 0, 10, 10], text: 'あい' }] } },
      p2: { doc: { page: 'p2', ms: 300, blocks: [{ box: [0, 0, 10, 10], text: 'かく' }, { box: [80, 80, 90, 90], text: 'x' }] } },
      p3: { doc: { page: 'p3', ms: 200, blocks: [{ box: [0, 0, 5, 5] }] } },
    },
    B: { p1: null, p2: { error: '壞了' }, p3: null },
  };
  const sc = S.buildScore({ pages, refs, runs, runNames: ['A', 'B'] });
  const a = sc.summary.A;
  assert.equal(a.pages, 3); assert.equal(a.present, 3); assert.equal(a.scored, 2);
  assert.equal(a.refN, 3); assert.equal(a.found, 2); assert.equal(a.recall, 2 / 3);
  assert.equal(a.missed, 1); assert.equal(a.extra, 1);
  assert.deepEqual(a.ms, { n: 3, median: 200, p90: 300 });
  assert.equal(a.ocr.chars, 5); assert.equal(a.ocr.errors, 2); assert.equal(a.ocr.cer, 2 / 5);
  assert.equal(a.ocr.cerFound, 1 / 4); assert.equal(a.ocr.missingBlocks, 1); assert.equal(a.ocr.exactRate, 1 / 3);
  assert.equal(sc.summary.B.absent, 3); assert.equal(sc.summary.B.recall, null);
  assert.deepEqual(Object.keys(sc.groups.set), ['new', 'old']);
  assert.deepEqual(Object.keys(sc.groups.genre), [S.NONE_KEY, 'shounen']);
  assert.deepEqual(Object.keys(sc.groups.tag), [S.NONE_KEY, 'dark', 'sfx']);
  assert.equal(sc.groups.tag.dark.pages, 2, '一頁多個 tag 各算一次');
  assert.equal(sc.groups.tag.dark.runs.A.refN, 3);
  assert.equal(sc.groups.tag.sfx.runs.A.refN, 2);
  assert.equal(sc.groups.set.new.runs.A.scored, 1);
  assert.equal(sc.pages[1].runs.B.error, '壞了');
  assert.equal(S.pageHasProblem(sc.pages[0]), true, 'p1 漏了一塊');
  assert.equal(S.pageHasProblem(sc.pages[2]), false, '沒有參考的頁不算有問題');
});

test('兩個 run 比較：CER 差 ≤ 2 個百分點（含剛好 2）＝差不多；超過才分高下；有一邊沒讀字分數＝無法比較', () => {
  const s = (cer) => ({ ocr: { cer } });
  assert.equal(S.CLOSE_PP, 2);
  assert.equal(S.compareOcr('a', s(0.10), 'b', s(0.12)).verdict, 'close');
  assert.equal(S.compareOcr('a', s(0.12), 'b', s(0.10)).verdict, 'close');
  assert.equal(S.compareOcr('a', s(0.07), 'b', s(0.09)).verdict, 'close', '浮點誤差不能讓剛好 2 翻面');
  const c = S.compareOcr('a', s(0.10), 'b', s(0.1201));
  assert.equal(c.verdict, 'a-better');
  assert.equal(c.label, 'a 較好');
  assert.equal(S.compareOcr('a', s(0.2), 'b', s(0.05)).verdict, 'b-better');
  assert.equal(S.compareOcr('a', s(0.2), 'b', { ocr: null }).verdict, 'n/a');
});

test('validateRun：只有 page 與 blocks[].box 必填；壞資料給明確訊息', () => {
  assert.deepEqual(S.validateRun({ page: 'p', blocks: [] }), { ok: true, errors: [] });
  assert.equal(S.validateRun({ page: 'p', run: 'r', step: 'ocr', model: 'm', ms: 1.5, image: 'img/p.png',
    blocks: [{ id: 1, box: [0, 0, 1.5, 2], kind: 'bubble', dir: 'v', score: 0.9, text: 'あ', extra: 1 }] }).ok, true);
  const bad = (obj, re, opts) => {
    const v = S.validateRun(obj, opts);
    assert.equal(v.ok, false, JSON.stringify(obj));
    assert.ok(v.errors.some((e) => re.test(e)), `${v.errors.join('；')} 應含 ${re}`);
  };
  bad(null, /JSON 物件/);
  bad({ blocks: [] }, /page 必填/);
  bad({ page: 'p' }, /blocks 必填/);
  bad({ page: 'q', blocks: [] }, /和檔名的「p」不同/, { pageId: 'p' });
  bad({ page: 'p', blocks: [{}] }, /blocks\[0\]\.box/);
  bad({ page: 'p', blocks: [{ box: [0, 0, 1] }] }, /4 個數字/);
  bad({ page: 'p', blocks: [{ box: [0, 0, 1, 'x'] }] }, /4 個數字/);
  bad({ page: 'p', blocks: [{ box: [5, 0, 1, 1] }] }, /右下要大於左上/);
  bad({ page: 'p', blocks: [{ box: [-1, 0, 1, 1] }] }, /負座標/);
  bad({ page: 'p', blocks: [{ box: [0, 0, 1, 1], dir: 'x' }] }, /dir/);
  bad({ page: 'p', blocks: [{ box: [0, 0, 1, 1], text: 3 }] }, /text/);
  bad({ page: 'p', blocks: [{ id: 1, box: [0, 0, 1, 1] }, { id: 1, box: [0, 0, 1, 1] }] }, /id 重複/);
  bad({ page: 'p', step: 'x', blocks: [] }, /step/);
  bad({ page: 'p', ms: -1, blocks: [] }, /ms/);
  bad({ page: 'p', image: '../x.png', blocks: [] }, /image/);
  bad({ page: 'p', image: 'C:/x.png', blocks: [] }, /image/);
  // 參考答案：translate 一定要是布林（草稿才收 null）、id 必填
  assert.equal(S.validateRef(ref([T(1, [0, 0, 1, 1])])).ok, true);
  assert.equal(S.validateRef(ref([{ id: 1, box: [0, 0, 1, 1], translate: null }])).ok, false);
  assert.equal(S.validateRef(ref([{ id: 1, box: [0, 0, 1, 1], translate: null }]), { draft: true }).ok, true);
  assert.match(S.validateRef(ref([{ box: [0, 0, 1, 1], translate: true }])).errors.join(), /id 必填/);
});

test('union：IoU ≥ 0.5 的框併成一塊（取聯集外框、記來源），其餘各自一塊；依閱讀順序重編 id；ref 草稿格式', () => {
  const draft = S.unionBlocks('p', [
    { name: 'a', blocks: [{ box: [100, 0, 120, 100] }, { box: [0, 0, 20, 50] }] },
    { name: 'b', blocks: [{ box: [102, 2, 122, 102] }, { box: [0, 60, 20, 100] }, { box: [200, 0, 210, 10] }] },
  ]);
  assert.equal(draft.source, 'draft');
  assert.deepEqual(draft.blocks.map((b) => [b.id, b.box, b.from]), [
    [1, [200, 0, 210, 10], ['b']],
    [2, [100, 0, 122, 102], ['a', 'b']],
    [3, [0, 0, 20, 50], ['a']],
    [4, [0, 60, 20, 100], ['b']],
  ]);
  for (const b of draft.blocks) { assert.equal(b.translate, null); assert.equal(b.text, null); }
  assert.equal(S.validateRef(draft, { pageId: 'p', draft: true }).ok, true);
  // IoU 剛好 0.5 也併（[0,0,10,10] 與 [0,0,10,5]：交 50／聯 100）
  assert.equal(S.unionBlocks('p', [{ name: 'a', blocks: [{ box: [0, 0, 10, 10] }] }, { name: 'b', blocks: [{ box: [0, 0, 10, 5] }] }]).blocks.length, 1);
});

test('圖檔頭：PNG 與 JPEG 的寬高（自造最小檔頭）；認不得的回 null', () => {
  const png = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png, 0);
  png.writeUInt32BE(13, 8); png.write('IHDR', 12, 'latin1');
  png.writeUInt32BE(898, 16); png.writeUInt32BE(1308, 20);
  assert.deepEqual(S.parseImageSize(png), { type: 'png', width: 898, height: 1308 });
  // JPEG：SOI、APP0（長 16）、填充 FF、DQT（長 4）、SOF2（progressive，高 799、寬 548）
  const jpg = Buffer.from([
    0xff, 0xd8,
    0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 1, 1, 0, 0, 1, 0, 1, 0, 0,
    0xff, 0xff, 0xdb, 0x00, 0x04, 0x00, 0x00,
    0xff, 0xc2, 0x00, 0x11, 0x08, 0x03, 0x1f, 0x02, 0x24, 0x03,
  ]);
  assert.deepEqual(S.parseImageSize(jpg), { type: 'jpeg', width: 548, height: 799 });
  // DHT（C4）不是 SOF，要跳過
  const jpg2 = Buffer.from([0xff, 0xd8, 0xff, 0xc4, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x0a, 0x00, 0x14, 0x03]);
  assert.deepEqual(S.parseImageSize(jpg2), { type: 'jpeg', width: 20, height: 10 });
  assert.equal(S.parseImageSize(Buffer.from('GIF89a......')), null);
  assert.equal(S.parseImageSize(Buffer.from([0xff, 0xd8, 0xff, 0xda, 0x00, 0x02])), null, 'SOF 之前就到影像資料');
  assert.equal(S.parseImageSize(png.subarray(0, 20)), null, '檔頭不完整');
});

test('並排頁：樣本文字全部跳脫、圖片用相對路徑（不內嵌）、每個 run 一欄（有結果圖再多一欄）、沒參考的頁照樣顯示', () => {
  const evil = '<script>alert(1)</script>';
  const pages = [
    { id: 'p<1>', file: 'pages/p 1.png', w: 200, h: 100, set: 'old', genre: null, tags: [evil], note: evil },
    { id: 'p2', file: 'pages/p2.jpg', w: 200, h: 100, set: 'old', genre: 'shoujo', tags: [] },
  ];
  const refs = { 'p<1>': { page: 'p<1>', source: 'human', blocks: [T(1, [0, 0, 50, 50], { text: evil, note: evil }), N(2, [100, 0, 150, 50])] }, p2: null };
  const runs = {
    A: { 'p<1>': { doc: { page: 'p<1>', model: evil, blocks: [{ box: [0, 0, 50, 50], text: evil }] } }, p2: { doc: { page: 'p2', blocks: [] } } },
    B: { 'p<1>': { doc: { page: 'p<1>', image: 'img/p 1.png', blocks: [{ box: [150, 60, 190, 90], kind: evil }] }, imageExists: true }, p2: null },
  };
  const score = S.buildScore({ pages, refs, runs, runNames: ['A', 'B'], meta: { generatedAt: 'now', root: 'C:\\x<y>' } });
  const html = buildPage(score);
  assert.ok(!html.includes('<script>alert'), '樣本裡的 <script> 不能原樣出現');
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.equal((html.match(/<script>/g) || []).length, 1, '只有頁面自己的一段 script');
  assert.ok(!/src="(data:|https?:|[A-Za-z]:|\/)/.test(html), '圖片不內嵌、不用絕對路徑');
  assert.ok(html.includes('src="../../pages/p%201.png"'));
  assert.ok(html.includes('src="../../runs/B/img/p%201.png"'), '結果圖相對於 out/<名稱>/');
  const card1 = html.split('<section class="card"')[1];
  assert.equal((card1.match(/<div class="col">/g) || []).length, 4, '參考欄＋A＋B＋B 的結果圖');
  const card2 = html.split('<section class="card"')[2];
  assert.equal((card2.match(/<div class="col">/g) || []).length, 3, '參考欄＋A＋B（沒有結果檔也佔一欄）');
  assert.ok(card2.includes('還沒有參考答案'));
  assert.ok(html.includes('viewBox="0 0 200 100"'), 'SVG 的 viewBox＝原圖寬高');
  assert.ok(!/https?:\/\//.test(html), '不連網');
  assert.equal(esc(`"'&`), '&quot;&#39;&amp;');
});

test('CLI：參數解析與中文字寬', () => {
  assert.deepEqual(parseArgs(['score', '--set', 'x', '--runs', 'a,b']), { cmd: 'score', opts: { set: 'x', runs: 'a,b' } });
  assert.throws(() => parseArgs(['score', '--bogus', '1']), /不認得的參數/);
  assert.throws(() => parseArgs(['score', '--set']), /後面要接值/);
  assert.equal(strWidth('ab漫畫'), 6);
});
