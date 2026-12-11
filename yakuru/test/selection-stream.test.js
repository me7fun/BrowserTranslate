'use strict';
// 反白翻譯「邊翻邊顯示」的單元測試：partialTranslation（半截 JSON 解析）、translateSelection 的半截狀態、
// createSelectionStreams（訂閱表：名額、過期、可重取、取消）。不啟動行程（端點與假 claude 見 selection-stream-http.test.js）。
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  partialTranslation, translateSelection, createSelectionStreams, STREAM_LIMITS, STREAM_ID_RE, MAX_TRANSLATION_CHARS,
  publicError,
} = require('../selection');
const { TaskQueue } = require('../queue');
const { TranslationHistory } = require('../history');
const { defaultConfig } = require('../config');

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

async function until(cond, label, timeoutMs = 3000) {
  const end = Date.now() + timeoutMs;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`等待逾時：${label}`);
    await new Promise((r) => setTimeout(r, 5));
  }
}
const flush = async () => { for (let i = 0; i < 5; i += 1) await new Promise((r) => setImmediate(r)); };

// 每一個前綴都丟進去：回傳值是 null 或最終譯文的前綴、出現過字之後長度不遞減、不含落單的代理對
function checkEveryPrefix(raw, final) {
  let last = '';
  for (let i = 0; i <= raw.length; i++) {
    const r = partialTranslation(raw.slice(0, i));
    if (r === null) {
      assert.equal(last, '', `第 ${i} 個字：出過字之後又變回 null`);
      continue;
    }
    assert.equal(typeof r, 'string');
    assert.notEqual(r, '', '沒有字時應回 null');
    assert.ok(final.startsWith(r), `第 ${i} 個字：${JSON.stringify(r)} 不是最終譯文的前綴`);
    assert.ok(r.length >= last.length, `第 ${i} 個字：長度變短`);
    assert.ok(!LONE_SURROGATE.test(r), `第 ${i} 個字：含落單的代理對`);
    last = r;
  }
  return last;
}

// 手寫的 JSON 字串內容：各種跳脫、\/、\u 跳脫的代理對、直接出現的表情符號、譯文裡出現 "kind":"word" 字樣、換行
const BODY = 'He said \\"hi\\" \\\\ path\\/x\\nline2\\ttab \\u00e9 \\ud83d\\ude00 直接😀 \\"kind\\":\\"word\\", \\"translation\\": \\b\\f\\r end';
const RAW = `{"kind":"text","translation":"${BODY}"}`;
const FINAL = JSON.parse(RAW).translation;

test('partialTranslation：完整輸出與每一個前綴（含各種跳脫、代理對、譯文裡的 "kind":"word" 字樣）→ 永遠是最終譯文的前綴、長度不遞減、沒有落單的代理對', () => {
  assert.equal(partialTranslation(RAW), FINAL);
  assert.equal(checkEveryPrefix(RAW, FINAL), FINAL);
  // JSON.stringify 產生的（模型最常見的樣子）
  const obj = { kind: 'text', translation: '第一行\n「引號」"雙引號" \\ 反斜線 🎉🎉 \u0001 結尾' };
  const raw2 = JSON.stringify(obj);
  assert.equal(checkEveryPrefix(raw2, obj.translation), obj.translation);
});

test('partialTranslation：容忍開頭空白與 ``` ／ ```json 圍欄（Haiku 會包）；冒號與逗號旁的空白', () => {
  for (const wrap of [(s) => s, (s) => `  \n${s}`, (s) => '```json\n' + s + '\n```', (s) => '```\n' + s + '\n```', (s) => '```json' + s]) {
    const raw = wrap(RAW);
    assert.equal(checkEveryPrefix(raw, FINAL), FINAL);
  }
  assert.equal(partialTranslation('{ "kind" : "text" ,\n  "translation" : "abc'), 'abc');
});

