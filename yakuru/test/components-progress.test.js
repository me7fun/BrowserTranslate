'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PassThrough } = require('node:stream');

const C = require('../components');
const H = require('../test-fixtures/components-harness');

const REAL = path.join(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(read, label, timeoutMs = 15000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await read();
    if (v) return v;
    if (Date.now() > end) throw new Error(`等待逾時：${label}`);
    await sleep(10);
  }
}

let fake;
test.before(async () => { fake = await H.startFakeHttps(); });
test.after(async () => { await fake.close(); });

const tmpDir = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-progress-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  return dir;
};
const put = (file, size) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, Buffer.alloc(size)); };

const NUMPY = { name: 'numpy', version: '2.1.0', file: 'numpy-2.1.0-cp313-cp313-win_amd64.whl', size: 1000 };
const OPENCV = { name: 'opencv-python-headless', version: '4.10.0.84', file: 'opencv_python_headless-4.10.0.84-cp37-abi3-win_amd64.whl', size: 3000 };
const PILLOW = { name: 'pillow', version: '11.0.0', file: 'pillow-11.0.0-cp313-cp313-win_amd64.whl', size: 500 };
const WHISPER = { name: 'faster-whisper', version: '1.1.0', file: 'faster_whisper-1.1.0-py3-none-any.whl', size: 100 };
const CT2 = { name: 'ctranslate2', version: '4.5.0', file: 'ctranslate2-4.5.0-cp313-cp313-win_amd64.whl', size: 2000 };
const ONNX = { name: 'onnxruntime', version: '1.20.0', file: 'onnxruntime-1.20.0-cp313-cp313-win_amd64.whl', size: 900 };
const IMAGE = [NUMPY, OPENCV, PILLOW];
const ASR = [NUMPY, WHISPER, CT2, ONNX];
const sum = (list) => list.reduce((n, w) => n + w.size, 0);
const note = (w) => `# ${w.name} ${w.version}：${w.file}（${w.size} bytes）\n`;
const lock = (list, { without = [] } = {}) => list.map((w) => `${without.includes(w.name) ? '' : note(w)}${w.name}==${w.version} --hash=sha256:${H.HASH}\n`).join('');
const distInfo = (w) => `${w.name.replace(/-/g, '_')}-${w.version}.dist-info`;
const siteOf = (python) => path.join(path.dirname(path.dirname(python)), 'Lib', 'site-packages');
const addPackage = (python, w) => fs.mkdirSync(path.join(siteOf(python), distInfo(w)), { recursive: true });

function pipGate() {
  const calls = [];
  const next = async (sub, nth = 1) => until(() => calls.filter((c) => c.sub === sub)[nth - 1], `pip ${sub} 第 ${nth} 次`);
  const wrap = (ctl) => {
    const spawn = H.fakeSpawn(ctl);
    return (cmd, args, opts) => {
      const sub = args.includes('pip') ? args[args.indexOf('pip') + 1] : '';
      if (sub !== 'download' && sub !== 'install') return spawn(cmd, args, opts);
      const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough(), kill: () => child.emit('close', null) });
      calls.push({
        sub, python: cmd, wheels: args[args.indexOf('-d') + 1], temp: opts.env.TEMP,
        finish: () => {
          const real = spawn(cmd, args, opts);
          real.once('close', (code) => child.emit('close', code));
        },
      });
      return child;
    };
  };
  return { next, wrap };
}

