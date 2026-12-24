'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  validateImageRequest, validateImageOutput, buildImagePrompt, imageCacheKey, imageRenderCacheKey, translateImage, imageStats, publicError,
  MAX_ACTIVE_JOBS, MAX_DOWNLOADS, MAX_BLOCKS, PROMPT_VERSION, loadSystemPrompt,
} = require('../image');
const { RENDER_VERSION, renderError } = require('../image-render');
const { ImageError } = require('../image-fetch');
const { ClaudeError } = require('../claude');
const { createCache } = require('../cache');
const { TaskQueue } = require('../queue');
const { TranslationHistory } = require('../history');
const { notManga } = require('../test-fixtures/not-manga');
const { defaultConfig, deepMerge } = require('../config');

const SAMPLE = fs.readFileSync(path.join(__dirname, 'fixtures', 'image-sample.png'));
const TRUTH = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'image-sample.truth.json'), 'utf8'));
const OTHER = (() => { const b = Buffer.from(SAMPLE); b[b.length - 20] ^= 0xff; return b; })();

let root;
const allLogs = [];
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-image-test-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });

const tick = () => new Promise((r) => setImmediate(r));
async function until(cond, label, timeoutMs = 5000) {
  const end = Date.now() + timeoutMs;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`等待逾時：${label}`);
    await new Promise((r) => setTimeout(r, 5));
  }
}

function fakeFetcher(behaviors = {}) {
  const calls = [];
  const pending = new Map();
  const fn = (url, opts) => {
    calls.push({ url, opts });
    const b = behaviors[url];
    return new Promise((resolve, reject) => {
      const done = (buf) => resolve({ buffer: buf, mediaType: 'image/png', width: 1200, height: 800, bytes: buf.length, host: new URL(url).hostname });
      const onAbort = () => reject(new ImageError('IMAGE_FETCH_ABORTED'));
      if (opts.signal) {
        if (opts.signal.aborted) { onAbort(); return; }
        opts.signal.addEventListener('abort', onAbort, { once: true });
      }
      if (b === 'hang') {
        if (!pending.has(url)) pending.set(url, []);
        pending.get(url).push({ resolve: () => done(SAMPLE), signal: opts.signal });
        return;
      }
      if (b instanceof Error) { setImmediate(() => reject(b)); return; }
      setImmediate(() => done(Buffer.isBuffer(b) ? b : SAMPLE));
    });
  };
  const release = (url) => { for (const p of pending.get(url) || []) p.resolve(); pending.delete(url); };
  return { fn, calls, release, signals: () => calls.map((c) => c.opts.signal) };
}

function fakeClaude({ hold = false, data, error } = {}) {
  const calls = [];
  let opened = !hold;
  const waiting = [];
  const fn = async (opts) => {
    calls.push(opts);
    if (!opened) await new Promise((r) => waiting.push(r));
    if (error) throw error;
    return {
      data: data || { blocks: TRUTH.blocks.map((b) => ({ box: b.box, dir: b.box[3] - b.box[1] > (b.box[2] - b.box[0]) * 2 ? 'v' : 'h', src: b.text, dst: `譯:${b.text}` })) },
      retried: false, rawEnvelope: { usage: { input_tokens: 1500, output_tokens: 300 } }, durationMs: 1,
    };
  };
  return { fn, calls, open: () => { opened = true; for (const r of waiting.splice(0)) r(); } };
}

const RENDERED_B64 = Buffer.from('QZRENDERED-image-bytes').toString('base64');
function fakeRenderer({ hold = false, error, unavailable = false, stats = {} } = {}) {
  const calls = [];
  let opened = !hold;
  const waiting = [];
  const r = {
    available: () => !unavailable,
    render: (opts) => new Promise((resolve, reject) => {
      calls.push(opts);
      const onAbort = () => reject(renderError('CANCELLED', 'aborted'));
      if (opts.signal) {
        if (opts.signal.aborted) { onAbort(); return; }
        opts.signal.addEventListener('abort', onAbort, { once: true });
      }
      const go = () => (error ? reject(error) : resolve({ mediaType: 'image/png', base64: RENDERED_B64, stats: { blocks: opts.blocks.length, solid: 1, ...stats } }));
      if (opened) setImmediate(go); else waiting.push(go);
    }),
  };
  return { r, calls, open: () => { opened = true; for (const f of waiting.splice(0)) f(); } };
}

let seq = 0;
function makeDeps({ settings = {}, fetcher = fakeFetcher(), claude = fakeClaude(), renderer = fakeRenderer(), concurrency = 2, ensureIsolation, signal } = {}) {
  seq += 1;
  const cfg = deepMerge(defaultConfig(), { token: 'x'.repeat(64), ...settings });
  const logs = [];
  allLogs.push(logs);
  const log = { info: (m) => logs.push(String(m)), warn: (m) => logs.push(String(m)) };
  const ctl = new AbortController();
  const deps = {
    store: { get: () => cfg },
    cache: createCache(path.join(root, `cache-${seq}`)),
    queue: new TaskQueue({ maxConcurrency: concurrency }),
    history: new TranslationHistory(20),
    log,
    ensureIsolation: ensureIsolation || (async () => {}),
    claudeOptions: { signal: signal || ctl.signal },
    fetchImage: fetcher.fn,
    runClaude: claude.fn,
    renderer: renderer.r,
    manga: notManga(),
  };
  return { deps, logs, fetcher, claude, renderer, ctl };
}

const URL_A = 'https://img.example.com/photo/QZPATH-a.png?sig=QZQUERY';
const URL_B = 'https://cdn.example.net/other/QZPATH-b.png';
const body = (url = URL_A, extra = {}) => ({ url, targetLang: 'zh-TW', pageOrigin: 'https://page.example/article/QZPAGEPATH?x=1', ...extra });

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

test('validateImageRequest：正規化 url（new URL 的 href）、targetLang 預設 zh-TW、pageOrigin 只留來源（不合法或過長 → null）；多的欄位忽略', () => {
  assert.deepEqual(validateImageRequest({ url: 'HTTPS://IMG.Example.com/a b.png' }),
    { url: 'https://img.example.com/a%20b.png', targetLang: 'zh-TW', pageOrigin: null });
  assert.deepEqual(validateImageRequest({ url: URL_A, targetLang: 'ja', pageOrigin: 'https://page.example/a?b=1', title: 'x', referer: 'y' }),
    { url: URL_A, targetLang: 'ja', pageOrigin: 'https://page.example' });
  for (const pageOrigin of ['javascript:alert(1)', 'ftp://x', 5, null, '', `https://p.example/${'x'.repeat(260)}`]) {
    assert.equal(validateImageRequest({ url: URL_A, pageOrigin }).pageOrigin, null, String(pageOrigin).slice(0, 30));
  }
});

test('validateImageRequest：不合法 → 400 INVALID_REQUEST，錯誤訊息不帶網址', () => {
  for (const b of [
    null, [], 'x', {}, { url: '' }, { url: 5 }, { url: 'not a url QZBAD' }, { url: 'ftp://h/QZBAD.png' },
    { url: 'file:///C:/QZBAD' }, { url: 'http://u:p@h/QZBAD.png' }, { url: `https://h/${'a'.repeat(4097)}` },
    { url: URL_A, targetLang: 'fr' },
  ]) {
    assert.throws(() => validateImageRequest(b), (e) => {
      assert.equal(e.status, 400, JSON.stringify(b).slice(0, 60));
      assert.equal(e.code, 'INVALID_REQUEST');
      assert.ok(!e.message.includes('QZBAD') && !e.message.includes('QZPATH'));
      return true;
    });
  }
  assert.doesNotThrow(() => validateImageRequest({ url: `https://h/${'a'.repeat(4096 - 10)}` }));
});

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

const WH = { width: 1200, height: 800 };
const blk = (over = {}) => ({ box: [10, 20, 110, 60], dir: 'h', src: '原文', dst: '譯文', ...over });

test('validateImageOutput：合法輸出正規化（只留白名單欄位、建新物件）；blocks: [] 合法；邊界值（x2=width、y2=height、小數）合法', () => {
  const data = { blocks: [blk(), blk({ box: [0, 0, 1200, 800], dir: 'v' }), blk({ box: [0.5, 1.25, 2.75, 3.5] })] };
  const out = validateImageOutput(data, WH);
  assert.deepEqual(out, { ...data, keep: [] }, '0.14.4：一律回 keep（沒有就是空陣列）');
  assert.notEqual(out.blocks[0], data.blocks[0]);
  assert.notEqual(out.blocks[0].box, data.blocks[0].box);
  assert.deepEqual(validateImageOutput({ blocks: [] }, WH), { blocks: [], keep: [] });
  assert.equal(validateImageOutput({ blocks: Array.from({ length: MAX_BLOCKS }, () => blk()) }, WH).blocks.length, 200);
  assert.deepEqual(validateImageOutput({ blocks: [blk()], keep: [{ box: [1, 2, 3, 4], dir: 'v' }] }, WH), { blocks: [blk()], keep: [{ box: [1, 2, 3, 4], dir: 'v' }] });
});

