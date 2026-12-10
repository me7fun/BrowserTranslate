'use strict';
// 資料位置規則（data-dir.js；plans/imt-lite-dist-stage3.md「發佈後的目錄」）：
// IMT_DATA_DIR（絕對路徑）→ 程式目錄有 release.json 用 %LOCALAPPDATA%\imt-lite\data → 都沒有照舊用程式目錄。
// 案例表和系統匣（tray/ImtTray.cs，test/tray.test.js）共用 test/fixtures/data-dir-cases.json。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { resolveDataDir, dataDirFromEnv, dataPathsFromEnv, isAbsoluteDataDir, RELEASE_MARKER } = require('../data-dir');
const { dataOptionsFromEnv, testOptionsFromEnv } = require('../server');

const CASES = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'data-dir-cases.json'), 'utf8')).cases;

let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'imt-lite-data-dir-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });

test('共用案例表：每一筆輸入得到表上的 dir 與 source', () => {
  assert.ok(CASES.length >= 10);
  for (const c of CASES) {
    const got = resolveDataDir({ programDir: c.programDir, envDataDir: c.envDataDir, releaseExists: c.releaseExists, localAppData: c.localAppData });
    assert.deepEqual(got, c.expect, c.name);
  }
});

test('案例表涵蓋三種情況（IMT_DATA_DIR、有 release.json、都沒有）', () => {
  const sources = new Set(CASES.map((c) => c.expect.source));
  for (const s of ['env', 'release', 'program']) assert.ok(sources.has(s), s);
});

test('isAbsoluteDataDir：只認「磁碟代號＋斜線」或網路路徑；\\\\?\\、\\\\.\\ 前綴與以 . 或空白結尾的段不認', () => {
  // U3：剛好是 . 或 .. 的段照收（Node 與 .NET 解析一致）
  for (const p of ['C:\\a', 'c:/a', 'D:\\', '\\\\nas\\share', '//nas/share', 'D:\\a.b\\c', 'D:\\a\\..\\b', 'D:\\a\\.\\b', 'D:/a/./b/..']) assert.equal(isAbsoluteDataDir(p), true, p);
  for (const p of ['', ' ', 'a', '.\\a', 'C:a', '\\a', '/a', null, undefined, 5,
    '\\\\?\\C:\\data', '\\\\.\\C:\\data', '//?/C:/data', '//./C:/data', 'D:\\data.', 'D:\\data \\x', 'D:\\a\\...\\b', 'D:\\a\\.. \\b', 'D:\\a\\ ']) {
    assert.equal(isAbsoluteDataDir(p), false, String(p));
  }
});

test('S5：IMT_DATA_DIR 有設但不認 → envDataDirRejected 為真（案例表的 envRejected）；沒設或空字串不算', () => {
  const { envDataDirRejected, dataDirWarning } = require('../data-dir');
  for (const c of CASES) assert.equal(envDataDirRejected(c.envDataDir), c.envRejected === true, c.name);
  assert.equal(dataDirWarning({}), null);
  assert.equal(dataDirWarning({ IMT_DATA_DIR: 'D:\\ok' }), null);
  const w = dataDirWarning({ IMT_DATA_DIR: 'relative\\dir', IMT_OTHER: 'secret-value' });
  assert.match(w, /IMT_DATA_DIR/);
  assert.ok(w.includes('relative\\dir'), '印出被拒絕的路徑');
  assert.ok(!w.includes('secret-value'));
});

test('S5：伺服器正式啟動與 --check-config 都會記「IMT_DATA_DIR 不認」那一行（共用 dataDirWarning）', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const main = src.slice(src.indexOf('async function main()'));
  assert.match(main, /dataDirWarning\(process\.env\)/);
  const check = src.slice(src.indexOf('async function checkConfigMain('), src.indexOf('async function main()') > src.indexOf('async function checkConfigMain(') ? src.indexOf('async function main()') : undefined);
  assert.match(check, /dataDirWarning\(env\)/);
});

