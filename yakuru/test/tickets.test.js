'use strict';
// 號碼牌表單元測試：時間、計時器、亂數全部注入假的，不真的等。
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createTicketTable, MAX_TICKETS, RESULT_TTL_MS, ORPHAN_MS, SWEEP_MS, TICKET_ID_RE,
} = require('../tickets');

// 假時鐘：advance(ms) 依到期順序執行計時器（包含執行中新排的）
function fakeClock() {
  let t = 1_000_000;
  let seq = 0;
  const timers = new Map();
  const clock = {
    now: () => t,
    setTimer: (fn, ms) => { seq += 1; timers.set(seq, { at: t + Math.max(0, ms), fn }); return seq; },
    clearTimer: (id) => { timers.delete(id); },
    pending: () => timers.size,
    async advance(ms) {
      const end = t + ms;
      for (;;) {
        let next = null;
        for (const [id, x] of timers) if (x.at <= end && (!next || x.at < next[1].at)) next = [id, x];
        if (!next) break;
        timers.delete(next[0]);
        t = next[1].at;
        next[1].fn();
        await flush();
      }
      t = end;
      await flush();
    },
  };
  return clock;
}

const flush = async () => { for (let i = 0; i < 5; i += 1) await new Promise((r) => setImmediate(r)); };

function makeTable(limits) {
  const clock = fakeClock();
  let n = 0;
  const randomId = () => { n += 1; return n.toString(16).padStart(24, '0'); };
  const table = createTicketTable({ now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer, randomId, limits });
  return { clock, table };
}

// 可由測試結束的假工作
function fakeJob() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  const job = { promise, cancels: 0, promotes: 0, resolve, reject };
  job.cancel = () => { job.cancels += 1; return true; };
  job.promote = () => { job.promotes += 1; return true; };
  return job;
}

function issue(table) {
  const job = fakeJob();
  const slot = table.reserve();
  assert.ok(slot, '應該有位置');
  const id = slot.issue(job);
  return { id, job };
}

const stateOf = (table, id) => table.peek([id])[0].state;

// 回傳 { done: () => boolean, promise }
function track(p) {
  let done = false;
  const promise = p.then(() => { done = true; });
  return { done: () => done, promise };
}

test('常數與預設 id 形狀', () => {
  assert.equal(MAX_TICKETS, 64);
  assert.equal(RESULT_TTL_MS, 5 * 60 * 1000);
  assert.equal(ORPHAN_MS, 60 * 1000);
  assert.equal(SWEEP_MS, 10 * 1000);
  const table = createTicketTable();
  try {
    const slot = table.reserve();
    const id = slot.issue(fakeJob());
    assert.match(id, TICKET_ID_RE);
    assert.match(id, /^[0-9a-f]{24}$/);
  } finally {
    table.close();
  }
});

test('發號碼牌 → pending；成功 → done（含值）；失敗 → error（含錯誤）；重領回同一份', async () => {
  const { table } = makeTable();
  const a = issue(table);
  const b = issue(table);
  assert.notEqual(a.id, b.id);
  assert.deepEqual(table.peek([a.id]), [{ id: a.id, state: 'pending' }]);
  const value = { cues: [{ id: '1', text: '譯' }], cached: false };
  a.job.resolve(value);
  const err = Object.assign(new Error('逾時'), { code: 'TIMEOUT' });
  b.job.reject(err);
  await flush();
  const [ra, rb] = table.peek([a.id, b.id]);
  assert.deepEqual(ra, { id: a.id, state: 'done', value });
  assert.equal(rb.state, 'error');
  assert.equal(rb.error, err);
  assert.deepEqual(table.peek([a.id, b.id]), [ra, rb], '重領多少次都一樣');
  assert.deepEqual(table.peek(['f'.repeat(24)]), [{ id: 'f'.repeat(24), state: 'unknown' }]);
  assert.deepEqual(table.stats(), { total: 2, pending: 0, settled: 2, reserved: 0 });
  table.close();
});

