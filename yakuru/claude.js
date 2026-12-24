'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const { StringDecoder } = require('node:string_decoder');

const { ALLOWED_MODELS } = require('./config');

const ISOLATION_FLAGS = Object.freeze([
  '--setting-sources', '',
  '--safe-mode',
  '--strict-mcp-config',
  '--tools', '',
  '--permission-mode', 'dontAsk',
  '--no-session-persistence',
]);

// 只給「上網查作品譯名」那一次用：比 ISOLATION_FLAGS 只多 WebSearch 一個工具（plans/yakuru-work-terms.md）
const SEARCH_FLAGS = Object.freeze([
  '--setting-sources', '',
  '--safe-mode',
  '--strict-mcp-config',
  '--tools', 'WebSearch',
  '--allowedTools', 'WebSearch',
  '--permission-mode', 'dontAsk',
  '--no-session-persistence',
  '--effort', 'low',
]);
const MAX_SEARCH_USES = 2;

const RETRY_MARKER = '【上一次的回覆無法使用】';
const MIN_RETRY_MS = 1000;
const MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
const CLOSE_WAIT_MS = 5000;
const LINGER_MS = 15000;
const SETTLE_NOW = Symbol('settle-now');
const MAX_LINGERING = 4;
const lingering = new Set();
const LIST_PROCESSES_TIMEOUT_MS = 5000;
const CONFIRM_GONE_MS = 2000;
const ISOLATION_TIMEOUT_MS = 5000;
const VERSION_TIMEOUT_MS = 10000;
const VERSION_TTL_OK_MS = 10 * 60 * 1000;
const VERSION_TTL_FAIL_MS = 30 * 1000;
const LOGIN_CHECK_TIMEOUT_MS = 10000;
const WORK_DIR = path.join(os.tmpdir(), 'yakuru-claude-cwd');

const SESSION_ENV_VARS = new Set([
  'CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_CODE_CHILD_SESSION',
  'CLAUDE_CODE_MESSAGING_SOCKET', 'CLAUDE_CODE_MESSAGING_TOKEN', 'CLAUDE_PID', 'CLAUDE_CODE_EXECPATH',
  'CLAUDE_EFFORT', 'CLAUDE_AGENT_SDK_VERSION', 'CLAUDE_PLUGIN_DATA', 'CLAUDE_CODE_CHILD_NOTES_DIR',
  'CLAUDE_CODE_SESSION_ATTENDED', 'CLAUDE_CODE_EMIT_STARTUP_TIMING', 'CLAUDE_CODE_STARTUP_FAILURE_RESULTS',
  'CLAUDE_CODE_STARTER_READS_FOLDER_SETTINGS',
]);

const HTTP_STATUS = {
  SPAWN_ERROR: 502,
  TIMEOUT: 504,
  CLAUDE_EXIT_ERROR: 502,
  CLAUDE_ENVELOPE_ERROR: 502,
  INVALID_MODEL_JSON: 502,
  SCHEMA_MISMATCH: 502,
  ISOLATION_CHECK_FAILED: 503,
  SHUTTING_DOWN: 503,
  CLAUDE_NOT_LOGGED_IN: 503,
  CLAUDE_NOT_FOUND: 503,
};

const NOT_LOGGED_IN_MESSAGE = 'Claude Code 還沒登入：請在終端機執行 claude，照提示登入（登入後會自動恢復）';
const NOT_FOUND_MESSAGE = '找不到 Claude Code：請看設定頁的安裝說明';

class ClaudeError extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    this.name = 'ClaudeError';
    this.code = code;
    this.status = HTTP_STATUS[code] || 502;
    Object.assign(this, extra);
  }
}

const defaultLog = {
  info: (...a) => console.log(...a),
  warn: (...a) => console.warn(...a),
};

const delay = (ms) => new Promise((r) => { const t = setTimeout(r, ms); if (t.unref) t.unref(); });

const API_KEY_VAR = 'ANTHROPIC_API_KEY';
const OTHER_BILLING_VARS = Object.freeze(['ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_PROFILE']);
const KEY_REDIRECT_VARS = new Set([...OTHER_BILLING_VARS, 'ANTHROPIC_BASE_URL', 'ANTHROPIC_CUSTOM_HEADERS', 'CLAUDE_CODE_OAUTH_TOKEN']);
const PROVIDER_VAR_RE = /^CLAUDE_CODE_USE_/i;

// 繼承來的 API 金鑰一律不給子行程；extra 帶金鑰時連會改送別處的變數也拿掉；extra 的值是 undefined＝刪掉那個變數（plans/yakuru-api-credit.md「做法」4）
function childEnv(extra, source = process.env) {
  const added = Object.entries(extra || {});
  const usesKey = added.some(([k, v]) => k === API_KEY_VAR && v);
  const removed = new Set([API_KEY_VAR, ...added.filter(([, v]) => v === undefined).map(([k]) => k.toUpperCase())]);
  const env = {};
  for (const [k, v] of Object.entries(source)) {
    const name = k.toUpperCase();
    if (SESSION_ENV_VARS.has(name) || removed.has(name)) continue;
    if (usesKey && (KEY_REDIRECT_VARS.has(name) || PROVIDER_VAR_RE.test(name))) continue;
    env[k] = v;
  }
  for (const [k, v] of added) if (v !== undefined) env[k] = v;
  return env;
}

function subscriptionEnv(source = process.env) {
  const names = [...OTHER_BILLING_VARS, ...Object.keys(source).filter((k) => PROVIDER_VAR_RE.test(k))];
  return Object.fromEntries(names.map((k) => [k, undefined]));
}

function ensureWorkDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

