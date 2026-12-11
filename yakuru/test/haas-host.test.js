'use strict';
// haas-host.js：伺服器自己開的 Haas-ja（speech serve）——想用才開、60 秒倒數、先問埠（外部服務／埠被占）、命令列與環境、
// 就緒判斷、啟動失敗、就緒後當掉自動重啟、換位址、維護鎖、waitReady／gate、close。
// 不跑真的 speech.exe：command 換成「node test-fixtures/fake-speech.js <原本的參數…>」，根目錄是暫存資料夾裡的假檔案。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');

const { createHaasHost, haasSelected, parseUrl, defaultCommand, DEFAULT_LIMITS, HAAS_RELEASE_MS } = require('../haas-host');
const { haasModelFile, haasModelDir, haasSpeechDir } = require('../component-paths');
const { defaultConfig, deepMerge } = require('../config');
const liveHaas = require('../live-haas');

const FAKE = path.join(__dirname, '..', 'test-fixtures', 'fake-speech.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(cond, label, timeoutMs = 8000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    if (await cond()) return;
    if (Date.now() > end) throw new Error(`等待逾時：${label}`);
    await sleep(20);
  }
}
const freePort = (host = '127.0.0.1') => new Promise((resolve, reject) => {
  const s = net.createServer();
  s.once('error', reject);
  s.listen(0, host, () => { const p = s.address().port; s.close(() => resolve(p)); });
});
const canListen6 = () => new Promise((resolve) => {
  const s = net.createServer();
  s.once('error', () => resolve(false));
  s.listen(0, '::1', () => s.close(() => resolve(true)));
});
function httpServer(t, port, handler, host = '127.0.0.1') {
  const server = http.createServer(handler);
  t.after(() => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }));
  return new Promise((resolve) => server.listen(port, host, () => resolve(server)));
}
const portAnswers = (port, host = '127.0.0.1') => new Promise((resolve) => {
  const req = http.get({ host, port, path: '/health', agent: false, timeout: 500 }, (res) => { res.resume(); resolve(res.statusCode === 200); });
  req.on('error', () => resolve(false));
  req.on('timeout', () => { req.destroy(); resolve(false); });
});

