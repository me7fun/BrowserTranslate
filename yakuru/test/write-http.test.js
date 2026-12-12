'use strict';
// 寫作輔助的 HTTP 測試：POST /write（只有同步端點、沒有快取、不記翻譯紀錄、write.enabled 關著回 403）。
// claude 指向假替身；用 FAKE_CLAUDE_HOLD_FILE 控制「還沒寫完」。寫法照 input-http.test.js。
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
const PATH = '/write';

let root;
const allServerLogs = [];
const allTokens = [];
const allTexts = new Set();
const allResponses = []; // 這個檔不呼叫 GET /api/settings：任何回應都不該含通行碼（PUT /api/settings 的回應本來就帶通行碼，不收）

test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-write-http-test-')); });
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
  const cacheDir = path.join(dir, 'cache');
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
    configPath, cacheDir, settingsHtmlPath: path.join(dir, 'settings.html'), userscriptPath: scriptPath,
    port: 0, log, maxPending, claudeCwd: path.join(dir, 'cwd'),
    childEnv: { FAKE_CLAUDE_LOG: logFile, FAKE_CLAUDE_VERSION: 'fake-1.0.0', ...env },
  });
  t.after(() => srv.close());
  await srv.isolationReady;
  await srv.claudeReady; // 啟動時的登入確認（claude auth status）也結束：子行程計數不受它影響
  const port = srv.port;
  const s = {
    srv, port, token, logs, cacheDir,
    launches: () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
      .filter((r) => r.kind === 'json'),
    raw: (opts) => rawRequest(port, opts),
    req: (opts) => rawRequest(port, opts).done,
    auth: (extra = {}) => ({ 'X-Token': token, ...extra }),
  };
  s.write = (body, headers = s.auth()) => s.req({ method: 'POST', path: PATH, headers, body });
  s.rawWrite = (body) => s.raw({ method: 'POST', path: PATH, headers: s.auth(), body });
  s.webRaw = (body) => s.raw({ method: 'POST', path: '/translate/webpage', headers: s.auth(), body });
  s.put = (body) => s.req({ method: 'PUT', path: '/api/settings', headers: s.auth(), body, record: false });
  s.status = async () => (await s.req({ path: '/api/status', headers: s.auth() })).json;
  // 快取資料夾裡的檔案（資料夾不存在＝0 個）
  s.cacheFiles = () => {
    const out = [];
    const walk = (d) => {
      if (!fs.existsSync(d)) return;
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        if (e.isDirectory()) walk(path.join(d, e.name));
        else out.push(path.join(d, e.name));
      }
    };
    walk(cacheDir);
    return out;
  };
  return s;
}

