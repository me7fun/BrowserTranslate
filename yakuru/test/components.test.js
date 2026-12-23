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
// 引擎換資料夾時的暫存／備份（<目標>.imt-new-／.imt-old-<工作代號>）
const engineTemps = (dir, base) => { try { return fs.readdirSync(dir).filter((x) => x.startsWith(`${base}.imt-`)); } catch { return []; } };
const noEngineTemp = (full) => engineTemps(path.dirname(full), path.basename(full)).length === 0;

// ---------------------------------------------------------------------------
// 清單驗證
// ---------------------------------------------------------------------------

// ---- 2c 真實清單（不連外網：只讀 repo 裡的清單與鎖定檔）----
const REAL_MANIFEST = path.join(__dirname, '..', 'components-manifest.json');
const REAL_REQ_DIR = path.join(__dirname, '..', 'components');
const readRealReq = (n) => fs.readFileSync(path.join(REAL_REQ_DIR, n), 'utf8');
const realManifest = () => JSON.parse(fs.readFileSync(REAL_MANIFEST, 'utf8'));

test('2c 真實清單：通過驗證（連同兩份真的鎖定檔）、六個元件都可以安裝、每個網址的主機都在允許清單、來源只用官方網址與固定版本', () => {
  const v = C.validateManifest(realManifest(), { readRequirements: readRealReq });
  assert.equal(v.ok, true, JSON.stringify(v.errors));
  assert.deepEqual(Object.keys(v.manifest.components).sort(), [...C.COMPONENT_IDS].sort());
  for (const [id, e] of Object.entries(v.manifest.components)) {
    assert.equal(e.available, true, id);
    for (const f of e.files) {
      assert.equal(C.downloadUrlOk(f.url), true, `${id} ${f.url}`);
      assert.ok(C.hostAllowed(new URL(f.url).hostname), f.url);
    }
  }
  const hosts = (id) => [...new Set(v.manifest.components[id].files.map((f) => new URL(f.url).hostname))];
  assert.deepEqual(hosts('python-env'), ['api.nuget.org']);
  assert.deepEqual(hosts('llama-server'), ['github.com']);
  for (const id of ['asr', 'plamo-2b', 'plamo-8b']) assert.deepEqual(hosts(id), ['huggingface.co'], id);
  // Hugging Face：固定 revision（40 位十六進位），用正式的 repo 名（舊名會多一次轉址）；GitHub：固定 tag
  for (const id of ['asr', 'plamo-2b', 'plamo-8b']) {
    for (const f of v.manifest.components[id].files) assert.match(new URL(f.url).pathname, /^\/(dropbox-dash\/faster-whisper-large-v3-turbo|pfnet\/plamo-3-translate-[28]b-GGUF)\/resolve\/[0-9a-f]{40}\//, f.url);
  }
  for (const f of v.manifest.components['llama-server'].files) assert.match(f.url, /\/releases\/download\/b\d+\//);
  // Python：官方 NuGet 套件（不跑安裝程式、不寫登錄檔），和驗過的環境同一個次版本（3.13）
  assert.match(v.manifest.components['python-env'].files[0].url, /^https:\/\/api\.nuget\.org\/v3-flatcontainer\/python\/3\.13\.\d+\/python\.3\.13\.\d+\.nupkg$/);
  assert.equal(v.manifest.components['python-env'].licensePage, 'https://docs.python.org/3/license.html');
  // 一個元件的多個來源與授權：語音辨識（Whisper 模型、NVIDIA 執行庫）、llama-server（CUDA 執行庫）
  const extra = (id) => v.manifest.components[id].extraSources;
  assert.ok(extra('asr').some((x) => x.url === 'https://huggingface.co/dropbox-dash/faster-whisper-large-v3-turbo' && x.license === 'MIT'));
  for (const n of ['cuBLAS', 'cuDNN', 'NVRTC']) assert.ok(extra('asr').some((x) => x.name.includes(n) && x.licenseUrl), n);
  assert.ok(extra('llama-server').some((x) => /cudart/.test(x.name) && x.licenseUrl));
  for (const id of C.COMPONENT_IDS) for (const x of extra(id)) for (const u of [x.url, x.licenseUrl].filter(Boolean)) assert.match(u, /^https:\/\//, `${id} ${u}`);
  // 檔名就是 live-plamo.js 預設找的名稱（PLaMo）
  const { PLAMO_MODEL_FILES } = require('../live-plamo');
  assert.equal(v.manifest.components['plamo-2b'].files[0].name, PLAMO_MODEL_FILES['2b']);
  assert.equal(v.manifest.components['plamo-8b'].files[0].name, PLAMO_MODEL_FILES['8b']);
  for (const id of ['plamo-2b', 'plamo-8b']) assert.equal(v.manifest.components[id].licensePage, 'https://plamo.preferredai.jp/info/plamo-community-license-en');
});

test('2c 真實清單：Whisper 模型的檔案涵蓋 worker 載入要的每一個檔；顯存門檻略高於設定頁寫的需求（2B 約 2 GB、8B 約 5.4 GB）', () => {
  const v = C.validateManifest(realManifest(), { readRequirements: readRealReq });
  const targets = v.manifest.components.asr.files.map((f) => f.target).sort();
  assert.deepEqual(targets, [...C.WHISPER_MODEL_FILES].sort());
  const m2 = v.manifest.components['plamo-2b'].minVramMb;
  const m8 = v.manifest.components['plamo-8b'].minVramMb;
  assert.ok(m2 > 2048 && m2 <= 3072, String(m2));
  assert.ok(m8 > 5530 && m8 <= 6144, String(m8));
  // 少一個模型檔 → 清單錯誤（裝完自檢也永遠不會過）
  const bad = realManifest();
  bad.components.asr.files = bad.components.asr.files.filter((f) => f.target !== 'tokenizer.json');
  const r = C.validateManifest(bad, { readRequirements: readRealReq });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.path === 'components.asr.files' && e.message.includes('tokenizer.json')), JSON.stringify(r.errors));
});

test('2c 鎖定檔：兩份共用的套件版本一致（numpy 一定在兩份裡）；pip 元件的 downloadSize＝鎖定檔的下載合計；和 tools/gen-pylock.js 的版本清單一致', () => {
  const v = C.validateManifest(realManifest(), { readRequirements: readRealReq });
  const img = v.requirements['image-render'];
  const asr = v.requirements.asr;
  assert.deepEqual(img.map((p) => p.name).sort(), ['numpy', 'opencv-python-headless', 'pillow']);
  for (const n of ['faster-whisper', 'ctranslate2', 'onnxruntime', 'av', 'tokenizers', 'huggingface-hub', 'nvidia-cublas-cu12', 'nvidia-cudnn-cu12', 'nvidia-cuda-nvrtc-cu12', 'numpy']) {
    assert.ok(asr.some((p) => p.name === n), n);
  }
  assert.ok(!asr.some((p) => p.name === 'opencv-python-headless' || p.name === 'pillow'), '語音辨識不帶圖片套件');
  const imgV = new Map(img.map((p) => [p.name, p.version]));
  const shared = asr.filter((p) => imgV.has(p.name));
  assert.ok(shared.some((p) => p.name === 'numpy'));
  for (const p of shared) assert.equal(p.version, imgV.get(p.name), p.name);
  const gen = require('../tools/gen-pylock');
  for (const [comp, file] of [['image-render', 'requirements-image.txt'], ['asr', 'requirements-asr.txt']]) {
    const text = readRealReq(file);
    assert.equal(v.manifest.components[comp].downloadSize, gen.declaredTotal(text), comp);
    const pkgs = v.requirements[comp];
    assert.deepEqual(pkgs.map((p) => p.name).sort(), gen.SETS[file].map((n) => n.toLowerCase()).sort(), file);
    for (const p of pkgs) assert.equal(p.version, gen.PINS[p.name], `${file} ${p.name}`);
    assert.ok(!/\r/.test(text), `${file} 用 LF`);
  }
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
    'https://cdn-lfs-us-1.huggingface.co/a', 'https://api.nuget.org/v3-flatcontainer/a']) assert.equal(C.downloadUrlOk(u), true, u);
  for (const u of ['http://github.com/a', 'https://evil.example/a', 'https://hf.co.evil.example/a', 'https://.hf.co/a', 'https://pypi.org/a',
    'ftp://github.com/a', 'not a url', 'https://www.python.org/ftp/a', 'https://www.nuget.org/a']) assert.equal(C.downloadUrlOk(u), false, u);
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
  for (const k of ['id', 'status', 'version', 'downloadSize', 'installedSize', 'sourcePage', 'licensePage', 'extraSources', 'features', 'deps', 'blockers', 'warnings', 'errorCode', 'effective', 'actions', 'job']) {
    assert.ok(k in by.asr, k);
  }
  assert.equal(by.asr.downloadSize, 500 + H.fullManifest().components.asr.files.reduce((s, f) => s + f.size, 0));
  assert.deepEqual(by.asr.features, ['live']);
  assert.deepEqual(d.env.gpu, { name: 'NVIDIA Test GPU', vramMb: 12000 });
  assert.equal(d.job, null);

  const m3 = H.fullManifest();
  m3.components['plamo-8b'] = { available: false };
  const { make: make3 } = setup(t, {}, { manifest: m3 });
  const comp3 = make3();
  const c3 = await statusOf(comp3, 'plamo-8b');
  assert.equal(c3.status, 'unavailable');
  assert.equal(c3.actions.install, false);
  await expectHttp(comp3.request('install', { id: 'plamo-8b', confirm: true }), 409, 'COMPONENT_UNAVAILABLE');
});

test('2c 真實清單：空的根目錄（新電腦）上 Python 環境可以裝、其他照依賴 blocked；顯存門檻照清單（12 GB 顯示卡兩個 PLaMo 都不擋）', async (t) => {
  const { make } = setup(t, {}, { manifest: JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'components-manifest.json'), 'utf8')) });
  const comp = make();
  const by = Object.fromEntries((await comp.describe()).components.map((c) => [c.id, c]));
  assert.equal(by['python-env'].status, 'missing');
  assert.equal(by['python-env'].actions.install, true);
  assert.equal(by['llama-server'].status, 'missing');
  for (const id of ['image-render', 'asr']) assert.deepEqual(by[id].blockers, ['NEEDS_PYTHON_ENV'], id);
  for (const id of ['plamo-2b', 'plamo-8b']) assert.deepEqual(by[id].blockers, ['NEEDS_LLAMA_SERVER'], id);
  assert.equal(by['python-env'].downloadSize, 14826465);
  assert.equal(by['python-env'].availableVersion, '3.13.17');
  const { make: small } = setup(t, { execGpu: async () => 'NVIDIA Small GPU, 4096\n' }, { manifest: JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'components-manifest.json'), 'utf8')) });
  const by2 = Object.fromEntries((await small().describe()).components.map((c) => [c.id, c]));
  assert.deepEqual(by2['plamo-2b'].blockers, ['NEEDS_LLAMA_SERVER'], '4 GB 夠跑 2B');
  assert.deepEqual(by2['plamo-8b'].blockers, ['NEEDS_LLAMA_SERVER', 'LOW_VRAM'], '4 GB 不夠跑 8B（約 5.4 GB）');
  // PaddleOCR-VL：安裝門檻比的是顯示卡「總」記憶體，worker 要的是啟動當下「空的」≥ MIN_FREE_VL（manga_local_worker.py，6 GiB）
  // → 清單門檻要嚴格大於 MIN_FREE_VL：6 GB 的卡（總量 6144）裝了也永遠用不到，要擋；8 GB 的卡（回報約 8188）放行
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'components-manifest.json'), 'utf8'));
  const workerSrc = fs.readFileSync(path.join(__dirname, '..', 'render', 'manga_local_worker.py'), 'utf8');
  const gib = Number(/^MIN_FREE_VL = (\d+) \* GB\b/m.exec(workerSrc)[1]);
  assert.ok(manifest.components['manga-ocr-vl'].minVramMb > gib * 1024, '清單門檻（總量）大於 worker 要的空顯存');
  assert.deepEqual(by['manga-ocr-vl'].blockers, ['NEEDS_MANGA_LOCAL'], '12 GB 夠跑 PaddleOCR-VL');
  assert.deepEqual(by2['manga-ocr-vl'].blockers, ['NEEDS_MANGA_LOCAL', 'LOW_VRAM'], '4 GB 不夠跑 PaddleOCR-VL');
  const vlBlockers = async (vramMb) => {
    const { make: mk } = setup(t, { execGpu: async () => `NVIDIA Test GPU, ${vramMb}\n` }, { manifest });
    return Object.fromEntries((await mk().describe()).components.map((c) => [c.id, c]))['manga-ocr-vl'].blockers;
  };
  assert.deepEqual(await vlBlockers(6144), ['NEEDS_MANGA_LOCAL', 'LOW_VRAM'], '6 GB 的卡：總量不夠留出 6 GiB 空的 → 擋');
  assert.deepEqual(await vlBlockers(8188), ['NEEDS_MANGA_LOCAL'], '8 GB 的卡（回報約 8188）→ 放行');
  assert.deepEqual(by2['manga-local'].blockers, ['NEEDS_PYTHON_ENV', 'NEEDS_IMAGE_RENDER'], 'manga-local 不看顯存');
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
  H.makeVenv(env.root, { numpy: '1', 'faster-whisper': '1', onnxruntime: '1', ctranslate2: '1' });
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
  // NuGet 套件只取 tools/ 底下、去掉這一層解到 python\；NuGet 自己的檔不跟著進來；不跑任何安裝程式
  assert.equal(fs.readFileSync(P(env, 'python', 'python.exe'), 'utf8'), 'fake-python');
  assert.ok(fs.existsSync(P(env, 'python', 'Lib', 'venv', '__init__.py')));
  assert.ok(!fs.existsSync(P(env, 'python', 'python.nuspec')) && !fs.existsSync(P(env, 'python', 'tools')) && noEngineTemp(P(env, 'python')));
  assert.ok(!fs.existsSync(P(env, 'pkg')), '不留安裝程式');
  assert.match(fs.readFileSync(P(env, 'whisper-venv', 'pyvenv.cfg'), 'utf8'), /home = .*[\\/]python/);
  const tools = H.toolLog(ctl).map((l) => l.tool);
  assert.deepEqual([...new Set(tools)].sort(), ['python', 'selftest', 'tar'], `只有解壓、建 venv、自檢：${JSON.stringify(tools)}`);
  const ex = H.toolLog(ctl).find((l) => l.tool === 'tar' && l.args.includes('-xf'));
  assert.deepEqual(ex.args.slice(-3), ['--strip-components', '1', 'tools/']);

  await run(comp, 'install', 'image-render');
  assert.equal((await statusOf(comp, 'image-render')).status, 'installed');
  await run(comp, 'install', 'asr');
  s = await statusOf(comp, 'asr');
  assert.equal(s.status, 'installed', JSON.stringify(s));
  const st = readState(env);
  assert.deepEqual(st.components['image-render'].packages.map((p) => p.name), ['numpy', 'opencv-python-headless', 'pillow']);
  assert.deepEqual(st.components.asr.packages.map((p) => p.name), ['faster-whisper', 'ctranslate2', 'onnxruntime'], '已經有的 numpy 不記在語音辨識名下');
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
  assert.ok(!H.toolLog(ctl).some((l) => l.tool === 'unknown'), '移除＝刪資料夾，不跑任何程式');
  assert.ok(!fs.existsSync(P(env, 'whisper-venv')) && !fs.existsSync(P(env, 'python')));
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
  assert.ok(noEngineTemp(P(env, 'plamo', 'llama')) && noEngineTemp(P(env, 'plamo', 'llama')));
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
    assert.ok(!fs.existsSync(P(env, 'plamo', 'llama')) && noEngineTemp(P(env, 'plamo', 'llama')));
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
  assert.ok(noEngineTemp(P(env, 'plamo', 'llama')) && noEngineTemp(P(env, 'plamo', 'llama')));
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
  assert.ok(fs.existsSync(P(env, 'downloads', 'asr-model.bin')), '驗過的模型檔留著（下次重試沿用）');
  assert.ok(!fs.readdirSync(P(env, 'downloads')).some((n) => n.endsWith('.part') || n.endsWith('-piptmp')), '沒有半截檔與 pip 暫存');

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
  assert.ok(!fs.existsSync(P(env, 'models', 'whisper', 'large-v3-turbo')) && noEngineTemp(P(env, 'models', 'whisper', 'large-v3-turbo')));
  assert.equal((await statusOf(comp, 'image-render')).status, 'installed');
  assert.ok(!fs.existsSync(jobPath(env)));
});

