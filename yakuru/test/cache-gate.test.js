'use strict';
/* 用 API 額度時，同一份固定說明先送一批建快取，其餘等它的回應開始（plans/yakuru-api-credit.md「實作補充」）。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const claude = require('../claude');
const { createCacheGate, CACHE_TTL_MS, MAX_START_WAIT_MS } = require('../cache-gate');
const { createWarmPool } = require('../claude-pool');

const FAKE = path.join(__dirname, '..', 'test-fixtures', 'fake-claude.js');
const CONFIG = Object.freeze({ claude: { command: process.execPath, argsPrefix: [FAKE] } });
const quiet = { info: () => {}, warn: () => {} };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tick = () => new Promise((r) => setImmediate(r));
const START = JSON.stringify({ type: 'stream_event', event: { type: 'message_start' } });
const INIT = JSON.stringify({ type: 'system', subtype: 'init' });

async function until(cond, label, timeoutMs = 15000) {
  const end = Date.now() + timeoutMs;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`等待逾時：${label}`);
    await sleep(15);
  }
}

let root;
let seq = 0;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-gate-')); });
test.after(() => until(() => {
  try { fs.rmSync(root, { recursive: true, force: true }); return true; } catch { return false; }
}, '子行程收尾後清掉暫存'));

function fakeClock() {
  let t = 1000;
  const timers = new Set();
  return {
    now: () => t,
    setTimer: (fn, ms) => { const x = { fn, at: t + ms }; timers.add(x); return x; },
    clearTimer: (x) => { timers.delete(x); },
    pending: () => timers.size,
    advance(ms) {
      t += ms;
      for (const x of [...timers]) if (x.at <= t) { timers.delete(x); x.fn(); }
    },
  };
}

function unit() {
  const clock = fakeClock();
  const gate = createCacheGate(clock);
  const credit = (gen = 1) => ({ source: 'credit', gen });
  const join = ({ model = 'sonnet', systemPrompt = 'S', lease = credit(), renew = () => lease, signal } = {}) => {
    const turn = gate.turn({ model, systemPrompt, signal });
    const b = { turn, passed: false, lease: null };
    b.done = turn.enter(lease, renew).then((l) => { b.passed = true; b.lease = l; });
    return b;
  };
  return { clock, gate, credit, join };
}
const passed = async (...list) => { await tick(); return list.map((b) => b.passed); };

test('同鍵：第一批先過，init 不算開始，回應開始才放行其餘；之後的直接過', async () => {
  const { clock, join } = unit();
  const [a, b, c] = [join(), join(), join()];
  assert.deepEqual(await passed(a, b, c), [true, false, false]);
  a.turn.sawLine(INIT);
  a.turn.sawLine('不是 JSON');
  a.turn.sawLine(JSON.stringify({ type: 'stream_event', event: { type: 'ping' } }));
  assert.deepEqual(await passed(b, c), [false, false]);
  a.turn.sawLine(START);
  assert.deepEqual(await passed(b, c, join()), [true, true, true]);
  assert.equal(clock.pending(), 0, '計時器都清掉');
});

test('不同說明、模型、計費世代互不等；haiku、月費、沒有 lease 完全不等', async () => {
  const { credit, join } = unit();
  const all = [join(), join({ systemPrompt: 'T' }), join({ model: 'opus' }), join({ lease: credit(2) })];
  const free = [{ model: 'haiku' }, { lease: { source: 'subscription', gen: null } }, { lease: null }];
  for (const o of free) all.push(join(o), join(o));
  assert.deepEqual(await passed(...all), all.map(() => true));
});

test('第一批沒開始就失敗 → 立刻全部放行，之後新來的也不等；有人開始後恢復', async () => {
  const { clock, join } = unit();
  const [a, b, c] = [join(), join(), join()];
  await tick();
  a.turn.leave(false);
  assert.deepEqual(await passed(b, c), [true, true]);
  join({ systemPrompt: 'T' });
  const [d, e] = [join(), join()];
  assert.deepEqual(await passed(d, e), [true, true], '別的鍵順手回收時，失敗狀態要留著');
  b.turn.sawLine(START);
  clock.advance(CACHE_TTL_MS);
  assert.deepEqual(await passed(join(), join()), [true, false], '恢復正常');
});

test('失敗之前就送出的那批開始了 → 清掉失敗狀態', async () => {
  const { clock, join } = unit();
  const a = join();
  const b = join();
  await tick();
  clock.advance(MAX_START_WAIT_MS);
  await tick();
  clock.advance(5000);
  a.turn.leave();
  b.turn.sawLine(START);
  clock.advance(CACHE_TTL_MS - 5000);
  assert.deepEqual(await passed(join(), join()), [true, false]);
});

test('失敗狀態過了快取有效期就清掉', async () => {
  const { clock, join } = unit();
  const a = join();
  await tick();
  a.turn.leave();
  clock.advance(CACHE_TTL_MS - 1);
  assert.deepEqual(await passed(join(), join()), [true, true]);
  clock.advance(1);
  assert.deepEqual(await passed(join(), join()), [true, false]);
});

test('第一批被中止不算失敗：下一批接手，其餘照樣等', async () => {
  const { join } = unit();
  const lead = new AbortController();
  const a = join({ signal: lead.signal });
  const b = join();
  await tick();
  lead.abort();
  a.turn.leave();
  await tick();
  const [d, e] = [join(), join()];
  assert.deepEqual(await passed(b, d, e), [true, true, false]);
  b.turn.sawLine(START);
  assert.deepEqual(await passed(e), [true], '原本等著的那批先開始也算');
});

test('帶不帶 --bare 互不共用', async () => {
  const { credit, join } = unit();
  const bare = { ...credit(), bare: true };
  const a = join();
  const b = join({ lease: bare });
  const c = join({ lease: bare });
  assert.deepEqual(await passed(a, b, c), [true, true, false]);
  a.turn.sawLine(START);
  assert.deepEqual(await passed(c, join({ lease: { ...credit(), bare: false } })), [false, true]);
  b.turn.sawLine(START);
  assert.deepEqual(await passed(c), [true]);
});

test('第一批被中止 → 不等行程收尾就放行別人；等待中被中止 → 立刻結束、不重新拿 lease', async () => {
  const { clock, join, credit } = unit();
  const lead = new AbortController();
  const mine = new AbortController();
  const a = join({ signal: lead.signal });
  let renewed = 0;
  const b = join({ signal: mine.signal, renew: () => { renewed += 1; return credit(); } });
  const c = join();
  mine.abort();
  assert.deepEqual(await passed(a, b, c), [true, true, false]);
  assert.equal(renewed, 0);
  lead.abort();
  assert.deepEqual(await passed(c), [true]);
  assert.equal(clock.pending(), 0);
});

test('等待上限從第一批送出起算；過了上限，晚到的也不等', async () => {
  const { clock, join } = unit();
  join();
  const b = join();
  await tick();
  clock.advance(MAX_START_WAIT_MS - 1);
  const c = join();
  assert.deepEqual(await passed(b, c), [false, false]);
  clock.advance(1);
  assert.deepEqual(await passed(b, c, join()), [true, true, true]);
});

test('有效期從送出起算、每批開始時延長；過期後重新當第一批', async () => {
  const { clock, join } = unit();
  assert.ok(CACHE_TTL_MS < 5 * 60 * 1000);
  const a = join();
  await tick();
  clock.advance(5000);
  a.turn.sawLine(START);
  a.turn.leave(true);
  clock.advance(CACHE_TTL_MS - 5001);
  const b = join();
  assert.deepEqual(await passed(b), [true]);
  b.turn.sawLine(START);
  clock.advance(CACHE_TTL_MS - 1);
  assert.deepEqual(await passed(join(), join()), [true, true], '延長過');
  clock.advance(1);
  assert.deepEqual(await passed(join(), join()), [true, false], '過期重建');
});

test('等完重新拿 lease：變成月費就直接走；換了金鑰就改等新的那一組', async () => {
  const { join, credit } = unit();
  const sub = { source: 'subscription', gen: null };
  const a = join();
  const b = join({ renew: () => sub });
  const c = join({ renew: () => credit(2) });
  const other = join({ lease: credit(2) });
  await tick();
  a.turn.leave(false);
  assert.deepEqual(await passed(b, c), [true, false]);
  assert.equal(b.lease, sub);
  other.turn.sawLine(START);
  assert.deepEqual(await passed(c), [true]);
  assert.equal(c.lease.gen, 2);
});

test('整批成功卻沒看到串流事件 → 也當成快取可用，不會每次都擋', async () => {
  const { join } = unit();
  const a = join();
  await tick();
  a.turn.leave(true);
  assert.deepEqual(await passed(join(), join()), [true, true]);
});

test('兩個閘門互不影響', async () => {
  assert.deepEqual(await passed(unit().join(), unit().join()), [true, true]);
});

function billingOf({ credit = true } = {}) {
  let on = credit;
  const calls = { exhausted: 0 };
  return {
    calls,
    off: () => { on = false; },
    lease: ({ subscriptionOnly = false } = {}) => (on && !subscriptionOnly
      ? { source: 'credit', gen: 1, env: { ANTHROPIC_API_KEY: 'sk-ant-api03-FAKE' } } : { source: 'subscription', gen: null, env: {} }),
    addCost: () => {}, noteApiError: () => {},
    exhausted: () => { if (on) calls.exhausted += 1; on = false; return true; },
  };
}

function rig({ billing = billingOf(), env = {}, gate = createCacheGate() } = {}) {
  const id = seq += 1;
  const file = (n) => path.join(root, `${id}-${n}`);
  const run = (n, over = {}) => claude.runClaudeJsonFast({
    prompt: `請翻譯\n<input>\n{"items":[{"id":"1","text":"b${n}"}]}\n</input>`, model: 'sonnet', timeoutMs: 20000, config: CONFIG,
    systemPrompt: 'S', log: quiet, cwd: path.join(root, 'cwd'), billing, cacheGate: gate, ...over,
    env: { FAKE_CLAUDE_LOG: file('log'), FAKE_CLAUDE_KEY_RESULT: 'ok', ...env, ...over.env },
  });
  const rows = () => (fs.existsSync(file('log')) ? fs.readFileSync(file('log'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.kind === 'json') : []);
  return { run, rows, file, billing, go: (n) => fs.writeFileSync(file(n), '1') };
}

test('4 批 credit＋sonnet：回應開始前只啟動 1 個；開始後其餘同時啟動，不等第一批做完', async () => {
  const r = rig();
  const env = { FAKE_CLAUDE_START_HOLD_FILE: r.file('start'), FAKE_CLAUDE_STREAM_HOLD_FILE: r.file('end') };
  let finished = 0;
  const all = [1, 2, 3, 4].map((n) => r.run(n, { env }).then((x) => { finished += 1; return x; }));
  await until(() => r.rows().length === 1, '第一批啟動');
  await sleep(600);
  assert.equal(r.rows().length, 1);
  r.go('start');
  await until(() => r.rows().length === 4, '其餘啟動');
  assert.equal(finished, 0);
  r.go('end');
  const out = await Promise.all(all);
  assert.deepEqual(out.map((x) => x.data.items[0].text), ['譯:b1', '譯:b2', '譯:b3', '譯:b4']);
  assert.ok((out[0].cacheWaitMs || 0) < 300);
  assert.ok(out[1].cacheWaitMs > 500);
});

test('haiku、月費、沒傳閘門：全部同時啟動', async () => {
  for (const [billing, over] of [[billingOf(), { model: 'haiku' }], [billingOf({ credit: false }), {}], [billingOf(), { cacheGate: undefined }]]) {
    const r = rig({ billing });
    const all = [1, 2, 3].map((n) => r.run(n, { ...over, env: { FAKE_CLAUDE_START_HOLD_FILE: r.file('start') } }));
    await until(() => r.rows().length === 3, '三批都啟動');
    r.go('start');
    await Promise.all(all);
  }
});

test('第一批用完額度：等待的改走月費、不再帶金鑰，只取消一次', async () => {
  const r = rig({ env: { FAKE_CLAUDE_KEY_RESULT: 'exhausted' } });
  await Promise.all([1, 2, 3].map((n) => r.run(n)));
  assert.deepEqual(r.rows().map((x) => x.apiKey), [true, false, false, false]);
  assert.equal(r.billing.calls.exhausted, 1);
});

test('等待中取消勾選 → 等完走月費', async () => {
  const r = rig();
  const env = { FAKE_CLAUDE_START_HOLD_FILE: r.file('start') };
  const all = [1, 2].map((n) => r.run(n, { env }));
  await until(() => r.rows().length === 1, '第一批啟動');
  r.billing.off();
  r.go('start');
  await Promise.all(all);
  assert.deepEqual(r.rows().map((x) => x.apiKey), [true, false]);
});

test('第一批失敗、逾時、啟動不了：等待的都照常完成，而且不等到上限', async () => {
  for (const first of [{ env: { FAKE_CLAUDE_MODE: 'exit-error' } }, { env: { FAKE_CLAUDE_MODE: 'hang', FAKE_CLAUDE_MAX_LIFE_MS: '15000' }, timeoutMs: 1000 },
    { resolveCommand: () => ({ command: path.join(root, 'no-such.exe'), prefixArgs: [] }) }, { pool: { enabled: () => true, take: () => { throw new Error('QZ'); } } }]) {
    const r = rig({ gate: createCacheGate({ maxWaitMs: 60000 }) });
    const lead = r.run(1, first).then(() => null, (e) => e);
    const rest = await Promise.all([2, 3].map((n) => r.run(n, { timeoutMs: 40000 })));
    assert.ok(await lead instanceof Error);
    assert.equal(rest.length, 2);
  }
});

test('等待中被中止 → SHUTTING_DOWN，不啟動行程', async () => {
  const r = rig();
  const env = { FAKE_CLAUDE_START_HOLD_FILE: r.file('start') };
  const lead = r.run(1, { env });
  const ctl = new AbortController();
  const waiting = r.run(2, { env, signal: ctl.signal }).then(() => null, (e) => e);
  await until(() => r.rows().length === 1, '第一批啟動');
  ctl.abort();
  assert.equal((await waiting).code, 'SHUTTING_DOWN');
  r.go('start');
  await lead;
  assert.equal(r.rows().length, 1);
});

test('等待不吃掉時限：等得比自己的時限還久，照樣翻得完', async () => {
  const r = rig();
  const lead = r.run(1, { env: { FAKE_CLAUDE_START_HOLD_FILE: r.file('start') } });
  const waiting = r.run(2, { timeoutMs: 3000 });
  await sleep(3500);
  r.go('start');
  const [, res] = await Promise.all([lead, waiting]);
  assert.equal(res.data.items[0].text, '譯:b2');
  assert.ok(res.cacheWaitMs >= 3000);
});

test('預熱行程等完才取用；格式重試不再等', async () => {
  const pool = createWarmPool({ getSize: () => 0, log: quiet });
  pool.setEnabled(true);
  try {
    let takes = 0;
    const spy = { enabled: () => true, take: (w) => { takes += 1; return pool.take(w); } };
    const r = rig({ env: { FAKE_CLAUDE_MODE: 'bad-once' } });
    const env = { FAKE_CLAUDE_START_HOLD_FILE: r.file('start') };
    const all = [1, 2].map((n) => r.run(n, { env, pool: spy }));
    await until(() => r.rows().length === 1, '第一批啟動');
    assert.equal(takes, 1);
    r.go('start');
    const out = await Promise.all(all);
    assert.deepEqual(out.map((x) => x.retried), [true, true]);
    assert.equal(takes, 4);
  } finally { await pool.close(); }
});
