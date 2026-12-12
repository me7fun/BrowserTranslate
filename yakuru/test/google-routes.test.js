'use strict';
// 各功能可選 Google 翻譯（plans/yakuru-google-all-tasks.md 步驟 2、3.1–3.4）的 HTTP 測試：反白、輸入框、寫作輔助的「翻譯」、
// 影片字幕選 'google' 時回應格式不變、快取鍵分開、不經 Claude 隔離自檢、錯誤碼固定、失敗不改用別的引擎；人名對照表跳過；
// 設定白名單與 meta.googleTasks（含 live）。Google 用 googleFetch 替身（不連網），claude 用 test-fixtures/fake-claude.js，
// llama-server 用 test-fixtures/fake-llama-server.js（只為了數「沒有送 PLaMo」）。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

const { createServer } = require('../server');
const { defaultConfig, deepMerge } = require('../config');
const { makeKey } = require('../cache');
const selection = require('../selection');
const subtitles = require('../subtitles');
const { PA_ENDPOINT, ENDPOINT } = require('../google-translate');

const FAKE_CLAUDE = path.join(__dirname, '..', 'test-fixtures', 'fake-claude.js');
const FAKE_LLAMA = path.join(__dirname, '..', 'test-fixtures', 'fake-llama-server.js');

let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-google-routes-')); });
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
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
      res.on('error', reject);
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

const resp = (status, body) => ({ status, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });

// Google 替身：g.mode 決定回什麼（ok｜500｜429｜bad｜hang）。ok：每段回「G:」＋原文；原文含 QZBLANK 的段回空字串、含 QZSAME 的段原樣回。
// 每次請求記 { ep: 'pa'|'free', texts, sl, tl, format }
function fakeGoogle() {
  const g = { mode: 'ok', calls: [] };
  g.fetch = (url, init) => {
    let call;
    if (url === PA_ENDPOINT) {
      const [[texts, sl, tl]] = JSON.parse(init.body);
      call = { ep: 'pa', texts, sl, tl, format: 'html' };
    } else {
      assert.ok(url.startsWith(ENDPOINT), url);
      const u = new URL(url);
      call = { ep: 'free', texts: new URLSearchParams(init.body).getAll('q'), sl: u.searchParams.get('sl'), tl: u.searchParams.get('tl'), format: u.searchParams.get('format') || 'text' };
    }
    g.calls.push(call);
    if (g.mode === 'hang') {
      return new Promise((resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true });
      });
    }
    if (g.mode === '500') return Promise.resolve(resp(500, 'oops'));
    if (g.mode === '429') return Promise.resolve(resp(429, 'slow down'));
    if (g.mode === 'bad') return Promise.resolve(resp(200, 'not json'));
    const out = call.texts.map((t) => (t.includes('QZBLANK') ? '' : t.includes('QZSAME') ? t : `G:${t}`));
    return Promise.resolve(resp(200, call.ep === 'pa' ? [out] : out.map((t) => [t, 'en'])));
  };
  return g;
}

