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

test('urgent:true 的請求在名額滿時插到等待佇列最前面（多個 urgent 之間先來先送）；不帶時照先來先服務', async () => {
  const pending = [];
  const order = [];
  const fetch = (url, init) => new Promise((resolve) => {
    const q = qsOf(init);
    order.push(q[0]);
    pending.push(() => resolve(resp(200, q.map((x) => [x, 'en']))));
  });
  const g = createGoogleTranslator({ fetch, maxConcurrent: 1 });
  const opt = { targetLang: 'en', timeoutMs: 5000 };
  const ps = [
    g.translateBatch(['first'], opt),
    g.translateBatch(['n1'], opt),
    g.translateBatch(['n2'], opt),
    g.translateBatch(['u1'], { ...opt, urgent: true }),
    g.translateBatch(['u2'], { ...opt, urgent: true }),
    g.translateBatch(['n3'], opt),
  ];
  await new Promise((r) => setImmediate(r));
  while (pending.length) { pending.shift()(); for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); }
  await Promise.all(ps);
  assert.deepEqual(order, ['first', 'u1', 'u2', 'n1', 'n2', 'n3']);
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

// ---- html 模式：主端點 translate-pa＋退回免費端點（plans/imt-lite-google-pa.md）----
const gt = require('../google-translate');
const { PA_ENDPOINT, PA_API_KEY, PA_ATTEMPT_MS, parsePaResponse, classifyPaError } = gt;

const isPa = (url) => typeof url === 'string' && PA_ENDPOINT !== undefined && url === PA_ENDPOINT;
const paTexts = (init) => JSON.parse(init.body)[0][0];
// 主端點的正常回應（照實測：[[譯文…], [偵測語言…]]）
const paOk = (init, f = (t) => `譯:${t}`) => resp(200, [paTexts(init).map(f), paTexts(init).map(() => 'en')]);
// 依網址分派：pa(url, init)／free(url, init)
const route = ({ pa, free }) => async (url, init) => (isPa(url) ? pa(url, init) : free(url, init));
const freeEcho = (calls) => async (url, init) => { if (calls) calls.push({ url, init }); return resp(200, qsOf(init).map((q) => [`免:${q}`, 'en'])); };
const HTML = { targetLang: 'zh-TW', timeoutMs: 5000, format: 'html' };
const newStats = () => ({ pa: 0, free: 0, fallbacks: 0 });
// 實測的錯誤回應（JSPB 陣列；金鑰換成假字串）
const KEY_INVALID_BODY = [3, 'API key not valid. Please pass a valid API key.', [['type.googleapis.com/google.rpc.ErrorInfo', ['API_KEY_INVALID', 'googleapis.com', [['service', 'translate-pa.googleapis.com']]]], ['type.googleapis.com/google.rpc.LocalizedMessage', ['en-US', 'API key not valid. Please pass a valid API key.']]]];
const ACCESS_DENIED_BODY = [7, 'Permission denied on the service.', [['type.googleapis.com/google.rpc.ErrorInfo', ['ACCESS_DENIED', 'googleapis.com', [['service', 'translate-pa.googleapis.com']]]]]];
const BAD_ARG_BODY = [3, 'Request contains an invalid argument.'];

test('主端點：html 走 POST translate-pa、header 帶 content-type 與金鑰、body [[texts, sl, tl], "te_lib"]、不帶 cookie；回應原樣回傳（不解碼）；第二個陣列沒有也收', async () => {
  assert.equal(typeof PA_ENDPOINT, 'string');
  assert.ok(typeof PA_API_KEY === 'string' && /^AIza[0-9A-Za-z_-]{30,}$/.test(PA_API_KEY), '金鑰常數有匯出且格式像金鑰');
  const calls = [];
  const g = createGoogleTranslator({ fetch: async (url, init) => { calls.push({ url, init }); return resp(200, [['<a i=1>甲</a> &amp;lt;', '乙']]); } });
  const stats = newStats();
  const out = await g.translateBatch(['<a i=1>A</a> &amp;lt;', 'B'], { ...HTML, stats });
  assert.deepEqual(out, ['<a i=1>甲</a> &amp;lt;', '乙']);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://translate-pa.googleapis.com/v1/translateHtml');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers['content-type'], 'application/json+protobuf');
  assert.ok(calls[0].init.headers['x-goog-api-key'] === PA_API_KEY, '金鑰在 header');
  assert.ok(!calls[0].url.includes(PA_API_KEY) && !calls[0].init.body.includes(PA_API_KEY), '金鑰不在網址與 body');
  assert.equal(calls[0].init.credentials, 'omit');
  assert.equal(calls[0].init.redirect, 'error');
  assert.deepEqual(JSON.parse(calls[0].init.body), [[['<a i=1>A</a> &amp;lt;', 'B'], 'auto', 'zh-TW'], 'te_lib']);
  assert.deepEqual(stats, { pa: 1, free: 0, fallbacks: 0 });
  // 指定來源語言：body 的 sl 換掉
  const sc = [];
  const g2 = createGoogleTranslator({ fetch: async (url, init) => { sc.push(JSON.parse(init.body)); return paOk(init); } });
  await g2.translateBatch(['x'], { ...HTML, sourceLang: 'zh-CN' });
  assert.deepEqual(sc[0], [[['x'], 'zh-CN', 'zh-TW'], 'te_lib']);
});

test('parsePaResponse：照實測形狀 [[字串×n], [語言×n]?]；筆數不對、不是字串、不是陣列 → null', () => {
  assert.deepEqual(parsePaResponse([['甲', '乙'], ['en', 'en']], 2), ['甲', '乙']);
  assert.deepEqual(parsePaResponse([['甲']], 1), ['甲'], '指定來源語言時沒有第二個陣列');
  assert.deepEqual(parsePaResponse([[''], ['en']], 1), [''], '只含空白的段回空字串');
  assert.equal(parsePaResponse([['甲'], ['en']], 2), null);
  assert.equal(parsePaResponse([['甲', 2]], 2), null);
  assert.equal(parsePaResponse([[['甲', 'en']]], 1), null);
  assert.equal(parsePaResponse(['甲'], 1), null);
  assert.equal(parsePaResponse(BAD_ARG_BODY, 1), null, '錯誤回應的形狀');
  assert.equal(parsePaResponse(null, 1), null);
  assert.equal(parsePaResponse({ a: 1 }, 1), null);
});

test('classifyPaError：金鑰／權限看 reason（實測金鑰錯是 400＋API_KEY_INVALID）→ 端點層級；沒有 reason 的 400／413／414 → 只和這一塊有關；429、5xx、401、403 → 端點層級', () => {
  assert.deepEqual(classifyPaError(400, KEY_INVALID_BODY), { scope: 'endpoint', reason: 'API_KEY_INVALID' });
  assert.deepEqual(classifyPaError(403, ACCESS_DENIED_BODY), { scope: 'endpoint', reason: 'ACCESS_DENIED' });
  assert.equal(classifyPaError(400, BAD_ARG_BODY).scope, 'chunk');
  assert.equal(classifyPaError(413, null).scope, 'chunk');
  assert.equal(classifyPaError(414, 'x').scope, 'chunk');
  for (const s of [429, 500, 502, 503, 401, 403]) assert.equal(classifyPaError(s, null).scope, 'endpoint', String(s));
  assert.equal(classifyPaError(400, { error: { status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] } }).scope, 'endpoint', 'JSON 寫法的錯誤也認');
  assert.equal(classifyPaError(400, [16, 'unauthenticated']).scope, 'endpoint', '代碼 16（UNAUTHENTICATED）');
});