let tmp;
test.before(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-haas-host-')); });
test.after(() => { fs.rmSync(tmp, { recursive: true, force: true }); });
let seq = 0;

// 假的受管檔案：<根目錄>\haas\speech\speech.exe＋speech.dll、<根目錄>\haas\models\<模型檔>
function makeRoot({ installed = true } = {}) {
  const root = path.join(tmp, `root-${++seq}`);
  fs.mkdirSync(haasSpeechDir(root), { recursive: true });
  fs.mkdirSync(haasModelDir(root), { recursive: true });
  if (installed) {
    fs.writeFileSync(path.join(haasSpeechDir(root), 'speech.exe'), 'x');
    fs.writeFileSync(path.join(haasSpeechDir(root), 'speech.dll'), 'x');
    fs.writeFileSync(haasModelFile(root), 'gguf');
  }
  return root;
}

async function setup(t, {
  port, host = '127.0.0.1', enabled = true, engine = 'haas', haasModel, installed = true, fake = {}, limits = {},
  marker = 'yakurutestmarker', locked = false, inUse = () => false,
} = {}) {
  liveHaas._clearProbeCache();
  const root = makeRoot({ installed });
  const p = port || await freePort(host === '::1' ? '::1' : '127.0.0.1');
  const urlHost = host === '::1' ? '[::1]' : host;
  const cfg = { current: deepMerge(defaultConfig(), { live: { enabled, asrEngine: engine, haasUrl: `http://${urlHost}:${p}`, ...(haasModel ? { haasModel } : {}) } }) };
  const logFile = path.join(tmp, `argv-${seq}.jsonl`);
  const lock = { on: locked };
  const logs = [];
  const tracked = new Set();
  const host_ = createHaasHost({
    getConfig: () => cfg.current,
    root,
    serverPort: () => 8787,
    childMarker: () => marker,
    maintenance: () => lock.on,
    inUse,
    track: tracked,
    killTree: (child) => { try { child.kill(); } catch { /* 已結束 */ } },
    env: { FAKE_SPEECH_LOG: logFile, ...Object.fromEntries(Object.entries(fake).map(([k, v]) => [`FAKE_SPEECH_${k}`, String(v)])) },
    log: { info: (s) => logs.push(String(s)), warn: (s) => logs.push(String(s)) },
    limits: { releaseMs: 150, readyTimeoutMs: 4000, pollMs: 30, restartDelaysMs: [40, 40, 40], inUseRecheckMs: 40, ...limits },
    command: (ctx) => { const c = defaultCommand(ctx); return { command: process.execPath, args: [FAKE, ...c.args] }; },
  });
  t.after(() => host_.close());
  const spawns = () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  const set = (live) => { cfg.current = deepMerge(cfg.current, { live }); host_.sync('settings'); };
  const state = () => host_.status().state;
  return { host: host_, root, port: p, cfg, logs, tracked, lock, spawns, set, state };
}

// ---- 純函式 ----

test('常數、haasSelected（live.enabled＋asrEngine haas）、parseUrl（127.0.0.1／[::1] → --host 的值）、defaultCommand（有 marker 才帶 --cors-origin）', () => {
  assert.equal(HAAS_RELEASE_MS, 60000);
  assert.equal(DEFAULT_LIMITS.releaseMs, 60000);
  assert.deepEqual(DEFAULT_LIMITS.restartDelaysMs, [1000, 3000, 9000]);
  assert.equal(DEFAULT_LIMITS.maxRestarts, 3);
  assert.equal(haasSelected(deepMerge(defaultConfig(), { live: { asrEngine: 'haas' } })), true);
  assert.equal(haasSelected(deepMerge(defaultConfig(), { live: { asrEngine: 'haas', enabled: false } })), false);
  assert.equal(haasSelected(deepMerge(defaultConfig(), { live: { asrEngine: 'whisper' } })), false);
  assert.equal(haasSelected(null), false);
  assert.deepEqual(parseUrl('http://localhost:8080/'), { url: 'http://127.0.0.1:8080', host: '127.0.0.1', port: 8080 });
  assert.deepEqual(parseUrl('http://[::1]:9000'), { url: 'http://[::1]:9000', host: '::1', port: 9000 });
  assert.throws(() => parseUrl('http://127.0.0.1:8787', 8787));
  assert.throws(() => parseUrl('http://192.168.0.2:8080'));
  assert.deepEqual(defaultCommand({ exe: 'C:\\r\\speech.exe', model: 'C:\\r\\m.gguf', host: '127.0.0.1', port: 8080, marker: 'abc' }), {
    command: 'C:\\r\\speech.exe',
    args: ['serve', 'C:\\r\\m.gguf', '--host', '127.0.0.1', '--port', '8080', '--cors-origin', 'http://abc.invalid'],
  });
  assert.deepEqual(defaultCommand({ exe: 'e', model: 'm', host: '::1', port: 1, marker: null }).args, ['serve', 'm', '--host', '::1', '--port', '1']);
});

// ---- 啟動與就緒 ----

test('選了 Haas、元件裝好 → 自己開 speech serve：給受管模型檔的絕對路徑、--host／--port 跟設定的位址、--cors-origin 帶實例 marker；環境不查更新、模型資料夾在根目錄', async (t) => {
  const s = await setup(t, { fake: { DELAY_MS: 150 } });
  assert.equal(s.state(), 'stopped');
  s.host.sync('startup');
  assert.equal(s.state(), 'starting');
  await until(() => s.state() === 'ready', 'ready');
  assert.equal(await portAnswers(s.port), true);
  const [run] = s.spawns();
  assert.deepEqual(run.argv, ['serve', haasModelFile(s.root), '--host', '127.0.0.1', '--port', String(s.port), '--cors-origin', 'http://yakurutestmarker.invalid']);
  assert.equal(run.env.SPEECH_NO_UPDATE_CHECK, '1');
  assert.equal(run.env.SPEECH_MODEL_DIR, haasModelDir(s.root));
  assert.equal(s.tracked.size, 1, '交給伺服器的 children 追蹤（關機時一併收）');
  assert.deepEqual(s.host.status(), { state: 'ready', errorCode: null, releaseInMs: null, installed: true });
  assert.ok(s.logs.some((l) => /event=haas-ready port=\d+ ms=\d+/.test(l)));
  assert.ok(!s.logs.some((l) => l.includes(s.root)), 'log 不印根目錄路徑');
  s.host.sync('settings');
  await sleep(100);
  assert.equal(s.spawns().length, 1, '已經在跑：再 sync 不重開');
});

test('沒裝元件（缺任一個檔）→ missing、不開；gate() 回 null（照舊直接連使用者自己開的服務）；沒選 Haas → stopped', async (t) => {
  const s = await setup(t, { installed: false });
  s.host.sync('startup');
  assert.deepEqual(s.host.status(), { state: 'missing', errorCode: null, releaseInMs: null, installed: false });
  assert.equal(s.host.gate(), null);
  await sleep(80);
  assert.equal(s.spawns().length, 0);
  s.set({ asrEngine: 'whisper' });
  assert.equal(s.state(), 'stopped');
  // 只少模型檔也算沒裝
  const s2 = await setup(t);
  fs.rmSync(haasModelFile(s2.root));
  s2.host.sync('startup');
  assert.equal(s2.state(), 'missing');
});

test('[::1] 的位址 → --host ::1，在 IPv6 迴路位址就緒', async (t) => {
  if (!(await canListen6())) { t.skip('這台機器沒有 IPv6 迴路位址'); return; }
  const s = await setup(t, { host: '::1' });
  s.host.sync('startup');
  await until(() => s.state() === 'ready', 'ready on ::1');
  assert.deepEqual(s.spawns()[0].argv.slice(2, 6), ['--host', '::1', '--port', String(s.port)]);
  assert.equal(await portAnswers(s.port, '::1'), true);
});

// ---- 不想用了：60 秒倒數（測試縮短）----

test('切回 Whisper 或關掉直播字幕 → 倒數（releasing＋剩餘毫秒）後才停；倒數中又選回 Haas → 取消、不重開', async (t) => {
  const s = await setup(t, { limits: { releaseMs: 300 } });
  s.host.sync('startup');
  await until(() => s.state() === 'ready', 'ready');
  s.set({ asrEngine: 'whisper' });
  const st = s.host.status();
  assert.equal(st.state, 'releasing');
  assert.ok(st.releaseInMs > 0 && st.releaseInMs <= 300, String(st.releaseInMs));
  await sleep(100);
  s.set({ asrEngine: 'haas' });
  assert.equal(s.state(), 'ready', '選回來 → 取消倒數');
  await sleep(400);
  assert.equal(s.state(), 'ready');
  assert.equal(s.spawns().length, 1);
  s.set({ enabled: false });
  assert.equal(s.state(), 'releasing');
  await until(() => s.state() === 'stopped', 'stopped after release');
  await until(() => s.host._alive() === 0, 'process gone');
  assert.equal(await portAnswers(s.port), false);
  assert.ok(s.logs.some((l) => l.includes('event=haas-stop reason=unused')));
});

test('倒數到了但直播字幕還在用 Haas（inUse）→ 先不停、每隔一下再看；不用了才停', async (t) => {
  const use = { on: true };
  const s = await setup(t, { inUse: () => use.on, limits: { releaseMs: 60 } });
  s.host.sync('startup');
  await until(() => s.state() === 'ready', 'ready');
  s.set({ asrEngine: 'whisper' });
  await sleep(250);
  assert.equal(s.host._alive(), 1, '還在用 → 沒停');
  use.on = false;
  await until(() => s.state() === 'stopped' && s.host._alive() === 0, 'stopped once unused');
});

// ---- 先問埠 ----

test('埠上已經有相容的服務（使用者自己開的 speech，/v1/models 有 Haas-ja-v1.0）→ external，不開自己的；gate() 不用等', async (t) => {
  const port = await freePort();
  await httpServer(t, port, (req, res) => { res.setHeader('Content-Type', 'application/json'); res.end(req.url === '/v1/models' ? '{"data":[{"id":"Haas-ja-v1.0"}]}' : '{"status":"ok"}'); });
  const s = await setup(t, { port });
  s.host.sync('startup');
  await until(() => s.state() === 'external', 'external');
  assert.equal(s.host.gate(), null);
  await s.host.waitReady({ timeoutMs: 200 });
  await sleep(80);
  assert.equal(s.spawns().length, 0);
});

test('埠被別的程式占著（有回應但不是相容服務、或模型名不同、或只是連得上）→ HAAS_PORT_IN_USE，不開、不重試', async (t) => {
  for (const handler of [
    (req, res) => { res.statusCode = 404; res.end('nope'); },
    (req, res) => { res.setHeader('Content-Type', 'application/json'); res.end('{"data":[{"id":"other-model"}]}'); },
  ]) {
    const port = await freePort();
    await httpServer(t, port, handler);
    const s = await setup(t, { port });
    s.host.sync('startup');
    await until(() => s.state() === 'error', 'error');
    assert.equal(s.host.status().errorCode, 'HAAS_PORT_IN_USE');
    await assert.rejects(s.host.waitReady({ timeoutMs: 200 }), (e) => e.code === 'HAAS_PORT_IN_USE');
    await sleep(80);
    assert.equal(s.spawns().length, 0);
  }
  // 純 TCP（不講 HTTP）
  const raw = net.createServer((sock) => sock.destroy());
  await new Promise((r) => raw.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => raw.close(r)));
  const s = await setup(t, { port: raw.address().port });
  s.host.sync('startup');
  await until(() => s.state() === 'error', 'error raw');
  assert.equal(s.host.status().errorCode, 'HAAS_PORT_IN_USE');
  assert.equal(s.spawns().length, 0);
});