test('dataDirFromEnv：release.json 要是檔案才算（同名資料夾不算），讀實際的檔案系統', () => {
  const prog = fs.mkdtempSync(path.join(root, 'prog-'));
  const env = { LOCALAPPDATA: 'C:\\Users\\demo\\AppData\\Local' };
  assert.deepEqual(dataDirFromEnv({ programDir: prog, env }), { dir: prog, source: 'program' });
  fs.mkdirSync(path.join(prog, RELEASE_MARKER));
  assert.deepEqual(dataDirFromEnv({ programDir: prog, env }), { dir: prog, source: 'program' }, '資料夾不算');
  fs.rmdirSync(path.join(prog, RELEASE_MARKER));
  fs.writeFileSync(path.join(prog, RELEASE_MARKER), '{"version":"0.15.46"}');
  assert.deepEqual(dataDirFromEnv({ programDir: prog, env }), { dir: 'C:\\Users\\demo\\AppData\\Local\\imt-lite\\data', source: 'release' });
  assert.deepEqual(dataDirFromEnv({ programDir: prog, env: { ...env, IMT_DATA_DIR: 'D:\\x' } }), { dir: 'D:\\x', source: 'env' });
});

test('dataPathsFromEnv：程式目錄的情況和以前的寫法逐字相同（path.join(程式目錄, config.json／cache)）', () => {
  const prog = fs.mkdtempSync(path.join(root, 'prog-'));
  const p = dataPathsFromEnv({ programDir: prog, env: {} });
  assert.equal(p.configPath, path.join(prog, 'config.json'));
  assert.equal(p.cacheDir, path.join(prog, 'cache'));
  const e = dataPathsFromEnv({ programDir: prog, env: { IMT_DATA_DIR: 'D:\\imt-data' } });
  assert.equal(e.configPath, path.join('D:\\imt-data', 'config.json'));
  assert.equal(e.cacheDir, path.join('D:\\imt-data', 'cache'));
});

test('server.dataOptionsFromEnv：開發環境（沒有 release.json、沒設 IMT_DATA_DIR）回空物件＝createServer 照舊用預設路徑', () => {
  // 這個 worktree／clone 本身就是開發環境：server.js 旁邊沒有 release.json
  assert.equal(fs.existsSync(path.join(__dirname, '..', RELEASE_MARKER)), false);
  assert.deepEqual(dataOptionsFromEnv({}), {});
  assert.deepEqual(dataOptionsFromEnv({ LOCALAPPDATA: 'C:\\Users\\demo\\AppData\\Local' }), {});
  assert.deepEqual(dataOptionsFromEnv({ IMT_DATA_DIR: 'relative' }), {}, '相對路徑不認');
  assert.deepEqual(dataOptionsFromEnv({ IMT_DATA_DIR: 'D:\\imt-data' }), {
    configPath: path.join('D:\\imt-data', 'config.json'), cacheDir: path.join('D:\\imt-data', 'cache'),
  });
});

test('測試模式的三個變數照舊最優先（main 先套資料位置、再套測試覆寫）', () => {
  const env = { IMT_DATA_DIR: 'D:\\imt-data', IMT_TEST_MODE: '1', IMT_TEST_CONFIG: 'C:\\t\\config.json', IMT_TEST_CACHE: 'C:\\t\\cache' };
  const merged = { ...dataOptionsFromEnv(env), ...testOptionsFromEnv(env) };
  assert.equal(merged.configPath, 'C:\\t\\config.json');
  assert.equal(merged.cacheDir, 'C:\\t\\cache');
  // 測試模式只設了設定檔：快取照資料位置
  const env2 = { IMT_DATA_DIR: 'D:\\imt-data', IMT_TEST_MODE: '1', IMT_TEST_CONFIG: 'C:\\t\\config.json' };
  const m2 = { ...dataOptionsFromEnv(env2), ...testOptionsFromEnv(env2) };
  assert.equal(m2.configPath, 'C:\\t\\config.json');
  assert.equal(m2.cacheDir, path.join('D:\\imt-data', 'cache'));
});

test('main 照「資料位置 → 測試覆寫」的順序組 createServer 的選項；--check-config 用同一套', () => {
  const { startupPaths } = require('../server');
  const env = { IMT_DATA_DIR: 'D:\\imt-data', IMT_TEST_MODE: '1', IMT_TEST_CONFIG: 'C:\\t\\config.json', IMT_TEST_PORT: '0' };
  assert.deepEqual(startupPaths(env), { ...dataOptionsFromEnv(env), ...testOptionsFromEnv(env) });
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const main = src.slice(src.indexOf('async function main()'));
  assert.match(main, /createServer\(\{\s*\n\s*\.\.\.startupPaths\(process\.env\),/);
  const check = src.slice(src.indexOf('async function checkConfigMain('));
  assert.match(check.slice(0, 1500), /startupPaths\(env\)/);
});
