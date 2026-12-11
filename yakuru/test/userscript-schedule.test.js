'use strict';
// 瀏覽器腳本純邏輯：切段、送出順序、錯誤分類、退避、排程器（假的 send 與假計時器驅動）。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const us = require('../userscript/translate.user.js');

const flush = () => new Promise((r) => setImmediate(r));

// n 句、每句文字由 textOf(i) 決定；時間每句 1 秒、長 0.8 秒
function mkCues(n, textOf = (i) => `句${i}`) {
  return Array.from({ length: n }, (_, i) => ({ id: `c${i + 1}`, begin: i * 1000, end: i * 1000 + 800, text: textOf(i), vertical: false }));
}

// ---------------------------------------------------------------------------
// chunkCues
// ---------------------------------------------------------------------------

test('常數：與計畫 4.5 一致', () => {
  assert.equal(us.CHUNK_MAX_CUES, 30);
  assert.equal(us.CHUNK_MAX_CHARS, 6000);
  assert.equal(us.CUE_MAX_CHARS, 2000);
  assert.equal(us.CONTEXT_MAX_CUES, 5);
  assert.equal(us.CONTEXT_MAX_CHARS, 1000);
  assert.equal(us.RETRY_DELAY_MS, 3000);
  assert.deepEqual([...us.BACKOFF_BASE_MS], [5000, 10000, 20000, 30000, 30000, 30000]);
});

test('chunkCues：30 句一段、最後一段不足也成段；段的形狀、begin／end、context', () => {
  const cues = mkCues(61);
  const { chunks, skipped } = us.chunkCues(cues);
  assert.deepEqual(skipped, []);
  assert.deepEqual(chunks.map((c) => c.cues.length), [30, 30, 1]);
  assert.deepEqual(chunks.map((c) => c.index), [0, 1, 2]);
  for (const c of chunks) {
    assert.deepEqual(Object.keys(c).sort(), ['begin', 'context', 'cueIds', 'cues', 'end', 'index']);
    assert.deepEqual(c.cueIds, c.cues.map((x) => x.id));
    for (const x of c.cues) assert.deepEqual(Object.keys(x).sort(), ['id', 'text']);
  }
  assert.equal(chunks[0].cues[0].id, 'c1');
  assert.equal(chunks[1].cues[0].id, 'c31');
  assert.equal(chunks[2].cueIds[0], 'c61');
  assert.deepEqual([chunks[0].begin, chunks[0].end], [0, 29800]);
  assert.deepEqual([chunks[1].begin, chunks[1].end], [30000, 59800]);
  assert.deepEqual(chunks[0].context, []);
  assert.deepEqual(chunks[1].context, ['句25', '句26', '句27', '句28', '句29'].map((text) => ({ text })));
  assert.deepEqual(us.chunkCues(mkCues(30)).chunks.length, 1, '剛好 30 句 → 1 段');
  assert.deepEqual(us.chunkCues([]), { chunks: [], skipped: [] });
  assert.deepEqual(us.chunkCues(undefined), { chunks: [], skipped: [] });
});

test('chunkCues：begin／end 取段內最小 begin 與最大 end（不是頭尾句）', () => {
  const cues = [
    { id: 'a', begin: 1000, end: 9000, text: 'x' },
    { id: 'b', begin: 1500, end: 2000, text: 'y' },
  ];
  const [c] = us.chunkCues(cues).chunks;
  assert.deepEqual([c.begin, c.end], [1000, 9000]);
});

test('chunkCues：字元合計超過 6,000 就提前切（每段 ≤ 6,000）', () => {
  const k1000 = us.chunkCues(mkCues(7, () => 'あ'.repeat(1000))).chunks;
  assert.deepEqual(k1000.map((c) => c.cues.length), [6, 1], '6×1000 = 6000 不超過');
  const k1001 = us.chunkCues(mkCues(11, () => 'あ'.repeat(1001))).chunks;
  assert.deepEqual(k1001.map((c) => c.cues.length), [5, 5, 1]);
  for (const ch of [...k1000, ...k1001]) {
    assert.ok(ch.cues.reduce((s, x) => s + x.text.length, 0) <= us.CHUNK_MAX_CHARS);
  }
});

test('chunkCues：單句超過 2,000 字元 → 不進任何段、id 進 skipped；剛好 2,000 照常', () => {
  const cues = mkCues(5, (i) => (i === 1 ? 'x'.repeat(2001) : i === 3 ? 'y'.repeat(2000) : `t${i}`));
  const { chunks, skipped } = us.chunkCues(cues);
  assert.deepEqual(skipped, ['c2']);
  assert.deepEqual(chunks.flatMap((c) => c.cueIds), ['c1', 'c3', 'c4', 'c5']);
});

test('chunkCues：context 最多 5 句、合計超過 1,000 字元從最舊的丟（可能 0 句）、不含被略過的句子', () => {
  // 30 句填滿第一段，最後 5 句各 300 字 → 1500 > 1000 → 只留最後 3 句（900）
  const a = us.chunkCues(mkCues(31, (i) => (i >= 25 && i < 30 ? String(i % 10).repeat(300) : `s${i}`))).chunks;
  assert.deepEqual(a[1].context.map((c) => c.text), ['7'.repeat(300), '8'.repeat(300), '9'.repeat(300)]);
  // 前一句就 1,001 字 → 0 句
  const b = us.chunkCues(mkCues(31, (i) => (i === 29 ? 'z'.repeat(1001) : `s${i}`))).chunks;
  assert.deepEqual(b[1].context, []);
  // 段落邊界前一句被略過 → 前文跳過它
  const c = us.chunkCues(mkCues(32, (i) => (i === 30 ? 'q'.repeat(2500) : `s${i}`))).chunks;
  assert.equal(c[1].cueIds[0], 'c32');
  assert.deepEqual(c[1].context.map((x) => x.text), ['s25', 's26', 's27', 's28', 's29']);
});

test('chunkCues：決定性——同樣輸入一定同樣輸出；不改動輸入', () => {
  const sample = us.parseTtml(fs.readFileSync(path.join(__dirname, 'fixtures', 'sample.ttml2'), 'utf8')).cues;
  const big = mkCues(400, (i) => 'あ'.repeat((i * 37) % 700));
  for (const cues of [sample, big]) {
    const before = JSON.stringify(cues);
    const x = us.chunkCues(cues);
    const y = us.chunkCues(JSON.parse(before));
    assert.equal(JSON.stringify(x), JSON.stringify(y));
    assert.equal(JSON.stringify(cues), before);
  }
  assert.equal(us.chunkCues(sample).chunks.length, 1);
});

// ---------------------------------------------------------------------------
// chunkIndexAt／planOrder
// ---------------------------------------------------------------------------

