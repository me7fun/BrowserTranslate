'use strict';
// 網頁、反白、輸入框、影片字幕選「PLaMo 3（本機）」時共用的翻譯層（plans/imt-lite-plamo-all.md 修訂 3–5、8）。
//
// - begin({ caller, timeoutMs, urgent })：一個請求開始。建立整個請求的期限（排隊＋推論＋重試都算在內，照各功能的 timeouts 設定）
//   與取消；hold 住常駐行程（用完 release＋touch）；向共用推論層開一個 lane（直播以外同時最多 maxLanes 個，超過 QUEUE_FULL）。
//   回 session { translate(text, opts), promote(), cancel(), end(), signal }。
// - session.translate(text, { targetLang, history, extraGlossary, html })：先等行程就緒（上限 30 秒；缺檔等錯誤立刻失敗），
//   長文字依句號／換行切成每段不超過 maxChunkChars 的片段逐段送（片段之間帶上一段原文＋譯文當上下文），
//   每段的輸出上限依長度調整（nPredictFor）；仍被截斷就丟 PLAMO_TRUNCATED（明確失敗，不靜默截斷）。回 { dst, ms, retried }。
//   html:true（網頁的行內重排）：text 是 <a i=k>…</a> 寫法，切片不切開標籤，每片譯文的標籤編號對不上丟 PLAMO_TAGS（見 translate）。
//   html:true 時另外處理 PLaMo 把 < 和「〈」搞混的輸出（repairAngleTags／dropStrayAngles／angleContext，plans/yakuru-backlog-batch4.md）。
// - 詞彙表：只套使用者詞彙表（live.plamoGlossary，所有功能共用）；內建的直播用語（boss→頭目 等）只給直播字幕，
//   套到一般文字會翻錯（真機：「My boss said…」→「我的頭目說…」）。extraGlossary（影片字幕的人名對照表）排在最前面。
//   glossaryFingerprint(cfg)：使用者詞彙表（與非預設模型檔）的指紋，PLaMo 的快取輸入加上它（詞彙表或模型大小改了不命中舊譯文）。
// - 模型釘住：begin({ settings }) 用算指紋的同一份設定快照決定這個請求的模型（沒給就用 begin 當下的設定），lane 只在載入那個模型的
//   行程上推論；請求途中改了模型大小 → PLAMO_NOT_READY（整個請求失敗、不寫快取），不會把 8B 的譯文寫進 2B 的鍵。
// - 語氣詞過濾、同語略過只在直播路徑（live-plamo.js 的 translate），這裡不做。
// - 譯文檢查在推論層（live-plamo.js 的 inferOn）：一片判壞 → PLAMO_INVALID（非致命，網頁／影片字幕那段退回原文、不寫快取；
//   反白、輸入框回 502）。
// - 對外錯誤：PLAMO_PUBLIC（代碼 → [HTTP 狀態, 固定訊息]）；各功能把它併進自己的 PUBLIC_ERRORS。PLAMO_TIMEOUT（單次逾時、已重試）
//   對外換成 TIMEOUT；QUEUE_FULL、TIMEOUT（整個請求的期限）沿用既有代碼，腳本原本就會處理。
// log 只印字數、片段數、毫秒與結果代碼；不印原文、譯文。

const crypto = require('node:crypto');

const { PLAMO_TARGETS, PRIORITY, matchGlossary, plamoModelTag } = require('./live-plamo');
const { fromHtml, decodeText } = require('./google-html');
const { checkTranslation } = require('./plamo-check');

const PLAMO_MODEL = 'plamo';

// 各呼叫端一次送 PLaMo 的字數上限（超過先切句）與輸出 token 上限
const CALLER_LIMITS = Object.freeze({
  webpage: Object.freeze({ maxChunkChars: 400, maxNPredict: 1536 }),
  selection: Object.freeze({ maxChunkChars: 400, maxNPredict: 1536 }),
  input: Object.freeze({ maxChunkChars: 400, maxNPredict: 1536 }),
  subtitles: Object.freeze({ maxChunkChars: 300, maxNPredict: 1024 }),
});
// 單次 /completion 的期限（整個請求另有總期限）；直播是 8 秒（live-plamo.js），其他功能一段可能比較長
const ATTEMPT_TIMEOUT_MS = 20000;
const MIN_NPREDICT = 128;

// 會讓整個請求失敗的錯誤（其他：單段翻不出來，網頁／字幕那一段退回原文）
const FATAL_CODES = new Set(['CANCELLED', 'TIMEOUT', 'QUEUE_FULL', 'SHUTTING_DOWN', 'PLAMO_MISSING', 'PLAMO_LOAD_FAILED',
  'PLAMO_CRASHED', 'PLAMO_NOT_READY', 'PLAMO_LANG_UNSUPPORTED', 'COMPONENT_MAINTENANCE']);

// 對外錯誤（各功能併進 PUBLIC_ERRORS；影片字幕直接用這裡的 status）
const PLAMO_PUBLIC = Object.freeze({
  PLAMO_MISSING: [503, '找不到本機翻譯模型（PLaMo 3），請到設定頁「模型」分頁查看，或改回 Claude'],
  PLAMO_LOAD_FAILED: [503, '本機翻譯模型載入失敗，請到設定頁「模型」分頁重新載入，或改回 Claude'],
  PLAMO_CRASHED: [503, '本機翻譯模型意外結束，請到設定頁「模型」分頁重新載入，或改回 Claude'],
  PLAMO_NOT_READY: [503, '本機翻譯模型還沒載入完成，請稍後再試'],
  PLAMO_LANG_UNSUPPORTED: [400, '本機翻譯模型不支援這個目標語言'],
  PLAMO_TRUNCATED: [502, '本機翻譯模型無法完整翻譯這段文字（太長）'],
  PLAMO_EMPTY: [502, '本機翻譯模型沒有輸出'],
  PLAMO_HTTP_ERROR: [502, '本機翻譯請求失敗'],
  // 譯文檢查判壞（plans/imt-lite-plamo-quality.md）：反白、輸入框回這個；網頁、影片字幕不是致命錯誤（那段退回原文、不寫快取）。
  // 新舊腳本都不認得這個代碼，顯示一般的翻譯失敗訊息（不在 PLAMO_UNAVAILABLE_CODES，不會被當成「本機模型無法使用」）
  PLAMO_INVALID: [502, '本機翻譯模型沒有翻成目標語言，請改用 Claude 或稍後再試'],
  COMPONENT_MAINTENANCE: [503, '正在安裝或移除元件，請稍後再試'], // components.js 的維護鎖（安裝或移除 llama-server／PLaMo 模型中）
});

