'use strict';
// 伺服器自己開的 Haas-ja 語音辨識服務（speech.cpp 的 speech serve；plans/yakuru-components-memory.md 的 A133、修訂 R1–R4、R10）。由 server.js 持有；真正送音訊的仍是直播字幕的 worker。
// 命令列帶實例 marker：--cors-origin http://<marker>.invalid（instance.js 的 hasMarker 認得；speech serve 不收不認得的旗標）。

const net = require('node:net');
const http = require('node:http');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const { EventEmitter } = require('node:events');

const claude = require('./claude');
const liveHaas = require('./live-haas');
const { HAAS_MODEL_NAME, haasFiles, haasSpeechExe, haasModelFile, haasModelDir } = require('./component-paths');

const HAAS_RELEASE_MS = 60000;
const WAIT_SLACK_MS = 15000;
const DEFAULT_LIMITS = Object.freeze({
  releaseMs: HAAS_RELEASE_MS,
  readyTimeoutMs: 120000,
  pollMs: 250,
  connectTimeoutMs: 800,
  restartDelaysMs: [1000, 3000, 9000],
  maxRestarts: 3,
  stableMs: 5 * 60 * 1000,
  inUseRecheckMs: 5000,
});
const STDERR_KEEP = 300;
const WORK_DIR = path.join(os.tmpdir(), 'yakuru-haas-cwd');

const ts = () => new Date().toISOString();
const defaultLog = { info: (...a) => console.log(...a), warn: (...a) => console.warn(...a) };

class HaasHostError extends Error {
  constructor(code) {
    super(code);
    this.name = 'HaasHostError';
    this.code = code;
  }
}

function haasSelected(cfg) {
  const lv = cfg && cfg.live && typeof cfg.live === 'object' ? cfg.live : {};
  return lv.enabled === true && lv.asrEngine === 'haas';
}

// 位址 → { url, host, port }（validateHaasUrl 正規化後：http://127.0.0.1:<埠> 或 http://[::1]:<埠>）；不合規則丟錯
function parseUrl(value, serverPort) {
  const url = liveHaas.validateHaasUrl(value, serverPort);
  const m = /^http:\/\/(127\.0\.0\.1|\[::1\]):(\d+)$/.exec(url);
  return { url, host: m[1] === '[::1]' ? '::1' : m[1], port: Number(m[2]) };
}

function defaultPortBusy(host, port, timeoutMs) {
  return new Promise((resolve) => {
    let done = false;
    const sock = net.connect({ host, port });
    const finish = (v) => { if (!done) { done = true; clearTimeout(tm); sock.destroy(); resolve(v); } };
    const tm = setTimeout(() => finish(false), timeoutMs);
    sock.once('connect', () => finish(true));
    sock.once('error', () => finish(false));
  });
}

function defaultHealth(url, timeoutMs) {
  return new Promise((resolve) => {
    let done = false;
    let req;
    const finish = (v) => { if (!done) { done = true; clearTimeout(tm); if (req) req.destroy(); resolve(v); } };
    const tm = setTimeout(() => finish(false), timeoutMs);
    try {
      req = http.get(`${url}/health`, { agent: false }, (res) => { res.resume(); finish(res.statusCode === 200); });
      req.on('error', () => finish(false));
    } catch { finish(false); }
  });
}

function defaultCommand({ exe, model, host, port, marker }) {
  return {
    command: exe,
    args: ['serve', model, '--host', host, '--port', String(port), ...(marker ? ['--cors-origin', `http://${marker}.invalid`] : [])],
  };
}

