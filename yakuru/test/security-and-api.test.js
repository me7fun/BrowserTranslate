'use strict';
// 端對端 HTTP 測試：一律經 startServer() 建伺服器，claude 指向假替身（不碰真的 claude）。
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
const { ClaudeError, ISOLATION_FLAGS, resolveClaudeCommand } = require('../claude');
const { SETTINGS_CSP } = require('../security');
const { killTreeFor, CLEAN_SHUTDOWN, createPidWatch, pidExists } = require('../test-fixtures/process-check');

const FAKE = path.join(__dirname, '..', 'test-fixtures', 'fake-claude.js');
const FAKE_VERSION = 'fake-9.9.9';
const FAKE_VERSION_LINE = `${FAKE_VERSION} (Claude Code)`;

const TEST_SCRIPT_VERSION = '9.8.7';
// 程式版本（git clone 的 package.json）：故意和腳本版本不同；測試資料夾自己寫，不讀 yakuru/package.json 的真檔
const TEST_APP_VERSION = '3.4.5';
const userscriptText = (version) => [
  '// ==UserScript==',
  '// @name         Yakuru',
  `// @version      ${version}`,
  '// @downloadURL  http://127.0.0.1:8787/userscript/translate.user.js',
  '// ==/UserScript==',
  "'use strict';",
  '',
].join('\n');

// 保證和正確通行碼不同的「錯一個字」通行碼（最後一字是 0 就換成 1）
const wrongToken = (tok) => tok.slice(0, -1) + (tok.endsWith('0') ? '1' : '0');

let root;
const allLogFiles = [];
const procs = createPidWatch();
const allTokens = [];
const allServerLogs = [];
const allResponseBodies = [];

test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-api-test-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });

function readLaunches(file) {
  if (!fs.existsSync(file)) return [];
  const rows = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  return procs.addRows(rows);
}

async function until(cond, label, timeoutMs = 8000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    if (await cond()) return;
    if (Date.now() > end) throw new Error(`等待逾時：${label}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

// reuse：沿用前一個 startServer 的資料夾與 config.json（模擬重啟），不重寫設定檔
async function startServer(t, {
  env = {}, settings = {}, maxPending, html = true, versionTtlOkMs, resolveCommand, reuse,
  isolationTimeoutMs, waitIsolation = true, userscriptPath, components, gpuQuery,
  killTree = killTreeFor(env), shutdownWaitMs,
} = {}) {
  const dir = reuse ? reuse.dir : fs.mkdtempSync(path.join(root, 'srv-'));
  const configPath = path.join(dir, 'config.json');
  let token;
  if (reuse) {
    token = reuse.token;
  } else {
    token = crypto.randomBytes(32).toString('hex');
    allTokens.push(token);
    const cfg = deepMerge(defaultConfig(), { token, claude: { command: process.execPath, argsPrefix: [FAKE] }, ...settings });
    fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2));
  }
  const htmlPath = path.join(dir, 'settings.html');
  if (html && !reuse) fs.writeFileSync(htmlPath, '<!doctype html><meta charset="utf-8"><title>測試設定頁</title>');
  // 預設用測試資料夾裡自己寫的腳本檔，不讀 yakuru/userscript/ 的真檔（版本號會隨開發變動）
  const scriptPath = userscriptPath ?? path.join(dir, 'translate.user.js');
  if (userscriptPath === undefined && !reuse) fs.writeFileSync(scriptPath, userscriptText(TEST_SCRIPT_VERSION));
  // 程式版本：沒有 release.json（git clone）→ 讀測試資料夾裡的 package.json
  const packageJsonPath = path.join(dir, 'package.json');
  if (!reuse) fs.writeFileSync(packageJsonPath, JSON.stringify({ name: 'yakuru', version: TEST_APP_VERSION }));
  const logFile = path.join(dir, 'fake.log');
  allLogFiles.push(logFile);
  const logs = [];
  allServerLogs.push(logs);
  const log = { info: (m) => logs.push(String(m)), warn: (m) => logs.push(String(m)) };
  const srv = await createServer({
    configPath, cacheDir: path.join(dir, 'cache'), settingsHtmlPath: htmlPath, userscriptPath: scriptPath, port: 0, log, maxPending,
    versionTtlOkMs, resolveCommand, killTree, shutdownWaitMs, claudeCwd: path.join(dir, 'cwd'), isolationTimeoutMs,
    childEnv: { FAKE_CLAUDE_LOG: logFile, FAKE_CLAUDE_VERSION: FAKE_VERSION, ...env },
    // 固定成「沒裝 PLaMo 檔」：不看這台機器 %LOCALAPPDATA% 裡有沒有裝（有裝的機器 meta.webpageModels 會多一個 plamo）
    livePlamoAvailability: () => ({ serverPath: '', modelPath: '', serverFound: false, modelFound: false }),
    releaseJsonPath: path.join(dir, 'release.json'), packageJsonPath,
    ...(components ? { components } : {}),
    ...(gpuQuery ? { gpuQuery } : {}),
  });
  t.after(() => srv.close());
  if (waitIsolation) { await srv.isolationReady; await srv.claudeReady; }
  const port = srv.port;
  return {
    srv, port, token, dir, configPath, htmlPath, scriptPath, logFile, logs,
    launches: (kind) => readLaunches(logFile).filter((r) => !kind || r.kind === kind),
    req: (opts) => request(port, opts),
    raw: (opts) => rawRequest(port, opts),
    auth: (extra = {}) => ({ 'X-Token': token, ...extra }),
    sameOrigin: (extra = {}) => ({ 'Sec-Fetch-Site': 'same-origin', Origin: `http://127.0.0.1:${port}`, ...extra }),
  };
}

// 用 http.request（agent:false）送原樣標頭；回傳 { req, done }
function rawRequest(port, { method = 'GET', path: p = '/', headers = {}, body } = {}) {
  const hdrs = { Host: `127.0.0.1:${port}`, ...headers };
  let payload = null;
  if (body !== undefined) {
    payload = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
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
        allResponseBodies.push(text);
        let json;
        try { json = JSON.parse(text); } catch { json = undefined; }
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
      res.on('error', reject);
    });
    req.on('error', reject);
  });
  req.on('error', () => {}); // 中途斷線測試會主動 destroy
  if (payload) req.write(payload);
  req.end();
  return { req, done };
}

function request(port, opts) {
  return rawRequest(port, opts).done;
}

const CUES = [{ id: '1', text: 'おはようございます。' }, { id: '2', text: '今日はいい天気ですね。' }];
const subsBody = (cues = CUES, extra = {}) => ({ cues, targetLang: 'zh-TW', ...extra });

// ---------------------------------------------------------------------------

