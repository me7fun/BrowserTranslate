'use strict';
// 漫畫頁兩段式（plans/yakuru-manga-two-stage.md 第 3 階段）：image-manga.js 的解碼、快取鍵、行程包裝，以及 image.js 的漫畫路線
// （偵測 → claude 只讀字翻譯 → 漫畫畫法）、退回一段式、各種 partial、三把快取鍵、取消、關機、維護鎖。
// 大部分用注入的替身（下載器、claude、偵測器、兩種畫法都不啟動行程）；行程層級（逾時、取消要結束行程、版本不符）用
// test-fixtures/fake-manga.js；HTTP 一條用 fake-claude.js 的漫畫回覆模式；真 Python 的端到端有 venv 才跑。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

const {
  translateImage, imageStats, imageCacheKey, imageRenderCacheKey, loadMangaSystemPrompt, loadSystemPrompt, LEGACY_MAX_BLOCKS,
} = require('../image');
const imageManga = require('../image-manga');
const imageRender = require('../image-render');
const { renderError } = imageRender;
const { parseImageHeader, ImageError } = require('../image-fetch');
const { createCache } = require('../cache');
const { TaskQueue } = require('../queue');
const { TranslationHistory } = require('../history');
const { defaultConfig, deepMerge } = require('../config');

const {
  DETECT_VERSION, MANGA_PROMPT_VERSION, MANGA_RENDER_VERSION, decodeMangaOutput, buildMangaPrompt,
  mangaRouteCacheKey, mangaCacheKey, mangaRenderCacheKey, createDetector, createMangaRenderer,
} = imageManga;

const FIXDIR = path.join(__dirname, 'fixtures');
const SAMPLE = fs.readFileSync(path.join(FIXDIR, 'image-sample.png'));   // 1200×800（不是漫畫）
const TRUTH = JSON.parse(fs.readFileSync(path.join(FIXDIR, 'image-sample.truth.json'), 'utf8'));
const MANGA_PAGE = fs.readFileSync(path.join(FIXDIR, 'manga-page.png'));   // 760×1100 合成漫畫頁
const FAKE_MANGA = path.join(__dirname, '..', 'test-fixtures', 'fake-manga.js');
const FAKE_CLAUDE = path.join(__dirname, '..', 'test-fixtures', 'fake-claude.js');
const W = 1200;
const H = 800;
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');