test('主端點各種失敗 → 同一塊退回免費端點（format=html）一次就成功；stats 記退回；單塊警告 endpoint=pa … next=free（不用 fallback=）', async () => {
  const cases = [
    ['HTTP 500', async () => resp(500, 'oops')],
    ['HTTP 403', async () => resp(403, ACCESS_DENIED_BODY)],
    ['HTTP 429', async () => resp(429, '')],
    ['金鑰被拒（400＋API_KEY_INVALID）', async () => resp(400, KEY_INVALID_BODY)],
    ['連不上', async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } }); }],
    ['讀回應出錯', async () => ({ status: 200, text: async () => { throw new Error('boom'); } })],
    ['不是 JSON', async () => resp(200, '<html>')],
    ['形狀不對', async () => resp(200, { nope: 1 })],
    ['筆數不符', async () => resp(200, [['只有一筆'], ['en']])],
    ['內容問題的 400', async () => resp(400, BAD_ARG_BODY)],
  ];
  for (const [name, pa] of cases) {
    const freeCalls = [];
    let paCalls = 0;
    const { warns, log } = quietLog();
    const g = createGoogleTranslator({ log, fetch: route({ pa: (u, i) => { paCalls += 1; return pa(u, i); }, free: freeEcho(freeCalls) }) });
    const stats = newStats();
    const out = await g.translateBatch(['a', 'b'], { ...HTML, stats });
    assert.deepEqual(out, ['免:a', '免:b'], name);
    assert.equal(paCalls, 1, `${name}：主端點只試一次`);
    assert.equal(freeCalls.length, 1, `${name}：退回一次`);
    assert.ok(freeCalls[0].url.startsWith(ENDPOINT) && freeCalls[0].url.endsWith('&format=html'), `${name}：退回時用 html 格式`);
    assert.deepEqual(stats, { pa: 1, free: 1, fallbacks: 1 }, name);
    const w = warns.find((m) => /endpoint=pa /.test(m));
    assert.ok(w && / next=free/.test(w) && !/ fallback=/.test(w), `${name}：${warns.join(' | ')}`);
  }
});

test('退回的免費端點也失敗 → 照免費端點的規則丟錯（帶 partial），不會再回頭打主端點', async () => {
  let paCalls = 0;
  let freeCalls = 0;
  const g = createGoogleTranslator({ log: quietLog().log, fetch: route({ pa: async () => { paCalls += 1; return resp(500, ''); }, free: async () => { freeCalls += 1; return resp(500, ''); } }) });
  await assert.rejects(g.translateBatch(['a'], HTML), (e) => e.code === 'GOOGLE_UNAVAILABLE' && Array.isArray(e.partial));
  assert.equal(paCalls, 1);
  assert.equal(freeCalls, 2, '免費端點照舊重試 1 次');
});

test('主端點永遠不回應、免費端點有回 → 單次嘗試上限一到就退回，這次呼叫成功且只退回一次；上限＝min(PA_ATTEMPT_MS, 剩下時間的一半)', async () => {
  assert.ok(Number.isInteger(PA_ATTEMPT_MS) && PA_ATTEMPT_MS >= 5000);
  const paCalls = [];
  const freeCalls = [];
  const { warns, log } = quietLog();
  const g = createGoogleTranslator({ log, fetch: route({ pa: hangingFetch(paCalls), free: freeEcho(freeCalls) }) });
  const stats = newStats();
  const t0 = Date.now();
  const out = await g.translateBatch(['a'], { ...HTML, timeoutMs: 600, stats });
  const ms = Date.now() - t0;
  assert.deepEqual(out, ['免:a']);
  assert.equal(paCalls.length, 1);
  assert.equal(freeCalls.length, 1);
  assert.ok(ms >= 250 && ms < 590, `大約剩下時間的一半就退回（${ms} ms）`);
  assert.deepEqual(stats, { pa: 1, free: 1, fallbacks: 1 });
  assert.ok(warns.some((m) => /endpoint=pa /.test(m) && / next=free/.test(m)));
});

