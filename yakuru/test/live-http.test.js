'use strict';
// 直播字幕端點（POST /translate/live/start｜chunk｜poll｜stop）的 HTTP 測試：
// Whisper 用假 worker（test-fixtures/fake-whisper.js），claude 用假替身的常駐模式（test-fixtures/fake-claude.js）；
// 不呼叫真的 python、Whisper 或 claude。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const net = require('node:net');

const { createServer } = require('../server');
const { defaultConfig, deepMerge } = require('../config');
const { WARMUP_TEXT } = require('../live-claude');
const { defaultCommand: haasDefaultCommand } = require('../haas-host');
const { haasSpeechDir, haasModelDir, haasModelFile } = require('../component-paths');

const FAKE_CLAUDE = path.join(__dirname, '..', 'test-fixtures', 'fake-claude.js');
const FAKE_WHISPER = path.join(__dirname, '..', 'test-fixtures', 'fake-whisper.js');
const FAKE_LLAMA = path.join(__dirname, '..', 'test-fixtures', 'fake-llama-server.js');
const FAKE_SPEECH = path.join(__dirname, '..', 'test-fixtures', 'fake-speech.js');
const PATHS = ['/translate/live/start', '/translate/live/chunk', '/translate/live/poll', '/translate/live/stop'];

let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-live-http-')); });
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

async function fastKill(child) {
  if (child.exitCode === null && child.signalCode === null) {
    const closed = new Promise((r) => child.once('close', r));
    try { child.kill(); } catch { /* ignore */ }
    await Promise.race([closed, sleep(3000)]);
  }
  return { clean: true };
}

const SPEECH = (label, ms = 500) => {
  const b = Buffer.alloc(ms * 32, 1);
  b.write(`QZTEXT:${label}|`, 0, 'utf8');
  return b.toString('base64');
};
const SILENCE = (ms = 500) => Buffer.alloc(ms * 32).toString('base64');

const bodiesSeen = [];
async function startServer(t, { env = {}, settings = {}, fakeWorker = true, liveLimits = {}, plamo = {}, extra = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(root, 'srv-'));
  const configPath = path.join(dir, 'config.json');
  const token = `QZTOKEN${crypto.randomBytes(24).toString('hex')}`;
  const cfg = deepMerge(defaultConfig(), { token, claude: { command: process.execPath, argsPrefix: [FAKE_CLAUDE] }, ...settings });
  fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2));
  const scriptPath = path.join(dir, 'translate.user.js');
  fs.writeFileSync(scriptPath, '// ==UserScript==\n// @version 1.0.0\n// ==/UserScript==\n');
  const claudeLog = path.join(dir, 'fake-claude.log');
  const whisperLog = path.join(dir, 'fake-whisper.log');
  const logs = [];
  const log = { info: (m) => logs.push(String(m)), warn: (m) => logs.push(String(m)) };
  const cacheDir = path.join(dir, 'cache');
  const claudeCwd = path.join(dir, 'cwd');
  const srv = await createServer({
    configPath, cacheDir, settingsHtmlPath: path.join(dir, 'settings.html'), userscriptPath: scriptPath,
    port: 0, log, claudeCwd, killTree: fastKill, // 真的殺樹（列行程）由 live-claude.test.js 測
    // 預熱池（網頁翻譯用）關掉：它的啟動自檢行程會短暫出現在 children，這裡的子行程計數只看直播（預熱池由 claude-pool.test.js 測）
    warmPool: { disabled: true },

    childEnv: { FAKE_CLAUDE_LOG: claudeLog, FAKE_CLAUDE_VERSION: 'fake-1.0.0', FAKE_WHISPER_LOG: whisperLog, ...env },
    liveWorkerCommand: fakeWorker ? () => ({ command: process.execPath, args: [FAKE_WHISPER], checkExists: true }) : undefined,
    liveLimits: { whisper: { shutdownGraceMs: 1000, ...(liveLimits.whisper || {}) }, session: liveLimits.session, claude: liveLimits.claude, plamo: { healthIntervalMs: 10, ...(liveLimits.plamo || {}) }, plamoHost: liveLimits.plamoHost },
    // 快速模式一律用假 llama-server 與注入的可用性（這台機器的預設位置可能真的有執行檔與模型）
    livePlamoCommand: (c, port) => ({ command: process.execPath, args: [FAKE_LLAMA, '--host', '127.0.0.1', '--port', String(port)], checkExists: [] }),
    livePlamoAvailability: () => ({ serverPath: 'QZPLAMOSERVER', modelPath: 'QZPLAMOMODEL', serverFound: plamo.serverFound !== false, modelFound: plamo.modelFound !== false }),
    ...extra,
  });
  t.after(() => srv.close());
  await srv.isolationReady;
  await srv.claudeReady; // 啟動時的登入確認（claude auth status）也結束：子行程計數不受它影響
  const rows = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  const s = {
    srv, port: srv.port, token, logs, configPath, cacheDir, claudeCwd, dir,
    claudeRows: () => rows(claudeLog),
    whisperRows: () => rows(whisperLog),
    req: async (opts) => { const r = await rawRequest(srv.port, opts); bodiesSeen.push(r.text); return r; },
    auth: (extra = {}) => ({ 'X-Token': token, ...extra }),
  };
  s.post = (p, body, headers = s.auth()) => s.req({ method: 'POST', path: p, headers, body });
  s.start = (body = {}) => s.post('/translate/live/start', body);
  s.chunk = (sessionId, seq, pcmBase64) => s.post('/translate/live/chunk', { sessionId, seq, sampleRate: 16000, pcmBase64 });
  s.poll = (sessionId, after = 0, waitMs) => s.post('/translate/live/poll', { sessionId, after, ...(waitMs !== undefined ? { waitMs } : {}) });
  s.stop = (sessionId) => s.post('/translate/live/stop', { sessionId });
  s.waitReady = async (sessionId) => {
    await until(async () => (await s.poll(sessionId)).json.state === 'ready', 'state ready');
  };
  return s;
}

// ---------------------------------------------------------------------------

test('安全：四個端點沒通行碼／錯通行碼／只有同源標頭都 401、Host 不對 403、非 JSON 415、GET 405；不啟動任何行程', async (t) => {
  const s = await startServer(t);
  for (const p of PATHS) {
    const b = p.endsWith('start') ? {} : { sessionId: '0'.repeat(32) };
    for (const headers of [{}, { 'X-Token': 'wrong' }, { 'Sec-Fetch-Site': 'same-origin', Origin: `http://127.0.0.1:${s.port}` }]) {
      assert.equal((await s.post(p, b, headers)).status, 401, `${p} ${JSON.stringify(headers)}`);
    }
    assert.equal((await s.post(p, b, s.auth({ Host: `evil.com:${s.port}` }))).status, 403);
    assert.equal((await s.req({ method: 'POST', path: p, headers: s.auth({ 'Content-Type': 'text/plain' }), body: JSON.stringify(b) })).status, 415);
    assert.equal((await s.req({ path: p, headers: s.auth() })).status, 405);
  }
  assert.equal(s.whisperRows().length, 0);
  assert.equal(s.claudeRows().filter((r) => r.kind === 'live').length, 0);
});

