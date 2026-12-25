'use strict';
/*
 圖片翻譯的本機那一套：找字讀字 → 翻譯 → 擦字貼字（plans/yakuru-image-one-pipeline.md；worker 與錯誤規則見 plans/yakuru-manga-local.md 第 1、3、5 節）。計畫沒寫到的規則：
 - runLocalRoute 回 true＝已結算；回 false＝這次改由 Claude 讀圖（只有翻譯引擎是 claude 才會）：沒裝元件先走內建漫畫流程（image-manga-job.js），其餘走一段式。
   元件維護中要開新工作時也走一段式：只拿得到它的譯圖快取，沒有的話 image.js 丟 COMPONENT_MAINTENANCE、不叫 Claude。退不退回看哪一段失敗（找字、貼字），不看錯誤碼；
   取消、關機、做到一半才開始的元件維護、Claude 那段的錯誤一律不退回，免得同一張圖再叫一次 Claude。
 - 選 claude 時一段式的譯圖快取不先查：記著「一般圖片」、元件沒裝、元件維護中、或這次本機失敗，回 false 之後才由 image.js 查；先查的話，走過一次一段式的漫畫頁就永遠回不到本機。
   同內容的一段式正在做時直接接上（image.js 把那把譯圖快取鍵 oneStageKey 傳進來，長圖的帶切段版本）。
 - COMIC_RULE_VERSION：isComicPage 變寬（多收一些圖）一定要換，舊的「一般圖片」紀錄才會失效；變窄時舊的「一般圖片」紀錄仍可用。
   兩種都記，變窄也要換，不然舊的「是漫畫」紀錄會留著。
   放寬時 worker 的先行判斷（sure_not_comic）也要一起放寬，不然找完字就先被擋掉。
 - 高 4096 以內、選 claude 時帶 pageGate（plans/yakuru-image-route-gate.md）：worker 找完字就能確定不是漫畫的不讀字、回 gated，這裡當成「不是漫畫」，記不記路線和讀完字的一樣；
   沒回 gated 就照舊用讀完字的塊跑 isComicPage，以它為準。
 - stacked（版面上有上下緊貼的鄰圖）與沒帶的判斷可能不同，路線紀錄、進行中的工作都分開；做好的譯圖共用（plans/yakuru-webtoon-join.md〈設計二〉）。
 - 韓文切片（isKoreanSlice，同計畫〈設計二〉「高 4096 以內的橫排切片」）：結論跟讀字器有關，所以 stacked 的路線紀錄把 PaddleOCR-VL 與其他讀字器分開；
   這次實際用的讀字器和要求的不同時，判定不是漫畫也不記，不然顯示卡一時不夠用，那張圖就一直由 Claude 讀圖。
 - 高過 4096、選 claude 的圖（long）：讀字器是 PaddleOCR-VL 才先叫 worker 判斷是不是條漫（canJudgeLong），其餘條件由 host 在真正送出時看（needs）。
   規則只看 worker 回的 comic，不看 stacked、直排。這一步有期限：從收件算到圖片時限的四分之一還沒有結果，就當下改由 Claude 讀圖；
   沒有這個期限，冷啟動或前面排著幾張時，加上切段讀圖會超過腳本等的時間（4 張同時翻時，一半就會超過）。退處理器、讀字器不符、回應不合也一樣改讀圖、不記。
   到期時已經交給 worker 的那件不中止（state.late，最多一件）：先放掉名額，晚到的結果合格就只補記路線，給別的語言用。
   這張圖取消、關機、或別件要用 worker 時就放棄，免得別張排在它後面。
   切段讀圖那份已經做好（oneStageKey 的譯圖快取合格）就直接用，不管有沒有路線紀錄：不然判斷較慢的電腦每次再按都要等到期。
   文字快取看不出長圖是不是條漫，沒有路線紀錄就重新判斷。
 - 選 claude 時，本機的譯圖與文字快取要先確定這張是漫畫才用（comicFromCache）：看路線紀錄，沒有紀錄才看文字快取的塊；都看不出來就重跑找字，
   結果蓋掉舊快取。元件沒裝、維護中沒辦法重跑，看不出來的照舊給譯圖快取。
 - 等 render 名額（state.render）才叫 worker，和既有的譯圖行程共用；翻譯時不佔名額。例外：高過 4096 的長圖選 Google、PLaMo 時找字到貼字之間不放，
   不然一次翻多張時，第一張的貼字要等其他張都找完字，會超過腳本等的時間。握著時別的圖（含 Claude 路線的畫圖與切段）都在等，
   所以結束（不管成敗）與中止時一定要放（plans/yakuru-webtoon.md〈切段只用在找字〉）。選 Claude 時照放：文字呼叫可能要幾十秒。
 - 沒有要翻的字（找不到字、全是 skip、譯文都等於原文而且留著沒關係）→ 不叫 render，回 blocks:[]、rendered:null、不標 partial，快取照寫；
   腳本據此顯示「這張圖沒有需要翻譯的文字」。
 - 有塊沒翻成而且沒有任何一塊可畫 → 整件失敗、不寫快取（PLaMo：最後一個錯誤的對外代碼；Google 回 null：GOOGLE_BAD_RESPONSE；Claude：SCHEMA_MISMATCH）。
 - partial 分兩種：該翻沒翻（單塊失敗、譯文過長）→ 快取都不寫，下次重試；排版放不下、畫不出 → 譯圖快取照寫（重試結果一樣）。
 - 貼邊的塊（skip 是 edge）、有字但讀不出來的塊（skip 是 unread）與超過 MAX_BLOCKS 截掉的塊算進 missed：快取照寫、回應標 partial，網頁才會提示；整張只有這種塊時也不會顯示「沒有文字」（plans/yakuru-webtoon.md 第 2 節）。
 - 譯文照抄原文的塊不畫。照抄後仍留著目標語言讀者看不懂的假名、諺文（keptForeign）也算進 missed，快取照寫：多半是讀錯或不成字，提示詞本來就要 Claude 照抄，
   重試多半一樣，不寫快取會讓每次再按都多叫一次翻譯。數字、英文、符號、漢字不算；對話框外單獨成塊的短名字也不算，因為提示詞准許署名照抄，
   代價是框外很短的沒翻字也不提示。只看塊與譯文，所以只剩文字快取時結果相同（plans/yakuru-webtoon-join.md）。
 - seam：哪一邊可能被切在兩張圖中間（seamOf，plans/yakuru-webtoon-join.md 第 2 節）；bubble＝有東西可能延續過去：對話框碰到邊，或框外字離邊不到一個字級（同計畫〈設計一〉第 9 節；
   只看要翻的與讀不出來的，頁碼、擬聲、邊欄不算，不然一般漫畫幾乎每頁都會多送一件接縫）；舊的譯圖快取照原本的值給；有 seam 才一起回 missedOther＝貼邊以外的漏翻數，沒翻成的塊也算在內。接縫本身在 image-join.js。
   seam.font＝這張台詞字級的中位數（talkFont，和接縫從文字快取算的同一個；同計畫〈設計一〉第 8 節）；算不出來、或舊的譯圖快取沒有就不放。
 - worker 回 degraded（改用 CPU）或實際用的讀字器和要求的不同 → 這次不寫快取。
 - translateBlocks 的 claude：給函式（{ prompt, systemPrompt, validate } → { data, retried }）就用它呼叫；沒給就照 settings 直接叫 Claude（比較工具用，不排隊）。
 - PLaMo 整頁一次翻：一行一塊，整行分組（每組最多 PLAMO_GROUP_CHARS 字），後一組帶前一組當前文。
   PLAMO_GROUP_CHARS 要小於 PLaMo 一次送出的上限（不然會被它從中間切開），也要在單次時限內翻得完（plans/yakuru-image-one-pipeline.md 第 3 節）。
   行數不對、有空行、非致命錯誤 → 那組退回逐塊（log 的 joinFallback 計組數）；只有某行沒過譯文檢查 → 只補翻那塊一次。
   有一組是超過單次時限（PLAMO_TIMEOUT）退回的 → 這張圖其餘各組不再整組送、直接逐塊（不計入 joinFallback）：底層丟出前已重試過，每組都等會拖到整件逾時。
   一組只有一塊（含單塊就超過上限）直接逐塊。改翻法要換 PLAMO_MODE，舊的 PLaMo 快取才不會再命中。
 - PLaMo 逐塊時的前文最多 3 塊：相連的對話框優先、取最近的，其餘照 id 由近到遠，排成由舊到新。
 - 錯誤在這裡記 log 與紀錄並結算，不丟回 runImageJob；取消、關機不記；Claude 那段的失敗由 image.js 的 enqueueClaude 記，這裡不重複記。log 不印圖、原文、譯文。
 - 要一起改的值：MAX_BLOCKS、MAX_SRC_CHARS、MAX_DST_CHARS、MAX_TOTAL_CHARS 同 image.js；MAX_BLOCKS、MAX_PARTS、MAX_NEIGHBORS 同 worker；
   GOOD_SCORE、GOOD_WIDTH 與 WORD_CHARS（Python 的 \w）同 worker 的 in_good_bubble、comic_text；MAX_GRAY_COLOR、MIN_VERTICAL_BUBBLES（與緊貼時的 1）、VL_READER 同 worker 的 sure_not_comic；
   LOCAL_STAT_KEYS 同 render/mangalocal/draw.py 的 STAT_KEYS 加上擦字與 worker 的計數、計時。
 */

