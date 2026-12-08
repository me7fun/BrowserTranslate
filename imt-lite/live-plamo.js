'use strict';
// 直播字幕「快速模式」：本機 PLaMo 3 Translate 2B（llama.cpp 的 llama-server 子行程）逐句翻譯。
//
// 生命週期（plans/imt-lite-live-fast.md 修訂 2、6）：
// - 用到才啟動：只有 ensureStarted()（live.js 在快速模式的會話開始、或 standby 時收到音訊才呼叫）才 spawn；伺服器啟動時不動。
// - 執行檔與模型：config.json 的 live.plamoServerPath／plamoModelPath（只能手動改檔，不經 API）或固定預設
//   %LOCALAPPDATA%\imt-lite\plamo\llama\llama-server.exe、...\plamo\models\plamo-3-translate-2b-Q4_K_M.gguf；
//   任一不存在 → error PLAMO_MISSING（不下載、不找別處）。設定頁與會話啟動共用 plamoAvailability() 這個檢查。
// - 只綁 127.0.0.1 的隨機空埠（先向系統要一個空埠再交給 llama-server）；不經 shell；stdout／stderr 讀掉丟棄（不進 log）。
// - 就緒：輪詢 GET /health 到 200；loadTimeoutMs 內沒就緒 → 殺掉、error PLAMO_LOAD_FAILED。還沒就緒就結束 → 換一個埠再試一次，
//   再失敗 → PLAMO_LOAD_FAILED。就緒後意外結束 → error PLAMO_CRASHED（在途那句以 PLAMO_CRASHED 失敗）。
// - error 不自動重啟；下一個會話開始（userInitiated）才重試。
// - 停止與重新啟動序列化：stop() 殺樹（Windows 沒有可用的優雅結束訊號）後，舊行程確認結束（close）前不 spawn 新的，
//   期間的 ensureStarted() 只記下「要啟動」、狀態回 loading，舊行程一結束就啟動。
// - 釋放時機不在這裡決定：live.js 依「目前使用它的會話」倒數 live.releaseAfterSec 後呼叫 stop('release')。
//
// 翻譯（修訂 3、5、7）：
// - 一次一句（translate() 串成一條鏈），temperature 0、n_predict 上限、每句期限 requestTimeoutMs（逾時取消請求）。
// - 提示照 PLaMo 模型卡的官方格式（與 llama-server 內建聊天範本 /apply-template 的組法逐字相同，已在實驗中比對）：
//   dataset translation → 最近幾句 input／output（上下文）→ glossary（只放原文裡出現的詞條）→ 這句 input → output lang=目標。
// - 帶上下文的結果空白、停在長度上限（截斷）、逾時或 HTTP 錯 → 不帶上下文重試一次；再失敗丟 PlamoError（live.js 讓這句顯示原文）。
// - 前置過濾（取代 Claude 的 skip）：整句只由語氣詞組成 → skip noise；Whisper 偵測的原文語言與目標語言相同 → skip target-lang
//   （例外：目標 zh-TW、原文 zh 照送，讓簡體轉繁體）。
//   不用字數規則，不靠字形判斷語言。
// - 原文、上下文、詞條裡的「<|」一律拆開，不讓內容變成 PLaMo 的控制標記。
// - reset()（換會話／停止）清掉上下文並取消在途請求；行程照留（釋放交給 live.js 的倒數）。
//
// log 只印事件、毫秒數、埠以外的數字與錯誤代碼；不印原文、譯文、路徑。

const { spawn } = require('node:child_process');
const { EventEmitter } = require('node:events');
const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const claude = require('./claude');

const MODEL_FILE = 'plamo-3-translate-2b-Q4_K_M.gguf';
const WORK_DIR = path.join(os.tmpdir(), 'imt-lite-plamo-cwd');
// 會話目標語言 → PLaMo 的 output lang 值。不在表裡的目標語言＝快速模式不可用（PLAMO_LANG_UNSUPPORTED）
const PLAMO_TARGETS = Object.freeze({ 'zh-TW': 'zh-hant', 'zh-CN': 'zh-hans', en: 'en', ja: 'ja', ko: 'ko' });
const STOP = Object.freeze(['<|plamo:tag|>', '<|plamo:bos|>']);

