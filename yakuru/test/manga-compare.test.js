'use strict';
// tools/manga-compare（開發用的漫畫比較工具，不進產品路徑）：算分、格式檢查、合成候選框、圖檔頭、並排頁、CLI。
// 全部用自編的小資料，不讀 repo 外的樣本、不跑 Python（CLI 測試在 os.tmpdir() 自造最小樣本集）。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const S = require('../tools/manga-compare/score');
const { buildPage, esc } = require('../tools/manga-compare/page');
const { parseArgs, strWidth } = require('../tools/manga-compare/cli');

const CLI = path.join(__dirname, '..', 'tools', 'manga-compare', 'cli.js');

const T = (id, box, extra = {}) => ({ id, box, kind: 'say', translate: true, text: null, ...extra });
const N = (id, box, extra = {}) => ({ id, box, kind: 'sfx', translate: false, text: null, ...extra });
const ref = (blocks) => ({ page: 'p', source: 'human', blocks });
const run = (blocks, extra = {}) => ({ page: 'p', run: 'r', blocks, ...extra });
// 參考答案原封不動當 run（框、字、方向都照抄）
const refAsRun = (r) => run(r.blocks.map((b) => ({ id: b.id, box: b.box, ...(typeof b.text === 'string' ? { text: b.text } : {}), ...(b.dir ? { dir: b.dir } : {}) })));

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

test('找字：剛好蓋住一半＝found、差一點就不是 found；多個框的聯集也算（重疊不重複計）', () => {
  const r = ref([T(1, [0, 0, 10, 10]), T(2, [100, 0, 110, 10]), T(3, [200, 0, 210, 10])]);
  const d = run([
    { id: 1, box: [0, 0, 5, 10] },                           // 剛好 0.5
    { id: 2, box: [100, 0, 104.9, 10] },                     // 0.49（框整個在塊裡 → partial）
    { id: 3, box: [200, 0, 204, 10] }, { id: 4, box: [202, 0, 206, 10] },   // 聯集 0..6 → 0.6（單框都只有 0.4）
  ]);
  const s = S.scoreDetect(r, d);
  assert.equal(s.refN, 3);
  assert.equal(s.found, 2);
  assert.deepEqual(s.partial, [2]);
  assert.deepEqual(s.missed, []);
  assert.ok(Math.abs(s.covers[3] - 0.6) < 1e-12);
  assert.equal(s.recall, 2 / 3);
  assert.equal(s.recallLoose, 1);
  // 中性塊（translate:false）不計入應找，沒框到也不算漏
  const s2 = S.scoreDetect(ref([T(1, [0, 0, 10, 10]), N(2, [50, 50, 60, 60])]), run([{ box: [0, 0, 10, 10] }]));
  assert.equal(s2.refN, 1);
  assert.deepEqual(s2.missed, []);
});

test('找字 partial：參考框比字寬鬆、框緊貼著字 → partial 不是漏；框只沾到邊（自身大半在塊外）→ 漏；PARTIAL_COVER 0.2 的邊界', () => {
  assert.equal(S.PARTIAL_COVER, 0.2);
  assert.equal(S.OWN_COVER, 0.5);
  const r = ref([T(1, [0, 0, 100, 100])]);
  const one = (box) => S.scoreDetect(r, run([{ id: 1, box }]));
  // 參考框寬一圈、框緊貼字：蓋住 40%、框整個在塊裡 → partial
  let s = one([10, 10, 60, 90]);
  assert.deepEqual([s.found, s.partial, s.missed], [0, [1], []]);
  assert.equal(s.recall, 0); assert.equal(s.recallLoose, 1);
  // 框 30% 在塊上、但框自己只有 30% 在塊裡 → 漏（不是框比較緊，是框歪了）
  s = one([70, 0, 170, 100]);
  assert.deepEqual([s.partial, s.missed], [[], [1]]);
  // 框整個在塊裡、剛好蓋住 20% → partial；19% → 漏
  assert.deepEqual(one([0, 0, 20, 100]).partial, [1]);
  assert.deepEqual(one([0, 0, 19, 100]).missed, [1]);
  // 框自己剛好一半在塊裡（OWN_COVER 邊界）
  assert.deepEqual(one([60, 0, 140, 100]).partial, [1], '框 80 寬、40 在塊裡 → 0.5 → partial');
  assert.deepEqual(one([61, 0, 141, 100]).missed, [1], '39/80 < 0.5 → 漏');
});

