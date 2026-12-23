'use strict';
// 本機 PLaMo（llama-server）的常駐管理：由 server.js 持有，所有想用 PLaMo 的功能共用同一個行程（live-plamo.js 的管理器）。
//
// 規則（使用者改需求：載入／釋放跟著「功能選了 PLaMo 沒有」走，不跟直播字幕開關、會話走，避免一直載入釋放）：
// - plamoWanted(config) → 想用 PLaMo 的功能集合：models.webpage／selection／input／subtitles 是 'plamo' → 'webpage'…；
//   直播字幕：live.engine＝plamo → 'live'。只看模型／引擎的選擇、不看功能開關（關掉功能但仍選 PLaMo 也常駐）。
//   寫作輔助、人名對照表不提供 PLaMo（plans/imt-lite-plamo-all.md）。圖片翻譯只有漫畫本機路線用（'image'：image.enabled、
//   image.manga 開著、image.mangaEngine＝local 且 image.mangaTranslator＝plamo；這一項例外地看功能開關，見 plamoWanted）。
// - sync(reason)：伺服器啟動時、每次設定存檔後呼叫（每次都重新檢查執行檔與模型：管理器在 stopped／error 時 ensureStarted 會先查檔）。
//   集合非空 → 取消倒數、重設崩潰重啟次數、確保已載入（ensureStarted userInitiated：崩潰／載入失敗後的重試點，管理器在 ready／loading
//   時不會重開）；集合變空 → 倒數 releaseMs（PLAMO_SWITCH_RELEASE_MS＝60 秒），倒數期間又非空就取消（不重載），到期才停掉 llama-server。
//   改了模型大小（plamo.size）：集合非空且行程（載入中或已就緒）載入的不是設定要的模型 → 先停舊行程，舊行程確認結束後才以新模型
//   載入（不重疊佔顯示卡記憶體）；集合是空的（沒在用、倒數中）就不動，之後又有功能選 PLaMo 時才以新模型載入。
// - hold(name)／release(name)：功能「正在用」的計數（快速模式的直播字幕會話、每一筆 PLaMo 翻譯請求）。倒數到期時還有人在用 → 先不停，
//   最後一個 release 時若集合仍是空的才停。hold／release 本身不載入也不停。
// - touch()：請求用完後呼叫：集合是空的、行程還在、又沒在倒數 → 開始倒數（例如功能關掉後還有一筆舊請求把行程叫起來）。
// - 崩潰自動重啟（修訂 5）：管理器回報 error PLAMO_CRASHED 且集合非空 → 間隔遞增（restartDelaysMs，預設 1、3、9 秒）自動重啟，
//   最多 maxRestarts（3）次；超過就停在 error，下次設定存檔（sync）或手動「重新載入」（reload）才再試。穩定就緒 stableMs（5 分鐘）以上
//   再崩潰時次數重算。重啟等待期間 status() 回 loading。
// - waitReady({ signal, timeoutMs })：PLaMo 請求開始前等行程就緒（上限 30 秒）。stopped → 先叫 ensureStarted（不算使用者觸發）；
//   loading、等重啟 → 等；error（不會自動重啟的：缺檔、載入失敗、重啟用完）→ 立刻以該錯誤碼失敗；逾時 → PLAMO_NOT_READY。
// - status()：給設定頁的唯讀狀態 { state, releaseInMs, inUse, features, errorCode }。state：loaded（已載入）｜loading｜
//   releasing（沒有功能選 PLaMo、倒數中或等使用中的請求結束；releaseInMs＝剩餘毫秒，等使用中時 0）｜stopped｜error。
// - status() 的 stopping：已停掉、llama-server 行程還沒結束（仍佔顯示卡記憶體）。waitStopped(ms)：等行程結束（server.js 的立即釋放用）。
// - releaseNow()：設定頁的「立即釋放」。只有 releasing 且沒有人在用才停（回 { ok:true }）；否則回 { ok:false, code }
//   （PLAMO_NOT_RELEASING：還有功能選 PLaMo 或本來就沒載入；PLAMO_IN_USE：還有請求或會話在用）。
// - reload()：設定頁的「重新載入」（error 時）。集合非空才動作：重設重啟次數、ensureStarted userInitiated；否則 { ok:false, code:'PLAMO_NOT_WANTED' }。
// - close()：伺服器關閉時停掉並等行程結束。
// log 只印事件、毫秒數與功能名稱。

