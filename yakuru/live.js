'use strict';
// - 目標繁中（plans/yakuru-live-hant-retry.md）：會話目標是 zh-TW 時（直播與一般影片都是）送音訊多帶 { hant: true }，worker 對「語言 zh 而且含簡體專用字」的段以 zh＋提示詞重轉一次。
// - 辨識引擎（plans/imt-lite-live-haas.md）：live.asrEngine＝whisper（預設）｜haas（使用者自己執行的 speech.cpp，只有日文）。
// - 翻譯引擎（快速模式，plans/imt-lite-live-fast.md 修訂 1）：會話建立時讀 live.engine 並固定在會話上。
//   Claude Code 沒裝／沒登入（plans/yakuru-claude-onboarding.md）：server.js 在會話開始時判斷，start(body, ctx) 的 ctx.engine＝'plamo' 時這次會話改用 PLaMo。
// - Google 翻譯引擎（live.engine＝'google'，plans/yakuru-google-all-tasks.md 3.5）：使用者自己選的才用（Claude 不能用時的備援不會換成 Google）。
// - 每一句的實際引擎（plans/yakuru-engine-hint.md H1）：真的翻出來的項目（不是略過、不是失敗、不是退回原文）在內部記下這句實際用的引擎
// - 暫定字幕（plans/imt-lite-live-interim.md 包 4、修訂 2）：會話開始時 /start 帶 interim:true（腳本宣告支援）而且 live.interim 開著才啟用。
//     快速模式的定稿項目另帶 reused（沿用了暫定的譯文，plans/imt-lite-plamo-quality.md 第 2 樣）與 plamoMs——只有明確帶 metrics:true 的會話才有。
// - YouTube 一般影片（plans/imt-lite-vod-speech.md 包 3、修訂 1）：/start 帶 mode:'vod' 的會話（s.mode；不帶或 'live'＝直播，其他值 400）。

const crypto = require('node:crypto');
const fs = require('node:fs');
const { EventEmitter } = require('node:events');

const { HttpError } = require('./security');
const { TARGET_LANGS } = require('./config');
const { resolvePythonPath } = require('./live-whisper');
const { PLAMO_TARGETS, plamoAvailability } = require('./live-plamo');
const { isFillerOnly } = require('./plamo-check');
const { translatePlain, sameLanguage } = require('./google-text');

function missingPlamo() {
  return {
    events: new EventEmitter(),
    getStatus: () => ({ state: 'error', errorCode: 'PLAMO_MISSING' }),
    ensureStarted: () => ({ state: 'error', errorCode: 'PLAMO_MISSING' }),
    stop: () => {},
    reset: () => {},
    translate: () => Promise.reject(Object.assign(new Error('PLAMO_MISSING'), { code: 'PLAMO_MISSING' })),
    close: async () => {},
    availability: (cfg) => plamoAvailability(cfg),
  };
}

const SAMPLE_RATE = 16000;
const MIN_CHUNK_BYTES = 320;
const MAX_CHUNK_BYTES = 2 * SAMPLE_RATE * 2;
const MAX_CHUNK_B64 = Math.ceil(MAX_CHUNK_BYTES / 3) * 4;
const SESSION_ID_RE = /^[0-9a-f]{32}$/;
const B64_RE = /^[A-Za-z0-9+/]*={0,2}$/;
const MAX_SEQ = 2 ** 31 - 1;
const LANGUAGE_LOCK_ENABLED = false;
const LANG_CONFIDENCE = 0.7;
const LANG_PROBE_EVERY = 5;
const LANG_PROBE_FAILS = 3;
const OFFLANG_MAX_MS = 2000;
const OFFLANG_WINDOW = 6;
const OFFLANG_MIN_SAME = 4;
const OFFLANG_RUN = 3;
const LIVE_LANGUAGES = Object.freeze(['zh', 'yue', 'ja', 'en', 'ko']);
const MAX_LANGUAGES = 3;
const MAX_UTT_MAP = 64;

const DEFAULT_LIMITS = Object.freeze({
  ttlMs: 30000,
  sweepMs: 5000,
  tombstoneMs: 120000,
  maxItems: 16,
  maxPollWaitMs: 1500,
  claudeBacklog: 4,
  languageLock: LANGUAGE_LOCK_ENABLED,
  dropOffLang: true,
  releaseWaitMs: 5000,
  // Google 引擎（見檔頭）：批與批之間的最小間隔、一批的期限。間隔來源：動手前量測（plans/yakuru-google-all-tasks.md「步驟 0 量測結果」）
  googleMinGapMs: 500,
  googleTimeoutMs: 8000,
});
const GOOGLE_FAIL_LIMIT = 3;

const ERRORS = Object.freeze({
  FEATURE_DISABLED: [403, '直播字幕已在設定裡關閉'],
  SESSION_NOT_FOUND: [404, '找不到這個直播字幕會話（可能已停止、過期，或伺服器重新啟動過）'],
  SESSION_REPLACED: [409, '直播字幕已在別的分頁開始，這個分頁的會話已結束'],
  SHUTTING_DOWN: [503, '伺服器正在關閉，不再接受翻譯'],
  PAYLOAD_TOO_LARGE: [413, `音訊塊超過 ${MAX_CHUNK_BYTES / (SAMPLE_RATE * 2)} 秒上限`],
  COMPONENT_MAINTENANCE: [503, '正在安裝或移除元件，請稍後再試'],
});
const httpError = (code) => new HttpError(ERRORS[code][0], code, ERRORS[code][1]);
const invalid = (message) => new HttpError(400, 'INVALID_REQUEST', message);
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const ts = () => new Date().toISOString();
const defaultLog = { info: (...a) => console.log(...a), warn: (...a) => console.warn(...a) };

function validateSessionId(body) {
  if (!isPlainObject(body)) throw invalid('請求內容必須是 JSON 物件');
  if (typeof body.sessionId !== 'string' || !SESSION_ID_RE.test(body.sessionId)) throw invalid('sessionId 不是合法的會話編號');
  return body.sessionId;
}

function validateStartBody(body, cfg) {
  if (body === undefined) body = {};
  if (!isPlainObject(body)) throw invalid('請求內容必須是 JSON 物件');
  const lang = body.targetLang === undefined || body.targetLang === null ? cfg.general.targetLang : body.targetLang;
  if (!TARGET_LANGS.includes(lang)) throw invalid(`targetLang 必須是下列其中之一：${TARGET_LANGS.join('、')}`);
  for (const k of ['interim', 'metrics']) {
    if (body[k] !== undefined && typeof body[k] !== 'boolean') throw invalid(`${k} 必須是布林值`);
  }
  if (body.mode !== undefined && body.mode !== 'live' && body.mode !== 'vod') throw invalid('mode 必須是 live 或 vod');
  return { targetLang: lang, interim: body.interim === true, metrics: body.metrics === true, mode: body.mode === 'vod' ? 'vod' : 'live' };
}

