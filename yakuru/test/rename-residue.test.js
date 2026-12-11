'use strict';
// 改名 Yakuru 的收尾檢查（plans/yakuru-rename.md「命名規則」的收尾條件）：受版控的檔裡不再出現舊產品名與舊的粉紅色碼。
// 用 git grep 查整個 repo 受版控的文字檔（不看 .gitignore 掉的本機檔）。排除清單：
//   - plans/、docs/：歷史紀錄，內容與檔名都不改。
//   - yakuru/test-fixtures/translate-0.15.18.user.js：改名前的舊版腳本原檔（協定相容測試拿它當對手），本來就是舊名字。
//   - 計畫檔的引用（plans/<舊名>-*.md、<舊名>-*.md、「計畫 <舊名>-*」）：計畫檔不改名，引用照舊。
//   - 色碼另外排除兩支「確認舊色不在」的守衛測試（icon.test.js、userscript-static.test.js 把舊色碼寫成比對對象）與這支測試自己。
// 這支測試自己也不寫出舊名字（用拼的），免得排除自己。
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const REPO = path.join(__dirname, '..', '..');
const OLD = ['imt', 'lite'].join('-');
const EXCLUDE = [':!plans', ':!docs', ':!yakuru/test-fixtures/translate-0.15.18.user.js'];

// git grep：-I 不看二進位檔；沒有任何一行符合時 git 結束代碼是 1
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
  // 前提：git grep 真的有在查（計畫檔的引用一定有幾百行）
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
