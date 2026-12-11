'use strict';
// 本機 PLaMo 的譯文檢查與上下文挑選（plans/imt-lite-plamo-quality.md 第 1、3 樣；修訂 1 R2、R3）。純函式，不 require 本專案任何模組。
//
// 安全方向：規則式判斷有疑義時，一律往「不判壞」定——寧可放過壞譯文，也不要把正確譯文判壞。
// 判壞的後果是那段退回原文（直播那句顯示原文、網頁／影片字幕那段保留原文、反白／輸入框回錯誤）而且不寫快取；
// 門檻只在真模型把關（tools/plamo-check-eval.js）證明沒有誤判時才收緊。
//
// checkTranslation({ src, dst, lang, srcLang, glossary }) → { ok: true } | { ok: true, watch: 'copy-latin' } | { ok: false, reason, detail? }
//   lang：PLaMo 的 output lang（zh-hant、zh-hans、en、ja、ko）；srcLang：直播時 Whisper 判的原文語言（其他功能 null）；
//   glossary：這一片實際放進提示的詞條 [{ source, target }]。
// 判準順序固定、先中先回（修訂 1 R2）：
//   1. G 亂碼（reason 'garbage'，detail fffd｜control｜tag｜pua）：一律看原始輸出（R3）——U+FFFD、C0 控制字元（Tab、LF、CR 除外）與
//      U+007F–U+009F、PLaMo 的控制標記「<|plamo:」、私用區字元；fffd／control／pua 原文也有就不算。
//   2. 原文與譯文正規化後相同（照抄）：只由 C 決定，不再套 K／H。C 判壞（reason 'copy'）要原文有「目標語言不該有的文字」：
//      目標不是 ja 而原文平假名（不算の）≥ KANA_MIN 個、又不是中文原文；目標不是 ko 而原文諺文 ≥ HANGUL_MIN 個；目標是 en 而原文漢字 ≥
//      COPY_HAN_MIN_EN 個。豁免：整句只有語氣詞（FILLERS）、沒有那些文字（純數字、符號、網址、拉丁字母、只有片假名）。
//      拉丁字母原文照抄只回 watch 'copy-latin'（不判壞，呼叫端記次數；計畫 D2）。
//   3. 不同時才套 K（reason 'kana'：殘留平假名）、H（reason 'hangul'：殘留諺文），再套 R（reason 'repeat'：短迴圈重複）。
//      K／H 計算前先去掉命中詞條的原文與譯文、引號與書名號裡的內容（只用在 K／H，不影響 G、C、R——R3）。
// 前處理（G 以外都做）：去掉 HTML 標籤（網頁行內模式的 <a i=k>）、解開實體；原文、譯文兩邊一起做。
// 不處理清單見計畫「安全方向與不處理清單」（片假名殘留、引號裡沒翻的字、英文整句沒翻、目標 ja 的漢字照抄、mojibake、意思錯…）。
//
// pickContext(history, text, { maxItems, maxChars })：組提示時要附的前幾句——先取最後 maxItems 對（不往更舊的補），
//   拿掉「原文＝譯文」的那一對（isCopyPair）與和目前這句近似重複的舊句（nearDuplicate），再照 maxChars 從最舊的丟。

// ---- 門檻（具名常數；每個都說明它代表的狀態條件與依據）----

