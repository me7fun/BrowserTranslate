'use strict';
// 漫畫頁兩段式圖片翻譯的 Node 端零件（plans/yakuru-manga-two-stage.md 第 3 階段）：
// - createDetector：呼叫 render/manga_detect.py（這張圖是不是黑白漫畫頁；是的話回要給 Claude 讀的框與紅框編號的標號圖）。
// - createMangaRenderer：呼叫 render/manga_render.py（照偵測的框把譯文畫回對話框；腳本內部對原圖重跑同一個偵測）。
// - decodeMangaOutput：Claude 回覆 {"items":[[id, 原文, 譯文, cat], ...], "unboxed": n} 的唯一解碼點（快取讀回來也用它）。
// - 版本常數與快取鍵（image.js 用）。流程本身在 image.js。
//
// 兩支 Python 都照 image-render.js 的做法啟動：直譯器只由 LOCALAPPDATA 推得（defaultInterpreterPath）、python -I -B、
// 每次請求一個行程、cwd＝暫存資料夾、stderr 丟掉、stdout 只讀最後一行 JSON、逾時與取消時結束整棵行程樹（runScriptOnce）。
// 錯誤一律換成 image-render.js 的固定代碼（renderError）；偵測的錯誤由 image.js 當成「這次退回一段式」，不會原樣給使用者。

const fs = require('node:fs');
const path = require('node:path');

const { makeKey } = require('./cache');
const claude = require('./claude');
const { parseImageHeader } = require('./image-fetch');
const imageRender = require('./image-render');

const { renderError } = imageRender;

// 版本（快取鍵含這些；改偵測／提示／畫法各自加一）。DETECT_VERSION 必須和 render/manga_detect.py 的 DETECT_VERSION 相同：
// 偵測回的 version、畫法 stats.detector 和它不一致都當成失敗（偵測、畫法都是這次退回一段式，並記成這張圖失敗過）。
//   第 5 階段試過放寬 text-heavy（對話很密的頁改走漫畫路線），但那些頁的框常只框到一段話的一部分、
//     擦掉原文卻沒翻（Claude 也標不出 cut）→ 收回（計畫第 5 階段）
//   detect-v2：細泡框線被切下的短碎片不再當成字（擷取尺寸差 1px 時碎片會把泡牆打穿、整段台詞被丟掉或框成 free）
//   detect-v3：斜的、彎的框線碎片也算；碎片不算雜墨水；新做法漏掉或只找到半段的台詞，用舊做法（碎片當成字）再找一次補回
//   image-manga-v2：say 的譯文用半形「|」標可以換欄的位置；unboxed 只算台詞與旁白（章名、話數、招牌、頁碼等不算）；
//     新類別 cut＝框和字對不上（不擦不寫、回應標 partial）
//   manga-render-v2：換欄只換在「|」（或標點）切出的段的邊界；粗體不再加描邊；字級邊距逐級算；直書波浪號放大成整格
const DETECT_VERSION = 'detect-v3';
const MANGA_PROMPT_VERSION = 'image-manga-v2';
const MANGA_RENDER_VERSION = 'manga-render-v2';

// 偵測的時限：偵測本身 0.03–0.7 秒（計畫實測：1284×1826 單頁約 0.2–0.5 秒、2550×1261 跨頁約 0.6–0.7 秒），
// 上限尺寸（12M 像素）約是跨頁的 4 倍 → 約 3 秒；Python 啟動＋匯入 numpy／cv2 平常約 0.5 秒，剛開機或防毒第一次掃描時
// 可能要好幾秒。15 秒夠寬鬆，又比畫圖的 20 秒短；超過就退回一段式（不記路線），不會讓圖片翻譯卡住。
const DETECT_TIMEOUT_MS = 15000;
const DETECT_SCRIPT_PATH = path.join(__dirname, 'render', 'manga_detect.py');
const MANGA_RENDER_SCRIPT_PATH = path.join(__dirname, 'render', 'manga_render.py');

