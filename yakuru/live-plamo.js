'use strict';
//
// 生命週期（plans/imt-lite-live-fast.md 修訂 2、6）：
//
// 共用推論層（plans/imt-lite-plamo-all.md 修訂 3、4）：所有功能共用這一個行程，一次只跑一個 /completion。
//
// - 譯文檢查（plans/imt-lite-plamo-quality.md；plamo-check.js 的 checkTranslation，所有呼叫端共用，在 inferOn 裡做）：殘留原文語言、
// - 上下文照舊取最近 contextSize 句（plans/imt-lite-plamo-quality.md 第 3 樣「拿掉照抄與近似重複的舊句」用真模型比較過：
// - 暫定字幕（plans/imt-lite-live-interim.md 包 3）：translateInterim() 翻還沒講完的那句。同是直播的優先權，但定稿的 lane 是
// - 暫定沿用（plans/imt-lite-plamo-quality.md 第 2 樣）：定稿的原文和最後一次翻成功的暫定逐字相同，而且目標語言、上下文版本
//

const { spawn } = require('node:child_process');
const { EventEmitter } = require('node:events');
const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const claude = require('./claude');
const { FILLERS, isFillerOnly, checkTranslation } = require('./plamo-check');

const MODEL_FILE = 'plamo-3-translate-2b-Q4_K_M.gguf';
const PLAMO_MODEL_FILES = Object.freeze({ '2b': MODEL_FILE, '8b': 'plamo-3-translate-8b-Q4_K_M.gguf', '31b': 'plamo-3-translate-31b-Q4_K_M.gguf' });
const WORK_DIR = path.join(os.tmpdir(), 'yakuru-plamo-cwd');
const PLAMO_TARGETS = Object.freeze({ 'zh-TW': 'zh-hant', 'zh-CN': 'zh-hans', en: 'en', ja: 'ja', ko: 'ko' });
const STOP = Object.freeze(['<|plamo:tag|>', '<|plamo:bos|>']);

const BUILTIN_GLOSSARY = Object.freeze([
  { source: 'スパチャ', 'zh-TW': 'SC', 'zh-CN': 'SC' },
  { source: '赤スパ', 'zh-TW': '紅色SC', 'zh-CN': '红色SC' },
  { source: '初見さん', 'zh-TW': '初見觀眾', 'zh-CN': '初见观众' },
  { source: '推し', 'zh-TW': '推', 'zh-CN': '推' },
  { source: '無理ゲー', 'zh-TW': '根本過不了的遊戲', 'zh-CN': '根本过不了的游戏' },
  { source: '歌枠', 'zh-TW': '歌回', 'zh-CN': '歌回' },
  { source: '草', 'zh-TW': '笑死', 'zh-CN': '笑死' },
  { source: 'boss', 'zh-TW': '頭目', 'zh-CN': '头目' },
  { source: 'broken', 'zh-TW': '超OP', 'zh-CN': '超OP' },
  { source: 'cheating', 'zh-TW': '開掛', 'zh-CN': '开挂' },
  { source: 'sub', 'zh-TW': '訂閱', 'zh-CN': '订阅' },
]);

const DEFAULT_LIMITS = Object.freeze({
  loadTimeoutMs: 30000,
  healthIntervalMs: 100,
  healthRequestMs: 1000,
  requestTimeoutMs: 8000,
  nPredict: 256,
  contextSize: 2,
  maxContextChars: 400,
  maxSrcChars: 1000,
  maxGlossaryHits: 24,
  maxResponseBytes: 1024 * 1024,
  closeWaitMs: 5000,
  // 共用推論層（plans/imt-lite-plamo-all.md 修訂 3）：直播以外的請求（lane）同時最多這麼多個，超過回 QUEUE_FULL；
  maxLanes: 64,
  starveEvery: 4,
});

const PRIORITY = Object.freeze({ live: 0, selection: 1, input: 1, subtitles: 2, webpage: 3 });
const INTERIM_TIMEOUT_MS = 2000;
const INTERIM_N_PREDICT = 128;

const ERROR_MESSAGES = Object.freeze({
  PLAMO_MISSING: '找不到本機翻譯模型或 llama-server',
  PLAMO_LOAD_FAILED: '本機翻譯模型載入失敗',
  PLAMO_CRASHED: '本機翻譯模型意外結束',
  PLAMO_NOT_READY: '本機翻譯模型還沒就緒',
  PLAMO_LANG_UNSUPPORTED: '快速模式不支援這個目標語言',
  PLAMO_TIMEOUT: '本機翻譯超過時限',
  PLAMO_EMPTY: '本機翻譯沒有輸出',
  PLAMO_TRUNCATED: '本機翻譯輸出被截斷',
  PLAMO_HTTP_ERROR: '本機翻譯請求失敗',
  CANCELLED: '這句翻譯已取消',
  PLAMO_SWITCHING: '本機翻譯模型正在切換大小',
  SHUTTING_DOWN: '伺服器正在關閉',
  QUEUE_FULL: '本機翻譯排隊中的請求太多了',
  TIMEOUT: '本機翻譯整個請求超過時限',
  PLAMO_INVALID: '本機翻譯沒有翻成目標語言',
});

class PlamoError extends Error {
  constructor(code) {
    super(ERROR_MESSAGES[code] || ERROR_MESSAGES.PLAMO_HTTP_ERROR);
    this.name = 'PlamoError';
    this.code = Object.prototype.hasOwnProperty.call(ERROR_MESSAGES, code) ? code : 'PLAMO_HTTP_ERROR';
  }
}

