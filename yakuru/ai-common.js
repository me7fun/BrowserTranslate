'use strict';
// GPT（codex）與 Gemini（agy）共用的東西：型號對照、錯誤碼、子行程環境、找執行檔、自檢快取（plans/yakuru-other-ai.md「呼叫層」）

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const { providerOfModel } = require('./config');
const { ClaudeError } = require('./claude');

const CLI_MODELS = Object.freeze({
  'gpt-luna': 'gpt-5.6-luna',
  'gpt-astra': 'gpt-6-astra',
  'gemini-helium': 'gemini-helium-low',
  'gemini-carbon': 'gemini-4-carbon-low',
  'gemini-neon': 'gemini-4-neon-low',
});

const providerOf = (model) => providerOfModel(model);

function cliModelOf(model, provider) {
  if (providerOf(model) !== provider || !Object.hasOwn(CLI_MODELS, model)) throw new AiCliError('AI_MODEL_UNAVAILABLE', provider);
  return CLI_MODELS[model];
}

const NAMES = Object.freeze({
  gpt: Object.freeze({ ai: 'GPT', cli: 'Codex', login: 'codex login' }),
  gemini: Object.freeze({ ai: 'Gemini', cli: 'Antigravity', login: 'agy login' }),
});
const UNKNOWN_NAME = Object.freeze({ ai: 'AI', cli: 'AI 程式', login: '登入指令' });

const AI_ERRORS = Object.freeze({
  AI_NOT_FOUND: { status: 503, text: (n) => `找不到 ${n.cli}：請看設定頁的安裝說明` },
  AI_NOT_LOGGED_IN: { status: 503, text: (n) => `${n.cli} 還沒登入：請在終端機執行 ${n.login}` },
  AI_MODEL_UNAVAILABLE: { status: 503, text: (n) => `目前不能用這個 ${n.ai} 模型：請到設定頁換一個` },
  AI_QUOTA: { status: 503, text: (n) => `${n.ai} 的額度用完了，等重置或換一個 AI` },
  AI_RATE_LIMITED: { status: 429, text: () => '請求太多，請稍後再試' },
  AI_DISABLED: { status: 503, text: () => '請到設定頁重新選擇 AI' },
  AI_FAILED: { status: 502, text: (n) => `${n.ai} 翻譯失敗，請再試一次` },
  TIMEOUT: { status: 504, text: (n) => `${n.ai} 翻譯超過時限，已停止` },
  INVALID_MODEL_JSON: { status: 502, text: (n) => `${n.ai} 的回覆格式不對，重試後仍失敗` },
  SCHEMA_MISMATCH: { status: 502, text: (n) => `${n.ai} 的回覆內容不完整，重試後仍失敗` },
  ISOLATION_CHECK_FAILED: { status: 503, text: (n) => `無法確認 ${n.ai} 的工具已關好，已停止並丟掉結果` },
  SHUTTING_DOWN: { status: 503, text: () => '伺服器正在關閉，翻譯已中止' },
});

class AiCliError extends ClaudeError {
  constructor(code, provider, extra = {}) {
    const known = Object.hasOwn(AI_ERRORS, code) ? code : 'AI_FAILED';
    super(known, AI_ERRORS[known].text(NAMES[provider] || UNKNOWN_NAME), extra);
    this.name = 'AiCliError';
    this.status = AI_ERRORS[known].status;
    this.provider = provider || null;
  }
}

// AiCliError 的訊息都是上面的固定文字，各功能的錯誤出口可以原樣送出（plans/yakuru-other-ai.md「使用者看到的」）
const aiPublic = (err) => (err instanceof AiCliError ? [err.status, err.message] : null);

const STRIPPED_ENV_VARS = Object.freeze([
  'OPENAI_API_KEY', 'CODEX_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GOOGLE_APPLICATION_CREDENTIALS',
  'OPENAI_BASE_URL', 'GOOGLE_GEMINI_BASE_URL', 'GOOGLE_GENAI_USE_VERTEXAI',
]);

function cliEnv(extra) {
  const kept = Object.entries(extra || {}).filter(([k]) => !STRIPPED_ENV_VARS.includes(k.toUpperCase()));
  return { ...Object.fromEntries(kept), ...Object.fromEntries(STRIPPED_ENV_VARS.map((k) => [k, undefined])) };
}

function providerLog(log, provider) {
  const rename = (m) => String(m).replaceAll('claude 子程序', `${NAMES[provider].cli} 子程序`);
  return { info: (m) => log.info(rename(m)), warn: (m) => log.warn(rename(m)) };
}

