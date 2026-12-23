'use strict';
// 圖片翻譯流程：驗證請求 → 取一次設定（開關、模型、思考、時限）→ 接上同一張圖進行中的工作或新開一份：
//   等隔離自檢 → 等下載名額 → 下載（image-fetch.js，防 SSRF；每次都照網址下載，同網址換了內容才拿得到新譯文）
//   （交件直接帶圖片內容 imageBase64＋mediaType 時略過下載：瀏覽器讀像素交來，之後同一條管線；進行中工作的鍵改用內容雜湊）
//   → render 得了嗎（image-render.js 的 inspectRenderable：太大、動圖、EXIF 要旋轉 → 不呼叫 claude）
//   → 用內容雜湊查譯圖快取 →（同內容同設定正在做的就接上）→ 文字框快取，沒有就 urgent 排隊呼叫
//   runClaudeImageJson、解碼輸出（decodeImageOutput：模型的精簡陣列只在這裡解成內部物件）、寫文字框快取
//   → 等 render 名額 → 產生譯圖（Python；譯文塊＋純保護框）→ 寫譯圖快取與紀錄。
//   漫畫路線（image.manga 開著時，在一段式的譯圖快取之前；plans/yakuru-manga-two-stage.md「流程」）：
//   → 漫畫譯圖快取 → 路線快取（記著「不是漫畫」就走一段式）→（同內容同設定正在做的就接上）→ 漫畫文字快取，
//   沒有就等 render 名額跑本機偵測（image-manga.js；失敗／逾時＝這次走一段式、不記路線；不是漫畫＝記路線、走一段式）
//   → urgent 排隊呼叫 runClaudeImageJson（圖＝偵測的標號圖、提示 image-manga-v2、decodeMangaOutput）→ 寫漫畫文字快取
//   → 等 render 名額 → 漫畫畫法（Python）→ 寫漫畫譯圖快取與紀錄。image.manga 關著＝完全是一段式（不偵測、不讀這三把鍵）。
//   漫畫本機路線（image.manga 開著且 image.mangaEngine＝'local'，在 Claude 版漫畫路線之前；流程與規則見 image-local.js）：
//   常駐 Python worker 找字讀字 → Google／PLaMo 翻譯 → worker 擦字貼字。所有圖片都走這條（不看是不是漫畫），
//   成功、沒字、失敗都在這裡結束：任何情況都不自檢、不呼叫 Claude。
//   回應的 result＝{ width, height, blocks, rendered:{ mediaType, base64 } | null（沒有文字）, partial?: true }（兩條路線同形狀）。
//   partial：有塊不合格被丟掉、超過 MAX_BLOCKS 被截斷、或舊腳本（沒宣告 maxBlocks）只拿到前 80 塊；
//   前兩種不寫快取（下次重試）。純保護框（keep）只給 renderer、不送腳本。
//
// 名額與生命週期：
// - 還沒結算的圖片工作（等自檢／讀快取、等下載名額、下載中、等 claude、claude 執行中、等 render、render 中）
//   最多 MAX_ACTIVE_JOBS 筆，滿了新的交件同步丟 QUEUE_FULL（503；server 會還回號碼牌位置，不佔號碼牌）。
//   接上進行中的同一份工作不算新的一筆。
// - 下載另有名額（MAX_DOWNLOADS）：慢站只卡在下載階段，不佔 TaskQueue 的 claude 名額。
// - render 另有名額（MAX_RENDERS＝1）：同時只跑一個 Python，不佔 claude 名額。
// - 取消（cancel）：只有最後一位等待者取消才真的取消工作——等下載名額就移出等待、下載中就中止下載、
//   等 claude 就取消排隊（同內容的別張圖也在等時只退出、不取消）；claude 已經在跑就中止（0.14.4：觸發 claude 的
//   AbortSignal，不寫快取、不記失敗）；等 render 名額就移出等待、render 中就中止（呼叫器結束子行程）。
//   真的取消時當下就收掉這份工作、還回名額。
// - 伺服器關機（claudeOptions.signal）：中止所有下載與 render、清空下載與 render 等待；排隊與執行中的 claude
//   由佇列與 signal 收尾。
//
// 不讓外部內容外流：
// - 使用者訊息只放白名單數值（width、height、targetLang）；不放網址、網頁標題。圖片裡的字由系統提示宣告為不可信資料。
// - log 只印主機名（urlHost；內容交件是 -）、來源種類（src=url｜content）、位元組數、寬高、塊數、是否命中快取、耗時、結果代碼、token 用量、譯圖的計數；
//   不印完整網址、查詢字串、Referer、圖片內容（原圖與譯圖）、原文／譯文、號碼牌、通行碼。
// - 對外錯誤一律換成「固定代碼＋固定訊息」（publicError）；輸出驗證的錯誤訊息只講第幾塊、欄位名與上下限。

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const { makeKey } = require('./cache');
const { runClaudeImageJson, NOT_LOGGED_IN_MESSAGE, NOT_FOUND_MESSAGE } = require('./claude');
const { HttpError } = require('./security');
const { LANG_NAMES, ts, formatUsage, settleEntry, normalizeTargetLang } = require('./subtitles');
const { fetchImage: defaultFetchImage, parseImageHeader, normalizeOrigin, DEFAULT_MAX_BYTES } = require('./image-fetch');
const imageRender = require('./image-render');
const imageManga = require('./image-manga');
const imageLocal = require('./image-local');
const { GOOGLE_PUBLIC } = require('./google-text');
const { PLAMO_PUBLIC } = require('./plamo-translate');

const TASK = 'image';
const PROMPT_VERSION = 'image-v4';
const PROMPT_FILE = path.join(__dirname, 'prompts', `${PROMPT_VERSION}.md`);
const MANGA_PROMPT_FILE = path.join(__dirname, 'prompts', `${imageManga.MANGA_PROMPT_VERSION}.md`);
const MAX_URL_CHARS = 4096;
const MAX_ORIGIN_CHARS = 256;
// 一張圖最多幾塊（譯文塊＋同文塊）。早期的 80 是保守值：密集的資訊圖（47 張縣卡×3 塊＋頁首尾）要 150 塊上下，
// 超過就整批被退回、重試再逾時（0.14.4）。和 render/image_render.py、腳本的 validateImageResult、提示詞同步。
const MAX_BLOCKS = 200;
// 0.14.3 以前的腳本收到超過 80 塊會整份拒絕：沒在交件時宣告 maxBlocks 的請求只回前 80 塊並標 partial
const LEGACY_MAX_BLOCKS = 80;
// 純保護框（同文塊、截斷塊、框合格的壞塊）上限：交給 renderer「不擦不寫、別塊也不擦進來」
const MAX_KEEP = 400;
const SAME_MARK = 'same';   // 精簡格式裡「原文＝譯文」的標記：只輸出座標，不輸出文字
const MAX_SRC_CHARS = 1000;
const MAX_DST_CHARS = 2000;
const MAX_TOTAL_CHARS = 40000;
const MAX_ACTIVE_JOBS = 8;
const MAX_DOWNLOADS = 4;
const MAX_RENDERS = 1;
const RENDERED_TYPES = new Set(['image/png', 'image/jpeg']);
// 交件直接帶圖片內容（漫畫閱讀器的 canvas／blob 圖：瀏覽器讀像素、重新編碼後交來）：只收腳本會編出來的兩種格式
const CONTENT_TYPES = new Set(['image/png', 'image/jpeg']);
// 內容的上限沿用下載上限（同一張圖不管誰拿來都一樣大）；base64 字串的上限由它推得（每 3 位元組 4 字元）
const MAX_CONTENT_BYTES = DEFAULT_MAX_BYTES;
const MAX_CONTENT_BASE64 = Math.ceil(MAX_CONTENT_BYTES / 3) * 4;
// 圖片交件的請求本文上限：3.5 MB 的圖轉 base64 約 4.67 MB，加上其他欄位留餘裕；其他路徑維持 security.js 的 2 MB
const MAX_SUBMIT_BODY_BYTES = 6 * 1024 * 1024;
const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/;
const THINKING_OFF_ENV = Object.freeze({ MAX_THINKING_TOKENS: '0' });

let systemPromptCache = null;
function loadSystemPrompt() {
  if (systemPromptCache === null) systemPromptCache = fs.readFileSync(PROMPT_FILE, 'utf8');
  return systemPromptCache;
}
let mangaPromptCache = null;
function loadMangaSystemPrompt() {
  if (mangaPromptCache === null) mangaPromptCache = fs.readFileSync(MANGA_PROMPT_FILE, 'utf8');
  return mangaPromptCache;
}

const badRequest = (message) => new HttpError(400, 'INVALID_REQUEST', message);
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');
const defaultLog = { info: (...a) => console.log(...a), warn: (...a) => console.warn(...a) };

// ---------------------------------------------------------------------------
// 請求與輸出驗證
// ---------------------------------------------------------------------------

// 圖片內容（base64）→ Buffer。嚴格：非空、字元集與長度對、解完重新編碼要和原字串相同（Buffer.from 會默默略過壞字元）；
// 解出來超過 MAX_CONTENT_BYTES → 413 IMAGE_TOO_LARGE（字串長度先擋，不解太大的字串）。錯誤訊息不帶內容。
function decodeImageContent(s) {
  if (typeof s !== 'string' || s === '') throw badRequest('imageBase64 必須是非空字串');
  if (s.length > MAX_CONTENT_BASE64) throw new HttpError(413, 'IMAGE_TOO_LARGE', '圖片太大，無法翻譯');
  if (s.length % 4 !== 0 || !BASE64_RE.test(s)) throw badRequest('imageBase64 不是合法的 base64');
  const buf = Buffer.from(s, 'base64');
  if (buf.toString('base64') !== s) throw badRequest('imageBase64 不是合法的 base64');
  if (buf.length > MAX_CONTENT_BYTES) throw new HttpError(413, 'IMAGE_TOO_LARGE', '圖片太大，無法翻譯');
  return buf;
}