const { makeKey } = require('./cache');
const { ts, settleEntry } = require('./subtitles');
const imageRender = require('./image-render');
const { translatePlain } = require('./google-text');
const imageText = require('./image-text');
const { isFatal, publicCode, glossaryFingerprint, plamoGlossaryOf, checkCachedPlamo } = require('./plamo-translate');

const { renderError } = imageRender;

const LOCAL_VERSION = 'manga-local-v6';
const LOCAL_RENDER_VERSION = 'manga-local-render-v9';
const LOCAL_MODEL = 'local';
const COMIC_RULE_VERSION = 'comic-rule-v4';
const LONG_COMIC_AREA = 0.2;
const COMIC_TEXT = 0.3;
const GOOD_SCORE = 0.85;
const GOOD_WIDTH = 0.8;
const LONG_JUDGE_SHARE = 0.25;
const VL_READER = 'paddle';
const LONG_NEEDS = Object.freeze({ reader: VL_READER, device: 'cuda' });
const MAX_GRAY_COLOR = 0.05;
const MIN_VERTICAL_BUBBLES = 2;
const PLAMO_MODE = 'page-v1';
const PLAMO_GROUP_CHARS = 280;
const TRANSLATORS = new Set(['google', 'plamo', 'claude']);
const NO_FALLBACK = new Set(['CANCELLED', 'SHUTTING_DOWN', 'COMPONENT_MAINTENANCE']);
const READERS = new Set(['manga-ocr', 'paddle']);
const DEVICES = new Set(['cuda', 'cpu']);
const KINDS = new Set(['bubble', 'free']);
const SKIPS = new Set([null, 'empty', 'runaway', 'pageno', 'margin', 'sfx', 'edge', 'unread']);
const MAX_BLOCKS = 200;
const MAX_SRC_CHARS = 1000;
const MAX_DST_CHARS = 2000;
const MAX_TOTAL_CHARS = 40000;
const MAX_PARTS = 64;
const MAX_NEIGHBORS = 16;
const MAX_HISTORY = 3;
const MAX_WHY = 40;
const SEAM_BUBBLE_PX = 2;
const SEAM_PART_PX = 6;
const BLOCK_KEYS = new Set(['id', 'box', 'parts', 'kind', 'bubble', 'dir', 'font', 'score', 'neighbors', 'src', 'conf', 'hitLimit', 'skip']);
const ANALYZE_KEYS = new Set(['ok', 'rid', 'version', 'why', 'reader', 'device', 'color', 'blocks', 'ms', 'degraded', 'edge', 'unread', 'overLimit']);
const GATE_KEYS = new Set([...ANALYZE_KEYS, 'comic', 'gated']);
const PAGE_GATE_KEYS = new Set([...ANALYZE_KEYS, 'gated']);
const LOCAL_STAT_KEYS = [
  'items', 'planned', 'drawn', 'missed', 'unmatched', 'tooLong', 'unrenderable', 'vertical', 'shrunk', 'enlarged', 'free', 'stroked',
  'level2', 'glyphFallback', 'missingGlyphs', 'filled', 'inpainted', 'fallback', 'msFill', 'msLama', 'msPlan', 'msErase', 'msPaint', 'msTotal',
];

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isInt = (v) => Number.isInteger(v);
const strip = (s) => String(s).replace(/^[\s\x1c-\x1f\x85]+|[\s\x1c-\x1f\x85]+$/g, '');
const bad = (reason) => renderError('IMAGE_RENDER_FAILED', reason);

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function checkBox(b, { width, height }) {
  if (!Array.isArray(b) || b.length !== 4 || !b.every(isInt)) return null;
  const [x1, y1, x2, y2] = b;
  return x1 >= 0 && x1 < x2 && x2 <= width && y1 >= 0 && y1 < y2 && y2 <= height ? [x1, y1, x2, y2] : null;
}
const unit = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;