function rawRequest(port, { method = 'GET', path: p = '/', headers = {}, body, record = true } = {}) {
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
        if (record) allResponses.push(text);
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
// 每筆用不同的草稿（與參考內容），並記下來檢查 log 不含輸入文字
function msg(label = '寫作草稿', extra = {}) {
  seq += 1;
  const text = `${label}第${seq}段QZ`;
  allTexts.add(text);
  return { action: 'polish', text, ...extra };
}
function withRef(label = '寫作要點') {
  const m = msg(label, { action: 'compose' });
  const reference = `對方來信第${seq}封RFQZ`;
  allTexts.add(reference);
  return { ...m, reference };
}
function para() {
  seq += 1;
  const text = `Web paragraph ${seq} of the page.`;
  allTexts.add(text);
  return { items: [{ id: `p${seq}`, text }], targetLang: 'zh-TW' };
}
const promptInput = (row) => JSON.parse(row.prompt.match(/<input>\n([\s\S]*?)\n<\/input>/)[1]);

// ---------------------------------------------------------------------------

test('安全：沒通行碼／錯通行碼／只帶同源標頭／跨站來源 → 401；偽造 Host → 403；非 JSON → 415；GET → 405；帶通行碼時 Origin 不影響；不加 CORS；沒有交件／取件端點', async (t) => {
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
    const a = await s.write(msg(), c.headers);
    assert.equal(a.status, c.expect, c.label);
    if (c.code) assert.equal(a.json.error.code, c.code, c.label);
    // 與輸入框翻譯端點的反應相同
    const b = await s.req({ method: 'POST', path: '/translate/input', headers: c.headers, body: msg() });
    assert.equal(b.status, a.status, `${c.label}：與輸入框端點不同`);
    assert.deepEqual(b.json, a.json, `${c.label}：錯誤內容與輸入框端點不同`);
  }
  const ok = await s.write(msg(), s.auth(crossSite));
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.headers['access-control-allow-origin'], undefined);
  assert.equal(ok.headers['cache-control'], 'no-store');
  assert.equal(ok.headers['x-content-type-options'], 'nosniff');
  const get = await s.req({ path: PATH, headers: s.auth() });
  assert.equal(get.status, 405);
  assert.equal(get.headers.allow, 'POST');
  // 沒通過檢查的都沒有啟動 claude：只有最後那筆帶通行碼的寫作請求
  assert.equal(s.launches().length, 1);
  assert.equal(s.launches()[0].task, 'write');
  for (const p of ['/write/submit', '/write/poll', '/translate/write']) {
    assert.equal((await s.req({ method: 'POST', path: p, headers: s.auth(), body: msg() })).status, 404, p);
  }
});

test('總開關（修訂 15）：write.enabled 為 false → 403 FEATURE_DISABLED 固定訊息、不排隊、不呼叫 claude；通行碼與內容型別檢查仍在它前面；打開後恢復', async (t) => {
  const s = await startServer(t, { settings: { write: { enabled: false } } });
  const r = await s.write(msg());
  assert.equal(r.status, 403, r.text);
  assert.deepEqual(r.json, { error: { code: 'FEATURE_DISABLED', message: '寫作輔助已在設定裡關閉' } });
  // 請求內容不合法也是 403（先看開關，不驗內容）
  assert.equal((await s.write({ action: 'nope' })).json.error.code, 'FEATURE_DISABLED');
  // 沒通行碼仍是 401、內容型別錯仍是 415
  assert.equal((await s.write(msg(), {})).status, 401);
  assert.equal((await s.write(msg(), s.auth({ 'Content-Type': 'text/plain' }))).status, 415);
  assert.equal(s.launches().length, 0, '關著時不呼叫 claude');
  assert.deepEqual((await s.status()).queue, { active: 0, pending: 0, maxConcurrency: 4 });
  assert.equal(s.logs.some((l) => /task=write/.test(l)), false, '不寫 task=write 的 log');
  // 其他用途不受影響
  assert.equal((await s.req({ method: 'POST', path: '/translate/input', headers: s.auth(), body: msg() })).status, 200);
  // 設定頁打開後下一筆就能用
  const put = await s.put({ write: { enabled: true } });
  assert.equal(put.status, 200, put.text);
  const ok = await s.write(msg());
  assert.equal(ok.status, 200, ok.text);
  assert.deepEqual(s.launches().map((x) => x.task), ['input', 'write']);
  // 再關掉：馬上回 403
  assert.equal((await s.put({ write: { enabled: false } })).status, 200);
  assert.equal((await s.write(msg())).status, 403);
  assert.equal(s.launches().length, 2);
});

