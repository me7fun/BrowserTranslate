'use strict';
//   翻譯引擎（image.translator）與本機那一套（image-local.js）怎麼分流：plans/yakuru-image-one-pipeline.md 第 1 節
//
// 交件帶 join（上下相鄰的兩張）是另一種工作「接縫」，整件在 image-join.js（plans/yakuru-webtoon-join.md〈設計一〉），名額也另計。
//
//

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const { makeKey } = require('./cache');
const { runClaudeImageJson, runClaudeJson, NOT_LOGGED_IN_MESSAGE, NOT_FOUND_MESSAGE } = require('./claude');
const { HttpError } = require('./security');
const { LANG_NAMES, ts, formatUsage, settleEntry, normalizeTargetLang } = require('./subtitles');
const { fetchImage: defaultFetchImage, parseImageHeader, normalizeOrigin, DEFAULT_MAX_BYTES } = require('./image-fetch');
const imageRender = require('./image-render');
const imageLocal = require('./image-local');
const imageJoin = require('./image-join');
const imageManga = require('./image-manga');
const { runMangaRoute } = require('./image-manga-job');
const { THINKING_OFF_ENV } = require('./image-text');
const { SPLIT_VERSION, needsSplit } = require('./image-long');
const { usableLongCache, startLongRead } = require('./image-long-job');
const { GOOGLE_PUBLIC } = require('./google-text');
const { PLAMO_PUBLIC } = require('./plamo-translate');

const TASK = 'image';
const PROMPT_VERSION = 'image-v4';
const PROMPT_FILE = path.join(__dirname, 'prompts', `${PROMPT_VERSION}.md`);
const MAX_URL_CHARS = 4096;
const MAX_ORIGIN_CHARS = 256;
const MAX_BLOCKS = 200;
const LEGACY_MAX_BLOCKS = 80;
const MAX_KEEP = 400;
const SAME_MARK = 'same';
const MAX_SRC_CHARS = 1000;
const MAX_DST_CHARS = 2000;
const MAX_TOTAL_CHARS = 40000;
const MAX_ACTIVE_JOBS = 8;
const MAX_DOWNLOADS = 4;
const MAX_RENDERS = 1;
const RENDERED_TYPES = new Set(['image/png', 'image/jpeg']);
const CONTENT_TYPES = new Set(['image/png', 'image/jpeg']);
const MAX_CONTENT_BYTES = DEFAULT_MAX_BYTES;
const MAX_CONTENT_BASE64 = Math.ceil(MAX_CONTENT_BYTES / 3) * 4;
const MAX_SUBMIT_BODY_BYTES = 6 * 1024 * 1024;
const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/;

let systemPromptCache = null;
function loadSystemPrompt() {
  if (systemPromptCache === null) systemPromptCache = fs.readFileSync(PROMPT_FILE, 'utf8');
  return systemPromptCache;
}

const badRequest = (message) => new HttpError(400, 'INVALID_REQUEST', message);
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');
const defaultLog = { info: (...a) => console.log(...a), warn: (...a) => console.warn(...a) };

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function decodeImageContent(s) {
  if (typeof s !== 'string' || s === '') throw badRequest('imageBase64 必須是非空字串');
  if (s.length > MAX_CONTENT_BASE64) throw new HttpError(413, 'IMAGE_TOO_LARGE', '圖片太大，無法翻譯');
  if (s.length % 4 !== 0 || !BASE64_RE.test(s)) throw badRequest('imageBase64 不是合法的 base64');
  const buf = Buffer.from(s, 'base64');
  if (buf.toString('base64') !== s) throw badRequest('imageBase64 不是合法的 base64');
  if (buf.length > MAX_CONTENT_BYTES) throw new HttpError(413, 'IMAGE_TOO_LARGE', '圖片太大，無法翻譯');
  return buf;
}

// 帶 join 的（接縫，plans/yakuru-webtoon-join.md 第 3、8 節）：回 { join: { above, below }（每邊是 { url } 或 { content, mediaType, font? }）, needBase, targetLang, pageOrigin }
function validateImageRequest(body) {
  if (!isPlainObject(body)) throw badRequest('請求內容必須是 JSON 物件');
  const source = body.join === undefined ? { ...validateSource(body), ...stackedOf(body) } : imageJoin.validateJoinRequest(body, {
    badRequest, validateSource, maxContentChars: MAX_SUBMIT_BODY_BYTES, tooLarge: () => new HttpError(413, 'IMAGE_TOO_LARGE', '圖片太大，無法翻譯'),
  });
  return { ...source, targetLang: normalizeTargetLang(body.targetLang), pageOrigin: originOf(body) };
}

