'use strict';
// Claude Code 沒裝／沒登入時的狀態、錯誤碼與暫時改用別的引擎（plans/yakuru-claude-onboarding.md），經 HTTP 端點：
// 圖片翻譯選 Claude 而沒裝／沒登入時暫時改用 Google（plans/yakuru-image-one-pipeline.md 第 1 節）；選 Google／PLaMo：交件不重新確認 Claude 狀態（plans/yakuru-image-one-pipeline.md；worker 用假的，不跑 Python）。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

const { createServer } = require('../server');
const { defaultConfig, deepMerge } = require('../config');
const { ClaudeError } = require('../claude');
const { PA_ENDPOINT } = require('../google-translate');

const FAKE_CLAUDE = path.join(__dirname, '..', 'test-fixtures', 'fake-claude.js');
const FAKE_LLAMA = path.join(__dirname, '..', 'test-fixtures', 'fake-llama-server.js');
const FAKE_WHISPER = path.join(__dirname, '..', 'test-fixtures', 'fake-whisper.js');
const FAKE_MANGA_LOCAL = path.join(__dirname, '..', 'test-fixtures', 'fake-manga-local.js');
const NEW = { 'X-Imt-Script': '0.15.61' };
const OLD = { 'X-Imt-Script': '0.15.60' };

let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-claude-fallback-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(cond, label, timeoutMs = 15000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    if (await cond()) return;
    if (Date.now() > end) throw new Error(`等待逾時：${label}`);
    await sleep(25);
  }
}

function rawRequest(port, { method = 'GET', path: p = '/', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const h = { Host: `127.0.0.1:${port}`, ...headers };
    if (payload) { h['Content-Type'] = 'application/json'; h['Content-Length'] = payload.length; }
    const req = http.request({ host: '127.0.0.1', port, method, path: p, agent: false, headers: h }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch { json = null; }
        resolve({ status: res.statusCode, json, text, headers: res.headers });
      });
    });
    req.on('error', reject);
    req.end(payload || undefined);
  });
}

async function fastKill(child) {
  if (child.exitCode === null && child.signalCode === null) {
    const closed = new Promise((r) => child.once('close', r));
    try { child.kill(); } catch { }
    await Promise.race([closed, sleep(3000)]);
  }
  return { clean: true };
}

function fakeGoogle() {
  const calls = [];
  const sent = [];
  const google = { calls, sent, hold: false, aborted: 0 };
  const fn = async (url, init) => {
    calls.push(url);
    sent.push(String(init.body));
    if (google.hold) return new Promise((resolve, reject) => { init.signal.addEventListener('abort', () => { google.aborted += 1; reject(init.signal.reason); }); });
    if (url === PA_ENDPOINT) return { status: 500, text: async () => 'no' };
    const qs = new URLSearchParams(init.body).getAll('q');
    return { status: 200, text: async () => JSON.stringify(qs.map((q) => [`G:${q}`, 'en'])) };
  };
  return Object.assign(google, { fn });
}

const IMG = fs.readFileSync(path.join(__dirname, 'fixtures', 'image-sample.png'));
const fakeImage = async (url) => ({ buffer: IMG, mediaType: 'image/png', width: 1200, height: 800, bytes: IMG.length, host: new URL(url).hostname });

async function startServer(t, { auth = 'ok', env = {}, settings = {}, plamo = false, resolveCommand, retryAfterMs, mangaLocal, childMarker, fetchImage = fakeImage, waitReady = true } = {}) {
  const dir = fs.mkdtempSync(path.join(root, 'srv-'));
  const configPath = path.join(dir, 'config.json');
  const token = `QZTOKEN${crypto.randomBytes(24).toString('hex')}`;
  fs.writeFileSync(configPath, JSON.stringify(deepMerge(defaultConfig(), {
    token, ticketMode: true, claude: { command: process.execPath, argsPrefix: [FAKE_CLAUDE] }, ...settings,
  }), null, 2));
  const scriptPath = path.join(dir, 'translate.user.js');
  fs.writeFileSync(scriptPath, '// ==UserScript==\n// @version 1.0.0\n// ==/UserScript==\n');
  const authFile = path.join(dir, 'auth.flag');
  fs.writeFileSync(authFile, auth);
  const claudeLog = path.join(dir, 'fake-claude.log');
  const authLog = path.join(dir, 'fake-auth.log');
  const logs = [];
  const google = fakeGoogle();
  const plamoState = { on: plamo };
  const srv = await createServer({
    configPath, cacheDir: path.join(dir, 'cache'), settingsHtmlPath: path.join(dir, 'settings.html'), userscriptPath: scriptPath,
    port: 0, log: { info: (m) => logs.push(String(m)), warn: (m) => logs.push(String(m)) }, claudeCwd: path.join(dir, 'cwd'), killTree: fastKill,
    warmPool: { disabled: true }, googleFetch: google.fn, fetchImage, submitGraceMs: 100,
    ...(resolveCommand ? { resolveCommand } : {}),
    ...(retryAfterMs !== undefined ? { claudeRetryAfterMs: retryAfterMs } : {}),
    ...(mangaLocal ? { mangaLocal } : {}),
    ...(childMarker ? { childMarker } : {}),
    childEnv: { FAKE_CLAUDE_LOG: claudeLog, FAKE_CLAUDE_VERSION: 'fake-1.0.0', FAKE_CLAUDE_AUTH_FILE: authFile, FAKE_CLAUDE_AUTH_LOG: authLog, ...env },
    liveWorkerCommand: () => ({ command: process.execPath, args: [FAKE_WHISPER], checkExists: true }),
    liveLimits: { plamo: { healthIntervalMs: 10 } },
    livePlamoCommand: (c, port) => ({ command: process.execPath, args: [FAKE_LLAMA, '--host', '127.0.0.1', '--port', String(port)], checkExists: [] }),
    livePlamoAvailability: () => ({ serverPath: 'QZS', modelPath: 'QZM', serverFound: plamoState.on, modelFound: plamoState.on }),
  });
  t.after(() => srv.close());
  await srv.isolationReady;
  if (waitReady) await srv.claudeReady;
  const rows = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  const s = {
    srv, token, logs, google, plamoState,
    setAuth: (v) => fs.writeFileSync(authFile, v),
    claudeRuns: () => rows(claudeLog).filter((r) => r.kind === 'json'),
    authChecks: () => rows(authLog).length,
    req: (opts) => rawRequest(srv.port, opts),
    auth: (extra = {}) => ({ 'X-Token': token, ...extra }),
  };
  s.post = (p, body, extra = NEW) => s.req({ method: 'POST', path: p, headers: s.auth(extra), body });
  s.status = async () => (await s.req({ path: '/api/status', headers: s.auth() })).json;
  s.meta = async () => (await s.req({ path: '/api/settings', headers: s.auth() })).json.meta;
  s.recheck = () => s.req({ method: 'POST', path: '/api/claude/recheck', headers: s.auth(), body: {} });
  return s;
}

