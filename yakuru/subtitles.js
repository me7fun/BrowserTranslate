'use strict';

const fs = require('node:fs');
const path = require('node:path');

const { makeKey } = require('./cache');
const { runClaudeJson } = require('./claude');
const { runnerFor, isCliAi } = require('./ai-cli');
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
const MAX_GLOSSARY_ENTRIES = 80;
const MAX_GLOSSARY_SOURCE_LENGTH = 60;
const MAX_GLOSSARY_TARGET_LENGTH = 80;
const BRACKET_RE = /[（）()]/;
const LINE_BREAK_RE = /[\r\n\u2028\u2029]/;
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

function cleanGlossaryText(value, max) {
  if (typeof value !== 'string') return null;
  const s = value.trim();
  if (s === '' || s.length > max || LINE_BREAK_RE.test(s)) return null;
  return s;
}

function normalizeTitle(title) {
  if (title !== undefined && title !== null && (typeof title !== 'string' || title.length > MAX_TITLE_LENGTH)) {
    throw badRequest(`title 必須是字串（最長 ${MAX_TITLE_LENGTH} 字元）`);
  }
  return typeof title === 'string' && title !== '' ? title : null;
}

function normalizeTargetLang(targetLang) {
  const lang = targetLang === undefined || targetLang === null ? DEFAULT_TARGET_LANG : targetLang;
  if (!TARGET_LANGS.includes(lang)) throw badRequest(`targetLang 必須是下列其中之一：${TARGET_LANGS.join('、')}`);
  return lang;
}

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

function cacheInput(req, thinking = true) {
  return {
    cues: req.cues,
    title: req.title,
    targetLang: req.targetLang,
    context: req.context && req.context.length ? req.context : undefined,
    glossary: req.glossary && req.glossary.length ? req.glossary : undefined,
    terms: req.terms,
    thinking: thinking === false ? false : undefined,
  };
}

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

function safeJson(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

function contextBlock(context) {
  return ['<context>', safeJson(context.map((c) => c.text)), '</context>'];
}

function buildPrompt({ cues, title, targetLang, context, glossary, termsLines = [] }) {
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
  lines.push(...termsLines, '<input>', safeJson(input), '</input>');
  return lines.join('\n');
}

function ts() {
  return new Date().toISOString();
}

function formatUsage(envelope) {
  const u = envelope && envelope.usage;
  if (!u || typeof u !== 'object') return '';
  const num = (v) => (Number.isFinite(v) ? v : 0);
  const input = num(u.input_tokens) + num(u.cache_read_input_tokens) + num(u.cache_creation_input_tokens);
  return ` inputTokens=${input} outputTokens=${num(u.output_tokens)}`;
}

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

function promoteEntry(entry) {
  if (entry.settled || entry.started) return false;
  entry.urgent = true;
  return entry.job ? entry.job.promote() : true;
}

function demoteEntry(entry) {
  if (entry.settled || entry.started) return;
  entry.urgent = false;
  if (entry.job) entry.job.demote();
}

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
      log.warn(`[yakuru] ${ts()} 警告：讀取快取失敗，當作沒有快取：${e.message}`);
    }
    let usable = false;
    if (hit) {
      usable = true;
      try { validate(hit.data); } catch { usable = false; }
    }
    if (entry.waiters.size === 0) {
      settleEntry(inflight, entry, true, null);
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
        if (ensureIsolation) await ensureIsolation();
        const runOpts = {
          ...claudeOptions,
          prompt: buildPrompt(req),
          model,
          timeoutMs,
          config: store.get(),
          validate,
          systemPrompt: loadSystemPrompt(),
        };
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
    const value = await entry.job.promise;
    settleEntry(inflight, entry, true, value);
  } catch (err) {
    if (err.code !== 'CANCELLED' && !recorded) {
      try {
        log.info(`[yakuru] ${ts()} 翻譯未執行 task=${TASK} model=${model} cues=${count} result=${err.code || 'ERROR'}`);
        record({ durationMs: Date.now() - t0, cached: false, retried: false, ok: false, error: errorInfo(err) });
      } catch { }
    }
    settleEntry(inflight, entry, false, err);
  } finally {
    if (!entry.settled) settleEntry(inflight, entry, false, Object.assign(new Error('翻譯共用工作意外結束'), { code: 'INTERNAL_ERROR' }));
  }
}

// 說話者表和查到的譯名表同一個原文時以查到的為準；提示與快取鍵用同一份（plans/yakuru-work-terms.md）
function withTerms(req, found, workTerms) {
  const terms = found.length ? workTerms.matchTerms([...req.context, ...req.cues].map((c) => c.text).join('\n'), found) : undefined;
  if (!terms) return req;
  const sources = new Set(terms.map((t) => t.source));
  return { ...req, glossary: req.glossary.filter((g) => !sources.has(g.source)), terms, termsLines: workTerms.termsBlock(terms) };
}