const ts = () => new Date().toISOString();
const defaultLog = { info: (...a) => console.log(...a), warn: (...a) => console.warn(...a) };
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const { sameLanguage } = require('./google-text');
const clean = (s) => String(s).replace(/<\|/g, '< |');

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function plamoRoot({ env = process.env, platform = process.platform } = {}) {
  if (platform === 'win32') return path.win32.join(env.LOCALAPPDATA || '', 'Yakuru', 'plamo');
  return path.posix.join(env.HOME || '', '.local', 'share', 'yakuru', 'plamo');
}

const PATH_BASE = __dirname;
function resolvePlamoPaths(cfg, opts = {}) {
  const lv = cfg && cfg.live ? cfg.live : {};
  const platform = opts.platform || process.platform;
  const p = platform === 'win32' ? path.win32 : path.posix;
  const custom = (k) => {
    const v = typeof lv[k] === 'string' ? lv[k].trim() : '';
    return v ? p.resolve(PATH_BASE, v) : '';
  };
  const root = plamoRoot(opts);
  return {
    serverPath: custom('plamoServerPath') || p.join(root, 'llama', platform === 'win32' ? 'llama-server.exe' : 'llama-server'),
    modelPath: custom('plamoModelPath') || p.join(root, 'models', PLAMO_MODEL_FILES[plamoSizeOf(cfg)]),
  };
}

function plamoSizeOf(cfg) {
  const s = cfg && cfg.plamo && typeof cfg.plamo.size === 'string' ? cfg.plamo.size : '';
  return Object.prototype.hasOwnProperty.call(PLAMO_MODEL_FILES, s) ? s : '2b';
}

function plamoModelTag(cfg, opts = {}) {
  const platform = opts.platform || process.platform;
  const p = platform === 'win32' ? path.win32 : path.posix;
  const norm = (f) => { const r = p.normalize(p.resolve(f)); return platform === 'win32' ? r.toLowerCase() : r; };
  const mp = norm(resolvePlamoPaths(cfg, opts).modelPath);
  const models = p.join(plamoRoot(opts), 'models');
  for (const file of Object.values(PLAMO_MODEL_FILES)) {
    if (mp === norm(p.join(models, file))) return file === MODEL_FILE ? null : file.toLowerCase();
  }
  return `path:${mp}`;
}

const isFile = (f) => { try { return fs.statSync(f).isFile(); } catch { return false; } };

function plamoAvailability(cfg, opts = {}) {
  const { serverPath, modelPath } = resolvePlamoPaths(cfg, opts);
  const p = (opts.platform || process.platform) === 'win32' ? path.win32 : path.posix;
  const models = p.join(plamoRoot(opts), 'models');
  const sizes = {};
  for (const [size, file] of Object.entries(PLAMO_MODEL_FILES)) sizes[size] = isFile(p.join(models, file));
  return { serverPath, modelPath, serverFound: isFile(serverPath), modelFound: isFile(modelPath), sizes };
}

const PLAMO_MAX_PARALLEL = 4;
const SLOT_CTX = 4096;
function plamoParallelOf(cfg) {
  const n = cfg && cfg.plamo ? cfg.plamo.parallel : undefined;
  return Number.isInteger(n) && n >= 1 && n <= PLAMO_MAX_PARALLEL ? n : 1;
}