test('chunkIndexAt：段內、兩段之間 → 下一段、超過最後 → 最後一段、在第一段之前 → 0、沒有段 → -1', () => {
  const chunks = [{ begin: 1000, end: 5000 }, { begin: 8000, end: 12000 }, { begin: 12000, end: 20000 }];
  assert.equal(us.chunkIndexAt(chunks, 0), 0);
  assert.equal(us.chunkIndexAt(chunks, 1000), 0);
  assert.equal(us.chunkIndexAt(chunks, 4999), 0);
  assert.equal(us.chunkIndexAt(chunks, 5000), 1, '在第 0 段結束與第 1 段開始之間');
  assert.equal(us.chunkIndexAt(chunks, 7000), 1);
  assert.equal(us.chunkIndexAt(chunks, 12000), 2);
  assert.equal(us.chunkIndexAt(chunks, 99999), 2);
  assert.equal(us.chunkIndexAt([], 0), -1);
  assert.equal(us.chunkIndexAt(undefined, 0), -1);
});

// ---------------------------------------------------------------------------
// buildFirstLinesChunk（首幾句搶先翻譯，plans/imt-lite-subtitle-first-lines.md 步驟 1）
// ---------------------------------------------------------------------------

test('buildFirstLinesChunk：常數；從播放位置那句起最多 6 句、不超出段尾；段 ≤ 6 句或段內都播完 → null；前文照 chunkCues 規則；不改動輸入', () => {
  assert.equal(us.FIRST_LINES_MAX_CUES, 6);
  assert.equal(us.FIRST_LINES_TIMEOUT_MS, 60 * 1000);
  const cues = mkCues(61);
  const { chunks } = us.chunkCues(cues);
  const before = JSON.stringify({ cues, chunks });
  const ids = (x) => x.cues.map((c) => c.id);
  const ctx = (x) => x.context.map((c) => c.text);
  // 段首
  const a = us.buildFirstLinesChunk(cues, chunks[0], 0);
  assert.deepEqual(Object.keys(a).sort(), ['context', 'cues', 'index', 'startOffset']);
  assert.deepEqual([a.index, a.startOffset, ids(a), ctx(a)], [0, 0, ['c1', 'c2', 'c3', 'c4', 'c5', 'c6'], []]);
  assert.deepEqual(a.cues[0], { id: 'c1', text: '句0' }, '句子形狀和段裡的一樣');
  // 段中：第一句還沒播完的（end > t）起算，前文帶本段前面最近 5 句
  const b = us.buildFirstLinesChunk(cues, chunks[0], 10500);
  assert.deepEqual([b.startOffset, ids(b), ctx(b)], [10, ['c11', 'c12', 'c13', 'c14', 'c15', 'c16'], ['句5', '句6', '句7', '句8', '句9']]);
  assert.equal(us.buildFirstLinesChunk(cues, chunks[0], 10900).startOffset, 11, '兩句之間 → 下一句');
  // 段尾不足 6 句：只取到段尾，不跨段
  const c = us.buildFirstLinesChunk(cues, chunks[0], 27500);
  assert.deepEqual([c.startOffset, ids(c)], [27, ['c28', 'c29', 'c30']]);
  // 段內都播完、段太短 → null
  assert.equal(us.buildFirstLinesChunk(cues, chunks[0], 29900), null);
  assert.equal(us.buildFirstLinesChunk(cues, chunks[2], 0), null, '1 句的段');
  assert.equal(us.buildFirstLinesChunk(mkCues(6), us.chunkCues(mkCues(6)).chunks[0], 0), null, '剛好 6 句的段');
  assert.notEqual(us.buildFirstLinesChunk(mkCues(7), us.chunkCues(mkCues(7)).chunks[0], 0), null, '7 句的段照送');
  assert.equal(us.buildFirstLinesChunk(cues, null, 0), null);
  assert.equal(us.buildFirstLinesChunk(cues, { index: 0 }, 0), null);
  // 播放位置不是數字 → 段首
  assert.equal(us.buildFirstLinesChunk(cues, chunks[0], NaN).startOffset, 0);
  // 第 2 段：前文＝段的前文（前段最後 5 句）接本段前面的句子，取最近 5 句
  const d = us.buildFirstLinesChunk(cues, chunks[1], 31500);
  assert.deepEqual([d.index, d.startOffset, ids(d)[0], ctx(d)], [1, 1, 'c32', ['句26', '句27', '句28', '句29', '句30']]);
  // 上限可調
  assert.deepEqual(ids(us.buildFirstLinesChunk(cues, chunks[0], 10500, 3)), ['c11', 'c12', 'c13']);
  assert.equal(JSON.stringify({ cues, chunks }), before, '不改動字幕與段');
  // 前文合計超過 1,000 字元從最舊的丟（和 chunkCues 同規則）
  const longCues = mkCues(61, (i) => (i >= 27 && i <= 30 ? String(i % 10).repeat(300) : `s${i}`));
  const lc = us.chunkCues(longCues).chunks;
  assert.deepEqual(lc[1].context.map((x) => x.text), ['s25', 's26', '7'.repeat(300), '8'.repeat(300), '9'.repeat(300)]);
  const e = us.buildFirstLinesChunk(longCues, lc[1], 31500);
  assert.deepEqual(ctx(e), ['8'.repeat(300), '9'.repeat(300), '0'.repeat(300)]);
  // 被略過的長句（> 2,000 字元）不在段裡，也不進前文
  const skipCues = mkCues(40, (i) => (i === 12 ? 'x'.repeat(2001) : `t${i}`));
  const sc = us.chunkCues(skipCues).chunks[0];
  const g = us.buildFirstLinesChunk(skipCues, sc, 14500);
  assert.deepEqual([ids(g)[0], ctx(g)], ['c15', ['t8', 't9', 't10', 't11', 't13']]);
});

test('planOrder：目前 → 最後 → 回頭；超出範圍夾住；0 段 → []', () => {
  assert.deepEqual(us.planOrder(5, 2), [2, 3, 4, 0, 1]);
  assert.deepEqual(us.planOrder(5, 0), [0, 1, 2, 3, 4]);
  assert.deepEqual(us.planOrder(5, 4), [4, 0, 1, 2, 3]);
  assert.deepEqual(us.planOrder(5, 99), [4, 0, 1, 2, 3]);
  assert.deepEqual(us.planOrder(5, -3), [0, 1, 2, 3, 4]);
  assert.deepEqual(us.planOrder(5, NaN), [0, 1, 2, 3, 4]);
  assert.deepEqual(us.planOrder(1, 0), [0]);
  assert.deepEqual(us.planOrder(0, 0), []);
  assert.deepEqual(us.planOrder(Infinity, 0), []);
});

// ---------------------------------------------------------------------------
// classifyError／backoffDelay
// ---------------------------------------------------------------------------