test('主要情境：安全矩陣、/health、翻譯、快取、紀錄、設定 API、/settings', async (t) => {
  const s = await startServer(t);

  await t.test('跑的是假替身', async () => {
    const r = await s.req({ path: '/health', headers: s.auth() });
    assert.equal(r.status, 200);
    assert.deepEqual(r.json, { ok: true, claudeVersion: FAKE_VERSION_LINE });
    assert.equal('error' in r.json, false);
    assert.equal(r.headers['cache-control'], 'no-store');
    assert.equal(r.headers['access-control-allow-origin'], undefined);
  });

  await t.test('/health 與 /translate：缺 token／錯 token → 401（不接受同源豁免）', async () => {
    for (const headers of [{}, { 'X-Token': 'wrong' }, { 'X-Token': wrongToken(s.token) }, s.sameOrigin()]) {
      const h = await s.req({ path: '/health', headers });
      assert.equal(h.status, 401, JSON.stringify(headers));
      assert.equal(h.json.error.code, 'UNAUTHORIZED');
      const tr = await s.req({ method: 'POST', path: '/translate/subtitles', headers, body: subsBody() });
      assert.equal(tr.status, 401);
    }
  });

  await t.test('偽造 Host（evil.com、localhost）→ 403', async () => {
    for (const host of [`evil.com:${s.port}`, `localhost:${s.port}`, '127.0.0.1:1', `127.0.0.1:${s.port}.evil.com`]) {
      const a = await s.req({ path: '/health', headers: s.auth({ Host: host }) });
      assert.equal(a.status, 403, host);
      assert.equal(a.json.error.code, 'FORBIDDEN');
      const b = await s.req({ path: '/api/settings', headers: s.auth({ Host: host }) });
      assert.equal(b.status, 403);
      const c = await s.req({ path: '/settings', headers: { Host: host } });
      assert.equal(c.status, 403);
      assert.ok(c.json.error.message.includes(`http://127.0.0.1:${s.port}/settings`));
      assert.equal(c.headers['x-frame-options'], 'DENY');
    }
  });

  await t.test('翻譯：MISS → HIT，命中不啟動 claude，紀錄寫入', async () => {
    const a = await s.req({ method: 'POST', path: '/translate/subtitles', headers: s.auth(), body: subsBody() });
    assert.equal(a.status, 200, a.text);
    assert.equal(a.headers['x-cache'], 'MISS');
    assert.deepEqual(a.json, { cues: [{ id: '1', text: '譯:おはようございます。' }, { id: '2', text: '譯:今日はいい天気ですね。' }] });
    const [row] = s.launches('json');
    assert.ok(row);
    // 多行、含反引號與雙引號的真提示詞原樣送到子程序
    const sp = row.argv[row.argv.indexOf('--system-prompt') + 1];
    assert.equal(sp, fs.readFileSync(path.join(__dirname, '..', 'prompts', 'subtitles-v4.md'), 'utf8'));
    assert.equal(row.argv.includes('--json-schema'), false, '字幕不帶 --json-schema（格式只靠驗證器）');
    assert.equal(s.launches('json').length, 1);

    const b = await s.req({ method: 'POST', path: '/translate/subtitles', headers: s.auth({ 'Content-Type': 'application/json; charset=utf-8' }), body: subsBody() });
    assert.equal(b.status, 200);
    assert.equal(b.headers['x-cache'], 'HIT');
    assert.deepEqual(b.json, a.json);
    assert.equal(s.launches('json').length, 1, '命中快取不啟動 claude');

    // 整數 id 原樣回傳
    const c = await s.req({ method: 'POST', path: '/translate/subtitles', headers: s.auth(), body: subsBody([{ id: 7, text: 'はい' }]) });
    assert.deepEqual(c.json, { cues: [{ id: 7, text: '譯:はい' }] });

    const st = await s.req({ path: '/api/status', headers: s.auth() });
    assert.equal(st.status, 200);
    const h = st.json.history;
    assert.equal(h.length, 3);
    assert.equal(h[0].count, 1);
    assert.equal(h[1].cached, true);
    assert.equal(h[2].cached, false);
    for (const e of h) {
      assert.deepEqual(Object.keys(e).sort(), ['cached', 'count', 'durationMs', 'error', 'id', 'model', 'ok', 'retried', 'task', 'timestamp']);
      assert.equal(e.task, 'subtitles');
      assert.equal(e.model, 'sonnet');
      assert.equal(e.ok, true);
      assert.equal(e.error, null);
      assert.equal(typeof e.timestamp, 'string');
    }
    assert.ok(s.logs.some((l) => /翻譯開始 task=subtitles model=sonnet cues=2 cached=false active=1 pending=0/.test(l)));
    assert.ok(s.logs.some((l) => /翻譯結束 .*result=ok retried=false inputTokens=10 outputTokens=5/.test(l)));
    assert.ok(s.logs.some((l) => /翻譯命中快取 .*cached=true/.test(l)));
  });

  await t.test('翻譯：輸入錯誤 400、415、空陣列、超量 413', async () => {
    const bad = [
      { cues: 'x' }, { cues: [{ id: '1' }] }, { cues: [{ id: '', text: 'a' }] },
      { cues: [{ id: '1', text: 'a' }, { id: '1', text: 'b' }] }, { cues: [], targetLang: 'fr' },
    ];
    for (const body of bad) {
      const r = await s.req({ method: 'POST', path: '/translate/subtitles', headers: s.auth(), body });
      assert.equal(r.status, 400, JSON.stringify(body));
      assert.equal(r.json.error.code, 'INVALID_REQUEST');
      assert.equal('details' in r.json.error, false);
    }
    const nonJson = await s.req({ method: 'POST', path: '/translate/subtitles', headers: s.auth(), body: '{oops' });
    assert.equal(nonJson.status, 400);
    assert.equal(nonJson.json.error.code, 'INVALID_JSON');
    const plain = await s.req({ method: 'POST', path: '/translate/subtitles', headers: s.auth({ 'Content-Type': 'text/plain' }), body: JSON.stringify(subsBody()) });
    assert.equal(plain.status, 415);
    assert.equal(plain.json.error.code, 'UNSUPPORTED_MEDIA_TYPE');
    const empty = await s.req({ method: 'POST', path: '/translate/subtitles', headers: s.auth(), body: { cues: [] } });
    assert.deepEqual(empty.json, { cues: [] });
    const many = Array.from({ length: 601 }, (_, i) => ({ id: String(i), text: 'a' }));
    const tooMany = await s.req({ method: 'POST', path: '/translate/subtitles', headers: s.auth(), body: { cues: many } });
    assert.equal(tooMany.status, 413);
    const huge = Buffer.alloc(2 * 1024 * 1024 + 10, 0x20);
    const tooBig = await s.req({ method: 'POST', path: '/translate/subtitles', headers: s.auth(), body: huge });
    assert.equal(tooBig.status, 413);
    assert.equal(tooBig.json.error.code, 'PAYLOAD_TOO_LARGE');
  });

  await t.test('/api/settings 來源規則：跨站 403、無 token 無同源標頭 401、同源與 token 200', async () => {
    const cross = [
      { Origin: 'https://evil.example', 'Sec-Fetch-Site': 'cross-site' },
      { 'Sec-Fetch-Site': 'cross-site' },
      { 'Sec-Fetch-Site': 'same-site' },
      { 'Sec-Fetch-Site': 'none' },
      { Origin: 'https://evil.example' },
      { 'Sec-Fetch-Site': 'same-origin', Origin: 'https://evil.example' },
      { 'Sec-Fetch-Site': 'same-origin', Origin: `http://localhost:${s.port}` },
    ];
    const before = fs.readFileSync(s.configPath);
    for (const headers of cross) {
      const g = await s.req({ path: '/api/settings', headers });
      assert.equal(g.status, 403, `GET ${JSON.stringify(headers)}`);
      const p = await s.req({ method: 'PUT', path: '/api/settings', headers, body: { concurrency: 5 } });
      assert.equal(p.status, 403, `PUT ${JSON.stringify(headers)}`);
      const st = await s.req({ path: '/api/status', headers });
      assert.equal(st.status, 403);
      const cc = await s.req({ method: 'POST', path: '/api/cache/clear', headers, body: {} });
      assert.equal(cc.status, 403);
    }
    assert.deepEqual(fs.readFileSync(s.configPath), before, '跨站請求沒有改到 config.json');

    const none = await s.req({ path: '/api/settings' });
    assert.equal(none.status, 401);
    const wrongTok = await s.req({ path: '/api/settings', headers: { 'X-Token': 'nope' } });
    assert.equal(wrongTok.status, 401);

    // 同源 GET（瀏覽器 GET 同源可不帶 Origin）
    const g1 = await s.req({ path: '/api/settings', headers: { 'Sec-Fetch-Site': 'same-origin' } });
    assert.equal(g1.status, 200);
    // 同源 PUT 一定要帶正確 Origin
    const p0 = await s.req({ method: 'PUT', path: '/api/settings', headers: { 'Sec-Fetch-Site': 'same-origin' }, body: { concurrency: 3 } });
    assert.equal(p0.status, 403);
    const p1 = await s.req({ method: 'PUT', path: '/api/settings', headers: s.sameOrigin(), body: { concurrency: 3 } });
    assert.equal(p1.status, 200, p1.text);
    const g2 = await s.req({ path: '/api/settings', headers: s.auth() });
    assert.equal(g2.status, 200);
    assert.equal(g2.json.settings.concurrency, 3);
    assert.equal(g2.headers['cache-control'], 'no-store');
  });

  await t.test('GET /api/settings 形狀', async () => {
    const r = await s.req({ path: '/api/settings', headers: s.auth() });
    assert.deepEqual(Object.keys(r.json).sort(), ['meta', 'settings']);
    assert.deepEqual(Object.keys(r.json.settings).sort(), ['ai', 'chat', 'concurrency', 'floatingBall', 'general', 'image', 'input', 'live', 'models', 'plamo', 'port', 'selection', 'subtitles', 'ticketMode', 'timeouts', 'token', 'userscriptAutoUpdate', 'webpage', 'write']);
    assert.equal(r.json.settings.ticketMode, false);
    assert.equal(r.json.settings.token, s.token);
    assert.equal(r.json.settings.claude, undefined);
    assert.deepEqual(Object.keys(r.json.settings.live).sort(), ['asrEngine', 'bilingual', 'displayLines', 'enabled', 'engine', 'fontPercent', 'interim', 'plamoGlossary', 'releaseAfterSec', 'shortcut', 'whisperModel'], '不含 pythonPath、PLaMo 路徑、Haas 的位址與模型名');
    assert.deepEqual(Object.keys(r.json.settings.general).sort(), ['disabledSites', 'displayMode', 'learningMode', 'targetLang', 'theme', 'translationOrder', 'uiLang', 'uiLangFollow', 'workTerms']);
    assert.equal(r.json.settings.general.workTerms, true);
    assert.equal(r.json.settings.general.uiLang, 'zh-TW');
    assert.equal(r.json.settings.general.uiLangFollow, true);
    assert.deepEqual(r.json.meta, {
      listeningPort: s.port, restartRequired: true, // 測試監聽隨機 port，與設定的 8787 不同
      allowedModels: ['opus', 'sonnet', 'haiku'], plamoTasks: ['webpage', 'selection', 'input', 'subtitles'], googleTasks: ['webpage', 'selection', 'input', 'subtitles', 'write', 'live'], targetLangs: ['zh-TW', 'zh-CN', 'en', 'ja', 'ko'],
      uiLangs: ['zh-TW', 'en', 'ja'], uiLangFollow: true, appVersion: TEST_APP_VERSION, userscriptVersion: TEST_SCRIPT_VERSION, vram: require('../vram').publicTable(),
      webpageModels: ['opus', 'sonnet', 'haiku', 'google'], // 測試機沒有 PLaMo 檔 → 不列 plamo
      inlineMinUnits: 1, // 行內重排最少收幾個單位（腳本看到 1 才把單一連結段落送成 units）
      imageContent: true, // 圖片交件收畫面內容（腳本看到才挑 canvas／blob 圖／blob 背景）
      ai: {
        provider: 'claude', accepted: { gpt: false, gemini: false }, fallback: { webpage: null, selection: null, input: null, write: null, subtitles: null },
        providers: { gpt: { state: null, reasonCode: null, loginMethod: null, probing: false }, gemini: { state: null, reasonCode: null, loginMethod: null, probing: false } },
      },
      webpageEngine: 'haiku', // 網頁翻譯現在實際會用的引擎（Claude 可用 → 設定值）
      mangaLocal: { installed: false }, // 漫畫本機元件（測試伺服器沒有元件根目錄 → 沒裝）
    });
    assert.deepEqual(r.json.settings.subtitles, defaultConfig().subtitles);
    // 網頁與反白的思考開關：預設關，公開設定看得到（設定頁靠它決定要不要顯示開關）
    assert.deepEqual(r.json.settings.webpage, defaultConfig().webpage);
    assert.deepEqual(r.json.settings.selection, defaultConfig().selection);
    assert.equal(r.json.settings.webpage.thinking, false);
    assert.equal(r.json.settings.selection.thinking, false);
    // 輸入框翻譯：設定區塊與模型、逾時都看得到預設值
    // triggerSpaces：0.9.6 已退役，回應固定補 false（給還沒更新的舊腳本），不在預設值裡
    assert.deepEqual(r.json.settings.input, { enabled: true, targetLang: 'en', shortcut: 'Alt+I', blockedSites: [], triggerSpaces: false });
    assert.deepEqual(r.json.settings.input, { ...defaultConfig().input, triggerSpaces: false });
    assert.ok(!('triggerSpaces' in defaultConfig().input));
    assert.equal(r.json.settings.models.input, 'haiku');
    assert.equal(r.json.settings.timeouts.input, 30);
    // 寫作輔助：設定區塊與模型、逾時都看得到預設值（meta 不另外列寫作的白名單，比照輸入框翻譯）
    assert.deepEqual(r.json.settings.write, { enabled: true, shortcut: 'Alt+W', targetLang: 'auto', tone: 'neutral', thinking: true, blockedSites: [] });
    assert.deepEqual(r.json.settings.write, defaultConfig().write);
    assert.equal(r.json.settings.models.write, 'sonnet');
    assert.equal(r.json.settings.timeouts.write, 60);
  });

  await t.test('PUT /api/settings：驗證失敗 400 附明細且檔案不變；不認得的欄位 400；token／claude 忽略', async () => {
    const before = fs.readFileSync(s.configPath);
    const r1 = await s.req({ method: 'PUT', path: '/api/settings', headers: s.auth(), body: { port: 'abc', concurrency: 0 } });
    assert.equal(r1.status, 400);
    assert.equal(r1.json.error.code, 'INVALID_SETTINGS');
    assert.deepEqual(r1.json.error.details.map((d) => d.path).sort(), ['concurrency', 'port']);
    for (const body of [{ timeouts: { subtitles: 0 } }, { models: { image: 'gpt-4' } }, { general: { theme: 'pink' } }, { general: { disabledSites: [''] } }]) {
      const r = await s.req({ method: 'PUT', path: '/api/settings', headers: s.auth(), body });
      assert.equal(r.status, 400, JSON.stringify(body));
      assert.ok(r.json.error.details.length > 0);
    }
    const r2 = await s.req({ method: 'PUT', path: '/api/settings', headers: s.auth(), body: { foo: 1, general: { bar: 2 } } });
    assert.equal(r2.status, 400);
    assert.deepEqual(r2.json.error.details.map((d) => d.path).sort(), ['foo', 'general.bar']);
    const r3 = await s.req({ method: 'PUT', path: '/api/settings', headers: s.auth({ 'Content-Type': 'text/plain' }), body: '{"concurrency":2}' });
    assert.equal(r3.status, 415);
    assert.deepEqual(fs.readFileSync(s.configPath), before, 'config.json 位元組不變');

    const r4 = await s.req({ method: 'PUT', path: '/api/settings', headers: s.auth(), body: { token: '', claude: { command: 'C:\\evil.exe' }, general: { disabledSites: [' a.com ', 'a.com'] } } });
    assert.equal(r4.status, 200, r4.text);
    assert.equal(r4.json.ok, true);
    assert.equal(r4.json.settings.token, s.token);
    assert.deepEqual(r4.json.settings.general.disabledSites, ['a.com']);
    const disk = JSON.parse(fs.readFileSync(s.configPath, 'utf8'));
    assert.equal(disk.token, s.token);
    assert.equal(disk.claude.command, process.execPath);
  });

  await t.test('PUT /api/settings：舊設定頁送來已退役的 input.triggerSpaces → 200 安靜忽略、不落盤、回應固定 false；其餘合法欄位照寫；頂層字面鍵 "input.triggerSpaces" 仍 400', async () => {
    const disk = () => JSON.parse(fs.readFileSync(s.configPath, 'utf8'));
    const r1 = await s.req({ method: 'PUT', path: '/api/settings', headers: s.auth(), body: { input: { triggerSpaces: false } } });
    assert.equal(r1.status, 200, r1.text);
    assert.equal(r1.json.settings.input.triggerSpaces, false);
    assert.ok(!('triggerSpaces' in disk().input));
    const r2 = await s.req({ method: 'PUT', path: '/api/settings', headers: s.sameOrigin(), body: { input: { triggerSpaces: true, targetLang: 'ja' } } });
    assert.equal(r2.status, 200, r2.text);
    assert.equal(r2.json.settings.input.triggerSpaces, false, '送 true 回應也是 false');
    assert.equal(r2.json.settings.input.targetLang, 'ja');
    assert.equal(disk().input.targetLang, 'ja');
    assert.ok(!('triggerSpaces' in disk().input), '磁碟上沒有舊鍵');
    const g = await s.req({ path: '/api/settings', headers: s.auth() });
    assert.equal(g.json.settings.input.triggerSpaces, false);
    const before = fs.readFileSync(s.configPath);
    const r3 = await s.req({ method: 'PUT', path: '/api/settings', headers: s.auth(), body: { 'input.triggerSpaces': false } });
    assert.equal(r3.status, 400);
    assert.deepEqual(r3.json.error.details.map((d) => d.path), ['input.triggerSpaces']);
    assert.deepEqual(fs.readFileSync(s.configPath), before, '400 不落盤');
    const back = await s.req({ method: 'PUT', path: '/api/settings', headers: s.auth(), body: { input: { targetLang: 'en' } } });
    assert.equal(back.status, 200, back.text);
  });

  await t.test('改 port → restartRequired；改回監聽中的 port → false', async () => {
    const r1 = await s.req({ method: 'PUT', path: '/api/settings', headers: s.auth(), body: { port: 9123 } });
    assert.equal(r1.json.restartRequired, true);
    const r2 = await s.req({ method: 'PUT', path: '/api/settings', headers: s.auth(), body: { port: s.port < 1024 ? 9124 : s.port } });
    assert.equal(r2.json.restartRequired, s.port < 1024);
    const st = await s.req({ path: '/api/status', headers: s.auth() });
    assert.equal(st.json.listeningPort, s.port);
    assert.equal(st.json.configuredPort, r2.json.settings.port);
  });

  await t.test('同時兩筆 PUT 改不同欄位，兩個欄位都是新值', async () => {
    const [a, b] = await Promise.all([
      s.req({ method: 'PUT', path: '/api/settings', headers: s.auth(), body: { models: { live: 'opus' } } }),
      s.req({ method: 'PUT', path: '/api/settings', headers: s.sameOrigin(), body: { general: { theme: 'dark', learningMode: true } } }),
    ]);
    assert.equal(a.status, 200);
    assert.equal(b.status, 200);
    const g = await s.req({ path: '/api/settings', headers: s.auth() });
    assert.equal(g.json.settings.models.live, 'opus');
    assert.equal(g.json.settings.general.theme, 'dark');
    assert.equal(g.json.settings.general.learningMode, true);
  });

  await t.test('concurrency 變更立即生效到佇列', async () => {
    await s.req({ method: 'PUT', path: '/api/settings', headers: s.auth(), body: { concurrency: 4 } });
    const st = await s.req({ path: '/api/status', headers: s.auth() });
    assert.equal(st.json.queue.maxConcurrency, 4);
  });

  await t.test('GET /api/status 形狀（含 isolation）', async () => {
    const r = await s.req({ path: '/api/status', headers: s.auth() });
    const j = r.json;
    assert.equal(r.headers['cache-control'], 'no-store');
    assert.equal(j.ok, true);
    assert.equal(j.claudeVersion, FAKE_VERSION_LINE);
    assert.equal(j.appVersion, TEST_APP_VERSION, '程式版本（package.json）');
    assert.equal(j.userscriptVersion, TEST_SCRIPT_VERSION, '伺服器附的腳本版本（@version），和程式版本分開');
    assert.deepEqual(Object.keys(j.queue).sort(), ['active', 'maxConcurrency', 'pending']);
    assert.ok(j.cache.files >= 2 && j.cache.bytes > 0);
    assert.deepEqual(j.isolation, { ok: true, reason: null, reasonCode: null, checkedVersion: FAKE_VERSION_LINE, tools: 0, mcpServers: 0, permissionMode: 'dontAsk' });
  });

  await t.test('POST /api/cache/clear', async () => {
    const plain = await s.req({ method: 'POST', path: '/api/cache/clear', headers: s.auth({ 'Content-Type': 'text/plain' }), body: '{}' });
    assert.equal(plain.status, 415);
    const before = (await s.req({ path: '/api/status', headers: s.auth() })).json.cache;
    const r = await s.req({ method: 'POST', path: '/api/cache/clear', headers: s.sameOrigin(), body: {} });
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(r.json, { ok: true, removedFiles: before.files, freedBytes: before.bytes });
    assert.equal(r.headers['cache-control'], 'no-store');
    const after = (await s.req({ path: '/api/status', headers: s.auth() })).json.cache;
    assert.deepEqual(after, { files: 0, bytes: 0 });
    const again = await s.req({ method: 'POST', path: '/translate/subtitles', headers: s.auth(), body: subsBody() });
    assert.equal(again.headers['x-cache'], 'MISS');
  });

  await t.test('GET /settings：只檢查 Host、帶安全標頭、每次從磁碟讀；缺檔 503', async () => {
    const a = await s.req({ path: '/settings' });
    assert.equal(a.status, 200);
    assert.equal(a.headers['content-type'], 'text/html; charset=utf-8');
    assert.match(a.text, /測試設定頁/);
    assert.equal(a.headers['x-frame-options'], 'DENY');
    assert.equal(a.headers['content-security-policy'], SETTINGS_CSP);
    assert.equal(a.headers['referrer-policy'], 'no-referrer');
    assert.equal(a.headers['x-content-type-options'], 'nosniff');
    assert.equal(a.headers['cache-control'], 'no-store');
    assert.ok(!a.text.includes(s.token));
    // 從別的網站點連結進來也要打得開
    const b = await s.req({ path: '/settings?x=1', headers: { 'Sec-Fetch-Site': 'cross-site', Origin: 'https://evil.example' } });
    assert.equal(b.status, 200);
    // 改頁面不用重啟
    fs.writeFileSync(s.htmlPath, '<!doctype html><title>第二版</title>');
    assert.match((await s.req({ path: '/settings' })).text, /第二版/);
    fs.unlinkSync(s.htmlPath);
    const c = await s.req({ path: '/settings' });
    assert.equal(c.status, 503);
    assert.equal(c.json.error.code, 'SETTINGS_PAGE_MISSING');
    assert.equal(c.headers['x-frame-options'], 'DENY');
  });

  await t.test('未知路徑 404、錯誤方法 405', async () => {
    assert.equal((await s.req({ path: '/nope' })).status, 404);
    const r = await s.req({ method: 'DELETE', path: '/api/settings', headers: s.auth() });
    assert.equal(r.status, 405);
    assert.equal(r.headers.allow, 'GET, PUT');
  });
});

