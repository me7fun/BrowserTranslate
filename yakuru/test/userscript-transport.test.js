'use strict';
// 號碼牌傳輸層（createTicketTransport）：Node 直接 require 純邏輯段，假的 request 與假計時器驅動。
// 對應計畫 plans/imt-lite-ticket.md「設計」第 4 節的 8 條規則與「測試方式」第 7、9 點。
const test = require('node:test');
const assert = require('node:assert/strict');
const us = require('../userscript/translate.user.js');

const flush = () => new Promise((r) => setImmediate(r));
const SUBMIT = '/translate/subtitles/submit';
const POLL = '/translate/subtitles/poll';
const tk = (n) => n.toString(16).padStart(24, '0');   // 合法的號碼牌（24 個十六進位字元）

function rig(extra = {}) {
  const reqs = [];
  const timers = new Map();
  let nextTimer = 1;
  let setTimerCalls = 0;
  const diags = [];
  let clock = 0;
  const tr = us.createTicketTransport({
    request(path, body, timeoutMs, cb) {
      const r = { path, body: JSON.parse(JSON.stringify(body)), timeoutMs, cb, aborted: false, done: false };
      reqs.push(r);
      if (typeof h.onRequest === 'function') return h.onRequest(r) || { abort() { r.aborted = true; } };
      return { abort() { r.aborted = true; } };
    },
    setTimer(fn, ms) { setTimerCalls++; const id = nextTimer++; timers.set(id, { fn, ms }); return id; },
    clearTimer(id) { timers.delete(id); },
    now: () => clock,
    onDiag: (ev, data) => diags.push([ev, data]),
    ...extra,
  });
  const h = {
    tr, reqs, timers, diags,
    get setTimerCalls() { return setTimerCalls; },
    advance(ms) { clock += ms; },
    open: () => reqs.filter((r) => !r.done && !r.aborted),
    last: () => reqs[reqs.length - 1],
    answer(r, res) { assert.equal(r.done, false, '同一筆請求只能回一次'); r.done = true; r.cb(res); },
    s202(r, ticket, pollWaitMs = 1000) { h.answer(r, { status: 202, json: { status: 'pending', ticket, pollWaitMs } }); },
    s200(r, cues, hit = false) { h.answer(r, { status: 200, json: { status: 'done', cues }, xCache: hit ? 'HIT' : 'MISS' }); },
    poll(r, results) { h.answer(r, { status: 200, json: { results } }); },
    fail(r, failure) { h.answer(r, { status: 0, failure }); },
    http(r, status, code, keyHash) { h.answer(r, { status, json: code ? { error: { code, message: 'x' } } : null, keyHash }); },
    fireTimers() { const list = [...timers.values()]; timers.clear(); for (const t of list) t.fn(); },
    send(body, opts) { const x = tr.send(body, opts); return track(x); },
  };
  return h;
}

// 追蹤 send 的結果：state = pending｜resolved｜rejected
function track(handle) {
  const t = { handle, state: 'pending', value: undefined };
  handle.promise.then((v) => { t.state = 'resolved'; t.value = v; }, (e) => { t.state = 'rejected'; t.value = e; });
  t.abort = () => handle.abort();
  t.promote = () => handle.promote();
  return t;
}

const B = (n) => ({ cues: [{ id: `c${n}`, text: `句${n}` }], targetLang: 'zh-TW' });
const CUES = (n) => [{ id: `c${n}`, text: `譯${n}` }];

test('傳輸層：常數與規格相同', () => {
  assert.equal(us.TICKET_SUBMIT_TIMEOUT_MS, 10 * 1000);
  assert.equal(us.TICKET_POLL_EXTRA_MS, 8 * 1000);
  assert.equal(us.TICKET_LIST_MAX, 16);
  assert.equal(typeof us.createTicketTransport, 'function');
});

test('規則 1：同一時間只有一筆請求；交件內容沿用呼叫端的 body（不改動原物件），逾時 10 秒', async () => {
  const h = rig();
  const body = B(1);
  const a = h.send(body);
  const b = h.send(B(2));
  const c = h.send(B(3));
  assert.equal(h.tr.supported(), null, '還不知道伺服器支不支援');
  assert.equal(h.open().length, 1);
  assert.equal(h.reqs[0].path, SUBMIT);
  assert.equal(h.reqs[0].timeoutMs, 10000);
  assert.deepEqual(h.reqs[0].body, B(1), '不帶 urgent、沒有 drop 時不帶 drop');
  assert.deepEqual(body, B(1), '呼叫端的 body 沒被改動（同步送法退路要用同一份）');
  h.s200(h.reqs[0], CUES(1), true);
  assert.equal(h.open().length, 1);
  assert.deepEqual(h.reqs[1].body, B(2));
  h.s200(h.reqs[1], CUES(2));
  h.s200(h.reqs[2], CUES(3));
  await flush();
  assert.deepEqual([a.state, b.state, c.state], ['resolved', 'resolved', 'resolved']);
  assert.deepEqual(a.value, { cues: CUES(1), cached: true }, 'X-Cache: HIT → cached');
  assert.deepEqual(b.value, { cues: CUES(2), cached: false });
  assert.equal(h.tr.supported(), true);
  assert.equal(h.reqs.length, 3, '沒有號碼牌 → 不發取件');
});