test('classifyError：每一類（先看 kind，再看代碼，最後看狀態）', () => {
  const cases = [
    [{ kind: 'http', status: 503, code: 'QUEUE_FULL' }, 'backoff'],
    [{ kind: 'http', status: 401, code: 'UNAUTHORIZED' }, 'stop'],
    [{ kind: 'http', status: 403, code: 'FORBIDDEN' }, 'stop'],
    [{ kind: 'network' }, 'stop'],
    [{ kind: 'http', status: 503, code: 'ISOLATION_CHECK_FAILED' }, 'stop'],
    [{ kind: 'http', status: 502, code: 'SPAWN_ERROR' }, 'stop'],
    [{ kind: 'http', status: 503, code: 'SHUTTING_DOWN' }, 'stop'],
    // 伺服器已自己重試過一次 → 腳本不再重試
    [{ kind: 'http', status: 502, code: 'SCHEMA_MISMATCH' }, 'fail'],
    [{ kind: 'http', status: 502, code: 'INVALID_MODEL_JSON' }, 'fail'],
    [{ kind: 'http', status: 200, code: 'SCHEMA_MISMATCH' }, 'fail'],
    // 只有伺服器回報的翻譯逾時可重試
    [{ kind: 'http', status: 504, code: 'TIMEOUT' }, 'retry'],
    [{ kind: 'http', status: 504 }, 'retry'],
    [{ kind: 'http', status: 500, code: 'TIMEOUT' }, 'retry'],
    [{ kind: 'http', status: 500, code: 'UPSTREAM_TIMEOUT' }, 'fail'],
    [{ kind: 'timeout' }, 'fail'],
    [{ kind: 'timeout', status: 504, code: 'TIMEOUT' }, 'fail'],
    [{ kind: 'abort' }, 'fail'],
    [{ kind: 'http', status: 400, code: 'INVALID_REQUEST' }, 'fail'],
    [{ kind: 'http', status: 413, code: 'PAYLOAD_TOO_LARGE' }, 'fail'],
    [{ kind: 'http', status: 502, code: 'CLAUDE_EXIT_ERROR' }, 'fail'],
    [{ kind: 'http', status: 500, code: 'INTERNAL_ERROR' }, 'fail'],
    [{ kind: 'http', status: 503 }, 'fail'],
    [{}, 'fail'],
    [null, 'fail'],
    [undefined, 'fail'],
    [new Error('x'), 'fail'],
  ];
  for (const [err, want] of cases) assert.equal(us.classifyError(err), want, JSON.stringify(err));
  assert.equal(us.stopReasonOf({ kind: 'http', status: 401 }), 'auth');
  assert.equal(us.stopReasonOf({ kind: 'network' }), 'unreachable');
  assert.equal(us.stopReasonOf({ kind: 'http', status: 503, code: 'ISOLATION_CHECK_FAILED' }), 'isolation');
  assert.equal(us.stopReasonOf({ kind: 'http', status: 502, code: 'SPAWN_ERROR' }), 'isolation');
  assert.equal(us.stopReasonOf({ kind: 'http', status: 503, code: 'SHUTTING_DOWN' }), 'shutdown');
  assert.equal(us.stopReasonOf({ kind: 'http', status: 503, code: 'QUEUE_FULL' }), null);
  assert.equal(us.stopReasonOf({ kind: 'http', status: 400, code: 'toString' }), null);
});

test('backoffDelay：第 1–6 次 5／10／20／30／30／30 秒＋0–20% 抖動；第 7 次起 null', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((a) => us.backoffDelay(a, () => 0)), [5000, 10000, 20000, 30000, 30000, 30000]);
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((a) => us.backoffDelay(a, () => 1)), [6000, 12000, 24000, 36000, 36000, 36000]);
  assert.equal(us.backoffDelay(1, () => 0.5), 5500);
  assert.equal(us.backoffDelay(7, () => 0), null);
  assert.equal(us.backoffDelay(100, () => 0), null);
  assert.equal(us.backoffDelay(0, () => 0), null);
  assert.equal(us.backoffDelay(1, () => 5), 6000, 'random 超出範圍夾住');
  assert.equal(us.backoffDelay(1), 5000);
});

// ---------------------------------------------------------------------------
// createScheduler
// ---------------------------------------------------------------------------

function mkChunks(n) {
  return us.chunkCues(mkCues(n * 30)).chunks;
}

function harness({ random = 0, maxInFlight } = {}) {
  const timers = new Map();
  let nextTimer = 1;
  const sent = [];
  const chunkEvents = [];
  const statuses = [];
  const deps = {
    send(chunk, opts) {
      let resolve;
      let reject;
      const promise = new Promise((a, b) => { resolve = a; reject = b; });
      const rec = { index: chunk.index, chunk, resolve, reject, aborted: 0, opts, promoted: 0 };
      sent.push(rec);
      // h.onAbort（選填）：abort 當下同步呼叫，用來模擬 abort 觸發的重入
      return {
        promise,
        abort: () => { rec.aborted++; if (typeof h.onAbort === 'function') h.onAbort(rec); },
        promote: () => { rec.promoted++; },
      };
    },
    setTimer(fn, ms) { const id = nextTimer++; timers.set(id, { fn, ms }); return id; },
    clearTimer(id) { timers.delete(id); },
    random: () => random,
    onChunk: (i, r) => chunkEvents.push([i, r]),
    onStatus: (s) => statuses.push(s),
  };
  if (maxInFlight !== undefined) deps.maxInFlight = maxInFlight;
  const s = us.createScheduler(deps);
  const h = {
    s, sent, timers, chunkEvents, statuses,
    order: () => sent.map((r) => r.index),
    inFlight: () => s.getState().inFlight,
    last: () => statuses[statuses.length - 1],
    timerDelays: () => [...timers.values()].map((t) => t.ms),
    async fireTimers() {
      const list = [...timers.values()];
      timers.clear();
      for (const t of list) t.fn();
      await flush();
    },
    async ok(rec, extra = {}) {
      rec.resolve({ cues: rec.chunk.cues.map((c) => ({ id: c.id, text: `譯${c.text}` })), cached: false, ...extra });
      await flush();
    },
    async err(rec, e) { rec.reject(e); await flush(); },
    pending: () => sent.filter((r) => !r.done),
  };
  return h;
}

const E = {
  schema: { kind: 'http', status: 502, code: 'SCHEMA_MISMATCH' },
  badJson: { kind: 'http', status: 502, code: 'INVALID_MODEL_JSON' },
  srvTimeout: { kind: 'http', status: 504, code: 'TIMEOUT' },
  queueFull: { kind: 'http', status: 503, code: 'QUEUE_FULL' },
  auth: { kind: 'http', status: 401, code: 'UNAUTHORIZED' },
  bad: { kind: 'http', status: 400, code: 'INVALID_REQUEST' },
  scriptTimeout: { kind: 'timeout' },
};