test('逾時：timeouts.subtitles=1 → 504 TIMEOUT，子程序已清掉', async (t) => {
  const pidFile = path.join(root, 'srv-hang.pids');
  const s = await startServer(t, { env: { FAKE_CLAUDE_MODE: 'hang', FAKE_CLAUDE_PIDFILE: pidFile }, settings: { timeouts: { subtitles: 1 } } });
  const r = await s.req({ method: 'POST', path: '/translate/subtitles', headers: s.auth(), body: subsBody() });
  assert.equal(r.status, 504);
  assert.equal(r.json.error.code, 'TIMEOUT');
  for (const pid of procs.addPidFile(pidFile)) await procs.waitGone(pid, 8000, `pid ${pid} 結束`);
  const h = (await s.req({ path: '/api/status', headers: s.auth() })).json.history[0];
  assert.equal(h.ok, false);
  assert.equal(h.error.code, 'TIMEOUT');
  assert.equal(typeof h.error.message, 'string');
});

for (const [mode, code] of [['schema-always', 'SCHEMA_MISMATCH'], ['bad-always', 'INVALID_MODEL_JSON']]) {
  test(`字幕不帶 --json-schema、假替身兩次都輸出不合法（${mode}）→ 我們自己帶錯重試一次 → 502 ${code}，不寫快取`, async (t) => {
    const s = await startServer(t, { env: { FAKE_CLAUDE_MODE: mode } });
    const r = await s.req({ method: 'POST', path: '/translate/subtitles', headers: s.auth(), body: subsBody() });
    assert.equal(r.status, 502, r.text);
    assert.equal(r.json.error.code, code);
    const rows = s.launches('json');
    assert.deepEqual(rows.map((x) => x.retry), [false, true], '重試一次');
    for (const row of rows) assert.equal(row.argv.includes('--json-schema'), false);
    const st = (await s.req({ path: '/api/status', headers: s.auth() })).json;
    assert.equal(st.cache.files, 0, '失敗不寫快取');
  });
}

test('排隊中用戶端斷線 → 取消，假替身只被啟動 1 次', async (t) => {
  const hold = path.join(root, `hold-${Date.now()}-a`);
  const s = await startServer(t, { env: { FAKE_CLAUDE_HOLD_FILE: hold }, settings: { concurrency: 1 } });
  const first = s.raw({ method: 'POST', path: '/translate/subtitles', headers: s.auth(), body: subsBody([{ id: 'a', text: '一' }]) });
  await until(() => s.launches('json').length === 1, '第一筆開始執行');
  const second = s.raw({ method: 'POST', path: '/translate/subtitles', headers: s.auth(), body: subsBody([{ id: 'b', text: '二' }]) });
  second.done.catch(() => {});
  const status = async () => (await s.req({ path: '/api/status', headers: s.auth() })).json;
  await until(async () => (await status()).queue.pending === 1, '第二筆排隊中');
  second.req.destroy();
  await until(async () => (await status()).queue.pending === 0, '伺服器發現斷線並取消');
  fs.writeFileSync(hold, '');
  const r1 = await first.done;
  assert.equal(r1.status, 200);
  const st = await status();
  assert.deepEqual(st.queue, { active: 0, pending: 0, maxConcurrency: 1 });
  assert.equal(s.launches('json').length, 1, '被取消的那筆沒有啟動 claude');
  assert.ok(s.logs.some((l) => /翻譯取消/.test(l)));
  assert.equal(st.history.length, 1, '取消的不進紀錄');
});

test('排隊期間把字幕模型改成 haiku → 排隊那筆仍以 sonnet 執行並寫進 sonnet 的快取鍵', async (t) => {
  const hold = path.join(root, `hold-${Date.now()}-b`);
  const s = await startServer(t, { env: { FAKE_CLAUDE_HOLD_FILE: hold }, settings: { concurrency: 1 } });
  const cuesB = [{ id: 'b1', text: '二番目' }];
  const first = s.raw({ method: 'POST', path: '/translate/subtitles', headers: s.auth(), body: subsBody([{ id: 'a1', text: '一番目' }]) });
  await until(() => s.launches('json').length === 1, '第一筆開始執行');
  const second = s.raw({ method: 'POST', path: '/translate/subtitles', headers: s.auth(), body: subsBody(cuesB) });
  await until(async () => (await s.req({ path: '/api/status', headers: s.auth() })).json.queue.pending === 1, '第二筆排隊中');
  const put = await s.req({ method: 'PUT', path: '/api/settings', headers: s.auth(), body: { models: { subtitles: 'haiku' } } });
  assert.equal(put.json.settings.models.subtitles, 'haiku');
  fs.writeFileSync(hold, '');
  assert.equal((await first.done).status, 200);
  assert.equal((await second.done).status, 200);

  const rows = s.launches('json');
  assert.equal(rows.length, 2);
  const modelOf = (row) => row.argv[row.argv.indexOf('--model') + 1];
  assert.equal(modelOf(rows[1]), 'sonnet');
  const input = { cues: cuesB, title: null, targetLang: 'zh-TW' };
  const sonnetFile = s.srv.cache.fileFor(makeKey({ task: 'subtitles', model: 'sonnet', promptVersion: 'subtitles-v4', input }));
  const haikuFile = s.srv.cache.fileFor(makeKey({ task: 'subtitles', model: 'haiku', promptVersion: 'subtitles-v4', input }));
  assert.ok(fs.existsSync(sonnetFile), '寫在 sonnet 的鍵下');
  assert.equal(fs.existsSync(haikuFile), false);
  const entry = JSON.parse(fs.readFileSync(sonnetFile, 'utf8'));
  assert.equal(entry.model, 'sonnet');
  assert.equal(entry.task, 'subtitles');

  // 之後的新請求用 haiku
  const third = await s.req({ method: 'POST', path: '/translate/subtitles', headers: s.auth(), body: subsBody(cuesB) });
  assert.equal(third.headers['x-cache'], 'MISS');
  assert.equal(modelOf(s.launches('json')[2]), 'haiku');
});