test('完整流程（ticketMode 關著也能用）：/start 立即回 → 變 ready → /chunk 202 → /poll 領到 { src, dst, lang } → /stop', async (t) => {
  const s = await startServer(t);
  const st = await s.start({ targetLang: 'zh-TW' });
  assert.equal(st.status, 200, st.text);
  assert.match(st.json.sessionId, /^[0-9a-f]{32}$/);
  assert.ok(['isolation-check', 'loading', 'ready'].includes(st.json.state), st.json.state);
  const id = st.json.sessionId;
  await s.waitReady(id);
  const launch = s.whisperRows().find((r) => r.kind === 'launch');
  assert.deepEqual(launch.argv.slice(-4), ['--model', 'large-v3-turbo', '--device', 'auto']);
  assert.equal(launch.offline, '1');

  const c1 = await s.chunk(id, 0, SPEECH('こんにちは'));
  assert.equal(c1.status, 202, c1.text);
  assert.deepEqual([c1.json.accepted, c1.json.state, c1.json.whisperState, c1.json.device], [true, 'ready', 'ready', 'cuda']);
  await s.chunk(id, 1, SPEECH('世界'));
  await s.chunk(id, 2, SILENCE());
  let got;
  await until(async () => { got = (await s.poll(id, 0)).json; return got.items.length === 1; }, 'item');
  assert.deepEqual(got.items[0], { id: 1, src: 'こんにちは世界', dst: '譯:こんにちは世界', lang: 'ja', skipped: false, error: null, audioMs: 1000 });
  assert.equal(got.cursor, 1);
  assert.deepEqual(Object.keys(got).sort(), ['cursor', 'device', 'droppedMs', 'errorCode', 'items', 'state', 'whisperState']);
  const lives = s.claudeRows().filter((r) => r.kind === 'live');
  assert.equal(lives.length, 1);
  assert.equal(lives[0].thinkingTokens, '0');

  const stop = await s.stop(id);
  assert.deepEqual([stop.status, stop.json], [200, { ok: true }]);
  assert.equal((await s.poll(id)).status, 404);
  assert.equal((await s.stop(id)).status, 200, '冪等');
  assert.equal(s.srv.history.list().length, 0, '直播字幕不寫翻譯紀錄');
});

test('YouTube 一般影片（plans/imt-lite-vod-speech.md 包 3）：/start mode:vod → 回應多 mode；不認得的 mode → 400；/chunk 帶 seg → worker 收到 vod／seg；/poll flushSeg → 回 flushed、切出最後一句（項目帶 span）、settled 推到最後一塊結尾', async (t) => {
  const s = await startServer(t);
  assert.equal((await s.start({ mode: 'bogus' })).status, 400);
  const st = await s.start({ targetLang: 'zh-TW', mode: 'vod' });
  assert.equal(st.status, 200, st.text);
  assert.equal(st.json.mode, 'vod');
  const id = st.json.sessionId;
  await s.waitReady(id);
  const chunk = (seq, pcmBase64, seg) => s.post('/translate/live/chunk', { sessionId: id, seq, sampleRate: 16000, pcmBase64, seg });
  assert.equal((await chunk(0, SPEECH('こんにちは'), 1)).status, 202);
  assert.equal((await chunk(1, SPEECH('世界'), 1)).status, 202);
  const f = await s.post('/translate/live/poll', { sessionId: id, after: 0, flushSeg: 1 });
  assert.equal(f.status, 200, f.text);
  assert.equal(f.json.flushed, 1);
  let got;
  await until(async () => { got = (await s.poll(id, 0)).json; return got.items.length === 1 && got.settled && got.settled.seq === 1; }, 'flush 切出的那句');
  assert.deepEqual(got.items[0], { id: 1, src: 'こんにちは世界', dst: '譯:こんにちは世界', lang: 'ja', skipped: false, error: null, audioMs: 1000, span: { startSeq: 0, startMs: 0, endSeq: 1, endMs: 500 } });
  assert.deepEqual(got.settled, { seq: 1, ms: 500 });
  const audio = s.whisperRows().filter((r) => r.kind === 'audio');
  assert.deepEqual(audio.map((r) => [r.vod, r.seg]), [[true, 1], [true, 1]]);
  assert.deepEqual(s.whisperRows().filter((r) => r.kind === 'flush').map((r) => [r.seg]), [[1]]);
});

for (const [label, languageLock, wantLangs] of [
  ['預設不固定語言：每段都不帶 language', undefined, [null, null, null, null, null, null]],
  ['語言固定開關打開時：前 2 段日文一致後，之後的音訊帶 language=ja', true, [null, null, null, null, 'ja', 'ja']],
]) test(`2b#3＋#4：/start 自檢通過後就預熱常駐 claude（第一句沿用同一個行程）；${label}`, async (t) => {
  const s = await startServer(t, languageLock ? { liveLimits: { session: { languageLock } } } : {});
  const id = (await s.start()).json.sessionId;
  await s.waitReady(id);
  await until(() => s.claudeRows().some((r) => r.kind === 'live-turn' && r.text === WARMUP_TEXT), '暖機那一句');
  assert.equal(s.claudeRows().filter((r) => r.kind === 'live').length, 1, '還沒送音訊就已經開好 claude');
  let seq = 0;
  for (const [i, word] of ['こんにちは', '世界', 'ありがとう'].entries()) {
    await s.chunk(id, seq++, SPEECH(word));
    await s.chunk(id, seq++, SILENCE());
    await until(async () => (await s.poll(id)).json.items.length === i + 1, `第 ${i + 1} 句`);
  }
  await until(async () => (await s.poll(id)).json.items.length === 3, '3 句');
  const items = (await s.poll(id)).json.items;
  assert.deepEqual(items.map((i) => i.dst), ['譯:こんにちは', '譯:世界', '譯:ありがとう']);
  assert.equal(s.claudeRows().filter((r) => r.kind === 'live').length, 1, '第一句沿用暖機的行程');
  const audio = s.whisperRows().filter((r) => r.kind === 'audio');
  assert.deepEqual(audio.map((r) => r.language ?? null), wantLangs);
});

test('請求驗證：缺內容 400、sampleRate 不對 400、超過 2 秒 413、seq 不遞增 400、不認得的會話 404', async (t) => {
  const s = await startServer(t);
  const { sessionId: id } = (await s.start()).json;
  assert.equal((await s.req({ method: 'POST', path: '/translate/live/chunk', headers: s.auth({ 'Content-Type': 'application/json' }) })).status, 400);
  assert.equal((await s.post('/translate/live/chunk', { sessionId: id, seq: 0, sampleRate: 48000, pcmBase64: SILENCE() })).status, 400);
  const big = await s.chunk(id, 0, Buffer.alloc(3 * 32000).toString('base64'));
  assert.equal(big.status, 413);
  assert.equal(big.json.error.code, 'PAYLOAD_TOO_LARGE');
  await s.waitReady(id);
  assert.equal((await s.chunk(id, 5, SILENCE())).status, 202);
  assert.equal((await s.chunk(id, 5, SILENCE())).status, 400);
  const unknown = await s.chunk('f'.repeat(32), 0, SILENCE());
  assert.deepEqual([unknown.status, unknown.json.error.code], [404, 'SESSION_NOT_FOUND']);
  assert.equal((await s.post('/translate/live/poll', { sessionId: id, waitMs: 5000 })).status, 400);
});

test('同時只一個會話：第二個 /start 取代第一個（舊的 409 SESSION_REPLACED）；claude 換新行程', async (t) => {
  const s = await startServer(t);
  const a = (await s.start()).json.sessionId;
  await s.waitReady(a);
  await s.chunk(a, 0, SPEECH('A'));
  await s.chunk(a, 1, SILENCE());
  await until(async () => (await s.poll(a)).json.items.length === 1, 'A 的結果');
  const b = (await s.start()).json.sessionId;
  const old = await s.poll(a);
  assert.deepEqual([old.status, old.json.error.code], [409, 'SESSION_REPLACED']);
  assert.equal((await s.chunk(a, 2, SILENCE())).status, 409);
  await s.waitReady(b);
  await s.chunk(b, 0, SPEECH('B'));
  await s.chunk(b, 1, SILENCE());
  await until(async () => (await s.poll(b)).json.items.length === 1, 'B 的結果');
  const lives = s.claudeRows().filter((r) => r.kind === 'live');
  assert.equal(lives.length, 2, '換會話時 claude 重開');
  const turns = s.claudeRows().filter((r) => r.kind === 'live-turn' && r.text !== WARMUP_TEXT);
  assert.deepEqual(turns.map((r) => [r.text, r.recent]), [['A', 0], ['B', 0]], '新會話不帶前一個頻道的語境');
});

