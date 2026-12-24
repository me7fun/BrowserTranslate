'use strict';
// 用使用者已登入的 codex 翻譯：整組隔離旗標、自製型號表、假伺服器自檢（plans/yakuru-other-ai.md「codex（ai-codex.js）」）

const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const { spawnOnce, getClaudeVersion, interpretEnvelope, SETTLE_NOW } = require('./claude');
const {
  AiCliError, cliModelOf, cliEnv, providerLog, consoleLog, sha, requireDir, writeIfChanged, resolveCli, cachedCheck, assertIsolation,
} = require('./ai-common');

const PROVIDER = 'gpt';
const DISABLED_FEATURES = Object.freeze([
  'shell_tool', 'unified_exec', 'shell_snapshot', 'apps', 'enable_mcp_apps', 'plugins', 'remote_plugin', 'plugin_sharing', 'hooks',
  'multi_agent', 'multi_agent_v2', 'browser_use', 'browser_use_external', 'browser_use_full_cdp_access', 'computer_use',
  'image_generation', 'in_app_browser', 'view_image', 'tool_suggest', 'goals', 'sleep_tool', 'skill_search',
  'skill_mcp_dependency_install', 'memories', 'code_mode_host', 'tool_call_mcp_elicitation', 'workspace_dependencies',
]);
const ISOLATION_FLAGS = Object.freeze([
  '--ephemeral', '--ignore-user-config', '--ignore-rules', '--skip-git-repo-check', '-s', 'read-only',
  ...DISABLED_FEATURES.flatMap((f) => ['--disable', f]),
  '-c', 'web_search="disabled"',
  '-c', 'project_doc_max_bytes=0',
  '-c', 'include_permissions_instructions=false',
  '-c', 'include_environment_context=false',
  '-c', 'include_apps_instructions=false',
  '-c', 'skills.include_instructions=false',
]);
// 上網查作品譯名用的另一組：只多開網路搜尋（plans/yakuru-other-ai.md「作品譯名（P7）」）
const SEARCH_ISOLATION_FLAGS = Object.freeze(ISOLATION_FLAGS.map((f) => (f === 'web_search="disabled"' ? 'web_search="live"' : f)));
const SEARCH_MODEL_OVERRIDES = Object.freeze({ use_responses_lite: false });
const REMOVED_MODEL_FIELDS = Object.freeze(['tool_mode', 'multi_agent_version', 'multi_agent_reasoning_effort', 'apply_patch_tool_type']);
const MODEL_OVERRIDES = Object.freeze({ experimental_supported_tools: [], supports_search_tool: false, node_repl_disabled: true });
const ALLOWED_TOOL = 'request_user_input';
const SEARCH_TOOL = 'web_search';
const MAX_SEARCH_USES = 2;
const USER_INSTRUCTION_FILES = Object.freeze(['AGENTS.md', 'AGENTS.override.md']);

const LOGIN_CHECK_TIMEOUT_MS = 10 * 1000;
const ISOLATION_TIMEOUT_MS = 20 * 1000;
const ISOLATION_FAIL_TTL_MS = 30 * 1000;
const MAX_CHECK_BODY_BYTES = 8 * 1024 * 1024;
const CHECK_SYSTEM_PROMPT = '只回覆 OK。';
const CHECK_PROMPT = 'ping';
const CHECK_KEY_VAR = 'YAKURU_CODEX_CHECK_KEY';

const WINDOWS_TARGETS = Object.freeze({
  x64: ['codex-win32-x64', 'x86_64-pc-windows-msvc'],
  arm64: ['codex-win32-arm64', 'aarch64-pc-windows-msvc'],
});

function nativeCodex(file, { exists }) {
  const target = process.platform === 'win32' && WINDOWS_TARGETS[process.arch];
  if (!target || path.basename(file).toLowerCase() !== 'codex.js') return file;
  const root = path.dirname(path.dirname(file));
  const tail = [target[0], 'vendor', target[1], 'bin', 'codex.exe'];
  const found = [path.join(root, 'node_modules', '@openai', ...tail), path.join(path.dirname(root), ...tail)].find(exists);
  return found || file;
}