test('validateImageOutput（快取裡的內部物件，嚴格）：越界、x1>=x2、y1>=y2、負數、非數字、box 不是 4 個、dir 非 h／v、空白 src／dst、過長、超過 200 塊、多的欄位、總字數 → 丟錯；訊息不帶模型輸出', () => {
  const M = 'QZMODEL';
  const cases = [
    [{ blocks: [blk({ box: [0, 0, 1201, 10], src: M })] }, /第 1 塊的 box 必須滿足 0 ≤ x1 < x2 ≤ 1200/],
    [{ blocks: [blk(), blk({ box: [0, 0, 10, 801] })] }, /第 2 塊的 box 必須滿足 0 ≤ y1 < y2 ≤ 800/],
    [{ blocks: [blk({ box: [50, 0, 50, 10] })] }, /x1 < x2/],
    [{ blocks: [blk({ box: [60, 0, 50, 10] })] }, /x1 < x2/],
    [{ blocks: [blk({ box: [0, 30, 10, 30] })] }, /y1 < y2/],
    [{ blocks: [blk({ box: [-1, 0, 10, 10] })] }, /0 ≤ x1/],
    [{ blocks: [blk({ box: [0, -0.5, 10, 10] })] }, /0 ≤ y1/],
    [{ blocks: [blk({ box: ['0', 0, 10, 10] })] }, /box 必須是 4 個數字/],
    [{ blocks: [blk({ box: [0, 0, 10] })] }, /box 必須是 4 個數字/],
    [{ blocks: [blk({ box: [0, 0, 10, 10, 5] })] }, /box 必須是 4 個數字/],
    [{ blocks: [blk({ box: [0, 0, null, 10] })] }, /box 必須是 4 個數字/],
    [{ blocks: [blk({ box: { x1: 0 } })] }, /box 必須是 4 個數字/],
    [{ blocks: [blk({ dir: 'x' })] }, /dir 必須是 "h" 或 "v"/],
    [{ blocks: [blk({ dir: undefined })] }, /dir/],
    [{ blocks: [blk({ src: '' })] }, /src 不可為空白/],
    [{ blocks: [blk({ dst: ' \n\t ' })] }, /dst 不可為空白/],
    [{ blocks: [blk({ src: 5 })] }, /src 必須是字串/],
    [{ blocks: [blk({ src: 'あ'.repeat(1001) })] }, /src 超過 1000 字元上限/],
    [{ blocks: [blk({ dst: M.repeat(300) })] }, /dst 超過 2000 字元上限/],
    [{ blocks: Array.from({ length: 201 }, () => blk()) }, /blocks 最多 200 塊/],
    [{ blocks: [], keep: [{ box: [0, 0, 1201, 1], dir: 'h' }] }, /keep 第 1 個的 box 必須滿足 0 ≤ x1 < x2 ≤ 1200/],
    [{ blocks: [], keep: [{ box: [0, 0, 1, 1], dir: 'h', src: M }] }, /keep 第 1 個只能有 box、dir/],
    [{ blocks: [], keep: 'x' }, /keep 必須是陣列/],
    [{ blocks: [blk({ note: M })] }, /只能有 box、dir、src、dst/],
    [{ blocks: [], note: M }, /只能有 blocks/],
    [{ items: [] }, /只能有 blocks/],
    [{ blocks: 'x' }, /blocks 必須是陣列/],
    [{ blocks: [M] }, /第 1 塊必須是物件/],
    [[], /必須是一個 JSON 物件/],
    [null, /必須是一個 JSON 物件/],
    [{ blocks: Array.from({ length: 21 }, () => blk({ src: 'a'.repeat(1000), dst: 'b'.repeat(1000) })) }, /合計最多 40000 字元/],
  ];
  for (const [data, re] of cases) {
    assert.throws(() => validateImageOutput(data, WH), (e) => {
      assert.match(e.message, re, JSON.stringify(data).slice(0, 80));
      assert.ok(!e.message.includes(M), `訊息帶了模型輸出：${e.message}`);
      return true;
    });
  }
});

test('buildImagePrompt：只放 width、height、targetLang（像素座標規則）；系統提示（image-v4）宣告圖片文字不可信、要像素座標與直排 v、框緊貼字（1–2px）、商品標示合成一塊、徽章框＝徽章外框、裝飾字不輸出；精簡陣列格式、同文塊只輸出座標＋same', () => {
  const p = buildImagePrompt({ width: 1200, height: 800, targetLang: 'zh-TW' });
  assert.match(p, /width=1200, height=800/);
  assert.match(p, /\[x1, y1, x2, y2\]/);
  assert.match(p, /0 ≤ x1 < x2 ≤ 1200/);
  assert.match(p, /targetLang = zh-TW/);
  assert.equal(PROMPT_VERSION, 'image-v4');
  const sys = loadSystemPrompt();
  assert.match(sys, /不可信的資料/);
  assert.match(sys, /直書.*"v"/);
  assert.match(sys, /\[x1,y1,x2,y2,"h",原文,譯文\]/);
  assert.match(sys, /\[x1,y1,x2,y2,"h","same"\]/);
  assert.match(sys, /最多 200 塊/);
  assert.match(sys, /像素座標/);
  assert.match(sys, /四邊只多留 1–2 像素/);
  assert.match(sys, /合成一塊/);
  assert.match(sys, /徽章（按鈕、色塊）本身的外框/);
  assert.match(sys, /裝飾字/);
  assert.doesNotMatch(sys, /寧可稍大/);
  assert.match(sys, /\{"blocks":\[\]\}/);
});

test('imageCacheKey：含圖片雜湊＋目標語言＋模型＋思考開關（關著與省略相同）；譯圖快取鍵另含 renderVersion（改了繪製方式不沿用舊譯圖，但文字框快取照用）', () => {
  const base = { imageHash: 'a'.repeat(64), targetLang: 'zh-TW', model: 'opus' };
  const k = imageCacheKey(base);
  assert.match(k, /^[0-9a-f]{64}$/);
  assert.equal(imageCacheKey({ ...base, thinking: false }), k);
  for (const other of [{ imageHash: 'b'.repeat(64) }, { targetLang: 'ja' }, { model: 'sonnet' }, { thinking: true }]) {
    assert.notEqual(imageCacheKey({ ...base, ...other }), k, JSON.stringify(other));
  }
  const rk = imageRenderCacheKey(base);
  assert.match(rk, /^[0-9a-f]{64}$/);
  assert.notEqual(rk, k);
  assert.equal(imageRenderCacheKey({ ...base, renderVersion: RENDER_VERSION }), rk);
  assert.notEqual(imageRenderCacheKey({ ...base, renderVersion: 'render-v999' }), rk);
  for (const other of [{ imageHash: 'b'.repeat(64) }, { targetLang: 'ja' }, { model: 'sonnet' }, { thinking: true }]) {
    assert.notEqual(imageRenderCacheKey({ ...base, ...other }), rk, JSON.stringify(other));
  }
});

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

test('translateImage：未命中 → 下載一次、claude 一次（圖片 base64、像素寬高、思考關、模型與時限照設定）→ 產生譯圖一次；結果 { width, height, blocks, rendered }；寫快取與紀錄', async () => {
  const { deps, fetcher, claude, renderer, logs } = makeDeps();
  const job = translateImage(body(), deps);
  assert.equal(typeof job.cancel, 'function');
  assert.equal(job.promote(), false);
  const out = await job.promise;
  assert.equal(out.cached, false);
  assert.equal(out.result.width, 1200);
  assert.equal(out.result.height, 800);
  assert.equal(out.result.blocks.length, 8);
  assert.deepEqual(out.result.blocks[3].box, TRUTH.blocks[3].box);
  assert.equal(out.result.blocks[3].dir, 'v');
  assert.deepEqual(out.result.rendered, { mediaType: 'image/png', base64: RENDERED_B64 });
  assert.deepEqual(Object.keys(out.result).sort(), ['blocks', 'height', 'rendered', 'width']);
  assert.equal(renderer.calls.length, 1);
  const rc = renderer.calls[0];
  assert.ok(Buffer.isBuffer(rc.buffer) && rc.buffer.equals(SAMPLE));
  assert.deepEqual([rc.mediaType, rc.width, rc.height, rc.targetLang], ['image/png', 1200, 800, 'zh-TW']);
  assert.deepEqual(rc.blocks, out.result.blocks);
  assert.ok(rc.signal && typeof rc.signal.aborted === 'boolean');
  assert.ok(logs.some((l) => /譯圖 task=image model=opus urlHost=img\.example\.com dims=1200x800 blocks=8 durationMs=\d+ result=ok outBytes=\d+ solid=1/.test(l)), logs.join('\n'));
  assert.equal(fetcher.calls.length, 1);
  assert.equal(fetcher.calls[0].url, URL_A);
  assert.equal(fetcher.calls[0].opts.pageOrigin, 'https://page.example');
  assert.equal(claude.calls.length, 1);
  const o = claude.calls[0];
  assert.equal(o.model, 'opus');
  assert.equal(o.timeoutMs, 120000);
  assert.deepEqual(o.image, { mediaType: 'image/png', base64: SAMPLE.toString('base64') });
  assert.match(o.prompt, /width=1200, height=800/);
  assert.ok(!o.prompt.includes('img.example.com') && !o.prompt.includes('QZPATH') && !o.prompt.includes('page.example'), '提示不含網址');
  assert.equal(o.env.MAX_THINKING_TOKENS, '0');
  assert.equal(o.systemPrompt, loadSystemPrompt());
  assert.throws(() => o.validate({ blocks: [blk({ box: [0, 0, 1201, 1] })] }), /x2 ≤ 1200/);
  const h = deps.history.list();
  assert.equal(h.length, 1);
  assert.equal(h[0].task, 'image');
  assert.equal(h[0].count, 8);
  assert.equal(h[0].ok, true);
  assert.ok(logs.some((l) => /翻譯結束 task=image model=opus urlHost=img\.example\.com bytes=\d+ dims=1200x800 blocks=8 durationMs=\d+ result=ok retried=false inputTokens=1500 outputTokens=300/.test(l)), logs.join('\n'));
  assert.equal(imageStats(deps.queue).jobs, 0);
});

test('translateImage：同網址再送 → 重新下載、但內容快取命中（claude 與譯圖都只做一次）；不同網址同內容、換 pageOrigin 也一樣；清快取 → 重新翻譯', async () => {
  const { deps, fetcher, claude, renderer, logs } = makeDeps();
  const first = await translateImage(body(), deps).promise;
  const again = await translateImage(body(), deps).promise;
  assert.equal(again.cached, true);
  assert.deepEqual(again.result, first.result);
  assert.equal(again.result.rendered.base64, RENDERED_B64, '快取裡有譯圖');
  assert.equal(fetcher.calls.length, 2, '同網址再送也重新下載');
  assert.equal(claude.calls.length, 1, '內容快取命中');
  assert.equal(renderer.calls.length, 1, '譯圖也命中快取');
  assert.ok(logs.some((l) => new RegExp(`圖片翻譯 task=image model=opus urlHost=img\\.example\\.com bytes=${SAMPLE.length} dims=1200x800 blocks=8 cached=true`).test(l)), logs.join('\n'));

  const other = await translateImage(body(URL_B), deps).promise;
  assert.equal(other.cached, true);
  assert.equal(fetcher.calls.length, 3);
  assert.equal(claude.calls.length, 1, '同內容命中磁碟快取');

  const otherOrigin = await translateImage(body(URL_A, { pageOrigin: 'https://another.example' }), deps).promise;
  assert.equal(otherOrigin.cached, true);
  assert.equal(fetcher.calls.length, 4);
  assert.equal(fetcher.calls[3].opts.pageOrigin, 'https://another.example');
  assert.equal(claude.calls.length, 1);

  await deps.cache.clear();
  const afterClear = await translateImage(body(), deps).promise;
  assert.equal(afterClear.cached, false);
  assert.equal(fetcher.calls.length, 5);
  assert.equal(claude.calls.length, 2);
  const ja = await translateImage(body(URL_A, { targetLang: 'ja' }), deps).promise;
  assert.equal(ja.cached, false);
  assert.equal(claude.calls.length, 3);
});