test('wait：已有結果立刻回；之後有結果被叫醒；逾時回；signal 中止回；不認得的立刻回；waitMs=0 立刻回', async () => {
  const { clock, table } = makeTable();
  const a = issue(table);
  const b = issue(table);

  // 之後有結果被叫醒
  const w1 = track(table.wait([a.id, b.id], 3000));
  await flush();
  assert.equal(w1.done(), false);
  b.job.resolve({ cues: [] });
  await flush();
  assert.equal(w1.done(), true, '任一張有結果就叫醒');

  // 已有結果立刻回
  const w2 = track(table.wait([a.id, b.id], 3000));
  await flush();
  assert.equal(w2.done(), true);

  // 逾時
  const w3 = track(table.wait([a.id], 1000));
  await clock.advance(999);
  assert.equal(w3.done(), false);
  await clock.advance(1);
  assert.equal(w3.done(), true, '等滿 waitMs 回');

  // signal 中止
  const ac = new AbortController();
  const w4 = track(table.wait([a.id], 3000, ac.signal));
  await flush();
  assert.equal(w4.done(), false);
  ac.abort();
  await flush();
  assert.equal(w4.done(), true);
  const pre = new AbortController();
  pre.abort();
  const w4b = track(table.wait([a.id], 3000, pre.signal));
  await flush();
  assert.equal(w4b.done(), true, '已中止的 signal 立刻回');

  // 不認得的、waitMs=0
  const w5 = track(table.wait([a.id, 'e'.repeat(24)], 3000));
  const w6 = track(table.wait([a.id], 0));
  await flush();
  assert.equal(w5.done(), true, '不認得的號碼牌本身就是結果（unknown）');
  assert.equal(w6.done(), true);
  assert.equal(stateOf(table, a.id), 'pending');
  table.close();
});

test('drop：呼叫 cancel 並移除（之後 unknown）、叫醒等它的取件；不認得的略過；之後工作結束也不復活', async () => {
  const { table } = makeTable();
  const a = issue(table);
  const b = issue(table);
  const w = track(table.wait([a.id], 3000));
  assert.equal(table.drop([a.id, 'c'.repeat(24)]), 1);
  assert.equal(a.job.cancels, 1);
  assert.equal(b.job.cancels, 0);
  assert.equal(stateOf(table, a.id), 'unknown');
  await flush();
  assert.equal(w.done(), true);
  a.job.resolve({ cues: [] });
  await flush();
  assert.equal(stateOf(table, a.id), 'unknown', '移除後結果不寫回');
  // 已結束的被 drop：不再呼叫 cancel，只移除
  b.job.resolve({ cues: [] });
  await flush();
  table.drop([b.id]);
  assert.equal(b.job.cancels, 0);
  assert.equal(stateOf(table, b.id), 'unknown');
  table.close();
});

test('promote：只對還在等的呼叫 promote；不認得的略過', async () => {
  const { table } = makeTable();
  const a = issue(table);
  const b = issue(table);
  b.job.resolve({ cues: [] });
  await flush();
  table.promote([a.id, b.id, 'd'.repeat(24)]);
  assert.equal(a.job.promotes, 1);
  assert.equal(b.job.promotes, 0);
  table.close();
});

test('回收：結果保存 5 分鐘後移除（每 10 秒掃一次）', async () => {
  const { clock, table } = makeTable();
  const a = issue(table);
  a.job.resolve({ cues: [] });
  await flush();
  await clock.advance(RESULT_TTL_MS - SWEEP_MS);
  assert.equal(stateOf(table, a.id), 'done', '還沒到 5 分鐘');
  await clock.advance(SWEEP_MS + SWEEP_MS);
  assert.equal(stateOf(table, a.id), 'unknown', '超過 5 分鐘被回收');
  table.close();
});

test('回收：還在等的 60 秒沒人問 → 當成 drop（呼叫 cancel）；有人問就不回收', async () => {
  const { clock, table } = makeTable();
  const lonely = issue(table);
  const asked = issue(table);
  for (let i = 0; i < 4; i += 1) {
    await clock.advance(30 * 1000);
    table.touch([asked.id]);
  }
  assert.equal(stateOf(table, lonely.id), 'unknown', '60 秒沒人問被回收');
  assert.equal(lonely.job.cancels, 1);
  assert.equal(stateOf(table, asked.id), 'pending', '一直有人問');
  assert.equal(asked.job.cancels, 0);
  table.close();
});

