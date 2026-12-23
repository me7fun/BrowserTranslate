'use strict';
// 漫畫本機路線（image-local.js，plans/yakuru-manga-local.md）：worker 輸出的驗證、快取鍵、翻譯（Google／PLaMo）、組回應，
// 以及 image.js 的分流（mangaEngine＝local 才走、走了就不管有沒有對話框都不碰 Claude、失敗也不退回、快取、取消、維護鎖、關機、不需要 Claude）。
// worker 用注入的替身 host（同 manga-local-host.js 的介面）；行程層級另見 manga-local-host.test.js。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const { translateImage } = require('../image');
const imageLocal = require('../image-local');
const imageRender = require('../image-render');
const { renderError } = imageRender;
const { createCache, makeKey } = require('../cache');
const { TaskQueue } = require('../queue');
const { TranslationHistory } = require('../history');
const { defaultConfig, deepMerge } = require('../config');
const { glossaryFingerprint } = require('../plamo-translate');

const {
  LOCAL_VERSION, checkAnalyzeOutput, checkRenderOutput, localTextCacheKey, localRenderCacheKey,
  historyFor, translateBlocks, resultBlocks, parseCachedText, localContext,
} = imageLocal;

const FIXDIR = path.join(__dirname, 'fixtures');
const SAMPLE = fs.readFileSync(path.join(FIXDIR, 'image-sample.png'));   // 1200×800
const W = 1200;
const H = 800;
const WH = { width: W, height: H };
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const SAMPLE_B64 = SAMPLE.toString('base64');

let root;
const allLogs = [];
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-image-local-')); });
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

async function rejectsCode(p, code) {
  let err = null;
  try { await p; } catch (e) { err = e; }
  assert.ok(err, `應該丟出 ${code}`);
  assert.equal(err.code, code, String(err && err.stack));
  return err;
}
async function until(cond, label, timeoutMs = 5000) {
  const end = Date.now() + timeoutMs;
  while (!(await cond())) {
    if (Date.now() > end) throw new Error(`等待逾時：${label}`);
    await new Promise((r) => setTimeout(r, 5));
  }
}

// ---------------------------------------------------------------------------
// 替身
// ---------------------------------------------------------------------------

// analyze 的一塊（合法）；src 用 QZSRC 標記（log 檢查用）
function blk(id, extra = {}) {
  const x = 10 + (id - 1) * 40;
  return {
    id, box: [x, 10, x + 30, 60], parts: [[x, 10, x + 30, 60]], kind: 'bubble', bubble: [x - 2, 8, x + 32, 62], dir: 'v', font: 14,
    score: 0.9, neighbors: [], src: `QZSRC${id}`, conf: 0.8, hitLimit: false, skip: null, ...extra,
  };
}
const analyzeOk = (blocks = [blk(1), blk(2), blk(3)], extra = {}) => ({
  ok: true, rid: 1, version: LOCAL_VERSION, why: 'bubble-text', reader: 'manga-ocr', device: 'cuda', blocks, ms: { detect: 5, ocr: 7, total: 15 }, ...extra,
});

// host 替身：analyze／render 的結果可換；hold 時等 open()；照 signal 中止（CANCELLED）、照 blocked 擋（COMPONENT_MAINTENANCE）
function fakeHost({ available = true, analyze = () => analyzeOk(), render, missed = [], hold = null, reader = 'manga-ocr' } = {}) {
  const calls = { analyze: [], render: [] };
  const waiting = [];
  let holding = hold;   // null｜'analyze'｜'render'
  const run = (cmd, payload, opts, fn) => new Promise((resolve, reject) => {
    calls[cmd].push({ payload, opts });
    if (opts && opts.signal) {
      if (opts.signal.aborted) { reject(renderError('CANCELLED', 'aborted')); return; }
      opts.signal.addEventListener('abort', () => reject(renderError('CANCELLED', 'aborted')), { once: true });
    }
    if (opts && typeof opts.blocked === 'function' && opts.blocked()) { reject(renderError('COMPONENT_MAINTENANCE', 'maintenance')); return; }
    const go = () => { try { const v = fn(payload); if (v instanceof Error) reject(v); else resolve(v); } catch (e) { reject(e); } };
    if (holding === cmd) waiting.push(go); else setImmediate(go);
  });
  const defaultRender = (p) => ({
    ok: true, rid: 2, mediaType: 'image/png', base64: SAMPLE_B64, width: W, height: H,
    stats: { items: p.items.length, drawn: p.items.length - missed.length, filled: 1, msTotal: 3, bogus: 'x' },
    drawnIds: p.items.map((it) => it.id).filter((id) => !missed.includes(id)),
  });
  const h = {
    available: () => (typeof available === 'function' ? available() : available),
    readerWanted: () => reader,
    analyze: (payload, opts) => run('analyze', payload, opts, analyze),
    render: (payload, opts) => run('render', payload, opts, render || defaultRender),
    inUse: () => false,
  };
  return { h, calls, open: () => { holding = null; for (const f of waiting.splice(0)) f(); } };
}

// Google 替身：translateBatch 每段回 `QZDST:<原文>`；fail＝回 null 的原文集合；error＝整批丟出
function fakeGoogle({ fail = new Set(), same = new Set(), error } = {}) {
  const calls = [];
  return {
    calls,
    translateBatch: async (texts, opts) => {
      calls.push({ texts, opts });
      if (error) throw error;
      return texts.map((t) => {
        const plain = t.replace(/<[^>]+>/g, '');
        if (fail.has(plain)) return null;
        if (same.has(plain)) return t;
        return `QZDST:${t}`;
      });
    },
  };
}

// PLaMo 替身：begin → session；translate(src, {targetLang, history}) 回 { dst:`QZPL:<src>` }；errors[src]＝丟這個錯
function fakePlamo({ errors = {} } = {}) {
  const calls = { begin: [], translate: [], end: 0, cancel: 0 };
  return {
    calls,
    begin: (opts) => {
      calls.begin.push(opts);
      return {
        translate: async (src, o) => {
          calls.translate.push({ src, ...o });
          if (errors[src]) throw errors[src];
          return { dst: `QZPL:${src}`, ms: 1, retried: false };
        },
        end: () => { calls.end += 1; },
        cancel: () => { calls.cancel += 1; },
      };
    },
  };
}