test('停止與辨識同時：Whisper 轉文字中按停止 → 晚到的結果丟棄、claude 一句都沒收到', async (t) => {
  const hold = path.join(root, `hold-${Date.now()}`);
  const s = await startServer(t, { env: { FAKE_WHISPER_HOLD_FILE: hold } });
  const id = (await s.start()).json.sessionId;
  await s.waitReady(id);
  await s.chunk(id, 0, SPEECH('QZLATE'));
  await s.chunk(id, 1, SILENCE());
  await until(() => s.whisperRows().some((r) => r.kind === 'transcribe'), 'worker 開始轉');
  assert.equal((await s.stop(id)).status, 200);
  fs.writeFileSync(hold, '');
  await until(() => s.logs.some((l) => l.includes('event=whisper-result-stale')), '結果被丟棄');
  await sleep(100);
  assert.equal(s.claudeRows().filter((r) => r.kind === 'live-turn' && r.text !== WARMUP_TEXT).length, 0);
  assert.ok(s.whisperRows().some((r) => r.kind === 'reset'), 'worker 收到 reset');
});

test('停用：PUT live.enabled=false 立刻作廢會話並關掉 worker；之後 start／chunk／poll 403、stop 200', async (t) => {
  const s = await startServer(t);
  const id = (await s.start()).json.sessionId;
  await s.waitReady(id);
  const put = await s.req({ method: 'PUT', path: '/api/settings', headers: s.auth(), body: { live: { enabled: false } } });
  assert.equal(put.status, 200, put.text);
  await until(() => s.srv.children.size === 0 || [...s.srv.children].every((c) => c.exitCode !== null), 'worker 關掉');
  for (const [p, b] of [['/translate/live/start', {}], ['/translate/live/chunk', { sessionId: id, seq: 9, sampleRate: 16000, pcmBase64: SILENCE() }], ['/translate/live/poll', { sessionId: id }]]) {
    const r = await s.post(p, b);
    assert.deepEqual([r.status, r.json.error.code], [403, 'FEATURE_DISABLED'], p);
  }
  assert.equal((await s.stop(id)).status, 200);
  const st = await s.req({ path: '/api/status', headers: s.auth() });
  assert.equal(st.json.live.enabled, false);
  assert.equal(st.json.live.activeSessions, 0);
  assert.equal(st.json.live.whisperState, 'stopped');
});

test('pythonPath 不能經 API 改：GET 看不到；PUT／PATCH 一律 400、記憶體與檔案都不變；/api/status 唯讀顯示', async (t) => {
  const s = await startServer(t, { settings: { live: { pythonPath: 'D:\\QZVENV\\python.exe' } } });
  const g = await s.req({ path: '/api/settings', headers: s.auth() });
  assert.equal(g.json.settings.live.pythonPath, undefined);
  const before = fs.readFileSync(s.configPath, 'utf8');
  for (const body of [{ live: { pythonPath: 'C:\\evil.exe' } }, { live: { pythonPath: 'C:\\evil.exe', displayLines: 2 } }]) {
    const r = await s.req({ method: 'PUT', path: '/api/settings', headers: s.auth(), body });
    assert.equal(r.status, 400, r.text);
    assert.equal(r.json.error.code, 'INVALID_SETTINGS');
    assert.ok(r.json.error.details.some((d) => d.path === 'live.pythonPath'));
  }
  const q = await s.req({ method: 'PATCH', path: '/api/settings/quick', headers: s.auth(), body: { live: { pythonPath: 'C:\\evil.exe' } } });
  assert.equal(q.status, 400);
  assert.equal(fs.readFileSync(s.configPath, 'utf8'), before);
  assert.equal(s.srv.store.get().live.pythonPath, 'D:\\QZVENV\\python.exe');
  const ok = await s.req({ method: 'PUT', path: '/api/settings', headers: s.auth(), body: { live: { displayLines: 2, whisperModel: 'small' } } });
  assert.equal(ok.status, 200);
  assert.equal(s.srv.store.get().live.pythonPath, 'D:\\QZVENV\\python.exe');
  assert.equal(JSON.parse(fs.readFileSync(s.configPath, 'utf8')).live.pythonPath, 'D:\\QZVENV\\python.exe');
  const bad = await s.req({ method: 'PUT', path: '/api/settings', headers: s.auth(), body: { live: { whisperModel: 'tiny' } } });
  assert.equal(bad.status, 400, 'whisperModel 只收白名單');
  const st = await s.req({ path: '/api/status', headers: s.auth() });
  assert.deepEqual([st.json.live.pythonPath, st.json.live.pythonFound], ['D:\\QZVENV\\python.exe', false]);
});

test('直播字幕字級（HTTP，plans/imt-lite-live-caption-ux.md 包 2）：GET 預設 100；PUT live.fontPercent=120 存得進去、讀得回來、寫進檔案；300 回 400 並指到 live.fontPercent，記憶體與檔案都不變', async (t) => {
  const s = await startServer(t);
  const g0 = await s.req({ path: '/api/settings', headers: s.auth() });
  assert.equal(g0.json.settings.live.fontPercent, 100);
  const ok = await s.req({ method: 'PUT', path: '/api/settings', headers: s.auth(), body: { live: { fontPercent: 120 } } });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.json.settings.live.fontPercent, 120);
  const g1 = await s.req({ path: '/api/settings', headers: s.auth() });
  assert.equal(g1.json.settings.live.fontPercent, 120);
  assert.equal(JSON.parse(fs.readFileSync(s.configPath, 'utf8')).live.fontPercent, 120);
  const before = fs.readFileSync(s.configPath, 'utf8');
  for (const v of [300, 49, 1.5, '120']) {
    const bad = await s.req({ method: 'PUT', path: '/api/settings', headers: s.auth(), body: { live: { fontPercent: v } } });
    assert.equal(bad.status, 400, `${JSON.stringify(v)} ${bad.text}`);
    assert.equal(bad.json.error.code, 'INVALID_SETTINGS');
    assert.ok(bad.json.error.details.some((d) => d.path === 'live.fontPercent'), JSON.stringify(v));
  }
  assert.equal(fs.readFileSync(s.configPath, 'utf8'), before);
  assert.equal(s.srv.store.get().live.fontPercent, 120);
});

test('0.14.1 Codex#3 舊腳本相容：general.displayMode 改了就同步寫 live.bilingual（dual＝true）；PUT 與面板 PATCH 都會；回應的 live.bilingual 一律照閱讀方式（升級前就不一致的也對）', async (t) => {
  const s = await startServer(t, { settings: { general: { displayMode: 'translation' }, live: { bilingual: true } } });
  const g = await s.req({ path: '/api/settings', headers: s.auth() });
  assert.equal(g.json.settings.live.bilingual, false, '升級前留下的不一致：回應照閱讀方式');
  const q = await s.req({ method: 'PATCH', path: '/api/settings/quick', headers: s.auth(), body: { displayMode: 'dual' } });
  assert.equal(q.status, 200, q.text);
  assert.equal(s.srv.store.get().live.bilingual, true);
  assert.equal(JSON.parse(fs.readFileSync(s.configPath, 'utf8')).live.bilingual, true, '寫進 config.json');
  assert.equal(q.json.settings.live.bilingual, true);
  const p = await s.req({ method: 'PUT', path: '/api/settings', headers: s.auth(), body: { general: { displayMode: 'translation' } } });
  assert.equal(p.status, 200, p.text);
  assert.equal(s.srv.store.get().live.bilingual, false);
  assert.equal(p.json.settings.live.bilingual, false);
  const other = await s.req({ method: 'PUT', path: '/api/settings', headers: s.auth(), body: { live: { displayLines: 2 } } });
  assert.equal(other.status, 200);
  assert.equal(s.srv.store.get().live.bilingual, false, '沒改閱讀方式就不動');
});

