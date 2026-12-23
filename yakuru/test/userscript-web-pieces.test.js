'use strict';
// 0.15.67 超過 60 個文字節點的段落照句子切成句段（plans/yakuru-web-sentence-split.md 做法 1）：純函式 webSentencePieces。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const us = require(path.join(__dirname, '..', 'userscript', 'translate.user.js'));
const { webSentencePieces: cut, WEB_SENT_ABBR, WEB_MARK_MAX } = us;

const AVO_TEXTS = ['In', 'chemistry', ', the', 'Avogadro constant', ', commonly denoted', 'N', 'A', ',', '[', '1', ']', '[', '2', ']',
  'is a conversion constant or ratio between an', 'amount of substance',
  'and the number of particles that it contains. The particles in question are any designated elementary entity, such as',
  'molecules', ',', 'atoms', ',', 'ions', ', or', 'ion pairs', '. It is an', 'SI defining constant', 'with the exact value', '6.022', '140', '76',
  '×', '10', '23', 'mol', '−1', '(', 'reciprocal mole', ').', '[', '3', ']', '[', '4', ']',
  'The numerical value of this constant when expressed in terms of the mole is known as the', 'Avogadro number', ', commonly denoted', 'N', '0', '.',
  '[', '5', ']', '[', '6', ']', 'The Avogadro', 'number',
  'is an exact number equal to the number of constituent particles in one mole of any substance (by definition of the', 'mole',
  '), historically derived from the experimental determination of the number of atoms in 12', 'grams', 'of', 'carbon-12', '(', '12',
  'C) before the', '2019 revision of the SI', ', i.e. the gram-to-', 'dalton',
  'ratio, g/Da. Both the constant and the number are named after the Italian physicist and chemist', 'Amedeo Avogadro', '.'];
const AVO_TMPL = [0, ' ', 1, 2, ' ', 3, 4, ' ', ' ', ' ', 5, 6, 7, 8, 9, 10, 11, 12, 13, ' ', 14, ' ', 15, ' ', 16, ' ', 17, 18, ' ', 19, 20, ' ', 21, 22,
  ' ', 23, 24, ' ', 25, ' ', 26, ' ', 27, 28, 29, 30, 31, 32, ' ', 33, 34, ' ', 35, 36, 37, 38, 39, 40, 41, 42, 43, ' ', 44, ' ', 45, 46, ' ', ' ', ' ', 47,
  48, 49, 50, 51, 52, 53, 54, 55, ' ', 56, ' ', 57, ' ', 58, ' ', 59, 60, ' ', 61, ' ', 62, ' ', 63, ' ', 64, 65, 66, ' ', 67, 68, 69, ' ', 70, ' ', 71, 72, ' '];
const AVO_TOP = [0, 1, 2, 3, 4, 6, 6, 7, 8, 8, 8, 9, 9, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 23, 23, 23, 23, 23, 23, 23, 24, 25, 26,
  27, 27, 27, 28, 28, 28, 29, 30, 31, 33, 33, 34, 35, 35, 35, 36, 36, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53];
const AVO_CITE = new Set([8, 9, 10, 11, 12, 13, 38, 39, 40, 41, 42, 43, 50, 51, 52, 53, 54, 55]);
const AVO_INFO = AVO_TOP.map((top, i) => ({ top, cite: AVO_CITE.has(i) }));

function para(parts) {
  const texts = [];
  const tmpl = [];
  const info = [];
  parts.forEach((p, i) => {
    const [raw, top, cite] = Array.isArray(p) ? p : [p];
    const s = String(raw);
    if (/^\s/.test(s) && tmpl[tmpl.length - 1] !== ' ') tmpl.push(' ');
    tmpl.push(texts.length);
    texts.push(s.trim());
    if (/\s$/.test(s)) tmpl.push(' ');
    info.push({ top: top === undefined ? i : top, cite: !!cite });
  });
  return { texts, tmpl, info };
}
const run = (p) => cut(p.texts, p.tmpl, p.info);
const covers = (segs, n) => {
  let at = 0;
  for (const [s, e] of segs) {
    if (s !== at || e <= s || e - s > WEB_MARK_MAX) return false;
    at = e;
  }
  return at === n && segs.length >= 2;
};

test('0.15.67 webSentencePieces：Avogadro 首段 73 個節點 → 3 段，切點都在句尾的引用編號之後（.[3][4]、.[5][6]）；節點中間的句尾（contains. The）不切', () => {
  assert.equal(AVO_TEXTS.length, 73);
  assert.equal(AVO_TMPL.filter((t) => typeof t === 'number').length, 73);
  assert.deepEqual(cut(AVO_TEXTS, AVO_TMPL, AVO_INFO), [[0, 44], [44, 56], [56, 73]]);
});

test('0.15.67 webSentencePieces：縮寫、帶點的短詞、單一字母、1～2 位數字、大寫開頭 4 個字母以內、句號後接小寫或數字 → 不是句尾', () => {
  for (const w of ['Dr.', 'etc.', 'Fig.', 'i.e.', 'e.g.', 'U.S.', 'A.', 'step 3.', 'No.', 'the SI.', 'in Rome.']) {
    const p = para([`Some words ${w} `, 'Next sentence starts here.', ' Third sentence.']);
    assert.deepEqual(run(p), [[0, 2], [2, 3]], w);
  }
  const lower = para(['First part ends here. ', 'and continues lower.', ' Another one.']);
  assert.deepEqual(run(lower), [[0, 2], [2, 3]], '句號後接小寫');
  const digit = para(['Value was 3.5 in 1990. ', '42 people came.', ' Then left.']);
  assert.deepEqual(run(digit), [[0, 2], [2, 3]], '句號後接數字');
  const year = para(['It happened in 1990. ', 'Later it changed.']);
  assert.deepEqual(run(year), [[0, 1], [1, 2]], '3 位以上的數字（年份）照一般的詞');
  const q = para(['Is it true? ', 'Yes it is! ', '"Quoted end." ', 'Done (really). ', 'Last.']);
  assert.deepEqual(run(q), [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5]], '問號、驚嘆號、收尾引號與括號');
});