// claude／偵測（Claude 版漫畫路線與一段式）替身：被叫到就記一筆
function fakeClaude() {
  const calls = [];
  return {
    calls,
    fn: async (opts) => {
      calls.push(opts);
      const m = /regions=(\d+)/.exec(opts.prompt);
      const data = m ? { items: Array.from({ length: Number(m[1]) }, (_, i) => [i + 1, `原${i + 1}`, `譯${i + 1}`, 'say']), unboxed: 0 }
        : { blocks: [{ box: [10, 10, 200, 60], dir: 'h', src: 'ONE', dst: '一' }] };
      opts.validate(data);
      return { data, retried: false, rawEnvelope: {}, durationMs: 1 };
    },
  };
}
function fakeDetector(result = 'not-manga') {
  const calls = [];
  return {
    calls,
    d: {
      available: () => true,
      detect: async (opts) => { calls.push(opts); return result === 'not-manga' ? { manga: false, why: 'color', ms: 1 } : result; },
    },
  };
}
const fakeRenderer = () => {
  const calls = [];
  return { calls, r: { available: () => true, render: async (o) => { calls.push(o); return { mediaType: 'image/png', base64: SAMPLE_B64, stats: {} }; } } };
};

// 一般圖片（沒有對話框）：全是框外字
const freeBlk = (id, extra = {}) => blk(id, { kind: 'free', bubble: null, ...extra });
// Claude 這一側的任何東西一被呼叫就丟錯並記數（錯誤會被 runImageJob 收成結算，所以每個案例最後還要看 calls 是空的）
function noClaude() {
  const calls = [];
  const trap = (name) => async () => { calls.push(name); throw new Error(`本機模式不該呼叫 ${name}`); };
  return {
    calls,
    over: {
      ensureIsolation: trap('ensureIsolation'), runClaude: trap('runClaude'),
      manga: { detector: { available: () => true, detect: trap('detect') }, renderer: { available: () => true, render: trap('manga-render') } },
      renderer: { available: () => { calls.push('available'); return true; }, render: trap('render') },
    },
  };
}
// 改版前寫進快取的「這張圖不是漫畫」紀錄（鍵照舊版的算法手寫；現在的程式不讀它）
const oldRouteKey = () => makeKey({ task: 'image-route', model: 'local', promptVersion: LOCAL_VERSION, input: { imageHash: sha256(SAMPLE) } });

let seq = 0;
function makeDeps({
  settings = {}, host = fakeHost(), google = fakeGoogle(), plamo = fakePlamo(), claude = fakeClaude(), detector = fakeDetector(),
  maintenance, ensureIsolation, cache, signal,
} = {}) {
  seq += 1;
  const cfg = deepMerge(defaultConfig(), deepMerge({ token: 'x'.repeat(64), image: { mangaEngine: 'local' } }, settings));
  const logs = [];
  allLogs.push(logs);
  const log = { info: (m) => logs.push(String(m)), warn: (m) => logs.push(String(m)) };
  const ctl = new AbortController();
  const renderer = fakeRenderer();
  const isolation = { calls: 0 };
  const deps = {
    store: { get: () => cfg },
    cache: cache || createCache(path.join(root, `cache-${seq}`)),
    queue: new TaskQueue({ maxConcurrency: 2 }),
    history: new TranslationHistory(20),
    log,
    ensureIsolation: ensureIsolation || (async () => { isolation.calls += 1; }),
    claudeOptions: { signal: signal || ctl.signal },
    fetchImage: async () => { throw new Error('不該下載'); },
    runClaude: claude.fn,
    renderer: renderer.r,
    manga: { detector: detector.d, renderer: { available: () => true, render: async () => { throw new Error('不該畫'); } } },
    mangaLocal: host.h,
    google,
    plamo,
  };
  if (maintenance) deps.maintenance = maintenance;
  return { deps, cfg, logs, host, google, plamo, claude, detector, renderer, ctl, isolation };
}

const req = (extra = {}) => ({ imageBase64: SAMPLE_B64, mediaType: 'image/png', targetLang: 'zh-TW', pageOrigin: 'https://page.example/QZPAGE', maxBlocks: 200, ...extra });
const run = (r, deps) => translateImage(r, deps).promise;
const keyArgs = (extra = {}) => ({ imageHash: sha256(SAMPLE), targetLang: 'zh-TW', translator: 'google', reader: 'manga-ocr', ...extra });
const has = async (cache, key) => Boolean(await cache.get(key));

// ---------------------------------------------------------------------------
// 驗證
// ---------------------------------------------------------------------------

test('checkAnalyzeOutput：合法輸出照收（neighbors 去重）；沒有塊也合法；why 不合當 null；ms 不合的欄位當 0', () => {
  const a = checkAnalyzeOutput(analyzeOk([blk(1, { neighbors: [2, 2] }), blk(2, { neighbors: [1] })], { ms: { detect: -1, ocr: 3 } }), WH);
  assert.equal(a.why, 'bubble-text');
  assert.equal(a.blocks.length, 2);
  assert.deepEqual(a.blocks[0].neighbors, [2]);
  assert.deepEqual(a.ms, { detect: 0, ocr: 3, total: 0 });
  assert.equal(a.degraded, false);
  assert.deepEqual(checkAnalyzeOutput(analyzeOk([], { why: 'no-bubble' }), WH).blocks, []);
  assert.equal(checkAnalyzeOutput(analyzeOk([], { why: '有 空白' }), WH).why, null);
  assert.equal(checkAnalyzeOutput(analyzeOk([], { degraded: true, device: 'cpu' }), WH).degraded, true);
});

