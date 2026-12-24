'use strict';
/*
 選 Claude、沒裝「漫畫本機翻譯」元件時的漫畫流程：本機找對話框 → Claude 讀標了編號的圖 → 照框貼字（plans/yakuru-manga-two-stage.md「流程」；分流見 plans/yakuru-image-one-pipeline.md 第 1 節）。計畫沒寫到的規則：
 - runMangaRoute 回 true＝已結算；回 false＝這次走一段式（不是漫畫、一句台詞都沒有、偵測或畫法失敗、沒有 Python）。
 - 先查這條自己的譯圖快取，再查「不是漫畫」的紀錄；一段式的譯圖快取由 image.js 在回 false 之後才查，漫畫頁以前被當成一般圖片畫壞的那份才不會再拿出來。
 - 元件維護中、又還不知道是不是漫畫 → COMPONENT_MAINTENANCE，不拿一段式的快取（可能就是畫壞的那份）；記過「不是漫畫」的照樣給。
 - 偵測或畫法失敗過的圖記在 state.mangaFailed（只在記憶體），這個行程不再重試；沒有直譯器、缺套件（ENV_FAILURE）不記，裝好就能再試。
 - 丟筆、漏編號＝部分結果，文字與譯圖快取都不寫；框外還有台詞（unboxed）、框和字對不上（cut）、排版放不下（missed）重試也一樣，所以照寫，回應標 partial。
 - 一句台詞都沒有不寫路線紀錄（和目標語言有關），靠文字快取記住。
 */

const imageManga = require('./image-manga');
const { LANG_NAMES, ts, formatUsage, settleEntry } = require('./subtitles');

const NO_FALLBACK = new Set(['CANCELLED', 'SHUTTING_DOWN', 'COMPONENT_MAINTENANCE']);
const ENV_FAILURE = 'IMAGE_RENDER_UNAVAILABLE';

async function readCachedMangaRender(kit, cache, key, log) {
  const base = await kit.readCachedResult(cache, key, log, true);
  if (!base || base.blocks.length === 0) return null;
  const okCount = (v, max) => v === undefined || (Number.isInteger(v) && v >= 0 && v <= max);
  const u = base.raw.unboxed;
  const c = base.raw.cut;
  if (!okCount(u, imageManga.MAX_UNBOXED) || !okCount(c, imageManga.MAX_REGIONS)) return null;
  const out = kit.renderedFrom(base);
  if (out && u > 0) out.unboxed = u;
  if (out && c > 0) out.cut = c;
  return out;
}

async function readCachedRoute(kit, cache, key, log) {
  const data = await kit.readCacheData(cache, key, log);
  return Boolean(data && data.manga === false && Object.keys(data).length === 1);
}

async function readCachedMangaText(kit, cache, key, { width, height }, log) {
  const data = await kit.readCacheData(cache, key, log);
  if (!data || data.route !== 'manga' || data.width !== width || data.height !== height || !Array.isArray(data.items)) return null;
  try {
    const regions = imageManga.validateRegions(data.regions, { width, height });
    const out = imageManga.decodeMangaOutput({ items: data.items, unboxed: data.unboxed }, regions);
    if (out.dropped > 0 || out.missing > 0) return null;
    return { regions, items: out.items, unboxed: out.unboxed };
  } catch {
    return null;
  }
}