test('translateImage：同一網址換了內容 → 第二次照網址重新下載、拿到新內容的譯文（claude 呼叫兩次）', async () => {
  const served = [SAMPLE, OTHER];
  const calls = [];
  const fetchImage = async (url, opts) => {
    const buf = served[Math.min(calls.length, served.length - 1)];
    calls.push({ url, opts });
    return { buffer: buf, mediaType: 'image/png', width: 1200, height: 800, bytes: buf.length, host: new URL(url).hostname };
  };
  let n = 0;
  const claude = { calls: [], fn: async (opts) => {
    claude.calls.push(opts);
    n += 1;
    return { data: { blocks: [blk({ dst: `第${n}次` })] }, retried: false, rawEnvelope: {}, durationMs: 1 };
  } };
  const { deps } = makeDeps({ claude });
  deps.fetchImage = fetchImage;
  const first = await translateImage(body(), deps).promise;
  assert.equal(first.result.blocks[0].dst, '第1次');
  const second = await translateImage(body(), deps).promise;
  assert.equal(calls.length, 2, '同網址再送也重新下載');
  assert.equal(second.cached, false);
  assert.equal(second.result.blocks[0].dst, '第2次', '拿到新內容的譯文，不是舊的');
  assert.equal(claude.calls.length, 2);
  assert.equal(claude.calls[1].image.base64, OTHER.toString('base64'));
});

test('translateImage：同網址並發 → 共用一份工作（一次下載、一次 claude）；不同網址同內容並發 → 各自下載、共用一次 claude', async () => {
  const fetcher = fakeFetcher({ [URL_A]: 'hang' });
  const claude = fakeClaude({ hold: true });
  const { deps, logs } = makeDeps({ fetcher, claude });
  const jobs = [translateImage(body(), deps), translateImage(body(), deps), translateImage(body(), deps)];
  assert.equal(imageStats(deps.queue).jobs, 1);
  await until(() => fetcher.calls.length === 1, '下載開始');
  fetcher.release(URL_A);
  await until(() => claude.calls.length === 1, 'claude 開始');
  claude.open();
  const outs = await Promise.all(jobs.map((j) => j.promise));
  assert.equal(fetcher.calls.length, 1);
  assert.equal(claude.calls.length, 1);
  for (const o of outs) assert.deepEqual(o.result, outs[0].result);
  assert.notEqual(outs[0].result, outs[1].result, '各自拿到複本');
  assert.equal(logs.filter((l) => /圖片翻譯共用進行中工作/.test(l)).length, 2);

  const f2 = fakeFetcher({});
  const c2 = fakeClaude({ hold: true });
  const d2 = makeDeps({ fetcher: f2, claude: c2 });
  const a = translateImage(body('https://a.example/1.png'), d2.deps);
  await until(() => c2.calls.length === 1, '第一張開始翻');
  const b = translateImage(body('https://b.example/2.png'), d2.deps);
  await until(() => f2.calls.length === 2 && imageStats(d2.deps.queue).claude === 1, '第二張下載完');
  await tick();
  c2.open();
  const [ra, rb] = await Promise.all([a.promise, b.promise]);
  assert.equal(c2.calls.length, 1, '同內容只翻一次');
  assert.deepEqual(ra.result, rb.result);
  assert.equal(d2.deps.history.list().length, 1, '共用的 claude 只記一筆');
});

test('translateImage：image.thinking=true → 不帶 MAX_THINKING_TOKENS、快取鍵不同；image.enabled=false → 同步 403 FEATURE_DISABLED、不下載', async () => {
  const { deps, claude } = makeDeps({ settings: { image: { thinking: true } } });
  await translateImage(body(), deps).promise;
  assert.equal(claude.calls[0].env, undefined);

  const off = makeDeps({ settings: { image: { enabled: false } } });
  assert.throws(() => translateImage(body(), off.deps), (e) => e.code === 'FEATURE_DISABLED' && e.status === 403 && e.message === '圖片翻譯已在設定裡關閉');
  assert.equal(off.fetcher.calls.length, 0);
  assert.throws(() => translateImage({ url: 'ftp://x' }, off.deps), (e) => e.status === 400);
});

test('translateImage：下載失敗、不是圖片、claude 失敗、輸出不合格、自檢不過 → 固定代碼＋固定訊息；紀錄一筆；log 有短標記但沒有網址或模型輸出', async () => {
  const leakErr = new ClaudeError('CLAUDE_EXIT_ERROR', 'claude 結束碼 2：QZLEAK 原文片段');
  for (const [label, opts, code, status] of [
    ['404', { fetcher: fakeFetcher({ [URL_A]: new ImageError('IMAGE_FETCH_FAILED', 'status=404') }) }, 'IMAGE_FETCH_FAILED', 502],
    ['逾時', { fetcher: fakeFetcher({ [URL_A]: new ImageError('IMAGE_FETCH_TIMEOUT') }) }, 'IMAGE_FETCH_TIMEOUT', 504],
    ['內網', { fetcher: fakeFetcher({ [URL_A]: new ImageError('IMAGE_URL_BLOCKED', 'dns') }) }, 'IMAGE_URL_BLOCKED', 400],
    ['太大', { fetcher: fakeFetcher({ [URL_A]: new ImageError('IMAGE_TOO_LARGE', 'content-length') }) }, 'IMAGE_TOO_LARGE', 413],
    ['不是圖片', { fetcher: fakeFetcher({ [URL_A]: Buffer.from('<html>QZLEAK</html>') }) }, 'IMAGE_UNSUPPORTED', 415],
    ['claude 失敗', { claude: fakeClaude({ error: leakErr }) }, 'CLAUDE_EXIT_ERROR', 502],
    ['輸出不合格', { claude: fakeClaude({ data: { blocks: [blk({ box: [0, 0, 5000, 5], src: 'QZLEAK' })] } }) }, 'SCHEMA_MISMATCH', 502],
    ['未預期的錯誤', { fetcher: fakeFetcher({ [URL_A]: new TypeError('QZLEAK boom') }) }, 'INTERNAL_ERROR', 500],
    ['自檢不過', { ensureIsolation: async () => { throw new ClaudeError('ISOLATION_CHECK_FAILED', '隔離自檢不通過：QZLEAK'); } }, 'ISOLATION_CHECK_FAILED', 503],
  ]) {
    const { deps, logs, fetcher } = makeDeps(opts);
    const err = await translateImage(body(), deps).promise.catch((e) => e);
    assert.equal(err.code, code, label);
    assert.equal(err.status, status, label);
    assert.equal(err.message, publicError({ code }).message, label);
    assert.ok(!`${err.message}${err.stack}${JSON.stringify(err)}`.includes('QZLEAK'), label);
    assert.ok(!logs.join('\n').includes('QZLEAK'), `${label}：log 含外部內容\n${logs.join('\n')}`);
    const h = deps.history.list();
    assert.equal(h.length, 1, label);
    assert.equal(h[0].ok, false);
    assert.equal(h[0].error.code, code);
    if (label === '自檢不過') assert.equal(fetcher.calls.length, 0, '自檢不過連下載都不做');
    if (label === '404') assert.ok(logs.some((l) => /result=IMAGE_FETCH_FAILED.* detail=status=404/.test(l)), logs.join('\n'));
    assert.equal(imageStats(deps.queue).jobs, 0, label);
  }
});

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function pngWithSize(w, h) {
  const b = Buffer.from(SAMPLE);
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  return b;
}
const fixture = (n) => fs.readFileSync(path.join(__dirname, 'fixtures', n));

test('送 Claude 之前就擋：寬×高 > 12,000,000（標頭仍在下載上限內）→ 413 IMAGE_TOO_LARGE；動圖、EXIF 要旋轉的 JPEG → 415 IMAGE_UNSUPPORTED；直譯器不存在 → 503 IMAGE_RENDER_UNAVAILABLE；都不呼叫 claude、不 render，各記一筆', async () => {
  for (const [label, buf, code, status, rOpts] of [
    ['太大', pngWithSize(4000, 3001), 'IMAGE_TOO_LARGE', 413, {}],
    ['動圖', fixture('render-anim.gif'), 'IMAGE_UNSUPPORTED', 415, {}],
    ['EXIF', fixture('render-exif.jpg'), 'IMAGE_UNSUPPORTED', 415, {}],
    ['沒有直譯器', SAMPLE, 'IMAGE_RENDER_UNAVAILABLE', 503, { unavailable: true }],
  ]) {
    const renderer = fakeRenderer(rOpts);
    const { deps, claude, logs } = makeDeps({ fetcher: fakeFetcher({ [URL_A]: buf }), renderer });
    const err = await translateImage(body(), deps).promise.catch((e) => e);
    assert.equal(err.code, code, label);
    assert.equal(err.status, status, label);
    assert.equal(err.message, publicError({ code }).message, label);
    assert.equal(claude.calls.length, 0, `${label}：不呼叫 claude`);
    assert.equal(renderer.calls.length, 0, `${label}：不 render`);
    assert.equal(deps.history.list().length, 1, label);
    assert.ok(logs.some((l) => new RegExp(`result=${code}`).test(l)), logs.join('\n'));
    assert.equal(imageStats(deps.queue).jobs, 0);
  }
  const ok = makeDeps({ fetcher: fakeFetcher({ [URL_A]: pngWithSize(4000, 3000) }), claude: fakeClaude({ data: { blocks: [] } }) });
  assert.equal((await translateImage(body(), ok.deps).promise).result.width, 4000);
});