test('checkAnalyzeOutput：不合 → IMAGE_RENDER_FAILED（版本、多的欄位、id 不連號、框出界或不是整數、parts、值域、字級、分數、neighbors、src 長度、塊數）', () => {
  const bads = [
    { ...analyzeOk(), version: 'manga-local-v0' },
    { ...analyzeOk(), extra: 1 },
    { ...analyzeOk(), manga: true },
    { ...analyzeOk(), reader: 'tesseract' },
    { ...analyzeOk(), device: 'tpu' },
    analyzeOk([blk(2)]),
    analyzeOk([blk(1), blk(1)]),
    analyzeOk([blk(1, { box: [0, 0, W + 1, 10] })]),
    analyzeOk([blk(1, { box: [5, 5, 5, 10] })]),
    analyzeOk([blk(1, { box: [0.5, 0, 10, 10] })]),
    analyzeOk([blk(1, { parts: [] })]),
    analyzeOk([blk(1, { parts: Array.from({ length: 65 }, () => [0, 0, 5, 5]) })]),
    analyzeOk([blk(1, { parts: [[0, 0, 5, H + 1]] })]),
    analyzeOk([blk(1, { kind: 'cloud' })]),
    analyzeOk([blk(1, { dir: 'x' })]),
    analyzeOk([blk(1, { skip: 'other' })]),
    analyzeOk([blk(1, { bubble: [0, 0, 0, 0] })]),
    analyzeOk([blk(1, { font: 0 })]),
    analyzeOk([blk(1, { font: W + 1 })]),
    analyzeOk([blk(1, { score: 1.5 })]),
    analyzeOk([blk(1, { conf: -0.1 })]),
    analyzeOk([blk(1, { hitLimit: 1 })]),
    analyzeOk([blk(1, { neighbors: [1] })]),
    analyzeOk([blk(1, { neighbors: [2] })]),
    analyzeOk([blk(1, { src: 'あ'.repeat(1001) })]),
    analyzeOk([blk(1, { src: 5 })]),
    analyzeOk([{ ...blk(1), color: 'red' }]),
    analyzeOk(Array.from({ length: 201 }, (_, i) => blk(i + 1, { box: [1, 1, 5, 5], parts: [[1, 1, 5, 5]], bubble: null }))),
    analyzeOk('nope'),
    null,
  ];
  for (const b of bads) {
    assert.throws(() => checkAnalyzeOutput(b, WH), (e) => e.code === 'IMAGE_RENDER_FAILED', JSON.stringify(b).slice(0, 120));
  }
});

test('checkRenderOutput：圖片照 checkOutputImage（寬高、格式）；drawnIds 是送去的 id 的子集、不重複；stats 白名單只收非負整數', () => {
  const ok = { mediaType: 'image/png', base64: SAMPLE_B64, drawnIds: [1, 3], stats: { drawn: 2, filled: 1, bogus: 'x', missed: -1 }, degraded: true, device: 'cpu' };
  const out = checkRenderOutput(ok, { width: W, height: H, itemIds: new Set([1, 2, 3]) });
  assert.deepEqual([...out.drawnIds], [1, 3]);
  assert.deepEqual(out.stats, { drawn: 2, filled: 1 });
  assert.equal(out.degraded, true);
  assert.equal(out.device, 'cpu');
  for (const bad of [{ drawnIds: [4] }, { drawnIds: [1, 1] }, { drawnIds: 'x' }, { drawnIds: [1.5] }, { width: 10 }, { base64: 'QQ==' }]) {
    const res = { ...ok, ...bad };
    const wh = bad.width ? { width: 10, height: H } : { width: W, height: H };
    assert.throws(() => checkRenderOutput(res, { ...wh, itemIds: new Set([1, 2, 3]) }), (e) => e.code === 'IMAGE_RENDER_FAILED', JSON.stringify(bad));
  }
});

test('快取鍵：文字、譯圖兩把不同；目標語言、翻譯器、讀字器、PLaMo 指紋（只有翻譯器是 PLaMo 才算）都換鍵', () => {
  const a = keyArgs();
  assert.notEqual(localTextCacheKey(a), localRenderCacheKey(a));
  for (const change of [{ targetLang: 'en' }, { translator: 'plamo', plamo: 'f1' }, { reader: 'paddle' }, { imageHash: 'x'.repeat(64) }]) {
    assert.notEqual(localTextCacheKey({ ...a, ...change }), localTextCacheKey(a), JSON.stringify(change));
    assert.notEqual(localRenderCacheKey({ ...a, ...change }), localRenderCacheKey(a), JSON.stringify(change));
  }
  assert.equal(localTextCacheKey({ ...a, plamo: 'f1' }), localTextCacheKey(a), 'Google 不看 PLaMo 指紋');
  assert.notEqual(localTextCacheKey({ ...a, translator: 'plamo', plamo: 'f1' }), localTextCacheKey({ ...a, translator: 'plamo', plamo: 'f2' }));
  assert.notEqual(localRenderCacheKey(a), localRenderCacheKey({ ...a, renderVersion: 'manga-local-render-v0' }));
});

test('historyFor：前面已翻好的塊裡相連的對話框優先，其餘由近到遠，最多 3 塊、由舊到新', () => {
  const done = [1, 2, 3, 4, 5].map((id) => ({ id, src: `s${id}`, dst: `d${id}` }));
  assert.deepEqual(historyFor({ id: 6, neighbors: [] }, done).map((h) => h.src), ['s3', 's4', 's5']);
  assert.deepEqual(historyFor({ id: 6, neighbors: [1] }, done).map((h) => h.src), ['s1', 's4', 's5']);
  assert.deepEqual(historyFor({ id: 6, neighbors: [1, 2, 3, 7] }, done).map((h) => h.src), ['s1', 's2', 's3']);
  // 已翻好的相連塊超過 3 個：取最近的 3 個（由近到遠找），不是最舊的
  assert.deepEqual(historyFor({ id: 6, neighbors: [1, 2, 3, 4, 7] }, done).map((h) => h.src), ['s2', 's3', 's4']);
  assert.deepEqual(historyFor({ id: 6, neighbors: [2, 4] }, done).map((h) => h.src), ['s2', 's4', 's5']);
  assert.deepEqual(historyFor({ id: 1, neighbors: [] }, []), []);
});