const WEB = (text = 'Hello') => ({ items: [{ id: 'a', text }], targetLang: 'zh-TW' });
const assertNoLeak = (r) => assert.ok(!/Not logged in|login/i.test(r.text), r.text);

test('沒登入：網頁改用 Google（帶 fallback）；反白、輸入框、字幕、寫作、圖片回 CLAUDE_NOT_LOGGED_IN；對照表跳過；舊腳本照舊 ISOLATION_CHECK_FAILED；不呼叫 claude', async (t) => {
  const s = await startServer(t, { auth: 'not-logged-in' });
  assert.equal(s.srv.getClaudeState().state, 'not-logged-in');
  const st = await s.status();
  assert.equal(st.claude.state, 'not-logged-in');
  assert.equal(typeof st.claude.since, 'number');
  assert.equal(st.claude.probing, false);
  assert.deepEqual(st.claude.fallback, { webpage: 'google', selection: null, input: null, subtitles: null, live: null, image: null });
  assert.equal(st.isolation.ok, true, '自檢只讀 init：沒登入照樣通過');
  assert.equal((await s.meta()).webpageEngine, 'google');

  const w = await s.post('/translate/webpage', WEB());
  assert.equal(w.status, 200, w.text);
  assert.deepEqual(w.json, { items: [{ id: 'a', text: 'G:Hello' }], fallback: 'google' });

  const old = await s.post('/translate/webpage', WEB('Old script'), OLD);
  assert.deepEqual([old.status, old.json.error.code], [503, 'ISOLATION_CHECK_FAILED']);
  const noHeader = await s.post('/translate/webpage', WEB('No header'), {});
  assert.deepEqual([noHeader.status, noHeader.json.error.code], [503, 'ISOLATION_CHECK_FAILED'], '沒帶版本＝舊腳本');

  for (const [p, body] of [
    ['/translate/selection', { text: 'こんにちは' }],
    ['/translate/selection/start', { text: 'こんにちは' }],
    ['/translate/input', { text: 'こんにちは' }],
    ['/translate/subtitles', { cues: [{ id: '1', text: 'あ' }], targetLang: 'zh-TW' }],
    ['/write', { text: 'x', action: 'polish' }],
    ['/translate/image/submit', { url: 'https://example.com/a.png', targetLang: 'zh-TW' }],
  ]) {
    const r = await s.post(p, body);
    assert.equal(r.status, 503, `${p} ${r.text}`);
    assert.equal(r.json.error.code, 'CLAUDE_NOT_LOGGED_IN', p);
    assertNoLeak(r);
    const o = await s.post(p, body, OLD);
    assert.equal(o.json.error.code, 'ISOLATION_CHECK_FAILED', `${p}（舊腳本）`);
  }
  const g = await s.post('/translate/glossary', { speakers: ['太郎'], title: 't', targetLang: 'zh-TW' });
  assert.deepEqual([g.status, g.json], [200, { entries: [] }]);
  assert.equal((await s.post('/translate/glossary', { speakers: 'x' })).status, 400, '跳過也照樣驗內容');
  assert.equal(s.claudeRuns().length, 0, '沒有呼叫 claude 翻譯');
  assert.equal(s.authChecks(), 1, '只有啟動時確認一次：60 秒內的請求不重新確認');
});