test('reserve／release：保留中的位置算進上限 64；release 可重複呼叫；issue 後不能再 release', async () => {
  const { table } = makeTable();
  const slots = [];
  for (let i = 0; i < 63; i += 1) slots.push(table.reserve());
  assert.ok(slots.every(Boolean));
  const last = issue(table); // 第 64 個：已發出的號碼牌
  assert.equal(table.reserve(), null, '63 個保留＋1 張還在等＝滿');
  assert.deepEqual(table.stats(), { total: 1, pending: 1, settled: 0, reserved: 63 });
  slots[0].release();
  slots[0].release(); // 重複呼叫無效果
  assert.equal(table.stats().reserved, 62);
  const again = table.reserve();
  assert.ok(again);
  assert.equal(table.reserve(), null);
  const id = again.issue(fakeJob());
  again.release(); // 已 issue：無效果
  assert.equal(stateOf(table, id), 'pending');
  assert.deepEqual(table.stats(), { total: 2, pending: 2, settled: 0, reserved: 62 });
  for (const s of slots.slice(1)) s.release();
  assert.equal(table.stats().reserved, 0);
  assert.equal(last.job.cancels, 0);
  table.close();
});

test('滿載淘汰：先淘汰已領過的（最舊先）→ 再淘汰沒領過的（最舊先）→ 還在等的不淘汰；被淘汰的回 unknown', async () => {
  const { clock, table } = makeTable({ maxTickets: 4 });
  const t1 = issue(table); // 結束、沒領過（最舊）
  const t2 = issue(table); // 結束、已領過
  const t3 = issue(table); // 結束、已領過（較新）
  const t4 = issue(table); // 還在等
  t1.job.resolve({ cues: [] });
  await clock.advance(10);
  t2.job.resolve({ cues: [] });
  await clock.advance(10);
  t3.job.resolve({ cues: [] });
  await clock.advance(10);
  table.markCollected([t3.id, t2.id, t4.id]); // t4 還在等：標了也不影響

  const n1 = issue(table);
  assert.equal(stateOf(table, t2.id), 'unknown', '先淘汰已領過裡最舊的');
  assert.equal(stateOf(table, t1.id), 'done');
  const n2 = issue(table);
  assert.equal(stateOf(table, t3.id), 'unknown', '再淘汰下一個已領過的');
  assert.equal(stateOf(table, t1.id), 'done', '沒領過的比領過的晚淘汰');
  const n3 = issue(table);
  assert.equal(stateOf(table, t1.id), 'unknown', '已領過的沒了才淘汰沒領過的');
  assert.equal(table.reserve(), null, '剩下全是還在等的：拒絕');
  for (const x of [t4, n1, n2, n3]) assert.equal(stateOf(table, x.id), 'pending');
  assert.equal(t4.job.cancels, 0);
  table.close();
});

test('滿載淘汰：沒領過的之間照結束時間由舊到新', async () => {
  const { clock, table } = makeTable({ maxTickets: 2 });
  const a = issue(table);
  const b = issue(table);
  b.job.resolve({ cues: [] }); // b 先結束
  await clock.advance(10);
  a.job.resolve({ cues: [] });
  await clock.advance(10);
  issue(table);
  assert.equal(stateOf(table, b.id), 'unknown');
  assert.equal(stateOf(table, a.id), 'done');
  table.close();
});

// 表滿：一張已結束沒領過（done）＋一張還在等（busy）
async function fullTableWithOneSettled() {
  const { clock, table } = makeTable({ maxTickets: 2 });
  const done = issue(table);
  const busy = issue(table);
  done.job.resolve({ cues: [] });
  await clock.advance(10);
  return { clock, table, done, busy };
}

test('滿載：reserve 後 release（交件快取命中／當場失敗）→ 不淘汰任何號碼牌，已結束沒領過的仍領得到', async () => {
  const { table, done, busy } = await fullTableWithOneSettled();
  const slot = table.reserve();
  assert.ok(slot, '有可淘汰的：預留成功');
  slot.release();
  assert.equal(stateOf(table, done.id), 'done', '沒發號碼牌就不該淘汰');
  assert.equal(stateOf(table, busy.id), 'pending');
  assert.deepEqual(table.stats(), { total: 2, pending: 1, settled: 1, reserved: 0 });
  table.close();
});

