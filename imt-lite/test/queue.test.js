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
