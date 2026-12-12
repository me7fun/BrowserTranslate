'use strict';
// 網頁段落翻譯的 HTTP 測試：/translate/webpage（同步）與 /translate/webpage/submit、/poll（交件／取件）。
// claude 指向假替身；用 FAKE_CLAUDE_HOLD_FILE 控制「還沒翻完」。寫法照 tickets-route.test.js。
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
const allParaTexts = new Set();

test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-webpage-http-test-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });

async function until(cond, label, timeoutMs = 8000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    if (await cond()) return;
    if (Date.now() > end) throw new Error(`等待逾時：${label}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function isPidAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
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
  await srv.claudeReady; // 啟動時的登入確認（claude auth status）也結束：子行程計數不受它影響
  const port = srv.port;
  const s = {
    srv, port, token, logs, cacheDir: path.join(dir, 'cache'),
    launches: () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
      .filter((r) => r.kind === 'json'),
    raw: (opts) => rawRequest(port, opts),
    req: (opts) => rawRequest(port, opts).done,
    auth: (extra = {}) => ({ 'X-Token': token, ...extra }),
  };
  s.sync = (body, headers = s.auth()) => s.req({ method: 'POST', path: '/translate/webpage', headers, body });
  s.submit = (body, headers = s.auth()) => s.req({ method: 'POST', path: '/translate/webpage/submit', headers, body });
  s.poll = (body, headers = s.auth()) => s.req({ method: 'POST', path: '/translate/webpage/poll', headers, body });
  s.subSubmit = (body) => s.req({ method: 'POST', path: '/translate/subtitles/submit', headers: s.auth(), body });
  s.subPoll = (body) => s.req({ method: 'POST', path: '/translate/subtitles/poll', headers: s.auth(), body });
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

let paraSeq = 0;
// 每段用不同內文（每段落快取與進行中共用都以內文為鍵），並記下來檢查 log 不含段落文字
function para(label = 'Paragraph') {
  paraSeq += 1;
  const text = `${label} number ${paraSeq} of the page.`;
  allParaTexts.add(text);
  return { items: [{ id: `p${paraSeq}`, text }], targetLang: 'zh-TW' };
}
// 字幕交件用（跨種類測試）
function cue(label = 'セグメント') {
  paraSeq += 1;
  const text = `${label}${paraSeq}番`;
  allParaTexts.add(text);
  return { cues: [{ id: `c${paraSeq}`, text }], targetLang: 'zh-TW' };
}

const HEX24 = /^[0-9a-f]{24}$/;
const ticketOf = (r) => { assert.equal(r.status, 202, r.text); return r.json.ticket; };

// ---------------------------------------------------------------------------

test('總開關：ticketMode=false 時網頁交件／取件回 404（與不存在的網址相同），同步端點照常 200', async (t) => {
  const s = await startServer(t, { ticketMode: false });
  const nope = await s.req({ method: 'POST', path: '/nope', body: {} });
  for (const p of ['/translate/webpage/submit', '/translate/webpage/poll']) {
    for (const [method, headers] of [['POST', s.auth()], ['POST', {}], ['GET', s.auth()]]) {
      const r = await s.req({ method, path: p, headers, body: method === 'POST' ? para() : undefined });
      assert.equal(r.status, 404, `${method} ${p}`);
      assert.deepEqual(r.json, nope.json);
    }
  }
  assert.equal(s.launches().length, 0);
  const r = await s.sync(para());
  assert.equal(r.status, 200, r.text);
  assert.equal(r.headers['x-cache'], 'MISS');
});

test('安全：三條路由的通行碼、Host、Origin、Content-Type、方法檢查與字幕端點一致；不加 CORS', async (t) => {
  const s = await startServer(t, { submitGraceMs: 3000 });
  const pairs = [
    ['/translate/webpage', '/translate/subtitles', () => para(), () => cue()],
    ['/translate/webpage/submit', '/translate/subtitles/submit', () => para(), () => cue()],
    ['/translate/webpage/poll', '/translate/subtitles/poll', () => ({ tickets: ['0'.repeat(24)], waitMs: 0 }), () => ({ tickets: ['0'.repeat(24)], waitMs: 0 })],
  ];
  const crossSite = { Origin: 'https://evil.example', 'Sec-Fetch-Site': 'cross-site' };
  for (const [wp, sp, wBody, sBody] of pairs) {
    const cases = [
      { label: '沒通行碼', headers: {}, expect: 401 },
      { label: '錯通行碼', headers: { 'X-Token': 'wrong' }, expect: 401 },
      { label: '同源標頭不能代替通行碼', headers: { 'Sec-Fetch-Site': 'same-origin', Origin: `http://127.0.0.1:${s.port}` }, expect: 401 },
      { label: '跨站來源沒通行碼', headers: crossSite, expect: 401 },
      { label: 'Host evil.com', headers: s.auth({ Host: `evil.com:${s.port}` }), expect: 403 },
      { label: 'Host localhost', headers: s.auth({ Host: `localhost:${s.port}` }), expect: 403 },
      { label: 'text/plain', headers: s.auth({ 'Content-Type': 'text/plain' }), expect: 415 },
    ];
    for (const c of cases) {
      const a = await s.req({ method: 'POST', path: wp, headers: c.headers, body: wBody() });
      const b = await s.req({ method: 'POST', path: sp, headers: c.headers, body: sBody() });
      assert.equal(a.status, c.expect, `${wp} ${c.label}`);
      assert.equal(a.status, b.status, `${wp} 與 ${sp} 的「${c.label}」不同`);
      assert.deepEqual(a.json, b.json, `${wp} ${c.label} 的錯誤內容與字幕端點相同`);
    }
    // 帶通行碼時 Origin 不影響結果（與字幕端點相同：翻譯端點只看通行碼）
    const a = await s.req({ method: 'POST', path: wp, headers: s.auth(crossSite), body: wBody() });
    const b = await s.req({ method: 'POST', path: sp, headers: s.auth(crossSite), body: sBody() });
    assert.equal(a.status, 200, `${wp} 帶通行碼＋跨站 Origin：${a.text}`);
    assert.equal(b.status, 200);
    assert.equal(a.headers['access-control-allow-origin'], undefined);
    assert.equal(a.headers['cache-control'], 'no-store');
    assert.equal(a.headers['x-content-type-options'], 'nosniff');
    const get = await s.req({ path: wp, headers: s.auth() });
    assert.equal(get.status, 405);
    assert.equal(get.headers.allow, 'POST');
  }
  // 沒通過檢查的都沒有啟動翻譯：只有網頁同步、網頁交件、字幕同步、字幕交件各一筆
  assert.equal(s.launches().length, 4);
});