async function runMangaRoute(entry, ctx, { buffer, header, keyArgs, t0, downloadMs, line, settleCached, kit }) {
  const { state, cache, log, renderer, model } = ctx;
  const d = entry.desc;
  const mKeys = { ...keyArgs, detector: imageManga.DETECT_VERSION };
  const renderKey = imageManga.mangaRenderCacheKey(mKeys);
  const oneStage = (reason, extra = '') => {
    delete d.route;
    log.info(`[yakuru] ${ts()} 圖片翻譯路線 task=${kit.task} model=${model} urlHost=${d.host} dims=${d.dims} route=one-stage reason=${reason}${extra}`);
    entry.stage = 'start';
    entry.claudeRec = null;
    return entry.settled;
  };

  const hit = await readCachedMangaRender(kit, cache, renderKey, log);
  if (entry.settled) return true;
  if (hit) { d.route = 'manga'; settleCached(hit); return true; }

  const routeKey = imageManga.mangaRouteCacheKey(mKeys);
  const notManga = await readCachedRoute(kit, cache, routeKey, log);
  if (entry.settled) return true;
  if (notManga) return oneStage('route-cached');

  const failKey = `${keyArgs.imageHash}|${imageManga.DETECT_VERSION}`;
  const failed = state.mangaFailed.get(failKey);
  if (failed) return oneStage(`${failed}-before`);

  let rec = state.claude.get(renderKey);
  if (!rec) {
    if (ctx.maintenance && ctx.maintenance()) throw Object.assign(new Error('maintenance'), { code: 'COMPONENT_MAINTENANCE' });
    if (!renderer.available()) return oneStage('no-interpreter');
    const textKey = imageManga.mangaCacheKey(mKeys);
    const cachedText = await readCachedMangaText(kit, cache, textKey, header, log);
    if (entry.settled) return true;
    rec = state.claude.get(renderKey);
    if (!rec && state.mangaFailed.has(failKey)) return oneStage(`${state.mangaFailed.get(failKey)}-before`);
    if (!rec) rec = startManga({ ...ctx, renderKey, textKey, routeKey, failKey, cachedText, buffer, header, desc: { ...d, route: 'manga' } }, kit);
  }
  rec.count += 1;
  entry.stage = 'wait-claude';
  entry.claudeRec = rec;
  d.route = 'manga';
  const value = await rec.promise;
  if (entry.settled) return true;
  if (value.fallback) return oneStage(value.fallback, `${value.why ? ` why=${value.why}` : ''}${value.detail ? ` detail=${value.detail}` : ''}`);
  d.blocks = value.result.blocks.length;
  const tm = value.timing || {};
  const stages = `downloadMs=${downloadMs} detectMs=${tm.detectMs || 0} queueMs=${tm.queueMs || 0} claudeMs=${tm.claudeMs || 0} renderMs=${tm.renderMs || 0} `;
  const missed = value.result.missed > 0 ? value.result.missed : 0;
  const unboxed = value.result.unboxed > 0 ? value.result.unboxed : 0;
  const cut = value.result.cut > 0 ? value.result.cut : 0;
  const part = value.result.partial || missed || unboxed || cut
    ? `partial=true ${missed ? `missed=${missed} ` : ''}${unboxed ? `unboxed=${unboxed} ` : ''}${cut ? `cut=${cut} ` : ''}` : '';
  log.info(`[yakuru] ${ts()} 圖片翻譯 ${line('ok', `cached=${value.cached} durationMs=${Date.now() - t0} retried=${value.retried} regions=${value.regions} ${stages}${part}`)}`);
  settleEntry(state.jobs, entry, true, value);
  return true;
}

