'use strict';
// 腳本相容下限（plans/imt-lite-dist-stage3.md 3a）：腳本每個請求帶 X-Imt-Script: <版本>；
// 功能端點看到比 MIN_SCRIPT_VERSION 低的版本 → 426 SCRIPT_TOO_OLD（內文帶下限）。
// 沒帶標頭（或格式不對）：下限等於引進這個機制的版本時放行，下限調高後當成太舊。
// /api/*、/health、/settings、/userscript/* 不受限；設定頁本身（同源）發的請求也不受限。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

const server = require('../server');
const { createServer, FEATURE_PATHS, MIN_SCRIPT_VERSION, SCRIPT_VERSION_INTRODUCED, scriptTooOld } = server;
const { defaultConfig, deepMerge } = require('../config');

const FAKE = path.join(__dirname, '..', 'test-fixtures', 'fake-claude.js');

let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'imt-lite-script-version-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });

// release／pkg：程式版本（release.json／package.json 的 version；沒給就不放那個檔）。兩個路徑都在暫存資料夾，不讀專案真的檔
async function startServer(t, { minScriptVersion, release, pkg } = {}) {
  const dir = fs.mkdtempSync(path.join(root, 'srv-'));
  const configPath = path.join(dir, 'config.json');
  const token = crypto.randomBytes(32).toString('hex');
  // ticketMode 開著：交件／取件不會先被總開關擋成 404
  fs.writeFileSync(configPath, JSON.stringify(deepMerge(defaultConfig(), { token, ticketMode: true, claude: { command: process.execPath, argsPrefix: [FAKE] } })));
  const htmlPath = path.join(dir, 'settings.html');
  fs.writeFileSync(htmlPath, '<!doctype html><title>t</title>');
  const scriptPath = path.join(dir, 'translate.user.js');
  fs.writeFileSync(scriptPath, '// ==UserScript==\n// @name imt-lite\n// @version      0.15.46\n// @downloadURL  http://127.0.0.1:8787/userscript/translate.user.js\n// ==/UserScript==\n');
  const releaseJsonPath = path.join(dir, 'release.json');
  if (release) fs.writeFileSync(releaseJsonPath, JSON.stringify({ schema: 1, version: release, files: [] }));
  const packageJsonPath = path.join(dir, 'package.json');
  if (pkg) fs.writeFileSync(packageJsonPath, JSON.stringify({ name: 'imt-lite', version: pkg }));
  const log = { info() {}, warn() {} };
  const srv = await createServer({
    configPath, cacheDir: path.join(dir, 'cache'), settingsHtmlPath: htmlPath, userscriptPath: scriptPath, port: 0, log,
    claudeCwd: path.join(dir, 'cwd'), childEnv: { FAKE_CLAUDE_LOG: path.join(dir, 'fake.log') },
    livePlamoAvailability: () => ({ serverPath: '', modelPath: '', serverFound: false, modelFound: false }),
    warmPool: { disabled: true }, releaseJsonPath, packageJsonPath,
    ...(minScriptVersion ? { minScriptVersion } : {}),
  });
  t.after(() => srv.close());
  const port = srv.port;
  return {
    port, token,
    req: (opts) => request(port, opts),
    auth: (extra = {}) => ({ 'X-Token': token, ...extra }),
    sameOrigin: (extra = {}) => ({ 'Sec-Fetch-Site': 'same-origin', Origin: `http://127.0.0.1:${port}`, ...extra }),
  };
}

