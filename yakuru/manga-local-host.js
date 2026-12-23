'use strict';
// 漫畫本機翻譯的常駐 Python worker（render/manga_local_worker.py）的生命週期與指令排隊（plans/yakuru-manga-local.md 第 1、5 節）。
// 協定見 manga_local_worker.py 檔頭；這裡只管行程、排隊、期限與錯誤代碼，回來的內容由 image-local.js 驗證。
//
// - 懶啟動：第一次 analyze／render 才啟動（伺服器啟動時不動）。python -I -B、cwd＝暫存資料夾、shell:false、windowsHide；
//   環境 HF_HUB_OFFLINE=1、TRANSFORMERS_OFFLINE=1、PYTHONIOENCODING=utf-8、USE_HUB_KERNELS=NO（transformers 5.x 預設要 kernels 套件）。
//   有 childMarker 時命令列多帶 --imt-instance=<marker>（同 live-whisper.js：伺服器異常結束後 instance.js 清得到）；回空值＝不啟動。
// - 啟動後先送 hello（期限 helloTimeoutMs＝180 秒：第一次用顯示卡要編譯運算核心、匯入 torch 要十幾到五十秒）。
//   hello 回 ok:false（缺套件、模型載不起來）＝這一件 IMAGE_RENDER_UNAVAILABLE，行程收掉，下一件再試。
// - 指令一次一件（FIFO）。每件期限 commandTimeoutMs（60 秒；hello 回 cpu 時 cpuCommandTimeoutMs＝180 秒）；
//   逾時＝殺行程（只殺自己開的那棵：claude.killTree，不用 taskkill /T）、這件 IMAGE_RENDER_FAILED／timeout，下一件重新啟動。
// - 崩潰（行程結束而這件還沒回）：同一件最多重啟一次再送一次；第二次還是崩潰 → IMAGE_RENDER_FAILED／crashed。
// - 取消（signal abort）：呼叫端立刻收到 CANCELLED；排隊中的移出佇列；已送出的不殺 worker（否則每次翻頁都要重載模型），
//   等 worker 回覆或期限到才處理下一件（回覆丟掉）。
// - 閒置 idleMs（5 分鐘）沒有指令 → 送 shutdown、關 stdin，shutdownGraceMs 內沒結束就殺樹（釋放顯存）。
// - stdout 逐行解析：不是 JSON、rid 對不上的行略過；一行超過 maxLineBytes（32 MB）＝殺行程（這件 IMAGE_RENDER_FAILED／overflow）。
//   stderr 讀掉丟棄（不進 log）。
// - stop(why)：排隊的件以 IMAGE_RENDER_UNAVAILABLE／stopped 結束、行程收掉，等它結束（元件維護、關機）。之後的請求可以重新啟動。
//   close()：stop 之後不再接受請求；正在等舊行程結束的那件也不再啟動新的 worker（IMAGE_RENDER_UNAVAILABLE／closed）。
// - 路徑：測試模式的 JSON（IMT_TEST_MANGA_LOCAL_JSON，server.js 只在 IMT_TEST_MODE=1 時讀）整組取代；否則由元件根目錄推
//   （component-paths.js 的 mangaLocalPaths 等；直譯器＝<根>\whisper-venv\Scripts\python.exe，同 image-render.js）。
//   available()＝直譯器在而且本機元件齊（只看檔案，不跑 Python）。readerWanted()（快取鍵用）：PaddleOCR-VL 元件齊 → 'paddle'，否則 'manga-ocr'；
//   worker 回報過實際用的讀字器（沒有顯示卡、顯存不到 6 GB 時自己退 manga-ocr）就改用那個，免得這種電腦每次都對不上而永遠不寫快取。
//   元件維護（stop）後忘掉，回到只看檔案（裝或移除了 PaddleOCR-VL）
//   （worker 沒有顯示卡或顯存不夠時自己退 manga-ocr，回應寫實際用的）。
// log 只印事件、裝置、讀字器、毫秒數、結束碼與原因標記；不印圖、原文、譯文。

