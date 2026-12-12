'use strict';
// 字幕翻譯流程：驗證輸入 → 取一次設定 → 等隔離自檢 → 接上同鍵進行中的工作或新開一份
// （查快取 → 排隊呼叫 claude → 驗證輸出 → 寫快取與紀錄）。

const fs = require('node:fs');
const path = require('node:path');

const { makeKey } = require('./cache');
const { runClaudeJson } = require('./claude');
const { TARGET_LANGS } = require('./config');
const { HttpError } = require('./security');

const TASK = 'subtitles';
const PROMPT_VERSION = 'subtitles-v4';
const PROMPT_FILE = path.join(__dirname, 'prompts', `${PROMPT_VERSION}.md`);
const MAX_CUES = 600;
const MAX_TOTAL_CHARS = 60000;
const MAX_ID_LENGTH = 128;
const MAX_TITLE_LENGTH = 500;
const MAX_CONTEXT_ITEMS = 10;
const MAX_CONTEXT_CHARS = 2000;
const DEFAULT_TARGET_LANG = 'zh-TW';
// 人名對照表：字幕端點收的 glossary 欄位與對照表端點的輸出共用同一組上限（glossary.js 引用這裡，不反向引用）
const MAX_GLOSSARY_ENTRIES = 80;
const MAX_GLOSSARY_SOURCE_LENGTH = 60;
const MAX_GLOSSARY_TARGET_LENGTH = 80;
const BRACKET_RE = /[（）()]/;
const LINE_BREAK_RE = /[\r\n\u2028\u2029]/; // 與腳本端相同
// 設定 subtitles.thinking 為 false 時給子行程的環境變數：要求模型不思考（寫法同 webpage.js）
const THINKING_OFF_ENV = Object.freeze({ MAX_THINKING_TOKENS: '0' });

const LANG_NAMES = {
  'zh-TW': '繁體中文（台灣用語）',
  'zh-CN': '简体中文',
  en: 'English',
  ja: '日本語',
  ko: '한국어',
};

let systemPromptCache = null;
function loadSystemPrompt() {
  if (systemPromptCache === null) systemPromptCache = fs.readFileSync(PROMPT_FILE, 'utf8');
  return systemPromptCache;
}

const badRequest = (message) => new HttpError(400, 'INVALID_REQUEST', message);

// 前文（選填）：該段之前的幾句原文，只供模型理解稱呼與語氣。沒帶、null、空陣列都回 []。
// 每項只留 text（和 cues 一樣忽略多餘欄位）；超量回 400（不是 413：腳本本來就該守這個上限）。
function validateContext(context) {
  if (context === undefined || context === null) return [];
  if (!Array.isArray(context)) throw badRequest('context 必須是陣列');
  if (context.length > MAX_CONTEXT_ITEMS) {
    throw badRequest(`context 最多 ${MAX_CONTEXT_ITEMS} 句（收到 ${context.length} 句）`);
  }
  let total = 0;
  const out = context.map((c, i) => {
    if (c === null || typeof c !== 'object' || Array.isArray(c)) throw badRequest(`context[${i}] 必須是物件`);
    if (typeof c.text !== 'string' || c.text.length === 0) throw badRequest(`context[${i}].text 必須是非空字串`);
    total += c.text.length;
    return { text: c.text };
  });
  if (total > MAX_CONTEXT_CHARS) {
    throw badRequest(`context 合計最多 ${MAX_CONTEXT_CHARS} 字元（收到 ${total} 字元）`);
  }
  return out;
}

// 對照表裡的一個名字或譯名：去頭尾空白後非空、單行、不超過 max 字元 → 回傳去頭尾空白的值；否則 null。
function cleanGlossaryText(value, max) {
  if (typeof value !== 'string') return null;
  const s = value.trim();
  if (s === '' || s.length > max || LINE_BREAK_RE.test(s)) return null;
  return s;
}

// 作品名（選填）：省略、null、空字串都回 null；非字串或過長回 400。對照表端點共用。
function normalizeTitle(title) {
  if (title !== undefined && title !== null && (typeof title !== 'string' || title.length > MAX_TITLE_LENGTH)) {
    throw badRequest(`title 必須是字串（最長 ${MAX_TITLE_LENGTH} 字元）`);
  }
  return typeof title === 'string' && title !== '' ? title : null;
}

// 目標語言（選填）：省略、null 用預設值；不在清單內回 400。對照表端點共用。
function normalizeTargetLang(targetLang) {
  const lang = targetLang === undefined || targetLang === null ? DEFAULT_TARGET_LANG : targetLang;
  if (!TARGET_LANGS.includes(lang)) throw badRequest(`targetLang 必須是下列其中之一：${TARGET_LANGS.join('、')}`);
  return lang;
}

