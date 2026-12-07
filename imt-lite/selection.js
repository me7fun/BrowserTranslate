'use strict';
// 反白翻譯流程：驗證輸入 → 取一次設定 → 等隔離自檢 → 接上同鍵進行中的工作或新開一份
// （查快取 → 一律以 urgent 排隊呼叫 claude → 驗證並正規化輸出 → 寫快取與紀錄）。
//
// 與 webpage.js 的差別：
// - 一筆請求只有一段文字（選取文字＋選填的所在段落 context），快取與進行中共用都只有一把鍵，
//   結構照 subtitles.js 的 translateSubtitles／runSharedJob。
// - 工作一律 urgent（插到一般批次之前、可臨時多跑 1 個，見 queue.js），沒有升級／降級。
//
// 與 webpage.js（以及字幕、對照表、輸入框）相同：不傳 --json-schema（實測小請求帶它會讓 CLI 內部多跑一輪：
// 約 3.1–4.1 秒，不帶約 2.7 秒），改由系統提示要求只輸出 JSON，這裡自己驗結構與長度
// （runClaudeJson 的 validate 失敗會帶錯重試一次）。不默默截斷任何欄位。
//
// 不讓網頁內容外流（比照 webpage.js）：
// - log 只印字數、有沒有 context、耗時、結果代碼，不印選取文字、上下文、譯文。
// - 對外丟出的錯誤（HTTP 回應）、翻譯紀錄一律換成「固定代碼＋固定訊息」的新 Error。
// - 輸出驗證的錯誤訊息會進重試提示，只講欄位名與上限，不帶模型回傳的內容。
// 只引用 subtitles.js（不反向引用）。

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const { makeKey } = require('./cache');
const { runClaudeJson } = require('./claude');
const { HttpError } = require('./security');
const { LANG_NAMES, ts, formatUsage, settleEntry, safeJson, normalizeTargetLang } = require('./subtitles');

const TASK = 'selection';
const PROMPT_VERSION = 'selection-v1';
const PROMPT_FILE = path.join(__dirname, 'prompts', `${PROMPT_VERSION}.md`);
const MAX_TEXT_CHARS = 2000;
const MAX_CONTEXT_CHARS = 600;
const MAX_SENSES = 3;
const MAX_TRANSLATION_CHARS = 20000; // text 上限的 10 倍：只用來擋失控的輸出（很密的中文翻成英文可能超過 8000），實務上碰不到
const MAX_READING_CHARS = 200;
const MAX_POS_CHARS = 40;
const MAX_MEANING_CHARS = 200;
// 設定 selection.thinking 為 false（預設）時給子行程的環境變數：要求模型不思考（0＝不思考）。
// 開著時不帶，照 claude -p 自己的預設（不干預）。
const THINKING_OFF_ENV = Object.freeze({ MAX_THINKING_TOKENS: '0' });

let systemPromptCache = null;
function loadSystemPrompt() {
  if (systemPromptCache === null) systemPromptCache = fs.readFileSync(PROMPT_FILE, 'utf8');
  return systemPromptCache;
}

const badRequest = (message) => new HttpError(400, 'INVALID_REQUEST', message);
const tooLarge = (message) => new HttpError(413, 'PAYLOAD_TOO_LARGE', message);
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isBlank = (s) => s.trim() === '';

// 驗證請求並正規化。回傳 { text, context, targetLang }（text、context 去頭尾空白；沒有 context 為 null）。
// 字數上限看收到的原字串。多出來的欄位（網址、標題等）一律忽略、不往下傳。
// 錯誤訊息只講欄位名與上限，不帶原文。
function validateSelectionRequest(body) {
  if (!isPlainObject(body)) throw badRequest('請求內容必須是 JSON 物件');
  const { text, context } = body;
  if (typeof text !== 'string') throw badRequest('text 必須是字串');
  if (text.length > MAX_TEXT_CHARS) throw tooLarge(`text 超過 ${MAX_TEXT_CHARS} 字元上限`);
  if (isBlank(text)) throw badRequest('text 不可為空白');
  let ctx = null;
  if (context !== undefined && context !== null) {
    if (typeof context !== 'string') throw badRequest('context 必須是字串');
    if (context.length > MAX_CONTEXT_CHARS) throw badRequest(`context 超過 ${MAX_CONTEXT_CHARS} 字元上限`);
    if (!isBlank(context)) ctx = context.trim();
  }
  const targetLang = normalizeTargetLang(body.targetLang);
  return { text: text.trim(), context: ctx, targetLang };
}

