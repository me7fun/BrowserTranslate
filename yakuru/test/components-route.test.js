'use strict';
// 可選元件的 HTTP 路由（plans/imt-lite-dist-stage2.md 的 API 節）：GET /api/components、POST /api/components/install｜remove｜cancel。
// 授權沿用 security.authorizeApi（通行碼或設定頁同源）；內文只收 { id, confirm }（帶網址、路徑、版本一律 400）；回應不含通行碼；
// 安裝期間被維護鎖擋下的直播字幕回 503 COMPONENT_MAINTENANCE；關機取消工作。元件用暫存根目錄＋假 HTTPS＋假執行檔。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

const { createServer } = require('../server');
const { defaultConfig, deepMerge } = require('../config');
const H = require('../test-fixtures/components-harness');

const FAKE_CLAUDE = path.join(__dirname, '..', 'test-fixtures', 'fake-claude.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(cond, label, timeoutMs = 15000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    if (await cond()) return;
    if (Date.now() > end) throw new Error(`等待逾時：${label}`);
    await sleep(15);
  }
}
async function fastKill(child) {
  if (child.exitCode === null && child.signalCode === null) {
    const closed = new Promise((r) => child.once('close', r));
    try { child.kill(); } catch { /* ignore */ }
    await Promise.race([closed, sleep(3000)]);
  }
  return { clean: true };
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
        resolve({ status: res.statusCode, text, json });
      });
      res.on('error', reject);
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

let fake;
test.before(async () => { fake = await H.startFakeHttps(); H.serveManifest(fake, H.fullManifest()); });
test.after(async () => { await fake.close(); });