function checkBlocks(blocks, wh, skips = SKIPS) {
  if (!Array.isArray(blocks) || blocks.length > MAX_BLOCKS) throw bad('bad-blocks');
  const n = blocks.length;
  return blocks.map((b, i) => {
    if (!isPlainObject(b) || !Object.keys(b).every((k) => BLOCK_KEYS.has(k))) throw bad('bad-block');
    if (b.id !== i + 1) throw bad('bad-id');
    const box = checkBox(b.box, wh);
    if (!box) throw bad('bad-box');
    if (!Array.isArray(b.parts) || b.parts.length === 0 || b.parts.length > MAX_PARTS) throw bad('bad-parts');
    const parts = b.parts.map((p) => { const q = checkBox(p, wh); if (!q) throw bad('bad-parts'); return q; });
    if (!KINDS.has(b.kind) || (b.dir !== 'v' && b.dir !== 'h') || !skips.has(b.skip)) throw bad('bad-enum');
    let bubble = null;
    if (b.bubble !== null) { bubble = checkBox(b.bubble, wh); if (!bubble) throw bad('bad-bubble'); }
    if (!isInt(b.font) || b.font < 1 || b.font > Math.max(wh.width, wh.height)) throw bad('bad-font');
    if (!unit(b.score) || !unit(b.conf) || typeof b.hitLimit !== 'boolean') throw bad('bad-score');
    if (!Array.isArray(b.neighbors) || b.neighbors.length > MAX_NEIGHBORS
      || !b.neighbors.every((v) => isInt(v) && v >= 1 && v <= n && v !== i + 1)) throw bad('bad-neighbors');
    if (typeof b.src !== 'string' || b.src.length > MAX_SRC_CHARS) throw bad('bad-src');
    return {
      id: i + 1, box, parts, kind: b.kind, bubble, dir: b.dir, font: b.font, score: b.score,
      neighbors: [...new Set(b.neighbors)], src: b.src, conf: b.conf, hitLimit: b.hitLimit, skip: b.skip,
    };
  });
}

const skipCount = (blocks, why) => blocks.filter((b) => b.skip === why).length;
const validOverLimit = (n, blocks) => n === undefined || (isInt(n) && n > 0 && blocks.length === MAX_BLOCKS);

function cleanMs(raw) {
  const m = isPlainObject(raw) ? raw : {};
  return Object.fromEntries(['detect', 'ocr', 'total'].map((k) => [k, isInt(m[k]) && m[k] >= 0 ? m[k] : 0]));
}

function checkDrawnIds(ids, itemIds) {
  if (!Array.isArray(ids) || ids.length > itemIds.size) throw bad('bad-drawn');
  const drawn = new Set();
  for (const id of ids) {
    if (!isInt(id) || !itemIds.has(id) || drawn.has(id)) throw bad('bad-drawn');
    drawn.add(id);
  }
  return drawn;
}

function seamOf(blocks, { height }) {
  const sides = { top: { edge: 0, bubble: false }, bottom: { edge: 0, bubble: false } };
  for (const { bubble, parts, skip, font } of blocks) {
    const top = Math.min(...parts.map((p) => p[1]));
    const bottom = height - Math.max(...parts.map((p) => p[3]));
    const loose = !bubble && (skip === null || skip === 'unread');
    if (bubble ? bubble[1] <= SEAM_BUBBLE_PX : loose && top < font) sides.top.bubble = true;
    if (bubble ? height - bubble[3] <= SEAM_BUBBLE_PX : loose && bottom < font) sides.bottom.bubble = true;
    if (skip !== 'edge') continue;
    const near = Math.max(SEAM_PART_PX, Math.min(top, bottom));
    if (top <= near) sides.top.edge += 1;
    if (bottom <= near) sides.bottom.edge += 1;
  }
  const seam = Object.fromEntries(Object.entries(sides).filter(([, s]) => s.edge > 0 || s.bubble));
  return Object.keys(seam).length ? seam : undefined;
}

function talkFont(blocks) {
  const live = blocks.filter((b) => b.skip === null);
  const talk = live.filter((b) => b.kind === 'bubble' && b.bubble);
  const sizes = (talk.length ? talk : live).map((b) => b.font).sort((a, b) => a - b);
  if (!sizes.length) return undefined;
  const mid = sizes.length >> 1;
  return sizes.length % 2 ? sizes[mid] : (sizes[mid - 1] + sizes[mid]) / 2;
}

const FOREIGN_KANA = /[\u3041-\u3062\u3064-\u3094\u30a1-\u30c2\u30c4-\u30f4\u30f7-\u30fa\uff66-\uff6e\uff71-\uff9d]/;
const FOREIGN_HANGUL = /[\uac00-\ud7a3]/;
const NAME_GAP = /[\s・·•:：/／&＆=＝]+/;
const HANGUL_NAME = /^[\uac00-\ud7a3]{2,4}$/;
const KANA_NAME = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー々ﾞﾟ]+$/u;
const MAX_KANA_NAME = 10;
function keptForeign({ src, kind }, targetLang) {
  const kana = targetLang !== 'ja' && FOREIGN_KANA.test(src);
  const hangul = targetLang !== 'ko' && FOREIGN_HANGUL.test(src);
  if (!kana && !hangul) return false;
  if (kind !== 'free') return true;
  const words = src.split(NAME_GAP).filter((w) => FOREIGN_KANA.test(w) || FOREIGN_HANGUL.test(w));
  if (hangul) return words.length > 1 || !HANGUL_NAME.test(words[0]);
  return words.length > 2 || !words.every((w) => KANA_NAME.test(w)) || words.join('').length > MAX_KANA_NAME;
}
const countKept = (blocks, items, targetLang) => {
  const done = new Set(items.map((it) => it.id));
  return blocks.filter((b) => b.skip === null && !done.has(b.id) && keptForeign(b, targetLang)).length;
};

const validFont = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0;

function cachedSeam({ seam, missedOther }) {
  if (!isPlainObject(seam) || !isInt(missedOther) || missedOther < 0) return {};
  const { font, ...sides } = seam;
  const names = Object.keys(sides);
  const ok = names.length > 0 && names.every((k) => (k === 'top' || k === 'bottom') && isPlainObject(sides[k])
    && isInt(sides[k].edge) && sides[k].edge >= 0 && typeof sides[k].bubble === 'boolean');
  if (!ok) return {};
  const out = Object.fromEntries(names.map((k) => [k, { edge: sides[k].edge, bubble: sides[k].bubble }]));
  if (validFont(font)) out.font = font;
  return { seam: out, missedOther };
}

