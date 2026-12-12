'use strict';
// Claude Code 的可用狀態與「暫時改用別的引擎」（plans/yakuru-claude-onboarding.md）。
//
// - effectiveEngine(task, configured, state, plamoReady)：純函式。只有設定的是 Claude、而且狀態是「沒裝」（missing）或
//   「沒登入」（not-logged-in）時才換：網頁翻譯 → Google；反白、輸入框、影片字幕、直播字幕 → 本機模型可用就 PLaMo；
//   其他（寫作輔助、圖片翻譯、人名對照表）沒有替代引擎，回原值（呼叫端再依狀態回 CLAUDE_NOT_FOUND／CLAUDE_NOT_LOGGED_IN）。
//   額度用完、網路斷線、自檢不過（unusable）都不換。不改設定檔。
//   使用者自己選的 Google（models.<用途>＝'google'、live.engine＝'google'，plans/yakuru-google-all-tasks.md）不算 Claude、也不算備援：
//   原樣回 'google'，不會因為 Claude 不能用而被換走；反過來，設定是 Claude 的反白、輸入框、字幕、直播、寫作也不會被自動換成 Google。
// - createClaudeState({ probe, ... })：狀態機。「最後確認的狀態」與「探測中」分開存：
//   state：null（還沒確認過）｜'ok'｜'missing'｜'not-logged-in'｜'unusable'；since：狀態最後一次改變的時間；probing：探測中。
//   探測（probe() → 上面四種之一）：逾時 probeTimeoutMs（30 秒）算 unusable；同時到來的自動／手動探測合併成一次；
//   探測中的請求照最後確認的狀態分派（不因為探測而改走 Claude）。
//   touch()：有功能請求進來時呼叫——狀態不是 ok（含還沒確認過以外的三種）、沒在探測、距上次探測超過 retryAfterMs（60 秒）
//   才探測一次；沒請求就不輪詢。回這次（或正在跑的）探測的 promise，沒探測回 null（GET /api/settings?claude=fresh 要等它）。recheck()：設定頁「重新檢查」，立即探測（合併規則同上），回探測後的快照。
//   markNotLoggedIn()：任何 Claude 路線讀到「沒登入」的外殼時呼叫，立刻改成 not-logged-in（不等探測）。

const { ALLOWED_MODELS, PLAMO_MODEL, GOOGLE_MODEL } = require('./config');

const STATES = Object.freeze(['ok', 'missing', 'not-logged-in', 'unusable']);
const UNAVAILABLE = new Set(['missing', 'not-logged-in']);
// 有本機模型時可以改用 PLaMo 的功能（網頁另外改 Google；寫作、圖片、人名對照表沒有替代引擎）。
// 使用者自己選的 Google 不算備援，也不會因 Claude 不可用而換走（isClaude 為 false → effectiveEngine 原樣回）
const PLAMO_FALLBACK_TASKS = Object.freeze(['selection', 'input', 'subtitles', 'live']);
const FALLBACK_TASKS = Object.freeze(['webpage', ...PLAMO_FALLBACK_TASKS]);
const RETRY_AFTER_MS = 60000;
const PROBE_TIMEOUT_MS = 30000;

// 直播字幕的設定值是 live.engine（'claude'｜'plamo'｜'google'）；其他功能是 models.<用途>（Claude 模型名、'plamo'、'google'）
const isClaude = (v) => v === 'claude' || ALLOWED_MODELS.includes(v);

function effectiveEngine(task, configured, state, plamoReady) {
  if (!isClaude(configured) || !UNAVAILABLE.has(state)) return configured;
  if (task === 'webpage') return GOOGLE_MODEL;
  if (PLAMO_FALLBACK_TASKS.includes(task) && plamoReady === true) return PLAMO_MODEL;
  return configured;
}

const ts = () => new Date().toISOString();
const defaultLog = { info: (...a) => console.log(...a), warn: (...a) => console.warn(...a) };

function createClaudeState({
  probe, initial = null, retryAfterMs = RETRY_AFTER_MS, probeTimeoutMs = PROBE_TIMEOUT_MS,
  now = Date.now, log = defaultLog, onChange,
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
    log.info(`[yakuru] ${ts()} Claude Code 狀態 ${prev || '未確認'} → ${next}（${why}）`);
    if (typeof onChange === 'function') {
      try { onChange(next, prev); } catch { /* 不影響狀態 */ }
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
    // 啟動時的第一次確認（不算「有請求」，間隔規則照常從這次起算）
    start: () => runProbe('startup'),
    touch() {
      if (closed || state === null || state === 'ok') return null;
      if (inflight) return inflight;
      if (now() - lastProbeAt < retryAfterMs) return null;
      return runProbe('auto');
    },
    recheck: () => (closed ? Promise.resolve(snapshot()) : runProbe('recheck')),
    markNotLoggedIn() { set('not-logged-in', 'Claude 回報沒登入'); },
    // 進行中的探測（關機時等它）；沒有回 null
    pending: () => inflight,
    close() { closed = true; },
  };
}

module.exports = {
  STATES, PLAMO_FALLBACK_TASKS, FALLBACK_TASKS, RETRY_AFTER_MS, PROBE_TIMEOUT_MS,
  isClaude, effectiveEngine, createClaudeState,
};
