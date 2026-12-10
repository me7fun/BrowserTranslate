'use strict';
// 行內重排（units）經 HTTP 端點（plans/imt-lite-web-inline-reorder.md 階段 1）：同步端點與交件／取件都原樣收下 units、
// 系統提示用 inline 那一份、合格的結果帶 inline:true；設定 webpage.inlineReorder 關著時回 fallback＋最上層 noInline:true；
// 設定經 /api/settings 讀得到、改得了。claude 指向假替身（test-fixtures/fake-claude.js：每段回「譯:原文」，標記原樣留著）。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

const { createServer } = require('../server');
const { defaultConfig, deepMerge } = require('../config');

const FAKE = path.join(__dirname, '..', 'test-fixtures', 'fake-claude.js');
const M = (n, s) => `⟦${n}⟧${s}⟦/${n}⟧`;
const SRC = `${M(1, 'Marie Curie')} received the ${M(2, 'Nobel Prize')} in 1903.`;
const unit = (id) => ({ id, text: SRC, units: 2 });

let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'imt-lite-inline-http-')); });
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

async function startServer(t, { ticketMode = false, settings = {}, submitGraceMs } = {}) {
  const dir = fs.mkdtempSync(path.join(root, 'srv-'));
  const configPath = path.join(dir, 'config.json');
  const token = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(configPath, JSON.stringify(deepMerge(defaultConfig(), { token, ticketMode, claude: { command: process.execPath, argsPrefix: [FAKE] }, ...settings }), null, 2));
  const scriptPath = path.join(dir, 'translate.user.js');
  fs.writeFileSync(scriptPath, '// ==UserScript==\n// @version 1.0.0\n// ==/UserScript==\n');
  const logFile = path.join(dir, 'fake.log');
  const srv = await createServer({
    configPath, cacheDir: path.join(dir, 'cache'), settingsHtmlPath: path.join(dir, 'settings.html'), userscriptPath: scriptPath,
    port: 0, log: { info: () => {}, warn: () => {} }, claudeCwd: path.join(dir, 'cwd'), submitGraceMs,
    childEnv: { FAKE_CLAUDE_LOG: logFile, FAKE_CLAUDE_VERSION: 'fake-1.0.0' },
  });
  t.after(() => srv.close());
  await srv.isolationReady;
  const launches = () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
    .filter((r) => r.kind === 'json' && r.task === 'webpage');
  const post = (p, body) => request(srv.port, token, 'POST', p, body);
  return { port: srv.port, token, launches, post, configPath };
}

test('同步端點：帶 units 的段落照收——模型的輸入帶 "inline":true、系統提示是 inline 那一份、結果帶 inline:true；第二次命中快取仍帶；不合格的 units、和 marks 混批 → 400', async (t) => {
  const s = await startServer(t);
  const ok = await s.post('/translate/webpage', { items: [unit('u'), { id: 'p', text: 'Plain paragraph text' }], targetLang: 'zh-TW' });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  assert.deepEqual(ok.json.items, [{ id: 'u', text: `譯:${SRC}`, inline: true }, { id: 'p', text: '譯:Plain paragraph text' }]);
  assert.ok(!('noInline' in ok.json));
  const ls = s.launches();
  assert.equal(ls.length, 1);
  assert.ok(ls[0].prompt.includes('"inline":true'), 'units 沒被路由丟掉、進了模型的輸入');
  assert.ok(!ls[0].prompt.includes('"units"'));
  const argv = JSON.stringify(ls[0].argv);
  assert.ok(argv.includes('行內元素（只適用於帶'), '系統提示接上了 inline 規則');
  assert.ok(!argv.includes('行內標記（只適用於帶'), '不含現行標記規則');
  const again = await s.post('/translate/webpage', { items: [unit('u2')], targetLang: 'zh-TW' });
  assert.deepEqual(again.json.items, [{ id: 'u2', text: `譯:${SRC}`, inline: true }]);
  assert.equal(s.launches().length, 1, '命中快取：沒有再呼叫模型');

  const bad = await s.post('/translate/webpage', { items: [{ id: 'x', text: 'SECRET-TEXT no marks', units: 2 }], targetLang: 'zh-TW' });
  assert.equal(bad.status, 400);
  assert.equal(bad.json.error.code, 'INVALID_REQUEST');
  assert.ok(!JSON.stringify(bad.json).includes('SECRET'), JSON.stringify(bad.json));
  const mixed = await s.post('/translate/webpage', { items: [unit('u'), { id: 'm', text: `${M(1, 'Read')} ${M(2, 'more')}`, marks: 2 }], targetLang: 'zh-TW' });
  assert.equal(mixed.status, 400);
  assert.equal(s.launches().length, 1);
});