test('translateBlocks：有塊沒翻成而且沒有一塊可畫 → 整件失敗（Google 全回 null → GOOGLE_BAD_RESPONSE；PLaMo 每塊非致命失敗 → 最後一個錯誤的對外代碼）；全部譯文等於原文不算失敗', async () => {
  const g = fakeGoogle({ fail: new Set(['QZSRC1', 'QZSRC2']) });
  await rejectsCode(translateBlocks([blk(1), blk(2), blk(3, { skip: 'sfx' })], { translator: 'google', google: g, targetLang: 'zh-TW', timeoutMs: 5000 }), 'GOOGLE_BAD_RESPONSE');
  const s = await translateBlocks([blk(1), blk(2)], { translator: 'google', google: fakeGoogle({ same: new Set(['QZSRC1', 'QZSRC2']) }), targetLang: 'zh-TW', timeoutMs: 5000 });
  assert.deepEqual(s, { items: [], todo: 2, failed: 0, same: 2 }, '全部等於原文：照常回、不算失敗');
  // 部分等於原文、其餘失敗（沒有一塊可畫）→ 整件失敗
  await rejectsCode(translateBlocks([blk(1), blk(2)], { translator: 'google', google: fakeGoogle({ same: new Set(['QZSRC1']), fail: new Set(['QZSRC2']) }), targetLang: 'zh-TW', timeoutMs: 5000 }), 'GOOGLE_BAD_RESPONSE');
  const settings = deepMerge(defaultConfig(), {});
  const p = fakePlamo({ errors: {
    QZSRC1: Object.assign(new Error('x'), { code: 'PLAMO_INVALID' }),
    QZSRC2: Object.assign(new Error('x'), { code: 'PLAMO_TRUNCATED' }),
  } });
  await rejectsCode(translateBlocks([blk(1), blk(2)], { translator: 'plamo', plamo: p, targetLang: 'zh-TW', timeoutMs: 5000, settings }), 'PLAMO_TRUNCATED');
  assert.equal(p.calls.translate.length, 2, '每塊都試過');
  assert.equal(p.calls.end, 1);
  const pt = fakePlamo({ errors: { QZSRC1: Object.assign(new Error('x'), { code: 'PLAMO_TIMEOUT' }) } });
  await rejectsCode(translateBlocks([blk(1)], { translator: 'plamo', plamo: pt, targetLang: 'zh-TW', timeoutMs: 5000, settings }), 'TIMEOUT');
});

test('translateBlocks（Google）：只翻 skip 為 null 且有字的塊、一批送；null＝沒翻（failed）；譯文等於原文或空白＝不畫（same）', async () => {
  const g = fakeGoogle({ fail: new Set(['QZSRC3']), same: new Set(['QZSRC4']) });
  const blocks = [blk(1), blk(2, { skip: 'sfx' }), blk(3), blk(4), blk(5, { src: '   ' }), blk(6)];
  const out = await translateBlocks(blocks, { translator: 'google', google: g, targetLang: 'zh-TW', timeoutMs: 5000 });
  assert.equal(g.calls.length, 1);
  assert.equal(g.calls[0].opts.urgent, true);
  assert.equal(out.todo, 4);
  assert.equal(out.failed, 1);
  assert.equal(out.same, 1);
  assert.deepEqual(out.items, [{ id: 1, dst: 'QZDST:QZSRC1' }, { id: 6, dst: 'QZDST:QZSRC6' }]);
  // 錯誤原樣丟出
  await rejectsCode(translateBlocks([blk(1)], { translator: 'google', google: fakeGoogle({ error: Object.assign(new Error('x'), { code: 'GOOGLE_RATE_LIMITED' }) }), targetLang: 'zh-TW', timeoutMs: 5000 }), 'GOOGLE_RATE_LIMITED');
  // 沒有要翻的：不呼叫
  const g2 = fakeGoogle();
  assert.deepEqual(await translateBlocks([blk(1, { skip: 'pageno' })], { translator: 'google', google: g2, targetLang: 'zh-TW', timeoutMs: 5000 }), { items: [], todo: 0, failed: 0, same: 0 });
  assert.equal(g2.calls.length, 0);
});

test('translateBlocks（PLaMo）：caller image、urgent、帶設定與詞彙表；逐塊帶前文（相連的優先）；非致命錯誤那塊算沒翻；致命錯誤整件失敗（PLAMO_TIMEOUT → TIMEOUT）；一律 end()', async () => {
  const p = fakePlamo({ errors: { QZSRC2: Object.assign(new Error('x'), { code: 'PLAMO_INVALID' }) } });
  const settings = deepMerge(defaultConfig(), { live: { plamoGlossary: [{ source: 'A', target: 'B' }] } });
  const blocks = [blk(1), blk(2), blk(3, { neighbors: [1] }), blk(4)];
  const out = await translateBlocks(blocks, { translator: 'plamo', plamo: p, targetLang: 'zh-TW', timeoutMs: 5000, settings });
  assert.equal(p.calls.begin.length, 1);
  assert.equal(p.calls.begin[0].caller, 'image');
  assert.equal(p.calls.begin[0].urgent, true);
  assert.equal(p.calls.begin[0].settings, settings);
  assert.deepEqual(p.calls.begin[0].glossary, [{ source: 'A', target: 'B' }]);
  assert.deepEqual(p.calls.translate.map((c) => c.history.map((h) => h.src)), [[], ['QZSRC1'], ['QZSRC1'], ['QZSRC1', 'QZSRC3']]);
  assert.equal(p.calls.translate[3].targetLang, 'zh-TW');
  assert.equal(out.failed, 1);
  assert.deepEqual(out.items.map((i) => i.id), [1, 3, 4]);
  assert.equal(p.calls.end, 1);
  const f = fakePlamo({ errors: { QZSRC1: Object.assign(new Error('x'), { code: 'PLAMO_NOT_READY' }) } });
  await rejectsCode(translateBlocks([blk(1), blk(2)], { translator: 'plamo', plamo: f, targetLang: 'zh-TW', timeoutMs: 5000, settings }), 'PLAMO_NOT_READY');
  assert.equal(f.calls.translate.length, 1, '致命錯誤之後不再翻');
  assert.equal(f.calls.end, 1);
  // 單次逾時（PLAMO_TIMEOUT，已重試）照 plamo-translate.js 的分類不是致命：那塊算沒翻；整個請求的期限（TIMEOUT）才是
  const pt = fakePlamo({ errors: { QZSRC1: Object.assign(new Error('x'), { code: 'PLAMO_TIMEOUT' }) } });
  assert.equal((await translateBlocks([blk(1), blk(2)], { translator: 'plamo', plamo: pt, targetLang: 'zh-TW', timeoutMs: 5000, settings })).failed, 1);
  const tt = fakePlamo({ errors: { QZSRC1: Object.assign(new Error('x'), { code: 'TIMEOUT' }) } });
  await rejectsCode(translateBlocks([blk(1)], { translator: 'plamo', plamo: tt, targetLang: 'zh-TW', timeoutMs: 5000, settings }), 'TIMEOUT');
  await rejectsCode(translateBlocks([blk(1)], { translator: 'plamo', plamo: null, targetLang: 'zh-TW', timeoutMs: 5000, settings }), 'PLAMO_MISSING');
});