const MAX_REGIONS = 200;          // 同 manga_detect.MAX_REGIONS、image.js 的 MAX_BLOCKS
const MAX_SRC_CHARS = 1000;       // 同 image.js（一段式的上限）
const MAX_DST_CHARS = 2000;
const MAX_TOTAL_CHARS = 40000;
const MAX_UNBOXED = 200;          // 「框外還有幾段字」的上限（一頁不會有這麼多；超過＝回覆壞了）
const MAX_WHY_CHARS = 40;
// 標號圖送 Claude：偵測腳本自己限 3 MB 的 JPEG（MARK_MAX_BYTES）；這裡照 base64 長度再擋一次
const MAX_MARKED_BASE64 = Math.ceil((3 * 1024 * 1024) / 3) * 4;
// cut（image-manga-v2）：框和字對不上（只框到一段話的一部分、或一個框裡有兩段不相干的字）→ 不擦不寫、回應標 partial
const CATS = new Set(['say', 'sfx', 'title', 'none', 'same', 'cut']);
const SAME_MARK = 'same';
const MARKED_TYPES = new Set(['image/jpeg', 'image/png']);
// 漫畫畫法 stats 的白名單（非負整數）；字串的 detector 另外比對 DETECT_VERSION，不進這份清單
const MANGA_STAT_KEYS = ['items', 'regions', 'drawn', 'missed', 'unmatched', 'tooLong', 'unrenderable', 'vertical', 'shrunk', 'free', 'glyphFallback', 'missingGlyphs'];

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
// 去頭尾空白：JS 的 \s 加上 Python str.strip() 也算空白的 \x1c–\x1f、\x85（畫法用 strip() 判斷空白，
// 只用 JS 的 trim 會讓「只有這些字元」的譯文通過、到畫法才變成空字串）
const strip = (s) => s.replace(/^[\s\x1c-\x1f\x85]+|[\s\x1c-\x1f\x85]+$/g, '');
// 換欄記號（image-manga-v2）：say 的譯文用半形「|」標可以換欄的位置。文字快取存帶「|」的原樣（畫法要用）；
// 判空白、判 same 之前先拿掉；給腳本的 blocks 也拿掉（腳本與一段式看不到這個記號）
const BREAK_MARK = /\|/g;
const unmark = (s) => s.replace(BREAK_MARK, '');

// 偵測失敗、漫畫畫法失敗過的圖（行程內、只放記憶體、不看時間；伺服器重啟就重試）：記到上限就淘汰最舊的
const MANGA_FAIL_MEMORY = 1000;
// 有上限的對照表：add(key, value) 再加一次已有的會變成最新；滿了淘汰最舊的。max 不是正整數 → 用 MANGA_FAIL_MEMORY
function createBoundedSet(max) {
  if (!Number.isInteger(max) || max < 1) max = MANGA_FAIL_MEMORY;
  const m = new Map();
  return {
    add(key, value = true) {
      m.delete(key);
      m.set(key, value);
      while (m.size > max) m.delete(m.keys().next().value);
    },
    has: (key) => m.has(key),
    get: (key) => m.get(key),
    size: () => m.size,
  };
}

// ---------------------------------------------------------------------------
// 偵測結果的驗證（偵測行程回來的、快取讀回來的都用）
// ---------------------------------------------------------------------------

// regions：[{ id, box:[x1,y1,x2,y2], dir:'h'|'v', kind:'bubble'|'free' }]，1–200 塊，id 照順序 1..N 連號（偵測協定），
// box 在圖內且 x1<x2、y1<y2。合格回新陣列（只留這四個欄位），否則丟錯（訊息只講第幾塊與欄位）。
function validateRegions(regions, { width, height }) {
  if (!Array.isArray(regions) || regions.length === 0 || regions.length > MAX_REGIONS) throw new Error(`regions 必須是 1 到 ${MAX_REGIONS} 塊`);
  return regions.map((r, i) => {
    const n = i + 1;
    if (!isPlainObject(r)) throw new Error(`第 ${n} 塊必須是物件`);
    if (r.id !== n) throw new Error(`第 ${n} 塊的 id 必須是 ${n}`);
    const { box } = r;
    if (!Array.isArray(box) || box.length !== 4 || !box.every((v) => Number.isInteger(v))) throw new Error(`第 ${n} 塊的 box 必須是 4 個整數`);
    const [x1, y1, x2, y2] = box;
    if (!(x1 >= 0 && x1 < x2 && x2 <= width && y1 >= 0 && y1 < y2 && y2 <= height)) throw new Error(`第 ${n} 塊的 box 超出圖片`);
    if (r.dir !== 'h' && r.dir !== 'v') throw new Error(`第 ${n} 塊的 dir 必須是 "h" 或 "v"`);
    if (r.kind !== 'bubble' && r.kind !== 'free') throw new Error(`第 ${n} 塊的 kind 不對`);
    return { id: n, box: [x1, y1, x2, y2], dir: r.dir, kind: r.kind };
  });
}