test('重新檢查後回 Claude：登入（旗標檔改 ok）→ POST /api/claude/recheck → ok；同一段網頁改由 Claude 翻（Google 譯文不在 Claude 的快取鍵）', async (t) => {
  const s = await startServer(t, { auth: 'not-logged-in' });
  const w1 = await s.post('/translate/webpage', WEB());
  assert.equal(w1.json.fallback, 'google');
  s.setAuth('ok');
  assert.equal(s.srv.getClaudeState().state, 'not-logged-in', '沒請求、沒按重新檢查 → 不會自己恢復（不輪詢）');
  const r = await s.recheck();
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json.claude.state, 'ok');
  assert.deepEqual(r.json.claude.fallback, { webpage: null, selection: null, input: null, subtitles: null, live: null, image: null });
  assert.equal(s.authChecks(), 2);
  assert.equal((await s.meta()).webpageEngine, defaultConfig().models.webpage);
  const w2 = await s.post('/translate/webpage', WEB());
  assert.equal(w2.status, 200, w2.text);
  assert.deepEqual(w2.json, { items: [{ id: 'a', text: '譯:Hello' }] }, '沒換引擎：不帶 fallback');
  assert.equal(s.claudeRuns().length, 1, 'Claude 的快取沒有 Google 的譯文 → 真的呼叫 claude');
  assert.equal((await s.req({ method: 'POST', path: '/api/claude/recheck', headers: {}, body: {} })).status, 401);
  assert.equal((await s.req({ method: 'POST', path: '/api/claude/recheck', headers: s.auth(), body: [1] })).status, 400);
});

test('第一次才發現沒登入：Claude 路線回報沒登入 → 狀態立刻改、同一個請求改走 Google；舊腳本同情況回 ISOLATION_CHECK_FAILED', async (t) => {
  const s = await startServer(t, { auth: 'ok' });
  assert.equal(s.srv.getClaudeState().state, 'ok');
  s.setAuth('not-logged-in');
  const w = await s.post('/translate/webpage', WEB('First'));
  assert.equal(w.status, 200, w.text);
  assert.deepEqual(w.json, { items: [{ id: 'a', text: 'G:First' }], fallback: 'google' });
  assert.equal(s.claudeRuns().length, 1, '先試了一次 claude');
  assert.equal(s.srv.getClaudeState().state, 'not-logged-in');

  s.setAuth('ok');
  await s.recheck();
  s.setAuth('not-logged-in');
  const o = await s.post('/translate/webpage', WEB('Old first'), OLD);
  assert.deepEqual([o.status, o.json.error.code], [503, 'ISOLATION_CHECK_FAILED']);
  s.setAuth('ok');
  await s.recheck();
  s.setAuth('not-logged-in');
  const sel = await s.post('/translate/selection', { text: 'さようなら' });
  assert.deepEqual([sel.status, sel.json.error.code], [503, 'CLAUDE_NOT_LOGGED_IN']);
  assertNoLeak(sel);
});

test('號碼牌取件：沒登入在發號碼牌之後才回報 → 取件的 error 是 CLAUDE_NOT_LOGGED_IN（503）；網頁交件改走 Google、結果帶 fallback', async (t) => {
  const s = await startServer(t, { auth: 'ok', env: { FAKE_CLAUDE_DELAY_MS: '400' } });
  s.setAuth('not-logged-in');
  const sub = await s.post('/translate/subtitles/submit', { cues: [{ id: '1', text: 'あ' }], targetLang: 'zh-TW' });
  assert.equal(sub.status, 202, sub.text);
  let res = null;
  await until(async () => {
    const p = await s.post('/translate/subtitles/poll', { tickets: [sub.json.ticket], waitMs: 500 });
    res = p.json.results[0];
    return res.status !== 'pending';
  }, 'subtitles poll');
  assert.deepEqual([res.status, res.httpStatus, res.error.code], ['error', 503, 'CLAUDE_NOT_LOGGED_IN']);

  const img = await s.post('/translate/image/submit', { url: 'https://example.com/b.png', targetLang: 'zh-TW' });
  assert.equal(img.status, 503, img.text);
  assert.equal(img.json.error.code, 'CLAUDE_NOT_LOGGED_IN', '狀態已是沒登入：交件當場回');

  const web = await s.post('/translate/webpage/submit', WEB('Ticket'));
  let done = web.json;
  if (web.status === 202) {
    await until(async () => {
      const p = await s.post('/translate/webpage/poll', { tickets: [web.json.ticket], waitMs: 500 });
      done = p.json.results[0];
      return done.status !== 'pending';
    }, 'webpage poll');
  }
  assert.equal(done.status, 'done', JSON.stringify(done));
  assert.deepEqual(done.items, [{ id: 'a', text: 'G:Ticket' }]);
  assert.equal(done.fallback, 'google');
});

test('本機模型可用：沒登入時反白、輸入框、字幕改用 PLaMo（帶 fallback:plamo）；/api/status 的 fallback 跟著變；不呼叫 claude', async (t) => {
  const s = await startServer(t, { auth: 'not-logged-in', plamo: true });
  assert.deepEqual((await s.status()).claude.fallback, { webpage: 'google', selection: 'plamo', input: 'plamo', subtitles: 'plamo', live: 'plamo', image: null });
  const sel = await s.post('/translate/selection', { text: '今日の天気' });
  assert.equal(sel.status, 200, sel.text);
  assert.equal(sel.json.fallback, 'plamo');
  assert.equal(typeof sel.json.translation, 'string');
  const inp = await s.post('/translate/input', { text: '今日の天気' });
  assert.equal(inp.status, 200, inp.text);
  assert.equal(inp.json.fallback, 'plamo');
  const sub = await s.post('/translate/subtitles', { cues: [{ id: '1', text: '今日の天気' }], targetLang: 'zh-TW' });
  assert.equal(sub.status, 200, sub.text);
  assert.equal(sub.json.fallback, 'plamo');
  assert.equal((await s.post('/write', { text: 'x', action: 'polish' })).json.error.code, 'CLAUDE_NOT_LOGGED_IN');
  assert.equal(s.claudeRuns().length, 0);
  assert.equal((await s.post('/translate/selection', { text: '今日の天気だ' }, OLD)).json.error.code, 'ISOLATION_CHECK_FAILED');
  assert.ok((await s.status()).plamo.features.includes('selection'));
  s.setAuth('ok');
  await s.recheck();
  assert.ok(!(await s.status()).plamo.features.includes('selection'));
});