test('設定的模型名不是 Haas-ja-v1.0 → HAAS_MODEL_MISMATCH（受管的只提供這個名稱），不開', async (t) => {
  const s = await setup(t, { haasModel: 'Other-Model' });
  s.host.sync('startup');
  await until(() => s.state() === 'error', 'error');
  assert.equal(s.host.status().errorCode, 'HAAS_MODEL_MISMATCH');
  assert.equal(s.spawns().length, 0);
});

test('沒有實例 marker（childMarker 回空）→ HAAS_START_FAILED，不開（關機時才找得到、清得掉）', async (t) => {
  const s = await setup(t, { marker: null });
  s.host.sync('startup');
  await until(() => s.state() === 'error', 'error');
  assert.equal(s.host.status().errorCode, 'HAAS_START_FAILED');
  assert.equal(s.spawns().length, 0);
});

// ---- 啟動失敗、當掉 ----

test('還沒就緒就結束（參數錯、結束碼 2）→ 先照 R4 不帶標記再試一次，仍以 2 結束 → HAAS_START_FAILED、恢復帶標記，不再自動重試；log 記結束碼與 stderr 開頭', async (t) => {
  const s = await setup(t, { fake: { MODE: 'exit2' } });
  s.host.sync('startup');
  await until(() => s.state() === 'error', 'error');
  assert.equal(s.host.status().errorCode, 'HAAS_START_FAILED');
  await sleep(200);
  assert.equal(s.spawns().length, 2, '只多試一次不帶標記的，之後不自動重試');
  assert.ok(!s.spawns()[1].argv.includes('--cors-origin'));
  assert.ok(s.logs.some((l) => l.includes('event=haas-marker-restored')), '不帶也失敗 → 不是標記的問題');
  const line = s.logs.find((l) => l.includes('event=haas-start-failed'));
  assert.match(line, /exit=2 stderr="speech: invalid argument/);
  // 下次設定存檔再試（又從帶標記開始）
  s.host.sync('settings');
  await until(() => s.spawns().length >= 3, 'retry on sync');
  assert.ok(s.spawns()[2].argv.includes('--cors-origin'));
});

test('一直不就緒 → 逾時 HAAS_START_FAILED、殺掉行程；waitReady 逾時回 HAAS_NOT_READY', async (t) => {
  const s = await setup(t, { fake: { MODE: 'never-ready' }, limits: { readyTimeoutMs: 600 } });
  s.host.sync('startup');
  await assert.rejects(s.host.waitReady({ timeoutMs: 150 }), (e) => e.code === 'HAAS_NOT_READY');
  await until(() => s.state() === 'error', 'error');
  assert.equal(s.host.status().errorCode, 'HAAS_START_FAILED');
  await until(() => s.host._alive() === 0, 'killed');
  assert.ok(s.logs.some((l) => l.includes('reason=ready-timeout')));
});

test('就緒後意外結束 → 自動重啟（有上限）；超過次數停在 HAAS_CRASHED；restart() 重設次數再試', async (t) => {
  const s = await setup(t, { fake: { MODE: 'crash-after-ready', CRASH_MS: 150 }, limits: { maxRestarts: 2 } });
  s.host.sync('startup');
  await until(() => s.state() === 'error', 'gave up', 15000);
  assert.equal(s.host.status().errorCode, 'HAAS_CRASHED');
  assert.equal(s.spawns().length, 3, '第一次＋重啟 2 次');
  assert.ok(s.logs.some((l) => l.includes('event=haas-restart-giveup restarts=2')));
  assert.deepEqual(s.host.restart(), { ok: true });
  await until(() => s.spawns().length === 4, 'manual restart');
  s.set({ asrEngine: 'whisper' });
  assert.deepEqual(s.host.restart(), { ok: false, code: 'HAAS_NOT_WANTED' });
});

// ---- waitReady／gate 不早於 host 自己放棄 ----

// readyWaitMs 是舊版的等待上限（現在已不看）；故意給很短，證明等待不會早於 host 自己的上限
test('waitReady 不早於 host 放棄：受管 speech 啟動比舊的 30 秒等待上限久（第一次暖機；測試縮成 100ms）→ gate() 一直等到就緒才放行，不回 HAAS_NOT_READY', async (t) => {
  const s = await setup(t, { fake: { DELAY_MS: 900 }, limits: { readyTimeoutMs: 6000, readyWaitMs: 100 } });
  const g = s.host.gate();
  assert.ok(g && typeof g.then === 'function');
  await g;
  assert.equal(s.state(), 'ready');
});

test('waitReady 不早於 host 放棄：host 自己的啟動上限到期 → gate() 以 host 的錯誤碼（HAAS_START_FAILED）失敗，不是另一個較短的 HAAS_NOT_READY', async (t) => {
  const s = await setup(t, { fake: { MODE: 'never-ready' }, limits: { readyTimeoutMs: 600, readyWaitMs: 100 } });
  const t0 = Date.now();
  await assert.rejects(s.host.gate(), (e) => e.code === 'HAAS_START_FAILED');
  assert.ok(Date.now() - t0 >= 500, '等到 host 的上限才失敗');
});

test('waitReady 不早於 host 放棄：就緒後當掉、正在等自動重啟（starting）時 gate() 會等重啟後就緒', async (t) => {
  const s = await setup(t, { fake: { MODE: 'crash-after-ready', CRASH_MS: 100 }, limits: { restartDelaysMs: [400], maxRestarts: 1, readyWaitMs: 100 } });
  s.host.sync('startup');
  await until(() => s.state() === 'ready', 'ready');
  await until(() => s.state() === 'starting', 'crash → restart armed');
  const g = s.host.gate();
  assert.ok(g && typeof g.then === 'function');
  await g;
  assert.equal(s.spawns().length, 2);
});

// ---- R4：speech serve 不收 --cors-origin ----

test('R4：受管 speech 不收 --cors-origin 標記（以 2 結束）→ 不帶標記再試一次、就緒；log 一行說明；之後這個伺服器行程裡都不帶', async (t) => {
  const s = await setup(t, { fake: { MODE: 'reject-cors' } });
  await s.host.gate(); // gate 自己觸發啟動，等待期間的重試不算失敗
  assert.equal(s.state(), 'ready');
  const runs = s.spawns();
  assert.equal(runs.length, 2);
  assert.ok(runs[0].argv.includes('--cors-origin'), '第一次帶標記');
  assert.ok(!runs[1].argv.includes('--cors-origin'), '第二次不帶');
  assert.equal(s.logs.filter((l) => l.includes('event=haas-marker-rejected')).length, 1);
  assert.ok(!s.logs.some((l) => l.includes('event=haas-start-failed')), '不算啟動失敗');
  s.host.stop('maintenance');
  assert.equal(await s.host.waitStopped(3000), true);
  s.host.sync('settings');
  await until(() => s.state() === 'ready' && s.spawns().length === 3, 'ready again');
  assert.ok(!s.spawns()[2].argv.includes('--cors-origin'), '記住不帶標記');
});

// ---- 換位址 ----

test('改了位址（埠）→ 先停舊行程、確認結束後才在新埠開；舊埠不再回應', async (t) => {
  const s = await setup(t);
  s.host.sync('startup');
  await until(() => s.state() === 'ready', 'ready');
  const newPort = await freePort();
  s.set({ haasUrl: `http://127.0.0.1:${newPort}` });
  await until(() => s.state() === 'ready' && s.spawns().length === 2, 'ready on new port');
  assert.equal(s.spawns()[1].argv[5], String(newPort));
  assert.equal(await portAnswers(newPort), true);
  assert.equal(await portAnswers(s.port), false);
  assert.equal(s.host._alive(), 1, '不重疊');
});

// ---- 維護鎖、waitReady／gate、close ----

test('安裝或移除 haas-ja 期間（維護鎖）→ sync 不動作、waitReady 立刻 COMPONENT_MAINTENANCE；放開後 sync 照常開', async (t) => {
  const s = await setup(t, { locked: true });
  s.host.sync('startup');
  assert.equal(s.state(), 'stopped');
  await assert.rejects(s.host.waitReady({ timeoutMs: 1000 }), (e) => e.code === 'COMPONENT_MAINTENANCE');
  s.lock.on = false;
  s.host.sync('component');
  await until(() => s.state() === 'ready', 'ready after unlock');
});

test('gate()：還沒就緒 → 回 Promise，就緒時放行；沒在跑時會自己觸發啟動', async (t) => {
  const s = await setup(t, { fake: { DELAY_MS: 200 } });
  const g = s.host.gate();
  assert.ok(g && typeof g.then === 'function');
  await g;
  assert.equal(s.state(), 'ready');
  assert.equal(s.host.gate(), null, '就緒後不用等');
});

test('stop()＋waitStopped()：元件工作前停掉；close() 後行程結束、waitReady 回 SHUTTING_DOWN、sync 不再動作', async (t) => {
  const s = await setup(t);
  s.host.sync('startup');
  await until(() => s.state() === 'ready', 'ready');
  s.host.stop('maintenance');
  assert.equal(await s.host.waitStopped(3000), true);
  assert.equal(s.state(), 'stopped');
  s.host.sync('settings');
  await until(() => s.state() === 'ready', 'ready again');
  await s.host.close();
  assert.equal(s.host._alive(), 0);
  assert.equal(await portAnswers(s.port), false);
  await assert.rejects(s.host.waitReady(), (e) => e.code === 'SHUTTING_DOWN');
  s.host.sync('settings');
  await sleep(100);
  assert.equal(s.spawns().length, 2);
});
