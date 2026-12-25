'use strict';
// render/mangalocal/：漫畫本機翻譯 worker 的純影像規則（plans/yakuru-manga-local.md 第 2 節）。真 Python，案例登記在 test-fixtures/manga_local_cases.py 的 CASES。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const ir = require('../image-render');

const VENV = process.env.IMT_TEST_PYTHON || ir.defaultInterpreterPath(process.env);
const HAS_VENV = !!VENV && fs.existsSync(VENV);
const SKIP = !HAS_VENV && '本機沒有 venv';
const DRIVER = path.join(__dirname, '..', 'test-fixtures', 'manga_local_cases.py');

const checks = [];
function check(name, fn) { checks.push([name, fn]); }

let results = null;
let tmp;

function runDriver(names) {
  return new Promise((resolve, reject) => {
    const child = spawn(VENV, ['-I', '-B', DRIVER], { cwd: tmp, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    const out = [];
    const err = [];
    const timer = setTimeout(() => { child.kill(); reject(new Error('python 逾時')); }, 180000);
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => err.push(d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      const map = {};
      for (const line of Buffer.concat(out).toString('utf8').split('\n')) {
        if (!line.trim()) continue;
        const r = JSON.parse(line);
        map[r.case] = r;
      }
      resolve({ code, map, stderr: Buffer.concat(err).toString('utf8') });
    });
    child.stdin.end(names.map((n) => n + '\n').join(''));
  });
}

async function get(name) {
  if (!results) {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-manga-local-py-'));
    try {
      results = await runDriver(['__list__', ...checks.map(([n]) => n)]);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
    assert.equal(results.code, 0, results.stderr);
  }
  const r = results.map[name];
  assert.ok(r, `驅動沒回 ${name}`);
  assert.equal(r.ok, true, `${name} 失敗：${r.error}`);
  return r;
}

const near = (a, b, tol) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= tol);

check('merge_overlap_page', (r) => { assert.equal(r.n, 1); assert.equal(r.overlapPage, 1); });
check('merge_contains_drop', (r) => {
  assert.equal(r.n, 1); assert.equal(r.containsDrop, 1); assert.equal(r.containsKeep, 0); assert.equal(r.action, 'drop');
});
check('merge_contains_keep_two', (r) => {
  assert.equal(r.n, 3); assert.equal(r.containsDrop, 0); assert.equal(r.containsKeep, 1);
  assert.deepEqual(r.srcs, ['page', 'page', 'tile']);
});
check('merge_contains_keep_small', (r) => {
  assert.equal(r.n, 2); assert.equal(r.containsKeep, 1); assert.equal(r.containsDrop, 0); assert.ok(r.ratio <= 3);
});
check('merge_nms', (r) => { assert.equal(r.n, 1); assert.equal(r.nms, 1); assert.equal(r.score, 0.6); });
check('merge_nested', (r) => { assert.equal(r.n, 1); assert.equal(r.nested, 1); assert.deepEqual(r.box, [0, 0, 100, 40]); });

check('dedupe_drop_big', (r) => { assert.deepEqual(r.boxes, [[10, 10, 90, 90], [110, 10, 190, 90]]); });
check('dedupe_drop_small', (r) => { assert.deepEqual(r.boxes, [[0, 0, 200, 100]]); });

check('tighten_white', (r) => { assert.equal(r.tight, true); assert.equal(r.dark, false); assert.ok(near(r.box, r.want, 1), JSON.stringify(r)); });
check('tighten_dark', (r) => { assert.equal(r.tight, true); assert.equal(r.dark, true); assert.ok(near(r.box, r.want, 1), JSON.stringify(r)); });
check('tighten_frame', (r) => { assert.equal(r.tight, true); assert.ok(r.line >= 1); assert.ok(near(r.box, r.want, 1), JSON.stringify(r)); });
check('tighten_uneven', (r) => { assert.equal(r.tight, false); assert.equal(r.reason, 'uneven-bg'); assert.deepEqual(r.box, [50, 40, 250, 200]); });

check('dirfont_v', (r) => { assert.equal(r.dir, 'v'); assert.ok(Math.abs(r.font - 24) <= 2, `font ${r.font}`); assert.equal(r.reliable, true); });
check('dirfont_h', (r) => { assert.equal(r.dir, 'h'); assert.ok(Math.abs(r.font - 24) <= 2, `font ${r.font}`); assert.equal(r.reliable, true); });
check('dirfont_single_v', (r) => { assert.equal(r.dir, 'v'); assert.ok(Math.abs(r.font - 20) <= 2, `font ${r.font}`); });
check('dirfont_single_h', (r) => { assert.equal(r.dir, 'h'); assert.ok(Math.abs(r.font - 20) <= 2, `font ${r.font}`); });
check('dirfont_furigana', (r) => {
  assert.equal(r.dir, 'v'); assert.ok(r.line >= 34, `line ${r.line}`);
  assert.ok(Math.abs(r.font - 24) <= 3, JSON.stringify(r)); assert.equal(r.how, 'seg');
});
check('dirfont_loose_slant', (r) => {
  assert.equal(r.dir, 'v'); assert.ok(r.line >= 34, `line ${r.line}`);
  assert.ok(r.font >= 16 && r.font <= 25, JSON.stringify(r)); assert.equal(r.how, 'deslant');
});

check('dirfont_ruby_column', (r) => { assert.equal(r.ruby, 'v'); assert.equal(r.rows, 'h'); });
check('dirfont_unsplit', (r) => { assert.equal(r.wide, 'h'); assert.equal(r.square, 'v'); });

check('blocks_same_bubble', (r) => {
  assert.equal(r.n, 1); assert.equal(r.kind, 'bubble'); assert.deepEqual(r.bubble, [150, 80, 350, 400]);
  assert.equal(r.parts, 2); assert.equal(r.dir, 'v'); assert.ok(Math.abs(r.font - 20) <= 2); assert.equal(r.score, 0.9); assert.equal(r.id, 1);
});
check('blocks_same_bubble_grounds', (r) => {
  const bubble = [78, 98, 422, 302];
  assert.deepEqual(r.title, [[1, 1], [[2], [1]], [bubble, bubble]], '標題和內文底色差很多：兩塊，仍記成相連');
  for (const k of ['tint', 'same', 'uneven', 'partial']) assert.deepEqual(r[k], [[2], [[]], [bubble]], k);
});
check('nested_own_bubble', (r) => {
  assert.equal(r.own.length, 2, '小的有自己的對話框：兩塊都留');
  const [[big, a], [small, b]] = r.own;
  assert.notDeepEqual(a, b);
  assert.ok(big[3] <= small[1], '大的讓開，不再壓到小的');
  assert.ok(big[3] >= 160, '大的自己的兩行字都還在');
  for (const k of ['shared', 'cuts']) assert.equal(r[k].length, 1, k);
});
check('blocks_neighbors', (r) => {
  assert.equal(r.n, 3);
  assert.deepEqual(r.ids, [1, 2, 3]);
  assert.deepEqual(r.bubbles, [[500, 50, 700, 350], [330, 80, 520, 380], [60, 80, 200, 300]]);
  assert.deepEqual(r.neighbors, [[2], [1], []]);
});
check('blocks_free_merge', (r) => {
  assert.equal(r.n, 2); assert.deepEqual(r.parts, [1, 2]); assert.deepEqual(r.kinds, ['free', 'free']);
  assert.ok(Math.abs(r.fonts[0] - 20) <= 2 && Math.abs(r.fonts[1] - 40) <= 3, JSON.stringify(r.fonts));
});
check('blocks_free_divider', (r) => {
  for (const k of ['blank', 'stub', 'halftone', 'sideBlank']) assert.deepEqual(r[k], [2], `${k} 要併`);
  for (const k of ['line', 'slanted', 'gutter', 'tableLine', 'sideLine']) assert.deepEqual(r[k], [1, 1], `${k} 不併`);
});
check('blocks_free_rows', (r) => {
  assert.deepEqual([r.left, r.center, r.offset], [[2], [2], [1, 1]]);
});
check('blocks_free_inflated', (r) => { assert.deepEqual([r.uneven, r.near, r.clean], [2, 1, 1]); });
check('blocks_narration', (r) => { assert.equal(r.n, 1); assert.equal(r.kind, 'free'); assert.equal(r.bubble, null); assert.equal(r.parts, 2); });
check('blocks_no_bubble', (r) => { assert.equal(r.n, 1); assert.equal(r.kind, 'bubble'); assert.equal(r.bubble, null); assert.equal(r.parts, 2); });
check('blocks_tile_and_dedupe', (r) => {
  assert.equal(r.n, 2); assert.equal(r.overlapPage, 1); assert.equal(r.nestedDrop, 1); assert.equal(r.items, 2);
  for (const b of r.boxes) for (const v of b) assert.ok(Number.isInteger(v));
});

check('order_basic', (r) => { assert.deepEqual(r.order, ['TR', 'TL', 'BR', 'BL']); });
check('order_spread', (r) => { assert.deepEqual(r.order, ['R-top', 'R-low', 'L-top']); });

check('cls_empty_pos', (r) => { assert.equal(r.skip, 'empty'); });
check('cls_empty_neg', (r) => { assert.equal(r.skip, null); });
check('cls_empty_script', (r) => {
  for (const [k, skip] of Object.entries(r.drop)) assert.equal(skip, 'empty', k);
  assert.equal(r.dropBubble, 'empty');
  for (const [k, skip] of Object.entries(r.keep)) assert.equal(skip, null, k);
});
check('cls_runaway_pos', (r) => { assert.equal(r.skip, 'runaway'); assert.equal(r.hit, 'runaway'); });
check('cls_runaway_neg', (r) => {
  for (const k of ['skip', 'unit5', 'iya5', 'unit7', 'haha8', 'haha12', 'haha16', 'haha19']) assert.equal(r[k], null, k);
});
check('cls_runaway_single', (r) => { for (const k of ['skip', 'haha20', 'mixed']) assert.equal(r[k], 'runaway', k); });
check('cls_pageno_pos', (r) => { assert.equal(r.skip, 'pageno'); });
check('cls_pageno_neg', (r) => { assert.equal(r.center, null); assert.equal(r.bubble, null); });
check('cls_margin_pos', (r) => { assert.equal(r.skip, 'margin'); });
check('cls_margin_neg', (r) => { assert.equal(r.center, null); assert.equal(r.big, null); });
check('cls_garbage', (r) => {
  for (const [k, v] of Object.entries(r.pos)) assert.equal(v, 'runaway', k);
  for (const [k, v] of Object.entries(r.neg)) assert.equal(v, null, k);
});
check('cls_sfx_pos', (r) => {
  for (const k of ['repeat', 'big', 'kata', 'kataBig', 'kataHalf', 'kataPunct', 'tsuHira', 'unit1', 'unit2', 'unit3', 'unitLong']) {
    assert.equal(r[k], 'sfx', k);
  }
  assert.equal(r.acceptAlice, 'sfx');
  assert.equal(r.talkDame, null);
});
check('cls_sfx_unsure_pos', (r) => { for (const k of ['kohon', 'ka', 'kaLatin', 'digits', 'edge']) assert.equal(r[k], 'sfx', k); });
check('cls_sfx_unsure_neg', (r) => {
  for (const k of ['title', 'titleMisread', 'line', 'confEdge', 'small', 'long', 'dots', 'dotsKanji', 'bubble', 'noConf', 'alone']) {
    assert.equal(r[k], null, k);
  }
});
check('cls_sfx_neg_words', (r) => {
  for (const [w, skip] of Object.entries(r.words)) assert.equal(skip, null, `框外一般詞「${w}」不該被擋`);
});
check('cls_sfx_adverbs', (r) => {
  for (const [w, skip] of Object.entries(r.words)) assert.equal(skip, null, `疊字副詞「${w}」不該被擋`);
  assert.equal(r.dondon, 'sfx');
});
check('cls_sfx_tsu', (r) => {
  for (const [w, skip] of Object.entries(r.pos)) assert.equal(skip, 'sfx', `「${w}」算擬聲`);
  for (const [w, skip] of Object.entries(r.neg)) assert.equal(skip, null, `「${w}」不該被擋`);
});
for (const name of ['cls_notext_faint', 'cls_notext_crowded', 'cls_notext_tiny']) {
  check(name, (r) => {
    assert.ok(Object.keys(r.pos).length >= 3 && Object.keys(r.neg).length >= 4);
    for (const [k, skip] of Object.entries(r.pos)) assert.equal(skip, 'empty', k);
    for (const [k, skip] of Object.entries(r.neg)) assert.equal(skip, null, k);
  });
}
check('font_by_text', (r) => {
  assert.ok(r.merged >= 26 && r.merged <= 36, `併欄 122 → ${r.merged}`);
  assert.ok(r.twoParts >= 24 && r.twoParts <= 36, `併欄 154 → ${r.twoParts}`);
  assert.ok(r.wide >= 30 && r.wide <= 40, `兩行橫排 158 → ${r.wide}`);
  assert.deepEqual([r.normal, r.rubyBig, r.one, r.noText], [24, 52, 58, 40], '量得合理的不動');
  assert.ok(r.tiny >= 40 && r.tiny <= 55, `單字 6 → ${r.tiny}`);
  assert.ok(r.tinyLatin >= 14 && r.tinyLatin <= 22, `英文 6 → ${r.tinyLatin}`);
  assert.equal(r.narrow, 15);
  assert.deepEqual([r.dots, r.loose, r.tinyNoSrc], [24, 20, 6], '框鬆、標點多、沒給原文的不動');
});
check('cls_notext_order', (r) => { assert.equal(r.noise, 'empty'); assert.equal(r.sfx, 'sfx'); });
check('cls_sfx_neg', (r) => {
  for (const k of ['normal', 'mixed', 'kanji', 'kataKanji', 'bubble', 'bubbleKata', 'kataLong', 'notUnit', 'long']) {
    assert.equal(r[k], null, k);
  }
});

test('驅動腳本的案例表和這裡的斷言一一對應', { skip: SKIP }, async () => {
  const r = await get('__list__');
  assert.deepEqual(r.names, checks.map(([n]) => n).sort());
});

for (const [name, fn] of checks) {
  test(`mangalocal：${name}`, { skip: SKIP }, async () => { fn(await get(name)); });
}