function checkComic({ comic, gated }, blocks) {
  if (!isPlainObject(comic) || Object.keys(comic).length !== 2 || !unit(comic.area)) throw bad('bad-comic');
  if (gated !== undefined && typeof gated !== 'boolean') throw bad('bad-comic');
  if (gated ? blocks.length > 0 || comic.text !== null : !unit(comic.text)) throw bad('bad-comic');
  return { area: comic.area, text: comic.text, gated: gated === true };
}

function checkPageGated({ gated = false }, blocks) {
  if (typeof gated !== 'boolean' || (gated && blocks.length > 0)) throw bad('bad-output');
  return gated;
}

function checkAnalyzeOutput(res, wh, { gate = false, pageGate = false } = {}) {
  const allowed = gate ? GATE_KEYS : (pageGate ? PAGE_GATE_KEYS : ANALYZE_KEYS);
  if (!isPlainObject(res) || !Object.keys(res).every((k) => allowed.has(k))) throw bad('bad-output');
  if (res.version !== LOCAL_VERSION) throw bad('worker-version');
  const why = typeof res.why === 'string' && /^[\w-]{1,40}$/.test(res.why) ? res.why.slice(0, MAX_WHY) : null;
  if (!READERS.has(res.reader) || !DEVICES.has(res.device)) throw bad('bad-output');
  if (!unit(res.color)) throw bad('bad-color');
  const blocks = checkBlocks(res.blocks, wh);
  const edge = skipCount(blocks, 'edge');
  const unread = skipCount(blocks, 'unread');
  if ((res.edge === undefined ? 0 : res.edge) !== edge || (res.unread === undefined ? 0 : res.unread) !== unread
    || !validOverLimit(res.overLimit, blocks)) throw bad('bad-missed');
  const ms = cleanMs(res.ms);
  return {
    why, reader: res.reader, device: res.device, degraded: res.degraded === true, color: res.color, blocks, ms, edge, unread, overLimit: res.overLimit || 0,
    ...(gate ? { comic: checkComic(res, blocks) } : {}),
    ...(pageGate ? { pageGated: checkPageGated(res, blocks) } : {}),
  };
}