test('取消、伺服器關機（主端點送出中）→ 往外丟、不退回；整次期限到了（主端點與退回都卡住）→ TIMEOUT', async () => {
  const paCalls = [];
  let freeCalls = 0;
  const g = createGoogleTranslator({ log: quietLog().log, fetch: route({ pa: hangingFetch(paCalls), free: async () => { freeCalls += 1; return resp(200, [['x', 'en']]); } }) });
  const ctl = new AbortController();
  const p = g.translateBatch(['a'], { ...HTML, signal: ctl.signal });
  setTimeout(() => ctl.abort(), 10);
  await assert.rejects(p, (e) => e.code === 'CANCELLED');
  assert.equal(paCalls.length, 1);
  assert.equal(freeCalls, 0, '取消不退回');

  const shut = new AbortController();
  let fc2 = 0;
  const s = createGoogleTranslator({ log: quietLog().log, shutdownSignal: shut.signal, fetch: route({ pa: hangingFetch([]), free: async () => { fc2 += 1; return resp(200, [['x', 'en']]); } }) });
  const q = s.translateBatch(['a'], HTML);
  setTimeout(() => shut.abort(), 10);
  await assert.rejects(q, (e) => e.code === 'SHUTTING_DOWN');
  assert.equal(fc2, 0, '關機不退回');

  const freeHang = [];
  const h = createGoogleTranslator({ log: quietLog().log, fetch: route({ pa: hangingFetch([]), free: hangingFetch(freeHang) }) });
  await assert.rejects(h.translateBatch(['a'], { ...HTML, timeoutMs: 200 }), (e) => e.code === 'TIMEOUT');
  assert.equal(freeHang.length, 1, '退回只有一次、期限到了不重試');
});

test('主端點冷卻：429 一次就進冷卻 → 30 秒內所有塊直接走免費端點、不試主端點；只和這一塊有關的 400 不進冷卻；進冷卻只記一行', async () => {
  let t = 1000;
  let paCalls = 0;
  let paStatus = 429;
  const { warns, log } = quietLog();
  const g = createGoogleTranslator({ log, now: () => t, fetch: route({ pa: async (u, i) => { paCalls += 1; return paStatus === 200 ? paOk(i) : resp(paStatus, ''); }, free: freeEcho() }) });
  assert.deepEqual(await g.translateBatch(['a'], HTML), ['免:a']);
  assert.equal(paCalls, 1);
  const stats = newStats();
  assert.deepEqual(await g.translateBatch(['b'], { ...HTML, stats }), ['免:b']);
  assert.equal(paCalls, 1, '冷卻中不試主端點');
  assert.deepEqual(stats, { pa: 0, free: 1, fallbacks: 0 });
  assert.equal(warns.filter((m) => /主端點進冷卻/.test(m)).length, 1);
  t += RATE_LIMIT_COOLDOWN_MS;
  paStatus = 200;
  assert.deepEqual(await g.translateBatch(['c'], HTML), ['譯:c'], '冷卻過後試一塊、成功');
  assert.deepEqual(await g.translateBatch(['d'], HTML), ['譯:d'], '之後照常走主端點');
  assert.equal(paCalls, 3);

  // 內容問題的 400：不進冷卻，下一塊照樣試主端點
  let n = 0;
  const h = createGoogleTranslator({ log: quietLog().log, now: () => t, fetch: route({ pa: async (u, i) => { n += 1; return n === 1 ? resp(400, BAD_ARG_BODY) : paOk(i); }, free: freeEcho() }) });
  assert.deepEqual(await h.translateBatch(['a'], HTML), ['免:a']);
  assert.deepEqual(await h.translateBatch(['b'], HTML), ['譯:b']);
  assert.equal(n, 2);

  // 金鑰被拒（400＋reason）→ 一次就進冷卻
  let k = 0;
  const kk = createGoogleTranslator({ log: quietLog().log, now: () => t, fetch: route({ pa: async () => { k += 1; return resp(400, KEY_INVALID_BODY); }, free: freeEcho() }) });
  await kk.translateBatch(['a'], HTML);
  await kk.translateBatch(['b'], HTML);
  assert.equal(k, 1, '金鑰被拒進冷卻');
});

test('冷卻過後只放一塊去試：兩個呼叫同時開始也只有一個主端點請求，另一塊走免費端點；試成功 → 恢復（記一行）；試失敗（即使是 5xx）→ 立刻重新進冷卻', async () => {
  let t = 1000;
  const paPending = [];
  let paMode = 'fail';
  const freeCalls = [];
  const { warns, log } = quietLog();
  const infos = [];
  log.info = (m) => infos.push(m);
  const g = createGoogleTranslator({ log, now: () => t, fetch: route({
    pa: (u, i) => (paMode === 'fail' ? Promise.resolve(resp(429, '')) : new Promise((resolve) => paPending.push(() => resolve(paOk(i))))),
    free: freeEcho(freeCalls),
  }) });
  await g.translateBatch(['a'], HTML);            // 進冷卻
  t += RATE_LIMIT_COOLDOWN_MS;
  paMode = 'hold';
  const p1 = g.translateBatch(['p1'], HTML);
  const p2 = g.translateBatch(['p2'], HTML);
  for (let i = 0; i < 20 && paPending.length === 0; i++) await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.equal(paPending.length, 1, '只有一個主端點請求');
  assert.deepEqual(await p2, ['免:p2'], '另一塊走免費端點');
  paPending.shift()();
  assert.deepEqual(await p1, ['譯:p1']);
  assert.equal(infos.filter((m) => /主端點恢復/.test(m)).length, 1);
  // 恢復後兩塊都直接走主端點
  const q = [g.translateBatch(['q1'], HTML), g.translateBatch(['q2'], HTML)];
  for (let i = 0; i < 20 && paPending.length < 2; i++) await new Promise((r) => setImmediate(r));
  assert.equal(paPending.length, 2);
  paPending.splice(0).forEach((f) => f());
  assert.deepEqual(await Promise.all(q), [['譯:q1'], ['譯:q2']]);

  // 試失敗 → 重新進冷卻（冷卻中不試）：試探的 503 不用等連續兩次
  paMode = 'fail';
  await g.translateBatch(['x'], HTML);             // 進冷卻
  t += RATE_LIMIT_COOLDOWN_MS;
  let paCount = 0;
  const h = createGoogleTranslator({ log: quietLog().log, now: () => t, fetch: route({ pa: async () => { paCount += 1; return resp(paCount === 1 ? 429 : 503, ''); }, free: freeEcho() }) });
  await h.translateBatch(['a'], HTML);             // 429 → 冷卻
  t += RATE_LIMIT_COOLDOWN_MS;
  await h.translateBatch(['b'], HTML);             // 試一塊 → 503 → 立刻重新冷卻
  await h.translateBatch(['c'], HTML);             // 冷卻中
  assert.equal(paCount, 2);
  assert.ok(warns.every((m) => !m.includes(PA_API_KEY)));
});

