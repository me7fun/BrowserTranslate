'use strict';
// 反白翻譯「邊翻邊顯示」的 HTTP 測試：POST /translate/selection/start｜poll｜cancel。
// claude 指向假替身（stream-json＋--include-partial-messages）。FAKE_CLAUDE_HOLD_FILE 讓它「還沒開始出字」，
// FAKE_CLAUDE_STREAM_HOLD_FILE 讓它「出了一半停住」。寫法照 selection-http.test.js。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

const { createServer } = require('../server');
const { defaultConfig, deepMerge } = require('../config');
const { PUBLIC_ERRORS } = require('../selection');

const FAKE = path.join(__dirname, '..', 'test-fixtures', 'fake-claude.js');
const START = '/translate/selection/start';
const POLL = '/translate/selection/poll';
const CANCEL = '/translate/selection/cancel';
const OLD = '/translate/selection';

let root;
const allServerLogs = [];
const allTokens = [];
const allTexts = new Set();     // 選取文字與上下文
const allOutputs = new Set();   // 譯文與看過的半截譯文
const allResponses = [];

test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-selection-stream-http-test-')); });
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

async function startServer(t, { env = {}, settings = {}, maxPending, limits, submitGraceMs } = {}) {
  const dir = fs.mkdtempSync(path.join(root, 'srv-'));
  const configPath = path.join(dir, 'config.json');
  const token = crypto.randomBytes(32).toString('hex');
  allTokens.push(token);
  const cfg = deepMerge(defaultConfig(), { token, claude: { command: process.execPath, argsPrefix: [FAKE] }, ...settings });
  fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2));
  const scriptPath = path.join(dir, 'translate.user.js');
  fs.writeFileSync(scriptPath, '// ==UserScript==\n// @version 1.0.0\n// ==/UserScript==\n');
  const logFile = path.join(dir, 'fake.log');
  const logs = [];
  allServerLogs.push(logs);
  const log = { info: (m) => logs.push(String(m)), warn: (m) => logs.push(String(m)) };
  const srv = await createServer({
    configPath, cacheDir: path.join(dir, 'cache'), settingsHtmlPath: path.join(dir, 'settings.html'), userscriptPath: scriptPath,
    port: 0, log, maxPending, claudeCwd: path.join(dir, 'cwd'), selectionStreamLimits: limits,
    ...(submitGraceMs !== undefined ? { submitGraceMs } : {}),
    childEnv: { FAKE_CLAUDE_LOG: logFile, FAKE_CLAUDE_VERSION: 'fake-1.0.0', ...env },
  });
  t.after(() => srv.close());
  await srv.isolationReady;
  await srv.claudeReady; // 啟動時的登入確認（claude auth status）也結束：子行程計數不受它影響
  const port = srv.port;
  const s = {
    srv, port, token, logs,
    launches: () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
      .filter((r) => r.kind === 'json'),
    raw: (opts) => rawRequest(port, opts),
    req: (opts) => rawRequest(port, opts).done,
    auth: (extra = {}) => ({ 'X-Token': token, ...extra }),
  };
  s.post = (p, body, headers = s.auth()) => s.req({ method: 'POST', path: p, headers, body });
  s.start = (body) => s.post(START, body);
  s.poll = (id) => s.post(POLL, { id });
  s.cancel = (id) => s.post(CANCEL, { id });
  s.old = (body) => s.post(OLD, body);
  s.rawOld = (body) => s.raw({ method: 'POST', path: OLD, headers: s.auth(), body });
  s.status = async () => (await s.req({ path: '/api/status', headers: s.auth() })).json;
  s.streams = () => s.srv.selectionStreams.stats();
  // 一直取件到不是「進行中」為止；回傳最後一次的回應與看過的每一次進行中回應
  s.pollUntilDone = async (id, { timeoutMs = 8000 } = {}) => {
    const seen = [];
    const end = Date.now() + timeoutMs;
    for (;;) {
      const r = await s.poll(id);
      if (!(r.status === 200 && r.json.done === false)) return { last: r, seen };
      seen.push(r.json);
      if (typeof r.json.text === 'string') allOutputs.add(r.json.text);
      if (Date.now() > end) throw new Error('取件等不到結果');
      await new Promise((res) => setTimeout(res, 15));
    }
  };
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
        allResponses.push(text);
        let json;
        try { json = JSON.parse(text); } catch { json = undefined; }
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

