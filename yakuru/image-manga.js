'use strict';
// 內建漫畫流程的零件：偵測與畫圖的行程、解碼、快取鍵、提示（plans/yakuru-manga-two-stage.md；流程在 image-manga-job.js）

const fs = require('node:fs');
const path = require('node:path');

const { makeKey } = require('./cache');
const claude = require('./claude');
const { parseImageHeader } = require('./image-fetch');
const imageRender = require('./image-render');

const { renderError } = imageRender;

const DETECT_VERSION = 'detect-v3';
const MANGA_PROMPT_VERSION = 'image-manga-v2';
const MANGA_RENDER_VERSION = 'manga-render-v2';

const PROMPT_FILE = path.join(__dirname, 'prompts', `${MANGA_PROMPT_VERSION}.md`);
const DETECT_TIMEOUT_MS = 15000;
const DETECT_SCRIPT_PATH = path.join(__dirname, 'render', 'manga_detect.py');
const MANGA_RENDER_SCRIPT_PATH = path.join(__dirname, 'render', 'manga_render.py');

const MAX_REGIONS = 200;
const MAX_SRC_CHARS = 1000;
const MAX_DST_CHARS = 2000;
const MAX_TOTAL_CHARS = 40000;
const MAX_UNBOXED = 200;
const MAX_WHY_CHARS = 40;
const MAX_MARKED_BASE64 = Math.ceil((3 * 1024 * 1024) / 3) * 4;
const CATS = new Set(['say', 'sfx', 'title', 'none', 'same', 'cut']);
const SAME_MARK = 'same';
const MARKED_TYPES = new Set(['image/jpeg', 'image/png']);
const MANGA_STAT_KEYS = ['items', 'regions', 'drawn', 'missed', 'unmatched', 'tooLong', 'unrenderable', 'vertical', 'shrunk', 'free', 'glyphFallback', 'missingGlyphs'];

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
const strip = (s) => s.replace(/^[\s\x1c-\x1f\x85]+|[\s\x1c-\x1f\x85]+$/g, '');
const BREAK_MARK = /\|/g;
const unmark = (s) => s.replace(BREAK_MARK, '');