test('2c 語音辨識的自檢：套件 import 得到、但模型資料夾 worker 不會用（換上後少了 tokenizer.json）→ 自檢失敗、還原；裝好時 live-whisper.js 會帶 --model-dir 指到這個資料夾', async (t) => {
  let breakModel = true;
  const { env, comp } = await withPython(t, {
    testHooks: {
      onPhase: (p, j) => {
        if (breakModel && p === 'selftest' && j.id === 'asr') fs.rmSync(P(env, 'models', 'whisper', 'large-v3-turbo', 'tokenizer.json'));
      },
    },
  });
  await run(comp, 'install', 'asr');
  const s = await statusOf(comp, 'asr');
  assert.equal(s.errorCode, 'COMPONENT_SELFTEST_FAILED');
  assert.ok(!fs.existsSync(P(env, 'models', 'whisper', 'large-v3-turbo')), '還原：模型資料夾拿掉');
  assert.ok(!readState(env).components.asr);

  breakModel = false;
  await run(comp, 'install', 'asr');
  assert.equal((await statusOf(comp, 'asr')).status, 'installed');
  const { defaultWorkerCommand, managedModelDirFor } = require('../live-whisper');
  const dir = P(env, 'models', 'whisper', 'large-v3-turbo');
  assert.equal(managedModelDirFor(defaultConfig(), env.root), dir);
  assert.deepEqual(defaultWorkerCommand(defaultConfig(), { root: env.root }).args.slice(-2), ['--model-dir', dir]);
  const installed = JSON.parse(fs.readFileSync(path.join(dir, 'installed.json'), 'utf8'));
  assert.deepEqual(installed.files.map((f) => f.path).sort(), [...C.WHISPER_MODEL_FILES].sort());
});

test('pip：移除時不動記在別的元件名下、或其他已安裝元件鎖定檔裡有的套件', async (t) => {
  const { env, comp } = await withPython(t);
  await run(comp, 'install', 'asr'); // 先裝：numpy 記在語音辨識名下
  await run(comp, 'install', 'image-render');
  assert.deepEqual(readState(env).components.asr.packages.map((p) => p.name), ['numpy', 'faster-whisper', 'ctranslate2', 'onnxruntime']);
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
  fs.writeFileSync(path.join(env.reqDir, 'requirements-manga.txt'), H.REQS['requirements-manga.txt'].replace('numpy==2.1.0', 'numpy==2.2.0'));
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
  assert.ok(!fs.existsSync(P(env, 'models', 'whisper', 'large-v3-turbo')) && noEngineTemp(P(env, 'models', 'whisper', 'large-v3-turbo')));
  assert.equal((await comp2.describe({ recheck: true })).components.find((c) => c.id === 'image-render').status, 'installed', '譯圖的自檢仍通過');
});

test('Python（NuGet 套件）：解壓失敗、建 venv 失敗 → 還原（python\\、whisper-venv\\ 都不留）；套件裡沒有 tools/ → COMPONENT_BAD_ARCHIVE', async (t) => {
  const { env, make, ctl } = setup(t);
  const comp = make();
  ctl.fail.add('tar-extract');
  await run(comp, 'install', 'python-env');
  ctl.fail.delete('tar-extract');
  assert.equal((await statusOf(comp, 'python-env')).errorCode, 'COMPONENT_EXTRACT_FAILED');
  assert.ok(!fs.existsSync(P(env, 'python')) && noEngineTemp(P(env, 'python')) && !fs.existsSync(P(env, 'whisper-venv')));

  ctl.fail.add('venv');
  await run(comp, 'install', 'python-env');
  ctl.fail.delete('venv');
  assert.equal((await statusOf(comp, 'python-env')).errorCode, 'COMPONENT_VENV_FAILED');
  assert.ok(!fs.existsSync(P(env, 'python')) && noEngineTemp(P(env, 'python')) && !fs.existsSync(P(env, 'whisper-venv')), '換上的 python\\ 也拿掉');
  assert.equal((await statusOf(comp, 'python-env')).status, 'failed', '不會變成 TARGET_EXISTS（還原清乾淨了）');
  assert.equal((await statusOf(comp, 'python-env')).actions.install, true);

  // 套件格式不對（沒有 tools/）：什麼都不解
  const bad = Buffer.from(JSON.stringify({ fakezip: true, entries: { 'python.exe': 'x', 'python.nuspec': 'x' } }));
  const m = H.fullManifest();
  m.components['python-env'].files[0] = H.fileEntry('api.nuget.org', '/bad/python.3.13.1.nupkg', bad, 'python.3.13.1.nupkg');
  withRoutes(t, [['api.nuget.org/bad/python.3.13.1.nupkg', { body: bad }]]);
  const comp2 = make({ manifest: m });
  await run(comp2, 'install', 'python-env');
  assert.equal((await statusOf(comp2, 'python-env')).errorCode, 'COMPONENT_BAD_ARCHIVE');
  assert.ok(!fs.existsSync(P(env, 'python')) && noEngineTemp(P(env, 'python')));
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
  assert.deepEqual(fs.readdirSync(P(s.env, 'downloads')), ['plamo-2b-plamo-2b.gguf'], '半截檔刪掉；驗過的下載留著（重試沿用）');
  assert.ok(noEngineTemp(P(s.env, 'plamo', 'models', 'plamo-3-translate-2b-Q4_K_M.gguf')));
  assert.ok(!fs.existsSync(jobPath(s.env)));
  assert.deepEqual(m2.held(), []);
});