// 人名對照表（選填）：用戶端送來的，所以在這裡重新驗一次（不因為是本伺服器產生的就信任）。
// 沒帶、null、空陣列都回 []；正規化成只留 source／target（去頭尾空白）、依 source 排序。錯誤訊息只講第幾筆。
function validateGlossary(glossary) {
  if (glossary === undefined || glossary === null) return [];
  if (!Array.isArray(glossary)) throw badRequest('glossary 必須是陣列');
  if (glossary.length > MAX_GLOSSARY_ENTRIES) {
    throw badRequest(`glossary 最多 ${MAX_GLOSSARY_ENTRIES} 筆（收到 ${glossary.length} 筆）`);
  }
  const seen = new Set();
  const out = glossary.map((g, i) => {
    if (g === null || typeof g !== 'object' || Array.isArray(g)) throw badRequest(`glossary[${i}] 必須是物件`);
    const source = cleanGlossaryText(g.source, MAX_GLOSSARY_SOURCE_LENGTH);
    if (source === null) {
      throw badRequest(`glossary[${i}].source 必須是去頭尾空白後非空、單行、最長 ${MAX_GLOSSARY_SOURCE_LENGTH} 字元的字串`);
    }
    const target = cleanGlossaryText(g.target, MAX_GLOSSARY_TARGET_LENGTH);
    if (target === null) {
      throw badRequest(`glossary[${i}].target 必須是去頭尾空白後非空、單行、最長 ${MAX_GLOSSARY_TARGET_LENGTH} 字元的字串`);
    }
    if (BRACKET_RE.test(target)) throw badRequest(`glossary[${i}].target 不可含括號`);
    if (seen.has(source)) throw badRequest(`glossary[${i}].source 與前面重複`);
    seen.add(source);
    return { source, target };
  });
  return out.sort((a, b) => (a.source < b.source ? -1 : a.source > b.source ? 1 : 0));
}

// 驗證請求並正規化。回傳 { cues, title, targetLang, context, glossary }；不合法時丟 HttpError。
function validateRequest(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) throw badRequest('請求內容必須是 JSON 物件');
  const { cues, title, targetLang } = body;
  if (!Array.isArray(cues)) throw badRequest('cues 必須是陣列');
  if (cues.length > MAX_CUES) {
    throw new HttpError(413, 'PAYLOAD_TOO_LARGE', `一次最多 ${MAX_CUES} 句字幕（收到 ${cues.length} 句）`);
  }
  const seen = new Set();
  let totalChars = 0;
  const out = cues.map((c, i) => {
    if (c === null || typeof c !== 'object' || Array.isArray(c)) throw badRequest(`cues[${i}] 必須是物件`);
    const { id, text } = c;
    const idOk = (typeof id === 'string' && id.length > 0 && id.length <= MAX_ID_LENGTH) || Number.isSafeInteger(id);
    if (!idOk) throw badRequest(`cues[${i}].id 必須是非空字串（最長 ${MAX_ID_LENGTH} 字元）或整數`);
    if (typeof text !== 'string') throw badRequest(`cues[${i}].text 必須是字串`);
    const key = String(id);
    if (seen.has(key)) throw badRequest(`cues[${i}].id 重複：${key}`);
    seen.add(key);
    totalChars += text.length;
    return { id, text };
  });
  if (totalChars > MAX_TOTAL_CHARS) {
    throw new HttpError(413, 'PAYLOAD_TOO_LARGE', `字幕總字數超過 ${MAX_TOTAL_CHARS} 字元上限`);
  }
  const normTitle = normalizeTitle(title);
  const lang = normalizeTargetLang(targetLang);
  const context = validateContext(body.context);
  const glossary = validateGlossary(body.glossary);
  return { cues: out, title: normTitle, targetLang: lang, context, glossary };
}

// 快取鍵的輸入：沒有前文／對照表時不放 context／glossary 鍵（undefined 會被 stableStringify 略過），
// 所以「沒帶」與「空陣列」是同一把鍵，形狀也和加這兩個欄位之前相同。
// thinking 同理：開著（預設）時不放鍵，鍵與加開關之前逐字相同；關著才多一個 thinking:false。
function cacheInput(req, thinking = true) {
  return {
    cues: req.cues,
    title: req.title,
    targetLang: req.targetLang,
    context: req.context && req.context.length ? req.context : undefined,
    glossary: req.glossary && req.glossary.length ? req.glossary : undefined,
    thinking: thinking === false ? false : undefined,
  };
}

// 模型輸出必須與輸入逐句對應（數量、順序、id）。
// 錯誤訊息會進重試提示（在 </input> 之外），所以只講第幾句、數量與「應為」的 id，不帶模型回傳的內容。
function makeOutputValidator(cues) {
  return (data) => {
    if (!data || typeof data !== 'object' || !Array.isArray(data.cues)) throw new Error('輸出缺少 cues 陣列');
    if (data.cues.length !== cues.length) {
      throw new Error(`句數不符：輸入 ${cues.length} 句，輸出 ${data.cues.length} 句`);
    }
    data.cues.forEach((c, i) => {
      const expected = String(cues[i].id);
      if (!c || typeof c !== 'object') throw new Error(`第 ${i + 1} 句不是物件`);
      if (String(c.id) !== expected) throw new Error(`第 ${i + 1} 句 id 不符：應為 "${expected}"`);
      if (typeof c.text !== 'string') throw new Error(`第 ${i + 1} 句（id "${expected}"）缺少 text 字串`);
    });
  };
}