async function startServer(t, { env = {}, settings = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(root, 'srv-'));
  const configPath = path.join(dir, 'config.json');
  const token = `QZTOKEN${crypto.randomBytes(24).toString('hex')}`;
  const cfg = deepMerge(defaultConfig(), { token, claude: { command: process.execPath, argsPrefix: [FAKE_CLAUDE] }, ...settings });
  fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2));
  const scriptPath = path.join(dir, 'translate.user.js');
  fs.writeFileSync(scriptPath, '// ==UserScript==\n// @version 1.0.0\n// ==/UserScript==\n');
  const claudeLog = path.join(dir, 'fake-claude.log');
  const llamaLog = path.join(dir, 'fake-llama.log');
  const logs = [];
  const google = fakeGoogle();
  const srv = await createServer({
    configPath, cacheDir: path.join(dir, 'cache'), settingsHtmlPath: path.join(dir, 'settings.html'), userscriptPath: scriptPath,
    port: 0, log: { info: (m) => logs.push(String(m)), warn: (m) => logs.push(String(m)) }, claudeCwd: path.join(dir, 'cwd'), killTree: fastKill,
    childEnv: { FAKE_CLAUDE_LOG: claudeLog, FAKE_CLAUDE_VERSION: 'fake-1.0.0', FAKE_LLAMA_LOG: llamaLog, ...env },
    liveWorkerCommand: () => ({ command: process.execPath, args: ['-e', 'setTimeout(()=>{},1)'], checkExists: true }),
    liveLimits: { plamo: { healthIntervalMs: 10 } },
    livePlamoCommand: (c, port) => ({ command: process.execPath, args: [FAKE_LLAMA, '--host', '127.0.0.1', '--port', String(port)], checkExists: [] }),
    livePlamoAvailability: () => ({ serverPath: 'QZS', modelPath: 'QZM', serverFound: true, modelFound: true }),
    googleFetch: google.fetch,
  });
  t.after(() => srv.close());
  await srv.isolationReady;
  const rows = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  const s = {
    srv, token, logs, dir, google,
    claudeTranslations: () => rows(claudeLog).filter((r) => r.kind === 'json'),
    completions: () => rows(llamaLog).filter((r) => r.kind === 'completion'),
    req: (opts) => rawRequest(srv.port, opts),
    auth: (extra = {}) => ({ 'X-Token': token, ...extra }),
  };
  s.post = (p, body) => s.req({ method: 'POST', path: p, headers: s.auth(), body });
  s.put = (body) => s.req({ method: 'PUT', path: '/api/settings', headers: s.auth(), body });
  return s;
}
const ALL_GOOGLE = { models: { selection: 'google', input: 'google', subtitles: 'google', write: 'google' } };

test('設定白名單：反白、輸入框、影片字幕、寫作的 models.<用途> 收 google；圖片、models.live 不收；live.engine 收 google；meta.googleTasks 含 live', async (t) => {
  const s = await startServer(t);
  for (const k of ['webpage', 'selection', 'input', 'subtitles', 'write']) {
    const r = await s.put({ models: { [k]: 'google' } });
    assert.equal(r.status, 200, `${k} ${r.text}`);
    assert.equal(r.json.settings.models[k], 'google');
  }
  for (const k of ['image', 'live']) {
    const r = await s.put({ models: { [k]: 'google' } });
    assert.equal(r.status, 400, k);
    assert.ok(r.json.error.details.some((d) => d.path === `models.${k}`), k);
  }
  const le = await s.put({ live: { engine: 'google' } });
  assert.equal(le.status, 200, le.text);
  assert.equal(le.json.settings.live.engine, 'google');
  const g = await s.req({ path: '/api/settings', headers: s.auth() });
  assert.deepEqual(g.json.meta.googleTasks, ['webpage', 'selection', 'input', 'subtitles', 'write', 'live']);
  assert.deepEqual(g.json.meta.allowedModels, ['opus', 'sonnet', 'haiku']);
});

test('反白（Google）：一般與單字都回 { kind:"text", translation, dictionary:false }；送 html（主端點）、不送 context；快取鍵 model google、不含 context／thinking；記紀錄', async (t) => {
  const s = await startServer(t, { settings: ALL_GOOGLE });
  const a = await s.post('/translate/selection', { text: 'Hello & <bye>', context: 'SECRETCONTEXT Hello & <bye>.' });
  assert.equal(a.status, 200, a.text);
  assert.deepEqual(a.json, { kind: 'text', translation: 'G:Hello & <bye>', dictionary: false });
  assert.equal(a.headers['x-cache'], 'MISS');
  assert.equal(s.google.calls.length, 1);
  assert.equal(s.google.calls[0].ep, 'pa');
  assert.ok(!JSON.stringify(s.google.calls).includes('SECRETCONTEXT'), 'context 不送 Google');
  const w = await s.post('/translate/selection', { text: 'cat' });
  assert.deepEqual(w.json, { kind: 'text', translation: 'G:cat', dictionary: false }, '單字也不給 reading／senses');
  assert.equal(s.claudeTranslations().length, 0);
  assert.equal(s.completions().length, 0);
  const key = selection.selectionCacheKey({ model: 'google', targetLang: 'zh-TW', text: 'Hello & <bye>' });
  assert.deepEqual((await s.srv.cache.get(key)).data, { kind: 'text', translation: 'G:Hello & <bye>' });
  assert.equal((await s.put({ selection: { thinking: true } })).status, 200);
  const again = await s.post('/translate/selection', { text: 'Hello & <bye>', context: '別的段落' });
  assert.equal(again.headers['x-cache'], 'HIT', '思考開關、context 不影響 Google 的鍵');
  assert.equal(again.json.dictionary, false);
  assert.equal(s.google.calls.length, 2);
  const rows = s.srv.history.list().filter((h) => h.task === 'selection');
  assert.ok(rows.length >= 2 && rows.every((h) => h.model === 'google'));
  assert.ok(!s.logs.some((l) => l.includes('Hello')), 'log 不記原文');
});

