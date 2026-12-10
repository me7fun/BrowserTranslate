'use strict';
// 交件／取件端點的 HTTP 測試：claude 指向假替身，用 FAKE_CLAUDE_HOLD_FILE 控制「還沒翻完」。
// 號碼牌相關的伺服器一律在測試設定裡明確設 ticketMode: true（預設關）。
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

let root;
const allServerLogs = [];
const allTokens = [];
const allTicketIds = new Set();
const allCueTexts = new Set();

test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'imt-lite-ticket-test-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });

async function until(cond, label, timeoutMs = 8000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    if (await cond()) return;
    if (Date.now() > end) throw new Error(`等待逾時：${label}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

let holdSeq = 0;
const holdPath = () => path.join(root, `hold-${process.pid}-${Date.now()}-${(holdSeq += 1)}`);

async function startServer(t, { env = {}, settings = {}, maxPending, ticketLimits, submitGraceMs, ticketMode = true } = {}) {
  const dir = fs.mkdtempSync(path.join(root, 'srv-'));
  const configPath = path.join(dir, 'config.json');
  const token = crypto.randomBytes(32).toString('hex');
  allTokens.push(token);
  const cfg = deepMerge(defaultConfig(), { token, ticketMode, claude: { command: process.execPath, argsPrefix: [FAKE] }, ...settings });
  fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2));
  const scriptPath = path.join(dir, 'translate.user.js');
  fs.writeFileSync(scriptPath, '// ==UserScript==\n// @version 1.0.0\n// ==/UserScript==\n');
  const logFile = path.join(dir, 'fake.log');
  const logs = [];
  allServerLogs.push(logs);
  const log = { info: (m) => logs.push(String(m)), warn: (m) => logs.push(String(m)) };
  const srv = await createServer({
    configPath, cacheDir: path.join(dir, 'cache'), settingsHtmlPath: path.join(dir, 'settings.html'), userscriptPath: scriptPath,
    port: 0, log, maxPending, ticketLimits, submitGraceMs, claudeCwd: path.join(dir, 'cwd'),
    childEnv: { FAKE_CLAUDE_LOG: logFile, FAKE_CLAUDE_VERSION: 'fake-1.0.0', ...env },
  });
  t.after(() => srv.close());
  await srv.isolationReady;
  const port = srv.port;
  const s = {
    srv, port, token, logs,
    launches: () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
      .filter((r) => r.kind === 'json'),
    raw: (opts) => rawRequest(port, opts),
    req: (opts) => rawRequest(port, opts).done,
    auth: (extra = {}) => ({ 'X-Token': token, ...extra }),
  };
  s.submit = (body, headers = s.auth()) => s.req({ method: 'POST', path: '/translate/subtitles/submit', headers, body });
  s.poll = (body, headers = s.auth()) => s.req({ method: 'POST', path: '/translate/subtitles/poll', headers, body });
  s.sync = (body) => s.req({ method: 'POST', path: '/translate/subtitles', headers: s.auth(), body });
  s.status = async () => (await s.req({ path: '/api/status', headers: s.auth() })).json;
  return s;
}

function rawRequest(port, { method = 'GET', path: p = '/', headers = {}, body } = {}) {
  const hdrs = { Host: `127.0.0.1:${port}`, ...headers };
  let payload = null;
  if (body !== undefined) {
    payload = Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    if (!Object.keys(hdrs).some((k) => k.toLowerCase() === 'content-type')) hdrs['Content-Type'] = 'application/json';
    hdrs['Content-Length'] = payload.length;
  }
  const req = http.request({ host: '127.0.0.1', port, method, path: p, headers: hdrs, agent: false });
  const done = new Promise((resolve, reject) => {
    req.on('response', (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json;
        try { json = JSON.parse(text); } catch { json = undefined; }
        if (json && typeof json.ticket === 'string') allTicketIds.add(json.ticket);
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
      res.on('error', reject);
    });
    req.on('error', reject);
  });
  req.on('error', () => {});
  if (payload) req.write(payload);
  req.end();
  return { req, done };
}

let cueSeq = 0;
// 每段用不同內文（不同快取鍵），並記下來檢查 log 不含字幕內文
function seg(label = 'セグメント') {
  cueSeq += 1;
  const text = `${label}${cueSeq}番`;
  allCueTexts.add(text);
  return { cues: [{ id: `c${cueSeq}`, text }], targetLang: 'zh-TW' };
}

const HEX24 = /^[0-9a-f]{24}$/;
const ticketOf = (r) => { assert.equal(r.status, 202, r.text); return r.json.ticket; };

// ---------------------------------------------------------------------------

test('總開關：ticketMode=false（預設）時兩個端點回 404，與不存在的網址相同（不看通行碼、不看方法）', async (t) => {
  const s = await startServer(t, { ticketMode: false });
  const nope = await s.req({ method: 'POST', path: '/nope', body: {} });
  for (const p of ['/translate/subtitles/submit', '/translate/subtitles/poll']) {
    for (const [method, headers] of [['POST', s.auth()], ['POST', {}], ['GET', s.auth()]]) {
      const r = await s.req({ method, path: p, headers, body: method === 'POST' ? seg() : undefined });
      assert.equal(r.status, 404, `${method} ${p}`);
      assert.deepEqual(r.json, nope.json);
    }
  }
  assert.equal(s.launches().length, 0);
  // 同步端點照常
  assert.equal((await s.sync(seg())).status, 200);
});

test('總開關：PUT /api/settings 即時切換，不用重啟（關 → 開 → 關）', async (t) => {
  const s = await startServer(t, { ticketMode: false });
  const put = (v) => s.req({ method: 'PUT', path: '/api/settings', headers: s.auth(), body: { ticketMode: v } });
  assert.equal((await s.submit(seg())).status, 404);
  const on = await put(true);
  assert.equal(on.status, 200, on.text);
  assert.equal(on.json.settings.ticketMode, true);
  const r = await s.submit(seg());
  assert.ok(r.status === 200 || r.status === 202, r.text);
  assert.equal((await s.poll({ tickets: ['0'.repeat(24)], waitMs: 0 })).status, 200);
  assert.equal((await put(false)).status, 200);
  assert.equal((await s.submit(seg())).status, 404);
  assert.equal((await s.poll({ tickets: ['0'.repeat(24)], waitMs: 0 })).status, 404);
  const bad = await put('yes');
  assert.equal(bad.status, 400);
  assert.deepEqual(bad.json.error.details.map((d) => d.path), ['ticketMode']);
});

test('安全：沒通行碼／錯通行碼 401、Host 不對 403、非 JSON 415；不加 CORS', async (t) => {
  const s = await startServer(t);
  for (const p of ['/translate/subtitles/submit', '/translate/subtitles/poll']) {
    const body = p.endsWith('submit') ? seg() : { tickets: ['0'.repeat(24)] };
    for (const headers of [{}, { 'X-Token': 'wrong' }, { 'Sec-Fetch-Site': 'same-origin', Origin: `http://127.0.0.1:${s.port}` }]) {
      const r = await s.req({ method: 'POST', path: p, headers, body });
      assert.equal(r.status, 401, `${p} ${JSON.stringify(headers)}`);
      assert.equal(r.json.error.code, 'UNAUTHORIZED');
    }
    for (const host of [`evil.com:${s.port}`, `localhost:${s.port}`]) {
      const r = await s.req({ method: 'POST', path: p, headers: s.auth({ Host: host }), body });
      assert.equal(r.status, 403);
    }
    const plain = await s.req({ method: 'POST', path: p, headers: s.auth({ 'Content-Type': 'text/plain' }), body: JSON.stringify(body) });
    assert.equal(plain.status, 415);
    const ok = await s.req({ method: 'POST', path: p, headers: s.auth(), body });
    assert.equal(ok.headers['access-control-allow-origin'], undefined);
    assert.equal(ok.headers['cache-control'], 'no-store');
    const get = await s.req({ path: p, headers: s.auth() });
    assert.equal(get.status, 405);
  }
  // 假 claude 啟動時才寫紀錄：整套平行跑、機器忙時會晚一點，等它出現再確認只有一筆
  await until(() => s.launches().length >= 1, '通過檢查的那一筆啟動翻譯');
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(s.launches().length, 1, '只有通過檢查的那一筆交件啟動翻譯');
});