// 內建詞彙表：只放實驗中證明能修正 2B 錯譯的條目（修訂 7；其餘由使用者在設定頁補）。
// 譯文只有中文（繁／簡）兩組：目標語言是其他語言時不套內建詞彙表（使用者詞彙表照套）。
const BUILTIN_GLOSSARY = Object.freeze([
  { source: 'スパチャ', 'zh-TW': 'SC', 'zh-CN': 'SC' },
  { source: '赤スパ', 'zh-TW': '紅色SC', 'zh-CN': '红色SC' },
  { source: '初見さん', 'zh-TW': '初見觀眾', 'zh-CN': '初见观众' },
  { source: '推し', 'zh-TW': '推', 'zh-CN': '推' },
  { source: '無理ゲー', 'zh-TW': '根本過不了的遊戲', 'zh-CN': '根本过不了的游戏' },
  { source: '歌枠', 'zh-TW': '歌回', 'zh-CN': '歌回' },
  { source: '草', 'zh-TW': '笑死', 'zh-CN': '笑死' },
  { source: 'boss', 'zh-TW': '頭目', 'zh-CN': '头目' },
  { source: 'broken', 'zh-TW': '超OP', 'zh-CN': '超OP' },
  { source: 'cheating', 'zh-TW': '開掛', 'zh-CN': '开挂' },
  { source: 'sub', 'zh-TW': '訂閱', 'zh-CN': '订阅' },
]);

// 語氣詞清單（修訂 5：只略過明確的語氣詞，可擴充）。整句去掉標點、符號、空白、轉小寫後只由這些組成才略過
const FILLERS = Object.freeze(['えっ', 'えー', 'ええ', 'え', 'あー', 'ああ', 'あっ', 'あ', 'うーん', 'ううん', 'うん', 'んー', 'ん',
  'はい', 'おー', 'おお', 'お', 'へー', 'ほー', 'okay', 'ok', 'lmao', 'lol', 'w', 'uhm', 'uh', 'um', 'hmm', 'mm',
  'oh', 'ah', 'yeah', 'yep', 'wow']);

const DEFAULT_LIMITS = Object.freeze({
  loadTimeoutMs: 30000,
  healthIntervalMs: 100,
  healthRequestMs: 1000,
  requestTimeoutMs: 8000,    // 每句期限（修訂 3）
  nPredict: 256,             // 輸出 token 上限（修訂 3）
  contextSize: 2,            // 帶前幾句原文＋譯文當上下文
  maxContextChars: 400,      // 上下文（原文＋譯文）合計字數上限，超過就從最舊的丟
  maxSrcChars: 1000,
  maxGlossaryHits: 24,
  maxResponseBytes: 1024 * 1024,
  closeWaitMs: 5000,
});

const ERROR_MESSAGES = Object.freeze({
  PLAMO_MISSING: '找不到本機翻譯模型或 llama-server',
  PLAMO_LOAD_FAILED: '本機翻譯模型載入失敗',
  PLAMO_CRASHED: '本機翻譯模型意外結束',
  PLAMO_NOT_READY: '本機翻譯模型還沒就緒',
  PLAMO_LANG_UNSUPPORTED: '快速模式不支援這個目標語言',
  PLAMO_TIMEOUT: '本機翻譯超過時限',
  PLAMO_EMPTY: '本機翻譯沒有輸出',
  PLAMO_TRUNCATED: '本機翻譯輸出被截斷',
  PLAMO_HTTP_ERROR: '本機翻譯請求失敗',
  CANCELLED: '這句翻譯已取消',
  SHUTTING_DOWN: '伺服器正在關閉',
});

class PlamoError extends Error {
  constructor(code) {
    super(ERROR_MESSAGES[code] || ERROR_MESSAGES.PLAMO_HTTP_ERROR);
    this.name = 'PlamoError';
    this.code = Object.prototype.hasOwnProperty.call(ERROR_MESSAGES, code) ? code : 'PLAMO_HTTP_ERROR';
  }
}

const ts = () => new Date().toISOString();
const defaultLog = { info: (...a) => console.log(...a), warn: (...a) => console.warn(...a) };
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const sameLanguage = (src, target) => typeof src === 'string' && typeof target === 'string'
  && src.toLowerCase() === target.split('-')[0].toLowerCase();