// K／H：原文與譯文各至少要有幾個平假名（不算「の」）／諺文。代表「這是一段日文／韓文的語法尾巴」：最短而一看就是日文語法的
// 尾巴（ました、ですね）是 3 個平假名，韓文是一個詞加語尾；1–2 個可能是顏文字或零星的「ね」，往安全方向放過。
const KANA_MIN = 3;
const HANGUL_MIN = 3;
// K／H：譯文裡平假名／諺文佔全部字母（\p{L}）的比例下限。代表「這句的語法還是原文語言，不是目標語言」。
// 一般日文句子平假名約佔 3–6 成；真模型把關（150+ 筆語料）裡正確的中文譯文殘留比例都遠低於此。
const SCRIPT_RATIO = 0.3;
// C（目標 en）：照抄的原文至少要有幾個漢字才算「中文或日文整句沒翻」；2–3 個常是人名、地名（東京、大谷）。
const COPY_HAN_MIN_EN = 4;
// C-L：照抄的原文至少要有幾個拉丁字母才記 watch（只記次數）
const LATIN_WATCH_MIN = 2;
// R：譯文裡同一個單位連續出現幾次算「自己停下來的短迴圈」。單位 1 個字：≥ 8 次；2–10 個字：≥ 4 次。
// 中文正常的加強語氣是 3 次（加油加油加油）、笑聲最多五六個字；重複到截斷長度的鬼打牆已由 stop_type limit 擋下。
const REPEAT_UNIT_MAX = 10;
const REPEAT_SINGLE_MIN = 8;
const REPEAT_MULTI_MIN = 4;
// R：原文本身就有重複（同一個字連續 ≥ 3 次，或 2–10 字的單位連續 ≥ 2 次：www、はいはい、ねえねえ）→ 整條重複規則不做
const SRC_REPEAT_SINGLE_MIN = 3;
const SRC_REPEAT_MULTI_MIN = 2;
// nearDuplicate：較短那句（正規化後）不到幾個字一律不算重複。短問短答（できましたか？→できました。）要靠上一句才翻得對
const NEAR_DUP_MIN_CHARS = 8;
// nearDuplicate：較短那句的字元雙字組有幾成也出現在另一句（計次數的交集）就算重複。代表「措辭大半相同，只差語尾或一兩個詞」，
// 模型會把舊譯文當範本照抄
const NEAR_DUP_OVERLAP = 0.6;

// K 只對這些目標做；H 只對這些目標做
const KANA_TARGETS = new Set(['zh-hant', 'zh-hans', 'ko', 'en']);
const HANGUL_TARGETS = new Set(['zh-hant', 'zh-hans', 'ja', 'en']);

// 語氣詞清單（修訂 5：只略過明確的語氣詞，可擴充）。整句去掉標點、符號、空白、轉小寫後只由這些組成才算
const FILLERS = Object.freeze(['えっ', 'えー', 'ええ', 'え', 'あー', 'ああ', 'あっ', 'あ', 'うーん', 'ううん', 'うん', 'んー', 'ん',
  'はい', 'おー', 'おお', 'お', 'へー', 'ほー', 'okay', 'ok', 'lmao', 'lol', 'w', 'uhm', 'uh', 'um', 'hmm', 'mm',
  'oh', 'ah', 'yeah', 'yep', 'wow']);

// 只由語氣詞組成 → true（沒有字數規則；去掉標點、符號、空白後是空的也算）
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

// 中文原文的記號：含任一字就當中文原文，K 與「以假名為準的照抄」都不做。這些字在現代日文裡幾乎不用。
// 故意不收的字（日文也常用）：的 了 在 他 会 個 為 还／還 没 与
const CHINESE_ONLY = new Set(Array.from('這这們们嗎吗呢她妳沒說说會麼么什吧啊對对'));
function srcIsChinese(s) {
  for (const ch of s) if (CHINESE_ONLY.has(ch)) return true;
  return false;
}

const HIRA_RE = /(?!の)\p{Script=Hiragana}/gu;
const HANGUL_RE = /\p{Script=Hangul}/gu;
const HAN_RE = /\p{Script=Han}/gu;
const LATIN_RE = /\p{Script=Latin}/gu;
const LETTER_RE = /\p{L}/gu;
const UNIT_LETTER_RE = /[\p{Lo}\p{Lu}\p{Ll}]/u;   // 重複單位裡要有的字（標點、ー 這類 \p{Lm} 不算）
const count = (s, re) => { const m = s.match(re); return m ? m.length : 0; };

const CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/;
const PUA_RE = /[-\u{F0000}-\u{FFFFD}\u{100000}-\u{10FFFD}]/u;
const PLAMO_TAG = '<|plamo:';
const QUOTE_RE = /「[^「」]*」|『[^『』]*』|《[^《》]*》|〈[^〈〉]*〉|【[^【】]*】|“[^“”]*”|"[^"]*"/g;