test('找字：split 只計「主要歸屬這塊」的框（≥2 個、各蓋住 ≥20%）；merged＝一個框各蓋住 ≥2 個該翻的塊 ≥50%（中性塊不算）', () => {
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
  // MERGE_COVER 0.5 的邊界：一塊蓋 45%、另一塊 50% → 不算 merged
  const s3 = S.scoreDetect(ref([T(1, [0, 0, 10, 10]), T(2, [20, 0, 30, 10])]), run([{ id: 1, box: [5.5, 0, 25, 10] }]));
  assert.deepEqual(s3.merged, [], '0.45 < 0.5');
  // 鄰塊的框沾到邊不算 split：框 b 蓋住塊 1 的 20%，但它主要屬於塊 2（蓋住 100%）
  const s4 = S.scoreDetect(ref([T(1, [0, 0, 10, 10]), T(2, [10, 0, 20, 10])]), run([{ id: 'a', box: [0, 0, 10, 10] }, { id: 'b', box: [8, 0, 20, 10] }]));
  assert.deepEqual(s4.split, []);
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

test('normalizeText：NFKC、去空白換行與零寬字元、點點與省略號、波浪號、長音與各種橫線；漢字「一」不動；ー 和 〜 不合併', () => {
  const n = S.normalizeText;
  assert.equal(n('ＡＢＣ１２３'), 'ABC123');
  assert.equal(n('ｶﾞｯ'), 'ガッ', '半形片假名 → 全形（NFKC）');
  assert.equal(n(' あ い\nう\r\n\tえ　お '), 'あいうえお');
  assert.equal(n('あ\u200Bい\u200Cう\u200Dえ\uFEFFお'), 'あいうえお', '零寬字元去掉');
  assert.equal(n('あ\u00ADい\u2060う'), 'あいう', '軟連字號 U+00AD、字連接符 U+2060 去掉');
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
  for (const dash of ['―', '—', '－', '-', '–', '─', '\u2212', '\u2010', '\u2011']) assert.equal(n(`え${dash}`), 'えー', `${dash} → ー`);
  assert.notEqual(n('え〜'), n('えー'), 'ー 和 〜 不合併');
  assert.equal(n('一'), '一', '漢字「一」不能變長音');
  assert.equal(n('一一ー'), '一一ー');
  assert.notEqual(n('一'), n('ー'));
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

test('閱讀順序：直書由右而左、同欄由上而下；橫書（全部 dir:h）由上而下、同列由左而右', () => {
  const b = (id, x0, y0) => ({ id, box: [x0, y0, x0 + 20, y0 + 50] });
  // 框寬中位數 20 → 門檻 10：中心 x 差 < 10 視為同一欄
  const order = S.readingOrder([b('left', 0, 0), b('rightLow', 100, 200), b('rightHigh', 105, 0), b('mid', 50, 0)]);
  assert.deepEqual(order.map((x) => x.id), ['rightHigh', 'rightLow', 'mid', 'left']);
  const order2 = S.readingOrder([b('a', 100, 200), b('b', 89, 0)]);
  assert.deepEqual(order2.map((x) => x.id), ['a', 'b'], '差 11 ≥ 10 → 不同欄，x 大的在前');
  const h = (id, x0, y0) => ({ id, box: [x0, y0, x0 + 60, y0 + 20], dir: 'h' });
  // 框高中位數 20 → 門檻 10：中心 y 差 < 10 視為同一列
  assert.deepEqual(S.groupOrder([h('r2', 0, 40), h('r1right', 100, 5), h('r1left', 0, 0)]).map((x) => x.id), ['r1left', 'r1right', 'r2']);
  // 只要有一個不是 h 就照直書
  assert.deepEqual(S.groupOrder([h('a', 0, 0), { ...h('b', 100, 0), dir: 'v' }]).map((x) => x.id), ['b', 'a']);
});

test('讀字：群組配對、照閱讀順序接字；漏塊、text:null 的群不計分、中性塊不算；CER、扣漏塊 CER、全對率', () => {
  const r = ref([
    T(1, [100, 0, 140, 100], { text: 'あいうえ' }),     // 兩個框（右欄「あい」、左欄「うえ」）
    T(2, [0, 0, 20, 100], { text: 'かき' }),           // 讀錯一字
    T(3, [300, 0, 320, 100], { text: 'さしす' }),       // 沒框 → 漏塊
    T(4, [400, 0, 420, 100], { text: null }),          // 不計分（skipped）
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
    { id: 7, box: [139, 0, 160, 100], text: 'zz' },   // 只蓋住塊 1 的 2.5%、自身 1/21 在塊裡 → 不接進來
  ]);
  const o = S.scoreOcr(r, d);
  assert.deepEqual(o.groups.map((g) => [g.refIds, g.detIds, g.got, g.dist, g.len, g.missing, g.skipped]), [
    [[1], [2, 1], 'あいうえ', 0, 4, false, false],
    [[2], [3], 'かく', 1, 2, false, false],
    [[3], [], null, 3, 3, true, false],
    [[4], [4], 'xx', null, null, false, true],
    [[6], [6], 'たち', 0, 2, false, false],
  ]);
  assert.equal(o.n, 4);
  assert.equal(o.refBlocks, 4);
  assert.equal(o.chars, 11);
  assert.equal(o.errors, 4);
  assert.equal(o.cer, 4 / 11);
  assert.equal(o.cerFound, 1 / 8);
  assert.equal(o.missingBlocks, 1);
  assert.equal(o.exact, 2);
  assert.equal(o.exactRate, 0.5);
  assert.equal(o.skipped, 1);
  assert.equal(S.hasText(d), true);
  assert.equal(S.hasText(run([{ box: [0, 0, 1, 1] }])), false);
  // 框沒有 text 當空字串（不是跳過）
  const o2 = S.scoreOcr(ref([T(1, [0, 0, 10, 10], { text: 'あい' })]), run([{ box: [0, 0, 10, 10] }]));
  assert.deepEqual([o2.groups[0].got, o2.groups[0].dist, o2.cer, o2.missingBlocks], ['', 2, 1, 0]);
});

test('讀字配對門檻：框蓋住參考塊 ≥ MATCH_COVER(0.2) 就連（框自身大半在塊外也連）；0.19 不連', () => {
  assert.equal(S.MATCH_COVER, 0.2);
  const r = ref([T(1, [0, 0, 100, 100], { text: 'あいう' })]);
  // 蓋住 25%、框自己只有 25% 在塊裡 → 只靠 MATCH_COVER 連上
  const a = S.scoreOcr(r, run([{ id: 1, box: [75, 0, 175, 100], text: 'あいう' }]));
  assert.deepEqual([a.groups[0].missing, a.cer], [false, 0]);
  const b = S.scoreOcr(r, run([{ id: 1, box: [81, 0, 181, 100], text: 'あいう' }]));
  assert.deepEqual([b.groups[0].missing, b.cer], [true, 1]);
});

test('讀字重現 1（hr4-skillcard 的舊參考框）：參考答案原封不動當 run → CER 0、split 0', () => {
  const r = { page: 'hr4', source: 'old-trial', blocks: [
    N(1, [624, 738, 825, 832], { kind: 'title', text: 'SKILL' }),
    T(2, [595, 818, 812, 910], { kind: 'card', text: '能力' }),
    T(3, [563, 888, 887, 965], { kind: 'card', text: '「勇者無双剣」' }),
  ] };
  const d = refAsRun(r);
  const o = S.scoreOcr(r, d);
  assert.equal(o.cer, 0);
  assert.equal(o.exactRate, 1);
  assert.deepEqual(o.groups.map((g) => g.refIds), [[2, 3]], '#3 的框蓋住 #2 的 24% → 併成一群，參考文字也接起來比');
  assert.equal(o.groups[0].ref, '能力「勇者無双剣」');
  const s = S.scoreDetect(r, d);
  assert.deepEqual(s.split, []);
  assert.deepEqual(s.missed, []);
});

test('讀字重現 2：一個框蓋兩個參考塊、字全對 → 0 錯', () => {
  const r = ref([T(1, [100, 0, 120, 100], { text: 'あいう' }), T(2, [60, 0, 80, 100], { text: 'かきく' })]);
  const o = S.scoreOcr(r, run([{ id: 1, box: [55, 0, 125, 100], text: 'あいうかきく' }]));
  assert.deepEqual(o.groups.map((g) => [g.refIds, g.detIds, g.dist]), [[[1, 2], [1], 0]]);
  assert.equal(o.cer, 0);
  assert.equal(o.n, 1); assert.equal(o.refBlocks, 2);
});

test('讀字重現 3：一個泡泡 6 行、每行一個框（各蓋 16.7%）字全對 → 0；3 行其中一短行（10%）也接進來', () => {
  const lines = 'あいうえおか'.split('');
  const r = ref([T(1, [0, 0, 120, 100], { text: lines.join('') })]);
  // 直書：右邊的行先讀；每行 20 寬
  const d = run(lines.map((ch, i) => ({ id: i + 1, box: [100 - i * 20, 0, 120 - i * 20, 100], text: ch })));
  const o = S.scoreOcr(r, d);
  assert.equal(o.cer, 0);
  assert.equal(o.missingBlocks, 0);
  assert.equal(o.groups[0].detIds.length, 6);
  const r3 = ref([T(1, [0, 0, 100, 100], { text: 'あいうえおかき' })]);
  const d3 = run([
    { id: 1, box: [70, 0, 100, 100], text: 'あいう' },
    { id: 2, box: [40, 0, 70, 100], text: 'えおか' },
    { id: 3, box: [20, 0, 30, 100], text: 'き' },      // 蓋住 10%
  ]);
  assert.equal(S.scoreOcr(r3, d3).cer, 0);
});

test('讀字：主要落在中性塊上的框不被拉進旁邊該翻的群', () => {
  const r = ref([T(1, [0, 0, 100, 100], { text: 'あいう' }), N(2, [100, 0, 140, 100], { text: 'ドン' })]);
  const d = run([{ id: 'a', box: [0, 0, 100, 100], text: 'あいう' }, { id: 'b', box: [70, 0, 140, 100], text: 'ドン' }]);
  const o = S.scoreOcr(r, d);
  assert.deepEqual(o.groups.map((g) => [g.refIds, g.detIds, g.got]), [[[1], ['a'], 'あいう']]);
  assert.equal(o.cer, 0);
});

test('不變量：參考答案原封不動當 run → 找字全 found、沒有 partial／split／merged／extra；讀字 CER 0、全對率 100%', () => {
  // 固定的幾組：重疊的參考塊、中性塊（含疊在該翻塊上的）、text:null、橫書
  const fixed = [
    ref([T(1, [0, 0, 100, 100], { text: 'あいう' }), T(2, [80, 0, 180, 100], { text: 'かき' }), N(3, [200, 0, 240, 100], { text: 'ドン' })]),
    ref([T(1, [0, 0, 100, 100], { text: 'あいう' }), N(2, [20, 20, 60, 60], { text: 'ゴゴ' }), T(3, [0, 120, 100, 160], { text: null })]),
    ref([T(1, [0, 0, 200, 30], { text: 'よこがき', dir: 'h' }), T(2, [0, 25, 200, 55], { text: 'にぎょうめ', dir: 'h' })]),
  ];
  // 種子固定的隨機組：3×3 格，每格一塊，會跨進鄰格（重疊 < 一半）
  let seed = 12345;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const kana = 'あいうえおかきくけこさしすせそ';
  for (let k = 0; k < 30; k++) {
    const blocks = [];
    let id = 1;
    for (let gy = 0; gy < 3; gy++) for (let gx = 0; gx < 3; gx++) {
      if (rnd() < 0.15) continue;
      const x0 = gx * 100 + ri(0, 20); const y0 = gy * 100 + ri(0, 20);
      const box = [x0, y0, x0 + ri(50, 92), y0 + ri(50, 92)];
      const text = rnd() < 0.15 ? null : Array.from({ length: ri(1, 6) }, () => kana[ri(0, kana.length - 1)]).join('');
      const dir = rnd() < 0.3 ? 'h' : undefined;
      const b = rnd() < 0.7 ? T(id, box, { text }) : N(id, box, { text });
      if (dir) b.dir = dir;
      blocks.push(b); id++;
    }
    fixed.push(ref(blocks));
  }
  for (const [i, r] of fixed.entries()) {
    const d = refAsRun(r);
    const s = S.scoreDetect(r, d);
    const msg = `第 ${i} 組：${JSON.stringify(r.blocks.map((b) => [b.id, b.box, b.translate, b.text]))}`;
    assert.equal(s.found, s.refN, msg);
    assert.deepEqual([s.partial, s.missed, s.split, s.merged, s.extra], [[], [], [], [], []], msg);
    const o = S.scoreOcr(r, d);
    if (o.n) {
      assert.equal(o.cer, 0, `${msg}\n${JSON.stringify(o.groups)}`);
      assert.equal(o.exactRate, 1, msg);
    }
    assert.equal(o.missingBlocks, 0, msg);
  }
});

test('彙總與分組：找字只合計有參考的頁、讀字合計字數；耗時中位數與 p90；set／genre／每個 tag 各算一次（同頁重複的 tag 只算一次）', () => {
  assert.equal(S.median([3, 1, 2]), 2);
  assert.equal(S.median([4, 1, 2, 3]), 2.5);
  assert.equal(S.percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 90), 9);
  assert.equal(S.percentile([5], 90), 5);
  assert.equal(S.median([]), null);
  const pages = [
    { id: 'p1', file: 'pages/p1.png', w: 100, h: 100, set: 'old', genre: 'shounen', tags: ['dark', 'sfx', 'dark'] },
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
  assert.equal(a.ocr.pages, 2); assert.equal(a.ocr.n, 3); assert.equal(a.ocr.refBlocks, 3);
  assert.equal(a.ocr.chars, 5); assert.equal(a.ocr.errors, 2); assert.equal(a.ocr.cer, 2 / 5);
  assert.equal(a.ocr.cerFound, 1 / 4); assert.equal(a.ocr.missingBlocks, 1); assert.equal(a.ocr.exactRate, 1 / 3);
  // B 全部缺頁：有參考的 p1、p2 當全漏計入分母（refN 3、found 0）
  const b = sc.summary.B;
  assert.equal(b.absent, 3); assert.equal(b.absentScored, 2); assert.equal(b.scored, 2);
  assert.equal(b.refN, 3); assert.equal(b.found, 0); assert.equal(b.missed, 3); assert.equal(b.recall, 0);
  assert.equal(b.ocr, null, 'B 沒有任何 text、step auto → 不算讀字');
  assert.deepEqual(Object.keys(sc.groups.set), ['new', 'old']);
  assert.deepEqual(Object.keys(sc.groups.genre), [S.NONE_KEY, 'shounen']);
  assert.deepEqual(Object.keys(sc.groups.tag), [S.NONE_KEY, 'dark', 'sfx']);
  assert.equal(sc.groups.tag.dark.pages, 2, '一頁多個 tag 各算一次；同頁重複的 dark 只算一次');
  assert.equal(sc.groups.tag.dark.runs.A.refN, 3);
  assert.equal(sc.groups.tag.dark.runs.A.ocr.chars, 5);
  assert.equal(sc.groups.tag.sfx.runs.A.refN, 2);
  assert.equal(sc.groups.set.new.runs.A.scored, 1);
  assert.equal(sc.pages[1].runs.B.error, '壞了');
  assert.equal(S.pageHasProblem(sc.pages[0]), true, 'p1 漏了一塊');
  assert.equal(S.pageHasProblem(sc.pages[2]), false, '沒有參考的頁不算有問題');
});

test('A 重現：B 和 A 只差最難的一頁（缺結果檔／框都不帶 text／blocks:[]）→ B 的 CER 都比 A 高，判 A 較好', () => {
  const pages = ['e1', 'e2', 'hard'].map((id) => ({ id, file: `pages/${id}.png`, w: 100, h: 100, set: 's' }));
  const refs = {
    e1: { page: 'e1', blocks: [T(1, [0, 0, 10, 10], { text: 'あいう' })] },
    e2: { page: 'e2', blocks: [T(1, [0, 0, 10, 10], { text: 'かきく' })] },
    hard: { page: 'hard', blocks: [T(1, [0, 0, 10, 10], { text: 'さしすせそたちつてと' }), T(2, [50, 0, 60, 10], { text: 'なにぬねの' })] },
  };
  const docA = {
    e1: { doc: { page: 'e1', blocks: [{ box: [0, 0, 10, 10], text: 'あいう' }] } },
    e2: { doc: { page: 'e2', blocks: [{ box: [0, 0, 10, 10], text: 'かきく' }] } },
    hard: { doc: { page: 'hard', blocks: [{ box: [0, 0, 10, 10], text: 'さしすせそたちつてX' }, { box: [50, 0, 60, 10], text: 'なにぬねX' }] } },
  };
  const variants = {
    缺結果檔: null,
    框不帶text: { doc: { page: 'hard', blocks: [{ box: [0, 0, 10, 10] }, { box: [50, 0, 60, 10] }] } },
    空blocks: { doc: { page: 'hard', blocks: [] } },
  };
  for (const [name, hardB] of Object.entries(variants)) {
    for (const step of ['ocr', 'auto']) {
      const runs = { A: docA, B: { ...docA, hard: hardB } };
      const sc = S.buildScore({ pages, refs, runs, runNames: ['A', 'B'], step });
      const a = sc.summary.A.ocr; const b = sc.summary.B.ocr;
      assert.equal(b.pages, 3, `${name}/${step}：B 的讀字頁數要含 hard`);
      assert.equal(b.chars, a.chars, `${name}/${step}：參考字數一樣`);
      assert.ok(b.cer > a.cer, `${name}/${step}：B ${b.cer} 應比 A ${a.cer} 高`);
      assert.equal(sc.compare.verdict, 'a-better', `${name}/${step}`);
    }
  }
  // step detect：不算讀字、不比較
  const sc = S.buildScore({ pages, refs, runs: { A: docA, B: docA }, runNames: ['A', 'B'], step: 'detect' });
  assert.equal(sc.summary.A.ocr, null);
  assert.equal(sc.compare, null);
});

test('兩個 run 比較：CER 差 ≤ 2 個百分點（含剛好 2）＝差不多；超過才分高下；有一邊沒讀字分數＝無法比較；計分的頁／參考塊不一致＝不下判定', () => {
  const s = (cer, scoredRefs = { p: ['1'] }) => ({ ocr: { cer, scoredRefs } });
  assert.equal(S.CLOSE_PP, 2);
  assert.equal(S.compareOcr('a', s(0.10), 'b', s(0.12)).verdict, 'close');
  assert.equal(S.compareOcr('a', s(0.12), 'b', s(0.10)).verdict, 'close');
  assert.equal(S.compareOcr('a', s(0.30), 'b', s(0.32)).verdict, 'close', '0.32−0.30 的浮點結果是 2.0000000000000018，不能翻面');
  assert.equal(S.compareOcr('a', s(0.32), 'b', s(0.30)).verdict, 'close');
  const c = S.compareOcr('a', s(0.10), 'b', s(0.1201));
  assert.equal(c.verdict, 'a-better');
  assert.equal(c.label, 'a 較好');
  assert.equal(S.compareOcr('a', s(0.2), 'b', s(0.05)).verdict, 'b-better');
  assert.equal(S.compareOcr('a', s(0.2), 'b', { ocr: null }).verdict, 'n/a');
  const m = S.compareOcr('a', s(0.2, { p: ['1', '2'], q: ['1', '3'] }), 'b', s(0.05, { p: ['2', '1'], q: ['1'], r: ['5'] }));
  assert.equal(m.verdict, 'mismatch');
  assert.equal(m.label, '無法比較：計分的頁／參考塊不一致');
  assert.deepEqual(m.diffPages, [{ page: 'q', onlyA: ['3'], onlyB: [] }, { page: 'r', onlyA: [], onlyB: ['5'] }], 'p 的集合相同（順序不同）不算差異');
  // 從 buildScore 走：B 的一個框把 text:null 的塊和有字的塊連成一群 → 那群不計分 → 計分的參考塊不同 → mismatch
  const pages = [{ id: 'p', file: 'pages/p.png', w: 100, h: 100 }];
  const refs = { p: { page: 'p', blocks: [T(1, [0, 0, 10, 10], { text: 'あいう' }), T(2, [20, 0, 30, 10], { text: null })] } };
  const runs = {
    A: { p: { doc: { page: 'p', blocks: [{ box: [0, 0, 10, 10], text: 'あいう' }] } } },
    B: { p: { doc: { page: 'p', blocks: [{ box: [0, 0, 30, 10], text: 'あいう' }] } } },
  };
  const sc = S.buildScore({ pages, refs, runs, runNames: ['A', 'B'], step: 'ocr' });
  assert.equal(sc.compare.verdict, 'mismatch');
  assert.deepEqual(sc.compare.diffPages, [{ page: 'p', onlyA: ['1'], onlyB: [] }]);
  assert.deepEqual(sc.ocrScope.mismatches, [{ run: 'B', pages: [{ page: 'p', onlyBase: ['1'], onlyRun: [] }] }]);
});

// 三個 run 的重現資料：e 是簡單頁（20 字），h 有一個難塊（10 字）和一個 text:null 的塊。
// A、C 把難塊全讀錯（CER 10/30）；B 用一個框把難塊和 null 塊框在一起 → 整群不計 → B 只算 20 字、CER 0。
function threeRunFixture() {
  const pages = ['e', 'h'].map((id) => ({ id, file: `pages/${id}.png`, w: 100, h: 100, set: 's' }));
  const refs = {
    e: { page: 'e', blocks: [T(1, [0, 0, 10, 10], { text: 'あいうえおかきくけこさしすせそたちつてと' })] },
    h: { page: 'h', blocks: [T(1, [0, 0, 10, 10], { text: 'なにぬねのはひふへほ' }), T(2, [20, 0, 30, 10], { text: null })] },
  };
  const e = { doc: { page: 'e', blocks: [{ box: [0, 0, 10, 10], text: 'あいうえおかきくけこさしすせそたちつてと' }] } };
  const hWrong = { doc: { page: 'h', blocks: [{ box: [0, 0, 10, 10], text: 'XXXXXXXXXX' }] } };
  const hMerged = { doc: { page: 'h', blocks: [{ box: [0, 0, 30, 10], text: 'XXXXXXXXXX' }] } };
  return { pages, refs, runs: { A: { e, h: hWrong }, B: { e, h: hMerged }, C: { e, h: hWrong } } };
}

test('重現 1：三個 run 也核對計分範圍——B 把難塊和 text:null 塊框成一個框（整群不計、CER 0）→ 報 B 的 h 頁 #1 不一致；不下判定', () => {
  const { pages, refs, runs } = threeRunFixture();
  const sc = S.buildScore({ pages, refs, runs, runNames: ['A', 'B', 'C'] });
  assert.equal(sc.summary.A.ocr.chars, 30); assert.ok(Math.abs(sc.summary.A.ocr.cer - 1 / 3) < 1e-12);
  assert.equal(sc.summary.B.ocr.chars, 20); assert.equal(sc.summary.B.ocr.cer, 0);
  assert.equal(sc.compare, null, '三個以上 run 不下「較好／差不多」判定');
  assert.equal(sc.ocrScope.base, 'A');
  assert.deepEqual(sc.ocrScope.runs, ['A', 'B', 'C']);
  assert.deepEqual(sc.ocrScope.mismatches, [{ run: 'B', pages: [{ page: 'h', onlyBase: ['1'], onlyRun: [] }] }]);
  const lines = S.scopeLines(sc.ocrScope);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^計分的頁／參考塊不一致（B 對 A；.*）：h（只有 A 計分 #1）$/);
  // 並排頁同樣顯示警告
  const html = buildPage(sc);
  assert.match(html, /<div class="warn">注意：計分的頁／參考塊不一致（B 對 A；[^<]*）：h（只有 A 計分 #1）<\/div>/);
  // 只有一個 run 算讀字 → 不核對
  assert.equal(S.buildScore({ pages, refs, runs, runNames: ['A', 'B'], step: 'detect' }).ocrScope, null);
  assert.equal(S.buildScore({ pages, refs, runs: { A: runs.A }, runNames: ['A'] }).ocrScope, null);
  // A、C 範圍一致 → 沒有不一致
  assert.deepEqual(S.buildScore({ pages, refs, runs, runNames: ['A', 'C'] }).ocrScope.mismatches, []);
});

test('重現 2：核對比的是計分的參考塊 id，不是字數——「そうか…」「…わかった」被一個框讀成一串（參考字數 9 對 8）→ 照常比較、差不多', () => {
  const pages = [{ id: 'p', file: 'pages/p.png', w: 200, h: 100 }];
  const refs = { p: { page: 'p', blocks: [T(1, [100, 0, 120, 100], { text: 'そうか…' }), T(2, [60, 0, 80, 100], { text: '…わかった' })] } };
  const runs = {
    A: { p: { doc: { page: 'p', blocks: [{ box: [100, 0, 120, 100], text: 'そうか…' }, { box: [60, 0, 80, 100], text: '…わかった' }] } } },
    B: { p: { doc: { page: 'p', blocks: [{ box: [55, 0, 125, 100], text: 'そうか……わかった' }] } } },
  };
  const sc = S.buildScore({ pages, refs, runs, runNames: ['A', 'B'] });
  assert.equal(sc.summary.A.ocr.chars, 9);
  assert.equal(sc.summary.B.ocr.chars, 8, '交界的刪節號併成一個');
  assert.equal(sc.summary.A.ocr.cer, 0); assert.equal(sc.summary.B.ocr.cer, 0);
  assert.deepEqual(sc.summary.A.ocr.scoredRefs, { p: ['1', '2'] });
  assert.deepEqual(sc.summary.B.ocr.scoredRefs, { p: ['1', '2'] });
  assert.equal(sc.compare.verdict, 'close');
  assert.deepEqual(sc.compare.diffPages, []);
  assert.deepEqual(sc.ocrScope.mismatches, []);
  assert.ok(!buildPage(sc).includes('class="warn"'), '沒有警告');
});

test('重現 3：split 的主要歸屬用交集面積——小鄰塊的覆蓋比例高也搶不走大塊的框', () => {
  const r = ref([T('A', [100, 100, 300, 500]), T('B', [40, 330, 100, 400])]);
  const d = run([{ id: 1, box: [100, 100, 300, 280] }, { id: 2, box: [60, 320, 300, 500] }]);
  // 框 2 蓋住 A 45%（交集 36000）、蓋住 B 67%（交集 2800）→ 主要歸屬 A
  const s = S.scoreDetect(r, d);
  assert.deepEqual(s.split, ['A']);
  // 交集面積並列最大 → 兩塊都算（同一框可以同時是兩塊的主要框）
  const r2 = ref([T(1, [0, 0, 10, 10]), T(2, [10, 0, 20, 10])]);
  const s2 = S.scoreDetect(r2, run([{ id: 'a', box: [5, 0, 15, 10] }, { id: 'b', box: [0, 0, 4, 10] }, { id: 'c', box: [16, 0, 20, 10] }]));
  assert.deepEqual(s2.split, [1, 2]);
});

test('validateRun：只有 page 與 blocks[].box 必填；id 不能部分給部分省略；壞資料給明確訊息', () => {
  assert.deepEqual(S.validateRun({ page: 'p', blocks: [] }), { ok: true, errors: [] });
  assert.equal(S.validateRun({ page: 'p', run: 'r', step: 'ocr', model: 'm', ms: 1.5, image: 'img/p.png',
    blocks: [{ id: 1, box: [0, 0, 1.5, 2], kind: 'bubble', dir: 'v', score: 0.9, text: 'あ', extra: 1 }] }).ok, true);
  assert.equal(S.validateRun({ page: 'p', blocks: [{ box: [0, 0, 1, 1] }, { box: [0, 0, 1, 1] }] }).ok, true, '全部省略 OK');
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
  bad({ page: 'p', blocks: [{ id: 2, box: [0, 0, 1, 1] }, { box: [0, 0, 1, 1] }] }, /全部給或全部省略/);
  bad({ page: 'p', step: 'x', blocks: [] }, /step/);
  bad({ page: 'p', ms: -1, blocks: [] }, /ms/);
  bad({ page: 'p', image: '../x.png', blocks: [] }, /image/);
  bad({ page: 'p', image: 'C:/x.png', blocks: [] }, /image/);
  // 參考答案：translate 一定要是布林（草稿才收 null）、id 必填、dir 選填
  assert.equal(S.validateRef(ref([T(1, [0, 0, 1, 1], { dir: 'h' })])).ok, true);
  assert.equal(S.validateRef(ref([T(1, [0, 0, 1, 1], { dir: 'x' })])).ok, false);
  assert.equal(S.validateRef(ref([{ id: 1, box: [0, 0, 1, 1], translate: null }])).ok, false);
  assert.equal(S.validateRef(ref([{ id: 1, box: [0, 0, 1, 1], translate: null }]), { draft: true }).ok, true);
  assert.match(S.validateRef(ref([{ box: [0, 0, 1, 1], translate: true }])).errors.join(), /id 必填/);
  // run.json
  assert.equal(S.validateRunInfo({ model: 'm', device: 'cuda', loadMs: 1234, msNote: '含載入', note: '' }).ok, true);
  assert.equal(S.validateRunInfo({}).ok, true);
  assert.equal(S.validateRunInfo({ device: 'gpu' }).ok, false);
  assert.equal(S.validateRunInfo({ loadMs: -1 }).ok, false);
  assert.equal(S.validateRunInfo([]).ok, false);
});

test('pages.json 基本檢查：id 重複、id 格式、file 是絕對路徑／含 ..／含反斜線', () => {
  assert.deepEqual(S.checkPagesBasic([{ id: 'a', file: 'pages/a.png' }, { id: 'b', file: 'pages/sub/b.jpg' }]), []);
  const probs = S.checkPagesBasic([
    { id: 'a', file: 'pages/a.png' }, { id: 'a', file: 'pages/a2.png' },
    { id: 'x/y', file: 'pages/x.png' }, { id: 'run', file: 'pages/r.png' },
    { id: 'abs', file: 'C:/pages/abs.png' }, { id: 'abs2', file: '/pages/abs.png' },
    { id: 'up', file: 'pages/../../up.png' }, { id: 'bs', file: 'pages\\bs.png' }, { id: 'nofile' },
  ]).join('\n');
  for (const re of [/a：id 重複/, /x\/y：id 不合格/, /run：id 不合格/, /abs：.*絕對路徑/, /abs2：.*絕對路徑/, /up：.*\.\./, /bs：.*反斜線/, /nofile：沒有 file/]) assert.match(probs, re);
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

// 最小 PNG 檔頭（parseImageSize 與 list 只讀檔頭）
function pngHeader(w, h) {
  const png = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png, 0);
  png.writeUInt32BE(13, 8); png.write('IHDR', 12, 'latin1');
  png.writeUInt32BE(w, 16); png.writeUInt32BE(h, 20);
  return png;
}

test('圖檔頭：PNG 與 JPEG 的寬高（自造最小檔頭）；認不得的回 null', () => {
  const png = pngHeader(898, 1308);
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

test('並排頁：樣本文字全部跳脫、數值轉成數字、圖片用相對路徑（不內嵌）、每個 run 一欄、沒參考的頁照樣顯示；partial 琥珀色、缺頁警告、讀字逐群表', () => {
  const evil = '<script>alert(1)</script>';
  const pages = [
    { id: 'p<1>', file: 'pages/p 1.png', w: '200"><b>x', h: 100, set: 'old', genre: null, tags: [evil], note: evil },
    { id: 'p2', file: 'pages/p2.jpg', w: '200', h: 100, set: 'old', genre: 'shoujo', tags: [] },
  ];
  const refs = { 'p<1>': { page: 'p<1>', source: 'human', blocks: [T(1, [0, 0, 50, 50], { text: evil, note: evil }), N(2, [100, 0, 150, 50]), T(3, [0, 60, 100, 100], { text: 'あ' })] }, p2: null };
  const runs = {
    A: { 'p<1>': { doc: { page: 'p<1>', model: evil, blocks: [{ box: [0, 0, 50, 50], text: evil }, { box: [10, 65, 40, 95], text: 'あ' }] } }, p2: { doc: { page: 'p2', blocks: [] } } },
    B: { 'p<1>': { doc: { page: 'p<1>', image: 'img/p 1.png', blocks: [{ box: [150, 60, 190, 90], kind: evil }] }, imageExists: true }, p2: null },
  };
  const score = S.buildScore({ pages, refs, runs, runNames: ['A', 'B'], runInfo: { A: { msNote: '含模型載入' } }, meta: { generatedAt: 'now', root: 'C:\\x<y>' } });
  const html = buildPage(score);
  assert.ok(!html.includes('<script>alert'), '樣本裡的 <script> 不能原樣出現');
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.equal((html.match(/<script>/g) || []).length, 1, '只有頁面自己的一段 script');
  assert.ok(!html.includes('<b>x'), 'pages.json 的 w 不是數字也不能原樣進 HTML');
  assert.ok(html.includes('viewBox="0 0 0 100"'), 'w 不是數字 → 0');
  assert.ok(html.includes('viewBox="0 0 200 100"'), '數字字串 "200" 轉成 200');
  assert.ok(!/src="(data:|https?:|[A-Za-z]:|\/)/.test(html), '圖片不內嵌、不用絕對路徑');
  assert.ok(html.includes('src="../../pages/p%201.png"'));
  assert.ok(html.includes('src="../../runs/B/img/p%201.png"'), '結果圖相對於 out/<名稱>/');
  const card1 = html.split('<section class="card"')[1];
  assert.equal((card1.match(/<div class="col">/g) || []).length, 4, '參考欄＋A＋B＋B 的結果圖');
  assert.ok(!card1.includes('stroke:var(--par)'), '#3 被 B 漏掉 → 紅色優先於琥珀色');
  assert.ok(card1.includes('st-partial'));
  const onlyA = buildPage(S.buildScore({ pages, refs, runs: { A: runs.A }, runNames: ['A'] }));
  assert.ok(onlyA.split('<section class="card"')[1].includes('stroke:var(--par)'), '#3 在 A 是 partial、沒有 run 漏掉 → 參考欄琥珀色');
  assert.ok(card1.includes('讀字逐群比對：A'));
  const card2 = html.split('<section class="card"')[2];
  assert.equal((card2.match(/<div class="col">/g) || []).length, 3, '參考欄＋A＋B（沒有結果檔也佔一欄）');
  assert.ok(card2.includes('還沒有參考答案'));
  assert.ok(html.includes('B 缺 1 頁'), '缺頁警告');
  assert.ok(html.includes('含模型載入') && html.includes('未說明'), 'ms 的量法：有寫的照印、沒寫的顯示未說明');
  assert.ok(html.includes('部分找到'), '圖例有 partial');
  assert.ok(html.includes('recall 要和多框、merged 一起看'));
  assert.ok(!/https?:\/\//.test(html), '不連網');
  assert.equal(esc(`"'&`), '&quot;&#39;&amp;');
  assert.equal(S.pageHasProblem(score.pages[0]), true, 'partial 也算有問題');
});

// 並排頁裡某張表的列（從 marker 之後的第一張 <table> 取，回每列的 HTML）
function tableRows(html, marker) {
  const at = html.indexOf(marker);
  assert.ok(at >= 0, `找不到 ${marker}`);
  const t = html.slice(html.indexOf('<table>', at), html.indexOf('</table>', at));
  return t.split('<tr>').slice(1);
}
const cellsOf = (row) => row.split(/<t[dh][^>]*>/).slice(1).map((c) => c.replace(/<\/t[dh]>(<\/tr>)?$/, ''));

// 一頁三塊：#1、#2 被一個框讀成一串（g1，全對），#3 讀錯一字（g2，距離 1、字數 2）
function ocrPageScore() {
  const pages = [{ id: 'p', file: 'pages/p.png', w: 200, h: 100, set: 's', genre: null, tags: [] }];
  const refs = { p: { page: 'p', source: 'human', blocks: [T(1, [100, 0, 120, 100], { text: 'あい' }), T(2, [60, 0, 80, 100], { text: 'うえ' }), T(3, [0, 0, 20, 100], { text: 'かき' })] } };
  const runs = { A: { p: { doc: { page: 'p', blocks: [{ id: 7, box: [55, 0, 125, 100], text: 'あいうえ' }, { id: 8, box: [0, 0, 20, 100], text: 'かく' }] } } } };
  return S.buildScore({ pages, refs, runs, runNames: ['A'] });
}

test('並排頁讀字逐群表：參考塊欄列出群內每一塊、錯字標紅、距離／字數不對調；逐塊表的讀字群組編號對得上', () => {
  const html = buildPage(ocrPageScore());
  const rows = tableRows(html, '讀字逐群比對：A').map(cellsOf);
  assert.deepEqual(rows[0], ['群', '參考塊', '框', '參考原文（正規化後）', '讀到（紅底＝錯或多）', '距離／字數']);
  assert.deepEqual(rows[1], ['g1', '#1 #2', '#7', 'あいうえ', 'あいうえ', '0/4']);
  assert.deepEqual(rows[2], ['g2', '#3', '#8', 'かき', 'か<span class="bad">く</span>', '1/2']);
  const brows = tableRows(html, '逐塊比對（找字）').map(cellsOf);
  const gOf = (id) => /讀字 g(\d+)/.exec(brows.find((c) => c[0] === String(id))[4])[1];
  assert.deepEqual([gOf(1), gOf(2), gOf(3)], ['1', '1', '2']);
});

test('並排頁版面：每張表都包在橫向捲動容器裡、儲存格預設不折行（只有長文字欄可折）；表頭不換行；欄名「CER（只算有讀到的）」與說明', () => {
  const html = buildPage(ocrPageScore());
  const nTables = (html.match(/<table/g) || []).length;
  assert.ok(nTables >= 4, '頂部彙總、分組、逐塊、逐群');
  assert.equal((html.match(/<div class="tw"><table>/g) || []).length, nTables, '每張 <table> 都在 .tw 裡');
  assert.match(html, /\.tw\{overflow-x:auto/);
  assert.match(html, /th,td\{[^}]*white-space:nowrap/);
  assert.match(html, /td\.wr,th\.wr\{white-space:normal;[^}]*min-width:/);
  assert.ok(!/<th[^>]*>[^<]*<br>/.test(html), '表頭不用 <br> 拆行');
  assert.ok(html.includes('<th>CER（只算有讀到的）</th>') && !html.includes('扣漏'));
  assert.ok(html.includes('判定只看 CER'));
  // 長文字欄有 wr
  const g = tableRows(html, '讀字逐群比對：A')[2];
  assert.equal((g.match(/<td class="wr">/g) || []).length, 2, '參考原文、讀到');
  // 只有找字的 run → 不放讀字欄
  const det = buildPage(S.buildScore({ pages: [{ id: 'p', file: 'pages/p.png', w: 10, h: 10 }], refs: { p: null }, runs: { A: { p: { doc: { page: 'p', blocks: [] } } } }, runNames: ['A'] }));
  assert.ok(!det.includes('CER（只算有讀到的）') && !det.includes('判定只看 CER'));
});

test('彙總：寬 recall 把 partial 加進分子；嚴 recall 不加', () => {
  const r = ref([T(1, [0, 0, 100, 100]), T(2, [200, 0, 300, 100]), T(3, [400, 0, 500, 100]), T(4, [600, 0, 700, 100])]);
  const d = S.scoreDetect(r, run([{ box: [10, 10, 60, 90] }, { box: [200, 0, 300, 100] }]));   // #1 partial、#2 found、#3 #4 漏
  assert.deepEqual([d.found, d.partial, d.missed], [1, [1], [3, 4]]);
  const s = S.summarize([{ present: true, det: d, ocr: null, ms: 1 }]);
  assert.equal(s.partial, 1);
  assert.equal(s.recall, 1 / 4);
  assert.equal(s.recallLoose, 2 / 4);
});

// 用假的 DOM 跑並排頁自己的篩選 JS；回每張卡片是否顯示
function runFilterJs(html, { prob }) {
  const vm = require('node:vm');
  const unesc = (s) => s.replace(/&(quot|#39|lt|gt|amp);/g, (_, k) => ({ quot: '"', '#39': "'", lt: '<', gt: '>', amp: '&' }[k]));
  const js = html.slice(html.lastIndexOf('<script>') + 8, html.lastIndexOf('</script>'));
  const cards = [...html.matchAll(/<section class="card"([^>]*)>/g)].map((m) => {
    const attrs = {};
    for (const a of m[1].matchAll(/([\w-]+)="([^"]*)"/g)) attrs[a[1]] = unesc(a[2]);
    const cls = new Set(['card']);
    return { attrs, getAttribute: (k) => attrs[k] ?? null, classList: { toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)) }, shown: () => !cls.has('hide') };
  });
  const el = (extra = {}) => ({ value: '', checked: false, textContent: '', addEventListener() {}, ...extra });
  const els = { 'f-set': el(), 'f-genre': el(), 'f-tag': el(), 'f-prob': el({ checked: prob }), 'f-box': el({ checked: true }), 'f-count': el() };
  vm.runInNewContext(js, { document: { querySelectorAll: () => cards, getElementById: (id) => els[id], body: { classList: { toggle() {} } } } });
  return { cards, shown: cards.map((c) => c.shown()), count: els['f-count'].textContent };
}

test('並排頁「只看有問題的頁」：只有 partial 的頁也算有問題（卡片 data-problem＝1）；勾選後只留有問題的頁', () => {
  const pages = ['ok', 'par'].map((id) => ({ id, file: `pages/${id}.png`, w: 100, h: 100, set: 's', genre: null, tags: [] }));
  const refs = { ok: { page: 'ok', blocks: [T(1, [0, 0, 100, 100])] }, par: { page: 'par', blocks: [T(1, [0, 0, 100, 100])] } };
  const runs = { A: { ok: { doc: { page: 'ok', blocks: [{ box: [0, 0, 100, 100] }] } }, par: { doc: { page: 'par', blocks: [{ box: [10, 10, 60, 90] }] } } } };
  const sc = S.buildScore({ pages, refs, runs, runNames: ['A'] });
  assert.deepEqual(sc.pages[1].runs.A.det.partial, [1], 'par 只有 partial（沒有漏、多框、split、merged）');
  assert.deepEqual([S.pageHasProblem(sc.pages[0]), S.pageHasProblem(sc.pages[1])], [false, true]);
  const html = buildPage(sc);
  const all = runFilterJs(html, { prob: false });
  assert.deepEqual(all.cards.map((c) => c.attrs['data-problem']), ['0', '1']);
  assert.deepEqual(all.shown, [true, true]);
  assert.equal(all.count, '2 / 2 頁');
  const probOnly = runFilterJs(html, { prob: true });
  assert.deepEqual(probOnly.shown, [false, true]);
  assert.equal(probOnly.count, '1 / 2 頁');
});

test('CLI：參數解析與中文字寬', () => {
  assert.deepEqual(parseArgs(['score', '--set', 'x', '--runs', 'a,b']), { cmd: 'score', opts: { set: 'x', runs: 'a,b' } });
  assert.throws(() => parseArgs(['score', '--bogus', '1']), /不認得的參數/);
  assert.throws(() => parseArgs(['score', '--set']), /後面要接值/);
  assert.equal(strWidth('ab漫畫'), 6);
});

// ---------------------------------------------------------------------------
// CLI 整合：在 os.tmpdir() 自造樣本集，用子行程跑 list／score／page／union（不需要 Python 的指令）
// ---------------------------------------------------------------------------

function makeSampleSet() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'manga-compare-test-'));
  const root = path.join(base, 'set');
  const cwd = path.join(base, 'cwd');
  fs.mkdirSync(path.join(root, 'pages'), { recursive: true });
  fs.mkdirSync(cwd);
  const w = (rel, obj) => {
    const f = path.join(root, ...rel.split('/'));
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, typeof obj === 'string' ? obj : JSON.stringify(obj));
  };
  const pages = ['a', 'b', 'c'].map((id) => {
    const buf = pngHeader(100, 80);
    fs.writeFileSync(path.join(root, 'pages', `${id}.png`), buf);
    return { id, file: `pages/${id}.png`, w: 100, h: 80, set: id === 'c' ? 'new' : 'old', genre: null, tags: [],
      sha256: crypto.createHash('sha256').update(buf).digest('hex') };
  });
  w('pages.json', { version: 1, pages });
  w('ref/a.json', { page: 'a', source: 'human', blocks: [T(1, [0, 0, 20, 40], { text: 'あいう' }), T(2, [50, 0, 70, 40], { text: 'かき' })] });
  w('ref/b.json', { page: 'b', source: 'human', blocks: [T(1, [0, 0, 20, 40], { text: 'さし' })] });
  // full：三頁都有；a 讀對、b 的框沒有 text
  w('runs/full/a.json', { page: 'a', blocks: [{ box: [0, 0, 20, 40], text: 'あいう' }, { box: [50, 0, 70, 40], text: 'かき' }] });
  w('runs/full/b.json', { page: 'b', blocks: [{ box: [0, 0, 20, 40] }] });
  w('runs/full/c.json', { page: 'c', blocks: [] });
  w('runs/full/run.json', { model: 'm', device: 'cpu', loadMs: 10, msNote: '只算推論' });
  // gap：缺 b
  w('runs/gap/a.json', { page: 'a', blocks: [{ box: [0, 0, 20, 40] }] });
  w('runs/gap/c.json', { page: 'c', blocks: [] });
  return { base, root, cwd };
}

const runCli = (cwd, args) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', timeout: 30000 });

function listAll(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    out.push(p);
    if (e.isDirectory()) out.push(...listAll(p));
  }
  return out;
}

test('CLI 整合：list／score（缺頁 → 結束碼 1、--step ocr 沒有 text 的頁照算）／page／union（run 不存在 → 結束碼 1），檔只寫在樣本根目錄裡', () => {
  const { base, root, cwd } = makeSampleSet();
  try {
    let r = runCli(cwd, ['list', '--set', root]);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /全部檢查通過/);
    assert.match(r.stdout, /有參考答案 2 頁/);

    // 缺頁：gap 缺 b（b 有參考答案）→ 當全漏計入、印注意、結束碼 1
    r = runCli(cwd, ['score', '--set', root, '--runs', 'gap']);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, /！！注意：gap 缺 1 頁（其中 1 頁有參考答案，已當全漏計入分母）：b/);
    assert.match(r.stdout, /gap\s+3\s+1\s+2\s+3\s+1\s+0\s+33\.3%/, '頁 3、缺頁 1、有參考 2、應找 3（含缺的 b）、找到 1、部分 0、recall 1/3');

    // --step ocr：b 的框沒有 text → 照算（CER 100%）；full 沒缺頁 → 結束碼 0
    r = runCli(cwd, ['score', '--set', root, '--runs', 'full', '--step', 'ocr', '--out', 'o1']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /b\s+\[full\]\s+1\/1 100\.0%\s+CER 100\.0% 漏塊 0/);
    assert.match(r.stdout, /ms 的量法［full］：只算推論/);
    const sj = JSON.parse(fs.readFileSync(path.join(root, 'out', 'o1', 'score.json'), 'utf8'));
    assert.equal(sj.summary.full.ocr.pages, 2);
    assert.equal(sj.summary.full.ocr.chars, 7);
    assert.equal(sj.summary.full.ocr.errors, 2);

    // 兩個 run、計分的頁一樣但有缺頁 → 結束碼 1；比較照樣算
    r = runCli(cwd, ['score', '--set', root, '--runs', 'full,gap', '--step', 'ocr']);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /比較：.*full 較好/);

    // page
    r = runCli(cwd, ['page', '--set', root, '--runs', 'full', '--out', 'p1']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const html = fs.readFileSync(path.join(root, 'out', 'p1', 'index.html'), 'utf8');
    assert.ok(html.includes('src="../../pages/a.png"'));
    assert.ok(fs.existsSync(path.join(root, 'out', 'p1', 'score.json')));

    // union：run 不存在 → 結束碼 1；兩個都不存在 → 不寫任何檔、不印「寫到」
    r = runCli(cwd, ['union', '--set', root, '--runs', 'full,nope', '--out', 'u1']);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /runs\/nope 不存在/);
    r = runCli(cwd, ['union', '--set', root, '--runs', 'nope1,nope2', '--out', 'u2']);
    assert.equal(r.status, 1);
    assert.ok(!/寫到/.test(r.stdout), r.stdout);
    assert.ok(!fs.existsSync(path.join(root, 'ref-draft', 'u2')));

    // 沒有把檔寫到樣本根目錄以外
    assert.deepEqual(fs.readdirSync(base).sort(), ['cwd', 'set']);
    assert.deepEqual(fs.readdirSync(cwd), []);
    const written = listAll(root).map((p) => path.relative(root, p).split(path.sep).join('/'));
    assert.ok(written.every((p) => /^(pages|ref|runs|out|ref-draft)(\/|$)|^pages\.json$/.test(p)), written.join('\n'));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('CLI 整合：計分的參考塊不一致（兩個或三個 run）→ 印注意、結束碼 1、並排頁有警告；一致 → 結束碼 0', () => {
  const { base, root, cwd } = makeSampleSet();
  try {
    const w = (rel, obj) => {
      const f = path.join(root, ...rel.split('/'));
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, JSON.stringify(obj));
    };
    w('ref/c.json', { page: 'c', source: 'human', blocks: [T(1, [0, 0, 20, 40], { text: 'たちつ' }), T(2, [30, 0, 40, 40], { text: null })] });
    const a = { page: 'a', blocks: [{ box: [0, 0, 20, 40], text: 'あいう' }, { box: [50, 0, 70, 40], text: 'かき' }] };
    const b = { page: 'b', blocks: [{ box: [0, 0, 20, 40], text: 'さし' }] };
    for (const n of ['x', 'y', 'z']) {
      w(`runs/${n}/a.json`, a); w(`runs/${n}/b.json`, b);
      // y 把 #1 和 text:null 的 #2 框成一個框 → 那群不計分
      w(`runs/${n}/c.json`, { page: 'c', blocks: [{ box: n === 'y' ? [0, 0, 40, 40] : [0, 0, 20, 40], text: 'たちX' }] });
    }
    let r = runCli(cwd, ['score', '--set', root, '--runs', 'x,y,z']);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, /！！注意：計分的頁／參考塊不一致（y 對 x；[^）]*）：c（只有 x 計分 #1）/);
    assert.ok(!/z 對 x/.test(r.stdout), 'z 和 x 一致，不報');
    r = runCli(cwd, ['score', '--set', root, '--runs', 'x,y']);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, /比較：無法比較：計分的頁／參考塊不一致/);
    assert.match(r.stdout, /！！注意：計分的頁／參考塊不一致（y 對 x；/);
    r = runCli(cwd, ['page', '--set', root, '--runs', 'x,y,z', '--out', 'xyz']);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(fs.readFileSync(path.join(root, 'out', 'xyz', 'index.html'), 'utf8'), /<div class="warn">注意：計分的頁／參考塊不一致（y 對 x；/);
    // 一致：結束碼 0、判差不多、沒有注意
    r = runCli(cwd, ['score', '--set', root, '--runs', 'x,z']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /比較：.*→ 差不多/);
    assert.ok(!/注意/.test(r.stdout), r.stdout);
    assert.match(r.stdout, /判定只看 CER/);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('CLI 整合：pages.json 有問題（id 重複、file 反斜線／絕對路徑／..）→ score、page 印出並以結束碼 1 結束、不寫檔；list 也擋', () => {
  const { base, root, cwd } = makeSampleSet();
  try {
    const pj = JSON.parse(fs.readFileSync(path.join(root, 'pages.json'), 'utf8'));
    pj.pages.push({ ...pj.pages[0] }, { ...pj.pages[1], id: 'bs', file: 'pages\\b.png' }, { ...pj.pages[1], id: 'abs', file: 'C:/x.png' }, { ...pj.pages[1], id: 'up', file: '../b.png' });
    fs.writeFileSync(path.join(root, 'pages.json'), JSON.stringify(pj));
    for (const args of [['score', '--runs', 'full'], ['page', '--runs', 'full', '--out', 'bad']]) {
      const r = runCli(cwd, [args[0], '--set', root, ...args.slice(1)]);
      assert.equal(r.status, 1, r.stdout + r.stderr);
      assert.match(r.stdout, /pages\.json 有問題 4 處/);
      assert.match(r.stdout, /a：id 重複/);
      assert.match(r.stdout, /bs：file 不能有反斜線/);
    }
    assert.ok(!fs.existsSync(path.join(root, 'out')), '有問題時不寫輸出');
    const r = runCli(cwd, ['list', '--set', root]);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /bs：.*反斜線/);
    assert.match(r.stdout, /abs：.*絕對路徑/);
    assert.match(r.stdout, /up：.*\.\./);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
