'use strict';
// Google 翻譯（非官方免費端點 translate_a/t?client=gtx）：網頁翻譯的引擎選項（plans/imt-lite-google.md）。
// - 只送段落文字（每段一個 q=）與來源／目標語言；不帶 cookie、不帶金鑰（不使用任何別人產品內嵌的金鑰）。
// - 一批切成塊：每塊最多 MAX_CHUNK_ITEMS 段、q 合計最多 MAX_CHUNK_CHARS 字（一段超過就自己一塊），塊與塊依序送。
// - 整個伺服器同時最多 maxConcurrent 個請求在途（其餘排隊；取消時從佇列拿掉）。
// - 錯誤代碼：GOOGLE_RATE_LIMITED（429；之後 RATE_LIMIT_COOLDOWN_MS 內新的請求直接回這個、不送出）、
//   GOOGLE_UNAVAILABLE（其他非 200、連線失敗；同一塊先重試 1 次）、GOOGLE_BAD_RESPONSE（回應形狀不對）、
//   TIMEOUT、CANCELLED、SHUTTING_DOWN。log 只記代碼、狀態、段數、字數、毫秒，不記原文與譯文。
// - format 'html'（plans/imt-lite-google-html.md）：免費端點多帶 format=html；回傳 Google 原樣的 HTML（不解碼，
//   由呼叫端 google-html.js 的 fromHtml 拆標籤後解碼一次）。
// - apiKey（選填，使用者自己的 Google Cloud 金鑰）：有給就改走官方 v2 端點（只支援 html）；金鑰只放 header，
//   不進 URL、不進 log。官方錯誤依回應的原因欄分類：金鑰／權限／帳單 → GOOGLE_UNAVAILABLE 不重試；
//   限流／額度 → GOOGLE_RATE_LIMITED；其他 → GOOGLE_UNAVAILABLE（重試 1 次）。冷卻兩個端點各算各的。

const ENDPOINT = 'https://translate.googleapis.com/translate_a/t';
const OFFICIAL_ENDPOINT = 'https://translation.googleapis.com/language/translate/v2';
const MAX_CHUNK_ITEMS = 50;
const MAX_CHUNK_CHARS = 1800;
const RATE_LIMIT_COOLDOWN_MS = 30000;
const MIN_RETRY_MS = 1000;   // 剩餘時間不到這麼多就不重試

class GoogleError extends Error {
  constructor(code, message) {
    super(message || code);
    this.code = code;
  }
}

// 切塊：保持原順序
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

