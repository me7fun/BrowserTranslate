'use strict';
// imt-lite 本機翻譯伺服器。
// createServer(options) 供測試以 port 0 與注入依賴啟動；直接執行本檔才會綁定設定的 port 並處理 SIGINT／SIGTERM。

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const {
  loadOrCreateConfig, createConfigStore, sanitizePatch, toPublicSettings, ConfigError,
  ALLOWED_MODELS, TARGET_LANGS, UI_LANGS,
} = require('./config');
const security = require('./security');
const { HttpError } = security;
const { createCache } = require('./cache');
const { TaskQueue, DEFAULT_MAX_PENDING } = require('./queue');
const { TranslationHistory } = require('./history');
const claude = require('./claude');
const { ClaudeError } = claude;
const { translateSubtitles } = require('./subtitles');
const { translateGlossary } = require('./glossary');

const SHUTDOWN_WAIT_MS = 5000;
const STATUS_BY_CODE = { QUEUE_FULL: 503, SHUTTING_DOWN: 503, ISOLATION_CHECK_FAILED: 503 };

const defaultLog = {
  info: (...a) => console.log(...a),
  warn: (...a) => console.warn(...a),
};

const ts = () => new Date().toISOString();
const delay = (ms) => new Promise((r) => { const t = setTimeout(r, ms); if (t.unref) t.unref(); });

