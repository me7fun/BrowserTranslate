'use strict';
// 伺服器實例檔與殘留子行程清理（plans/imt-lite-distribution.md 階段 1「子行程的殘留清理」）。
//
// - 伺服器啟動時、啟動任何長時間存在的子行程之前：先清掉「擁有者已不在」的實例留下的子行程，再寫自己的實例檔
//   %LOCALAPPDATA%\imt-lite\run\instance-<代號>.json（先寫暫存檔再改名）。
// - 每個長時間存在的子行程（llama-server、Whisper 的 Python）命令列都帶 marker（imt-inst-<代號>），
//   一出生就認得出是誰的；清理時依 marker 找，不靠事後登記 pid。
// - 擁有者還活著（pid 存在而且建立時間相符）→ 不碰；確定不在 → 結束帶 marker 的行程、等它們消失，全部消失才刪實例檔。
// - 正常收尾時伺服器自己刪實例檔。
// - 現況（家裡實測）：Windows 上非 detached 的子行程在 Node 結束時會被系統一起結束（含 venv 的孫行程），
//   這裡是保險層——spawn 改成 detached、或被別的方式啟動時仍清得掉。
//
// 也能單獨執行：node instance.js --cleanup → 印出 JSON（系統匣啟動器在自動重啟前呼叫，確認清乾淨才重啟）。

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');

const MARKER_PREFIX = 'imt-inst-';
const MARKER_RE = /^imt-inst-[0-9a-f]{12}$/;
const FILE_RE = /^instance-([0-9a-f]{12})\.json$/;
const START_TOLERANCE_MS = 5000;   // 實例檔記的啟動時間 vs 系統的行程建立時間（Node 啟動到算出 startedAt 的誤差）
const KILL_WAIT_MS = 10000;
const POLL_MS = 250;

function defaultRunDir(env = process.env) {
  if (env.IMT_RUN_DIR) return env.IMT_RUN_DIR;   // 只供測試
  const base = env.LOCALAPPDATA;
  return base ? path.join(base, 'imt-lite', 'run') : null;
}

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

// 列出行程：回 [{ pid, createdAt(ms), commandLine(只有帶 marker 前綴的才有) }]；拿不到 → 丟錯
// Windows 用 CIM；其他平台用 ps（命令列一律帶回，篩選在 JS）
function defaultListProcesses() {
  if (process.platform === 'win32') {
    // 命令列只帶回含 marker 前綴的（全部帶回太大）；查詢本身的 powershell 命令列也含前綴字串 → 用 $PID 排除
    const script = [
      '$ErrorActionPreference = "Stop"',
      '$p = "' + MARKER_PREFIX + '"',
      'Get-CimInstance Win32_Process | ForEach-Object {',
      '  $cl = $null; if ($_.ProcessId -ne $PID -and $_.CommandLine -and $_.CommandLine.Contains($p)) { $cl = $_.CommandLine }',
      '  $c = $null; if ($_.CreationDate) { $c = [int64](($_.CreationDate.ToUniversalTime() - [datetime]"1970-01-01").TotalMilliseconds) }',
      '  [pscustomobject]@{ pid = [int]$_.ProcessId; createdAt = $c; commandLine = $cl }',
      '} | ConvertTo-Json -Compress',
    ].join('\n');
    return new Promise((resolve, reject) => {
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script],
        { windowsHide: true, timeout: 30000, maxBuffer: 32 * 1024 * 1024 }, (err, stdout) => {
          if (err) { reject(err); return; }
          try {
            const v = JSON.parse(String(stdout).trim() || '[]');
            resolve((Array.isArray(v) ? v : [v]).map((x) => ({ pid: x.pid, createdAt: x.createdAt, commandLine: x.commandLine || null })));
          } catch (e) { reject(e); }
        });
    });
  }
  return new Promise((resolve, reject) => {
    execFile('ps', ['-eo', 'pid=,lstart=,args='], { timeout: 30000, maxBuffer: 32 * 1024 * 1024 }, (err, stdout) => {
      if (err) { reject(err); return; }
      const out = [];
      for (const line of String(stdout).split('\n')) {
        const m = /^\s*(\d+)\s+(\w{3}\s+\w{3}\s+\d+\s+[\d:]+\s+\d{4})\s+(.*)$/.exec(line);
        if (!m) continue;
        const t = Date.parse(m[2]);
        out.push({ pid: Number(m[1]), createdAt: Number.isFinite(t) ? t : null, commandLine: m[3].includes(MARKER_PREFIX) ? m[3] : null });
      }
      resolve(out);
    });
  });
}

function defaultKillProcess(pid) {
  return new Promise((resolve) => {
    if (process.platform === 'win32') {
      // 只結束這一個 pid（不加 /T：子孫各自帶 marker，會各自被找到）
      execFile('taskkill', ['/PID', String(pid), '/F'], { windowsHide: true, timeout: 10000 }, () => resolve());
    } else {
      try { process.kill(pid, 'SIGKILL'); } catch { /* 已不在 */ }
      resolve();
    }
  });
}

// 命令列是否帶這個 marker（整個字詞相符；不會把 imt-inst-abc 當成 imt-inst-abcd 的一部分）
function hasMarker(commandLine, marker) {
  if (typeof commandLine !== 'string' || !MARKER_RE.test(marker)) return false;
  let i = commandLine.indexOf(marker);
  while (i >= 0) {
    const after = commandLine.charAt(i + marker.length);
    if (!/[0-9a-zA-Z_-]/.test(after)) return true;
    i = commandLine.indexOf(marker, i + 1);
  }
  return false;
}