test('反白（Google）：串流 start／poll 一次回終結結果（沒有半截）', async (t) => {
  const s = await startServer(t, { settings: ALL_GOOGLE });
  const st = await s.post('/translate/selection/start', { text: 'stream me' });
  let result;
  if (st.status === 200) result = st.json.result;
  else {
    assert.equal(st.status, 202, st.text);
    await until(async () => { const p = await s.post('/translate/selection/poll', { id: st.json.id }); if (p.json.done) { result = p.json.result; return true; } assert.equal(p.json.text, null); return false; }, '取件');
  }
  assert.deepEqual(result, { kind: 'text', translation: 'G:stream me', dictionary: false });
});

test('反白：同一段文字先用 Claude 翻、再切 Google 翻，兩份快取不互相命中', async (t) => {
  const s = await startServer(t);
  const c = await s.post('/translate/selection', { text: 'shared text' });
  assert.equal(c.status, 200, c.text);
  assert.equal(c.json.translation, '譯:shared text');
  assert.equal((await s.put({ models: { selection: 'google' } })).status, 200);
  const g = await s.post('/translate/selection', { text: 'shared text' });
  assert.equal(g.headers['x-cache'], 'MISS');
  assert.deepEqual(g.json, { kind: 'text', translation: 'G:shared text', dictionary: false });
  assert.equal((await s.put({ models: { selection: 'sonnet' } })).status, 200);
  const back = await s.post('/translate/selection', { text: 'shared text' });
  assert.equal(back.json.translation, '譯:shared text');
  assert.equal(s.google.calls.length, 1);
});

test('輸入框（Google）：回 { translation, sameLang }；目標語言照請求；不寫快取、不記紀錄；譯文 trim 後等於原文 → sameLang:true、回原文', async (t) => {
  const s = await startServer(t, { settings: ALL_GOOGLE });
  const r = await s.post('/translate/input', { text: 'こんにちは', targetLang: 'en' });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json, { translation: 'G:こんにちは', sameLang: false });
  assert.equal(s.google.calls[0].tl, 'en');
  assert.equal((await s.srv.cache.getStats()).files, 0, '不落地');
  assert.equal(s.srv.history.list().length, 0);
  const same = await s.post('/translate/input', { text: '  QZSAME already  ', targetLang: 'en' });
  assert.deepEqual(same.json, { translation: 'QZSAME already', sameLang: true });
  assert.equal(s.claudeTranslations().length, 0);
});

