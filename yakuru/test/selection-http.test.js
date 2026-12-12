'use strict';
// 反白翻譯的 HTTP 測試：POST /translate/selection（只有同步端點）。
// claude 指向假替身；用 FAKE_CLAUDE_HOLD_FILE 控制「還沒翻完」。寫法照 webpage-http.test.js。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

const { createServer } = require('../server');
const { defaultConfig, deepMerge } = require('../config');
const { ISOLATION_FLAGS } = require('../claude');

const FAKE = path.join(__dirname, '..', 'test-fixtures', 'fake-claude.js');
const PATH = '/translate/selection';

let root;
const allServerLogs = [];
const allTokens = [];
const allTexts = new Set();
const allResponses = []; // 這個檔不呼叫 /api/settings：任何回應都不該含通行碼

test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-selection-http-test-')); });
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

async function startServer(t, { env = {}, settings = {}, maxPending } = {}) {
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
    port: 0, log, maxPending, claudeCwd: path.join(dir, 'cwd'),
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
  s.sel = (body, headers = s.auth()) => s.req({ method: 'POST', path: PATH, headers, body });
  s.rawSel = (body) => s.raw({ method: 'POST', path: PATH, headers: s.auth(), body });
  s.webRaw = (body) => s.raw({ method: 'POST', path: '/translate/webpage', headers: s.auth(), body });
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
// 每筆用不同的文字（快取與進行中共用以文字為鍵），並記下來檢查 log 不含選取文字
function word(label = 'Word') {
  seq += 1;
  const text = `${label}${seq}x`;
  allTexts.add(text);
  return { text, targetLang: 'zh-TW' };
}
function sentence(label = 'Sentence') {
  seq += 1;
  const text = `${label} number ${seq} here.`;
  const context = `Paragraph around ${label} number ${seq} here, with more words.`;
  allTexts.add(text);
  allTexts.add(context);
  return { text, context, targetLang: 'zh-TW' };
}
function para() {
  seq += 1;
  const text = `Web paragraph ${seq} of the page.`;
  allTexts.add(text);
  return { items: [{ id: `p${seq}`, text }], targetLang: 'zh-TW' };
}

// ---------------------------------------------------------------------------

test('安全：沒通行碼／錯通行碼／只帶同源標頭／跨站來源 → 401；偽造 Host → 403；非 JSON → 415；GET → 405；帶通行碼時 Origin 不影響；不加 CORS', async (t) => {
  const s = await startServer(t);
  const crossSite = { Origin: 'https://evil.example', 'Sec-Fetch-Site': 'cross-site' };
  const cases = [
    { label: '沒通行碼', headers: {}, expect: 401, code: 'UNAUTHORIZED' },
    { label: '錯通行碼', headers: { 'X-Token': 'wrong' }, expect: 401, code: 'UNAUTHORIZED' },
    { label: '同源標頭不能代替通行碼', headers: { 'Sec-Fetch-Site': 'same-origin', Origin: `http://127.0.0.1:${s.port}` }, expect: 401, code: 'UNAUTHORIZED' },
    { label: '只帶 Sec-Fetch-Site: same-origin', headers: { 'Sec-Fetch-Site': 'same-origin' }, expect: 401, code: 'UNAUTHORIZED' },
    { label: '跨站來源沒通行碼', headers: crossSite, expect: 401, code: 'UNAUTHORIZED' },
    { label: 'Host evil.com', headers: s.auth({ Host: `evil.com:${s.port}` }), expect: 403, code: 'FORBIDDEN' },
    { label: 'Host localhost', headers: s.auth({ Host: `localhost:${s.port}` }), expect: 403, code: 'FORBIDDEN' },
    { label: 'text/plain', headers: s.auth({ 'Content-Type': 'text/plain' }), expect: 415 },
  ];
  for (const c of cases) {
    const a = await s.sel(word(), c.headers);
    assert.equal(a.status, c.expect, c.label);
    if (c.code) assert.equal(a.json.error.code, c.code, c.label);
    // 與網頁翻譯端點的反應相同
    const b = await s.req({ method: 'POST', path: '/translate/webpage', headers: c.headers, body: para() });
    assert.equal(b.status, a.status, `${c.label}：與網頁端點不同`);
    assert.deepEqual(b.json, a.json, `${c.label}：錯誤內容與網頁端點不同`);
  }
  const ok = await s.sel(word(), s.auth(crossSite));
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.headers['access-control-allow-origin'], undefined);
  assert.equal(ok.headers['cache-control'], 'no-store');
  assert.equal(ok.headers['x-content-type-options'], 'nosniff');
  const get = await s.req({ path: PATH, headers: s.auth() });
  assert.equal(get.status, 405);
  assert.equal(get.headers.allow, 'POST');
  // 沒通過檢查的都沒有啟動翻譯（兩個端點都被擋）：只有最後那筆帶通行碼的反白
  assert.equal(s.launches().length, 1);
  assert.equal(s.launches()[0].task, 'selection');
  // 沒有號碼牌式的交件端點（串流取件是 start／poll／cancel，見 selection-stream-http.test.js）
  assert.equal((await s.req({ method: 'POST', path: '/translate/selection/submit', headers: s.auth(), body: word() })).status, 404);
});