function resolveCommand(config, deps) {
  return resolveCli({
    provider: PROVIDER, name: 'codex', configKey: 'codex', envVar: 'CODEX_BIN', refine: nativeCodex,
    guesses: (env) => [
      env.APPDATA && path.join(env.APPDATA, 'npm', 'node_modules', '@openai', 'codex', 'bin', 'codex.js'),
      env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Programs', 'OpenAI', 'Codex', 'bin', 'codex.exe'),
    ].filter(Boolean),
  }, config, deps);
}

function codexHome(env) {
  return (env && env.CODEX_HOME) || process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
}

function buildCatalog(cached, cliModel, search = false) {
  const entry = cached && Array.isArray(cached.models) ? cached.models.find((m) => m && m.slug === cliModel) : null;
  if (!entry) return null;
  const cleaned = { ...entry, ...MODEL_OVERRIDES, ...(search ? SEARCH_MODEL_OVERRIDES : {}) };
  for (const k of REMOVED_MODEL_FIELDS) delete cleaned[k];
  return JSON.stringify({ models: [cleaned] });
}

function readCatalog(cliModel, env, search) {
  let cached = null;
  try { cached = JSON.parse(fs.readFileSync(path.join(codexHome(env), 'models_cache.json'), 'utf8')); } catch { }
  const catalog = buildCatalog(cached, cliModel, search);
  if (!catalog) throw new AiCliError('AI_MODEL_UNAVAILABLE', PROVIDER);
  return catalog;
}

function userInstructionStamp(env) {
  return USER_INSTRUCTION_FILES.map((name) => {
    try {
      const s = fs.statSync(path.join(codexHome(env), name));
      return `${name}:${s.size}:${s.mtimeMs}`;
    } catch { return `${name}:-`; }
  });
}

const flagsFor = (search) => (search ? SEARCH_ISOLATION_FLAGS : ISOLATION_FLAGS);

function isolationKey({ catalog, version, env, search }) {
  return sha({ PROVIDER, version: version || null, flags: flagsFor(search), catalog, user: userInstructionStamp(env) });
}

const tomlString = (s) => JSON.stringify(s.replaceAll('\\', '/'));

function buildArgs({ cliModel, catalogFile, instructionsFile, cwd, search = false, extra = [] }) {
  return [
    'exec', ...flagsFor(search), '-m', cliModel,
    '-c', 'model_reasoning_effort="low"',
    '-c', `model_catalog_json=${tomlString(catalogFile)}`,
    '-c', `model_instructions_file=${tomlString(instructionsFile)}`,
    ...extra, '-C', cwd, '--json', '-',
  ];
}

function prepare({ dir, catalog, systemPrompt }) {
  if (typeof systemPrompt !== 'string' || systemPrompt === '') throw new TypeError('缺少系統提示');
  const base = path.join(requireDir(dir), 'codex');
  const cwd = path.join(base, 'cwd');
  fs.mkdirSync(cwd, { recursive: true });
  return {
    cwd,
    catalogFile: writeIfChanged(path.join(base, `catalog-${sha(catalog)}.json`), catalog),
    instructionsFile: writeIfChanged(path.join(base, `system-${sha(systemPrompt)}.md`), systemPrompt),
  };
}

function classifyFailure(message) {
  const text = String(message || '');
  if (/\b429 Too Many Requests\b/i.test(text)) return 'AI_RATE_LIMITED';
  if (/\b401 Unauthorized\b/i.test(text)) return 'AI_NOT_LOGGED_IN';
  if (/\bmodel_not_found\b|model is not supported when using Codex/i.test(text)) return 'AI_MODEL_UNAVAILABLE';
  return 'AI_FAILED';
}

const SAFE_ITEMS = new Set(['agent_message', 'reasoning']);
const isTransportNotice = (item) => item.type === 'error' && /^Falling back from WebSockets\b/.test(String(item.message));

