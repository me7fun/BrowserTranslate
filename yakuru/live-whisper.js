'use strict';
// - 辨識引擎（plans/imt-lite-live-haas.md）：live.asrEngine 是 haas 時，同一個 worker 以 --engine haas --haas-url … --haas-model … 啟動
// - 暫定字幕（plans/imt-lite-live-interim.md）：sendAudio 的第 6 個參數 { interim: true } 才在送給 worker 的那一行加 interim:true
// - YouTube 一般影片（plans/imt-lite-vod-speech.md 包 2、修訂 1）：sendAudio 的第 6 個參數多收 { vod: true, seg: <非負整數> }
// - 目標繁中（plans/yakuru-live-hant-retry.md）：sendAudio 的第 6 個參數多收 { hant: true }（只有 true 才寫 hant:true；不帶＝和以前逐字相同）。

const { spawn } = require('node:child_process');
const { StringDecoder } = require('node:string_decoder');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const claude = require('./claude');
const { validateHaasUrl, validateHaasModel } = require('./live-haas');
const { WHISPER_MODEL, defaultRoot, whisperModelDir, whisperModelComplete } = require('./component-paths');

const WORKER_SCRIPT = path.join(__dirname, 'live', 'whisper_worker.py');
const WORK_DIR = path.join(os.tmpdir(), 'yakuru-whisper-cwd');
const SAMPLE_RATE = 16000;
const LANG_RE = /^[a-z]{2,3}$/;
const FATAL_CODES = new Set(['WHISPER_DEPS_MISSING', 'WHISPER_MODEL_MISSING', 'WHISPER_LOAD_FAILED']);
const HAAS_FATAL_CODES = new Set(['HAAS_UNAVAILABLE', 'HAAS_MODEL_MISSING']);

const DEFAULT_LIMITS = Object.freeze({
  loadTimeoutMs: 10 * 60 * 1000,
  transcribeTimeoutMs: 15000,
  restartBackoffMs: [1000, 3000, 10000],
  maxCrashes: 3,
  cooldownMs: 60000,
  fatalRetryMs: 5000,
  idleMs: 10 * 60 * 1000,
  shutdownGraceMs: 2000,
  maxUnackedMs: 15000,
  stallMs: 15000,

  maxLineBytes: 1024 * 1024,
});

const ts = () => new Date().toISOString();
const sentFields = (msg) => ({
  ...(Number.isFinite(msg.firstSentAt) && msg.firstSentAt > 0 ? { firstSentAt: msg.firstSentAt } : {}),
  ...(Number.isFinite(msg.lastSentAt) && msg.lastSentAt > 0 ? { lastSentAt: msg.lastSentAt } : {}),
});
const hantFields = (msg) => (msg.hantRetry === 'used' || msg.hantRetry === 'kept' ? { hantRetry: msg.hantRetry } : {});
const defaultLog = { info: (...a) => console.log(...a), warn: (...a) => console.warn(...a) };
const posInt = (v) => Number.isInteger(v) && v >= 0;
const spanOf = (v) => (v && typeof v === 'object' && !Array.isArray(v) && ['startSeq', 'startMs', 'endSeq', 'endMs'].every((k) => posInt(v[k]))
  ? { startSeq: v.startSeq, startMs: v.startMs, endSeq: v.endSeq, endMs: v.endMs } : null);
const spanFields = (v) => { const s = spanOf(v); return s ? { span: s } : {}; };

function resolvePythonPath(cfg, { env = process.env, platform = process.platform } = {}) {
  const custom = cfg && cfg.live && typeof cfg.live.pythonPath === 'string' ? cfg.live.pythonPath.trim() : '';
  if (custom) return custom;
  if (platform === 'win32') {
    return path.win32.join(env.LOCALAPPDATA || '', 'Yakuru', 'whisper-venv', 'Scripts', 'python.exe');
  }
  return path.posix.join(env.HOME || '', '.local', 'share', 'yakuru', 'whisper-venv', 'bin', 'python');
}

