'use strict';
// 改名 Yakuru 的收尾檢查（plans/yakuru-rename.md「命名規則」的收尾條件）：受版控的檔裡不再出現舊產品名與舊的粉紅色碼。
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const REPO = path.join(__dirname, '..', '..');
const OLD = ['imt', 'lite'].join('-');
const EXCLUDE = [':!plans', ':!docs', ':!yakuru/test-fixtures/translate-0.15.18.user.js'];

function grep(pattern, extra = []) {
  try {
    return execFileSync('git', ['-c', 'core.quotepath=false', 'grep', '-n', '-i', '-I', '-E', pattern, '--', '.', ...EXCLUDE, ...extra],
      { cwd: REPO, encoding: 'utf8', maxBuffer: 1 << 26 }).split('\n').filter(Boolean);
  } catch (e) {
    if (e.status === 1) return [];
    throw e;
  }
}

const PLAN_REF = new RegExp(`plans[\\\\/]${OLD}-[A-Za-z0-9._-]+|${OLD}-[A-Za-z0-9-]+\\.md|計畫 ?${OLD}-[A-Za-z0-9-]+`, 'gi');
const OLD_RE = new RegExp(OLD, 'i');

test('改名收尾：受版控的檔（plans/、docs/、舊版腳本樣本以外）除了計畫檔的引用，沒有舊產品名', () => {
  const lines = grep(OLD);
  const bad = lines.filter((l) => OLD_RE.test(l.replace(/^[^:]+:\d+:/, '').replace(PLAN_REF, '')));
  assert.deepEqual(bad, [], '還有舊名字：給人看的改成 Yakuru、識別字與路徑改成 yakuru（短前綴 imt-／IMT_／Imt 不算）');
  assert.ok(lines.length > 50, String(lines.length));
});

test('改名收尾：舊的原始碼資料夾已經不在版控裡，程式都在 yakuru/ 底下', () => {
  const ls = (p) => execFileSync('git', ['ls-files', '--', p], { cwd: REPO, encoding: 'utf8' }).split('\n').filter(Boolean);
  assert.deepEqual(ls(`${OLD}/`), []);
  for (const f of ['yakuru/server.js', 'yakuru/package.json', 'yakuru/userscript/translate.user.js', 'yakuru/settings.html']) assert.deepEqual(ls(f), [f]);
});

test('改名收尾：舊的粉紅色碼（#ea4c89、滑過 #d63d78、懸浮球翻好時 #b8326b）一個都不剩', () => {
  const lines = grep('ea4c89|d63d78|b8326b', [':!yakuru/test/icon.test.js', ':!yakuru/test/userscript-static.test.js', ':!yakuru/test/rename-residue.test.js']);
  assert.deepEqual(lines, []);
});