// 偵測行程的成功輸出 → { manga:false, why } 或 { manga:true, why, regions, marked:{mediaType, base64}, ms }；不合丟 renderError。
function checkDetectOutput(res, { width, height, maxMarkedBase64 = MAX_MARKED_BASE64 }) {
  if (res.version !== DETECT_VERSION) throw renderError('IMAGE_RENDER_FAILED', 'detector-version');
  if (typeof res.manga !== 'boolean') throw renderError('IMAGE_RENDER_FAILED', 'bad-output');
  const why = typeof res.why === 'string' && /^[\w-]{1,40}$/.test(res.why) ? res.why.slice(0, MAX_WHY_CHARS) : null;
  const ms = Number.isInteger(res.ms) && res.ms >= 0 ? res.ms : null;
  if (!res.manga) return { manga: false, why, ms };
  let regions;
  try { regions = validateRegions(res.regions, { width, height }); } catch { throw renderError('IMAGE_RENDER_FAILED', 'bad-regions'); }
  const m = res.marked;
  if (!isPlainObject(m) || !MARKED_TYPES.has(m.mediaType) || typeof m.base64 !== 'string' || m.base64 === ''
    || m.base64.length > maxMarkedBase64 || m.base64.length % 4 !== 0 || !BASE64_RE.test(m.base64)) {
    throw renderError('IMAGE_RENDER_FAILED', 'bad-marked');
  }
  let hdr;
  try { hdr = parseImageHeader(Buffer.from(m.base64, 'base64')); } catch { throw renderError('IMAGE_RENDER_FAILED', 'bad-marked'); }
  if (hdr.mediaType !== m.mediaType || hdr.width !== width || hdr.height !== height) throw renderError('IMAGE_RENDER_FAILED', 'bad-marked');
  return { manga: true, why, regions, marked: { mediaType: m.mediaType, base64: m.base64 }, ms };
}

// ---------------------------------------------------------------------------
// Claude 回覆的解碼
// ---------------------------------------------------------------------------