test('排隊滿了 → 503 QUEUE_FULL；close() → 排隊與執行中的都拿到 503 SHUTTING_DOWN，子程序清掉', async (t) => {
  const hold = path.join(root, `hold-${Date.now()}-c`);
  const s = await startServer(t, { ...CLEAN_SHUTDOWN, env: { FAKE_CLAUDE_HOLD_FILE: hold }, settings: { concurrency: 1 }, maxPending: 1 });
  const running = s.raw({ method: 'POST', path: '/translate/subtitles', headers: s.auth(), body: subsBody([{ id: '1', text: 'a' }]) });
  await until(() => s.launches('json').length === 1, '第一筆開始執行');
  const queued = s.raw({ method: 'POST', path: '/translate/subtitles', headers: s.auth(), body: subsBody([{ id: '2', text: 'b' }]) });
  await until(async () => (await s.req({ path: '/api/status', headers: s.auth() })).json.queue.pending === 1, '第二筆排隊中');
  const full = await s.req({ method: 'POST', path: '/translate/subtitles', headers: s.auth(), body: subsBody([{ id: '3', text: 'c' }]) });
  assert.equal(full.status, 503);
  assert.equal(full.json.error.code, 'QUEUE_FULL');

  const childPid = s.launches('json')[0].pid;
  assert.equal(pidExists(childPid), true);
  await s.srv.close();
  const [q, r] = await Promise.all([queued.done, running.done]);
  assert.equal(q.status, 503);
  assert.equal(q.json.error.code, 'SHUTTING_DOWN');
  assert.equal(r.status, 503);
  assert.equal(r.json.error.code, 'SHUTTING_DOWN');
  await procs.waitGone(childPid, 8000, '執行中的子程序已清掉');
  assert.equal(s.srv.children.size, 0);
});

test('隔離自檢不通過 → /translate 503、/health ok:false；/settings 與 /api/settings 照常', async (t) => {
  const s = await startServer(t, { env: { FAKE_CLAUDE_INIT: JSON.stringify({ tools: ['Bash'] }) } });
  const tr = await s.req({ method: 'POST', path: '/translate/subtitles', headers: s.auth(), body: subsBody() });
  assert.equal(tr.status, 503);
  assert.equal(tr.json.error.code, 'ISOLATION_CHECK_FAILED');
  assert.equal(s.launches('json').length, 0, '沒有啟動翻譯');
  const h = await s.req({ path: '/health', headers: s.auth() });
  assert.equal(h.status, 200);
  assert.equal(h.json.ok, false);
  assert.equal(h.json.claudeVersion, FAKE_VERSION_LINE);
  assert.match(h.json.error, /1 個工具/);
  assert.equal((await s.req({ path: '/settings' })).status, 200);
  assert.equal((await s.req({ path: '/api/settings', headers: s.auth() })).status, 200);
  const st = (await s.req({ path: '/api/status', headers: s.auth() })).json;
  assert.equal(st.isolation.ok, false);
  assert.equal(st.isolation.reasonCode, 'TOOLS_NOT_EMPTY');
  assert.match(st.isolation.reason, /1 個工具/);
  assert.equal(st.isolation.tools, 1);
  assert.equal(st.history[0].error.code, 'ISOLATION_CHECK_FAILED');
  assert.ok(s.logs.some((l) => /隔離自檢不通過/.test(l)));
});

test('找不到 claude → /health ok:false 附白話原因；伺服器照常啟動', async (t) => {
  const s = await startServer(t, {
    resolveCommand: () => { throw new ClaudeError('SPAWN_ERROR', '找不到 claude 可執行檔（測試）', { notFound: true }); },
    components: { root: null },
  });
  const h = await s.req({ path: '/health', headers: s.auth() });
  assert.equal(h.json.ok, false);
  assert.equal(h.json.claudeVersion, null);
  assert.match(h.json.error, /找不到 claude/);
  assert.equal((await s.req({ path: '/settings' })).status, 200);
  // 沒帶腳本版本（或 0.15.61 以前的腳本）：照以前 ISOLATION_CHECK_FAILED
  const tr = await s.req({ method: 'POST', path: '/translate/subtitles', headers: s.auth(), body: subsBody() });
  assert.equal(tr.status, 503);
  assert.equal(tr.json.error.code, 'ISOLATION_CHECK_FAILED');
  // 0.15.61 以後的腳本：沒有替代引擎的功能回 CLAUDE_NOT_FOUND（plans/yakuru-claude-onboarding.md；網頁改 Google 見 claude-fallback-http.test.js）
  const trNew = await s.req({ method: 'POST', path: '/translate/subtitles', headers: s.auth({ 'X-Imt-Script': '0.15.61' }), body: subsBody() });
  assert.deepEqual([trNew.status, trNew.json.error.code], [503, 'CLAUDE_NOT_FOUND']);
  const st = (await s.req({ path: '/api/status', headers: s.auth() })).json;
  assert.equal(st.claude.state, 'missing');
  assert.equal(st.isolation.ok, false);
  assert.equal(st.isolation.reasonCode, 'CLAUDE_NOT_FOUND');
  assert.match(st.isolation.reason, /找不到 claude/);
  // 訊息先講白話與做法（安裝或改用其他引擎），原本的細節接在後面
  assert.match(st.isolation.reason, /^找不到 Claude Code。請安裝 Claude Code，或到「模型」改用其他引擎（細節：找不到 claude 可執行檔（測試））$/);
  assert.match(h.json.error, /^找不到 Claude Code。/);
  // 環境頁的 Claude 那一列：找不到
  const comp = (await s.req({ path: '/api/components', headers: s.auth() })).json;
  assert.deepEqual(comp.env.claude, { found: false, version: null });
});

test('有裝但不能用（設定的路徑是 .cmd 包裝、CLAUDE_BIN 指到不存在的檔）→ CLAUDE_UNUSABLE：訊息是「無法啟動 Claude Code」＋細節，不叫人安裝；環境頁不寫找不到', async (t) => {
  const cases = [
    ['.cmd 包裝', () => resolveClaudeCommand({ claude: { command: 'C:\\x\\claude.cmd', argsPrefix: [] } }), /\.cmd 包裝檔/],
    ['CLAUDE_BIN 指到不存在的檔', () => resolveClaudeCommand({ claude: { command: 'auto', argsPrefix: [] } }, {
      platform: 'win32', env: { CLAUDE_BIN: 'D:\\missing\\claude.exe' }, findCandidates: () => [], exists: () => false,
    }), /CLAUDE_BIN 指向的檔案不存在：D:\\missing\\claude\.exe/],
  ];
  for (const [label, resolveCommand, detailRe] of cases) {
    const s = await startServer(t, { resolveCommand, components: { root: null } });
    const st = (await s.req({ path: '/api/status', headers: s.auth() })).json;
    assert.equal(st.isolation.ok, false, label);
    assert.equal(st.isolation.reasonCode, 'CLAUDE_UNUSABLE', label);
    assert.match(st.isolation.reason, detailRe, `${label}：reason 是原本的細節`);
    assert.doesNotMatch(st.isolation.reason, /請安裝|找不到 Claude Code/, label);
    const h = await s.req({ path: '/health', headers: s.auth() });
    assert.equal(h.json.ok, false);
    assert.match(h.json.error, /^無法啟動 Claude Code：/, label);
    assert.match(h.json.error, detailRe, label);
    assert.doesNotMatch(h.json.error, /請安裝/, label);
    const tr = await s.req({ method: 'POST', path: '/translate/subtitles', headers: s.auth(), body: subsBody() });
    assert.equal(tr.status, 503, label);
    assert.equal(tr.json.error.code, 'ISOLATION_CHECK_FAILED', label);
    const comp = (await s.req({ path: '/api/components', headers: s.auth() })).json;
    assert.equal(comp.env.claude.found, true, `${label}：不是「找不到」（頁面不標需要 Claude Code）`);
  }
});

test('隔離自檢過程丟出例外 → /api/status 的 reasonCode 為 CHECK_ERROR', async (t) => {
  const claudeModule = require('../claude');
  const original = claudeModule.checkIsolation;
  claudeModule.checkIsolation = async () => { throw new Error('模擬自檢例外'); };
  try {
    // 版本查詢失敗：/api/status 不會因「版本與上次自檢不同」再觸發一次自檢，結果才停得住
    const s = await startServer(t, { env: { FAKE_CLAUDE_VERSION_FAIL: '1' } });
    assert.equal(s.srv.getIsolation().reasonCode, 'CHECK_ERROR');
    const st = (await s.req({ path: '/api/status', headers: s.auth() })).json;
    assert.equal(st.isolation.ok, false);
    assert.equal(st.isolation.reasonCode, 'CHECK_ERROR');
    assert.match(st.isolation.reason, /模擬自檢例外/);
  } finally {
    claudeModule.checkIsolation = original;
  }
});

test('自檢進行中：/api/status 的 ok／reason／reasonCode 都是 null；逾時後 reasonCode 為 NO_INIT', async (t) => {
  // 假替身永不送 init：第一次自檢要等到 isolationTimeoutMs 才結束
  const s = await startServer(t, { env: { FAKE_CLAUDE_INIT: 'none' }, isolationTimeoutMs: 2000, waitIsolation: false });
  const during = (await s.req({ path: '/api/status', headers: s.auth() })).json;
  assert.equal(during.isolation.ok, null);
  assert.equal(during.isolation.reason, null);
  assert.equal(during.isolation.reasonCode, null);
  await s.srv.isolationReady;
  const after = (await s.req({ path: '/api/status', headers: s.auth() })).json;
  assert.equal(after.isolation.ok, false);
  assert.equal(after.isolation.reasonCode, 'NO_INIT');
  assert.match(after.isolation.reason, /沒有讀到/);
});

test('general.uiLang：PUT 往返寫入磁碟；同一個設定檔重啟新的伺服器實例後值還在；非法值 400', async (t) => {
  const a = await startServer(t);
  const g0 = await a.req({ path: '/api/settings', headers: a.auth() });
  assert.equal(g0.json.settings.general.uiLang, 'zh-TW');
  assert.deepEqual(g0.json.meta.uiLangs, ['zh-TW', 'en', 'ja']);

  for (const lang of ['en', 'ja']) {
    const p = await a.req({ method: 'PUT', path: '/api/settings', headers: a.sameOrigin(), body: { general: { uiLang: lang } } });
    assert.equal(p.status, 200, p.text);
    assert.equal(p.json.settings.general.uiLang, lang);
    assert.equal(JSON.parse(fs.readFileSync(a.configPath, 'utf8')).general.uiLang, lang);
    const g = await a.req({ path: '/api/settings', headers: a.auth() });
    assert.equal(g.json.settings.general.uiLang, lang);
  }

  const before = fs.readFileSync(a.configPath);
  for (const bad of ['zh-CN', 'fr', '', 123, null]) {
    const r = await a.req({ method: 'PUT', path: '/api/settings', headers: a.auth(), body: { general: { uiLang: bad } } });
    assert.equal(r.status, 400, JSON.stringify(bad));
    assert.equal(r.json.error.code, 'INVALID_SETTINGS');
    assert.deepEqual(r.json.error.details.map((d) => d.path), ['general.uiLang']);
  }
  assert.deepEqual(fs.readFileSync(a.configPath), before, '非法值不改 config.json');

  await a.srv.close();
  const b = await startServer(t, { reuse: a });
  assert.notEqual(b.srv, a.srv);
  const g = await b.req({ path: '/api/settings', headers: b.auth() });
  assert.equal(g.status, 200);
  assert.equal(g.json.settings.general.uiLang, 'ja');
});

