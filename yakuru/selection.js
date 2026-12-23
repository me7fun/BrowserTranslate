'use strict';
//
//
//

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const { makeKey } = require('./cache');
const { runClaudeJsonStream, NOT_LOGGED_IN_MESSAGE, NOT_FOUND_MESSAGE } = require('./claude');
const { runnerFor, isCliAi, aiPublic } = require('./ai-cli');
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
const MAX_PAGE_TITLE_CHARS = 500;
const MAX_SENSES = 3;
const MAX_TRANSLATION_CHARS = 20000;
const MAX_READING_CHARS = 200;
const MAX_POS_CHARS = 40;
const MAX_MEANING_CHARS = 200;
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
  const { pageTitle } = body;
  if (pageTitle === undefined || pageTitle === null) return { text: text.trim(), context: ctx, targetLang };
  if (typeof pageTitle !== 'string' || pageTitle.length > MAX_PAGE_TITLE_CHARS) throw badRequest(`pageTitle 必須是字串（最長 ${MAX_PAGE_TITLE_CHARS} 字元）`);
  return { text: text.trim(), context: ctx, targetLang, ...(isBlank(pageTitle) ? {} : { pageTitle }) };
}

function selectionCacheKey({ model, targetLang, text, context, thinking = false, plamoGlossary, terms }) {
  const contextHash = context ? crypto.createHash('sha256').update(context, 'utf8').digest('hex') : undefined;
  const input = { targetLang, text, contextHash, thinking: thinking === true ? true : undefined, plamoGlossary, terms };
  return makeKey({ task: TASK, model, promptVersion: PROMPT_VERSION, input });
}