test('滿載：reserve 時只預留、不淘汰；issue 時才淘汰，新號碼牌發得出來', async () => {
  const { table, done, busy } = await fullTableWithOneSettled();
  const slot = table.reserve();
  assert.ok(slot);
  assert.equal(stateOf(table, done.id), 'done', '預留當下還在');
  assert.deepEqual(table.stats(), { total: 2, pending: 1, settled: 1, reserved: 1 });
  const id = slot.issue(fakeJob());
  assert.equal(stateOf(table, done.id), 'unknown', 'issue 時才淘汰');
  assert.equal(stateOf(table, id), 'pending');
  assert.equal(stateOf(table, busy.id), 'pending');
  assert.deepEqual(table.stats(), { total: 2, pending: 2, settled: 0, reserved: 0 });
  table.close();
});

test('滿載：沒有任何可淘汰的（全是還在等的）→ reserve 回 null', async () => {
  const { table } = makeTable({ maxTickets: 2 });
  const a = issue(table);
  const b = issue(table);
  assert.equal(table.reserve(), null);
  assert.equal(stateOf(table, a.id), 'pending');
  assert.equal(stateOf(table, b.id), 'pending');
  table.close();
});

test('滿載：兩筆同時 reserve、只有一張可淘汰 → 第二筆回 null（不超賣）；第一筆 release 後又能預留', async () => {
  const { table, done } = await fullTableWithOneSettled();
  const first = table.reserve();
  assert.ok(first);
  assert.equal(table.reserve(), null, '唯一一張可淘汰的已被第一筆預留算走');
  first.release();
  const again = table.reserve();
  assert.ok(again, '還回去之後又能預留');
  assert.equal(table.reserve(), null);
  again.issue(fakeJob());
  assert.equal(stateOf(table, done.id), 'unknown');
  assert.equal(table.reserve(), null, '發出後全是還在等的');
  table.close();
});

test('滿載：預留後原本可淘汰的那張被 drop／回收 → issue 照樣發得出來，不多淘汰別張', async () => {
  const { clock, table } = makeTable({ maxTickets: 3, orphanMs: Infinity }); // busy 不因沒人問被回收
  const old = issue(table);
  const busy = issue(table);
  const fresh = issue(table);
  old.job.resolve({ cues: [] });
  await clock.advance(RESULT_TTL_MS - SWEEP_MS); // old 快到期
  fresh.job.resolve({ cues: [] });
  await clock.advance(10);
  const s1 = table.reserve();
  const s2 = table.reserve();
  assert.ok(s1 && s2, '兩張已結束：可以預留兩筆');
  assert.equal(table.reserve(), null);
  await clock.advance(SWEEP_MS + SWEEP_MS); // old 被回收
  assert.equal(stateOf(table, old.id), 'unknown');
  const id1 = s1.issue(fakeJob());
  assert.equal(stateOf(table, fresh.id), 'done', '回收已騰出位置，不必淘汰 fresh');
  table.drop([fresh.id]); // 第二筆指望的那張被丟掉
  const id2 = s2.issue(fakeJob());
  for (const x of [busy.id, id1, id2]) assert.equal(stateOf(table, x), 'pending');
  assert.deepEqual(table.stats(), { total: 3, pending: 3, settled: 0, reserved: 0 });
  table.close();
});

test('滿載：預留後另一張才結束並被領過 → issue 依當下順序淘汰它，預留時那張沒領過的留著', async () => {
  const { clock, table, done, busy } = await fullTableWithOneSettled();
  const slot = table.reserve();
  assert.ok(slot);
  busy.job.resolve({ cues: [] });
  await clock.advance(10);
  table.markCollected([busy.id]);
  slot.issue(fakeJob());
  assert.equal(stateOf(table, busy.id), 'unknown', '已領過的先淘汰');
  assert.equal(stateOf(table, done.id), 'done');
  table.close();
});