test('general.uiLangFollow（介面語言跟著預設目標語言）：meta 旗標；PATCH quick 改目標語言 → 回應與磁碟的 uiLang 跟著換；PUT 只送不同的 uiLang → 跟著關掉；舊版腳本讀新回應拿到具體語言', async (t) => {
  const a = await startServer(t);
  const disk = () => JSON.parse(fs.readFileSync(a.configPath, 'utf8')).general;
  const g0 = await a.req({ path: '/api/settings', headers: a.auth() });
  assert.equal(g0.json.meta.uiLangFollow, true);
  assert.deepEqual([g0.json.settings.general.uiLang, g0.json.settings.general.uiLangFollow], ['zh-TW', true]);

  // 懸浮球面板改預設目標語言（跟著）
  const old = require(path.join(__dirname, '..', 'test-fixtures', 'translate-0.15.18.user.js'));
  for (const [target, ui] of [['ja', 'ja'], ['ko', 'en'], ['zh-TW', 'zh-TW'], ['en', 'en']]) {
    const r = await a.req({ method: 'PATCH', path: '/api/settings/quick', headers: a.auth(), body: { targetLang: target } });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.settings.general.uiLang, ui, target);
    assert.equal(disk().uiLang, ui, target);
    // 舊版腳本（0.15.18 快照）只認具體語言：照樣讀到換過的介面語言
    assert.equal(old.settingsView(r.json.settings).uiLang, ui, `舊腳本 ${target}`);
  }

  // 新設定頁選「跟著」
  let p = await a.req({ method: 'PUT', path: '/api/settings', headers: a.sameOrigin(), body: { general: { uiLang: 'ja' } } });
  assert.equal(p.status, 200, p.text);
  assert.deepEqual([p.json.settings.general.uiLang, p.json.settings.general.uiLangFollow], ['ja', false], '舊設定頁只送 uiLang → 固定');
  assert.deepEqual([disk().uiLang, disk().uiLangFollow], ['ja', false]);
  p = await a.req({ method: 'PATCH', path: '/api/settings/quick', headers: a.auth(), body: { targetLang: 'zh-TW' } });
  assert.equal(p.json.settings.general.uiLang, 'ja', '固定時改目標語言，介面不變');
  p = await a.req({ method: 'PUT', path: '/api/settings', headers: a.sameOrigin(), body: { general: { uiLangFollow: true } } });
  assert.equal(p.status, 200, p.text);
  assert.deepEqual([p.json.settings.general.uiLang, disk().uiLang, disk().uiLangFollow], ['zh-TW', 'zh-TW', true]);
  // 非布林 → 400、不落盤
  const before = fs.readFileSync(a.configPath);
  const bad = await a.req({ method: 'PUT', path: '/api/settings', headers: a.sameOrigin(), body: { general: { uiLangFollow: 'yes' } } });
  assert.equal(bad.status, 400);
  assert.deepEqual(bad.json.error.details.map((d) => d.path), ['general.uiLangFollow']);
  assert.deepEqual(fs.readFileSync(a.configPath), before);
});

test('claude 版本變了 → 重新自檢', async (t) => {
  const vfile = path.join(root, `version-${Date.now()}.txt`);
  fs.writeFileSync(vfile, '1.0.0');
  const s = await startServer(t, { env: { FAKE_CLAUDE_VERSION_FILE: vfile }, versionTtlOkMs: 0 });
  let st = (await s.req({ path: '/api/status', headers: s.auth() })).json;
  assert.equal(st.isolation.checkedVersion, '1.0.0 (Claude Code)');
  assert.equal(s.launches('stream-json').length, 1);
  fs.writeFileSync(vfile, '2.0.0');
  const h = await s.req({ path: '/health', headers: s.auth() });
  assert.equal(h.json.ok, true);
  assert.equal(h.json.claudeVersion, '2.0.0 (Claude Code)');
  st = (await s.req({ path: '/api/status', headers: s.auth() })).json;
  assert.equal(st.isolation.checkedVersion, '2.0.0 (Claude Code)');
  assert.equal(s.launches('stream-json').length, 2);
});

test('meta.userscriptVersion：讀腳本標頭的 @version；改檔不重啟就讀到新值；沒檔／沒版本／讀不到 → null 且 200', async (t) => {
  const s = await startServer(t);
  const version = async () => {
    const r = await s.req({ path: '/api/settings', headers: s.auth() });
    assert.equal(r.status, 200, r.text);
    return r.json.meta.userscriptVersion;
  };
  assert.equal(await version(), TEST_SCRIPT_VERSION);

  fs.writeFileSync(s.scriptPath, userscriptText('1.2.3').replace(/\n/g, '\r\n')); // CRLF 也要讀得到
  assert.equal(await version(), '1.2.3');

  fs.writeFileSync(s.scriptPath, '// ==UserScript==\n// @name x\n// ==/UserScript==\n// @version 5.5.5\n');
  assert.equal(await version(), null, '標頭裡沒有 @version（標頭外的不算）');

  fs.writeFileSync(s.scriptPath, '// @version 5.5.5\n');
  assert.equal(await version(), null, '沒有 ==UserScript== 標頭');

  fs.unlinkSync(s.scriptPath);
  assert.equal(await version(), null, '檔案不存在');

  fs.mkdirSync(s.scriptPath); // 路徑是資料夾：讀檔丟 EISDIR
  assert.equal(await version(), null, '讀檔失敗');

  // 同源讀取（設定頁的方式）也帶這個鍵；授權規則不變
  const so = await s.req({ path: '/api/settings', headers: { 'Sec-Fetch-Site': 'same-origin' } });
  assert.equal(so.status, 200);
  assert.equal(so.json.meta.userscriptVersion, null);
  const none = await s.req({ path: '/api/settings' });
  assert.equal(none.status, 401);
  assert.equal(none.json.meta, undefined);
});

test('meta.userscriptVersion：腳本路徑指到不存在的資料夾 → null', async (t) => {
  const s = await startServer(t, { userscriptPath: path.join(root, 'no-such-dir', 'translate.user.js') });
  const r = await s.req({ path: '/api/settings', headers: s.auth() });
  assert.equal(r.status, 200);
  assert.equal(r.json.meta.userscriptVersion, null);
});

test('subtitles 設定：PUT 巢狀部分更新只改送來的欄位、color 存小寫；非法值 400 附明細且檔案不變', async (t) => {
  const s = await startServer(t);
  const defaults = defaultConfig().subtitles;
  const g0 = await s.req({ path: '/api/settings', headers: s.auth() });
  assert.deepEqual(g0.json.settings.subtitles, defaults);

  const p1 = await s.req({ method: 'PUT', path: '/api/settings', headers: s.sameOrigin(), body: { subtitles: { offsetMs: 200 } } });
  assert.equal(p1.status, 200, p1.text);
  assert.deepEqual(p1.json.settings.subtitles, { ...defaults, offsetMs: 200 });

  const p2 = await s.req({ method: 'PUT', path: '/api/settings', headers: s.sameOrigin(), body: { subtitles: { translation: { color: '#FFCC00' } } } });
  assert.equal(p2.status, 200, p2.text);
  const expected = { ...defaults, offsetMs: 200, translation: { ...defaults.translation, color: '#ffcc00' } };
  assert.deepEqual(p2.json.settings.subtitles, expected);
  assert.deepEqual(JSON.parse(fs.readFileSync(s.configPath, 'utf8')).subtitles, expected);
  assert.deepEqual((await s.req({ path: '/api/settings', headers: s.auth() })).json.settings.subtitles, expected);

  const before = fs.readFileSync(s.configPath);
  const bad = await s.req({ method: 'PUT', path: '/api/settings', headers: s.auth(), body: { subtitles: { bottomPercent: 41, source: { color: 'red', fontPercent: 201 } } } });
  assert.equal(bad.status, 400);
  assert.equal(bad.json.error.code, 'INVALID_SETTINGS');
  assert.deepEqual(bad.json.error.details.map((d) => d.path).sort(), ['subtitles.bottomPercent', 'subtitles.source.color', 'subtitles.source.fontPercent']);
  assert.deepEqual(bad.json.error.details.find((d) => d.path === 'subtitles.bottomPercent'), { path: 'subtitles.bottomPercent', message: '必須是 0 到 40 之間的整數' });
  const unknown = await s.req({ method: 'PUT', path: '/api/settings', headers: s.auth(), body: { subtitles: { size: 3, translation: { font: 'x' } } } });
  assert.equal(unknown.status, 400);
  assert.deepEqual(unknown.json.error.details, [
    { path: 'subtitles.size', message: '不認得的欄位' },
    { path: 'subtitles.translation.font', message: '不認得的欄位' },
  ]);
  assert.deepEqual(fs.readFileSync(s.configPath), before, '非法值不改 config.json');
});

test('webpage.thinking／selection.thinking：PUT 往返寫入磁碟、GET 反映新值；非布林 400 附正確路徑且檔案不變', async (t) => {
  const s = await startServer(t);
  for (const section of ['webpage', 'selection']) {
    const defaults = defaultConfig()[section];
    const g0 = await s.req({ path: '/api/settings', headers: s.auth() });
    assert.equal(g0.json.settings[section].thinking, false, section);

    for (const v of [true, false]) {
      const p = await s.req({ method: 'PUT', path: '/api/settings', headers: s.sameOrigin(), body: { [section]: { thinking: v } } });
      assert.equal(p.status, 200, p.text);
      assert.deepEqual(p.json.settings[section], { ...defaults, thinking: v }, `${section}=${v}：只改送來的欄位`);
      assert.equal(JSON.parse(fs.readFileSync(s.configPath, 'utf8'))[section].thinking, v);
      const g = await s.req({ path: '/api/settings', headers: s.auth() });
      assert.equal(g.json.settings[section].thinking, v);
    }

    const before = fs.readFileSync(s.configPath);
    for (const bad of ['true', 1, null]) {
      const r = await s.req({ method: 'PUT', path: '/api/settings', headers: s.auth(), body: { [section]: { thinking: bad } } });
      assert.equal(r.status, 400, JSON.stringify(bad));
      assert.equal(r.json.error.code, 'INVALID_SETTINGS');
      assert.deepEqual(r.json.error.details, [{ path: `${section}.thinking`, message: '必須是布林值（true 或 false）' }]);
    }
    assert.deepEqual(fs.readFileSync(s.configPath), before, '非法值不改 config.json');
  }
});

test('翻譯 context：不合法 400；有前文時提示詞多一段前文、快取鍵不同；空陣列與沒帶共用快取', async (t) => {
  const s = await startServer(t);
  const post = (body) => s.req({ method: 'POST', path: '/translate/subtitles', headers: s.auth(), body });

  for (const [context, re] of [
    [Array.from({ length: 11 }, () => ({ text: 'a' })), /context 最多 10 句/],
    [[{ text: 'a'.repeat(2001) }], /context 合計最多 2000 字元/],
    [[{ text: 1 }], /context\[0\]\.text 必須是非空字串/],
    [[{ text: '' }], /context\[0\]\.text 必須是非空字串/],
    ['x', /context 必須是陣列/],
  ]) {
    const r = await post(subsBody(CUES, { context }));
    assert.equal(r.status, 400, JSON.stringify(context).slice(0, 80));
    assert.equal(r.json.error.code, 'INVALID_REQUEST');
    assert.match(r.json.error.message, re);
  }
  assert.equal(s.launches('json').length, 0, '不合法的請求沒有啟動 claude');

  const a = await post(subsBody(CUES));
  assert.equal(a.headers['x-cache'], 'MISS');
  const b = await post(subsBody(CUES, { context: [] }));
  assert.equal(b.headers['x-cache'], 'HIT', '空陣列等同沒帶');
  const c = await post(subsBody(CUES, { context: [{ text: '（フリーレン）行こう' }] }));
  assert.equal(c.status, 200, c.text);
  assert.equal(c.headers['x-cache'], 'MISS', '前文不同就是不同快取');
  assert.deepEqual(c.json, a.json, '回傳只有 cues 的譯文');
  const d = await post(subsBody(CUES, { context: [{ text: '（フリーレン）行こう' }] }));
  assert.equal(d.headers['x-cache'], 'HIT');

  const rows = s.launches('json');
  assert.equal(rows.length, 2);
  assert.ok(!rows[0].prompt.includes('<context>'));
  assert.ok(rows[1].prompt.includes('<context>\n["（フリーレン）行こう"]\n</context>'));
  assert.ok(rows[1].prompt.indexOf('<context>') < rows[1].prompt.indexOf('<input>\n'));
  const sp = rows[1].argv[rows[1].argv.indexOf('--system-prompt') + 1];
  assert.ok(!sp.includes('行こう'), '前文不進系統提示');
});