test('排程器：最多 2 個在飛、照 planOrder 順序、全部完成 → done', async () => {
  const h = harness();
  h.s.start(mkChunks(5), 2);
  assert.deepEqual(h.order(), [2, 3]);
  assert.deepEqual(h.inFlight(), [2, 3]);
  assert.deepEqual(h.last(), { state: 'translating', done: 0, failed: 0, total: 5, stopReason: null });
  await h.ok(h.sent[0]);
  assert.deepEqual(h.order(), [2, 3, 4]);
  assert.equal(h.inFlight().length, 2);
  await h.ok(h.sent[1]);
  await h.ok(h.sent[2]);
  assert.deepEqual(h.order(), [2, 3, 4, 0, 1]);
  await h.ok(h.sent[3]);
  await h.ok(h.sent[4]);
  assert.equal(h.sent.length, 5);
  assert.deepEqual(h.chunkEvents.map(([i]) => i), [2, 3, 4, 0, 1]);
  const [, first] = h.chunkEvents[0];
  assert.equal(first.ok, true);
  assert.equal(first.cached, false);
  assert.equal(first.cues.length, 30);
  assert.deepEqual(first.cues[0], { id: 'c61', text: '譯句60' });
  assert.deepEqual(h.last(), { state: 'done', done: 5, failed: 0, total: 5, stopReason: null });
  // onStatus 的 done 計數逐步增加
  assert.deepEqual(h.statuses.map((s) => s.done), [0, 1, 2, 3, 4, 5]);
});

test('排程器：maxInFlight 可調；cached 原樣帶出', async () => {
  const h = harness({ maxInFlight: 1 });
  h.s.start(mkChunks(3), 0);
  assert.deepEqual(h.order(), [0]);
  await h.ok(h.sent[0], { cached: true });
  assert.deepEqual(h.order(), [0, 1]);
  assert.equal(h.chunkEvents[0][1].cached, true);
});

test('排程器：seek 到還沒送的段 → 取消其他在飛的、退回 pending，目前段先送', async () => {
  const h = harness();
  h.s.start(mkChunks(6), 0);
  assert.deepEqual(h.order(), [0, 1]);
  h.s.seek(4);
  assert.equal(h.sent[0].aborted, 1, '在飛的段 0 被取消');
  assert.equal(h.sent[1].aborted, 1, '在飛的段 1 被取消');
  assert.deepEqual(h.order(), [0, 1, 4, 5], '目前段 4 先送');
  assert.deepEqual(h.inFlight(), [4, 5]);
  assert.deepEqual(h.s.getState().queued, [0, 1, 2, 3], '被取消的退回 pending、照新位置排');
  assert.deepEqual(h.chunkEvents, [], '取消不算失敗');
  assert.equal(h.timers.size, 0, '取消不排重試／退避');
  // 全部跑完：被取消的段之後照常重送
  for (let k = 2; k < h.sent.length; k++) await h.ok(h.sent[k]);
  assert.deepEqual(h.order(), [0, 1, 4, 5, 0, 1, 2, 3]);
  assert.deepEqual(h.last(), { state: 'done', done: 6, failed: 0, total: 6, stopReason: null });
  // seek 夾到範圍內
  const g = harness();
  g.s.start(mkChunks(4), 0);
  g.s.seek(99);
  assert.deepEqual(g.order(), [0, 1, 3, 0], '夾到最後一段 3，先送 3 再從頭');
});

test('排程器：被 seek 取消的舊請求遲到 resolve → 丟棄，不打亂在飛計數', async () => {
  const h = harness();
  h.s.start(mkChunks(6), 0);
  h.s.seek(4);                                  // 送出 4、5；0、1 被取消
  await h.ok(h.sent[1]);                        // 舊的段 1 遲到成功（段 1 還沒重送）
  assert.deepEqual(h.chunkEvents, [], '舊請求的回應不算數');
  assert.equal(h.sent.length, 4, '在飛計數沒被多扣：不多送');
  assert.deepEqual(h.inFlight(), [4, 5]);
  await h.ok(h.sent[2]);                        // 段 4 完成 → 只補 1 個
  assert.deepEqual(h.order(), [0, 1, 4, 5, 0]);
  await h.ok(h.sent[0]);                        // 段 0 已重新送出（新 req）時，舊的才遲到成功
  assert.deepEqual(h.chunkEvents.map(([i]) => i), [4], '舊的段 0 不算完成');
  assert.deepEqual(h.inFlight(), [0, 5], '新的段 0 仍在飛');
  assert.equal(h.sent.length, 5);
  for (let k = 3; k < h.sent.length; k++) await h.ok(h.sent[k]);
  assert.deepEqual(h.order(), [0, 1, 4, 5, 0, 1, 2, 3]);
  assert.equal(h.sent.length, 8);
  assert.deepEqual(h.last(), { state: 'done', done: 6, failed: 0, total: 6, stopReason: null });
});

test('排程器：被 seek 取消的舊請求遲到 reject（auth／逾時；abort 見下一條）→ 丟棄，不停止、不失敗、不打亂在飛計數', async () => {
  const h = harness();
  h.s.start(mkChunks(6), 0);
  h.s.seek(4);
  await h.err(h.sent[1], E.auth);              // 舊請求的 401 不能停掉整個排程
  assert.equal(h.s.getState().state, 'translating');
  assert.deepEqual(h.chunkEvents, []);
  assert.equal(h.sent.length, 4);
  await h.ok(h.sent[2]);                        // 段 4 完成 → 補段 0（新 req）
  assert.deepEqual(h.order(), [0, 1, 4, 5, 0]);
  await h.err(h.sent[0], E.srvTimeout);         // 段 0 已重新送出時，舊的又遲到一個錯誤
  assert.equal(h.timers.size, 0, '舊請求的錯誤不排重試');
  assert.deepEqual(h.inFlight(), [0, 5]);
  assert.equal(h.sent.length, 5);
  for (let k = 3; k < h.sent.length; k++) await h.ok(h.sent[k]);
  assert.equal(h.sent.length, 8, '在飛上限照常：剛好每段補一次');
  assert.deepEqual(h.last(), { state: 'done', done: 6, failed: 0, total: 6, stopReason: null });
});

