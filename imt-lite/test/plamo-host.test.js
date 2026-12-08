'use strict';
// plamo-host.js：本機 PLaMo（llama-server）常駐規則——想用的功能集合、60 秒倒數、hold／release、唯讀狀態與「立即釋放」。
// llama-server 管理器用記憶體替身（行程本身的行為在 live-plamo.test.js 用假 llama-server 測）。
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

const { createPlamoHost, plamoWanted, PLAMO_SWITCH_RELEASE_MS } = require('../plamo-host');
const { defaultConfig, deepMerge } = require('../config');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(cond, label, timeoutMs = 2000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    if (await cond()) return;
    if (Date.now() > end) throw new Error(`等待逾時：${label}`);
    await sleep(5);
  }
}

function fakePlamo() {
  const p = {
    events: new EventEmitter(), st: { state: 'stopped', errorCode: null }, ensure: [], stops: [], closed: false, autoReady: true,
    getStatus: () => ({ ...p.st }),
    ensureStarted: (o = {}) => {
      p.ensure.push(o);
      if (p.st.state === 'stopped' || (p.st.state === 'error' && o.userInitiated)) p.st = { state: p.autoReady ? 'ready' : 'loading', errorCode: null };
      return p.getStatus();
    },
    stop: (why) => { p.stops.push(why); p.st = { state: 'stopped', errorCode: null }; },
    close: async () => { p.closed = true; p.st = { state: 'stopped', errorCode: null }; },
  };
  return p;
}
function setup(t, { engine = 'claude', enabled = true, releaseMs = 120 } = {}) {
  const cfg = { current: deepMerge(defaultConfig(), { live: { engine, enabled } }) };
  const plamo = fakePlamo();
  const logs = [];
  const host = createPlamoHost({ plamo, getConfig: () => cfg.current, log: { info: (s) => logs.push(String(s)), warn: () => {} }, limits: { releaseMs } });
  t.after(() => host.close());
  return {
    host, plamo, cfg, logs,
    set: (live) => { cfg.current = deepMerge(cfg.current, { live }); host.sync('settings'); },
  };
}

test('plamoWanted：目前只看直播字幕（live.enabled 且 live.engine＝plamo）→ 回功能集合；常數 60 秒', () => {
  assert.equal(PLAMO_SWITCH_RELEASE_MS, 60000);
  assert.deepEqual([...plamoWanted(defaultConfig())], []);
  assert.deepEqual([...plamoWanted(deepMerge(defaultConfig(), { live: { engine: 'plamo' } }))], ['live']);
  assert.deepEqual([...plamoWanted(deepMerge(defaultConfig(), { live: { engine: 'plamo', enabled: false } }))], []);
  assert.deepEqual([...plamoWanted(null)], []);
});

test('狀態轉換：stopped →（選 plamo）loaded →（都不選）releasing（releaseInMs 遞減）→ 到期 stopped；倒數中又選 plamo → 取消回 loaded、不重載', async (t) => {
  const s = setup(t, { releaseMs: 300 });
  s.host.sync('startup');
  assert.deepEqual(s.host.status(), { state: 'stopped', releaseInMs: null, inUse: false, features: [], errorCode: null });
  s.set({ engine: 'plamo' });
  assert.equal(s.host.status().state, 'loaded');
  assert.deepEqual(s.host.status().features, ['live']);
  s.set({ engine: 'claude' });
  const a = s.host.status();
  assert.equal(a.state, 'releasing');
  assert.ok(a.releaseInMs > 200 && a.releaseInMs <= 300, String(a.releaseInMs));
  await sleep(100);
  assert.ok(s.host.status().releaseInMs < a.releaseInMs, '剩餘時間遞減');
  s.set({ engine: 'plamo' });
  assert.equal(s.host.status().state, 'loaded');
  assert.equal(s.plamo.ensure.filter((o) => o.userInitiated).length, 2, '改回只確認（已經 ready 不重載）');
  await sleep(350);
  assert.deepEqual(s.plamo.stops, []);
  s.set({ engine: 'claude' });
  await until(() => s.host.status().state === 'stopped', '到期 stopped');
  assert.deepEqual(s.plamo.stops, ['unused']);
});