test('partialTranslation：kind 是 word、translation 排在 kind 前、別的鍵在前 → 每一個前綴都是 null', () => {
  const cases = [
    JSON.stringify({ kind: 'word', translation: '蘋果', reading: 'りんご', senses: [{ pos: '名詞', meaning: '一種水果' }] }),
    JSON.stringify({ translation: '譯文', kind: 'text' }),
    JSON.stringify({ note: 'x', kind: 'text', translation: '譯文' }),
    '{"kind":"text-ish","translation":"譯文"}',
    '{"kind":"TEXT","translation":"譯文"}',
  ];
  for (const raw of cases) {
    for (let i = 0; i <= raw.length; i++) assert.equal(partialTranslation(raw.slice(0, i)), null, `${raw} 的第 ${i} 個前綴`);
  }
});

test('partialTranslation：跳脫或代理對只出來一半 → 停在它前面；還沒有字 → null；不是字串 → null', () => {
  const head = '{"kind":"text","translation":"ab';
  assert.equal(partialTranslation(`${head}\\`), 'ab', '結尾是單獨的 \\');
  assert.equal(partialTranslation(`${head}\\u`), 'ab');
  assert.equal(partialTranslation(`${head}\\u12`), 'ab', '\\u 後面不滿 4 位');
  assert.equal(partialTranslation(`${head}\\u0041`), 'abA');
  assert.equal(partialTranslation(`${head}\\ud83d`), 'ab', '代理對前半還沒接上後半');
  assert.equal(partialTranslation(`${head}\\ud83d\\`), 'ab');
  assert.equal(partialTranslation(`${head}\\ud83d\\ude0`), 'ab');
  assert.equal(partialTranslation(`${head}\\ud83d\\ude00`), 'ab😀');
  assert.equal(partialTranslation(`${head}\ud83d`), 'ab', '直接出現的代理對前半落在結尾');
  assert.equal(partialTranslation(`${head}😀`), 'ab😀');
  assert.equal(partialTranslation(`${head}\\ud83dxyz`), 'ab', '前半後面接的不是後半：停住');
  assert.equal(partialTranslation(`${head}\\x`), 'ab', '不合法的跳脫：停住');
  assert.equal(partialTranslation(`${head}" , "more": "x"}`), 'ab', '遇到結束引號就停');
  assert.equal(partialTranslation('{"kind":"text","translation":"'), null);
  assert.equal(partialTranslation('{"kind":"text","translation":'), null);
  assert.equal(partialTranslation('{"kind":"text"'), null);
  assert.equal(partialTranslation('{"kind":"te'), null);
  assert.equal(partialTranslation(''), null);
  assert.equal(partialTranslation('```'), null);
  assert.equal(partialTranslation('not json at all'), null);
  for (const v of [undefined, null, 5, {}, ['x']]) assert.equal(partialTranslation(v), null);
});

test('partialTranslation：譯文最多解到上限的量級（失控的輸出不會無限長）', () => {
  const raw = `{"kind":"text","translation":"${'字'.repeat(MAX_TRANSLATION_CHARS + 500)}`;
  const r = partialTranslation(raw);
  assert.ok(r.length >= MAX_TRANSLATION_CHARS && r.length <= MAX_TRANSLATION_CHARS + 1, String(r.length));
});

// ---------------------------------------------------------------------------
// translateSelection 的半截狀態（runClaude 替身照 runClaudeJsonStream 的方式叫 onText／onReset）
// ---------------------------------------------------------------------------

function makeDeps(overrides = {}) {
  const settings = Object.freeze({ ...defaultConfig(), token: 't'.repeat(64) });
  const logs = [];
  return {
    store: { get: () => settings },
    cache: { get: async () => null, set: async () => {} },
    queue: new TaskQueue({ maxConcurrency: 1, maxPending: 20 }),
    history: new TranslationHistory(20),
    log: { info: (m) => logs.push(String(m)), warn: (m) => logs.push(String(m)) },
    logs,
    ...overrides,
  };
}