// 內容裡的「<|」拆開（PLaMo 的控制標記都以 <|plamo: 開頭，llama-server 會把提示裡的特殊標記當真）
const clean = (s) => String(s).replace(/<\|/g, '< |');

// ---------------------------------------------------------------------------
// 路徑與可用性
// ---------------------------------------------------------------------------

function plamoRoot({ env = process.env, platform = process.platform } = {}) {
  if (platform === 'win32') return path.win32.join(env.LOCALAPPDATA || '', 'imt-lite', 'plamo');
  return path.posix.join(env.HOME || '', '.local', 'share', 'imt-lite', 'plamo');
}

// { serverPath, modelPath }：live.plamoServerPath／plamoModelPath（去頭尾空白後非空）或固定預設。
// 手動寫的路徑一律用 resolve(PATH_BASE, 路徑) 取完整路徑：相對路徑以 imt-lite 目錄（這個檔所在處，PATH_BASE）為基準，
// Windows 的磁碟根相對路徑（\models\m.gguf：isAbsolute 為 true 但沒有磁碟代號）補上 PATH_BASE 的磁碟代號，
// 完整路徑與 UNC 不變；不看 Node 的工作目錄。可用性檢查與 spawn 都用這裡回的同一個值
//（spawn 的 cwd 是暫存資料夾、可能在別的磁碟，不完整的路徑會指到別處）
const PATH_BASE = __dirname;
function resolvePlamoPaths(cfg, opts = {}) {
  const lv = cfg && cfg.live ? cfg.live : {};
  const platform = opts.platform || process.platform;
  const p = platform === 'win32' ? path.win32 : path.posix;
  const custom = (k) => {
    const v = typeof lv[k] === 'string' ? lv[k].trim() : '';
    return v ? p.resolve(PATH_BASE, v) : '';
  };
  const root = plamoRoot(opts);
  return {
    serverPath: custom('plamoServerPath') || p.join(root, 'llama', platform === 'win32' ? 'llama-server.exe' : 'llama-server'),
    modelPath: custom('plamoModelPath') || p.join(root, 'models', MODEL_FILE),
  };
}

const isFile = (f) => { try { return fs.statSync(f).isFile(); } catch { return false; } };

// 設定頁（/api/status）與會話啟動共用的同一個檢查
function plamoAvailability(cfg, opts = {}) {
  const { serverPath, modelPath } = resolvePlamoPaths(cfg, opts);
  return { serverPath, modelPath, serverFound: isFile(serverPath), modelFound: isFile(modelPath) };
}

function defaultServerCommand(cfg, port) {
  const { serverPath, modelPath } = resolvePlamoPaths(cfg);
  return {
    command: serverPath,
    args: ['-m', modelPath, '-ngl', '99', '-c', '4096', '-np', '1', '--host', '127.0.0.1', '--port', String(port), '--no-webui'],
    checkExists: [serverPath, modelPath],
  };
}

// 向系統要一個 127.0.0.1 的空埠（關掉後交給 llama-server；極少數撞埠時 llama-server 會結束，換埠重試一次）
function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

// ---------------------------------------------------------------------------
// 提示組裝、詞彙表、前置過濾（純函式，供測試）
// ---------------------------------------------------------------------------

// PLaMo 官方提示格式。history：[{ src, dst }]（舊→新）；glossary：[{ source, target }]
function buildPlamoPrompt({ text, lang, history = [], glossary = [] }) {
  let p = '<|plamo:tag|>dataset<|plamo:msg|>translation';
  for (const h of history) {
    p += `<|plamo:tag|>input<|plamo:msg|>${clean(h.src)}`;
    p += `<|plamo:tag|>output<|plamo:key|>lang<|plamo:val|>${lang}<|plamo:msg|>${clean(h.dst)}`;
  }
  if (glossary.length) {
    p += '<|plamo:tag|>glossary';
    for (const g of glossary) p += `<|plamo:index|>${clean(g.source)}<|plamo:item|>${clean(g.target)}`;
  }
  p += `<|plamo:tag|>input<|plamo:msg|>${clean(text)}`;
  p += `<|plamo:tag|>output<|plamo:key|>lang<|plamo:val|>${lang}<|plamo:msg|>`;
  return p;
}