test('交件：快取命中 → 200 done＋X-Cache: HIT，不啟動 claude、不發號碼牌', async (t) => {
  const s = await startServer(t, { submitGraceMs: 3000 }); // Windows 平行跑測試時讀快取可能超過 100ms
  const body = seg();
  const first = await s.sync(body);
  assert.equal(first.status, 200);
  const r = await s.submit({ ...body, urgent: false, drop: [] });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.headers['x-cache'], 'HIT');
  assert.deepEqual(r.json, { status: 'done', cues: first.json.cues });
  assert.equal(s.launches().length, 1);
  assert.ok(s.logs.some((l) => /交件 result=done cached=true urgent=false held=0/.test(l)), s.logs.join('\n'));
});

test('交件未命中 → 202＋號碼牌；取件等到結果被叫醒、等滿 waitMs 回 pending、重領同一份、unknown', async (t) => {
  const hold = holdPath();
  const s = await startServer(t, { env: { FAKE_CLAUDE_HOLD_FILE: hold } });
  const body = seg();
  const r = await s.submit(body);
  assert.equal(r.status, 202, r.text);
  assert.equal(r.json.status, 'pending');
  assert.match(r.json.ticket, HEX24);
  assert.equal(r.json.pollWaitMs, 1000);
  assert.deepEqual(Object.keys(r.json).sort(), ['pollWaitMs', 'status', 'ticket']);
  const id = r.json.ticket;
  await until(() => s.launches().length === 1, 'claude 開始執行');

  // 等滿 waitMs
  const t0 = Date.now();
  const p1 = await s.poll({ tickets: [id], waitMs: 300 });
  assert.ok(Date.now() - t0 >= 250, '至少等了接近 waitMs');
  assert.deepEqual(p1.json, { results: [{ ticket: id, status: 'pending' }] });

  // 等到結果被叫醒
  const t1 = Date.now();
  const waiting = s.poll({ tickets: [id], waitMs: 3000 });
  setTimeout(() => fs.writeFileSync(hold, ''), 200);
  const p2 = await waiting;
  const elapsed = Date.now() - t1;
  assert.equal(p2.status, 200, p2.text);
  assert.equal(p2.json.results[0].status, 'done');
  assert.equal(p2.json.results[0].cached, false);
  assert.deepEqual(p2.json.results[0].cues, [{ id: body.cues[0].id, text: `譯:${body.cues[0].text}` }]);
  assert.ok(elapsed < 2500, `結果一出來就回（${elapsed}ms），不必等滿 3000`);

  // 重領同一份；與不認得的一起問 → 順序同請求、立刻回
  const p3 = await s.poll({ tickets: ['e'.repeat(24), id, id], waitMs: 3000 });
  assert.deepEqual(p3.json.results, [{ ticket: 'e'.repeat(24), status: 'unknown' }, p2.json.results[0], p2.json.results[0]]);
  const p4 = await s.poll({ tickets: [id] });
  assert.deepEqual(p4.json.results, [p2.json.results[0]]);
  assert.ok(s.logs.some((l) => /交件 result=pending cached=- urgent=false held=1/.test(l)), s.logs.join('\n'));
  assert.ok(s.logs.some((l) => /取件 tickets=1 done=1 error=0 pending=0 unknown=0 held=1/.test(l)), s.logs.join('\n'));
});

