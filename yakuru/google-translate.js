'use strict';
// Google 翻譯：網頁翻譯的引擎選項（plans/imt-lite-google.md、plans/imt-lite-google-pa.md）。
// - 兩個端點：主端點＝Google 網頁翻譯元件用的 translate-pa…/v1/translateHtml（只收 html，帶 Google 公開的元件金鑰）；
//   退路＝非官方免費端點 translate_a/t?client=gtx（每段一個 q=，不帶 cookie、不帶金鑰）。
// - 一批切成塊：每塊最多 MAX_CHUNK_ITEMS 段、合計最多 MAX_CHUNK_CHARS 字（一段超過就自己一塊），塊與塊依序送。
// - 整個伺服器同時最多 maxConcurrent 個請求在途（其餘排隊；取消時從佇列拿掉）。拿到名額之後才決定這一塊走哪條路。
//   opts.urgent:true（直播、反白、輸入框、寫作的「翻譯」，plans/yakuru-google-all-tasks.md）排隊時插到一般請求（網頁、影片字幕）前面，
//   urgent 之間照先來先送；已經在途的不會被打斷。
// - format 'html'（plans/imt-lite-google-html.md）：先送主端點；失敗就用同一個期限剩下的時間把同一塊退回免費端點（多帶 format=html）一次。
//   兩邊都回 Google 原樣的 HTML（不解碼，由呼叫端 google-html.js 的 fromHtml 拆標籤後解碼一次）。
//   format 'text'：主端點不收純文字 → 直接走免費端點（呼叫端只在段落裡本來就有 ⟦ ⟧ 字元時用）。
// - 主端點失敗的分類（classifyPaError）：不管哪一種，這一塊都退回免費端點一次。端點層級的失敗會讓主端點進冷卻 RATE_LIMIT_COOLDOWN_MS
//   （冷卻中所有塊直接走免費端點、不試主端點），分兩種：
//   一次就進冷卻＝HTTP 429、金鑰／權限被拒或限流（看錯誤內文的 reason，不管狀態碼；實測金鑰錯是 HTTP 400）、單次嘗試超過上限（上限不低於 PA_ATTEMPT_FLOOR_MS 時）；
//   連續 PA_FAIL_STREAK 次才進冷卻＝HTTP 5xx 與其他非預期的非 200（401、403、404…）、連不上、讀回應出錯、回應形狀或筆數不對（計數 paFailStreak：
//   主端點任何一次成功回來、或進冷卻時歸零）。冷卻過後只放一塊去試（paProbing）：成功 → 恢復；任何端點層級的失敗 → 立刻重新冷卻。
//   沒有金鑰／權限原因的 400／413／414、上限被剩餘時間壓到低於 PA_ATTEMPT_FLOOR_MS 時的逾時 → 只和這一塊有關：不進冷卻、不加計數。
//   晚回來的結果不改狀態（用世代 paGen 與送出序號判斷）：送出後進過冷卻的成功只用譯文、不算恢復；送出後進過冷卻、或比它晚送的請求已成功回來的失敗
//   只退回這一塊、不進冷卻也不加計數（試探不受這兩條限制）。使用者取消、關機、整次期限到了 → 照樣往外丟，不退回、不動冷卻。
// - 錯誤代碼（最後丟出的都是免費端點或期限的）：GOOGLE_RATE_LIMITED（免費端點 429；之後 RATE_LIMIT_COOLDOWN_MS 內要送免費端點的塊直接回這個）、
//   GOOGLE_UNAVAILABLE（其他非 200、連線失敗；免費端點同一塊先重試 1 次）、GOOGLE_BAD_RESPONSE（回應形狀不對）、TIMEOUT、CANCELLED、SHUTTING_DOWN。
// - log 只記代碼、狀態、原因、段數、字數、毫秒，不記原文、譯文與金鑰。opts.stats（選填）累計 { pa, free, fallbacks }。

