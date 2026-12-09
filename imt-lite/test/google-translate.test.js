'use strict';
// Google 翻譯模組（plans/imt-lite-google.md）：替身 fetch，不連網
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGoogleTranslator, chunkTexts, parseResponse, MAX_CHUNK_ITEMS, MAX_CHUNK_CHARS, RATE_LIMIT_COOLDOWN_MS, ENDPOINT } = require('../google-translate');

// 替身回應：status、body（物件會 JSON 化）
const resp = (status, body) => ({ status, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });
const qsOf = (init) => new URLSearchParams(init.body).getAll('q');
// 預設：每段回 [「譯:原文」, "en"]
const echoFetch = (calls) => async (url, init) => {
  calls.push({ url, init });
  return resp(200, qsOf(init).map((q) => [`譯:${q}`, 'en']));
};
const quietLog = () => { const warns = []; return { warns, log: { warn: (m) => warns.push(m), info: () => {} } }; };

test('chunkTexts：最多 50 段一塊、q 合計最多 1800 字；單段超長自己一塊；順序不變', () => {
  const many = Array.from({ length: 120 }, (_, i) => `t${i}`);
  const c = chunkTexts(many);
  assert.deepEqual(c.map((x) => x.length), [MAX_CHUNK_ITEMS, MAX_CHUNK_ITEMS, 20]);
  assert.deepEqual(c.flat(), many.map((_, i) => i));
  const long = ['a'.repeat(1000), 'b'.repeat(900), 'c'.repeat(MAX_CHUNK_CHARS + 5), 'd'];
  assert.deepEqual(chunkTexts(long), [[0], [1], [2], [3]]);
  assert.deepEqual(chunkTexts(['a'.repeat(900), 'b'.repeat(900), 'c']), [[0, 1], [2]]);
  assert.deepEqual(chunkTexts([]), []);
});

test('parseResponse：n=1 接受 [[s,lang]]、[s,lang]、"s"；n>1 要長度 n、每項 [s,lang] 或字串；五個實體解回；形狀不對回 null', () => {
  assert.deepEqual(parseResponse([['甲', 'en']], 1), ['甲']);
  assert.deepEqual(parseResponse(['甲', 'en'], 1), ['甲']);
  assert.deepEqual(parseResponse('甲', 1), ['甲']);
  assert.deepEqual(parseResponse([['甲', 'en'], ['乙', 'en']], 2), ['甲', '乙']);
  assert.deepEqual(parseResponse(['甲', '乙'], 2), ['甲', '乙'], 'n=2 剛好兩個字串：當成兩段');
  assert.deepEqual(parseResponse([['A &amp; B &lt;b&gt; &quot;x&quot; it&#39;s', 'en']], 1), ['A & B <b> "x" it\'s']);
  assert.deepEqual(parseResponse([['用 &amp; 表示 &', 'en']], 1, ['Use &amp; for &']), ['用 &amp; 表示 &'], '原文本來就有的實體字樣不動');
  assert.equal(parseResponse([['甲', 'en']], 2), null);
  assert.equal(parseResponse({ a: 1 }, 1), null);
  assert.equal(parseResponse([[1, 'en']], 1), null);
  assert.equal(parseResponse([['甲', 'en'], [2]], 2), null);
  assert.equal(parseResponse(null, 1), null);
});

test('translateBatch：分塊依序送；URL 只有 client/sl/tl、body 只有 q；不帶 cookie；結果照原順序', async () => {
  const calls = [];
  const g = createGoogleTranslator({ fetch: echoFetch(calls) });
  const texts = Array.from({ length: 60 }, (_, i) => `Para ${i} ⟦1⟧x⟦/1⟧ & <b>`);
  const out = await g.translateBatch(texts, { targetLang: 'zh-TW', timeoutMs: 5000 });
  assert.deepEqual(out, texts.map((t) => `譯:${t}`));
  assert.equal(calls.length, 2);
  for (const c of calls) {
    const u = new URL(c.url);
    assert.equal(`${u.origin}${u.pathname}`, ENDPOINT);
    assert.deepEqual([...u.searchParams.keys()].sort(), ['client', 'sl', 'tl']);
    assert.equal(u.searchParams.get('tl'), 'zh-TW');
    assert.equal(c.init.method, 'POST');
    assert.equal(c.init.credentials, 'omit');
    assert.deepEqual([...new URLSearchParams(c.init.body).keys()].every((k) => k === 'q'), true);
  }
  assert.equal(qsOf(calls[0].init).length, 50);
});