test('直播字幕：會話開始時判斷——沒登入、本機不可用 → 會話錯誤 CLAUDE_NOT_LOGGED_IN（舊腳本 ISOLATION_CHECK_FAILED）；本機可用 → 這次會話用 PLaMo、回應帶 fallback', async (t) => {
  const s = await startServer(t, { auth: 'not-logged-in' });
  const pollState = async (id) => (await s.post('/translate/live/poll', { sessionId: id, after: 0, waitMs: 0 })).json;
  const a = await s.post('/translate/live/start', { targetLang: 'zh-TW' });
  assert.equal(a.status, 200, a.text);
  assert.equal(a.json.fallback, undefined);
  let p = null;
  await until(async () => { p = await pollState(a.json.sessionId); return p.state === 'error'; }, 'live error');
  assert.equal(p.errorCode, 'CLAUDE_NOT_LOGGED_IN');
  const b = await s.post('/translate/live/start', { targetLang: 'zh-TW' }, OLD);
  await until(async () => { p = await pollState(b.json.sessionId); return p.state === 'error'; }, 'live error old');
  assert.equal(p.errorCode, 'ISOLATION_CHECK_FAILED');
  s.plamoState.on = true;
  const c = await s.post('/translate/live/start', { targetLang: 'zh-TW' });
  assert.equal(c.status, 200, c.text);
  assert.equal(c.json.fallback, 'plamo');
  assert.notEqual(c.json.errorCode, 'CLAUDE_NOT_LOGGED_IN');
  await s.post('/translate/live/stop', { sessionId: c.json.sessionId });
});

test('規則 5（plans/yakuru-google-all-tasks.md）：網頁選 Google、反白／輸入框／字幕／直播選 Claude 而 Claude 沒登入、沒有本機模型 → 反白等照舊回 CLAUDE_NOT_LOGGED_IN，不送 Google', async (t) => {
  const s = await startServer(t, { auth: 'not-logged-in', settings: { models: { webpage: 'google' } } });
  const before = s.google.calls.length;
  for (const [p, body] of [
    ['/translate/selection', { text: 'こんにちは' }],
    ['/translate/input', { text: 'こんにちは' }],
    ['/translate/subtitles', { cues: [{ id: '1', text: 'あ' }], targetLang: 'zh-TW' }],
  ]) {
    const r = await s.post(p, body);
    assert.deepEqual([r.status, r.json.error.code], [503, 'CLAUDE_NOT_LOGGED_IN'], p);
  }
  const a = await s.post('/translate/live/start', { targetLang: 'zh-TW' });
  assert.equal(a.json.fallback, undefined);
  let p = null;
  await until(async () => { p = (await s.post('/translate/live/poll', { sessionId: a.json.sessionId, after: 0, waitMs: 0 })).json; return p.state === 'error'; }, 'live error');
  assert.equal(p.errorCode, 'CLAUDE_NOT_LOGGED_IN');
  assert.equal(s.google.calls.length, before, '沒有送 Google');
  assert.deepEqual((await s.status()).claude.fallback, { webpage: null, selection: null, input: null, subtitles: null, live: null, image: null }, '使用者自己選的 Google 不算備援');
});

test('使用者自己選 Google（Claude 沒登入也一樣）：反白、輸入框、字幕、寫作「翻譯」照常翻、不帶 fallback；直播會話用 Google、不跑 Claude 自檢', async (t) => {
  const s = await startServer(t, { auth: 'not-logged-in', settings: { models: { selection: 'google', input: 'google', subtitles: 'google', write: 'google' }, live: { engine: 'google' } } });
  const sel = await s.post('/translate/selection', { text: 'Hello' });
  assert.deepEqual([sel.status, sel.json], [200, { kind: 'text', translation: 'G:Hello', dictionary: false }]);
  const inp = await s.post('/translate/input', { text: 'Hello', targetLang: 'ja' });
  assert.deepEqual(inp.json, { translation: 'G:Hello', sameLang: false });
  const sub = await s.post('/translate/subtitles', { cues: [{ id: '1', text: 'Hi' }], targetLang: 'zh-TW' });
  assert.deepEqual(sub.json, { cues: [{ id: '1', text: 'G:Hi' }] });
  const wr = await s.post('/write', { text: 'Hello', action: 'translate' });
  assert.deepEqual(wr.json, { text: 'G:Hello' });
  const live = await s.post('/translate/live/start', { targetLang: 'zh-TW' });
  assert.equal(live.status, 200, live.text);
  assert.equal(live.json.fallback, undefined);
  assert.notEqual(live.json.state, 'isolation-check');
  assert.ok(!['CLAUDE_NOT_LOGGED_IN', 'ISOLATION_CHECK_FAILED'].includes(live.json.errorCode));
  assert.ok(s.logs.some((l) => /event=session-start engine=google/.test(l)));
  await s.post('/translate/live/stop', { sessionId: live.json.sessionId });
  assert.equal(s.claudeRuns().length, 0);
});