test('找不到直譯器：/start 回 state error WHISPER_PYTHON_NOT_FOUND，不啟動任何行程', async (t) => {
  const s = await startServer(t, { fakeWorker: false, settings: { live: { pythonPath: path.join(root, 'no-such', 'python.exe') } } });
  const r = await s.start();
  assert.equal(r.status, 200);
  const id = r.json.sessionId;
  let p;
  await until(async () => { p = (await s.poll(id)).json; return p.state === 'error'; }, 'error');
  assert.equal(p.errorCode, 'WHISPER_PYTHON_NOT_FOUND');
  const c = await s.chunk(id, 0, SILENCE());
  assert.deepEqual([c.status, c.json.accepted], [202, false]);
  assert.equal(s.srv.liveService.status().whisperState, 'error');
});

test('伺服器這次沒有實例（childMarker 回空值）：不啟動 worker；/poll、/chunk 回 error＋WHISPER_LOAD_FAILED（舊腳本照它停）並帶 noInstance: true；/api/status 的直播摘要形狀不變；一般錯誤沒有這個鍵', async (t) => {
  const s = await startServer(t, { extra: { childMarker: () => null } });
  const r = await s.start();
  assert.equal(r.status, 200);
  const id = r.json.sessionId;
  let p;
  await until(async () => { p = (await s.poll(id)).json; return p.state === 'error'; }, 'error');
  assert.deepEqual([p.errorCode, p.noInstance], ['WHISPER_LOAD_FAILED', true]);
  const c = await s.chunk(id, 0, SILENCE());
  assert.deepEqual([c.status, c.json.accepted, c.json.errorCode, c.json.noInstance], [202, false, 'WHISPER_LOAD_FAILED', true]);
  assert.equal(s.whisperRows().length, 0, '沒有啟動 worker');
  const live = s.srv.liveService.status();
  assert.deepEqual([live.whisperState, live.errorCode, 'noInstance' in live], ['error', 'WHISPER_LOAD_FAILED', false]);
  // 一般的錯誤（缺模型）：回應沒有 noInstance
  const m = await startServer(t, { env: { FAKE_WHISPER_MODE: 'fatal-model' } });
  const mid = (await m.start()).json.sessionId;
  let q;
  await until(async () => { q = (await m.poll(mid)).json; return q.state === 'error'; }, 'error');
  assert.deepEqual([q.errorCode, 'noInstance' in q], ['WHISPER_MODEL_MISSING', false]);
});

test('缺模型：worker 回 fatal → state error WHISPER_MODEL_MISSING（三種錯誤碼分開回報）', async (t) => {
  const s = await startServer(t, { env: { FAKE_WHISPER_MODE: 'fatal-model' } });
  const id = (await s.start()).json.sessionId;
  let p;
  await until(async () => { p = (await s.poll(id)).json; return p.state === 'error'; }, 'error');
  assert.equal(p.errorCode, 'WHISPER_MODEL_MISSING');
});

test('隱私：log 與所有回應不含原文、譯文、PCM、sessionId、通行碼；快取與工作資料夾沒有新檔案', async (t) => {
  const s = await startServer(t);
  const id = (await s.start()).json.sessionId;
  await s.waitReady(id);
  const pcm = SPEECH('QZSECRETSRC');
  await s.chunk(id, 0, pcm);
  await s.chunk(id, 1, SILENCE());
  await until(async () => (await s.poll(id)).json.items.length === 1, 'item');
  const err = await s.chunk(id, 1, pcm);
  assert.equal(err.status, 400);
  await s.stop(id);
  const all = s.logs.join('\n');
  for (const secret of ['QZSECRETSRC', '譯:', pcm.slice(0, 40), id, s.token]) {
    assert.ok(!all.includes(secret), `log 不可含 ${secret.slice(0, 12)}`);
  }
  assert.ok(!err.text.includes('QZSECRETSRC') && !err.text.includes(id));
  assert.ok(s.logs.some((l) => /event=sentence result=ok .*whisperMs=\d+ claudeMs=\d+/.test(l)), '有毫秒數統計');
  const list = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { recursive: true }) : []);
  assert.deepEqual(list(s.cacheDir), []);
  assert.deepEqual(list(s.claudeCwd), []);
});

test('/api/status 有 live 摘要；server.close() 叫醒等待中的 /poll 並清光子行程', async (t) => {
  const s = await startServer(t);
  const id = (await s.start()).json.sessionId;
  await s.waitReady(id);
  await s.chunk(id, 0, SPEECH('A'));
  await s.chunk(id, 1, SILENCE());
  await until(async () => (await s.poll(id)).json.items.length === 1, 'item');
  const st = await s.req({ path: '/api/status', headers: s.auth() });
  assert.deepEqual(Object.keys(st.json.live).sort(), ['activeSessions', 'claude', 'device', 'enabled', 'errorCode', 'loadMs', 'model',
    'plamoModelFound', 'plamoServerFound', 'plamoState', 'pythonFound', 'pythonPath', 'restarts', 'whisperState']);
  assert.deepEqual([st.json.live.whisperState, st.json.live.activeSessions, st.json.live.device], ['ready', 1, 'cuda']);
  assert.equal(st.json.live.claude.alive, true);
  const waiting = s.poll(id, 1, 1500).catch((e) => ({ status: 'closed', e }));
  await sleep(50);
  const t0 = Date.now();
  await s.srv.close();
  const w = await waiting;
  assert.ok(w.status === 503 || w.status === 'closed', String(w.status));
  assert.ok(Date.now() - t0 < 5000);
  assert.equal(s.srv.children.size, 0);
  assert.ok(s.claudeRows().some((r) => r.kind === 'live'));
});

