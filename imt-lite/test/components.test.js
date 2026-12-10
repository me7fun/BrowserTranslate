'use strict';
// 可選元件（components.js，plans/imt-lite-dist-stage2.md 第 1 包）：清單驗證、狀態判斷、下載／解壓／pip／Python 安裝程式、
// 還原、交易紀錄與啟動時的復原、取消與安全點、維護鎖（含語音辨識／譯圖／本機翻譯的啟動路徑）、依賴、使用中、同時一個工作、關機。
// 全部用暫存資料夾＋假 HTTPS（本機 http 伺服器）＋假執行檔（test-fixtures/fake-component-tool.js）；不連外網、不碰真的 %LOCALAPPDATA%。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const C = require('../components');
const H = require('../test-fixtures/components-harness');
const { createWhisperManager } = require('../live-whisper');
const { createPlamoManager } = require('../live-plamo');
const { createPlamoHost } = require('../plamo-host');
const { createRenderer } = require('../image-render');
const { hasMarker } = require('../instance');
const { defaultConfig } = require('../config');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(cond, label, timeoutMs = 15000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    if (await cond()) return;
    if (Date.now() > end) throw new Error(`等待逾時：${label}`);
    await sleep(10);
  }
}

let fake;
let originalRoutes;
test.before(async () => { fake = await H.startFakeHttps(); H.serveManifest(fake, H.fullManifest()); originalRoutes = new Map(fake.routes); });
test.after(async () => { await fake.close(); });

// 一個測試用的環境：暫存根目錄＋可改的假執行檔設定
function setup(t, extra = {}, { manifest } = {}) {
  const env = H.makeRoot();
  t.after(() => fs.rmSync(env.dir, { recursive: true, force: true }));
  const ctl = { fail: new Set(), delay: {}, log: env.log };
  const maintenance = extra.maintenance || C.createMaintenance();
  const make = (more = {}) => C.createComponents(H.componentOptions(env, fake, ctl, {
    maintenance, ...(manifest ? { manifest } : {}), ...extra, ...more,
  }));
  return { env, ctl, maintenance, make };
}
async function statusOf(comp, id) { return (await comp.describe()).components.find((c) => c.id === id); }
async function run(comp, action, id) {
  const r = await comp.request(action, { id, confirm: true });
  await comp._jobPromise();
  return r;
}
async function expectHttp(promise, status, code) {
  await assert.rejects(promise, (e) => { assert.equal(e.status, status, e.message); assert.equal(e.code, code); return true; });
}
const P = (env, ...p) => path.join(env.root, ...p);
const statePath = (env) => P(env, 'components', 'state.json');
const jobPath = (env) => P(env, 'components', 'job.json');
const readState = (env) => JSON.parse(fs.readFileSync(statePath(env), 'utf8'));
const downloadsEmpty = (env) => { try { return fs.readdirSync(P(env, 'downloads')).length === 0; } catch { return true; } };
const CRASH = () => { throw C.CRASH; };

// ---------------------------------------------------------------------------
// 清單驗證
// ---------------------------------------------------------------------------

test('清單：repo 裡的 components-manifest.json 格式正確、全部 available:false（真實網址是 2c）', () => {
  const raw = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'components-manifest.json'), 'utf8'));
  const v = C.validateManifest(raw);
  assert.equal(v.ok, true, JSON.stringify(v.errors));
  for (const e of Object.values(v.manifest.components)) assert.equal(e.available, false);
});

test('清單：非 https、主機不在允許清單、雜湊格式錯、路徑含 ..／絕對路徑、未知欄位、不認得的代號一律拒絕', () => {
  const env = H.makeRoot();
  const readRequirements = (n) => fs.readFileSync(path.join(env.reqDir, n), 'utf8');
  const ok = C.validateManifest(H.fullManifest(), { readRequirements });
  assert.equal(ok.ok, true, JSON.stringify(ok.errors));
  assert.deepEqual(ok.requirements['image-render'].map((p) => p.name), ['numpy', 'opencv-python-headless', 'pillow']);
  const bad = (mutate, pathRe) => {
    const m = H.fullManifest();
    mutate(m);
    const v = C.validateManifest(m, { readRequirements });
    assert.equal(v.ok, false, `應該拒絕：${pathRe}`);
    assert.ok(v.errors.some((e) => pathRe.test(e.path)), `${pathRe} ${JSON.stringify(v.errors)}`);
  };
  bad((m) => { m.components['plamo-2b'].files[0].url = 'http://huggingface.co/p/2b.gguf'; }, /plamo-2b\.files\[0\]\.url/);
  bad((m) => { m.components['plamo-2b'].files[0].url = 'https://evil.example/p/2b.gguf'; }, /files\[0\]\.url/);
  bad((m) => { m.components['plamo-2b'].files[0].url = 'https://huggingface.co.evil.example/x'; }, /files\[0\]\.url/);
  bad((m) => { m.components['plamo-2b'].files[0].url = 'https://user:pw@huggingface.co/x'; }, /files\[0\]\.url/);
  bad((m) => { m.components['plamo-2b'].files[0].url = 'https://huggingface.co:8443/x'; }, /files\[0\]\.url/);
  bad((m) => { m.components['plamo-2b'].files[0].sha256 = 'abc'; }, /sha256/);
  bad((m) => { m.components['plamo-2b'].files[0].sha256 = 'g'.repeat(64); }, /sha256/);
  bad((m) => { m.components.asr.files[0].target = '../model.bin'; }, /asr\.files\[0\]\.target/);
  bad((m) => { m.components.asr.files[0].target = 'a/../../model.bin'; }, /target/);
  bad((m) => { m.components.asr.files[0].target = '/abs/model.bin'; }, /target/);
  bad((m) => { m.components.asr.files[0].target = 'C:/model.bin'; }, /target/);
  bad((m) => { m.components.asr.files[0].target = 'sub\\model.bin'; }, /target/);
  bad((m) => { m.components['plamo-2b'].files[0].name = '../x.gguf'; }, /name/);
  bad((m) => { m.extra = 1; }, /^extra$/);
  bad((m) => { m.components['plamo-2b'].mirror = 'https://x'; }, /plamo-2b\.mirror/);
  bad((m) => { m.components['plamo-2b'].files[0].path = 'x'; }, /files\[0\]\.path/);
  bad((m) => { m.components.whatever = { available: false }; }, /components\.whatever/);
  bad((m) => { m.schema = 2; }, /schema/);
  bad((m) => { delete m.components['image-render'].requirements; }, /image-render\.requirements/);
  bad((m) => { m.components['image-render'].requirements = 'requirements-none.txt'; }, /image-render\.requirements/);
  bad((m) => { m.components['image-render'].requirements = '../requirements-image.txt'; }, /requirements/);
  bad((m) => { m.components['python-env'].sourcePage = 'http://python.org'; }, /sourcePage/);
  fs.rmSync(env.dir, { recursive: true, force: true });
});

test('清單：允許的轉址主機（GitHub 的發佈檔主機、HF 的檔案主機）與拒絕的主機', () => {
  for (const u of ['https://github.com/a', 'https://objects.githubusercontent.com/a', 'https://cdn-lfs.hf.co/a', 'https://cas-bridge.xethub.hf.co/a',
    'https://cdn-lfs-us-1.huggingface.co/a', 'https://www.python.org/ftp/a']) assert.equal(C.downloadUrlOk(u), true, u);
  for (const u of ['http://github.com/a', 'https://evil.example/a', 'https://hf.co.evil.example/a', 'https://.hf.co/a', 'https://pypi.org/a',
    'ftp://github.com/a', 'not a url']) assert.equal(C.downloadUrlOk(u), false, u);
});

test('鎖定檔：名稱==版本＋sha256 雜湊（可續行）才收；選項、網址、缺雜湊、重複一律拒絕', () => {
  assert.equal(C.parseRequirements(H.REQS['requirements-image.txt']).ok, true);
  for (const bad of ['--index-url https://x\nnumpy==1 --hash=sha256:' + H.HASH, 'numpy==1', 'numpy>=1 --hash=sha256:' + H.HASH,
    '-e git+https://x', 'https://x/y.whl --hash=sha256:' + H.HASH, `numpy==1 --hash=sha256:${H.HASH}\nNumPy==1 --hash=sha256:${H.HASH}`, '']) {
    assert.equal(C.parseRequirements(bad).ok, false, bad);
  }
});