class PlamoRouteError extends Error {
  constructor(code, cause) {
    super(code);
    this.name = 'PlamoError';
    this.code = code;
    this.retried = Boolean(cause && cause.retried);
  }
}

// 任何錯誤 → 對外代碼（PLAMO_TIMEOUT → TIMEOUT；不認得的原樣，交給各功能的 publicError 換成 INTERNAL_ERROR）
function publicCode(err) {
  const code = err && typeof err.code === 'string' ? err.code : 'INTERNAL_ERROR';
  return code === 'PLAMO_TIMEOUT' ? 'TIMEOUT' : code;
}

// 影片字幕（沒有 publicError）用：帶 status 的錯誤；CANCELLED 不帶（server 不回應已斷線的請求）
const TIMEOUT_STATUS = { TIMEOUT: [504, '影片字幕翻譯超過時限'], QUEUE_FULL: [503, '排隊中的翻譯太多了，請稍後再試'], SHUTTING_DOWN: [503, '伺服器正在關閉，不再接受翻譯'] };
function httpError(err) {
  const code = publicCode(err);
  const row = PLAMO_PUBLIC[code] || TIMEOUT_STATUS[code];
  const e = new Error(row ? row[1] : '翻譯發生內部錯誤');
  e.code = row || code === 'CANCELLED' ? code : 'INTERNAL_ERROR';
  if (row) e.status = row[0];
  else if (code !== 'CANCELLED') e.status = 500;
  e.retried = Boolean(err && err.retried);
  return e;
}

const isFatal = (err) => FATAL_CODES.has(err && err.code);

// 設定裡的使用者詞彙表（各功能用請求開始時的設定快照取，再傳給 begin({ glossary })）
const plamoGlossaryOf = (cfg) => (cfg && cfg.live && Array.isArray(cfg.live.plamoGlossary) ? cfg.live.plamoGlossary : []);

// 詞彙表＋模型指紋（16 位十六進位）：這些功能只套使用者詞彙表（內建的直播用語只給直播字幕，見 translate()），所以只算使用者詞彙表；
// 模型不是預設 2B 檔（plamo.size＝8b 或手動覆寫成別的檔）時再加上模型檔名——同一句 2B 與 8B 的譯文不互相命中，2B 的舊快取鍵不變
function glossaryFingerprint(cfg) {
  const user = plamoGlossaryOf(cfg).map((g) => [g.source, g.target]);
  const model = plamoModelTag(cfg);
  const h = crypto.createHash('sha256');
  h.update(JSON.stringify(model ? { user, model } : { user }));
  return h.digest('hex').slice(0, 16);
}

// 輸出 token 上限：依原文長度（字數 × 2 ＋ 64），夾在 MIN_NPREDICT 與 max 之間
function nPredictFor(chars, max) {
  return Math.max(MIN_NPREDICT, Math.min(max, Math.ceil(chars * 2) + 64));
}

const SENTENCE_END_RE = /[。！？!?．…]/;
const SOFT_BREAK_RE = /[、，,；;：:\s]/;

// 切成句子（含句末標點與後面的空白）：換行、句末標點（連續的算一個）、英文句號後接空白或結尾。接起來等於原字串
function sentenceAtoms(s) {
  const atoms = [];
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    cur += c;
    const next = s[i + 1];
    const endHere = c === '\n'
      || (SENTENCE_END_RE.test(c) && !SENTENCE_END_RE.test(next || ''))
      || (c === '.' && (next === undefined || /\s/.test(next)));
    if (endHere) {
      while (i + 1 < s.length && /[ \t　]/.test(s[i + 1])) { cur += s[i + 1]; i += 1; }
      atoms.push(cur);
      cur = '';
    }
  }
  if (cur) atoms.push(cur);
  return atoms;
}