test('resultBlocks：只放畫上去的塊（{box, dir, src, dst}），照 id；合計字數超過上限的之後不放、算 over', () => {
  const blocks = [blk(1), blk(2), blk(3)];
  const items = [{ id: 1, dst: 'a' }, { id: 2, dst: 'b' }, { id: 3, dst: 'c' }];
  const r = resultBlocks(blocks, items, new Set([1, 3]));
  assert.deepEqual(r.blocks, [{ box: blocks[0].box, dir: 'v', src: 'QZSRC1', dst: 'a' }, { box: blocks[2].box, dir: 'v', src: 'QZSRC3', dst: 'c' }]);
  assert.equal(r.over, 0);
  const big = Array.from({ length: 25 }, (_, i) => blk(i + 1, { src: 'あ'.repeat(1000) }));
  const r2 = resultBlocks(big, big.map((b) => ({ id: b.id, dst: 'い'.repeat(1000) })), new Set(big.map((b) => b.id)));
  assert.equal(r2.blocks.length, 20);
  assert.equal(r2.over, 5);
});

test('parseCachedText：合法照收；寬高不同、route 不是 local、items 的 id 不在 blocks、重複、譯文空白或過長、blocks 不合 → null', () => {
  const data = { route: 'local', width: W, height: H, blocks: [blk(1), blk(2)], items: [[1, '譯']] };
  assert.deepEqual(parseCachedText(data, WH).items, [{ id: 1, dst: '譯' }]);
  for (const bad of [{ width: 5 }, { route: 'manga' }, { items: [[3, '譯']] }, { items: [[1, 'a'], [1, 'b']] }, { items: [[1, ' ']] },
    { items: [[1, 'x'.repeat(2001)]] }, { blocks: [blk(2)] }, { items: 'x' }, { items: [[1]] }]) {
    assert.equal(parseCachedText({ ...data, ...bad }, WH), null, JSON.stringify(bad).slice(0, 80));
  }
});

test('localContext：image.manga 開著且 mangaEngine＝local 才有；翻譯器不認得當 google；讀字器照 host；PLaMo 指紋只在 PLaMo', () => {
  const cfg = (image) => deepMerge(defaultConfig(), { image });
  const h = fakeHost({ reader: 'paddle' }).h;
  assert.equal(localContext(cfg({}), { mangaLocal: h }), null, '預設 claude');
  assert.equal(localContext(cfg({ mangaEngine: 'local', manga: false }), { mangaLocal: h }), null);
  const c = localContext(cfg({ mangaEngine: 'local' }), { mangaLocal: h });
  assert.equal(c.translator, 'google');
  assert.equal(c.reader, 'paddle');
  assert.equal(c.plamoFp, undefined);
  const s = cfg({ mangaEngine: 'local', mangaTranslator: 'plamo' });
  const p = localContext(s, { mangaLocal: h });
  assert.equal(p.translator, 'plamo');
  assert.equal(p.plamoFp, glossaryFingerprint(s));
  assert.equal(localContext(cfg({ mangaEngine: 'local', mangaTranslator: 'bing' }), {}).translator, 'google');
  assert.equal(localContext(cfg({ mangaEngine: 'local' }), {}).reader, 'manga-ocr', '沒有 host');
});

// ---------------------------------------------------------------------------
// 經 translateImage
// ---------------------------------------------------------------------------

test('本機路線走通：analyze → Google 翻譯 → render；回應只放畫上去的塊、有譯圖；寫文字與譯圖快取；紀錄 model=local route=manga；不呼叫 Claude、不自檢', async () => {
  const t = makeDeps();
  const v = await run(req(), t.deps);
  assert.equal(v.cached, false);
  assert.equal(v.result.width, W);
  assert.deepEqual(v.result.blocks.map((b) => b.dst), ['QZDST:QZSRC1', 'QZDST:QZSRC2', 'QZDST:QZSRC3']);
  assert.deepEqual(v.result.rendered, { mediaType: 'image/png', base64: SAMPLE_B64 });
  assert.equal(v.result.partial, undefined);
  assert.equal(t.host.calls.analyze.length, 1);
  assert.deepEqual(Object.keys(t.host.calls.analyze[0].payload).sort(), ['height', 'imageBase64', 'mediaType', 'width']);
  assert.equal(t.host.calls.render.length, 1);
  const rp = t.host.calls.render[0].payload;
  assert.equal(rp.targetLang, 'zh-TW');
  assert.equal(rp.blocks.length, 3);
  assert.deepEqual(rp.items, [{ id: 1, dst: 'QZDST:QZSRC1' }, { id: 2, dst: 'QZDST:QZSRC2' }, { id: 3, dst: 'QZDST:QZSRC3' }]);
  assert.equal(t.claude.calls.length, 0);
  assert.equal(t.detector.calls.length, 0);
  assert.equal(t.isolation.calls, 0, '本機路線不做 Claude 自檢');
  assert.ok(await has(t.deps.cache, localTextCacheKey(keyArgs())));
  assert.ok(await has(t.deps.cache, localRenderCacheKey(keyArgs())));
  const rows = t.deps.history.list();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].model, 'local');
  assert.equal(rows[0].route, 'manga');
  assert.equal(rows[0].ok, true);
  assert.ok(t.logs.some((l) => /圖片翻譯 task=image route=local model=local translator=google .*blocks=3 cached=false .*result=ok/.test(l)), t.logs.join('\n'));
  // 再來：譯圖快取命中，不叫 worker、不翻譯
  const v2 = await run(req(), t.deps);
  assert.equal(v2.cached, true);
  assert.deepEqual(v2.result.blocks, v.result.blocks);
  assert.equal(t.host.calls.analyze.length, 1);
  assert.equal(t.host.calls.render.length, 1);
  assert.equal(t.google.calls.length, 1);
});

