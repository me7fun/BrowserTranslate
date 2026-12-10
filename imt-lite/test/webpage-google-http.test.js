'use strict';
// 網頁翻譯走 Google 經 HTTP 端點（plans/imt-lite-google-pa.md）：伺服器的 googleFetch 掛鉤換成替身（不連網），
// 主端點失敗 → 同一塊退回免費端點；摘要行最後面記 ep=／epFallback=；紀錄裡沒有金鑰。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

const { createServer } = require('../server');
const { defaultConfig, deepMerge } = require('../config');
const { PA_ENDPOINT, PA_API_KEY, ENDPOINT } = require('../google-translate');

const FAKE = path.join(__dirname, '..', 'test-fixtures', 'fake-claude.js');

let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'imt-lite-google-http-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });

function request(port, token, method, p, body) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const headers = { Host: `127.0.0.1:${port}`, 'X-Token': token };
    if (payload) { headers['Content-Type'] = 'application/json'; headers['Content-Length'] = payload.length; }
    const req = http.request({ host: '127.0.0.1', port, method, path: p, agent: false, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(Buffer.concat(chunks).toString('utf8')) }));
    });
    req.on('error', reject);
    req.end(payload || undefined);
  });
}

async function startServer(t, googleFetch) {
  const dir = fs.mkdtempSync(path.join(root, 'srv-'));
  const configPath = path.join(dir, 'config.json');
  const token = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(configPath, JSON.stringify(deepMerge(defaultConfig(), { token, models: { webpage: 'google' }, claude: { command: process.execPath, argsPrefix: [FAKE] } }), null, 2));
  const scriptPath = path.join(dir, 'translate.user.js');
  fs.writeFileSync(scriptPath, '// ==UserScript==\n// @version 1.0.0\n// ==/UserScript==\n');
  const logs = [];
  const srv = await createServer({
    configPath, cacheDir: path.join(dir, 'cache'), settingsHtmlPath: path.join(dir, 'settings.html'), userscriptPath: scriptPath,
    port: 0, log: { info: (m) => logs.push(String(m)), warn: (m) => logs.push(String(m)) }, claudeCwd: path.join(dir, 'cwd'),
    childEnv: { FAKE_CLAUDE_LOG: path.join(dir, 'fake.log'), FAKE_CLAUDE_VERSION: 'fake-1.0.0' },
    googleFetch,
  });
  t.after(() => srv.close());
  await srv.isolationReady;
  return { logs, post: (p, body) => request(srv.port, token, 'POST', p, body) };
}

const resp = (status, body) => ({ status, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });

test('HTTP：主端點回 500 → 同一塊退回免費端點、頁面照樣翻得出來；摘要行最後面 ep=pa+free epFallback=1；單次 500 不進冷卻、連續兩筆 500 才進冷卻，下一筆 ep=free；紀錄沒有金鑰', async (t) => {
  const calls = [];
  const googleFetch = async (url, init) => {
    calls.push({ url, init });
    if (url === PA_ENDPOINT) return resp(500, 'oops');
    const qs = new URLSearchParams(init.body).getAll('q');
    return resp(200, qs.map((q) => [`免:${q}`, 'en']));
  };
  const s = await startServer(t, googleFetch);
  const r = await s.post('/translate/webpage', { items: [{ id: 'a', text: 'Hello & bye' }], targetLang: 'zh-TW' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(r.json.items, [{ id: 'a', text: '免:Hello & bye' }], 'html 送出、回來解碼');
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, PA_ENDPOINT);
  assert.ok(calls[0].init.headers['x-goog-api-key'] === PA_API_KEY);
  assert.ok(calls[1].url.startsWith(ENDPOINT) && calls[1].url.endsWith('&format=html'));
  const summary = () => s.logs.filter((l) => /網頁翻譯 task=webpage model=google/.test(l)).at(-1) || '';
  assert.match(summary(), / misses=1 .*result=ok cached=false ep=pa\+free epFallback=1$/);
  assert.ok(!s.logs.some((l) => /主端點進冷卻/.test(l)), '單次 500 不進冷卻');
  assert.ok(s.logs.some((l) => /endpoint=pa .*status=500 .*next=free/.test(l)));

  // 第二筆：照樣先試主端點、又 500 → 退回，連續第二次才進冷卻
  const r2 = await s.post('/translate/webpage', { items: [{ id: 'b', text: 'Another one' }], targetLang: 'zh-TW' });
  assert.equal(r2.status, 200);
  assert.equal(calls.length, 4);
  assert.equal(calls[2].url, PA_ENDPOINT, '沒進冷卻：照樣先試主端點');
  assert.match(summary(), / cached=false ep=pa\+free epFallback=1$/);
  assert.equal(s.logs.filter((l) => /主端點進冷卻/.test(l)).length, 1);

  const r3 = await s.post('/translate/webpage', { items: [{ id: 'c', text: 'Third one' }], targetLang: 'zh-TW' });
  assert.equal(r3.status, 200);
  assert.equal(calls.length, 5, '冷卻中不試主端點');
  assert.match(summary(), / cached=false ep=free$/);
  assert.ok(!s.logs.join('\n').includes(PA_API_KEY), '紀錄沒有金鑰');
});