function optionalIndex(body, k) {
  if (body[k] === undefined) return undefined;
  if (!Number.isInteger(body[k]) || body[k] < 0 || body[k] > MAX_SEQ) throw invalid(`${k} 必須是非負整數`);
  return body[k];
}

function validateLanguages(v) {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > MAX_LANGUAGES || v.some((l) => !LIVE_LANGUAGES.includes(l))) {
    throw new HttpError(400, 'INVALID_LANGUAGES', `languages 必須是最多 ${MAX_LANGUAGES} 個語言代碼的陣列（${LIVE_LANGUAGES.join('、')}）`);
  }
  return [...new Set(v)];
}

function validateChunkBody(body) {
  const sessionId = validateSessionId(body);
  if (!Number.isInteger(body.seq) || body.seq < 0 || body.seq > MAX_SEQ) throw invalid('seq 必須是非負整數');
  if (body.sampleRate !== SAMPLE_RATE) throw invalid(`sampleRate 必須是 ${SAMPLE_RATE}`);
  const b64 = body.pcmBase64;
  if (typeof b64 !== 'string' || b64 === '') throw invalid('pcmBase64 必須是非空字串');
  if (b64.length > MAX_CHUNK_B64) throw httpError('PAYLOAD_TOO_LARGE');
  if (b64.length % 4 !== 0 || !B64_RE.test(b64)) throw invalid('pcmBase64 不是合法的 base64');
  const pcm = Buffer.from(b64, 'base64');
  if (pcm.length > MAX_CHUNK_BYTES) throw httpError('PAYLOAD_TOO_LARGE');
  if (pcm.length % 2 !== 0) throw invalid('pcmBase64 的位元組數必須是偶數（16-bit PCM）');
  if (pcm.length < MIN_CHUNK_BYTES) throw invalid(`音訊塊太短（至少 ${MIN_CHUNK_BYTES} 位元組）`);
  return { sessionId, seq: body.seq, pcm, languages: validateLanguages(body.languages), seg: optionalIndex(body, 'seg') };
}

function validatePollBody(body, maxWait) {
  const sessionId = validateSessionId(body);
  let after = 0;
  if (body.after !== undefined) {
    if (!Number.isInteger(body.after) || body.after < 0 || body.after > Number.MAX_SAFE_INTEGER) throw invalid('after 必須是非負整數');
    after = body.after;
  }
  let waitMs = 0;
  if (body.waitMs !== undefined) {
    if (!Number.isInteger(body.waitMs) || body.waitMs < 0 || body.waitMs > maxWait) throw invalid(`waitMs 必須是 0 到 ${maxWait} 之間的整數`);
    waitMs = body.waitMs;
  }
  let interimRev = 0;
  if (body.interimRev !== undefined) {
    if (!Number.isInteger(body.interimRev) || body.interimRev < 0 || body.interimRev > Number.MAX_SAFE_INTEGER) throw invalid('interimRev 必須是非負整數');
    interimRev = body.interimRev;
  }
  return { sessionId, after, waitMs, interimRev, flushSeg: optionalIndex(body, 'flushSeg') };
}

const posBefore = (a, b) => a.seq < b.seq || (a.seq === b.seq && a.ms < b.ms);