test('規則 1：urgent 交件插到其他待發交件前面（不 abort 在飛的那一筆）；待發時 promote 也一樣', async () => {
  const h = rig();
  h.send(B(1));
  h.send(B(2));
  h.send(B(3), { urgent: true });
  const d = h.send(B(4));
  h.send(B(5), { urgent: true });
  assert.equal(h.reqs[0].aborted, false);
  h.s200(h.reqs[0], CUES(1));
  assert.deepEqual(h.reqs[1].body, { ...B(3), urgent: true }, 'urgent 先送、帶 urgent: true');
  d.promote();
  h.s200(h.reqs[1], CUES(3));
  assert.deepEqual(h.reqs[2].body, { ...B(5), urgent: true }, '同為 urgent 照到達順序');
  h.s200(h.reqs[2], CUES(5));
  assert.deepEqual(h.reqs[3].body, { ...B(4), urgent: true }, '待發時被 promote → 改成 urgent，排在一般交件前面');
  h.s200(h.reqs[3], CUES(4));
  assert.deepEqual(h.reqs[4].body, B(2));
});

test('規則 2、3：202 → 取件帶目前的號碼牌與伺服器給的 pollWaitMs，逾時 waitMs + 8 秒；pending 由回呼直接接著取件（不經計時器）', async () => {
  const h = rig();
  const a = h.send(B(1));
  const b = h.send(B(2));
  assert.equal(h.setTimerCalls, 2, '計時器只用在每筆的總期限');
  h.s202(h.reqs[0], tk(1), 1500);
  assert.equal(h.reqs[1].path, SUBMIT, '還有待發的交件 → 先交件');
  h.s202(h.reqs[1], tk(2), 1500);
  const p1 = h.reqs[2];
  assert.equal(p1.path, POLL);
  assert.deepEqual(p1.body, { tickets: [tk(1), tk(2)], waitMs: 1500 });
  assert.equal(p1.timeoutMs, 1500 + 8000);
  h.poll(p1, [{ ticket: tk(1), status: 'pending' }, { ticket: tk(2), status: 'pending' }]);
  assert.equal(h.reqs.length, 4, '下一筆取件在回呼裡直接發出');
  assert.equal(h.setTimerCalls, 2, '兩筆取件之間沒有經過 setTimer');
  h.poll(h.reqs[3], [{ ticket: tk(1), status: 'done', cues: CUES(1), cached: false }, { ticket: tk(2), status: 'pending' }]);
  assert.deepEqual(h.reqs[4].body, { tickets: [tk(2)], waitMs: 1500 }, '領到的號碼牌不再帶');
  h.poll(h.reqs[4], [{ ticket: tk(2), status: 'done', cues: CUES(2), cached: true }]);
  await flush();
  assert.deepEqual(a.value, { cues: CUES(1), cached: false });
  assert.deepEqual(b.value, { cues: CUES(2), cached: true });
  assert.equal(h.reqs.length, 5, '一張號碼牌都沒有 → 不再發請求');
  assert.equal(h.timers.size, 0, '有結果的那筆清掉總期限計時器');
});

test('規則 3：pollWaitMs 限制在 200–3000（整數），沒有或不合法用 1000', async () => {
  for (const [given, want] of [[50, 200], [5000, 3000], [undefined, 1000], ['900', 1000], [1500.6, 1501], [NaN, 1000]]) {
    const h = rig();
    h.send(B(1));
    h.answer(h.reqs[0], { status: 202, json: { status: 'pending', ticket: tk(1), pollWaitMs: given } });
    assert.equal(h.reqs[1].body.waitMs, want, String(given));
    assert.equal(h.reqs[1].timeoutMs, want + 8000);
  }
});