// 只由語氣詞組成 → true（修訂 5：沒有字數規則；去掉標點、符號、空白後是空的也算）
// 不用「(え|ええ|…)+」這種有重疊分支的 regex（長串猶豫字後接正常句會指數回溯、卡住整個 Node）：
// 逐位置掃描，reach[i]＝前 i 個字元能完全切成語氣詞；每個位置只處理一次，O(長度 × 清單條數)
function isFillerOnly(text) {
  const s = String(text || '').replace(/[\p{P}\p{S}\s]/gu, '').toLowerCase();
  if (s === '') return true;
  const reach = new Uint8Array(s.length + 1);
  reach[0] = 1;
  for (let i = 0; i < s.length; i++) {
    if (!reach[i]) continue;
    for (const f of FILLERS) if (s.startsWith(f, i)) reach[i + f.length] = 1;
  }
  return reach[s.length] === 1;
}

const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isLatin = (s) => /^[\x20-\x7e]+$/.test(s);

// 詞條在原文中出現的位置 [{ start, end }]。拉丁字母詞：整字、不分大小寫、容許結尾 s（複數）；
// 其他：子字串，但只有一個字的詞條要「單獨出現」（例如「草」不會套到「草原」）
function occurrences(text, source) {
  const out = [];
  if (isLatin(source)) {
    const re = new RegExp(`(^|[^A-Za-z])(${reEsc(source)}s?)(?![A-Za-z])`, 'gi');
    let m;
    while ((m = re.exec(text)) !== null) {
      const start = m.index + m[1].length;
      out.push({ start, end: start + m[2].length });
      if (re.lastIndex === m.index) re.lastIndex += 1;
    }
    return out;
  }
  const single = [...source].length === 1;
  let i = text.indexOf(source);
  while (i !== -1) {
    const end = i + source.length;
    const before = text.slice(0, i);
    const after = text.slice(end);
    // 單獨出現：前面不是漢字、後面不是漢字或假名（「マジ草」「草www」算；「草原」「道草」「草むら」不算）
    const standalone = !/\p{Script=Han}$/u.test(before) && !/^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(after);
    if (!single || standalone) out.push({ start: i, end });
    i = text.indexOf(source, i + 1);
  }
  return out;
}

// 這句要放進提示的詞條：使用者詞彙表優先（同原文不分大小寫以使用者的為準），內建詞彙表只在目標語言有譯文時套。
// 長的詞條先佔位置，被長詞條完全蓋住的短詞條不放（「ラグ」在「フラグ」裡、「草」在「草生える」裡）。依在原文中出現的順序輸出。
function matchGlossary(text, { targetLang, user = [], max = DEFAULT_LIMITS.maxGlossaryHits } = {}) {
  const src = String(text || '');
  const seen = new Set();
  const entries = [];
  for (const e of Array.isArray(user) ? user : []) {
    if (!isPlainObject(e) || typeof e.source !== 'string' || typeof e.target !== 'string' || !e.source || !e.target) continue;
    const k = e.source.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    entries.push({ source: e.source, target: e.target });
  }
  for (const b of BUILTIN_GLOSSARY) {
    const target = b[targetLang];
    if (!target || seen.has(b.source.toLowerCase())) continue;
    seen.add(b.source.toLowerCase());
    entries.push({ source: b.source, target });
  }
  entries.sort((a, b) => b.source.length - a.source.length);
  const covered = new Array(src.length).fill(false);
  const hits = [];
  for (const e of entries) {
    const free = occurrences(src, e.source).filter((o) => !covered.slice(o.start, o.end).some(Boolean));
    if (!free.length) continue;
    for (const o of free) covered.fill(true, o.start, o.end);
    hits.push({ ...e, at: free[0].start });
  }
  return hits.sort((a, b) => a.at - b.at).slice(0, max).map(({ source, target }) => ({ source, target }));
}

// ---------------------------------------------------------------------------
// HTTP（只連 127.0.0.1）
// ---------------------------------------------------------------------------

