'use strict';
/*
 圖片翻譯的本機路線（plans/yakuru-manga-local.md 第 1、3、5 節）：image.manga 開著且 image.mangaEngine＝'local' 時，
 image.js 的 runImageJob 把每一張圖都交給這裡做完，任何情況都不交給 Claude。計畫沒寫到的規則：
 - 等 render 名額（state.render）才叫 worker，和既有的譯圖行程共用；翻譯時不佔名額。
 - 沒有要翻的字（找不到字、全是 skip、譯文都等於原文）→ 不叫 render，回 blocks:[]、rendered:null、不標 partial，快取照寫；
   腳本據此顯示「這張圖沒有需要翻譯的文字」。
 - 有塊沒翻成而且沒有任何一塊可畫 → 整件失敗、不寫快取（PLaMo：最後一個錯誤的對外代碼；Google 回 null：GOOGLE_BAD_RESPONSE）。
 - partial 分兩種：該翻沒翻（單塊失敗、譯文過長）→ 快取都不寫，下次重試；排版放不下、畫不出 → 譯圖快取照寫（重試結果一樣）。
 - worker 回 degraded（改用 CPU）或實際用的讀字器和要求的不同 → 這次不寫快取。
 - PLaMo 的前文最多 3 塊：相連的對話框優先、取最近的，其餘照 id 由近到遠，排成由舊到新。
 - 錯誤在這裡記 log 與紀錄並結算，不丟回 runImageJob；取消、關機不記。log 不印圖、原文、譯文。
 - 要一起改的值：MAX_BLOCKS、MAX_SRC_CHARS、MAX_DST_CHARS、MAX_TOTAL_CHARS 同 image.js；MAX_BLOCKS、MAX_PARTS、MAX_NEIGHBORS 同 worker；
   LOCAL_STAT_KEYS 同 render/mangalocal/draw.py 的 STAT_KEYS 加上擦字與 worker 的計數、計時。
 */

const { makeKey } = require('./cache');
const { ts, settleEntry } = require('./subtitles');
const imageRender = require('./image-render');
const { translatePlain } = require('./google-text');
const { isFatal, publicCode, glossaryFingerprint, plamoGlossaryOf } = require('./plamo-translate');

const { renderError } = imageRender;

const LOCAL_VERSION = 'manga-local-v3';
const LOCAL_RENDER_VERSION = 'manga-local-render-v2';
const LOCAL_MODEL = 'local';
const TRANSLATORS = new Set(['google', 'plamo']);
const READERS = new Set(['manga-ocr', 'paddle']);
const DEVICES = new Set(['cuda', 'cpu']);
const KINDS = new Set(['bubble', 'free']);
const SKIPS = new Set([null, 'empty', 'runaway', 'pageno', 'margin', 'sfx']);
const MAX_BLOCKS = 200;
const MAX_SRC_CHARS = 1000;
const MAX_DST_CHARS = 2000;
const MAX_TOTAL_CHARS = 40000;
const MAX_PARTS = 64;
const MAX_NEIGHBORS = 16;
const MAX_HISTORY = 3;
const MAX_WHY = 40;
const BLOCK_KEYS = new Set(['id', 'box', 'parts', 'kind', 'bubble', 'dir', 'font', 'score', 'neighbors', 'src', 'conf', 'hitLimit', 'skip']);
const ANALYZE_KEYS = new Set(['ok', 'rid', 'version', 'why', 'reader', 'device', 'blocks', 'ms', 'degraded']);
const LOCAL_STAT_KEYS = [
  'items', 'planned', 'drawn', 'missed', 'unmatched', 'tooLong', 'unrenderable', 'vertical', 'shrunk', 'enlarged', 'free', 'stroked',
  'level2', 'glyphFallback', 'missingGlyphs', 'filled', 'inpainted', 'fallback', 'msFill', 'msLama', 'msPlan', 'msErase', 'msPaint', 'msTotal',
];

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isInt = (v) => Number.isInteger(v);
const strip = (s) => String(s).replace(/^[\s\x1c-\x1f\x85]+|[\s\x1c-\x1f\x85]+$/g, '');
const bad = (reason) => renderError('IMAGE_RENDER_FAILED', reason);

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function checkBox(b, { width, height }) {
  if (!Array.isArray(b) || b.length !== 4 || !b.every(isInt)) return null;
  const [x1, y1, x2, y2] = b;
  return x1 >= 0 && x1 < x2 && x2 <= width && y1 >= 0 && y1 < y2 && y2 <= height ? [x1, y1, x2, y2] : null;
}
const unit = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;

