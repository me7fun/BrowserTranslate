'use strict';
// Google 翻譯 html 模式的轉換（plans/imt-lite-google-html.md）：
// - toHtml：行內標記 ⟦k⟧…⟦/k⟧（marks 與 units 同一種寫法、不巢狀）→ <a i=k>…</a>；其他字跳脫 & < >；換行 → <br>。
//   Google 會把 <a> 標籤照譯文語序搬到對的詞上（⟦k⟧ 當純文字送時它只會原地留著或亂搬）。
// - fromHtml：Google 回的 HTML → 換回 ⟦k⟧ 並解碼實體（html 模式唯一解碼的地方：先拆標籤、後解碼，
//   原文字面上的 &lt;a i=1&gt; 才不會被解兩次變成假標籤）。看不懂的標籤、沒配對、巢狀 → null（呼叫端當沒翻成）。
// - 空白：Google 常吃掉標籤旁的空白。目標語言不是中文／日文時，標籤邊界兩側都是拉丁字母或數字而中間沒空白 → 補一個空白
//   （韓文助詞本來就黏著前一個字，只看拉丁字母不會誤補）。多出來的空白交給腳本既有的 trim。
//   有給原文（src）時，原文那個邊界兩側是拉丁字母且黏在一起（Wiki⟦1⟧pedia⟦/1⟧）就不補。
// - 原樣單位（plans/imt-lite-web-inline-keep.md）：toHtml 的 asIs 列的單位寫成 <a i=k translate="no">（Google 不翻、原樣送回；
//   實測主翻譯、簡轉繁、切片單句都把屬性與內容原樣送回）。fromHtml 的開標籤只認 i（恰好一次）與選填 translate=no（最多一次），
//   屬性順序、引號、大小寫、空白可變；其他屬性、translate 不是 no、重複、引號不配對 → 看不懂的標籤（null）。

const TOKEN_RE = /⟦(\/?)(\d{1,3})⟧/g;
const MARK_CHAR_RE = /[⟦⟧]/;
const TAG_RE = /<[^<>]*>/g;
const OPEN_RE = /^<\s*a\s+i\s*=\s*(["']?)(\d{1,3})\1\s*>$/i;
const OPEN_A_RE = /^<\s*a(\s[^<>]*)>$/i;
const ATTR_RE = /^\s+([A-Za-z]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`/]+))/;
const CLOSE_RE = /^<\s*\/\s*a\s*>$/i;
const BR_RE = /^<\s*br\s*\/?\s*>$/i;
const LATIN_RE = /[A-Za-z0-9À-ɏ]/;
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

const escapeText = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r?\n/g, '<br>');

// asIs（可省）：不要翻的單位編號（陣列或 Set，1 起算）→ 那幾個的開標籤加 translate="no"；不給或空的輸出和以前逐字相同
function toHtml(text, asIs) {
  const s = String(text);
  const no = asIs && typeof asIs[Symbol.iterator] === 'function' ? new Set(Array.from(asIs, String)) : null;
  let out = '';
  let pos = 0;
  TOKEN_RE.lastIndex = 0;
  let m;
  while ((m = TOKEN_RE.exec(s)) !== null) {
    out += escapeText(s.slice(pos, m.index));
    out += m[1] === '/' ? '</a>' : no && no.has(m[2]) ? `<a i=${m[2]} translate="no">` : `<a i=${m[2]}>`;
    pos = m.index + m[0].length;
  }
  return out + escapeText(s.slice(pos));
}

// 開標籤 → 編號字串（'1'）；不是認得的 <a> 開標籤回 null。只有 i 的照舊用 OPEN_RE（和以前逐字相同），其餘逐個屬性掃：
// 只收 i（恰好一次、1～3 位數字）與 translate（最多一次、值不分大小寫是 no），整串屬性要剛好掃完
function openTagNum(tag) {
  const t = OPEN_RE.exec(tag);
  if (t) return t[2];
  const a = OPEN_A_RE.exec(tag);
  if (!a) return null;
  let rest = a[1];
  let num = null;
  let no = false;
  for (;;) {
    const m = ATTR_RE.exec(rest);
    if (!m) break;
    const name = m[1].toLowerCase();
    const value = m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4];
    if (name === 'i' && num === null && /^\d{1,3}$/.test(value)) num = value;
    else if (name === 'translate' && !no && value.toLowerCase() === 'no') no = true;
    else return null;
    rest = rest.slice(m[0].length);
  }
  return /^\s*$/.test(rest) ? num : null;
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
    let k;
    if ((k = openTagNum(tag)) !== null) {
      if (open) return null;                     // 巢狀
      open = Number(k);
      parts.push({ tok: `⟦${k}⟧`, kind: 'open', k });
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

// 目標 zh-TW 時 Google 偶爾整句回簡體（plans/imt-lite-google-html.md「後續：簡體轉繁體」）：
// 常用的「只在簡體出現」的字（兩岸都用的字如 后、里、台、干、系、只、准、志 不收）。誤判的代價只是多送一次轉換請求
const SIMPLIFIED_ONLY = new Set(Array.from(
  '这们个过还进动从实现经种应开关头机带尽离让说国会对发为车来时刹么与样产业东两门问间题见观视觉认识议论语话谁读写书买卖钱银铁错长张场处学习体师举众优伤传价儿党军农冲决况几击刚创别则剧办务劳势区医华单卫历压厂厅厉县参双变叶号叹吗员听启响围园图团坏块坚备复够夺奋妈妇娱孙宁宝审宫宽导将尔尘层岁岛币帮广庆库庙废异弃弹归当录彻忆总恋恶惊惯态怀战户报担拥择挥换据损摄摆数断无旧显晋晓暂术杀权杂极构枪柜标栏树桥档梦检楼欢气汉汤沟没泽洁浅测济浓涂润涨渐温湾满滚滞灭灯灵灾炉点炼烟热爱爷牵犹独狮猎献环电画畅疗盖监盘瞒矿码础确礼祸积称稳穷笔筑签简类粮紧红约级纪纯纲纳线练组织终结给络绝统继绩续维综缓编缘网罗罚职联聪肠肤胜胶脑脏腾舰艺节芦苏苹荐药获萝营蓝虑虽补规览触计订讨训讯记讲许设访证评诉词译试诗诚询该详误请诸调课谈谋谢谨贝负贡财责贤败货质贩贪购贯贵费贴贸资赏赔赖赚赛赞赶趋跃践轨轮软轻载辆辈辉输辩边达迁运远违连迟适选递逻遗邮郑释针钟钢铜铺链销锁锅键闪闭闲闻阅队阳阴阶际陆陈险隐难雾须顶项顺顾顿预领频颜额风飞饭饮饰饱馆马驱驶驾验骑骗鱼鲜鸟鸡鸣麦黄齐齿龙'));
function looksSimplified(text) {
  if (typeof text !== 'string') return false;
  for (const ch of text) if (SIMPLIFIED_ONLY.has(ch)) return true;
  return false;
}

module.exports = { toHtml, fromHtml, decodeText, looksSimplified };
