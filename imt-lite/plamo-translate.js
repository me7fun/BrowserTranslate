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
// - 詞彙表：只套使用者詞彙表（live.plamoGlossary，所有功能共用）；內建的直播用語（boss→頭目 等）只給直播字幕，
//   套到一般文字會翻錯（真機：「My boss said…」→「我的頭目說…」）。extraGlossary（影片字幕的人名對照表）排在最前面。
//   glossaryFingerprint(cfg)：使用者詞彙表（與非預設模型檔）的指紋，PLaMo 的快取輸入加上它（詞彙表或模型大小改了不命中舊譯文）。
// - 模型釘住：begin({ settings }) 用算指紋的同一份設定快照決定這個請求的模型（沒給就用 begin 當下的設定），lane 只在載入那個模型的
//   行程上推論；請求途中改了模型大小 → PLAMO_NOT_READY（整個請求失敗、不寫快取），不會把 8B 的譯文寫進 2B 的鍵。
// - 語氣詞過濾、同語略過只在直播路徑（live-plamo.js 的 translate），這裡不做。
// - 對外錯誤：PLAMO_PUBLIC（代碼 → [HTTP 狀態, 固定訊息]）；各功能把它併進自己的 PUBLIC_ERRORS。PLAMO_TIMEOUT（單次逾時、已重試）
//   對外換成 TIMEOUT；QUEUE_FULL、TIMEOUT（整個請求的期限）沿用既有代碼，腳本原本就會處理。
// log 只印字數、片段數、毫秒與結果代碼；不印原文、譯文。

const crypto = require('node:crypto');

const { PLAMO_TARGETS, PRIORITY, matchGlossary, plamoModelTag } = require('./live-plamo');
const { fromHtml, decodeText } = require('./google-html');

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
  'PLAMO_CRASHED', 'PLAMO_NOT_READY', 'PLAMO_LANG_UNSUPPORTED']);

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
function splitHtmlForPlamo(html, max) {
  const s = String(html || '');
  if (s.length <= max) return [{ text: s, sep: '' }];
  const ranges = [];
  const masked = s.replace(HTML_ATOM_RE, (m, off) => { ranges.push([off, off + m.length]); return 'x'.repeat(m.length); });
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

// toHtml 的輸出只在句子之間切（Google 的切片重送用；plans/imt-lite-google-piece-retry.md）：相鄰的句子合併到不超過 max，
// 比 max 長的句子自己一片——不在句子中間切（半句各自翻再接起來語序會錯，而且結構上驗不出來）。
// 標籤對、實體裡面的標點不算切點（同 splitHtmlForPlamo 的遮法）。回 [{ text, sep }]，所有字都在
function splitHtmlSentences(html, max) {
  const s = String(html || '');
  const masked = s.replace(HTML_ATOM_RE, (m) => 'x'.repeat(m.length));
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
  for (const a of sentenceAtoms(masked)) {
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

// 譯文接回：照原文的空白；原文兩段之間沒有空白而目標是拼音文字（en、ko）→ 補一個空格
function joinPieces(pieces, outs, targetLang) {
  const spaced = targetLang === 'en' || targetLang === 'ko';
  let out = '';
  for (let i = 0; i < outs.length; i++) {
    out += outs[i];
    if (i < outs.length - 1) out += pieces[i].sep || (spaced ? ' ' : '');
  }
  return out;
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
        const dst = html ? closeOpenLinks(r.dst) : r.dst;
        if (html && !(sameTags(piece.text, dst) && (typeof pieceOk !== 'function' || pieceOk(piece.text, dst)))) throw new PlamoRouteError('PLAMO_TAGS', { retried });
        outs.push(dst);
        hist = [{ src: piece.text, dst }];
      }
      return { dst: joinPieces(pieces, outs, targetLang), ms, retried, pieces: pieces.length };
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
  joinPieces,
  createPlamoTranslator,
};
