'use strict';
/*
 圖片翻譯的本機那一套：找字讀字 → 翻譯 → 擦字貼字（plans/yakuru-image-one-pipeline.md；worker 與錯誤規則見 plans/yakuru-manga-local.md 第 1、3、5 節）。計畫沒寫到的規則：
 - runLocalRoute 回 true＝已結算；回 false＝這次改由 Claude 讀圖（只有翻譯引擎是 claude 才會）：沒裝元件先走內建漫畫流程（image-manga-job.js），其餘走一段式。
   元件維護中要開新工作時也走一段式：只拿得到它的譯圖快取，沒有的話 image.js 丟 COMPONENT_MAINTENANCE、不叫 Claude。退不退回看哪一段失敗（找字、貼字），不看錯誤碼；
   取消、關機、做到一半才開始的元件維護、Claude 那段的錯誤一律不退回，免得同一張圖再叫一次 Claude。
 - 選 claude 時一段式的譯圖快取不先查：記著「一般圖片」、元件沒裝、元件維護中、或這次本機失敗，回 false 之後才由 image.js 查；先查的話，走過一次一段式的漫畫頁就永遠回不到本機。
   同內容的一段式正在做時直接接上（oneStageRunning 用 image.js 的譯圖快取鍵查；image.js 載入本檔，所以用到時才 require）。
 - COMIC_RULE_VERSION：isComicPage 變寬（多收一些圖）一定要換，舊的「一般圖片」紀錄才會失效；變窄時舊的「一般圖片」紀錄仍可用。
   v1 加上顏色與對話框條件是變窄、當時還沒有「是漫畫」的紀錄，所以沒換；現在兩種都記，之後變窄也要換，不然舊的「是漫畫」紀錄會留著。
 - 選 claude 時，本機的譯圖與文字快取要先確定這張是漫畫才用（comicFromCache）：看路線紀錄，沒有紀錄才看文字快取的塊；都看不出來就重跑找字，
   結果蓋掉舊快取。元件沒裝、維護中沒辦法重跑，看不出來的照舊給譯圖快取。
 - 等 render 名額（state.render）才叫 worker，和既有的譯圖行程共用；翻譯時不佔名額。
 - 沒有要翻的字（找不到字、全是 skip、譯文都等於原文）→ 不叫 render，回 blocks:[]、rendered:null、不標 partial，快取照寫；
   腳本據此顯示「這張圖沒有需要翻譯的文字」。
 - 有塊沒翻成而且沒有任何一塊可畫 → 整件失敗、不寫快取（PLaMo：最後一個錯誤的對外代碼；Google 回 null：GOOGLE_BAD_RESPONSE；Claude：SCHEMA_MISMATCH）。
 - partial 分兩種：該翻沒翻（單塊失敗、譯文過長）→ 快取都不寫，下次重試；排版放不下、畫不出 → 譯圖快取照寫（重試結果一樣）。
 - worker 回 degraded（改用 CPU）或實際用的讀字器和要求的不同 → 這次不寫快取。
 - translateBlocks 的 claude：給函式（{ prompt, systemPrompt, validate } → { data, retried }）就用它呼叫；沒給就照 settings 直接叫 Claude（比較工具用，不排隊）。
 - PLaMo 整頁一次翻：一行一塊，整行分組（每組最多 PLAMO_GROUP_CHARS 字），後一組帶前一組當前文。
   PLAMO_GROUP_CHARS 要小於 PLaMo 一次送出的上限（不然會被它從中間切開），也要在單次時限內翻得完（plans/yakuru-image-one-pipeline.md 第 3 節）。
   行數不對、有空行、非致命錯誤 → 那組退回逐塊（log 的 joinFallback 計組數）；只有某行沒過譯文檢查 → 只補翻那塊一次。
   有一組是超過單次時限（PLAMO_TIMEOUT）退回的 → 這張圖其餘各組不再整組送、直接逐塊（不計入 joinFallback）：底層丟出前已重試過，每組都等會拖到整件逾時。
   一組只有一塊（含單塊就超過上限）直接逐塊。改翻法要換 PLAMO_MODE，舊的 PLaMo 快取才不會再命中。
 - PLaMo 逐塊時的前文最多 3 塊：相連的對話框優先、取最近的，其餘照 id 由近到遠，排成由舊到新。
 - 錯誤在這裡記 log 與紀錄並結算，不丟回 runImageJob；取消、關機不記；Claude 那段的失敗由 image.js 的 enqueueClaude 記，這裡不重複記。log 不印圖、原文、譯文。
 - 要一起改的值：MAX_BLOCKS、MAX_SRC_CHARS、MAX_DST_CHARS、MAX_TOTAL_CHARS 同 image.js；MAX_BLOCKS、MAX_PARTS、MAX_NEIGHBORS 同 worker；
   LOCAL_STAT_KEYS 同 render/mangalocal/draw.py 的 STAT_KEYS 加上擦字與 worker 的計數、計時。
 */

