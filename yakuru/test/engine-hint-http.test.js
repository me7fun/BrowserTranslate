'use strict';
// 字幕開始時提示用哪個引擎（plans/yakuru-engine-hint.md）的伺服器端：
// - 影片字幕（同步、號碼牌交件當場結束、取件 done）的回應對 0.15.63 以後的腳本多 engine（這次實際翻的引擎）；
//   舊腳本（標頭 0.15.62、沒帶標頭）收到的回應逐字不變；號碼牌以「這一個請求」的標頭為準
// - 直播（審查後修訂 H1）：/start 的回應不帶引擎；取件時每一句「真的翻出來」的項目帶 engine（Claude＝翻那一句時真正用的模型，
//   PLaMo＝plamo，Google＝google）；略過、失敗、退回原文的項目不帶；舊腳本的項目鍵集合不變
// - 網頁、反白、輸入框、寫作不因新標頭多出 engine
// Google 用 googleFetch 替身（不連網）；claude 用 test-fixtures/fake-claude.js；Whisper 用 test-fixtures/fake-whisper.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

const { createServer } = require('../server');
const { defaultConfig, deepMerge } = require('../config');
const { PA_ENDPOINT } = require('../google-translate');

const FAKE_CLAUDE = path.join(__dirname, '..', 'test-fixtures', 'fake-claude.js');
const FAKE_WHISPER = path.join(__dirname, '..', 'test-fixtures', 'fake-whisper.js');
const FAKE_LLAMA = path.join(__dirname, '..', 'test-fixtures', 'fake-llama-server.js');
const NEW = { 'X-Imt-Script': '0.15.63' };
const OLD = { 'X-Imt-Script': '0.15.62' };
const NONE = {};