function parseLine(line) {
  try {
    const msg = JSON.parse(line);
    return msg && typeof msg === 'object' && !Array.isArray(msg) ? msg : null;
  } catch { return null; }
}

function isSearchItem(msg) {
  const { item } = msg;
  if (!item || item.type !== SEARCH_TOOL) return false;
  const action = (item.action && item.action.type) || 'other';
  return action === 'search' || (action === 'other' && msg.type === 'item.started');
}

function unsafeItem(msg, search) {
  if (!String(msg.type).startsWith('item.')) return false;
  const item = msg.item && typeof msg.item === 'object' ? msg.item : {};
  if (search && isSearchItem(msg)) return false;
  return !SAFE_ITEMS.has(item.type) && !isTransportNotice(item);
}

function createRun({ model, systemPrompt, validate, dir, env, isolation, search = false }) {
  const cliModel = cliModelOf(model, PROVIDER);
  const catalog = readCatalog(cliModel, env, search);
  assertIsolation(isolation, (version) => isolationKey({ catalog, version, env, search }), PROVIDER);
  const files = prepare({ dir, catalog, systemPrompt });
  const fail = (code) => ({ ok: false, retryable: false, code, message: code });

  return {
    cwd: files.cwd,
    resolveCommand,
    makeArgs: () => buildArgs({ cliModel, ...files, search }),
    makeInput: undefined,
    newAttempt: () => {
      let text;
      let usage;
      let failure = '';
      const searches = new Set();
      return {
        onLine: (line) => {
          const msg = parseLine(line);
          if (!msg) return undefined;
          if (unsafeItem(msg, search)) return 'ISOLATION_CHECK_FAILED';
          if (search && msg.item && msg.item.type === SEARCH_TOOL) {
            searches.add(msg.item.id);
            if (searches.size > MAX_SEARCH_USES) return 'AI_FAILED';
          }
          if (msg.type === 'item.completed' && msg.item.type === 'agent_message') text = msg.item.text;
          if (msg.type === 'turn.completed') { usage = msg.usage; return SETTLE_NOW; }
          if (msg.type === 'turn.failed') failure = msg.error && msg.error.message;
          if (msg.type === 'error') {
            failure = msg.message;
            if (/\b401 Unauthorized: Missing bearer\b/.test(String(failure))) return 'AI_NOT_LOGGED_IN';
          }
          return undefined;
        },
        interpret: (r) => {
          if (r.kind === 'stopped') return fail(r.stopValue);
          if (r.kind !== 'settled') return fail(classifyFailure(failure));
          return interpretEnvelope({ type: 'result', subtype: 'success', is_error: false, result: text, usage }, validate);
        },
      };
    },
  };
}

async function getVersion(opts = {}) {
  const r = await getClaudeVersion({ resolveCommand, ...opts, env: cliEnv(opts.env), log: providerLog(opts.log || consoleLog, PROVIDER) });
  return r.ok ? r : { ok: false, error: '查不到 Codex 的版本' };
}

async function checkLogin({ config, resolveCommand: resolve = resolveCommand, env, timeoutMs = LOGIN_CHECK_TIMEOUT_MS, log = consoleLog, ...rest } = {}) {
  let resolved;
  try { resolved = resolve(config); } catch { return { state: 'error', reason: 'not-found' }; }
  const { killTree, track, signal, cwd } = rest;
  const r = await spawnOnce({
    resolved, args: ['login', 'status'], timeoutMs, env: cliEnv(env), log: providerLog(log, PROVIDER), killTree, track, signal, cwd, maxOutputBytes: 64 * 1024,
  });
  if (r.kind !== 'exit') return { state: 'error', reason: r.kind };
  const text = `${r.stdout}\n${r.stderr}`;
  if (r.code === 0 && /^Logged in\b/m.test(text)) {
    return { state: 'ok', reason: null, method: /using ChatGPT/i.test(text) ? 'chatgpt' : /API key/i.test(text) ? 'api-key' : null };
  }
  if (/^Not logged in\b/m.test(text)) return { state: 'not-logged-in', reason: null };
  return { state: 'unknown', reason: `exit=${r.code}` };
}