test('規則 3：error → 以同步送法的錯誤形狀 reject；unknown → 自動重新交件一次，再 unknown → 410 TICKET_UNKNOWN', async () => {
  const h = rig();
  const a = h.send(B(1));
  const b = h.send(B(2));
  h.s202(h.reqs[0], tk(1));
  h.s202(h.reqs[1], tk(2));
  h.poll(h.reqs[2], [
    { ticket: tk(1), status: 'error', httpStatus: 503, error: { code: 'QUEUE_FULL', message: 'x' } },
    { ticket: tk(2), status: 'unknown' },
  ]);
  const re = h.reqs[3];
  assert.equal(re.path, SUBMIT, 'unknown → 重新交件');
  assert.deepEqual(re.body, B(2));
  h.s202(re, tk(3));
  assert.deepEqual(h.reqs[4].body, { tickets: [tk(3)], waitMs: 1000 });
  h.poll(h.reqs[4], [{ ticket: tk(3), status: 'unknown' }]);
  await flush();
  assert.deepEqual(a.value, { kind: 'http', status: 503, code: 'QUEUE_FULL' });
  assert.equal(us.classifyError(a.value), 'backoff', '排程器既有分類照用');
  assert.equal(b.state, 'rejected');
  assert.deepEqual(b.value, { kind: 'http', status: 410, code: 'TICKET_UNKNOWN' });
  assert.equal(us.classifyError(b.value), 'fail', '不停止整體');
  assert.equal(h.reqs.length, 5, '每筆 send 只重交一次');
});

test('規則 2：交件的其他失敗 → 同步送法的錯誤形狀（network／timeout／http），只影響這一筆', async () => {
  const h = rig();
  const a = h.send(B(1));
  const b = h.send(B(2));
  const c = h.send(B(3));
  const d = h.send(B(4));
  h.fail(h.reqs[0], 'network');
  h.fail(h.reqs[1], 'timeout');
  h.http(h.reqs[2], 503, 'QUEUE_FULL');
  h.http(h.reqs[3], 401, 'UNAUTHORIZED', 'kh01');
  await flush();
  assert.deepEqual(a.value, { kind: 'network' });
  assert.deepEqual(b.value, { kind: 'timeout' });
  assert.deepEqual(c.value, { kind: 'http', status: 503, code: 'QUEUE_FULL' });
  assert.deepEqual(d.value, { kind: 'http', status: 401, code: 'UNAUTHORIZED', keyHash: 'kh01' }, 'request 帶回的送出時通行碼雜湊附在錯誤上');
  assert.equal(h.tr.supported(), null, '沒有成功過也沒有 404 → 仍不知道');
  // 200／202 但內容不對 → 以 http 錯誤 reject（不會卡住）
  const e = h.send(B(5));
  h.answer(h.last(), { status: 202, json: { status: 'pending', ticket: 'NOT-A-TICKET' } });
  const f = h.send(B(6));
  h.answer(h.last(), { status: 200, json: { status: 'done' } });
  await flush();
  assert.deepEqual(e.value, { kind: 'http', status: 202, code: '' });
  assert.deepEqual(f.value, { kind: 'http', status: 200, code: '' });
  assert.equal(h.open().length, 0);
});

test('規則 3：取件 network → 手上所有號碼牌都以 network reject；待發的交件不受影響', async () => {
  const h = rig();
  const a = h.send(B(1));
  const b = h.send(B(2));
  h.s202(h.reqs[0], tk(1));
  h.s202(h.reqs[1], tk(2));
  const c = h.send(B(3));
  h.fail(h.reqs[2], 'network');
  await flush();
  assert.deepEqual([a.value, b.value], [{ kind: 'network' }, { kind: 'network' }]);
  assert.equal(us.stopReasonOf(a.value), 'unreachable');
  assert.equal(c.state, 'pending');
  assert.equal(h.last().path, SUBMIT);
  assert.deepEqual(h.last().body, B(3));
});

test('規則 3：取件逾時一次 → 重發取件；連續兩次 → 全部以 network reject；中間成功過就重新計數', async () => {
  const h = rig();
  const a = h.send(B(1));
  h.s202(h.reqs[0], tk(1));
  h.fail(h.reqs[1], 'timeout');
  assert.equal(h.reqs[2].path, POLL, '逾時一次 → 再取件');
  h.poll(h.reqs[2], [{ ticket: tk(1), status: 'pending' }]);
  h.fail(h.reqs[3], 'timeout');
  assert.equal(h.reqs[4].path, POLL, '中間成功過 → 這是新的第一次');
  h.fail(h.reqs[4], 'timeout');
  await flush();
  assert.deepEqual(a.value, { kind: 'network' });
  assert.equal(h.reqs.length, 5);
});

