'use strict';
// 人名對照表：把一集字幕裡的說話者清單交給 claude，產生「原名 → 譯名」對照表（一次呼叫、可快取、同鍵進行中共用）。
// 流程與 subtitles.js 的 translateSubtitles 同一個模式：驗證輸入 → 取一次設定 → 等隔離自檢 →
// 接上同鍵進行中的工作或新開一份（查快取 → 排隊呼叫 claude → 驗證輸出 → 寫快取）。不寫 history。
// log 只記數量與耗時，不記名字與作品名。
// 只引用 subtitles.js（不反向引用），共用的上限與檢查都定義在那裡。

const fs = require('node:fs');
const path = require('node:path');

const { makeKey } = require('./cache');
const { runClaudeJson } = require('./claude');
const { HttpError } = require('./security');
const {
  LANG_NAMES, MAX_GLOSSARY_ENTRIES, MAX_GLOSSARY_SOURCE_LENGTH, MAX_GLOSSARY_TARGET_LENGTH, BRACKET_RE,
  cleanGlossaryText, ts, formatUsage, settleEntry, safeJson, normalizeTitle, normalizeTargetLang,
} = require('./subtitles');

const TASK = 'subtitles-glossary';
const PROMPT_VERSION = 'glossary-v1';
const PROMPT_FILE = path.join(__dirname, 'prompts', `${PROMPT_VERSION}.md`);
const MAX_SPEAKERS = MAX_GLOSSARY_ENTRIES;          // 80（去重前檢查）
const MAX_SPEAKER_LENGTH = MAX_GLOSSARY_SOURCE_LENGTH; // 60
const MAX_SPEAKERS_CHARS = 3000;
const GLOSSARY_MAX_TIMEOUT_MS = 30000; // 只是 claude 執行的上限；開播前整體等多久由腳本決定
// 影片字幕選了本機 PLaMo（models.subtitles＝'plamo'）時，人名對照表仍要 Claude 產生（要理解上下文抽人名）：固定改用這個模型，
// 快取鍵也用它（plans/imt-lite-plamo-all.md 修訂 2）
const GLOSSARY_FALLBACK_MODEL = 'sonnet';

let systemPromptCache = null;
function loadSystemPrompt() {
  if (systemPromptCache === null) systemPromptCache = fs.readFileSync(PROMPT_FILE, 'utf8');
  return systemPromptCache;
}

const badRequest = (message) => new HttpError(400, 'INVALID_REQUEST', message);
const byCodeUnit = (a, b) => (a < b ? -1 : a > b ? 1 : 0); // 不用 localeCompare：結果不隨執行環境改變

// 驗證請求並正規化。回傳 { speakers（去頭尾空白、去重、排序）, title, targetLang }；不合法時丟 HttpError。
// 錯誤訊息只講第幾項，不帶名字。
function validateGlossaryRequest(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) throw badRequest('請求內容必須是 JSON 物件');
  const { speakers } = body;
  if (!Array.isArray(speakers) || speakers.length === 0) throw badRequest('speakers 必須是非空陣列');
  if (speakers.length > MAX_SPEAKERS) {
    throw badRequest(`speakers 最多 ${MAX_SPEAKERS} 項（收到 ${speakers.length} 項）`);
  }
  let total = 0;
  const cleaned = speakers.map((s, i) => {
    const v = cleanGlossaryText(s, MAX_SPEAKER_LENGTH);
    if (v === null) throw badRequest(`speakers[${i}] 必須是去頭尾空白後非空、單行、最長 ${MAX_SPEAKER_LENGTH} 字元的字串`);
    total += v.length;
    return v;
  });
  if (total > MAX_SPEAKERS_CHARS) {
    throw badRequest(`speakers 合計最多 ${MAX_SPEAKERS_CHARS} 字元（收到 ${total} 字元）`);
  }
  const title = normalizeTitle(body.title);
  const targetLang = normalizeTargetLang(body.targetLang);
  return { speakers: [...new Set(cleaned)].sort(byCodeUnit), title, targetLang };
}

