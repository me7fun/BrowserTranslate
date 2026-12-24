'use strict';
//

const { spawn } = require('node:child_process');
const { StringDecoder } = require('node:string_decoder');
const fs = require('node:fs');
const path = require('node:path');

const claude = require('./claude');
const { LANG_NAMES } = require('./subtitles');

const PROMPT_VERSION = 'live-v1';
const PROMPT_FILE = path.join(__dirname, 'prompts', `${PROMPT_VERSION}.md`);
const MAX_DST_CHARS = 2000;
const MAX_SRC_CHARS = 2000;
const WARMUP_TEXT = 'えー';
const SKIP_REASONS = Object.freeze(['target-lang', 'noise']);

const DEFAULT_LIMITS = Object.freeze({
  maxSentenceMs: 15000,
  idleMs: 3 * 60 * 1000,
  rotateSentences: 30,
  rotateInputTokens: 6000,
  maxFormatErrors: 3,
  skipStreakLimit: 3,
  skipStreakMinChars: 4,
  skipStreakCooldownMs: 60000,

  recentSize: 3,
  closeGraceMs: 2000,
  maxLineBytes: 1024 * 1024,
});

const ERROR_MESSAGES = Object.freeze({
  SPAWN_ERROR: '無法啟動 claude',
  TIMEOUT: '直播字幕翻譯超過時限',
  CLAUDE_EXIT_ERROR: 'claude 執行失敗',
  CLAUDE_NOT_LOGGED_IN: claude.NOT_LOGGED_IN_MESSAGE,
  CLAUDE_ENVELOPE_ERROR: 'claude 的輸出格式不正確',
  INVALID_MODEL_JSON: '模型回覆不是合法的 JSON',
  SCHEMA_MISMATCH: '模型回覆的格式不符合要求',
  ISOLATION_CHECK_FAILED: '隔離檢查不通過，已結束 claude 子程序',
  CANCELLED: '這句翻譯已取消',
  SHUTTING_DOWN: '伺服器正在關閉',
});

class LiveClaudeError extends Error {
  constructor(code) {
    super(ERROR_MESSAGES[code] || ERROR_MESSAGES.CLAUDE_EXIT_ERROR);
    this.name = 'LiveClaudeError';
    this.code = Object.prototype.hasOwnProperty.call(ERROR_MESSAGES, code) ? code : 'CLAUDE_EXIT_ERROR';
  }
}

let systemPromptCache = null;
function loadSystemPrompt() {
  if (systemPromptCache === null) systemPromptCache = fs.readFileSync(PROMPT_FILE, 'utf8');
  return systemPromptCache;
}

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const sameLanguage = (src, target) => typeof src === 'string' && typeof target === 'string'
  && src.toLowerCase() === target.split('-')[0].toLowerCase();
const ts = () => new Date().toISOString();
const defaultLog = { info: (...a) => console.log(...a), warn: (...a) => console.warn(...a) };

function validateLiveOutput(data) {
  if (!isPlainObject(data)) throw new Error('輸出必須是一個 JSON 物件');
  if (!Object.keys(data).every((k) => k === 'dst' || k === 'skip' || k === 'reason')) throw new Error('輸出只能有 dst、skip、reason 三個欄位');
  if (typeof data.dst !== 'string') throw new Error('dst 必須是字串');
  if (data.dst.length > MAX_DST_CHARS) throw new Error(`dst 超過 ${MAX_DST_CHARS} 字元上限`);
  if (data.skip !== undefined && typeof data.skip !== 'boolean') throw new Error('skip 必須是布林值');
  const skip = data.skip === true;
  if (!skip && data.dst.trim() === '') throw new Error('dst 不可為空白');
  if (data.reason !== undefined && (!skip || !SKIP_REASONS.includes(data.reason))) {
    throw new Error(`reason 只能在 skip 為 true 時出現，且必須是 ${SKIP_REASONS.join('、')} 其中之一`);
  }
  return skip ? { dst: '', skip, reason: data.reason === undefined ? null : data.reason } : { dst: data.dst, skip };
}

function buildLivePrompt({ text, targetLang, recent }) {
  const input = { text: String(text).slice(0, MAX_SRC_CHARS) };
  if (Array.isArray(recent) && recent.length) input.recent = recent.map((r) => ({ src: r.src, dst: r.dst }));
  return [
    `請把 <input> 裡 text 的直播語音辨識文字翻譯成「${LANG_NAMES[targetLang] || targetLang}」（targetLang = ${targetLang}），依照系統指示只輸出 JSON。`,
    '<input>',
    JSON.stringify(input).replace(/</g, '\\u003c'),
    '</input>',
  ].join('\n');
}