test('並行證據：連續交件兩段 → 兩個 claude 同時在跑（log 出現 active=2）', async (t) => {
  const hold = holdPath();
  const s = await startServer(t, { env: { FAKE_CLAUDE_HOLD_FILE: hold } });
  const a = ticketOf(await s.submit(seg()));
  const b = ticketOf(await s.submit(seg()));
  await until(() => s.launches().length === 2, '兩個假 claude 都被啟動');
  assert.deepEqual((await s.status()).queue, { active: 2, pending: 0, maxConcurrency: 4 });
  assert.ok(s.logs.some((l) => /翻譯開始 task=subtitles .* active=2 pending=0/.test(l)), s.logs.join('\n'));
  fs.writeFileSync(hold, '');
  await until(async () => (await s.poll({ tickets: [a, b], waitMs: 0 })).json.results.every((x) => x.status === 'done'), '兩段都完成');
});

test('交件當場失敗 → 與同步端點相同的狀態碼與代碼（隔離自檢不通過 503）', async (t) => {
  const s = await startServer(t, { env: { FAKE_CLAUDE_INIT: JSON.stringify({ tools: ['Bash'] }) } });
  const body = seg();
  const sync = await s.sync(body);
  const sub = await s.submit(body);
  assert.equal(sync.status, 503);
  assert.equal(sub.status, sync.status);
  assert.deepEqual(sub.json, sync.json);
  assert.equal(sub.json.error.code, 'ISOLATION_CHECK_FAILED');
  // 交件內容不合法 → 與同步端點相同的 400／413
  for (const bad of [{ cues: 'x' }, { cues: [{ id: '1' }] }, { cues: Array.from({ length: 601 }, (_, i) => ({ id: String(i), text: 'a' })) }]) {
    const a = await s.sync(bad);
    const b = await s.submit(bad);
    assert.equal(b.status, a.status, JSON.stringify(bad).slice(0, 60));
    assert.deepEqual(b.json, a.json);
  }
});