// 快取鍵：context 只放雜湊（鍵本身不需要原文）；沒有 context 時鍵裡沒有這一項。
// thinking 同理：關著（預設）時不放鍵，鍵與加開關之前逐字相同；開著才多一個 thinking:true
//（進行中工作表也用這把鍵，兩種模式不共用）。
function selectionCacheKey({ model, targetLang, text, context, thinking = false }) {
  const contextHash = context ? crypto.createHash('sha256').update(context, 'utf8').digest('hex') : undefined;
  const input = { targetLang, text, contextHash, thinking: thinking === true ? true : undefined };
  return makeKey({ task: TASK, model, promptVersion: PROMPT_VERSION, input });
}

// 選取文字與上下文是不可信資料：只放在使用者訊息的 <input> 裡，用 safeJson 呈現（每個 < 都跳脫，偽造不出 </input>）
function buildSelectionPrompt({ targetLang, text, context }) {
  return [
    `請把 <input> 中的 text（使用者反白選取的文字）翻譯成「${LANG_NAMES[targetLang] || targetLang}」（targetLang = ${targetLang}），依照系統指示只輸出 JSON。`,
    '<input>',
    safeJson({ targetLang, text, ...(context ? { context } : {}) }),
    '</input>',
  ].join('\n');
}

const WORD_KEYS = new Set(['kind', 'translation', 'reading', 'senses']);
const TEXT_KEYS = new Set(['kind', 'translation']);
const SENSE_KEYS = new Set(['pos', 'meaning']);
const onlyKeys = (obj, allowed) => Object.keys(obj).every((k) => allowed.has(k));

function checkString(v, name, max, { allowEmpty = false } = {}) {
  if (typeof v !== 'string') throw new Error(`${name} 必須是字串`);
  if (!allowEmpty && isBlank(v)) throw new Error(`${name} 不可為空白`);
  if (v.length > max) throw new Error(`${name} 超過 ${max} 字元上限`);
}

// 驗證模型輸出並正規化（只留白名單欄位、建新物件）。不合格就丟錯（走 runClaudeJson 的重試），不截斷、不改寫字串。
//   word：{ kind, translation, reading, senses: [{ pos, meaning }] }——reading 可省略或 null（正規化成 ""），
//         senses 必須是陣列（0–3 項）。
//   text：{ kind, translation }——多帶 reading／senses 也算不合格。
// 錯誤訊息會進重試提示：只講欄位名與上限，不帶模型回傳的內容（連不認得的欄位名都不帶）。
function validateSelectionOutput(data) {
  if (!isPlainObject(data)) throw new Error('輸出必須是一個 JSON 物件');
  if (data.kind !== 'word' && data.kind !== 'text') throw new Error('kind 必須是 "word" 或 "text"');
  checkString(data.translation, 'translation', MAX_TRANSLATION_CHARS);
  if (data.kind === 'text') {
    if (!onlyKeys(data, TEXT_KEYS)) throw new Error('kind 為 "text" 時只能有 kind、translation 兩個欄位（不可附帶 reading 或 senses）');
    return { kind: 'text', translation: data.translation };
  }
  if (!onlyKeys(data, WORD_KEYS)) throw new Error('kind 為 "word" 時只能有 kind、translation、reading、senses 欄位');
  const reading = data.reading === undefined || data.reading === null ? '' : data.reading;
  checkString(reading, 'reading', MAX_READING_CHARS, { allowEmpty: true });
  if (!Array.isArray(data.senses)) throw new Error('kind 為 "word" 時 senses 必須是陣列');
  if (data.senses.length > MAX_SENSES) throw new Error(`senses 最多 ${MAX_SENSES} 項`);
  const senses = data.senses.map((s, i) => {
    if (!isPlainObject(s)) throw new Error(`senses 第 ${i + 1} 項必須是物件`);
    if (!onlyKeys(s, SENSE_KEYS)) throw new Error(`senses 第 ${i + 1} 項只能有 pos、meaning 兩個欄位`);
    checkString(s.pos, `senses 第 ${i + 1} 項的 pos`, MAX_POS_CHARS);
    checkString(s.meaning, `senses 第 ${i + 1} 項的 meaning`, MAX_MEANING_CHARS);
    return { pos: s.pos, meaning: s.meaning };
  });
  return { kind: 'word', translation: data.translation, reading, senses };
}