test('排程器：被 seek 取消的段不消耗重試與退避額度', async () => {
  // 重試：重送後遇到伺服器逾時仍有 1 次 3 秒重試
  const h = harness();
  h.s.start(mkChunks(6), 0);
  h.s.seek(4);
  await h.err(h.sent[0], { kind: 'abort' });    // 被取消的回呼（有些環境會回 abort）
  await h.ok(h.sent[2]);                        // 段 4 完成 → 重送段 0
  assert.equal(h.sent[4].index, 0);
  await h.err(h.sent[4], E.srvTimeout);
  assert.deepEqual(h.timerDelays(), [3000], '重試額度還在');
  assert.deepEqual(h.chunkEvents.filter(([i]) => i === 0), []);

  // 退避：重送後遇到 QUEUE_FULL 仍有完整 6 次退避
  const g = harness({ random: 0, maxInFlight: 1 });
  g.s.start(mkChunks(2), 0);
  g.s.seek(1);                                  // 段 0 被取消
  assert.deepEqual(g.order(), [0, 1]);
  assert.equal(g.sent[0].aborted, 1);
  await g.ok(g.sent[1]);                        // 段 1 完成 → 重送段 0（之後只剩段 0）
  assert.equal(g.sent[2].index, 0);
  const delays = [];
  for (let k = 0; k < 6; k++) {
    await g.err(g.sent[g.sent.length - 1], E.queueFull);
    delays.push(...g.timerDelays());
    await g.fireTimers();
  }
  assert.deepEqual(delays, [5000, 10000, 20000, 30000, 30000, 30000]);
  await g.ok(g.sent[g.sent.length - 1]);
  assert.deepEqual(g.chunkEvents.find(([i]) => i === 0)[1].ok, true);
});

test('排程器：seek 的目標段已在飛 → 比它晚送出的在飛請求保留（排在它後面，取消只會重送）', async () => {
  const h = harness();
  h.s.start(mkChunks(6), 0);                    // 0 先送、1 後送
  h.s.seek(0);
  assert.equal(h.sent[0].aborted + h.sent[1].aborted, 0, '目標段 0 與晚送的段 1 都不取消');
  assert.deepEqual(h.order(), [0, 1], '不重送');
  assert.deepEqual(h.inFlight(), [0, 1]);
  assert.deepEqual(h.s.getState().queued, [2, 3, 4, 5]);
});

test('排程器：seek 的目標段已在飛 → 比它早送出的在飛請求要取消（就算是新順序的下一段）', async () => {
  const h = harness();
  h.s.start(mkChunks(3), 2);                    // 送 2、0
  await h.ok(h.sent[1]);                        // 段 0 完成 → 送段 1（比段 2 晚）
  assert.deepEqual(h.order(), [2, 0, 1]);
  h.s.seek(1);
  assert.equal(h.sent[0].aborted, 1, '比目標段早送的段 2 被取消');
  assert.equal(h.sent[2].aborted, 0, '目標段 1 自己的請求保留');
  assert.deepEqual(h.order(), [2, 0, 1, 2], '段 2 退回 pending 後排到目標段後面重送');
  await h.ok(h.sent[0]);                        // 舊的段 2 遲到 → 丟棄
  assert.deepEqual(h.chunkEvents.map(([i]) => i), [0]);
  await h.ok(h.sent[2]);
  await h.ok(h.sent[3]);
  assert.equal(h.sent.length, 4);
  assert.deepEqual(h.last(), { state: 'done', done: 3, failed: 0, total: 3, stopReason: null });
});

test('排程器：seek 的目標段已在飛 → 保留它自己的請求，只取消比它早送出的在飛請求、退回 pending，空出的槽補下一段', async () => {
  const h = harness();
  h.s.start(mkChunks(6), 0);
  assert.deepEqual(h.order(), [0, 1]);
  h.s.seek(1);
  assert.equal(h.sent[0].aborted, 1, '其他在飛的段 0 被取消');
  assert.equal(h.sent[1].aborted, 0, '目標段 1 自己的請求不取消');
  assert.deepEqual(h.order(), [0, 1, 2], '目標段不重送；空出的槽送段 2');
  assert.deepEqual(h.inFlight(), [1, 2]);
  assert.deepEqual(h.s.getState().queued, [3, 4, 5, 0], '段 0 退回 pending、照新位置排');
  assert.deepEqual(h.chunkEvents, [], '取消不算失敗');
  assert.equal(h.timers.size, 0);
  await h.ok(h.sent[0]);                        // 被取消的段 0 遲到成功 → 丟棄
  assert.deepEqual(h.chunkEvents, []);
  assert.equal(h.sent.length, 3, '在飛計數沒被多扣');
  await h.ok(h.sent[1]);                        // 目標段原本的請求照常被接受
  assert.deepEqual(h.chunkEvents.map(([i, r]) => [i, r.ok]), [[1, true]]);
  assert.deepEqual(h.order(), [0, 1, 2, 3], '只補 1 個');
  for (let k = 2; k < h.sent.length; k++) await h.ok(h.sent[k]);
  assert.deepEqual(h.order(), [0, 1, 2, 3, 4, 5, 0]);
  assert.deepEqual(h.last(), { state: 'done', done: 6, failed: 0, total: 6, stopReason: null });
});

test('排程器：seek 的目標段是 done／waiting／failed → 不取消在飛的，只重排 pending', async () => {
  // done
  {
    const h = harness();
    h.s.start(mkChunks(6), 0, { done: [4] });
    h.s.seek(4);
    assert.equal(h.sent[0].aborted + h.sent[1].aborted, 0, 'done');
    assert.deepEqual(h.s.getState().queued, [5, 2, 3]);
  }
  // waiting（等重試）
  {
    const h = harness();
    h.s.start(mkChunks(6), 0);
    await h.err(h.sent[0], E.srvTimeout);       // 段 0 等 3 秒；段 1、2 在飛
    assert.deepEqual(h.inFlight(), [1, 2]);
    h.s.seek(0);
    assert.equal(h.sent[1].aborted + h.sent[2].aborted, 0, 'waiting');
    assert.deepEqual(h.s.getState().queued, [3, 4, 5]);
  }
  // failed
  {
    const h = harness();
    h.s.start(mkChunks(6), 0);
    await h.err(h.sent[0], E.bad);              // 段 0 失敗；段 1、2 在飛
    h.s.seek(0);
    assert.equal(h.sent[1].aborted + h.sent[2].aborted, 0, 'failed');
    assert.deepEqual(h.s.getState().queued, [3, 4, 5]);
    assert.equal(h.sent.length, 3);
  }
});