test('成功：200 只回 { text }、沒有 X-Cache；同一段再送照樣呼叫 claude；翻譯紀錄是空的、快取資料夾 0 個檔案；log 不含草稿、參考內容與輸出', async (t) => {
  const s = await startServer(t);
  const m = withRef();
  const a = await s.write({ ...m, url: 'https://ignored.example/', pageTitle: 'ignored', cache: true, history: true });
  assert.equal(a.status, 200, a.text);
  assert.deepEqual(a.json, { text: `寫:${m.text}` });
  assert.equal(a.headers['x-cache'], undefined, '沒有快取就不設 X-Cache');
  const b = await s.write(m);
  assert.equal(b.status, 200);
  assert.deepEqual(b.json, a.json);
  assert.equal(b.headers['x-cache'], undefined);
  assert.equal(s.launches().length, 2, '沒有快取：同一段再送照樣呼叫 claude');
  const first = s.launches()[0];
  assert.deepEqual(promptInput(first), { action: 'compose', targetLang: 'auto', tone: 'neutral', text: m.text, reference: m.reference });
  assert.ok(!first.prompt.includes('ignored'), '多的欄位不進提示詞');

  const st = await s.status();
  assert.deepEqual(st.history, [], '不寫翻譯紀錄');
  assert.equal(st.cache.files, 0);
  assert.deepEqual(s.cacheFiles(), [], '快取資料夾 0 個檔案');
  assert.equal(s.srv.history.list().length, 0);
  // log 有開始與結束那一行（task=write、動作、字數），不含草稿、參考內容與輸出
  const head = `task=write action=compose model=sonnet chars=${m.text.length} refChars=${m.reference.length}`;
  assert.ok(s.logs.some((l) => l.endsWith(`寫作開始 ${head}`)), s.logs.join('\n'));
  assert.ok(s.logs.some((l) => new RegExp(`寫作輔助 ${head} durationMs=\\d+ result=ok retried=false inputTokens=10 outputTokens=5$`).test(l)), s.logs.join('\n'));
  for (const line of s.logs) {
    for (const x of [m.text, m.reference, a.json.text]) assert.ok(!line.includes(x), `log 含內容：${line}`);
  }
});

test('呼叫 claude：argv 不含 --json-schema、帶完整隔離旗標、模型 sonnet；設定思考關著 → 子行程 MAX_THINKING_TOKENS=0（childEnv 帶 9999 也被蓋掉）；PUT 打開 write.thinking → 不干預（看到 9999）', async (t) => {
  const s = await startServer(t, { env: { MAX_THINKING_TOKENS: '9999' }, settings: { write: { thinking: false } } });
  assert.equal((await s.write(msg())).status, 200);
  const [row] = s.launches();
  assert.equal(row.task, 'write');
  assert.equal(row.thinkingTokens, '0');
  assert.equal(row.argv.includes('--json-schema'), false);
  const at = row.argv.indexOf('--setting-sources');
  assert.ok(at > 0);
  assert.deepEqual(row.argv.slice(at, at + ISOLATION_FLAGS.length), [...ISOLATION_FLAGS]);
  assert.equal(row.argv[row.argv.indexOf('--model') + 1], 'sonnet');

  assert.equal((await s.put({ write: { thinking: true }, models: { write: 'haiku' } })).status, 200);
  assert.equal((await s.write(msg())).status, 200);
  const row2 = s.launches()[1];
  assert.equal(row2.thinkingTokens, '9999', '開著不干預');
  assert.equal(row2.argv.includes('--json-schema'), false);
  assert.deepEqual(row2.argv.slice(row2.argv.indexOf('--setting-sources'), row2.argv.indexOf('--setting-sources') + ISOLATION_FLAGS.length), [...ISOLATION_FLAGS]);
  assert.equal(row2.argv[row2.argv.indexOf('--model') + 1], 'haiku');
});

test('思考預設開著：設定沒改過 → 不干預子行程的 MAX_THINKING_TOKENS（childEnv 帶 9999 就看到 9999）', async (t) => {
  const s = await startServer(t, { env: { MAX_THINKING_TOKENS: '9999' } });
  assert.equal((await s.write(msg())).status, 200);
  const [row] = s.launches();
  assert.equal(row.task, 'write');
  assert.equal(row.thinkingTokens, '9999');
  assert.equal(row.argv.includes('--json-schema'), false);
});