function createLiveTranslator({
  getConfig, resolveCommand = claude.resolveClaudeCommand, killTree = claude.killTree,
  log = defaultLog, env, track, cwd, limits = {}, onNotLoggedIn, billing,
} = {}) {
  const L = { ...DEFAULT_LIMITS, ...limits };
  const procs = new Set();
  let proc = null;
  let recent = [];
  let chain = Promise.resolve();
  let closed = false;
  let spawnCount = 0;
  let lastSkipRestartAt = -Infinity;

  const info = (msg) => log.info(`[yakuru] ${ts()} 直播字幕 task=live ${msg}`);
  const warn = (msg) => log.warn(`[yakuru] ${ts()} 直播字幕 task=live ${msg}`);

  const billingId = (lease) => (lease ? `${lease.source}:${lease.gen}` : '');
  const onCredit = (p) => Boolean(p.lease && p.lease.source === 'credit');

  // total_cost_usd 是這個行程的累計、失敗的那次回 0：只算比看過的最大值多出來的（plans/yakuru-api-credit.md「實測」）
  function noteCost(p, total) {
    if (!onCredit(p) || !Number.isFinite(total) || total <= p.costSeen) return;
    billing.addCost(p.lease.gen, total - p.costSeen);
    p.costSeen = total;
  }

  function settle(p, outcome) {
    const f = p.inflight;
    if (!f) return;
    p.inflight = null;
    clearTimeout(f.timer);
    f.resolve(outcome);
  }

  function kill(p, why) {
    if (p.dead) return;
    p.dead = true;
    clearTimeout(p.idleTimer);
    if (proc === p) proc = null;
    info(`event=claude-kill reason=${why} pid=${p.child.pid} sentences=${p.sentences}`);
    Promise.resolve()
      .then(() => killTree(p.child, { log, spawnedAt: p.spawnedAt }))
      .catch(() => { });
  }

  function retire(p, why) {
    if (p.dead || p.retiring) return;
    p.retiring = true;
    clearTimeout(p.idleTimer);
    if (proc === p) proc = null;
    info(`event=claude-retire reason=${why} sentences=${p.sentences} inputTokens=${p.inputTokens}`);
    try { p.child.stdin.end(); } catch { }
    p.graceTimer = setTimeout(() => { if (!p.closed) kill(p, 'grace-timeout'); }, L.closeGraceMs);
    if (p.graceTimer.unref) p.graceTimer.unref();
  }

  function isolationFail(p, why) {
    warn(`event=isolation-failed pid=${p.child.pid} reason=${why}`);
    settle(p, { ok: false, code: 'ISOLATION_CHECK_FAILED' });
    kill(p, 'isolation');
  }

  function onLine(p, line) {
    if (p.dead) return;
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    if (!isPlainObject(msg)) return;
    if (msg.type === 'system' && msg.subtype === 'init') {
      const problem = claude.initProblem(msg);
      if (problem) { isolationFail(p, problem); return; }
      p.initOk = true;
      return;
    }
    if (msg.type !== 'result') return;
    if (!p.initOk) { isolationFail(p, '沒有讀到合格的初始化訊息就出現結果'); return; }
    noteCost(p, msg.total_cost_usd);
    if (!p.inflight) { kill(p, 'unexpected-result'); return; }
    const o = claude.interpretEnvelope(msg, validateLiveOutput);
    const usage = isPlainObject(msg.usage) ? msg.usage : {};
    if (!o.ok) {
      if (o.code === 'CLAUDE_NOT_LOGGED_IN' && typeof onNotLoggedIn === 'function') { try { onNotLoggedIn(); } catch { } }
      settle(p, { ok: false, code: o.code, usage, apiError: o.apiError, quotesCli: o.quotesCli });
      return;
    }
    settle(p, { ok: true, data: validateLiveOutput(o.data), usage });
  }

  function spawnProc(cfg, model, targetLang, lease) {
    let resolved;
    try { resolved = resolveCommand(cfg); } catch { throw new LiveClaudeError('SPAWN_ERROR'); }
    let args;
    try {
      args = claude.buildArgs({ model, systemPrompt: loadSystemPrompt(), outputFormat: 'stream-json', inputFormat: 'stream-json', env: { MAX_THINKING_TOKENS: '0' } });
    } catch { throw new LiveClaudeError('SPAWN_ERROR'); }
    let child;
    const spawnedAt = Date.now();
    try {
      const workDir = cwd || claude.WORK_DIR;
      fs.mkdirSync(workDir, { recursive: true });
      child = spawn(resolved.command, [...resolved.prefixArgs, ...args], {
        cwd: workDir,
        env: claude.childEnv({ ...(lease ? lease.env : {}), ...(env || {}), MAX_THINKING_TOKENS: '0' }),
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        detached: process.platform !== 'win32',
        shell: false,
      });
    } catch {
      throw new LiveClaudeError('SPAWN_ERROR');
    }
    spawnCount += 1;
    const p = {
      child, spawnedAt, model, targetLang, lease, costSeen: 0, initOk: false, sentences: 0, inputTokens: 0, lastInputTokens: 0, formatErrors: 0, skipStreak: 0,
      inflight: null, dead: false, retiring: false, closed: false, idleTimer: null, graceTimer: null,
    };
    procs.add(p);
    if (track && child.pid) track.add(child);
    const decoder = new StringDecoder('utf8');
    let buf = '';
    child.stdout.on('data', (chunk) => {
      if (p.dead) return;
      buf += decoder.write(chunk);
      let i;
      while ((i = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (line) onLine(p, line);
        if (p.dead) return;
      }
      if (buf.length > L.maxLineBytes) {
        settle(p, { ok: false, code: 'CLAUDE_ENVELOPE_ERROR' });
        kill(p, 'overflow');
      }
    });
    child.stderr.on('data', () => { });
    child.stdin.on('error', () => { });
    child.once('error', () => {
      if (!child.pid) {
        p.dead = true;
        p.closed = true;
        procs.delete(p);
        if (proc === p) proc = null;
        settle(p, { ok: false, code: 'SPAWN_ERROR' });
      }
    });
    child.once('close', (code) => {
      p.closed = true;
      clearTimeout(p.idleTimer);
      clearTimeout(p.graceTimer);
      procs.delete(p);
      if (track) track.delete(child);
      if (proc === p) proc = null;
      if (!p.dead && !p.retiring) info(`event=claude-exit code=${code} sentences=${p.sentences}`);
      p.dead = true;
      settle(p, { ok: false, code: 'CLAUDE_EXIT_ERROR' });
    });
    info(`event=claude-spawn model=${model} spawns=${spawnCount}`);
    return p;
  }

  async function runOne(text, targetLang, isValid, warm = false, srcLang = null, resend = null) {
    if (closed) throw new LiveClaudeError('SHUTTING_DOWN');
    if (typeof isValid === 'function' && !isValid()) throw new LiveClaudeError('CANCELLED');
    const cfg = getConfig();
    const model = cfg.models.live;
    if (resend && Date.now() >= resend.deadline) throw new LiveClaudeError('TIMEOUT');
    const lease = billing ? billing.lease({ subscriptionOnly: resend !== null }) : null;
    if (proc) {
      let why = null;
      if (proc.model !== model) why = 'model';
      else if (proc.targetLang !== targetLang) why = 'target-lang';
      else if (billingId(proc.lease) !== billingId(lease)) why = 'billing';
      else if (proc.sentences >= L.rotateSentences) why = 'sentences';
      else if (proc.lastInputTokens >= L.rotateInputTokens) why = 'tokens';
      if (why) retire(proc, why);
    }
    if (!proc) proc = spawnProc(cfg, model, targetLang, lease);
    const p = proc;
    clearTimeout(p.idleTimer);
    const prompt = buildLivePrompt({ text, targetLang, recent: !warm && p.sentences === 0 ? recent : null });
    const line = `${JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: prompt }] } })}\n`;
    const limitMs = Math.max(1, Math.min(cfg.timeouts.live * 1000, L.maxSentenceMs));
    const started = resend ? resend.started : Date.now();
    const deadline = resend ? resend.deadline : started + limitMs;
    const timeoutMs = resend ? Math.max(1, deadline - Date.now()) : limitMs;
    const outcome = await new Promise((resolve) => {
      p.inflight = { resolve, timer: null };
      p.inflight.timer = setTimeout(() => {
        settle(p, { ok: false, code: 'TIMEOUT' });
        kill(p, 'timeout');
      }, timeoutMs);
      if (p.dead) { settle(p, { ok: false, code: 'CLAUDE_EXIT_ERROR' }); return; }
      try { p.child.stdin.write(line, 'utf8'); } catch {
        settle(p, { ok: false, code: 'CLAUDE_EXIT_ERROR' });
        kill(p, 'write-failed');
      }
    });
    const ms = Date.now() - started;
    const armIdle = () => {
      if (p.dead || p.retiring) return;
      clearTimeout(p.idleTimer);
      p.idleTimer = setTimeout(() => retire(p, 'idle'), L.idleMs);
      if (p.idleTimer.unref) p.idleTimer.unref();
    };
    if (!outcome.ok && outcome.apiError && onCredit(p)) {
      if (outcome.apiError === 'credit-exhausted') {
        billing.exhausted(p.lease.gen, outcome.apiError);
        retire(p, 'credit-exhausted');
        return runOne(text, targetLang, isValid, warm, srcLang, { started, deadline });
      }
      billing.noteApiError(p.lease.gen, outcome.apiError);
    }
    if (!outcome.ok) {
      if (!warm && (outcome.code === 'INVALID_MODEL_JSON' || outcome.code === 'SCHEMA_MISMATCH' || outcome.code === 'CLAUDE_EXIT_ERROR')) {
        if (!p.dead) {
          p.sentences += 1;
          p.formatErrors += 1;
          p.skipStreak = 0;
          if (p.formatErrors >= L.maxFormatErrors) retire(p, 'format-errors');
        }
      }
      armIdle();
      const err = new LiveClaudeError(outcome.code);
      if (outcome.quotesCli && onCredit(p)) err.message = claude.CREDIT_ERROR_MESSAGES[outcome.apiError || 'unknown'];
      err.ms = ms;
      throw err;
    }
    const inTok = Number.isFinite(outcome.usage.input_tokens) ? outcome.usage.input_tokens : 0;
    p.lastInputTokens = inTok;
    p.inputTokens += inTok;
    if (warm) {
      armIdle();
      return { ms, usage: outcome.usage };
    }
    p.sentences += 1;
    p.formatErrors = 0;
    if (!outcome.data.skip) {
      p.skipStreak = 0;
      recent.push({ src: String(text).slice(0, MAX_SRC_CHARS), dst: outcome.data.dst });
      if (recent.length > L.recentSize) recent = recent.slice(-L.recentSize);
    } else if (outcome.data.reason === 'target-lang' || sameLanguage(srcLang, targetLang)) {
      p.skipStreak = 0;
    } else if ([...String(text).trim()].length > L.skipStreakMinChars) {
      p.skipStreak += 1;
      if (p.skipStreak >= L.skipStreakLimit) {
        p.skipStreak = 0;
        if (Date.now() - lastSkipRestartAt >= L.skipStreakCooldownMs) {
          lastSkipRestartAt = Date.now();
          recent = [];
          retire(p, 'skip-streak');
        } else {
          info('event=skip-streak-cooldown');
        }
      }
    } else {
      p.skipStreak = 0;
    }
    armIdle();
    // model：這一句真正用的模型（執行當下讀的 models.live；live.js 記在項目上，plans/yakuru-engine-hint.md H1）
    return { dst: outcome.data.dst, skip: outcome.data.skip, reason: outcome.data.reason || null, ms, usage: outcome.usage, model };
  }

  function translate({ text, targetLang, isValid, srcLang }) {
    const run = () => runOne(text, targetLang, isValid, false, srcLang);
    const p = chain.then(run, run);
    chain = p.then(() => undefined, () => undefined);
    return p;
  }

  function warmup({ targetLang, isValid }) {
    const run = () => runOne(WARMUP_TEXT, targetLang, isValid, true);
    const p = chain.then(run, run);
    chain = p.then(() => undefined, () => undefined);
    return p;
  }

  function reset(why = 'reset') {
    recent = [];
    const p = proc;
    if (!p) return;
    if (p.inflight) {
      settle(p, { ok: false, code: 'CANCELLED' });
      kill(p, why);
    } else {
      retire(p, why);
    }
  }

  async function close(waitMs = 5000) {
    closed = true;
    recent = [];
    for (const p of [...procs]) {
      if (p.inflight) {
        settle(p, { ok: false, code: 'SHUTTING_DOWN' });
        kill(p, 'shutdown');
      } else {
        retire(p, 'shutdown');
      }
    }
    const end = Date.now() + waitMs;
    while (procs.size > 0 && Date.now() < end) await new Promise((r) => setTimeout(r, 25));
    for (const p of [...procs]) kill(p, 'shutdown');
  }

  function stats() {
    return {
      alive: Boolean(proc && !proc.dead),
      processes: procs.size,
      sentences: proc ? proc.sentences : 0,
      spawns: spawnCount,
    };
  }

  return { translate, warmup, reset, close, stats };
}

module.exports = {
  PROMPT_VERSION,
  MAX_DST_CHARS,
  MAX_SRC_CHARS,
  WARMUP_TEXT,
  DEFAULT_LIMITS,
  LiveClaudeError,
  validateLiveOutput,
  buildLivePrompt,
  createLiveTranslator,
};
