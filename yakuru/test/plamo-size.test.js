'use strict';
// PLaMo 模型大小（plamo.size：2b｜8b｜31b）：設定白名單、模型路徑、缺檔可用性、切換時序列化重載、請求釘住開始時的模型、
// 快取指紋區分模型、設定頁「模型大小」下拉與三語。llama-server 一律用假替身（test-fixtures/fake-llama-server.js）。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

const config = require('../config');
const { defaultConfig, deepMerge, validateSettings, sanitizePatch, toPublicSettings, loadOrCreateConfig } = config;
const plamoMod = require('../live-plamo');
const { createPlamoManager, resolvePlamoPaths, plamoAvailability } = plamoMod;
const { createPlamoHost } = require('../plamo-host');
const { createPlamoTranslator, glossaryFingerprint } = require('../plamo-translate');
const { createServer } = require('../server');
const webpage = require('../webpage');

const FAKE = path.join(__dirname, '..', 'test-fixtures', 'fake-llama-server.js');
const FAKE_CLAUDE = path.join(__dirname, '..', 'test-fixtures', 'fake-claude.js');
const FILE_2B = 'plamo-3-translate-2b-Q4_K_M.gguf';
const FILE_8B = 'plamo-3-translate-8b-Q4_K_M.gguf';
const FILE_31B = 'plamo-3-translate-31b-Q4_K_M.gguf';

let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-plamo-size-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(cond, label, timeoutMs = 10000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    if (await cond()) return;
    if (Date.now() > end) throw new Error(`等待逾時：${label}`);
    await sleep(10);
  }
}
const withSize = (size, patch = {}) => deepMerge(deepMerge(defaultConfig(), patch), { plamo: { size } });
const codeOf = (p) => p.then(() => 'OK', (e) => e.code);

// ---------------------------------------------------------------------------
// 設定
// ---------------------------------------------------------------------------

test('設定：plamo.size 預設 2b、白名單 2b｜8b｜31b；缺 plamo 區塊報錯；設定頁看得到、PUT 可改；舊 config.json 沒有這區塊時補預設', async () => {
  assert.deepEqual([...config.PLAMO_SIZES], ['2b', '8b', '31b']);
  assert.deepEqual(defaultConfig().plamo, { size: '2b', parallel: 3 });
  const base = deepMerge(defaultConfig(), { token: 'x'.repeat(64) });
  const errs = (plamo) => validateSettings({ ...base, plamo: { parallel: 3, ...plamo } }).errors.map((e) => e.path);
  for (const s of ['2b', '8b', '31b']) assert.deepEqual(errs({ size: s }), [], s);
  for (const s of ['8B', '31B', '4b', '', null, 8, '../m.gguf', 'D:\\m.gguf']) assert.deepEqual(errs({ size: s }), ['plamo.size'], JSON.stringify(s));
  const missing = { ...base };
  delete missing.plamo;
  assert.deepEqual(validateSettings(missing).errors.map((e) => e.path), ['plamo']);
  assert.deepEqual(toPublicSettings(defaultConfig()).plamo, { size: '2b', parallel: 3 });
  assert.deepEqual(sanitizePatch({ plamo: { size: '8b' } }), { errors: [], patch: { plamo: { size: '8b' } } });
  assert.deepEqual(sanitizePatch({ plamo: { size: '31b' } }), { errors: [], patch: { plamo: { size: '31b' } } });
  assert.deepEqual(sanitizePatch({ plamo: { modelPath: 'C:\\evil.gguf' } }).errors.map((e) => e.path), ['plamo.modelPath'], '只選大小、不收任意路徑');
  const dir = fs.mkdtempSync(path.join(root, 'cfg-'));
  const p = path.join(dir, 'config.json');
  const old = defaultConfig();
  old.token = 'x'.repeat(64);
  delete old.plamo;
  fs.writeFileSync(p, JSON.stringify(old));
  assert.deepEqual((await loadOrCreateConfig(p)).config.plamo, { size: '2b', parallel: 3 });
});

// ---------------------------------------------------------------------------
// 路徑與可用性
// ---------------------------------------------------------------------------

