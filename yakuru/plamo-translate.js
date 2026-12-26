'use strict';
// 網頁、反白、輸入框、影片字幕選「PLaMo 3（本機）」時共用的翻譯層（plans/imt-lite-plamo-all.md 修訂 3–5、8）。
//   html:true 時另外處理 PLaMo 把 < 和「〈」搞混的輸出（repairAngleTags／dropStrayAngles／angleContext，plans/yakuru-backlog-batch4.md）。

const crypto = require('node:crypto');

const { PLAMO_TARGETS, PRIORITY, matchGlossary, plamoModelTag } = require('./live-plamo');
const { fromHtml, decodeText } = require('./google-html');
const { checkTranslation } = require('./plamo-check');

const PLAMO_MODEL = 'plamo';

const CALLER_LIMITS = Object.freeze({
  webpage: Object.freeze({ maxChunkChars: 400, maxNPredict: 1536 }),
  selection: Object.freeze({ maxChunkChars: 400, maxNPredict: 1536 }),
  input: Object.freeze({ maxChunkChars: 400, maxNPredict: 1536 }),
  subtitles: Object.freeze({ maxChunkChars: 300, maxNPredict: 1024 }),
});
const ATTEMPT_TIMEOUT_MS = 20000;
const MIN_NPREDICT = 128;

const FATAL_CODES = new Set(['CANCELLED', 'TIMEOUT', 'QUEUE_FULL', 'SHUTTING_DOWN', 'PLAMO_MISSING', 'PLAMO_LOAD_FAILED',
  'PLAMO_CRASHED', 'PLAMO_NOT_READY', 'PLAMO_LANG_UNSUPPORTED', 'COMPONENT_MAINTENANCE']);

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
  PLAMO_INVALID: [502, '本機翻譯模型沒有翻成目標語言，請改用 Claude 或稍後再試'],
  COMPONENT_MAINTENANCE: [503, '正在安裝或移除元件，請稍後再試'],
});

class PlamoRouteError extends Error {
  constructor(code, cause) {
    super(code);
    this.name = 'PlamoError';
    this.code = code;
    this.retried = Boolean(cause && cause.retried);
  }
}

function publicCode(err) {
  const code = err && typeof err.code === 'string' ? err.code : 'INTERNAL_ERROR';
  return code === 'PLAMO_TIMEOUT' ? 'TIMEOUT' : code;
}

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

const plamoGlossaryOf = (cfg) => (cfg && cfg.live && Array.isArray(cfg.live.plamoGlossary) ? cfg.live.plamoGlossary : []);

function glossaryFingerprint(cfg) {
  const user = plamoGlossaryOf(cfg).map((g) => [g.source, g.target]);
  const model = plamoModelTag(cfg);
  const h = crypto.createHash('sha256');
  h.update(JSON.stringify(model ? { user, model } : { user }));
  return h.digest('hex').slice(0, 16);
}

function nPredictFor(chars, max) {
  return Math.max(MIN_NPREDICT, Math.min(max, Math.ceil(chars * 2) + 64));
}

const SENTENCE_END_RE = /[。！？!?．…]/;
const SOFT_BREAK_RE = /[、，,；;：:\s]/;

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

function splitForPlamo(text, max) {
  const s = String(text || '');
  if (s.length <= max) return [{ text: s, sep: '' }];
  const atoms = sentenceAtoms(s);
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
  const chunks = [];
  for (const p of pieces) {
    if (chunks.length && chunks[chunks.length - 1].length + p.length <= max) chunks[chunks.length - 1] += p;
    else chunks.push(p);
  }
  const out = [];
  for (const c of chunks) {
    const m = /\s*$/.exec(c);
    const body = c.slice(0, c.length - m[0].length);
    if (body === '' && out.length) { out[out.length - 1].sep += m[0]; continue; }
    out.push({ text: body, sep: m[0] });
  }
  return out;
}

// ---- 行內重排（html 模式；plans/imt-lite-plamo-inline.md）----