test('交件當場失敗：佇列滿 → 503 QUEUE_FULL（與同步端點相同）', async (t) => {
  const hold = holdPath();
  const s = await startServer(t, { env: { FAKE_CLAUDE_HOLD_FILE: hold }, settings: { concurrency: 1 }, maxPending: 1 });
  ticketOf(await s.submit(seg()));
  await until(() => s.launches().length === 1, '第一段執行中');
  ticketOf(await s.submit(seg()));
  await until(async () => (await s.status()).queue.pending === 1, '第二段排隊中');
  const sync = await s.sync(seg());
  const sub = await s.submit(seg());
  assert.equal(sync.status, 503);
  assert.equal(sync.json.error.code, 'QUEUE_FULL');
  assert.equal(sub.status, 503);
  assert.deepEqual(sub.json, sync.json);
  fs.writeFileSync(hold, '');
});

test('號碼牌的錯誤 → 取件回 error，httpStatus／code 與同步端點相同（逾時 504）', async (t) => {
  const s = await startServer(t, { env: { FAKE_CLAUDE_MODE: 'hang' }, settings: { timeouts: { subtitles: 1 } } });
  const body = seg();
  const id = ticketOf(await s.submit(body));
  let res;
  await until(async () => {
    res = (await s.poll({ tickets: [id], waitMs: 3000 })).json.results[0];
    return res.status !== 'pending';
  }, '號碼牌有結果', 15000);
  const sync = await s.sync(seg());
  assert.equal(sync.status, 504);
  assert.equal(res.status, 'error');
  assert.equal(res.httpStatus, sync.status);
  assert.equal(res.error.code, sync.json.error.code);
  assert.equal(typeof res.error.message, 'string');
  assert.deepEqual(Object.keys(res).sort(), ['error', 'httpStatus', 'status', 'ticket']);
});