test('預設語言與語氣：省略 → 設定的 write.targetLang／write.tone（預設 auto／neutral；PUT 改成 en／formal 後下一筆就用）；請求明確寫的優先；null 等於省略', async (t) => {
  const s = await startServer(t);
  const pick = (i) => { const x = promptInput(s.launches()[i]); return [x.targetLang, x.tone]; };
  assert.equal((await s.write(msg())).status, 200);
  assert.deepEqual(pick(0), ['auto', 'neutral']);
  assert.equal((await s.put({ write: { targetLang: 'en', tone: 'formal' } })).status, 200);
  assert.equal((await s.write(msg())).status, 200);
  assert.deepEqual(pick(1), ['en', 'formal']);
  assert.equal((await s.write(msg('草稿', { targetLang: 'ja', tone: 'casual' }))).status, 200);
  assert.deepEqual(pick(2), ['ja', 'casual']);
  assert.equal((await s.write(msg('草稿', { targetLang: null, tone: null }))).status, 200);
  assert.deepEqual(pick(3), ['en', 'formal']);
  // 不合法的設定值存不進去
  assert.equal((await s.put({ write: { tone: 'angry' } })).status, 400);
  assert.equal((await s.put({ write: { shortcut: 'Alt+E' } })).status, 400);
});

test('短要點寫出 2000 字長文 → 200、一次通過（沒有和輸入長度相關的比例上限）', async (t) => {
  const s = await startServer(t, { env: { FAKE_CLAUDE_MODE: 'long-compose' } });
  const r = await s.write({ action: 'compose', text: '答應開會。' });
  assert.equal(r.status, 200, r.text.slice(0, 200));
  assert.equal(r.json.text, 'C'.repeat(2000));
  assert.deepEqual(s.launches().map((x) => x.retry), [false]);
});

test('模型輸出錯誤碼分開（修訂 19）：不是 JSON → 502 INVALID_MODEL_JSON；欄位不符 → 502 SCHEMA_MISMATCH；超過 20000 字 → 502 SCHEMA_MISMATCH；各重試一次、失敗也不寫紀錄', async (t) => {
  for (const [mode, code, message] of [
    ['bad-always', 'INVALID_MODEL_JSON', '模型回覆不是合法的 JSON'],
    ['schema-always', 'SCHEMA_MISMATCH', '模型回覆的格式不符合要求'],
    ['too-long-always', 'SCHEMA_MISMATCH', '模型回覆的格式不符合要求'],
    ['empty-always', 'SCHEMA_MISMATCH', '模型回覆的格式不符合要求'],
  ]) {
    const s = await startServer(t, { env: { FAKE_CLAUDE_MODE: mode } });
    const r = await s.write(msg());
    assert.equal(r.status, 502, `${mode}：${r.text}`);
    assert.deepEqual(r.json, { error: { code, message } }, mode);
    assert.deepEqual(s.launches().map((x) => x.retry), [false, true], `${mode}：重試一次`);
    assert.deepEqual((await s.status()).history, [], `${mode}：失敗也不寫紀錄`);
    assert.deepEqual(s.cacheFiles(), [], `${mode}：快取資料夾 0 個檔案`);
  }
});