async function startServer(t, { components = true, settings = {}, workerCommand } = {}) {
  const env = H.makeRoot('yakuru-components-route-');
  const configPath = path.join(env.dir, 'config.json');
  const token = `QZTOKEN${crypto.randomBytes(24).toString('hex')}`;
  const cfg = deepMerge(defaultConfig(), { token, claude: { command: process.execPath, argsPrefix: [FAKE_CLAUDE] }, ...settings });
  fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2));
  const ctl = { fail: new Set(), delay: {}, log: env.log };
  const opts = H.componentOptions(env, fake, ctl);
  delete opts.log;
  const srv = await createServer({
    configPath, cacheDir: path.join(env.dir, 'cache'), settingsHtmlPath: path.join(env.dir, 'settings.html'),
    userscriptPath: path.join(env.dir, 'translate.user.js'), port: 0, log: H.quietLog, claudeCwd: path.join(env.dir, 'cwd'),
    killTree: fastKill, childEnv: { FAKE_CLAUDE_VERSION: 'fake-1.0.0' },
    liveWorkerCommand: workerCommand || (() => ({ command: process.execPath, args: ['-e', 'setTimeout(()=>{},1)'], checkExists: true })),
    ...(components ? { components: opts } : {}),
  });
  // 先關伺服器再刪暫存資料夾（伺服器還開著時 Windows 刪不掉）
  t.after(async () => { await srv.close(); fs.rmSync(env.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  await srv.isolationReady;
  await srv.componentsReady;
  const port = srv.port;
  const s = {
    srv, env, ctl, token, port,
    req: (o) => rawRequest(port, o),
    auth: (extra = {}) => ({ 'X-Token': token, ...extra }),
    sameOrigin: (extra = {}) => ({ 'Sec-Fetch-Site': 'same-origin', Origin: `http://127.0.0.1:${port}`, ...extra }),
  };
  s.get = (headers = s.auth()) => s.req({ path: '/api/components', headers });
  s.post = (action, body, headers = s.auth()) => s.req({ method: 'POST', path: `/api/components/${action}`, headers, body });
  s.waitIdle = () => until(async () => (await s.get()).json.job === null, '工作結束');
  return s;
}

test('授權：沒有通行碼的程式 401、跨站 403、設定頁同源可以；POST 同源要帶 Origin', async (t) => {
  const s = await startServer(t);
  assert.equal((await s.get({})).status, 401);
  assert.equal((await s.get({ 'Sec-Fetch-Site': 'cross-site', Origin: 'https://evil.example' })).status, 403);
  assert.equal((await s.get({ 'Sec-Fetch-Site': 'same-site' })).status, 403);
  assert.equal((await s.get({ 'X-Token': 'wrong' })).status, 401);
  assert.equal((await s.get(s.sameOrigin())).status, 200);
  assert.equal((await s.get(s.auth())).status, 200);
  for (const action of ['install', 'remove', 'cancel']) {
    const body = action === 'cancel' ? { id: 'llama-server' } : { id: 'llama-server', confirm: true };
    assert.equal((await s.post(action, body, {})).status, 401, action);
    assert.equal((await s.post(action, body, { 'Sec-Fetch-Site': 'cross-site', Origin: 'https://evil.example' })).status, 403, action);
    assert.equal((await s.post(action, body, { 'Sec-Fetch-Site': 'same-origin' })).status, 403, `${action} 沒有 Origin`);
  }
  assert.ok(!fs.existsSync(path.join(s.env.root, 'plamo')), '被拒絕的請求什麼都沒做');
  const r = await s.post('install', { id: 'llama-server', confirm: true }, s.sameOrigin());
  assert.equal(r.status, 202, r.text);
  await s.waitIdle();
});

test('內文：只收 id 與 confirm；帶網址、路徑、版本或其他欄位一律 400；沒有 confirm 400；不認得的代號 400；回應不含通行碼', async (t) => {
  const s = await startServer(t);
  const cases = [
    [{ id: 'llama-server', confirm: true, url: 'https://evil.example/x.zip' }, 'INVALID_REQUEST'],
    [{ id: 'llama-server', confirm: true, path: 'C:\\Windows' }, 'INVALID_REQUEST'],
    [{ id: 'llama-server', confirm: true, target: '../x' }, 'INVALID_REQUEST'],
    [{ id: 'llama-server', confirm: true, version: 'b9999' }, 'INVALID_REQUEST'],
    [{ id: 'llama-server', confirm: true, sha256: 'a'.repeat(64) }, 'INVALID_REQUEST'],
    [{ id: 'llama-server' }, 'CONFIRM_REQUIRED'],
    [{ id: 'llama-server', confirm: 'true' }, 'CONFIRM_REQUIRED'],
    [{ id: 'llama-server', confirm: false }, 'CONFIRM_REQUIRED'],
    [{ id: 'https://github.com/x.zip', confirm: true }, 'COMPONENT_UNKNOWN'],
    [{ id: '../python', confirm: true }, 'COMPONENT_UNKNOWN'],
    [{ confirm: true }, 'COMPONENT_UNKNOWN'],
    [['llama-server'], 'INVALID_REQUEST'],
    ['"llama-server"', 'INVALID_REQUEST'],
  ];
  for (const action of ['install', 'remove']) {
    for (const [body, code] of cases) {
      const r = await s.post(action, body);
      assert.equal(r.status, 400, `${action} ${JSON.stringify(body)} → ${r.text}`);
      assert.equal(r.json.error.code, code, JSON.stringify(body));
      assert.ok(!r.text.includes(s.token));
      assert.ok(!r.text.includes('evil.example') && !r.text.includes('Windows'), '錯誤訊息不回聲內文的值');
    }
  }
  assert.equal((await s.post('cancel', { id: 'llama-server', confirm: true })).json.error.code, 'INVALID_REQUEST', 'cancel 只收 id');
  assert.equal((await s.post('cancel', { id: 'x' })).json.error.code, 'COMPONENT_UNKNOWN');
  const noJson = await s.req({ method: 'POST', path: '/api/components/install', headers: s.auth({ 'Content-Type': 'text/plain' }), body: '{"id":"llama-server","confirm":true}' });
  assert.equal(noJson.status, 415);
  assert.equal((await s.req({ method: 'POST', path: '/api/components/install', headers: s.auth(), body: '' })).status, 400);
  assert.equal((await s.req({ method: 'GET', path: '/api/components/install', headers: s.auth() })).status, 405);
  assert.ok(!fs.existsSync(path.join(s.env.root, 'plamo')));
  const g = await s.get();
  assert.ok(!g.text.includes(s.token));
  assert.ok(!g.text.includes(s.env.root), 'GET 不回安裝路徑');
});

test('GET 的形狀；安裝 202 → 輪詢看進度 → 完成；移除；錯誤碼 409（已經有、被依賴、沒有工作）', async (t) => {
  const s = await startServer(t);
  const g = (await s.get()).json;
  assert.deepEqual(Object.keys(g).sort(), ['components', 'env', 'job', 'manifestError', 'recovery', 'stateUnreadable']);
  assert.deepEqual(Object.keys(g.env).sort(), ['claude', 'diskFreeBytes', 'gpu', 'node']);
  assert.equal(g.env.node, process.version);
  assert.equal(g.env.claude.found, true);
  assert.match(g.env.claude.version, /^fake-1\.0\.0/);
  assert.deepEqual(g.components.map((c) => c.id), ['python-env', 'image-render', 'asr', 'llama-server', 'plamo-2b', 'plamo-8b', 'plamo-31b', 'haas-ja']);

  let r = await s.post('install', { id: 'llama-server', confirm: true });
  assert.equal(r.status, 202);
  assert.deepEqual(Object.keys(r.json).sort(), ['action', 'id', 'ok', 'phase']);
  await s.waitIdle();
  r = await s.post('install', { id: 'plamo-2b', confirm: true });
  assert.equal(r.status, 202);
  await s.waitIdle();
  const by = Object.fromEntries((await s.get()).json.components.map((c) => [c.id, c]));
  assert.equal(by['llama-server'].status, 'installed');
  assert.equal(by['plamo-2b'].status, 'installed');
  assert.equal((await s.post('install', { id: 'plamo-2b', confirm: true })).json.error.code, 'COMPONENT_ALREADY_PRESENT');
  const dep = await s.post('remove', { id: 'llama-server', confirm: true });
  assert.equal(dep.status, 409);
  assert.equal(dep.json.error.code, 'COMPONENT_HAS_DEPENDENTS');
  assert.equal((await s.post('cancel', { id: 'plamo-2b' })).json.error.code, 'COMPONENT_NO_JOB');
  assert.equal((await s.post('remove', { id: 'plamo-2b', confirm: true })).status, 202);
  await s.waitIdle();
  assert.equal((await s.get()).json.components.find((c) => c.id === 'plamo-2b').status, 'missing');
  // /api/status 照舊（本機翻譯看得到剛裝的 llama-server 不在預設路徑：這個測試的根目錄是暫存的）
  assert.equal((await s.req({ path: '/api/status', headers: s.auth() })).status, 200);
});

test('維護鎖：安裝 Python 套件期間開直播字幕 → 503 COMPONENT_MAINTENANCE（不排隊）；裝完照常；同時第二個工作 409 COMPONENT_BUSY', async (t) => {
  const s = await startServer(t, { settings: { live: { enabled: true } } });
  assert.equal((await s.post('install', { id: 'python-env', confirm: true })).status, 202);
  await s.waitIdle();
  s.ctl.delay['pip-download'] = 800;
  assert.equal((await s.post('install', { id: 'image-render', confirm: true })).status, 202);
  const live = await s.req({ method: 'POST', path: '/translate/live/start', headers: s.auth(), body: {} });
  assert.equal(live.status, 503, live.text);
  assert.equal(live.json.error.code, 'COMPONENT_MAINTENANCE');
  assert.equal(live.json.error.message, '正在安裝或移除元件，請稍後再試');
  const busy = await s.post('install', { id: 'llama-server', confirm: true });
  assert.equal(busy.status, 409);
  assert.equal(busy.json.error.code, 'COMPONENT_BUSY');
  const during = (await s.get()).json;
  assert.equal(during.job.id, 'image-render');
  assert.equal(during.components.find((c) => c.id === 'image-render').status, 'installing');
  await s.waitIdle();
  assert.equal((await s.get()).json.components.find((c) => c.id === 'image-render').status, 'installed');
  const after = await s.req({ method: 'POST', path: '/translate/live/start', headers: s.auth(), body: {} });
  assert.equal(after.status, 200, after.text);
  await s.req({ method: 'POST', path: '/translate/live/stop', headers: s.auth(), body: { sessionId: after.json.sessionId } });
});

test('直播字幕使用中 → 安裝語音辨識套件 409 COMPONENT_IN_USE（不強停）', async (t) => {
  const s = await startServer(t, { settings: { live: { enabled: true } } });
  assert.equal((await s.post('install', { id: 'python-env', confirm: true })).status, 202);
  await s.waitIdle();
  const live = await s.req({ method: 'POST', path: '/translate/live/start', headers: s.auth(), body: {} });
  assert.equal(live.status, 200, live.text);
  const r = await s.post('install', { id: 'asr', confirm: true });
  assert.equal(r.status, 409);
  assert.equal(r.json.error.code, 'COMPONENT_IN_USE');
  assert.equal((await s.get()).json.job, null);
  await s.req({ method: 'POST', path: '/translate/live/stop', headers: s.auth(), body: { sessionId: live.json.sessionId } });
  assert.equal((await s.post('install', { id: 'asr', confirm: true })).status, 202);
  await s.waitIdle();
});

test('伺服器關機：取消進行中的安裝並清掉半成品（下次啟動不用復原）', async (t) => {
  const s = await startServer(t);
  assert.equal((await s.post('install', { id: 'python-env', confirm: true })).status, 202);
  await s.waitIdle();
  s.ctl.delay['pip-download'] = 5000;
  assert.equal((await s.post('install', { id: 'image-render', confirm: true })).status, 202);
  await until(async () => (await s.get()).json.job?.phase === 'pip-download', 'pip-download');
  await s.srv.close();
  assert.ok(!fs.existsSync(path.join(s.env.root, 'components', 'job.json')));
  const dl = path.join(s.env.root, 'downloads');
  assert.ok(!fs.existsSync(dl) || fs.readdirSync(dl).length === 0);
});

test('沒給根目錄（測試與舊用法的預設）：元件功能停用、不碰任何資料夾；其他 API 照常', async (t) => {
  const s = await startServer(t, { components: false });
  const g = await s.get();
  assert.equal(g.status, 200);
  assert.equal(g.json.manifestError.code, 'NO_ROOT');
  assert.deepEqual(g.json.components, []);
  const r = await s.post('install', { id: 'llama-server', confirm: true });
  assert.equal(r.status, 503);
  assert.equal(r.json.error.code, 'COMPONENTS_DISABLED');
  assert.equal((await s.req({ path: '/api/status', headers: s.auth() })).status, 200);
});

test('元件根目錄只解析一次：語音辨識用的是同一個根目錄——受管的 Whisper 模型裝在那裡時，worker 的命令列帶 --model-dir 指到它底下', async (t) => {
  const { defaultWorkerCommand } = require('../live-whisper');
  const { WHISPER_MODEL_FILES } = require('../component-paths');
  const seen = [];
  const s = await startServer(t, {
    settings: { live: { enabled: true } },
    // 記下伺服器交給 worker 的根目錄算出的真正命令列，再換成什麼都不做的假 worker
    workerCommand: (cfg, opts) => {
      seen.push(opts === undefined ? defaultWorkerCommand(cfg) : defaultWorkerCommand(cfg, opts));
      return { command: process.execPath, args: ['-e', 'setTimeout(()=>{},1)'], checkExists: true };
    },
  });
  // 語音辨識視為已裝好：受管模型資料夾完整（installed.json＋worker 載入要的每個檔）
  const dir = path.join(s.env.root, 'models', 'whisper', 'large-v3-turbo');
  fs.mkdirSync(dir, { recursive: true });
  const files = WHISPER_MODEL_FILES.map((n) => { fs.writeFileSync(path.join(dir, n), n); return { path: n, size: Buffer.byteLength(n) }; });
  fs.writeFileSync(path.join(dir, 'installed.json'), JSON.stringify({ model: 'large-v3-turbo', files }));
  const live = await s.req({ method: 'POST', path: '/translate/live/start', headers: s.auth(), body: {} });
  assert.equal(live.status, 200, live.text);
  await until(() => seen.length > 0, 'worker 啟動');
  const args = seen[0].args;
  const i = args.indexOf('--model-dir');
  assert.ok(i > 0, JSON.stringify(args));
  assert.equal(args[i + 1], dir);
  assert.ok(path.resolve(args[i + 1]).startsWith(path.resolve(s.env.root) + path.sep), '在這個伺服器的元件根目錄底下（不是預設的 %LOCALAPPDATA%）');
  await s.req({ method: 'POST', path: '/translate/live/stop', headers: s.auth(), body: { sessionId: live.json.sessionId } });
});