// 每次呼叫都停住，等測試推進：step(text) 送一段累積文字、reset() 模擬重試、finish(data) 結束
function steppedRunner() {
  const calls = [];
  const runClaude = (opts) => new Promise((resolve, reject) => {
    calls.push({
      opts,
      step: (acc) => opts.onText(acc),
      reset: () => opts.onReset(),
      finish: (data, retried = false) => resolve({ data, rawEnvelope: { usage: {} }, retried, durationMs: 1 }),
      fail: reject,
    });
  });
  return { calls, runClaude };
}

test('translateSelection：progress() 照 onText 更新、onReset 讓 rev + 1 且 text 回到 null；同一段字的兩位看到同一份；結果照舊', async () => {
  const r = steppedRunner();
  const deps = makeDeps({ runClaude: r.runClaude });
  const body = { text: 'Hello big world' };
  const a = translateSelection(body, deps);
  const b = translateSelection(body, deps);
  assert.deepEqual(a.progress(), { rev: 0, text: null });
  await until(() => r.calls.length === 1, 'claude 被叫');
  assert.equal(typeof r.calls[0].opts.onText, 'function');
  assert.equal(typeof r.calls[0].opts.onReset, 'function');
  const c = r.calls[0];
  c.step('```json\n{"kind":"text","transl');
  assert.deepEqual(a.progress(), { rev: 0, text: null });
  c.step('```json\n{"kind":"text","translation":"舊的');
  assert.deepEqual(a.progress(), { rev: 0, text: '舊的' });
  assert.deepEqual(b.progress(), a.progress(), '共用工作：兩位看到同一份');
  c.reset();
  assert.deepEqual(a.progress(), { rev: 1, text: null });
  c.step('{"kind":"text","translation":"新');
  assert.deepEqual(b.progress(), { rev: 1, text: '新' });
  c.step('{"kind":"text","translation":"新的譯文"}');
  c.finish({ kind: 'text', translation: '新的譯文' }, true);
  const [ra, rb] = await Promise.all([a.promise, b.promise]);
  assert.deepEqual(ra.result, { kind: 'text', translation: '新的譯文' });
  assert.deepEqual(rb.result, ra.result);
  assert.deepEqual(a.info(), { chars: body.text.length, hasContext: false, shared: false });
  assert.equal(b.info().shared, true);
  // 半截不進 log
  assert.ok(deps.logs.every((l) => !l.includes('舊的') && !l.includes('新的')), deps.logs.join('\n'));
});

test('translateSelection：kind 是 word → 一直沒有半截；注入的 runClaude 不叫回呼 → progress 一直是 { rev: 0, text: null }', async () => {
  const r = steppedRunner();
  const deps = makeDeps({ runClaude: r.runClaude });
  const w = translateSelection({ text: 'apple' }, deps);
  await until(() => r.calls.length === 1, 'claude 被叫');
  r.calls[0].step('{"kind":"word","translation":"蘋果","reading":"');
  assert.deepEqual(w.progress(), { rev: 0, text: null });
  r.calls[0].finish({ kind: 'word', translation: '蘋果', reading: '', senses: [] });
  await w.promise;

  const plain = translateSelection({ text: 'pear tree' }, makeDeps({ runClaude: async () => ({ data: { kind: 'text', translation: '梨樹' }, retried: false }) }));
  assert.deepEqual((await plain.promise).result, { kind: 'text', translation: '梨樹' });
  assert.deepEqual(plain.progress(), { rev: 0, text: null });
});

// ---------------------------------------------------------------------------
// createSelectionStreams：用假工作（不經 translateSelection）
// ---------------------------------------------------------------------------

function fakeJob() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  const job = {
    promise,
    partial: { rev: 0, text: null },
    cancels: 0,
    cancelResult: true,
    cancel() {
      job.cancels += 1;
      if (job.cancelResult) reject(publicError({ code: 'CANCELLED' }));
      return job.cancelResult;
    },
    progress: () => ({ ...job.partial }),
    info: () => ({ chars: 9, hasContext: false, shared: false }),
    done: (result = { kind: 'text', translation: '譯' }) => resolve({ result, cached: false, retried: false, durationMs: 1 }),
    fail: (code) => reject(publicError({ code })),
  };
  return job;
}

