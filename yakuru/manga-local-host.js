'use strict';
/*
 漫畫本機翻譯的常駐 Python worker 的生命週期與指令排隊（plans/yakuru-manga-local.md 第 1、5 節）。協定見 render/manga_local_worker.py 檔頭；
 回來的內容由 image-local.js 驗證。計畫沒寫到的規則：
 - 環境帶 USE_HUB_KERNELS=NO（docs/knowledge/pitfalls/local-model-runtime.md）。childMarker() 回空值＝不啟動。
 - 元件不齊 → MANGA_LOCAL_NOT_INSTALLED／not-installed（選 Google／PLaMo 時照這個碼回給使用者；選 Claude 時 image-local.js 退回一段式）。
 - hello 回 ok:false（缺套件、模型載不起來）→ 這一件 IMAGE_RENDER_UNAVAILABLE、行程收掉，下一件再試。
 - 崩潰：同一件最多重啟一次再送一次，第二次還是崩潰 → IMAGE_RENDER_FAILED／crashed。直譯器啟動不了不算崩潰、不重啟。
 - 逾時、單行超過 maxLineBytes → 只殺自己開的那棵行程（claude.killTree），這件 IMAGE_RENDER_FAILED／timeout｜overflow。
   協定只用 ASCII，所以拿字元數當位元組數比。
 - 期限：長圖（高過一般圖的上限 4096）用顯示卡時，analyze 照像素放寬，render 讓出多的部分；兩步合計不超過 longTotalMs，
   剩下的 15 秒給翻譯（腳本照預設設定等 150 秒，從送出算起）。這是單張、沒排隊時的算法：前面排著別張、worker 要先載模型、
   或設定頁把圖片時限調短的，仍可能是腳本先放棄。CPU 一律用 cpuCommandTimeoutMs。
   數字的來源見 plans/yakuru-webtoon.md。
 - needs（analyze 的選項，{ reader, device }）：真正要送出時，worker 的讀字器或裝置不是這個 → IMAGE_RENDER_FAILED／wrong-worker、不送。
   worker 還沒啟動時不知道會用哪一種，所以要等 hello 之後才看（plans/yakuru-webtoon-join.md〈設計二〉）。
 - 取消已送出的件：呼叫端立刻收到 CANCELLED，worker 不殺，回覆丟掉後才處理下一件。
 - 啟動新行程前先等舊行程結束（最多 exitWaitMs），不讓兩個 worker 同時佔顯存；等的期間被取消或 close() 了就不再啟動。
 - stop(why)：排隊的件以 IMAGE_RENDER_UNAVAILABLE／stopped 結束，之後的請求可以重新啟動；close() 之後不再接受請求（closed）。
 - readerWanted() 給快取鍵用：先看 PaddleOCR-VL 元件齊不齊；worker 回報過實際用的讀字器（顯存不夠時自己退 manga-ocr）就改用那個，
   否則這種電腦每次都對不上、永遠不寫快取。stop()（元件維護）後忘掉。
 - 測試模式的 JSON（IMT_TEST_MANGA_LOCAL_JSON）整組取代元件根目錄推出來的路徑。
 - log 只印事件、裝置、讀字器、毫秒數、結束碼與原因標記；stderr 讀掉丟棄。
 */

const { spawn: nodeSpawn } = require('node:child_process');
const { StringDecoder } = require('node:string_decoder');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const claude = require('./claude');
const componentPaths = require('./component-paths');
const { renderError, scriptFailure, MAX_RENDER_SIDE } = require('./image-render');

const WORKER_SCRIPT = path.join(__dirname, 'render', 'manga_local_worker.py');
const DEFAULT_LIMITS = Object.freeze({
  helloTimeoutMs: 180000,
  commandTimeoutMs: 60000,
  cpuCommandTimeoutMs: 180000,
  longMsPerMegapixel: 10000,
  longAnalyzeMaxMs: 90000,
  longTotalMs: 135000,
  idleMs: 5 * 60 * 1000,
  shutdownGraceMs: 5000,
  maxLineBytes: 32 * 1024 * 1024,
  exitWaitMs: 10000,
});
const READERS = new Set(['manga-ocr', 'paddle']);
const DEVICES = new Set(['cuda', 'cpu']);

function cudaTimeoutMs(cmd, { width, height } = {}, L = DEFAULT_LIMITS) {
  if (!(height > MAX_RENDER_SIDE)) return L.commandTimeoutMs;
  const scaled = Math.round((width * height * L.longMsPerMegapixel) / 1e6);
  const analyze = Math.max(L.commandTimeoutMs, Math.min(L.longAnalyzeMaxMs, scaled));
  return cmd === 'analyze' ? analyze : Math.min(L.commandTimeoutMs, L.longTotalMs - analyze);
}

const ts = () => new Date().toISOString();
const defaultLog = { info: (...a) => console.log(...a), warn: (...a) => console.warn(...a) };
const isFile = (p) => { try { return typeof p === 'string' && p !== '' && fs.statSync(p).isFile(); } catch { return false; } };
const isDir = (p) => { try { return typeof p === 'string' && p !== '' && fs.statSync(p).isDirectory(); } catch { return false; } };

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function interpreterOf(root) {
  return typeof root === 'string' && root ? path.join(path.resolve(root), 'whisper-venv', 'Scripts', 'python.exe') : null;
}

