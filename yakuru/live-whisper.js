'use strict';
// 直播字幕：常駐 Whisper 工作行程（live/whisper_worker.py）的生命週期管理。協定見 whisper_worker.py 開頭。
//
// - 懶啟動：只有 ensureStarted()（/translate/live/start、/chunk 會呼叫；/poll 不會）才拉起行程，伺服器啟動時不動。
// - 直譯器：config.json 的 live.pythonPath（只能手動改檔）或預設 venv；啟動前確認檔案存在，不存在 → WHISPER_PYTHON_NOT_FOUND。
//   一律不經 shell、帶 -I（不讀 PYTHON* 環境變數與使用者 site）、環境帶 HF_HUB_OFFLINE=1（只讀本機模型）。
// - 模型：選 large-v3-turbo、引擎是 Whisper、而且設定頁「環境」裝的受管模型資料夾完整時，命令列多帶 --model-dir <資料夾>
//   （worker 直接從那裡載入）；其他情況命令列和以前一字不差、照舊從 HF 快取找（managedModelDirFor）。
// - 狀態：stopped｜loading｜ready｜error（errorCode）。載入超過 loadTimeoutMs → WHISPER_LOAD_FAILED。
// - 收到 fatal（DEPS／MODEL 缺、載入失敗）→ error，不自動重啟；使用者再按開始（userInitiated）且距上次至少 fatalRetryMs 才重試。
// - 非預期結束：在途的那段以 WHISPER_CRASHED（或時限到的 WHISPER_TIMEOUT）回報，依退避（1s → 3s → 10s）自動重啟；
//   連續 maxCrashes 次沒有成功轉出任何一段 → error WHISPER_UNAVAILABLE 並冷卻 cooldownMs。
//   還沒 ready 就無聲結束（沒有 fatal）而且用的是 --device auto：接下來的自動重啟改帶 --device cpu（防 CUDA DLL 直接把行程弄掛）；
//   使用者重新開始（userInitiated）或 stop() 之後再試 auto。
// - 單段時限：收到 transcribing 起 transcribeTimeoutMs 內沒有 result／error → 殺樹重啟。
// - 背壓：送出但還沒 ack 的音訊超過 maxUnackedMs 就不再寫入（回 dropped），避免 stdin 管線越堆越多。
//   ack 以 session＋seq 配對；reset 掉的會話已寫出的音訊在 worker 確認（或行程結束）前照樣算進預算。
// - 卡死偵測：有未確認音訊、沒在轉文字，卻 stallMs 沒有任何訊息（例如 VAD 卡住）→ 殺掉重啟（同崩潰處理）。
// - 閒置 idleMs 沒有任何音訊 → 優雅關閉釋放顯示卡記憶體（state 回 stopped，下次有音訊再載入）。
// - 每個子行程的事件都先確認「還是目前那一個」才處理，舊行程收尾時改不到新行程的狀態。
// - log 只印事件、裝置、毫秒數、結束碼與錯誤代碼；stderr 讀掉丟棄（不進 log）。
// - 辨識引擎（plans/imt-lite-live-haas.md）：live.asrEngine 是 haas 時，同一個 worker 以 --engine haas --haas-url … --haas-model … 啟動
//   （切句照舊，每一段改送使用者自己執行的 speech.cpp；不載入 Whisper 模型）。是 whisper 時啟動參數、log、事件和以前一模一樣。
//   位址與模型名啟動前再驗一次（live-haas.js；worker 自己還會再驗），不合格 → error HAAS_UNAVAILABLE、不啟動行程。
//   worker 回報 HAAS_UNAVAILABLE（服務沒開、暖機失敗、連續幾段失敗）／HAAS_MODEL_MISSING → 和其他 fatal 一樣停在 error，
//   **不會改用 Whisper**（使用者決定）；使用者再按開始才重試。getStatus().engine＝這次（或上一次）啟動用的引擎。
//   asrEngine／haasUrl／haasModel 改了 → 同改模型：停掉 worker，下次有音訊用新設定啟動。
// - 暫定字幕（plans/imt-lite-live-interim.md）：sendAudio 的第 6 個參數 { interim: true } 才在送給 worker 的那一行加 interim:true
//   （不帶＝和以前逐字相同）。worker 的 interim → 'interim' 事件；interim／result／error 帶 uttId 時多帶 spawn（這個管理器第幾次
//   啟動 worker；worker 重啟後語段編號從頭算，live.js 以 (spawn, uttId) 對應成會話內的編號）。result 另轉 waitedMs、firstSentAt、lastSentAt。
//   暫定的 transcribing（interim:true, attempt）照樣計單段時限（真的卡住照舊殺樹重啟），由同一個 attempt 的 interim-done 解除；
//   暫定進行中逾時或崩潰不發定稿的 item-error（那不是哪一句定稿失敗）。interim-backoff 只記 log。
// - YouTube 一般影片（plans/imt-lite-vod-speech.md 包 2、修訂 1）：sendAudio 的第 6 個參數多收 { vod: true, seg: <非負整數> }
//   （只有 vod === true 才寫 vod:true；seg 合法才寫；不帶＝和以前逐字相同）。flush(session, seg) 寫出一行
//   {"type":"flush","session","seg"}（回 true＝已寫出；worker 依 stdin 順序排在之前的音訊後面處理）。
//   worker 的 transcribing／result／error 帶 span 時轉發驗證過的 span（四個非負整數；不合法就不帶）——result、item-error 多 span，
//   崩潰或逾時的 item-error 用 transcribing 記下的 span；interim 的 startSeq（非負整數）照轉；settled → 'settled' 事件 { session, pos }。
//   worker 沒帶這些欄位時事件和以前逐字相同。
// - 目標繁中（plans/yakuru-live-hant-retry.md）：sendAudio 的第 6 個參數多收 { hant: true }（只有 true 才寫 hant:true；不帶＝和以前逐字相同）。
//   worker 的 result／interim 帶 hantRetry（'used'＝重轉並採用、'kept'＝重轉了但保留原文）時照轉；其他值、沒帶 → 沒有這個鍵。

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
const HAAS_FATAL_CODES = new Set(['HAAS_UNAVAILABLE', 'HAAS_MODEL_MISSING']); // 只有以 Haas 啟動的 worker 回報時才認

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
  stallMs: 15000,          // 有未確認音訊、沒在轉文字，卻這麼久沒有任何訊息（例如 VAD 卡住）→ 判定卡死

  maxLineBytes: 1024 * 1024,
});

