'use strict';
// 封裝 `claude -p` 與 `claude --version`。
// 一律不經 shell 啟動；固定旗標集中成常數，不提供任何由設定追加旗標的途徑。
// 本模組被 require 時不做任何 I/O、不啟動任何行程。

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const { StringDecoder } = require('node:string_decoder');

const { ALLOWED_MODELS } = require('./config');

// 隔離旗標：實測要「整組」一起才能讓 tools／mcp_servers 為空、權限模式不是略過確認。
// 不要因為某一支看起來多餘就拿掉。
const ISOLATION_FLAGS = Object.freeze([
  '--setting-sources', '',
  '--safe-mode',
  '--strict-mcp-config',
  '--tools', '',
  '--permission-mode', 'dontAsk',
  '--no-session-persistence',
]);

const RETRY_MARKER = '【上一次的回覆無法使用】';
const MIN_RETRY_MS = 1000;            // 剩不到 1 秒就不重試
const MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
const CLOSE_WAIT_MS = 5000;           // 殺樹後等 close 事件的上限
// 提早結算（runClaudeJsonFast）之後，等行程自己結束的上限：超過就殺樹（正常情況結果行之後約 0.5 秒就結束）
const LINGER_MS = 15000;
// onLine 回這個值＝結果已經拿到：spawnOnce 立刻以 kind:'settled' 回傳，不殺樹，讓行程自己結束（見 spawnOnce）
const SETTLE_NOW = Symbol('settle-now');
// 已提早結算、還在收尾的行程最多同時幾個（整個伺服器共用）：結算後佇列名額就釋放、下一批立刻啟動，
// 收尾慢的行程不設上限會越積越多。要啟動新行程時超過上限 → 先結束最早的那個（它的結果已經交出去，不會遺失）。
const MAX_LINGERING = 4;
const lingering = new Set();   // 每個還在收尾的行程：{ stop }（依加入順序）
const LIST_PROCESSES_TIMEOUT_MS = 5000; // Windows 列行程（powershell）的上限
const CONFIRM_GONE_MS = 2000;           // 結束後代後確認它們消失的上限
const ISOLATION_TIMEOUT_MS = 5000;
const VERSION_TIMEOUT_MS = 10000;
const VERSION_TTL_OK_MS = 10 * 60 * 1000;
const VERSION_TTL_FAIL_MS = 30 * 1000;
const LOGIN_CHECK_TIMEOUT_MS = 10000;   // claude auth status 的上限（實測約 0.25 秒、不連網）
const WORK_DIR = path.join(os.tmpdir(), 'yakuru-claude-cwd');

// 「在 Claude Code 工作階段內啟動才會有」的標記，傳給子程序前移除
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

// 「Claude Code 沒登入」與「找不到 Claude Code」的對外固定訊息（不帶 stderr、result 等原文）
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

function childEnv(extra) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (!SESSION_ENV_VARS.has(k.toUpperCase())) env[k] = v;
  }
  if (extra) Object.assign(env, extra);
  return env;
}

function ensureWorkDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// ---------------------------------------------------------------------------
// 啟動解析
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

// 回傳 { command, prefixArgs }；不行時丟 ClaudeError('SPAWN_ERROR')。
// 只有「完全找不到任何可執行檔」的錯誤帶 notFound: true（隔離自檢報 CLAUDE_NOT_FOUND、設定頁給安裝建議）；
// CLAUDE_BIN 指到不存在的檔、設定的是 .cmd／.bat／.ps1 包裝＝有裝但要改設定，不帶（報 CLAUDE_UNUSABLE）。
// deps 讓測試替換所有外部查詢（環境變數、where.exe、檔案存在、讀檔）。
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

  // ① 環境變數 CLAUDE_BIN
  if (env.CLAUDE_BIN) {
    if (!exists(env.CLAUDE_BIN)) {
      throw new ClaudeError('SPAWN_ERROR', `環境變數 CLAUDE_BIN 指向的檔案不存在：${env.CLAUDE_BIN}`);
    }
    return toCommand(env.CLAUDE_BIN, prefix, execPath);
  }

  // ② where.exe claude 的每個結果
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
      // 非 Windows：無副檔名且不是 npm 包裝檔，視為可直接執行的檔案
      if (platform !== 'win32' && ext === '' && exists(hit)) return toCommand(hit, prefix, execPath);
    }
  }

  // ③ 猜官方原生安裝位置（%USERPROFILE%\.local\bin\claude.exe；安裝程式不一定把它加進 PATH，或伺服器比 PATH 更新早啟動）
  if (platform === 'win32' && env.USERPROFILE) {
    const guess = pathApi.join(env.USERPROFILE, '.local', 'bin', 'claude.exe');
    if (exists(guess)) return toCommand(guess, prefix, execPath);
  }

  // ④ 猜 npm 全域安裝位置
  if (env.APPDATA) {
    const guess = pathApi.join(env.APPDATA, 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
    if (exists(guess)) return toCommand(guess, prefix, execPath);
  }

  throw new ClaudeError('SPAWN_ERROR', '找不到 claude 可執行檔。請先安裝 Claude Code，或設定環境變數 CLAUDE_BIN 指向 claude.exe 的完整路徑', { notFound: true });
}

