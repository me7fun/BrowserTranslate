'use strict';
// YouTube 聊天室翻譯的伺服器端（plans/yakuru-youtube-chat.md）
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const { createServer } = require('../server');
const { defaultConfig, deepMerge } = require('../config');
const { chatEngine, translateChat } = require('../chat');
const { PA_ENDPOINT } = require('../google-translate');

const FAKE = path.join(__dirname, '..', 'test-fixtures', 'fake-claude.js');
const TOKEN = 'ab'.repeat(32);
const BODY = { items: [{ id: '0', text: 'Hello there' }], targetLang: 'zh-TW' };

let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-chat-http-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });

function unitDeps(settings) {
  const calls = { google: 0, plamo: 0, claude: 0, cacheGet: 0, cacheSet: 0, history: 0, ended: 0 };
  return {
    calls,
    deps: {
      store: { get: () => settings },
      log: { info() {}, warn() {} },
      cache: { get: async () => { calls.cacheGet++; return null; }, set: async () => { calls.cacheSet++; } },
      history: { add: () => { calls.history++; } },
      runClaude: async () => { calls.claude++; throw new Error('不該呼叫 Claude'); },
      google: { translateBatch: async (texts) => { calls.google++; return texts.map((x) => `谷:${x}`); } },
      plamo: { begin: () => ({ translate: async (x) => { calls.plamo++; return { dst: `梅:${x}`, retried: false }; }, end() { calls.ended++; }, cancel() {}, promote() {} }) },
    },
  };
}
const withChat = (chat) => deepMerge(defaultConfig(), { models: { webpage: 'haiku' }, chat });
const without = () => { const c = defaultConfig(); delete c.chat; return c; };

test('chatEngine：只回 google 或 plamo；沒有設定、沒有區塊、Claude 模型、壞值一律 google', () => {
  assert.equal(chatEngine({ chat: { engine: 'plamo' } }), 'plamo');
  assert.equal(chatEngine({ chat: { engine: 'google' } }), 'google');
  for (const s of [undefined, null, {}, { chat: null }, { chat: 'plamo' }, { chat: {} }, { chat: { engine: 'claude' } },
    { chat: { engine: 'haiku' } }, { chat: { engine: 'opus' } }, { chat: { engine: 'PLAMO' } }, { chat: { engine: 1 } }, { models: { webpage: 'plamo' } }]) {
    assert.equal(chatEngine(s), 'google', JSON.stringify(s));
  }
});

test('translateChat：關著、沒有 chat 區塊、enabled 不是 true → 403 FEATURE_DISABLED，所有引擎 0 次', () => {
  for (const s of [withChat({ enabled: false }), without(), withChat({ enabled: 'true' }), withChat({ enabled: 1 })]) {
    const u = unitDeps(s);
    assert.throws(() => translateChat(BODY, u.deps), (e) => e.status === 403 && e.code === 'FEATURE_DISABLED');
    assert.deepEqual(u.calls, { google: 0, plamo: 0, claude: 0, cacheGet: 0, cacheSet: 0, history: 0, ended: 0 });
  }
});

test('translateChat：預設走 Google、選 plamo 走 PLaMo、壞的引擎值走 Google；網頁翻譯選 Claude 也不影響；不碰快取與歷史', async () => {
  for (const [engine, want, text] of [['google', 'google', '谷:Hello there'], ['plamo', 'plamo', '梅:Hello there'], ['haiku', 'google', '谷:Hello there']]) {
    const u = unitDeps(withChat({ enabled: true, engine }));
    const out = await translateChat(BODY, u.deps).promise;
    assert.deepEqual(out.items, [{ id: '0', text }], engine);
    assert.deepEqual(u.calls, { google: 0, plamo: 0, claude: 0, cacheGet: 0, cacheSet: 0, history: 0, ended: want === 'plamo' ? 1 : 0, [want]: 1 }, engine);
  }
});

test('translateChat：外面帶進來的 deps.engine（Claude 備援）蓋不過聊天室自己的引擎', async () => {
  const u = unitDeps(withChat({ enabled: true, engine: 'google' }));
  await translateChat(BODY, { ...u.deps, engine: 'haiku' }).promise;
  assert.equal(u.calls.google, 1);
  assert.equal(u.calls.claude, 0);
});

function request(port, { method = 'POST', p = '/translate/chat', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const h = { Host: `127.0.0.1:${port}`, 'X-Token': TOKEN, 'Content-Type': 'application/json', ...headers };
    for (const k of Object.keys(h)) if (h[k] === null) delete h[k];
    if (payload) h['Content-Length'] = payload.length;
    const req = http.request({ host: '127.0.0.1', port, method, path: p, agent: false, headers: h }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(Buffer.concat(chunks).toString('utf8')) }));
    });
    req.on('error', reject);
    req.end(payload || undefined);
  });
}