test('規則 3：取件 401／403 → 全部以 http 401 reject（停在通行碼錯誤）；其他非 200 → 全部以 http 錯誤 reject', async () => {
  const h = rig();
  const a = h.send(B(1));
  const b = h.send(B(2));
  h.s202(h.reqs[0], tk(1));
  h.s202(h.reqs[1], tk(2));
  h.http(h.reqs[2], 401, 'UNAUTHORIZED', 'kh02');
  await flush();
  assert.deepEqual(a.value, { kind: 'http', status: 401, code: 'UNAUTHORIZED', keyHash: 'kh02' });
  assert.deepEqual(b.value, a.value);
  assert.equal(us.stopReasonOf(a.value), 'auth');
  const h2 = rig();
  const c = h2.send(B(1));
  h2.s202(h2.reqs[0], tk(1));
  h2.http(h2.reqs[1], 503, 'SHUTTING_DOWN');
  const d = h2.send(B(2));
  h2.s202(h2.last(), tk(2));
  h2.answer(h2.last(), { status: 200, json: { nope: true } });   // 200 但沒有 results → 不能再取件空轉
  await flush();
  assert.deepEqual(c.value, { kind: 'http', status: 503, code: 'SHUTTING_DOWN' });
  assert.equal(us.stopReasonOf(c.value), 'shutdown');
  assert.deepEqual(d.value, { kind: 'http', status: 200, code: '' });
  assert.equal(h2.open().length, 0);
});

test('規則 4：abort 三種時機——待發（直接拿掉、不送）、交件在飛（立刻 reject；晚到的 202 進 drop、不等它）、已有號碼牌（進 drop，隨下一筆帶出）', async () => {
  const h = rig();
  const a = h.send(B(1));
  const b = h.send(B(2));
  const c = h.send(B(3));
  b.abort();                                 // 待發
  a.abort();                                 // 交件在飛
  await flush();
  assert.deepEqual([a.state, a.value], ['rejected', { kind: 'abort' }]);
  assert.deepEqual([b.state, b.value], ['rejected', { kind: 'abort' }]);
  assert.equal(h.reqs.length, 1, 'abort 不另外發請求');
  h.s202(h.reqs[0], tk(1));                  // 晚到的 202
  assert.deepEqual(h.reqs[1].body, { ...B(3), drop: [tk(1)] }, '待發的 B(2) 沒有送出；晚到的號碼牌隨下一筆交件 drop');
  h.s202(h.reqs[1], tk(3));
  assert.deepEqual(h.reqs[2].body, { tickets: [tk(3)], waitMs: 1000 }, '已送達的 drop 不再帶；被放棄的號碼牌不取件');
  c.abort();                                 // 已有號碼牌
  await flush();
  assert.equal(c.value.kind, 'abort');
  assert.equal(h.reqs.length, 3, 'abort 不另外發請求');
  h.poll(h.reqs[2], [{ ticket: tk(3), status: 'pending' }]);
  assert.equal(h.reqs.length, 3, '手上沒有號碼牌 → 不再取件（drop 留到下一筆）');
  const d = h.send(B(4));
  assert.deepEqual(h.reqs[3].body, { ...B(4), drop: [tk(3)] });
  h.s200(h.reqs[3], CUES(4));
  await flush();
  assert.equal(d.state, 'resolved');
  // 交件在飛時被 abort、晚到 200／錯誤 → 丟棄（不會再 resolve／reject 一次）
  const e = h.send(B(5));
  e.abort();
  h.s200(h.last(), CUES(5));
  const f = h.send(B(6));
  f.abort();
  h.http(h.last(), 503, 'QUEUE_FULL');
  await flush();
  assert.deepEqual([e.value, f.value], [{ kind: 'abort' }, { kind: 'abort' }]);
  assert.equal(h.timers.size, 0, 'abort 清掉總期限計時器');
});

test('規則 5：promote 兩種時機——交件在飛（晚到的 202 進 urgent）、已有號碼牌（進 urgent），隨下一筆取件帶出、送達後不再帶', async () => {
  const h = rig();
  const a = h.send(B(1));
  const b = h.send(B(2));
  a.promote();                               // 交件在飛
  h.s202(h.reqs[0], tk(1));
  assert.deepEqual(h.reqs[1].body, B(2), 'urgent 清單不放在交件裡（交件的 urgent 只能是布林）');
  h.s202(h.reqs[1], tk(2));
  assert.deepEqual(h.reqs[2].body, { tickets: [tk(1), tk(2)], waitMs: 1000, urgent: [tk(1)] });
  b.promote();                               // 已有號碼牌（取件在飛）
  h.poll(h.reqs[2], [{ ticket: tk(1), status: 'pending' }, { ticket: tk(2), status: 'pending' }]);
  assert.deepEqual(h.reqs[3].body, { tickets: [tk(1), tk(2)], waitMs: 1000, urgent: [tk(2)] }, '已送達的 urgent 不再帶');
  h.poll(h.reqs[3], [{ ticket: tk(1), status: 'pending' }, { ticket: tk(2), status: 'pending' }]);
  assert.deepEqual(h.reqs[4].body, { tickets: [tk(1), tk(2)], waitMs: 1000 });
  assert.equal(a.state, 'pending');
});

