'use strict';
// 設定頁的「檢查更新」（plans/imt-lite-dist-stage3.md 3d）：POST /api/update/check → 伺服器查 GitHub 的 releases/latest，
// 回 { current, latest, hasUpdate, isRelease }。上游一律是假的（test-fixtures/components-harness.js 的假 HTTPS：把 https.get 轉到本機），
// 不連 GitHub。授權沿用 /api/* 的規則（通行碼或設定頁同源），不受腳本相容下限限制；伺服器不換自己的檔。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

const { createServer } = require('../server');
const { defaultConfig, deepMerge } = require('../config');
const H = require('../test-fixtures/components-harness');
const U = require('../update-check');

const FAKE_CLAUDE = path.join(__dirname, '..', 'test-fixtures', 'fake-claude.js');
const API_KEY = 'api.github.com/repos/me7fun/BrowserTranslate/releases/latest';
const quietLog = { info() {}, warn() {} };

let root;
let fake;
test.before(async () => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'imt-lite-update-check-')); fake = await H.startFakeHttps(); });
test.after(async () => { await fake.close(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });

function latest(version, { zipUrl, sumsUrl, tag = `v${version}`, omit } = {}) {
  const assets = [
    { name: `imt-lite-${version}.zip`, browser_download_url: zipUrl || `https://github.com/me7fun/BrowserTranslate/releases/download/v${version}/imt-lite-${version}.zip` },
    { name: 'SHA256SUMS.txt', browser_download_url: sumsUrl || `https://github.com/me7fun/BrowserTranslate/releases/download/v${version}/SHA256SUMS.txt` },
  ].filter((a) => a.name !== omit);
  return Buffer.from(JSON.stringify({ tag_name: tag, name: version, body: 'notes', draft: false, assets }));
}

function rawRequest(port, { method = 'GET', path: p = '/', headers = {}, body } = {}) {
  const hdrs = { Host: `127.0.0.1:${port}`, ...headers };
  let payload = null;
  if (body !== undefined) {
    payload = Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    if (!Object.keys(hdrs).some((k) => k.toLowerCase() === 'content-type')) hdrs['Content-Type'] = 'application/json';
    hdrs['Content-Length'] = payload.length;
  }
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: p, headers: hdrs, agent: false });
    req.on('response', (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json;
        try { json = JSON.parse(text); } catch { json = undefined; }
        resolve({ status: res.statusCode, text, json });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function startServer(t, { release = '1.0.0', script = '1.0.0', timeoutMs, minScriptVersion } = {}) {
  const dir = fs.mkdtempSync(path.join(root, 'srv-'));
  const token = `UPDTOKEN${crypto.randomBytes(24).toString('hex')}`;
  const configPath = path.join(dir, 'config.json');
  fs.writeFileSync(configPath, JSON.stringify(deepMerge(defaultConfig(), { token, claude: { command: process.execPath, argsPrefix: [FAKE_CLAUDE] } }), null, 2));
  fs.writeFileSync(path.join(dir, 'translate.user.js'), `// ==UserScript==\n// @version      ${script}\n// ==/UserScript==\n`);
  const releaseJsonPath = path.join(dir, 'release.json');
  if (release) fs.writeFileSync(releaseJsonPath, JSON.stringify({ schema: 1, version: release, files: [] }));
  const srv = await createServer({
    configPath, cacheDir: path.join(dir, 'cache'), settingsHtmlPath: path.join(dir, 'settings.html'),
    userscriptPath: path.join(dir, 'translate.user.js'), port: 0, log: quietLog, claudeCwd: path.join(dir, 'cwd'),
    childEnv: { FAKE_CLAUDE_VERSION: 'fake-1.0.0' }, releaseJsonPath,
    updateCheck: { get: fake.get, timeoutMs }, ...(minScriptVersion ? { minScriptVersion } : {}),
  });
  t.after(async () => { await srv.close(); });
  const s = {
    srv, token, port: srv.port,
    auth: (extra = {}) => ({ 'X-Token': token, ...extra }),
    sameOrigin: (extra = {}) => ({ 'Sec-Fetch-Site': 'same-origin', Origin: `http://127.0.0.1:${srv.port}`, ...extra }),
  };
  s.check = (headers = s.auth(), body = {}) => rawRequest(s.port, { method: 'POST', path: '/api/update/check', headers, body });
  return s;
}

// ---------------------------------------------------------------------------
// 純函式
// ---------------------------------------------------------------------------

test('compareVersions：數字逐段比（1.10.0 比 1.9.0 新、0.15.100 比 0.15.46 新）；格式不對丟例外', () => {
  assert.equal(U.compareVersions('1.10.0', '1.9.0'), 1);
  assert.equal(U.compareVersions('0.15.100', '0.15.46'), 1);
  assert.equal(U.compareVersions('2.0.0', '10.0.0'), -1);
  assert.equal(U.compareVersions('1.2.3', '1.2.3'), 0);
  for (const bad of ['1.2', 'v1.2.3', '1.2.3-beta', '', null]) assert.throws(() => U.compareVersions(bad, '1.0.0'), String(bad));
  assert.equal(U.versionFromTag('v0.15.47'), '0.15.47');
  assert.equal(U.versionFromTag('0.15.47'), '0.15.47');
  assert.equal(U.versionFromTag('nightly'), null);
});

test('查新版的網址寫死成這個公開儲存庫；網址主機規則和系統匣（ImtTray.cs 的 UpdateLogic）相同', () => {
  assert.equal(U.LATEST_URL, 'https://api.github.com/repos/me7fun/BrowserTranslate/releases/latest');
  const cs = fs.readFileSync(path.join(__dirname, '..', 'tray', 'ImtTray.cs'), 'utf8');
  assert.match(cs, /public const string Repo = "me7fun\/BrowserTranslate";/, '兩邊同一個儲存庫');
  for (const h of U.ASSET_HOSTS) assert.ok(cs.includes(`"${h}"`), `系統匣也認 ${h}`);
  assert.equal(U.urlAllowed('https://api.github.com/x', 'api'), true);
  assert.equal(U.urlAllowed('https://github.com/x', 'api'), false);
  assert.equal(U.urlAllowed('http://api.github.com/x', 'api'), false);
  assert.equal(U.urlAllowed('https://api.github.com:444/x', 'api'), false);
  assert.equal(U.urlAllowed('https://u:p@api.github.com/x', 'api'), false);
  assert.equal(U.urlAllowed('https://objects.githubusercontent.com/x', 'download'), true);
  assert.equal(U.urlAllowed('https://github.com.evil.example/x', 'download'), false);
});

test('parseLatest：只讀版本號與兩個附件的網址；主機不對或不是這個專案的發佈檔 → UPDATE_UNEXPECTED_HOST；少了附件、版本號看不懂 → UPDATE_BAD_RESPONSE', () => {
  assert.deepEqual(U.parseLatest(latest('1.2.3').toString()), {
    version: '1.2.3',
    zipUrl: 'https://github.com/me7fun/BrowserTranslate/releases/download/v1.2.3/imt-lite-1.2.3.zip',
    sumsUrl: 'https://github.com/me7fun/BrowserTranslate/releases/download/v1.2.3/SHA256SUMS.txt',
  });
  const code = (fn) => { try { fn(); return 'ok'; } catch (e) { return e.code; } };
  assert.equal(code(() => U.parseLatest(latest('1.2.3', { zipUrl: 'https://evil.example/imt-lite-1.2.3.zip' }).toString())), 'UPDATE_UNEXPECTED_HOST');
  assert.equal(code(() => U.parseLatest(latest('1.2.3', { sumsUrl: 'https://github.com/other/repo/releases/download/v1/SHA256SUMS.txt' }).toString())), 'UPDATE_UNEXPECTED_HOST');
  assert.equal(code(() => U.parseLatest(latest('1.2.3', { omit: 'SHA256SUMS.txt' }).toString())), 'UPDATE_BAD_RESPONSE');
  assert.equal(code(() => U.parseLatest(latest('1.2.3', { tag: 'nightly' }).toString())), 'UPDATE_BAD_RESPONSE');
  assert.equal(code(() => U.parseLatest('<html>')), 'UPDATE_BAD_RESPONSE');
});

// ---------------------------------------------------------------------------
// POST /api/update/check（假的上游）
// ---------------------------------------------------------------------------

test('有新版：回 { current, latest, hasUpdate: true, isRelease: true }；查的是寫死的網址；回應不含通行碼', async (t) => {
  fake.routes.set(API_KEY, { body: latest('1.2.0') });
  const s = await startServer(t, { release: '1.0.0', script: '1.0.0' });
  fake.hits.length = 0;
  const r = await s.check();
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json, { current: '1.0.0', latest: '1.2.0', hasUpdate: true, isRelease: true });
  assert.deepEqual(fake.hits, [API_KEY]);
  assert.ok(!r.text.includes(s.token));
});

test('沒有新版（一樣或更舊）：hasUpdate false；版本用數字比（1.10.0 不會被 1.9.0 蓋過）', async (t) => {
  fake.routes.set(API_KEY, { body: latest('1.9.0') });
  const s = await startServer(t, { release: '1.10.0' });
  const r = await s.check();
  assert.deepEqual(r.json, { current: '1.10.0', latest: '1.9.0', hasUpdate: false, isRelease: true });
  fake.routes.set(API_KEY, { body: latest('1.10.0') });
  assert.equal((await s.check()).json.hasUpdate, false);
});

test('git clone 的環境（沒有 release.json）：current＝腳本版本、isRelease false（設定頁顯示 git pull 的說明）', async (t) => {
  fake.routes.set(API_KEY, { body: latest('1.2.0') });
  const s = await startServer(t, { release: null, script: '1.1.0' });
  const r = await s.check();
  assert.deepEqual(r.json, { current: '1.1.0', latest: '1.2.0', hasUpdate: true, isRelease: false });
});

test('GitHub 回錯：404（還沒有發佈任何版本）→ UPDATE_NO_RELEASE；500 → UPDATE_CHECK_FAILED；看不懂 → UPDATE_BAD_RESPONSE（都是 502、明確的錯誤碼）', async (t) => {
  const s = await startServer(t);
  fake.routes.set(API_KEY, { status: 404 });
  let r = await s.check();
  assert.equal(r.status, 502);
  assert.equal(r.json.error.code, 'UPDATE_NO_RELEASE');
  fake.routes.set(API_KEY, { status: 500 });
  r = await s.check();
  assert.equal(r.status, 502);
  assert.equal(r.json.error.code, 'UPDATE_CHECK_FAILED');
  fake.routes.set(API_KEY, { body: Buffer.from('<html>rate limited</html>') });
  r = await s.check();
  assert.equal(r.status, 502);
  assert.equal(r.json.error.code, 'UPDATE_BAD_RESPONSE');
});

test('逾時：504 UPDATE_CHECK_TIMEOUT（上游送一半就停）', async (t) => {
  fake.routes.set(API_KEY, { hang: true, body: latest('1.2.0') });
  const s = await startServer(t, { timeoutMs: 300 });
  const t0 = Date.now();
  const r = await s.check();
  assert.equal(r.status, 504, r.text);
  assert.equal(r.json.error.code, 'UPDATE_CHECK_TIMEOUT');
  assert.ok(Date.now() - t0 < 5000);
});

test('非預期的網址主機：轉址到別的主機 → UPDATE_UNEXPECTED_HOST、不連那個主機；附件網址的主機不對 → UPDATE_UNEXPECTED_HOST', async (t) => {
  const s = await startServer(t);
  fake.routes.set(API_KEY, { redirect: 'https://evil.example/releases/latest' });
  fake.hits.length = 0;
  let r = await s.check();
  assert.equal(r.status, 502);
  assert.equal(r.json.error.code, 'UPDATE_UNEXPECTED_HOST');
  assert.ok(!fake.hits.some((h) => h.startsWith('evil.example')), fake.hits.join(','));
  fake.routes.set(API_KEY, { body: latest('1.2.0', { zipUrl: 'https://evil.example/imt-lite-1.2.0.zip' }) });
  r = await s.check();
  assert.equal(r.json.error.code, 'UPDATE_UNEXPECTED_HOST');
  // 同一個主機裡的轉址（儲存庫改名時 GitHub 會這樣回）照樣跟
  fake.routes.set(API_KEY, { redirect: 'https://api.github.com/repositories/1/releases/latest' });
  fake.routes.set('api.github.com/repositories/1/releases/latest', { body: latest('1.3.0') });
  r = await s.check();
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.latest, '1.3.0');
});