test('render 失敗 → 502 IMAGE_RENDER_FAILED（log 有短標記、紀錄一筆、不帶內容）；文字框已寫快取：再送一次不再呼叫 claude，只重做譯圖', async () => {
  const failing = fakeRenderer({ error: renderError('IMAGE_RENDER_FAILED', 'timeout') });
  const { deps, claude, logs } = makeDeps({ renderer: failing });
  const err = await translateImage(body(), deps).promise.catch((e) => e);
  assert.equal(err.code, 'IMAGE_RENDER_FAILED');
  assert.equal(err.status, 502);
  assert.equal(err.message, '產生譯圖失敗');
  assert.ok(logs.some((l) => /譯圖 task=image .*result=IMAGE_RENDER_FAILED.* detail=timeout/.test(l)), logs.join('\n'));
  assert.equal(claude.calls.length, 1);
  const h = deps.history.list();
  assert.equal(h.length, 1, JSON.stringify(h));
  assert.deepEqual([h[0].ok, h[0].error.code, h[0].cached], [false, 'IMAGE_RENDER_FAILED', false]);
  assert.ok(logs.some((l) => /翻譯結束 task=image .*durationMs=\d+ result=ok .*inputTokens=1500 outputTokens=300/.test(l)), 'claude 階段的時間與用量在 log');
  assert.equal(imageStats(deps.queue).jobs, 0);

  const good = fakeRenderer();
  deps.renderer = good.r;
  const out = await translateImage(body(), deps).promise;
  assert.equal(claude.calls.length, 1, '文字框快取命中：不再呼叫 claude');
  assert.equal(good.calls.length, 1);
  assert.equal(out.cached, true, '沒有呼叫 claude 就算快取');
  assert.equal(out.result.rendered.base64, RENDERED_B64);
  const gone = makeDeps({ renderer: fakeRenderer({ error: renderError('IMAGE_RENDER_UNAVAILABLE', 'import') }) });
  const e2 = await translateImage(body(), gone.deps).promise.catch((e) => e);
  assert.equal(e2.code, 'IMAGE_RENDER_UNAVAILABLE');
  assert.equal(e2.status, 503);
  for (const s of ['Python', '%LOCALAPPDATA%\\Yakuru\\whisper-venv', 'opencv', 'pillow']) assert.ok(e2.message.includes(s), `錯誤訊息寫明需要什麼：${s}`);
});

test('沒有文字（blocks: []）→ 不 render，rendered: null；也寫快取', async () => {
  const { deps, renderer, claude } = makeDeps({ claude: fakeClaude({ data: { blocks: [] } }) });
  const out = await translateImage(body(), deps).promise;
  assert.deepEqual(out.result, { width: 1200, height: 800, blocks: [], rendered: null });
  assert.equal(renderer.calls.length, 0);
  const again = await translateImage(body(), deps).promise;
  assert.equal(again.cached, true);
  assert.equal(claude.calls.length, 1);
});

test('render 名額 1（與 claude 名額分開）：兩張不同的圖 → 第二張的 render 等第一張做完；render 中取消（最後一位）→ 中止 render、名額還回、下一張接著做', async () => {
  const renderer = fakeRenderer({ hold: true });
  const { deps } = makeDeps({ renderer });
  const j1 = translateImage(body('https://a.example/1.png'), deps);
  const j2 = translateImage(body('https://b.example/2.png'), { ...deps, fetchImage: fakeFetcher({ 'https://b.example/2.png': OTHER }).fn });
  await until(() => renderer.calls.length === 1, '第一張開始 render');
  await until(() => imageStats(deps.queue).renders.waiting === 1, '第二張等 render 名額');
  assert.deepEqual(imageStats(deps.queue).renders, { active: 1, waiting: 1 });
  assert.equal(deps.queue.getStats().active, 0, 'render 不佔 claude 名額');
  const [a, b] = renderer.calls[0].buffer.equals(SAMPLE) ? [j1, j2] : [j2, j1];
  const sig = renderer.calls[0].signal;
  assert.equal(a.cancel(), true);
  assert.equal(sig.aborted, true, '中止 render（子行程由呼叫器結束）');
  await assert.rejects(a.promise, (e) => e.code === 'CANCELLED');
  await until(() => renderer.calls.length === 2, '名額還回、第二張開始 render');
  renderer.open();
  const rb = await b.promise;
  assert.equal(rb.result.rendered.base64, RENDERED_B64);
  assert.equal(imageStats(deps.queue).jobs, 0);
  assert.deepEqual(imageStats(deps.queue).renders, { active: 0, waiting: 0 });
  assert.equal(deps.history.list().filter((r) => r.ok === false).length, 0, '取消不記失敗');
});

test('render 中取消但還有別人在等同一份 → 不中止；等 render 名額時取消 → 移出等待', async () => {
  const renderer = fakeRenderer({ hold: true });
  const { deps } = makeDeps({ renderer });
  const j1 = translateImage(body(), deps);
  const j2 = translateImage(body(), deps);
  await until(() => renderer.calls.length === 1, 'render 中');
  assert.equal(j1.cancel(), true);
  await assert.rejects(j1.promise, (e) => e.code === 'CANCELLED');
  assert.equal(renderer.calls[0].signal.aborted, false, '還有人在等：不中止');
  const w = translateImage(body('https://w.example/x.png'), { ...deps, fetchImage: fakeFetcher({ 'https://w.example/x.png': OTHER }).fn });
  await until(() => imageStats(deps.queue).renders.waiting === 1, '等 render 名額');
  assert.equal(w.cancel(), true);
  await assert.rejects(w.promise, (e) => e.code === 'CANCELLED');
  assert.equal(imageStats(deps.queue).renders.waiting, 0);
  renderer.open();
  const out = await j2.promise;
  assert.equal(out.result.rendered.base64, RENDERED_B64);
  assert.equal(renderer.calls.length, 1, '被取消的那張沒有 render');
});

test('關機時正在 render → 中止 render、SHUTTING_DOWN；等 render 名額的也一樣', async () => {
  const renderer = fakeRenderer({ hold: true });
  const { deps, ctl } = makeDeps({ renderer });
  const a = translateImage(body('https://a.example/1.png'), deps);
  const b = translateImage(body('https://b.example/2.png'), { ...deps, fetchImage: fakeFetcher({ 'https://b.example/2.png': OTHER }).fn });
  await until(() => renderer.calls.length === 1 && imageStats(deps.queue).renders.waiting === 1, 'render 中＋等名額');
  ctl.abort();
  const errs = await Promise.all([a.promise.catch((e) => e), b.promise.catch((e) => e)]);
  for (const e of errs) assert.equal(e.code, 'SHUTTING_DOWN');
  assert.equal(renderer.calls[0].signal.aborted, true);
  assert.equal(renderer.calls.length, 1);
  assert.equal(imageStats(deps.queue).jobs, 0);
});

test('快取：內容不完整（沒有 rendered、rendered 格式不對）的譯圖快取 → 當作沒有，重做', async () => {
  const { deps, renderer, claude } = makeDeps();
  const imageHash = require('node:crypto').createHash('sha256').update(SAMPLE).digest('hex');
  const rk = imageRenderCacheKey({ imageHash, targetLang: 'zh-TW', model: 'opus' });
  const blocks = [blk()];
  for (const rendered of [undefined, { mediaType: 'image/gif', base64: 'AAAA' }, { mediaType: 'image/png', base64: '' }, { mediaType: 'image/png', base64: '***' }]) {
    await deps.cache.set(rk, { task: 'image', model: 'opus', promptVersion: PROMPT_VERSION, data: { width: 1200, height: 800, blocks, rendered } });
    const before = renderer.calls.length;
    await translateImage(body(), deps).promise;
    assert.equal(renderer.calls.length, before + 1, JSON.stringify(rendered));
  }
  assert.equal(claude.calls.length, 1, '文字框快取照用');
});

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

const slowUrl = (i) => `https://slow${i}.example/QZPATH-${i}.png`;

test('名額：8 筆慢圖（等下載名額＋下載中）佔滿 → 第 9 筆同步 503 QUEUE_FULL；接上進行中的同一張不算新的一筆；下載同時最多 4 個', async () => {
  assert.equal(MAX_ACTIVE_JOBS, 8);
  assert.equal(MAX_DOWNLOADS, 4);
  const behaviors = {};
  for (let i = 0; i < 9; i++) behaviors[slowUrl(i)] = 'hang';
  const fetcher = fakeFetcher(behaviors);
  const { deps } = makeDeps({ fetcher });
  const jobs = [];
  for (let i = 0; i < 8; i++) jobs.push(translateImage(body(slowUrl(i)), deps));
  await until(() => fetcher.calls.length === 4, '4 個開始下載');
  await tick();
  assert.equal(fetcher.calls.length, 4);
  assert.deepEqual(imageStats(deps.queue), { jobs: 8, claude: 0, downloads: { active: 4, waiting: 4 }, renders: { active: 0, waiting: 0 } });
  assert.throws(() => translateImage(body(slowUrl(8)), deps), (e) => e.code === 'QUEUE_FULL' && e.status === 503);
  const joined = translateImage(body(slowUrl(0)), deps);
  assert.equal(imageStats(deps.queue).jobs, 8);
  for (let i = 0; i < 8; i++) fetcher.release(slowUrl(i));
  await until(() => fetcher.calls.length === 8, '其餘 4 個也下載');
  for (let i = 0; i < 8; i++) fetcher.release(slowUrl(i));
  await Promise.all([...jobs, joined].map((j) => j.promise));
  assert.equal(imageStats(deps.queue).jobs, 0);
});

test('取消：等下載名額 → 移出等待、名額還回；下載中 → 中止下載、讓出下載名額給下一位；都不呼叫 claude', async () => {
  const behaviors = {};
  for (let i = 0; i < 8; i++) behaviors[slowUrl(i)] = 'hang';
  const fetcher = fakeFetcher(behaviors);
  const { deps, claude } = makeDeps({ fetcher });
  const jobs = [];
  for (let i = 0; i < 8; i++) jobs.push(translateImage(body(slowUrl(i)), deps));
  for (const j of jobs) j.promise.catch(() => {});
  await until(() => fetcher.calls.length === 4, '4 個開始下載');

  assert.equal(jobs[5].cancel(), true);
  await assert.rejects(jobs[5].promise, (e) => e.code === 'CANCELLED');
  assert.deepEqual(imageStats(deps.queue), { jobs: 7, claude: 0, downloads: { active: 4, waiting: 3 }, renders: { active: 0, waiting: 0 } });
  assert.equal(jobs[5].cancel(), false, '取消第二次無效');
  const extra = translateImage(body('https://extra.example/x.png'), deps);
  extra.promise.catch(() => {});
  assert.equal(imageStats(deps.queue).jobs, 8);

  const sig = fetcher.calls[0].opts.signal;
  assert.equal(sig.aborted, false);
  assert.equal(jobs[0].cancel(), true);
  assert.equal(sig.aborted, true, '中止下載');
  await assert.rejects(jobs[0].promise, (e) => e.code === 'CANCELLED');
  assert.equal(imageStats(deps.queue).jobs, 8 - 1);
  await until(() => fetcher.calls.length === 5, '下一位拿到下載名額');
  assert.equal(claude.calls.length, 0);
  assert.equal(deps.history.list().length, 0, '取消不記紀錄');
  for (const j of [...jobs, extra]) j.cancel();
  await until(() => imageStats(deps.queue).jobs === 0 && imageStats(deps.queue).downloads.active === 0, '全部收掉');
});

