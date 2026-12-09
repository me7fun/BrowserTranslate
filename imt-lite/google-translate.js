'use strict';
// Google 翻譯（非官方免費端點 translate_a/t?client=gtx）：網頁翻譯的引擎選項（plans/imt-lite-google.md）。
// - 只送段落文字（每段一個 q=）與來源／目標語言；不帶 cookie、不帶金鑰（不使用任何別人產品內嵌的金鑰）。
// - 一批切成塊：每塊最多 MAX_CHUNK_ITEMS 段、q 合計最多 MAX_CHUNK_CHARS 字（一段超過就自己一塊），塊與塊依序送。
// - 整個伺服器同時最多 maxConcurrent 個請求在途（其餘排隊；取消時從佇列拿掉）。
// - 錯誤代碼：GOOGLE_RATE_LIMITED（429；之後 RATE_LIMIT_COOLDOWN_MS 內新的請求直接回這個、不送出）、
//   GOOGLE_UNAVAILABLE（其他非 200、連線失敗；同一塊先重試 1 次）、GOOGLE_BAD_RESPONSE（回應形狀不對）、
//   TIMEOUT、CANCELLED、SHUTTING_DOWN。log 只記代碼、狀態、段數、字數、毫秒，不記原文與譯文。

const ENDPOINT = 'https://translate.googleapis.com/translate_a/t';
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

// 回應 → 譯文陣列（長度 n）；形狀不對回 null。srcs（選填）：各段原文，給實體解碼比對用。
// n === 1：接受 [[s, lang]]、[s, lang]、"s"；n > 1：長度 n 的陣列，每項是 [s, lang] 或字串
function parseResponse(data, n, srcs = []) {
  const dec = (t, i) => decodeEntities(t, srcs[i]);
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

function createGoogleTranslator({ fetch: fetchFn = globalThis.fetch, maxConcurrent = 4, shutdownSignal, now = Date.now, log } = {}) {
  let active = 0;
  const waiters = [];
  let coolUntil = 0;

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

  // 送一塊：回譯文陣列或丟 GoogleError
  async function sendChunk(texts, targetLang, signal, deadline) {
    const body = texts.map((t) => `q=${encodeURIComponent(t)}`).join('&');
    const url = `${ENDPOINT}?client=gtx&sl=auto&tl=${encodeURIComponent(targetLang)}`;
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
      coolUntil = now() + RATE_LIMIT_COOLDOWN_MS;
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
    const out = parseResponse(data, texts.length, texts);
    if (!out) throw new GoogleError('GOOGLE_BAD_RESPONSE', 'Google 翻譯的回應形狀不對');
    return out;
  }

  // texts：字串陣列 → 同順序的譯文陣列。opts：{ targetLang, signal, timeoutMs }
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

  async function runBatch(texts, { targetLang, signal, timeoutMs }, out) {
    if (!Array.isArray(texts) || !texts.every((t) => typeof t === 'string')) throw new TypeError('texts 必須是字串陣列');
    if (typeof targetLang !== 'string' || !/^[A-Za-z-]{2,10}$/.test(targetLang)) throw new TypeError('targetLang 格式不正確');
    const t0 = now();
    const deadline = t0 + timeoutMs;
    const chunks = chunkTexts(texts);
    for (const idx of chunks) {
      if (shutdownSignal && shutdownSignal.aborted) throw new GoogleError('SHUTTING_DOWN', '伺服器正在關閉');
      if (signal && signal.aborted) throw abortError(signal);
      if (now() < coolUntil) throw new GoogleError('GOOGLE_RATE_LIMITED', 'Google 翻譯限制了請求次數（冷卻中）');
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
          const got = await sendChunk(part, targetLang, combined, deadline);
          got.forEach((v, k) => { out[idx[k]] = v; });
          lastErr = null;
          break;
        } catch (e) {
          const err = combined.aborted ? abortCause(e, { timer, signal }) : e;
          if (log) log.warn(`[imt-lite] Google 翻譯一塊失敗 code=${err.code}${err.httpStatus ? ` status=${err.httpStatus}` : ''} items=${part.length} chars=${part.reduce((n, t) => n + t.length, 0)} ms=${now() - c0} attempt=${attempt}`);
          if (err.code !== 'GOOGLE_UNAVAILABLE') throw err;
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

module.exports = { createGoogleTranslator, chunkTexts, parseResponse, GoogleError, MAX_CHUNK_ITEMS, MAX_CHUNK_CHARS, RATE_LIMIT_COOLDOWN_MS, ENDPOINT };
