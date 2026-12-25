'use strict';
//
// 寫作輔助、人名對照表不提供 PLaMo（plans/imt-lite-plamo-all.md）。圖片翻譯要 image.enabled 沒關、而且 image.translator＝plamo 才算想用 PLaMo（見 plamoWanted）。

const PLAMO_SWITCH_RELEASE_MS = 60000;
const PLAMO_READY_WAIT_MS = 30000;
const DEFAULT_RESTART_DELAYS_MS = Object.freeze([1000, 3000, 9000]);
const PLAMO_MAX_RESTARTS = 3;
const PLAMO_STABLE_MS = 5 * 60 * 1000;

const ts = () => new Date().toISOString();
const defaultLog = { info: (...a) => console.log(...a), warn: (...a) => console.warn(...a) };

const isPlamo = (v) => v === 'plamo';

function plamoWanted(config) {
  const out = new Set();
  if (!config || typeof config !== 'object') return out;
  const m = config.models && typeof config.models === 'object' ? config.models : {};
  for (const k of ['webpage', 'selection', 'input', 'subtitles']) if (isPlamo(m[k])) out.add(k);
  const lv = config.live;
  if (lv && lv.engine === 'plamo') out.add('live');
  if (config.chat && config.chat.engine === 'plamo') out.add('chat');
  // 圖片翻譯關著就不佔顯示卡（plans/yakuru-image-one-pipeline.md）
  const im = config.image;
  if (im && im.enabled !== false && isPlamo(im.translator)) out.add('image');
  return out;
}

class HostError extends Error {
  constructor(code) {
    super(code);
    this.name = 'PlamoError';
    this.code = code;
  }
}

