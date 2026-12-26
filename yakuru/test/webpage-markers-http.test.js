'use strict';
// 帶行內標記（marks）的網頁段落經 HTTP 端點（plans/imt-lite-web-redesign.md 修訂 2；腳本先試交件、404 才走同步）。claude 指向假替身（test-fixtures/fake-claude.js）。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

const { createServer } = require('../server');
const { defaultConfig, deepMerge } = require('../config');
const { fastKill } = require('../test-fixtures/process-check');

const FAKE = path.join(__dirname, '..', 'test-fixtures', 'fake-claude.js');
const M = (n, s) => `⟦${n}⟧${s}⟦/${n}⟧`;

let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-markers-http-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });

function request(port, token, p, body) {
  return new Promise((resolve, reject) => {
    const payload = Buffer.from(JSON.stringify(body));
    const req = http.request({
      host: '127.0.0.1', port, method: 'POST', path: p, agent: false,
      headers: { Host: `127.0.0.1:${port}`, 'X-Token': token, 'Content-Type': 'application/json', 'Content-Length': payload.length },
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(Buffer.concat(chunks).toString('utf8')) }));
    });
    req.on('error', reject);
    req.end(payload);
  });
}

async function startServer(t, ticketMode) {
  const dir = fs.mkdtempSync(path.join(root, 'srv-'));
  const configPath = path.join(dir, 'config.json');
  const token = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(configPath, JSON.stringify(deepMerge(defaultConfig(), { token, ticketMode, claude: { command: process.execPath, argsPrefix: [FAKE] } }), null, 2));
  const scriptPath = path.join(dir, 'translate.user.js');
  fs.writeFileSync(scriptPath, '// ==UserScript==\n// @version 1.0.0\n// ==/UserScript==\n');
  const logFile = path.join(dir, 'fake.log');
  const srv = await createServer({
    configPath, cacheDir: path.join(dir, 'cache'), settingsHtmlPath: path.join(dir, 'settings.html'), userscriptPath: scriptPath,
    port: 0, log: { info: () => {}, warn: () => {} }, claudeCwd: path.join(dir, 'cwd'), killTree: fastKill,
    childEnv: { FAKE_CLAUDE_LOG: logFile, FAKE_CLAUDE_VERSION: 'fake-1.0.0' },
  });
  t.after(() => srv.close());
  await srv.isolationReady;
  const launches = () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
    .filter((r) => r.kind === 'json' && r.task === 'webpage');
  return { port: srv.port, token, launches };
}

const marked = (n) => ({ id: `m${n}`, text: `${M(1, `Click number ${n}`)} ${M(2, 'this link')} ${M(3, 'to continue.')}`, marks: 3 });

test('交件／取件：帶 marks 的段落原樣送到翻譯流程（系統提示接上標記規則）、結果帶著標記回來', async (t) => {
  const s = await startServer(t, true);
  const sub = await request(s.port, s.token, '/translate/webpage/submit', { items: [marked(1), { id: 'p', text: 'Plain paragraph text' }], targetLang: 'zh-TW' });
  let items = sub.json.items;
  if (sub.status === 202) {
    for (let i = 0; i < 50 && !items; i++) {
      const r = await request(s.port, s.token, '/translate/webpage/poll', { tickets: [sub.json.ticket], waitMs: 1000 });
      const res = r.json.results[0];
      if (res.status === 'done') items = res.items;
    }
  } else assert.equal(sub.status, 200, JSON.stringify(sub.json));
  assert.ok(Array.isArray(items), '拿到結果');
  assert.match(items[0].text, /⟦1⟧[\s\S]*⟦\/3⟧/, '帶標記的譯文回來');
  assert.equal(items[0].fallback, undefined, '標記合格：沒有 fallback');
  const argv = JSON.stringify(s.launches().map((l) => l.argv));
  assert.ok(argv.includes('行內標記'), '系統提示接上了標記規則（marks 沒被路由丟掉）');
});

test('同步端點：帶 marks 的段落照收；marks 不合格 → 400', async (t) => {
  const s = await startServer(t, false);
  const ok = await request(s.port, s.token, '/translate/webpage', { items: [marked(2)], targetLang: 'zh-TW' });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  assert.match(ok.json.items[0].text, /⟦1⟧/);
  const bad = await request(s.port, s.token, '/translate/webpage', { items: [{ id: 'x', text: M(1, 'only one pair'), marks: 2 }], targetLang: 'zh-TW' });
  assert.equal(bad.status, 400);
  const badSub = await request(s.port, s.token, '/translate/webpage/submit', { items: [{ id: 'x', text: M(1, 'only one pair'), marks: 2 }], targetLang: 'zh-TW' });
  assert.ok([400, 404].includes(badSub.status), `交件端點也驗（ticketMode 關時 404）：${badSub.status}`);
});

test('同步端點：帶 kind（位置類別）的段落照收、kind 送進模型的輸入、回應的 items 只有 id／text；kind 不合格 → 400 且訊息不帶送來的值與原文', async (t) => {
  const s = await startServer(t, false);
  const ok = await request(s.port, s.token, '/translate/webpage', { items: [{ id: 'crumb', text: 'ホーム', kind: 'nav' }, { id: 'body', text: 'ホーム' }], targetLang: 'zh-TW' });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  assert.deepEqual(ok.json.items.map((it) => Object.keys(it).sort()), [['id', 'text'], ['id', 'text']]);
  assert.deepEqual(ok.json.items.map((it) => it.id), ['crumb', 'body']);
  const prompts = s.launches().map((l) => l.prompt).join('\n');
  assert.ok(prompts.includes('"kind":"nav"'), 'kind 沒被路由丟掉、進了模型的輸入');
  assert.equal(prompts.split('"kind"').length - 1, 1, '不帶 kind 的段落沒有這個鍵（同原文各算一段）');
  const bad = await request(s.port, s.token, '/translate/webpage', { items: [{ id: 'x', text: 'SECRET-TEXT', kind: 'SECRET-KIND' }], targetLang: 'zh-TW' });
  assert.equal(bad.status, 400);
  assert.equal(bad.json.error.code, 'INVALID_REQUEST');
  assert.match(bad.json.error.message, /items\[0\]\.kind/);
  assert.ok(!JSON.stringify(bad.json).includes('SECRET'), JSON.stringify(bad.json));
});
