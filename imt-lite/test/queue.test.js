'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const { TaskQueue } = require('../queue');
const { TranslationHistory } = require('../history');

// 可由測試手動放行的工作
function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

// 等某個條件成立（每個 tick 檢查）
async function until(cond, label = '條件', timeoutMs = 3000) {
  const end = Date.now() + timeoutMs;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`等待逾時：${label}`);
    await new Promise((r) => setImmediate(r));
  }
}

test('並行上限 2：峰值不超過 2、依入隊順序開始、後開始的可先完成', async () => {
  const q = new TaskQueue({ maxConcurrency: 2, maxPending: 20 });
  const gates = Array.from({ length: 5 }, deferred);
  const started = [];
  const finished = [];
  let running = 0;
  let peak = 0;
  const promises = gates.map((g, i) => q.enqueue(async () => {
    started.push(i);
    running += 1;
    peak = Math.max(peak, running);
    try { return await g.promise; } finally { running -= 1; finished.push(i); }
  }).promise);

  await until(() => started.length === 2, '前兩筆開始');
  assert.deepEqual(started, [0, 1]);
  assert.deepEqual(q.getStats(), { active: 2, pending: 3, maxConcurrency: 2 });

  // 第 0 筆故意跑比較久：先放行第 1 筆
  gates[1].resolve('b');
  await until(() => started.length === 3, '第三筆開始');
  assert.deepEqual(started, [0, 1, 2]);
  gates[2].resolve('c');
  await until(() => started.length === 4, '第四筆開始');
  gates[3].resolve('d');
  await until(() => started.length === 5, '第五筆開始');
  gates[4].resolve('e');
  gates[0].resolve('a');

  assert.deepEqual(await Promise.all(promises), ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(started, [0, 1, 2, 3, 4]);
  assert.equal(finished[0], 1, '後開始的第 1 筆先完成');
  assert.ok(peak <= 2);
  assert.deepEqual(q.getStats(), { active: 0, pending: 0, maxConcurrency: 2 });
});

test('一筆失敗（含同步丟錯）不卡死後續、名額正確釋放', async () => {
  const q = new TaskQueue({ maxConcurrency: 1 });
  const a = q.enqueue(async () => { throw new Error('壞了'); }).promise;
  const b = q.enqueue(() => { throw new Error('同步壞了'); }).promise;
  const c = q.enqueue(async () => 'ok').promise;
  await assert.rejects(a, /壞了/);
  await assert.rejects(b, /同步壞了/);
  assert.equal(await c, 'ok');
  assert.equal(q.getStats().active, 0);
});

test('setConcurrency 動態生效', async () => {
  const q = new TaskQueue({ maxConcurrency: 1 });
  const gates = Array.from({ length: 3 }, deferred);
  let running = 0;
  const ps = gates.map((g) => q.enqueue(async () => { running += 1; try { await g.promise; } finally { running -= 1; } }).promise);
  await until(() => running === 1, '一筆執行中');
  assert.equal(q.getStats().pending, 2);
  q.setConcurrency(3);
  await until(() => running === 3, '調高後三筆同時執行');
  gates.forEach((g) => g.resolve());
  await Promise.all(ps);
});

test('maxPending 滿了 → QUEUE_FULL，不收下', async () => {
  const q = new TaskQueue({ maxConcurrency: 1, maxPending: 2 });
  const g = deferred();
  const p1 = q.enqueue(() => g.promise).promise; // 執行中
  const p2 = q.enqueue(async () => 2).promise;   // 排隊 1
  const p3 = q.enqueue(async () => 3).promise;   // 排隊 2
  const full = q.enqueue(async () => 4);
  await assert.rejects(full.promise, (e) => e.code === 'QUEUE_FULL');
  assert.equal(q.getStats().pending, 2);
  g.resolve(1);
  assert.deepEqual(await Promise.all([p1, p2, p3]), [1, 2, 3]);
});

test('cancel 對排隊中的有效、對執行中的無效', async () => {
  const q = new TaskQueue({ maxConcurrency: 1 });
  const g = deferred();
  let secondRan = false;
  const first = q.enqueue(() => g.promise);
  const second = q.enqueue(async () => { secondRan = true; });
  assert.equal(second.cancel(), true);
  await assert.rejects(second.promise, (e) => e.code === 'CANCELLED');
  assert.equal(first.cancel(), false, '執行中的不能取消');
  g.resolve('done');
  assert.equal(await first.promise, 'done');
  assert.equal(secondRan, false);
  assert.equal(second.cancel(), false, '取消兩次無效');
});

test('shutdown：排隊中全部 SHUTTING_DOWN、之後的 enqueue 拒絕、等執行中結束', async () => {
  const q = new TaskQueue({ maxConcurrency: 1 });
  const g = deferred();
  const running = q.enqueue(() => g.promise).promise;
  const waiting = [q.enqueue(async () => 1).promise, q.enqueue(async () => 2).promise];
  let drained = false;
  const done = q.shutdown().then(() => { drained = true; });
  for (const w of waiting) await assert.rejects(w, (e) => e.code === 'SHUTTING_DOWN');
  await assert.rejects(q.enqueue(async () => 3).promise, (e) => e.code === 'SHUTTING_DOWN');
  await new Promise((r) => setImmediate(r));
  assert.equal(drained, false, '執行中的還沒結束');
  g.resolve('x');
  assert.equal(await running, 'x');
  await done;
  assert.equal(drained, true);
});

// ---------------------------------------------------------------------------
// 優先權：urgent 排最前、可臨時多跑 1 個；promote() 把排隊中的升級
// ---------------------------------------------------------------------------

// 建一個 maxConcurrency=n 的佇列，回傳可逐筆放行的工作工廠
function gatedQueue(n, maxPending = 20) {
  const q = new TaskQueue({ maxConcurrency: n, maxPending });
  const started = [];
  const gates = new Map();
  const add = (name, opts) => {
    const g = deferred();
    gates.set(name, g);
    const h = q.enqueue(async () => { started.push(name); return g.promise; }, opts);
    h.promise.catch(() => {});
    return h;
  };
  return { q, started, gates, add, release: (name) => gates.get(name).resolve(name) };
}

test('urgent：active === maxConcurrency 時仍啟動；active === maxConcurrency + 1 時不啟動', async () => {
  const { q, started, add, release } = gatedQueue(2);
  add('a'); add('b');
  await until(() => started.length === 2, '兩個一般工作佔滿名額');
  add('u1', { urgent: true });
  await until(() => started.includes('u1'), 'urgent 用臨時名額啟動');
  assert.equal(q.getStats().active, 3);
  add('u2', { urgent: true });
  await new Promise((r) => setImmediate(r));
  assert.equal(started.includes('u2'), false, '已經是 maxConcurrency + 1，第二個 urgent 不啟動');
  assert.deepEqual(q.getStats(), { active: 3, pending: 1, maxConcurrency: 2 });
  release('a');
  await until(() => started.includes('u2'), '有名額釋放後第二個 urgent 啟動');
  assert.equal(q.getStats().active, 3);
  release('b'); release('u1'); release('u2');
  await until(() => q.getStats().active === 0, '全部結束');
});

test('urgent：排到等待清單最前面（urgent 之間照到達順序）', async () => {
  const { started, add, release } = gatedQueue(1);
  add('run');
  await until(() => started.length === 1, '第一筆執行中');
  add('n1'); add('n2');
  add('u1', { urgent: true });
  // 臨時名額讓 u1 立刻啟動；再來一個 urgent 就得排隊
  await until(() => started.includes('u1'), 'u1 用臨時名額啟動');
  add('u2', { urgent: true });
  add('u3', { urgent: true });
  release('run');
  await until(() => started.length === 3, '一個名額釋放');
  assert.equal(started[2], 'u2', 'urgent 先於排在前面的一般工作');
  release('u1');
  await until(() => started.length === 4, '再釋放一個');
  assert.equal(started[3], 'u3', 'urgent 之間照到達順序');
  release('u2'); release('u3');
  await until(() => started.length === 5, '一般工作接著開始');
  assert.equal(started[4], 'n1', '一般工作維持原順序');
  release('n1');
  await until(() => started.length === 6, 'n2 開始');
  assert.equal(started[5], 'n2');
  release('n2');
});

test('一般工作不佔用臨時名額：urgent 執行中、active === maxConcurrency 時一般工作仍等待', async () => {
  const { q, started, add, release } = gatedQueue(2);
  add('a'); add('b');
  await until(() => started.length === 2, '名額佔滿');
  add('u', { urgent: true });
  await until(() => started.includes('u'), 'urgent 啟動');
  add('n');
  release('a');
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.equal(started.includes('n'), false, 'active=2（b、u）＝maxConcurrency：一般工作不啟動');
  assert.equal(q.getStats().active, 2);
  release('b');
  await until(() => started.includes('n'), 'active 降到 1 後一般工作才啟動');
  release('u'); release('n');
});

test('urgent 不再進來之後，排隊中的一般工作照原順序開始，峰值不超過 maxConcurrency', async () => {
  const q = new TaskQueue({ maxConcurrency: 2 });
  const started = [];
  let running = 0;
  let peakAfterUrgent = 0;
  let urgentDone = false;
  const gates = Array.from({ length: 6 }, deferred);
  const ug = deferred();
  const ps = gates.slice(0, 2).map((g, i) => q.enqueue(async () => { started.push(i); running += 1; try { await g.promise; } finally { running -= 1; } }).promise);
  await until(() => started.length === 2, '名額佔滿');
  const up = q.enqueue(async () => { started.push('u'); running += 1; try { await ug.promise; } finally { running -= 1; urgentDone = true; } }, { urgent: true }).promise;
  ps.push(...gates.slice(2).map((g, i) => q.enqueue(async () => {
    started.push(i + 2);
    running += 1;
    if (urgentDone) peakAfterUrgent = Math.max(peakAfterUrgent, running);
    try { await g.promise; } finally { running -= 1; }
  }).promise));
  await until(() => started.includes('u'), 'urgent 啟動');
  ug.resolve();
  await up;
  for (const g of gates) g.resolve();
  await Promise.all(ps);
  assert.deepEqual(started, [0, 1, 'u', 2, 3, 4, 5]);
  assert.ok(peakAfterUrgent <= 2, `urgent 結束後峰值 ${peakAfterUrgent}`);
  assert.deepEqual(q.getStats(), { active: 0, pending: 0, maxConcurrency: 2 });
});

test('promote()：排隊中 → true、移到最前並用臨時名額啟動；已開始／已結束／已取消 → false', async () => {
  const { q, started, add, release } = gatedQueue(1);
  const run = add('run');
  await until(() => started.length === 1, '第一筆執行中');
  add('n1');
  const n2 = add('n2');
  assert.equal(n2.promote(), true, '排隊中可以升級');
  await until(() => started.includes('n2'), '升級後用臨時名額立刻啟動');
  assert.deepEqual(started, ['run', 'n2']);
  assert.equal(q.getStats().pending, 1);
  assert.equal(n2.promote(), false, '已開始');
  assert.equal(run.promote(), false, '已開始');
  const n3 = add('n3');
  assert.equal(n3.cancel(), true);
  assert.equal(n3.promote(), false, '已取消');
  release('run'); release('n2');
  await until(() => started.includes('n1'), 'n1 開始');
  release('n1');
  await run.promise;
  assert.equal(run.promote(), false, '已結束');
  // closed／QUEUE_FULL 的回傳物件也有 promote
  const full = new TaskQueue({ maxConcurrency: 1, maxPending: 0 }).enqueue(async () => 1);
  full.promise.catch(() => {});
  assert.equal(full.promote(), false);
  const closedQ = new TaskQueue();
  await closedQ.shutdown();
  const closed = closedQ.enqueue(async () => 1);
  closed.promise.catch(() => {});
  assert.equal(closed.promote(), false);
});

test('promote()：臨時名額已被佔住時移到最前排隊，下一個名額先給它', async () => {
  const { started, add, release } = gatedQueue(1);
  add('run');
  await until(() => started.length === 1, '第一筆執行中');
  add('u', { urgent: true });
  await until(() => started.includes('u'), 'urgent 佔住臨時名額');
  add('n1');
  const n2 = add('n2');
  assert.equal(n2.promote(), true);
  await new Promise((r) => setImmediate(r));
  assert.equal(started.includes('n2'), false, 'active 已是 maxConcurrency + 1');
  release('run');
  await until(() => started.length === 3, '釋放一個名額');
  assert.equal(started[2], 'n2', '升級的先於原本排在前面的 n1');
  release('u'); release('n2');
  await until(() => started.includes('n1'), 'n1 最後開始');
  release('n1');
});

test('urgent 也受 maxPending 限制；shutdown 時排隊中的 urgent 一樣 SHUTTING_DOWN', async () => {
  const q = new TaskQueue({ maxConcurrency: 1, maxPending: 1 });
  const g = deferred();
  const run = q.enqueue(() => g.promise);
  const u1 = q.enqueue(() => g.promise, { urgent: true }); // 臨時名額
  const u2 = q.enqueue(async () => 2, { urgent: true });   // 排隊 1
  const full = q.enqueue(async () => 3, { urgent: true });
  await assert.rejects(full.promise, (e) => e.code === 'QUEUE_FULL');
  q.shutdown();
  await assert.rejects(u2.promise, (e) => e.code === 'SHUTTING_DOWN');
  g.resolve('x');
  assert.equal(await run.promise, 'x');
  assert.equal(await u1.promise, 'x');
});

test('demote()：排隊中的 urgent 降回一般、回到原本到達的位置（升級來的與一開始就 urgent 的都一樣）；已開始／已結束 → false', async () => {
  const { started, add, release } = gatedQueue(1);
  const run = add('run');
  await until(() => started.length === 1, '第一筆執行中');
  add('temp', { urgent: true });
  await until(() => started.includes('temp'), '臨時名額被佔住');
  add('n1');
  const s = add('s');
  const u = add('u', { urgent: true }); // 一開始就 urgent（排在 s 之前）
  add('n2');
  assert.equal(s.promote(), true);
  assert.equal(s.demote(), true);
  assert.equal(u.demote(), true);
  assert.equal(add('n3').demote(), true, '一般工作 demote：仍在排隊 → true，順序不變');
  assert.equal(run.demote(), false, '已開始');
  release('run'); release('temp');
  for (const [i, name] of ['n1', 's', 'u', 'n2', 'n3'].entries()) {
    await until(() => started.length === i + 3, `${name} 開始`);
    assert.equal(started[i + 2], name, '照到達順序');
    release(name);
  }
  assert.equal(s.demote(), false, '已結束');
});

test('TranslationHistory：最多 20 筆、新的在前、欄位齊全', () => {
  const h = new TranslationHistory(20);
  for (let i = 1; i <= 25; i++) {
    h.add({ task: 'subtitles', model: 'sonnet', count: i, durationMs: i * 10, cached: false, retried: i === 25, ok: i !== 24, error: i === 24 ? { code: 'TIMEOUT', message: '逾時' } : undefined });
  }
  const list = h.list();
  assert.equal(list.length, 20);
  assert.equal(list[0].count, 25);
  assert.equal(list[19].count, 6);
  assert.equal(list[0].retried, true);
  assert.equal(list[0].error, null);
  assert.deepEqual(list[1].error, { code: 'TIMEOUT', message: '逾時' });
  assert.equal(list[1].ok, false);
  assert.deepEqual(Object.keys(list[0]).sort(), ['cached', 'count', 'durationMs', 'error', 'id', 'model', 'ok', 'retried', 'task', 'timestamp']);
  assert.ok(!Number.isNaN(Date.parse(list[0].timestamp)));
});