test('沒裝（找不到執行檔）：一開始就是 missing；網頁改 Google、字幕回 CLAUDE_NOT_FOUND（舊腳本 ISOLATION_CHECK_FAILED）；裝好後重新檢查就恢復（不用重開伺服器）', async (t) => {
  let installed = false;
  const resolveCommand = () => {
    if (!installed) throw new ClaudeError('SPAWN_ERROR', '找不到 claude 可執行檔（測試）', { notFound: true });
    return { command: process.execPath, prefixArgs: [FAKE_CLAUDE] };
  };
  const s = await startServer(t, { resolveCommand });
  const st = await s.status();
  assert.equal(st.claude.state, 'missing');
  assert.equal(st.isolation.reasonCode, 'CLAUDE_NOT_FOUND');
  const w = await s.post('/translate/webpage', WEB());
  assert.deepEqual(w.json, { items: [{ id: 'a', text: 'G:Hello' }], fallback: 'google' });
  const sub = await s.post('/translate/subtitles', { cues: [{ id: '1', text: 'あ' }], targetLang: 'zh-TW' });
  assert.deepEqual([sub.status, sub.json.error.code], [503, 'CLAUDE_NOT_FOUND']);
  assert.equal((await s.post('/translate/subtitles', { cues: [{ id: '1', text: 'あ' }], targetLang: 'zh-TW' }, OLD)).json.error.code, 'ISOLATION_CHECK_FAILED');
  installed = true;
  const r = await s.recheck();
  assert.equal(r.json.claude.state, 'ok');
  const st2 = await s.status();
  assert.equal(st2.isolation.ok, true, '重新找到後自檢也重跑');
  const w2 = await s.post('/translate/webpage', WEB());
  assert.deepEqual(w2.json, { items: [{ id: 'a', text: '譯:Hello' }] });
});

test('只重新翻譯對照表全命中的頁：GET /api/settings?claude=fresh 在狀態不是 ok、過了間隔時先確認一次 → 登入後 webpageEngine 回到 Claude；一般的 GET /api/settings 不確認', async (t) => {
  const s = await startServer(t, { auth: 'not-logged-in', retryAfterMs: 0 });
  assert.equal((await s.meta()).webpageEngine, 'google');
  s.setAuth('ok');
  assert.equal((await s.meta()).webpageEngine, 'google', '一般的讀設定（設定頁、各分頁）不確認、不多等');
  assert.equal(s.authChecks(), 1, '只有啟動時那一次');
  const fresh = await s.req({ path: '/api/settings?claude=fresh', headers: s.auth() });
  assert.equal(fresh.status, 200, fresh.text);
  assert.equal(fresh.json.meta.webpageEngine, defaultConfig().models.webpage, '登入後重新翻譯：拿到 Claude');
  assert.equal(s.authChecks(), 2, '確認了一次');
  assert.equal(s.srv.getClaudeState().state, 'ok');
  await s.req({ path: '/api/settings?claude=fresh', headers: s.auth() });
  assert.equal(s.authChecks(), 2);
});


// 字幕開始時提示用哪個引擎（plans/yakuru-engine-hint.md）：暫時改用別的引擎時 fallback 與 engine 都帶（腳本看到 fallback 就只出備援提示）
test('0.15.63 腳本、沒登入、本機模型可用：字幕回應同時有 fallback:plamo 與 engine:plamo；直播 /start 只帶 fallback，取件時翻出來的句子帶 engine:plamo', async (t) => {
  const NEW63 = { 'X-Imt-Script': '0.15.63' };
  const s = await startServer(t, { auth: 'not-logged-in', plamo: true });
  const sub = await s.post('/translate/subtitles', { cues: [{ id: '1', text: '今日の天気' }], targetLang: 'zh-TW' }, NEW63);
  assert.equal(sub.status, 200, sub.text);
  assert.deepEqual([sub.json.fallback, sub.json.engine], ['plamo', 'plamo']);
  const sub61 = await s.post('/translate/subtitles', { cues: [{ id: '1', text: '明日の天気' }], targetLang: 'zh-TW' });
  assert.deepEqual([sub61.json.fallback, sub61.json.engine], ['plamo', undefined]);
  const st = await s.post('/translate/live/start', { targetLang: 'zh-TW' }, NEW63);
  assert.equal(st.status, 200, st.text);
  assert.deepEqual([st.json.fallback, st.json.engine], ['plamo', undefined]);
  const id = st.json.sessionId;
  const poll = async () => (await s.post('/translate/live/poll', { sessionId: id, after: 0 }, NEW63)).json;
  await until(async () => (await poll()).state === 'ready', 'ready');
  const speech = Buffer.alloc(500 * 32, 1);
  speech.write('QZTEXT:今日天氣|', 0, 'utf8');
  await s.post('/translate/live/chunk', { sessionId: id, seq: 0, sampleRate: 16000, pcmBase64: speech.toString('base64') }, NEW63);
  await s.post('/translate/live/chunk', { sessionId: id, seq: 1, sampleRate: 16000, pcmBase64: Buffer.alloc(500 * 32).toString('base64') }, NEW63);
  let got;
  await until(async () => { got = await poll(); return got.items.length === 1; }, 'item');
  assert.equal(got.items[0].engine, 'plamo');
  await s.post('/translate/live/stop', { sessionId: id }, NEW63);
  assert.equal(s.claudeRuns().length, 0);
});

const LOCAL_WORKER = {
  resolve: () => ({ complete: true, vlComplete: false, python: process.execPath, detectorDir: 'D', ocrDir: 'O', lamaCkpt: 'C', vlDir: null }),
  workerCommand: (setup, { reader }) => ({ command: process.execPath, args: [FAKE_MANGA_LOCAL, '--reader', reader] }),
};
const IMAGE_SUBMITS = [
  ['給網址', { url: 'https://example.com/a.png', targetLang: 'zh-TW' }],
  ['直接帶圖片內容', { imageBase64: IMG.toString('base64'), mediaType: 'image/png', targetLang: 'zh-TW' }],
];

