'use strict';
// Google 翻譯 html 模式的轉換（plans/imt-lite-google-html.md）：
// - toHtml：行內標記 ⟦k⟧…⟦/k⟧（marks 與 units 同一種寫法、不巢狀）→ <a i=k>…</a>；其他字跳脫 & < >；換行 → <br>。
//   Google 會把 <a> 標籤照譯文語序搬到對的詞上（⟦k⟧ 當純文字送時它只會原地留著或亂搬）。
// - fromHtml：Google 回的 HTML → 換回 ⟦k⟧ 並解碼實體（html 模式唯一解碼的地方：先拆標籤、後解碼，
//   原文字面上的 &lt;a i=1&gt; 才不會被解兩次變成假標籤）。看不懂的標籤、沒配對、巢狀 → null（呼叫端當沒翻成）。
// - 空白：Google 常吃掉標籤旁的空白。目標語言不是中文／日文時，標籤邊界兩側都是拉丁字母或數字而中間沒空白 → 補一個空白
//   （韓文助詞本來就黏著前一個字，只看拉丁字母不會誤補）。多出來的空白交給腳本既有的 trim。
//   有給原文（src）時，原文那個邊界兩側是拉丁字母且黏在一起（Wiki⟦1⟧pedia⟦/1⟧）就不補。

const TOKEN_RE = /⟦(\/?)(\d{1,3})⟧/g;
const MARK_CHAR_RE = /[⟦⟧]/;
const TAG_RE = /<[^<>]*>/g;
const OPEN_RE = /^<\s*a\s+i\s*=\s*(["']?)(\d{1,3})\1\s*>$/i;
const CLOSE_RE = /^<\s*\/\s*a\s*>$/i;
const BR_RE = /^<\s*br\s*\/?\s*>$/i;
const LATIN_RE = /[A-Za-z0-9À-ɏ]/;
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

const escapeText = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r?\n/g, '<br>');

function toHtml(text) {
  const s = String(text);
  let out = '';
  let pos = 0;
  TOKEN_RE.lastIndex = 0;
  let m;
  while ((m = TOKEN_RE.exec(s)) !== null) {
    out += escapeText(s.slice(pos, m.index));
    out += m[1] === '/' ? '</a>' : `<a i=${m[2]}>`;
    pos = m.index + m[0].length;
  }
  return out + escapeText(s.slice(pos));
}

// 解碼實體；回 null ＝ 有不該出現的 < 或 >（Google 應該跳脫，沒跳脫就不猜）
function decodeText(s) {
  if (/[<>]/.test(s)) return null;
  return s.replace(/&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|[a-zA-Z]{2,8});/g, (m, body) => {
    if (body[0] === '#') {
      const cp = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (!Number.isFinite(cp) || cp <= 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return m;
      return cp === 0xa0 ? ' ' : String.fromCodePoint(cp);
    }
    return Object.prototype.hasOwnProperty.call(NAMED, body) ? NAMED[body] : m;
  });
}

const spacedTarget = (lang) => !/^(zh|ja)\b/i.test(String(lang || ''));

// 原文裡「拉丁字母直接黏著標記邊界」的地方：{ before: Set<k>（⟦k⟧ 前後都是拉丁字母，例 Wiki⟦1⟧pedia⟦/1⟧ 的 pedia 開頭）,
// after: Set<k>（⟦/k⟧ 前後都是拉丁字母）}。這些邊界本來就是同一個字，不補空白；中日文原文沒有空白不算黏著（照樣補）。
function sourceJoined(src) {
  const before = new Set();
  const after = new Set();
  const s = String(src);
  const plain = (i, step) => { let j = i; while (j >= 0 && j < s.length) { const t = s.slice(0, j + 1).match(/⟦\/?\d{1,3}⟧$/); if (step < 0 && t) { j -= t[0].length; continue; } const f = s.slice(j).match(/^⟦\/?\d{1,3}⟧/); if (step > 0 && f) { j += f[0].length; continue; } return s[j]; } return undefined; };
  TOKEN_RE.lastIndex = 0;
  let m;
  while ((m = TOKEN_RE.exec(s)) !== null) {
    const l = plain(m.index - 1, -1);
    const r = plain(m.index + m[0].length, 1);
    if (l && r && LATIN_RE.test(l) && LATIN_RE.test(r)) (m[1] === '/' ? after : before).add(m[2]);
  }
  return { before, after };
}

function fromHtml(html, targetLang, src) {
  if (typeof html !== 'string') return null;
  // 先切成 [文字, 標記, 文字, 標記, …]
  const parts = [];
  let pos = 0;
  let open = 0;
  TAG_RE.lastIndex = 0;
  let m;
  while ((m = TAG_RE.exec(html)) !== null) {
    const text = decodeText(html.slice(pos, m.index));
    if (text === null) return null;
    parts.push({ text });
    const tag = m[0];
    let t;
    if ((t = OPEN_RE.exec(tag))) {
      if (open) return null;                     // 巢狀
      open = Number(t[2]);
      parts.push({ tok: `⟦${t[2]}⟧`, kind: 'open', k: t[2] });
    } else if (CLOSE_RE.test(tag)) {
      if (!open) return null;                    // 沒配對
      parts.push({ tok: `⟦/${open}⟧`, kind: 'close', k: String(open) });
      open = 0;
    } else if (BR_RE.test(tag)) {
      parts.push({ tok: '\n', kind: 'br' });
    } else {
      return null;                               // 看不懂的標籤：不猜
    }
    pos = m.index + tag.length;
  }
  const tail = decodeText(html.slice(pos));
  if (tail === null || open) return null;
  parts.push({ text: tail });
  if (parts.some((p) => p.text !== undefined && MARK_CHAR_RE.test(p.text))) return null;

  const spaced = spacedTarget(targetLang);
  const joined = typeof src === 'string' ? sourceJoined(src) : null;
  let out = '';
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (p.text !== undefined) { out += p.text; continue; }
    if (spaced && (p.kind === 'open' || p.kind === 'close') && !(joined && (p.kind === 'open' ? joined.before : joined.after).has(p.k))) {
      // 標籤前一個實際字元與後一個實際字元（跨過相鄰的標籤）都是拉丁字母或數字 → 中間補一個空白
      const before = out.replace(/⟦\/?\d{1,3}⟧/g, '').slice(-1);
      let after = '';
      for (let j = i + 1; j < parts.length && after === ''; j++) if (parts[j].text !== undefined) after = parts[j].text.slice(0, 1);
      if (before && after && LATIN_RE.test(before) && LATIN_RE.test(after)) {
        // 空白放在標記外：開標記前、關標記後（不放進單位裡，免得單位字被改）
        if (p.kind === 'open') { out += ` ${p.tok}`; continue; }
        out += `${p.tok} `;
        continue;
      }
    }
    out += p.tok;
  }
  return out;
}

module.exports = { toHtml, fromHtml, decodeText };