const { spawn: nodeSpawn } = require('node:child_process');
const { StringDecoder } = require('node:string_decoder');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const claude = require('./claude');
const componentPaths = require('./component-paths');
const { renderError, scriptFailure } = require('./image-render');

const WORKER_SCRIPT = path.join(__dirname, 'render', 'manga_local_worker.py');
const DEFAULT_LIMITS = Object.freeze({
  helloTimeoutMs: 180000,
  commandTimeoutMs: 60000,
  cpuCommandTimeoutMs: 180000,
  idleMs: 5 * 60 * 1000,
  shutdownGraceMs: 5000,
  maxLineBytes: 32 * 1024 * 1024,
  exitWaitMs: 10000,         // 收掉舊行程時最多等它結束多久（不讓兩個 worker 同時佔顯存）
});
const READERS = new Set(['manga-ocr', 'paddle']);
const DEVICES = new Set(['cuda', 'cpu']);

const ts = () => new Date().toISOString();
const defaultLog = { info: (...a) => console.log(...a), warn: (...a) => console.warn(...a) };
const isFile = (p) => { try { return typeof p === 'string' && p !== '' && fs.statSync(p).isFile(); } catch { return false; } };
const isDir = (p) => { try { return typeof p === 'string' && p !== '' && fs.statSync(p).isDirectory(); } catch { return false; } };

// ---------------------------------------------------------------------------
// 路徑
// ---------------------------------------------------------------------------

// 元件根目錄底下的路徑與「完整」判斷一律用 component-paths.js（components.js 的安裝、狀態用同一份）：
//   mangaLocalPaths(root)、mangaLocalComplete(root)（installed.json 記號對、必要檔都在、大小相符）、mangaOcrVlDir／mangaOcrVlComplete

function interpreterOf(root) {
  return typeof root === 'string' && root ? path.join(path.resolve(root), 'whisper-venv', 'Scripts', 'python.exe') : null;
}