// ---------------------------------------------------------------------------
// 引數
// ---------------------------------------------------------------------------

// partial：只有 stream-json 才有意義——多帶 --include-partial-messages（逐字的 stream_event）。
// inputFormat：只認 'stream-json'——多帶 --input-format stream-json（stdin 改成一行一則 JSON 訊息，圖片翻譯用）。
// 隔離自檢、json 路徑與其他 stream-json 呼叫都不傳這兩個，參數逐字不變。
function buildArgs({ model, systemPrompt, jsonSchema, outputFormat = 'json', partial = false, inputFormat }) {
  if (!ALLOWED_MODELS.includes(model)) throw new ClaudeError('SPAWN_ERROR', `不允許的模型：${model}`);
  if (typeof systemPrompt !== 'string' || systemPrompt === '') throw new ClaudeError('SPAWN_ERROR', '缺少系統提示');
  const args = ['-p', '--output-format', outputFormat];
  if (outputFormat === 'stream-json') {
    args.push('--verbose');
    if (partial === true) args.push('--include-partial-messages');
  }
  if (inputFormat === 'stream-json') args.push('--input-format', 'stream-json');
  args.push('--model', model, ...ISOLATION_FLAGS, '--system-prompt', systemPrompt);
  if (jsonSchema) args.push('--json-schema', JSON.stringify(jsonSchema));
  return args;
}

// ---------------------------------------------------------------------------
// 殺樹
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

// ---- Windows：列行程 ----
// 不用「依父編號殺整棵樹」的系統工具：Windows 會重用行程編號，只看父編號會把編號撞到的無關行程當成子行程。
// 改成：先結束本體 → 列出全部行程（含建立時間）→ 用 selectDescendants 依「父編號＋建立時間」挑出真正的後代。

const FILETIME_EPOCH_OFFSET_MS = 11644473600000n; // 1601-01-01 到 1970-01-01 的毫秒數
const PS_LIST_COMMAND = [
  '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
  "Get-CimInstance Win32_Process | ForEach-Object { $c = $_.CreationDate; $t = if ($c) { $c.ToFileTimeUtc() } else { '' }; '{0}|{1}|{2}|{3}' -f $_.ProcessId, $_.ParentProcessId, $t, $_.Name }",
].join('; ');

// 解析「ProcessId|ParentProcessId|FileTimeUtc|Name」每行一筆；建立時間空白或不合法時 createdAt 為 null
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

// 不經 shell 啟動 powershell.exe 列出全部行程。失敗（啟動不了、逾時、結束碼非 0、沒有資料）時 reject。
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
      try { ps.kill(); } catch { /* ignore */ }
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

// 純函式：從行程清單挑出 rootPid 真正的後代。
// 第一層：ppid === rootPid 且建立時間落在 [spawnedAt - skew, killedAt + skew]；
// 更深層：ppid 是已選中的行程，且建立時間不早於該父行程。建立時間缺漏一律不選；已選過的 pid 不重走（防循環）。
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