test('規則 2：404 → 這一筆、手上的號碼牌、待發的交件全部以 unsupported reject（照送出順序），之後 supported() === false、不再發請求', async () => {
  const h = rig();
  const a = h.send(B(1));
  h.s202(h.reqs[0], tk(1));                  // 先成功過
  assert.equal(h.tr.supported(), true);
  const b = h.send(B(2));
  const c = h.send(B(3));
  h.poll(h.reqs[1], [{ ticket: tk(1), status: 'pending' }]);
  assert.equal(h.reqs[2].path, SUBMIT);
  const order = [];
  for (const [n, x] of [['a', a], ['b', b], ['c', c]]) x.handle.promise.catch(() => order.push(n));
  h.http(h.reqs[2], 404, 'NOT_FOUND');       // 開關中途被關掉
  await flush();
  for (const x of [a, b, c]) assert.deepEqual(x.value, { kind: 'unsupported' });
  assert.deepEqual(order, ['a', 'b', 'c'], '照 send 的先後 reject（呼叫端照這個順序改用同步送法）');
  assert.equal(h.tr.supported(), false);
  assert.equal(h.timers.size, 0);
  const d = h.send(B(4));
  await flush();
  assert.deepEqual(d.value, { kind: 'unsupported' });
  assert.equal(h.reqs.length, 3, '不支援之後不再發請求');
  // 取件收到 404 也一樣
  const h2 = rig();
  const e = h2.send(B(1));
  h2.s202(h2.reqs[0], tk(1));
  h2.http(h2.reqs[1], 404, 'NOT_FOUND');
  await flush();
  assert.deepEqual(e.value, { kind: 'unsupported' });
  assert.equal(h2.tr.supported(), false);
});

test('規則 1 例外：手上有號碼牌時連續來 5 筆交件 → 每 2 筆交件插一筆 waitMs: 0 的取件，已完成的號碼牌在交件發完前就領到', async () => {
  const h = rig();
  const first = h.send(B(0));
  h.s202(h.reqs[0], tk(100));
  const p0 = h.reqs[1];
  assert.equal(p0.body.waitMs, 1000);
  const xs = [1, 2, 3, 4, 5].map((n) => h.send(B(n)));
  h.poll(p0, [{ ticket: tk(100), status: 'pending' }]);
  // 之後依序：交件、交件、取件(0)、交件、交件、取件(0)、交件、取件(1000)
  let n = 1;
  const seen = [];
  for (let k = 0; k < 8; k++) {
    const r = h.last();
    seen.push(r.path === SUBMIT ? 'S' : `P${r.body.waitMs}`);
    if (r.path === SUBMIT) h.s202(r, tk(n++));
    else if (k === 2) h.poll(r, [{ ticket: tk(100), status: 'done', cues: CUES(0), cached: false }]);
    else if (k < 7) h.poll(r, r.body.tickets.map((t) => ({ ticket: t, status: 'pending' })));
  }
  assert.deepEqual(seen, ['S', 'S', 'P0', 'S', 'S', 'P0', 'S', 'P1000']);
  await flush();
  assert.equal(first.state, 'resolved', '第三筆交件發出前就領到');
  assert.ok(xs.every((x) => x.state === 'pending'));
});

test('規則 3 總期限：伺服器一直回 pending → 到 deadlineMs 以 timeout reject，號碼牌進 drop（隨下一筆帶出）', async () => {
  const h = rig({ deadlineMs: 5000 });
  const a = h.send(B(1));
  h.s202(h.reqs[0], tk(1));
  for (let k = 0; k < 3; k++) h.poll(h.last(), [{ ticket: tk(1), status: 'pending' }]);
  assert.deepEqual([...h.timers.values()].map((t) => t.ms), [5000]);
  h.fireTimers();
  await flush();
  assert.deepEqual(a.value, { kind: 'timeout' });
  assert.equal(us.classifyError(a.value), 'fail');
  h.poll(h.last(), [{ ticket: tk(1), status: 'pending' }]);
  const nAfter = h.reqs.length;
  assert.equal(h.open().length, 0, '手上沒有號碼牌 → 不再取件');
  h.send(B(2));
  assert.equal(h.reqs.length, nAfter + 1);
  assert.deepEqual(h.last().body, { ...B(2), drop: [tk(1)] });
  // 預設總期限＝TRANSLATE_TIMEOUT_MS（10 分鐘）
  const h2 = rig();
  h2.send(B(1));
  assert.deepEqual([...h2.timers.values()].map((t) => t.ms), [10 * 60 * 1000]);
});

