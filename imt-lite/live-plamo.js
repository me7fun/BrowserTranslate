'use strict';
// 直播字幕「快速模式」：本機 PLaMo 3 Translate（2B 或 8B，plamo.size；llama.cpp 的 llama-server 子行程）逐句翻譯。
//
// 生命週期（plans/imt-lite-live-fast.md 修訂 2、6）：
// - 用到才啟動：只有 ensureStarted()（live.js 在快速模式的會話開始、或 standby 時收到音訊才呼叫）才 spawn；伺服器啟動時不動。
// - 執行檔與模型：config.json 的 live.plamoServerPath／plamoModelPath（只能手動改檔，不經 API）或固定預設
//   %LOCALAPPDATA%\imt-lite\plamo\llama\llama-server.exe、...\plamo\models\<plamo.size 對應的檔名（PLAMO_MODEL_FILES）>；
//   任一不存在 → error PLAMO_MISSING（不下載、不找別處）。設定頁與會話啟動共用 plamoAvailability() 這個檢查（另回各大小在不在）。
// - 每個行程記下啟動時的模型路徑（modelPath()）：plamo-host.js 據此在常駐中改大小時重載；lane 可釘住模型（openLane 的 model），
//   服務它的行程不是那個模型就不推論（PLAMO_NOT_READY）——請求的快取鍵依開始時的設定算，不能讓另一個模型的譯文寫進去。
// - 只綁 127.0.0.1 的隨機空埠（先向系統要一個空埠再交給 llama-server）；不經 shell；stdout／stderr 讀掉丟棄（不進 log）。
// - 就緒：輪詢 GET /health 到 200；loadTimeoutMs 內沒就緒 → 殺掉、error PLAMO_LOAD_FAILED。還沒就緒就結束 → 換一個埠再試一次，
//   再失敗 → PLAMO_LOAD_FAILED。就緒後意外結束 → error PLAMO_CRASHED（在途那句以 PLAMO_CRASHED 失敗）。
// - error 不自動重啟；下一個會話開始（userInitiated）才重試。
// - 停止與重新啟動序列化：stop() 殺樹（Windows 沒有可用的優雅結束訊號）後，舊行程確認結束（close）前不 spawn 新的，
//   期間的 ensureStarted() 只記下「要啟動」、狀態回 loading，舊行程一結束就啟動。
// - 釋放時機不在這裡決定：live.js 依「目前使用它的會話」倒數 live.releaseAfterSec 後呼叫 stop('release')。
//
// 共用推論層（plans/imt-lite-plamo-all.md 修訂 3、4）：所有功能共用這一個行程，一次只跑一個 /completion。
// - openLane({ caller, priority, urgent, signal, deadline })：一個請求一個 lane；lane.infer() 翻一段（呼叫端自帶 history，這裡不記）。
//   每次 /completion 是一個 attempt，依（優先權：直播 > 反白／輸入框 > 影片字幕 > 網頁、urgent、排入順序）挑；重試是新的 attempt
//  （新的高優先句子可以排在低優先的重試前面）；有低優先在等時連續選 starveEvery 次高優先就先處理一個低優先（防餓死）。
// - signal 中止（斷線、號碼牌取消、整個請求的期限）→ 那個 lane 排隊中的 attempt 丟掉、在途的中止；deadline 限制每次 attempt 的期限。
// - 直播以外同時最多 maxLanes 個 lane（超過 QUEUE_FULL）。網頁、反白、輸入框、影片字幕的接法在 plamo-translate.js。
//
// 直播字幕的翻譯（修訂 3、5、7）：
// - 一次一句（translate() 串成一條鏈，走最高優先的 lane），temperature 0、n_predict 上限、每句期限 requestTimeoutMs（逾時取消請求）。
// - 提示照 PLaMo 模型卡的官方格式（與 llama-server 內建聊天範本 /apply-template 的組法逐字相同，已在實驗中比對）：
//   dataset translation → 最近幾句 input／output（上下文）→ glossary（只放原文裡出現的詞條）→ 這句 input → output lang=目標。
// - 帶上下文的結果空白、停在長度上限（截斷）、逾時或 HTTP 錯 → 不帶上下文重試一次；再失敗丟 PlamoError（live.js 讓這句顯示原文）。
// - 譯文檢查（plans/imt-lite-plamo-quality.md；plamo-check.js 的 checkTranslation，所有呼叫端共用，在 inferOn 裡做）：殘留原文語言、
//   照抄、亂碼、短迴圈重複 → PLAMO_INVALID；第一次有帶上下文才不帶上下文重試一次，仍壞就丟錯。判壞的句子不進上下文（只有成功才推進）。
//   log：event=plamo-invalid reason=<代碼> caller withContext stage（first｜retry）；拉丁字母照抄只記 event=plamo-check watch=copy-latin。
// - 前置過濾（取代 Claude 的 skip）：整句只由語氣詞組成 → skip noise；Whisper 偵測的原文語言與目標語言相同 → skip target-lang
//   （例外：目標 zh-TW、原文 zh 照送，讓簡體轉繁體）。
//   不用字數規則，不靠字形判斷語言。
// - 原文、上下文、詞條裡的「<|」一律拆開，不讓內容變成 PLaMo 的控制標記。
// - 上下文挑選（plans/imt-lite-plamo-quality.md 第 3 樣）：最近 contextSize 句裡，拿掉譯文＝原文的那一對（照抄的會教模型照抄）與和
//   這句近似重複的舊句（模型會把舊譯文當範本照抄），不往更舊的補；暫定翻譯讀的上下文同一套。
// - reset()（換會話／停止）清掉直播的上下文、只取消直播字幕的請求（其他功能的不受影響）；行程照留（常駐與釋放由 plamo-host.js 決定）。
// - 暫定字幕（plans/imt-lite-live-interim.md 包 3）：translateInterim() 翻還沒講完的那句。同是直播的優先權，但定稿的 lane 是
//   urgent、暫定的不是——兩個都在排隊時定稿先送（PRIORITY 數值不變）。不進 chain（不等也不擋定稿）、不重試、不寫進上下文
//  （讀上下文與詞彙表）、期限與輸出上限較小；呼叫端的 signal 或 reset() 一中止就取消（排隊中的丟掉、在途的中止）。
// - 暫定沿用（plans/imt-lite-plamo-quality.md 第 2 樣）：定稿的原文和最後一次翻成功的暫定逐字相同，而且目標語言、上下文版本
//  （暫定取上下文那一刻的快照，修訂 1 R1）、詞彙表命中、模型都相同 → 直接用暫定的譯文（回 reused:true、ms 0），照常推進上下文。
//   temperature 0，同一個提示的合格譯文品質等價；用定稿的 srcLang 再檢查一次，不過就照常推論。在途的暫定被定稿取消時沒有結果可沿用。
// - error 不在這裡自動重啟：崩潰後的有界自動重啟（最多 3 次）在 plamo-host.js。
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
const { FILLERS, isFillerOnly, checkTranslation, pickContext } = require('./plamo-check');