function buildSelectionPrompt({ targetLang, text, context, termsLines = [] }) {
  return [
    `請把 <input> 中的 text（使用者反白選取的文字）翻譯成「${LANG_NAMES[targetLang] || targetLang}」（targetLang = ${targetLang}），依照系統指示只輸出 JSON。`,
    ...termsLines,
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
// ---------------------------------------------------------------------------

const PARTIAL_MAX_RAW = MAX_TRANSLATION_CHARS * 6 + 1000;
const SIMPLE_ESCAPES = Object.freeze({ '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' });
const isWs = (c) => c === ' ' || c === '\t' || c === '\n' || c === '\r';
const isHigh = (u) => u >= 0xd800 && u <= 0xdbff;
const isLow = (u) => u >= 0xdc00 && u <= 0xdfff;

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

function partialTranslation(raw) {
  if (typeof raw !== 'string') return null;
  const s = raw.length > PARTIAL_MAX_RAW ? raw.slice(0, PARTIAL_MAX_RAW) : raw;
  const n = s.length;
  let i = 0;
  const ws = () => { while (i < n && isWs(s[i])) i += 1; };
  ws();
  if (s.startsWith('```', i)) {
    i += 3;
    while (i < n && /[A-Za-z0-9_-]/.test(s[i])) i += 1;
    ws();
  }
  if (s[i] !== '{') return null;
  i += 1;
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

function publicError(err, log) {
  if (err && err[PUBLIC_MARK]) return err;
  const raw = err && typeof err.code === 'string' ? publicCode(err) : null;
  const ai = aiPublic(err);
  const known = ai !== null || (raw !== null && Object.prototype.hasOwnProperty.call(PUBLIC_ERRORS, raw));
  const code = known ? raw : 'INTERNAL_ERROR';
  if (!known && log) {
    const frames = String((err && err.stack) || '').split('\n').filter((l) => /^\s+at /.test(l)).join('\n');
    log.warn(`[yakuru] ${ts()} 警告：反白翻譯未預期的錯誤（${(err && err.name) || typeof err}）${frames ? `\n${frames}` : ''}`);
  }
  const [status, message] = ai || PUBLIC_ERRORS[code];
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

const inflightByQueue = new WeakMap();
function getInflightMap(queue) {
  let map = inflightByQueue.get(queue);
  if (!map) {
    map = new Map();
    inflightByQueue.set(queue, map);
  }
  return map;
}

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
    if (entry.waiters.size === 0) {
      settleEntry(inflight, entry, true, null);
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
        if (ensureIsolation) await ensureIsolation();
        const runOpts = {
          ...claudeOptions,
          prompt: buildSelectionPrompt(req),
          model,
          timeoutMs,
          config: store.get(),
          validate: validateSelectionOutput,
          systemPrompt: loadSystemPrompt(),
        };
        if (!thinking) runOpts.env = { ...claudeOptions.env, ...THINKING_OFF_ENV };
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
          result = validateSelectionOutput(res.data);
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
    const value = await entry.job.promise;
    settleEntry(inflight, entry, true, value);
  } catch (err) {
    const pub = publicError(err, log);
    if (pub.code !== 'CANCELLED' && !recorded) {
      try {
        log.info(`[yakuru] ${ts()} 翻譯未執行 task=${TASK} model=${model} ${desc} result=${pub.code}`);
        record({ durationMs: Date.now() - t0, cached: false, retried: false, ok: false, error: errorInfo(pub) });
      } catch { }
    }
    settleEntry(inflight, entry, false, pub);
  } finally {
    if (!entry.settled) settleEntry(inflight, entry, false, publicError({ code: 'INTERNAL_ERROR' }));
  }
}

// 反白的時限扣掉等譯名的時間；時限設得很短時最多等一半，翻譯才有時間跑（plans/yakuru-work-terms.md）
async function waitForTerms(lookup, cancelled, maxMs) {
  const start = Date.now();
  let timer = null;
  const late = new Promise((resolve) => { timer = setTimeout(() => resolve([]), maxMs); });
  try {
    const found = (await Promise.race([lookup, late, cancelled])) || [];
    return { found, waitedMs: Date.now() - start };
  } finally {
    clearTimeout(timer);
  }
}

function translateSelection(body, deps) {
  const { pageTitle, ...req } = validateSelectionRequest(body);
  const { store, cache, queue, history, ensureIsolation, claudeOptions = {} } = deps;
  const log = deps.log || { info: (...a) => console.log(...a), warn: (...a) => console.warn(...a) };

  const settings = store.get();
  // deps.engine：server.js 在 Claude Code 沒裝／沒登入時暫時改用的引擎（plans/yakuru-claude-onboarding.md；不改設定檔）；沒給＝照設定
  const model = deps.engine || settings.models.selection;
  const runClaude = runnerFor(model, deps, runClaudeJsonStream);
  const timeoutMs = settings.timeouts.selection * 1000;
  // 本機 PLaMo：不經 Claude 隔離自檢、不進 Claude 的佇列；思考開關不適用（plans/imt-lite-plamo-all.md 修訂 7）
  if (model === PLAMO_MODEL) return translateSelectionPlamo(req, deps, { settings, timeoutMs, log });
  // Google 翻譯：同樣不經 Claude 隔離自檢與佇列（plans/yakuru-google-all-tasks.md 3.1）
  if (model === GOOGLE_MODEL) return translateSelectionGoogle(req, deps, { timeoutMs, log });
  const thinking = !isCliAi(model) && Boolean(settings.selection && settings.selection.thinking === true);
  const inflight = getInflightMap(queue);
  const desc = `chars=${req.text.length} hasContext=${req.context !== null}`;

  let cancelled = false;
  let finished = false;
  let entry = null;
  let waiter = null;
  let joinedExisting = false;
  const cancelledError = () => publicError({ code: 'CANCELLED' });
  let stopWaiting = null;
  const cancelledWhileWaiting = new Promise((resolve) => { stopWaiting = resolve; });
  const summary = (t0, result) => `task=${TASK} model=${model} ${desc} durationMs=${Date.now() - t0} result=${result}`;

  const promise = (async () => {
    const t0 = Date.now();
    try {
      const lookup = deps.workTerms && pageTitle ? deps.workTerms.forTitle({ title: pageTitle, targetLang: req.targetLang }) : null;
      if (ensureIsolation) await ensureIsolation();
      if (cancelled) throw cancelledError();
      const { found, waitedMs } = lookup ? await waitForTerms(lookup, cancelledWhileWaiting, timeoutMs / 2) : { found: [], waitedMs: 0 };
      if (cancelled) throw cancelledError();
      const terms = found.length ? deps.workTerms.matchTerms(req.text, found) : undefined;
      const termsLines = terms ? deps.workTerms.termsBlock(terms) : [];
      const key = selectionCacheKey({ model, ...req, thinking, terms });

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
          req: { ...req, termsLines }, key, model, thinking, timeoutMs: timeoutMs - waitedMs, desc, store, cache, queue, history, log,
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
          history.add({ task: TASK, model, count: 1, durationMs: Date.now() - t0, cached: false, retried: false, ok: false, error: errorInfo(pub) });
        }
        log.info(`[yakuru] ${ts()} 反白翻譯 ${summary(t0, pub.code)}`);
      }
      throw pub;
    }
  })();

  const cancel = () => {
    if (cancelled || finished) return false;
    if (!entry) { cancelled = true; stopWaiting(); return true; }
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

  const progress = () => (entry && entry.partial ? { rev: entry.partial.rev, text: entry.partial.text } : { rev: 0, text: null });
  const info = () => ({ chars: req.text.length, hasContext: req.context !== null, shared: joinedExisting });

  return { promise, cancel, progress, info };
}

// - 譯文檢查（plans/imt-lite-plamo-quality.md）：推論時判壞 → 502 PLAMO_INVALID、不寫快取；讀快取時也跑同一個檢查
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
      session = deps.plamo.begin({ caller: TASK, timeoutMs, urgent: true, glossary: plamoGlossaryOf(settings), settings });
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
// ---------------------------------------------------------------------------
const STREAM_LIMITS = Object.freeze({ maxActive: 20, idleMs: 20000, keepMs: 30000, maxKept: 50, sweepMs: 1000 });
const STREAM_ID_RE = /^[0-9a-f]{32}$/;

function createSelectionStreams({ limits = {}, log: logArg, randomId = () => crypto.randomBytes(16).toString('hex') } = {}) {
  const L = { ...STREAM_LIMITS, ...limits };
  const log = logArg || { info: (...a) => console.log(...a), warn: (...a) => console.warn(...a) };
  const active = new Map();
  const kept = new Map();
  let reserved = 0;
  let timer = null;
  let closed = false;

  const describe = (sub) => {
    let i = { chars: '-', hasContext: '-', shared: '-' };
    try { if (typeof sub.job.info === 'function') i = sub.job.info(); } catch { }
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

  function drop(sub, reason) {
    if (active.get(sub.id) !== sub) return;
    active.delete(sub.id);
    try { sub.job.cancel(); } catch { }
    log.info(`[yakuru] ${ts()} 反白串流退出 reason=${reason} ${describe(sub)}`);
    stopTimerIfIdle();
  }

  function settle(sub, outcome) {
    if (closed || active.get(sub.id) !== sub) return;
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
        job.promise.then(
          (value) => settle(sub, { state: 'done', value }),
          (error) => settle(sub, { state: 'error', error }),
        );
        ensureTimer();
        return id;
      },
    };
  }

  function arm(id) {
    const sub = active.get(id);
    if (sub) sub.lastSeen = Date.now();
  }

  function poll(id) {
    const sub = active.get(id);
    if (sub) {
      const now = Date.now();
      sub.lastSeen = now;
      sub.polls += 1;
      let p = { rev: 0, text: null };
      try { if (typeof sub.job.progress === 'function') p = sub.job.progress(); } catch { }
      const text = typeof p.text === 'string' && p.text !== '' ? p.text : null;
      if (text !== null && sub.firstPartialMs === null) sub.firstPartialMs = now - sub.t0;
      return { state: 'pending', rev: p.rev, text };
    }
    const k = kept.get(id);
    if (k) return k.outcome;
    return { state: 'unknown' };
  }

  function cancel(id, reason = 'cancel') {
    const sub = active.get(id);
    if (sub) { drop(sub, reason); return true; }
    if (kept.delete(id)) { stopTimerIfIdle(); return true; }
    return false;
  }

  function close() {
    closed = true;
    if (timer) { clearInterval(timer); timer = null; }
    for (const sub of active.values()) { try { sub.job.cancel(); } catch { } }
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