test('不變式：任意交錯 reserve／issue／release／結束／領取／drop，表永不超過上限、每次 issue 都發得出來', async () => {
  const { clock, table } = makeTable({ maxTickets: 4 });
  let seed = 12345;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const slots = [];
  const live = []; // { id, job }
  for (let step = 0; step < 2000; step += 1) {
    const op = rnd(6);
    if (op === 0) {
      const s = table.reserve();
      const st = table.stats();
      if (s) slots.push(s);
      else assert.ok(st.pending + st.reserved >= 4, `step ${step}：還有空間卻拒絕`);
    } else if (op === 1 && slots.length) {
      const job = fakeJob();
      const id = slots.splice(rnd(slots.length), 1)[0].issue(job);
      live.push({ id, job });
    } else if (op === 2 && slots.length) {
      slots.splice(rnd(slots.length), 1)[0].release();
    } else if (op === 3 && live.length) {
      live[rnd(live.length)].job.resolve({ cues: [] });
      await flush();
    } else if (op === 4 && live.length) {
      table.markCollected([live[rnd(live.length)].id]);
    } else if (op === 5 && live.length) {
      table.drop([live.splice(rnd(live.length), 1)[0].id]);
    }
    await clock.advance(1);
    const st = table.stats();
    assert.ok(st.total <= 4, `step ${step}：表超過上限`);
    assert.ok(st.pending + st.reserved <= 4, `step ${step}：還在等＋預留超過上限`);
  }
  table.close();
});

test('close()：叫醒所有等待中的取件、清掉回收計時器；之後的 wait 立刻回', async () => {
  const { clock, table } = makeTable();
  const a = issue(table);
  const w = track(table.wait([a.id], 3000));
  await flush();
  assert.equal(w.done(), false);
  table.close();
  await flush();
  assert.equal(w.done(), true);
  assert.equal(clock.pending(), 0, '沒有留下計時器');
  const w2 = track(table.wait([a.id], 3000));
  await flush();
  assert.equal(w2.done(), true);
  // 關閉後工作結束仍會更新狀態（關機時排隊中的工作以 SHUTTING_DOWN 結束 → error）
  a.job.reject(Object.assign(new Error('關閉中'), { code: 'SHUTTING_DOWN' }));
  await flush();
  assert.equal(stateOf(table, a.id), 'error');
});

test('forKind：別種類的號碼牌一律當作不認得——peek 回 unknown、wait 立刻回、drop／promote／touch／markCollected 都不動它', async () => {
  const { clock, table } = makeTable({ maxTickets: 2, orphanMs: 1000, sweepMs: 100 });
  const subs = table.forKind('subtitles');
  const web = table.forKind('webpage');
  const sJob = fakeJob();
  const s = subs.reserve().issue(sJob);
  const wJob = fakeJob();
  const w = web.reserve().issue(wJob);
  assert.equal(subs.peek([s])[0].state, 'pending');
  assert.equal(web.peek([s])[0].state, 'unknown');
  assert.equal(subs.peek([w])[0].state, 'unknown');
  // 不分種類的呼叫照舊看得到全部
  assert.deepEqual(table.peek([s, w]).map((x) => x.state), ['pending', 'pending']);

  // wait：別種類的 id 當作已有結果，立刻回
  const waited = track(web.wait([s], 3000));
  await flush();
  assert.equal(waited.done(), true);

  // drop／promote：別種類不動
  assert.equal(web.drop([s]), 0);
  web.promote([s]);
  assert.equal(sJob.cancels, 0);
  assert.equal(sJob.promotes, 0);
  assert.equal(subs.peek([s])[0].state, 'pending');
  subs.promote([s]);
  assert.equal(sJob.promotes, 1);

  // touch：別種類的 touch 不延後回收（s 一直只被網頁那邊問 → 當成沒人問而回收）
  await clock.advance(600);
  web.touch([s]);
  subs.touch([w]);
  await clock.advance(600);
  assert.equal(table.peek([s])[0].state, 'unknown', '字幕號碼牌沒人以字幕身分問過，被回收');
  assert.equal(sJob.cancels, 1);
  assert.equal(table.peek([w])[0].state, 'unknown', '網頁號碼牌同理');

  // markCollected：別種類不標記 → 滿載時淘汰順序不受影響
  const a = fakeJob(); const aId = subs.reserve().issue(a);
  const b = fakeJob(); const bId = web.reserve().issue(b);
  a.resolve({ cues: [], cached: false });
  await clock.advance(1); // a 比 b 早結束
  b.resolve({ items: [], cached: false });
  await flush();
  subs.markCollected([bId]); // 跨種類：不算領過（若誤標，較新的 b 會先被淘汰）
  subs.reserve().issue(fakeJob()); // 表滿：淘汰「已領過」優先，否則最舊（a）
  assert.equal(table.peek([aId])[0].state, 'unknown', '兩張都沒真的領過 → 淘汰較舊的 a');
  assert.equal(web.peek([bId])[0].state, 'done');
  assert.equal(web.forKind, undefined);
  assert.throws(() => table.forKind(''), TypeError);
  table.close();
});