// 對外錯誤：代碼 → [HTTP 狀態, 固定訊息]。CANCELLED 沒有狀態（server 不回應已斷線的請求）。
const PUBLIC_ERRORS = Object.freeze({
  CANCELLED: [undefined, '排隊中的翻譯已取消（用戶端已中斷連線）'],
  QUEUE_FULL: [503, '排隊中的翻譯太多了，請稍後再試'],
  SHUTTING_DOWN: [503, '伺服器正在關閉，不再接受翻譯'],
  ISOLATION_CHECK_FAILED: [503, '隔離自檢不通過，暫停翻譯（原因請看設定頁的「伺服器」分頁）'],
  TIMEOUT: [504, '反白翻譯超過時限'],
  SPAWN_ERROR: [502, '無法啟動 claude'],
  CLAUDE_EXIT_ERROR: [502, 'claude 執行失敗'],
  CLAUDE_ENVELOPE_ERROR: [502, 'claude 的輸出格式不正確'],
  INVALID_MODEL_JSON: [502, '模型回覆不是合法的 JSON'],
  SCHEMA_MISMATCH: [502, '模型回覆的格式不符合要求'],
  INTERNAL_ERROR: [500, '反白翻譯發生內部錯誤'],
});
const PUBLIC_MARK = Symbol('imt-lite.selection.publicError');

// 把任何錯誤換成固定代碼＋固定訊息的新 Error（不沿用原本的 message、stack、cause）。已換過的原樣回傳。
// 不認得的代碼一律 INTERNAL_ERROR；那時記一行警告，只印錯誤類別與呼叫堆疊的位置（不印原本的訊息）。
function publicError(err, log) {
  if (err && err[PUBLIC_MARK]) return err;
  const known = err && typeof err.code === 'string' && Object.prototype.hasOwnProperty.call(PUBLIC_ERRORS, err.code);
  const code = known ? err.code : 'INTERNAL_ERROR';
  if (!known && log) {
    const frames = String((err && err.stack) || '').split('\n').filter((l) => /^\s+at /.test(l)).join('\n');
    log.warn(`[imt-lite] ${ts()} 警告：反白翻譯未預期的錯誤（${(err && err.name) || typeof err}）${frames ? `\n${frames}` : ''}`);
  }
  const [status, message] = PUBLIC_ERRORS[code];
  const e = new Error(message);
  e.name = 'SelectionError';
  e.code = code;
  if (status !== undefined) e.status = status;
  e.retried = Boolean(err && err.retried);
  Object.defineProperty(e, PUBLIC_MARK, { value: true });
  return e;
}

const errorInfo = (pub) => ({ code: pub.code, message: pub.message });
const copyResult = (r) => (r.kind === 'word'
  ? { kind: 'word', translation: r.translation, reading: r.reading, senses: r.senses.map((s) => ({ pos: s.pos, meaning: s.meaning })) }
  : { kind: 'text', translation: r.translation });