test('清單：兩個元件的鎖定檔把同一個套件釘在不同版本 → 拒絕（名稱照 pip 正規化比：大小寫、-／_／. 視為相同）；版本相同只是寫法不同 → 照收', async (t) => {
  const reqs = (asrText) => (n) => (n === 'requirements-asr.txt' ? asrText : H.REQS[n]);
  const conflicts = [
    `numpy==1.26.4 --hash=sha256:${H.HASH}\nfaster-whisper==1.1.0 --hash=sha256:${H.HASH}\n`,
    `NumPy==1.26.4 --hash=sha256:${H.HASH}\nfaster-whisper==1.1.0 --hash=sha256:${H.HASH}\n`,
    `opencv_python_headless==4.9.0.80 --hash=sha256:${H.HASH}\nfaster-whisper==1.1.0 --hash=sha256:${H.HASH}\n`,
    `Opencv.Python_Headless==4.9.0.80 --hash=sha256:${H.HASH}\nfaster-whisper==1.1.0 --hash=sha256:${H.HASH}\n`,
  ];
  for (const text of conflicts) {
    const v = C.validateManifest(H.fullManifest(), { readRequirements: reqs(text) });
    assert.equal(v.ok, false, `應該拒絕：${text.split('\n')[0]}`);
    assert.ok(v.errors.some((e) => /requirements/.test(e.path) && /版本/.test(e.message)), JSON.stringify(v.errors));
  }
  const same = `NumPy==2.1.0 --hash=sha256:${H.HASH}\nOpenCV_Python.Headless==4.10.0.84 --hash=sha256:${H.HASH}\nfaster-whisper==1.1.0 --hash=sha256:${H.HASH}\n`;
  const v = C.validateManifest(H.fullManifest(), { readRequirements: reqs(same) });
  assert.equal(v.ok, true, JSON.stringify(v.errors));

  // 走到建構：和其他清單錯誤同一條路（元件功能停用）
  const { env, make } = setup(t);
  fs.writeFileSync(path.join(env.reqDir, 'requirements-asr.txt'), conflicts[0]);
  const d = await make().describe();
  assert.equal(d.manifestError && d.manifestError.code, 'MANIFEST_INVALID');
  assert.deepEqual(d.components, []);
});

test('壓縮檔內容：絕對路徑、磁碟代號、.. 都算逃逸', () => {
  for (const e of ['../x', 'a/../../x', '/etc/x', '\\x', 'C:\\x', 'C:x', 'a\\..\\b']) assert.equal(C.badArchiveEntry(e), true, e);
  for (const e of ['llama-server.exe', 'bin/ggml.dll', 'licenses/', 'a..b/c']) assert.equal(C.badArchiveEntry(e), false, e);
});

test('清單驗不過：元件功能停用（describe 回 manifestError、沒有元件列），安裝請求 503 COMPONENTS_DISABLED', async (t) => {
  const m = H.fullManifest();
  m.components['plamo-2b'].files[0].url = 'http://huggingface.co/x';
  const { make } = setup(t, {}, { manifest: m });
  const comp = make();
  await comp.start();
  const d = await comp.describe();
  assert.equal(d.manifestError.code, 'MANIFEST_INVALID');
  assert.deepEqual(d.components, []);
  assert.equal(typeof d.env.node, 'string');
  await expectHttp(comp.request('install', { id: 'plamo-2b', confirm: true }), 503, 'COMPONENTS_DISABLED');
});

// ---------------------------------------------------------------------------
// 狀態判斷
// ---------------------------------------------------------------------------

test('狀態：空的根目錄 → missing／依賴不在 blocked；清單 available:false → unavailable；回應欄位齊全', async (t) => {
  const { make } = setup(t);
  const comp = make();
  await comp.start();
  const d = await comp.describe();
  const by = Object.fromEntries(d.components.map((c) => [c.id, c]));
  assert.equal(by['python-env'].status, 'missing');
  assert.equal(by['image-render'].status, 'blocked');
  assert.deepEqual(by['image-render'].blockers, ['NEEDS_PYTHON_ENV']);
  assert.deepEqual(by['plamo-2b'].blockers, ['NEEDS_LLAMA_SERVER']);
  assert.deepEqual(by['plamo-8b'].blockers, ['NEEDS_LLAMA_SERVER', 'LOW_VRAM']); // 清單 minVramMb 16000 > 12000
  assert.equal(by['python-env'].actions.install, true);
  assert.equal(by['image-render'].actions.install, false);
  for (const k of ['id', 'status', 'version', 'downloadSize', 'installedSize', 'sourcePage', 'licensePage', 'features', 'deps', 'blockers', 'warnings', 'errorCode', 'effective', 'actions', 'job']) {
    assert.ok(k in by.asr, k);
  }
  assert.equal(by.asr.downloadSize, 500 + H.FILES.modelBin.length + H.FILES.modelConfig.length);
  assert.deepEqual(by.asr.features, ['live']);
  assert.deepEqual(d.env.gpu, { name: 'NVIDIA Test GPU', vramMb: 12000 });
  assert.equal(d.job, null);

  const { make: make2 } = setup(t, {}, { manifest: JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'components-manifest.json'), 'utf8')) });
  const comp2 = make2();
  const d2 = await comp2.describe();
  assert.ok(d2.components.every((c) => c.status === 'unavailable' && !c.actions.install), JSON.stringify(d2.components.map((c) => c.status)));
  await expectHttp(comp2.request('install', { id: 'python-env', confirm: true }), 409, 'COMPONENT_UNAVAILABLE');
});

test('狀態：沒有 NVIDIA 顯示卡 → llama-server／PLaMo blocked NO_NVIDIA_GPU，語音辨識只提示；磁碟不夠 → LOW_DISK', async (t) => {
  const { make } = setup(t, { execGpu: async () => null, diskFree: () => 100 });
  const comp = make();
  const by = Object.fromEntries((await comp.describe()).components.map((c) => [c.id, c]));
  assert.ok(by['llama-server'].blockers.includes('NO_NVIDIA_GPU'));
  assert.ok(by['llama-server'].blockers.includes('LOW_DISK'));
  assert.equal(by['llama-server'].status, 'blocked');
  assert.deepEqual(by.asr.warnings, ['NO_NVIDIA_GPU']);
  assert.ok(!by.asr.blockers.includes('NO_NVIDIA_GPU'));
  assert.ok(by['python-env'].blockers.includes('LOW_DISK'));
  await expectHttp(comp.request('install', { id: 'llama-server', confirm: true }), 409, 'COMPONENT_BLOCKED');
});

test('狀態：手動裝的 venv（不是這裡裝的）→ python-env external；套件齊全 → external，缺套件 → blocked EXTERNAL_ENV，不往裡面裝', async (t) => {
  const { env, make, ctl } = setup(t);
  H.makeVenv(env.root, { numpy: '1', 'opencv-python-headless': '1', pillow: '1' });
  const comp = make();
  const by = Object.fromEntries((await comp.describe()).components.map((c) => [c.id, c]));
  assert.equal(by['python-env'].status, 'external');
  assert.equal(by['python-env'].actions.remove, false);
  assert.equal(by['python-env'].actions.install, false);
  assert.equal(by['image-render'].status, 'external');
  assert.equal(by.asr.status, 'blocked');
  assert.deepEqual(by.asr.blockers, ['EXTERNAL_ENV']);
  await expectHttp(comp.request('install', { id: 'asr', confirm: true }), 409, 'COMPONENT_BLOCKED');
  await expectHttp(comp.request('remove', { id: 'python-env', confirm: true }), 409, 'COMPONENT_EXTERNAL');
  await expectHttp(comp.request('remove', { id: 'image-render', confirm: true }), 409, 'COMPONENT_EXTERNAL');
  assert.ok(!H.toolLog(ctl).some((l) => l.tool.startsWith('pip-install') || l.tool === 'pip-download'), '沒有對別人的 venv 跑 pip install／download');
  assert.ok(!fs.existsSync(jobPath(env)));

  // 套件齊、HF 快取裡有模型 → 語音辨識也是 external（這台電腦的現況）
  H.makeVenv(env.root, { numpy: '1', 'faster-whisper': '1' });
  fs.mkdirSync(path.join(env.hf, 'models--mobiuslabsgmbh--faster-whisper-large-v3-turbo', 'snapshots', 'abc'), { recursive: true });
  fs.writeFileSync(path.join(env.hf, 'models--mobiuslabsgmbh--faster-whisper-large-v3-turbo', 'snapshots', 'abc', 'model.bin'), 'm');
  const comp2 = make();
  assert.equal((await statusOf(comp2, 'asr')).status, 'external');
});