test('寫作輔助（Google）：translate 回 { text }、只送 text（reference 不送）、不寫快取不記紀錄；auto 時中文 → en、其他 → zh-TW；polish／compose 回 400 WRITE_ACTION_NEEDS_CLAUDE 而且沒有任何 Google 或 claude 請求', async (t) => {
  const s = await startServer(t, { settings: ALL_GOOGLE });
  const r = await s.post('/write', { action: 'translate', text: 'Thanks for your help', reference: 'SECRETREF', targetLang: 'auto', tone: 'formal' });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json, { text: 'G:Thanks for your help' });
  assert.equal(s.google.calls.length, 1);
  assert.equal(s.google.calls[0].tl, 'zh-TW', '英文草稿、auto → 繁中');
  assert.ok(!JSON.stringify(s.google.calls).includes('SECRETREF'), 'reference 不送 Google');
  const zh = await s.post('/write', { action: 'translate', text: '謝謝你的幫忙，我們下週見。' });
  assert.equal(zh.status, 200, zh.text);
  assert.equal(s.google.calls.at(-1).tl, 'en', '中文草稿、auto → 英文');
  const ja = await s.post('/write', { action: 'translate', text: '今日は良い天気です' });
  assert.equal(ja.status, 200);
  assert.equal(s.google.calls.at(-1).tl, 'zh-TW', '有假名 → 日文 → 繁中');
  const fixed = await s.post('/write', { action: 'translate', text: '謝謝', targetLang: 'ja' });
  assert.equal(fixed.status, 200);
  assert.equal(s.google.calls.at(-1).tl, 'ja', '指定語言照指定');
  assert.equal((await s.srv.cache.getStats()).files, 0);
  assert.equal(s.srv.history.list().length, 0);
  const before = s.google.calls.length;
  for (const action of ['polish', 'compose']) {
    const bad = await s.post('/write', { action, text: 'draft text' });
    assert.equal(bad.status, 400, action);
    assert.equal(bad.json.error.code, 'WRITE_ACTION_NEEDS_CLAUDE', action);
  }
  assert.equal(s.google.calls.length, before, '潤飾、照要點寫不送 Google');
  assert.equal(s.claudeTranslations().length, 0, '也不送 claude');
  assert.ok(!s.logs.some((l) => l.includes('Thanks') || l.includes('謝謝')), 'log 不記草稿');
});

test('影片字幕（Google）：cues 逐句對應、空白句原樣不送；一句譯文空白 → 那句顯示原文、整段不寫快取；快取鍵不含 title／context／glossary／thinking；交件／取件照常；記紀錄', async (t) => {
  const s = await startServer(t, { settings: { ...ALL_GOOGLE, ticketMode: true } });
  const body = { targetLang: 'zh-TW', title: 'SECRETTITLE', cues: [{ id: 'x1', text: 'one' }, { id: 'x2', text: '' }, { id: 'x3', text: 'two ⟦1⟧ <b>' }], context: [{ text: 'SECRETCTX' }], glossary: [{ source: 'Taro', target: '太郎' }] };
  const r = await s.post('/translate/subtitles', body);
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json.cues, [{ id: 'x1', text: 'G:one' }, { id: 'x2', text: '' }, { id: 'x3', text: 'G:two ⟦1⟧ <b>' }]);
  const sent = s.google.calls.flatMap((c) => c.texts);
  assert.equal(sent.length, 2, '空白句不送');
  assert.ok(!JSON.stringify(s.google.calls).includes('SECRET'), 'title、context 不送');
  const key = makeKey({ task: 'subtitles', model: 'google', promptVersion: subtitles.PROMPT_VERSION, input: { cues: subtitles.validateRequest(body).cues, targetLang: 'zh-TW' } });
  assert.ok(await s.srv.cache.get(key), '快取鍵');
  assert.equal((await s.put({ subtitles: { thinking: false } })).status, 200);
  const hit = await s.post('/translate/subtitles', { ...body, title: 'other', context: [], glossary: [] });
  assert.equal(hit.headers['x-cache'], 'HIT', 'title／context／glossary／思考不影響 Google 的鍵');
  // 一句空白 → 原文、不寫快取
  const blank = { targetLang: 'zh-TW', cues: [{ id: 1, text: 'fine' }, { id: 2, text: 'QZBLANK line' }] };
  const b = await s.post('/translate/subtitles', blank);
  assert.equal(b.status, 200, b.text);
  assert.deepEqual(b.json.cues, [{ id: 1, text: 'G:fine' }, { id: 2, text: 'QZBLANK line' }]);
  const n = s.google.calls.length;
  assert.equal((await s.post('/translate/subtitles', blank)).headers['x-cache'], 'MISS', '有一句空白：整段不寫快取');
  assert.ok(s.google.calls.length > n);
  // 交件／取件
  const sub = await s.post('/translate/subtitles/submit', { targetLang: 'zh-TW', cues: [{ id: 1, text: 'ticket' }] });
  let cues = sub.json.cues;
  if (sub.status === 202) {
    await until(async () => { const p = await s.post('/translate/subtitles/poll', { tickets: [sub.json.ticket] }); const x = p.json.results[0]; if (x.status === 'done') { cues = x.cues; return true; } return false; }, '取件');
  }
  assert.deepEqual(cues, [{ id: 1, text: 'G:ticket' }]);
  assert.equal(s.claudeTranslations().length, 0);
  assert.equal(s.completions().length, 0);
  assert.ok(s.srv.history.list().filter((h) => h.task === 'subtitles').every((h) => h.model === 'google'));
});