// 不可信資料（字幕、前文、作品名、對照表、說話者）只放在使用者訊息裡，用 JSON 呈現。
// 把每個 < 寫成 JSON 的 unicode 跳脫（仍是合法 JSON、JSON.parse 還原後字面不變），
// 內容就無法偽造出 </input>、<context>、<glossary> 之類的區塊標記。兩支提示詞共用。
function safeJson(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

function contextBlock(context) {
  return ['<context>', safeJson(context.map((c) => c.text)), '</context>'];
}

function buildPrompt({ cues, title, targetLang, context, glossary }) {
  const input = { targetLang, title, cues: cues.map((c) => ({ id: String(c.id), text: c.text })) };
  const hasContext = Array.isArray(context) && context.length > 0;
  const hasGlossary = Array.isArray(glossary) && glossary.length > 0;
  const lines = [
    `請把 <input> 中的字幕翻譯成「${LANG_NAMES[targetLang] || targetLang}」（targetLang = ${targetLang}），依照系統指示只輸出 JSON。`,
  ];
  if (hasContext) {
    lines.push('<context> 是緊接在這段字幕之前的前文，只供理解上下文（稱呼、語氣、指代），不要翻譯、不要輸出、不要算進回傳的句數。');
    lines.push(...contextBlock(context));
  }
  if (hasGlossary) {
    lines.push('<glossary> 是這部影片的人名譯名對照表：source 出現在括號標記或台詞裡時，一律用對應的 target；不要輸出這個區塊。');
    lines.push('<glossary>', safeJson(glossary.map((g) => ({ source: g.source, target: g.target }))), '</glossary>');
  }
  lines.push('<input>', safeJson(input), '</input>');
  return lines.join('\n');
}

function ts() {
  return new Date().toISOString();
}

// 上下文大小：異常變大（數百 → 數萬）代表使用者設定又滲進子程序了
function formatUsage(envelope) {
  const u = envelope && envelope.usage;
  if (!u || typeof u !== 'object') return '';
  const num = (v) => (Number.isFinite(v) ? v : 0);
  const input = num(u.input_tokens) + num(u.cache_read_input_tokens) + num(u.cache_creation_input_tokens);
  return ` inputTokens=${input} outputTokens=${num(u.output_tokens)}`;
}

// 同鍵進行中工作表：作用域是佇列（每個伺服器實例、每個測試各自一份），不開放外部注入。
// entry = { key, started, settled, urgent, urgentWaiters, waiters: Set<{ resolve, reject }>, job }
// urgent：進佇列時是否插隊（佇列工作建立前被升級時先記在這裡，enqueue 當下才讀）。
// urgentWaiters：仍在等的 urgent 等待者有幾位（每位最多算 1）；取消到歸零且還沒開始 → 降回一般順序。
const inflightByQueue = new WeakMap();
function getInflightMap(queue) {
  let map = inflightByQueue.get(queue);
  if (!map) {
    map = new Map();
    inflightByQueue.set(queue, map);
  }
  return map;
}

const errorInfo = (err) => ({ code: err.code || 'INTERNAL_ERROR', message: err.message });

// 把共用工作升為優先：還沒進佇列 → 記旗標；排隊中 → 佇列 promote；已開始或已結束 → false
function promoteEntry(entry) {
  if (entry.settled || entry.started) return false;
  entry.urgent = true;
  return entry.job ? entry.job.promote() : true;
}

// 最後一位 urgent 等待者離開：還沒開始的共用工作降回一般（排隊中 → 佇列 demote 回到原本的位置）
function demoteEntry(entry) {
  if (entry.settled || entry.started) return;
  entry.urgent = false;
  if (entry.job) entry.job.demote();
}

// 結算一個共用工作：先從表裡收掉（只收自己），再把結果或錯誤發給仍在等的每一位。可重入。
function settleEntry(inflight, entry, ok, value) {
  entry.settled = true;
  if (inflight.get(entry.key) === entry) inflight.delete(entry.key);
  const waiters = [...entry.waiters];
  entry.waiters.clear();
  for (const w of waiters) {
    if (ok) w.resolve(value);
    else w.reject(value);
  }
}

// 一個共用工作只跑一次：讀快取 →（沒命中且還有人在等）排隊呼叫 claude → 寫快取 → 結算。
// 結果形狀 { data, cached, retried, durationMs }；history 只記一筆。整段不丟出、不留未處理的拒絕。
async function runSharedJob(entry, ctx) {
  const { req, key, model, thinking, timeoutMs, promptVersion, count, store, cache, queue, history, log, ensureIsolation, runClaude, claudeOptions, inflight } = ctx;
  const t0 = Date.now();
  let recorded = false;
  const record = (row) => {
    if (recorded) return;
    recorded = true;
    history.add({ task: TASK, model, count, ...row });
  };
  const validate = makeOutputValidator(req.cues);
  try {
    let hit = null;
    try {
      hit = await cache.get(key);
    } catch (e) {
      // 快取只是加速：讀不到（例如檔案被鎖住）就當作沒有快取，與寫入端一樣盡力而為
      log.warn(`[yakuru] ${ts()} 警告：讀取快取失敗，當作沒有快取：${e.message}`);
    }
    let usable = false;
    if (hit) {
      usable = true;
      try { validate(hit.data); } catch { usable = false; }
    }
    // 「還有沒有人在等」與「收掉 entry」在同一個同步區段：中間沒有 await，後到的請求不會接上已收掉的工作
    if (entry.waiters.size === 0) {
      settleEntry(inflight, entry, true, null); // 全部在讀快取期間取消了：不進佇列、不記紀錄
      return;
    }
    if (usable) {
      const durationMs = Date.now() - t0;
      const q = queue.getStats();
      log.info(`[yakuru] ${ts()} 翻譯命中快取 task=${TASK} model=${model} cues=${count} cached=true active=${q.active} pending=${q.pending}`);
      record({ durationMs, cached: true, retried: false, ok: true });
      settleEntry(inflight, entry, true, { data: hit.data, cached: true, retried: false, durationMs });
      return;
    }

    entry.job = queue.enqueue(async () => {
      entry.started = true;
      const start = Date.now();
      const q = queue.getStats();
      log.info(`[yakuru] ${ts()} 翻譯開始 task=${TASK} model=${model} cues=${count} cached=false active=${q.active} pending=${q.pending}`);
      try {
        // 排隊期間自檢結果可能已改變（例如 CLI 更新後重檢不通過）：啟動 claude 前再確認一次
        if (ensureIsolation) await ensureIsolation();
        const runOpts = {
          ...claudeOptions,
          prompt: buildPrompt(req),
          model,
          timeoutMs,
          config: store.get(), // 只用來解析 claude 啟動方式（claude 區塊不經網頁修改）
          validate,
          systemPrompt: loadSystemPrompt(),
          // 刻意不傳 jsonSchema（不加 --json-schema）：帶了 CLI 內部每次多跑一輪；格式由系統提示要求、makeOutputValidator 自驗
        };
        // 思考開關看請求送出當下的快照（與快取鍵一致），不看這裡的 store.get()；呼叫端 env 的其他鍵保留
        if (!thinking) runOpts.env = { ...claudeOptions.env, ...THINKING_OFF_ENV };
        const res = await runClaude(runOpts);
        const durationMs = Date.now() - start;
        const data = { cues: res.data.cues.map((c) => ({ id: String(c.id), text: c.text })) };
        try {
          await cache.set(key, { task: TASK, model, promptVersion, data });
        } catch (e) {
          log.warn(`[yakuru] ${ts()} 警告：寫入快取失敗：${e.message}`);
        }
        log.info(`[yakuru] ${ts()} 翻譯結束 task=${TASK} model=${model} durationMs=${durationMs} result=ok retried=${res.retried}${formatUsage(res.rawEnvelope)}`);
        record({ durationMs, cached: false, retried: res.retried, ok: true });
        return { data, cached: false, retried: res.retried, durationMs };
      } catch (err) {
        const durationMs = Date.now() - start;
        log.info(`[yakuru] ${ts()} 翻譯結束 task=${TASK} model=${model} durationMs=${durationMs} result=${err.code || 'ERROR'} retried=${Boolean(err.retried)}`);
        record({ durationMs, cached: false, retried: Boolean(err.retried), ok: false, error: errorInfo(err) });
        throw err;
      }
    }, { urgent: entry.urgent });
    // cache.set 在 taskFn 裡完成之後才走到這裡收掉 entry：後到的請求不是接上 entry，就是讀得到快取
    const value = await entry.job.promise;
    settleEntry(inflight, entry, true, value);
  } catch (err) {
    // CANCELLED：最後一位等待者取消了排隊中的工作（各筆的「翻譯取消」log 由各自請求記），不記紀錄
    if (err.code !== 'CANCELLED' && !recorded) {
      // 還沒進 taskFn 就失敗（QUEUE_FULL／SHUTTING_DOWN 等）
      try {
        log.info(`[yakuru] ${ts()} 翻譯未執行 task=${TASK} model=${model} cues=${count} result=${err.code || 'ERROR'}`);
        record({ durationMs: Date.now() - t0, cached: false, retried: false, ok: false, error: errorInfo(err) });
      } catch { /* 記錄失敗也要結算，否則 entry 會永遠留在表裡 */ }
    }
    settleEntry(inflight, entry, false, err);
  } finally {
    // 保險：任何意外路徑都不留下佔著鍵的 entry 或沒被結算的等待者
    if (!entry.settled) settleEntry(inflight, entry, false, Object.assign(new Error('翻譯共用工作意外結束'), { code: 'INTERNAL_ERROR' }));
  }
}

// deps: { store, cache, queue, history, log, ensureIsolation, runClaude, claudeOptions }
// opts: { urgent }——urgent 的工作在佇列裡插隊（可臨時多跑 1 個，見 queue.js）。
// 回傳 { promise, cancel, promote }；promise 成功值為 { cues, cached, retried, durationMs }。
// promote() 把這筆所在的共用工作升為優先（只對還沒開始的有效，回傳是否仍可能生效）。
// 輸入不合法時同步丟 HttpError（不進紀錄）。
// 同一個佇列上、快取鍵相同且正在讀快取／排隊／執行的請求共用同一份工作（只啟動一次 claude、只記一筆紀錄）；
// 帶 urgent 的請求接上還沒開始的共用工作時會把它升級。
function translateSubtitles(body, deps, opts = {}) {
  const req = validateRequest(body);
  const { store, cache, queue, history, ensureIsolation, claudeOptions = {} } = deps;
  const runClaude = deps.runClaude || runClaudeJson;
  const log = deps.log || { info: (...a) => console.log(...a), warn: (...a) => console.warn(...a) };

  // 一筆請求只取一次設定：之後全部用這一份
  const settings = store.get();
  // deps.engine：server.js 在 Claude Code 沒裝／沒登入時暫時改用的引擎（plans/yakuru-claude-onboarding.md；不改設定檔）；沒給＝照設定
  const model = deps.engine || settings.models.subtitles;
  const timeoutMs = settings.timeouts.subtitles * 1000;
  // 本機 PLaMo：不經 Claude 隔離自檢、不進 Claude 的佇列；思考開關不適用（plans/imt-lite-plamo-all.md）。
  // 延遲載入 plamo-translate.js：它間接引用本模組（避免循環引用時拿到未完成的 exports）
  if (model === 'plamo' && req.cues.length) return translateSubtitlesPlamo(req, deps, { settings, timeoutMs, log, urgent: opts.urgent === true });
  // Google 翻譯（plans/yakuru-google-all-tasks.md 3.4）：同樣不經 Claude 隔離自檢與佇列；前文、人名對照表、思考都不用
  if (model === 'google' && req.cues.length) return translateSubtitlesGoogle(req, deps, { timeoutMs, log });
  // 只有明確設成 false 才關（舊設定沒有這個鍵 → 照舊不干預）
  const thinking = !(settings.subtitles && settings.subtitles.thinking === false);
  const promptVersion = PROMPT_VERSION;
  const count = req.cues.length;

  if (count === 0) {
    return { promise: Promise.resolve({ cues: [], cached: false, retried: false, durationMs: 0 }), cancel: () => false, promote: () => false };
  }

  // 快取鍵只看快照模型、思考開關、提示詞版本與輸入：同步算好（進行中工作表也用這把鍵，兩種模式不共用）
  const key = makeKey({ task: TASK, model, promptVersion, input: cacheInput(req, thinking) });
  const inflight = getInflightMap(queue);

  let cancelled = false;
  let entry = null;
  let waiter = null;
  let urgent = opts.urgent === true; // 還沒接上共用工作前被 promote() 也記在這裡
  const cancelledError = () => Object.assign(new Error('排隊中的翻譯已取消（用戶端已中斷連線）'), { code: 'CANCELLED' });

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
        if (urgent) {
          entry.urgentWaiters += 1;
          promoteEntry(entry);
        }
        const q = queue.getStats();
        log.info(`[yakuru] ${ts()} 翻譯共用進行中工作 task=${TASK} model=${model} cues=${count} started=${entry.started} waiters=${entry.waiters.size} active=${q.active} pending=${q.pending}`);
      } else {
        entry = { key, started: false, settled: false, urgent, urgentWaiters: urgent ? 1 : 0, waiters: new Set([waiter]), job: null };
        inflight.set(key, entry);
        runSharedJob(entry, {
          req, key, model, thinking, timeoutMs, promptVersion, count, store, cache, queue, history, log,
          ensureIsolation, runClaude, claudeOptions, inflight,
        }).catch((e) => log.warn(`[yakuru] ${ts()} 警告：翻譯共用工作意外錯誤：${e && e.message}`));
      }

      const shared = await waited;
      return {
        cues: req.cues.map((c, i) => ({ id: c.id, text: shared.data.cues[i].text })),
        cached: shared.cached,
        retried: shared.retried,
        durationMs: shared.durationMs,
      };
    } catch (err) {
      if (err.code === 'CANCELLED') {
        log.info(`[yakuru] ${ts()} 翻譯取消 task=${TASK} model=${model} cues=${count}（排隊中用戶端已中斷連線）`);
      } else if (!entry) {
        // 接上共用工作之前就失敗（隔離自檢不通過、伺服器關閉中）：逐筆記錄
        log.info(`[yakuru] ${ts()} 翻譯未執行 task=${TASK} model=${model} cues=${count} result=${err.code || 'ERROR'}`);
        history.add({ task: TASK, model, count, durationMs: Date.now() - t0, cached: false, retried: false, ok: false, error: errorInfo(err) });
      }
      // 接上之後的失敗已由共用工作記過一筆
      throw err;
    }
  })();

  const cancel = () => {
    if (cancelled) return false; // 同一筆取消第二次：不可再動共用工作
    if (!entry) { cancelled = true; return true; } // 還在等自檢：進共用表前會檢查
    if (entry.settled || entry.started) return false; // 執行中：照常跑完、寫快取、服務其他等待者
    if (!entry.waiters.has(waiter)) return false;
    const last = entry.waiters.size === 1;
    if (last && entry.job && !entry.job.cancel()) return false;
    entry.waiters.delete(waiter);
    cancelled = true;
    if (urgent) {
      entry.urgentWaiters -= 1;
      if (entry.urgentWaiters === 0) demoteEntry(entry);
    }
    // 最後一位且佇列工作剛被取消：同步收掉 entry，緊接著送來的同鍵請求才不會接上這個已取消的工作
    if (last && entry.job) settleEntry(inflight, entry, true, null);
    waiter.reject(cancelledError());
    return true;
  };

  const promote = () => {
    if (cancelled) return false;
    if (!entry) { urgent = true; return true; } // 還在等自檢：接上或登記共用工作時套用
    if (!urgent) { urgent = true; entry.urgentWaiters += 1; } // 同一筆升級兩次只算一位
    return promoteEntry(entry);
  };

  return { promise, cancel, promote };
}