const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function decodeEntities(s) {
  return s.replace(/&(#[xX][0-9a-fA-F]{1,6}|#[0-9]{1,7}|[a-zA-Z]{2,8});/g, (m, e) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : m;
    }
    const v = NAMED_ENTITIES[e.toLowerCase()];
    return v === undefined ? m : v;
  });
}
// 去掉 HTML 標籤（<a i=k>、</a>、<br>）、解開實體
const plainText = (s) => decodeEntities(String(s).replace(/<[^<>]*>/g, ''));

// NFKC、轉小寫、去掉空白與標點符號
function normalizeForCompare(s) {
  return String(s == null ? '' : s).normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');
}

// G：原始輸出裡的亂碼 → detail；沒有 → null
function garbageOf(src, dst) {
  if (dst.includes('�') && !src.includes('�')) return 'fffd';
  if (CONTROL_RE.test(dst) && !CONTROL_RE.test(src)) return 'control';
  if (dst.includes(PLAMO_TAG)) return 'tag';
  if (PUA_RE.test(dst) && !PUA_RE.test(src)) return 'pua';
  return null;
}

// C：照抄時的判定（豁免先）
function copyVerdict(ps, lang) {
  if (isFillerOnly(ps)) return { ok: true };
  if (lang !== 'ja' && count(ps, HIRA_RE) >= KANA_MIN && !srcIsChinese(ps)) return { ok: false, reason: 'copy' };
  if (lang !== 'ko' && count(ps, HANGUL_RE) >= HANGUL_MIN) return { ok: false, reason: 'copy' };
  if (lang === 'en' && count(ps, HAN_RE) >= COPY_HAN_MIN_EN) return { ok: false, reason: 'copy' };
  if (lang !== 'en' && count(ps, LATIN_RE) >= LATIN_WATCH_MIN) return { ok: true, watch: 'copy-latin' };
  return { ok: true };
}

// K／H 的前處理：去掉命中詞條的原文與譯文（長的先），再去掉引號、書名號裡的內容。
// 原文去引號後沒有字母（整句都是引號）→ 兩邊都改用去引號前的文字（照常檢查）
function residueText(ps, pd, glossary) {
  const terms = [];
  for (const g of Array.isArray(glossary) ? glossary : []) {
    if (!g || typeof g !== 'object') continue;
    for (const t of [g.source, g.target]) if (typeof t === 'string' && t) terms.push(t);
  }
  terms.sort((a, b) => b.length - a.length);
  let s = ps;
  let d = pd;
  for (const t of terms) { s = s.split(t).join(' '); d = d.split(t).join(' '); }
  const qs = s.replace(QUOTE_RE, ' ');
  if (count(qs, LETTER_RE) === 0) return { s, d };
  return { s: qs, d: d.replace(QUOTE_RE, ' ') };
}

function residual(d, re, min) {
  const n = count(d, re);
  if (n < min) return false;
  const letters = count(d, LETTER_RE);
  return letters > 0 && n / letters >= SCRIPT_RATIO;
}

// 單位本身是不是更短單位的重複（「哈哈」「ーー」）：這種交給較短的單位長度判（單字有自己的門檻）
function periodic(unit) {
  for (let p = 1; p < unit.length; p++) {
    if (unit.length % p !== 0) continue;
    let same = true;
    for (let i = p; i < unit.length && same; i++) same = unit[i] === unit[i - p];
    if (same) return true;
  }
  return false;
}

// 逐位置掃描的週期偵測（不用會回溯的 regex）：對每個單位長度 u，run＝連續有幾個位置 x 滿足 chars[x] === chars[x+u]；
// run ≥ (need − 1) × u 就表示有一段以 u 為週期、重複 need 次的子字串。O(長度 × REPEAT_UNIT_MAX × 單位長度)。
// tailSlack（只給譯文用）：多字單位的最後一次可以少最後一個字——迴圈常用分隔字元串起來，最後一個分隔字元換成句號
// （謝謝大家，謝謝大家，謝謝大家，謝謝大家。）。多字單位要是「本身不是更短單位的重複」，否則 7 個哈會被當成「哈哈」×3.5
function hasLoop(chars, singleMin, multiMin, tailSlack = 0) {
  for (let u = 1; u <= REPEAT_UNIT_MAX; u++) {
    const need = u === 1 ? singleMin : multiMin;
    const want = (need - 1) * u - (u === 1 ? 0 : tailSlack);
    if (chars.length < want + u) continue;
    let run = 0;
    for (let x = 0; x + u < chars.length; x++) {
      if (chars[x] !== chars[x + u]) { run = 0; continue; }
      run += 1;
      if (run >= want) {
        const start = x - run + 1;
        const unit = chars.slice(start, start + u);
        if (UNIT_LETTER_RE.test(unit.join('')) && (u === 1 || tailSlack === 0 || !periodic(unit))) return true;
      }
    }
  }
  return false;
}