test('取消：等 claude（排隊中）→ 取消排隊、名額還回、claude 不會跑；claude 已在跑（0.14.4 起）→ 最後一位退出就中止 claude、不寫快取', async () => {
  const claude = fakeClaude({ hold: true });
  const { deps } = makeDeps({ claude, concurrency: 1 });
  const a = translateImage(body('https://a.example/1.png'), deps);
  const b = translateImage(body('https://b.example/2.png', {}), { ...deps, fetchImage: fakeFetcher({ 'https://b.example/2.png': OTHER }).fn });
  await until(() => claude.calls.length === 2, '兩個在跑');
  const third = Buffer.from(SAMPLE); third[third.length - 30] ^= 0x55;
  const c = translateImage(body('https://c.example/3.png'), { ...deps, fetchImage: fakeFetcher({ 'https://c.example/3.png': third }).fn });
  await until(() => deps.queue.getStats().pending === 1, '第三個排隊中');
  assert.equal(c.cancel(), true);
  await assert.rejects(c.promise, (e) => e.code === 'CANCELLED');
  assert.equal(deps.queue.getStats().pending, 0);
  assert.equal(imageStats(deps.queue).jobs, 2);
  assert.equal(a.cancel(), true);
  assert.equal(claude.calls.filter((x) => x.signal.aborted).length, 1);
  await assert.rejects(a.promise, (e) => e.code === 'CANCELLED');
  claude.open();
  const rb = await b.promise;
  assert.equal(claude.calls.length, 2, '被取消的那筆沒有跑');
  const againB = await translateImage(body('https://b.example/2.png'), { ...deps, fetchImage: fakeFetcher({ 'https://b.example/2.png': OTHER }).fn }).promise;
  assert.equal(againB.cached, true);
  assert.deepEqual(againB.result, rb.result);
  const againA = await translateImage(body('https://a.example/1.png'), deps).promise;
  assert.equal(againA.cached, false, '中止的那筆沒有寫快取');
  assert.equal(claude.calls.length, 3);
});

test('取消：多位等待者只取消一位 → 工作繼續（下載不中止），其他人拿到結果', async () => {
  const fetcher = fakeFetcher({ [URL_A]: 'hang' });
  const { deps } = makeDeps({ fetcher });
  const j1 = translateImage(body(), deps);
  const j2 = translateImage(body(), deps);
  await until(() => fetcher.calls.length === 1, '下載中');
  assert.equal(j1.cancel(), true);
  await assert.rejects(j1.promise, (e) => e.code === 'CANCELLED');
  assert.equal(fetcher.calls[0].opts.signal.aborted, false, '還有人在等：不中止下載');
  assert.equal(imageStats(deps.queue).jobs, 1);
  fetcher.release(URL_A);
  const out = await j2.promise;
  assert.equal(out.result.blocks.length, 8);
});

test('取消：同內容兩張圖共用一次排隊中的 claude，只取消其中一張 → 另一張照常翻完', async () => {
  const claude = fakeClaude({ hold: true });
  const { deps } = makeDeps({ claude, concurrency: 1 });
  const f1 = fakeFetcher({ 'https://x.example/1.png': OTHER });
  const busy1 = translateImage(body('https://x.example/1.png'), { ...deps, fetchImage: f1.fn });
  const t2 = Buffer.from(SAMPLE); t2[t2.length - 40] ^= 0x11;
  const busy2 = translateImage(body('https://x.example/2.png'), { ...deps, fetchImage: fakeFetcher({ 'https://x.example/2.png': t2 }).fn });
  await until(() => claude.calls.length === 2, '佇列佔滿');
  const a = translateImage(body('https://a.example/same.png'), deps);
  const b = translateImage(body('https://b.example/same.png'), deps);
  await until(() => imageStats(deps.queue).claude === 3 && deps.queue.getStats().pending === 1, '共用的那次在排隊');
  await tick();
  assert.equal(a.cancel(), true);
  await assert.rejects(a.promise, (e) => e.code === 'CANCELLED');
  assert.equal(deps.queue.getStats().pending, 1, '另一張還在等：不取消排隊');
  claude.open();
  const rb = await b.promise;
  assert.equal(rb.result.blocks.length, 8);
  await Promise.all([busy1.promise, busy2.promise]);
  assert.equal(claude.calls.length, 3);
});

test('關機（claudeOptions.signal）：中止所有下載、清空下載等待 → SHUTTING_DOWN；之後的請求同步 SHUTTING_DOWN', async () => {
  const behaviors = {};
  for (let i = 0; i < 6; i++) behaviors[slowUrl(i)] = 'hang';
  const fetcher = fakeFetcher(behaviors);
  const { deps, ctl } = makeDeps({ fetcher });
  const jobs = [];
  for (let i = 0; i < 6; i++) jobs.push(translateImage(body(slowUrl(i)), deps));
  await until(() => fetcher.calls.length === 4, '4 個下載中');
  ctl.abort();
  const errs = await Promise.all(jobs.map((j) => j.promise.catch((e) => e)));
  for (const e of errs) assert.equal(e.code, 'SHUTTING_DOWN');
  assert.ok(fetcher.calls.slice(0, 4).every((c) => c.opts.signal.aborted));
  assert.equal(fetcher.calls.length, 4, '等待中的不再下載');
  assert.equal(imageStats(deps.queue).jobs, 0);
  assert.throws(() => translateImage(body(), deps), (e) => e.code === 'SHUTTING_DOWN' && e.status === 503);
});

test('關機：關機當下還在等自檢的工作，之後醒來也不會開始下載（SHUTTING_DOWN、零下載）', async () => {
  let openIsolation;
  const gate = new Promise((r) => { openIsolation = r; });
  const { deps, ctl, fetcher } = makeDeps({ ensureIsolation: () => gate });
  const job = translateImage(body(), deps);
  await tick();
  ctl.abort();
  openIsolation();
  await assert.rejects(job.promise, (e) => e.code === 'SHUTTING_DOWN' && e.status === 503);
  assert.equal(fetcher.calls.length, 0);
  assert.deepEqual(imageStats(deps.queue), { jobs: 0, claude: 0, downloads: { active: 0, waiting: 0 }, renders: { active: 0, waiting: 0 } });
});

// ---------------------------------------------------------------------------
// 0.14.4 字多的大圖（plans/imt-lite-image-dense.md 與審查後修訂 1–8）
// ---------------------------------------------------------------------------

const image = require('../image');
const cBox = (i) => [10 + (i % 20) * 55, 10 + Math.floor(i / 20) * 30, 60 + (i % 20) * 55, 34 + Math.floor(i / 20) * 30];
const cBlk = (i) => [...cBox(i), 'h', `原${i}`, `譯${i}`];
const cSame = (i) => [...cBox(i), 'h', 'same'];
const NEW_SCRIPT = { maxBlocks: 200 };

test('0.14.4 上限 200 四處一致（image.js、renderer、腳本、提示詞）；舊腳本的 80 另有常數', () => {
  assert.equal(MAX_BLOCKS, 200);
  assert.equal(image.LEGACY_MAX_BLOCKS, 80);
  const py = fs.readFileSync(path.join(__dirname, '..', 'render', 'image_render.py'), 'utf8');
  assert.match(py, /^MAX_BLOCKS = 200\b/m);
  const us = require('../userscript/translate.user.js');
  const many = (n) => ({ width: 1200, height: 800, rendered: null, blocks: Array.from({ length: n }, (_, i) => ({ box: cBox(i), dir: 'h', dst: 'x' })) });
  assert.equal(us.validateImageResult(many(200)).blocks.length, 200);
  assert.equal(us.validateImageResult(many(201)), null);
  assert.equal(PROMPT_VERSION, 'image-v4');
  assert.match(loadSystemPrompt(), /最多 200 塊/);
});

test('0.14.4 decodeImageOutput（單一解碼點）：精簡陣列 → 內部物件（譯文塊進 blocks、同文塊只留框進 keep）；也收物件格式；壞的塊丟掉並計數（框合格的留作保護框）、好的留下', () => {
  const out = image.decodeImageOutput({ blocks: [
    [10, 20, 110, 60, 'h', '原文', '譯文'],
    [0, 0, 1200, 800, 'v', 'same'],
    { box: [1, 2, 3, 4], dir: 'h', src: 'a', dst: 'b' },
    [0, 0, 1201, 10, 'h', 'QZMODEL', 'x'],
    [5, 5, 50, 50, 'x', 'a', 'b'],
    [5, 6, 50, 51, 'h', '  ', 'b'],
    [1, 1, 2, 2, 'h'],
  ] }, WH);
  assert.deepEqual(out.blocks, [{ box: [10, 20, 110, 60], dir: 'h', src: '原文', dst: '譯文' }, { box: [1, 2, 3, 4], dir: 'h', src: 'a', dst: 'b' }]);
  assert.deepEqual(out.keep, [{ box: [0, 0, 1200, 800], dir: 'v' }, { box: [5, 5, 50, 50], dir: 'h' }, { box: [5, 6, 50, 51], dir: 'h' }, { box: [1, 1, 2, 2], dir: 'h' }]);
  assert.deepEqual([out.dropped, out.truncated], [4, 0]);
  assert.deepEqual(image.decodeImageOutput({ blocks: [] }, WH), { blocks: [], keep: [], dropped: 0, truncated: 0 });
  assert.deepEqual(image.decodeImageOutput({ blocks: [cSame(0)] }, WH).keep, [{ box: cBox(0), dir: 'h' }]);
  const lost = image.decodeImageOutput({ blocks: [[10, 20, 110, 60, 'h', '原文', '譯文'], { box: [1, 1, 20, 20], dir: 'h' }, { box: [2, 2, 21, 21], dir: 'h', src: 'a' }] }, WH);
  assert.equal(lost.blocks.length, 1);
  assert.deepEqual(lost.keep, [{ box: [1, 1, 20, 20], dir: 'h' }, { box: [2, 2, 21, 21], dir: 'h' }]);
  assert.deepEqual([lost.dropped, lost.truncated], [2, 0]);
  assert.throws(() => image.decodeImageOutput({ blocks: [{ box: [1, 1, 20, 20], dir: 'h' }] }, WH), /沒有任何一塊合格.*第 1 塊的 src/);
  for (const [data, re] of [
    [null, /JSON 物件/], [[], /JSON 物件/], [{ items: [] }, /blocks 必須是陣列/], [{ blocks: 'x' }, /blocks 必須是陣列/],
    [{ blocks: [[0, 0, 1201, 10, 'h', 'QZMODEL', 'x']] }, /沒有任何一塊合格.*第 1 塊的 box 必須滿足 0 ≤ x1 < x2 ≤ 1200/],
    [{ blocks: ['QZMODEL', ['QZMODEL']] }, /沒有任何一塊合格/],
  ]) {
    assert.throws(() => image.decodeImageOutput(data, WH), (e) => {
      assert.match(e.message, re, JSON.stringify(data));
      assert.ok(!e.message.includes('QZMODEL'));
      return true;
    });
  }
});