function request(port, { method = 'GET', path: p = '/', headers = {}, body } = {}) {
  const hdrs = { Host: `127.0.0.1:${port}`, ...headers };
  let payload = null;
  if (body !== undefined) {
    payload = Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    hdrs['Content-Type'] = 'application/json';
    hdrs['Content-Length'] = payload.length;
  }
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: p, headers: hdrs, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json;
        try { json = JSON.parse(text); } catch { json = undefined; }
        resolve({ status: res.statusCode, json, text });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

// 每個功能端點送一筆內容是 JSON 陣列的 POST：過了下限的話由端點自己以「必須是物件」回 400（不會真的翻譯、不會開直播會話），被擋就是 426
const featurePost = (s, p, extra = {}) => s.req({ method: 'POST', path: p, headers: { ...extra }, body: '[]' });

// ---------------------------------------------------------------------------

test('常數：下限＝引進這個機制的腳本版本 0.15.46', () => {
  assert.equal(SCRIPT_VERSION_INTRODUCED, '0.15.46');
  assert.equal(MIN_SCRIPT_VERSION, '0.15.46');
});

test('功能端點清單＝路由表裡所有 /translate/* 與 /write；/api/*、/health、/settings、/userscript/* 都不在裡面', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const block = /const routes = \{([\s\S]*?)\n {2}\};/.exec(src);
  assert.ok(block, '找不到路由表');
  const routes = [...block[1].matchAll(/^\s*'([^']+)':/gm)].map((m) => m[1]);
  assert.ok(routes.length > 20, routes.join(','));
  const feature = routes.filter((r) => r.startsWith('/translate/') || r === '/write');
  assert.deepEqual([...FEATURE_PATHS].sort(), feature.sort(), '新增功能端點時要加進 FEATURE_PATHS');
  const ungated = routes.filter((r) => !feature.includes(r));
  for (const r of ungated) assert.ok(/^\/api\//.test(r) || r === '/health' || r === '/settings' || /^\/userscript\//.test(r), `沒分類的路由：${r}`);
  assert.ok(Object.isFrozen(FEATURE_PATHS));
});

test('scriptTooOld：低於／等於／高於；沒帶或格式不對 → 下限等於引進版本時放行、調高後當成太舊', () => {
  const at = SCRIPT_VERSION_INTRODUCED;
  assert.equal(scriptTooOld('0.15.45', at), true);
  assert.equal(scriptTooOld('0.14.99', at), true);
  assert.equal(scriptTooOld('0.15.46', at), false);
  for (const v of ['0.15.47', '0.16.0', '1.0.0', '0.15.100']) assert.equal(scriptTooOld(v, at), false, v);
  for (const v of [undefined, '', 'abc', '0.15', '0.15.46.1', ' 0.15.46', '0.15.46 ', 'v0.15.46', '0.15.46-beta', '0.15.46, 0.15.46', '1'.repeat(30)]) {
    assert.equal(scriptTooOld(v, at), false, `下限＝引進版本：${JSON.stringify(v)} 當成沒帶 → 放行`);
    assert.equal(scriptTooOld(v, '0.15.50'), true, `下限調高：${JSON.stringify(v)} 當成沒帶 → 太舊`);
  }
  assert.equal(scriptTooOld('0.15.49', '0.15.50'), true);
  assert.equal(scriptTooOld('0.15.50', '0.15.50'), false);
  assert.equal(scriptTooOld('0.15.9', '0.15.10'), true, '逐段比數字，不是比字串');
});

test('HTTP（下限＝0.15.46）：每個功能端點——低於 → 426 SCRIPT_TOO_OLD（內文帶下限）；等於、高於、沒帶、格式不對 → 不擋', async (t) => {
  const s = await startServer(t);
  for (const p of FEATURE_PATHS) {
    const low = await featurePost(s, p, s.auth({ 'X-Imt-Script': '0.15.45' }));
    assert.equal(low.status, 426, `${p}：${low.text}`);
    assert.equal(low.json.error.code, 'SCRIPT_TOO_OLD');
    assert.equal(low.json.error.minVersion, '0.15.46');
    assert.ok(low.json.error.message.includes('0.15.46'), low.json.error.message);
    for (const v of ['0.15.46', '0.15.47', '1.0.0', undefined, 'abc', '0.15']) {
      const r = await featurePost(s, p, s.auth(v === undefined ? {} : { 'X-Imt-Script': v }));
      assert.notEqual(r.status, 426, `${p} ${v}：${r.text}`);
    }
  }
});

test('HTTP：沒有通行碼的請求照舊 401（先驗通行碼，不透露下限）', async (t) => {
  const s = await startServer(t);
  const r = await featurePost(s, '/translate/subtitles', { 'X-Imt-Script': '0.1.0' });
  assert.equal(r.status, 401);
});

test('HTTP（下限調高到 0.15.50）：舊腳本（沒帶、格式不對、較低）的功能請求被拒；/api/status、/api/*、/userscript/latest、腳本安裝、/settings、/health 照常', async (t) => {
  const s = await startServer(t, { minScriptVersion: '0.15.50' });
  for (const p of FEATURE_PATHS) {
    for (const h of [{}, { 'X-Imt-Script': 'abc' }, { 'X-Imt-Script': '0.15.49' }, { 'X-Imt-Script': '0.15.46' }]) {
      const r = await featurePost(s, p, s.auth(h));
      assert.equal(r.status, 426, `${p} ${JSON.stringify(h)}`);
      assert.equal(r.json.error.minVersion, '0.15.50');
    }
    const ok = await featurePost(s, p, s.auth({ 'X-Imt-Script': '0.15.50' }));
    assert.notEqual(ok.status, 426, p);
  }
  // 系統匣的健康檢查（帶通行碼、不帶腳本版本）
  const st = await s.req({ path: '/api/status', headers: s.auth() });
  assert.equal(st.status, 200);
  // 設定頁的 /api/*（同源、沒有通行碼）與腳本讀設定（通行碼）
  assert.equal((await s.req({ path: '/api/settings', headers: s.sameOrigin() })).status, 200);
  assert.equal((await s.req({ path: '/api/settings', headers: s.auth({ 'X-Imt-Script': '0.1.0' }) })).status, 200);
  const quick = await s.req({ method: 'PATCH', path: '/api/settings/quick', headers: s.auth({ 'X-Imt-Script': '0.1.0' }), body: { targetLang: 'ja' } });
  assert.equal(quick.status, 200, quick.text);
  // 太舊的腳本要靠這兩個換新版
  const latest = await s.req({ path: '/userscript/latest', headers: s.auth() });
  assert.equal(latest.status, 200, latest.text);
  assert.equal(latest.json.version, '0.15.46');
  assert.equal((await s.req({ path: '/userscript/translate.user.js' })).status, 200);
  assert.equal((await s.req({ path: '/settings' })).status, 200);
  assert.equal((await s.req({ path: '/health', headers: s.auth() })).status, 200);
});

test('HTTP（下限調高）：設定頁本身（同源）發的功能請求不受下限限制；跨站的照樣擋', async (t) => {
  const s = await startServer(t, { minScriptVersion: '0.15.50' });
  const same = await featurePost(s, '/translate/subtitles', s.sameOrigin(s.auth()));
  assert.notEqual(same.status, 426, same.text);
  const cross = await featurePost(s, '/translate/subtitles', s.auth({ 'Sec-Fetch-Site': 'cross-site', Origin: 'https://evil.example' }));
  assert.equal(cross.status, 426);
  // 同源但 Origin 不對（不是設定頁）：不算設定頁
  const wrongOrigin = await featurePost(s, '/translate/subtitles', s.auth({ 'Sec-Fetch-Site': 'same-origin', Origin: 'http://127.0.0.1:1' }));
  assert.equal(wrongOrigin.status, 426);
});

test('程式版本和腳本版本分開：程式版本（release.json／package.json）調高或調低都不影響 426 門檻；/userscript/latest 的 version 仍是腳本 @version', async (t) => {
  const cases = [
    { release: '9.9.9' }, { release: '0.0.1' },   // 公開版：程式版本比下限高很多、低很多
    { pkg: '9.9.9' }, { pkg: '0.0.1' },           // git clone
  ];
  for (const c of cases) {
    const s = await startServer(t, c);
    const label = JSON.stringify(c);
    const st = await s.req({ path: '/api/status', headers: s.auth() });
    assert.equal(st.json.appVersion, c.release || c.pkg, label);
    assert.equal(st.json.userscriptVersion, '0.15.46', label);
    for (const p of ['/translate/subtitles', '/write']) {
      const low = await featurePost(s, p, s.auth({ 'X-Imt-Script': '0.15.45' }));
      assert.equal(low.status, 426, `${label} ${p}`);
      assert.equal(low.json.error.minVersion, MIN_SCRIPT_VERSION, label);
      for (const v of ['0.15.46', '0.15.47']) assert.notEqual((await featurePost(s, p, s.auth({ 'X-Imt-Script': v }))).status, 426, `${label} ${p} ${v}`);
    }
    const latest = await s.req({ path: '/userscript/latest', headers: s.auth() });
    assert.equal(latest.status, 200, latest.text);
    assert.equal(latest.json.version, '0.15.46', `${label}：/userscript/latest 回腳本版本`);
  }
  // 下限調高時同理：程式版本比新下限高也不放行舊腳本
  const s = await startServer(t, { minScriptVersion: '0.15.50', release: '9.9.9' });
  assert.equal((await featurePost(s, '/translate/subtitles', s.auth({ 'X-Imt-Script': '0.15.49' }))).status, 426);
  assert.notEqual((await featurePost(s, '/translate/subtitles', s.auth({ 'X-Imt-Script': '0.15.50' }))).status, 426);
});

test('createServer：minScriptVersion 不是 x.y.z → 啟動失敗（不讓測試選項變成「什麼都不擋」）', async () => {
  const dir = fs.mkdtempSync(path.join(root, 'bad-min-'));
  const configPath = path.join(dir, 'config.json');
  fs.writeFileSync(configPath, JSON.stringify({ token: 'a'.repeat(64) }));
  await assert.rejects(createServer({ configPath, cacheDir: path.join(dir, 'cache'), port: 0, log: { info() {}, warn() {} }, minScriptVersion: 'abc' }), /minScriptVersion/);
});