let root;
const allLogs = [];
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-image-manga-')); });
test.after(() => {
  fs.rmSync(root, { recursive: true, force: true });
  imageRender.setRendererForTests(null);
  imageManga.setMangaForTests(null);
});

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
async function until(cond, label, timeoutMs = 8000) {
  const end = Date.now() + timeoutMs;
  while (!(await cond())) {
    if (Date.now() > end) throw new Error(`等待逾時：${label}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}
async function rejectsCode(p, code) {
  let err = null;
  try { await p; } catch (e) { err = e; }
  assert.ok(err, `應該丟出 ${code}`);
  assert.equal(err.code, code, String(err && err.stack));
  return err;
}

// ---------------------------------------------------------------------------
// 替身
// ---------------------------------------------------------------------------

// 下載器：behaviors[url] = Buffer（預設 SAMPLE）｜'hang'
function fakeFetcher(behaviors = {}) {
  const calls = [];
  const fn = (url, opts) => {
    calls.push({ url, opts });
    const b = behaviors[url];
    return new Promise((resolve, reject) => {
      if (opts.signal) opts.signal.addEventListener('abort', () => reject(new ImageError('IMAGE_FETCH_ABORTED')), { once: true });
      if (b === 'hang') return;
      setImmediate(() => resolve({ buffer: Buffer.isBuffer(b) ? b : SAMPLE, mediaType: 'image/png', width: W, height: H }));
    });
  };
  return { fn, calls };
}

// 一段式的回覆（TRUTH 的 8 塊）
const oneStageData = () => ({ blocks: TRUTH.blocks.map((b) => ({ box: b.box, dir: 'h', src: b.text, dst: `譯:${b.text}` })) });
const allSay = (n) => ({ items: Array.from({ length: n }, (_, i) => [i + 1, `原${i + 1}`, `譯${i + 1}`, 'say']), unboxed: 0 });

// claude：使用者訊息有 regions=N（漫畫路線）就回 manga(n)（預設每個編號一筆 say），否則回一段式的 8 塊。
// hold 時等 open() 才回；回之前先照 opts.validate 驗（同 runClaudeImageJson：驗不過會重試，這裡直接丟 SCHEMA_MISMATCH）
function fakeClaude({ hold = false, manga = allSay, error } = {}) {
  const calls = [];
  let opened = !hold;
  const waiting = [];
  const fn = async (opts) => {
    calls.push(opts);
    if (!opened) await new Promise((r) => waiting.push(r));
    if (error) throw error;
    const m = /regions=(\d+)/.exec(opts.prompt);
    const data = m ? manga(Number(m[1])) : oneStageData();
    opts.validate(data);
    return { data, retried: false, rawEnvelope: { usage: { input_tokens: 1000, output_tokens: 100 } }, durationMs: 1 };
  };
  return { fn, calls, mangaCalls: () => calls.filter((c) => /regions=\d+/.test(c.prompt)), open: () => { opened = true; for (const r of waiting.splice(0)) r(); } };
}

// 一段式的畫法
const RENDERED_B64 = Buffer.from('QZONESTAGE-rendered').toString('base64');
function fakeRenderer({ unavailable = false } = {}) {
  const calls = [];
  return {
    calls,
    r: {
      available: () => !unavailable,
      render: async (opts) => { calls.push(opts); return { mediaType: 'image/png', base64: RENDERED_B64, stats: { blocks: opts.blocks.length } }; },
    },
  };
}

// 偵測器：result 'manga'（regions 塊）｜'not-manga'｜Error；hold 時等 open()；照 signal 中止（丟 CANCELLED）、照 blocked 擋（同真的呼叫器）
const MARKED_B64 = Buffer.concat([SAMPLE, Buffer.from('QZMARKED')]).toString('base64');
const regionsFor = (n) => Array.from({ length: n }, (_, k) => ({
  id: k + 1, box: [1 + (k % 100) * 11, 1 + Math.floor(k / 100) * 30, 1 + (k % 100) * 11 + 9, 1 + Math.floor(k / 100) * 30 + 25], dir: k % 2 ? 'h' : 'v', kind: 'bubble',
}));
function fakeDetector({ result = 'manga', regions = 3, hold = false, why = 'color' } = {}) {
  const calls = [];
  let opened = !hold;
  const waiting = [];
  const d = {
    available: () => true,
    detect: (opts) => new Promise((resolve, reject) => {
      calls.push(opts);
      if (opts.signal) {
        if (opts.signal.aborted) { reject(renderError('CANCELLED', 'aborted')); return; }
        opts.signal.addEventListener('abort', () => reject(renderError('CANCELLED', 'aborted')), { once: true });
      }
      if (typeof opts.blocked === 'function' && opts.blocked()) { reject(renderError('COMPONENT_MAINTENANCE', 'maintenance')); return; }
      const go = () => {
        if (result instanceof Error) reject(result);
        else if (result === 'not-manga') resolve({ manga: false, why, ms: 3 });
        else resolve({ manga: true, why: null, regions: regionsFor(regions), marked: { mediaType: 'image/png', base64: MARKED_B64 }, ms: 5 });
      };
      if (opened) setImmediate(go); else waiting.push(go);
    }),
  };
  return { d, calls, open: () => { opened = true; for (const f of waiting.splice(0)) f(); }, setResult: (v) => { result = v; } };
}

// 漫畫畫法：stats＝{ items, regions, drawn, missed:0, unmatched:0, ...stats }
const MANGA_RENDERED_B64 = Buffer.from('QZMANGA-rendered').toString('base64');
function fakeMangaRenderer({ regions = 3, stats = {}, error, hold = false } = {}) {
  const calls = [];
  let opened = !hold;
  const waiting = [];
  const r = {
    available: () => true,
    render: (opts) => new Promise((resolve, reject) => {
      calls.push(opts);
      if (opts.signal) opts.signal.addEventListener('abort', () => reject(renderError('CANCELLED', 'aborted')), { once: true });
      const go = () => (error ? reject(error) : resolve({
        mediaType: 'image/png', base64: MANGA_RENDERED_B64,
        stats: { items: opts.items.length, regions, drawn: opts.items.length, missed: 0, unmatched: 0, ...stats },
      }));
      if (opened) setImmediate(go); else waiting.push(go);
    }),
  };
  return { r, calls, open: () => { opened = true; for (const f of waiting.splice(0)) f(); }, setError: (v) => { error = v; } };
}

let seq = 0;
function makeDeps({
  settings = {}, fetcher = fakeFetcher(), claude = fakeClaude(), renderer = fakeRenderer(), detector = fakeDetector(),
  mangaRenderer = fakeMangaRenderer(), manga, maintenance, signal, cache,
} = {}) {
  seq += 1;
  const cfg = deepMerge(defaultConfig(), { token: 'x'.repeat(64), ...settings });
  const logs = [];
  allLogs.push(logs);
  const log = { info: (m) => logs.push(String(m)), warn: (m) => logs.push(String(m)) };
  const ctl = new AbortController();
  const deps = {
    store: { get: () => cfg },
    cache: cache || createCache(path.join(root, `cache-${seq}`)),
    queue: new TaskQueue({ maxConcurrency: 2 }),
    history: new TranslationHistory(20),
    log,
    ensureIsolation: async () => {},
    claudeOptions: { signal: signal || ctl.signal },
    fetchImage: fetcher.fn,
    runClaude: claude.fn,
    renderer: renderer.r,
    manga: manga || { detector: detector.d, renderer: mangaRenderer.r },
  };
  if (maintenance) deps.maintenance = maintenance;
  return { deps, cfg, logs, fetcher, claude, renderer, detector, mangaRenderer, ctl };
}

let urlSeq = 0;
const newUrl = () => `https://img.example.com/QZPATH-${(urlSeq += 1)}.png?sig=QZQUERY`;
const body = (url = newUrl(), extra = {}) => ({ url, targetLang: 'zh-TW', pageOrigin: 'https://page.example/QZPAGE', maxBlocks: 200, ...extra });
const run = (b, deps) => translateImage(b, deps).promise;

// 這張圖的五把鍵（一段式兩把、漫畫三把）
function keysOf(buf = SAMPLE, { model = 'opus', targetLang = 'zh-TW', thinking = false } = {}) {
  const a = { imageHash: sha256(buf), targetLang, model, thinking };
  return {
    oneText: imageCacheKey(a), oneRender: imageRenderCacheKey(a),
    route: mangaRouteCacheKey(a), mText: mangaCacheKey(a), mRender: mangaRenderCacheKey(a),
  };
}
const has = async (cache, key) => Boolean(await cache.get(key));

// ---------------------------------------------------------------------------
// decodeMangaOutput
// ---------------------------------------------------------------------------

const R3 = regionsFor(3);

test('decodeMangaOutput：合法輸出 → items 照編號排、unboxed；合法的空 items 接受（每個編號都算 missing）；unboxed 省略＝0', () => {
  const out = decodeMangaOutput({ items: [[2, 'ドン', '', 'sfx'], [1, 'おはよう', '早安', 'say'], [3, '', '', 'none']], unboxed: 1 }, R3);
  assert.deepEqual(out, {
    items: [{ id: 1, src: 'おはよう', dst: '早安', cat: 'say' }, { id: 2, src: 'ドン', dst: '', cat: 'sfx' }, { id: 3, src: '', dst: '', cat: 'none' }],
    unboxed: 1, dropped: 0, missing: 0,
  });
  assert.deepEqual(decodeMangaOutput({ items: [] }, R3), { items: [], unboxed: 0, dropped: 0, missing: 3 });
  for (const cat of ['say', 'sfx', 'title', 'none', 'same']) {
    assert.equal(decodeMangaOutput({ items: [[1, 'a', 'b', cat]], unboxed: 0 }, R3).items[0].cat, cat);
  }
});

test('decodeMangaOutput 防呆：cat 是 say 但譯文去空白後是 same（不分大小寫）→ 當成 same（不畫）', () => {
  const out = decodeMangaOutput({ items: [[1, '北海道', 'same', 'say'], [2, 'X', ' SAME\n', 'say'], [3, '原', '譯', 'say']], unboxed: 0 }, R3);
  assert.deepEqual(out.items.map((i) => i.cat), ['same', 'same', 'say']);
  assert.equal(out.dropped, 0);
  assert.deepEqual(imageManga.mangaBlocks(out.items, R3), [{ box: R3[2].box, dir: R3[2].dir, src: '原', dst: '譯' }]);
});

test('decodeMangaOutput：壞的那筆丟掉（編號不在清單、重複、不是整數、cat 不認得、不是字串、say 空白、長度、筆數、合計字數）；訊息不帶模型輸出', () => {
  const M = 'QZMODEL';
  const bad = [
    [9, 'a', 'b', 'say'], [0, 'a', 'b', 'say'], [1.5, 'a', 'b', 'say'], ['1', 'a', 'b', 'say'],
    [1, 'a', 'b', 'bubble'], [1, 5, 'b', 'say'], [1, 'a', null, 'sfx'], [1, ' ', M, 'say'], [1, M, '  ', 'say'],
    [1, 'あ'.repeat(1001), 'b', 'say'], [1, 'a', M.repeat(300), 'say'], [1, 'a', 'b'], [1, 'a', 'b', 'say', 'x'], { id: 1 }, M,
  ];
  for (const e of bad) {
    const out = decodeMangaOutput({ items: [e, [2, '原', '譯', 'say']], unboxed: 0 }, R3);
    assert.equal(out.dropped, 1, JSON.stringify(e).slice(0, 60));
    assert.deepEqual(out.items.map((i) => i.id), [2]);
    assert.equal(out.missing, 2);
  }
  // 重複的編號：第二筆丟掉
  assert.equal(decodeMangaOutput({ items: [[1, 'a', 'b', 'say'], [1, 'c', 'd', 'say']] }, R3).dropped, 1);
  // 筆數超過偵測框數：多的丟掉（先到先收）
  assert.equal(decodeMangaOutput({ items: [[1, 'a', 'b', 'say'], [2, 'a', 'b', 'say']] }, R3.slice(0, 1)).dropped, 1);
  // say 的原文＋譯文合計超過 40000 字：之後的 say 丟掉（sfx 等不算）
  const big = Array.from({ length: 25 }, (_, i) => [i + 1, 'a'.repeat(1000), 'b'.repeat(1000), 'say']);
  const r25 = regionsFor(25);
  const o = decodeMangaOutput({ items: big }, r25);
  assert.equal(o.items.length, 20);
  assert.equal(o.dropped, 5);
  // 一筆合格的都沒有 → 丟錯（走重試）；結構壞掉 → 丟錯；unboxed 不合 → 丟錯；訊息不帶模型輸出
  for (const [raw, re] of [
    [{ items: [[9, M, M, 'say']] }, /沒有任何一筆合格/], [{ items: 'x' }, /items 必須是陣列/], [{ blocks: [] }, /items 必須是陣列/],
    [[], /必須是一個 JSON 物件/], [null, /必須是一個 JSON 物件/],
    [{ items: [], unboxed: -1 }, /unboxed/], [{ items: [], unboxed: 1.5 }, /unboxed/], [{ items: [], unboxed: '2' }, /unboxed/], [{ items: [], unboxed: 201 }, /unboxed/],
  ]) {
    assert.throws(() => decodeMangaOutput(raw, R3), (e) => { assert.match(e.message, re); assert.ok(!e.message.includes(M)); return true; });
  }
  assert.equal(decodeMangaOutput({ items: [], unboxed: 200 }, R3).unboxed, 200);
});

test('decodeMangaOutput：空白判斷和 Python 的 str.strip() 同一組字元——say 的譯文或原文只有 \\u0085、\\u001c–\\u001f（JS 的 trim 不算空白）→ 那筆丟掉、標 partial', () => {
  for (const ch of ['\u0085', '\u001c', '\u001d', '\u001e', '\u001f', ' \u0085\u001f\n']) {
    const code = [...ch].map((c) => c.charCodeAt(0).toString(16)).join(',');
    const dst = decodeMangaOutput({ items: [[1, '原', ch, 'say'], [2, '原', '譯', 'say']], unboxed: 0 }, R3);
    assert.equal(dst.dropped, 1, `dst ${code}`);
    assert.deepEqual(dst.items.map((i) => i.id), [2]);
    const src = decodeMangaOutput({ items: [[1, ch, '譯', 'say'], [2, '原', '譯', 'say']], unboxed: 0 }, R3);
    assert.equal(src.dropped, 1, `src ${code}`);
    // 防呆的 same 也用同一組空白
    assert.equal(decodeMangaOutput({ items: [[1, '原', `${ch}same${ch}`, 'say']] }, R3).items[0].cat, 'same', `same ${code}`);
  }
  // 前後的空白去掉後還有字的照收
  assert.equal(decodeMangaOutput({ items: [[1, '原', '\u0085譯', 'say']] }, R3).dropped, 0);
});

test('validateRegions／checkDetectOutput：id 1..N 連號、box 在圖內的整數、dir、kind；版本不符、標號圖不合（寬高不同、不是圖）→ 偵測失敗', () => {
  const wh = { width: W, height: H };
  assert.deepEqual(imageManga.validateRegions([{ id: 1, box: [0, 0, 1200, 800], dir: 'v', kind: 'free', font: 20 }], wh),
    [{ id: 1, box: [0, 0, 1200, 800], dir: 'v', kind: 'free' }]);
  for (const r of [[], [{ id: 2, box: [0, 0, 1, 1], dir: 'v', kind: 'bubble' }], [{ id: 1, box: [0, 0, 1201, 1], dir: 'v', kind: 'bubble' }],
    [{ id: 1, box: [0, 0, 1.5, 1], dir: 'v', kind: 'bubble' }], [{ id: 1, box: [5, 0, 5, 1], dir: 'v', kind: 'bubble' }],
    [{ id: 1, box: [0, 0, 1, 1], dir: 'x', kind: 'bubble' }], [{ id: 1, box: [0, 0, 1, 1], dir: 'v', kind: 'sfx' }], regionsFor(201)]) {
    assert.throws(() => imageManga.validateRegions(r, wh), JSON.stringify(r).slice(0, 60));
  }
  const ok = { ok: true, version: DETECT_VERSION, manga: true, why: null, regions: regionsFor(2), marked: { mediaType: 'image/png', base64: MARKED_B64 }, ms: 4 };
  assert.equal(imageManga.checkDetectOutput(ok, wh).regions.length, 2);
  assert.deepEqual(imageManga.checkDetectOutput({ ok: true, version: DETECT_VERSION, manga: false, why: 'color' }, wh), { manga: false, why: 'color', ms: null });
  const other = fs.readFileSync(path.join(FIXDIR, 'manga-page.png')).toString('base64');
  for (const [res, reason] of [
    [{ ...ok, version: 'detect-v0' }, 'detector-version'], [{ ...ok, manga: 'yes' }, 'bad-output'], [{ ...ok, regions: [] }, 'bad-regions'],
    [{ ...ok, marked: { mediaType: 'image/png', base64: other } }, 'bad-marked'], [{ ...ok, marked: { mediaType: 'image/png', base64: 'QUFB' } }, 'bad-marked'],
    [{ ...ok, marked: { mediaType: 'image/gif', base64: MARKED_B64 } }, 'bad-marked'], [{ ...ok, marked: null }, 'bad-marked'],
  ]) {
    assert.throws(() => imageManga.checkDetectOutput(res, wh), (e) => e.code === 'IMAGE_RENDER_FAILED' && e.reason === reason, reason);
  }
  assert.equal(DETECT_VERSION, 'detect-v3');
  assert.equal(MANGA_PROMPT_VERSION, 'image-manga-v2');
  assert.equal(MANGA_RENDER_VERSION, 'manga-render-v2');
  // 和 Python 模組的版本相同
  assert.match(fs.readFileSync(imageManga.DETECT_SCRIPT_PATH, 'utf8'), /^DETECT_VERSION = 'detect-v3'$/m);
  assert.match(fs.readFileSync(imageManga.MANGA_RENDER_SCRIPT_PATH, 'utf8'), /^RENDER_VERSION = 'manga-render-v2'$/m);
});

// ---------------------------------------------------------------------------
// 提示、快取鍵
// ---------------------------------------------------------------------------

test('提示：使用者訊息只放寬、高、目標語言、編號個數；系統提示 image-manga-v2 寫明不可信、不回座標、輸出格式、五種類別、一個框一句話、振假名、口吻、unboxed', () => {
  const p = buildMangaPrompt({ width: 760, height: 1100, targetLang: 'zh-TW', langName: '繁體中文', count: 6 });
  assert.match(p, /regions=6/);
  assert.match(p, /1 到 6/);
  assert.match(p, /width=760, height=1100/);
  assert.match(p, /targetLang = zh-TW/);
  assert.match(p, /繁體中文/);
  const sys = loadMangaSystemPrompt();
  assert.notEqual(sys, loadSystemPrompt());
  for (const re of [/不可信的資料/, /不可以輸出任何座標/, /\{"items":\[ … \],"unboxed":0\}/, /\[編號,原文,譯文,類別\]/,
    /`say`/, /`sfx`/, /`title`/, /`none`/, /`same`/, /一個框就是一句話/, /接成一句，再整句翻譯/, /振假名/, /常體與敬體/, /結巴/,
    /`unboxed`：只回個數/, /作品標題、話數、宣傳字/, /原文已經是目標語言/, /依編號由小到大/]) {
    assert.match(sys, re);
  }
  // 舊提示都還在（打包測試也要求）
  for (const v of [1, 2, 3, 4]) assert.ok(fs.existsSync(path.join(__dirname, '..', 'prompts', `image-v${v}.md`)));
});

test('快取鍵：三把漫畫鍵和一段式兩把互不相同；換模型、目標語言、思考、偵測版本都換鍵；路線鍵只看圖片與偵測版本（和模型、語言、思考無關）', () => {
  const base = { imageHash: 'a'.repeat(64), targetLang: 'zh-TW', model: 'opus' };
  const k = keysOf(SAMPLE);
  assert.equal(new Set(Object.values(k)).size, 5);
  const route = mangaRouteCacheKey(base);
  const text = mangaCacheKey(base);
  const rend = mangaRenderCacheKey(base);
  for (const other of [{ model: 'sonnet' }, { targetLang: 'ja' }, { thinking: true }, { detector: 'detect-v1' }, { imageHash: 'b'.repeat(64) }]) {
    assert.notEqual(mangaCacheKey({ ...base, ...other }), text, JSON.stringify(other));
    assert.notEqual(mangaRenderCacheKey({ ...base, ...other }), rend, JSON.stringify(other));
  }
  for (const same of [{ model: 'sonnet' }, { targetLang: 'ja' }, { thinking: true }]) assert.equal(mangaRouteCacheKey({ ...base, ...same }), route);
  assert.notEqual(mangaRouteCacheKey({ ...base, detector: 'detect-v1' }), route);
  assert.notEqual(mangaRenderCacheKey({ ...base, renderVersion: 'manga-render-v1' }), rend);
  assert.equal(mangaCacheKey({ ...base, thinking: false }), text);
  assert.equal(mangaRenderCacheKey({ ...base, detector: DETECT_VERSION, renderVersion: MANGA_RENDER_VERSION }), rend);
});

// ---------------------------------------------------------------------------
// 第 5 階段：換欄記號「|」、unboxed 照寫快取、版本換了舊快取不命中
// ---------------------------------------------------------------------------

test('提示 image-manga-v2：say 的譯文用半形「|」標可換欄的位置（只用在 say）；unboxed 寫明只算人物說的話與旁白，章名、話數、作者名、招牌、商標、頁碼、擬聲不算；舊提示 image-manga-v1 還在', () => {
  const sys = loadMangaSystemPrompt();
  assert.match(sys, /## 換行記號 `\|`/);
  assert.match(sys, /半形直線 `\|`/);
  assert.match(sys, /`\|` 只用在 `say` 的譯文裡/);
  assert.match(sys, /"千鳥妳就\|跟著鳩野，\|把外場的\|工作\|學起來～"/);
  const unb = sys.slice(sys.indexOf('## 框外的字'));
  assert.ok(sys.includes('## 框外的字'));
  for (const w of ['章名', '話數', '作者名', '招牌', '商標', '頁碼', '擬聲']) assert.ok(/不算：[^\n]*/.exec(unb)[0].includes(w), `unboxed 不算的清單有「${w}」`);
  assert.match(unb, /拿不準算不算的，不要算/);
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'prompts', 'image-manga-v1.md')), '舊提示留著');
});

test('decodeMangaOutput／mangaBlocks：say 的譯文帶「|」——解碼後照留（畫法要用）、回應的 dst 去掉「|」；去掉「|」後是空白 → 那筆丟掉；去掉「|」後是 same → 當成 same', () => {
  const out = decodeMangaOutput({ items: [[1, 'おはよう', '早|安|啊', 'say'], [2, 'X', ' | ', 'say'], [3, '北海道', 'same|', 'say']], unboxed: 0 }, R3);
  assert.deepEqual(out.items, [{ id: 1, src: 'おはよう', dst: '早|安|啊', cat: 'say' }, { id: 3, src: '北海道', dst: 'same|', cat: 'same' }]);
  assert.equal(out.dropped, 1, '只有「|」的譯文丟掉');
  assert.deepEqual(imageManga.mangaBlocks(out.items, R3), [{ box: R3[0].box, dir: R3[0].dir, src: 'おはよう', dst: '早安啊' }]);
  assert.equal(decodeMangaOutput({ items: [[1, 'a', '||', 'say'], [2, 'b', '走|吧', 'say']] }, R3).dropped, 1);
  assert.throws(() => decodeMangaOutput({ items: [[1, 'a', '|', 'say']] }, R3), /沒有任何一筆合格/);
  assert.equal(decodeMangaOutput({ items: [[1, 'a', '|SAME |', 'say']] }, R3).items[0].cat, 'same');
});

test('漫畫路線：譯文帶「|」→ 畫法收到帶「|」的譯文、回應的 blocks 不帶「|」；文字快取存帶「|」的；快取命中回應也不帶「|」；「same|」不畫', async () => {
  const t = makeDeps({ claude: fakeClaude({ manga: () => ({ items: [[1, '原1', '走|吧', 'say'], [2, '原2', '好|的|啦', 'say'], [3, '原3', 'SAME|', 'say']], unboxed: 0 }) }) });
  const r = await run(body(), t.deps);
  assert.equal(r.result.partial, undefined);
  assert.deepEqual(r.result.blocks.map((b) => b.dst), ['走吧', '好的啦']);
  assert.deepEqual(t.mangaRenderer.calls[0].items, [{ id: 1, dst: '走|吧' }, { id: 2, dst: '好|的|啦' }]);
  const k = keysOf();
  assert.deepEqual((await t.deps.cache.get(k.mText)).data.items.map((x) => x[2]), ['走|吧', '好|的|啦', 'SAME|']);
  assert.ok(await has(t.deps.cache, k.mRender));
  const again = await run(body(), t.deps);
  assert.equal(again.cached, true);
  assert.deepEqual(again.result, r.result);
  // 只剩文字快取：畫法再收到帶「|」的譯文，回應照樣不帶
  await t.deps.cache.remove(k.mRender);
  const third = await run(body(), t.deps);
  assert.equal(t.claude.calls.length, 1);
  assert.deepEqual(t.mangaRenderer.calls[1].items, [{ id: 1, dst: '走|吧' }, { id: 2, dst: '好|的|啦' }]);
  assert.deepEqual(third.result.blocks.map((b) => b.dst), ['走吧', '好的啦']);
  // 只有「|」的譯文：丟筆 → partial、兩把快取都不寫
  const u = makeDeps({ claude: fakeClaude({ manga: () => ({ items: [[1, '原1', '|', 'say'], [2, '原2', '走|吧', 'say'], [3, '原3', '', 'sfx']], unboxed: 0 }) }) });
  const ru = await run(body(), u.deps);
  assert.equal(ru.result.partial, true);
  assert.deepEqual(ru.result.blocks.map((b) => b.dst), ['走吧']);
  for (const key of [k.mText, k.mRender]) assert.equal(await has(u.deps.cache, key), false);
});

test('unboxed>0（框外還有台詞，沒有丟筆、沒有漏編號）→ 回應標 partial；文字與譯圖快取都寫、內容帶 unboxed；再來命中：不偵測、不呼叫 claude、不畫圖，回應照樣標 partial；只剩文字快取：只畫圖、照樣 partial', async () => {
  const t = makeDeps({ claude: fakeClaude({ manga: (n) => ({ ...allSay(n), unboxed: 2 }) }) });
  const r = await run(body(), t.deps);
  assert.equal(r.result.partial, true);
  assert.deepEqual(Object.keys(r.result).sort(), ['blocks', 'height', 'partial', 'rendered', 'width'], '回應不帶 unboxed 欄位');
  const k = keysOf();
  assert.equal((await t.deps.cache.get(k.mText)).data.unboxed, 2);
  assert.equal((await t.deps.cache.get(k.mRender)).data.unboxed, 2);
  const again = await run(body(), t.deps);
  assert.equal(again.cached, true);
  assert.equal(again.result.partial, true, '快取命中也標 partial');
  assert.deepEqual(again.result, r.result);
  assert.deepEqual([t.detector.calls.length, t.claude.calls.length, t.mangaRenderer.calls.length], [1, 1, 1]);
  assert.match(t.logs.join('\n'), /圖片翻譯 task=image route=manga .*cached=false.*partial=true unboxed=2/);
  await t.deps.cache.remove(k.mRender);
  const third = await run(body(), t.deps);
  assert.equal(third.result.partial, true);
  assert.deepEqual([t.detector.calls.length, t.claude.calls.length, t.mangaRenderer.calls.length], [1, 1, 2]);
  assert.equal((await t.deps.cache.get(k.mRender)).data.unboxed, 2, '譯圖快取重新寫回、帶 unboxed');
  // 譯圖快取的 unboxed 壞掉（不是 0 到 200 的整數）→ 當作沒有
  for (const bad of [-1, 1.5, '2', 201]) {
    const hit = await t.deps.cache.get(k.mRender);
    await t.deps.cache.set(k.mRender, { ...hit, data: { ...hit.data, unboxed: bad } });
    const n = t.mangaRenderer.calls.length;
    await run(body(), t.deps);
    assert.equal(t.mangaRenderer.calls.length, n + 1, `unboxed=${JSON.stringify(bad)} 不算命中`);
  }
  // 丟筆＋unboxed、漏編號＋unboxed：照舊兩把都不寫
  for (const manga of [() => ({ items: [[1, 'a', 'b', 'say'], [2, 'a', 'b', 'bogus'], [3, 'c', 'd', 'say']], unboxed: 1 }),
    () => ({ items: [[1, 'a', 'b', 'say'], [2, 'c', 'd', 'say']], unboxed: 1 })]) {
    const u = makeDeps({ claude: fakeClaude({ manga }) });
    assert.equal((await run(body(), u.deps)).result.partial, true);
    for (const key of [k.mText, k.mRender]) assert.equal(await has(u.deps.cache, key), false);
  }
});

test('提示 image-manga-v2：類別 cut（框只框到一段話的一部分、一個框裡有兩段不相干的字）不翻、譯文空字串；只有邊緣切到一點點才照整段讀；框外的字不可以併進任何一個框', () => {
  const sys = loadMangaSystemPrompt();
  assert.match(sys, /- `cut`：框和字對不上/);
  assert.match(sys, /框只框到一段話的一部分/);
  assert.match(sys, /一個框裡有兩段不相干的字/);
  assert.match(sys, /`cut`：原文照框裡看得到的字寫，譯文給空字串/);
  assert.match(sys, /只有字比框多出一點點（框的邊切到字的邊緣）時，才照整段完整讀出/);
  assert.match(sys, /框外的字不可以併進任何一個框的原文或譯文/);
  assert.match(sys, /上面六種之一/);
});

test('decodeMangaOutput：類別 cut 照收（譯文不是空字串也照樣是 cut）；mangaBlocks 不給腳本 cut 的框', () => {
  const out = decodeMangaOutput({ items: [[1, '俺は愛す', '', 'cut'], [2, '汚い唾を', '骯髒', 'cut'], [3, '原', '譯', 'say']], unboxed: 0 }, R3);
  assert.deepEqual(out.items.map((i) => i.cat), ['cut', 'cut', 'say']);
  assert.equal(out.dropped, 0);
  assert.deepEqual(imageManga.mangaBlocks(out.items, R3), [{ box: R3[2].box, dir: R3[2].dir, src: '原', dst: '譯' }]);
});

test('cut（框和字對不上）→ 那個框不送進畫法（不擦不寫）、回應標 partial；文字與譯圖快取照寫、內容帶 cut；再來命中仍 partial；只剩文字快取時只畫圖、仍 partial；log 有 cut=n', async () => {
  const t = makeDeps({ claude: fakeClaude({ manga: () => ({ items: [[1, '俺は愛す', '', 'cut'], [2, '汚い唾を', '骯髒', 'cut'], [3, '原3', '走|吧', 'say']], unboxed: 0 }) }) });
  const r = await run(body(), t.deps);
  assert.equal(r.result.partial, true);
  assert.deepEqual(Object.keys(r.result).sort(), ['blocks', 'height', 'partial', 'rendered', 'width'], '回應不帶 cut 欄位');
  assert.deepEqual(r.result.blocks.map((b) => b.dst), ['走吧']);
  assert.deepEqual(t.mangaRenderer.calls[0].items, [{ id: 3, dst: '走|吧' }], 'cut 的框不送進畫法');
  const k = keysOf();
  assert.deepEqual((await t.deps.cache.get(k.mText)).data.items.map((x) => x[3]), ['cut', 'cut', 'say']);
  assert.equal((await t.deps.cache.get(k.mRender)).data.cut, 2);
  const all = t.logs.join('\n');
  assert.match(all, /翻譯結束 task=image route=manga .* cut=2/);
  assert.match(all, /圖片翻譯 task=image route=manga .*cached=false.*partial=true cut=2/);
  const again = await run(body(), t.deps);
  assert.equal(again.cached, true);
  assert.equal(again.result.partial, true, '快取命中也標 partial');
  assert.deepEqual(again.result, r.result);
  assert.deepEqual([t.detector.calls.length, t.claude.calls.length, t.mangaRenderer.calls.length], [1, 1, 1]);
  await t.deps.cache.remove(k.mRender);
  const third = await run(body(), t.deps);
  assert.equal(third.result.partial, true);
  assert.deepEqual([t.detector.calls.length, t.claude.calls.length, t.mangaRenderer.calls.length], [1, 1, 2]);
  assert.deepEqual(t.mangaRenderer.calls[1].items, [{ id: 3, dst: '走|吧' }]);
  assert.equal((await t.deps.cache.get(k.mRender)).data.cut, 2);
  // 譯圖快取的 cut 壞掉（不是 0 到 200 的整數）→ 當作沒有
  for (const bad of [-1, 1.5, '2', 201]) {
    const hit = await t.deps.cache.get(k.mRender);
    await t.deps.cache.set(k.mRender, { ...hit, data: { ...hit.data, cut: bad } });
    const n = t.mangaRenderer.calls.length;
    await run(body(), t.deps);
    assert.equal(t.mangaRenderer.calls.length, n + 1, `cut=${JSON.stringify(bad)} 不算命中`);
  }
  // 全部都是 cut（沒有 say）：退回一段式（見「say 一筆都沒有」那條）
  const u = makeDeps({ claude: fakeClaude({ manga: () => ({ items: [[1, 'a', '', 'cut'], [2, 'b', '', 'sfx'], [3, '', '', 'none']], unboxed: 0 }) }) });
  const ru = await run(body(), u.deps);
  assert.deepEqual(ru.result.rendered, { mediaType: 'image/png', base64: RENDERED_B64 });
  assert.equal(ru.result.partial, undefined);
  assert.equal(u.mangaRenderer.calls.length, 0);
});

test('版本換了：image-manga-v1 的文字快取、manga-render-v1 的譯圖快取都不命中 → 重新偵測、呼叫 claude、畫圖；偵測升版（detect-v1 → 現行），detect-v1 記的「不是漫畫」不再用、現行版本記的照用', async () => {
  const { makeKey } = require('../cache');
  const a = { imageHash: sha256(SAMPLE), targetLang: 'zh-TW' };
  const v1 = {
    route: makeKey({ task: 'image-route', model: 'local', promptVersion: 'image-route-v1', input: { imageHash: a.imageHash, detector: 'detect-v1' } }),
    text: makeKey({ task: 'image', model: 'opus', promptVersion: 'image-manga-v1', input: { ...a, detector: DETECT_VERSION } }),
    render: makeKey({ task: 'image', model: 'opus', promptVersion: 'image-manga-v1', input: { ...a, detector: DETECT_VERSION, renderVersion: 'manga-render-v1' } }),
  };
  // 先跑一次拿到合格的內容，搬到 v1 的鍵上（內容本身合格：鍵對得上就會命中）
  const s = makeDeps();
  await run(body(), s.deps);
  const k = keysOf();
  const text = await s.deps.cache.get(k.mText);
  const rend = await s.deps.cache.get(k.mRender);
  for (const [name, put] of [
    ['render', (c) => c.set(v1.render, { ...rend, promptVersion: 'image-manga-v1' })],
    ['text', (c) => c.set(v1.text, { ...text, promptVersion: 'image-manga-v1' })],
  ]) {
    const t = makeDeps();
    await put(t.deps.cache);
    const r = await run(body(), t.deps);
    assert.equal(r.cached, false, name);
    assert.deepEqual([t.detector.calls.length, t.claude.calls.length, t.mangaRenderer.calls.length], [1, 1, 1], `${name}：v1 的快取不命中`);
  }
  // 偵測升版：detect-v1 記過的「不是漫畫」不再用（框可能變了，重新偵測）；現行版本記的照用——不再偵測、走一段式
  const routeRec = { task: 'image-route', model: 'local', promptVersion: 'image-route-v1', data: { manga: false } };
  const o = makeDeps();
  await o.deps.cache.set(v1.route, routeRec);
  await run(body(), o.deps);
  assert.equal(o.detector.calls.length, 1, 'detect-v1 的路線紀錄不再用');
  const t = makeDeps();
  await t.deps.cache.set(mangaRouteCacheKey({ imageHash: a.imageHash }), routeRec);
  const r = await run(body(), t.deps);
  assert.equal(t.detector.calls.length, 0, '現行偵測版本的路線紀錄照用');
  assert.equal(r.result.rendered.base64, RENDERED_B64, '走一段式');
});

// ---------------------------------------------------------------------------
// 漫畫路線
// ---------------------------------------------------------------------------

test('漫畫路線走通：偵測 → claude 拿標號圖與漫畫提示 → 漫畫畫法拿原圖與 [{id,dst}] → 回應形狀不變（blocks＝每個 say 的偵測框）；寫文字與譯圖快取、紀錄與 log 標 route=manga、不印原文譯文', async () => {
  const t = makeDeps();
  const r = await run(body(), t.deps);
  assert.deepEqual(Object.keys(r.result).sort(), ['blocks', 'height', 'rendered', 'width']);
  assert.equal(r.result.width, W);
  assert.equal(r.result.height, H);
  assert.deepEqual(r.result.blocks, R3.map((g, i) => ({ box: g.box, dir: g.dir, src: `原${i + 1}`, dst: `譯${i + 1}` })));
  assert.deepEqual(r.result.rendered, { mediaType: 'image/png', base64: MANGA_RENDERED_B64 });
  assert.equal(r.cached, false);
  // 偵測拿原圖
  assert.equal(t.detector.calls.length, 1);
  assert.ok(t.detector.calls[0].buffer.equals(SAMPLE));
  assert.equal(t.detector.calls[0].mediaType, 'image/png');
  // claude：標號圖、漫畫系統提示、使用者訊息有編號個數；思考關著照舊帶 MAX_THINKING_TOKENS=0
  assert.equal(t.claude.calls.length, 1);
  const c = t.claude.calls[0];
  assert.deepEqual(c.image, { mediaType: 'image/png', base64: MARKED_B64 });
  assert.equal(c.systemPrompt, loadMangaSystemPrompt());
  assert.match(c.prompt, /regions=3/);
  assert.equal(c.env.MAX_THINKING_TOKENS, '0');
  assert.ok(!c.prompt.includes('QZPATH') && !c.prompt.includes('QZPAGE'));
  // 漫畫畫法：原圖＋只有 say 的 [{id,dst}]；一段式的畫法沒被叫
  assert.equal(t.mangaRenderer.calls.length, 1);
  assert.ok(t.mangaRenderer.calls[0].buffer.equals(SAMPLE));
  assert.deepEqual(t.mangaRenderer.calls[0].items, [{ id: 1, dst: '譯1' }, { id: 2, dst: '譯2' }, { id: 3, dst: '譯3' }]);
  assert.equal(t.mangaRenderer.calls[0].targetLang, 'zh-TW');
  assert.equal(t.renderer.calls.length, 0);
  // 快取：漫畫兩把寫了，路線與一段式兩把都沒寫
  const k = keysOf();
  assert.ok(await has(t.deps.cache, k.mText));
  assert.ok(await has(t.deps.cache, k.mRender));
  for (const key of [k.route, k.oneText, k.oneRender]) assert.equal(await has(t.deps.cache, key), false);
  const text = await t.deps.cache.get(k.mText);
  assert.equal(text.promptVersion, MANGA_PROMPT_VERSION);
  assert.equal(text.data.route, 'manga');
  // 紀錄一筆、標 route=manga；log 標 route=manga、有偵測耗時與框數，不印原文、譯文、網址路徑
  const h = t.deps.history.list();
  assert.equal(h.length, 1);
  assert.equal(h[0].route, 'manga');
  assert.equal(h[0].ok, true);
  assert.equal(h[0].count, 3);
  const all = t.logs.join('\n');
  assert.match(all, /漫畫偵測 task=image route=manga .*result=manga regions=3/);
  assert.match(all, /圖片翻譯 task=image route=manga .*blocks=3 .*regions=3 .*detectMs=\d+ .*result=ok src=url/);
  for (const s of ['原1', '譯1', 'QZPATH', 'QZQUERY', 'QZPAGE']) assert.ok(!all.includes(s), s);
  assert.equal(imageStats(t.deps.queue).renders.active, 0);
});

test('漫畫譯圖快取命中 → 不跑偵測、不呼叫 claude、不畫圖（cached=true、route=manga）；漫畫文字快取命中 → 只畫圖', async () => {
  const t = makeDeps();
  const first = await run(body(), t.deps);
  const again = await run(body(), t.deps);
  assert.deepEqual(again.result, first.result);
  assert.equal(again.cached, true);
  assert.equal(t.detector.calls.length, 1);
  assert.equal(t.claude.calls.length, 1);
  assert.equal(t.mangaRenderer.calls.length, 1);
  assert.match(t.logs.join('\n'), /圖片翻譯 task=image route=manga .*cached=true/);
  assert.equal(t.deps.history.list()[0].route, 'manga');
  // 只刪譯圖快取：文字快取命中 → 只跑畫圖
  await t.deps.cache.remove(keysOf().mRender);
  const third = await run(body(), t.deps);
  assert.deepEqual(third.result, first.result);
  assert.equal(third.cached, true);
  assert.equal(t.detector.calls.length, 1, '不再偵測');
  assert.equal(t.claude.calls.length, 1, '不再呼叫 claude');
  assert.equal(t.mangaRenderer.calls.length, 2);
  assert.ok(await has(t.deps.cache, keysOf().mRender), '譯圖快取重新寫回');
});

test('不是漫畫 → 寫路線快取、這次走一段式（回應和 image.manga 關著時相同、claude 收到的一模一樣）；之後同一張圖不再偵測（換模型也不再偵測）', async () => {
  const on = makeDeps({ detector: fakeDetector({ result: 'not-manga', why: 'no-vertical' }) });
  const off = makeDeps({ settings: { image: { manga: false } } });
  const a = await run(body(), on.deps);
  const b = await run(body(), off.deps);
  assert.deepEqual(a, { ...b, durationMs: a.durationMs });
  assert.equal(on.detector.calls.length, 1);
  assert.equal(off.detector.calls.length, 0, 'image.manga=false：不偵測');
  const [ca] = on.claude.calls;
  const [cb] = off.claude.calls;
  assert.equal(ca.prompt, cb.prompt);
  assert.equal(ca.systemPrompt, loadSystemPrompt());
  assert.equal(ca.systemPrompt, cb.systemPrompt);
  assert.deepEqual(ca.image, cb.image);
  assert.deepEqual(on.renderer.calls[0].blocks, off.renderer.calls[0].blocks);
  const k = keysOf();
  assert.deepEqual(await on.deps.cache.get(k.route).then((e) => e.data), { manga: false });
  assert.equal((await on.deps.cache.get(k.route)).task, 'image-route');
  for (const key of [k.mText, k.mRender]) assert.equal(await has(on.deps.cache, key), false);
  for (const key of [k.oneText, k.oneRender]) assert.ok(await has(on.deps.cache, key));
  assert.equal(on.deps.history.list()[0].route, undefined, '一段式的紀錄沒有 route');
  assert.match(on.logs.join('\n'), /漫畫偵測 task=image route=manga .*result=not-manga why=no-vertical/);
  assert.match(on.logs.join('\n'), /圖片翻譯路線 task=image .*route=one-stage reason=not-manga why=no-vertical/);
  assert.match(on.logs.join('\n'), /圖片翻譯 task=image model=opus .*result=ok src=url/);
  // 同一張圖再來（一段式的快取命中）：不再偵測；換模型（一段式要重翻）也不再偵測
  await run(body(), on.deps);
  on.cfg.models.image = 'sonnet';
  await run(body(), on.deps);
  assert.equal(on.detector.calls.length, 1);
  assert.equal(on.claude.calls.length, 2);
  assert.equal(on.claude.mangaCalls().length, 0);
  assert.match(on.logs.join('\n'), /route=one-stage reason=route-cached/);
});

test('image.manga=false → 完全走一段式：不偵測、不讀寫漫畫三把鍵；同一張圖之前走過漫畫路線也不用它的快取', async () => {
  const t = makeDeps();
  await run(body(), t.deps);   // 先走一次漫畫路線
  t.cfg.image.manga = false;
  const before = t.logs.length;
  const r = await run(body(), t.deps);
  const oneLogs = t.logs.slice(before);
  assert.equal(t.detector.calls.length, 1);
  assert.equal(t.claude.calls.length, 2);
  assert.equal(t.claude.mangaCalls().length, 1);
  assert.equal(r.cached, false);
  assert.deepEqual(r.result.rendered, { mediaType: 'image/png', base64: RENDERED_B64 });
  assert.equal(r.result.blocks.length, TRUTH.blocks.length);
  const k = keysOf();
  assert.ok(await has(t.deps.cache, k.oneRender));
  assert.equal(await has(t.deps.cache, k.route), false);
  // 這次請求的整段 log：一段式的四行（開始、結束、譯圖、圖片翻譯），沒有任何一行帶 route=、沒有路線與偵測的 log
  assert.equal(oneLogs.length, 4, oneLogs.join('\n'));
  assert.match(oneLogs[0], /^\[yakuru\] .* 翻譯開始 task=image model=opus /);
  assert.match(oneLogs[1], /^\[yakuru\] .* 翻譯結束 task=image model=opus /);
  assert.match(oneLogs[2], /^\[yakuru\] .* 譯圖 task=image model=opus /);
  assert.match(oneLogs[3], /^\[yakuru\] .* 圖片翻譯 task=image model=opus .*result=ok src=url$/);
  for (const l of oneLogs) assert.ok(!l.includes('route=') && !l.includes('漫畫偵測') && !l.includes('圖片翻譯路線'), l);
});

test('偵測失敗（錯誤、輸出不合、逾時）→ 這次走一段式、不寫路線快取；行程內記住偵測失敗過，之後不再偵測', async () => {
  for (const det of [
    fakeDetector({ result: renderError('IMAGE_RENDER_FAILED', 'exc:ValueError') }),
    fakeDetector({ result: renderError('IMAGE_RENDER_FAILED', 'timeout') }),
  ]) {
    const t = makeDeps({ detector: det });
    const r = await run(body(), t.deps);
    assert.deepEqual(r.result.rendered, { mediaType: 'image/png', base64: RENDERED_B64 });
    assert.equal(r.result.blocks.length, TRUTH.blocks.length);
    assert.equal(r.result.partial, undefined);
    const k = keysOf();
    assert.equal(await has(t.deps.cache, k.route), false);
    assert.match(t.logs.join('\n'), /漫畫偵測 .*result=failed detail=/);
    assert.match(t.logs.join('\n'), /route=one-stage reason=detect-failed/);
    const again = await run(body(), t.deps);
    assert.equal(again.cached, true, '一段式的快取照用');
    assert.equal(det.calls.length, 1, '行程內記著偵測失敗過：不再偵測');
    assert.equal(t.claude.calls.length, 1);
    assert.match(t.logs.join('\n'), /route=one-stage reason=detect-failed-before/);
    assert.deepEqual([imageStats(t.deps.queue).jobs, imageStats(t.deps.queue).claude, imageStats(t.deps.queue).renders.active], [0, 0, 0]);
  }
});

test('偵測失敗的紀錄（行程內）：取消、維護鎖沒做完的不記（下次照樣偵測；關機後這個佇列不再收請求，記不記都碰不到）；換一個佇列（＝伺服器重啟）就忘掉', async () => {
  // 取消：偵測中最後一位等待者取消 → 不記
  const det = fakeDetector({ hold: true });
  const t = makeDeps({ detector: det });
  const a = translateImage(body(), t.deps);
  await until(() => det.calls.length === 1, '偵測開始');
  assert.equal(a.cancel(), true);
  await rejectsCode(a.promise, 'CANCELLED');
  det.open();
  await run(body(), t.deps);
  assert.equal(det.calls.length, 2, '取消不記：再偵測');
  // 維護鎖：偵測行程啟動前上鎖 → COMPONENT_MAINTENANCE，不記
  let lock = 0;
  const u = makeDeps({ maintenance: () => { lock += 1; return lock === 2; } });
  await rejectsCode(run(body(), u.deps), 'COMPONENT_MAINTENANCE');
  await run(body(), u.deps);
  assert.equal(u.detector.calls.length, 2, '維護鎖不記：再偵測');
  // 偵測失敗記在這個佇列的狀態裡：同一個快取、另一個佇列（重啟）→ 再試一次
  const failing = fakeDetector({ result: renderError('IMAGE_RENDER_FAILED', 'timeout') });
  const v = makeDeps({ detector: failing });
  await run(body(), v.deps);
  await run(body(), v.deps);
  assert.equal(failing.calls.length, 1);
  const w = makeDeps({ detector: failing, cache: v.deps.cache });
  await run(body(), w.deps);
  assert.equal(failing.calls.length, 2, '重啟後再試一次');
});

test('createBoundedSet：有上限的集合，滿了淘汰最舊的；再加一次已有的會變成最新', () => {
  const s = imageManga.createBoundedSet(3);
  for (const k of ['a', 'b', 'c']) s.add(k);
  assert.ok(s.has('a') && s.has('b') && s.has('c'));
  s.add('a');            // a 變最新
  s.add('d');            // 淘汰 b
  assert.deepEqual(['a', 'b', 'c', 'd'].map((k) => s.has(k)), [true, false, true, true]);
  assert.equal(s.size(), 3);
  assert.ok(imageManga.MANGA_FAIL_MEMORY >= 100 && imageManga.MANGA_FAIL_MEMORY <= 10000);
});

test('createBoundedSet：上限不是正整數（0、NaN、Infinity、小數、字串、沒給、負數）→ 用預設上限（不會沒有上限、不會卡住）', () => {
  const N = imageManga.MANGA_FAIL_MEMORY;
  for (const max of [0, NaN, Infinity, 1.5, '3', undefined, -1]) {
    const s = imageManga.createBoundedSet(max);
    for (let i = 0; i < N + 5; i += 1) s.add(`k${i}`);
    assert.equal(s.size(), N, String(max));
    assert.ok(s.has(`k${N + 4}`) && !s.has('k0'), String(max));
  }
});

test('環境性的失敗（IMAGE_RENDER_UNAVAILABLE：沒有直譯器、缺套件）不記成失敗過：這次退回一段式；之後恢復了，同一張圖走漫畫路線', async () => {
  // 偵測回 unavailable
  const det = fakeDetector({ result: renderError('IMAGE_RENDER_UNAVAILABLE', 'import') });
  const t = makeDeps({ detector: det });
  const r1 = await run(body(), t.deps);
  assert.deepEqual(r1.result.rendered, { mediaType: 'image/png', base64: RENDERED_B64 });
  assert.match(t.logs.join('\n'), /route=one-stage reason=detect-failed/);
  det.setResult('manga');
  const r2 = await run(body(), t.deps);
  assert.equal(det.calls.length, 2, '沒記成失敗過：再偵測');
  assert.deepEqual(r2.result.rendered, { mediaType: 'image/png', base64: MANGA_RENDERED_B64 });
  assert.equal(t.deps.history.list()[0].route, 'manga');
  // 漫畫畫法回 unavailable
  const mr = fakeMangaRenderer({ error: renderError('IMAGE_RENDER_UNAVAILABLE', 'import') });
  const u = makeDeps({ mangaRenderer: mr });
  const r3 = await run(body(), u.deps);
  assert.deepEqual(r3.result.rendered, { mediaType: 'image/png', base64: RENDERED_B64 });
  assert.match(u.logs.join('\n'), /route=one-stage reason=render-failed detail=import/);
  mr.setError(null);
  const r4 = await run(body(newUrl()), u.deps);
  assert.equal(mr.calls.length, 2, '沒記成失敗過：再畫一次');
  assert.deepEqual(r4.result.rendered, { mediaType: 'image/png', base64: MANGA_RENDERED_B64 });
  assert.ok(!/render-failed-before/.test(u.logs.join('\n')));
  for (const x of [t, u]) assert.deepEqual([imageStats(x.deps.queue).jobs, imageStats(x.deps.queue).claude, imageStats(x.deps.queue).renders.active], [0, 0, 0]);
});

test('讀漫畫文字快取的空檔裡，同一張圖被別的請求記成失敗過 → 讀完再看一次，走一段式（不再偵測）', async () => {
  const base = createCache(path.join(root, 'cache-gate'));
  const mText = keysOf().mText;
  let gate = null;
  let held = 0;
  const cache = {
    ...base,
    get: async (k) => {
      if (k === mText && held === 0) { held += 1; await new Promise((r) => { gate = r; }); }
      return base.get(k);
    },
  };
  const det = fakeDetector({ result: renderError('IMAGE_RENDER_FAILED', 'exc:ValueError') });
  const t = makeDeps({ detector: det, cache });
  const a = translateImage(body(), t.deps);
  await until(() => gate !== null, 'A 停在讀漫畫文字快取');
  const rb = await run(body(newUrl()), t.deps);   // B：偵測失敗、記住、退回一段式
  assert.deepEqual(rb.result.rendered, { mediaType: 'image/png', base64: RENDERED_B64 });
  assert.equal(det.calls.length, 1);
  gate();
  const ra = await a.promise;
  assert.deepEqual(ra.result.rendered, { mediaType: 'image/png', base64: RENDERED_B64 });
  assert.equal(det.calls.length, 1, 'A 讀完快取後看到失敗過：不再偵測');
  assert.match(t.logs.join('\n'), /route=one-stage reason=detect-failed-before/);
  assert.deepEqual([imageStats(t.deps.queue).jobs, imageStats(t.deps.queue).claude, imageStats(t.deps.queue).renders.active], [0, 0, 0]);
});

test('維護鎖／沒有 Python：image.manga 開著、沒有路線紀錄、一段式譯圖快取已有 → 照一段式回快取（不偵測）；沒有一段式快取 → 和以前一樣的錯誤碼', async () => {
  for (const [label, opts, code] of [
    ['維護鎖', { maintenance: () => true }, 'COMPONENT_MAINTENANCE'],
    ['沒有 Python', { renderer: fakeRenderer({ unavailable: true }) }, 'IMAGE_RENDER_UNAVAILABLE'],
  ]) {
    const cache = createCache(path.join(root, `cache-prime-${label === '維護鎖' ? 'm' : 'u'}`));
    const off = makeDeps({ settings: { image: { manga: false } }, cache });
    await run(body(), off.deps);   // 升級前翻過：只有一段式的快取
    const t = makeDeps({ cache, ...opts });
    const r = await run(body(), t.deps);
    assert.equal(r.cached, true, label);
    assert.deepEqual(r.result.rendered, { mediaType: 'image/png', base64: RENDERED_B64 }, label);
    assert.equal(t.detector.calls.length, 0, label);
    assert.equal(t.claude.calls.length, 0, label);
    assert.match(t.logs.join('\n'), /route=one-stage reason=(maintenance|no-interpreter)/, label);
    const u = makeDeps(opts);   // 沒有任何快取
    await rejectsCode(run(body(), u.deps), code);
    assert.equal(u.detector.calls.length, 0, label);
    assert.deepEqual([imageStats(u.deps.queue).jobs, imageStats(u.deps.queue).claude, imageStats(u.deps.queue).renders.active], [0, 0, 0]);
  }
});

test('兩個網址、同內容共用一份漫畫工作：偵測中取消其中一個 → 另一個照常完成（claude 1 次、畫圖 1 次、紀錄 1 筆）；兩個都取消 → 偵測被中止、紀錄 0 筆', async () => {
  const urlA = newUrl();
  const urlB = newUrl();
  const t = makeDeps({ detector: fakeDetector({ hold: true }) });
  const a = translateImage(body(urlA), t.deps);
  await until(() => t.detector.calls.length === 1, '偵測開始');
  const b = translateImage(body(urlB), t.deps);
  await until(() => t.fetcher.calls.length === 2, '第二件下載');
  await new Promise((r) => setTimeout(r, 30));   // 第二件讀完快取、接上共用工作
  assert.equal(imageStats(t.deps.queue).claude, 1, '只有一份共用工作');
  assert.equal(a.cancel(), true);
  await rejectsCode(a.promise, 'CANCELLED');
  t.detector.open();
  const rb = await b.promise;
  assert.deepEqual(rb.result.rendered, { mediaType: 'image/png', base64: MANGA_RENDERED_B64 });
  assert.equal(t.detector.calls.length, 1);
  assert.equal(t.claude.calls.length, 1);
  assert.equal(t.mangaRenderer.calls.length, 1);
  assert.equal(t.deps.history.list().length, 1);
  assert.deepEqual([imageStats(t.deps.queue).jobs, imageStats(t.deps.queue).claude, imageStats(t.deps.queue).renders.active], [0, 0, 0]);

  const u = makeDeps({ detector: fakeDetector({ hold: true }) });
  const c = translateImage(body(newUrl()), u.deps);
  await until(() => u.detector.calls.length === 1, '偵測開始');
  const d = translateImage(body(newUrl()), u.deps);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(imageStats(u.deps.queue).claude, 1);
  assert.equal(c.cancel(), true);
  assert.equal(u.detector.calls[0].signal.aborted, false, '還有一位在等：不中止');
  assert.equal(d.cancel(), true);
  await rejectsCode(c.promise, 'CANCELLED');
  await rejectsCode(d.promise, 'CANCELLED');
  assert.equal(u.detector.calls[0].signal.aborted, true, '兩個都取消：偵測被中止');
  await until(() => imageStats(u.deps.queue).renders.active === 0, '名額還回');
  assert.equal(u.deps.history.list().length, 0);
  assert.equal(u.claude.calls.length, 0);
  assert.deepEqual([imageStats(u.deps.queue).jobs, imageStats(u.deps.queue).claude], [0, 0]);
});

test('偵測行程（fake-manga.js）：逾時 → 結束行程、走一段式；版本不符、框不合、當掉、不是 JSON、回錯誤 → 走一段式、不記路線', async () => {
  const pidFile = path.join(root, 'detect-timeout.pid');
  const mk = (env, opts = {}) => createDetector({ command: process.execPath, args: [FAKE_MANGA, 'detect'], env, ...opts });
  const t = makeDeps({ manga: { detector: mk({ FAKE_MANGA_DETECT: 'hang', FAKE_MANGA_PIDFILE: pidFile }, { timeoutMs: 800 }), renderer: fakeMangaRenderer().r } });
  const r = await run(body(), t.deps);
  assert.deepEqual(r.result.rendered, { mediaType: 'image/png', base64: RENDERED_B64 });
  assert.match(t.logs.join('\n'), /漫畫偵測 .*result=failed detail=timeout/);
  await until(() => !alive(Number(fs.readFileSync(pidFile, 'utf8'))), '偵測行程結束');
  assert.equal(await has(t.deps.cache, keysOf().route), false);
  for (const [mode, detail] of [['version', 'detector-version'], ['bad-regions', 'bad-regions'], ['crash', 'exit-3'], ['garbage', 'exit-0'], ['error:DETECT_FAILED', 'fake'], ['error:DETECT_UNAVAILABLE', 'fake']]) {
    const u = makeDeps({ manga: { detector: mk({ FAKE_MANGA_DETECT: mode }), renderer: fakeMangaRenderer().r } });
    const v = await run(body(), u.deps);
    assert.deepEqual(v.result.rendered, { mediaType: 'image/png', base64: RENDERED_B64 }, mode);
    assert.match(u.logs.join('\n'), new RegExp(`result=failed detail=${detail}`), mode);
    assert.equal(await has(u.deps.cache, keysOf().route), false, mode);
  }
  assert.equal(imageManga.DETECT_TIMEOUT_MS, 15000);
});

test('偵測與畫法行程（fake-manga.js）：照協定收發——偵測收原圖、畫法收原圖與 [{id,dst}]；stats 白名單（字串的 detector 不收）；畫法回的 detector 版本不符 → IMAGE_RENDER_FAILED', async () => {
  const logFile = path.join(root, 'fake-manga.log');
  const env = { FAKE_MANGA_LOG: logFile, FAKE_MANGA_REGIONS: '4', FAKE_MANGA_STATS: JSON.stringify({ shrunk: 1, bogus: 3, vertical: 2 }) };
  const det = createDetector({ command: process.execPath, args: [FAKE_MANGA, 'detect'], env });
  const ren = createMangaRenderer({ command: process.execPath, args: [FAKE_MANGA, 'render'], env });
  const d = await det.detect({ buffer: SAMPLE, mediaType: 'image/png', width: W, height: H });
  assert.equal(d.manga, true);
  assert.equal(d.regions.length, 4);
  assert.equal(Buffer.from(d.marked.base64, 'base64').subarray(-8).toString(), 'QZMARKED');
  const out = await ren.render({ buffer: SAMPLE, mediaType: 'image/png', width: W, height: H, items: [{ id: 2, dst: '譯' }], targetLang: 'ja' });
  assert.deepEqual(out.stats, { items: 1, regions: 4, drawn: 1, missed: 0, unmatched: 0, tooLong: 0, unrenderable: 0, shrunk: 1, vertical: 2 });
  const rows = fs.readFileSync(logFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(rows.map((x) => x.kind), ['detect', 'render']);
  assert.equal(rows[0].imageBytes, SAMPLE.length);
  assert.deepEqual(rows[1].items, [{ id: 2, dst: '譯' }]);
  assert.equal(rows[1].targetLang, 'ja');
  const bad = createMangaRenderer({ command: process.execPath, args: [FAKE_MANGA, 'render'], env: { FAKE_MANGA_RENDER: 'version' } });
  const err = await rejectsCode(bad.render({ buffer: SAMPLE, mediaType: 'image/png', width: W, height: H, items: [{ id: 1, dst: '譯' }], targetLang: 'ja' }), 'IMAGE_RENDER_FAILED');
  assert.equal(err.reason, 'detector-version');
  // 不是漫畫：偵測回 manga:false 與理由，沒有框與標號圖
  const notManga = createDetector({ command: process.execPath, args: [FAKE_MANGA, 'detect'], env: { FAKE_MANGA_DETECT: 'not-manga', FAKE_MANGA_WHY: 'text-heavy' } });
  assert.deepEqual(await notManga.detect({ buffer: SAMPLE, mediaType: 'image/png', width: W, height: H }), { manga: false, why: 'text-heavy', ms: 3 });
  const none = createDetector({ command: path.join(root, 'no-such-python.exe') });
  assert.equal(none.available(), false);
  await rejectsCode(none.detect({ buffer: SAMPLE, mediaType: 'image/png', width: W, height: H }), 'IMAGE_RENDER_UNAVAILABLE');
});

test('Claude 回壞格式：validate 丟錯（runClaudeImageJson 會重試）；解出來還是壞 → SCHEMA_MISMATCH，不寫快取', async () => {
  const t = makeDeps();
  await run(body(), t.deps);
  const { validate } = t.claude.calls[0];
  for (const bad of [{ items: [[9, 'a', 'QZBAD', 'say']] }, { blocks: [] }, { items: [], unboxed: -1 }, 'x']) {
    assert.throws(() => validate(bad), (e) => !e.message.includes('QZBAD'));
  }
  assert.doesNotThrow(() => validate({ items: [] }));
  // runClaude 回來的資料解不開（重試用完）→ SCHEMA_MISMATCH
  const u = makeDeps({ claude: { fn: async () => ({ data: { items: 'x' }, retried: true, rawEnvelope: {}, durationMs: 1 }), calls: [] } });
  const err = await rejectsCode(run(body(), u.deps), 'SCHEMA_MISMATCH');
  assert.equal(err.status, 502);
  const k = keysOf();
  for (const key of [k.mText, k.mRender, k.route]) assert.equal(await has(u.deps.cache, key), false);
  const h = u.deps.history.list();
  assert.equal(h.length, 1, '失敗記一筆');
  assert.equal(h[0].route, 'manga');
  assert.equal(h[0].error.code, 'SCHEMA_MISMATCH');
});

// partial 的各種情況：claude 那層的丟筆、漏編號兩把漫畫快取都不寫；只有 unboxed>0（image-manga-v2 起）兩把都寫、內容帶 unboxed；
// 畫法 missed（放不下、畫不出）照一段式 render-v6：
// 文字與譯圖快取都寫、譯圖快取記著 missed、回應標 partial；畫圖時重跑的偵測對不上（unmatched、框數不同）：文字快取寫、譯圖快取不寫
const PARTIAL_CASES = [
  { name: '丟筆（類別不認得）', manga: () => ({ items: [[1, 'a', 'b', 'say'], [2, 'a', 'b', 'bogus'], [3, 'c', 'd', 'say']], unboxed: 0 }), blocks: 2, text: false, render: false },
  { name: 'unboxed>0', manga: (n) => ({ ...allSay(n), unboxed: 2 }), blocks: 3, text: true, render: true },
  { name: '漏了編號 3', manga: () => ({ items: [[1, 'a', 'b', 'say'], [2, 'c', 'd', 'say']], unboxed: 0 }), blocks: 2, text: false, render: false },
  { name: '畫法 missed', stats: { missed: 1, tooLong: 1, drawn: 2 }, blocks: 3, text: true, render: true, missed: 1 },
  { name: '畫法 unmatched', stats: { missed: 1, unmatched: 1, drawn: 2 }, blocks: 3, text: true, render: false },
  { name: '畫法偵測到的框數不同', stats: { regions: 4 }, blocks: 3, text: true, render: false },
];
for (const c of PARTIAL_CASES) {
  test(`partial：${c.name} → 回應標 partial；文字快取${c.text ? '寫' : '不寫'}、譯圖快取${c.render ? '寫' : '不寫'}`, async () => {
    const t = makeDeps({ claude: fakeClaude(c.manga ? { manga: c.manga } : {}), mangaRenderer: fakeMangaRenderer({ stats: c.stats || {} }) });
    const r = await run(body(), t.deps);
    assert.equal(r.result.partial, true);
    assert.equal(r.result.blocks.length, c.blocks);
    assert.ok(r.result.rendered);
    const k = keysOf();
    assert.equal(await has(t.deps.cache, k.mText), c.text, 'text');
    assert.equal(await has(t.deps.cache, k.mRender), c.render, 'render');
    if (c.missed) {
      assert.equal((await t.deps.cache.get(k.mRender)).data.missed, c.missed);
      const again = await run(body(), t.deps);
      assert.equal(again.cached, true);
      assert.equal(again.result.partial, true, '快取命中也標 partial');
    }
    assert.match(t.logs.join('\n'), /圖片翻譯 task=image route=manga .*partial=true/);
    assert.equal(t.deps.history.list()[0].ok, true);
  });
}

test('防呆：say 的譯文是 same → 不畫、不算 partial、快取照寫（畫法只收到其他的 say）', async () => {
  const t = makeDeps({ claude: fakeClaude({ manga: () => ({ items: [[1, '北海道', 'same', 'say'], [2, 'X', 'Same', 'say'], [3, '原', '譯', 'say']], unboxed: 0 }) }) });
  const r = await run(body(), t.deps);
  assert.equal(r.result.partial, undefined);
  assert.deepEqual(r.result.blocks, [{ box: R3[2].box, dir: R3[2].dir, src: '原', dst: '譯' }]);
  assert.deepEqual(t.mangaRenderer.calls[0].items, [{ id: 3, dst: '譯' }]);
  const k = keysOf();
  assert.ok(await has(t.deps.cache, k.mText));
  assert.ok(await has(t.deps.cache, k.mRender));
  assert.deepEqual((await t.deps.cache.get(k.mText)).data.items[0], [1, '北海道', 'same', 'same']);
});

test('say 一筆都沒有（擬聲、標題、不是字、不用翻、cut；不論 unboxed）→ 這次退回一段式（共用工作的每位等待者都是）；決定記在漫畫文字快取（鍵含目標語言、模型、思考、提示版本、偵測版本），不寫只看偵測的路線快取、不寫譯圖快取；同設定再來直接一段式，換目標語言或模型要重新走漫畫路線', async () => {
  const noSay = [
    () => ({ items: [[1, 'ドン', '', 'sfx'], [2, '第1話', '', 'title'], [3, '', '', 'none']], unboxed: 2 }),
    () => ({ items: [[1, 'なんという', '', 'cut'], [2, 'OK', 'same', 'same'], [3, '屈辱', '', 'cut']], unboxed: 0 }),
  ];
  for (const manga of noSay) {
    const t = makeDeps({ claude: fakeClaude({ manga }), detector: fakeDetector({ hold: true }) });
    const urlA = newUrl();
    const a = translateImage(body(urlA), t.deps);
    const a2 = translateImage(body(urlA), t.deps);   // 同網址：同一個 entry
    await until(() => t.detector.calls.length === 1, '偵測開始');
    const b = translateImage(body(newUrl()), t.deps);   // 同內容不同網址：接上同一份漫畫工作
    await until(() => t.fetcher.calls.length === 2, '第二件下載');
    await new Promise((r) => setTimeout(r, 30));
    t.detector.open();
    const [ra, ra2, rb] = await Promise.all([a.promise, a2.promise, b.promise]);
    for (const r of [ra, ra2, rb]) {
      assert.deepEqual(r.result.rendered, { mediaType: 'image/png', base64: RENDERED_B64 }, '一段式的譯圖');
      assert.equal(r.result.blocks.length, TRUTH.blocks.length, '一段式的 blocks');
      assert.equal(r.result.partial, undefined);
    }
    assert.equal(t.detector.calls.length, 1);
    assert.equal(t.claude.mangaCalls().length, 1);
    assert.equal(t.claude.calls.length, 2, '漫畫 1 次＋一段式 1 次（併成一件）');
    assert.equal(t.claude.calls[1].systemPrompt, loadSystemPrompt(), '第二次是一段式的提示');
    assert.equal(t.mangaRenderer.calls.length, 0);
    assert.equal(t.renderer.calls.length, 1);
    const k = keysOf();
    assert.equal(await has(t.deps.cache, k.route), false, '不寫只看偵測的路線快取');
    assert.equal(await has(t.deps.cache, k.mRender), false, '不寫漫畫譯圖快取');
    const text = (await t.deps.cache.get(k.mText)).data;
    assert.equal(text.items.length, 3, '完整的回覆記在漫畫文字快取');
    assert.ok(text.items.every((x) => x[3] !== 'say'));
    const h = t.deps.history.list();
    assert.equal(h.length, 1, '只有一段式那一筆');
    assert.equal(h[0].route, undefined);
    const all = t.logs.join('\n');
    assert.match(all, /翻譯結束 task=image route=manga .* say=0/);
    assert.match(all, /圖片翻譯路線 task=image .*route=one-stage reason=no-say( |$)/m);
    assert.doesNotMatch(all, /圖片翻譯 task=image route=manga /);
    // 同設定再來：不偵測、不叫漫畫提示，直接一段式（一段式自己的快取命中）
    const again = await run(body(newUrl()), t.deps);
    assert.equal(again.cached, true);
    assert.deepEqual(again.result, ra.result);
    assert.equal(t.detector.calls.length, 1);
    assert.equal(t.claude.calls.length, 2);
    assert.match(t.logs.join('\n'), /route=one-stage reason=no-say-cached/);
    // 換目標語言：重新走漫畫路線（偵測、漫畫提示各多一次）
    await run(body(newUrl(), { targetLang: 'en' }), t.deps);
    assert.equal(t.detector.calls.length, 2, '換目標語言要重新偵測');
    assert.equal(t.claude.mangaCalls().length, 2, '換目標語言要重新叫漫畫提示');
    // 換模型：也重新走漫畫路線
    t.cfg.models.image = 'sonnet';
    await run(body(newUrl()), t.deps);
    assert.equal(t.detector.calls.length, 3, '換模型要重新偵測');
    assert.equal(t.claude.mangaCalls().length, 3, '換模型要重新叫漫畫提示');
    assert.deepEqual([imageStats(t.deps.queue).jobs, imageStats(t.deps.queue).claude, imageStats(t.deps.queue).renders.active], [0, 0, 0]);
  }
});

test('回覆不完整（有丟筆、漏編號）而剩下的沒有 say → 這次退回一段式，但不記：漫畫文字快取、路線快取都不寫，下次同一張圖重新偵測、重新叫漫畫提示', async () => {
  const cases = [
    { name: 'dropped', regions: 2, manga: () => ({ items: [[1, 'ドン', '', 'sfx'], [2, 'ことば', '   ', 'say']], unboxed: 0 }) },
    { name: 'missing', regions: 3, manga: () => ({ items: [], unboxed: 0 }) },
  ];
  for (const c of cases) {
    const t = makeDeps({ claude: fakeClaude({ manga: c.manga }), detector: fakeDetector({ regions: c.regions }), mangaRenderer: fakeMangaRenderer({ regions: c.regions }) });
    const r = await run(body(), t.deps);
    assert.deepEqual(r.result.rendered, { mediaType: 'image/png', base64: RENDERED_B64 }, `${c.name}：一段式的譯圖`);
    assert.match(t.logs.join('\n'), /route=one-stage reason=no-say( |$)/m, c.name);
    const k = keysOf();
    for (const key of [k.route, k.mText, k.mRender]) assert.equal(await has(t.deps.cache, key), false, `${c.name}：不記`);
    await run(body(newUrl()), t.deps);
    assert.equal(t.detector.calls.length, 2, `${c.name}：下次重新偵測`);
    assert.equal(t.claude.mangaCalls().length, 2, `${c.name}：下次重新叫漫畫提示`);
  }
});

test('舊版留下的「沒有 say」快取（文字快取全是 sfx／cut、譯圖快取 blocks=[]、rendered=null）→ 譯圖快取不算命中；文字快取（鍵本來就含翻譯設定）當成完整的 no-say：直接一段式、不偵測、不叫漫畫提示、不寫路線快取', async () => {
  const t = makeDeps();
  const k = keysOf();
  const regions = regionsFor(3);
  await t.deps.cache.set(k.mRender, { task: 'image', model: 'opus', promptVersion: MANGA_PROMPT_VERSION, data: { width: W, height: H, blocks: [], keep: [], rendered: null, cut: 1 } });
  await t.deps.cache.set(k.mText, {
    task: 'image', model: 'opus', promptVersion: MANGA_PROMPT_VERSION,
    data: { route: 'manga', width: W, height: H, regions, items: [[1, 'ドン', '', 'sfx'], [2, 'x', '', 'cut'], [3, '', '', 'none']], unboxed: 1 },
  });
  const r = await run(body(), t.deps);
  assert.deepEqual(r.result.rendered, { mediaType: 'image/png', base64: RENDERED_B64 });
  assert.equal(r.result.blocks.length, TRUTH.blocks.length);
  assert.equal(t.detector.calls.length, 0);
  assert.equal(t.claude.mangaCalls().length, 0);
  assert.equal(t.mangaRenderer.calls.length, 0);
  assert.equal(await has(t.deps.cache, k.route), false);
  assert.match(t.logs.join('\n'), /route=one-stage reason=no-say-cached/);
  await run(body(), t.deps);
  assert.equal(t.detector.calls.length, 0);
  assert.equal(t.claude.calls.length, 1);
});

test('舊腳本（沒宣告 maxBlocks）只給前 80 塊並標 partial；宣告 200 的拿到全部；同一份工作、快取照寫', async () => {
  const t = makeDeps({ detector: fakeDetector({ regions: 85 }), mangaRenderer: fakeMangaRenderer({ regions: 85 }) });
  const url = newUrl();
  const legacy = translateImage({ url, targetLang: 'zh-TW' }, t.deps);
  const modern = translateImage(body(url), t.deps);
  const [a, b] = await Promise.all([legacy.promise, modern.promise]);
  assert.equal(a.result.blocks.length, LEGACY_MAX_BLOCKS);
  assert.equal(a.result.partial, true);
  assert.equal(b.result.blocks.length, 85);
  assert.equal(b.result.partial, undefined);
  assert.equal(t.claude.calls.length, 1);
  assert.ok(await has(t.deps.cache, keysOf().mRender));
});

test('換 models.image → 漫畫的兩把快取不命中（重新偵測、重新呼叫 claude）', async () => {
  const t = makeDeps();
  await run(body(), t.deps);
  t.cfg.models.image = 'sonnet';
  const r = await run(body(), t.deps);
  assert.equal(r.cached, false);
  assert.equal(t.detector.calls.length, 2);
  assert.equal(t.claude.calls.length, 2);
  assert.equal(t.claude.calls[1].model, 'sonnet');
  assert.ok(await has(t.deps.cache, keysOf(SAMPLE, { model: 'sonnet' }).mRender));
});

test('同工作的鍵含 image.manga：設定改了之後同一張圖的請求不接上舊路線的工作；設定相同的併成一件', async () => {
  const t = makeDeps({ detector: fakeDetector({ hold: true }) });
  const url = newUrl();
  const a = translateImage(body(url), t.deps);
  await until(() => t.detector.calls.length === 1, '偵測開始');
  const a2 = translateImage(body(url), t.deps);   // 設定相同：併成一件
  assert.equal(imageStats(t.deps.queue).jobs, 1);
  t.cfg.image.manga = false;
  const b = translateImage(body(url), t.deps);    // 設定改了：另開一件（一段式）
  assert.equal(imageStats(t.deps.queue).jobs, 2);
  // 一段式那件的畫圖要等偵測還回 render 名額（兩者共用一個名額）
  t.detector.open();
  const [ra, ra2, rb] = await Promise.all([a.promise, a2.promise, b.promise]);
  assert.deepEqual(rb.result.rendered, { mediaType: 'image/png', base64: RENDERED_B64 });
  assert.deepEqual(ra.result.rendered, { mediaType: 'image/png', base64: MANGA_RENDERED_B64 });
  assert.deepEqual(ra2.result, ra.result);
  assert.equal(t.detector.calls.length, 1);
  assert.equal(t.claude.mangaCalls().length, 1);
  assert.equal(imageStats(t.deps.queue).jobs, 0);
});

test('偵測中取消（最後一位等待者）→ 結束偵測行程、還回名額；等偵測名額時取消 → 移出等待、不啟動行程', async () => {
  const pidFile = path.join(root, 'detect-cancel.pid');
  const det = createDetector({ command: process.execPath, args: [FAKE_MANGA, 'detect'], env: { FAKE_MANGA_DETECT: 'hang', FAKE_MANGA_PIDFILE: pidFile } });
  const t = makeDeps({ manga: { detector: det, renderer: fakeMangaRenderer().r } });
  const a = translateImage(body(), t.deps);
  await until(() => fs.existsSync(pidFile), '偵測行程啟動');
  const pid = Number(fs.readFileSync(pidFile, 'utf8'));
  assert.equal(imageStats(t.deps.queue).renders.active, 1, '偵測佔 render 名額');
  // 第二張（不同內容）在等 render 名額
  const other = Buffer.from(SAMPLE);
  other[other.length - 20] ^= 0xff;
  const url2 = newUrl();
  const t2deps = { ...t.deps, fetchImage: fakeFetcher({ [url2]: other }).fn };
  const b = translateImage(body(url2), t2deps);
  await until(() => imageStats(t.deps.queue).renders.waiting === 1, '第二張等名額');
  assert.equal(b.cancel(), true);
  await rejectsCode(b.promise, 'CANCELLED');
  assert.equal(imageStats(t.deps.queue).renders.waiting, 0);
  assert.equal(a.cancel(), true);
  await rejectsCode(a.promise, 'CANCELLED');
  await until(() => !alive(pid), '偵測行程結束');
  await until(() => imageStats(t.deps.queue).renders.active === 0, '名額還回');
  assert.equal(imageStats(t.deps.queue).jobs, 0);
  assert.equal(t.claude.calls.length, 0);
  assert.equal(t.deps.history.list().length, 0, '取消不記紀錄');
  assert.equal(await has(t.deps.cache, keysOf().route), false);
});

test('關機：偵測中的行程被結束、等名額的被清掉，都回 SHUTTING_DOWN；之後的請求同步被擋', async () => {
  const pidFile = path.join(root, 'detect-shutdown.pid');
  const det = createDetector({ command: process.execPath, args: [FAKE_MANGA, 'detect'], env: { FAKE_MANGA_DETECT: 'hang', FAKE_MANGA_PIDFILE: pidFile } });
  const ctl = new AbortController();
  const t = makeDeps({ manga: { detector: det, renderer: fakeMangaRenderer().r }, signal: ctl.signal });
  const a = translateImage(body(), t.deps);
  await until(() => fs.existsSync(pidFile), '偵測行程啟動');
  const pid = Number(fs.readFileSync(pidFile, 'utf8'));
  const other = Buffer.from(SAMPLE);
  other[other.length - 21] ^= 0xff;
  const url2 = newUrl();
  const b = translateImage(body(url2), { ...t.deps, fetchImage: fakeFetcher({ [url2]: other }).fn });
  await until(() => imageStats(t.deps.queue).renders.waiting === 1, '第二張等名額');
  const pa = rejectsCode(a.promise, 'SHUTTING_DOWN');
  const pb = rejectsCode(b.promise, 'SHUTTING_DOWN');
  ctl.abort();
  await Promise.all([pa, pb]);
  await until(() => !alive(pid), '偵測行程結束');
  assert.equal(imageStats(t.deps.queue).jobs, 0);
  assert.equal(imageStats(t.deps.queue).claude, 0);
  assert.throws(() => translateImage(body(), t.deps), (e) => e.code === 'SHUTTING_DOWN');
  assert.equal(t.claude.calls.length, 0);
});

test('維護鎖擋在偵測之前（不偵測、不呼叫 claude，503 COMPONENT_MAINTENANCE）；剛好在啟動偵測前上鎖也擋下、不退回一段式', async () => {
  const t = makeDeps({ maintenance: () => true });
  const err = await rejectsCode(run(body(), t.deps), 'COMPONENT_MAINTENANCE');
  assert.equal(err.status, 503);
  assert.equal(t.detector.calls.length, 0);
  assert.equal(t.claude.calls.length, 0);
  let n = 0;
  const u = makeDeps({ maintenance: () => { n += 1; return n > 1; } });   // 第一次（進門的檢查）沒鎖、偵測要啟動時已上鎖
  await rejectsCode(run(body(), u.deps), 'COMPONENT_MAINTENANCE');
  assert.equal(u.detector.calls.length, 1);
  assert.equal(u.claude.calls.length, 0, '不退回一段式');
  assert.equal(await has(u.deps.cache, keysOf().route), false);
  // 沒有 Python（一段式的畫法不能用）：同一段式，IMAGE_RENDER_UNAVAILABLE、不偵測
  const v = makeDeps({ renderer: fakeRenderer({ unavailable: true }) });
  await rejectsCode(run(body(), v.deps), 'IMAGE_RENDER_UNAVAILABLE');
  assert.equal(v.detector.calls.length, 0);
});

test('漫畫畫法失敗（例外、not-manga、版本不符、畫不出）→ 這次退回一段式（含它自己的快取）、行程內記住，之後不再偵測也不再漫畫畫法；紀錄只有一段式那一筆', async () => {
  for (const reason of ['exc:ValueError', 'not-manga', 'detector-version']) {
    const t = makeDeps({ mangaRenderer: fakeMangaRenderer({ error: renderError('IMAGE_RENDER_FAILED', reason) }) });
    const r = await run(body(), t.deps);
    assert.deepEqual(r.result.rendered, { mediaType: 'image/png', base64: RENDERED_B64 }, reason);
    assert.equal(r.result.blocks.length, TRUTH.blocks.length);
    assert.equal(r.result.partial, undefined);
    assert.equal(t.claude.calls.length, 2, '漫畫 1 次＋一段式 1 次');
    assert.equal(t.claude.mangaCalls().length, 1);
    const k = keysOf();
    assert.ok(await has(t.deps.cache, k.mText), '漫畫文字快取留著無妨');
    assert.equal(await has(t.deps.cache, k.mRender), false);
    assert.ok(await has(t.deps.cache, k.oneRender));
    const h = t.deps.history.list();
    assert.equal(h.length, 1, '只有一段式那一筆');
    assert.equal(h[0].ok, true);
    assert.equal(h[0].route, undefined);
    const all = t.logs.join('\n');
    assert.match(all, new RegExp(`譯圖 task=image route=manga .*result=IMAGE_RENDER_FAILED detail=${reason}`));
    assert.match(all, new RegExp(`route=one-stage reason=render-failed detail=${reason}`));
    const again = await run(body(newUrl()), t.deps);
    assert.equal(again.cached, true);
    assert.match(t.logs.join('\n'), /route=one-stage reason=render-failed-before/);
    assert.equal(t.detector.calls.length, 1, '不再偵測');
    assert.equal(t.mangaRenderer.calls.length, 1, '不再漫畫畫法');
    assert.equal(t.claude.calls.length, 2);
    assert.deepEqual([imageStats(t.deps.queue).jobs, imageStats(t.deps.queue).claude, imageStats(t.deps.queue).renders.active], [0, 0, 0]);
  }
});

test('漫畫畫法失敗退回一段式時，共用這份工作的每一位等待者都改走一段式（一段式併成一件）；文字快取命中時的畫圖失敗也一樣', async () => {
  const t = makeDeps({ mangaRenderer: fakeMangaRenderer({ hold: true, error: renderError('IMAGE_RENDER_FAILED', 'exc:KeyError') }) });
  const urlA = newUrl();
  const a = translateImage(body(urlA), t.deps);
  const a2 = translateImage(body(urlA), t.deps);   // 同網址：同一個 entry
  await until(() => t.mangaRenderer.calls.length === 1, '漫畫畫法開始');
  const b = translateImage(body(newUrl()), t.deps);   // 同內容不同網址：接上同一份漫畫工作
  await until(() => t.fetcher.calls.length === 2, '第二件下載');
  await new Promise((r) => setTimeout(r, 30));
  t.mangaRenderer.open();
  const [ra, ra2, rb] = await Promise.all([a.promise, a2.promise, b.promise]);
  for (const r of [ra, ra2, rb]) assert.deepEqual(r.result.rendered, { mediaType: 'image/png', base64: RENDERED_B64 });
  assert.equal(t.claude.calls.length, 2, '漫畫 1 次＋一段式 1 次（併成一件）');
  assert.equal(t.renderer.calls.length, 1);
  assert.deepEqual([imageStats(t.deps.queue).jobs, imageStats(t.deps.queue).claude, imageStats(t.deps.queue).renders.active, imageStats(t.deps.queue).renders.waiting], [0, 0, 0, 0]);
  // 文字快取命中（只畫圖）時畫圖失敗 → 一樣退回
  const u = makeDeps();
  await run(body(), u.deps);
  await u.deps.cache.remove(keysOf().mRender);
  const v = makeDeps({ cache: u.deps.cache, mangaRenderer: fakeMangaRenderer({ error: renderError('IMAGE_RENDER_UNAVAILABLE', 'import') }) });
  const rv = await run(body(), v.deps);
  assert.deepEqual(rv.result.rendered, { mediaType: 'image/png', base64: RENDERED_B64 });
  assert.equal(v.detector.calls.length, 0);
  assert.equal(v.claude.mangaCalls().length, 0);
  assert.match(v.logs.join('\n'), /reason=render-failed detail=import/);
});

test('漫畫畫法時取消、維護鎖、關機 → 不退回一段式（取消＝CANCELLED、維護鎖＝COMPONENT_MAINTENANCE 記一筆失敗、關機＝SHUTTING_DOWN），也不記成失敗過', async () => {
  const t = makeDeps({ mangaRenderer: fakeMangaRenderer({ hold: true }) });
  const a = translateImage(body(), t.deps);
  await until(() => t.mangaRenderer.calls.length === 1, '漫畫畫法開始');
  assert.equal(a.cancel(), true);
  await rejectsCode(a.promise, 'CANCELLED');
  assert.equal(t.mangaRenderer.calls[0].signal.aborted, true);
  assert.equal(t.renderer.calls.length, 0, '不退回一段式');
  assert.equal(t.claude.calls.length, 1);
  await until(() => imageStats(t.deps.queue).renders.active === 0, '名額還回');
  t.mangaRenderer.open();
  await run(body(), t.deps);   // 沒記成失敗過：文字快取命中 → 再畫一次
  assert.equal(t.mangaRenderer.calls.length, 2);
  assert.equal(t.renderer.calls.length, 0);

  const u = makeDeps({ mangaRenderer: fakeMangaRenderer({ error: renderError('COMPONENT_MAINTENANCE', 'maintenance') }) });
  const err = await rejectsCode(run(body(), u.deps), 'COMPONENT_MAINTENANCE');
  assert.equal(err.status, 503);
  assert.equal(u.renderer.calls.length, 0);
  assert.equal(u.claude.calls.length, 1, '一段式沒被叫');
  const h = u.deps.history.list();
  assert.equal(h.length, 1);
  assert.equal(h[0].error.code, 'COMPONENT_MAINTENANCE');

  const ctl = new AbortController();
  const w = makeDeps({ mangaRenderer: fakeMangaRenderer({ hold: true }), signal: ctl.signal });
  const c = translateImage(body(), w.deps);
  await until(() => w.mangaRenderer.calls.length === 1, '漫畫畫法開始');
  const pc = rejectsCode(c.promise, 'SHUTTING_DOWN');
  ctl.abort();
  await pc;
  assert.equal(w.renderer.calls.length, 0);
  assert.deepEqual([imageStats(w.deps.queue).jobs, imageStats(w.deps.queue).claude], [0, 0]);
});

test('快取讀回來用同一套驗證：漫畫文字快取內容壞掉（編號不在框裡、unboxed 超出 0–200、寬高不同）→ 當作沒有、重新偵測與呼叫 claude；路線快取不是 {manga:false} → 當作沒有', async () => {
  const t = makeDeps();
  await run(body(), t.deps);
  const k = keysOf();
  const good = (await t.deps.cache.get(k.mText)).data;
  const bads = [
    { ...good, items: [...good.items.slice(0, 2), [9, 'a', 'b', 'say']] },
    { ...good, unboxed: 201 },
    { ...good, width: 100 },
    { ...good, regions: [] },
    { ...good, route: 'x' },
  ];
  let calls = 1;
  for (const data of bads) {
    await t.deps.cache.remove(k.mRender);
    await t.deps.cache.set(k.mText, { task: 'image', model: 'opus', promptVersion: MANGA_PROMPT_VERSION, data });
    await run(body(), t.deps);
    calls += 1;
    assert.equal(t.claude.calls.length, calls, JSON.stringify(data).slice(0, 80));
  }
  // 路線快取：只認剛好 {manga:false}
  const u = makeDeps();
  await u.deps.cache.set(k.route, { task: 'image-route', model: 'local', promptVersion: 'image-route-v1', data: { manga: false, extra: 1 } });
  await run(body(), u.deps);
  assert.equal(u.detector.calls.length, 1, '路線紀錄不合格：照樣偵測');
});

// ---------------------------------------------------------------------------
// HTTP（fake-claude.js 的漫畫回覆模式＋fake-manga.js 行程）
// ---------------------------------------------------------------------------

function rawRequest(port, { method = 'GET', path: p = '/', headers = {}, body: b } = {}) {
  const hdrs = { Host: `127.0.0.1:${port}`, ...headers };
  let payload = null;
  if (b !== undefined) {
    payload = Buffer.from(JSON.stringify(b));
    hdrs['Content-Type'] = 'application/json';
    hdrs['Content-Length'] = payload.length;
  }
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port, method, path: p, headers: hdrs, agent: false });
    r.on('response', (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json;
        try { json = JSON.parse(text); } catch { json = undefined; }
        resolve({ status: res.statusCode, text, json });
      });
    });
    r.on('error', reject);
    if (payload) r.write(payload);
    r.end();
  });
}

