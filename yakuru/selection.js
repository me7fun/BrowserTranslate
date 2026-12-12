'use strict';
// 反白翻譯流程：驗證輸入 → 取一次設定 → 等隔離自檢 → 接上同鍵進行中的工作或新開一份
// （查快取 → 一律以 urgent 排隊呼叫 claude → 驗證並正規化輸出 → 寫快取與紀錄）。
//
// 與 webpage.js 的差別：
// - 一筆請求只有一段文字（選取文字＋選填的所在段落 context），快取與進行中共用都只有一把鍵，
//   結構照 subtitles.js 的 translateSubtitles／runSharedJob。
// - 工作一律 urgent（插到一般批次之前、可臨時多跑 1 個，見 queue.js），沒有升級／降級。
//
// claude 一律走 runClaudeJsonStream（stream-json）：同步端點與串流取件共用同一次呼叫，半截譯文只給取件顯示。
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
const { runClaudeJsonStream, NOT_LOGGED_IN_MESSAGE, NOT_FOUND_MESSAGE } = require('./claude');
const { HttpError } = require('./security');
const { LANG_NAMES, ts, formatUsage, settleEntry, safeJson, normalizeTargetLang } = require('./subtitles');
const { PLAMO_MODEL, PLAMO_PUBLIC, publicCode, glossaryFingerprint, plamoGlossaryOf, checkCachedPlamo } = require('./plamo-translate');
const { GOOGLE_MODEL } = require('./config');
const { GOOGLE_PUBLIC, translatePlain } = require('./google-text');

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
// plamoGlossary：PLaMo（model 'plamo'）才有的詞彙表指紋；Claude 路徑不傳（undefined → 鍵逐字不變）
function selectionCacheKey({ model, targetLang, text, context, thinking = false, plamoGlossary }) {
  const contextHash = context ? crypto.createHash('sha256').update(context, 'utf8').digest('hex') : undefined;
  const input = { targetLang, text, contextHash, thinking: thinking === true ? true : undefined, plamoGlossary };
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

// ---------------------------------------------------------------------------
// 半截譯文：從模型「還沒輸出完」的文字解出目前為止的 translation（只給顯示用，沒驗過、不進快取／紀錄／log）
// ---------------------------------------------------------------------------

// 原始文字只看前面這麼多（譯文上限 20000 字元，每字最多 \uXXXX 6 字元，再加上外框）
const PARTIAL_MAX_RAW = MAX_TRANSLATION_CHARS * 6 + 1000;
const SIMPLE_ESCAPES = Object.freeze({ '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' });
const isWs = (c) => c === ' ' || c === '\t' || c === '\n' || c === '\r';
const isHigh = (u) => u >= 0xd800 && u <= 0xdbff;
const isLow = (u) => u >= 0xdc00 && u <= 0xdfff;

// 從 s[i]（字串開頭引號之後）逐字解 JSON 字串，回 { text, end, closed }：
//   closed＝遇到結束引號（end 指向它之後）；沒遇到就停在「完整解得出來」的最後一個字之後。
//   跳脫只出來一半（結尾是單獨的 \、\u 後面不滿 4 位）、\uD800–\uDBFF 還沒接上後半、
//   直接出現的代理對前半落在結尾 → 停在它前面。不合法的跳脫、落單的代理對也停在它前面（之後不再前進）。
function decodeJsonStringPrefix(s, i, maxChars = Infinity) {
  let text = '';
  const n = s.length;
  while (i < n && text.length < maxChars) {
    const c = s[i];
    if (c === '"') return { text, end: i + 1, closed: true };
    if (c === '\\') {
      if (i + 1 >= n) break;
      const e = s[i + 1];
      if (Object.prototype.hasOwnProperty.call(SIMPLE_ESCAPES, e)) { text += SIMPLE_ESCAPES[e]; i += 2; continue; }
      if (e !== 'u' || i + 6 > n) break;
      const hex = s.slice(i + 2, i + 6);
      if (!/^[0-9a-fA-F]{4}$/.test(hex)) break;
      const u = parseInt(hex, 16);
      if (isLow(u)) break;
      if (isHigh(u)) {
        if (i + 12 > n || s[i + 6] !== '\\' || s[i + 7] !== 'u') break;
        const hex2 = s.slice(i + 8, i + 12);
        if (!/^[0-9a-fA-F]{4}$/.test(hex2) || !isLow(parseInt(hex2, 16))) break;
        text += String.fromCharCode(u, parseInt(hex2, 16));
        i += 12;
        continue;
      }
      text += String.fromCharCode(u);
      i += 6;
      continue;
    }
    const u = c.charCodeAt(0);
    if (isLow(u)) break;
    if (isHigh(u)) {
      if (i + 1 >= n || !isLow(s.charCodeAt(i + 1))) break;
      text += c + s[i + 1];
      i += 2;
      continue;
    }
    text += c;
    i += 1;
  }
  return { text, end: i, closed: false };
}

// partialTranslation(raw) → 目前已經出來的譯文（字串），或 null（這次不顯示半截）。
// 只認一種形狀：（可有空白與 ``` 或 ```json 圍欄）{ "kind": "text", "translation": "…
// 用狀態機走頂層：第一個鍵必須是 kind、值完整且是 "text"，下一個鍵必須是 translation；
// 其餘（kind 還沒出完、是 "word"、translation 排在前面、別的鍵）一律 null——那些情況等全部好了一次顯示。
// 字串裡出現的 "kind"、"translation" 字樣不會被當成鍵。還沒解到任何字也回 null（不是空字串）。
function partialTranslation(raw) {
  if (typeof raw !== 'string') return null;
  const s = raw.length > PARTIAL_MAX_RAW ? raw.slice(0, PARTIAL_MAX_RAW) : raw;
  const n = s.length;
  let i = 0;
  const ws = () => { while (i < n && isWs(s[i])) i += 1; };
  ws();
  if (s.startsWith('```', i)) {
    i += 3;
    while (i < n && /[A-Za-z0-9_-]/.test(s[i])) i += 1; // 語言標記（json）
    ws();
  }
  if (s[i] !== '{') return null;
  i += 1;
  // 讀一個完整的鍵（含冒號）；不完整或不是字串回 null
  const readKey = () => {
    ws();
    if (s[i] !== '"') return null;
    const k = decodeJsonStringPrefix(s, i + 1);
    if (!k.closed) return null;
    i = k.end;
    ws();
    if (s[i] !== ':') return null;
    i += 1;
    ws();
    return k.text;
  };
  if (readKey() !== 'kind') return null;
  if (s[i] !== '"') return null;
  const kind = decodeJsonStringPrefix(s, i + 1);
  if (!kind.closed || kind.text !== 'text') return null;
  i = kind.end;
  ws();
  if (s[i] !== ',') return null;
  i += 1;
  if (readKey() !== 'translation') return null;
  if (s[i] !== '"') return null;
  const t = decodeJsonStringPrefix(s, i + 1, MAX_TRANSLATION_CHARS);
  return t.text === '' ? null : t.text;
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
  // Claude Code 沒登入／找不到（plans/yakuru-claude-onboarding.md）：訊息固定，不帶 stderr 或 result 原文
  CLAUDE_NOT_LOGGED_IN: [503, NOT_LOGGED_IN_MESSAGE],
  CLAUDE_NOT_FOUND: [503, NOT_FOUND_MESSAGE],
  CLAUDE_ENVELOPE_ERROR: [502, 'claude 的輸出格式不正確'],
  INVALID_MODEL_JSON: [502, '模型回覆不是合法的 JSON'],
  SCHEMA_MISMATCH: [502, '模型回覆的格式不符合要求'],
  INTERNAL_ERROR: [500, '反白翻譯發生內部錯誤'],
  ...PLAMO_PUBLIC,
  ...GOOGLE_PUBLIC,   // 選了 Google 翻譯（plans/yakuru-google-all-tasks.md）
});
const PUBLIC_MARK = Symbol('yakuru.selection.publicError');

