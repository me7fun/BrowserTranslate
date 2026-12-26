'use strict';
// 伺服器實例檔與殘留子行程清理（plans/imt-lite-distribution.md 階段 1「子行程的殘留清理」）。

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');

const MARKER_PREFIX = 'imt-inst-';
const MARKER_RE = /^imt-inst-[0-9a-f]{12}$/;
const FILE_RE = /^instance-([0-9a-f]{12})\.json$/;
const START_TOLERANCE_MS = 5000;
const KILL_WAIT_MS = 10000;
const POLL_MS = 250;

function defaultRunDir(env = process.env) {
  if (env.IMT_TEST_MODE === '1' && env.IMT_RUN_DIR) return env.IMT_RUN_DIR;
  const base = env.LOCALAPPDATA;
  return base ? path.join(base, 'Yakuru', 'run') : null;
}

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

function defaultListProcesses() {
  if (process.platform === 'win32') {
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
      execFile('taskkill', ['/PID', String(pid), '/F'], { windowsHide: true, timeout: 10000 }, () => resolve());
    } else {
      try { process.kill(pid, 'SIGKILL'); } catch { }
      resolve();
    }
  });
}

function splitArgs(commandLine, rule = 'crt') {
  const s = commandLine;
  const n = s.length;
  const isWs = (c) => c === ' ' || c === '\t';
  const out = [];
  let i = 0;
  let cur = '';
  if (rule === 'argvw') {
    if (s[0] === '"') {
      i = 1;
      while (i < n && s[i] !== '"') cur += s[i++];
      if (i < n) i++;
    } else {
      while (i < n && !isWs(s[i])) cur += s[i++];
    }
  } else {
    let q = false;
    while (i < n && (q || !isWs(s[i]))) {
      if (s[i] === '"') q = !q; else cur += s[i];
      i++;
    }
  }
  out.push(cur);
  for (;;) {
    while (i < n && isWs(s[i])) i++;
    if (i >= n) break;
    cur = '';
    let inQuote = false;
    for (;;) {
      let slashes = 0;
      while (i < n && s[i] === '\\') { slashes++; i++; }
      if (i < n && s[i] === '"') {
        cur += '\\'.repeat(slashes >> 1);
        if (slashes % 2 === 1) { cur += '"'; i++; continue; }
        if (inQuote && s[i + 1] === '"') {
          cur += '"'; i += 2;
          if (rule === 'argvw') inQuote = false;
          continue;
        }
        inQuote = !inQuote; i++;
        continue;
      }
      cur += '\\'.repeat(slashes);
      if (i >= n) break;
      if (!inQuote && isWs(s[i])) break;
      cur += s[i++];
    }
    out.push(cur);
  }
  return out;
}

// marker 的寫法之一是 --cors-origin http://<marker>.invalid（haas-host.js 的 speech serve：它不收不認得的旗標，改借允許來源帶）。
function hasMarker(commandLine, marker) {
  if (typeof commandLine !== 'string' || !MARKER_RE.test(marker)) return false;
  const whole = `--imt-instance=${marker}`;
  const xopt = `imt_instance=${marker}`;
  const origin = `http://${marker}.invalid`;
  const hit = (args) => args.some((a, i) => a === whole || (i > 0 && ((a === marker && args[i - 1] === '--alias')
    || (a === xopt && args[i - 1] === '-X') || (a === origin && args[i - 1] === '--cors-origin'))));
  return hit(splitArgs(commandLine, 'crt')) && hit(splitArgs(commandLine, 'argvw'));
}

function ownerAlive(rec, procs) {
  const p = procs.find((x) => x.pid === rec.pid);
  if (!p) return false;
  if (!Number.isFinite(p.createdAt) || !Number.isFinite(rec.startedAt)) return true;
  return Math.abs(p.createdAt - rec.startedAt) <= START_TOLERANCE_MS;
}

function readRecord(file, readFile = fs.readFileSync) {
  let text;
  try { text = readFile(file, 'utf8'); } catch (e) {
    if (e && e.code === 'ENOENT') return { kind: 'missing' };
    return { kind: 'unreadable', code: (e && e.code) || 'ERROR' };
  }
  let v;
  try { v = JSON.parse(text); } catch { return { kind: 'bad' }; }
  if (!v || typeof v !== 'object' || !MARKER_RE.test(v.marker) || !Number.isInteger(v.pid)) return { kind: 'bad' };
  return { kind: 'ok', rec: v };
}

function sameProcess(a, b) {
  if (!a || !b || a.pid !== b.pid) return false;
  const fa = Number.isFinite(a.createdAt);
  const fb = Number.isFinite(b.createdAt);
  if (fa !== fb) return false;
  return fa ? a.createdAt === b.createdAt : true;
}