test('規則 7：reset() 之後舊請求的回呼到達 → 沒有任何 resolve／reject、不發新請求；在飛的請求被 abort', async () => {
  const h = rig();
  const a = h.send(B(1));
  const b = h.send(B(2));
  h.s202(h.reqs[0], tk(1));
  const inflight = h.reqs[1];
  h.tr.reset();
  assert.equal(inflight.aborted, true);
  assert.equal(h.timers.size, 0, '計時器全部清掉');
  h.s202(inflight, tk(2));
  await flush();
  assert.deepEqual([a.state, b.state], ['pending', 'pending']);
  assert.equal(h.reqs.length, 2, '不發新請求');
  a.abort();
  b.promote();
  await flush();
  assert.equal(a.state, 'pending', '舊世代的控制柄不再動作');
  // reset 後照常可用，舊的號碼牌不會出現在 drop
  const c = h.send(B(3));
  assert.deepEqual(h.last().body, B(3));
  h.s200(h.last(), CUES(3));
  await flush();
  assert.equal(c.state, 'resolved');
});

test('規則 3：累積 40 張 drop → 每筆最多帶 16 張，不重複、不遺漏；請求失敗的那一批再帶一次', async () => {
  const h = rig();
  const keep = h.send(B(999));
  h.s202(h.reqs[0], tk(999));
  const xs = [];
  for (let i = 0; i < 40; i++) xs.push(h.send(B(i)));
  // 依序回應：交件都給 202，取件都回 pending
  let n = 0;
  while (h.open().length) {
    const r = h.open()[0];
    if (r.path === SUBMIT) h.s202(r, tk(n++));
    else h.poll(r, r.body.tickets.map((t) => ({ ticket: t, status: 'pending' })));
    if (n === 40 && r.path === POLL) break;
  }
  assert.equal(n, 40);
  for (const x of xs) x.abort();
  await flush();
  // 在飛的那筆取件是 abort 之前發的（還帶著被放棄的號碼牌、沒有 drop）：先讓它回來
  const cur = h.open()[0];
  assert.equal(cur.path, POLL);
  assert.equal(cur.body.drop, undefined);
  h.poll(cur, cur.body.tickets.map((t) => ({ ticket: t, status: 'pending' })));
  // 之後每筆取件只帶 keep 的號碼牌，外加一批 drop
  const delivered = [];
  const batches = [];
  let failedBatch = null;
  for (let k = 0; k < 10 && h.open().length; k++) {
    const r = h.open()[0];
    assert.equal(r.path, POLL);
    assert.ok(!r.body.tickets.some((t) => t !== tk(999)), '被放棄的號碼牌不再取件');
    const drop = r.body.drop || [];
    assert.ok(drop.length <= 16);
    batches.push(drop);
    if (drop.length && !failedBatch) {
      failedBatch = drop;
      h.fail(r, 'timeout');                  // 這一批沒送達
      continue;
    }
    delivered.push(...drop);
    if (delivered.length === 40) { h.poll(r, [{ ticket: tk(999), status: 'done', cues: CUES(999), cached: false }]); break; }
    h.poll(r, [{ ticket: tk(999), status: 'pending' }]);
  }
  const nonEmpty = batches.filter((b) => b.length);
  assert.deepEqual(nonEmpty[1], failedBatch, '失敗的那一批原樣再帶一次');
  assert.deepEqual(nonEmpty.map((b) => b.length), [16, 16, 16, 8]);
  assert.equal(new Set(delivered).size, 40, '不重複');
  assert.deepEqual([...delivered].sort(), Array.from({ length: 40 }, (_, i) => tk(i)).sort(), '不遺漏');
  await flush();
  assert.equal(keep.state, 'resolved');
  assert.equal(h.open().length, 0);
});

test('規則 3：手上超過 16 張號碼牌 → 每筆取件最多帶 16 張', async () => {
  const h = rig();
  for (let i = 0; i < 20; i++) h.send(B(i));
  let n = 0;
  while (n < 20) {
    const r = h.open()[0];
    if (r.path === SUBMIT) h.s202(r, tk(n++));
    else h.poll(r, r.body.tickets.map((t) => ({ ticket: t, status: 'pending' })));
  }
  const r = h.open()[0];
  assert.equal(r.path, POLL);
  assert.equal(r.body.tickets.length, 16);
});

