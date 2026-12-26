'use strict';
// Google 翻譯：網頁翻譯的引擎選項（plans/imt-lite-google.md、plans/imt-lite-google-pa.md）。
//   opts.urgent:true（直播、反白、輸入框、寫作的「翻譯」，plans/yakuru-google-all-tasks.md）排隊時插到一般請求（網頁、影片字幕）前面。
// - format 'html'（plans/imt-lite-google-html.md）：先送主端點；失敗就用同一個期限剩下的時間把同一塊退回免費端點（多帶 format=html）一次。

const ENDPOINT = 'https://translate.googleapis.com/translate_a/t';
const PA_ENDPOINT = 'https://translate-pa.googleapis.com/v1/translateHtml';
const PA_API_KEY = 'AIzaSyATBXajvzQLTDHEQbcpq0Ihe0vWDHmO520';
// 主端點單次嘗試的時間上限（實際用 min(這個, 這次呼叫剩下時間的一半)）。動手前量測，成功回應最慢 470 ms，取 8 秒是多留給較慢的網路（plans/imt-lite-google-pa.md）。
const PA_ATTEMPT_MS = 8000;
const PA_ATTEMPT_FLOOR_MS = 2500;
const PA_FAIL_STREAK = 2;
const MAX_CHUNK_ITEMS = 50;
const MAX_CHUNK_CHARS = 1800;
const RATE_LIMIT_COOLDOWN_MS = 30000;
const MIN_RETRY_MS = 1000;

class GoogleError extends Error {
  constructor(code, message) {
    super(message || code);
    this.code = code;
  }
}

function chunkTexts(texts) {
  const chunks = [];
  let cur = [];
  let chars = 0;
  for (let i = 0; i < texts.length; i++) {
    const n = texts[i].length;
    if (cur.length && (cur.length >= MAX_CHUNK_ITEMS || chars + n > MAX_CHUNK_CHARS)) {
      chunks.push(cur);
      cur = [];
      chars = 0;
    }
    cur.push(i);
    chars += n;
  }
  if (cur.length) chunks.push(cur);
  return chunks;
}