// 切成每段不超過 max 字（UTF-16）的片段：[{ text, sep }]——sep 是原文裡緊接在這段後面的空白（換行、空格；最後一段是 ''），
// 接回譯文時照用。先依換行分，再依句末標點（句號、問號、驚嘆號；英文句號後要接空白）分，太長的句子依逗號、空白分，
// 還是太長才硬切（不切開代理對）。所有原文都會送出，不丟任何字。
function splitForPlamo(text, max) {
  const s = String(text || '');
  if (s.length <= max) return [{ text: s, sep: '' }];
  // 1) 原子：句子（含句末標點與後面的空白）
  const atoms = sentenceAtoms(s);
  // 2) 太長的原子再依逗號／空白切，還是太長就硬切
  const pieces = [];
  for (const a of atoms) {
    if (a.length <= max) { pieces.push(a); continue; }
    let rest = a;
    while (rest.length > max) {
      let cut = -1;
      for (let i = max; i > max / 2; i--) if (SOFT_BREAK_RE.test(rest[i - 1])) { cut = i; break; }
      if (cut === -1) {
        cut = max;
        const code = rest.charCodeAt(cut - 1);
        if (code >= 0xd800 && code <= 0xdbff) cut -= 1;
      }
      pieces.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    if (rest) pieces.push(rest);
  }
  // 3) 相鄰的小片段合併到不超過 max
  const chunks = [];
  for (const p of pieces) {
    if (chunks.length && chunks[chunks.length - 1].length + p.length <= max) chunks[chunks.length - 1] += p;
    else chunks.push(p);
  }
  const out = [];
  for (const c of chunks) {
    const m = /\s*$/.exec(c);
    const body = c.slice(0, c.length - m[0].length);
    // 只有空白的片段（例如滿額片段後面的換行）併進前一段的 sep，不單獨送
    if (body === '' && out.length) { out[out.length - 1].sep += m[0]; continue; }
    out.push({ text: body, sep: m[0] });
  }
  return out;
}

// ---- 行內重排（html 模式；plans/imt-lite-plamo-inline.md）----
// 網頁的帶 units 段落改用 <a i=k>…</a> 送（google-html.js 的 toHtml）：PLaMo 會照譯文語序搬整對標籤，⟦k⟧ 原樣送它保不住。

// html 裡不能切開的成分：<a …> 到下一個 </a> 整對（裡面有什麼都算）、其他單一標籤（<br>）、實體
const HTML_ATOM_RE = /<a\b[^<>]*>[\s\S]*?<\/a>|<[^<>]*>|&(?:#[xX][0-9a-fA-F]{1,6}|#[0-9]{1,7}|[a-zA-Z]{2,8});/g;

// toHtml 的輸出切片：把不能切開的成分遮成同樣長度的字母，用 splitForPlamo 找切點，再照長度切回原字串——
// 句末標點、逗號、空白只剩標籤外的才算切點。一次只取第一片、從切點重新找下一片（切點沒被挪動時結果和 splitForPlamo 整段切相同）。
// 切點落在被遮住的成分裡面（只能硬切時才會）→ 退到那個成分的開頭；成分就在片頭（它自己比 max 長）→ 整個成分自己一片，
// 只有這一片會超過 max（太長翻不出來就那一段退回，不送出不完整的標籤）。所有字都在、每片的標籤都成對
// 引用編號（plans/yakuru-backlog-batch2.md B18a）：像引用編號的 <a>（文字符合 G_CITE_RE，判法同 googleMask）緊接在句末標點
// （遮罩後輸出的前一個字元是 . 或 SENTENCE_END_RE）後面 → 整個遮成那個標點，句號後緊接 [17] 也算句尾、切在引用之後；
// 連續引用時前一個已遮成標點，後一個跟著遮，整串一個句尾。其他成分（一般連結、<br>、實體、前面不是句末標點的引用）照舊遮成 x。
// { citeAsEnd: false }：舊遮法（全部遮成 x），只給 webpage.js 的快取重翻規則比對新舊切點用
function splitHtmlForPlamo(html, max, { citeAsEnd = true } = {}) {
  const s = String(html || '');
  if (s.length <= max) return [{ text: s, sep: '' }];
  const ranges = [];
  let masked = '';
  let last = 0;
  for (const m of s.matchAll(HTML_ATOM_RE)) {
    const atom = m[0];
    masked += s.slice(last, m.index);
    ranges.push([m.index, m.index + atom.length]);
    const prev = masked.slice(-1);
    const cite = citeAsEnd && (prev === '.' || SENTENCE_END_RE.test(prev))
      && /^<a\b/.test(atom) && atom.endsWith('</a>') && G_CITE_RE.test(atomText(atom).trim());
    masked += (cite ? prev : 'x').repeat(atom.length);
    last = m.index + atom.length;
  }
  masked += s.slice(last);
  const atomAt = (i) => ranges.find(([a, b]) => a < i && i < b) || null;   // 切點 i 落在哪個成分裡面（不含兩端）
  const out = [];
  // s[from, to) → 一片：尾端的空白當 sep；只有空白的併進前一片的 sep（同 splitForPlamo）
  const push = (from, to) => {
    const chunk = s.slice(from, to);
    const ws = /\s*$/.exec(chunk)[0];
    const body = chunk.slice(0, chunk.length - ws.length);
    if (body === '' && out.length) out[out.length - 1].sep += ws;
    else out.push({ text: body, sep: ws });
  };
  let start = 0;
  while (start < s.length) {
    if (s.length - start <= max) { push(start, s.length); break; }
    const first = splitForPlamo(masked.slice(start), max)[0];
    let cut = start + first.text.length + first.sep.length;
    const hit = atomAt(cut);
    if (hit) {
      if (hit[0] > start) cut = hit[0];
      else { cut = hit[1]; while (cut < s.length && /\s/.test(s[cut])) cut += 1; }
    }
    push(start, cut);
    start = cut;
  }
  return out;
}

// ---- Google 切片重送的句界（只給 splitHtmlSentences 用；PLaMo 的 sentenceAtoms 不動）----
const G_CITE = '\u0001';   // 引用編號（[1]、[1][2]、*、†）
const G_ATOM = '\u0002';   // 其他不能切開的成分（其餘連結、單一標籤、實體）
const G_END_RE = /[。！？!?]/;
const G_CLOSE_RE = /[」』）〕】》〉”’»"')\]]/;
const G_NOT_AFTER_FULL_RE = /[とのっ、，]/;   // 全形句末標點後面接這些不算句界（えっ！？と、モーニング娘。の）
const G_CITE_RE = /^(?:\[[^\[\]\p{L}]+\])+$|^[*†‡§¶]+$/u;
// 計深度的引號／括號 → 種類（( 和（ 同一種；“ 在 „ 開著時當 „ 的收尾，其餘當開頭）；半形直雙引號另外切換內外
const G_LOW9 = 10;   // „
const G_OPEN_KIND = new Map([['「', 0], ['『', 1], ['（', 2], ['(', 2], ['〔', 3], ['【', 4], ['《', 5], ['〈', 6], ['“', 7], ['‘', 8], ['«', 9], ['„', G_LOW9]]);
const G_CLOSE_KIND = new Map([['」', 0], ['』', 1], ['）', 2], [')', 2], ['〕', 3], ['】', 4], ['》', 5], ['〉', 6], ['”', 7], ['’', 8], ['»', 9]]);
// 句號前的「詞」：有大小寫之分的文字（拉丁、西里爾、希臘）的連續字母與數字；漢字、假名、諺文不算（他是Dr. 的詞是 Dr）
const G_TOKEN_RE = /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Nd}]*$/u;
const G_WORD_RE = /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}]*$/u;
const G_ABBR = new Set(['dr', 'mr', 'mrs', 'ms', 'prof', 'st', 'no', 'vs', 'etc', 'inc', 'ltd', 'co', 'jr', 'sr', 'fig', 'al', 'cf',
  'approx', 'mt', 'gen', 'col', 'lt', 'sgt', 'capt', 'rev', 'vol', 'pp', 'ed', 'eds', 'est', 'ca',
  'jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec', 'gov', 'sen', 'rep', 'pres', 'maj', 'cmdr',
  'adm', 'ft', 'corp', 'bros', 'ch', 'sec', 'figs', 'op', 'fl', 'lit', 'nos', 'eq', 'nr', 'str', 'ibid', 'viz', 'resp', 'incl',
  'trans', 'esp', 'calif', 'messrs', 'assn',
  'sog', 'vgl', 'inkl', 'zzgl', 'evtl', 'ggf', 'bzgl', 'engl', 'lat', 'geb', 'gest',
  'им', 'ул', 'пл', 'проф', 'акад', 'св', 'см', 'др', 'тыс']);