function setup(t, { locks = {}, manifest = H.fullManifest(), limits = {}, ...extra } = {}) {
  const env = H.makeRoot('yakuru-progress-');
  t.after(() => fs.rmSync(env.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  H.serveManifest(fake, manifest);
  const reqs = { 'requirements-image.txt': lock(IMAGE), 'requirements-asr.txt': lock(ASR), ...locks };
  for (const [name, text] of Object.entries(reqs)) fs.writeFileSync(path.join(env.reqDir, name), text);
  const ctl = { fail: new Set(), delay: {}, log: env.log, hf: env.hf };
  const gate = pipGate();
  const make = (more = {}) => C.createComponents(H.componentOptions(env, fake, ctl, {
    manifest, maintenance: C.createMaintenance(), ...extra, ...more,
    limits: { recoveryPollMs: 10, recoveryWaitMs: 200, takeoverPollMs: 20, progressPollMs: 20, ...limits },
  }));
  return { env, ctl, gate, make, gated: () => make({ spawn: gate.wrap(ctl) }) };
}
const start = (comp, id, action = 'install') => comp.request(action, { id, confirm: true });
async function run(comp, id, action = 'install') { await start(comp, id, action); await comp._jobPromise(); }
const jobOf = async (comp) => (await comp.describe()).job;
const rowOf = async (comp, id) => (await comp.describe()).components.find((c) => c.id === id);
const progressIs = (comp, want) => until(async () => {
  const p = (await jobOf(comp))?.progress;
  return JSON.stringify(p) === JSON.stringify(want);
}, `進度 ${JSON.stringify(want)}`).catch(async (e) => { assert.deepEqual((await jobOf(comp))?.progress, want, e.message); });
const bytes = (done, total) => ({ done, total, unit: 'bytes' });
const packages = (done, total) => ({ done, total, unit: 'packages' });

test('下載總量：三份真的鎖定檔每個套件都有 wheel 檔名與大小，合計等於清單的 downloadSize', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(REAL, 'components-manifest.json'), 'utf8'));
  const v = C.validateManifest(manifest, { readRequirements: (n) => fs.readFileSync(path.join(REAL, 'components', n), 'utf8') });
  assert.equal(v.ok, true);
  for (const id of ['image-render', 'asr', 'manga-local']) {
    assert.deepEqual(v.wheels[id].map((w) => w.name), v.requirements[id].map((p) => p.name), id);
    assert.ok(v.wheels[id].every((w) => w.file && w.size > 0), id);
    assert.deepEqual(C.pipDownloadProgress([{ wheels: v.wheels[id], dirs: [] }]), { done: 0, total: manifest.components[id].downloadSize }, id);
  }
});

test('下載總量：缺註解、版本或檔名和套件對不上的註解，那個套件就沒有大小', () => {
  const packagesOf = (text) => C.parseRequirements(text).packages;
  const sizes = (text) => C.lockedWheels(text, packagesOf(text)).map((w) => w.size);
  assert.deepEqual(sizes(lock(IMAGE)), [1000, 3000, 500]);
  assert.deepEqual(sizes(lock(IMAGE, { without: ['numpy'] })), [null, 3000, 500]);
  assert.deepEqual(sizes(lock([NUMPY]).replace('# numpy 2.1.0：', '# numpy 2.0.0：')), [null]);
  assert.deepEqual(sizes(lock([NUMPY]).replace('：numpy-2.1.0', '：numpy-2.0.0')), [null]);
  assert.deepEqual(sizes(lock([NUMPY]).replace('（1000 bytes）', '（0 bytes）')), [null]);
});

test('已下載：暫存與 wheels 同名只算一次、取較大的、不超過它自己的大小；舊版本與別的套件不算；資料夾還沒有就是 0', (t) => {
  const dir = tmpDir(t);
  const [wheels, temp] = [path.join(dir, 'wheels'), path.join(dir, 'piptmp')];
  const read = (list = IMAGE) => C.pipDownloadProgress([{ wheels: list, dirs: [wheels, temp] }]);
  assert.deepEqual(read(), { done: 0, total: 4500 });
  put(path.join(temp, 'pip-unpack-aaaa', NUMPY.file), 400);
  assert.deepEqual(read(), { done: 400, total: 4500 });
  put(path.join(temp, 'pip-unpack-aaaa', NUMPY.file), 1000);
  put(path.join(wheels, NUMPY.file), 300);
  assert.deepEqual(read(), { done: 1000, total: 4500 }, '搬到一半');
  put(path.join(wheels, NUMPY.file), 1000);
  assert.deepEqual(read(), { done: 1000, total: 4500 }, '搬完還沒刪暫存');
  put(path.join(wheels, 'pillow-10.0.0-cp313-cp313-win_amd64.whl'), 450);
  put(path.join(wheels, 'click-8.1.0-py3-none-any.whl'), 450);
  assert.deepEqual(read(), { done: 1000, total: 4500 }, '舊版本、不在鎖定檔的不算');
  put(path.join(wheels, PILLOW.file), 9999);
  assert.deepEqual(read(), { done: 1500, total: 4500 }, '不超過它自己的大小');
  assert.deepEqual(read([{ ...NUMPY, file: null, size: null }, OPENCV, PILLOW]), { done: 1500, total: null }, '缺大小：沒有總量，已下載照算');
});