let seq = 0;
// 有空白 → 假 claude 回 kind:"text"（看得到半截）；沒有空白 → kind:"word"
function sentence(label = 'Stream') {
  seq += 1;
  const text = `${label} sentence number ${seq} goes here with several more words to stream.`;
  const context = `Context paragraph around ${label} ${seq}.`;
  allTexts.add(text);
  allTexts.add(context);
  allOutputs.add(`譯:${text}`);
  return { text, context, targetLang: 'zh-TW' };
}
function word(label = 'Wd') {
  seq += 1;
  const text = `${label}${seq}z`;
  allTexts.add(text);
  return { text, targetLang: 'zh-TW' };
}
const expectedText = (body) => ({ kind: 'text', translation: `譯:${body.text}` });

// ---------------------------------------------------------------------------

test('安全：三個端點都要通行碼（401）、偽造 Host 403、非 JSON 415、GET 405；id 不合法 400、不認得 404 UNKNOWN_TICKET、cancel 不認得也 200；都不啟動 claude', async (t) => {
  const s = await startServer(t);
  for (const p of [START, POLL, CANCEL]) {
    const body = p === START ? sentence() : { id: '0'.repeat(32) };
    for (const headers of [{}, { 'X-Token': 'wrong' }, { 'Sec-Fetch-Site': 'same-origin', Origin: `http://127.0.0.1:${s.port}` }]) {
      const r = await s.post(p, body, headers);
      assert.equal(r.status, 401, `${p} ${JSON.stringify(headers)}`);
      assert.equal(r.json.error.code, 'UNAUTHORIZED');
    }
    assert.equal((await s.post(p, body, s.auth({ Host: `evil.com:${s.port}` }))).status, 403);
    assert.equal((await s.post(p, body, s.auth({ 'Content-Type': 'text/plain' }))).status, 415);
    const get = await s.req({ path: p, headers: s.auth() });
    assert.equal(get.status, 405);
    assert.equal(get.headers.allow, 'POST');
  }
  for (const p of [POLL, CANCEL]) {
    for (const body of [{}, { id: 5 }, { id: 'xyz' }, { id: 'A'.repeat(32) }, { id: '0'.repeat(24) }, [1], '{oops']) {
      const r = await s.post(p, body);
      assert.equal(r.status, 400, `${p} ${JSON.stringify(body)}`);
    }
    assert.equal((await s.req({ method: 'POST', path: p, headers: s.auth({ 'Content-Type': 'application/json' }) })).status, 400, '空內容');
  }
  const unknown = await s.poll('0'.repeat(32));
  assert.equal(unknown.status, 404);
  assert.equal(unknown.json.error.code, 'UNKNOWN_TICKET');
  assert.deepEqual(Object.keys(unknown.json.error).sort(), ['code', 'message']);
  const c = await s.cancel('0'.repeat(32));
  assert.equal(c.status, 200);
  assert.deepEqual(c.json, { ok: true });
  // start 的驗證錯誤與舊端點相同
  for (const body of [{}, { text: '' }, { text: 'x'.repeat(2001) }, { text: 'a b', context: 'y'.repeat(601) }]) {
    const a = await s.start(body);
    const b = await s.old(body);
    assert.equal(a.status, b.status, JSON.stringify(body).slice(0, 60));
    assert.deepEqual(a.json, b.json);
  }
  assert.equal(s.launches().length, 0);
  assert.equal(c.headers['cache-control'], 'no-store');
  assert.equal(c.headers['access-control-allow-origin'], undefined);
});

test('start：快取命中 → 200 { done: true, result }、X-Cache: HIT、結果與舊端點相同、不啟動 claude', async (t) => {
  const s = await startServer(t);
  const body = sentence();
  const old = await s.old(body);
  assert.equal(old.status, 200, old.text);
  const r = await s.start(body);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.headers['x-cache'], 'HIT');
  assert.deepEqual(r.json, { done: true, result: old.json });
  const w = word();
  await s.old(w);
  const rw = await s.start(w);
  assert.equal(rw.json.done, true);
  assert.equal(rw.json.result.kind, 'word');
  assert.equal(s.launches().length, 2);
  assert.deepEqual(s.streams(), { active: 0, reserved: 0, kept: 0, timer: false }, '直接回結果的不建訂閱');
});