// raw＝模型回的 {"items":[[id, src, dst, cat], ...], "unboxed": n}；regions＝偵測的框（validateRegions 的產物）。
// 回 { items:[{ id, src, dst, cat }]（照 id 排）, unboxed, dropped（不合格丟掉的筆數）, missing（偵測到卻沒有合格回覆的 id 數）}。
// 規則（計畫第 6 步與審查紀錄③）：
//   - 每筆必須是 4 個值的陣列；id 是偵測清單裡的整數、不重複；cat 只收 say｜sfx｜title｜none｜same｜cut；src、dst 是字串，
//     src ≤ 1000 字、dst ≤ 2000 字；say 的 src 與 dst 去空白後都不可為空（要畫、也要回給腳本當原文）。
//   - 防呆：cat 是 say 但 dst 去空白後是 same（不分大小寫）→ 當成 same（不畫）。一段式實測過模型會這樣回。
//   - dst 裡的換欄記號「|」原樣留著（文字快取存帶「|」的、畫法用它切段）；判空白與 same 之前先拿掉；長度上限照原樣算。
//   - say 的 src＋dst 合計超過 40000 字、或筆數超過偵測框數（最多 200）→ 多的算丟掉。
//   - 不合格的那筆丟掉（dropped，呼叫端標 partial）；一筆合格的都沒有而原始 items 非空 → 丟錯（走 runClaudeImageJson 的重試）；
//     合法的空 items 接受（每個 id 都算 missing）。
//   - unboxed：省略＝0；否則必須是 0–200 的整數，不合 → 丟錯（結構壞掉）。
// 錯誤訊息會進重試提示：只講第幾筆、欄位名與上下限，不帶模型回傳的內容。
function decodeMangaOutput(raw, regions, limits = {}) {
  const maxItems = Math.min(Number.isInteger(limits.maxItems) ? limits.maxItems : MAX_REGIONS, regions.length, MAX_REGIONS);
  if (!isPlainObject(raw)) throw new Error('輸出必須是一個 JSON 物件');
  if (!Array.isArray(raw.items)) throw new Error('items 必須是陣列');
  let unboxed = 0;
  if (raw.unboxed !== undefined) {
    if (!Number.isInteger(raw.unboxed) || raw.unboxed < 0 || raw.unboxed > MAX_UNBOXED) throw new Error(`unboxed 必須是 0 到 ${MAX_UNBOXED} 的整數`);
    unboxed = raw.unboxed;
  }
  const ids = new Set(regions.map((r) => r.id));
  const seen = new Set();
  const items = [];
  let dropped = 0;
  let total = 0;
  let firstError = null;
  raw.items.forEach((e, i) => {
    const n = i + 1;
    try {
      if (!Array.isArray(e) || e.length !== 4) throw new Error(`第 ${n} 筆必須是 [編號, 原文, 譯文, 類別]`);
      const [id, src, dst] = e;
      let cat = e[3];
      if (!Number.isInteger(id) || !ids.has(id)) throw new Error(`第 ${n} 筆的編號必須是圖上的編號（1 到 ${regions.length}）`);
      if (seen.has(id)) throw new Error(`第 ${n} 筆的編號重複`);
      if (typeof src !== 'string' || typeof dst !== 'string') throw new Error(`第 ${n} 筆的原文與譯文必須是字串`);
      if (src.length > MAX_SRC_CHARS) throw new Error(`第 ${n} 筆的原文超過 ${MAX_SRC_CHARS} 字元上限`);
      if (dst.length > MAX_DST_CHARS) throw new Error(`第 ${n} 筆的譯文超過 ${MAX_DST_CHARS} 字元上限`);
      if (typeof cat !== 'string' || !CATS.has(cat)) throw new Error(`第 ${n} 筆的類別必須是 say、sfx、title、none、same、cut 其中之一`);
      // 「|」是換欄記號（不是字）：拿掉之後才判 same 與空白（「same|」＝same；只有「|」＝空白）
      if (cat === 'say' && strip(unmark(dst)).toLowerCase() === SAME_MARK) cat = 'same';
      if (cat === 'say') {
        if (strip(src) === '') throw new Error(`第 ${n} 筆（say）的原文不可為空白`);
        if (strip(unmark(dst)) === '') throw new Error(`第 ${n} 筆（say）的譯文不可為空白`);
      }
      if (items.length >= maxItems) throw new Error(`最多 ${maxItems} 筆`);
      if (cat === 'say' && total + src.length + dst.length > MAX_TOTAL_CHARS) throw new Error(`原文與譯文合計最多 ${MAX_TOTAL_CHARS} 字元`);
      if (cat === 'say') total += src.length + dst.length;
      seen.add(id);
      items.push({ id, src, dst, cat });
    } catch (err) {
      dropped += 1;
      if (firstError === null) firstError = err.message;
    }
  });
  if (raw.items.length > 0 && items.length === 0) throw new Error(`沒有任何一筆合格（${firstError}）`);
  items.sort((a, b) => a.id - b.id);
  const missing = regions.filter((r) => !seen.has(r.id)).length;
  return { items, unboxed, dropped, missing };
}

// 回應給腳本的塊：每個 say → { box（偵測的字區）, dir, src, dst（拿掉換欄記號「|」）}，照編號順序（＝閱讀順序）
function mangaBlocks(items, regions) {
  const byId = new Map(regions.map((r) => [r.id, r]));
  return items.filter((it) => it.cat === 'say').map((it) => {
    const r = byId.get(it.id);
    return { box: r.box.slice(), dir: r.dir, src: it.src, dst: unmark(it.dst) };
  });
}

// 使用者訊息（圖片之外的文字）：只有白名單數值
function buildMangaPrompt({ width, height, targetLang, langName, count }) {
  return [
    `請讀出這張漫畫頁上每個紅色編號框裡的字，翻譯成「${langName || targetLang}」（targetLang = ${targetLang}），依照系統指示只輸出 JSON。`,
    `圖上的編號是 1 到 ${count}（regions=${count}），每個編號回一筆。圖片大小：width=${width}, height=${height}（像素）；不要回任何座標。`,
  ].join('\n');
}