test('同步：MISS → HIT、回應只有 items、id 型別原樣、空陣列；紀錄 task=webpage', async (t) => {
  const s = await startServer(t);
  // 「Hello world.」是 12 字的純文字 → 適用頁面標題（plans/imt-lite-web-page-title-context.md）；同一筆 body 再送標題相同，照樣 HIT
  const body = { items: [{ id: 'a', text: 'Hello world.' }, { id: 7, text: 'Second paragraph here.' }, { id: 'blank', text: '  ' }], targetLang: 'zh-TW', pageTitle: 'Page title' };
  allParaTexts.add('Hello world.');
  allParaTexts.add('Second paragraph here.');
  const a = await s.sync(body);
  assert.equal(a.status, 200, a.text);
  assert.equal(a.headers['x-cache'], 'MISS');
  assert.deepEqual(a.json, { items: [{ id: 'a', text: '譯:Hello world.' }, { id: 7, text: '譯:Second paragraph here.' }, { id: 'blank', text: '  ' }] });
  assert.equal(s.launches().length, 1);
  assert.equal(s.launches()[0].task, 'webpage');
  const b = await s.sync({ ...body, items: [...body.items].reverse().map((it, i) => ({ ...it, id: `x${i}` })) });
  assert.equal(b.status, 200);
  assert.equal(b.headers['x-cache'], 'HIT', '換一批組合仍命中每段落快取');
  assert.equal(s.launches().length, 1, '命中快取不啟動 claude');
  const empty = await s.sync({ items: [] });
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.json, { items: [] });
  const h = (await s.status()).history;
  assert.ok(h.length >= 2);
  assert.ok(h.every((e) => e.task === 'webpage'));
});

test('同步：400（缺欄、型別、重複 id）、413（超過 60 段／單段 4000 字元／整批 20000 字元）、415、壞 JSON；交件回相同的錯誤；錯誤不含段落文字', async (t) => {
  const s = await startServer(t);
  const MARK = 'ZQXJ-validation-marker';
  const it = (id, text = `${MARK} ok`) => ({ id, text });
  const bad400 = [
    {}, { items: 'x' }, { items: [null] }, { items: [[]] }, { items: [{ text: MARK }] }, { items: [{ id: '', text: MARK }] },
    { items: [{ id: 'x'.repeat(129), text: MARK }] }, { items: [{ id: 1.5, text: MARK }] }, { items: [{ id: '1' }] },
    { items: [{ id: '1', text: 5 }] }, { items: [it('1'), it('1')] }, { items: [it(1), it('1')] },
    { items: [it('1')], targetLang: 'fr' }, [it('1')],
  ];
  for (const body of bad400) {
    const a = await s.sync(body);
    assert.equal(a.status, 400, JSON.stringify(body).slice(0, 80));
    assert.equal(a.json.error.code, 'INVALID_REQUEST');
    assert.equal('details' in a.json.error, false);
    assert.ok(!a.text.includes(MARK), `400 回應含段落文字：${a.text}`);
    const b = await s.submit(body);
    assert.equal(b.status, a.status);
    assert.deepEqual(b.json, a.json);
  }
  const bad413 = [
    { items: Array.from({ length: 61 }, (_, i) => it(String(i), 'a')) },
    { items: [it('1', `${MARK}${'x'.repeat(4001 - MARK.length)}`)] },
    { items: Array.from({ length: 6 }, (_, i) => it(String(i), `${MARK}${'y'.repeat(3500)}`)) },
  ];
  for (const body of bad413) {
    const a = await s.sync(body);
    assert.equal(a.status, 413, JSON.stringify(body).slice(0, 80));
    assert.equal(a.json.error.code, 'PAYLOAD_TOO_LARGE');
    assert.ok(!a.text.includes(MARK));
    const b = await s.submit(body);
    assert.equal(b.status, 413);
    assert.deepEqual(b.json, a.json);
  }
  // 上限本身合法：60 段、單段 4000 字元、整批 20000 字元（5 段 × 4000）
  const okBodies = [
    { items: Array.from({ length: 60 }, (_, i) => it(String(i), ' ')) },
    { items: Array.from({ length: 5 }, (_, i) => it(String(i), ' '.repeat(4000))) },
  ];
  for (const body of okBodies) assert.equal((await s.sync(body)).status, 200);
  const nonJson = await s.sync('{oops');
  assert.equal(nonJson.status, 400);
  assert.equal(nonJson.json.error.code, 'INVALID_JSON');
  const plain = await s.req({ method: 'POST', path: '/translate/webpage', headers: s.auth({ 'Content-Type': 'text/plain' }), body: JSON.stringify(para()) });
  assert.equal(plain.status, 415);
  const emptyBody = await s.req({ method: 'POST', path: '/translate/webpage', headers: s.auth({ 'Content-Type': 'application/json' }) });
  assert.equal(emptyBody.status, 400);
  assert.equal(s.launches().length, 0, '不合法的請求不啟動 claude（全空白段落也不送）');
});