// 結束子程序及其所有後代。回傳 { clean }。
// opts.spawnedAt：子程序啟動時間（毫秒），Windows 用來分辨真正的後代；listProcesses／killPid 可注入。
async function killTree(child, {
  log = defaultLog, spawnedAt, closeWaitMs = CLOSE_WAIT_MS,
  listProcesses: listFn = listProcesses, listTimeoutMs = LIST_PROCESSES_TIMEOUT_MS,
  killPid = (pid) => process.kill(pid), confirmWaitMs = CONFIRM_GONE_MS,
} = {}) {
  if (!isAlive(child)) return { clean: true, skipped: true }; // 已結束：不動，避免殺到重用的 PID
  const closed = waitForClose(child, closeWaitMs); // 先掛好 close 監聽

  if (process.platform !== 'win32') {
    // 非 Windows：本階段只寫不驗
    let ok = false;
    try {
      process.kill(-child.pid, 'SIGTERM');
      ok = true;
      setTimeout(() => { if (isAlive(child)) { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* ignore */ } } }, 1000).unref();
    } catch { ok = false; }
    let clean = true;
    if (!ok && isAlive(child)) {
      try { child.kill(); } catch { /* ignore */ }
      log.warn(`[yakuru] ${new Date().toISOString()} 警告：無法結束 pid=${child.pid} 的行程群組，已改用 child.kill()，可能留下子行程`);
      clean = false;
    }
    const didClose = await closed;
    return { clean: clean && didClose };
  }

  // Windows ① 結束本體（Node 握有行程控制代碼，不會殺錯）② 等 close
  const rootPid = child.pid;
  try { child.kill(); } catch { /* ignore */ }
  const killedAt = Date.now();
  const didClose = await closed;
  const warn = (why) => log.warn(`[yakuru] ${new Date().toISOString()} 警告：清理 claude 子程序（pid=${rootPid}）未完成：${why}`);

  // ③ 列出全部行程，挑出真正的後代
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

  // ④ 逐一結束仍活著的後代，再確認消失
  for (const p of descendants) {
    try { killPid(p.pid); } catch { /* 已不存在不算錯 */ }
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
// 單次啟動
// ---------------------------------------------------------------------------

// 啟動一次子程序並收集輸出。永不 reject，回傳 { kind, ... }：
//   kind: 'exit' | 'spawn-error' | 'timeout' | 'overflow' | 'abort' | 'stopped' | 'settled'
// onLine 回 SETTLE_NOW → 立刻回 { kind:'settled', stdout, stderr }（到這一行為止的輸出），不殺樹：
//   行程留在 track 裡自己結束；lingerMs 內沒結束、或之後收到中止／輸出過大，照樣殺樹（只記 log，結果已經回了）。
// keepStdinOpen（預設 false）：false＝寫完 input 就關 stdin（原本的行為）；true＝寫完不關，
//   onLine 改收兩個參數 (line, { closeStdin })，由呼叫端決定何時關（圖片翻譯讀到結果行才關）。
//   不關也不會卡住：時限、中止、輸出過大照樣會結束子程序。
// 啟動一個 claude 子程序（stdio 全部 pipe、不經 shell），回 { child, spawnedAt }；啟動失敗直接丟例外。
// spawnOnce 與預熱池（claude-pool.js）共用，兩邊的啟動方式逐字相同。
function spawnChild({ resolved, args, env, cwd }) {
  const workDir = ensureWorkDir(cwd || WORK_DIR);
  const spawnedAt = Date.now(); // 交給 killTree 分辨真正的後代（建立時間要落在這之後）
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

// warm（選填）：預熱池交出的已啟動行程 { child, spawnedAt, out:[Buffer], err:[Buffer] }（out／err 是交出前收到的輸出）。
//   給了就不再啟動新的，直接寫入 input；之前收到的輸出照順序先餵進來（計入輸出上限、逐行解析）。
function spawnOnce({
  resolved, args, input = '', timeoutMs, killTree: killFn = killTree, log = defaultLog,
  signal, env, track, maxOutputBytes = MAX_OUTPUT_BYTES, closeWaitMs = CLOSE_WAIT_MS,
  cwd, onLine, keepStdinOpen = false, lingerMs = LINGER_MS, maxLingering = MAX_LINGERING, warm,
}) {
  return new Promise((resolve) => {
    if (signal && signal.aborted) { resolve({ kind: 'abort' }); return; }
    // 收尾中的行程已達上限：結束最早的（不等它，殺樹在背景進行；它結束時自己從清單移除）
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
    // onLine 用的文字要跨塊解碼：一個中文字或表情符號的位元組可能剛好被切在兩塊之間，
    // 各塊各自 toString 會變成替代字元。全部收完再解的 stdout 不受影響。
    const decoder = onLine ? new StringDecoder('utf8') : null;
    let stopValue;
    let stdinClosed = false;
    let settledEarly = false;
    const closeStdin = () => {
      if (stdinClosed) return;
      stdinClosed = true;
      try { child.stdin.end(); } catch { /* 子程序已結束 */ }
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

    // 提早結算：先把結果交出去（resolve 只算第一次），計時器改成「等它自己結束」的上限；
    // 之後 close 事件照常走 finish（從 track 移除、清計時器），逾時則由 terminate 殺樹。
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
        let from = lineBuf.length; // 只在新接上的部分找換行（沒有換行的長輸出不會每塊都從頭掃）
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
    child.stdin.on('error', () => { /* 子程序提早結束時的 EPIPE */ });

    child.once('error', (error) => {
      if (!child.pid) finish({ kind: 'spawn-error', error }); // 根本沒啟動起來
    });
    closed.then(({ code, sig }) => {
      if (reason) return; // 由 terminate 收尾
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
// 外殼與模型輸出解析
// ---------------------------------------------------------------------------

function snippet(s, n = 300) {
  const t = String(s || '').trim();
  return t.length > n ? t.slice(0, n) + '…' : t;
}

function stripFence(text) {
  return String(text).trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
}

// INVALID_MODEL_JSON 的失敗分類（只給 log 診斷用；不修補、不擷取，結果不影響流程）。
// 回 { kind, len }：kind 只會是 'empty'｜'extra_text'｜'truncated'｜'other'，len 是原字串長度。
//   empty：不是字串，或去圍欄、去空白後是空的
//   extra_text：JSON 前面有多餘文字（開頭不是 { 或 [ 但後面有），或括號已閉合後面還有文字
//   truncated：開頭是 { 或 [，到結尾還在字串裡或括號沒閉合
//   other：其餘（不含括號的純文字、括號閉合但裡面語法錯）
// 各模組共用的 interpretExit 會呼叫：任何輸入都不拋例外。
// JSON.parse 報錯的位置（只給 log 診斷）：{ at（去圍欄、去空白後的字元位置）, near（前一字｜該字的類別）}；讀不到位置回 null。
// 類別只會是 quote｜backslash｜cjk｜letter｜digit｜space｜punct｜other｜none，不帶任何模型輸出的內容。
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
    const stack = [];   // 還沒閉合的開頭括號；收尾和堆疊頂端不是一對 → 括號配錯（other）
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

// 重試提示用的固定說明。重試提示在 </input> 之外（指示區），模型的壞輸出可能是照抄的網頁文字，
// 所以不帶 JSON.parse 的錯誤訊息（它會引用一小段被拒絕的文字），也不帶任何模型輸出。
const RETRY_HINT_NO_CONTENT = '模型沒有回傳任何內容';
const RETRY_HINT_INVALID_JSON = '回覆不是合法 JSON';

// 「沒登入」的外殼（步驟 0 實測，plans/yakuru-claude-onboarding.md）：沒有任何登入資料時，json、stream-json、預熱池、
// 圖片、直播各條路都回 is_error:true、result:"Not logged in · Please run /login"、api_error_status:null（結束碼 1）。
// 白名單要窄：API key 無效（"Invalid API key · …"、401）、OAuth 權杖無效（"Failed to authenticate…"、401）、額度、
// 網路都不算（照舊 CLAUDE_EXIT_ERROR），不然有登入的人會被當成沒登入、改用別的引擎。
function isNotLoggedIn(envelope) {
  if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)) return false;
  if (envelope.is_error !== true || typeof envelope.result !== 'string') return false;
  if (typeof envelope.api_error_status === 'number') return false;
  return /^Not logged in\b/.test(envelope.result) && envelope.result.includes('/login');
}
function notLoggedIn(envelope) {
  return { ok: false, retryable: false, code: 'CLAUDE_NOT_LOGGED_IN', envelope, message: NOT_LOGGED_IN_MESSAGE };
}

// 回傳 { ok:true, data, envelope } 或 { ok:false, retryable, code, message, retryHint?, envelope }
//   message：給錯誤／log（行為照舊）；retryHint：只有可重試的失敗才有，會原樣放進重試提示。
//   SCHEMA_MISMATCH 的 retryHint 是 validate 丟出的訊息——各用途的 validate 訊息只能講欄位名、位置、數量、
//   上限與輸入裡的期望值（例如「應為」的 id），不可帶模型輸出的內容。
function interpretExit(r, validate) {
  let envelope = null;
  try { envelope = JSON.parse(r.stdout); } catch { envelope = null; }
  const isEnvelope = envelope && typeof envelope === 'object' && !Array.isArray(envelope);

  if (r.code !== 0) {
    if (isEnvelope && isNotLoggedIn(envelope)) return notLoggedIn(envelope);
    const detail = isEnvelope && envelope.result ? envelope.result : (r.stderr || r.stdout);
    return { ok: false, retryable: false, code: 'CLAUDE_EXIT_ERROR',
      message: `claude 結束碼 ${r.code === null ? r.signal : r.code}：${snippet(detail) || '（沒有輸出）'}` };
  }
  if (!isEnvelope) {
    return { ok: false, retryable: false, code: 'CLAUDE_ENVELOPE_ERROR',
      message: `claude 的輸出不是預期的 JSON 外殼：${snippet(r.stdout, 200) || '（空白）'}` };
  }
  return interpretEnvelope(envelope, validate);
}

// 拿到外殼（json 路徑的整份輸出、stream-json 路徑的 type:"result" 那一行）之後的判斷：兩條路徑共用，
// 所以可否重試、錯誤代碼、訊息、重試提示都逐字相同。呼叫前必須已確認結束碼是 0、envelope 是物件。
function interpretEnvelope(envelope, validate) {
  if (isNotLoggedIn(envelope)) return notLoggedIn(envelope);
  if (envelope.is_error === true || envelope.subtype !== 'success') {
    return { ok: false, retryable: false, code: 'CLAUDE_EXIT_ERROR', envelope,
      message: `claude 回報錯誤（${envelope.subtype}）：${snippet(envelope.result)}` };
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
// runClaudeJson
// ---------------------------------------------------------------------------

async function runClaudeJson(opts) {
  const { model, systemPrompt, jsonSchema, validate } = opts;
  return runAttempts(opts, {
    makeArgs: () => buildArgs({ model, systemPrompt, jsonSchema }),
    newAttempt: () => ({ onLine: undefined, interpret: (r) => interpretExit(r, validate) }),
  });
}

// 與 runClaudeJson 相同的參數、重試、時限、錯誤代碼與回傳形狀，差別只有結算時機：改用 stream-json，
// 讀到 type:"result" 那一行就結算並回傳，不等行程結束（省下結果行之後到行程結束的約 0.5 秒）；
// 行程的收尾交給 spawnOnce（自己結束，或 LINGER_MS 後殺樹）。
//   - 已經提早結算的，結束碼看不到：以結果行為準（is_error／subtype、JSON、validate 照 interpretEnvelope 判）。
//   - 沒讀到結果行就結束的（結束碼非 0、沒有外殼）照 interpretStreamExit 原本的判法。
//   - 帶 --include-partial-messages：參數與 runClaudeJsonStream 相同（逐字的 delta 這裡不用，之後邊翻邊顯示會用到）。
// pool（選填，claude-pool.js 的預熱池，plans/imt-lite-speed.md 項目 D）：池子開著（pool.enabled()）就改用
//   --input-format stream-json，提示包成一則 user 訊息寫入後關 stdin；每次啟動先向池子要一個已開好的行程，
//   沒有才自己啟動（同一組引數）。這條路的 init 要等訊息送出後才出現，所以每個行程各自驗 init：
//   合格的 init 出現之前讀到結果行、或 init 不合格 → 立刻結束子程序、丟掉輸出、ISOLATION_CHECK_FAILED（不重試）。
// onText(累積文字)／onReset()（選填，網頁翻譯的「翻好一段先顯示」用，plans/imt-lite-stream-partial.md）：語意同 runClaudeJsonStream——
//   每個 text_delta 呼叫一次（參數是這次嘗試到目前為止的全部文字），第二次嘗試開始前呼叫 onReset；丟例外不影響翻譯。
//   預熱池路徑在合格的 init 出現之前不呼叫 onText（合格前不發布任何部分結果）。
async function runClaudeJsonFast(opts) {
  const { model, systemPrompt, jsonSchema, validate, pool, onText, onReset } = opts;
  const pooled = Boolean(pool && typeof pool.enabled === 'function' && pool.enabled());
  const safe = (fn, ...a) => { if (typeof fn === 'function') { try { fn(...a); } catch { /* 不影響翻譯 */ } } };
  let attempts = 0;
  return runAttempts(opts, {
    makeArgs: () => buildArgs({ model, systemPrompt, jsonSchema, outputFormat: 'stream-json', partial: true,
      inputFormat: pooled ? 'stream-json' : undefined }),
    makeInput: pooled ? userMessageLine : undefined,
    takeWarm: pooled ? (spec) => pool.take(spec) : undefined,
    newAttempt: () => {
      attempts += 1;
      if (attempts > 1) safe(onReset);
      let resultLine = null;
      let initOk = !pooled; // 文字輸入的路徑由啟動自檢涵蓋；stream-json 輸入要每個行程自己驗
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
            if (p) { initOk = false; problem = p; return { isolation: p }; } // 回非 undefined → spawnOnce 立刻結束子程序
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
              // 擋在 interpretStreamExit 之前：它會從 stdout 結尾補讀沒有換行的結果行，那一行沒經過 init 檢查
              if (!initOk) return isolationFailed('沒有讀到合格的初始化訊息');
            }
          }
          return r.kind === 'settled' ? interpretEnvelope(resultLine, validate) : interpretStreamExit(r, resultLine, validate);
        },
      };
    },
  });
}

// --input-format stream-json 的一則文字 user 訊息（一行 JSON＋換行）
function userMessageLine(text) {
  return `${JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text }] } })}\n`;
}

// stream-json 的結算：行程結束後才判斷（與 json 路徑相同的時機）。先看結束碼（非 0 一律 CLAUDE_EXIT_ERROR，
// 就算結果行寫成功也一樣），再拿記下來的結果行當外殼，走 interpretEnvelope。
// 錯誤細節不用串流的整份 stdout（裡面是逐字的模型輸出），只用結果行的 result 或 stderr。
function interpretStreamExit(r, resultLine, validate) {
  let envelope = resultLine;
  if (!envelope) {
    // spawnOnce 不處理結尾沒有換行的最後一行：結果行剛好沒換行時從這裡補讀
    const out = String(r.stdout || '');
    const tail = out.slice(out.lastIndexOf('\n') + 1).trim();
    if (tail) {
      try {
        const m = JSON.parse(tail);
        if (m && typeof m === 'object' && !Array.isArray(m) && m.type === 'result') envelope = m;
      } catch { /* 不是結果行 */ }
    }
  }
  if (r.code !== 0) {
    if (isNotLoggedIn(envelope)) return notLoggedIn(envelope);
    const detail = envelope && envelope.result ? envelope.result : r.stderr;
    return { ok: false, retryable: false, code: 'CLAUDE_EXIT_ERROR',
      message: `claude 結束碼 ${r.code === null ? r.signal : r.code}：${snippet(detail) || '（沒有輸出）'}` };
  }
  if (!envelope) {
    return { ok: false, retryable: false, code: 'CLAUDE_ENVELOPE_ERROR', message: 'claude 的串流輸出沒有結果行（type:"result"）' };
  }
  return interpretEnvelope(envelope, validate);
}

// 與 runClaudeJson 相同的參數、重試、時限、錯誤代碼，改用 stream-json（帶 --include-partial-messages）邊跑邊讀：
//   onText(累積文字)：每收到一段模型的文字（text_delta）就呼叫一次，參數是這次呼叫到目前為止的全部文字。
//                     思考等其他 delta 一律忽略。丟例外不影響翻譯。
//   onReset()：第二次呼叫（重試）開始前呼叫一次，累積文字從空字串重來。丟例外不影響翻譯。
// 等行程結束才結算（不提早收尾）；onLine 永遠回 undefined。
async function runClaudeJsonStream(opts) {
  const { model, systemPrompt, jsonSchema, validate, onText, onReset } = opts;
  const safe = (fn, ...a) => { if (typeof fn === 'function') { try { fn(...a); } catch { /* 不影響翻譯 */ } } };
  let attempts = 0;
  return runAttempts(opts, {
    makeArgs: () => buildArgs({ model, systemPrompt, jsonSchema, outputFormat: 'stream-json', partial: true }),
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
          } catch { /* 不是 JSON 的行：略過 */ }
          return undefined;
        },
        interpret: (r) => interpretStreamExit(r, resultLine, validate),
      };
    },
  });
}