// 把「單次嘗試上限＝PA_ATTEMPT_MS」的計時器換成手動觸發（其他長度照常用真的 AbortSignal.timeout）；回傳 { ctls, restore }
const manualAttemptTimer = () => {
  const orig = AbortSignal.timeout;
  const ctls = [];
  AbortSignal.timeout = (ms) => {
    if (ms !== PA_ATTEMPT_MS) return orig.call(AbortSignal, ms);
    const c = new AbortController();
    ctls.push(c);
    return c.signal;
  };
  return { ctls, restore: () => { AbortSignal.timeout = orig; } };
};
// 掛著直到放行或 signal 中止的主端點替身：pending 依送出順序記 { text, ok() }
const heldPa = (pending) => (u, i) => new Promise((resolve, reject) => {
  i.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true });
  pending.push({ text: paTexts(i)[0], ok: () => resolve(paOk(i)), fail: (st) => resolve(resp(st, '')) });
});
const settle = async (cond) => { for (let i = 0; i < 50 && !cond(); i++) await new Promise((r) => setImmediate(r)); };
// 假時鐘＋假計時器：AbortSignal.timeout(ms) 改成在假時間 t+ms 到期；advanceTo 把時間往前推並觸發到期的計時器。restore 換回真的
const virtualClock = () => {
  const orig = AbortSignal.timeout;
  const vc = { t: 1000, timers: [] };
  vc.now = () => vc.t;
  vc.advanceTo = (to) => {
    vc.t = Math.max(vc.t, to);
    for (const x of vc.timers) if (!x.c.signal.aborted && x.at <= vc.t) x.c.abort(Object.assign(new Error('timeout'), { name: 'TimeoutError' }));
  };
  AbortSignal.timeout = (ms) => { const c = new AbortController(); vc.timers.push({ at: vc.t + ms, ms, c }); return c.signal; };
  vc.restore = () => { AbortSignal.timeout = orig; };
  return vc;
};

test('較早送出的成功晚回來：冷卻不被清掉（同一個 30 秒內下一塊直接走免費端點、不記「恢復」），那一塊的譯文照常回來', async () => {
  const t = 1000;
  const pending = [];
  const freeCalls = [];
  const { warns, log } = quietLog();
  const infos = [];
  log.info = (m) => infos.push(m);
  const g = createGoogleTranslator({ log, now: () => t, fetch: route({ pa: heldPa(pending), free: freeEcho(freeCalls) }) });
  const pA = g.translateBatch(['A'], HTML);
  const pB = g.translateBatch(['B'], HTML);
  await settle(() => pending.length >= 2);
  assert.deepEqual(pending.map((p) => p.text), ['A', 'B'], '兩塊同時送主端點');
  pending[0].fail(429);                            // 一次就進冷卻的那類
  assert.deepEqual(await pA, ['免:A'], '失敗那塊退回免費端點');
  assert.equal(warns.filter((m) => /主端點進冷卻/.test(m)).length, 1);
  pending[1].ok();
  assert.deepEqual(await pB, ['譯:B'], '晚回來的成功照常用譯文');
  const stats = newStats();
  assert.deepEqual(await g.translateBatch(['c'], { ...HTML, stats }), ['免:c'], '冷卻沒被清掉：直接走免費端點');
  assert.equal(pending.length, 2, '冷卻中不送主端點');
  assert.deepEqual(stats, { pa: 0, free: 1, fallbacks: 0 });
  assert.equal(infos.filter((m) => /主端點恢復/.test(m)).length, 0, `沒有「恢復」：${infos.join(' | ')}`);
});