test('同步：排隊中用戶端斷線 → 取消，假替身只被啟動 1 次', async (t) => {
  const hold = holdPath();
  const s = await startServer(t, { env: { FAKE_CLAUDE_HOLD_FILE: hold }, settings: { concurrency: 1 } });
  const first = s.raw({ method: 'POST', path: '/translate/webpage', headers: s.auth(), body: para() });
  await until(() => s.launches().length === 1, '第一筆開始執行');
  const second = s.raw({ method: 'POST', path: '/translate/webpage', headers: s.auth(), body: para() });
  second.done.catch(() => {});
  await until(async () => (await s.status()).queue.pending === 1, '第二筆排隊中');
  second.req.destroy();
  await until(async () => (await s.status()).queue.pending === 0, '伺服器發現斷線並取消');
  fs.writeFileSync(hold, '');
  assert.equal((await first.done).status, 200);
  assert.equal(s.launches().length, 1, '被取消的那筆沒有啟動 claude');
  assert.ok(s.logs.some((l) => /網頁翻譯 .*result=CANCELLED/.test(l)), s.logs.join('\n'));
});

test('交件：全部命中快取 → 200 done＋X-Cache: HIT，不啟動 claude、不發號碼牌', async (t) => {
  const s = await startServer(t, { submitGraceMs: 3000 }); // Windows 平行跑測試時讀快取可能超過 100ms
  const body = para();
  const first = await s.sync(body);
  assert.equal(first.status, 200);
  const r = await s.submit({ ...body, urgent: false, drop: [] });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.headers['x-cache'], 'HIT');
  assert.deepEqual(r.json, { status: 'done', items: first.json.items }, '形狀同字幕交件（cues 換成 items）');
  assert.equal(s.launches().length, 1);
  assert.ok(s.logs.some((l) => /交件 result=done cached=true urgent=false held=0 task=webpage/.test(l)), s.logs.join('\n'));
});

test('交件未命中 → 202＋號碼牌；取件 pending → done（叫醒）、重領、unknown', async (t) => {
  const hold = holdPath();
  const s = await startServer(t, { env: { FAKE_CLAUDE_HOLD_FILE: hold } });
  const body = para();
  const r = await s.submit(body);
  assert.equal(r.status, 202, r.text);
  assert.deepEqual(Object.keys(r.json).sort(), ['pollWaitMs', 'status', 'ticket']);
  assert.equal(r.json.status, 'pending');
  assert.match(r.json.ticket, HEX24);
  assert.equal(r.json.pollWaitMs, 1000);
  const id = r.json.ticket;
  await until(() => s.launches().length === 1, 'claude 開始執行');

  const t0 = Date.now();
  const p1 = await s.poll({ tickets: [id], waitMs: 300 });
  assert.ok(Date.now() - t0 >= 250, '至少等了接近 waitMs');
  assert.deepEqual(p1.json, { results: [{ ticket: id, status: 'pending' }] });

  const t1 = Date.now();
  const waiting = s.poll({ tickets: [id], waitMs: 3000 });
  setTimeout(() => fs.writeFileSync(hold, ''), 200);
  const p2 = await waiting;
  assert.equal(p2.status, 200, p2.text);
  assert.ok(Date.now() - t1 < 2500, '結果一出來就回');
  assert.deepEqual(p2.json.results, [{ ticket: id, status: 'done', items: [{ id: body.items[0].id, text: `譯:${body.items[0].text}` }], cached: false }]);
  assert.deepEqual(Object.keys(p2.json.results[0]), ['ticket', 'status', 'items', 'cached']);

  const p3 = await s.poll({ tickets: ['e'.repeat(24), id], waitMs: 3000 });
  assert.deepEqual(p3.json.results, [{ ticket: 'e'.repeat(24), status: 'unknown' }, p2.json.results[0]]);
  assert.ok(s.logs.some((l) => /交件 result=pending cached=- urgent=false held=1 task=webpage/.test(l)), s.logs.join('\n'));
  assert.ok(s.logs.some((l) => /取件 tickets=1 done=1 error=0 pending=0 unknown=0 held=1 task=webpage/.test(l)), s.logs.join('\n'));
});

