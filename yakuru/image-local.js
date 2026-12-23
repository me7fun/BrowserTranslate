'use strict';
// 漫畫本機翻譯路線（plans/yakuru-manga-local.md 第 1、3、5 節）：image.mangaEngine＝'local' 而且 image.manga 開著時，
// image.js 的 runImageJob 在 Claude 版漫畫路線之前先走這裡。
//
// 流程（同內容同設定共用一份，登記在 state.claude，取消與關機照 image.js 的 abortEntry／getState 收）：
//   ① 本機譯圖快取 → 命中直接回（不啟動 worker）
//   ② 本機路線快取（{manga:false}）→ 這次交回原路線（Claude 版漫畫路線 → 一段式）
//   ③ 本機文字快取（analyze 的 blocks＋譯文）→ 命中就只畫圖
//   ④ 等 render 名額（state.render，MAX_RENDERS＝1，和既有的譯圖行程共用）→ worker analyze（manga-local-host.js）
//      → manga:false：寫路線快取、交回原路線
//   ⑤ 翻譯（Google：translatePlain 一批；PLaMo：逐塊、帶前文）→ 寫文字快取
//   ⑥ 等 render 名額 → worker render（擦字貼字）→ 寫譯圖快取、記紀錄
//   回應形狀和其他路線相同：{ width, height, blocks:[{box, dir, src, dst}]（只放真的畫上去的塊）, rendered, partial? }。
//
// 規則：
// - 本機元件不可用（host.available() 為 false）→ IMAGE_RENDER_UNAVAILABLE；worker 失敗、輸出不合 → IMAGE_RENDER_FAILED／
//   IMAGE_RENDER_UNAVAILABLE。都**不退回 Claude**（使用者選本機可能就是沒登入或不想用額度）、不寫 state.mangaFailed。
//   取消、關機、維護鎖照舊（CANCELLED／SHUTTING_DOWN／COMPONENT_MAINTENANCE）。
// - 要翻的塊＝skip 為 null 且 src 去空白後非空，照 id 順序。譯文去頭尾空白後是空的或等於原文 → 不畫（不算 partial）。
// - Google：translatePlain（urgent），null＝這塊沒翻。Google 沒有前後文參數（計畫「待決策」：先照各塊獨立翻）。
// - PLaMo：plamo.begin({ caller:'image', urgent:true, timeoutMs, settings })，逐塊 session.translate(src, { targetLang, history })；
//   history＝前面最多 3 塊的 { src, dst }（相連的對話框 neighbors 優先、取最近的，其餘照 id 由近到遠），排成由舊到新。
//   致命錯誤（plamo-translate.js 的 isFatal）整件失敗；非致命的那塊當沒翻。
// - 有塊沒翻成而且沒有任何一塊可畫（其餘都等於原文也算）→ 整件失敗（PLaMo：最後一個翻譯錯誤的對外代碼；
//   Google 回 null：GOOGLE_BAD_RESPONSE），紀錄記失敗、不叫 render、不寫快取。譯文全部等於原文（沒有塊失敗）不算失敗。
// - partial：有塊該翻沒翻（翻譯單塊失敗、譯文超過上限）→ 回應標 partial、兩把快取都不寫（下次重試）；
//   排版放不下、畫不出（render 的 drawnIds 少了）→ 回應標 partial（missed），譯圖快取照寫（重試結果一樣，同 render-v6）。
// - worker 回 degraded（顯存不足改用 CPU）或實際用的讀字器和要求的不同 → 這次不寫快取。
// - 快取鍵（計畫第 5 節）：文字 {task:'image', model:'local', promptVersion:LOCAL_VERSION, input:{imageHash, targetLang, translator,
//   reader, plamo?}}（reader＝Node 要求的那個；plamo＝翻譯器是 PLaMo 時的詞彙表＋模型指紋）；譯圖再加 renderVersion；
//   路線 {task:'image-route', model:'local', promptVersion:LOCAL_VERSION, input:{imageHash}}，只記 {manga:false}。
// - 紀錄（history）：整條管線一筆，model 'local'、route 'manga'（同 Claude 版漫畫路線的欄位）；失敗記一筆（取消、關機不記）。
// - log 只印主機名、位元組、寬高、塊數、毫秒數、裝置、讀字器、翻譯器與結果代碼；不印圖、原文、譯文。

