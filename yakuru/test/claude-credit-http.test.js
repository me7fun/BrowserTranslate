'use strict';
/* 伺服器接上 API 額度：路由權限、每個功能的計費來源、用完改月費、登入判斷、通知標頭、預熱池、關機存檔（plans/yakuru-api-credit.md）。
   只用假金鑰與注入的假加解密；外洩斷言只比布林，失敗訊息不印內容。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

const { createServer } = require('../server');
const { defaultConfig, deepMerge } = require('../config');
const { CREDIT_ERROR_MESSAGES, ISOLATION_FLAGS } = require('../claude');
const { PA_ENDPOINT } = require('../google-translate');

const fixture = (name) => path.join(__dirname, '..', 'test-fixtures', name);
const MARK = 'QZSECRET';
const LAST4 = 'wxyz';
const KEY = `sk-ant-api03-${MARK}-0000-${LAST4}`;
const NEW = { 'X-Imt-Script': '0.15.61' };
const OLD = { 'X-Imt-Script': '0.15.60' };
const CAPS = { ...NEW, 'X-Yakuru-Caps': 'credit-notice' };
const NOTICE = 'x-yakuru-notice';
const CREDIT = '/api/claude-credit';

let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-credit-http-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(cond, label, timeoutMs = 20000) {
  const end = Date.now() + timeoutMs;
  while (!(await cond())) {
    if (Date.now() > end) throw new Error(`等待逾時：${label}`);
    await sleep(25);
  }
}

function rawRequest(port, { method = 'GET', path: p = '/', headers = {}, body, raw, abortAfterMs } = {}) {
  return new Promise((resolve, reject) => {
    const payload = raw !== undefined ? Buffer.from(raw) : body === undefined ? null : Buffer.from(JSON.stringify(body));
    const h = { Host: `127.0.0.1:${port}`, ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': payload.length } : {}), ...headers };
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
    req.on('error', (e) => (abortAfterMs ? resolve(null) : reject(e)));
    req.end(payload || undefined);
    if (abortAfterMs) setTimeout(() => req.destroy(), abortAfterMs);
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

const flip = (s) => Buffer.from([...Buffer.from(s, 'utf8')].map((b) => b ^ 0x5a)).toString('base64');
const unflip = (s) => Buffer.from([...Buffer.from(s, 'base64')].map((b) => b ^ 0x5a)).toString('utf8');
const CRYPT = { encrypt: async (k) => flip(k), decrypt: async (c) => unflip(c) };

const googleFetch = async (url, init) => {
  if (url === PA_ENDPOINT) return { status: 500, text: async () => 'no' };
  return { status: 200, text: async () => JSON.stringify(new URLSearchParams(init.body).getAll('q').map((q) => [`G:${q}`, 'en'])) };
};
const IMG = fs.readFileSync(path.join(__dirname, 'fixtures', 'image-sample.png'));
let imageSeq = 0;
const fetchImage = async (url) => {
  const buffer = Buffer.concat([IMG, Buffer.from(`n${imageSeq += 1}`)]);
  return { buffer, mediaType: 'image/png', width: 1200, height: 800, bytes: buffer.length, host: new URL(url).hostname };
};
const speech = (label) => { const b = Buffer.alloc(16000, 1); b.write(`QZTEXT:${label}|`, 0, 'utf8'); return b.toString('base64'); };

const allText = [];
async function startServer(t, { auth = 'ok', keyResult = 'ok', env = {}, settings = {}, dir = fs.mkdtempSync(path.join(root, 'srv-')), warmPool = { disabled: true }, credit = {}, extra = {} } = {}) {
  const f = (name) => path.join(dir, name);
  const configPath = f('config.json');
  if (!fs.existsSync(configPath)) {
    fs.writeFileSync(configPath, JSON.stringify(deepMerge(defaultConfig(), {
      token: `QZTOKEN${crypto.randomBytes(24).toString('hex')}`, ticketMode: true, concurrency: 3, claude: { command: process.execPath, argsPrefix: [fixture('fake-claude.js')] }, ...settings,
    }), null, 2));
  }
  const { token } = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  fs.writeFileSync(f('translate.user.js'), '// ==UserScript==\n// @version 1.0.0\n// ==/UserScript==\n');
  fs.writeFileSync(f('auth.flag'), auth);
  fs.writeFileSync(f('key.flag'), keyResult);
  const logs = [];
  const srv = await createServer({
    configPath, cacheDir: f('cache'), settingsHtmlPath: f('settings.html'), userscriptPath: f('translate.user.js'),
    port: 0, log: { info: (m) => logs.push(String(m)), warn: (m) => logs.push(String(m)) }, claudeCwd: f('cwd'), killTree: fastKill,
    warmPool, googleFetch, fetchImage, submitGraceMs: 100,
    claudeCredit: { crypt: CRYPT, saveDelayMs: 5, ...credit },
    childEnv: {
      FAKE_CLAUDE_LOG: f('claude.log'), FAKE_CLAUDE_VERSION: 'fake-1.0.0', FAKE_CLAUDE_AUTH_FILE: f('auth.flag'), FAKE_CLAUDE_AUTH_LOG: f('auth.log'),
      FAKE_CLAUDE_KEY_RESULT_FILE: f('key.flag'), FAKE_CLAUDE_COST: '0.01', FAKE_CLAUDE_PLAN: 'max:max_20x', ...env,
    },
    liveWorkerCommand: () => ({ command: process.execPath, args: [fixture('fake-whisper.js')], checkExists: true }),
    liveLimits: { whisper: { shutdownGraceMs: 1000 } },
    livePlamoAvailability: () => ({ serverPath: 'QZS', modelPath: 'QZM', serverFound: false, modelFound: false }),
    ...extra,
  });
  t.after(() => srv.close());
  await srv.isolationReady;
  await srv.claudeReady;
  const rows = (name) => (fs.existsSync(f(name)) ? fs.readFileSync(f(name), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  const req = async (opts) => { const r = await rawRequest(srv.port, opts); if (r) allText.push(r.text, JSON.stringify(r.headers)); return r; };
  const page = (o = {}) => ({ 'Sec-Fetch-Site': 'same-origin', Origin: `http://127.0.0.1:${srv.port}`, ...o });
  const s = {
    srv, dir, token, logs, req, page, rows, stateFile: f('claude-credit.json'), configPath,
    setAuth: (v) => fs.writeFileSync(f('auth.flag'), v),
    setKeyResult: (v) => fs.writeFileSync(f('key.flag'), v),
    auth: (o = {}) => ({ 'X-Token': token, ...o }),
    post: (p, body, headers = NEW) => req({ method: 'POST', path: p, headers: { 'X-Token': token, ...headers }, body }),
    credit: (action, body = {}) => (action ? req({ method: 'POST', path: `${CREDIT}/${action}`, headers: page(), body }) : req({ path: CREDIT, headers: page() })),
    runs: () => rows('claude.log').filter((r) => ['json', 'work-title', 'work-terms', 'live'].includes(r.kind)),
  };
  s.turnOn = async () => {
    const k = await s.credit('key', { key: KEY });
    assert.equal(k.status, 200, `存金鑰 ${k.status}`);
    const e = await s.credit('enable', { confirmed: true });
    assert.equal(e.status, 200, `勾選 ${e.status}`);
  };
  return s;
}

const WEB = (text) => ({ items: [{ id: 'a', text }], targetLang: 'zh-TW' });
const keysOf = (rows) => rows.map((r) => r.apiKey);
const isBare = (r) => r.argv.includes('--bare');
const bareLogs = (s, word) => s.logs.filter((l) => l.includes('--bare 的隔離自檢') && l.includes(`自檢${word}`));
const bareChecks = (s) => s.rows('claude.log').filter((r) => isBare(r) && ['stream-json', 'pool-check'].includes(r.kind));

async function ticket(s, kind, body, headers) {
  const sub = await s.post(`/translate/${kind}/submit`, body, headers);
  if (sub.status !== 202) return sub.json;
  let got = null;
  await until(async () => {
    got = (await s.post(`/translate/${kind}/poll`, { tickets: [sub.json.ticket], waitMs: 300 }, headers)).json.results[0];
    return got.status !== 'pending';
  }, `${kind} 取件`);
  return got;
}

async function liveSession(s, headers) {
  const start = await s.post('/translate/live/start', { targetLang: 'zh-TW' }, headers);
  assert.equal(start.status, 200, start.text);
  const sessionId = start.json.sessionId;
  const poll = async () => (await s.post('/translate/live/poll', { sessionId, after: 0, waitMs: 0 }, headers)).json;
  await until(async () => ['ready', 'error'].includes((await poll()).state), '直播就緒');
  let seq = 0;
  const say = async (label, n) => {
    await s.post('/translate/live/chunk', { sessionId, seq: seq++, sampleRate: 16000, pcmBase64: speech(label) }, headers);
    await s.post('/translate/live/chunk', { sessionId, seq: seq++, sampleRate: 16000, pcmBase64: Buffer.alloc(16000).toString('base64') }, headers);
    let p = null;
    await until(async () => { p = await poll(); return p.items.length >= n; }, `直播第 ${n} 句`);
    return p.items[n - 1];
  };
  return { poll, say, stop: () => s.post('/translate/live/stop', { sessionId }, headers) };
}

test('路由權限：只有設定頁同源能讀寫；只帶通行碼、跨站、什麼都沒帶一律 403，而且什麼都沒改', async (t) => {
  const s = await startServer(t);
  const routes = [['GET', CREDIT], ...['key', 'clear', 'enable', 'disable', 'period'].map((a) => ['POST', `${CREDIT}/${a}`])];
  for (const [method, p] of routes) {
    for (const headers of [s.auth(), {}, s.auth({ 'Sec-Fetch-Site': 'cross-site', Origin: 'https://evil.example' }), { 'Sec-Fetch-Site': 'same-site' }]) {
      const r = await s.req({ method, path: p, headers, ...(method === 'POST' ? { body: { key: KEY, confirmed: true } } : {}) });
      assert.deepEqual([r.status, r.json.error.code], [403, 'FORBIDDEN'], `${method} ${p}`);
    }
  }
  assert.equal((await s.req({ method: 'POST', path: `${CREDIT}/key`, headers: s.page({ Host: `localhost:${s.srv.port}` }), body: { key: KEY } })).status, 403);
  assert.equal((await s.req({ method: 'PUT', path: CREDIT, headers: s.page(), body: {} })).status, 405);
  const v = await s.credit();
  assert.equal(v.status, 200);
  assert.deepEqual([v.json.hasKey, v.json.enabled], [false, false]);
  assert.equal(fs.existsSync(s.stateFile), false, '沒動過就不建狀態檔');
});

test('路由：存金鑰、勾選、填期別、取消、清除的回應；錯誤代碼與狀態碼；壞 JSON 與多餘欄位的錯誤不夾帶輸入', async (t) => {
  const s = await startServer(t);
  const noKey = await s.credit('enable', { confirmed: true });
  assert.deepEqual([noKey.status, noKey.json.error.code], [409, 'NO_KEY']);
  const k = await s.credit('key', { key: KEY });
  assert.deepEqual([k.status, k.json.hasKey, k.json.enabled, k.json.last4, k.json.planStatus, k.json.amountUsd], [200, true, false, LAST4, 'eligible', 200]);
  assert.deepEqual(Object.keys(k.json).sort(), ['amountSource', 'amountUsd', 'enabled', 'expiresOn', 'hasKey', 'last4', 'lastApiError', 'lastAutoOff', 'needsConfirm', 'periodStart', 'planStatus', 'remainingUsd', 'spent', 'usedUsd']);
  for (const body of [{}, { confirmed: false }, { confirmed: 'true' }]) {
    const r = await s.credit('enable', body);
    assert.deepEqual([r.status, r.json.error.code], [400, 'NOT_CONFIRMED']);
  }
  assert.equal((await s.credit('enable', { confirmed: true })).json.enabled, true);
  const p = await s.credit('period', { amountUsd: 50 });
  assert.deepEqual([p.status, p.json.amountUsd, p.json.amountSource, p.json.enabled], [200, 50, 'user', true]);
  const badPeriod = await s.credit('period', { amountUsd: -1 });
  assert.deepEqual([badPeriod.status, badPeriod.json.error.code], [400, 'INVALID_PERIOD']);
  assert.equal((await s.credit('disable')).json.enabled, false);
  const c = await s.credit('clear');
  assert.deepEqual([c.status, c.json.hasKey, c.json.last4], [200, false, null]);

  const post = (action, o) => s.req({ method: 'POST', path: `${CREDIT}/${action}`, headers: s.page(), ...o });
  const bad = [
    ['key', { raw: `{"key": ${KEY}}` }, 400, 'INVALID_JSON'],
    ['key', { raw: `${MARK}` }, 400, 'INVALID_JSON'],
    ['key', { body: null }, 400, 'INVALID_REQUEST'],
    ['key', { body: [KEY] }, 400, 'INVALID_REQUEST'],
    ['key', { body: { [KEY]: 1 } }, 400, 'INVALID_REQUEST'],
    ['key', { body: { key: KEY, extra: MARK } }, 400, 'INVALID_REQUEST'],
    ['key', { body: { key: `sk-ant-admin01-${MARK}-aaaaaaaa` } }, 400, 'INVALID_KEY'],
    ['key', { body: { key: 5 } }, 400, 'INVALID_KEY'],
    ['key', { headers: s.page({ 'Content-Type': 'text/plain' }), body: { key: KEY } }, 415, 'UNSUPPORTED_MEDIA_TYPE'],
    ['clear', { body: [MARK] }, 400, 'INVALID_REQUEST'],
    ['disable', { body: 'x' }, 400, 'INVALID_REQUEST'],
    ['enable', { body: null }, 400, 'INVALID_REQUEST'],
    ['period', { body: [] }, 400, 'INVALID_REQUEST'],
    ['period', { body: { [MARK]: 1 } }, 400, 'INVALID_PERIOD'],
  ];
  for (const [i, [action, o, status, code]] of bad.entries()) {
    const r = await post(action, o);
    assert.deepEqual([r.status, r.json.error.code], [status, code], `第 ${i} 個 ${action}`);
    assert.equal(r.text.includes(MARK), false, `第 ${i} 個 ${action} 夾帶輸入`);
  }
  assert.equal((await s.credit()).json.hasKey, false);
});

test('方案明確不符 → 409 不能勾；加密失敗 → 500，不存', async (t) => {
  const s = await startServer(t, { env: { FAKE_CLAUDE_PLAN: 'pro' } });
  await s.credit('key', { key: KEY });
  const r = await s.credit('enable', { confirmed: true });
  assert.deepEqual([r.status, r.json.error.code], [409, 'PLAN_NOT_ELIGIBLE']);
  const f = await startServer(t, { credit: { crypt: { ...CRYPT, encrypt: async () => { throw new Error(MARK); } } } });
  const e = await f.credit('key', { key: KEY });
  assert.deepEqual([e.status, e.json.error.code, e.text.includes(MARK)], [500, 'ENCRYPT_FAILED', false]);
  assert.equal(fs.existsSync(f.stateFile), false);
});

test('存檔與 quick 設定不能勾：不認得的鍵 400，勾選不變', async (t) => {
  const s = await startServer(t);
  await s.credit('key', { key: KEY });
  for (const body of [{ claudeCredit: { enabled: true } }, { credit: { enabled: true } }, { enabled: true }]) {
    for (const [method, p] of [['PUT', '/api/settings'], ['PATCH', '/api/settings/quick']]) {
      assert.equal((await s.req({ method, path: p, headers: s.auth(), body })).status, 400, `${method} ${Object.keys(body)[0]}`);
    }
  }
  await s.req({ method: 'PUT', path: '/api/settings', headers: s.auth(), body: { claude: { apiKey: KEY } } });
  assert.equal(fs.readFileSync(s.configPath, 'utf8').includes(MARK), false, 'claude 這一組不收，也不會寫進 config.json');
  assert.equal((await s.credit()).json.enabled, false);
});

test('每個功能：沒存過金鑰與沒勾不帶金鑰，勾了每一種都帶；自檢、版本、登入檢查從來不帶；費用累計', async (t) => {
  const s = await startServer(t, { env: { FAKE_CLAUDE_WORK: '某作品' } });
  const everything = async (tag) => {
    const from = s.runs().length;
    const oks = [
      await s.post('/translate/webpage', { ...WEB(`web ${tag}`), pageTitle: `某作品 第 ${tag} 話` }),
      await s.post('/translate/selection', { text: `sel ${tag}` }),
      await s.post('/translate/input', { text: `inp ${tag}` }),
      await s.post('/write', { text: `wr ${tag}`, action: 'polish' }),
      await s.post('/translate/subtitles', { cues: [{ id: '1', text: `sub ${tag}` }], targetLang: 'zh-TW' }),
      await s.post('/translate/glossary', { speakers: [`太郎${tag}`], title: 't', targetLang: 'zh-TW' }),
    ];
    for (const r of oks) assert.equal(r.status, 200, r.text);
    assert.equal((await ticket(s, 'image', { url: `https://example.com/${tag}.png`, targetLang: 'zh-TW' })).status, 'done');
    const live = await liveSession(s);
    assert.equal((await live.say(`直播${tag}`, 1)).dst, `譯:直播${tag}`);
    await live.stop();
    const got = {};
    for (const r of s.runs().slice(from)) (got[r.task || (r.kind === 'json' ? 'subtitles' : r.kind)] ||= []).push(r.apiKey);
    return got;
  };
  const names = ['glossary', 'image', 'input', 'live', 'selection', 'subtitles', 'webpage', 'work-title', 'write'];
  const check = (got, want, label) => {
    assert.deepEqual(Object.keys(got).filter((n) => n !== 'work-terms').sort(), names, label);
    for (const [n, list] of Object.entries(got)) assert.deepEqual([...new Set(list)], [want], `${label} ${n}`);
  };
  const before = await everything('1');
  check(before, false, '沒存過金鑰');
  assert.ok(before['work-terms'], '有上網查作品譯名');
  assert.equal(fs.existsSync(s.stateFile), false);
  await s.turnOn();
  fs.rmSync(path.join(s.dir, 'cache'), { recursive: true, force: true });
  const on = await everything('2');
  check(on, true, '勾著');
  assert.ok(on['work-terms'], '勾著時也上網查');
  const used = (await s.credit()).json.usedUsd;
  assert.ok(used > 0.08, `累計 ${used}`);
  await s.credit('disable');
  check(await everything('3'), false, '取消後');
  assert.equal((await s.credit()).json.usedUsd, used, '月費不計');
  await s.post('/api/claude/recheck', {});
  const checks = s.rows('claude.log').filter((r) => ['version', 'stream-json', 'pool-check'].includes(r.kind));
  assert.ok(checks.length >= 2);
  assert.deepEqual([...new Set(keysOf(checks))], [false]);
  assert.deepEqual([...new Set(keysOf(s.rows('auth.log')))], [false]);
});

test('登入檢查的環境：沒存過金鑰照舊；存過就和實際的月費呼叫一樣拿掉其他計費來源，清掉金鑰又恢復', async (t) => {
  const names = ['ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY'];
  const saved = names.map((n) => [n, process.env[n]]);
  t.after(() => { for (const [n, v] of saved) { if (v === undefined) delete process.env[n]; else process.env[n] = v; } });
  process.env.ANTHROPIC_AUTH_TOKEN = 'QZFAKETOKEN';
  process.env.ANTHROPIC_API_KEY = 'QZINHERITED';
  const s = await startServer(t);
  const last = () => s.rows('auth.log').at(-1);
  assert.deepEqual([last().authToken, last().apiKey], [true, false]);
  await s.credit('key', { key: KEY });
  await until(() => last().authToken === false, '存金鑰後重新確認登入');
  await s.credit('enable', { confirmed: true });
  await s.post('/api/claude/recheck', {});
  assert.deepEqual([last().authToken, last().apiKey], [false, false], '勾著時檢查的仍是月費登入，不帶金鑰');
  await s.credit('clear');
  await until(() => last().authToken === true, '清除後重新確認登入');
});

test('多批同時用完：各用月費重送一次、都成功、自動取消勾選、整體只通知一次', async (t) => {
  const s = await startServer(t, { keyResult: 'exhausted', env: { FAKE_CLAUDE_DELAY_MS: '600' } });
  await s.turnOn();
  const rs = await Promise.all(['a', 'b', 'c'].map((x) => s.post('/translate/webpage', WEB(`batch ${x}`), CAPS)));
  for (const [i, x] of ['a', 'b', 'c'].entries()) assert.deepEqual([rs[i].status, rs[i].json], [200, { items: [{ id: 'a', text: `譯:batch ${x}` }] }]);
  assert.deepEqual(keysOf(s.runs()).sort(), [false, false, false, true, true, true]);
  assert.deepEqual(rs.map((r) => r.headers[NOTICE]).filter(Boolean), ['credit-exhausted']);
  const v = (await s.credit()).json;
  assert.deepEqual([v.enabled, v.hasKey, v.lastAutoOff.reason], [false, true, 'credit-exhausted']);
  assert.equal((await s.post('/translate/webpage', WEB('after'), CAPS)).headers[NOTICE], undefined);
  assert.equal(s.runs().at(-1).apiKey, false);
});

test('401、429、逾時不取消勾選；訊息固定、不含 CLI 原文；設定頁讀得到最近一次錯誤代碼', async (t) => {
  const s = await startServer(t, { settings: { timeouts: { ...defaultConfig().timeouts, subtitles: 10 } } });
  await s.turnOn();
  for (const kind of ['auth', 'rate-limit']) {
    s.setKeyResult(kind);
    const r = await s.post('/translate/subtitles', { cues: [{ id: '1', text: kind }], targetLang: 'zh-TW' });
    assert.deepEqual([r.status, r.json.error.code, r.json.error.message], [502, 'CLAUDE_EXIT_ERROR', CREDIT_ERROR_MESSAGES[kind]]);
    const v = (await s.credit()).json;
    assert.deepEqual([v.enabled, v.lastApiError.code], [true, kind]);
  }
  assert.deepEqual(keysOf(s.runs()), [true, true], '沒有改月費重送');
  const h = await startServer(t, { env: { FAKE_CLAUDE_MODE: 'hang', FAKE_CLAUDE_MAX_LIFE_MS: '30000' }, settings: { timeouts: { ...defaultConfig().timeouts, subtitles: 10 } } });
  await h.turnOn();
  const r = await h.post('/translate/subtitles', { cues: [{ id: '1', text: 'x' }], targetLang: 'zh-TW' });
  assert.deepEqual([r.status, r.json.error.code], [504, 'TIMEOUT']);
  assert.equal((await h.credit()).json.enabled, true);
});

test('金鑰無效：失敗的那個回應就帶 credit-key-invalid，之後不再帶；沒帶 Caps 的不吃掉；仍勾著（plans/yakuru-api-credit.md）', async (t) => {
  const s = await startServer(t, { keyResult: 'auth' });
  await s.turnOn();
  assert.equal((await s.post('/translate/selection', { text: 'one' })).headers[NOTICE], undefined);
  const r = await s.post('/translate/selection', { text: 'two' }, CAPS);
  assert.deepEqual([r.status, r.headers[NOTICE]], [502, 'credit-key-invalid']);
  assert.equal((await s.post('/translate/selection', { text: 'three' }, CAPS)).headers[NOTICE], undefined);
  assert.equal((await s.credit()).json.enabled, true);
});

test('月費沒登入但勾著：每個功能都用 Claude（網頁不換成 Google、舊腳本也能用）；取消勾選就回到原本的備援', async (t) => {
  const s = await startServer(t, { auth: 'not-logged-in' });
  assert.equal((await s.post('/translate/webpage', WEB('before'))).json.fallback, 'google');
  await s.turnOn();
  const meta = async (q = '') => (await s.req({ path: `/api/settings${q}`, headers: s.auth() })).json.meta;
  assert.equal((await meta()).webpageEngine, defaultConfig().models.webpage);
  const checksBefore = s.rows('auth.log').length;
  await meta('?claude=fresh');
  const w = await s.post('/translate/webpage', WEB('on'));
  assert.deepEqual([w.status, w.json], [200, { items: [{ id: 'a', text: '譯:on' }] }]);
  assert.deepEqual((await s.post('/translate/webpage', WEB('old script'), OLD)).json, { items: [{ id: 'a', text: '譯:old script' }] });
  for (const [p, body] of [
    ['/translate/selection', { text: 'こんにちは' }], ['/translate/input', { text: 'こんにちは' }], ['/write', { text: 'x', action: 'polish' }],
    ['/translate/subtitles', { cues: [{ id: '1', text: 'あ' }], targetLang: 'zh-TW' }],
  ]) {
    const r = await s.post(p, body);
    assert.deepEqual([r.status, r.json.fallback], [200, undefined], p);
  }
  assert.equal((await s.post('/translate/glossary', { speakers: ['太郎'], title: 't', targetLang: 'zh-TW' })).json.entries.length, 1);
  const live = await liveSession(s);
  assert.equal((await live.say('直播', 1)).dst, '譯:直播');
  await live.stop();
  assert.ok(s.rows('auth.log').length - checksBefore <= 1, '?claude=fresh 不另外確認（最多只有存金鑰後那一次）');
  const st = (await s.req({ path: '/api/status', headers: s.auth() })).json.claude;
  assert.deepEqual([st.state, st.fallback.webpage], ['not-logged-in', null], '狀態照實是月費沒登入，但沒有換引擎');
  await s.credit('disable');
  assert.equal((await s.post('/translate/webpage', WEB('off'))).json.fallback, 'google');
  assert.equal((await s.post('/translate/selection', { text: 'さようなら' })).json.error.code, 'CLAUDE_NOT_LOGGED_IN');
});

test('勾著也要過隔離檢查：自檢不過照樣擋', async (t) => {
  const s = await startServer(t, { auth: 'not-logged-in', env: { FAKE_CLAUDE_INIT: '{"tools":["Read"]}' } });
  await s.turnOn();
  assert.equal((await s.post('/translate/selection', { text: 'こんにちは' })).json.error.code, 'ISOLATION_CHECK_FAILED');
  assert.equal(s.runs().length, 0);
});

for (const [label, auth] of [['一開始就沒登入', 'not-logged-in'], ['重送時才發現沒登入', 'ok']]) {
  test(`額度用完而月費沒登入（${label}）：網頁同一個請求走備援、反白回 CLAUDE_NOT_LOGGED_IN、狀態是沒登入`, async (t) => {
    const s = await startServer(t, { auth, keyResult: 'exhausted' });
    await s.turnOn();
    await sleep(300);
    s.setAuth('not-logged-in');
    const w = await s.post('/translate/webpage', WEB('used up'), CAPS);
    assert.deepEqual([w.status, w.json], [200, { items: [{ id: 'a', text: 'G:used up' }], fallback: 'google' }]);
    assert.equal(w.headers[NOTICE], 'credit-exhausted');
    assert.deepEqual(keysOf(s.runs()), [true, false]);
    assert.equal(s.srv.getClaudeState().state, 'not-logged-in');
    assert.equal((await s.credit()).json.enabled, false);
    const sel = await s.post('/translate/selection', { text: 'さようなら' });
    assert.deepEqual([sel.status, sel.json.error.code], [503, 'CLAUDE_NOT_LOGGED_IN']);
  });
}

test('通知標頭：沒帶 Caps、通行碼不對、非功能端點、已斷線都不會吃掉；錯誤回應也能帶；給一次就清掉', async (t) => {
  const hold = path.join(root, 'hold-notice');
  const s = await startServer(t, { keyResult: 'exhausted', env: { FAKE_CLAUDE_HOLD_FILE: hold } });
  fs.writeFileSync(hold, '');
  await s.turnOn();
  const none = async (label, p) => assert.equal((await p).headers[NOTICE], undefined, label);
  await none('用完的那個請求沒帶 Caps', s.post('/translate/webpage', WEB('x')));
  await none('別的 Caps', s.post('/translate/webpage', WEB('x'), { ...NEW, 'X-Yakuru-Caps': 'other' }));
  await none('沒有通行碼', s.req({ method: 'POST', path: '/translate/webpage', headers: CAPS, body: WEB('x') }));
  await none('設定 API', s.req({ path: '/api/status', headers: s.auth(CAPS) }));
  await none('設定頁的額度 API', s.req({ path: CREDIT, headers: s.page(CAPS) }));
  fs.rmSync(hold);
  const gone = s.req({ method: 'POST', path: '/translate/selection', headers: s.auth(CAPS), body: { text: '斷線' }, abortAfterMs: 1500 });
  await until(() => s.runs().some((r) => r.task === 'selection'), '反白開始');
  assert.equal(await gone, null);
  fs.writeFileSync(hold, '');
  await until(() => s.srv.queue.getStats().active === 0, '反白結束');
  await sleep(100);
  const bad = await s.post('/translate/webpage', { items: 'bad' }, { ...NEW, 'X-Yakuru-Caps': 'foo, Credit-Notice' });
  assert.deepEqual([bad.status, bad.headers[NOTICE]], [400, 'credit-exhausted']);
  await none('第二次', s.post('/translate/webpage', WEB('x'), CAPS));
});

test('剩不多的提醒走同一個標頭', async (t) => {
  const s = await startServer(t, { env: { FAKE_CLAUDE_COST: '0.95' } });
  await s.turnOn();
  await s.credit('period', { amountUsd: 1 });
  assert.equal((await s.post('/translate/webpage', WEB('low'), CAPS)).headers[NOTICE], 'credit-low');
  assert.equal((await s.credit()).json.remainingUsd, 0.05);
});

test('直播：暖機時就用完 → 自動改月費、整場照翻；沒有錯誤', async (t) => {
  const s = await startServer(t, { keyResult: 'exhausted' });
  await s.turnOn();
  const live = await liveSession(s);
  assert.equal((await live.say('一', 1)).dst, '譯:一');
  await live.stop();
  assert.deepEqual(keysOf(s.runs()), [true, false]);
  assert.equal((await s.credit()).json.enabled, false);
});

test('預熱池：存金鑰、勾選、取消、用完都收掉閒置行程；之後補的是新環境', async (t) => {
  const s = await startServer(t, { warmPool: {}, settings: { concurrency: 1 } });
  const pool = s.srv.warmPool;
  await until(() => pool.enabled(), '預熱池打開');
  const pooled = () => s.rows('claude.log').filter((r) => r.kind === 'pool-spawn');
  // --bare 自檢通過時會再收一次閒置行程，等它做完才看池子（plans/yakuru-api-credit.md「實作補充」）
  let passes = 0;
  const bareDone = () => until(() => bareLogs(s, '通過').length === passes + 1, '--bare 自檢').then(() => { passes += 1; });
  let n = 0;
  const translate = async () => {
    const from = pooled().length;
    assert.equal((await s.post('/translate/webpage', WEB(`pool ${n += 1}`))).status, 200);
    await until(() => pool.idleCount() === 1 && pooled().length >= from + 1, '補滿');
    await until(() => pooled().some((r) => r.pid === pool.idlePids()[0]), '補進來的行程有紀錄');
    return pooled().find((r) => r.pid === pool.idlePids()[0]).apiKey;
  };
  assert.equal(await translate(), false);
  await s.credit('key', { key: KEY });
  assert.deepEqual([pool.idleCount(), pool.enabled()], [0, true], '存金鑰');
  assert.equal(await translate(), false);
  await s.credit('enable', { confirmed: true });
  assert.equal(pool.idleCount(), 0, '勾選');
  await bareDone();
  assert.equal(await translate(), true);
  await s.credit('disable');
  assert.equal(pool.idleCount(), 0, '取消');
  assert.equal(await translate(), false);
  await s.credit('enable', { confirmed: true });
  await bareDone();
  assert.equal(await translate(), true);
  s.setKeyResult('exhausted');
  assert.equal(await translate(), false, '用完：帶金鑰的閒置行程收掉、補的是月費');
  assert.equal(s.runs().at(-1).apiKey, false);
});

test('重開伺服器：勾選、金鑰、已用都還在；關機時把還沒寫的用量寫完', async (t) => {
  const s = await startServer(t, { credit: { saveDelayMs: 60000 } });
  await s.turnOn();
  await s.post('/translate/webpage', WEB('cost'));
  assert.equal(JSON.parse(fs.readFileSync(s.stateFile, 'utf8')).usedUsd, 0, '還沒寫');
  await s.srv.close();
  assert.equal(JSON.parse(fs.readFileSync(s.stateFile, 'utf8')).usedUsd, 0.01);
  const again = await startServer(t, { dir: s.dir });
  const v = (await again.credit()).json;
  assert.deepEqual([v.enabled, v.hasKey, v.last4, v.usedUsd], [true, true, LAST4, 0.01]);
  await again.post('/translate/webpage', WEB('again'));
  assert.equal(again.runs().at(-1).apiKey, true);
});

test('關機時狀態檔寫不完：照樣在關機時限內結束', async (t) => {
  let stuck = false;
  const { writeJsonAtomic } = require('../config');
  const write = (...a) => (stuck ? new Promise(() => {}) : writeJsonAtomic(...a));
  const s = await startServer(t, { credit: { write, saveDelayMs: 60000 }, extra: { shutdownWaitMs: 1500 } });
  await s.turnOn();
  await s.post('/translate/webpage', WEB('cost'));
  stuck = true;
  const started = Date.now();
  await s.srv.close();
  assert.ok(Date.now() - started < 4000);
});

test('金鑰不外洩：設定、狀態、健康檢查、log 沒有金鑰也沒有末四碼；config.json、狀態檔、所有回應沒有完整金鑰', async (t) => {
  const s = await startServer(t);
  await s.turnOn();
  s.setKeyResult('auth');
  await s.post('/translate/subtitles', { cues: [{ id: '1', text: 'x' }], targetLang: 'zh-TW' });
  s.setKeyResult('exhausted');
  await s.post('/translate/webpage', WEB('y'));
  const quiet = [['log', s.logs.join('\n')]];
  for (const p of ['/api/settings', '/api/status', '/health']) quiet.push([p, (await s.req({ path: p, headers: s.auth() })).text]);
  for (const [what, text] of quiet) assert.deepEqual([text.includes(MARK), text.includes(LAST4)], [false, false], what);
  await s.srv.close();
  assert.equal(fs.readFileSync(s.configPath, 'utf8').includes(MARK), false, 'config.json');
  assert.equal(fs.readFileSync(s.stateFile, 'utf8').includes(MARK), false, '狀態檔');
  assert.equal(allText.join('\n').includes(MARK), false, '這個檔案裡所有測試收到的回應');
});

test('--bare：沒勾不驗；勾了才驗兩種輸入（不帶金鑰），通過後每次額度呼叫都帶、隔離旗標齊全；直播、上網查、月費不帶；重開也會驗', async (t) => {
  const s = await startServer(t, { env: { FAKE_CLAUDE_WORK: '某作品' } });
  await s.credit('key', { key: KEY });
  await s.post('/translate/selection', { text: 'sub' });
  assert.deepEqual([bareChecks(s).length, s.runs().some(isBare)], [0, false], '沒勾');
  await s.credit('enable', { confirmed: true });
  await until(() => bareLogs(s, '通過').length === 1, '通過');
  assert.deepEqual(bareChecks(s).map((r) => [r.kind, r.apiKey]), [['stream-json', false], ['pool-check', false]]);
  const from = s.runs().length;
  await s.post('/translate/webpage', { ...WEB('w'), pageTitle: '某作品 第 1 話' });
  await s.post('/translate/selection', { text: 'x' });
  assert.equal((await ticket(s, 'image', { url: 'https://example.com/bare.png', targetLang: 'zh-TW' })).status, 'done');
  const live = await liveSession(s);
  await live.say('直播', 1);
  await live.stop();
  await until(() => s.runs().some((r) => r.kind === 'work-terms'), '上網查');
  const rows = s.runs().slice(from);
  assert.equal(rows.every((r) => r.apiKey), true);
  for (const r of rows) assert.equal(isBare(r), !['live', 'work-terms'].includes(r.kind), r.task || r.kind);
  for (const r of rows.filter(isBare)) assert.equal(r.argv.join('\0').includes(ISOLATION_FLAGS.join('\0')), true);
  s.setKeyResult('exhausted');
  await s.post('/translate/selection', { text: 'gone' });
  assert.deepEqual(s.runs().slice(-2).map((r) => [r.apiKey, isBare(r)]), [[true, true], [false, false]]);
  await s.credit('enable', { confirmed: true });
  await until(() => bareLogs(s, '通過').length === 2, '再勾再驗');
  await s.srv.close();
  const again = await startServer(t, { dir: s.dir });
  await until(() => bareLogs(again, '通過').length === 1, '重開後驗');
});

for (const [label, env] of [['文字輸入', { FAKE_CLAUDE_BARE_INIT: '{"tools":["QZTOOL"]}' }], ['stream-json 輸入', { FAKE_CLAUDE_BARE_POOL_INIT: '{"tools":["QZTOOL"]}' }],
  ['舊版 CLI 不認得', { FAKE_CLAUDE_BARE_INIT: 'exit' }]]) {
  test(`--bare 自檢沒過（${label}）：不使用、翻譯照常、只記一行`, async (t) => {
    const s = await startServer(t, { env });
    await s.turnOn();
    await until(() => bareLogs(s, '不通過').length === 1, '不通過');
    assert.equal((await s.post('/translate/selection', { text: 'x' })).status, 200);
    assert.deepEqual(s.runs().map((r) => [r.apiKey, isBare(r)]), [[true, false]]);
    assert.equal(bareLogs(s, '通過').length, 0);
  });
}

test('--bare 自檢還沒驗完：翻譯不等它、照原本旗標；驗完才用；版本變更就先停用並重驗', async (t) => {
  const dir = fs.mkdtempSync(path.join(root, 'srv-'));
  const [hold, vfile] = ['hold.flag', 'version.txt'].map((n) => path.join(dir, n));
  fs.writeFileSync(vfile, '1.0.0');
  const s = await startServer(t, { dir, env: { FAKE_CLAUDE_BARE_HOLD_FILE: hold, FAKE_CLAUDE_VERSION_FILE: vfile }, extra: { versionTtlOkMs: 0, isolationTimeoutMs: 30000 } });
  await s.turnOn();
  await until(() => bareChecks(s).length === 1, '自檢開始');
  const last = async (text) => {
    assert.equal((await s.post('/translate/selection', { text })).status, 200);
    const r = s.runs().at(-1);
    return [r.apiKey, isBare(r)];
  };
  assert.deepEqual(await last('a'), [true, false], '還沒驗完');
  fs.writeFileSync(hold, '');
  await until(() => bareLogs(s, '通過').length === 1, '通過');
  assert.deepEqual(await last('b'), [true, true]);
  fs.rmSync(hold);
  fs.writeFileSync(vfile, '2.0.0');
  assert.deepEqual(await last('c'), [true, false], '版本變了：重驗完之前不用');
  fs.writeFileSync(hold, '');
  await until(() => bareLogs(s, '通過').length === 2, '重驗');
  assert.deepEqual(await last('d'), [true, true]);
});

test('--bare 自檢：過期的結果作廢；丟例外當沒過、訊息不進 log；關機後不再驗下一種', async (t) => {
  const claudeModule = require('../claude');
  const original = claudeModule.checkIsolation;
  const waiting = [];
  claudeModule.checkIsolation = (o) => (o.bare ? new Promise((resolve, reject) => { waiting.push({ o, resolve, reject }); }) : original(o));
  t.after(() => { claudeModule.checkIsolation = original; });
  const s = await startServer(t);
  await s.turnOn();
  await until(() => waiting.length === 1, '第一輪');
  await s.credit('disable');
  await s.credit('enable', { confirmed: true });
  await until(() => waiting.length === 2, '第二輪');
  waiting[0].resolve({ ok: true });
  await sleep(50);
  assert.equal(waiting.length, 2, '過期的那輪不往下驗');
  waiting[1].reject(new Error(MARK));
  await until(() => bareLogs(s, '不通過').length === 1, '不通過');
  assert.equal(s.logs.join('\n').includes(MARK), false);
  await s.post('/translate/selection', { text: 'x' });
  assert.deepEqual(s.runs().map(isBare), [false]);
  await s.credit('disable');
  await s.credit('enable', { confirmed: true });
  await until(() => waiting.length === 3, '第三輪');
  const closed = s.srv.close();
  waiting[2].resolve({ ok: true });
  await closed;
  assert.deepEqual([waiting.length, bareLogs(s, '通過').length], [3, 0]);
});

test('--bare 自檢通過時，預熱池裡沒帶 --bare 的閒置行程收掉；之後補的都帶', async (t) => {
  const dir = fs.mkdtempSync(path.join(root, 'srv-'));
  const hold = path.join(dir, 'hold.flag');
  const s = await startServer(t, { dir, warmPool: {}, settings: { concurrency: 1 }, env: { FAKE_CLAUDE_BARE_HOLD_FILE: hold }, extra: { isolationTimeoutMs: 30000 } });
  const pool = s.srv.warmPool;
  await until(() => pool.enabled(), '預熱池打開');
  await s.turnOn();
  const idleBare = async () => {
    let row;
    await until(() => { row = s.rows('claude.log').find((r) => r.kind === 'pool-spawn' && r.pid === pool.idlePids()[0]); return row; }, '補滿');
    return isBare(row);
  };
  await s.post('/translate/webpage', WEB('one'));
  assert.equal(await idleBare(), false);
  fs.writeFileSync(hold, '');
  await until(() => bareLogs(s, '通過').length === 1, '通過');
  assert.deepEqual([pool.idleCount(), pool.groupCount()], [0, 0]);
  await s.post('/translate/webpage', WEB('two'));
  assert.equal(isBare(s.runs().at(-1)), true);
  assert.equal(await idleBare(), true);
  assert.equal(pool.groupCount(), 1);
});

test('網頁翻譯同時多批：額度＋sonnet 先送一批建快取，回應開始才放行；反白不等（plans/yakuru-api-credit.md「實作補充」）', async (t) => {
  const hold = path.join(fs.mkdtempSync(path.join(root, 'gate-')), 'start');
  const s = await startServer(t, { env: { FAKE_CLAUDE_START_HOLD_FILE: hold }, settings: { concurrency: 4, models: { webpage: 'sonnet', selection: 'sonnet' } } });
  await s.turnOn();
  const web = ['a', 'b', 'c'].map((x) => s.post('/translate/webpage', WEB(`gate ${x}`)));
  const webRuns = () => s.runs().filter((r) => r.task === 'webpage').length;
  await until(() => webRuns() === 1, '第一批啟動');
  const sel = s.post('/translate/selection', { text: 'gate word', targetLang: 'zh-TW' });
  await until(() => s.runs().some((r) => r.task === 'selection'), '反白啟動');
  assert.equal(webRuns(), 1);
  fs.writeFileSync(hold, '1');
  for (const r of await Promise.all([...web, sel])) assert.equal(r.status, 200, r.text);
  assert.equal(webRuns(), 3);
});