test('drop：取件與交件都可帶 drop，取消排隊中的網頁工作（假 claude 沒被啟動），之後回 unknown', async (t) => {
  const hold = holdPath();
  const s = await startServer(t, { env: { FAKE_CLAUDE_HOLD_FILE: hold }, settings: { concurrency: 1 } });
  const a = ticketOf(await s.submit(para()));
  await until(() => s.launches().length === 1, 'A 執行中');
  const b = ticketOf(await s.submit(para()));
  const c = ticketOf(await s.submit(para()));
  await until(async () => (await s.status()).queue.pending === 2, 'B、C 排隊中');
  const p = await s.poll({ tickets: [a], waitMs: 0, drop: [b, 'd'.repeat(24)] });
  assert.equal(p.status, 200);
  assert.equal((await s.status()).queue.pending, 1, 'B 的排隊工作被取消');
  const d = ticketOf(await s.submit({ ...para(), drop: [c] }));
  await until(async () => (await s.status()).queue.pending === 1, 'C 被取消、D 排進來');
  fs.writeFileSync(hold, '');
  await until(async () => (await s.poll({ tickets: [d], waitMs: 1000 })).json.results[0].status === 'done', 'D 完成');
  assert.equal(s.launches().length, 2, '只有 A 與 D 啟動了 claude');
  const r = await s.poll({ tickets: [b, c], waitMs: 0 });
  assert.deepEqual(r.json.results.map((x) => x.status), ['unknown', 'unknown']);
});

test('urgent：取件帶 urgent 把排隊中的網頁號碼牌升級；交件帶 urgent:true 直接插隊', async (t) => {
  const hold = holdPath();
  const s = await startServer(t, { env: { FAKE_CLAUDE_HOLD_FILE: hold }, settings: { concurrency: 1 } });
  ticketOf(await s.submit(para('First')));
  await until(() => s.launches().length === 1, '第一段執行中');
  ticketOf(await s.submit(para('Queued')));
  const cBody = para('Promote');
  const c = ticketOf(await s.submit(cBody));
  await until(async () => (await s.status()).queue.pending === 2, '兩段排隊中');
  await s.poll({ tickets: [c], urgent: [c], waitMs: 0 });
  await until(() => s.launches().length === 2, '升級的那段用臨時名額開始');
  assert.ok(s.launches()[1].prompt.includes(cBody.items[0].text), '開始的是升級的那段');
  assert.deepEqual((await s.status()).queue, { active: 2, pending: 1, maxConcurrency: 1 });
  fs.writeFileSync(hold, '');
  await until(async () => (await s.status()).queue.active === 0, '全部跑完');

  const hold2 = holdPath();
  const s2 = await startServer(t, { env: { FAKE_CLAUDE_HOLD_FILE: hold2 }, settings: { concurrency: 1 } });
  ticketOf(await s2.submit(para('Busy')));
  await until(() => s2.launches().length === 1, '名額佔滿');
  ticketOf(await s2.submit(para('Normal')));
  await until(async () => (await s2.status()).queue.pending === 1, '一般工作排隊中');
  const jump = para('Jump');
  ticketOf(await s2.submit({ ...jump, urgent: true }));
  await until(() => s2.launches().length === 2, 'urgent 交件立刻開始');
  assert.ok(s2.launches()[1].prompt.includes(jump.items[0].text));
  assert.ok(s2.logs.some((l) => /交件 result=pending cached=- urgent=true held=3 task=webpage/.test(l)), s2.logs.join('\n'));
  fs.writeFileSync(hold2, '');
});

test('字幕票與網頁票互不相通：跨端點取件立刻回 unknown；跨端點的 drop／urgent 不動對方的票；之後各自領得到', async (t) => {
  const hold = holdPath();
  const s = await startServer(t, { env: { FAKE_CLAUDE_HOLD_FILE: hold }, settings: { concurrency: 1 } });
  ticketOf(await s.subSubmit(cue())); // 佔住唯一的名額
  await until(() => s.launches().length === 1, '第一段執行中');
  const subBody = cue();
  const S = ticketOf(await s.subSubmit(subBody));
  const webBody = para();
  const W = ticketOf(await s.submit(webBody));
  await until(async () => (await s.status()).queue.pending === 2, 'S、W 排隊中');

  // 跨端點取件：立刻回 unknown（不等 waitMs）
  let t0 = Date.now();
  const x1 = await s.poll({ tickets: [S], waitMs: 3000 });
  assert.deepEqual(x1.json, { results: [{ ticket: S, status: 'unknown' }] });
  assert.ok(Date.now() - t0 < 1500, '別種類的號碼牌當作不認得，立刻回');
  t0 = Date.now();
  const x2 = await s.subPoll({ tickets: [W], waitMs: 3000 });
  assert.deepEqual(x2.json, { results: [{ ticket: W, status: 'unknown' }] });
  assert.ok(Date.now() - t0 < 1500);

  // 跨端點 drop／urgent：取件與交件都試
  assert.equal((await s.poll({ tickets: [S], waitMs: 0, drop: [S], urgent: [S] })).status, 200);
  assert.equal((await s.subPoll({ tickets: [W], waitMs: 0, drop: [W], urgent: [W] })).status, 200);
  const W2 = ticketOf(await s.submit({ ...para(), drop: [S] }));
  const S2 = ticketOf(await s.subSubmit({ ...cue(), drop: [W] }));
  await until(async () => (await s.status()).queue.pending === 4, 'S、W 都沒被取消，W2、S2 也排進來');
  await sleep(200);
  assert.equal(s.launches().length, 1, '沒有被升級（沒有臨時多跑）');
  assert.deepEqual((await s.subPoll({ tickets: [S], waitMs: 0 })).json.results, [{ ticket: S, status: 'pending' }]);
  assert.deepEqual((await s.poll({ tickets: [W], waitMs: 0 })).json.results, [{ ticket: W, status: 'pending' }]);

  // 放行後各自在自己的端點領得到；在對方端點仍是 unknown
  fs.writeFileSync(hold, '');
  await until(async () => (await s.status()).queue.active === 0 && (await s.status()).queue.pending === 0, '全部跑完', 15000);
  let rs;
  await until(async () => (rs = (await s.subPoll({ tickets: [S, S2], waitMs: 1000 })).json.results).every((r) => r.status === 'done'), 'S、S2 完成');
  assert.deepEqual(rs[0].cues, [{ id: subBody.cues[0].id, text: `譯:${subBody.cues[0].text}` }]);
  let rw;
  await until(async () => (rw = (await s.poll({ tickets: [W, W2], waitMs: 1000 })).json.results).every((r) => r.status === 'done'), 'W、W2 完成');
  assert.deepEqual(rw[0].items, [{ id: webBody.items[0].id, text: `譯:${webBody.items[0].text}` }]);
  assert.deepEqual((await s.poll({ tickets: [S, S2], waitMs: 0 })).json.results.map((r) => r.status), ['unknown', 'unknown']);
  assert.deepEqual((await s.subPoll({ tickets: [W, W2], waitMs: 0 })).json.results.map((r) => r.status), ['unknown', 'unknown']);
});