function ownerAlive(rec, procs) {
  const p = procs.find((x) => x.pid === rec.pid);
  if (!p) return false;
  // 拿不到建立時間 → 當成還活著（寧可不清，也不誤殺另一個正常實例的子行程）
  if (!Number.isFinite(p.createdAt) || !Number.isFinite(rec.startedAt)) return true;
  return Math.abs(p.createdAt - rec.startedAt) <= START_TOLERANCE_MS;
}

function readRecord(file) {
  try {
    const v = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!v || typeof v !== 'object' || !MARKER_RE.test(v.marker) || !Number.isInteger(v.pid)) return null;
    return v;
  } catch { return null; }
}

// 清理擁有者已不在的實例。回 { ok, cleaned: [{ id, killed: [pid] }], leftover: [{ id, pids: [pid] }], skipped: [id], error }
// ok=false：列不出行程、或有殺不掉的行程（呼叫端據此決定不自動重啟）
async function cleanupStale({
  runDir = defaultRunDir(), listProcesses = defaultListProcesses, killProcess = defaultKillProcess,
  exceptId = null, killWaitMs = KILL_WAIT_MS, pollMs = POLL_MS,
} = {}) {
  const result = { ok: true, cleaned: [], leftover: [], skipped: [], error: null };
  if (!runDir) return result;
  let names;
  try { names = fs.readdirSync(runDir); } catch (e) {
    if (e.code === 'ENOENT') return result;
    return { ...result, ok: false, error: `READ_DIR: ${e.code || e.message}` };
  }
  const recs = [];
  for (const name of names) {
    const m = FILE_RE.exec(name);
    if (!m || m[1] === exceptId) continue;
    const file = path.join(runDir, name);
    const rec = readRecord(file);
    if (!rec || rec.marker !== MARKER_PREFIX + m[1]) {
      // 壞檔：沒有 marker 就找不到它的子行程，只能刪掉（不然永遠留著）
      try { fs.unlinkSync(file); } catch { /* 忽略 */ }
      continue;
    }
    recs.push({ id: m[1], file, rec });
  }
  if (recs.length === 0) return result;
  let procs;
  try { procs = await listProcesses(); } catch (e) {
    return { ...result, ok: false, error: `LIST_PROCESSES: ${e.message}` };
  }
  for (const { id, file, rec } of recs) {
    if (ownerAlive(rec, procs)) { result.skipped.push(id); continue; }
    const targets = procs.filter((p) => hasMarker(p.commandLine, rec.marker)).map((p) => p.pid);
    for (const pid of targets) await killProcess(pid);
    let remaining = targets;
    const deadline = Date.now() + killWaitMs;
    while (remaining.length > 0) {
      let now;
      try { now = await listProcesses(); } catch (e) {
        result.ok = false; result.error = `LIST_PROCESSES: ${e.message}`; break;
      }
      remaining = now.filter((p) => hasMarker(p.commandLine, rec.marker)).map((p) => p.pid);
      if (remaining.length === 0 || Date.now() >= deadline) break;
      await delay(pollMs);
    }
    if (remaining.length > 0) {
      result.ok = false;
      result.leftover.push({ id, pids: remaining });
      continue;   // 還有殘留：實例檔留著，下次再清
    }
    try { fs.unlinkSync(file); } catch { /* 忽略 */ }
    result.cleaned.push({ id, killed: targets });
  }
  return result;
}

// 建立自己的實例檔。回 { id, marker, file, remove() }；寫不進去 → 丟錯（呼叫端不啟動長時間存在的子行程）
function createInstance({ runDir = defaultRunDir(), port = null, dataDir = null, now = Date.now } = {}) {
  if (!runDir) throw new Error('找不到 LOCALAPPDATA，無法寫實例檔');
  const id = crypto.randomBytes(6).toString('hex');
  const marker = MARKER_PREFIX + id;
  const file = path.join(runDir, `instance-${id}.json`);
  const startedAt = Math.round(now() - process.uptime() * 1000);
  const rec = { marker, pid: process.pid, startedAt, port, dataDir, createdAt: new Date(now()).toISOString() };
  fs.mkdirSync(runDir, { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(rec, null, 2));
  fs.renameSync(tmp, file);
  let removed = false;
  return {
    id, marker, file,
    remove() {
      if (removed) return;
      removed = true;
      try { fs.unlinkSync(file); } catch { /* 忽略 */ }
    },
  };
}

// 啟動時用：先清別人的殘留，再寫自己的。回 { instance, cleanup, error }；instance=null 表示寫不進去
async function prepareInstance(opts = {}) {
  const cleanup = await cleanupStale(opts);
  try {
    return { instance: createInstance(opts), cleanup, error: null };
  } catch (e) {
    return { instance: null, cleanup, error: e.message };
  }
}

module.exports = { cleanupStale, createInstance, prepareInstance, hasMarker, ownerAlive, defaultRunDir, MARKER_PREFIX };

if (require.main === module && process.argv.includes('--cleanup')) {
  cleanupStale().then((r) => {
    process.stdout.write(JSON.stringify(r) + '\n');
    process.exitCode = r.ok ? 0 : 2;
  }, (e) => {
    process.stdout.write(JSON.stringify({ ok: false, error: e.message }) + '\n');
    process.exitCode = 2;
  });
}