function checkBlocks(blocks, wh) {
  if (!Array.isArray(blocks) || blocks.length > MAX_BLOCKS) throw bad('bad-blocks');
  const n = blocks.length;
  return blocks.map((b, i) => {
    if (!isPlainObject(b) || !Object.keys(b).every((k) => BLOCK_KEYS.has(k))) throw bad('bad-block');
    if (b.id !== i + 1) throw bad('bad-id');
    const box = checkBox(b.box, wh);
    if (!box) throw bad('bad-box');
    if (!Array.isArray(b.parts) || b.parts.length === 0 || b.parts.length > MAX_PARTS) throw bad('bad-parts');
    const parts = b.parts.map((p) => { const q = checkBox(p, wh); if (!q) throw bad('bad-parts'); return q; });
    if (!KINDS.has(b.kind) || (b.dir !== 'v' && b.dir !== 'h') || !SKIPS.has(b.skip)) throw bad('bad-enum');
    let bubble = null;
    if (b.bubble !== null) { bubble = checkBox(b.bubble, wh); if (!bubble) throw bad('bad-bubble'); }
    if (!isInt(b.font) || b.font < 1 || b.font > Math.max(wh.width, wh.height)) throw bad('bad-font');
    if (!unit(b.score) || !unit(b.conf) || typeof b.hitLimit !== 'boolean') throw bad('bad-score');
    if (!Array.isArray(b.neighbors) || b.neighbors.length > MAX_NEIGHBORS
      || !b.neighbors.every((v) => isInt(v) && v >= 1 && v <= n && v !== i + 1)) throw bad('bad-neighbors');
    if (typeof b.src !== 'string' || b.src.length > MAX_SRC_CHARS) throw bad('bad-src');
    return {
      id: i + 1, box, parts, kind: b.kind, bubble, dir: b.dir, font: b.font, score: b.score,
      neighbors: [...new Set(b.neighbors)], src: b.src, conf: b.conf, hitLimit: b.hitLimit, skip: b.skip,
    };
  });
}

function checkAnalyzeOutput(res, wh) {
  if (!isPlainObject(res) || !Object.keys(res).every((k) => ANALYZE_KEYS.has(k))) throw bad('bad-output');
  if (res.version !== LOCAL_VERSION) throw bad('worker-version');
  const why = typeof res.why === 'string' && /^[\w-]{1,40}$/.test(res.why) ? res.why.slice(0, MAX_WHY) : null;
  if (!READERS.has(res.reader) || !DEVICES.has(res.device)) throw bad('bad-output');
  const blocks = checkBlocks(res.blocks, wh);
  const m = isPlainObject(res.ms) ? res.ms : {};
  const ms = {};
  for (const k of ['detect', 'ocr', 'total']) ms[k] = isInt(m[k]) && m[k] >= 0 ? m[k] : 0;
  return { why, reader: res.reader, device: res.device, degraded: res.degraded === true, blocks, ms };
}

