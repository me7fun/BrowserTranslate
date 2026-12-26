'use strict';
// Claude Code 的可用狀態與「暫時改用別的引擎」（plans/yakuru-claude-onboarding.md）。
// 使用者自己選的 Google（models.<用途>＝'google'、live.engine＝'google'，plans/yakuru-google-all-tasks.md）不算 Claude、也不算備援，原樣回 'google'。

const { ALLOWED_MODELS, PLAMO_MODEL, GOOGLE_MODEL, providerOfModel } = require('./config');

const STATES = Object.freeze(['ok', 'missing', 'not-logged-in', 'unusable']);
const UNAVAILABLE = new Set(['missing', 'not-logged-in']);
const PLAMO_FALLBACK_TASKS = Object.freeze(['selection', 'input', 'subtitles', 'live']);
const FALLBACK_TASKS = Object.freeze(['webpage', ...PLAMO_FALLBACK_TASKS, 'image']);
const RETRY_AFTER_MS = 60000;
const PROBE_TIMEOUT_MS = 30000;

const isClaude = (v) => v === 'claude' || ALLOWED_MODELS.includes(v);

function effectiveEngine(task, configured, state, localReady) {
  if (!(isClaude(configured) || providerOfModel(configured)) || !UNAVAILABLE.has(state)) return configured;
  if (task === 'webpage') return GOOGLE_MODEL;
  if (task === 'image') return isClaude(configured) && localReady === true ? GOOGLE_MODEL : configured;
  if (PLAMO_FALLBACK_TASKS.includes(task) && localReady === true) return PLAMO_MODEL;
  return configured;
}

const ts = () => new Date().toISOString();
const defaultLog = { info: (...a) => console.log(...a), warn: (...a) => console.warn(...a) };

function createClaudeState({
  probe, initial = null, retryAfterMs = RETRY_AFTER_MS, probeTimeoutMs = PROBE_TIMEOUT_MS,
  now = Date.now, log = defaultLog, onChange, name = 'Claude Code',
} = {}) {
  let state = STATES.includes(initial) ? initial : null;
  let since = now();
  let lastProbeAt = -Infinity;
  let inflight = null;
  let closed = false;

  const snapshot = () => ({ state, since, probing: inflight !== null });

  function set(next, why) {
    if (closed || next === state) return;
    const prev = state;
    state = next;
    since = now();
    log.info(`[yakuru] ${ts()} ${name} 狀態 ${prev || '未確認'} → ${next}（${why}）`);
    if (typeof onChange === 'function') {
      try { onChange(next, prev); } catch { }
    }
  }

  function runProbe(reason) {
    if (inflight) return inflight;
    lastProbeAt = now();
    const p = (async () => {
      let next;
      let timer = null;
      try {
        next = await Promise.race([
          Promise.resolve().then(() => probe(reason)),
          new Promise((resolve) => { timer = setTimeout(() => resolve('timeout'), probeTimeoutMs); if (timer.unref) timer.unref(); }),
        ]);
      } catch {
        next = 'unusable';
      } finally {
        clearTimeout(timer);
      }
      const why = next === 'timeout' ? `探測超過 ${probeTimeoutMs / 1000} 秒` : `探測（${reason}）`;
      if (!STATES.includes(next)) next = 'unusable';
      set(next, why);
      return snapshot();
    })();
    inflight = p;
    p.finally(() => { if (inflight === p) { inflight = null; lastProbeAt = now(); } });
    return p;
  }

  return {
    get: snapshot,
    start: () => runProbe('startup'),
    touch() {
      if (closed || state === null || state === 'ok') return null;
      if (inflight) return inflight;
      if (now() - lastProbeAt < retryAfterMs) return null;
      return runProbe('auto');
    },
    recheck: () => (closed ? Promise.resolve(snapshot()) : runProbe('recheck')),
    markNotLoggedIn() { set('not-logged-in', 'Claude 回報沒登入'); },
    mark(next, why) { if (STATES.includes(next)) set(next, why); },
    pending: () => inflight,
    close() { closed = true; },
  };
}

module.exports = {
  STATES, PLAMO_FALLBACK_TASKS, FALLBACK_TASKS, RETRY_AFTER_MS, PROBE_TIMEOUT_MS,
  isClaude, effectiveEngine, createClaudeState,
};
