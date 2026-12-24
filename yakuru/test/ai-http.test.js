'use strict';
// GPT（codex）／Gemini（agy）接進伺服器（plans/yakuru-other-ai.md），經 HTTP 端點、用假的 CLI
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const { createServer } = require('../server');
const { defaultConfig, deepMerge } = require('../config');
const { ClaudeError } = require('../claude');
const { PA_ENDPOINT } = require('../google-translate');
const { useTempHome } = require('../test-fixtures/temp-home');

const FIX = path.join(__dirname, '..', 'test-fixtures');
const NEW = { 'X-Imt-Script': '0.15.79' };
const TOKEN = 't'.repeat(64);
const MARK = 'QZCLITEXT';
const MODELS = ['gpt-5.6-luna', 'gpt-6-astra'].map((slug) => ({ slug, use_responses_lite: true }));
const TASKS = ['webpage', 'selection', 'input', 'write', 'subtitles'];
const PLAIN = { general: { workTerms: false } };

let root;
let homeEnv;
test.before(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-ai-http-'));
  homeEnv = useTempHome(root);
});
test.after(async () => {
  for (let i = 0; ; i += 1) {
    try { fs.rmSync(root, { recursive: true, force: true }); return; } catch (e) { if (i >= 40) throw e; }
    await sleep(100);
  }
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(cond, label, timeoutMs = 15000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await cond();
    if (v) return v;
    if (Date.now() > end) throw new Error(`等待逾時：${label}`);
    await sleep(25);
  }
}

async function fastKill(child) {
  if (child.exitCode === null && child.signalCode === null) {
    const closed = new Promise((r) => { child.once('close', r); });
    child.kill();
    await Promise.race([closed, sleep(3000)]);
  }
  return { clean: true };
}

function request(port, { method = 'GET', path: p, headers = {}, body }) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const h = { Host: `127.0.0.1:${port}`, ...headers, ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': payload.length } : {}) };
    const req = http.request({ host: '127.0.0.1', port, method, path: p, agent: false, headers: h }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { text += c; });
      res.on('end', () => resolve({ status: res.statusCode, text, json: text ? JSON.parse(text) : null, headers: res.headers }));
    });
    req.on('error', reject);
    req.end(payload || undefined);
  });
}

const modelsFor = (m) => Object.fromEntries(TASKS.map((k) => [k, m]));
const gpt = (extra = {}) => deepMerge({ ...PLAIN, ai: { provider: 'gpt', accepted: { gpt: true } }, models: modelsFor('gpt-astra') }, extra);
const gemini = (extra = {}) => deepMerge({ ...PLAIN, ai: { provider: 'gemini', accepted: { gemini: true } }, models: modelsFor('gemini-helium') }, extra);