const { makeKey } = require('./cache');
const { ts, settleEntry } = require('./subtitles');
const imageRender = require('./image-render');
const { translatePlain } = require('./google-text');
const { isFatal, publicCode, glossaryFingerprint, plamoGlossaryOf } = require('./plamo-translate');

const { renderError } = imageRender;

// 改了 worker 的找字／讀字／分塊／分類規則加一（文字與路線快取都失效）；只改擦字貼字加 LOCAL_RENDER_VERSION（只重畫）
const LOCAL_VERSION = 'manga-local-v2';
const LOCAL_RENDER_VERSION = 'manga-local-render-v1';
const LOCAL_MODEL = 'local';
const ROUTE_TASK = 'image-route';
const TRANSLATORS = new Set(['google', 'plamo']);
const READERS = new Set(['manga-ocr', 'paddle']);
const DEVICES = new Set(['cuda', 'cpu']);
const KINDS = new Set(['bubble', 'free']);
const SKIPS = new Set([null, 'empty', 'runaway', 'pageno', 'margin', 'sfx']);
const MAX_BLOCKS = 200;           // 同 image.js 的 MAX_BLOCKS、worker 的 MAX_BLOCKS
const MAX_SRC_CHARS = 1000;       // 同 image.js
const MAX_DST_CHARS = 2000;       // 同 image.js
const MAX_TOTAL_CHARS = 40000;    // 同 image.js（回應與快取裡的 src＋dst 合計）
const MAX_PARTS = 64;             // 同 worker
const MAX_NEIGHBORS = 16;         // 同 worker
const MAX_HISTORY = 3;            // PLaMo 前文最多幾塊
const MAX_WHY = 40;
const BLOCK_KEYS = new Set(['id', 'box', 'parts', 'kind', 'bubble', 'dir', 'font', 'score', 'neighbors', 'src', 'conf', 'hitLimit', 'skip']);
const ANALYZE_KEYS = new Set(['ok', 'rid', 'version', 'manga', 'why', 'reader', 'device', 'blocks', 'ms', 'degraded']);
// render 的 stats 白名單（非負整數；log 用）：draw（排版、畫字）、erase（填色、擦字模型、退回 cv2）與 worker 自己的計時
// draw.py 的 STAT_KEYS（plan＋paint 逐鍵相加）＋ erase 的 filled／inpainted／fallback 與 ms.fill／ms.lama ＋ worker 的計時
const LOCAL_STAT_KEYS = [
  'items', 'planned', 'drawn', 'missed', 'unmatched', 'tooLong', 'unrenderable', 'vertical', 'shrunk', 'enlarged', 'free', 'stroked',
  'level2', 'glyphFallback', 'missingGlyphs', 'filled', 'inpainted', 'fallback', 'msFill', 'msLama', 'msPlan', 'msErase', 'msPaint', 'msTotal',
];

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isInt = (v) => Number.isInteger(v);
const strip = (s) => String(s).replace(/^[\s\x1c-\x1f\x85]+|[\s\x1c-\x1f\x85]+$/g, '');   // 同 image-manga.js：加上 Python strip() 的空白
const bad = (reason) => renderError('IMAGE_RENDER_FAILED', reason);

// ---------------------------------------------------------------------------
// worker 輸出的驗證
// ---------------------------------------------------------------------------

function checkBox(b, { width, height }) {
  if (!Array.isArray(b) || b.length !== 4 || !b.every(isInt)) return null;
  const [x1, y1, x2, y2] = b;
  return x1 >= 0 && x1 < x2 && x2 <= width && y1 >= 0 && y1 < y2 && y2 <= height ? [x1, y1, x2, y2] : null;
}
const unit = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;

// blocks（analyze 回的、或文字快取讀回來的）：1..200 塊之內、id 照順序 1..N 連號、只有介面裡的欄位、框是整數且在圖內、
// 值域都對。合格回新陣列，否則丟 IMAGE_RENDER_FAILED（reason 只講哪一項）。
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