test('規則 8：診斷只有 op／status／held／ms（數量與時間），不含號碼牌與字幕', async () => {
  const h = rig();
  h.send(B(1));
  h.advance(5);
  h.s202(h.reqs[0], tk(7));
  h.advance(30);
  h.poll(h.reqs[1], [{ ticket: tk(7), status: 'done', cues: CUES(1), cached: false }]);
  assert.deepEqual(h.diags, [
    ['ticket', { op: 'submit', status: 202, held: 1, ms: 5 }],
    ['ticket', { op: 'poll', status: 200, held: 0, ms: 30 }],
  ]);
  const all = JSON.stringify(h.diags);
  for (const bad of [tk(7), '句1', '譯1']) assert.ok(!all.includes(bad), bad);
});

test('穩健性：request 同步拋例外 → 當成 network；request 同步回呼也不會亂掉順序', async () => {
  const h = rig();
  h.onRequest = () => { throw new Error('dispatch failed'); };
  const a = h.send(B(1));
  await flush();
  assert.deepEqual(a.value, { kind: 'network' });
  const h2 = rig();
  h2.onRequest = (r) => {
    if (r.path === SUBMIT) { r.done = true; r.cb({ status: 404, json: { error: { code: 'NOT_FOUND' } } }); }
    return null;
  };
  const b = h2.send(B(1));
  const c = h2.send(B(2));
  await flush();
  assert.deepEqual([b.value, c.value], [{ kind: 'unsupported' }, { kind: 'unsupported' }]);
  assert.equal(h2.reqs.length, 1);
});

// 翻好一段先顯示（plans/imt-lite-stream-partial.md 第 6 點）
test('onProgress：有它的號碼牌取件帶 seen；pending＋較新的 partial → 呼叫一次並更新 seen；舊的、格式錯的不叫；重交件作廢舊進度、從 0 算；沒有它的取件內容不變', async () => {
  const h = rig();
  const got = [];
  const a = h.send(B(1), { onProgress: (p) => got.push(p) });
  const b = h.send(B(2));
  h.s202(h.reqs[0], tk(1));
  h.s202(h.reqs[1], tk(2));
  assert.deepEqual(h.reqs[2].body, { tickets: [tk(1), tk(2)], waitMs: 1000, seen: { [tk(1)]: 0 } }, '只有帶 onProgress 的號碼牌進 seen');
  const p1 = { attempt: 1, version: 1, items: [{ id: 'c1', text: '先' }] };
  h.poll(h.reqs[2], [{ ticket: tk(1), status: 'pending', partial: p1 }, { ticket: tk(2), status: 'pending', partial: p1 }]);
  assert.deepEqual(got, [p1]);
  assert.deepEqual(h.reqs[3].body.seen, { [tk(1)]: 1 });
  const bads = [
    { attempt: 1, version: 1, items: [] },                 // 不比 seen 新
    { attempt: 0, version: 5, items: [] },
    { attempt: 1, version: 5, items: [{ id: 1, text: 'x' }] },
    { attempt: 1, version: 5, items: 'x' },
    null,
  ];
  for (const bad of bads) {
    h.poll(h.last(), [{ ticket: tk(1), status: 'pending', partial: bad }, { ticket: tk(2), status: 'pending' }]);
  }
  assert.equal(got.length, 1, '舊版本與格式錯的都不叫');
  h.poll(h.last(), [{ ticket: tk(1), status: 'unknown' }, { ticket: tk(2), status: 'pending' }]);
  const re = h.last();
  assert.equal(re.path, SUBMIT);
  assert.deepEqual(got[1], { attempt: 1000, version: 0, items: [] }, '重新交件：先交一份新嘗試、沒有段落的進度（舊號碼牌先顯示的作廢）');
  h.s202(re, tk(3));
  assert.deepEqual(h.last().body.seen, { [tk(3)]: 0 }, '新號碼牌的進度從 0 算');
  h.poll(h.last(), [{ ticket: tk(3), status: 'pending', partial: p1 }, { ticket: tk(2), status: 'pending' }]);
  assert.deepEqual(got[2], { attempt: 1001, version: 1, items: p1.items }, '新號碼牌的嘗試編號帶偏移，不和舊的混在一起');
  h.poll(h.last(), [{ ticket: tk(3), status: 'done', cues: CUES(1), cached: false }, { ticket: tk(2), status: 'done', cues: CUES(2), cached: false }]);
  await flush();
  assert.equal(a.state, 'resolved');
  assert.equal(b.state, 'resolved');

  // onProgress 丟例外不影響傳輸
  const h2 = rig();
  const c = h2.send(B(3), { onProgress: () => { throw new Error('boom'); } });
  h2.s202(h2.reqs[0], tk(9));
  h2.poll(h2.reqs[1], [{ ticket: tk(9), status: 'pending', partial: p1 }]);
  h2.poll(h2.reqs[2], [{ ticket: tk(9), status: 'done', cues: CUES(3), cached: false }]);
  await flush();
  assert.equal(c.state, 'resolved');
});