// 影片字幕走本機 PLaMo（models.subtitles＝'plamo'）：
// - 快取鍵：model 'plamo'、輸入同 Claude 路徑（字幕、作品名、目標語言、人名對照表），前文換成實際送進推論的那幾句（plamoContextOf），
//   再加詞彙表指紋，不含思考開關（修訂 8）。
// - 逐句送 deps.plamo，帶前 2 句的原文＋譯文當上下文（這一段的第一句用送來的前文最後 2 句，先翻過）；
//   人名對照表（請求的 glossary，Claude 產生）當詞彙表放最前面。
//   空白句原樣；一句翻不出來（已重試過）→ 那句顯示原文、整段不寫快取（下次可重試）；行程無法使用、整個請求逾時（timeouts.subtitles）、
//   取消、排隊滿 → 整段失敗（錯誤帶 status，server 照常回應）。
// 譯文檢查（plans/imt-lite-plamo-quality.md）：推論時一句判壞（PLAMO_INVALID，非致命）→ 那句顯示原文、整段不寫快取；
// 讀快取時逐句跑同一個檢查（checkCachedPlamo，詞條＝請求的人名對照表＋使用者詞彙表），有一句壞就整段當沒命中、重翻
// （log event=plamo-cache-invalid reason=…）。
// 回傳形狀與 Claude 路徑相同：{ cues, cached, retried, durationMs }；紀錄記一筆（model 'plamo'）。
// PLaMo 用的前文：送來的前文（原文）取最後 PLAMO_CONTEXT_ITEMS 句、合計不超過 PLAMO_CONTEXT_MAX_CHARS 字（從最後一句往前取，
// 放不下就停；最後一句本身就太長 → 不帶前文）。這幾句先翻（譯文不回傳），當這一段第一句的上下文
const PLAMO_CONTEXT_ITEMS = 2;
const PLAMO_CONTEXT_MAX_CHARS = 200;
function plamoContextOf(context) {
  const list = Array.isArray(context) ? context : [];
  const out = [];
  let total = 0;
  for (let i = list.length - 1; i >= 0 && out.length < PLAMO_CONTEXT_ITEMS; i--) {
    const text = list[i].text;
    if (total + text.length > PLAMO_CONTEXT_MAX_CHARS) break;
    out.unshift({ text });
    total += text.length;
  }
  return out;
}