test('HTTP：預設開著漫畫路線，假 claude（行程）讀標號圖、回 {items, unboxed}；壞格式一次 → 重試後成功；回應形狀不變', async (t) => {
  const { createServer } = require('../server');
  const dir = fs.mkdtempSync(path.join(root, 'srv-'));
  const configPath = path.join(dir, 'config.json');
  const token = `QZTOKEN${crypto.randomBytes(24).toString('hex')}`;
  fs.writeFileSync(configPath, JSON.stringify(deepMerge(defaultConfig(), { token, claude: { command: process.execPath, argsPrefix: [FAKE_CLAUDE] } })));
  const scriptPath = path.join(dir, 'translate.user.js');
  fs.writeFileSync(scriptPath, '// ==UserScript==\n// @version 1.0.0\n// ==/UserScript==\n');
  const claudeLog = path.join(dir, 'claude.log');
  const mangaLog = path.join(dir, 'manga.log');
  imageRender.setRendererForTests({ available: () => true, render: async () => { throw new Error('一段式不該被呼叫'); } });
  const env = { FAKE_MANGA_LOG: mangaLog, FAKE_MANGA_REGIONS: '2' };
  imageManga.setMangaForTests({
    detector: createDetector({ command: process.execPath, args: [FAKE_MANGA, 'detect'], env }),
    renderer: createMangaRenderer({ command: process.execPath, args: [FAKE_MANGA, 'render'], env: { ...env, FAKE_MANGA_STATS: '{}' } }),
  });
  t.after(() => { imageRender.setRendererForTests(null); imageManga.setMangaForTests(null); });
  const logs = [];
  const srv = await createServer({
    configPath, cacheDir: path.join(dir, 'cache'), settingsHtmlPath: path.join(dir, 'settings.html'), userscriptPath: scriptPath,
    port: 0, log: { info: (m) => logs.push(String(m)), warn: (m) => logs.push(String(m)) }, claudeCwd: path.join(dir, 'cwd'),
    fetchImage: fakeFetcher().fn,
    childEnv: { FAKE_CLAUDE_LOG: claudeLog, FAKE_CLAUDE_VERSION: 'fake-1.0.0', FAKE_CLAUDE_MODE: 'schema-once' },
  });
  t.after(() => srv.close());
  await srv.isolationReady;
  const auth = { 'X-Token': token };
  const sub = await rawRequest(srv.port, { method: 'POST', path: '/translate/image/submit', headers: auth, body: body() });
  assert.ok(sub.status === 200 || sub.status === 202, sub.text);
  let res = null;
  for (let i = 0; i < 40 && !res; i++) {
    const p = await rawRequest(srv.port, { method: 'POST', path: '/translate/image/poll', headers: auth, body: { tickets: [sub.json.ticket], waitMs: 1000 } });
    if (p.json.results[0].status !== 'pending') res = p.json.results[0];
  }
  assert.equal(res.status, 'done', JSON.stringify(res).slice(0, 200));
  assert.deepEqual(Object.keys(res.result).sort(), ['blocks', 'height', 'rendered', 'width']);
  assert.deepEqual(res.result.blocks.map((b) => [b.src, b.dst]), [['原1', '譯1'], ['原2', '譯2']]);
  const launches = fs.readFileSync(claudeLog, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((l) => l.kind === 'json' && l.task === 'image');
  assert.equal(launches.length, 2, '壞格式一次 → 重試');
  assert.equal(launches[1].retry, true);
  assert.match(launches[0].prompt, /regions=2/);
  assert.equal(launches[0].imageSha, sha256(Buffer.concat([SAMPLE, Buffer.from('QZMARKED')])).slice(0, 16), 'claude 拿到的是標號圖');
  const rows = fs.readFileSync(mangaLog, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(rows.map((r) => r.kind), ['detect', 'render']);
  assert.deepEqual(rows[1].items, [{ id: 1, dst: '譯1' }, { id: 2, dst: '譯2' }]);
  const st = await rawRequest(srv.port, { path: '/api/status', headers: auth });
  assert.equal(st.json.history[0].route, 'manga');
  const all = logs.join('\n');
  assert.ok(!all.includes('QZPATH') && !all.includes('原1') && !all.includes('譯1'));
});

// ---------------------------------------------------------------------------
// 真 Python（有 venv 才跑）：合成漫畫頁 → 真偵測 → 假 claude 照偵測到的編號回譯文 → 真畫法；不是漫畫的圖 → 一段式
// ---------------------------------------------------------------------------

const VENV = process.env.IMT_TEST_PYTHON || imageRender.defaultInterpreterPath(process.env);
const SKIP_PY = !(VENV && fs.existsSync(VENV)) && '本機沒有 venv';
const realManga = () => ({
  detector: createDetector({ command: VENV, args: ['-I', '-B', imageManga.DETECT_SCRIPT_PATH] }),
  renderer: createMangaRenderer({ command: VENV, args: ['-I', '-B', imageManga.MANGA_RENDER_SCRIPT_PATH] }),
});

test('真 Python：合成漫畫頁 manga-page.png → 真偵測 → 假 claude → 真畫法：回應有譯圖、尺寸相同、blocks 數＝偵測到的框數；再來命中快取', { skip: SKIP_PY, timeout: 180000 }, async () => {
  const url = newUrl();
  const t = makeDeps({
    fetcher: fakeFetcher({ [url]: MANGA_PAGE }),
    claude: fakeClaude({ manga: (n) => ({ items: Array.from({ length: n }, (_, i) => [i + 1, `原${i + 1}`, '走吧', 'say']), unboxed: 0 }) }),
    manga: realManga(),
  });
  const r = await run(body(url), t.deps);
  assert.equal(t.claude.mangaCalls().length, 1);
  const n = Number(/regions=(\d+)/.exec(t.claude.calls[0].prompt)[1]);
  assert.ok(n >= 1);
  assert.equal(r.result.blocks.length, n);
  assert.ok(r.result.rendered, '有譯圖');
  const hdr = parseImageHeader(Buffer.from(r.result.rendered.base64, 'base64'));
  assert.deepEqual([hdr.mediaType, hdr.width, hdr.height], ['image/png', 760, 1100]);
  assert.notEqual(r.result.rendered.base64, MANGA_PAGE.toString('base64'), '有畫上去');
  assert.equal(t.claude.calls[0].image.mediaType, 'image/jpeg', '送 claude 的是標號圖（JPEG）');
  for (const b of r.result.blocks) assert.ok(b.box.every(Number.isInteger) && b.box[2] <= 760 && b.box[3] <= 1100);
  assert.equal(r.result.partial, undefined, t.logs.join('\n'));
  assert.equal(t.renderer.calls.length, 0, '一段式的畫法沒被叫');
  const again = await run(body(url), t.deps);
  assert.equal(again.cached, true);
  assert.deepEqual(again.result, r.result);
});

test('真 Python：不是漫畫的 image-sample.png → 真偵測回「不是」→ 一段式、記路線', { skip: SKIP_PY, timeout: 180000 }, async () => {
  const t = makeDeps({ manga: realManga() });
  const r = await run(body(), t.deps);
  assert.deepEqual(r.result.rendered, { mediaType: 'image/png', base64: RENDERED_B64 });
  assert.equal(t.claude.mangaCalls().length, 0);
  assert.deepEqual((await t.deps.cache.get(keysOf().route)).data, { manga: false });
  assert.match(t.logs.join('\n'), /漫畫偵測 .*result=not-manga why=[\w-]+/);
});

test('log 不外漏：所有測試的 log 都不含原文、譯文、網址路徑與查詢字串', () => {
  const all = allLogs.flat().join('\n');
  for (const s of ['QZPATH', 'QZQUERY', 'QZPAGE', 'QZMARKED', '原1', '譯1', '北海道', '走吧']) assert.ok(!all.includes(s), s);
});
