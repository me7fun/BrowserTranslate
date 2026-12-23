'use strict';
// GPT／Gemini 的翻譯呼叫：形狀同 runClaudeJson／runClaudeJsonStream（plans/yakuru-other-ai.md「呼叫層」）

const { runAttempts } = require('./claude');
const {
  CLI_MODELS, AI_ERRORS, AiCliError, aiPublic, providerOf, cliEnv, providerLog, consoleLog,
} = require('./ai-common');
const { AI_DISABLED_MODEL } = require('./config');
const codex = require('./ai-codex');
const agy = require('./ai-agy');

const PROVIDERS = Object.freeze({ gpt: codex, gemini: agy });
const RATE_LIMIT_COOLDOWN_MS = 30 * 1000;

function createRateGate({ now = Date.now, cooldownMs = RATE_LIMIT_COOLDOWN_MS } = {}) {
  const until = new Map();
  return {
    block: (provider) => { until.set(provider, now() + cooldownMs); },
    remainingMs: (provider) => Math.max(0, (until.get(provider) || 0) - now()),
  };
}
const sharedRateGate = createRateGate();

const safe = (fn, ...a) => { if (typeof fn === 'function') { try { fn(...a); } catch { } } };

function toAiError(e, provider) {
  if (e instanceof AiCliError || e instanceof TypeError) return e;
  const extra = {};
  for (const k of ['retried', 'jsonDiag', 'jsonDiags']) if (e && e[k] !== undefined) extra[k] = e[k];
  if (e && e.code === 'SPAWN_ERROR' && /\bENOENT\b/.test(String(e.message))) return new AiCliError('AI_NOT_FOUND', provider, extra);
  return new AiCliError(e && Object.hasOwn(AI_ERRORS, e.code) ? e.code : 'AI_FAILED', provider, extra);
}

async function runAiJson(opts) {
  const {
    model, prompt, timeoutMs, config, signal, env, track, killTree, onText, onReset, onNotLoggedIn,
    maxOutputBytes, closeWaitMs, lingerMs, maxLingering, log = consoleLog, rateGate = sharedRateGate,
  } = opts;
  const provider = providerOf(model);
  if (!Object.hasOwn(PROVIDERS, provider || '')) throw new AiCliError('AI_MODEL_UNAVAILABLE', null);

  const refuseWhileLimited = () => {
    const retryAfterMs = rateGate.remainingMs(provider);
    if (retryAfterMs > 0) throw new AiCliError('AI_RATE_LIMITED', provider, { retryAfterMs });
  };
  let shown = false;
  let attempts = 0;
  try {
    refuseWhileLimited();
    const aiLog = providerLog(log, provider);
    const run = PROVIDERS[provider].createRun({ ...opts, log: aiLog, onText: (text) => { shown = true; safe(onText, text); } });
    return await runAttempts({
      prompt, timeoutMs, config, resolveCommand: run.resolveCommand, killTree, log: aiLog, signal, env: cliEnv(env),
      track: run.wrapTrack ? run.wrapTrack(track) : track, maxOutputBytes, closeWaitMs, lingerMs, maxLingering, cwd: run.cwd,
    }, {
      makeArgs: run.makeArgs,
      makeInput: run.makeInput,
      newAttempt: () => {
        refuseWhileLimited();
        attempts += 1;
        if (attempts > 1) { shown = false; safe(onReset); }
        return run.newAttempt();
      },
    });
  } catch (e) {
    const err = toAiError(e, provider);
    if (err.code === 'AI_RATE_LIMITED' && err.retryAfterMs === undefined) rateGate.block(provider);
    if (err.code === 'ISOLATION_CHECK_FAILED' && shown) safe(onReset);
    if (err.code === 'AI_NOT_LOGGED_IN') safe(onNotLoggedIn);
    throw err;
  }
}

const isCliAi = (model) => Object.hasOwn(PROVIDERS, providerOf(model) || '');

// 各功能依模型選呼叫函式。GPT／Gemini 只能走伺服器給的 deps.runAi（它每次都帶通過的自檢）；沒給就擋下（plans/yakuru-other-ai.md「呼叫層」）
function runnerFor(model, deps, claudeFn) {
  if (model === AI_DISABLED_MODEL) throw new AiCliError('AI_DISABLED', null);
  if (deps.runClaude) return deps.runClaude;
  if (!isCliAi(model)) return claudeFn;
  return deps.runAi || (async () => { throw new AiCliError('ISOLATION_CHECK_FAILED', providerOf(model)); });
}

module.exports = {
  runAiJson, runnerFor, isCliAi, aiPublic, providerOf, CLI_MODELS, AI_ERRORS, AiCliError, PROVIDERS, createRateGate, RATE_LIMIT_COOLDOWN_MS,
};