test('快速模式（HTTP）：設定已是 plamo → 伺服器啟動就載入假 llama-server（還沒有會話）；不跑 claude、就緒後翻譯；/api/status 帶 plamo 可用性（不回傳路徑）；/stop 後只釋放 Whisper、llama-server 常駐；改成 claude 倒數到期才停、倒數中改回不重載', async (t) => {
  const s = await startServer(t, { settings: { live: { engine: 'plamo', releaseAfterSec: 0 } }, env: { FAKE_LLAMA_LOAD_MS: '50' }, liveLimits: { plamoHost: { releaseMs: 300 } } });
  await until(async () => (await s.req({ path: '/api/status', headers: s.auth() })).json.live.plamoState === 'ready', '伺服器啟動就載入');
  assert.equal(s.srv.children.size, 1, '只有 llama-server（還沒有會話、Whisper 沒載）');
  const st = await s.start({ targetLang: 'zh-TW' });
  assert.equal(st.status, 200, st.text);
  assert.ok(['loading', 'ready'].includes(st.json.state), st.json.state);
  const id = st.json.sessionId;
  await s.waitReady(id);
  // 原文的平假名不多（片假名寫）：假替身的回聲譯文才不會被譯文檢查判成殘留平假名（plans/imt-lite-plamo-quality.md）
  await s.chunk(id, 0, SPEECH('スパチャアリガトウ'));
  await s.chunk(id, 1, SILENCE());
  let got;
  await until(async () => { got = (await s.poll(id, 0)).json; return got.items.length === 1; }, 'item');
  assert.deepEqual(got.items[0], { id: 1, src: 'スパチャアリガトウ', dst: '譯:スパチャアリガトウ', lang: 'ja', skipped: false, error: null, audioMs: 500 });
  assert.deepEqual(Object.keys(got).sort(), ['cursor', 'device', 'droppedMs', 'errorCode', 'items', 'state', 'whisperState'], '/poll 形狀不變');
  assert.equal(s.claudeRows().filter((r) => r.kind === 'live').length, 0, '沒有開常駐 claude');
  const status = await s.req({ path: '/api/status', headers: s.auth() });
  assert.deepEqual([status.json.live.plamoServerFound, status.json.live.plamoModelFound, status.json.live.plamoState], [true, true, 'ready']);
  assert.ok(!status.text.includes('QZPLAMOSERVER') && !status.text.includes('QZPLAMOMODEL'), '不回傳 PLaMo 路徑');
  assert.ok(s.logs.some((l) => /event=sentence engine=plamo result=ok .*glossaryHits=1/.test(l)));
  assert.ok(!s.logs.some((l) => l.includes('スパチャ')), 'log 不含原文');
  assert.equal(s.srv.children.size, 2, 'Whisper＋llama-server');
  const llamaLaunches = () => s.srv.children.size;
  await s.stop(id);
  await until(() => s.srv.children.size === 1, 'releaseAfterSec=0：只有 Whisper 釋放');
  await sleep(100);
  assert.equal((await s.req({ path: '/api/status', headers: s.auth() })).json.live.plamoState, 'ready', 'llama-server 常駐');
  // 改成 claude：倒數中改回 plamo → 不重載；再改 claude → 到期停
  const put = (live) => s.req({ method: 'PUT', path: '/api/settings', headers: s.auth(), body: { live } });
  assert.equal((await put({ engine: 'claude' })).status, 200);
  await sleep(100);
  assert.equal((await put({ engine: 'plamo' })).status, 200);
  await sleep(400);
  assert.equal(llamaLaunches(), 1, '改回 plamo：同一個行程還在');
  assert.equal(s.logs.filter((l) => l.includes('event=plamo-spawn')).length, 1, '沒有重載');
  assert.equal((await put({ engine: 'claude' })).status, 200);
  await until(() => s.srv.children.size === 0, '倒數到期停掉 llama-server');
  assert.equal((await s.req({ path: '/api/status', headers: s.auth() })).json.live.plamoState, 'stopped');
  // 改回 plamo：重新載入
  assert.equal((await put({ engine: 'plamo' })).status, 200);
  await until(async () => (await s.req({ path: '/api/status', headers: s.auth() })).json.live.plamoState === 'ready', '重新載入');
  assert.equal(s.srv.children.size, 1);
});

test('快速模式（HTTP）：缺執行檔或模型 → 會話 error PLAMO_MISSING、不 spawn llama-server；設定頁 PUT 改 plamoServerPath／plamoModelPath 一律 400，engine／releaseAfterSec／plamoGlossary 照常', async (t) => {
  const s = await startServer(t, { settings: { live: { engine: 'plamo' } }, plamo: { modelFound: false } });
  const id = (await s.start()).json.sessionId;
  await until(async () => (await s.poll(id)).json.errorCode === 'PLAMO_MISSING', 'PLAMO_MISSING');
  assert.equal((await s.poll(id)).json.state, 'error');
  assert.equal((await s.req({ path: '/api/status', headers: s.auth() })).json.live.plamoModelFound, false);
  const before = fs.readFileSync(s.configPath, 'utf8');
  for (const k of ['plamoServerPath', 'plamoModelPath']) {
    const r = await s.req({ method: 'PUT', path: '/api/settings', headers: s.auth(), body: { live: { [k]: 'C:\\evil.exe' } } });
    assert.equal(r.status, 400, `${k} ${r.text}`);
    assert.ok(r.json.error.details.some((d) => d.path === `live.${k}`));
    const q = await s.req({ method: 'PATCH', path: '/api/settings/quick', headers: s.auth(), body: { live: { [k]: 'C:\\evil.exe' } } });
    assert.equal(q.status, 400, `PATCH ${k}`);
  }
  assert.equal(fs.readFileSync(s.configPath, 'utf8'), before, '檔案不變');
  assert.deepEqual([s.srv.store.get().live.plamoServerPath, s.srv.store.get().live.plamoModelPath], ['', '']);
  const ok = await s.req({ method: 'PUT', path: '/api/settings', headers: s.auth(), body: { live: { engine: 'claude', releaseAfterSec: 30, plamoGlossary: [{ source: 'エイム', target: '瞄準' }] } } });
  assert.equal(ok.status, 200, ok.text);
  assert.deepEqual([ok.json.settings.live.engine, ok.json.settings.live.releaseAfterSec, ok.json.settings.live.plamoGlossary], ['claude', 30, [{ source: 'エイム', target: '瞄準' }]]);
  assert.ok(!('plamoServerPath' in ok.json.settings.live) && !('plamoModelPath' in ok.json.settings.live));
  const bad = await s.req({ method: 'PUT', path: '/api/settings', headers: s.auth(), body: { live: { plamoGlossary: [{ source: 'x', target: '<|plamo:tag|>' }] } } });
  assert.equal(bad.status, 400);
});
test('立即釋放（HTTP）：/api/status 帶 plamo 狀態（loaded／releasing＋releaseInMs／stopped）；POST /api/plamo/release 只有倒數中才停（其餘 409 不動作）；沒通行碼 401、非 JSON 415', async (t) => {
  const s = await startServer(t, { settings: { live: { engine: 'plamo' } }, env: { FAKE_LLAMA_LOAD_MS: '30' }, liveLimits: { plamoHost: { releaseMs: 60000 } } });
  const status = async () => (await s.req({ path: '/api/status', headers: s.auth() })).json.plamo;
  const release = (headers = s.auth(), body = {}) => s.req({ method: 'POST', path: '/api/plamo/release', headers, body });
  await until(async () => (await status()).state === 'loaded', 'loaded');
  // slots＝已載入的行程實際同時翻幾段（測試的假命令沒帶格數 → 1）；設定預設要 3 段，比要的少 → slotsReduced
  assert.deepEqual(await status(), { state: 'loaded', releaseInMs: null, inUse: false, features: ['live'], errorCode: null, slots: 1, slotsReduced: true, serverFound: true, modelFound: true });
  // 還有功能選 PLaMo：409 不動作
  let r = await release();
  assert.deepEqual([r.status, r.json.error.code], [409, 'PLAMO_NOT_RELEASING']);
  assert.equal(s.srv.children.size, 1);
  // 通行碼與內容型別
  assert.equal((await release({})).status, 401);
  assert.equal((await release({ 'X-Token': 'wrong' })).status, 401);
  assert.equal((await s.req({ method: 'POST', path: '/api/plamo/release', headers: s.auth({ 'Content-Type': 'text/plain' }), body: '{}' })).status, 415);
  assert.equal((await s.req({ path: '/api/plamo/release', headers: s.auth() })).status, 405);
  // 改成 claude → releasing（倒數 60 秒）→ 立即釋放
  assert.equal((await s.req({ method: 'PUT', path: '/api/settings', headers: s.auth(), body: { live: { engine: 'claude' } } })).status, 200);
  const st = await status();
  assert.equal(st.state, 'releasing');
  assert.ok(st.releaseInMs > 55000 && st.releaseInMs <= 60000, String(st.releaseInMs));
  r = await release();
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.plamo.state, 'stopped');
  assert.equal(s.srv.children.size, 0, 'Codex#3：回應前 llama-server 已確認結束');
  assert.equal((await status()).state, 'stopped');
  // 已停：409
  r = await release();
  assert.deepEqual([r.status, r.json.error.code], [409, 'PLAMO_NOT_RELEASING']);
});
// 假 llama-server 的啟動紀錄（FAKE_LLAMA_LOG）→ pid 清單；測試結束時把還活著的殺掉（只殺自己啟動的）
const llamaPids = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.kind === 'launch').map((r) => r.pid) : []);
const pidAlive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