test('先送的那塊卡到單次上限（上限不低於 PA_ATTEMPT_FLOOR_MS，這裡是 PA_ATTEMPT_MS）才失敗、後送的已成功 → 不進冷卻（下一塊照樣送主端點），卡住那塊退回免費端點', async () => {
  const timers = manualAttemptTimer();
  try {
    const t = 1000;
    const pending = [];
    const { warns, log } = quietLog();
    const LONG = { ...HTML, timeoutMs: PA_ATTEMPT_MS * 2 + 4000 };   // 上限沒被剩餘時間壓短（＝PA_ATTEMPT_MS ≥ PA_ATTEMPT_FLOOR_MS）
    const g = createGoogleTranslator({ log, now: () => t, fetch: route({ pa: heldPa(pending), free: freeEcho() }) });
    const pA = g.translateBatch(['A'], LONG);
    const pB = g.translateBatch(['B'], LONG);
    await settle(() => pending.length >= 2);
    assert.deepEqual(pending.map((p) => p.text), ['A', 'B']);
    assert.equal(timers.ctls.length, 2, '兩塊的單次上限都是 PA_ATTEMPT_MS');
    pending[1].ok();
    assert.deepEqual(await pB, ['譯:B']);
    timers.ctls[0].abort();                          // A 卡到單次上限
    assert.deepEqual(await pA, ['免:A'], '卡住那塊退回免費端點');
    assert.ok(warns.some((m) => /endpoint=pa .*reason=ATTEMPT_LIMIT/.test(m)), warns.join(' | '));
    assert.equal(warns.filter((m) => /主端點進冷卻/.test(m)).length, 0, `不進冷卻：${warns.join(' | ')}`);
    const pC = g.translateBatch(['c'], LONG);
    await settle(() => pending.length >= 3);
    assert.equal(pending.length, 3, '下一塊照樣送主端點');
    pending[2].ok();
    assert.deepEqual(await pC, ['譯:c']);
  } finally {
    timers.restore();
  }
});

test('時間充足（上限＝PA_ATTEMPT_MS，不低於 PA_ATTEMPT_FLOOR_MS）時卡住 → 端點層級：進冷卻、下一塊直接走免費端點', async () => {
  const timers = manualAttemptTimer();
  try {
    const t = 1000;
    const pending = [];
    const { warns, log } = quietLog();
    const LONG = { ...HTML, timeoutMs: PA_ATTEMPT_MS * 2 + 4000 };
    const g = createGoogleTranslator({ log, now: () => t, fetch: route({ pa: heldPa(pending), free: freeEcho() }) });
    const p = g.translateBatch(['a'], LONG);
    await settle(() => pending.length >= 1);
    timers.ctls[0].abort();
    assert.deepEqual(await p, ['免:a']);
    assert.equal(warns.filter((m) => /主端點進冷卻.*reason=ATTEMPT_LIMIT/.test(m)).length, 1, warns.join(' | '));
    assert.deepEqual(await g.translateBatch(['b'], LONG), ['免:b']);
    assert.equal(pending.length, 1, '冷卻中不送主端點');
  } finally {
    timers.restore();
  }
});

test('時限 15 秒（單次上限 7.5 秒，不低於 PA_ATTEMPT_FLOOR_MS）主端點卡住、一批 6 塊：第一塊卡到上限 → 進冷卻，其餘塊直接走免費端點，這一批在期限內完成；下一批完全不送主端點', async () => {
  assert.ok(Number.isInteger(gt.PA_ATTEMPT_FLOOR_MS) && gt.PA_ATTEMPT_FLOOR_MS > 0 && gt.PA_ATTEMPT_FLOOR_MS < PA_ATTEMPT_MS, 'PA_ATTEMPT_FLOOR_MS 有匯出');
  const vc = virtualClock();
  try {
    const paAttempts = [];
    const { warns, log } = quietLog();
    // 主端點卡住：等到這個請求自己的單次上限到期（假時間）才被中止
    const stuckPa = (u, i) => new Promise((resolve, reject) => {
      const tm = vc.timers[vc.timers.length - 1];   // 送出前剛建立的單次上限計時器
      paAttempts.push(tm.ms);
      i.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true });
      setImmediate(() => vc.advanceTo(tm.at));
    });
    // 免費端點 300 ms 回（假時間）
    const slowFree = async (u, i) => { vc.advanceTo(vc.t + 300); return resp(200, qsOf(i).map((q) => [`免:${q}`, 'en'])); };
    const g = createGoogleTranslator({ log, now: vc.now, fetch: route({ pa: stuckPa, free: slowFree }) });
    const texts = Array.from({ length: 6 }, (_, k) => `${k}`.padEnd(1000, 'x'));   // 一段 1000 字 → 一段一塊
    const OPT = { ...HTML, timeoutMs: 15000 };
    const t0 = vc.t;
    const out = await g.translateBatch(texts, OPT);
    assert.deepEqual(out, texts.map((s) => `免:${s}`));
    assert.ok(vc.t - t0 < 15000, `期限內完成（${vc.t - t0} ms）`);
    assert.deepEqual(paAttempts, [7500], '只有第一塊送主端點（上限 7.5 秒）');
    assert.equal(warns.filter((m) => /主端點進冷卻.*reason=ATTEMPT_LIMIT/.test(m)).length, 1, warns.join(' | '));
    const stats = newStats();
    assert.deepEqual(await g.translateBatch(texts, { ...OPT, stats }), texts.map((s) => `免:${s}`));
    assert.equal(paAttempts.length, 1, '下一批完全不送主端點');
    assert.deepEqual(stats, { pa: 0, free: 6, fallbacks: 0 });
  } finally {
    vc.restore();
  }
});

test('冷卻前送出的請求在冷卻開始之後才失敗 → 不重新起算冷卻、不多記 log（原本的冷卻一到就放一塊去試）', async () => {
  let t = 1000;
  const pending = [];
  const { warns, log } = quietLog();
  const LONG = { ...HTML, timeoutMs: 60000 };   // 期限用假時鐘算：推進 10 秒也不能逾時
  const g = createGoogleTranslator({ log, now: () => t, fetch: route({ pa: heldPa(pending), free: freeEcho() }) });
  const pA = g.translateBatch(['A'], LONG);
  const pB = g.translateBatch(['B'], LONG);
  await settle(() => pending.length >= 2);
  pending[0].fail(429);
  assert.deepEqual(await pA, ['免:A']);                     // 進冷卻（從 t=1000 起算）
  t += 10000;
  pending[1].fail(429);
  assert.deepEqual(await pB, ['免:B'], '冷卻前送出的失敗只退回這一塊');
  assert.equal(warns.filter((m) => /主端點進冷卻/.test(m)).length, 1);
  t = 1000 + RATE_LIMIT_COOLDOWN_MS;                        // 原本的冷卻到期
  const pC = g.translateBatch(['c'], LONG);
  await settle(() => pending.length >= 3);
  assert.equal(pending.length, 3, '原本的冷卻一到就試主端點（沒有被重新起算）');
  pending[2].ok();
  assert.deepEqual(await pC, ['譯:c']);
});