// 一個成分的文字（去標籤、還原實體；還原不了就當空的）
const atomText = (m) => (/^</.test(m) && !/^<a\b/.test(m) ? '' : decodeText(m.replace(/<[^<>]*>/g, '')) || '');

// 遮罩：每個不能切開的成分換成同長度的占位字元（不是字母、數字，不會被「縮寫」「下一字小寫」誤判）。
// 回 { masked, byEnd }：byEnd＝成分結尾位置 → { from, text }（句號前緊貼成分時用）
function googleMask(s) {
  const byEnd = new Map();
  const masked = s.replace(HTML_ATOM_RE, (m, off) => {
    const text = atomText(m);
    byEnd.set(off + m.length, { from: off, text });
    const cite = /^<a\b/.test(m) && m.endsWith('</a>') && G_CITE_RE.test(text.trim());
    return (cite ? G_CITE : G_ATOM).repeat(m.length);
  });
  return { masked, byEnd };
}

// 縮寫：只有一個字母；在 G_ABBR 表裡（不分大小寫）；或首字大寫而且不超過 4 個字母（Gov.、Capt.；代價是 IBM. 這種少切）
function googleAbbr(word) {
  const len = Array.from(word).length;
  if (len === 0) return false;
  return len === 1 || G_ABBR.has(word.toLowerCase()) || (/^\p{Lu}/u.test(word) && len <= 4);
}

// 句號（位置 i）前面的詞可不可以當句尾：前面是引用編號就跳過（可連續）；是一般成分就取它文字結尾的詞。
// 1～2 位的純數字（19.、Step 1.）、縮寫 → 不可以；3 位以上的數字（年份）照一般的詞
function googleWordEndsSentence(m, i, byEnd) {
  let p = i;
  while (p > 0 && m[p - 1] === G_CITE && byEnd.has(p)) p = byEnd.get(p).from;
  const tail = p > 0 && m[p - 1] === G_ATOM && byEnd.has(p) ? byEnd.get(p).text : m.slice(Math.max(0, p - 64), p);
  const tok = G_TOKEN_RE.exec(tail)[0];
  if (/^\p{Nd}{1,2}$/u.test(tok)) return false;
  return !googleAbbr(G_WORD_RE.exec(tok)[0]);
}