function createPlamoHost({ plamo, getConfig, log = defaultLog, wanted = plamoWanted, limits = {}, maintenance } = {}) {
  const releaseMs = Number.isInteger(limits.releaseMs) && limits.releaseMs >= 0 ? limits.releaseMs : PLAMO_SWITCH_RELEASE_MS;
  const restartDelays = Array.isArray(limits.restartDelaysMs) && limits.restartDelaysMs.length ? limits.restartDelaysMs : DEFAULT_RESTART_DELAYS_MS;
  const maxRestarts = Number.isInteger(limits.maxRestarts) ? limits.maxRestarts : PLAMO_MAX_RESTARTS;
  const stableMs = Number.isInteger(limits.stableMs) ? limits.stableMs : PLAMO_STABLE_MS;
  const readyWaitMs = Number.isInteger(limits.readyWaitMs) ? limits.readyWaitMs : PLAMO_READY_WAIT_MS;
  const holds = new Map();
  let timer = null;
  let deferred = false;
  let timerEndsAt = 0;
  let closed = false;
  let restartTimer = null;
  let crashRestarts = 0;
  let readyAt = 0;
  const info = (msg) => log.info(`[yakuru] ${ts()} PLaMo task=plamo ${msg}`);

  const inUse = () => [...holds.values()].some((n) => n > 0);
  const locked = () => typeof maintenance === 'function' && maintenance() === true;
  const wantedNow = () => wanted(getConfig());

  function stopUnused() {
    info('event=plamo-release reason=unused');
    plamo.stop('unused');
  }

  function clearRestart() {
    if (restartTimer) { clearTimeout(restartTimer); restartTimer = null; }
  }

  function armRelease() {
    if (timer || deferred || plamo.getStatus().state === 'stopped') return;
    info(`event=plamo-release-armed afterMs=${releaseMs}`);
    timerEndsAt = Date.now() + releaseMs;
    timer = setTimeout(() => {
      timer = null;
      if (closed || wantedNow().size) return;
      if (inUse()) { deferred = true; info('event=plamo-release-deferred'); return; }
      stopUnused();
    }, releaseMs);
    if (timer.unref) timer.unref();
  }

  function desiredModel() {
    try {
      const a = typeof plamo.availability === 'function' ? plamo.availability(getConfig()) : null;
      return a && typeof a.modelPath === 'string' && a.modelPath ? a.modelPath : null;
    } catch { return null; }
  }

  function sync(reason = 'settings') {
    if (closed) return;
    if (locked()) { info(`event=plamo-maintenance reason=${reason}`); return; }
    const w = wantedNow();
    if (w.size) {
      deferred = false;
      if (timer) { clearTimeout(timer); timer = null; info('event=plamo-release-cancel'); }
      crashRestarts = 0;
      clearRestart();
      const running = typeof plamo.modelPath === 'function' ? plamo.modelPath() : null;
      const desired = running ? desiredModel() : null;
      const runningN = typeof plamo.parallel === 'function' ? plamo.parallel() : null;
      const desiredN = Number.isInteger(runningN) && typeof plamo.parallelOf === 'function' ? plamo.parallelOf(getConfig()) : null;
      if (running && desired && running !== desired) {
        info(`event=plamo-model-switch reason=${reason} features=${[...w].join(',')}`);
        plamo.stop('model-switch');
      } else if (Number.isInteger(runningN) && Number.isInteger(desiredN) && runningN !== desiredN) {
        info(`event=plamo-parallel-switch reason=${reason} from=${runningN} to=${desiredN}`);
        plamo.stop('model-switch');
      }
      const st = plamo.getStatus().state;
      if (st === 'stopped' || st === 'error') info(`event=plamo-load reason=${reason} features=${[...w].join(',')}`);
      plamo.ensureStarted({ userInitiated: true });
      return;
    }
    clearRestart();
    armRelease();
  }

  function onState(s) {
    if (closed || !s) return;
    if (s.state === 'ready') { readyAt = Date.now(); return; }
    if (s.state !== 'error' || s.errorCode !== 'PLAMO_CRASHED' || restartTimer) return;
    if (!wantedNow().size) return;
    if (readyAt && Date.now() - readyAt >= stableMs) crashRestarts = 0;
    readyAt = 0;
    if (crashRestarts >= maxRestarts) { info(`event=plamo-restart-giveup restarts=${crashRestarts}`); return; }
    const delay = restartDelays[Math.min(crashRestarts, restartDelays.length - 1)];
    crashRestarts += 1;
    info(`event=plamo-restart-armed attempt=${crashRestarts} afterMs=${delay}`);
    restartTimer = setTimeout(() => {
      restartTimer = null;
      if (closed || !wantedNow().size) return;
      info(`event=plamo-restart attempt=${crashRestarts}`);
      plamo.ensureStarted({ userInitiated: true });
    }, delay);
    if (restartTimer.unref) restartTimer.unref();
  }
  if (plamo && plamo.events && typeof plamo.events.on === 'function') plamo.events.on('state', onState);

  function notifyLive() {
    if (plamo && typeof plamo.setLiveActive === 'function') plamo.setLiveActive((holds.get('live') || 0) > 0);
  }

  function hold(name) {
    holds.set(name, (holds.get(name) || 0) + 1);
    if (name === 'live') notifyLive();
  }

  function release(name) {
    const n = (holds.get(name) || 0) - 1;
    if (n > 0) holds.set(name, n); else holds.delete(name);
    if (name === 'live') notifyLive();
    if (deferred && !inUse() && !closed) {
      deferred = false;
      if (!wantedNow().size) stopUnused();
    }
  }

  function touch() {
    if (closed || wantedNow().size) return;
    armRelease();
  }

  function waitReady({ signal = null, timeoutMs = readyWaitMs } = {}) {
    if (closed) return Promise.reject(new HostError('SHUTTING_DOWN'));
    if (locked()) return Promise.reject(new HostError('COMPONENT_MAINTENANCE'));
    const s0 = plamo.getStatus();
    if (s0.state === 'stopped' || (s0.state === 'error' && s0.errorCode === 'COMPONENT_MAINTENANCE')) plamo.ensureStarted();
    return new Promise((resolve, reject) => {
      let done = false;
      let tm = null;
      const finish = (fn, v) => {
        if (done) return;
        done = true;
        clearTimeout(tm);
        if (plamo.events && typeof plamo.events.removeListener === 'function') plamo.events.removeListener('state', check);
        if (signal) signal.removeEventListener('abort', onAbort);
        fn(v);
      };
      function check() {
        if (closed) { finish(reject, new HostError('SHUTTING_DOWN')); return; }
        const st = plamo.getStatus();
        if (st.state === 'ready') { finish(resolve); return; }
        if (st.state === 'error' && !restartTimer) finish(reject, new HostError(st.errorCode || 'PLAMO_LOAD_FAILED'));
      }
      const onAbort = () => finish(reject, new HostError(signal && signal.reason === 'TIMEOUT' ? 'TIMEOUT' : 'CANCELLED'));
      if (signal) {
        if (signal.aborted) { onAbort(); return; }
        signal.addEventListener('abort', onAbort, { once: true });
      }
      tm = setTimeout(() => finish(reject, new HostError('PLAMO_NOT_READY')), timeoutMs);
      if (tm.unref) tm.unref();
      if (plamo.events && typeof plamo.events.on === 'function') plamo.events.on('state', check);
      const poll = () => { if (done) return; check(); if (!done) { const t = setTimeout(poll, 200); if (t.unref) t.unref(); } };
      poll();
    });
  }

  const procAlive = () => {
    const s = typeof plamo.stats === 'function' ? plamo.stats() : null;
    return s && Number.isFinite(s.alive) ? s.alive : 0;
  };

  function status() {
    const p = plamo.getStatus();
    const features = [...wantedNow()];
    const base = { releaseInMs: null, inUse: inUse(), features, errorCode: null };
    if (p.state === 'stopped') return { ...base, state: procAlive() > 0 ? 'stopping' : 'stopped' };
    if (!features.length && (timer || deferred)) return { ...base, state: 'releasing', releaseInMs: timer ? Math.max(0, timerEndsAt - Date.now()) : 0 };
    if (p.state === 'error' && restartTimer) return { ...base, state: 'loading' };
    if (p.state === 'error') return { ...base, state: 'error', errorCode: p.errorCode || null };
    if (p.state === 'loading') return { ...base, state: 'loading' };
    const slots = typeof plamo.slots === 'function' ? plamo.slots() : null;
    const want = typeof plamo.parallel === 'function' ? plamo.parallel() : null;
    if (!Number.isInteger(slots)) return { ...base, state: 'loaded' };
    return { ...base, state: 'loaded', slots, ...(Number.isInteger(want) && slots < want ? { slotsReduced: true } : {}) };
  }

  function releaseNow() {
    const st = status();
    if (st.state !== 'releasing') return { ok: false, code: 'PLAMO_NOT_RELEASING' };
    if (st.inUse) return { ok: false, code: 'PLAMO_IN_USE' };
    clearTimeout(timer);
    timer = null;
    deferred = false;
    info('event=plamo-release reason=manual');
    plamo.stop('manual');
    return { ok: true };
  }
  async function waitStopped(ms = 5000) {
    const end = Date.now() + ms;
    while (procAlive() > 0 && Date.now() < end) await new Promise((res) => setTimeout(res, 25));
    return procAlive() === 0;
  }

  function reload() {
    if (closed) return { ok: false, code: 'SHUTTING_DOWN' };
    const w = wantedNow();
    if (!w.size) return { ok: false, code: 'PLAMO_NOT_WANTED' };
    crashRestarts = 0;
    clearRestart();
    info(`event=plamo-load reason=manual features=${[...w].join(',')}`);
    const want = typeof plamo.parallel === 'function' ? plamo.parallel() : null;
    const slots = typeof plamo.slots === 'function' ? plamo.slots() : null;
    if (Number.isInteger(want) && Number.isInteger(slots) && slots < want) {
      info(`event=plamo-parallel-retry from=${slots} to=${want}`);
      plamo.stop('model-switch');
    }
    plamo.ensureStarted({ userInitiated: true });
    return { ok: true };
  }

  async function close() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    timer = null;
    clearRestart();
    await plamo.close();
  }

  return {
    sync, hold, release, touch, waitReady, close, status, releaseNow, waitStopped, reload,
    wanted: () => [...wantedNow()],
    _timer: () => timer !== null,
    _restartPending: () => restartTimer !== null,
  };
}

module.exports = {
  PLAMO_SWITCH_RELEASE_MS, PLAMO_READY_WAIT_MS, PLAMO_MAX_RESTARTS, DEFAULT_RESTART_DELAYS_MS,
  plamoWanted, createPlamoHost,
};
