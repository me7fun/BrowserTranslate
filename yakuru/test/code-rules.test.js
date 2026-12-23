'use strict';
// 掃產品程式碼有沒有違反知識庫定下的寫法（docs/knowledge/pitfalls/）
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const YAKURU = path.join(__dirname, '..');
const USERSCRIPT = path.join(YAKURU, 'userscript', 'translate.user.js');
const LOADER_UPDATE_FUNCTION = 'scheduleCheck';

const TASKKILL_MESSAGE = '不要用 taskkill /T：它只看父行程編號，編號被重用時會結束無關行程。改用 yakuru/claude.js 的 killTree（docs/knowledge/pitfalls/windows-taskkill-tree.md）。';
const XHR_MESSAGE = '送往本機伺服器請用 makeParallelXhr(GM_xmlhttpRequest)：直接呼叫會被 Tampermonkey 排成一筆一筆（docs/knowledge/pitfalls/userscript-requests-to-local-server-serialized.md）。';

const LINE_COMMENT = { js: /(^|\s)\/\/.*$/, cs: /(^|\s)\/\/.*$/, ps1: /(^|\s)#.*$/ };

function blankOutComments(source, ext) {
  let inBlock = false;
  const [blockStart, blockEnd] = ext === 'ps1' ? ['<#', '#>'] : ['/*', '*/'];
  return source.split('\n').map((line) => {
    if (inBlock) {
      const end = line.indexOf(blockEnd);
      if (end < 0) return '';
      inBlock = false;
      return line.slice(end + blockEnd.length);
    }
    if (line.trimStart().startsWith(blockStart)) {
      const end = line.indexOf(blockEnd);
      if (end >= 0) return line.slice(end + blockEnd.length);
      inBlock = true;
      return '';
    }
    return line.replace(LINE_COMMENT[ext], '');
  });
}

function findTaskkillTree(source, ext) {
  const lines = blankOutComments(source, ext);
  const code = ext === 'ps1' ? lines.join('\n').replace(/`\r?\n/g, (m) => ' '.repeat(m.length - 1) + '\v') : lines.join('\n');
  const statementEnd = ext === 'ps1' ? /[;\n]/ : /;/;
  const found = [];
  for (const m of code.matchAll(/taskkill/gi)) {
    const rest = code.slice(m.index);
    const end = rest.search(statementEnd);
    const statement = end < 0 ? rest : rest.slice(0, end);
    if (/["'\s]\/T(?!\w)/i.test(statement)) found.push(code.slice(0, m.index).split(/[\n\v]/).length);
  }
  return found;
}

function enclosingFunction(lines, index) {
  const indentOf = (line) => line.length - line.trimStart().length;
  let indent = indentOf(lines[index]);
  for (let i = index; i >= 0; i -= 1) {
    if (!lines[i].trim() || (i < index && indentOf(lines[i]) >= indent)) continue;
    indent = Math.min(indent, indentOf(lines[i]));
    const m = /\bfunction\s+(\w+)\s*\(/.exec(lines[i]) || /\b(?:const|let|var)\s+(\w+)\s*=\s*(?:async\s*)?(?:\([^)]*\)|\w+)\s*=>/.exec(lines[i]);
    if (m) return m[1];
  }
  return null;
}

function findDirectXhr(source) {
  const lines = blankOutComments(source, 'js');
  const calls = [];
  lines.forEach((line, i) => {
    for (const _ of line.matchAll(/\bGM(?:_xmlhttpRequest|\.xmlHttpRequest)\s*\(/g)) calls.push({ line: i + 1, fn: enclosingFunction(lines, i) });
  });
  return calls;
}

function findXhrViolations(source) {
  let allowed = 1;
  return findDirectXhr(source).filter((call) => {
    if (call.fn === LOADER_UPDATE_FUNCTION && allowed > 0) { allowed -= 1; return false; }
    return true;
  });
}

function productFiles(dir = YAKURU) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return dir === YAKURU && ['test', 'cache', 'node_modules'].includes(entry.name) ? [] : productFiles(file);
    return /\.(js|ps1|cs)$/.test(entry.name) ? [file] : [];
  });
}

test('taskkill /T 檢查：違規寫法會報，正常寫法與註解不報', () => {
  const bad = [
    ['js', "execFile('taskkill', ['/PID', String(pid), '/T', '/F'], () => {});"],
    ['js', "x();\nspawn('taskkill.exe', [\n  '/PID', pid,\n  '/t',\n]);"],
    ['js', 'exec(`taskkill /F /T /PID ${pid}`);'],
    ['ps1', 'taskkill /PID $id /T /F'],
    ['ps1', 'taskkill /PID $id `\n  /T'],
    ['cs', 'Process.Start("taskkill", "/PID " + pid + " /T /F");'],
  ];
  const good = [
    ['js', "execFile('taskkill', ['/PID', String(pid), '/F'], () => {});"],
    ['js', "execFile('taskkill', ['/PID', pid]); run('schtasks', ['/T']);"],
    ['js', "execFile('taskkill', ['/PID', pid, '/TN']);"],
    ['js', '// 不要用 taskkill /T'],
    ['js', '/* 不要用\n taskkill /T */'],
    ['cs', '        // 不用 taskkill /T：它只憑父行程編號認後代'],
    ['ps1', '# taskkill /T 會認錯'],
    ['ps1', 'taskkill /PID $id\nschtasks /T'],
  ];
  for (const [ext, code] of bad) assert.equal(findTaskkillTree(code, ext).length, 1, `該報卻沒報：${code}`);
  for (const [ext, code] of good) assert.deepEqual(findTaskkillTree(code, ext), [], `不該報卻報了：${code}`);
  assert.deepEqual(findTaskkillTree("a();\nb();\nexec('taskkill /T');", 'js'), [3]);
});