// 驗證請求並正規化。url 與 imageBase64 二選一（兩個都有或都沒有＝400）：
//   網址：回 { url（new URL 正規化後的 href）, targetLang, pageOrigin（來源字串或 null）}
//   內容：回 { content（解好的 Buffer）, mediaType（image/png｜image/jpeg）, targetLang, pageOrigin }
// pageOrigin 不合法或省略都視為 null（只影響 Referer；內容交件用不到，照樣正規化）。多出來的欄位一律忽略。錯誤訊息不帶網址與內容。
function validateImageRequest(body) {
  if (!isPlainObject(body)) throw badRequest('請求內容必須是 JSON 物件');
  const hasUrl = body.url !== undefined;
  const hasContent = body.imageBase64 !== undefined;
  if (hasUrl && hasContent) throw badRequest('url 與 imageBase64 只能帶一個');
  if (hasContent) {
    const { mediaType } = body;
    if (typeof mediaType !== 'string' || !CONTENT_TYPES.has(mediaType)) throw badRequest('mediaType 只接受 image/jpeg 或 image/png');
    const content = decodeImageContent(body.imageBase64);
    const targetLang = normalizeTargetLang(body.targetLang);
    return { content, mediaType, targetLang, pageOrigin: originOf(body) };
  }
  const { url } = body;
  if (typeof url !== 'string' || url === '') throw badRequest('url 必須是非空字串');
  if (url.length > MAX_URL_CHARS) throw badRequest(`url 超過 ${MAX_URL_CHARS} 字元上限`);
  let u;
  try { u = new URL(url); } catch { throw badRequest('url 不是合法的網址'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw badRequest('url 只接受 http 或 https');
  if (u.username || u.password) throw badRequest('url 不可包含帳號密碼');
  const targetLang = normalizeTargetLang(body.targetLang);
  return { url: u.href, targetLang, pageOrigin: originOf(body) };
}

function originOf(body) {
  return typeof body.pageOrigin === 'string' && body.pageOrigin.length <= MAX_ORIGIN_CHARS ? normalizeOrigin(body.pageOrigin) : null;
}

const BLOCK_KEYS = new Set(['box', 'dir', 'src', 'dst']);
const KEEP_KEYS = new Set(['box', 'dir']);
const onlyKeys = (obj, allowed) => Object.keys(obj).every((k) => allowed.has(k));

function checkText(v, name, max) {
  if (typeof v !== 'string') throw new Error(`${name} 必須是字串`);
  if (v.trim() === '') throw new Error(`${name} 不可為空白`);
  if (v.length > max) throw new Error(`${name} 超過 ${max} 字元上限`);
}

// box 合格就回新陣列，否則丟錯（name 例如「第 3 塊」）
function checkBox(box, name, { width, height }) {
  if (!Array.isArray(box) || box.length !== 4 || !box.every((v) => typeof v === 'number' && Number.isFinite(v))) {
    throw new Error(`${name}的 box 必須是 4 個數字 [x1, y1, x2, y2]`);
  }
  const [x1, y1, x2, y2] = box;
  if (!(x1 >= 0 && x1 < x2 && x2 <= width)) throw new Error(`${name}的 box 必須滿足 0 ≤ x1 < x2 ≤ ${width}`);
  if (!(y1 >= 0 && y1 < y2 && y2 <= height)) throw new Error(`${name}的 box 必須滿足 0 ≤ y1 < y2 ≤ ${height}`);
  return [x1, y1, x2, y2];
}

// 驗證「內部物件」（快取裡存的、decodeImageOutput 的產物）並正規化：{ blocks:[{box,dir,src,dst}], keep?:[{box,dir}] }。
// 嚴格：任何一處不合格就丟錯（讀快取時當作沒有快取）。回 { blocks, keep }。
function validateImageOutput(data, { width, height }) {
  if (!isPlainObject(data)) throw new Error('輸出必須是一個 JSON 物件');
  if (!onlyKeys(data, new Set(['blocks', 'keep']))) throw new Error('輸出只能有 blocks、keep 兩個欄位');
  if (!Array.isArray(data.blocks)) throw new Error('blocks 必須是陣列');
  if (data.blocks.length > MAX_BLOCKS) throw new Error(`blocks 最多 ${MAX_BLOCKS} 塊`);
  let total = 0;
  const blocks = data.blocks.map((b, i) => {
    const n = i + 1;
    if (!isPlainObject(b)) throw new Error(`第 ${n} 塊必須是物件`);
    if (!onlyKeys(b, BLOCK_KEYS)) throw new Error(`第 ${n} 塊只能有 box、dir、src、dst 四個欄位`);
    const box = checkBox(b.box, `第 ${n} 塊`, { width, height });
    if (b.dir !== 'h' && b.dir !== 'v') throw new Error(`第 ${n} 塊的 dir 必須是 "h" 或 "v"`);
    checkText(b.src, `第 ${n} 塊的 src`, MAX_SRC_CHARS);
    checkText(b.dst, `第 ${n} 塊的 dst`, MAX_DST_CHARS);
    total += b.src.length + b.dst.length;
    return { box, dir: b.dir, src: b.src, dst: b.dst };
  });
  if (total > MAX_TOTAL_CHARS) throw new Error(`所有塊的 src 與 dst 合計最多 ${MAX_TOTAL_CHARS} 字元`);
  const rawKeep = data.keep === undefined ? [] : data.keep;
  if (!Array.isArray(rawKeep)) throw new Error('keep 必須是陣列');
  if (rawKeep.length > MAX_KEEP) throw new Error(`keep 最多 ${MAX_KEEP} 個`);
  const keep = rawKeep.map((k, i) => {
    const n = i + 1;
    if (!isPlainObject(k)) throw new Error(`keep 第 ${n} 個必須是物件`);
    if (!onlyKeys(k, KEEP_KEYS)) throw new Error(`keep 第 ${n} 個只能有 box、dir 兩個欄位`);
    const box = checkBox(k.box, `keep 第 ${n} 個`, { width, height });
    if (k.dir !== 'h' && k.dir !== 'v') throw new Error(`keep 第 ${n} 個的 dir 必須是 "h" 或 "v"`);
    return { box, dir: k.dir };
  });
  return { blocks, keep };
}

const isSameDst = (dst, targetLang) => targetLang !== 'en' && dst.trim().toLowerCase() === SAME_MARK;

// 模型的一塊 → { box, dir, src, dst } 或同文塊 { box, dir, same: true }；不合格丟錯（訊息只講第幾塊、欄位與上下限）。
// 精簡格式：[x1,y1,x2,y2,"h|v",原文,譯文]（7 個）或 [x1,y1,x2,y2,"h|v","same"]（6 個）；也收物件格式 {box,dir,src,dst}。
// 同文塊認 6 個值的陣列，以及非 en 目標而譯文寫 same 的塊。物件少了 src／dst 是壞的塊（不然壞掉的輸出會被當成「不用翻」寫進快取）。
function decodeEntry(e, n, wh, targetLang) {
  let box;
  let dir;
  let src;
  let dst;
  let same = false;
  if (Array.isArray(e)) {
    if (e.length !== 6 && e.length !== 7) throw new Error(`第 ${n} 塊必須是 [x1,y1,x2,y2,"h|v",原文,譯文] 或 [x1,y1,x2,y2,"h|v","same"]`);
    box = e.slice(0, 4);
    [, , , , dir] = e;
    if (e.length === 6) {
      if (e[5] !== SAME_MARK) throw new Error(`第 ${n} 塊有 6 個值時最後一個必須是 "same"`);
      same = true;
    } else {
      [, , , , , src, dst] = e;
    }
  } else if (isPlainObject(e)) {
    if (!onlyKeys(e, BLOCK_KEYS)) throw new Error(`第 ${n} 塊只能有 box、dir、src、dst 四個欄位`);
    ({ box, dir, src, dst } = e);
  } else {
    throw new Error(`第 ${n} 塊必須是陣列`);
  }
  const b = checkBox(box, `第 ${n} 塊`, wh);
  if (dir !== 'h' && dir !== 'v') throw new Error(`第 ${n} 塊的 dir 必須是 "h" 或 "v"`);
  if (same) return { box: b, dir, same: true };
  checkText(src, `第 ${n} 塊的 src`, MAX_SRC_CHARS);
  checkText(dst, `第 ${n} 塊的 dst`, MAX_DST_CHARS);
  if (isSameDst(dst, targetLang)) return { box: b, dir, same: true };
  return { box: b, dir, src, dst };
}

// 壞掉的塊裡框還合格的：留作保護框（不擦不寫）；框也不合格回 null
function salvageBox(e, wh) {
  const box = Array.isArray(e) ? e.slice(0, 4) : (isPlainObject(e) ? e.box : null);
  try {
    const b = checkBox(box, '', wh);
    const dir = Array.isArray(e) ? e[4] : e.dir;
    return { box: b, dir: dir === 'v' ? 'v' : 'h' };
  } catch {
    return null;
  }
}

// 模型輸出的唯一解碼點：精簡陣列（或物件）→ 內部物件。之後的驗證、快取、render 一律用內部物件。
// 回 { blocks（譯文塊）, keep（同文塊、截斷塊、框合格的壞塊：純保護框）, dropped（不合格丟掉的塊數）, truncated（超過上限的塊數）}。
// 不整批退回：先篩出合格的塊，再取前 MAX_BLOCKS 塊（同文塊也算），之後的當保護框；src＋dst 合計超過上限的也算截斷。
// 只有結構壞掉、或原始回覆非空卻一塊都不合格時才丟錯（走 runClaudeImageJson 的重試）；合法的空結果 {"blocks":[]} 直接接受。
// 錯誤訊息會進重試提示：只講第幾塊、欄位名與上下限（寬高是請求裡的值），不帶模型回傳的內容。
function decodeImageOutput(data, wh, targetLang) {
  if (!isPlainObject(data)) throw new Error('輸出必須是一個 JSON 物件');
  if (!Array.isArray(data.blocks)) throw new Error('blocks 必須是陣列');
  const blocks = [];
  const keep = [];
  const addKeep = (k) => { if (k && keep.length < MAX_KEEP) keep.push({ box: k.box, dir: k.dir }); };
  let dropped = 0;
  let truncated = 0;
  let valid = 0;
  let total = 0;
  let firstError = null;
  data.blocks.forEach((e, i) => {
    let d;
    try {
      d = decodeEntry(e, i + 1, wh, targetLang);
    } catch (err) {
      dropped += 1;
      if (firstError === null) firstError = err.message;
      addKeep(salvageBox(e, wh));
      return;
    }
    if (valid >= MAX_BLOCKS || (!d.same && total + d.src.length + d.dst.length > MAX_TOTAL_CHARS)) {
      truncated += 1;
      addKeep(d);
      return;
    }
    valid += 1;
    if (d.same) { addKeep(d); return; }
    total += d.src.length + d.dst.length;
    blocks.push({ box: d.box, dir: d.dir, src: d.src, dst: d.dst });
  });
  if (data.blocks.length > 0 && valid === 0) throw new Error(`沒有任何一塊合格（${firstError}）`);
  return { blocks, keep, dropped, truncated };
}

// 交件時腳本宣告能收幾塊（0.14.4 起送 maxBlocks: 200）；沒宣告或不合法＝舊腳本（80）
function blockLimitOf(body) {
  const v = isPlainObject(body) ? body.maxBlocks : undefined;
  return Number.isInteger(v) && v >= 1 ? Math.min(v, MAX_BLOCKS) : LEGACY_MAX_BLOCKS;
}

// 使用者訊息（圖片之外的文字）：只有白名單數值
function buildImagePrompt({ width, height, targetLang }) {
  return [
    `請辨識這張圖片裡的文字，翻譯成「${LANG_NAMES[targetLang] || targetLang}」（targetLang = ${targetLang}），依照系統指示只輸出 JSON。`,
    `圖片大小：width=${width}, height=${height}（像素）。box 一律用這個像素座標系 [x1, y1, x2, y2]：0 ≤ x1 < x2 ≤ ${width}、0 ≤ y1 < y2 ≤ ${height}。`,
  ].join('\n');
}

// 文字框快取鍵：圖片內容雜湊＋目標語言＋模型＋提示詞版本＋思考開關（關著時不放鍵）
function imageCacheKey({ imageHash, targetLang, model, thinking = false }) {
  return makeKey({ task: TASK, model, promptVersion: PROMPT_VERSION, input: { imageHash, targetLang, thinking: thinking === true ? true : undefined } });
}

// 譯圖快取鍵：文字框快取鍵的內容再加 renderVersion（改了繪製方式只重做譯圖，文字框快取照用）
function imageRenderCacheKey({ imageHash, targetLang, model, thinking = false, renderVersion = imageRender.RENDER_VERSION }) {
  return makeKey({
    task: TASK, model, promptVersion: PROMPT_VERSION,
    input: { imageHash, targetLang, thinking: thinking === true ? true : undefined, renderVersion },
  });
}

// 進行中工作（同時在下載的同一張圖共用一次）的網址鍵：含 pageOrigin（不同來源帶的 Referer 不同，拿到的不一定是同一張）
const urlKeyOf = (url, pageOrigin) => sha256(`${pageOrigin || ''}\n${url}`);
// 帶內容的交件：鍵是內容雜湊（同一份位元組不管哪個網頁送來都是同一張圖）；前綴和網址鍵分開，兩種不會相撞
const contentKeyOf = (buf) => `content:${sha256(buf)}`;

// ---------------------------------------------------------------------------
// 對外錯誤
// ---------------------------------------------------------------------------

const PUBLIC_ERRORS = Object.freeze({
  CANCELLED: [undefined, '排隊中的翻譯已取消（用戶端已中斷連線）'],
  FEATURE_DISABLED: [403, '圖片翻譯已在設定裡關閉'],
  QUEUE_FULL: [503, '進行中的圖片翻譯太多了，請稍後再試'],
  SHUTTING_DOWN: [503, '伺服器正在關閉，不再接受翻譯'],
  ISOLATION_CHECK_FAILED: [503, '隔離自檢不通過，暫停翻譯（原因請看設定頁的「伺服器」分頁）'],
  IMAGE_URL_BLOCKED: [400, '圖片網址不允許（只接受公開網路上的 http／https 圖片）'],
  IMAGE_TOO_LARGE: [413, '圖片太大，無法翻譯'],
  IMAGE_UNSUPPORTED: [415, '不支援這張圖的格式（只支援 PNG、JPEG、GIF、WebP）'],
  IMAGE_FETCH_FAILED: [502, '抓不到這張圖'],
  IMAGE_FETCH_TIMEOUT: [504, '下載圖片超過時限'],
  TIMEOUT: [504, '圖片翻譯超過時限'],
  SPAWN_ERROR: [502, '無法啟動 claude'],
  CLAUDE_EXIT_ERROR: [502, 'claude 執行失敗'],
  // Claude Code 沒登入／找不到（plans/yakuru-claude-onboarding.md）：訊息固定，不帶 stderr 或 result 原文
  CLAUDE_NOT_LOGGED_IN: [503, NOT_LOGGED_IN_MESSAGE],
  CLAUDE_NOT_FOUND: [503, NOT_FOUND_MESSAGE],
  CLAUDE_ENVELOPE_ERROR: [502, 'claude 的輸出格式不正確'],
  INVALID_MODEL_JSON: [502, '模型回覆不是合法的 JSON'],
  SCHEMA_MISMATCH: [502, '模型回覆的格式不符合要求'],
  IMAGE_RENDER_UNAVAILABLE: [503, '無法產生譯圖：需要本機 Python 環境（%LOCALAPPDATA%\\Yakuru\\whisper-venv，含 opencv 與 pillow）'],
  IMAGE_RENDER_FAILED: [502, '產生譯圖失敗'],
  // 漫畫本機路線的翻譯（image.mangaTranslator＝google｜plamo，image-local.js）：Google／PLaMo 的錯誤碼照各自的表
  // （同 webpage.js／selection.js 的做法；PLAMO_PUBLIC 的 COMPONENT_MAINTENANCE 和下一行同狀態同訊息）
  ...PLAMO_PUBLIC,
  ...GOOGLE_PUBLIC,
  COMPONENT_MAINTENANCE: [503, '正在安裝或移除元件，請稍後再試'], // components.js 的維護鎖（安裝或移除 Python 環境／譯圖套件中）
  INTERNAL_ERROR: [500, '圖片翻譯發生內部錯誤'],
});
const PUBLIC_MARK = Symbol('yakuru.image.publicError');
const RECORDED = Symbol('yakuru.image.recorded'); // 已記過翻譯紀錄（共用的 claude 工作記一次）

// 任何錯誤 → 固定代碼＋固定訊息的新 Error（不沿用原本的 message、stack、cause）。已換過的原樣回傳。
// 不認得的代碼一律 INTERNAL_ERROR；那時記一行警告，只印錯誤類別與呼叫堆疊的位置（不印原本的訊息）。
// detail：下載錯誤的短標記（例如 status=404，不含網址），只給 log。
function publicError(err, log) {
  if (err && err[PUBLIC_MARK]) return err;
  const known = err && typeof err.code === 'string' && Object.prototype.hasOwnProperty.call(PUBLIC_ERRORS, err.code);
  const code = known ? err.code : 'INTERNAL_ERROR';
  if (!known && log) {
    const frames = String((err && err.stack) || '').split('\n').filter((l) => /^\s+at /.test(l)).join('\n');
    log.warn(`[yakuru] ${ts()} 警告：圖片翻譯未預期的錯誤（${(err && err.name) || typeof err}）${frames ? `\n${frames}` : ''}`);
  }
  const [status, message] = PUBLIC_ERRORS[code];
  const e = new Error(message);
  e.name = 'ImageTranslateError';
  e.code = code;
  if (status !== undefined) e.status = status;
  e.retried = Boolean(err && err.retried);
  Object.defineProperty(e, PUBLIC_MARK, { value: true });
  if (known && err && typeof err.reason === 'string' && /^[\w=:.-]{1,40}$/.test(err.reason)) {
    Object.defineProperty(e, 'detail', { value: err.reason });
  }
  return e;
}

const errorInfo = (pub) => ({ code: pub.code, message: pub.message });
// 給這一位等待者的結果（新物件）：保護框不送給腳本；超過這個腳本收得下的塊數（舊腳本 80）只給前面的並標 partial
const copyResult = (r, limit = MAX_BLOCKS) => {
  const out = {
    width: r.width, height: r.height,
    blocks: r.blocks.slice(0, limit).map((b) => ({ box: b.box.slice(), dir: b.dir, src: b.src, dst: b.dst })),
    rendered: r.rendered ? { mediaType: r.rendered.mediaType, base64: r.rendered.base64 } : null,
  };
  // render-v6：renderer 判定有塊沒畫上去（空框跳過、譯文畫不出，missed）也標 partial；回應不帶 missed 欄位
  // 漫畫路線（image-manga-v2）：框外還有台詞（unboxed）、有框和字對不上（cut，不擦不寫）的結果照寫快取，回應照樣標 partial；
  // 回應不帶 unboxed、cut 欄位
  if (r.partial === true || r.blocks.length > limit || r.missed > 0 || r.unboxed > 0 || r.cut > 0) out.partial = true;
  return out;
};

function hostOf(url) {
  try { return new URL(url).hostname || '-'; } catch { return '-'; }
}

// ---------------------------------------------------------------------------
// 每個佇列（＝每個伺服器實例、每個測試）一份的狀態
// ---------------------------------------------------------------------------

function createSemaphore(max) {
  let active = 0;
  const waiting = [];
  const pump = () => {
    while (active < max && waiting.length) {
      const w = waiting.shift();
      active += 1;
      let released = false;
      w.resolve(() => { if (released) return; released = true; active -= 1; pump(); });
    }
  };
  return {
    // 回 { promise（resolve 一個 release 函式）, cancel(err)（還在等時移出並 reject；回是否移出）}
    acquire() {
      let w;
      const promise = new Promise((resolve, reject) => { w = { resolve, reject }; });
      promise.catch(() => {});
      waiting.push(w);
      pump();
      const cancel = (err) => {
        const i = waiting.indexOf(w);
        if (i === -1) return false;
        waiting.splice(i, 1);
        w.reject(err);
        return true;
      };
      return { promise, cancel };
    },
    rejectAll(err) { for (const w of waiting.splice(0)) w.reject(err); },
    stats: () => ({ active, waiting: waiting.length }),
  };
}

// state = { jobs: Map<jobKey, entry>, claude: Map<譯圖快取鍵, rec>（同內容同設定共用的 claude＋render）,
//           dl: semaphore, render: semaphore, closed,
//           mangaFailed: 偵測失敗、漫畫畫法失敗過的圖（鍵＝圖片雜湊＋偵測版本，值＝'detect-failed'｜'render-failed'；
//                        只在這個行程的記憶體裡、有上限，重啟就重試） }
const stateByQueue = new WeakMap();
function getState(queue, signal) {
  let st = stateByQueue.get(queue);
  if (!st) {
    st = {
      jobs: new Map(), claude: new Map(), dl: createSemaphore(MAX_DOWNLOADS), render: createSemaphore(MAX_RENDERS), closed: false, hooked: false,
      mangaFailed: imageManga.createBoundedSet(imageManga.MANGA_FAIL_MEMORY),
    };
    stateByQueue.set(queue, st);
  }
  if (signal && !st.hooked) {
    st.hooked = true;
    const onShutdown = () => {
      st.closed = true;
      st.dl.rejectAll(Object.assign(new Error('shutdown'), { code: 'SHUTTING_DOWN' }));
      st.render.rejectAll(Object.assign(new Error('shutdown'), { code: 'SHUTTING_DOWN' }));
      for (const entry of st.jobs.values()) if (entry.dlCtl) entry.dlCtl.abort();
      for (const rec of st.claude.values()) rec.ctl.abort();
    };
    if (signal.aborted) onShutdown();
    else signal.addEventListener('abort', onShutdown, { once: true });
  }
  return st;
}

// 譯圖的形狀：PNG／JPEG、base64 非空且在上限內
function validRendered(r) {
  return isPlainObject(r) && RENDERED_TYPES.has(r.mediaType) && typeof r.base64 === 'string' && r.base64 !== ''
    && r.base64.length <= imageRender.MAX_OUTPUT_BASE64 && /^[A-Za-z0-9+/]+={0,2}$/.test(r.base64);
}

// 讀譯圖快取：文字框合格，且有文字時 rendered 合格、沒有文字時 rendered 是 null；否則當作沒有快取。
async function readCachedRender(cache, key, log) {
  const base = await readCachedResult(cache, key, log, true);
  if (!base) return null;
  return renderedFrom(base);
}

// readCachedResult(withRaw) 的結果 → 譯圖快取的內容（rendered 不合格回 null）
function renderedFrom(base) {
  const { rendered } = base.raw;
  if (base.blocks.length === 0 ? rendered !== null : !validRendered(rendered)) return null;
  const out = {
    width: base.width, height: base.height, blocks: base.blocks, keep: base.keep,
    rendered: rendered ? { mediaType: rendered.mediaType, base64: rendered.base64 } : null,
  };
  if (Number.isInteger(base.raw.missed) && base.raw.missed > 0) out.missed = base.raw.missed;   // render-v6：只收正整數
  return out;
}

// 讀漫畫譯圖快取：同 readCachedRender，另外帶回 unboxed（框外還有幾段台詞）與 cut（框和字對不上、沒擦沒寫的框數）——
// image-manga-v2 起這兩種照寫快取，回應標 partial。有給但不是 0 到上限的整數 → 當作沒有快取（同漫畫文字快取的驗證）。
// 沒有任何一塊（舊版在「一筆 say 都沒有」時寫的 rendered=null）→ 不算命中：現在這種頁退回一段式
// （同一組設定的漫畫文字快取裡沒有 say → no-say-cached）。
async function readCachedMangaRender(cache, key, log) {
  const base = await readCachedResult(cache, key, log, true);
  if (!base || base.blocks.length === 0) return null;
  const okCount = (v, max) => v === undefined || (Number.isInteger(v) && v >= 0 && v <= max);
  const u = base.raw.unboxed;
  const c = base.raw.cut;
  if (!okCount(u, imageManga.MAX_UNBOXED) || !okCount(c, imageManga.MAX_REGIONS)) return null;
  const out = renderedFrom(base);
  if (out && u > 0) out.unboxed = u;
  if (out && c > 0) out.cut = c;
  return out;
}

// 讀文字框快取：讀不到或內容不合格都當作沒有快取。回 { width, height, blocks, keep }（withRaw 時多 raw＝原始 data）或 null。
// 快取裡一律是內部物件格式（decodeImageOutput 的產物；部分結果不寫快取）。
async function readCachedResult(cache, key, log, withRaw = false) {
  let hit = null;
  try {
    hit = await cache.get(key);
  } catch (e) {
    log.warn(`[yakuru] ${ts()} 警告：讀取圖片翻譯快取失敗，當作沒有快取（${(e && e.code) || (e && e.name) || 'ERROR'}）`);
    return null;
  }
  if (!hit || !isPlainObject(hit.data)) return null;
  const { width, height } = hit.data;
  if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) return null;
  try {
    const inner = { blocks: hit.data.blocks };
    if (hit.data.keep !== undefined) inner.keep = hit.data.keep;
    const out = { width, height, ...validateImageOutput(inner, { width, height }) };
    if (withRaw) out.raw = hit.data;
    return out;
  } catch {
    return null;
  }
}

function moveSameToKeep(cached, targetLang) {
  if (!cached) return cached;
  const blocks = [];
  const keep = [...cached.keep];
  for (const b of cached.blocks) {
    if (isSameDst(b.dst, targetLang)) keep.push({ box: b.box, dir: b.dir });
    else blocks.push(b);
  }
  return { ...cached, blocks, keep: keep.slice(0, MAX_KEEP) };
}

// 讀快取的共用部分：讀不到、讀失敗都回 null（失敗記一行警告，同 readCachedResult）
async function readCacheData(cache, key, log) {
  let hit = null;
  try {
    hit = await cache.get(key);
  } catch (e) {
    log.warn(`[yakuru] ${ts()} 警告：讀取圖片翻譯快取失敗，當作沒有快取（${(e && e.code) || (e && e.name) || 'ERROR'}）`);
    return null;
  }
  return hit && isPlainObject(hit.data) ? hit.data : null;
}

// 讀路線快取：內容剛好是 { manga:false } 才算（記著「這張圖不是漫畫」）；其他一律當作沒有紀錄
async function readCachedRoute(cache, key, log) {
  const data = await readCacheData(cache, key, log);
  return Boolean(data && data.manga === false && Object.keys(data).length === 1);
}

// 讀漫畫文字快取：{ route:'manga', width, height, regions, items:[[id,src,dst,cat]], unboxed }，
// 用和模型回覆相同的驗證（validateRegions＋decodeMangaOutput）；有任何一筆不合格、缺編號（＝部分結果，本來就不會寫）、
// unboxed 不是 0 到 MAX_UNBOXED 的整數、寬高和這張圖不同 → 當作沒有快取。回 { regions, items, unboxed } 或 null。
// unboxed>0（框外還有台詞）照收：偵測版本不變時框不會變，重翻也補不上框外的字（回應照樣標 partial）。
async function readCachedMangaText(cache, key, { width, height }, log) {
  const data = await readCacheData(cache, key, log);
  if (!data || data.route !== 'manga' || data.width !== width || data.height !== height || !Array.isArray(data.items)) return null;
  try {
    const regions = imageManga.validateRegions(data.regions, { width, height });
    const out = imageManga.decodeMangaOutput({ items: data.items, unboxed: data.unboxed }, regions);
    if (out.dropped > 0 || out.missing > 0) return null;
    return { regions, items: out.items, unboxed: out.unboxed };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// 一份共用工作
// ---------------------------------------------------------------------------

// entry = { key, stage, settled, waiters: Set, dlWait, dlCtl, claudeRec, desc }
//   stage：'start'（等自檢／讀快取）｜'wait-dl'｜'downloading'｜'wait-claude'（等共用的 claude＋render，細節看 rec.phase）
// 整段不丟出、不留未處理的拒絕；結算給等待者的錯誤一律是 publicError。
async function runImageJob(entry, ctx) {
  const { req, model, thinking, history, log, ensureIsolation, fetchImageFn, state, cache, renderer } = ctx;
  const t0 = Date.now();
  const d = entry.desc;
  // d.route：走漫畫路線時是 'manga'（log 多一個 route=manga、紀錄多一個 route 欄位）；一段式不設，log 和紀錄和以前逐字相同
  const line = (result, extra = '') => `task=${TASK} ${routeTag(d)}model=${model} urlHost=${d.host} bytes=${d.bytes} dims=${d.dims} blocks=${d.blocks} ${extra}result=${result} src=${d.src}`;
  const record = (row) => history.add({ task: TASK, model, count: d.blocks === '-' ? 0 : d.blocks, ...routeRow(d), ...row });
  const settleCached = (result) => {
    d.blocks = result.blocks.length;
    d.dims = `${result.width}x${result.height}`;
    const durationMs = Date.now() - t0;
    log.info(`[yakuru] ${ts()} 圖片翻譯 ${line('ok', `cached=true durationMs=${durationMs} `)}`);
    record({ durationMs, cached: true, retried: false, ok: true });
    settleEntry(state.jobs, entry, true, { result, cached: true, retried: false, durationMs });
  };
  try {
    // 自檢不過連快取也不給。本機路線不用 Claude（沒裝、沒登入也能翻）：不檢查
    if (ensureIsolation && !ctx.local) await ensureIsolation();
    if (entry.settled) return;

    // ① 等下載名額 → 下載（不記「網址 → 內容」：同網址換了內容時一定拿到新內容）（關機時的中止只管得到當下已存在的下載：之後才走到這裡的一律不開始）
    //    帶內容的交件略過下載：直接解標頭，宣告的格式和內容不符＝格式錯誤
    const shuttingDown = () => Object.assign(new Error('shutdown'), { code: 'SHUTTING_DOWN' });
    if (state.closed) throw shuttingDown();
    let img;
    let header;
    let downloadMs = 0;
    if (ctx.content) {
      img = { buffer: ctx.content };
      ctx.content = null;
      header = parseImageHeader(img.buffer);
      if (header.mediaType !== req.mediaType) throw Object.assign(new Error('mediaType mismatch'), { code: 'IMAGE_UNSUPPORTED', reason: 'content-type' });
    } else {
      entry.stage = 'wait-dl';
      entry.dlWait = state.dl.acquire();
      let release;
      try { release = await entry.dlWait.promise; } finally { entry.dlWait = null; }
      try {
        if (entry.settled) return;
        if (state.closed) throw shuttingDown();
        entry.stage = 'downloading';
        entry.dlCtl = new AbortController();
        const dlStart = Date.now();
        img = await fetchImageFn(req.url, { pageOrigin: req.pageOrigin, signal: entry.dlCtl.signal });
        downloadMs = Date.now() - dlStart;
        if (entry.settled) return;
        if (!img || !Buffer.isBuffer(img.buffer)) throw Object.assign(new Error('fetchImage 回傳格式不對'), { code: 'INTERNAL_ERROR' });
        header = parseImageHeader(img.buffer); // 寬高與格式以實際位元組為準
      } catch (err) {
        if (err && err.code === 'IMAGE_FETCH_ABORTED') throw Object.assign(new Error('aborted'), { code: state.closed ? 'SHUTTING_DOWN' : 'CANCELLED' });
        throw err;
      } finally {
        release();
        entry.dlCtl = null;
        entry.stage = 'start'; // 下載完、還沒排隊：取消時看 entry.settled
      }
    }
    d.bytes = img.buffer.length;
    d.dims = `${header.width}x${header.height}`;
    imageRender.inspectRenderable(img.buffer, header); // render 不了的圖（太大、動圖、EXIF 要旋轉）不呼叫 claude
    const keyArgs = { imageHash: sha256(img.buffer), targetLang: req.targetLang, model, thinking };
    // 本機路線（image.manga 開著且 image.mangaEngine＝'local'，image-local.js）：一定在裡面結算（翻好、沒字、失敗、取消），
    // 下面全是 Claude 的路線，不可以走到
    if (ctx.local) {
      await imageLocal.runLocalRoute(entry, ctx, { buffer: img.buffer, header, imageHash: keyArgs.imageHash, t0, downloadMs, hooks: LOCAL_HOOKS });
      return;
    }
    const renderKey = imageRenderCacheKey(keyArgs);

    // 漫畫路線（image.manga 開著）：結算了（快取命中、翻好、失敗、取消）就結束；回 false＝這次走下面的一段式
    if (ctx.manga && await runMangaRoute(entry, ctx, { buffer: img.buffer, header, keyArgs, t0, downloadMs, line, settleCached })) return;
    if (entry.settled) return;

    // ② 用內容雜湊查譯圖快取（同網址再按、不同網址同一張圖都會命中：不呼叫 claude、不 render）
    const hit = await readCachedRender(cache, renderKey, log);
    if (entry.settled) return;
    if (hit) { settleCached(hit); return; }

    // ③ 同內容同設定正在做 → 接上；否則讀文字框快取，新開一份（claude 或文字框快取 → render）
    let rec = state.claude.get(renderKey);
    if (!rec) {
      // 維護中（安裝或移除 Python 環境／譯圖套件）：還沒呼叫 claude 就擋下，不白花一次
      if (ctx.maintenance && ctx.maintenance()) throw Object.assign(new Error('maintenance'), { code: 'COMPONENT_MAINTENANCE' });
      if (!renderer.available()) throw Object.assign(new Error('no renderer'), { code: 'IMAGE_RENDER_UNAVAILABLE', reason: 'no-interpreter' });
      const cachedBlocks = moveSameToKeep(await readCachedResult(cache, imageCacheKey(keyArgs), log), req.targetLang);
      if (entry.settled) return;
      rec = state.claude.get(renderKey);
      if (!rec) rec = startShared({ ...ctx, renderKey, blocksKey: imageCacheKey(keyArgs), cachedBlocks, buffer: img.buffer, header, desc: { ...d } });
    }
    rec.count += 1;
    entry.stage = 'wait-claude';
    entry.claudeRec = rec;
    img = null; // 之後只剩共用工作自己留的原圖
    const value = await rec.promise;
    if (entry.settled) return;
    d.blocks = value.result.blocks.length;
    // 各階段耗時（0.14.4 修訂 5）：下載、排隊（等 claude 名額）、claude、render（沒做的階段是 0）
    const tm = value.timing || {};
    const stages = `downloadMs=${downloadMs} queueMs=${tm.queueMs || 0} claudeMs=${tm.claudeMs || 0} renderMs=${tm.renderMs || 0} `;
    const missed = value.result.missed > 0 ? value.result.missed : 0;
    const part = value.result.partial || missed ? `partial=true ${missed ? `missed=${missed} ` : ''}` : '';
    log.info(`[yakuru] ${ts()} 圖片翻譯 ${line('ok', `cached=${value.cached} durationMs=${Date.now() - t0} retried=${value.retried} ${stages}${part}`)}`);
    settleEntry(state.jobs, entry, true, value);
  } catch (err) {
    const pub = publicError(err, log);
    if (pub.code !== 'CANCELLED' && !entry.settled) {
      try {
        const detail = pub.detail ? ` detail=${pub.detail}` : '';
        log.info(`[yakuru] ${ts()} 圖片翻譯 ${line(pub.code, `cached=false durationMs=${Date.now() - t0} `)}${detail}`);
        if (!pub[RECORDED]) record({ durationMs: Date.now() - t0, cached: false, retried: false, ok: false, error: errorInfo(pub) });
      } catch { /* 記錄失敗也要結算 */ }
    }
    settleEntry(state.jobs, entry, false, pub);
  } finally {
    if (!entry.settled) settleEntry(state.jobs, entry, false, publicError({ code: 'INTERNAL_ERROR' }));
  }
}

// log 與紀錄的路線標記：漫畫路線 'route=manga '／{ route:'manga' }；一段式是空的（log 與紀錄和以前逐字相同）
const routeTag = (d) => (d && d.route ? `route=${d.route} ` : '');
const routeRow = (d) => (d && d.route ? { route: d.route } : {});

// claude 階段（一段式與漫畫路線共用）：urgent 排隊 → 隔離自檢 → runClaude（逾時、思考開關、取消都看 rec.ctl）→ finish(res, start)
// 解碼、寫快取、記結束的 log，回 finish 的值。失敗：最後一位等待者取消不記紀錄；其餘記一筆紀錄並標 RECORDED，丟 publicError。
// image：回 { mediaType, base64 } 的函式（輪到才編 base64，排隊期間不多佔記憶體）。
function enqueueClaude(ctx, rec, { desc, timing, stopped, prompt, systemPrompt, image, validate, finish }) {
  const { model, thinking, timeoutMs, store, queue, history, log, ensureIsolation, runClaude, claudeOptions, state } = ctx;
  const enqueuedAt = Date.now();
  return queue.enqueue(async () => {
    rec.phase = 'claude';
    const start = Date.now();
    timing.queueMs = start - enqueuedAt;
    const q = queue.getStats();
    log.info(`[yakuru] ${ts()} 翻譯開始 task=${TASK} ${routeTag(desc)}model=${model} urlHost=${desc.host} bytes=${desc.bytes} dims=${desc.dims} cached=false active=${q.active} pending=${q.pending}`);
    try {
      if (rec.ctl.signal.aborted) throw stopped();
      if (ensureIsolation) await ensureIsolation(); // 排隊期間自檢結果可能已改變
      if (rec.ctl.signal.aborted) throw stopped();
      const signals = [rec.ctl.signal];
      if (claudeOptions.signal) signals.push(claudeOptions.signal);
      const runOpts = {
        ...claudeOptions,
        prompt,
        model,
        timeoutMs,
        config: store.get(), // 只用來解析 claude 啟動方式
        validate,
        systemPrompt,
        image: image(),
      };
      if (!thinking) runOpts.env = { ...claudeOptions.env, ...THINKING_OFF_ENV };
      runOpts.signal = signals.length > 1 ? AbortSignal.any(signals) : signals[0];
      const res = await runClaude(runOpts);
      if (rec.ctl.signal.aborted) throw stopped();   // 回來時已經取消（取消與完成競態）：丟掉、不寫快取
      return await finish(res, start);
    } catch (err) {
      const cancelled = rec.ctl.signal.aborted && !state.closed;
      const pub = publicError(rec.ctl.signal.aborted ? stopped() : err, log);
      const durationMs = Date.now() - start;
      log.info(`[yakuru] ${ts()} 翻譯結束 task=${TASK} ${routeTag(desc)}model=${model} urlHost=${desc.host} bytes=${desc.bytes} dims=${desc.dims} durationMs=${durationMs} result=${pub.code} retried=${pub.retried}`);
      if (!cancelled) {   // 使用者放棄（最後一位等待者取消）不算失敗
        history.add({ task: TASK, model, count: 0, ...routeRow(desc), durationMs, cached: false, retried: pub.retried, ok: false, error: errorInfo(pub) });
        Object.defineProperty(pub, RECORDED, { value: true });
      }
      throw pub;
    }
  }, { urgent: true });
}

// 畫圖階段（一段式與漫畫路線共用）：等 render 名額 → run(signal)（呼叫器，可用 rec.ctl 中止）→ 記一行 log，回呼叫器的結果。
// 失敗時替整條管線記一筆紀錄（取消、關機不記）；pipe＝{ start, claudeRan, retried }（整條管線的起點與 claude 階段的結果）。
// count：log 的 blocks=（要畫的塊數）；statsText(stats)：log 結尾的計數。
// soft(pub)：回 true 的失敗只記 log、不記紀錄（呼叫端接著改走別的路，紀錄由那條路記）；一段式不傳。
async function renderStage(ctx, rec, { desc, timing, stopped, count, pipe, run, statsText, soft }) {
  const { model, history, log, state } = ctx;
  rec.phase = 'wait-render';
  rec.renderWait = state.render.acquire();
  let release;
  try { release = await rec.renderWait.promise; } finally { rec.renderWait = null; }
  const start = Date.now();
  const rline = (result) => `task=${TASK} ${routeTag(desc)}model=${model} urlHost=${desc.host} dims=${desc.dims} blocks=${count} durationMs=${Date.now() - start} result=${result}`;
  try {
    if (rec.ctl.signal.aborted) throw stopped();
    rec.phase = 'rendering';
    const out = await run(rec.ctl.signal);
    timing.renderMs = Date.now() - start;
    log.info(`[yakuru] ${ts()} 譯圖 ${rline('ok')} outBytes=${Math.floor((out.base64.length * 3) / 4)}${statsText(out.stats || {})}`);
    return out;
  } catch (err) {
    const pub = publicError(rec.ctl.signal.aborted ? stopped() : err, log);
    if (pub.code !== 'CANCELLED' && pub.code !== 'SHUTTING_DOWN') {
      log.info(`[yakuru] ${ts()} 譯圖 ${rline(pub.code)}${pub.detail ? ` detail=${pub.detail}` : ''}`);
      if (soft && !rec.ctl.signal.aborted && soft(pub)) throw pub;
      history.add({ task: TASK, model, count: 0, ...routeRow(desc), durationMs: Date.now() - pipe.start, cached: !pipe.claudeRan, retried: pipe.retried, ok: false, error: errorInfo(pub) });
      Object.defineProperty(pub, RECORDED, { value: true });
    }
    throw pub;
  } finally {
    release();
  }
}

// rec 登記進 state.claude，結束時自己移除
function registerRec(state, rec) {
  rec.promise.catch(() => {});
  state.claude.set(rec.key, rec);
  const drop = () => { if (state.claude.get(rec.key) === rec) state.claude.delete(rec.key); };
  rec.promise.then(drop, drop);
  return rec;
}

// 漫畫本機路線（image-local.js）用的接點：快取讀取與驗證、共用工作登記、對外錯誤與紀錄標記都沿用這裡的同一份
const LOCAL_HOOKS = Object.freeze({
  readCacheData, readCachedResult, renderedFrom, registerRec, errorInfo,
  publicError: (err, log) => publicError(err, log),
  markRecorded: (pub) => { if (!pub[RECORDED]) Object.defineProperty(pub, RECORDED, { value: true }); },
  isRecorded: (pub) => Boolean(pub && pub[RECORDED]),
});

// 同內容同設定共用的一份「claude（或文字框快取）→ render」。回 rec：
//   { key, count, phase, job, ctl, renderWait, promise }
//   phase：'wait-claude'（claude 排隊中）｜'claude'（claude 執行中）｜'wait-render'｜'rendering'
//   promise 成功值 { result: { width, height, blocks, keep, rendered, partial? }, cached（沒有呼叫 claude）, retried, durationMs,
//   timing: { queueMs, claudeMs, renderMs } }；失敗丟 publicError（已記過紀錄的帶 RECORDED）。rec 結束時自己從 state.claude 移除。
//   rec.ctl：中止這份工作（最後一位等待者取消、伺服器關機）——claude 執行中也中止（claude 的 AbortSignal）。
//   部分結果（有丟棄或截斷的塊）照常 render、回傳，但兩種快取都不寫（下次重試）。
function startShared(ctx) {
  const {
    req, model, cache, history, log, claudeOptions, state,
    renderer, renderKey, blocksKey, cachedBlocks, header, desc,
  } = ctx;
  let { buffer } = ctx;
  const { width, height, mediaType } = header;
  const rec = { key: renderKey, count: 0, phase: 'wait-claude', job: null, ctl: new AbortController(), renderWait: null, promise: null };
  const stopped = () => Object.assign(new Error('stopped'), { code: state.closed ? 'SHUTTING_DOWN' : 'CANCELLED' });
  const timing = { queueMs: 0, claudeMs: 0, renderMs: 0 };

  const claudeJob = () => enqueueClaude(ctx, rec, {
    desc, timing, stopped,
    prompt: buildImagePrompt({ width, height, targetLang: req.targetLang }),
    systemPrompt: loadSystemPrompt(),
    image: () => ({ mediaType, base64: buffer.toString('base64') }),
    // 唯一解碼點：精簡陣列 → 內部物件。原始回覆非空卻一塊都不合格、或結構壞掉才丟錯（走重試）
    validate: (data) => { decodeImageOutput(data, { width, height }, req.targetLang); },
    finish: async (res, start) => {
      let out;
      try { out = decodeImageOutput(res.data, { width, height }, req.targetLang); } catch {
        throw Object.assign(new Error('輸出不符合格式'), { code: 'SCHEMA_MISMATCH', retried: res.retried });
      }
      const partial = out.dropped > 0 || out.truncated > 0;
      const result = { width, height, blocks: out.blocks, keep: out.keep };
      if (partial) {
        result.partial = true;   // 部分結果不寫快取：下次重新呼叫 claude
      } else {
        try {
          await cache.set(blocksKey, { task: TASK, model, promptVersion: PROMPT_VERSION, data: { width, height, blocks: out.blocks, keep: out.keep } });
        } catch (e) {
          log.warn(`[yakuru] ${ts()} 警告：寫入圖片翻譯快取失敗（${(e && e.code) || (e && e.name) || 'ERROR'}）`);
        }
      }
      const durationMs = Date.now() - start;
      timing.claudeMs = durationMs;
      const counts = `${out.keep.length ? ` kept=${out.keep.length}` : ''}${partial ? ` dropped=${out.dropped} truncated=${out.truncated}` : ''}`;
      log.info(`[yakuru] ${ts()} 翻譯結束 task=${TASK} model=${model} urlHost=${desc.host} bytes=${desc.bytes} dims=${desc.dims} blocks=${result.blocks.length}${counts} durationMs=${durationMs} result=ok retried=${res.retried}${formatUsage(res.rawEnvelope)}`);
      return { result, retried: res.retried }; // 紀錄等整條管線（含 render）結算時才寫一筆
    },
  });

  // 產生譯圖：等 render 名額 → 呼叫器（可用 rec.ctl 中止）。失敗時替整條管線記一筆紀錄（取消、關機不記）
  const renderStep = async (blocks, keep, pipe) => {
    const out = await renderStage(ctx, rec, {
      desc, timing, stopped, count: blocks.length, pipe,
      run: (signal) => renderer.render({
        buffer, mediaType, width, height, blocks, keep, targetLang: req.targetLang, signal, track: claudeOptions.track,
        ...(ctx.maintenance ? { blocked: ctx.maintenance } : {}),
      }),
      statsText: (s) => Object.entries(s).filter(([k]) => k !== 'blocks').map(([k, v]) => ` ${k}=${v}`).join(''),
    });
    const missed = out.stats && Number.isInteger(out.stats.missed) && out.stats.missed > 0 ? out.stats.missed : 0;
    return { rendered: { mediaType: out.mediaType, base64: out.base64 }, missed };
  };

  rec.promise = (async () => {
    const start = Date.now();
    let blocks;
    let keep;
    let partial = false;
    let retried = false;
    let claudeRan = false;
    if (cachedBlocks) {
      ({ blocks, keep } = cachedBlocks);
    } else {
      rec.job = claudeJob();
      const v = await rec.job.promise;
      ({ blocks, keep } = v.result);
      partial = v.result.partial === true;
      ({ retried } = v);
      claudeRan = true;
    }
    if (rec.ctl.signal.aborted) throw stopped();
    // 只有譯文塊才需要畫；全是同文塊（或空的）＝沒有要翻的字
    const step = blocks.length ? await renderStep(blocks, keep, { start, claudeRan, retried }) : null;
    const result = { width, height, blocks, keep, rendered: step ? step.rendered : null };
    // render-v6：renderer 判定有塊沒畫上去（missed）——和 Claude 那層的 partial 分開：重試結果一樣，譯圖快取照寫並記住
    if (step && step.missed > 0) result.missed = step.missed;
    buffer = null;
    if (partial) {
      result.partial = true;   // 部分結果不寫譯圖快取
    } else {
      try {
        await cache.set(renderKey, { task: TASK, model, promptVersion: PROMPT_VERSION, data: result });
      } catch (e) {
        log.warn(`[yakuru] ${ts()} 警告：寫入譯圖快取失敗（${(e && e.code) || (e && e.name) || 'ERROR'}）`);
      }
    }
    const durationMs = Date.now() - start;
    history.add({ task: TASK, model, count: blocks.length, durationMs, cached: !claudeRan, retried, ok: true }); // 整條管線一筆
    return { result, cached: !claudeRan, retried, durationMs, timing: { ...timing } };
  })();
  return registerRec(state, rec);
}

// ---------------------------------------------------------------------------
// 漫畫路線（plans/yakuru-manga-two-stage.md「流程」第 2–9 步）
// ---------------------------------------------------------------------------

// 走漫畫路線（runImageJob 在一段式的譯圖快取之前呼叫）。回 true＝這份工作已經結算（漫畫譯圖快取命中、翻好、失敗）或已取消；
// false＝這次走一段式（路線快取記著「不是漫畫」、偵測說不是、Claude 讀完一筆 say 都沒有、偵測或漫畫畫法失敗——
// 含這個行程裡失敗過的圖、維護中、沒有 Python）。
// 失敗時丟出（runImageJob 照一段式的方式記 log 與紀錄）。
async function runMangaRoute(entry, ctx, { buffer, header, keyArgs, t0, downloadMs, line, settleCached }) {
  const { state, cache, log, renderer, model } = ctx;
  const d = entry.desc;
  const mKeys = { ...keyArgs, detector: imageManga.DETECT_VERSION };
  const renderKey = imageManga.mangaRenderCacheKey(mKeys);
  const oneStage = (reason, extra = '') => {
    delete d.route;
    log.info(`[yakuru] ${ts()} 圖片翻譯路線 task=${TASK} model=${model} urlHost=${d.host} dims=${d.dims} route=one-stage reason=${reason}${extra}`);
    entry.stage = 'start';
    entry.claudeRec = null;
    return entry.settled;
  };

  // ② 漫畫譯圖快取（命中：不跑任何 Python、不呼叫 claude）
  const hit = await readCachedMangaRender(cache, renderKey, log);
  if (entry.settled) return true;
  if (hit) { d.route = 'manga'; settleCached(hit); return true; }

  // ③ 路線快取：記著「這張圖不是漫畫」→ 一段式
  const routeKey = imageManga.mangaRouteCacheKey(mKeys);
  const notManga = await readCachedRoute(cache, routeKey, log);
  if (entry.settled) return true;
  if (notManga) return oneStage('route-cached');

  // ④ 這個行程裡偵測失敗或漫畫畫法失敗過的圖 → 一段式（不再重跑偵測；重啟就重試）
  const failKey = `${keyArgs.imageHash}|${imageManga.DETECT_VERSION}`;
  const failed = state.mangaFailed.get(failKey);
  if (failed) return oneStage(`${failed}-before`);

  // ⑤ 同內容同設定的漫畫工作正在做 → 接上；否則讀漫畫文字快取，新開一份（偵測 → claude → 畫圖；文字快取命中就只畫圖）
  let rec = state.claude.get(renderKey);
  if (!rec) {
    // 維護中、沒有 Python：這次走一段式——一段式先查它自己的譯圖快取（升級前翻過的照樣回），沒有快取才在它原本的位置丟同樣的錯
    if (ctx.maintenance && ctx.maintenance()) return oneStage('maintenance');
    if (!renderer.available()) return oneStage('no-interpreter');
    const textKey = imageManga.mangaCacheKey(mKeys);
    const cachedText = await readCachedMangaText(cache, textKey, header, log);
    if (entry.settled) return true;
    rec = state.claude.get(renderKey);
    // 讀快取的空檔裡別的請求可能剛把這張圖記成失敗過（它的工作已結束、不在 state.claude）
    if (!rec && state.mangaFailed.has(failKey)) return oneStage(`${state.mangaFailed.get(failKey)}-before`);
    if (!rec) rec = startManga({ ...ctx, renderKey, textKey, routeKey, failKey, cachedText, buffer, header, desc: { ...d, route: 'manga' } });
  }
  rec.count += 1;
  entry.stage = 'wait-claude';
  entry.claudeRec = rec;
  d.route = 'manga';
  const value = await rec.promise;
  if (entry.settled) return true;
  if (value.fallback) return oneStage(value.fallback, `${value.why ? ` why=${value.why}` : ''}${value.detail ? ` detail=${value.detail}` : ''}`);
  d.blocks = value.result.blocks.length;
  const tm = value.timing || {};
  const stages = `downloadMs=${downloadMs} detectMs=${tm.detectMs || 0} queueMs=${tm.queueMs || 0} claudeMs=${tm.claudeMs || 0} renderMs=${tm.renderMs || 0} `;
  const missed = value.result.missed > 0 ? value.result.missed : 0;
  const unboxed = value.result.unboxed > 0 ? value.result.unboxed : 0;
  const cut = value.result.cut > 0 ? value.result.cut : 0;
  const part = value.result.partial || missed || unboxed || cut
    ? `partial=true ${missed ? `missed=${missed} ` : ''}${unboxed ? `unboxed=${unboxed} ` : ''}${cut ? `cut=${cut} ` : ''}` : '';
  log.info(`[yakuru] ${ts()} 圖片翻譯 ${line('ok', `cached=${value.cached} durationMs=${Date.now() - t0} retried=${value.retried} regions=${value.regions} ${stages}${part}`)}`);
  settleEntry(state.jobs, entry, true, value);
  return true;
}

// 同內容同設定共用的一份漫畫工作「偵測（或漫畫文字快取）→ claude → 漫畫畫法」。回 rec（形狀同 startShared，abortEntry 照樣用）：
//   phase：'wait-detect'（等 render 名額）｜'detecting'（偵測行程）｜'wait-claude'｜'claude'｜'wait-render'｜'rendering'
//   偵測佔 state.render 名額（和畫圖共用，server.js 的「有 render 在跑就不能維護元件」不用改）；取消／關機時 rec.ctl 結束偵測行程。
//   promise 成功值：
//   - 這次走一段式：{ fallback:'not-manga'（已寫路線快取）｜'no-say'（Claude 讀完一筆 say 都沒有；回覆完整才寫漫畫文字快取）
//     ｜'no-say-cached'（漫畫文字快取裡沒有 say）｜'detect-failed'（不記路線）｜'render-failed'（漫畫畫法失敗；不記路線）,
//     why?（not-manga 的原因）, detail?（render-failed 的原因代碼）}。偵測或畫法失敗時記進 state.mangaFailed
//     （IMAGE_RENDER_UNAVAILABLE＝沒有直譯器、缺套件這類環境問題不記：裝好之後同一張圖不用等重啟）
//   - 漫畫：{ result: { width, height, blocks, keep:[], rendered, partial?, missed? }, regions, cached（沒有呼叫 claude）, retried,
//     durationMs, timing: { detectMs, queueMs, claudeMs, renderMs } }
//   失敗丟 publicError（已記過紀錄的帶 RECORDED）。
//   partial（不寫漫畫文字快取與漫畫譯圖快取）：有筆被丟、claude 漏了偵測到的編號、畫圖時重跑的偵測和這次的框對不上
//   （後者只不寫譯圖快取）。只是 unboxed>0（框外還有台詞）或有 cut（框和字對不上，那些框不擦不寫）：兩把快取照寫、
//   內容帶 unboxed／cut，回應標 partial（命中時也是）。
//   畫法判定放不下或畫不出的塊（missed，tooLong／unrenderable）：同一段式 render-v6，重試結果一樣 → 譯圖快取照寫並記住、回應標 partial。
const NO_FALLBACK = new Set(['CANCELLED', 'SHUTTING_DOWN', 'COMPONENT_MAINTENANCE']);   // 漫畫畫法遇到這些不退回一段式
const ENV_FAILURE = 'IMAGE_RENDER_UNAVAILABLE';   // 沒有直譯器、缺套件：這次退回一段式，但不記成這張圖失敗過
function startManga(ctx) {
  const {
    req, model, cache, history, log, claudeOptions, state, mangaParts,
    renderKey, textKey, routeKey, failKey, cachedText, header, desc,
  } = ctx;
  let { buffer } = ctx;
  const { width, height, mediaType } = header;
  const rec = { key: renderKey, count: 0, phase: cachedText ? 'wait-render' : 'wait-detect', job: null, ctl: new AbortController(), renderWait: null, promise: null };
  const stopped = () => Object.assign(new Error('stopped'), { code: state.closed ? 'SHUTTING_DOWN' : 'CANCELLED' });
  const timing = { detectMs: 0, queueMs: 0, claudeMs: 0, renderMs: 0 };
  const tag = `task=${TASK} route=manga model=${model} urlHost=${desc.host} dims=${desc.dims}`;

  // 偵測：等 render 名額 → 偵測行程。回偵測結果；失敗（含逾時、版本不符、輸出不合）回 null＝這次走一段式。
  // 取消／關機（rec.ctl）、維護鎖照樣丟出。detectFailCode：失敗時的錯誤碼（決定要不要記成失敗過）
  let detectFailCode = null;
  const detectStep = async () => {
    rec.phase = 'wait-detect';
    rec.renderWait = state.render.acquire();
    let release;
    try { release = await rec.renderWait.promise; } finally { rec.renderWait = null; }
    const start = Date.now();
    try {
      if (rec.ctl.signal.aborted) throw stopped();
      rec.phase = 'detecting';
      const det = await mangaParts.detector.detect({
        buffer, mediaType, width, height, signal: rec.ctl.signal, track: claudeOptions.track,
        ...(ctx.maintenance ? { blocked: ctx.maintenance } : {}),
      });
      timing.detectMs = Date.now() - start;
      const count = det.manga ? ` regions=${det.regions.length}` : '';
      log.info(`[yakuru] ${ts()} 漫畫偵測 ${tag} durationMs=${timing.detectMs} result=${det.manga ? 'manga' : 'not-manga'}${det.why ? ` why=${det.why}` : ''}${count}${det.ms !== null && det.ms !== undefined ? ` detectorMs=${det.ms}` : ''}`);
      return det;
    } catch (err) {
      timing.detectMs = Date.now() - start;
      if (rec.ctl.signal.aborted) throw stopped();
      if (err && err.code === 'COMPONENT_MAINTENANCE') throw err;
      detectFailCode = err && err.code;
      const reason = err && typeof err.reason === 'string' ? err.reason : ((err && err.code) || 'ERROR');
      log.info(`[yakuru] ${ts()} 漫畫偵測 ${tag} durationMs=${timing.detectMs} result=failed detail=${/^[\w=:.-]{1,40}$/.test(reason) ? reason : 'ERROR'}`);
      return null;
    } finally {
      release();
    }
  };

  // claude：圖＝標號圖、系統提示 image-manga-v2、使用者訊息多一個編號個數；解碼 decodeMangaOutput
  //   （譯文帶換欄記號「|」：文字快取與送給畫法的保留，給腳本的 blocks 由 mangaBlocks 拿掉）
  const claudeJob = (det) => enqueueClaude(ctx, rec, {
    desc, timing, stopped,
    prompt: imageManga.buildMangaPrompt({ width, height, targetLang: req.targetLang, langName: LANG_NAMES[req.targetLang], count: det.regions.length }),
    systemPrompt: loadMangaSystemPrompt(),
    image: () => ({ mediaType: det.marked.mediaType, base64: det.marked.base64 }),
    validate: (data) => { imageManga.decodeMangaOutput(data, det.regions); },
    finish: async (res, start) => {
      let out;
      try { out = imageManga.decodeMangaOutput(res.data, det.regions); } catch {
        throw Object.assign(new Error('輸出不符合格式'), { code: 'SCHEMA_MISMATCH', retried: res.retried });
      }
      // 丟筆、漏編號＝Claude 那層的部分結果：兩把漫畫快取都不寫（下次重新呼叫）。只是 unboxed>0（框外還有台詞）照寫、
      // 內容帶 unboxed——偵測版本不變時框不會變，重翻也補不上框外的字；回應照樣標 partial。
      // 一筆 say 都沒有的完整回覆也照寫：這份文字快取就是「這張圖在這組翻譯設定下沒有台詞框」的紀錄
      // （鍵含目標語言、模型、思考、提示版本、偵測版本），之後讀到就直接退回一段式（rec.promise）
      const partial = out.dropped > 0 || out.missing > 0;
      const says = out.items.filter((it) => it.cat === 'say').length;
      if (!partial) {
        const data = {
          route: 'manga', width, height, regions: det.regions,
          items: out.items.map((it) => [it.id, it.src, it.dst, it.cat]), unboxed: out.unboxed,
        };
        try {
          await cache.set(textKey, { task: TASK, model, promptVersion: imageManga.MANGA_PROMPT_VERSION, data });
        } catch (e) {
          log.warn(`[yakuru] ${ts()} 警告：寫入圖片翻譯快取失敗（${(e && e.code) || (e && e.name) || 'ERROR'}）`);
        }
      }
      const durationMs = Date.now() - start;
      timing.claudeMs = durationMs;
      const cuts = out.items.filter((it) => it.cat === 'cut').length;
      const counts = ` items=${out.items.length} say=${says}${partial || out.unboxed > 0 || cuts > 0 ? ` dropped=${out.dropped} missing=${out.missing} unboxed=${out.unboxed} cut=${cuts}` : ''}`;
      log.info(`[yakuru] ${ts()} 翻譯結束 ${tag} bytes=${desc.bytes}${counts} durationMs=${durationMs} result=ok retried=${res.retried}${formatUsage(res.rawEnvelope)}`);
      return { items: out.items, partial, unboxed: out.unboxed, retried: res.retried };
    },
  });

  // 記住「這張圖不是漫畫」（路線快取 {manga:false}；鍵只含圖與偵測版本，換版本會重新判斷）
  const rememberOneStage = async () => {
    try {
      await cache.set(routeKey, { task: imageManga.ROUTE_TASK, model: imageManga.ROUTE_MODEL, promptVersion: imageManga.ROUTE_PROMPT_VERSION, data: { manga: false } });
    } catch (e) {
      log.warn(`[yakuru] ${ts()} 警告：寫入圖片翻譯快取失敗（${(e && e.code) || (e && e.name) || 'ERROR'}）`);
    }
  };

  rec.promise = (async () => {
    const start = Date.now();
    let regions;
    let items;
    let partial = false;
    let unboxed = 0;
    let retried = false;
    let claudeRan = false;
    if (cachedText) {
      ({ regions, items, unboxed } = cachedText);
    } else {
      const det = await detectStep();
      if (rec.ctl.signal.aborted) throw stopped();
      if (!det) {   // 真的失敗（取消、關機、維護鎖都是丟出、不到這裡）：記住，這個行程裡不再偵測這張圖（環境問題不記）
        buffer = null;
        if (detectFailCode !== ENV_FAILURE) state.mangaFailed.add(failKey, 'detect-failed');
        return { fallback: 'detect-failed' };
      }
      if (!det.manga) {
        buffer = null;
        await rememberOneStage();
        return { fallback: 'not-manga', why: det.why };
      }
      ({ regions } = det);
      rec.phase = 'wait-claude';
      rec.job = claudeJob(det);
      const v = await rec.job.promise;
      ({ items, partial, unboxed, retried } = v);
      claudeRan = true;
    }
    if (rec.ctl.signal.aborted) throw stopped();
    // 一筆 say 都沒有（不論 unboxed、cut）：偵測只框到擬聲、標題、不是字的框，台詞多半印在沒有框的地方——
    // 這次退回一段式（每位等待者各自走一段式，含它的快取）；不寫譯圖快取、也不寫只看偵測的路線快取
    // （「沒有台詞」和目標語言、模型、提示版本有關：翻成原文語言時整頁都是 same）。
    // 記不記住由漫畫文字快取決定：回覆完整的已在 finish 寫進文字快取，下次讀到直接走這裡（no-say-cached）；
    // 有丟筆、漏編號的不寫，下次重新偵測、重新叫漫畫提示
    if (!items.some((it) => it.cat === 'say')) {
      buffer = null;
      return { fallback: cachedText ? 'no-say-cached' : 'no-say' };
    }
    const blocks = imageManga.mangaBlocks(items, regions);
    const draw = items.filter((it) => it.cat === 'say').map((it) => ({ id: it.id, dst: it.dst }));
    let rendered = null;
    let missed = 0;
    if (draw.length) {
      let out;
      try {
        out = await renderStage(ctx, rec, {
          desc, timing, stopped, count: draw.length, pipe: { start, claudeRan, retried },
          run: (signal) => mangaParts.renderer.render({
            buffer, mediaType, width, height, items: draw, targetLang: req.targetLang, signal, track: claudeOptions.track,
            ...(ctx.maintenance ? { blocked: ctx.maintenance } : {}),
          }),
          statsText: (s) => Object.entries(s).map(([k, v]) => ` ${k}=${v}`).join(''),
          soft: (pub) => !NO_FALLBACK.has(pub.code),
        });
      } catch (err) {
        // 漫畫畫法失敗（取消、關機、維護鎖以外）：這次退回一段式（每位等待者各自走一段式，含它的快取），記住這張圖。
        // renderStage 已在 finally 還回 render 名額；這份 rec 一結束就從 state.claude 移除。漫畫文字快取留著無妨。
        if (rec.ctl.signal.aborted || !err || NO_FALLBACK.has(err.code)) throw err;
        buffer = null;
        if (err.code !== ENV_FAILURE) state.mangaFailed.add(failKey, 'render-failed');
        return { fallback: 'render-failed', detail: err.detail && /^[\w=:.-]{1,40}$/.test(err.detail) ? err.detail : err.code };
      }
      rendered = { mediaType: out.mediaType, base64: out.base64 };
      const s = out.stats || {};
      if (Number.isInteger(s.missed) && s.missed > 0) missed = s.missed;
      // 畫圖時重跑的偵測和這次的框對不上（編號找不到、框數不同）：結果不可靠，標 partial、不寫譯圖快取
      if ((Number.isInteger(s.unmatched) && s.unmatched > 0) || (Number.isInteger(s.regions) && s.regions !== regions.length)) partial = true;
    }
    buffer = null;
    const result = { width, height, blocks, keep: [], rendered };
    if (missed > 0) result.missed = missed;
    if (unboxed > 0) result.unboxed = unboxed;   // 框外還有台詞：譯圖快取照寫並記住，回應標 partial（copyResult）
    // 框和字對不上（cut）：那些框不送進畫法（不擦不寫）；重翻也不會變好 → 譯圖快取照寫並記住，回應標 partial
    const cut = items.filter((it) => it.cat === 'cut').length;
    if (cut > 0) result.cut = cut;
    if (partial) {
      result.partial = true;   // 部分結果不寫譯圖快取
    } else {
      try {
        await cache.set(renderKey, { task: TASK, model, promptVersion: imageManga.MANGA_PROMPT_VERSION, data: result });
      } catch (e) {
        log.warn(`[yakuru] ${ts()} 警告：寫入譯圖快取失敗（${(e && e.code) || (e && e.name) || 'ERROR'}）`);
      }
    }
    const durationMs = Date.now() - start;
    history.add({ task: TASK, model, count: blocks.length, route: 'manga', durationMs, cached: !claudeRan, retried, ok: true }); // 整條管線一筆
    return { result, regions: regions.length, cached: !claudeRan, retried, durationMs, timing: { ...timing } };
  })();
  return registerRec(state, rec);
}

// 最後一位等待者取消：依階段真的取消工作。回 true＝已取消（呼叫端接著收掉 entry）。
// 0.14.4 起 claude 執行中也中止（觸發 claude 的 AbortSignal，子程序由 runAttempts 結束、不寫快取）；
// 同內容的別張圖也在等時只退出。
function abortEntry(state, entry) {
  switch (entry.stage) {
    case 'start':
      return true; // 工作在每個 await 之後都會看 entry.settled
    case 'wait-dl':
      if (entry.dlWait) entry.dlWait.cancel(Object.assign(new Error('cancelled'), { code: 'CANCELLED' }));
      return true;
    case 'downloading':
      if (entry.dlCtl) entry.dlCtl.abort();
      return true;
    case 'wait-claude': {
      const rec = entry.claudeRec;
      if (!rec) return true; // 還在登記共用工作前的同步區段之外：之後看 entry.settled
      if (rec.count > 1) { rec.count -= 1; return true; }   // 別張同內容的圖也在等：只退出
      if (!(rec.phase === 'wait-claude' && rec.job && rec.job.cancel())) {
        // claude 執行中（或剛好開始）、等 render 名額、render 中：中止（claude 與 render 都看 rec.ctl.signal）；
        // 漫畫路線的等偵測名額（wait-detect，renderWait）、偵測中（detecting：偵測行程看 rec.ctl.signal，結束整棵行程樹）同樣處理
        // （已經走到一段式的 entry 不會停在漫畫的 rec 上：runMangaRoute 退回時清掉 entry.claudeRec）
        rec.ctl.abort();
        if (rec.renderWait) rec.renderWait.cancel(Object.assign(new Error('cancelled'), { code: 'CANCELLED' }));
      }
      rec.count = 0;
      if (state.claude.get(rec.key) === rec) state.claude.delete(rec.key);
      return true;
    }
    default:
      return false;
  }
}

// deps: { store, cache, queue, history, log, ensureIsolation, claudeOptions, fetchImage?, runClaude?, renderer?（測試注入）,
//   maintenance?（components.js 的維護鎖：回 true＝不呼叫 claude、不啟動譯圖行程，以 503 COMPONENT_MAINTENANCE 失敗），
//   manga?（測試注入漫畫路線的 { detector, renderer }；正式用 image-manga.js 的 defaultManga()）,
//   mangaLocal?（manga-local-host.js 的 host；漫畫本機路線用，沒給＝本機元件不可用）, google?, plamo?（本機路線的翻譯器） }
// opts：與字幕／網頁的號碼牌介面相同（{ urgent }），圖片一律 urgent，所以不用。
// 回傳 { promise, cancel, promote }：
//   promise 成功值 { result: { width, height, blocks, rendered, partial? }, cached, retried, durationMs }（cached＝沒有呼叫 claude）；
//   blocks 最多照 body.maxBlocks（0.14.4 起的腳本宣告 200；沒宣告＝舊腳本 80，多的截掉並標 partial）。
//   失敗時丟出 publicError（code／status／固定 message）；CANCELLED 表示這一筆被取消。
//   cancel()：取消這一筆（見檔頭的取消規則；已結束回 false）。
//   promote()：圖片一律 urgent，固定回 false。
// 同步丟出：請求不合法 → HttpError 400（帶來的內容太大 413 IMAGE_TOO_LARGE）；image.enabled 關著 → 403 FEATURE_DISABLED；
//   名額滿 → 503 QUEUE_FULL；伺服器關機中 → 503 SHUTTING_DOWN（都不啟動任何工作）。
function translateImage(body, deps, opts = {}) { // eslint-disable-line no-unused-vars
  const req = validateImageRequest(body);
  const limit = blockLimitOf(body);   // 這個腳本收得下幾塊（同一份工作的等待者可能新舊腳本都有：各自截）
  const { store, cache, queue, history, ensureIsolation, claudeOptions = {} } = deps;
  const fetchImageFn = deps.fetchImage || defaultFetchImage;
  const runClaude = deps.runClaude || runClaudeImageJson;
  const renderer = deps.renderer || imageRender.defaultRenderer(); // 正式：直譯器路徑只由 LOCALAPPDATA 推得
  const log = deps.log || defaultLog;

  // 一筆請求只取一次設定
  const settings = store.get();
  const block = isPlainObject(settings.image) ? settings.image : {};
  if (block.enabled === false) throw publicError({ code: 'FEATURE_DISABLED' });
  const model = settings.models.image;
  const timeoutMs = settings.timeouts.image * 1000;
  const thinking = block.thinking === true; // 只有明確設成 true 才開
  const manga = block.manga !== false;      // 漫畫路線：預設開，只有明確設成 false 才關（關＝完全照一段式）
  // 漫畫本機路線（image.manga 開著且 image.mangaEngine＝'local'；image-local.js）：null＝不走（預設 claude 時一行新程式都不跑）
  const local = manga ? imageLocal.localContext(settings, deps) : null;
  const content = req.content || null;
  const srcKey = content ? contentKeyOf(content) : urlKeyOf(req.url, req.pageOrigin);
  // 漫畫路線開著時鍵多一段：設定改了之後的請求不會接上另一條路線進行中的工作；設定相同的照舊併成一件。
  // 本機路線再多引擎與翻譯器（改了翻譯器的請求不接上舊翻譯器進行中的工作）
  const jobKey = `${srcKey}|${model}|${req.targetLang}|${thinking ? 1 : 0}${manga ? '|manga' : ''}${local ? `|local:${local.translator}` : ''}`;
  const state = getState(queue, claudeOptions.signal);
  if (state.closed) throw publicError({ code: 'SHUTTING_DOWN' });
  const host = content ? '-' : hostOf(req.url);
  delete req.content; // 內容只交給新開的工作（接上進行中工作的這份就丟掉）

  let entry = state.jobs.get(jobKey);
  let waiter = null;
  const waited = new Promise((resolve, reject) => { waiter = { resolve, reject }; });
  if (entry) {
    entry.waiters.add(waiter);
    log.info(`[yakuru] ${ts()} 圖片翻譯共用進行中工作 task=${TASK} model=${model} urlHost=${host} stage=${entry.stage} waiters=${entry.waiters.size}`);
  } else {
    if (state.jobs.size >= MAX_ACTIVE_JOBS) {
      log.info(`[yakuru] ${ts()} 圖片翻譯未執行 task=${TASK} model=${model} urlHost=${host} result=QUEUE_FULL jobs=${state.jobs.size}`);
      throw publicError({ code: 'QUEUE_FULL' });
    }
    entry = {
      key: jobKey, stage: 'start', settled: false, waiters: new Set([waiter]), dlWait: null, dlCtl: null, claudeRec: null,
      desc: { host, bytes: '-', dims: '-', blocks: '-', src: content ? 'content' : 'url' },
    };
    state.jobs.set(jobKey, entry);
    runImageJob(entry, {
      req, content, model, thinking, timeoutMs, store, cache, queue, history, log, ensureIsolation, runClaude, claudeOptions, fetchImageFn, state, renderer,
      manga, mangaParts: manga ? (deps.manga || imageManga.defaultManga()) : null, local,
      maintenance: typeof deps.maintenance === 'function' ? deps.maintenance : null,
    }).catch(() => log.warn(`[yakuru] ${ts()} 警告：圖片翻譯共用工作意外錯誤`));
  }
  const myEntry = entry;

  let cancelled = false;
  let finished = false;
  const promise = (async () => {
    try {
      const shared = await waited;
      finished = true;
      return { result: copyResult(shared.result, limit), cached: shared.cached, retried: shared.retried, durationMs: shared.durationMs };
    } catch (err) {
      finished = true;
      throw publicError(err, log);
    }
  })();

  const cancel = () => {
    if (cancelled || finished || myEntry.settled || !myEntry.waiters.has(waiter)) return false;
    const last = myEntry.waiters.size === 1;
    if (last && !abortEntry(state, myEntry)) return false;
    myEntry.waiters.delete(waiter);
    cancelled = true;
    // 最後一位：同步收掉這份工作（還回名額；緊接著送來的同一張圖不會接上已取消的工作）
    if (last) settleEntry(state.jobs, myEntry, true, null);
    log.info(`[yakuru] ${ts()} 圖片翻譯取消 task=${TASK} model=${model} urlHost=${host} stage=${myEntry.stage} last=${last}`);
    waiter.reject(publicError({ code: 'CANCELLED' }));
    return true;
  };

  return { promise, cancel, promote: () => false };
}

// 測試與診斷用：目前的名額使用狀況（只有數字）
function imageStats(queue) {
  const st = stateByQueue.get(queue);
  if (!st) return { jobs: 0, claude: 0, downloads: { active: 0, waiting: 0 }, renders: { active: 0, waiting: 0 } };
  return { jobs: st.jobs.size, claude: st.claude.size, downloads: st.dl.stats(), renders: st.render.stats() };
}

module.exports = {
  TASK,
  PROMPT_VERSION,
  MAX_URL_CHARS,
  MAX_BLOCKS,
  LEGACY_MAX_BLOCKS,
  MAX_KEEP,
  MAX_SRC_CHARS,
  MAX_DST_CHARS,
  MAX_TOTAL_CHARS,
  MAX_ACTIVE_JOBS,
  MAX_DOWNLOADS,
  MAX_RENDERS,
  MAX_CONTENT_BYTES,
  MAX_SUBMIT_BODY_BYTES,
  PUBLIC_ERRORS,
  validateImageRequest,
  validateImageOutput,
  decodeImageOutput,
  blockLimitOf,
  buildImagePrompt,
  imageCacheKey,
  imageRenderCacheKey,
  publicError,
  translateImage,
  imageStats,
  loadSystemPrompt,
  loadMangaSystemPrompt,
};