const NO_HOST = Object.freeze({ hold() {}, release() {} });
function createLiveService({ store, log = defaultLog, ensureIsolation, whisper, translator, plamo = missingPlamo(), plamoHost = NO_HOST, google = null, limits = {}, maintenance }) {
  const L = { ...DEFAULT_LIMITS, ...limits };
  let active = null;
  const tombstones = new Map();
  let sessionCounter = 0;
  let sweepTimer = null;
  let closing = false;
  const stats = { sessions: 0, sentences: 0, dropped: 0 };
  const engines = new WeakMap();

  const info = (msg) => log.info(`[yakuru] ${ts()} 直播字幕 task=live ${msg}`);

  function wake(s) {
    if (!s) return;
    for (const w of [...s.waiters]) w();
  }

  const releasers = {
    whisper: { timer: null, endsAt: 0, wanted: (s) => Boolean(s), stop: (why) => whisper.stop(why), state: () => whisper.getStatus().state },
  };
  function releaseDelayMs() {
    const sec = store.get().live.releaseAfterSec;
    return Number.isInteger(sec) && sec >= 0 ? sec * 1000 : 300000;
  }
  function reconcile() {
    const s = active && active.valid ? active : null;
    for (const [name, r] of Object.entries(releasers)) {
      if (r.wanted(s)) {
        if (r.timer) { clearTimeout(r.timer); r.timer = null; info(`event=release-cancel target=${name}`); }
        continue;
      }
      if (r.timer || r.state() === 'stopped') continue;
      const ms = releaseDelayMs();
      const fire = () => {
        r.timer = null;
        if (r.wanted(active && active.valid ? active : null) || r.state() === 'stopped') return;
        info(`event=release target=${name} afterMs=${ms}`);
        r.stop('release');
      };
      if (ms === 0) { fire(); continue; }
      info(`event=release-armed target=${name} afterMs=${ms}`);
      r.endsAt = Date.now() + ms;
      r.timer = setTimeout(fire, ms);
      if (r.timer.unref) r.timer.unref();
    }
  }
  function clearReleaseTimers() {
    for (const r of Object.values(releasers)) { clearTimeout(r.timer); r.timer = null; }
  }

  const whisperAlive = () => (typeof whisper.aliveCount === 'function' ? whisper.aliveCount() : 0);
  function whisperStatus() {
    const w = whisper.getStatus();
    const r = releasers.whisper;
    const inUse = Boolean(active && active.valid);
    const base = { releaseInMs: null, inUse, errorCode: null };
    if (w.state === 'stopped') return { ...base, state: whisperAlive() > 0 ? 'stopping' : 'stopped' };
    if (w.state === 'error') return { ...base, state: 'error', errorCode: w.errorCode || null };
    if (!inUse && r.timer) return { ...base, state: 'releasing', releaseInMs: Math.max(0, r.endsAt - Date.now()) };
    if (w.state === 'loading') return { ...base, state: 'loading' };
    return { ...base, state: 'loaded' };
  }

  function releaseWhisperNow() {
    if (closing) return { ok: false, code: 'SHUTTING_DOWN' };
    if (active && active.valid) return { ok: false, code: 'WHISPER_IN_USE' };
    const r = releasers.whisper;
    const st = r.state();
    if (st !== 'ready' && st !== 'loading') return { ok: false, code: 'WHISPER_NOT_LOADED' };
    clearTimeout(r.timer);
    r.timer = null;
    info('event=release target=whisper reason=manual');
    r.stop('manual');
    return { ok: true };
  }
  async function waitWhisperExited(ms = L.releaseWaitMs) {
    const end = Date.now() + ms;
    while (whisperAlive() > 0 && Date.now() < end) await new Promise((res) => setTimeout(res, 25));
    return whisperAlive() === 0;
  }

  function publicState(s) {
    const w = whisper.getStatus();
    let state;
    let errorCode = null;
    let noInstance = false;
    if (s.errorCode) { state = 'error'; errorCode = s.errorCode; }
    else if (s.iso === 'pending') state = 'isolation-check';
    else if (s.iso === 'failed') { state = 'error'; errorCode = s.isoCode; }
    else if (s.engine === 'plamo') {
      const p = plamo.getStatus();
      if (!['ready', 'loading', 'stopped'].includes(w.state)) { state = 'error'; errorCode = w.errorCode || 'WHISPER_UNAVAILABLE'; noInstance = w.noInstance === true; }
      else if (p.state === 'error') { state = 'error'; errorCode = p.errorCode || 'PLAMO_LOAD_FAILED'; noInstance = p.noInstance === true; }
      else if (w.state === 'ready' && p.state === 'ready') state = 'ready';
      else if (w.state === 'stopped' || p.state === 'stopped') state = 'standby';
      else state = 'loading';
    }
    else if (w.state === 'ready') state = 'ready';
    else if (w.state === 'loading') state = 'loading';
    else if (w.state === 'stopped') state = 'standby';
    else { state = 'error'; errorCode = w.errorCode || 'WHISPER_UNAVAILABLE'; noInstance = w.noInstance === true; }
    return noInstance ? { state, errorCode, whisperState: w.state, device: w.device, noInstance: true }
      : { state, errorCode, whisperState: w.state, device: w.device };
  }

  function pushItem(s, item, meta = null, engine = null) {
    s.cursor += 1;
    const it = { id: s.cursor, src: '', dst: '', lang: null, skipped: false, error: null, ...item };
    if (typeof engine === 'string' && engine) engines.set(it, engine);
    if (meta && s.metrics) {
      if (meta.utt) it.uttId = meta.utt;
      for (const k of ['firstSentAt', 'lastSentAt', 'waitedMs']) if (Number.isFinite(meta[k])) it[k] = meta[k];
    }
    s.items.push(it);
    if (s.items.length > L.maxItems) s.items.splice(0, s.items.length - L.maxItems);
    if (meta && meta.utt && s.interim && s.interim.utt <= meta.utt) setInterim(s, null);
    wake(s);
  }

  function setInterim(s, next) {
    if (s.interim === next) return;
    s.interim = next;
    s.interimRev += 1;
    wake(s);
  }
  function cancelInterimTranslation(s) {
    if (!s.interimCtl) return;
    const c = s.interimCtl;
    s.interimCtl = null;
    c.abort('CANCELLED');
  }
  function uttOf(s, r) {
    if (!Number.isInteger(r.uttId)) return 0;
    const key = `${r.spawn}:${r.uttId}`;
    let n = s.uttMap.get(key);
    if (n === undefined) {
      n = ++s.uttNext;
      s.uttMap.set(key, n);
      if (s.uttMap.size > MAX_UTT_MAP) s.uttMap.delete(s.uttMap.keys().next().value);
    }
    return n;
  }
  function dropInterimUpTo(s, utt) {
    if (utt && s.interim && s.interim.utt <= utt) setInterim(s, null);
  }
  const interimView = (it, s) => ({
    uttId: it.utt, src: it.src, dst: it.dst, lang: it.lang, audioMs: it.audioMs, whisperMs: it.whisperMs,
    ...(Number.isFinite(it.firstSentAt) ? { firstSentAt: it.firstSentAt } : {}),
    ...(Number.isFinite(it.lastSentAt) ? { lastSentAt: it.lastSentAt } : {}),
    ...(s.mode === 'vod' && Number.isInteger(it.startSeq) ? { startSeq: it.startSeq } : {}),
  });

  const spanItem = (s, span) => (s.mode === 'vod' && span ? { span } : {});
  function settledOf(s) {
    if (!s.workerPos) return null;
    let m = s.workerPos;
    for (const job of [s.curJob, ...s.curBatch, ...s.claudeQueue]) {
      if (!job || !job.span) continue;
      const start = { seq: job.span.startSeq, ms: job.span.startMs };
      if (posBefore(start, m)) m = start;
    }
    return { seq: m.seq, ms: m.ms };
  }

  function translateInterim(s, it) {
    const ctl = new AbortController();
    s.interimCtl = ctl;
    plamo.translateInterim({ text: it.src, targetLang: s.targetLang, srcLang: it.lang, signal: ctl.signal }).then(
      (r) => {
        if (s.interimCtl === ctl) s.interimCtl = null;
        if (!s.valid || s.errorCode || s.interim !== it) return;
        const dst = r && !r.skip && typeof r.dst === 'string' ? r.dst : '';
        info(`event=interim engine=plamo result=ok skipped=${Boolean(r && r.skip)} plamoMs=${(r && r.ms) || 0} dstChars=${dst.length}`);
        if (dst !== it.dst) setInterim(s, { ...it, dst });
      },
      (err) => {
        if (s.interimCtl === ctl) s.interimCtl = null;
        const code = (err && err.code) || 'PLAMO_HTTP_ERROR';
        if (code !== 'CANCELLED' && s.valid) info(`event=interim engine=plamo result=${code}`);
      },
    );
  }

  function invalidate(s, reason, replacing = false) {
    if (!s.valid) return;
    s.valid = false;
    s.claudeQueue.length = 0;
    cancelInterimTranslation(s);
    stopGoogle(s);
    s.interim = null;
    if (active === s) active = null;
    if (reason === 'SESSION_REPLACED') tombstones.set(s.id, Date.now());
    whisper.reset(s.num);
    translator.reset(reason === 'SESSION_REPLACED' ? 'session-replaced' : reason);
    if (s.engine === 'plamo') plamo.reset();
    if (s.plamoHeld) { s.plamoHeld = false; plamoHost.release('live'); }
    info(`event=session-end reason=${reason} engine=${s.engine} sentences=${s.sentences} droppedMs=${s.droppedMs} ageMs=${Date.now() - s.createdAt}${s.interimEnabled ? ` interims=${s.interims}` : ''}`);
    wake(s);
    if (!active) stopSweep();
    if (!replacing && !closing) reconcile();
  }

  function startSweep() {
    if (sweepTimer) return;
    sweepTimer = setInterval(() => {
      const now = Date.now();
      if (active && now - active.lastSeen > L.ttlMs) invalidate(active, 'expired');
      for (const [id, at] of tombstones) if (now - at > L.tombstoneMs) tombstones.delete(id);
      if (!active && tombstones.size === 0) stopSweep();
    }, L.sweepMs);
    if (sweepTimer.unref) sweepTimer.unref();
  }
  function stopSweep() {
    if (sweepTimer && tombstones.size === 0) { clearInterval(sweepTimer); sweepTimer = null; }
  }

  function lookup(sessionId) {
    if (active && active.id === sessionId) return active;
    if (tombstones.has(sessionId)) throw httpError('SESSION_REPLACED');
    throw httpError('SESSION_NOT_FOUND');
  }

  function requireEnabled(sessionId) {
    if (store.get().live.enabled === true) return;
    if (sessionId && active && active.id === sessionId) invalidate(active, 'disabled');
    throw httpError('FEATURE_DISABLED');
  }

  whisper.events.on('result', (r) => {
    const s = active;
    if (!s || !s.valid || s.num !== r.session || s.errorCode) { info('event=whisper-result-stale'); return; }
    const text = String(r.text || '').trim();
    const meta = s.metrics ? {
      utt: uttOf(s, r), waitedMs: Number.isFinite(r.waitedMs) ? r.waitedMs : undefined,
      firstSentAt: Number.isFinite(r.firstSentAt) ? r.firstSentAt : undefined, lastSentAt: Number.isFinite(r.lastSentAt) ? r.lastSentAt : undefined,
    } : null;
    if (s.interimEnabled) {
      cancelInterimTranslation(s);
      if (meta.utt) s.lastFinalUtt = Math.max(s.lastFinalUtt, meta.utt);
    }
    const asr = r.engine === 'haas' ? 'haas' : 'whisper';
    if (s.asr !== asr) { if (s.asr) resetLanguageState(s, 'result'); s.asr = asr; }
    if (asr === 'haas') {
      if (!text) { info(`event=whisper-empty audioMs=${r.audioMs} whisperMs=${r.whisperMs} asr=haas`); if (meta) dropInterimUpTo(s, meta.utt); return; }
    } else {
      updateLanguage(s, r, text);
      if (!text) { s.offRun = null; info(`event=whisper-empty audioMs=${r.audioMs} whisperMs=${r.whisperMs}`); if (meta) dropInterimUpTo(s, meta.utt); return; }
      if (offLang(s, r)) { if (meta) dropInterimUpTo(s, meta.utt); return; }
    }
    s.claudeQueue.push({
      src: text, lang: r.language, audioMs: r.audioMs, whisperMs: r.whisperMs, at: Date.now(),
      detectLang: r.detectedLanguage || null, detectProb: Number.isFinite(r.detectedProbability) ? r.detectedProbability : null, redetected: r.redetected === true,
      ...(asr === 'haas' ? { asr } : {}),
      ...(Number.isFinite(r.waitedMs) ? { waitedMs: r.waitedMs } : {}),
      ...(r.hantRetry ? { hantRetry: r.hantRetry } : {}),
      ...(meta ? { meta } : {}),
      ...spanItem(s, r.span),
    });
    if (meta && s.interim && s.interim.utt === meta.utt && s.interim.src !== text) setInterim(s, { ...s.interim, src: text });
    while (s.claudeQueue.length > L.claudeBacklog) {
      const old = s.claudeQueue.shift();
      stats.dropped += 1;
      info('event=sentence-dropped reason=backlog');
      pushItem(s, { src: old.src, lang: old.lang, error: 'LIVE_DROPPED', audioMs: old.audioMs, ...spanItem(s, old.span) }, old.meta || null);
    }
    pump(s);
  });
  whisper.events.on('interim', (r) => {
    const s = active;
    if (!s || !s.valid || !s.interimEnabled || s.num !== r.session || s.errorCode) return;
    const utt = uttOf(s, r);
    if (!utt || utt <= s.lastFinalUtt) return;
    const text = String(r.text || '').trim();
    const cur = s.interim;
    if (!text || (cur && (cur.utt > utt || (cur.utt === utt && cur.src === text)))) return;
    if (offLangInterim(s, r)) {
      info(`event=interim-offlang lang=${r.language} main=${mainLang(s)} audioMs=${r.audioMs}`);
      return;
    }
    cancelInterimTranslation(s);
    const it = {
      utt, src: text, dst: cur && cur.utt === utt ? cur.dst : '', lang: r.language || null,
      audioMs: Number.isFinite(r.audioMs) ? r.audioMs : 0, whisperMs: Number.isFinite(r.whisperMs) ? r.whisperMs : 0,
      ...(Number.isFinite(r.firstSentAt) ? { firstSentAt: r.firstSentAt } : {}),
      ...(Number.isFinite(r.lastSentAt) ? { lastSentAt: r.lastSentAt } : {}),
      ...(Number.isInteger(r.startSeq) ? { startSeq: r.startSeq } : {}),
    };
    s.interims += 1;
    info(`event=interim engine=${s.engine} audioMs=${it.audioMs} whisperMs=${it.whisperMs} srcChars=${text.length}${r.engine === 'haas' ? ' asr=haas' : ''}${r.hantRetry ? ` hantRetry=${r.hantRetry}` : ''}`);
    setInterim(s, it);
    if (s.engine === 'plamo' && !s.pumping && s.claudeQueue.length === 0 && typeof plamo.translateInterim === 'function') translateInterim(s, it);
  });
  whisper.events.on('item-error', (e) => {
    const s = active;
    if (!s || !s.valid || s.num !== e.session) return;
    info(`event=whisper-error code=${e.code}`);
    pushItem(s, { error: e.code, ...spanItem(s, e.span) }, s.metrics ? { utt: uttOf(s, e) } : null);
  });
  whisper.events.on('settled', (e) => {
    const s = active;
    if (!s || !s.valid || s.mode !== 'vod' || s.num !== e.session || !e.pos) return;
    if (!s.workerPos || posBefore(s.workerPos, e.pos)) s.workerPos = { seq: e.pos.seq, ms: e.pos.ms };
  });
  whisper.events.on('dropped', (d) => {
    const s = active;
    if (!s || !s.valid || s.num !== d.session) return;
    s.droppedMs += d.ms;
  });
  whisper.events.on('state', (st) => {
    const s = active;
    if (s && s.interim && st && st.state !== 'ready') { cancelInterimTranslation(s); setInterim(s, null); }
    if (s && s.valid && s.mode === 'vod' && st && st.state !== 'ready' && s.lastSeq + 1 > s.resetSeq) s.resetSeq = s.lastSeq + 1;
    wake(s);
  });
  if (plamo.events) plamo.events.on('state', () => wake(active));

  function plamoFailed(s, code) {
    if (!s.valid || s.errorCode) return;
    s.errorCode = code;
    s.claudeQueue.length = 0;
    cancelInterimTranslation(s);
    if (s.interim) setInterim(s, null);
    whisper.reset(s.num);
    wake(s);
  }

  function stopGoogle(s) {
    if (s.googleAbort && !s.googleAbort.signal.aborted) s.googleAbort.abort();
    if (s.googleGap) { const g = s.googleGap; s.googleGap = null; clearTimeout(g.timer); g.resolve(); }
  }
  function googleFailed(s, code) {
    if (!s.valid || s.errorCode) return;
    s.errorCode = code;
    s.claudeQueue.length = 0;
    stopGoogle(s);
    if (s.interim) setInterim(s, null);
    whisper.reset(s.num);
    info(`event=google-stop code=${code} fails=${s.googleFails}`);
    wake(s);
  }

  function isolationFailed(s, code = 'ISOLATION_CHECK_FAILED') {
    if (!s.valid || s.errorCode) return;
    s.errorCode = code;
    s.claudeQueue.length = 0;
    cancelInterimTranslation(s);
    if (s.interim) setInterim(s, null);
    whisper.reset(s.num);
    wake(s);
  }

  function warm(s) {
    if (!s.valid || typeof translator.warmup !== 'function') return;
    translator.warmup({ targetLang: s.targetLang, isValid: () => s.valid && !s.errorCode }).then(
      (r) => info(`event=claude-warmup result=ok claudeMs=${(r && r.ms) || 0}`),
      (err) => {
        const code = (err && err.code) || 'CLAUDE_EXIT_ERROR';
        info(`event=claude-warmup result=${code}`);
        if (code === 'ISOLATION_CHECK_FAILED') isolationFailed(s);
        else if (code === 'CLAUDE_NOT_LOGGED_IN' && s.claudeCodes) isolationFailed(s, code);
      },
    );
  }

  function resetLanguageState(s, why) {
    s.lang = { locked: null, recent: [], sinceProbe: 0, probing: false, probeFails: 0 };
    s.longLangs = [];
    s.offRun = null;
    info(`event=asr-switch reason=${why}`);
  }

  function offLang(s, r) {
    if (!L.dropOffLang || !r.language || !Number.isFinite(r.audioMs)) return false;
    if (r.audioMs >= OFFLANG_MAX_MS) {
      s.longLangs.push(r.language);
      if (s.longLangs.length > OFFLANG_WINDOW) s.longLangs.shift();
      s.offRun = null;
      return false;
    }
    const main = mainLang(s);
    if (!main || r.language === main || r.hint || s.languages.includes(r.language)) { s.offRun = null; return false; }
    const run = s.offRun && s.offRun.lang === r.language ? s.offRun.n + 1 : 1;
    s.offRun = { lang: r.language, n: run };
    if (run >= OFFLANG_RUN) {
      s.longLangs.push(r.language);
      if (s.longLangs.length > OFFLANG_WINDOW) s.longLangs.shift();
      info(`event=offlang-switch lang=${r.language} main=${main} run=${run} audioMs=${r.audioMs}`);
      return false;
    }
    info(`event=drop-offlang lang=${r.language} main=${main} audioMs=${r.audioMs}`);
    return true;
  }

  function mainLang(s) {
    return s.longLangs.find((x) => s.longLangs.filter((y) => y === x).length >= OFFLANG_MIN_SAME);
  }

  function offLangInterim(s, r) {
    if (!L.dropOffLang || !r.language || !Number.isFinite(r.audioMs) || r.audioMs >= OFFLANG_MAX_MS) return false;
    if (r.engine === 'haas' || (L.languageLock && s.lang.locked)) return false;
    const main = mainLang(s);
    if (!main || r.language === main || s.languages.includes(r.language)) return false;
    if (s.offRun && s.offRun.lang === r.language && s.offRun.n + 1 >= OFFLANG_RUN) return false;
    return true;
  }

  function updateLanguage(s, r, text) {
    if (!L.languageLock) return;
    const st = s.lang;
    const hint = r.hint || null;
    const confident = Boolean(text) && Boolean(r.language) && Number.isFinite(r.languageProbability)
      && r.languageProbability >= LANG_CONFIDENCE;
    const unlock = (seed) => {
      info(`event=language-unlock lang=${st.locked}`);
      Object.assign(st, { locked: null, recent: seed ? [seed] : [], sinceProbe: 0, probing: false, probeFails: 0 });
    };
    if (!st.locked) {
      if (hint !== null || !confident) return;
      st.recent.push(r.language);
      if (st.recent.length > 2) st.recent.shift();
      if (st.recent.length === 2 && st.recent[0] === st.recent[1]) {
        Object.assign(st, { locked: r.language, sinceProbe: 0, probing: false, probeFails: 0 });
        info(`event=language-lock lang=${st.locked}`);
      }
      return;
    }
    if (hint === st.locked) {
      if (!st.probing) {
        st.sinceProbe += 1;
        if (st.sinceProbe >= LANG_PROBE_EVERY - 1) st.probing = true;
      }
      return;
    }
    if (hint !== null || !st.probing) return;
    if (confident && r.language === st.locked) {
      Object.assign(st, { sinceProbe: 0, probing: false, probeFails: 0 });
      return;
    }
    if (confident) { unlock(r.language); return; }
    st.probeFails += 1;
    if (st.probeFails >= LANG_PROBE_FAILS) unlock(null);
  }

  const langFields = (job) => `lang=${job.lang || '-'} detectLang=${job.detectLang || '-'} detectProb=${job.detectProb === null ? '-' : job.detectProb} redetected=${job.redetected}${job.asr === 'haas' ? ' asr=haas' : ''}${Number.isFinite(job.waitedMs) ? ` waitedMs=${job.waitedMs}` : ''}${job.hantRetry ? ` hantRetry=${job.hantRetry}` : ''}`;

  async function pump(s) {
    if (s.pumping) return;
    if (s.engine === 'plamo') { pumpPlamo(s); return; }
    if (s.engine === 'google') { pumpGoogle(s); return; }
    s.pumping = true;
    try {
      while (s.valid && !s.errorCode && s.claudeQueue.length) {
        const job = s.claudeQueue.shift();
        s.curJob = job;
        let r;
        try {
          r = await translator.translate({ text: job.src, targetLang: s.targetLang, srcLang: job.lang, isValid: () => s.valid && !s.errorCode });
        } catch (err) {
          s.curJob = null;
          if (!s.valid) break;
          let code = (err && err.code) || 'CLAUDE_EXIT_ERROR';
          info(`event=sentence result=${code} audioMs=${job.audioMs} whisperMs=${job.whisperMs} claudeMs=${(err && err.ms) || 0} ${langFields(job)}`);
          if (code === 'CLAUDE_NOT_LOGGED_IN' && !s.claudeCodes) code = 'CLAUDE_EXIT_ERROR';
          if (code === 'ISOLATION_CHECK_FAILED') isolationFailed(s);
          else if (code === 'CLAUDE_NOT_LOGGED_IN') isolationFailed(s, code);
          pushItem(s, { src: job.src, lang: job.lang, error: code, audioMs: job.audioMs, ...spanItem(s, job.span) }, job.meta || null);
          continue;
        }
        s.curJob = null;
        if (!s.valid) break;
        s.sentences += 1;
        stats.sentences += 1;
        const u = r.usage || {};
        const num = (v) => (Number.isFinite(v) ? v : 0);
        info(`event=sentence result=ok skipped=${r.skip} audioMs=${job.audioMs} whisperMs=${job.whisperMs} claudeMs=${r.ms} totalMs=${Date.now() - job.at + job.whisperMs}`
          + ` inputTokens=${num(u.input_tokens)} cacheReadTokens=${num(u.cache_read_input_tokens)} cacheWriteTokens=${num(u.cache_creation_input_tokens)} outputTokens=${num(u.output_tokens)}`
          + ` ${langFields(job)}`);
        pushItem(s, { src: job.src, dst: r.dst, lang: job.lang, skipped: r.skip, ...(r.skip && r.reason === 'target-lang' ? { reason: 'target-lang' } : {}), audioMs: job.audioMs, ...spanItem(s, job.span) }, job.meta || null,
          !r.skip && typeof r.model === 'string' ? r.model : null);
      }
    } finally {
      s.pumping = false;
      s.curJob = null;
    }
  }

  // 量測欄位（plans/imt-lite-plamo-quality.md 包 5）：只有 /start 明確帶 metrics:true 的會話（只有 tools/live-bench.js 會送）才在快速模式的定稿項目多帶 reused 與 plamoMs。
  const benchItem = (s, reused, ms) => (s.bench ? { reused, plamoMs: Number.isFinite(ms) ? ms : 0 } : {});

  async function pumpPlamo(s) {
    s.pumping = true;
    try {
      while (s.valid && !s.errorCode && s.claudeQueue.length) {
        const job = s.claudeQueue.shift();
        s.curJob = job;
        let r;
        try {
          r = await plamo.translate({ text: job.src, targetLang: s.targetLang, srcLang: job.lang, isValid: () => s.valid && !s.errorCode });
        } catch (err) {
          s.curJob = null;
          if (!s.valid) break;
          const code = (err && err.code) || 'PLAMO_HTTP_ERROR';
          if (code === 'CANCELLED') continue;
          info(`event=sentence engine=plamo result=${code} audioMs=${job.audioMs} whisperMs=${job.whisperMs} plamoMs=${(err && err.ms) || 0} retried=${Boolean(err && err.retried)} ${langFields(job)}`);
          if (code === 'PLAMO_CRASHED' || code === 'PLAMO_LANG_UNSUPPORTED' || code === 'PLAMO_MISSING') plamoFailed(s, code);
          pushItem(s, { src: job.src, dst: job.src, lang: job.lang, audioMs: job.audioMs, ...spanItem(s, job.span), ...benchItem(s, false, (err && err.ms) || 0) }, job.meta || null);
          continue;
        }
        s.curJob = null;
        if (!s.valid) break;
        s.sentences += 1;
        stats.sentences += 1;
        info(`event=sentence engine=plamo result=ok skipped=${r.skip} audioMs=${job.audioMs} whisperMs=${job.whisperMs} plamoMs=${r.ms} totalMs=${Date.now() - job.at + job.whisperMs}`
          + ` retried=${r.retried === true}${r.reused === true ? ' reused=1' : ''} glossaryHits=${r.glossaryHits || 0} ${langFields(job)}`);
        pushItem(s, { src: job.src, dst: r.dst, lang: job.lang, skipped: r.skip, ...(r.skip && r.reason === 'target-lang' ? { reason: 'target-lang' } : {}), audioMs: job.audioMs, ...spanItem(s, job.span), ...benchItem(s, r.reused === true, r.ms) }, job.meta || null,
          r.skip ? null : 'plamo');
      }
    } finally {
      s.pumping = false;
      s.curJob = null;
    }
  }

  async function pumpGoogle(s) {
    s.pumping = true;
    const alive = () => s.valid && !s.errorCode;
    try {
      while (alive() && s.claudeQueue.length) {
        const wait = s.googleNextAt - Date.now();
        if (wait > 0) {
          await new Promise((resolve) => {
            const timer = setTimeout(() => { s.googleGap = null; resolve(); }, wait);
            s.googleGap = { timer, resolve };
          });
          if (!alive() || !s.claudeQueue.length) break;
        }
        const batch = s.claudeQueue.splice(0, s.claudeQueue.length);
        const reasons = batch.map((job) => (isFillerOnly(job.src) ? 'noise'
          : sameLanguage(job.lang, s.targetLang) && !(s.targetLang === 'zh-TW' && String(job.lang).toLowerCase() === 'zh') ? 'target-lang' : null));
        const pushSkipped = (job, reason) => {
          info(`event=sentence engine=google result=ok skipped=true reason=${reason} audioMs=${job.audioMs} whisperMs=${job.whisperMs} ${langFields(job)}`);
          pushItem(s, { src: job.src, dst: '', lang: job.lang, skipped: true, reason, audioMs: job.audioMs, ...spanItem(s, job.span) }, job.meta || null);
        };
        const send = batch.filter((job, i) => !reasons[i]);
        if (!send.length) {
          batch.forEach((job, i) => pushSkipped(job, reasons[i]));
          continue;
        }
        s.curBatch = batch;
        const t0 = Date.now();
        const ep = { pa: 0, free: 0, fallbacks: 0 };
        let got = null;
        let err = null;
        try {
          got = await translatePlain(google, send.map((j) => j.src), { targetLang: s.targetLang, signal: s.googleAbort.signal, timeoutMs: L.googleTimeoutMs, urgent: true, stats: ep });
        } catch (e) {
          err = e;
        }
        s.curBatch = [];
        s.googleNextAt = Date.now() + L.googleMinGapMs;
        if (!alive()) break;
        const ms = Date.now() - t0;
        const code = err ? (err && typeof err.code === 'string' ? err.code : 'GOOGLE_UNAVAILABLE') : null;
        if (code === 'CANCELLED' || code === 'SHUTTING_DOWN') continue;
        const ok = !err && got.some((d) => d !== null);
        const tail = `googleMs=${ms} batch=${send.length} googleReqs=${ep.pa + ep.free}`;
        let k = 0;
        for (let b = 0; b < batch.length; b++) {
          const job = batch[b];
          if (reasons[b]) { pushSkipped(job, reasons[b]); continue; }
          const i = k++;
          const dst = ok && got[i] !== null ? got[i] : job.src;
          const result = ok ? (got[i] !== null ? 'ok' : 'GOOGLE_EMPTY') : code || 'GOOGLE_EMPTY';
          if (ok && got[i] !== null) { s.sentences += 1; stats.sentences += 1; }
          info(`event=sentence engine=google result=${result} skipped=false audioMs=${job.audioMs} whisperMs=${job.whisperMs} ${tail} totalMs=${Date.now() - job.at + job.whisperMs} ${langFields(job)}`);
          pushItem(s, { src: job.src, dst, lang: job.lang, skipped: false, audioMs: job.audioMs, ...spanItem(s, job.span) }, job.meta || null,
            ok && got[i] !== null ? 'google' : null);
        }
        if (ok) { s.googleFails = 0; continue; }
        s.googleFails += 1;
        if (code === 'GOOGLE_RATE_LIMITED' || s.googleFails >= GOOGLE_FAIL_LIMIT) {
          googleFailed(s, code && code.startsWith('GOOGLE_') ? code : 'GOOGLE_UNAVAILABLE');
        }
      }
    } finally {
      s.pumping = false;
      s.curBatch = [];
    }
  }

  function start(body, ctx = {}) {
    if (closing) throw httpError('SHUTTING_DOWN');
    const cfg = store.get();
    requireEnabled();
    const { targetLang, interim, metrics, mode } = validateStartBody(body, cfg);
    const interimEnabled = interim && cfg.live.interim === true;
    const configured = cfg.live.engine === 'plamo' || cfg.live.engine === 'google' ? cfg.live.engine : 'claude';
    const engine = ['plamo', 'claude', 'google'].includes(ctx.engine) ? ctx.engine : configured;
    const isoCheck = typeof ctx.ensureIsolation === 'function' ? ctx.ensureIsolation : ensureIsolation;
    const claudeCodes = ctx.claudeCodes === true;
    if (typeof maintenance === 'function' && maintenance(engine)) throw httpError('COMPONENT_MAINTENANCE');
    if (active) invalidate(active, 'SESSION_REPLACED', true);
    sessionCounter += 1;
    const s = {
      id: crypto.randomBytes(16).toString('hex'), num: sessionCounter, targetLang, engine,
      createdAt: Date.now(), lastSeen: Date.now(), valid: true, lastSeq: -1,
      iso: engine === 'claude' ? 'pending' : 'ok', isoCode: null,
      errorCode: engine === 'plamo' && !PLAMO_TARGETS[targetLang] ? 'PLAMO_LANG_UNSUPPORTED' : null,
      items: [], cursor: 0, claudeQueue: [], pumping: false, waiters: new Set(),
      sentences: 0, droppedMs: 0, chunks: 0,
      lang: { locked: null, recent: [], sinceProbe: 0, probing: false, probeFails: 0 },
      longLangs: [], offRun: null, languages: [],
      asr: null,
      interimEnabled, metrics: interimEnabled || metrics, interim: null, interimRev: 0, interimCtl: null, interims: 0,
      bench: metrics,

      lastFinalUtt: 0, uttMap: new Map(), uttNext: 0,
      mode, workerPos: null, curJob: null, resetSeq: 0,
      claudeCodes,
      googleAbort: engine === 'google' ? new AbortController() : null, curBatch: [], googleGap: null, googleNextAt: 0, googleFails: 0,
    };
    active = s;
    stats.sessions += 1;
    startSweep();
    if (engine === 'claude') {
      Promise.resolve()
        .then(() => isoCheck())
        .then(() => { s.iso = 'ok'; wake(s); warm(s); },
          (err) => {
            s.iso = 'failed';
            const c = err && err.code;
            s.isoCode = c === 'SHUTTING_DOWN' ? 'SHUTTING_DOWN'
              : claudeCodes && (c === 'CLAUDE_NOT_FOUND' || c === 'CLAUDE_NOT_LOGGED_IN') ? c : 'ISOLATION_CHECK_FAILED';
            wake(s);
          });
    }
    if (!s.errorCode) {
      whisper.ensureStarted({ userInitiated: true });
      if (engine === 'plamo') { plamoHost.hold('live'); s.plamoHeld = true; plamo.ensureStarted({ userInitiated: true }); }
    }
    translator.reset('session-start');
    plamo.reset();
    reconcile();
    const ps = publicState(s);
    const fb = typeof ctx.fallback === 'string' && ctx.fallback === engine ? { fallback: ctx.fallback } : {};
    info(`event=session-start engine=${engine} state=${ps.state} whisperState=${ps.whisperState}${interimEnabled ? ' interim=on' : ''}${mode === 'vod' ? ' mode=vod' : ''}${fb.fallback ? ` fallback=${fb.fallback}` : ''}`);
    return mode === 'vod' ? { sessionId: s.id, ...ps, mode, ...fb } : { sessionId: s.id, ...ps, ...fb };
  }

  function chunk(body) {
    if (closing) throw httpError('SHUTTING_DOWN');
    const { sessionId, seq, pcm, languages, seg } = validateChunkBody(body);
    requireEnabled(sessionId);
    const s = lookup(sessionId);
    s.lastSeen = Date.now();
    if (seq <= s.lastSeq) throw invalid('seq 必須比上一塊大');
    s.lastSeq = seq;
    s.chunks += 1;
    let ps = publicState(s);
    if (ps.state === 'standby' || (ps.state === 'error' && !s.errorCode && s.iso === 'ok' && ps.errorCode === 'WHISPER_UNAVAILABLE')) {
      whisper.ensureStarted();
      if (s.engine === 'plamo') plamo.ensureStarted();
      ps = publicState(s);
    }
    if (ps.state !== 'ready') return { accepted: false, dropped: false, ...ps };
    s.languages = languages;
    const hint = L.languageLock && s.lang.locked && !s.lang.probing ? s.lang.locked : undefined;
    const hant = s.targetLang === 'zh-TW' ? { hant: true } : {};
    const opts = s.mode === 'vod' ? { vod: true, ...(seg !== undefined ? { seg } : {}), ...(s.interimEnabled ? { interim: true } : {}), ...hant }
      : s.interimEnabled || hant.hant ? { ...(s.interimEnabled ? { interim: true } : {}), ...hant } : null;
    const r = whisper.sendAudio(s.num, seq, pcm, hint, languages.length ? languages : undefined, ...(opts ? [opts] : []));
    if (r.dropped) {
      s.droppedMs += Math.round((pcm.length / 2) * 1000 / SAMPLE_RATE);
      info(`event=chunk-dropped reason=backlog bytes=${pcm.length}`);
    }
    return { accepted: r.accepted, dropped: r.dropped, ...publicState(s) };
  }

  async function poll(body, signal, opts = {}) {
    if (closing) throw httpError('SHUTTING_DOWN');
    const { sessionId, after, waitMs, interimRev, flushSeg } = validatePollBody(body, L.maxPollWaitMs);
    requireEnabled(sessionId);
    const s = lookup(sessionId);
    s.lastSeen = Date.now();
    const flushed = s.mode === 'vod' && flushSeg !== undefined && typeof whisper.flush === 'function' && whisper.flush(s.num, flushSeg) === true
      ? flushSeg : undefined;
    const snapshot = JSON.stringify(publicState(s));
    const newer = () => s.cursor > after || (s.interimEnabled && s.interimRev > interimRev);
    if (waitMs > 0 && !newer()) {
      await new Promise((resolve) => {
        let timer = null;
        const done = () => {
          clearTimeout(timer);
          s.waiters.delete(check);
          if (signal) signal.removeEventListener('abort', done);
          resolve();
        };
        const check = () => {
          if (!s.valid || closing || newer() || JSON.stringify(publicState(s)) !== snapshot) done();
        };
        timer = setTimeout(done, waitMs);
        if (timer.unref) timer.unref();
        s.waiters.add(check);
        if (signal) signal.addEventListener('abort', done, { once: true });
      });
    }
    if (closing) throw httpError('SHUTTING_DOWN');
    if (!s.valid) return lookup(sessionId);
    s.lastSeen = Date.now();
    const items = s.items.filter((it) => it.id > after).map((it) => (opts.engine === true && engines.has(it) ? { ...it, engine: engines.get(it) } : { ...it }));
    const out = { ...publicState(s), cursor: s.cursor, droppedMs: s.droppedMs, items };
    if (s.interimEnabled) { out.interimRev = s.interimRev; out.interim = s.interim ? interimView(s.interim, s) : null; }
    if (s.mode === 'vod') {
      const settled = settledOf(s);
      if (settled) out.settled = settled;
      if (flushed !== undefined) out.flushed = flushed;
      if (s.resetSeq > 0) out.resetSeq = s.resetSeq;
    }
    return out;
  }

  function stop(body) {
    const sessionId = validateSessionId(body);
    if (active && active.id === sessionId) invalidate(active, 'stopped');
    tombstones.delete(sessionId);
    return { ok: true };
  }

  function onSettingsChange(prev, next) {
    if (next.live.enabled !== true) {
      if (active) invalidate(active, 'disabled');
      clearReleaseTimers();
      whisper.stop('disabled');
      translator.reset('disabled');
      return;
    }
    const wasHaas = Boolean(prev && prev.live && prev.live.asrEngine === 'haas');
    if (active && active.valid && wasHaas !== (next.live.asrEngine === 'haas')) {
      resetLanguageState(active, 'config');
      active.asr = null;
    }
    if (whisper.onConfigChange(prev, next) && active) whisper.ensureStarted();
  }

  function asrEngine() {
    const w = whisper.getStatus();
    if (w.state !== 'stopped' && (w.engine === 'haas' || w.engine === 'whisper')) return w.engine;
    return store.get().live.asrEngine === 'haas' ? 'haas' : 'whisper';
  }

  function status() {
    const cfg = store.get();
    const w = whisper.getStatus();
    const pythonPath = resolvePythonPath(cfg);
    let pythonFound = false;
    try { pythonFound = fs.existsSync(pythonPath); } catch { pythonFound = false; }
    let avail = {};
    try { avail = (plamo.availability || plamoAvailability)(cfg) || {}; } catch { avail = {}; }
    const p = plamo.getStatus();
    return {
      enabled: cfg.live.enabled === true,
      whisperState: w.state,
      device: w.device,
      model: w.model || cfg.live.whisperModel,
      errorCode: w.errorCode,
      restarts: w.restarts,
      loadMs: w.loadMs,
      activeSessions: active ? 1 : 0,
      claude: translator.stats(),
      pythonPath,
      pythonFound,
      plamoServerFound: avail.serverFound === true,
      plamoModelFound: avail.modelFound === true,
      plamoState: p.state,
    };
  }

  async function close() {
    if (closing) return;
    closing = true;
    if (active) invalidate(active, 'shutdown');
    clearReleaseTimers();
    tombstones.clear();
    if (sweepTimer) { clearInterval(sweepTimer); sweepTimer = null; }
    await Promise.allSettled([whisper.close(), translator.close()]);
  }

  return { start, chunk, poll, stop, onSettingsChange, status, whisperStatus, asrEngine, releaseWhisperNow, waitWhisperExited, close, _active: () => active, _stats: () => ({ ...stats }) };
}

module.exports = {
  SAMPLE_RATE,
  MIN_CHUNK_BYTES,
  MAX_CHUNK_BYTES,
  DEFAULT_LIMITS,
  LANGUAGE_LOCK_ENABLED,
  LIVE_LANGUAGES,
  validateChunkBody,
  createLiveService,
};