test('產品程式碼沒有用 taskkill /T', () => {
  const files = productFiles();
  assert.ok(files.length > 40 && files.some((f) => f.endsWith('.cs')) && files.some((f) => f.endsWith('.ps1')), `掃到的檔案太少（${files.length} 個），檢查範圍可能壞了`);
  const found = files.flatMap((file) => findTaskkillTree(fs.readFileSync(file, 'utf8'), path.extname(file).slice(1))
    .map((line) => `${path.relative(YAKURU, file)}:${line}`));
  assert.deepEqual(found, [], TASKKILL_MESSAGE);
});

test('直接呼叫 GM_xmlhttpRequest 的檢查：載入器查新版放行，其他都報', () => {
  const loader = 'function scheduleCheck() {\n  try {\n    GM_xmlhttpRequest({\n      url,\n    });\n  } catch {}\n}\n';
  assert.deepEqual(findXhrViolations(loader), []);
  assert.deepEqual(findXhrViolations(`${loader}const sendXhr = makeParallelXhr(GM_xmlhttpRequest);\n// GM_xmlhttpRequest({ 這是註解\n`), []);
  assert.deepEqual(findXhrViolations(`${loader}function send() {\n  GM_xmlhttpRequest({ url });\n}\n`), [{ line: 9, fn: 'send' }]);
  assert.deepEqual(findXhrViolations('const send = (url) => {\n  if (url) {\n    GM.xmlHttpRequest({ url });\n  }\n};\n'), [{ line: 3, fn: 'send' }]);
  assert.deepEqual(findXhrViolations('GM_xmlhttpRequest({ url });\n'), [{ line: 1, fn: null }]);
  assert.equal(findXhrViolations(loader + loader).length, 1);
});

test('腳本只有載入器查新版直接呼叫 GM_xmlhttpRequest', () => {
  const source = fs.readFileSync(USERSCRIPT, 'utf8');
  const violations = findXhrViolations(source).map((v) => `translate.user.js:${v.line}（在 ${v.fn || '最外層'}）`);
  assert.deepEqual(violations, [], XHR_MESSAGE);
  assert.equal(findDirectXhr(source).length, 1, `找不到載入器 ${LOADER_UPDATE_FUNCTION} 裡的那一處：改名的話，這支測試的 LOADER_UPDATE_FUNCTION 要一起改`);
});