test('狀態：手動放的 llama-server 與 PLaMo 模型 → external（不給移除）；python\\ 被別的東西占著 → blocked TARGET_EXISTS', async (t) => {
  const { env, make } = setup(t);
  fs.mkdirSync(P(env, 'plamo', 'llama'), { recursive: true });
  fs.writeFileSync(P(env, 'plamo', 'llama', 'llama-server.exe'), 'x');
  fs.mkdirSync(P(env, 'plamo', 'models'), { recursive: true });
  fs.writeFileSync(P(env, 'plamo', 'models', 'plamo-3-translate-8b-Q4_K_M.gguf'), 'x');
  fs.mkdirSync(P(env, 'python'), { recursive: true });
  const comp = make();
  const by = Object.fromEntries((await comp.describe()).components.map((c) => [c.id, c]));
  assert.equal(by['llama-server'].status, 'external');
  assert.equal(by['plamo-8b'].status, 'external');
  assert.equal(by['plamo-2b'].status, 'missing', 'llama-server 是手動放的也可以裝模型檔');
  assert.equal(by['python-env'].status, 'blocked');
  assert.deepEqual(by['python-env'].blockers, ['TARGET_EXISTS']);
  await expectHttp(comp.request('remove', { id: 'llama-server', confirm: true }), 409, 'COMPONENT_EXTERNAL');
});

test('effective：設定檔的自訂路徑有效／失效時分開回報（不回路徑）；譯圖一律受管位置', async (t) => {
  const env0 = H.makeRoot();
  t.after(() => fs.rmSync(env0.dir, { recursive: true, force: true }));
  const real = path.join(env0.dir, 'custom-python.exe');
  fs.writeFileSync(real, 'x');
  let cfg = defaultConfig();
  const { make } = setup(t, { getConfig: () => cfg });
  const comp = make();
  let by = Object.fromEntries((await comp.describe()).components.map((c) => [c.id, c]));
  assert.deepEqual(by['python-env'].effective, { using: 'managed' });
  cfg = { ...cfg, live: { ...cfg.live, pythonPath: real, plamoModelPath: path.join(env0.dir, 'nope.gguf') } };
  by = Object.fromEntries((await comp.describe()).components.map((c) => [c.id, c]));
  assert.deepEqual(by['python-env'].effective, { using: 'custom', customFound: true });
  assert.deepEqual(by.asr.effective, { using: 'custom', customFound: true });
  assert.deepEqual(by['image-render'].effective, { using: 'managed' });
  assert.deepEqual(by['plamo-2b'].effective, { using: 'custom', customFound: false });
  assert.deepEqual(by['llama-server'].effective, { using: 'managed' });
  cfg = { ...cfg, live: { ...cfg.live, pythonPath: path.join(env0.dir, 'missing.exe') } };
  by = Object.fromEntries((await comp.describe()).components.map((c) => [c.id, c]));
  assert.deepEqual(by.asr.effective, { using: 'custom', customFound: false });
  assert.ok(!JSON.stringify(by).includes(env0.dir), '回應裡沒有路徑');
});

// ---------------------------------------------------------------------------
// 安裝與移除（整條）
// ---------------------------------------------------------------------------

test('安裝與移除：Python 環境 → 譯圖套件 → 語音辨識；移除語音辨識後譯圖仍可用；套件歸屬、pip 參數、交易紀錄與暫存都收乾淨', async (t) => {
  const { env, make, ctl, maintenance } = setup(t, { childMarker: () => 'imt-inst-0123456789ab' });
  const comp = make();
  await comp.start();
  await run(comp, 'install', 'python-env');
  let s = await statusOf(comp, 'python-env');
  assert.equal(s.status, 'installed', JSON.stringify(s));
  assert.ok(fs.existsSync(P(env, 'pkg', 'python-3.13.1-amd64.exe')), '安裝程式留在 pkg\\ 供之後 /uninstall');
  assert.match(fs.readFileSync(P(env, 'whisper-venv', 'pyvenv.cfg'), 'utf8'), /home = .*[\\/]python/);
  const inst = H.toolLog(ctl).find((l) => l.tool === 'installer');
  for (const a of ['/quiet', 'InstallAllUsers=0', 'PrependPath=0', 'Include_launcher=0', 'Include_tcltk=0', 'Include_doc=0', 'Include_test=0']) assert.ok(inst.args.includes(a), a);
  assert.ok(inst.args.includes(`TargetDir=${P(env, 'python')}`));

  await run(comp, 'install', 'image-render');
  assert.equal((await statusOf(comp, 'image-render')).status, 'installed');
  await run(comp, 'install', 'asr');
  s = await statusOf(comp, 'asr');
  assert.equal(s.status, 'installed', JSON.stringify(s));
  const st = readState(env);
  assert.deepEqual(st.components['image-render'].packages.map((p) => p.name), ['numpy', 'opencv-python-headless', 'pillow']);
  assert.deepEqual(st.components.asr.packages.map((p) => p.name), ['faster-whisper', 'ctranslate2'], '已經有的 numpy 不記在語音辨識名下');
  const model = JSON.parse(fs.readFileSync(P(env, 'models', 'whisper', 'large-v3-turbo', 'installed.json'), 'utf8'));
  assert.equal(model.model, 'large-v3-turbo');
  assert.equal(fs.readFileSync(P(env, 'models', 'whisper', 'large-v3-turbo', 'model.bin'), 'utf8'), 'MODEL-BINARY');

  // pip：-I、-X imt_instance=<marker>、--isolated；下載與安裝分兩步
  const pips = H.toolLog(ctl).filter((l) => l.tool.startsWith('pip-'));
  for (const l of pips) {
    assert.equal(l.args[0], '-I');
    assert.deepEqual(l.args.slice(1, 3), ['-X', 'imt_instance=imt-inst-0123456789ab']);
    assert.ok(l.args.includes('--isolated'));
    assert.ok(hasMarker([process.execPath, ...l.args].map((a) => `"${a}"`).join(' '), 'imt-inst-0123456789ab'), 'instance.js 的殘留清理認得 pip');
  }
  const dl = pips.find((l) => l.tool === 'pip-download');
  for (const a of ['--require-hashes', '--only-binary=:all:', '--no-deps']) assert.ok(dl.args.includes(a), a);
  const ins = pips.find((l) => l.tool === 'pip-install');
  for (const a of ['--no-index', '--require-hashes', '--no-deps', '--find-links']) assert.ok(ins.args.includes(a), a);

  await run(comp, 'remove', 'asr');
  assert.equal((await statusOf(comp, 'asr')).status, 'missing');
  const site = H.readSite(env.root);
  assert.ok(site.numpy && site['opencv-python-headless'] && site.pillow, '譯圖的套件還在');
  assert.ok(!site['faster-whisper'] && !site.ctranslate2);
  assert.ok(!fs.existsSync(P(env, 'models', 'whisper', 'large-v3-turbo')));
  assert.equal((await statusOf(comp, 'image-render')).status, 'installed', '移除語音辨識後譯圖仍可用');

  await expectHttp(comp.request('remove', { id: 'python-env', confirm: true }), 409, 'COMPONENT_HAS_DEPENDENTS');
  await run(comp, 'remove', 'image-render');
  await run(comp, 'remove', 'python-env');
  assert.equal((await statusOf(comp, 'python-env')).status, 'missing');
  assert.ok(H.toolLog(ctl).some((l) => l.tool === 'uninstall'), '用留著的安裝程式 /uninstall');
  assert.ok(!fs.existsSync(P(env, 'whisper-venv')) && !fs.existsSync(P(env, 'python')) && !fs.existsSync(P(env, 'pkg', 'python-3.13.1-amd64.exe')));
  assert.ok(!fs.existsSync(jobPath(env)));
  assert.ok(downloadsEmpty(env));
  assert.deepEqual(maintenance.held(), []);
  assert.deepEqual(readState(env).components, {});
});