function checkRenderOutput(res, { width, height, itemIds }) {
  const img = imageRender.checkOutputImage(res, { width, height });
  if (!Array.isArray(res.drawnIds) || res.drawnIds.length > itemIds.size) throw bad('bad-drawn');
  const drawn = new Set();
  for (const id of res.drawnIds) {
    if (!isInt(id) || !itemIds.has(id) || drawn.has(id)) throw bad('bad-drawn');
    drawn.add(id);
  }
  return {
    mediaType: img.mediaType, base64: img.base64, stats: imageRender.cleanStats(res.stats, LOCAL_STAT_KEYS),
    drawnIds: drawn, degraded: res.degraded === true, device: DEVICES.has(res.device) ? res.device : null,
  };
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function localInput({ imageHash, targetLang, translator, reader, plamo }) {
  return { imageHash, targetLang, translator, reader, plamo: translator === 'plamo' ? plamo : undefined };
}
function localTextCacheKey(a) {
  return makeKey({ task: 'image', model: LOCAL_MODEL, promptVersion: LOCAL_VERSION, input: localInput(a) });
}
function localRenderCacheKey({ renderVersion = LOCAL_RENDER_VERSION, ...a }) {
  return makeKey({ task: 'image', model: LOCAL_MODEL, promptVersion: LOCAL_VERSION, input: { ...localInput(a), renderVersion } });
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function historyFor(block, done) {
  const picked = [];
  const nb = new Set(block.neighbors);
  for (let i = done.length - 1; i >= 0 && picked.length < MAX_HISTORY; i--) if (nb.has(done[i].id)) picked.push(done[i]);
  for (let i = done.length - 1; i >= 0 && picked.length < MAX_HISTORY; i--) if (!picked.includes(done[i])) picked.push(done[i]);
  return picked.slice(0, MAX_HISTORY).sort((a, b) => a.id - b.id).map((d) => ({ src: d.src, dst: d.dst }));
}

const codeError = (code, extra = {}) => Object.assign(new Error(code), { code, ...extra });

async function translateBlocks(blocks, { translator, google, plamo, targetLang, signal, timeoutMs, settings }) {
  const todo = blocks.filter((b) => b.skip === null && strip(b.src) !== '').sort((a, b) => a.id - b.id);
  const out = { items: [], todo: todo.length, failed: 0, same: 0 };
  if (!todo.length) return out;
  let lastCode = translator === 'google' ? 'GOOGLE_BAD_RESPONSE' : 'PLAMO_INVALID';
  const allFailed = () => {
    if (out.failed > 0 && out.items.length === 0) throw codeError(lastCode);
  };
  const accept = (b, raw) => {
    if (typeof raw !== 'string') { out.failed += 1; return null; }
    const dst = strip(raw);
    if (dst === '' || dst === strip(b.src)) { out.same += 1; return null; }
    if (dst.length > MAX_DST_CHARS) { out.failed += 1; return null; }
    out.items.push({ id: b.id, dst });
    return dst;
  };
  if (translator === 'google') {
    const got = await translatePlain(google, todo.map((b) => b.src), { targetLang, signal, timeoutMs, urgent: true });
    if (signal && signal.aborted) throw codeError('CANCELLED');
    todo.forEach((b, i) => accept(b, got[i]));
    allFailed();
    return out;
  }
  if (!plamo) throw codeError('PLAMO_MISSING');
  let session;
  try {
    session = plamo.begin({ caller: 'image', urgent: true, timeoutMs, settings, glossary: plamoGlossaryOf(settings) });
  } catch (e) {
    throw codeError(publicCode(e), { retried: Boolean(e && e.retried) });
  }
  const onAbort = () => session.cancel();
  if (signal) { if (signal.aborted) onAbort(); else signal.addEventListener('abort', onAbort, { once: true }); }
  const done = [];
  try {
    for (const b of todo) {
      let r;
      try {
        r = await session.translate(b.src, { targetLang, history: historyFor(b, done) });
      } catch (e) {
        if (isFatal(e) || (signal && signal.aborted)) throw codeError(publicCode(e), { retried: Boolean(e && e.retried) });
        lastCode = publicCode(e);
        out.failed += 1;
        continue;
      }
      const dst = accept(b, r && r.dst);
      if (dst !== null) done.push({ id: b.id, src: b.src, dst });
    }
    allFailed();
  } finally {
    if (signal) signal.removeEventListener('abort', onAbort);
    session.end();
  }
  return out;
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function resultBlocks(blocks, items, drawnIds) {
  const dstOf = new Map(items.map((it) => [it.id, it.dst]));
  const out = [];
  let total = 0;
  let over = 0;
  for (const b of blocks) {
    if (!drawnIds.has(b.id) || !dstOf.has(b.id)) continue;
    const dst = dstOf.get(b.id);
    if (total + b.src.length + dst.length > MAX_TOTAL_CHARS) { over += 1; continue; }
    total += b.src.length + dst.length;
    out.push({ box: b.box.slice(), dir: b.dir, src: b.src, dst });
  }
  return { blocks: out, over };
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

async function cacheSet(cache, key, entry, log) {
  try { await cache.set(key, entry); } catch (e) {
    log.warn(`[yakuru] ${ts()} 警告：寫入圖片翻譯快取失敗（${(e && e.code) || (e && e.name) || 'ERROR'}）`);
  }
}

function parseCachedText(data, wh) {
  if (!isPlainObject(data) || data.route !== 'local' || data.width !== wh.width || data.height !== wh.height || !Array.isArray(data.items)) return null;
  try {
    const blocks = checkBlocks(data.blocks, wh);
    const ids = new Set(blocks.map((b) => b.id));
    const seen = new Set();
    const items = data.items.map((e) => {
      if (!Array.isArray(e) || e.length !== 2) throw new Error('item');
      const [id, dst] = e;
      if (!ids.has(id) || seen.has(id) || typeof dst !== 'string' || strip(dst) === '' || dst.length > MAX_DST_CHARS) throw new Error('item');
      seen.add(id);
      return { id, dst };
    });
    return { blocks, items };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

async function runLocalRoute(entry, ctx, { buffer, header, imageHash, t0, downloadMs, hooks }) {
  const { state, cache, log, local, req, history } = ctx;
  const d = entry.desc;
  const tag = () => `task=image route=local model=${LOCAL_MODEL} translator=${local.translator} urlHost=${d.host} bytes=${d.bytes} dims=${d.dims}`;
  const keyArgs = { imageHash, targetLang: req.targetLang, translator: local.translator, reader: local.reader, plamo: local.plamoFp };
  const renderKey = localRenderCacheKey(keyArgs);
  try {
    const base = await hooks.readCachedResult(cache, renderKey, log, true);
    const hit = base ? hooks.renderedFrom(base) : null;
    if (entry.settled) return;
    if (hit) {
      d.route = 'local';
      const durationMs = Date.now() - t0;
      log.info(`[yakuru] ${ts()} 圖片翻譯 ${tag()} blocks=${hit.blocks.length} cached=true durationMs=${durationMs} result=ok src=${d.src}`);
      history.add({ task: 'image', model: LOCAL_MODEL, count: hit.blocks.length, route: 'manga', durationMs, cached: true, retried: false, ok: true });
      settleEntry(state.jobs, entry, true, { result: hit, cached: true, retried: false, durationMs });
      return;
    }
    let rec = state.claude.get(renderKey);
    if (!rec) {
      if (ctx.maintenance && ctx.maintenance()) throw codeError('COMPONENT_MAINTENANCE');
      if (!local.host || !local.host.available()) throw renderError('IMAGE_RENDER_UNAVAILABLE', 'not-installed');
      const cachedText = parseCachedText(await hooks.readCacheData(cache, localTextCacheKey(keyArgs), log), header);
      if (entry.settled) return;
      rec = state.claude.get(renderKey);
      if (!rec) {
        rec = startLocal(ctx, {
          keys: { render: renderKey, text: localTextCacheKey(keyArgs) }, cachedText, buffer, header, desc: { ...d }, hooks,
        });
      }
    }
    rec.count += 1;
    entry.stage = 'wait-claude';
    entry.claudeRec = rec;
    d.route = 'local';
    const value = await rec.promise;
    if (entry.settled) return;
    const tm = value.timing || {};
    const r = value.result;
    const part = r.partial || r.missed > 0 ? `partial=true${r.missed > 0 ? ` missed=${r.missed}` : ''} ` : '';
    log.info(`[yakuru] ${ts()} 圖片翻譯 ${tag()} blocks=${r.blocks.length} cached=${value.cached} durationMs=${Date.now() - t0} downloadMs=${downloadMs} `
      + `analyzeMs=${tm.analyzeMs || 0} translateMs=${tm.translateMs || 0} renderMs=${tm.renderMs || 0} ${part}result=ok src=${d.src}`);
    settleEntry(state.jobs, entry, true, value);
  } catch (err) {
    const pub = hooks.publicError(err, log);
    if (pub.code !== 'CANCELLED' && !entry.settled) {
      try {
        log.info(`[yakuru] ${ts()} 圖片翻譯 ${tag()} cached=false durationMs=${Date.now() - t0} result=${pub.code}${pub.detail ? ` detail=${pub.detail}` : ''} src=${d.src}`);
        if (!hooks.isRecorded(pub)) {
          history.add({ task: 'image', model: LOCAL_MODEL, count: 0, route: 'manga', durationMs: Date.now() - t0, cached: false, retried: Boolean(pub.retried), ok: false, error: hooks.errorInfo(pub) });
        }
      } catch { }
    }
    settleEntry(state.jobs, entry, false, pub);
  }
}

function startLocal(ctx, { keys, cachedText, buffer: buf, header, desc, hooks }) {
  const { req, cache, history, log, state, local, timeoutMs } = ctx;
  let buffer = buf;
  const { width, height, mediaType } = header;
  const rec = { key: keys.render, count: 0, phase: 'wait-render', job: null, ctl: new AbortController(), renderWait: null, promise: null };
  const stopped = () => codeError(state.closed ? 'SHUTTING_DOWN' : 'CANCELLED');
  const timing = { analyzeMs: 0, translateMs: 0, renderMs: 0 };
  const tag = `task=image route=local model=${LOCAL_MODEL} translator=${local.translator} urlHost=${desc.host} dims=${desc.dims}`;
  const blocked = ctx.maintenance || undefined;
  const image = () => ({ imageBase64: buffer.toString('base64'), mediaType, width, height });

  async function slot(phase, run) {
    rec.phase = 'wait-render';
    rec.renderWait = state.render.acquire();
    let release;
    try { release = await rec.renderWait.promise; } finally { rec.renderWait = null; }
    try {
      if (rec.ctl.signal.aborted) throw stopped();
      rec.phase = phase;
      return await run(rec.ctl.signal);
    } catch (err) {
      if (rec.ctl.signal.aborted) throw stopped();
      throw err;
    } finally {
      release();
    }
  }

  rec.promise = (async () => {
    const start = Date.now();
    try {
      let blocks;
      let items;
      let noCache = false;
      let failed = 0;
      let device = null;
      if (cachedText) {
        ({ blocks, items } = cachedText);
      } else {
        const t1 = Date.now();
        const res = await slot('analyzing', (signal) => local.host.analyze(image(), { signal, blocked }));
        timing.analyzeMs = Date.now() - t1;
        const a = checkAnalyzeOutput(res, { width, height });
        ({ blocks } = a);
        device = a.device;
        const skipped = blocks.filter((b) => b.skip !== null).length;
        log.info(`[yakuru] ${ts()} 漫畫本機找字 ${tag} durationMs=${timing.analyzeMs} result=ok${a.why ? ` why=${a.why}` : ''} blocks=${blocks.length} skipped=${skipped} `
          + `reader=${a.reader} device=${a.device}${a.degraded ? ' degraded=true' : ''} detectMs=${a.ms.detect} ocrMs=${a.ms.ocr}`);
        if (a.degraded || a.reader !== local.reader) noCache = true;
        if (rec.ctl.signal.aborted) throw stopped();
        rec.phase = 'translating';
        const t2 = Date.now();
        const tr = await translateBlocks(blocks, {
          translator: local.translator, google: local.google, plamo: local.plamo, targetLang: req.targetLang,
          signal: rec.ctl.signal, timeoutMs, settings: local.settings,
        });
        timing.translateMs = Date.now() - t2;
        if (rec.ctl.signal.aborted) throw stopped();
        ({ items } = tr);
        failed = tr.failed;
        log.info(`[yakuru] ${ts()} 漫畫本機翻譯 ${tag} durationMs=${timing.translateMs} todo=${tr.todo} items=${items.length} same=${tr.same} failed=${tr.failed}`);
        if (failed === 0 && !noCache) {
          await cacheSet(cache, keys.text, {
            task: 'image', model: LOCAL_MODEL, promptVersion: LOCAL_VERSION,
            data: { route: 'local', width, height, blocks, items: items.map((it) => [it.id, it.dst]) },
          }, log);
        }
      }
      if (rec.ctl.signal.aborted) throw stopped();
      let rendered = null;
      let drawnIds = new Set();
      if (items.length) {
        const t3 = Date.now();
        const res = await slot('rendering', (signal) => local.host.render({ ...image(), targetLang: req.targetLang, blocks, items }, { signal, blocked }));
        timing.renderMs = Date.now() - t3;
        const out = checkRenderOutput(res, { width, height, itemIds: new Set(items.map((it) => it.id)) });
        if (out.degraded) noCache = true;
        if (out.device) device = out.device;
        rendered = { mediaType: out.mediaType, base64: out.base64 };
        ({ drawnIds } = out);
        const s = Object.entries(out.stats).map(([k, v]) => ` ${k}=${v}`).join('');
        log.info(`[yakuru] ${ts()} 譯圖 ${tag} blocks=${items.length} durationMs=${timing.renderMs} result=ok outBytes=${Math.floor((out.base64.length * 3) / 4)}${out.degraded ? ' degraded=true' : ''}${s}`);
      }
      buffer = null;
      const rb = resultBlocks(blocks, items, drawnIds);
      const result = { width, height, blocks: rb.blocks, keep: [], rendered: rb.blocks.length ? rendered : null };
      const missed = items.length - drawnIds.size + rb.over;
      if (missed > 0) result.missed = missed;
      if (failed > 0) result.partial = true;
      if (failed === 0 && !noCache) {
        await cacheSet(cache, keys.render, { task: 'image', model: LOCAL_MODEL, promptVersion: LOCAL_VERSION, data: result }, log);
      }
      const durationMs = Date.now() - start;
      history.add({ task: 'image', model: LOCAL_MODEL, count: result.blocks.length, route: 'manga', durationMs, cached: Boolean(cachedText), retried: false, ok: true });
      return { result, cached: Boolean(cachedText), retried: false, durationMs, timing: { ...timing }, device };
    } catch (err) {
      buffer = null;
      const pub = hooks.publicError(rec.ctl.signal.aborted ? stopped() : err, log);
      if (pub.code !== 'CANCELLED' && pub.code !== 'SHUTTING_DOWN') {
        log.info(`[yakuru] ${ts()} 漫畫本機 ${tag} phase=${rec.phase} durationMs=${Date.now() - start} result=${pub.code}${pub.detail ? ` detail=${pub.detail}` : ''}`);
        history.add({ task: 'image', model: LOCAL_MODEL, count: 0, route: 'manga', durationMs: Date.now() - start, cached: false, retried: Boolean(pub.retried), ok: false, error: hooks.errorInfo(pub) });
        hooks.markRecorded(pub);
      }
      throw pub;
    }
  })();
  return hooks.registerRec(state, rec);
}

function isLocalMode(settings) {
  const block = isPlainObject(settings.image) ? settings.image : {};
  return block.manga !== false && block.mangaEngine === 'local';
}

function localContext(settings, deps) {
  if (!isLocalMode(settings)) return null;
  const block = settings.image;
  const translator = TRANSLATORS.has(block.mangaTranslator) ? block.mangaTranslator : 'google';
  const host = deps.mangaLocal || null;
  let reader = 'manga-ocr';
  try { if (host && typeof host.readerWanted === 'function') reader = host.readerWanted(); } catch { reader = 'manga-ocr'; }
  return {
    host, translator, reader: READERS.has(reader) ? reader : 'manga-ocr',
    plamoFp: translator === 'plamo' ? glossaryFingerprint(settings) : undefined,
    settings, google: deps.google || null, plamo: deps.plamo || null,
  };
}

module.exports = {
  LOCAL_VERSION,
  LOCAL_RENDER_VERSION,
  LOCAL_MODEL,
  LOCAL_STAT_KEYS,
  checkBlocks,
  checkAnalyzeOutput,
  checkRenderOutput,
  localTextCacheKey,
  localRenderCacheKey,
  historyFor,
  translateBlocks,
  resultBlocks,
  parseCachedText,
  isLocalMode,
  localContext,
  runLocalRoute,
};