test('排程器：seek 取消時 abort 同步呼叫 stop／start（重入）→ 不再送舊世代的段，其餘被解除的請求照樣 abort', async () => {
  // abort 裡同步 stop
  {
    const h = harness();
    h.s.start(mkChunks(6), 0);
    h.onAbort = () => { h.onAbort = null; h.s.stop(); };
    h.s.seek(4);
    assert.equal(h.sent.length, 2, 'stop 之後不送');
    assert.equal(h.sent[0].aborted, 1);
    assert.equal(h.sent[1].aborted, 1, '已解除綁定的另一個也要 abort（cancelAll 看不到它）');
    assert.equal(h.s.getState().state, 'stopped');
    assert.deepEqual(h.s.getState().inFlight, []);
  }
  // abort 裡同步 start 新世代
  {
    const h = harness();
    h.s.start(mkChunks(6), 0);
    h.onAbort = () => { h.onAbort = null; h.s.start(mkChunks(2), 1); };
    h.s.seek(4);
    assert.deepEqual(h.order(), [0, 1, 1, 0], '只有新世代送出的段');
    assert.equal(h.sent[1].aborted, 1);
    assert.deepEqual(h.s.getState().inFlight, [0, 1]);
    await h.ok(h.sent[0]);                      // 舊世代遲到 → 丟棄
    await h.ok(h.sent[2]);
    await h.ok(h.sent[3]);
    assert.deepEqual(h.last(), { state: 'done', done: 2, failed: 0, total: 2, stopReason: null });
  }
});

test('排程器：retry 類（伺服器逾時）等 3 秒重送 1 次，再失敗 → 該段失敗；等待期間不占在飛名額', async () => {
  const h = harness();
  h.s.start(mkChunks(4), 0);
  await h.err(h.sent[0], E.srvTimeout);
  assert.deepEqual(h.timerDelays(), [3000]);
  assert.deepEqual(h.order(), [0, 1, 2], '等待重試的段不占名額，下一段補上');
  assert.deepEqual(h.s.getState().waiting, [0]);
  assert.equal(h.chunkEvents.length, 0);
  await h.fireTimers();
  assert.deepEqual(h.order(), [0, 1, 2], '名額滿（1、2 在飛）時，計時到了也要排隊，不直接送');
  assert.deepEqual(h.s.getState().queued[0], 0, '重試的段排在最前面');
  await h.ok(h.sent[1]);
  assert.deepEqual(h.order(), [0, 1, 2, 0]);
  await h.err(h.sent[3], E.srvTimeout);
  assert.deepEqual(h.chunkEvents.find(([i]) => i === 0), [0, { ok: false, reason: 'TIMEOUT' }]);
  assert.equal(h.timers.size, 0, '第二次失敗不再排計時器');
  await h.ok(h.sent[2]);
  await h.ok(h.sent[4]);
  assert.deepEqual(h.last(), { state: 'partial', done: 3, failed: 1, total: 4, stopReason: null });
});

test('排程器：QUEUE_FULL 退避 6 次後放棄；退避不占「重試 1 次」額度', async () => {
  const h = harness({ random: 0.5 });
  h.s.start(mkChunks(1), 0);
  const delays = [];
  for (let k = 0; k < 6; k++) {
    await h.err(h.sent[h.sent.length - 1], E.queueFull);
    delays.push(...h.timerDelays());
    await h.fireTimers();
  }
  assert.deepEqual(delays, [5500, 11000, 22000, 33000, 33000, 33000]);
  assert.equal(h.sent.length, 7);
  await h.err(h.sent[6], E.queueFull);
  assert.equal(h.timers.size, 0);
  assert.deepEqual(h.chunkEvents, [[0, { ok: false, reason: 'QUEUE_FULL' }]]);
  assert.deepEqual(h.last(), { state: 'partial', done: 0, failed: 1, total: 1, stopReason: null });

  // 退避兩次之後遇到可重試的錯誤：重試額度還在
  const g = harness();
  g.s.start(mkChunks(1), 0);
  await g.err(g.sent[0], E.queueFull);
  await g.fireTimers();
  await g.err(g.sent[1], E.queueFull);
  await g.fireTimers();
  await g.err(g.sent[2], E.srvTimeout);
  assert.deepEqual(g.timerDelays(), [3000]);
  await g.fireTimers();
  await g.ok(g.sent[3]);
  assert.equal(g.chunkEvents[0][1].ok, true);
  assert.equal(g.last().state, 'done');
});

test('排程器：stop 類 → 整個停止、abort 其他在飛、清計時器、onStatus 帶 stopReason，之後不再送也不再回報', async () => {
  for (const [err, reason] of [
    [E.auth, 'auth'],
    [{ kind: 'http', status: 403, code: 'FORBIDDEN' }, 'auth'],
    [{ kind: 'network' }, 'unreachable'],
    [{ kind: 'http', status: 503, code: 'ISOLATION_CHECK_FAILED' }, 'isolation'],
    [{ kind: 'http', status: 502, code: 'SPAWN_ERROR' }, 'isolation'],
    [{ kind: 'http', status: 503, code: 'SHUTTING_DOWN' }, 'shutdown'],
  ]) {
    const h = harness();
    h.s.start(mkChunks(5), 0);
    await h.err(h.sent[0], E.srvTimeout);    // 段 0 等重試（計時器）
    assert.equal(h.timers.size, 1);
    assert.deepEqual(h.order(), [0, 1, 2]);
    await h.err(h.sent[1], err);              // 段 1 遇到 stop 類
    assert.equal(h.timers.size, 0, '計時器被清掉');
    assert.equal(h.sent[2].aborted, 1, '其他在飛的被 abort');
    assert.deepEqual(h.last(), { state: 'stopped', done: 0, failed: 0, total: 5, stopReason: reason });
    const nStatus = h.statuses.length;
    await h.ok(h.sent[2]);                    // 遲到的回應
    assert.deepEqual(h.chunkEvents, []);
    assert.equal(h.sent.length, 3, '不再送');
    assert.equal(h.statuses.length, nStatus);
    assert.equal(h.s.getState().state, 'stopped');
  }
});

test('排程器：腳本端逾時與 abort 不重送，該段失敗、繼續其他段', async () => {
  const h = harness();
  h.s.start(mkChunks(3), 0);
  await h.err(h.sent[0], E.scriptTimeout);
  assert.equal(h.timers.size, 0);
  assert.deepEqual(h.chunkEvents, [[0, { ok: false, reason: 'timeout' }]]);
  assert.deepEqual(h.order(), [0, 1, 2]);
  await h.err(h.sent[1], { kind: 'abort' });
  assert.deepEqual(h.chunkEvents[1], [1, { ok: false, reason: 'abort' }]);
  await h.err(h.sent[2], E.bad);
  assert.deepEqual(h.chunkEvents[2], [2, { ok: false, reason: 'INVALID_REQUEST' }]);
  assert.equal(h.sent.length, 3);
  assert.deepEqual(h.last(), { state: 'partial', done: 0, failed: 3, total: 3, stopReason: null });
});

