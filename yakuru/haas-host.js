'use strict';
// 伺服器自己開的 Haas-ja 語音辨識服務（speech.cpp 的 speech serve）：從設定頁「環境」裝了 haas-ja 元件之後才有
//（plans/yakuru-components-memory.md 的 A133、修訂 R1–R4、R10）。由 server.js 持有；真正送音訊的仍是直播字幕的 worker。
//
// 規則（和 plamo-host.js 一樣看「選了沒」、不看會話）：
// - 想用＝live.enabled 是 true、live.asrEngine 是 'haas'，而且受管的 speech.exe＋speech.dll＋模型檔都在（component-paths.js 的 haasFiles）。
//   沒裝 → 不啟動（status 回 missing／stopped），使用者自己開的 speech 照舊可用（舊用法完全不變）。
// - sync(reason)：伺服器啟動時、每次設定存檔後、元件維護鎖放開後呼叫。想用 → 取消倒數、確保在跑（error 時也在這裡重試）；
//   不想用 → 倒數 releaseMs（60 秒）才停，倒數中又選回來就取消；直播字幕正在用 Haas（inUse()）時先不停，每 5 秒再看一次。
// - 啟動前先問那個埠（live.haasUrl；live-haas.probe 的 force，不用快取）：
//   有服務而且 /v1/models 有設定的模型名 → 當成使用者自己開的（external），不啟動自己的；
//   有回應但不是相容的服務，或連得上卻不回 → HAAS_PORT_IN_USE，不啟動、不重試（請改 config.json 的 live.haasUrl 埠或關掉那個程式）；
//   沒人聽 → 啟動受管的。live.haasModel 不是內建的 Haas-ja-v1.0（受管的只提供這個名稱）→ HAAS_MODEL_MISMATCH，不啟動。
// - 命令列：speech serve <受管模型檔的絕對路徑> --host <127.0.0.1 或 ::1，跟 live.haasUrl> --port <埠>（給路徑就不會去 Hugging Face 抓檔；
//   不帶 --no-warmup、--device）＋實例 marker：--cors-origin http://<marker>.invalid（instance.js 的 hasMarker 認得；speech serve
//   不收不認得的旗標）。R4 退路：帶 marker 的那次還沒就緒就以結束碼 2（命令列不接受）結束 → 不帶 marker 馬上再試一次；
//   這次就緒（或至少不是又以 2 結束）→ 這個伺服器行程之後都不帶（log 一行；之後留下的孤兒行程只能靠正常關閉清理）；
//   不帶也以 2 結束 → 不是 marker 的問題，恢復帶 marker，照常 HAAS_START_FAILED。
//   環境帶 SPEECH_NO_UPDATE_CHECK=1（不連網查更新）、SPEECH_MODEL_DIR＝<根目錄>\haas\models（不會寫進使用者自己的快取）。
//   不經 shell；stdout 讀掉丟棄、stderr 只留前 300 字（根目錄換成 <root>），啟動失敗時寫一行 log。
// - 就緒：輪詢 GET /health 是 200、GET /v1/models 有模型名（readyTimeoutMs）。還沒就緒就結束或逾時 → HAAS_START_FAILED（殺樹、不自動重試）。
// - 就緒後意外結束 → 想用的話自動重啟，間隔 1、3、9 秒，最多 3 次；超過停在 error HAAS_CRASHED，下次設定存檔（sync）或 restart() 才再試。
// - 改了 live.haasUrl（埠或主機）→ 先停舊行程，確認結束後才以新位址啟動（不重疊）。
// - waitReady({ timeoutMs })：worker 以 Haas 引擎啟動前等受管服務就緒（live-whisper.js 的 haasGate）。ready／external → 放行；
//   error → 立刻以該錯誤碼失敗；starting（含暖機、當掉後等著重啟）→ 一直等，由 host 自己的啟動上限（readyTimeoutMs）決定成敗，
//   不另設比它短的上限（第一次啟動顯示卡要編譯，可能超過 30 秒）。沒給 timeoutMs 時只有一個保底：狀態超過
//   readyTimeoutMs＋最長重啟間隔＋15 秒都沒變（例如舊行程收不掉）→ HAAS_NOT_READY；給了 timeoutMs（測試用）→ 照那個毫秒數逾時。
//   gate()：現在需不需要等（回 null＝不用等，照舊直接啟動 worker）。
// - status()：{ state, errorCode, releaseInMs, installed }。state：stopped｜missing｜starting｜ready｜external｜releasing｜stopping｜error。
// - 維護鎖（安裝或移除 haas-ja 期間）：sync 不動作、waitReady 立刻 COMPONENT_MAINTENANCE；stop()＋waitStopped() 由元件工作呼叫。
// - close()：伺服器關閉時停掉並等行程結束。log 只印事件、埠、毫秒數與錯誤碼。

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
const WAIT_SLACK_MS = 15000;  // waitReady 的保底：host 的上限之外再多給的（先問埠、殺舊行程等）
const DEFAULT_LIMITS = Object.freeze({
  releaseMs: HAAS_RELEASE_MS,
  readyTimeoutMs: 120000,     // 第一次啟動時顯示卡驅動要編譯運算核心（暖機），給長一點
  pollMs: 250,
  connectTimeoutMs: 800,      // 「埠有沒有人聽」的連線測試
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

// 想用 Haas 的設定（不看元件裝了沒）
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

// 有沒有人在這個位址聽（連得上＝有）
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

// GET <url>/health 回 200 → true（不跟隨轉址、不走代理）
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

// 正式的命令列（測試可整個換掉：command(ctx) → { command, args }）
function defaultCommand({ exe, model, host, port, marker }) {
  return {
    command: exe,
    args: ['serve', model, '--host', host, '--port', String(port), ...(marker ? ['--cors-origin', `http://${marker}.invalid`] : [])],
  };
}

// opts：getConfig、root（元件根目錄；沒有＝永遠是「沒裝」）、serverPort()（伺服器自己的埠，位址驗證用）、childMarker()（實例 marker；
//   有給這個選項但回空值 → 不啟動）、maintenance()（回 true＝正在安裝或移除 haas-ja）、inUse()（直播字幕正在用 Haas）、track（server 的
//   children）、killTree、env（額外環境變數，只供測試）、log、limits、command、probe、portBusy、health、files（只供測試）
function createHaasHost({
  getConfig, root = null, serverPort = () => undefined, childMarker, maintenance, inUse = () => false, track, killTree = claude.killTree,
  env, log = defaultLog, limits = {}, command = defaultCommand, probe = liveHaas.probe, portBusy = defaultPortBusy, health = defaultHealth,
  files = () => haasFiles(root),
} = {}) {
  const L = { ...DEFAULT_LIMITS, ...limits };
  const events = new EventEmitter();
  events.setMaxListeners(50);
  let st = { state: 'stopped', errorCode: null };
  let cur = null;             // 目前的行程 { child, url, host, port, ready, stopping, stderr }
  const alive = new Set();    // 還沒結束的行程
  let gen = 0;                // 每次「開始啟動」或停掉都加一：舊的非同步流程看到不同就放棄
  let starting = null;        // 啟動流程進行中 { gen, url }
  let pendingUrl = null;      // 舊行程結束後要用這個位址啟動
  let releaseTimer = null;
  let releaseEndsAt = 0;
  let restartTimer = null;
  let crashRestarts = 0;
  let readyAt = 0;
  let closed = false;
  let markerOff = false;      // R4：speech serve 不收 --cors-origin → 這個伺服器行程之後都不帶 marker
  let markerTrial = false;    // R4：正在試「不帶 marker」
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

  // 停掉目前的行程（殺樹）；確認結束後狀態回 stopped（有等著的位址就啟動）
  function stopProc(why) {
    gen += 1;
    starting = null;
    clearRestart();
    const p = cur;
    cur = null;
    if (p && !p.stopping) {
      p.stopping = true;
      info(`event=haas-stop reason=${why}`);
      Promise.resolve().then(() => killTree(p.child, { log, spawnedAt: p.spawnedAt })).catch(() => { /* killTree 自己記警告 */ });
    }
    setState(alive.size > 0 ? 'stopping' : 'stopped');
  }

  function scrub(text) {
    let s = String(text || '').replace(/[\r\n\t]+/g, ' ').slice(0, STDERR_KEEP);
    if (root) s = s.split(path.resolve(root)).join('<root>');
    return s;
  }

  // 啟動流程：先問埠、再 spawn、再等就緒。target＝{ url, host, port }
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
    child.stdout.on('data', () => { /* 讀掉丟棄 */ });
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
            // R4：命令列不接受（多半是不認得 --cors-origin）→ 不帶 marker 馬上再試一次（狀態維持 starting，等著的 waitReady 照樣等）
            markerOff = true;
            markerTrial = true;
            warn(`event=haas-marker-rejected exit=2 retry=no-marker port=${p.port} note=orphan-cleanup-only-on-normal-shutdown stderr="${scrub(p.stderr)}"`);
            startFlow({ url: p.url, host: p.host, port: p.port }, 'no-marker');
          } else if (!p.ready) {
            if (markerTrial && !p.marker) {
              markerTrial = false;
              // 不帶 marker 也以 2 結束：不是 marker 的問題 → 恢復帶 marker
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
        // 被停掉的舊行程確認結束了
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

    // 等就緒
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
        // 直播字幕還在用：晚一點再看（最後一個會話結束、或設定又選回 Haas 時就不停）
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
    // 位址換了：先停舊的，舊行程確認結束後才以新位址啟動
    const runningUrl = cur ? cur.url : starting ? starting.url : null;
    if (runningUrl && runningUrl !== target.url) {
      info(`event=haas-switch reason=${reason}`);
      stopProc('switch');
      if (alive.size > 0) { pendingUrl = target; return; }
    }
    if (cur || starting || restartTimer) return; // 已經在跑、正在啟動、或等著自動重啟
    crashRestarts = 0;
    if (alive.size > 0) { pendingUrl = target; setState('stopping'); return; } // 舊行程還在收尾
    startFlow(target, reason);
  }

  // 設定頁的「重新啟動」：想用才動作（重設重啟次數、從頭再試一次）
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

  // worker 以 Haas 引擎啟動前：需要等受管服務就回 Promise，不用等回 null
  function gate() {
    if (closed) return null;
    if (!haasSelected(cfgNow()) || !installed()) return null; // 沒裝：照舊直接連使用者自己的服務
    if (st.state === 'ready' || st.state === 'external') return null;
    return waitReady();
  }

  // 沒給 timeoutMs：等到 host 自己定成敗（ready／error），只有狀態太久沒變才以 HAAS_NOT_READY 保底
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
      // 保底計時：狀態每變一次（還在往前走）就重算
      function onState() { if (!fixed && !done) arm(idleMs); check(); }
      function check() {
        if (closed) { finish(reject, new HaasHostError('SHUTTING_DOWN')); return; }
        if (st.state === 'ready' || st.state === 'external') { finish(resolve); return; }
        if (st.state === 'error') { finish(reject, new HaasHostError(st.errorCode || 'HAAS_START_FAILED')); return; }
        if (st.state === 'missing') finish(reject, new HaasHostError('HAAS_MISSING'));
        // starting、stopping（舊行程收尾中、等著以新位址啟動）、stopped（等 sync）→ 繼續等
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

  // 等行程確認結束（最多 ms 毫秒）
  async function waitStopped(ms = 5000) {
    const end = Date.now() + ms;
    while (alive.size > 0 && Date.now() < end) await new Promise((res) => setTimeout(res, 25));
    return alive.size === 0;
  }

  // 元件工作前停掉（不管想不想用）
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