test('本機模式完全不碰 Claude：有對話框、只有框外字、完全沒字、元件沒裝、維護中、worker 失敗、輸出不合、翻譯失敗——runClaude、自檢、Claude 版偵測與畫圖一次都不叫', async () => {
  const google = (code) => fakeGoogle({ error: Object.assign(new Error('x'), { code }) });
  const free = () => analyzeOk([freeBlk(1), freeBlk(2)], { why: 'no-bubble' });
  const none = () => analyzeOk([], { why: 'no-bubble' });
  const cases = [
    ['有對話框', {}, 3],
    ['只有框外字', { host: fakeHost({ analyze: free }) }, 2],
    ['完全沒字', { host: fakeHost({ analyze: none }) }, 0],
    ['元件沒裝', { host: fakeHost({ available: false }) }, 'IMAGE_RENDER_UNAVAILABLE'],
    ['維護中', { maintenance: () => true }, 'COMPONENT_MAINTENANCE'],
    ['worker 失敗', { host: fakeHost({ analyze: () => renderError('IMAGE_RENDER_FAILED', 'crashed') }) }, 'IMAGE_RENDER_FAILED'],
    ['worker 載不起模型', { host: fakeHost({ analyze: () => renderError('IMAGE_RENDER_UNAVAILABLE', 'load:detector') }) }, 'IMAGE_RENDER_UNAVAILABLE'],
    ['舊協定的輸出（manga:false）', { host: fakeHost({ analyze: () => ({ ok: true, version: LOCAL_VERSION, manga: false, why: 'no-bubble' }) }) }, 'IMAGE_RENDER_FAILED'],
    ['畫圖失敗', { host: fakeHost({ analyze: free, render: () => renderError('IMAGE_RENDER_FAILED', 'renderer') }) }, 'IMAGE_RENDER_FAILED'],
    ['Google 限流', { host: fakeHost({ analyze: free }), google: google('GOOGLE_RATE_LIMITED') }, 'GOOGLE_RATE_LIMITED'],
    ['PLaMo 沒裝', { settings: { image: { mangaTranslator: 'plamo' } }, plamo: fakePlamo({ errors: { QZSRC1: Object.assign(new Error('x'), { code: 'PLAMO_MISSING' }) } }) }, 'PLAMO_MISSING'],
  ];
  for (const oldRoute of [false, true]) {
    for (const [name, opts, want] of cases) {
      const label = `${name}${oldRoute ? '（有舊的「不是漫畫」紀錄）' : ''}`;
      const t = makeDeps({ ...opts, host: opts.host || fakeHost() });
      const c = noClaude();
      Object.assign(t.deps, c.over);
      if (oldRoute) await t.deps.cache.set(oldRouteKey(), { task: 'image-route', model: 'local', promptVersion: LOCAL_VERSION, data: { manga: false } });
      const before = t.host.calls.analyze.length;
      if (typeof want === 'number') {
        const v = await run(req(), t.deps);
        assert.equal(v.result.blocks.length, want, label);
        assert.equal(Boolean(v.result.rendered), want > 0, label);
        assert.equal(v.result.partial, undefined, label);
        assert.equal(t.host.calls.analyze.length, before + 1, `${label}：analyze 要被呼叫`);
      } else {
        await rejectsCode(run(req(), t.deps), want);
      }
      assert.deepEqual(c.calls, [], label);
      assert.equal(t.claude.calls.length + t.detector.calls.length, 0, label);
      const rows = t.deps.history.list();
      assert.deepEqual(rows.map((r) => [r.model, r.ok]), [['local', typeof want === 'number']], label);
    }
  }
});

test('文字快取命中 → 不 analyze、不翻譯、只畫圖；快取讀回來的 blocks 照同一套驗證', async () => {
  const t = makeDeps();
  await t.deps.cache.set(localTextCacheKey(keyArgs()), {
    task: 'image', model: 'local', promptVersion: LOCAL_VERSION, data: { route: 'local', width: W, height: H, blocks: [blk(1), blk(2)], items: [[2, '快取譯']] },
  });
  const v = await run(req(), t.deps);
  assert.deepEqual(v.result.blocks.map((b) => [b.src, b.dst]), [['QZSRC2', '快取譯']]);
  assert.equal(t.host.calls.analyze.length, 0);
  assert.equal(t.google.calls.length, 0);
  assert.equal(t.host.calls.render.length, 1);
  assert.equal(v.cached, true);
  // 壞掉的文字快取 → 當作沒有
  const b = makeDeps();
  await b.deps.cache.set(localTextCacheKey(keyArgs()), {
    task: 'image', model: 'local', promptVersion: LOCAL_VERSION, data: { route: 'local', width: W, height: H, blocks: [blk(2)], items: [[2, 'x']] },
  });
  await run(req(), b.deps);
  assert.equal(b.host.calls.analyze.length, 1);
});

test('完全沒字的圖：不翻譯、不叫 render；回 blocks=[]、rendered=null、不標 partial（腳本據此顯示「沒有需要翻譯的文字」）；記一筆成功；再來命中快取，不寫路線紀錄', async () => {
  const t = makeDeps({ host: fakeHost({ analyze: () => analyzeOk([], { why: 'no-bubble' }) }) });
  const v = await run(req(), t.deps);
  assert.deepEqual(v.result, { width: W, height: H, blocks: [], rendered: null });
  assert.equal(t.google.calls.length + t.host.calls.render.length, 0);
  assert.equal(await has(t.deps.cache, oldRouteKey()), false);
  const v2 = await run(req(), t.deps);
  assert.equal(v2.cached, true);
  assert.deepEqual(v2.result, v.result);
  assert.equal(t.host.calls.analyze.length, 1);
  assert.ok(t.logs.some((l) => /漫畫本機找字 .* result=ok why=no-bubble blocks=0 /.test(l)), t.logs.join('\n'));
});