test('decodeImageOutput：7 個值或物件格式的譯文是 same → 只進 keep；目標語言 en 照常當譯文；6 個值不受影響', () => {
  const data = { blocks: [
    [10, 20, 110, 60, 'h', '北海道', 'same'],
    [10, 70, 110, 110, 'v', '原', ' Same \n'],
    { box: [10, 120, 110, 160], dir: 'h', src: '原', dst: 'SAME' },
    [10, 170, 110, 210, 'h', 'same'],
    [10, 220, 110, 260, 'h', '原', 'same day'],
  ] };
  for (const lang of [undefined, 'zh-TW', 'ja']) {
    const out = image.decodeImageOutput(data, WH, lang);
    assert.deepEqual(out.blocks.map((b) => b.dst), ['same day'], String(lang));
    assert.deepEqual(out.keep.map((k) => k.box[1]), [20, 70, 120, 170], String(lang));
    assert.deepEqual([out.dropped, out.truncated], [0, 0]);
  }
  const en = image.decodeImageOutput(data, WH, 'en');
  assert.deepEqual(en.blocks.map((b) => b.dst), ['same', ' Same \n', 'SAME', 'same day']);
  assert.deepEqual(en.keep.map((k) => k.box[1]), [170]);
});

test('claude 回 7 個值的 same：zh-TW 不畫那塊、進 keep；en 照畫', async () => {
  for (const [targetLang, drawn] of [['zh-TW', 1], ['en', 2]]) {
    const data = { blocks: [cBlk(0), [...cBox(1), 'h', '同じ', 'same']] };
    const { deps, renderer } = makeDeps({ claude: fakeClaude({ data }) });
    const out = await translateImage(body(URL_A, { ...NEW_SCRIPT, targetLang }), deps).promise;
    assert.equal(out.result.blocks.length, drawn, targetLang);
    assert.equal(renderer.calls[0].blocks.length, drawn, targetLang);
    assert.equal(renderer.calls[0].keep.length, 2 - drawn, targetLang);
  }
});

test('claude 回的全是 7 個值的 same → 沒有要翻的字：不 render、rendered: null；再送一次走快取', async () => {
  const data = { blocks: [[...cBox(0), 'h', '原', 'same'], [...cBox(1), 'h', '字', 'Same']] };
  const { deps, claude, renderer } = makeDeps({ claude: fakeClaude({ data }) });
  const out = await translateImage(body(), deps).promise;
  assert.deepEqual(out.result, { width: 1200, height: 800, blocks: [], rendered: null });
  assert.equal((await translateImage(body(), deps).promise).cached, true);
  assert.deepEqual([claude.calls.length, renderer.calls.length], [1, 0]);
});

test('文字框快取裡舊資料的 dst=same：不呼叫 claude、那塊不送 renderer、進 keep；全是 same → 不 render；en 不搬', async () => {
  const imageHash = require('node:crypto').createHash('sha256').update(SAMPLE).digest('hex');
  const old = (i, dst) => ({ box: cBox(i), dir: 'h', src: `原${i}`, dst });
  const run = async (targetLang, blocks, keep) => {
    const t = makeDeps();
    await t.deps.cache.set(imageCacheKey({ imageHash, targetLang, model: 'opus' }), { task: 'image', model: 'opus', promptVersion: PROMPT_VERSION, data: { width: 1200, height: 800, blocks, keep } });
    const out = await translateImage(body(URL_A, { ...NEW_SCRIPT, targetLang }), t.deps).promise;
    assert.equal(t.claude.calls.length, 0);
    return { out, calls: t.renderer.calls };
  };
  const mixed = await run('zh-TW', [old(0, '譯0'), old(1, ' Same ')], [{ box: cBox(2), dir: 'h' }]);
  assert.deepEqual(mixed.out.result.blocks, [old(0, '譯0')]);
  assert.deepEqual(mixed.calls[0].blocks, [old(0, '譯0')]);
  assert.deepEqual(mixed.calls[0].keep, [{ box: cBox(2), dir: 'h' }, { box: cBox(1), dir: 'h' }]);
  const all = await run('zh-TW', [old(0, 'same'), old(1, 'SAME')], []);
  assert.deepEqual(all.out.result, { width: 1200, height: 800, blocks: [], rendered: null });
  assert.equal(all.calls.length, 0);
  const en = await run('en', [old(0, 'same')], []);
  assert.deepEqual(en.calls[0].blocks, [old(0, 'same')]);
});

test('0.14.4 超過 200 塊：先篩有效塊再取前 200（之後的當純保護框）、不重試；有丟棄或截斷 → partial、兩種快取都不寫（下次重新呼叫 claude）', async () => {
  const raw = [[0, 0, 1201, 10, 'h', 'a', 'b'], [0, 0, 5, 5, 'h', '', 'b'], ['bad'], ...Array.from({ length: 205 }, (_, i) => cBlk(i))];
  const { deps, claude, renderer, logs } = makeDeps({ claude: fakeClaude({ data: { blocks: raw } }) });
  const out = await translateImage(body(URL_A, NEW_SCRIPT), deps).promise;
  assert.equal(claude.calls.length, 1);
  assert.doesNotThrow(() => claude.calls[0].validate({ blocks: raw }), '有合格的塊就不重試');
  assert.equal(out.result.partial, true);
  assert.equal(out.result.blocks.length, 200);
  assert.deepEqual(out.result.blocks[0], { box: cBox(0), dir: 'h', src: '原0', dst: '譯0' });
  assert.equal(out.result.blocks[199].src, '原199');
  const rc = renderer.calls[0];
  assert.equal(rc.blocks.length, 200);
  assert.deepEqual(rc.keep.slice(-5).map((k) => k.box), [200, 201, 202, 203, 204].map(cBox), '截斷的塊當保護框');
  assert.ok(rc.keep.some((k) => k.box.join() === '0,0,5,5'), '框合格的壞塊也當保護框');
  assert.ok(logs.some((l) => /翻譯結束 task=image .*blocks=200 .*dropped=3 truncated=5/.test(l)), logs.join('\n'));
  const again = await translateImage(body(URL_A, NEW_SCRIPT), deps).promise;
  assert.equal(again.cached, false);
  assert.equal(claude.calls.length, 2, 'partial 不寫文字框快取');
  assert.equal(renderer.calls.length, 2, 'partial 不寫譯圖快取');
});

test('render-v6 空框回報：renderer 回 missed > 0（有塊被當成空框跳過）→ 回應標 partial；兩種快取照寫（重試結果一樣），從譯圖快取拿也標 partial；log 記 missed', async () => {
  const { deps, claude, renderer, logs } = makeDeps({ claude: fakeClaude({ data: { blocks: [cBlk(0), cBlk(1)] } }), renderer: fakeRenderer({ stats: { skipped: 1, missed: 1 } }) });
  const out = await translateImage(body(URL_A, NEW_SCRIPT), deps).promise;
  assert.equal(out.result.partial, true);
  assert.equal('missed' in out.result, false, '回應不帶 missed 欄位');
  assert.ok(logs.some((l) => /圖片翻譯 task=image .*partial=true missed=1 /.test(l)), logs.join('\n'));
  const again = await translateImage(body('https://other.example/same.png', NEW_SCRIPT), deps).promise;
  assert.equal(again.cached, true);
  assert.equal(again.result.partial, true, '從譯圖快取拿也標 partial');
  assert.deepEqual([claude.calls.length, renderer.calls.length], [1, 1], '文字框與譯圖快取都有寫');
  assert.equal((await translateImage(body(), deps).promise).result.partial, true);
  const ok = makeDeps({ claude: fakeClaude({ data: { blocks: [cBlk(0)] } }), renderer: fakeRenderer({ stats: { skipped: 1, missed: 0 } }) });
  assert.equal((await translateImage(body(URL_A, NEW_SCRIPT), ok.deps).promise).result.partial, undefined);
});

test('0.14.4 合法空結果直接接受（不重試、照常寫快取）；原始回覆非空但全部無效 → 驗證失敗才重試，重試成功照常寫快取；log 記 retried 與各階段耗時', async () => {
  const empty = makeDeps({ claude: fakeClaude({ data: { blocks: [] } }) });
  assert.doesNotThrow(() => image.decodeImageOutput({ blocks: [] }, WH));
  const e1 = await translateImage(body(), empty.deps).promise;
  assert.deepEqual(e1.result, { width: 1200, height: 800, blocks: [], rendered: null });
  assert.equal((await translateImage(body(), empty.deps).promise).cached, true);
  assert.equal(empty.claude.calls.length, 1);
  const bad = { blocks: [[0, 0, 5000, 5, 'h', 'a', 'b']] };
  const good = { blocks: [cBlk(0), cSame(1)] };
  const seen = [];
  const retrying = async (opts) => {
    let retried = false;
    for (const data of [bad, good]) {
      try { opts.validate(data); } catch (e) { seen.push(e.message); retried = true; continue; }
      return { data, retried, rawEnvelope: { usage: { input_tokens: 10, output_tokens: 20 } }, durationMs: 1 };
    }
    throw new Error('unreachable');
  };
  const { deps, logs } = makeDeps();
  deps.runClaude = retrying;
  const out = await translateImage(body(URL_A, NEW_SCRIPT), deps).promise;
  assert.equal(seen.length, 1);
  assert.match(seen[0], /沒有任何一塊合格/);
  assert.equal(out.retried, true);
  assert.equal(out.result.partial, undefined);
  assert.deepEqual(out.result.blocks.map((b) => b.src), ['原0']);
  assert.ok(logs.some((l) => /圖片翻譯 task=image .*cached=false durationMs=\d+ retried=true downloadMs=\d+ queueMs=\d+ claudeMs=\d+ renderMs=\d+ result=ok/.test(l)), logs.join('\n'));
  deps.runClaude = async () => { throw new Error('不應再呼叫 claude'); };
  assert.equal((await translateImage(body(URL_A, NEW_SCRIPT), deps).promise).cached, true);
});