const ts = () => new Date().toISOString();
// worker 帶的語段送出時間（＝sendAudio 寫進 audio 的 sentAt，這個行程的 Date.now()）：正數才轉
const sentFields = (msg) => ({
  ...(Number.isFinite(msg.firstSentAt) && msg.firstSentAt > 0 ? { firstSentAt: msg.firstSentAt } : {}),
  ...(Number.isFinite(msg.lastSentAt) && msg.lastSentAt > 0 ? { lastSentAt: msg.lastSentAt } : {}),
});
// 目標繁中：worker 重轉過的段帶 hantRetry（只收 used／kept；其他值、沒帶 → 沒有這個鍵）
const hantFields = (msg) => (msg.hantRetry === 'used' || msg.hantRetry === 'kept' ? { hantRetry: msg.hantRetry } : {});
const defaultLog = { info: (...a) => console.log(...a), warn: (...a) => console.warn(...a) };
// 一般影片：worker 帶的音訊位置（span 的四個欄位、settled 的 seq／ms）只收非負整數；不合法回 null（不轉）
const posInt = (v) => Number.isInteger(v) && v >= 0;
const spanOf = (v) => (v && typeof v === 'object' && !Array.isArray(v) && ['startSeq', 'startMs', 'endSeq', 'endMs'].every((k) => posInt(v[k]))
  ? { startSeq: v.startSeq, startMs: v.startMs, endSeq: v.endSeq, endMs: v.endMs } : null);
const spanFields = (v) => { const s = spanOf(v); return s ? { span: s } : {}; };

// 直譯器路徑：live.pythonPath（去頭尾空白後非空）或 %LOCALAPPDATA%\Yakuru\whisper-venv\Scripts\python.exe
function resolvePythonPath(cfg, { env = process.env, platform = process.platform } = {}) {
  const custom = cfg && cfg.live && typeof cfg.live.pythonPath === 'string' ? cfg.live.pythonPath.trim() : '';
  if (custom) return custom;
  if (platform === 'win32') {
    return path.win32.join(env.LOCALAPPDATA || '', 'Yakuru', 'whisper-venv', 'Scripts', 'python.exe');
  }
  return path.posix.join(env.HOME || '', '.local', 'share', 'yakuru', 'whisper-venv', 'bin', 'python');
}