test('已下載：同版本的別的 wheel 不管比註解大還是小，總量都變未知', (t) => {
  for (const size of [100, 5000]) {
    const temp = path.join(tmpDir(t), 'piptmp');
    put(path.join(temp, 'pip-unpack-aaaa', 'numpy-2.1.0-cp313-cp313-win_arm64.whl'), size);
    assert.deepEqual(C.pipDownloadProgress([{ wheels: IMAGE, dirs: [temp] }]), { done: size, total: null }, String(size));
  }
});

test('安裝個數：照正規化的名稱與版本數 dist-info，別的版本、別的套件、重複的不算', () => {
  const names = ['numpy', 'NumPy-2.1.0.dist-info', 'numpy-2.1.0.dist-info', 'opencv_python_headless-4.10.0.84.dist-info', 'pillow-10.0.0.dist-info', 'pip-26.2.2.dist-info'];
  assert.deepEqual(C.pipInstallProgress([...IMAGE, ...ASR], names), { done: 2, total: 6 });
});

test('單一元件：沿用的下載一開始就算、跟著長大、不倒退、最後到滿；安裝時數裝好的套件；交易紀錄不多欄位', async (t) => {
  const s = setup(t);
  await run(s.make(), 'python-env');
  put(path.join(s.env.root, 'downloads', 'image-render-wheels', NUMPY.file), NUMPY.size);
  const comp = s.gated();
  await start(comp, 'image-render');
  const done = comp._jobPromise();
  const dl = await s.gate.next('download');
  assert.deepEqual((await jobOf(comp)).progress, bytes(1000, 4500));
  put(path.join(dl.temp, 'pip-unpack-aaaa', OPENCV.file), 1200);
  await progressIs(comp, bytes(2200, 4500));
  fs.truncateSync(path.join(dl.temp, 'pip-unpack-aaaa', OPENCV.file), 100);
  await sleep(100);
  assert.deepEqual((await jobOf(comp)).progress, bytes(2200, 4500), '重新下載時不倒退');
  for (const w of IMAGE) put(path.join(dl.wheels, w.file), w.size);
  await progressIs(comp, bytes(4500, 4500));
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(s.env.root, 'components', 'job.json'), 'utf8'))).sort(),
    ['action', 'child', 'id', 'phase', 'startedAt', 'tag', 'v', 'written']);
  fs.mkdirSync(siteOf(dl.python), { recursive: true });
  dl.finish();
  const ins = await s.gate.next('install');
  assert.deepEqual((await jobOf(comp)).progress, packages(0, 3));
  addPackage(ins.python, PILLOW);
  await progressIs(comp, packages(1, 3));
  ins.finish();
  await done;
  assert.equal((await rowOf(comp, 'image-render')).status, 'installed');
});

test('下載途中出現別的 wheel：總量變未知而且不再變回來；鎖定檔缺大小時從頭就沒有總量', async (t) => {
  const s = setup(t);
  await run(s.make(), 'python-env');
  const comp = s.gated();
  await start(comp, 'image-render');
  const done = comp._jobPromise();
  const dl = await s.gate.next('download');
  const other = path.join(dl.temp, 'pip-unpack-aaaa', 'numpy-2.1.0-cp313-cp313-win_arm64.whl');
  put(other, 70);
  await progressIs(comp, bytes(70, null));
  fs.unlinkSync(other);
  await sleep(100);
  assert.deepEqual((await jobOf(comp)).progress, bytes(70, null));
  dl.finish();
  (await s.gate.next('install')).finish();
  await done;
  assert.equal((await rowOf(comp, 'image-render')).status, 'installed');

  const s2 = setup(t, { locks: { 'requirements-image.txt': lock(IMAGE, { without: ['pillow'] }) } });
  await run(s2.make(), 'python-env');
  const comp2 = s2.gated();
  await start(comp2, 'image-render');
  const done2 = comp2._jobPromise();
  const dl2 = await s2.gate.next('download');
  put(path.join(dl2.temp, 'pip-unpack-aaaa', NUMPY.file), 600);
  await progressIs(comp2, bytes(600, null));
  dl2.finish();
  (await s2.gate.next('install')).finish();
  await done2;
});