const HTML_ATOM_RE = /<a\b[^<>]*>[\s\S]*?<\/a>|<[^<>]*>|&(?:#[xX][0-9a-fA-F]{1,6}|#[0-9]{1,7}|[a-zA-Z]{2,8});/g;

// 引用編號（plans/yakuru-backlog-batch2.md B18a）：像引用編號的 <a>（文字符合 G_CITE_RE，判法同 googleMask）緊接在句末標點後面 → 整個遮成那個標點，句號後緊接 [17] 也算句尾。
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
  const atomAt = (i) => ranges.find(([a, b]) => a < i && i < b) || null;
  const out = [];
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

const G_CITE = '\u0001';
const G_ATOM = '\u0002';
const G_END_RE = /[。！？!?]/;
const G_CLOSE_RE = /[」』）〕】》〉”’»"')\]]/;
const G_NOT_AFTER_FULL_RE = /[とのっ、，]/;
const G_CITE_RE = /^(?:\[[^\[\]\p{L}]+\])+$|^[*†‡§¶]+$/u;
const G_LOW9 = 10;
const G_OPEN_KIND = new Map([['「', 0], ['『', 1], ['（', 2], ['(', 2], ['〔', 3], ['【', 4], ['《', 5], ['〈', 6], ['“', 7], ['‘', 8], ['«', 9], ['„', G_LOW9]]);
const G_CLOSE_KIND = new Map([['」', 0], ['』', 1], ['）', 2], [')', 2], ['〕', 3], ['】', 4], ['》', 5], ['〉', 6], ['”', 7], ['’', 8], ['»', 9]]);
const G_TOKEN_RE = /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Nd}]*$/u;
const G_WORD_RE = /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}]*$/u;
const G_ABBR = new Set(['dr', 'mr', 'mrs', 'ms', 'prof', 'st', 'no', 'vs', 'etc', 'inc', 'ltd', 'co', 'jr', 'sr', 'fig', 'al', 'cf',
  'approx', 'mt', 'gen', 'col', 'lt', 'sgt', 'capt', 'rev', 'vol', 'pp', 'ed', 'eds', 'est', 'ca',
  'jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec', 'gov', 'sen', 'rep', 'pres', 'maj', 'cmdr',
  'adm', 'ft', 'corp', 'bros', 'ch', 'sec', 'figs', 'op', 'fl', 'lit', 'nos', 'eq', 'nr', 'str', 'ibid', 'viz', 'resp', 'incl',
  'trans', 'esp', 'calif', 'messrs', 'assn',
  'sog', 'vgl', 'inkl', 'zzgl', 'evtl', 'ggf', 'bzgl', 'engl', 'lat', 'geb', 'gest',
  'им', 'ул', 'пл', 'проф', 'акад', 'св', 'см', 'др', 'тыс']);

const atomText = (m) => (/^</.test(m) && !/^<a\b/.test(m) ? '' : decodeText(m.replace(/<[^<>]*>/g, '')) || '');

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

function googleAbbr(word) {
  const len = Array.from(word).length;
  if (len === 0) return false;
  return len === 1 || G_ABBR.has(word.toLowerCase()) || (/^\p{Lu}/u.test(word) && len <= 4);
}

function googleWordEndsSentence(m, i, byEnd) {
  let p = i;
  while (p > 0 && m[p - 1] === G_CITE && byEnd.has(p)) p = byEnd.get(p).from;
  const tail = p > 0 && m[p - 1] === G_ATOM && byEnd.has(p) ? byEnd.get(p).text : m.slice(Math.max(0, p - 64), p);
  const tok = G_TOKEN_RE.exec(tail)[0];
  if (/^\p{Nd}{1,2}$/u.test(tok)) return false;
  return !googleAbbr(G_WORD_RE.exec(tok)[0]);
}