test('交件／取件：帶 units 的段落原樣送到翻譯流程，取件的結果帶 inline:true', async (t) => {
  const s = await startServer(t, { ticketMode: true });
  const sub = await s.post('/translate/webpage/submit', { items: [unit('u'), { id: 'p', text: 'Plain paragraph text' }], targetLang: 'zh-TW' });
  let res = sub.json;
  if (sub.status === 202) {
    res = null;
    for (let i = 0; i < 50 && !res; i++) {
      const r = await s.post('/translate/webpage/poll', { tickets: [sub.json.ticket], waitMs: 1000 });
      if (r.json.results[0].status === 'done') res = r.json.results[0];
    }
  } else assert.equal(sub.status, 200, JSON.stringify(sub.json));
  assert.ok(res && Array.isArray(res.items), '拿到結果');
  assert.deepEqual(res.items[0], { id: 'u', text: `譯:${SRC}`, inline: true });
  assert.ok(!('noInline' in res));
  assert.ok(JSON.stringify(s.launches().map((l) => l.argv)).includes('行內元素（只適用於帶'));
});

test('設定 webpage.inlineReorder 關著：同步端點與交件（當場結束）都回 fallback＋最上層 noInline:true，帶 units 的段落沒有送模型', async (t) => {
  const s = await startServer(t, { ticketMode: true, settings: { webpage: { inlineReorder: false } } });
  const sync = await s.post('/translate/webpage', { items: [unit('u'), { id: 'p', text: 'Plain paragraph text' }], targetLang: 'zh-TW' });
  assert.equal(sync.status, 200, JSON.stringify(sync.json));
  assert.deepEqual(sync.json, { items: [{ id: 'u', text: SRC, fallback: true }, { id: 'p', text: '譯:Plain paragraph text' }], noInline: true });
  const sub = await s.post('/translate/webpage/submit', { items: [unit('u')], targetLang: 'zh-TW' });
  assert.equal(sub.status, 200, JSON.stringify(sub.json));
  assert.deepEqual(sub.json, { status: 'done', items: [{ id: 'u', text: SRC, fallback: true }], noInline: true });
  assert.ok(!s.launches().some((l) => l.prompt.includes('"inline"')), '帶 units 的段落沒有送模型');
  // 沒有 units 的請求：回應和以前一樣，沒有 noInline
  const plain = await s.post('/translate/webpage', { items: [{ id: 'p', text: 'Plain paragraph text' }], targetLang: 'zh-TW' });
  assert.deepEqual(plain.json, { items: [{ id: 'p', text: '譯:Plain paragraph text' }] });
});

test('設定 webpage.inlineReorder 關著：發了號碼牌之後，取件的那一筆結果也帶 noInline:true', async (t) => {
  // submitGraceMs 0：交件一律先發號碼牌（不等翻譯），結果走取件
  const s = await startServer(t, { ticketMode: true, submitGraceMs: 0, settings: { webpage: { inlineReorder: false } } });
  const sub = await s.post('/translate/webpage/submit', { items: [unit('u'), { id: 'p', text: 'Another plain paragraph' }], targetLang: 'zh-TW' });
  assert.equal(sub.status, 202, JSON.stringify(sub.json));
  let res = null;
  {
    for (let i = 0; i < 50 && !res; i++) {
      const r = await s.post('/translate/webpage/poll', { tickets: [sub.json.ticket], waitMs: 1000 });
      if (r.json.results[0].status === 'done') res = r.json.results[0];
    }
  }
  assert.ok(res, `拿到結果（交件 ${sub.status}）`);
  assert.equal(res.noInline, true);
  assert.deepEqual(res.items, [{ id: 'u', text: SRC, fallback: true }, { id: 'p', text: '譯:Another plain paragraph' }]);
});