function makeStreams(limits = {}) {
  const logs = [];
  const s = createSelectionStreams({ limits, log: { info: (m) => logs.push(String(m)), warn: (m) => logs.push(String(m)) } });
  return { s, logs };
}

function issue(s, job = fakeJob()) {
  const slot = s.reserve();
  assert.ok(slot, '有位置');
  return { id: slot.issue(job), job };
}

test('訂閱表：預設上限與時間（進行中 20、20 秒沒取件、保留 30 秒、最多 50 筆）；編號是 32 位十六進位', () => {
  assert.deepEqual({ ...STREAM_LIMITS }, { maxActive: 20, idleMs: 20000, keepMs: 30000, maxKept: 50, sweepMs: 1000 });
  const { s } = makeStreams();
  const { id, job } = issue(s);
  assert.match(id, STREAM_ID_RE);
  assert.match(id, /^[0-9a-f]{32}$/);
  s.cancel(id);
  assert.equal(job.cancels, 1);
  s.close();
});

test('訂閱表：取件看到半截（rev、text）→ 完成後是結果、名額當下釋放；失敗是同一個固定錯誤；保留期間可重取', async () => {
  const { s, logs } = makeStreams();
  const { id, job } = issue(s);
  assert.deepEqual(s.poll(id), { state: 'pending', rev: 0, text: null });
  job.partial = { rev: 0, text: '半截譯文' };
  assert.deepEqual(s.poll(id), { state: 'pending', rev: 0, text: '半截譯文' });
  job.partial = { rev: 1, text: null };
  assert.deepEqual(s.poll(id), { state: 'pending', rev: 1, text: null });
  assert.equal(s.stats().active, 1);
  job.done();
  await flush();
  assert.deepEqual(s.stats(), { active: 0, reserved: 0, kept: 1, timer: true });
  const r1 = s.poll(id);
  assert.equal(r1.state, 'done');
  assert.deepEqual(r1.value.result, { kind: 'text', translation: '譯' });
  assert.deepEqual(s.poll(id), r1, '可重取');

  const f = issue(s);
  f.job.fail('TIMEOUT');
  await flush();
  const e = s.poll(f.id);
  assert.equal(e.state, 'error');
  assert.equal(e.error.code, 'TIMEOUT');
  assert.equal(s.poll(f.id).error, e.error);
  assert.deepEqual(s.poll('0'.repeat(32)), { state: 'unknown' });
  assert.ok(logs.some((l) => /反白串流結算 result=ok chars=9 hasContext=false shared=false polls=3 durationMs=\d+ firstPartialMs=\d+/.test(l)), logs.join('\n'));
  assert.ok(logs.some((l) => /反白串流結算 result=TIMEOUT .*firstPartialMs=-/.test(l)));
  for (const l of logs) assert.ok(!l.includes('半截譯文') && !l.includes(id), `log 含內容或編號：${l}`);
  s.close();
});

test('訂閱表：進行中最多 20 個（保留中的位置也算）→ 滿了 reserve 回 null；結算後名額釋放，20 筆已結算的還在保留期間時新的仍成功', async () => {
  const { s } = makeStreams();
  const jobs = [];
  for (let i = 0; i < 19; i++) jobs.push(issue(s).job);
  const held = s.reserve();
  assert.ok(held);
  assert.equal(s.reserve(), null, '19 個進行中＋1 個保留中＝滿');
  held.release();
  held.release(); // 重複放掉不會多出名額
  jobs.push(issue(s).job);
  assert.equal(s.reserve(), null);
  for (const j of jobs) j.done();
  await flush();
  assert.deepEqual(s.stats(), { active: 0, reserved: 0, kept: 20, timer: true });
  const next = issue(s);
  assert.equal(s.poll(next.id).state, 'pending');
  const slot = s.reserve();
  assert.throws(() => { slot.issue(fakeJob()); slot.issue(fakeJob()); }, /用過/);
  s.close();
});

