'use strict';
// render/mangalocal/ruby.py：讀字前塗掉標音（plans/yakuru-manga-lettering.md 步驟 6）。真 Python，案例在 test-fixtures/manga_local_ruby_cases.py 的 CASES。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ir = require('../image-render');

const VENV = process.env.IMT_TEST_PYTHON || ir.defaultInterpreterPath(process.env);
const SKIP = !(VENV && fs.existsSync(VENV)) && '本機沒有 venv';
const DRIVER = path.join(__dirname, '..', 'test-fixtures', 'manga_local_ruby_cases.py');

const checks = [];
function check(name, fn) { checks.push([name, fn]); }

let results = null;
function get(name) {
  if (!results) {
    const input = ['__list__', ...checks.map(([n]) => n)].join('\n') + '\n';
    const r = spawnSync(VENV, ['-I', '-B', DRIVER], { input, encoding: 'utf8', timeout: 120000, windowsHide: true });
    assert.equal(r.status, 0, r.stderr || String(r.error));
    results = {};
    for (const line of r.stdout.split('\n')) {
      if (line.trim()) { const o = JSON.parse(line); results[o.case] = o; }
    }
  }
  const r = results[name];
  assert.ok(r, `驅動沒回 ${name}`);
  assert.equal(r.ok, true, `${name} 失敗：${r.error}`);
  return r;
}

function masked(r) {
  assert.equal(r.reason, null, JSON.stringify(r));
  assert.ok(r.n >= 1);
  assert.equal(r.clean, true, `塗完要和只有正文的圖一樣：${JSON.stringify(r)}`);
  assert.equal(r.intact, true, '不能改到傳進來的圖');
  assert.equal(r.shape, true);
}
function untouched(r) {
  assert.equal(r.same, true, `不該塗：${JSON.stringify(r)}`);
  assert.equal(r.n, 0);
  assert.ok(r.reason);
}

for (const name of ['v_edge', 'v_between', 'v_dark']) check(name, masked);
check('h_above', (r) => { masked(r); assert.equal(r.n, 2); });
for (const name of ['ellipsis', 'small_tsu', 'narrow_kana', 'font_wrong']) check(name, untouched);
check('dots', (r) => { untouched(r); assert.ok(r.skipped.dots, JSON.stringify(r)); });
check('dash', (r) => { untouched(r); assert.ok(r.skipped.long, JSON.stringify(r)); });
check('small_text_higher', (r) => { untouched(r); assert.ok(r.skipped.beside, JSON.stringify(r)); });
check('line_in_main', (r) => { untouched(r); assert.ok(r.skipped.line, JSON.stringify(r)); });
check('tone', untouched);
check('color_bg', (r) => { untouched(r); assert.equal(r.reason, 'color-bg'); });
check('blank', (r) => { untouched(r); assert.equal(r.reason, 'no-ink'); });

test('驅動腳本的案例表和這裡的斷言一一對應', { skip: SKIP }, () => {
  assert.deepEqual(get('__list__').names, checks.map(([n]) => n).sort());
});

for (const [name, fn] of checks) {
  test(`塗標音：${name}`, { skip: SKIP }, () => { fn(get(name)); });
}