const lang0 = (l) => (typeof l === 'string' && l ? l.split('-')[0].toLowerCase() : null);

function checkTranslation({ src, dst, lang, srcLang = null, glossary = [] } = {}) {
  const rawSrc = src == null ? '' : String(src);
  const rawDst = dst == null ? '' : String(dst);
  const g = garbageOf(rawSrc, rawDst);
  if (g) return { ok: false, reason: 'garbage', detail: g };
  const ps = plainText(rawSrc);
  const pd = plainText(rawDst);
  if (normalizeForCompare(ps) === normalizeForCompare(pd)) return copyVerdict(ps, lang);
  const sl = lang0(srcLang);
  const { s, d } = residueText(ps, pd, glossary);
  if (KANA_TARGETS.has(lang) && !srcIsChinese(ps) && (sl === null || sl === 'ja')
    && count(s, HIRA_RE) >= KANA_MIN && residual(d, HIRA_RE, KANA_MIN)) return { ok: false, reason: 'kana' };
  if (HANGUL_TARGETS.has(lang) && (sl === null || sl === 'ko')
    && count(s, HANGUL_RE) >= HANGUL_MIN && residual(d, HANGUL_RE, HANGUL_MIN)) return { ok: false, reason: 'hangul' };
  if (hasLoop(Array.from(pd), REPEAT_SINGLE_MIN, REPEAT_MULTI_MIN, 1) && !hasLoop(Array.from(ps), SRC_REPEAT_SINGLE_MIN, SRC_REPEAT_MULTI_MIN)) {
    return { ok: false, reason: 'repeat' };
  }
  return { ok: true };
}

// ---- 第 3 樣：上下文挑選 ----

const isCopyPair = (src, dst) => normalizeForCompare(src) === normalizeForCompare(dst);

function bigrams(chars) {
  const m = new Map();
  for (let i = 0; i + 1 < chars.length; i++) {
    const k = chars[i] + chars[i + 1];
    m.set(k, (m.get(k) || 0) + 1);
  }
  return m;
}

function nearDuplicate(a, b) {
  const x = Array.from(normalizeForCompare(a));
  const y = Array.from(normalizeForCompare(b));
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  if (short.length < NEAR_DUP_MIN_CHARS) return false;
  if (short.join('') === long.join('')) return true;
  const bs = bigrams(short);
  const bl = bigrams(long);
  let shared = 0;
  for (const [k, n] of bs) shared += Math.min(n, bl.get(k) || 0);
  return shared / (short.length - 1) >= NEAR_DUP_OVERLAP;
}

function pickContext(history, text, { maxItems, maxChars } = {}) {
  let h = Array.isArray(history) ? history.slice() : [];
  if (Number.isInteger(maxItems) && maxItems >= 0) h = maxItems === 0 ? [] : h.slice(-maxItems);
  h = h.filter((x) => x && !isCopyPair(x.src, x.dst) && !nearDuplicate(x.src, text));
  if (Number.isFinite(maxChars)) {
    while (h.length && h.reduce((n, x) => n + String(x.src).length + String(x.dst).length, 0) > maxChars) h.shift();
  }
  return h;
}

module.exports = {
  KANA_MIN, HANGUL_MIN, SCRIPT_RATIO, COPY_HAN_MIN_EN, LATIN_WATCH_MIN,
  REPEAT_UNIT_MAX, REPEAT_SINGLE_MIN, REPEAT_MULTI_MIN, SRC_REPEAT_SINGLE_MIN, SRC_REPEAT_MULTI_MIN,
  NEAR_DUP_MIN_CHARS, NEAR_DUP_OVERLAP,
  FILLERS, isFillerOnly,
  checkTranslation, pickContext, nearDuplicate, isCopyPair, normalizeForCompare,
};