async function start(t, { settings = PLAIN, env = {}, dir = fs.mkdtempSync(path.join(root, 's-')), claude = false, plamo = false, missing = [], login = 'ok' } = {}) {
  const configPath = path.join(dir, 'config.json');
  const fake = (name) => (missing.includes(name) ? { command: path.join(dir, 'nope.cmd') } : { command: process.execPath, argsPrefix: [path.join(FIX, `fake-${name}.js`)] });
  if (!fs.existsSync(configPath)) {
    fs.mkdirSync(path.join(dir, 'home'));
    fs.writeFileSync(path.join(dir, 'home', 'models_cache.json'), JSON.stringify({ models: MODELS }));
    fs.writeFileSync(path.join(dir, 'login'), login);
    fs.writeFileSync(configPath, JSON.stringify(deepMerge(defaultConfig(), {
      token: TOKEN, ticketMode: true, claude: { command: process.execPath, argsPrefix: [path.join(FIX, 'fake-claude.js')] }, codex: fake('codex'), agy: fake('agy'), ...settings,
    })));
  }
  const file = (n) => path.join(dir, `${n}.log`);
  const google = [];
  const logs = [];
  const srv = await createServer({
    configPath, cacheDir: path.join(dir, 'cache'), settingsHtmlPath: path.join(dir, 'x.html'), userscriptPath: path.join(dir, 'x.js'), port: 0,
    log: { info: (m) => logs.push(String(m)), warn: (m) => logs.push(String(m)) }, killTree: fastKill, claudeCwd: path.join(dir, 'cwd'), warmPool: { disabled: true }, submitGraceMs: 50,
    ...(claude ? {} : { resolveCommand: () => { throw new ClaudeError('SPAWN_ERROR', 'x', { notFound: true }); } }),
    googleFetch: async (url, init) => {
      google.push(url);
      if (url === PA_ENDPOINT) return { status: 500, text: async () => 'no' };
      return { status: 200, text: async () => JSON.stringify(new URLSearchParams(init.body).getAll('q').map((q) => [`G:${q}`, 'en'])) };
    },
    livePlamoCommand: (c, port) => ({ command: process.execPath, args: [path.join(FIX, 'fake-llama-server.js'), '--host', '127.0.0.1', '--port', String(port)], checkExists: [] }),
    liveLimits: { plamo: { healthIntervalMs: 10 } },
    livePlamoAvailability: () => ({ serverPath: 'x', modelPath: 'x', serverFound: plamo, modelFound: plamo }),
    childEnv: {
      ...homeEnv, CODEX_HOME: path.join(dir, 'home'), FAKE_CODEX_LOG: file('codex'), FAKE_AGY_LOG: file('agy'), FAKE_CLAUDE_LOG: file('claude'), FAKE_CLAUDE_VERSION: 'fake-1.0.0',
      FAKE_CODEX_LOGIN_FILE: path.join(dir, 'login'), ...env,
    },
  });
  let closed = false;
  const close = () => { if (closed) return undefined; closed = true; return srv.close(); };
  t.after(close);
  await srv.aiReady;
  await srv.claudeReady;
  const rows = (n) => (fs.existsSync(file(n)) ? fs.readFileSync(file(n), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  const s = {
    srv, dir, logs, google, close, rows, configPath,
    runs: (n) => rows(n).filter((r) => r.prompt && (n !== 'agy' || r.agentFile)),
    agyChecks: () => rows('agy').filter((r) => r.prompt && !r.agentFile).length,
    post: (p, body, headers = NEW) => request(srv.port, { method: 'POST', path: p, headers: { 'X-Token': TOKEN, ...headers }, body }),
    get: (p) => request(srv.port, { path: p, headers: { 'X-Token': TOKEN } }),
    page: (method, p, body) => request(srv.port, { method, path: p, headers: { 'Sec-Fetch-Site': 'same-origin', Origin: `http://127.0.0.1:${srv.port}` }, body }),
    login: (v) => fs.writeFileSync(path.join(dir, 'login'), v),
  };
  s.call = (k) => s.post(CALLS[k][0], CALLS[k][1]);
  return s;
}

const CALLS = {
  webpage: ['/translate/webpage', { items: [{ id: 'a', text: 'Hello' }], targetLang: 'zh-TW' }, { items: [{ id: 'a', text: '譯:Hello' }] }],
  selection: ['/translate/selection', { text: 'こんにちは' }, { kind: 'text', translation: '譯:こんにちは' }],
  input: ['/translate/input', { text: '你好' }, { translation: '譯:你好', sameLang: false }],
  write: ['/write', { text: '你好', action: 'polish' }, { text: '譯:你好' }],
  subtitles: ['/translate/subtitles', { cues: [{ id: '1', text: 'あ' }], targetLang: 'zh-TW' }, null],
  glossary: ['/translate/glossary', { speakers: ['太郎'], title: 't', targetLang: 'zh-TW' }, { entries: [{ source: '太郎', target: '名太郎' }] }],
};
const IMAGE = ['/translate/image/submit', { url: 'https://example.com/a.png', targetLang: 'zh-TW' }];

for (const [name, cli, settings, model] of [['GPT', 'codex', gpt, 'gpt-astra'], ['Gemini', 'agy', gemini, 'gemini-helium']]) {
  test(`完全沒有 Claude：五個用途與人名對照表都用 ${name} 成功；圖片需要 Claude`, async (t) => {
    const s = await start(t, { settings: settings() });
    for (const [p, body, want] of Object.values(CALLS)) {
      const r = await s.post(p, body);
      assert.equal(r.status, 200, `${p} ${r.text}`);
      if (want) assert.deepEqual(r.json, want);
      else assert.deepEqual(r.json, { cues: [{ id: '1', text: '譯:あ' }], engine: model });
    }
    assert.equal(s.runs(cli).length, 6);
    assert.equal((await s.call('webpage')).headers['x-cache'], 'HIT');
    assert.equal(s.runs(cli).length, 6);
    const img = await s.post(...IMAGE);
    assert.deepEqual([img.status, img.json.error.code], [503, 'CLAUDE_NOT_FOUND']);
    assert.equal(s.google.length + s.rows('claude').length + s.rows(cli === 'agy' ? 'codex' : 'agy').length, 0);
    const st = (await s.get('/api/status')).json.ai;
    const own = { state: 'ok', reasonCode: null, loginMethod: cli === 'codex' ? 'chatgpt' : null, probing: false };
    const other = { state: null, reasonCode: null, loginMethod: null, probing: false };
    assert.deepEqual(st, {
      provider: cli === 'codex' ? 'gpt' : 'gemini', accepted: { gpt: cli === 'codex', gemini: cli === 'agy' },
      providers: { gpt: cli === 'codex' ? own : other, gemini: cli === 'agy' ? own : other }, fallback: Object.fromEntries(TASKS.map((k) => [k, null])),
    });
    const { settings: view, meta } = (await s.get('/api/settings')).json;
    assert.deepEqual([meta.webpageEngine, meta.ai], [model, st]);
    assert.deepEqual(meta.webpageModels, [...(cli === 'codex' ? ['gpt-luna', 'gpt-astra'] : ['gemini-helium', 'gemini-carbon', 'gemini-neon']), 'google']);
    assert.ok(!('codex' in view) && !('agy' in view));
    assert.equal((await s.get('/health')).json.ok, true);
  });
}

test('選 Claude：啟動、讀狀態、翻譯都不碰 codex／agy', async (t) => {
  const s = await start(t, { claude: true });
  const r = await s.call('webpage');
  assert.deepEqual(r.json, CALLS.webpage[2]);
  const v = await s.page('GET', '/api/ai');
  assert.deepEqual(v.json, {
    provider: 'claude', accepted: { gpt: false, gemini: false },
    providers: { gpt: { state: null, reasonCode: null, loginMethod: null, probing: false }, gemini: { state: null, reasonCode: null, loginMethod: null, probing: false } },
    models: { claude: ['opus', 'sonnet', 'haiku'], gpt: ['gpt-luna', 'gpt-astra'], gemini: ['gemini-helium', 'gemini-carbon', 'gemini-neon'] },
    tasks: Object.fromEntries(TASKS.map((k) => [k, { provider: 'claude', model: defaultConfig().models[k], disabled: false, reason: null }])),
  });
  assert.equal(s.rows('codex').length + s.rows('agy').length, 0);
});

test('/api/ai：只收設定頁；沒同意 → 409；重新檢查在同意前只看安裝與登入；同意後切換才自檢', async (t) => {
  const s = await start(t, { claude: true });
  assert.equal((await s.get('/api/ai')).status, 403, '帶通行碼也不行');
  assert.equal((await s.post('/api/ai/provider', { provider: 'gpt', accept: true })).status, 403);
  const no = await s.page('POST', '/api/ai/provider', { provider: 'gemini' });
  assert.deepEqual([no.status, no.json.error.code], [409, 'AI_NOT_ACCEPTED']);
  for (const body of [{ provider: 'x' }, { provider: 'gpt', accept: 1 }, { provider: 'gpt', other: 1 }, []]) assert.equal((await s.page('POST', '/api/ai/provider', body)).status, 400);
  assert.equal((await s.page('POST', '/api/ai/recheck', { provider: 'claude' })).status, 400);
  const checked = await s.page('POST', '/api/ai/recheck', { provider: 'gemini' });
  assert.equal(checked.json.providers.gemini.state, 'ok');
  assert.deepEqual(s.rows('agy').map((r) => r.argv[0]), ['models'], '同意前不跑自檢');

  const on = await s.page('POST', '/api/ai/provider', { provider: 'gemini', accept: true });
  assert.deepEqual([on.status, on.json.provider, on.json.accepted.gemini], [200, 'gemini', true]);
  assert.deepEqual(on.json.tasks.webpage, { provider: 'gemini', model: 'gemini-helium', disabled: false, reason: null });
  await until(() => s.agyChecks() === 2 && !s.srv.ai.view().providers.gemini.probing, '切換後自檢');
  assert.equal((await s.call('webpage')).json.items[0].text, '譯:Hello');
  assert.equal(s.runs('agy').length, 1);
  const quick = (webpageModel) => request(s.srv.port, { method: 'PATCH', path: '/api/settings/quick', headers: { 'X-Token': TOKEN }, body: { webpageModel } });
  assert.equal((await quick('haiku')).status, 400);
  assert.equal((await quick('gemini-carbon')).json.settings.models.webpage, 'gemini-carbon');

  const back = await s.page('POST', '/api/ai/provider', { provider: 'claude' });
  assert.equal(back.json.tasks.webpage.model, 'haiku');
  const again = await s.page('POST', '/api/ai/provider', { provider: 'gemini' });
  assert.equal(again.json.tasks.webpage.model, 'gemini-carbon', '同意過不用再同意，選過的模型還在');
});

test('設定檔組合不合而且沒同意：直接回錯誤，不啟動任何行程、不改用 Google', async (t) => {
  const s = await start(t, { settings: { ...PLAIN, ai: { provider: 'gpt', accepted: { gpt: false } }, models: modelsFor('gpt-astra') } });
  for (const [p, body] of Object.values(CALLS)) {
    const r = await s.post(p, body);
    assert.deepEqual([r.status, r.json.error], [503, { code: 'AI_DISABLED', message: '請到設定頁重新選擇 AI' }], p);
  }
  assert.equal((await s.post('/translate/selection/start', CALLS.selection[1])).json.error.code, 'AI_DISABLED');
  assert.equal((await s.post('/translate/webpage/submit', CALLS.webpage[1])).json.error.code, 'AI_DISABLED');
  assert.equal(s.google.length + s.rows('codex').length + s.rows('agy').length + s.rows('claude').length, 0);
  assert.deepEqual((await s.get('/api/settings')).json.meta.webpageModels, ['google']);
});

test('沒裝：網頁暫時改用 Google，其他回 AI_NOT_FOUND；有 Claude 也不送 Claude', async (t) => {
  const s = await start(t, { settings: gpt(), missing: ['codex'], claude: true });
  assert.equal(s.srv.ai.state('gpt'), 'missing');
  assert.deepEqual((await s.call('webpage')).json, { items: [{ id: 'a', text: 'G:Hello' }], fallback: 'google' });
  for (const k of ['selection', 'input', 'write', 'subtitles']) {
    const r = await s.call(k);
    assert.deepEqual([r.status, r.json.error.code], [503, 'AI_NOT_FOUND'], k);
  }
  assert.deepEqual((await s.call('glossary')).json, { entries: [] });
  assert.equal((await s.post(CALLS.input[0], CALLS.input[1], { 'X-Imt-Script': '0.15.60' })).json.error.code, 'ISOLATION_CHECK_FAILED');
  assert.equal(s.rows('claude').filter((r) => r.prompt).length, 0);
  const st = (await s.get('/api/status')).json;
  assert.equal(st.ai.fallback.webpage, 'google');
  assert.equal(st.claude.fallback.webpage, null);
});

test('沒登入、本機模型可用：反白、輸入框、字幕暫時改用 PLaMo；換成 Claude 後不再算「想用 PLaMo」', async (t) => {
  const s = await start(t, { settings: gpt(), claude: true, plamo: true, login: 'none' });
  const st = async () => (await s.get('/api/status')).json;
  assert.deepEqual((await st()).ai.fallback, { webpage: 'google', selection: 'plamo', input: 'plamo', write: null, subtitles: 'plamo' });
  const ja = '今日の天気';
  for (const [k, body] of [['selection', { text: ja }], ['input', { text: ja }], ['subtitles', { cues: [{ id: '1', text: ja }], targetLang: 'zh-TW' }]]) {
    const r = await s.post(CALLS[k][0], body);
    assert.deepEqual([r.status, r.json.fallback], [200, 'plamo'], r.text);
  }
  assert.ok((await st()).plamo.features.includes('selection'));
  await s.page('POST', '/api/ai/provider', { provider: 'claude' });
  assert.deepEqual((await st()).plamo.features, []);
  assert.equal(s.runs('codex').length + s.rows('claude').filter((r) => r.prompt).length, 0);
});

test('翻到一半才發現沒登入：同一個請求改走 Google；中途換成 Claude 也不會送去 Claude', async (t) => {
  const s = await start(t, { settings: gpt(), claude: true, env: { FAKE_CODEX_DELAY_MS: '600' } });
  s.login('none');
  const pending = s.call('webpage');
  await until(() => s.runs('codex').length === 1, 'codex 啟動');
  await s.page('POST', '/api/ai/provider', { provider: 'claude' });
  assert.deepEqual((await pending).json, { items: [{ id: 'a', text: 'G:Hello' }], fallback: 'google' });
  assert.equal(s.srv.ai.state('gpt'), 'not-logged-in');
  assert.equal(s.rows('claude').filter((r) => r.prompt).length, 0);
  assert.equal(s.srv.getClaudeState().state, 'ok', 'GPT 沒登入不影響 Claude 的狀態');
});

test('快照：排隊中換 AI，已經送出的請求照原本那家翻完', async (t) => {
  const s = await start(t, { settings: gpt({ concurrency: 1 }), claude: true, env: { FAKE_CODEX_DELAY_MS: '500' } });
  const first = s.call('input');
  await until(() => s.runs('codex').length === 1, '第一個開始');
  const queued = s.call('selection');
  await sleep(150);
  await s.page('POST', '/api/ai/provider', { provider: 'claude' });
  assert.equal((await first).status, 200);
  assert.equal((await queued).status, 200);
  assert.equal(s.runs('codex').length, 2);
  assert.equal(s.rows('claude').filter((r) => r.prompt).length, 0);
});

test('自檢不過、限流、不明失敗（含額度字樣）：不換引擎、不自動重送、不外洩原文', async (t) => {
  for (const [env, code, status] of [
    [{ FAKE_CODEX_CHECK: 'extra-tool' }, 'ISOLATION_CHECK_FAILED', 503], [{ FAKE_CODEX_MODE: 'unknown-failure' }, 'AI_FAILED', 502],
    [{ FAKE_CODEX_MODE: 'rate-limited' }, 'AI_RATE_LIMITED', 429], [{ FAKE_CODEX_MODE: 'tool' }, 'ISOLATION_CHECK_FAILED', 503],
  ]) {
    const s = await start(t, { settings: gpt(), env, claude: true });
    for (const k of ['webpage', 'selection', 'input', 'write', 'subtitles', 'glossary']) {
      const r = await s.call(k);
      assert.deepEqual([r.status, r.json.error.code], [status, code], `${k} ${JSON.stringify(env)}`);
      assert.ok(!r.text.includes(MARK));
    }
    assert.equal(s.runs('codex').length, env.FAKE_CODEX_CHECK ? 0 : env.FAKE_CODEX_MODE === 'rate-limited' ? 1 : 6);
    assert.equal(s.google.length + s.rows('claude').filter((r) => r.prompt).length, 0);
    assert.ok(!s.logs.join('\n').includes(MARK));
    if (env.FAKE_CODEX_CHECK) assert.deepEqual(s.srv.ai.view().providers.gpt, { state: 'unusable', reasonCode: 'TOOLS_NOT_EMPTY', loginMethod: 'chatgpt', probing: false });
    await s.close();
  }
});

test('全域 AGENTS.md 出現 → 下一次翻譯就擋；拿掉就恢復', async (t) => {
  const s = await start(t, { settings: gpt() });
  const file = path.join(s.dir, 'home', 'AGENTS.md');
  assert.equal((await s.call('input')).status, 200);
  fs.writeFileSync(file, MARK);
  const r = await s.call('selection');
  assert.deepEqual([r.status, r.json.error.code], [503, 'ISOLATION_CHECK_FAILED']);
  assert.ok(!r.text.includes(MARK));
  assert.deepEqual(s.srv.ai.view().providers.gpt, { state: 'unusable', reasonCode: 'USER_INSTRUCTIONS', loginMethod: 'chatgpt', probing: false });
  assert.equal(s.runs('codex').length, 1);
  fs.unlinkSync(file);
  assert.equal((await s.call('selection')).status, 200);
  assert.equal(s.srv.ai.state('gpt'), 'ok');
});

test('網頁：逐段顯示後冒出工具步驟 → 收回、終態錯誤、不寫快取；補標記那一次也一樣', async (t) => {
  const s = await start(t, { settings: gemini(), env: { FAKE_AGY_MODE: 'slow-text-then-tool' } });
  const sub = await s.post('/translate/webpage/submit', CALLS.webpage[1]);
  assert.equal(sub.status, 202, sub.text);
  let shown = 0;
  let last = null;
  let seen = 0;
  await until(async () => {
    [last] = (await s.post('/translate/webpage/poll', { tickets: [sub.json.ticket], waitMs: 200, seen: { [sub.json.ticket]: seen } })).json.results;
    if (last.partial) { seen = last.partial.version; shown = Math.max(shown, last.partial.items.length); }
    return last.status !== 'pending';
  }, '取件');
  assert.equal(shown, 1, '有逐段顯示');
  assert.deepEqual([last.status, last.error.code], ['error', 'ISOLATION_CHECK_FAILED']);
  assert.notEqual((await s.call('webpage')).headers['x-cache'], 'HIT');

  const start2 = await s.post('/translate/selection/start', CALLS.selection[1]);
  let sel = null;
  const texts = [];
  await until(async () => {
    sel = await s.post('/translate/selection/poll', { id: start2.json.id });
    if (sel.json.done === false) texts.push(sel.json.text);
    return sel.json.done !== false;
  }, '反白取件');
  assert.ok(texts.includes('譯:こんにちは'));
  assert.equal(sel.json.error.code, 'ISOLATION_CHECK_FAILED');
  await s.close();

  const r = await start(t, { settings: gemini(), env: { FAKE_AGY_MODE: 'tool-on-repair' } });
  const body = { items: [{ id: 'a', text: 'Plain' }, { id: 'b', text: '⟦1⟧x⟦/1⟧⟦2⟧y⟦/2⟧', marks: 2 }], targetLang: 'zh-TW' };
  const bad = await r.post('/translate/webpage', body);
  assert.deepEqual([bad.status, bad.json.error && bad.json.error.code], [503, 'ISOLATION_CHECK_FAILED'], bad.text);
  assert.equal(r.runs('agy').length, 2);
  assert.equal((await r.get('/api/status')).json.cache.files || 0, 0);
});

test('agy 自檢結果存檔：重啟不重跑；失敗不存；重啟補刪沒清掉的對話', async (t) => {
  const a = await start(t, { settings: gemini(), env: { FAKE_AGY_CLEAN: 'fail' } });
  assert.equal(a.agyChecks(), 2);
  assert.equal((await a.call('input')).status, 200);
  await a.close();
  const pending = path.join(a.dir, 'ai-data', 'agy', 'pending-conversations.json');
  const ids = () => JSON.parse(fs.readFileSync(pending, 'utf8')).ids;
  assert.equal(ids().length, 3);
  const b = await start(t, { dir: a.dir });
  await until(() => ids().length === 0, '補刪');
  assert.equal((await b.post('/translate/input', { text: '新的' })).status, 200);
  assert.equal(b.agyChecks(), 2, '重啟沒有重花額度');
  await b.close();

  const c = await start(t, { settings: gemini(), env: { FAKE_AGY_DENY: 'ignored' } });
  assert.equal(c.srv.ai.state('gemini'), 'unusable');
  assert.ok(['LEAKED', 'DENY_NOT_BLOCKED'].includes(c.srv.ai.view().providers.gemini.reasonCode));
  await c.close();
  const d = await start(t, { dir: c.dir });
  assert.equal(d.srv.ai.state('gemini'), 'ok');
  assert.equal(d.agyChecks(), 4);
});

test('一般設定的兩個路由不能換 AI 也不能代替同意；用 Claude 時不收別家的模型', async (t) => {
  const s = await start(t, { claude: true });
  const send = (method, p, body) => request(s.srv.port, { method, path: p, headers: { 'X-Token': TOKEN }, body });
  const before = (await s.page('GET', '/api/ai')).json;
  const sneaky = { ai: { provider: 'gpt', accepted: { gpt: true } } };
  await send('PUT', '/api/settings', sneaky);
  await send('PUT', '/api/settings', { ...(await s.get('/api/settings')).json.settings, ...sneaky });
  await send('PATCH', '/api/settings/quick', sneaky);
  assert.equal((await send('PUT', '/api/settings', { models: { webpage: 'gpt-astra' } })).status, 400);
  assert.equal((await send('PATCH', '/api/settings/quick', { webpageModel: 'gpt-astra' })).status, 400);
  assert.deepEqual((await s.page('GET', '/api/ai')).json, before);
  assert.equal(JSON.parse(fs.readFileSync(s.configPath, 'utf8')).ai.accepted.gpt, false);
  assert.equal((await s.call('webpage')).status, 200);
  assert.equal(s.rows('codex').length, 0);
});

test('字幕用 PLaMo 而所選的 AI 還沒同意：對照表回空表，不啟動任何行程', async (t) => {
  const s = await start(t, { settings: { ...PLAIN, ai: { provider: 'gpt', accepted: { gpt: false } }, models: { ...modelsFor('gpt-astra'), subtitles: 'plamo' } } });
  const r = await s.call('glossary');
  assert.deepEqual([r.status, r.json], [200, { entries: [] }]);
  assert.equal(s.rows('codex').length + s.rows('agy').length + s.rows('claude').length, 0);
});

test('字幕用 PLaMo：人名對照表用目前所選 AI 的預設模型', async (t) => {
  const s = await start(t, { settings: gemini({ models: { subtitles: 'plamo' } }) });
  assert.deepEqual((await s.call('glossary')).json, CALLS.glossary[2]);
  assert.equal(s.runs('agy').length, 1);
  assert.equal(s.runs('agy')[0].argv.includes('gemini-helium-low'), true);
});

test('作品譯名：GPT 自己上網查（只多開搜尋、另外自檢）；Gemini 只用已有的快取、不查', async (t) => {
  const web = { items: [{ id: 'a', text: 'MJ runs' }], targetLang: 'zh-TW', pageTitle: 'Some Show' };
  const on = { general: { workTerms: true } };
  const s = await start(t, { settings: gpt(on), claude: true, env: { FAKE_AI_WORK: 'Some Show' } });
  const r = await s.post('/translate/webpage', web);
  assert.equal(r.status, 200, r.text);
  const runs = s.runs('codex');
  assert.equal(runs.length, 3);
  const search = runs.filter((x) => x.argv.includes('web_search="live"'));
  assert.equal(search.length, 1);
  assert.equal(search[0].catalog.models[0].use_responses_lite, false);
  assert.ok(!search[0].prompt.includes('MJ runs'));
  assert.ok(runs[2].prompt.includes('<terms>') && runs[2].prompt.includes('小美'));
  assert.equal(s.rows('claude').filter((x) => x.prompt).length, 0);

  await s.page('POST', '/api/ai/provider', { provider: 'gemini', accept: true });
  await s.post('/translate/webpage', web);
  await s.post('/translate/webpage', { ...web, pageTitle: 'Never Seen' });
  const agy = s.runs('agy');
  assert.equal(agy.length, 2, '沒有另外的查詢');
  assert.ok(agy[0].prompt.includes('小美') && !agy[1].prompt.includes('<terms>'));
  assert.equal(s.runs('codex').length, 3);
  assert.equal(s.rows('claude').filter((x) => x.prompt).length, 0);
});