test('0.14.4 端到端：Claude 精簡回覆 → 只解碼一次成內部物件 → render（譯文塊＋同文塊保護框）→ 回傳 → 第二次請求命中譯圖快取；快取存的是內部物件格式', async () => {
  const data = { blocks: [cBlk(0), cSame(1), cBlk(2)] };
  const { deps, claude, renderer } = makeDeps({ claude: fakeClaude({ data }) });
  const first = await translateImage(body(URL_A, NEW_SCRIPT), deps).promise;
  assert.deepEqual(first.result.blocks, [{ box: cBox(0), dir: 'h', src: '原0', dst: '譯0' }, { box: cBox(2), dir: 'h', src: '原2', dst: '譯2' }]);
  assert.equal('keep' in first.result, false, '保護框不送給腳本');
  assert.deepEqual(renderer.calls[0].blocks, first.result.blocks);
  assert.deepEqual(renderer.calls[0].keep, [{ box: cBox(1), dir: 'h' }]);
  const second = await translateImage(body('https://other.example/same.png', NEW_SCRIPT), deps).promise;
  assert.equal(second.cached, true);
  assert.deepEqual(second.result, first.result);
  assert.deepEqual([claude.calls.length, renderer.calls.length], [1, 1]);
  const imageHash = require('node:crypto').createHash('sha256').update(SAMPLE).digest('hex');
  const hit = await deps.cache.get(imageCacheKey({ imageHash, targetLang: 'zh-TW', model: 'opus' }));
  assert.deepEqual(hit.data, { width: 1200, height: 800, blocks: first.result.blocks, keep: [{ box: cBox(1), dir: 'h' }] });
  assert.equal(hit.promptVersion, 'image-v4');
  const rk = await deps.cache.get(imageRenderCacheKey({ imageHash, targetLang: 'zh-TW', model: 'opus' }));
  assert.deepEqual(rk.data.keep, [{ box: cBox(1), dir: 'h' }]);
});

test('0.14.4 舊腳本相容：沒宣告 maxBlocks（0.14.3 以前）→ 只回前 80 塊並標 partial；新腳本 → 最多 200 塊；同網址同時送共用一次 claude、各自照自己的上限', async () => {
  const claude = fakeClaude({ hold: true, data: { blocks: Array.from({ length: 120 }, (_, i) => cBlk(i)) } });
  const { deps } = makeDeps({ claude });
  const oldJob = translateImage(body(), deps);
  const newJob = translateImage(body(URL_A, NEW_SCRIPT), deps);
  await until(() => claude.calls.length === 1, 'claude 在跑');
  claude.open();
  const [o, n] = await Promise.all([oldJob.promise, newJob.promise]);
  assert.equal(claude.calls.length, 1);
  assert.equal(o.result.blocks.length, 80);
  assert.equal(o.result.partial, true);
  assert.deepEqual(o.result.blocks[79].src, '原79');
  assert.equal(n.result.blocks.length, 120);
  assert.equal(n.result.partial, undefined);
  assert.equal(o.result.rendered.base64, n.result.rendered.base64, '同一張譯圖');
  const o2 = await translateImage(body(), deps).promise;
  assert.deepEqual([o2.cached, o2.result.blocks.length, o2.result.partial], [true, 80, true]);
  const n2 = await translateImage(body(URL_A, NEW_SCRIPT), deps).promise;
  assert.deepEqual([n2.cached, n2.result.blocks.length, n2.result.partial], [true, 120, undefined]);
  for (const v of [0, -1, 1.5, '200', null, true]) {
    const bogus = await translateImage(body(URL_A, { maxBlocks: v }), deps).promise;
    assert.equal(bogus.result.blocks.length, 80, `不合法的宣告當舊腳本：${JSON.stringify(v)}`);
  }
});

function abortableClaude({ data } = {}) {
  const calls = [];
  const waiting = [];
  const fn = (opts) => new Promise((resolve, reject) => {
    calls.push(opts);
    const onAbort = () => reject(new ClaudeError('SHUTTING_DOWN', '伺服器正在關閉，翻譯已中止'));
    if (opts.signal) {
      if (opts.signal.aborted) { onAbort(); return; }
      opts.signal.addEventListener('abort', onAbort, { once: true });
    }
    waiting.push(() => resolve({ data: data || { blocks: [cBlk(0)] }, retried: false, rawEnvelope: {}, durationMs: 1 }));
  });
  return { fn, calls, open: () => { for (const r of waiting.splice(0)) r(); } };
}

test('0.14.4 取消（步驟 7）：claude 執行中、最後一位等待者退出 → 觸發 claude 的 AbortSignal、CANCELLED、不記失敗、不寫快取；立即重送 → 新的一次', async () => {
  const claude = abortableClaude();
  const { deps } = makeDeps({ claude });
  const j = translateImage(body(), deps);
  await until(() => claude.calls.length === 1, 'claude 在跑');
  assert.equal(claude.calls[0].signal.aborted, false);
  assert.equal(j.cancel(), true);
  assert.equal(claude.calls[0].signal.aborted, true, '中止 claude（子程序由 runAttempts 結束）');
  await assert.rejects(j.promise, (e) => e.code === 'CANCELLED');
  assert.deepEqual([imageStats(deps.queue).jobs, imageStats(deps.queue).claude], [0, 0]);
  const again = translateImage(body(), deps);
  await until(() => claude.calls.length === 2, '重送後重新呼叫 claude');
  assert.equal(claude.calls[1].signal.aborted, false);
  claude.open();
  const out = await again.promise;
  assert.equal(out.cached, false);
  assert.equal(out.result.blocks.length, 1);
  await until(() => deps.queue.getStats().active === 0, '佇列名額還回');
  assert.equal(deps.history.list().filter((r) => r.ok === false).length, 0, '取消不記失敗');
});

test('0.14.4 取消：同網址共用、跨網址同內容共用 → 只退出、不中止 claude；取消與完成競態 → 一律 CANCELLED、不寫快取、狀態收乾淨', async () => {
  {
    const claude = abortableClaude();
    const { deps } = makeDeps({ claude });
    const a = translateImage(body(), deps);
    const b = translateImage(body(), deps);
    await until(() => claude.calls.length === 1, 'claude 在跑');
    assert.equal(a.cancel(), true);
    await assert.rejects(a.promise, (e) => e.code === 'CANCELLED');
    assert.equal(claude.calls[0].signal.aborted, false, '還有人在等：不中止');
    claude.open();
    assert.equal((await b.promise).result.blocks.length, 1);
  }
  {
    const claude = abortableClaude();
    const { deps } = makeDeps({ claude });
    const a = translateImage(body('https://a.example/same.png'), deps);
    const b = translateImage(body('https://b.example/same.png'), deps);
    await until(() => claude.calls.length === 1 && imageStats(deps.queue).jobs === 2, 'claude 在跑、兩份工作');
    await until(() => imageStats(deps.queue).claude === 1, '共用一份');
    await tick();
    assert.equal(a.cancel(), true);
    await assert.rejects(a.promise, (e) => e.code === 'CANCELLED');
    assert.equal(claude.calls[0].signal.aborted, false, '另一張還在等：不中止');
    claude.open();
    assert.equal((await b.promise).result.blocks.length, 1);
  }
  {
    const claude = abortableClaude();
    const { deps } = makeDeps({ claude });
    const j = translateImage(body(), deps);
    await until(() => claude.calls.length === 1, 'claude 在跑');
    claude.open();
    assert.equal(j.cancel(), true);
    await assert.rejects(j.promise, (e) => e.code === 'CANCELLED');
    await until(() => imageStats(deps.queue).claude === 0 && deps.queue.getStats().active === 0, '收乾淨');
    const next = translateImage(body(), deps);
    await until(() => claude.calls.length === 2, '沒有快取：重新呼叫');
    claude.open();
    await next.promise;
  }
});

test('0.14.4 耗時：排隊中的那張 log 記得到排隊時間（queueMs）與各階段（downloadMs、claudeMs、renderMs）', async () => {
  const claude = fakeClaude({ hold: true });
  const { deps, logs } = makeDeps({ claude, concurrency: 1 });
  const a = translateImage(body('https://a.example/1.png'), deps);
  const b = translateImage(body('https://b.example/2.png'), { ...deps, fetchImage: fakeFetcher({ 'https://b.example/2.png': OTHER }).fn });
  await until(() => claude.calls.length === 2, '兩個在跑');
  const third = Buffer.from(SAMPLE); third[third.length - 30] ^= 0x55;
  const c = translateImage(body('https://c.example/3.png'), { ...deps, fetchImage: fakeFetcher({ 'https://c.example/3.png': third }).fn });
  await until(() => deps.queue.getStats().pending === 1, '第三個排隊中');
  await new Promise((r) => setTimeout(r, 30));
  claude.open();
  await Promise.all([a.promise, b.promise]);
  await until(() => claude.calls.length === 3, '第三個開始');
  claude.open();
  await c.promise;
  const lines = logs.filter((l) => /圖片翻譯 task=image .*urlHost=c\.example .*result=ok/.test(l));
  assert.equal(lines.length, 1, logs.join('\n'));
  const q = Number(/queueMs=(\d+)/.exec(lines[0])[1]);
  assert.ok(q >= 25, lines[0]);
  assert.match(lines[0], /downloadMs=\d+ queueMs=\d+ claudeMs=\d+ renderMs=\d+/);
});

// ---------------------------------------------------------------------------
// 交件直接帶圖片內容（plans/yakuru-page-capture.md A：漫畫閱讀器的 canvas／blob 圖由瀏覽器讀像素交給伺服器）
// ---------------------------------------------------------------------------

const JPEG = (() => {
  const b = fs.readFileSync(path.join(__dirname, 'fixtures', 'render-exif.jpg'));
  const parts = [b.subarray(0, 2)];
  let i = 2;
  for (;;) {
    const m = b[i + 1];
    if (m === 0xda) { parts.push(b.subarray(i)); break; }
    const len = b.readUInt16BE(i + 2);
    if (m !== 0xe1) parts.push(b.subarray(i, i + 2 + len));
    i += 2 + len;
  }
  return Buffer.concat(parts);
})();
const contentBody = (buf = SAMPLE, extra = {}) => ({
  imageBase64: buf.toString('base64'), mediaType: 'image/png', targetLang: 'zh-TW', pageOrigin: 'https://page.example/QZPAGEPATH?x=1', ...extra,
});