// 防禦性：只解回這五個實體（實測端點不做實體編碼）；原文本來就有的實體字樣不動（例如教 HTML 的網頁）
const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
function decodeEntities(dst, src = '') {
  return dst.replace(/&(?:amp|lt|gt|quot|#39);/g, (m) => (src.includes(m) ? m : ENTITIES[m]));
}

const isPair = (v) => Array.isArray(v) && v.length >= 1 && typeof v[0] === 'string' && (v.length < 2 || typeof v[1] === 'string');
const itemText = (v) => (typeof v === 'string' ? v : isPair(v) ? v[0] : null);

// 回應 → 譯文陣列（長度 n）；形狀不對回 null。srcs（選填）：各段原文，給實體解碼比對用；srcs 為 null＝不解碼（html 模式）。
// n === 1：接受 [[s, lang]]、[s, lang]、"s"；n > 1：長度 n 的陣列，每項是 [s, lang] 或字串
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

// 官方 v2 回應 → 譯文陣列；形狀不對回 null（不解碼，html 交給呼叫端）
function parseOfficialResponse(data, n) {
  const list = data && data.data && data.data.translations;
  if (!Array.isArray(list) || list.length !== n) return null;
  const out = [];
  for (const t of list) {
    if (!t || typeof t.translatedText !== 'string') return null;
    out.push(t.translatedText);
  }
  return out;
}

const KEY_REASONS = /^(keyInvalid|keyExpired|API_KEY_INVALID|API_KEY_EXPIRED|API_KEY_SERVICE_BLOCKED|accessNotConfigured|SERVICE_DISABLED|BILLING_DISABLED|billingNotEnabled|PERMISSION_DENIED|forbidden|ipRefererBlocked|API_KEY_HTTP_REFERRER_BLOCKED|API_KEY_IP_ADDRESS_BLOCKED)$/;
const LIMIT_REASONS = /^(rateLimitExceeded|userRateLimitExceeded|dailyLimitExceeded|quotaExceeded|RATE_LIMIT_EXCEEDED|RESOURCE_EXHAUSTED)$/;

// 官方錯誤回應 → 'key'｜'limit'｜'other'（看原因欄，不只看狀態碼）＋原因字串（給 log，不含金鑰）
function classifyOfficialError(status, data) {
  const err = data && data.error;
  const reasons = [];
  if (err) {
    if (Array.isArray(err.errors)) for (const e of err.errors) if (e && typeof e.reason === 'string') reasons.push(e.reason);
    if (Array.isArray(err.details)) for (const d of err.details) if (d && typeof d.reason === 'string') reasons.push(d.reason);
    if (typeof err.status === 'string') reasons.push(err.status);
  }
  const reason = reasons.find((r) => /^[A-Za-z_]{1,64}$/.test(r)) || '';
  if (status === 429 || reasons.some((r) => LIMIT_REASONS.test(r))) return { kind: 'limit', reason };
  if (reasons.some((r) => KEY_REASONS.test(r))) return { kind: 'key', reason };
  if (status === 401) return { kind: 'key', reason };
  return { kind: 'other', reason };
}

function createGoogleTranslator({ fetch: fetchFn = globalThis.fetch, maxConcurrent = 4, shutdownSignal, now = Date.now, log } = {}) {
  let active = 0;
  const waiters = [];
  const coolUntil = { free: 0, official: 0 };   // 429 冷卻：兩個端點各算各的

  function acquire(signal) {
    if (active < maxConcurrent) { active += 1; return Promise.resolve(); }
    return new Promise((resolve, reject) => {
      const w = { resolve, reject, signal, onAbort: null };
      w.onAbort = () => {
        const i = waiters.indexOf(w);
        if (i !== -1) waiters.splice(i, 1);
        reject(abortError(signal));
      };
      if (signal) signal.addEventListener('abort', w.onAbort, { once: true });
      waiters.push(w);
    });
  }
  function release() {
    const w = waiters.shift();
    if (w) {
      if (w.signal) w.signal.removeEventListener('abort', w.onAbort);
      w.resolve();   // 名額直接轉給下一個
      return;
    }
    active -= 1;
  }

  function abortError(signal) {
    const r = signal && signal.reason;
    if (r instanceof GoogleError) return r;
    return new GoogleError('CANCELLED', '翻譯已取消');
  }

  // 官方端點送一塊（只支援 html）：回譯文陣列或丟 GoogleError
  async function sendOfficial(texts, targetLang, signal, apiKey, sourceLang) {
    let res;
    try {
      res = await fetchFn(OFFICIAL_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'X-goog-api-key': apiKey },
        body: JSON.stringify(sourceLang === 'auto' ? { q: texts, target: targetLang, format: 'html' } : { q: texts, source: sourceLang, target: targetLang, format: 'html' }),
        credentials: 'omit',
        redirect: 'error',
        signal,
      });
    } catch (e) {
      if (signal && signal.aborted) throw abortError(signal);
      throw new GoogleError('GOOGLE_UNAVAILABLE', `連不上 Google 官方翻譯（${(e && e.cause && e.cause.code) || (e && e.name) || 'ERROR'}）`);
    }
    let text;
    try {
      text = await res.text();
    } catch {
      if (signal && signal.aborted) throw abortError(signal);
      throw new GoogleError('GOOGLE_UNAVAILABLE', 'Google 官方翻譯的回應讀取失敗');
    }
    let data = null;
    try { data = JSON.parse(text); } catch { data = null; }
    if (res.status !== 200) {
      const { kind, reason } = classifyOfficialError(res.status, data);
      if (kind === 'limit') {
        coolUntil.official = now() + RATE_LIMIT_COOLDOWN_MS;
        throw Object.assign(new GoogleError('GOOGLE_RATE_LIMITED', 'Google 官方翻譯限制了請求次數'), { httpStatus: res.status, reason });
      }
      if (kind === 'key') {
        throw Object.assign(new GoogleError('GOOGLE_UNAVAILABLE', 'Google 官方翻譯拒絕了金鑰（請檢查設定頁的 Google 金鑰）'), { httpStatus: res.status, reason: reason || 'key', noRetry: true });
      }
      // 其他 4xx（408 除外）是請求本身的問題，重送也一樣 → 不重試；5xx、408 重試 1 次
      const permanent = res.status >= 400 && res.status < 500 && res.status !== 408;
      throw Object.assign(new GoogleError('GOOGLE_UNAVAILABLE', `Google 官方翻譯回 HTTP ${res.status}`), { httpStatus: res.status, reason, noRetry: permanent });
    }
    if (data === null) throw new GoogleError('GOOGLE_BAD_RESPONSE', 'Google 官方翻譯的回應不是 JSON');
    const out = parseOfficialResponse(data, texts.length);
    if (!out) throw new GoogleError('GOOGLE_BAD_RESPONSE', 'Google 官方翻譯的回應形狀不對');
    return out;
  }

  // 送一塊：回譯文陣列或丟 GoogleError
  async function sendChunk(texts, targetLang, signal, format, apiKey, sourceLang) {
    if (apiKey) return sendOfficial(texts, targetLang, signal, apiKey, sourceLang);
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
      coolUntil.free = now() + RATE_LIMIT_COOLDOWN_MS;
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

  // texts：字串陣列 → 同順序的譯文陣列。opts：{ targetLang, signal, timeoutMs, format?: 'text'|'html', apiKey?, sourceLang?（預設 'auto'） }
  // 有 apiKey 時只接受 format 'html'（官方端點只做 html）
  // 失敗時丟出的錯誤帶 partial：已翻好的塊的譯文（同順序，沒翻到的位置是 undefined），讓呼叫端照樣寫快取
  async function translateBatch(texts, opts) {
    const out = new Array(texts.length);
    try {
      return await runBatch(texts, opts, out);
    } catch (e) {
      if (e && typeof e === 'object') e.partial = out;
      throw e;
    }
  }

  // 等待中或送出中被中止的原因：使用者取消 → CANCELLED；關機 → SHUTTING_DOWN；計時器 → TIMEOUT
  function abortCause(e, { timer, signal }) {
    if (signal && signal.aborted) return abortError(signal);
    if (shutdownSignal && shutdownSignal.aborted) return new GoogleError('SHUTTING_DOWN', '伺服器正在關閉');
    if (timer.aborted) return new GoogleError('TIMEOUT', 'Google 翻譯超過時限');
    return e;
  }

  async function runBatch(texts, { targetLang, signal, timeoutMs, format = 'text', apiKey = '', sourceLang = 'auto' }, out) {
    if (!Array.isArray(texts) || !texts.every((t) => typeof t === 'string')) throw new TypeError('texts 必須是字串陣列');
    if (typeof targetLang !== 'string' || !/^[A-Za-z-]{2,10}$/.test(targetLang)) throw new TypeError('targetLang 格式不正確');
    if (format !== 'text' && format !== 'html') throw new TypeError('format 必須是 text 或 html');
    if (typeof sourceLang !== 'string' || !/^(auto|[A-Za-z-]{2,10})$/.test(sourceLang)) throw new TypeError('sourceLang 格式不正確');
    if (apiKey && format !== 'html') throw new TypeError('官方端點只支援 html');
    const ep = apiKey ? 'official' : 'free';
    const t0 = now();
    const deadline = t0 + timeoutMs;
    const chunks = chunkTexts(texts);
    for (const idx of chunks) {
      if (shutdownSignal && shutdownSignal.aborted) throw new GoogleError('SHUTTING_DOWN', '伺服器正在關閉');
      if (signal && signal.aborted) throw abortError(signal);
      if (now() < coolUntil[ep]) throw new GoogleError('GOOGLE_RATE_LIMITED', 'Google 翻譯限制了請求次數（冷卻中）');
      const part = idx.map((i) => texts[i]);
      let lastErr = null;
      for (let attempt = 1; attempt <= 2; attempt++) {
        const remaining = deadline - now();
        if (remaining <= 0) throw new GoogleError('TIMEOUT', 'Google 翻譯超過時限');
        if (attempt === 2 && remaining < MIN_RETRY_MS) throw lastErr;
        const timer = AbortSignal.timeout(remaining);
        const sigs = [timer];
        if (signal) sigs.push(signal);
        if (shutdownSignal) sigs.push(shutdownSignal);
        const combined = AbortSignal.any(sigs);
        try {
          await acquire(combined);
        } catch (e) {
          throw abortCause(e, { timer, signal });   // 排隊等名額時逾時、關機、取消：分類和送出中一樣
        }
        const c0 = now();
        try {
          const got = await sendChunk(part, targetLang, combined, format, apiKey, sourceLang);
          got.forEach((v, k) => { out[idx[k]] = v; });
          lastErr = null;
          break;
        } catch (e) {
          const err = combined.aborted ? abortCause(e, { timer, signal }) : e;
          if (log) log.warn(`[imt-lite] Google 翻譯一塊失敗 endpoint=${ep} code=${err.code}${err.httpStatus ? ` status=${err.httpStatus}` : ''}${err.reason ? ` reason=${err.reason}` : ''} items=${part.length} chars=${part.reduce((n, t) => n + t.length, 0)} ms=${now() - c0} attempt=${attempt}`);
          if (err.code !== 'GOOGLE_UNAVAILABLE' || err.noRetry) throw err;
          lastErr = err;
        } finally {
          release();
        }
      }
      if (lastErr) throw lastErr;
    }
    return out;
  }

  return { translateBatch };
}

module.exports = { createGoogleTranslator, chunkTexts, parseResponse, parseOfficialResponse, classifyOfficialError, GoogleError, OFFICIAL_ENDPOINT, MAX_CHUNK_ITEMS, MAX_CHUNK_CHARS, RATE_LIMIT_COOLDOWN_MS, ENDPOINT };
