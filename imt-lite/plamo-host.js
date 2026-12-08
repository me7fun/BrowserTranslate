'use strict';
// 本機 PLaMo（llama-server）的常駐管理：由 server.js 持有，所有想用 PLaMo 的功能共用同一個行程（live-plamo.js 的管理器）。
//
// 規則（使用者改需求：載入／釋放跟著「功能選了 PLaMo 沒有」走，不跟直播字幕開關、會話走，避免一直載入釋放）：
// - plamoWanted(config) → 想用 PLaMo 的功能集合（目前只有直播字幕：live.enabled 且 live.engine＝plamo → 'live'）。
//   之後網頁、反白、輸入框、影片字幕等功能也能選 PLaMo 時，只要在這個函式裡加上各自的判斷。
// - sync(reason)：伺服器啟動時、每次設定存檔後呼叫。集合非空 → 取消倒數、確保已載入（ensureStarted userInitiated：
//   崩潰／載入失敗後的重試點之一，管理器在 ready／loading 時不會重開）；集合變空 → 倒數 releaseMs（PLAMO_SWITCH_RELEASE_MS＝60 秒），
//   倒數期間又非空就取消（不重載），到期才停掉 llama-server。
// - hold(name)／release(name)：功能「正在用」的計數（例如快速模式的直播字幕會話）。倒數到期時還有人在用 → 先不停，最後一個 release 時
//   若集合仍是空的才停。hold／release 本身不載入也不停（會話開始結束不影響常駐）。
// - 崩潰：沿用管理器的錯誤處理（不自動重啟、換埠重試一次的限制）；集合仍非空時，下一次 sync（設定再存一次）或功能自己的
//   ensureStarted（例如直播字幕會話開始）才重試。
// - status()：給設定頁的唯讀狀態 { state, releaseInMs, inUse, features, errorCode }。state：loaded（已載入）｜loading｜
//   releasing（沒有功能選 PLaMo、倒數中或等使用中的會話結束；releaseInMs＝剩餘毫秒，等會話時 0）｜stopped｜error。
// - releaseNow()：設定頁的「立即釋放」。只有 releasing 且沒有人在用才停（回 { ok:true }）；否則回 { ok:false, code }
//   （PLAMO_NOT_RELEASING：還有功能選 PLaMo 或本來就沒載入；PLAMO_IN_USE：會話還在用）。
// - close()：伺服器關閉時停掉並等行程結束。
// log 只印事件、毫秒數與功能名稱。

const PLAMO_SWITCH_RELEASE_MS = 60000;

const ts = () => new Date().toISOString();
const defaultLog = { info: (...a) => console.log(...a), warn: (...a) => console.warn(...a) };

// 想用 PLaMo 的功能集合（由設定計算）
function plamoWanted(config) {
  const out = new Set();
  const lv = config && config.live;
  if (lv && lv.enabled === true && lv.engine === 'plamo') out.add('live');
  return out;
}

// opts：plamo（live-plamo.js 的管理器）、getConfig、log、wanted（只供測試）、limits { releaseMs }（只供測試）
function createPlamoHost({ plamo, getConfig, log = defaultLog, wanted = plamoWanted, limits = {} } = {}) {
  const releaseMs = Number.isInteger(limits.releaseMs) && limits.releaseMs >= 0 ? limits.releaseMs : PLAMO_SWITCH_RELEASE_MS;
  const holds = new Map();   // 功能 → 使用中計數
  let timer = null;
  let deferred = false;      // 倒數到期時還有人在用：等最後一個 release 再停
  let timerEndsAt = 0;
  let closed = false;
  const info = (msg) => log.info(`[imt-lite] ${ts()} PLaMo task=plamo ${msg}`);

  const inUse = () => [...holds.values()].some((n) => n > 0);
  const wantedNow = () => wanted(getConfig());

  function stopUnused() {
    info('event=plamo-release reason=unused');
    plamo.stop('unused');
  }

  function sync(reason = 'settings') {
    if (closed) return;
    const w = wantedNow();
    if (w.size) {
      deferred = false;
      if (timer) { clearTimeout(timer); timer = null; info('event=plamo-release-cancel'); }
      const st = plamo.getStatus().state;
      if (st === 'stopped' || st === 'error') info(`event=plamo-load reason=${reason} features=${[...w].join(',')}`);
      plamo.ensureStarted({ userInitiated: true });
      return;
    }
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

  function hold(name) {
    holds.set(name, (holds.get(name) || 0) + 1);
  }

  function release(name) {
    const n = (holds.get(name) || 0) - 1;
    if (n > 0) holds.set(name, n); else holds.delete(name);
    if (deferred && !inUse() && !closed) {
      deferred = false;
      if (!wantedNow().size) stopUnused();
    }
  }

  function status() {
    const p = plamo.getStatus();
    const features = [...wantedNow()];
    const base = { releaseInMs: null, inUse: inUse(), features, errorCode: null };
    if (p.state === 'stopped') return { ...base, state: 'stopped' };
    if (!features.length && (timer || deferred)) return { ...base, state: 'releasing', releaseInMs: timer ? Math.max(0, timerEndsAt - Date.now()) : 0 };
    if (p.state === 'error') return { ...base, state: 'error', errorCode: p.errorCode || null };
    if (p.state === 'loading') return { ...base, state: 'loading' };
    return { ...base, state: 'loaded' };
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

  async function close() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    timer = null;
    await plamo.close();
  }

  return {
    sync, hold, release, close, status, releaseNow,
    wanted: () => [...wantedNow()],
    _timer: () => timer !== null,
  };
}

module.exports = { PLAMO_SWITCH_RELEASE_MS, plamoWanted, createPlamoHost };