// ---------------------------------------------------------------------------
// 快取鍵（三把；和一段式的兩把互不相撞：task 或 promptVersion 不同）
// ---------------------------------------------------------------------------

// 路線快取：只記「這張圖在這個偵測版本下不是漫畫」。路線只由本機偵測決定，和模型、提示、目標語言、思考都無關，
// 所以 model 固定 'local'、promptVersion 固定 'image-route-v1'（判斷方式的版本在 input.detector）。
const ROUTE_TASK = 'image-route';
const ROUTE_MODEL = 'local';
const ROUTE_PROMPT_VERSION = 'image-route-v1';
function mangaRouteCacheKey({ imageHash, detector = DETECT_VERSION }) {
  return makeKey({ task: ROUTE_TASK, model: ROUTE_MODEL, promptVersion: ROUTE_PROMPT_VERSION, input: { imageHash, detector } });
}

// 漫畫文字快取：圖片雜湊＋目標語言＋模型＋漫畫提示版本＋思考開關（關著時不放鍵）＋偵測版本
function mangaCacheKey({ imageHash, targetLang, model, thinking = false, detector = DETECT_VERSION }) {
  return makeKey({ task: 'image', model, promptVersion: MANGA_PROMPT_VERSION, input: { imageHash, targetLang, thinking: thinking === true ? true : undefined, detector } });
}

// 漫畫譯圖快取：文字快取鍵的內容再加 renderVersion（改了畫法只重畫，文字快取照用）
function mangaRenderCacheKey({ imageHash, targetLang, model, thinking = false, detector = DETECT_VERSION, renderVersion = MANGA_RENDER_VERSION }) {
  return makeKey({
    task: 'image', model, promptVersion: MANGA_PROMPT_VERSION,
    input: { imageHash, targetLang, thinking: thinking === true ? true : undefined, detector, renderVersion },
  });
}

// ---------------------------------------------------------------------------
// 行程包裝
// ---------------------------------------------------------------------------

// createDetector({ command, args, env, timeoutMs, maxStdoutBytes, killTree, log, spawnOnceFn })
//   → { available(), detect({ buffer, mediaType, width, height, signal, track, blocked }) }
// detect 成功回 checkDetectOutput 的結果；失敗丟 renderError（CANCELLED＝signal 中止；COMPONENT_MAINTENANCE＝維護鎖；其餘＝偵測失敗）。
function createDetector({
  command, args = [], env, timeoutMs = DETECT_TIMEOUT_MS, maxStdoutBytes = imageRender.MAX_STDOUT_BYTES,
  maxMarkedBase64 = MAX_MARKED_BASE64, killTree, log, spawnOnceFn = claude.spawnOnce,
} = {}) {
  const available = () => typeof command === 'string' && command !== '' && fs.existsSync(command);

  async function detect({ buffer, mediaType, width, height, signal, track, blocked }) {
    if (signal && signal.aborted) throw renderError('CANCELLED', 'aborted');
    // 維護鎖：和下面的 spawn 之間沒有 await（上鎖後才進來的一定被擋）
    if (typeof blocked === 'function' && blocked()) throw renderError('COMPONENT_MAINTENANCE', 'maintenance');
    if (!available()) throw renderError('IMAGE_RENDER_UNAVAILABLE', 'no-interpreter');
    const input = `${JSON.stringify({ imageBase64: buffer.toString('base64'), mediaType, width, height })}\n`;
    const res = await imageRender.runScriptOnce({ command, args, env, input, timeoutMs, signal, track, maxStdoutBytes, killTree, log, spawnOnceFn });
    if (res.ok !== true) {
      const code = { IMAGE_TOO_LARGE: 'IMAGE_TOO_LARGE', IMAGE_UNSUPPORTED: 'IMAGE_UNSUPPORTED', DETECT_UNAVAILABLE: 'IMAGE_RENDER_UNAVAILABLE' }[res.code];
      throw renderError(code || 'IMAGE_RENDER_FAILED', typeof res.reason === 'string' ? res.reason : 'detector');
    }
    return checkDetectOutput(res, { width, height, maxMarkedBase64 });
  }

  return { available, detect };
}