const ENDPOINT = 'https://translate.googleapis.com/translate_a/t';
const PA_ENDPOINT = 'https://translate-pa.googleapis.com/v1/translateHtml';
// Google 網頁翻譯元件的公開金鑰（使用者決定直接寫在程式裡）：只放 header，不進網址、log、錯誤訊息
const PA_API_KEY = 'AIzaSyATBXajvzQLTDHEQbcpq0Ihe0vWDHmO520';
// 主端點單次嘗試的時間上限（實際用 min(這個, 這次呼叫剩下時間的一半)）。動手前量測（plans/imt-lite-google-pa.md）：
// 成功回應最快 62 ms、最慢 470 ms（50 段 1800 字一塊）；規則是不低於最慢的 5 倍（2.35 秒）也不低於 5 秒，
// 取 8 秒：多留給較慢的網路與較長的 html 塊；卡住時最多多等這麼久就退回免費端點
const PA_ATTEMPT_MS = 8000;
// 單次上限不低於這個時逾時才算端點層級（進冷卻）；低於這個（被這次呼叫剩下的時間壓短）只和這一塊有關。
// 來源：實測最慢 470 ms 的 5 倍 2350 ms 取整
const PA_ATTEMPT_FLOOR_MS = 2500;
// 5xx、網路／讀取錯誤、回應形狀或筆數不對要連續幾次才進冷卻（真機觀察：主端點會偶發單發的 502，下一次請求就正常）
const PA_FAIL_STREAK = 2;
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

// 免費端點回應 → 譯文陣列（長度 n）；形狀不對回 null。srcs（選填）：各段原文，給實體解碼比對用；srcs 為 null＝不解碼（html 模式）。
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

// 主端點回應 → 譯文陣列（長度 n）；形狀不對回 null（不解碼，html 交給呼叫端）。
// 實測：[[譯文字串×n], [偵測語言×n]]；指定來源語言時沒有第二個陣列
function parsePaResponse(data, n) {
  if (!Array.isArray(data) || !Array.isArray(data[0]) || data[0].length !== n) return null;
  if (!data[0].every((t) => typeof t === 'string')) return null;
  return data[0].slice();
}

// 金鑰／權限被拒（不管狀態碼）與限流的原因：這些都是端點層級的失敗
const PA_DENY_REASONS = /^(API_KEY_INVALID|API_KEY_EXPIRED|API_KEY_SERVICE_BLOCKED|API_KEY_HTTP_REFERRER_BLOCKED|API_KEY_IP_ADDRESS_BLOCKED|ACCESS_DENIED|PERMISSION_DENIED|UNAUTHENTICATED|SERVICE_DISABLED|BILLING_DISABLED|keyInvalid|keyExpired|accessNotConfigured|forbidden|ipRefererBlocked|RATE_LIMIT_EXCEEDED|RESOURCE_EXHAUSTED|rateLimitExceeded|userRateLimitExceeded|dailyLimitExceeded|quotaExceeded)$/;
const GRPC_CODE_REASONS = { 7: 'PERMISSION_DENIED', 8: 'RESOURCE_EXHAUSTED', 16: 'UNAUTHENTICATED' };

// 錯誤內文 → 原因字串。實測主端點回 JSPB 陣列 [代碼, 訊息, [[typeUrl, 內容]…]]，ErrorInfo 的內容第一格是 reason；
// 防禦性也認 JSON 寫法 { error: { status, details[].reason, errors[].reason } }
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

