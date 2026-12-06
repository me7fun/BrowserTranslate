'use strict';
// 腳本下載路由 GET /userscript/translate.user.js：臨時伺服器（隨機 port、假 claude、臨時設定檔），測完關閉。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

const { createServer } = require('../server');
const { defaultConfig, deepMerge } = require('../config');

const FAKE = path.join(__dirname, 'fixtures', 'fake-claude.js');
const SCRIPT = path.join(__dirname, '..', 'userscript', 'translate.user.js');
const ROUTE = '/userscript/translate.user.js';

let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'imt-lite-userscript-route-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });

async function startServer(t, { userscriptPath } = {}) {
  const dir = fs.mkdtempSync(path.join(root, 'srv-'));
  const configPath = path.join(dir, 'config.json');
  const token = crypto.randomBytes(32).toString('hex');
  const cfg = deepMerge(defaultConfig(), { token, claude: { command: process.execPath, argsPrefix: [FAKE] } });
  fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2));
  const htmlPath = path.join(dir, 'settings.html');
  fs.writeFileSync(htmlPath, '<!doctype html><title>t</title>');
  const log = { info: () => {}, warn: () => {} };
  const opts = {
    configPath, cacheDir: path.join(dir, 'cache'), settingsHtmlPath: htmlPath, port: 0, log,
    claudeCwd: path.join(dir, 'cwd'),
    childEnv: { FAKE_CLAUDE_LOG: path.join(dir, 'fake.log'), FAKE_CLAUDE_VERSION: 'fake-9.9.9' },
  };
  if (userscriptPath !== undefined) opts.userscriptPath = userscriptPath;
  const srv = await createServer(opts);
  t.after(() => srv.close());
  await srv.isolationReady;
  return { srv, port: srv.port, token, dir };
}

function request(port, { method = 'GET', path: p = '/', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1', port, method, path: p, headers: { Host: `127.0.0.1:${port}`, ...headers }, agent: false,
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        const text = buf.toString('utf8');
        let json;
        try { json = JSON.parse(text); } catch { json = undefined; }
        resolve({ status: res.statusCode, headers: res.headers, buf, text, json });
      });
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end();
  });
}