test('0.15.67 webSentencePieces：引用編號跟著前一句（切點在最後一個引用編號之後）；句號和下一句之間沒有空白不切', () => {
  const p = para(['First sentence here.', ['[', 1, true], ['5', 1, true], [']', 1, true], ['[', 2, true], ['6', 2, true], ['] ', 2, true], 'Second sentence.']);
  assert.deepEqual(run(p), [[0, 7], [7, 8]]);
  const tight = para(['First sentence here.', 'Second sentence.']);
  assert.equal(run(tight), null, '中間沒有空白：不是句尾、也沒有空白切點');
});

test('0.15.67 webSentencePieces：中日文的句末標點（。！？）後面沒有空白也切', () => {
  const p = para(['これは一文目です。', '二文目です！', '三文目？', 'おわり']);
  assert.deepEqual(run(p), [[0, 1], [1, 2], [2, 3], [3, 4]]);
});

test('0.15.67 webSentencePieces：切點落在同一個直屬子節點裡 → 不用（跳到下一個可用的切點）', () => {
  const p = para([['One sentence. ', 0], ['Two sentence. ', 0], 'Three sentence.']);
  assert.deepEqual(run(p), [[0, 2], [2, 3]]);
  const none = para([['One sentence. ', 0], ['Two sentence.', 0]]);
  assert.equal(run(none), null, '全部在同一個直屬子節點：切不出來');
});

test('0.15.67 webSentencePieces：超過 60 個節點的一句 → 先取範圍內最後一個逗號類切點，沒有再取空白切點，再沒有 → null', () => {
  const words = (n, sep) => Array.from({ length: n }, (_, i) => `w${i}${i === n - 1 ? '.' : sep(i)}`);
  const soft = para(words(70, (i) => (i === 39 ? ', ' : ' ')));
  assert.deepEqual(run(soft), [[0, 40], [40, 70]]);
  const gap = para(words(70, () => ' '));
  assert.deepEqual(run(gap), [[0, 60], [60, 70]], '沒有逗號：範圍內最後一個空白切點');
  const tight = para(words(70, () => ''));
  assert.equal(run(tight), null, '沒有任何空白：切不出來');
  const long = para(words(125, () => ' '));
  assert.deepEqual(run(long), [[0, 60], [60, 120], [120, 125]]);
});

test('0.15.67 webSentencePieces：沒有字母的句段併進前一段；第一段併進下一段；前一段已經 60 個節點時不併、留著；每段仍 ≤ 60', () => {
  const tail = para(['Real sentence one. ', '[7]. ', 'Real sentence two.']);
  assert.deepEqual(run(tail), [[0, 2], [2, 3]], '只有數字的句段併進前一段');
  const lead = para(['[42]. ', 'Real sentence one. ', 'Real sentence two.']);
  assert.deepEqual(run(lead), [[0, 2], [2, 3]], '第一段沒有字母：併進下一段');
  const sixty = Array.from({ length: 60 }, (_, i) => `x${i}${i === 59 ? '.' : ''} `);
  const full = para([...sixty, '[7] ', '[8].', ' Next real sentence.']);
  const segs = run(full);
  assert.ok(covers(segs, 63), JSON.stringify(segs));
  assert.deepEqual(segs, [[0, 60], [60, 62], [62, 63]], '前一段已經 60 個：不併、留著');
  for (const [s, e] of segs) assert.ok(e - s <= WEB_MARK_MAX);
  const nums = para(Array.from({ length: 70 }, (_, i) => `${i}${i === 69 ? '' : ' '}`));
  const ns = run(nums);
  assert.ok(ns === null || covers(ns, 70));
});

test('0.15.67 webSentencePieces：只切得出 1 段 → null；隨機段落的每一份切法都蓋滿 0..n、相鄰、每段 1～60 個節點、至少 2 段', () => {
  assert.equal(run(para(['Only one sentence here.'])), null);
  assert.equal(run(para(['One sentence. ', 'Two sentence.'])) !== null, true);
  let seed = 7;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const pool = ['word', 'Word.', 'end. ', ', ', '[', '1', ']', '12', '。', 'and', 'The', 'x;', 'e.g.', 'Dr.'];
  for (let k = 0; k < 400; k++) {
    const n = 1 + rnd(160);
    const parts = [];
    let top = 0;
    for (let i = 0; i < n; i++) {
      if (rnd(3)) top++;
      const s = pool[rnd(pool.length)] + (rnd(2) ? ' ' : '');
      parts.push([s, top, /^[[\]1]$/.test(s.trim())]);
    }
    const p = para(parts);
    const segs = run(p);
    if (segs !== null) assert.ok(covers(segs, p.texts.length), JSON.stringify({ n, segs }));
  }
});

test('0.15.67 WEB_SENT_ABBR 和伺服器 plamo-translate.js 的 G_ABBR 內容相同', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'plamo-translate.js'), 'utf8');
  const m = /const G_ABBR = new Set\(\[([\s\S]*?)\]\);/.exec(src);
  assert.ok(m, '找得到 G_ABBR');
  const server = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
  assert.ok(server.length > 50);
  assert.deepEqual([...WEB_SENT_ABBR].sort(), server.slice().sort());
});
