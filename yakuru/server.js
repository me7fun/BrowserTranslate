'use strict';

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

const SUBMIT_GRACE_MS = 100;
const POLL_WAIT_MS = 1000;
const MAX_POLL_WAIT_MS = 3000;
const MAX_TICKET_LIST = 16;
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

const USERSCRIPT_HEADER_RE = /^\/\/[ \t]*==UserScript==[ \t]*\r?$([\s\S]*?)^\/\/[ \t]*==\/UserScript==/m;
const USERSCRIPT_VERSION_RE = /^\/\/[ \t]*@version[ \t]+([0-9A-Za-z][0-9A-Za-z.+-]{0,63})[ \t]*\r?$/m;
function parseUserscriptVersion(text) {
  const header = USERSCRIPT_HEADER_RE.exec(text);
  if (!header) return null;
  const m = USERSCRIPT_VERSION_RE.exec(header[1]);
  return m ? m[1] : null;
}

const USERSCRIPT_MAX_BYTES = 2 * 1024 * 1024;
const USERSCRIPT_STRICT_VERSION_RE = /^\d+\.\d+\.\d+$/;
const USERSCRIPT_SHELL_NEEDED_RE = /^const SHELL_NEEDED = (\d{1,4});/m;
function parseUserscriptShellNeeded(text) {
  const m = USERSCRIPT_SHELL_NEEDED_RE.exec(text);
  return m && Number(m[1]) >= 1 ? Number(m[1]) : 1;
}

// ---- 腳本相容下限（plans/imt-lite-dist-stage3.md 3a）----
const SCRIPT_VERSION_INTRODUCED = '0.15.46';
const MIN_SCRIPT_VERSION = '0.15.46';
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
// Claude Code 沒裝／沒登入時的「暫時改用別的引擎」與新錯誤碼 CLAUDE_NOT_FOUND／CLAUDE_NOT_LOGGED_IN（plans/yakuru-claude-onboarding.md）：只對這一版以後的腳本（會顯示備援提示、認得新錯誤碼）。
const CLAUDE_FALLBACK_SCRIPT_VERSION = '0.15.61';
// 字幕開始時提示用哪個引擎（plans/yakuru-engine-hint.md）：只對這一版以後的腳本，影片字幕的回應（同步、號碼牌）與直播取件的項目多 engine。
const ENGINE_HINT_SCRIPT_VERSION = '0.15.63';

