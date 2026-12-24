'use strict';
// 漫畫本機翻譯：擬聲不翻、台詞不誤擋（plans/yakuru-manga-lettering.md 步驟 4）。真 Python，案例在 test-fixtures/manga_local_sfx_cases.py 的 CASES。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ir = require('../image-render');

const VENV = process.env.IMT_TEST_PYTHON || ir.defaultInterpreterPath(process.env);
const SKIP = !(VENV && fs.existsSync(VENV)) && '本機沒有 venv';
const DRIVER = path.join(__dirname, '..', 'test-fixtures', 'manga_local_sfx_cases.py');

const checks = [];
function check(name, fn) { checks.push([name, fn]); }

let results = null;
function get(name) {
  if (!results) {
    const names = ['__list__', ...checks.map(([n]) => n)];
    const r = spawnSync(VENV, ['-I', '-B', DRIVER], {
      cwd: os.tmpdir(), input: names.map((n) => n + '\n').join(''), encoding: 'utf8', timeout: 60000, windowsHide: true,
    });
    assert.equal(r.status, 0, r.stderr);
    results = Object.fromEntries(r.stdout.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l)).map((x) => [x.case, x]));
  }
  const r = results[name];
  assert.ok(r, `驅動沒回 ${name}`);
  assert.equal(r.ok, true, `${name} 失敗：${r.error}`);
  return r;
}

function all(map, want) {
  assert.ok(Object.keys(map).length);
  for (const [k, skip] of Object.entries(map)) assert.equal(skip, want, `「${k}」`);
}

check('nobox_sfx', (r) => { all(r.pos, 'sfx'); all(r.neg, null); });
check('nobox_only_sfx', (r) => { all(r.neg, null); });
check('talk_font', (r) => { assert.equal(r.mixed, 'sfx'); assert.equal(r.none, null); });
check('bubble_words', (r) => { all(r.pos, 'sfx'); all(r.neg, null); });
check('free_words', (r) => { all(r.pos, 'sfx'); all(r.neg, null); });
check('free_talk', (r) => { all(r.neg, null); all(r.small, null); all(r.pos, 'sfx'); assert.equal(r.unsure, 'sfx'); });

test('驅動腳本的案例表和這裡的斷言一一對應', { skip: SKIP }, () => {
  assert.deepEqual(get('__list__').names, checks.map(([n]) => n).sort());
});

for (const [name, fn] of checks) {
  test(`擬聲與台詞：${name}`, { skip: SKIP }, () => { fn(get(name)); });
}