const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
function decodeEntities(dst, src = '') {
  return dst.replace(/&(?:amp|lt|gt|quot|#39);/g, (m) => (src.includes(m) ? m : ENTITIES[m]));
}

const isPair = (v) => Array.isArray(v) && v.length >= 1 && typeof v[0] === 'string' && (v.length < 2 || typeof v[1] === 'string');
const itemText = (v) => (typeof v === 'string' ? v : isPair(v) ? v[0] : null);

function parseResponse(data, n, srcs = []) {
  const dec = srcs === null ? (t) => t : (t, i) => decodeEntities(t, srcs[i]);
  if (n === 1) {
    if (typeof data === 'string') return [dec(data, 0)];
    if (Array.isArray(data) && data.length === 1) {
      const t = itemText(data[0]);
      return t === null ? null : [dec(t, 0)];
    }
    if (Array.isArray(data) && data.length === 2 && typeof data[0] === 'string' && typeof data[1] === 'string') return [dec(data[0], 0)];
    return null;
  }
  if (!Array.isArray(data) || data.length !== n) return null;
  const out = [];
  for (let i = 0; i < data.length; i++) {
    const t = itemText(data[i]);
    if (t === null) return null;
    out.push(dec(t, i));
  }
  return out;
}

function parsePaResponse(data, n) {
  if (!Array.isArray(data) || !Array.isArray(data[0]) || data[0].length !== n) return null;
  if (!data[0].every((t) => typeof t === 'string')) return null;
  return data[0].slice();
}

const PA_DENY_REASONS = /^(API_KEY_INVALID|API_KEY_EXPIRED|API_KEY_SERVICE_BLOCKED|API_KEY_HTTP_REFERRER_BLOCKED|API_KEY_IP_ADDRESS_BLOCKED|ACCESS_DENIED|PERMISSION_DENIED|UNAUTHENTICATED|SERVICE_DISABLED|BILLING_DISABLED|keyInvalid|keyExpired|accessNotConfigured|forbidden|ipRefererBlocked|RATE_LIMIT_EXCEEDED|RESOURCE_EXHAUSTED|rateLimitExceeded|userRateLimitExceeded|dailyLimitExceeded|quotaExceeded)$/;
const GRPC_CODE_REASONS = { 7: 'PERMISSION_DENIED', 8: 'RESOURCE_EXHAUSTED', 16: 'UNAUTHENTICATED' };

function paErrorReasons(data) {
  const out = [];
  if (Array.isArray(data)) {
    if (Array.isArray(data[2])) {
      for (const d of data[2]) {
        if (Array.isArray(d) && typeof d[0] === 'string' && /ErrorInfo$/.test(d[0]) && Array.isArray(d[1]) && typeof d[1][0] === 'string') out.push(d[1][0]);
      }
    }
    if (Object.prototype.hasOwnProperty.call(GRPC_CODE_REASONS, data[0])) out.push(GRPC_CODE_REASONS[data[0]]);
  } else if (data && typeof data === 'object' && data.error && typeof data.error === 'object') {
    const e = data.error;
    for (const list of [e.details, e.errors]) if (Array.isArray(list)) for (const d of list) if (d && typeof d.reason === 'string') out.push(d.reason);
    if (typeof e.status === 'string') out.push(e.status);
  }
  return out.filter((r) => /^[A-Za-z_]{1,64}$/.test(r));
}

function classifyPaError(status, data) {
  const reasons = paErrorReasons(data);
  const deny = reasons.find((r) => PA_DENY_REASONS.test(r));
  if (deny) return { scope: 'endpoint', reason: deny };
  const reason = reasons[0] || '';
  if (status === 400 || status === 413 || status === 414) return { scope: 'chunk', reason };
  return { scope: 'endpoint', reason };
}

function createGoogleTranslator({ fetch: fetchFn = globalThis.fetch, maxConcurrent = 4, shutdownSignal, now = Date.now, log } = {}) {
  let active = 0;
  const waiters = [];
  let freeCoolUntil = 0;
  let paCoolUntil = 0;
  let paDown = false;
  let paProbing = false;
  let paGen = 0;
  let paSeq = 0;
  let paOkSeq = 0;
  let paFailStreak = 0;

  function acquire(signal, urgent = false) {
    if (active < maxConcurrent) { active += 1; return Promise.resolve(); }
    return new Promise((resolve, reject) => {
      const w = { resolve, reject, signal, onAbort: null, urgent };
      w.onAbort = () => {
        const i = waiters.indexOf(w);
        if (i !== -1) waiters.splice(i, 1);
        reject(abortError(signal));
      };
      if (signal) signal.addEventListener('abort', w.onAbort, { once: true });
      const at = urgent ? waiters.findIndex((x) => !x.urgent) : -1;
      if (at === -1) waiters.push(w);
      else waiters.splice(at, 0, w);
    });
  }
  function release() {
    const w = waiters.shift();
    if (w) {
      if (w.signal) w.signal.removeEventListener('abort', w.onAbort);
      w.resolve();
      return;
    }
    active -= 1;
  }

  function abortError(signal) {
    const r = signal && signal.reason;
    if (r instanceof GoogleError) return r;
    return new GoogleError('CANCELLED', '翻譯已取消');
  }

  const errFields = (err) => `code=${err.code}${err.httpStatus ? ` status=${err.httpStatus}` : ''}${err.reason ? ` reason=${err.reason}` : ''}`;

  function paEnterCooldown(err) {
    paFailStreak = 0;
    paCoolUntil = now() + RATE_LIMIT_COOLDOWN_MS;
    if (paDown) return;
    paDown = true;
    paGen += 1;
    if (log) log.warn(`[yakuru] Google 翻譯主端點進冷卻 ${Math.round(RATE_LIMIT_COOLDOWN_MS / 1000)} 秒（${errFields(err)}），期間改走免費端點`);
  }
  function paRecovered() {
    paCoolUntil = 0;
    if (!paDown) return;
    paDown = false;
    if (log) (log.info || log.warn).call(log, '[yakuru] Google 翻譯主端點恢復');
  }

  async function sendPa(texts, targetLang, signal, sourceLang) {
    let res;
    try {
      res = await fetchFn(PA_ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/json+protobuf', 'x-goog-api-key': PA_API_KEY },
        body: JSON.stringify([[texts, sourceLang, targetLang], 'te_lib']),
        credentials: 'omit',
        redirect: 'error',
        signal,
      });
    } catch (e) {
      if (signal && signal.aborted) throw abortError(signal);
      throw Object.assign(new GoogleError('GOOGLE_UNAVAILABLE', `連不上 Google 翻譯主端點（${(e && e.cause && e.cause.code) || (e && e.name) || 'ERROR'}）`), { scope: 'endpoint' });
    }
    let text;
    try {
      text = await res.text();
    } catch {
      if (signal && signal.aborted) throw abortError(signal);
      throw Object.assign(new GoogleError('GOOGLE_UNAVAILABLE', 'Google 翻譯主端點的回應讀取失敗'), { scope: 'endpoint' });
    }
    let data = null;
    try { data = JSON.parse(text); } catch { data = null; }
    if (res.status !== 200) {
      const { scope, reason } = classifyPaError(res.status, data);
      const coolNow = res.status === 429 || PA_DENY_REASONS.test(reason);
      throw Object.assign(new GoogleError(res.status === 429 ? 'GOOGLE_RATE_LIMITED' : 'GOOGLE_UNAVAILABLE', `Google 翻譯主端點回 HTTP ${res.status}`), { httpStatus: res.status, reason, scope, coolNow });
    }
    if (data === null) throw Object.assign(new GoogleError('GOOGLE_BAD_RESPONSE', 'Google 翻譯主端點的回應不是 JSON'), { scope: 'endpoint' });
    const out = parsePaResponse(data, texts.length);
    if (!out) throw Object.assign(new GoogleError('GOOGLE_BAD_RESPONSE', 'Google 翻譯主端點的回應形狀不對'), { scope: 'endpoint' });
    return out;
  }

  async function sendFree(texts, targetLang, signal, format, sourceLang) {
    const body = texts.map((t) => `q=${encodeURIComponent(t)}`).join('&');
    const url = `${ENDPOINT}?client=gtx&sl=${encodeURIComponent(sourceLang)}&tl=${encodeURIComponent(targetLang)}${format === 'html' ? '&format=html' : ''}`;
    let res;
    try {
      res = await fetchFn(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body,
        credentials: 'omit',
        redirect: 'error',
        signal,
      });
    } catch (e) {
      if (signal && signal.aborted) throw abortError(signal);
      throw new GoogleError('GOOGLE_UNAVAILABLE', `連不上 Google 翻譯（${(e && e.cause && e.cause.code) || (e && e.name) || 'ERROR'}）`);
    }
    if (res.status === 429) {
      freeCoolUntil = now() + RATE_LIMIT_COOLDOWN_MS;
      throw new GoogleError('GOOGLE_RATE_LIMITED', 'Google 翻譯限制了請求次數');
    }
    if (res.status !== 200) throw Object.assign(new GoogleError('GOOGLE_UNAVAILABLE', `Google 翻譯回 HTTP ${res.status}`), { httpStatus: res.status });
    let data;
    try {
      data = JSON.parse(await res.text());
    } catch {
      if (signal && signal.aborted) throw abortError(signal);
      throw new GoogleError('GOOGLE_BAD_RESPONSE', 'Google 翻譯的回應不是 JSON');
    }
    const out = parseResponse(data, texts.length, format === 'html' ? null : texts);
    if (!out) throw new GoogleError('GOOGLE_BAD_RESPONSE', 'Google 翻譯的回應形狀不對');
    return out;
  }

  async function translateBatch(texts, opts) {
    const out = new Array(texts.length);
    try {
      return await runBatch(texts, opts, out);
    } catch (e) {
      if (e && typeof e === 'object') e.partial = out;
      throw e;
    }
  }

  function abortCause(e, { timer, signal }) {
    if (signal && signal.aborted) return abortError(signal);
    if (shutdownSignal && shutdownSignal.aborted) return new GoogleError('SHUTTING_DOWN', '伺服器正在關閉');
    if (timer.aborted) return new GoogleError('TIMEOUT', 'Google 翻譯超過時限');
    return e;
  }

  async function runBatch(texts, { targetLang, signal, timeoutMs, format = 'text', sourceLang = 'auto', stats, urgent = false }, out) {
    if (!Array.isArray(texts) || !texts.every((t) => typeof t === 'string')) throw new TypeError('texts 必須是字串陣列');
    if (typeof targetLang !== 'string' || !/^[A-Za-z-]{2,10}$/.test(targetLang)) throw new TypeError('targetLang 格式不正確');
    if (format !== 'text' && format !== 'html') throw new TypeError('format 必須是 text 或 html');
    if (typeof sourceLang !== 'string' || !/^(auto|[A-Za-z-]{2,10})$/.test(sourceLang)) throw new TypeError('sourceLang 格式不正確');
    if (stats) for (const k of ['pa', 'free', 'fallbacks']) if (typeof stats[k] !== 'number') stats[k] = 0;
    const deadline = now() + timeoutMs;
    for (const idx of chunkTexts(texts)) {
      if (shutdownSignal && shutdownSignal.aborted) throw new GoogleError('SHUTTING_DOWN', '伺服器正在關閉');
      if (signal && signal.aborted) throw abortError(signal);
      const got = await runChunk(idx.map((i) => texts[i]), { targetLang, signal, format, sourceLang, deadline, stats, urgent: urgent === true });
      got.forEach((v, k) => { out[idx[k]] = v; });
    }
    return out;
  }

  async function runChunk(part, { targetLang, signal, format, sourceLang, deadline, stats, urgent }) {
    const chars = part.reduce((n, t) => n + t.length, 0);
    let paTried = format !== 'html';
    let freeAttempt = 0;
    let lastErr = null;
    for (;;) {
      const remaining = deadline - now();
      if (remaining <= 0) throw new GoogleError('TIMEOUT', 'Google 翻譯超過時限');
      if (freeAttempt === 1 && remaining < MIN_RETRY_MS) throw lastErr;
      const timer = AbortSignal.timeout(remaining);
      const sigs = [timer];
      if (signal) sigs.push(signal);
      if (shutdownSignal) sigs.push(shutdownSignal);
      const combined = AbortSignal.any(sigs);
      try {
        await acquire(combined, urgent);
      } catch (e) {
        throw abortCause(e, { timer, signal });
      }
      try {
        if (!paTried) {
          paTried = true;
          const got = await tryPa(part, chars, { targetLang, signal, sourceLang, deadline, timer, combined, stats });
          if (got) return got;
          if (deadline - now() <= 0) throw new GoogleError('TIMEOUT', 'Google 翻譯超過時限');
        }
        if (now() < freeCoolUntil) throw new GoogleError('GOOGLE_RATE_LIMITED', 'Google 翻譯限制了請求次數（冷卻中）');
        freeAttempt += 1;
        if (stats && freeAttempt === 1) stats.free += 1;
        const c0 = now();
        try {
          return await sendFree(part, targetLang, combined, format, sourceLang);
        } catch (e) {
          const err = combined.aborted ? abortCause(e, { timer, signal }) : e;
          if (log) log.warn(`[yakuru] Google 翻譯一塊失敗 endpoint=free ${errFields(err)} items=${part.length} chars=${chars} ms=${now() - c0} attempt=${freeAttempt}`);
          if (err.code !== 'GOOGLE_UNAVAILABLE' || freeAttempt >= 2) throw err;
          lastErr = err;
        }
      } finally {
        release();
      }
    }
  }

  async function tryPa(part, chars, { targetLang, signal, sourceLang, deadline, timer, combined, stats }) {
    if (now() < paCoolUntil) return null;
    const probe = paDown;
    if (probe) {
      if (paProbing) return null;
      paProbing = true;
    }
    try {
      if (stats) stats.pa += 1;
      const attemptMs = Math.max(1, Math.min(PA_ATTEMPT_MS, Math.floor((deadline - now()) / 2)));
      const attemptTimer = AbortSignal.timeout(attemptMs);
      const sig = AbortSignal.any([combined, attemptTimer]);
      const c0 = now();
      const gen = paGen;
      const seq = ++paSeq;
      try {
        const got = await sendPa(part, targetLang, sig, sourceLang);
        if (seq > paOkSeq) paOkSeq = seq;
        paFailStreak = 0;
        if (probe || gen === paGen) paRecovered();
        return got;
      } catch (e) {
        if (combined.aborted) throw abortCause(e, { timer, signal });
        const err = attemptTimer.aborted
          ? Object.assign(new GoogleError('GOOGLE_UNAVAILABLE', 'Google 翻譯主端點超過單次嘗試上限'), { scope: attemptMs >= PA_ATTEMPT_FLOOR_MS ? 'endpoint' : 'chunk', reason: 'ATTEMPT_LIMIT', coolNow: true })
          : e;
        if (!(err instanceof GoogleError) || err.code === 'CANCELLED' || err.code === 'SHUTTING_DOWN' || err.code === 'TIMEOUT') throw err;
        if (log) log.warn(`[yakuru] Google 翻譯一塊失敗 endpoint=pa ${errFields(err)} items=${part.length} chars=${chars} ms=${now() - c0} next=free`);
        if (err.scope !== 'chunk') {
          if (probe) paEnterCooldown(err);
          else if (gen === paGen && seq > paOkSeq) {
            paFailStreak += 1;
            if (err.coolNow || paFailStreak >= PA_FAIL_STREAK) paEnterCooldown(err);
          }
        }
        if (stats) stats.fallbacks += 1;
        return null;
      }
    } finally {
      if (probe) paProbing = false;
    }
  }

  return { translateBatch };
}

module.exports = { createGoogleTranslator, chunkTexts, parseResponse, parsePaResponse, classifyPaError, GoogleError, MAX_CHUNK_ITEMS, MAX_CHUNK_CHARS, RATE_LIMIT_COOLDOWN_MS, ENDPOINT, PA_ENDPOINT, PA_API_KEY, PA_ATTEMPT_MS, PA_ATTEMPT_FLOOR_MS };