// analyze 的成功輸出 → { manga:false, why } 或 { manga:true, why, reader, device, degraded, blocks, ms:{detect,ocr,total} }
function checkAnalyzeOutput(res, wh) {
  if (!isPlainObject(res) || !Object.keys(res).every((k) => ANALYZE_KEYS.has(k))) throw bad('bad-output');
  if (res.version !== LOCAL_VERSION) throw bad('worker-version');
  if (typeof res.manga !== 'boolean') throw bad('bad-output');
  const why = typeof res.why === 'string' && /^[\w-]{1,40}$/.test(res.why) ? res.why.slice(0, MAX_WHY) : null;
  if (!res.manga) return { manga: false, why };
  if (!READERS.has(res.reader) || !DEVICES.has(res.device)) throw bad('bad-output');
  const blocks = checkBlocks(res.blocks, wh);
  const m = isPlainObject(res.ms) ? res.ms : {};
  const ms = {};
  for (const k of ['detect', 'ocr', 'total']) ms[k] = isInt(m[k]) && m[k] >= 0 ? m[k] : 0;
  return { manga: true, why, reader: res.reader, device: res.device, degraded: res.degraded === true, blocks, ms };
}

// render 的成功輸出 → { mediaType, base64, stats, drawnIds, degraded, device }；itemIds＝這次送去畫的 id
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
// 快取鍵
// ---------------------------------------------------------------------------

// translator＝'google'｜'plamo'；reader＝Node 要求的讀字器；plamo＝PLaMo 的詞彙表＋模型指紋（翻譯器是 PLaMo 才有）
function localInput({ imageHash, targetLang, translator, reader, plamo }) {
  return { imageHash, targetLang, translator, reader, plamo: translator === 'plamo' ? plamo : undefined };
}
function localTextCacheKey(a) {
  return makeKey({ task: 'image', model: LOCAL_MODEL, promptVersion: LOCAL_VERSION, input: localInput(a) });
}
function localRenderCacheKey({ renderVersion = LOCAL_RENDER_VERSION, ...a }) {
  return makeKey({ task: 'image', model: LOCAL_MODEL, promptVersion: LOCAL_VERSION, input: { ...localInput(a), renderVersion } });
}
function localRouteCacheKey({ imageHash }) {
  return makeKey({ task: ROUTE_TASK, model: LOCAL_MODEL, promptVersion: LOCAL_VERSION, input: { imageHash } });
}

// ---------------------------------------------------------------------------
// 翻譯
// ---------------------------------------------------------------------------

// PLaMo 的前文：前面已翻好的塊裡，相連的對話框（neighbors）優先（由近到遠找，超過上限取最近的），其餘照 id 由近到遠補，
// 最多 MAX_HISTORY 塊，排成由舊到新
function historyFor(block, done) {
  const picked = [];
  const nb = new Set(block.neighbors);
  for (let i = done.length - 1; i >= 0 && picked.length < MAX_HISTORY; i--) if (nb.has(done[i].id)) picked.push(done[i]);
  for (let i = done.length - 1; i >= 0 && picked.length < MAX_HISTORY; i--) if (!picked.includes(done[i])) picked.push(done[i]);
  return picked.slice(0, MAX_HISTORY).sort((a, b) => a.id - b.id).map((d) => ({ src: d.src, dst: d.dst }));
}

const codeError = (code, extra = {}) => Object.assign(new Error(code), { code, ...extra });