function checkRenderOutput(res, { width, height, itemIds }) {
  const img = imageRender.checkOutputImage(res, { width, height });
  const drawn = checkDrawnIds(res.drawnIds, itemIds);
  return {
    mediaType: img.mediaType, base64: img.base64, stats: imageRender.cleanStats(res.stats, LOCAL_STAT_KEYS),
    drawnIds: drawn, degraded: res.degraded === true, device: DEVICES.has(res.device) ? res.device : null,
  };
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

const HANGUL_CHARS = /[\uac00-\ud7a3]/gu;
const LETTER_CHARS = /[\p{L}\p{Nl}\p{No}]/gu;
const WORD_CHARS = /[\p{L}\p{N}_]/gu;
function isKoreanSlice({ blocks, reader, width }) {
  if (reader !== VL_READER) return false;
  const read = blocks.filter((b) => b.skip !== 'empty' && b.skip !== 'runaway');
  const count = (rows, chars) => rows.reduce((n, b) => n + (b.src.match(chars) || []).length, 0);
  if (count(read, HANGUL_CHARS) * 2 <= count(read, LETTER_CHARS)) return false;
  const good = read.filter((b) => b.bubble && b.score >= GOOD_SCORE && b.bubble[2] - b.bubble[0] <= GOOD_WIDTH * width);
  return count(good, WORD_CHARS) / count(read, WORD_CHARS) >= COMIC_TEXT;
}
function isComicPage({ blocks, color, reader, width }, { stacked = false } = {}) {
  const vertical = blocks.filter((b) => b.dir === 'v');
  const bubbles = vertical.filter((b) => b.kind === 'bubble').length;
  if (vertical.length > 0 && vertical.length * 2 >= blocks.length && (color < MAX_GRAY_COLOR || bubbles >= (stacked ? 1 : MIN_VERTICAL_BUBBLES))) return true;
  return stacked && isKoreanSlice({ blocks, reader, width });
}
const isLongComic = ({ gated, text }) => !gated && text >= COMIC_TEXT;
function comicRouteKey(imageHash, { stacked, reader } = {}) {
  const input = { imageHash, detector: LOCAL_VERSION, stacked: stacked || undefined, reader: stacked && reader === VL_READER ? reader : undefined };
  return makeKey({ task: 'image-route', model: LOCAL_MODEL, promptVersion: COMIC_RULE_VERSION, input });
}
function comicRouteEntry(comic) {
  return { task: 'image-route', model: LOCAL_MODEL, promptVersion: COMIC_RULE_VERSION, data: { comic } };
}

function localInput({ imageHash, targetLang, translator, reader, plamo, model, thinking }) {
  return {
    imageHash, targetLang, translator, reader, plamo: translator === 'plamo' ? plamo : undefined,
    plamoMode: translator === 'plamo' ? PLAMO_MODE : undefined,
    claude: translator === 'claude' ? { model, thinking: thinking === true, prompt: imageText.IMAGE_TEXT_VERSION } : undefined,
  };
}
function localTextCacheKey(a) {
  return makeKey({ task: 'image', model: LOCAL_MODEL, promptVersion: LOCAL_VERSION, input: localInput(a) });
}
function localRenderCacheKey({ renderVersion = LOCAL_RENDER_VERSION, ...a }) {
  return makeKey({ task: 'image', model: LOCAL_MODEL, promptVersion: LOCAL_VERSION, input: { ...localInput(a), renderVersion } });
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function historyFor(block, done) {
  const picked = [];
  const nb = new Set(block.neighbors);
  for (let i = done.length - 1; i >= 0 && picked.length < MAX_HISTORY; i--) if (nb.has(done[i].id)) picked.push(done[i]);
  for (let i = done.length - 1; i >= 0 && picked.length < MAX_HISTORY; i--) if (!picked.includes(done[i])) picked.push(done[i]);
  return picked.slice(0, MAX_HISTORY).sort((a, b) => a.id - b.id).map((d) => ({ src: d.src, dst: d.dst }));
}

const oneLine = (s) => strip(s).replace(/\s*[\r\n\v\f\x85\u2028\u2029]+\s*/g, ' ');

function groupLines(todo, max) {
  const groups = [];
  let size = 0;
  for (const b of todo) {
    const len = oneLine(b.src).length;
    if (groups.length && size + 1 + len <= max) {
      groups[groups.length - 1].push(b);
      size += 1 + len;
    } else {
      groups.push([b]);
      size = len;
    }
  }
  return groups;
}

async function translatePlamo(todo, { session, targetLang, glossary, accept, onFail, stopIfFatal }) {
  const done = [];
  let joinFallback = 0;
  let timedOut = false;
  const keep = (b, raw) => {
    const dst = accept(b, raw);
    if (dst !== null) done.push({ id: b.id, src: b.src, dst });
  };
  const single = async (b) => {
    let r;
    try {
      r = await session.translate(b.src, { targetLang, history: historyFor(b, done) });
    } catch (e) {
      stopIfFatal(e);
      onFail(e);
      return;
    }
    keep(b, r && r.dst);
  };
  const joined = async (group, history) => {
    let r;
    try {
      r = await session.translate(group.map((b) => oneLine(b.src)).join('\n'), { targetLang, history });
    } catch (e) {
      stopIfFatal(e);
      if (e && e.code === 'PLAMO_TIMEOUT') timedOut = true;
      return null;
    }
    const lines = String((r && r.dst) || '').split(/\r?\n/).map(strip);
    return lines.length === group.length && lines.every((l) => l !== '') ? lines : null;
  };
  let from = 0;
  for (const group of groupLines(todo, PLAMO_GROUP_CHARS)) {
    const prev = done.slice(from);
    from = done.length;
    let lines = null;
    if (group.length > 1 && !timedOut) {
      const history = prev.length ? [{ src: prev.map((d) => oneLine(d.src)).join('\n'), dst: prev.map((d) => oneLine(d.dst)).join('\n') }] : [];
      lines = await joined(group, history);
      if (!lines) joinFallback += 1;
    }
    for (const [i, b] of group.entries()) {
      if (lines && checkCachedPlamo({ src: b.src, dst: lines[i], targetLang, glossary }).ok) keep(b, lines[i]);
      else await single(b);
    }
  }
  return joinFallback;
}

const codeError = (code, extra = {}) => Object.assign(new Error(code), { code, ...extra });

async function translateBlocks(blocks, { translator, google, plamo, claude, targetLang, signal, timeoutMs, settings }) {
  const todo = blocks.filter((b) => b.skip === null && strip(b.src) !== '').sort((a, b) => a.id - b.id);
  const out = { items: [], todo: todo.length, failed: 0, same: 0 };
  if (!todo.length) return out;
  let lastCode = { google: 'GOOGLE_BAD_RESPONSE', claude: 'SCHEMA_MISMATCH' }[translator] || 'PLAMO_INVALID';
  const allFailed = () => {
    if (out.failed > 0 && out.items.length === 0) throw codeError(lastCode);
  };
  const accept = (b, raw) => {
    if (typeof raw !== 'string') { out.failed += 1; return null; }
    const dst = strip(raw);
    const same = translator === 'claude' ? dst.replace(/\s+/g, '') === b.src.replace(/\s+/g, '')
      : dst === strip(b.src) || (translator === 'plamo' && dst === oneLine(b.src));
    if (dst === '' || same) {
      out.same += 1;
      if (keptForeign(b, targetLang)) out.kept = (out.kept || 0) + 1;
      return null;
    }
    if (dst.length > MAX_DST_CHARS) { out.failed += 1; return null; }
    out.items.push({ id: b.id, dst });
    return dst;
  };
  if (translator === 'google') {
    const got = await translatePlain(google, todo.map((b) => b.src), { targetLang, signal, timeoutMs, urgent: true });
    if (signal && signal.aborted) throw codeError('CANCELLED');
    todo.forEach((b, i) => accept(b, got[i]));
    allFailed();
    return out;
  }
  if (translator === 'claude') {
    const ids = todo.map((b) => b.id);
    const run = claude || imageText.directRunner({ settings, timeoutMs, signal });
    const res = await run({
      prompt: imageText.buildTextPrompt(todo, targetLang), systemPrompt: imageText.loadTextSystemPrompt(),
      validate: (data) => { imageText.decodeTextOutput(data, ids); },
    });
    if (signal && signal.aborted) throw codeError('CANCELLED');
    let got;
    try { got = imageText.decodeTextOutput(res.data, ids); } catch { throw codeError('SCHEMA_MISMATCH', { retried: Boolean(res.retried) }); }
    todo.forEach((b) => accept(b, got.dst.get(b.id)));
    allFailed();
    return { ...out, retried: Boolean(res.retried) };
  }
  if (!plamo) throw codeError('PLAMO_MISSING');
  const glossary = plamoGlossaryOf(settings);
  let session;
  try {
    session = plamo.begin({ caller: 'image', urgent: true, timeoutMs, settings, glossary });
  } catch (e) {
    throw codeError(publicCode(e), { retried: Boolean(e && e.retried) });
  }
  const onAbort = () => session.cancel();
  if (signal) { if (signal.aborted) onAbort(); else signal.addEventListener('abort', onAbort, { once: true }); }
  try {
    out.joinFallback = await translatePlamo(todo, {
      session, targetLang, glossary, accept,
      onFail: (e) => { lastCode = publicCode(e); out.failed += 1; },
      stopIfFatal: (e) => {
        if (isFatal(e) || (signal && signal.aborted)) throw codeError(publicCode(e), { retried: Boolean(e && e.retried) });
      },
    });
    allFailed();
  } finally {
    if (signal) signal.removeEventListener('abort', onAbort);
    session.end();
  }
  return out;
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function resultBlocks(blocks, items, drawnIds) {
  const dstOf = new Map(items.map((it) => [it.id, it.dst]));
  const out = [];
  let total = 0;
  let over = 0;
  for (const b of blocks) {
    if (!drawnIds.has(b.id) || !dstOf.has(b.id)) continue;
    const dst = dstOf.get(b.id);
    if (total + b.src.length + dst.length > MAX_TOTAL_CHARS) { over += 1; continue; }
    total += b.src.length + dst.length;
    out.push({ box: b.box.slice(), dir: b.dir, src: b.src, dst });
  }
  return { blocks: out, over };
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

async function cacheSet(cache, key, entry, log) {
  try { await cache.set(key, entry); } catch (e) {
    log.warn(`[yakuru] ${ts()} 警告：寫入圖片翻譯快取失敗（${(e && e.code) || (e && e.name) || 'ERROR'}）`);
  }
}

function parseCachedText(data, wh, skips = SKIPS) {
  if (!isPlainObject(data) || data.route !== 'local' || data.width !== wh.width || data.height !== wh.height || !Array.isArray(data.items)) return null;
  try {
    const blocks = checkBlocks(data.blocks, wh, skips);
    const ids = new Set(blocks.map((b) => b.id));
    const seen = new Set();
    const items = data.items.map((e) => {
      if (!Array.isArray(e) || e.length !== 2) throw new Error('item');
      const [id, dst] = e;
      if (!ids.has(id) || seen.has(id) || typeof dst !== 'string' || strip(dst) === '' || dst.length > MAX_DST_CHARS) throw new Error('item');
      seen.add(id);
      return { id, dst };
    });
    if (!validOverLimit(data.overLimit, blocks)) return null;
    return { blocks, items, overLimit: data.overLimit || 0 };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

const installed = (local) => Boolean(local.host && local.host.available());
const canJudgeLong = (local) => installed(local) && local.reader === LONG_NEEDS.reader;

async function comicFromCache({ cache, log, local }, { routeKey, textKey, header, stacked, long, hooks }) {
  const known = await hooks.readCacheData(cache, routeKey, log);
  if (known && typeof known.comic === 'boolean') return known.comic;
  if (long) return null;
  const text = parseCachedText(await hooks.readCacheData(cache, textKey, log), header);
  if (!text || !isComicPage({ blocks: text.blocks, color: 1, reader: local.reader, width: header.width }, { stacked })) return null;
  await cacheSet(cache, routeKey, comicRouteEntry(true), log);
  return true;
}

async function runLocalRoute(entry, ctx, { buffer, header, imageHash, long, oneStageKey, t0, downloadMs, hooks }) {
  const { state, cache, log, local, req, history } = ctx;
  const byClaude = local.translator === 'claude';
  const d = entry.desc;
  const tag = () => `task=image route=local model=${local.model} translator=${local.translator} urlHost=${d.host} bytes=${d.bytes} dims=${d.dims}`;
  const keyArgs = { imageHash, targetLang: req.targetLang, translator: local.translator, reader: local.reader, plamo: local.plamoFp, model: local.model, thinking: local.thinking };
  const renderKey = localRenderCacheKey(keyArgs);
  const textKey = localTextCacheKey(keyArgs);
  const stacked = Boolean(req.stacked) && !long;
  const routeKey = comicRouteKey(imageHash, { stacked, reader: local.reader });
  const recKey = stacked ? `${renderKey}|stacked` : renderKey;
  const goOneStage = (reason, detail, route = 'one-stage') => {
    delete d.route;
    entry.stage = 'start';
    entry.claudeRec = null;
    log.info(`[yakuru] ${ts()} 圖片翻譯路線 ${tag().replace('route=local', `route=${route}`)} reason=${reason}${detail ? ` detail=${detail}` : ''}`);
    return entry.settled;
  };
  try {
    const comic = byClaude ? await comicFromCache(ctx, { routeKey, textKey, header, stacked, long, hooks }) : true;
    if (entry.settled) return true;
    if (comic === false) return goOneStage('route-cached');
    const maintained = () => Boolean(ctx.maintenance && ctx.maintenance());
    const base = comic || !installed(local) || maintained() ? await hooks.readCachedResult(cache, renderKey, log, true) : null;
    const hit = base ? hooks.renderedFrom(base) : null;
    if (entry.settled) return true;
    if (hit) {
      d.route = 'local';
      const durationMs = Date.now() - t0;
      log.info(`[yakuru] ${ts()} 圖片翻譯 ${tag()} blocks=${hit.blocks.length} cached=true durationMs=${durationMs} result=ok src=${d.src}`);
      history.add({ task: 'image', model: local.model, count: hit.blocks.length, route: 'manga', durationMs, cached: true, retried: false, ok: true });
      settleEntry(state.jobs, entry, true, { result: hit, cached: true, retried: false, durationMs });
      return true;
    }
    if (byClaude) {
      if (!installed(local)) return goOneStage('not-installed', null, 'builtin');
      if (long) {
        const read = await hooks.readCachedResult(cache, oneStageKey, log, true);
        if (entry.settled) return true;
        if (read && hooks.renderedFrom(read)) return goOneStage('one-stage-cached');
      }
      if (state.claude.has(oneStageKey)) return goOneStage('one-stage-running');
    }
    let rec = state.claude.get(recKey);
    if (!rec) {
      if (maintained()) {
        if (byClaude) return goOneStage('maintenance');
        throw codeError('COMPONENT_MAINTENANCE');
      }
      if (!installed(local)) throw renderError('MANGA_LOCAL_NOT_INSTALLED', 'not-installed');
      const cachedText = comic ? parseCachedText(await hooks.readCacheData(cache, textKey, log), header) : null;
      if (entry.settled) return true;
      rec = state.claude.get(recKey);
      if (!rec) {
        rec = startLocal(ctx, {
          keys: { rec: recKey, render: renderKey, text: textKey, route: routeKey }, cachedText, buffer, header, desc: { ...d, route: 'local' }, stacked, long, t0, hooks,
        });
      }
    }
    rec.count += 1;
    entry.stage = 'wait-claude';
    entry.claudeRec = rec;
    d.route = 'local';
    const value = await rec.promise;
    if (entry.settled) return true;
    if (value.late) {
      value.late.users += 1;
      entry.late = value.late;
    }
    if (value.fallback) return goOneStage(value.fallback, value.detail);
    const tm = value.timing || {};
    const r = value.result;
    const part = r.partial || r.missed > 0 ? `partial=true${r.missed > 0 ? ` missed=${r.missed}` : ''} ` : '';
    log.info(`[yakuru] ${ts()} 圖片翻譯 ${tag()} blocks=${r.blocks.length} cached=${value.cached} durationMs=${Date.now() - t0} downloadMs=${downloadMs} `
      + `analyzeMs=${tm.analyzeMs || 0} ${byClaude ? `queueMs=${tm.queueMs || 0} ` : ''}translateMs=${tm.translateMs || 0} renderMs=${tm.renderMs || 0} ${part}result=ok src=${d.src}`);
    settleEntry(state.jobs, entry, true, value);
  } catch (err) {
    const pub = hooks.publicError(err, log);
    if (pub.code !== 'CANCELLED' && !entry.settled) {
      try {
        log.info(`[yakuru] ${ts()} 圖片翻譯 ${tag()} cached=false durationMs=${Date.now() - t0} result=${pub.code}${pub.detail ? ` detail=${pub.detail}` : ''} src=${d.src}`);
        if (!hooks.isRecorded(pub)) {
          history.add({ task: 'image', model: local.model, count: 0, route: 'manga', durationMs: Date.now() - t0, cached: false, retried: Boolean(pub.retried), ok: false, error: hooks.errorInfo(pub) });
        }
      } catch { }
    }
    settleEntry(state.jobs, entry, false, pub);
  }
  return true;
}

function startLocal(ctx, { keys, cachedText, buffer: buf, header, desc, stacked, long, t0, hooks }) {
  const { req, cache, history, log, state, local, timeoutMs } = ctx;
  let buffer = buf;
  const byClaude = local.translator === 'claude';
  const { width, height, mediaType } = header;
  const rec = { key: keys.rec, count: 0, phase: 'wait-render', job: null, ctl: new AbortController(), renderWait: null, promise: null };
  const stopped = () => codeError(state.closed ? 'SHUTTING_DOWN' : 'CANCELLED');
  const timing = { analyzeMs: 0, translateMs: 0, renderMs: 0 };
  const tag = `task=image route=local model=${local.model} translator=${local.translator} urlHost=${desc.host} dims=${desc.dims}`;
  const blocked = ctx.maintenance || undefined;
  const oneStage = (reason, detail) => Object.assign(new Error(reason), { oneStage: reason, detail });
  const localStep = async (name, run) => {
    try { return await run(); } catch (err) {
      if (!byClaude || rec.ctl.signal.aborted || (err && NO_FALLBACK.has(err.code))) throw err;
      const pub = hooks.publicError(err, log);
      throw oneStage(`${name}-failed`, pub.detail || pub.code);
    }
  };
  const askClaude = (call) => {
    rec.phase = 'wait-claude';
    rec.job = hooks.enqueueClaudeText(ctx, rec, { desc, timing, stopped, call });
    return rec.job.promise;
  };
  const image = () => ({ imageBase64: buffer.toString('base64'), mediaType, width, height });

  const keepSlot = height > imageRender.MAX_RENDER_SIDE && !byClaude;
  let release = null;
  const releaseSlot = () => { if (release) { release(); release = null; } };
  // 翻譯不一定會馬上停，中止當下就放（plans/yakuru-webtoon.md）
  rec.ctl.signal.addEventListener('abort', releaseSlot, { once: true });

  async function slot(phase, run, signal = rec.ctl.signal) {
    if (signal.aborted) throw stopped();
    if (!release) {
      rec.phase = 'wait-render';
      const wait = state.render.acquire();
      const leave = () => wait.cancel(stopped());
      rec.renderWait = wait;
      signal.addEventListener('abort', leave, { once: true });
      try { release = await wait.promise; } finally { rec.renderWait = null; signal.removeEventListener('abort', leave); }
    }
    try {
      if (signal.aborted) throw stopped();
      rec.phase = phase;
      if (state.late) state.late.ctl.abort();
      return await run(signal);
    } catch (err) {
      if (signal.aborted) throw stopped();
      throw err;
    } finally {
      if (!keepSlot || phase === 'rendering') releaseSlot();
    }
  }

  const pageGate = byClaude && !long;
  const gates = () => {
    if (long) return { comicGate: LONG_COMIC_AREA };
    return pageGate ? { pageGate: stacked ? 'stacked' : 'single' } : {};
  };
  const analyze = (signal) => localStep('analyze', async () => {
    const a = checkAnalyzeOutput(
      await slot('analyzing', (s) => local.host.analyze({ ...image(), ...gates() }, { signal: s, blocked, ...(long ? { needs: LONG_NEEDS } : {}) }), signal),
      { width, height }, { gate: long, pageGate },
    );
    if (long && (a.degraded || a.reader !== LONG_NEEDS.reader || a.device !== LONG_NEEDS.device)) throw bad('wrong-worker');
    return a;
  });

  function noteRouteLate(work, ctl) {
    const late = { ctl, users: 0 };
    state.late = late;
    work.then(async (a) => {
      if (ctl.signal.aborted) return;
      const comic = isLongComic(a.comic);
      log.info(`[yakuru] ${ts()} 漫畫本機找字 ${tag} result=late comic=${comic}`);
      await cacheSet(cache, keys.route, comicRouteEntry(comic), log);
    }).catch(() => {}).finally(() => { if (state.late === late) state.late = null; });
    return late;
  }

  async function analyzeInTime() {
    const ctl = new AbortController();
    const stop = () => ctl.abort();
    let timer = null;
    const due = new Promise((resolve) => { timer = setTimeout(() => resolve(null), Math.max(0, t0 + timeoutMs * LONG_JUDGE_SHARE - Date.now())); });
    rec.ctl.signal.addEventListener('abort', stop, { once: true });
    try {
      const work = analyze(ctl.signal);
      const a = await Promise.race([work, due]);
      if (a) return a;
      if (rec.ctl.signal.aborted) throw stopped();
      const sent = rec.phase === 'analyzing';
      if (!sent) stop();
      throw Object.assign(oneStage('gate-timeout'), sent ? { late: noteRouteLate(work, ctl) } : {});
    } finally {
      clearTimeout(timer);
      rec.ctl.signal.removeEventListener('abort', stop);
    }
  }

  rec.promise = (async () => {
    const start = Date.now();
    try {
      let blocks;
      let items;
      let noCache = false;
      let overLimit = 0;
      let failed = 0;
      let kept = 0;
      let retried = false;
      let device = null;
      if (cachedText) {
        ({ blocks, items, overLimit } = cachedText);
        kept = countKept(blocks, items, req.targetLang);
      } else {
        const t1 = Date.now();
        const a = await (long ? analyzeInTime() : analyze());
        timing.analyzeMs = Date.now() - t1;
        ({ blocks, overLimit } = a);
        device = a.device;
        const skipped = blocks.filter((b) => b.skip !== null).length;
        log.info(`[yakuru] ${ts()} 漫畫本機找字 ${tag} durationMs=${timing.analyzeMs} result=ok${a.why ? ` why=${a.why}` : ''} color=${a.color} blocks=${blocks.length} skipped=${skipped} `
          + `reader=${a.reader} device=${a.device}${a.degraded ? ' degraded=true' : ''} detectMs=${a.ms.detect} ocrMs=${a.ms.ocr}${a.edge ? ` edge=${a.edge}` : ''}${a.unread ? ` unread=${a.unread}` : ''}${a.overLimit ? ` overLimit=${a.overLimit}` : ''}`
          + `${a.comic ? ` comicArea=${a.comic.area} comicText=${a.comic.text} gated=${a.comic.gated}` : ''}${a.pageGated ? ' pageGated=true' : ''}${stacked ? ' stacked=true' : ''}`);
        if (a.degraded || a.reader !== local.reader) noCache = true;
        if (rec.ctl.signal.aborted) throw stopped();
        if (byClaude) {
          const comic = long ? isLongComic(a.comic) : !a.pageGated && isComicPage({ ...a, width }, { stacked });
          const sure = !a.degraded && (comic || !stacked || a.reader === local.reader);
          if (sure) await cacheSet(cache, keys.route, comicRouteEntry(comic), log);
          if (!comic) throw oneStage('not-comic');
          if (rec.ctl.signal.aborted) throw stopped();
        }
        rec.phase = 'translating';
        const t2 = Date.now();
        const tr = await translateBlocks(blocks, {
          translator: local.translator, google: local.google, plamo: local.plamo, claude: askClaude, targetLang: req.targetLang,
          signal: rec.ctl.signal, timeoutMs, settings: local.settings,
        });
        timing.translateMs = Date.now() - t2;
        if (rec.ctl.signal.aborted) throw stopped();
        ({ items } = tr);
        ({ failed, kept = 0 } = tr);
        retried = tr.retried === true;
        log.info(`[yakuru] ${ts()} 漫畫本機翻譯 ${tag} durationMs=${timing.translateMs} todo=${tr.todo} items=${items.length} same=${tr.same}${kept ? ` kept=${kept}` : ''} failed=${tr.failed}${tr.joinFallback === undefined ? '' : ` joinFallback=${tr.joinFallback}`}`);
        if (failed === 0 && !noCache) {
          await cacheSet(cache, keys.text, {
            task: 'image', model: local.model, promptVersion: LOCAL_VERSION,
            data: { route: 'local', width, height, blocks, items: items.map((it) => [it.id, it.dst]), ...(overLimit ? { overLimit } : {}) },
          }, log);
        }
      }
      if (rec.ctl.signal.aborted) throw stopped();
      let rendered = null;
      let drawnIds = new Set();
      if (items.length) {
        const t3 = Date.now();
        const out = await localStep('render', async () => checkRenderOutput(
          await slot('rendering', (signal) => local.host.render({ ...image(), targetLang: req.targetLang, blocks, items }, { signal, blocked })),
          { width, height, itemIds: new Set(items.map((it) => it.id)) },
        ));
        timing.renderMs = Date.now() - t3;
        if (out.degraded) noCache = true;
        if (out.device) device = out.device;
        rendered = { mediaType: out.mediaType, base64: out.base64 };
        ({ drawnIds } = out);
        const s = Object.entries(out.stats).map(([k, v]) => ` ${k}=${v}`).join('');
        log.info(`[yakuru] ${ts()} 譯圖 ${tag} blocks=${items.length} durationMs=${timing.renderMs} result=ok outBytes=${Math.floor((out.base64.length * 3) / 4)}${out.degraded ? ' degraded=true' : ''}${s}`);
      }
      buffer = null;
      const rb = resultBlocks(blocks, items, drawnIds);
      const result = { width, height, blocks: rb.blocks, keep: [], rendered: rb.blocks.length ? rendered : null };
      const missedOther = items.length - drawnIds.size + rb.over + skipCount(blocks, 'unread') + overLimit + kept;
      const missed = missedOther + skipCount(blocks, 'edge');
      if (missed > 0) result.missed = missed;
      const seam = seamOf(blocks, header);
      if (seam) {
        const font = talkFont(blocks);
        Object.assign(result, { seam: font === undefined ? seam : { ...seam, font }, missedOther: missedOther + failed });
      }
      if (failed > 0) result.partial = true;
      if (failed === 0 && !noCache) {
        await cacheSet(cache, keys.render, { task: 'image', model: local.model, promptVersion: LOCAL_VERSION, data: result }, log);
      }
      const durationMs = Date.now() - start;
      history.add({ task: 'image', model: local.model, count: result.blocks.length, route: 'manga', durationMs, cached: Boolean(cachedText), retried, ok: true });
      return { result, cached: Boolean(cachedText), retried, durationMs, timing: { ...timing }, device };
    } catch (err) {
      buffer = null;
      if (err && err.oneStage && !rec.ctl.signal.aborted) return { fallback: err.oneStage, detail: err.detail, late: err.late };
      const pub = hooks.publicError(rec.ctl.signal.aborted ? stopped() : err, log);
      if (pub.code !== 'CANCELLED' && pub.code !== 'SHUTTING_DOWN') {
        log.info(`[yakuru] ${ts()} 漫畫本機 ${tag} phase=${rec.phase} durationMs=${Date.now() - start} result=${pub.code}${pub.detail ? ` detail=${pub.detail}` : ''}`);
        if (!hooks.isRecorded(pub)) {
          history.add({ task: 'image', model: local.model, count: 0, route: 'manga', durationMs: Date.now() - start, cached: false, retried: Boolean(pub.retried), ok: false, error: hooks.errorInfo(pub) });
          hooks.markRecorded(pub);
        }
      }
      throw pub;
    } finally {
      releaseSlot();
    }
  })();
  return hooks.registerRec(state, rec);
}

function translatorOf(settings) {
  const v = isPlainObject(settings.image) ? settings.image.translator : undefined;
  return TRANSLATORS.has(v) ? v : 'claude';
}

function localContext(settings, deps) {
  const temporary = deps.engine === 'google';
  const translator = temporary ? 'google' : translatorOf(settings);
  const host = deps.mangaLocal || null;
  let reader = 'manga-ocr';
  try { if (host && typeof host.readerWanted === 'function') reader = host.readerWanted(); } catch { reader = 'manga-ocr'; }
  return {
    host, translator, temporary, reader: READERS.has(reader) ? reader : 'manga-ocr',
    model: translator === 'claude' ? settings.models.image : LOCAL_MODEL,
    thinking: isPlainObject(settings.image) && settings.image.thinking === true,
    plamoFp: translator === 'plamo' ? glossaryFingerprint(settings) : undefined,
    settings, google: deps.google || null, plamo: deps.plamo || null,
  };
}

module.exports = {
  LOCAL_VERSION,
  LOCAL_RENDER_VERSION,
  LOCAL_MODEL,
  COMIC_RULE_VERSION,
  LOCAL_STAT_KEYS,
  SKIPS,
  READERS,
  DEVICES,
  isPlainObject,
  codeError,
  checkBox,
  cleanMs,
  checkDrawnIds,
  validFont,
  talkFont,
  keptForeign,
  countKept,
  seamOf,
  cachedSeam,
  localInput,
  cacheSet,
  checkBlocks,
  checkAnalyzeOutput,
  checkRenderOutput,
  localTextCacheKey,
  localRenderCacheKey,
  historyFor,
  translateBlocks,
  resultBlocks,
  parseCachedText,
  translatorOf,
  isComicPage,
  comicRouteKey,
  localContext,
  installed,
  canJudgeLong,
  runLocalRoute,
};