// 讀快取：讀不到（例如檔案被鎖住）或內容不合格都當作沒有快取，只記錯誤代碼。回傳正規化後的結果或 null。
async function readCachedResult(cache, key, log) {
  let hit = null;
  try {
    hit = await cache.get(key);
  } catch (e) {
    log.warn(`[imt-lite] ${ts()} 警告：讀取反白翻譯快取失敗，當作沒有快取（${(e && e.code) || (e && e.name) || 'ERROR'}）`);
    return null;
  }
  if (!hit) return null;
  try {
    return validateSelectionOutput(hit.data);
  } catch {
    return null;
  }
}

// 同鍵進行中工作表：作用域是佇列（每個伺服器實例、每個測試各自一份），模組私有。
// entry = { key, started, settled, waiters: Set<{ resolve, reject }>, job }
const inflightByQueue = new WeakMap();
function getInflightMap(queue) {
  let map = inflightByQueue.get(queue);
  if (!map) {
    map = new Map();
    inflightByQueue.set(queue, map);
  }
  return map;
}

// 一個共用工作只跑一次：讀快取 →（沒命中且還有人在等）urgent 排隊呼叫 claude → 寫快取 → 結算。
// 結果形狀 { result, cached, retried, durationMs }；history 只記一筆。
// 結算給等待者的錯誤一律是 publicError。整段不丟出、不留未處理的拒絕。
async function runSharedJob(entry, ctx) {
  const { req, key, model, thinking, timeoutMs, desc, store, cache, queue, history, log, ensureIsolation, runClaude, claudeOptions, inflight } = ctx;
  const t0 = Date.now();
  let recorded = false;
  const record = (row) => {
    if (recorded) return;
    recorded = true;
    history.add({ task: TASK, model, count: 1, ...row });
  };
  try {
    const hit = await readCachedResult(cache, key, log);
    // 「還有沒有人在等」與「收掉 entry」在同一個同步區段
    if (entry.waiters.size === 0) {
      settleEntry(inflight, entry, true, null); // 全部在讀快取期間取消了：不進佇列、不記紀錄
      return;
    }
    if (hit) {
      const durationMs = Date.now() - t0;
      log.info(`[imt-lite] ${ts()} 翻譯命中快取 task=${TASK} model=${model} ${desc} cached=true`);
      record({ durationMs, cached: true, retried: false, ok: true });
      settleEntry(inflight, entry, true, { result: hit, cached: true, retried: false, durationMs });
      return;
    }

    entry.job = queue.enqueue(async () => {
      entry.started = true;
      const start = Date.now();
      const q = queue.getStats();
      log.info(`[imt-lite] ${ts()} 翻譯開始 task=${TASK} model=${model} ${desc} cached=false active=${q.active} pending=${q.pending}`);
      try {
        // 排隊期間自檢結果可能已改變：啟動 claude 前再確認一次
        if (ensureIsolation) await ensureIsolation();
        const runOpts = {
          ...claudeOptions,
          prompt: buildSelectionPrompt(req),
          model,
          timeoutMs,
          config: store.get(), // 只用來解析 claude 啟動方式
          validate: validateSelectionOutput,
          systemPrompt: loadSystemPrompt(),
          // 刻意不傳 jsonSchema：不加 --json-schema
        };
        // 預設關掉延伸思考（小請求不需要）。開關看請求送出當下的快照（與快取鍵一致），不看這裡的 store.get()；
        // 呼叫端傳的 env 其他鍵保留、同名鍵以這裡為準
        if (!thinking) runOpts.env = { ...claudeOptions.env, ...THINKING_OFF_ENV };
        const res = await runClaude(runOpts);
        let result;
        try {
          result = validateSelectionOutput(res.data); // runClaudeJson 不採用 validate 的回傳值：這裡再跑一次取正規化結果
        } catch {
          throw Object.assign(new Error('輸出不符合格式'), { code: 'SCHEMA_MISMATCH', retried: res.retried });
        }
        const durationMs = Date.now() - start;
        try {
          await cache.set(key, { task: TASK, model, promptVersion: PROMPT_VERSION, data: result });
        } catch (e) {
          log.warn(`[imt-lite] ${ts()} 警告：寫入反白翻譯快取失敗（${(e && e.code) || (e && e.name) || 'ERROR'}）`);
        }
        log.info(`[imt-lite] ${ts()} 翻譯結束 task=${TASK} model=${model} ${desc} durationMs=${durationMs} result=ok retried=${res.retried}${formatUsage(res.rawEnvelope)}`);
        record({ durationMs, cached: false, retried: res.retried, ok: true });
        return { result, cached: false, retried: res.retried, durationMs };
      } catch (err) {
        const pub = publicError(err, log);
        log.info(`[imt-lite] ${ts()} 翻譯結束 task=${TASK} model=${model} ${desc} durationMs=${Date.now() - start} result=${pub.code} retried=${pub.retried}`);
        record({ durationMs: Date.now() - start, cached: false, retried: pub.retried, ok: false, error: errorInfo(pub) });
        throw pub;
      }
    }, { urgent: true });
    // cache.set 在 taskFn 裡完成之後才走到這裡收掉 entry：後到的請求不是接上 entry，就是讀得到快取
    const value = await entry.job.promise;
    settleEntry(inflight, entry, true, value);
  } catch (err) {
    const pub = publicError(err, log);
    // CANCELLED：最後一位等待者取消了排隊中的工作，不記紀錄
    if (pub.code !== 'CANCELLED' && !recorded) {
      // 還沒進 taskFn 就失敗（QUEUE_FULL／SHUTTING_DOWN 等）
      try {
        log.info(`[imt-lite] ${ts()} 翻譯未執行 task=${TASK} model=${model} ${desc} result=${pub.code}`);
        record({ durationMs: Date.now() - t0, cached: false, retried: false, ok: false, error: errorInfo(pub) });
      } catch { /* 記錄失敗也要結算，否則 entry 會永遠留在表裡 */ }
    }
    settleEntry(inflight, entry, false, pub);
  } finally {
    if (!entry.settled) settleEntry(inflight, entry, false, publicError({ code: 'INTERNAL_ERROR' }));
  }
}

