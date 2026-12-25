'use strict';
// worker 找完字就能確定不是漫畫的不讀字（plans/yakuru-image-route-gate.md）。真 Python、假模型，案例在 test-fixtures/manga_local_page_gate_cases.py。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ir = require('../image-render');
const { isComicPage } = require('../image-local');

const VENV = process.env.IMT_TEST_PYTHON || ir.defaultInterpreterPath(process.env);
const SKIP = !(VENV && fs.existsSync(VENV)) && '本機沒有 venv';
const CASES = path.join(__dirname, '..', 'test-fixtures', 'manga_local_page_gate_cases.py');

function run(name) {
  const r = spawnSync(VENV, ['-I', '-B', CASES, name], { encoding: 'utf8', cwd: os.tmpdir(), windowsHide: true, timeout: 120000, maxBuffer: 256 * 1024 * 1024 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}
const check = (title, name, fn) => test(title, { skip: SKIP }, () => fn(run(name)));

const PLAIN_KEYS = ['blocks', 'color', 'device', 'ok', 'reader', 'version', 'why'];

check('擋下的：不碰讀字器、blocks 是空的、gated、ms.ocr 是 0，其餘欄位和沒帶 pageGate 時一樣；超過 200 塊也不帶 overLimit；沒有塊也算擋下', 'reply', (r) => {
  for (const [gated, plain] of [['gated', 'plain'], ['overGated', 'overPlain']]) {
    assert.deepEqual([r[gated].touched, r[gated].ocr, r[plain].touched], [0, 0, 1], gated);
    const same = { ...r[plain].res };
    delete same.overLimit;
    assert.deepEqual(r[gated].res, { ...same, blocks: [], gated: true }, gated);
  }
  assert.deepEqual([r.overPlain.res.overLimit, r.gated.res.color], [1, 0.3123]);
  assert.deepEqual([r.empty.res.gated, r.empty.touched], [true, 0]);
  assert.deepEqual(r.lazy, ['manga-ocr', 0], '讀字器還沒載入：用預定的名字判斷，不為了名字載入');
});

check('沒擋下的：回應和不帶 pageGate 時逐欄相同，不多 gated；不帶 pageGate 時該擋的圖照樣讀字、欄位不變', 'reply', (r) => {
  assert.deepEqual(r.comicPass, r.comic);
  assert.equal(r.comic.res.blocks.length, 2);
  for (const k of ['plain', 'comic', 'comicPass']) assert.deepEqual([Object.keys(r[k].res).sort(), r[k].touched], [PLAIN_KEYS, 1], k);
  assert.equal(r.plain.res.blocks.length, 3);
});

check('pageGate 不是 single、stacked，或和 comicGate 同時帶 → RENDER_FAILED／page-gate；null 等於沒帶', 'errors', (r) => {
  const bad = ['RENDER_FAILED', 'page-gate'];
  assert.deepEqual(r, { bad: Array(7).fill(bad), both: [bad, bad], none: 'read' });
});

check('單獨一張的邊界：沒有直排、直排一定不到一半、彩色而且直排對話框不到 2 塊才擋；剛好在門檻上的讀字', 'edges', ({ single }) => {
  assert.deepEqual(single, {
    沒有塊: true, 沒有直排: true, 直排剛好一半: false, 直排不到一半: true,
    '框外 1 塊不會併': true, '框外 2 塊不會併': true, '框外 3 塊可能併成 1 塊': false, '框外 4 塊最少剩 2 塊': true, '框外 5 塊可能併成 1 塊': false,
    '1 塊直排對話框、顏色 0.0499': false, '1 塊直排對話框、顏色 0.05': true,
    '1 塊直排對話框、顏色四捨五入成 0.05': true, '1 塊直排對話框、顏色四捨五入成 0.0499': false,
    '2 塊直排對話框、彩色': false, 框外的直排不算對話框: true, 橫排的對話框不算: true, 單獨一張不看好對話框: true,
  });
});

check('緊貼的邊界：直排對話框 1 塊就讀字；PaddleOCR-VL 而且有一塊好對話框就讀字（分數照回應的四位小數、框寬到八成），其他讀字器照擋', 'edges', ({ stacked }) => {
  assert.deepEqual(stacked, {
    '1 塊直排對話框、彩色': false, '沒有直排對話框、顏色 0.05': true, '沒有直排對話框、顏色 0.0499': false,
    '好對話框、PaddleOCR-VL': false, '好對話框、manga-ocr': true, '好對話框、PaddleOCR-VL 還沒載入': false, '好對話框、只有一塊': false, 都在框外: true,
    '分數 0.85': false, '分數 0.8499': true, '分數四捨五入成 0.85': false, 框寬剛好八成: false, 框寬超過八成: true,
  });
});

check('一列 5 個框外塊讀完會連環併成 1 塊、直排變成過半：不能擋', 'chain', (r) => {
  assert.deepEqual([r.gated, r.src], [false, ['これはせりふ', '第1話2章']]);
  assert.equal(isComicPage(r.page), true);
});

check('一致性：worker 擋下的，讀完字的塊交給 isComicPage 都是「不是漫畫」（單獨、緊貼）', 'consistency', ({ width, pages, joined, turned }) => {
  const seen = { stopped: 0, comic: 0, missed: 0 };
  const wrong = [];
  for (const { blocks, reader, verdicts } of pages) {
    for (const [gate, color, stopped] of verdicts) {
      const comic = isComicPage({ blocks, color, reader, width }, { stacked: gate === 'stacked' });
      if (stopped && comic) wrong.push({ gate, color, reader, dirs: blocks.map((b) => `${b.kind}-${b.dir}`).join(' ') });
      seen[stopped ? 'stopped' : (comic ? 'comic' : 'missed')] += 1;
    }
  }
  assert.deepEqual(wrong.slice(0, 5), [], `擋錯 ${wrong.length} 個`);
  for (const [k, n] of Object.entries({ ...seen, joined, turned })) assert.ok(n > 100, `組合沒涵蓋到 ${k}：${n}`);
});