test('字幕票與網頁票互不相通：跨端點取件不會把對方的票標成已領（表滿時淘汰順序不變）', async (t) => {
  const hold = holdPath();
  const s = await startServer(t, { env: { FAKE_CLAUDE_HOLD_FILE: hold }, ticketLimits: { maxTickets: 2 } });
  // B（字幕）先結束、沒人領
  const B = ticketOf(await s.subSubmit(cue()));
  await until(() => s.launches().length === 1, 'B 執行中');
  fs.writeFileSync(hold, '');
  await until(async () => (await s.status()).queue.active === 0, 'B 結束');
  fs.rmSync(hold);
  // A（網頁）後結束（比 B 新）
  const A = ticketOf(await s.submit(para()));
  await until(() => s.launches().length === 2, 'A 執行中');
  fs.writeFileSync(hold, '');
  await until(async () => (await s.status()).queue.active === 0, 'A 結束');
  await sleep(100); // 讓號碼牌表收到結果
  // 用字幕端點問 A：回 unknown，而且不能把 A 標成已領（標了的話 A 會比 B 先被淘汰）
  // （只問這一個方向：B 若也被跨端點問過，誤標時兩張都算已領，淘汰順序就分辨不出來）
  assert.deepEqual((await s.subPoll({ tickets: [A], waitMs: 0 })).json.results, [{ ticket: A, status: 'unknown' }]);
  // 第三張：表滿 → 發號碼牌時淘汰一張（擋住假替身，確保真的發號碼牌）
  fs.rmSync(hold);
  ticketOf(await s.submit(para()));
  assert.equal((await s.poll({ tickets: [A], waitMs: 0 })).json.results[0].status, 'done', 'A 沒被當成已領，仍在');
  assert.equal((await s.subPoll({ tickets: [B], waitMs: 0 })).json.results[0].status, 'unknown', '淘汰的是較舊的 B');
  fs.writeFileSync(hold, '');
});

// 外流測試：假 claude 把輸入的第一段文字放進 stderr／錯誤結果／非 JSON 回覆／非外殼輸出
const LEAK_MODES = ['leak-stderr', 'leak-result', 'leak-json', 'leak-envelope'];
const FIXED_502_CODES = new Set(['CLAUDE_EXIT_ERROR', 'CLAUDE_ENVELOPE_ERROR', 'INVALID_MODEL_JSON', 'SCHEMA_MISMATCH']);

for (const mode of LEAK_MODES) {
  test(`錯誤不帶出內容（${mode}）：同步回應、交件 200 的錯誤、取件的 error 結果、紀錄、log 都找不到那段字`, async (t) => {
    const hold = holdPath();
    const s = await startServer(t, { env: { FAKE_CLAUDE_MODE: mode, FAKE_CLAUDE_HOLD_FILE: hold }, submitGraceMs: 4000 });
    const marker = (n) => `LEAKMARK${mode.replace('-', '')}${n}QZ`;
    const bodyWith = (m) => ({ items: [{ id: 'p1', text: `${m} secret paragraph` }, { id: 'p2', text: 'Another paragraph.' }], targetLang: 'zh-TW' });
    const markers = [marker(1), marker(2), marker(3)];

    // ① 交件等不到結果 → 202；放行後取件拿到 error
    const id = ticketOf(await s.submit(bodyWith(markers[0])));
    fs.writeFileSync(hold, '');
    let res;
    await until(async () => {
      const p = await s.poll({ tickets: [id], waitMs: 3000 });
      res = p;
      return p.json.results[0].status !== 'pending';
    }, '號碼牌有結果', 15000);
    const r0 = res.json.results[0];
    assert.equal(r0.status, 'error', res.text);
    assert.equal(r0.httpStatus, 502);
    assert.ok(FIXED_502_CODES.has(r0.error.code), r0.error.code);
    assert.deepEqual(Object.keys(r0).sort(), ['error', 'httpStatus', 'status', 'ticket']);
    assert.ok(!res.text.includes(markers[0]), `取件結果含段落文字：${res.text}`);

    // ② 同步端點
    const sync = await s.sync(bodyWith(markers[1]));
    assert.equal(sync.status, 502);
    assert.equal(sync.json.error.code, r0.error.code);
    assert.equal(sync.json.error.message, r0.error.message, '同一代碼的訊息是固定的');
    assert.ok(!sync.text.includes(markers[1]), `同步回應含段落文字：${sync.text}`);

    // ③ 交件當場就有結果（錯誤）→ 與同步端點相同的錯誤回應
    const sub = await s.submit(bodyWith(markers[2]));
    assert.equal(sub.status, 502, sub.text);
    assert.deepEqual(sub.json, sync.json);
    assert.ok(!sub.text.includes(markers[2]));

    // 紀錄與 log 也沒有
    const st = await s.req({ path: '/api/status', headers: s.auth() });
    assert.ok(st.json.history.length >= 3);
    for (const m of markers) {
      assert.ok(!st.text.includes(m), `/api/status 含段落文字：${m}`);
      for (const line of s.logs) assert.ok(!line.includes(m), `log 含段落文字：${line}`);
    }
    // 測試本身有效：三段標記都真的送到了假 claude（它會把輸入第一段放進輸出），而且都跑在外流模式
    assert.ok(s.launches().length >= 3);
    assert.ok(s.launches().every((l) => l.mode === mode));
    for (const m of markers) assert.ok(s.launches().some((l) => l.prompt.includes(m)), `標記 ${m} 沒送到假 claude`);
  });
}