// ---- 同一段同時多筆：共用進行中的工作 ----

const SHARED_LOG = /翻譯共用進行中工作/;

test('同一段同時兩筆 → 只啟動 1 次 claude，兩筆都 200 MISS，紀錄 1 筆', async (t) => {
  const hold = path.join(root, `hold-${Date.now()}-d`);
  const s = await startServer(t, { env: { FAKE_CLAUDE_HOLD_FILE: hold } });
  const body = subsBody([{ id: 's1', text: '同じ段' }]);
  const a = s.raw({ method: 'POST', path: '/translate/subtitles', headers: s.auth(), body });
  await until(() => s.launches('json').length === 1, '第一筆開始執行');
  const b = s.raw({ method: 'POST', path: '/translate/subtitles', headers: s.auth(), body });
  await until(() => s.logs.some((l) => SHARED_LOG.test(l)), '第二筆共用進行中工作');
  fs.writeFileSync(hold, '');
  const [ra, rb] = await Promise.all([a.done, b.done]);
  for (const r of [ra, rb]) {
    assert.equal(r.status, 200, r.text);
    assert.equal(r.headers['x-cache'], 'MISS');
    assert.deepEqual(r.json, { cues: [{ id: 's1', text: '譯:同じ段' }] });
  }
  assert.equal(s.launches('json').length, 1, '只啟動 1 次');
  const st = (await s.req({ path: '/api/status', headers: s.auth() })).json;
  assert.equal(st.history.length, 1);
  assert.deepEqual(st.queue, { active: 0, pending: 0, maxConcurrency: 4 });
});

test('同一段兩筆都在排隊、其中一筆斷線 → 另一筆照常 200，佇列工作沒被取消', async (t) => {
  const hold = path.join(root, `hold-${Date.now()}-e`);
  const s = await startServer(t, { env: { FAKE_CLAUDE_HOLD_FILE: hold }, settings: { concurrency: 1 } });
  const post = (body) => s.raw({ method: 'POST', path: '/translate/subtitles', headers: s.auth(), body });
  const status = async () => (await s.req({ path: '/api/status', headers: s.auth() })).json;
  const blocker = post(subsBody([{ id: 'x', text: '卡住名額' }]));
  await until(() => s.launches('json').length === 1, '先卡住名額');
  const body = subsBody([{ id: 's1', text: '同じ段' }]);
  const a = post(body);
  a.done.catch(() => {});
  const b = post(body);
  await until(() => s.logs.some((l) => SHARED_LOG.test(l)), 'B 接上 A 的工作');
  assert.equal((await status()).queue.pending, 1, '同一段只佔 1 個排隊位置');
  a.req.destroy();
  await until(() => s.logs.some((l) => /翻譯取消/.test(l)), '伺服器發現 A 斷線');
  assert.equal((await status()).queue.pending, 1, 'B 還在等：佇列工作留著');
  fs.writeFileSync(hold, '');
  assert.equal((await blocker.done).status, 200);
  const rb = await b.done;
  assert.equal(rb.status, 200, rb.text);
  assert.equal(rb.headers['x-cache'], 'MISS');
  assert.deepEqual(rb.json, { cues: [{ id: 's1', text: '譯:同じ段' }] });
  assert.equal(s.launches('json').length, 2, '卡名額那筆＋同一段 1 次');
  assert.equal((await status()).history.length, 2);
});

test('同一段執行中斷線 → 照常跑完；新來的同一段接上這次執行，不重啟 claude', async (t) => {
  const hold = path.join(root, `hold-${Date.now()}-f`);
  const s = await startServer(t, { env: { FAKE_CLAUDE_HOLD_FILE: hold } });
  const body = subsBody([{ id: 's1', text: '同じ段' }]);
  const a = s.raw({ method: 'POST', path: '/translate/subtitles', headers: s.auth(), body });
  a.done.catch(() => {});
  await until(() => s.launches('json').length === 1, 'A 開始執行');
  a.req.destroy();
  const b = s.raw({ method: 'POST', path: '/translate/subtitles', headers: s.auth(), body });
  await until(() => s.logs.some((l) => SHARED_LOG.test(l)), 'B 接上執行中的工作');
  fs.writeFileSync(hold, '');
  const rb = await b.done;
  assert.equal(rb.status, 200, rb.text);
  assert.equal(rb.headers['x-cache'], 'MISS');
  assert.equal(s.launches('json').length, 1, '沒有第二次啟動');
  assert.equal(s.logs.some((l) => /翻譯取消/.test(l)), false, '執行中斷線不算取消');
  assert.equal((await s.req({ path: '/api/status', headers: s.auth() })).json.history.length, 1);
});

// ---- 人名對照表：POST /translate/glossary（名字都是自編的）----

const GLOSSARY_NAMES = ['ハルカ', 'ジン'];
const glossaryBody = (extra = {}) => ({ speakers: [...GLOSSARY_NAMES], title: '自編作品', targetLang: 'zh-TW', ...extra });
const GLOSSARY_OK = { entries: [{ source: 'ジン', target: '名ジン' }, { source: 'ハルカ', target: '名ハルカ' }] };
const postGlossary = (s, body, headers = s.auth()) => s.req({ method: 'POST', path: '/translate/glossary', headers, body });

test('對照表端點：通行碼、內容型別、輸入驗證；MISS → HIT、帶完整隔離旗標、不寫 history、log 不含名字', async (t) => {
  const s = await startServer(t);
  for (const headers of [{}, { 'X-Token': wrongToken(s.token) }, s.sameOrigin()]) {
    const r = await postGlossary(s, glossaryBody(), headers);
    assert.equal(r.status, 401, JSON.stringify(headers));
    assert.equal(r.json.error.code, 'UNAUTHORIZED');
  }
  const plain = await s.req({ method: 'POST', path: '/translate/glossary', headers: s.auth({ 'Content-Type': 'text/plain' }), body: JSON.stringify(glossaryBody()) });
  assert.equal(plain.status, 415);
  for (const body of [{}, { speakers: [] }, { speakers: ['ハル\nカ'] }, { speakers: ['a'], targetLang: 'fr' }, [1]]) {
    const r = await postGlossary(s, body);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal(r.json.error.code, 'INVALID_REQUEST');
  }
  const get = await s.req({ path: '/translate/glossary', headers: s.auth() });
  assert.equal(get.status, 405);
  assert.equal(s.launches('json').length, 0, '不合法的請求沒有啟動 claude');

  const a = await postGlossary(s, glossaryBody());
  assert.equal(a.status, 200, a.text);
  assert.equal(a.headers['x-cache'], 'MISS');
  assert.deepEqual(a.json, GLOSSARY_OK);
  const rows = s.launches('json');
  assert.equal(rows.length, 1, '假替身啟動 1 次');
  const { argv, prompt } = rows[0];
  const at = argv.indexOf('--setting-sources');
  assert.ok(at > 0);
  assert.deepEqual(argv.slice(at, at + ISOLATION_FLAGS.length), [...ISOLATION_FLAGS], '帶完整隔離旗標');
  assert.equal(argv[argv.indexOf('--model') + 1], 'sonnet');
  assert.equal(argv[argv.indexOf('--system-prompt') + 1], fs.readFileSync(path.join(__dirname, '..', 'prompts', 'glossary-v1.md'), 'utf8'));
  assert.equal(argv.includes('--json-schema'), false, '對照表不帶 --json-schema（格式只靠驗證器）');
  assert.deepEqual(JSON.parse(prompt.match(/<input>\n([\s\S]*?)\n<\/input>/)[1]).speakers, ['ジン', 'ハルカ']);

  const b = await postGlossary(s, glossaryBody({ speakers: ['ハルカ', ' ジン', 'ハルカ'] }));
  assert.equal(b.status, 200);
  assert.equal(b.headers['x-cache'], 'HIT', '順序、重複、空白不同仍是同一把鍵');
  assert.deepEqual(b.json, GLOSSARY_OK);
  assert.equal(s.launches('json').length, 1, '命中快取不啟動 claude');

  const st = (await s.req({ path: '/api/status', headers: s.auth() })).json;
  assert.equal(st.history.length, 0, '對照表不寫 history');
  assert.ok(s.logs.some((l) => /對照表開始 model=sonnet speakers=2/.test(l)));
  assert.ok(s.logs.some((l) => /對照表結束 .*result=ok/.test(l)));
  assert.ok(s.logs.some((l) => /對照表命中快取/.test(l)));
  for (const l of s.logs) for (const n of [...GLOSSARY_NAMES, '自編作品']) assert.ok(!l.includes(n), `log 含名字：${l}`);
});

test('對照表端點：假替身輸出不合法 → 502 且不寫快取；改回正常後同一請求成功；字幕端點不受影響', async (t) => {
  const modeFile = path.join(root, `glossary-mode-${Date.now()}.txt`);
  fs.writeFileSync(modeFile, 'bad-always');
  const s = await startServer(t, { env: { FAKE_CLAUDE_GLOSSARY_MODE_FILE: modeFile } });
  const cacheFiles = async () => (await s.req({ path: '/api/status', headers: s.auth() })).json.cache.files;

  const r1 = await postGlossary(s, glossaryBody());
  assert.equal(r1.status, 502, r1.text);
  assert.equal(r1.json.error.code, 'INVALID_MODEL_JSON');
  assert.equal(s.launches('json').length, 2, '輸出不合法時重試一次（現有行為）');
  assert.equal(await cacheFiles(), 0, '失敗不寫快取');

  fs.writeFileSync(modeFile, 'schema-always');
  const r2 = await postGlossary(s, glossaryBody());
  assert.equal(r2.status, 502);
  assert.equal(r2.json.error.code, 'SCHEMA_MISMATCH');
  for (const n of GLOSSARY_NAMES) assert.ok(!r2.json.error.message.includes(n), '錯誤訊息不含名字');
  assert.equal(await cacheFiles(), 0);

  // 對照表的失敗模式只影響對照表請求
  const sub = await s.req({ method: 'POST', path: '/translate/subtitles', headers: s.auth(), body: subsBody() });
  assert.equal(sub.status, 200, sub.text);
  const before = s.launches('json').length;

  fs.unlinkSync(modeFile);
  const r3 = await postGlossary(s, glossaryBody());
  assert.equal(r3.status, 200, r3.text);
  assert.equal(r3.headers['x-cache'], 'MISS');
  assert.deepEqual(r3.json, GLOSSARY_OK);
  assert.equal(s.launches('json').length, before + 1);
  const r4 = await postGlossary(s, glossaryBody());
  assert.equal(r4.headers['x-cache'], 'HIT');
});

test('對照表端點：第一次輸出不合法、重試成功 → 200、啟動 2 次、寫快取，之後 HIT', async (t) => {
  const s = await startServer(t, { env: { FAKE_CLAUDE_GLOSSARY_MODE: 'schema-once' } });
  const a = await postGlossary(s, glossaryBody());
  assert.equal(a.status, 200, a.text);
  assert.equal(a.headers['x-cache'], 'MISS');
  assert.deepEqual(a.json, GLOSSARY_OK);
  const rows = s.launches('json');
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((r) => r.retry), [false, true]);
  assert.ok(s.logs.some((l) => /對照表結束 .*result=ok retried=true/.test(l)));
  const b = await postGlossary(s, glossaryBody());
  assert.equal(b.headers['x-cache'], 'HIT');
  assert.equal(s.launches('json').length, 2);
});