// 回 Promise<{ status, json }>；timeoutMs 到或 signal 中止 → reject（err.code = 'TIMEOUT'｜'ABORTED'）
function requestJson({ port, method, pathname, body, timeoutMs, signal, maxBytes = DEFAULT_LIMITS.maxResponseBytes }) {
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (fn, v) => { if (done) return; done = true; clearTimeout(timer); if (signal) signal.removeEventListener('abort', onAbort); fn(v); };
    const payload = body === undefined ? null : Buffer.from(JSON.stringify(body), 'utf8');
    const req = http.request({
      host: '127.0.0.1', port, method, path: pathname, agent: false,
      headers: payload ? { 'Content-Type': 'application/json', 'Content-Length': payload.length } : {},
    }, (res) => {
      const chunks = [];
      let size = 0;
      res.on('data', (c) => {
        size += c.length;
        if (size > maxBytes) { req.destroy(); finish(reject, Object.assign(new Error('too large'), { code: 'HTTP' })); return; }
        chunks.push(c);
      });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { json = null; }
        finish(resolve, { status: res.statusCode, json });
      });
      res.on('error', () => finish(reject, Object.assign(new Error('http'), { code: 'HTTP' })));
    });
    const onAbort = () => { req.destroy(); finish(reject, Object.assign(new Error('aborted'), { code: 'ABORTED' })); };
    const timer = setTimeout(() => { req.destroy(); finish(reject, Object.assign(new Error('timeout'), { code: 'TIMEOUT' })); }, timeoutMs);
    if (timer.unref) timer.unref();
    if (signal) { if (signal.aborted) { onAbort(); return; } signal.addEventListener('abort', onAbort, { once: true }); }
    req.on('error', () => finish(reject, Object.assign(new Error('http'), { code: 'HTTP' })));
    if (payload) req.write(payload);
    req.end();
  });
}

// ---------------------------------------------------------------------------
// 管理器
// ---------------------------------------------------------------------------