// 測試模式的 JSON：{ python, detectorDir, ocrDir, lamaPt, lamaCkpt, vlDir? }（字串）。讀不到或格式不對 → null（元件不可用）
function readTestJson(file) {
  if (typeof file !== 'string' || !file) return null;
  let v;
  try { v = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const need = ['python', 'detectorDir', 'ocrDir', 'lamaPt', 'lamaCkpt'];
  if (!need.every((k) => typeof v[k] === 'string' && v[k] !== '')) return null;
  if (v.vlDir !== undefined && v.vlDir !== null && typeof v.vlDir !== 'string') return null;
  return { python: v.python, detectorDir: v.detectorDir, ocrDir: v.ocrDir, lamaPt: v.lamaPt, lamaCkpt: v.lamaCkpt, vlDir: v.vlDir || null };
}

// 現在的設定：{ python, detectorDir, ocrDir, lamaPt, lamaCkpt, vlDir（null＝沒有）, complete, vlComplete }
// testJson：測試模式的 JSON 路徑（有給就整組取代；只在 IMT_TEST_MODE=1 時由 server.js 給）
function resolveSetup({ root, testJson } = {}) {
  if (testJson) {
    const t = readTestJson(testJson);
    if (!t) return { complete: false, vlComplete: false };
    const complete = isFile(t.python) && isDir(t.detectorDir) && isDir(t.ocrDir) && isFile(t.lamaPt) && isFile(t.lamaCkpt);
    const vlComplete = Boolean(t.vlDir && isDir(t.vlDir));
    return { ...t, vlDir: vlComplete ? t.vlDir : null, complete, vlComplete };
  }
  const python = interpreterOf(root);
  let p = null;
  try { p = componentPaths.mangaLocalPaths(root); } catch { p = null; }
  if (!python || !p) return { complete: false, vlComplete: false };
  let complete = false;
  let vlComplete = false;
  try { complete = isFile(python) && componentPaths.mangaLocalComplete(root) === true; } catch { complete = false; }
  try { vlComplete = complete && componentPaths.mangaOcrVlComplete(root) === true; } catch { vlComplete = false; }
  return { python, ...p, vlDir: vlComplete ? componentPaths.mangaOcrVlDir(root) : null, complete, vlComplete };
}

// 真的 worker 的命令列
function defaultWorkerCommand(setup, { reader }) {
  const args = ['-I', '-B', WORKER_SCRIPT, '--detector-dir', setup.detectorDir, '--ocr-dir', setup.ocrDir,
    '--lama-pt', setup.lamaPt, '--lama-ckpt', setup.lamaCkpt];
  if (setup.vlDir) args.push('--vl-dir', setup.vlDir);
  args.push('--reader', reader, '--device', 'auto');
  return { command: setup.python, args };
}

// ---------------------------------------------------------------------------
// host
// ---------------------------------------------------------------------------

// opts：root（元件根目錄）、testJson（測試模式的 JSON 路徑）、log、track（server 的 children）、killTree、env（額外環境變數）、
//   childMarker()、limits（只供測試覆寫）、spawn（只供測試）、resolve(opts)（只供測試：換掉 resolveSetup）、
//   workerCommand(setup, { reader })（只供測試：換成假 worker）
function createMangaLocalHost({
  root = null, testJson = null, log = defaultLog, track, killTree = claude.killTree, env, childMarker,
  limits = {}, spawn = nodeSpawn, resolve = resolveSetup, workerCommand = defaultWorkerCommand,
} = {}) {
  const L = { ...DEFAULT_LIMITS, ...limits };
  const queue = [];
  let running = null;        // 正在處理的那一件
  let cur = null;            // 目前的行程紀錄
  const alive = new Set();   // 還沒結束的行程（含收尾中的）
  let idleTimer = null;
  let closed = false;
  let rid = 0;
  let lastDevice = null;
  let lastReader = null;

  const info = (msg) => log.info(`[yakuru] ${ts()} 漫畫本機 task=image ${msg}`);
  const warn = (msg) => log.warn(`[yakuru] ${ts()} 漫畫本機 task=image ${msg}`);
  const setup = () => { try { return resolve({ root, testJson }); } catch { return { complete: false, vlComplete: false }; } };

  const available = () => setup().complete === true;
  let actualReader = null;   // 最近一次 hello 回的實際讀字器（stop 時清掉）
  const readerWanted = () => {
    const files = setup().vlComplete === true ? 'paddle' : 'manga-ocr';
    return files === 'paddle' && actualReader ? actualReader : files;
  };

  function clearIdle() { if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; } }
  function armIdle() {
    clearIdle();
    if (!cur || running || queue.length) return;
    idleTimer = setTimeout(() => {
      idleTimer = null;
      if (cur && !running && !queue.length) { info('event=worker-idle'); retire(cur, 'idle'); }
    }, L.idleMs);
    if (idleTimer.unref) idleTimer.unref();
  }

  function failPending(p, err) {
    for (const w of p.pending.values()) { clearTimeout(w.timer); w.reject(err); }
    p.pending.clear();
  }

  function kill(p, why) {
    if (p.killed) return;
    p.killed = true;
    p.killReason = why;
    clearTimeout(p.graceTimer);
    if (cur === p) cur = null;
    info(`event=worker-kill reason=${why}`);
    Promise.resolve().then(() => killTree(p.child, { log, spawnedAt: p.spawnedAt })).catch(() => {});
  }

  // 優雅收掉：送 shutdown、關 stdin，期限內沒結束就殺樹
  function retire(p, why) {
    if (p.retiring || p.killed) return;
    p.retiring = true;
    if (cur === p) cur = null;
    info(`event=worker-shutdown reason=${why}`);
    try {
      p.child.stdin.write(`${JSON.stringify({ rid: 0, cmd: 'shutdown' })}\n`);
      p.child.stdin.end();
    } catch { /* 已結束 */ }
    p.graceTimer = setTimeout(() => { if (!p.closed) kill(p, 'grace-timeout'); }, L.shutdownGraceMs);
    if (p.graceTimer.unref) p.graceTimer.unref();
  }

  async function waitExited(ms) {
    const end = Date.now() + ms;
    while (alive.size > 0 && Date.now() < end) await new Promise((r) => setTimeout(r, 25));
    return alive.size === 0;
  }

  // 送一個指令、等同 rid 的回覆（逾時＝殺行程）。回 worker 的物件（ok 與否由呼叫端看）
  function send(p, cmd, payload, timeoutMs) {
    return new Promise((resolveP, rejectP) => {
      if (p.closed || p.killed || p.retiring) { rejectP(Object.assign(renderError('IMAGE_RENDER_FAILED', 'crashed'), { crashed: true })); return; }
      rid += 1;
      const id = rid;
      const w = { resolve: resolveP, reject: rejectP, timer: null };
      w.timer = setTimeout(() => {
        if (!p.pending.has(id)) return;
        p.pending.delete(id);
        warn(`event=worker-timeout cmd=${cmd} afterMs=${timeoutMs}`);
        rejectP(renderError('IMAGE_RENDER_FAILED', cmd === 'hello' ? 'start-timeout' : 'timeout'));
        kill(p, 'timeout');
      }, timeoutMs);
      if (w.timer.unref) w.timer.unref();
      p.pending.set(id, w);
      try {
        p.child.stdin.write(`${JSON.stringify({ ...payload, rid: id, cmd })}\n`);
      } catch {
        p.pending.delete(id);
        clearTimeout(w.timer);
        rejectP(Object.assign(renderError('IMAGE_RENDER_FAILED', 'crashed'), { crashed: true }));
      }
    });
  }

  function onLine(p, line) {
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return;
    const w = Number.isInteger(msg.rid) ? p.pending.get(msg.rid) : undefined;
    if (!w) return;   // rid 對不上（或已逾時）：略過
    p.pending.delete(msg.rid);
    clearTimeout(w.timer);
    w.resolve(msg);
  }

  function spawnProc(s, reader) {
    let cmd;
    try { cmd = workerCommand(s, { reader }); } catch { cmd = null; }
    if (!cmd || typeof cmd.command !== 'string' || !cmd.command) throw renderError('IMAGE_RENDER_UNAVAILABLE', 'no-interpreter');
    const args = [...cmd.args];
    if (childMarker) {
      const marker = childMarker();
      if (!marker) { warn('event=worker-no-instance'); throw renderError('IMAGE_RENDER_UNAVAILABLE', 'no-instance'); }
      args.push(`--imt-instance=${marker}`);
    }
    let child;
    const spawnedAt = Date.now();
    try {
      child = spawn(cmd.command, args, {
        cwd: os.tmpdir(),
        env: claude.childEnv({
          ...(env || {}), HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1', HF_HUB_DISABLE_TELEMETRY: '1',
          PYTHONIOENCODING: 'utf-8', USE_HUB_KERNELS: 'NO',
        }),
        stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, shell: false, detached: process.platform !== 'win32',
      });
    } catch {
      throw renderError('IMAGE_RENDER_UNAVAILABLE', 'spawn');
    }
    const p = {
      child, spawnedAt, pending: new Map(), closed: false, killed: false, retiring: false, killReason: null,
      graceTimer: null, device: null, reader: null, ready: null, exitCode: null,
    };
    alive.add(p);
    if (track && child.pid) track.add(child);
    const decoder = new StringDecoder('utf8');
    let buf = '';
    child.stdout.on('data', (chunk) => {
      buf += decoder.write(chunk);
      const overflow = () => {
        buf = '';
        warn('event=worker-overflow');
        failPending(p, renderError('IMAGE_RENDER_FAILED', 'overflow'));
        kill(p, 'overflow');
      };
      let i;
      while ((i = buf.indexOf('\n')) !== -1) {
        // 協定只用 ASCII：字元數＝位元組數
        if (i > L.maxLineBytes) { overflow(); return; }
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (line) onLine(p, line);
      }
      if (buf.length > L.maxLineBytes) overflow();
    });
    child.stderr.on('data', () => { /* 讀掉丟棄 */ });
    child.stdin.on('error', () => { /* 行程提早結束時的 EPIPE */ });
    const onGone = (code) => {
      if (p.closed) return;
      p.closed = true;
      p.exitCode = code;
      clearTimeout(p.graceTimer);
      alive.delete(p);
      if (track) track.delete(child);
      if (cur === p) cur = null;
      const crashed = !p.retiring && !p.killed;
      if (crashed) warn(`event=worker-exit code=${code}`);
      else info(`event=worker-exit code=${code}${p.killReason ? ` reason=${p.killReason}` : ''}`);
      const err = p.killReason === 'stopped' || p.killReason === 'spawn'
        ? renderError('IMAGE_RENDER_UNAVAILABLE', p.killReason)
        : Object.assign(renderError('IMAGE_RENDER_FAILED', 'crashed'), { crashed: true });
      failPending(p, err);
    };
    // 啟動不了（直譯器不見了等）：不是崩潰，不重啟
    child.once('error', () => { if (!child.pid) { p.killReason = 'spawn'; onGone(null); } });
    child.once('close', (code) => onGone(code));
    info(`event=worker-spawn reader=${reader}`);
    return p;
  }

  // 確保有一個 hello 過的行程。回行程紀錄；失敗丟 renderError（crashed 的帶 crashed:true）
  // job：這次要送的那一件（等舊行程結束期間被取消或 host 關了 → 不再啟動新的，免得 close() 之後還留下 worker）
  async function ensureProc(job) {
    if (cur && !cur.closed && !cur.killed && !cur.retiring) {
      await cur.ready;
      return cur;
    }
    // 舊行程還在收尾：等它結束（不讓兩個 worker 同時佔顯存）
    if (alive.size > 0) await waitExited(L.exitWaitMs);
    if (closed) throw renderError('IMAGE_RENDER_UNAVAILABLE', 'closed');
    if (job && job.settled) throw renderError('CANCELLED', 'aborted');
    const s = setup();
    if (s.complete !== true) throw renderError('IMAGE_RENDER_UNAVAILABLE', 'not-installed');
    const reader = s.vlComplete === true ? 'paddle' : 'manga-ocr';
    const p = spawnProc(s, reader);
    cur = p;
    const t0 = Date.now();
    p.ready = (async () => {
      const res = await send(p, 'hello', {}, L.helloTimeoutMs);
      if (res.ok !== true) {
        const e = scriptFailure(res);
        warn(`event=worker-hello-failed code=${e.code}${e.reason ? ` reason=${e.reason}` : ''}`);
        kill(p, 'hello-failed');
        throw e;
      }
      p.device = DEVICES.has(res.device) ? res.device : 'cpu';
      p.reader = READERS.has(res.reader) ? res.reader : null;
      lastDevice = p.device;
      lastReader = p.reader;
      actualReader = p.reader;
      info(`event=worker-ready device=${p.device} reader=${p.reader} wanted=${reader} loadMs=${Date.now() - t0}`);
      return p;
    })();
    p.ready.catch(() => {});
    await p.ready;
    return p;
  }

  function settle(job, fn, v) {
    if (job.settled) return;
    job.settled = true;
    if (job.signal && job.onAbort) job.signal.removeEventListener('abort', job.onAbort);
    fn(v);
  }

  // 這件做完（worker 已回覆、或行程已收掉）：先放掉「正在處理」再結算，呼叫端拿到結果時 inUse()／status() 已經是新的狀態
  function release(job) {
    if (running !== job) return;
    running = null;
    armIdle();
    pump();
  }

  async function runJob(job) {
    for (let attempt = 0; ; attempt += 1) {
      if (job.settled) return;
      try {
        if (typeof job.blocked === 'function' && job.blocked()) throw renderError('COMPONENT_MAINTENANCE', 'maintenance');
        const p = await ensureProc(job);
        if (job.settled) return;   // 啟動期間取消了：不送（worker 留著給下一件）
        const t0 = Date.now();
        const res = await send(p, job.cmd, job.payload, p.device === 'cpu' ? L.cpuCommandTimeoutMs : L.commandTimeoutMs);
        if (job.settled) {
          info(`event=worker-result-dropped cmd=${job.cmd} ms=${Date.now() - t0}`);
          return;
        }
        release(job);
        if (res.ok !== true) { settle(job, job.reject, scriptFailure(res)); return; }
        settle(job, job.resolve, res);
        return;
      } catch (e) {
        if (e && e.crashed && attempt === 0 && !job.settled && !closed) {
          warn(`event=worker-restart cmd=${job.cmd}`);
          continue;
        }
        release(job);
        settle(job, job.reject, e && e.code ? e : renderError('IMAGE_RENDER_FAILED', 'host'));
        return;
      }
    }
  }

  function pump() {
    if (running || !queue.length) return;
    const job = queue.shift();
    if (job.settled) { pump(); return; }
    running = job;
    clearIdle();
    runJob(job).catch(() => {}).finally(() => release(job));
  }

  // 送一件（cmd＝'analyze'｜'render'）。opts：signal（取消）、blocked()（維護鎖：回 true＝不啟動、丟 COMPONENT_MAINTENANCE）
  function request(cmd, payload, { signal, blocked } = {}) {
    if (signal && signal.aborted) return Promise.reject(renderError('CANCELLED', 'aborted'));
    if (typeof blocked === 'function' && blocked()) return Promise.reject(renderError('COMPONENT_MAINTENANCE', 'maintenance'));
    if (closed) return Promise.reject(renderError('IMAGE_RENDER_UNAVAILABLE', 'closed'));
    if (!available()) return Promise.reject(renderError('IMAGE_RENDER_UNAVAILABLE', 'not-installed'));
    return new Promise((resolveP, rejectP) => {
      const job = { cmd, payload, resolve: resolveP, reject: rejectP, settled: false, signal, blocked, onAbort: null };
      if (signal) {
        job.onAbort = () => {
          const i = queue.indexOf(job);
          if (i !== -1) queue.splice(i, 1);
          settle(job, rejectP, renderError('CANCELLED', 'aborted'));
        };
        signal.addEventListener('abort', job.onAbort, { once: true });
      }
      queue.push(job);
      clearIdle();
      pump();
    });
  }

  async function stop(why = 'stop') {
    clearIdle();
    actualReader = null;
    for (const job of queue.splice(0)) settle(job, job.reject, renderError('IMAGE_RENDER_UNAVAILABLE', 'stopped'));
    for (const p of alive) {
      if (!p.retiring && !p.killed) {
        p.killReason = 'stopped';
        failPending(p, renderError('IMAGE_RENDER_UNAVAILABLE', 'stopped'));
        retire(p, why);
      }
    }
    cur = null;
    const done = await waitExited(L.shutdownGraceMs + L.exitWaitMs);
    return done;
  }

  async function close() {
    if (closed) return;
    closed = true;
    await stop('shutdown');
  }

  function status() {
    const state = cur ? (cur.device ? 'ready' : 'starting') : (alive.size ? 'stopping' : 'stopped');
    return { state, device: cur ? cur.device : lastDevice, reader: cur ? cur.reader : lastReader, busy: Boolean(running), queued: queue.length };
  }

  return {
    available,
    readerWanted,
    analyze: (payload, opts) => request('analyze', payload, opts),
    render: (payload, opts) => request('render', payload, opts),
    inUse: () => Boolean(running) || queue.length > 0,
    aliveCount: () => alive.size,
    status,
    stop,
    close,
  };
}

module.exports = {
  WORKER_SCRIPT,
  DEFAULT_LIMITS,
  readTestJson,
  resolveSetup,
  defaultWorkerCommand,
  createMangaLocalHost,
};