test('人名對照表：影片字幕選 Google → 回空表、不呼叫 claude、不寫快取；不合法的請求照舊 400', async (t) => {
  const s = await startServer(t, { settings: ALL_GOOGLE });
  const r = await s.post('/translate/glossary', { speakers: ['タロウ'], title: 'T', targetLang: 'zh-TW' });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json, { entries: [] });
  assert.equal(s.claudeTranslations().length, 0);
  assert.equal((await s.srv.cache.getStats()).files, 0);
  const bad = await s.post('/translate/glossary', { speakers: 'x' });
  assert.equal(bad.status, 400);
  assert.equal(s.google.calls.length, 0, '對照表不送 Google');
});

test('錯誤碼：Google 500 → 各功能 502 GOOGLE_UNAVAILABLE；429 → 503 GOOGLE_RATE_LIMITED；壞 JSON → 502 GOOGLE_BAD_RESPONSE；逾時 → 504 TIMEOUT；都沒有 claude、PLaMo 呼叫', async (t) => {
  const routes = [
    ['/translate/selection', { text: 'a' }],
    ['/translate/input', { text: 'a' }],
    ['/write', { action: 'translate', text: 'a' }],
    ['/translate/subtitles', { cues: [{ id: 1, text: 'a' }] }],
  ];
  for (const [mode, status, code] of [['500', 502, 'GOOGLE_UNAVAILABLE'], ['429', 503, 'GOOGLE_RATE_LIMITED'], ['bad', 502, 'GOOGLE_BAD_RESPONSE']]) {
    for (const [p, b] of routes) {
      // 每個功能各用一個伺服器：429 之後的冷卻不影響下一個
      const s = await startServer(t, { settings: ALL_GOOGLE });
      s.google.mode = mode;
      const r = await s.post(p, b);
      assert.deepEqual([r.status, r.json && r.json.error && r.json.error.code], [status, code], `${mode} ${p} ${r.text}`);
      assert.equal(s.claudeTranslations().length, 0, `${mode} ${p}`);
      assert.equal(s.completions().length, 0, `${mode} ${p}`);
    }
  }
  const s = await startServer(t, { settings: { ...ALL_GOOGLE, timeouts: { selection: 1, input: 1, write: 1, subtitles: 1 } } });
  s.google.mode = 'hang';
  for (const [p, b] of routes) {
    const t0 = Date.now();
    const r = await s.post(p, b);
    assert.deepEqual([r.status, r.json.error.code], [504, 'TIMEOUT'], p);
    assert.ok(Date.now() - t0 < 4000, `${p} ${Date.now() - t0}`);
  }
  assert.equal(s.claudeTranslations().length, 0);
});

test('Claude 隔離自檢不通過：選 Google 的反白、輸入框、影片字幕、寫作「翻譯」照常翻；寫作潤飾照舊 400（不送 claude）', async (t) => {
  const s = await startServer(t, { settings: ALL_GOOGLE, env: { FAKE_CLAUDE_INIT: 'exit' } });
  assert.equal(s.srv.getIsolation().ok, false);
  assert.equal((await s.post('/translate/selection', { text: 'a' })).status, 200);
  assert.equal((await s.post('/translate/input', { text: 'b' })).status, 200);
  assert.equal((await s.post('/translate/subtitles', { cues: [{ id: 1, text: 'c' }] })).status, 200);
  assert.equal((await s.post('/write', { action: 'translate', text: 'd' })).status, 200);
  assert.equal((await s.post('/write', { action: 'polish', text: 'd' })).status, 400);
});