function startManga(ctx, kit) {
  const {
    req, model, cache, history, log, claudeOptions, state, mangaParts,
    renderKey, textKey, routeKey, failKey, cachedText, header, desc,
  } = ctx;
  let { buffer } = ctx;
  const { width, height, mediaType } = header;
  const rec = { key: renderKey, count: 0, phase: cachedText ? 'wait-render' : 'wait-detect', job: null, ctl: new AbortController(), renderWait: null, promise: null };
  const stopped = () => Object.assign(new Error('stopped'), { code: state.closed ? 'SHUTTING_DOWN' : 'CANCELLED' });
  const timing = { detectMs: 0, queueMs: 0, claudeMs: 0, renderMs: 0 };
  const tag = `task=${kit.task} route=manga model=${model} urlHost=${desc.host} dims=${desc.dims}`;

  let detectFailCode = null;
  const detectStep = async () => {
    rec.phase = 'wait-detect';
    rec.renderWait = state.render.acquire();
    let release;
    try { release = await rec.renderWait.promise; } finally { rec.renderWait = null; }
    const start = Date.now();
    try {
      if (rec.ctl.signal.aborted) throw stopped();
      rec.phase = 'detecting';
      const det = await mangaParts.detector.detect({
        buffer, mediaType, width, height, signal: rec.ctl.signal, track: claudeOptions.track,
        ...(ctx.maintenance ? { blocked: ctx.maintenance } : {}),
      });
      timing.detectMs = Date.now() - start;
      const count = det.manga ? ` regions=${det.regions.length}` : '';
      log.info(`[yakuru] ${ts()} 漫畫偵測 ${tag} durationMs=${timing.detectMs} result=${det.manga ? 'manga' : 'not-manga'}${det.why ? ` why=${det.why}` : ''}${count}${det.ms !== null && det.ms !== undefined ? ` detectorMs=${det.ms}` : ''}`);
      return det;
    } catch (err) {
      timing.detectMs = Date.now() - start;
      if (rec.ctl.signal.aborted) throw stopped();
      if (err && err.code === 'COMPONENT_MAINTENANCE') throw err;
      detectFailCode = err && err.code;
      const reason = err && typeof err.reason === 'string' ? err.reason : ((err && err.code) || 'ERROR');
      log.info(`[yakuru] ${ts()} 漫畫偵測 ${tag} durationMs=${timing.detectMs} result=failed detail=${/^[\w=:.-]{1,40}$/.test(reason) ? reason : 'ERROR'}`);
      return null;
    } finally {
      release();
    }
  };

  const claudeJob = (det) => kit.enqueueClaude(ctx, rec, {
    desc, timing, stopped,
    prompt: imageManga.buildMangaPrompt({ width, height, targetLang: req.targetLang, langName: LANG_NAMES[req.targetLang], count: det.regions.length }),
    systemPrompt: imageManga.loadMangaSystemPrompt(),
    image: () => ({ mediaType: det.marked.mediaType, base64: det.marked.base64 }),
    validate: (data) => { imageManga.decodeMangaOutput(data, det.regions); },
    finish: async (res, start) => {
      let out;
      try { out = imageManga.decodeMangaOutput(res.data, det.regions); } catch {
        throw Object.assign(new Error('輸出不符合格式'), { code: 'SCHEMA_MISMATCH', retried: res.retried });
      }
      const partial = out.dropped > 0 || out.missing > 0;
      const says = out.items.filter((it) => it.cat === 'say').length;
      if (!partial) {
        const data = {
          route: 'manga', width, height, regions: det.regions,
          items: out.items.map((it) => [it.id, it.src, it.dst, it.cat]), unboxed: out.unboxed,
        };
        try {
          await cache.set(textKey, { task: kit.task, model, promptVersion: imageManga.MANGA_PROMPT_VERSION, data });
        } catch (e) {
          log.warn(`[yakuru] ${ts()} 警告：寫入圖片翻譯快取失敗（${(e && e.code) || (e && e.name) || 'ERROR'}）`);
        }
      }
      const durationMs = Date.now() - start;
      timing.claudeMs = durationMs;
      const cuts = out.items.filter((it) => it.cat === 'cut').length;
      const counts = ` items=${out.items.length} say=${says}${partial || out.unboxed > 0 || cuts > 0 ? ` dropped=${out.dropped} missing=${out.missing} unboxed=${out.unboxed} cut=${cuts}` : ''}`;
      log.info(`[yakuru] ${ts()} 翻譯結束 ${tag} bytes=${desc.bytes}${counts} durationMs=${durationMs} result=ok retried=${res.retried}${formatUsage(res.rawEnvelope)}`);
      return { items: out.items, partial, unboxed: out.unboxed, retried: res.retried };
    },
  });

  const rememberOneStage = async () => {
    try {
      await cache.set(routeKey, { task: imageManga.ROUTE_TASK, model: imageManga.ROUTE_MODEL, promptVersion: imageManga.ROUTE_PROMPT_VERSION, data: { manga: false } });
    } catch (e) {
      log.warn(`[yakuru] ${ts()} 警告：寫入圖片翻譯快取失敗（${(e && e.code) || (e && e.name) || 'ERROR'}）`);
    }
  };

  rec.promise = (async () => {
    const start = Date.now();
    let regions;
    let items;
    let partial = false;
    let unboxed = 0;
    let retried = false;
    let claudeRan = false;
    if (cachedText) {
      ({ regions, items, unboxed } = cachedText);
    } else {
      const det = await detectStep();
      if (rec.ctl.signal.aborted) throw stopped();
      if (!det) {
        buffer = null;
        if (detectFailCode !== ENV_FAILURE) state.mangaFailed.add(failKey, 'detect-failed');
        return { fallback: 'detect-failed' };
      }
      if (!det.manga) {
        buffer = null;
        await rememberOneStage();
        return { fallback: 'not-manga', why: det.why };
      }
      ({ regions } = det);
      rec.phase = 'wait-claude';
      rec.job = claudeJob(det);
      const v = await rec.job.promise;
      ({ items, partial, unboxed, retried } = v);
      claudeRan = true;
    }
    if (rec.ctl.signal.aborted) throw stopped();
    if (!items.some((it) => it.cat === 'say')) {
      buffer = null;
      return { fallback: cachedText ? 'no-say-cached' : 'no-say' };
    }
    const blocks = imageManga.mangaBlocks(items, regions);
    const draw = items.filter((it) => it.cat === 'say').map((it) => ({ id: it.id, dst: it.dst }));
    let rendered = null;
    let missed = 0;
    if (draw.length) {
      let out;
      try {
        out = await kit.renderStage(ctx, rec, {
          desc, timing, stopped, count: draw.length, pipe: { start, claudeRan, retried },
          run: (signal) => mangaParts.renderer.render({
            buffer, mediaType, width, height, items: draw, targetLang: req.targetLang, signal, track: claudeOptions.track,
            ...(ctx.maintenance ? { blocked: ctx.maintenance } : {}),
          }),
          statsText: (s) => Object.entries(s).map(([k, v]) => ` ${k}=${v}`).join(''),
          soft: (pub) => !NO_FALLBACK.has(pub.code),
        });
      } catch (err) {
        if (rec.ctl.signal.aborted || !err || NO_FALLBACK.has(err.code)) throw err;
        buffer = null;
        if (err.code !== ENV_FAILURE) state.mangaFailed.add(failKey, 'render-failed');
        return { fallback: 'render-failed', detail: err.detail && /^[\w=:.-]{1,40}$/.test(err.detail) ? err.detail : err.code };
      }
      rendered = { mediaType: out.mediaType, base64: out.base64 };
      const s = out.stats || {};
      if (Number.isInteger(s.missed) && s.missed > 0) missed = s.missed;
      if ((Number.isInteger(s.unmatched) && s.unmatched > 0) || (Number.isInteger(s.regions) && s.regions !== regions.length)) partial = true;
    }
    buffer = null;
    const result = { width, height, blocks, keep: [], rendered };
    if (missed > 0) result.missed = missed;
    if (unboxed > 0) result.unboxed = unboxed;
    const cut = items.filter((it) => it.cat === 'cut').length;
    if (cut > 0) result.cut = cut;
    if (partial) {
      result.partial = true;
    } else {
      try {
        await cache.set(renderKey, { task: kit.task, model, promptVersion: imageManga.MANGA_PROMPT_VERSION, data: result });
      } catch (e) {
        log.warn(`[yakuru] ${ts()} 警告：寫入譯圖快取失敗（${(e && e.code) || (e && e.name) || 'ERROR'}）`);
      }
    }
    const durationMs = Date.now() - start;
    history.add({ task: kit.task, model, count: blocks.length, route: 'manga', durationMs, cached: !claudeRan, retried, ok: true });
    return { result, regions: regions.length, cached: !claudeRan, retried, durationMs, timing: { ...timing } };
  })();
  return kit.registerRec(state, rec);
}

module.exports = { runMangaRoute };