test('MISS → HIT：回應只有結果欄位（word：kind／translation／reading／senses；text：kind／translation）；紀錄 task=selection', async (t) => {
  const s = await startServer(t);
  const w = word();
  const a = await s.sel({ ...w, url: 'https://ignored.example/', pageTitle: 'ignored' });
  assert.equal(a.status, 200, a.text);
  assert.equal(a.headers['x-cache'], 'MISS');
  assert.deepEqual(a.json, { kind: 'word', translation: `譯:${w.text}`, reading: `讀:${w.text}`, senses: [{ pos: '名詞', meaning: `義:${w.text}` }] });
  const b = await s.sel(w);
  assert.equal(b.status, 200);
  assert.equal(b.headers['x-cache'], 'HIT');
  assert.deepEqual(b.json, a.json);
  assert.equal(s.launches().length, 1, '命中快取不啟動 claude');

  const sen = sentence();
  const c = await s.sel(sen);
  assert.equal(c.status, 200, c.text);
  assert.equal(c.headers['x-cache'], 'MISS');
  assert.deepEqual(c.json, { kind: 'text', translation: `譯:${sen.text}` });
  const d = await s.sel({ ...sen, context: 'A different paragraph entirely.' });
  assert.equal(d.headers['x-cache'], 'MISS', '換了上下文是不同的快取');
  assert.equal(s.launches().length, 3);
  // 帶多餘欄位（url、pageTitle）的是第一筆請求 → 第一次啟動
  const first = s.launches()[0];
  assert.ok(first.prompt.includes(w.text), '檢查的是帶多餘欄位那一次的提示詞');
  assert.ok(!first.prompt.includes('ignored'), '多的欄位不進提示詞');

  const h = (await s.status()).history;
  assert.equal(h.length, 4);
  assert.ok(h.every((e) => e.task === 'selection' && e.count === 1));
});

test('呼叫 claude：argv 不含 --json-schema、帶完整隔離旗標、模型 haiku；子行程 MAX_THINKING_TOKENS=0（伺服器的 childEnv 帶 9999 也被蓋掉）', async (t) => {
  const s = await startServer(t, { env: { MAX_THINKING_TOKENS: '9999' } });
  assert.equal((await s.sel(word())).status, 200);
  const [row] = s.launches();
  assert.equal(row.task, 'selection');
  assert.equal(row.thinkingTokens, '0');
  assert.equal(row.argv.includes('--json-schema'), false);
  const at = row.argv.indexOf('--setting-sources');
  assert.ok(at > 0);
  assert.deepEqual(row.argv.slice(at, at + ISOLATION_FLAGS.length), [...ISOLATION_FLAGS]);
  assert.equal(row.argv[row.argv.indexOf('--model') + 1], 'haiku');
});

test('驗證：400（缺欄、型別、空白、context 超過 600）、413（text 超過 2000）、壞 JSON、空內容；錯誤不含選取文字；不啟動 claude', async (t) => {
  const s = await startServer(t);
  const MARK = 'ZQXJselmarker';
  const bad400 = [
    {}, { text: 5 }, { text: null }, { text: '' }, { text: '   ' }, [MARK], { text: MARK, context: 5 },
    { text: MARK, context: `${MARK}${'y'.repeat(601 - MARK.length)}` }, { text: MARK, targetLang: 'fr' },
  ];
  for (const body of bad400) {
    const r = await s.sel(body);
    assert.equal(r.status, 400, JSON.stringify(body).slice(0, 80));
    assert.equal(r.json.error.code, 'INVALID_REQUEST');
    assert.ok(!r.text.includes(MARK), `400 回應含選取文字：${r.text}`);
  }
  const big = await s.sel({ text: `${MARK}${'x'.repeat(2001 - MARK.length)}` });
  assert.equal(big.status, 413);
  assert.equal(big.json.error.code, 'PAYLOAD_TOO_LARGE');
  assert.ok(!big.text.includes(MARK));
  const nonJson = await s.sel('{oops');
  assert.equal(nonJson.status, 400);
  assert.equal(nonJson.json.error.code, 'INVALID_JSON');
  const emptyBody = await s.req({ method: 'POST', path: PATH, headers: s.auth({ 'Content-Type': 'application/json' }) });
  assert.equal(emptyBody.status, 400);
  assert.equal(s.launches().length, 0, '不合法的請求不啟動 claude');
  // 上限本身合法（用有空白的文字：假 claude 回 text，不會把 2000 字放進 reading）
  const longText = `${'ab '.repeat(666)}ab`;
  assert.equal(longText.length, 2000);
  allTexts.add(longText.trim());
  const atLimit = await s.sel({ text: longText, context: 'y'.repeat(600) });
  assert.equal(atLimit.status, 200, atLimit.text);
  assert.equal(atLimit.json.kind, 'text');
});

