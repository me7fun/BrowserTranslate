'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const C = require('../components');
const H = require('../test-fixtures/components-harness');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(cond, label, timeoutMs = 20000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    if (await cond()) return;
    if (Date.now() > end) throw new Error(`等待逾時：${label}`);
    await sleep(10);
  }
}

let fake;
let routes;
test.before(async () => { fake = await H.startFakeHttps(); H.serveManifest(fake, H.fullManifest()); routes = new Map(fake.routes); });
test.after(async () => { await fake.close(); });
test.afterEach(() => { fake.routes.clear(); for (const [k, v] of routes) fake.routes.set(k, v); });

const IMAGE = { numpy: '1.0', 'opencv-python-headless': '1.0', pillow: '1.0' };
const ASR = { numpy: '1.0', 'faster-whisper': '1.0', onnxruntime: '1.0', ctranslate2: '1.0' };
const TURBO = 'large-v3-turbo';
const NUPKG = 'api.nuget.org/v3-flatcontainer/python/3.13.1/python.3.13.1.nupkg';
const PREP = ['download', 'python-install', 'venv', 'pip-download', 'pip-install', 'selftest', 'waiting'];

const hfFiles = (model) => ['model.bin', 'config.json', 'tokenizer.json', ...(model.startsWith('large-v3') ? ['preprocessor_config.json', 'vocabulary.json'] : ['vocabulary.txt'])];
function addHfModel(env, model, { without = [], owner = 'x' } = {}) {
  const dir = path.join(env.hf, `models--${owner}--faster-whisper-${model}`, 'snapshots', 'abc');
  fs.mkdirSync(dir, { recursive: true });
  for (const n of hfFiles(model)) if (!without.includes(n)) fs.writeFileSync(path.join(dir, n), 'm');
  return dir;
}
function tree(dir) {
  const out = {};
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { out[`${r}/`] = null; walk(path.join(d, e.name), r); } else out[r] = fs.readFileSync(path.join(d, e.name), 'utf8');
    }
  };
  walk(dir, '');
  return out;
}