test('換環境：兩份下載合計、中間不歸零；安裝數新環境的套件，共用的只算一次，舊環境裝滿也不算', async (t) => {
  const s = setup(t);
  const installed = Object.fromEntries([...IMAGE, ...ASR].map((w) => [w.name, w.version]));
  H.makeVenv(s.env.root, installed);
  const oldPython = path.join(s.env.root, 'whisper-venv', 'Scripts', 'python.exe');
  for (const w of [...IMAGE, ...ASR]) addPackage(oldPython, w);
  const hub = path.join(s.env.hf, 'models--mobiuslabsgmbh--faster-whisper-large-v3-turbo', 'snapshots', 'abc');
  for (const n of ['model.bin', 'config.json', 'tokenizer.json', 'preprocessor_config.json', 'vocabulary.json']) put(path.join(hub, n), 1);
  const comp = s.gated();
  await start(comp, 'python-env', 'takeover');
  const done = comp._jobPromise();
  const total = sum(IMAGE) + sum(ASR);
  const first = await s.gate.next('download', 1);
  assert.deepEqual((await jobOf(comp)).progress, bytes(0, total));
  for (const w of IMAGE) put(path.join(first.wheels, w.file), w.size);
  await progressIs(comp, bytes(4500, total));
  first.finish();
  const second = await s.gate.next('download', 2);
  assert.deepEqual((await jobOf(comp)).progress, bytes(4500, total), '第二份開始時不歸零');
  put(path.join(second.temp, 'pip-unpack-bbbb', NUMPY.file), 250);
  await progressIs(comp, bytes(4750, total));
  for (const w of ASR) put(path.join(second.wheels, w.file), w.size);
  await progressIs(comp, bytes(total, total));
  fs.mkdirSync(siteOf(second.python), { recursive: true });
  second.finish();
  const a = await s.gate.next('install', 1);
  assert.match(a.python, /whisper-venv\.imt-new-/);
  assert.deepEqual((await jobOf(comp)).progress, packages(0, 6));
  for (const w of IMAGE) addPackage(a.python, w);
  await progressIs(comp, packages(3, 6));
  a.finish();
  const b = await s.gate.next('install', 2);
  assert.deepEqual((await jobOf(comp)).progress, packages(3, 6));
  for (const w of ASR) addPackage(b.python, w);
  await progressIs(comp, packages(6, 6));
  b.finish();
  await done;
  assert.equal((await rowOf(comp, 'python-env')).status, 'installed');
});

test('進度算不出來（資料夾讀不到）：只是沒有數字，照常裝好', async (t) => {
  const s = setup(t);
  await run(s.make(), 'python-env');
  const comp = s.gated();
  const readdirSync = fs.readdirSync;
  t.mock.method(fs, 'readdirSync', (dir, ...rest) => {
    if (/[\\/](image-render-wheels|site-packages)$/.test(String(dir))) throw Object.assign(new Error('x'), { code: 'EACCES' });
    return readdirSync(dir, ...rest);
  });
  await start(comp, 'image-render');
  const done = comp._jobPromise();
  const dl = await s.gate.next('download');
  await sleep(60);
  assert.deepEqual([(await jobOf(comp)).phase, (await jobOf(comp)).progress], ['pip-download', null]);
  dl.finish();
  const ins = await s.gate.next('install');
  await sleep(60);
  assert.deepEqual([(await jobOf(comp)).phase, (await jobOf(comp)).progress], ['pip-install', null]);
  ins.finish();
  await done;
  assert.equal((await rowOf(comp, 'image-render')).status, 'installed');
});

test('逾時照舊：資料夾沒有變大就逾時，數字停著不會讓它一直等；一直變大就不逾時', async (t) => {
  const s = setup(t, { limits: { pipDownloadIdleMs: 400 } });
  await run(s.make(), 'python-env');
  const comp = s.gated();
  await start(comp, 'image-render');
  const done = comp._jobPromise();
  const dl = await s.gate.next('download');
  const growing = path.join(dl.temp, 'pip-unpack-aaaa', OPENCV.file);
  for (let i = 1; i <= 10; i++) { put(growing, i * 10); await sleep(100); }
  assert.equal((await jobOf(comp)).phase, 'pip-download');
  await done;
  assert.equal((await rowOf(comp, 'image-render')).errorCode, 'COMPONENT_PIP_FAILED');
});