test('排程器：等重試時 stop() → 清計時器、abort 在飛；之後計時器或遲到的回應都不再觸發 onChunk', async () => {
  const h = harness();
  h.s.start(mkChunks(4), 0);
  await h.err(h.sent[0], E.srvTimeout);
  const staleTimer = [...h.timers.values()][0].fn;
  assert.deepEqual(h.inFlight(), [1, 2]);
  h.s.stop();
  assert.equal(h.timers.size, 0);
  assert.equal(h.sent[1].aborted, 1);
  assert.equal(h.sent[2].aborted, 1);
  staleTimer();                       // 即使計時器沒被宿主清掉而照樣觸發
  await h.ok(h.sent[1]);
  await h.err(h.sent[2], E.srvTimeout);
  await flush();
  assert.equal(h.sent.length, 3);
  assert.deepEqual(h.chunkEvents, []);
  assert.equal(h.s.getState().state, 'stopped');
  assert.equal(h.s.getState().stopReason, null);
  h.s.seek(3);                        // 停止後 seek 不會送
  assert.equal(h.sent.length, 3);
});

test('排程器：再呼叫 start＝先停舊世代；舊世代遲到的回應與計時器不影響新世代', async () => {
  const h = harness();
  h.s.start(mkChunks(3), 0);
  await h.err(h.sent[0], E.srvTimeout);
  const oldTimer = [...h.timers.values()][0].fn;
  const old1 = h.sent[1];
  const old2 = h.sent[2];
  h.s.start(mkChunks(2), 1);
  assert.equal(old1.aborted, 1);
  assert.equal(old2.aborted, 1);
  assert.equal(h.timers.size, 0);
  assert.deepEqual(h.order().slice(3), [1, 0]);
  oldTimer();
  await h.ok(old1);
  await h.err(old2, E.auth);           // 舊世代的 stop 類錯誤也不能停掉新世代
  assert.deepEqual(h.chunkEvents, []);
  assert.equal(h.s.getState().state, 'translating');
  assert.equal(h.sent.length, 5);
  await h.ok(h.sent[3]);
  await h.ok(h.sent[4]);
  assert.deepEqual(h.chunkEvents.map(([i]) => i), [1, 0]);
  assert.deepEqual(h.last(), { state: 'done', done: 2, failed: 0, total: 2, stopReason: null });
});

test('排程器：回傳的句數或 id 不符 → 當成 SCHEMA_MISMATCH，直接失敗、不排計時器；伺服器回 SCHEMA_MISMATCH／INVALID_MODEL_JSON 也一樣', async () => {
  const h = harness();
  h.s.start(mkChunks(1), 0);
  h.sent[0].resolve({ cues: [{ id: 'c1', text: 'x' }], cached: false });
  await flush();
  assert.equal(h.timers.size, 0);
  assert.deepEqual(h.chunkEvents, [[0, { ok: false, reason: 'SCHEMA_MISMATCH' }]]);
  assert.equal(h.sent.length, 1);

  const g = harness();
  g.s.start(mkChunks(2), 0);
  g.sent[0].resolve({ cues: g.sent[0].chunk.cues.map((c, k) => ({ id: k === 5 ? 'zzz' : c.id, text: 't' })) });
  await flush();
  g.sent[1].resolve({ cues: g.sent[1].chunk.cues.map((c) => ({ id: c.id, text: 42 })) });
  await flush();
  assert.equal(g.timers.size, 0, 'text 不是字串也算不符');
  assert.deepEqual(g.chunkEvents.map(([i, r]) => [i, r.reason]), [[0, 'SCHEMA_MISMATCH'], [1, 'SCHEMA_MISMATCH']]);

  for (const e of [E.schema, E.badJson]) {
    const k = harness();
    k.s.start(mkChunks(1), 0);
    await k.err(k.sent[0], e);
    assert.equal(k.timers.size, 0, e.code);
    assert.deepEqual(k.chunkEvents, [[0, { ok: false, reason: e.code }]]);
    assert.deepEqual(k.last(), { state: 'partial', done: 0, failed: 1, total: 1, stopReason: null });
  }
});

test('排程器：retryFailed 把失敗的段重新排入（額度重算）', async () => {
  const h = harness();
  h.s.start(mkChunks(3), 0);
  await h.err(h.sent[0], E.bad);
  await h.ok(h.sent[1]);
  await h.ok(h.sent[2]);
  assert.deepEqual(h.last(), { state: 'partial', done: 2, failed: 1, total: 3, stopReason: null });
  assert.equal(h.s.retryFailed(), 1);
  assert.deepEqual(h.order(), [0, 1, 2, 0]);
  assert.deepEqual(h.last(), { state: 'translating', done: 2, failed: 0, total: 3, stopReason: null });
  await h.err(h.sent[3], E.srvTimeout);
  assert.equal(h.timers.size, 1, '重試額度重算');
  await h.fireTimers();
  await h.ok(h.sent[4]);
  assert.deepEqual(h.last(), { state: 'done', done: 3, failed: 0, total: 3, stopReason: null });
  assert.equal(h.s.retryFailed(), 0, '沒有失敗的段 → 什麼都不做');
  assert.equal(h.sent.length, 5);
});

test('排程器：停止後 retryFailed＝恢復，只送失敗與還沒完成的段，已完成的不重送', async () => {
  const h = harness();
  h.s.start(mkChunks(4), 0);
  await h.ok(h.sent[0]);                 // 段 0 完成
  await h.err(h.sent[1], E.bad);         // 段 1 失敗
  await h.err(h.sent[2], E.auth);        // 段 2 → 全停（段 3 被 abort）
  assert.equal(h.last().stopReason, 'auth');
  const n = h.s.retryFailed();
  assert.equal(n, 1);
  assert.deepEqual(h.order().slice(4), [1, 2]);
  assert.equal(h.last().state, 'translating');
  assert.equal(h.last().stopReason, null);
  await h.ok(h.sent[3]);                 // 舊世代被 abort 的段 3 遲到回應 → 丟棄
  assert.equal(h.chunkEvents.filter(([i]) => i === 3).length, 0);
  await h.ok(h.sent[4]);
  await h.ok(h.sent[5]);
  await h.ok(h.sent[6]);
  assert.deepEqual(h.order(), [0, 1, 2, 3, 1, 2, 3]);
  assert.deepEqual(h.last(), { state: 'done', done: 4, failed: 0, total: 4, stopReason: null });
  // 從沒 start 過 → 0
  assert.equal(harness().s.retryFailed(), 0);
});

test('排程器：retryFailed(currentChunk) 先依目前位置重排再送（斷線恢復從目前位置接著翻）；不帶參數維持原本順序', async () => {
  const h = harness();
  h.s.start(mkChunks(5), 0);
  await h.err(h.sent[0], { kind: 'network' }); // 全停；段 1 被 abort
  assert.equal(h.last().stopReason, 'unreachable');
  h.s.retryFailed(3);
  assert.deepEqual(h.order().slice(2), [3, 4], '從段 3 開始');
  assert.deepEqual(h.s.getState().queued, [0, 1, 2]);
  const g = harness();
  g.s.start(mkChunks(5), 2);
  await g.err(g.sent[0], { kind: 'network' });
  g.s.retryFailed();
  assert.deepEqual(g.order().slice(2), [2, 3]);
});

