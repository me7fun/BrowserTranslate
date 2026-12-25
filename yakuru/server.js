'use strict';
// Yakuru 本機翻譯伺服器。
// createServer(options) 供測試以 port 0 與注入依賴啟動；直接執行本檔才會綁定設定的 port 並處理 SIGINT／SIGTERM。

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const {
  loadOrCreateConfig, createConfigStore, sanitizePatch, toResponseSettings, ConfigError, describeFallback,
  siteHostOf, isSiteHost,
  ALLOWED_MODELS, AI_PROVIDERS, AI_MODELS, AI_TASKS, AI_DISABLED_MODEL, aiProviderOf, aiAccepted, aiTaskState, providerOfModel, PLAMO_TASKS, GOOGLE_TASKS, TARGET_LANGS, UI_LANGS, PLAMO_MODEL, GOOGLE_MODEL, LIVE_ENGINES,
} = require('./config');
const security = require('./security');
const { HttpError } = security;
const { createGoogleTranslator } = require('./google-translate');
const { createCache } = require('./cache');
const { createWorkTerms, GPT_MODEL: WORK_TERMS_GPT_MODEL } = require('./work-terms');
const { TaskQueue, DEFAULT_MAX_PENDING } = require('./queue');
const { TranslationHistory } = require('./history');
const claude = require('./claude');
const { createWarmPool } = require('./claude-pool');
const { createCacheGate } = require('./cache-gate');
const { createClaudeCredit } = require('./claude-credit');
const { createAiProviders } = require('./ai-providers');
const { AiCliError } = require('./ai-common');
const { ClaudeError } = claude;
const { translateSubtitles, validateRequest } = require('./subtitles');
const { translateGlossary, validateGlossaryRequest, glossaryModelOf } = require('./glossary');
// 只引用需要的兩個函式（webpage.js 另有 MAX_TOTAL_CHARS 等常數與 subtitles.js 同名，這裡不引用）
const { translateWebpage, validateWebpageRequest, sourceEditable, validateEditedText, MIN_UNITS } = require('./webpage');
const {
  translateSelection, validateSelectionRequest, createSelectionStreams, STREAM_ID_RE: SELECTION_STREAM_ID_RE,
  publicError: selectionPublicError,
} = require('./selection');
const { translateInput } = require('./input');
const { writeText } = require('./write');
const { translateChat } = require('./chat');
const { createTicketTable, TICKET_ID_RE } = require('./tickets');
const { translateImage, validateImageRequest, imageStats, MAX_SUBMIT_BODY_BYTES: IMAGE_SUBMIT_BODY_BYTES } = require('./image');
const { translatorOf: imageTranslatorOf } = require('./image-local');
const { createWhisperManager } = require('./live-whisper');
const { createLiveTranslator } = require('./live-claude');
const { createLiveService } = require('./live');
const { createPlamoManager } = require('./live-plamo');
const liveHaas = require('./live-haas');
const { createPlamoHost, plamoWanted } = require('./plamo-host');
const { createClaudeState, effectiveEngine, isClaude, PROBE_TIMEOUT_MS, FALLBACK_TASKS, PLAMO_FALLBACK_TASKS } = require('./claude-state');
const { createHaasHost } = require('./haas-host');
const { createMangaLocalHost } = require('./manga-local-host');
const vram = require('./vram');
const { haasFiles } = require('./component-paths');
const { createPlamoTranslator } = require('./plamo-translate');
const { createComponents, createMaintenance, defaultRoot: defaultComponentsRoot } = require('./components');
const { dataDirFromEnv, dataDirWarning } = require('./data-dir');
const updateCheck = require('./update-check');

const SHUTDOWN_WAIT_MS = 5000;
const STATUS_BY_CODE = { QUEUE_FULL: 503, SHUTTING_DOWN: 503, ISOLATION_CHECK_FAILED: 503 };

// 「交件／取件」（字幕與網頁共用）：交件最多等這麼久，結束了就直接回結果（快取命中走這條），否則發號碼牌
const SUBMIT_GRACE_MS = 100;
const POLL_WAIT_MS = 1000;      // 取件預設等待，也是交件回應裡建議腳本用的 pollWaitMs
const MAX_POLL_WAIT_MS = 3000;
const MAX_TICKET_LIST = 16;     // tickets／drop／urgent 各最多幾張
const TICKET_PATHS = new Set([
  '/translate/subtitles/submit', '/translate/subtitles/poll',
  '/translate/webpage/submit', '/translate/webpage/poll',
]);

const defaultLog = {
  info: (...a) => console.log(...a),
  warn: (...a) => console.warn(...a),
};

// 功能請求帶 X-Yakuru-Caps: credit-notice 時，回應用 X-Yakuru-Notice 帶一次額度通知（plans/yakuru-api-credit.md「做法」8）
const TAKE_NOTICE = Symbol('yakuru.takeNotice');
const NOTICE_CAP = 'credit-notice';
const wantsNotice = (req) => String(req.headers['x-yakuru-caps'] || '').split(',').some((c) => c.trim().toLowerCase() === NOTICE_CAP);

const ts = () => new Date().toISOString();
const delay = (ms) => new Promise((r) => { const t = setTimeout(r, ms); if (t.unref) t.unref(); });

function sendJson(res, status, body, headers = {}) {
  if (res.headersSent || res.destroyed || res.writableEnded) return;
  const text = JSON.stringify(body);
  const notice = typeof res[TAKE_NOTICE] === 'function' ? res[TAKE_NOTICE]() : null;
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...(notice ? { 'X-Yakuru-Notice': notice } : {}),
    ...headers,
  });
  res.end(text);
}

// 從瀏覽器腳本標頭（// ==UserScript== … // ==/UserScript==）讀出 @version；讀不到回 null。
const USERSCRIPT_HEADER_RE = /^\/\/[ \t]*==UserScript==[ \t]*\r?$([\s\S]*?)^\/\/[ \t]*==\/UserScript==/m;
const USERSCRIPT_VERSION_RE = /^\/\/[ \t]*@version[ \t]+([0-9A-Za-z][0-9A-Za-z.+-]{0,63})[ \t]*\r?$/m;
function parseUserscriptVersion(text) {
  const header = USERSCRIPT_HEADER_RE.exec(text);
  if (!header) return null;
  const m = USERSCRIPT_VERSION_RE.exec(header[1]);
  return m ? m[1] : null;
}

// GET /userscript/latest 的上限與版本格式（parseUserscriptVersion 是寬鬆解析，這個端點自己再嚴格檢查）
const USERSCRIPT_MAX_BYTES = 2 * 1024 * 1024;
const USERSCRIPT_STRICT_VERSION_RE = /^\d+\.\d+\.\d+$/;
// 這一版腳本至少要搭配第幾版外殼（安裝版那一層）：讀檔內的「const SHELL_NEEDED = 數字;」；沒有這一行的舊檔＝1
const USERSCRIPT_SHELL_NEEDED_RE = /^const SHELL_NEEDED = (\d{1,4});/m;
function parseUserscriptShellNeeded(text) {
  const m = USERSCRIPT_SHELL_NEEDED_RE.exec(text);
  return m && Number(m[1]) >= 1 ? Number(m[1]) : 1;
}

// ---- 腳本相容下限（plans/imt-lite-dist-stage3.md 3a）----
// 腳本每個請求帶 X-Imt-Script: <版本>（0.15.46 起）。功能端點（FEATURE_PATHS）看到比 MIN_SCRIPT_VERSION 低的版本 → 426 SCRIPT_TOO_OLD
//（error.minVersion＝下限），腳本停止這一頁後續的功能請求並請使用者重新整理或更新腳本。
// 沒帶標頭（0.15.46 以前的腳本）或格式不對：下限還等於引進版本時放行（行為照舊）；下限調高後當成太舊。
// 只管功能端點：/api/*（設定頁、系統匣的健康檢查 /api/status）、/health、/settings、/userscript/*（太舊的腳本靠它換新版）不受限；
// 設定頁本身（同源，security.isSameOriginPage）發的功能請求也不受限。
// 調高下限＝伺服器不再接受比它舊的腳本做翻譯：只有腳本與伺服器之間的請求格式有不相容的改變時才調。
// 這裡比的只有腳本的 @version（X-Imt-Script、/userscript/latest 的 version）；程式（發佈）版本另外管
//（release.json／package.json 的 version，見 readCurrentVersion()），兩者不混用，程式版本調高調低都不影響這個下限。
const SCRIPT_VERSION_INTRODUCED = '0.15.46';
const MIN_SCRIPT_VERSION = '0.15.46';
// 功能端點：路由表裡所有 /translate/* 與 /write（test/script-version-http.test.js 比對路由表，新增功能端點要加進來）
const FEATURE_PATHS = Object.freeze([
  '/translate/subtitles', '/translate/subtitles/submit', '/translate/subtitles/poll',
  '/translate/webpage', '/translate/webpage/submit', '/translate/webpage/poll',
  '/translate/selection', '/translate/selection/start', '/translate/selection/poll', '/translate/selection/cancel',
  '/translate/image/submit', '/translate/image/poll',
  '/translate/live/start', '/translate/live/chunk', '/translate/live/poll', '/translate/live/stop',
  '/translate/input', '/translate/glossary', '/write',
  '/translate/chat',
]);
const FEATURE_PATH_SET = new Set(FEATURE_PATHS);
const SCRIPT_VERSION_RE = /^(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/;
// Claude Code 沒裝／沒登入時的「暫時改用別的引擎」與新錯誤碼 CLAUDE_NOT_FOUND／CLAUDE_NOT_LOGGED_IN（plans/yakuru-claude-onboarding.md）：
// 只對這一版以後的腳本（會顯示備援提示、認得新錯誤碼）。更舊的腳本照以前：不備援、收到 ISOLATION_CHECK_FAILED
//（舊腳本會說「伺服器的 Claude 檢查沒過，請看設定頁」），不會在沒提示的情況下被送去 Google。MIN_SCRIPT_VERSION 不動
const CLAUDE_FALLBACK_SCRIPT_VERSION = '0.15.61';
// 字幕開始時提示用哪個引擎（plans/yakuru-engine-hint.md）：只對這一版以後的腳本，影片字幕的回應（同步、號碼牌）多 engine、
// 直播取件的項目（真的翻出來的那一句）多 engine。更舊的腳本收到的回應逐字不變
const ENGINE_HINT_SCRIPT_VERSION = '0.15.63';

function parseScriptVersion(v) {
  const m = typeof v === 'string' ? SCRIPT_VERSION_RE.exec(v) : null;
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

// header：X-Imt-Script 的值（可能沒有）；回 true＝太舊（要擋）
function scriptTooOld(header, minVersion = MIN_SCRIPT_VERSION) {
  const min = parseScriptVersion(minVersion);
  const v = parseScriptVersion(header);
  if (!v) return minVersion !== SCRIPT_VERSION_INTRODUCED;
  for (let i = 0; i < 3; i++) if (v[i] !== min[i]) return v[i] < min[i];
  return false;
}

function errorBody(code, message, details, extra) {
  const error = { code, message };
  if (details && details.length) error.details = details;
  if (extra) Object.assign(error, extra);
  return { error };
}

// 錯誤 → HTTP 狀態與內容。同步端點的錯誤回應與號碼牌的 error 結果共用這一份，狀態碼與 error.code 才會一致。
// 回傳 null：CANCELLED（對方已斷線，沒有對象可回）。expected=false：未預期的錯誤，一律 500 INTERNAL_ERROR。
// err.extra（選填）：放進 error 物件的其他欄位（例：SCRIPT_TOO_OLD 的 minVersion）
function describeError(err) {
  if (err && err.code === 'CANCELLED') return null;
  const status = err && (err.status || STATUS_BY_CODE[err.code]);
  if (!status) return { status: 500, body: errorBody('INTERNAL_ERROR', '伺服器內部錯誤'), expected: false };
  return { status, body: errorBody(err.code, err.message, err.code === 'INVALID_SETTINGS' ? err.details : undefined, err.extra), expected: true };
}

// ---- 交件／取件的欄位驗證（先驗完整份請求，再動號碼牌表；錯誤訊息只講欄位與第幾個，不含號碼牌）----
const invalid = (message) => new HttpError(400, 'INVALID_REQUEST', message);
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function checkTicketList(value, name, required) {
  if (value === undefined && !required) return [];
  if (!Array.isArray(value)) throw invalid(`${name} 必須是號碼牌陣列`);
  if (required && value.length === 0) throw invalid(`${name} 至少要有 1 張號碼牌`);
  if (value.length > MAX_TICKET_LIST) throw invalid(`${name} 最多 ${MAX_TICKET_LIST} 張（收到 ${value.length} 張）`);
  value.forEach((v, i) => {
    if (typeof v !== 'string' || !TICKET_ID_RE.test(v)) throw invalid(`${name}[${i}] 不是合法的號碼牌`);
  });
  return value;
}

// 交件：同步端點的內容＋選填 urgent（布林）、drop（號碼牌陣列）。urgent／drop 不傳給翻譯（也就不會進快取鍵）。
// validateTranslateBody：該種類同步端點的欄位驗證（字幕 validateRequest、網頁 validateWebpageRequest）。
function validateSubmitBody(body, validateTranslateBody) {
  if (!isPlainObject(body)) throw invalid('請求內容必須是 JSON 物件');
  const { urgent, drop, ...translateBody } = body;
  if (urgent !== undefined && typeof urgent !== 'boolean') throw invalid('urgent 必須是布林值（true 或 false）');
  const dropIds = checkTicketList(drop, 'drop', false);
  validateTranslateBody(translateBody); // 其餘內容沿用同步端點的驗證（400／413）；翻譯函式會再驗一次
  return { urgent: urgent === true, drop: dropIds, translateBody };
}

// 取件：{ tickets, waitMs?, drop?, urgent?, seen? }
// seen（選填，網頁翻譯「翻好一段先顯示」）：{ 號碼牌: 看過的進度版本（0 以上整數） }；鍵必須是這次 tickets 裡的號碼牌。
// 帶了 seen 的取件，進度比它新也會提早回，還在等的號碼牌回應多帶 partial；沒帶的取件回應和以前逐字相同
function validatePollBody(body) {
  if (!isPlainObject(body)) throw invalid('請求內容必須是 JSON 物件');
  const tickets = checkTicketList(body.tickets, 'tickets', true);
  let waitMs = POLL_WAIT_MS;
  if (body.waitMs !== undefined) {
    if (!Number.isInteger(body.waitMs) || body.waitMs < 0 || body.waitMs > MAX_POLL_WAIT_MS) {
      throw invalid(`waitMs 必須是 0 到 ${MAX_POLL_WAIT_MS} 之間的整數`);
    }
    waitMs = body.waitMs;
  }
  const drop = checkTicketList(body.drop, 'drop', false);
  const urgent = checkTicketList(body.urgent, 'urgent', false);
  let seen = null;
  if (body.seen !== undefined) {
    if (!isPlainObject(body.seen)) throw invalid('seen 必須是物件');
    const entries = Object.entries(body.seen);
    if (entries.length > tickets.length) throw invalid('seen 的號碼牌比 tickets 多');
    seen = Object.create(null);
    for (const [id, v] of entries) {
      if (!tickets.includes(id)) throw invalid('seen 的號碼牌必須在 tickets 裡');
      if (!Number.isInteger(v) || v < 0) throw invalid('seen 的值必須是 0 以上的整數');
      seen[id] = v;
    }
  }
  return { tickets, waitMs, drop, urgent, seen };
}

const isPlainObjectBody = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// ---- PATCH /api/settings/quick 的內容檢查（值的列舉交給 validateSettings；這裡只管鍵與形狀）----
const QUICK_KEYS = ['targetLang', 'displayMode', 'scope', 'autoTranslateSite', 'webpageModel', 'chatEnabled'];
const QUICK_SITE_KEYS = ['host', 'enabled'];

// 回傳錯誤明細陣列（空陣列＝可以送進 store）。ctx.webpageModels：當下網頁翻譯可選的模型（在授權檢查之後由呼叫端算好）
function validateQuickBody(body, ctx = {}) {
  if (!isPlainObject(body)) return [{ path: '', message: '請求內容必須是 JSON 物件' }];
  const keys = Object.keys(body);
  if (keys.length === 0) return [{ path: '', message: '至少要有一個設定' }];
  const errors = [];
  for (const k of keys) {
    if (!QUICK_KEYS.includes(k)) errors.push({ path: k, message: '不認得的欄位' });
  }
  if (Object.prototype.hasOwnProperty.call(body, 'webpageModel')) {
    const list = Array.isArray(ctx.webpageModels) ? ctx.webpageModels : [];
    if (typeof body.webpageModel !== 'string' || !list.includes(body.webpageModel)) {
      errors.push({ path: 'webpageModel', message: `必須是目前可選的模型之一（${list.join('、')}）` });
    }
  }
  if (Object.prototype.hasOwnProperty.call(body, 'chatEnabled') && typeof body.chatEnabled !== 'boolean') {
    errors.push({ path: 'chatEnabled', message: '必須是布林值（true 或 false）' });
  }
  if (Object.prototype.hasOwnProperty.call(body, 'autoTranslateSite')) {
    const site = body.autoTranslateSite;
    if (!isPlainObject(site)) {
      errors.push({ path: 'autoTranslateSite', message: '必須是 { host, enabled } 物件' });
    } else {
      for (const k of Object.keys(site)) {
        if (!QUICK_SITE_KEYS.includes(k)) errors.push({ path: `autoTranslateSite.${k}`, message: '不認得的欄位' });
      }
      if (!isSiteHost(site.host)) {
        errors.push({ path: 'autoTranslateSite.host', message: '必須是主機名稱（小寫、不含協定／路徑／連接埠／空白，最長 256 字元）' });
      }
      if (typeof site.enabled !== 'boolean') {
        errors.push({ path: 'autoTranslateSite.enabled', message: '必須是布林值（true 或 false）' });
      }
    }
  }
  return errors;
}

// 已通過 validateQuickBody 的內容 → 對目前設定 cur 的 patch（在 store.mutate 的佇列裡呼叫，cur 是最新設定）。
// 新增：清單裡已有正規化後相同的項目就不動；移除：拿掉所有正規化後等於 host 的項目，上層網域的規則不動。
function quickPatch(cur, body) {
  const patch = {};
  const general = {};
  if ('targetLang' in body) general.targetLang = body.targetLang;
  if ('displayMode' in body) general.displayMode = body.displayMode;
  if (Object.keys(general).length) patch.general = general;
  const webpage = {};
  if ('scope' in body) webpage.scope = body.scope;
  if (body.autoTranslateSite) {
    const { host, enabled } = body.autoTranslateSite;
    const list = Array.isArray(cur.webpage && cur.webpage.autoTranslateSites) ? cur.webpage.autoTranslateSites : [];
    const has = list.some((e) => siteHostOf(e) === host);
    if (enabled && !has) webpage.autoTranslateSites = [...list, host];
    if (!enabled && has) webpage.autoTranslateSites = list.filter((e) => siteHostOf(e) !== host);
  }
  if (Object.keys(webpage).length) patch.webpage = webpage;
  if ('webpageModel' in body) patch.models = { webpage: body.webpageModel };
  if ('chatEnabled' in body) patch.chat = { enabled: body.chatEnabled };
  return patch;
}

// 等 promise 最多 ms 毫秒：{ state: 'done', value } | { state: 'error', error } | { state: 'pending' }
function settleWithin(promise, ms) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ state: 'pending' }), ms);
    promise.then(
      (value) => { clearTimeout(timer); resolve({ state: 'done', value }); },
      (error) => { clearTimeout(timer); resolve({ state: 'error', error }); },
    );
  });
}