test('語音辨識立即釋放（HTTP）：/api/status 帶 whisper 狀態（stopped／loaded＋inUse／releasing＋releaseInMs）；POST /api/whisper/release 會話中 409 WHISPER_IN_USE、倒數中 200 並停掉 worker、沒載入 409 WHISPER_NOT_LOADED；沒通行碼／錯通行碼 401、非 JSON 415、GET 405；放掉後再開直播字幕重新 spawn', async (t) => {
  const s = await startServer(t, { settings: { live: { releaseAfterSec: 600 } } });
  const status = async () => (await s.req({ path: '/api/status', headers: s.auth() })).json.whisper;
  const release = (headers = s.auth()) => s.req({ method: 'POST', path: '/api/whisper/release', headers, body: {} });
  const launches = () => s.whisperRows().filter((r) => r.kind === 'launch');
  assert.deepEqual(await status(), { state: 'stopped', releaseInMs: null, inUse: false, errorCode: null, engine: 'whisper' });
  let r = await release();
  assert.deepEqual([r.status, r.json.error.code], [409, 'WHISPER_NOT_LOADED']);
  // 會話中：409、不動作
  const id = (await s.start()).json.sessionId;
  await s.waitReady(id);
  assert.deepEqual(await status(), { state: 'loaded', releaseInMs: null, inUse: true, errorCode: null, engine: 'whisper' });
  r = await release();
  assert.deepEqual([r.status, r.json.error.code], [409, 'WHISPER_IN_USE']);
  assert.equal(launches().length, 1);
  const pid = launches()[0].pid;
  assert.ok(pidAlive(pid));
  // 通行碼與內容型別
  assert.equal((await release({})).status, 401);
  assert.equal((await release({ 'X-Token': 'wrong' })).status, 401);
  assert.equal((await s.req({ method: 'POST', path: '/api/whisper/release', headers: s.auth({ 'Content-Type': 'text/plain' }), body: '{}' })).status, 415);
  assert.equal((await s.req({ path: '/api/whisper/release', headers: s.auth() })).status, 405);
  // 會話結束 → 倒數 600 秒 → 立即釋放
  await s.stop(id);
  const st = await status();
  assert.equal(st.state, 'releasing');
  assert.ok(st.releaseInMs > 590000 && st.releaseInMs <= 600000, String(st.releaseInMs));
  r = await release();
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json.whisper, { state: 'stopped', releaseInMs: null, inUse: false, errorCode: null, engine: 'whisper' });
  assert.equal(pidAlive(pid), false, 'Codex#3：回應前 worker 已確認結束（不是只送出結束要求）');
  assert.equal((await status()).state, 'stopped');
  assert.ok(s.logs.some((l) => l.includes('event=release target=whisper reason=manual')));
  r = await release();
  assert.deepEqual([r.status, r.json.error.code], [409, 'WHISPER_NOT_LOADED']);
  // 再開直播字幕：重新 spawn
  const id2 = (await s.start()).json.sessionId;
  await s.waitReady(id2);
  assert.equal(launches().length, 2, '重新載入');
  assert.equal((await status()).state, 'loaded');
});

test('Codex#3 語音辨識立即釋放：worker 在等待上限內沒結束 → 回 200 state:stopping（仍在釋放中）；寬限到期殺掉後狀態變 stopped', async (t) => {
  const s = await startServer(t, {
    settings: { live: { releaseAfterSec: 600 } }, env: { FAKE_WHISPER_IGNORE_SHUTDOWN: '1' },
    liveLimits: { whisper: { shutdownGraceMs: 1500 }, session: { releaseWaitMs: 200 } },
  });
  const status = async () => (await s.req({ path: '/api/status', headers: s.auth() })).json.whisper;
  const id = (await s.start()).json.sessionId;
  await s.waitReady(id);
  const pid = s.whisperRows().find((r) => r.kind === 'launch').pid;
  await s.stop(id);
  const t0 = Date.now();
  const r = await s.req({ method: 'POST', path: '/api/whisper/release', headers: s.auth(), body: {} });
  assert.equal(r.status, 200, r.text);
  assert.ok(Date.now() - t0 >= 150, '有等一下才回');
  assert.equal(r.json.whisper.state, 'stopping');
  assert.ok(pidAlive(pid));
  assert.equal((await status()).state, 'stopping');
  await until(async () => (await status()).state === 'stopped', '寬限到期殺掉後 stopped', 8000);
  assert.equal(pidAlive(pid), false);
});

test('Codex#2 設定已是 plamo、HTTP 埠被占用 → createServer 失敗，而且沒有啟動任何 llama-server（監聽成功後才啟動 PLaMo）', async (t) => {
  const net = require('node:net');
  const blocker = net.createServer();
  await new Promise((r) => blocker.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => blocker.close(r)));
  const port = blocker.address().port;
  const dir = fs.mkdtempSync(path.join(root, 'busy-'));
  const configPath = path.join(dir, 'config.json');
  const llamaLog = path.join(dir, 'llama.log');
  fs.writeFileSync(configPath, JSON.stringify(deepMerge(defaultConfig(), { token: `QZTOKEN${'b'.repeat(40)}`, claude: { command: process.execPath, argsPrefix: [FAKE_CLAUDE] }, live: { engine: 'plamo' } })));
  t.after(() => { for (const pid of llamaPids(llamaLog)) if (pidAlive(pid)) try { process.kill(pid); } catch { /* ignore */ } });
  await assert.rejects(createServer({
    configPath, cacheDir: path.join(dir, 'cache'), settingsHtmlPath: path.join(dir, 's.html'), userscriptPath: path.join(dir, 'u.js'),
    port, log: { info() {}, warn() {} }, claudeCwd: path.join(dir, 'cwd'), killTree: fastKill,
    childEnv: { FAKE_LLAMA_LOG: llamaLog, FAKE_CLAUDE_VERSION: 'fake-1.0.0' },
    livePlamoCommand: (c, p) => ({ command: process.execPath, args: [FAKE_LLAMA, '--host', '127.0.0.1', '--port', String(p)], checkExists: [] }),
    livePlamoAvailability: () => ({ serverPath: 'x', modelPath: 'y', serverFound: true, modelFound: true }),
  }), /已被占用/);
  await sleep(400);
  assert.deepEqual(llamaPids(llamaLog), [], '沒有 llama-server 子行程');
});

test('Codex#3 關機：Whisper 卡住到期限，llama-server 仍在同一個期限內被要求停止（作廢會話後 PLaMo 與 Whisper／Claude 的清理同時開始）', async (t) => {
  const dirLog = fs.mkdtempSync(path.join(root, 'llamalog-'));
  const llamaLog = path.join(dirLog, 'llama.log');
  t.after(() => { for (const pid of llamaPids(llamaLog)) if (pidAlive(pid)) try { process.kill(pid); } catch { /* ignore */ } });
  const s = await startServer(t, {
    settings: { live: { engine: 'plamo' } },
    env: { FAKE_LLAMA_LOAD_MS: '30', FAKE_LLAMA_LOG: llamaLog, FAKE_WHISPER_IGNORE_SHUTDOWN: '1' },
    liveLimits: { whisper: { shutdownGraceMs: 20000 } },
    extra: { shutdownWaitMs: 1200 },
  });
  const id = (await s.start()).json.sessionId;
  await s.waitReady(id);
  const t0 = Date.now();
  await s.srv.close();
  assert.ok(Date.now() - t0 < 4000, `關機有期限：${Date.now() - t0} ms`);
  assert.ok(s.logs.some((l) => l.includes('event=plamo-stop reason=shutdown')), '期限內已要求 llama-server 停止');
  await until(() => llamaPids(llamaLog).every((pid) => !pidAlive(pid)), 'llama-server 結束', 3000);
});
test('收尾：所有回應都不含通行碼', () => {
  // 各測試的 token 都以 QZTOKEN 開頭；回應裡不該出現（GET /api/settings 例外：設定頁本來就看得到通行碼）
  for (const text of bodiesSeen) {
    if (text.includes('"settings"')) continue;
    assert.ok(!text.includes('QZTOKEN'), text.slice(0, 80));
  }
});