test('start → poll：依序看到 null → 半截（最終譯文的前綴）→ done；最後結果等於舊端點對同一輸入的結果（之後舊端點是 HIT）；只啟動一次；參數帶 --include-partial-messages', async (t) => {
  const hold = holdPath();
  const streamHold = holdPath();
  const s = await startServer(t, { env: { FAKE_CLAUDE_HOLD_FILE: hold, FAKE_CLAUDE_STREAM_HOLD_FILE: streamHold } });
  const body = sentence();
  const final = expectedText(body);
  const st = await s.start(body);
  assert.equal(st.status, 202, st.text);
  assert.deepEqual(Object.keys(st.json), ['id']);
  assert.match(st.json.id, /^[0-9a-f]{32}$/);
  const id = st.json.id;
  await until(() => s.launches().length === 1, '假 claude 已啟動');
  const p0 = await s.poll(id);
  assert.equal(p0.status, 200);
  assert.deepEqual(p0.json, { done: false, rev: 0, text: null });
  fs.writeFileSync(hold, '');
  let half = null;
  await until(async () => {
    const r = await s.poll(id);
    if (r.json.text) half = r.json.text;
    return half !== null;
  }, '看到半截');
  allOutputs.add(half);
  assert.ok(final.translation.startsWith(half) && half.length < final.translation.length, `半截 ${half}`);
  // 重送也安全：同一份
  const again = await s.poll(id);
  assert.deepEqual(again.json, { done: false, rev: 0, text: half });
  fs.writeFileSync(streamHold, '');
  const { last, seen } = await s.pollUntilDone(id);
  assert.equal(last.status, 200, last.text);
  assert.equal(last.headers['x-cache'], 'MISS');
  assert.deepEqual(last.json, { done: true, result: final });
  for (const p of seen) assert.ok(p.text === null || final.translation.startsWith(p.text));
  // 可重取
  assert.deepEqual((await s.poll(id)).json, last.json);
  const old = await s.old(body);
  assert.equal(old.headers['x-cache'], 'HIT');
  assert.deepEqual(old.json, final);
  const l = s.launches();
  assert.equal(l.length, 1);
  assert.equal(l[0].stream, true);
  assert.ok(l[0].argv.includes('--include-partial-messages'));
  assert.ok(s.logs.some((x) => /反白串流交件 result=pending active=1/.test(x)), s.logs.join('\n'));
  assert.ok(s.logs.some((x) => /反白串流結算 result=ok chars=\d+ hasContext=true shared=false polls=\d+ durationMs=\d+ firstPartialMs=\d+/.test(x)), s.logs.join('\n'));
});

test('驗證失敗重試：poll 先看到第一次的半截、rev 變了（換成第二次的半截）、最後 done 是第二次的結果', async (t) => {
  const streamHold = holdPath();
  const s = await startServer(t, { env: { FAKE_CLAUDE_MODE: 'schema-text-once', FAKE_CLAUDE_STREAM_HOLD_FILE: streamHold } });
  const body = sentence();
  allOutputs.add(`舊:譯:${body.text}`);
  const st = await s.start(body);
  assert.equal(st.status, 202, st.text);
  const id = st.json.id;
  let first = null;
  await until(async () => { first = (await s.poll(id)).json; return first.text !== null; }, '第一次的半截');
  assert.equal(first.rev, 0);
  assert.ok(first.text.startsWith('舊:'), first.text);
  allOutputs.add(first.text);
  fs.writeFileSync(streamHold, ''); // 第一次吐完（不合格）→ 重試，第二次出一半停在 .retry
  let second = null;
  await until(async () => { second = (await s.poll(id)).json; return second.rev === 1 && second.text !== null; }, '第二次的半截');
  assert.ok(second.text.startsWith('譯:') && !second.text.includes('舊'), second.text);
  allOutputs.add(second.text);
  fs.writeFileSync(`${streamHold}.retry`, '');
  const { last } = await s.pollUntilDone(id);
  assert.deepEqual(last.json, { done: true, result: expectedText(body) });
  assert.deepEqual(s.launches().map((x) => x.retry), [false, true]);
});

test('單字（kind:"word"）→ 取件中途一直沒有半截，完成才一次給結果', async (t) => {
  const streamHold = holdPath();
  const s = await startServer(t, { env: { FAKE_CLAUDE_STREAM_HOLD_FILE: streamHold } });
  const w = word();
  const st = await s.start(w);
  assert.equal(st.status, 202);
  await until(() => s.launches().length === 1, '啟動');
  await new Promise((r) => setTimeout(r, 300));
  assert.deepEqual((await s.poll(st.json.id)).json, { done: false, rev: 0, text: null });
  fs.writeFileSync(streamHold, '');
  const { last, seen } = await s.pollUntilDone(st.json.id);
  assert.equal(last.json.result.kind, 'word');
  assert.ok(seen.every((p) => p.text === null));
});