test('路徑：大小決定模型檔名（2b／8b／31b）；config.json 手動覆寫 live.plamoModelPath 仍優先；未知值退回 2b', () => {
  const env = { LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local' };
  const dirOf = 'C:\\Users\\u\\AppData\\Local\\Yakuru\\plamo\\models\\';
  assert.equal(resolvePlamoPaths(defaultConfig(), { env, platform: 'win32' }).modelPath, dirOf + FILE_2B);
  assert.equal(resolvePlamoPaths(withSize('8b'), { env, platform: 'win32' }).modelPath, dirOf + FILE_8B);
  assert.equal(resolvePlamoPaths(withSize('31b'), { env, platform: 'win32' }).modelPath, dirOf + FILE_31B);
  assert.equal(resolvePlamoPaths(withSize('8b', { live: { plamoModelPath: 'D:\\m.gguf' } }), { env, platform: 'win32' }).modelPath, 'D:\\m.gguf');
  assert.equal(resolvePlamoPaths(deepMerge(defaultConfig(), { plamo: { size: 'bogus' } }), { env, platform: 'win32' }).modelPath, dirOf + FILE_2B);
  assert.equal(resolvePlamoPaths({ live: {} }, { env, platform: 'win32' }).modelPath, dirOf + FILE_2B, '沒有 plamo 區塊（舊呼叫端）');
  assert.deepEqual({ ...plamoMod.PLAMO_MODEL_FILES }, { '2b': FILE_2B, '8b': FILE_8B, '31b': FILE_31B });
  assert.deepEqual(Object.keys(plamoMod.PLAMO_MODEL_FILES), [...config.PLAMO_SIZES]);
  assert.equal(plamoMod.MODEL_FILE, FILE_2B);
});

test('可用性：modelFound 依所選大小檢查；另回 sizes（各大小的模型檔在不在）', () => {
  const local = fs.mkdtempSync(path.join(root, 'local-'));
  const pr = path.join(local, 'Yakuru', 'plamo');
  fs.mkdirSync(path.join(pr, 'llama'), { recursive: true });
  fs.mkdirSync(path.join(pr, 'models'), { recursive: true });
  fs.writeFileSync(path.join(pr, 'llama', process.platform === 'win32' ? 'llama-server.exe' : 'llama-server'), '');
  fs.writeFileSync(path.join(pr, 'models', FILE_2B), '');
  const opts = { env: { LOCALAPPDATA: local, HOME: local }, platform: process.platform };
  if (process.platform !== 'win32') return; // 非 Windows 的根目錄是 ~/.local/share（這個測試只驗 Windows 版面）
  let a = plamoAvailability(defaultConfig(), opts);
  assert.deepEqual([a.serverFound, a.modelFound, a.sizes], [true, true, { '2b': true, '8b': false, '31b': false }]);
  a = plamoAvailability(withSize('8b'), opts);
  assert.deepEqual([a.serverFound, a.modelFound, a.sizes], [true, false, { '2b': true, '8b': false, '31b': false }], '選 8b 但缺檔');
  fs.writeFileSync(path.join(pr, 'models', FILE_8B), '');
  a = plamoAvailability(withSize('8b'), opts);
  assert.deepEqual([a.modelFound, a.sizes], [true, { '2b': true, '8b': true, '31b': false }]);
  a = plamoAvailability(withSize('31b'), opts);
  assert.deepEqual([a.modelFound, a.sizes['31b']], [false, false], '選 31b 但缺檔');
  fs.writeFileSync(path.join(pr, 'models', FILE_31B), '');
  a = plamoAvailability(withSize('31b'), opts);
  assert.deepEqual([a.modelFound, a.sizes], [true, { '2b': true, '8b': true, '31b': true }]);
});

// ---------------------------------------------------------------------------
// 快取指紋
// ---------------------------------------------------------------------------

test('快取指紋區分模型：2b 與既有指紋相同（舊快取照用）；8b 不同；手動覆寫指到哪個檔就算哪個模型', () => {
  const userOnly = (list) => crypto.createHash('sha256').update(JSON.stringify({ user: list.map((g) => [g.source, g.target]) })).digest('hex').slice(0, 16);
  const gl = { live: { plamoGlossary: [{ source: 'エイム', target: '瞄準' }] } };
  assert.equal(glossaryFingerprint(defaultConfig()), userOnly([]));
  assert.equal(glossaryFingerprint(withSize('2b', gl)), userOnly(gl.live.plamoGlossary));
  const fp8 = glossaryFingerprint(withSize('8b'));
  assert.match(fp8, /^[0-9a-f]{16}$/);
  assert.notEqual(fp8, glossaryFingerprint(withSize('2b')), '同一句 2B 與 8B 的譯文不能互相命中');
  assert.notEqual(glossaryFingerprint(withSize('8b', gl)), glossaryFingerprint(withSize('2b', gl)));
  const fp31 = glossaryFingerprint(withSize('31b'));
  assert.match(fp31, /^[0-9a-f]{16}$/);
  assert.ok(fp31 !== fp8 && fp31 !== glossaryFingerprint(withSize('2b')), '31B 的譯文不和 2B／8B 共用快取');
});

test('Codex#3 手動覆寫的模型檔用完整路徑當身分：和官方同名的自訂檔不共用快取；不同自訂檔也不共用；寫法不同但指同一個檔（大小寫、..）算同一個；覆寫剛好指到官方預設 2B 路徑才沿用舊指紋', () => {
  const fp = (cfg) => glossaryFingerprint(cfg);
  const fp2 = fp(withSize('2b'));
  const fp8 = fp(withSize('8b'));
  const over = (p, size = '2b') => fp(withSize(size, { live: { plamoModelPath: p } }));
  const a8 = over(`D:\\x\\${FILE_8B}`);
  const a2 = over(`D:\\x\\${FILE_2B}`);
  assert.notEqual(a8, fp8, '自訂資料夾裡的 8B 同名檔 ≠ 官方 8B');
  assert.notEqual(a2, fp2, '自訂資料夾裡的 2B 同名檔 ≠ 官方 2B（舊指紋）');
  assert.notEqual(a2, a8);
  assert.notEqual(over(`E:\\y\\${FILE_2B}`), a2, '不同資料夾的同名檔不共用');
  assert.equal(over(`D:\\x\\${FILE_8B}`, '8b'), a8, '覆寫時大小設定不影響（看的是實際載入的檔）');
  if (process.platform === 'win32') {
    assert.equal(over(`d:\\X\\sub\\..\\${FILE_8B.toUpperCase()}`), a8, 'Windows：大小寫與 .. 正規化後是同一個檔');
    const official2b = resolvePlamoPaths(defaultConfig()).modelPath;
    const official8b = resolvePlamoPaths(withSize('8b')).modelPath;
    assert.equal(over(official2b), fp2, '覆寫剛好指到官方預設 2B 路徑：沿用舊指紋（舊快取照用）');
    assert.equal(over(official8b.toUpperCase()), fp8, '覆寫指到官方 8B 路徑＝官方 8B');
  }
});

// ---------------------------------------------------------------------------
// 切換大小：序列化重載（真管理器＋真常駐規則＋假 llama-server）
// ---------------------------------------------------------------------------

function rig(t, { size = '2b', engine = 'plamo', env = {}, killDelayMs = 250, releaseMs = 60000 } = {}) {
  const dir = fs.mkdtempSync(path.join(root, 'rig-'));
  const logFile = path.join(dir, 'fake.log');
  const cfg = { current: withSize(size, { live: { engine } }) };
  const closes = [];
  const logs = [];
  const log = { info: (s) => logs.push(String(s)), warn: (s) => logs.push(String(s)) };
  // 慢慢殺：證明舊行程確實結束前不會啟動新的（不讓兩個模型同時佔顯示卡記憶體）
  const slowKill = async (child) => {
    await sleep(killDelayMs);
    if (child.exitCode === null && child.signalCode === null) {
      const closed = new Promise((r) => child.once('close', r));
      try { child.kill(); } catch { /* ignore */ }
      await Promise.race([closed, sleep(3000)]);
    }
    closes.push({ pid: child.pid, at: Date.now() });
    return { clean: true };
  };
  const m = createPlamoManager({
    getConfig: () => cfg.current, log, env: { FAKE_LLAMA_LOG: logFile, FAKE_LLAMA_ECHO_MODEL: '1', ...env }, killTree: slowKill,
    availability: (c) => ({ serverPath: 'S', modelPath: `M-${c.plamo.size}`, serverFound: true, modelFound: true, sizes: { '2b': true, '8b': true } }),
    serverCommand: (c, port) => ({ command: process.execPath, args: [FAKE, '-m', `M-${c.plamo.size}`, '--host', '127.0.0.1', '--port', String(port)], checkExists: [] }),
    limits: { healthIntervalMs: 10, requestTimeoutMs: 2000, loadTimeoutMs: 5000 },
  });
  const host = createPlamoHost({ plamo: m, getConfig: () => cfg.current, log, limits: { releaseMs } });
  const tr = createPlamoTranslator({ manager: m, host, getConfig: () => cfg.current, log, limits: { readyWaitMs: 5000 } });
  t.after(async () => { await host.close(); });
  const rows = () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  return {
    m, host, tr, cfg, closes, logs,
    launches: () => rows().filter((r) => r.kind === 'launch'),
    completions: () => rows().filter((r) => r.kind === 'completion'),
    set: (patch) => { cfg.current = deepMerge(cfg.current, patch); host.sync('settings'); },
    ready: () => until(() => m.getStatus().state === 'ready', 'ready'),
    live: (text) => m.translate({ text, targetLang: 'zh-TW', srcLang: 'ja' }),
  };
}
const modelArg = (l) => l.argv[l.argv.indexOf('-m') + 1];

test('切換大小（常駐中）：先停舊行程、確認結束後才以新模型載入（不重疊）；之後翻譯來自新模型；設定沒變的存檔不重載', async (t) => {
  const s = rig(t);
  s.host.sync('startup');
  await s.ready();
  assert.equal((await s.live('一句')).dst, '譯[M-2b]:一句');
  assert.equal(s.m.modelPath(), 'M-2b');
  s.set({ plamo: { size: '8b' } });
  assert.equal(s.host.status().state, 'loading', '切換中顯示載入中');
  await sleep(120);
  assert.equal(s.launches().length, 1, '舊行程還沒結束：不啟動新的');
  await s.ready();
  const ls = s.launches();
  assert.deepEqual(ls.map(modelArg), ['M-2b', 'M-8b']);
  assert.equal(s.closes.length, 1);
  assert.ok(ls[1].at >= s.closes[0].at, `新行程在舊行程結束後才啟動（launch ${ls[1].at} ≥ close ${s.closes[0].at}）`);
  assert.equal(s.m.modelPath(), 'M-8b');
  assert.equal((await s.live('二句')).dst, '譯[M-8b]:二句');
  assert.ok(s.logs.some((l) => l.includes('event=plamo-model-switch')));
  s.set({ live: { displayLines: 2 } });
  s.host.sync('settings');
  await sleep(80);
  assert.equal(s.launches().length, 2, '大小沒變：不重載');
  assert.equal(s.closes.length, 1);
});

test('切換大小（載入中）：舊的那次作廢、以新模型載入；只會有一個行程活著', async (t) => {
  const s = rig(t, { env: { FAKE_LLAMA_LOAD_MS: '400' }, killDelayMs: 50 });
  s.host.sync('startup');
  await until(() => s.launches().length === 1, '2b 開始載入');
  s.set({ plamo: { size: '8b' } });
  await s.ready();
  assert.deepEqual(s.launches().map(modelArg), ['M-2b', 'M-8b']);
  assert.equal(s.m.stats().alive, 1);
  assert.equal(s.m.modelPath(), 'M-8b');
});

test('沒在常駐就只存設定：沒有功能選 PLaMo 時改大小不啟動；倒數釋放中改大小也不重載，之後又選 PLaMo 才以新模型載入', async (t) => {
  const a = rig(t, { engine: 'claude' });
  a.host.sync('startup');
  a.set({ plamo: { size: '8b' } });
  await sleep(100);
  assert.equal(a.launches().length, 0);
  assert.equal(a.host.status().state, 'stopped');
  const b = rig(t, { killDelayMs: 20 });
  b.host.sync('startup');
  await b.ready();
  b.set({ live: { engine: 'claude' } });
  assert.equal(b.host.status().state, 'releasing');
  b.set({ plamo: { size: '8b' } });
  await sleep(100);
  assert.deepEqual([b.launches().length, b.closes.length, b.host.status().state], [1, 0, 'releasing'], '倒數中沒人要：不為了換大小重載');
  b.set({ live: { engine: 'plamo' } });
  await until(() => b.launches().length === 2 && b.m.getStatus().state === 'ready', '又選了 PLaMo：以 8b 載入');
  assert.deepEqual(b.launches().map(modelArg), ['M-2b', 'M-8b']);
});

test('請求釘住開始時的模型：設定快照是 2b、等就緒期間換成 8b → 不拿 8b 的結果冒充 2b（PLAMO_NOT_READY、不送推論）；新請求照常用 8b', async (t) => {
  const s = rig(t, { env: { FAKE_LLAMA_LOAD_MS: '300' }, killDelayMs: 20 });
  s.host.sync('startup');
  const snap2b = s.cfg.current;
  const sess = s.tr.begin({ caller: 'webpage', timeoutMs: 8000, settings: snap2b });
  const pending = codeOf(sess.translate('段落', { targetLang: 'zh-TW' }));
  s.set({ plamo: { size: '8b' } });
  assert.equal(await pending, 'PLAMO_NOT_READY');
  sess.end();
  assert.equal(s.completions().length, 0, '沒有用 8b 翻 2b 的請求');
  assert.equal(s.m.modelPath(), 'M-8b');
  const ok = s.tr.begin({ caller: 'webpage', timeoutMs: 8000, settings: s.cfg.current });
  try {
    assert.equal((await ok.translate('段落', { targetLang: 'zh-TW' })).dst, '譯[M-8b]:段落');
  } finally { ok.end(); }
  // 沒傳 settings（輸入框等）：釘住 begin 當下的設定
  const inp = s.tr.begin({ caller: 'input', timeoutMs: 8000 });
  try {
    assert.equal((await inp.translate('字', { targetLang: 'zh-TW' })).dst, '譯[M-8b]:字');
  } finally { inp.end(); }
});

test('Codex#1 直播句子推論中切換大小：管理器回專屬的 PLAMO_SWITCHING（不是 CANCELLED）；直播會話把那句顯示原文、不吞掉，之後的句子用新模型', async (t) => {
  const { EventEmitter } = require('node:events');
  const { createLiveService } = require('../live');
  const s = rig(t, { env: { FAKE_LLAMA_SLOW_MS: '3000' }, killDelayMs: 20 });
  s.host.sync('startup');
  await s.ready();
  // 管理器層：在途的直播句子被切換中止 → PLAMO_SWITCHING
  const pending = codeOf(s.live('QZSLOW一'));
  await until(() => s.completions().length === 1, '推論中');
  s.set({ plamo: { size: '8b' } });
  assert.equal(await pending, 'PLAMO_SWITCHING');
  await s.ready();
  // 會話層（live.js 原樣）：同樣情況那句顯示原文
  const whisper = {
    events: new EventEmitter(), st: { state: 'ready', device: 'cuda', errorCode: null, model: 'large-v3-turbo', restarts: 0, loadMs: 1 },
    getStatus: () => ({ ...whisper.st }), ensureStarted: () => whisper.getStatus(), sendAudio: () => ({ accepted: true, dropped: false }),
    reset() {}, stop() {}, onConfigChange: () => false, close: async () => {},
  };
  const translator = { translate: () => Promise.reject(new Error('不該用 claude')), warmup: () => Promise.resolve({ ms: 1 }), reset() {}, close: async () => {}, stats: () => ({}) };
  const svc = createLiveService({ store: { get: () => s.cfg.current }, log: { info() {}, warn() {} }, ensureIsolation: () => Promise.resolve(), whisper, translator, plamo: s.m, plamoHost: s.host });
  t.after(() => svc.close());
  const r = svc.start({});
  await sleep(0); await sleep(0);
  const n = s.completions().length;
  whisper.events.emit('result', { session: 1, seq: 0, text: 'QZSLOW二', language: 'ja', audioMs: 1000, whisperMs: 50 });
  await until(() => s.completions().length === n + 1, '會話的句子推論中');
  s.set({ plamo: { size: '2b' } });
  await s.ready();
  whisper.events.emit('result', { session: 1, seq: 1, text: '三', language: 'ja', audioMs: 1000, whisperMs: 50 });
  let items = [];
  await until(async () => { items = (await svc.poll({ sessionId: r.sessionId })).items; return items.length >= 2; }, '兩句都出現', 8000);
  assert.deepEqual(items.map((it) => [it.src, it.dst]), [['QZSLOW二', 'QZSLOW二'], ['三', '譯[M-2b]:三']], '被切換打斷的那句顯示原文');
});

// ---------------------------------------------------------------------------
// HTTP：設定 API、/api/status、快取鍵
// ---------------------------------------------------------------------------

function rawRequest(port, { method = 'GET', path: p = '/', headers = {}, body } = {}) {
  const hdrs = { Host: `127.0.0.1:${port}`, ...headers };
  let payload = null;
  if (body !== undefined) {
    payload = Buffer.from(JSON.stringify(body));
    hdrs['Content-Type'] = 'application/json';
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

async function startServer(t, { settings = {}, sizes = { '2b': true, '8b': true }, env = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(root, 'srv-'));
  const configPath = path.join(dir, 'config.json');
  const token = `QZTOKEN${crypto.randomBytes(24).toString('hex')}`;
  const cfg = deepMerge(defaultConfig(), { token, claude: { command: process.execPath, argsPrefix: [FAKE_CLAUDE] }, ...settings });
  fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2));
  const scriptPath = path.join(dir, 'translate.user.js');
  fs.writeFileSync(scriptPath, '// ==UserScript==\n// @version 1.0.0\n// ==/UserScript==\n');
  const llamaLog = path.join(dir, 'fake-llama.log');
  const srv = await createServer({
    configPath, cacheDir: path.join(dir, 'cache'), settingsHtmlPath: path.join(dir, 'settings.html'), userscriptPath: scriptPath,
    port: 0, log: { info: () => {}, warn: () => {} }, claudeCwd: path.join(dir, 'cwd'), killTree: fastKill,
    childEnv: { FAKE_CLAUDE_LOG: path.join(dir, 'fake-claude.log'), FAKE_CLAUDE_VERSION: 'fake-1.0.0', FAKE_LLAMA_LOG: llamaLog, FAKE_LLAMA_ECHO_MODEL: '1', ...env },
    liveWorkerCommand: () => ({ command: process.execPath, args: ['-e', 'setTimeout(()=>{},1)'], checkExists: true }),
    liveLimits: { plamo: { healthIntervalMs: 10 } },
    livePlamoCommand: (c, port) => ({ command: process.execPath, args: [FAKE, '-m', `QZM-${c.plamo.size}`, '--host', '127.0.0.1', '--port', String(port)], checkExists: [] }),
    livePlamoAvailability: (c) => ({ serverPath: 'QZS', modelPath: `QZM-${c.plamo.size}`, serverFound: true, modelFound: sizes[c.plamo.size] !== false, sizes: { ...sizes } }),
  });
  t.after(() => srv.close());
  await srv.isolationReady;
  const rows = () => (fs.existsSync(llamaLog) ? fs.readFileSync(llamaLog, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  const auth = { 'X-Token': token };
  return {
    srv,
    launches: () => rows().filter((r) => r.kind === 'launch'),
    completions: () => rows().filter((r) => r.kind === 'completion'),
    post: (p, body) => rawRequest(srv.port, { method: 'POST', path: p, headers: auth, body }),
    put: (body) => rawRequest(srv.port, { method: 'PUT', path: '/api/settings', headers: auth, body }),
    status: async () => (await rawRequest(srv.port, { path: '/api/status', headers: auth })).json,
  };
}

test('HTTP：PUT plamo.size 白名單（4b／路徑 400）；/api/status 的 modelFound 依所選大小、另回 sizes；切換後網頁翻譯換成 8b 且不命中 2b 的快取', async (t) => {
  const s = await startServer(t, { settings: { models: { webpage: 'plamo' } }, sizes: { '2b': true, '8b': true } });
  await until(async () => (await s.status()).plamo.state === 'loaded', '啟動即載入');
  let st = await s.status();
  assert.deepEqual([st.plamo.modelFound, st.plamo.sizes], [true, { '2b': true, '8b': true }]);
  const r1 = await s.post('/translate/webpage', { items: [{ id: 1, text: '同一句' }] });
  assert.equal(r1.status, 200, r1.text);
  assert.deepEqual(r1.json.items, [{ id: 1, text: '譯[QZM-2b]:同一句' }]);
  for (const bad of ['4b', '8B', 'D:\\m.gguf']) {
    const r = await s.put({ plamo: { size: bad } });
    assert.equal(r.status, 400, bad);
    assert.ok(r.json.error.details.some((d) => d.path === 'plamo.size'), bad);
  }
  assert.equal((await s.put({ plamo: { modelPath: 'D:\\m.gguf' } })).status, 400);
  const ok = await s.put({ plamo: { size: '8b' } });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.json.settings.plamo.size, '8b');
  await until(async () => (await s.status()).plamo.state === 'loaded' && s.launches().length === 2, '以 8b 重新載入');
  assert.deepEqual(s.launches().map(modelArg), ['QZM-2b', 'QZM-8b']);
  const r2 = await s.post('/translate/webpage', { items: [{ id: 1, text: '同一句' }] });
  assert.deepEqual(r2.json.items, [{ id: 1, text: '譯[QZM-8b]:同一句' }], '不命中 2b 的快取');
  const cfg = s.srv.store.get();
  assert.ok(await s.srv.cache.get(webpage.paragraphKey({ model: 'plamo', targetLang: 'zh-TW', text: '同一句', plamoGlossary: glossaryFingerprint(cfg) })));
  // 換回 2b：命中原本 2b 的快取（不重翻）
  assert.equal((await s.put({ plamo: { size: '2b' } })).status, 200);
  await until(async () => (await s.status()).plamo.state === 'loaded' && s.launches().length === 3, '換回 2b');
  const before = s.completions().length;
  const r3 = await s.post('/translate/webpage', { items: [{ id: 1, text: '同一句' }] });
  assert.deepEqual(r3.json.items, [{ id: 1, text: '譯[QZM-2b]:同一句' }]);
  assert.equal(s.completions().length, before, '2b 的快取照用');
  st = await s.status();
  assert.equal(st.plamo.modelFound, true);
});

test('HTTP：推論進行中切換大小 → 那個請求馬上收到可重試的 503（PLAMO_NOT_READY，不是當成斷線不回應）、不寫快取；網頁與反白都一樣', async (t) => {
  const s = await startServer(t, { settings: { models: { webpage: 'plamo', selection: 'plamo' } }, env: { FAKE_LLAMA_SLOW_MS: '5000' } });
  await until(async () => (await s.status()).plamo.state === 'loaded', '啟動即載入');
  const cases = [
    ['/translate/webpage', { items: [{ id: 1, text: 'QZSLOW甲' }] }, '8b'],
    ['/translate/selection', { text: 'QZSLOW乙', context: null }, '2b'],
  ];
  for (const [p, body, next] of cases) {
    const n = s.completions().length;
    const t0 = Date.now();
    const pending = s.post(p, body);
    await until(() => s.completions().length === n + 1, `${p} 推論中`);
    assert.equal((await s.put({ plamo: { size: next } })).status, 200);
    const r = await pending;
    assert.ok(Date.now() - t0 < 4000, `${p} 不等到慢回應或請求逾時（${Date.now() - t0}ms）`);
    assert.equal(r.status, 503, `${p} ${r.text}`);
    assert.equal(r.json.error.code, 'PLAMO_NOT_READY', p);
    await until(async () => (await s.status()).plamo.state === 'loaded', `${p} 換成 ${next}`);
  }
  const cfg = s.srv.store.get();
  for (const size of ['2b', '8b']) {
    const fp = glossaryFingerprint(withSize(size, { live: cfg.live }));
    assert.equal(await s.srv.cache.get(webpage.paragraphKey({ model: 'plamo', targetLang: 'zh-TW', text: 'QZSLOW甲', plamoGlossary: fp })), null, `${size} 沒寫快取`);
  }
});

test('HTTP：所選大小缺檔 → modelFound false、sizes 標出缺哪個', async (t) => {
  const s = await startServer(t, { settings: { plamo: { size: '8b' } }, sizes: { '2b': true, '8b': false } });
  const st = await s.status();
  assert.deepEqual([st.plamo.serverFound, st.plamo.modelFound, st.plamo.sizes], [true, false, { '2b': true, '8b': false }]);
});

// ---------------------------------------------------------------------------
// 設定頁：模型分頁 PLaMo 區塊的「模型大小」下拉
// ---------------------------------------------------------------------------

const HTML = fs.readFileSync(path.join(__dirname, '..', 'settings.html'), 'utf8');
const LANGS = ['zh-TW', 'en', 'ja'];
const MAIN = (() => {
  const scripts = [...HTML.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
  return scripts.find((s) => s.includes('/* I18N_START */'));
})();
const I18N = JSON.parse(MAIN.slice(MAIN.indexOf('/* I18N_START */') + '/* I18N_START */'.length, MAIN.indexOf('/* I18N_END */')));
function fnSrc(name) {
  const head = `\n  function ${name}(`;
  const a = MAIN.indexOf(head);
  assert.ok(a >= 0, `找不到 ${name}()`);
  const b = MAIN.indexOf('\n  }\n', a + 1);
  return MAIN.slice(a + 1, b + 4);
}
function varSrc(name) {
  const head = `\n  var ${name} = `;
  const a = MAIN.indexOf(head);
  assert.ok(a >= 0, `找不到 var ${name}`);
  return MAIN.slice(a + 1, MAIN.indexOf('\n', a + 1));
}

function renderSize({ settings, plamoStatus, meta = {} }) {
  const nodes = { 'row-m-plamo-size': { hidden: true }, 'm-plamo-size-override': { hidden: true }, 'm-plamo-size-gate': { hidden: true } };
  const dd = { opts: null, value: null, disabled: false, setOptions(o) { this.opts = o; }, setValue(v) { this.value = v; }, setDisabled(d) { this.disabled = !!d; } };
  const env = { state: { settings, plamoStatus, meta }, $: (id) => nodes[id], ddPlamoSize: dd, t: (k, v) => (v ? `${k}|${JSON.stringify(v)}` : k), tk: (k) => k };
  const src = [varSrc('PLAMO_SIZES'), fnSrc('plamoSizeOptions'), fnSrc('renderPlamoSize')].join('\n');
  new Function(...Object.keys(env), `${src}\nrenderPlamoSize();`)(...Object.values(env)); // eslint-disable-line no-new-func
  return {
    hidden: nodes['row-m-plamo-size'].hidden, opts: dd.opts && dd.opts.map((o) => [o.value, o.label, o.disabled === true]), value: dd.value,
    disabled: dd.disabled, overrideNote: !nodes['m-plamo-size-override'].hidden, gateNote: !nodes['m-plamo-size-gate'].hidden,
  };
}

test('Codex#2 設定頁：設定檔手動指定了模型（/api/status 的 overrideActive）→ 大小下拉變灰並說明；沒指定時可選、說明藏起來；三語', () => {
  const pub = toPublicSettings(withSize('2b'));
  const st = { state: 'loaded', serverFound: true, modelFound: true, sizes: { '2b': true, '8b': true } };
  let r = renderSize({ settings: pub, plamoStatus: { ...st, overrideActive: true } });
  assert.deepEqual([r.hidden, r.disabled, r.overrideNote], [false, true, true]);
  r = renderSize({ settings: pub, plamoStatus: st });
  assert.deepEqual([r.hidden, r.disabled, r.overrideNote], [false, false, false]);
  r = renderSize({ settings: pub, plamoStatus: null });
  assert.deepEqual([r.disabled, r.overrideNote], [false, false], '讀不到狀態：不擋');
  const sec = HTML.slice(HTML.indexOf('id="row-m-plamo-size"'), HTML.indexOf('id="row-m-plamo"'));
  assert.match(sec, /<div class="imt-row-desc imt-row-warn" id="m-plamo-size-override" data-i18n="plamo\.sizeOverride" hidden><\/div>/);
  for (const lang of LANGS) assert.ok(typeof I18N[lang]['plamo.sizeOverride'] === 'string' && I18N[lang]['plamo.sizeOverride'].trim(), `${lang} 缺 plamo.sizeOverride`);
  assert.match(I18N['zh-TW']['plamo.sizeOverride'], /設定檔/);
});

test('Codex#2 HTTP：config.json 有 live.plamoModelPath 時 /api/status 帶 overrideActive: true；沒有時不帶（路徑本身不回傳）', async (t) => {
  const a = await startServer(t, { settings: { live: { plamoModelPath: 'D:\\custom\\m.gguf' } } });
  const sa = await a.status();
  assert.equal(sa.plamo.overrideActive, true);
  assert.ok(!JSON.stringify(sa).includes('custom'), '不回傳路徑');
  const b = await startServer(t, { settings: { live: { plamoModelPath: '   ' } } });
  assert.ok(!('overrideActive' in (await b.status()).plamo), '空白＝沒覆寫');
});

test('Codex#4 設定頁：模型分頁可見、PLaMo stopped（沒功能選、沒載入）時每 30 秒重讀一次（之後才放進去的模型檔會出現）；不在模型分頁或分頁不可見就不讀', () => {
  function timersFor(plamoStatus, { page = 'models', hidden = false } = {}) {
    const nodes = {
      'sec-m-plamo': { hidden: true }, 'sec-m-plamo-gl': { hidden: true }, 'm-plamo-state': { textContent: '' },
      'm-plamo-release': { disabled: false }, 'm-plamo-reload': { hidden: true }, 'm-plamo-missing': { hidden: true },
      'm-plamo-gl-text': { value: '', dataset: {} },
    };
    const timers = [];
    const env = {
      tk: (k) => k, t: (k) => k, $: (id) => nodes[id], document: { hidden },
      state: { settings: toPublicSettings(defaultConfig()), plamoStatus, page, liveStatus: null },
      formatApiError: (e) => e.code, refreshLiveStatus: () => {},
      setTimeout: (fn, ms) => { timers.push(ms); return timers.length; }, clearTimeout: () => {}, plamoPollTimer: null,
    };
    const fns = ['liveAvailable', 'lv', 'plamoFilesFound', 'plamoFound', 'glossaryToText', 'syncGlossary', 'plamoBlockedKey', 'plamoStateText', 'plamoCanRelease', 'renderModelsPlamo'];
    const src = [varSrc('PLAMO_POLL_MS'), varSrc('PLAMO_IDLE_POLL_MS'), varSrc('PLAMO_STOPPED_POLL_MS'), ...fns.map(fnSrc)].join('\n');
    new Function(...Object.keys(env), `${src}\nrenderModelsPlamo();`)(...Object.values(env)); // eslint-disable-line no-new-func
    return timers;
  }
  const base = { releaseInMs: null, inUse: false, errorCode: null, serverFound: true, modelFound: true, features: [] };
  assert.deepEqual(timersFor({ ...base, state: 'stopped' }), [30000]);
  assert.deepEqual(timersFor({ ...base, state: 'stopped' }, { page: 'live' }), [], '不在模型分頁');
  assert.deepEqual(timersFor({ ...base, state: 'stopped' }, { hidden: true }), [], '分頁不可見');
  assert.deepEqual(timersFor({ ...base, state: 'loaded', features: ['webpage'] }), [15000], '既有：已載入 15 秒');
  assert.deepEqual(timersFor({ ...base, state: 'loading', features: ['webpage'] }), [5000], '既有：載入中 5 秒');
});

test('設定頁：模型大小下拉——2B（建議）／8B（進階）／31B；缺檔的大小變灰不能選（31B 寫需要約 21 GB；目前選著的照常顯示並標示找不到）＋一行說明；舊伺服器（設定沒有 plamo）整列藏；讀不到狀態時都能選；有估計表就加顯示卡記憶體估計', () => {
  const pub = (size) => toPublicSettings(withSize(size));
  const st = (sizes) => ({ state: 'loaded', serverFound: true, modelFound: true, sizes });
  const ALL = { '2b': true, '8b': true, '31b': true };
  let r = renderSize({ settings: pub('2b'), plamoStatus: st(ALL) });
  assert.deepEqual(r, { hidden: false, opts: [['2b', 'plamo.size2b', false], ['8b', 'plamo.size8b', false], ['31b', 'plamo.size31b', false]], value: '2b', disabled: false, overrideNote: false, gateNote: false });
  r = renderSize({ settings: pub('2b'), plamoStatus: st({ '2b': true, '8b': false, '31b': false }) });
  assert.deepEqual(r.opts, [['2b', 'plamo.size2b', false], ['8b', 'plamo.sizeMissing|{"size":"8B"}', true], ['31b', 'plamo.size31bMissing', true]], '缺檔：照樣列出但變灰（A128），31B 寫需要約 21 GB');
  assert.equal(r.gateNote, true, '有大小沒裝：一行說明＋去安裝');
  r = renderSize({ settings: pub('8b'), plamoStatus: st({ '2b': true, '8b': false, '31b': true }) });
  assert.deepEqual([r.opts[1], r.value], [['8b', 'plamo.sizeMissing|{"size":"8B"}', true], '8b'], '目前選著但缺檔：照常顯示、標示找不到（不改設定值），可以改回 2B');
  r = renderSize({ settings: pub('2b'), plamoStatus: null });
  assert.deepEqual(r.opts.map((o) => o[2]), [false, false, false], '狀態讀不到：不擋');
  assert.equal(r.gateNote, false);
  r = renderSize({ settings: pub('2b'), plamoStatus: { state: 'loaded', serverFound: true, modelFound: true } });
  assert.deepEqual(r.opts.map((o) => o[2]), [false, false, false], '舊伺服器的狀態沒有 sizes：不擋');
  const meta = { vram: require('../vram').publicTable() };
  r = renderSize({ settings: pub('2b'), plamoStatus: st({ '2b': true, '8b': true, '31b': false }), meta });
  assert.deepEqual(r.opts.map((o) => o[1]), ['plamo.size2b' + 'vram.optSuffix|{"gb":"2.0"}', 'plamo.size8b' + 'vram.optSuffix|{"gb":"5.4"}', 'plamo.size31bMissing'],
    '有估計表：裝好的大小後面加估計（31B 沒裝時已寫需要約 21 GB，不再加）');
  const old = toPublicSettings(defaultConfig());
  delete old.plamo;
  r = renderSize({ settings: old, plamoStatus: st({ '2b': true, '8b': true }) });
  assert.equal(r.hidden, true, '舊伺服器沒有 plamo.size：整列藏');
  assert.equal(r.opts, null);
});

test('設定頁：模型大小列在模型分頁的 PLaMo 區塊、預設隱藏；選了就存 { plamo: { size } }；常數與 config.js 一致；每次重畫模型選單都重畫它', () => {
  const page = HTML.slice(HTML.indexOf('id="page-models"'), HTML.indexOf('id="page-server"'));
  const sec = page.slice(page.indexOf('id="sec-m-plamo"'), page.indexOf('id="sec-m-plamo-gl"'));
  for (const id of ['row-m-plamo-size', 'lbl-m-plamo-size', 'slot-m-plamo-size']) assert.ok(sec.includes(`id="${id}"`), id);
  assert.match(sec, /<div class="imt-row" id="row-m-plamo-size" hidden>/);
  assert.ok(sec.indexOf('id="row-m-plamo-size"') < sec.indexOf('id="row-m-plamo"'), '在狀態列之前');
  assert.deepEqual(new Function(`${varSrc('PLAMO_SIZES')}\nreturn PLAMO_SIZES;`)(), [...config.PLAMO_SIZES]); // eslint-disable-line no-new-func
  assert.match(MAIN, /var ddPlamoSize = createDropdown\(\{\s*labelId: 'lbl-m-plamo-size',\s*onChange: function \(v\) \{ save\('m-plamo', \{ plamo: \{ size: v \} \}\); \}\s*\}\);/);
  assert.match(MAIN, /\$\('slot-m-plamo-size'\)\.appendChild\(ddPlamoSize\.el\);/);
  assert.match(fnSrc('renderModelOptions'), /renderPlamoSize\(\);/);
});

test('設定頁三語：大小選項、說明（8B 較慢、約 5.4 GB、和直播語音辨識同開約 10.5 GB；31B 約 20 GB、不到 21 GB 不能裝）、缺檔標示、欄位名與錯誤說明', () => {
  const keys = ['plamo.sizeTitle', 'plamo.sizeDesc', 'plamo.size2b', 'plamo.size8b', 'plamo.size31b', 'plamo.size31bMissing', 'plamo.sizeMissing', 'field.plamo.size', 'detail.plamo.size'];
  for (const lang of LANGS) {
    for (const k of keys) assert.ok(typeof I18N[lang][k] === 'string' && I18N[lang][k].trim(), `${lang} 缺 ${k}`);
    assert.match(I18N[lang]['plamo.size2b'], /2B/, lang);
    assert.match(I18N[lang]['plamo.size8b'], /8B/, lang);
    assert.match(I18N[lang]['plamo.sizeDesc'], /5\.4 GB/, `${lang} 寫 8B 約 5.4 GB`);
    assert.match(I18N[lang]['plamo.sizeDesc'], /10\.5 GB/, `${lang} 寫和語音辨識同開約 10.5 GB`);
    assert.match(I18N[lang]['plamo.sizeDesc'], /2 GB/, `${lang} 寫 2B 約 2 GB`);
    assert.match(I18N[lang]['plamo.sizeDesc'], /31B.*20 GB.*21 GB/, `${lang} 寫 31B 約 20 GB、不到 21 GB 不能裝`);
    assert.match(I18N[lang]['plamo.size31b'], /31B/, lang);
    assert.match(I18N[lang]['plamo.size31bMissing'], /31B.*21 GB/, `${lang} 31B 沒裝時寫需要約 21 GB`);
    assert.deepEqual((I18N[lang]['plamo.sizeMissing'].match(/\{\w+\}/g) || []), ['{size}'], lang);
  }
  assert.match(I18N['zh-TW']['plamo.size2b'], /建議/);
  assert.match(I18N['zh-TW']['plamo.size8b'], /進階/);
  assert.match(I18N.en['plamo.size2b'], /recommended/i);
  assert.match(I18N.en['plamo.size8b'], /advanced/i);
  assert.match(I18N.ja['plamo.size2b'], /おすすめ/);
  assert.match(I18N.ja['plamo.size8b'], /上級/);
});