const { makeKey } = require('./cache');
const { ts, settleEntry } = require('./subtitles');
const imageRender = require('./image-render');
const { translatePlain } = require('./google-text');
const imageText = require('./image-text');
const { isFatal, publicCode, glossaryFingerprint, plamoGlossaryOf, checkCachedPlamo } = require('./plamo-translate');

const { renderError } = imageRender;

const LOCAL_VERSION = 'manga-local-v4';
const LOCAL_RENDER_VERSION = 'manga-local-render-v6';
const LOCAL_MODEL = 'local';
const COMIC_RULE_VERSION = 'comic-rule-v1';
const MAX_GRAY_COLOR = 0.05;
const MIN_VERTICAL_BUBBLES = 2;
const PLAMO_MODE = 'page-v1';
const PLAMO_GROUP_CHARS = 280;
const TRANSLATORS = new Set(['google', 'plamo', 'claude']);
const NO_FALLBACK = new Set(['CANCELLED', 'SHUTTING_DOWN', 'COMPONENT_MAINTENANCE']);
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
const ANALYZE_KEYS = new Set(['ok', 'rid', 'version', 'why', 'reader', 'device', 'color', 'blocks', 'ms', 'degraded']);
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
  if (!unit(res.color)) throw bad('bad-color');
  const blocks = checkBlocks(res.blocks, wh);
  const m = isPlainObject(res.ms) ? res.ms : {};
  const ms = {};
  for (const k of ['detect', 'ocr', 'total']) ms[k] = isInt(m[k]) && m[k] >= 0 ? m[k] : 0;
  return { why, reader: res.reader, device: res.device, degraded: res.degraded === true, color: res.color, blocks, ms };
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

function isComicPage({ blocks, color }) {
  const vertical = blocks.filter((b) => b.dir === 'v');
  if (vertical.length === 0 || vertical.length * 2 < blocks.length) return false;
  return color < MAX_GRAY_COLOR || vertical.filter((b) => b.kind === 'bubble').length >= MIN_VERTICAL_BUBBLES;
}
function comicRouteKey(imageHash) {
  return makeKey({ task: 'image-route', model: LOCAL_MODEL, promptVersion: COMIC_RULE_VERSION, input: { imageHash, detector: LOCAL_VERSION } });
}
function comicRouteEntry(comic) {
  return { task: 'image-route', model: LOCAL_MODEL, promptVersion: COMIC_RULE_VERSION, data: { comic } };
}