test('號碼牌的錯誤（逾時）→ 取件回 error，httpStatus／code 與同步端點相同（504）', async (t) => {
  const s = await startServer(t, { env: { FAKE_CLAUDE_MODE: 'hang' }, settings: { timeouts: { webpage: 1 } } });
  const id = ticketOf(await s.submit(para()));
  let res;
  await until(async () => {
    res = (await s.poll({ tickets: [id], waitMs: 3000 })).json.results[0];
    return res.status !== 'pending';
  }, '號碼牌有結果', 15000);
  const sync = await s.sync(para());
  assert.equal(sync.status, 504);
  assert.equal(sync.json.error.code, 'TIMEOUT');
  assert.equal(res.status, 'error');
  assert.equal(res.httpStatus, 504);
  assert.deepEqual(res.error, sync.json.error);
});

test('關機（同步）：排隊滿 503 QUEUE_FULL；close() → 排隊與執行中的網頁請求都拿到 503 SHUTTING_DOWN，子程序清掉', async (t) => {
  const hold = holdPath();
  const s = await startServer(t, { env: { FAKE_CLAUDE_HOLD_FILE: hold }, settings: { concurrency: 1 }, maxPending: 1 });
  const running = s.raw({ method: 'POST', path: '/translate/webpage', headers: s.auth(), body: para() });
  await until(() => s.launches().length === 1, '第一筆開始執行');
  const queued = s.raw({ method: 'POST', path: '/translate/webpage', headers: s.auth(), body: para() });
  await until(async () => (await s.status()).queue.pending === 1, '第二筆排隊中');
  const full = await s.sync(para());
  assert.equal(full.status, 503);
  assert.equal(full.json.error.code, 'QUEUE_FULL');

  const childPid = s.launches()[0].pid;
  assert.equal(isPidAlive(childPid), true);
  await s.srv.close();
  const [q, r] = await Promise.all([queued.done, running.done]);
  assert.equal(q.status, 503);
  assert.equal(q.json.error.code, 'SHUTTING_DOWN');
  assert.equal(r.status, 503);
  assert.equal(r.json.error.code, 'SHUTTING_DOWN');
  await until(() => !isPidAlive(childPid), '執行中的子程序已清掉');
  assert.equal(s.srv.children.size, 0);
});