function haasManifest() {
  const m = H.fullManifest();
  const zip = Buffer.from(JSON.stringify({ fakezip: true, entries: { 'speech.exe': 'e', 'speech.dll': 'd' } }));
  const gguf = Buffer.from('GGUF-HAAS');
  m.components['haas-ja'] = {
    available: true, version: '0.17.0', sourcePage: 'https://example.org/src', licensePage: 'https://example.org/license', installedSize: 1000,
    files: [
      H.fileEntry('github.com', '/x/haas-progress/speech.zip', zip, 'speech.zip'),
      H.fileEntry('huggingface.co', '/x/haas-progress/haas.gguf', gguf, 'haas.gguf'),
    ],
  };
  return { manifest: m, serve: () => { fake.routes.set('github.com/x/haas-progress/speech.zip', { body: zip }); fake.routes.set('huggingface.co/x/haas-progress/haas.gguf', { body: gguf }); } };
}

test('步數：每種安裝與換環境的步數只增不減、每一步都走到、最後等於總步數；移除沒有步數', async (t) => {
  const haas = haasManifest();
  const s = setup(t, { manifest: haas.manifest });
  haas.serve();
  const seen = [];
  let comp;
  comp = s.make({ testHooks: { onPhase: async () => { const j = await jobOf(comp); seen.push([j.phase, j.step, j.steps]); } } });
  const check = async (id, action, steps) => {
    seen.length = 0;
    await run(comp, id, action);
    assert.equal((await rowOf(comp, id)).errorCode, null, id);
    const numbers = seen.map((x) => x[1]);
    assert.deepEqual([...new Set(numbers)], Array.from({ length: steps }, (_, i) => i + 1), `${id} ${JSON.stringify(seen)}`);
    assert.ok(seen.every((x) => x[2] === steps), `${id} 總步數固定`);
  };
  for (const [id, steps] of [['python-env', 6], ['image-render', 4], ['asr', 7], ['manga-local', 7], ['manga-ocr-vl', 5], ['llama-server', 5], ['plamo-2b', 5], ['haas-ja', 6]]) {
    await check(id, 'install', steps);
  }
  assert.deepEqual(seen.at(-1).slice(1), [6, 6]);
  seen.length = 0;
  await run(comp, 'plamo-2b', 'remove');
  assert.deepEqual(seen, [['stopping', null, null], ['removing', null, null], ['committing', null, null]]);

  const s2 = setup(t);
  H.makeVenv(s2.env.root, {});
  comp = s2.make({ testHooks: { onPhase: async () => { const j = await jobOf(comp); seen.push([j.phase, j.step, j.steps]); } } });
  await check('python-env', 'takeover', 8);
  assert.deepEqual(seen.map((x) => x[1]), [1, 2, 3, 4, 5, 6, 7, 8, 8, 8]);
});

test('步數：暖機（提交之後）仍是最後一步；失敗還原時沒有步數也沒有留下前一步的數字', async (t) => {
  const s = setup(t);
  const seen = {};
  let comp;
  const onPhase = async (p) => { const j = await jobOf(comp); seen[p] = [j.phase, j.step, j.steps, j.progress]; };
  comp = s.make({ testHooks: { onPhase } });
  await run(comp, 'llama-server');
  await run(comp, 'plamo-2b');
  assert.deepEqual(seen.warmup, ['selftest', 5, 5, null]);
  await run(comp, 'python-env');
  s.ctl.fail.add('pip-download');
  await run(comp, 'image-render');
  assert.deepEqual(seen.rollback, ['rollback', null, null, null]);
});

test('elapsedMs：這個階段經過多久，換階段重新算；啟動時的復原也有', async (t) => {
  let clock = 1_800_000_000_000;
  const s = setup(t, { now: () => clock, limits: { recoveryWaitMs: 60_000 } });
  const seen = {};
  let comp;
  comp = s.make({ testHooks: { onPhase: async (p) => {
    const before = (await jobOf(comp)).elapsedMs;
    clock += 80_000;
    seen[p] = [before, (await jobOf(comp)).elapsedMs];
    if (p === 'venv') throw C.CRASH;
  } } });
  await run(comp, 'python-env');
  assert.deepEqual(seen, Object.fromEntries(['stopping', 'download', 'python-install', 'swap', 'venv'].map((p) => [p, [0, 80_000]])));

  const file = path.join(s.env.root, 'components', 'job.json');
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), child: { pid: 999999 } }));
  let alive = true;
  const again = s.make({ listProcesses: async () => (alive ? [{ pid: 999999 }] : []) });
  const recovering = again.start();
  clock += 3000;
  assert.deepEqual(await jobOf(again), {
    id: 'python-env', action: 'recover', phase: 'recovering', step: null, steps: null, elapsedMs: 3000, progress: null, cancelRequested: false, cancellable: false,
  });
  alive = false;
  await recovering;
});