test('translateBatch：429 → GOOGLE_RATE_LIMITED，之後 30 秒內不再送出；冷卻過後恢復', async () => {
  let t = 1000;
  const calls = [];
  let status = 429;
  const g = createGoogleTranslator({ now: () => t, fetch: async (url, init) => { calls.push(init); return status === 200 ? resp(200, [['甲', 'en']]) : resp(status, ''); }, log: quietLog().log });
  await assert.rejects(g.translateBatch(['a'], { targetLang: 'ja', timeoutMs: 5000 }), (e) => e.code === 'GOOGLE_RATE_LIMITED');
  assert.equal(calls.length, 1, '429 不重試');
  status = 200;
  await assert.rejects(g.translateBatch(['a'], { targetLang: 'ja', timeoutMs: 5000 }), (e) => e.code === 'GOOGLE_RATE_LIMITED');
  assert.equal(calls.length, 1, '冷卻中：不送出');
  t += RATE_LIMIT_COOLDOWN_MS;
  assert.deepEqual(await g.translateBatch(['a'], { targetLang: 'ja', timeoutMs: 5000 }), ['甲']);
});

test('translateBatch：500／連線錯誤 → 同一塊重試 1 次；仍失敗 → GOOGLE_UNAVAILABLE；log 不含原文', async () => {
  const { warns, log } = quietLog();
  let n = 0;
  const flaky = createGoogleTranslator({ log, fetch: async (url, init) => { n += 1; return n === 1 ? resp(500, '') : resp(200, qsOf(init).map((q) => [`譯:${q}`, 'en'])); } });
  assert.deepEqual(await flaky.translateBatch(['secret text'], { targetLang: 'en', timeoutMs: 5000 }), ['譯:secret text']);
  assert.equal(n, 2);
  let m = 0;
  const down = createGoogleTranslator({ log, fetch: async () => { m += 1; throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } }); } });
  await assert.rejects(down.translateBatch(['secret text'], { targetLang: 'en', timeoutMs: 5000 }), (e) => e.code === 'GOOGLE_UNAVAILABLE');
  assert.equal(m, 2, '重試 1 次');
  assert.ok(warns.length >= 2);
  assert.ok(!warns.join('\n').includes('secret'), 'log 不含原文');
});

test('translateBatch：回應形狀不對 → GOOGLE_BAD_RESPONSE（不重試）；不是 JSON 也一樣', async () => {
  let n = 0;
  const g = createGoogleTranslator({ log: quietLog().log, fetch: async () => { n += 1; return resp(200, [['甲', 'en']]); } });
  await assert.rejects(g.translateBatch(['a', 'b'], { targetLang: 'en', timeoutMs: 5000 }), (e) => e.code === 'GOOGLE_BAD_RESPONSE');
  assert.equal(n, 1);
  const h = createGoogleTranslator({ log: quietLog().log, fetch: async () => resp(200, '<html>') });
  await assert.rejects(h.translateBatch(['a'], { targetLang: 'en', timeoutMs: 5000 }), (e) => e.code === 'GOOGLE_BAD_RESPONSE');
});

// 掛著直到 signal 中止的 fetch
const hangingFetch = (calls) => (url, init) => new Promise((resolve, reject) => {
  calls.push(init);
  init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true });
});

test('translateBatch：逾時 → TIMEOUT；取消 → CANCELLED；關機中 → SHUTTING_DOWN（送出前、送出中都算）', async () => {
  const calls = [];
  const g = createGoogleTranslator({ log: quietLog().log, fetch: hangingFetch(calls) });
  await assert.rejects(g.translateBatch(['a'], { targetLang: 'en', timeoutMs: 50 }), (e) => e.code === 'TIMEOUT');
  const ctl = new AbortController();
  const p = g.translateBatch(['a'], { targetLang: 'en', timeoutMs: 5000, signal: ctl.signal });
  setTimeout(() => ctl.abort(), 10);
  await assert.rejects(p, (e) => e.code === 'CANCELLED');
  const shut = new AbortController();
  const s = createGoogleTranslator({ log: quietLog().log, fetch: hangingFetch([]), shutdownSignal: shut.signal });
  const q = s.translateBatch(['a'], { targetLang: 'en', timeoutMs: 5000 });
  setTimeout(() => shut.abort(), 10);
  await assert.rejects(q, (e) => e.code === 'SHUTTING_DOWN');
  await assert.rejects(s.translateBatch(['a'], { targetLang: 'en', timeoutMs: 5000 }), (e) => e.code === 'SHUTTING_DOWN', '關機後不再送出');
});