const PLAMO_SWITCH_RELEASE_MS = 60000;
const PLAMO_READY_WAIT_MS = 30000;
const DEFAULT_RESTART_DELAYS_MS = Object.freeze([1000, 3000, 9000]);
const PLAMO_MAX_RESTARTS = 3;
const PLAMO_STABLE_MS = 5 * 60 * 1000;

const ts = () => new Date().toISOString();
const defaultLog = { info: (...a) => console.log(...a), warn: (...a) => console.warn(...a) };

const isPlamo = (v) => v === 'plamo';

// 想用 PLaMo 的功能集合（由設定計算）
function plamoWanted(config) {
  const out = new Set();
  if (!config || typeof config !== 'object') return out;
  const m = config.models && typeof config.models === 'object' ? config.models : {};
  // 只看模型／引擎的選擇，不看功能開關（使用者規則：只要有一個選擇使用 PLaMo 就不釋放；開關由各功能的請求入口管）
  for (const k of ['webpage', 'selection', 'input', 'subtitles']) if (isPlamo(m[k])) out.add(k);
  const lv = config.live;
  if (lv && lv.engine === 'plamo') out.add('live');
  if (config.chat && config.chat.engine === 'plamo') out.add('chat');
  // 圖片翻譯的漫畫本機路線（plans/yakuru-manga-local.md）：只有本機路線真的會用到 PLaMo 時才算——圖片翻譯開著、漫畫頁開著、
  // 漫畫用本機、本機的翻譯選 PLaMo（漫畫路線關著或用 Claude 時這個選擇沒有作用，不讓它把 PLaMo 留在顯示卡上）
  const im = config.image;
  if (im && im.enabled !== false && im.manga !== false && im.mangaEngine === 'local' && im.mangaTranslator === 'plamo') out.add('image');
  return out;
}

class HostError extends Error {
  constructor(code) {
    super(code);
    this.name = 'PlamoError';
    this.code = code;
  }
}

