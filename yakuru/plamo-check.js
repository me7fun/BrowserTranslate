'use strict';
// 本機 PLaMo 的譯文檢查與上下文挑選（plans/imt-lite-plamo-quality.md 第 1、3 樣；修訂 1 R2、R3）。純函式，不 require 本專案任何模組。
//
//
//

const KANA_MIN = 3;
const HANGUL_MIN = 3;
const SCRIPT_RATIO = 0.3;
const COPY_HAN_MIN_EN = 4;
const LATIN_WATCH_MIN = 2;
const REPEAT_UNIT_MAX = 10;
const REPEAT_SINGLE_MIN = 8;
const REPEAT_MULTI_MIN = 4;
const REPEAT_TAIL_SLACK = 1;
const SRC_REPEAT_SINGLE_MIN = 3;
const SRC_REPEAT_MULTI_MIN = 2;
const NEAR_DUP_MIN_CHARS = 8;
const NEAR_DUP_OVERLAP = 0.6;

const KANA_TARGETS = new Set(['zh-hant', 'zh-hans', 'ko', 'en']);
const HANGUL_TARGETS = new Set(['zh-hant', 'zh-hans', 'ja', 'en']);

const FILLERS = Object.freeze(['えっ', 'えー', 'ええ', 'え', 'あー', 'ああ', 'あっ', 'あ', 'うーん', 'ううん', 'うん', 'んー', 'ん',
  'はい', 'おー', 'おお', 'お', 'へー', 'ほー', 'okay', 'ok', 'lmao', 'lol', 'w', 'uhm', 'uh', 'um', 'hmm', 'mm',
  'oh', 'ah', 'yeah', 'yep', 'wow']);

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

// 第一行是計畫列的字；第二、三行是真模型把關後補的（繁中夾日文的段落沒有第一行的字也被判成照抄，plans/imt-lite-plamo-quality.md
const CHINESE_ONLY = new Set(Array.from('這这們们嗎吗呢她妳沒說说會麼么什吧啊對对'
  + '很跟您哪啦喔哦呀嘛吃'
  + '灣臺國學體點實經發關讀寫聽覺樂歡氣戲歲錢鐵圖廣區醫藝處傳轉邊變歷樣應當從兒號舊萬來讓檔碼畫賣雞麵'
  + '个为时东车门问话语读听觉乐欢气戏岁钱铁图广艺处传转边变历样应从儿让买卖鸡电视页网线码动谁'));
const CHINESE_COMMA = '\uFF0C';
function srcIsChinese(s) {
  if (s.includes(CHINESE_COMMA)) return true;
  for (const ch of s) if (CHINESE_ONLY.has(ch)) return true;
  return false;
}

const JA_KANA_CLUSTERS = 2;
const KANA_RUN_CHAR_RE = /[\p{Script=Hiragana}\p{Script=Katakana}ー・〜]/u;
const HIRA_CHAR_RE = /\p{Script=Hiragana}/u;
function looksJapanese(s) {
  if (!/\p{Script=Han}/u.test(s)) return true;
  let clusters = 0;
  let inRun = false;
  let hasHira = false;
  for (const ch of s) {
    if (KANA_RUN_CHAR_RE.test(ch)) {
      if (!inRun) { inRun = true; hasHira = false; }
      if (HIRA_CHAR_RE.test(ch)) hasHira = true;
      continue;
    }
    if (inRun && hasHira) clusters += 1;
    inRun = false;
  }
  if (inRun && hasHira) clusters += 1;
  return clusters >= JA_KANA_CLUSTERS;
}
const japaneseSource = (s) => !srcIsChinese(s) && looksJapanese(s);

const HIRA_RE = /(?!の)\p{Script=Hiragana}/gu;
const HANGUL_RE = /[\uAC00-\uD7A3]/gu;
const HAN_RE = /\p{Script=Han}/gu;
const LATIN_RE = /\p{Script=Latin}/gu;
const LETTER_RE = /\p{L}/gu;
const UNIT_LETTER_RE = /[\p{Lo}\p{Lu}\p{Ll}]/u;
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
const plainText = (s) => decodeEntities(String(s).replace(/<[^<>]*>/g, ''));

function normalizeForCompare(s) {
  return String(s == null ? '' : s).normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');
}