test('drop：取消排隊中的工作（假 claude 沒被啟動），之後回 unknown；交件也可帶 drop', async (t) => {
  const hold = holdPath();
  const s = await startServer(t, { env: { FAKE_CLAUDE_HOLD_FILE: hold }, settings: { concurrency: 1 } });
  const a = ticketOf(await s.submit(seg()));
  await until(() => s.launches().length === 1, 'A 執行中');
  const b = ticketOf(await s.submit(seg()));
  const c = ticketOf(await s.submit(seg()));
  await until(async () => (await s.status()).queue.pending === 2, 'B、C 排隊中'); // 202 不保證已排進佇列
  const p = await s.poll({ tickets: [a], waitMs: 0, drop: [b, 'd'.repeat(24)] });
  assert.equal(p.status, 200);
  assert.equal((await s.status()).queue.pending, 1, 'B 的排隊工作被取消');
  // 交件帶 drop
  const d = ticketOf(await s.submit({ ...seg(), drop: [c] }));
  await until(async () => (await s.status()).queue.pending === 1, 'C 被取消（同步）、D 排進來');
  fs.writeFileSync(hold, '');
  await until(async () => (await s.poll({ tickets: [d], waitMs: 1000 })).json.results[0].status === 'done', 'D 完成');
  assert.equal(s.launches().length, 2, '只有 A 與 D 啟動了 claude');
  const r = await s.poll({ tickets: [b, c], waitMs: 0 });
  assert.deepEqual(r.json.results.map((x) => x.status), ['unknown', 'unknown']);
  assert.ok(s.logs.some((l) => /翻譯取消/.test(l)));
});

test('urgent：取件帶 urgent 把排隊中的號碼牌升級（臨時多跑 1 個）；交件帶 urgent:true 直接插隊', async (t) => {
  const hold = holdPath();
  const s = await startServer(t, { env: { FAKE_CLAUDE_HOLD_FILE: hold }, settings: { concurrency: 1 } });
  ticketOf(await s.submit(seg('先跑')));
  await until(() => s.launches().length === 1, '第一段執行中');
  ticketOf(await s.submit(seg('排隊一')));
  const cBody = seg('要升級');
  const c = ticketOf(await s.submit(cBody));
  await until(async () => (await s.status()).queue.pending === 2, '兩段排隊中');
  await s.poll({ tickets: [c], urgent: [c], waitMs: 0 });
  await until(() => s.launches().length === 2, '升級的那段用臨時名額開始');
  assert.ok(s.launches()[1].prompt.includes(cBody.cues[0].text), '開始的是升級的那段，不是先排隊的');
  assert.deepEqual((await s.status()).queue, { active: 2, pending: 1, maxConcurrency: 1 });
  fs.writeFileSync(hold, '');
  await until(async () => (await s.status()).queue.active === 0, '全部跑完');

  // 交件 urgent:true：名額滿時仍立刻開始
  const hold2 = holdPath();
  const s2 = await startServer(t, { env: { FAKE_CLAUDE_HOLD_FILE: hold2 }, settings: { concurrency: 1 } });
  ticketOf(await s2.submit(seg('卡住')));
  await until(() => s2.launches().length === 1, '名額佔滿');
  ticketOf(await s2.submit(seg('一般')));
  await until(async () => (await s2.status()).queue.pending === 1, '一般工作排隊中');
  const jump = seg('跳轉目標');
  ticketOf(await s2.submit({ ...jump, urgent: true }));
  await until(() => s2.launches().length === 2, 'urgent 交件立刻開始');
  assert.ok(s2.launches()[1].prompt.includes(jump.cues[0].text));
  assert.ok(s2.logs.some((l) => /交件 result=pending cached=- urgent=true held=3/.test(l)), s2.logs.join('\n'));
  assert.ok(s2.logs.some((l) => /翻譯開始 task=subtitles .* active=2 pending=1/.test(l)));
  fs.writeFileSync(hold2, '');
});