// 受管的 Whisper 模型資料夾（plans/imt-lite-dist-stage2.md 2c）：辨識引擎是 Whisper、live.whisperModel 是 large-v3-turbo、資料夾完整，三個條件都成立才回資料夾路徑，否則 null。
function managedModelDirFor(cfg, root = defaultRoot()) {
  const live = cfg && cfg.live ? cfg.live : {};
  if (live.asrEngine === 'haas' || live.whisperModel !== WHISPER_MODEL) return null;
  const dir = whisperModelDir(root);
  return dir && whisperModelComplete(dir) ? dir : null;
}

function defaultWorkerCommand(cfg, opts = {}) {
  const dir = Object.prototype.hasOwnProperty.call(opts, 'root') ? managedModelDirFor(cfg, opts.root) : managedModelDirFor(cfg);
  return { command: resolvePythonPath(cfg), args: ['-I', '-u', WORKER_SCRIPT, ...(dir ? ['--model-dir', dir] : [])], checkExists: true };
}

function createWhisperManager({
  getConfig, log = defaultLog, env, track, killTree = claude.killTree,
  workerCommand = defaultWorkerCommand, limits = {}, childMarker, maintenance, managedRoot, haasGate,
} = {}) {
  const hasManagedRoot = managedRoot !== undefined;
  const L = { ...DEFAULT_LIMITS, ...limits };
  const events = new EventEmitter();
  events.setMaxListeners(50);
  let st = { state: 'stopped', device: null, computeType: null, model: null, errorCode: null, restarts: 0, loadMs: null, engine: null };
  let cur = null;
  const alive = new Set();
  let crashStreak = 0;
  let forceCpu = false;
  let errorAt = 0;
  let restartTimer = null;
  let idleTimer = null;
  let lastActivity = Date.now();
  let closed = false;
  let pendingStart = false;
  let spawnCount = 0;
  let haasWait = 0;
  let haasWaitSeq = 0;

  const info = (msg) => log.info(`[yakuru] ${ts()} 直播字幕 task=live ${msg}`);
  const warn = (msg) => log.warn(`[yakuru] ${ts()} 直播字幕 task=live ${msg}`);

  function setState(patch) {
    const before = JSON.stringify(st);
    st = { ...st, ...patch };
    if (patch.noInstance !== true && ('state' in patch || 'errorCode' in patch)) delete st.noInstance;
    if (JSON.stringify(st) !== before) events.emit('state', getStatus());
  }

  function getStatus() {
    return { ...st };
  }

  function armIdle() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (cur && st.state === 'ready' && Date.now() - lastActivity >= L.idleMs) {
        info('event=whisper-idle');
        shutdownProc(cur, 'idle');
        setState({ state: 'stopped', device: null, computeType: null, errorCode: null });
      } else if (cur) {
        armIdle();
      }
    }, L.idleMs);
    if (idleTimer.unref) idleTimer.unref();
  }

  function killProc(p, why) {
    if (p.killed) return;
    p.killed = true;
    clearTimeout(p.loadTimer);
    clearTimeout(p.busyTimer);
    clearInterval(p.stallTimer);
    if (cur === p) cur = null;
    info(`event=whisper-kill reason=${why}`);
    Promise.resolve()
      .then(() => killTree(p.child, { log, spawnedAt: p.spawnedAt }))
      .catch(() => { });
  }

  function shutdownProc(p, why) {
    if (p.retiring || p.killed) return;
    p.retiring = true;
    clearTimeout(p.loadTimer);
    clearTimeout(p.busyTimer);
    clearInterval(p.stallTimer);
    if (cur === p) cur = null;
    info(`event=whisper-shutdown reason=${why}`);
    try {
      p.child.stdin.write('{"type":"shutdown"}\n');
      p.child.stdin.end();
    } catch { }
    p.graceTimer = setTimeout(() => { if (!p.closed) killProc(p, 'grace-timeout'); }, L.shutdownGraceMs);
    if (p.graceTimer.unref) p.graceTimer.unref();
  }

  function scheduleRestart() {
    clearTimeout(restartTimer);
    const delay = L.restartBackoffMs[Math.min(crashStreak - 1, L.restartBackoffMs.length - 1)] || 0;
    restartTimer = setTimeout(() => {
      restartTimer = null;
      if (!closed && !cur && st.state !== 'error') start();
    }, delay);
    if (restartTimer.unref) restartTimer.unref();
  }

  function onCrash(p, code) {
    const busy = p.busy;
    p.busy = null;
    if (busy && !busy.interim) events.emit('item-error', { session: busy.session, seq: busy.seq, code, ...spanFields(busy.span) });
    crashStreak += 1;
    if (!p.everReady && !p.fatal && p.device === 'auto' && p.engine !== 'haas') forceCpu = true;
    if (crashStreak >= L.maxCrashes) {
      warn(`event=whisper-unavailable crashes=${crashStreak}`);
      errorAt = Date.now();
      setState({ state: 'error', errorCode: 'WHISPER_UNAVAILABLE', device: null, computeType: null });
      return;
    }
    setState({ state: 'loading', errorCode: null, restarts: st.restarts + 1 });
    scheduleRestart();
  }

  function handleMessage(p, msg) {
    if (p !== cur) return;
    p.lastProgress = Date.now();
    switch (msg.type) {
      case 'status':
        if (msg.state === 'loading') setState({ state: 'loading', errorCode: null });
        break;
      case 'ready':
        clearTimeout(p.loadTimer);
        p.everReady = true;
        lastActivity = Date.now();
        armIdle();
        st.loadMs = Number.isFinite(msg.loadMs) ? msg.loadMs : null;
        info(`event=whisper-ready device=${msg.device} computeType=${msg.computeType} loadMs=${msg.loadMs}`);
        setState({
          state: 'ready', errorCode: null,
          device: msg.device === 'cuda' || msg.device === 'cpu' || (p.engine === 'haas' && msg.device === 'haas') ? msg.device : null,
          computeType: typeof msg.computeType === 'string' ? msg.computeType.slice(0, 20) : null,
        });
        break;
      case 'device':
        info(`event=whisper-degraded device=${msg.device}`);
        setState({ device: msg.device === 'cpu' ? 'cpu' : st.device, computeType: typeof msg.computeType === 'string' ? msg.computeType.slice(0, 20) : null });
        break;
      case 'fatal': {
        const code = FATAL_CODES.has(msg.code) || (p.engine === 'haas' && HAAS_FATAL_CODES.has(msg.code)) ? msg.code
          : p.engine === 'haas' ? 'HAAS_UNAVAILABLE' : 'WHISPER_LOAD_FAILED';
        p.fatal = code;
        warn(`event=whisper-fatal code=${code} reason=${String(msg.reason || '').replace(/[\r\n]+/g, ' ').slice(0, 300)}`);
        break;
      }
      case 'ack': {
        const key = `${msg.session}:${msg.seq}`;
        const n = p.unacked.get(key);
        if (n !== undefined) { p.unacked.delete(key); p.unackedMs -= n; }
        break;
      }
      case 'transcribing':
        p.busy = msg.interim === true ? { session: msg.session, seq: msg.seq, interim: true, attempt: Number.isInteger(msg.attempt) ? msg.attempt : null }
          : { session: msg.session, seq: msg.seq, ...(spanOf(msg.span) ? { span: spanOf(msg.span) } : {}) };
        clearTimeout(p.busyTimer);
        p.busyTimer = setTimeout(() => {
          if (p !== cur) return;
          warn('event=whisper-timeout');
          killProc(p, 'transcribe-timeout');
          onCrash(p, 'WHISPER_TIMEOUT');
        }, L.transcribeTimeoutMs);
        break;
      case 'result':
        clearTimeout(p.busyTimer);
        p.busy = null;
        crashStreak = 0;
        events.emit('result', {
          session: msg.session, seq: msg.seq,
          text: typeof msg.text === 'string' ? msg.text : '',
          language: typeof msg.language === 'string' && LANG_RE.test(msg.language) ? msg.language : null,
          languageProbability: Number.isFinite(msg.languageProbability) ? msg.languageProbability : null,
          hint: typeof msg.hint === 'string' && LANG_RE.test(msg.hint) ? msg.hint : null,
          detectedLanguage: typeof msg.detectedLanguage === 'string' && LANG_RE.test(msg.detectedLanguage) ? msg.detectedLanguage : null,
          detectedProbability: Number.isFinite(msg.detectedProbability) ? msg.detectedProbability : null,
          redetected: msg.redetected === true,
          audioMs: Number.isFinite(msg.audioMs) ? msg.audioMs : 0,
          whisperMs: Number.isFinite(msg.whisperMs) ? msg.whisperMs : 0,
          ...(p.engine === 'haas' && msg.engine === 'haas' ? { engine: 'haas' } : {}),
          ...(Number.isInteger(msg.uttId) ? {
            uttId: msg.uttId, spawn: p.spawn, waitedMs: Number.isFinite(msg.waitedMs) && msg.waitedMs >= 0 ? Math.round(msg.waitedMs) : 0,
            ...sentFields(msg),
          } : {}),
          ...spanFields(msg.span),
          ...hantFields(msg),
        });
        break;
      case 'settled':
        if (Number.isInteger(msg.session) && msg.pos && posInt(msg.pos.seq) && posInt(msg.pos.ms)) {
          events.emit('settled', { session: msg.session, pos: { seq: msg.pos.seq, ms: msg.pos.ms } });
        }
        break;
      case 'interim':
        if (!Number.isInteger(msg.uttId) || typeof msg.text !== 'string') break;
        events.emit('interim', {
          session: msg.session, seq: msg.seq, uttId: msg.uttId, spawn: p.spawn, text: msg.text,
          language: typeof msg.language === 'string' && LANG_RE.test(msg.language) ? msg.language : null,
          audioMs: Number.isFinite(msg.audioMs) ? msg.audioMs : 0,
          whisperMs: Number.isFinite(msg.whisperMs) ? msg.whisperMs : 0,
          ...sentFields(msg),
          ...(p.engine === 'haas' && msg.engine === 'haas' ? { engine: 'haas' } : {}),
          ...(posInt(msg.startSeq) ? { startSeq: msg.startSeq } : {}),
          ...hantFields(msg),
        });
        break;
      case 'interim-done':
        if (p.busy && p.busy.interim && p.busy.attempt === msg.attempt) {
          clearTimeout(p.busyTimer);
          p.busy = null;
        }
        break;
      case 'interim-backoff':
        info(`event=interim-backoff reason=${msg.reason === 'waited' ? 'waited' : 'budget'}${Number.isFinite(msg.pauseMs) ? ` pauseMs=${msg.pauseMs}` : ''}${Number.isFinite(msg.minIntervalMs) ? ` minIntervalMs=${msg.minIntervalMs}` : ''}`);
        break;
      case 'error':
        clearTimeout(p.busyTimer);
        p.busy = null;
        events.emit('item-error', { session: msg.session, seq: msg.seq, code: 'WHISPER_TRANSCRIBE_ERROR', ...(Number.isInteger(msg.uttId) ? { uttId: msg.uttId, spawn: p.spawn } : {}), ...spanFields(msg.span) });
        break;
      case 'dropped':
        events.emit('dropped', { session: msg.session, seq: msg.seq, ms: Number.isFinite(msg.ms) ? msg.ms : 0 });
        break;
      default:
        break;
    }
  }

  function start({ gated = false } = {}) {
    if (closed) return;
    const cfg = getConfig();
    const model = cfg.live.whisperModel;
    if (typeof maintenance === 'function' && maintenance()) {
      warn('event=whisper-maintenance');
      errorAt = Date.now();
      setState({ state: 'error', errorCode: 'COMPONENT_MAINTENANCE', device: null, computeType: null, model });
      return;
    }
    let cmd;
    try { cmd = hasManagedRoot ? workerCommand(cfg, { root: managedRoot }) : workerCommand(cfg); } catch { cmd = null; }
    if (!cmd || typeof cmd.command !== 'string' || !cmd.command || (cmd.checkExists && !fs.existsSync(cmd.command))) {
      warn('event=whisper-python-not-found');
      errorAt = Date.now();
      setState({ state: 'error', errorCode: 'WHISPER_PYTHON_NOT_FOUND', device: null, computeType: null, model });
      return;
    }
    const device = forceCpu ? 'cpu' : 'auto';
    const args = [...cmd.args, '--model', model, '--device', device];
    const engine = cfg.live.asrEngine === 'haas' ? 'haas' : 'whisper';
    if (engine === 'haas') {
      let haasUrl;
      let haasModel;
      try {
        haasUrl = validateHaasUrl(cfg.live.haasUrl, cfg.port);
        haasModel = validateHaasModel(cfg.live.haasModel);
      } catch {
        warn('event=haas-config-invalid');
        errorAt = Date.now();
        setState({ state: 'error', errorCode: 'HAAS_UNAVAILABLE', device: null, computeType: null, model, engine });
        return;
      }
      args.push('--engine', 'haas', '--haas-url', haasUrl, '--haas-model', haasModel);
      if (!gated && typeof haasGate === 'function') {
        let g = null;
        try { g = haasGate(); } catch { g = null; }
        if (g && typeof g.then === 'function') {
          const token = ++haasWaitSeq;
          haasWait = token;
          info('event=haas-wait');
          setState({ state: 'loading', errorCode: null, device: null, computeType: null, model, engine });
          g.then(() => {
            if (haasWait !== token || closed) return;
            haasWait = 0;
            start({ gated: true });
          }, (e) => {
            if (haasWait !== token || closed) return;
            haasWait = 0;
            warn(`event=haas-not-ready code=${e && typeof e.code === 'string' ? e.code : 'ERROR'}`);
            errorAt = Date.now();
            setState({ state: 'error', errorCode: 'HAAS_UNAVAILABLE', device: null, computeType: null, model, engine });
          });
          return;
        }
      }
    }
    if (childMarker) {
      const marker = childMarker();
      if (!marker) {
        warn('event=whisper-no-instance');
        errorAt = Date.now();
        setState({ state: 'error', errorCode: 'WHISPER_LOAD_FAILED', noInstance: true, device: null, computeType: null, model });
        return;
      }
      args.push(`--imt-instance=${marker}`);
    }
    let child;
    const spawnedAt = Date.now();
    try {
      fs.mkdirSync(WORK_DIR, { recursive: true });
      child = spawn(cmd.command, args, {
        cwd: WORK_DIR,
        env: claude.childEnv({ ...(env || {}), HF_HUB_OFFLINE: '1', HF_HUB_DISABLE_TELEMETRY: '1' }),
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        detached: process.platform !== 'win32',
        shell: false,
      });
    } catch {
      errorAt = Date.now();
      setState({ state: 'error', errorCode: 'WHISPER_PYTHON_NOT_FOUND', device: null, computeType: null, model });
      return;
    }
    spawnCount += 1;
    const p = {
      spawn: spawnCount, child, spawnedAt, device, engine, everReady: false, fatal: null, busy: null, busyTimer: null, loadTimer: null,
      graceTimer: null, unacked: new Map(), unackedMs: 0, killed: false, retiring: false, closed: false,
      lastProgress: Date.now(), stallTimer: null,
    };
    p.stallTimer = setInterval(() => {
      if (p !== cur || !p.everReady || p.busy || p.unacked.size === 0) return;
      if (Date.now() - p.lastProgress < L.stallMs) return;
      warn('event=whisper-stalled');
      killProc(p, 'stalled');
      onCrash(p, 'WHISPER_TIMEOUT');
    }, Math.max(20, Math.min(1000, Math.floor(L.stallMs / 3))));
    if (p.stallTimer.unref) p.stallTimer.unref();
    cur = p;
    alive.add(p);
    if (track && child.pid) track.add(child);
    lastActivity = Date.now();
    armIdle();
    info(`event=whisper-spawn model=${model} device=${device}${engine === 'haas' ? ' asr=haas' : ''}`);
    setState({ state: 'loading', errorCode: null, device: null, computeType: null, model, engine });
    p.loadTimer = setTimeout(() => {
      if (p !== cur || p.everReady) return;
      warn('event=whisper-load-timeout');
      killProc(p, 'load-timeout');
      errorAt = Date.now();
      setState({ state: 'error', errorCode: 'WHISPER_LOAD_FAILED', device: null, computeType: null });
    }, L.loadTimeoutMs);
    if (p.loadTimer.unref) p.loadTimer.unref();

    const decoder = new StringDecoder('utf8');
    let buf = '';
    child.stdout.on('data', (chunk) => {
      buf += decoder.write(chunk);
      let i;
      while ((i = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        let msg;
        try { msg = JSON.parse(line); } catch { continue; }
        if (msg && typeof msg === 'object' && !Array.isArray(msg)) handleMessage(p, msg);
      }
      if (buf.length > L.maxLineBytes) { buf = ''; if (p === cur) { killProc(p, 'overflow'); onCrash(p, 'WHISPER_CRASHED'); } }
    });
    child.stderr.on('data', () => { });
    child.stdin.on('error', () => { });
    child.once('error', () => {
      if (child.pid) return;
      p.closed = true;
      clearInterval(p.stallTimer);
      alive.delete(p);
      if (p !== cur) { drainPending(); return; }
      cur = null;
      clearTimeout(p.loadTimer);
      errorAt = Date.now();
      setState({ state: 'error', errorCode: 'WHISPER_PYTHON_NOT_FOUND', device: null, computeType: null });
    });
    child.once('close', (code) => {
      p.closed = true;
      clearTimeout(p.loadTimer);
      clearTimeout(p.busyTimer);
      clearTimeout(p.graceTimer);
      clearInterval(p.stallTimer);
      alive.delete(p);
      if (track) track.delete(child);
      if (p !== cur) { drainPending(); return; }
      cur = null;
      info(`event=whisper-exit code=${code}${p.fatal ? ` fatal=${p.fatal}` : ''}`);
      if (p.fatal) {
        errorAt = Date.now();
        const busy = p.busy;
        if (busy && !busy.interim) events.emit('item-error', { session: busy.session, seq: busy.seq, code: 'WHISPER_CRASHED', ...spanFields(busy.span) });
        setState({ state: 'error', errorCode: p.fatal, device: null, computeType: null });
        return;
      }
      onCrash(p, 'WHISPER_CRASHED');
    });
  }

  function ensureStarted({ userInitiated = false } = {}) {
    if (closed) return getStatus();
    lastActivity = Date.now();
    if (cur || restartTimer || haasWait) return getStatus();
    if (st.state === 'error') {
      const since = Date.now() - errorAt;
      if (st.errorCode === 'WHISPER_UNAVAILABLE') {
        if (since < L.cooldownMs) return getStatus();
        crashStreak = 0;
      } else if (st.errorCode === 'WHISPER_PYTHON_NOT_FOUND') {
        if (!userInitiated) return getStatus();
      } else if (st.errorCode === 'COMPONENT_MAINTENANCE') {
      } else if (!userInitiated || since < L.fatalRetryMs) {
        return getStatus();
      }
    }
    if (userInitiated) forceCpu = false;
    if (alive.size > 0) {
      pendingStart = true;
      setState({ state: 'loading', errorCode: null, device: null, computeType: null });
      return getStatus();
    }
    start();
    return getStatus();
  }

  function drainPending() {
    if (!pendingStart || closed || cur || haasWait || alive.size > 0) return;
    pendingStart = false;
    start();
  }

  function sendAudio(session, seq, pcm, language, languages, opts) {
    const p = cur;
    if (!p || st.state !== 'ready' || p.retiring || p.killed) return { accepted: false, dropped: false };
    lastActivity = Date.now();
    const ms = Math.round((pcm.length / 2) * 1000 / SAMPLE_RATE);
    if (p.unackedMs + ms > L.maxUnackedMs) return { accepted: false, dropped: true };
    const key = `${session}:${seq}`;
    if (p.unacked.size === 0) p.lastProgress = Date.now();
    p.unacked.set(key, ms);
    p.unackedMs += ms;
    try {
      const msg = { type: 'audio', session, seq, sentAt: Date.now(), pcmBase64: pcm.toString('base64') };
      if (typeof language === 'string' && LANG_RE.test(language)) msg.language = language;
      const langs = Array.isArray(languages) ? languages.filter((l) => typeof l === 'string' && LANG_RE.test(l)).slice(0, 3) : [];
      if (langs.length) msg.languages = langs;
      if (opts && opts.interim === true) msg.interim = true;
      if (opts && opts.vod === true) msg.vod = true;
      if (opts && posInt(opts.seg)) msg.seg = opts.seg;
      if (opts && opts.hant === true) msg.hant = true;
      p.child.stdin.write(`${JSON.stringify(msg)}\n`);
    } catch {
      return { accepted: false, dropped: false };
    }
    return { accepted: true, dropped: false };
  }

  // 一般影片的切斷（plans/imt-lite-vod-speech.md 修訂 1 的 R1）：叫 worker 把這個會話第 seg 段進行中的語音切成一段。
  function flush(session, seg) {
    const p = cur;
    if (!p || st.state !== 'ready' || p.retiring || p.killed || !Number.isInteger(session) || !posInt(seg)) return false;
    try {
      p.child.stdin.write(`${JSON.stringify({ type: 'flush', session, seg })}\n`);
    } catch {
      return false;
    }
    return true;
  }

  function reset(session) {
    const p = cur;
    if (!p || p.retiring || p.killed) return;
    try { p.child.stdin.write(`${JSON.stringify({ type: 'reset', session })}\n`); } catch { }
  }

  function stop(why = 'config') {
    clearTimeout(restartTimer);
    restartTimer = null;
    pendingStart = false;
    haasWait = 0;
    crashStreak = 0;
    forceCpu = false;
    if (cur) shutdownProc(cur, why);
    setState({ state: 'stopped', errorCode: null, device: null, computeType: null });
  }

  function onConfigChange(prev, next) {
    const a = prev && prev.live ? prev.live : {};
    const b = next && next.live ? next.live : {};
    if (a.whisperModel !== b.whisperModel || a.pythonPath !== b.pythonPath
      || a.asrEngine !== b.asrEngine || a.haasUrl !== b.haasUrl || a.haasModel !== b.haasModel) {
      forceCpu = false;
      if (cur || st.state !== 'stopped') stop('config');
      return true;
    }
    return false;
  }

  async function close(waitMs = 5000) {
    if (closed) return;
    closed = true;
    haasWait = 0;
    clearTimeout(restartTimer);
    clearTimeout(idleTimer);
    for (const p of alive) {
      if (!p.retiring && !p.killed) shutdownProc(p, 'shutdown');
    }
    const end = Date.now() + waitMs;
    while (alive.size > 0 && Date.now() < end) await new Promise((r) => setTimeout(r, 25));
    for (const p of alive) killProc(p, 'shutdown');
    while (alive.size > 0 && Date.now() < end + 2000) await new Promise((r) => setTimeout(r, 25));
  }

  return {
    events, getStatus, ensureStarted, sendAudio, flush, reset, stop, onConfigChange, close,
    aliveCount: () => alive.size,
    _alive: () => alive.size,
  };
}

module.exports = {
  WORKER_SCRIPT,
  SAMPLE_RATE,
  DEFAULT_LIMITS,
  resolvePythonPath,
  managedModelDirFor,
  defaultWorkerCommand,
  createWhisperManager,
};