const WRAPPER_TARGET_RE = /(?:%dp0%|\$basedir)[\\/]+([^"\s]+?\.(?:exe|js|cjs|mjs))/i;

function defaultFindCandidates() {
  if (process.platform !== 'win32') {
    try {
      return execFileSync('which', ['-a', 'claude'], { encoding: 'utf8', timeout: 5000 })
        .split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    } catch { return []; }
  }
  try {
    return execFileSync('where.exe', ['claude'], { encoding: 'utf8', windowsHide: true, timeout: 5000 })
      .split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  } catch { return []; }
}

function toCommand(file, prefix, execPath) {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.js' || ext === '.cjs' || ext === '.mjs') return { command: execPath, prefixArgs: [file, ...prefix] };
  if (ext === '.cmd' || ext === '.bat' || ext === '.ps1') {
    throw new ClaudeError('SPAWN_ERROR', `不支援用 ${ext} 包裝檔啟動 claude（必須經 shell，引數無法安全跳脫）：請改指向 claude.exe 或 cli.js`);
  }
  return { command: file, prefixArgs: [...prefix] };
}

function resolveClaudeCommand(config, deps = {}) {
  const {
    env = process.env,
    platform = process.platform,
    exists = (p) => fs.existsSync(p),
    readFile = (p) => fs.readFileSync(p, 'utf8'),
    findCandidates = defaultFindCandidates,
    execPath = process.execPath,
  } = deps;
  const pathApi = platform === 'win32' ? path.win32 : path.posix;
  const c = (config && config.claude) || { command: 'auto', argsPrefix: [] };
  const prefix = Array.isArray(c.argsPrefix) ? c.argsPrefix.slice() : [];

  if (c.command && c.command !== 'auto') return toCommand(c.command, prefix, execPath);

  if (env.CLAUDE_BIN) {
    if (!exists(env.CLAUDE_BIN)) {
      throw new ClaudeError('SPAWN_ERROR', `環境變數 CLAUDE_BIN 指向的檔案不存在：${env.CLAUDE_BIN}`);
    }
    return toCommand(env.CLAUDE_BIN, prefix, execPath);
  }

  for (const hit of findCandidates()) {
    const ext = pathApi.extname(hit).toLowerCase();
    if (ext === '.exe') {
      if (exists(hit)) return toCommand(hit, prefix, execPath);
      continue;
    }
    if (ext === '' || ext === '.cmd' || ext === '.ps1') {
      let text = '';
      try { text = readFile(hit); } catch { continue; }
      const m = String(text).match(WRAPPER_TARGET_RE);
      if (m) {
        const target = pathApi.join(pathApi.dirname(hit), m[1].replace(/[\\/]+/g, pathApi.sep));
        if (exists(target)) return toCommand(target, prefix, execPath);
        continue;
      }
      if (platform !== 'win32' && ext === '' && exists(hit)) return toCommand(hit, prefix, execPath);
    }
  }

  if (platform === 'win32' && env.USERPROFILE) {
    const guess = pathApi.join(env.USERPROFILE, '.local', 'bin', 'claude.exe');
    if (exists(guess)) return toCommand(guess, prefix, execPath);
  }

  if (env.APPDATA) {
    const guess = pathApi.join(env.APPDATA, 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
    if (exists(guess)) return toCommand(guess, prefix, execPath);
  }

  throw new ClaudeError('SPAWN_ERROR', '找不到 claude 可執行檔。請先安裝 Claude Code，或設定環境變數 CLAUDE_BIN 指向 claude.exe 的完整路徑', { notFound: true });
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function buildArgs({ model, systemPrompt, jsonSchema, outputFormat = 'json', partial = false, inputFormat, env, bare = false }) {
  if (!ALLOWED_MODELS.includes(model)) throw new ClaudeError('SPAWN_ERROR', `不允許的模型：${model}`);
  if (typeof systemPrompt !== 'string' || systemPrompt === '') throw new ClaudeError('SPAWN_ERROR', '缺少系統提示');
  const args = ['-p', '--output-format', outputFormat];
  if (outputFormat === 'stream-json') {
    args.push('--verbose');
    if (partial === true) args.push('--include-partial-messages');
  }
  if (inputFormat === 'stream-json') args.push('--input-format', 'stream-json');
  args.push('--model', model);
  // 省掉 CLI 附的環境說明；只吃 API 金鑰、不讀月費登入（plans/yakuru-api-credit.md「實作補充」）
  if (bare === true) args.push('--bare');
  args.push(...ISOLATION_FLAGS);
  // Haiku 不理 MAX_THINKING_TOKENS，關思考要另帶旗標（docs/knowledge/integrations/claude-cli-headless-isolation.md）
  if (model === 'haiku' && env && env.MAX_THINKING_TOKENS === '0') args.push('--effort', 'low');
  args.push('--system-prompt', systemPrompt);
  if (jsonSchema) args.push('--json-schema', JSON.stringify(jsonSchema));
  return args;
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function waitForClose(child, ms) {
  return new Promise((resolve) => {
    const t = setTimeout(() => { child.removeListener('close', onClose); resolve(false); }, ms);
    function onClose() { clearTimeout(t); resolve(true); }
    child.once('close', onClose);
  });
}

function isAlive(child) {
  return child.exitCode === null && child.signalCode === null;
}

const FILETIME_EPOCH_OFFSET_MS = 11644473600000n;
const PS_LIST_COMMAND = [
  '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
  "Get-CimInstance Win32_Process | ForEach-Object { $c = $_.CreationDate; $t = if ($c) { $c.ToFileTimeUtc() } else { '' }; '{0}|{1}|{2}|{3}' -f $_.ProcessId, $_.ParentProcessId, $t, $_.Name }",
].join('; ');

function parseProcessList(text) {
  const out = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const parts = line.split('|');
    if (parts.length < 4) continue;
    const pid = Number(parts[0]);
    const ppid = Number(parts[1]);
    if (!Number.isInteger(pid) || !Number.isInteger(ppid)) continue;
    let createdAt = null;
    if (/^\d+$/.test(parts[2])) {
      createdAt = Number(BigInt(parts[2]) / 10000n - FILETIME_EPOCH_OFFSET_MS);
    }
    out.push({ pid, ppid, createdAt, name: parts.slice(3).join('|') });
  }
  return out;
}

function listProcesses({ timeoutMs = LIST_PROCESSES_TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    let ps;
    try {
      ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', PS_LIST_COMMAND], {
        stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, shell: false,
      });
    } catch (e) { reject(e); return; }
    const out = [];
    const err = [];
    let settled = false;
    const done = (fn, v) => { if (settled) return; settled = true; clearTimeout(t); fn(v); };
    const t = setTimeout(() => {
      try { ps.kill(); } catch { }
      done(reject, new Error(`列出行程超過 ${timeoutMs / 1000} 秒`));
    }, timeoutMs);
    ps.stdout.on('data', (c) => out.push(c));
    ps.stderr.on('data', (c) => err.push(c));
    ps.once('error', (e) => done(reject, e));
    ps.once('close', (code) => {
      if (code !== 0) {
        done(reject, new Error(`powershell 結束碼 ${code}：${snippet(Buffer.concat(err).toString('utf8'), 200)}`));
        return;
      }
      const list = parseProcessList(Buffer.concat(out).toString('utf8'));
      if (list.length === 0) done(reject, new Error('powershell 沒有列出任何行程'));
      else done(resolve, list);
    });
  });
}

function selectDescendants(list, { rootPid, spawnedAt, killedAt, skewMs = 2000 }) {
  if (!Array.isArray(list) || !Number.isFinite(spawnedAt) || !Number.isFinite(killedAt)) return [];
  const byParent = new Map();
  for (const p of list) {
    if (!p || !Number.isInteger(p.pid) || !Number.isInteger(p.ppid) || !Number.isFinite(p.createdAt)) continue;
    if (p.pid === p.ppid) continue;
    if (!byParent.has(p.ppid)) byParent.set(p.ppid, []);
    byParent.get(p.ppid).push(p);
  }
  const selected = new Map();
  const queue = [];
  for (const p of byParent.get(rootPid) || []) {
    if (p.pid === rootPid || selected.has(p.pid)) continue;
    if (p.createdAt >= spawnedAt - skewMs && p.createdAt <= killedAt + skewMs) {
      selected.set(p.pid, p);
      queue.push(p);
    }
  }
  while (queue.length) {
    const parent = queue.shift();
    for (const c of byParent.get(parent.pid) || []) {
      if (c.pid === rootPid || selected.has(c.pid)) continue;
      if (c.createdAt >= parent.createdAt) {
        selected.set(c.pid, c);
        queue.push(c);
      }
    }
  }
  return [...selected.values()];
}

function pidExists(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

async function killTree(child, {
  log = defaultLog, spawnedAt, closeWaitMs = CLOSE_WAIT_MS,
  listProcesses: listFn = listProcesses, listTimeoutMs = LIST_PROCESSES_TIMEOUT_MS,
  killPid = (pid) => process.kill(pid), confirmWaitMs = CONFIRM_GONE_MS,
} = {}) {
  if (!isAlive(child)) return { clean: true, skipped: true };
  const closed = waitForClose(child, closeWaitMs);

  if (process.platform !== 'win32') {
    let ok = false;
    try {
      process.kill(-child.pid, 'SIGTERM');
      ok = true;
      setTimeout(() => { if (isAlive(child)) { try { process.kill(-child.pid, 'SIGKILL'); } catch { } } }, 1000).unref();
    } catch { ok = false; }
    let clean = true;
    if (!ok && isAlive(child)) {
      try { child.kill(); } catch { }
      log.warn(`[yakuru] ${new Date().toISOString()} 警告：無法結束 pid=${child.pid} 的行程群組，已改用 child.kill()，可能留下子行程`);
      clean = false;
    }
    const didClose = await closed;
    return { clean: clean && didClose };
  }

  const rootPid = child.pid;
  try { child.kill(); } catch { }
  const killedAt = Date.now();
  const didClose = await closed;
  const warn = (why) => log.warn(`[yakuru] ${new Date().toISOString()} 警告：清理 claude 子程序（pid=${rootPid}）未完成：${why}`);

  if (!Number.isFinite(spawnedAt)) {
    warn(`缺少啟動時間，只結束了本體，無法確認有沒有子行程${didClose ? '' : '；本體也沒有在時限內結束'}`);
    return { clean: false };
  }
  let list;
  try {
    list = await listFn({ timeoutMs: listTimeoutMs });
  } catch (e) {
    warn(`列出行程失敗（${e.message}），只結束了本體，無法確認有沒有子行程${didClose ? '' : '；本體也沒有在時限內結束'}`);
    return { clean: false };
  }
  const descendants = selectDescendants(list, { rootPid, spawnedAt, killedAt });

  for (const p of descendants) {
    try { killPid(p.pid); } catch { }
  }
  const end = Date.now() + confirmWaitMs;
  let remaining = descendants.filter((p) => pidExists(p.pid));
  while (remaining.length && Date.now() < end) {
    await delay(25);
    remaining = remaining.filter((p) => pidExists(p.pid));
  }

  const problems = [];
  if (!didClose) problems.push(`本體沒有在 ${closeWaitMs / 1000} 秒內結束`);
  if (remaining.length) problems.push(`有 ${remaining.length} 個子行程清不掉（pid ${remaining.map((p) => p.pid).join(', ')}）`);
  if (problems.length) {
    warn(problems.join('；'));
    return { clean: false, descendants: descendants.length };
  }
  return { clean: true, descendants: descendants.length };
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function spawnChild({ resolved, args, env, cwd }) {
  const workDir = ensureWorkDir(cwd || WORK_DIR);
  const spawnedAt = Date.now();
  const child = spawn(resolved.command, [...resolved.prefixArgs, ...args], {
    cwd: workDir,
    env: childEnv(env),
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
    detached: process.platform !== 'win32',
    shell: false,
  });
  return { child, spawnedAt };
}

function spawnOnce({
  resolved, args, input = '', timeoutMs, killTree: killFn = killTree, log = defaultLog,
  signal, env, track, maxOutputBytes = MAX_OUTPUT_BYTES, closeWaitMs = CLOSE_WAIT_MS,
  cwd, onLine, keepStdinOpen = false, lingerMs = LINGER_MS, maxLingering = MAX_LINGERING, warm,
}) {
  return new Promise((resolve) => {
    if (signal && signal.aborted) { resolve({ kind: 'abort' }); return; }
    for (const l of lingering) {
      if (lingering.size < Math.max(0, maxLingering)) break;
      lingering.delete(l);
      l.stop();
    }
    let child;
    let spawnedAt;
    if (warm) {
      ({ child, spawnedAt } = warm);
    } else {
      try {
        ({ child, spawnedAt } = spawnChild({ resolved, args, env, cwd }));
      } catch (error) {
        resolve({ kind: 'spawn-error', error });
        return;
      }
    }

    const out = [];
    const err = [];
    let bytes = 0;
    let reason = null;
    let done = false;
    let lineBuf = '';
    const decoder = onLine ? new StringDecoder('utf8') : null;
    let stopValue;
    let stdinClosed = false;
    let settledEarly = false;
    const closeStdin = () => {
      if (stdinClosed) return;
      stdinClosed = true;
      try { child.stdin.end(); } catch { }
    };
    const lineCtl = keepStdinOpen === true ? { closeStdin } : null;
    if (track && child.pid) track.add(child);
    const closed = new Promise((r) => child.once('close', (code, sig) => r({ code, sig })));

    let lingerEntry = null;
    const finish = (result) => {
      if (done) return;
      done = true;
      if (lingerEntry) lingering.delete(lingerEntry);
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
      if (track) track.delete(child);
      resolve({ pid: child.pid, ...result });
    };

    const terminate = async (why) => {
      if (reason || done) return;
      reason = why;
      clearTimeout(timer);
      let r;
      try { r = await killFn(child, { log, spawnedAt }); } catch (e) { r = { clean: false, error: e }; }
      if (!r || r.clean === false) {
        log.warn(`[yakuru] ${new Date().toISOString()} 警告：結束 claude 子程序（pid=${child.pid}）未確認乾淨，可能留下子行程`);
      }
      const settled = await Promise.race([closed.then(() => true), delay(closeWaitMs).then(() => false)]);
      finish({ kind: why, clean: Boolean(r && r.clean !== false && settled), stopValue,
        stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') });
    };

    const settleEarly = () => {
      if (settledEarly || reason || done) return;
      settledEarly = true;
      resolve({ pid: child.pid, kind: 'settled',
        stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') });
      clearTimeout(timer);
      timer = setTimeout(() => terminate('timeout'), Math.max(0, lingerMs));
      lingerEntry = { stop: () => terminate('timeout') };
      lingering.add(lingerEntry);
    };

    const onAbort = () => { terminate('abort'); };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    let timer = setTimeout(() => terminate('timeout'), Math.max(0, timeoutMs));

    const collect = (arr) => (chunk) => {
      if (reason) return;
      bytes += chunk.length;
      if (bytes > maxOutputBytes) { terminate('overflow'); return; }
      arr.push(chunk);
      if (onLine && arr === out) {
        let from = lineBuf.length;
        lineBuf += decoder.write(chunk);
        let idx;
        while ((idx = lineBuf.indexOf('\n', from)) !== -1) {
          const line = lineBuf.slice(0, idx).trim();
          lineBuf = lineBuf.slice(idx + 1);
          from = 0;
          if (!line) continue;
          const v = lineCtl ? onLine(line, lineCtl) : onLine(line);
          if (v === SETTLE_NOW) { settleEarly(); continue; }
          if (v !== undefined) { stopValue = v; terminate('stopped'); return; }
        }
      }
    };
    const onOut = collect(out);
    const onErr = collect(err);
    if (warm) {
      for (const c of warm.err || []) onErr(c);
      for (const c of warm.out || []) onOut(c);
    }
    child.stdout.on('data', onOut);
    child.stderr.on('data', onErr);
    child.stdin.on('error', () => { });

    child.once('error', (error) => {
      if (!child.pid) finish({ kind: 'spawn-error', error });
    });
    closed.then(({ code, sig }) => {
      if (reason) return;
      finish({ kind: 'exit', code, signal: sig,
        stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') });
    });

    if (child.pid && !reason) {
      if (lineCtl) child.stdin.write(input, 'utf8');
      else child.stdin.end(input, 'utf8');
    }
  });
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function snippet(s, n = 300) {
  const t = String(s || '').trim();
  return t.length > n ? t.slice(0, n) + '…' : t;
}

function stripFence(text) {
  return String(text).trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
}

const SPOT_CLASSES = ['quote', 'backslash', 'cjk', 'letter', 'digit', 'space', 'punct', 'other', 'none'];
function charClass(c) {
  if (c === undefined) return 'none';
  if (c === '"') return 'quote';
  if (c === '\\') return 'backslash';
  if (/[\u3000-\u303f\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(c)) return 'cjk';
  if (/[A-Za-z]/.test(c)) return 'letter';
  if (/[0-9]/.test(c)) return 'digit';
  if (/\s/.test(c)) return 'space';
  if (/[!-\/:-@[-`{-~]/.test(c)) return 'punct';
  return 'other';
}
function jsonErrorSpot(raw, err) {
  try {
    const m = /position (\d+)/.exec(String(err && err.message));
    if (typeof raw !== 'string' || !m) return null;
    const t = stripFence(raw).trim();
    const at = Number(m[1]);
    if (!Number.isSafeInteger(at) || at > t.length) return null;
    return { at, near: `${charClass(t[at - 1])}|${charClass(t[at])}` };
  } catch {
    return null;
  }
}

function classifyInvalidJson(raw) {
  if (typeof raw !== 'string') return { kind: 'empty', len: 0 };
  const len = raw.length;
  try {
    const t = stripFence(raw).trim();
    if (t === '') return { kind: 'empty', len };
    if (t[0] !== '{' && t[0] !== '[') return { kind: /[{[]/.test(t) ? 'extra_text' : 'other', len };
    const stack = [];
    let inStr = false;
    let esc = false;
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (inStr) {
        if (esc) esc = false;
        else if (c === '\\') esc = true;
        else if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') inStr = true;
      else if (c === '{' || c === '[') stack.push(c);
      else if (c === '}' || c === ']') {
        if (stack.pop() !== (c === '}' ? '{' : '[')) return { kind: 'other', len };
        if (stack.length === 0) return { kind: t.slice(i + 1).trim() ? 'extra_text' : 'other', len };
      }
    }
    return { kind: 'truncated', len };
  } catch {
    return { kind: 'other', len };
  }
}

const RETRY_HINT_NO_CONTENT = '模型沒有回傳任何內容';
const RETRY_HINT_INVALID_JSON = '回覆不是合法 JSON';

// 「沒登入」的外殼（步驟 0 實測，plans/yakuru-claude-onboarding.md）：沒有任何登入資料時，json、stream-json、預熱池、
function isNotLoggedIn(envelope) {
  if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)) return false;
  if (envelope.is_error !== true || typeof envelope.result !== 'string') return false;
  if (typeof envelope.api_error_status === 'number') return false;
  return /^Not logged in\b/.test(envelope.result) && envelope.result.includes('/login');
}
function notLoggedIn(envelope) {
  return { ok: false, retryable: false, code: 'CLAUDE_NOT_LOGGED_IN', envelope, message: NOT_LOGGED_IN_MESSAGE };
}

const CREDIT_ERROR_MESSAGES = Object.freeze({
  'credit-exhausted': 'Claude API 額度已用完',
  'spend-limit': 'Claude API 拒絕：已到你在 Console 自己設的花費上限（不是額度用完）',
  auth: 'Claude API 金鑰無效或已停用：請到設定頁重新貼一把，或取消勾選使用 API 額度',
  billing: 'Claude API 拒絕：帳單有問題，請到 Console 的帳單頁查看',
  permission: 'Claude API 拒絕：這把金鑰沒有權限',
  'rate-limit': 'Claude API 請求太頻繁，請稍後再試',
  overloaded: 'Claude API 目前過載，請稍後再試',
  server: 'Claude API 伺服器錯誤，請稍後再試',
  connection: '連不上 Claude API，請檢查網路',
  other: 'Claude API 回報錯誤',
  unknown: '使用 API 額度呼叫 claude 失敗',
});

const EXHAUSTED_RE = /^Credit balance (?:is )?too low/;
const EXHAUSTED_OFFICIAL = 'Your credit balance is too low to access the Anthropic API';
const SPEND_LIMIT_TEXT = 'You have reached your specified API usage limits';
const API_ERROR_BY_TYPE = Object.freeze({
  billing_error: 'billing', authentication_error: 'auth', permission_error: 'permission', rate_limit_error: 'rate-limit', overloaded_error: 'overloaded',
});
const API_ERROR_BY_STATUS = Object.freeze({ 401: 'auth', 402: 'billing', 403: 'permission', 429: 'rate-limit', 529: 'overloaded' });

// 判斷依據是實測的外殼（plans/yakuru-api-credit.md「實測」、「做法」6）
function classifyApiError(envelope) {
  if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope) || envelope.is_error !== true) return null;
  const text = typeof envelope.result === 'string' ? envelope.result : '';
  if (EXHAUSTED_RE.test(text) || text.includes(EXHAUSTED_OFFICIAL)) return 'credit-exhausted';
  if (text.includes(SPEND_LIMIT_TEXT)) return 'spend-limit';
  const status = envelope.api_error_status;
  const known = (map, key) => (Object.hasOwn(map, key) ? map[key] : null);
  const code = known(API_ERROR_BY_TYPE, envelope.api_error_type) || known(API_ERROR_BY_STATUS, status);
  if (code) return code;
  if (envelope.api_error === 'connection_failed') return 'connection';
  if (typeof status !== 'number') return null;
  return status >= 500 ? 'server' : 'other';
}

function cliFailure(code, message, envelope) {
  const apiError = classifyApiError(envelope);
  return { ok: false, retryable: false, code, message, quotesCli: true, ...(envelope ? { envelope } : {}), ...(apiError ? { apiError } : {}) };
}

function interpretExit(r, validate) {
  let envelope = null;
  try { envelope = JSON.parse(r.stdout); } catch { envelope = null; }
  const isEnvelope = envelope && typeof envelope === 'object' && !Array.isArray(envelope);

  if (r.code !== 0) {
    if (isEnvelope && isNotLoggedIn(envelope)) return notLoggedIn(envelope);
    const detail = isEnvelope && envelope.result ? envelope.result : (r.stderr || r.stdout);
    return cliFailure('CLAUDE_EXIT_ERROR',
      `claude 結束碼 ${r.code === null ? r.signal : r.code}：${snippet(detail) || '（沒有輸出）'}`, isEnvelope ? envelope : null);
  }
  if (!isEnvelope) {
    return cliFailure('CLAUDE_ENVELOPE_ERROR', `claude 的輸出不是預期的 JSON 外殼：${snippet(r.stdout, 200) || '（空白）'}`, null);
  }
  return interpretEnvelope(envelope, validate);
}

function interpretEnvelope(envelope, validate) {
  if (isNotLoggedIn(envelope)) return notLoggedIn(envelope);
  if (envelope.is_error === true || envelope.subtype !== 'success') {
    return cliFailure('CLAUDE_EXIT_ERROR', `claude 回報錯誤（${envelope.subtype}）：${snippet(envelope.result)}`, envelope);
  }

  let data = envelope.structured_output;
  if (data === undefined || data === null) {
    if (typeof envelope.result !== 'string') {
      return { ok: false, retryable: true, code: 'INVALID_MODEL_JSON', envelope,
        message: '模型沒有回傳任何內容', retryHint: RETRY_HINT_NO_CONTENT, jsonDiag: classifyInvalidJson(envelope.result) };
    }
    try {
      data = JSON.parse(stripFence(envelope.result));
    } catch (e) {
      return { ok: false, retryable: true, code: 'INVALID_MODEL_JSON', envelope,
        message: `模型回覆不是合法 JSON（${e.message}）`, retryHint: RETRY_HINT_INVALID_JSON,
        jsonDiag: { ...classifyInvalidJson(envelope.result), ...(jsonErrorSpot(envelope.result, e) || {}) } };
    }
  }
  if (validate) {
    try { validate(data); } catch (e) {
      return { ok: false, retryable: true, code: 'SCHEMA_MISMATCH', envelope, message: e.message, retryHint: e.message };
    }
  }
  return { ok: true, data, envelope };
}

function retryPrompt(prompt, hint) {
  return `${prompt}\n\n${RETRY_MARKER}\n上一次的回覆有問題：${hint}\n請修正後重新回覆，只輸出符合要求的 JSON，不要加任何說明或程式碼圍欄。`;
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

async function runClaudeJson(opts) {
  const { model, systemPrompt, jsonSchema, validate } = opts;
  return runAttempts(opts, {
    makeArgs: ({ bare }) => buildArgs({ model, systemPrompt, jsonSchema, env: opts.env, bare }),
    newAttempt: () => ({ onLine: undefined, interpret: (r) => interpretExit(r, validate) }),
  });
}

// pool（選填，claude-pool.js 的預熱池，plans/imt-lite-speed.md 項目 D）：池子開著（pool.enabled()）就改用
// onText(累積文字)／onReset()（選填，網頁翻譯的「翻好一段先顯示」用，plans/imt-lite-stream-partial.md）：語意同 runClaudeJsonStream——
async function runClaudeJsonFast(opts) {
  const { model, systemPrompt, jsonSchema, validate, pool, onText, onReset } = opts;
  const pooled = Boolean(pool && typeof pool.enabled === 'function' && pool.enabled());
  const safe = (fn, ...a) => { if (typeof fn === 'function') { try { fn(...a); } catch { } } };
  let attempts = 0;
  return runAttempts(opts, {
    makeArgs: ({ bare }) => buildArgs({ model, systemPrompt, jsonSchema, outputFormat: 'stream-json', partial: true,
      inputFormat: pooled ? 'stream-json' : undefined, env: opts.env, bare }),
    makeInput: pooled ? userMessageLine : undefined,
    takeWarm: pooled ? (spec) => pool.take(spec) : undefined,
    newAttempt: () => {
      attempts += 1;
      if (attempts > 1) safe(onReset);
      let resultLine = null;
      let initOk = !pooled;
      let problem = null;
      let text = '';
      return {
        onLine: (line) => {
          if (resultLine) return undefined;
          let msg;
          try { msg = JSON.parse(line); } catch { return undefined; }
          if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return undefined;
          if (pooled && msg.type === 'system' && msg.subtype === 'init') {
            const p = initProblem(msg);
            if (p) { initOk = false; problem = p; return { isolation: p }; }
            initOk = true;
            return undefined;
          }
          if (msg.type === 'result') {
            if (!initOk) { problem = '沒有讀到合格的初始化訊息就出現結果'; return { isolation: problem }; }
            resultLine = msg;
            return SETTLE_NOW;
          }
          if (onText && initOk && msg.type === 'stream_event' && msg.event && msg.event.type === 'content_block_delta'
            && msg.event.delta && msg.event.delta.type === 'text_delta' && typeof msg.event.delta.text === 'string') {
            text += msg.event.delta.text;
            safe(onText, text);
          }
          return undefined;
        },
        interpret: (r) => {
          if (pooled) {
            const isolationFailed = (why) => ({ ok: false, retryable: false, code: 'ISOLATION_CHECK_FAILED',
              message: `網頁翻譯（預熱行程）的隔離檢查不通過，已結束 claude 子程序：${why}` });
            if (r.kind === 'stopped') return isolationFailed(problem || '初始化訊息不合格');
            if (r.kind !== 'settled') {
              if (r.code !== 0) return interpretStreamExit(r, null, validate);
              if (!initOk) return isolationFailed('沒有讀到合格的初始化訊息');
            }
          }
          return r.kind === 'settled' ? interpretEnvelope(resultLine, validate) : interpretStreamExit(r, resultLine, validate);
        },
      };
    },
  });
}

function userMessageLine(text) {
  return `${JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text }] } })}\n`;
}

function interpretStreamExit(r, resultLine, validate) {
  let envelope = resultLine;
  if (!envelope) {
    const out = String(r.stdout || '');
    const tail = out.slice(out.lastIndexOf('\n') + 1).trim();
    if (tail) {
      try {
        const m = JSON.parse(tail);
        if (m && typeof m === 'object' && !Array.isArray(m) && m.type === 'result') envelope = m;
      } catch { }
    }
  }
  if (r.code !== 0) {
    if (isNotLoggedIn(envelope)) return notLoggedIn(envelope);
    const detail = envelope && envelope.result ? envelope.result : r.stderr;
    return cliFailure('CLAUDE_EXIT_ERROR',
      `claude 結束碼 ${r.code === null ? r.signal : r.code}：${snippet(detail) || '（沒有輸出）'}`, envelope);
  }
  if (!envelope) {
    return { ok: false, retryable: false, code: 'CLAUDE_ENVELOPE_ERROR', message: 'claude 的串流輸出沒有結果行（type:"result"）' };
  }
  return interpretEnvelope(envelope, validate);
}

async function runClaudeJsonStream(opts) {
  const { model, systemPrompt, jsonSchema, validate, onText, onReset } = opts;
  const safe = (fn, ...a) => { if (typeof fn === 'function') { try { fn(...a); } catch { } } };
  let attempts = 0;
  return runAttempts(opts, {
    makeArgs: ({ bare }) => buildArgs({ model, systemPrompt, jsonSchema, outputFormat: 'stream-json', partial: true, env: opts.env, bare }),
    newAttempt: () => {
      attempts += 1;
      if (attempts > 1) safe(onReset);
      let text = '';
      let resultLine = null;
      return {
        onLine: (line) => {
          try {
            const msg = JSON.parse(line);
            if (!msg || typeof msg !== 'object') return undefined;
            if (msg.type === 'result' && !Array.isArray(msg)) {
              resultLine = msg;
            } else if (msg.type === 'stream_event' && msg.event && msg.event.type === 'content_block_delta'
              && msg.event.delta && msg.event.delta.type === 'text_delta' && typeof msg.event.delta.text === 'string') {
              text += msg.event.delta.text;
              safe(onText, text);
            }
          } catch { }
          return undefined;
        },
        interpret: (r) => interpretStreamExit(r, resultLine, validate),
      };
    },
  });
}

function initProblem(msg) {
  if (!Array.isArray(msg.tools)) return '初始化訊息沒有工具清單';
  if (msg.tools.length > 0) return `子程序拿得到 ${msg.tools.length} 個工具（應為 0）`;
  if (!Array.isArray(msg.mcp_servers)) return '初始化訊息沒有 MCP 伺服器清單';
  if (msg.mcp_servers.length > 0) return `子程序連上 ${msg.mcp_servers.length} 個 MCP 伺服器（應為 0）`;
  if (msg.permissionMode === 'bypassPermissions') return '權限模式是「略過確認」（bypassPermissions）';
  return null;
}

const IMAGE_MEDIA_TYPES = Object.freeze(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

async function runClaudeImageJson(opts) {
  const { model, systemPrompt, validate, image } = opts;
  if (!image || !IMAGE_MEDIA_TYPES.includes(image.mediaType) || typeof image.base64 !== 'string' || image.base64 === '') {
    throw new ClaudeError('SPAWN_ERROR', '圖片翻譯缺少圖片或圖片格式不支援');
  }
  const imageBlock = { type: 'image', source: { type: 'base64', media_type: image.mediaType, data: image.base64 } };
  return runAttempts(opts, {
    makeArgs: ({ bare }) => buildArgs({ model, systemPrompt, outputFormat: 'stream-json', inputFormat: 'stream-json', env: opts.env, bare }),
    makeInput: (text) => `${JSON.stringify({
      type: 'user',
      message: { role: 'user', content: [imageBlock, { type: 'text', text }] },
    })}\n`,
    keepStdinOpen: true,
    newAttempt: () => {
      let initOk = false;
      let problem = null;
      let resultLine = null;
      return {
        onLine: (line, ctl) => {
          let msg;
          try { msg = JSON.parse(line); } catch { return undefined; }
          if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return undefined;
          if (msg.type === 'system' && msg.subtype === 'init') {
            const p = initProblem(msg);
            if (p) { initOk = false; problem = p; return { isolation: p }; }
            initOk = true;
            return undefined;
          }
          if (msg.type === 'result') {
            if (!initOk) { problem = '沒有讀到合格的初始化訊息就出現結果'; return { isolation: problem }; }
            resultLine = msg;
            if (ctl) ctl.closeStdin();
          }
          return undefined;
        },
        interpret: (r) => {
          const isolationFailed = (why) => ({ ok: false, retryable: false, code: 'ISOLATION_CHECK_FAILED',
            message: `圖片翻譯的隔離檢查不通過，已結束 claude 子程序：${why}` });
          if (r.kind === 'stopped') return isolationFailed(problem || '初始化訊息不合格');
          if (r.code !== 0) return interpretStreamExit(r, resultLine, validate);
          if (!initOk) return isolationFailed('沒有讀到合格的初始化訊息');
          return interpretStreamExit(r, resultLine, validate);
        },
      };
    },
  });
}

function buildSearchArgs({ model, systemPrompt }) {
  if (!ALLOWED_MODELS.includes(model)) throw new ClaudeError('SPAWN_ERROR', `不允許的模型：${model}`);
  if (typeof systemPrompt !== 'string' || systemPrompt === '') throw new ClaudeError('SPAWN_ERROR', '缺少系統提示');
  return ['-p', '--output-format', 'stream-json', '--verbose', '--model', model, ...SEARCH_FLAGS, '--system-prompt', systemPrompt];
}

function searchInitProblem(msg) {
  if (!Array.isArray(msg.tools)) return '初始化訊息沒有工具清單';
  if (msg.tools.length !== 1 || msg.tools[0] !== 'WebSearch') return `子程序的工具不是恰好一個 WebSearch（共 ${msg.tools.length} 個）`;
  if (!Array.isArray(msg.mcp_servers)) return '初始化訊息沒有 MCP 伺服器清單';
  if (msg.mcp_servers.length > 0) return `子程序連上 ${msg.mcp_servers.length} 個 MCP 伺服器（應為 0）`;
  if (msg.permissionMode !== 'dontAsk') return '權限模式不是 dontAsk';
  return null;
}

// 唯一帶工具的呼叫：每次都驗 init、限制搜尋次數（plans/yakuru-work-terms.md）
async function runClaudeSearchJson(opts) {
  const { model, systemPrompt, validate } = opts;
  return runAttempts(opts, {
    makeArgs: () => buildSearchArgs({ model, systemPrompt }),
    newAttempt: () => {
      let initOk = false;
      let problem = null;
      let uses = 0;
      let resultLine = null;
      const badInit = (why) => { initOk = false; problem = why; return { isolation: why }; };
      return {
        onLine: (line) => {
          if (resultLine) return undefined;
          let msg;
          try { msg = JSON.parse(line); } catch { return undefined; }
          if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return undefined;
          if (msg.type === 'system' && msg.subtype === 'init') {
            const p = searchInitProblem(msg);
            if (p) return badInit(p);
            initOk = true;
            return undefined;
          }
          if (msg.type === 'assistant' && msg.message && Array.isArray(msg.message.content)) {
            const n = msg.message.content.filter((c) => c && c.type === 'tool_use').length;
            if (n > 0 && !initOk) return badInit('沒有讀到合格的初始化訊息就使用工具');
            uses += n;
            if (uses > MAX_SEARCH_USES) return { tooManySearches: uses };
            return undefined;
          }
          if (msg.type === 'result') {
            if (!initOk) return badInit('沒有讀到合格的初始化訊息就出現結果');
            resultLine = msg;
            return SETTLE_NOW;
          }
          return undefined;
        },
        interpret: (r) => {
          const isolationFailed = (why) => ({ ok: false, retryable: false, code: 'ISOLATION_CHECK_FAILED',
            message: `上網查詢的隔離檢查不通過，已結束 claude 子程序：${why}` });
          if (r.kind === 'stopped') {
            return problem ? isolationFailed(problem)
              : { ok: false, retryable: false, code: 'CLAUDE_EXIT_ERROR', message: `搜尋超過 ${MAX_SEARCH_USES} 次，已結束 claude 子程序` };
          }
          if (r.kind === 'settled') return interpretEnvelope(resultLine, validate);
          if (r.code === 0 && !initOk) return isolationFailed('沒有讀到合格的初始化訊息');
          return interpretStreamExit(r, resultLine, validate);
        },
      };
    },
  });
}

// cacheGate（選填，cache-gate.js；只有網頁翻譯傳）：等待不算進時限，等完才拿 lease 與預熱行程（plans/yakuru-api-credit.md「實作補充」）
async function runAttempts(opts, impl) {
  const { cacheGate, model, systemPrompt, signal } = opts;
  const turn = cacheGate && opts.billing ? cacheGate.turn({ model, systemPrompt, signal }) : null;
  try {
    return await attemptLoop(opts, impl, turn);
  } finally {
    if (turn) turn.leave();
  }
}

async function attemptLoop({
  prompt, timeoutMs, config,
  resolveCommand = resolveClaudeCommand,
  killTree: killFn = killTree, log = defaultLog, signal, env, track,
  maxOutputBytes, closeWaitMs, cwd, lingerMs, maxLingering, onNotLoggedIn, billing,
}, { makeArgs, newAttempt, makeInput, keepStdinOpen = false, takeWarm }, turn) {
  const started = Date.now();
  let deadline = started + timeoutMs;
  let cacheWaitMs = 0;
  let resolved;
  try {
    resolved = resolveCommand(config);
  } catch (e) {
    throw e instanceof ClaudeError ? e : new ClaudeError('SPAWN_ERROR', `無法決定 claude 的啟動方式：${e.message}`);
  }
  const timeoutSec = Math.round(timeoutMs / 100) / 10;

  let currentPrompt = prompt;
  let lastFailure = null;
  const jsonDiags = [];
  let subscriptionOnly = false;
  let attempt = 1;
  while (attempt <= 2) {
    const retried = attempt === 2;
    const remaining = deadline - Date.now();
    if (retried && remaining < MIN_RETRY_MS) {
      throw new ClaudeError('TIMEOUT', `翻譯超過時限 ${timeoutSec} 秒：第一次的回覆無法使用（${lastFailure.message}），剩餘時間不足以重試`, { retried: false });
    }
    if (remaining <= 0) throw new ClaudeError('TIMEOUT', `翻譯超過時限 ${timeoutSec} 秒`, { retried });

    const newLease = () => (billing ? billing.lease({ subscriptionOnly }) : null);
    let lease = newLease();
    if (turn) {
      const enteredAt = Date.now();
      lease = await turn.enter(lease, newLease);
      const waited = Date.now() - enteredAt;
      deadline += waited;
      cacheWaitMs += waited;
    }
    const credit = Boolean(lease && lease.source === 'credit');
    const args = makeArgs({ bare: credit && lease.bare === true });
    const attemptEnv = lease && lease.env ? { ...lease.env, ...env } : env;
    const run = newAttempt();
    const onLine = turn && run.onLine ? (line, ctl) => { turn.sawLine(line); return run.onLine(line, ctl); } : run.onLine;
    const warm = takeWarm && !(signal && signal.aborted) ? takeWarm({ resolved, args, env: attemptEnv, cwd }) : null;
    const r = await spawnOnce({
      resolved, args, input: makeInput ? makeInput(currentPrompt) : currentPrompt, timeoutMs: remaining,
      killTree: killFn, log, signal, env: attemptEnv, track, maxOutputBytes, closeWaitMs, cwd, onLine, keepStdinOpen, lingerMs, maxLingering,
      warm: warm || undefined,
    });

    switch (r.kind) {
      case 'spawn-error':
        throw new ClaudeError('SPAWN_ERROR', `無法啟動 claude：${r.error && r.error.message}`, { retried });
      case 'timeout':
        throw new ClaudeError('TIMEOUT', `翻譯超過時限 ${timeoutSec} 秒，已結束 claude 子程序`, { retried });
      case 'overflow':
        throw new ClaudeError('CLAUDE_ENVELOPE_ERROR', `claude 輸出過大（超過 ${Math.round((maxOutputBytes || MAX_OUTPUT_BYTES) / 1048576)} MB），已結束子程序`, { retried });
      case 'abort':
        throw new ClaudeError('SHUTTING_DOWN', '伺服器正在關閉，翻譯已中止', { retried });
      default:
        break;
    }

    const outcome = run.interpret(r);
    if (credit) {
      if (outcome.envelope) billing.addCost(lease.gen, outcome.envelope.total_cost_usd);
      if (outcome.apiError === 'credit-exhausted' && !subscriptionOnly) {
        billing.exhausted(lease.gen, outcome.apiError);
        subscriptionOnly = true;
        if (turn) turn.leave();
        continue;
      }
      if (outcome.apiError) billing.noteApiError(lease.gen, outcome.apiError);
      if (outcome.quotesCli) outcome.message = CREDIT_ERROR_MESSAGES[outcome.apiError || 'unknown'];
    }
    if (turn) turn.leave(outcome.ok);
    if (outcome.ok) {
      const ok = { data: outcome.data, rawEnvelope: outcome.envelope, retried, durationMs: Date.now() - started };
      if (jsonDiags.length) ok.jsonDiags = jsonDiags;
      if (cacheWaitMs > 0) ok.cacheWaitMs = cacheWaitMs;
      return ok;
    }
    if (!outcome.retryable) {
      if (outcome.code === 'CLAUDE_NOT_LOGGED_IN' && typeof onNotLoggedIn === 'function') {
        try { onNotLoggedIn(); } catch { }
      }
      throw new ClaudeError(outcome.code, outcome.message, { retried });
    }
    lastFailure = outcome;
    if (outcome.code === 'INVALID_MODEL_JSON') jsonDiags.push(outcome.jsonDiag);
    currentPrompt = retryPrompt(prompt, outcome.retryHint);
    attempt += 1;
  }
  const extra = { retried: true };
  if (lastFailure.code === 'INVALID_MODEL_JSON') Object.assign(extra, { jsonDiag: lastFailure.jsonDiag, jsonDiags });
  throw new ClaudeError(lastFailure.code, `重試後仍失敗：${lastFailure.message}`, extra);
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

async function getClaudeVersion({
  config, resolveCommand = resolveClaudeCommand, cache, timeoutMs = VERSION_TIMEOUT_MS,
  killTree: killFn = killTree, log = defaultLog, env, track, signal, force = false,
  ttlOkMs = VERSION_TTL_OK_MS, ttlFailMs = VERSION_TTL_FAIL_MS, cwd,
} = {}) {
  if (cache) {
    if (cache.inflight) return cache.inflight;
    if (!force && cache.result && cache.expiresAt > Date.now()) return cache.result;
  }
  const run = (async () => {
    let resolved;
    try { resolved = resolveCommand(config); } catch (e) { return { ok: false, error: e.message }; }
    const r = await spawnOnce({ resolved, args: ['--version'], input: '', timeoutMs, killTree: killFn, log, env, track, signal, cwd });
    if (r.kind === 'spawn-error') return { ok: false, error: `無法啟動 claude：${r.error && r.error.message}` };
    if (r.kind === 'timeout') return { ok: false, error: `claude --version 超過 ${timeoutMs / 1000} 秒沒有回應` };
    if (r.kind !== 'exit') return { ok: false, error: '查詢 claude 版本被中止' };
    if (r.code !== 0) return { ok: false, error: `claude --version 失敗（結束碼 ${r.code}）：${snippet(r.stderr || r.stdout, 200)}` };
    const line = String(r.stdout).split(/\r?\n/).map((s) => s.trim()).find(Boolean);
    if (!line) return { ok: false, error: 'claude --version 沒有輸出' };
    return { ok: true, version: line };
  })();
  if (!cache) return run;
  cache.inflight = run;
  try {
    const result = await run;
    cache.result = result;
    cache.expiresAt = Date.now() + (result.ok ? ttlOkMs : ttlFailMs);
    return result;
  } finally {
    cache.inflight = null;
  }
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

const ISOLATION_REASON_CODES = Object.freeze([
  'CLAUDE_NOT_FOUND', 'CLAUDE_UNUSABLE', 'NO_INIT', 'EXITED_BEFORE_INIT', 'OUTPUT_TOO_LARGE', 'ABORTED',
  'INIT_INVALID', 'TOOLS_NOT_EMPTY', 'MCP_NOT_EMPTY', 'PERMISSION_BYPASS', 'CHECK_ERROR',
]);

async function checkIsolation({
  config, resolveCommand = resolveClaudeCommand, killTree: killFn = killTree,
  timeoutMs = ISOLATION_TIMEOUT_MS, log = defaultLog, env, track, signal, version = null, cwd,
  maxOutputBytes, inputFormat, bare = false,
} = {}) {
  const fail = (reasonCode, reason, init = null) => ({ ok: false, reason, reasonCode, checkedVersion: version, init });
  let resolved;
  try { resolved = resolveCommand(config); } catch (e) { return fail(e && e.notFound === true ? 'CLAUDE_NOT_FOUND' : 'CLAUDE_UNUSABLE', e.message); }
  let args;
  try {
    args = inputFormat === 'stream-json'
      ? buildArgs({ model: 'haiku', systemPrompt: '只回覆 OK。', outputFormat: 'stream-json', partial: true, inputFormat: 'stream-json', bare })
      : buildArgs({ model: 'haiku', systemPrompt: '只回覆 OK。', outputFormat: 'stream-json', bare });
  } catch (e) { return fail('CHECK_ERROR', e.message); }

  const r = await spawnOnce({
    resolved, args, input: inputFormat === 'stream-json' ? userMessageLine('ping') : 'ping', timeoutMs, killTree: killFn, log, env, track, signal, cwd, maxOutputBytes,
    onLine: (line) => {
      let msg;
      try { msg = JSON.parse(line); } catch { return undefined; }
      if (msg && msg.type === 'system' && msg.subtype === 'init') return msg;
      return undefined;
    },
  });

  if (r.kind === 'spawn-error') return fail('CLAUDE_UNUSABLE', `無法啟動 claude：${r.error && r.error.message}`);
  if (r.kind === 'timeout') return fail('NO_INIT', `${timeoutMs / 1000} 秒內沒有讀到 claude 的初始化訊息，無法確認隔離狀態`);
  if (r.kind === 'abort') return fail('ABORTED', '隔離自檢被中止（伺服器正在關閉）');
  if (r.kind === 'overflow') return fail('OUTPUT_TOO_LARGE', '隔離自檢時 claude 輸出過大');
  if (r.kind === 'exit') {
    return fail('EXITED_BEFORE_INIT', `claude 在送出初始化訊息前就結束了（結束碼 ${r.code}）：${snippet(r.stderr || r.stdout, 200) || '沒有輸出'}`);
  }

  const msg = r.stopValue;
  const init = { tools: msg.tools, mcp_servers: msg.mcp_servers, permissionMode: msg.permissionMode };
  const problems = [];
  if (!Array.isArray(msg.tools)) problems.push(['INIT_INVALID', '初始化訊息沒有工具清單']);
  else if (msg.tools.length > 0) problems.push(['TOOLS_NOT_EMPTY', `子程序拿得到 ${msg.tools.length} 個工具（應為 0）`]);
  if (!Array.isArray(msg.mcp_servers)) problems.push(['INIT_INVALID', '初始化訊息沒有 MCP 伺服器清單']);
  else if (msg.mcp_servers.length > 0) problems.push(['MCP_NOT_EMPTY', `子程序連上 ${msg.mcp_servers.length} 個 MCP 伺服器（應為 0）`]);
  if (msg.permissionMode === 'bypassPermissions') problems.push(['PERMISSION_BYPASS', '權限模式是「略過確認」（bypassPermissions）']);
  if (problems.length) return fail(problems[0][0], `隔離自檢不通過：${problems.map((p) => p[1]).join('；')}`, init);
  return { ok: true, reason: null, reasonCode: null, checkedVersion: version, init };
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

const PLAN_FIELD_RE = /^[\w.-]{1,40}$/;

function planOf(status) {
  const field = (v) => (typeof v === 'string' && PLAN_FIELD_RE.test(v) ? v : null);
  const plan = { subscriptionType: field(status.subscriptionType), planTier: field(status.planTier) };
  return plan.subscriptionType || plan.planTier ? plan : null;
}

async function checkLogin({
  config, resolveCommand = resolveClaudeCommand, killTree: killFn = killTree, log = defaultLog,
  env, track, signal, cwd, timeoutMs = LOGIN_CHECK_TIMEOUT_MS,
} = {}) {
  let resolved;
  try { resolved = resolveCommand(config); } catch (e) { return { state: 'error', reason: e && e.notFound ? 'not-found' : 'resolve-failed' }; }
  const r = await spawnOnce({ resolved, args: ['auth', 'status'], input: '', timeoutMs, killTree: killFn, log, env, track, signal, cwd, maxOutputBytes: 64 * 1024 });
  if (r.kind === 'spawn-error') return { state: 'error', reason: 'spawn-error' };
  if (r.kind === 'timeout') return { state: 'error', reason: 'timeout' };
  if (r.kind !== 'exit') return { state: 'error', reason: r.kind };
  let obj = null;
  try { obj = JSON.parse(String(r.stdout || '').trim()); } catch { obj = null; }
  if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
    if (obj.loggedIn === true && r.code === 0) return { state: 'ok', reason: null, plan: planOf(obj) };
    if (obj.loggedIn === false) return { state: 'not-logged-in', reason: null };
  }
  return { state: 'unknown', reason: `exit=${r.code}` };
}

module.exports = {
  ISOLATION_FLAGS,
  SEARCH_FLAGS,
  RETRY_MARKER,
  MIN_RETRY_MS,
  MAX_OUTPUT_BYTES,
  WORK_DIR,
  SESSION_ENV_VARS,
  HTTP_STATUS,
  ClaudeError,
  childEnv,
  subscriptionEnv,
  classifyApiError,
  CREDIT_ERROR_MESSAGES,
  resolveClaudeCommand,
  buildArgs,
  killTree,
  listProcesses,
  parseProcessList,
  selectDescendants,
  spawnOnce,
  spawnChild,
  SETTLE_NOW,
  runAttempts,
  runClaudeJson,
  runClaudeJsonStream,
  runClaudeJsonFast,
  LINGER_MS,
  MAX_LINGERING,
  lingeringCount: () => lingering.size,
  runClaudeImageJson,
  runClaudeSearchJson,
  IMAGE_MEDIA_TYPES,
  getClaudeVersion,
  ISOLATION_REASON_CODES,
  checkIsolation,
  checkLogin,
  isNotLoggedIn,
  NOT_LOGGED_IN_MESSAGE,
  NOT_FOUND_MESSAGE,
  initProblem,
  interpretEnvelope,
  stripFence,
  classifyInvalidJson,
  jsonErrorSpot,
  SPOT_CLASSES,
};