test('復原：.new 解到一半中斷 → 刪 .new；換上新資料夾、還沒提交就中斷 → 刪掉（不會變成 external）', async (t) => {
  const s = setup(t);
  let r = await crashThenRecover(t, s, 'llama-server', 'extract', {
    onCrashed: () => { // 解到一半：交易紀錄記下的暫存資料夾裡有半套
      const tmp = path.join(s.env.root, JSON.parse(fs.readFileSync(jobPath(s.env), 'utf8')).targets[0].tmp);
      fs.mkdirSync(tmp, { recursive: true });
      fs.writeFileSync(path.join(tmp, 'half.dll'), 'x');
    },
  });
  assert.equal((await statusOf(r.comp2, 'llama-server')).status, 'missing');
  assert.ok(noEngineTemp(P(s.env, 'plamo', 'llama')) && !fs.existsSync(P(s.env, 'plamo', 'llama')));
  assert.deepEqual(fs.readdirSync(P(s.env, 'downloads')).sort(), ['llama-server-cudart.zip', 'llama-server-llama-bin.zip'], '驗過的 zip 留著');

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
  await until(() => engineTemps(P(s.env, 'plamo'), 'llama').some((n) => n.includes('.imt-old-')) && !fs.existsSync(P(s.env, 'plamo', 'llama')), '舊的改名成備份');
  await sleep(30);
  const comp2 = s.make({ maintenance: C.createMaintenance() });
  await comp2.start();
  assert.equal(fs.readFileSync(P(s.env, 'plamo', 'llama', 'keep.txt'), 'utf8'), 'old');
  assert.ok(noEngineTemp(P(s.env, 'plamo', 'llama')) && noEngineTemp(P(s.env, 'plamo', 'llama')));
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

test('復原：Python 解好、換上、建 venv 時中斷 → 刪這次建的 venv 與 python\\（不會變成 TARGET_EXISTS）', async (t) => {
  const s = setup(t);
  const { comp2 } = await crashThenRecover(t, s, 'python-env', 'venv', {
    onCrashed: () => { fs.mkdirSync(P(s.env, 'whisper-venv', 'Lib'), { recursive: true }); fs.writeFileSync(P(s.env, 'whisper-venv', 'pyvenv.cfg'), 'half'); },
  });
  const st = await statusOf(comp2, 'python-env');
  assert.equal(st.status, 'missing', JSON.stringify(st));
  assert.ok(!fs.existsSync(P(s.env, 'python')) && noEngineTemp(P(s.env, 'python')) && !fs.existsSync(P(s.env, 'whisper-venv')));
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
  await crashThenRecover(t, s, 'image-render', 'selftest', {
    prep: async (c) => { await run(c, 'install', 'python-env'); },
    onCrashed: () => { s.ctl.fail.add('pip-uninstall'); }, // 解除安裝失敗：復原收不完
  });
  const comp = s.make({ maintenance: C.createMaintenance() });
  await comp.start();
  const st = await statusOf(comp, 'image-render');
  assert.equal(st.status, 'failed');
  assert.equal(st.errorCode, 'RECOVERY_INCOMPLETE');
  assert.equal(st.actions.install, true, '給「修復」（＝重新安裝）');
  assert.ok(fs.existsSync(jobPath(s.env)), '紀錄留著，下次再試');
  assert.deepEqual((await comp.describe()).recovery, { id: 'image-render' });
  await expectHttp(comp.request('install', { id: 'llama-server', confirm: true }), 409, 'COMPONENT_RECOVERY_PENDING');
  // 修好（解除安裝不再失敗）→ 安裝：先完成復原，再照常安裝
  s.ctl.fail.delete('pip-uninstall');
  await run(comp, 'install', 'image-render');
  assert.equal((await statusOf(comp, 'image-render')).status, 'installed');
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

test('啟動時沒有交易紀錄：清掉殘留的 .part、pip 暫存與引擎的暫存／備份，不動已裝好的；失敗時留下的驗過的下載與 wheels 留著', async (t) => {
  const s = setup(t);
  fs.mkdirSync(P(s.env, 'downloads', 'asr-wheels'), { recursive: true });
  fs.mkdirSync(P(s.env, 'downloads', 'asr-piptmp'), { recursive: true });
  fs.writeFileSync(P(s.env, 'downloads', 'plamo-2b-x.gguf.part'), 'x');
  fs.writeFileSync(P(s.env, 'downloads', 'asr-model.bin'), 'verified');
  fs.mkdirSync(P(s.env, 'plamo', 'llama.imt-new-0123abcd'), { recursive: true });
  fs.mkdirSync(P(s.env, 'plamo', 'llama'), { recursive: true });
  fs.writeFileSync(P(s.env, 'plamo', 'llama', 'llama-server.exe'), 'x');
  fs.mkdirSync(P(s.env, 'models', 'whisper', 'large-v3-turbo.imt-old-89abcdef'), { recursive: true });
  fs.mkdirSync(P(s.env, 'python.imt-new-deadbeef'), { recursive: true });
  const comp = s.make();
  await comp.start();
  assert.deepEqual(fs.readdirSync(P(s.env, 'downloads')).sort(), ['asr-model.bin', 'asr-wheels']);
  assert.ok(noEngineTemp(P(s.env, 'plamo', 'llama')) && noEngineTemp(P(s.env, 'models', 'whisper', 'large-v3-turbo')) && noEngineTemp(P(s.env, 'python')), '引擎專用名稱的殘留清掉');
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

// ---------------------------------------------------------------------------
// 第三包的修正（F1–F8）
// ---------------------------------------------------------------------------

test('F3 語音辨識的自檢涵蓋 worker 真的會用到的匯入：onnxruntime 匯入失敗 → 不顯示「已安裝」、照失敗還原', async (t) => {
  const { env, ctl, comp } = await withPython(t);
  ctl.fail.add('import-onnxruntime');
  await run(comp, 'install', 'asr');
  const s = await statusOf(comp, 'asr');
  assert.notEqual(s.status, 'installed');
  assert.equal(s.errorCode, 'COMPONENT_SELFTEST_FAILED');
  assert.ok(!readState(env).components.asr);
  assert.deepEqual(H.readSite(env.root), { pip: '24.0' }, '還原：這次裝的套件都拿掉');
  assert.ok(!fs.existsSync(P(env, 'models', 'whisper', 'large-v3-turbo')));
  const codes = H.toolLog(ctl).filter((l) => l.tool === 'selftest').map((l) => l.args[l.args.length - 1]);
  assert.ok(codes.some((c) => /\bimport faster_whisper, onnxruntime, ctranslate2\b/.test(c) && /from faster_whisper\.vad import get_speech_timestamps/.test(c)), JSON.stringify(codes));
  ctl.fail.delete('import-onnxruntime');
  await run(comp, 'install', 'asr');
  assert.equal((await statusOf(comp, 'asr')).status, 'installed');
});

test('F4 使用者自己放的 plamo\\llama\\（llama-server.exe 在子資料夾、沒有紀錄）→ TARGET_EXISTS、安裝被擋、內容原封不動；空資料夾不擋', async (t) => {
  const { env, make } = setup(t);
  fs.mkdirSync(P(env, 'plamo', 'llama', 'sub'), { recursive: true });
  fs.writeFileSync(P(env, 'plamo', 'llama', 'sub', 'llama-server.exe'), 'mine');
  const comp = make();
  const s = await statusOf(comp, 'llama-server');
  assert.equal(s.status, 'blocked');
  assert.deepEqual(s.blockers, ['TARGET_EXISTS']);
  assert.equal(s.actions.install, false);
  const hitsFrom = fake.hits.length;
  await expectHttp(comp.request('install', { id: 'llama-server', confirm: true }), 409, 'COMPONENT_BLOCKED');
  assert.deepEqual(fake.hits.slice(hitsFrom), [], '沒有下載');
  assert.deepEqual(fs.readdirSync(P(env, 'plamo', 'llama')), ['sub']);
  assert.equal(fs.readFileSync(P(env, 'plamo', 'llama', 'sub', 'llama-server.exe'), 'utf8'), 'mine');
  assert.ok(!fs.existsSync(jobPath(env)));

  fs.rmSync(P(env, 'plamo', 'llama'), { recursive: true });
  fs.mkdirSync(P(env, 'plamo', 'llama'));
  const comp2 = make();
  assert.equal((await statusOf(comp2, 'llama-server')).status, 'missing', '空資料夾不擋');
  await run(comp2, 'install', 'llama-server');
  assert.equal((await statusOf(comp2, 'llama-server')).status, 'installed');
});

test('F4 壞掉的 whisper-venv（沒有 Scripts\\python.exe、沒有紀錄）→ Python 環境 TARGET_EXISTS、安裝被擋、內容原封不動', async (t) => {
  const { env, make, ctl } = setup(t);
  fs.mkdirSync(P(env, 'whisper-venv', 'Lib', 'site-packages'), { recursive: true });
  fs.writeFileSync(P(env, 'whisper-venv', 'pyvenv.cfg'), 'home = elsewhere\n');
  fs.writeFileSync(P(env, 'whisper-venv', 'Lib', 'site-packages', 'mine.py'), 'x');
  const comp = make();
  const s = await statusOf(comp, 'python-env');
  assert.equal(s.status, 'blocked');
  assert.deepEqual(s.blockers, ['TARGET_EXISTS']);
  await expectHttp(comp.request('install', { id: 'python-env', confirm: true }), 409, 'COMPONENT_BLOCKED');
  assert.equal(fs.readFileSync(P(env, 'whisper-venv', 'pyvenv.cfg'), 'utf8'), 'home = elsewhere\n');
  assert.ok(fs.existsSync(P(env, 'whisper-venv', 'Lib', 'site-packages', 'mine.py')));
  assert.ok(!fs.existsSync(P(env, 'python')));
  assert.deepEqual(H.toolLog(ctl).filter((l) => l.tool !== 'selftest'), [], '沒有跑解壓、venv');
  // 空的 whisper-venv 不擋
  fs.rmSync(P(env, 'whisper-venv'), { recursive: true });
  fs.mkdirSync(P(env, 'whisper-venv'));
  assert.equal((await statusOf(make(), 'python-env')).status, 'missing');
});

test('F4 半套的 Whisper 模型資料夾（使用者放的、沒有 installed.json）→ 語音辨識 TARGET_EXISTS、不動它；引擎自己放的（有 installed.json）不擋', async (t) => {
  const { env, ctl, comp, make } = await withPython(t);
  const dir = P(env, 'models', 'whisper', 'large-v3-turbo');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'model.bin'), 'user-half');
  const s = await statusOf(comp, 'asr');
  assert.equal(s.status, 'blocked');
  assert.deepEqual(s.blockers, ['TARGET_EXISTS']);
  const logFrom = H.toolLog(ctl).length;
  await expectHttp(comp.request('install', { id: 'asr', confirm: true }), 409, 'COMPONENT_BLOCKED');
  assert.deepEqual(fs.readdirSync(dir), ['model.bin']);
  assert.equal(fs.readFileSync(path.join(dir, 'model.bin'), 'utf8'), 'user-half');
  assert.ok(!H.toolLog(ctl).slice(logFrom).some((l) => l.tool.startsWith('pip-download') || l.tool === 'pip-install'));

  // 引擎上次放的（Python 環境重裝後語音辨識的紀錄作廢，但資料夾裡有引擎寫的 installed.json）→ 可以重裝、換掉
  fs.writeFileSync(path.join(dir, 'installed.json'), JSON.stringify({ model: 'large-v3-turbo', files: [{ path: 'model.bin', size: 9 }] }));
  const comp2 = make();
  assert.equal((await statusOf(comp2, 'asr')).status, 'missing');
  await run(comp2, 'install', 'asr');
  assert.equal((await statusOf(comp2, 'asr')).status, 'installed');
  assert.equal(fs.readFileSync(path.join(dir, 'model.bin'), 'utf8'), 'MODEL-BINARY');
});

test('F5 下載中途失敗 → 驗過的檔留著、半截檔刪掉；再裝一次 → 那個檔不再請求；檔被改壞 → 重新下載；開始別的工作時清掉', async (t) => {
  const { env, make } = setup(t);
  const comp = make();
  const cudart = 'github.com/ggml-org/llama.cpp/releases/download/b1/cudart.zip';
  const llama = 'github.com/ggml-org/llama.cpp/releases/download/b1/llama-bin.zip';
  withRoutes(t, [[cudart, { status: 500 }]]);
  await run(comp, 'install', 'llama-server');
  const s = await statusOf(comp, 'llama-server');
  assert.equal(s.errorCode, 'COMPONENT_DOWNLOAD_FAILED');
  assert.deepEqual(fs.readdirSync(P(env, 'downloads')), ['llama-server-llama-bin.zip']);
  assert.ok(!fs.existsSync(jobPath(env)));

  fake.routes.set(cudart, originalRoutes.get(cudart));
  let hitsFrom = fake.hits.length;
  await run(comp, 'install', 'llama-server');
  assert.equal((await statusOf(comp, 'llama-server')).status, 'installed');
  assert.deepEqual(fake.hits.slice(hitsFrom), [cudart], '留著的 llama-bin.zip 沒有再下載');
  assert.ok(downloadsEmpty(env), '成功後清掉');
  await run(comp, 'remove', 'llama-server');

  // 留著的檔被改壞（大小一樣、內容不同）→ 雜湊不符就重新下載
  withRoutes(t, [[cudart, { status: 500 }]]);
  await run(comp, 'install', 'llama-server');
  const kept = P(env, 'downloads', 'llama-server-llama-bin.zip');
  const buf = fs.readFileSync(kept);
  buf[0] ^= 1;
  fs.writeFileSync(kept, buf);
  fake.routes.set(cudart, originalRoutes.get(cudart));
  hitsFrom = fake.hits.length;
  await run(comp, 'install', 'llama-server');
  assert.equal((await statusOf(comp, 'llama-server')).status, 'installed');
  assert.deepEqual(fake.hits.slice(hitsFrom), [llama, cudart]);
  await run(comp, 'remove', 'llama-server');

  // 開始別的元件的工作：上次留下的下載清掉
  withRoutes(t, [[cudart, { status: 500 }]]);
  await run(comp, 'install', 'llama-server');
  assert.ok(fs.existsSync(kept));
  await run(comp, 'install', 'python-env');
  assert.ok(downloadsEmpty(env), '不屬於這次工作的下載清掉');
});

test('F5 沿用留著的檔時進度照算；取消 → downloads\\ 清空（含上次留下的）', async (t) => {
  const { env, make, maintenance } = setup(t);
  const comp = make();
  const cudart = 'github.com/ggml-org/llama.cpp/releases/download/b1/cudart.zip';
  withRoutes(t, [[cudart, { status: 500 }]]);
  await run(comp, 'install', 'llama-server');
  assert.deepEqual(fs.readdirSync(P(env, 'downloads')), ['llama-server-llama-bin.zip']);
  fake.routes.set(cudart, { hang: true, body: H.FILES.cudartZip });
  await comp.request('install', { id: 'llama-server', confirm: true });
  await until(() => fs.readdirSync(P(env, 'downloads')).some((n) => n.endsWith('.part')), '.part 出現');
  const d = await comp.describe();
  assert.equal(d.job.progress.total, H.FILES.llamaZip.length + H.FILES.cudartZip.length);
  assert.ok(d.job.progress.done >= H.FILES.llamaZip.length, `沿用的檔算進進度：${JSON.stringify(d.job.progress)}`);
  await comp.request('cancel', { id: 'llama-server' });
  await comp._jobPromise();
  assert.ok(downloadsEmpty(env), '取消後不留東西');
  assert.equal((await statusOf(comp, 'llama-server')).status, 'missing');
  assert.deepEqual(maintenance.held(), []);
});

test('F5 pip download 沒有總時限：一直有進度（wheels 資料夾在長大）就不逾時；連續一段時間沒有進度（沒有輸出、資料夾沒變）才逾時', async (t) => {
  const { env, ctl, comp } = await withPython(t, { limits: { recoveryPollMs: 10, recoveryWaitMs: 200, pipDownloadIdleMs: 800, progressPollMs: 50 } });
  ctl.delay['pip-download-trickle'] = 2500; // 總時間超過 idle 上限三倍，但一直有進度
  await run(comp, 'install', 'image-render');
  assert.equal((await statusOf(comp, 'image-render')).status, 'installed');
  await run(comp, 'remove', 'image-render');
  delete ctl.delay['pip-download-trickle'];
  ctl.delay['pip-download'] = 2500; // 沒有輸出、沒有進度
  const t0 = Date.now();
  await run(comp, 'install', 'image-render');
  const s = await statusOf(comp, 'image-render');
  assert.equal(s.errorCode, 'COMPONENT_PIP_FAILED');
  assert.ok(Date.now() - t0 < 2400, '沒有等到 pip 自己結束就判逾時');
  assert.deepEqual(H.readSite(env.root), { pip: '24.0' }, '環境不動');
});

test('F6 移除 pip 元件時，為了別的已安裝元件而留下的共用套件，擁有權轉給那個元件：最後 venv 裡沒有殘留', async (t) => {
  const { env, comp } = await withPython(t);
  await run(comp, 'install', 'image-render'); // numpy 記在譯圖名下
  await run(comp, 'install', 'asr');
  assert.ok(!readState(env).components.asr.packages.some((p) => p.name === 'numpy'));
  await run(comp, 'remove', 'image-render');
  assert.equal(H.readSite(env.root).numpy, '2.1.0', 'numpy 因為語音辨識的鎖定檔要用而留著');
  assert.ok(readState(env).components.asr.packages.some((p) => p.name === 'numpy' && p.version === '2.1.0'), '擁有權轉給語音辨識');
  assert.equal((await statusOf(comp, 'asr')).status, 'installed');
  await run(comp, 'remove', 'asr');
  assert.deepEqual(H.readSite(env.root), { pip: '24.0' }, '沒有紀錄外的套件留下');
});

test('F6 移除到一半中斷（已解除安裝、紀錄還沒寫）→ 復原時一樣把擁有權轉過去', async (t) => {
  const s = setup(t);
  const c0 = s.make();
  await run(c0, 'install', 'python-env');
  await run(c0, 'install', 'image-render');
  await run(c0, 'install', 'asr');
  const { comp2 } = await crashThenRecover(t, s, 'image-render', 'committing', { action: 'remove' });
  assert.ok(!('image-render' in readState(s.env).components));
  assert.ok(readState(s.env).components.asr.packages.some((p) => p.name === 'numpy'));
  await run(comp2, 'remove', 'asr');
  assert.deepEqual(H.readSite(s.env.root), { pip: '24.0' });
});

test('F7 清單的 extraSources：名稱＋https 網址才收（授權名稱、授權網址選填）；GET 帶出來；沒有就是空陣列', async (t) => {
  const env = H.makeRoot();
  t.after(() => fs.rmSync(env.dir, { recursive: true, force: true }));
  const readRequirements = (n) => fs.readFileSync(path.join(env.reqDir, n), 'utf8');
  const good = H.fullManifest();
  good.components.asr.extraSources = [
    { name: 'Whisper model', url: 'https://huggingface.co/x/y', license: 'MIT', licenseUrl: 'https://huggingface.co/x/y' },
    { name: 'NVIDIA cuDNN', url: 'https://pypi.org/project/nvidia-cudnn-cu12/' },
  ];
  const v = C.validateManifest(good, { readRequirements });
  assert.equal(v.ok, true, JSON.stringify(v.errors));
  assert.deepEqual(v.manifest.components.asr.extraSources, good.components.asr.extraSources);
  const bad = (mutate, pathRe) => {
    const m = H.fullManifest();
    m.components.asr.extraSources = [{ name: 'X', url: 'https://example.org/x' }];
    mutate(m.components.asr);
    const r = C.validateManifest(m, { readRequirements });
    assert.equal(r.ok, false, String(pathRe));
    assert.ok(r.errors.some((e) => pathRe.test(e.path)), `${pathRe} ${JSON.stringify(r.errors)}`);
  };
  bad((e) => { e.extraSources[0].url = 'http://example.org/x'; }, /asr\.extraSources\[0\]\.url/);
  bad((e) => { e.extraSources[0].url = 'javascript:alert(1)'; }, /extraSources\[0\]\.url/);
  bad((e) => { e.extraSources[0].licenseUrl = 'http://example.org/l'; }, /extraSources\[0\]\.licenseUrl/);
  bad((e) => { e.extraSources[0].mirror = 'https://x'; }, /extraSources\[0\]\.mirror/);
  bad((e) => { delete e.extraSources[0].name; }, /extraSources\[0\]\.name/);
  bad((e) => { e.extraSources[0].license = ''; }, /extraSources\[0\]\.license/);
  bad((e) => { e.extraSources = 'https://x'; }, /asr\.extraSources$/);
  bad((e) => { e.extraSources = Array.from({ length: 11 }, () => ({ name: 'X', url: 'https://example.org/x' })); }, /asr\.extraSources$/);

  const { make } = setup(t, {}, { manifest: good });
  const by = Object.fromEntries((await make().describe()).components.map((c) => [c.id, c]));
  assert.deepEqual(by.asr.extraSources, good.components.asr.extraSources);
  assert.deepEqual(by['plamo-2b'].extraSources, []);
});

// ---- F8 本機翻譯的暖機 ----
// spawn：llama-server 帶 -m（暖機）時記下行程；HTTP：假的 /health 與 /completion（不開埠、不啟動真的 llama-server）
function warmupSetup(t, { health = (n) => (n >= 2 ? 200 : 503), completion = async () => ({ status: 200, json: { content: 'こんにちは。' } }), extra = {}, cfg } = {}) {
  const served = [];
  const calls = [];
  const lines = [];
  const base = setup(t, {
    log: { info: (s) => lines.push(s), warn: (s) => lines.push(s) },
    freePort: async () => 45678,
    getConfig: () => cfg || defaultConfig(),
    warmupHttp: async (req) => {
      calls.push(req);
      if (req.pathname === '/health') return { status: health(calls.filter((c) => c.pathname === '/health').length, req), json: null };
      return completion(req);
    },
    ...extra,
  });
  const realSpawn = H.fakeSpawn(base.ctl);
  const comp = base.make({
    spawn: (cmd, args, opts) => {
      const c = realSpawn(cmd, args, opts);
      if (args.includes('-m')) served.push({ child: c, cmd, args, opts });
      return c;
    },
  });
  const warmLines = () => lines.filter((l) => l.includes('component-warmup'));
  const allExited = () => served.every((x) => x.child.exitCode !== null || x.child.signalCode !== null);
  return { ...base, comp, served, calls, lines, warmLines, allExited };
}

test('F8 裝好 llama-server（受管位置已有模型）→ 提交之後用產品的命令列暖機一次：等 /health、送一次短的 /completion、結束行程；格數照設定', async (t) => {
  const cfg = defaultConfig();
  const w = warmupSetup(t, {
    cfg: { ...cfg, plamo: { ...cfg.plamo, size: '8b', parallel: 2 } },
    extra: { childMarker: () => 'imt-inst-0123456789ab' },
  });
  fs.mkdirSync(P(w.env, 'plamo', 'models'), { recursive: true });
  fs.writeFileSync(P(w.env, 'plamo', 'models', 'plamo-3-translate-8b-Q4_K_M.gguf'), 'manual-8b');
  let phaseAtHealth = null;
  let stateAtHealth = null;
  const origHealthCount = w.calls.length;
  await w.comp.request('install', { id: 'llama-server', confirm: true });
  await until(() => w.calls.length > origHealthCount, '開始暖機');
  phaseAtHealth = (await w.comp.describe()).job;
  stateAtHealth = fs.existsSync(statePath(w.env)) ? readState(w.env).components : {};
  await w.comp._jobPromise();
  assert.equal(phaseAtHealth.phase, 'selftest', '暖機期間的階段沿用 selftest');
  assert.equal(phaseAtHealth.cancellable, false, '已提交：暖機不能取消');
  assert.ok(stateAtHealth['llama-server'], '暖機在提交之後（已經是已安裝）');
  assert.equal((await statusOf(w.comp, 'llama-server')).status, 'installed');
  assert.equal(w.served.length, 1);
  const sv = w.served[0];
  assert.equal(sv.cmd, P(w.env, 'plamo', 'llama', 'llama-server.exe'));
  assert.deepEqual(sv.args, ['-m', P(w.env, 'plamo', 'models', 'plamo-3-translate-8b-Q4_K_M.gguf'), '-ngl', '99', '-c', '8192', '-np', '2',
    '--host', '127.0.0.1', '--port', '45678', '--no-webui', '--alias', 'imt-inst-0123456789ab']);
  assert.deepEqual(sv.opts.stdio, ['ignore', 'pipe', 'pipe']);
  assert.equal(sv.opts.shell, false);
  assert.deepEqual(w.calls.map((c) => c.pathname), ['/health', '/health', '/completion']);
  const body = w.calls[2].body;
  assert.match(body.prompt, /^<\|plamo:tag\|>dataset<\|plamo:msg\|>translation<\|plamo:tag\|>input<\|plamo:msg\|>/);
  assert.equal(body.temperature, 0);
  assert.ok(body.n_predict > 0 && body.n_predict <= 32);
  assert.ok(w.calls.every((c) => c.port === 45678));
  assert.ok(w.allExited(), '暖機行程結束了');
  assert.equal(w.warmLines().length, 1);
  assert.match(w.warmLines()[0], /id=llama-server component-warmup ok=true loadMs=\d+ inferMs=\d+ ms=\d+/);
  assert.ok(!fs.existsSync(jobPath(w.env)));
});

test('F8 只有 llama-server.exe、沒有模型 → 不暖機；接著裝 PLaMo 2B → 用剛裝的那個模型暖機（設定選 8B 也一樣）', async (t) => {
  const cfg = defaultConfig();
  const w = warmupSetup(t, { cfg: { ...cfg, plamo: { ...cfg.plamo, size: '8b' } } });
  await run(w.comp, 'install', 'llama-server');
  assert.equal((await statusOf(w.comp, 'llama-server')).status, 'installed');
  assert.equal(w.served.length, 0, '只有一邊：不暖機');
  assert.deepEqual(w.calls, []);
  await run(w.comp, 'install', 'plamo-2b');
  assert.equal((await statusOf(w.comp, 'plamo-2b')).status, 'installed');
  assert.equal(w.served.length, 1);
  assert.equal(w.served[0].args[1], P(w.env, 'plamo', 'models', 'plamo-3-translate-2b-Q4_K_M.gguf'));
  const np = cfg.plamo.parallel; // 設定的格數（預設設定的值）
  assert.deepEqual(w.served[0].args.slice(4, 8), ['-c', String(4096 * np), '-np', String(np)], '格數照設定');
  assert.ok(w.allExited());
  assert.match(w.warmLines().pop(), /id=plamo-2b component-warmup ok=true/);
});

test('F8 暖機失敗不算安裝失敗：/health 一直不是 200（上限到）、/completion 回錯 → 照常提交，寫一行 ok=false 紀錄，行程收掉', async (t) => {
  const w = warmupSetup(t, { health: () => 503, extra: { limits: { recoveryPollMs: 10, recoveryWaitMs: 200, warmupHealthMs: 300, warmupPollMs: 20 } } });
  await run(w.comp, 'install', 'llama-server');
  await run(w.comp, 'install', 'plamo-2b');
  assert.equal((await statusOf(w.comp, 'plamo-2b')).status, 'installed');
  assert.match(w.warmLines().pop(), /id=plamo-2b component-warmup ok=false reason=health-timeout ms=\d+/);
  assert.ok(w.allExited());
  assert.ok(readState(w.env).components['plamo-2b']);

  const w2 = warmupSetup(t, { completion: async () => ({ status: 500, json: null }) });
  await run(w2.comp, 'install', 'llama-server');
  await run(w2.comp, 'install', 'plamo-2b');
  assert.equal((await statusOf(w2.comp, 'plamo-2b')).status, 'installed');
  assert.match(w2.warmLines().pop(), /ok=false reason=infer-status-500 loadMs=\d+ inferMs=\d+/);
  assert.ok(w2.allExited());
});

test('F8 沒有實例 marker（childMarker 回空值）→ 不啟動暖機行程（之後認不出來、清不掉），照常提交', async (t) => {
  const w = warmupSetup(t, { extra: { childMarker: () => null } });
  await run(w.comp, 'install', 'llama-server');
  await run(w.comp, 'install', 'plamo-2b');
  assert.equal((await statusOf(w.comp, 'plamo-2b')).status, 'installed');
  assert.equal(w.served.length, 0);
  assert.match(w.warmLines().pop(), /ok=false reason=no-instance/);
});

// ---------------------------------------------------------------------------
// 第二輪修正（R1–R9）
// ---------------------------------------------------------------------------

test('R1 使用者自己的 plamo\\llama.old（沒有紀錄）：裝 llama-server 失敗、成功各一次，那個資料夾都原封不動', async (t) => {
  const { env, make, ctl } = setup(t);
  const old = P(env, 'plamo', 'llama.old');
  fs.mkdirSync(old, { recursive: true });
  fs.writeFileSync(path.join(old, 'mine.txt'), 'mine');
  const comp = make();
  ctl.fail.add('llama-version'); // 自檢失敗 → 還原
  await run(comp, 'install', 'llama-server');
  ctl.fail.delete('llama-version');
  assert.equal((await statusOf(comp, 'llama-server')).errorCode, 'COMPONENT_SELFTEST_FAILED');
  assert.ok(!fs.existsSync(P(env, 'plamo', 'llama')), '還原時沒有把使用者的 llama.old 搬回受管位置');
  assert.deepEqual(fs.readdirSync(old), ['mine.txt']);
  await run(comp, 'install', 'llama-server');
  assert.equal((await statusOf(comp, 'llama-server')).status, 'installed');
  assert.deepEqual(fs.readdirSync(old), ['mine.txt'], '成功後的清理沒有刪掉使用者的 llama.old');
  assert.equal(fs.readFileSync(path.join(old, 'mine.txt'), 'utf8'), 'mine');
});

test('R1 使用者自己的 whisper-venv.old 在：移除 Python 環境照常成功，那個資料夾不動', async (t) => {
  const { env, comp } = await withPython(t);
  const old = P(env, 'whisper-venv.old');
  fs.mkdirSync(old, { recursive: true });
  fs.writeFileSync(path.join(old, 'keep.txt'), 'keep');
  await run(comp, 'remove', 'python-env');
  const s = await statusOf(comp, 'python-env');
  assert.equal(s.status, 'missing', JSON.stringify(s));
  assert.equal(s.errorCode, null);
  assert.ok(!fs.existsSync(P(env, 'whisper-venv')) && !fs.existsSync(P(env, 'python')));
  assert.equal(fs.readFileSync(path.join(old, 'keep.txt'), 'utf8'), 'keep');
  assert.ok(!fs.existsSync(jobPath(env)));
});

test('R1 啟動清理不刪使用者的 python.new、llama.new（沒有交易紀錄認領的不是引擎的）', async (t) => {
  const s = setup(t);
  for (const d of [P(s.env, 'python.new'), P(s.env, 'plamo', 'llama.new')]) {
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'mine.txt'), 'mine');
  }
  const comp = s.make();
  await comp.start();
  assert.ok(fs.existsSync(P(s.env, 'python.new', 'mine.txt')));
  assert.ok(fs.existsSync(P(s.env, 'plamo', 'llama.new', 'mine.txt')));
});

test('R1 要換上的位置在檢查之後才冒出沒有紀錄的東西 → 換上前再確認一次、擋下（COMPONENT_BLOCKED），使用者的檔不動', async (t) => {
  const { env, make } = setup(t, {
    testHooks: {
      onPhase: (p, j) => {
        if (p === 'download' && j.id === 'llama-server') {
          fs.mkdirSync(P(env, 'plamo', 'llama'), { recursive: true });
          fs.writeFileSync(P(env, 'plamo', 'llama', 'mine.txt'), 'mine');
        }
      },
    },
  });
  const comp = make();
  await run(comp, 'install', 'llama-server');
  const s = await statusOf(comp, 'llama-server');
  assert.equal(s.errorCode, 'COMPONENT_BLOCKED', JSON.stringify(s));
  assert.deepEqual(fs.readdirSync(P(env, 'plamo', 'llama')), ['mine.txt']);
  assert.equal(fs.readFileSync(P(env, 'plamo', 'llama', 'mine.txt'), 'utf8'), 'mine');
});

test('R1 原始的檔案系統錯誤碼（EPERM 等）對應成 COMPONENT_*，不直接露出', async (t) => {
  const { make } = setup(t, {
    testHooks: { onPhase: (p, j) => { if (p === 'removing' && j.id === 'plamo-2b') throw Object.assign(new Error('locked'), { code: 'EPERM' }); } },
  });
  const comp = make();
  await run(comp, 'install', 'llama-server');
  await run(comp, 'install', 'plamo-2b');
  await run(comp, 'remove', 'plamo-2b');
  const s = await statusOf(comp, 'plamo-2b');
  assert.equal(s.errorCode, 'COMPONENT_FILE_LOCKED', JSON.stringify(s));
});

test('R2 暖機中關伺服器 → 只收掉暖機行程；元件維持已安裝、下載照成功的規則清掉、沒有留下交易紀錄', async (t) => {
  const w = warmupSetup(t, { health: () => 503 });
  await run(w.comp, 'install', 'llama-server');
  await w.comp.request('install', { id: 'plamo-2b', confirm: true });
  await until(() => w.calls.length > 0, '開始暖機');
  await w.comp.close();
  assert.ok(w.allExited(), '暖機行程收掉');
  assert.ok(readState(w.env).components['plamo-2b'], '已提交');
  assert.ok(fs.existsSync(P(w.env, 'plamo', 'models', 'plamo-3-translate-2b-Q4_K_M.gguf')));
  assert.equal((await statusOf(w.comp, 'plamo-2b')).status, 'installed');
  assert.ok(downloadsEmpty(w.env));
  assert.ok(!fs.existsSync(jobPath(w.env)));
  assert.match(w.warmLines().pop(), /ok=false reason=cancelled/);
});

test('R3 語音辨識自檢失敗（模型檔已搬進資料夾）→ 模型檔搬回 downloads\\；再裝一次不再請求', async (t) => {
  const { env, ctl, comp } = await withPython(t);
  ctl.fail.add('selftest');
  await run(comp, 'install', 'asr');
  ctl.fail.delete('selftest');
  assert.equal((await statusOf(comp, 'asr')).errorCode, 'COMPONENT_SELFTEST_FAILED');
  const names = fs.readdirSync(P(env, 'downloads'));
  for (const n of C.WHISPER_MODEL_FILES) assert.ok(names.includes(`asr-${n}`), `${n}：${JSON.stringify(names)}`);
  assert.ok(!fs.existsSync(P(env, 'models', 'whisper', 'large-v3-turbo')));
  const hitsFrom = fake.hits.length;
  await run(comp, 'install', 'asr');
  assert.equal((await statusOf(comp, 'asr')).status, 'installed');
  assert.deepEqual(fake.hits.slice(hitsFrom).filter((h) => h.startsWith('huggingface.co')), [], '模型檔沒有再下載');
});

test('R3 PLaMo 模型換上後、提交前中斷 → 啟動復原把檔搬回 downloads\\；再裝一次不再請求', async (t) => {
  const s = setup(t);
  const { comp2 } = await crashThenRecover(t, s, 'plamo-2b', 'selftest', { prep: async (c) => { await run(c, 'install', 'llama-server'); } });
  assert.ok(!fs.existsSync(P(s.env, 'plamo', 'models', 'plamo-3-translate-2b-Q4_K_M.gguf')));
  assert.deepEqual(fs.readdirSync(P(s.env, 'downloads')), ['plamo-2b-plamo-2b.gguf']);
  const hitsFrom = fake.hits.length;
  await run(comp2, 'install', 'plamo-2b');
  assert.equal((await statusOf(comp2, 'plamo-2b')).status, 'installed');
  assert.deepEqual(fake.hits.slice(hitsFrom), []);
});

test('R4 pip download／install 都帶 --no-cache-dir（--isolated 不會關掉使用者的 HTTP 快取）', async (t) => {
  const { ctl, comp } = await withPython(t);
  await run(comp, 'install', 'image-render');
  const pips = H.toolLog(ctl).filter((l) => l.tool === 'pip-download' || l.tool === 'pip-install');
  assert.deepEqual(pips.map((l) => l.tool).sort(), ['pip-download', 'pip-install']);
  for (const l of pips) assert.ok(l.args.includes('--no-cache-dir'), `不加 --no-cache-dir 會在使用者電腦的 pip 快取多留約 1.5 GB：${l.tool} ${JSON.stringify(l.args)}`);
});

test('R5 LOW_DISK 扣掉已保留的下載：重試時大半已在磁碟上就不擋', async (t) => {
  let free = 1e12;
  const { env, make } = setup(t, { diskFree: () => free });
  const comp = make();
  const cudart = 'github.com/ggml-org/llama.cpp/releases/download/b1/cudart.zip';
  withRoutes(t, [[cudart, { status: 500 }]]);
  await run(comp, 'install', 'llama-server');
  assert.ok(fs.existsSync(P(env, 'downloads', 'llama-server-llama-bin.zip')));
  // 剩餘空間：夠「還沒下載的 cudart＋安裝後大小＋1 GB」，不夠整包重新下載
  free = 1024 ** 3 + 1000 + H.FILES.cudartZip.length + 1;
  const s = await statusOf(comp, 'llama-server');
  assert.ok(!s.blockers.includes('LOW_DISK'), JSON.stringify(s.blockers));
  assert.equal(s.actions.install, true);
});

test('R6 暖機行程在收尾期限內沒結束 → 不清掉行程紀錄（交易紀錄留著），元件已提交；之後的啟動復原把它收掉', async (t) => {
  const w = warmupSetup(t, {
    extra: { killTree: async () => { /* 收不掉 */ }, limits: { recoveryPollMs: 10, recoveryWaitMs: 50, warmupKillWaitMs: 100 } },
  });
  t.after(() => { for (const x of w.served) { try { x.child.kill(); } catch { /* 已結束 */ } } });
  await run(w.comp, 'install', 'llama-server');
  await run(w.comp, 'install', 'plamo-2b');
  assert.equal((await statusOf(w.comp, 'plamo-2b')).status, 'installed');
  assert.ok(readState(w.env).components['plamo-2b']);
  assert.ok(fs.existsSync(jobPath(w.env)), '交易紀錄留著（待收尾）');
  const j = JSON.parse(fs.readFileSync(jobPath(w.env), 'utf8'));
  assert.equal(j.child && j.child.pid, w.served[0].child.pid, '行程紀錄沒有被清掉');
  const killed = [];
  const comp2 = w.make({
    listProcesses: async () => (killed.length ? [] : [{ pid: j.child.pid, createdAt: j.child.startedAt }]),
    killProcess: async (pid) => { killed.push(pid); try { w.served[0].child.kill(); } catch { /* 已結束 */ } },
  });
  await comp2.start();
  assert.deepEqual(killed, [j.child.pid]);
  assert.ok(!fs.existsSync(jobPath(w.env)));
  assert.equal((await statusOf(comp2, 'plamo-2b')).status, 'installed', '復原不會把已提交的元件還原');
});

test('R7 暖機收尾呼叫 killTree 時帶 spawnedAt（Windows 上才不會記「缺啟動時間」的假警告）', async (t) => {
  const got = [];
  const w = warmupSetup(t, { extra: { killTree: async (child, opts) => { got.push(opts || {}); try { child.kill(); } catch { /* 已結束 */ } } } });
  await run(w.comp, 'install', 'llama-server');
  await run(w.comp, 'install', 'plamo-2b');
  assert.equal(w.served.length, 1);
  assert.ok(got.some((o) => Number.isFinite(o.spawnedAt) && o.log), JSON.stringify(got.map((o) => Object.keys(o))));
});

test('R8 預先存在的空 whisper-venv\\ ＋ Python 環境安裝失敗 → 還原時連填進去的 venv 一起拿掉（不會變成 external 卡住）', async (t) => {
  const { env, make, ctl } = setup(t);
  fs.mkdirSync(P(env, 'whisper-venv'));
  const comp = make();
  ctl.fail.add('selftest');
  await run(comp, 'install', 'python-env');
  ctl.fail.delete('selftest');
  const s = await statusOf(comp, 'python-env');
  assert.equal(s.errorCode, 'COMPONENT_SELFTEST_FAILED');
  assert.notEqual(s.status, 'external');
  assert.ok(!fs.existsSync(P(env, 'whisper-venv', 'Scripts', 'python.exe')));
  assert.equal(s.actions.install, true);
});

test('R9 Python 環境安裝到一半（venv 已建、還沒提交）時讀狀態：圖片套件、語音辨識不會顯示成 external', async (t) => {
  let seen = null;
  let comp = null;
  const { make } = setup(t, {
    testHooks: {
      onPhase: async (p, j) => {
        if (p === 'selftest' && j.id === 'python-env') seen = Object.fromEntries((await comp.describe()).components.map((c) => [c.id, c]));
      },
    },
  });
  comp = make();
  await run(comp, 'install', 'python-env');
  assert.ok(seen, '有讀到中間狀態');
  assert.equal(seen['python-env'].status, 'installing');
  for (const id of ['image-render', 'asr']) {
    assert.notEqual(seen[id].status, 'external', id);
    assert.ok(!seen[id].blockers.includes('EXTERNAL_ENV'), `${id} ${JSON.stringify(seen[id].blockers)}`);
  }
  assert.equal((await statusOf(comp, 'image-render')).status, 'missing', '裝完後照常');
});

// ---------------------------------------------------------------------------
// 第三輪（T1–T7）
// ---------------------------------------------------------------------------

test('T1 舊格式的交易紀錄（targets 沒有 tmp／bak）：提交前、cleanup 階段的復原都能做完', async (t) => {
  const s = setup(t);
  const llama = path.join('plamo', 'llama');
  // 提交前（selftest）：新資料夾已換上、目標原本不存在 → 拿掉
  fs.mkdirSync(P(s.env, 'plamo', 'llama'), { recursive: true });
  fs.writeFileSync(P(s.env, 'plamo', 'llama', 'llama-server.exe'), 'x');
  fs.mkdirSync(P(s.env, 'components'), { recursive: true });
  fs.writeFileSync(jobPath(s.env), JSON.stringify({ v: 1, id: 'llama-server', action: 'install', phase: 'selftest', written: true,
    targets: [{ path: llama, kind: 'dir', existed: false, swapped: true }] }));
  const c1 = s.make({ maintenance: C.createMaintenance() });
  await c1.start();
  assert.ok(!fs.existsSync(jobPath(s.env)), '復原做完');
  assert.ok(!fs.existsSync(P(s.env, 'plamo', 'llama')));
  assert.equal((await statusOf(c1, 'llama-server')).status, 'missing');
  // cleanup 階段：補寫紀錄、刪掉那份紀錄自己認領的 <目標>.old
  fs.mkdirSync(P(s.env, 'plamo', 'llama'), { recursive: true });
  fs.writeFileSync(P(s.env, 'plamo', 'llama', 'llama-server.exe'), 'x');
  fs.mkdirSync(P(s.env, 'plamo', 'llama.old'), { recursive: true });
  fs.writeFileSync(jobPath(s.env), JSON.stringify({ v: 1, id: 'llama-server', action: 'install', phase: 'cleanup', written: true,
    commit: { version: 'b1', installedAt: '2026-12-11T00:00:00.000Z' }, targets: [{ path: llama, kind: 'dir', existed: true, swapped: true }] }));
  const c2 = s.make({ maintenance: C.createMaintenance() });
  await c2.start();
  assert.ok(!fs.existsSync(jobPath(s.env)), '復原做完');
  assert.ok(readState(s.env).components['llama-server']);
  assert.ok(!fs.existsSync(P(s.env, 'plamo', 'llama.old')));
  assert.equal((await statusOf(c2, 'llama-server')).status, 'installed');
});

test('T2 交易紀錄的 tag 不合格式（含 ..\\）：移除的復原不會刪到根目錄外面', async (t) => {
  const s = setup(t);
  const c0 = s.make();
  await run(c0, 'install', 'llama-server');
  await run(c0, 'install', 'plamo-2b');
  const victim = path.join(s.env.dir, 'victim');
  fs.mkdirSync(victim, { recursive: true });
  fs.writeFileSync(path.join(victim, 'keep.txt'), 'keep');
  const sep = path.sep;
  fs.writeFileSync(jobPath(s.env), JSON.stringify({ v: 1, id: 'plamo-2b', action: 'remove', phase: 'removing', written: true,
    tag: `${sep}..${sep}..${sep}..${sep}..${sep}victim`, remove: { kind: 'file' } }));
  const c1 = s.make({ maintenance: C.createMaintenance() });
  await c1.start();
  assert.equal(fs.readFileSync(path.join(victim, 'keep.txt'), 'utf8'), 'keep', '根目錄外的東西沒被刪');
  assert.ok(!fs.existsSync(P(s.env, 'plamo', 'models', 'plamo-3-translate-2b-Q4_K_M.gguf')), '移除照常做完');
  assert.ok(!fs.existsSync(jobPath(s.env)));
});

test('T3 在 extract 階段才冒出使用者的資料夾（加入目標之後）→ 換上的當下再確認、擋下，那個資料夾原封不動', async (t) => {
  const { env, make } = setup(t, {
    testHooks: {
      onPhase: (p, j) => {
        if (p === 'extract' && j.id === 'llama-server') {
          fs.mkdirSync(P(env, 'plamo', 'llama'), { recursive: true });
          fs.writeFileSync(P(env, 'plamo', 'llama', 'mine.txt'), 'mine');
        }
      },
    },
  });
  const comp = make();
  await run(comp, 'install', 'llama-server');
  const s = await statusOf(comp, 'llama-server');
  assert.notEqual(s.status, 'installed');
  assert.equal(s.errorCode, 'COMPONENT_BLOCKED', JSON.stringify(s));
  assert.deepEqual(fs.readdirSync(P(env, 'plamo', 'llama')), ['mine.txt']);
  assert.equal(fs.readFileSync(P(env, 'plamo', 'llama', 'mine.txt'), 'utf8'), 'mine');
});

test('T4 搬回下載夾失敗一次、舊檔已還原回目標之後再跑復原 → 舊的模型檔完整（不會被當成這次的下載搬走）', async (t) => {
  const s = setup(t);
  const target = P(s.env, 'plamo', 'models', 'plamo-3-translate-2b-Q4_K_M.gguf');
  await crashThenRecover(t, s, 'plamo-2b', 'selftest', {
    prep: async (c) => {
      await run(c, 'install', 'llama-server');
      await run(c, 'install', 'plamo-2b');
      // 修復的情境：紀錄的大小對不上（壞了），目標裡是舊檔
      const st = readState(s.env);
      st.components['plamo-2b'].size = 999;
      fs.writeFileSync(statePath(s.env), JSON.stringify(st));
      fs.writeFileSync(target, 'OLD');
    },
    onCrashed: () => { // 下載夾變成一個檔：搬回一定失敗
      fs.rmSync(P(s.env, 'downloads'), { recursive: true, force: true });
      fs.writeFileSync(P(s.env, 'downloads'), 'not a dir');
    },
  });
  assert.equal(fs.readFileSync(target, 'utf8'), 'OLD', '第一次復原：舊檔還原回目標');
  fs.rmSync(P(s.env, 'downloads'), { force: true });
  const c3 = s.make({ maintenance: C.createMaintenance() });
  await c3.start();
  assert.equal(fs.readFileSync(target, 'utf8'), 'OLD', '再跑一次復原：舊檔仍在');
  assert.ok(!fs.existsSync(P(s.env, 'downloads', 'plamo-2b-plamo-2b.gguf')), '舊檔沒有被搬進下載夾');
  assert.ok(!fs.existsSync(jobPath(s.env)));
});

test('T5 別的元件留下、開工時會被清掉的下載算回可用空間（不因此被 LOW_DISK 擋）', async (t) => {
  let free = 1e12;
  const { env, make } = setup(t, { diskFree: () => free });
  const comp = make();
  withRoutes(t, [['github.com/ggml-org/llama.cpp/releases/download/b1/cudart.zip', { status: 500 }]]);
  await run(comp, 'install', 'llama-server'); // llama-bin.zip 留在下載夾
  assert.ok(fs.existsSync(P(env, 'downloads', 'llama-server-llama-bin.zip')));
  // 裝 Python 環境時這個 zip 會被清掉：剩餘空間差它一點不夠，算回去就夠
  free = 1024 ** 3 + 1000 + H.FILES.pythonNupkg.length + 1 - H.FILES.llamaZip.length;
  const s = await statusOf(comp, 'python-env');
  assert.ok(!s.blockers.includes('LOW_DISK'), JSON.stringify(s.blockers));
});

test('T6 提交之後不能取消：暖機中按取消 → 409 COMPONENT_NOT_CANCELLABLE（不記下延後取消）、沒有取消鈕；元件照常裝好', async (t) => {
  const w = warmupSetup(t, { health: () => 503, extra: { limits: { recoveryPollMs: 10, recoveryWaitMs: 200, warmupHealthMs: 600, warmupPollMs: 20 } } });
  await run(w.comp, 'install', 'llama-server');
  await w.comp.request('install', { id: 'plamo-2b', confirm: true });
  await until(() => w.calls.length > 0, '開始暖機');
  const c = await statusOf(w.comp, 'plamo-2b');
  assert.equal(c.job.cancellable, false);
  assert.equal(c.actions.cancel, false, '設定頁不出現取消鈕');
  await expectHttp(w.comp.request('cancel', { id: 'plamo-2b' }), 409, 'COMPONENT_NOT_CANCELLABLE');
  assert.equal((await w.comp.describe()).job.cancelRequested, false, '沒有記下延後取消');
  await w.comp._jobPromise();
  const s = await statusOf(w.comp, 'plamo-2b');
  assert.equal(s.status, 'installed');
  assert.equal(s.errorCode, null);
  assert.match(w.warmLines().pop(), /reason=health-timeout/, '暖機照自己的期限結束，不是被取消');
});

test('T7 runTool 收尾（取消 pip download）呼叫 killTree 時帶 spawnedAt', async (t) => {
  const got = [];
  const { ctl, comp } = await withPython(t, { killTree: async (child, opts) => { got.push(opts || {}); try { child.kill(); } catch { /* 已結束 */ } } });
  ctl.delay['pip-download'] = 5000;
  await comp.request('install', { id: 'image-render', confirm: true });
  await until(async () => (await comp.describe()).job?.phase === 'pip-download', 'pip-download');
  await comp.request('cancel', { id: 'image-render' });
  await comp._jobPromise();
  assert.ok(got.length > 0);
  assert.ok(got.every((o) => Number.isFinite(o.spawnedAt) && o.log), JSON.stringify(got.map((o) => Object.keys(o))));
});

// ---------------------------------------------------------------------------
// Haas-ja（speech.cpp＋Haas-ja 模型，plans/yakuru-components-memory.md 的 A133）與 PLaMo 31B（A130）
// ---------------------------------------------------------------------------

const HAAS_GGUF = Buffer.from('GGUF-HAAS-JA-MODEL');
const haasZip = (entries) => Buffer.from(JSON.stringify({ fakezip: true, entries }));
let haasSeq = 0;
// 測試清單加上 haas-ja（一個 zip＋一個 gguf），路由放到假 HTTPS 上（每次不同路徑，不互相蓋掉）
function withHaas(t, zip, { gguf = HAAS_GGUF } = {}) {
  const n = ++haasSeq;
  const m = H.fullManifest();
  const zipPath = `/nyosegawa/speech.cpp/releases/download/v0.17.0-t${n}/speech-0.17.0-windows-x64-vulkan.zip`;
  const ggufPath = `/x/haas/resolve/r${n}/Haas-616M-ja-v1.0-Q8_0.gguf`;
  m.components['haas-ja'] = {
    available: true, version: '0.17.0', sourcePage: 'https://example.org/src', licensePage: 'https://example.org/license', installedSize: 1000,
    license: 'MIT',
    extraSources: [{ name: 'Haas-ja v1.0 GGUF', url: 'https://huggingface.co/x/haas', license: 'Apache-2.0' }],
    files: [
      H.fileEntry('github.com', zipPath, zip, 'speech-0.17.0-windows-x64-vulkan.zip'),
      H.fileEntry('huggingface.co', ggufPath, gguf, 'Haas-616M-ja-v1.0-Q8_0.gguf'),
    ],
  };
  withRoutes(t, [[`github.com${zipPath}`, { body: zip }], [`huggingface.co${ggufPath}`, { body: gguf }]]);
  return m;
}
const haasDir = (env) => P(env, 'haas', 'speech');
const haasModel = (env) => P(env, 'haas', 'models', 'Haas-616M-ja-v1.0-Q8_0.gguf');

test('Haas-ja：不需要 Python／llama-server（沒有依賴）；安裝只從壓縮檔搬 speech.exe＋speech.dll、模型放 haas\\models；自檢跑 speech.exe --version；授權與其他來源帶到狀態；移除兩處都拿掉', async (t) => {
  const zip = haasZip({ 'speech.exe': 'exe', 'speech.dll': 'dll', 'speech-cli.exe': 'other', 'README.md': 'r', 'models/': null });
  const m = withHaas(t, zip);
  const { env, ctl, make } = setup(t, {}, { manifest: m });
  const comp = make();
  let s = await statusOf(comp, 'haas-ja');
  assert.equal(s.status, 'missing', JSON.stringify(s));
  assert.deepEqual(s.deps, []);
  assert.deepEqual(s.features, ['live']);
  assert.equal(s.actions.install, true);
  assert.equal(s.license, 'MIT');
  assert.ok(s.extraSources.some((x) => x.license === 'Apache-2.0'));
  await run(comp, 'install', 'haas-ja');
  s = await statusOf(comp, 'haas-ja');
  assert.equal(s.status, 'installed', JSON.stringify(s));
  assert.deepEqual(fs.readdirSync(haasDir(env)).sort(), ['speech.dll', 'speech.exe'], '只搬這兩個檔');
  assert.equal(fs.readFileSync(haasModel(env), 'utf8'), 'GGUF-HAAS-JA-MODEL');
  assert.ok(noEngineTemp(haasDir(env)) && noEngineTemp(haasModel(env)));
  assert.ok(JSON.stringify(H.toolLog(ctl)).includes('speech'), '自檢跑過 speech.exe');
  assert.equal(readState(env).components['haas-ja'].version, '0.17.0');
  assert.ok(downloadsEmpty(env));
  await expectHttp(comp.request('install', { id: 'haas-ja', confirm: true }), 409, 'COMPONENT_ALREADY_PRESENT');
  await run(comp, 'remove', 'haas-ja');
  assert.equal((await statusOf(comp, 'haas-ja')).status, 'missing');
  assert.ok(!fs.existsSync(haasDir(env)) && !fs.existsSync(haasModel(env)));
});

test('Haas-ja：壓縮檔裡兩個檔在唯一一層子資料夾 → 照收；結構不對（少 speech.dll、兩層、多個資料夾）→ COMPONENT_BAD_ARCHIVE，什麼都不留', async (t) => {
  const nested = withHaas(t, haasZip({ 'speech-0.17.0/': null, 'speech-0.17.0/speech.exe': 'e', 'speech-0.17.0/speech.dll': 'd' }));
  const ok = setup(t, {}, { manifest: nested });
  const c1 = ok.make();
  await run(c1, 'install', 'haas-ja');
  assert.equal((await statusOf(c1, 'haas-ja')).status, 'installed');
  assert.deepEqual(fs.readdirSync(haasDir(ok.env)).sort(), ['speech.dll', 'speech.exe']);
  for (const entries of [
    { 'speech.exe': 'e' },
    { 'a/': null, 'a/b/': null, 'a/b/speech.exe': 'e', 'a/b/speech.dll': 'd' },
    { 'a/': null, 'a/speech.exe': 'e', 'a/speech.dll': 'd', 'b/': null, 'b/x.txt': 'x' },
  ]) {
    const m = withHaas(t, haasZip(entries));
    const { env, make } = setup(t, {}, { manifest: m });
    const comp = make();
    await run(comp, 'install', 'haas-ja');
    const s = await statusOf(comp, 'haas-ja');
    assert.equal(s.errorCode, 'COMPONENT_BAD_ARCHIVE', JSON.stringify(entries));
    assert.ok(!fs.existsSync(haasDir(env)) && !fs.existsSync(haasModel(env)), JSON.stringify(entries));
    assert.ok(noEngineTemp(haasDir(env)) && noEngineTemp(haasModel(env)));
  }
});

test('Haas-ja：自檢失敗（speech.exe --version 失敗）→ 還原、兩處都不留；手動放的檔（沒有紀錄）→ external、不給移除；只有一部分 → TARGET_EXISTS、不動', async (t) => {
  const m = withHaas(t, haasZip({ 'speech.exe': 'e', 'speech.dll': 'd' }));
  const { env, make } = setup(t, {}, { manifest: m });
  const comp = make({ spawn: H.fakeSpawn({ fail: new Set(['speech-version']), delay: {}, log: env.log }) });
  await run(comp, 'install', 'haas-ja');
  const s = await statusOf(comp, 'haas-ja');
  assert.notEqual(s.status, 'installed');
  assert.ok(!fs.existsSync(haasDir(env)) && !fs.existsSync(haasModel(env)));
  // 使用者自己放的整套 → external
  fs.mkdirSync(haasDir(env), { recursive: true });
  fs.mkdirSync(path.dirname(haasModel(env)), { recursive: true });
  for (const n of ['speech.exe', 'speech.dll']) fs.writeFileSync(path.join(haasDir(env), n), 'mine');
  fs.writeFileSync(haasModel(env), 'mine');
  const e = await statusOf(make(), 'haas-ja');
  assert.equal(e.status, 'external', JSON.stringify(e));
  assert.equal(e.actions.remove, false);
  // 只有一部分（沒有模型）→ 擋下、不動
  fs.rmSync(haasModel(env));
  const p = await statusOf(make(), 'haas-ja');
  assert.ok(p.blockers.includes('TARGET_EXISTS'), JSON.stringify(p));
  assert.equal(fs.readFileSync(path.join(haasDir(env), 'speech.exe'), 'utf8'), 'mine');
});

test('PLaMo 31B：和 2B／8B 一樣要 llama-server；顯示卡記憶體不到清單門檻（21000 MB）→ LOW_VRAM；裝好放在 plamo\\models 的 31B 檔名、被依賴時 llama-server 不能移除', async (t) => {
  const m = H.fullManifest();
  const buf = Buffer.from('GGUF-31B-MODEL');
  m.components['plamo-31b'] = { ...m.components['plamo-8b'], minVramMb: 21000, files: [H.fileEntry('huggingface.co', '/p/31b.gguf', buf, 'plamo-31b.gguf')] };
  withRoutes(t, [['huggingface.co/p/31b.gguf', { body: buf }]]);
  const { make } = setup(t, {}, { manifest: m });
  let s = await statusOf(make(), 'plamo-31b');
  assert.deepEqual(s.blockers, ['NEEDS_LLAMA_SERVER', 'LOW_VRAM'], '12 GB 顯示卡不夠 31B');
  assert.deepEqual(s.deps, ['llama-server']);
  const big = setup(t, { execGpu: async () => 'NVIDIA Big GPU, 24576\n' }, { manifest: m });
  const cb = big.make();
  await run(cb, 'install', 'llama-server');
  s = await statusOf(cb, 'plamo-31b');
  assert.deepEqual(s.blockers, []);
  await run(cb, 'install', 'plamo-31b');
  assert.equal((await statusOf(cb, 'plamo-31b')).status, 'installed');
  assert.equal(fs.readFileSync(P(big.env, 'plamo', 'models', 'plamo-3-translate-31b-Q4_K_M.gguf'), 'utf8'), 'GGUF-31B-MODEL');
  await expectHttp(cb.request('remove', { id: 'llama-server', confirm: true }), 409, 'COMPONENT_HAS_DEPENDENTS');
});

test('真實清單：PLaMo 31B 與 Haas-ja——官方網址釘在固定版本、大小與雜湊、授權與第三方轉換的來源都寫明；31B 的檔名是 live-plamo.js 找的名稱', () => {
  const v = C.validateManifest(realManifest(), { readRequirements: readRealReq });
  assert.equal(v.ok, true, JSON.stringify(v.errors));
  const p31 = v.manifest.components['plamo-31b'];
  const { PLAMO_MODEL_FILES } = require('../live-plamo');
  assert.equal(p31.files[0].name, PLAMO_MODEL_FILES['31b']);
  assert.match(new URL(p31.files[0].url).pathname, /^\/pfnet\/plamo-3-translate-31b-GGUF\/resolve\/[0-9a-f]{40}\//);
  assert.equal(p31.files[0].size, 19526593952);
  assert.match(p31.files[0].sha256, /^[0-9a-f]{64}$/);
  assert.equal(p31.minVramMb, 21000);
  assert.equal(p31.licensePage, 'https://plamo.preferredai.jp/info/plamo-community-license-en');
  const h = v.manifest.components['haas-ja'];
  assert.equal(h.version, '0.17.0');
  assert.equal(h.license, 'MIT');
  const zip = h.files.find((f) => /\.zip$/.test(f.name));
  const gguf = h.files.find((f) => /\.gguf$/.test(f.name));
  assert.equal(zip.url, 'https://github.com/nyosegawa/speech.cpp/releases/download/v0.17.0/speech-0.17.0-windows-x64-vulkan.zip');
  assert.equal(zip.size, 30189743);
  assert.equal(gguf.name, 'Haas-616M-ja-v1.0-Q8_0.gguf');
  assert.equal(gguf.size, 656381472);
  assert.match(new URL(gguf.url).pathname, /\/resolve\/[0-9a-f]{40}\/Haas-616M-ja-v1\.0-Q8_0\.gguf$/);
  for (const f of h.files) assert.match(f.sha256, /^[0-9a-f]{64}$/);
  // 只下載 sakasegawa 的 GGUF 轉檔、不下載原廠模型：另外列的只有這一筆，名稱看得出是 third-intelligence 原廠模型的轉檔
  assert.equal(h.extraSources.length, 1);
  const [src] = h.extraSources;
  assert.equal(src.license, 'Apache-2.0');
  assert.match(src.name, /GGUF/);
  assert.match(src.name, /sakasegawa/);
  assert.match(src.name, /conversion of third-intelligence\/Haas-ja-v1\.0/);
  assert.equal(src.url, 'https://huggingface.co/sakasegawa/Haas-ja-v1.0-GGUF');
  assert.equal(src.licenseUrl, 'https://huggingface.co/sakasegawa/Haas-ja-v1.0-GGUF');
  assert.ok(!h.extraSources.some((x) => /huggingface\.co\/third-intelligence\//.test(x.url)), '不列原廠模型的下載來源');
});

// ---------------------------------------------------------------------------
// 漫畫本機翻譯（plans/yakuru-manga-local.md 第 6 節）：manga-local（pip＋模型資料夾）、manga-ocr-vl（只有模型檔，kind models）
// ---------------------------------------------------------------------------
const CP = require('../component-paths');
const MANGA_DIR = (env) => P(env, 'models', 'manga-local');
const VL_DIR = (env) => P(env, 'models', 'manga-ocr-vl');

test('漫畫 真實清單：兩個元件的檔案＝worker 要的最小集合、網址釘 commit；鎖定檔＝gen-pylock 的漫畫閉包（CUDA 版 torch、不含 fugashi 等）、下載大小相符', () => {
  const v = C.validateManifest(realManifest(), { readRequirements: readRealReq });
  assert.equal(v.ok, true, JSON.stringify(v.errors));
  const ml = v.manifest.components['manga-local'];
  const vl = v.manifest.components['manga-ocr-vl'];
  assert.deepEqual(ml.files.map((f) => f.target).sort(), [...CP.MANGA_LOCAL_FILES].sort());
  assert.deepEqual(vl.files.map((f) => f.target).sort(), [...CP.MANGA_OCR_VL_FILES].sort());
  for (const f of [...ml.files, ...vl.files]) {
    const u = new URL(f.url);
    assert.equal(u.hostname, 'huggingface.co', f.url);
    assert.match(u.pathname, /^\/[^/]+\/[^/]+\/resolve\/[0-9a-f]{40}\//, f.url);
  }
  // manga-ocr 上游沒有 safetensors：用 pytorch_model.bin；special_tokens_map.json 不用
  assert.ok(ml.files.some((f) => f.target === 'manga-ocr/pytorch_model.bin'));
  assert.ok(!ml.files.some((f) => /special_tokens_map/.test(f.target)));
  // 擦字：不再有 big-lama.pt；確認框看得到個人帳號發佈的權重（標明不是官方）與改自官方的網路程式（標明附在 Yakuru 裡）
  assert.ok(!/big-lama|simple-lama/.test(JSON.stringify(ml)));
  assert.ok(ml.extraSources.some((x) => /included in Yakuru/.test(x.name) && x.url === 'https://github.com/advimman/lama' && x.license === 'Apache-2.0'));
  assert.ok(ml.extraSources.some((x) => /lama_large_512px\.ckpt/.test(x.name) && /unofficial, personal/i.test(x.name) && /MIT/.test(x.license)));
  for (const n of ['NVIDIA', 'torchvision', 'Transformers', 'ogkalu', 'manga-ocr']) assert.ok(ml.extraSources.some((x) => x.name.includes(n)), n);
  assert.equal(vl.license, 'Apache-2.0');
  // 鎖定檔
  const gen = require('../tools/gen-pylock');
  const text = readRealReq('requirements-manga.txt');
  assert.equal(ml.downloadSize, gen.declaredTotal(text), '清單的 downloadSize＝鎖定檔的下載合計（含 CUDA 版 torch）');
  const pkgs = v.requirements['manga-local'];
  assert.deepEqual(pkgs.map((p) => p.name).sort(), gen.SETS['requirements-manga.txt'].map((n) => n.toLowerCase()).sort());
  for (const p of pkgs) assert.equal(p.version, gen.PINS[p.name], p.name);
  assert.equal(pkgs.find((p) => p.name === 'torch').version, '2.11.0+cu128');
  assert.equal(pkgs.find((p) => p.name === 'torchvision').version, '0.26.0+cu128');
  assert.equal(pkgs.find((p) => p.name === 'transformers').version, '5.27.1');
  for (const n of ['fugashi', 'unidic-lite', 'jaconv', 'accelerate', 'psutil']) assert.ok(!pkgs.some((p) => p.name === n), `不裝 ${n}`);
  for (const n of ['kernels', 'safetensors', 'sympy', 'jinja2', 'huggingface-hub', 'tokenizers', 'numpy', 'pillow']) assert.ok(pkgs.some((p) => p.name === n), n);
  // 和既有鎖定檔共有的套件同一版（清單驗證也擋）
  const others = new Map([...v.requirements['image-render'], ...v.requirements.asr].map((p) => [p.name, p.version]));
  for (const p of pkgs) if (others.has(p.name)) assert.equal(p.version, others.get(p.name), p.name);
  assert.match(text, /^# torch、torchvision 是 CUDA 12\.8 版.*--extra-index-url https:\/\/download\.pytorch\.org\/whl\/cu128/m);
  assert.ok(!/\r/.test(text));
  // pip 的額外索引：引擎與鎖定檔產生器同一個網址
  assert.equal(C.DEFS['manga-local'].pipExtraIndex, gen.MANGA_EXTRA_INDEX);
  assert.equal(gen.DIRECT.torch.sha256, '6f367e62fd81b75cdf23ca4b75ced834d2db2cf98d1588ac935bde345de9de23');
});

test('漫畫 清單驗證：模型檔缺 worker 要的檔、沒有 target、target 是 installed.json、同一元件檔名重複 → 拒絕', () => {
  const env = H.makeRoot();
  const readRequirements = (n) => fs.readFileSync(path.join(env.reqDir, n), 'utf8');
  const bad = (mutate, re, msgRe) => {
    const m = H.fullManifest();
    mutate(m);
    const v = C.validateManifest(m, { readRequirements });
    assert.equal(v.ok, false, String(re));
    assert.ok(v.errors.some((e) => re.test(e.path) && (!msgRe || msgRe.test(e.message))), `${re} ${JSON.stringify(v.errors)}`);
  };
  bad((m) => { m.components['manga-local'].files = m.components['manga-local'].files.filter((f) => f.target !== 'lama/lama_large_512px.ckpt'); }, /manga-local\.files$/, /lama_large_512px\.ckpt/);
  bad((m) => { m.components['manga-ocr-vl'].files = m.components['manga-ocr-vl'].files.filter((f) => f.target !== 'chat_template.jinja'); }, /manga-ocr-vl\.files$/, /chat_template/);
  bad((m) => { delete m.components['manga-ocr-vl'].files[0].target; }, /manga-ocr-vl\.files$/, /target/);
  bad((m) => { m.components['manga-ocr-vl'].files[0].target = 'installed.json'; }, /manga-ocr-vl\.files$/, /installed\.json/);
  bad((m) => { m.components['manga-ocr-vl'].files[1].name = m.components['manga-ocr-vl'].files[0].name; }, /manga-ocr-vl\.files\[1\]\.name/);
  bad((m) => { m.components['manga-local'].files[0].target = 'detector/../../x.json'; }, /manga-local\.files\[0\]\.target/);
  fs.rmSync(env.dir, { recursive: true, force: true });
});

test('漫畫 狀態：依賴（Python 環境＋譯圖 → manga-local → manga-ocr-vl）；沒有 NVIDIA 顯示卡：manga-local 只提示、manga-ocr-vl 擋', async (t) => {
  const { make } = setup(t);
  let by = Object.fromEntries((await make().describe()).components.map((c) => [c.id, c]));
  assert.deepEqual(by['manga-local'].blockers, ['NEEDS_PYTHON_ENV', 'NEEDS_IMAGE_RENDER']);
  assert.deepEqual(by['manga-ocr-vl'].blockers, ['NEEDS_MANGA_LOCAL']);
  assert.deepEqual(by['manga-local'].deps, ['python-env', 'image-render']);
  assert.deepEqual(by['manga-local'].features, ['image']);
  assert.equal(by['manga-local'].downloadSize, 700 + H.fullManifest().components['manga-local'].files.reduce((s, f) => s + f.size, 0));
  const { make: noGpu } = setup(t, { execGpu: async () => null });
  by = Object.fromEntries((await noGpu().describe()).components.map((c) => [c.id, c]));
  assert.deepEqual(by['manga-local'].warnings, ['NO_NVIDIA_GPU']);
  assert.ok(!by['manga-local'].blockers.includes('NO_NVIDIA_GPU'));
  assert.deepEqual(by['manga-ocr-vl'].blockers, ['NEEDS_MANGA_LOCAL', 'NO_NVIDIA_GPU']);
});

test('漫畫 安裝與移除：Python 環境 → 譯圖 → manga-local（pip 多帶 pytorch 索引、模型放子資料夾＋認領記號、真匯入 selftest）→ manga-ocr-vl；依賴擋移除；移除只拔自己的套件與資料夾', async (t) => {
  const { env, ctl, comp, maintenance } = await withPython(t);
  await run(comp, 'install', 'image-render');
  // 譯圖的 pip 不帶額外索引（既有元件的命令列不變）
  const imgDl = H.toolLog(ctl).filter((l) => l.tool === 'pip-download').pop();
  assert.ok(!imgDl.args.includes('--extra-index-url'));
  await run(comp, 'install', 'manga-local');
  let s = await statusOf(comp, 'manga-local');
  assert.equal(s.status, 'installed', JSON.stringify(s));
  const dl = H.toolLog(ctl).filter((l) => l.tool === 'pip-download').pop();
  const i = dl.args.indexOf('--extra-index-url');
  assert.ok(i > 0 && dl.args[i + 1] === 'https://download.pytorch.org/whl/cu128', JSON.stringify(dl.args));
  for (const a of ['--require-hashes', '--only-binary=:all:', '--no-deps', '--no-cache-dir']) assert.ok(dl.args.includes(a), a);
  const ins = H.toolLog(ctl).filter((l) => l.tool === 'pip-install').pop();
  assert.ok(ins.args.includes('--no-index') && !ins.args.includes('--extra-index-url'), 'pip install 只從下載好的 wheels 裝');
  // 模型：<根>\models\manga-local\{detector,manga-ocr,lama}\ ＋ installed.json；component-paths 的判斷＝worker 用的同一個
  for (const tg of CP.MANGA_LOCAL_FILES) assert.equal(fs.readFileSync(path.join(MANGA_DIR(env), ...tg.split('/')), 'utf8'), `MANGA-${tg}`, tg);
  const mark = JSON.parse(fs.readFileSync(path.join(MANGA_DIR(env), 'installed.json'), 'utf8'));
  assert.equal(mark.model, 'manga-local');
  assert.equal(CP.mangaLocalComplete(env.root), true);
  const mp = CP.mangaLocalPaths(env.root);
  assert.equal(mp.detectorDir, path.join(MANGA_DIR(env), 'detector'));
  assert.ok(fs.existsSync(mp.lamaCkpt) && fs.existsSync(path.join(mp.ocrDir, 'pytorch_model.bin')));
  assert.ok(noEngineTemp(MANGA_DIR(env)));
  // 套件歸屬：已經有的 numpy、pillow 不記在漫畫名下
  const rec = readState(env).components['manga-local'];
  assert.deepEqual(rec.packages.map((p) => p.name).sort(), ['huggingface-hub', 'safetensors', 'tokenizers', 'torch', 'torchvision', 'transformers']);
  assert.equal(rec.version, 'torch-2.11.0+cu128');
  // selftest：輕量（find_spec）與真匯入（import torch…＋印版本）都跑過
  const codes = H.toolLog(ctl).filter((l) => l.tool === 'selftest').map((l) => l.args[l.args.length - 1]);
  assert.ok(codes.some((c) => c.includes('find_spec') && c.includes("'torch'")));
  assert.ok(codes.some((c) => /^import torch, torchvision, transformers; print\(torch\.__version__, torch\.cuda\.is_available\(\)\)$/.test(c)));

  await run(comp, 'install', 'manga-ocr-vl');
  s = await statusOf(comp, 'manga-ocr-vl');
  assert.equal(s.status, 'installed', JSON.stringify(s));
  assert.equal(CP.mangaOcrVlComplete(env.root), true);
  assert.equal(JSON.parse(fs.readFileSync(path.join(VL_DIR(env), 'installed.json'), 'utf8')).model, 'manga-ocr-vl');
  assert.ok(downloadsEmpty(env));

  await expectHttp(comp.request('remove', { id: 'image-render', confirm: true }), 409, 'COMPONENT_HAS_DEPENDENTS');
  await expectHttp(comp.request('remove', { id: 'manga-local', confirm: true }), 409, 'COMPONENT_HAS_DEPENDENTS');
  await expectHttp(comp.request('remove', { id: 'python-env', confirm: true }), 409, 'COMPONENT_HAS_DEPENDENTS');
  await run(comp, 'remove', 'manga-ocr-vl');
  assert.equal((await statusOf(comp, 'manga-ocr-vl')).status, 'missing');
  assert.ok(!fs.existsSync(VL_DIR(env)) && noEngineTemp(VL_DIR(env)));
  assert.equal(CP.mangaLocalComplete(env.root), true, 'manga-local 的資料夾不受影響');
  await run(comp, 'remove', 'manga-local');
  assert.equal((await statusOf(comp, 'manga-local')).status, 'missing');
  const site = H.readSite(env.root);
  assert.ok(!site.torch && !site.transformers && !site.torchvision);
  assert.ok(site.numpy && site.pillow && site['opencv-python-headless'], '譯圖的套件還在');
  assert.ok(!fs.existsSync(MANGA_DIR(env)) && fs.existsSync(P(env, 'models')));
  assert.equal((await statusOf(comp, 'image-render')).status, 'installed');
  assert.ok(!fs.existsSync(jobPath(env)));
  assert.deepEqual(maintenance.held(), []);
});

test('漫畫 假工具會拒絕：模型雜湊不符、下載中斷、pip 安裝失敗、真匯入失敗 → 各自失敗並還原乾淨；再裝一次成功（驗過的下載沿用）', async (t) => {
  const { env, ctl, comp } = await withPython(t, { limits: { recoveryPollMs: 10, recoveryWaitMs: 200, downloadIdleMs: 300 } });
  await run(comp, 'install', 'image-render');
  const before = H.readSite(env.root);
  const ckpt = 'huggingface.co/manga/r1/lama/lama_large_512px.ckpt';
  const clean = (label) => {
    assert.deepEqual(H.readSite(env.root), before, `${label}：套件和安裝前一樣`);
    assert.ok(!fs.existsSync(MANGA_DIR(env)) && noEngineTemp(MANGA_DIR(env)), `${label}：沒有模型資料夾與暫存`);
    assert.ok(!readState(env).components['manga-local'], label);
    assert.ok(!fs.existsSync(jobPath(env)), label);
    assert.ok(!fs.readdirSync(P(env, 'downloads')).some((n) => n.endsWith('.part')), `${label}：沒有半截檔`);
  };
  // 雜湊不符（大小一樣、內容不同）
  const good = H.MANGA_BUFS['lama-lama_large_512px.ckpt'];
  const evil = Buffer.from(good);
  evil[0] ^= 1;
  withRoutes(t, [[ckpt, { body: evil }]]);
  await run(comp, 'install', 'manga-local');
  assert.equal((await statusOf(comp, 'manga-local')).errorCode, 'COMPONENT_HASH_MISMATCH');
  clean('雜湊不符');
  // 下載到一半斷掉（沒有進度到逾時）
  fake.routes.set(ckpt, { hang: true, body: good });
  await run(comp, 'install', 'manga-local');
  assert.equal((await statusOf(comp, 'manga-local')).errorCode, 'COMPONENT_DOWNLOAD_FAILED');
  clean('下載中斷');
  fake.routes.set(ckpt, originalRoutes.get(ckpt));
  // pip 安裝失敗（裝了一個新套件之後）→ 只拔這次新增的
  ctl.fail.add('pip-install');
  await run(comp, 'install', 'manga-local');
  ctl.fail.delete('pip-install');
  assert.equal((await statusOf(comp, 'manga-local')).errorCode, 'COMPONENT_PIP_FAILED');
  clean('pip 失敗');
  // 套件裝好、模型放好，但 import torch 失敗 → 不算裝好，模型檔搬回 downloads\ 給下次沿用
  ctl.fail.add('import-torch');
  await run(comp, 'install', 'manga-local');
  ctl.fail.delete('import-torch');
  assert.equal((await statusOf(comp, 'manga-local')).errorCode, 'COMPONENT_SELFTEST_FAILED');
  clean('真匯入失敗');
  assert.ok(fs.existsSync(P(env, 'downloads', 'manga-local-lama-lama_large_512px.ckpt')), '驗過的模型檔留著');
  const hitsFrom = fake.hits.length;
  await run(comp, 'install', 'manga-local');
  assert.equal((await statusOf(comp, 'manga-local')).status, 'installed');
  assert.deepEqual(fake.hits.slice(hitsFrom), [], '模型檔都沿用，沒有再下載');
  assert.ok(downloadsEmpty(env));
});

test('漫畫 認領記號：使用者自己的資料夾（沒有 installed.json）→ TARGET_EXISTS 不動它；Python 環境重建後 manga-local 紀錄作廢、引擎放的資料夾認得回來（可以重裝，不是永遠 TARGET_EXISTS）', async (t) => {
  const { env, comp, make } = await withPython(t);
  await run(comp, 'install', 'image-render');
  // 使用者自己放的
  fs.mkdirSync(VL_DIR(env), { recursive: true });
  fs.writeFileSync(path.join(VL_DIR(env), 'model.safetensors'), 'user');
  await run(comp, 'install', 'manga-local');
  const vl = await statusOf(comp, 'manga-ocr-vl');
  assert.deepEqual(vl.blockers, ['TARGET_EXISTS']);
  await expectHttp(comp.request('install', { id: 'manga-ocr-vl', confirm: true }), 409, 'COMPONENT_BLOCKED');
  assert.deepEqual(fs.readdirSync(VL_DIR(env)), ['model.safetensors']);
  // manga-local 的記號放在 manga-ocr-vl 的資料夾裡也不算自己的
  fs.writeFileSync(path.join(VL_DIR(env), 'installed.json'), JSON.stringify({ model: 'manga-local', files: [] }));
  assert.deepEqual((await statusOf(make(), 'manga-ocr-vl')).blockers, ['TARGET_EXISTS']);
  fs.rmSync(VL_DIR(env), { recursive: true, force: true });
  // 引擎自己裝的 manga-ocr-vl（相依的相依：python-env → manga-local → manga-ocr-vl）
  await run(make(), 'install', 'manga-ocr-vl');
  assert.equal((await statusOf(make(), 'manga-ocr-vl')).status, 'installed');

  // venv 被刪掉 → Python 環境重裝（新建 venv）：譯圖、漫畫（含相依的相依 manga-ocr-vl）的紀錄作廢；
  // 漫畫的模型資料夾有自己的記號 → missing，可以重裝
  fs.rmSync(P(env, 'whisper-venv'), { recursive: true, force: true });
  const comp2 = make();
  await run(comp2, 'install', 'python-env');
  assert.equal((await statusOf(comp2, 'python-env')).status, 'installed');
  let st = readState(env).components;
  assert.ok(!st['manga-local'] && !st['image-render']);
  assert.ok(!st['manga-ocr-vl'], 'manga-ocr-vl 的紀錄也作廢（不再顯示已安裝）');
  let s = await statusOf(comp2, 'manga-local');
  assert.equal(s.status, 'blocked');
  assert.deepEqual(s.blockers, ['NEEDS_IMAGE_RENDER'], '不是 TARGET_EXISTS');
  s = await statusOf(comp2, 'manga-ocr-vl');
  assert.equal(s.status, 'blocked');
  assert.deepEqual(s.blockers, ['NEEDS_MANGA_LOCAL'], 'manga-ocr-vl：等 manga-local，不是 TARGET_EXISTS');
  await run(comp2, 'install', 'image-render');
  s = await statusOf(comp2, 'manga-local');
  assert.equal(s.status, 'missing');
  await run(comp2, 'install', 'manga-local');
  assert.equal((await statusOf(comp2, 'manga-local')).status, 'installed');
  st = readState(env).components;
  assert.ok(st['manga-local'].packages.some((p) => p.name === 'torch'));
  // manga-ocr-vl 的資料夾有自己的記號 → 可以重裝
  s = await statusOf(comp2, 'manga-ocr-vl');
  assert.equal(s.status, 'missing', JSON.stringify(s));
  await run(comp2, 'install', 'manga-ocr-vl');
  assert.equal((await statusOf(comp2, 'manga-ocr-vl')).status, 'installed');
});

test('漫畫 狀態：記錄還在但模型檔少一個或大小不對 → 損壞（COMPONENT_DAMAGED），worker 的「完整」判斷同樣不過', async (t) => {
  const { env, comp, make } = await withPython(t);
  await run(comp, 'install', 'image-render');
  await run(comp, 'install', 'manga-local');
  await run(comp, 'install', 'manga-ocr-vl');
  fs.appendFileSync(path.join(VL_DIR(env), 'model.safetensors'), 'x');
  fs.rmSync(path.join(MANGA_DIR(env), 'lama', 'lama_large_512px.ckpt'));
  const comp2 = make();
  for (const id of ['manga-local', 'manga-ocr-vl']) {
    const s = await statusOf(comp2, id);
    assert.equal(s.status, 'failed', id);
    assert.equal(s.errorCode, 'COMPONENT_DAMAGED', id);
  }
  assert.equal(CP.mangaLocalComplete(env.root), false);
  assert.equal(CP.mangaOcrVlComplete(env.root), false);
  // 修復：先修 manga-local（依賴壞了時 manga-ocr-vl 照依賴規則先擋著），再修 manga-ocr-vl；重裝把資料夾換成完整的
  assert.equal((await statusOf(comp2, 'manga-local')).actions.install, true);
  assert.deepEqual((await statusOf(comp2, 'manga-ocr-vl')).blockers, ['NEEDS_MANGA_LOCAL']);
  await run(comp2, 'install', 'manga-local');
  assert.equal((await statusOf(comp2, 'manga-local')).status, 'installed');
  assert.equal((await statusOf(comp2, 'manga-ocr-vl')).actions.install, true);
  await run(comp2, 'install', 'manga-ocr-vl');
  assert.equal((await statusOf(comp2, 'manga-ocr-vl')).status, 'installed');
  assert.equal(CP.mangaOcrVlComplete(env.root), true);
});

// 以前的清單多一個 lama/big-lama.pt（擦字網路後來改成 repo 裡的 lama_net.py）。用舊清單裝好，再換成現在的清單
async function withOldMangaLocal(t) {
  const old = H.fullManifest();
  const e = old.components['manga-local'];
  const body = Buffer.from('OLD-TORCHSCRIPT');
  e.version = 'old';
  e.files.push(H.fileEntry('github.com', '/old/big-lama.pt', body, 'big-lama.pt', { target: 'lama/big-lama.pt' }));
  withRoutes(t, [['github.com/old/big-lama.pt', { body }]]);
  const s = setup(t);
  const comp0 = s.make({ manifest: old });
  for (const id of ['python-env', 'image-render', 'manga-local']) await run(comp0, 'install', id);
  const pt = path.join(MANGA_DIR(s.env), 'lama', 'big-lama.pt');
  assert.ok(fs.existsSync(pt));
  assert.equal((await statusOf(comp0, 'manga-local')).status, 'installed');
  return { ...s, comp: s.make(), pt };
}

// 引擎沒有「更新」：狀態只看必要檔與 installed.json，不比對清單版本。這裡釘住實際行為，之後要加更新提示時從這裡改
test('漫畫 升級（舊清單裝的、installed.json 還列著 big-lama.pt）：仍是已安裝、照常能用、沒有重裝按鈕，舊檔留著；移除再安裝＝新的一份、舊檔不留，要整包重新下載', async (t) => {
  const { env, ctl, comp, pt } = await withOldMangaLocal(t);
  let s = await statusOf(comp, 'manga-local');
  assert.equal(s.status, 'installed');
  assert.equal(s.version, 'old', '列的是裝的那一版');
  assert.notEqual(s.availableVersion, s.version);
  assert.deepEqual({ install: s.actions.install, remove: s.actions.remove }, { install: false, remove: true });
  await expectHttp(comp.request('install', { id: 'manga-local', confirm: true }), 409, 'COMPONENT_ALREADY_PRESENT');
  assert.equal(CP.mangaLocalComplete(env.root), true, 'worker 照常能用');
  assert.ok(!('lamaPt' in CP.mangaLocalPaths(env.root)));
  assert.ok(fs.existsSync(pt), '不會自己清掉');
  // 裝了 manga-ocr-vl 時要先移除它，才能移除 manga-local
  await run(comp, 'install', 'manga-ocr-vl');
  assert.equal((await statusOf(comp, 'manga-local')).actions.remove, false);
  await run(comp, 'remove', 'manga-ocr-vl');
  // 移除：整個資料夾（含舊檔）、套件、紀錄都不留
  await run(comp, 'remove', 'manga-local');
  assert.ok(!fs.existsSync(MANGA_DIR(env)) && noEngineTemp(MANGA_DIR(env)) && downloadsEmpty(env));
  assert.ok(!readState(env).components['manga-local'] && !H.readSite(env.root).torch);
  const hits = fake.hits.length;
  const pipDl = () => H.toolLog(ctl).filter((l) => l.tool === 'pip-download').length;
  const pip0 = pipDl();
  await run(comp, 'install', 'manga-local');
  s = await statusOf(comp, 'manga-local');
  assert.equal(s.status, 'installed');
  assert.equal(s.version, s.availableVersion);
  assert.ok(!fs.existsSync(pt), '舊檔不留');
  assert.ok(!JSON.parse(fs.readFileSync(path.join(MANGA_DIR(env), 'installed.json'), 'utf8')).files.some((f) => /big-lama/.test(f.path)));
  assert.equal(fake.hits.length - hits, CP.MANGA_LOCAL_FILES.length, '沒變的模型檔也重新下載（移除時沒有留下可沿用的）');
  assert.equal(pipDl() - pip0, 1, 'pip 套件也重新下載');
});

test('漫畫 升級：使用者自己刪掉舊安裝的 big-lama.pt → 對不上 installed.json，變成損壞（worker 不能用）；按「再試一次」直接重裝就好、舊檔不留', async (t) => {
  const { env, comp, make, pt } = await withOldMangaLocal(t);
  fs.rmSync(pt);
  const s = await statusOf(comp, 'manga-local');
  assert.deepEqual([s.status, s.errorCode, s.actions.install], ['failed', 'COMPONENT_DAMAGED', true]);
  assert.equal(CP.mangaLocalComplete(env.root), false);
  await run(comp, 'install', 'manga-local');
  const s2 = await statusOf(make(), 'manga-local');
  assert.deepEqual([s2.status, s2.version], ['installed', s2.availableVersion]);
  assert.equal(CP.mangaLocalComplete(env.root), true);
  assert.ok(!fs.existsSync(pt) && noEngineTemp(MANGA_DIR(env)));
  // 重裝後移除：套件歸屬還在（torch 記在它名下），移除乾淨
  await run(comp, 'remove', 'manga-local');
  assert.ok(!H.readSite(env.root).torch && !fs.existsSync(MANGA_DIR(env)));
});

test('漫畫 復原：manga-ocr-vl 換上之後、提交之前行程死掉 → 下次啟動還原（資料夾拿掉、暫存清乾淨、模型檔搬回 downloads\\）', async (t) => {
  const { env, comp: c0 } = await withPython(t);
  await run(c0, 'install', 'image-render');
  await run(c0, 'install', 'manga-local');
  const { make } = { make: (more) => C.createComponents(H.componentOptions(env, fake, { fail: new Set(), delay: {}, log: env.log }, more)) };
  const comp = make({ testHooks: { onPhase: (ph, j) => { if (ph === 'selftest' && j.id === 'manga-ocr-vl') CRASH(); } } });
  await comp.request('install', { id: 'manga-ocr-vl', confirm: true });
  await until(async () => fs.existsSync(jobPath(env)) && JSON.parse(fs.readFileSync(jobPath(env), 'utf8')).phase === 'selftest', 'selftest');
  await sleep(50);
  assert.ok(fs.existsSync(VL_DIR(env)), '已經換上');
  const comp2 = make();
  await comp2.start();
  assert.ok(!fs.existsSync(jobPath(env)));
  assert.ok(!fs.existsSync(VL_DIR(env)) && noEngineTemp(VL_DIR(env)));
  assert.equal((await statusOf(comp2, 'manga-ocr-vl')).status, 'missing');
  assert.ok(fs.existsSync(P(env, 'downloads', 'manga-ocr-vl-vl-model.safetensors')), '驗過的模型檔留著');
  assert.equal(CP.mangaLocalComplete(env.root), true, 'manga-local 不受影響');
});

test('漫畫 component-paths：五個路徑函式（沒有根目錄 → null／false）；installed.json 清單缺必要的檔 → 不完整', () => {
  const env = H.makeRoot();
  const root = env.root;
  assert.equal(CP.mangaLocalDir(root), path.join(root, 'models', 'manga-local'));
  assert.equal(CP.mangaOcrVlDir(root), path.join(root, 'models', 'manga-ocr-vl'));
  assert.deepEqual(CP.mangaLocalPaths(root), {
    detectorDir: path.join(root, 'models', 'manga-local', 'detector'),
    ocrDir: path.join(root, 'models', 'manga-local', 'manga-ocr'),
    lamaCkpt: path.join(root, 'models', 'manga-local', 'lama', 'lama_large_512px.ckpt'),
  });
  assert.equal(CP.mangaLocalPaths(null), null);
  assert.equal(CP.mangaLocalDir(''), null);
  assert.equal(CP.mangaLocalComplete(null), false);
  assert.equal(CP.mangaOcrVlComplete(root), false);
  // 檔案都在、大小相符，但 installed.json 少列一個必要的檔 → 不完整；認領記號不對 → 不完整
  const dir = CP.mangaOcrVlDir(root);
  fs.mkdirSync(dir, { recursive: true });
  const files = CP.MANGA_OCR_VL_FILES.map((n) => { fs.writeFileSync(path.join(dir, n), n); return { path: n, size: Buffer.byteLength(n) }; });
  fs.writeFileSync(path.join(dir, 'installed.json'), JSON.stringify({ model: 'manga-ocr-vl', files }));
  assert.equal(CP.mangaOcrVlComplete(root), true);
  fs.writeFileSync(path.join(dir, 'installed.json'), JSON.stringify({ model: 'manga-ocr-vl', files: files.slice(1) }));
  assert.equal(CP.mangaOcrVlComplete(root), false);
  fs.writeFileSync(path.join(dir, 'installed.json'), JSON.stringify({ model: 'manga-local', files }));
  assert.equal(CP.mangaOcrVlComplete(root), false);
  // Whisper 的判斷照舊（共用同一個實作）
  assert.equal(CP.whisperModelComplete(CP.whisperModelDir(root)), false);
  fs.rmSync(env.dir, { recursive: true, force: true });
});