// ---- 辨識引擎 Haas（plans/imt-lite-live-haas.md 階段 1）：端到端（假 worker 以 --engine haas 的行為回應；Haas 服務是測試裡開的本機 HTTP 伺服器）----
const NO_HOST = { state: 'missing', errorCode: null, releaseInMs: null };
function fakeHaasService(t, ids = ['Haas-ja-v1.0']) {
  const seen = [];
  const server = http.createServer((req, res) => {
    seen.push(`${req.method} ${req.url}`);
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ data: ids.map((id) => ({ id })) }));
  });
  t.after(() => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }));
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ seen, port: server.address().port, url: `http://127.0.0.1:${server.address().port}` })));
}

test('Haas（HTTP）：選了 Haas → worker 多帶 --engine haas 與位址、模型名；/chunk → /poll 照常領到譯文（device 是 haas）；/api/status 的 whisper.engine 與 haas 摘要；設定回應裡沒有位址與模型名', async (t) => {
  require('../live-haas')._clearProbeCache();
  const svc = await fakeHaasService(t);
  const s = await startServer(t, { settings: { live: { asrEngine: 'haas', haasUrl: svc.url } } });
  let st = (await s.req({ path: '/api/status', headers: s.auth() })).json;
  assert.deepEqual(st.whisper, { state: 'stopped', releaseInMs: null, inUse: false, errorCode: null, engine: 'haas' });
  // 沒有元件根目錄（測試）＝Haas-ja 元件沒裝：伺服器不開自己的 speech（host.state missing），使用者自己開的服務照舊可用
  assert.deepEqual(st.haas, { url: svc.url, model: 'Haas-ja-v1.0', reachable: true, modelFound: true, installed: false, host: NO_HOST });
  assert.deepEqual(svc.seen, ['GET /v1/models'], '狀態探測只問模型清單');
  const id = (await s.start()).json.sessionId;
  await s.waitReady(id);
  const launch = s.whisperRows().find((r) => r.kind === 'launch');
  assert.deepEqual(launch.argv.slice(-10), ['--model', 'large-v3-turbo', '--device', 'auto', '--engine', 'haas', '--haas-url', svc.url, '--haas-model', 'Haas-ja-v1.0']);
  const c1 = await s.chunk(id, 0, SPEECH('ニュース'));
  assert.deepEqual([c1.json.accepted, c1.json.state, c1.json.device], [true, 'ready', 'haas']);
  await s.chunk(id, 1, SILENCE());
  let got;
  await until(async () => { got = (await s.poll(id, 0)).json; return got.items.length === 1; }, 'item');
  assert.deepEqual(got.items[0], { id: 1, src: 'ニュース', dst: '譯:ニュース', lang: 'ja', skipped: false, error: null, audioMs: 500 });
  assert.ok(s.logs.some((l) => /event=sentence result=ok .* asr=haas$/.test(l)));
  st = (await s.req({ path: '/api/status', headers: s.auth() })).json;
  assert.deepEqual([st.whisper.state, st.whisper.engine, st.whisper.inUse], ['loaded', 'haas', true]);
  // 位址與模型名不在設定回應裡，也不能從 PUT 改
  const g = (await s.req({ path: '/api/settings', headers: s.auth() })).json;
  const live = (g.settings || g).live;
  assert.equal(live.asrEngine, 'haas');
  assert.equal('haasUrl' in live, false);
  assert.equal('haasModel' in live, false);
  for (const body of [{ live: { haasUrl: 'http://127.0.0.1:9' } }, { live: { haasModel: 'x' } }]) {
    const r = await s.req({ method: 'PUT', path: '/api/settings', headers: s.auth(), body });
    assert.equal(r.status, 400, r.text);
  }
  assert.equal(JSON.parse(fs.readFileSync(s.configPath, 'utf8')).live.haasUrl, svc.url);
});

test('Haas（HTTP）：沒選 Haas（而且沒有元件根目錄）時 /api/status 沒有 haas 欄位、不探測；選了但服務沒開 → reachable:false；模型名對不上 → modelFound:false', async (t) => {
  require('../live-haas')._clearProbeCache();
  const svc = await fakeHaasService(t, ['other-model']);
  const a = await startServer(t, { settings: { live: { haasUrl: svc.url } } });
  const sa = (await a.req({ path: '/api/status', headers: a.auth() })).json;
  assert.equal('haas' in sa, false);
  assert.equal(sa.whisper.engine, 'whisper');
  assert.deepEqual(svc.seen, []);
  const b = await startServer(t, { settings: { live: { asrEngine: 'haas', haasUrl: svc.url } } });
  assert.deepEqual((await b.req({ path: '/api/status', headers: b.auth() })).json.haas, { url: svc.url, model: 'Haas-ja-v1.0', reachable: true, modelFound: false, installed: false, host: NO_HOST });
  const dead = await new Promise((resolve) => { const x = http.createServer(); x.listen(0, '127.0.0.1', () => { const p = x.address().port; x.close(() => resolve(p)); }); });
  const c = await startServer(t, { settings: { live: { asrEngine: 'haas', haasUrl: `http://127.0.0.1:${dead}` } } });
  assert.deepEqual((await c.req({ path: '/api/status', headers: c.auth() })).json.haas, { url: `http://127.0.0.1:${dead}`, model: 'Haas-ja-v1.0', reachable: false, modelFound: false, installed: false, host: NO_HOST });
});