async function cleanupStale({
  runDir = defaultRunDir(), listProcesses = defaultListProcesses, killProcess = defaultKillProcess,
  exceptId = null, killWaitMs = KILL_WAIT_MS, pollMs = POLL_MS, readFile = fs.readFileSync,
} = {}) {
  const result = { ok: true, cleaned: [], leftover: [], skipped: [], error: null };
  const fail = (msg) => { result.ok = false; result.error = result.error ? `${result.error}; ${msg}` : msg; };
  if (!runDir) return result;
  let names;
  try { names = fs.readdirSync(runDir); } catch (e) {
    if (e.code === 'ENOENT') return result;
    fail(`READ_DIR: ${e.code || e.message}`);
    return result;
  }
  const recs = [];
  const bad = [];
  for (const name of names) {
    const m = FILE_RE.exec(name);
    if (!m || m[1] === exceptId) continue;
    const file = path.join(runDir, name);
    const r = readRecord(file, readFile);
    if (r.kind === 'missing') continue;
    if (r.kind === 'unreadable') {
      fail(`READ_INSTANCE: ${name} ${r.code}`);
      continue;
    }
    if (r.kind === 'bad' || r.rec.marker !== MARKER_PREFIX + m[1]) { bad.push({ id: m[1], file }); continue; }
    recs.push({ id: m[1], file, rec: r.rec });
  }
  if (recs.length === 0 && bad.length === 0) return result;
  let procs;
  try { procs = await listProcesses(); } catch (e) {
    fail(`LIST_PROCESSES: ${e.message}`);
    return result;
  }
  for (const { id, file } of bad) {
    const pids = procs.filter((p) => hasMarker(p.commandLine, MARKER_PREFIX + id)).map((p) => p.pid);
    if (pids.length > 0) {
      result.ok = false;
      result.leftover.push({ id, pids, reason: 'BAD_INSTANCE_FILE' });
      continue;
    }
    try { fs.unlinkSync(file); } catch { }
  }
  for (const { id, file, rec } of recs) {
    if (ownerAlive(rec, procs)) { result.skipped.push(id); continue; }
    const targets = procs.filter((p) => hasMarker(p.commandLine, rec.marker));
    const killed = [];
    let listFailed = false;
    for (const t of targets) {
      let now;
      try { now = await listProcesses(); } catch (e) {
        fail(`LIST_PROCESSES: ${e.message}`);
        listFailed = true;
        break;
      }
      const cur = now.find((p) => p.pid === t.pid);
      if (!sameProcess(cur, t) || !hasMarker(cur.commandLine, rec.marker)) continue;
      await killProcess(t.pid);
      killed.push(t.pid);
    }
    if (listFailed) continue;
    let remaining = targets.map((p) => p.pid);
    const deadline = Date.now() + killWaitMs;
    while (remaining.length > 0) {
      let now;
      try { now = await listProcesses(); } catch (e) {
        fail(`LIST_PROCESSES: ${e.message}`);
        break;
      }
      remaining = now.filter((p) => hasMarker(p.commandLine, rec.marker)).map((p) => p.pid);
      if (remaining.length === 0 || Date.now() >= deadline) break;
      await delay(pollMs);
    }
    if (remaining.length > 0) {
      result.ok = false;
      result.leftover.push({ id, pids: remaining });
      continue;
    }
    try { fs.unlinkSync(file); } catch { }
    result.cleaned.push({ id, killed });
  }
  return result;
}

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
      try { fs.unlinkSync(file); } catch { }
    },
  };
}

function describeCleanup(c) {
  const parts = [];
  if (c && c.error) parts.push(c.error);
  for (const l of (c && c.leftover) || []) parts.push(`${l.id} pid=${l.pids.join(',')}${l.reason ? ` ${l.reason}` : ''}`);
  return parts.join('; ');
}

async function prepareInstance(opts = {}) {
  const cleanup = await cleanupStale(opts);
  if (!cleanup.ok) {
    return { instance: null, cleanup, error: describeCleanup(cleanup) || 'CLEANUP_INCOMPLETE', reasonCode: 'CLEANUP_INCOMPLETE' };
  }
  try {
    return { instance: createInstance(opts), cleanup, error: null, reasonCode: null };
  } catch (e) {
    return { instance: null, cleanup, error: e.message, reasonCode: 'INSTANCE_FILE' };
  }
}

module.exports = {
  cleanupStale, createInstance, prepareInstance, hasMarker, splitArgs, ownerAlive, defaultRunDir, describeCleanup, MARKER_PREFIX,
  defaultListProcesses, defaultKillProcess,
};

if (require.main === module && process.argv.includes('--cleanup')) {
  cleanupStale().then((r) => {
    process.stdout.write(JSON.stringify(r) + '\n');
    process.exitCode = r.ok ? 0 : 2;
  }, (e) => {
    process.stdout.write(JSON.stringify({ ok: false, error: e.message }) + '\n');
    process.exitCode = 2;
  });
}