// ---- 連續兩次才進冷卻：5xx、網路錯誤、回應形狀或筆數不對 ----
// 主端點依序照腳本回（腳本用完就回正常譯文）：數字＝HTTP 狀態（200 回正常譯文）、'net'＝fetch 丟錯、'count'＝筆數不對；calls 記每次送的第一段
const scriptedPa = (script, calls) => async (u, i) => {
  const s = calls.length < script.length ? script[calls.length] : 200;
  calls.push(paTexts(i)[0]);
  if (s === 'net') throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } });
  if (s === 'count') return resp(200, [[], []]);
  return s === 200 ? paOk(i) : resp(s, '');
};
const coolLines = (warns) => warns.filter((m) => /主端點進冷卻/.test(m));

test('連續失敗：主端點單次 502、下一塊成功 → 不進冷卻；502 那塊退回免費端點拿到譯文，下一塊照樣送主端點', async () => {
  const paCalls = [];
  const { warns, log } = quietLog();
  const g = createGoogleTranslator({ log, now: () => 1000, fetch: route({ pa: scriptedPa([502], paCalls), free: freeEcho() }) });
  const stats = newStats();
  assert.deepEqual(await g.translateBatch(['a'], { ...HTML, stats }), ['免:a'], '502 那塊退回免費端點');
  assert.deepEqual(stats, { pa: 1, free: 1, fallbacks: 1 });
  assert.ok(warns.some((m) => /endpoint=pa .*status=502 .*next=free/.test(m)), warns.join(' | '));
  assert.deepEqual(await g.translateBatch(['b'], HTML), ['譯:b'], '下一塊照樣送主端點');
  assert.deepEqual(paCalls, ['a', 'b']);
  assert.equal(coolLines(warns).length, 0, `不進冷卻：${warns.join(' | ')}`);
});

test('連續失敗：依序兩塊都 502 → 第二次之後進冷卻（記一行），之後的塊直接走免費端點', async () => {
  const paCalls = [];
  const { warns, log } = quietLog();
  const g = createGoogleTranslator({ log, now: () => 1000, fetch: route({ pa: scriptedPa([502, 502], paCalls), free: freeEcho() }) });
  assert.deepEqual(await g.translateBatch(['a'], HTML), ['免:a']);
  assert.equal(coolLines(warns).length, 0, `第一次不進冷卻：${warns.join(' | ')}`);
  assert.deepEqual(await g.translateBatch(['b'], HTML), ['免:b']);
  assert.equal(coolLines(warns).length, 1, warns.join(' | '));
  assert.match(coolLines(warns)[0], /status=502/);
  const stats = newStats();
  assert.deepEqual(await g.translateBatch(['c'], { ...HTML, stats }), ['免:c']);
  assert.deepEqual(paCalls, ['a', 'b'], '冷卻中不送主端點');
  assert.deepEqual(stats, { pa: 0, free: 1, fallbacks: 0 });
  assert.equal(warns.filter((m) => /endpoint=pa .*next=free/.test(m)).length, 2, '單塊警告每次都記');
});

test('連續失敗：502 → 成功 → 502 → 不進冷卻（成功把計數歸零）', async () => {
  const paCalls = [];
  const { warns, log } = quietLog();
  const g = createGoogleTranslator({ log, now: () => 1000, fetch: route({ pa: scriptedPa([502, 200, 502], paCalls), free: freeEcho() }) });
  assert.deepEqual(await g.translateBatch(['a'], HTML), ['免:a']);
  assert.deepEqual(await g.translateBatch(['b'], HTML), ['譯:b']);
  assert.deepEqual(await g.translateBatch(['c'], HTML), ['免:c']);
  assert.deepEqual(await g.translateBatch(['d'], HTML), ['譯:d'], '沒進冷卻：照樣送主端點');
  assert.deepEqual(paCalls, ['a', 'b', 'c', 'd']);
  assert.equal(coolLines(warns).length, 0, `不進冷卻：${warns.join(' | ')}`);
});

test('連續失敗：兩塊同時送主端點、兩塊都 502 → 第二個回來時進冷卻（記一行），之後的塊直接走免費端點', async () => {
  const pending = [];
  const { warns, log } = quietLog();
  const g = createGoogleTranslator({ log, now: () => 1000, fetch: route({ pa: heldPa(pending), free: freeEcho() }) });
  const pA = g.translateBatch(['A'], HTML);
  const pB = g.translateBatch(['B'], HTML);
  await settle(() => pending.length >= 2);
  assert.deepEqual(pending.map((p) => p.text), ['A', 'B']);
  pending[0].fail(502);
  assert.deepEqual(await pA, ['免:A']);
  assert.equal(coolLines(warns).length, 0, `第一個失敗不進冷卻：${warns.join(' | ')}`);
  pending[1].fail(502);
  assert.deepEqual(await pB, ['免:B']);
  assert.equal(coolLines(warns).length, 1, warns.join(' | '));
  assert.deepEqual(await g.translateBatch(['c'], HTML), ['免:c']);
  assert.equal(pending.length, 2, '冷卻中不送主端點');
});