function garbageOf(src, dst) {
  if (dst.includes('�') && !src.includes('�')) return 'fffd';
  if (CONTROL_RE.test(dst) && !CONTROL_RE.test(src)) return 'control';
  if (dst.includes(PLAMO_TAG)) return 'tag';
  if (PUA_RE.test(dst) && !PUA_RE.test(src)) return 'pua';
  return null;
}

function copyVerdict(ps, lang) {
  if (isFillerOnly(ps)) return { ok: true };
  if (count(ps.replace(QUOTE_RE, ' '), LETTER_RE) === 0) return { ok: true };
  if (lang !== 'ja' && count(ps, HIRA_RE) >= KANA_MIN && japaneseSource(ps)) return { ok: false, reason: 'copy' };
  if (lang !== 'ko' && count(ps, HANGUL_RE) >= HANGUL_MIN) return { ok: false, reason: 'copy' };
  if (lang === 'en' && count(ps, HAN_RE) >= COPY_HAN_MIN_EN) return { ok: false, reason: 'copy' };
  if (lang !== 'en' && count(ps, LATIN_RE) >= LATIN_WATCH_MIN) return { ok: true, watch: 'copy-latin' };
  return { ok: true };
}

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

function periodic(unit) {
  for (let p = 1; p < unit.length; p++) {
    if (unit.length % p !== 0) continue;
    let same = true;
    for (let i = p; i < unit.length && same; i++) same = unit[i] === unit[i - p];
    if (same) return true;
  }
  return false;
}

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

function identityGlossaryOnly(ps, glossary) {
  const terms = [];
  for (const g of Array.isArray(glossary) ? glossary : []) {
    if (!g || typeof g.source !== 'string' || typeof g.target !== 'string') continue;
    const n = normalizeForCompare(g.source);
    if (n && n === normalizeForCompare(g.target)) terms.push(n);
  }
  if (!terms.length) return false;
  terms.sort((a, b) => b.length - a.length);
  let rest = normalizeForCompare(ps);
  if (!rest) return false;
  for (const t of terms) rest = rest.split(t).join('');
  return rest === '';
}

const lang0 = (l) => (typeof l === 'string' && l ? l.split('-')[0].toLowerCase() : null);

function checkTranslation({ src, dst, lang, srcLang = null, glossary = [] } = {}) {
  const rawSrc = src == null ? '' : String(src);
  const rawDst = dst == null ? '' : String(dst);
  const g = garbageOf(rawSrc, rawDst);
  if (g) return { ok: false, reason: 'garbage', detail: g };
  const ps = plainText(rawSrc);
  const pd = plainText(rawDst);
  if (normalizeForCompare(ps) === normalizeForCompare(pd)) return identityGlossaryOnly(ps, glossary) ? { ok: true } : copyVerdict(ps, lang);
  const sl = lang0(srcLang);
  const { s, d } = residueText(ps, pd, glossary);
  if (KANA_TARGETS.has(lang) && japaneseSource(ps) && (sl === null || sl === 'ja')
    && count(s, HIRA_RE) >= KANA_MIN && residual(d, HIRA_RE, KANA_MIN)) return { ok: false, reason: 'kana' };
  if (HANGUL_TARGETS.has(lang) && (sl === null || sl === 'ko')
    && count(s, HANGUL_RE) >= HANGUL_MIN && residual(d, HANGUL_RE, HANGUL_MIN)) return { ok: false, reason: 'hangul' };
  if (hasLoop(Array.from(pd), REPEAT_SINGLE_MIN, REPEAT_MULTI_MIN, REPEAT_TAIL_SLACK) && !hasLoop(Array.from(ps), SRC_REPEAT_SINGLE_MIN, SRC_REPEAT_MULTI_MIN)) {
    return { ok: false, reason: 'repeat' };
  }
  return { ok: true };
}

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
  JA_KANA_CLUSTERS, REPEAT_UNIT_MAX, REPEAT_SINGLE_MIN, REPEAT_MULTI_MIN, REPEAT_TAIL_SLACK, SRC_REPEAT_SINGLE_MIN, SRC_REPEAT_MULTI_MIN,
  NEAR_DUP_MIN_CHARS, NEAR_DUP_OVERLAP,
  FILLERS, isFillerOnly,
  checkTranslation, pickContext, nearDuplicate, isCopyPair, normalizeForCompare,
};