const MODEL_FILE = 'plamo-3-translate-2b-Q4_K_M.gguf';
// 模型大小（config.js 的 PLAMO_SIZES、plamo.size）→ %LOCALAPPDATA%\imt-lite\plamo\models\ 裡的固定檔名。2b 是預設
const PLAMO_MODEL_FILES = Object.freeze({ '2b': MODEL_FILE, '8b': 'plamo-3-translate-8b-Q4_K_M.gguf' });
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

// 語氣詞清單與 isFillerOnly 搬到 plamo-check.js（譯文檢查的照抄規則也要用）；這裡原樣再匯出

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
  // 共用推論層（plans/imt-lite-plamo-all.md 修訂 3）：直播以外的請求（lane）同時最多這麼多個，超過回 QUEUE_FULL；
  // 高優先連續被選 starveEvery 次、而低優先有在等 → 下一次先處理等最久的低優先（防餓死）
  maxLanes: 64,
  starveEvery: 4,
});

// 呼叫端的優先權（數字小＝先處理）：直播 > 反白／輸入框 > 影片字幕 > 網頁翻譯
const PRIORITY = Object.freeze({ live: 0, selection: 1, input: 1, subtitles: 2, webpage: 3 });
// 暫定翻譯（translateInterim）：很快就會被下一版暫定或定稿取代，等太久、寫太長都沒有意義
const INTERIM_TIMEOUT_MS = 2000;   // 每次的期限上限（再取 requestTimeoutMs 的較小者）
const INTERIM_N_PREDICT = 128;     // 輸出 token 上限（再取 nPredict 的較小者）：暫定是還沒講完的一句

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
  PLAMO_SWITCHING: '本機翻譯模型正在切換大小',
  SHUTTING_DOWN: '伺服器正在關閉',
  QUEUE_FULL: '本機翻譯排隊中的請求太多了',
  TIMEOUT: '本機翻譯整個請求超過時限',
  PLAMO_INVALID: '本機翻譯沒有翻成目標語言',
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
    modelPath: custom('plamoModelPath') || p.join(root, 'models', PLAMO_MODEL_FILES[plamoSizeOf(cfg)]),
  };
}

// plamo.size（不在 PLAMO_MODEL_FILES 裡或沒有 plamo 區塊 → '2b'）
function plamoSizeOf(cfg) {
  const s = cfg && cfg.plamo && typeof cfg.plamo.size === 'string' ? cfg.plamo.size : '';
  return Object.prototype.hasOwnProperty.call(PLAMO_MODEL_FILES, s) ? s : '2b';
}

// 快取指紋用的模型標記（實際載入的那個檔）：官方預設 2B 路徑 → null（舊快取鍵不變）；官方資料夾的其他大小 → 檔名（小寫）；
// 手動覆寫成別的檔 → 'path:' ＋正規化後的完整路徑（Windows 不分大小寫），自訂檔就算和官方同名也不共用快取
function plamoModelTag(cfg, opts = {}) {
  const platform = opts.platform || process.platform;
  const p = platform === 'win32' ? path.win32 : path.posix;
  const norm = (f) => { const r = p.normalize(p.resolve(f)); return platform === 'win32' ? r.toLowerCase() : r; };
  const mp = norm(resolvePlamoPaths(cfg, opts).modelPath);
  const models = p.join(plamoRoot(opts), 'models');
  for (const file of Object.values(PLAMO_MODEL_FILES)) {
    if (mp === norm(p.join(models, file))) return file === MODEL_FILE ? null : file.toLowerCase();
  }
  return `path:${mp}`;
}

const isFile = (f) => { try { return fs.statSync(f).isFile(); } catch { return false; } };

// 設定頁（/api/status）與會話啟動共用的同一個檢查。modelFound 看所選大小（或手動覆寫）的模型檔；
// sizes：預設資料夾裡各大小的模型檔在不在（設定頁的大小下拉不列缺檔的）
function plamoAvailability(cfg, opts = {}) {
  const { serverPath, modelPath } = resolvePlamoPaths(cfg, opts);
  const p = (opts.platform || process.platform) === 'win32' ? path.win32 : path.posix;
  const models = p.join(plamoRoot(opts), 'models');
  const sizes = {};
  for (const [size, file] of Object.entries(PLAMO_MODEL_FILES)) sizes[size] = isFile(p.join(models, file));
  return { serverPath, modelPath, serverFound: isFile(serverPath), modelFound: isFile(modelPath), sizes };
}

// 同時翻幾段（plamo.parallel＝llama-server 的格數 -np）：1 到 PLAMO_MAX_PARALLEL 的整數；沒有這一欄或不合法 → 1
const PLAMO_MAX_PARALLEL = 4;
const SLOT_CTX = 4096; // 每一格的 context（-c 給的是所有格合計）
function plamoParallelOf(cfg) {
  const n = cfg && cfg.plamo ? cfg.plamo.parallel : undefined;
  return Number.isInteger(n) && n >= 1 && n <= PLAMO_MAX_PARALLEL ? n : 1;
}