test('字幕帶 glossary：假替身收到 <glossary>、回應的括號標記等於假替身回的標記（伺服器不改寫）、快取存同一份；不帶照常；不合法 400', async (t) => {
  const s = await startServer(t);
  const post = (body) => s.req({ method: 'POST', path: '/translate/subtitles', headers: s.auth(), body });
  const glossary = [{ source: 'ハルカ', target: '遙' }, { source: 'ジン', target: '仁' }];
  const sorted = [{ source: 'ジン', target: '仁' }, { source: 'ハルカ', target: '遙' }];
  const cues = [
    { id: 'g1', text: '（ハルカ）行くよ' },
    { id: 'g2', text: '（ジン）\n待って' },
    { id: 'g3', text: '（ハルカ）' },        // 整句只有括號
    { id: 'g4', text: '(リオ)はい' },         // 表外名字
  ];

  for (const bad of ['x', [{ source: 'ハルカ', target: '（遙）' }], [{ source: 'ハルカ', target: '遙' }, { source: 'ハルカ', target: '春' }]]) {
    const r = await post(subsBody(cues, { glossary: bad }));
    assert.equal(r.status, 400, JSON.stringify(bad));
    assert.equal(r.json.error.code, 'INVALID_REQUEST');
  }
  assert.equal(s.launches('json').length, 0);

  const a = await post(subsBody(cues, { glossary }));
  assert.equal(a.status, 200, a.text);
  assert.equal(a.headers['x-cache'], 'MISS');
  assert.deepEqual(a.json.cues.map((c) => c.text), ['（模:ハルカ）譯:行くよ', '（模:ジン）\n譯:待って', '（模:ハルカ）', '(模:リオ)譯:はい'], '假替身回的括號標記原樣通過');
  const [row] = s.launches('json');
  assert.equal(row.argv[row.argv.indexOf('--system-prompt') + 1], fs.readFileSync(path.join(__dirname, '..', 'prompts', 'subtitles-v4.md'), 'utf8'));
  const g = row.prompt.match(/\n<glossary>\n([\s\S]*?)\n<\/glossary>/);
  assert.ok(g, '假替身收到 <glossary>');
  assert.deepEqual(JSON.parse(g[1]), sorted);
  assert.ok(row.prompt.indexOf('<glossary>\n') < row.prompt.indexOf('<input>\n'));

  const file = s.srv.cache.fileFor(makeKey({
    task: 'subtitles', model: 'sonnet', promptVersion: 'subtitles-v4',
    input: { cues, title: null, targetLang: 'zh-TW', glossary: sorted },
  }));
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).data.cues.map((c) => c.text), a.json.cues.map((c) => c.text), '快取存同一份（模型原樣輸出）');

  const b = await post(subsBody(cues, { glossary: [...glossary].reverse() }));
  assert.equal(b.headers['x-cache'], 'HIT');
  assert.deepEqual(b.json, a.json);

  // 舊版腳本（不帶 glossary）照常
  const c = await post(subsBody(cues));
  assert.equal(c.status, 200, c.text);
  assert.equal(c.headers['x-cache'], 'MISS', '有沒有對照表是不同快取');
  assert.deepEqual(c.json.cues.map((x) => x.text), cues.map((x) => `譯:${x.text}`));
  assert.ok(!s.launches('json')[1].prompt.includes('<glossary>'));
  const d = await post(subsBody(cues, { glossary: [] }));
  assert.equal(d.headers['x-cache'], 'HIT', '空陣列等同沒帶');
  assert.equal(s.launches('json').length, 2);
});

// ---------------------------------------------------------------------------
// PATCH /api/settings/quick：給油猴腳本懸浮球面板用的窄權限寫入（只認 X-Token、只收四個鍵）
// ---------------------------------------------------------------------------

const QUICK = '/api/settings/quick';
const patchQuick = (s, body, headers = s.auth()) => s.req({ method: 'PATCH', path: QUICK, headers, body });
// 回應不可含通行碼（收尾那個測試會略過含 "settings" 的回應，所以這裡逐筆自己檢查）
function assertNoToken(s, r) {
  assert.ok(!r.text.includes(s.token), `回應含通行碼（${r.status}）`);
  if (r.json && r.json.settings) assert.equal(Object.prototype.hasOwnProperty.call(r.json.settings, 'token'), false, 'settings 不可有 token 欄位');
}

test('PATCH /api/settings/quick：只認通行碼（沒帶／帶錯 401，帶同源標頭也一樣）、Host 不對 403、不是 JSON 415、太大 413、內容不對 400，全部不落盤', async (t) => {
  const s = await startServer(t);
  const before = fs.readFileSync(s.configPath);
  const ok = { targetLang: 'ja' };

  const cases = [
    ['沒帶通行碼', {}, ok, 401, 'UNAUTHORIZED'],
    ['帶錯通行碼', { 'X-Token': wrongToken(s.token) }, ok, 401, 'UNAUTHORIZED'],
    ['同源標頭但沒帶通行碼（沒有同源豁免）', s.sameOrigin(), ok, 401, 'UNAUTHORIZED'],
    ['同源標頭＋帶錯通行碼', s.sameOrigin({ 'X-Token': wrongToken(s.token) }), ok, 401, 'UNAUTHORIZED'],
    ['沒帶通行碼、內容也壞：先擋通行碼', {}, '{bad json', 401, 'UNAUTHORIZED'],
    ['Host 不對', s.auth({ Host: `localhost:${s.port}` }), ok, 403, 'FORBIDDEN'],
    ['Host 是別的網域', s.auth({ Host: 'evil.example' }), ok, 403, 'FORBIDDEN'],
    ['不是 JSON', s.auth({ 'Content-Type': 'text/plain' }), JSON.stringify(ok), 415, 'UNSUPPORTED_MEDIA_TYPE'],
    ['不合法的 JSON', s.auth(), '{bad json', 400, 'INVALID_JSON'],
    ['空內容', s.auth(), '', 400, 'INVALID_REQUEST'],
    ['空物件', s.auth(), {}, 400, 'INVALID_SETTINGS'],
    ['陣列', s.auth(), [ok], 400, 'INVALID_SETTINGS'],
    ['字串', s.auth(), '"ja"', 400, 'INVALID_SETTINGS'],
    ['null', s.auth(), 'null', 400, 'INVALID_SETTINGS'],
  ];
  for (const [label, headers, body, status, code] of cases) {
    const r = await patchQuick(s, body, headers);
    assert.equal(r.status, status, `${label}：${r.text}`);
    assert.equal(r.json.error.code, code, label);
    assertNoToken(s, r);
  }

  // 白名單以外的鍵：整筆拒絕（即使同時帶了合法的鍵）、明細指出是哪個鍵
  for (const extra of [
    { port: 9999 }, { token: 'x'.repeat(64) }, { claude: { command: 'evil' } }, { models: { webpage: 'opus' } },
    { timeouts: { webpage: 1 } }, { userscriptAutoUpdate: true }, { ticketMode: true }, { concurrency: 8 },
    { general: { targetLang: 'ja' } }, { webpage: { scope: 'all' } }, { disabledSites: ['a.com'] },
    { autoTranslateSites: ['a.com'] }, { 'webpage.thinking': true }, { uiLang: 'en' }, { autoTranslate: true },
    JSON.parse('{"__proto__": {"targetLang": "ja"}}'),
  ]) {
    const r = await patchQuick(s, { targetLang: 'ja', ...extra });
    const key = Object.keys(extra)[0];
    assert.equal(r.status, 400, `${key}：${r.text}`);
    assert.equal(r.json.error.code, 'INVALID_SETTINGS', key);
    assert.deepEqual(r.json.error.details, [{ path: key, message: '不認得的欄位' }], key);
    assertNoToken(s, r);
  }

  // 太大：沿用設定 API 的上限（2 MB）
  const big = JSON.stringify({ targetLang: 'ja', pad: 'x'.repeat(2 * 1024 * 1024) });
  const r413 = await patchQuick(s, big);
  assert.equal(r413.status, 413);
  assert.equal(r413.json.error.code, 'PAYLOAD_TOO_LARGE');

  // 方法：只有 PATCH；既有的 /api/settings 照舊沒有 PATCH
  const g = await s.req({ path: QUICK, headers: s.auth() });
  assert.equal(g.status, 405);
  assert.equal(g.headers.allow, 'PATCH');
  const old = await s.req({ method: 'PATCH', path: '/api/settings', headers: s.auth(), body: ok });
  assert.equal(old.status, 405);
  assert.equal(old.headers.allow, 'GET, PUT');

  assert.deepEqual(fs.readFileSync(s.configPath), before, '以上全部不改 config.json');
  assert.equal(s.srv.store.get().general.targetLang, 'zh-TW');
});

test('PATCH /api/settings/quick：targetLang／displayMode／scope 各自與混合更新成功、寫檔、回應不含通行碼；值不合法 → 400 且整筆不落盤', async (t) => {
  const s = await startServer(t);
  const disk = () => JSON.parse(fs.readFileSync(s.configPath, 'utf8'));

  let r = await patchQuick(s, { targetLang: 'ja' });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.ok, true);
  assertNoToken(s, r);
  assert.equal(r.json.settings.general.targetLang, 'ja');
  assert.equal(disk().general.targetLang, 'ja');
  // 已退役的 input.triggerSpaces：回應固定補 false（舊腳本會把這份回應寫進設定快照），磁碟上沒有
  assert.equal(r.json.settings.input.triggerSpaces, false);
  assert.ok(!('triggerSpaces' in disk().input));
  // settings 的形狀和 GET /api/settings 的 settings 相同，只少了 token
  const got = (await s.req({ path: '/api/settings', headers: s.auth() })).json.settings;
  const { token, ...gotNoToken } = got;
  assert.equal(token, s.token);
  assert.deepEqual(r.json.settings, gotNoToken);

  r = await patchQuick(s, { displayMode: 'translation' });
  assert.equal(r.status, 200, r.text);
  assert.equal(disk().general.displayMode, 'translation');
  assert.equal(disk().general.targetLang, 'ja', '只改送來的鍵');

  r = await patchQuick(s, { scope: 'all' });
  assert.equal(r.status, 200, r.text);
  assert.equal(disk().webpage.scope, 'all');

  for (const on of [false, true, false]) {
    r = await patchQuick(s, { chatEnabled: on });
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(disk().chat, { ...defaultConfig().chat, enabled: on });
    assert.equal(r.json.settings.chat.enabled, on);
  }

  r = await patchQuick(s, { targetLang: 'en', displayMode: 'dual', scope: 'main', autoTranslateSite: { host: 'example.com', enabled: true } });
  assert.equal(r.status, 200, r.text);
  assertNoToken(s, r);
  const d = disk();
  assert.equal(d.general.targetLang, 'en');
  assert.equal(d.general.displayMode, 'dual');
  assert.equal(d.webpage.scope, 'main');
  assert.deepEqual(d.webpage.autoTranslateSites, ['example.com']);
  assert.equal(d.token, s.token, '通行碼不變');
  // 其他設定不受影響
  const def = defaultConfig();
  assert.equal(d.port, def.port);
  assert.deepEqual(d.models, def.models);
  assert.deepEqual(d.floatingBall, def.floatingBall);

  // 值不合法：整筆不收（同一筆裡合法的鍵也不寫）
  const before = fs.readFileSync(s.configPath);
  for (const [body, path] of [
    [{ targetLang: 'fr' }, 'general.targetLang'],
    [{ targetLang: null }, 'general.targetLang'],
    [{ displayMode: 'both' }, 'general.displayMode'],
    [{ scope: 'sidebar' }, 'webpage.scope'],
    [{ scope: 1 }, 'webpage.scope'],
    [{ scope: 'main-and-sidebar', targetLang: 'xx' }, 'general.targetLang'],
    [{ targetLang: 'ja', displayMode: 'nope' }, 'general.displayMode'],
    ...['true', 1, 0, null, {}].map((v) => [{ chatEnabled: v, targetLang: 'ja' }, 'chatEnabled']),
  ]) {
    r = await patchQuick(s, body);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal(r.json.error.code, 'INVALID_SETTINGS');
    assert.deepEqual(r.json.error.details.map((e) => e.path), [path], JSON.stringify(body));
    assertNoToken(s, r);
  }
  assert.deepEqual(fs.readFileSync(s.configPath), before, '不合法的請求不改 config.json');
  // 面板只送 main／all，但伺服器照 config 的列舉收 main-and-sidebar（與設定頁一致）
  r = await patchQuick(s, { scope: 'main-and-sidebar' });
  assert.equal(r.status, 200, r.text);
});