test('腳本下載路由：標頭、不需通行碼、port 替換、Host、404、授權未變', async (t) => {
  const s = await startServer(t);

  await t.test('不帶通行碼可取得；內容型別與三個標頭；Content-Length 正確', async () => {
    const r = await request(s.port, { path: ROUTE });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.headers['content-type'], 'text/javascript; charset=utf-8');
    assert.equal(r.headers['cache-control'], 'no-store');
    assert.equal(r.headers['x-content-type-options'], 'nosniff');
    assert.equal(Number(r.headers['content-length']), r.buf.length);
    assert.equal(r.headers['access-control-allow-origin'], undefined);
    assert.ok(r.text.includes('// ==UserScript=='));
  });

  await t.test('@downloadURL／@updateURL 的 port 換成實際監聽的 port，其餘內容原樣', async () => {
    const r = await request(s.port, { path: ROUTE });
    const lines = r.text.split(/\r?\n/);
    const dl = lines.filter((l) => /^\/\/\s*@downloadURL\s/.test(l));
    const up = lines.filter((l) => /^\/\/\s*@updateURL\s/.test(l));
    assert.equal(dl.length, 1);
    assert.equal(up.length, 1);
    assert.ok(dl[0].endsWith(`http://127.0.0.1:${s.port}${ROUTE}`), dl[0]);
    assert.ok(up[0].endsWith(`http://127.0.0.1:${s.port}${ROUTE}`), up[0]);
    // 除了這兩行，其餘與磁碟上的檔案逐行相同（例如選單的預設位址不被替換）
    const disk = fs.readFileSync(SCRIPT, 'utf8').split(/\r?\n/);
    assert.equal(lines.length, disk.length);
    const diff = lines.map((l, i) => (l === disk[i] ? null : i)).filter((i) => i !== null);
    if (s.port !== 8787) assert.equal(diff.length, 2);
    for (const i of diff) assert.match(disk[i], /^\/\/\s*@(downloadURL|updateURL)\s/);
  });

  await t.test('Host 不對 → 403', async () => {
    for (const host of [`evil.com:${s.port}`, `localhost:${s.port}`, '127.0.0.1:1']) {
      const r = await request(s.port, { path: ROUTE, headers: { Host: host } });
      assert.equal(r.status, 403, host);
      assert.equal(r.json.error.code, 'FORBIDDEN');
      assert.ok(!r.text.includes('==UserScript=='));
    }
  });

  await t.test('固定路徑：其他路徑 404、非 GET 405', async () => {
    for (const p of ['/userscript/', '/userscript/config.json', '/userscript/../config.json', '/userscript/translate.user.js/x', '/userscript/%2e%2e/config.json']) {
      const r = await request(s.port, { path: p });
      assert.equal(r.status, 404, p);
      assert.equal(r.json.error.code, 'NOT_FOUND');
    }
    const post = await request(s.port, { method: 'POST', path: ROUTE });
    assert.equal(post.status, 405);
    assert.equal(post.headers.allow, 'GET');
  });

  await t.test('沒有新增會交出通行碼的東西：腳本回應不含通行碼', async () => {
    const r = await request(s.port, { path: ROUTE, headers: { 'Sec-Fetch-Site': 'same-origin' } });
    assert.equal(r.status, 200);
    assert.ok(!r.text.includes(s.token));
  });

  await t.test('授權未變：/api/settings 不帶通行碼且非同源仍被拒；/health 仍要通行碼', async () => {
    const cross = await request(s.port, { path: '/api/settings', headers: { 'Sec-Fetch-Site': 'cross-site', Origin: 'https://www.primevideo.com' } });
    assert.equal(cross.status, 403);
    assert.equal(cross.json.error.code, 'FORBIDDEN');
    const none = await request(s.port, { path: '/api/settings' });
    assert.equal(none.status, 401);
    const health = await request(s.port, { path: '/health' });
    assert.equal(health.status, 401);
    const ok = await request(s.port, { path: '/api/settings', headers: { 'X-Token': s.token } });
    assert.equal(ok.status, 200);
  });
});

test('腳本檔不存在 → 404（JSON 錯誤格式）', async (t) => {
  const s = await startServer(t, { userscriptPath: path.join(root, 'no-such-dir', 'translate.user.js') });
  const r = await request(s.port, { path: ROUTE });
  assert.equal(r.status, 404);
  assert.match(r.headers['content-type'], /^application\/json/);
  assert.equal(r.json.error.code, 'USERSCRIPT_MISSING');
  assert.equal(typeof r.json.error.message, 'string');
});

test('每次請求從磁碟讀：改檔不用重啟；port 只換兩個標頭行', async (t) => {
  const file = path.join(root, 'custom.user.js');
  fs.writeFileSync(file, [
    '// ==UserScript==',
    '// @downloadURL  http://127.0.0.1:8787/userscript/translate.user.js',
    '// @updateURL    http://127.0.0.1:8787/userscript/translate.user.js',
    '// ==/UserScript==',
    "const fallback = 'http://127.0.0.1:8787/settings';",
    '',
  ].join('\n'));
  const s = await startServer(t, { userscriptPath: file });
  const a = await request(s.port, { path: ROUTE });
  assert.equal(a.status, 200);
  assert.ok(a.text.includes(`// @downloadURL  http://127.0.0.1:${s.port}/userscript/translate.user.js`));
  assert.ok(a.text.includes(`// @updateURL    http://127.0.0.1:${s.port}/userscript/translate.user.js`));
  assert.ok(a.text.includes("const fallback = 'http://127.0.0.1:8787/settings';"));

  fs.appendFileSync(file, '// 第二版\n');
  const b = await request(s.port, { path: ROUTE });
  assert.ok(b.text.includes('// 第二版'));
});