test('安裝與移除：llama-server（兩個 zip 解到同一個資料夾）＋PLaMo 2B；被依賴不能移除', async (t) => {
  const { env, make } = setup(t);
  const comp = make();
  await expectHttp(comp.request('install', { id: 'plamo-2b', confirm: true }), 409, 'COMPONENT_BLOCKED');
  await run(comp, 'install', 'llama-server');
  assert.equal((await statusOf(comp, 'llama-server')).status, 'installed');
  assert.ok(fs.existsSync(P(env, 'plamo', 'llama', 'llama-server.exe')) && fs.existsSync(P(env, 'plamo', 'llama', 'cudart64_12.dll')));
  assert.ok(!fs.existsSync(P(env, 'plamo', 'llama.new')) && !fs.existsSync(P(env, 'plamo', 'llama.old')));
  await run(comp, 'install', 'plamo-2b');
  assert.equal((await statusOf(comp, 'plamo-2b')).status, 'installed');
  assert.equal(fs.readFileSync(P(env, 'plamo', 'models', 'plamo-3-translate-2b-Q4_K_M.gguf'), 'utf8'), 'GGUF-2B-MODEL');
  await expectHttp(comp.request('remove', { id: 'llama-server', confirm: true }), 409, 'COMPONENT_HAS_DEPENDENTS');
  await expectHttp(comp.request('install', { id: 'plamo-2b', confirm: true }), 409, 'COMPONENT_ALREADY_PRESENT');
  await run(comp, 'remove', 'plamo-2b');
  await run(comp, 'remove', 'llama-server');
  assert.ok(!fs.existsSync(P(env, 'plamo', 'llama')));
  assert.ok(downloadsEmpty(env));
});

// ---------------------------------------------------------------------------
// 下載
// ---------------------------------------------------------------------------

// 換掉幾條路由；測試結束時一律還原成開頭的樣子（同一條換了好幾次也一樣）
function withRoutes(t, entries) {
  for (const [k, v] of entries) fake.routes.set(k, v);
  t.after(() => {
    for (const [k] of entries) { if (originalRoutes.has(k)) fake.routes.set(k, originalRoutes.get(k)); else fake.routes.delete(k); }
  });
}

test('下載：雜湊不符 → 刪檔、COMPONENT_HASH_MISMATCH；大小不符（標頭或實際內容）同樣拒絕；什麼都沒放上去', async (t) => {
  const { env, make } = setup(t);
  const comp = make();
  await run(comp, 'install', 'llama-server');
  withRoutes(t, [['huggingface.co/p/2b.gguf', { body: Buffer.from('GGUF-2B-MODEX') }]]); // 一樣長、內容不同
  await run(comp, 'install', 'plamo-2b');
  let s = await statusOf(comp, 'plamo-2b');
  assert.equal(s.status, 'failed');
  assert.equal(s.errorCode, 'COMPONENT_HASH_MISMATCH');
  assert.ok(downloadsEmpty(env), '沒有殘檔');
  assert.ok(!fs.existsSync(P(env, 'plamo', 'models', 'plamo-3-translate-2b-Q4_K_M.gguf')));
  assert.equal(s.actions.install, true, '可以再試一次');

  withRoutes(t, [['huggingface.co/p/2b.gguf', { body: Buffer.from('GGUF-2B-MODEL-TOO-LONG') }]]);
  await run(comp, 'install', 'plamo-2b');
  assert.equal((await statusOf(comp, 'plamo-2b')).errorCode, 'COMPONENT_HASH_MISMATCH');
  withRoutes(t, [['huggingface.co/p/2b.gguf', { body: Buffer.from('GGUF-2B-MODEL-TOO-LONG'), noLength: true }]]);
  await run(comp, 'install', 'plamo-2b');
  s = await statusOf(comp, 'plamo-2b');
  assert.equal(s.errorCode, 'COMPONENT_HASH_MISMATCH');
  assert.ok(downloadsEmpty(env));
  assert.ok(!fs.existsSync(jobPath(env)));
});

test('下載：轉址到允許的檔案主機照常；轉到不在允許清單的主機 → COMPONENT_REDIRECT_BLOCKED，不連過去', async (t) => {
  const { env, make } = setup(t);
  const comp = make();
  await run(comp, 'install', 'llama-server');
  withRoutes(t, [
    ['huggingface.co/p/2b.gguf', { redirect: 'https://cdn-lfs.hf.co/blob/2b' }],
    ['cdn-lfs.hf.co/blob/2b', { body: H.FILES.plamo2b }],
  ]);
  await run(comp, 'install', 'plamo-2b');
  assert.equal((await statusOf(comp, 'plamo-2b')).status, 'installed');
  await run(comp, 'remove', 'plamo-2b');
  const before = fake.hits.length;
  withRoutes(t, [['huggingface.co/p/2b.gguf', { redirect: 'https://evil.example/blob/2b' }]]);
  await run(comp, 'install', 'plamo-2b');
  assert.equal((await statusOf(comp, 'plamo-2b')).errorCode, 'COMPONENT_REDIRECT_BLOCKED');
  assert.ok(!fake.hits.slice(before).some((h) => h.startsWith('evil.example')));
  withRoutes(t, [['huggingface.co/p/2b.gguf', { redirect: 'http://cdn-lfs.hf.co/blob/2b' }]]);
  await run(comp, 'install', 'plamo-2b');
  assert.equal((await statusOf(comp, 'plamo-2b')).errorCode, 'COMPONENT_REDIRECT_BLOCKED', '轉到 http 也拒絕');
  assert.ok(downloadsEmpty(env));
});

test('下載：取消（可取消的階段立刻停）→ 沒有 .part 殘檔、回到 missing、不算失敗', async (t) => {
  const { env, make, maintenance } = setup(t);
  const comp = make();
  await run(comp, 'install', 'llama-server');
  withRoutes(t, [['huggingface.co/p/2b.gguf', { hang: true, body: H.FILES.plamo2b }]]);
  await comp.request('install', { id: 'plamo-2b', confirm: true });
  await until(() => fs.existsSync(P(env, 'downloads')) && fs.readdirSync(P(env, 'downloads')).some((n) => n.endsWith('.part')), '.part 出現');
  const d = await comp.describe();
  assert.equal(d.job.phase, 'download');
  assert.equal(d.job.cancellable, true);
  assert.ok(d.job.progress && d.job.progress.total === H.FILES.plamo2b.length);
  assert.equal((await statusOf(comp, 'plamo-2b')).status, 'installing');
  const r = await comp.request('cancel', { id: 'plamo-2b' });
  assert.deepEqual(r, { ok: true, id: 'plamo-2b', cancelRequested: true, deferred: false });
  await comp._jobPromise();
  const s = await statusOf(comp, 'plamo-2b');
  assert.equal(s.status, 'missing');
  assert.equal(s.errorCode, null);
  assert.ok(downloadsEmpty(env));
  assert.ok(!fs.existsSync(jobPath(env)));
  assert.deepEqual(maintenance.held(), []);
});

// ---------------------------------------------------------------------------
// 解壓
// ---------------------------------------------------------------------------

test('解壓：壓縮檔裡有 .. 或絕對路徑 → COMPONENT_BAD_ARCHIVE，什麼都不解、舊資料夾不動', async (t) => {
  const { env, make } = setup(t);
  for (const evil of ['../escape.txt', 'C:/escape.txt', '/abs.txt']) {
    const zip = Buffer.from(JSON.stringify({ fakezip: true, entries: { 'llama-server.exe': 'x', [evil]: 'pwn' } }));
    const m = H.fullManifest();
    m.components['llama-server'].files[0] = H.fileEntry('github.com', '/evil.zip', zip, 'llama-bin.zip');
    withRoutes(t, [['github.com/evil.zip', { body: zip }]]);
    const comp2 = make({ manifest: m });
    await run(comp2, 'install', 'llama-server');
    const s = await statusOf(comp2, 'llama-server');
    assert.equal(s.errorCode, 'COMPONENT_BAD_ARCHIVE', evil);
    assert.ok(!fs.existsSync(P(env, 'plamo', 'llama')) && !fs.existsSync(P(env, 'plamo', 'llama.new')));
    assert.ok(!fs.existsSync(path.join(env.root, 'plamo', 'escape.txt')) && !fs.existsSync(path.join(env.root, 'escape.txt')));
  }
  // 修復（有紀錄、資料夾在但壞了）時解壓失敗：原本的資料夾一個檔都不少
  fs.mkdirSync(P(env, 'components'), { recursive: true });
  fs.writeFileSync(statePath(env), JSON.stringify({ v: 1, components: { 'llama-server': { version: 'b0' } } }));
  fs.mkdirSync(P(env, 'plamo', 'llama'), { recursive: true });
  fs.writeFileSync(P(env, 'plamo', 'llama', 'keep.txt'), 'old');
  const comp3 = make({ spawn: H.fakeSpawn({ fail: new Set(['tar-extract']), delay: {}, log: env.log }) });
  assert.equal((await statusOf(comp3, 'llama-server')).status, 'failed');
  await run(comp3, 'install', 'llama-server');
  assert.equal((await statusOf(comp3, 'llama-server')).errorCode, 'COMPONENT_EXTRACT_FAILED');
  assert.equal(fs.readFileSync(P(env, 'plamo', 'llama', 'keep.txt'), 'utf8'), 'old');
  assert.ok(!fs.existsSync(P(env, 'plamo', 'llama.new')) && !fs.existsSync(P(env, 'plamo', 'llama.old')));
});