// opts.np：這次強制用幾格（載入失敗後退回 1 格重試時給 1）；沒給就照設定。回傳的 np＝命令列實際帶的格數，
// 管理器用它當排程容量的上限（沒帶 np 的自訂命令＝1 格）
function defaultServerCommand(cfg, port, opts = {}) {
  const { serverPath, modelPath } = resolvePlamoPaths(cfg);
  const np = Number.isInteger(opts.np) && opts.np >= 1 && opts.np <= PLAMO_MAX_PARALLEL ? opts.np : plamoParallelOf(cfg);
  return {
    command: serverPath,
    args: ['-m', modelPath, '-ngl', '99', '-c', String(SLOT_CTX * np), '-np', String(np), '--host', '127.0.0.1', '--port', String(port), '--no-webui'],
    checkExists: [serverPath, modelPath],
    np,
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
// builtin：要不要套內建詞彙表（直播用語）。直播字幕套（預設）；網頁、反白、輸入框、影片字幕傳 false，只套使用者詞彙表
function matchGlossary(text, { targetLang, user = [], max = DEFAULT_LIMITS.maxGlossaryHits, builtin = true } = {}) {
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
  for (const b of builtin ? BUILTIN_GLOSSARY : []) {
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

// /completion 的請求內容（推論參數只在這裡定；管理器與開發用的 tools/plamo-check-eval.js 共用）
const completionBody = (prompt, nPredict) => ({ prompt, temperature: 0, n_predict: nPredict, stop: STOP, cache_prompt: true });

// /completion 的回應 { status, json } → { ok:true, dst }（截掉停止字串、去頭尾空白）或 { ok:false, code }（HTTP 錯、截斷、空白）
function parseCompletion(r) {
  if (!r || r.status !== 200 || !isPlainObject(r.json)) return { ok: false, code: 'PLAMO_HTTP_ERROR' };
  let dst = typeof r.json.content === 'string' ? r.json.content : '';
  for (const s of STOP) { const i = dst.indexOf(s); if (i >= 0) dst = dst.slice(0, i); }
  dst = dst.trim();
  if (r.json.stop_type === 'limit') return { ok: false, code: 'PLAMO_TRUNCATED' };
  if (!dst) return { ok: false, code: 'PLAMO_EMPTY' };
  return { ok: true, dst };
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
//   serverCommand(cfg, port, { np? }) → { command, args, checkExists: [檔案…], np? }（只供測試換成假 llama-server；
//     np＝命令列帶的格數，沒回就是 1 格、不查 /props）、
//   availability(cfg)（只供測試）、limits（只供測試覆寫）、
//   childMarker()（instance.js 的實例 marker；有給這個選項時命令列多帶 --alias <marker>，回空值＝實例檔沒寫成 → 不啟動）、
//   maintenance()（components.js 的維護鎖：回 true＝正在安裝或移除 llama-server／PLaMo 模型 → 不啟動，error COMPONENT_MAINTENANCE；
//     含崩潰後的自動重啟。沒給這個選項＝和以前一樣）
function createPlamoManager({
  getConfig, log = defaultLog, env, track, killTree = claude.killTree,
  serverCommand = defaultServerCommand, availability = plamoAvailability, limits = {}, childMarker, maintenance,
} = {}) {
  const L = { ...DEFAULT_LIMITS, ...limits };
  const events = new EventEmitter();
  events.setMaxListeners(50);
  let st = { state: 'stopped', errorCode: null, loadMs: null, restarts: 0 };
  let cur = null;            // 目前的行程紀錄（loading 或 ready）
  const alive = new Set();   // 還沒結束的行程（含正在被停掉的）
  let pendingStart = false;  // 舊行程還在結束中時收到的啟動要求
  let pendingAttempt = 0;    // 那次啟動算第幾次（1＝載入逾時後退回 1 格的那次重試；stop() 歸零）
  let gen = 0;               // stop() 遞增：等埠期間被停掉的啟動作廢
  let starting = null;       // 正在等空埠的那次啟動屬於哪一代（gen）；沒有就是 null
  let startingModel = null;  // 正在等空埠的那次要載入的模型路徑
  let startingWant = null;   // 正在等空埠的那次，設定要的格數（plamo.parallel）
  let recent = [];           // 直播字幕自己的上下文（只有 translate() 用；其他呼叫端自帶 history）
  let ctxGen = 0;            // recent 的版本：每次變動（推進、reset 清空、close）加一（暫定沿用用它判斷上下文有沒有變）
  let lastInterim = null;    // 最後一次翻成功的暫定：{ src, lang, ctxGen, glossaryKey, modelPath, dst }（ctxGen 等是取上下文那一刻的快照）
  let chain = Promise.resolve();
  // 正在跑的 /completion：每筆 { abort: AbortController, lane }。同時最多 capacity() 筆（＝目前行程的格數；1 格時和以前一次一筆相同）
  const inflight = new Set();
  let liveHeld = false;      // 直播會話開著（plamo-host.js 在 hold('live')／release('live') 時通知）：格數 ≥2 時留一格給直播
  let closed = false;
  let spawns = 0;
  // 共用推論層：lane＝一個請求（直播的一句、反白一段、網頁一批…）；每次 /completion 是 lane 的一個 attempt，
  // 排進 waiting，依（優先權、urgent、排入順序）挑；重試是新的 attempt（新的高優先句子可以排在它前面）
  const lanes = new Set();
  const waiting = [];        // { lane, seq, prompt, nPredict, timeoutMs, resolve }
  let attemptSeq = 0;
  let laneSeq = 0;
  let streak = 0;            // 有低優先在等、卻連續選了高優先的次數
  let liveCtl = new AbortController(); // 直播字幕的取消（reset() 換新的；只取消直播的 attempt）

  const info = (msg) => log.info(`[imt-lite] ${ts()} 直播字幕 task=live ${msg}`);
  const warn = (msg) => log.warn(`[imt-lite] ${ts()} 直播字幕 task=live ${msg}`);

  // noInstance：這次沒有實例而不啟動（直播字幕快速模式據此顯示專屬提示）；之後任何狀態／錯誤碼的變更都清掉，平時沒有這個鍵
  function setState(patch) {
    const before = JSON.stringify(st);
    st = { ...st, ...patch };
    if (patch.noInstance !== true && ('state' in patch || 'errorCode' in patch)) delete st.noInstance;
    if (JSON.stringify(st) !== before) events.emit('state', getStatus());
  }
  function getStatus() { return { ...st }; }

  function abortInflight() {
    for (const x of [...inflight]) { try { x.abort.abort(); } catch { /* ignore */ } }
  }

  // 排程容量：已就緒行程的有效格數（p.cap：/props 檢查過才等於命令列的格數，否則 1）；沒有就緒的行程 → 1
  const capacity = () => (cur && cur.ready && Number.isInteger(cur.cap) && cur.cap >= 1 ? cur.cap : 1);
  // 直播以外的請求現在還能再跑幾筆：直播會話開著且格數 ≥2 時留一格給直播
  function nonLiveRoom() {
    const cap = capacity();
    let busy = 0;
    for (const x of inflight) if (x.lane.caller !== 'live') busy += 1;
    return cap - (liveHeld && cap >= 2 ? 1 : 0) - busy;
  }

  function killProc(p, why) {
    if (p.killed) return;
    p.killed = true;
    p.killWhy = why; // 'model-switch' 中止的推論回 PLAMO_SWITCHING（見 inferOn）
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

  function markReady(p) {
    p.ready = true;
    clearTimeout(p.loadTimer);
    const loadMs = Date.now() - p.spawnedAt;
    info(`event=plamo-ready loadMs=${loadMs} np=${p.np} capacity=${p.cap}`);
    setState({ state: 'ready', errorCode: null, loadMs });
  }

  // 啟動後檢查一次（只有多格時）：/props 回報的格數要等於命令列的格數、每格 context 不小於 SLOT_CTX 才用多格；
  // 讀不到、格數不對、每格太小 → 記警告、容量當 1（一次送一筆，和以前相同；換了不支援多格的 llama-server 版本時不會同時塞進去）。
  // 讀不到（不是 200、連不上）會再讀一次才認定：容量定了就跟著這個行程到結束，一次暫時的失敗不該讓它整段只用 1 格；
  // 讀到了但格數／每格大小不合格的不重讀（再讀也一樣）
  function checkProps(p, tries = 0) {
    const done = (cap, why) => {
      if (p !== cur || p.killed || p.ready) return;
      p.cap = cap;
      if (why) warn(`event=plamo-props-mismatch np=${p.np} ${why} capacity=1`);
      markReady(p);
    };
    const unreadable = (why) => {
      if (p !== cur || p.killed || p.ready) return;
      if (tries >= 1) { done(1, why); return; }
      p.healthTimer = setTimeout(() => checkProps(p, tries + 1), L.healthIntervalMs);
    };
    requestJson({ port: p.port, method: 'GET', pathname: '/props', timeoutMs: L.healthRequestMs }).then(
      (r) => {
        const j = r.status === 200 && isPlainObject(r.json) ? r.json : null;
        const slots = j ? j.total_slots : undefined;
        const ctx = j && isPlainObject(j.default_generation_settings) ? j.default_generation_settings.n_ctx : undefined;
        if (!j) unreadable(`status=${r.status}`);
        else if (slots !== p.np || !Number.isFinite(ctx) || ctx < SLOT_CTX) done(1, `slots=${slots} ctx=${ctx}`);
        else done(p.np, '');
      },
      () => unreadable('status=unreachable'),
    );
  }

  function pollHealth(p) {
    if (p !== cur || p.killed || p.ready) return;
    requestJson({ port: p.port, method: 'GET', pathname: '/health', timeoutMs: L.healthRequestMs }).then(
      (r) => {
        if (p !== cur || p.killed || p.ready) return;
        if (r.status === 200) {
          // 多格：先確認 llama-server 真的照要的格數、每格 context 開好了，再開放（確認前不算就緒，沒有「先當 n 格再降」的空窗）
          if (p.np > 1) checkProps(p); else markReady(p);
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

  const locked = () => typeof maintenance === 'function' && maintenance() === true;
  async function spawnProc(attempt = 0) {
    if (closed) return;
    if (locked()) { warn('event=plamo-maintenance'); fail('COMPONENT_MAINTENANCE'); return; }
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
    // 這個行程載入的模型（和下面 serverCommand 用同一份 cfg 算）
    const modelPath = typeof avail.modelPath === 'string' && avail.modelPath ? avail.modelPath : null;
    startingModel = modelPath;
    // 設定要的格數（常駐中改了它 → plamo-host.js 的 sync 會先停再載入）。第一次載入失敗後的那次重試退回 1 格：
    // 多格多佔顯示卡記憶體，記憶體不夠時至少還能用（狀態會顯示實際格數）
    const want = plamoParallelOf(cfg);
    startingWant = want;
    const cmdOpts = attempt > 0 && want > 1 ? { np: 1 } : {};
    let port;
    try { port = await freePort(); } catch { port = 0; }
    starting = null;
    if (closed || myGen !== gen) { drainPending(); return; } // 等埠期間被停掉：作廢（之後又被要求啟動的話 drainPending 會接手）
    if (!port) { fail('PLAMO_LOAD_FAILED'); return; }
    let cmd;
    try { cmd = serverCommand(cfg, port, cmdOpts); } catch { cmd = null; }
    if (!cmd || typeof cmd.command !== 'string' || !cmd.command
      || (Array.isArray(cmd.checkExists) && cmd.checkExists.some((f) => !isFile(f)))) {
      fail('PLAMO_MISSING');
      return;
    }
    if (childMarker) {
      // 實例 marker：清理殘留時靠它認出這個 llama-server（--alias 只改回應 JSON 的 model 欄位，本模組不讀）
      const marker = childMarker();
      // 錯誤碼照舊（非直播功能與舊腳本都靠它）；另帶 noInstance 給直播字幕
      if (!marker) { warn('event=plamo-no-instance'); setState({ state: 'error', errorCode: 'PLAMO_LOAD_FAILED', loadMs: null, noInstance: true }); return; }
      cmd = { ...cmd, args: [...(cmd.args || []), '--alias', marker] };
    }
    // 等空埠期間可能剛好上了維護鎖：spawn 前再問一次（和 spawn 之間沒有 await）
    if (locked()) { warn('event=plamo-maintenance'); fail('COMPONENT_MAINTENANCE'); return; }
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
    // np＝命令列帶的格數（命令沒回 np → 1）；cap＝排程實際用的容量（多格要等 /props 檢查過才升上去）；want＝設定要的格數
    const np = Number.isInteger(cmd.np) && cmd.np >= 1 && cmd.np <= PLAMO_MAX_PARALLEL ? cmd.np : 1;
    const p = { child, port, spawnedAt, attempt, modelPath, want, np, cap: 1, ready: false, killed: false, closed: false, loadTimer: null, healthTimer: null };
    p.exited = new Promise((r) => { child.once('close', r); child.once('error', () => { if (!child.pid) r(); }); });
    cur = p;
    alive.add(p);
    if (track && child.pid) track.add(child);
    info(`event=plamo-spawn attempt=${attempt} spawns=${spawns} np=${np} want=${want}`);
    child.stdout.on('data', () => { /* 讀掉丟棄 */ });
    child.stderr.on('data', () => { /* 讀掉丟棄：llama-server 的 log 很多，不讀會塞住管線 */ });
    p.loadTimer = setTimeout(() => {
      if (p !== cur || p.ready) return;
      warn(`event=plamo-load-timeout attempt=${attempt} np=${p.np}`);
      // 多格的第一次載入卡住沒結束（顯示卡記憶體不夠時常見的樣子之一）：和「還沒就緒就結束」同樣退回 1 格再試一次。
      // 要等這個行程確認結束才啟動下一個（見下面 close 事件的 retryGen；期間被 stop() 就作廢）。本來就 1 格的照舊直接失敗
      const retry = attempt === 0 && p.np > 1 && !closed;
      killProc(p, 'load-timeout');
      if (retry) { p.retryGen = gen; setState({ restarts: st.restarts + 1 }); return; }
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
      } else if (p.retryGen === gen && !closed) {
        // 載入逾時被停掉的多格行程確認結束了、期間沒有被 stop()：排一次「退回 1 格」的啟動（期間收到的啟動要求由這一次一併滿足）
        pendingStart = true;
        pendingAttempt = 1;
      }
      drainPending();
    });
    pollHealth(p);
  }

  // 舊行程都結束了、又有人要啟動 → 現在啟動
  function drainPending() {
    if (!pendingStart || closed || alive.size > 0 || cur || starting !== null) return;
    pendingStart = false;
    const attempt = pendingAttempt;
    pendingAttempt = 0;
    spawnProc(attempt);
  }

  // 需要 PLaMo 時呼叫：stopped → 啟動；error → 只有 userInitiated（會話開始）才重試；loading／ready → 不動。
  // 舊行程還在結束中（或被停掉的那次還在等埠）→ 記下來，等它收完才啟動（不讓兩個模型同時佔顯示卡記憶體）
  function ensureStarted({ userInitiated = false } = {}) {
    if (closed) return getStatus();
    if (cur) return getStatus();
    if (starting !== null && starting === gen) return getStatus(); // 正在等埠的那次仍有效
    // 維護鎖擋下的 error 不算失敗：鎖放開後任何一次 ensureStarted 都可以重來（還鎖著的話 spawnProc 會再擋）
    if (st.state === 'error' && !userInitiated && st.errorCode !== 'COMPONENT_MAINTENANCE') return getStatus();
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
    pendingAttempt = 0;
    abortInflight();
    const p = cur;
    if (p) killProc(p, why);
    if (p || st.state !== 'stopped') info(`event=plamo-stop reason=${why}`);
    setState({ state: 'stopped', errorCode: null, loadMs: null });
  }

  // 換會話／停止：清掉直播的上下文、只取消直播字幕的請求（排隊中與在途；其他功能的請求不受影響；不停行程）
  function reset() {
    recent = [];
    ctxGen += 1;
    lastInterim = null;
    const old = liveCtl;
    liveCtl = new AbortController();
    old.abort('CANCELLED');
  }

  // 一次 /completion（timeoutMs 是這一次的期限；signal 是取消）
  async function complete(p, prompt, nPredict, timeoutMs, signal) {
    const started = Date.now();
    try {
      const r = await requestJson({ port: p.port, method: 'POST', pathname: '/completion', timeoutMs, signal, body: completionBody(prompt, nPredict) });
      return { ...parseCompletion(r), ms: Date.now() - started };
    } catch (err) {
      const ms = Date.now() - started;
      if (err && err.code === 'TIMEOUT') return { ok: false, code: 'PLAMO_TIMEOUT', ms };
      if (err && err.code === 'ABORTED') return { ok: false, code: 'CANCELLED', ms };
      return { ok: false, code: 'PLAMO_HTTP_ERROR', ms };
    }
  }

  // ---- 共用推論層：lane／attempt 排程 ----
  const abortCode = (signal) => (signal && signal.reason === 'TIMEOUT' ? 'TIMEOUT' : 'CANCELLED');
  // a 比 b 先：優先權數字小、urgent、先開的 lane（同優先權依請求先來後到，不輪流：同時好幾批網頁時先到的先做完，
  // 不會每批都做一半、一起撞上整個請求的期限）、同 lane 內先排入
  const before = (a, b) => (a.lane.priority !== b.lane.priority ? a.lane.priority < b.lane.priority
    : a.lane.urgent !== b.lane.urgent ? a.lane.urgent
      : a.lane.seq !== b.lane.seq ? a.lane.seq < b.lane.seq : a.seq < b.seq);

  // 挑下一個 attempt 的索引（沒有 → -1）。有低優先在等時，連續選了 starveEvery 次高優先 → 這次選等最久的低優先
  // 留給直播的那一格只有直播的請求能用：直播以外沒有名額時（nonLiveRoom() ≤ 0），只在直播的 attempt 裡挑，
  // 而且不動防餓死的計數（低優先不是被高優先擠掉，是在等名額）。有名額時和以前逐字相同
  function pick() {
    if (!waiting.length) return -1;
    if (nonLiveRoom() <= 0) {
      let live = -1;
      for (let i = 0; i < waiting.length; i++) {
        if (waiting[i].lane.caller === 'live' && (live === -1 || before(waiting[i], waiting[live]))) live = i;
      }
      return live;
    }
    let best = 0;
    for (let i = 1; i < waiting.length; i++) if (before(waiting[i], waiting[best])) best = i;
    const top = waiting[best].lane.priority;
    let lower = -1; // 等最久的低優先：最早開的 lane
    for (let i = 0; i < waiting.length; i++) {
      const w = waiting[i];
      if (w.lane.priority > top && (lower === -1 || w.lane.seq < waiting[lower].lane.seq
        || (w.lane.seq === waiting[lower].lane.seq && w.seq < waiting[lower].seq))) lower = i;
    }
    if (lower === -1) { streak = 0; return best; }
    if (streak >= L.starveEvery) { streak = 0; return lower; }
    streak += 1;
    return best;
  }

  // 把空格填滿。這一輪最多挑「進來時的空格數」筆：還沒送出就結束的 attempt（還沒就緒、已取消、期限已過）是同步跑完的，
  // 不設上限會在同一拍把等待列清光（1 格時就不再是「一次一筆、下一筆晚一拍再挑」）
  function pump() {
    if (closed) return;
    let free = capacity() - inflight.size;
    while (free > 0) {
      const i = pick();
      if (i < 0) return;
      free -= 1;
      runAttempt(waiting.splice(i, 1)[0]);
    }
  }

  async function runAttempt(item) {
    const { lane } = item;
    const mine = { abort: new AbortController(), lane };
    inflight.add(mine);
    let r;
    try {
      const p = cur;
      if (lane.signal && lane.signal.aborted) r = { ok: false, code: abortCode(lane.signal), ms: 0 };
      else if (!p || !p.ready || st.state !== 'ready') {
        r = { ok: false, code: st.state === 'error' && st.errorCode === 'PLAMO_CRASHED' ? 'PLAMO_CRASHED' : 'PLAMO_NOT_READY', ms: 0 };
      } else if (lane.model && p.modelPath && lane.model !== p.modelPath) {
        // 請求開始後模型大小換了：不用另一個模型翻（快取鍵是照開始時的模型算的）
        info(`event=plamo-model-mismatch caller=${lane.caller}`);
        r = { ok: false, code: 'PLAMO_NOT_READY', ms: 0 };
      } else {
        const left = lane.deadline ? lane.deadline - Date.now() : Infinity;
        if (left <= 0) r = { ok: false, code: 'TIMEOUT', ms: 0 };
        else {
          r = await complete(p, item.prompt, item.nPredict, Math.min(item.timeoutMs, left), mine.abort.signal);
          if (r.code === 'PLAMO_TIMEOUT' && left < item.timeoutMs) r.code = 'TIMEOUT'; // 整個請求的期限到了（不是這一次）
          if (r.code === 'CANCELLED' && lane.signal && lane.signal.aborted) r.code = abortCode(lane.signal);
          r.proc = p;
        }
      }
    } catch {
      r = { ok: false, code: 'PLAMO_HTTP_ERROR', ms: 0 };
    } finally {
      inflight.delete(mine);
    }
    item.resolve(r);
    // 下一個晚一拍再挑：剛結束的呼叫端（一段接一段送的網頁、字幕）先把它的下一段排進來（attempt() 會自己 pump），
    // 先到的請求才能接著做完，不會被後到的同優先權請求插進來
    setImmediate(pump);
  }

  // 排一次 /completion，回 Promise<{ ok, code?, dst?, ms, proc? }>（不會 reject）
  function attempt(lane, prompt, nPredict, timeoutMs) {
    return new Promise((resolve) => {
      if (closed) { resolve({ ok: false, code: 'SHUTTING_DOWN', ms: 0 }); return; }
      if (lane.signal && lane.signal.aborted) { resolve({ ok: false, code: abortCode(lane.signal), ms: 0 }); return; }
      attemptSeq += 1;
      waiting.push({ lane, seq: attemptSeq, prompt, nPredict, timeoutMs, resolve });
      pump();
    });
  }

  // lane 被取消（請求的 signal 中止或 close）：排隊中的 attempt 直接結束，它在途的那幾次中止（別的 lane 不動）
  function cancelLane(lane, code) {
    for (let i = waiting.length - 1; i >= 0; i--) {
      if (waiting[i].lane === lane) waiting.splice(i, 1)[0].resolve({ ok: false, code, ms: 0 });
    }
    for (const x of [...inflight]) if (x.lane === lane) { try { x.abort.abort(); } catch { /* ignore */ } }
  }

  // 直播會話開始／結束（plamo-host.js 通知）。結束時空出留給直播的那一格 → 補上等著的請求。
  // 補的動作排到這一拍之後、到時再看 liveHeld：換會話是同一拍先結束舊的再開新的（live.js 的 start），
  // 當場就補的話會把那一格讓給等著的網頁，新會話的第一句就得等它翻完
  function setLiveActive(on) {
    const next = on === true;
    if (next === liveHeld) return;
    liveHeld = next;
    if (!next) setImmediate(() => { if (!closed && !liveHeld) pump(); });
  }

  const RETRYABLE = new Set(['PLAMO_EMPTY', 'PLAMO_TRUNCATED', 'PLAMO_TIMEOUT', 'PLAMO_HTTP_ERROR', 'PLAMO_INVALID']);

  // 譯文檢查（plamo-check.js）：成功的 attempt 判壞 → 改成 PLAMO_INVALID（帶 reason）；log 只記理由代碼與呼叫端，不含原文、譯文。
  // 拉丁字母原文照抄只記 watch（不判壞）
  function judge(r, { lane, text, lang, srcLang, glossary, withContext, stage }) {
    if (!r.ok) return r;
    const c = checkTranslation({ src: text, dst: r.dst, lang, srcLang, glossary });
    if (c.ok) {
      if (c.watch) info(`event=plamo-check watch=${c.watch} caller=${lane.caller}`);
      return r;
    }
    info(`event=plamo-invalid reason=${c.reason}${c.detail ? ` detail=${c.detail}` : ''} caller=${lane.caller} withContext=${withContext} stage=${stage}`);
    return { ok: false, code: 'PLAMO_INVALID', reason: c.reason, ms: r.ms, proc: r.proc };
  }

  // 翻一段（已經是 PLaMo 的一次輸入大小；切句由呼叫端做）。帶上下文的結果空白、截斷、逾時、HTTP 錯 → 不帶上下文重試一次（新的 attempt）。
  // 譯文檢查判壞（PLAMO_INVALID）也重試，但只在第一次有帶上下文時（temperature 0，同一個提示再送一次多半同一個結果）；重試後再檢查一次。
  // srcLang：直播時 Whisper 判的原文語言（給檢查的殘留規則用；其他功能不傳）。
  // 成功 → { dst, ms, retried }；失敗 → 丟 PlamoError（code、ms、retried；PLAMO_INVALID 另帶 reason）。retry:false＝失敗不重試（暫定翻譯）
  async function inferOn(lane, { text, lang, history = [], glossary = [], nPredict = L.nPredict, attemptTimeoutMs = L.requestTimeoutMs, beforeRetry = null, retry = true, srcLang = null }) {
    const fail = (code, ms, retried, reason) => {
      const e = new PlamoError(closed ? 'SHUTTING_DOWN' : code);
      e.ms = ms;
      e.retried = retried;
      if (reason && e.code === 'PLAMO_INVALID') e.reason = reason;
      return e;
    };
    const withContext = history.length > 0;
    const jo = { lane, text, lang, srcLang, glossary, withContext };
    let r = await attempt(lane, buildPlamoPrompt({ text, lang, history, glossary }), nPredict, attemptTimeoutMs);
    r = judge(r, { ...jo, stage: 'first' });
    let retried = false;
    let ms = r.ms;
    const p = r.proc;
    const crashed = () => Boolean(p) && (p.closed || p.killed || p !== cur);
    // 連線被切斷（HTTP 錯）多半是行程掛了，close 事件可能晚一點才到：等一下再判斷要不要重試
    const gone = async () => crashed() || (await Promise.race([p.exited.then(() => true), new Promise((res) => { const tm = setTimeout(() => res(false), 300); if (tm.unref) tm.unref(); })]));
    // 切換模型大小停掉了服務這次推論的行程（不是呼叫端自己取消）→ PLAMO_SWITCHING：直播那句顯示原文（不當成取消吞掉），
    // 其他功能換成可重試的錯誤（plamo-translate.js）
    const switched = () => Boolean(p) && p.killWhy === 'model-switch' && !(lane.signal && lane.signal.aborted);
    if (!r.ok && r.code === 'PLAMO_HTTP_ERROR' && p && await gone()) {
      throw fail(switched() ? 'PLAMO_SWITCHING' : p.killed && st.errorCode !== 'PLAMO_CRASHED' ? 'CANCELLED' : 'PLAMO_CRASHED', ms, false);
    }
    if (!r.ok && r.code === 'CANCELLED' && switched()) throw fail('PLAMO_SWITCHING', ms, false);
    if (!r.ok && retry && RETRYABLE.has(r.code) && (r.code !== 'PLAMO_INVALID' || withContext) && !crashed()) {
      if (typeof beforeRetry === 'function' && !beforeRetry()) throw fail('CANCELLED', ms, false);
      retried = true;
      info(`event=plamo-retry first=${r.code} withContext=${withContext} caller=${lane.caller}`);
      r = await attempt(lane, buildPlamoPrompt({ text, lang, history: [], glossary }), nPredict, attemptTimeoutMs);
      r = judge(r, { ...jo, withContext: false, stage: 'retry' });
      ms += r.ms;
    }
    if (!r.ok) {
      const code = r.code === 'CANCELLED' && crashed() && st.errorCode === 'PLAMO_CRASHED' ? 'PLAMO_CRASHED' : r.code;
      throw fail(code, ms, retried, r.reason);
    }
    return { dst: r.dst, ms, retried };
  }

  // 開一個 lane（一個請求）。caller：live｜selection｜input｜subtitles｜webpage（決定預設優先權）；
  // signal 中止 → 排隊中的 attempt 丟掉、在途的中止（reason 'TIMEOUT' → 錯誤碼 TIMEOUT，其他 → CANCELLED）；
  // deadline（絕對毫秒）→ 每次 attempt 的期限不超過它。直播以外同時最多 maxLanes 個，超過丟 QUEUE_FULL。
  // model（模型路徑，availability(cfg).modelPath）→ 只在載入這個模型的行程上推論，否則那次 attempt 以 PLAMO_NOT_READY 失敗。
  // 回 { infer(o), promote(), close() }；用完一定要 close()
  function openLane({ caller = 'webpage', priority, urgent = false, signal = null, deadline = 0, model = null } = {}) {
    if (closed) throw new PlamoError('SHUTTING_DOWN');
    if (signal && signal.aborted) throw new PlamoError(abortCode(signal));
    if (caller !== 'live' && [...lanes].filter((l) => l.caller !== 'live').length >= L.maxLanes) throw new PlamoError('QUEUE_FULL');
    laneSeq += 1;
    const lane = {
      caller, seq: laneSeq,
      priority: Number.isInteger(priority) ? priority : (Object.prototype.hasOwnProperty.call(PRIORITY, caller) ? PRIORITY[caller] : PRIORITY.webpage),
      urgent: urgent === true, signal, deadline: Number.isFinite(deadline) ? deadline : 0,
      model: typeof model === 'string' && model ? model : null,
    };
    const onAbort = () => cancelLane(lane, abortCode(signal));
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    lanes.add(lane);
    let open = true;
    return {
      infer: (o) => inferOn(lane, o),
      promote: () => { lane.urgent = true; },
      close: () => {
        if (!open) return;
        open = false;
        lanes.delete(lane);
        if (signal) signal.removeEventListener('abort', onAbort);
        cancelLane(lane, 'CANCELLED');
      },
    };
  }

  // 上下文：最近 contextSize 句，拿掉「原文＝譯文」的那一對與和這句（src）近似重複的舊句（不往更舊的補；plamo-check.js 的
  // pickContext，plans/imt-lite-plamo-quality.md 第 3 樣），合計字數超過 maxContextChars 就從最舊的丟
  function contextNow(src) {
    return pickContext(recent, src, { maxItems: L.contextSize, maxChars: L.maxContextChars });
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
    // 暫定沿用（plans/imt-lite-plamo-quality.md 第 2 樣、修訂 1 R1）：最後一次翻成功的暫定和這句的原文逐字相同，而且目標語言、
    // 上下文版本（暫定取上下文那一刻的快照）、詞彙表命中、模型都相同 → 用暫定的譯文當定稿、不再推論。
    // 檢查的殘留規則會看 srcLang（暫定與定稿的 Whisper 判定可能不同）→ 用定稿的 srcLang 再檢查一次，不過就照常推論
    const li = lastInterim;
    if (li && li.src === src && li.lang === lang && li.ctxGen === ctxGen && li.glossaryKey === JSON.stringify(glossary)
      && li.modelPath === (p.modelPath || null) && checkTranslation({ src, dst: li.dst, lang, srcLang, glossary }).ok) {
      pushRecent(src, li.dst);
      return { dst: li.dst, skip: false, ms: 0, retried: false, reused: true, glossaryHits: glossary.length };
    }
    const history = contextNow(src);
    // 直播字幕也走共用推論層（最高優先），但上下文、語氣詞與同語過濾只在這裡（修訂 4）。
    // urgent：同是直播的暫定翻譯（translateInterim）也在排隊時，定稿先送
    const lane = openLane({ caller: 'live', priority: PRIORITY.live, urgent: true, signal: liveCtl.signal });
    let r;
    try {
      r = await lane.infer({
        text: src, lang, history, glossary, nPredict: L.nPredict, attemptTimeoutMs: L.requestTimeoutMs, srcLang,
        beforeRetry: typeof isValid === 'function' ? isValid : null,
      });
    } finally {
      lane.close();
    }
    pushRecent(src, r.dst);
    return { dst: r.dst, skip: false, ms: r.ms, retried: r.retried, glossaryHits: glossary.length };
  }

  // 定稿成功（推論或沿用暫定）才推進上下文；版本加一（之前記下的暫定也就自動不再沿用）
  function pushRecent(src, dst) {
    recent.push({ src, dst });
    if (recent.length > L.contextSize) recent = recent.slice(-L.contextSize);
    ctxGen += 1;
  }

  // 直播字幕翻一句（一次一句、帶直播自己的上下文）。成功 → { dst, skip, reason?, ms, retried }；失敗 → 丟 PlamoError（code 見 ERROR_MESSAGES；err.ms 是耗時）
  function translate(job) {
    const run = () => runOne(job);
    const p = chain.then(run, run);
    chain = p.then(() => undefined, () => undefined);
    return p;
  }

  // 暫定字幕：翻還沒講完的那句（見檔頭）。成功 → { dst, skip:false, ms }；略過 → { dst:'', skip:true, reason, ms:0 }；
  // 失敗 → 丟 PlamoError（不重試；呼叫端靜默忽略）。signal：呼叫端的取消（新的暫定或定稿來了）；reset() 也會取消
  async function translateInterim({ text, targetLang, srcLang, signal = null } = {}) {
    if (closed) throw new PlamoError('SHUTTING_DOWN');
    if (signal && signal.aborted) throw new PlamoError('CANCELLED');
    const src = String(text || '').trim().slice(0, L.maxSrcChars);
    if (isFillerOnly(src)) return { dst: '', skip: true, reason: 'noise', ms: 0 };
    if (sameLanguage(srcLang, targetLang) && !(targetLang === 'zh-TW' && String(srcLang).toLowerCase() === 'zh')) {
      return { dst: '', skip: true, reason: 'target-lang', ms: 0 };
    }
    const lang = PLAMO_TARGETS[targetLang];
    if (!lang) throw new PlamoError('PLAMO_LANG_UNSUPPORTED');
    const p = cur;
    if (!p || !p.ready || st.state !== 'ready') throw new PlamoError(st.state === 'error' && st.errorCode === 'PLAMO_CRASHED' ? 'PLAMO_CRASHED' : 'PLAMO_NOT_READY');
    const cfg = getConfig();
    const glossary = matchGlossary(src, { targetLang, user: cfg.live && cfg.live.plamoGlossary, max: L.maxGlossaryHits });
    const history = contextNow(src);   // 只讀：暫定的結果不寫回 recent
    // 暫定沿用的快照（修訂 1 R1）：和讀上下文在同一個同步區段取——推論期間別的定稿推進了上下文，版本號就對不上，不會被沿用
    const snap = { src, lang, ctxGen, glossaryKey: JSON.stringify(glossary), modelPath: p.modelPath || null };
    // 會話的取消（reset 換掉 liveCtl）或呼叫端的 signal，任一中止 → 這個 lane 取消
    const ctl = new AbortController();
    const live = liveCtl.signal;
    const onAbort = () => ctl.abort('CANCELLED');
    live.addEventListener('abort', onAbort, { once: true });
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    let lane = null;
    try {
      if (live.aborted) onAbort();
      lane = openLane({ caller: 'live', priority: PRIORITY.live, urgent: false, signal: ctl.signal });
      const r = await lane.infer({
        text: src, lang, history, glossary, retry: false, srcLang,
        nPredict: Math.min(L.nPredict, INTERIM_N_PREDICT), attemptTimeoutMs: Math.min(L.requestTimeoutMs, INTERIM_TIMEOUT_MS),
      });
      // 只記通過檢查的成功結果（失敗、取消、判壞都丟錯，不會走到這裡）；只留最後一次
      if (!closed) lastInterim = { ...snap, dst: r.dst };
      return { dst: r.dst, skip: false, ms: r.ms };
    } finally {
      if (lane) lane.close();
      live.removeEventListener('abort', onAbort);
      if (signal) signal.removeEventListener('abort', onAbort);
    }
  }

  async function close(waitMs = L.closeWaitMs) {
    if (closed) return;
    closed = true;
    recent = [];
    ctxGen += 1;
    lastInterim = null;
    for (const it of waiting.splice(0)) it.resolve({ ok: false, code: 'SHUTTING_DOWN', ms: 0 });
    stop('shutdown');
    for (const p of alive) if (p.child && !p.killed) killProc(p, 'shutdown');
    const end = Date.now() + waitMs;
    while ([...alive].some((p) => p.child) && Date.now() < end) await new Promise((r) => setTimeout(r, 25));
  }

  return {
    events, getStatus, ensureStarted, stop, reset, translate, translateInterim, openLane, close, setLiveActive,
    availability: (cfg) => availability(cfg),
    // 目前行程（含正在等空埠的那次）啟動時設定要的格數；沒有行程 → null。plamo-host.js 拿它和現在的設定比，不同就重新載入
    parallel: () => (cur ? cur.want : (starting !== null && starting === gen ? startingWant : null)),
    parallelOf: (cfg) => plamoParallelOf(cfg),
    // 已就緒行程實際同時翻幾段（載入失敗退回 1 格、或 /props 檢查不合格時會比設定少）；還沒就緒 → null
    slots: () => (cur && cur.ready ? capacity() : null),
    // 目前行程（載入中或已就緒，含正在等空埠的那次）的模型路徑；沒有行程（stopped／error／等舊行程結束才要啟動）→ null
    modelPath: () => (cur ? cur.modelPath || null : (starting !== null && starting === gen ? startingModel : null)),
    stats: () => ({ spawns, alive: alive.size }),
    queueStats: () => ({ waiting: waiting.length, lanes: lanes.size, busy: inflight.size > 0, inflight: inflight.size, capacity: capacity() }),
    _alive: () => [...alive].filter((p) => p.child).length,
    _port: () => (cur ? cur.port : null),
    _pid: () => (cur && cur.child ? cur.child.pid : null),
  };
}

module.exports = {
  MODEL_FILE,
  PLAMO_MODEL_FILES,
  PLAMO_TARGETS,
  STOP,
  BUILTIN_GLOSSARY,
  FILLERS,
  DEFAULT_LIMITS,
  PRIORITY,
  INTERIM_TIMEOUT_MS,
  INTERIM_N_PREDICT,
  PlamoError,
  plamoRoot,
  resolvePlamoPaths,
  plamoSizeOf,
  plamoParallelOf,
  PLAMO_MAX_PARALLEL,
  SLOT_CTX,
  plamoModelTag,
  plamoAvailability,
  defaultServerCommand,
  freePort,
  requestJson,
  completionBody,
  parseCompletion,
  buildPlamoPrompt,
  isFillerOnly,
  matchGlossary,
  createPlamoManager,
};