test('失敗不退回 Claude：元件沒裝 → IMAGE_RENDER_UNAVAILABLE；worker 錯誤原樣；輸出不合 → IMAGE_RENDER_FAILED；紀錄一筆失敗；不寫快取', async () => {
  const u = makeDeps({ host: fakeHost({ available: false }) });
  const e = await rejectsCode(run(req(), u.deps), 'IMAGE_RENDER_UNAVAILABLE');
  assert.equal(e.detail, 'not-installed');
  assert.equal(u.claude.calls.length + u.detector.calls.length, 0);
  assert.equal(u.deps.history.list().length, 1);
  assert.equal(u.deps.history.list()[0].ok, false);
  const nohost = makeDeps();
  nohost.deps.mangaLocal = undefined;
  await rejectsCode(run(req(), nohost.deps), 'IMAGE_RENDER_UNAVAILABLE');
  for (const [analyze, code] of [
    [() => renderError('IMAGE_RENDER_FAILED', 'timeout'), 'IMAGE_RENDER_FAILED'],
    [() => renderError('IMAGE_TOO_LARGE', 'pixels'), 'IMAGE_TOO_LARGE'],
    [() => ({ ...analyzeOk(), version: 'old' }), 'IMAGE_RENDER_FAILED'],
  ]) {
    const t = makeDeps({ host: fakeHost({ analyze }) });
    await rejectsCode(run(req(), t.deps), code);
    assert.equal(t.claude.calls.length + t.detector.calls.length, 0);
    assert.equal(t.deps.history.list().length, 1);
    assert.equal(await has(t.deps.cache, localTextCacheKey(keyArgs())), false);
  }
  const r = makeDeps({ host: fakeHost({ render: () => renderError('IMAGE_RENDER_FAILED', 'renderer') }) });
  await rejectsCode(run(req(), r.deps), 'IMAGE_RENDER_FAILED');
  assert.equal(await has(r.deps.cache, localRenderCacheKey(keyArgs())), false);
  assert.ok(await has(r.deps.cache, localTextCacheKey(keyArgs())), '翻好的文字照寫（下次只重畫）');
  assert.equal(r.deps.history.list().length, 1);
});

test('翻譯：有塊沒翻 → 回應標 partial、兩把快取都不寫；Google 整批失敗 → 那個錯誤碼（GOOGLE_*）、不退回 Claude', async () => {
  const t = makeDeps({ google: fakeGoogle({ fail: new Set(['QZSRC2']) }) });
  const v = await run(req(), t.deps);
  assert.equal(v.result.partial, true);
  assert.deepEqual(v.result.blocks.map((b) => b.src), ['QZSRC1', 'QZSRC3']);
  assert.equal(await has(t.deps.cache, localTextCacheKey(keyArgs())), false);
  assert.equal(await has(t.deps.cache, localRenderCacheKey(keyArgs())), false);
  const g = makeDeps({ google: fakeGoogle({ error: Object.assign(new Error('x'), { code: 'GOOGLE_RATE_LIMITED' }) }) });
  const e = await rejectsCode(run(req(), g.deps), 'GOOGLE_RATE_LIMITED');
  assert.equal(e.status, 503);
  assert.equal(g.claude.calls.length, 0);
  assert.equal(g.host.calls.render.length, 0);
  // 每塊都沒翻成（Google 全回 null）→ 整件失敗、紀錄記失敗、不叫 render、不寫快取
  const n = makeDeps({ google: fakeGoogle({ fail: new Set(['QZSRC1', 'QZSRC2', 'QZSRC3']) }) });
  await rejectsCode(run(req(), n.deps), 'GOOGLE_BAD_RESPONSE');
  assert.equal(n.host.calls.render.length, 0);
  assert.deepEqual(n.deps.history.list().map((r) => [r.model, r.ok]), [['local', false]]);
  assert.equal(await has(n.deps.cache, localTextCacheKey(keyArgs())), false);
  assert.equal(await has(n.deps.cache, localRenderCacheKey(keyArgs())), false);
  // 一塊譯文等於原文、其餘 Google 都回 null（沒有一塊可畫）→ 同上：整件失敗、不 render、不寫快取、紀錄失敗
  const ns = makeDeps({ google: fakeGoogle({ same: new Set(['QZSRC1']), fail: new Set(['QZSRC2', 'QZSRC3']) }) });
  await rejectsCode(run(req(), ns.deps), 'GOOGLE_BAD_RESPONSE');
  assert.equal(ns.host.calls.render.length, 0);
  assert.deepEqual(ns.deps.history.list().map((r) => [r.model, r.ok]), [['local', false]]);
  assert.equal(await has(ns.deps.cache, localTextCacheKey(keyArgs())), false);
  assert.equal(await has(ns.deps.cache, localRenderCacheKey(keyArgs())), false);
  // PLaMo 每塊都非致命失敗 → 同上（代碼＝最後一個錯誤的對外代碼）
  const errs = Object.fromEntries([1, 2, 3].map((i) => [`QZSRC${i}`, Object.assign(new Error('x'), { code: 'PLAMO_INVALID' })]));
  const pn = makeDeps({ settings: { image: { mangaTranslator: 'plamo' } }, plamo: fakePlamo({ errors: errs }) });
  await rejectsCode(run(req(), pn.deps), 'PLAMO_INVALID');
  assert.equal(pn.host.calls.render.length, 0);
  assert.deepEqual(pn.deps.history.list().map((r) => [r.model, r.ok]), [['local', false]]);
});

test('畫不上去的塊（drawnIds 少了）→ 回應只放畫上去的、標 partial；譯圖快取照寫（記住 missed），再來命中仍 partial', async () => {
  const t = makeDeps({ host: fakeHost({ missed: [2] }) });
  const v = await run(req(), t.deps);
  assert.equal(v.result.partial, true);
  assert.deepEqual(v.result.blocks.map((b) => b.src), ['QZSRC1', 'QZSRC3']);
  assert.ok(await has(t.deps.cache, localRenderCacheKey(keyArgs())));
  const v2 = await run(req(), t.deps);
  assert.equal(v2.cached, true);
  assert.equal(v2.result.partial, true);
});

test('全部都不用畫（全是 skip、或譯文等於原文）→ 不叫 render、回應 blocks=[]、rendered=null、不標 partial，快取照寫', async () => {
  const t = makeDeps({ host: fakeHost({ analyze: () => analyzeOk([blk(1, { skip: 'sfx' }), blk(2, { skip: 'pageno' })]) }) });
  const v = await run(req(), t.deps);
  assert.deepEqual(v.result.blocks, []);
  assert.equal(v.result.rendered, null);
  assert.equal(v.result.partial, undefined);
  assert.equal(t.host.calls.render.length, 0);
  assert.equal(t.google.calls.length, 0);
  assert.ok(await has(t.deps.cache, localRenderCacheKey(keyArgs())));
  const v2 = await run(req(), t.deps);
  assert.equal(v2.cached, true);
  assert.deepEqual(v2.result.blocks, []);
});