// ---------------------------------------------------------------------------
// pip
// ---------------------------------------------------------------------------

async function withPython(t, extra) {
  const s = setup(t, extra);
  const comp = s.make();
  await run(comp, 'install', 'python-env');
  assert.equal((await statusOf(comp, 'python-env')).status, 'installed');
  return { ...s, comp };
}

test('pip：下載失敗 → 環境完全不動；安裝失敗 → 只解除安裝這次新增的套件；自檢失敗 → 還原', async (t) => {
  const { env, ctl, comp } = await withPython(t);
  await run(comp, 'install', 'image-render');
  const before = H.readSite(env.root);

  ctl.fail.add('pip-download');
  await run(comp, 'install', 'asr');
  ctl.fail.delete('pip-download');
  let s = await statusOf(comp, 'asr');
  assert.equal(s.errorCode, 'COMPONENT_PIP_FAILED');
  assert.deepEqual(H.readSite(env.root), before, '下載失敗不動環境');
  assert.ok(downloadsEmpty(env), '模型檔與 wheel 暫存都刪了');

  ctl.fail.add('pip-install'); // 先裝一個新套件（faster-whisper）再失敗
  await run(comp, 'install', 'asr');
  ctl.fail.delete('pip-install');
  s = await statusOf(comp, 'asr');
  assert.equal(s.status, 'failed');
  assert.equal(s.errorCode, 'COMPONENT_PIP_FAILED');
  assert.deepEqual(H.readSite(env.root), before, '只拿掉這次新增的；原本就有的 numpy 不動');
  assert.ok(!fs.existsSync(P(env, 'models', 'whisper', 'large-v3-turbo')));

  ctl.fail.add('selftest');
  await run(comp, 'install', 'asr');
  ctl.fail.delete('selftest');
  assert.equal((await statusOf(comp, 'asr')).errorCode, 'COMPONENT_SELFTEST_FAILED');
  assert.deepEqual(H.readSite(env.root), before);
  assert.ok(!fs.existsSync(P(env, 'models', 'whisper', 'large-v3-turbo')) && !fs.existsSync(P(env, 'models', 'whisper', 'large-v3-turbo.old')));
  assert.equal((await statusOf(comp, 'image-render')).status, 'installed');
  assert.ok(!fs.existsSync(jobPath(env)));
});

test('pip：移除時不動記在別的元件名下、或其他已安裝元件鎖定檔裡有的套件', async (t) => {
  const { env, comp } = await withPython(t);
  await run(comp, 'install', 'asr'); // 先裝：numpy 記在語音辨識名下
  await run(comp, 'install', 'image-render');
  assert.deepEqual(readState(env).components.asr.packages.map((p) => p.name), ['numpy', 'faster-whisper', 'ctranslate2']);
  assert.deepEqual(readState(env).components['image-render'].packages.map((p) => p.name), ['opencv-python-headless', 'pillow']);
  await run(comp, 'remove', 'asr');
  const site = H.readSite(env.root);
  assert.ok(site.numpy, '譯圖的鎖定檔裡有 numpy：不移除');
  assert.ok(!site['faster-whisper']);
  assert.equal((await statusOf(comp, 'image-render')).status, 'installed');
});

// 這次安裝有沒有動到環境：沒有下載、沒有 pip download／install／uninstall
function assertUntouched(ctl, logFrom, hitsFrom, label) {
  const tools = H.toolLog(ctl).slice(logFrom).map((l) => l.tool);
  assert.ok(!tools.some((x) => x === 'pip-download' || x === 'pip-install' || x === 'pip-uninstall'), `${label}：沒有跑 pip download／install／uninstall ${JSON.stringify(tools)}`);
  assert.deepEqual(fake.hits.slice(hitsFrom), [], `${label}：沒有下載任何檔`);
}

test('pip：venv 裡已有同名套件的另一個版本（安裝前就在；名稱大小寫／底線不同也算）→ 動手前 COMPONENT_PIN_CONFLICT，環境完全不動', async (t) => {
  const { env, ctl, comp } = await withPython(t);
  for (const extra of [{ Pillow: '10.4.0' }, { opencv_python_headless: '4.9.0.80' }, { NumPy: '1.26.4' }]) {
    H.makeVenv(env.root, extra); // 保留 venv 的 python.exe，只換套件清單
    const before = H.readSite(env.root);
    const logFrom = H.toolLog(ctl).length;
    const hitsFrom = fake.hits.length;
    await run(comp, 'install', 'image-render');
    const s = await statusOf(comp, 'image-render');
    assert.equal(s.errorCode, 'COMPONENT_PIN_CONFLICT', `${JSON.stringify(extra)}：${JSON.stringify(s)}`);
    assert.equal(s.status, 'failed');
    assert.deepEqual(H.readSite(env.root), before, `${JSON.stringify(extra)}：套件清單與版本和安裝前完全一樣`);
    assertUntouched(ctl, logFrom, hitsFrom, JSON.stringify(extra));
    assert.ok(!fs.existsSync(jobPath(env)), '沒有殘留的交易紀錄');
    assert.ok(downloadsEmpty(env), '沒有殘留的暫存');
    assert.ok(!readState(env).components['image-render']);
  }
});

test('pip：另一個元件名下的套件版本和這個元件的鎖定檔不同（新版清單）→ 動手前 COMPONENT_PIN_CONFLICT；另一個元件不受影響', async (t) => {
  const { env, ctl, comp, make } = await withPython(t);
  await run(comp, 'install', 'image-render'); // numpy 2.1.0 記在譯圖名下
  assert.equal(H.readSite(env.root).numpy, '2.1.0');
  // 新版的清單：兩份鎖定檔一致地把 numpy 升到 2.2.0（清單本身驗得過），但 venv 裡是譯圖裝的 2.1.0
  fs.writeFileSync(path.join(env.reqDir, 'requirements-image.txt'), H.REQS['requirements-image.txt'].replace('numpy==2.1.0', 'numpy==2.2.0'));
  fs.writeFileSync(path.join(env.reqDir, 'requirements-asr.txt'), H.REQS['requirements-asr.txt'].replace('numpy==2.1.0', 'numpy==2.2.0'));
  const comp2 = make();
  assert.equal((await comp2.describe()).manifestError, null);
  const before = H.readSite(env.root);
  const stBefore = readState(env);
  const logFrom = H.toolLog(ctl).length;
  const hitsFrom = fake.hits.length;
  await run(comp2, 'install', 'asr');
  const s = await statusOf(comp2, 'asr');
  assert.equal(s.errorCode, 'COMPONENT_PIN_CONFLICT', JSON.stringify(s));
  assert.deepEqual(H.readSite(env.root), before, '套件清單與版本和安裝前完全一樣（numpy 仍是 2.1.0）');
  assertUntouched(ctl, logFrom, hitsFrom, 'asr');
  assert.deepEqual(readState(env), stBefore, '安裝紀錄沒變');
  assert.ok(!fs.existsSync(jobPath(env)), '沒有殘留的交易紀錄');
  assert.ok(downloadsEmpty(env), '沒有殘留的暫存');
  assert.ok(!fs.existsSync(P(env, 'models', 'whisper', 'large-v3-turbo')) && !fs.existsSync(P(env, 'models', 'whisper', 'large-v3-turbo.new')));
  assert.equal((await comp2.describe({ recheck: true })).components.find((c) => c.id === 'image-render').status, 'installed', '譯圖的自檢仍通過');
});