test('共用：兩個 start 選同一段字 → 假 claude 只啟動一次；其中一個 cancel 不影響另一個；舊端點同時送同一段也接上同一個', async (t) => {
  const hold = holdPath();
  const s = await startServer(t, { env: { FAKE_CLAUDE_HOLD_FILE: hold } });
  const body = sentence();
  const a = await s.start(body);
  const b = await s.start(body);
  assert.equal(a.status, 202);
  assert.equal(b.status, 202);
  assert.notEqual(a.json.id, b.json.id);
  const old = s.rawOld(body);
  await until(() => s.logs.filter((l) => /翻譯共用進行中工作 task=selection/.test(l)).length === 2, '後兩筆接上');
  assert.deepEqual(await s.cancel(a.json.id).then((r) => r.json), { ok: true });
  assert.equal((await s.poll(a.json.id)).status, 404);
  fs.writeFileSync(hold, '');
  const { last } = await s.pollUntilDone(b.json.id);
  assert.deepEqual(last.json, { done: true, result: expectedText(body) });
  assert.deepEqual((await old.done).json, expectedText(body));
  assert.equal(s.launches().length, 1);
  assert.ok(s.logs.some((l) => /反白串流結算 result=ok .*shared=true/.test(l)), s.logs.join('\n'));
});

test('取消：排隊中 cancel → 假 claude 沒有被啟動；執行中 cancel → 照常跑完、寫快取，之後 start 同一段是快取命中；取消後立刻 start 同一段 → 不會啟動第二個', async (t) => {
  const hold = holdPath();
  const s = await startServer(t, { env: { FAKE_CLAUDE_HOLD_FILE: hold }, settings: { concurrency: 1 } });
  // 一般名額與臨時名額都佔住，第三筆才會排隊
  const o1 = s.rawOld(sentence());
  const o2 = s.rawOld(sentence());
  await until(() => s.launches().length === 2, '兩筆執行中');
  const queued = await s.start(sentence());
  assert.equal(queued.status, 202);
  await until(async () => (await s.status()).queue.pending === 1, '第三筆排隊中');
  await s.cancel(queued.json.id);
  await until(async () => (await s.status()).queue.pending === 0, '排隊被取消');
  assert.equal((await s.poll(queued.json.id)).status, 404);
  fs.writeFileSync(hold, '');
  await Promise.all([o1.done, o2.done]);
  assert.equal(s.launches().length, 2, '被取消的沒有啟動');
  assert.ok(s.logs.some((l) => /反白串流退出 reason=cancel/.test(l)));

  // 執行中取消：另開一台，用 FAKE_CLAUDE_STREAM_HOLD_FILE 讓它停在一半
  const sh = holdPath();
  const t3 = await startServer(t, { env: { FAKE_CLAUDE_STREAM_HOLD_FILE: sh } });
  const body = sentence();
  const r = await t3.start(body);
  assert.equal(r.status, 202);
  await until(async () => (await t3.poll(r.json.id)).json.text !== null, '執行中、出了半截');
  await t3.cancel(r.json.id);
  const again = await t3.start(body); // 取消後立刻再選同一段：接上進行中的工作
  assert.equal(again.status, 202);
  fs.writeFileSync(sh, '');
  const { last } = await t3.pollUntilDone(again.json.id);
  assert.deepEqual(last.json, { done: true, result: expectedText(body) });
  const hit = await t3.start(body);
  assert.equal(hit.status, 200);
  assert.equal(hit.headers['x-cache'], 'HIT', '執行中被取消的那次照常寫了快取');
  assert.equal(t3.launches().length, 1, '只啟動一次');
});

test('過期：進行中的訂閱 idleMs 沒人取件 → 被移除、名額釋放、取件 404；那次翻譯照常跑完並寫快取', async (t) => {
  const sh = holdPath();
  const s = await startServer(t, { env: { FAKE_CLAUDE_STREAM_HOLD_FILE: sh }, limits: { idleMs: 300, sweepMs: 20 } });
  const body = sentence();
  const r = await s.start(body);
  assert.equal(r.status, 202);
  assert.equal(s.streams().active, 1);
  await until(() => s.streams().active === 0, '過期移除', 3000);
  assert.equal((await s.poll(r.json.id)).status, 404);
  assert.ok(s.logs.some((l) => /反白串流退出 reason=idle/.test(l)));
  fs.writeFileSync(sh, '');
  await until(async () => (await s.status()).queue.active === 0, '跑完');
  const hit = await s.start(body);
  assert.equal(hit.headers['x-cache'], 'HIT');
});