test('授權：沿用 /api/* 的規則（沒通行碼 401、跨站 403、設定頁同源可以）；不受腳本相容下限限制（下限調高、沒帶腳本版本也照常）', async (t) => {
  fake.routes.set(API_KEY, { body: latest('1.2.0') });
  const s = await startServer(t, { minScriptVersion: '9.9.9' });
  assert.equal((await s.check({})).status, 401);
  assert.equal((await s.check({ 'Sec-Fetch-Site': 'cross-site', Origin: 'https://evil.example' })).status, 403);
  assert.equal((await s.check({ 'X-Token': 'wrong' })).status, 401);
  assert.equal((await s.check(s.sameOrigin())).status, 200);
  assert.equal((await s.check(s.auth({ 'X-Imt-Script': '0.0.1' }))).status, 200);
  assert.equal((await rawRequest(s.port, { method: 'GET', path: '/api/update/check', headers: s.auth() })).status, 405);
});

test('伺服器啟動時不會自己去查（只有使用者按「檢查更新」才連）', async (t) => {
  fake.hits.length = 0;
  const s = await startServer(t);
  await new Promise((r) => setTimeout(r, 300));
  assert.deepEqual(fake.hits.filter((h) => h.startsWith('api.github.com')), []);
  void s;
});

test('伺服器不碰自己的檔：update-check.js 不載入 fs 與 child_process（只查版本、不下載、不換檔）', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'update-check.js'), 'utf8');
  const reqs = [...src.matchAll(/require\(\s*'([^']+)'\s*\)/g)].map((m) => m[1]);
  assert.deepEqual(reqs, ['node:https']);
});