function collectTools(node, found = []) {
  if (Array.isArray(node)) { for (const v of node) collectTools(v, found); return found; }
  if (!node || typeof node !== 'object') return found;
  for (const [k, v] of Object.entries(node)) {
    if (k !== 'tools') { collectTools(v, found); continue; }
    for (const t of Array.isArray(v) ? v : [v]) {
      if (t && Array.isArray(t.tools)) collectTools({ tools: t.tools }, found);
      else found.push(String((t && (t.name || (t.function && t.function.name) || t.type)) || '(unknown)'));
    }
  }
  return found;
}

function extraInput(body) {
  const known = (text) => text === '' || text === CHECK_SYSTEM_PROMPT || text.trim() === CHECK_PROMPT || text.startsWith('<collaboration_mode>');
  if (body.instructions !== undefined && !known(String(body.instructions))) return 'EXTRA_INPUT';
  if (!Array.isArray(body.input)) return 'EXTRA_INPUT';
  for (const item of body.input) {
    if (item && item.type === 'additional_tools') continue;
    if (!item || item.type !== 'message' || !Array.isArray(item.content)) return 'EXTRA_INPUT';
    for (const c of item.content) {
      const text = c && typeof c.text === 'string' ? c.text : null;
      if (text !== null && text.startsWith('# AGENTS.md instructions')) return 'USER_INSTRUCTIONS';
      if (text === null || !known(text)) return 'EXTRA_INPUT';
    }
  }
  return null;
}

function requestProblem(body, cliModel, search = false) {
  if (!body || typeof body !== 'object' || body.model !== cliModel) return 'REQUEST_INVALID';
  const tools = collectTools(body);
  if (tools.some((t) => t !== ALLOWED_TOOL && !(search && t === SEARCH_TOOL))) return 'TOOLS_NOT_EMPTY';
  if (tools.length === 0 || (search && !tools.includes(SEARCH_TOOL))) return 'TOOLS_UNREADABLE';
  return extraInput(body);
}

const REASONS = Object.freeze({
  AI_NOT_FOUND: '找不到 Codex',
  AI_MODEL_UNAVAILABLE: 'Codex 的型號清單裡沒有這個模型',
  SPAWN_FAILED: '無法啟動 Codex',
  TIMEOUT: 'Codex 沒有在時限內送出請求',
  ABORTED: '自檢被中止',
  OUTPUT_TOO_LARGE: 'Codex 輸出過大',
  NO_REQUEST: 'Codex 沒有送出請求就結束',
  REQUEST_INVALID: '看不懂 Codex 送出的請求',
  TOOLS_NOT_EMPTY: 'Codex 還帶著其他工具',
  TOOLS_UNREADABLE: '讀不到 Codex 的工具清單',
  USER_INSTRUCTIONS: 'Codex 會帶入你的全域 AGENTS.md',
  EXTRA_INPUT: 'Codex 送出了多餘的內容',
  UNSAFE_ITEM: 'Codex 執行了翻譯以外的動作',
  CHECK_ERROR: '自檢過程出錯',
});

async function startCheckServer() {
  const secretPath = `/${crypto.randomBytes(16).toString('hex')}/v1`;
  const bodies = [];
  const server = http.createServer((req, res) => {
    if (req.method !== 'POST' || req.url !== `${secretPath}/responses`) { req.resume(); res.writeHead(404); res.end(); return; }
    const chunks = [];
    let bytes = 0;
    req.on('data', (c) => { bytes += c.length; if (bytes <= MAX_CHECK_BODY_BYTES) chunks.push(c); });
    req.on('end', () => {
      let body = null;
      if (bytes <= MAX_CHECK_BODY_BYTES) { try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { } }
      bodies.push(body);
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
      send('response.created', { response: { id: 'r1' } });
      send('response.output_item.done', { output_index: 0, item: { type: 'message', id: 'm1', role: 'assistant', content: [{ type: 'output_text', text: 'OK' }] } });
      send('response.completed', { response: { id: 'r1', usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } });
      res.end();
    });
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  return {
    bodies,
    baseUrl: `http://127.0.0.1:${server.address().port}${secretPath}`,
    close: () => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }),
  };
}

