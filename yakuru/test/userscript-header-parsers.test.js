'use strict';
// 腳本標頭多了 @name:xx（Tampermonkey 依瀏覽器語言顯示的名稱）與 @icon／@icon64（很長的 PNG data URI）：
// 每個讀標頭的地方拿真的 userscript/translate.user.js 都還讀得出同一個 @version、伺服器下載時只換埠號、名稱與圖示原樣送出。
// 系統匣（ImtTray.cs）的兩種讀法另外在 tray.test.js、tray-update.test.js 用真的腳本檔測（只在 Windows 跑）。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

const SCRIPT = path.join(__dirname, '..', 'userscript', 'translate.user.js');
const SOURCE = fs.readFileSync(SCRIPT, 'utf8');
const OLD_SOURCE = fs.readFileSync(path.join(__dirname, '..', 'test-fixtures', 'translate-0.15.18.user.js'), 'utf8');
const { createServer, parseUserscriptVersion, parseUserscriptShellNeeded } = require('../server');
const { readScriptVersion } = require('../tools/make-release');
const { defaultConfig, deepMerge } = require('../config');

const GM_NAMES = ['GM_registerMenuCommand', 'GM_xmlhttpRequest', 'GM_getValue', 'GM_setValue'];
for (const n of GM_NAMES) globalThis[n] = () => undefined;
delete require.cache[require.resolve(SCRIPT)];
const us = require(SCRIPT);
for (const n of GM_NAMES) delete globalThis[n];

const VERSION = us.VERSION;
const EXTRA_LINES = SOURCE.split('\n').filter((l) => /^\/\/ @(?:name:|icon)/.test(l));

test('前提：標頭確實有 4 行 @name:xx、@icon、@icon64（各一行，圖示那兩行上千字元）', () => {
  assert.equal(EXTRA_LINES.length, 6, EXTRA_LINES.map((l) => l.slice(0, 30)).join('\n'));
  assert.ok(EXTRA_LINES.filter((l) => /^\/\/ @icon/.test(l)).every((l) => l.length > 1000));
});

test('伺服器 parseUserscriptVersion／parseUserscriptShellNeeded：真的腳本讀出 @version 與 SHELL_NEEDED', () => {
  assert.equal(parseUserscriptVersion(SOURCE), VERSION);
  assert.equal(parseUserscriptShellNeeded(SOURCE), us.SHELL_NEEDED);
});

test('打包工具 readScriptVersion：真的腳本讀出 @version、沒有問題', () => {
  const r = readScriptVersion(SOURCE);
  assert.equal(r.version, VERSION);
  assert.deepEqual(r.problems, []);
});

test('腳本 parseUserscriptHeader／checkLoaderCode（載入器驗新版）：@version 只有一個；0.15.18 安裝版的同名函式（舊外殼拿它驗新版）讀出一樣的 @version', () => {
  assert.deepEqual(us.parseUserscriptHeader(SOURCE).version, [VERSION]);
  // checkLoaderCode 沒有匯出：走 validateUpdateResponse（裡面先跑 checkLoaderCode，標頭版本不符回 header-mismatch）
  const token = 'k'.repeat(64);
  const signature = crypto.createHmac('sha256', token).update(SOURCE, 'utf8').digest('hex');
  const ok = us.validateUpdateResponse({ version: VERSION, code: SOURCE, signature }, { builtinVersion: '0.15.18', token });
  assert.ok(ok.ok, JSON.stringify(ok.reason));
  const src = /^function parseUserscriptHeader\(source\) \{\n[\s\S]*?\n\}\n/m.exec(OLD_SOURCE);
  assert.ok(src, '0.15.18 夾具裡找不到 parseUserscriptHeader');
  const oldParse = new Function(`${src[0]}; return parseUserscriptHeader;`)();
  const h = oldParse(SOURCE);
  assert.deepEqual(h.version, [VERSION]);
  assert.deepEqual(h.name, ['Yakuru']);
  assert.deepEqual(h.namespace, ['yakuru']);
});

test('伺服器 /userscript/translate.user.js 送真的腳本：只換 @downloadURL／@updateURL 的埠號，@name:xx 與圖示原樣；/userscript/latest 的 version、shellNeeded 照讀', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-header-parsers-'));
  const configPath = path.join(dir, 'config.json');
  const token = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(configPath, JSON.stringify(deepMerge(defaultConfig(), { token, userscriptAutoUpdate: true })));
  const htmlPath = path.join(dir, 'settings.html');
  fs.writeFileSync(htmlPath, '<!doctype html><title>t</title>');
  const srv = await createServer({
    configPath, cacheDir: path.join(dir, 'cache'), settingsHtmlPath: htmlPath, userscriptPath: SCRIPT, port: 0,
    log: { info() {}, warn() {} }, claudeCwd: path.join(dir, 'cwd'),
    livePlamoAvailability: () => ({ serverPath: '', modelPath: '', serverFound: false, modelFound: false }),
    warmPool: { disabled: true },
    releaseJsonPath: path.join(dir, 'release.json'), packageJsonPath: path.join(dir, 'package.json'),
  });
  // 先關伺服器再刪暫存資料夾（Windows 上檔案還開著時刪不掉；刪失敗也不能讓 srv.close 沒跑、行程結束不了）
  t.after(async () => {
    try { await srv.close(); } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
  });
  const get = (p, headers = {}) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: srv.port, path: p, headers: { Host: `127.0.0.1:${srv.port}`, ...headers }, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end();
  });

  const r = await get('/userscript/translate.user.js');
  assert.equal(r.status, 200);
  const want = SOURCE.replace(/^(\/\/ @(?:downloadURL|updateURL) +http:\/\/127\.0\.0\.1:)8787\//gm, `$1${srv.port}/`);
  assert.notEqual(want, SOURCE, '有換到埠號');
  assert.equal(r.text, want, '除了兩行埠號，整份一字不差');
  for (const l of EXTRA_LINES) assert.ok(r.text.split('\n').includes(l), l.slice(0, 40));

  const latest = await get('/userscript/latest', { 'X-Token': token });
  assert.equal(latest.status, 200, latest.text.slice(0, 200));
  const j = JSON.parse(latest.text);
  assert.equal(j.version, VERSION);
  assert.equal(j.shellNeeded, us.SHELL_NEEDED);
  assert.equal(j.code, SOURCE);
  assert.ok(us.validateUpdateResponse(j, { builtinVersion: '0.15.18', token }).ok, '腳本端（載入器）接受這個回應');
});