test('Haas（HTTP，伺服器自己開）：裝了 haas-ja 元件 → 伺服器啟動就開 speech serve；服務 2 秒後才就緒，直播字幕開始時 worker 先等它就緒才啟動（不會 fatal）、照常出字；/api/status 的 host 是 ready；改回 Whisper → 倒數後停掉 speech', async (t) => {
  require('../live-haas')._clearProbeCache();
  const compRoot = fs.mkdtempSync(path.join(root, 'comp-'));
  fs.mkdirSync(haasSpeechDir(compRoot), { recursive: true });
  fs.mkdirSync(haasModelDir(compRoot), { recursive: true });
  for (const f of ['speech.exe', 'speech.dll']) fs.writeFileSync(path.join(haasSpeechDir(compRoot), f), 'x');
  fs.writeFileSync(haasModelFile(compRoot), 'gguf');
  const haasPort = await new Promise((resolve) => { const sv = net.createServer(); sv.listen(0, '127.0.0.1', () => { const p = sv.address().port; sv.close(() => resolve(p)); }); });
  const haasUrl = `http://127.0.0.1:${haasPort}`;
  const speechLog = path.join(root, `speech-${haasPort}.jsonl`);
  const s = await startServer(t, {
    env: { FAKE_WHISPER_MODE: 'haas-probe', FAKE_SPEECH_DELAY_MS: '2000', FAKE_SPEECH_LOG: speechLog },
    settings: { live: { asrEngine: 'haas', haasUrl } },
    extra: {
      components: { root: compRoot },
      childMarker: () => 'yakuruhttpmarker',
      haas: {
        command: (ctx) => ({ command: process.execPath, args: [FAKE_SPEECH, ...haasDefaultCommand(ctx).args] }),
        limits: { pollMs: 50, releaseMs: 300 },
      },
    },
  });
  let st = (await s.req({ path: '/api/status', headers: s.auth() })).json;
  assert.equal(st.haas.installed, true);
  assert.equal(st.haas.host.state, 'starting', '伺服器啟動時就開始開 speech');
  const id = (await s.start()).json.sessionId;
  await s.waitReady(id);
  const launch = s.whisperRows().find((r) => r.kind === 'launch');
  assert.ok(launch.argv.includes(haasUrl));
  st = (await s.req({ path: '/api/status', headers: s.auth() })).json;
  assert.deepEqual(st.haas.host, { state: 'ready', errorCode: null, releaseInMs: null });
  assert.deepEqual([st.haas.reachable, st.haas.modelFound], [true, true]);
  await s.chunk(id, 0, SPEECH('テスト'));
  await s.chunk(id, 1, SILENCE());
  let got;
  await until(async () => { got = (await s.poll(id, 0)).json; return got.items.length === 1; }, 'item');
  assert.equal(got.items[0].src, 'テスト');
  const spawned = fs.readFileSync(speechLog, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(spawned.length, 1);
  assert.equal(spawned[0].argv[1], haasModelFile(compRoot));
  assert.deepEqual(spawned[0].argv.slice(-2), ['--cors-origin', 'http://yakuruhttpmarker.invalid']);
  await s.stop(id);
  const put = await s.req({ method: 'PUT', path: '/api/settings', headers: s.auth(), body: { live: { asrEngine: 'whisper' } } });
  assert.equal(put.status, 200, put.text);
  st = (await s.req({ path: '/api/status', headers: s.auth() })).json;
  assert.equal(st.haas.host.state, 'releasing', '改選 Whisper 後倒數中：haas 欄位還在、顯示倒數');
  assert.ok(st.haas.host.releaseInMs > 0);
  await until(async () => !('haas' in (await s.req({ path: '/api/status', headers: s.auth() })).json), 'speech stopped after release → 沒選、裝好了 → 沒有 haas 欄位');
  await until(async () => !(await new Promise((resolve) => {
    const r = http.get({ host: '127.0.0.1', port: haasPort, path: '/health', agent: false, timeout: 300 }, (res) => { res.resume(); resolve(true); });
    r.on('error', () => resolve(false));
    r.on('timeout', () => { r.destroy(); resolve(false); });
  })), 'port closed');
});

for (const [mode, code] of [['fatal-haas', 'HAAS_UNAVAILABLE'], ['fatal-haas-model', 'HAAS_MODEL_MISSING']]) {
  test(`Haas（HTTP，使用者決定）：${code} → 會話停在 error＋這個代碼、/chunk 不收音訊、不會改用 Whisper（沒有任何不帶 --engine haas 的啟動）；到設定把引擎改回 Whisper → 同一個會話接著用 Whisper`, async (t) => {
    const s = await startServer(t, { env: { FAKE_WHISPER_MODE_FILE: path.join(root, `mode-${mode}`) }, settings: { live: { asrEngine: 'haas' } } });
    fs.writeFileSync(path.join(root, `mode-${mode}`), mode);
    t.after(() => fs.rmSync(path.join(root, `mode-${mode}`), { force: true }));
    const id = (await s.start()).json.sessionId;
    let p;
    await until(async () => { p = (await s.poll(id)).json; return p.state === 'error'; }, 'error');
    assert.deepEqual([p.state, p.errorCode, p.whisperState], ['error', code, 'error']);
    const c = await s.chunk(id, 0, SPEECH('A'));
    assert.deepEqual([c.status, c.json.accepted, c.json.errorCode], [202, false, code]);
    await sleep(150);
    const launches = () => s.whisperRows().filter((r) => r.kind === 'launch');
    assert.equal(launches().length, 1, '不自動重試');
    assert.ok(launches()[0].argv.includes('haas'));
    const st = (await s.req({ path: '/api/status', headers: s.auth() })).json.whisper;
    assert.deepEqual([st.state, st.errorCode, st.engine], ['error', code, 'haas']);
    // 使用者到設定頁把辨識引擎改回 Whisper（這時假 worker 換回正常模式）
    fs.rmSync(path.join(root, `mode-${mode}`), { force: true });
    const put = await s.req({ method: 'PUT', path: '/api/settings', headers: s.auth(), body: { live: { asrEngine: 'whisper' } } });
    assert.equal(put.status, 200, put.text);
    await s.waitReady(id);
    assert.deepEqual(launches()[1].argv.slice(-4), ['--model', 'large-v3-turbo', '--device', 'auto'], '改回 Whisper 後的啟動不帶任何 Haas 參數');
    await s.chunk(id, 1, SPEECH('やあ'));
    await s.chunk(id, 2, SILENCE());
    await until(async () => (await s.poll(id, 0)).json.items.length === 1, 'item');
    assert.ok(s.logs.some((l) => l.includes('event=asr-switch reason=config')));
  });
}

// ---- 暫定字幕（plans/imt-lite-live-interim.md 包 4）：HTTP＋假 worker（新版 worker：result 一律帶 uttId）----
test('暫定字幕（HTTP）：開關開著、腳本帶 interim:true → 講話中 /poll 就有 interim（原文、dst 空）與 interimRev；句尾定稿和 interim:null 一起回來、定稿帶 uttId；舊腳本（不帶 interim）同一台伺服器的回應和以前逐字相同', async (t) => {
  const s = await startServer(t, { settings: { live: { interim: true } }, env: { FAKE_WHISPER_UTT: '1' } });
  // 舊腳本：/start 不帶 interim
  const old = (await s.start({ targetLang: 'zh-TW' })).json.sessionId;
  await s.waitReady(old);
  await s.chunk(old, 0, SPEECH('こんにちは'));
  await s.chunk(old, 1, SPEECH('世界'));
  await s.chunk(old, 2, SILENCE());
  let got;
  await until(async () => { got = (await s.poll(old, 0)).json; return got.items.length === 1; }, 'item');
  assert.deepEqual(Object.keys(got).sort(), ['cursor', 'device', 'droppedMs', 'errorCode', 'items', 'state', 'whisperState']);
  assert.deepEqual(got.items[0], { id: 1, src: 'こんにちは世界', dst: '譯:こんにちは世界', lang: 'ja', skipped: false, error: null, audioMs: 1000 });
  assert.ok(!s.whisperRows().some((r) => r.kind === 'audio' && r.interim), '舊腳本的會話：worker 沒收到 interim 旗標');
  // 新腳本：/start 帶 interim:true
  const st = await s.start({ targetLang: 'zh-TW', interim: true });
  assert.deepEqual(Object.keys(st.json).sort(), ['device', 'errorCode', 'sessionId', 'state', 'whisperState']);
  const id = st.json.sessionId;
  await s.waitReady(id);
  await s.chunk(id, 0, SPEECH('おはよう'));
  await until(async () => { got = (await s.post('/translate/live/poll', { sessionId: id, after: 0, interimRev: 0 })).json; return got.interim !== null && got.interim !== undefined; }, 'interim');
  assert.equal(got.interimRev, 1);
  assert.deepEqual([got.interim.uttId, got.interim.src, got.interim.dst, got.items.length], [1, 'おはよう', '', 0]);
  assert.ok(Number.isFinite(got.interim.firstSentAt));
  await s.chunk(id, 1, SPEECH('ございます'));
  await s.chunk(id, 2, SILENCE());
  await until(async () => { got = (await s.post('/translate/live/poll', { sessionId: id, after: 0, interimRev: 1 })).json; return got.items.length === 1; }, 'final');
  assert.equal(got.interim, null);
  assert.equal(got.items[0].src, 'おはようございます');
  assert.equal(got.items[0].uttId, 1);
  assert.ok(Number.isFinite(got.items[0].firstSentAt) && Number.isFinite(got.items[0].lastSentAt) && got.items[0].waitedMs === 0);
  assert.ok(s.whisperRows().some((r) => r.kind === 'audio' && r.interim === true));
  assert.ok(s.logs.some((l) => /event=session-start .*interim=on/.test(l)));
});