const DECLARED = { ...IMAGE_SUBMITS[0][1], fallbackNotice: true };
const CLAUDE_IMAGE = { image: { translator: 'claude' } };

async function submitImage(s, body, headers = NEW) {
  const sub = await s.post('/translate/image/submit', body, headers);
  if (sub.status !== 202) return { cached: sub.headers['x-cache'] === 'HIT', ...sub.json };
  let r = null;
  await until(async () => {
    r = (await s.post('/translate/image/poll', { tickets: [sub.json.ticket], waitMs: 500 }, headers)).json.results[0];
    return r.status !== 'pending';
  }, '取件', 40000);
  return r;
}

for (const [label, body] of IMAGE_SUBMITS) {
  test(`圖片選 Google、沒登入、過了冷卻時間：${label}的交件與取件都不確認 Claude 狀態，照樣翻得出來；同一台伺服器的網頁請求照舊會確認`, async (t) => {
    const s = await startServer(t, { auth: 'not-logged-in', retryAfterMs: 0, mangaLocal: LOCAL_WORKER, settings: { image: { translator: 'google' } } });
    assert.equal(s.authChecks(), 1, '啟動時那一次');
    const sub = await s.post('/translate/image/submit', body);
    assert.equal(s.srv.getClaudeState().probing, false, '交件沒有開始確認 Claude 狀態');
    assert.ok(sub.status === 200 || sub.status === 202, sub.text);
    let result = sub.json.result;
    if (sub.status === 202) {
      await until(async () => {
        const p = await s.post('/translate/image/poll', { tickets: [sub.json.ticket], waitMs: 500 });
        const r = p.json.results[0];
        assert.notEqual(r.status, 'error', p.text);
        result = r.result;
        return r.status === 'done';
      }, '取件');
    }
    assert.deepEqual(result.blocks.map((b) => b.dst), ['G:原文1', 'G:原文2', 'G:原文3']);
    assert.equal(s.srv.getClaudeState().probing, false);
    assert.equal(s.authChecks(), 1, '確認次數 0（只有啟動時那一次）');
    assert.equal(s.claudeRuns().length, 0);
    const w = await s.post('/translate/webpage', WEB());
    assert.equal(w.json.fallback, 'google', w.text);
    await until(() => s.authChecks() === 2, '網頁請求照舊確認一次');
  });

  test(`對照：圖片選 Claude、沒登入、過了冷卻時間：${label}的交件照舊確認一次 Claude 狀態、回 CLAUDE_NOT_LOGGED_IN`, async (t) => {
      const s = await startServer(t, { auth: 'not-logged-in', retryAfterMs: 0, mangaLocal: LOCAL_WORKER, settings: { image: { translator: 'claude' } } });
      const sub = await s.post('/translate/image/submit', body);
      assert.deepEqual([sub.status, sub.json.error.code], [503, 'CLAUDE_NOT_LOGGED_IN'], sub.text);
      await until(() => s.authChecks() === 2, '確認一次');
      assert.equal(s.claudeRuns().length, 0);
    });

  test(`圖片選 Claude、沒登入、過了冷卻時間：${label}的交件照舊確認一次 Claude 狀態；腳本宣告會顯示提示 → 改用 Google（帶 fallback）`, async (t) => {
    const s = await startServer(t, { auth: 'not-logged-in', retryAfterMs: 0, mangaLocal: LOCAL_WORKER, settings: CLAUDE_IMAGE });
    const out = await submitImage(s, { ...body, fallbackNotice: true });
    assert.deepEqual([out.status, out.fallback], ['done', 'google'], JSON.stringify(out));
    assert.deepEqual(out.result.blocks.map((b) => b.dst), ['G:原文1', 'G:原文2', 'G:原文3']);
    await until(() => s.authChecks() === 2, '改用 Google 時也照舊確認');
    assert.equal(s.claudeRuns().length, 0);
  });

  test(`圖片做到一半 Claude 才回報沒登入：${label}的同一個請求改走 Google 一次、取件帶 fallback；沒宣告的腳本照舊回錯誤、不送 Google`, async (t) => {
    const s = await startServer(t, { auth: 'ok', mangaLocal: LOCAL_WORKER, settings: CLAUDE_IMAGE });
    s.setAuth('not-logged-in');
    const out = await submitImage(s, { ...body, fallbackNotice: true });
    assert.deepEqual([out.status, out.fallback], ['done', 'google'], JSON.stringify(out));
    assert.deepEqual(out.result.blocks.map((b) => b.dst), ['G:原文1', 'G:原文2', 'G:原文3']);
    assert.equal(s.claudeRuns().length, 1, 'Claude 試過一次');

    const s2 = await startServer(t, { auth: 'ok', mangaLocal: LOCAL_WORKER, settings: CLAUDE_IMAGE });
    s2.setAuth('not-logged-in');
    const o2 = await submitImage(s2, body);
    assert.equal(o2.error.code, 'CLAUDE_NOT_LOGGED_IN');
    assert.equal(s2.claudeRuns().length, 1);
    assert.equal(s2.google.calls.length, 0);
  });
}