test('Python：安裝程式失敗 → 還原（刪這次建的東西）；移除時安裝程式不見 → COMPONENT_INSTALLER_MISSING、什麼都不動', async (t) => {
  const { env, make, ctl } = setup(t);
  const comp = make();
  ctl.fail.add('installer');
  await run(comp, 'install', 'python-env');
  ctl.fail.delete('installer');
  assert.equal((await statusOf(comp, 'python-env')).errorCode, 'COMPONENT_INSTALLER_FAILED');
  assert.ok(!fs.existsSync(P(env, 'python')) && !fs.existsSync(P(env, 'pkg', 'python-3.13.1-amd64.exe')) && !fs.existsSync(P(env, 'whisper-venv')));

  ctl.fail.add('venv');
  await run(comp, 'install', 'python-env');
  ctl.fail.delete('venv');
  assert.equal((await statusOf(comp, 'python-env')).errorCode, 'COMPONENT_VENV_FAILED');
  assert.ok(H.toolLog(ctl).some((l) => l.tool === 'uninstall'), 'Python 已經裝了 → 用安裝程式 /uninstall');
  assert.ok(!fs.existsSync(P(env, 'python')) && !fs.existsSync(P(env, 'whisper-venv')));

  await run(comp, 'install', 'python-env');
  fs.rmSync(P(env, 'pkg', 'python-3.13.1-amd64.exe'));
  await run(comp, 'remove', 'python-env');
  const s = await statusOf(comp, 'python-env');
  assert.equal(s.status, 'installed');
  assert.equal(s.errorCode, 'COMPONENT_INSTALLER_MISSING');
  assert.ok(fs.existsSync(P(env, 'whisper-venv', 'Scripts', 'python.exe')) && fs.existsSync(P(env, 'python', 'python.exe')));
  assert.ok(!fs.existsSync(jobPath(env)));
});

// ---------------------------------------------------------------------------
// 交易紀錄與啟動時的復原
// ---------------------------------------------------------------------------

// 在 phase 開始時讓行程「死掉」（不還原、不刪紀錄），再用同一個根目錄重新建一份、跑啟動復原
async function crashThenRecover(t, s, id, phase, { prep, action = 'install', onCrashed } = {}) {
  if (prep) await prep(s.make({ maintenance: C.createMaintenance() }));
  // 「死掉」的那一份用自己的鎖（死掉時鎖不會放，不能影響之後建的那份）
  const comp = s.make({ maintenance: C.createMaintenance(), testHooks: { onPhase: (p, j) => { if (p === phase && j.id === id && j.action === action) CRASH(); } } });
  await comp.request(action, { id, confirm: true });
  await until(() => fs.existsSync(jobPath(s.env)) && JSON.parse(fs.readFileSync(jobPath(s.env), 'utf8')).phase === phase, `停在 ${phase}`);
  await sleep(30);
  if (onCrashed) await onCrashed();
  const m2 = C.createMaintenance();
  const comp2 = s.make({ maintenance: m2 });
  assert.ok(m2.held().length > 0, '建構時就鎖住交易紀錄的資源（功能啟動子行程之前）');
  await comp2.start();
  return { comp2, m2 };
}

test('復原：下載中中斷 → 刪 .part 與暫存，回到沒裝', async (t) => {
  const s = setup(t);
  const { comp2, m2 } = await crashThenRecover(t, s, 'plamo-2b', 'place', {
    prep: async (c) => { await run(c, 'install', 'llama-server'); },
    onCrashed: () => { fs.writeFileSync(P(s.env, 'downloads', 'plamo-2b-plamo-2b.gguf.part'), 'half'); },
  });
  assert.equal((await statusOf(comp2, 'plamo-2b')).status, 'missing');
  assert.ok(downloadsEmpty(s.env));
  assert.ok(!fs.existsSync(P(s.env, 'plamo', 'models', 'plamo-3-translate-2b-Q4_K_M.gguf.new')));
  assert.ok(!fs.existsSync(jobPath(s.env)));
  assert.deepEqual(m2.held(), []);
});

test('復原：.new 解到一半中斷 → 刪 .new；換上新資料夾、還沒提交就中斷 → 刪掉（不會變成 external）', async (t) => {
  const s = setup(t);
  let r = await crashThenRecover(t, s, 'llama-server', 'extract', {
    onCrashed: () => { fs.mkdirSync(P(s.env, 'plamo', 'llama.new'), { recursive: true }); fs.writeFileSync(P(s.env, 'plamo', 'llama.new', 'half.dll'), 'x'); },
  });
  assert.equal((await statusOf(r.comp2, 'llama-server')).status, 'missing');
  assert.ok(!fs.existsSync(P(s.env, 'plamo', 'llama.new')) && !fs.existsSync(P(s.env, 'plamo', 'llama')));
  assert.ok(downloadsEmpty(s.env));

  r = await crashThenRecover(t, s, 'llama-server', 'selftest');
  const st = await statusOf(r.comp2, 'llama-server');
  assert.equal(st.status, 'missing', `不是 external：${st.status}`);
  assert.ok(!fs.existsSync(P(s.env, 'plamo', 'llama')));
});

test('復原：舊資料夾已改名、新的還沒就位就中斷 → 舊的改名回來', async (t) => {
  const s = setup(t);
  fs.mkdirSync(P(s.env, 'components'), { recursive: true });
  fs.writeFileSync(statePath(s.env), JSON.stringify({ v: 1, components: { 'llama-server': { version: 'b0' } } }));
  fs.mkdirSync(P(s.env, 'plamo', 'llama'), { recursive: true });
  fs.writeFileSync(P(s.env, 'plamo', 'llama', 'keep.txt'), 'old');
  const comp = s.make({ maintenance: C.createMaintenance(), testHooks: { afterOldRenamed: () => CRASH() } });
  await comp.request('install', { id: 'llama-server', confirm: true });
  await until(() => fs.existsSync(P(s.env, 'plamo', 'llama.old')) && !fs.existsSync(P(s.env, 'plamo', 'llama')), '舊的改名成 .old');
  await sleep(30);
  const comp2 = s.make({ maintenance: C.createMaintenance() });
  await comp2.start();
  assert.equal(fs.readFileSync(P(s.env, 'plamo', 'llama', 'keep.txt'), 'utf8'), 'old');
  assert.ok(!fs.existsSync(P(s.env, 'plamo', 'llama.old')) && !fs.existsSync(P(s.env, 'plamo', 'llama.new')));
  assert.equal((await statusOf(comp2, 'llama-server')).errorCode, 'COMPONENT_DAMAGED', '回到中斷前的樣子');
});

test('復原：pip 安裝完、還沒提交就中斷 → 解除安裝新增的套件，譯圖不會變成 external', async (t) => {
  const s = setup(t);
  const { comp2 } = await crashThenRecover(t, s, 'image-render', 'selftest', { prep: async (c) => { await run(c, 'install', 'python-env'); } });
  const st = await statusOf(comp2, 'image-render');
  assert.equal(st.status, 'missing', `不是 external：${st.status}`);
  assert.deepEqual(H.readSite(s.env.root), { pip: '24.0' });
});

test('復原：pip 安裝中（交易紀錄停在 pip-install、套件裝了一部分）→ 照安裝前清單解除安裝', async (t) => {
  const s = setup(t);
  const comp = s.make();
  await run(comp, 'install', 'python-env');
  // 模擬：寫好紀錄後 pip 裝了一半、行程死掉
  fs.writeFileSync(jobPath(s.env), JSON.stringify({ v: 1, id: 'image-render', action: 'install', phase: 'pip-install', written: true, pipBefore: [{ name: 'pip', version: '24.0' }] }));
  const site = H.readSite(s.env.root);
  fs.writeFileSync(path.join(s.env.root, 'whisper-venv', 'fake-site.json'), JSON.stringify({ ...site, numpy: '2.1.0' }));
  const comp2 = s.make({ maintenance: C.createMaintenance() });
  await comp2.start();
  assert.deepEqual(H.readSite(s.env.root), { pip: '24.0' });
  assert.equal((await statusOf(comp2, 'image-render')).status, 'missing');
  assert.equal((await statusOf(comp2, 'python-env')).status, 'installed');
});

test('復原：狀態寫入前（committing）中斷 → 補寫狀態，是 installed 不是 external', async (t) => {
  const s = setup(t);
  const { comp2 } = await crashThenRecover(t, s, 'plamo-2b', 'committing', { prep: async (c) => { await run(c, 'install', 'llama-server'); } });
  const st = await statusOf(comp2, 'plamo-2b');
  assert.equal(st.status, 'installed');
  assert.equal(readState(s.env).components['plamo-2b'].size, H.FILES.plamo2b.length);
  assert.ok(downloadsEmpty(s.env));
  assert.ok(!fs.existsSync(jobPath(s.env)));
});

test('復原：Python 安裝程式跑完、建 venv 時中斷 → /uninstall、刪這次建的 venv 與 python\\', async (t) => {
  const s = setup(t);
  const { comp2 } = await crashThenRecover(t, s, 'python-env', 'venv');
  assert.equal((await statusOf(comp2, 'python-env')).status, 'missing');
  assert.ok(!fs.existsSync(P(s.env, 'python')) && !fs.existsSync(P(s.env, 'whisper-venv')) && !fs.existsSync(P(s.env, 'pkg', 'python-3.13.1-amd64.exe')));
  assert.ok(H.toolLog(s.ctl).some((l) => l.tool === 'uninstall'));
});