test('關機（號碼牌）：等待中的網頁取件會回應、不留懸掛；關機中送來的網頁交件／取件／同步回 503 SHUTTING_DOWN', async (t) => {
  const hold = holdPath();
  const s = await startServer(t, { env: { FAKE_CLAUDE_HOLD_FILE: hold } });
  const id = ticketOf(await s.submit(para()));
  await until(() => s.launches().length === 1, '執行中');
  const waiting = s.poll({ tickets: [id], waitMs: 3000 });
  await sleep(100);
  // 只送出標頭、還沒送內容的請求：關機開始後才送完內容
  const late = ['/translate/webpage/submit', '/translate/webpage/poll', '/translate/webpage'].map((p) => {
    const body = Buffer.from(JSON.stringify(p.endsWith('poll') ? { tickets: [id], waitMs: 0 } : para()));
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
  await sleep(150); // 讓伺服器收到標頭、handler 開始讀內容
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
  assert.equal(s.srv.children.size, 0);
});

// ---- 預熱池（plans/imt-lite-speed.md 項目 D）----

test('預熱池：啟動自檢之後另驗一次 stream-json 輸入模式 → 打開；網頁翻譯第二批起用預先開好的行程；關機把閒置的全部結束', async (t) => {
  const s = await startServer(t, { ticketMode: false });
  await until(() => s.srv.warmPool.enabled(), '預熱池打開');
  assert.ok(s.logs.some((l) => l.includes('預熱池的隔離自檢通過')));
  const r1 = await s.sync(para());
  assert.equal(r1.status, 200, r1.text);
  await until(() => s.srv.warmPool.idleCount() === 4, '補到並行數（預設 4）');
  const idle = s.srv.warmPool.idlePids();
  const r2 = await s.sync(para());
  assert.equal(r2.status, 200, r2.text);
  const json = s.launches();
  assert.equal(json.length, 2);
  assert.ok(json.every((r) => r.pooled === true && r.task === 'webpage'));
  assert.equal(json[1].pid, idle[0], '第二批用的是池子裡最早開好的行程');
  // 剛結算的那一批行程可能還在收尾（讀到結果行就回應）；等它結束後 children 只剩 0：閒置的預熱行程不算在內
  await until(() => s.srv.children.size === 0, '閒置的預熱行程不算進行中的子程序');
  assert.equal(s.srv.warmPool.idleCount(), 4);
  const pids = s.srv.warmPool.idlePids();
  await s.srv.close();
  for (const pid of pids) await until(() => !isPidAlive(pid), `閒置的 ${pid} 已結束`);
});

test('預熱池：stream-json 輸入模式的自檢不通過 → 池子維持關閉（log 警告），網頁翻譯照舊用文字輸入、每批啟動新行程', async (t) => {
  const s = await startServer(t, { ticketMode: false, env: { FAKE_CLAUDE_POOL_INIT: '{"tools":["Read"]}' } });
  await until(() => s.logs.some((l) => l.includes('預熱池的隔離自檢不通過')), '預熱池自檢結果');
  assert.equal(s.srv.warmPool.enabled(), false);
  const r = await s.sync(para());
  assert.equal(r.status, 200, r.text);
  const [row] = s.launches();
  assert.equal(row.pooled, undefined);
  assert.equal(row.argv.includes('--input-format'), false);
  assert.equal(s.srv.warmPool.idleCount(), 0);
});

test('預熱池：字幕翻譯不用它（只給網頁翻譯）', async (t) => {
  const s = await startServer(t, { ticketMode: false });
  await until(() => s.srv.warmPool.enabled(), '預熱池打開');
  const c = cue();
  const r = await s.req({ method: 'POST', path: '/translate/subtitles', headers: s.auth(), body: c });
  assert.equal(r.status, 200, r.text);
  const [row] = s.launches();
  assert.equal(row.pooled, undefined);
  assert.equal(s.srv.warmPool.idleCount(), 0);
});

test('部分進度：帶 seen 的取件在先寫完的段落出來時提早回 pending＋partial；沒帶 seen 的回應逐字不變；seen 驗證 400', async (t) => {
  const hold = holdPath();
  const s = await startServer(t, { env: { FAKE_CLAUDE_STREAM_HOLD_FILE: hold, FAKE_CLAUDE_DELTA_CHARS: '4' }, settings: { concurrency: 1 } });
  const texts = ['Alpha', 'Bravo', 'Charlie'].map((w) => para(w).items[0]);
  const body = { items: texts.map((it, i) => ({ id: `q${i}`, text: it.text })), targetLang: 'zh-TW' };
  const id = ticketOf(await s.submit(body));
  await until(() => s.launches().length === 1, 'claude 開始執行');

  // seen 驗證
  for (const bad of [[], 'x', { ['f'.repeat(24)]: 0 }, { [id]: -1 }, { [id]: 1.5 }, { [id]: '1' }]) {
    const r = await s.poll({ tickets: [id], waitMs: 0, seen: bad });
    assert.equal(r.status, 400, JSON.stringify(bad));
    assert.equal(r.json.error.code, 'INVALID_REQUEST');
  }

  const t0 = Date.now();
  const p1 = await s.poll({ tickets: [id], waitMs: 3000, seen: { [id]: 0 } });
  assert.ok(Date.now() - t0 < 2800, '有進度就提早回');
  assert.equal(p1.status, 200, p1.text);
  const r1 = p1.json.results[0];
  assert.equal(r1.status, 'pending');
  assert.deepEqual(Object.keys(r1), ['ticket', 'status', 'partial']);
  assert.equal(r1.partial.attempt, 1);
  assert.ok(r1.partial.version >= 1);
  assert.ok(r1.partial.items.length >= 1 && r1.partial.items.length < 3, JSON.stringify(r1.partial));
  assert.deepEqual(r1.partial.items[0], { id: 'q0', text: `譯:${texts[0].text}` });

  // 沒帶 seen：和以前逐字相同；看過現在的版本：不帶 partial、等滿才回
  const p2 = await s.poll({ tickets: [id], waitMs: 0 });
  assert.equal(p2.text, JSON.stringify({ results: [{ ticket: id, status: 'pending' }] }));
  const t1 = Date.now();
  const p3 = await s.poll({ tickets: [id], waitMs: 300, seen: { [id]: r1.partial.version } });
  assert.ok(Date.now() - t1 >= 250, '沒有更新的進度：等滿 waitMs');
  assert.deepEqual(p3.json.results, [{ ticket: id, status: 'pending' }]);

  fs.writeFileSync(hold, '');
  // 之後的取件：進度可能再更新幾次，最後拿到最終結果（不帶 partial）
  let done = null;
  let seenV = r1.partial.version;
  for (let i = 0; i < 20; i++) {
    done = (await s.poll({ tickets: [id], waitMs: 1000, seen: { [id]: seenV } })).json.results[0];
    if (done.status !== 'pending') break;
    if (done.partial) seenV = done.partial.version;
  }
  assert.equal(done.status, 'done');
  assert.equal(done.partial, undefined);
  assert.deepEqual(done.items.map((it) => it.id), ['q0', 'q1', 'q2']);
  for (const l of s.logs) for (const it of texts) assert.ok(!l.includes(it.text), 'log 不含段落');
});

// ---------------------------------------------------------------------------
// 頁面標題（plans/imt-lite-web-page-title-context.md）
// ---------------------------------------------------------------------------

const allTitles = new Set();
const promptInput = (prompt) => JSON.parse(prompt.match(/<input>\r?\n([\s\S]*?)\r?\n<\/input>/)[1]);

test('頁面標題：同步端點帶 pageTitle、短段落 → 假 claude 收到的提示有 context.pageTitle；回應只有 items；再送一次 HIT', async (t) => {
  const s = await startServer(t);
  paraSeq += 1;
  const text = `短い ${paraSeq}`;
  allParaTexts.add(text);
  const title = `TITLEHX${paraSeq} 商品ページ`;
  allTitles.add(title);
  const body = { items: [{ id: 'a', text }], targetLang: 'zh-TW', pageTitle: title };
  const a = await s.sync(body);
  assert.equal(a.status, 200, a.text);
  assert.equal(a.headers['x-cache'], 'MISS');
  assert.deepEqual(a.json, { items: [{ id: 'a', text: `譯:${text}` }] });
  assert.equal(s.launches().length, 1);
  assert.deepEqual(promptInput(s.launches()[0].prompt).context, { pageTitle: title });
  const b = await s.sync(body);
  assert.equal(b.headers['x-cache'], 'HIT');
  assert.equal(s.launches().length, 1);
  assert.ok(s.logs.some((l) => new RegExp(`網頁翻譯 task=webpage .* title=${title.length}$`).test(l)), s.logs.join('\n'));
});

test('頁面標題：交件端點帶 pageTitle → 原樣轉交給翻譯（提示有 context.pageTitle）；取件拿到譯文；再交件命中', async (t) => {
  const s = await startServer(t, { submitGraceMs: 3000 });
  paraSeq += 1;
  const text = `交件 ${paraSeq}`;
  allParaTexts.add(text);
  const title = `TITLEHX${paraSeq} 抽選`;
  allTitles.add(title);
  const body = { items: [{ id: 'a', text }], targetLang: 'zh-TW', pageTitle: title };
  const r = await s.submit(body);
  let items;
  if (r.status === 202) {
    let done = null;
    for (let i = 0; i < 20 && !(done && done.status === 'done'); i++) done = (await s.poll({ tickets: [r.json.ticket], waitMs: 1000 })).json.results[0];
    assert.equal(done.status, 'done');
    items = done.items;
  } else {
    assert.equal(r.status, 200, r.text);
    items = r.json.items;
  }
  assert.deepEqual(items, [{ id: 'a', text: `譯:${text}` }]);
  assert.equal(s.launches().length, 1);
  assert.deepEqual(promptInput(s.launches()[0].prompt).context, { pageTitle: title });
  const again = await s.submit(body);
  assert.equal(again.status, 200, again.text);
  assert.equal(again.headers['x-cache'], 'HIT');
});

test('頁面標題：型別錯、超過 500 字 → 同步與交件都 400，回應不含送來的值', async (t) => {
  const s = await startServer(t);
  const MARK = 'TITLEHX-bad-marker';
  for (const pageTitle of [5, { t: MARK }, [MARK], true, `${MARK}${'x'.repeat(500)}`]) {
    const body = { ...para(), pageTitle };
    const a = await s.sync(body);
    assert.equal(a.status, 400, JSON.stringify(pageTitle).slice(0, 60));
    assert.equal(a.json.error.code, 'INVALID_REQUEST');
    assert.match(a.json.error.message, /pageTitle/);
    assert.ok(!a.text.includes(MARK), a.text);
    const b = await s.submit(body);
    assert.equal(b.status, 400);
    assert.deepEqual(b.json, a.json);
  }
  assert.equal(s.launches().length, 0);
});

test('頁面標題：不帶 pageTitle（舊腳本）→ 假 claude 收到的提示等於固定字串、快取檔的鍵等於改動前的固定雜湊', async (t) => {
  const s = await startServer(t);
  const text = 'Old script short.';
  allParaTexts.add(text);
  const a = await s.sync({ items: [{ id: 'a', text }], targetLang: 'zh-TW' });
  assert.equal(a.status, 200, a.text);
  assert.equal(s.launches()[0].prompt, '請把 <input> 中的網頁段落翻譯成「繁體中文（台灣用語）」（targetLang = zh-TW），依照系統指示只輸出 JSON。\n<input>\n{"targetLang":"zh-TW","items":[{"id":"p0","text":"Old script short."}]}\n</input>');
  await until(() => fs.existsSync(path.join(s.cacheDir, 'ee82af71e99637353e4937c03dc7a017a2d8789873c344b34bc085761796d8f3.json')), '快取檔寫在固定雜湊的鍵下');
  const entry = JSON.parse(fs.readFileSync(path.join(s.cacheDir, 'ee82af71e99637353e4937c03dc7a017a2d8789873c344b34bc085761796d8f3.json'), 'utf8'));
  assert.deepEqual(entry.source, { text, targetLang: 'zh-TW' });
  assert.ok(!s.logs.some((l) => / title=| titled=/.test(l)), '沒帶標題的 log 不多欄位');
});

test('收尾：log 不含號碼牌 id、通行碼、段落文字', () => {
  for (const logs of allServerLogs) for (const line of logs) for (const title of allTitles) assert.ok(!line.includes(title), `log 含頁面標題：${line}`);
  assert.ok(allTicketIds.size >= 10, `收集到 ${allTicketIds.size} 張號碼牌`);
  assert.ok(allServerLogs.some((logs) => logs.some((l) => /交件 .*task=webpage/.test(l))));
  for (const logs of allServerLogs) {
    for (const line of logs) {
      for (const id of allTicketIds) assert.ok(!line.includes(id), `log 含號碼牌 id：${line}`);
      for (const tok of allTokens) assert.ok(!line.includes(tok), `log 含通行碼：${line}`);
      for (const text of allParaTexts) assert.ok(!line.includes(text), `log 含段落文字：${line}`);
    }
  }
});