async function createServer(options = {}) {
  const {
    configPath = path.join(__dirname, 'config.json'),
    cacheDir = path.join(__dirname, 'cache'),
    settingsHtmlPath = path.join(__dirname, 'settings.html'),
    userscriptPath = path.join(__dirname, 'userscript', 'translate.user.js'),
    port: portOverride,
    log = defaultLog,
    resolveCommand: injectedResolve,
    killTree: killFn = claude.killTree,
    childEnv: extraChildEnv,          // 只供測試：額外傳給子程序的環境變數
    claudeCwd,                        // 只供測試：子程序工作目錄（預設 os.tmpdir()/yakuru-claude-cwd）
    maxPending = DEFAULT_MAX_PENDING, // 只供測試覆寫；正式固定 20
    isolationTimeoutMs,
    versionTimeoutMs,
    versionTtlOkMs,
    versionTtlFailMs,
    shutdownWaitMs = SHUTDOWN_WAIT_MS,
    ticketLimits,                     // 只供測試：號碼牌表的上限與時間（見 tickets.js）
    submitGraceMs = SUBMIT_GRACE_MS,  // 只供測試覆寫；正式固定 100
    claudeRetryAfterMs,               // 只供測試：Claude 狀態自動重新確認的最短間隔（正式＝claude-state.js 的 60 秒）
    selectionStreamLimits,            // 只供測試：反白串流訂閱表的上限與時間（見 selection.js 的 STREAM_LIMITS）
    fetchImage: injectedFetchImage,   // 只供測試：替換圖片下載器（正式用 image-fetch.js 的 fetchImage）
    liveWorkerCommand,                // 只供測試：直播字幕的 Whisper worker 改成假 worker（見 live-whisper.js 的 workerCommand）
    liveLimits = {},                  // 只供測試：{ whisper, claude, plamo, plamoHost, session } 各自的時限覆寫（見 live-whisper.js／live-claude.js／live-plamo.js／plamo-host.js／live.js）
    livePlamoCommand,                 // 只供測試：快速模式的 llama-server 改成假的（見 live-plamo.js 的 serverCommand）
    livePlamoAvailability,            // 只供測試：快速模式的執行檔／模型可用性檢查（見 live-plamo.js 的 availability）
    haas: haasOptions = {},           // 只供測試：伺服器自己開的 Haas-ja（haas-host.js）的 { command, limits, probe, portBusy, health }
    gpuQuery,                         // 只供測試：GET /api/gpu 的 nvidia-smi 查詢替身（預設 vram.js 的 queryGpuUsage）
    warmPool: warmPoolOptions = {},   // 只供測試：預熱池 { disabled, idleMs }（見 claude-pool.js）
    claudeCredit: creditOptions = {}, // 只供測試：API 額度的 { crypt, now, write, saveDelayMs }（見 claude-credit.js）
    googleFetch,                      // 只供測試：Google 翻譯的 fetch 替身（見 google-translate.js）
    childMarker,                      // 直接執行本檔時給：instance.js 的實例 marker（llama-server、Whisper 命令列帶它；回空值＝不啟動它們）
    instanceStatus,                   // 直接執行本檔時給：() → { ok, reasonCode, reason }，原樣放進 /api/status 的 instance（ok=false＝本機模型與語音辨識不會啟動）
    // 可選元件的選項（見 components.js 的 createComponents）：root＝安裝根目錄。沒給 root → 元件功能停用（GET 回 manifestError NO_ROOT），
    // 不碰任何資料夾；直接執行本檔時 main() 給 %LOCALAPPDATA%\Yakuru。測試另外注入清單、spawn、https.get 等替身
    components: componentsOptions = {},
    // 漫畫本機翻譯的常駐 worker（manga-local-host.js）：{ testJson（測試模式的路徑 JSON；main() 只在 IMT_TEST_MODE=1 時給）,
    //   limits, workerCommand, spawn, resolve（只供測試） }。根目錄用上面的元件根目錄
    mangaLocal: mangaLocalOptions = {},
    minScriptVersion = MIN_SCRIPT_VERSION, // 只供測試：模擬「下限調高之後」（正式固定 MIN_SCRIPT_VERSION）
    // 程式（發佈）版本的來源（readCurrentVersion()）：release.json 在 → 公開版（它的 version）；不在 → git clone（package.json 的 version）。
    // 都不退回腳本版本。測試可以把兩個路徑指到暫存檔
    releaseJsonPath = path.join(__dirname, 'release.json'),
    packageJsonPath = path.join(__dirname, 'package.json'),
    updateCheck: updateCheckOptions = {}, // 只供測試：{ get（https.get 的替身）, timeoutMs }；網址固定是 update-check.js 的 LATEST_URL
  } = options;
  if (!parseScriptVersion(minScriptVersion)) throw new Error(`minScriptVersion 必須是 x.y.z：${minScriptVersion}`);

  const { config, created, warnings: configWarnings, preserved: configPreserved } = await loadOrCreateConfig(configPath);
  // 值不合、用了替代值的鍵（只記鍵名、原因與替代方式，不記值）；檔案上的原值由 store 在存檔時寫回（config.js 的 settleConfig）
  for (const w of configWarnings || []) log.warn(`[yakuru] ${ts()} config.json 的 ${describeFallback(w)}`);
  const store = createConfigStore(configPath, config, { preserved: configPreserved });
  const cache = createCache(cacheDir);
  const queue = new TaskQueue({ maxConcurrency: config.concurrency, maxPending });
  const history = new TranslationHistory(20);
  const tickets = createTicketTable({ limits: ticketLimits });
  const selectionStreams = createSelectionStreams({ limits: selectionStreamLimits, log });
  const children = new Set();          // 所有 claude 子程序（翻譯、版本查詢、自檢）
  const shutdownCtl = new AbortController();

  // 啟動解析在啟動時做一次並記住；之後只有 Claude 狀態探測（啟動後的自動重試、設定頁「重新檢查」）會重新解析
  //（裝好 Claude Code 之後不用重開伺服器）
  let resolved = null;
  let resolveError = null;
  let resolveDetail = '';        // 解析失敗的原始原因（隔離自檢的 reason 用：CLAUDE_UNUSABLE 時設定頁直接顯示）
  function resolveNow() {
    try {
      resolved = (injectedResolve || claude.resolveClaudeCommand)(store.get());
      resolveError = null;
      resolveDetail = '';
    } catch (e) {
      // 錯誤碼都是 SPAWN_ERROR；訊息先講白話，原本的細節接在後面。
      // 完全找不到任何可執行檔（notFound）才叫人安裝；CLAUDE_BIN 指到不存在的檔、.cmd 包裝等「有裝但不能用」只說無法啟動＋細節
      resolved = null;
      resolveDetail = e && e.message ? String(e.message) : '';
      resolveError = e && e.notFound === true
        ? new ClaudeError('SPAWN_ERROR', `找不到 Claude Code。請安裝 Claude Code，或到「模型」改用其他引擎${resolveDetail ? `（細節：${resolveDetail}）` : ''}`, { notFound: true })
        : new ClaudeError('SPAWN_ERROR', `無法啟動 Claude Code${resolveDetail ? `：${resolveDetail}` : ''}`);
    }
  }
  resolveNow();
  const resolveCommand = () => {
    if (resolveError) throw resolveError;
    return resolved;
  };

  // Claude 的計費來源（plans/yakuru-api-credit.md）：狀態檔放在 config.json 旁邊；load 完才往下走，之後的每次呼叫才知道有沒有金鑰
  const credit = createClaudeCredit({
    ...creditOptions, file: path.join(path.dirname(configPath), 'claude-credit.json'), log, onChange: ({ type }) => onCreditChange(type),
  });
  await credit.load();

  // 給一般 Claude 呼叫的計費來源：bare 自檢通過後，額度的 lease 多帶 bare: true。直播拿的是原本的 credit，所以不會帶 --bare（plans/yakuru-api-credit.md「實作補充」）
  let bareReady = false;
  const leaseWithBare = (opts) => {
    const lease = credit.lease(opts);
    return bareReady && lease && lease.source === 'credit' ? { ...lease, bare: true } : lease;
  };

  const claudeOptions = {
    resolveCommand, killTree: killFn, log, env: extraChildEnv, track: children, signal: shutdownCtl.signal,
    cwd: claudeCwd, billing: { ...credit, lease: leaseWithBare },
    // 任何 Claude 路線讀到「沒登入」的外殼（claude.js 的 isNotLoggedIn）→ Claude 狀態立刻改成 not-logged-in（claudeState 在下面建立）
    onNotLoggedIn: () => { if (claudeState) claudeState.markNotLoggedIn(); },
  };
  let claudeState = null;

  // GPT（codex）／Gemini（agy）：各自的狀態、自檢與呼叫（ai-providers.js；plans/yakuru-other-ai.md）。產物都放在 config.json 旁邊的 ai-data
  const ai = createAiProviders({
    getConfig: () => store.get(), dir: path.resolve(path.dirname(configPath), 'ai-data'), log, env: extraChildEnv, track: children,
    signal: shutdownCtl.signal, killTree: killFn, retryAfterMs: claudeRetryAfterMs,
    onChange: (provider, next) => { if (next === 'ok') releasePlamoFallback('ai-ok'); },
  });

  // 可選元件的維護鎖（components.js）：安裝、移除、還原期間鎖住 venv／whisper-model／plamo，
  // 會啟動那些子行程的功能（語音辨識、譯圖、本機翻譯）先問鎖；沒有工作時永遠是空的，行為和以前相同
  const maintenance = createMaintenance();
  // 可選元件的根目錄只解析一次：安裝引擎與語音辨識（要不要帶 --model-dir）用同一個，不會一邊看測試／自訂的根目錄、一邊看預設位置
  const componentsRoot = componentsOptions.root || null;
  const venvLocked = () => maintenance.locked('venv');
  const haasLocked = () => maintenance.locked('haas');
  const whisperLocked = () => maintenance.locked('venv') || maintenance.locked('whisper-model');
  const plamoLocked = () => maintenance.locked('plamo');

  // 網頁翻譯的預熱池（plans/imt-lite-speed.md 項目 D）：預開數＝並行數（最多 4）；
  // 同一種輸入模式的啟動自檢（poolCheck）通過才打開，沒通過就照舊每批冷啟動
  const warmPool = createWarmPool({
    getSize: () => store.get().concurrency, idleMs: warmPoolOptions.idleMs, log, killTree: killFn,
  });

  // ---- claude 版本（記憶體快取）----
  const versionCache = {};
  function getVersion(force = false) {
    return claude.getClaudeVersion({
      ...claudeOptions, config: store.get(), cache: versionCache, force,
      timeoutMs: versionTimeoutMs, ttlOkMs: versionTtlOkMs, ttlFailMs: versionTtlFailMs,
    });
  }

  // ---- 隔離自檢 ----
  let isolation = { ok: null, reason: null, reasonCode: null, checkedVersion: null, init: null };
  let isolationPromise = null;
  let isolationGen = 0;          // 每次重新自檢加一（預熱池自檢的結果只對同一輪有效）
  let shuttingDown = false;

  function startIsolation() {
    if (isolationPromise) return isolationPromise;
    isolation = { ok: null, reason: null, reasonCode: null, checkedVersion: null, init: null };
    isolationGen += 1;
    bareReady = false;
    bareGen += 1;
    warmPool.setEnabled(false); // 重新自檢期間（含 claude 版本變更）預熱池先關，等 poolCheck 再開
    const p = (async () => {
      let res;
      try {
        const v = await getVersion(true);
        if (resolveError) {
          res = resolveError.notFound
            ? { ok: false, reason: resolveError.message, reasonCode: 'CLAUDE_NOT_FOUND', checkedVersion: null, init: null }
            : { ok: false, reason: resolveDetail || resolveError.message, reasonCode: 'CLAUDE_UNUSABLE', checkedVersion: null, init: null };
        } else {
          res = await claude.checkIsolation({
            ...claudeOptions, config: store.get(), version: v.ok ? v.version : null, timeoutMs: isolationTimeoutMs,
          });
        }
      } catch (e) {
        res = { ok: false, reason: `隔離自檢發生錯誤：${e.message}`, reasonCode: 'CHECK_ERROR', checkedVersion: null, init: null };
      }
      isolation = res;
      if (res.ok) {
        log.info(`[yakuru] ${ts()} 隔離自檢通過（claude ${res.checkedVersion || '版本不明'}；tools=${res.init.tools.length}、mcp_servers=${res.init.mcp_servers.length}、permissionMode=${res.init.permissionMode}）`);
        startPoolCheck(res.checkedVersion);
        startBareCheck();
      } else if (!shuttingDown) {
        log.warn(`[yakuru] ${ts()} 隔離自檢不通過，翻譯暫停：${res.reason}`);
      }
      return res;
    })();
    isolationPromise = p;
    p.finally(() => { if (isolationPromise === p) isolationPromise = null; });
    return p;
  }

  // 預熱池用的輸入模式（--input-format stream-json）另外自檢一次：文字輸入的自檢涵蓋不到它。
  // 不擋翻譯（翻譯只等主要自檢）；通過才打開預熱池，不通過、出錯就維持每批冷啟動。
  let poolCheckPromise = null;
  function startPoolCheck(version) {
    if (warmPoolOptions.disabled || shuttingDown) return;
    const gen = isolationGen;
    const p = (async () => {
      let res;
      try {
        res = await claude.checkIsolation({
          ...claudeOptions, config: store.get(), version, timeoutMs: isolationTimeoutMs, inputFormat: 'stream-json',
        });
      } catch (e) {
        res = { ok: false, reason: e.message };
      }
      // 這段期間又開始了新的自檢（版本變更）：結果作廢，交給新的那一輪
      if (gen !== isolationGen || shuttingDown || !isolation.ok) return;
      if (res.ok) {
        warmPool.setEnabled(true);
        log.info(`[yakuru] ${ts()} 預熱池的隔離自檢通過，網頁翻譯改用預先開好的 claude 行程`);
      } else {
        log.warn(`[yakuru] ${ts()} 預熱池的隔離自檢不通過，網頁翻譯維持每批啟動新行程：${res.reason}`);
      }
    })();
    poolCheckPromise = p;
    p.finally(() => { if (poolCheckPromise === p) poolCheckPromise = null; });
  }

  // 帶 --bare 的隔離自檢（plans/yakuru-api-credit.md「實作補充」）：勾著用 API 額度才驗，文字與 stream-json 兩種輸入都過才用；不擋翻譯，log 只記代碼、不放 CLI 原文
  let bareGen = 0;
  const bareChecks = new Set();
  function startBareCheck() {
    bareReady = false;
    bareGen += 1;
    const gen = bareGen;
    const stale = () => gen !== bareGen || shuttingDown || !isolation.ok || !credit.active();
    if (stale()) return;
    const p = (async () => {
      const env = { ...credit.lease({ subscriptionOnly: true }).env, ...extraChildEnv };
      let failed = null;
      for (const inputFormat of [undefined, 'stream-json']) {
        let res;
        try {
          res = await claude.checkIsolation({
            ...claudeOptions, env, config: store.get(), version: isolation.checkedVersion, timeoutMs: isolationTimeoutMs, inputFormat, bare: true,
          });
        } catch { res = { ok: false, reasonCode: 'CHECK_ERROR' }; }
        if (stale()) return;
        if (!res.ok) { failed = `${inputFormat || '文字'} 輸入 ${res.reasonCode}`; break; }
      }
      if (failed) {
        log.warn(`[yakuru] ${ts()} 帶 --bare 的隔離自檢不通過，用 API 額度時維持原本的旗標：${failed}`);
        return;
      }
      bareReady = true;
      warmPool.dropIdle();
      log.info(`[yakuru] ${ts()} 帶 --bare 的隔離自檢通過，用 API 額度時省略 CLI 附加的環境說明`);
    })();
    bareChecks.add(p);
    p.finally(() => bareChecks.delete(p));
  }

  // 版本字串和上次自檢時不同（CLI 自動更新了）→ 重新自檢
  function noteVersion(v) {
    if (shuttingDown || !v.ok || isolationPromise || isolation.ok === null) return;
    if (v.version !== isolation.checkedVersion) {
      log.info(`[yakuru] ${ts()} 偵測到 claude 版本變更（${isolation.checkedVersion || '不明'} → ${v.version}），重新隔離自檢`);
      startIsolation();
    }
  }

  async function currentIsolation() {
    return isolationPromise ? isolationPromise : isolation;
  }

  async function ensureIsolation() {
    if (shuttingDown) throw new ClaudeError('SHUTTING_DOWN', '伺服器正在關閉，不再接受翻譯');
    noteVersion(await getVersion());
    let res = await currentIsolation();
    if (res.ok === null) res = await startIsolation();
    if (shuttingDown) throw new ClaudeError('SHUTTING_DOWN', '伺服器正在關閉，不再接受翻譯');
    if (!res.ok) throw new ClaudeError('ISOLATION_CHECK_FAILED', `隔離自檢不通過，暫停翻譯：${res.reason}`);
  }

  // 本機 PLaMo（llama-server）：所有功能共用同一個行程，由 plamoHost 依「想用 PLaMo 的功能集合」（plamo-host.js 的 plamoWanted）常駐／倒數釋放；
  // 伺服器啟動時與每次設定存檔後 sync。網頁、反白、輸入框、影片字幕選 'plamo' 時經 plamoTranslator（plamo-translate.js）送共用推論層；
  // 直播字幕只借用（翻句子、會話在用時 hold／release）
  const livePlamo = createPlamoManager({
    getConfig: () => store.get(), log, env: extraChildEnv, track: children, killTree: killFn, limits: liveLimits.plamo,
    ...(livePlamoCommand ? { serverCommand: livePlamoCommand } : {}),
    ...(livePlamoAvailability ? { availability: livePlamoAvailability } : {}),
    ...(childMarker ? { childMarker } : {}),
    maintenance: plamoLocked,
  });
  // Claude Code 沒裝／沒登入、暫時改用 PLaMo 的功能（真的送過一筆才算）：算進「想用 PLaMo 的功能」，備援期間不會每筆都冷啟動；
  // Claude 恢復（狀態回 ok）時清空，照原規則倒數釋放
  const plamoFallbackTasks = new Set();
  const plamoHost = createPlamoHost({
    plamo: livePlamo, getConfig: () => store.get(), log, limits: liveLimits.plamoHost, maintenance: plamoLocked,
    wanted: (cfg) => { const w = plamoWanted(cfg); for (const t of plamoFallbackTasks) w.add(t); return w; },
  });
  const plamoTranslator = createPlamoTranslator({
    manager: livePlamo, host: plamoHost, getConfig: () => store.get(), log, isShuttingDown: () => shuttingDown, limits: liveLimits.plamoTranslate,
  });

  // Google 翻譯引擎（使用者把某個功能選成 'google'、或網頁、圖片翻譯暫時改用時會用；全伺服器共用名額；關機時中止在途請求）
  const googleTranslator = createGoogleTranslator({ ...(googleFetch ? { fetch: googleFetch } : {}), shutdownSignal: shutdownCtl.signal, log });

  // ---- Claude Code 的可用狀態與暫時改用別的引擎（plans/yakuru-claude-onboarding.md；規則見 claude-state.js）----
  // 探測：重新解析執行檔 → 自檢（沒過、或執行檔換了才重跑）→ 確認登入（claude auth status，不花額度）。
  // 啟動時那一次不重新解析、不重跑自檢（啟動流程已經做了），只等自檢結果再確認登入。
  //   找不到執行檔 → missing；自檢不過 → unusable（行為同以前：不備援，回 ISOLATION_CHECK_FAILED 等）；
  //   沒登入 → not-logged-in；已登入 → ok；auth status 看不懂（舊版 CLI 沒有這個指令）→ 當成 ok（真的沒登入時翻譯會回報、立刻改狀態）；
  //   auth status 啟動不了、逾時 → unusable
  const claudeUnavailable = (st) => st === 'missing' || st === 'not-logged-in';
  const commandId = () => (resolved ? [resolved.command, ...resolved.prefixArgs].join('\u0000') : null);
  async function probeClaude(reason) {
    if (shuttingDown) return 'unusable';
    if (reason !== 'startup') {
      const before = commandId();
      resolveNow();
      if (isolation.ok !== true || commandId() !== before) startIsolation();
    }
    let iso = await currentIsolation();
    if (iso.ok === null) iso = await startIsolation();
    if (!iso.ok) return iso.reasonCode === 'CLAUDE_NOT_FOUND' ? 'missing' : 'unusable';
    // 存過金鑰的人：檢查的環境和實際的月費呼叫一致（plans/yakuru-api-credit.md「做法」4）；沒存過的 lease 是 null，照舊
    const lease = credit.lease({ subscriptionOnly: true });
    const login = await claude.checkLogin({ ...claudeOptions, config: store.get(), ...(lease ? { env: { ...lease.env, ...extraChildEnv } } : {}) });
    credit.setPlan(login.plan || null);
    if (login.state === 'ok' || login.state === 'unknown') return 'ok';
    if (login.state === 'not-logged-in') return 'not-logged-in';
    log.warn(`[yakuru] ${ts()} 無法確認 Claude Code 的登入狀態（${login.reason}）`);
    return 'unusable';
  }
  claudeState = createClaudeState({
    probe: probeClaude, log,
    ...(Number.isFinite(claudeRetryAfterMs) ? { retryAfterMs: claudeRetryAfterMs } : {}),
    initial: resolveError && resolveError.notFound ? 'missing' : null,
    onChange: (next) => { if (next === 'ok') releasePlamoFallback('claude-ok'); },
  });
  // AI 恢復、或換了 AI：不再需要暫時改用 PLaMo 的功能不算「想用 PLaMo」，照原規則倒數釋放
  function releasePlamoFallback(reason) {
    const over = [...plamoFallbackTasks].filter((task) => engineFor(task, true).fallback !== PLAMO_MODEL);
    for (const task of over) plamoFallbackTasks.delete(task);
    if (over.length) plamoHost.sync(reason);
  }

  // 判斷「能不能用 Claude」一律看這個：勾著用 API 額度而且有金鑰時，月費沒登入也能用（plans/yakuru-api-credit.md「做法」4）
  function usableState() {
    const st = claudeState.get().state;
    return st === 'not-logged-in' && credit.active() ? 'ok' : st;
  }
  function onCreditChange(type) {
    warmPool.dropIdle();
    if (shuttingDown) return;
    if (type === 'enabled') startBareCheck();
    if (type === 'enabled' && usableState() === 'ok') releasePlamoFallback('claude-ok');
    // 有沒有存過金鑰會改變月費呼叫的環境：重新確認登入（等進行中的那次結束，它用的可能是舊環境）
    if (type === 'key' || type === 'cleared') Promise.resolve(claudeState.pending()).then(() => claudeState.recheck()).catch(() => { });
  }

  // 本機 PLaMo 現在能不能接備援：執行檔與模型都在、有實例、沒在維護、不是停在錯誤
  function plamoReady() {
    const f = plamoFiles(store.get());
    if (!f.serverFound || !f.modelFound) return false;
    if (typeof childMarker === 'function' && !childMarker()) return false;
    if (plamoLocked()) return false;
    try { return plamoHost.status().state !== 'error'; } catch { return false; }
  }
  function mangaLocalReady() {
    if (typeof childMarker === 'function' && !childMarker()) return false;
    return !venvLocked() && mangaLocalHost.available();
  }
  function notePlamoFallback(task) {
    if (plamoFallbackTasks.has(task)) return;
    plamoFallbackTasks.add(task);
    plamoHost.sync('fallback');
  }
  // 功能的設定值：直播字幕是 live.engine（'claude'｜'plamo'｜'google'，不認得當 'claude'）；人名對照表跟著字幕（glossary.js 的
  // glossaryModelOf；字幕選 Google 時不用對照表 → null，handleTranslateGlossary 直接回空表）
  function configuredEngine(task, cfg) {
    if (task === 'live') return cfg.live && LIVE_ENGINES.includes(cfg.live.engine) ? cfg.live.engine : 'claude';
    if (task === 'glossary') return cfg.models.subtitles === GOOGLE_MODEL ? null : glossaryModelOf(cfg);
    if (task === 'image' && imageTranslatorOf(cfg) !== 'claude') return imageTranslatorOf(cfg);
    return cfg.models[task];
  }
  // 一個請求的快照：一開始就定下設定的引擎、供應商（claude｜gpt｜gemini；PLaMo／Google 是 null）與能不能用。
  // 讀快取前、出佇列後、呼叫、備援都用同一份，中途換設定不影響（plans/yakuru-other-ai.md「呼叫層」）
  function snapshotOf(task) {
    const cfg = store.get();
    const engine = configuredEngine(task, cfg);
    const disabled = engine === AI_DISABLED_MODEL || (AI_TASKS.includes(task) && aiTaskState(cfg, task).disabled);
    return { task, engine, provider: isClaude(engine) ? 'claude' : providerOfModel(engine), disabled };
  }
  const stateOfProvider = (provider) => (provider === 'claude' ? usableState() : provider ? ai.state(provider) : null);
  // 這個功能現在實際會用的引擎：{ engine, fallback }（fallback＝暫時改用的引擎；沒換是 null）。
  // canSwitch=false（舊腳本；或圖片交件沒宣告 fallbackNotice，plans/yakuru-image-one-pipeline.md 第 1 節）一律照設定
  const engineFor = (task, canSwitch) => engineOfSnapshot(snapshotOf(task), canSwitch);
  function engineOfSnapshot({ task, engine: configured, provider, disabled }, canSwitch) {
    if (disabled || !canSwitch || !FALLBACK_TASKS.includes(task)) return { engine: configured, fallback: null };
    const st = stateOfProvider(provider);
    const ready = claudeUnavailable(st) && provider !== null
      && (task === 'image' ? provider === 'claude' && mangaLocalReady() : PLAMO_FALLBACK_TASKS.includes(task) && plamoReady());
    const engine = effectiveEngine(task, configured, st, ready);
    return engine === configured ? { engine, fallback: null } : { engine, fallback: engine };
  }
  // 這個功能的狀態要不要自動重試：看它用的那一家；用 PLaMo／Google 的功能看目前所選的 AI
  function touchProvider(task) {
    const { provider } = snapshotOf(task);
    const p = provider || (AI_TASKS.includes(task) || task === 'glossary' ? aiProviderOf(store.get()) : 'claude');
    return p === 'claude' ? claudeState.touch() : ai.touch(p);
  }
  // 功能請求的 Claude 相關資訊：腳本認不認得新錯誤碼與備援提示；順便讓狀態機有機會自動重試（有請求、間隔夠久才會真的探測）
  // touch=false：這筆請求確定用不到 Claude（圖片翻譯選 Google／PLaMo），不去確認它的狀態
  function claudeCtx(req, task, { touch = true } = {}) {
    if (touch) touchProvider(task);
    return { newScript: !scriptTooOld(req.headers['x-imt-script'], CLAUDE_FALLBACK_SCRIPT_VERSION), engineHint: engineHintOf(req) };
  }
  const OLD_SCRIPT_MESSAGE = '隔離自檢不通過，暫停翻譯（原因請看設定頁的「伺服器」分頁）';
  // 沒裝／沒登入、又沒有替代引擎：腳本認得 → CLAUDE_NOT_FOUND／CLAUDE_NOT_LOGGED_IN；舊腳本 → 照以前 ISOLATION_CHECK_FAILED
  function claudeBlockedError(st, newScript) {
    if (!newScript) return new ClaudeError('ISOLATION_CHECK_FAILED', OLD_SCRIPT_MESSAGE);
    return st === 'missing' ? new ClaudeError('CLAUDE_NOT_FOUND', claude.NOT_FOUND_MESSAGE)
      : new ClaudeError('CLAUDE_NOT_LOGGED_IN', claude.NOT_LOGGED_IN_MESSAGE);
  }
  // 各 Claude 路線讀快取、呼叫 claude 前的檢查：狀態是沒裝／沒登入 → 直接丟上面的錯誤（不再被 ensureIsolation 改成一般的
  // ISOLATION_CHECK_FAILED）；其他（含 unusable、還沒確認）照舊 ensureIsolation
  function gatedIsolation(newScript) {
    return async () => {
      const st = usableState();
      if (claudeUnavailable(st)) throw claudeBlockedError(st, newScript);
      return ensureIsolation();
    };
  }
  // GPT／Gemini 的同一道檢查：沒裝／沒登入直接丟錯，其他要有這個模型通過的自檢（plans/yakuru-other-ai.md「呼叫層」）
  function gatedAi({ provider, engine }, newScript) {
    return async () => {
      if (shuttingDown) throw shuttingDownError();
      const st = ai.state(provider);
      if (claudeUnavailable(st)) {
        if (!newScript) throw new ClaudeError('ISOLATION_CHECK_FAILED', OLD_SCRIPT_MESSAGE);
        throw new AiCliError(st === 'missing' ? 'AI_NOT_FOUND' : 'AI_NOT_LOGGED_IN', provider);
      }
      return ai.ensure(provider, { model: engine });
    };
  }
  // 依快照換掉各功能的依賴：Claude 照舊；GPT／Gemini 拿不到 Claude 的呼叫選項、計費與預熱池
  function depsFor(snap, baseDeps, newScript) {
    const deps = { ...baseDeps, ensureIsolation: gatedIsolation(newScript) };
    if (snap.provider !== 'gpt' && snap.provider !== 'gemini') return deps;
    return {
      ...deps, engine: snap.engine, ensureIsolation: gatedAi(snap, newScript), runAi: ai.runner(snap.provider), claudeOptions: {}, warmPool: undefined, cacheGate: undefined,
      ...(baseDeps.workTerms ? { workTerms: baseDeps.workTerms.forProvider(snap.provider) } : {}),
    };
  }
  const NOT_READY_CODES = new Set(['CLAUDE_NOT_LOGGED_IN', 'CLAUDE_NOT_FOUND', 'AI_NOT_LOGGED_IN', 'AI_NOT_FOUND']);
  const fallbackOf = (v) => (v && typeof v.fallback === 'string' ? { fallback: v.fallback } : {});
  // 這個請求的腳本認不認得 engine 欄位（plans/yakuru-engine-hint.md）
  const engineHintOf = (req) => !scriptTooOld(req.headers['x-imt-script'], ENGINE_HINT_SCRIPT_VERSION);
  // 回應要不要帶這次實際用的引擎：want（這個請求的腳本認得）而且成功值有記下引擎（runFeature 的 tagEngine）才帶
  const engineOf = (v, want) => (want && v && typeof v.engine === 'string' ? { engine: v.engine } : {});
  // 啟動一個功能工作（start(deps) → { promise, cancel, promote?, progress?, onProgress?, info? }），套上：
  //   - 引擎：engineFor 換了就給 deps.engine（模組直接走既有的 Google／PLaMo 路線，快取鍵自然分開）；成功值多帶 fallback
  //   - 自檢：deps.ensureIsolation 換成 gatedIsolation
  //   - Claude 路線回 CLAUDE_NOT_LOGGED_IN（狀態已由 onNotLoggedIn 改好）：腳本認得、而且現在有替代引擎 → 同一個請求改走備援一次；
  //     腳本認得但沒有替代引擎 → 原樣丟出；舊腳本 → 換成 ISOLATION_CHECK_FAILED
  //     已經在用備援、而 Claude 這時恢復了 → 改回 Claude 一次。長圖暫時改用時走本機、不回這兩種錯（plans/yakuru-webtoon.md〈走哪條路〉），所以圖片目前走不到這裡
  // 沒換引擎、也沒出這兩種錯誤時，結果與錯誤和以前逐字相同
  //   - opts.tagEngine（只有影片字幕傳）：成功值多一個 engine＝這次實際交給模組的引擎（設定值，或暫時改用的那個）；
  //     要不要放進回應由各端點看請求的腳本版本決定（engineOf）。其他功能的成功值不變
  function runFeature(task, ctx, baseDeps, start, opts = {}) {
    const snap = snapshotOf(task);
    if (snap.disabled) throw new AiCliError('AI_DISABLED', null);
    const canSwitch = ctx.newScript && opts.canSwitch !== false;
    const launch = () => {
      const { engine, fallback } = engineOfSnapshot(snap, canSwitch);
      if (fallback === PLAMO_MODEL) notePlamoFallback(task);
      if (fallback) log.info(`[yakuru] ${ts()} ${snap.provider === 'claude' ? 'Claude Code' : snap.provider === 'gpt' ? 'GPT' : 'Gemini'} 無法使用，暫時改用 task=${task} engine=${fallback}`);
      const deps = { ...depsFor(snap, baseDeps, ctx.newScript), ...(fallback ? { engine } : {}) };
      return { job: start(deps), fallback, engine };
    };
    let cur = launch();
    const progressSubs = [];
    const promise = (async () => {
      let switched = false;
      for (;;) {
        try {
          const value = await cur.job.promise;
          if (!value || typeof value !== 'object') return value;
          const tag = opts.tagEngine === true && typeof cur.engine === 'string' ? { engine: cur.engine } : {};
          return cur.fallback || tag.engine ? { ...value, ...(cur.fallback ? { fallback: cur.fallback } : {}), ...tag } : value;
        } catch (err) {
          const code = err && err.code;
          if (!NOT_READY_CODES.has(code)) throw err;
          if (!ctx.newScript) throw new ClaudeError('ISOLATION_CHECK_FAILED', OLD_SCRIPT_MESSAGE);
          if (switched || engineOfSnapshot(snap, canSwitch).fallback === cur.fallback) throw err;
          switched = true;
          cur = launch();
          for (const fn of progressSubs) {
            if (typeof cur.job.onProgress === 'function') { try { cur.job.onProgress(fn); } catch { /* 只是不會提早叫醒 */ } }
          }
        }
      }
    })();
    const job = {
      promise,
      cancel: () => (typeof cur.job.cancel === 'function' ? cur.job.cancel() : false),
      promote: () => (typeof cur.job.promote === 'function' ? cur.job.promote() : false),
    };
    // 部分進度與 log 資訊：第一份工作有才提供（形狀照舊）；換成備援後那一份沒有進度 → 回 null（號碼牌表當成沒有進度）
    if (typeof cur.job.progress === 'function') job.progress = () => (typeof cur.job.progress === 'function' ? cur.job.progress() : null);
    if (typeof cur.job.onProgress === 'function') {
      job.onProgress = (fn) => { progressSubs.push(fn); if (typeof cur.job.onProgress === 'function') cur.job.onProgress(fn); };
    }
    if (typeof cur.job.info === 'function') job.info = () => cur.job.info();
    return job;
  }
  // /api/status 的 claude：since＝狀態最後一次改變的時間（毫秒）；fallback＝各功能現在實際會用的備援引擎（沒換是 null；以新腳本計）
  function claudeStatus() {
    const snap = claudeState.get();
    const fallback = {};
    for (const t of FALLBACK_TASKS) fallback[t] = snapshotOf(t).provider === 'claude' ? engineFor(t, true).fallback : null;
    return { state: snap.state, since: snap.since, probing: snap.probing, fallback };
  }
  // /api/status 與設定頁 meta 的 ai：目前的 AI、每家狀態，和各用途因為 GPT／Gemini 不能用而暫時改用的引擎（Claude 的在 status.claude.fallback）
  function aiStatus() {
    const fallback = {};
    for (const t of AI_TASKS) fallback[t] = snapshotOf(t).provider === 'claude' ? null : engineFor(t, true).fallback;
    return { ...ai.summary(), fallback };
  }

  // warmPool、cacheGate 只有網頁翻譯會用；google：網頁、反白、影片字幕選 Google 時用
  // workTerms：網頁、影片字幕、反白用 Claude 翻時先查作品的譯名（plans/yakuru-work-terms.md）
  const workTerms = createWorkTerms({ store, cache, log, ensureIsolation: gatedIsolation(true), claudeOptions, gpt: { run: ai.runner('gpt'), ensureIsolation: gatedAi({ provider: 'gpt', engine: WORK_TERMS_GPT_MODEL }, true) } });
  const subtitleDeps = { store, cache, queue, history, log, ensureIsolation, claudeOptions, plamo: plamoTranslator, warmPool, cacheGate: createCacheGate(), google: googleTranslator, workTerms };
  // 輸入框翻譯刻意不給 cache、history：使用者打的字不落地、不進翻譯紀錄（選 Google 時也一樣）
  const inputDeps = { store, queue, log, ensureIsolation, claudeOptions, plamo: plamoTranslator, google: googleTranslator };
  // 寫作輔助同理：草稿與參考內容不落地、不進翻譯紀錄（選 Google 時只有「翻譯」能用，見 write.js）
  const writeDeps = { store, queue, log, ensureIsolation, claudeOptions, google: googleTranslator };
  // 漫畫本機翻譯的常駐 Python worker（manga-local-host.js）：第一次本機請求才啟動、閒置 5 分鐘收掉；元件維護與關機時收掉
  const mangaLocalHost = createMangaLocalHost({
    root: componentsRoot, log, track: children, killTree: killFn, env: extraChildEnv,
    ...(childMarker ? { childMarker } : {}),
    ...mangaLocalOptions,
  });
  // 圖片翻譯：同字幕（有快取、有紀錄），多一個下載器（沒注入時 image.js 用 image-fetch.js 的 fetchImage）；
  // 另外用本機 worker 與 Google／PLaMo 翻譯器（image-local.js）
  const imageDeps = {
    store, cache, queue, history, log, ensureIsolation, claudeOptions, fetchImage: injectedFetchImage, maintenance: venvLocked,
    mangaLocal: mangaLocalHost, google: googleTranslator, plamo: plamoTranslator,
  };
  // 直播字幕：常駐 Whisper worker＋常駐隔離 claude（都不經 TaskQueue，不佔其他功能的名額；子行程都記在 children）。
  // 不給 cache、history：語音、辨識文字與譯文不落地、不進翻譯紀錄。
  const liveWhisper = createWhisperManager({
    getConfig: () => store.get(), log, env: extraChildEnv, track: children, killTree: killFn,
    ...(liveWorkerCommand ? { workerCommand: liveWorkerCommand } : {}), limits: liveLimits.whisper,
    ...(childMarker ? { childMarker } : {}),
    maintenance: whisperLocked,
    managedRoot: componentsRoot,
    // 伺服器自己開的 Haas-ja 還在啟動時，以 Haas 引擎啟動 worker 前先等它就緒（haasHost 在下面建立；呼叫時已經有了）
    haasGate: () => (haasHost ? haasHost.gate() : null),
  });
  const liveTranslator = createLiveTranslator({
    getConfig: () => store.get(), resolveCommand, killTree: killFn, log, env: extraChildEnv, track: children,
    cwd: claudeCwd, limits: liveLimits.claude, onNotLoggedIn: claudeOptions.onNotLoggedIn, billing: credit,
  });
  const liveService = createLiveService({
    store, log, ensureIsolation, whisper: liveWhisper, translator: liveTranslator, plamo: livePlamo, plamoHost, google: googleTranslator, limits: liveLimits.session,
    maintenance: (engine) => whisperLocked() || (engine === 'plamo' && plamoLocked()),
  });
  // 伺服器自己開的 Haas-ja 語音辨識服務（haas-host.js；plans/yakuru-components-memory.md）：裝了 haas-ja 元件、直播字幕開著而且選 Haas
  // 才啟動；改選 Whisper 或關掉直播字幕 60 秒後停。沒裝時什麼都不做（使用者自己開的 speech 照舊）
  const haasHost = createHaasHost({
    getConfig: () => store.get(), root: componentsRoot, serverPort: () => listeningPort || undefined, log, track: children, killTree: killFn,
    env: extraChildEnv, maintenance: haasLocked,
    inUse: () => liveService.whisperStatus().inUse === true && liveService.asrEngine() === 'haas',
    ...(childMarker ? { childMarker } : {}),
    ...haasOptions,
  });

  // 可選元件（plans/imt-lite-dist-stage2.md）：建構時同步讀交易紀錄、有就先鎖住資源（任何功能啟動子行程之前），
  // 監聽之後才在背景復原。使用中的判斷與「停掉閒置的常駐行程」由這裡提供
  const components = createComponents({
    log, maintenance, getConfig: () => store.get(),
    ...(childMarker ? { childMarker } : {}),
    hooks: {
      inUse: (r) => {
        // 漫畫本機 worker 也住在 venv 裡：有件在跑或排隊就算使用中
        if (r === 'venv') return liveService.whisperStatus().inUse || imageStats(queue).renders.active > 0 || mangaLocalHost.inUse();
        if (r === 'whisper-model') return liveService.whisperStatus().inUse;
        if (r === 'plamo') return plamoHost.status().inUse;
        if (r === 'haas') return haasHost.inUse();
        return false;
      },
      stopIdle: async (r) => {
        if (r === 'venv' || r === 'whisper-model') {
          // 閒置的漫畫本機 worker（venv 的使用者）一起收掉；whisper-model 和它無關
          const localStopped = r === 'venv' ? mangaLocalHost.stop('maintenance') : Promise.resolve(true);
          if (liveWhisper.aliveCount() === 0 && liveWhisper.getStatus().state === 'stopped') return localStopped;
          liveWhisper.stop('maintenance');
          const [a, b] = await Promise.all([localStopped, liveService.waitWhisperExited()]);
          return a && b;
        }        if (r === 'plamo') {
          livePlamo.stop('maintenance');
          return plamoHost.waitStopped();
        }
        if (r === 'haas') {
          haasHost.stop('maintenance');
          return haasHost.waitStopped();
        }
        return true;
      },
      claudeInfo: async () => {
        const v = await getVersion();
        // found=false 只在完全找不到可執行檔時（和 isolation.reasonCode 的 CLAUDE_NOT_FOUND 同一件事）；有裝但不能用不算找不到
        return { found: !(resolveError && resolveError.notFound), version: v.ok ? v.version : null };
      },
    },
    ...componentsOptions,
    root: componentsRoot,
  });
  // 鎖放開（工作結束、復原完成）：本機翻譯照設定重新載入（停掉的是閒置的常駐行程，選了 PLaMo 的功能還在）
  maintenance.onRelease((freed) => {
    if (!shuttingDown && freed.includes('plamo')) plamoHost.sync('maintenance');
    if (!shuttingDown && freed.includes('haas')) haasHost.sync('maintenance');
  });

  // ---- 路由 ----
  let listeningPort = 0;
  const restartRequired = () => store.get().port !== listeningPort;
  const apiAuth = (req) => security.authorizeApi(req, { port: listeningPort, token: store.get().token });

  async function handleHealth(req, res) {
    security.requireToken(req, store.get().token);
    // 腳本用它判斷伺服器重啟後字幕能不能再送：字幕用 GPT／Gemini 時看那一家，沒有 Claude 也要能恢復（plans/yakuru-other-ai.md）
    const provider = snapshotOf('subtitles').provider || aiProviderOf(store.get());
    if (provider !== 'claude') {
      const ok = ai.state(provider) === 'ok';
      return sendJson(res, 200, { ok, claudeVersion: null, ...(ok ? {} : { error: '所選的 AI 還不能用，請看設定頁' }) });
    }
    const v = await getVersion();
    noteVersion(v);
    const iso = await currentIsolation();
    if (!v.ok) return sendJson(res, 200, { ok: false, claudeVersion: null, error: v.error });
    if (iso.ok === false) return sendJson(res, 200, { ok: false, claudeVersion: v.version, error: iso.reason });
    if (iso.ok === null) return sendJson(res, 200, { ok: false, claudeVersion: v.version, error: '隔離自檢尚未完成' });
    return sendJson(res, 200, { ok: true, claudeVersion: v.version });
  }

  async function handleTranslateSubtitles(req, res) {
    security.requireToken(req, store.get().token);
    if (shuttingDown) throw new ClaudeError('SHUTTING_DOWN', '伺服器正在關閉，不再接受翻譯');
    security.requireJsonContentType(req);
    // 斷線取消：在任何 await 之前掛上；只取消還在排隊（或還沒進佇列）的工作
    let job = null;
    let disconnected = false;
    res.on('close', () => {
      if (!res.writableFinished) {
        disconnected = true;
        if (job) job.cancel();
      }
    });
    const body = await security.readJsonBody(req);
    if (disconnected) return;
    if (body === undefined) throw new HttpError(400, 'INVALID_REQUEST', '請求內容不可為空');
    const ctx = claudeCtx(req, 'subtitles');
    job = runFeature('subtitles', ctx, subtitleDeps, (deps) => translateSubtitles(body, deps), { tagEngine: true });
    const out = await job.promise;
    sendJson(res, 200, { cues: out.cues, ...fallbackOf(out), ...engineOf(out, ctx.engineHint) }, { 'X-Cache': out.cached ? 'HIT' : 'MISS' });
  }

  // 網頁段落：結構與 handleTranslateSubtitles 相同（通行碼、關機檢查、JSON 內容型別、斷線取消、X-Cache）。
  // 錯誤一律是 webpage.js 換好的固定代碼＋固定訊息（不帶段落文字或模型輸出）。
  async function handleTranslateWebpage(req, res) {
    security.requireToken(req, store.get().token);
    if (shuttingDown) throw new ClaudeError('SHUTTING_DOWN', '伺服器正在關閉，不再接受翻譯');
    security.requireJsonContentType(req);
    let job = null;
    let disconnected = false;
    res.on('close', () => {
      if (!res.writableFinished) {
        disconnected = true;
        if (job) job.cancel();
      }
    });
    const body = await security.readJsonBody(req);
    if (disconnected) return;
    if (body === undefined) throw new HttpError(400, 'INVALID_REQUEST', '請求內容不可為空');
    job = runFeature('webpage', claudeCtx(req, 'webpage'), subtitleDeps, (deps) => translateWebpage(body, deps));
    const out = await job.promise;
    // noInline：這次的引擎或設定不收行內重排（webpage.js refuseInline），腳本看到就整頁改回現行格式；
    // fallback：Claude Code 沒裝／沒登入、這一批暫時改用的引擎（腳本提示一次）
    sendJson(res, 200, { items: out.items, ...(out.noInline === true ? { noInline: true } : {}), ...fallbackOf(out) }, { 'X-Cache': out.cached ? 'HIT' : 'MISS' });
  }

  // YouTube 聊天室（plans/yakuru-youtube-chat.md）：不經 runFeature，那條會走到 Claude
  async function handleTranslateChat(req, res) {
    security.requireToken(req, store.get().token);
    if (shuttingDown) throw new ClaudeError('SHUTTING_DOWN', '伺服器正在關閉，不再接受翻譯');
    security.requireJsonContentType(req);
    let job = null;
    let disconnected = false;
    res.on('close', () => {
      if (!res.writableFinished) {
        disconnected = true;
        if (job) job.cancel();
      }
    });
    const body = await security.readJsonBody(req);
    if (disconnected) return;
    if (body === undefined) throw new HttpError(400, 'INVALID_REQUEST', '請求內容不可為空');
    job = translateChat(body, { store, log, plamo: plamoTranslator, google: googleTranslator });
    const out = await job.promise;
    sendJson(res, 200, { items: out.items });
  }

  // 反白翻譯：結構與 handleTranslateWebpage 相同（通行碼、關機檢查、JSON 內容型別、斷線取消、X-Cache）。
  // 同步端點（單筆短請求，伺服器端一律 urgent 排隊）；邊翻邊顯示另有 start／poll／cancel（見下方），共用同一次 claude 呼叫。
  // 回應只有結果欄位（kind、translation，單字另有 reading、senses）；錯誤一律是 selection.js 換好的固定代碼＋固定訊息。
  async function handleTranslateSelection(req, res) {
    security.requireToken(req, store.get().token);
    if (shuttingDown) throw new ClaudeError('SHUTTING_DOWN', '伺服器正在關閉，不再接受翻譯');
    security.requireJsonContentType(req);
    let job = null;
    let disconnected = false;
    res.on('close', () => {
      if (!res.writableFinished) {
        disconnected = true;
        if (job) job.cancel();
      }
    });
    const body = await security.readJsonBody(req);
    if (disconnected) return;
    if (body === undefined) throw new HttpError(400, 'INVALID_REQUEST', '請求內容不可為空');
    job = runFeature('selection', claudeCtx(req, 'selection'), subtitleDeps, (deps) => translateSelection(body, deps));
    const out = await job.promise;
    sendJson(res, 200, { ...out.result, ...fallbackOf(out) }, { 'X-Cache': out.cached ? 'HIT' : 'MISS' });
  }

  // ---- 反白翻譯「邊翻邊顯示」：交件拿編號＋短取件（瀏覽器腳本的請求是一筆一筆排隊送的，不能開長連線）----
  // 檢查比照 handleTranslateSelection（通行碼、關機檢查、JSON 內容型別）；錯誤沿用 selection.js 的固定代碼＋固定訊息。
  // 訂閱表的規則見 selection.js 的 createSelectionStreams。log 不印編號、選取文字、譯文、半截譯文。
  const selectionStreamUnknown = () => new HttpError(404, 'UNKNOWN_TICKET', '找不到這筆反白翻譯（可能已過期，或伺服器重新啟動過）');
  function validateSelectionStreamId(body) {
    if (body === undefined) throw new HttpError(400, 'INVALID_REQUEST', '請求內容不可為空');
    if (!isPlainObject(body)) throw invalid('請求內容必須是 JSON 物件');
    if (typeof body.id !== 'string' || !SELECTION_STREAM_ID_RE.test(body.id)) throw invalid('id 不是合法的編號');
    return body.id;
  }
  const logSelectionStart = (result, extra = '') => {
    const st = selectionStreams.stats();
    log.info(`[yakuru] ${ts()} 反白串流交件 result=${result}${extra} active=${st.active}`);
  };

  // POST /translate/selection/start（內容同 POST /translate/selection）
  //   在 submitGraceMs 內結束（快取命中，或很快就翻完）→ 200 { done: true, result }（X-Cache 依是否命中快取）
  //   否則 → 202 { id }（32 位十六進位）；錯誤（400／413／503／502…）與舊端點相同
  //   回應送完之前連線就斷了 → 撤銷這個訂閱
  async function handleSelectionStart(req, res) {
    security.requireToken(req, store.get().token);
    if (shuttingDown) throw shuttingDownError();
    security.requireJsonContentType(req);
    let job = null;
    let id = null;
    let disconnected = false;
    res.on('close', () => {
      if (!res.writableFinished) {
        disconnected = true;
        if (id) selectionStreams.cancel(id, 'disconnect');
        else if (job) job.cancel();
      }
    });
    const body = await security.readJsonBody(req);
    if (disconnected) return;
    if (body === undefined) throw new HttpError(400, 'INVALID_REQUEST', '請求內容不可為空');
    if (shuttingDown) throw shuttingDownError(); // 讀內容期間開始關機
    validateSelectionRequest(body);              // 先驗內容（400／413），再看名額
    const slot = selectionStreams.reserve();
    if (!slot) {
      logSelectionStart('full');
      throw selectionPublicError({ code: 'QUEUE_FULL' });
    }
    let outcome;
    try {
      job = runFeature('selection', claudeCtx(req, 'selection'), subtitleDeps, (deps) => translateSelection(body, deps));
      outcome = await settleWithin(job.promise, submitGraceMs);
    } catch (err) {
      slot.release();
      throw err;
    }
    if (disconnected) { slot.release(); return; } // 斷線當下已取消工作
    if (outcome.state === 'pending' && shuttingDown) {
      slot.release();
      job.cancel();
      throw shuttingDownError();
    }
    if (outcome.state === 'pending') {
      id = slot.issue(job);
      sendJson(res, 202, { id });
      // 過期時間從回應送完起算；送完之前斷線由上面的 close 處理撤銷
      if (res.writableFinished) selectionStreams.arm(id);
      else res.once('finish', () => selectionStreams.arm(id));
      logSelectionStart('pending');
      return;
    }
    slot.release();
    if (outcome.state === 'error') {
      logSelectionStart('error', ` code=${(outcome.error && outcome.error.code) || 'ERROR'}`);
      throw outcome.error;
    }
    logSelectionStart('done', ` cached=${outcome.value.cached}`);
    sendJson(res, 200, { done: true, result: outcome.value.result, ...fallbackOf(outcome.value) }, { 'X-Cache': outcome.value.cached ? 'HIT' : 'MISS' });
  }

  // POST /translate/selection/poll { id }
  //   進行中 → 200 { done: false, rev, text }（text：目前全部的半截譯文或 null；rev 變了＝之前給的半截作廢）
  //   完成 → 200 { done: true, result }；失敗 → 與舊端點相同的錯誤狀態與內容；不認得 → 404 UNKNOWN_TICKET
  async function handleSelectionPoll(req, res) {
    security.requireToken(req, store.get().token);
    if (shuttingDown) throw shuttingDownError();
    security.requireJsonContentType(req);
    const body = await security.readJsonBody(req);
    if (shuttingDown) throw shuttingDownError();
    const id = validateSelectionStreamId(body);
    const r = selectionStreams.poll(id);
    if (r.state === 'pending') return sendJson(res, 200, { done: false, rev: r.rev, text: r.text });
    if (r.state === 'done') {
      return sendJson(res, 200, { done: true, result: r.value.result, ...fallbackOf(r.value) }, { 'X-Cache': r.value.cached ? 'HIT' : 'MISS' });
    }
    if (r.state === 'error' && describeError(r.error)) throw r.error;
    throw selectionStreamUnknown(); // 不認得（過期、伺服器重啟過）；被取消的工作不會留在表裡
  }

  // POST /translate/selection/cancel { id } → 200 { ok: true }（不認得的 id 也是）
  // 只讓這個訂閱退出共用工作：還在排隊會取消排隊，已經開始的照常跑完並寫快取
  async function handleSelectionCancel(req, res) {
    security.requireToken(req, store.get().token);
    if (shuttingDown) throw shuttingDownError();
    security.requireJsonContentType(req);
    const body = await security.readJsonBody(req);
    if (shuttingDown) throw shuttingDownError();
    const id = validateSelectionStreamId(body);
    selectionStreams.cancel(id, 'cancel');
    sendJson(res, 200, { ok: true });
  }

  // 輸入框翻譯：結構與 handleTranslateSelection 相同（通行碼、關機檢查、JSON 內容型別、斷線取消），
  // 但沒有快取，所以不設 X-Cache。回應只有 { translation, sameLang }；錯誤一律是 input.js 換好的固定代碼＋固定訊息。
  async function handleTranslateInput(req, res) {
    security.requireToken(req, store.get().token);
    if (shuttingDown) throw new ClaudeError('SHUTTING_DOWN', '伺服器正在關閉，不再接受翻譯');
    security.requireJsonContentType(req);
    let job = null;
    let disconnected = false;
    res.on('close', () => {
      if (!res.writableFinished) {
        disconnected = true;
        if (job) job.cancel();
      }
    });
    const body = await security.readJsonBody(req);
    if (disconnected) return;
    if (body === undefined) throw new HttpError(400, 'INVALID_REQUEST', '請求內容不可為空');
    job = runFeature('input', claudeCtx(req, 'input'), inputDeps, (deps) => translateInput(body, deps));
    const out = await job.promise;
    sendJson(res, 200, { ...out.result, ...fallbackOf(out) });
  }

  // 寫作輔助：結構與 handleTranslateInput 相同（通行碼、關機檢查、JSON 內容型別、斷線取消、沒有 X-Cache）。
  // 回應只有 { text }；write.enabled 關著時 write.js 同步丟 403 FEATURE_DISABLED；
  // 其他錯誤一律是 write.js 換好的固定代碼＋固定訊息。
  async function handleWrite(req, res) {
    security.requireToken(req, store.get().token);
    if (shuttingDown) throw new ClaudeError('SHUTTING_DOWN', '伺服器正在關閉，不再接受翻譯');
    security.requireJsonContentType(req);
    let job = null;
    let disconnected = false;
    res.on('close', () => {
      if (!res.writableFinished) {
        disconnected = true;
        if (job) job.cancel();
      }
    });
    const body = await security.readJsonBody(req);
    if (disconnected) return;
    if (body === undefined) throw new HttpError(400, 'INVALID_REQUEST', '請求內容不可為空');
    job = runFeature('write', claudeCtx(req, 'write'), writeDeps, (deps) => writeText(body, deps));
    const out = await job.promise;
    sendJson(res, 200, { text: out.result.text });
  }

  // ---- 直播字幕：四個短請求端點（邏輯在 live.js）。一律要通行碼（沒有同源豁免）、JSON 內容型別；不受 ticketMode 影響。
  // 錯誤都是 live.js 換好的固定代碼＋固定訊息；這裡不寫 log（live.js 只記數字與代碼）。
  async function readLiveBody(req) {
    security.requireToken(req, store.get().token);
    if (shuttingDown) throw shuttingDownError();
    security.requireJsonContentType(req);
    const body = await security.readJsonBody(req);
    if (shuttingDown) throw shuttingDownError();
    return body;
  }
  // 會話開始時決定引擎（Claude Code 沒裝／沒登入、本機模型可用 → 這次會話用 PLaMo，回應多 fallback:'plamo'）；會話中途不換
  async function handleLiveStart(req, res) {
    const body = await readLiveBody(req);
    const ctx = claudeCtx(req, 'live');
    const { engine, fallback } = engineFor('live', ctx.newScript);
    const out = liveService.start(body, { engine, fallback, ensureIsolation: gatedIsolation(ctx.newScript), claudeCodes: ctx.newScript });
    if (fallback === PLAMO_MODEL) notePlamoFallback('live');
    sendJson(res, 200, out);
  }
  async function handleLiveChunk(req, res) {
    const body = await readLiveBody(req);
    if (body === undefined) throw new HttpError(400, 'INVALID_REQUEST', '請求內容不可為空');
    sendJson(res, 202, liveService.chunk(body));
  }
  async function handleLivePoll(req, res) {
    const disconnect = new AbortController();
    res.on('close', () => { if (!res.writableFinished) disconnect.abort(); });
    const body = await readLiveBody(req);
    if (body === undefined) throw new HttpError(400, 'INVALID_REQUEST', '請求內容不可為空');
    // 新腳本（plans/yakuru-engine-hint.md H1）：真的翻出來的項目帶 engine（那一句實際用的引擎）；舊腳本照舊
    const out = await liveService.poll(body, disconnect.signal, { engine: engineHintOf(req) });
    if (disconnect.signal.aborted) return;
    sendJson(res, 200, out);
  }
  async function handleLiveStop(req, res) {
    // 停用後與關機中都照樣可以清理（冪等）
    security.requireToken(req, store.get().token);
    security.requireJsonContentType(req);
    const body = await security.readJsonBody(req);
    if (body === undefined) throw new HttpError(400, 'INVALID_REQUEST', '請求內容不可為空');
    sendJson(res, 200, liveService.stop(body));
  }

  // ---- 交件／取件（字幕與網頁各一份；config.ticketMode 關著時四條路徑在 handle() 就回 404）----
  // log 只印數量與狀態：不印號碼牌 id、通行碼、字幕內文、網頁段落
  const shuttingDownError = () => new ClaudeError('SHUTTING_DOWN', '伺服器正在關閉，不再接受翻譯');

  // 建一組交件／取件處理器。號碼牌表是同一張，但每份只看得到自己種類的號碼牌
  // （別種類的號碼牌在取件裡回 unknown，drop／urgent 也不會動到它）。
  //   kind：種類標記（'subtitles'｜'webpage'｜'image'）
  //   validate(body)：同步端點的欄位驗證，不合法丟 HttpError（400／413）
  //   translate(body, deps, { urgent })：回傳 { promise, cancel, promote }；promise 成功值帶 [resultField] 與 cached
  //   resultField：回應裡放結果的欄位名（'cues'｜'items'｜'result'）
  //   logSuffix：附在交件／取件 log 行尾的標記（字幕為空字串，log 與抽出前逐字相同）
  //   deps：交給 translate 的依賴（預設 subtitleDeps：字幕與網頁不傳，行為不變；圖片傳 imageDeps）
  //   task：Claude 狀態與暫時改用別的引擎用的功能名（runFeature；預設同 kind）
  //   usesClaude()：這次交件會不會用到 Claude（預設會）；回 false 就不順便確認 Claude 的狀態（圖片翻譯選 Google／PLaMo 時）
  //   canSwitch(body)：這個腳本會不會顯示「暫時改用」的提示（預設會）；回 false 就不換引擎（plans/yakuru-image-one-pipeline.md 第 1 節）
  //   bodyLimit：交件的請求本文上限（位元組；沒給＝security.js 的預設 2 MB）。取件一律是預設
  function makeTicketHandlers({ kind, validate, translate, resultField, logSuffix = '', deps = subtitleDeps, task = kind, usesClaude = () => true, canSwitch = () => true, bodyLimit }) {
    const table = tickets.forKind(kind);
    // 網頁翻譯的結果帶 noInline（這次的引擎或設定不收行內重排）時，原樣放在那一筆結果的最上層；其他種類沒有這個欄位
    const noInlineOf = (value) => (value && value.noInline === true ? { noInline: true } : {});
    const logSubmit = (result, extra = '') => {
      log.info(`[yakuru] ${ts()} 交件 result=${result}${extra} held=${tickets.stats().total}${logSuffix}`);
    };

    // 交件：驗證 → drop → 保留號碼牌位置（沒位置 503，不啟動翻譯）→ 翻譯等 submitGraceMs →
    // 結束了直接回結果（錯誤與同步端點相同），沒結束就發號碼牌 202。
    async function submit(req, res) {
      security.requireToken(req, store.get().token);
      if (shuttingDown) throw shuttingDownError();
      security.requireJsonContentType(req);
      // 斷線取消：發號碼牌之前比照同步端點取消還在排隊的工作；發了之後不取消（沒人領的由號碼牌表回收）
      let job = null;
      let issued = false;
      let disconnected = false;
      res.on('close', () => {
        if (!res.writableFinished) {
          disconnected = true;
          if (job && !issued) job.cancel();
        }
      });
      const body = await security.readJsonBody(req, bodyLimit);
      if (disconnected) return;
      if (body === undefined) throw new HttpError(400, 'INVALID_REQUEST', '請求內容不可為空');
      if (shuttingDown) throw shuttingDownError(); // 讀內容期間開始關機
      const ctx = claudeCtx(req, task, { touch: usesClaude() });
      const { urgent, drop, translateBody } = validateSubmitBody(body, validate);
      table.drop(drop);
      const slot = table.reserve();
      if (!slot) {
        logSubmit('full');
        throw new HttpError(503, 'QUEUE_FULL', '等待取件的翻譯太多了，請稍後再試');
      }
      let outcome;
      try {
        job = runFeature(task, ctx, deps, (d) => translate(translateBody, d, { urgent }), { tagEngine: task === 'subtitles', canSwitch: canSwitch(translateBody) });
        outcome = await settleWithin(job.promise, submitGraceMs);
      } catch (err) {
        slot.release();
        throw err;
      }
      if (disconnected) { slot.release(); return; }
      if (outcome.state === 'pending' && shuttingDown) {
        // 等待期間開始關機：不發號碼牌，比照同步端點回 SHUTTING_DOWN（排隊中的已被佇列結束、執行中的會被殺）
        slot.release();
        throw shuttingDownError();
      }
      if (outcome.state === 'pending') {
        // 未預期的錯誤在結束當下記一次（之後取件只回 500 INTERNAL_ERROR，不重複記）
        const promise = job.promise.catch((err) => {
          const d = describeError(err);
          if (d && !d.expected) log.warn(`[yakuru] ${ts()} 未預期的錯誤（號碼牌）：${err && err.stack ? err.stack : err}`);
          throw err;
        });
        const id = slot.issue({ promise, cancel: job.cancel, promote: job.promote, progress: job.progress, onProgress: job.onProgress });
        issued = true;
        logSubmit('pending', ` cached=- urgent=${urgent}`);
        sendJson(res, 202, { status: 'pending', ticket: id, pollWaitMs: POLL_WAIT_MS });
        return;
      }
      slot.release();
      if (outcome.state === 'error') {
        logSubmit('error', ` code=${(outcome.error && outcome.error.code) || 'ERROR'} urgent=${urgent}`);
        throw outcome.error;
      }
      const out = outcome.value;
      logSubmit('done', ` cached=${out.cached} urgent=${urgent}`);
      sendJson(res, 200, { status: 'done', [resultField]: out[resultField], ...noInlineOf(out), ...fallbackOf(out), ...engineOf(out, ctx.engineHint) }, { 'X-Cache': out.cached ? 'HIT' : 'MISS' });
    }

    // 號碼牌表的一筆 → 取件回應的一筆（seen：這次取件看過的進度版本；有比它新的進度才帶 partial；
    // engineHint：這個取件請求的腳本認得 engine——以取件請求為準，不看當初交件的請求）
    function toPollResult(r, seen, engineHint) {
      if (r.state === 'done') return { ticket: r.id, status: 'done', [resultField]: r.value[resultField], cached: r.value.cached, ...noInlineOf(r.value), ...fallbackOf(r.value), ...engineOf(r.value, engineHint) };
      if (r.state === 'error') {
        const d = describeError(r.error);
        if (!d) return { ticket: r.id, status: 'unknown' }; // 工作被取消：當成不認得，腳本重新交件
        return { ticket: r.id, status: 'error', httpStatus: d.status, error: { code: d.body.error.code, message: d.body.error.message } };
      }
      if (seen && r.state === 'pending' && r.progress && r.progress.version > (seen[r.id] || 0)) {
        const p = r.progress;
        return { ticket: r.id, status: 'pending', partial: { attempt: p.attempt, version: p.version, items: p.items } };
      }
      return { ticket: r.id, status: r.state }; // pending／unknown
    }

    // 取件：驗證 → drop → urgent → 標記被問過 → 有結果立刻回，否則等到任一張有結果／等滿 waitMs／斷線
    async function poll(req, res) {
      security.requireToken(req, store.get().token);
      if (shuttingDown) throw shuttingDownError();
      security.requireJsonContentType(req);
      const disconnect = new AbortController();
      res.on('close', () => { if (!res.writableFinished) disconnect.abort(); });
      const body = await security.readJsonBody(req);
      if (disconnect.signal.aborted) return;
      if (body === undefined) throw new HttpError(400, 'INVALID_REQUEST', '請求內容不可為空');
      if (shuttingDown) throw shuttingDownError();
      const { tickets: ids, waitMs, drop, urgent, seen } = validatePollBody(body);
      table.drop(drop);
      table.promote(urgent);
      table.touch(ids);
      await table.wait(ids, waitMs, disconnect.signal, seen);
      if (disconnect.signal.aborted) return; // 結果留在表裡，下一筆取件領得到
      const engineHint = engineHintOf(req);
      const results = table.peek(ids).map((r) => toPollResult(r, seen, engineHint));
      sendJson(res, 200, { results });
      if (res.writableEnded) table.markCollected(ids); // 真的送出了才算「已被領過」
      const n = { done: 0, error: 0, pending: 0, unknown: 0 };
      for (const r of results) n[r.status] += 1;
      const partialN = results.filter((r) => r.partial).length;
      if (n.pending < results.length) {
        log.info(`[yakuru] ${ts()} 取件 tickets=${results.length} done=${n.done} error=${n.error} pending=${n.pending} unknown=${n.unknown}${partialN ? ` partial=${partialN}` : ''} held=${tickets.stats().total}${logSuffix}`);
      }
    }

    return { submit, poll };
  }

  const subtitleTickets = makeTicketHandlers({
    kind: 'subtitles', validate: validateRequest, translate: translateSubtitles, resultField: 'cues',
  });
  const webpageTickets = makeTicketHandlers({
    kind: 'webpage', validate: validateWebpageRequest, translate: translateWebpage, resultField: 'items', logSuffix: ' task=webpage',
  });
  // 圖片翻譯：只有交件／取件（沒有同步端點），不受 ticketMode 開關影響（不在 TICKET_PATHS）。
  // 交件 200 { status:'done', result: { width, height, blocks } }｜202 號碼牌；取件的 done 結果帶 result 與 cached。
  // 名額滿（8 筆進行中）、開關關著、請求不合法：translateImage 同步丟錯，交件當場還回號碼牌位置。
  // 交件可以直接帶圖片內容（base64，最多 3.5 MB 的圖）：只有這一條的本文上限放寬到 6 MB，取件與其他路徑仍是 2 MB
  const imageTickets = makeTicketHandlers({
    kind: 'image', validate: validateImageRequest, translate: translateImage, resultField: 'result', logSuffix: ' task=image', deps: imageDeps,
    usesClaude: () => imageTranslatorOf(store.get()) === 'claude', canSwitch: (body) => body.fallbackNotice === true, bodyLimit: IMAGE_SUBMIT_BODY_BYTES,
  });

  // 人名對照表：結構與 handleTranslateSubtitles 相同（通行碼、關機檢查、JSON 內容型別、斷線取消、X-Cache）
  async function handleTranslateGlossary(req, res) {
    security.requireToken(req, store.get().token);
    if (shuttingDown) throw new ClaudeError('SHUTTING_DOWN', '伺服器正在關閉，不再接受翻譯');
    security.requireJsonContentType(req);
    let job = null;
    let disconnected = false;
    res.on('close', () => {
      if (!res.writableFinished) {
        disconnected = true;
        if (job) job.cancel();
      }
    });
    const body = await security.readJsonBody(req);
    if (disconnected) return;
    if (body === undefined) throw new HttpError(400, 'INVALID_REQUEST', '請求內容不可為空');
    // Claude Code 沒裝／沒登入（腳本認得新狀態時）：跳過，不呼叫 claude、不寫快取，回空的對照表（字幕照樣翻，只是沒有人名對照）
    const ctx = claudeCtx(req, 'glossary');
    const skip = () => sendJson(res, 200, { entries: [] }, { 'X-Cache': 'MISS' });
    // 影片字幕選 Google：用不到對照表，也不該把片名與人名送 Claude → 同樣跳過（plans/yakuru-google-all-tasks.md 2.1）
    if (store.get().models.subtitles === GOOGLE_MODEL) {
      validateGlossaryRequest(body);
      return skip();
    }
    const snap = snapshotOf('glossary');
    // 字幕用 PLaMo、所選的 AI 還沒同意：字幕照翻，只是沒有對照表
    const noAi = snap.disabled && store.get().models.subtitles === PLAMO_MODEL;
    if (noAi || (ctx.newScript && claudeUnavailable(stateOfProvider(snap.provider)))) {
      validateGlossaryRequest(body); // 不合法照舊 400
      return skip();
    }
    job = runFeature('glossary', ctx, subtitleDeps, (deps) => translateGlossary(body, deps));
    let out;
    try {
      out = await job.promise;
    } catch (err) {
      if (ctx.newScript && err && NOT_READY_CODES.has(err.code)) return skip();
      throw err;
    }
    sendJson(res, 200, { entries: out.entries }, { 'X-Cache': out.cached ? 'HIT' : 'MISS' });
  }

  // 每次從磁碟讀（腳本改版不用重啟）；任何讀檔或解析失敗都只回 null，不讓 /api/settings 出錯
  async function readUserscriptVersion() {
    try {
      return parseUserscriptVersion(await fs.promises.readFile(userscriptPath, 'utf8'));
    } catch {
      return null;
    }
  }

  async function handleGetSettings(req, res) {
    apiAuth(req); // 授權檢查一定在任何 await 之前
    // ?claude=fresh：腳本重新翻譯「頁內對照表是暫時改用的引擎翻的」頁之前才帶（plans/yakuru-claude-onboarding.md）。這種頁的段落
    // 全在對照表裡、不會送功能請求，不先確認的話 webpageEngine 永遠是舊的。Claude 沒裝／沒登入時照功能請求的規則（60 秒間隔、
    // 合併探測、30 秒上限）確認一次再回；一般的讀設定（設定頁、各分頁）不帶，不確認也不多等
    if (new URL(req.url, 'http://127.0.0.1').searchParams.get('claude') === 'fresh' && claudeUnavailable(stateOfProvider(snapshotOf('webpage').provider || aiProviderOf(store.get())))) {
      const probing = touchProvider('webpage');
      if (probing) await Promise.race([probing, delay(PROBE_TIMEOUT_MS)]);
    }
    const userscriptVersion = await readUserscriptVersion();
    const appVersion = (await readCurrentVersion()).current;
    sendJson(res, 200, {
      settings: toResponseSettings(store.get()),
      meta: {
        listeningPort,
        restartRequired: restartRequired(),
        allowedModels: [...ALLOWED_MODELS],
        // 可以選「PLaMo 3（本機）」（models.<用途>＝'plamo'）的用途；直播字幕另用 live.engine
        plamoTasks: [...PLAMO_TASKS],
        // 可以選「Google 翻譯」的用途：models.<用途>＝'google' 的那些，加上直播字幕（值存在 live.engine，不是 models.live）。
        // 設定頁看有沒有 'live' 決定直播下拉要不要列 Google（舊伺服器沒有 → 不列）
        googleTasks: [...GOOGLE_TASKS, 'live'],
        webpageModels: webpageModelsOf(store.get()),
        // 網頁翻譯現在實際會用的引擎：設定值，或 Claude Code 沒裝／沒登入時暫時改用的引擎（plans/yakuru-claude-onboarding.md）。
        // 腳本拿它和 webpageModel 一起當頁內對照表的「引擎世代」，變了就清表重送（舊伺服器沒有這個鍵）
        webpageEngine: engineFor('webpage', true).engine,
        // 目前用哪個 AI、每家狀態（plans/yakuru-other-ai.md；舊伺服器沒有這個鍵）
        ai: aiStatus(),
        inlineMinUnits: MIN_UNITS,   // 帶 units 的段落最少幾個單位（腳本讀到 1 才會送只有一個單位的段落；舊伺服器沒有這個鍵）
        targetLangs: [...TARGET_LANGS],
        uiLangs: [...UI_LANGS],
        // 這個伺服器認得 general.uiLangFollow（介面語言跟著預設目標語言）：設定頁看到才列出「跟著」、選固定語言才一起送 uiLangFollow:false
        // （舊伺服器沒有這個鍵；它的 sanitizePatch 遇到不認得的鍵會回 400）
        uiLangFollow: true,
        // 圖片交件可以直接帶圖片內容（imageBase64＋mediaType；漫畫閱讀器的 canvas／blob 圖）：腳本看到才提供「翻譯畫面這一頁」與 blob 圖的按鈕
        // （舊伺服器沒有這個鍵 → 腳本只走網址，既有行為不變）
        imageContent: true,
        // 收接縫的交件（join；plans/yakuru-webtoon-join.md 第 3 節）：本機元件裝好才有這個鍵，腳本看到才送
        ...(mangaLocalHost.available() ? { imageJoin: true } : {}),
        // 程式版本（readCurrentVersion()；不明是 null）與伺服器附的腳本版本（@version；橘色落後提示與各功能的腳本門檻用它）各自獨立
        appVersion,
        userscriptVersion,
        // 顯示卡記憶體的估計表（vram.js 是唯一的一份；設定頁用它算「目前選的組合估計要多少」，不自己抄常數）
        vram: vram.publicTable(),
        // 漫畫本機翻譯的元件裝好沒（只看檔案，不跑 Python）：設定頁據此決定圖片翻譯能不能選 Google／PLaMo（舊伺服器沒有這個鍵）
        mangaLocal: { installed: mangaLocalHost.available() },
      },
    });
  }

  // POST /api/update/check {}：設定頁「伺服器」分頁的「檢查更新」（plans/imt-lite-dist-stage3.md 3d）。
  // 伺服器去查 GitHub 的 releases/latest（update-check.js），回 { current, latest, hasUpdate, isRelease }；換檔只由系統匣做，這裡不碰任何檔。
  // 授權同其他設定 API（/api/* 不受腳本相容下限限制）；同時多個請求共用同一次查詢
  let updateCheckInFlight = null;
  // 程式（發佈）版本 { current, isRelease }，規則和系統匣（ImtTray.cs 的 File.Exists(release.json)）相同：
  // release.json 是檔案 → 公開版：version 是 x.y.z 回它；讀不到、看不懂、缺 version、格式不對 → current: null（仍是公開版，不改讀 package.json）。
  // release.json 不是檔案（不存在）→ git clone：讀 package.json 的 version（不合一樣回 null）。任何情況都不退回腳本版本。
  // 每次從磁碟讀；檔頭的 BOM 略過（系統匣讀檔也略過）
  async function readVersionField(file) {
    try {
      const v = JSON.parse((await fs.promises.readFile(file, 'utf8')).replace(/^﻿/, '')).version;
      return updateCheck.isVersion(v) ? v : null;
    } catch {
      return null;
    }
  }
  async function readCurrentVersion() {
    let isRelease = false;
    try { isRelease = (await fs.promises.stat(releaseJsonPath)).isFile(); } catch { /* 不存在：git clone */ }
    return { current: await readVersionField(isRelease ? releaseJsonPath : packageJsonPath), isRelease };
  }
  async function handleUpdateCheck(req, res) {
    apiAuth(req);
    security.requireJsonContentType(req);
    const body = await security.readJsonBody(req);
    if (body !== undefined && (body === null || typeof body !== 'object' || Array.isArray(body))) {
      throw new HttpError(400, 'INVALID_REQUEST', '請求內容必須是 JSON 物件（例如 {}）');
    }
    const cur = await readCurrentVersion();
    if (!updateCheckInFlight) {
      updateCheckInFlight = updateCheck.checkLatest({ get: updateCheckOptions.get, timeoutMs: updateCheckOptions.timeoutMs })
        .finally(() => { updateCheckInFlight = null; });
    }
    let latest;
    try {
      latest = await updateCheckInFlight;
    } catch (e) {
      if (e instanceof updateCheck.UpdateCheckError) throw new HttpError(e.status, e.code, e.message);
      throw e;
    }
    const hasUpdate = updateCheck.isVersion(cur.current) ? updateCheck.compareVersions(latest.version, cur.current) > 0 : true;
    sendJson(res, 200, { current: cur.current, latest: latest.version, hasUpdate, isRelease: cur.isRelease });
  }

  async function handlePutSettings(req, res) {
    apiAuth(req);
    security.requireJsonContentType(req);
    const body = await security.readJsonBody(req);
    if (body === undefined) throw new HttpError(400, 'INVALID_REQUEST', '請求內容不可為空');
    const { errors, patch } = sanitizePatch(body);
    if (errors.length) throw new HttpError(400, 'INVALID_SETTINGS', '設定值不正確', errors);
    let result;
    try {
      result = await store.update(patch);
    } catch (e) {
      if (e instanceof ConfigError) throw new HttpError(400, 'INVALID_SETTINGS', '設定值不正確', e.details);
      throw new HttpError(500, 'CONFIG_WRITE_FAILED', `寫入 config.json 失敗：${e.message}`);
    }
    const { settings, previous } = result;
    if (settings.concurrency !== previous.concurrency) queue.setConcurrency(settings.concurrency);
    liveService.onSettingsChange(previous, settings);
    plamoHost.sync('settings'); // 選了 PLaMo → 載入／取消倒數（崩潰後也在這裡重試）；都不選了 → 60 秒後釋放
    haasHost.sync('settings'); // 同上：裝了 Haas-ja 而且直播字幕選它 → 開 speech serve；不選了 → 60 秒後停
    sendJson(res, 200, { ok: true, settings: toResponseSettings(settings), restartRequired: restartRequired() });
  }

  // 油猴腳本懸浮球面板的窄權限寫入。和 PUT /api/settings 不同：一律要通行碼（沒有同源豁免，網頁裡的腳本
  // 跑在任意網站上）、只收 QUICK_KEYS 列的鍵，其他鍵整筆 400、不落盤。
  //   targetLang → general.targetLang、displayMode → general.displayMode、scope → webpage.scope（值的檢查交給 validateSettings）
  //   autoTranslateSite: { host, enabled } → webpage.autoTranslateSites 單項新增／移除（host 必須已正規化，見 config.isSiteHost）
  // 整筆在 store.mutate 裡依當下最新的清單計算，和其他寫入不會交錯。回應的 settings 不含通行碼；這裡不寫 log。
  async function handlePatchQuickSettings(req, res) {
    security.requireToken(req, store.get().token); // 授權檢查一定在任何 await 之前
    security.requireJsonContentType(req);
    const body = await security.readJsonBody(req);
    if (body === undefined) throw new HttpError(400, 'INVALID_REQUEST', '請求內容不可為空');
    // 可選模型清單只在要改模型時才算（要查 PLaMo 檔案在不在）；授權檢查已在上面做完
    const ctx = isPlainObjectBody(body) && Object.prototype.hasOwnProperty.call(body, 'webpageModel') ? { webpageModels: webpageModelsOf(store.get()) } : {};
    const errors = validateQuickBody(body, ctx);
    if (errors.length) throw new HttpError(400, 'INVALID_SETTINGS', '設定值不正確', errors);
    let result;
    try {
      result = await store.mutate((cur) => quickPatch(cur, body));
    } catch (e) {
      if (e instanceof ConfigError) throw new HttpError(400, 'INVALID_SETTINGS', '設定值不正確', e.details);
      throw new HttpError(500, 'CONFIG_WRITE_FAILED', `寫入 config.json 失敗：${e.message}`);
    }
    // 網頁翻譯模型真的換了才同步本機 PLaMo（選了 → 載入；改走 → 倒數釋放）；只改語言等不碰它的崩潰計數
    const prevModel = result.previous && result.previous.models ? result.previous.models.webpage : undefined;
    if (result.settings.models && result.settings.models.webpage !== prevModel) plamoHost.sync('settings');
    const { token, ...settings } = toResponseSettings(result.settings); // eslint-disable-line no-unused-vars
    sendJson(res, 200, { ok: true, settings });
  }

  async function handleStatus(req, res) {
    apiAuth(req);
    const v = await getVersion();
    noteVersion(v);
    const s = store.get();
    const iso = isolation;
    // 唯讀：程式版本（readCurrentVersion()）與伺服器附的腳本版本（@version）；不明是 null
    const appVersion = (await readCurrentVersion()).current;
    const userscriptVersion = await readUserscriptVersion();
    sendJson(res, 200, {
      ok: true,
      listeningPort,
      configuredPort: s.port,
      restartRequired: restartRequired(),
      appVersion,
      userscriptVersion,
      claudeVersion: v.ok ? v.version : null,
      queue: queue.getStats(),
      cache: await cache.getStats(),
      isolation: {
        ok: isolationPromise ? null : iso.ok,
        reason: isolationPromise ? null : iso.reason,
        reasonCode: isolationPromise ? null : iso.reasonCode ?? null,
        checkedVersion: iso.checkedVersion,
        tools: iso.init && Array.isArray(iso.init.tools) ? iso.init.tools.length : null,
        mcpServers: iso.init && Array.isArray(iso.init.mcp_servers) ? iso.init.mcp_servers.length : null,
        permissionMode: iso.init ? iso.init.permissionMode ?? null : null,
      },
      // Claude Code 的可用狀態（state：null＝還沒確認｜ok｜missing｜not-logged-in｜unusable）與各功能暫時改用的引擎
      claude: claudeStatus(),
      ai: aiStatus(),
      history: history.list(),
      // 直播字幕摘要（pythonPath 只在這裡唯讀顯示；設定頁不能改，要改請手動編輯 config.json 的 live.pythonPath）
      live: liveService.status(),
      // 本機 PLaMo（llama-server）的唯讀狀態：loaded｜loading｜releasing（releaseInMs）｜stopped｜error（設定頁「模型」分頁的狀態列、
      // 「立即釋放」與「重新載入」按鈕用）；serverFound／modelFound：執行檔與所選大小（plamo.size）的模型在不在（檔案不在時各功能的
      // PLaMo 選項不可選）；sizes：各大小的模型檔在不在
      plamo: { ...plamoHost.status(), ...plamoFiles(s) },
      // 直播字幕的語音辨識（Whisper）唯讀狀態：loaded｜loading｜releasing（releaseInMs）｜stopped｜error（設定頁「直播字幕」分頁的狀態列與「立即釋放」用）
      // engine＝辨識引擎（whisper｜haas）：worker 在跑或停在錯誤時是它啟動用的那個，否則是設定值（live.asrEngine）
      whisper: whisperSummary(),
      // 只在直接執行 server.js 時才有：實例檔的狀態。ok=false＝本機模型與語音辨識不會啟動；
      // reasonCode：CLEANUP_INCOMPLETE（上次留下的子行程沒清乾淨）｜INSTANCE_FILE（實例檔寫不進去），reason 是細節
      ...(typeof instanceStatus === 'function' ? { instance: instanceStatus() } : {}),
      // 設定選了 Haas（live.asrEngine === 'haas'）、伺服器自己開的 speech 還沒停（改選 Whisper 後的倒數中），或 Haas-ja 元件沒裝
      //（有元件根目錄時；設定頁要知道有沒有使用者自己開的服務，決定 Haas-ja 選項能不能選）才有：url／model 只能手動改 config.json（設定頁只顯示，不在 /api/settings 裡）；
      // reachable＝/v1/models 有回應、modelFound＝清單裡有 model（5 秒快取，最多等 1 秒；不送音訊）；
      // installed＝受管的 Haas-ja 檔案都在；host＝伺服器自己開的 speech 的狀態（haas-host.js 的 status）
      ...(s.live.asrEngine === 'haas' || !['stopped', 'missing'].includes(haasHost.status().state) || (componentsRoot && !haasInstalled())
        ? { haas: { url: s.live.haasUrl, model: s.live.haasModel, ...(await liveHaas.probe(s.live.haasUrl, s.live.haasModel)), installed: haasInstalled(), host: haasHostStatus() } }
        : {}),
    });
  }
  function haasInstalled() {
    const f = haasFiles(componentsRoot);
    return f.speechFound && f.modelFound;
  }
  function haasHostStatus() {
    const h = haasHost.status();
    return { state: h.state, errorCode: h.errorCode, releaseInMs: h.releaseInMs };
  }
  // 語音辨識的狀態摘要（/api/status 與「立即釋放」的回應共用）：live.js 的 whisperStatus() 再加辨識引擎
  function whisperSummary() {
    return { ...liveService.whisperStatus(), engine: liveService.asrEngine() };
  }
  // 網頁翻譯可選的模型（懸浮球面板的下拉、PATCH /api/settings/quick 的 webpageModel 白名單）：
  // 目前所選 AI 的模型（還沒同意就不列）＋PLaMo（執行檔與所選大小的模型都在才列）＋Google
  function webpageModelsOf(cfg) {
    const provider = aiProviderOf(cfg);
    const out = provider === 'claude' ? [...ALLOWED_MODELS] : aiAccepted(cfg, provider) ? [...AI_MODELS[provider]] : [];
    if (PLAMO_TASKS.includes('webpage')) {
      const f = plamoFiles(cfg);
      if (f.serverFound && f.modelFound) out.push(PLAMO_MODEL);
    }
    if (GOOGLE_TASKS.includes('webpage')) out.push(GOOGLE_MODEL);
    return out;
  }
  function plamoFiles(cfg) {
    let a = {};
    try { a = livePlamo.availability(cfg) || {}; } catch { a = {}; }
    const out = { serverFound: a.serverFound === true, modelFound: a.modelFound === true };
    // sizes：各模型大小的檔案在不在（設定頁「模型大小」下拉不列缺檔的）；檢查沒給就不帶（設定頁當成不知道、不擋）
    if (a.sizes && typeof a.sizes === 'object') out.sizes = Object.fromEntries(Object.entries(a.sizes).map(([k, v]) => [k, v === true]));
    // config.json 手動指定了模型檔（live.plamoModelPath）：大小選項不生效，設定頁把大小下拉變灰並說明（只回旗標、不回路徑）
    const mp = cfg && cfg.live && typeof cfg.live.plamoModelPath === 'string' ? cfg.live.plamoModelPath.trim() : '';
    if (mp) out.overrideActive = true;
    return out;
  }

  // GET /api/gpu：設定頁「模型」分頁的顯示卡記憶體卡片（A131）。按需查一次 nvidia-smi（固定參數、不經 shell、逾時 5 秒；不快取、不輪詢）：
  // { available, name, totalMb, usedMb, errorCode }。usedMb 是整張顯示卡目前已用（含其他程式）。查不到 → 200＋available:false
  //（errorCode GPU_UNAVAILABLE／GPU_TIMEOUT），不回 500。授權同其他設定 API
  async function handleGpuGet(req, res) {
    apiAuth(req);
    let g;
    try { g = await (gpuQuery || vram.queryGpuUsage)(); } catch { g = null; }
    if (!g || typeof g !== 'object') g = { available: false, name: null, totalMb: null, usedMb: null, errorCode: 'GPU_UNAVAILABLE' };
    sendJson(res, 200, {
      available: g.available === true,
      name: typeof g.name === 'string' ? g.name : null,
      totalMb: Number.isFinite(g.totalMb) ? g.totalMb : null,
      usedMb: Number.isFinite(g.usedMb) ? g.usedMb : null,
      errorCode: g.available === true ? null : (typeof g.errorCode === 'string' ? g.errorCode : 'GPU_UNAVAILABLE'),
    });
  }

  // POST /api/haas/restart {}：設定頁的「重新啟動」（伺服器自己開的 Haas-ja 停在錯誤時）。想用才動作；否則 409 HAAS_NOT_WANTED
  async function handleHaasRestart(req, res) {
    apiAuth(req);
    security.requireJsonContentType(req);
    const body = await security.readJsonBody(req);
    if (body !== undefined && (body === null || typeof body !== 'object' || Array.isArray(body))) {
      throw new HttpError(400, 'INVALID_REQUEST', '請求內容必須是 JSON 物件（例如 {}）');
    }
    const r = haasHost.restart();
    if (!r.ok) {
      if (r.code === 'SHUTTING_DOWN') throw shuttingDownError();
      throw new HttpError(409, r.code, '直播字幕沒有選用 Haas-ja，或 Haas-ja 元件還沒安裝');
    }
    sendJson(res, 200, { ok: true, host: haasHostStatus() });
  }

  // POST /api/claude/recheck {}：設定頁「重新檢查」。立刻重新找 claude、重跑自檢（需要時）、確認登入（和自動重試合併成一次），
  // 等結果回 { ok, claude }（形狀同 /api/status 的 claude）。授權同其他設定 API
  async function handleClaudeRecheck(req, res) {
    apiAuth(req);
    security.requireJsonContentType(req);
    const body = await security.readJsonBody(req);
    if (body !== undefined && (body === null || typeof body !== 'object' || Array.isArray(body))) {
      throw new HttpError(400, 'INVALID_REQUEST', '請求內容必須是 JSON 物件（例如 {}）');
    }
    if (shuttingDown) throw shuttingDownError();
    await claudeState.recheck();
    sendJson(res, 200, { ok: true, claude: claudeStatus() });
  }

  // POST /api/plamo/reload {}：設定頁的「重新載入」（本機模型 error 時）。有功能選 PLaMo 才動作（重設崩潰重啟次數、重新載入）；
  // 沒有 → 409 PLAMO_NOT_WANTED。通行碼驗證同其他設定 API
  async function handlePlamoReload(req, res) {
    apiAuth(req);
    security.requireJsonContentType(req);
    const body = await security.readJsonBody(req);
    if (body !== undefined && (body === null || typeof body !== 'object' || Array.isArray(body))) {
      throw new HttpError(400, 'INVALID_REQUEST', '請求內容必須是 JSON 物件（例如 {}）');
    }
    const r = plamoHost.reload();
    if (!r.ok) {
      if (r.code === 'SHUTTING_DOWN') throw shuttingDownError();
      throw new HttpError(409, r.code, '沒有任何功能選用本機翻譯模型，不需要載入');
    }
    sendJson(res, 200, { ok: true, plamo: { ...plamoHost.status(), ...plamoFiles(store.get()) } });
  }

  // POST /api/plamo/release {}：設定頁的「立即釋放」。只有 releasing（沒有任何功能選 PLaMo、倒數中）且沒有會話在用才停；
  // 否則 409（PLAMO_NOT_RELEASING／PLAMO_IN_USE）不動作。通行碼驗證同其他設定 API
  async function handlePlamoRelease(req, res) {
    apiAuth(req);
    security.requireJsonContentType(req);
    const body = await security.readJsonBody(req);
    if (body !== undefined && (body === null || typeof body !== 'object' || Array.isArray(body))) {
      throw new HttpError(400, 'INVALID_REQUEST', '請求內容必須是 JSON 物件（例如 {}）');
    }
    const r = plamoHost.releaseNow();
    if (!r.ok) {
      throw new HttpError(409, r.code, r.code === 'PLAMO_IN_USE' ? '本機翻譯模型還有翻譯或直播字幕在用，等它結束才能釋放' : '還有功能選用本機翻譯模型（或本來就沒載入），不能釋放');
    }
    await plamoHost.waitStopped(); // 等 llama-server 確認結束才回（最多 5 秒；逾時回 state:'stopping'，設定頁顯示「釋放中」並短輪詢）
    sendJson(res, 200, { ok: true, plamo: plamoHost.status() });
  }

  // POST /api/whisper/release {}：設定頁「直播字幕」分頁的「立即釋放」（語音辨識）。沒有直播會話在用、Whisper 已載入（倒數中或沒會話）才停；
  // 會話在用 → 409 WHISPER_IN_USE；本來就沒載入 → 409 WHISPER_NOT_LOADED。等 worker 確認結束才回 stopped（逾時 stopping）。通行碼驗證同其他設定 API
  async function handleWhisperRelease(req, res) {
    apiAuth(req);
    security.requireJsonContentType(req);
    const body = await security.readJsonBody(req);
    if (body !== undefined && (body === null || typeof body !== 'object' || Array.isArray(body))) {
      throw new HttpError(400, 'INVALID_REQUEST', '請求內容必須是 JSON 物件（例如 {}）');
    }
    const r = liveService.releaseWhisperNow();
    if (!r.ok) {
      if (r.code === 'SHUTTING_DOWN') throw shuttingDownError();
      throw new HttpError(409, r.code, r.code === 'WHISPER_IN_USE' ? '直播字幕還在用語音辨識，關掉直播字幕後才能釋放' : '語音辨識本來就沒載入，不需要釋放');
    }
    await liveService.waitWhisperExited(); // 等 worker 確認結束才回（上限 live.js 的 releaseWaitMs＝5 秒；逾時回 state:'stopping'）
    sendJson(res, 200, { ok: true, whisper: whisperSummary() });
  }

  async function handleCacheClear(req, res) {
    apiAuth(req);
    security.requireJsonContentType(req);
    const body = await security.readJsonBody(req);
    if (body !== undefined && (body === null || typeof body !== 'object' || Array.isArray(body))) {
      throw new HttpError(400, 'INVALID_REQUEST', '請求內容必須是 JSON 物件（例如 {}）');
    }
    const r = await cache.clear();
    log.info(`[yakuru] ${ts()} 已清除快取：${r.removedFiles} 個檔案、${r.freedBytes} bytes`);
    sendJson(res, 200, { ok: true, removedFiles: r.removedFiles, freedBytes: r.freedBytes });
  }

  // ---- 設定頁瀏覽與修改網頁翻譯快取（plans/imt-lite-cache-edit.md）----
  // 網頁段落的快取檔有上限（原文 4000 字、譯文最多 16000 字，UTF-8 與 JSON 跳脫後遠小於這個值）：更大的檔（字幕、圖片）不讀
  const CACHE_LIST_MAX_BYTES = 256 * 1024;
  let cacheListSeq = 0;   // 同一時間只跑一個列出：新的進來，舊的在下一個檔之間停下
  async function handleCacheList(req, res) {
    apiAuth(req);
    const sp = new URL(req.url, 'http://127.0.0.1').searchParams;
    const q = sp.get('q') || '';
    if (q.length > 200) throw new HttpError(400, 'INVALID_REQUEST', '搜尋字串最多 200 字');
    const int = (name, def, min, max) => {
      const raw = sp.get(name);
      if (raw === null || raw === '') return def;
      if (!/^\d{1,6}$/.test(raw)) throw new HttpError(400, 'INVALID_REQUEST', `${name} 必須是整數`);
      const n = Number(raw);
      if (n < min || n > max) throw new HttpError(400, 'INVALID_REQUEST', `${name} 必須在 ${min} 到 ${max} 之間`);
      return n;
    };
    const offset = int('offset', 0, 0, 100000);
    const limit = int('limit', 50, 1, 100);
    const mine = ++cacheListSeq;
    // 用戶端放棄（逾時、關頁）也停下：回應還沒送就關了連線
    let gone = false;
    res.on('close', () => { if (!res.writableEnded) gone = true; });
    const out = await cache.list({ task: 'webpage', query: q, offset, limit, maxBytes: CACHE_LIST_MAX_BYTES, isStale: () => gone || mine !== cacheListSeq });
    if (out === null) throw new HttpError(409, 'SUPERSEDED', '有更新的列出請求，這一次已停止');
    sendJson(res, 200, { ...out, entries: out.entries.map((e) => ({ ...e, editable: sourceEditable(e.source) })) });
  }

  // 前置條件在 cache.update／remove 的回呼裡用剛讀出的項目檢查（不另讀一次）
  const notWebpage = () => new HttpError(409, 'NOT_EDITABLE', '這一筆不是網頁翻譯的快取');
  async function handleCacheEdit(req, res, key) {
    apiAuth(req);
    security.requireJsonContentType(req);
    const body = await security.readJsonBody(req);
    if (body === null || typeof body !== 'object' || Array.isArray(body) || typeof body.text !== 'string') {
      throw new HttpError(400, 'INVALID_REQUEST', '請求內容必須是 { text: 譯文 }');
    }
    const next = await cache.update(key, (entry) => {
      if (entry.task !== 'webpage') throw notWebpage();
      if (!sourceEditable(entry.source)) throw new HttpError(409, 'NOT_EDITABLE', '這一筆的格式不能在這裡修改');
      const why = validateEditedText(entry.source, body.text);
      if (why) throw new HttpError(400, 'INVALID_TRANSLATION', why);
      return { ...entry, data: { ...entry.data, text: body.text }, editedAt: new Date().toISOString(), edited: true };
    });
    if (!next) throw new HttpError(404, 'NOT_FOUND', '找不到這一筆快取（可能已被清除）');
    log.info(`[yakuru] ${ts()} 已修改網頁翻譯快取 key=${key.slice(0, 8)} len=${body.text.length}`);
    sendJson(res, 200, { ok: true, key, text: next.data.text, editedAt: next.editedAt });
  }

  async function handleCacheDelete(req, res, key) {
    apiAuth(req);
    security.requireJsonContentType(req);
    const body = await security.readJsonBody(req);
    if (body !== undefined && (body === null || typeof body !== 'object' || Array.isArray(body))) {
      throw new HttpError(400, 'INVALID_REQUEST', '請求內容必須是 JSON 物件（例如 {}）');
    }
    const removed = await cache.remove(key, (entry) => { if (entry.task !== 'webpage') throw notWebpage(); });
    if (!removed) throw new HttpError(404, 'NOT_FOUND', '找不到這一筆快取（可能已被清除）');
    log.info(`[yakuru] ${ts()} 已刪除網頁翻譯快取 key=${key.slice(0, 8)}`);
    sendJson(res, 200, { ok: true });
  }
  // ---- 可選元件（plans/imt-lite-dist-stage2.md 的 API 節）----
  // GET /api/components[?recheck=1] → { manifestError, env, job, recovery, stateUnreadable, components: [...] }（recheck＝重跑自檢、重查顯示卡）
  // POST /api/components/install、/remove、/takeover（只收 python-env） { id, confirm: true } → 202 { ok, id, action, phase }；POST /api/components/cancel { id } → 202
  // 內文只收這幾個鍵（不收網址、路徑、版本）；授權同其他設定 API（通行碼或設定頁同源）
  async function handleComponentsGet(req, res) {
    apiAuth(req);
    const recheck = new URL(req.url, 'http://127.0.0.1').searchParams.get('recheck') === '1';
    sendJson(res, 200, await components.describe({ recheck }));
  }
  const componentsAction = (action) => async (req, res) => {
    apiAuth(req);
    security.requireJsonContentType(req);
    const body = await security.readJsonBody(req);
    if (shuttingDown) throw shuttingDownError();
    if (body === undefined) throw new HttpError(400, 'INVALID_REQUEST', '請求內容不可為空');
    sendJson(res, 202, await components.request(action, body));
  };

  // ---- Claude 用贈送的 API 額度或月費（plans/yakuru-api-credit.md「做法」3）----
  // GET /api/claude-credit、POST /api/claude-credit/key { key }、/clear {}、/enable { confirmed: true }、/disable {}、/period { amountUsd?, expiresOn?, restart?, confirm? }
  // 成功都回同一份 claude-credit.js 的 view()。只收設定頁同源的請求：網頁與瀏覽器腳本拿得到通行碼，所以帶通行碼也不行
  function requireSettingsPage(req) {
    if (!security.isSameOriginPage(req, listeningPort)) throw new HttpError(403, 'FORBIDDEN', '只有設定頁可以讀取或修改 API 額度的設定');
  }
  async function handleCreditGet(req, res) {
    requireSettingsPage(req);
    sendJson(res, 200, credit.view());
  }
  const creditAction = (action) => async (req, res) => {
    requireSettingsPage(req);
    security.requireJsonContentType(req);
    const body = await security.readJsonBody(req);
    if (shuttingDown) throw shuttingDownError();
    if (!isPlainObject(body)) throw invalid('請求內容必須是 JSON 物件（例如 {}）');
    sendJson(res, 200, await action(body));
  };
  function setCreditKey(body) {
    if (Object.keys(body).length !== 1 || !Object.hasOwn(body, 'key')) throw invalid('請求內容必須是 { key: 金鑰 }');
    return credit.setKey(body.key);
  }

  // ---- 用哪個 AI（plans/yakuru-other-ai.md「實作時定案」）----
  // GET /api/ai、POST /api/ai/provider { provider, accept? }、POST /api/ai/recheck { provider }；都回同一份 ai.view()。
  // 只收設定頁同源的請求（同 /api/claude-credit）。GET 只回目前知道的，不啟動任何行程
  function requireAiPage(req) {
    if (!security.isSameOriginPage(req, listeningPort)) throw new HttpError(403, 'FORBIDDEN', '只有設定頁可以讀取或更換使用的 AI');
  }
  async function handleAiGet(req, res) {
    requireAiPage(req);
    sendJson(res, 200, ai.view());
  }
  async function readAiBody(req, keys) {
    requireAiPage(req);
    security.requireJsonContentType(req);
    const body = await security.readJsonBody(req);
    if (shuttingDown) throw shuttingDownError();
    if (!isPlainObject(body) || Object.keys(body).some((k) => !keys.includes(k))) throw invalid(`請求內容必須是 JSON 物件，只能有 ${keys.join('、')}`);
    return body;
  }
  async function handleAiProvider(req, res) {
    const { provider, accept } = await readAiBody(req, ['provider', 'accept']);
    if (!AI_PROVIDERS.includes(provider)) throw invalid(`provider 必須是下列其中之一：${AI_PROVIDERS.join('、')}`);
    if (accept !== undefined && typeof accept !== 'boolean') throw invalid('accept 必須是布林值（true 或 false）');
    if (accept !== true && !aiAccepted(store.get(), provider)) throw new HttpError(409, 'AI_NOT_ACCEPTED', '要先看過說明並同意，才能使用這個 AI');
    try {
      await store.switchAi(provider, { accept });
    } catch (e) {
      if (e instanceof ConfigError) throw new HttpError(400, 'INVALID_SETTINGS', '設定值不正確', e.details);
      throw new HttpError(500, 'CONFIG_WRITE_FAILED', `寫入 config.json 失敗：${e.message}`);
    }
    releasePlamoFallback('ai-switched');
    plamoHost.sync('settings');
    if (provider !== 'claude') ai.activate(provider);
    log.info(`[yakuru] ${ts()} 改用的 AI：${provider}`);
    sendJson(res, 200, ai.view());
  }
  async function handleAiRecheck(req, res) {
    const { provider } = await readAiBody(req, ['provider']);
    if (!Object.hasOwn(AI_MODELS, provider)) throw invalid(`provider 必須是下列其中之一：${Object.keys(AI_MODELS).join('、')}`);
    await ai.recheck(provider);
    sendJson(res, 200, ai.view());
  }

  const CACHE_ENTRY_RE = /^\/api\/cache\/webpage\/([0-9a-f]{64})$/;
  const cacheEntryRoute = { PUT: handleCacheEdit, DELETE: handleCacheDelete };

  // 每次請求從磁碟讀 settings.html（改頁面不用重啟）；只檢查 Host
  async function handleSettingsPage(req, res) {
    security.applySettingsSecurityHeaders(res);
    let html;
    try {
      html = await fs.promises.readFile(settingsHtmlPath);
    } catch (e) {
      if (e.code === 'ENOENT') {
        throw new HttpError(503, 'SETTINGS_PAGE_MISSING', '設定頁檔案 settings.html 不存在，請確認 Yakuru 的程式資料夾是否完整');
      }
      throw e;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': html.length });
    res.end(html);
  }

  // 瀏覽器腳本下載：不需通行碼（Tampermonkey 安裝是一般導覽，帶不了標頭；檔案是原始碼、不含機密）。
  // Host 檢查在 handle() 照舊；固定路徑；每次從磁碟讀；@downloadURL／@updateURL 的 port 換成實際監聽的 port。
  async function handleUserscript(req, res) {
    let text;
    try {
      text = await fs.promises.readFile(userscriptPath, 'utf8');
    } catch (e) {
      if (e.code === 'ENOENT') {
        throw new HttpError(404, 'USERSCRIPT_MISSING', '瀏覽器腳本檔 userscript/translate.user.js 不存在，請確認 Yakuru 的程式資料夾是否完整');
      }
      throw e;
    }
    text = text.replace(
      /^(\/\/[ \t]*@(?:downloadURL|updateURL)[ \t]+http:\/\/127\.0\.0\.1:)\d+(?=\/)/gm,
      (_, prefix) => `${prefix}${listeningPort}`,
    );
    const body = Buffer.from(text, 'utf8');
    res.writeHead(200, {
      'Content-Type': 'text/javascript; charset=utf-8',
      'Content-Length': body.length,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(body);
  }

  // 油猴腳本載入器向伺服器要新版：一律要通行碼（不接受同源豁免）→ 開關 → 每次重讀磁碟 → 大小 → 嚴格版本。
  // code 是檔案原文（不換 @downloadURL 的埠號）；signature＝HMAC-SHA256(通行碼, UTF-8(code))，腳本端用同一把鑰匙驗。
  // shellNeeded＝這一版至少要第幾版外殼（設定頁拿來提示「安裝的腳本外殼較舊，請重新安裝」；舊腳本不看這一欄）。
  // 這裡不寫 log：通行碼、簽章、程式內容都不可出現在 log。
  async function handleUserscriptLatest(req, res) {
    const cfg = store.get();
    security.requireToken(req, cfg.token);
    if (cfg.userscriptAutoUpdate !== true) {
      throw new HttpError(403, 'USERSCRIPT_UPDATE_DISABLED', '伺服器沒有開啟腳本自動更新（config.json 的 userscriptAutoUpdate）');
    }
    const missing = () => new HttpError(404, 'USERSCRIPT_MISSING', '瀏覽器腳本檔 userscript/translate.user.js 不存在，請確認 Yakuru 的程式資料夾是否完整');
    const tooLarge = () => new HttpError(500, 'USERSCRIPT_TOO_LARGE', `瀏覽器腳本檔超過 ${USERSCRIPT_MAX_BYTES / 1024} KiB，不提供自動更新`);
    // 先看大小：超過上限就不讀進記憶體
    let st;
    try {
      st = await fs.promises.stat(userscriptPath);
    } catch (e) {
      if (e.code === 'ENOENT') throw missing();
      throw e;
    }
    if (st.size > USERSCRIPT_MAX_BYTES) throw tooLarge();
    let buf;
    try {
      buf = await fs.promises.readFile(userscriptPath);
    } catch (e) {
      if (e.code === 'ENOENT') throw missing();
      throw e;
    }
    // stat 與讀取之間檔案可能變大：讀進來後再檢查一次
    if (buf.length > USERSCRIPT_MAX_BYTES) throw tooLarge();
    // 簽章算在「解碼後的字串」的 UTF-8 上（與腳本端 TextEncoder(code) 一致；檔內若有不合法的位元組也兩邊相同）
    const code = buf.toString('utf8');
    const version = parseUserscriptVersion(code);
    if (typeof version !== 'string' || version.length > 20 || !USERSCRIPT_STRICT_VERSION_RE.test(version)) {
      throw new HttpError(500, 'USERSCRIPT_VERSION_INVALID', '瀏覽器腳本的 @version 必須是 x.y.z（純數字、最長 20 字元）');
    }
    const signature = crypto.createHmac('sha256', cfg.token).update(code, 'utf8').digest('hex');
    sendJson(res, 200, { version, code, signature, shellNeeded: parseUserscriptShellNeeded(code) });
  }

  const routes = {
    '/health': { GET: handleHealth },
    '/translate/subtitles': { POST: handleTranslateSubtitles },
    '/translate/subtitles/submit': { POST: subtitleTickets.submit },
    '/translate/subtitles/poll': { POST: subtitleTickets.poll },
    '/translate/webpage': { POST: handleTranslateWebpage },
    '/translate/webpage/submit': { POST: webpageTickets.submit },
    '/translate/webpage/poll': { POST: webpageTickets.poll },
    '/translate/selection': { POST: handleTranslateSelection },
    '/translate/selection/start': { POST: handleSelectionStart },
    '/translate/selection/poll': { POST: handleSelectionPoll },
    '/translate/selection/cancel': { POST: handleSelectionCancel },
    '/translate/image/submit': { POST: imageTickets.submit },
    '/translate/image/poll': { POST: imageTickets.poll },
    '/translate/live/start': { POST: handleLiveStart },
    '/translate/live/chunk': { POST: handleLiveChunk },
    '/translate/live/poll': { POST: handleLivePoll },
    '/translate/live/stop': { POST: handleLiveStop },
    '/translate/input': { POST: handleTranslateInput },
    '/translate/chat': { POST: handleTranslateChat },
    '/translate/glossary': { POST: handleTranslateGlossary },
    '/write': { POST: handleWrite },
    '/settings': { GET: handleSettingsPage },
    '/userscript/translate.user.js': { GET: handleUserscript },
    '/userscript/latest': { GET: handleUserscriptLatest },
    '/api/settings': { GET: handleGetSettings, PUT: handlePutSettings },
    '/api/settings/quick': { PATCH: handlePatchQuickSettings },
    '/api/status': { GET: handleStatus },
    '/api/plamo/release': { POST: handlePlamoRelease },
    '/api/plamo/reload': { POST: handlePlamoReload },
    '/api/claude/recheck': { POST: handleClaudeRecheck },
    '/api/whisper/release': { POST: handleWhisperRelease },
    '/api/haas/restart': { POST: handleHaasRestart },
    '/api/gpu': { GET: handleGpuGet },
    '/api/cache/clear': { POST: handleCacheClear },
    '/api/cache/webpage': { GET: handleCacheList },
    '/api/components': { GET: handleComponentsGet },
    '/api/components/install': { POST: componentsAction('install') },
    '/api/components/remove': { POST: componentsAction('remove') },
    '/api/components/takeover': { POST: componentsAction('takeover') },
    '/api/components/cancel': { POST: componentsAction('cancel') },
    '/api/update/check': { POST: handleUpdateCheck },
    '/api/ai': { GET: handleAiGet },
    '/api/ai/provider': { POST: handleAiProvider },
    '/api/ai/recheck': { POST: handleAiRecheck },
    '/api/claude-credit': { GET: handleCreditGet },
    '/api/claude-credit/key': { POST: creditAction(setCreditKey) },
    '/api/claude-credit/clear': { POST: creditAction(() => credit.clearKey()) },
    '/api/claude-credit/enable': { POST: creditAction((body) => credit.enable(body)) },
    '/api/claude-credit/disable': { POST: creditAction(() => credit.disable()) },
    '/api/claude-credit/period': { POST: creditAction((body) => credit.setPeriod(body)) },
  };

  const activeHandlers = new Set();

  function sendError(req, res, err, pathname) {
    if (pathname === '/settings') security.applySettingsSecurityHeaders(res);
    const d = describeError(err);
    if (!d) return; // CANCELLED：對方已斷線，沒有對象可回
    if (!d.expected) {
      log.warn(`[yakuru] ${ts()} 未預期的錯誤（${req.method} ${pathname}）：${err && err.stack ? err.stack : err}`);
    }
    const headers = d.status === 413 ? { Connection: 'close' } : {};
    sendJson(res, d.status, d.body, headers);
  }

  async function handle(req, res) {
    let pathname = '/';
    try {
      pathname = new URL(req.url, 'http://127.0.0.1').pathname;
    } catch { /* 保持 / */ }
    try {
      if (!security.checkHost(req, listeningPort)) {
        const hint = pathname === '/settings'
          ? `請改用 http://127.0.0.1:${listeningPort}/settings 開啟設定頁`
          : `拒絕的 Host 標頭：請改用 http://127.0.0.1:${listeningPort}`;
        throw new HttpError(403, 'FORBIDDEN', hint);
      }
      if (FEATURE_PATH_SET.has(pathname) && wantsNotice(req) && security.verifyToken(req, store.get().token)) res[TAKE_NOTICE] = () => credit.takeNotice();
      let route = routes[pathname];
      let param;
      // 單筆快取（/api/cache/webpage/<64 個十六進位字元>）：查表失敗才比對；格式不符照舊 404
      if (!route) {
        const m = CACHE_ENTRY_RE.exec(pathname);
        if (m) { route = cacheEntryRoute; param = m[1]; }
      }
      // 號碼牌總開關關著：交件／取件當作不存在（在通行碼與方法檢查之前，反應與舊伺服器相同）
      const disabled = TICKET_PATHS.has(pathname) && store.get().ticketMode !== true;
      if (!route || disabled) throw new HttpError(404, 'NOT_FOUND', '找不到這個網址');
      const fn = route[req.method];
      if (!fn) {
        res.setHeader('Allow', Object.keys(route).join(', '));
        throw new HttpError(405, 'METHOD_NOT_ALLOWED', `不支援 ${req.method}，請改用 ${Object.keys(route).join('／')}`);
      }
      // 腳本相容下限：只管功能端點、不管設定頁本身；先驗通行碼（沒通行碼的請求照舊 401，不透露下限）
      if (FEATURE_PATH_SET.has(pathname) && !security.isSameOriginPage(req, listeningPort) && scriptTooOld(req.headers['x-imt-script'], minScriptVersion)) {
        security.requireToken(req, store.get().token);
        const err = new HttpError(426, 'SCRIPT_TOO_OLD', `瀏覽器腳本太舊（這個伺服器最低支援 ${minScriptVersion}），請重新整理這一頁；還是一樣就到設定頁更新腳本`);
        err.extra = { minVersion: minScriptVersion };
        throw err;
      }
      await fn(req, res, param);
    } catch (err) {
      sendError(req, res, err, pathname);
    }
  }

  const server = http.createServer((req, res) => {
    const p = handle(req, res);
    activeHandlers.add(p);
    p.finally(() => activeHandlers.delete(p));
  });

  await new Promise((resolve, reject) => {
    const onError = (err) => {
      server.removeListener('listening', onListening);
      if (err.code === 'EADDRINUSE') reject(new Error(`連接埠 ${err.port ?? config.port} 已被占用，請關掉占用的程式或在 config.json 改 port`));
      else reject(err);
    };
    const onListening = () => { server.removeListener('error', onError); resolve(); };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(portOverride ?? config.port, '127.0.0.1');
  });
  listeningPort = server.address().port;

  const url = `http://127.0.0.1:${listeningPort}`;
  if (created) log.info(`[yakuru] ${ts()} 已建立設定檔 ${configPath}（含新的通行碼，可在設定頁的「伺服器」分頁查看）`);
  log.info(`[yakuru] ${ts()} 伺服器已啟動：${url}（只接受本機連線）`);
  log.info(`[yakuru] ${ts()} 設定頁：${url}/settings`);
  if (resolveError) log.warn(`[yakuru] ${ts()} ${resolveError.message}`);

  // 開始監聽後在背景跑隔離自檢；自檢之後確認登入（Claude 狀態的第一次確認）
  const isolationReady = startIsolation();
  const claudeReady = claudeState.start();
  // GPT／Gemini：只探測目前選的而且同意過的那家；上次沒清掉的 Antigravity 對話在背景補刪
  const aiReady = ai.start();
  // 可選元件：上次中斷的工作在背景復原（資源在建構時就鎖住了），沒有就清掉殘留的半成品
  const componentsReady = components.start();
  // 設定已經選了 PLaMo → 監聽成功後才載入（埠被占用時 createServer 失敗、沒有關閉控制，先載入會殘留 llama-server 吃顯存）
  plamoHost.sync('startup');
  // 同理：裝了 Haas-ja 而且直播字幕選它 → 監聽成功後才開 speech serve
  haasHost.sync('startup');

  // ---- 關機 ----
  let closing = null;
  function close() {
    if (closing) return closing;
    closing = (async () => {
      shuttingDown = true;
      claudeState.close();
      const deadline = Date.now() + shutdownWaitMs;
      const drained = queue.shutdown();   // ① 不再收新的、② 排隊中的全部以 SHUTTING_DOWN 結束
      shutdownCtl.abort();                // ③ 所有執行中的子程序（含自檢、版本查詢）殺樹
      // 叫醒等待中的取件（它們在 activeHandlers 裡，不叫醒會拖住關機）；先讓一輪事件迴圈過去，
      // 排隊中被 ② 結束的號碼牌多半已轉成 error，取件照當時狀態回應
      await new Promise((r) => setImmediate(r));
      tickets.close();
      selectionStreams.close();
      // 直播字幕：作廢會話、叫醒等待中的 /poll、收掉常駐 Whisper、claude 與快速模式的 llama-server（shutdownCtl 管不到這些常駐行程）
      // 作廢會話（liveService.close 同步的那一段）後，llama-server 與 Whisper／claude 的清理同時開始、共用同一個期限
      //（其中一個卡住也不會讓 llama-server 沒被要求停止就退出）
      const liveClosed = liveService.close();
      const plamoClosed = plamoHost.close();
      const haasClosed = haasHost.close();
      const mangaLocalClosed = mangaLocalHost.close(); // 漫畫本機 worker：送 shutdown、期限內沒結束就殺樹
      const aiClosed = ai.close(deadline);
      const poolClosed = warmPool.close(); // 閒置的預熱行程不在 children 裡，由它自己殺乾淨
      // 可選元件：取消進行中的安裝（不能取消的階段等到安全點再還原）；期限內沒收完 → 交易紀錄留著，下次啟動時復原
      const componentsClosed = components.close();
      const pending = [drained, isolationPromise, poolCheckPromise, ...bareChecks, claudeState.pending(), ...ai.pending(), aiClosed, liveClosed, plamoClosed, haasClosed, mangaLocalClosed, poolClosed, componentsClosed, ...activeHandlers].filter(Boolean);
      await Promise.race([Promise.allSettled(pending), delay(Math.max(0, deadline - Date.now()))]);
      // 等子程序清單清空（④ 最多等到時限）
      while (children.size > 0 && Date.now() < deadline) await delay(25);
      const drainedChildren = children.size === 0;
      if (!drainedChildren) {
        log.warn(`[yakuru] ${ts()} 關機時仍未清掉的子行程 pid：${[...children].map((c) => c.pid).join(', ')}`);
      }
      // claude 工作都結束了才寫最後的用量（plans/yakuru-api-credit.md）；寫不完也不超過關機時限
      await Promise.race([credit.close(), delay(Math.max(0, deadline - Date.now()))]);
      // 讓已寫出的回應送完，最後才關掉所有連線
      await new Promise((resolve) => {
        server.close(() => resolve());
        server.closeIdleConnections();
        const t = setTimeout(() => server.closeAllConnections(), 300);
        if (t.unref) t.unref();
      });
      return { drainedChildren };
    })();
    return closing;
  }

  return {
    server,
    port: listeningPort,
    url,
    store,
    cache,
    queue,
    history,
    children,
    selectionStreams,
    liveService,
    isolationReady,
    getIsolation: () => isolation,
    claudeReady,                       // 啟動時第一次確認 Claude 狀態（自檢＋登入）完成
    getClaudeState: () => claudeState.get(),
    aiReady,
    ai,
    warmPool,
    haasHost,
    mangaLocalHost,
    components,
    componentsReady,
    maintenance,
    close,
  };
}

// 直接執行本檔時的測試用覆寫：IMT_TEST_CONFIG／IMT_TEST_CACHE／IMT_TEST_PORT（test/server-main.test.js 用暫存設定檔與 port 0 跑本檔）。
// 要同時設測試總開關 IMT_TEST_MODE=1 才認：正式環境裡殘留的同名環境變數不能改掉設定檔、快取位置與連接埠
//（系統匣啟動器啟動伺服器時另外把這幾個變數清掉，見 tray/ImtTray.cs 的 DropTestEnv）
// 可選元件的根目錄：正式＝%LOCALAPPDATA%\Yakuru；測試總開關開著時只認 IMT_TEST_COMPONENTS_ROOT（沒設就停用，不碰正式的資料夾）
function componentsRootFromEnv(env) {
  if (env && env.IMT_TEST_MODE === '1') return env.IMT_TEST_COMPONENTS_ROOT || null;
  return defaultComponentsRoot(env);
}

// 漫畫本機 worker 的路徑：測試總開關開著時才認 IMT_TEST_MANGA_LOCAL_JSON（一個 JSON 檔：{python, detectorDir, ocrDir,
// lamaCkpt, vlDir}，整組取代由元件根目錄推得的路徑；開發時指到 repo 外的試驗 venv 與模型）。正式環境一律回空物件
function mangaLocalOptionsFromEnv(env) {
  if (!env || env.IMT_TEST_MODE !== '1' || !env.IMT_TEST_MANGA_LOCAL_JSON) return {};
  return { testJson: env.IMT_TEST_MANGA_LOCAL_JSON };
}

function testOptionsFromEnv(env) {
  const opts = {};
  if (!env || env.IMT_TEST_MODE !== '1') return opts;
  if (env.IMT_TEST_CONFIG) opts.configPath = env.IMT_TEST_CONFIG;
  if (env.IMT_TEST_CACHE) opts.cacheDir = env.IMT_TEST_CACHE;
  if (env.IMT_TEST_PORT) opts.port = Number(env.IMT_TEST_PORT);
  return opts;
}

// 資料位置（data-dir.js）：IMT_DATA_DIR → 程式目錄有 release.json 用 %LOCALAPPDATA%\Yakuru\data → 程式目錄。
// 落在程式目錄（git clone 的開發環境）時回空物件：createServer 照舊用它的預設路徑，行為完全不變
function dataOptionsFromEnv(env) {
  const d = dataDirFromEnv({ programDir: __dirname, env: env || {} });
  if (d.dir === __dirname) return {};
  return { configPath: path.join(d.dir, 'config.json'), cacheDir: path.join(d.dir, 'cache') };
}

// 直接執行本檔（正式啟動與 --check-config）用的路徑選項：先套資料位置，再疊測試模式的覆寫（測試覆寫最優先）
function startupPaths(env) {
  return { ...dataOptionsFromEnv(env), ...testOptionsFromEnv(env) };
}

module.exports = {
  createServer, parseUserscriptVersion, parseUserscriptShellNeeded, testOptionsFromEnv, componentsRootFromEnv, mangaLocalOptionsFromEnv,
  dataOptionsFromEnv, startupPaths, checkConfigMain,
  FEATURE_PATHS, MIN_SCRIPT_VERSION, SCRIPT_VERSION_INTRODUCED, scriptTooOld,
};

if (require.main === module) {
  if (process.argv.slice(2).includes('--check-config')) checkConfigMain(process.env);
  else main();
}

// node server.js --check-config：只載入並驗證設定檔就結束（plans/imt-lite-dist-stage3.md 3a；更新失敗回復時，系統匣用舊版的這個參數
// 檢查現在的設定舊版讀不讀得進去）。設定檔位置和正式啟動相同（startupPaths）。
// 結束碼：0＝讀得進去（值不合的鍵改用預設，各印一行）；1＝讀不進去（印原因）；2＝找不到設定檔。
// 不啟動伺服器、不建立設定檔、不寫實例檔、不改任何檔；不印通行碼與設定值（ConfigError 的訊息本來就不含）。
async function checkConfigMain(env = process.env) {
  const { configPath = path.join(__dirname, 'config.json') } = startupPaths(env);
  const rejected = dataDirWarning(env);
  if (rejected) console.warn(`[yakuru] ${rejected}`);
  const where = dataDirFromEnv({ programDir: __dirname, env });
  console.log(`[yakuru] 資料位置（${where.source}）：${where.dir}`);
  try {
    const { warnings } = await require('./config').loadConfig(configPath);
    for (const w of warnings) console.log(`[yakuru] ${describeFallback(w)}`);
    console.log(`[yakuru] 設定檔讀得進去：${configPath}`);
    process.exitCode = 0;
  } catch (e) {
    if (e && e.missing === true) {
      console.error(`[yakuru] 找不到設定檔：${configPath}（正式啟動時會建立新的）`);
      process.exitCode = 2;
      return;
    }
    console.error(`[yakuru] 設定檔讀不進去：${e && e.message ? e.message : e}`);
    process.exitCode = 1;
  }
}

// 直接執行：先清殘留、寫實例檔（instance.js），再啟動。
// 由系統匣啟動器啟動時（環境變數 IMT_TRAY_CONTROL=1）讀標準輸入：一行 stop → 收尾；標準輸入結束（啟動器不見了）→ 也收尾，
// 不留一個沒人管、也沒有控制管道的伺服器。收尾和 SIGINT／SIGTERM 是同一段。
async function main() {
  const { prepareInstance } = require('./instance');
  let prepared;
  try { prepared = await prepareInstance(); } catch (e) { prepared = { instance: null, cleanup: null, error: e.message }; }
  const { instance, cleanup } = prepared;
  if (cleanup && cleanup.cleaned.length > 0) {
    console.log(`[yakuru] ${ts()} 清掉上次異常結束留下的子行程：${cleanup.cleaned.map((c) => `${c.id}（${c.killed.length} 個）`).join('、')}`);
  }
  // 沒有實例（殘留沒清乾淨、或實例檔寫不進去）：伺服器照常啟動（設定頁、Claude／Google 翻譯都能用），
  // 但 childMarker 回空值 → 本機模型與語音辨識不啟動；原因記在 log 與 /api/status 的 instance
  const reasonCode = instance ? null : (prepared.reasonCode || 'INSTANCE_FILE');
  if (reasonCode === 'CLEANUP_INCOMPLETE') {
    console.warn(`[yakuru] ${ts()} 上次留下的子行程沒清乾淨（${prepared.error}），這次不啟動本機模型與語音辨識；清掉殘留後重新啟動伺服器即可`);
  } else if (!instance) {
    console.warn(`[yakuru] ${ts()} 無法寫實例檔（${prepared.error}），本機模型與語音辨識不會啟動`);
  }
  // 資料位置不在程式目錄（公開版或 IMT_DATA_DIR）時記一行；沒有 LOCALAPPDATA 的公開版退回程式目錄，另外警告
  const rejectedDataDir = dataDirWarning(process.env);
  if (rejectedDataDir) console.warn(`[yakuru] ${ts()} ${rejectedDataDir}`);
  const where = dataDirFromEnv({ programDir: __dirname, env: process.env });
  if (where.source === 'release-no-localappdata') console.warn(`[yakuru] ${ts()} 找不到 LOCALAPPDATA，設定與快取暫時放在程式目錄：${where.dir}`);
  else if (where.source !== 'program') console.log(`[yakuru] ${ts()} 設定與快取的位置（${where.source}）：${where.dir}`);
  let srv;
  try {
    srv = await createServer({
      ...startupPaths(process.env),
      childMarker: () => (instance ? instance.marker : null),
      components: { root: componentsRootFromEnv(process.env) },
      mangaLocal: mangaLocalOptionsFromEnv(process.env),
      instanceStatus: () => ({ ok: !!instance, reasonCode, reason: instance ? null : (prepared.error || null) }),
    });
  } catch (err) {
    if (instance) instance.remove();
    console.error(`[yakuru] ${ts()} 無法啟動：${err.message}`);
    process.exitCode = 1;
    return;
  }
  let stopping = false;
  const stop = (why) => {
    if (stopping) return;
    stopping = true;
    console.log(`[yakuru] ${ts()} 收到 ${why}，正在關閉…`);
    srv.close().then((r) => {
      // 子行程沒收乾淨就留著實例檔：下次啟動時擁有者已不在，cleanupStale 會依 marker 找到並結束它們
      if (instance && r && r.drainedChildren) instance.remove();
      process.exit(0);
    }, () => process.exit(1));
  };
  process.on('SIGINT', () => stop('SIGINT'));
  process.on('SIGTERM', () => stop('SIGTERM'));
  if (process.env.IMT_TRAY_CONTROL === '1') {
    let buf = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (line === 'stop') stop('啟動器的停止指令');
      }
      if (buf.length > 1024) buf = '';
    });
    process.stdin.on('end', () => stop('標準輸入結束（啟動器已不在）'));
    process.stdin.on('error', () => stop('標準輸入錯誤（啟動器已不在）'));
  }
}