test('復原：移除到一半中斷 → 把移除做完', async (t) => {
  const s = setup(t);
  const c0 = s.make();
  await run(c0, 'install', 'llama-server');
  await run(c0, 'install', 'plamo-2b');
  const { comp2 } = await crashThenRecover(t, s, 'plamo-2b', 'committing', { action: 'remove' });
  assert.equal((await statusOf(comp2, 'plamo-2b')).status, 'missing');
  assert.ok(!('plamo-2b' in readState(s.env).components));
  assert.ok(!fs.existsSync(P(s.env, 'plamo', 'models', 'plamo-3-translate-2b-Q4_K_M.gguf')));
});

test('復原做不完 → failed RECOVERY_INCOMPLETE、紀錄留著、別的元件先不能動；修好後按安裝＝先復原再裝', async (t) => {
  const s = setup(t);
  await crashThenRecover(t, s, 'python-env', 'venv', {
    onCrashed: () => { fs.rmSync(P(s.env, 'pkg', 'python-3.13.1-amd64.exe')); }, // 安裝程式不見：沒辦法 /uninstall
  });
  const comp = s.make({ maintenance: C.createMaintenance() });
  await comp.start();
  const st = await statusOf(comp, 'python-env');
  assert.equal(st.status, 'failed');
  assert.equal(st.errorCode, 'RECOVERY_INCOMPLETE');
  assert.equal(st.actions.install, true, '給「修復」（＝重新安裝）');
  assert.ok(fs.existsSync(jobPath(s.env)), '紀錄留著，下次再試');
  assert.deepEqual((await comp.describe()).recovery, { id: 'python-env' });
  await expectHttp(comp.request('install', { id: 'llama-server', confirm: true }), 409, 'COMPONENT_RECOVERY_PENDING');
  // 把安裝程式放回去（模擬使用者修好）→ 安裝：先完成復原，再照常安裝
  fs.mkdirSync(P(s.env, 'pkg'), { recursive: true });
  fs.writeFileSync(P(s.env, 'pkg', 'python-3.13.1-amd64.exe'), 'fake');
  fs.writeFileSync(`${P(s.env, 'pkg', 'python-3.13.1-amd64.exe')}.fake-target`, P(s.env, 'python'));
  await run(comp, 'install', 'python-env');
  assert.equal((await statusOf(comp, 'python-env')).status, 'installed');
  assert.ok(!fs.existsSync(jobPath(s.env)));
});

test('復原：紀錄裡的子行程還活著 → 先等，等不到才結束它', async (t) => {
  const s = setup(t);
  const killed = [];
  let alive = true;
  fs.mkdirSync(P(s.env, 'components'), { recursive: true });
  fs.writeFileSync(jobPath(s.env), JSON.stringify({ v: 1, id: 'plamo-2b', action: 'install', phase: 'download', written: true, child: { pid: 4242, startedAt: 1000 } }));
  const comp = s.make({
    listProcesses: async () => (alive ? [{ pid: 4242, createdAt: 1500 }] : []),
    killProcess: async (pid) => { killed.push(pid); alive = false; },
  });
  await comp.start();
  assert.deepEqual(killed, [4242]);
  assert.ok(!fs.existsSync(jobPath(s.env)));
  // pid 一樣但啟動時間對不上（pid 被別的行程重用）→ 不碰
  fs.writeFileSync(jobPath(s.env), JSON.stringify({ v: 1, id: 'plamo-2b', action: 'install', phase: 'download', written: true, child: { pid: 4242, startedAt: 1000 } }));
  alive = true;
  const killed2 = [];
  const comp2 = s.make({ listProcesses: async () => [{ pid: 4242, createdAt: 99999 }], killProcess: async (pid) => { killed2.push(pid); } });
  await comp2.start();
  assert.deepEqual(killed2, []);
});

test('啟動時沒有交易紀錄：清掉殘留的 .part、wheel 暫存與 .new，不動已裝好的', async (t) => {
  const s = setup(t);
  fs.mkdirSync(P(s.env, 'downloads', 'asr-wheels'), { recursive: true });
  fs.writeFileSync(P(s.env, 'downloads', 'plamo-2b-x.gguf.part'), 'x');
  fs.mkdirSync(P(s.env, 'plamo', 'llama.new'), { recursive: true });
  fs.mkdirSync(P(s.env, 'plamo', 'llama'), { recursive: true });
  fs.writeFileSync(P(s.env, 'plamo', 'llama', 'llama-server.exe'), 'x');
  fs.mkdirSync(P(s.env, 'models', 'whisper', 'large-v3-turbo.new'), { recursive: true });
  const comp = s.make();
  await comp.start();
  assert.ok(downloadsEmpty(s.env));
  assert.ok(!fs.existsSync(P(s.env, 'plamo', 'llama.new')) && !fs.existsSync(P(s.env, 'models', 'whisper', 'large-v3-turbo.new')));
  assert.ok(fs.existsSync(P(s.env, 'plamo', 'llama', 'llama-server.exe')));
});

// ---------------------------------------------------------------------------
// 取消、同時一個工作、使用中、關機
// ---------------------------------------------------------------------------

test('不能取消的階段（pip install）收到取消 → 記下來，到安全點才停並還原', async (t) => {
  const { env, ctl, comp } = await withPython(t);
  ctl.delay['pip-install'] = 600;
  await comp.request('install', { id: 'image-render', confirm: true });
  await until(async () => (await comp.describe()).job?.phase === 'pip-install', '進到 pip-install');
  const r = await comp.request('cancel', { id: 'image-render' });
  assert.equal(r.deferred, true);
  assert.equal((await comp.describe()).job.cancelRequested, true);
  await comp._jobPromise();
  const s = await statusOf(comp, 'image-render');
  assert.equal(s.status, 'missing');
  assert.equal(s.errorCode, null);
  assert.deepEqual(H.readSite(env.root), { pip: '24.0' }, 'pip install 跑完後才還原');
  assert.ok(H.toolLog(ctl).some((l) => l.tool === 'pip-install'), 'pip install 沒有被中途殺掉');
});

test('同時兩個工作 → COMPONENT_BUSY；取消別的元件 → COMPONENT_NO_JOB；移除不能取消', async (t) => {
  const { comp, ctl } = await withPython(t);
  ctl.delay['pip-download'] = 400;
  await comp.request('install', { id: 'image-render', confirm: true });
  await expectHttp(comp.request('install', { id: 'llama-server', confirm: true }), 409, 'COMPONENT_BUSY');
  await expectHttp(comp.request('cancel', { id: 'llama-server' }), 409, 'COMPONENT_NO_JOB');
  await comp._jobPromise();
  delete ctl.delay['pip-download'];
  ctl.delay['pip-uninstall'] = 300;
  await comp.request('remove', { id: 'image-render', confirm: true });
  await expectHttp(comp.request('cancel', { id: 'image-render' }), 409, 'COMPONENT_NOT_CANCELLABLE');
  await comp._jobPromise();
});

test('維護鎖：上鎖後才檢查使用中；使用中 → 409 COMPONENT_IN_USE 並放鎖；檢查完立刻進來的請求也被擋；工作結束放鎖', async (t) => {
  let venvInUse = false;
  const calls = [];
  const maintenance = C.createMaintenance();
  const { comp, ctl, env } = await withPython(t, {
    maintenance,
    hooks: {
      inUse: (r) => { calls.push(['inUse', r, maintenance.locked(r)]); return r === 'venv' && venvInUse; },
      stopIdle: async (r) => { calls.push(['stopIdle', r, maintenance.locked(r)]); return true; },
    },
  });
  calls.length = 0;
  venvInUse = true;
  await expectHttp(comp.request('install', { id: 'asr', confirm: true }), 409, 'COMPONENT_IN_USE');
  assert.deepEqual(calls[0], ['inUse', 'venv', true], '檢查使用中時已經上鎖');
  assert.deepEqual(maintenance.held(), []);
  assert.ok(!fs.existsSync(jobPath(env)));

  venvInUse = false;
  ctl.delay['pip-download'] = 300;
  calls.length = 0;
  await comp.request('install', { id: 'asr', confirm: true });
  // 請求一回來（使用中檢查剛通過）就進來的啟動請求：鎖著
  assert.equal(maintenance.locked('venv'), true);
  assert.equal(maintenance.locked('whisper-model'), true);
  assert.equal(maintenance.locked('plamo'), false, '只鎖用到的資源');
  await comp._jobPromise();
  assert.ok(calls.some((c) => c[0] === 'stopIdle' && c[1] === 'venv' && c[2] === true), '停常駐行程時鎖著');
  assert.ok(calls.some((c) => c[0] === 'stopIdle' && c[1] === 'whisper-model'));
  assert.deepEqual(maintenance.held(), []);
});