// 圖片翻譯與直播字幕（live-claude.js）每次啟動都要驗的 init（啟動時的 checkIsolation 用的是另一種輸入格式，涵蓋不到這兩條路）。
// 回 null＝合格；否則回不通過的原因（給 log／錯誤訊息；不含任何模型輸出）。順序同 checkIsolation。
function initProblem(msg) {
  if (!Array.isArray(msg.tools)) return '初始化訊息沒有工具清單';
  if (msg.tools.length > 0) return `子程序拿得到 ${msg.tools.length} 個工具（應為 0）`;
  if (!Array.isArray(msg.mcp_servers)) return '初始化訊息沒有 MCP 伺服器清單';
  if (msg.mcp_servers.length > 0) return `子程序連上 ${msg.mcp_servers.length} 個 MCP 伺服器（應為 0）`;
  if (msg.permissionMode === 'bypassPermissions') return '權限模式是「略過確認」（bypassPermissions）';
  return null;
}

const IMAGE_MEDIA_TYPES = Object.freeze(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

// 圖片翻譯：與 runClaudeJson 相同的重試、時限、錯誤代碼，差別——
//   - 引數：旗標整組不動，多帶 --input-format stream-json（輸出 stream-json＋--verbose，不帶 --include-partial-messages、不帶 --json-schema）。
//   - stdin 寫一行 user 訊息（圖片 base64 區塊＋文字區塊）＋換行，先不關；讀到 type:"result" 那行才關 stdin，
//     等行程自己結束才結算（結束碼非 0 一律 CLAUDE_EXIT_ERROR）。重試時圖片照送，文字換成帶固定提示的重試版。
//   - 每次啟動都在 init 那一行驗隔離（tools 空、mcp_servers 空、permissionMode 不是 bypassPermissions）：
//     不合格立刻結束子程序並丟 ISOLATION_CHECK_FAILED（不重試）；這次啟動沒看到合格的 init 就不採信結果行
//    （結果行先於合格 init 出現 → 立刻結束；行程以 0 結束卻沒有合格 init → ISOLATION_CHECK_FAILED）。
// image：{ mediaType（IMAGE_MEDIA_TYPES 其中之一）, base64（非空字串）}；其餘參數同 runClaudeJson（不收 jsonSchema）。
async function runClaudeImageJson(opts) {
  const { model, systemPrompt, validate, image } = opts;
  if (!image || !IMAGE_MEDIA_TYPES.includes(image.mediaType) || typeof image.base64 !== 'string' || image.base64 === '') {
    throw new ClaudeError('SPAWN_ERROR', '圖片翻譯缺少圖片或圖片格式不支援');
  }
  const imageBlock = { type: 'image', source: { type: 'base64', media_type: image.mediaType, data: image.base64 } };
  return runAttempts(opts, {
    makeArgs: () => buildArgs({ model, systemPrompt, outputFormat: 'stream-json', inputFormat: 'stream-json' }),
    makeInput: (text) => `${JSON.stringify({
      type: 'user',
      message: { role: 'user', content: [imageBlock, { type: 'text', text }] },
    })}\n`,
    keepStdinOpen: true,
    newAttempt: () => {
      let initOk = false;   // 這次啟動看過合格的 init（每次啟動重來）
      let problem = null;
      let resultLine = null;
      return {
        onLine: (line, ctl) => {
          let msg;
          try { msg = JSON.parse(line); } catch { return undefined; }
          if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return undefined;
          if (msg.type === 'system' && msg.subtype === 'init') {
            const p = initProblem(msg);
            if (p) { initOk = false; problem = p; return { isolation: p }; } // 回非 undefined → spawnOnce 立刻結束子程序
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
          // 結束碼非 0 先判（CLAUDE_EXIT_ERROR，與其他路徑相同）；結果都不採信——只用來分辨「沒登入」
          //（結果行只有在合格的 init 之後才會記下；結束碼非 0 時 interpretStreamExit 不會把它當成功）
          if (r.code !== 0) return interpretStreamExit(r, resultLine, validate);
          // 擋在 interpretStreamExit 之前：它會從 stdout 結尾補讀沒有換行的結果行，那一行沒經過上面的 init 檢查
          if (!initOk) return isolationFailed('沒有讀到合格的初始化訊息');
          return interpretStreamExit(r, resultLine, validate);
        },
      };
    },
  });
}

// runClaudeJson／runClaudeJsonStream／runClaudeImageJson 共用的「最多兩次、總時限、錯誤分類」迴圈。
//   makeArgs()：解析啟動方式之後才組引數（錯誤的先後順序與原本相同）
//   newAttempt()：每次啟動前呼叫，回 { onLine, interpret(r) }
//   makeInput(prompt)（選填）：把這次的文字提示包成寫進 stdin 的內容；沒給＝文字提示原樣寫入
//   keepStdinOpen（選填，預設 false）：交給 spawnOnce（見該處說明）
//   takeWarm({ resolved, args, env, cwd })（選填）：每次啟動前向預熱池要一個同一組引數的已開好行程；回 null 就自己啟動
async function runAttempts({
  prompt, timeoutMs, config,
  resolveCommand = resolveClaudeCommand,
  killTree: killFn = killTree, log = defaultLog, signal, env, track,
  maxOutputBytes, closeWaitMs, cwd, lingerMs, maxLingering, onNotLoggedIn,
}, { makeArgs, newAttempt, makeInput, keepStdinOpen = false, takeWarm }) {
  const started = Date.now();
  const deadline = started + timeoutMs;
  let resolved;
  try {
    resolved = resolveCommand(config);
  } catch (e) {
    throw e instanceof ClaudeError ? e : new ClaudeError('SPAWN_ERROR', `無法決定 claude 的啟動方式：${e.message}`);
  }
  const args = makeArgs();
  const timeoutSec = Math.round(timeoutMs / 100) / 10;

  let currentPrompt = prompt;
  let lastFailure = null;
  const jsonDiags = [];   // 每次 INVALID_MODEL_JSON 的分類＋長度（只給 log 診斷，不含內容）
  for (let attempt = 1; attempt <= 2; attempt++) {
    const retried = attempt === 2;
    const remaining = deadline - Date.now();
    if (retried && remaining < MIN_RETRY_MS) {
      throw new ClaudeError('TIMEOUT', `翻譯超過時限 ${timeoutSec} 秒：第一次的回覆無法使用（${lastFailure.message}），剩餘時間不足以重試`, { retried: false });
    }
    if (remaining <= 0) throw new ClaudeError('TIMEOUT', `翻譯超過時限 ${timeoutSec} 秒`, { retried });

    const run = newAttempt();
    // 已經中止的不向預熱池拿行程（拿了也只會被 spawnOnce 原封不動丟著）
    const warm = takeWarm && !(signal && signal.aborted) ? takeWarm({ resolved, args, env, cwd }) : null;
    const r = await spawnOnce({
      resolved, args, input: makeInput ? makeInput(currentPrompt) : currentPrompt, timeoutMs: remaining,
      killTree: killFn, log, signal, env, track, maxOutputBytes, closeWaitMs, cwd, onLine: run.onLine, keepStdinOpen, lingerMs, maxLingering,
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
    if (outcome.ok) {
      const ok = { data: outcome.data, rawEnvelope: outcome.envelope, retried, durationMs: Date.now() - started };
      if (jsonDiags.length) ok.jsonDiags = jsonDiags;   // 重試後成功：第一次不是合法 JSON 的分類（只給 log 診斷）
      return ok;
    }
    if (!outcome.retryable) {
      // 沒登入：通知呼叫端（server.js 的 Claude 狀態改成 not-logged-in）；通知失敗不影響錯誤本身
      if (outcome.code === 'CLAUDE_NOT_LOGGED_IN' && typeof onNotLoggedIn === 'function') {
        try { onNotLoggedIn(); } catch { /* 不影響 */ }
      }
      throw new ClaudeError(outcome.code, outcome.message, { retried });
    }
    lastFailure = outcome;
    if (outcome.code === 'INVALID_MODEL_JSON') jsonDiags.push(outcome.jsonDiag);
    currentPrompt = retryPrompt(prompt, outcome.retryHint);
  }
  const extra = { retried: true };
  if (lastFailure.code === 'INVALID_MODEL_JSON') Object.assign(extra, { jsonDiag: lastFailure.jsonDiag, jsonDiags });
  throw new ClaudeError(lastFailure.code, `重試後仍失敗：${lastFailure.message}`, extra);
}

// ---------------------------------------------------------------------------
// claude --version（含結果快取）
// ---------------------------------------------------------------------------

// 回傳 { ok:true, version } 或 { ok:false, error }，永不 reject。
// cache（選填）：呼叫端持有的物件，存放結果與到期時間；同時間多個呼叫共用同一次啟動。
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
// 隔離自檢
// ---------------------------------------------------------------------------

// 不通過原因的穩定代碼（設定頁依此顯示各語言說明；reason 是給人看的原文）。
//   CLAUDE_NOT_FOUND    完全找不到任何 claude 可執行檔（resolveClaudeCommand 的錯誤帶 notFound；含 server.js 啟動解析失敗）
//   CLAUDE_UNUSABLE     有設定或找到了但不能用：CLAUDE_BIN 指到不存在的檔、.cmd／.bat／.ps1 包裝、啟動失敗（reason 是細節）
//   NO_INIT             時限內沒有讀到 init
//   EXITED_BEFORE_INIT  claude 在送出 init 前就結束
//   OUTPUT_TOO_LARGE    自檢時輸出過大
//   ABORTED             自檢被中止（伺服器正在關閉）
//   INIT_INVALID        init 缺少 tools 或 mcp_servers 清單
//   TOOLS_NOT_EMPTY     子程序拿得到工具
//   MCP_NOT_EMPTY       子程序連上 MCP 伺服器
//   PERMISSION_BYPASS   權限模式是 bypassPermissions
//   CHECK_ERROR         其他例外
// init 有多個問題時，reasonCode 取檢查順序中的第一個（tools → mcp_servers → permissionMode）。
const ISOLATION_REASON_CODES = Object.freeze([
  'CLAUDE_NOT_FOUND', 'CLAUDE_UNUSABLE', 'NO_INIT', 'EXITED_BEFORE_INIT', 'OUTPUT_TOO_LARGE', 'ABORTED',
  'INIT_INVALID', 'TOOLS_NOT_EMPTY', 'MCP_NOT_EMPTY', 'PERMISSION_BYPASS', 'CHECK_ERROR',
]);

// 用同一組旗標、改 stream-json 啟動一次，讀到 init 就殺樹。
// 回傳 { ok, reason, reasonCode, checkedVersion, init }，永不 reject。
// maxOutputBytes 只供測試覆寫。
// inputFormat：'stream-json' ＝ 檢查預熱池用的輸入模式（--input-format stream-json＋--include-partial-messages，
//   與 runClaudeJsonFast 帶 pool 時的引數同一組）：這個模式的 init 要等第一則訊息送出後才出現，所以寫一則 user 訊息再等 init。
async function checkIsolation({
  config, resolveCommand = resolveClaudeCommand, killTree: killFn = killTree,
  timeoutMs = ISOLATION_TIMEOUT_MS, log = defaultLog, env, track, signal, version = null, cwd,
  maxOutputBytes, inputFormat,
} = {}) {
  const fail = (reasonCode, reason, init = null) => ({ ok: false, reason, reasonCode, checkedVersion: version, init });
  let resolved;
  try { resolved = resolveCommand(config); } catch (e) { return fail(e && e.notFound === true ? 'CLAUDE_NOT_FOUND' : 'CLAUDE_UNUSABLE', e.message); }
  let args;
  try {
    // 模型用最便宜的 haiku：萬一在被殺前開始回話，花費最少
    args = inputFormat === 'stream-json'
      ? buildArgs({ model: 'haiku', systemPrompt: '只回覆 OK。', outputFormat: 'stream-json', partial: true, inputFormat: 'stream-json' })
      : buildArgs({ model: 'haiku', systemPrompt: '只回覆 OK。', outputFormat: 'stream-json' });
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
  const problems = []; // [代碼, 原因]，依檢查順序
  if (!Array.isArray(msg.tools)) problems.push(['INIT_INVALID', '初始化訊息沒有工具清單']);
  else if (msg.tools.length > 0) problems.push(['TOOLS_NOT_EMPTY', `子程序拿得到 ${msg.tools.length} 個工具（應為 0）`]);
  if (!Array.isArray(msg.mcp_servers)) problems.push(['INIT_INVALID', '初始化訊息沒有 MCP 伺服器清單']);
  else if (msg.mcp_servers.length > 0) problems.push(['MCP_NOT_EMPTY', `子程序連上 ${msg.mcp_servers.length} 個 MCP 伺服器（應為 0）`]);
  if (msg.permissionMode === 'bypassPermissions') problems.push(['PERMISSION_BYPASS', '權限模式是「略過確認」（bypassPermissions）']);
  if (problems.length) return fail(problems[0][0], `隔離自檢不通過：${problems.map((p) => p[1]).join('；')}`, init);
  return { ok: true, reason: null, reasonCode: null, checkedVersion: version, init };
}

// ---------------------------------------------------------------------------
// 登入狀態（claude auth status）
// ---------------------------------------------------------------------------

// 步驟 0 實測：`claude auth status` 不花額度、不連網，回 JSON。已登入（含 API key、OAuth 權杖）→ 結束碼 0、loggedIn:true；
// 沒登入 → 結束碼 1、loggedIn:false。
// 回傳 { state, reason }，永不 reject。state：
//   'ok'             已登入
//   'not-logged-in'  沒登入
//   'unknown'        執行了但看不懂輸出（例如舊版 CLI 沒有這個指令）
//   'error'          找不到／啟動不了／逾時／被中止
// reason 只給 log（不含輸出原文）。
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
    if (obj.loggedIn === true && r.code === 0) return { state: 'ok', reason: null };
    if (obj.loggedIn === false) return { state: 'not-logged-in', reason: null };
  }
  return { state: 'unknown', reason: `exit=${r.code}` };
}

module.exports = {
  ISOLATION_FLAGS,
  RETRY_MARKER,
  MIN_RETRY_MS,
  MAX_OUTPUT_BYTES,
  WORK_DIR,
  SESSION_ENV_VARS,
  HTTP_STATUS,
  ClaudeError,
  childEnv,
  resolveClaudeCommand,
  buildArgs,
  killTree,
  listProcesses,
  parseProcessList,
  selectDescendants,
  spawnOnce,
  spawnChild,
  runClaudeJson,
  runClaudeJsonStream,
  runClaudeJsonFast,
  LINGER_MS,
  MAX_LINGERING,
  lingeringCount: () => lingering.size,
  runClaudeImageJson,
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