function googleSentenceAtoms(m, byEnd) {
  const atoms = [];
  const n = m.length;
  const open = new Array(G_LOW9 + 1).fill(0);
  let depth = 0;
  let inQuote = false;
  const track = (idx) => {
    const c = m[idx];
    const prev = m[idx - 1] || '';
    const after = m[idx + 1] || '';
    if (c === '"') { inQuote = !inQuote; return; }
    if (c === '’' && /\p{L}/u.test(prev) && /\p{L}/u.test(after)) return;
    if (c === '‘' && /\p{Nd}/u.test(after)) return;
    if ((c === '(' || c === ')') && /[:;]/.test(prev)) return;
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

// toHtml 的輸出只在句子之間切（Google 的切片重送用；plans/imt-lite-google-piece-retry.md）：相鄰的句子合併到不超過 max，比 max 長的句子自己一片。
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
    if (next && /^<\s*\//.test(next[0])) continue;
    const from = m.index + m[0].length;
    const to = next ? next.index : s.length;
    const j = s.indexOf('〉', from);
    if (j === -1 || j >= to || s.slice(from, j).includes('〈') || s.slice(from, j).includes('<')) continue;
    out += `${s.slice(pos, j)}</a>`;
    pos = j;
  }
  return out + s.slice(pos);
}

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

function angleContext(src, outs) {
  const all = outs.join('');
  const last = String(outs[outs.length - 1]);
  const idx = strayAngles(src, all);
  if (!idx || !idx.length) return last;
  const opens = idx.filter((i) => all[i] === '〈').length;
  const base = all.length - last.length;
  return dropAt(last, idx.filter((i) => i >= base && (all[i] === '〉' || opens >= 2)).map((i) => i - base));
}

function sameTags(src, out) {
  const want = new Set(Array.from(String(src).matchAll(/<a i=(\d{1,3})(?: translate="no")?>/g), (m) => m[1]));
  const back = fromHtml(out);
  if (back === null) return false;
  const got = Array.from(back.matchAll(/⟦(\d{1,3})⟧/g), (m) => m[1]);
  return got.length === want.size && new Set(got).size === got.length && got.every((k) => want.has(k));
}

function plainOf(html) {
  const t = decodeText(String(html).replace(/<\s*br\s*\/?\s*>/gi, '\n').replace(/<[^<>]*>/g, ''));
  return t === null ? String(html) : t;
}

const CJK_TAIL_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Bopomofo}、-〿・ー！-／：-＠［-｀｛-｠…—]$/u;
const BLANK_SEP_RE = /^[ \t 　]+$/;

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

// 讀 PLaMo 快取時的譯文檢查（plans/imt-lite-plamo-quality.md 包 3；寫入時的檢查在 live-plamo.js 的 inferOn）：和推論時同一個 checkTranslation，判壞就當沒命中。
function checkCachedPlamo({ src, dst, targetLang, glossary = [] }) {
  const lang = PLAMO_TARGETS[targetLang];
  if (!lang) return { ok: true };
  const hits = matchGlossary(plainOf(String(src)), { targetLang, user: Array.isArray(glossary) ? glossary : [], builtin: false });
  return checkTranslation({ src, dst, lang, glossary: hits });
}

function createPlamoTranslator({ manager, host, getConfig, log, isShuttingDown = () => false, limits = {} } = {}) {
  const attemptTimeoutMs = Number.isInteger(limits.attemptTimeoutMs) ? limits.attemptTimeoutMs : ATTEMPT_TIMEOUT_MS;
  const callerLimits = (caller) => ({ ...(CALLER_LIMITS[caller] || CALLER_LIMITS.webpage), ...((limits.callers && limits.callers[caller]) || {}) });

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
          const c = e && e.code;
          const code = c === 'PLAMO_SWITCHING' || (c === 'CANCELLED' && !ctl.signal.aborted) ? 'PLAMO_NOT_READY' : (c || 'PLAMO_HTTP_ERROR');
          throw new PlamoRouteError(code, { retried: retried || Boolean(e && e.retried) });
        }
        ms += r.ms;
        retried = retried || r.retried;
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