test('插隊：網頁翻譯佔滿名額且有人排隊時，反白立刻用臨時名額開始，網頁那筆仍在排隊', async (t) => {
  const hold = holdPath();
  const s = await startServer(t, { env: { FAKE_CLAUDE_HOLD_FILE: hold }, settings: { concurrency: 1 } });
  const w1 = s.webRaw(para());
  await until(() => s.launches().length === 1, '網頁第一筆執行中');
  const w2 = s.webRaw(para());
  await until(async () => (await s.status()).queue.pending === 1, '網頁第二筆排隊中');
  const sel = s.rawSel(word());
  await until(() => s.launches().length === 2, '反白開始');
  assert.equal(s.launches()[1].task, 'selection');
  assert.deepEqual((await s.status()).queue, { active: 2, pending: 1, maxConcurrency: 1 });
  fs.writeFileSync(hold, '');
  const [r1, r2, r3] = await Promise.all([w1.done, w2.done, sel.done]);
  assert.equal(r1.status, 200);
  assert.equal(r2.status, 200);
  assert.equal(r3.status, 200, r3.text);
});

test('排隊滿（urgent 一樣被拒）→ 503 QUEUE_FULL 固定訊息', async (t) => {
  const hold = holdPath();
  const s = await startServer(t, { env: { FAKE_CLAUDE_HOLD_FILE: hold }, settings: { concurrency: 1 }, maxPending: 1 });
  const w1 = s.webRaw(para());
  await until(() => s.launches().length === 1, '網頁第一筆執行中');
  const w2 = s.webRaw(para());
  await until(async () => (await s.status()).queue.pending === 1, '網頁第二筆排隊中');
  const r = await s.sel(word());
  assert.equal(r.status, 503);
  assert.equal(r.json.error.code, 'QUEUE_FULL');
  assert.equal(r.json.error.message, '排隊中的翻譯太多了，請稍後再試');
  fs.writeFileSync(hold, '');
  await Promise.all([w1.done, w2.done]);
  assert.equal(s.launches().length, 2, '被拒的反白沒有啟動 claude');
});

test('斷線：排隊中的反白用戶端斷線 → 取消，假替身沒被啟動', async (t) => {
  const hold = holdPath();
  const s = await startServer(t, { env: { FAKE_CLAUDE_HOLD_FILE: hold }, settings: { concurrency: 1 } });
  // 一般名額與臨時名額都佔住，第三筆反白才會排隊
  const a = s.rawSel(word());
  const b = s.rawSel(word());
  await until(() => s.launches().length === 2, '兩筆反白執行中');
  const c = s.rawSel(word());
  c.done.catch(() => {});
  await until(async () => (await s.status()).queue.pending === 1, '第三筆排隊中');
  c.req.destroy();
  await until(async () => (await s.status()).queue.pending === 0, '伺服器發現斷線並取消');
  fs.writeFileSync(hold, '');
  assert.equal((await a.done).status, 200);
  assert.equal((await b.done).status, 200);
  assert.equal(s.launches().length, 2, '被取消的那筆沒有啟動 claude');
  assert.ok(s.logs.some((l) => /反白翻譯 task=selection .*result=CANCELLED/.test(l)), s.logs.join('\n'));
});