function translateSubtitles(body, deps, opts = {}) {
  const validated = validateRequest(body);
  const { store, cache, queue, history, ensureIsolation, claudeOptions = {} } = deps;
  const log = deps.log || { info: (...a) => console.log(...a), warn: (...a) => console.warn(...a) };

  const settings = store.get();
  // deps.engine：server.js 在 Claude Code 沒裝／沒登入時暫時改用的引擎（plans/yakuru-claude-onboarding.md；不改設定檔）；沒給＝照設定
  const model = deps.engine || settings.models.subtitles;
  const runClaude = runnerFor(model, deps, runClaudeJson);
  const timeoutMs = settings.timeouts.subtitles * 1000;
  // 本機 PLaMo：不經 Claude 隔離自檢、不進 Claude 的佇列；思考開關不適用（plans/imt-lite-plamo-all.md）。
  if (model === 'plamo' && validated.cues.length) return translateSubtitlesPlamo(validated, deps, { settings, timeoutMs, log, urgent: opts.urgent === true });
  // Google 翻譯（plans/yakuru-google-all-tasks.md 3.4）：同樣不經 Claude 隔離自檢與佇列；前文、人名對照表、思考都不用
  if (model === 'google' && validated.cues.length) return translateSubtitlesGoogle(validated, deps, { timeoutMs, log });
  const thinking = !isCliAi(model) && !(settings.subtitles && settings.subtitles.thinking === false);
  const promptVersion = PROMPT_VERSION;
  const count = validated.cues.length;

  if (count === 0) {
    return { promise: Promise.resolve({ cues: [], cached: false, retried: false, durationMs: 0 }), cancel: () => false, promote: () => false };
  }

  const inflight = getInflightMap(queue);

  let cancelled = false;
  let entry = null;
  let waiter = null;
  let urgent = opts.urgent === true;
  const cancelledError = () => Object.assign(new Error('排隊中的翻譯已取消（用戶端已中斷連線）'), { code: 'CANCELLED' });
  let stopWaiting = null;
  const cancelledWhileWaiting = new Promise((resolve) => { stopWaiting = resolve; });

  const promise = (async () => {
    const t0 = Date.now();
    try {
      const lookup = deps.workTerms && validated.title ? deps.workTerms.forTitle({ title: validated.title, targetLang: validated.targetLang }) : null;
      if (ensureIsolation) await ensureIsolation();
      if (cancelled) throw cancelledError();
      const found = lookup ? await Promise.race([lookup, cancelledWhileWaiting]) : [];
      if (cancelled) throw cancelledError();
      const req = withTerms(validated, found, deps.workTerms);
      const key = makeKey({ task: TASK, model, promptVersion, input: cacheInput(req, thinking) });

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
        log.info(`[yakuru] ${ts()} 翻譯未執行 task=${TASK} model=${model} cues=${count} result=${err.code || 'ERROR'}`);
        history.add({ task: TASK, model, count, durationMs: Date.now() - t0, cached: false, retried: false, ok: false, error: errorInfo(err) });
      }
      throw err;
    }
  })();

  const cancel = () => {
    if (cancelled) return false;
    if (!entry) { cancelled = true; stopWaiting(); return true; }
    if (entry.settled || entry.started) return false;
    if (!entry.waiters.has(waiter)) return false;
    const last = entry.waiters.size === 1;
    if (last && entry.job && !entry.job.cancel()) return false;
    entry.waiters.delete(waiter);
    cancelled = true;
    if (urgent) {
      entry.urgentWaiters -= 1;
      if (entry.urgentWaiters === 0) demoteEntry(entry);
    }
    if (last && entry.job) settleEntry(inflight, entry, true, null);
    waiter.reject(cancelledError());
    return true;
  };

  const promote = () => {
    if (cancelled) return false;
    if (!entry) { urgent = true; return true; }
    if (!urgent) { urgent = true; entry.urgentWaiters += 1; }
    return promoteEntry(entry);
  };

  return { promise, cancel, promote };
}

// 譯文檢查（plans/imt-lite-plamo-quality.md）：推論時一句判壞（PLAMO_INVALID，非致命）→ 那句顯示原文、整段不寫快取；讀快取時逐句跑同一個檢查，有一句壞就整段重翻。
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

const ME_TOO_RE = /^((?:僕|ぼく|ボク|俺|おれ|オレ|私|わたし|ワタシ|わたくし|あたし|アタシ)も)(。|!+)?$/;
function meTooOf(text, targetLang, glossary) {
  if (targetLang !== 'zh-TW') return null;
  const norm = (v) => String(v).normalize('NFKC').trim();
  const m = ME_TOO_RE.exec(norm(text));
  if (!m || glossary.some((g) => norm(g.source) === m[0] || norm(g.source) === m[1])) return null;
  return `我也是${(m[2] ?? '').replace(/!/g, '！')}`;
}

const PLAMO_GROUP_CUES = 4;
const PLAMO_GROUP_CHARS = 200;
const cellLines = (text) => text.split(/\r\n|[\r\n\u2028\u2029]/);