test('退 CPU（degraded）或實際讀字器和要求的不同 → 這次照回結果、不寫快取', async () => {
  const d = makeDeps({ host: fakeHost({ analyze: () => analyzeOk(undefined, { degraded: true, device: 'cpu' }) }) });
  const v = await run(req(), d.deps);
  assert.equal(v.result.blocks.length, 3);
  assert.equal(await has(d.deps.cache, localTextCacheKey(keyArgs())), false);
  assert.equal(await has(d.deps.cache, localRenderCacheKey(keyArgs())), false);
  const r = makeDeps({ host: fakeHost({ reader: 'paddle' }) });   // 要求 paddle、worker 回 manga-ocr
  await run(req(), r.deps);
  assert.equal(await has(r.deps.cache, localTextCacheKey(keyArgs({ reader: 'paddle' }))), false);
  assert.equal(await has(r.deps.cache, localRenderCacheKey(keyArgs({ reader: 'paddle' }))), false);
  const rd = makeDeps({ host: fakeHost({ render: (p) => ({ ok: true, mediaType: 'image/png', base64: SAMPLE_B64, drawnIds: p.items.map((i) => i.id), degraded: true, device: 'cpu' }) }) });
  await run(req(), rd.deps);
  assert.equal(await has(rd.deps.cache, localRenderCacheKey(keyArgs())), false);
});

test('PLaMo：翻譯器選 plamo → 用 PLaMo 逐塊翻、鍵帶指紋；致命錯誤 → 那個代碼（PLAMO_*），不退回 Claude', async () => {
  const t = makeDeps({ settings: { image: { mangaTranslator: 'plamo' } } });
  const v = await run(req(), t.deps);
  assert.deepEqual(v.result.blocks.map((b) => b.dst), ['QZPL:QZSRC1', 'QZPL:QZSRC2', 'QZPL:QZSRC3']);
  assert.equal(t.google.calls.length, 0);
  assert.ok(await has(t.deps.cache, localRenderCacheKey(keyArgs({ translator: 'plamo', plamo: glossaryFingerprint(t.cfg) }))));
  const f = makeDeps({ settings: { image: { mangaTranslator: 'plamo' } }, plamo: fakePlamo({ errors: { QZSRC1: Object.assign(new Error('x'), { code: 'PLAMO_MISSING' }) } }) });
  const e = await rejectsCode(run(req(), f.deps), 'PLAMO_MISSING');
  assert.equal(e.status, 503);
  assert.equal(f.claude.calls.length, 0);
});

test('取消：analyze 中取消（最後一位）→ CANCELLED、worker 那件收到中止；兩位共用時取消一位，另一位照常完成', async () => {
  const host = fakeHost({ hold: 'analyze' });
  const t = makeDeps({ host });
  const job = translateImage(req(), t.deps);
  await until(() => host.calls.analyze.length === 1, 'analyze 送出');
  assert.equal(job.cancel(), true);
  await rejectsCode(job.promise, 'CANCELLED');
  assert.equal(host.calls.analyze[0].opts.signal.aborted, true);
  assert.equal(t.deps.history.list().length, 0, '取消不記紀錄');
  // 共用：同內容、不同 pageOrigin → 兩份 entry 共用一份本機工作
  const h2 = fakeHost({ hold: 'analyze' });
  const s = makeDeps({ host: h2 });
  const a = translateImage(req(), s.deps);
  const b = translateImage(req({ pageOrigin: 'https://other.example/' }), s.deps);
  await until(() => h2.calls.analyze.length === 1, 'analyze 送出');
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(a.cancel(), true);
  await rejectsCode(a.promise, 'CANCELLED');
  h2.open();
  const v = await b.promise;
  assert.equal(v.result.blocks.length, 3);
  assert.equal(h2.calls.analyze.length, 1);
  assert.equal(s.deps.history.list().length, 1);
});

test('維護鎖 → COMPONENT_MAINTENANCE（不叫 worker、不退回 Claude）；關機 → SHUTTING_DOWN', async () => {
  const m = makeDeps({ maintenance: () => true });
  await rejectsCode(run(req(), m.deps), 'COMPONENT_MAINTENANCE');
  assert.equal(m.host.calls.analyze.length, 0);
  assert.equal(m.claude.calls.length, 0);
  const host = fakeHost({ hold: 'analyze' });
  const c = makeDeps({ host });
  const p = run(req(), c.deps);
  const r = rejectsCode(p, 'SHUTTING_DOWN');
  await until(() => host.calls.analyze.length === 1, 'analyze 送出');
  c.ctl.abort();
  await r;
});

test('mangaEngine＝claude（預設）或 image.manga 關著 → 完全不碰本機 host', async () => {
  const host = fakeHost();
  const t = makeDeps({ host, settings: { image: { mangaEngine: 'claude' } } });
  await run(req(), t.deps);
  assert.equal(host.calls.analyze.length, 0);
  assert.equal(t.detector.calls.length, 1);
  const off = makeDeps({ host, settings: { image: { manga: false } } });
  await run(req(), off.deps);
  assert.equal(host.calls.analyze.length, 0);
});

test('同工作的鍵含翻譯器：設定從 Google 改成 PLaMo 之後，同一張圖的請求不接上 Google 那份進行中的工作', async () => {
  const host = fakeHost({ hold: 'analyze' });
  const t = makeDeps({ host });
  const a = translateImage(req(), t.deps);
  await until(() => host.calls.analyze.length === 1, 'analyze 送出');
  t.cfg.image.mangaTranslator = 'plamo';
  const b = translateImage(req(), t.deps);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(host.calls.analyze.length, 1, '名額（state.render）一次一件：第二份等第一份放掉才 analyze');
  host.open();
  const [va, vb] = await Promise.all([a.promise, b.promise]);
  assert.equal(host.calls.analyze.length, 2, '另開一份（沒有接上 Google 那份）');
  assert.equal(va.result.blocks[0].dst, 'QZDST:QZSRC1');
  assert.equal(vb.result.blocks[0].dst, 'QZPL:QZSRC1');
});

test('log 不外漏：所有測試的 log 都不含原文、譯文與頁面路徑', () => {
  for (const logs of allLogs) {
    for (const l of logs) assert.ok(!/QZSRC|QZDST|QZPL|QZPAGE|快取譯/.test(l), l);
  }
});