test('接縫：選 Claude 但沒登入 → 和單張一樣暫時改用 Google、帶 fallback；沒宣告會顯示提示的照舊回錯誤；做到一半才沒登入的改走一次（plans/yakuru-webtoon-join.md 第 3 節）', async (t) => {
  const side = { imageBase64: IMG.toString('base64'), mediaType: 'image/png' };
  const body = { join: { above: side, below: side }, targetLang: 'zh-TW', fallbackNotice: true };
  const s = await startServer(t, { auth: 'not-logged-in', mangaLocal: LOCAL_WORKER, settings: CLAUDE_IMAGE });
  const out = await submitImage(s, body);
  assert.deepEqual([out.status, out.fallback, out.result && out.result.joined], ['done', 'google', true], JSON.stringify(out).slice(0, 300));
  assert.equal(s.claudeRuns().length, 0);
  assert.equal((await submitImage(s, { ...body, fallbackNotice: false })).error.code, 'CLAUDE_NOT_LOGGED_IN');
  const mid = await startServer(t, { auth: 'ok', mangaLocal: LOCAL_WORKER, settings: CLAUDE_IMAGE });
  mid.setAuth('not-logged-in');
  const again = await submitImage(mid, body);
  assert.deepEqual([again.fallback, again.result && again.result.joined, mid.claudeRuns().length], ['google', true, 1], JSON.stringify(again).slice(0, 300));
});

test('圖片暫時改用 Google：只送讀出來的文字（沒有網址、網頁來源、圖片內容）；/api/status 看得到；快取命中同樣帶 fallback；登入後回到 Claude、不拿 Google 的快取', async (t) => {
  const s = await startServer(t, { auth: 'not-logged-in', mangaLocal: LOCAL_WORKER, settings: CLAUDE_IMAGE });
  assert.equal((await s.status()).claude.fallback.image, 'google');
  const body = { ...IMAGE_SUBMITS[0][1], pageOrigin: 'https://page.example', fallbackNotice: true, maxBlocks: 200 };
  const first = await submitImage(s, body);
  assert.deepEqual([first.fallback, first.cached], ['google', false]);
  const sent = s.google.sent.map((b) => { try { return decodeURIComponent(b); } catch { return b; } }).join('\n');
  assert.match(sent, /原文1/);
  assert.doesNotMatch(sent, /example|base64|iVBOR/);
  const n = s.google.calls.length;
  const hit = await s.post('/translate/image/submit', body);
  assert.deepEqual([hit.status, hit.json.fallback, hit.headers['x-cache']], [200, 'google', 'HIT'], hit.text);
  assert.equal(s.google.calls.length, n);
  s.setAuth('ok');
  assert.equal((await s.recheck()).json.claude.fallback.image, null);
  const back = await submitImage(s, body);
  assert.equal(back.fallback, undefined);
  assert.deepEqual(back.result.blocks.map((b) => b.dst), ['譯:原文1', '譯:原文2', '譯:原文3']);
});

test('圖片暫時改用 Google：沒裝 Claude 也一樣；圖上沒有字時結果照樣帶 fallback', async (t) => {
  const resolveCommand = () => { throw new ClaudeError('SPAWN_ERROR', '找不到 claude 可執行檔（測試）', { notFound: true }); };
  const s = await startServer(t, { resolveCommand, mangaLocal: LOCAL_WORKER, settings: CLAUDE_IMAGE, env: { FAKE_ML_BLOCKS: '0' } });
  assert.equal(s.srv.getClaudeState().state, 'missing');
  const out = await submitImage(s, DECLARED);
  assert.deepEqual([out.status, out.fallback, out.result.blocks, out.result.rendered], ['done', 'google', [], null]);
});

test('圖片做到一半改走 Google 之後取消（drop）：Google 的請求中止', async (t) => {
  const s = await startServer(t, { auth: 'ok', mangaLocal: LOCAL_WORKER, settings: CLAUDE_IMAGE });
  s.setAuth('not-logged-in');
  s.google.hold = true;
  const sub = await s.post('/translate/image/submit', DECLARED);
  assert.equal(sub.status, 202, sub.text);
  await until(() => s.google.calls.length > 0, 'Google 收到請求');
  await s.post('/translate/image/poll', { tickets: ['0'.repeat(24)], waitMs: 0, drop: [sub.json.ticket] });
  await until(() => s.google.aborted > 0, 'Google 的請求中止');
  assert.equal(s.google.calls.length, s.google.aborted, '中止後沒有再送');
});