test('欄位驗證：任何一項不合法 → 400 INVALID_REQUEST，而且同一筆請求裡合法的 drop 沒有被執行', async (t) => {
  const hold = holdPath();
  const s = await startServer(t, { env: { FAKE_CLAUDE_HOLD_FILE: hold }, settings: { concurrency: 1 } });
  const a = ticketOf(await s.submit(seg()));
  await until(() => s.launches().length === 1, 'A 執行中');
  const b = ticketOf(await s.submit(seg())); // 排隊中：被 drop 的話佇列會少一筆
  const ok = '0'.repeat(24);
  const many = (n) => Array.from({ length: n }, (_, i) => i.toString(16).padStart(24, '0'));
  const badPolls = [
    {}, { tickets: [] }, { tickets: ok }, { tickets: many(17) }, { tickets: ['xyz'] }, { tickets: ['A'.repeat(24)] },
    { tickets: [ok + '0'] }, { tickets: [123] }, { tickets: [null] },
    { tickets: [ok], waitMs: 3001 }, { tickets: [ok], waitMs: -1 }, { tickets: [ok], waitMs: 1.5 }, { tickets: [ok], waitMs: '1000' }, { tickets: [ok], waitMs: null },
    { tickets: [ok], drop: 'x' }, { tickets: [ok], drop: many(17) }, { tickets: [ok], drop: ['g'.repeat(24)] },
    { tickets: [ok], urgent: true }, { tickets: [ok], urgent: [b, 'nothex'] }, { tickets: [ok], urgent: many(17) },
    [ok], '"x"', 5, // 字串會原樣送出：'"x"' 是合法 JSON 的字串值
  ];
  for (const bad of badPolls) {
    // 物件形狀的請求都另外帶一個合法的 drop（除非該項本身就是在測 drop）
    const body = (bad && typeof bad === 'object' && !Array.isArray(bad)) ? { ...bad, drop: bad.drop ?? [b] } : bad;
    const r = await s.poll(body);
    assert.equal(r.status, 400, JSON.stringify(body).slice(0, 100));
    assert.equal(r.json.error.code, 'INVALID_REQUEST');
  }
  const badSubmits = [
    { ...seg(), urgent: 'yes', drop: [b] }, { ...seg(), urgent: 1, drop: [b] }, { ...seg(), urgent: null, drop: [b] },
    { ...seg(), drop: [b, 'bad'] }, { ...seg(), drop: 'x' }, { ...seg(), drop: [b, ...many(16)] },
    { cues: 'x', drop: [b] }, { cues: [{ id: '1', text: 'a' }], targetLang: 'fr', drop: [b] },
  ];
  for (const body of badSubmits) {
    const r = await s.submit(body);
    assert.equal(r.status, 400, JSON.stringify(body).slice(0, 100));
    assert.equal(r.json.error.code, 'INVALID_REQUEST');
  }
  const empty = await s.req({ method: 'POST', path: '/translate/subtitles/poll', headers: s.auth({ 'Content-Type': 'application/json' }) });
  assert.equal(empty.status, 400);
  const nonJson = await s.req({ method: 'POST', path: '/translate/subtitles/submit', headers: s.auth(), body: '{oops' });
  assert.equal(nonJson.json.error.code, 'INVALID_JSON');
  assert.equal((await s.status()).queue.pending, 1, 'B 沒有被 drop');
  assert.equal(s.launches().length, 1, '沒有啟動新的翻譯');
  const r = await s.poll({ tickets: [a, b], waitMs: 0 });
  assert.deepEqual(r.json.results.map((x) => x.status), ['pending', 'pending']);
  // 上限本身合法：16 個；waitMs 0 與 3000
  assert.equal((await s.poll({ tickets: many(16), drop: many(16), urgent: many(16), waitMs: 0 })).status, 200);
  assert.equal((await s.poll({ tickets: [b], waitMs: 0 })).json.results[0].status, 'pending');
  fs.writeFileSync(hold, '');
});