function translateSubtitlesPlamo(req, deps, { settings, timeoutMs, log, urgent }) {
  const { glossaryFingerprint, plamoGlossaryOf, httpError, isFatal, checkCachedPlamo } = require('./plamo-translate');
  const { cache, history } = deps;
  const model = 'plamo';
  const count = req.cues.length;
  // 快取鍵用實際送進推論的前文（不是送來的整份前文）
  const usedContext = plamoContextOf(req.context);
  const key = makeKey({ task: TASK, model, promptVersion: PROMPT_VERSION, input: { ...cacheInput({ ...req, context: usedContext }, true), plamoGlossary: glossaryFingerprint(settings) } });
  const validate = makeOutputValidator(req.cues);
  let session = null;
  let cancelled = false;
  let finished = false;
  let promoted = urgent;
  const promise = (async () => {
    const t0 = Date.now();
    try {
      let hit = null;
      try { hit = await cache.get(key); } catch (e) { log.warn(`[yakuru] ${ts()} 警告：讀取快取失敗，當作沒有快取：${e && e.code}`); }
      if (hit) { try { validate(hit.data); } catch { hit = null; } }
      if (hit) {
        const glossary = [...(Array.isArray(req.glossary) ? req.glossary : []), ...plamoGlossaryOf(settings)];
        for (let i = 0; i < req.cues.length && hit; i++) {
          const src = req.cues[i].text;
          if (src.trim() === '') continue;
          const v = checkCachedPlamo({ src, dst: hit.data.cues[i].text, targetLang: req.targetLang, glossary });
          if (!v.ok) {
            log.warn(`[yakuru] ${ts()} 影片字幕 task=${TASK} model=${model} event=plamo-cache-invalid reason=${v.reason}（快取裡有一句譯文沒通過檢查，整段當沒命中、重翻）`);
            hit = null;
          }
        }
      }
      if (cancelled) throw Object.assign(new Error('cancelled'), { code: 'CANCELLED' });
      if (hit) {
        finished = true;
        const durationMs = Date.now() - t0;
        log.info(`[yakuru] ${ts()} 翻譯命中快取 task=${TASK} model=${model} cues=${count} cached=true`);
        history.add({ task: TASK, model, count, durationMs, cached: true, retried: false, ok: true });
        return { cues: req.cues.map((c, i) => ({ id: c.id, text: hit.data.cues[i].text })), cached: true, retried: false, durationMs };
      }
      if (!deps.plamo) throw Object.assign(new Error('no plamo'), { code: 'PLAMO_MISSING' });
      session = deps.plamo.begin({ caller: TASK, timeoutMs, urgent: promoted, glossary: plamoGlossaryOf(settings), settings }); // 與指紋同一份設定快照（詞彙表與模型）
      if (cancelled) session.cancel();
      const out = [];
      let retried = false;
      let fallback = 0;
      const recent = [];
      let contextFailed = false;
      try {
        // 前文先翻（只當上下文，譯文不回傳）；翻不出來就不帶那句，而且這段不寫快取（快取鍵含那句前文，寫了之後命中就不會重試）
        for (const c of usedContext) {
          try {
            const r = await session.translate(c.text, { targetLang: req.targetLang, history: recent.slice(-2), extraGlossary: req.glossary });
            recent.push({ src: c.text, dst: r.dst });
          } catch (e) {
            if (isFatal(e)) throw e;
            contextFailed = true;
          }
        }
        for (const c of req.cues) {
          if (c.text.trim() === '') { out.push(c.text); continue; }
          let r;
          try {
            r = await session.translate(c.text, { targetLang: req.targetLang, history: recent.slice(-2), extraGlossary: req.glossary });
          } catch (e) {
            if (isFatal(e)) throw e;
            fallback += 1;
            out.push(c.text);
            continue;
          }
          retried = retried || r.retried;
          out.push(r.dst);
          recent.push({ src: c.text, dst: r.dst });
        }
      } finally {
        session.end();
      }
      const data = { cues: req.cues.map((c, i) => ({ id: String(c.id), text: out[i] })) };
      if (fallback === 0 && !contextFailed) {
        try {
          await cache.set(key, { task: TASK, model, promptVersion: PROMPT_VERSION, data });
        } catch (e) {
          log.warn(`[yakuru] ${ts()} 警告：寫入快取失敗：${e && e.code}`);
        }
      }
      finished = true;
      const durationMs = Date.now() - t0;
      log.info(`[yakuru] ${ts()} 翻譯結束 task=${TASK} model=${model} cues=${count} durationMs=${durationMs} result=ok retried=${retried} fallback=${fallback} contextFailed=${contextFailed}`);
      history.add({ task: TASK, model, count, durationMs, cached: false, retried, ok: true });
      return { cues: req.cues.map((c, i) => ({ id: c.id, text: out[i] })), cached: false, retried, durationMs };
    } catch (err) {
      finished = true;
      const e = httpError(err);
      if (e.code === 'CANCELLED') {
        log.info(`[yakuru] ${ts()} 翻譯取消 task=${TASK} model=${model} cues=${count}（用戶端已中斷連線）`);
      } else {
        log.info(`[yakuru] ${ts()} 翻譯結束 task=${TASK} model=${model} cues=${count} durationMs=${Date.now() - t0} result=${e.code}`);
        history.add({ task: TASK, model, count, durationMs: Date.now() - t0, cached: false, retried: e.retried, ok: false, error: errorInfo(e) });
      }
      throw e;
    }
  })();
  const cancel = () => {
    if (cancelled || finished) return false;
    cancelled = true;
    if (session) session.cancel();
    return true;
  };
  const promote = () => {
    if (cancelled || finished) return false;
    promoted = true;
    if (session) session.promote();
    return true;
  };
  return { promise, cancel, promote };
}