const filesUnder = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).length : 0);
const linesOf = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).length : 0);

async function startServer(t, edit = () => {}) {
  const dir = fs.mkdtempSync(path.join(root, 'srv-'));
  const configPath = path.join(dir, 'config.json');
  const cfg = deepMerge(defaultConfig(), { token: TOKEN, models: { webpage: 'haiku' }, claude: { command: process.execPath, argsPrefix: [FAKE] } });
  edit(cfg);
  fs.writeFileSync(configPath, JSON.stringify(cfg));
  const google = [];
  const fakeLog = path.join(dir, 'fake.log');
  const cacheDir = path.join(dir, 'cache');
  const srv = await createServer({
    configPath, cacheDir, settingsHtmlPath: path.join(dir, 'settings.html'), userscriptPath: path.join(dir, 'translate.user.js'),
    port: 0, log: { info() {}, warn() {} }, claudeCwd: path.join(dir, 'cwd'), warmPool: { disabled: true },
    childEnv: { FAKE_CLAUDE_LOG: fakeLog, FAKE_CLAUDE_VERSION: 'fake-1.0.0' },
    livePlamoAvailability: () => ({ serverPath: '', modelPath: '', serverFound: false, modelFound: false }),
    googleFetch: async (url, init) => {
      google.push(url);
      if (url === PA_ENDPOINT) return { status: 500, text: async () => 'oops' };
      const qs = new URLSearchParams(init.body).getAll('q');
      return { status: 200, text: async () => JSON.stringify(qs.map((q) => [`谷:${q}`, 'en'])) };
    },
  });
  t.after(() => srv.close());
  await srv.isolationReady;
  const base = linesOf(fakeLog);
  return { port: srv.port, google, claudeRuns: () => linesOf(fakeLog) - base, cacheFiles: () => filesUnder(cacheDir), post: (o) => request(srv.port, o) };
}

test('HTTP：升級前的設定檔（沒有 chat、網頁翻譯是 haiku）→ 補成開＋google；走 Google、假 Claude 0 次、不寫快取檔、不記歷史', async (t) => {
  const s = await startServer(t, (c) => { delete c.chat; });
  const got = await request(s.port, { method: 'GET', p: '/api/settings' });
  assert.deepEqual(got.json.settings.chat, { enabled: true, engine: 'google', display: 'follow' });
  for (let i = 0; i < 2; i++) {
    const r = await s.post({ body: BODY });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual(r.json, { items: [{ id: '0', text: '谷:Hello there' }] });
  }
  assert.ok(s.google.length >= 2, '沒有伺服器快取：第二次照樣問 Google');
  assert.equal(s.claudeRuns(), 0);
  assert.equal(s.cacheFiles(), 0);
  const st = await request(s.port, { method: 'GET', p: '/api/status' });
  assert.deepEqual(st.json.history, []);
});

test('HTTP：選 plamo 而本機沒有模型 → PLaMo 的錯誤，不會改走 Google 或 Claude；關著 → 403', async (t) => {
  const s = await startServer(t, (c) => { c.chat = { enabled: true, engine: 'plamo' }; });
  const r = await s.post({ body: BODY });
  assert.ok(r.status >= 500 && /^PLAMO_/.test(r.json.error.code), JSON.stringify(r.json));
  const put = await request(s.port, { method: 'PUT', p: '/api/settings', body: { chat: { enabled: false } } });
  assert.equal(put.status, 200, JSON.stringify(put.json));
  const off = await s.post({ body: BODY });
  assert.equal(off.status, 403);
  assert.equal(off.json.error.code, 'FEATURE_DISABLED');
  assert.equal(s.google.length, 0);
  assert.equal(s.claudeRuns(), 0);
});

test('HTTP：沒有或錯的通行碼 → 401；不是 JSON 內容型別 → 415；空內容 → 400；都不碰引擎', async (t) => {
  const s = await startServer(t);
  assert.equal((await s.post({ body: BODY, headers: { 'X-Token': null } })).status, 401);
  assert.equal((await s.post({ body: BODY, headers: { 'X-Token': 'x'.repeat(64) } })).status, 401);
  assert.equal((await s.post({ body: BODY, headers: { 'Content-Type': 'text/plain' } })).status, 415);
  assert.equal((await s.post({})).status, 400);
  assert.equal(s.google.length, 0);
});