test('號碼牌表滿載、佇列還有空位 → 交件 503 QUEUE_FULL，不啟動翻譯、不建新的共用工作', async (t) => {
  const hold = holdPath();
  const s = await startServer(t, { env: { FAKE_CLAUDE_HOLD_FILE: hold }, ticketLimits: { maxTickets: 1 } });
  const a = ticketOf(await s.submit(seg()));
  await until(() => s.launches().length === 1, 'A 執行中');
  const full = await s.submit(seg());
  assert.equal(full.status, 503, full.text);
  assert.equal(full.json.error.code, 'QUEUE_FULL');
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(s.launches().length, 1, '沒有啟動翻譯');
  assert.deepEqual((await s.status()).queue, { active: 1, pending: 0, maxConcurrency: 4 }, '佇列有空位卻沒收新工作');
  assert.ok(s.logs.some((l) => /交件 result=full held=1/.test(l)), s.logs.join('\n'));
  assert.equal(s.logs.filter((l) => /翻譯開始|翻譯共用進行中工作|翻譯命中快取/.test(l)).length, 1);
  // 已結束而且領過的可以被淘汰，之後就有位置（淘汰發生在真的發號碼牌時：先擋住假替身，確保回 202）
  fs.writeFileSync(hold, '');
  await until(async () => (await s.poll({ tickets: [a], waitMs: 1000 })).json.results[0].status === 'done', 'A 完成並被領走');
  fs.rmSync(hold);
  ticketOf(await s.submit(seg()));
  assert.equal((await s.poll({ tickets: [a], waitMs: 0 })).json.results[0].status, 'unknown', 'A 被淘汰');
  fs.writeFileSync(hold, '');
});

test('號碼牌表滿載、交件當場有結果（200，不發號碼牌）→ 不淘汰已結束沒領過的號碼牌', async (t) => {
  const hold = holdPath();
  const s = await startServer(t, { env: { FAKE_CLAUDE_HOLD_FILE: hold }, ticketLimits: { maxTickets: 1 }, submitGraceMs: 1500 });
  const body = seg();
  const a = ticketOf(await s.submit(body)); // 假替身擋住：等滿 grace 回 202
  fs.writeFileSync(hold, '');
  // A 還在等時表滿回 503；A 結束後同一段命中快取（或快取還沒寫好時重翻、grace 內完成）→ 200
  let r;
  await until(async () => (r = await s.submit(body)).status === 200, '交件當場有結果');
  assert.equal(r.json.status, 'done');
  const p = await s.poll({ tickets: [a], waitMs: 0 });
  assert.equal(p.json.results[0].status, 'done', 'A 沒被淘汰，仍領得到');
});

test('交件斷線（發號碼牌之前）→ 取消排隊中的工作、還回保留的位置', async (t) => {
  const hold = holdPath();
  const s = await startServer(t, { env: { FAKE_CLAUDE_HOLD_FILE: hold }, settings: { concurrency: 1 }, ticketLimits: { maxTickets: 2 }, submitGraceMs: 1500 });
  ticketOf(await s.submit(seg())); // 用掉 1 個位置
  await until(() => s.launches().length === 1, '第一段執行中');
  const gone = s.raw({ method: 'POST', path: '/translate/subtitles/submit', headers: s.auth(), body: seg() });
  gone.done.catch(() => {});
  await until(async () => (await s.status()).queue.pending === 1, '第二段排隊中（還在等 grace）');
  gone.req.destroy();
  await until(async () => (await s.status()).queue.pending === 0, '斷線後取消排隊中的工作');
  // 位置已還回：還能再交一段（maxTickets=2：第一段＋這一段）
  const again = await s.submit(seg());
  assert.equal(again.status, 202, again.text);
  fs.writeFileSync(hold, '');
  await until(async () => (await s.status()).queue.active === 0, '跑完');
  assert.equal(s.launches().length, 2, '斷線的那段沒有啟動 claude');
});