// 遮罩後的字串切成句子（含句末標點、併入的收尾引號／引用編號、緊接的空白）；接起來等於原字串。規則見 splitHtmlSentences
function googleSentenceAtoms(m, byEnd) {
  const atoms = [];
  const n = m.length;
  const open = new Array(G_LOW9 + 1).fill(0);   // 各種引號／括號的深度
  let depth = 0;
  let inQuote = false;   // 半形直雙引號：每遇到一個切換內外
  const track = (idx) => {
    const c = m[idx];
    const prev = m[idx - 1] || '';
    const after = m[idx + 1] || '';
    if (c === '"') { inQuote = !inQuote; return; }
    if (c === '’' && /\p{L}/u.test(prev) && /\p{L}/u.test(after)) return;   // 撇號（don’t）
    if (c === '‘' && /\p{Nd}/u.test(after)) return;   // ‘90s
    if ((c === '(' || c === ')') && /[:;]/.test(prev)) return;   // 表情 :( ;)
    let kind = c === '“' && open[G_LOW9] > 0 ? G_LOW9 : G_CLOSE_KIND.get(c);
    if (kind !== undefined) { if (open[kind] > 0) { open[kind] -= 1; depth -= 1; } return; }
    kind = G_OPEN_KIND.get(c);
    if (kind !== undefined) { open[kind] += 1; depth += 1; }
  };
  const isCloser = (c) => G_CLOSE_RE.test(c) || (c === '“' && open[G_LOW9] > 0);
  const wsOrEnd = (c) => c === undefined || /\s/.test(c);
  const nextWord = (k) => { let a = k; while (a < n && /\s/.test(m[a])) a += 1; return m[a] || ''; };
  let start = 0;
  let i = 0;
  while (i < n) {
    const c = m[i];
    let end = -1;
    if (c === '\n') end = i + 1;
    else if (c === '.' || G_END_RE.test(c)) {
      let j = i + 1;
      if (c !== '.') while (j < n && G_END_RE.test(m[j])) j += 1;
      // 收尾引號／括號與引用編號交替併入（「…だ。[1]」と）；併入的收尾照樣減深度
      let k = j;
      let closed = false;
      while (k < n && (m[k] === G_CITE || isCloser(m[k]))) {
        if (m[k] !== G_CITE) { closed = true; track(k); }
        k += 1;
      }
      const next = m[k];
      const half = /[!?]/.test(m.slice(i, j));
      let ok = depth === 0 && !inQuote;
      if (ok && c === '.') {
        const w = nextWord(k);
        ok = wsOrEnd(next) && m[i - 1] !== '.' && !/[\p{Ll}\p{N}]/u.test(w) && googleWordEndsSentence(m, i, byEnd);
      } else if (ok && half) ok = closed ? nextWord(k) === '' : wsOrEnd(next) && !/[\p{Ll}(（]/u.test(nextWord(k));
      else if (ok && closed) ok = wsOrEnd(next) && !/\p{Ll}/u.test(nextWord(k));
      else if (ok) ok = !G_NOT_AFTER_FULL_RE.test(next || '');
      if (!ok) { i = k; continue; }
      end = k;
    } else track(i);
    if (end === -1) { i += 1; continue; }
    while (end < n && /[ \t　]/.test(m[end])) end += 1;
    atoms.push(m.slice(start, end));
    start = end;
    i = end;
  }
  if (start < n) atoms.push(m.slice(start));
  return atoms;
}

// toHtml 的輸出只在句子之間切（Google 的切片重送用；plans/imt-lite-google-piece-retry.md）：相鄰的句子合併到不超過 max，
// 比 max 長的句子自己一片——不在句子中間切（半句各自翻再接起來語序會錯，而且結構上驗不出來）。寧可少切：切不出兩片就不重送。
// 遮罩：一整對 <a …>…</a> 的文字（去標籤、還原實體）是方括號包住而且裡面沒有字母（[1]、[12]、[1][2]），或整個是註腳符號
// （* † ‡ § ¶）＝引用編號；其餘連結整對（年份、數字也算這種）、單一標籤（<br>）、實體＝一般成分。兩種各遮成同長度的非字母
// 占位字元，裡面的標點不算切點、切點對得回原字串。
// 深度：引號／括號 「」『』（）〔〕【】《》〈〉“”‘’«» 與 „“ 成對記深度（遇到對應的收尾減一，不小於 0）；半形 ( ) 與全形（）
// 當同一種；半形直雙引號 " 每遇到一個切換「在引號內／外」。不計的：夾在兩個字母之間的 ’（撇號）、後面緊接數字的 ‘（‘90s）、
// 表情 :( ;) 裡的括號、半形直單引號 '。在引號內或深度不是 0 都不是句界（併入收尾引號／括號後回到 0 算 0）。
// 句界（每句含緊接的空格／tab／全形空白）：
// - 換行之後。
// - 句末標點 。！？!?（連續的算一個）：收尾引號／括號 」』）〕】》〉”’»"')]（„ 開著時含 “）與引用編號交替併入，併完要在引號外、深度 0；然後
//   - 標點裡有半形 ! ? → 有併入收尾引號／括號時只有後面是整段結尾才算（"Are you sure?" Mary asked 不切）；沒有併入時後面是結尾或空白，
//     而且空白後的下一個字不是小寫字母、不是開頭括號 (（ 才算（Jeopardy! is、Airplane! (1980) 不切）；
//   - 全是全形、有併入收尾 → 後面是結尾或空白，而且空白後的下一個字不是小寫字母才算；
//   - 全是全形、沒併入收尾 → 算，但下一個字是 と の っ 、 ， 時不算（えっ！？と、モーニング娘。の）。
// - 英文句號 .：同樣併入，而且全部成立才算——在引號外、深度 0；後面是結尾或空白；前一個字不是 .（... 不切）；空白後的下一個字
//   不是小寫字母（任何文字系統）、不是數字（Oct. 7、Op. 27）；句號前的詞不是縮寫、也不是 1～2 位的純數字（19.、Step 1.；3 位以上
//   的年份照一般的詞）。詞＝緊貼句號的有大小寫之分的文字（拉丁、西里爾、希臘）的連續字母，漢字、假名、諺文不算（他是Dr. 的詞是 Dr）；
//   縮寫＝只有一個字母、在 G_ABBR 表裡（不分大小寫）、或首字大寫且不超過 4 個字母。句號前緊貼引用編號 → 跳過它看前面的字
//   （cauldron[1]. The 照切）；緊貼一般成分 → 用它文字結尾的詞判斷（<a>U.S</a>. 、<a>Dr</a>. 不切；<a>copper</a>. They 照切）。
// - ．和 … 不算句末標點。
// 已知不處理：
// - 會多切：! ? 後面接大寫字的專名（Yahoo! News）、全形句末標點後面接 と の っ 以外的專名；縮寫表以英文為主，另有少數德文、
//   俄文，表外的其他語言縮寫（後面接大寫字時）會被當成句尾；拉丁、西里爾、希臘以外的文字的單一字母縮寫與姓名縮寫（阿拉伯文
//   د. محمد、希伯來文 א. ב. יהושע、亞美尼亞文）會被當成句尾；三位數以上的序數後面接大寫字（德文 100. Geburtstag、克羅埃西亞文
//   1991. Hrvatska）會被當成句尾；‘ 後面接數字開頭的引述（‘9/11 changed everything. Nothing was the same,’）、冒號或分號後面
//   緊接的括號（He wrote:(see appendix. It is long)）不計深度，裡面的句子照切。
// - 會少切：引號或括號裡的句子不切；開了沒關的引號／括號、落單的直雙引號之後整段不切；用 ” 關 „ 的寫法（波蘭、匈牙利、羅馬尼亞、
//   克羅埃西亞文）與 »…« 的寫法（德文、丹麥文書籍體）認不出收尾，之後整段不切；句尾是首字大寫的短詞（不超過 4 個字母，
//   例 …by IBM. The）、1～2 位數字，或下一句以數字開頭的不切；。」後面直接接下一句不切。
// 回 [{ text, sep }]，所有字都在、每片的標籤成對
function splitHtmlSentences(html, max) {
  const s = String(html || '');
  const { masked, byEnd } = googleMask(s);
  const out = [];
  let from = 0;
  let pos = 0;
  const push = (to) => {
    const chunk = s.slice(from, to);
    const ws = /\s*$/.exec(chunk)[0];
    const body = chunk.slice(0, chunk.length - ws.length);
    if (body === '' && out.length) out[out.length - 1].sep += ws;
    else out.push({ text: body, sep: ws });
    from = to;
  };
  for (const a of googleSentenceAtoms(masked, byEnd)) {
    if (pos > from && pos - from + a.length > max) push(pos);
    pos += a.length;
  }
  if (from < s.length) push(s.length);
  return out;
}

// 上一個 <a …> 還沒關就遇到下一個 <a …> → 先補一個 </a>（HTML 的解析規則：<a> 裡不能有 <a>，開新的就先關舊的）。
// PLaMo 搬動標籤時偶爾漏寫 </a>（真機：「<a i=5>水中<a i=2>浸泡</a>」）。補在前一個連結文字尾端的空白之前；
// 其他不合格的（補完多出來的 </a>＝真的巢狀、結尾沒關）不動，照舊由 sameTags 擋下
const A_TAG_RE = /<\s*a\b[^<>]*>|<\s*\/\s*a\s*>/gi;
function closeOpenLinks(html) {
  const s = String(html);
  let out = '';
  let pos = 0;
  let open = false;
  let m;
  A_TAG_RE.lastIndex = 0;
  while ((m = A_TAG_RE.exec(s)) !== null) {
    const isClose = /^<\s*\//.test(m[0]);
    let chunk = s.slice(pos, m.index);
    if (!isClose && open) {
      const ws = /\s*$/.exec(chunk)[0];
      chunk = `${chunk.slice(0, chunk.length - ws.length)}</a>${ws}`;
    }
    out += chunk + m[0];
    open = !isClose;
    pos = m.index + m[0].length;
  }
  return out + s.slice(pos);
}

// ---- 角括號〈〉（plans/yakuru-backlog-batch4.md 問題 1）----
// PLaMo 會把 <a i=k> 的 < 和中日文的「〈」搞混：在每個 <a 前面多寫一個〈（同一段裡自我重複、經上下文傳染下一片）、
// 把 < 寫成〈（〈a i=7>）、把 </a> 寫成〉。分兩層處理，都只在「整段原文沒有〈也沒有〉」時動手：
// - 逐片（repairAngleTags，closeOpenLinks 之前）：只修看得出是標籤的地方，只插入、不刪字——
//   ①〈 後面緊接開標籤的樣子（a i=k>）→ 在〈後面補 <（〈留著，配不配得上對交給整段層）；〈/a> → </a>
//   ②開著的連結在下一個開標籤（或結尾）之前沒有自己的 </a>、而在任何標籤之前先遇到〉（連結文字裡沒有〈）→ </a> 補在〉前面、〉留著
// - 整段（dropStrayAngles，各片接回之後）：由左到右配對，整段都配不上對的〈、〉才拿掉；成對的一律保留
//   （原文 "…" 譯成〈…〉、跨片的引述都是合法的）。讀快取的規則用同一個 strayAngles 判斷。
// - 傳給下一片的上下文（angleContext）：同樣在「目前為止的整段」上配對；配不上的〉拿掉，配不上的〈有兩個以上才拿掉
//   （跨片的合法引述在這時只會有一個還沒收尾的〈；落單的那種是每個連結一個）。只影響上下文，不影響輸出
const ANGLE_RE = /[〈〉]/;
const ANGLE_OPEN_TAG_RE = /〈(?=\s*a\s+i\s*=\s*["']?\d{1,3}["']?\s*>)/gi;
const ANGLE_CLOSE_TAG_RE = /〈(?=\s*\/\s*a\s*>)/gi;

function repairAngleTags(src, dst) {
  const s0 = String(dst);
  if (ANGLE_RE.test(String(src)) || !ANGLE_RE.test(s0)) return s0;
  const s = s0.replace(ANGLE_CLOSE_TAG_RE, '<').replace(ANGLE_OPEN_TAG_RE, '〈<');
  const tags = Array.from(s.matchAll(A_TAG_RE));
  let out = '';
  let pos = 0;
  for (let k = 0; k < tags.length; k++) {
    const m = tags[k];
    if (/^<\s*\//.test(m[0])) continue;
    const next = tags[k + 1];
    if (next && /^<\s*\//.test(next[0])) continue;   // 有自己的 </a>
    const from = m.index + m[0].length;
    const to = next ? next.index : s.length;
    const j = s.indexOf('〉', from);
    if (j === -1 || j >= to || s.slice(from, j).includes('〈') || s.slice(from, j).includes('<')) continue;
    out += `${s.slice(pos, j)}</a>`;
    pos = j;
  }
  return out + s.slice(pos);
}

// 原文（src）有〈或〉→ null（不判）；否則回譯文（dst）裡整段配不上對的〈、〉的位置（遞增）。⟦k⟧ 與 <a> 寫法結果相同
function strayAngles(src, dst) {
  if (ANGLE_RE.test(String(src))) return null;
  const s = String(dst);
  const open = [];
  const out = [];
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '〈') open.push(i);
    else if (s[i] === '〉') { if (open.length) open.pop(); else out.push(i); }
  }
  return out.concat(open).sort((a, b) => a - b);
}

function dropAt(s, idx) {
  if (!idx.length) return s;
  const drop = new Set(idx);
  let out = '';
  for (let i = 0; i < s.length; i++) if (!drop.has(i)) out += s[i];
  return out;
}

function dropStrayAngles(src, dst) {
  const idx = strayAngles(src, dst);
  return idx ? dropAt(String(dst), idx) : String(dst);
}

// 傳給下一片的上下文：outs＝到這一片為止各片的譯文（逐片修過標籤、還沒做整段清理），回最後一片清過的樣子
function angleContext(src, outs) {
  const all = outs.join('');
  const last = String(outs[outs.length - 1]);
  const idx = strayAngles(src, all);
  if (!idx || !idx.length) return last;
  const opens = idx.filter((i) => all[i] === '〈').length;
  const base = all.length - last.length;
  return dropAt(last, idx.filter((i) => i >= base && (all[i] === '〉' || opens >= 2)).map((i) => i - base));
}

// 一片譯文的標籤編號是不是和那一片原文完全相同（每個各一次，先後可以不同）。
// 原文是 toHtml 的輸出（寫法固定），直接取編號；譯文用 fromHtml 判——和網頁那邊整段驗的是同一套
// （巢狀、沒閉合、看不懂的標籤、沒跳脫的 < > 都不合格；屬性加引號、多空白照收）。
// 原文的原樣單位是 toHtml 的 <a i=k translate="no">（Google 切片重送才有；PLaMo 送的沒有，取法和以前相同）
function sameTags(src, out) {
  const want = new Set(Array.from(String(src).matchAll(/<a i=(\d{1,3})(?: translate="no")?>/g), (m) => m[1]));
  const back = fromHtml(out);
  if (back === null) return false;
  const got = Array.from(back.matchAll(/⟦(\d{1,3})⟧/g), (m) => m[1]);
  return got.length === want.size && new Set(got).size === got.length && got.every((k) => want.has(k));
}

// 詞彙表比對用的文字：去掉標籤（<br> 當換行）、解開實體；解不開就用原字串
function plainOf(html) {
  const t = decodeText(String(html).replace(/<\s*br\s*\/?\s*>/gi, '\n').replace(/<[^<>]*>/g, ''));
  return t === null ? String(html) : t;
}

// 前一片譯文結尾是中日文字或全形標點（不含西文彎引號，免得未翻的英文引句黏到後面的英文）
const CJK_TAIL_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Bopomofo}、-〿・ー！-／：-＠［-｀｛-｠…—]$/u;
// 只算「空白」的 sep：半形空格、Tab、不換行空白、全形空白；任何換行類字元（含 U+2028／U+2029）都不算
const BLANK_SEP_RE = /^[ \t 　]+$/;

// 譯文接回：照原文的空白；原文兩段之間沒有空白而目標是拼音文字（en、ko）→ 補一個空格。
// 目標是中文／日文、原文兩段之間只有空白（沒有換行）、前一片譯文結尾是中日文字或全形標點 → 不放那個空白
// （原文英文句號後的空格接到中文「。」後面會多出半形空白）；換行照放
function joinPieces(pieces, outs, targetLang) {
  const spaced = targetLang === 'en' || targetLang === 'ko';
  const cjk = /^(?:zh|ja)(?:-|$)/i.test(String(targetLang || ''));
  let out = '';
  for (let i = 0; i < outs.length; i++) {
    out += outs[i];
    if (i >= outs.length - 1) continue;
    const sep = pieces[i].sep;
    if (cjk && BLANK_SEP_RE.test(sep || '') && CJK_TAIL_RE.test(String(outs[i]).replace(/(?:<\s*\/\s*a\s*>)+$/i, ''))) continue;
    out += sep || (spaced ? ' ' : '');
  }
  return out;
}

// 讀 PLaMo 快取時的譯文檢查（plans/imt-lite-plamo-quality.md 包 3；寫入時的檢查在 live-plamo.js 的 inferOn）：
// 和推論時同一個 checkTranslation。詞條＝這段原文（去標籤）命中的使用者詞彙表（影片字幕另加請求的人名對照表；
// glossary 傳進來的就是合併好的那份），不套內建的直播用語。目標語言 PLaMo 不支援 → 不判（回 ok）。
// 回 checkTranslation 的結果（{ ok } 或 { ok:false, reason }）；呼叫端判壞就當沒命中（不刪檔，新譯文合格時會蓋掉它）
function checkCachedPlamo({ src, dst, targetLang, glossary = [] }) {
  const lang = PLAMO_TARGETS[targetLang];
  if (!lang) return { ok: true };
  const hits = matchGlossary(plainOf(String(src)), { targetLang, user: Array.isArray(glossary) ? glossary : [], builtin: false });
  return checkTranslation({ src, dst, lang, glossary: hits });
}

// manager：live-plamo.js 的管理器（openLane）；host：plamo-host.js（hold／release／touch／waitReady）；
// limits（只供測試）：{ attemptTimeoutMs, readyWaitMs, callers: { webpage: { maxChunkChars, maxNPredict } … } }
function createPlamoTranslator({ manager, host, getConfig, log, isShuttingDown = () => false, limits = {} } = {}) {
  const attemptTimeoutMs = Number.isInteger(limits.attemptTimeoutMs) ? limits.attemptTimeoutMs : ATTEMPT_TIMEOUT_MS;
  const callerLimits = (caller) => ({ ...(CALLER_LIMITS[caller] || CALLER_LIMITS.webpage), ...((limits.callers && limits.callers[caller]) || {}) });

  // glossary：這個請求用的使用者詞彙表快照（呼叫端用算快取指紋的同一份設定取；沒給就在這裡取一次）。
  // 整個請求都用這一份，中途改詞彙表不影響（指紋與推論一致，一批不會混兩版）
  // settings：算快取指紋用的設定快照（決定這個請求要哪個模型）；沒給就用這裡取的設定
  function begin({ caller, timeoutMs, urgent = false, glossary, settings }) {
    if (isShuttingDown()) throw new PlamoRouteError('SHUTTING_DOWN');
    const cfg0 = settings && typeof settings === 'object' ? settings : getConfig();
    const userGlossary = (Array.isArray(glossary) ? glossary
      : (cfg0 && cfg0.live && Array.isArray(cfg0.live.plamoGlossary) ? cfg0.live.plamoGlossary : [])).slice();
    let model = null;
    try {
      const a = typeof manager.availability === 'function' ? manager.availability(cfg0) : null;
      model = a && typeof a.modelPath === 'string' && a.modelPath ? a.modelPath : null;
    } catch { model = null; }
    const ctl = new AbortController();
    const deadline = Date.now() + Math.max(1, timeoutMs);
    const timer = setTimeout(() => ctl.abort('TIMEOUT'), Math.max(1, timeoutMs));
    if (timer.unref) timer.unref();
    let lane;
    try {
      lane = manager.openLane({ caller, priority: PRIORITY[caller], urgent, signal: ctl.signal, deadline, model });
    } catch (e) {
      clearTimeout(timer);
      throw new PlamoRouteError(e && e.code ? e.code : 'INTERNAL_ERROR', e);
    }
    host.hold(caller);
    let ended = false;
    let ready = null;
    const L = callerLimits(caller);

    // html（網頁的行內重排）：text 是 toHtml 的輸出——切片不切開標籤與實體、詞彙表比對用去掉標籤的文字，
    // 每一片翻完就比對標籤編號（和那一片原文不同 → PLAMO_TAGS；不是致命錯誤，呼叫端那一段退回原文）。
    // 逐片比而不是只看整段：第一片把 1 寫成 2、第二片又把 2 寫成 1 時，整段看「每個編號各一次」會矇混過去。
    // pieceOk(那一片原文, 那一片譯文)：呼叫端另外要逐片檢查的事（標籤編號合格後才叫；回 false 同樣丟 PLAMO_TAGS）
    async function translate(text, { targetLang, history = [], extraGlossary = [], html = false, pieceOk = null } = {}) {
      const lang = PLAMO_TARGETS[targetLang];
      if (!lang) throw new PlamoRouteError('PLAMO_LANG_UNSUPPORTED');
      if (!ready) ready = host.waitReady({ signal: ctl.signal, timeoutMs: limits.readyWaitMs });
      try { await ready; } catch (e) { throw new PlamoRouteError(e && e.code ? e.code : 'PLAMO_NOT_READY', e); }
      const user = [...(Array.isArray(extraGlossary) ? extraGlossary : []), ...userGlossary];
      const pieces = html ? splitHtmlForPlamo(String(text), L.maxChunkChars) : splitForPlamo(String(text), L.maxChunkChars);
      const outs = [];
      let ms = 0;
      let retried = false;
      let hist = Array.isArray(history) ? history : [];
      for (const piece of pieces) {
        if (piece.text.trim() === '') { outs.push(piece.text); continue; }
        const glossary = matchGlossary(html ? plainOf(piece.text) : piece.text, { targetLang, user, builtin: false });
        let r;
        try {
          r = await lane.infer({ text: piece.text, lang, history: hist, glossary, nPredict: nPredictFor(piece.text.length, L.maxNPredict), attemptTimeoutMs });
        } catch (e) {
          // 推論中被切換模型大小停掉（PLAMO_SWITCHING）、或其他不是這個請求自己取消的中止 → 回可重試的 PLAMO_NOT_READY；
          // CANCELLED 在各功能代表「用戶端斷線、不回應」，照原樣丟出去用戶端會一直等不到回應
          const c = e && e.code;
          const code = c === 'PLAMO_SWITCHING' || (c === 'CANCELLED' && !ctl.signal.aborted) ? 'PLAMO_NOT_READY' : (c || 'PLAMO_HTTP_ERROR');
          throw new PlamoRouteError(code, { retried: retried || Boolean(e && e.retried) });   // 前面的片重試過也算
        }
        ms += r.ms;
        retried = retried || r.retried;
        // 角括號：逐片只修標籤（只插入），整段配不上對的〈〉等接回後才拿掉；上下文用清過落單〈的版本（見 angleContext）
        const dst = html ? closeOpenLinks(repairAngleTags(text, r.dst)) : r.dst;
        if (html && !(sameTags(piece.text, dst) && (typeof pieceOk !== 'function' || pieceOk(piece.text, dst)))) throw new PlamoRouteError('PLAMO_TAGS', { retried });
        outs.push(dst);
        hist = [{ src: piece.text, dst: html ? angleContext(text, outs) : dst }];
      }
      const joined = joinPieces(pieces, outs, targetLang);
      return { dst: html ? dropStrayAngles(text, joined) : joined, ms, retried, pieces: pieces.length };
    }

    function end() {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      lane.close();
      host.release(caller);
      host.touch();
    }

    return {
      signal: ctl.signal,
      translate,
      promote: () => lane.promote(),
      cancel: () => { if (ended || ctl.signal.aborted) return false; ctl.abort('CANCELLED'); return true; },
      end,
    };
  }

  return { begin };
}

module.exports = {
  PLAMO_MODEL,
  CALLER_LIMITS,
  ATTEMPT_TIMEOUT_MS,
  PLAMO_PUBLIC,
  FATAL_CODES,
  PlamoRouteError,
  publicCode,
  httpError,
  isFatal,
  glossaryFingerprint,
  plamoGlossaryOf,
  nPredictFor,
  splitForPlamo,
  splitHtmlForPlamo,
  splitHtmlSentences,
  sameTags,
  repairAngleTags,
  strayAngles,
  dropStrayAngles,
  angleContext,
  joinPieces,
  checkCachedPlamo,
  createPlamoTranslator,
};
