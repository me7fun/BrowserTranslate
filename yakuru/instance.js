'use strict';
// 伺服器實例檔與殘留子行程清理（plans/imt-lite-distribution.md 階段 1「子行程的殘留清理」）。
//
// - 伺服器啟動時、啟動任何長時間存在的子行程之前：先清掉「擁有者已不在」的實例留下的子行程，再寫自己的實例檔
//   %LOCALAPPDATA%\Yakuru\run\instance-<代號>.json（先寫暫存檔再改名）。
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
  // 只供測試，而且要同時設測試總開關 IMT_TEST_MODE=1 才認（正式環境殘留的環境變數不能把實例檔帶到別處）
  if (env.IMT_TEST_MODE === '1' && env.IMT_RUN_DIR) return env.IMT_RUN_DIR;
  const base = env.LOCALAPPDATA;
  return base ? path.join(base, 'Yakuru', 'run') : null;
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

// 把命令列照 Windows 的規則拆成參數（第一個是程式名）。Windows 有兩套拆法，程式用哪一套由它自己決定：
//   'crt'   ＝C 執行庫給程式的 argv（node、python、llama-server 這類一般程式）
//   'argvw' ＝CommandLineToArgvW 這個系統函式
// 兩套共同的部分：空格與 Tab 在引號外才分隔；引號前有 2n 個反斜線＝n 個反斜線、引號當開關；2n+1 個＝n 個反斜線加一個字面引號；
// 其他位置的反斜線照字面。只差在「引號裡緊接著的第二個雙引號」：兩套都算一個字面引號，crt 繼續留在引號裡、argvw 離開引號。
// 程式名另有規則（反斜線一律照字面）：crt 把引號當開關、到引號外的空白為止；argvw 以引號開頭就到下一個引號為止，否則到空白為止。
// 對照表見 test/win-argv-truth.json（在 Windows 上實測得來）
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
        if (slashes % 2 === 1) { cur += '"'; i++; continue; }   // 字面引號
        if (inQuote && s[i + 1] === '"') {                        // 引號裡的連續雙引號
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

// 命令列是否帶這個 marker。只認本專案實際的四種帶法，而且要整個參數相等（左右都有邊界）：
//   --imt-instance=<marker>（live-whisper.js）、--alias <marker>（live-plamo.js：--alias 的下一個參數）、
//   -X imt_instance=<marker>（components.js 的 pip：-X 的下一個參數；Python 會忽略不認得的 -X 選項）、
//   --cors-origin http://<marker>.invalid（haas-host.js 的 speech serve：它不收不認得的旗標，改借允許來源帶；
//   .invalid 頂級網域保證不會被解析，沒有任何網頁的來源等於它，所以只是一個無害的標記）
// 別的程式命令列裡碰巧含這串字（例如 --output=backup-imt-inst-….txt、路徑的一部分）不算。
// 不知道別的程式用哪一套拆法，所以兩套都拆得出 marker 參數才算；我們自己的子行程由 Node 加引號（不會在引號裡寫連續雙引號），兩套拆出來一樣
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
  // 拿不到建立時間 → 當成還活著（寧可不清，也不誤殺另一個正常實例的子行程）
  if (!Number.isFinite(p.createdAt) || !Number.isFinite(rec.startedAt)) return true;
  return Math.abs(p.createdAt - rec.startedAt) <= START_TOLERANCE_MS;
}

// 讀實例檔。回 { kind, rec, code }，三種「讀不到可用內容」要分開，後面處理不同：
//   ok（rec 可用）｜missing（檔案已經不在）｜bad（讀得到但內容不對）｜unreadable（讀不到：沒權限、被別人鎖住…；code＝錯誤代碼）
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

// 兩次列表裡的是不是同一個行程：pid 相同而且建立時間相同（兩次都拿不到建立時間 → 只能靠呼叫端再比 marker）
function sameProcess(a, b) {
  if (!a || !b || a.pid !== b.pid) return false;
  const fa = Number.isFinite(a.createdAt);
  const fb = Number.isFinite(b.createdAt);
  if (fa !== fb) return false;
  return fa ? a.createdAt === b.createdAt : true;
}

// 清理擁有者已不在的實例。
// 回 { ok, cleaned: [{ id, killed: [pid] }], leftover: [{ id, pids: [pid], reason? }], skipped: [id], error }
// ok=false（呼叫端據此不自動重啟、不啟動本機模型）：
//   列不出行程、有殺不掉的行程、實例檔讀不到（不刪）、實例檔內容壞了而帶它 marker 的行程還在（不殺也不刪）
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
    if (r.kind === 'missing') continue;   // 列目錄之後被擁有者自己刪掉了
    if (r.kind === 'unreadable') {
      // 讀不到不等於壞掉：不刪（可能是正常實例的檔，只是此刻讀不到），也不能說清乾淨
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
  // 內容壞掉的檔：marker 由檔名推得（建立時檔名和 marker 用同一個代號）。帶這個 marker 的行程還在 → 不知道擁有者是誰、
  // 還在不在，不殺（可能是正常實例的子行程）、不刪檔、回 ok=false；一個都沒有 → 沒東西要清，刪檔
  for (const { id, file } of bad) {
    const pids = procs.filter((p) => hasMarker(p.commandLine, MARKER_PREFIX + id)).map((p) => p.pid);
    if (pids.length > 0) {
      result.ok = false;
      result.leftover.push({ id, pids, reason: 'BAD_INSTANCE_FILE' });
      continue;
    }
    try { fs.unlinkSync(file); } catch { /* 忽略 */ }
  }
  for (const { id, file, rec } of recs) {
    if (ownerAlive(rec, procs)) { result.skipped.push(id); continue; }
    const targets = procs.filter((p) => hasMarker(p.commandLine, rec.marker));
    const killed = [];
    let listFailed = false;
    for (const t of targets) {
      // 動手前重新列一次、再確認是同一個行程：pid、建立時間、marker 都要相符。
      // 第一次列表到這裡之間（前面的實例可能各等了好幾秒）它可能已經結束、pid 被別的行程拿去用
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
    if (listFailed) continue;   // 沒辦法確認：實例檔留著，下次再清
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
      continue;   // 還有殘留：實例檔留著，下次再清
    }
    try { fs.unlinkSync(file); } catch { /* 忽略 */ }
    result.cleaned.push({ id, killed });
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

// 清理結果的一行說明（log 與 /api/status 用）
function describeCleanup(c) {
  const parts = [];
  if (c && c.error) parts.push(c.error);
  for (const l of (c && c.leftover) || []) parts.push(`${l.id} pid=${l.pids.join(',')}${l.reason ? ` ${l.reason}` : ''}`);
  return parts.join('; ');
}

// 啟動時用：先清別人的殘留，再寫自己的。回 { instance, cleanup, error, reasonCode }。
// instance=null → 呼叫端不啟動長時間存在的子行程（本機模型、語音辨識）：
//   reasonCode=CLEANUP_INCOMPLETE：殘留沒清乾淨（上次的模型可能還占著顯示卡與連接埠，不能再疊一份上去）——初次啟動、
//     手動重啟、自動重啟都一樣，不寫新的實例檔；
//   reasonCode=INSTANCE_FILE：實例檔寫不進去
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