test('等待中的取件被客戶端中止、之後結果才完成 → 不算已被領過：表滿時不先淘汰它，重領拿得到', async (t) => {
  const hold = holdPath();
  const s = await startServer(t, { env: { FAKE_CLAUDE_HOLD_FILE: hold }, ticketLimits: { maxTickets: 2 } });
  // B 先結束、一直沒人領（兩張都沒領過時，B 比較舊，應該先被淘汰）
  const b = ticketOf(await s.submit(seg()));
  await until(() => s.launches().length === 1, 'B 執行中');
  fs.writeFileSync(hold, '');
  await until(async () => (await s.status()).queue.active === 0, 'B 結束');
  fs.rmSync(hold);
  const a = ticketOf(await s.submit(seg()));
  await until(() => s.launches().length === 2, 'A 執行中');
  const gone = s.raw({ method: 'POST', path: '/translate/subtitles/poll', headers: s.auth(), body: { tickets: [a], waitMs: 3000 } });
  gone.done.catch(() => {});
  await new Promise((r) => setTimeout(r, 150)); // 讓取件進入等待
  gone.req.destroy(); // 客戶端在結果出來前中止
  await new Promise((r) => setTimeout(r, 150)); // 讓伺服器處理斷線
  fs.writeFileSync(hold, '');
  await until(async () => (await s.status()).queue.active === 0, 'A 結束（沒有人領）');
  // 交第三段：表滿（A、B）→ 發號碼牌時淘汰一張（先擋住假替身，確保回 202 真的發號碼牌）
  fs.rmSync(hold);
  ticketOf(await s.submit(seg()));
  const r = await s.poll({ tickets: [a, b], waitMs: 0 });
  assert.deepEqual(r.json.results.map((x) => x.status), ['done', 'unknown'], 'A 沒被真的領到，淘汰的應該是較舊的 B');
  fs.writeFileSync(hold, '');
});

test('關機：等待中的取件會回應、不留懸掛；關機中送來的交件／取件回 503 SHUTTING_DOWN', async (t) => {
  const hold = holdPath();
  const s = await startServer(t, { env: { FAKE_CLAUDE_HOLD_FILE: hold } });
  const id = ticketOf(await s.submit(seg()));
  await until(() => s.launches().length === 1, '執行中');
  const waiting = s.poll({ tickets: [id], waitMs: 3000 });
  await new Promise((r) => setTimeout(r, 100));
  // 只送出標頭、還沒送內容的兩筆請求：關機開始後才送完內容
  const late = ['/translate/subtitles/submit', '/translate/subtitles/poll'].map((p) => {
    const body = Buffer.from(JSON.stringify(p.endsWith('submit') ? seg() : { tickets: [id], waitMs: 0 }));
    const req = http.request({
      host: '127.0.0.1', port: s.port, method: 'POST', path: p, agent: false,
      headers: { Host: `127.0.0.1:${s.port}`, 'X-Token': s.token, 'Content-Type': 'application/json', 'Content-Length': body.length },
    });
    const done = new Promise((resolve, reject) => {
      req.on('response', (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(Buffer.concat(chunks).toString('utf8')) }));
      });
      req.on('error', reject);
    });
    req.flushHeaders();
    return { req, body, done };
  });
  await new Promise((r) => setTimeout(r, 150)); // 讓伺服器收到標頭、handler 開始讀內容
  const t0 = Date.now();
  const closing = s.srv.close();
  for (const x of late) x.req.end(x.body);
  const w = await waiting;
  assert.equal(w.status, 200, '等待中的取件照當時狀態回應');
  assert.equal(w.json.results.length, 1);
  assert.ok(Date.now() - t0 < 2500, '關機時不必等滿 waitMs');
  for (const x of late) {
    const r = await x.done;
    assert.equal(r.status, 503);
    assert.equal(r.json.error.code, 'SHUTTING_DOWN');
  }
  await closing;
});

test('收尾：log 不含號碼牌 id、通行碼、字幕內文', () => {
  assert.ok(allTicketIds.size >= 10, `收集到 ${allTicketIds.size} 張號碼牌`);
  assert.ok(allServerLogs.some((logs) => logs.some((l) => /交件 /.test(l))));
  for (const logs of allServerLogs) {
    for (const line of logs) {
      for (const id of allTicketIds) assert.ok(!line.includes(id), `log 含號碼牌 id：${line}`);
      for (const tok of allTokens) assert.ok(!line.includes(tok), `log 含通行碼：${line}`);
      for (const text of allCueTexts) assert.ok(!line.includes(text), `log 含字幕內文：${line}`);
    }
  }
});
