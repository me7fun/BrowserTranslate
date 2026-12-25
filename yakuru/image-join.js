'use strict';
/*
 接縫：對話框被網站切在上下兩張圖中間時，兩張靠縫的一條接起來找字、翻、貼，回兩片補丁與同框的原文（plans/yakuru-webtoon-join.md〈設計一〉第 3～5、8 節）。
 image.js 的 translateImage 收到 join 時轉到這裡；worker 的兩個指令見 render/manga_local_worker.py。計畫沒寫到的規則：
 - 同時最多 MAX_ACTIVE_JOINS 件，記在 state.joins，不算進單張的 MAX_ACTIVE_JOBS；滿了同步丟 JOIN_BUSY。沒有「同內容不同網址」的共用（一次只有一件）。
 - 一件一個 AbortController（entry.ctl）：最後一位等待者取消、伺服器關機都由它中止；等下載名額、等 render 名額、排隊中的 Claude 另外移出。
 - 字級（fonts）會影響 worker 接不接，所以也在快取鍵裡：單張的文字快取後來才有時會重算一次。整張內容才對得上單張的文字快取，腳本裁成一條交來的（canvas、blob）對不上，
   由腳本帶 font（那一條的像素）；網址那一邊帶了也不看。上限 MAX_FONT＝worker 收的圖高上限（字不可能比圖高，worker 的 check_fonts 也用這個數）。
   交來的 font 先取整數（至少 1）再進快取鍵、合併鍵與 worker：塊的字級本來就是整數，小數只來自換算縮放，留著會讓同一條縫因零點幾的差別重算。
 - why 除了 worker 的四種，這裡多三種：unavailable（元件沒裝或 worker 啟動不了，不存快取）、undrawn（一塊都沒畫上去）；譯文都等於原文算 skipped。
 - 元件不能用以外的失敗照圖片的錯誤碼丟出；沒接成的不記翻譯紀錄，只印 log。
 - originals＝和補丁同框、內容是原圖的一片：單張可能已把半句翻掉，還原其中一張時另一張要靠它回到原文（plans/yakuru-webtoon-join.md〈設計一〉第 9 節）。和補丁一起驗、一起存、一起回；哪一邊沒有補丁，那一邊也不能有。
 - left＝要翻而沒翻成、沒畫成、照抄原文而留著假名或諺文的塊（同一個跨縫對話框裡的也算；規則見 image-local.js 的 keptForeign），加上橫過縫卻是 edge、unread 的塊。
 - 剛下載的位元組（createRecentBytes）只放單張的下載結果，裝了本機元件才放；單張自己不讀它，每次照網址重抓。
 - 維護中先查快取再擋；沒接成、翻譯、貼字三段的快取規則同 image-local.js：退處理器、讀字器不符、有塊沒翻成都不存。
 */

const { makeKey } = require('./cache');
const { ts, settleEntry } = require('./subtitles');
const { parseImageHeader } = require('./image-fetch');
const imageRender = require('./image-render');
const imageLocal = require('./image-local');
const { needsSplit } = require('./image-long');

const { renderError } = imageRender;
const { LOCAL_VERSION, LOCAL_RENDER_VERSION, LOCAL_MODEL, LOCAL_STAT_KEYS, READERS, DEVICES, isPlainObject, codeError } = imageLocal;

const JOIN_VERSION = 'manga-local-join-v2';
const MAX_ACTIVE_JOINS = 1;
const SIDES = Object.freeze(['above', 'below']);
const RECENT_TTL_MS = 2 * 60 * 1000;
const RECENT_MAX_BYTES = 32 * 1024 * 1024;
const MAX_FONT = imageRender.MAX_LONG_HEIGHT;
const WHY_RE = /^[\w-]{1,40}$/;
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
const PNG_RGBA = 6;
const ANALYZE_KEYS = new Set(['ok', 'rid', 'version', 'joined', 'why', 'reader', 'device', 'canvas', 'blocks', 'ms', 'degraded']);
const JOIN_SKIPS = new Set([...imageLocal.SKIPS, 'outside']);
const UNAVAILABLE = new Set(['MANGA_LOCAL_NOT_INSTALLED', 'IMAGE_RENDER_UNAVAILABLE']);