let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-engine-hint-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(cond, label, timeoutMs = 15000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    if (await cond()) return;
    if (Date.now() > end) throw new Error(`等待逾時：${label}`);
    await sleep(20);
  }
}
async function fastKill(child) {
  if (child.exitCode === null && child.signalCode === null) {
    const closed = new Promise((r) => child.once('close', r));
    try { child.kill(); } catch { /* ignore */ }
    await Promise.race([closed, sleep(3000)]);
  }
  return { clean: true };
}
function rawRequest(port, { method = 'GET', path: p = '/', headers = {}, body } = {}) {
  const hdrs = { Host: `127.0.0.1:${port}`, ...headers };
  let payload = null;
  if (body !== undefined) {
    payload = Buffer.from(JSON.stringify(body));
    hdrs['Content-Type'] = 'application/json';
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
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
      res.on('error', reject);
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

// Google 替身：主端點一律 500 → 退回免費端點（回「G:原文」）。g.hold 是 Promise 時等它 resolve 才回（號碼牌測試用）
function fakeGoogle() {
  const g = { calls: 0, hold: null };
  g.fetch = async (url, init) => {
    g.calls += 1;
    if (g.hold) await g.hold;
    if (url === PA_ENDPOINT) return { status: 500, text: async () => 'no' };
    const qs = new URLSearchParams(init.body).getAll('q');
    return { status: 200, text: async () => JSON.stringify(qs.map((q) => [`G:${q}`, 'en'])) };
  };
  return g;
}

async function startServer(t, { settings = {}, env = {}, submitGraceMs } = {}) {
  const dir = fs.mkdtempSync(path.join(root, 'srv-'));
  const configPath = path.join(dir, 'config.json');
  const token = `QZTOKEN${crypto.randomBytes(24).toString('hex')}`;
  fs.writeFileSync(configPath, JSON.stringify(deepMerge(defaultConfig(), {
    token, ticketMode: true, claude: { command: process.execPath, argsPrefix: [FAKE_CLAUDE] }, ...settings,
  }), null, 2));
  const scriptPath = path.join(dir, 'translate.user.js');
  fs.writeFileSync(scriptPath, '// ==UserScript==\n// @version 1.0.0\n// ==/UserScript==\n');
  const logs = [];
  const google = fakeGoogle();
  const srv = await createServer({
    configPath, cacheDir: path.join(dir, 'cache'), settingsHtmlPath: path.join(dir, 'settings.html'), userscriptPath: scriptPath,
    port: 0, log: { info: (m) => logs.push(String(m)), warn: (m) => logs.push(String(m)) }, claudeCwd: path.join(dir, 'cwd'), killTree: fastKill,
    warmPool: { disabled: true }, googleFetch: google.fetch,
    ...(submitGraceMs !== undefined ? { submitGraceMs } : {}),
    childEnv: { FAKE_CLAUDE_LOG: path.join(dir, 'fake-claude.log'), FAKE_CLAUDE_VERSION: 'fake-1.0.0', FAKE_WHISPER_LOG: path.join(dir, 'fake-whisper.log'), ...env },
    liveWorkerCommand: () => ({ command: process.execPath, args: [FAKE_WHISPER], checkExists: true }),
    liveLimits: { whisper: { shutdownGraceMs: 1000 }, plamo: { healthIntervalMs: 10 } },
    livePlamoCommand: (c, port) => ({ command: process.execPath, args: [FAKE_LLAMA, '--host', '127.0.0.1', '--port', String(port)], checkExists: [] }),
    livePlamoAvailability: () => ({ serverPath: 'QZS', modelPath: 'QZM', serverFound: true, modelFound: true }),
  });
  t.after(() => srv.close());
  await srv.isolationReady;
  await srv.claudeReady;
  const s = { srv, token, logs, google, req: (opts) => rawRequest(srv.port, opts) };
  s.post = (p, body, extra = NEW) => s.req({ method: 'POST', path: p, headers: { 'X-Token': token, ...extra }, body });
  s.put = (body) => s.req({ method: 'PUT', path: '/api/settings', headers: { 'X-Token': token }, body });
  return s;
}

const CUES = (text = 'こんにちは') => ({ cues: [{ id: '1', text }], targetLang: 'zh-TW' });

test('影片字幕（同步）：新腳本 → 回應多 engine（預設 sonnet；命中快取也帶）；舊腳本、沒帶標頭 → 回應逐字是 { cues }', async (t) => {
  const s = await startServer(t);
  const a = await s.post('/translate/subtitles', CUES(), NEW);
  assert.equal(a.status, 200, a.text);
  assert.equal(a.headers['x-cache'], 'MISS');
  assert.equal(a.json.engine, 'sonnet');
  assert.deepEqual(Object.keys(a.json).sort(), ['cues', 'engine']);
  const b = await s.post('/translate/subtitles', CUES(), NEW);
  assert.equal(b.headers['x-cache'], 'HIT');
  assert.equal(b.json.engine, 'sonnet', '命中快取也帶');
  for (const h of [OLD, NONE]) {
    const r = await s.post('/translate/subtitles', CUES(), h);
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(r.json, { cues: a.json.cues }, JSON.stringify(h));
  }
});

test('影片字幕（同步）：設定改成 Google → engine:google；改成 haiku → engine:haiku（跟著這次實際用的設定，不是頁面讀到的舊設定）', async (t) => {
  const s = await startServer(t, { settings: { models: { subtitles: 'google' } } });
  const g = await s.post('/translate/subtitles', CUES('Hi'), NEW);
  assert.equal(g.status, 200, g.text);
  assert.deepEqual(g.json, { cues: [{ id: '1', text: 'G:Hi' }], engine: 'google' });
  assert.equal((await s.put({ models: { subtitles: 'haiku' } })).status, 200);
  const h = await s.post('/translate/subtitles', CUES('Hello'), NEW);
  assert.equal(h.json.engine, 'haiku');
});

test('影片字幕（號碼牌）：交件當場結束與取件 done 都帶 engine（新標頭）；舊標頭都不帶；新舊混用以「這一個請求」的標頭為準', async (t) => {
  const s = await startServer(t, { settings: { models: { subtitles: 'google' } }, submitGraceMs: 50 });
  // 交件當場結束（Google 立刻回）
  const now = await s.post('/translate/subtitles/submit', CUES('A'), NEW);
  assert.equal(now.status, 200, now.text);
  assert.deepEqual(now.json, { status: 'done', cues: [{ id: '1', text: 'G:A' }], engine: 'google' });
  const nowOld = await s.post('/translate/subtitles/submit', CUES('A'), OLD);
  assert.deepEqual(nowOld.json, { status: 'done', cues: [{ id: '1', text: 'G:A' }] });
  // 發號碼牌（Google 卡住）→ 取件 done
  const pend = async (text, h) => {
    let release;
    s.google.hold = new Promise((r) => { release = r; });
    const r = await s.post('/translate/subtitles/submit', CUES(text), h);
    assert.equal(r.status, 202, r.text);
    s.google.hold = null;
    release();
    return r.json.ticket;
  };
  const poll = async (ticket, h) => {
    let got;
    await until(async () => { got = (await s.post('/translate/subtitles/poll', { tickets: [ticket], waitMs: 1000 }, h)).json; return got.results[0].status === 'done'; }, 'done');
    return got.results[0];
  };
  const t1 = await pend('B', NEW);
  assert.deepEqual(await poll(t1, NEW), { ticket: t1, status: 'done', cues: [{ id: '1', text: 'G:B' }], cached: false, engine: 'google' });
  const t2 = await pend('C', OLD);
  assert.deepEqual(await poll(t2, OLD), { ticket: t2, status: 'done', cues: [{ id: '1', text: 'G:C' }], cached: false }, '舊標頭交件＋舊標頭取件：不帶');
  const t3 = await pend('D', NEW);
  assert.equal((await poll(t3, NONE)).engine, undefined, '新標頭交件、沒帶標頭的取件：照取件請求，不帶');
  const t4 = await pend('E', OLD);
  assert.equal((await poll(t4, NEW)).engine, 'google', '舊標頭交件、新標頭取件：照取件請求，帶');
});

test('網頁、反白、輸入框、寫作：新標頭也不多出 engine', async (t) => {
  const s = await startServer(t, { settings: { models: { webpage: 'google', selection: 'google', input: 'google', write: 'google' } } });
  for (const [p, body] of [
    ['/translate/webpage', { items: [{ id: 'a', text: 'Hello' }], targetLang: 'zh-TW' }],
    ['/translate/selection', { text: 'Hello' }],
    ['/translate/input', { text: 'Hello', targetLang: 'ja' }],
    ['/write', { text: 'Hello', action: 'translate' }],
  ]) {
    const r = await s.post(p, body, NEW);
    assert.equal(r.status, 200, `${p} ${r.text}`);
    assert.equal(r.json.engine, undefined, p);
  }
  const sel = await s.post('/translate/selection', { text: 'こんにちは' }, NEW);
  assert.equal(sel.json.engine, undefined);
});

// ---- 直播（H1）----
const SPEECH = (label, ms = 500) => {
  const b = Buffer.alloc(ms * 32, 1);
  b.write(`QZTEXT:${label}|`, 0, 'utf8');
  return b.toString('base64');
};
const SILENCE = (ms = 500) => Buffer.alloc(ms * 32).toString('base64');
const ITEM_KEYS = ['audioMs', 'dst', 'error', 'id', 'lang', 'skipped', 'src'];

function liveOps(s) {
  const o = {};
  o.start = (h, body = { targetLang: 'zh-TW' }) => s.post('/translate/live/start', body, h);
  o.poll = (id, h, after = 0) => s.post('/translate/live/poll', { sessionId: id, after }, h);
  o.chunk = (id, seq, pcm, h = NEW) => s.post('/translate/live/chunk', { sessionId: id, seq, sampleRate: 16000, pcmBase64: pcm }, h);
  o.ready = async (id) => { await until(async () => (await o.poll(id, NEW)).json.state === 'ready', 'ready'); };
  // 講一句（兩塊語音＋一塊靜音）→ 等到有 n 個項目，回最後一次取件（h 的標頭）
  o.say = async (id, text, seq, n, h) => {
    await o.chunk(id, seq, SPEECH(text));
    await o.chunk(id, seq + 1, SILENCE());
    let got;
    await until(async () => { got = (await o.poll(id, h)).json; return got.items.length >= n; }, `item ${n}`);
    return got;
  };
  return o;
}

test('直播（Claude）：/start 不帶引擎；新腳本取件的項目帶 engine＝翻那一句時真正用的模型——開始後、第一句之前把 models.live 從 haiku 改成 sonnet → 那一句是 sonnet；舊腳本的項目鍵集合不變', async (t) => {
  const s = await startServer(t);
  const L = liveOps(s);
  const st = await L.start(NEW);
  assert.equal(st.status, 200, st.text);
  assert.equal(st.json.engine, undefined, '/start 不帶引擎（H1）');
  assert.deepEqual(Object.keys(st.json).sort(), ['device', 'errorCode', 'sessionId', 'state', 'whisperState']);
  const id = st.json.sessionId;
  await L.ready(id);
  assert.equal(s.srv.store.get().models.live, 'haiku');
  assert.equal((await s.put({ models: { live: 'sonnet' } })).status, 200);
  const got = await L.say(id, 'こんにちは', 0, 1, NEW);
  assert.deepEqual(got.items[0], { id: 1, src: 'こんにちは', dst: '譯:こんにちは', lang: 'ja', skipped: false, error: null, audioMs: 500, engine: 'sonnet' });
  // 同一份結果：舊腳本、沒帶標頭的取件不帶 engine（鍵集合同以前）
  for (const h of [OLD, NONE]) {
    const old = (await L.poll(id, h)).json;
    assert.deepEqual(Object.keys(old.items[0]).sort(), ITEM_KEYS, JSON.stringify(h));
    assert.deepEqual(Object.keys(old).sort(), ['cursor', 'device', 'droppedMs', 'errorCode', 'items', 'state', 'whisperState']);
  }
  // 再改回 haiku：下一句跟著
  assert.equal((await s.put({ models: { live: 'haiku' } })).status, 200);
  const got2 = await L.say(id, 'さようなら', 2, 2, NEW);
  assert.equal(got2.items[1].engine, 'haiku');
});

test('直播（Google）：翻出來的句子帶 engine:google；舊腳本不帶；/start 不帶', async (t) => {
  const s = await startServer(t, { settings: { live: { engine: 'google' } } });
  const L = liveOps(s);
  const st = await L.start(NEW);
  assert.equal(st.status, 200, st.text);
  assert.equal(st.json.engine, undefined);
  const id = st.json.sessionId;
  await L.ready(id);
  const got = await L.say(id, 'Hello', 0, 1, NEW);
  assert.equal(got.items[0].dst, 'G:Hello');
  assert.equal(got.items[0].engine, 'google');
  assert.deepEqual(Object.keys((await L.poll(id, OLD)).json.items[0]).sort(), ITEM_KEYS);
});

test('直播（Google）：整批失敗退回原文的句子不帶 engine（沒有真的翻出來）', async (t) => {
  const s = await startServer(t, { settings: { live: { engine: 'google' } } });
  const L = liveOps(s);
  const id = (await L.start(NEW)).json.sessionId;
  await L.ready(id);
  // 主端點與免費端點都連不上（替身的 fetch 一律丟錯）
  s.google.hold = Promise.reject(new Error('QZNET'));
  s.google.hold.catch(() => {});
  const got = await L.say(id, 'Hello', 0, 1, NEW);
  assert.equal(got.items[0].dst, 'Hello', '退回原文');
  assert.equal(got.items[0].engine, undefined);
});

test('直播（PLaMo）：翻出來的句子帶 engine:plamo', async (t) => {
  const s = await startServer(t, { settings: { live: { engine: 'plamo' } } });
  const L = liveOps(s);
  const id = (await L.start(NEW)).json.sessionId;
  await L.ready(id);
  const got = await L.say(id, '今日天氣', 0, 1, NEW);
  assert.equal(got.items[0].error, null);
  assert.equal(got.items[0].dst, '譯:今日天氣');
  assert.equal(got.items[0].engine, 'plamo');
});