test('PATCH /api/settings/quick：autoTranslateSite 的 host 格式不對 400；新增不重複、移除連網址形式一起拿掉、上層網域不動；滿 500 筆 400；兩筆同時新增都留下', async (t) => {
  const s = await startServer(t, { settings: { webpage: { autoTranslateSites: ['https://Shop.Example.com/path', 'example.com', 'other.org'] } } });
  const sites = () => JSON.parse(fs.readFileSync(s.configPath, 'utf8')).webpage.autoTranslateSites;
  const site = (host, enabled) => patchQuick(s, { autoTranslateSite: { host, enabled } });

  // 形狀與 host 格式
  const before = fs.readFileSync(s.configPath);
  for (const [body, path] of [
    [{ autoTranslateSite: 'example.com' }, 'autoTranslateSite'],
    [{ autoTranslateSite: null }, 'autoTranslateSite'],
    [{ autoTranslateSite: ['example.com', true] }, 'autoTranslateSite'],
    [{ autoTranslateSite: { host: 'a.com' } }, 'autoTranslateSite.enabled'],
    [{ autoTranslateSite: { host: 'a.com', enabled: 'true' } }, 'autoTranslateSite.enabled'],
    [{ autoTranslateSite: { enabled: true } }, 'autoTranslateSite.host'],
    [{ autoTranslateSite: { host: 'a.com', enabled: true, list: ['b.com'] } }, 'autoTranslateSite.list'],
    ...['Example.com', 'https://a.com', 'a.com/path', 'a.com:8080', ' a.com', 'a.com ', 'a b.com', 'a.com.', '.a.com',
      '*.a.com', 'user@a.com', 'a..com', '', `${'a'.repeat(253)}.com`, 42, null, ['a.com']]
      .map((host) => [{ autoTranslateSite: { host, enabled: true } }, 'autoTranslateSite.host']),
  ]) {
    const r = await patchQuick(s, { targetLang: 'ja', ...body });
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal(r.json.error.code, 'INVALID_SETTINGS');
    assert.deepEqual(r.json.error.details.map((e) => e.path), [path], JSON.stringify(body));
    assertNoToken(s, r);
  }
  assert.deepEqual(fs.readFileSync(s.configPath), before, 'host 不合格的請求整筆不落盤（同一筆裡的 targetLang 也不寫）');

  // 新增：正規化後已經在清單裡 → 不重複加（仍回 200）
  let r = await site('example.com', true);
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(sites(), ['https://Shop.Example.com/path', 'example.com', 'other.org']);
  r = await site('shop.example.com', true);
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(sites(), ['https://Shop.Example.com/path', 'example.com', 'other.org'], '網址形式的項目正規化後相同，也算已經有了');
  r = await site('news.example.jp', true);
  assert.equal(r.status, 200, r.text);
  assertNoToken(s, r);
  assert.deepEqual(r.json.settings.webpage.autoTranslateSites, ['https://Shop.Example.com/path', 'example.com', 'other.org', 'news.example.jp']);
  assert.deepEqual(sites(), r.json.settings.webpage.autoTranslateSites);

  // 移除：正規化後等於這個主機的全部拿掉（含設定頁手動加的網址形式）；上層網域 example.com 不動
  r = await site('shop.example.com', false);
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(sites(), ['example.com', 'other.org', 'news.example.jp']);
  // 移除清單裡沒有的主機：不報錯、清單不變
  r = await site('missing.example.net', false);
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(sites(), ['example.com', 'other.org', 'news.example.jp']);
  // 移除子網域不會動到上層網域的規則
  r = await site('www.other.org', false);
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(sites(), ['example.com', 'other.org', 'news.example.jp']);

  // 兩筆同時新增不同網站 → 兩筆都在
  const [a, b] = await Promise.all([site('a.example', true), site('b.example', true)]);
  assert.equal(a.status, 200, a.text);
  assert.equal(b.status, 200, b.text);
  assert.deepEqual(sites().slice(-2).sort(), ['a.example', 'b.example']);
  assert.equal(sites().length, 5);
});

test('PATCH /api/settings/quick：清單滿 500 筆 → 新增 400 不落盤；已在清單裡的照樣 200；移除一筆後又能加', async (t) => {
  const full = Array.from({ length: 500 }, (_, i) => `s${i}.example`);
  const s = await startServer(t, { settings: { webpage: { autoTranslateSites: full } } });
  const before = fs.readFileSync(s.configPath);
  let r = await patchQuick(s, { autoTranslateSite: { host: 'one-more.example', enabled: true } });
  assert.equal(r.status, 400, r.text);
  assert.equal(r.json.error.code, 'INVALID_SETTINGS');
  assert.deepEqual(r.json.error.details.map((e) => e.path), ['webpage.autoTranslateSites']);
  assertNoToken(s, r);
  r = await patchQuick(s, { targetLang: 'ja', autoTranslateSite: { host: 'one-more.example', enabled: true } });
  assert.equal(r.status, 400, '同一筆裡的 targetLang 也不寫');
  assert.deepEqual(fs.readFileSync(s.configPath), before);

  r = await patchQuick(s, { autoTranslateSite: { host: 's7.example', enabled: true } });
  assert.equal(r.status, 200, '已在清單裡：不用加，不算超過');
  r = await patchQuick(s, { autoTranslateSite: { host: 's7.example', enabled: false } });
  assert.equal(r.status, 200, r.text);
  r = await patchQuick(s, { autoTranslateSite: { host: 'one-more.example', enabled: true } });
  assert.equal(r.status, 200, r.text);
  const sites = JSON.parse(fs.readFileSync(s.configPath, 'utf8')).webpage.autoTranslateSites;
  assert.equal(sites.length, 500);
  assert.ok(!sites.includes('s7.example'));
  assert.equal(sites[499], 'one-more.example');
});

// 拿掉使用者自填的 Google 官方金鑰（plans/imt-lite-google-pa.md）：舊 config.json 留著 google.apiKey、舊設定頁分頁送來 google 欄位都要相容
test('Google 舊金鑰：舊 config.json 帶 google.apiKey 照樣啟動；GET／PUT／quick 回應沒有 google、不含舊金鑰；舊分頁送 google（apiKey／apiKeySet）回 200 並安靜忽略；存一次設定後磁碟上的 google 清掉', async (t) => {
  const KEY = 'AIzaFAKE_key_for_api_test_0123';
  const s = await startServer(t, { settings: { google: { apiKey: KEY } } });
  assert.equal(JSON.parse(fs.readFileSync(s.configPath, 'utf8')).google.apiKey, KEY, '前提：舊檔帶著金鑰');
  const g0 = await s.req({ path: '/api/settings', headers: s.auth() });
  assert.equal(g0.status, 200);
  assert.ok(!('google' in g0.json.settings));
  assert.ok(!g0.text.includes(KEY));
  assert.equal(JSON.parse(fs.readFileSync(s.configPath, 'utf8')).google.apiKey, KEY, '載入時不改寫檔案');
  const p1 = await s.req({ method: 'PUT', path: '/api/settings', headers: s.sameOrigin(), body: { google: { apiKey: 'AIzaNEW_key_from_old_tab_0123' } } });
  assert.equal(p1.status, 200, p1.text);
  assert.ok(!('google' in p1.json.settings));
  assert.ok(!p1.text.includes(KEY) && !p1.text.includes('AIzaNEW'));
  const p2 = await s.req({ method: 'PUT', path: '/api/settings', headers: s.sameOrigin(), body: { concurrency: 4, google: { apiKeySet: true } } });
  assert.equal(p2.status, 200, p2.text);
  assert.equal(p2.json.settings.concurrency, 4);
  const disk = JSON.parse(fs.readFileSync(s.configPath, 'utf8'));
  assert.ok(!('google' in disk), '存設定後磁碟沒有 google');
  assert.equal(disk.concurrency, 4);
  const q = await s.req({ method: 'PATCH', path: '/api/settings/quick', headers: s.auth(), body: { targetLang: 'ja' } });
  assert.equal(q.status, 200, q.text);
  assert.ok(!('google' in q.json.settings));
});

test('收尾：log 與回應都不含 token；所有假替身行程都已結束', async () => {
  for (const logs of allServerLogs) {
    for (const line of logs) for (const tok of allTokens) assert.ok(!line.includes(tok), `log 含 token：${line}`);
  }
  for (const body of allResponseBodies) {
    if (body.includes('"settings"')) continue; // GET/PUT /api/settings 本來就回傳 token
    for (const tok of allTokens) assert.ok(!body.includes(tok), '回應含 token');
  }
  assert.ok(allServerLogs.some((logs) => logs.some((l) => /伺服器已啟動：http:\/\/127\.0\.0\.1:\d+/.test(l))));
  for (const f of allLogFiles) readLaunches(f);
  assert.ok(procs.size() > 5);
  // 整套測試負載重時 Windows 殺樹可能要好幾秒：放寬到 30 秒（真的漏掉的行程仍會在這裡被抓到）
  await procs.waitAllGone(30000, '所有假替身行程結束');
});

test('GET /api/gpu（設定頁的顯示卡記憶體卡片）：偽造 Host 403、沒通行碼 401、通行碼或同源 200；只收 GET；查不到 → 200＋available:false（不回 500、不外漏例外）', async (t) => {
  let calls = 0;
  let next = { available: true, name: 'Test GPU', totalMb: 8192, usedMb: 2048, errorCode: null };
  const s = await startServer(t, { gpuQuery: async () => { calls += 1; if (next instanceof Error) throw next; return next; } });
  assert.equal((await s.req({ path: '/api/gpu', headers: s.auth({ Host: `evil.com:${s.port}` }) })).status, 403);
  for (const headers of [{}, { 'X-Token': wrongToken(s.token) }]) assert.equal((await s.req({ path: '/api/gpu', headers })).status, 401);
  assert.equal(calls, 0, '沒通過授權不執行 nvidia-smi');
  const ok = await s.req({ path: '/api/gpu', headers: s.auth() });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.json, { available: true, name: 'Test GPU', totalMb: 8192, usedMb: 2048, errorCode: null });
  assert.equal(ok.headers['cache-control'], 'no-store');
  assert.equal((await s.req({ path: '/api/gpu', headers: s.sameOrigin() })).status, 200);
  assert.equal(calls, 2, '每次請求查一次（不快取）');
  assert.equal((await s.req({ method: 'POST', path: '/api/gpu', headers: s.auth(), body: {} })).status, 405);
  next = { available: false, name: null, totalMb: null, usedMb: null, errorCode: 'GPU_TIMEOUT' };
  assert.deepEqual((await s.req({ path: '/api/gpu', headers: s.auth() })).json, next);
  next = new Error('secret-boom C:\\Users\\x');
  const boom = await s.req({ path: '/api/gpu', headers: s.auth() });
  assert.equal(boom.status, 200);
  assert.deepEqual(boom.json, { available: false, name: null, totalMb: null, usedMb: null, errorCode: 'GPU_UNAVAILABLE' });
  assert.ok(!boom.text.includes('secret-boom'));
});

test('POST /api/haas/restart：沒通行碼 401；沒選 Haas（或沒裝）→ 409 HAAS_NOT_WANTED；body 不是物件 → 400', async (t) => {
  const s = await startServer(t);
  assert.equal((await s.req({ method: 'POST', path: '/api/haas/restart', headers: {}, body: {} })).status, 401);
  assert.equal((await s.req({ method: 'GET', path: '/api/haas/restart', headers: s.auth() })).status, 405);
  const r = await s.req({ method: 'POST', path: '/api/haas/restart', headers: s.auth(), body: {} });
  assert.equal(r.status, 409);
  assert.equal(r.json.error.code, 'HAAS_NOT_WANTED');
  assert.equal((await s.req({ method: 'POST', path: '/api/haas/restart', headers: s.auth(), body: [] })).status, 400);
});