const isInt = (v) => Number.isInteger(v);
const bad = (reason) => renderError('IMAGE_RENDER_FAILED', reason);
const hasExactKeys = (o, keys) => isPlainObject(o) && Object.keys(o).length === keys.length && keys.every((k) => Object.prototype.hasOwnProperty.call(o, k));
const bothSides = (fn) => ({ above: fn('above'), below: fn('below') });

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function createRecentBytes({ ttlMs = RECENT_TTL_MS, maxBytes = RECENT_MAX_BYTES, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  const items = new Map();
  let total = 0;
  let timer = null;
  let closed = false;
  const remove = (key) => {
    const it = items.get(key);
    if (!it) return;
    items.delete(key);
    total -= it.buffer.length;
  };
  const sweep = () => { for (const [key, it] of items) if (now() - it.at >= ttlMs) remove(key); };
  const arm = () => {
    if (timer) clearTimer(timer);
    timer = null;
    if (!items.size) return;
    const [oldest] = items.values();
    timer = setTimer(() => { timer = null; sweep(); arm(); }, Math.max(1, oldest.at + ttlMs - now()));
    if (timer && timer.unref) timer.unref();
  };
  return {
    put(key, buffer) {
      if (closed) return;
      remove(key);
      sweep();
      if (buffer.length <= maxBytes) {
        for (const old of items.keys()) {
          if (total + buffer.length <= maxBytes) break;
          remove(old);
        }
        items.set(key, { buffer, at: now() });
        total += buffer.length;
      }
      arm();
    },
    get(key) {
      sweep();
      const it = items.get(key);
      return it ? it.buffer : null;
    },
    size: () => total,
    close() {
      closed = true;
      items.clear();
      total = 0;
      arm();
    },
  };
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function validateJoinRequest(body, { badRequest, tooLarge, validateSource, maxContentChars }) {
  if (body.url !== undefined || body.imageBase64 !== undefined) throw badRequest('join 不能和 url、imageBase64 一起帶');
  const { join, needBase = [] } = body;
  if (!isPlainObject(join)) throw badRequest('join 必須是物件');
  for (const side of SIDES) if (!isPlainObject(join[side])) throw badRequest('join 必須同時有 above 與 below');
  if (!Array.isArray(needBase) || !needBase.every((s) => SIDES.includes(s))) throw badRequest('needBase 只接受 above、below 的陣列');
  const chars = SIDES.reduce((n, side) => n + (typeof join[side].imageBase64 === 'string' ? join[side].imageBase64.length : 0), 0);
  if (chars > maxContentChars) throw tooLarge();
  const sourceOf = (side) => {
    const source = validateSource(join[side]);
    const { font } = join[side];
    if (!source.content || font === undefined) return source;
    if (!imageLocal.validFont(font) || font > MAX_FONT) throw badRequest(`font 必須是大於 0、不超過 ${MAX_FONT} 的數字`);
    return { ...source, font: Math.max(1, Math.round(font)) };
  };
  return { join: bothSides(sourceOf), needBase: SIDES.filter((s) => needBase.includes(s)) };
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function checkCanvas(c, { above, below }) {
  if (!hasExactKeys(c, ['width', 'height', 'seam']) || ![c.width, c.height, c.seam].every(isInt)) return null;
  const maxBelow = Math.ceil((below.height * above.width) / below.width);
  if (c.width !== above.width || c.seam < 1 || c.seam > above.height || c.height <= c.seam || c.height - c.seam > maxBelow) return null;
  return { width: c.width, height: c.height, seam: c.seam };
}

function checkJoinAnalyze(res, sizes) {
  if (!isPlainObject(res) || !Object.keys(res).every((k) => ANALYZE_KEYS.has(k))) throw bad('bad-output');
  if (res.version !== LOCAL_VERSION) throw bad('worker-version');
  if (typeof res.joined !== 'boolean' || !READERS.has(res.reader) || !DEVICES.has(res.device)) throw bad('bad-output');
  const why = typeof res.why === 'string' && WHY_RE.test(res.why) ? res.why : null;
  const base = { joined: res.joined, why, reader: res.reader, device: res.device, degraded: res.degraded === true, ms: imageLocal.cleanMs(res.ms) };
  if (!res.joined) {
    if (!why || !Array.isArray(res.blocks) || res.blocks.length) throw bad('bad-output');
    return base;
  }
  const canvas = checkCanvas(res.canvas, sizes);
  if (!canvas) throw bad('bad-canvas');
  const blocks = imageLocal.checkBlocks(res.blocks, canvas, JOIN_SKIPS);
  if (!blocks.length) throw bad('bad-blocks');
  return { ...base, canvas, blocks };
}

function checkPatch(p, size) {
  if (p === null) return null;
  if (!hasExactKeys(p, ['box', 'base64'])) throw bad('bad-patch');
  const box = imageLocal.checkBox(p.box, size);
  if (!box) throw bad('bad-box');
  if (typeof p.base64 !== 'string' || p.base64.length > imageRender.MAX_OUTPUT_BASE64) throw bad('output-too-large');
  if (!BASE64_RE.test(p.base64)) throw bad('bad-patch');
  const png = Buffer.from(p.base64, 'base64');
  let head;
  try { head = parseImageHeader(png); } catch { throw bad('bad-image'); }
  if (head.mediaType !== 'image/png' || png[24] !== 8 || png[25] !== PNG_RGBA) throw bad('bad-image');
  if (head.width !== box[2] - box[0] || head.height !== box[3] - box[1]) throw bad('size-mismatch');
  return { box, base64: p.base64 };
}

function checkPatches(patches, sizes) {
  if (!hasExactKeys(patches, SIDES)) throw bad('bad-patch');
  const out = bothSides((side) => checkPatch(patches[side], sizes[side]));
  if (SIDES.reduce((n, s) => n + (out[s] ? out[s].base64.length : 0), 0) > imageRender.MAX_OUTPUT_BASE64) throw bad('output-too-large');
  return out;
}

function checkPieces({ patches, originals }, sizes) {
  const out = { patches: checkPatches(patches, sizes), originals: checkPatches(originals, sizes) };
  for (const side of SIDES) {
    const [p, o] = [out.patches[side], out.originals[side]];
    if (!p !== !o || (p && p.box.some((v, i) => v !== o.box[i]))) throw bad('bad-original');
  }
  return out;
}

function checkJoinRender(res, { above, below, items }) {
  if (!isPlainObject(res)) throw bad('bad-output');
  const { patches, originals } = checkPieces(res, { above, below });
  const drawnIds = imageLocal.checkDrawnIds(res.drawnIds, new Set(items.map((it) => it.id)));
  if (drawnIds.size && !patches.above && !patches.below) throw bad('bad-drawn');
  return { patches, originals, drawnIds, degraded: res.degraded === true, stats: imageRender.cleanStats(res.stats, LOCAL_STAT_KEYS) };
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function joinCacheKeys({ above, below, fonts, ...rest }) {
  const { imageHash, ...engine } = imageLocal.localInput(rest);
  const input = {
    ...engine, above: above.hash, below: below.hash, cut: [above, below].map(({ header }) => Math.min(header.width, header.height)),
    fonts, localVersion: LOCAL_VERSION,
  };
  const key = (more) => makeKey({ task: 'image', model: LOCAL_MODEL, promptVersion: JOIN_VERSION, input: { ...input, ...more } });
  return { text: key({ part: 'text' }), result: key({ part: 'patches', renderVersion: LOCAL_RENDER_VERSION }) };
}

function parseCachedJoin(data, sizes) {
  if (!data || data.route !== 'join') return null;
  if (data.joined === false) return typeof data.why === 'string' && WHY_RE.test(data.why) ? { joined: false, why: data.why } : null;
  if (data.joined !== true || !isInt(data.left) || data.left < 0 || !isInt(data.drawn) || data.drawn < 1) return null;
  try {
    return { joined: true, ...checkPieces(data, sizes), left: data.left, drawn: data.drawn };
  } catch {
    return null;
  }
}

function parseCachedJoinText(data, sizes) {
  const canvas = data && data.route === 'join' ? checkCanvas(data.canvas, sizes) : null;
  if (!canvas) return null;
  const text = imageLocal.parseCachedText({ route: 'local', width: canvas.width, height: canvas.height, blocks: data.blocks, items: data.items }, canvas, JOIN_SKIPS);
  return text ? { canvas, blocks: text.blocks, items: text.items } : null;
}

const crossesSeam = (b, seam) => [b.box, b.bubble].some((r) => r && r[1] < seam && r[3] > seam);

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

async function loadSide(entry, { state, fetchImageFn, req, log }, source, check) {
  let { buffer } = source;
  source.buffer = null;
  if (!buffer) buffer = state.recent.get(source.key);
  if (!buffer) {
    entry.stage = 'wait-dl';
    entry.wait = state.dl.acquire();
    let release;
    try { release = await entry.wait.promise; } finally { entry.wait = null; }
    try {
      check();
      entry.stage = 'downloading';
      const img = await fetchImageFn(source.url, { pageOrigin: req.pageOrigin, signal: entry.ctl.signal });
      if (!img || !Buffer.isBuffer(img.buffer)) throw codeError('INTERNAL_ERROR');
      ({ buffer } = img);
    } finally {
      release();
      entry.stage = 'start';
    }
    check();
  }
  const header = parseImageHeader(buffer);
  if (source.mediaType && header.mediaType !== source.mediaType) throw codeError('IMAGE_UNSUPPORTED', { reason: 'content-type' });
  imageRender.inspectRenderable(buffer, header, { long: needsSplit(header) });
  return { buffer, header, hash: source.hash(buffer), byUrl: Boolean(source.url) };
}

async function readFonts(ctx, args, sides) {
  const fonts = {};
  for (const side of SIDES) {
    const { hash, header } = sides[side];
    const sent = ctx.sources[side].font;
    if (sent !== undefined) { fonts[side] = sent; continue; }
    const text = imageLocal.parseCachedText(await ctx.hooks.readCacheData(ctx.cache, imageLocal.localTextCacheKey({ ...args, imageHash: hash }), ctx.log), header);
    const font = text ? imageLocal.talkFont(text.blocks) : undefined;
    if (font !== undefined) fonts[side] = font;
  }
  return Object.keys(fonts).length ? fonts : undefined;
}

async function runJoinJob(entry, ctx) {
  const { req, state, cache, history, log, local, hooks, timeoutMs, ensureIsolation } = ctx;
  const t0 = Date.now();
  const d = entry.desc;
  const { signal } = entry.ctl;
  const blocked = ctx.maintenance || undefined;
  const inMaintenance = () => Boolean(blocked && blocked());
  const timing = { analyzeMs: 0, queueMs: 0, translateMs: 0, renderMs: 0 };
  const stopped = () => codeError(state.closed ? 'SHUTTING_DOWN' : 'CANCELLED');
  const check = () => { if (signal.aborted) throw stopped(); };
  const tag = () => `task=image route=join model=${local.model} translator=${local.translator} urlHost=${d.host} bytes=${d.bytes} dims=${d.dims}`;
  const record = (row) => history.add({ task: 'image', model: local.model, count: 0, route: 'manga', durationMs: Date.now() - t0, cached: false, retried: false, ...row });
  let sides = null;

  const finish = (join, { cached = false, retried = false, detail = '' } = {}) => {
    const durationMs = Date.now() - t0;
    log.info(`[yakuru] ${ts()} 圖片接縫 ${tag()} joined=${join.joined} ${join.joined ? `blocks=${join.drawn} left=${join.left}` : `why=${join.why}`} cached=${cached} durationMs=${durationMs} `
      + `analyzeMs=${timing.analyzeMs} translateMs=${timing.translateMs} renderMs=${timing.renderMs} result=ok src=${d.src}${detail}`);
    if (join.joined) record({ count: join.drawn, cached, retried, ok: true });
    settleEntry(state.joins, entry, true, { join, sides, cached, retried, durationMs });
  };
  const save = (key, data) => imageLocal.cacheSet(cache, key, { task: 'image', model: local.model, promptVersion: JOIN_VERSION, data: { route: 'join', ...data } }, log);
  const inSlot = async (phase, run) => {
    entry.stage = 'wait-render';
    entry.wait = state.render.acquire();
    let release;
    try { release = await entry.wait.promise; } finally { entry.wait = null; }
    try {
      check();
      entry.stage = phase;
      if (state.late) state.late.ctl.abort();
      return await run({ signal, blocked });
    } finally {
      release();
    }
  };
  const askClaude = (call) => {
    entry.job = hooks.enqueueClaudeText(ctx, entry, { desc: { ...d, route: 'join' }, timing, stopped, call });
    return entry.job.promise;
  };

  try {
    if (!imageLocal.installed(local)) {
      if (inMaintenance()) throw codeError('COMPONENT_MAINTENANCE');
      finish({ joined: false, why: 'unavailable' });
      return;
    }
    if (ensureIsolation && local.translator === 'claude') await ensureIsolation();
    check();
    const above = await loadSide(entry, ctx, ctx.sources.above, check);
    const below = await loadSide(entry, ctx, ctx.sources.below, check);
    sides = { above, below };
    d.bytes = above.buffer.length + below.buffer.length;
    d.dims = SIDES.map((s) => `${sides[s].header.width}x${sides[s].header.height}`).join('+');

    const sizes = { above: above.header, below: below.header };
    const keyArgs = { targetLang: req.targetLang, translator: local.translator, reader: local.reader, plamo: local.plamoFp, model: local.model, thinking: local.thinking };
    const fonts = await readFonts(ctx, keyArgs, sides);
    const keys = joinCacheKeys({ ...keyArgs, above, below, fonts });
    const hit = parseCachedJoin(await hooks.readCacheData(cache, keys.result, log), sizes);
    check();
    if (hit) { finish(hit, { cached: true }); return; }
    if (inMaintenance()) throw codeError('COMPONENT_MAINTENANCE');
    const cachedText = parseCachedJoinText(await hooks.readCacheData(cache, keys.text, log), sizes);
    check();

    const images = () => bothSides((s) => ({ imageBase64: sides[s].buffer.toString('base64'), mediaType: sides[s].header.mediaType, width: sides[s].header.width, height: sides[s].header.height }));
    let text = cachedText;
    let noCache = false;
    let failed = 0;
    let kept = text ? imageLocal.countKept(text.blocks, text.items, req.targetLang) : 0;
    let retried = false;
    if (!text) {
      const t1 = Date.now();
      const a = checkJoinAnalyze(await inSlot('analyzing', (o) => local.host.joinAnalyze({ ...images(), ...(fonts ? { fonts } : {}) }, o)), sizes);
      check();
      timing.analyzeMs = Date.now() - t1;
      log.info(`[yakuru] ${ts()} 接縫找字 ${tag()} durationMs=${timing.analyzeMs} joined=${a.joined}${a.why ? ` why=${a.why}` : ''} blocks=${a.joined ? a.blocks.length : 0} `
        + `reader=${a.reader} device=${a.device}${a.degraded ? ' degraded=true' : ''} detectMs=${a.ms.detect} ocrMs=${a.ms.ocr}`);
      noCache = a.degraded || a.reader !== local.reader;
      if (!a.joined) {
        const no = { joined: false, why: a.why };
        if (!noCache) await save(keys.result, no);
        check();
        finish(no);
        return;
      }
      entry.stage = 'translating';
      const t2 = Date.now();
      const tr = await imageLocal.translateBlocks(a.blocks, {
        translator: local.translator, google: local.google, plamo: local.plamo, claude: askClaude, targetLang: req.targetLang, signal, timeoutMs, settings: local.settings,
      });
      check();
      timing.translateMs = Date.now() - t2;
      ({ failed, kept = 0 } = tr);
      retried = tr.retried === true;
      noCache = noCache || failed > 0;
      text = { canvas: a.canvas, blocks: a.blocks, items: tr.items };
      if (!noCache) await save(keys.text, { ...text, items: text.items.map((it) => [it.id, it.dst]) });
      check();
    }

    const { canvas, blocks, items } = text;
    let join = { joined: false, why: 'skipped' };
    if (items.length) {
      const t3 = Date.now();
      const out = checkJoinRender(await inSlot('rendering', (o) => local.host.joinRender({ ...images(), targetLang: req.targetLang, blocks, items }, o)), { ...sizes, items });
      check();
      timing.renderMs = Date.now() - t3;
      noCache = noCache || out.degraded;
      log.info(`[yakuru] ${ts()} 接縫譯圖 ${tag()} blocks=${items.length} durationMs=${timing.renderMs}${out.degraded ? ' degraded=true' : ''}${Object.entries(out.stats).map(([k, v]) => ` ${k}=${v}`).join('')}`);
      const unread = blocks.filter((b) => (b.skip === 'edge' || b.skip === 'unread') && crossesSeam(b, canvas.seam)).length;
      join = out.drawnIds.size
        ? { joined: true, patches: out.patches, originals: out.originals, left: failed + kept + items.length - out.drawnIds.size + unread, drawn: out.drawnIds.size }
        : { joined: false, why: 'undrawn' };
    }
    if (!noCache) await save(keys.result, join);
    check();
    finish(join, { cached: Boolean(cachedText), retried });
  } catch (err) {
    const pub = hooks.publicError(signal.aborted ? stopped() : err, log);
    if (UNAVAILABLE.has(pub.code)) {
      finish({ joined: false, why: 'unavailable' }, { detail: ` code=${pub.code}${pub.detail ? ` detail=${pub.detail}` : ''}` });
      return;
    }
    if (pub.code !== 'CANCELLED' && !entry.settled) {
      log.info(`[yakuru] ${ts()} 圖片接縫 ${tag()} stage=${entry.stage} durationMs=${Date.now() - t0} result=${pub.code}${pub.detail ? ` detail=${pub.detail}` : ''} src=${d.src}`);
      if (pub.code !== 'SHUTTING_DOWN' && !hooks.isRecorded(pub)) record({ retried: Boolean(pub.retried), ok: false, error: hooks.errorInfo(pub) });
    }
    settleEntry(state.joins, entry, false, pub);
  }
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function copyJoinResult({ join, sides }, needBase) {
  if (!join.joined) return { joined: false, why: join.why };
  const pieces = (of) => bothSides((s) => (of[s]
    ? { box: of[s].box.slice(), base64: of[s].base64, mediaType: 'image/png', width: sides[s].header.width, height: sides[s].header.height } : null));
  const out = { joined: true, left: join.left, patches: pieces(join.patches), originals: pieces(join.originals) };
  const wanted = needBase.filter((s) => sides[s].byUrl);
  if (wanted.length) out.bases = Object.fromEntries(wanted.map((s) => [s, { mediaType: sides[s].header.mediaType, base64: sides[s].buffer.toString('base64') }]));
  return out;
}

function abortJoin(entry) {
  entry.ctl.abort();
  if (entry.wait) entry.wait.cancel(codeError('CANCELLED'));
  if (entry.job) entry.job.cancel();
}

function translateJoin(ctx) {
  const { req, state, local, log, hooks, model, thinking } = ctx;
  const sources = bothSides((side) => {
    const { url, content, mediaType, font } = req.join[side];
    return { url, mediaType, font, buffer: content || null, key: content ? hooks.contentKeyOf(content) : hooks.urlKeyOf(url, req.pageOrigin), hash: hooks.sha256 };
  });
  const both = SIDES.map((s) => sources[s]);
  const host = [...new Set(both.map((s) => (s.url ? hooks.hostOf(s.url) : '-')))].join('+');
  const src = [...new Set(both.map((s) => (s.url ? 'url' : 'content')))].join('+');
  const { needBase } = req;
  const key = [...both.flatMap((s) => [s.key, s.font === undefined ? '' : s.font]), model, req.targetLang, thinking ? 1 : 0, local.translator].join('|');
  let waiter = null;
  const waited = new Promise((resolve, reject) => { waiter = { resolve, reject }; });
  let entry = state.joins.get(key);
  if (entry) {
    entry.waiters.add(waiter);
    log.info(`[yakuru] ${ts()} 圖片接縫共用進行中工作 task=image urlHost=${host} stage=${entry.stage} waiters=${entry.waiters.size}`);
  } else {
    if (state.joins.size >= MAX_ACTIVE_JOINS) {
      log.info(`[yakuru] ${ts()} 圖片接縫未執行 task=image urlHost=${host} result=JOIN_BUSY`);
      throw hooks.publicError({ code: 'JOIN_BUSY' });
    }
    entry = { key, stage: 'start', settled: false, waiters: new Set([waiter]), ctl: new AbortController(), wait: null, job: null, desc: { host, bytes: '-', dims: '-', src } };
    state.joins.set(key, entry);
    runJoinJob(entry, { ...ctx, sources, req: { targetLang: req.targetLang, pageOrigin: req.pageOrigin } })
      .catch(() => settleEntry(state.joins, entry, false, hooks.publicError({ code: 'INTERNAL_ERROR' })));
  }
  const mine = entry;
  let finished = false;
  const promise = (async () => {
    try {
      const v = await waited;
      return { result: copyJoinResult(v, needBase), cached: v.cached, retried: v.retried, durationMs: v.durationMs };
    } finally {
      finished = true;
    }
  })();
  const cancel = () => {
    if (finished || mine.settled || !mine.waiters.delete(waiter)) return false;
    const last = mine.waiters.size === 0;
    log.info(`[yakuru] ${ts()} 圖片接縫取消 task=image urlHost=${host} stage=${mine.stage} last=${last}`);
    if (last) {
      abortJoin(mine);
      settleEntry(state.joins, mine, false, null);
    }
    waiter.reject(hooks.publicError({ code: 'CANCELLED' }));
    return true;
  };
  return { promise, cancel, promote: () => false };
}

module.exports = {
  JOIN_VERSION,
  MAX_ACTIVE_JOINS,
  RECENT_TTL_MS,
  RECENT_MAX_BYTES,
  createRecentBytes,
  validateJoinRequest,
  checkJoinAnalyze,
  checkJoinRender,
  joinCacheKeys,
  translateJoin,
};