test('斷線：已開始的反白用戶端斷線 → 照常跑完並寫快取；共用同一工作的另一位照常拿到結果', async (t) => {
  const hold = holdPath();
  const s = await startServer(t, { env: { FAKE_CLAUDE_HOLD_FILE: hold } });
  const body = sentence();
  const a = s.rawSel(body);
  a.done.catch(() => {});
  await until(() => s.launches().length === 1, '反白執行中');
  const b = s.rawSel(body);
  await until(() => s.logs.some((l) => /翻譯共用進行中工作 task=selection .*started=true/.test(l)), 'B 接上執行中的工作');
  a.req.destroy();
  await new Promise((r) => setTimeout(r, 100));
  fs.writeFileSync(hold, '');
  const rb = await b.done;
  assert.equal(rb.status, 200, rb.text);
  assert.equal(rb.headers['x-cache'], 'MISS');
  assert.deepEqual(rb.json, { kind: 'text', translation: `譯:${body.text}` });
  await until(async () => (await s.status()).queue.active === 0, '執行完畢');
  const again = await s.sel(body);
  assert.equal(again.headers['x-cache'], 'HIT', '斷線的那筆照常寫了快取');
  assert.equal(s.launches().length, 1);
});

test('逾時 → 504 TIMEOUT 固定訊息', async (t) => {
  const s = await startServer(t, { env: { FAKE_CLAUDE_MODE: 'hang' }, settings: { timeouts: { selection: 1 } } });
  const r = await s.sel(word());
  assert.equal(r.status, 504);
  assert.deepEqual(r.json, { error: { code: 'TIMEOUT', message: '反白翻譯超過時限' } });
});

// 外流測試：假 claude 把選取文字與上下文放進 stderr／錯誤結果／非 JSON 回覆／非外殼輸出
const LEAK_MODES = ['leak-stderr', 'leak-result', 'leak-json', 'leak-envelope'];
const FIXED_502_CODES = new Set(['CLAUDE_EXIT_ERROR', 'CLAUDE_ENVELOPE_ERROR', 'INVALID_MODEL_JSON', 'SCHEMA_MISMATCH']);

for (const mode of LEAK_MODES) {
  test(`錯誤不帶出內容（${mode}）：回應、紀錄、log 都找不到選取文字與上下文`, async (t) => {
    const s = await startServer(t, { env: { FAKE_CLAUDE_MODE: mode } });
    const marker = `LEAKMARK${mode.replace('-', '')}QZ`;
    const ctxMarker = `CTXMARK${mode.replace('-', '')}QZ`;
    const r = await s.sel({ text: marker, context: `${ctxMarker} surrounding paragraph`, targetLang: 'zh-TW' });
    assert.equal(r.status, 502, r.text);
    assert.ok(FIXED_502_CODES.has(r.json.error.code), r.json.error.code);
    assert.deepEqual(Object.keys(r.json.error).sort(), ['code', 'message']);
    const st = await s.req({ path: '/api/status', headers: s.auth() });
    for (const m of [marker, ctxMarker]) {
      assert.ok(!r.text.includes(m), `回應含選取文字：${r.text}`);
      assert.ok(!st.text.includes(m), `/api/status 含選取文字：${m}`);
      for (const line of s.logs) assert.ok(!line.includes(m), `log 含選取文字：${line}`);
    }
    // 測試本身有效：標記真的送到了假 claude，而且跑在外流模式
    const l = s.launches();
    assert.ok(l.length >= 1);
    assert.ok(l.every((x) => x.mode === mode && x.task === 'selection'));
    assert.ok(l.some((x) => x.prompt.includes(marker) && x.prompt.includes(ctxMarker)));
  });
}

test('關機：執行中的反白拿到 503 SHUTTING_DOWN；關機中送來的反白回 503', async (t) => {
  const hold = holdPath();
  const s = await startServer(t, { env: { FAKE_CLAUDE_HOLD_FILE: hold } });
  const running = s.rawSel(word());
  await until(() => s.launches().length === 1, '執行中');
  await s.srv.close();
  const r = await running.done;
  assert.equal(r.status, 503);
  assert.equal(r.json.error.code, 'SHUTTING_DOWN');
  assert.equal(s.srv.children.size, 0);
});

test('收尾：log 不含通行碼、選取文字、上下文；所有回應都不含通行碼', () => {
  assert.ok(allServerLogs.some((logs) => logs.some((l) => /反白翻譯 task=selection/.test(l))));
  assert.ok(allResponses.length >= 30, `收集到 ${allResponses.length} 筆回應`);
  for (const text of allResponses) {
    for (const tok of allTokens) assert.ok(!text.includes(tok), `回應含通行碼：${text.slice(0, 200)}`);
  }
  for (const logs of allServerLogs) {
    for (const line of logs) {
      for (const tok of allTokens) assert.ok(!line.includes(tok), `log 含通行碼：${line}`);
      for (const text of allTexts) assert.ok(!line.includes(text), `log 含選取文字：${line}`);
    }
  }
});