test('HTTP：整句全大寫的留言照樣送 Google、回譯文', async (t) => {
  const s = await startServer(t);
  const r = await s.post({ body: { items: [{ id: '0', text: 'HELLO' }, { id: '1', text: 'THANKS' }], targetLang: 'zh-TW' } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(r.json, { items: [{ id: '0', text: '谷:HELLO' }, { id: '1', text: '谷:THANKS' }] });
  assert.ok(s.google.length >= 1);
});

const PHRASE_ITEMS = { items: [{ id: 'a', text: '  Me   Too. ' }, { id: 'b', text: 'Hello there' }, { id: 'c', text: 'I’m down!' }, { id: 'd', text: 'gg!!' }, { id: 'e', text: 'same…' }, { id: 'f', text: 'LOL！' }, { id: 'g', text: 'おつ。' }, { id: 'h', text: 'me too?' }], targetLang: 'zh-TW' };

test('translateChat：整句是常見聊天短句（zh-TW）→ 用固定譯文、驚嘆號留全形；google 與 plamo 都套，其他句子照引擎', async () => {
  for (const [engine, mark] of [['google', '谷'], ['plamo', '梅']]) {
    const u = unitDeps(withChat({ enabled: true, engine }));
    const out = await translateChat(PHRASE_ITEMS, u.deps).promise;
    assert.deepEqual(out.items, [
      { id: 'a', text: '我也是' }, { id: 'b', text: `${mark}:Hello there` }, { id: 'c', text: '算我一個！' }, { id: 'd', text: 'GG！！' },
      { id: 'e', text: '我也是' }, { id: 'f', text: '笑死！' }, { id: 'g', text: '辛苦啦' }, { id: 'h', text: `${mark}:me too?` },
    ], engine);
  }
});

test('translateChat 短句表：沒帶 targetLang 照預設 zh-TW 套用；其他目標語言不套；壞的請求照舊 400', async () => {
  const u = unitDeps(withChat({ enabled: true }));
  const items = [{ id: '0', text: 'me too' }];
  assert.deepEqual((await translateChat({ items }, u.deps).promise).items, [{ id: '0', text: '我也是' }]);
  for (const targetLang of ['ja', 'zh-CN']) {
    assert.deepEqual((await translateChat({ items, targetLang }, u.deps).promise).items, [{ id: '0', text: '谷:me too' }], targetLang);
  }
  for (const body of [null, {}, { items: 'me too' }, { items: [null] }, { items, targetLang: 'xx' }]) {
    assert.throws(() => translateChat(body, u.deps), (e) => e.status === 400, JSON.stringify(body));
  }
});

test('translateChat 短句表：引擎翻不出來的命中句拿掉 fallback；cancel、promote 照常轉給引擎', async () => {
  const seen = { cancel: 0, promote: 0 };
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const u = unitDeps(withChat({ enabled: true, engine: 'plamo' }));
  u.deps.plamo = { begin: () => ({ translate: async () => { await gate; throw Object.assign(new Error('bad'), { code: 'PLAMO_INVALID' }); }, end() {}, cancel() { seen.cancel++; }, promote() { seen.promote++; } }) };
  const job = translateChat({ items: [{ id: 1, text: 'me too' }, { id: 2, text: 'Hello there' }] }, u.deps);
  await new Promise((r) => setImmediate(r));
  assert.equal(job.promote(), true);
  release();
  assert.deepEqual((await job.promise).items, [{ id: 1, text: '我也是' }, { id: 2, text: 'Hello there', fallback: true }]);
  assert.equal(seen.promote, 1);
  const stopped = translateChat({ items: [{ id: 1, text: 'me too' }] }, u.deps);
  assert.equal(stopped.cancel(), true);
  await assert.rejects(stopped.promise);
});

test('translateChat 短句表：引擎是 plamo 而使用者對照表有同一原文 → 保留引擎結果；google 不看這張表', async () => {
  const items = [{ id: 'a', text: 'gg!!' }, { id: 'b', text: 'Me  Too.' }, { id: 'c', text: 'lol' }];
  for (const [engine, want] of [['plamo', ['梅:gg!!', '梅:Me  Too.', '笑死']], ['google', ['GG！！', '我也是', '笑死']]]) {
    const u = unitDeps(deepMerge(withChat({ enabled: true, engine }), { live: { plamoGlossary: [{ source: 'GG', target: '打得漂亮' }, { source: 'me too.', target: '俺也一樣' }] } }));
    const out = await translateChat({ items }, u.deps).promise;
    assert.deepEqual(out.items.map((it) => it.text), want, engine);
  }
});

test('聊天短句表：每一句腳本都送得出來、而且鍵已經是正規化後的樣子', () => {
  const { CHAT_PHRASES, normalizeChatPhrase } = require('../chat-phrases');
  const { chatTextPlan } = require('../userscript/translate.user.js');
  const keys = Object.keys(CHAT_PHRASES);
  assert.ok(keys.length >= 40, String(keys.length));
  for (const key of keys) {
    assert.deepEqual(chatTextPlan(key, 'zh-TW'), { text: key, tail: '' }, key);
    assert.equal(normalizeChatPhrase(key).key, key, key);
  }
});