// deps: { store, cache, queue, history, log, ensureIsolation, runClaude, claudeOptions }（與 translateWebpage 相同）
// 回傳 { promise, cancel }：
//   promise 成功值 { result, cached, retried, durationMs }——result 是正規化後的
//   { kind: 'word', translation, reading, senses } 或 { kind: 'text', translation }；cached＝沒有呼叫 claude（給 X-Cache: HIT）。
//   失敗時丟出 publicError（code／status／固定 message）；CANCELLED 表示這一筆被取消。
//   cancel()：取消這一筆（還在等自檢、讀快取或排隊時有效；執行中、已結束回 false——執行中的照常跑完、
//   寫快取、服務其他等待者）。
// 輸入不合法時同步丟 HttpError（400／413，不進紀錄）。
function translateSelection(body, deps) {
  const req = validateSelectionRequest(body);
  const { store, cache, queue, history, ensureIsolation, claudeOptions = {} } = deps;
  const runClaude = deps.runClaude || runClaudeJson;
  const log = deps.log || { info: (...a) => console.log(...a), warn: (...a) => console.warn(...a) };

  // 一筆請求只取一次設定：之後全部用這一份
  const settings = store.get();
  const model = settings.models.selection;
  const timeoutMs = settings.timeouts.selection * 1000;
  // 只有明確設成 true 才開（舊設定沒有這個鍵 → 照舊不思考）
  const thinking = Boolean(settings.selection && settings.selection.thinking === true);
  const key = selectionCacheKey({ model, ...req, thinking });
  const inflight = getInflightMap(queue);
  const desc = `chars=${req.text.length} hasContext=${req.context !== null}`;

  let cancelled = false;
  let finished = false;
  let entry = null;
  let waiter = null;
  const cancelledError = () => publicError({ code: 'CANCELLED' });
  const summary = (t0, result) => `task=${TASK} model=${model} ${desc} durationMs=${Date.now() - t0} result=${result}`;

  const promise = (async () => {
    const t0 = Date.now();
    try {
      if (ensureIsolation) await ensureIsolation(); // 自檢不過連快取也不給
      if (cancelled) throw cancelledError();

      // 同一個同步區段內：查表 → 接上既有工作，或登記新工作
      const waited = new Promise((resolve, reject) => { waiter = { resolve, reject }; });
      const existing = inflight.get(key);
      if (existing) {
        entry = existing;
        entry.waiters.add(waiter);
        const q = queue.getStats();
        log.info(`[imt-lite] ${ts()} 翻譯共用進行中工作 task=${TASK} model=${model} ${desc} started=${entry.started} waiters=${entry.waiters.size} active=${q.active} pending=${q.pending}`);
      } else {
        entry = { key, started: false, settled: false, waiters: new Set([waiter]), job: null };
        inflight.set(key, entry);
        runSharedJob(entry, {
          req, key, model, thinking, timeoutMs, desc, store, cache, queue, history, log,
          ensureIsolation, runClaude, claudeOptions, inflight,
        }).catch(() => log.warn(`[imt-lite] ${ts()} 警告：反白翻譯共用工作意外錯誤`));
      }
      const shared = await waited;
      finished = true;
      log.info(`[imt-lite] ${ts()} 反白翻譯 ${summary(t0, 'ok')} cached=${shared.cached}`);
      return { result: copyResult(shared.result), cached: shared.cached, retried: shared.retried, durationMs: shared.durationMs };
    } catch (err) {
      finished = true;
      const pub = publicError(err, log);
      if (pub.code === 'CANCELLED') {
        log.info(`[imt-lite] ${ts()} 反白翻譯 ${summary(t0, 'CANCELLED')}（排隊中用戶端已中斷連線）`);
      } else {
        if (!entry) {
          // 接上共用工作之前就失敗（隔離自檢不通過、伺服器關閉中）：逐筆記錄；接上之後的失敗已由共用工作記過一筆
          history.add({ task: TASK, model, count: 1, durationMs: Date.now() - t0, cached: false, retried: false, ok: false, error: errorInfo(pub) });
        }
        log.info(`[imt-lite] ${ts()} 反白翻譯 ${summary(t0, pub.code)}`);
      }
      throw pub;
    }
  })();

  const cancel = () => {
    if (cancelled || finished) return false; // 取消第二次、或已經有結果：不可再動共用工作
    if (!entry) { cancelled = true; return true; } // 還在等自檢：接上共用工作前會檢查
    if (entry.settled || entry.started) return false; // 執行中：照常跑完、寫快取、服務其他等待者
    if (!entry.waiters.has(waiter)) return false;
    const last = entry.waiters.size === 1;
    if (last && entry.job && !entry.job.cancel()) return false;
    entry.waiters.delete(waiter);
    cancelled = true;
    // 最後一位且佇列工作剛被取消：同步收掉 entry，緊接著送來的同鍵請求才不會接上這個已取消的工作
    if (last && entry.job) settleEntry(inflight, entry, true, null);
    waiter.reject(cancelledError());
    return true;
  };

  return { promise, cancel };
}

module.exports = {
  TASK,
  PROMPT_VERSION,
  MAX_TEXT_CHARS,
  MAX_CONTEXT_CHARS,
  MAX_SENSES,
  MAX_TRANSLATION_CHARS,
  MAX_READING_CHARS,
  MAX_POS_CHARS,
  MAX_MEANING_CHARS,
  PUBLIC_ERRORS,
  validateSelectionRequest,
  selectionCacheKey,
  buildSelectionPrompt,
  validateSelectionOutput,
  publicError,
  translateSelection,
};