test('維護鎖：停不掉閒置的常駐行程 → COMPONENT_IN_USE，沒有改任何檔', async (t) => {
  const { env, make } = setup(t, { hooks: { inUse: () => false, stopIdle: async () => false } });
  const comp = make();
  await run(comp, 'install', 'llama-server');
  const s = await statusOf(comp, 'llama-server');
  assert.equal(s.errorCode, 'COMPONENT_IN_USE');
  assert.ok(!fs.existsSync(jobPath(env)) && downloadsEmpty(env) && !fs.existsSync(P(env, 'plamo')));
});

test('維護鎖：放鎖時通知（PLaMo 照設定重新載入用）；剛鎖就放（使用中）不通知', () => {
  const m = C.createMaintenance();
  const seen = [];
  m.onRelease((freed) => seen.push(freed));
  assert.equal(m.acquire(['venv', 'whisper-model'], 'asr'), true);
  assert.equal(m.acquire(['venv'], 'image-render'), false);
  assert.equal(m.acquire(['plamo'], 'plamo-2b'), true);
  m.release(['plamo'], { silent: true });
  m.release(['venv', 'whisper-model']);
  assert.deepEqual(seen, [['venv', 'whisper-model']]);
  assert.deepEqual(m.held(), []);
});

test('維護鎖接到語音辨識：鎖著時 ensureStarted 不啟動（COMPONENT_MAINTENANCE），放鎖後照常啟動；沒給鎖＝和以前一樣', () => {
  const m = C.createMaintenance();
  let spawnAsked = 0;
  const cfg = defaultConfig();
  const w = createWhisperManager({
    getConfig: () => cfg, log: H.quietLog, maintenance: () => m.locked('venv') || m.locked('whisper-model'),
    workerCommand: () => { spawnAsked += 1; return null; },
  });
  m.acquire(['venv'], 'image-render'); // venv 鎖同時擋語音辨識與譯圖
  const st = w.ensureStarted({ userInitiated: true });
  assert.equal(st.state, 'error');
  assert.equal(st.errorCode, 'COMPONENT_MAINTENANCE');
  assert.equal(spawnAsked, 0);
  w.ensureStarted(); // 非使用者觸發（chunk 的重試點）也擋
  assert.equal(spawnAsked, 0);
  m.release(['venv']);
  w.ensureStarted(); // 不必是使用者觸發、不必等重試間隔
  assert.equal(spawnAsked, 1);
  assert.equal(w.getStatus().errorCode, 'WHISPER_PYTHON_NOT_FOUND');
});

test('維護鎖接到譯圖：鎖著時不啟動 Python（COMPONENT_MAINTENANCE）；venv 一把鎖同時擋語音辨識與譯圖', async () => {
  const m = C.createMaintenance();
  let spawned = 0;
  const r = createRenderer({ command: process.execPath, spawnOnceFn: async () => { spawned += 1; return { kind: 'exit', code: 0, stdout: '' }; } });
  const req = { buffer: Buffer.from('x'), mediaType: 'image/png', width: 1, height: 1, blocks: [], targetLang: 'zh-TW', blocked: () => m.locked('venv') };
  m.acquire(['venv'], 'python-env');
  await assert.rejects(r.render(req), (e) => e.code === 'COMPONENT_MAINTENANCE');
  assert.equal(spawned, 0);
  const cfg = defaultConfig();
  const w = createWhisperManager({ getConfig: () => cfg, log: H.quietLog, maintenance: () => m.locked('venv'), workerCommand: () => null });
  assert.equal(w.ensureStarted({ userInitiated: true }).errorCode, 'COMPONENT_MAINTENANCE');
  m.release(['venv']);
  await assert.rejects(r.render(req), (e) => e.code === 'IMAGE_RENDER_FAILED'); // 放鎖後真的去跑（假的 spawn 沒有輸出）
  assert.equal(spawned, 1);
});

test('維護鎖接到本機翻譯：管理器不啟動 llama-server（含自動重啟的路徑）、host 的 waitReady 立刻 503 代碼、sync 不動作；放鎖後照常', async () => {
  const m = C.createMaintenance();
  let checked = 0;
  const cfg = defaultConfig();
  const mgr = createPlamoManager({
    getConfig: () => cfg, log: H.quietLog, maintenance: () => m.locked('plamo'),
    availability: () => { checked += 1; return { serverFound: false, modelFound: false }; },
  });
  const host = createPlamoHost({ plamo: mgr, getConfig: () => ({ ...cfg, models: { ...cfg.models, webpage: 'plamo' } }), log: H.quietLog, maintenance: () => m.locked('plamo') });
  m.acquire(['plamo'], 'plamo-2b');
  host.sync('settings');
  assert.equal(checked, 0, 'sync 不動作');
  mgr.ensureStarted({ userInitiated: true });
  await sleep(10);
  assert.equal(mgr.getStatus().errorCode, 'COMPONENT_MAINTENANCE');
  assert.equal(checked, 0);
  await assert.rejects(host.waitReady({ timeoutMs: 1000 }), (e) => e.code === 'COMPONENT_MAINTENANCE');
  m.release(['plamo']);
  await assert.rejects(host.waitReady({ timeoutMs: 1000 }), (e) => e.code === 'PLAMO_MISSING'); // 放鎖後：非使用者觸發也會重試
  assert.equal(checked, 1);
  await host.close();
});

test('關機：可取消的階段立刻取消並清半成品；不能取消的階段等到安全點再還原', async (t) => {
  const { env, ctl, comp } = await withPython(t);
  ctl.delay['pip-download'] = 5000;
  await comp.request('install', { id: 'image-render', confirm: true });
  await until(async () => (await comp.describe()).job?.phase === 'pip-download', 'pip-download');
  const t0 = Date.now();
  await comp.close();
  assert.ok(Date.now() - t0 < 4000, '下載中的 pip 被結束，不用等它跑完');
  assert.ok(downloadsEmpty(env) && !fs.existsSync(jobPath(env)));
  await expectHttp(comp.request('install', { id: 'image-render', confirm: true }), 503, 'SHUTTING_DOWN');

  const s2 = setup(t);
  const c2 = s2.make();
  await run(c2, 'install', 'python-env');
  s2.ctl.delay['pip-install'] = 500;
  await c2.request('install', { id: 'image-render', confirm: true });
  await until(async () => (await c2.describe()).job?.phase === 'pip-install', 'pip-install');
  await c2.close();
  assert.deepEqual(H.readSite(s2.env.root), { pip: '24.0' }, '等 pip install 跑完再還原');
  assert.ok(!fs.existsSync(jobPath(s2.env)));
});

test('state.json 讀不懂 → 安裝與移除停用（不把自己裝的當成 external 再疊裝）', async (t) => {
  const s = setup(t);
  fs.mkdirSync(P(s.env, 'components'), { recursive: true });
  fs.writeFileSync(statePath(s.env), '{broken');
  const comp = s.make();
  const d = await comp.describe();
  assert.equal(d.stateUnreadable, true);
  assert.ok(d.components.every((c) => !c.actions.install && !c.actions.remove));
  await expectHttp(comp.request('install', { id: 'llama-server', confirm: true }), 409, 'COMPONENT_STATE_UNREADABLE');
});

test('log 只寫代號、階段、大小、錯誤碼（不寫路徑、網址）', async (t) => {
  const lines = [];
  const log = { info: (s) => lines.push(s), warn: (s) => lines.push(s) };
  const s = setup(t, { log });
  const comp = s.make();
  await run(comp, 'install', 'llama-server');
  withRoutes(t, [['huggingface.co/p/2b.gguf', { body: Buffer.from('GGUF-2B-MODEX') }]]);
  await run(comp, 'install', 'plamo-2b');
  const text = lines.join('\n');
  assert.ok(text.includes('id=llama-server') && text.includes('code=COMPONENT_HASH_MISMATCH'));
  assert.ok(!text.includes(s.env.root) && !text.includes('https://') && !text.includes('huggingface.co'), text);
});