test('/api/settings：讀得到 webpage.inlineReorder（預設 true）；PUT 改成 false 後帶 units 的請求改回 fallback＋noInline；不是布林 → 400', async (t) => {
  const s = await startServer(t);
  const get = await request(s.port, s.token, 'GET', '/api/settings');
  assert.equal(get.status, 200);
  assert.equal(get.json.settings.webpage.inlineReorder, true);
  const before = await s.post('/translate/webpage', { items: [unit('u')], targetLang: 'zh-TW' });
  assert.equal(before.json.items[0].inline, true);

  const bad = await request(s.port, s.token, 'PUT', '/api/settings', { webpage: { inlineReorder: 'no' } });
  assert.equal(bad.status, 400);
  assert.deepEqual(bad.json.error.details.map((d) => d.path), ['webpage.inlineReorder']);

  const put = await request(s.port, s.token, 'PUT', '/api/settings', { webpage: { inlineReorder: false } });
  assert.equal(put.status, 200, JSON.stringify(put.json));
  assert.equal(put.json.settings.webpage.inlineReorder, false);
  assert.equal(JSON.parse(fs.readFileSync(s.configPath, 'utf8')).webpage.inlineReorder, false, '寫進 config.json');
  const after = await s.post('/translate/webpage', { items: [unit('u')], targetLang: 'zh-TW' });
  assert.deepEqual(after.json, { items: [{ id: 'u', text: SRC, fallback: true }], noInline: true }, '關掉後即使快取裡有也不給新格式');
});

test('原樣單位 asIs（plans/imt-lite-web-inline-keep.md）：同步端點與交件都收 units＋asIs（Claude 路徑收下不用：模型的輸入不帶 asIs）；不合格的 asIs、沒有 units 卻帶 asIs → 400、訊息不帶原文', async (t) => {
  const s = await startServer(t, { ticketMode: true });
  const withAsIs = (id) => ({ id, text: SRC, units: 2, asIs: [2] });
  const ok = await s.post('/translate/webpage', { items: [withAsIs('u')], targetLang: 'zh-TW' });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  assert.deepEqual(ok.json.items, [{ id: 'u', text: `譯:${SRC}`, inline: true }]);
  assert.ok(!s.launches()[0].prompt.includes('asIs'), 'asIs 不進模型的輸入');
  const sub = await s.post('/translate/webpage/submit', { items: [{ id: 'v', text: `${SRC} Again.`, units: 2, asIs: [1, 2] }], targetLang: 'zh-TW' });
  let res = sub.json;
  if (sub.status === 202) {
    res = null;
    for (let i = 0; i < 50 && !res; i++) {
      const r = await s.post('/translate/webpage/poll', { tickets: [sub.json.ticket], waitMs: 1000 });
      if (r.json.results[0].status === 'done') res = r.json.results[0];
    }
  } else assert.equal(sub.status, 200, JSON.stringify(sub.json));
  assert.deepEqual(res.items, [{ id: 'v', text: `譯:${SRC} Again.`, inline: true }]);
  for (const [p, item] of [
    ['/translate/webpage', { id: 'x', text: `SECRET-TEXT ${SRC}`, units: 2, asIs: [3] }],
    ['/translate/webpage', { id: 'x', text: `SECRET-TEXT ${SRC}`, units: 2, asIs: [2, 1] }],
    ['/translate/webpage', { id: 'x', text: 'SECRET-TEXT plain', asIs: [1] }],
    ['/translate/webpage/submit', { id: 'x', text: `SECRET-TEXT ${SRC}`, units: 2, asIs: 'all' }],
  ]) {
    const bad = await s.post(p, { items: [item], targetLang: 'zh-TW' });
    assert.equal(bad.status, 400, `${p} ${JSON.stringify(item.asIs)}`);
    assert.equal(bad.json.error.code, 'INVALID_REQUEST');
    assert.match(bad.json.error.message, /asIs/);
    assert.ok(!JSON.stringify(bad.json).includes('SECRET'), JSON.stringify(bad.json));
  }
});