function sha(value) {
  return crypto.createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex').slice(0, 20);
}

function requireDir(dir) {
  if (typeof dir !== 'string' || !path.isAbsolute(dir)) throw new TypeError('呼叫 GPT／Gemini 要指定 Yakuru 自己的資料夾（dir，絕對路徑）');
  return dir;
}

function writeFileAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, text, 'utf8');
  fs.renameSync(tmp, file);
  return file;
}

function writeIfChanged(file, text) {
  try { if (fs.readFileSync(file, 'utf8') === text) return file; } catch { }
  return writeFileAtomic(file, text);
}

const WRAPPER_TARGET_RE = /(?:%~?dp0%?|\$basedir)[\\/]+([^"\s]+?\.(?:exe|js|cjs|mjs))/gi;

function findOnPath(name) {
  const win = process.platform === 'win32';
  try {
    return execFileSync(win ? 'where.exe' : 'which', win ? [name] : ['-a', name], { encoding: 'utf8', windowsHide: true, timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] })
      .split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  } catch { return []; }
}

function wrapperTarget(hit, { readFile, exists }) {
  let text;
  try { text = String(readFile(hit)); } catch { return null; }
  for (const m of text.matchAll(WRAPPER_TARGET_RE)) {
    const target = path.join(path.dirname(hit), ...m[1].split(/[\\/]+/));
    if (!/^node(\.exe)?$/i.test(path.basename(target)) && exists(target)) return target;
  }
  return null;
}

function resolveCli({ provider, name, configKey, envVar, guesses = () => [], refine = (f) => f }, config, deps = {}) {
  const {
    env = process.env, platform = process.platform, execPath = process.execPath,
    exists = (p) => fs.existsSync(p), readFile = (p) => fs.readFileSync(p, 'utf8'), findCandidates = () => findOnPath(name),
  } = deps;
  const notFound = () => new AiCliError('AI_NOT_FOUND', provider, { notFound: true });
  const c = (config && config[configKey]) || {};
  const prefix = Array.isArray(c.argsPrefix) ? c.argsPrefix.slice() : [];
  const toCommand = (file) => {
    const ext = path.extname(file).toLowerCase();
    if (['.cmd', '.bat', '.ps1'].includes(ext)) throw notFound();
    return ['.js', '.cjs', '.mjs'].includes(ext)
      ? { command: execPath, prefixArgs: [file, ...prefix] } : { command: file, prefixArgs: prefix };
  };

  if (c.command && c.command !== 'auto') return toCommand(c.command);
  if (env[envVar]) {
    if (!exists(env[envVar])) throw notFound();
    return toCommand(env[envVar]);
  }
  for (const hit of findCandidates()) {
    if (path.extname(hit).toLowerCase() === '.exe') {
      if (exists(hit)) return toCommand(hit);
      continue;
    }
    const target = wrapperTarget(hit, { readFile, exists });
    if (target) return toCommand(refine(target, { exists }));
    if (platform !== 'win32' && exists(hit)) return toCommand(hit);
  }
  for (const guess of guesses(env)) if (exists(guess)) return toCommand(refine(guess, { exists }));
  throw notFound();
}

async function cachedCheck({ cache, key, force = false, failTtlMs, now = Date.now, run }) {
  if (!cache) return run();
  const hit = cache.get(key);
  if (hit && hit.inflight) return hit.inflight;
  if (!force && hit && (hit.result.ok || hit.expiresAt > now())) return { ...hit.result, cached: true };
  const inflight = run();
  cache.set(key, { inflight });
  try {
    const result = await inflight;
    if (result.reasonCode === 'ABORTED') cache.delete(key);
    else cache.set(key, { result, expiresAt: now() + failTtlMs });
    return result;
  } catch (e) {
    cache.delete(key);
    throw e;
  }
}

function assertIsolation(isolation, currentKey, provider) {
  if (isolation === undefined) return;
  if (!isolation || isolation.ok !== true || isolation.key !== currentKey(isolation.checkedVersion)) {
    throw new AiCliError('ISOLATION_CHECK_FAILED', provider);
  }
}

const consoleLog = { info: (...a) => console.log(...a), warn: (...a) => console.warn(...a) };

module.exports = {
  CLI_MODELS, providerOf, cliModelOf, NAMES, AI_ERRORS, AiCliError, aiPublic, STRIPPED_ENV_VARS, cliEnv, providerLog, consoleLog,
  sha, requireDir, writeFileAtomic, writeIfChanged, resolveCli, wrapperTarget, cachedCheck, assertIsolation,
};