test('併發上限：同時最多 maxConcurrent 個請求在途，其餘排隊；排隊中取消 → 從佇列拿掉、不送出', async () => {
  const pending = [];
  let inFlight = 0;
  let peak = 0;
  const fetch = (url, init) => new Promise((resolve) => {
    inFlight += 1;
    peak = Math.max(peak, inFlight);
    pending.push(() => { inFlight -= 1; resolve(resp(200, qsOf(init).map((q) => [q, 'en']))); });
  });
  const g = createGoogleTranslator({ fetch, maxConcurrent: 2 });
  const ctl = new AbortController();
  const ps = [0, 1, 2].map((i) => g.translateBatch([`x${i}`], { targetLang: 'en', timeoutMs: 5000 }));
  const cancelled = g.translateBatch(['y'], { targetLang: 'en', timeoutMs: 5000, signal: ctl.signal });
  await new Promise((r) => setImmediate(r));
  assert.equal(pending.length, 2, '只有 2 個在途');
  ctl.abort();
  await assert.rejects(cancelled, (e) => e.code === 'CANCELLED');
  while (pending.length) { pending.shift()(); await new Promise((r) => setImmediate(r)); }
  assert.deepEqual(await Promise.all(ps), [['x0'], ['x1'], ['x2']]);
  assert.equal(peak, 2);
});

test('translateBatch：參數驗證（texts 必須是字串陣列、targetLang 格式）', async () => {
  const g = createGoogleTranslator({ fetch: echoFetch([]) });
  await assert.rejects(g.translateBatch([1], { targetLang: 'en', timeoutMs: 1000 }), TypeError);
  await assert.rejects(g.translateBatch(['a'], { targetLang: 'en&x=1', timeoutMs: 1000 }), TypeError);
  assert.deepEqual(await g.translateBatch([], { targetLang: 'en', timeoutMs: 1000 }), []);
});

test('排隊等名額時逾時 → TIMEOUT、關機 → SHUTTING_DOWN（不是 CANCELLED）；失敗時錯誤帶已翻好的塊（partial）', async () => {
  const pending = [];
  const fetch = (url, init) => new Promise((resolve, reject) => {
    pending.push(() => resolve(resp(200, qsOf(init).map((q) => [q, 'en']))));
    init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true });
  });
  const shut = new AbortController();
  const g = createGoogleTranslator({ fetch, maxConcurrent: 1, shutdownSignal: shut.signal, log: quietLog().log });
  const hog = g.translateBatch(['hog'], { targetLang: 'en', timeoutMs: 5000 });
  await new Promise((r) => setImmediate(r));
  await assert.rejects(g.translateBatch(['late'], { targetLang: 'en', timeoutMs: 30 }), (e) => e.code === 'TIMEOUT', '等名額時逾時');
  const waiting = g.translateBatch(['w'], { targetLang: 'en', timeoutMs: 5000 });
  await new Promise((r) => setImmediate(r));
  shut.abort();
  await assert.rejects(waiting, (e) => e.code === 'SHUTTING_DOWN', '等名額時關機');
  await assert.rejects(hog, (e) => e.code === 'SHUTTING_DOWN');

  let n = 0;
  const two = createGoogleTranslator({ log: quietLog().log, fetch: async (url, init) => { n += 1; return n === 1 ? resp(200, qsOf(init).map((q) => [`譯:${q}`, 'en'])) : resp(429, ''); } });
  const texts = Array.from({ length: 51 }, (_, i) => `t${i}`);
  await assert.rejects(two.translateBatch(texts, { targetLang: 'en', timeoutMs: 5000 }), (e) => {
    assert.equal(e.code, 'GOOGLE_RATE_LIMITED');
    assert.equal(e.partial.length, 51);
    assert.equal(e.partial[0], '譯:t0', '第一塊已翻好');
    assert.equal(e.partial[50], undefined, '第二塊沒翻到');
    return true;
  });
});