function setup(t, { packages = { ...IMAGE, ...ASR }, model = TURBO, broken = false, managedHf = true, config = {} } = {}) {
  const env = H.makeRoot('yakuru-takeover-');
  t.after(() => fs.rmSync(env.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const ctl = { fail: new Set(), delay: {}, log: env.log, hf: env.hf };
  if (broken) {
    fs.mkdirSync(path.join(env.root, 'whisper-venv', 'Lib'), { recursive: true });
    fs.writeFileSync(path.join(env.root, 'whisper-venv', 'Lib', 'mine.txt'), 'user');
  } else {
    H.makeVenv(env.root, packages);
    fs.writeFileSync(path.join(env.root, 'whisper-venv', 'mine.txt'), 'user');
  }
  if (model) addHfModel(env, model);
  if (managedHf) addHfModel(env, TURBO, { owner: 'mobiuslabsgmbh' });
  const before = tree(path.join(env.root, 'whisper-venv'));
  const make = (more = {}) => C.createComponents(H.componentOptions(env, fake, ctl, {
    maintenance: C.createMaintenance(), getConfig: () => ({ live: { asrEngine: 'whisper', whisperModel: model || TURBO, ...config } }),
    ...more, limits: { recoveryPollMs: 10, recoveryWaitMs: 200, takeoverPollMs: 20, renameRetryMs: 100, ...more.limits },
  }));
  return { env, ctl, make, before };
}
const at = (s, ...p) => path.join(s.env.root, ...p);
const jobFile = (s) => at(s, 'components', 'job.json');
const readJob = (s) => JSON.parse(fs.readFileSync(jobFile(s), 'utf8'));
const readState = (s) => JSON.parse(fs.readFileSync(at(s, 'components', 'state.json'), 'utf8')).components;
const names = (s, re) => fs.readdirSync(s.env.root).filter((n) => re.test(n));
const kept = (s) => names(s, /^whisper-venv\.old-/);
const temps = (s) => names(s, /\.imt-(new|old)-/);
const downloads = (s) => { try { return fs.readdirSync(at(s, 'downloads')).sort(); } catch { return []; } };
const by = async (comp) => Object.fromEntries((await comp.describe()).components.map((c) => [c.id, c]));
const takeover = (comp) => comp.request('takeover', { id: 'python-env', confirm: true });
async function run(comp, action = 'takeover', id = 'python-env') {
  const r = await comp.request(action, { id, confirm: true });
  await comp._jobPromise();
  return r;
}
async function expectHttp(promise, status, code) {
  await assert.rejects(promise, (e) => { assert.equal(e.status, status, e.message); assert.equal(e.code, code); return true; });
}

async function assertUntouched(s, comp, label = '') {
  assert.deepEqual(tree(at(s, 'whisper-venv')), s.before, `${label} 舊環境逐檔不變`);
  assert.ok(!fs.existsSync(at(s, 'python')), `${label} python\\ 沒留下`);
  assert.deepEqual(kept(s), [], `${label} 沒有保留資料夾`);
  assert.deepEqual(temps(s), [], `${label} 沒有暫存`);
  assert.ok(!fs.existsSync(jobFile(s)), `${label} 交易紀錄收掉`);
  assert.deepEqual(comp.maintenance.held(), [], `${label} 鎖放掉`);
  const c = await by(comp);
  assert.equal(c['python-env'].status, 'external', label);
  assert.equal(c.asr.status, 'external', `${label} 語音辨識仍可用`);
  assert.equal(c['image-render'].status, 'external', label);
  assert.deepEqual(c['manga-local'].blockers.includes('EXTERNAL_ENV'), true, label);
}
async function assertSwitched(s, comp, label = '', asr = 'installed') {
  const [k] = kept(s);
  assert.match(k || '', /^whisper-venv\.old-\d{8}-[0-9a-f]{8}$/, label);
  assert.equal(kept(s).length, 1, label);
  assert.deepEqual(tree(at(s, k)), s.before, `${label} 舊的原樣保留`);
  assert.deepEqual(temps(s), [], label);
  assert.deepEqual(downloads(s), [], label);
  assert.ok(!fs.existsSync(jobFile(s)), label);
  assert.deepEqual(comp.maintenance.held(), [], label);
  assert.deepEqual(Object.keys(readState(s)).sort(), ['asr', 'image-render', 'python-env'], label);
  const c = await by(comp);
  for (const id of ['python-env', 'image-render']) assert.equal(c[id].status, 'installed', `${label} ${id}`);
  assert.equal(c.asr.status, asr, `${label} asr`);
  assert.equal(c.asr.actions.install, asr === 'missing', `${label} asr 安裝鈕`);
  assert.equal(c['python-env'].keptOldEnv, k, label);
  assert.equal(c['python-env'].takeover, null, label);
  assert.equal(c['manga-local'].status, 'missing', label);
  assert.equal(c['manga-local'].actions.install, true, `${label} 漫畫可以裝`);
}

async function crashAt(s, { phase, hook, prep, limits } = {}) {
  const testHooks = {};
  let crashed = false;
  const crash = () => { crashed = true; throw C.CRASH; };
  if (phase) testHooks.onPhase = (p) => { if (p === phase) crash(); };
  if (hook) testHooks[hook] = (p) => { if (p === 'whisper-venv') crash(); };
  const comp = s.make({ testHooks, limits });
  if (prep) await prep(comp);
  await takeover(comp);
  await until(() => crashed, `停在 ${phase || hook}`);
  await comp._jobPromise();
  return comp;
}
async function restart(s, more = {}) {
  const comp = s.make(more);
  assert.deepEqual(comp.maintenance.held(), ['venv'], '建構時就先鎖住 venv');
  await comp.start();
  return comp;
}

test('換環境：成功一輪——舊的保留、三筆紀錄、漫畫變成可以裝；階段順序、pip 只在暫存環境跑、模型不下載', async (t) => {
  const s = setup(t);
  const phases = [];
  const comp = s.make({ testHooks: { onPhase: (p) => { phases.push(p); } } });
  await comp.start();
  const info = (await by(comp))['python-env'];
  const m = H.fullManifest().components;
  const asrFiles = m.asr.files.reduce((n, f) => n + f.size, 0);
  assert.deepEqual(info.takeover, {
    available: true, downloadSize: m['python-env'].files[0].size + 1000, installedSize: 3000 - asrFiles, restores: ['image-render', 'asr'], blockers: [],
  });
  assert.ok(!('keptOldEnv' in info));
  fake.hits.length = 0;
  const r = await run(comp);
  assert.deepEqual(r, { ok: true, id: 'python-env', action: 'takeover', phase: 'download' });
  await assertSwitched(s, comp);
  assert.deepEqual(phases, ['download', 'python-install', 'venv', 'pip-download', 'pip-install', 'selftest', 'waiting', 'swap', 'committing', 'cleanup']);
  assert.deepEqual(fake.hits, [NUPKG], '只下載 Python，模型不重下');
  const log = H.toolLog(s.ctl);
  const changing = log.filter((l) => ['pip-download', 'pip-install', 'pip-uninstall'].includes(l.tool));
  assert.equal(changing.length, 4);
  assert.ok(changing.every((l) => /^whisper-venv\.imt-new-/.test(l.dir)), '沒有對舊環境跑過 pip 安裝或移除');
  assert.ok(log.some((l) => l.tool === 'model-probe' && l.dir === 'whisper-venv'));
  assert.ok(!log.some((l) => /\.old-/.test(l.dir)), '不執行保留下來的舊環境');
  const st = readState(s);
  assert.deepEqual(st['image-render'].packages.map((p) => p.name), ['numpy', 'opencv-python-headless', 'pillow']);
  assert.deepEqual(st.asr.packages.map((p) => p.name), ['faster-whisper', 'ctranslate2', 'onnxruntime']);
  assert.equal(st.asr.modelExternal, true);

  const again = s.make();
  await again.start();
  await assertSwitched(s, again, '重啟後');
  fs.rmSync(at(s, kept(s)[0]), { recursive: true });
  assert.ok(!('keptOldEnv' in (await by(again))['python-env']), '保留的資料夾刪掉後就不帶');
});

test('換環境：舊環境能用時只裝回它做得到的功能；不能用（occupied、python 跑不起來）時兩個都裝', async (t) => {
  const onlyImage = setup(t, { packages: IMAGE });
  let comp = onlyImage.make();
  assert.deepEqual((await by(comp))['python-env'].takeover.restores, ['image-render']);
  await run(comp);
  assert.deepEqual(Object.keys(readState(onlyImage)).sort(), ['image-render', 'python-env']);

  const broken = setup(t, { broken: true, model: null, managedHf: false });
  comp = broken.make();
  let c = await by(comp);
  assert.equal(c['python-env'].status, 'blocked');
  assert.deepEqual(c['python-env'].takeover.restores, ['image-render', 'asr']);
  await run(comp);
  c = await by(comp);
  for (const id of ['python-env', 'image-render']) assert.equal(c[id].status, 'installed', id);
  assert.equal(c.asr.status, 'missing', '電腦上沒有模型');
  assert.deepEqual(tree(at(broken, kept(broken)[0])), broken.before);

  const dead = setup(t);
  dead.ctl.fail.add('selftest');
  assert.deepEqual((await by(dead.make()))['python-env'].takeover.restores, ['image-render', 'asr']);
});

test('換環境：每一個階段失敗 → 舊環境逐檔不變、python\\ 沒留下、語音辨識仍可用；驗過的下載留著', async (t) => {
  const cases = [
    ['download', (s) => { fake.routes.delete(NUPKG); return s; }, 'COMPONENT_DOWNLOAD_FAILED'],
    ['python-install', (s) => s.ctl.fail.add('tar-extract'), 'COMPONENT_EXTRACT_FAILED'],
    ['venv', (s) => s.ctl.fail.add('venv'), 'COMPONENT_VENV_FAILED'],
    ['pip-download', (s) => s.ctl.fail.add('pip-download'), 'COMPONENT_PIP_FAILED'],
    ['pip-install', (s) => s.ctl.fail.add('pip-install'), 'COMPONENT_PIP_FAILED'],
    ['selftest', (s) => s.ctl.fail.add('new-selftest'), 'COMPONENT_SELFTEST_FAILED'],
    ['swap', (s) => s.ctl.fail.add('new-selftest'), 'COMPONENT_SELFTEST_FAILED'],
  ];
  for (const [phase, breakIt, code] of cases) {
    const s = setup(t);
    let broken = false;
    const comp = s.make({ testHooks: { onPhase: (p) => { if (p === phase && !broken) { broken = true; breakIt(s); } } } });
    await run(comp);
    s.ctl.fail.clear();
    await assertUntouched(s, comp, phase);
    const p = (await by(comp))['python-env'];
    assert.equal(p.errorCode, code, phase);
    assert.equal(p.takeover.available, true, `${phase} 可以再試`);
    if (phase === 'download') { for (const [k, v] of routes) fake.routes.set(k, v); continue; }
    assert.ok(downloads(s).includes('python-env-python.3.13.1.nupkg'), phase);
    if (phase === 'swap') {
      assert.deepEqual(downloads(s), ['asr-wheels', 'image-render-wheels', 'python-env-python.3.13.1.nupkg']);
      fake.hits.length = 0;
      await run(comp);
      assert.deepEqual(fake.hits, [], '再試一次沿用下載');
      await assertSwitched(s, comp, '再試一次');
    }
  }
});

test('換環境：每一個階段取消 → 還原、下載清掉、不算失敗；提交之後不能取消', async (t) => {
  for (const phase of [...PREP, 'swap']) {
    const s = setup(t);
    let cancelled;
    const comp = s.make({ testHooks: { onPhase: async (p) => { if (p === phase) cancelled = await comp.request('cancel', { id: 'python-env' }); } } });
    await run(comp);
    assert.equal(cancelled.deferred, !['download', 'pip-download', 'waiting'].includes(phase), phase);
    await assertUntouched(s, comp, phase);
    assert.deepEqual(downloads(s), [], phase);
    assert.equal((await by(comp))['python-env'].errorCode, null, phase);
  }
  const s = setup(t);
  let err;
  const comp = s.make({ testHooks: { onPhase: async (p) => { if (p === 'committing') await comp.request('cancel', { id: 'python-env' }).catch((e) => { err = e; }); } } });
  await run(comp);
  assert.equal(err.code, 'COMPONENT_NOT_CANCELLABLE');
  await assertSwitched(s, comp);
});

test('換環境：準備途中每一個階段當掉再啟動 → 還原，驗過的下載留著（還原表第 1 列：舊的沒動過）', async (t) => {
  for (const phase of [...PREP, 'swap']) {
    const s = setup(t);
    await crashAt(s, { phase });
    const comp = await restart(s);
    await assertUntouched(s, comp, phase);
    if (phase === 'waiting') assert.ok(downloads(s).includes('asr-wheels'));
  }
  const s = setup(t);
  await crashAt(s, { phase: 'selftest' });
  fs.rmSync(at(s, temps(s)[0]), { recursive: true });
  await assertUntouched(s, await restart(s), '沒有 N');
});

test('換環境：第一次改名後當掉（還原表第 2 列，N 在／不在）→ 舊的改名回來', async (t) => {
  for (const withNew of [true, false]) {
    const s = setup(t);
    await crashAt(s, { hook: 'afterOldRenamed' });
    assert.ok(!fs.existsSync(at(s, 'whisper-venv')) && kept(s).length === 1);
    if (!withNew) fs.rmSync(at(s, temps(s)[0]), { recursive: true });
    await assertUntouched(s, await restart(s), `N=${withNew}`);
  }
});

test('換環境：第二次改名後當掉（還原表第 3 列）→ 新的移開、舊的回來；提交後當掉 → 補寫完紀錄', async (t) => {
  const s = setup(t);
  await crashAt(s, { hook: 'afterNewPlaced' });
  assert.ok(fs.existsSync(at(s, 'whisper-venv', 'pyvenv.cfg')) && kept(s).length === 1 && temps(s).length === 0);
  await assertUntouched(s, await restart(s));
  for (const phase of ['committing', 'cleanup']) {
    const s2 = setup(t);
    await crashAt(s2, { phase });
    await assertSwitched(s2, await restart(s2), phase);
  }
});

async function assertStuck(s, comp, before, { held }) {
  assert.deepEqual(names(s, /^(whisper-venv|python)/), before, '什麼都沒刪、沒搬');
  assert.ok(fs.existsSync(jobFile(s)), '交易紀錄留著');
  assert.deepEqual(comp.maintenance.held(), held ? ['venv'] : []);
  const p = (await by(comp))['python-env'];
  assert.equal(p.status, 'failed');
  assert.equal(p.errorCode, 'RECOVERY_INCOMPLETE');
  assert.equal(p.actions.install, false, '不能走一般安裝');
  assert.equal(p.actions.remove, false);
  assert.equal(p.takeover.available, true, '可以再按一次');
}

test('換環境：不是這次造成的樣子（還原表第 4 列：三個都在）→ 不刪任何東西、鎖留著；排除後再按一次就接著做完', async (t) => {
  const s = setup(t);
  await crashAt(s, { hook: 'afterOldRenamed' });
  fs.mkdirSync(at(s, 'whisper-venv'));
  fs.writeFileSync(at(s, 'whisper-venv', 'other.txt'), 'other');
  const before = names(s, /^(whisper-venv|python)/);
  assert.equal(before.length, 4);
  const comp = await restart(s);
  await assertStuck(s, comp, before, { held: true });
  await run(comp);
  await assertStuck(s, comp, before, { held: true });
  await assertStuck(s, await restart(s), before, { held: true });
  fs.rmSync(at(s, 'whisper-venv'), { recursive: true });
  await run(comp);
  await assertSwitched(s, comp);
});

test('換環境：執行中就還原失敗（換上的當下冒出別人的資料夾）→ 一樣不刪、鎖留著、不用重啟就能再按一次', async (t) => {
  const s = setup(t);
  let once = true;
  const comp = s.make({ testHooks: { afterOldRenamed: (p) => {
    if (!once || p !== 'whisper-venv') return;
    once = false;
    fs.mkdirSync(at(s, 'whisper-venv'));
    fs.writeFileSync(at(s, 'whisper-venv', 'other.txt'), 'other');
  } } });
  await run(comp);
  const before = names(s, /^(whisper-venv|python)/);
  assert.equal(before.length, 4);
  await assertStuck(s, comp, before, { held: true });
  await expectHttp(comp.request('install', { id: 'python-env', confirm: true }), 409, 'COMPONENT_NOT_INSTALLABLE');
  fs.rmSync(at(s, 'whisper-venv'), { recursive: true });
  await run(comp);
  await assertSwitched(s, comp);
});

test('換環境：K 在、F 是別人的、N 不在 → 不當成這次換上的，不刪不搬', async (t) => {
  const s = setup(t);
  await crashAt(s, { hook: 'afterOldRenamed' });
  fs.rmSync(at(s, temps(s)[0]), { recursive: true });
  fs.mkdirSync(at(s, 'whisper-venv'));
  fs.writeFileSync(at(s, 'whisper-venv', 'other.txt'), 'other');
  const before = names(s, /^(whisper-venv|python)/);
  await assertStuck(s, await restart(s), before, { held: true });
  assert.equal(fs.readFileSync(at(s, 'whisper-venv', 'other.txt'), 'utf8'), 'other');
});

test('換環境：舊的不見了（還原表第 5 列；以及 F 其實是新的、K 被刪）→ 不刪任何東西、鎖留著；放回來後再啟動就還原', async (t) => {
  const s = setup(t);
  await crashAt(s, { phase: 'selftest' });
  fs.renameSync(at(s, 'whisper-venv'), path.join(s.env.dir, 'away'));
  const before = names(s, /^(whisper-venv|python)/);
  await assertStuck(s, await restart(s), before, { held: true });
  fs.renameSync(path.join(s.env.dir, 'away'), at(s, 'whisper-venv'));
  await assertUntouched(s, await restart(s));

  const s2 = setup(t);
  await crashAt(s2, { hook: 'afterNewPlaced' });
  fs.rmSync(at(s2, kept(s2)[0]), { recursive: true });
  await assertStuck(s2, await restart(s2), ['python', 'whisper-venv'], { held: true });
});

test('換環境：還原途中再次當掉（每一步）→ 下次啟動接著還原完', async (t) => {
  for (const stop of ['new-aside', 'old-back', 'new-removed', 'python-removed']) {
    const s = setup(t);
    await crashAt(s, { hook: 'afterNewPlaced' });
    let hit = false;
    const mid = s.make({ testHooks: { onRestore: (p) => { if (p === stop) { hit = true; throw C.CRASH; } } } });
    await mid.start();
    assert.equal(hit, true, stop);
    assert.ok(fs.existsSync(jobFile(s)), stop);
    await assertUntouched(s, await restart(s), stop);
  }
  const s = setup(t);
  let crashed = false;
  const comp = s.make({ testHooks: { onPhase: (p) => {
    if (p === 'swap') s.ctl.fail.add('new-selftest');
    if (p === 'rollback') { crashed = true; throw C.CRASH; }
  } } });
  await run(comp);
  assert.equal(crashed, true);
  s.ctl.fail.clear();
  await assertUntouched(s, await restart(s), 'rollback');
});

test('換環境：資料夾被占用，改不了名 → COMPONENT_FILE_LOCKED、什麼都沒換', { skip: process.platform !== 'win32' }, async (t) => {
  const s = setup(t);
  let fd;
  const comp = s.make({ testHooks: { onPhase: (p) => { if (p === 'swap') fd = fs.openSync(at(s, 'whisper-venv', 'mine.txt'), 'r'); } } });
  await run(comp);
  fs.closeSync(fd);
  await assertUntouched(s, comp);
  assert.equal((await by(comp))['python-env'].errorCode, 'COMPONENT_FILE_LOCKED');
});

test('換環境：新的刪不掉但舊的已經回原位 → 紀錄留著、鎖放掉、語音辨識可用；之後再試就收乾淨', { skip: process.platform !== 'win32' }, async (t) => {
  const s = setup(t);
  await crashAt(s, { phase: 'selftest' });
  const holder = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { cwd: at(s, temps(s)[0]), windowsHide: true });
  await sleep(200);
  const comp = await restart(s);
  try {
    assert.deepEqual(comp.maintenance.held(), []);
    assert.ok(fs.existsSync(jobFile(s)));
    assert.deepEqual(tree(at(s, 'whisper-venv')), s.before);
    assert.equal((await by(comp)).asr.status, 'external');
  } finally {
    const closed = new Promise((r) => { holder.once('close', r); });
    holder.kill();
    await closed;
  }
  await assertUntouched(s, await restart(s));
});

test('換環境：只有其他大小模型的 HF 快取、快取缺檔、完全沒有模型 → 都能換；新環境找不到舊的找得到的模型 → 還原', async (t) => {
  for (const [label, o, asr] of [
    ['其他大小', { model: 'medium', managedHf: false }, 'installed'],
    ['完全沒有', { model: null, managedHf: false }, 'missing'],
  ]) {
    const s = setup(t, o);
    const comp = s.make();
    assert.deepEqual((await by(comp))['python-env'].takeover.restores, ['image-render', 'asr'], label);
    await run(comp);
    await assertSwitched(s, comp, label, asr);
    assert.ok(H.toolLog(s.ctl).filter((l) => l.tool === 'model-probe').every((l) => l.args.at(-1) === (o.model || TURBO)), label);
  }
  const partial = setup(t, { model: null, managedHf: false });
  addHfModel(partial.env, TURBO, { without: ['model.bin'] });
  const c1 = partial.make();
  await run(c1);
  await assertSwitched(partial, c1, '缺檔', 'missing');

  for (const phase of ['selftest', 'swap']) {
    const s = setup(t);
    const comp = s.make({ testHooks: { onPhase: (p) => { if (p === phase) s.ctl.fail.add('new-model'); } } });
    await run(comp);
    s.ctl.fail.clear();
    await assertUntouched(s, comp, phase);
    assert.equal((await by(comp))['python-env'].errorCode, 'COMPONENT_SELFTEST_FAILED', phase);
  }
  const s = setup(t);
  s.ctl.fail.add('model-probe');
  const comp = s.make();
  await run(comp);
  await assertUntouched(s, comp, '比對指令本身失敗');
});

test('換環境：準備期間不鎖 venv、其他元件照舊顯示；使用中會等、可以取消、用完就接著換', async (t) => {
  const s = setup(t);
  let inUse = true;
  let stops = 0;
  const locked = {};
  const views = {};
  const comp = s.make({
    hooks: { inUse: () => inUse, stopIdle: async () => { stops += 1; return true; } },
    testHooks: { onPhase: async (p) => { locked[p] = comp.maintenance.locked('venv'); views[p] = await by(comp); } },
  });
  await takeover(comp);
  const done = comp._jobPromise();
  await until(async () => (await comp.describe()).job?.phase === 'waiting', 'waiting');
  await sleep(100);
  const d = await comp.describe();
  assert.ok(d.job.elapsedMs >= 100, String(d.job.elapsedMs));
  assert.deepEqual(d.job, { id: 'python-env', action: 'takeover', phase: 'waiting', step: 7, steps: 8, elapsedMs: d.job.elapsedMs, progress: null, cancelRequested: false, cancellable: true });
  assert.equal(stops, 0, '使用中不停常駐行程');
  await expectHttp(comp.request('install', { id: 'llama-server', confirm: true }), 409, 'COMPONENT_BUSY');
  await expectHttp(takeover(comp), 409, 'COMPONENT_BUSY');
  inUse = false;
  await done;
  assert.equal(stops, 1);
  for (const p of PREP) assert.equal(locked[p], false, p);
  for (const p of ['swap', 'committing']) assert.equal(locked[p], true, p);
  for (const p of [...PREP, 'swap']) {
    assert.equal(views[p].asr.status, 'external', p);
    assert.equal(views[p]['image-render'].status, 'external', p);
    assert.deepEqual(views[p]['manga-local'].blockers, ['EXTERNAL_ENV'], p);
    assert.equal(views[p]['python-env'].status, 'installing', p);
    assert.equal(views[p]['python-env'].takeover.available, false, p);
    assert.equal(views[p]['python-env'].actions.cancel, true, p);
  }
  assert.equal(views.committing['python-env'].actions.cancel, false);
  await assertSwitched(s, comp);

  const s2 = setup(t);
  const c2 = s2.make({ hooks: { inUse: () => true }, limits: { takeoverPollMs: 60000 } });
  await takeover(c2);
  const done2 = c2._jobPromise();
  await until(() => c2._job()?.phase === 'waiting', 'waiting');
  await sleep(50);
  await c2.request('cancel', { id: 'python-env' });
  await done2;
  await assertUntouched(s2, c2);
});

test('換環境：停不掉閒置的常駐行程 → COMPONENT_IN_USE、還原；等待中關伺服器 → 還原、紀錄收掉', async (t) => {
  const s = setup(t);
  const comp = s.make({ hooks: { stopIdle: async () => false } });
  await run(comp);
  await assertUntouched(s, comp);
  assert.equal((await by(comp))['python-env'].errorCode, 'COMPONENT_IN_USE');

  const s2 = setup(t);
  const c2 = s2.make({ hooks: { inUse: () => true } });
  await takeover(c2);
  await until(() => c2._job()?.phase === 'waiting', 'waiting');
  await c2.close();
  await assertUntouched(s2, s2.make());
});

test('換環境：modelExternal 的語音辨識——沒有受管模型、快取裡有就是已安裝；移除只移除套件；中途當掉再移除也不動模型；重裝不換掉使用者的模型資料夾', async (t) => {
  const s = setup(t);
  const mine = at(s, 'models', 'whisper', TURBO, 'mine.bin');
  fs.mkdirSync(path.dirname(mine), { recursive: true });
  fs.writeFileSync(mine, 'user');
  const comp = s.make();
  await run(comp);
  assert.equal((await by(comp)).asr.status, 'installed');

  s.ctl.fail.add('import-faster_whisper');
  let c = await by(s.make());
  assert.equal(c.asr.status, 'failed');
  assert.deepEqual(c.asr.blockers, ['TARGET_EXISTS']);
  assert.equal(c.asr.actions.install, false);
  assert.equal(c.asr.actions.remove, true);
  s.ctl.fail.clear();

  const dying = s.make({ testHooks: { onPhase: (p) => { if (p === 'removing') throw C.CRASH; } } });
  await run(dying, 'remove', 'asr');
  const comp2 = s.make();
  await comp2.start();
  assert.equal(fs.readFileSync(mine, 'utf8'), 'user');
  assert.ok(!('asr' in readState(s)));
  assert.deepEqual(Object.keys(H.readSite(s.env.root)).sort(), ['numpy', 'opencv-python-headless', 'pillow', 'pip']);
  c = await by(comp2);
  assert.equal(c['image-render'].status, 'installed');
});

const SITE = ['ctranslate2', 'faster-whisper', 'numpy', 'onnxruntime', 'opencv-python-headless', 'pillow', 'pip'];
const site = (s) => Object.keys(H.readSite(s.env.root)).sort();
const managedModel = (s, ...p) => at(s, 'models', 'whisper', TURBO, ...p);

test('換環境後沒有 Whisper 模型：語音辨識可以按安裝，裝好後模型與套件都記在這裡，移除時一起移除', async (t) => {
  const s = setup(t, { model: null, managedHf: false });
  const comp = s.make();
  await run(comp);
  const { packages } = readState(s).asr;
  assert.equal(packages.length, 3);
  const c = (await by(comp)).asr;
  assert.equal(c.status, 'missing');
  assert.deepEqual(c.blockers, []);
  assert.equal(c.errorCode, null);
  assert.equal(c.actions.install, true);
  assert.equal(c.actions.remove, true);
  fake.hits.length = 0;
  await run(comp, 'install', 'asr');
  assert.equal(fake.hits.length, 5, '下載受管模型的五個檔');
  const r = readState(s).asr;
  assert.ok(!('modelExternal' in r));
  assert.deepEqual(r.packages, packages, '套件紀錄沿用');
  assert.ok(fs.existsSync(managedModel(s, 'model.bin')));
  assert.equal((await by(s.make())).asr.status, 'installed');
  assert.deepEqual(site(s), SITE);
  await run(comp, 'remove', 'asr');
  assert.ok(!fs.existsSync(managedModel(s)));
  assert.ok(!('asr' in readState(s)));
  assert.deepEqual(site(s), ['numpy', 'opencv-python-headless', 'pillow', 'pip']);
});

test('換環境後沒有 Whisper 模型：安裝失敗、取消、當掉 → 紀錄與套件原樣，之後可以再裝', async (t) => {
  for (const how of ['fail', 'cancel', 'crash']) {
    const s = setup(t, { model: null, managedHf: false });
    await run(s.make());
    const before = readState(s);
    let comp = s.make({ testHooks: { onPhase: async (p) => {
      if (p !== 'selftest') return;
      if (how === 'crash') throw C.CRASH;
      if (how === 'cancel') await comp.request('cancel', { id: 'asr' });
      else s.ctl.fail.add('selftest');
    } } });
    await run(comp, 'install', 'asr');
    s.ctl.fail.clear();
    if (how === 'crash') { comp = s.make(); await comp.start(); }
    assert.deepEqual(readState(s), before, how);
    assert.deepEqual(site(s), SITE, how);
    assert.ok(!fs.existsSync(managedModel(s)), how);
    const c = (await by(comp)).asr;
    assert.equal(c.status, how === 'fail' ? 'failed' : 'missing', how);
    assert.equal(c.actions.install, true, how);
    const again = s.make();
    await run(again, 'install', 'asr');
    assert.equal((await by(again)).asr.status, 'installed', how);
  }
});

test('換環境後沒有 Whisper 模型：直接移除只動套件，Python 環境之後也能移除；使用者自己的模型資料夾擋安裝、不擋移除', async (t) => {
  const s = setup(t, { model: null, managedHf: false });
  const comp = s.make();
  await run(comp);
  fs.mkdirSync(managedModel(s), { recursive: true });
  fs.writeFileSync(managedModel(s, 'mine.bin'), 'user');
  const c = (await by(comp)).asr;
  assert.equal(c.status, 'blocked');
  assert.deepEqual(c.blockers, ['TARGET_EXISTS']);
  assert.equal(c.actions.install, false);
  assert.equal(c.actions.remove, true);
  await expectHttp(comp.request('install', { id: 'asr', confirm: true }), 409, 'COMPONENT_BLOCKED');
  await run(comp, 'remove', 'asr');
  assert.ok(!('asr' in readState(s)));
  assert.deepEqual(tree(managedModel(s)), { 'mine.bin': 'user' });
  await run(comp, 'remove', 'image-render');
  assert.equal((await by(comp))['python-env'].actions.remove, true);
});

test('換環境後的語音辨識看設定的 Whisper 大小在不在快取：其他大小有就算有、換成沒有的大小就能安裝、缺任何必要檔算沒有', async (t) => {
  const s = setup(t, { model: 'small', managedHf: false });
  const live = { asrEngine: 'whisper', whisperModel: 'small' };
  const comp = s.make({ getConfig: () => ({ live }) });
  await run(comp);
  const status = async () => (await by(comp)).asr.status;
  assert.equal(await status(), 'installed');
  live.whisperModel = 'medium';
  assert.equal(await status(), 'missing');
  live.whisperModel = 'small';
  assert.equal(await status(), 'installed');
  for (const model of ['small', TURBO]) {
    live.whisperModel = model;
    const dir = addHfModel(s.env, model);
    for (const n of hfFiles(model)) {
      fs.renameSync(path.join(dir, n), path.join(dir, 'away'));
      await comp.describe({ recheck: true });
      assert.equal(await status(), 'missing', `${model} 缺 ${n}`);
      fs.renameSync(path.join(dir, 'away'), path.join(dir, n));
    }
    await comp.describe({ recheck: true });
    assert.equal(await status(), 'installed', model);
  }
  s.ctl.fail.add('model-probe');
  await comp.describe({ recheck: true });
  assert.equal(await status(), 'installed', '查不出來時不當成沒有');
});

test('換環境：受管的 Whisper 模型完整時照用，紀錄不加 modelExternal、不比對 HF 快取', async (t) => {
  const s = setup(t, { model: null, managedHf: false });
  const dir = at(s, 'models', 'whisper', TURBO);
  fs.mkdirSync(dir, { recursive: true });
  for (const n of C.WHISPER_MODEL_FILES) fs.writeFileSync(path.join(dir, n), 'x');
  fs.writeFileSync(path.join(dir, 'installed.json'), JSON.stringify({ model: TURBO, files: C.WHISPER_MODEL_FILES.map((n) => ({ path: n, size: 1 })) }));
  const before = tree(dir);
  const comp = s.make();
  await run(comp);
  await assertSwitched(s, comp);
  assert.ok(!('modelExternal' in readState(s).asr));
  assert.deepEqual(tree(dir), before);
  assert.ok(!H.toolLog(s.ctl).some((l) => l.tool === 'model-probe'));
});

test('換環境：條件不符時拒絕，什麼都不動；空的 python\\ 可以', async (t) => {
  const body = { id: 'python-env', confirm: true };
  const s = setup(t);
  const comp = s.make();
  await expectHttp(comp.request('takeover', { id: 'asr', confirm: true }), 400, 'INVALID_REQUEST');
  await expectHttp(comp.request('takeover', { id: 'nope', confirm: true }), 400, 'COMPONENT_UNKNOWN');
  await expectHttp(comp.request('takeover', { id: 'python-env' }), 400, 'CONFIRM_REQUIRED');
  await expectHttp(comp.request('takeover', { ...body, path: 'C:\\x' }), 400, 'INVALID_REQUEST');

  const lowDisk = s.make({ diskFree: () => 1000 });
  const p = (await by(lowDisk))['python-env'];
  assert.equal(p.takeover.available, false);
  assert.deepEqual(p.takeover.blockers, ['LOW_DISK']);
  await expectHttp(lowDisk.request('takeover', body), 409, 'COMPONENT_BLOCKED');

  fs.mkdirSync(at(s, 'python'));
  assert.equal((await by(comp))['python-env'].takeover.available, true);
  fs.writeFileSync(at(s, 'python', 'mine.txt'), 'user');
  assert.equal((await by(comp))['python-env'].takeover, null);
  await expectHttp(comp.request('takeover', body), 409, 'COMPONENT_NOT_INSTALLABLE');
  assert.deepEqual(tree(at(s, 'whisper-venv')), s.before);
  assert.deepEqual(tree(at(s, 'python')), { 'mine.txt': 'user' });
  fs.rmSync(at(s, 'python', 'mine.txt'));
  await run(comp);
  await assertSwitched(s, comp);
  await expectHttp(comp.request('takeover', body), 409, 'COMPONENT_ALREADY_PRESENT');

  const none = setup(t);
  fs.rmSync(at(none, 'whisper-venv'), { recursive: true });
  const c3 = none.make();
  assert.equal((await by(c3))['python-env'].takeover, null);
  await expectHttp(c3.request('takeover', body), 409, 'COMPONENT_NOT_INSTALLABLE');
  for (const [id, x] of Object.entries(await by(c3))) assert.equal('takeover' in x, id === 'python-env', id);
});

test('換環境：清單把要裝回的元件標成不能裝 → 不給換（409，不是 500）；上次沒收完也一樣', async (t) => {
  const manifest = H.fullManifest();
  manifest.components.asr = { available: false };
  const s = setup(t);
  const comp = s.make({ manifest });
  assert.equal((await by(comp))['python-env'].takeover, null);
  await expectHttp(takeover(comp), 409, 'COMPONENT_NOT_INSTALLABLE');
  await crashAt(s, { hook: 'afterOldRenamed' });
  fs.mkdirSync(at(s, 'whisper-venv'));
  const stuck = await restart(s, { manifest });
  assert.equal((await by(stuck))['python-env'].takeover, null);
  await expectHttp(takeover(stuck), 409, 'COMPONENT_UNAVAILABLE');
});

test('換環境：交易紀錄被改壞（保留資料夾指到別處）→ 不刪不搬，算還原失敗', async (t) => {
  const s = setup(t);
  await crashAt(s, { hook: 'afterOldRenamed' });
  const j = readJob(s);
  const good = JSON.stringify(j);
  const before = names(s, /^(whisper-venv|python)/);
  for (const patch of [{ kept: '..\\away' }, { temp: 'models' }]) {
    fs.writeFileSync(jobFile(s), JSON.stringify({ ...j, takeover: { ...j.takeover, ...patch } }));
    await assertStuck(s, await restart(s), before, { held: true });
  }
  fs.writeFileSync(jobFile(s), good);
  await assertUntouched(s, await restart(s));
});

test('換環境：修復 Python 環境後，仍記得保留的舊資料夾', async (t) => {
  const s = setup(t);
  const comp = s.make();
  await run(comp);
  const [k] = kept(s);
  fs.rmSync(at(s, 'whisper-venv', 'Scripts'), { recursive: true });
  await run(comp, 'install', 'python-env');
  const p = (await by(comp))['python-env'];
  assert.equal(p.status, 'installed', JSON.stringify(p));
  assert.equal(p.keptOldEnv, k);
});