test('訂閱表：可重取表最多 maxKept 筆，滿了丟最舊的；保留 keepMs 之後不認得；計時器在沒有訂閱時停掉', async () => {
  const { s } = makeStreams({ maxKept: 2, keepMs: 500, sweepMs: 10 });
  const a = issue(s);
  const b = issue(s);
  const c = issue(s);
  a.job.done();
  await flush();
  b.job.done();
  await flush();
  c.job.done();
  await flush();
  assert.deepEqual(s.poll(a.id), { state: 'unknown' }, '最舊的被丟掉');
  assert.equal(s.poll(b.id).state, 'done');
  assert.equal(s.poll(c.id).state, 'done');
  await until(() => s.stats().kept === 0, '保留期過了', 2000);
  assert.deepEqual(s.poll(c.id), { state: 'unknown' });
  assert.equal(s.stats().timer, false, '沒有訂閱時計時器停掉');
  s.close();
});

test('訂閱表：進行中的訂閱 idleMs 沒人取件 → 退出共用工作（cancel）、名額釋放、之後不認得；有人取件就不會過期；之後工作結束也不保留', async () => {
  const { s, logs } = makeStreams({ idleMs: 400, sweepMs: 10 });
  const idle = issue(s);
  const busy = issue(s);
  idle.job.cancelResult = false; // 已經開始：cancel 回 false，工作照常跑完
  const end = Date.now() + 1200;
  while (Date.now() < end) {
    assert.equal(s.poll(busy.id).state, 'pending');
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.equal(idle.job.cancels, 1);
  assert.deepEqual(s.poll(idle.id), { state: 'unknown' });
  assert.equal(s.stats().active, 1, '只剩一直有人取件的那個');
  idle.job.done();
  await flush();
  assert.deepEqual(s.poll(idle.id), { state: 'unknown' }, '退出後的結果不保留');
  assert.ok(logs.some((l) => /反白串流退出 reason=idle chars=9 hasContext=false shared=false polls=0 /.test(l)), logs.join('\n'));
  s.close();
  assert.equal(busy.job.cancels, 1, 'close() 讓進行中的退出');
  assert.deepEqual(s.stats(), { active: 0, reserved: 0, kept: 0, timer: false });
  assert.equal(s.reserve(), null, '關閉之後不再收');
});

test('訂閱表：arm() 讓過期時間從交件回應送完重新起算', async () => {
  const { s } = makeStreams({ idleMs: 600, sweepMs: 10 });
  const { id } = issue(s);
  await new Promise((r) => setTimeout(r, 400));
  s.arm(id);
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(s.poll(id).state, 'pending', '從 arm 起算還沒過期');
  s.close();
});

test('訂閱表：cancel → 退出共用工作、不認得；被取消的（CANCELLED）不進可重取表；已結算的 cancel 從可重取表拿掉；不認得的回 false', async () => {
  const { s, logs } = makeStreams();
  const a = issue(s);
  assert.equal(s.cancel(a.id), true);
  assert.equal(a.job.cancels, 1);
  await flush();
  assert.deepEqual(s.poll(a.id), { state: 'unknown' });
  assert.equal(s.stats().kept, 0);
  assert.equal(s.cancel(a.id), false);
  const b = issue(s);
  b.job.done();
  await flush();
  assert.equal(s.cancel(b.id, 'cancel'), true);
  assert.deepEqual(s.poll(b.id), { state: 'unknown' });
  assert.equal(s.cancel('f'.repeat(32)), false);
  const c = issue(s);
  s.cancel(c.id, 'disconnect');
  assert.ok(logs.some((l) => /反白串流退出 reason=disconnect/.test(l)));
  s.close();
});