function localInput({ imageHash, targetLang, translator, reader, plamo, model, thinking }) {
  return {
    imageHash, targetLang, translator, reader, plamo: translator === 'plamo' ? plamo : undefined,
    plamoMode: translator === 'plamo' ? PLAMO_MODE : undefined,
    claude: translator === 'claude' ? { model, thinking: thinking === true, prompt: imageText.IMAGE_TEXT_VERSION } : undefined,
  };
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

const oneLine = (s) => strip(s).replace(/\s*[\r\n\v\f\x85\u2028\u2029]+\s*/g, ' ');

function groupLines(todo, max) {
  const groups = [];
  let size = 0;
  for (const b of todo) {
    const len = oneLine(b.src).length;
    if (groups.length && size + 1 + len <= max) {
      groups[groups.length - 1].push(b);
      size += 1 + len;
    } else {
      groups.push([b]);
      size = len;
    }
  }
  return groups;
}

async function translatePlamo(todo, { session, targetLang, glossary, accept, onFail, stopIfFatal }) {
  const done = [];
  let joinFallback = 0;
  let timedOut = false;
  const keep = (b, raw) => {
    const dst = accept(b, raw);
    if (dst !== null) done.push({ id: b.id, src: b.src, dst });
  };
  const single = async (b) => {
    let r;
    try {
      r = await session.translate(b.src, { targetLang, history: historyFor(b, done) });
    } catch (e) {
      stopIfFatal(e);
      onFail(e);
      return;
    }
    keep(b, r && r.dst);
  };
  const joined = async (group, history) => {
    let r;
    try {
      r = await session.translate(group.map((b) => oneLine(b.src)).join('\n'), { targetLang, history });
    } catch (e) {
      stopIfFatal(e);
      if (e && e.code === 'PLAMO_TIMEOUT') timedOut = true;
      return null;
    }
    const lines = String((r && r.dst) || '').split(/\r?\n/).map(strip);
    return lines.length === group.length && lines.every((l) => l !== '') ? lines : null;
  };
  let from = 0;
  for (const group of groupLines(todo, PLAMO_GROUP_CHARS)) {
    const prev = done.slice(from);
    from = done.length;
    let lines = null;
    if (group.length > 1 && !timedOut) {
      const history = prev.length ? [{ src: prev.map((d) => oneLine(d.src)).join('\n'), dst: prev.map((d) => oneLine(d.dst)).join('\n') }] : [];
      lines = await joined(group, history);
      if (!lines) joinFallback += 1;
    }
    for (const [i, b] of group.entries()) {
      if (lines && checkCachedPlamo({ src: b.src, dst: lines[i], targetLang, glossary }).ok) keep(b, lines[i]);
      else await single(b);
    }
  }
  return joinFallback;
}

const codeError = (code, extra = {}) => Object.assign(new Error(code), { code, ...extra });

async function translateBlocks(blocks, { translator, google, plamo, claude, targetLang, signal, timeoutMs, settings }) {
  const todo = blocks.filter((b) => b.skip === null && strip(b.src) !== '').sort((a, b) => a.id - b.id);
  const out = { items: [], todo: todo.length, failed: 0, same: 0 };
  if (!todo.length) return out;
  let lastCode = { google: 'GOOGLE_BAD_RESPONSE', claude: 'SCHEMA_MISMATCH' }[translator] || 'PLAMO_INVALID';
  const allFailed = () => {
    if (out.failed > 0 && out.items.length === 0) throw codeError(lastCode);
  };
  const accept = (b, raw) => {
    if (typeof raw !== 'string') { out.failed += 1; return null; }
    const dst = strip(raw);
    const same = translator === 'claude' ? dst.replace(/\s+/g, '') === b.src.replace(/\s+/g, '')
      : dst === strip(b.src) || (translator === 'plamo' && dst === oneLine(b.src));
    if (dst === '' || same) { out.same += 1; return null; }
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
  if (translator === 'claude') {
    const ids = todo.map((b) => b.id);
    const run = claude || imageText.directRunner({ settings, timeoutMs, signal });
    const res = await run({
      prompt: imageText.buildTextPrompt(todo, targetLang), systemPrompt: imageText.loadTextSystemPrompt(),
      validate: (data) => { imageText.decodeTextOutput(data, ids); },
    });
    if (signal && signal.aborted) throw codeError('CANCELLED');
    let got;
    try { got = imageText.decodeTextOutput(res.data, ids); } catch { throw codeError('SCHEMA_MISMATCH', { retried: Boolean(res.retried) }); }
    todo.forEach((b) => accept(b, got.dst.get(b.id)));
    allFailed();
    return { ...out, retried: Boolean(res.retried) };
  }
  if (!plamo) throw codeError('PLAMO_MISSING');
  const glossary = plamoGlossaryOf(settings);
  let session;
  try {
    session = plamo.begin({ caller: 'image', urgent: true, timeoutMs, settings, glossary });
  } catch (e) {
    throw codeError(publicCode(e), { retried: Boolean(e && e.retried) });
  }
  const onAbort = () => session.cancel();
  if (signal) { if (signal.aborted) onAbort(); else signal.addEventListener('abort', onAbort, { once: true }); }
  try {
    out.joinFallback = await translatePlamo(todo, {
      session, targetLang, glossary, accept,
      onFail: (e) => { lastCode = publicCode(e); out.failed += 1; },
      stopIfFatal: (e) => {
        if (isFatal(e) || (signal && signal.aborted)) throw codeError(publicCode(e), { retried: Boolean(e && e.retried) });
      },
    });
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

function oneStageRunning({ state, req, model, thinking }, imageHash) {
  const { imageRenderCacheKey } = require('./image');
  return state.claude.has(imageRenderCacheKey({ imageHash, targetLang: req.targetLang, model, thinking }));
}

const installed = (local) => Boolean(local.host && local.host.available());

async function comicFromCache({ cache, log }, { imageHash, textKey, header, hooks }) {
  const routeKey = comicRouteKey(imageHash);
  const known = await hooks.readCacheData(cache, routeKey, log);
  if (known && typeof known.comic === 'boolean') return known.comic;
  const text = parseCachedText(await hooks.readCacheData(cache, textKey, log), header);
  if (!text || !isComicPage({ blocks: text.blocks, color: 1 })) return null;
  await cacheSet(cache, routeKey, comicRouteEntry(true), log);
  return true;
}

async function runLocalRoute(entry, ctx, { buffer, header, imageHash, t0, downloadMs, hooks }) {
  const { state, cache, log, local, req, history } = ctx;
  const byClaude = local.translator === 'claude';
  const d = entry.desc;
  const tag = () => `task=image route=local model=${local.model} translator=${local.translator} urlHost=${d.host} bytes=${d.bytes} dims=${d.dims}`;
  const keyArgs = { imageHash, targetLang: req.targetLang, translator: local.translator, reader: local.reader, plamo: local.plamoFp, model: local.model, thinking: local.thinking };
  const renderKey = localRenderCacheKey(keyArgs);
  const textKey = localTextCacheKey(keyArgs);
  const goOneStage = (reason, detail, route = 'one-stage') => {
    delete d.route;
    entry.stage = 'start';
    entry.claudeRec = null;
    log.info(`[yakuru] ${ts()} 圖片翻譯路線 ${tag().replace('route=local', `route=${route}`)} reason=${reason}${detail ? ` detail=${detail}` : ''}`);
    return entry.settled;
  };
  try {
    const comic = byClaude ? await comicFromCache(ctx, { imageHash, textKey, header, hooks }) : true;
    if (entry.settled) return true;
    if (comic === false) return goOneStage('route-cached');
    const maintained = () => Boolean(ctx.maintenance && ctx.maintenance());
    const base = comic || !installed(local) || maintained() ? await hooks.readCachedResult(cache, renderKey, log, true) : null;
    const hit = base ? hooks.renderedFrom(base) : null;
    if (entry.settled) return true;
    if (hit) {
      d.route = 'local';
      const durationMs = Date.now() - t0;
      log.info(`[yakuru] ${ts()} 圖片翻譯 ${tag()} blocks=${hit.blocks.length} cached=true durationMs=${durationMs} result=ok src=${d.src}`);
      history.add({ task: 'image', model: local.model, count: hit.blocks.length, route: 'manga', durationMs, cached: true, retried: false, ok: true });
      settleEntry(state.jobs, entry, true, { result: hit, cached: true, retried: false, durationMs });
      return true;
    }
    if (byClaude) {
      if (!installed(local)) return goOneStage('not-installed', null, 'builtin');
      if (oneStageRunning(ctx, imageHash)) return goOneStage('one-stage-running');
    }
    let rec = state.claude.get(renderKey);
    if (!rec) {
      if (maintained()) {
        if (byClaude) return goOneStage('maintenance');
        throw codeError('COMPONENT_MAINTENANCE');
      }
      if (!installed(local)) throw renderError('MANGA_LOCAL_NOT_INSTALLED', 'not-installed');
      const cachedText = comic ? parseCachedText(await hooks.readCacheData(cache, textKey, log), header) : null;
      if (entry.settled) return true;
      rec = state.claude.get(renderKey);
      if (!rec) {
        rec = startLocal(ctx, {
          keys: { render: renderKey, text: textKey }, cachedText, buffer, header, desc: { ...d, route: 'local' }, routeKey: comicRouteKey(imageHash), hooks,
        });
      }
    }
    rec.count += 1;
    entry.stage = 'wait-claude';
    entry.claudeRec = rec;
    d.route = 'local';
    const value = await rec.promise;
    if (entry.settled) return true;
    if (value.fallback) return goOneStage(value.fallback, value.detail);
    const tm = value.timing || {};
    const r = value.result;
    const part = r.partial || r.missed > 0 ? `partial=true${r.missed > 0 ? ` missed=${r.missed}` : ''} ` : '';
    log.info(`[yakuru] ${ts()} 圖片翻譯 ${tag()} blocks=${r.blocks.length} cached=${value.cached} durationMs=${Date.now() - t0} downloadMs=${downloadMs} `
      + `analyzeMs=${tm.analyzeMs || 0} ${byClaude ? `queueMs=${tm.queueMs || 0} ` : ''}translateMs=${tm.translateMs || 0} renderMs=${tm.renderMs || 0} ${part}result=ok src=${d.src}`);
    settleEntry(state.jobs, entry, true, value);
  } catch (err) {
    const pub = hooks.publicError(err, log);
    if (pub.code !== 'CANCELLED' && !entry.settled) {
      try {
        log.info(`[yakuru] ${ts()} 圖片翻譯 ${tag()} cached=false durationMs=${Date.now() - t0} result=${pub.code}${pub.detail ? ` detail=${pub.detail}` : ''} src=${d.src}`);
        if (!hooks.isRecorded(pub)) {
          history.add({ task: 'image', model: local.model, count: 0, route: 'manga', durationMs: Date.now() - t0, cached: false, retried: Boolean(pub.retried), ok: false, error: hooks.errorInfo(pub) });
        }
      } catch { }
    }
    settleEntry(state.jobs, entry, false, pub);
  }
  return true;
}

function startLocal(ctx, { keys, cachedText, buffer: buf, header, desc, routeKey, hooks }) {
  const { req, cache, history, log, state, local, timeoutMs } = ctx;
  let buffer = buf;
  const byClaude = local.translator === 'claude';
  const { width, height, mediaType } = header;
  const rec = { key: keys.render, count: 0, phase: 'wait-render', job: null, ctl: new AbortController(), renderWait: null, promise: null };
  const stopped = () => codeError(state.closed ? 'SHUTTING_DOWN' : 'CANCELLED');
  const timing = { analyzeMs: 0, translateMs: 0, renderMs: 0 };
  const tag = `task=image route=local model=${local.model} translator=${local.translator} urlHost=${desc.host} dims=${desc.dims}`;
  const blocked = ctx.maintenance || undefined;
  const oneStage = (reason, detail) => Object.assign(new Error(reason), { oneStage: reason, detail });
  const localStep = async (name, run) => {
    try { return await run(); } catch (err) {
      if (!byClaude || rec.ctl.signal.aborted || (err && NO_FALLBACK.has(err.code))) throw err;
      const pub = hooks.publicError(err, log);
      throw oneStage(`${name}-failed`, pub.detail || pub.code);
    }
  };
  const askClaude = (call) => {
    rec.phase = 'wait-claude';
    rec.job = hooks.enqueueClaudeText(ctx, rec, { desc, timing, stopped, call });
    return rec.job.promise;
  };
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
      let retried = false;
      let device = null;
      if (cachedText) {
        ({ blocks, items } = cachedText);
      } else {
        const t1 = Date.now();
        const a = await localStep('analyze', async () => checkAnalyzeOutput(
          await slot('analyzing', (signal) => local.host.analyze(image(), { signal, blocked })), { width, height },
        ));
        timing.analyzeMs = Date.now() - t1;
        ({ blocks } = a);
        device = a.device;
        const skipped = blocks.filter((b) => b.skip !== null).length;
        log.info(`[yakuru] ${ts()} 漫畫本機找字 ${tag} durationMs=${timing.analyzeMs} result=ok${a.why ? ` why=${a.why}` : ''} color=${a.color} blocks=${blocks.length} skipped=${skipped} `
          + `reader=${a.reader} device=${a.device}${a.degraded ? ' degraded=true' : ''} detectMs=${a.ms.detect} ocrMs=${a.ms.ocr}`);
        if (a.degraded || a.reader !== local.reader) noCache = true;
        if (rec.ctl.signal.aborted) throw stopped();
        if (byClaude) {
          const comic = isComicPage(a);
          if (!a.degraded) await cacheSet(cache, routeKey, comicRouteEntry(comic), log);
          if (!comic) throw oneStage('not-comic');
          if (rec.ctl.signal.aborted) throw stopped();
        }
        rec.phase = 'translating';
        const t2 = Date.now();
        const tr = await translateBlocks(blocks, {
          translator: local.translator, google: local.google, plamo: local.plamo, claude: askClaude, targetLang: req.targetLang,
          signal: rec.ctl.signal, timeoutMs, settings: local.settings,
        });
        timing.translateMs = Date.now() - t2;
        if (rec.ctl.signal.aborted) throw stopped();
        ({ items } = tr);
        failed = tr.failed;
        retried = tr.retried === true;
        log.info(`[yakuru] ${ts()} 漫畫本機翻譯 ${tag} durationMs=${timing.translateMs} todo=${tr.todo} items=${items.length} same=${tr.same} failed=${tr.failed}${tr.joinFallback === undefined ? '' : ` joinFallback=${tr.joinFallback}`}`);
        if (failed === 0 && !noCache) {
          await cacheSet(cache, keys.text, {
            task: 'image', model: local.model, promptVersion: LOCAL_VERSION,
            data: { route: 'local', width, height, blocks, items: items.map((it) => [it.id, it.dst]) },
          }, log);
        }
      }
      if (rec.ctl.signal.aborted) throw stopped();
      let rendered = null;
      let drawnIds = new Set();
      if (items.length) {
        const t3 = Date.now();
        const out = await localStep('render', async () => checkRenderOutput(
          await slot('rendering', (signal) => local.host.render({ ...image(), targetLang: req.targetLang, blocks, items }, { signal, blocked })),
          { width, height, itemIds: new Set(items.map((it) => it.id)) },
        ));
        timing.renderMs = Date.now() - t3;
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
        await cacheSet(cache, keys.render, { task: 'image', model: local.model, promptVersion: LOCAL_VERSION, data: result }, log);
      }
      const durationMs = Date.now() - start;
      history.add({ task: 'image', model: local.model, count: result.blocks.length, route: 'manga', durationMs, cached: Boolean(cachedText), retried, ok: true });
      return { result, cached: Boolean(cachedText), retried, durationMs, timing: { ...timing }, device };
    } catch (err) {
      buffer = null;
      if (err && err.oneStage && !rec.ctl.signal.aborted) return { fallback: err.oneStage, detail: err.detail };
      const pub = hooks.publicError(rec.ctl.signal.aborted ? stopped() : err, log);
      if (pub.code !== 'CANCELLED' && pub.code !== 'SHUTTING_DOWN') {
        log.info(`[yakuru] ${ts()} 漫畫本機 ${tag} phase=${rec.phase} durationMs=${Date.now() - start} result=${pub.code}${pub.detail ? ` detail=${pub.detail}` : ''}`);
        if (!hooks.isRecorded(pub)) {
          history.add({ task: 'image', model: local.model, count: 0, route: 'manga', durationMs: Date.now() - start, cached: false, retried: Boolean(pub.retried), ok: false, error: hooks.errorInfo(pub) });
          hooks.markRecorded(pub);
        }
      }
      throw pub;
    }
  })();
  return hooks.registerRec(state, rec);
}

function translatorOf(settings) {
  const v = isPlainObject(settings.image) ? settings.image.translator : undefined;
  return TRANSLATORS.has(v) ? v : 'claude';
}

function localContext(settings, deps) {
  const temporary = deps.engine === 'google';
  const translator = temporary ? 'google' : translatorOf(settings);
  const host = deps.mangaLocal || null;
  let reader = 'manga-ocr';
  try { if (host && typeof host.readerWanted === 'function') reader = host.readerWanted(); } catch { reader = 'manga-ocr'; }
  return {
    host, translator, temporary, reader: READERS.has(reader) ? reader : 'manga-ocr',
    model: translator === 'claude' ? settings.models.image : LOCAL_MODEL,
    thinking: isPlainObject(settings.image) && settings.image.thinking === true,
    plamoFp: translator === 'plamo' ? glossaryFingerprint(settings) : undefined,
    settings, google: deps.google || null, plamo: deps.plamo || null,
  };
}

module.exports = {
  LOCAL_VERSION,
  LOCAL_RENDER_VERSION,
  LOCAL_MODEL,
  COMIC_RULE_VERSION,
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
  translatorOf,
  isComicPage,
  comicRouteKey,
  localContext,
  installed,
  runLocalRoute,
};