function readTestJson(file) {
  if (typeof file !== 'string' || !file) return null;
  let v;
  try { v = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const need = ['python', 'detectorDir', 'ocrDir', 'lamaCkpt'];
  if (!need.every((k) => typeof v[k] === 'string' && v[k] !== '')) return null;
  if (v.vlDir !== undefined && v.vlDir !== null && typeof v.vlDir !== 'string') return null;
  return { python: v.python, detectorDir: v.detectorDir, ocrDir: v.ocrDir, lamaCkpt: v.lamaCkpt, vlDir: v.vlDir || null };
}

function resolveSetup({ root, testJson } = {}) {
  if (testJson) {
    const t = readTestJson(testJson);
    if (!t) return { complete: false, vlComplete: false };
    const complete = isFile(t.python) && isDir(t.detectorDir) && isDir(t.ocrDir) && isFile(t.lamaCkpt);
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

function defaultWorkerCommand(setup, { reader }) {
  const args = ['-I', '-B', WORKER_SCRIPT, '--detector-dir', setup.detectorDir, '--ocr-dir', setup.ocrDir,
    '--lama-ckpt', setup.lamaCkpt];
  if (setup.vlDir) args.push('--vl-dir', setup.vlDir);
  args.push('--reader', reader, '--device', 'auto');
  return { command: setup.python, args };
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function createMangaLocalHost({
  root = null, testJson = null, log = defaultLog, track, killTree = claude.killTree, env, childMarker,
  limits = {}, spawn = nodeSpawn, resolve = resolveSetup, workerCommand = defaultWorkerCommand,
} = {}) {
  const L = { ...DEFAULT_LIMITS, ...limits };
  const queue = [];
  let running = null;
  let cur = null;
  const alive = new Set();
  let idleTimer = null;
  let closed = false;
  let rid = 0;
  let lastDevice = null;
  let lastReader = null;

  const info = (msg) => log.info(`[yakuru] ${ts()} 漫畫本機 task=image ${msg}`);
  const warn = (msg) => log.warn(`[yakuru] ${ts()} 漫畫本機 task=image ${msg}`);
  const setup = () => { try { return resolve({ root, testJson }); } catch { return { complete: false, vlComplete: false }; } };

  const available = () => setup().complete === true;
  let actualReader = null;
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

  function retire(p, why) {
    if (p.retiring || p.killed) return;
    p.retiring = true;
    if (cur === p) cur = null;
    info(`event=worker-shutdown reason=${why}`);
    try {
      p.child.stdin.write(`${JSON.stringify({ rid: 0, cmd: 'shutdown' })}\n`);
      p.child.stdin.end();
    } catch { }
    p.graceTimer = setTimeout(() => { if (!p.closed) kill(p, 'grace-timeout'); }, L.shutdownGraceMs);
    if (p.graceTimer.unref) p.graceTimer.unref();
  }

  async function waitExited(ms) {
    const end = Date.now() + ms;
    while (alive.size > 0 && Date.now() < end) await new Promise((r) => setTimeout(r, 25));
    return alive.size === 0;
  }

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
    if (!w) return;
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
        if (i > L.maxLineBytes) { overflow(); return; }
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (line) onLine(p, line);
      }
      if (buf.length > L.maxLineBytes) overflow();
    });
    child.stderr.on('data', () => { });
    child.stdin.on('error', () => { });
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
    child.once('error', () => { if (!child.pid) { p.killReason = 'spawn'; onGone(null); } });
    child.once('close', (code) => onGone(code));
    info(`event=worker-spawn reader=${reader}`);
    return p;
  }

  async function ensureProc(job) {
    if (cur && !cur.closed && !cur.killed && !cur.retiring) {
      await cur.ready;
      return cur;
    }
    if (alive.size > 0) await waitExited(L.exitWaitMs);
    if (closed) throw renderError('IMAGE_RENDER_UNAVAILABLE', 'closed');
    if (job && job.settled) throw renderError('CANCELLED', 'aborted');
    const s = setup();
    if (s.complete !== true) throw renderError('MANGA_LOCAL_NOT_INSTALLED', 'not-installed');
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
        if (job.settled) return;
        if (job.needs && (p.reader !== job.needs.reader || p.device !== job.needs.device)) throw renderError('IMAGE_RENDER_FAILED', 'wrong-worker');
        const t0 = Date.now();
        const res = await send(p, job.cmd, job.payload, p.device === 'cpu' ? L.cpuCommandTimeoutMs : cudaTimeoutMs(job.cmd, job.payload, L));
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

  function request(cmd, payload, { signal, blocked, needs } = {}) {
    if (signal && signal.aborted) return Promise.reject(renderError('CANCELLED', 'aborted'));
    if (typeof blocked === 'function' && blocked()) return Promise.reject(renderError('COMPONENT_MAINTENANCE', 'maintenance'));
    if (closed) return Promise.reject(renderError('IMAGE_RENDER_UNAVAILABLE', 'closed'));
    if (!available()) return Promise.reject(renderError('MANGA_LOCAL_NOT_INSTALLED', 'not-installed'));
    return new Promise((resolveP, rejectP) => {
      const job = { cmd, payload, resolve: resolveP, reject: rejectP, settled: false, signal, blocked, needs, onAbort: null };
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
    joinAnalyze: (payload, opts) => request('join-analyze', payload, opts),
    joinRender: (payload, opts) => request('join-render', payload, opts),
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
  cudaTimeoutMs,
  readTestJson,
  resolveSetup,
  defaultWorkerCommand,
  createMangaLocalHost,
};