// 影片字幕走 Google 翻譯（models.subtitles＝'google'）：骨架同 translateSubtitlesPlamo。
// - 快取鍵：model 'google'、只有 cues（含 id）與 targetLang——title、context、glossary、thinking 都不送 Google，不進鍵。
// - 空白句原樣；其餘整段一次送（google-text.js 依序切塊），不帶 urgent（等名額時讓直播、反白先），promote() 回 false。
// - 某句譯文空白或解不回來 → 那句顯示原文、整段不寫快取（同 PLaMo）。
// - 整批錯誤 → 帶 status 的錯誤（googleHttpError）；不改用別的引擎。取消＝中止在途或排隊中的 Google 請求。紀錄記 model 'google'。
function translateSubtitlesGoogle(req, deps, { timeoutMs, log }) {
  // 延遲載入：google-text.js 不引用本模組，但和 PLaMo 一樣保持「本模組被 require 時不拉其他翻譯層」
  const { translatePlain } = require('./google-text');
  const { cache, history } = deps;
  const model = 'google';
  const count = req.cues.length;
  const key = makeKey({ task: TASK, model, promptVersion: PROMPT_VERSION, input: { cues: req.cues, targetLang: req.targetLang } });
  const validate = makeOutputValidator(req.cues);
  const ctl = new AbortController();
  let cancelled = false;
  let finished = false;
  const promise = (async () => {
    const t0 = Date.now();
    try {
      let hit = null;
      try { hit = await cache.get(key); } catch (e) { log.warn(`[yakuru] ${ts()} 警告：讀取快取失敗，當作沒有快取：${e && e.code}`); }
      if (hit) { try { validate(hit.data); } catch { hit = null; } }
      if (cancelled) throw Object.assign(new Error('cancelled'), { code: 'CANCELLED' });
      if (hit) {
        finished = true;
        const durationMs = Date.now() - t0;
        log.info(`[yakuru] ${ts()} 翻譯命中快取 task=${TASK} model=${model} cues=${count} cached=true`);
        history.add({ task: TASK, model, count, durationMs, cached: true, retried: false, ok: true });
        return { cues: req.cues.map((c, i) => ({ id: c.id, text: hit.data.cues[i].text })), cached: true, retried: false, durationMs };
      }
      const stats = { pa: 0, free: 0, fallbacks: 0 };
      const got = await translatePlain(deps.google, req.cues.map((c) => c.text), { targetLang: req.targetLang, signal: ctl.signal, timeoutMs, stats });
      let fallback = 0;
      const out = req.cues.map((c, i) => {
        if (c.text.trim() === '') return c.text;
        if (got[i] === null) { fallback += 1; return c.text; }
        return got[i];
      });
      const data = { cues: req.cues.map((c, i) => ({ id: String(c.id), text: out[i] })) };
      if (fallback === 0) {
        try {
          await cache.set(key, { task: TASK, model, promptVersion: PROMPT_VERSION, data });
        } catch (e) {
          log.warn(`[yakuru] ${ts()} 警告：寫入快取失敗：${e && e.code}`);
        }
      }
      finished = true;
      const durationMs = Date.now() - t0;
      log.info(`[yakuru] ${ts()} 翻譯結束 task=${TASK} model=${model} cues=${count} durationMs=${durationMs} result=ok retried=false fallback=${fallback} googleReqs=${stats.pa + stats.free}`);
      history.add({ task: TASK, model, count, durationMs, cached: false, retried: false, ok: true });
      return { cues: req.cues.map((c, i) => ({ id: c.id, text: out[i] })), cached: false, retried: false, durationMs };
    } catch (err) {
      finished = true;
      const e = googleHttpError(cancelled ? { code: 'CANCELLED' } : err);
      if (e.code === 'CANCELLED') {
        log.info(`[yakuru] ${ts()} 翻譯取消 task=${TASK} model=${model} cues=${count}（用戶端已中斷連線）`);
      } else {
        log.info(`[yakuru] ${ts()} 翻譯結束 task=${TASK} model=${model} cues=${count} durationMs=${Date.now() - t0} result=${e.code}`);
        history.add({ task: TASK, model, count, durationMs: Date.now() - t0, cached: false, retried: false, ok: false, error: errorInfo(e) });
      }
      throw e;
    }
  })();
  const cancel = () => {
    if (cancelled || finished) return false;
    cancelled = true;
    ctl.abort();
    return true;
  };
  return { promise, cancel, promote: () => false };
}