// 受管的 Whisper 模型資料夾（plans/imt-lite-dist-stage2.md 2c）：三個條件都成立才回資料夾路徑，否則 null——
//   ①辨識引擎是 Whisper（不是 haas）②live.whisperModel 是 large-v3-turbo ③<根目錄>\models\whisper\large-v3-turbo\ 完整，
//   而且 installed.json 記的模型代號也是 large-v3-turbo（判斷在 component-paths.js，和 components.js 的狀態／自檢共用）。
// root：可選元件的根目錄（預設 %LOCALAPPDATA%\Yakuru，同 components.js；null＝不用受管資料夾）
function managedModelDirFor(cfg, root = defaultRoot()) {
  const live = cfg && cfg.live ? cfg.live : {};
  if (live.asrEngine === 'haas' || live.whisperModel !== WHISPER_MODEL) return null;
  const dir = whisperModelDir(root);
  return dir && whisperModelComplete(dir) ? dir : null;
}

// 真的 worker 的命令列。受管模型資料夾可用時才多帶 --model-dir <路徑>（worker 直接從那裡載入）；
// 其他情況和以前一字不差（照舊從 HF 快取找模型）。opts.root：同 managedModelDirFor（沒給＝預設根目錄）
function defaultWorkerCommand(cfg, opts = {}) {
  const dir = Object.prototype.hasOwnProperty.call(opts, 'root') ? managedModelDirFor(cfg, opts.root) : managedModelDirFor(cfg);
  return { command: resolvePythonPath(cfg), args: ['-I', '-u', WORKER_SCRIPT, ...(dir ? ['--model-dir', dir] : [])], checkExists: true };
}