// 把任何錯誤換成固定代碼＋固定訊息的新 Error（不沿用原本的 message、stack、cause）。已換過的原樣回傳。
// 不認得的代碼一律 INTERNAL_ERROR；那時記一行警告，只印錯誤類別與呼叫堆疊的位置（不印原本的訊息）。
function publicError(err, log) {
  if (err && err[PUBLIC_MARK]) return err;
  const raw = err && typeof err.code === 'string' ? publicCode(err) : null; // PLAMO_TIMEOUT → TIMEOUT
  const known = raw !== null && Object.prototype.hasOwnProperty.call(PUBLIC_ERRORS, raw);
  const code = known ? raw : 'INTERNAL_ERROR';
  if (!known && log) {
    const frames = String((err && err.stack) || '').split('\n').filter((l) => /^\s+at /.test(l)).join('\n');
    log.warn(`[yakuru] ${ts()} 警告：反白翻譯未預期的錯誤（${(err && err.name) || typeof err}）${frames ? `\n${frames}` : ''}`);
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
    log.warn(`[yakuru] ${ts()} 警告：讀取反白翻譯快取失敗，當作沒有快取（${(e && e.code) || (e && e.name) || 'ERROR'}）`);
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
      log.info(`[yakuru] ${ts()} 翻譯命中快取 task=${TASK} model=${model} ${desc} cached=true`);
      record({ durationMs, cached: true, retried: false, ok: true });
      settleEntry(inflight, entry, true, { result: hit, cached: true, retried: false, durationMs });
      return;
    }

    entry.job = queue.enqueue(async () => {
      entry.started = true;
      const start = Date.now();
      const q = queue.getStats();
      log.info(`[yakuru] ${ts()} 翻譯開始 task=${TASK} model=${model} ${desc} cached=false active=${q.active} pending=${q.pending}`);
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
        // 半截譯文（只給取件顯示）：解得出來且和上次不同才更新；重試前作廢（rev + 1）。
        // 注入的 runClaude 不叫這兩個回呼就沒有半截，其他行為不變。
        runOpts.onText = (acc) => {
          const text = partialTranslation(acc);
          if (text !== null && text !== entry.partial.text) entry.partial.text = text;
        };
        runOpts.onReset = () => {
          entry.partial.text = null;
          entry.partial.rev += 1;
        };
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
          log.warn(`[yakuru] ${ts()} 警告：寫入反白翻譯快取失敗（${(e && e.code) || (e && e.name) || 'ERROR'}）`);
        }
        log.info(`[yakuru] ${ts()} 翻譯結束 task=${TASK} model=${model} ${desc} durationMs=${durationMs} result=ok retried=${res.retried}${formatUsage(res.rawEnvelope)}`);
        record({ durationMs, cached: false, retried: res.retried, ok: true });
        return { result, cached: false, retried: res.retried, durationMs };
      } catch (err) {
        const pub = publicError(err, log);
        log.info(`[yakuru] ${ts()} 翻譯結束 task=${TASK} model=${model} ${desc} durationMs=${Date.now() - start} result=${pub.code} retried=${pub.retried}`);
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
        log.info(`[yakuru] ${ts()} 翻譯未執行 task=${TASK} model=${model} ${desc} result=${pub.code}`);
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
//   progress()：目前的半截譯文 { rev, text }（只給串流取件顯示；text 是 null 或非空字串，rev 每次重試加 1）。
//   info()：給 log 用的 { chars, hasContext, shared }（shared＝接上了同鍵進行中的工作）。
// 輸入不合法時同步丟 HttpError（400／413，不進紀錄）。
function translateSelection(body, deps) {
  const req = validateSelectionRequest(body);
  const { store, cache, queue, history, ensureIsolation, claudeOptions = {} } = deps;
  // 預設走串流（同一段字的同步請求與串流取件共用同一次呼叫，不必分兩種）；測試可注入替身
  const runClaude = deps.runClaude || runClaudeJsonStream;
  const log = deps.log || { info: (...a) => console.log(...a), warn: (...a) => console.warn(...a) };

  // 一筆請求只取一次設定：之後全部用這一份
  const settings = store.get();
  // deps.engine：server.js 在 Claude Code 沒裝／沒登入時暫時改用的引擎（plans/yakuru-claude-onboarding.md；不改設定檔）；沒給＝照設定
  const model = deps.engine || settings.models.selection;
  const timeoutMs = settings.timeouts.selection * 1000;
  // 本機 PLaMo：不經 Claude 隔離自檢、不進 Claude 的佇列；思考開關不適用（plans/imt-lite-plamo-all.md 修訂 7）
  if (model === PLAMO_MODEL) return translateSelectionPlamo(req, deps, { settings, timeoutMs, log });
  // Google 翻譯：同樣不經 Claude 隔離自檢與佇列（plans/yakuru-google-all-tasks.md 3.1）
  if (model === GOOGLE_MODEL) return translateSelectionGoogle(req, deps, { timeoutMs, log });
  // 只有明確設成 true 才開（舊設定沒有這個鍵 → 照舊不思考）
  const thinking = Boolean(settings.selection && settings.selection.thinking === true);
  const key = selectionCacheKey({ model, ...req, thinking });
  const inflight = getInflightMap(queue);
  const desc = `chars=${req.text.length} hasContext=${req.context !== null}`;

  let cancelled = false;
  let finished = false;
  let entry = null;
  let waiter = null;
  let joinedExisting = false;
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
        joinedExisting = true;
        entry.waiters.add(waiter);
        const q = queue.getStats();
        log.info(`[yakuru] ${ts()} 翻譯共用進行中工作 task=${TASK} model=${model} ${desc} started=${entry.started} waiters=${entry.waiters.size} active=${q.active} pending=${q.pending}`);
      } else {
        entry = { key, started: false, settled: false, waiters: new Set([waiter]), job: null, partial: { rev: 0, text: null } };
        inflight.set(key, entry);
        runSharedJob(entry, {
          req, key, model, thinking, timeoutMs, desc, store, cache, queue, history, log,
          ensureIsolation, runClaude, claudeOptions, inflight,
        }).catch(() => log.warn(`[yakuru] ${ts()} 警告：反白翻譯共用工作意外錯誤`));
      }
      const shared = await waited;
      finished = true;
      log.info(`[yakuru] ${ts()} 反白翻譯 ${summary(t0, 'ok')} cached=${shared.cached}`);
      return { result: copyResult(shared.result), cached: shared.cached, retried: shared.retried, durationMs: shared.durationMs };
    } catch (err) {
      finished = true;
      const pub = publicError(err, log);
      if (pub.code === 'CANCELLED') {
        log.info(`[yakuru] ${ts()} 反白翻譯 ${summary(t0, 'CANCELLED')}（排隊中用戶端已中斷連線）`);
      } else {
        if (!entry) {
          // 接上共用工作之前就失敗（隔離自檢不通過、伺服器關閉中）：逐筆記錄；接上之後的失敗已由共用工作記過一筆
          history.add({ task: TASK, model, count: 1, durationMs: Date.now() - t0, cached: false, retried: false, ok: false, error: errorInfo(pub) });
        }
        log.info(`[yakuru] ${ts()} 反白翻譯 ${summary(t0, pub.code)}`);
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

  // 目前的半截譯文 { rev, text }（接上同一個共用工作的人看到同一份）；還沒接上工作時 { rev: 0, text: null }
  const progress = () => (entry && entry.partial ? { rev: entry.partial.rev, text: entry.partial.text } : { rev: 0, text: null });
  const info = () => ({ chars: req.text.length, hasContext: req.context !== null, shared: joinedExisting });

  return { promise, cancel, progress, info };
}

// 反白翻譯走本機 PLaMo（models.selection＝'plamo'）：
// - 字典模式（reading、senses）不可用：一律回一般翻譯 { kind:'text', translation, dictionary:false }（修訂 7）。
//   快取只存 { kind:'text', translation }（讀快取時照 validateSelectionOutput 驗），dictionary:false 在回應時才加。
// - 快取鍵：model 'plamo'、加詞彙表指紋；不含 context（PLaMo 不用所在段落）、不含思考開關（修訂 8）。
// - 串流：沒有半截譯文（progress 一直是 { rev:0, text:null }），交件／取件照現有協定一次回終結結果。
// - 沒有同鍵進行中共用（PLaMo 一句很快）；有紀錄（history，model 'plamo'）。
// - 譯文檢查（plans/imt-lite-plamo-quality.md）：推論時判壞 → 502 PLAMO_INVALID、不寫快取；讀快取時也跑同一個檢查
//   （checkCachedPlamo，詞條＝使用者詞彙表），判壞就當沒命中、重翻（log event=plamo-cache-invalid reason=…）。
function translateSelectionPlamo(req, deps, { settings, timeoutMs, log }) {
  const { cache, history } = deps;
  const model = PLAMO_MODEL;
  const key = selectionCacheKey({ model, targetLang: req.targetLang, text: req.text, plamoGlossary: glossaryFingerprint(settings) });
  const desc = `chars=${req.text.length} hasContext=${req.context !== null}`;
  let session = null;
  let cancelled = false;
  let finished = false;
  let started = false;
  const promise = (async () => {
    const t0 = Date.now();
    const done = (result, cached, retried, durationMs) => ({ result: { ...copyResult(result), dictionary: false }, cached, retried, durationMs });
    try {
      let hit = await readCachedResult(cache, key, log);
      if (hit && hit.kind === 'text') {
        const v = checkCachedPlamo({ src: req.text, dst: hit.translation, targetLang: req.targetLang, glossary: plamoGlossaryOf(settings) });
        if (!v.ok) {
          log.warn(`[yakuru] ${ts()} 反白翻譯 task=${TASK} model=${model} event=plamo-cache-invalid reason=${v.reason}（快取裡的譯文沒通過檢查，當沒命中、重翻）`);
          hit = null;
        }
      }
      if (cancelled) throw publicError({ code: 'CANCELLED' });
      if (hit && hit.kind === 'text') {
        finished = true;
        const durationMs = Date.now() - t0;
        log.info(`[yakuru] ${ts()} 翻譯命中快取 task=${TASK} model=${model} ${desc} cached=true`);
        history.add({ task: TASK, model, count: 1, durationMs, cached: true, retried: false, ok: true });
        return done(hit, true, false, durationMs);
      }
      if (!deps.plamo) throw Object.assign(new Error('no plamo'), { code: 'PLAMO_MISSING' });
      session = deps.plamo.begin({ caller: TASK, timeoutMs, urgent: true, glossary: plamoGlossaryOf(settings), settings }); // 與指紋同一份設定快照（詞彙表與模型）
      started = true;
      if (cancelled) session.cancel();
      let r;
      try {
        r = await session.translate(req.text, { targetLang: req.targetLang });
      } finally {
        session.end();
      }
      if (isBlank(r.dst)) throw Object.assign(new Error('empty'), { code: 'PLAMO_EMPTY' });
      const result = { kind: 'text', translation: r.dst };
      try {
        await cache.set(key, { task: TASK, model, promptVersion: PROMPT_VERSION, data: result });
      } catch (e) {
        log.warn(`[yakuru] ${ts()} 警告：寫入反白翻譯快取失敗（${(e && e.code) || (e && e.name) || 'ERROR'}）`);
      }
      finished = true;
      const durationMs = Date.now() - t0;
      log.info(`[yakuru] ${ts()} 反白翻譯 task=${TASK} model=${model} ${desc} durationMs=${durationMs} result=ok cached=false retried=${r.retried} pieces=${r.pieces}`);
      history.add({ task: TASK, model, count: 1, durationMs, cached: false, retried: r.retried, ok: true });
      return done(result, false, r.retried, durationMs);
    } catch (err) {
      finished = true;
      const pub = publicError(err, log);
      log.info(`[yakuru] ${ts()} 反白翻譯 task=${TASK} model=${model} ${desc} durationMs=${Date.now() - t0} result=${pub.code}`);
      if (pub.code !== 'CANCELLED') history.add({ task: TASK, model, count: 1, durationMs: Date.now() - t0, cached: false, retried: pub.retried, ok: false, error: errorInfo(pub) });
      throw pub;
    }
  })();
  const cancel = () => {
    if (cancelled || finished) return false;
    cancelled = true;
    if (session && started) session.cancel();
    return true;
  };
  const progress = () => ({ rev: 0, text: null });
  const info = () => ({ chars: req.text.length, hasContext: req.context !== null, shared: false });
  return { promise, cancel, progress, info };
}

// 反白翻譯走 Google 翻譯（models.selection＝'google'，plans/yakuru-google-all-tasks.md 3.1）：骨架同 translateSelectionPlamo。
// - 沒有字典模式：一律 { kind:'text', translation, dictionary:false }；快取只存 { kind:'text', translation }（dictionary 在回應時才加）。
// - 快取鍵：model 'google'，不含 context（不送 Google）、思考開關、詞彙表。
// - 不經隔離自檢、不進佇列、沒有同鍵共用；串流沒有半截（progress 一直是 { rev:0, text:null }）。urgent：等 Google 名額時排在網頁與字幕前面。
// - 譯文空白或解不回來 → GOOGLE_BAD_RESPONSE、不寫快取。失敗不改用別的引擎。紀錄記 model 'google'。
function translateSelectionGoogle(req, deps, { timeoutMs, log }) {
  const { cache, history } = deps;
  const model = GOOGLE_MODEL;
  const key = selectionCacheKey({ model, targetLang: req.targetLang, text: req.text });
  const desc = `chars=${req.text.length} hasContext=${req.context !== null}`;
  const ctl = new AbortController();
  let cancelled = false;
  let finished = false;
  const promise = (async () => {
    const t0 = Date.now();
    const done = (result, cached, durationMs) => ({ result: { ...copyResult(result), dictionary: false }, cached, retried: false, durationMs });
    try {
      const hit = await readCachedResult(cache, key, log);
      if (cancelled) throw publicError({ code: 'CANCELLED' });
      if (hit && hit.kind === 'text') {
        finished = true;
        const durationMs = Date.now() - t0;
        log.info(`[yakuru] ${ts()} 翻譯命中快取 task=${TASK} model=${model} ${desc} cached=true`);
        history.add({ task: TASK, model, count: 1, durationMs, cached: true, retried: false, ok: true });
        return done(hit, true, durationMs);
      }
      const stats = { pa: 0, free: 0, fallbacks: 0 };
      const [dst] = await translatePlain(deps.google, [req.text], { targetLang: req.targetLang, signal: ctl.signal, timeoutMs, urgent: true, stats });
      if (dst === null) throw Object.assign(new Error('empty'), { code: 'GOOGLE_BAD_RESPONSE' });
      const result = { kind: 'text', translation: dst };
      try {
        await cache.set(key, { task: TASK, model, promptVersion: PROMPT_VERSION, data: result });
      } catch (e) {
        log.warn(`[yakuru] ${ts()} 警告：寫入反白翻譯快取失敗（${(e && e.code) || (e && e.name) || 'ERROR'}）`);
      }
      finished = true;
      const durationMs = Date.now() - t0;
      log.info(`[yakuru] ${ts()} 反白翻譯 task=${TASK} model=${model} ${desc} durationMs=${durationMs} result=ok cached=false googleReqs=${stats.pa + stats.free}`);
      history.add({ task: TASK, model, count: 1, durationMs, cached: false, retried: false, ok: true });
      return done(result, false, durationMs);
    } catch (err) {
      finished = true;
      const pub = publicError(cancelled ? { code: 'CANCELLED' } : err, log);
      log.info(`[yakuru] ${ts()} 反白翻譯 task=${TASK} model=${model} ${desc} durationMs=${Date.now() - t0} result=${pub.code}`);
      if (pub.code !== 'CANCELLED') history.add({ task: TASK, model, count: 1, durationMs: Date.now() - t0, cached: false, retried: false, ok: false, error: errorInfo(pub) });
      throw pub;
    }
  })();
  const cancel = () => {
    if (cancelled || finished) return false;
    cancelled = true;
    ctl.abort();
    return true;
  };
  const progress = () => ({ rev: 0, text: null });
  const info = () => ({ chars: req.text.length, hasContext: req.context !== null, shared: false });
  return { promise, cancel, progress, info };
}

// ---------------------------------------------------------------------------
// 串流取件的訂閱表（POST /translate/selection/start｜poll｜cancel 用）
// ---------------------------------------------------------------------------
// 瀏覽器腳本對本機伺服器的請求是一筆一筆排隊送的，不能開長連線：交件拿編號、之後短取件拿「目前為止的譯文」。
// 一個訂閱＝一筆 translateSelection（接上同鍵的共用工作）。
// - 進行中的訂閱最多 maxActive 個（含已保留、還沒發編號的位置）；結算（完成或失敗）當下就釋放名額。
// - 進行中的訂閱 idleMs 沒人取件（交件回應送完、每次取件都重新起算）→ 當成放棄、退出共用工作。
// - 結算後的結果另放「可重取」表：保留 keepMs、最多 maxKept 筆（滿了丟最舊）；之後取件就是不認得。
// - 取消、過期、撤銷都只是「這個訂閱退出共用工作」（translateSelection 的 cancel()：還在排隊會取消排隊，
//   已經開始的照常跑完、寫快取）。不中止執行中的 claude。
// - 計時器 unref、沒有訂閱時停掉；close() 全部清掉。
// log 只印字數、有沒有上下文、是否共用、取件次數、耗時、結果代碼；不印編號、選取文字、上下文、譯文、半截譯文。
const STREAM_LIMITS = Object.freeze({ maxActive: 20, idleMs: 20000, keepMs: 30000, maxKept: 50, sweepMs: 1000 });
const STREAM_ID_RE = /^[0-9a-f]{32}$/;

function createSelectionStreams({ limits = {}, log: logArg, randomId = () => crypto.randomBytes(16).toString('hex') } = {}) {
  const L = { ...STREAM_LIMITS, ...limits };
  const log = logArg || { info: (...a) => console.log(...a), warn: (...a) => console.warn(...a) };
  const active = new Map();   // id → sub（進行中）
  const kept = new Map();     // id → { outcome, at }（已結算；插入順序＝由舊到新）
  let reserved = 0;
  let timer = null;
  let closed = false;

  const describe = (sub) => {
    let i = { chars: '-', hasContext: '-', shared: '-' };
    try { if (typeof sub.job.info === 'function') i = sub.job.info(); } catch { /* 只影響 log */ }
    return `chars=${i.chars} hasContext=${i.hasContext} shared=${i.shared} polls=${sub.polls} durationMs=${Date.now() - sub.t0}`
      + ` firstPartialMs=${sub.firstPartialMs === null ? '-' : sub.firstPartialMs}`;
  };

  function stopTimerIfIdle() {
    if (timer && active.size === 0 && kept.size === 0) { clearInterval(timer); timer = null; }
  }
  function ensureTimer() {
    if (timer || closed) return;
    timer = setInterval(sweep, L.sweepMs);
    if (timer.unref) timer.unref();
  }

  // 訂閱退出（取消、過期、撤銷）：先從表裡拿掉再叫 cancel()，被取消的工作（CANCELLED）就不會進可重取表
  function drop(sub, reason) {
    if (active.get(sub.id) !== sub) return;
    active.delete(sub.id);
    try { sub.job.cancel(); } catch { /* 已結束 */ }
    log.info(`[yakuru] ${ts()} 反白串流退出 reason=${reason} ${describe(sub)}`);
    stopTimerIfIdle();
  }

  function settle(sub, outcome) {
    if (closed || active.get(sub.id) !== sub) return; // 已退出：結果不保留
    active.delete(sub.id);
    const code = outcome.state === 'done' ? 'ok' : ((outcome.error && outcome.error.code) || 'ERROR');
    if (code !== 'CANCELLED') {
      kept.set(sub.id, { outcome, at: Date.now() });
      while (kept.size > L.maxKept) kept.delete(kept.keys().next().value);
    }
    log.info(`[yakuru] ${ts()} 反白串流結算 result=${code} ${describe(sub)}`);
    stopTimerIfIdle();
  }

  function sweep() {
    const now = Date.now();
    for (const sub of [...active.values()]) {
      if (now - sub.lastSeen > L.idleMs) drop(sub, 'idle');
    }
    for (const [id, k] of [...kept]) {
      if (now - k.at > L.keepMs) kept.delete(id);
    }
    stopTimerIfIdle();
  }

  // 保留一個進行中的位置（滿了回 null）。回 { issue(job) → id, release() }，兩者只能擇一呼叫一次。
  function reserve() {
    if (closed || active.size + reserved >= L.maxActive) return null;
    reserved += 1;
    let used = false;
    const take = () => {
      if (used) return false;
      used = true;
      reserved -= 1;
      return true;
    };
    return {
      release: () => { take(); },
      issue: (job) => {
        if (!take()) throw new Error('這個位置已經用過了');
        let id = randomId();
        while (active.has(id) || kept.has(id)) id = randomId();
        const now = Date.now();
        const sub = { id, job, t0: now, lastSeen: now, polls: 0, firstPartialMs: null };
        active.set(id, sub);
        // 一定掛上兩個處理：取消、關機、失敗都會讓 promise 失敗
        job.promise.then(
          (value) => settle(sub, { state: 'done', value }),
          (error) => settle(sub, { state: 'error', error }),
        );
        ensureTimer();
        return id;
      },
    };
  }

  // 交件回應送完：過期時間從這裡重新起算
  function arm(id) {
    const sub = active.get(id);
    if (sub) sub.lastSeen = Date.now();
  }

  // 回 { state:'pending', rev, text }｜{ state:'done', value }｜{ state:'error', error }｜{ state:'unknown' }
  function poll(id) {
    const sub = active.get(id);
    if (sub) {
      const now = Date.now();
      sub.lastSeen = now;
      sub.polls += 1;
      let p = { rev: 0, text: null };
      try { if (typeof sub.job.progress === 'function') p = sub.job.progress(); } catch { /* 當成沒有半截 */ }
      const text = typeof p.text === 'string' && p.text !== '' ? p.text : null;
      if (text !== null && sub.firstPartialMs === null) sub.firstPartialMs = now - sub.t0;
      return { state: 'pending', rev: p.rev, text };
    }
    const k = kept.get(id);
    if (k) return k.outcome;
    return { state: 'unknown' };
  }

  // 取消（reason：cancel｜disconnect）。進行中的退出共用工作；已結算的從可重取表拿掉。回 true／false（認不認得）。
  function cancel(id, reason = 'cancel') {
    const sub = active.get(id);
    if (sub) { drop(sub, reason); return true; }
    if (kept.delete(id)) { stopTimerIfIdle(); return true; }
    return false;
  }

  function close() {
    closed = true;
    if (timer) { clearInterval(timer); timer = null; }
    for (const sub of active.values()) { try { sub.job.cancel(); } catch { /* 已結束 */ } }
    active.clear();
    kept.clear();
  }

  const stats = () => ({ active: active.size, reserved, kept: kept.size, timer: timer !== null });

  return { reserve, arm, poll, cancel, close, stats, limits: L };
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
  partialTranslation,
  STREAM_LIMITS,
  STREAM_ID_RE,
  createSelectionStreams,
};