function validateSource(body) {
  const hasUrl = body.url !== undefined;
  const hasContent = body.imageBase64 !== undefined;
  if (hasUrl && hasContent) throw badRequest('url 與 imageBase64 只能帶一個');
  if (hasContent) {
    const { mediaType } = body;
    if (typeof mediaType !== 'string' || !CONTENT_TYPES.has(mediaType)) throw badRequest('mediaType 只接受 image/jpeg 或 image/png');
    const content = decodeImageContent(body.imageBase64);
    return { content, mediaType };
  }
  const { url } = body;
  if (typeof url !== 'string' || url === '') throw badRequest('url 必須是非空字串');
  if (url.length > MAX_URL_CHARS) throw badRequest(`url 超過 ${MAX_URL_CHARS} 字元上限`);
  let u;
  try { u = new URL(url); } catch { throw badRequest('url 不是合法的網址'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw badRequest('url 只接受 http 或 https');
  if (u.username || u.password) throw badRequest('url 不可包含帳號密碼');
  return { url: u.href };
}

// 腳本看版面說「上下有緊貼的鄰圖」（條漫切片）；只影響選 Claude 時分不分漫畫（plans/yakuru-webtoon-join.md〈設計二〉）
function stackedOf({ stacked }) {
  if (stacked !== undefined && typeof stacked !== 'boolean') throw badRequest('stacked 必須是布林');
  return stacked ? { stacked } : {};
}

function originOf(body) {
  return typeof body.pageOrigin === 'string' && body.pageOrigin.length <= MAX_ORIGIN_CHARS ? normalizeOrigin(body.pageOrigin) : null;
}

const BLOCK_KEYS = new Set(['box', 'dir', 'src', 'dst']);
const KEEP_KEYS = new Set(['box', 'dir']);
const onlyKeys = (obj, allowed) => Object.keys(obj).every((k) => allowed.has(k));

function checkText(v, name, max) {
  if (typeof v !== 'string') throw new Error(`${name} 必須是字串`);
  if (v.trim() === '') throw new Error(`${name} 不可為空白`);
  if (v.length > max) throw new Error(`${name} 超過 ${max} 字元上限`);
}

function checkBox(box, name, { width, height }) {
  if (!Array.isArray(box) || box.length !== 4 || !box.every((v) => typeof v === 'number' && Number.isFinite(v))) {
    throw new Error(`${name}的 box 必須是 4 個數字 [x1, y1, x2, y2]`);
  }
  const [x1, y1, x2, y2] = box;
  if (!(x1 >= 0 && x1 < x2 && x2 <= width)) throw new Error(`${name}的 box 必須滿足 0 ≤ x1 < x2 ≤ ${width}`);
  if (!(y1 >= 0 && y1 < y2 && y2 <= height)) throw new Error(`${name}的 box 必須滿足 0 ≤ y1 < y2 ≤ ${height}`);
  return [x1, y1, x2, y2];
}

function validateImageOutput(data, { width, height }) {
  if (!isPlainObject(data)) throw new Error('輸出必須是一個 JSON 物件');
  if (!onlyKeys(data, new Set(['blocks', 'keep']))) throw new Error('輸出只能有 blocks、keep 兩個欄位');
  if (!Array.isArray(data.blocks)) throw new Error('blocks 必須是陣列');
  if (data.blocks.length > MAX_BLOCKS) throw new Error(`blocks 最多 ${MAX_BLOCKS} 塊`);
  let total = 0;
  const blocks = data.blocks.map((b, i) => {
    const n = i + 1;
    if (!isPlainObject(b)) throw new Error(`第 ${n} 塊必須是物件`);
    if (!onlyKeys(b, BLOCK_KEYS)) throw new Error(`第 ${n} 塊只能有 box、dir、src、dst 四個欄位`);
    const box = checkBox(b.box, `第 ${n} 塊`, { width, height });
    if (b.dir !== 'h' && b.dir !== 'v') throw new Error(`第 ${n} 塊的 dir 必須是 "h" 或 "v"`);
    checkText(b.src, `第 ${n} 塊的 src`, MAX_SRC_CHARS);
    checkText(b.dst, `第 ${n} 塊的 dst`, MAX_DST_CHARS);
    total += b.src.length + b.dst.length;
    return { box, dir: b.dir, src: b.src, dst: b.dst };
  });
  if (total > MAX_TOTAL_CHARS) throw new Error(`所有塊的 src 與 dst 合計最多 ${MAX_TOTAL_CHARS} 字元`);
  const rawKeep = data.keep === undefined ? [] : data.keep;
  if (!Array.isArray(rawKeep)) throw new Error('keep 必須是陣列');
  if (rawKeep.length > MAX_KEEP) throw new Error(`keep 最多 ${MAX_KEEP} 個`);
  const keep = rawKeep.map((k, i) => {
    const n = i + 1;
    if (!isPlainObject(k)) throw new Error(`keep 第 ${n} 個必須是物件`);
    if (!onlyKeys(k, KEEP_KEYS)) throw new Error(`keep 第 ${n} 個只能有 box、dir 兩個欄位`);
    const box = checkBox(k.box, `keep 第 ${n} 個`, { width, height });
    if (k.dir !== 'h' && k.dir !== 'v') throw new Error(`keep 第 ${n} 個的 dir 必須是 "h" 或 "v"`);
    return { box, dir: k.dir };
  });
  return { blocks, keep };
}

const isSameDst = (dst, targetLang) => targetLang !== 'en' && dst.trim().toLowerCase() === SAME_MARK;

function decodeEntry(e, n, wh, targetLang) {
  let box;
  let dir;
  let src;
  let dst;
  let same = false;
  if (Array.isArray(e)) {
    if (e.length !== 6 && e.length !== 7) throw new Error(`第 ${n} 塊必須是 [x1,y1,x2,y2,"h|v",原文,譯文] 或 [x1,y1,x2,y2,"h|v","same"]`);
    box = e.slice(0, 4);
    [, , , , dir] = e;
    if (e.length === 6) {
      if (e[5] !== SAME_MARK) throw new Error(`第 ${n} 塊有 6 個值時最後一個必須是 "same"`);
      same = true;
    } else {
      [, , , , , src, dst] = e;
    }
  } else if (isPlainObject(e)) {
    if (!onlyKeys(e, BLOCK_KEYS)) throw new Error(`第 ${n} 塊只能有 box、dir、src、dst 四個欄位`);
    ({ box, dir, src, dst } = e);
  } else {
    throw new Error(`第 ${n} 塊必須是陣列`);
  }
  const b = checkBox(box, `第 ${n} 塊`, wh);
  if (dir !== 'h' && dir !== 'v') throw new Error(`第 ${n} 塊的 dir 必須是 "h" 或 "v"`);
  if (same) return { box: b, dir, same: true };
  checkText(src, `第 ${n} 塊的 src`, MAX_SRC_CHARS);
  checkText(dst, `第 ${n} 塊的 dst`, MAX_DST_CHARS);
  if (isSameDst(dst, targetLang)) return { box: b, dir, same: true };
  return { box: b, dir, src, dst };
}

function salvageBox(e, wh) {
  const box = Array.isArray(e) ? e.slice(0, 4) : (isPlainObject(e) ? e.box : null);
  try {
    const b = checkBox(box, '', wh);
    const dir = Array.isArray(e) ? e[4] : e.dir;
    return { box: b, dir: dir === 'v' ? 'v' : 'h' };
  } catch {
    return null;
  }
}

function decodeImageOutput(data, wh, targetLang) {
  if (!isPlainObject(data)) throw new Error('輸出必須是一個 JSON 物件');
  if (!Array.isArray(data.blocks)) throw new Error('blocks 必須是陣列');
  const blocks = [];
  const keep = [];
  const addKeep = (k) => { if (k && keep.length < MAX_KEEP) keep.push({ box: k.box, dir: k.dir }); };
  let dropped = 0;
  let truncated = 0;
  let valid = 0;
  let total = 0;
  let firstError = null;
  data.blocks.forEach((e, i) => {
    let d;
    try {
      d = decodeEntry(e, i + 1, wh, targetLang);
    } catch (err) {
      dropped += 1;
      if (firstError === null) firstError = err.message;
      addKeep(salvageBox(e, wh));
      return;
    }
    if (valid >= MAX_BLOCKS || (!d.same && total + d.src.length + d.dst.length > MAX_TOTAL_CHARS)) {
      truncated += 1;
      addKeep(d);
      return;
    }
    valid += 1;
    if (d.same) { addKeep(d); return; }
    total += d.src.length + d.dst.length;
    blocks.push({ box: d.box, dir: d.dir, src: d.src, dst: d.dst });
  });
  if (data.blocks.length > 0 && valid === 0) throw new Error(`沒有任何一塊合格（${firstError}）`);
  return { blocks, keep, dropped, truncated };
}

function blockLimitOf(body) {
  const v = isPlainObject(body) ? body.maxBlocks : undefined;
  return Number.isInteger(v) && v >= 1 ? Math.min(v, MAX_BLOCKS) : LEGACY_MAX_BLOCKS;
}

function buildImagePrompt({ width, height, targetLang }) {
  return [
    `請辨識這張圖片裡的文字，翻譯成「${LANG_NAMES[targetLang] || targetLang}」（targetLang = ${targetLang}），依照系統指示只輸出 JSON。`,
    `圖片大小：width=${width}, height=${height}（像素）。box 一律用這個像素座標系 [x1, y1, x2, y2]：0 ≤ x1 < x2 ≤ ${width}、0 ≤ y1 < y2 ≤ ${height}。`,
  ].join('\n');
}

function imageCacheKey({ imageHash, targetLang, model, thinking = false, split }) {
  return makeKey({ task: TASK, model, promptVersion: PROMPT_VERSION, input: { imageHash, targetLang, thinking: thinking === true ? true : undefined, split } });
}

function imageRenderCacheKey({ imageHash, targetLang, model, thinking = false, split, renderVersion = imageRender.RENDER_VERSION }) {
  return makeKey({
    task: TASK, model, promptVersion: PROMPT_VERSION,
    input: { imageHash, targetLang, thinking: thinking === true ? true : undefined, split, renderVersion },
  });
}

const urlKeyOf = (url, pageOrigin) => sha256(`${pageOrigin || ''}\n${url}`);
const contentKeyOf = (buf) => `content:${sha256(buf)}`;

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

const PUBLIC_ERRORS = Object.freeze({
  CANCELLED: [undefined, '排隊中的翻譯已取消（用戶端已中斷連線）'],
  FEATURE_DISABLED: [403, '圖片翻譯已在設定裡關閉'],
  QUEUE_FULL: [503, '進行中的圖片翻譯太多了，請稍後再試'],
  JOIN_BUSY: [503, '正在接另一條縫，請稍後再試'],
  SHUTTING_DOWN: [503, '伺服器正在關閉，不再接受翻譯'],
  ISOLATION_CHECK_FAILED: [503, '隔離自檢不通過，暫停翻譯（原因請看設定頁的「伺服器」分頁）'],
  IMAGE_URL_BLOCKED: [400, '圖片網址不允許（只接受公開網路上的 http／https 圖片）'],
  IMAGE_TOO_LARGE: [413, '圖片太大，無法翻譯'],
  IMAGE_UNSUPPORTED: [415, '不支援這張圖的格式（只支援 PNG、JPEG、GIF、WebP）'],
  IMAGE_FETCH_FAILED: [502, '抓不到這張圖'],
  IMAGE_FETCH_TIMEOUT: [504, '下載圖片超過時限'],
  TIMEOUT: [504, '圖片翻譯超過時限'],
  SPAWN_ERROR: [502, '無法啟動 claude'],
  CLAUDE_EXIT_ERROR: [502, 'claude 執行失敗'],
  // Claude Code 沒登入／找不到（plans/yakuru-claude-onboarding.md）：訊息固定，不帶 stderr 或 result 原文
  CLAUDE_NOT_LOGGED_IN: [503, NOT_LOGGED_IN_MESSAGE],
  CLAUDE_NOT_FOUND: [503, NOT_FOUND_MESSAGE],
  CLAUDE_ENVELOPE_ERROR: [502, 'claude 的輸出格式不正確'],
  INVALID_MODEL_JSON: [502, '模型回覆不是合法的 JSON'],
  SCHEMA_MISMATCH: [502, '模型回覆的格式不符合要求'],
  IMAGE_RENDER_UNAVAILABLE: [503, '無法產生譯圖：需要本機 Python 環境（%LOCALAPPDATA%\\Yakuru\\whisper-venv，含 opencv 與 pillow）'],
  IMAGE_RENDER_FAILED: [502, '產生譯圖失敗'],
  MANGA_LOCAL_NOT_INSTALLED: [503, '缺「漫畫本機翻譯」元件，請到設定頁安裝，或把圖片翻譯改成 Claude'],
  ...PLAMO_PUBLIC,
  ...GOOGLE_PUBLIC,
  COMPONENT_MAINTENANCE: [503, '正在安裝或移除元件，請稍後再試'],
  INTERNAL_ERROR: [500, '圖片翻譯發生內部錯誤'],
});
const PUBLIC_MARK = Symbol('yakuru.image.publicError');
const RECORDED = Symbol('yakuru.image.recorded');

function publicError(err, log) {
  if (err && err[PUBLIC_MARK]) return err;
  const known = err && typeof err.code === 'string' && Object.prototype.hasOwnProperty.call(PUBLIC_ERRORS, err.code);
  const code = known ? err.code : 'INTERNAL_ERROR';
  if (!known && log) {
    const frames = String((err && err.stack) || '').split('\n').filter((l) => /^\s+at /.test(l)).join('\n');
    log.warn(`[yakuru] ${ts()} 警告：圖片翻譯未預期的錯誤（${(err && err.name) || typeof err}）${frames ? `\n${frames}` : ''}`);
  }
  const [status, message] = PUBLIC_ERRORS[code];
  const e = new Error(message);
  e.name = 'ImageTranslateError';
  e.code = code;
  if (status !== undefined) e.status = status;
  e.retried = Boolean(err && err.retried);
  Object.defineProperty(e, PUBLIC_MARK, { value: true });
  if (known && err && typeof err.reason === 'string' && /^[\w=:.-]{1,40}$/.test(err.reason)) {
    Object.defineProperty(e, 'detail', { value: err.reason });
  }
  return e;
}

const errorInfo = (pub) => ({ code: pub.code, message: pub.message });
const copyResult = (r, limit = MAX_BLOCKS) => {
  const out = {
    width: r.width, height: r.height,
    blocks: r.blocks.slice(0, limit).map((b) => ({ box: b.box.slice(), dir: b.dir, src: b.src, dst: b.dst })),
    rendered: r.rendered ? { mediaType: r.rendered.mediaType, base64: r.rendered.base64 } : null,
  };
  if (r.partial === true || r.blocks.length > limit || r.missed > 0 || r.unboxed > 0 || r.cut > 0) out.partial = true;
  // 哪一邊可能被切在兩張圖中間、和縫無關的漏翻數（plans/yakuru-webtoon-join.md 第 2 節）：只有本機路線、有值才有
  const { seam, missedOther } = imageLocal.cachedSeam(r);
  if (seam) {
    out.seam = seam;
    out.missedOther = missedOther + Math.max(0, r.blocks.length - limit);
  }
  return out;
};

function hostOf(url) {
  try { return new URL(url).hostname || '-'; } catch { return '-'; }
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function createSemaphore(max) {
  let active = 0;
  const waiting = [];
  const pump = () => {
    while (active < max && waiting.length) {
      const w = waiting.shift();
      active += 1;
      let released = false;
      w.resolve(() => { if (released) return; released = true; active -= 1; pump(); });
    }
  };
  return {
    acquire() {
      let w;
      const promise = new Promise((resolve, reject) => { w = { resolve, reject }; });
      promise.catch(() => {});
      waiting.push(w);
      pump();
      const cancel = (err) => {
        const i = waiting.indexOf(w);
        if (i === -1) return false;
        waiting.splice(i, 1);
        w.reject(err);
        return true;
      };
      return { promise, cancel };
    },
    rejectAll(err) { for (const w of waiting.splice(0)) w.reject(err); },
    stats: () => ({ active, waiting: waiting.length }),
  };
}

//           late: 判斷到期後還在 worker 裡的長圖（見 image-local.js 檔頭、plans/yakuru-webtoon-join.md〈設計二〉）}
const stateByQueue = new WeakMap();
function getState(queue, signal) {
  let st = stateByQueue.get(queue);
  if (!st) {
    st = {
      jobs: new Map(), claude: new Map(), dl: createSemaphore(MAX_DOWNLOADS), render: createSemaphore(MAX_RENDERS), closed: false, hooked: false,
      mangaFailed: imageManga.createBoundedSet(imageManga.MANGA_FAIL_MEMORY), joins: new Map(), recent: imageJoin.createRecentBytes(), late: null,
    };
    stateByQueue.set(queue, st);
  }
  if (signal && !st.hooked) {
    st.hooked = true;
    const onShutdown = () => {
      st.closed = true;
      st.dl.rejectAll(Object.assign(new Error('shutdown'), { code: 'SHUTTING_DOWN' }));
      st.render.rejectAll(Object.assign(new Error('shutdown'), { code: 'SHUTTING_DOWN' }));
      for (const entry of st.jobs.values()) if (entry.dlCtl) entry.dlCtl.abort();
      for (const rec of st.claude.values()) rec.ctl.abort();
      for (const join of st.joins.values()) join.ctl.abort();
      if (st.late) st.late.ctl.abort();
      st.recent.close();
    };
    if (signal.aborted) onShutdown();
    else signal.addEventListener('abort', onShutdown, { once: true });
  }
  return st;
}

function validRendered(r) {
  return isPlainObject(r) && RENDERED_TYPES.has(r.mediaType) && typeof r.base64 === 'string' && r.base64 !== ''
    && r.base64.length <= imageRender.MAX_OUTPUT_BASE64 && /^[A-Za-z0-9+/]+={0,2}$/.test(r.base64);
}

async function readCachedRender(cache, key, log) {
  const base = await readCachedResult(cache, key, log, true);
  if (!base) return null;
  return renderedFrom(base);
}

function renderedFrom(base) {
  const { rendered } = base.raw;
  if (base.blocks.length === 0 ? rendered !== null : !validRendered(rendered)) return null;
  const out = {
    width: base.width, height: base.height, blocks: base.blocks, keep: base.keep,
    rendered: rendered ? { mediaType: rendered.mediaType, base64: rendered.base64 } : null,
  };
  if (Number.isInteger(base.raw.missed) && base.raw.missed > 0) out.missed = base.raw.missed;
  Object.assign(out, imageLocal.cachedSeam(base.raw));
  return out;
}

async function readCachedResult(cache, key, log, withRaw = false) {
  let hit = null;
  try {
    hit = await cache.get(key);
  } catch (e) {
    log.warn(`[yakuru] ${ts()} 警告：讀取圖片翻譯快取失敗，當作沒有快取（${(e && e.code) || (e && e.name) || 'ERROR'}）`);
    return null;
  }
  if (!hit || !isPlainObject(hit.data)) return null;
  const { width, height } = hit.data;
  if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) return null;
  try {
    const inner = { blocks: hit.data.blocks };
    if (hit.data.keep !== undefined) inner.keep = hit.data.keep;
    const out = { width, height, ...validateImageOutput(inner, { width, height }) };
    if (withRaw) out.raw = hit.data;
    return out;
  } catch {
    return null;
  }
}

function moveSameToKeep(cached, targetLang) {
  if (!cached) return cached;
  const blocks = [];
  const keep = [...cached.keep];
  for (const b of cached.blocks) {
    if (isSameDst(b.dst, targetLang)) keep.push({ box: b.box, dir: b.dir });
    else blocks.push(b);
  }
  return { ...cached, blocks, keep: keep.slice(0, MAX_KEEP) };
}

async function readCacheData(cache, key, log) {
  let hit = null;
  try {
    hit = await cache.get(key);
  } catch (e) {
    log.warn(`[yakuru] ${ts()} 警告：讀取圖片翻譯快取失敗，當作沒有快取（${(e && e.code) || (e && e.name) || 'ERROR'}）`);
    return null;
  }
  return hit && isPlainObject(hit.data) ? hit.data : null;
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

async function runImageJob(entry, ctx) {
  const { req, model, thinking, history, log, ensureIsolation, fetchImageFn, state, cache, renderer } = ctx;
  const t0 = Date.now();
  const d = entry.desc;
  const line = (result, extra = '') => `task=${TASK} ${routeTag(d)}model=${model} urlHost=${d.host} bytes=${d.bytes} dims=${d.dims} blocks=${d.blocks} ${extra}result=${result} src=${d.src}`;
  const record = (row) => history.add({ task: TASK, model, count: d.blocks === '-' ? 0 : d.blocks, ...routeRow(d), ...row });
  const settleCached = (result) => {
    d.blocks = result.blocks.length;
    d.dims = `${result.width}x${result.height}`;
    const durationMs = Date.now() - t0;
    log.info(`[yakuru] ${ts()} 圖片翻譯 ${line('ok', `cached=true durationMs=${durationMs} `)}`);
    record({ durationMs, cached: true, retried: false, ok: true });
    settleEntry(state.jobs, entry, true, { result, cached: true, retried: false, durationMs });
  };
  try {
    if (ensureIsolation && ctx.local.translator === 'claude') await ensureIsolation();
    if (entry.settled) return;

    const shuttingDown = () => Object.assign(new Error('shutdown'), { code: 'SHUTTING_DOWN' });
    if (state.closed) throw shuttingDown();
    let img;
    let header;
    let downloadMs = 0;
    if (ctx.content) {
      img = { buffer: ctx.content };
      ctx.content = null;
      header = parseImageHeader(img.buffer);
      if (header.mediaType !== req.mediaType) throw Object.assign(new Error('mediaType mismatch'), { code: 'IMAGE_UNSUPPORTED', reason: 'content-type' });
    } else {
      entry.stage = 'wait-dl';
      entry.dlWait = state.dl.acquire();
      let release;
      try { release = await entry.dlWait.promise; } finally { entry.dlWait = null; }
      try {
        if (entry.settled) return;
        if (state.closed) throw shuttingDown();
        entry.stage = 'downloading';
        entry.dlCtl = new AbortController();
        const dlStart = Date.now();
        img = await fetchImageFn(req.url, { pageOrigin: req.pageOrigin, signal: entry.dlCtl.signal });
        downloadMs = Date.now() - dlStart;
        if (entry.settled) return;
        if (!img || !Buffer.isBuffer(img.buffer)) throw Object.assign(new Error('fetchImage 回傳格式不對'), { code: 'INTERNAL_ERROR' });
        header = parseImageHeader(img.buffer);
        if (imageLocal.installed(ctx.local)) state.recent.put(urlKeyOf(req.url, req.pageOrigin), img.buffer); // 給接縫用，單張自己不讀（plans/yakuru-webtoon-join.md 第 5 節）
      } catch (err) {
        if (err && err.code === 'IMAGE_FETCH_ABORTED') throw Object.assign(new Error('aborted'), { code: state.closed ? 'SHUTTING_DOWN' : 'CANCELLED' });
        throw err;
      } finally {
        release();
        entry.dlCtl = null;
        entry.stage = 'start';
      }
    }
    d.bytes = img.buffer.length;
    d.dims = `${header.width}x${header.height}`;
    const tall = needsSplit(header);
    // 長圖選 Claude：先由本機判斷是不是條漫，不是（或沒辦法判斷）才切段讀（plans/yakuru-webtoon-join.md〈設計二〉、plans/yakuru-image-long.md）；選 Google／PLaMo、或沒登入而暫時改用 Google 走本機（plans/yakuru-webtoon.md〈走哪條路〉）
    const long = ctx.local.translator === 'claude' && tall;
    imageRender.inspectRenderable(img.buffer, header, { long: tall });
    const keyArgs = { imageHash: sha256(img.buffer), targetLang: req.targetLang, model, thinking, split: long ? SPLIT_VERSION : undefined };
    const renderKey = imageRenderCacheKey(keyArgs);
    if ((!long || imageLocal.canJudgeLong(ctx.local)) && await imageLocal.runLocalRoute(entry, ctx, {
      buffer: img.buffer, header, imageHash: keyArgs.imageHash, long, oneStageKey: renderKey, t0, downloadMs, hooks: LOCAL_HOOKS,
    })) return;
    if (!long && ctx.local.translator === 'claude' && !imageLocal.installed(ctx.local)
      && await runMangaRoute(entry, ctx, { buffer: img.buffer, header, keyArgs, t0, downloadMs, line, settleCached, kit: MANGA_KIT })) return;
    if (entry.settled) return;

    const hit = await readCachedRender(cache, renderKey, log);
    if (entry.settled) return;
    if (hit) { settleCached(hit); return; }

    let rec = state.claude.get(renderKey);
    if (!rec) {
      if (ctx.maintenance && ctx.maintenance()) throw Object.assign(new Error('maintenance'), { code: 'COMPONENT_MAINTENANCE' });
      if (!renderer.available()) throw Object.assign(new Error('no renderer'), { code: 'IMAGE_RENDER_UNAVAILABLE', reason: 'no-interpreter' });
      const cachedBlocks = moveSameToKeep(await readCachedResult(cache, imageCacheKey(keyArgs), log, long), req.targetLang);
      if (entry.settled) return;
      rec = state.claude.get(renderKey);
      if (!rec) rec = startShared({ ...ctx, long, renderKey, blocksKey: imageCacheKey(keyArgs), cachedBlocks: long ? usableLongCache(cachedBlocks, header) : cachedBlocks, buffer: img.buffer, header, desc: { ...d } });
    }
    rec.count += 1;
    entry.stage = 'wait-claude';
    entry.claudeRec = rec;
    img = null;
    const value = await rec.promise;
    if (entry.settled) return;
    d.blocks = value.result.blocks.length;
    const tm = value.timing || {};
    const stages = `downloadMs=${downloadMs} queueMs=${tm.queueMs || 0} claudeMs=${tm.claudeMs || 0} renderMs=${tm.renderMs || 0} `;
    const missed = value.result.missed > 0 ? value.result.missed : 0;
    const part = value.result.partial || missed ? `partial=true ${missed ? `missed=${missed} ` : ''}` : '';
    log.info(`[yakuru] ${ts()} 圖片翻譯 ${line('ok', `cached=${value.cached} durationMs=${Date.now() - t0} retried=${value.retried} ${stages}${part}`)}`);
    settleEntry(state.jobs, entry, true, value);
  } catch (err) {
    const pub = publicError(err, log);
    if (pub.code !== 'CANCELLED' && !entry.settled) {
      try {
        const detail = pub.detail ? ` detail=${pub.detail}` : '';
        log.info(`[yakuru] ${ts()} 圖片翻譯 ${line(pub.code, `cached=false durationMs=${Date.now() - t0} `)}${detail}`);
        if (!pub[RECORDED]) record({ durationMs: Date.now() - t0, cached: false, retried: false, ok: false, error: errorInfo(pub) });
      } catch { }
    }
    settleEntry(state.jobs, entry, false, pub);
  } finally {
    if (!entry.settled) settleEntry(state.jobs, entry, false, publicError({ code: 'INTERNAL_ERROR' }));
  }
}

const routeTag = (d) => (d && d.route ? `route=${d.route} ` : '');
const routeRow = (d) => (d && d.route ? { route: 'manga' } : {});

function enqueueClaude(ctx, rec, { desc, timing, stopped, prompt, systemPrompt, image, validate, finish }) {
  const { model, thinking, timeoutMs, store, queue, history, log, ensureIsolation, runClaude, runClaudeText, claudeOptions, state } = ctx;
  const enqueuedAt = Date.now();
  return queue.enqueue(async () => {
    rec.phase = 'claude';
    const start = Date.now();
    timing.queueMs = start - enqueuedAt;
    const q = queue.getStats();
    log.info(`[yakuru] ${ts()} 翻譯開始 task=${TASK} ${routeTag(desc)}model=${model} urlHost=${desc.host} bytes=${desc.bytes} dims=${desc.dims} cached=false active=${q.active} pending=${q.pending}`);
    try {
      if (rec.ctl.signal.aborted) throw stopped();
      if (ensureIsolation) await ensureIsolation();
      if (rec.ctl.signal.aborted) throw stopped();
      const signals = [rec.ctl.signal];
      if (claudeOptions.signal) signals.push(claudeOptions.signal);
      const runOpts = {
        ...claudeOptions,
        prompt,
        model,
        timeoutMs,
        config: store.get(),
        validate,
        systemPrompt,
      };
      if (image) runOpts.image = image();
      if (!thinking) runOpts.env = { ...claudeOptions.env, ...THINKING_OFF_ENV };
      runOpts.signal = signals.length > 1 ? AbortSignal.any(signals) : signals[0];
      const res = await (image ? runClaude : runClaudeText)(runOpts);
      if (rec.ctl.signal.aborted) throw stopped();
      return await finish(res, start);
    } catch (err) {
      const cancelled = rec.ctl.signal.aborted && !state.closed;
      const pub = publicError(rec.ctl.signal.aborted ? stopped() : err, log);
      const durationMs = Date.now() - start;
      log.info(`[yakuru] ${ts()} 翻譯結束 task=${TASK} ${routeTag(desc)}model=${model} urlHost=${desc.host} bytes=${desc.bytes} dims=${desc.dims} durationMs=${durationMs} result=${pub.code} retried=${pub.retried}`);
      if (!cancelled) {
        history.add({ task: TASK, model, count: 0, ...routeRow(desc), durationMs, cached: false, retried: pub.retried, ok: false, error: errorInfo(pub) });
        Object.defineProperty(pub, RECORDED, { value: true });
      }
      throw pub;
    }
  }, { urgent: true });
}

async function renderStage(ctx, rec, { desc, timing, stopped, count, pipe, run, statsText, soft }) {
  const { model, history, log, state } = ctx;
  rec.phase = 'wait-render';
  rec.renderWait = state.render.acquire();
  let release;
  try { release = await rec.renderWait.promise; } finally { rec.renderWait = null; }
  const start = Date.now();
  const rline = (result) => `task=${TASK} ${routeTag(desc)}model=${model} urlHost=${desc.host} dims=${desc.dims} blocks=${count} durationMs=${Date.now() - start} result=${result}`;
  try {
    if (rec.ctl.signal.aborted) throw stopped();
    rec.phase = 'rendering';
    const out = await run(rec.ctl.signal);
    timing.renderMs = Date.now() - start;
    log.info(`[yakuru] ${ts()} 譯圖 ${rline('ok')} outBytes=${Math.floor((out.base64.length * 3) / 4)}${statsText(out.stats || {})}`);
    return out;
  } catch (err) {
    const pub = publicError(rec.ctl.signal.aborted ? stopped() : err, log);
    if (pub.code !== 'CANCELLED' && pub.code !== 'SHUTTING_DOWN') {
      log.info(`[yakuru] ${ts()} 譯圖 ${rline(pub.code)}${pub.detail ? ` detail=${pub.detail}` : ''}`);
      if (soft && !rec.ctl.signal.aborted && soft(pub)) throw pub;
      history.add({ task: TASK, model, count: 0, ...routeRow(desc), durationMs: Date.now() - pipe.start, cached: !pipe.claudeRan, retried: pipe.retried, ok: false, error: errorInfo(pub) });
      Object.defineProperty(pub, RECORDED, { value: true });
    }
    throw pub;
  } finally {
    release();
  }
}

function registerRec(state, rec) {
  rec.promise.catch(() => {});
  state.claude.set(rec.key, rec);
  const drop = () => { if (state.claude.get(rec.key) === rec) state.claude.delete(rec.key); };
  rec.promise.then(drop, drop);
  return rec;
}

function enqueueClaudeText(ctx, rec, { desc, timing, stopped, call }) {
  return enqueueClaude(ctx, rec, {
    desc, timing, stopped, ...call,
    finish: async (res, start) => {
      timing.claudeMs = Date.now() - start;
      ctx.log.info(`[yakuru] ${ts()} 翻譯結束 task=${TASK} ${routeTag(desc)}model=${ctx.model} urlHost=${desc.host} bytes=${desc.bytes} dims=${desc.dims} durationMs=${timing.claudeMs} result=ok retried=${res.retried}${formatUsage(res.rawEnvelope)}`);
      return res;
    },
  });
}

const LOCAL_HOOKS = Object.freeze({
  readCacheData, readCachedResult, renderedFrom, registerRec, errorInfo, enqueueClaudeText,
  publicError: (err, log) => publicError(err, log),
  markRecorded: (pub) => { if (!pub[RECORDED]) Object.defineProperty(pub, RECORDED, { value: true }); },
  isRecorded: (pub) => Boolean(pub && pub[RECORDED]),
});

const JOIN_HOOKS = Object.freeze({ ...LOCAL_HOOKS, urlKeyOf, contentKeyOf, hostOf, sha256 });

const MANGA_KIT = Object.freeze({
  task: TASK, readCacheData, readCachedResult, renderedFrom, registerRec, enqueueClaude, renderStage,
});

const LONG_KIT = Object.freeze({
  task: TASK, promptVersion: PROMPT_VERSION, limits: Object.freeze({ maxBlocks: MAX_BLOCKS, maxKeep: MAX_KEEP, maxTotalChars: MAX_TOTAL_CHARS }),
  enqueueClaude, buildImagePrompt, loadSystemPrompt, decodeImageOutput, errorInfo, publicError, markRecorded: LOCAL_HOOKS.markRecorded,
});

function startShared(ctx) {
  const {
    req, model, cache, history, log, claudeOptions, state,
    renderer, renderKey, blocksKey, cachedBlocks, header, desc,
  } = ctx;
  let { buffer } = ctx;
  const { width, height, mediaType } = header;
  const rec = { key: renderKey, count: 0, phase: 'wait-claude', job: null, ctl: new AbortController(), renderWait: null, promise: null };
  const stopped = () => Object.assign(new Error('stopped'), { code: state.closed ? 'SHUTTING_DOWN' : 'CANCELLED' });
  const timing = { queueMs: 0, claudeMs: 0, renderMs: 0 };

  const claudeJob = () => enqueueClaude(ctx, rec, {
    desc, timing, stopped,
    prompt: buildImagePrompt({ width, height, targetLang: req.targetLang }),
    systemPrompt: loadSystemPrompt(),
    image: () => ({ mediaType, base64: buffer.toString('base64') }),
    validate: (data) => { decodeImageOutput(data, { width, height }, req.targetLang); },
    finish: async (res, start) => {
      let out;
      try { out = decodeImageOutput(res.data, { width, height }, req.targetLang); } catch {
        throw Object.assign(new Error('輸出不符合格式'), { code: 'SCHEMA_MISMATCH', retried: res.retried });
      }
      const partial = out.dropped > 0 || out.truncated > 0;
      const result = { width, height, blocks: out.blocks, keep: out.keep };
      if (partial) {
        result.partial = true;
      } else {
        try {
          await cache.set(blocksKey, { task: TASK, model, promptVersion: PROMPT_VERSION, data: { width, height, blocks: out.blocks, keep: out.keep } });
        } catch (e) {
          log.warn(`[yakuru] ${ts()} 警告：寫入圖片翻譯快取失敗（${(e && e.code) || (e && e.name) || 'ERROR'}）`);
        }
      }
      const durationMs = Date.now() - start;
      timing.claudeMs = durationMs;
      const counts = `${out.keep.length ? ` kept=${out.keep.length}` : ''}${partial ? ` dropped=${out.dropped} truncated=${out.truncated}` : ''}`;
      log.info(`[yakuru] ${ts()} 翻譯結束 task=${TASK} model=${model} urlHost=${desc.host} bytes=${desc.bytes} dims=${desc.dims} blocks=${result.blocks.length}${counts} durationMs=${durationMs} result=ok retried=${res.retried}${formatUsage(res.rawEnvelope)}`);
      return { result, retried: res.retried };
    },
  });

  const renderStep = async (blocks, keep, pipe) => {
    const out = await renderStage(ctx, rec, {
      desc, timing, stopped, count: blocks.length, pipe,
      run: (signal) => renderer.render({
        buffer, mediaType, width, height, blocks, keep, targetLang: req.targetLang, signal, track: claudeOptions.track,
        ...(ctx.maintenance ? { blocked: ctx.maintenance } : {}),
      }),
      statsText: (s) => Object.entries(s).filter(([k]) => k !== 'blocks').map(([k, v]) => ` ${k}=${v}`).join(''),
    });
    const missed = out.stats && Number.isInteger(out.stats.missed) && out.stats.missed > 0 ? out.stats.missed : 0;
    return { rendered: { mediaType: out.mediaType, base64: out.base64 }, missed };
  };

  rec.promise = (async () => {
    const start = Date.now();
    let blocks;
    let keep;
    let partial = false;
    let retried = false;
    let claudeRan = false;
    let unread = 0;
    if (cachedBlocks) {
      ({ blocks, keep, missed: unread = 0 } = cachedBlocks);
    } else {
      rec.job = ctx.long ? startLongRead(ctx, rec, { desc, timing, stopped, kit: LONG_KIT }) : claudeJob();
      const v = await rec.job.promise;
      ({ blocks, keep, missed: unread = 0 } = v.result);
      partial = v.result.partial === true;
      ({ retried } = v);
      claudeRan = true;
    }
    if (rec.ctl.signal.aborted) throw stopped();
    const step = blocks.length ? await renderStep(blocks, keep, { start, claudeRan, retried }) : null;
    const result = { width, height, blocks, keep, rendered: step ? step.rendered : null };
    const missed = unread + (step ? step.missed : 0);
    if (missed > 0) result.missed = missed;
    buffer = null;
    if (partial) {
      result.partial = true;
    } else {
      try {
        await cache.set(renderKey, { task: TASK, model, promptVersion: PROMPT_VERSION, data: result });
      } catch (e) {
        log.warn(`[yakuru] ${ts()} 警告：寫入譯圖快取失敗（${(e && e.code) || (e && e.name) || 'ERROR'}）`);
      }
    }
    const durationMs = Date.now() - start;
    history.add({ task: TASK, model, count: blocks.length, durationMs, cached: !claudeRan, retried, ok: true });
    return { result, cached: !claudeRan, retried, durationMs, timing: { ...timing } };
  })();
  return registerRec(state, rec);
}

function abortEntry(state, entry) {
  switch (entry.stage) {
    case 'start':
      return true;
    case 'wait-dl':
      if (entry.dlWait) entry.dlWait.cancel(Object.assign(new Error('cancelled'), { code: 'CANCELLED' }));
      return true;
    case 'downloading':
      if (entry.dlCtl) entry.dlCtl.abort();
      return true;
    case 'wait-claude': {
      const rec = entry.claudeRec;
      if (!rec) return true;
      if (rec.count > 1) { rec.count -= 1; return true; }
      if (!(rec.phase === 'wait-claude' && rec.job && rec.job.cancel())) {
        rec.ctl.abort();
        if (rec.renderWait) rec.renderWait.cancel(Object.assign(new Error('cancelled'), { code: 'CANCELLED' }));
      }
      rec.count = 0;
      if (state.claude.get(rec.key) === rec) state.claude.delete(rec.key);
      return true;
    }
    default:
      return false;
  }
}

//   engine?（'google'＝暫時改用 Google，蓋過設定；plans/yakuru-image-one-pipeline.md 第 1 節） }
function translateImage(body, deps, opts = {}) { // eslint-disable-line no-unused-vars
  const req = validateImageRequest(body);
  const limit = blockLimitOf(body);
  const { store, cache, queue, history, ensureIsolation, claudeOptions = {} } = deps;
  const fetchImageFn = deps.fetchImage || defaultFetchImage;
  const runClaude = deps.runClaude || runClaudeImageJson;
  const runClaudeText = deps.runClaudeText || runClaudeJson;
  const renderer = deps.renderer || imageRender.defaultRenderer();
  const log = deps.log || defaultLog;

  const settings = store.get();
  const block = isPlainObject(settings.image) ? settings.image : {};
  if (block.enabled === false) throw publicError({ code: 'FEATURE_DISABLED' });
  const model = settings.models.image;
  const timeoutMs = settings.timeouts.image * 1000;
  const thinking = block.thinking === true;
  const local = imageLocal.localContext(settings, deps);
  if (req.join) {
    const joinState = getState(queue, claudeOptions.signal);
    if (joinState.closed) throw publicError({ code: 'SHUTTING_DOWN' });
    return imageJoin.translateJoin({
      req, model, thinking, timeoutMs, store, cache, queue, history, log, ensureIsolation, runClaudeText, claudeOptions, fetchImageFn, local,
      state: joinState, hooks: JOIN_HOOKS, maintenance: typeof deps.maintenance === 'function' ? deps.maintenance : null,
    });
  }
  const content = req.content || null;
  const srcKey = content ? contentKeyOf(content) : urlKeyOf(req.url, req.pageOrigin);
  if (local.translator !== 'claude') delete req.stacked;
  const jobKey = `${srcKey}|${model}|${req.targetLang}|${thinking ? 1 : 0}|${local.translator}${req.stacked ? '|stacked' : ''}`;
  const state = getState(queue, claudeOptions.signal);
  if (state.closed) throw publicError({ code: 'SHUTTING_DOWN' });
  const host = content ? '-' : hostOf(req.url);
  delete req.content;

  let entry = state.jobs.get(jobKey);
  let waiter = null;
  const waited = new Promise((resolve, reject) => { waiter = { resolve, reject }; });
  if (entry) {
    entry.waiters.add(waiter);
    log.info(`[yakuru] ${ts()} 圖片翻譯共用進行中工作 task=${TASK} model=${model} urlHost=${host} stage=${entry.stage} waiters=${entry.waiters.size}`);
  } else {
    if (state.jobs.size >= MAX_ACTIVE_JOBS) {
      log.info(`[yakuru] ${ts()} 圖片翻譯未執行 task=${TASK} model=${model} urlHost=${host} result=QUEUE_FULL jobs=${state.jobs.size}`);
      throw publicError({ code: 'QUEUE_FULL' });
    }
    entry = {
      key: jobKey, stage: 'start', settled: false, waiters: new Set([waiter]), dlWait: null, dlCtl: null, claudeRec: null,
      desc: { host, bytes: '-', dims: '-', blocks: '-', src: content ? 'content' : 'url' },
    };
    state.jobs.set(jobKey, entry);
    runImageJob(entry, {
      req, content, model, thinking, timeoutMs, store, cache, queue, history, log, ensureIsolation, runClaude, runClaudeText, claudeOptions, fetchImageFn, state, renderer, local,
      mangaParts: deps.manga || imageManga.defaultManga(),
      maintenance: typeof deps.maintenance === 'function' ? deps.maintenance : null,
    }).catch(() => log.warn(`[yakuru] ${ts()} 警告：圖片翻譯共用工作意外錯誤`));
  }
  const myEntry = entry;

  let cancelled = false;
  let finished = false;
  const promise = (async () => {
    try {
      const shared = await waited;
      finished = true;
      return { result: copyResult(shared.result, limit), cached: shared.cached, retried: shared.retried, durationMs: shared.durationMs };
    } catch (err) {
      finished = true;
      throw publicError(err, log);
    }
  })();

  const cancel = () => {
    if (cancelled || finished || myEntry.settled || !myEntry.waiters.has(waiter)) return false;
    const last = myEntry.waiters.size === 1;
    if (last && !abortEntry(state, myEntry)) return false;
    if (last && myEntry.late) {
      myEntry.late.users -= 1;
      if (myEntry.late.users === 0) myEntry.late.ctl.abort();
    }
    myEntry.waiters.delete(waiter);
    cancelled = true;
    if (last) settleEntry(state.jobs, myEntry, true, null);
    log.info(`[yakuru] ${ts()} 圖片翻譯取消 task=${TASK} model=${model} urlHost=${host} stage=${myEntry.stage} last=${last}`);
    waiter.reject(publicError({ code: 'CANCELLED' }));
    return true;
  };

  return { promise, cancel, promote: () => false };
}

function imageStats(queue) {
  const st = stateByQueue.get(queue);
  if (!st) return { jobs: 0, claude: 0, downloads: { active: 0, waiting: 0 }, renders: { active: 0, waiting: 0 } };
  return { jobs: st.jobs.size, claude: st.claude.size, downloads: st.dl.stats(), renders: st.render.stats() };
}

// 接縫的件數與留著的位元組數（plans/yakuru-webtoon-join.md 第 5 節）；imageStats 的形狀不變
function joinStats(queue) {
  const st = stateByQueue.get(queue);
  return st ? { joins: st.joins.size, recentBytes: st.recent.size() } : { joins: 0, recentBytes: 0 };
}

module.exports = {
  TASK,
  PROMPT_VERSION,
  MAX_URL_CHARS,
  MAX_BLOCKS,
  LEGACY_MAX_BLOCKS,
  MAX_KEEP,
  MAX_SRC_CHARS,
  MAX_DST_CHARS,
  MAX_TOTAL_CHARS,
  MAX_ACTIVE_JOBS,
  MAX_DOWNLOADS,
  MAX_RENDERS,
  MAX_CONTENT_BYTES,
  MAX_SUBMIT_BODY_BYTES,
  PUBLIC_ERRORS,
  validateImageRequest,
  validateImageOutput,
  decodeImageOutput,
  blockLimitOf,
  buildImagePrompt,
  imageCacheKey,
  imageRenderCacheKey,
  publicError,
  translateImage,
  imageStats,
  joinStats,
  loadSystemPrompt,
};
