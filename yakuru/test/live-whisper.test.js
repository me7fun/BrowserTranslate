'use strict';
// live-whisper.js：常駐 Whisper worker 的生命週期（假 worker：test-fixtures/fake-whisper.js，不呼叫真的 python）。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createWhisperManager, resolvePythonPath, defaultWorkerCommand, managedModelDirFor, WORKER_SCRIPT } = require('../live-whisper');
const { defaultConfig, deepMerge } = require('../config');

const FAKE = path.join(__dirname, '..', 'test-fixtures', 'fake-whisper.js');
let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-live-whisper-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });

async function until(cond, label, timeoutMs = 15000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    if (await cond()) return;
    if (Date.now() > end) throw new Error(`等待逾時：${label}`);
    await new Promise((r) => setTimeout(r, 15));
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 快速殺行程（不列行程）：測試只要確定本體結束
async function fastKill(child) {
  if (child.exitCode === null && child.signalCode === null) {
    const closed = new Promise((r) => child.once('close', r));
    try { child.kill(); } catch { /* ignore */ }
    await Promise.race([closed, sleep(3000)]);
  }
  return { clean: true };
}

const SPEECH = (label, ms = 500) => {
  const b = Buffer.alloc(Math.round(ms * 32));
  if (label) b.write(`QZTEXT:${label}|`, 0, 'latin1');
  else b.fill(1);
  return b;
};
const SILENCE = (ms = 500) => Buffer.alloc(Math.round(ms * 32));

function setup(t, { env = {}, limits = {}, cfgPatch = {}, workerCommand, childMarker } = {}) {
  const dir = fs.mkdtempSync(path.join(root, 'm-'));
  const logFile = path.join(dir, 'fake.log');
  const rawFile = path.join(dir, 'raw.log');
  const cfg = { current: deepMerge(defaultConfig(), cfgPatch) };
  const logs = [];
  const children = new Set();
  const m = createWhisperManager({
    getConfig: () => cfg.current,
    log: { info: (s) => logs.push(String(s)), warn: (s) => logs.push(String(s)) },
    env: { FAKE_WHISPER_LOG: logFile, FAKE_WHISPER_RAW_LOG: rawFile, ...env },
    track: children,
    killTree: fastKill,
    workerCommand: workerCommand || (() => ({ command: process.execPath, args: [FAKE], checkExists: true })),
    limits: { restartBackoffMs: [20, 20, 20], cooldownMs: 300, fatalRetryMs: 100, shutdownGraceMs: 500, ...limits },
    ...(childMarker ? { childMarker } : {}),
  });
  const results = [];
  const itemErrors = [];
  m.events.on('result', (r) => results.push(r));
  m.events.on('item-error', (e) => itemErrors.push(e));
  t.after(() => m.close(2000));
  const rows = () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  const raw = () => (fs.existsSync(rawFile) ? fs.readFileSync(rawFile, 'utf8').split('\n').filter(Boolean) : []);
  return { m, cfg, logs, children, results, itemErrors, rows, raw, launches: () => rows().filter((r) => r.kind === 'launch'), dir };
}

test('resolvePythonPath：自訂路徑去空白；空字串時用 %LOCALAPPDATA% 的 venv；預設啟動帶 -I -u 與 worker 腳本', () => {
  const cfg = deepMerge(defaultConfig(), { live: { pythonPath: '  C:\\py\\python.exe  ' } });
  assert.equal(resolvePythonPath(cfg), 'C:\\py\\python.exe');
  assert.equal(resolvePythonPath(defaultConfig(), { env: { LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local' }, platform: 'win32' }),
    'C:\\Users\\u\\AppData\\Local\\Yakuru\\whisper-venv\\Scripts\\python.exe');
  const cmd = defaultWorkerCommand(cfg, { root: null });
  assert.deepEqual(cmd.args, ['-I', '-u', WORKER_SCRIPT]);
  assert.equal(cmd.checkExists, true);
  assert.ok(fs.existsSync(WORKER_SCRIPT));
});

// ---- 受管的 Whisper 模型資料夾（plans/imt-lite-dist-stage2.md 2c：--model-dir）----
const { WHISPER_MODEL_FILES, whisperModelDir } = require('../component-paths');
// 在 root 底下做一個受管模型資料夾（內容是假的小檔）；opts：model（installed.json 記的代號）、skip（不放的檔）、wrongSize（大小對不上的檔）
function makeManagedModel({ model = 'large-v3-turbo', skip = [], wrongSize = [], listed = WHISPER_MODEL_FILES } = {}) {
  const r = fs.mkdtempSync(path.join(root, 'managed-'));
  const dir = whisperModelDir(r);
  fs.mkdirSync(dir, { recursive: true });
  const files = [];
  for (const n of listed) {
    const body = Buffer.from(`fake ${n}`);
    if (!skip.includes(n)) fs.writeFileSync(path.join(dir, n), body);
    files.push({ path: n, size: body.length + (wrongSize.includes(n) ? 1 : 0) });
  }
  fs.writeFileSync(path.join(dir, 'installed.json'), JSON.stringify({ model, files }));
  return { root: r, dir };
}
const cfgWith = (live) => deepMerge(defaultConfig(), { live });

test('2c --model-dir：引擎 Whisper＋選 large-v3-turbo＋受管資料夾完整（installed.json 也記 large-v3-turbo）三者都成立才帶，緊接在 worker 腳本後面；路徑和 components.js 用同一個根目錄規則', () => {
  const ok = makeManagedModel();
  const cmd = defaultWorkerCommand(defaultConfig(), { root: ok.root });
  assert.deepEqual(cmd.args, ['-I', '-u', WORKER_SCRIPT, '--model-dir', ok.dir]);
  assert.equal(managedModelDirFor(defaultConfig(), ok.root), ok.dir);
  assert.equal(ok.dir, path.join(ok.root, 'models', 'whisper', 'large-v3-turbo'));
  const C = require('../components');
  assert.equal(C.defaultRoot({ LOCALAPPDATA: 'C:\\L' }), require('../component-paths').defaultRoot({ LOCALAPPDATA: 'C:\\L' }), 'components.js 的根目錄就是同一個函式');
  assert.equal(cmd.command, resolvePythonPath(defaultConfig()), '直譯器照舊');
});

test('2c --model-dir：選別的大小、Haas-ja、資料夾不完整（少檔／大小不符／清單沒列 worker 要的檔）、installed.json 記別的模型、沒有資料夾、沒有根目錄 → 命令列一字不變', () => {
  const ok = makeManagedModel();
  const plain = ['-I', '-u', WORKER_SCRIPT];
  const args = (cfg, r) => defaultWorkerCommand(cfg, { root: r }).args;
  assert.deepEqual(args(cfgWith({ whisperModel: 'small' }), ok.root), plain, '別的大小');
  assert.deepEqual(args(cfgWith({ whisperModel: 'large-v3' }), ok.root), plain, 'large-v3（不是 turbo）');
  assert.deepEqual(args(cfgWith({ asrEngine: 'haas', haasUrl: 'http://127.0.0.1:9000', haasModel: 'Haas-ja-v1.0' }), ok.root), plain, 'Haas-ja');
  for (const [label, opts] of [
    ['少 model.bin', { skip: ['model.bin'] }],
    ['少 tokenizer.json', { skip: ['tokenizer.json'] }],
    ['model.bin 大小不符', { wrongSize: ['model.bin'] }],
    ['清單沒列 vocabulary.json', { listed: WHISPER_MODEL_FILES.filter((n) => n !== 'vocabulary.json') }],
    ['installed.json 記 large-v3', { model: 'large-v3' }],
    ['installed.json 記 small', { model: 'small' }],
  ]) {
    const m = makeManagedModel(opts);
    assert.deepEqual(args(defaultConfig(), m.root), plain, label);
    assert.equal(managedModelDirFor(defaultConfig(), m.root), null, label);
  }
  const broken = makeManagedModel();
  fs.writeFileSync(path.join(broken.dir, 'installed.json'), '{not json');
  assert.deepEqual(args(defaultConfig(), broken.root), plain, 'installed.json 壞了');
  fs.rmSync(path.join(broken.dir, 'installed.json'));
  assert.deepEqual(args(defaultConfig(), broken.root), plain, '沒有 installed.json（不是這裡裝的）');
  assert.deepEqual(args(defaultConfig(), fs.mkdtempSync(path.join(root, 'empty-'))), plain, '根目錄裡沒有模型資料夾');
  assert.deepEqual(args(defaultConfig(), null), plain, '沒有根目錄');
  assert.equal(managedModelDirFor(defaultConfig(), null), null);
});

test('2c --model-dir（manager）：managedRoot 有完整的受管資料夾 → worker 啟動帶 --model-dir；改選 small 重啟後不帶；資料夾不完整時命令列和以前一模一樣', async (t) => {
  const ok = makeManagedModel();
  const viaDefault = (cfg, opts) => {
    const d = defaultWorkerCommand(cfg, opts);
    return { command: process.execPath, args: [FAKE, ...d.args.slice(3)], checkExists: true }; // 換成假 worker，其餘參數照真的命令列
  };
  const dir = fs.mkdtempSync(path.join(root, 'mm-'));
  const logFile = path.join(dir, 'fake.log');
  const cfg = { current: defaultConfig() };
  const m = createWhisperManager({
    getConfig: () => cfg.current, log: { info() {}, warn() {} }, env: { FAKE_WHISPER_LOG: logFile }, killTree: fastKill,
    workerCommand: viaDefault, managedRoot: ok.root, limits: { shutdownGraceMs: 500 },
  });
  t.after(() => m.close(2000));
  const launches = () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []).filter((r) => r.kind === 'launch');
  m.ensureStarted({ userInitiated: true });
  await until(() => m.getStatus().state === 'ready', 'ready');
  assert.deepEqual(launches()[0].argv, ['--model-dir', ok.dir, '--model', 'large-v3-turbo', '--device', 'auto']);
  const next = cfgWith({ whisperModel: 'small' });
  m.onConfigChange(cfg.current, next);
  cfg.current = next;
  m.ensureStarted({ userInitiated: true });
  await until(() => launches().length === 2 && m.getStatus().state === 'ready', 'ready small');
  assert.deepEqual(launches()[1].argv, ['--model', 'small', '--device', 'auto']);

  const bad = makeManagedModel({ skip: ['config.json'] });
  const logFile2 = path.join(dir, 'fake2.log');
  const m2 = createWhisperManager({
    getConfig: () => defaultConfig(), log: { info() {}, warn() {} }, env: { FAKE_WHISPER_LOG: logFile2 }, killTree: fastKill,
    workerCommand: viaDefault, managedRoot: bad.root,
  });
  t.after(() => m2.close(2000));
  m2.ensureStarted({ userInitiated: true });
  await until(() => m2.getStatus().state === 'ready', 'ready m2');
  const l2 = fs.readFileSync(logFile2, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).find((r) => r.kind === 'launch');
  assert.deepEqual(l2.argv, ['--model', 'large-v3-turbo', '--device', 'auto']);
});

test('懶啟動：建立時不啟動；ensureStarted → loading → ready（cuda）；引數帶模型與 --device auto、環境 HF_HUB_OFFLINE=1', async (t) => {
  const s = setup(t);
  await sleep(50);
  assert.equal(s.launches().length, 0, '沒呼叫就不啟動');
  assert.equal(s.m.getStatus().state, 'stopped');
  const st = s.m.ensureStarted();
  assert.equal(st.state, 'loading');
  await until(() => s.m.getStatus().state === 'ready', 'ready');
  const st2 = s.m.getStatus();
  assert.equal(st2.device, 'cuda');
  assert.equal(st2.model, 'large-v3-turbo');
  const [l] = s.launches();
  assert.deepEqual(l.argv.slice(-4), ['--model', 'large-v3-turbo', '--device', 'auto']);
  assert.equal(l.offline, '1', '只讀本機模型');
  assert.equal(s.children.size, 1);
  s.m.ensureStarted();
  assert.equal(s.launches().length, 1, 'ready 時不重複啟動');
});

test('音訊塊：語音累積、靜音切句 → result 事件；ack 會扣掉背壓計數', async (t) => {
  const s = setup(t);
  s.m.ensureStarted();
  await until(() => s.m.getStatus().state === 'ready', 'ready');
  assert.deepEqual(s.m.sendAudio(1, 0, SPEECH('A')), { accepted: true, dropped: false });
  s.m.sendAudio(1, 1, SPEECH('B'));
  s.m.sendAudio(1, 2, SILENCE());
  await until(() => s.results.length === 1, 'result');
  assert.equal(s.results[0].text, 'AB');
  assert.equal(s.results[0].session, 1);
  assert.equal(s.results[0].seq, 2);
  assert.equal(s.results[0].audioMs, 1000);
  assert.equal(s.results[0].language, 'ja');
});

test('2b#3 語言：sendAudio 的 language 寫進 worker 協定（不合法的不送）；result 帶 languageProbability', async (t) => {
  const s = setup(t);
  s.m.ensureStarted();
  await until(() => s.m.getStatus().state === 'ready', 'ready');
  s.m.sendAudio(1, 0, SPEECH('A'));
  s.m.sendAudio(1, 1, SILENCE());
  await until(() => s.results.length === 1, 'r1');
  assert.deepEqual([s.results[0].language, s.results[0].languageProbability], ['ja', 0.95]);
  s.m.sendAudio(1, 2, SPEECH('EN:hi'), 'ja');
  s.m.sendAudio(1, 3, SILENCE(), 'ja');
  await until(() => s.results.length === 2, 'r2');
  assert.deepEqual([s.results[1].language, s.results[1].languageProbability], ['ja', 1], '指定語言時照指定的轉');
  assert.deepEqual([s.results[0].hint, s.results[1].hint], [null, 'ja'], '2b-R#2 結果帶回這段轉的時候用的語言提示');
  s.m.sendAudio(1, 4, SPEECH('EN:x'), '../evil');
  s.m.sendAudio(1, 5, SILENCE(), '../evil');
  await until(() => s.results.length === 3, 'r3');
  assert.equal(s.results[2].language, 'en', '不合法的 language 不送，worker 自動偵測');
  const audio = s.rows().filter((r) => r.kind === 'audio');
  assert.deepEqual(audio.map((r) => r.language ?? null), [null, null, 'ja', 'ja', null, null]);
});

test('0.11.2 修訂5／6：sendAudio 的 languages 寫進 audio 訊息（不合法的項目濾掉、空的不送）；result 帶 detectedLanguage／detectedProbability／redetected（欄位白名單）；worker 重啟後下一塊照樣帶', async (t) => {
  const s = setup(t);
  s.m.ensureStarted();
  await until(() => s.m.getStatus().state === 'ready', 'ready');
  s.m.sendAudio(1, 0, SPEECH('EN:LOWP'), undefined, ['zh', '../x', 'ja']);
  s.m.sendAudio(1, 1, SILENCE(), undefined, ['zh', '../x', 'ja']);
  await until(() => s.results.length === 1, 'r1');
  const r1 = s.results[0];
  assert.deepEqual([r1.language, r1.hint, r1.detectedLanguage, r1.detectedProbability, r1.redetected], ['zh', 'zh', 'en', 0.3, true]);
  s.m.sendAudio(1, 2, SPEECH('A'), undefined, []);
  s.m.sendAudio(1, 3, SILENCE());
  await until(() => s.results.length === 2, 'r2');
  assert.deepEqual([s.results[1].language, s.results[1].detectedLanguage, s.results[1].redetected], ['ja', 'ja', false]);
  // 重啟（例如設定改了模型）：新行程的第一塊照樣帶清單
  s.m.stop('config');
  await until(() => s.m.getStatus().state === 'stopped', 'stopped');
  s.m.ensureStarted();
  await until(() => s.m.getStatus().state === 'ready' && s.launches().length === 2, 'ready2');
  s.m.sendAudio(2, 0, SPEECH('EN:LOWP'), undefined, ['ko']);
  s.m.sendAudio(2, 1, SILENCE(), undefined, ['ko']);
  await until(() => s.results.length === 3, 'r3');
  assert.deepEqual([s.results[2].language, s.results[2].redetected], ['ko', true]);
  const audio = s.rows().filter((r) => r.kind === 'audio');
  assert.deepEqual(audio.map((r) => r.languages ?? null), [['zh', 'ja'], ['zh', 'ja'], null, null, ['ko'], ['ko']]);
  assert.equal(new Set(audio.slice(4).map((r) => r.pid)).size, 1);
  assert.notEqual(audio[4].pid, audio[0].pid, '重啟後是新行程');
});

test('找不到直譯器：WHISPER_PYTHON_NOT_FOUND，不啟動任何行程；userInitiated 才重新檢查', async (t) => {
  const missing = path.join(root, 'nope', 'python.exe');
  const s = setup(t, { cfgPatch: { live: { pythonPath: missing } }, workerCommand: defaultWorkerCommand });
  s.m.ensureStarted();
  const st = s.m.getStatus();
  assert.equal(st.state, 'error');
  assert.equal(st.errorCode, 'WHISPER_PYTHON_NOT_FOUND');
  assert.equal(s.children.size, 0);
  assert.equal(s.launches().length, 0);
  s.m.ensureStarted();
  assert.equal(s.m.getStatus().errorCode, 'WHISPER_PYTHON_NOT_FOUND');
});

for (const [mode, code] of [['fatal-deps', 'WHISPER_DEPS_MISSING'], ['fatal-model', 'WHISPER_MODEL_MISSING'], ['fatal-load', 'WHISPER_LOAD_FAILED']]) {
  test(`fatal（${mode}）：停在 ${code}、不自動重啟；非使用者觸發不重試，使用者觸發且過了重試間隔才重試`, async (t) => {
    const s = setup(t, { env: { FAKE_WHISPER_MODE: mode } });
    s.m.ensureStarted({ userInitiated: true });
    await until(() => s.m.getStatus().state === 'error', 'error');
    assert.equal(s.m.getStatus().errorCode, code);
    await sleep(150);
    assert.equal(s.launches().length, 1, '不自動重啟');
    s.m.ensureStarted();
    assert.equal(s.launches().length, 1, '非使用者觸發不重試');
    s.m.ensureStarted({ userInitiated: true });
    await until(() => s.launches().length === 2, '使用者觸發重試');
    assert.ok(s.logs.some((l) => l.includes(`event=whisper-fatal code=${code}`)));
  });
}

test('CPU：ready 回報 device cpu；推論中降級時 device 改成 cpu', async (t) => {
  const s = setup(t, { env: { FAKE_WHISPER_MODE: 'cpu' } });
  s.m.ensureStarted();
  await until(() => s.m.getStatus().state === 'ready', 'ready');
  assert.equal(s.m.getStatus().device, 'cpu');

  const d = setup(t, { env: { FAKE_WHISPER_MODE: 'degrade' } });
  d.m.ensureStarted();
  await until(() => d.m.getStatus().state === 'ready', 'ready');
  assert.equal(d.m.getStatus().device, 'cuda');
  d.m.sendAudio(1, 0, SPEECH('X'));
  d.m.sendAudio(1, 1, SILENCE());
  await until(() => d.results.length === 1, 'result');
  assert.equal(d.m.getStatus().device, 'cpu');
  assert.equal(d.m.getStatus().computeType, 'int8');
});

test('轉文字時崩潰：那一段回 WHISPER_CRASHED，退避後自動重啟恢復', async (t) => {
  const s = setup(t);
  const modeFile = path.join(s.dir, 'mode');
  fs.writeFileSync(modeFile, 'crash-transcribe');
  s.m.close(); // 換一個帶 mode 檔的
  const r = setup(t, { env: { FAKE_WHISPER_MODE_FILE: modeFile } });
  r.m.ensureStarted();
  await until(() => r.m.getStatus().state === 'ready', 'ready');
  fs.writeFileSync(modeFile, 'ok');
  r.m.sendAudio(1, 0, SPEECH('A'));
  r.m.sendAudio(1, 1, SILENCE());
  await until(() => r.itemErrors.length === 1, 'item-error');
  assert.deepEqual(r.itemErrors[0], { session: 1, seq: 1, code: 'WHISPER_CRASHED' });
  await until(() => r.m.getStatus().state === 'ready' && r.launches().length === 2, '重啟');
  assert.equal(r.m.getStatus().restarts, 1);
  r.m.sendAudio(1, 2, SPEECH('B'));
  r.m.sendAudio(1, 3, SILENCE());
  await until(() => r.results.length === 1, '恢復後的結果');
  assert.equal(r.results[0].text, 'B');
});

test('連續 3 次崩潰：WHISPER_UNAVAILABLE 並冷卻；冷卻期間 ensureStarted 不啟動，過了才重來', async (t) => {
  const s = setup(t, { env: { FAKE_WHISPER_MODE: 'exit-loading' } });
  s.m.ensureStarted();
  await until(() => s.m.getStatus().errorCode === 'WHISPER_UNAVAILABLE', 'unavailable');
  assert.equal(s.launches().length, 3);
  s.m.ensureStarted({ userInitiated: true });
  assert.equal(s.launches().length, 3, '冷卻中');
  await sleep(350);
  s.m.ensureStarted();
  await until(() => s.launches().length === 4, '冷卻後重來');
});

test('還沒 ready 就無聲結束（沒有 fatal）：下一次改帶 --device cpu', async (t) => {
  const s = setup(t);
  const modeFile = path.join(s.dir, 'mode2');
  fs.writeFileSync(modeFile, 'exit-loading');
  const r = setup(t, { env: { FAKE_WHISPER_MODE_FILE: modeFile } });
  r.m.ensureStarted();
  await until(() => r.launches().length >= 1, 'launch1');
  fs.writeFileSync(modeFile, 'ok');
  await until(() => r.m.getStatus().state === 'ready', 'ready');
  const ls = r.launches();
  assert.equal(ls[0].argv.at(-1), 'auto');
  assert.equal(ls[1].argv.at(-1), 'cpu');
  assert.equal(r.m.getStatus().device, 'cpu');
  // 不是永久釘在 CPU：stop() 之後使用者重新開始時再試 auto
  r.m.stop('test');
  await until(() => r.children.size === 0, '關掉');
  r.m.ensureStarted({ userInitiated: true });
  await until(() => r.m.getStatus().state === 'ready', 'ready again');
  assert.equal(r.launches()[2].argv.at(-1), 'auto');
  assert.equal(r.m.getStatus().device, 'cuda');
});

test('單段時限：transcribing 後沒有回應 → WHISPER_TIMEOUT、殺掉重啟', async (t) => {
  const s = setup(t, { limits: { transcribeTimeoutMs: 200 } });
  const modeFile = path.join(s.dir, 'mode3');
  fs.writeFileSync(modeFile, 'hang-transcribe');
  const r = setup(t, { env: { FAKE_WHISPER_MODE_FILE: modeFile }, limits: { transcribeTimeoutMs: 200 } });
  r.m.ensureStarted();
  await until(() => r.m.getStatus().state === 'ready', 'ready');
  fs.writeFileSync(modeFile, 'ok');
  r.m.sendAudio(1, 0, SPEECH('A'));
  r.m.sendAudio(1, 1, SILENCE());
  await until(() => r.itemErrors.length === 1, 'timeout');
  assert.equal(r.itemErrors[0].code, 'WHISPER_TIMEOUT');
  await until(() => r.launches().length === 2 && r.m.getStatus().state === 'ready', '重啟');
});

test('背壓：worker 卡住不 ack 時，未確認音訊超過上限就不再寫入（dropped）', async (t) => {
  const s = setup(t, { env: { FAKE_WHISPER_MODE: 'hang-transcribe' }, limits: { maxUnackedMs: 1500, transcribeTimeoutMs: 10000 } });
  s.m.ensureStarted();
  await until(() => s.m.getStatus().state === 'ready', 'ready');
  s.m.sendAudio(1, 0, SPEECH('A'));
  s.m.sendAudio(1, 1, SILENCE());
  await until(() => s.rows().some((r) => r.kind === 'transcribe'), '開始轉（之後不再 ack）');
  await sleep(50);
  const out = [];
  for (let i = 2; i < 10; i++) out.push(s.m.sendAudio(1, i, SPEECH('', 500)));
  assert.deepEqual(out.slice(0, 2).map((o) => o.accepted), [true, true]);
  const firstDrop = out.findIndex((o) => !o.accepted);
  assert.ok(firstDrop >= 2 && firstDrop <= 3, `第 ${firstDrop} 塊開始不收`);
  assert.ok(out.slice(firstDrop).every((o) => o.accepted === false && o.dropped === true));
});

test('Codex#3：ACK 以 session＋seq 配對；被 reset 的會話已寫出的音訊在 worker 確認前仍算預算（seq 重來也不會互扣）', async (t) => {
  const hold = path.join(root, `hold-ack-${Date.now()}`);
  const s = setup(t, { env: { FAKE_WHISPER_HOLD_FILE: hold }, limits: { maxUnackedMs: 1500, transcribeTimeoutMs: 10000 } });
  s.m.ensureStarted();
  await until(() => s.m.getStatus().state === 'ready', 'ready');
  s.m.sendAudio(1, 0, SPEECH('A'));
  s.m.sendAudio(1, 1, SILENCE());
  await until(() => s.rows().some((r) => r.kind === 'transcribe'), 'worker 卡在轉文字（之後不再 ack）');
  await sleep(50);
  assert.equal(s.m.sendAudio(1, 2, SPEECH('', 500)).accepted, true);
  assert.equal(s.m.sendAudio(1, 3, SPEECH('', 500)).accepted, true);
  s.m.reset(1);
  // 舊會話還有 1000 ms 在管線裡沒確認：新會話只能再寫 500 ms
  const out = [2, 3, 4].map((seq) => s.m.sendAudio(2, seq, SPEECH('', 500)));
  assert.deepEqual(out.map((o) => o.accepted), [true, false, false]);
  fs.writeFileSync(hold, '');
  // 全部確認後預算歸零：可以再寫滿 1500 ms
  await until(() => s.rows().filter((r) => r.kind === 'audio' && r.session === 2).length === 1, '新會話那塊處理完');
  await sleep(100);
  const after = [10, 11, 12, 13].map((seq) => s.m.sendAudio(2, seq, SPEECH('', 500)));
  assert.deepEqual(after.map((o) => o.accepted), [true, true, true, false]);
});

test('Codex#4（Node 端）：ready 之後 worker 送 fatal 結束（CPU 重建失敗）→ 在途那段 WHISPER_CRASHED、停在 WHISPER_LOAD_FAILED、不自動重啟', async (t) => {
  const s = setup(t, { env: { FAKE_WHISPER_MODE: 'fatal-transcribe' } });
  s.m.ensureStarted();
  await until(() => s.m.getStatus().state === 'ready', 'ready');
  s.m.sendAudio(1, 0, SPEECH('A'));
  s.m.sendAudio(1, 1, SILENCE());
  await until(() => s.m.getStatus().state === 'error', 'error');
  assert.equal(s.m.getStatus().errorCode, 'WHISPER_LOAD_FAILED');
  assert.deepEqual(s.itemErrors, [{ session: 1, seq: 1, code: 'WHISPER_CRASHED' }]);
  await sleep(150);
  assert.equal(s.launches().length, 1);
});

test('Codex#5：有未確認音訊卻一直沒有進展（例如 VAD 卡住、沒送 transcribing）→ 判定卡死、殺掉重啟', async (t) => {
  const s = setup(t);
  const modeFile = path.join(s.dir, 'mode-stall');
  fs.writeFileSync(modeFile, 'hang-audio');
  const r = setup(t, { env: { FAKE_WHISPER_MODE_FILE: modeFile }, limits: { stallMs: 300 } });
  r.m.ensureStarted();
  await until(() => r.m.getStatus().state === 'ready', 'ready');
  fs.writeFileSync(modeFile, 'ok');
  r.m.sendAudio(1, 0, SPEECH('A'));
  await until(() => r.launches().length === 2 && r.m.getStatus().state === 'ready', '卡死後重啟', 5000);
  assert.ok(r.logs.some((l) => l.includes('event=whisper-stalled')));
  r.m.sendAudio(1, 1, SPEECH('B'));
  r.m.sendAudio(1, 2, SILENCE());
  await until(() => r.results.length === 1, '重啟後正常');
});

test('reset：作廢的會話緩衝與之後的音訊一律丟掉，不會轉出結果', async (t) => {
  const s = setup(t);
  s.m.ensureStarted();
  await until(() => s.m.getStatus().state === 'ready', 'ready');
  s.m.sendAudio(1, 0, SPEECH('OLD'));
  s.m.reset(1);
  s.m.sendAudio(1, 1, SILENCE());
  s.m.sendAudio(1, 2, SPEECH('OLD2'));
  s.m.sendAudio(1, 3, SILENCE());
  s.m.sendAudio(2, 0, SPEECH('NEW'));
  s.m.sendAudio(2, 1, SILENCE());
  await until(() => s.results.length >= 1, 'result');
  await sleep(50);
  assert.deepEqual(s.results.map((r) => [r.session, r.text]), [[2, 'NEW']]);
});

test('設定換模型：舊 worker 關掉、回 stopped；下次 ensureStarted 用新模型', async (t) => {
  const s = setup(t);
  s.m.ensureStarted();
  await until(() => s.m.getStatus().state === 'ready', 'ready');
  const prev = s.cfg.current;
  s.cfg.current = deepMerge(prev, { live: { whisperModel: 'small' } });
  assert.equal(s.m.onConfigChange(prev, s.cfg.current), true);
  assert.equal(s.m.getStatus().state, 'stopped');
  await until(() => s.children.size === 0, '舊 worker 結束');
  s.m.ensureStarted();
  await until(() => s.m.getStatus().state === 'ready', 'ready');
  assert.deepEqual(s.launches()[1].argv.slice(-4), ['--model', 'small', '--device', 'auto']);
  assert.equal(s.m.onConfigChange(s.cfg.current, deepMerge(s.cfg.current, { live: { displayLines: 2 } })), false, '無關的設定不重啟');
});

test('閒置：沒有音訊超過 idleMs → 優雅關閉、state 回 stopped（釋放顯示卡記憶體）', async (t) => {
  const s = setup(t, { limits: { idleMs: 250 } });
  s.m.ensureStarted();
  await until(() => s.m.getStatus().state === 'ready', 'ready');
  await until(() => s.m.getStatus().state === 'stopped' && s.children.size === 0, 'idle 關閉', 3000);
  assert.ok(s.logs.some((l) => l.includes('event=whisper-idle')));
});

test('載入逾時：WHISPER_LOAD_FAILED、殺掉行程', async (t) => {
  const s = setup(t, { env: { FAKE_WHISPER_LOAD_MS: '5000' }, limits: { loadTimeoutMs: 200 } });
  s.m.ensureStarted();
  await until(() => s.m.getStatus().state === 'error', 'error');
  assert.equal(s.m.getStatus().errorCode, 'WHISPER_LOAD_FAILED');
  await until(() => s.children.size === 0, '行程結束');
});

test('close：送 shutdown、行程全部結束、children 清空；之後 ensureStarted 不再啟動', async (t) => {
  const s = setup(t);
  s.m.ensureStarted();
  await until(() => s.m.getStatus().state === 'ready', 'ready');
  await s.m.close(2000);
  assert.equal(s.children.size, 0);
  assert.equal(s.m._alive(), 0);
  s.m.ensureStarted();
  await sleep(50);
  assert.equal(s.launches().length, 1);
  assert.ok(!s.logs.some((l) => l.includes('QZTEXT')), 'log 不含音訊內容');
});

test('快速模式修訂 2／4：stop 後馬上 ensureStarted → 舊 worker 確認結束前不 spawn 新的（先回 loading），結束後才啟動並 ready', async (t) => {
  const s = setup(t);
  s.m.ensureStarted();
  await until(() => s.m.getStatus().state === 'ready', 'ready');
  s.m.stop('release');
  assert.equal(s.m.getStatus().state, 'stopped');
  assert.equal(s.m.ensureStarted({ userInitiated: true }).state, 'loading');
  assert.equal(s.children.size, 1, '舊的還在收尾：沒有同時開第二個');
  await until(() => s.m.getStatus().state === 'ready', '舊的結束後才啟動');
  assert.equal(s.launches().length, 2);
  assert.equal(s.children.size, 1);
  // 等待期間被 stop：不再啟動
  s.m.stop('release');
  s.m.ensureStarted({ userInitiated: true });
  s.m.stop('disabled');
  await until(() => s.children.size === 0, '收乾淨');
  await sleep(150);
  assert.equal(s.launches().length, 2);
  assert.equal(s.m.getStatus().state, 'stopped');
});

test('快速模式修訂 4：會話結束 → releaseAfterSec 到期 stop（state stopped、行程結束）→ 下次會話重新 spawn 並 ready；與 idleMs 閒置釋放並存', async (t) => {
  const { createLiveService } = require('../live');
  const s = setup(t, { cfgPatch: { live: { releaseAfterSec: 0 } } });
  const tr = {
    translate: () => Promise.resolve({ dst: 'x', skip: false, ms: 1, usage: {} }), warmup: () => Promise.resolve({ ms: 1 }),
    reset: () => {}, close: async () => {}, stats: () => ({}),
  };
  const svc = createLiveService({
    store: { get: () => s.cfg.current }, log: { info: (x) => s.logs.push(String(x)), warn: (x) => s.logs.push(String(x)) },
    ensureIsolation: () => Promise.resolve(), whisper: s.m, translator: tr,
  });
  t.after(() => svc.close());
  const r = svc.start({});
  await until(() => s.m.getStatus().state === 'ready', 'ready');
  svc.stop({ sessionId: r.sessionId });
  assert.equal(s.m.getStatus().state, 'stopped');
  await until(() => s.children.size === 0, '行程結束（釋放顯示卡記憶體）');
  assert.ok(s.logs.some((l) => l.includes('event=release target=whisper')));
  assert.ok(s.logs.some((l) => l.includes('event=whisper-shutdown reason=release')));
  const r2 = svc.start({});
  await until(() => s.m.getStatus().state === 'ready', '重新載入');
  assert.equal(s.launches().length, 2);
  assert.equal((await svc.poll({ sessionId: r2.sessionId })).state, 'ready');
});
// ---- 辨識引擎 Haas（plans/imt-lite-live-haas.md 階段 1）----
const HAAS_CFG = { live: { asrEngine: 'haas' } };
const HAAS_ARGS = ['--engine', 'haas', '--haas-url', 'http://127.0.0.1:8080', '--haas-model', 'Haas-ja-v1.0'];
const strip = (l) => l.replace(/^.*task=live /, '');

test('Haas：沒選 Haas 時啟動參數與 log 逐字不變（不帶 --engine／--haas-*、spawn 那一行沒有 asr=）；result 事件沒有 engine 欄位', async (t) => {
  const s = setup(t);
  s.m.ensureStarted();
  await until(() => s.m.getStatus().state === 'ready', 'ready');
  const [l] = s.launches();
  assert.deepEqual(l.argv, ['--model', 'large-v3-turbo', '--device', 'auto']);
  assert.ok(s.logs.map(strip).includes('event=whisper-spawn model=large-v3-turbo device=auto'));
  assert.ok(s.logs.map(strip).includes('event=whisper-ready device=cuda computeType=float16 loadMs=30'));
  assert.equal(s.m.getStatus().engine, 'whisper');
  s.m.sendAudio(1, 0, SPEECH('A'));
  s.m.sendAudio(1, 1, SILENCE());
  await until(() => s.results.length === 1, 'result');
  assert.equal('engine' in s.results[0], false);
  assert.deepEqual(Object.keys(s.results[0]).sort(), ['audioMs', 'detectedLanguage', 'detectedProbability', 'hint', 'language', 'languageProbability', 'redetected', 'seq', 'session', 'text', 'whisperMs']);
});

test('Haas：選了 Haas → 同一組參數後面多帶 --engine haas --haas-url --haas-model；ready 的 device 是 haas；result 帶 engine:haas（語言固定 ja）；位址的 localhost 改寫成 127.0.0.1', async (t) => {
  const s = setup(t, { cfgPatch: HAAS_CFG });
  s.m.ensureStarted();
  await until(() => s.m.getStatus().state === 'ready', 'ready');
  assert.deepEqual(s.launches()[0].argv, ['--model', 'large-v3-turbo', '--device', 'auto', ...HAAS_ARGS]);
  const st = s.m.getStatus();
  assert.deepEqual([st.device, st.computeType, st.engine], ['haas', null, 'haas']);
  assert.ok(s.logs.map(strip).includes('event=whisper-spawn model=large-v3-turbo device=auto asr=haas'));
  s.m.sendAudio(1, 0, SPEECH('EN:not english for haas'), 'en', ['zh']);
  s.m.sendAudio(1, 1, SILENCE());
  await until(() => s.results.length === 1, 'result');
  const r = s.results[0];
  assert.deepEqual([r.engine, r.language, r.languageProbability, r.hint, r.redetected], ['haas', 'ja', 1, null, false]);
  // 設定檔裡手寫的 localhost（繞過 config.js 的正規化，直接給管理器）：傳給 worker 前改寫
  const b = setup(t, { cfgPatch: { live: { asrEngine: 'haas', haasUrl: 'http://localhost:9000/', haasModel: 'my.model_1' } } });
  b.m.ensureStarted();
  await until(() => b.m.getStatus().state === 'ready', 'ready');
  assert.deepEqual(b.launches()[0].argv.slice(-6), ['--engine', 'haas', '--haas-url', 'http://127.0.0.1:9000', '--haas-model', 'my.model_1']);
});

test('Haas：位址或模型名不合規則（區網 IP、https、帶路徑、和伺服器同一個埠、模型名有空白）→ error HAAS_UNAVAILABLE、不啟動任何行程', async (t) => {
  const port = defaultConfig().port;
  for (const live of [
    { haasUrl: 'http://192.168.1.10:8080' }, { haasUrl: 'https://127.0.0.1:8080' }, { haasUrl: 'http://127.0.0.1:8080/v1' },
    { haasUrl: 'http://127.0.0.2:8080' }, { haasUrl: 'http://2130706433:8080' }, { haasUrl: 'http://user:pw@127.0.0.1:8080' },
    { haasUrl: `http://127.0.0.1:${port}` }, { haasModel: 'bad model' }, { haasModel: '' }, { haasUrl: null },
  ]) {
    const s = setup(t, { cfgPatch: { live: { asrEngine: 'haas', ...live } } });
    s.m.ensureStarted({ userInitiated: true });
    const st = s.m.getStatus();
    assert.deepEqual([st.state, st.errorCode, st.engine], ['error', 'HAAS_UNAVAILABLE', 'haas'], JSON.stringify(live));
    await sleep(40);
    assert.equal(s.launches().length, 0, JSON.stringify(live));
    assert.equal(s.children.size, 0);
    assert.ok(s.logs.some((l) => l.includes('event=haas-config-invalid')));
    assert.ok(!s.logs.some((l) => l.includes('192.168') || l.includes('user:pw')), 'log 不印位址');
  }
});

for (const [mode, code] of [['fatal-haas', 'HAAS_UNAVAILABLE'], ['fatal-haas-model', 'HAAS_MODEL_MISSING'], ['fatal-haas-warmup', 'HAAS_UNAVAILABLE']]) {
  test(`Haas fatal（${mode}）：停在 ${code}、不自動重啟、不改用 Whisper（沒有任何一次不帶 --engine haas 的啟動）；使用者再按開始且過了重試間隔才重試（還是 Haas）`, async (t) => {
    const s = setup(t, { cfgPatch: HAAS_CFG, env: { FAKE_WHISPER_MODE: mode } });
    s.m.ensureStarted({ userInitiated: true });
    await until(() => s.m.getStatus().state === 'error', 'error');
    assert.deepEqual([s.m.getStatus().errorCode, s.m.getStatus().engine, s.m.getStatus().device], [code, 'haas', null]);
    await sleep(150);
    assert.equal(s.launches().length, 1, '不自動重啟');
    s.m.ensureStarted();
    assert.equal(s.launches().length, 1, '非使用者觸發不重試');
    s.m.ensureStarted({ userInitiated: true });
    await until(() => s.launches().length === 2, '使用者觸發重試');
    await until(() => s.m.getStatus().state === 'error', 'error2');
    for (const l of s.launches()) assert.deepEqual(l.argv.slice(-6), HAAS_ARGS, '每次啟動都是 Haas');
    assert.ok(!s.logs.some((l) => l.includes('asr-fallback')));
    assert.ok(s.logs.some((l) => l.includes(`event=whisper-fatal code=${code}`)));
  });
}

test('Haas：ready 之後連續失敗（worker 送 fatal HAAS_UNAVAILABLE 後結束）→ 前兩段各回 item-error、第三段以 WHISPER_CRASHED 回報，狀態停在 error HAAS_UNAVAILABLE，不重啟', async (t) => {
  const s = setup(t, { cfgPatch: HAAS_CFG, env: { FAKE_WHISPER_MODE: 'haas-down' } });
  s.m.ensureStarted({ userInitiated: true });
  await until(() => s.m.getStatus().state === 'ready', 'ready');
  for (let i = 0; i < 3; i++) {
    s.m.sendAudio(1, i * 2, SPEECH(`S${i}`));
    s.m.sendAudio(1, i * 2 + 1, SILENCE());
    await until(() => s.itemErrors.length === i + 1, `item-error ${i}`);
  }
  await until(() => s.m.getStatus().state === 'error', 'error');
  assert.equal(s.m.getStatus().errorCode, 'HAAS_UNAVAILABLE');
  assert.deepEqual(s.itemErrors.map((e) => e.code), ['WHISPER_TRANSCRIBE_ERROR', 'WHISPER_TRANSCRIBE_ERROR', 'WHISPER_CRASHED']);
  assert.equal(s.results.length, 0);
  await sleep(120);
  assert.equal(s.launches().length, 1, '不自動重啟、也沒有改用 Whisper');
  assert.deepEqual(s.m.sendAudio(1, 9, SPEECH('X')), { accepted: false, dropped: false });
});

test('Haas：Whisper 模式的 worker 自稱 HAAS_* 的 fatal 不採信（歸 WHISPER_LOAD_FAILED）；自稱 engine:haas 的結果也不帶 engine', async (t) => {
  const s = setup(t, { env: { FAKE_WHISPER_MODE: 'fatal-haas' } });
  s.m.ensureStarted({ userInitiated: true });
  await until(() => s.m.getStatus().state === 'error', 'error');
  assert.equal(s.m.getStatus().errorCode, 'WHISPER_LOAD_FAILED');
  // 假 worker 以 --engine haas 的行為回結果，但管理器是用 Whisper 啟動它的（workerCommand 偷加參數）
  const b = setup(t, { workerCommand: () => ({ command: process.execPath, args: [FAKE, '--engine', 'haas'], checkExists: true }) });
  b.m.ensureStarted();
  await until(() => b.m.getStatus().state === 'ready', 'ready');
  assert.deepEqual([b.m.getStatus().device, b.m.getStatus().engine], [null, 'whisper'], 'Whisper 模式不接受 device:haas');
  b.m.sendAudio(1, 0, SPEECH('A'));
  b.m.sendAudio(1, 1, SILENCE());
  await until(() => b.results.length === 1, 'result');
  assert.equal('engine' in b.results[0], false);
});

test('Haas：改 asrEngine／haasUrl／haasModel 都會停掉 worker，下次用新設定啟動；從 HAAS 的錯誤狀態切回 Whisper 也能馬上重來', async (t) => {
  const s = setup(t);
  s.m.ensureStarted();
  await until(() => s.m.getStatus().state === 'ready', 'ready');
  const change = async (patch) => {
    const prev = s.cfg.current;
    s.cfg.current = deepMerge(prev, { live: patch });
    assert.equal(s.m.onConfigChange(prev, s.cfg.current), true, JSON.stringify(patch));
    assert.equal(s.m.getStatus().state, 'stopped');
    await until(() => s.children.size === 0, '舊 worker 結束');
    s.m.ensureStarted();
    await until(() => s.m.getStatus().state === 'ready', 'ready');
    return s.launches().at(-1).argv;
  };
  assert.deepEqual((await change({ asrEngine: 'haas' })).slice(-6), HAAS_ARGS);
  assert.deepEqual((await change({ haasUrl: 'http://127.0.0.1:8090' })).slice(-6), ['--engine', 'haas', '--haas-url', 'http://127.0.0.1:8090', '--haas-model', 'Haas-ja-v1.0']);
  assert.deepEqual((await change({ haasModel: 'Other-1' })).slice(-2), ['--haas-model', 'Other-1']);
  assert.deepEqual((await change({ asrEngine: 'whisper' })).slice(-4), ['--model', 'large-v3-turbo', '--device', 'auto']);
  assert.equal(s.m.getStatus().engine, 'whisper');
  assert.equal(s.launches().length, 5);
  // 錯誤狀態切回 Whisper
  const e = setup(t, { cfgPatch: HAAS_CFG, env: { FAKE_WHISPER_MODE: 'fatal-haas' } });
  e.m.ensureStarted({ userInitiated: true });
  await until(() => e.m.getStatus().state === 'error', 'error');
  const prev = e.cfg.current;
  e.cfg.current = deepMerge(prev, { live: { asrEngine: 'whisper' } });
  assert.equal(e.m.onConfigChange(prev, e.cfg.current), true);
  assert.deepEqual([e.m.getStatus().state, e.m.getStatus().errorCode], ['stopped', null]);
  e.m.ensureStarted();   // 不必 userInitiated、不必等重試間隔
  await until(() => e.launches().length === 2, '以 Whisper 啟動');
  assert.deepEqual(e.launches()[1].argv.slice(-4), ['--model', 'large-v3-turbo', '--device', 'auto']);
});

test('Haas：還沒 ready 就無聲結束不會把之後的啟動改成 --device cpu（Haas 不用顯示卡）', async (t) => {
  const s = setup(t, { cfgPatch: HAAS_CFG, env: { FAKE_WHISPER_MODE: 'exit-loading' }, limits: { maxCrashes: 2 } });
  s.m.ensureStarted();
  await until(() => s.launches().length === 2, '重啟一次');
  for (const l of s.launches()) assert.deepEqual(l.argv.slice(0, 4), ['--model', 'large-v3-turbo', '--device', 'auto']);
});
test('實例 marker：有給 childMarker 時命令列最後多帶 --imt-instance=<marker>；回空值 → 不啟動、error', async (t) => {
  const s = setup(t, { childMarker: () => 'imt-inst-0123456789ab' });
  s.m.ensureStarted();
  await until(() => s.m.getStatus().state === 'ready', 'ready');
  assert.deepEqual(s.launches()[0].argv.slice(-5), ['--model', 'large-v3-turbo', '--device', 'auto', '--imt-instance=imt-inst-0123456789ab']);
  // Haas 引擎也帶 marker，而且 marker 永遠在最後（清殘留靠它認行程）
  const h = setup(t, { cfgPatch: HAAS_CFG, childMarker: () => 'imt-inst-0123456789ab' });
  h.m.ensureStarted();
  await until(() => h.m.getStatus().state === 'ready', 'haas ready');
  assert.deepEqual(h.launches()[0].argv.slice(-7), [...HAAS_ARGS, '--imt-instance=imt-inst-0123456789ab']);
  const s2 = setup(t, { childMarker: () => null });
  s2.m.ensureStarted();
  await until(() => s2.m.getStatus().state === 'error', 'error');
  assert.equal(s2.launches().length, 0);
  assert.ok(s2.logs.some((l) => l.includes('event=whisper-no-instance')));
});
test('實例 marker 回空值：錯誤碼照舊是 WHISPER_LOAD_FAILED（舊腳本照它停），另帶 noInstance: true；之後有實例重新啟動 → 清掉；平時沒有這個鍵', async (t) => {
  let marker = null;
  const s = setup(t, { childMarker: () => marker, limits: { fatalRetryMs: 0 } });
  assert.ok(!('noInstance' in s.m.getStatus()), '平時沒有 noInstance');
  s.m.ensureStarted({ userInitiated: true });
  await until(() => s.m.getStatus().state === 'error', 'error');
  assert.deepEqual([s.m.getStatus().errorCode, s.m.getStatus().noInstance], ['WHISPER_LOAD_FAILED', true]);
  marker = 'imt-inst-0123456789ab';
  s.m.ensureStarted({ userInitiated: true });
  await until(() => s.m.getStatus().state === 'ready', 'ready');
  assert.ok(!('noInstance' in s.m.getStatus()), '重新啟動後清掉');
  assert.equal(s.launches().length, 1);
  // 一般的載入失敗（行程回報 fatal WHISPER_LOAD_FAILED）不帶 noInstance
  const f = setup(t, { env: { FAKE_WHISPER_MODE: 'fatal-load' }, childMarker: () => 'imt-inst-0123456789ab' });
  f.m.ensureStarted();
  await until(() => f.m.getStatus().state === 'error', 'fatal load');
  assert.equal(f.m.getStatus().errorCode, 'WHISPER_LOAD_FAILED');
  assert.ok(!('noInstance' in f.m.getStatus()), '一般載入失敗沒有 noInstance');
});

// ---- 暫定字幕（plans/imt-lite-live-interim.md 包 2、修訂 2 第 2、4 條）----
test('暫定字幕：sendAudio 帶 { interim: true } → 送給 worker 的那一行多 interim:true；不帶或 interim 不是 true → 沒有這個鍵（和以前逐字相同）', async (t) => {
  const s = setup(t);
  s.m.ensureStarted();
  await until(() => s.m.getStatus().state === 'ready', 'ready');
  s.m.sendAudio(1, 0, SPEECH('A'));
  s.m.sendAudio(1, 1, SPEECH('B'), undefined, undefined, { interim: false });
  s.m.sendAudio(1, 2, SPEECH('C'), undefined, undefined, { interim: 'yes' });
  s.m.sendAudio(1, 3, SPEECH('D'), undefined, undefined, { interim: true });
  await until(() => s.rows().filter((r) => r.kind === 'audio').length === 4, '四塊');
  assert.deepEqual(s.rows().filter((r) => r.kind === 'audio').map((r) => r.interim === true), [false, false, false, true]);
  assert.ok(s.rows().filter((r) => r.kind === 'audio').slice(0, 3).every((r) => !('interim' in r)));
});

test('暫定字幕：worker 的 interim 轉成 interim 事件（uttId、text、spawn、送出時間）；之後的 result 同一個 uttId、帶 spawn／waitedMs／送出時間；沒帶 interim 的會話照舊沒有暫定、result 的欄位不變', async (t) => {
  const s = setup(t);
  const interims = [];
  s.m.events.on('interim', (r) => interims.push(r));
  s.m.ensureStarted();
  await until(() => s.m.getStatus().state === 'ready', 'ready');
  s.m.sendAudio(1, 0, SPEECH('KYOU'), undefined, undefined, { interim: true });
  s.m.sendAudio(1, 1, SPEECH('II'), undefined, undefined, { interim: true });
  s.m.sendAudio(1, 2, SILENCE(), undefined, undefined, { interim: true });
  await until(() => s.results.length === 1, 'result');
  assert.ok(interims.length >= 1);
  const [a] = interims;
  assert.equal(a.session, 1);
  assert.ok(Number.isInteger(a.uttId) && a.uttId > 0);
  assert.equal(a.spawn, 1);
  assert.equal(a.text, 'KYOU');
  assert.ok(Number.isFinite(a.firstSentAt) && Number.isFinite(a.lastSentAt));
  const r = s.results[0];
  assert.deepEqual([r.uttId, r.spawn, r.waitedMs], [a.uttId, 1, 0]);
  assert.equal(r.firstSentAt, a.firstSentAt);
  assert.ok(r.lastSentAt >= r.firstSentAt);
  assert.equal(s.itemErrors.length, 0);
  // 沒帶 interim 的會話：沒有暫定事件，result 的欄位和以前一樣
  s.m.sendAudio(2, 0, SPEECH('X'));
  s.m.sendAudio(2, 1, SPEECH('Y'));
  s.m.sendAudio(2, 2, SILENCE());
  await until(() => s.results.length === 2, 'result 2');
  assert.equal(interims.filter((x) => x.session === 2).length, 0);
  assert.deepEqual(Object.keys(s.results[1]).sort(), ['audioMs', 'detectedLanguage', 'detectedProbability', 'hint', 'language', 'languageProbability', 'redetected', 'seq', 'session', 'text', 'whisperMs']);
});

test('暫定字幕（修訂 2 第 4 條）：暫定失敗（interim-done ok:false）→ 不發 item-error；之後超過單段時限都沒有任何辨識，worker 也不會被當成卡住殺掉', async (t) => {
  const s = setup(t, { env: { FAKE_WHISPER_INTERIM: 'fail' }, limits: { transcribeTimeoutMs: 200 } });
  s.m.ensureStarted();
  await until(() => s.m.getStatus().state === 'ready', 'ready');
  s.m.sendAudio(1, 0, SPEECH('A'), undefined, undefined, { interim: true });
  await until(() => s.rows().some((r) => r.kind === 'interim'), '暫定嘗試');
  await sleep(600);
  assert.equal(s.launches().length, 1, '沒有被殺掉重啟');
  assert.equal(s.m.getStatus().state, 'ready');
  assert.deepEqual(s.itemErrors, []);
  assert.ok(!s.logs.some((l) => l.includes('whisper-timeout')));
});

test('暫定字幕（修訂 2 第 4 條）：暫定卡住（沒有 interim-done）→ 照現有規則判定卡住、殺掉重啟，但不發定稿的 item-error；重啟後的事件 spawn 加一', async (t) => {
  const modeFile = path.join(fs.mkdtempSync(path.join(root, 'im-')), 'mode');
  fs.writeFileSync(modeFile, 'ok');
  const s = setup(t, { env: { FAKE_WHISPER_INTERIM: 'hang', FAKE_WHISPER_MODE_FILE: modeFile }, limits: { transcribeTimeoutMs: 200 } });
  const interims = [];
  s.m.events.on('interim', (r) => interims.push(r));
  s.m.ensureStarted();
  await until(() => s.m.getStatus().state === 'ready', 'ready');
  s.m.sendAudio(1, 0, SPEECH('A'), undefined, undefined, { interim: true });
  await until(() => s.logs.some((l) => l.includes('whisper-timeout')), '逾時');
  await until(() => s.launches().length === 2 && s.m.getStatus().state === 'ready', '重啟');
  assert.deepEqual(s.itemErrors, [], '暫定逾時不是定稿失敗');
  s.m.sendAudio(1, 1, SPEECH('B'));
  s.m.sendAudio(1, 2, SILENCE());
  await until(() => s.results.length === 1, 'result');
  assert.equal(s.results[0].text, 'B');
});

test('暫定字幕：暫定進行中 worker 崩潰 → 不發定稿的 item-error（照常自動重啟）；定稿進行中崩潰照舊發 WHISPER_CRASHED', async (t) => {
  const s = setup(t, { env: { FAKE_WHISPER_INTERIM: 'crash' } });
  s.m.ensureStarted();
  await until(() => s.m.getStatus().state === 'ready', 'ready');
  s.m.sendAudio(1, 0, SPEECH('A'), undefined, undefined, { interim: true });
  await until(() => s.launches().length === 2, '崩潰後重啟');
  await sleep(50);
  assert.deepEqual(s.itemErrors, []);
});

test('暫定字幕：result／error 帶 uttId 時才多帶 spawn（每次啟動 worker 加一）；interim-backoff 記一行 log（不含文字）', async (t) => {
  const s = setup(t, { env: { FAKE_WHISPER_UTT: '1', FAKE_WHISPER_MODE: 'error-transcribe' } });
  s.m.ensureStarted();
  await until(() => s.m.getStatus().state === 'ready', 'ready');
  s.m.sendAudio(1, 0, SPEECH('A'));
  s.m.sendAudio(1, 1, SILENCE());
  await until(() => s.itemErrors.length === 1, 'error');
  assert.equal(s.itemErrors[0].code, 'WHISPER_TRANSCRIBE_ERROR');
  assert.ok(Number.isInteger(s.itemErrors[0].uttId));
  assert.equal(s.itemErrors[0].spawn, 1);
  const src = fs.readFileSync(path.join(__dirname, '..', 'live-whisper.js'), 'utf8');
  assert.match(src, /event=interim-backoff/);
});

// ---- YouTube 一般影片（plans/imt-lite-vod-speech.md 包 2、修訂 1）：sendAudio 的 vod／seg、flush、span／settled／startSeq 的轉發 ----
const audioLines = (s) => s.raw().map((l) => JSON.parse(l)).filter((o) => o.type === 'audio');

test('一般影片：sendAudio 不帶選項 → 寫出的那一行和以前逐字相同（鍵與順序：type、session、seq、sentAt、pcmBase64）；{ vod: true, seg } 才多 vod:true、seg；不合法的 vod／seg 不寫', async (t) => {
  const s = setup(t);
  s.m.ensureStarted();
  await until(() => s.m.getStatus().state === 'ready', 'ready');
  const pcm = SPEECH('A');
  s.m.sendAudio(1, 0, pcm);
  s.m.sendAudio(1, 1, pcm, undefined, undefined, { interim: true });
  s.m.sendAudio(1, 2, pcm, undefined, undefined, { vod: true, seg: 3 });
  s.m.sendAudio(1, 3, pcm, undefined, undefined, { vod: true, seg: 3, interim: true });
  s.m.sendAudio(1, 4, pcm, undefined, undefined, { vod: 'yes', seg: -1 });
  s.m.sendAudio(1, 5, pcm, undefined, undefined, { vod: true, seg: 1.5 });
  await until(() => audioLines(s).length === 6, '六塊');
  const lines = s.raw().filter((l) => JSON.parse(l).type === 'audio');
  const a = JSON.parse(lines[0]);
  assert.equal(lines[0], JSON.stringify({ type: 'audio', session: 1, seq: 0, sentAt: a.sentAt, pcmBase64: pcm.toString('base64') }), '逐字相同');
  assert.deepEqual(audioLines(s).map((o) => Object.keys(o).filter((k) => !['type', 'session', 'seq', 'sentAt', 'pcmBase64'].includes(k))),
    [[], ['interim'], ['vod', 'seg'], ['interim', 'vod', 'seg'], [], ['vod']]);
  assert.deepEqual(audioLines(s).slice(2, 4).map((o) => [o.vod, o.seg]), [[true, 3], [true, 3]]);
});

test('一般影片：flush(session, seg) 寫出一行 {"type":"flush","session","seg"}、回 true；還沒啟動、seg 不合法 → 不寫、回 false', async (t) => {
  const s = setup(t);
  assert.equal(s.m.flush(1, 2), false, '還沒有行程');
  s.m.ensureStarted();
  await until(() => s.m.getStatus().state === 'ready', 'ready');
  assert.equal(s.m.flush(1, 2), true);
  assert.equal(s.m.flush(1, -1), false);
  assert.equal(s.m.flush(1, 'x'), false);
  await until(() => s.rows().some((r) => r.kind === 'flush'), 'flush');
  assert.deepEqual(s.raw().filter((l) => l.includes('"flush"')), ['{"type":"flush","session":1,"seg":2}']);
});

test('一般影片：result／item-error 帶驗證過的 span（四個非負整數；不合法就不帶）；settled 事件轉發位置；暫定帶 startSeq；flush 切出最後一句', async (t) => {
  const s = setup(t);
  const settled = [];
  const interims = [];
  s.m.events.on('settled', (e) => settled.push(e));
  s.m.events.on('interim', (e) => interims.push(e));
  s.m.ensureStarted();
  await until(() => s.m.getStatus().state === 'ready', 'ready');
  const o = { vod: true, seg: 1 };
  s.m.sendAudio(1, 0, SILENCE(), undefined, undefined, o);
  s.m.sendAudio(1, 1, SPEECH('A'), undefined, undefined, { ...o, interim: true });
  s.m.sendAudio(1, 2, SPEECH('B'), undefined, undefined, { ...o, interim: true });
  await until(() => interims.length >= 1, '暫定');
  assert.equal(interims[0].startSeq, 1);
  assert.ok(s.m.flush(1, 1));
  await until(() => s.results.length === 1, 'flush 切出');
  assert.deepEqual(s.results[0].span, { startSeq: 1, startMs: 0, endSeq: 2, endMs: 500 });
  assert.equal(s.results[0].text, 'AB');
  await until(() => settled.some((e) => e.pos.seq === 2 && e.pos.ms === 500), 'settled 推到最後一塊結尾');
  assert.deepEqual(settled[0], { session: 1, pos: { seq: 0, ms: 500 } });
  // 直播的會話：result 沒有 span（fake 只在 vod 會話帶）、沒有 settled
  const n = settled.length;
  s.m.sendAudio(2, 0, SPEECH('X'));
  s.m.sendAudio(2, 1, SILENCE());
  await until(() => s.results.length === 2, 'live result');
  assert.ok(!('span' in s.results[1]));
  assert.equal(settled.length, n);
});

test('一般影片：worker 的 span 不合法（負數）→ result 不帶 span；辨識錯誤的 item-error 帶 span', async (t) => {
  const bad = setup(t, { env: { FAKE_WHISPER_SPAN: 'bad' } });
  bad.m.ensureStarted();
  await until(() => bad.m.getStatus().state === 'ready', 'ready');
  bad.m.sendAudio(1, 0, SPEECH('A'));
  bad.m.sendAudio(1, 1, SILENCE());
  await until(() => bad.results.length === 1, 'result');
  assert.ok(!('span' in bad.results[0]));
  const er = setup(t, { env: { FAKE_WHISPER_SPAN: '1', FAKE_WHISPER_MODE: 'error-transcribe' } });
  er.m.ensureStarted();
  await until(() => er.m.getStatus().state === 'ready', 'ready');
  er.m.sendAudio(1, 4, SPEECH('A'));
  er.m.sendAudio(1, 5, SILENCE());
  await until(() => er.itemErrors.length === 1, 'error');
  assert.deepEqual(er.itemErrors[0].span, { startSeq: 4, startMs: 0, endSeq: 4, endMs: 500 });
});

test('一般影片：轉文字時崩潰 → 在途那段的 item-error 帶 transcribing 記下的 span', async (t) => {
  const s = setup(t, { env: { FAKE_WHISPER_SPAN: '1', FAKE_WHISPER_MODE: 'crash-transcribe' } });
  s.m.ensureStarted();
  await until(() => s.m.getStatus().state === 'ready', 'ready');
  s.m.sendAudio(1, 7, SPEECH('A'));
  s.m.sendAudio(1, 8, SILENCE());
  await until(() => s.itemErrors.length === 1, 'crash');
  assert.equal(s.itemErrors[0].code, 'WHISPER_CRASHED');
  assert.deepEqual(s.itemErrors[0].span, { startSeq: 7, startMs: 0, endSeq: 7, endMs: 500 });
});

// ---- 目標繁中（plans/yakuru-live-hant-retry.md）----
test('繁中重轉：sendAudio 帶 { hant: true } 才多 hant:true（排在 interim／vod／seg 之後）；不帶、false、不是 true → 沒有這個鍵（寫出的那一行逐字相同）', async (t) => {
  const s = setup(t);
  s.m.ensureStarted();
  await until(() => s.m.getStatus().state === 'ready', 'ready');
  const pcm = SPEECH('A');
  s.m.sendAudio(1, 0, pcm);
  s.m.sendAudio(1, 1, pcm, undefined, undefined, { hant: false });
  s.m.sendAudio(1, 2, pcm, undefined, undefined, { hant: 'yes' });
  s.m.sendAudio(1, 3, pcm, undefined, undefined, { hant: true });
  s.m.sendAudio(1, 4, pcm, 'zh', ['zh'], { interim: true, vod: true, seg: 2, hant: true });
  await until(() => audioLines(s).length === 5, '五塊');
  const lines = s.raw().filter((l) => JSON.parse(l).type === 'audio');
  for (const i of [0, 1, 2]) {
    const a = JSON.parse(lines[i]);
    assert.equal(lines[i], JSON.stringify({ type: 'audio', session: 1, seq: i, sentAt: a.sentAt, pcmBase64: pcm.toString('base64') }), `第 ${i} 塊逐字相同`);
  }
  assert.deepEqual(audioLines(s).map((o) => Object.keys(o).filter((k) => !['type', 'session', 'seq', 'sentAt', 'pcmBase64'].includes(k))),
    [[], [], [], ['hant'], ['language', 'languages', 'interim', 'vod', 'seg', 'hant']]);
  assert.equal(audioLines(s)[3].hant, true);
});

test('繁中重轉：worker 的 result／interim 帶 hantRetry（used／kept）→ 事件照轉；其他值不轉；沒帶時事件的鍵和以前一樣', async (t) => {
  const s = setup(t);
  const interims = [];
  s.m.events.on('interim', (r) => interims.push(r));
  s.m.ensureStarted();
  await until(() => s.m.getStatus().state === 'ready', 'ready');
  const send = (session, label, opts) => {
    s.m.sendAudio(session, 0, SPEECH(label), undefined, undefined, opts);
    s.m.sendAudio(session, 1, SPEECH(label), undefined, undefined, opts);
    s.m.sendAudio(session, 2, SILENCE(), undefined, undefined, opts);
  };
  send(1, 'HANS', { interim: true, hant: true });
  await until(() => s.results.length === 1, 'r1');
  send(2, 'HANSKEEP', { hant: true });
  await until(() => s.results.length === 2, 'r2');
  send(3, 'HANSBAD', { hant: true });
  await until(() => s.results.length === 3, 'r3');
  send(4, 'HANS', undefined);
  await until(() => s.results.length === 4, 'r4');
  assert.deepEqual(s.results.map((r) => r.hantRetry ?? null), ['used', 'kept', null, null]);
  assert.ok(!('hantRetry' in s.results[2]) && !('hantRetry' in s.results[3]), '不合法的值、沒帶 → 沒有這個鍵');
  assert.deepEqual(Object.keys(s.results[3]).sort(), ['audioMs', 'detectedLanguage', 'detectedProbability', 'hint', 'language', 'languageProbability', 'redetected', 'seq', 'session', 'text', 'whisperMs']);
  assert.ok(interims.length >= 1);
  assert.ok(interims.every((r) => r.hantRetry === 'used'), JSON.stringify(interims));
});