test('狀態：loading、error（帶 errorCode）照管理器；error 時都不選 PLaMo → releasing（倒數後清掉）', async (t) => {
  const s = setup(t, { engine: 'plamo' });
  s.plamo.autoReady = false;
  s.host.sync('startup');
  assert.equal(s.host.status().state, 'loading');
  s.plamo.st = { state: 'error', errorCode: 'PLAMO_CRASHED' };
  assert.deepEqual([s.host.status().state, s.host.status().errorCode], ['error', 'PLAMO_CRASHED']);
  s.set({ engine: 'claude' });
  assert.equal(s.host.status().state, 'releasing');
  await until(() => s.host.status().state === 'stopped', 'stopped');
});

test('hold／release：倒數到期時還有人在用 → releasing（releaseInMs 0、inUse true）等最後一個 release 才停；release 時又選了 plamo 就不停', async (t) => {
  const s = setup(t, { engine: 'plamo', releaseMs: 50 });
  s.host.sync('startup');
  s.host.hold('live');
  s.set({ engine: 'claude' });
  await sleep(100);
  assert.deepEqual(s.plamo.stops, []);
  assert.deepEqual(s.host.status(), { state: 'releasing', releaseInMs: 0, inUse: true, features: [], errorCode: null });
  s.host.release('live');
  assert.deepEqual(s.plamo.stops, ['unused']);
  // 等使用者 release 期間改回 plamo：不停
  const b = setup(t, { engine: 'plamo', releaseMs: 30 });
  b.host.sync('startup');
  b.host.hold('live');
  b.set({ engine: 'claude' });
  await sleep(60);
  b.set({ engine: 'plamo' });
  b.host.release('live');
  assert.deepEqual(b.plamo.stops, []);
  assert.equal(b.host.status().state, 'loaded');
});

test('立即釋放（releaseNow）：只有 releasing 且沒人在用才停；loaded／loading／stopped／error（還有人選）→ PLAMO_NOT_RELEASING；有會話在用 → PLAMO_IN_USE；都不動作', async (t) => {
  const s = setup(t, { engine: 'plamo', releaseMs: 60000 });
  assert.deepEqual(s.host.releaseNow(), { ok: false, code: 'PLAMO_NOT_RELEASING' }, 'stopped');
  s.host.sync('startup');
  assert.deepEqual(s.host.releaseNow(), { ok: false, code: 'PLAMO_NOT_RELEASING' }, 'loaded（還有功能選 PLaMo）');
  s.plamo.st = { state: 'error', errorCode: 'PLAMO_CRASHED' };
  assert.deepEqual(s.host.releaseNow(), { ok: false, code: 'PLAMO_NOT_RELEASING' }, 'error 但還選著');
  s.plamo.st = { state: 'ready', errorCode: null };
  s.host.hold('live');
  s.set({ engine: 'claude' });
  assert.equal(s.host.status().state, 'releasing');
  assert.deepEqual(s.host.releaseNow(), { ok: false, code: 'PLAMO_IN_USE' });
  assert.deepEqual(s.plamo.stops, []);
  s.host.release('live');
  assert.deepEqual(s.host.releaseNow(), { ok: true });
  assert.deepEqual(s.plamo.stops, ['manual']);
  assert.equal(s.host.status().state, 'stopped');
  assert.equal(s.host._timer(), false, '倒數已清掉');
  assert.ok(s.logs.some((l) => l.includes('event=plamo-release reason=manual')));
});

test('close：清掉倒數並關掉 llama-server；之後 sync 不再載入', async (t) => {
  const s = setup(t, { engine: 'plamo' });
  s.host.sync('startup');
  s.set({ engine: 'claude' });
  await s.host.close();
  assert.equal(s.plamo.closed, true);
  assert.equal(s.host._timer(), false);
  s.set({ engine: 'plamo' });
  assert.equal(s.plamo.getStatus().state, 'stopped');
});