// 回 { items:[{id, dst}]（要畫的，照 id 排）, todo（要翻的塊數）, failed（該翻沒翻的塊數）, same（譯文等於原文或空白、不畫的塊數）}
// 錯誤：Google 的錯誤原樣（GOOGLE_*、TIMEOUT、CANCELLED…）；PLaMo 的致命錯誤換成對外代碼（publicCode）。
// 有塊沒翻成（failed > 0）而且沒有任何一塊可畫（items 為空，其餘都等於原文也算）→ 整件失敗：PLaMo 丟最後一個翻譯錯誤的
// 對外代碼；Google（translatePlain 回 null＝Google 回空白或解不回來）丟 GOOGLE_BAD_RESPONSE；譯文過長而沒有錯誤可用時
// Google 同上、PLaMo 用 PLAMO_INVALID。譯文全部等於原文（failed 為 0）照常回。
async function translateBlocks(blocks, { translator, google, plamo, targetLang, signal, timeoutMs, settings }) {
  const todo = blocks.filter((b) => b.skip === null && strip(b.src) !== '').sort((a, b) => a.id - b.id);
  const out = { items: [], todo: todo.length, failed: 0, same: 0 };
  if (!todo.length) return out;
  let lastCode = translator === 'google' ? 'GOOGLE_BAD_RESPONSE' : 'PLAMO_INVALID';
  // 有塊失敗而且沒有任何一塊可畫（其餘都等於原文也算）→ 整件失敗；全部等於原文（failed 為 0）照常回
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
// 回應
// ---------------------------------------------------------------------------

// 畫上去的塊 → 回應與快取的 blocks（{box, dir, src, dst}，照 id；src＋dst 合計超過上限的之後不放、算 over）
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
// 快取讀寫
// ---------------------------------------------------------------------------

async function cacheSet(cache, key, entry, log) {
  try { await cache.set(key, entry); } catch (e) {
    log.warn(`[yakuru] ${ts()} 警告：寫入圖片翻譯快取失敗（${(e && e.code) || (e && e.name) || 'ERROR'}）`);
  }
}

// 文字快取 { route:'local', width, height, blocks, items:[[id, dst]] }：blocks 照 analyze 的驗證、items 的 id 要在 blocks 裡、
// 譯文非空白且在上限內、不重複；寬高和這張圖不同或任何一項不合 → 當作沒有快取。回 { blocks, items } 或 null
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
// 路線
// ---------------------------------------------------------------------------

// image.js 給的接點（不在這裡重寫既有規則）：
//   hooks = { readCacheData, readCachedResult, renderedFrom, readCachedRoute, registerRec, publicError, markRecorded, errorInfo }
// runLocalRoute(entry, ctx, { buffer, header, imageHash, t0, downloadMs, hooks })：
//   回 true＝這份工作已結算（快取命中、翻好、失敗）或已取消；false＝這次交回原路線（路線快取或 worker 說不是漫畫）。
//   錯誤在這裡記 log、紀錄並結算（不丟回 runImageJob）。
async function runLocalRoute(entry, ctx, { buffer, header, imageHash, t0, downloadMs, hooks }) {
  const { state, cache, log, local, req, history } = ctx;
  const d = entry.desc;
  const tag = () => `task=image route=local model=${LOCAL_MODEL} translator=${local.translator} urlHost=${d.host} bytes=${d.bytes} dims=${d.dims}`;
  const keyArgs = { imageHash, targetLang: req.targetLang, translator: local.translator, reader: local.reader, plamo: local.plamoFp };
  const renderKey = localRenderCacheKey(keyArgs);
  try {
    // ① 譯圖快取（命中：不啟動 worker）
    const base = await hooks.readCachedResult(cache, renderKey, log, true);
    const hit = base ? hooks.renderedFrom(base) : null;
    if (entry.settled) return true;
    if (hit) {
      d.route = 'local';
      const durationMs = Date.now() - t0;
      log.info(`[yakuru] ${ts()} 圖片翻譯 ${tag()} blocks=${hit.blocks.length} cached=true durationMs=${durationMs} result=ok src=${d.src}`);
      history.add({ task: 'image', model: LOCAL_MODEL, count: hit.blocks.length, route: 'manga', durationMs, cached: true, retried: false, ok: true });
      settleEntry(state.jobs, entry, true, { result: hit, cached: true, retried: false, durationMs });
      return true;
    }
    // ② 路線快取：記著「這張圖不是漫畫」→ 交回原路線
    const routeKey = localRouteCacheKey(keyArgs);
    const notManga = await hooks.readCachedRoute(cache, routeKey, log);
    if (entry.settled) return true;
    if (notManga) {
      log.info(`[yakuru] ${ts()} 圖片翻譯路線 ${tag()} route=fallback reason=route-cached`);
      return false;
    }
    // ③ 同內容同設定正在做 → 接上；否則讀文字快取，新開一份
    let rec = state.claude.get(renderKey);
    if (!rec) {
      if (ctx.maintenance && ctx.maintenance()) throw codeError('COMPONENT_MAINTENANCE');
      if (!local.host || !local.host.available()) throw renderError('IMAGE_RENDER_UNAVAILABLE', 'not-installed');
      const cachedText = parseCachedText(await hooks.readCacheData(cache, localTextCacheKey(keyArgs), log), header);
      if (entry.settled) return true;
      rec = state.claude.get(renderKey);
      if (!rec) {
        rec = startLocal(ctx, {
          keys: { render: renderKey, text: localTextCacheKey(keyArgs), route: routeKey }, cachedText, buffer, header, desc: { ...d }, hooks,
        });
      }
    }
    rec.count += 1;
    entry.stage = 'wait-claude';
    entry.claudeRec = rec;
    d.route = 'local';
    const value = await rec.promise;
    if (entry.settled) return true;
    if (value.fallback) {
      delete d.route;
      entry.stage = 'start';
      entry.claudeRec = null;
      log.info(`[yakuru] ${ts()} 圖片翻譯路線 ${tag()} route=fallback reason=${value.fallback}${value.why ? ` why=${value.why}` : ''}`);
      return entry.settled;
    }
    const tm = value.timing || {};
    const r = value.result;
    const part = r.partial || r.missed > 0 ? `partial=true${r.missed > 0 ? ` missed=${r.missed}` : ''} ` : '';
    log.info(`[yakuru] ${ts()} 圖片翻譯 ${tag()} blocks=${r.blocks.length} cached=${value.cached} durationMs=${Date.now() - t0} downloadMs=${downloadMs} `
      + `analyzeMs=${tm.analyzeMs || 0} translateMs=${tm.translateMs || 0} renderMs=${tm.renderMs || 0} ${part}result=ok src=${d.src}`);
    settleEntry(state.jobs, entry, true, value);
    return true;
  } catch (err) {
    const pub = hooks.publicError(err, log);
    if (pub.code !== 'CANCELLED' && !entry.settled) {
      try {
        log.info(`[yakuru] ${ts()} 圖片翻譯 ${tag()} cached=false durationMs=${Date.now() - t0} result=${pub.code}${pub.detail ? ` detail=${pub.detail}` : ''} src=${d.src}`);
        if (!hooks.isRecorded(pub)) {
          history.add({ task: 'image', model: LOCAL_MODEL, count: 0, route: 'manga', durationMs: Date.now() - t0, cached: false, retried: Boolean(pub.retried), ok: false, error: hooks.errorInfo(pub) });
        }
      } catch { /* 記錄失敗也要結算 */ }
    }
    settleEntry(state.jobs, entry, false, pub);
    return true;
  }
}

// 同內容同設定共用的一份本機工作。rec（形狀同 image.js 的 startShared，abortEntry 照樣用）：
//   phase：'wait-render'（等名額）｜'analyzing'｜'translating'｜'rendering'；job 一直是 null（沒有 claude 排隊可取消）
//   promise 成功值：{ fallback:'not-manga', why } 或 { result, cached（文字快取命中＝沒有 analyze、沒有翻譯）, retried:false, durationMs,
//   timing:{ analyzeMs, translateMs, renderMs } }；失敗丟 publicError（已記過紀錄，取消與關機不記）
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

  // 等 render 名額 → run(signal)。名額和既有的譯圖行程共用（server.js 的「有 render 在跑就不能維護元件」照樣成立）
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
        if (!a.manga) {
          log.info(`[yakuru] ${ts()} 漫畫本機找字 ${tag} durationMs=${timing.analyzeMs} result=not-manga${a.why ? ` why=${a.why}` : ''}`);
          await cacheSet(cache, keys.route, { task: ROUTE_TASK, model: LOCAL_MODEL, promptVersion: LOCAL_VERSION, data: { manga: false } }, log);
          buffer = null;
          return { fallback: 'not-manga', why: a.why };
        }
        ({ blocks } = a);
        device = a.device;
        const skipped = blocks.filter((b) => b.skip !== null).length;
        log.info(`[yakuru] ${ts()} 漫畫本機找字 ${tag} durationMs=${timing.analyzeMs} result=manga blocks=${blocks.length} skipped=${skipped} `
          + `reader=${a.reader} device=${a.device}${a.degraded ? ' degraded=true' : ''} detectMs=${a.ms.detect} ocrMs=${a.ms.ocr}`);
        if (a.degraded || a.reader !== local.reader) noCache = true;
        if (rec.ctl.signal.aborted) throw stopped();
        // 翻譯（不佔 render 名額：worker 這時可以先處理別張圖）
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
      // 有塊該翻沒翻：回應標 partial、不寫譯圖快取（下次重試）；退 CPU、讀字器不是要求的那個：這次不寫快取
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

// translateImage 用：這筆請求的本機路線設定（image.manga 開著且 mangaEngine＝'local' 才有；否則 null）
//   { host, translator, reader（Node 要求的讀字器）, plamoFp, settings, google, plamo }
function localContext(settings, deps) {
  const block = isPlainObject(settings.image) ? settings.image : {};
  if (block.manga === false || block.mangaEngine !== 'local') return null;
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
  localRouteCacheKey,
  historyFor,
  translateBlocks,
  resultBlocks,
  parseCachedText,
  localContext,
  runLocalRoute,
};