// opts：plamo（live-plamo.js 的管理器）、getConfig、log、wanted（只供測試）、
//   limits { releaseMs, restartDelaysMs, maxRestarts, stableMs, readyWaitMs }（只供測試）、
//   maintenance()（components.js 的維護鎖：回 true＝正在安裝或移除 llama-server／PLaMo 模型 → sync 不動作、waitReady 立刻以
//     COMPONENT_MAINTENANCE 失敗；鎖放開時 server.js 會再 sync 一次。沒給這個選項＝和以前一樣）
function createPlamoHost({ plamo, getConfig, log = defaultLog, wanted = plamoWanted, limits = {}, maintenance } = {}) {
  const releaseMs = Number.isInteger(limits.releaseMs) && limits.releaseMs >= 0 ? limits.releaseMs : PLAMO_SWITCH_RELEASE_MS;
  const restartDelays = Array.isArray(limits.restartDelaysMs) && limits.restartDelaysMs.length ? limits.restartDelaysMs : DEFAULT_RESTART_DELAYS_MS;
  const maxRestarts = Number.isInteger(limits.maxRestarts) ? limits.maxRestarts : PLAMO_MAX_RESTARTS;
  const stableMs = Number.isInteger(limits.stableMs) ? limits.stableMs : PLAMO_STABLE_MS;
  const readyWaitMs = Number.isInteger(limits.readyWaitMs) ? limits.readyWaitMs : PLAMO_READY_WAIT_MS;
  const holds = new Map();   // 功能 → 使用中計數
  let timer = null;
  let deferred = false;      // 倒數到期時還有人在用：等最後一個 release 再停
  let timerEndsAt = 0;
  let closed = false;
  let restartTimer = null;   // 崩潰後等著自動重啟
  let crashRestarts = 0;     // 這一輪已自動重啟幾次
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

  // 設定要的模型路徑（plamo.size 或手動覆寫；管理器的 availability 算）；算不出 → null（不判斷切換）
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
      // 常駐中（載入中或已就緒）的行程不是設定要的模型（改了模型大小）→ 先停；下面的 ensureStarted 會等舊行程確認結束
      // 才以新模型啟動（管理器的 pendingStart，不讓兩個模型同時佔顯示卡記憶體）。沒有行程就不必停，啟動時本來就讀新設定
      const running = typeof plamo.modelPath === 'function' ? plamo.modelPath() : null;
      const desired = running ? desiredModel() : null;
      // 同時翻幾段（plamo.parallel）也一樣：格數只能在 llama-server 啟動時給，常駐中改了就先停再載入
      //（選了 PLaMo 的功能在，行程就不會閒置釋放；不重載的話新設定要等到重開伺服器才生效）
      const runningN = typeof plamo.parallel === 'function' ? plamo.parallel() : null;
      const desiredN = Number.isInteger(runningN) && typeof plamo.parallelOf === 'function' ? plamo.parallelOf(getConfig()) : null;
      if (running && desired && running !== desired) {
        info(`event=plamo-model-switch reason=${reason} features=${[...w].join(',')}`);
        plamo.stop('model-switch');
      } else if (Number.isInteger(runningN) && Number.isInteger(desiredN) && runningN !== desiredN) {
        info(`event=plamo-parallel-switch reason=${reason} from=${runningN} to=${desiredN}`);
        plamo.stop('model-switch'); // 同換模型大小：在途的推論回可重試的錯誤（live-plamo.js 的 PLAMO_SWITCHING）
      }
      const st = plamo.getStatus().state;
      if (st === 'stopped' || st === 'error') info(`event=plamo-load reason=${reason} features=${[...w].join(',')}`);
      plamo.ensureStarted({ userInitiated: true });
      return;
    }
    clearRestart();
    armRelease();
  }

  // 崩潰自動重啟（管理器自己不重啟）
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

  // 直播會話開著沒（hold('live') 到 release('live')）告訴排程層：多格時它留一格給直播（管理器沒有這個方法就不通知）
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

  // 等就緒（PLaMo 請求開始前）。signal 中止 → 以 TIMEOUT（reason 'TIMEOUT'）或 CANCELLED 失敗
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
        // loading、stopped（舊行程收尾中、等著啟動）、等自動重啟 → 繼續等
      }
      const onAbort = () => finish(reject, new HostError(signal && signal.reason === 'TIMEOUT' ? 'TIMEOUT' : 'CANCELLED'));
      if (signal) {
        if (signal.aborted) { onAbort(); return; }
        signal.addEventListener('abort', onAbort, { once: true });
      }
      tm = setTimeout(() => finish(reject, new HostError('PLAMO_NOT_READY')), timeoutMs);
      if (tm.unref) tm.unref();
      if (plamo.events && typeof plamo.events.on === 'function') plamo.events.on('state', check);
      // 等自動重啟的期間沒有狀態事件可聽也要能醒：每 200 毫秒再看一次
      const poll = () => { if (done) return; check(); if (!done) { const t = setTimeout(poll, 200); if (t.unref) t.unref(); } };
      poll();
    });
  }

  // 還沒結束的 llama-server 行程數（管理器有 stats 才算；停掉後要等它歸零才算真的釋放了顯示卡記憶體）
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
    // slots：已載入的行程實際同時翻幾段。slotsReduced：比這個行程啟動時設定要的少（顯示卡記憶體不夠退回 1 格、或 llama-server
    // 不支援多格）——設定頁據此加一行說明（和啟動時要的比，不和現在的設定比：剛改設定、還沒重新載入完的瞬間不會誤報）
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
  // 等 llama-server 行程確認結束（最多 ms 毫秒）：結束了回 true；逾時回 false（status 這時是 stopping）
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
    // 已載入但實際格數比啟動時要的少（載入失敗退回 1 格、或 /props 檢查沒過）：先停，下面的 ensureStarted 等舊行程確認結束後
    // 照設定的格數重新載入——退回 1 格之後要回到多格只有這條路（存設定不會重載，免得記憶體真的不夠時一直重試）
    const want = typeof plamo.parallel === 'function' ? plamo.parallel() : null;
    const slots = typeof plamo.slots === 'function' ? plamo.slots() : null;
    if (Number.isInteger(want) && Number.isInteger(slots) && slots < want) {
      info(`event=plamo-parallel-retry from=${slots} to=${want}`);
      plamo.stop('model-switch'); // 在途的推論回可重試的錯誤（同換模型大小）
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