// 模型輸出必須與輸入的說話者一對一（不可缺、不可多、不可重複、source 逐字相同）；
// target 去頭尾空白後非空、單行、不超過上限、不含任何全形或半形括號（之後要放進括號裡）。
// 通過時回傳依 source 排序、只留 source／target 的陣列（不用以名字當鍵的物件，避開 __proto__ 之類的鍵名）。
// 錯誤訊息會進重試提示與 HTTP 回應，所以只講第幾筆與數量，不帶名字。
function makeGlossaryValidator(speakers) {
  const expected = new Set(speakers);
  return (data) => {
    if (!data || typeof data !== 'object' || !Array.isArray(data.entries)) throw new Error('輸出缺少 entries 陣列');
    const seen = new Set();
    const out = data.entries.map((e, i) => {
      if (!e || typeof e !== 'object' || Array.isArray(e)) throw new Error(`第 ${i + 1} 筆不是物件`);
      if (typeof e.source !== 'string' || !expected.has(e.source)) {
        throw new Error(`第 ${i + 1} 筆的 source 不是輸入裡的名字（必須逐字相同）`);
      }
      if (seen.has(e.source)) throw new Error(`第 ${i + 1} 筆的 source 與前面重複`);
      seen.add(e.source);
      const target = cleanGlossaryText(e.target, MAX_GLOSSARY_TARGET_LENGTH);
      if (target === null) {
        throw new Error(`第 ${i + 1} 筆的 target 必須是非空、單行、最長 ${MAX_GLOSSARY_TARGET_LENGTH} 字元的字串`);
      }
      if (BRACKET_RE.test(target)) throw new Error(`第 ${i + 1} 筆的 target 不可含括號`);
      return { source: e.source, target };
    });
    if (seen.size !== expected.size) {
      throw new Error(`筆數不符：輸入 ${expected.size} 個名字，輸出只對應到 ${seen.size} 個`);
    }
    return out.sort((a, b) => byCodeUnit(a.source, b.source));
  };
}