function defaultServerCommand(cfg, port, opts = {}) {
  const { serverPath, modelPath } = resolvePlamoPaths(cfg);
  const np = Number.isInteger(opts.np) && opts.np >= 1 && opts.np <= PLAMO_MAX_PARALLEL ? opts.np : plamoParallelOf(cfg);
  return {
    command: serverPath,
    args: ['-m', modelPath, '-ngl', '99', '-c', String(SLOT_CTX * np), '-np', String(np), '--host', '127.0.0.1', '--port', String(port), '--no-webui'],
    checkExists: [serverPath, modelPath],
    np,
  };
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function buildPlamoPrompt({ text, lang, history = [], glossary = [] }) {
  let p = '<|plamo:tag|>dataset<|plamo:msg|>translation';
  for (const h of history) {
    p += `<|plamo:tag|>input<|plamo:msg|>${clean(h.src)}`;
    p += `<|plamo:tag|>output<|plamo:key|>lang<|plamo:val|>${lang}<|plamo:msg|>${clean(h.dst)}`;
  }
  if (glossary.length) {
    p += '<|plamo:tag|>glossary';
    for (const g of glossary) p += `<|plamo:index|>${clean(g.source)}<|plamo:item|>${clean(g.target)}`;
  }
  p += `<|plamo:tag|>input<|plamo:msg|>${clean(text)}`;
  p += `<|plamo:tag|>output<|plamo:key|>lang<|plamo:val|>${lang}<|plamo:msg|>`;
  return p;
}

const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isLatin = (s) => /^[\x20-\x7e]+$/.test(s);

function occurrences(text, source) {
  const out = [];
  if (isLatin(source)) {
    const re = new RegExp(`(^|[^A-Za-z])(${reEsc(source)}s?)(?![A-Za-z])`, 'gi');
    let m;
    while ((m = re.exec(text)) !== null) {
      const start = m.index + m[1].length;
      out.push({ start, end: start + m[2].length });
      if (re.lastIndex === m.index) re.lastIndex += 1;
    }
    return out;
  }
  const single = [...source].length === 1;
  let i = text.indexOf(source);
  while (i !== -1) {
    const end = i + source.length;
    const before = text.slice(0, i);
    const after = text.slice(end);
    const standalone = !/\p{Script=Han}$/u.test(before) && !/^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(after);
    if (!single || standalone) out.push({ start: i, end });
    i = text.indexOf(source, i + 1);
  }
  return out;
}

function matchGlossary(text, { targetLang, user = [], max = DEFAULT_LIMITS.maxGlossaryHits, builtin = true } = {}) {
  const src = String(text || '');
  const seen = new Set();
  const entries = [];
  for (const e of Array.isArray(user) ? user : []) {
    if (!isPlainObject(e) || typeof e.source !== 'string' || typeof e.target !== 'string' || !e.source || !e.target) continue;
    const k = e.source.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    entries.push({ source: e.source, target: e.target });
  }
  for (const b of builtin ? BUILTIN_GLOSSARY : []) {
    const target = b[targetLang];
    if (!target || seen.has(b.source.toLowerCase())) continue;
    seen.add(b.source.toLowerCase());
    entries.push({ source: b.source, target });
  }
  entries.sort((a, b) => b.source.length - a.source.length);
  const covered = new Array(src.length).fill(false);
  const hits = [];
  for (const e of entries) {
    const free = occurrences(src, e.source).filter((o) => !covered.slice(o.start, o.end).some(Boolean));
    if (!free.length) continue;
    for (const o of free) covered.fill(true, o.start, o.end);
    hits.push({ ...e, at: free[0].start });
  }
  return hits.sort((a, b) => a.at - b.at).slice(0, max).map(({ source, target }) => ({ source, target }));
}

const completionBody = (prompt, nPredict) => ({ prompt, temperature: 0, n_predict: nPredict, stop: STOP, cache_prompt: true });

function parseCompletion(r) {
  if (!r || r.status !== 200 || !isPlainObject(r.json)) return { ok: false, code: 'PLAMO_HTTP_ERROR' };
  let dst = typeof r.json.content === 'string' ? r.json.content : '';
  for (const s of STOP) { const i = dst.indexOf(s); if (i >= 0) dst = dst.slice(0, i); }
  dst = dst.trim();
  if (r.json.stop_type === 'limit') return { ok: false, code: 'PLAMO_TRUNCATED' };
  if (!dst) return { ok: false, code: 'PLAMO_EMPTY' };
  return { ok: true, dst };
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function requestJson({ port, method, pathname, body, timeoutMs, signal, maxBytes = DEFAULT_LIMITS.maxResponseBytes }) {
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (fn, v) => { if (done) return; done = true; clearTimeout(timer); if (signal) signal.removeEventListener('abort', onAbort); fn(v); };
    const payload = body === undefined ? null : Buffer.from(JSON.stringify(body), 'utf8');
    const req = http.request({
      host: '127.0.0.1', port, method, path: pathname, agent: false,
      headers: payload ? { 'Content-Type': 'application/json', 'Content-Length': payload.length } : {},
    }, (res) => {
      const chunks = [];
      let size = 0;
      res.on('data', (c) => {
        size += c.length;
        if (size > maxBytes) { req.destroy(); finish(reject, Object.assign(new Error('too large'), { code: 'HTTP' })); return; }
        chunks.push(c);
      });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { json = null; }
        finish(resolve, { status: res.statusCode, json });
      });
      res.on('error', () => finish(reject, Object.assign(new Error('http'), { code: 'HTTP' })));
    });
    const onAbort = () => { req.destroy(); finish(reject, Object.assign(new Error('aborted'), { code: 'ABORTED' })); };
    const timer = setTimeout(() => { req.destroy(); finish(reject, Object.assign(new Error('timeout'), { code: 'TIMEOUT' })); }, timeoutMs);
    if (timer.unref) timer.unref();
    if (signal) { if (signal.aborted) { onAbort(); return; } signal.addEventListener('abort', onAbort, { once: true }); }
    req.on('error', () => finish(reject, Object.assign(new Error('http'), { code: 'HTTP' })));
    if (payload) req.write(payload);
    req.end();
  });
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function createPlamoManager({
  getConfig, log = defaultLog, env, track, killTree = claude.killTree,
  serverCommand = defaultServerCommand, availability = plamoAvailability, limits = {}, childMarker, maintenance,
} = {}) {
  const L = { ...DEFAULT_LIMITS, ...limits };
  const events = new EventEmitter();
  events.setMaxListeners(50);
  let st = { state: 'stopped', errorCode: null, loadMs: null, restarts: 0 };
  let cur = null;
  const alive = new Set();
  let pendingStart = false;
  let pendingAttempt = 0;
  let gen = 0;
  let starting = null;
  let startingModel = null;
  let startingWant = null;
  let recent = [];
  let ctxGen = 0;
  let lastInterim = null;
  let chain = Promise.resolve();
  const inflight = new Set();
  let liveHeld = false;
  let closed = false;
  let spawns = 0;
  const lanes = new Set();
  const waiting = [];
  let attemptSeq = 0;
  let laneSeq = 0;
  let streak = 0;
  let liveCtl = new AbortController();

  const info = (msg) => log.info(`[yakuru] ${ts()} 直播字幕 task=live ${msg}`);
  const warn = (msg) => log.warn(`[yakuru] ${ts()} 直播字幕 task=live ${msg}`);

  function setState(patch) {
    const before = JSON.stringify(st);
    st = { ...st, ...patch };
    if (patch.noInstance !== true && ('state' in patch || 'errorCode' in patch)) delete st.noInstance;
    if (JSON.stringify(st) !== before) events.emit('state', getStatus());
  }
  function getStatus() { return { ...st }; }

  function abortInflight() {
    for (const x of [...inflight]) { try { x.abort.abort(); } catch { } }
  }

  const capacity = () => (cur && cur.ready && Number.isInteger(cur.cap) && cur.cap >= 1 ? cur.cap : 1);
  function nonLiveRoom() {
    const cap = capacity();
    let busy = 0;
    for (const x of inflight) if (x.lane.caller !== 'live') busy += 1;
    return cap - (liveHeld && cap >= 2 ? 1 : 0) - busy;
  }

  function killProc(p, why) {
    if (p.killed) return;
    p.killed = true;
    p.killWhy = why;
    clearTimeout(p.loadTimer);
    clearTimeout(p.healthTimer);
    if (cur === p) cur = null;
    info(`event=plamo-kill reason=${why}`);
    Promise.resolve()
      .then(() => killTree(p.child, { log, spawnedAt: p.spawnedAt }))
      .catch(() => { });
  }

  function fail(code) {
    setState({ state: 'error', errorCode: code, loadMs: null });
  }

  function markReady(p) {
    p.ready = true;
    clearTimeout(p.loadTimer);
    const loadMs = Date.now() - p.spawnedAt;
    info(`event=plamo-ready loadMs=${loadMs} np=${p.np} capacity=${p.cap}`);
    setState({ state: 'ready', errorCode: null, loadMs });
  }

  function checkProps(p, tries = 0) {
    const done = (cap, why) => {
      if (p !== cur || p.killed || p.ready) return;
      p.cap = cap;
      if (why) warn(`event=plamo-props-mismatch np=${p.np} ${why} capacity=1`);
      markReady(p);
    };
    const unreadable = (why) => {
      if (p !== cur || p.killed || p.ready) return;
      if (tries >= 1) { done(1, why); return; }
      p.healthTimer = setTimeout(() => checkProps(p, tries + 1), L.healthIntervalMs);
    };
    requestJson({ port: p.port, method: 'GET', pathname: '/props', timeoutMs: L.healthRequestMs }).then(
      (r) => {
        const j = r.status === 200 && isPlainObject(r.json) ? r.json : null;
        const slots = j ? j.total_slots : undefined;
        const ctx = j && isPlainObject(j.default_generation_settings) ? j.default_generation_settings.n_ctx : undefined;
        if (!j) unreadable(`status=${r.status}`);
        else if (slots !== p.np || !Number.isFinite(ctx) || ctx < SLOT_CTX) done(1, `slots=${slots} ctx=${ctx}`);
        else done(p.np, '');
      },
      () => unreadable('status=unreachable'),
    );
  }

  function pollHealth(p) {
    if (p !== cur || p.killed || p.ready) return;
    requestJson({ port: p.port, method: 'GET', pathname: '/health', timeoutMs: L.healthRequestMs }).then(
      (r) => {
        if (p !== cur || p.killed || p.ready) return;
        if (r.status === 200) {
          if (p.np > 1) checkProps(p); else markReady(p);
          return;
        }
        p.healthTimer = setTimeout(() => pollHealth(p), L.healthIntervalMs);
      },
      () => {
        if (p !== cur || p.killed || p.ready) return;
        p.healthTimer = setTimeout(() => pollHealth(p), L.healthIntervalMs);
      },
    );
  }

  const locked = () => typeof maintenance === 'function' && maintenance() === true;
  async function spawnProc(attempt = 0) {
    if (closed) return;
    if (locked()) { warn('event=plamo-maintenance'); fail('COMPONENT_MAINTENANCE'); return; }
    const myGen = gen;
    const cfg = getConfig();
    const avail = availability(cfg);
    if (!avail.serverFound || !avail.modelFound) {
      warn(`event=plamo-missing server=${avail.serverFound} model=${avail.modelFound}`);
      fail('PLAMO_MISSING');
      return;
    }
    setState({ state: 'loading', errorCode: null, loadMs: null });
    starting = myGen;
    const modelPath = typeof avail.modelPath === 'string' && avail.modelPath ? avail.modelPath : null;
    startingModel = modelPath;
    const want = plamoParallelOf(cfg);
    startingWant = want;
    const cmdOpts = attempt > 0 && want > 1 ? { np: 1 } : {};
    let port;
    try { port = await freePort(); } catch { port = 0; }
    starting = null;
    if (closed || myGen !== gen) { drainPending(); return; }
    if (!port) { fail('PLAMO_LOAD_FAILED'); return; }
    let cmd;
    try { cmd = serverCommand(cfg, port, cmdOpts); } catch { cmd = null; }
    if (!cmd || typeof cmd.command !== 'string' || !cmd.command
      || (Array.isArray(cmd.checkExists) && cmd.checkExists.some((f) => !isFile(f)))) {
      fail('PLAMO_MISSING');
      return;
    }
    if (childMarker) {
      const marker = childMarker();
      if (!marker) { warn('event=plamo-no-instance'); setState({ state: 'error', errorCode: 'PLAMO_LOAD_FAILED', loadMs: null, noInstance: true }); return; }
      cmd = { ...cmd, args: [...(cmd.args || []), '--alias', marker] };
    }
    if (locked()) { warn('event=plamo-maintenance'); fail('COMPONENT_MAINTENANCE'); return; }
    let child;
    const spawnedAt = Date.now();
    try {
      fs.mkdirSync(WORK_DIR, { recursive: true });
      child = spawn(cmd.command, cmd.args || [], {
        cwd: WORK_DIR,
        env: claude.childEnv({ ...(env || {}) }),
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        detached: process.platform !== 'win32',
        shell: false,
      });
    } catch {
      fail('PLAMO_LOAD_FAILED');
      return;
    }
    spawns += 1;
    const np = Number.isInteger(cmd.np) && cmd.np >= 1 && cmd.np <= PLAMO_MAX_PARALLEL ? cmd.np : 1;
    const p = { child, port, spawnedAt, attempt, modelPath, want, np, cap: 1, ready: false, killed: false, closed: false, loadTimer: null, healthTimer: null };
    p.exited = new Promise((r) => { child.once('close', r); child.once('error', () => { if (!child.pid) r(); }); });
    cur = p;
    alive.add(p);
    if (track && child.pid) track.add(child);
    info(`event=plamo-spawn attempt=${attempt} spawns=${spawns} np=${np} want=${want}`);
    child.stdout.on('data', () => { });
    child.stderr.on('data', () => { });
    p.loadTimer = setTimeout(() => {
      if (p !== cur || p.ready) return;
      warn(`event=plamo-load-timeout attempt=${attempt} np=${p.np}`);
      const retry = attempt === 0 && p.np > 1 && !closed;
      killProc(p, 'load-timeout');
      if (retry) { p.retryGen = gen; setState({ restarts: st.restarts + 1 }); return; }
      fail('PLAMO_LOAD_FAILED');
    }, L.loadTimeoutMs);
    if (p.loadTimer.unref) p.loadTimer.unref();
    child.once('error', () => {
      if (child.pid) return;
      p.closed = true;
      alive.delete(p);
      clearTimeout(p.loadTimer);
      clearTimeout(p.healthTimer);
      if (p === cur) { cur = null; fail('PLAMO_LOAD_FAILED'); }
      drainPending();
    });
    child.once('close', (code) => {
      p.closed = true;
      clearTimeout(p.loadTimer);
      clearTimeout(p.healthTimer);
      alive.delete(p);
      if (track) track.delete(child);
      if (p === cur) {
        cur = null;
        if (!p.ready) {
          info(`event=plamo-exit code=${code} ready=false attempt=${attempt}`);
          if (attempt === 0 && !closed) { setState({ restarts: st.restarts + 1 }); spawnProc(1); return; }
          fail('PLAMO_LOAD_FAILED');
        } else {
          warn(`event=plamo-crashed code=${code}`);
          abortInflight();
          fail('PLAMO_CRASHED');
        }
      } else if (p.retryGen === gen && !closed) {
        pendingStart = true;
        pendingAttempt = 1;
      }
      drainPending();
    });
    pollHealth(p);
  }

  function drainPending() {
    if (!pendingStart || closed || alive.size > 0 || cur || starting !== null) return;
    pendingStart = false;
    const attempt = pendingAttempt;
    pendingAttempt = 0;
    spawnProc(attempt);
  }

  function ensureStarted({ userInitiated = false } = {}) {
    if (closed) return getStatus();
    if (cur) return getStatus();
    if (starting !== null && starting === gen) return getStatus();
    if (st.state === 'error' && !userInitiated && st.errorCode !== 'COMPONENT_MAINTENANCE') return getStatus();
    if (alive.size > 0 || starting !== null) {
      pendingStart = true;
      setState({ state: 'loading', errorCode: null, loadMs: null });
      return getStatus();
    }
    spawnProc(0);
    return getStatus();
  }

  function stop(why = 'release') {
    gen += 1;
    pendingStart = false;
    pendingAttempt = 0;
    abortInflight();
    const p = cur;
    if (p) killProc(p, why);
    if (p || st.state !== 'stopped') info(`event=plamo-stop reason=${why}`);
    setState({ state: 'stopped', errorCode: null, loadMs: null });
  }

  function reset() {
    recent = [];
    ctxGen += 1;
    lastInterim = null;
    const old = liveCtl;
    liveCtl = new AbortController();
    old.abort('CANCELLED');
  }

  async function complete(p, prompt, nPredict, timeoutMs, signal) {
    const started = Date.now();
    try {
      const r = await requestJson({ port: p.port, method: 'POST', pathname: '/completion', timeoutMs, signal, body: completionBody(prompt, nPredict) });
      return { ...parseCompletion(r), ms: Date.now() - started };
    } catch (err) {
      const ms = Date.now() - started;
      if (err && err.code === 'TIMEOUT') return { ok: false, code: 'PLAMO_TIMEOUT', ms };
      if (err && err.code === 'ABORTED') return { ok: false, code: 'CANCELLED', ms };
      return { ok: false, code: 'PLAMO_HTTP_ERROR', ms };
    }
  }

  const abortCode = (signal) => (signal && signal.reason === 'TIMEOUT' ? 'TIMEOUT' : 'CANCELLED');
  const before = (a, b) => (a.lane.priority !== b.lane.priority ? a.lane.priority < b.lane.priority
    : a.lane.urgent !== b.lane.urgent ? a.lane.urgent
      : a.lane.seq !== b.lane.seq ? a.lane.seq < b.lane.seq : a.seq < b.seq);

  function pick() {
    if (!waiting.length) return -1;
    if (nonLiveRoom() <= 0) {
      let live = -1;
      for (let i = 0; i < waiting.length; i++) {
        if (waiting[i].lane.caller === 'live' && (live === -1 || before(waiting[i], waiting[live]))) live = i;
      }
      return live;
    }
    let best = 0;
    for (let i = 1; i < waiting.length; i++) if (before(waiting[i], waiting[best])) best = i;
    const top = waiting[best].lane.priority;
    let lower = -1;
    for (let i = 0; i < waiting.length; i++) {
      const w = waiting[i];
      if (w.lane.priority > top && (lower === -1 || w.lane.seq < waiting[lower].lane.seq
        || (w.lane.seq === waiting[lower].lane.seq && w.seq < waiting[lower].seq))) lower = i;
    }
    if (lower === -1) { streak = 0; return best; }
    if (streak >= L.starveEvery) { streak = 0; return lower; }
    streak += 1;
    return best;
  }

  function pump() {
    if (closed) return;
    let free = capacity() - inflight.size;
    while (free > 0) {
      const i = pick();
      if (i < 0) return;
      free -= 1;
      runAttempt(waiting.splice(i, 1)[0]);
    }
  }

  async function runAttempt(item) {
    const { lane } = item;
    const mine = { abort: new AbortController(), lane };
    inflight.add(mine);
    let r;
    try {
      const p = cur;
      if (lane.signal && lane.signal.aborted) r = { ok: false, code: abortCode(lane.signal), ms: 0 };
      else if (!p || !p.ready || st.state !== 'ready') {
        r = { ok: false, code: st.state === 'error' && st.errorCode === 'PLAMO_CRASHED' ? 'PLAMO_CRASHED' : 'PLAMO_NOT_READY', ms: 0 };
      } else if (lane.model && p.modelPath && lane.model !== p.modelPath) {
        info(`event=plamo-model-mismatch caller=${lane.caller}`);
        r = { ok: false, code: 'PLAMO_NOT_READY', ms: 0 };
      } else {
        const left = lane.deadline ? lane.deadline - Date.now() : Infinity;
        if (left <= 0) r = { ok: false, code: 'TIMEOUT', ms: 0 };
        else {
          r = await complete(p, item.prompt, item.nPredict, Math.min(item.timeoutMs, left), mine.abort.signal);
          if (r.code === 'PLAMO_TIMEOUT' && left < item.timeoutMs) r.code = 'TIMEOUT';
          if (r.code === 'CANCELLED' && lane.signal && lane.signal.aborted) r.code = abortCode(lane.signal);
          r.proc = p;
        }
      }
    } catch {
      r = { ok: false, code: 'PLAMO_HTTP_ERROR', ms: 0 };
    } finally {
      inflight.delete(mine);
    }
    item.resolve(r);
    setImmediate(pump);
  }

  function attempt(lane, prompt, nPredict, timeoutMs) {
    return new Promise((resolve) => {
      if (closed) { resolve({ ok: false, code: 'SHUTTING_DOWN', ms: 0 }); return; }
      if (lane.signal && lane.signal.aborted) { resolve({ ok: false, code: abortCode(lane.signal), ms: 0 }); return; }
      attemptSeq += 1;
      waiting.push({ lane, seq: attemptSeq, prompt, nPredict, timeoutMs, resolve });
      pump();
    });
  }

  function cancelLane(lane, code) {
    for (let i = waiting.length - 1; i >= 0; i--) {
      if (waiting[i].lane === lane) waiting.splice(i, 1)[0].resolve({ ok: false, code, ms: 0 });
    }
    for (const x of [...inflight]) if (x.lane === lane) { try { x.abort.abort(); } catch { } }
  }

  function setLiveActive(on) {
    const next = on === true;
    if (next === liveHeld) return;
    liveHeld = next;
    if (!next) setImmediate(() => { if (!closed && !liveHeld) pump(); });
  }

  const RETRYABLE = new Set(['PLAMO_EMPTY', 'PLAMO_TRUNCATED', 'PLAMO_TIMEOUT', 'PLAMO_HTTP_ERROR', 'PLAMO_INVALID']);

  function judge(r, { lane, text, lang, srcLang, glossary, withContext, stage }) {
    if (!r.ok) return r;
    const c = checkTranslation({ src: text, dst: r.dst, lang, srcLang, glossary });
    if (c.ok) {
      if (c.watch) info(`event=plamo-check watch=${c.watch} caller=${lane.caller}`);
      return r;
    }
    info(`event=plamo-invalid reason=${c.reason}${c.detail ? ` detail=${c.detail}` : ''} caller=${lane.caller} withContext=${withContext} stage=${stage}`);
    return { ok: false, code: 'PLAMO_INVALID', reason: c.reason, ms: r.ms, proc: r.proc };
  }

  async function inferOn(lane, { text, lang, history = [], glossary = [], nPredict = L.nPredict, attemptTimeoutMs = L.requestTimeoutMs, beforeRetry = null, retry = true, srcLang = null }) {
    const fail = (code, ms, retried, reason) => {
      const e = new PlamoError(closed ? 'SHUTTING_DOWN' : code);
      e.ms = ms;
      e.retried = retried;
      if (reason && e.code === 'PLAMO_INVALID') e.reason = reason;
      return e;
    };
    const withContext = history.length > 0;
    const jo = { lane, text, lang, srcLang, glossary, withContext };
    let r = await attempt(lane, buildPlamoPrompt({ text, lang, history, glossary }), nPredict, attemptTimeoutMs);
    r = judge(r, { ...jo, stage: 'first' });
    let retried = false;
    let ms = r.ms;
    const p = r.proc;
    const crashed = () => Boolean(p) && (p.closed || p.killed || p !== cur);
    const gone = async () => crashed() || (await Promise.race([p.exited.then(() => true), new Promise((res) => { const tm = setTimeout(() => res(false), 300); if (tm.unref) tm.unref(); })]));
    const switched = () => Boolean(p) && p.killWhy === 'model-switch' && !(lane.signal && lane.signal.aborted);
    if (!r.ok && r.code === 'PLAMO_HTTP_ERROR' && p && await gone()) {
      throw fail(switched() ? 'PLAMO_SWITCHING' : p.killed && st.errorCode !== 'PLAMO_CRASHED' ? 'CANCELLED' : 'PLAMO_CRASHED', ms, false);
    }
    if (!r.ok && r.code === 'CANCELLED' && switched()) throw fail('PLAMO_SWITCHING', ms, false);
    if (!r.ok && retry && RETRYABLE.has(r.code) && (r.code !== 'PLAMO_INVALID' || withContext) && !crashed()) {
      if (typeof beforeRetry === 'function' && !beforeRetry()) throw fail('CANCELLED', ms, false);
      retried = true;
      info(`event=plamo-retry first=${r.code} withContext=${withContext} caller=${lane.caller}`);
      r = await attempt(lane, buildPlamoPrompt({ text, lang, history: [], glossary }), nPredict, attemptTimeoutMs);
      r = judge(r, { ...jo, withContext: false, stage: 'retry' });
      ms += r.ms;
    }
    if (!r.ok) {
      const code = r.code === 'CANCELLED' && crashed() && st.errorCode === 'PLAMO_CRASHED' ? 'PLAMO_CRASHED' : r.code;
      throw fail(code, ms, retried, r.reason);
    }
    return { dst: r.dst, ms, retried };
  }

  function openLane({ caller = 'webpage', priority, urgent = false, signal = null, deadline = 0, model = null } = {}) {
    if (closed) throw new PlamoError('SHUTTING_DOWN');
    if (signal && signal.aborted) throw new PlamoError(abortCode(signal));
    if (caller !== 'live' && [...lanes].filter((l) => l.caller !== 'live').length >= L.maxLanes) throw new PlamoError('QUEUE_FULL');
    laneSeq += 1;
    const lane = {
      caller, seq: laneSeq,
      priority: Number.isInteger(priority) ? priority : (Object.prototype.hasOwnProperty.call(PRIORITY, caller) ? PRIORITY[caller] : PRIORITY.webpage),
      urgent: urgent === true, signal, deadline: Number.isFinite(deadline) ? deadline : 0,
      model: typeof model === 'string' && model ? model : null,
    };
    const onAbort = () => cancelLane(lane, abortCode(signal));
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    lanes.add(lane);
    let open = true;
    return {
      infer: (o) => inferOn(lane, o),
      promote: () => { lane.urgent = true; },
      close: () => {
        if (!open) return;
        open = false;
        lanes.delete(lane);
        if (signal) signal.removeEventListener('abort', onAbort);
        cancelLane(lane, 'CANCELLED');
      },
    };
  }

  function contextNow() {
    const h = recent.slice(-L.contextSize);
    while (h.length && h.reduce((n, x) => n + x.src.length + x.dst.length, 0) > L.maxContextChars) h.shift();
    return h;
  }

  async function runOne({ text, targetLang, srcLang, isValid }) {
    if (closed) throw new PlamoError('SHUTTING_DOWN');
    if (typeof isValid === 'function' && !isValid()) throw new PlamoError('CANCELLED');
    const src = String(text || '').trim().slice(0, L.maxSrcChars);
    if (isFillerOnly(src)) return { dst: '', skip: true, reason: 'noise', ms: 0, retried: false };
    if (sameLanguage(srcLang, targetLang) && !(targetLang === 'zh-TW' && String(srcLang).toLowerCase() === 'zh')) {
      return { dst: '', skip: true, reason: 'target-lang', ms: 0, retried: false };
    }
    const lang = PLAMO_TARGETS[targetLang];
    if (!lang) throw new PlamoError('PLAMO_LANG_UNSUPPORTED');
    const p = cur;
    if (!p || !p.ready || st.state !== 'ready') {
      const e = new PlamoError(st.state === 'error' && st.errorCode === 'PLAMO_CRASHED' ? 'PLAMO_CRASHED' : 'PLAMO_NOT_READY');
      e.ms = 0;
      throw e;
    }
    const cfg = getConfig();
    const glossary = matchGlossary(src, { targetLang, user: cfg.live && cfg.live.plamoGlossary, max: L.maxGlossaryHits });
    // 暫定沿用（plans/imt-lite-plamo-quality.md 第 2 樣、修訂 1 R1）：最後一次翻成功的暫定和這句的原文逐字相同，而且目標語言、
    const li = lastInterim;
    if (li && li.src === src && li.lang === lang && li.ctxGen === ctxGen && li.glossaryKey === JSON.stringify(glossary)
      && li.modelPath === (p.modelPath || null) && checkTranslation({ src, dst: li.dst, lang, srcLang, glossary }).ok) {
      pushRecent(src, li.dst);
      return { dst: li.dst, skip: false, ms: 0, retried: false, reused: true, glossaryHits: glossary.length };
    }
    const history = contextNow();
    const lane = openLane({ caller: 'live', priority: PRIORITY.live, urgent: true, signal: liveCtl.signal });
    let r;
    try {
      r = await lane.infer({
        text: src, lang, history, glossary, nPredict: L.nPredict, attemptTimeoutMs: L.requestTimeoutMs, srcLang,
        beforeRetry: typeof isValid === 'function' ? isValid : null,
      });
    } finally {
      lane.close();
    }
    pushRecent(src, r.dst);
    return { dst: r.dst, skip: false, ms: r.ms, retried: r.retried, glossaryHits: glossary.length };
  }

  function pushRecent(src, dst) {
    recent.push({ src, dst });
    if (recent.length > L.contextSize) recent = recent.slice(-L.contextSize);
    ctxGen += 1;
  }

  function translate(job) {
    const run = () => runOne(job);
    const p = chain.then(run, run);
    chain = p.then(() => undefined, () => undefined);
    return p;
  }

  async function translateInterim({ text, targetLang, srcLang, signal = null } = {}) {
    if (closed) throw new PlamoError('SHUTTING_DOWN');
    if (signal && signal.aborted) throw new PlamoError('CANCELLED');
    const src = String(text || '').trim().slice(0, L.maxSrcChars);
    if (isFillerOnly(src)) return { dst: '', skip: true, reason: 'noise', ms: 0 };
    if (sameLanguage(srcLang, targetLang) && !(targetLang === 'zh-TW' && String(srcLang).toLowerCase() === 'zh')) {
      return { dst: '', skip: true, reason: 'target-lang', ms: 0 };
    }
    const lang = PLAMO_TARGETS[targetLang];
    if (!lang) throw new PlamoError('PLAMO_LANG_UNSUPPORTED');
    const p = cur;
    if (!p || !p.ready || st.state !== 'ready') throw new PlamoError(st.state === 'error' && st.errorCode === 'PLAMO_CRASHED' ? 'PLAMO_CRASHED' : 'PLAMO_NOT_READY');
    const cfg = getConfig();
    const glossary = matchGlossary(src, { targetLang, user: cfg.live && cfg.live.plamoGlossary, max: L.maxGlossaryHits });
    const history = contextNow();
    const snap = { src, lang, ctxGen, glossaryKey: JSON.stringify(glossary), modelPath: p.modelPath || null };
    const ctl = new AbortController();
    const live = liveCtl.signal;
    const onAbort = () => ctl.abort('CANCELLED');
    live.addEventListener('abort', onAbort, { once: true });
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    let lane = null;
    try {
      if (live.aborted) onAbort();
      lane = openLane({ caller: 'live', priority: PRIORITY.live, urgent: false, signal: ctl.signal });
      const r = await lane.infer({
        text: src, lang, history, glossary, retry: false, srcLang,
        nPredict: Math.min(L.nPredict, INTERIM_N_PREDICT), attemptTimeoutMs: Math.min(L.requestTimeoutMs, INTERIM_TIMEOUT_MS),
      });
      if (!closed) lastInterim = { ...snap, dst: r.dst };
      return { dst: r.dst, skip: false, ms: r.ms };
    } finally {
      if (lane) lane.close();
      live.removeEventListener('abort', onAbort);
      if (signal) signal.removeEventListener('abort', onAbort);
    }
  }

  async function close(waitMs = L.closeWaitMs) {
    if (closed) return;
    closed = true;
    recent = [];
    ctxGen += 1;
    lastInterim = null;
    for (const it of waiting.splice(0)) it.resolve({ ok: false, code: 'SHUTTING_DOWN', ms: 0 });
    stop('shutdown');
    for (const p of alive) if (p.child && !p.killed) killProc(p, 'shutdown');
    const end = Date.now() + waitMs;
    while ([...alive].some((p) => p.child) && Date.now() < end) await new Promise((r) => setTimeout(r, 25));
  }

  return {
    events, getStatus, ensureStarted, stop, reset, translate, translateInterim, openLane, close, setLiveActive,
    availability: (cfg) => availability(cfg),
    parallel: () => (cur ? cur.want : (starting !== null && starting === gen ? startingWant : null)),
    parallelOf: (cfg) => plamoParallelOf(cfg),
    slots: () => (cur && cur.ready ? capacity() : null),
    modelPath: () => (cur ? cur.modelPath || null : (starting !== null && starting === gen ? startingModel : null)),
    stats: () => ({ spawns, alive: alive.size }),
    queueStats: () => ({ waiting: waiting.length, lanes: lanes.size, busy: inflight.size > 0, inflight: inflight.size, capacity: capacity() }),
    _alive: () => [...alive].filter((p) => p.child).length,
    _port: () => (cur ? cur.port : null),
    _pid: () => (cur && cur.child ? cur.child.pid : null),
  };
}

module.exports = {
  MODEL_FILE,
  PLAMO_MODEL_FILES,
  PLAMO_TARGETS,
  STOP,
  BUILTIN_GLOSSARY,
  FILLERS,
  DEFAULT_LIMITS,
  PRIORITY,
  INTERIM_TIMEOUT_MS,
  INTERIM_N_PREDICT,
  PlamoError,
  plamoRoot,
  resolvePlamoPaths,
  plamoSizeOf,
  plamoParallelOf,
  PLAMO_MAX_PARALLEL,
  SLOT_CTX,
  plamoModelTag,
  plamoAvailability,
  defaultServerCommand,
  freePort,
  requestJson,
  completionBody,
  parseCompletion,
  buildPlamoPrompt,
  isFillerOnly,
  sameLanguage,
  matchGlossary,
  createPlamoManager,
};