function sendJson(res, status, body, headers = {}) {
  if (res.headersSent || res.destroyed || res.writableEnded) return;
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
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

function errorBody(code, message, details) {
  const error = { code, message };
  if (details && details.length) error.details = details;
  return { error };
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
    claudeCwd,                        // 只供測試：子程序工作目錄（預設 os.tmpdir()/imt-lite-claude-cwd）
    maxPending = DEFAULT_MAX_PENDING, // 只供測試覆寫；正式固定 20
    isolationTimeoutMs,
    versionTimeoutMs,
    versionTtlOkMs,
    versionTtlFailMs,
    shutdownWaitMs = SHUTDOWN_WAIT_MS,
  } = options;

  const { config, created } = await loadOrCreateConfig(configPath);
  const store = createConfigStore(configPath, config);
  const cache = createCache(cacheDir);
  const queue = new TaskQueue({ maxConcurrency: config.concurrency, maxPending });
  const history = new TranslationHistory(20);
  const children = new Set();           // 所有 claude 子程序（翻譯、版本查詢、自檢）
  const shutdownCtl = new AbortController();

  // 啟動解析只做一次並記住
  let resolved = null;
  let resolveError = null;
  try {
    resolved = (injectedResolve || claude.resolveClaudeCommand)(config);
  } catch (e) {
    resolveError = e instanceof ClaudeError ? e : new ClaudeError('SPAWN_ERROR', e.message);
  }
  const resolveCommand = () => {
    if (resolveError) throw resolveError;
    return resolved;
  };

  const claudeOptions = {
    resolveCommand, killTree: killFn, log, env: extraChildEnv, track: children, signal: shutdownCtl.signal,
    cwd: claudeCwd,
  };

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
  let shuttingDown = false;

  function startIsolation() {
    if (isolationPromise) return isolationPromise;
    isolation = { ok: null, reason: null, reasonCode: null, checkedVersion: null, init: null };
    const p = (async () => {
      let res;
      try {
        const v = await getVersion(true);
        if (resolveError) {
          res = { ok: false, reason: resolveError.message, reasonCode: 'CLAUDE_NOT_FOUND', checkedVersion: null, init: null };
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
        log.info(`[imt-lite] ${ts()} 隔離自檢通過（claude ${res.checkedVersion || '版本不明'}；tools=${res.init.tools.length}、mcp_servers=${res.init.mcp_servers.length}、permissionMode=${res.init.permissionMode}）`);
      } else if (!shuttingDown) {
        log.warn(`[imt-lite] ${ts()} 隔離自檢不通過，翻譯暫停：${res.reason}`);
      }
      return res;
    })();
    isolationPromise = p;
    p.finally(() => { if (isolationPromise === p) isolationPromise = null; });
    return p;
  }

  // 版本字串和上次自檢時不同（CLI 自動更新了）→ 重新自檢
  function noteVersion(v) {
    if (shuttingDown || !v.ok || isolationPromise || isolation.ok === null) return;
    if (v.version !== isolation.checkedVersion) {
      log.info(`[imt-lite] ${ts()} 偵測到 claude 版本變更（${isolation.checkedVersion || '不明'} → ${v.version}），重新隔離自檢`);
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

  const subtitleDeps = { store, cache, queue, history, log, ensureIsolation, claudeOptions };

  // ---- 路由 ----
  let listeningPort = 0;
  const restartRequired = () => store.get().port !== listeningPort;
  const apiAuth = (req) => security.authorizeApi(req, { port: listeningPort, token: store.get().token });

  async function handleHealth(req, res) {
    security.requireToken(req, store.get().token);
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
    job = translateSubtitles(body, subtitleDeps);
    const out = await job.promise;
    sendJson(res, 200, { cues: out.cues }, { 'X-Cache': out.cached ? 'HIT' : 'MISS' });
  }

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
    job = translateGlossary(body, subtitleDeps);
    const out = await job.promise;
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
    const userscriptVersion = await readUserscriptVersion();
    sendJson(res, 200, {
      settings: toPublicSettings(store.get()),
      meta: {
        listeningPort,
        restartRequired: restartRequired(),
        allowedModels: [...ALLOWED_MODELS],
        targetLangs: [...TARGET_LANGS],
        uiLangs: [...UI_LANGS],
        userscriptVersion,
      },
    });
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
    sendJson(res, 200, { ok: true, settings: toPublicSettings(settings), restartRequired: restartRequired() });
  }

  async function handleStatus(req, res) {
    apiAuth(req);
    const v = await getVersion();
    noteVersion(v);
    const s = store.get();
    const iso = isolation;
    sendJson(res, 200, {
      ok: true,
      listeningPort,
      configuredPort: s.port,
      restartRequired: restartRequired(),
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
      history: history.list(),
    });
  }

  async function handleCacheClear(req, res) {
    apiAuth(req);
    security.requireJsonContentType(req);
    const body = await security.readJsonBody(req);
    if (body !== undefined && (body === null || typeof body !== 'object' || Array.isArray(body))) {
      throw new HttpError(400, 'INVALID_REQUEST', '請求內容必須是 JSON 物件（例如 {}）');
    }
    const r = await cache.clear();
    log.info(`[imt-lite] ${ts()} 已清除快取：${r.removedFiles} 個檔案、${r.freedBytes} bytes`);
    sendJson(res, 200, { ok: true, removedFiles: r.removedFiles, freedBytes: r.freedBytes });
  }

  // 每次請求從磁碟讀 settings.html（改頁面不用重啟）；只檢查 Host
  async function handleSettingsPage(req, res) {
    security.applySettingsSecurityHeaders(res);
    let html;
    try {
      html = await fs.promises.readFile(settingsHtmlPath);
    } catch (e) {
      if (e.code === 'ENOENT') {
        throw new HttpError(503, 'SETTINGS_PAGE_MISSING', '設定頁檔案 settings.html 不存在，請確認 imt-lite 資料夾是否完整');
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
        throw new HttpError(404, 'USERSCRIPT_MISSING', '瀏覽器腳本檔 userscript/translate.user.js 不存在，請確認 imt-lite 資料夾是否完整');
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

  const routes = {
    '/health': { GET: handleHealth },
    '/translate/subtitles': { POST: handleTranslateSubtitles },
    '/translate/glossary': { POST: handleTranslateGlossary },
    '/settings': { GET: handleSettingsPage },
    '/userscript/translate.user.js': { GET: handleUserscript },
    '/api/settings': { GET: handleGetSettings, PUT: handlePutSettings },
    '/api/status': { GET: handleStatus },
    '/api/cache/clear': { POST: handleCacheClear },
  };

  const activeHandlers = new Set();

  function sendError(req, res, err, pathname) {
    if (pathname === '/settings') security.applySettingsSecurityHeaders(res);
    if (err && err.code === 'CANCELLED') return; // 對方已斷線，沒有對象可回
    let status = err && (err.status || STATUS_BY_CODE[err.code]);
    if (!status) {
      log.warn(`[imt-lite] ${ts()} 未預期的錯誤（${req.method} ${pathname}）：${err && err.stack ? err.stack : err}`);
      return sendJson(res, 500, errorBody('INTERNAL_ERROR', '伺服器內部錯誤'));
    }
    const headers = status === 413 ? { Connection: 'close' } : {};
    sendJson(res, status, errorBody(err.code, err.message, err.code === 'INVALID_SETTINGS' ? err.details : undefined), headers);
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
      const route = routes[pathname];
      if (!route) throw new HttpError(404, 'NOT_FOUND', '找不到這個網址');
      const fn = route[req.method];
      if (!fn) {
        res.setHeader('Allow', Object.keys(route).join(', '));
        throw new HttpError(405, 'METHOD_NOT_ALLOWED', `不支援 ${req.method}，請改用 ${Object.keys(route).join('／')}`);
      }
      await fn(req, res);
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
  if (created) log.info(`[imt-lite] ${ts()} 已建立設定檔 ${configPath}（含新的通行碼，可在設定頁的「伺服器」分頁查看）`);
  log.info(`[imt-lite] ${ts()} 伺服器已啟動：${url}（只接受本機連線）`);
  log.info(`[imt-lite] ${ts()} 設定頁：${url}/settings`);
  if (resolveError) log.warn(`[imt-lite] ${ts()} ${resolveError.message}`);

  // 開始監聽後在背景跑隔離自檢
  const isolationReady = startIsolation();

  // ---- 關機 ----
  let closing = null;
  function close() {
    if (closing) return closing;
    closing = (async () => {
      shuttingDown = true;
      const deadline = Date.now() + shutdownWaitMs;
      const drained = queue.shutdown();   // ① 不再收新的、② 排隊中的全部以 SHUTTING_DOWN 結束
      shutdownCtl.abort();                // ③ 所有執行中的子程序（含自檢、版本查詢）殺樹
      const pending = [drained, isolationPromise, ...activeHandlers].filter(Boolean);
      await Promise.race([Promise.allSettled(pending), delay(Math.max(0, deadline - Date.now()))]);
      // 等子程序清單清空（④ 最多等到時限）
      while (children.size > 0 && Date.now() < deadline) await delay(25);
      if (children.size > 0) {
        log.warn(`[imt-lite] ${ts()} 關機時仍未清掉的子行程 pid：${[...children].map((c) => c.pid).join(', ')}`);
      }
      // 讓已寫出的回應送完，最後才關掉所有連線
      await new Promise((resolve) => {
        server.close(() => resolve());
        server.closeIdleConnections();
        const t = setTimeout(() => server.closeAllConnections(), 300);
        if (t.unref) t.unref();
      });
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
    isolationReady,
    getIsolation: () => isolation,
    close,
  };
}

module.exports = { createServer, parseUserscriptVersion };

if (require.main === module) {
  createServer().then((srv) => {
    let stopping = false;
    const onSignal = (sig) => {
      if (stopping) return;
      stopping = true;
      console.log(`[imt-lite] ${ts()} 收到 ${sig}，正在關閉…`);
      srv.close().then(() => process.exit(0), () => process.exit(1));
    };
    process.on('SIGINT', () => onSignal('SIGINT'));
    process.on('SIGTERM', () => onSignal('SIGTERM'));
  }).catch((err) => {
    console.error(`[imt-lite] ${ts()} 無法啟動：${err.message}`);
    process.exitCode = 1;
  });
}