test('驗證：400（缺欄、型別、空白含全形空白、action／targetLang／tone 不合法）、413（text 超過 4000、reference 超過 6000）、壞 JSON、空內容；錯誤不含輸入文字；不啟動 claude', async (t) => {
  const s = await startServer(t);
  const MARK = 'ZQXJwrtmarker';
  const bad400 = [
    {}, { text: MARK }, { action: 'polish' }, { action: 'polish', text: 5 }, { action: 'polish', text: null },
    { action: 'polish', text: '' }, { action: 'polish', text: '   ' }, { action: 'polish', text: '　　' }, [MARK],
    { action: MARK, text: MARK }, { action: 'polish', text: MARK, targetLang: 'fr' }, { action: 'polish', text: MARK, targetLang: MARK },
    { action: 'polish', text: MARK, tone: MARK }, { action: 'compose', text: MARK, reference: 5 },
  ];
  for (const body of bad400) {
    const r = await s.write(body);
    assert.equal(r.status, 400, JSON.stringify(body).slice(0, 80));
    assert.equal(r.json.error.code, 'INVALID_REQUEST');
    assert.ok(!r.text.includes(MARK), `400 回應含輸入文字：${r.text}`);
  }
  for (const body of [
    { action: 'polish', text: `${MARK}${'x'.repeat(4001 - MARK.length)}` },
    { action: 'compose', text: MARK, reference: `${MARK}${'r'.repeat(6001 - MARK.length)}` },
  ]) {
    const big = await s.write(body);
    assert.equal(big.status, 413);
    assert.equal(big.json.error.code, 'PAYLOAD_TOO_LARGE');
    assert.ok(!big.text.includes(MARK));
  }
  const nonJson = await s.write('{oops');
  assert.equal(nonJson.status, 400);
  assert.equal(nonJson.json.error.code, 'INVALID_JSON');
  const emptyBody = await s.req({ method: 'POST', path: PATH, headers: s.auth({ 'Content-Type': 'application/json' }) });
  assert.equal(emptyBody.status, 400);
  assert.equal(s.launches().length, 0, '不合法的請求不啟動 claude');
  // 上限本身合法
  const atLimit = await s.write({ action: 'compose', text: 'y'.repeat(4000), reference: 'z'.repeat(6000) });
  assert.equal(atLimit.status, 200, atLimit.text.slice(0, 200));
  assert.equal(atLimit.json.text, `寫:${'y'.repeat(4000)}`);
  assert.equal(promptInput(s.launches()[0]).reference, 'z'.repeat(6000));
});

test('插隊：網頁翻譯佔滿名額且有人排隊時，寫作輔助立刻用臨時名額開始，網頁那筆仍在排隊', async (t) => {
  const hold = holdPath();
  const s = await startServer(t, { env: { FAKE_CLAUDE_HOLD_FILE: hold }, settings: { concurrency: 1 } });
  const w1 = s.webRaw(para());
  await until(() => s.launches().length === 1, '網頁第一筆執行中');
  const w2 = s.webRaw(para());
  await until(async () => (await s.status()).queue.pending === 1, '網頁第二筆排隊中');
  const wr = s.rawWrite(msg());
  await until(() => s.launches().length === 2, '寫作輔助開始');
  assert.equal(s.launches()[1].task, 'write');
  assert.deepEqual((await s.status()).queue, { active: 2, pending: 1, maxConcurrency: 1 });
  fs.writeFileSync(hold, '');
  const [r1, r2, r3] = await Promise.all([w1.done, w2.done, wr.done]);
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
  const r = await s.write(msg());
  assert.equal(r.status, 503);
  assert.deepEqual(r.json, { error: { code: 'QUEUE_FULL', message: '排隊中的翻譯太多了，請稍後再試' } });
  fs.writeFileSync(hold, '');
  await Promise.all([w1.done, w2.done]);
  assert.equal(s.launches().length, 2, '被拒的寫作請求沒有啟動 claude');
});

test('斷線：排隊中的寫作請求用戶端斷線 → job.cancel() 取消，假替身沒被啟動', async (t) => {
  const hold = holdPath();
  const s = await startServer(t, { env: { FAKE_CLAUDE_HOLD_FILE: hold }, settings: { concurrency: 1 } });
  // 一般名額與臨時名額都佔住，第三筆才會排隊
  const a = s.rawWrite(msg());
  const b = s.rawWrite(msg());
  await until(() => s.launches().length === 2, '兩筆執行中');
  const c = s.rawWrite(withRef());
  c.done.catch(() => {});
  await until(async () => (await s.status()).queue.pending === 1, '第三筆排隊中');
  c.req.destroy();
  await until(async () => (await s.status()).queue.pending === 0, '伺服器發現斷線並取消');
  fs.writeFileSync(hold, '');
  assert.equal((await a.done).status, 200);
  assert.equal((await b.done).status, 200);
  assert.equal(s.launches().length, 2, '被取消的那筆沒有啟動 claude');
  assert.ok(s.logs.some((l) => /寫作輔助 task=write action=compose .*result=CANCELLED/.test(l)), s.logs.join('\n'));
  assert.deepEqual((await s.status()).history, []);
});