// createMangaRenderer({ command, args, env, timeoutMs, maxStdoutBytes, maxOutputBase64, killTree, log, spawnOnceFn })
//   → { available(), render({ buffer, mediaType, width, height, items:[{ id, dst }], targetLang, signal, track, blocked }) }
// render 成功回 { mediaType, base64, stats }（stats 只留 MANGA_STAT_KEYS 的非負整數）；腳本回的 stats.detector 和 DETECT_VERSION
// 不同 → IMAGE_RENDER_FAILED／detector-version（編號可能對不上，畫出來的不能用）。其餘錯誤同 image-render.js 的 createRenderer。
function createMangaRenderer({
  command, args = [], env, timeoutMs = imageRender.RENDER_TIMEOUT_MS, maxStdoutBytes = imageRender.MAX_STDOUT_BYTES,
  maxOutputBase64 = imageRender.MAX_OUTPUT_BASE64, killTree, log, spawnOnceFn = claude.spawnOnce,
} = {}) {
  const available = () => typeof command === 'string' && command !== '' && fs.existsSync(command);

  async function render({ buffer, mediaType, width, height, items, targetLang, signal, track, blocked }) {
    if (signal && signal.aborted) throw renderError('CANCELLED', 'aborted');
    if (typeof blocked === 'function' && blocked()) throw renderError('COMPONENT_MAINTENANCE', 'maintenance');
    if (!available()) throw renderError('IMAGE_RENDER_UNAVAILABLE', 'no-interpreter');
    const req = { imageBase64: buffer.toString('base64'), mediaType, width, height, targetLang, items: items.map((it) => ({ id: it.id, dst: it.dst })) };
    const input = `${JSON.stringify(req)}\n`;
    const res = await imageRender.runScriptOnce({ command, args, env, input, timeoutMs, signal, track, maxStdoutBytes, killTree, log, spawnOnceFn });
    if (res.ok !== true) throw imageRender.scriptFailure(res);
    const img = imageRender.checkOutputImage(res, { width, height, maxOutputBase64 });
    if (!isPlainObject(res.stats) || res.stats.detector !== DETECT_VERSION) throw renderError('IMAGE_RENDER_FAILED', 'detector-version');
    return { mediaType: img.mediaType, base64: img.base64, stats: imageRender.cleanStats(res.stats, MANGA_STAT_KEYS) };
  }

  return { available, render };
}

// 預設的偵測器與畫法：每次取用才照目前的 LOCALAPPDATA 建（路徑只由環境推得，同 image-render.defaultRenderer）。
// 測試可用 setMangaForTests({ detector, renderer }) 換掉（HTTP 測試的伺服器沒有注入點）。
let testManga = null;
function defaultManga() {
  if (testManga) return testManga;
  const command = imageRender.defaultInterpreterPath(process.env);
  return {
    detector: createDetector({ command, args: ['-I', '-B', DETECT_SCRIPT_PATH] }),
    renderer: createMangaRenderer({ command, args: ['-I', '-B', MANGA_RENDER_SCRIPT_PATH] }),
  };
}
function setMangaForTests(m) { testManga = m || null; }

module.exports = {
  DETECT_VERSION,
  MANGA_PROMPT_VERSION,
  MANGA_RENDER_VERSION,
  DETECT_TIMEOUT_MS,
  DETECT_SCRIPT_PATH,
  MANGA_RENDER_SCRIPT_PATH,
  MAX_REGIONS,
  MAX_UNBOXED,
  MANGA_STAT_KEYS,
  ROUTE_TASK,
  ROUTE_MODEL,
  ROUTE_PROMPT_VERSION,
  MANGA_FAIL_MEMORY,
  createBoundedSet,
  validateRegions,
  checkDetectOutput,
  decodeMangaOutput,
  mangaBlocks,
  buildMangaPrompt,
  mangaRouteCacheKey,
  mangaCacheKey,
  mangaRenderCacheKey,
  createDetector,
  createMangaRenderer,
  defaultManga,
  setMangaForTests,
};