// 主端點的非 200 → { scope: 'endpoint'｜'chunk', reason }。reason 只給 log（只含英文字母與底線，不含金鑰）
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
  let freeCoolUntil = 0;   // 免費端點 429 冷卻
  let paCoolUntil = 0;     // 主端點冷卻（端點層級的失敗）
  let paDown = false;      // 主端點上一次的結果是端點層級的失敗（冷卻過後要先放一塊去試）
  let paProbing = false;   // 已經有一塊在試主端點
  let paGen = 0;           // 主端點世代：每次真的進冷卻加一（判斷請求送出後有沒有進過冷卻）
  let paSeq = 0;           // 主端點請求的送出序號（遞增）
  let paOkSeq = 0;         // 已成功回來的主端點請求中最大的送出序號
  let paFailStreak = 0;    // 「連續兩次才進冷卻」那類失敗的連續次數（主端點任何一次成功、或進冷卻時歸零）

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
      // urgent：排在最後一個 urgent 後面（一般請求之前）
      const at = urgent ? waiters.findIndex((x) => !x.urgent) : -1;
      if (at === -1) waiters.push(w);
      else waiters.splice(at, 0, w);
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

  const errFields = (err) => `code=${err.code}${err.httpStatus ? ` status=${err.httpStatus}` : ''}${err.reason ? ` reason=${err.reason}` : ''}`;

  // 主端點：狀態改變才記一行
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

  // 主端點送一塊：回譯文陣列或丟 GoogleError（帶 scope：'endpoint'｜'chunk'）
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
      // 429 與金鑰／權限／限流原因 → 一次就進冷卻；其他端點層級的非 200（5xx、404…）要連續兩次
      const coolNow = res.status === 429 || PA_DENY_REASONS.test(reason);
      throw Object.assign(new GoogleError(res.status === 429 ? 'GOOGLE_RATE_LIMITED' : 'GOOGLE_UNAVAILABLE', `Google 翻譯主端點回 HTTP ${res.status}`), { httpStatus: res.status, reason, scope, coolNow });
    }
    if (data === null) throw Object.assign(new GoogleError('GOOGLE_BAD_RESPONSE', 'Google 翻譯主端點的回應不是 JSON'), { scope: 'endpoint' });
    const out = parsePaResponse(data, texts.length);
    if (!out) throw Object.assign(new GoogleError('GOOGLE_BAD_RESPONSE', 'Google 翻譯主端點的回應形狀不對'), { scope: 'endpoint' });
    return out;
  }

  // 免費端點送一塊：回譯文陣列或丟 GoogleError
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

  // texts：字串陣列 → 同順序的譯文陣列。opts：{ targetLang, signal, timeoutMs, format?: 'text'|'html', sourceLang?（預設 'auto'）, stats?, urgent? }
  // stats（選填，呼叫端可以跨多次呼叫共用一個）：pa＝送過主端點的塊數、free＝送過免費端點的塊數（退回與直接走都算，重試不重複算）、
  // fallbacks＝從主端點退回免費端點的塊數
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

  // 一塊：html 先試主端點（最多一次），不行就在同一個名額裡退回免費端點；免費端點遇到 GOOGLE_UNAVAILABLE 重試 1 次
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
        throw abortCause(e, { timer, signal });   // 排隊等名額時逾時、關機、取消：分類和送出中一樣
      }
      try {
        if (!paTried) {
          paTried = true;
          const got = await tryPa(part, chars, { targetLang, signal, sourceLang, deadline, timer, combined, stats });
          if (got) return got;
          if (deadline - now() <= 0) throw new GoogleError('TIMEOUT', 'Google 翻譯超過時限');
        }
        // 免費端點的 429 冷卻只在這一塊正要送免費端點時檢查（不擋主端點）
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

  // 主端點試一次（已拿到名額）：成功回譯文；該退回時回 null；取消／關機／整次期限到了照樣丟出（不退回、不動冷卻）
  async function tryPa(part, chars, { targetLang, signal, sourceLang, deadline, timer, combined, stats }) {
    // 「檢查＋立旗標」在同一段同步程式裡做完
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
        paFailStreak = 0;   // 成功回來就歸零（不必能標成恢復）
        // 送出後進過冷卻（冷卻前送出的晚回來）→ 只用譯文、不動狀態
        if (probe || gen === paGen) paRecovered();
        return got;
      } catch (e) {
        if (combined.aborted) throw abortCause(e, { timer, signal });
        // 單次上限低於 PA_ATTEMPT_FLOOR_MS（被剩餘時間壓短）時逾時 → 只和這一塊有關
        const err = attemptTimer.aborted
          ? Object.assign(new GoogleError('GOOGLE_UNAVAILABLE', 'Google 翻譯主端點超過單次嘗試上限'), { scope: attemptMs >= PA_ATTEMPT_FLOOR_MS ? 'endpoint' : 'chunk', reason: 'ATTEMPT_LIMIT', coolNow: true })
          : e;
        if (!(err instanceof GoogleError) || err.code === 'CANCELLED' || err.code === 'SHUTTING_DOWN' || err.code === 'TIMEOUT') throw err;
        if (log) log.warn(`[yakuru] Google 翻譯一塊失敗 endpoint=pa ${errFields(err)} items=${part.length} chars=${chars} ms=${now() - c0} next=free`);
        // 試探失敗 → 立刻重新冷卻。其餘只有「算數」的失敗（送出後沒進過冷卻、也沒有比它晚送的已成功回來）才動狀態：
        // coolNow（429、金鑰／權限被拒、卡到上限）一次就進冷卻；其他端點層級的失敗連續 PA_FAIL_STREAK 次才進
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