function createHaasHost({
  getConfig, root = null, serverPort = () => undefined, childMarker, maintenance, inUse = () => false, track, killTree = claude.killTree,
  env, log = defaultLog, limits = {}, command = defaultCommand, probe = liveHaas.probe, portBusy = defaultPortBusy, health = defaultHealth,
  files = () => haasFiles(root),
} = {}) {
  const L = { ...DEFAULT_LIMITS, ...limits };
  const events = new EventEmitter();
  events.setMaxListeners(50);
  let st = { state: 'stopped', errorCode: null };
  let cur = null;
  const alive = new Set();
  let gen = 0;
  let starting = null;
  let pendingUrl = null;
  let releaseTimer = null;
  let releaseEndsAt = 0;
  let restartTimer = null;
  let crashRestarts = 0;
  let readyAt = 0;
  let closed = false;
  let markerOff = false;
  let markerTrial = false;
  const info = (msg) => log.info(`[yakuru] ${ts()} Haas task=haas ${msg}`);
  const warn = (msg) => log.warn(`[yakuru] ${ts()} Haas task=haas ${msg}`);

  const locked = () => typeof maintenance === 'function' && maintenance() === true;
  const installed = () => { try { const f = files(); return !!(f && f.speechFound && f.modelFound); } catch { return false; } };
  const cfgNow = () => getConfig() || {};
  const wantedNow = () => haasSelected(cfgNow()) && installed();

  function setState(state, errorCode = null) {
    const before = `${st.state}|${st.errorCode}`;
    st = { state, errorCode };
    if (`${state}|${errorCode}` !== before) events.emit('state', status());
  }

  function clearRelease() { if (releaseTimer) { clearTimeout(releaseTimer); releaseTimer = null; } }
  function clearRestart() { if (restartTimer) { clearTimeout(restartTimer); restartTimer = null; } }

  function stopProc(why) {
    gen += 1;
    starting = null;
    clearRestart();
    const p = cur;
    cur = null;
    if (p && !p.stopping) {
      p.stopping = true;
      info(`event=haas-stop reason=${why}`);
      Promise.resolve().then(() => killTree(p.child, { log, spawnedAt: p.spawnedAt })).catch(() => { });
    }
    setState(alive.size > 0 ? 'stopping' : 'stopped');
  }

  function scrub(text) {
    let s = String(text || '').replace(/[\r\n\t]+/g, ' ').slice(0, STDERR_KEEP);
    if (root) s = s.split(path.resolve(root)).join('<root>');
    return s;
  }

  async function startFlow(target, reason) {
    const myGen = ++gen;
    starting = { gen: myGen, url: target.url };
    setState('starting');
    const cfg = cfgNow();
    const model = cfg.live && typeof cfg.live.haasModel === 'string' ? cfg.live.haasModel : HAAS_MODEL_NAME;
    const stale = () => closed || myGen !== gen;
    let r = { reachable: false, modelFound: false };
    try { r = await probe(target.url, model, { force: true }); } catch { r = { reachable: false, modelFound: false }; }
    if (stale()) return;
    if (r.reachable && r.modelFound) {
      starting = null;
      info(`event=haas-external port=${target.port}`);
      setState('external');
      return;
    }
    const fail = (code, extra = '') => {
      if (stale()) return;
      starting = null;
      warn(`event=haas-start-failed code=${code} port=${target.port}${extra}`);
      setState('error', code);
    };
    if (r.reachable) { fail('HAAS_PORT_IN_USE'); return; }
    if (model !== HAAS_MODEL_NAME) { fail('HAAS_MODEL_MISMATCH'); return; }
    let busy = false;
    try { busy = await portBusy(target.host, target.port, L.connectTimeoutMs); } catch { busy = false; }
    if (stale()) return;
    if (busy) { fail('HAAS_PORT_IN_USE'); return; }
    let marker = null;
    if (!markerOff && typeof childMarker === 'function') {
      marker = childMarker();
      if (!marker) { fail('HAAS_START_FAILED', ' reason=no-instance'); return; }
    }
    if (locked()) { fail('COMPONENT_MAINTENANCE'); return; }
    let cmd;
    try {
      cmd = command({ exe: haasSpeechExe(root), model: haasModelFile(root), host: target.host, port: target.port, marker });
    } catch { cmd = null; }
    if (!cmd || typeof cmd.command !== 'string' || !cmd.command) { fail('HAAS_START_FAILED', ' reason=command'); return; }
    let child;
    const spawnedAt = Date.now();
    try {
      fs.mkdirSync(WORK_DIR, { recursive: true });
      child = spawn(cmd.command, cmd.args || [], {
        cwd: WORK_DIR,
        env: claude.childEnv({ ...(env || {}), SPEECH_NO_UPDATE_CHECK: '1', ...(root ? { SPEECH_MODEL_DIR: haasModelDir(root) } : {}) }),
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        detached: process.platform !== 'win32',
        shell: false,
      });
    } catch {
      fail('HAAS_START_FAILED', ' reason=spawn');
      return;
    }
    const p = { child, spawnedAt, url: target.url, host: target.host, port: target.port, ready: false, stopping: false, exited: false, stderr: '', marker: !!marker };
    cur = p;
    alive.add(p);
    if (track && child.pid) track.add(child);
    info(`event=haas-spawn reason=${reason} port=${target.port}`);
    child.stdout.on('data', () => { });
    child.stderr.on('data', (c) => { if (p.stderr.length < STDERR_KEEP) p.stderr += c.toString('utf8'); });
    const onGone = (code) => {
      if (p.exited) return;
      p.exited = true;
      alive.delete(p);
      if (track) track.delete(child);
      if (cur === p) {
        cur = null;
        if (!closed) {
          if (!p.ready && code === 2 && p.marker && !markerOff && wantedNow() && !locked()) {
            markerOff = true;
            markerTrial = true;
            warn(`event=haas-marker-rejected exit=2 retry=no-marker port=${p.port} note=orphan-cleanup-only-on-normal-shutdown stderr="${scrub(p.stderr)}"`);
            startFlow({ url: p.url, host: p.host, port: p.port }, 'no-marker');
          } else if (!p.ready) {
            if (markerTrial && !p.marker) {
              markerTrial = false;
              if (code === 2) { markerOff = false; info('event=haas-marker-restored'); }
            }
            starting = null;
            warn(`event=haas-start-failed code=HAAS_START_FAILED port=${p.port} exit=${code} stderr="${scrub(p.stderr)}"`);
            setState('error', 'HAAS_START_FAILED');
          } else {
            warn(`event=haas-crashed exit=${code}`);
            onCrash();
          }
        }
      } else if (!closed && alive.size === 0) {
        if (st.state === 'stopping') setState('stopped');
        if (pendingUrl) {
          const u = pendingUrl;
          pendingUrl = null;
          if (wantedNow() && !locked()) startFlow(u, 'switch');
        }
      }
      events.emit('exit');
    };
    child.once('close', (code) => onGone(code));
    child.on('error', () => { if (!child.pid) onGone(null); });

    const end = Date.now() + L.readyTimeoutMs;
    for (;;) {
      if (stale() || cur !== p || p.exited) return;
      if (Date.now() >= end) {
        warn(`event=haas-start-failed code=HAAS_START_FAILED port=${p.port} reason=ready-timeout`);
        stopProc('ready-timeout');
        setState('error', 'HAAS_START_FAILED');
        return;
      }
      let ok = false;
      try {
        if (await health(p.url, Math.max(200, Math.min(2000, L.pollMs * 4)))) {
          const m = await probe(p.url, HAAS_MODEL_NAME, { force: true });
          ok = !!(m && m.reachable && m.modelFound);
        }
      } catch { ok = false; }
      if (stale() || cur !== p || p.exited) return;
      if (ok) {
        p.ready = true;
        starting = null;
        markerTrial = false;
        readyAt = Date.now();
        info(`event=haas-ready port=${p.port} ms=${Date.now() - spawnedAt}`);
        setState('ready');
        return;
      }
      await new Promise((res) => { const t = setTimeout(res, L.pollMs); if (t.unref) t.unref(); });
    }
  }

  function onCrash() {
    if (closed) return;
    if (!wantedNow()) { setState('stopped'); return; }
    if (readyAt && Date.now() - readyAt >= L.stableMs) crashRestarts = 0;
    readyAt = 0;
    if (crashRestarts >= L.maxRestarts) {
      info(`event=haas-restart-giveup restarts=${crashRestarts}`);
      setState('error', 'HAAS_CRASHED');
      return;
    }
    const delays = L.restartDelaysMs;
    const delay = delays[Math.min(crashRestarts, delays.length - 1)];
    crashRestarts += 1;
    info(`event=haas-restart-armed attempt=${crashRestarts} afterMs=${delay}`);
    setState('starting');
    restartTimer = setTimeout(() => {
      restartTimer = null;
      if (closed || !wantedNow() || locked()) { if (!closed && st.state === 'starting') setState('stopped'); return; }
      let target;
      try { target = parseUrl(cfgNow().live.haasUrl, serverPort()); } catch { setState('error', 'HAAS_START_FAILED'); return; }
      startFlow(target, 'restart');
    }, delay);
    if (restartTimer.unref) restartTimer.unref();
  }

  function armRelease() {
    if (releaseTimer) return;
    if (!cur && !starting) { if (st.state !== 'stopping') setState(st.state === 'error' || st.state === 'external' || st.state === 'starting' ? 'stopped' : st.state); return; }
    releaseEndsAt = Date.now() + L.releaseMs;
    info(`event=haas-release-armed afterMs=${L.releaseMs}`);
    const fire = () => {
      releaseTimer = null;
      if (closed || wantedNow()) return;
      if (inUse()) {
        releaseEndsAt = Date.now() + L.inUseRecheckMs;
        releaseTimer = setTimeout(fire, L.inUseRecheckMs);
        if (releaseTimer.unref) releaseTimer.unref();
        return;
      }
      stopProc('unused');
    };
    releaseTimer = setTimeout(fire, L.releaseMs);
    if (releaseTimer.unref) releaseTimer.unref();
  }

  function sync(reason = 'settings') {
    if (closed) return;
    if (locked()) { info(`event=haas-maintenance reason=${reason}`); return; }
    const cfg = cfgNow();
    if (!haasSelected(cfg)) { clearRestart(); armRelease(); if (!cur && !starting && st.state === 'missing') setState('stopped'); return; }
    if (!installed()) {
      clearRelease();
      if (cur || starting) stopProc('missing');
      if (alive.size === 0) setState('missing');
      return;
    }
    clearRelease();
    let target;
    try { target = parseUrl(cfg.live.haasUrl, serverPort()); } catch {
      if (cur || starting) stopProc('config');
      warn('event=haas-config-invalid');
      setState('error', 'HAAS_START_FAILED');
      return;
    }
    const runningUrl = cur ? cur.url : starting ? starting.url : null;
    if (runningUrl && runningUrl !== target.url) {
      info(`event=haas-switch reason=${reason}`);
      stopProc('switch');
      if (alive.size > 0) { pendingUrl = target; return; }
    }
    if (cur || starting || restartTimer) return;
    crashRestarts = 0;
    if (alive.size > 0) { pendingUrl = target; setState('stopping'); return; }
    startFlow(target, reason);
  }

  function restart() {
    if (closed) return { ok: false, code: 'SHUTTING_DOWN' };
    if (!wantedNow()) return { ok: false, code: 'HAAS_NOT_WANTED' };
    crashRestarts = 0;
    clearRestart();
    if (cur || starting) stopProc('manual');
    if (st.state === 'error' || st.state === 'external' || st.state === 'stopped' || st.state === 'stopping') {
      if (st.state !== 'stopping') setState('stopped');
    }
    sync('manual');
    return { ok: true };
  }

  function gate() {
    if (closed) return null;
    if (!haasSelected(cfgNow()) || !installed()) return null;
    if (st.state === 'ready' || st.state === 'external') return null;
    return waitReady();
  }

  function waitReady({ timeoutMs } = {}) {
    const fixed = Number.isFinite(timeoutMs) && timeoutMs >= 0;
    const idleMs = L.readyTimeoutMs + Math.max(0, ...(Array.isArray(L.restartDelaysMs) ? L.restartDelaysMs : [])) + WAIT_SLACK_MS;
    if (closed) return Promise.reject(new HaasHostError('SHUTTING_DOWN'));
    if (locked()) return Promise.reject(new HaasHostError('COMPONENT_MAINTENANCE'));
    if (!cur && !starting && !restartTimer && (st.state === 'stopped' || st.state === 'stopping')) sync('worker');
    return new Promise((resolve, reject) => {
      let done = false;
      let tm = null;
      const finish = (fn, v) => {
        if (done) return;
        done = true;
        clearTimeout(tm);
        events.removeListener('state', onState);
        events.removeListener('exit', check);
        fn(v);
      };
      const arm = (ms) => {
        clearTimeout(tm);
        tm = setTimeout(() => finish(reject, new HaasHostError('HAAS_NOT_READY')), ms);
        if (tm.unref) tm.unref();
      };
      function onState() { if (!fixed && !done) arm(idleMs); check(); }
      function check() {
        if (closed) { finish(reject, new HaasHostError('SHUTTING_DOWN')); return; }
        if (st.state === 'ready' || st.state === 'external') { finish(resolve); return; }
        if (st.state === 'error') { finish(reject, new HaasHostError(st.errorCode || 'HAAS_START_FAILED')); return; }
        if (st.state === 'missing') finish(reject, new HaasHostError('HAAS_MISSING'));
      }
      arm(fixed ? timeoutMs : idleMs);
      events.on('state', onState);
      events.on('exit', check);
      check();
    });
  }

  function status() {
    const base = { releaseInMs: null, installed: installed(), errorCode: null };
    if (releaseTimer && !wantedNow() && (cur || starting)) return { ...base, state: 'releasing', releaseInMs: Math.max(0, releaseEndsAt - Date.now()) };
    return { ...base, state: st.state, errorCode: st.errorCode };
  }

  async function waitStopped(ms = 5000) {
    const end = Date.now() + ms;
    while (alive.size > 0 && Date.now() < end) await new Promise((res) => setTimeout(res, 25));
    return alive.size === 0;
  }

  function stop(why = 'maintenance') {
    clearRelease();
    pendingUrl = null;
    stopProc(why);
  }

  async function close() {
    if (closed) return;
    clearRelease();
    clearRestart();
    pendingUrl = null;
    stopProc('shutdown');
    closed = true;
    events.emit('state', status());
    await waitStopped(5000);
  }

  return {
    sync, status, gate, waitReady, waitStopped, stop, restart, close, events,
    inUse: () => { try { return inUse() === true; } catch { return true; } },
    _alive: () => alive.size,
  };
}

module.exports = { HAAS_RELEASE_MS, DEFAULT_LIMITS, haasSelected, parseUrl, defaultCommand, createHaasHost };