const MANGA_FAIL_MEMORY = 1000;
function createBoundedSet(max) {
  if (!Number.isInteger(max) || max < 1) max = MANGA_FAIL_MEMORY;
  const m = new Map();
  return {
    add(key, value = true) {
      m.delete(key);
      m.set(key, value);
      while (m.size > max) m.delete(m.keys().next().value);
    },
    has: (key) => m.has(key),
    get: (key) => m.get(key),
    size: () => m.size,
  };
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function validateRegions(regions, { width, height }) {
  if (!Array.isArray(regions) || regions.length === 0 || regions.length > MAX_REGIONS) throw new Error(`regions 必須是 1 到 ${MAX_REGIONS} 塊`);
  return regions.map((r, i) => {
    const n = i + 1;
    if (!isPlainObject(r)) throw new Error(`第 ${n} 塊必須是物件`);
    if (r.id !== n) throw new Error(`第 ${n} 塊的 id 必須是 ${n}`);
    const { box } = r;
    if (!Array.isArray(box) || box.length !== 4 || !box.every((v) => Number.isInteger(v))) throw new Error(`第 ${n} 塊的 box 必須是 4 個整數`);
    const [x1, y1, x2, y2] = box;
    if (!(x1 >= 0 && x1 < x2 && x2 <= width && y1 >= 0 && y1 < y2 && y2 <= height)) throw new Error(`第 ${n} 塊的 box 超出圖片`);
    if (r.dir !== 'h' && r.dir !== 'v') throw new Error(`第 ${n} 塊的 dir 必須是 "h" 或 "v"`);
    if (r.kind !== 'bubble' && r.kind !== 'free') throw new Error(`第 ${n} 塊的 kind 不對`);
    return { id: n, box: [x1, y1, x2, y2], dir: r.dir, kind: r.kind };
  });
}

function checkDetectOutput(res, { width, height, maxMarkedBase64 = MAX_MARKED_BASE64 }) {
  if (res.version !== DETECT_VERSION) throw renderError('IMAGE_RENDER_FAILED', 'detector-version');
  if (typeof res.manga !== 'boolean') throw renderError('IMAGE_RENDER_FAILED', 'bad-output');
  const why = typeof res.why === 'string' && /^[\w-]{1,40}$/.test(res.why) ? res.why.slice(0, MAX_WHY_CHARS) : null;
  const ms = Number.isInteger(res.ms) && res.ms >= 0 ? res.ms : null;
  if (!res.manga) return { manga: false, why, ms };
  let regions;
  try { regions = validateRegions(res.regions, { width, height }); } catch { throw renderError('IMAGE_RENDER_FAILED', 'bad-regions'); }
  const m = res.marked;
  if (!isPlainObject(m) || !MARKED_TYPES.has(m.mediaType) || typeof m.base64 !== 'string' || m.base64 === ''
    || m.base64.length > maxMarkedBase64 || m.base64.length % 4 !== 0 || !BASE64_RE.test(m.base64)) {
    throw renderError('IMAGE_RENDER_FAILED', 'bad-marked');
  }
  let hdr;
  try { hdr = parseImageHeader(Buffer.from(m.base64, 'base64')); } catch { throw renderError('IMAGE_RENDER_FAILED', 'bad-marked'); }
  if (hdr.mediaType !== m.mediaType || hdr.width !== width || hdr.height !== height) throw renderError('IMAGE_RENDER_FAILED', 'bad-marked');
  return { manga: true, why, regions, marked: { mediaType: m.mediaType, base64: m.base64 }, ms };
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function decodeMangaOutput(raw, regions, limits = {}) {
  const maxItems = Math.min(Number.isInteger(limits.maxItems) ? limits.maxItems : MAX_REGIONS, regions.length, MAX_REGIONS);
  if (!isPlainObject(raw)) throw new Error('輸出必須是一個 JSON 物件');
  if (!Array.isArray(raw.items)) throw new Error('items 必須是陣列');
  let unboxed = 0;
  if (raw.unboxed !== undefined) {
    if (!Number.isInteger(raw.unboxed) || raw.unboxed < 0 || raw.unboxed > MAX_UNBOXED) throw new Error(`unboxed 必須是 0 到 ${MAX_UNBOXED} 的整數`);
    unboxed = raw.unboxed;
  }
  const ids = new Set(regions.map((r) => r.id));
  const seen = new Set();
  const items = [];
  let dropped = 0;
  let total = 0;
  let firstError = null;
  raw.items.forEach((e, i) => {
    const n = i + 1;
    try {
      if (!Array.isArray(e) || e.length !== 4) throw new Error(`第 ${n} 筆必須是 [編號, 原文, 譯文, 類別]`);
      const [id, src, dst] = e;
      let cat = e[3];
      if (!Number.isInteger(id) || !ids.has(id)) throw new Error(`第 ${n} 筆的編號必須是圖上的編號（1 到 ${regions.length}）`);
      if (seen.has(id)) throw new Error(`第 ${n} 筆的編號重複`);
      if (typeof src !== 'string' || typeof dst !== 'string') throw new Error(`第 ${n} 筆的原文與譯文必須是字串`);
      if (src.length > MAX_SRC_CHARS) throw new Error(`第 ${n} 筆的原文超過 ${MAX_SRC_CHARS} 字元上限`);
      if (dst.length > MAX_DST_CHARS) throw new Error(`第 ${n} 筆的譯文超過 ${MAX_DST_CHARS} 字元上限`);
      if (typeof cat !== 'string' || !CATS.has(cat)) throw new Error(`第 ${n} 筆的類別必須是 say、sfx、title、none、same、cut 其中之一`);
      if (cat === 'say' && strip(unmark(dst)).toLowerCase() === SAME_MARK) cat = 'same';
      if (cat === 'say') {
        if (strip(src) === '') throw new Error(`第 ${n} 筆（say）的原文不可為空白`);
        if (strip(unmark(dst)) === '') throw new Error(`第 ${n} 筆（say）的譯文不可為空白`);
      }
      if (items.length >= maxItems) throw new Error(`最多 ${maxItems} 筆`);
      if (cat === 'say' && total + src.length + dst.length > MAX_TOTAL_CHARS) throw new Error(`原文與譯文合計最多 ${MAX_TOTAL_CHARS} 字元`);
      if (cat === 'say') total += src.length + dst.length;
      seen.add(id);
      items.push({ id, src, dst, cat });
    } catch (err) {
      dropped += 1;
      if (firstError === null) firstError = err.message;
    }
  });
  if (raw.items.length > 0 && items.length === 0) throw new Error(`沒有任何一筆合格（${firstError}）`);
  items.sort((a, b) => a.id - b.id);
  const missing = regions.filter((r) => !seen.has(r.id)).length;
  return { items, unboxed, dropped, missing };
}

function mangaBlocks(items, regions) {
  const byId = new Map(regions.map((r) => [r.id, r]));
  return items.filter((it) => it.cat === 'say').map((it) => {
    const r = byId.get(it.id);
    return { box: r.box.slice(), dir: r.dir, src: it.src, dst: unmark(it.dst) };
  });
}

let systemPromptCache = null;
function loadMangaSystemPrompt() {
  if (systemPromptCache === null) systemPromptCache = fs.readFileSync(PROMPT_FILE, 'utf8');
  return systemPromptCache;
}

function buildMangaPrompt({ width, height, targetLang, langName, count }) {
  return [
    `請讀出這張漫畫頁上每個紅色編號框裡的字，翻譯成「${langName || targetLang}」（targetLang = ${targetLang}），依照系統指示只輸出 JSON。`,
    `圖上的編號是 1 到 ${count}（regions=${count}），每個編號回一筆。圖片大小：width=${width}, height=${height}（像素）；不要回任何座標。`,
  ].join('\n');
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

const ROUTE_TASK = 'image-route';
const ROUTE_MODEL = 'local';
const ROUTE_PROMPT_VERSION = 'image-route-v1';
function mangaRouteCacheKey({ imageHash, detector = DETECT_VERSION }) {
  return makeKey({ task: ROUTE_TASK, model: ROUTE_MODEL, promptVersion: ROUTE_PROMPT_VERSION, input: { imageHash, detector } });
}

function mangaCacheKey({ imageHash, targetLang, model, thinking = false, detector = DETECT_VERSION }) {
  return makeKey({ task: 'image', model, promptVersion: MANGA_PROMPT_VERSION, input: { imageHash, targetLang, thinking: thinking === true ? true : undefined, detector } });
}

function mangaRenderCacheKey({ imageHash, targetLang, model, thinking = false, detector = DETECT_VERSION, renderVersion = MANGA_RENDER_VERSION }) {
  return makeKey({
    task: 'image', model, promptVersion: MANGA_PROMPT_VERSION,
    input: { imageHash, targetLang, thinking: thinking === true ? true : undefined, detector, renderVersion },
  });
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function createDetector({
  command, args = [], env, timeoutMs = DETECT_TIMEOUT_MS, maxStdoutBytes = imageRender.MAX_STDOUT_BYTES,
  maxMarkedBase64 = MAX_MARKED_BASE64, killTree, log, spawnOnceFn = claude.spawnOnce,
} = {}) {
  const available = () => typeof command === 'string' && command !== '' && fs.existsSync(command);

  async function detect({ buffer, mediaType, width, height, signal, track, blocked }) {
    if (signal && signal.aborted) throw renderError('CANCELLED', 'aborted');
    if (typeof blocked === 'function' && blocked()) throw renderError('COMPONENT_MAINTENANCE', 'maintenance');
    if (!available()) throw renderError('IMAGE_RENDER_UNAVAILABLE', 'no-interpreter');
    const input = `${JSON.stringify({ imageBase64: buffer.toString('base64'), mediaType, width, height })}\n`;
    const res = await imageRender.runScriptOnce({ command, args, env, input, timeoutMs, signal, track, maxStdoutBytes, killTree, log, spawnOnceFn });
    if (res.ok !== true) {
      const code = { IMAGE_TOO_LARGE: 'IMAGE_TOO_LARGE', IMAGE_UNSUPPORTED: 'IMAGE_UNSUPPORTED', DETECT_UNAVAILABLE: 'IMAGE_RENDER_UNAVAILABLE' }[res.code];
      throw renderError(code || 'IMAGE_RENDER_FAILED', typeof res.reason === 'string' ? res.reason : 'detector');
    }
    return checkDetectOutput(res, { width, height, maxMarkedBase64 });
  }

  return { available, detect };
}

function createMangaRenderer({
  command, args = [], env, timeoutMs = imageRender.RENDER_TIMEOUT_MS, maxStdoutBytes = imageRender.MAX_STDOUT_BYTES,
  maxOutputBase64 = imageRender.MAX_OUTPUT_BASE64, killTree, log, spawnOnceFn = claude.spawnOnce,
} = {}) {
  const available = () => typeof command === 'string' && command !== '' && fs.existsSync(command);

  async function render({ buffer, mediaType, width, height, items, targetLang, signal, track, blocked }) {
    if (signal && signal.aborted) throw renderError('CANCELLED', 'aborted');
    if (typeof blocked === 'function' && blocked()) throw renderError('COMPONENT_MAINTENANCE', 'maintenance');
    if (!available()) throw renderError('IMAGE_RENDER_UNAVAILABLE', 'no-interpreter');
    const req = { imageBase64: buffer.toString('base64'), mediaType, width, height, targetLang, items: items.map((it) => ({ id: it.id, dst: it.dst })) };
    const input = `${JSON.stringify(req)}\n`;
    const res = await imageRender.runScriptOnce({ command, args, env, input, timeoutMs, signal, track, maxStdoutBytes, killTree, log, spawnOnceFn });
    if (res.ok !== true) throw imageRender.scriptFailure(res);
    const img = imageRender.checkOutputImage(res, { width, height, maxOutputBase64 });
    if (!isPlainObject(res.stats) || res.stats.detector !== DETECT_VERSION) throw renderError('IMAGE_RENDER_FAILED', 'detector-version');
    return { mediaType: img.mediaType, base64: img.base64, stats: imageRender.cleanStats(res.stats, MANGA_STAT_KEYS) };
  }

  return { available, render };
}

let testManga = null;
function defaultManga() {
  if (testManga) return testManga;
  const command = imageRender.defaultInterpreterPath(process.env);
  return {
    detector: createDetector({ command, args: ['-I', '-B', DETECT_SCRIPT_PATH] }),
    renderer: createMangaRenderer({ command, args: ['-I', '-B', MANGA_RENDER_SCRIPT_PATH] }),
  };
}
function setMangaForTests(m) { testManga = m || null; }

module.exports = {
  DETECT_VERSION,
  MANGA_PROMPT_VERSION,
  MANGA_RENDER_VERSION,
  DETECT_TIMEOUT_MS,
  DETECT_SCRIPT_PATH,
  MANGA_RENDER_SCRIPT_PATH,
  MAX_REGIONS,
  MAX_UNBOXED,
  MANGA_STAT_KEYS,
  ROUTE_TASK,
  ROUTE_MODEL,
  ROUTE_PROMPT_VERSION,
  MANGA_FAIL_MEMORY,
  createBoundedSet,
  validateRegions,
  checkDetectOutput,
  decodeMangaOutput,
  mangaBlocks,
  loadMangaSystemPrompt,
  buildMangaPrompt,
  mangaRouteCacheKey,
  mangaCacheKey,
  mangaRenderCacheKey,
  createDetector,
  createMangaRenderer,
  defaultManga,
  setMangaForTests,
};