// opts：getConfig、log、env（額外環境變數，只供測試）、track（server 的 children）、killTree、
//   serverCommand(cfg, port) → { command, args, checkExists: [檔案…] }（只供測試換成假 llama-server）、
//   availability(cfg)（只供測試）、limits（只供測試覆寫）
function createPlamoManager({
  getConfig, log = defaultLog, env, track, killTree = claude.killTree,
  serverCommand = defaultServerCommand, availability = plamoAvailability, limits = {},
} = {}) {
  const L = { ...DEFAULT_LIMITS, ...limits };
  const events = new EventEmitter();
  events.setMaxListeners(50);
  let st = { state: 'stopped', errorCode: null, loadMs: null, restarts: 0 };
  let cur = null;            // 目前的行程紀錄（loading 或 ready）
  const alive = new Set();   // 還沒結束的行程（含正在被停掉的）
  let pendingStart = false;  // 舊行程還在結束中時收到的啟動要求
  let gen = 0;               // stop() 遞增：等埠期間被停掉的啟動作廢
  let starting = null;       // 正在等空埠的那次啟動屬於哪一代（gen）；沒有就是 null
  let recent = [];
  let chain = Promise.resolve();
  let inflight = null;       // { abort: AbortController }
  let closed = false;
  let spawns = 0;

  const info = (msg) => log.info(`[imt-lite] ${ts()} 直播字幕 task=live ${msg}`);
  const warn = (msg) => log.warn(`[imt-lite] ${ts()} 直播字幕 task=live ${msg}`);

  function setState(patch) {
    const before = JSON.stringify(st);
    st = { ...st, ...patch };
    if (JSON.stringify(st) !== before) events.emit('state', getStatus());
  }
  function getStatus() { return { ...st }; }

  function abortInflight() {
    if (inflight) { try { inflight.abort.abort(); } catch { /* ignore */ } }
  }

  function killProc(p, why) {
    if (p.killed) return;
    p.killed = true;
    clearTimeout(p.loadTimer);
    clearTimeout(p.healthTimer);
    if (cur === p) cur = null;
    info(`event=plamo-kill reason=${why}`);
    Promise.resolve()
      .then(() => killTree(p.child, { log, spawnedAt: p.spawnedAt }))
      .catch(() => { /* killTree 自己會記警告 */ });
  }

  function fail(code) {
    setState({ state: 'error', errorCode: code, loadMs: null });
  }

  function pollHealth(p) {
    if (p !== cur || p.killed || p.ready) return;
    requestJson({ port: p.port, method: 'GET', pathname: '/health', timeoutMs: L.healthRequestMs }).then(
      (r) => {
        if (p !== cur || p.killed || p.ready) return;
        if (r.status === 200) {
          p.ready = true;
          clearTimeout(p.loadTimer);
          const loadMs = Date.now() - p.spawnedAt;
          info(`event=plamo-ready loadMs=${loadMs}`);
          setState({ state: 'ready', errorCode: null, loadMs });
          return;
        }
        p.healthTimer = setTimeout(() => pollHealth(p), L.healthIntervalMs);
      },
      () => {
        if (p !== cur || p.killed || p.ready) return;
        p.healthTimer = setTimeout(() => pollHealth(p), L.healthIntervalMs);
      },
    );
  }

  async function spawnProc(attempt = 0) {
    if (closed) return;
    const myGen = gen;
    const cfg = getConfig();
    const avail = availability(cfg);
    if (!avail.serverFound || !avail.modelFound) {
      warn(`event=plamo-missing server=${avail.serverFound} model=${avail.modelFound}`);
      fail('PLAMO_MISSING');
      return;
    }
    setState({ state: 'loading', errorCode: null, loadMs: null });
    starting = myGen; // 等埠期間：同時來的 ensureStarted 不會再開一個
    let port;
    try { port = await freePort(); } catch { port = 0; }
    starting = null;
    if (closed || myGen !== gen) { drainPending(); return; } // 等埠期間被停掉：作廢（之後又被要求啟動的話 drainPending 會接手）
    if (!port) { fail('PLAMO_LOAD_FAILED'); return; }
    let cmd;
    try { cmd = serverCommand(cfg, port); } catch { cmd = null; }
    if (!cmd || typeof cmd.command !== 'string' || !cmd.command
      || (Array.isArray(cmd.checkExists) && cmd.checkExists.some((f) => !isFile(f)))) {
      fail('PLAMO_MISSING');
      return;
    }
    let child;
    const spawnedAt = Date.now();
    try {
      fs.mkdirSync(WORK_DIR, { recursive: true });
      child = spawn(cmd.command, cmd.args || [], {
        cwd: WORK_DIR,
        env: claude.childEnv({ ...(env || {}) }),
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        detached: process.platform !== 'win32',
        shell: false,
      });
    } catch {
      fail('PLAMO_LOAD_FAILED');
      return;
    }
    spawns += 1;
    const p = { child, port, spawnedAt, attempt, ready: false, killed: false, closed: false, loadTimer: null, healthTimer: null };
    p.exited = new Promise((r) => { child.once('close', r); child.once('error', () => { if (!child.pid) r(); }); });
    cur = p;
    alive.add(p);
    if (track && child.pid) track.add(child);
    info(`event=plamo-spawn attempt=${attempt} spawns=${spawns}`);
    child.stdout.on('data', () => { /* 讀掉丟棄 */ });
    child.stderr.on('data', () => { /* 讀掉丟棄：llama-server 的 log 很多，不讀會塞住管線 */ });
    p.loadTimer = setTimeout(() => {
      if (p !== cur || p.ready) return;
      warn('event=plamo-load-timeout');
      killProc(p, 'load-timeout');
      fail('PLAMO_LOAD_FAILED');
    }, L.loadTimeoutMs);
    if (p.loadTimer.unref) p.loadTimer.unref();
    child.once('error', () => {
      if (child.pid) return;
      p.closed = true;
      alive.delete(p);
      clearTimeout(p.loadTimer);
      clearTimeout(p.healthTimer);
      if (p === cur) { cur = null; fail('PLAMO_LOAD_FAILED'); }
      drainPending();
    });
    child.once('close', (code) => {
      p.closed = true;
      clearTimeout(p.loadTimer);
      clearTimeout(p.healthTimer);
      alive.delete(p);
      if (track) track.delete(child);
      if (p === cur) {
        cur = null;
        if (!p.ready) {
          info(`event=plamo-exit code=${code} ready=false attempt=${attempt}`);
          if (attempt === 0 && !closed) { setState({ restarts: st.restarts + 1 }); spawnProc(1); return; }
          fail('PLAMO_LOAD_FAILED');
        } else {
          warn(`event=plamo-crashed code=${code}`);
          abortInflight();
          fail('PLAMO_CRASHED');
        }
      }
      drainPending();
    });
    pollHealth(p);
  }

  // 舊行程都結束了、又有人要啟動 → 現在啟動
  function drainPending() {
    if (!pendingStart || closed || alive.size > 0 || cur || starting !== null) return;
    pendingStart = false;
    spawnProc(0);
  }

  // 需要 PLaMo 時呼叫：stopped → 啟動；error → 只有 userInitiated（會話開始）才重試；loading／ready → 不動。
  // 舊行程還在結束中（或被停掉的那次還在等埠）→ 記下來，等它收完才啟動（不讓兩個模型同時佔顯示卡記憶體）
  function ensureStarted({ userInitiated = false } = {}) {
    if (closed) return getStatus();
    if (cur) return getStatus();
    if (starting !== null && starting === gen) return getStatus(); // 正在等埠的那次仍有效
    if (st.state === 'error' && !userInitiated) return getStatus();
    if (alive.size > 0 || starting !== null) {
      pendingStart = true;
      setState({ state: 'loading', errorCode: null, loadMs: null });
      return getStatus();
    }
    spawnProc(0);
    return getStatus();
  }

  // 停掉（釋放、停用、關機）。在途的請求取消；state 回 stopped
  function stop(why = 'release') {
    gen += 1;
    pendingStart = false;
    abortInflight();
    const p = cur;
    if (p) killProc(p, why);
    if (p || st.state !== 'stopped') info(`event=plamo-stop reason=${why}`);
    setState({ state: 'stopped', errorCode: null, loadMs: null });
  }

  // 換會話／停止：清掉上下文、取消在途請求（不停行程）
  function reset() {
    recent = [];
    abortInflight();
  }

  async function complete(p, prompt) {
    const abort = new AbortController();
    const mine = { abort };
    inflight = mine;
    const started = Date.now();
    try {
      const r = await requestJson({
        port: p.port, method: 'POST', pathname: '/completion', timeoutMs: L.requestTimeoutMs, signal: abort.signal,
        body: { prompt, temperature: 0, n_predict: L.nPredict, stop: STOP, cache_prompt: true },
      });
      const ms = Date.now() - started;
      if (r.status !== 200 || !isPlainObject(r.json)) return { ok: false, code: 'PLAMO_HTTP_ERROR', ms };
      let dst = typeof r.json.content === 'string' ? r.json.content : '';
      for (const s of STOP) { const i = dst.indexOf(s); if (i >= 0) dst = dst.slice(0, i); }
      dst = dst.trim();
      if (r.json.stop_type === 'limit') return { ok: false, code: 'PLAMO_TRUNCATED', ms };
      if (!dst) return { ok: false, code: 'PLAMO_EMPTY', ms };
      return { ok: true, dst, ms };
    } catch (err) {
      const ms = Date.now() - started;
      if (err && err.code === 'TIMEOUT') return { ok: false, code: 'PLAMO_TIMEOUT', ms };
      if (err && err.code === 'ABORTED') return { ok: false, code: 'CANCELLED', ms };
      return { ok: false, code: 'PLAMO_HTTP_ERROR', ms };
    } finally {
      if (inflight === mine) inflight = null;
    }
  }

  // 上下文：最近 contextSize 句，合計字數超過 maxContextChars 就從最舊的丟
  function contextNow() {
    const h = recent.slice(-L.contextSize);
    while (h.length && h.reduce((n, x) => n + x.src.length + x.dst.length, 0) > L.maxContextChars) h.shift();
    return h;
  }

  async function runOne({ text, targetLang, srcLang, isValid }) {
    if (closed) throw new PlamoError('SHUTTING_DOWN');
    if (typeof isValid === 'function' && !isValid()) throw new PlamoError('CANCELLED');
    const src = String(text || '').trim().slice(0, L.maxSrcChars);
    if (isFillerOnly(src)) return { dst: '', skip: true, reason: 'noise', ms: 0, retried: false };
    // 目標繁中（zh-TW）且 Whisper 判為 zh：照送（簡體轉繁體；原文已是繁體時譯文相同，腳本的近似重複判斷合成一行）
    if (sameLanguage(srcLang, targetLang) && !(targetLang === 'zh-TW' && String(srcLang).toLowerCase() === 'zh')) {
      return { dst: '', skip: true, reason: 'target-lang', ms: 0, retried: false };
    }
    const lang = PLAMO_TARGETS[targetLang];
    if (!lang) throw new PlamoError('PLAMO_LANG_UNSUPPORTED');
    const p = cur;
    if (!p || !p.ready || st.state !== 'ready') {
      const e = new PlamoError(st.state === 'error' && st.errorCode === 'PLAMO_CRASHED' ? 'PLAMO_CRASHED' : 'PLAMO_NOT_READY');
      e.ms = 0;
      throw e;
    }
    const cfg = getConfig();
    const glossary = matchGlossary(src, { targetLang, user: cfg.live && cfg.live.plamoGlossary, max: L.maxGlossaryHits });
    const history = contextNow();
    let r = await complete(p, buildPlamoPrompt({ text: src, lang, history, glossary }));
    let retried = false;
    let ms = r.ms;
    const crashed = () => p.closed || p.killed || p !== cur;
    // 連線被切斷（HTTP 錯）多半是行程掛了，close 事件可能晚一點才到：等一下再判斷要不要重試
    const gone = async () => crashed() || (await Promise.race([p.exited.then(() => true), new Promise((res) => { const tm = setTimeout(() => res(false), 300); if (tm.unref) tm.unref(); })]));
    if (!r.ok && r.code === 'PLAMO_HTTP_ERROR' && await gone()) {
      const e = new PlamoError(p.killed && st.errorCode !== 'PLAMO_CRASHED' ? 'CANCELLED' : 'PLAMO_CRASHED');
      e.ms = ms;
      throw e;
    }
    if (!r.ok && r.code !== 'CANCELLED' && !crashed()) {
      // 空白、截斷、逾時、HTTP 錯 → 不帶上下文重試一次（修訂 3）
      if (typeof isValid === 'function' && !isValid()) throw new PlamoError('CANCELLED');
      retried = true;
      info(`event=plamo-retry first=${r.code} withContext=${history.length > 0}`);
      r = await complete(p, buildPlamoPrompt({ text: src, lang, history: [], glossary }));
      ms += r.ms;
    }
    if (!r.ok) {
      const code = r.code === 'CANCELLED' && crashed() && st.errorCode === 'PLAMO_CRASHED' ? 'PLAMO_CRASHED' : r.code;
      const e = new PlamoError(code);
      e.ms = ms;
      e.retried = retried;
      throw e;
    }
    recent.push({ src, dst: r.dst });
    if (recent.length > L.contextSize) recent = recent.slice(-L.contextSize);
    return { dst: r.dst, skip: false, ms, retried, glossaryHits: glossary.length };
  }

  // 翻一句。成功 → { dst, skip, reason?, ms, retried }；失敗 → 丟 PlamoError（code 見 ERROR_MESSAGES；err.ms 是耗時）
  function translate(job) {
    const run = () => runOne(job);
    const p = chain.then(run, run);
    chain = p.then(() => undefined, () => undefined);
    return p;
  }

  async function close(waitMs = L.closeWaitMs) {
    if (closed) return;
    closed = true;
    recent = [];
    stop('shutdown');
    for (const p of alive) if (p.child && !p.killed) killProc(p, 'shutdown');
    const end = Date.now() + waitMs;
    while ([...alive].some((p) => p.child) && Date.now() < end) await new Promise((r) => setTimeout(r, 25));
  }

  return {
    events, getStatus, ensureStarted, stop, reset, translate, close,
    availability: (cfg) => availability(cfg),
    stats: () => ({ spawns, alive: alive.size }),
    _alive: () => [...alive].filter((p) => p.child).length,
    _port: () => (cur ? cur.port : null),
    _pid: () => (cur && cur.child ? cur.child.pid : null),
  };
}

module.exports = {
  MODEL_FILE,
  PLAMO_TARGETS,
  STOP,
  BUILTIN_GLOSSARY,
  FILLERS,
  DEFAULT_LIMITS,
  PlamoError,
  plamoRoot,
  resolvePlamoPaths,
  plamoAvailability,
  defaultServerCommand,
  buildPlamoPrompt,
  isFillerOnly,
  matchGlossary,
  createPlamoManager,
};