// 影片字幕首幾句搶先翻譯（plans/imt-lite-subtitle-first-lines.md 步驟 2）
test('onPending：交件第一次收到 202 時同步呼叫一次；200／404／錯誤／已 abort 不叫；unknown 重交件再拿到 202 不重複；回呼內送的 urgent 插在待發一般交件前；丟例外不影響號碼牌', async () => {
  // 202 → 叫一次；回呼當下已拿到號碼牌、下一次 pump 之前就同步跑完
  const h = rig();
  let calls = 0;
  let urgentSent = null;
  const a = h.send(B(1), {
    onPending: () => {
      calls++;
      assert.equal(h.reqs.length, 1, '回呼在下一筆請求發出之前');
      urgentSent = h.send(B(9), { urgent: true });
    },
  });
  h.send(B(2));
  h.send(B(3));
  h.s202(h.reqs[0], tk(1));
  assert.equal(calls, 1);
  assert.deepEqual(h.reqs[1].body, { ...B(9), urgent: true }, '回呼內送出的 urgent 緊接在後、排在待發的一般交件前面');
  h.s202(h.reqs[1], tk(2));
  assert.equal(h.reqs[2].path, POLL, '連續 2 筆交件後先插一筆取件');
  h.poll(h.reqs[2], [{ ticket: tk(1), status: 'unknown' }, { ticket: tk(2), status: 'pending' }]);
  const re = h.reqs[3];
  assert.equal(re.path, SUBMIT, 'unknown → 重新交件');
  assert.deepEqual(re.body, B(1));
  h.s202(re, tk(3));
  assert.equal(calls, 1, '重新交件再拿到 202 不重複叫');
  assert.deepEqual(h.reqs[4].body, B(2), '待發的一般交件照順序');
  h.s202(h.reqs[4], tk(4));
  h.poll(h.last(), [
    { ticket: tk(3), status: 'done', cues: CUES(1), cached: false },
    { ticket: tk(2), status: 'done', cues: CUES(9), cached: false },
    { ticket: tk(4), status: 'done', cues: CUES(2), cached: false },
  ]);
  await flush();
  assert.equal(a.state, 'resolved');
  assert.equal(urgentSent.state, 'resolved');

  // 200（命中快取）、404、交件錯誤、交件在飛時 abort（晚到的 202 進 drop）都不叫
  const h2 = rig();
  let n2 = 0;
  const on = () => { n2++; };
  h2.send(B(1), { onPending: on });
  h2.s200(h2.reqs[0], CUES(1), true);
  h2.send(B(2), { onPending: on });
  h2.fail(h2.last(), 'network');
  h2.send(B(3), { onPending: on });
  h2.http(h2.last(), 500, 'INTERNAL');
  const d = h2.send(B(4), { onPending: on });
  d.abort();
  h2.s202(h2.last(), tk(5));
  await flush();
  assert.equal(n2, 0, '200／錯誤／已放棄都不叫');
  assert.equal(d.value.kind, 'abort');
  const h3 = rig();
  let n3 = 0;
  const e = h3.send(B(1), { onPending: () => { n3++; } });
  h3.http(h3.reqs[0], 404, 'NOT_FOUND');
  await flush();
  assert.equal(n3, 0, '404 不叫');
  assert.deepEqual(e.value, { kind: 'unsupported' });

  // onPending 丟例外：號碼牌照常取件、結果照常回來
  const h4 = rig();
  const f = h4.send(B(1), { onPending: () => { throw new Error('boom'); } });
  h4.s202(h4.reqs[0], tk(8));
  assert.deepEqual(h4.reqs[1].body, { tickets: [tk(8)], waitMs: 1000 });
  h4.poll(h4.reqs[1], [{ ticket: tk(8), status: 'done', cues: CUES(1), cached: false }]);
  await flush();
  assert.deepEqual(f.value, { cues: CUES(1), cached: false });

  // 沒帶 onPending：交件內容與診斷和以前一樣（不帶任何新欄位）
  const h5 = rig();
  h5.send(B(1));
  h5.s202(h5.reqs[0], tk(6));
  assert.deepEqual(h5.reqs[0].body, B(1));
  assert.deepEqual(h5.diags, [['ticket', { op: 'submit', status: 202, held: 1, ms: 0 }]]);
});