function parseScriptVersion(v) {
  const m = typeof v === 'string' ? SCRIPT_VERSION_RE.exec(v) : null;
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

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

function describeError(err) {
  if (err && err.code === 'CANCELLED') return null;
  const status = err && (err.status || STATUS_BY_CODE[err.code]);
  if (!status) return { status: 500, body: errorBody('INTERNAL_ERROR', '伺服器內部錯誤'), expected: false };
  return { status, body: errorBody(err.code, err.message, err.code === 'INVALID_SETTINGS' ? err.details : undefined, err.extra), expected: true };
}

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

function validateSubmitBody(body, validateTranslateBody) {
  if (!isPlainObject(body)) throw invalid('請求內容必須是 JSON 物件');
  const { urgent, drop, ...translateBody } = body;
  if (urgent !== undefined && typeof urgent !== 'boolean') throw invalid('urgent 必須是布林值（true 或 false）');
  const dropIds = checkTicketList(drop, 'drop', false);
  validateTranslateBody(translateBody);
  return { urgent: urgent === true, drop: dropIds, translateBody };
}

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

const QUICK_KEYS = ['targetLang', 'displayMode', 'scope', 'autoTranslateSite', 'webpageModel', 'chatEnabled'];
const QUICK_SITE_KEYS = ['host', 'enabled'];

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
    childEnv: extraChildEnv,
    claudeCwd,
    maxPending = DEFAULT_MAX_PENDING,
    isolationTimeoutMs,
    versionTimeoutMs,
    versionTtlOkMs,
    versionTtlFailMs,
    shutdownWaitMs = SHUTDOWN_WAIT_MS,
    ticketLimits,
    submitGraceMs = SUBMIT_GRACE_MS,
    claudeRetryAfterMs,
    selectionStreamLimits,
    fetchImage: injectedFetchImage,
    liveWorkerCommand,
    liveLimits = {},
    livePlamoCommand,
    livePlamoAvailability,
    haas: haasOptions = {},
    gpuQuery,
    warmPool: warmPoolOptions = {},
    claudeCredit: creditOptions = {},
    googleFetch,
    childMarker,
    instanceStatus,
    components: componentsOptions = {},
    mangaLocal: mangaLocalOptions = {},
    minScriptVersion = MIN_SCRIPT_VERSION,
    releaseJsonPath = path.join(__dirname, 'release.json'),
    packageJsonPath = path.join(__dirname, 'package.json'),
    updateCheck: updateCheckOptions = {},
  } = options;
  if (!parseScriptVersion(minScriptVersion)) throw new Error(`minScriptVersion 必須是 x.y.z：${minScriptVersion}`);

  const { config, created, warnings: configWarnings, preserved: configPreserved } = await loadOrCreateConfig(configPath);
  for (const w of configWarnings || []) log.warn(`[yakuru] ${ts()} config.json 的 ${describeFallback(w)}`);
  const store = createConfigStore(configPath, config, { preserved: configPreserved });
  const cache = createCache(cacheDir);
  const queue = new TaskQueue({ maxConcurrency: config.concurrency, maxPending });
  const history = new TranslationHistory(20);
  const tickets = createTicketTable({ limits: ticketLimits });
  const selectionStreams = createSelectionStreams({ limits: selectionStreamLimits, log });
  const children = new Set();
  const shutdownCtl = new AbortController();

  let resolved = null;
  let resolveError = null;
  let resolveDetail = '';
  function resolveNow() {
    try {
      resolved = (injectedResolve || claude.resolveClaudeCommand)(store.get());
      resolveError = null;
      resolveDetail = '';
    } catch (e) {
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
    onNotLoggedIn: () => { if (claudeState) claudeState.markNotLoggedIn(); },
  };
  let claudeState = null;

  // GPT（codex）／Gemini（agy）：各自的狀態、自檢與呼叫（ai-providers.js；plans/yakuru-other-ai.md）。產物都放在 config.json 旁邊的 ai-data
  const ai = createAiProviders({
    getConfig: () => store.get(), dir: path.resolve(path.dirname(configPath), 'ai-data'), log, env: extraChildEnv, track: children,
    signal: shutdownCtl.signal, killTree: killFn, retryAfterMs: claudeRetryAfterMs,
    onChange: (provider, next) => { if (next === 'ok') releasePlamoFallback('ai-ok'); },
  });

  const maintenance = createMaintenance();
  const componentsRoot = componentsOptions.root || null;
  const venvLocked = () => maintenance.locked('venv');
  const haasLocked = () => maintenance.locked('haas');
  const whisperLocked = () => maintenance.locked('venv') || maintenance.locked('whisper-model');
  const plamoLocked = () => maintenance.locked('plamo');

  // 網頁翻譯的預熱池（plans/imt-lite-speed.md 項目 D）：預開數＝並行數（最多 4）；同一種輸入模式的啟動自檢通過才打開。
  const warmPool = createWarmPool({
    getSize: () => store.get().concurrency, idleMs: warmPoolOptions.idleMs, log, killTree: killFn,
  });

  const versionCache = {};
  function getVersion(force = false) {
    return claude.getClaudeVersion({
      ...claudeOptions, config: store.get(), cache: versionCache, force,
      timeoutMs: versionTimeoutMs, ttlOkMs: versionTtlOkMs, ttlFailMs: versionTtlFailMs,
    });
  }

  let isolation = { ok: null, reason: null, reasonCode: null, checkedVersion: null, init: null };
  let isolationPromise = null;
  let isolationGen = 0;
  let shuttingDown = false;

  function startIsolation() {
    if (isolationPromise) return isolationPromise;
    isolation = { ok: null, reason: null, reasonCode: null, checkedVersion: null, init: null };
    isolationGen += 1;
    bareReady = false;
    bareGen += 1;
    warmPool.setEnabled(false);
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

  const livePlamo = createPlamoManager({
    getConfig: () => store.get(), log, env: extraChildEnv, track: children, killTree: killFn, limits: liveLimits.plamo,
    ...(livePlamoCommand ? { serverCommand: livePlamoCommand } : {}),
    ...(livePlamoAvailability ? { availability: livePlamoAvailability } : {}),
    ...(childMarker ? { childMarker } : {}),
    maintenance: plamoLocked,
  });
  const plamoFallbackTasks = new Set();
  const plamoHost = createPlamoHost({
    plamo: livePlamo, getConfig: () => store.get(), log, limits: liveLimits.plamoHost, maintenance: plamoLocked,
    wanted: (cfg) => { const w = plamoWanted(cfg); for (const t of plamoFallbackTasks) w.add(t); return w; },
  });
  const plamoTranslator = createPlamoTranslator({
    manager: livePlamo, host: plamoHost, getConfig: () => store.get(), log, isShuttingDown: () => shuttingDown, limits: liveLimits.plamoTranslate,
  });

  const googleTranslator = createGoogleTranslator({ ...(googleFetch ? { fetch: googleFetch } : {}), shutdownSignal: shutdownCtl.signal, log });

  // ---- Claude Code 的可用狀態與暫時改用別的引擎（plans/yakuru-claude-onboarding.md；規則見 claude-state.js）----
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
    if (type === 'key' || type === 'cleared') Promise.resolve(claudeState.pending()).then(() => claudeState.recheck()).catch(() => { });
  }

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
  function configuredEngine(task, cfg) {
    if (task === 'live') return cfg.live && LIVE_ENGINES.includes(cfg.live.engine) ? cfg.live.engine : 'claude';
    if (task === 'glossary') return cfg.models.subtitles === GOOGLE_MODEL ? null : glossaryModelOf(cfg);
    if (task === 'image' && imageTranslatorOf(cfg) !== 'claude') return imageTranslatorOf(cfg);
    return cfg.models[task];
  }
  // 讀快取前、出佇列後、呼叫、備援都用同一份，中途換設定不影響（plans/yakuru-other-ai.md「呼叫層」）
  function snapshotOf(task) {
    const cfg = store.get();
    const engine = configuredEngine(task, cfg);
    const disabled = engine === AI_DISABLED_MODEL || (AI_TASKS.includes(task) && aiTaskState(cfg, task).disabled);
    return { task, engine, provider: isClaude(engine) ? 'claude' : providerOfModel(engine), disabled };
  }
  const stateOfProvider = (provider) => (provider === 'claude' ? usableState() : provider ? ai.state(provider) : null);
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
  function touchProvider(task) {
    const { provider } = snapshotOf(task);
    const p = provider || (AI_TASKS.includes(task) || task === 'glossary' ? aiProviderOf(store.get()) : 'claude');
    return p === 'claude' ? claudeState.touch() : ai.touch(p);
  }
  function claudeCtx(req, task, { touch = true } = {}) {
    if (touch) touchProvider(task);
    return { newScript: !scriptTooOld(req.headers['x-imt-script'], CLAUDE_FALLBACK_SCRIPT_VERSION), engineHint: engineHintOf(req) };
  }
  const OLD_SCRIPT_MESSAGE = '隔離自檢不通過，暫停翻譯（原因請看設定頁的「伺服器」分頁）';
  function claudeBlockedError(st, newScript) {
    if (!newScript) return new ClaudeError('ISOLATION_CHECK_FAILED', OLD_SCRIPT_MESSAGE);
    return st === 'missing' ? new ClaudeError('CLAUDE_NOT_FOUND', claude.NOT_FOUND_MESSAGE)
      : new ClaudeError('CLAUDE_NOT_LOGGED_IN', claude.NOT_LOGGED_IN_MESSAGE);
  }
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
  const engineOf = (v, want) => (want && v && typeof v.engine === 'string' ? { engine: v.engine } : {});
  // runFeature 遇到「AI 沒登入／找不到」最多重跑一次：改走備援，或備援中而 Claude 恢復就改回。長圖改用備援時走本機、不回這類錯（plans/yakuru-webtoon.md〈走哪條路〉），所以圖片目前走不到改回這步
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
            if (typeof cur.job.onProgress === 'function') { try { cur.job.onProgress(fn); } catch { } }
          }
        }
      }
    })();
    const job = {
      promise,
      cancel: () => (typeof cur.job.cancel === 'function' ? cur.job.cancel() : false),
      promote: () => (typeof cur.job.promote === 'function' ? cur.job.promote() : false),
    };
    if (typeof cur.job.progress === 'function') job.progress = () => (typeof cur.job.progress === 'function' ? cur.job.progress() : null);
    if (typeof cur.job.onProgress === 'function') {
      job.onProgress = (fn) => { progressSubs.push(fn); if (typeof cur.job.onProgress === 'function') cur.job.onProgress(fn); };
    }
    if (typeof cur.job.info === 'function') job.info = () => cur.job.info();
    return job;
  }
  function claudeStatus() {
    const snap = claudeState.get();
    const fallback = {};
    for (const t of FALLBACK_TASKS) fallback[t] = snapshotOf(t).provider === 'claude' ? engineFor(t, true).fallback : null;
    return { state: snap.state, since: snap.since, probing: snap.probing, fallback };
  }
  function aiStatus() {
    const fallback = {};
    for (const t of AI_TASKS) fallback[t] = snapshotOf(t).provider === 'claude' ? null : engineFor(t, true).fallback;
    return { ...ai.summary(), fallback };
  }

  // workTerms：網頁、影片字幕、反白用 Claude 翻時先查作品的譯名（plans/yakuru-work-terms.md）
  const workTerms = createWorkTerms({ store, cache, log, ensureIsolation: gatedIsolation(true), claudeOptions, gpt: { run: ai.runner('gpt'), ensureIsolation: gatedAi({ provider: 'gpt', engine: WORK_TERMS_GPT_MODEL }, true) } });
  const subtitleDeps = { store, cache, queue, history, log, ensureIsolation, claudeOptions, plamo: plamoTranslator, warmPool, cacheGate: createCacheGate(), google: googleTranslator, workTerms };
  const inputDeps = { store, queue, log, ensureIsolation, claudeOptions, plamo: plamoTranslator, google: googleTranslator };
  const writeDeps = { store, queue, log, ensureIsolation, claudeOptions, google: googleTranslator };
  const mangaLocalHost = createMangaLocalHost({
    root: componentsRoot, log, track: children, killTree: killFn, env: extraChildEnv,
    ...(childMarker ? { childMarker } : {}),
    ...mangaLocalOptions,
  });
  const imageDeps = {
    store, cache, queue, history, log, ensureIsolation, claudeOptions, fetchImage: injectedFetchImage, maintenance: venvLocked,
    mangaLocal: mangaLocalHost, google: googleTranslator, plamo: plamoTranslator,
  };
  const liveWhisper = createWhisperManager({
    getConfig: () => store.get(), log, env: extraChildEnv, track: children, killTree: killFn,
    ...(liveWorkerCommand ? { workerCommand: liveWorkerCommand } : {}), limits: liveLimits.whisper,
    ...(childMarker ? { childMarker } : {}),
    maintenance: whisperLocked,
    managedRoot: componentsRoot,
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
  // 伺服器自己開的 Haas-ja 語音辨識服務（haas-host.js；plans/yakuru-components-memory.md）：裝了 haas-ja 元件、直播字幕開著而且選 Haas 才啟動。
  const haasHost = createHaasHost({
    getConfig: () => store.get(), root: componentsRoot, serverPort: () => listeningPort || undefined, log, track: children, killTree: killFn,
    env: extraChildEnv, maintenance: haasLocked,
    inUse: () => liveService.whisperStatus().inUse === true && liveService.asrEngine() === 'haas',
    ...(childMarker ? { childMarker } : {}),
    ...haasOptions,
  });

  // 可選元件（plans/imt-lite-dist-stage2.md）：建構時同步讀交易紀錄、有就先鎖住資源（任何功能啟動子行程之前），監聽之後才在背景復原。
  const components = createComponents({
    log, maintenance, getConfig: () => store.get(),
    ...(childMarker ? { childMarker } : {}),
    hooks: {
      inUse: (r) => {
        if (r === 'venv') return liveService.whisperStatus().inUse || imageStats(queue).renders.active > 0 || mangaLocalHost.inUse();
        if (r === 'whisper-model') return liveService.whisperStatus().inUse;
        if (r === 'plamo') return plamoHost.status().inUse;
        if (r === 'haas') return haasHost.inUse();
        return false;
      },
      stopIdle: async (r) => {
        if (r === 'venv' || r === 'whisper-model') {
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
        return { found: !(resolveError && resolveError.notFound), version: v.ok ? v.version : null };
      },
    },
    ...componentsOptions,
    root: componentsRoot,
  });
  maintenance.onRelease((freed) => {
    if (!shuttingDown && freed.includes('plamo')) plamoHost.sync('maintenance');
    if (!shuttingDown && freed.includes('haas')) haasHost.sync('maintenance');
  });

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
    if (shuttingDown) throw shuttingDownError();
    validateSelectionRequest(body);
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
    if (disconnected) { slot.release(); return; }
    if (outcome.state === 'pending' && shuttingDown) {
      slot.release();
      job.cancel();
      throw shuttingDownError();
    }
    if (outcome.state === 'pending') {
      id = slot.issue(job);
      sendJson(res, 202, { id });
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
    throw selectionStreamUnknown();
  }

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

  async function readLiveBody(req) {
    security.requireToken(req, store.get().token);
    if (shuttingDown) throw shuttingDownError();
    security.requireJsonContentType(req);
    const body = await security.readJsonBody(req);
    if (shuttingDown) throw shuttingDownError();
    return body;
  }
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
    security.requireToken(req, store.get().token);
    security.requireJsonContentType(req);
    const body = await security.readJsonBody(req);
    if (body === undefined) throw new HttpError(400, 'INVALID_REQUEST', '請求內容不可為空');
    sendJson(res, 200, liveService.stop(body));
  }

  const shuttingDownError = () => new ClaudeError('SHUTTING_DOWN', '伺服器正在關閉，不再接受翻譯');

  //   canSwitch(body)：這個腳本會不會顯示「暫時改用」的提示（預設會）；回 false 就不換引擎（plans/yakuru-image-one-pipeline.md 第 1 節）
  function makeTicketHandlers({ kind, validate, translate, resultField, logSuffix = '', deps = subtitleDeps, task = kind, usesClaude = () => true, canSwitch = () => true, bodyLimit }) {
    const table = tickets.forKind(kind);
    const noInlineOf = (value) => (value && value.noInline === true ? { noInline: true } : {});
    const logSubmit = (result, extra = '') => {
      log.info(`[yakuru] ${ts()} 交件 result=${result}${extra} held=${tickets.stats().total}${logSuffix}`);
    };

    async function submit(req, res) {
      security.requireToken(req, store.get().token);
      if (shuttingDown) throw shuttingDownError();
      security.requireJsonContentType(req);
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
      if (shuttingDown) throw shuttingDownError();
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
        slot.release();
        throw shuttingDownError();
      }
      if (outcome.state === 'pending') {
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

    function toPollResult(r, seen, engineHint) {
      if (r.state === 'done') return { ticket: r.id, status: 'done', [resultField]: r.value[resultField], cached: r.value.cached, ...noInlineOf(r.value), ...fallbackOf(r.value), ...engineOf(r.value, engineHint) };
      if (r.state === 'error') {
        const d = describeError(r.error);
        if (!d) return { ticket: r.id, status: 'unknown' };
        return { ticket: r.id, status: 'error', httpStatus: d.status, error: { code: d.body.error.code, message: d.body.error.message } };
      }
      if (seen && r.state === 'pending' && r.progress && r.progress.version > (seen[r.id] || 0)) {
        const p = r.progress;
        return { ticket: r.id, status: 'pending', partial: { attempt: p.attempt, version: p.version, items: p.items } };
      }
      return { ticket: r.id, status: r.state };
    }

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
      if (disconnect.signal.aborted) return;
      const engineHint = engineHintOf(req);
      const results = table.peek(ids).map((r) => toPollResult(r, seen, engineHint));
      sendJson(res, 200, { results });
      if (res.writableEnded) table.markCollected(ids);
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
  const imageTickets = makeTicketHandlers({
    kind: 'image', validate: validateImageRequest, translate: translateImage, resultField: 'result', logSuffix: ' task=image', deps: imageDeps,
    usesClaude: () => imageTranslatorOf(store.get()) === 'claude', canSwitch: (body) => body.fallbackNotice === true, bodyLimit: IMAGE_SUBMIT_BODY_BYTES,
  });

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
    const ctx = claudeCtx(req, 'glossary');
    const skip = () => sendJson(res, 200, { entries: [] }, { 'X-Cache': 'MISS' });
    // 影片字幕選 Google：用不到對照表，也不該把片名與人名送 Claude → 同樣跳過（plans/yakuru-google-all-tasks.md 2.1）
    if (store.get().models.subtitles === GOOGLE_MODEL) {
      validateGlossaryRequest(body);
      return skip();
    }
    const snap = snapshotOf('glossary');
    const noAi = snap.disabled && store.get().models.subtitles === PLAMO_MODEL;
    if (noAi || (ctx.newScript && claudeUnavailable(stateOfProvider(snap.provider)))) {
      validateGlossaryRequest(body);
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

  async function readUserscriptVersion() {
    try {
      return parseUserscriptVersion(await fs.promises.readFile(userscriptPath, 'utf8'));
    } catch {
      return null;
    }
  }

  async function handleGetSettings(req, res) {
    apiAuth(req);
    // ?claude=fresh：腳本重新翻譯「頁內對照表是暫時改用的引擎翻的」頁之前才帶（plans/yakuru-claude-onboarding.md）。這種頁的段落全在對照表裡、不會送功能請求，所以先確認一次 Claude 的狀態再回。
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
        plamoTasks: [...PLAMO_TASKS],
        googleTasks: [...GOOGLE_TASKS, 'live'],
        webpageModels: webpageModelsOf(store.get()),
        // 網頁翻譯現在實際會用的引擎：設定值，或 Claude Code 沒裝／沒登入時暫時改用的引擎（plans/yakuru-claude-onboarding.md）。
        webpageEngine: engineFor('webpage', true).engine,
        // 目前用哪個 AI、每家狀態（plans/yakuru-other-ai.md；舊伺服器沒有這個鍵）
        ai: aiStatus(),
        inlineMinUnits: MIN_UNITS,
        targetLangs: [...TARGET_LANGS],
        uiLangs: [...UI_LANGS],
        uiLangFollow: true,
        imageContent: true,
        // 收接縫的交件（join；plans/yakuru-webtoon-join.md 第 3 節）：本機元件裝好才有這個鍵，腳本看到才送
        ...(mangaLocalHost.available() ? { imageJoin: true } : {}),
        appVersion,
        userscriptVersion,
        vram: vram.publicTable(),
        mangaLocal: { installed: mangaLocalHost.available() },
      },
    });
  }

  // POST /api/update/check {}：設定頁「伺服器」分頁的「檢查更新」（plans/imt-lite-dist-stage3.md 3d）。
  let updateCheckInFlight = null;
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
    try { isRelease = (await fs.promises.stat(releaseJsonPath)).isFile(); } catch { }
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
    plamoHost.sync('settings');
    haasHost.sync('settings');
    sendJson(res, 200, { ok: true, settings: toResponseSettings(settings), restartRequired: restartRequired() });
  }

  async function handlePatchQuickSettings(req, res) {
    security.requireToken(req, store.get().token);
    security.requireJsonContentType(req);
    const body = await security.readJsonBody(req);
    if (body === undefined) throw new HttpError(400, 'INVALID_REQUEST', '請求內容不可為空');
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
      claude: claudeStatus(),
      ai: aiStatus(),
      history: history.list(),
      live: liveService.status(),
      plamo: { ...plamoHost.status(), ...plamoFiles(s) },
      whisper: whisperSummary(),
      ...(typeof instanceStatus === 'function' ? { instance: instanceStatus() } : {}),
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
  function whisperSummary() {
    return { ...liveService.whisperStatus(), engine: liveService.asrEngine() };
  }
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
    if (a.sizes && typeof a.sizes === 'object') out.sizes = Object.fromEntries(Object.entries(a.sizes).map(([k, v]) => [k, v === true]));
    const mp = cfg && cfg.live && typeof cfg.live.plamoModelPath === 'string' ? cfg.live.plamoModelPath.trim() : '';
    if (mp) out.overrideActive = true;
    return out;
  }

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
    await plamoHost.waitStopped();
    sendJson(res, 200, { ok: true, plamo: plamoHost.status() });
  }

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
    await liveService.waitWhisperExited();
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
  const CACHE_LIST_MAX_BYTES = 256 * 1024;
  let cacheListSeq = 0;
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
    let gone = false;
    res.on('close', () => { if (!res.writableEnded) gone = true; });
    const out = await cache.list({ task: 'webpage', query: q, offset, limit, maxBytes: CACHE_LIST_MAX_BYTES, isStale: () => gone || mine !== cacheListSeq });
    if (out === null) throw new HttpError(409, 'SUPERSEDED', '有更新的列出請求，這一次已停止');
    sendJson(res, 200, { ...out, entries: out.entries.map((e) => ({ ...e, editable: sourceEditable(e.source) })) });
  }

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

  async function handleUserscriptLatest(req, res) {
    const cfg = store.get();
    security.requireToken(req, cfg.token);
    if (cfg.userscriptAutoUpdate !== true) {
      throw new HttpError(403, 'USERSCRIPT_UPDATE_DISABLED', '伺服器沒有開啟腳本自動更新（config.json 的 userscriptAutoUpdate）');
    }
    const missing = () => new HttpError(404, 'USERSCRIPT_MISSING', '瀏覽器腳本檔 userscript/translate.user.js 不存在，請確認 Yakuru 的程式資料夾是否完整');
    const tooLarge = () => new HttpError(500, 'USERSCRIPT_TOO_LARGE', `瀏覽器腳本檔超過 ${USERSCRIPT_MAX_BYTES / 1024} KiB，不提供自動更新`);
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
    if (buf.length > USERSCRIPT_MAX_BYTES) throw tooLarge();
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
    if (!d) return;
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
    } catch { }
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
      if (!route) {
        const m = CACHE_ENTRY_RE.exec(pathname);
        if (m) { route = cacheEntryRoute; param = m[1]; }
      }
      const disabled = TICKET_PATHS.has(pathname) && store.get().ticketMode !== true;
      if (!route || disabled) throw new HttpError(404, 'NOT_FOUND', '找不到這個網址');
      const fn = route[req.method];
      if (!fn) {
        res.setHeader('Allow', Object.keys(route).join(', '));
        throw new HttpError(405, 'METHOD_NOT_ALLOWED', `不支援 ${req.method}，請改用 ${Object.keys(route).join('／')}`);
      }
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

  const isolationReady = startIsolation();
  const claudeReady = claudeState.start();
  const aiReady = ai.start();
  const componentsReady = components.start();
  plamoHost.sync('startup');
  haasHost.sync('startup');

  let closing = null;
  function close() {
    if (closing) return closing;
    closing = (async () => {
      shuttingDown = true;
      claudeState.close();
      const deadline = Date.now() + shutdownWaitMs;
      const drained = queue.shutdown();
      shutdownCtl.abort();
      await new Promise((r) => setImmediate(r));
      tickets.close();
      selectionStreams.close();
      const liveClosed = liveService.close();
      const plamoClosed = plamoHost.close();
      const haasClosed = haasHost.close();
      const mangaLocalClosed = mangaLocalHost.close();
      const aiClosed = ai.close(deadline);
      const poolClosed = warmPool.close();
      const componentsClosed = components.close();
      const pending = [drained, isolationPromise, poolCheckPromise, ...bareChecks, claudeState.pending(), ...ai.pending(), aiClosed, liveClosed, plamoClosed, haasClosed, mangaLocalClosed, poolClosed, componentsClosed, ...activeHandlers].filter(Boolean);
      await Promise.race([Promise.allSettled(pending), delay(Math.max(0, deadline - Date.now()))]);
      while (children.size > 0 && Date.now() < deadline) await delay(25);
      const drainedChildren = children.size === 0;
      if (!drainedChildren) {
        log.warn(`[yakuru] ${ts()} 關機時仍未清掉的子行程 pid：${[...children].map((c) => c.pid).join(', ')}`);
      }
      // claude 工作都結束了才寫最後的用量（plans/yakuru-api-credit.md）；寫不完也不超過關機時限
      await Promise.race([credit.close(), delay(Math.max(0, deadline - Date.now()))]);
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
    claudeReady,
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

function componentsRootFromEnv(env) {
  if (env && env.IMT_TEST_MODE === '1') return env.IMT_TEST_COMPONENTS_ROOT || null;
  return defaultComponentsRoot(env);
}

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

function dataOptionsFromEnv(env) {
  const d = dataDirFromEnv({ programDir: __dirname, env: env || {} });
  if (d.dir === __dirname) return {};
  return { configPath: path.join(d.dir, 'config.json'), cacheDir: path.join(d.dir, 'cache') };
}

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

// node server.js --check-config：只載入並驗證設定檔就結束（plans/imt-lite-dist-stage3.md 3a；更新失敗回復時，系統匣用舊版的這個參數檢查現在的設定舊版讀不讀得進去）。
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

async function main() {
  const { prepareInstance } = require('./instance');
  let prepared;
  try { prepared = await prepareInstance(); } catch (e) { prepared = { instance: null, cleanup: null, error: e.message }; }
  const { instance, cleanup } = prepared;
  if (cleanup && cleanup.cleaned.length > 0) {
    console.log(`[yakuru] ${ts()} 清掉上次異常結束留下的子行程：${cleanup.cleaned.map((c) => `${c.id}（${c.killed.length} 個）`).join('、')}`);
  }
  const reasonCode = instance ? null : (prepared.reasonCode || 'INSTANCE_FILE');
  if (reasonCode === 'CLEANUP_INCOMPLETE') {
    console.warn(`[yakuru] ${ts()} 上次留下的子行程沒清乾淨（${prepared.error}），這次不啟動本機模型與語音辨識；清掉殘留後重新啟動伺服器即可`);
  } else if (!instance) {
    console.warn(`[yakuru] ${ts()} 無法寫實例檔（${prepared.error}），本機模型與語音辨識不會啟動`);
  }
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