async function runIsolationCheck({ cliModel, search, catalog, dir, config, resolve, env, timeoutMs, log, killTree, track, signal }) {
  let resolved;
  try { resolved = resolve(config); } catch (e) { return e && e.code === 'AI_NOT_FOUND' ? 'AI_NOT_FOUND' : 'CHECK_ERROR'; }
  const files = prepare({ dir, catalog, systemPrompt: CHECK_SYSTEM_PROMPT });
  const server = await startCheckServer();
  try {
    const provider = 'model_providers.yakuru_check';
    const r = await spawnOnce({
      resolved,
      args: buildArgs({ cliModel, ...files, search, extra: [
        '-c', 'model_provider="yakuru_check"', '-c', `${provider}.name="yakuru_check"`, '-c', `${provider}.base_url="${server.baseUrl}"`,
        '-c', `${provider}.wire_api="responses"`, '-c', `${provider}.env_key="${CHECK_KEY_VAR}"`,
      ] }),
      input: CHECK_PROMPT, timeoutMs, log, killTree, track, signal, cwd: files.cwd,
      env: cliEnv({ ...env, [CHECK_KEY_VAR]: 'local-check', HTTP_PROXY: undefined, HTTPS_PROXY: undefined, ALL_PROXY: undefined }),
      onLine: (line) => {
        const msg = parseLine(line);
        return msg && unsafeItem(msg) ? 'UNSAFE_ITEM' : undefined;
      },
    });
    const problem = server.bodies.map((b) => requestProblem(b, cliModel, search)).find(Boolean);
    if (problem) return problem;
    const byKind = { 'spawn-error': 'SPAWN_FAILED', timeout: 'TIMEOUT', abort: 'ABORTED', overflow: 'OUTPUT_TOO_LARGE', stopped: 'UNSAFE_ITEM' };
    if (byKind[r.kind]) return byKind[r.kind];
    if (server.bodies.length === 0) return 'NO_REQUEST';
    return r.code === 0 ? null : 'CHECK_ERROR';
  } finally {
    await server.close();
  }
}

async function checkIsolation({
  model = 'gpt-astra', search = false, dir, config, version = null, resolveCommand: resolve = resolveCommand, env, cache, force, now,
  timeoutMs = ISOLATION_TIMEOUT_MS, log = consoleLog, killTree, track, signal,
} = {}) {
  requireDir(dir);
  const result = (reasonCode, key, started) => ({
    ok: reasonCode === null, reason: reasonCode === null ? null : REASONS[reasonCode], reasonCode, checkedVersion: version, key, durationMs: Date.now() - started,
  });
  const cliModel = cliModelOf(model, PROVIDER);
  let catalog;
  try { catalog = readCatalog(cliModel, env, search); } catch { return result('AI_MODEL_UNAVAILABLE', null, Date.now()); }
  const key = isolationKey({ catalog, version, env, search });
  return cachedCheck({
    cache, key, force, now, failTtlMs: ISOLATION_FAIL_TTL_MS,
    run: async () => {
      const started = Date.now();
      let code;
      try {
        code = await runIsolationCheck({ cliModel, search, catalog, dir, config, resolve, env, timeoutMs, log: providerLog(log, PROVIDER), killTree, track, signal });
      } catch { code = 'CHECK_ERROR'; }
      return result(code, key, started);
    },
  });
}

module.exports = {
  PROVIDER, ISOLATION_FLAGS, SEARCH_ISOLATION_FLAGS, MAX_SEARCH_USES, ISOLATION_REASONS: REASONS, resolveCommand, getVersion, checkLogin, checkIsolation, createRun,
  buildArgs, buildCatalog, classifyFailure, requestProblem, nativeCodex,
};