test('一次取件在路上丟了（用戶端逾時、送出後就斷線）→ 下一次取件照樣拿得到內容', async (t) => {
  const sh = holdPath();
  const s = await startServer(t, { env: { FAKE_CLAUDE_STREAM_HOLD_FILE: sh } });
  const r = await s.start(sentence());
  const id = r.json.id;
  await until(async () => (await s.poll(id)).json.text !== null, '出了半截');
  const lost = s.raw({ method: 'POST', path: POLL, headers: s.auth(), body: { id } });
  lost.done.catch(() => {});
  lost.req.destroy();
  await new Promise((res) => setTimeout(res, 50));
  const next = await s.poll(id);
  assert.equal(next.status, 200);
  assert.equal(next.json.done, false);
  assert.ok(next.json.text);
  fs.writeFileSync(sh, '');
  assert.equal((await s.pollUntilDone(id)).last.json.done, true);
});

test('可重取：結算後 keepMs 內取件都拿得到同一份，之後 404 UNKNOWN_TICKET', async (t) => {
  const s = await startServer(t, { env: { FAKE_CLAUDE_DELAY_MS: '200' }, limits: { keepMs: 300, sweepMs: 20 } });
  const r = await s.start(sentence());
  assert.equal(r.status, 202);
  const { last } = await s.pollUntilDone(r.json.id);
  assert.equal(last.json.done, true);
  assert.deepEqual((await s.poll(r.json.id)).json, last.json);
  await until(() => s.streams().kept === 0, '保留期過了', 3000);
  const gone = await s.poll(r.json.id);
  assert.equal(gone.status, 404);
  assert.equal(gone.json.error.code, 'UNKNOWN_TICKET');
});

test('名額：進行中滿了 → 503 QUEUE_FULL（固定訊息、不啟動 claude）；結算後（結果還在保留期間）名額已釋放，新的 start 照常成功', async (t) => {
  const hold = holdPath();
  const s = await startServer(t, { env: { FAKE_CLAUDE_HOLD_FILE: hold }, limits: { maxActive: 2 } });
  const a = await s.start(sentence());
  const b = await s.start(sentence());
  assert.equal(a.status, 202);
  assert.equal(b.status, 202);
  const full = await s.start(sentence());
  assert.equal(full.status, 503);
  assert.deepEqual(full.json, { error: { code: 'QUEUE_FULL', message: PUBLIC_ERRORS.QUEUE_FULL[1] } });
  await until(() => s.launches().length === 2, '兩筆啟動');
  fs.writeFileSync(hold, '');
  await s.pollUntilDone(a.json.id);
  await s.pollUntilDone(b.json.id);
  assert.deepEqual(s.streams(), { active: 0, reserved: 0, kept: 2, timer: true });
  const c = await s.start(sentence());
  assert.ok(c.status === 202 || c.status === 200, c.text); // hold 已放行：可能在交件的等待時間內就翻完
  if (c.status === 202) assert.equal((await s.pollUntilDone(c.json.id)).last.json.done, true);
  else assert.equal(c.json.done, true);
  assert.equal(s.launches().length, 3, '被拒的那筆沒有啟動');
  assert.ok(s.logs.some((l) => /反白串流交件 result=full/.test(l)));
});

test('start 的回應送出前連線就斷了 → 撤銷（訂閱表是空的、名額沒被佔住）', async (t) => {
  const hold = holdPath();
  const s = await startServer(t, { env: { FAKE_CLAUDE_HOLD_FILE: hold }, submitGraceMs: 1500 });
  const r = s.raw({ method: 'POST', path: START, headers: s.auth(), body: sentence() });
  r.done.catch(() => {});
  await until(() => s.launches().length === 1, '翻譯已開始（還在交件的等待時間內）');
  r.req.destroy();
  await until(() => s.srv.selectionStreams.stats().reserved === 0, '位置放掉', 4000);
  assert.deepEqual(s.streams(), { active: 0, reserved: 0, kept: 0, timer: false });
  fs.writeFileSync(hold, '');
  await until(async () => (await s.status()).queue.active === 0, '照常跑完');
});