const NOT_LOGGED_IN = { code: 'CLAUDE_NOT_LOGGED_IN' };
const NO_SWITCH = [
  ['Claude 逾時', { env: { FAKE_CLAUDE_MODE: 'hang' }, settings: { image: { translator: 'claude' }, timeouts: { image: 2 } } }, { code: 'TIMEOUT' }],
  ['額度用完', { env: { FAKE_CLAUDE_MODE: 'is-error', FAKE_CLAUDE_ERROR_TEXT: "You've hit your limit · resets 3am" } }, { code: 'CLAUDE_EXIT_ERROR' }],
  ['狀態 unusable（自檢沒過）', { env: { FAKE_CLAUDE_INIT: 'exit' }, state: 'unusable' }, { code: 'ISOLATION_CHECK_FAILED' }],
  ['狀態還沒確認', { auth: 'hang', waitReady: false, state: null }, { dst: '譯:原文1' }],
  ['使用者選 PLaMo', { auth: 'not-logged-in', plamo: true, settings: { image: { translator: 'plamo' } }, state: 'not-logged-in' }, { dst: null }],
  ['腳本太舊（有宣告也不算）', { auth: 'not-logged-in', headers: OLD }, { code: 'ISOLATION_CHECK_FAILED' }],
  ['沒裝元件', { auth: 'not-logged-in', mangaLocal: { resolve: () => ({ complete: false }) } }, NOT_LOGGED_IN],
  ['元件維護中', { auth: 'not-logged-in', lock: true }, NOT_LOGGED_IN],
  ['這個伺服器沒有實例（本機 worker 不會啟動）', { auth: 'not-logged-in', childMarker: () => '' }, NOT_LOGGED_IN],
];
for (const [label, { headers, lock, state, ...opts }, want] of NO_SWITCH) {
  test(`圖片不改用 Google：${label}`, async (t) => {
    const s = await startServer(t, { mangaLocal: LOCAL_WORKER, settings: CLAUDE_IMAGE, ...opts });
    if (state !== undefined) assert.equal(s.srv.getClaudeState().state, state);
    if (lock) assert.ok(s.srv.maintenance.acquire(['venv'], 'test'));
    assert.equal((await s.status()).claude.fallback.image, headers === OLD ? 'google' : null);
    const out = await submitImage(s, DECLARED, headers);
    assert.equal(s.google.calls.length, 0, '沒有送 Google');
    assert.equal(out.fallback, undefined);
    if (want.code) assert.equal(out.error && out.error.code, want.code, JSON.stringify(out));
    else assert.equal(out.status, 'done', JSON.stringify(out));
    if (want.dst) assert.equal(out.result.blocks[0].dst, want.dst);
  });
}

const sizedImage = (width, height) => async (url) => {
  const buffer = Buffer.alloc(64);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buffer);
  buffer.writeUInt32BE(13, 8);
  buffer.write('IHDR', 12, 'latin1');
  buffer.writeUInt32BE(width, 16);
  buffer.writeUInt32BE(height, 20);
  return { buffer, mediaType: 'image/png', width, height, bytes: buffer.length, host: new URL(url).hostname };
};
// 長圖選 Google／PLaMo、或沒登入而暫時改用 Google 時走本機：plans/yakuru-webtoon.md〈走哪條路〉
for (const [label, translator, fallback, dst] of [
  ['選 Claude 而沒登入 → 暫時改用 Google、帶 fallback', 'claude', 'google', 'G:原文1'],
  ['使用者自己選 Google', 'google', undefined, 'G:原文1'],
  ['使用者自己選 PLaMo', 'plamo', undefined, null],
]) {
  test(`長圖走本機、不叫 Claude、不回圖片太大：${label}`, async (t) => {
    const s = await startServer(t, { auth: 'not-logged-in', plamo: translator === 'plamo', mangaLocal: LOCAL_WORKER, settings: { image: { translator } }, fetchImage: sizedImage(800, 5000) });
    const out = await submitImage(s, DECLARED);
    assert.deepEqual([out.status, out.fallback], ['done', fallback], JSON.stringify(out));
    assert.deepEqual([out.result.width, out.result.height], [800, 5000]);
    assert.ok(out.result.blocks.length > 0 && out.result.rendered, '有畫出譯圖');
    if (dst) assert.equal(out.result.blocks[0].dst, dst);
    assert.equal(s.google.calls.length > 0, translator !== 'plamo');
    assert.equal(s.claudeRuns().length, 0);
  });
}

for (const [label, translator, size, code, mangaLocal = LOCAL_WORKER] of [
  ['選 Claude、沒登入又沒裝本機元件（不能改用 Google） → 沒登入', 'claude', [800, 5000], 'CLAUDE_NOT_LOGGED_IN', { resolve: () => ({ complete: false }) }],
  ['暫時改用 Google 時，連 Claude 也收不下的長圖 → 圖片太大', 'claude', [800, 14000], 'IMAGE_TOO_LARGE'],
  ['暫時改用 Google 時，太寬的長圖 → 圖片太大', 'claude', [2000, 5000], 'IMAGE_TOO_LARGE'],
  ['使用者自己選 Google、超過長圖上限 → 圖片太大', 'google', [800, 14000], 'IMAGE_TOO_LARGE'],
  ['使用者自己選 PLaMo、超過長圖上限 → 圖片太大', 'plamo', [800, 14000], 'IMAGE_TOO_LARGE'],
]) {
  test(`長圖：${label}`, async (t) => {
    const s = await startServer(t, { auth: 'not-logged-in', mangaLocal, settings: { image: { translator } }, fetchImage: sizedImage(...size) });
    const out = await submitImage(s, DECLARED);
    assert.equal(out.error && out.error.code, code, JSON.stringify(out));
    assert.equal(s.google.calls.length, 0);
    assert.equal(s.claudeRuns().length, 0);
  });
}

test('長圖：暫時改用 Google 而下載期間 Claude 恢復了 → 這個請求照樣用 Google 做完、不重抓圖；下一次才換回 Claude', async (t) => {
  let s = null;
  let fetched = 0;
  const fetchImage = async (url) => {
    fetched += 1;
    s.setAuth('ok');
    await s.recheck();
    return sizedImage(800, 5000)(url);
  };
  s = await startServer(t, { auth: 'not-logged-in', mangaLocal: LOCAL_WORKER, settings: CLAUDE_IMAGE, fetchImage });
  const out = await submitImage(s, DECLARED);
  assert.deepEqual([out.status, out.fallback, fetched], ['done', 'google', 1], JSON.stringify(out));
  assert.equal(out.result.blocks[0].dst, 'G:原文1');
  assert.equal(s.claudeRuns().length, 0);
  assert.equal((await s.status()).claude.fallback.image, null);
});