// Google 路線的錯誤 → 帶 status 的新 Error（固定訊息）：GOOGLE_* 用 GOOGLE_PUBLIC；TIMEOUT／QUEUE_FULL／SHUTTING_DOWN 用
// plamo-translate.js 的 httpError（同一張表）；CANCELLED 不帶 status；其他 → 500 INTERNAL_ERROR
function googleHttpError(err) {
  const { GOOGLE_PUBLIC } = require('./google-text');
  const code = err && typeof err.code === 'string' ? err.code : '';
  if (Object.prototype.hasOwnProperty.call(GOOGLE_PUBLIC, code)) {
    const [status, message] = GOOGLE_PUBLIC[code];
    return Object.assign(new Error(message), { code, status, retried: false });
  }
  const { httpError } = require('./plamo-translate');
  return httpError(err);
}

module.exports = {
  TASK,
  PROMPT_VERSION,
  MAX_CUES,
  MAX_TOTAL_CHARS,
  MAX_CONTEXT_ITEMS,
  MAX_CONTEXT_CHARS,
  LANG_NAMES,
  MAX_TITLE_LENGTH,
  MAX_GLOSSARY_ENTRIES,
  MAX_GLOSSARY_SOURCE_LENGTH,
  MAX_GLOSSARY_TARGET_LENGTH,
  BRACKET_RE,
  cleanGlossaryText,
  ts,
  formatUsage,
  settleEntry,
  safeJson,
  normalizeTitle,
  normalizeTargetLang,
  validateRequest,
  validateGlossary,
  cacheInput,
  makeOutputValidator,
  buildPrompt,
  translateSubtitles,
};