test('中文字與表情符號的位元組被切開送 → 半截、最後結果、快取內容都沒有替代字元', async (t) => {
  const sh = holdPath();
  const s = await startServer(t, { env: { FAKE_CLAUDE_SPLIT_UTF8: '1', FAKE_CLAUDE_DELTA_CHARS: '3', FAKE_CLAUDE_STREAM_HOLD_FILE: sh } });
  seq += 1;
  // 夠長：串流停在一半時已經進到譯文裡（前 30 個字是 {"kind":"text","translation":"）
  const body = { text: `早安 世界 😀 ${seq} 🎉 ありがとう 中文字 再來一些 更多的中文 內容讓它夠長 🎉🎉 結尾`, targetLang: 'zh-TW' };
  allTexts.add(body.text);
  allOutputs.add(`譯:${body.text}`);
  const r = await s.start(body);
  assert.equal(r.status, 202);
  let half = null;
  await until(async () => { half = (await s.poll(r.json.id)).json.text; return half !== null; }, '半截');
  assert.ok(!half.includes('�'), half);
  assert.ok(`譯:${body.text}`.startsWith(half));
  fs.writeFileSync(sh, '');
  const { last, seen } = await s.pollUntilDone(r.json.id);
  for (const p of seen) assert.ok(p.text === null || !p.text.includes('�'), p.text);
  assert.deepEqual(last.json.result, expectedText(body));
  const cached = await s.old(body);
  assert.equal(cached.headers['x-cache'], 'HIT');
  assert.deepEqual(cached.json, expectedText(body));
});

// 外流測試：假 claude 把選取文字與上下文放進 stderr／錯誤結果／非 JSON 回覆／非外殼輸出
const LEAK_MODES = ['leak-stderr', 'leak-result', 'leak-json', 'leak-envelope'];
for (const mode of LEAK_MODES) {
  test(`錯誤不帶出內容（${mode}）：start／poll 的錯誤與舊端點相同（固定代碼＋固定訊息），回應與 log 都找不到選取文字`, async (t) => {
    const s = await startServer(t, { env: { FAKE_CLAUDE_MODE: mode, FAKE_CLAUDE_DELAY_MS: '200' } });
    const marker = `SLEAK${mode.replace('-', '')}QZ`;
    const body = { text: `${marker} with words`, context: `CTX${marker} paragraph`, targetLang: 'zh-TW' };
    const st = await s.start(body);
    let final = st;
    if (st.status === 202) final = (await s.pollUntilDone(st.json.id)).last;
    const old = await s.old({ ...body, context: `${body.context} again` });
    assert.equal(final.status, old.status, final.text);
    assert.deepEqual(final.json, old.json);
    assert.equal(final.status, 502);
    assert.deepEqual(Object.keys(final.json.error).sort(), ['code', 'message']);
    for (const text of [final.text, ...s.logs]) assert.ok(!text.includes(marker), `含選取文字：${text}`);
    assert.ok(s.launches().some((x) => x.prompt.includes(marker)), '標記真的送到了假 claude');
  });
}

test('關機：執行中的串流工作被收掉、沒有留下行程；訂閱表清空、計時器停掉', async (t) => {
  const sh = holdPath();
  const s = await startServer(t, { env: { FAKE_CLAUDE_STREAM_HOLD_FILE: sh } });
  const r = await s.start(sentence());
  assert.equal(r.status, 202);
  await until(async () => (await s.poll(r.json.id)).json.text !== null, '執行中');
  await s.srv.close();
  assert.equal(s.srv.children.size, 0);
  assert.deepEqual(s.streams(), { active: 0, reserved: 0, kept: 0, timer: false });
});

test('收尾：log 不含通行碼、選取文字、上下文、譯文、半截譯文、編號；所有回應都不含通行碼', () => {
  assert.ok(allResponses.length >= 50, `收集到 ${allResponses.length} 筆回應`);
  for (const text of allResponses) {
    for (const tok of allTokens) assert.ok(!text.includes(tok), `回應含通行碼：${text.slice(0, 200)}`);
  }
  const ids = new Set();
  for (const text of allResponses) {
    try { const j = JSON.parse(text); if (j && typeof j.id === 'string') ids.add(j.id); } catch { /* 不是 JSON */ }
  }
  assert.ok(ids.size >= 5);
  for (const logs of allServerLogs) {
    for (const line of logs) {
      for (const tok of allTokens) assert.ok(!line.includes(tok), `log 含通行碼：${line}`);
      for (const x of allTexts) assert.ok(!line.includes(x), `log 含選取文字：${line}`);
      for (const x of allOutputs) assert.ok(!line.includes(x), `log 含譯文：${line}`);
      for (const id of ids) assert.ok(!line.includes(id), `log 含編號：${line}`);
    }
  }
});