test('連續失敗：比它晚送的已成功回來的失敗不加計數（之後再一次 502 也不進冷卻）', async () => {
  const pending = [];
  const { warns, log } = quietLog();
  const g = createGoogleTranslator({ log, now: () => 1000, fetch: route({ pa: heldPa(pending), free: freeEcho() }) });
  const pA = g.translateBatch(['A'], HTML);
  const pB = g.translateBatch(['B'], HTML);
  await settle(() => pending.length >= 2);
  pending[1].ok();
  assert.deepEqual(await pB, ['譯:B']);
  pending[0].fail(502);                            // 過期的失敗：不算數
  assert.deepEqual(await pA, ['免:A']);
  const pC = g.translateBatch(['C'], HTML);
  await settle(() => pending.length >= 3);
  pending[2].fail(502);                            // 計數 1
  assert.deepEqual(await pC, ['免:C']);
  assert.equal(coolLines(warns).length, 0, `不進冷卻：${warns.join(' | ')}`);
  const pD = g.translateBatch(['D'], HTML);
  await settle(() => pending.length >= 4);
  assert.equal(pending.length, 4, '照樣送主端點');
  pending[3].ok();
  assert.deepEqual(await pD, ['譯:D']);
});

test('連續失敗：網路錯誤（fetch 丟錯）、回應筆數不對 → 單次不進冷卻；連續兩次才進冷卻', async () => {
  for (const kind of ['net', 'count']) {
    const once = [];
    const w1 = quietLog();
    const g = createGoogleTranslator({ log: w1.log, now: () => 1000, fetch: route({ pa: scriptedPa([kind], once), free: freeEcho() }) });
    assert.deepEqual(await g.translateBatch(['a'], HTML), ['免:a'], kind);
    assert.deepEqual(await g.translateBatch(['b'], HTML), ['譯:b'], `${kind}：單次不進冷卻，下一塊照樣送主端點`);
    assert.equal(coolLines(w1.warns).length, 0, `${kind}：${w1.warns.join(' | ')}`);

    const twice = [];
    const w2 = quietLog();
    const h = createGoogleTranslator({ log: w2.log, now: () => 1000, fetch: route({ pa: scriptedPa([kind, kind], twice), free: freeEcho() }) });
    assert.deepEqual(await h.translateBatch(['a'], HTML), ['免:a'], kind);
    assert.equal(coolLines(w2.warns).length, 0, `${kind}：第一次不進冷卻：${w2.warns.join(' | ')}`);
    assert.deepEqual(await h.translateBatch(['b'], HTML), ['免:b'], kind);
    assert.equal(coolLines(w2.warns).length, 1, `${kind}：${w2.warns.join(' | ')}`);
    assert.deepEqual(await h.translateBatch(['c'], HTML), ['免:c'], kind);
    assert.deepEqual(twice, ['a', 'b'], `${kind}：冷卻中不送主端點`);
  }
});

test('單次上限被剩餘時間壓到低於 PA_ATTEMPT_FLOOR_MS 時逾時 → 只和這一塊有關：退回免費端點、不進冷卻；下一次（時間充足）照樣送主端點', async () => {
  let paCalls = 0;
  const { warns, log } = quietLog();
  // 主端點 150 ms 才回（照 signal 中止）
  const slowPa = (u, i) => new Promise((resolve, reject) => {
    paCalls += 1;
    const tm = setTimeout(() => resolve(paOk(i)), 150);
    i.signal.addEventListener('abort', () => { clearTimeout(tm); reject(Object.assign(new Error('aborted'), { name: 'AbortError' })); }, { once: true });
  });
  const g = createGoogleTranslator({ log, fetch: route({ pa: slowPa, free: freeEcho() }) });
  const stats = newStats();
  assert.deepEqual(await g.translateBatch(['a'], { ...HTML, timeoutMs: 200, stats }), ['免:a'], '上限 100 ms：退回免費端點');
  assert.deepEqual(stats, { pa: 1, free: 1, fallbacks: 1 });
  assert.ok(warns.some((m) => /endpoint=pa .*reason=ATTEMPT_LIMIT/.test(m)), warns.join(' | '));
  assert.equal(warns.filter((m) => /主端點進冷卻/.test(m)).length, 0, `不進冷卻：${warns.join(' | ')}`);
  assert.deepEqual(await g.translateBatch(['b'], HTML), ['譯:b'], '下一次照樣送主端點');
  assert.equal(paCalls, 2);
});

test('去試的那一塊在排隊時被取消 → 沒占住試探；送出後被取消 → 試探有放掉；兩種情況下一次呼叫都會再試主端點', async () => {
  let t = 1000;
  let paMode = 'fail';
  const paCalls = [];
  const hogs = [];
  const g = createGoogleTranslator({ log: quietLog().log, now: () => t, maxConcurrent: 1, fetch: route({
    pa: (u, i) => {
      paCalls.push(i);
      if (paMode === 'fail') return Promise.resolve(resp(429, ''));
      return new Promise((resolve, reject) => {
        i.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true });
        if (paMode === 'ok') resolve(paOk(i));
      });
    },
    free: (u, i) => new Promise((resolve) => hogs.push(() => resolve(resp(200, qsOf(i).map((q) => [`免:${q}`, 'en']))))),
  }) });
  // 進冷卻（免費端點卡住 → 先放行）
  const first = g.translateBatch(['a'], HTML);
  for (let i = 0; i < 20 && hogs.length === 0; i++) await new Promise((r) => setImmediate(r));
  hogs.shift()();
  await first;
  assert.equal(paCalls.length, 1);
  t += RATE_LIMIT_COOLDOWN_MS;
  // 占住唯一的名額（text 格式直接走免費端點、卡住）
  const hog = g.translateBatch(['hog'], { targetLang: 'zh-TW', timeoutMs: 5000 });
  for (let i = 0; i < 20 && hogs.length === 0; i++) await new Promise((r) => setImmediate(r));
  // 排隊中取消
  const ctl = new AbortController();
  const queued = g.translateBatch(['q'], { ...HTML, signal: ctl.signal });
  await new Promise((r) => setImmediate(r));
  ctl.abort();
  await assert.rejects(queued, (e) => e.code === 'CANCELLED');
  hogs.shift()();
  await hog;
  assert.equal(paCalls.length, 1, '排隊中被取消的沒有送出');
  // 送出後取消
  paMode = 'hang';
  const ctl2 = new AbortController();
  const sent = g.translateBatch(['s'], { ...HTML, signal: ctl2.signal });
  for (let i = 0; i < 20 && paCalls.length < 2; i++) await new Promise((r) => setImmediate(r));
  assert.equal(paCalls.length, 2, '去試主端點');
  ctl2.abort();
  await assert.rejects(sent, (e) => e.code === 'CANCELLED');
  // 下一次呼叫照樣試主端點（試探已放掉、取消不進冷卻）
  paMode = 'ok';
  assert.deepEqual(await g.translateBatch(['n'], HTML), ['譯:n']);
  assert.equal(paCalls.length, 3);
});