// opts：getConfig、log、env（額外環境變數，只供測試）、track（server 的 children）、killTree、
//   workerCommand(cfg) → { command, args, checkExists }（只供測試替換成假 worker）、limits（只供測試覆寫）、
//   childMarker()（instance.js 的實例 marker；有給這個選項時命令列多帶 --imt-instance=<marker>，回空值＝實例檔沒寫成 → 不啟動）、
//   maintenance()（components.js 的維護鎖：回 true＝正在安裝或移除 Python 環境／語音辨識元件 → 不啟動，state error COMPONENT_MAINTENANCE；
//     鎖放開後下一次 ensureStarted 就照常啟動。沒給這個選項＝和以前一樣）
//   managedRoot（可選元件的根目錄，字串或 null；有給才傳給 workerCommand 的第二個參數 { root }，
//     沒給＝預設根目錄 %LOCALAPPDATA%\Yakuru，同 components.js。決定要不要帶 --model-dir，見 defaultWorkerCommand）
//   haasGate()（haas-host.js 的 gate：以 Haas 引擎啟動 worker 前呼叫；回 Promise＝伺服器自己開的 speech 還在啟動，等它就緒才 spawn，
//     等待期間狀態維持 loading；這裡不另設等待上限，等多久由 haas-host 自己的啟動上限決定（第一次暖機可能超過 30 秒）；
//     Promise 失敗 → error HAAS_UNAVAILABLE（不 spawn）。回 null／沒給＝和以前一樣直接啟動）
function createWhisperManager({
  getConfig, log = defaultLog, env, track, killTree = claude.killTree,
  workerCommand = defaultWorkerCommand, limits = {}, childMarker, maintenance, managedRoot, haasGate,
} = {}) {
  const hasManagedRoot = managedRoot !== undefined;
  const L = { ...DEFAULT_LIMITS, ...limits };
  const events = new EventEmitter();
  events.setMaxListeners(50);
  // engine＝這次（或上一次）啟動用的辨識引擎：'whisper'｜'haas'；還沒啟動過是 null
  let st = { state: 'stopped', device: null, computeType: null, model: null, errorCode: null, restarts: 0, loadMs: null, engine: null };
  let cur = null;            // 目前的行程紀錄
  const alive = new Set();   // 還沒結束的行程（含正在收尾的）
  let crashStreak = 0;
  let forceCpu = false;
  let errorAt = 0;
  let restartTimer = null;
  let idleTimer = null;
  let lastActivity = Date.now();
  let closed = false;
  let pendingStart = false;  // 舊行程還在結束中時收到的啟動要求（見 ensureStarted）
  let spawnCount = 0;        // 啟動過幾次 worker（暫定字幕：語段編號以 (spawn, uttId) 區分不同行程）
  let haasWait = 0;          // 正在等受管的 Haas 服務就緒（haasGate）：這次等待的代號；0＝沒在等。stop()／close() 歸零＝作廢
  let haasWaitSeq = 0;

  const info = (msg) => log.info(`[yakuru] ${ts()} 直播字幕 task=live ${msg}`);
  const warn = (msg) => log.warn(`[yakuru] ${ts()} 直播字幕 task=live ${msg}`);

  // noInstance：這次沒有實例而不啟動（直播字幕據此顯示專屬提示）；之後任何狀態／錯誤碼的變更都清掉，平時沒有這個鍵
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
      // 只在 ready 時算閒置（載入中不算：第一次載入可能要好幾分鐘）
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
      .catch(() => { /* killTree 自己會記警告 */ });
  }

  // 優雅關閉：送 shutdown、關 stdin，時限內沒結束就殺樹。關掉的行程不再算「目前」。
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
    } catch { /* 已結束 */ }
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

  // 目前的行程意外結束（或被判定逾時而殺掉）之後的處理
  function onCrash(p, code) {
    const busy = p.busy;
    p.busy = null;
    if (busy && !busy.interim) events.emit('item-error', { session: busy.session, seq: busy.seq, code, ...spanFields(busy.span) }); // 暫定進行中出事不是哪一句定稿失敗
    crashStreak += 1;
    if (!p.everReady && !p.fatal && p.device === 'auto' && p.engine !== 'haas') forceCpu = true; // Haas 不用顯示卡，沒有「改用 CPU」這回事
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
        // Haas 的代碼只在 Haas 模式認；Haas 模式下不認得的代碼也歸 HAAS_UNAVAILABLE（不讓使用者看到「Whisper 載入失敗」）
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
        // 暫定（interim:true）也計單段時限：沒有對應的 interim-done＝真的卡住，照舊殺樹重啟（但不發定稿的 item-error）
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
          hint: typeof msg.hint === 'string' && LANG_RE.test(msg.hint) ? msg.hint : null, // 這段轉的時候用的語言提示
          // 第一次自動偵測的結果與是否因 languages 重轉（language 是最終用來解碼的語言）
          detectedLanguage: typeof msg.detectedLanguage === 'string' && LANG_RE.test(msg.detectedLanguage) ? msg.detectedLanguage : null,
          detectedProbability: Number.isFinite(msg.detectedProbability) ? msg.detectedProbability : null,
          redetected: msg.redetected === true,
          audioMs: Number.isFinite(msg.audioMs) ? msg.audioMs : 0,
          whisperMs: Number.isFinite(msg.whisperMs) ? msg.whisperMs : 0,
          // 只有 Haas 產生的結果帶 engine（沒有這個欄位＝Whisper）；以「這個 worker 是用哪個引擎啟動的」為準，不只看訊息自己說的
          ...(p.engine === 'haas' && msg.engine === 'haas' ? { engine: 'haas' } : {}),
          // 暫定字幕：新版 worker 的 result 才有 uttId（沒有就不帶這些鍵：和以前的事件逐字相同）
          ...(Number.isInteger(msg.uttId) ? {
            uttId: msg.uttId, spawn: p.spawn, waitedMs: Number.isFinite(msg.waitedMs) && msg.waitedMs >= 0 ? Math.round(msg.waitedMs) : 0,
            ...sentFields(msg),
          } : {}),
          ...spanFields(msg.span),   // 一般影片：這段在音訊裡的位置（worker 沒帶或不合法就沒有這個鍵）
          ...hantFields(msg),        // 目標繁中：重轉過才有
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
        // 同一個 attempt 的暫定結束（成功、失敗、丟棄都有）：解除單段時限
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
    // 維護鎖（安裝或移除元件中）：所有啟動路徑（使用者開始、自動重啟、等舊行程結束後的啟動）都經過這裡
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
    // 辨識引擎：haas 才多帶三個參數（whisper 的參數和以前逐字相同）。位址、模型名不合規則 → 不啟動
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
      // 伺服器自己開的 speech 還在啟動：等它就緒再 spawn（worker 不會因為一開始連不上就 fatal）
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
      // 實例 marker：whisper_worker.py 的參數迴圈略過不認得的參數；venv 的 python 轉交給系統 python 時命令列原樣帶過去
      const marker = childMarker();
      if (!marker) {
        warn('event=whisper-no-instance');
        errorAt = Date.now();
        // 不是缺 Python：實例檔寫不進去（%LOCALAPPDATA% 不能寫），回一般的「無法啟動」；
        // 另帶 noInstance（舊腳本不認得、照 errorCode 停；新腳本改顯示「請重新啟動伺服器」）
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
    child.stderr.on('data', () => { /* 讀掉丟棄 */ });
    child.stdin.on('error', () => { /* 行程提早結束時的 EPIPE */ });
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
      if (p !== cur) { drainPending(); return; } // 已被取代、關閉或殺掉：收尾不影響目前的狀態（有等著的啟動就現在啟動）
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

  // 需要 Whisper 時呼叫：stopped → 啟動；error → 只在冷卻／重試間隔過了才重來（fatal 類要 userInitiated）。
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
        // 維護鎖擋下的：不等重試間隔（還鎖著的話 start() 會再擋一次）
      } else if (!userInitiated || since < L.fatalRetryMs) {
        return getStatus();
      }
    }
    if (userInitiated) forceCpu = false; // 使用者重新開始：先再試一次 CUDA（改帶 cpu 只用在緊接著的自動重啟）
    // 停止與重新啟動序列化（快速模式計畫修訂 2）：被 stop()／閒置／釋放收掉的舊行程確認結束前不 spawn 新的
    //（不讓兩個模型同時佔顯示卡記憶體）；先回 loading，最後一個舊行程結束時再啟動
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

  // 送一塊音訊（呼叫前應確認 state 是 ready）。回 { accepted, dropped }：沒寫入時 accepted:false。
  // language（選填）：Whisper 語言代碼（^[a-z]{2,3}$），帶了就照它轉，不合法的不送（＝自動偵測）。
  // languages（選填）：頻道可能說的語言（live.js 已驗證）；合法項目最多 3 個，空的不送（worker 照它決定要不要重轉）。
  // opts.interim（選填）：只有 true 才帶 interim:true（這個會話要暫定字幕）；不帶＝送出的那一行和以前逐字相同。
  // opts.vod（選填）：只有 true 才帶 vod:true（一般影片：worker 不丟舊、回報 settled）；opts.seg（選填，非負整數）：腳本的段號
  // opts.hant（選填）：只有 true 才帶 hant:true（目標繁中：worker 對 zh 而含簡體字的段重轉一次）
  function sendAudio(session, seq, pcm, language, languages, opts) {
    const p = cur;
    if (!p || st.state !== 'ready' || p.retiring || p.killed) return { accepted: false, dropped: false };
    lastActivity = Date.now();
    const ms = Math.round((pcm.length / 2) * 1000 / SAMPLE_RATE);
    if (p.unackedMs + ms > L.maxUnackedMs) return { accepted: false, dropped: true };
    const key = `${session}:${seq}`;
    if (p.unacked.size === 0) p.lastProgress = Date.now(); // 卡死計時從「開始有未確認音訊」算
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
  // 回 true＝已寫出（worker 依 stdin 順序在之前的音訊之後處理）；沒有可用的行程、seg 不合法 → false（呼叫端下次再送）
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

  // 作廢某個會話：worker 立刻丟掉它（含更早）的緩衝與還沒處理的音訊。
  // 已寫出的音訊不從預算扣掉：worker 處理（丟棄）時會逐塊 ack，到時才扣
  function reset(session) {
    const p = cur;
    if (!p || p.retiring || p.killed) return;
    try { p.child.stdin.write(`${JSON.stringify({ type: 'reset', session })}\n`); } catch { /* 已結束 */ }
  }

  // 關掉目前的行程（設定改了模型、直播字幕被停用）；state 回 stopped，之後的 ensureStarted 用新設定重開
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
    aliveCount: () => alive.size, // 還沒結束的行程數（含正在收尾的）：設定頁「立即釋放」等它歸零才回報已釋放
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