// 說話者與作品名是不可信資料：只放在使用者訊息的 <input> 裡，用 safeJson 呈現。
function buildGlossaryPrompt({ speakers, title, targetLang }) {
  return [
    `請為 <input> 中的說話者名稱產生「${LANG_NAMES[targetLang] || targetLang}」（targetLang = ${targetLang}）的譯名對照表，依照系統指示只輸出 JSON。`,
    '<input>',
    safeJson({ targetLang, title, speakers }),
    '</input>',
  ].join('\n');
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

// 一個共用工作只跑一次：讀快取 →（沒命中且還有人在等）排隊呼叫 claude → 寫快取 → 結算。
// 結果形狀 { entries, cached, retried, durationMs }。整段不丟出、不留未處理的拒絕。
async function runSharedJob(entry, ctx) {
  const { req, key, model, timeoutMs, count, store, cache, queue, log, ensureIsolation, runClaude, claudeOptions, inflight } = ctx;
  const t0 = Date.now();
  let ran = false;
  const validate = makeGlossaryValidator(req.speakers);
  try {
    let hit = null;
    try {
      hit = await cache.get(key);
    } catch (e) {
      log.warn(`[yakuru] ${ts()} 警告：讀取對照表快取失敗，當作沒有快取：${e.message}`);
    }
    let cachedEntries = null;
    if (hit) {
      try { cachedEntries = validate(hit.data); } catch { cachedEntries = null; }
    }
    // 「還有沒有人在等」與「收掉 entry」在同一個同步區段
    if (entry.waiters.size === 0) {
      settleEntry(inflight, entry, true, null);
      return;
    }
    if (cachedEntries) {
      const q = queue.getStats();
      log.info(`[yakuru] ${ts()} 對照表命中快取 model=${model} speakers=${count} active=${q.active} pending=${q.pending}`);
      settleEntry(inflight, entry, true, { entries: cachedEntries, cached: true, retried: false, durationMs: Date.now() - t0 });
      return;
    }

    entry.job = queue.enqueue(async () => {
      entry.started = true;
      ran = true;
      const start = Date.now();
      const q = queue.getStats();
      log.info(`[yakuru] ${ts()} 對照表開始 model=${model} speakers=${count} active=${q.active} pending=${q.pending}`);
      try {
        if (ensureIsolation) await ensureIsolation(); // 排隊期間自檢結果可能已改變
        const res = await runClaude({
          ...claudeOptions,
          prompt: buildGlossaryPrompt(req),
          model,
          timeoutMs,
          config: store.get(),
          validate,
          systemPrompt: loadSystemPrompt(),
          // 刻意不傳 jsonSchema（不加 --json-schema）：帶了 CLI 內部每次多跑一輪；格式由系統提示要求、makeGlossaryValidator 自驗
        });
        const durationMs = Date.now() - start;
        const entries = validate(res.data);
        try {
          await cache.set(key, { task: TASK, model, promptVersion: PROMPT_VERSION, data: { entries } });
        } catch (e) {
          log.warn(`[yakuru] ${ts()} 警告：寫入對照表快取失敗：${e.message}`);
        }
        log.info(`[yakuru] ${ts()} 對照表結束 model=${model} speakers=${count} durationMs=${durationMs} result=ok retried=${res.retried}${formatUsage(res.rawEnvelope)}`);
        return { entries, cached: false, retried: res.retried, durationMs };
      } catch (err) {
        log.info(`[yakuru] ${ts()} 對照表結束 model=${model} speakers=${count} durationMs=${Date.now() - start} result=${err.code || 'ERROR'} retried=${Boolean(err.retried)}`);
        throw err;
      }
    });
    const value = await entry.job.promise;
    settleEntry(inflight, entry, true, value);
  } catch (err) {
    if (err.code !== 'CANCELLED' && !ran) {
      try {
        log.info(`[yakuru] ${ts()} 對照表未執行 model=${model} speakers=${count} result=${err.code || 'ERROR'}`);
      } catch { /* 記錄失敗也要結算 */ }
    }
    settleEntry(inflight, entry, false, err);
  } finally {
    if (!entry.settled) settleEntry(inflight, entry, false, Object.assign(new Error('對照表共用工作意外結束'), { code: 'INTERNAL_ERROR' }));
  }
}

// deps: { store, cache, queue, log, ensureIsolation, runClaude, claudeOptions }（history 不用）
// 回傳 { promise, cancel }；promise 成功值為 { entries, cached, retried, durationMs }。
// 輸入不合法時同步丟 HttpError。取消語意與 translateSubtitles 相同。
function translateGlossary(body, deps) {
  const req = validateGlossaryRequest(body);
  const { store, cache, queue, ensureIsolation, claudeOptions = {} } = deps;
  const runClaude = deps.runClaude || runClaudeJson;
  const log = deps.log || { info: (...a) => console.log(...a), warn: (...a) => console.warn(...a) };

  // 一筆請求只取一次設定
  const settings = store.get();
  const model = settings.models.subtitles === 'plamo' ? GLOSSARY_FALLBACK_MODEL : settings.models.subtitles;
  // 影片字幕選 Google 時 server.js 直接回空表、不會走到這裡（plans/yakuru-google-all-tasks.md 2.1）；防禦：不把 'google' 當 Claude 模型名
  if (model === 'google') throw new HttpError(500, 'INTERNAL_ERROR', '影片字幕選了 Google 翻譯時不使用人名對照表');
  const timeoutMs = Math.min(settings.timeouts.subtitles * 1000, GLOSSARY_MAX_TIMEOUT_MS);
  const count = req.speakers.length;

  const key = makeKey({
    task: TASK, model, promptVersion: PROMPT_VERSION,
    input: { speakers: req.speakers, title: req.title, targetLang: req.targetLang },
  });
  const inflight = getInflightMap(queue);

  let cancelled = false;
  let entry = null;
  let waiter = null;
  const cancelledError = () => Object.assign(new Error('排隊中的對照表已取消（用戶端已中斷連線）'), { code: 'CANCELLED' });

  const promise = (async () => {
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
        log.info(`[yakuru] ${ts()} 對照表共用進行中工作 model=${model} speakers=${count} started=${entry.started} waiters=${entry.waiters.size} active=${q.active} pending=${q.pending}`);
      } else {
        entry = { key, started: false, settled: false, waiters: new Set([waiter]), job: null };
        inflight.set(key, entry);
        runSharedJob(entry, {
          req, key, model, timeoutMs, count, store, cache, queue, log, ensureIsolation, runClaude, claudeOptions, inflight,
        }).catch((e) => log.warn(`[yakuru] ${ts()} 警告：對照表共用工作意外錯誤：${e && e.message}`));
      }

      const shared = await waited;
      return {
        entries: shared.entries.map((e) => ({ source: e.source, target: e.target })),
        cached: shared.cached,
        retried: shared.retried,
        durationMs: shared.durationMs,
      };
    } catch (err) {
      if (err.code === 'CANCELLED') {
        log.info(`[yakuru] ${ts()} 對照表取消 model=${model} speakers=${count}（排隊中用戶端已中斷連線）`);
      } else if (!entry) {
        log.info(`[yakuru] ${ts()} 對照表未執行 model=${model} speakers=${count} result=${err.code || 'ERROR'}`);
      }
      throw err;
    }
  })();

  const cancel = () => {
    if (cancelled) return false;
    if (!entry) { cancelled = true; return true; }
    if (entry.settled || entry.started) return false;
    if (!entry.waiters.has(waiter)) return false;
    const last = entry.waiters.size === 1;
    if (last && entry.job && !entry.job.cancel()) return false;
    entry.waiters.delete(waiter);
    cancelled = true;
    if (last && entry.job) settleEntry(inflight, entry, true, null);
    waiter.reject(cancelledError());
    return true;
  };

  return { promise, cancel };
}

module.exports = {
  TASK,
  PROMPT_VERSION,
  MAX_SPEAKERS,
  MAX_SPEAKER_LENGTH,
  MAX_SPEAKERS_CHARS,
  MAX_GLOSSARY_ENTRIES,
  MAX_GLOSSARY_TARGET_LENGTH,
  GLOSSARY_MAX_TIMEOUT_MS,
  GLOSSARY_FALLBACK_MODEL,
  validateGlossaryRequest,
  makeGlossaryValidator,
  buildGlossaryPrompt,
  translateGlossary,
};