test('逾時 → 504 TIMEOUT 固定訊息', async (t) => {
  const s = await startServer(t, { env: { FAKE_CLAUDE_MODE: 'hang' }, settings: { timeouts: { write: 1 } } });
  const r = await s.write(msg());
  assert.equal(r.status, 504);
  assert.deepEqual(r.json, { error: { code: 'TIMEOUT', message: '寫作輔助超過時限' } });
});

// 外流測試：假 claude 把草稿與參考內容放進 stderr／錯誤結果／非 JSON 回覆／非外殼輸出
const LEAK_MODES = ['leak-stderr', 'leak-result', 'leak-json', 'leak-envelope'];
const FIXED_502_CODES = new Set(['CLAUDE_EXIT_ERROR', 'CLAUDE_ENVELOPE_ERROR', 'INVALID_MODEL_JSON', 'SCHEMA_MISMATCH']);

for (const mode of LEAK_MODES) {
  test(`錯誤不帶出內容（${mode}）：回應、/api/status、log 都找不到草稿與參考內容`, async (t) => {
    const s = await startServer(t, { env: { FAKE_CLAUDE_MODE: mode } });
    const marker = `LEAKMARK${mode.replace('-', '')}QZ`;
    const refMarker = `REFMARK${mode.replace('-', '')}QZ`;
    const r = await s.write({ action: 'compose', text: `${marker} 私人草稿`, reference: `${refMarker} 對方的私信` });
    assert.equal(r.status, 502, r.text);
    assert.ok(FIXED_502_CODES.has(r.json.error.code), r.json.error.code);
    assert.deepEqual(Object.keys(r.json.error).sort(), ['code', 'message']);
    const st = await s.req({ path: '/api/status', headers: s.auth() });
    for (const m of [marker, refMarker]) {
      assert.ok(!r.text.includes(m), `回應含輸入文字：${r.text}`);
      assert.ok(!st.text.includes(m), '/api/status 含輸入文字');
      for (const line of s.logs) assert.ok(!line.includes(m), `log 含輸入文字：${line}`);
    }
    // 測試本身有效：標記真的送到了假 claude，而且跑在外流模式
    const l = s.launches();
    assert.ok(l.length >= 1);
    assert.ok(l.every((x) => x.mode === mode && x.task === 'write'));
    assert.ok(l.some((x) => x.prompt.includes(marker) && x.prompt.includes(refMarker)));
  });
}

test('關機：執行中的寫作請求拿到 503 SHUTTING_DOWN；子行程清掉', async (t) => {
  const hold = holdPath();
  const s = await startServer(t, { env: { FAKE_CLAUDE_HOLD_FILE: hold } });
  const running = s.rawWrite(msg());
  await until(() => s.launches().length === 1, '執行中');
  await s.srv.close();
  const r = await running.done;
  assert.equal(r.status, 503);
  assert.equal(r.json.error.code, 'SHUTTING_DOWN');
  assert.equal(s.srv.children.size, 0);
});

test('收尾：log 不含通行碼與草稿、參考內容、輸出；所有回應都不含通行碼', () => {
  assert.ok(allServerLogs.some((logs) => logs.some((l) => /寫作輔助 task=write/.test(l))));
  assert.ok(allResponses.length >= 30, `收集到 ${allResponses.length} 筆回應`);
  for (const text of allResponses) {
    for (const tok of allTokens) assert.ok(!text.includes(tok), `回應含通行碼：${text.slice(0, 200)}`);
  }
  for (const logs of allServerLogs) {
    for (const line of logs) {
      for (const tok of allTokens) assert.ok(!line.includes(tok), `log 含通行碼：${line}`);
      for (const text of allTexts) {
        assert.ok(!line.includes(text), `log 含輸入文字：${line}`);
        assert.ok(!line.includes(`寫:${text}`), `log 含輸出：${line}`);
      }
    }
  }
});