test('免費端點在冷卻（429）時，主端點照樣可以試；主端點失敗而免費端點冷卻中 → GOOGLE_RATE_LIMITED', async () => {
  let t = 1000;
  let paOkNow = true;
  let freeCalls = 0;
  const g = createGoogleTranslator({ log: quietLog().log, now: () => t, fetch: route({ pa: async (u, i) => (paOkNow ? paOk(i) : resp(500, '')), free: async () => { freeCalls += 1; return resp(429, ''); } }) });
  await assert.rejects(g.translateBatch(['a'], { targetLang: 'zh-TW', timeoutMs: 5000 }), (e) => e.code === 'GOOGLE_RATE_LIMITED');
  assert.equal(freeCalls, 1);
  assert.deepEqual(await g.translateBatch(['b'], HTML), ['譯:b'], '免費端點冷卻不擋主端點');
  paOkNow = false;
  await assert.rejects(g.translateBatch(['c'], HTML), (e) => e.code === 'GOOGLE_RATE_LIMITED' && /冷卻/.test(e.message));
  assert.equal(freeCalls, 1, '冷卻中的免費端點不送出');
});

test('format text：直接走免費端點（沒有 format=html）、不打主端點、不碰主端點冷卻；stats 記 free', async () => {
  let paCalls = 0;
  const freeCalls = [];
  const g = createGoogleTranslator({ fetch: route({ pa: async () => { paCalls += 1; return resp(500, ''); }, free: freeEcho(freeCalls) }) });
  const stats = newStats();
  assert.deepEqual(await g.translateBatch(['x'], { targetLang: 'zh-TW', timeoutMs: 5000, stats }), ['免:x']);
  assert.equal(paCalls, 0);
  assert.ok(!freeCalls[0].url.includes('format=html'));
  assert.deepEqual(stats, { pa: 0, free: 1, fallbacks: 0 });
});

test('金鑰不外洩：各種主端點失敗下，紀錄行與錯誤訊息都找不到金鑰', async () => {
  const echoKey = async (url, init) => resp(400, [3, `bad key ${init.headers['x-goog-api-key']}`, [['type.googleapis.com/google.rpc.ErrorInfo', ['API_KEY_INVALID', 'googleapis.com', []]]]]);
  const failing = [
    echoKey,
    async () => resp(500, ''),
    async () => { throw new TypeError('fetch failed'); },
    async () => resp(200, 'nope'),
  ];
  for (const pa of failing) {
    const { warns, log } = quietLog();
    const infos = [];
    log.info = (m) => infos.push(m);
    const g = createGoogleTranslator({ log, fetch: route({ pa, free: async () => resp(500, 'x') }) });
    let err = null;
    try { await g.translateBatch(['a'], HTML); } catch (e) { err = e; }
    assert.ok(err, '退回也失敗 → 丟錯');
    const all = [...warns, ...infos, String(err.message), String(err.reason || '')].join('\n');
    assert.ok(!all.includes(PA_API_KEY), '紀錄與錯誤裡沒有金鑰');
  }
});

test('html 模式：免費端點（退回時）URL 多 format=html；回應原樣回傳（不解碼實體）', async () => {
  const calls = [];
  const fetch = route({ pa: async () => resp(500, ''), free: async (url, init) => { calls.push({ url, init }); return resp(200, [['<a i=1>甲</a> &amp;lt;', 'en']]); } });
  const g = createGoogleTranslator({ fetch, log: quietLog().log });
  const out = await g.translateBatch(['<a i=1>A</a> &amp;lt;'], HTML);
  assert.deepEqual(out, ['<a i=1>甲</a> &amp;lt;']);
  assert.ok(calls[0].url.startsWith(ENDPOINT) && calls[0].url.endsWith('&format=html'));
  const t = await createGoogleTranslator({ fetch: echoFetch([]) }).translateBatch(['x'], { targetLang: 'ja', timeoutMs: 5000 });
  assert.deepEqual(t, ['譯:x'], '文字模式照舊');
});

test('sourceLang：免費端點 sl= 換成指定語言；格式不對 TypeError；官方金鑰端點已拿掉（不再匯出）', async () => {
  const calls = [];
  const g = createGoogleTranslator({ fetch: echoFetch(calls) });
  await g.translateBatch(['x'], { targetLang: 'zh-TW', timeoutMs: 5000, sourceLang: 'zh-CN' });
  assert.ok(calls[0].url.includes('sl=zh-CN&tl=zh-TW'));
  await assert.rejects(g.translateBatch(['x'], { targetLang: 'zh-TW', timeoutMs: 5000, sourceLang: 'zh CN' }), TypeError);
  assert.equal(gt.OFFICIAL_ENDPOINT, undefined);
  assert.equal(gt.classifyOfficialError, undefined);
  assert.equal(gt.parseOfficialResponse, undefined);
});