// ---------------------------------------------------------------------------
// 部分進度（網頁翻譯「翻好一段先顯示」，plans/imt-lite-stream-partial.md 第 5 點）
// ---------------------------------------------------------------------------

function progressJob() {
  const job = fakeJob();
  job.prog = null;
  job.subs = [];
  job.progress = () => job.prog;
  job.onProgress = (fn) => { job.subs.push(fn); };
  job.bump = (p) => { job.prog = p; for (const fn of job.subs) fn(); };
  return job;
}

test('進度：peek 帶 progress；結算後不再帶；沒有 progress 的工作照舊', async () => {
  const { table } = makeTable();
  const job = progressJob();
  const id = table.reserve().issue(job);
  const plain = issue(table);
  assert.deepEqual(table.peek([id]), [{ id, state: 'pending' }], '還沒有進度');
  job.bump({ attempt: 1, version: 1, items: [{ id: 'a', text: '甲' }] });
  assert.deepEqual(table.peek([id])[0], { id, state: 'pending', progress: { attempt: 1, version: 1, items: [{ id: 'a', text: '甲' }] } });
  assert.deepEqual(table.peek([plain.id])[0], { id: plain.id, state: 'pending' });
  job.resolve({ items: [] });
  await flush();
  assert.equal(table.peek([id])[0].state, 'done');
  assert.equal(table.peek([id])[0].progress, undefined);
});

test('進度：只叫醒帶 seen 且看過的版本較舊的取件；沒帶 seen 的照舊等；已有較新進度立刻回', async () => {
  const { clock, table } = makeTable();
  const job = progressJob();
  const id = table.reserve().issue(job);
  const old = track(table.wait([id], 10_000));
  const fresh = track(table.wait([id], 10_000, undefined, undefined, { [id]: 0 }));
  const ahead = track(table.wait([id], 10_000, undefined, undefined, { [id]: 2 }));
  await flush();
  job.bump({ attempt: 1, version: 1, items: [] });
  await flush();
  assert.equal(fresh.done(), true, '看過 0、現在 1 → 叫醒');
  assert.equal(old.done(), false, '沒帶 seen：不因進度回');
  assert.equal(ahead.done(), false, '看過 2：版本 1 不算新');
  const now = track(table.wait([id], 10_000, undefined, undefined, { [id]: 0 }));
  await flush();
  assert.equal(now.done(), true, '已有比 seen 新的進度：立刻回');
  const same = track(table.wait([id], 10_000, undefined, undefined, { [id]: 1 }));
  await flush();
  assert.equal(same.done(), false);
  job.bump({ attempt: 1, version: 2, items: [] });
  await flush();
  assert.equal(same.done(), true);
  assert.equal(ahead.done(), false, '版本 2 仍不比看過的 2 新');
  job.resolve({ items: [] });
  await flush();
  assert.equal(old.done(), true, '有結果才回');
  assert.equal(ahead.done(), true);
  await clock.advance(10_000);
});

test('進度：forKind 的 wait 把 seen 傳下去；progress() 丟例外當作沒有進度', async () => {
  const { table } = makeTable();
  const web = table.forKind('webpage');
  const job = progressJob();
  const id = web.reserve().issue(job);
  job.bump({ attempt: 1, version: 3, items: [] });
  const w = track(web.wait([id], 10_000, undefined, { [id]: 0 }));
  await flush();
  assert.equal(w.done(), true);
  job.progress = () => { throw new Error('壞了'); };
  const bad = createTicketTable();
  const id2 = bad.reserve().issue({ promise: new Promise(() => {}), progress: () => { throw new Error('x'); } });
  assert.deepEqual(bad.peek([id2]), [{ id: id2, state: 'pending' }]);
  bad.close();
});