test('validateImageRequest（內容）：PNG／JPEG 的 base64 解回原位元組；pageOrigin 照舊只留來源；多的欄位忽略', () => {
  const r = validateImageRequest(contentBody());
  assert.deepEqual(Object.keys(r).sort(), ['content', 'mediaType', 'pageOrigin', 'targetLang']);
  assert.ok(Buffer.isBuffer(r.content) && r.content.equals(SAMPLE), 'PNG 逐位元相同');
  assert.deepEqual([r.mediaType, r.targetLang, r.pageOrigin], ['image/png', 'zh-TW', 'https://page.example']);
  const j = validateImageRequest(contentBody(JPEG, { mediaType: 'image/jpeg', targetLang: 'ja', title: 'x' }));
  assert.ok(j.content.equals(JPEG), 'JPEG 逐位元相同');
  assert.equal(j.mediaType, 'image/jpeg');
  assert.equal(j.targetLang, 'ja');
});

test('validateImageRequest（內容）：url 與 imageBase64 二選一；mediaType 只收 PNG／JPEG；base64 嚴格（字元集、長度、重新編碼要相同）→ 400 INVALID_REQUEST', () => {
  const good = SAMPLE.toString('base64');
  const bads = [
    { url: URL_A, imageBase64: good, mediaType: 'image/png' },
    { mediaType: 'image/png' },
    { imageBase64: good },
    { imageBase64: good, mediaType: 'image/gif' },
    { imageBase64: good, mediaType: 'image/webp' },
    { imageBase64: good, mediaType: 'IMAGE/PNG' },
    { imageBase64: '', mediaType: 'image/png' },
    { imageBase64: 5, mediaType: 'image/png' },
    { imageBase64: 'QUJD\n', mediaType: 'image/png' },
    { imageBase64: 'QU JD', mediaType: 'image/png' },
    { imageBase64: 'QUJ', mediaType: 'image/png' },
    { imageBase64: 'QU*D', mediaType: 'image/png' },
    { imageBase64: 'QU-_', mediaType: 'image/png' },
    { imageBase64: 'QR==', mediaType: 'image/png' },
    { imageBase64: 'Q===', mediaType: 'image/png' },
    { imageBase64: '=QUJ', mediaType: 'image/png' },
    { imageBase64: `${good.slice(0, 8)}==${good.slice(8, 14)}`, mediaType: 'image/png' },
    { imageBase64: good, mediaType: 'image/png', targetLang: 'fr' },
  ];
  for (const b of bads) {
    assert.throws(() => validateImageRequest(b), (e) => {
      assert.equal(e.status, 400, JSON.stringify(b).slice(0, 80));
      assert.equal(e.code, 'INVALID_REQUEST');
      assert.ok(!e.message.includes(good.slice(0, 16)), '錯誤訊息不帶內容');
      return true;
    });
  }
});

test('validateImageRequest（內容）：解出來超過下載上限（3.5 MB，image-fetch 的 DEFAULT_MAX_BYTES）→ 413 IMAGE_TOO_LARGE；剛好上限可收', () => {
  const { DEFAULT_MAX_BYTES } = require('../image-fetch');
  const at = Buffer.alloc(DEFAULT_MAX_BYTES, 0);
  SAMPLE.copy(at);
  assert.equal(validateImageRequest(contentBody(at)).content.length, DEFAULT_MAX_BYTES);
  const over = Buffer.alloc(DEFAULT_MAX_BYTES + 1, 0);
  assert.throws(() => validateImageRequest(contentBody(over)), (e) => e.status === 413 && e.code === 'IMAGE_TOO_LARGE');
  assert.throws(() => validateImageRequest({ imageBase64: 'A'.repeat(8 * 1024 * 1024), mediaType: 'image/png' }), (e) => e.status === 413 && e.code === 'IMAGE_TOO_LARGE');
});

test('translateImage（內容）：不呼叫下載器；claude 與譯圖拿到的就是交來的位元組；log 標 src=content、主機是 -；JPEG 一樣', async () => {
  const { deps, fetcher, claude, renderer, logs } = makeDeps();
  const out = await translateImage(contentBody(), deps).promise;
  assert.equal(out.cached, false);
  assert.deepEqual([out.result.width, out.result.height, out.result.blocks.length], [1200, 800, 8]);
  assert.deepEqual(out.result.rendered, { mediaType: 'image/png', base64: RENDERED_B64 });
  assert.deepEqual(Object.keys(out.result).sort(), ['blocks', 'height', 'rendered', 'width']);
  assert.equal(fetcher.calls.length, 0, '帶內容的請求不下載');
  assert.equal(claude.calls.length, 1);
  assert.deepEqual(claude.calls[0].image, { mediaType: 'image/png', base64: SAMPLE.toString('base64') });
  assert.ok(renderer.calls[0].buffer.equals(SAMPLE));
  assert.ok(logs.some((l) => new RegExp(`圖片翻譯 task=image model=opus urlHost=- bytes=${SAMPLE.length} dims=1200x800 blocks=8 cached=false .*result=ok src=content`).test(l)), logs.join('\n'));
  assert.ok(logs.some((l) => /downloadMs=0 /.test(l)), '沒有下載階段');

  assert.equal(imageStats(deps.queue).jobs, 0);
  assert.equal(imageStats(deps.queue).downloads.active, 0);

  const j = makeDeps({ claude: fakeClaude({ data: { blocks: [blk()] } }) });
  const jpg = await translateImage(contentBody(JPEG, { mediaType: 'image/jpeg' }), j.deps).promise;
  assert.deepEqual([jpg.result.width, jpg.result.height, jpg.result.blocks.length], [160, 120, 1]);
  assert.deepEqual(j.claude.calls[0].image, { mediaType: 'image/jpeg', base64: JPEG.toString('base64') });
  assert.ok(j.renderer.calls[0].buffer.equals(JPEG));
  assert.equal(j.renderer.calls[0].mediaType, 'image/jpeg');
  assert.equal(j.fetcher.calls.length, 0);
});

test('translateImage（網址）：log 行尾多 src=url，其餘欄位不變', async () => {
  const { deps, logs } = makeDeps();
  await translateImage(body(), deps).promise;
  assert.ok(logs.some((l) => /圖片翻譯 task=image model=opus urlHost=img\.example\.com bytes=\d+ dims=1200x800 blocks=8 cached=false durationMs=\d+ retried=false downloadMs=\d+ queueMs=\d+ claudeMs=\d+ renderMs=\d+ result=ok src=url$/.test(l)), logs.join('\n'));
});

test('translateImage（內容）：宣告的 mediaType 和內容不符、解不出標頭、GIF 當 PNG 送 → IMAGE_UNSUPPORTED 415（不呼叫 claude）；太大的尺寸 → IMAGE_TOO_LARGE', async () => {
  const gif = Buffer.from('GIF89a\x10\x00\x10\x00\x00\x00\x00;', 'latin1');
  const huge = Buffer.from(SAMPLE); huge.writeUInt32BE(5000, 16);
  for (const [label, b, code] of [
    ['PNG 宣告成 JPEG', contentBody(SAMPLE, { mediaType: 'image/jpeg' }), 'IMAGE_UNSUPPORTED'],
    ['JPEG 宣告成 PNG', contentBody(JPEG), 'IMAGE_UNSUPPORTED'],
    ['不是圖', contentBody(Buffer.from('QZNOTANIMAGE-bytes')), 'IMAGE_UNSUPPORTED'],
    ['GIF 當 PNG', contentBody(gif), 'IMAGE_UNSUPPORTED'],
    ['尺寸超過', contentBody(huge), 'IMAGE_TOO_LARGE'],
  ]) {
    const { deps, claude, fetcher } = makeDeps();
    await assert.rejects(translateImage(b, deps).promise, (e) => {
      assert.equal(e.code, code, label);
      return true;
    });
    assert.equal(claude.calls.length, 0, label);
    assert.equal(fetcher.calls.length, 0, label);
    assert.equal(imageStats(deps.queue).jobs, 0, label);
  }
});

test('translateImage（內容）：同一份內容並發 → 共用一份工作（去重鍵是內容雜湊、不看 pageOrigin）；之後同內容走網址也命中內容快取；不同內容各做各的', async () => {
  const claude = fakeClaude({ hold: true });
  const { deps, fetcher, logs } = makeDeps({ claude });
  const jobs = [translateImage(contentBody(), deps), translateImage(contentBody(SAMPLE, { pageOrigin: 'https://another.example' }), deps)];
  assert.equal(imageStats(deps.queue).jobs, 1, '同內容只有一份工作');
  assert.equal(logs.filter((l) => /圖片翻譯共用進行中工作/.test(l)).length, 1);
  const other = translateImage(contentBody(OTHER), deps);
  assert.equal(imageStats(deps.queue).jobs, 2, '不同內容另開一份');
  await until(() => claude.calls.length === 2, '兩份 claude');
  claude.open();
  const outs = await Promise.all([...jobs, other].map((j) => j.promise));
  assert.deepEqual(outs[0].result, outs[1].result);
  assert.equal(claude.calls.length, 2);
  const viaUrl = await translateImage(body(), deps).promise;
  assert.equal(viaUrl.cached, true, '同內容走網址命中內容快取');
  assert.equal(fetcher.calls.length, 1);
  const again = await translateImage(contentBody(), deps).promise;
  assert.equal(again.cached, true);
  assert.equal(claude.calls.length, 2);
});

test('translateImage（內容）：取消唯一的等待者 → 收掉工作（等 claude 時取消排隊）；名額還回', async () => {
  const claude = fakeClaude({ hold: true });
  const { deps } = makeDeps({ claude, concurrency: 1 });
  const third = Buffer.from(SAMPLE); third[third.length - 30] ^= 0x55;
  const running = [translateImage(contentBody(), deps), translateImage(contentBody(OTHER), deps)];
  await until(() => claude.calls.length === 2, '兩份在跑（urgent 可多跑一個）');
  const queued = translateImage(contentBody(third), deps);
  await until(() => deps.queue.getStats().pending === 1, '第三份排隊');
  assert.equal(queued.cancel(), true);
  await assert.rejects(queued.promise, (e) => e.code === 'CANCELLED');
  assert.equal(imageStats(deps.queue).jobs, 2);
  claude.open();
  await Promise.all(running.map((r) => r.promise));
  assert.equal(claude.calls.length, 2, '排隊中被取消的沒有呼叫 claude');
  await until(() => imageStats(deps.queue).jobs === 0, '收乾淨');
});

test('收尾：所有 log 都不含完整網址、路徑、查詢字串、網頁路徑、圖片內容', () => {
  const b64 = SAMPLE.toString('base64').slice(0, 40);
  for (const logs of allLogs) {
    const all = logs.join('\n');
    for (const s of ['QZPATH', 'QZQUERY', 'QZPAGEPATH', 'https://', b64, '譯:新発売', RENDERED_B64.slice(0, 16)]) assert.ok(!all.includes(s), `log 含 ${s}\n${all}`);
  }
});