function plamoGroupsOf(texts) {
  const groups = [];
  let open = null;
  let size = 0;
  texts.forEach((text, i) => {
    if (text.trim() === '') return;
    const lines = cellLines(text);
    const length = lines.join('\n').length;
    if (length > PLAMO_GROUP_CHARS || lines.some((l) => l.trim() === '')) {
      groups.push([i]);
      open = null;
    } else if (open && open.length < PLAMO_GROUP_CUES && size + 1 + length <= PLAMO_GROUP_CHARS) {
      open.push(i);
      size += 1 + length;
    } else {
      open = [i];
      groups.push(open);
      size = length;
    }
  });
  return groups;
}

function translateSubtitlesPlamo(req, deps, { settings, timeoutMs, log, urgent }) {
  const { glossaryFingerprint, plamoGlossaryOf, httpError, isFatal, checkCachedPlamo } = require('./plamo-translate');
  const { cache, history } = deps;
  const model = 'plamo';
  const count = req.cues.length;
  const usedContext = plamoContextOf(req.context);
  const key = makeKey({ task: TASK, model, promptVersion: PROMPT_VERSION, input: { ...cacheInput({ ...req, context: usedContext }, true), plamoGlossary: glossaryFingerprint(settings), plamoGroup: 1 } });
  const validate = makeOutputValidator(req.cues);
  const userGlossary = [...(Array.isArray(req.glossary) ? req.glossary : []), ...plamoGlossaryOf(settings)];
  const fixedOf = (text) => meTooOf(text, req.targetLang, userGlossary);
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
        for (let i = 0; i < req.cues.length && hit; i++) {
          const src = req.cues[i].text;
          if (src.trim() === '' || fixedOf(src) !== null) continue;
          const v = checkCachedPlamo({ src, dst: hit.data.cues[i].text, targetLang: req.targetLang, glossary: userGlossary });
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
        return { cues: req.cues.map((c, i) => ({ id: c.id, text: fixedOf(c.text) ?? hit.data.cues[i].text })), cached: true, retried: false, durationMs };
      }
      if (!deps.plamo) throw Object.assign(new Error('no plamo'), { code: 'PLAMO_MISSING' });
      session = deps.plamo.begin({ caller: TASK, timeoutMs, urgent: promoted, glossary: plamoGlossaryOf(settings), settings });
      if (cancelled) session.cancel();
      let retried = false;
      const recent = [];
      let previous = [];
      let joinable = true;
      const joined = async (texts, fixed, before) => {
        const cells = texts.map(cellLines);
        const history = before.length ? [{ src: before.map((p) => p.src).join('\n'), dst: before.map((p) => p.dst).join('\n') }] : [];
        let r;
        try {
          r = await session.translate(cells.map((l) => l.join('\n')).join('\n'), { targetLang: req.targetLang, history, extraGlossary: req.glossary });
        } catch (e) {
          if (isFatal(e)) throw e;
          if (e && e.code === 'PLAMO_TIMEOUT') joinable = false;
          return null;
        }
        retried = retried || r.retried;
        const lines = r.dst.split(/\r?\n/).map((l) => l.trim());
        if (lines.length !== cells.flat().length || lines.includes('')) return null;
        let at = 0;
        const out = cells.map((l) => lines.slice(at, at += l.length).join('\n'));
        const ok = out.every((dst, n) => fixed[n] !== null || checkCachedPlamo({ src: texts[n], dst, targetLang: req.targetLang, glossary: userGlossary }).ok);
        return ok ? out : null;
      };
      const translateAll = async (texts) => {
        const out = texts.slice();
        const groups = plamoGroupsOf(texts);
        let split = 0;
        for (const group of groups) {
          const before = previous;
          previous = [];
          const keep = (i, dst) => {
            out[i] = dst;
            const pair = { src: texts[i], dst };
            recent.push(pair);
            previous.push(pair);
          };
          const fixed = group.map((i) => fixedOf(texts[i]));
          let together = null;
          if (joinable && group.length > 1 && fixed.includes(null)) {
            together = await joined(group.map((i) => texts[i]), fixed, before);
            if (!together) split += 1;
          }
          for (const [n, i] of group.entries()) {
            if (fixed[n] !== null) { keep(i, fixed[n]); continue; }
            if (together) { keep(i, together[n]); continue; }
            let r;
            try {
              r = await session.translate(texts[i], { targetLang: req.targetLang, history: recent.slice(-2), extraGlossary: req.glossary });
            } catch (e) {
              if (isFatal(e)) throw e;
              out[i] = null;
              continue;
            }
            retried = retried || r.retried;
            keep(i, r.dst);
          }
        }
        return { out, groups: groups.length, split };
      };
      let contextFailed;
      let result;
      try {
        contextFailed = (await translateAll(usedContext.map((c) => c.text))).out.includes(null);
        result = await translateAll(req.cues.map((c) => c.text));
      } finally {
        session.end();
      }
      const { groups, split } = result;
      const fallback = result.out.filter((t) => t === null).length;
      const out = result.out.map((t, i) => t ?? req.cues[i].text);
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
      log.info(`[yakuru] ${ts()} 翻譯結束 task=${TASK} model=${model} cues=${count} durationMs=${durationMs} result=ok retried=${retried} fallback=${fallback} contextFailed=${contextFailed} groups=${groups} split=${split}`);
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

function translateSubtitlesGoogle(req, deps, { timeoutMs, log }) {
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