test('排程器：start 帶 opts.done 的段不送；0 段 → 直接 done；onChunk 丟例外不打亂狀態', async () => {
  const h = harness();
  h.s.start(mkChunks(3), 0, { done: new Set([0, 2]) });
  assert.deepEqual(h.order(), [1]);
  assert.deepEqual(h.last(), { state: 'translating', done: 2, failed: 0, total: 3, stopReason: null });

  const z = harness();
  assert.deepEqual(z.s.getState().state, 'idle');
  z.s.start([], 0);
  assert.deepEqual(z.last(), { state: 'done', done: 0, failed: 0, total: 0, stopReason: null });

  const errors = [];
  const sent = [];
  const s = us.createScheduler({
    send: (chunk) => { let r; const promise = new Promise((a) => { r = a; }); sent.push({ chunk, r }); return { promise, abort() {} }; },
    setTimer: () => 1, clearTimer: () => {}, random: () => 0,
    onChunk: () => { throw new Error('回呼壞了'); },
    onStatus: () => {},
    onError: (e) => errors.push(e.message),
  });
  s.start(mkChunks(3), 0);
  sent[0].r({ cues: sent[0].chunk.cues.map((c) => ({ id: c.id, text: 'x' })) });
  await flush();
  assert.deepEqual(errors, ['回呼壞了']);
  assert.equal(sent.length, 3, '照樣補送下一段');
  assert.equal(s.getState().done, 1);
});

test('排程器：send 同步丟例外或回傳格式不對 → 該段失敗（send-error），其他段照常', async () => {
  let n = 0;
  const events = [];
  const s = us.createScheduler({
    send: () => { n++; if (n === 1) throw new Error('boom'); if (n === 2) return null; return { promise: new Promise(() => {}), abort() {} }; },
    setTimer: () => 1, clearTimer: () => {}, random: () => 0,
    onChunk: (i, r) => events.push([i, r]),
    onStatus: () => {},
  });
  s.start(mkChunks(4), 0);
  assert.deepEqual(events, [[0, { ok: false, reason: 'send-error' }], [1, { ok: false, reason: 'send-error' }]]);
  assert.deepEqual(s.getState().inFlight, [2, 3]);
});

// ---------------------------------------------------------------------------
// 號碼牌模式的兩個掛點（計畫 imt-lite-ticket 第 5 節）：send 的第二個參數 { urgent }、seek 時對在飛的目標段 promote
// ---------------------------------------------------------------------------

test('排程器：只有 seek() 的目標段帶 urgent；start() 的第一段、正常往後翻、被取消後重送、retryFailed() 都不帶', async () => {
  const h = harness();
  h.s.start(mkChunks(6), 0);
  assert.deepEqual(h.sent.map((r) => [r.index, r.opts]), [[0, { urgent: false }], [1, { urgent: false }]], '開播的第一段不是 urgent');
  h.s.seek(4);
  assert.deepEqual(h.sent.slice(2).map((r) => [r.index, r.opts.urgent]), [[4, true], [5, false]], '只有跳轉的目標段是 urgent');
  await h.ok(h.sent[2]);                        // 段 4 完成 → 補被取消的段 0
  await h.err(h.sent[3], E.bad);                // 段 5 失敗 → 補段 1
  for (let k = 4; k < h.sent.length; k++) await h.ok(h.sent[k]);
  assert.deepEqual(h.order(), [0, 1, 4, 5, 0, 1, 2, 3]);
  assert.ok(h.sent.slice(4).every((r) => r.opts.urgent === false), '被取消後重送、往後翻的段都不是 urgent');
  assert.equal(h.last().state, 'partial');
  assert.equal(h.s.retryFailed(), 1);
  assert.deepEqual([h.sent[8].index, h.sent[8].opts], [5, { urgent: false }], 'retryFailed 不帶 urgent');
});

test('排程器：seek 的目標段已在飛 → 呼叫它的 promote（只叫它的），不重送；空出的槽補的段不是 urgent', async () => {
  const h = harness();
  h.s.start(mkChunks(6), 0);
  h.s.seek(1);
  assert.deepEqual(h.sent.map((r) => r.promoted), [0, 1, 0]);
  assert.deepEqual([h.sent[2].index, h.sent[2].opts], [2, { urgent: false }]);
  h.s.seek(4);                                  // 目標段 pending → 不 promote 任何人
  assert.deepEqual(h.sent.map((r) => r.promoted), [0, 1, 0, 0, 0]);
  assert.deepEqual(h.sent.slice(3).map((r) => [r.index, r.opts.urgent]), [[4, true], [5, false]]);
  // send 回傳的控制柄沒有 promote（同步送法）→ 照常運作
  const sent = [];
  const s = us.createScheduler({
    send: (chunk, opts) => { sent.push([chunk.index, opts.urgent]); return { promise: new Promise(() => {}), abort() {} }; },
    setTimer: () => 1, clearTimer: () => {}, random: () => 0, onChunk: () => {}, onStatus: () => {},
  });
  s.start(mkChunks(4), 0);
  s.seek(1);
  assert.deepEqual(sent, [[0, false], [1, false], [2, false]]);
});

test('排程器：seek 的目標段當下沒送出（done／waiting／failed）→ urgent 不殘留，之後計時器重送或 retryFailed 都不帶 urgent', async () => {
  // waiting：等重試的段，計時器到了才重送
  {
    const h = harness();
    h.s.start(mkChunks(6), 0);
    await h.err(h.sent[0], E.srvTimeout);       // 段 0 等 3 秒；段 1、2 在飛
    h.s.seek(0);
    await h.fireTimers();                       // 段 0 回到佇列最前面，等在飛的空出名額
    await h.ok(h.sent[1]);
    const re = h.sent.filter((r) => r.index === 0);
    assert.equal(re.length, 2);
    assert.deepEqual(re[1].opts, { urgent: false });
  }
  // failed：之後 retryFailed
  {
    const h = harness();
    h.s.start(mkChunks(6), 0);
    await h.err(h.sent[0], E.bad);
    h.s.seek(0);
    h.s.retryFailed(0);
    await h.ok(h.sent[1]);
    const re = h.sent.filter((r) => r.index === 0);
    assert.equal(re.length, 2);
    assert.deepEqual(re[1].opts, { urgent: false });
  }
  // done：跳到已完成的段，之後 start 新的一集
  {
    const h = harness();
    h.s.start(mkChunks(6), 0, { done: [4] });
    h.s.seek(4);
    h.s.start(mkChunks(6), 4);
    assert.deepEqual(h.sent.slice(-2).map((r) => [r.index, r.opts.urgent]), [[4, false], [5, false]]);
  }
});
