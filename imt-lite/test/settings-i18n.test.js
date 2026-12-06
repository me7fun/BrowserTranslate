'use strict';
// settings.html 的靜態檢查：介面語言字典、殘留的寫死文字、外部資源與危險 API、腳本語法。
// 不啟動伺服器、不需要瀏覽器；除了單獨抽出 renderOptions() 配假物件執行之外，不執行頁面腳本。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { ISOLATION_REASON_CODES } = require('../claude');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'settings.html'), 'utf8');
const LANGS = ['zh-TW', 'en', 'ja'];
// 以代碼動態組出的鍵（例如 'err.' + 錯誤碼）。這些前綴下的鍵不做「沒用到」檢查。
const DYNAMIC_PREFIXES = ['lang.', 'uiLang.', 'task.', 'err.', 'isoReason.', 'field.', 'detail.'];
// 中日韓文字：CJK 標點、假名、CJK 統一漢字（含擴充 A）、韓文、相容漢字、全形符號
const CJK = /[　-〿぀-ヿ㐀-䶿一-鿿가-힯豈-﫿＀-￯]/;
const I18N_START = '/* I18N_START */';
const I18N_END = '/* I18N_END */';

// ---------------------------------------------------------------------------
// 解析小工具
// ---------------------------------------------------------------------------

// 把 <script>／<style> 的內容抽出來；markup 只留標籤本身
function splitHtml(src) {
  const scripts = [];
  const styles = [];
  const markup = src.replace(/<(script|style)\b([^>]*)>([\s\S]*?)<\/\1>/gi, (m, tag, attrs, body) => {
    (tag.toLowerCase() === 'script' ? scripts : styles).push(body);
    return `<${tag}${attrs}></${tag}>`;
  });
  return { markup, scripts, styles };
}

const stripHtmlComments = (s) => s.replace(/<!--[\s\S]*?-->/g, ' ');
const stripCssComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ');

// 去掉 JS 註解但保留字串與正則字面值（字串裡的 // 或 /* 不會被誤砍）。
// 小型狀態機：認單引號、雙引號、反引號、正則、// 與 /* */；結束時必須回到程式碼狀態。
function stripJsComments(src) {
  const REGEX_AFTER = '(,=:[!&|?{};+-*%~^<>';
  const KEYWORDS = new Set(['return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'new', 'delete', 'void', 'throw', 'instanceof', 'yield', 'await']);
  let out = '';
  let i = 0;
  let lastSig = '';   // 上一個非空白的程式碼字元
  let lastWord = '';  // 上一個識別字（用來判斷 return /re/ 這類情況）
  const n = src.length;
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (c === '/' && d === '/') {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && d === '*') {
      const e = src.indexOf('*/', i + 2);
      if (e < 0) throw new Error('區塊註解沒有結束');
      out += ' ';
      i = e + 2;
      continue;
    }
    if (c === '\'' || c === '"' || c === '`') {
      let j = i + 1;
      while (j < n && src[j] !== c) {
        if (src[j] === '\\') j++;
        else if (c !== '`' && src[j] === '\n') throw new Error('字串沒有結束');
        j++;
      }
      if (j >= n) throw new Error('字串沒有結束');
      out += src.slice(i, j + 1);
      i = j + 1;
      lastSig = c;
      lastWord = '';
      continue;
    }
    if (c === '/' && (lastSig === '' || REGEX_AFTER.includes(lastSig) || KEYWORDS.has(lastWord))) {
      let j = i + 1;
      let inClass = false;
      for (; j < n; j++) {
        const ch = src[j];
        if (ch === '\\') { j++; continue; }
        if (ch === '\n') throw new Error('正則沒有結束');
        if (inClass) { if (ch === ']') inClass = false; }
        else if (ch === '[') inClass = true;
        else if (ch === '/') break;
      }
      if (j >= n) throw new Error('正則沒有結束');
      j++;
      while (j < n && /[a-z]/i.test(src[j])) j++;
      out += src.slice(i, j);
      i = j;
      lastSig = ')'; // 正則之後的 / 是除號
      lastWord = '';
      continue;
    }
    out += c;
    if (/[\w$]/.test(c)) {
      lastWord = /[\w$]/.test(src[i - 1] || '') ? lastWord + c : c;
      lastSig = c;
    } else if (!/\s/.test(c)) {
      lastWord = '';
      lastSig = c;
    }
    i++;
  }
  return out;
}

// 主腳本裡標記之間的純 JSON 字典；回傳字典與「字典換成 null 的腳本」
function extractDict(script) {
  const a = script.indexOf(I18N_START);
  const b = script.indexOf(I18N_END);
  assert.ok(a >= 0 && b > a, '找不到 I18N_START／I18N_END 標記');
  assert.equal(script.indexOf(I18N_START, a + 1), -1, 'I18N_START 只能出現一次');
  const dict = JSON.parse(script.slice(a + I18N_START.length, b));
  return { dict, rest: script.slice(0, a) + 'null' + script.slice(b + I18N_END.length) };
}

const singleQuoted = (code) => [...code.matchAll(/'((?:[^'\\\n]|\\.)*)'/g)].map((m) => m[1]);
const placeholders = (s) => (s.match(/\{\w+\}/g) || []).sort();
const isAbsoluteUrl = (v) => /^\s*([a-z][a-z0-9+.-]*:|\/\/|\\\\)/i.test(v);

function cjkLines(label, text) {
  return text.split('\n')
    .map((line, i) => ({ line, i }))
    .filter(({ line }) => CJK.test(line))
    .map(({ line, i }) => `${label}:${i + 1}: ${line.trim().slice(0, 120)}`);
}

// ---------------------------------------------------------------------------
// 共用解析結果
// ---------------------------------------------------------------------------

const parts = splitHtml(HTML);
const markup = stripHtmlComments(parts.markup);
const styles = parts.styles.map(stripCssComments);
const mainIdx = parts.scripts.findIndex((s) => s.includes(I18N_START));
const { dict: I18N, rest: mainWithoutDict } = extractDict(parts.scripts[mainIdx]);
const scriptsCode = parts.scripts.map((s, i) => stripJsComments(i === mainIdx ? mainWithoutDict : s));
const mainCode = scriptsCode[mainIdx];
const KEYS = Object.keys(I18N['zh-TW']);

// ---------------------------------------------------------------------------
// 去註解與殘留檢查的對照組（避免去註解寫壞時測試照樣通過）
// ---------------------------------------------------------------------------

test('對照組：去註解保留字串與正則、去掉註解；中日韓字元會被抓到', () => {
  const sample = "var a = 'http://x'; // 註解\nvar b = \"/*不是註解*/\"; /* 註解 */ var r = /\\/\\/[a]/g; var q = a / 2 / 1;\nreturn /x/.test(a);";
  const out = stripJsComments(sample);
  assert.ok(out.includes("'http://x'"));
  assert.ok(out.includes('"/*不是註解*/"'));
  assert.ok(out.includes('/\\/\\/[a]/g'));
  assert.ok(out.includes('a / 2 / 1'));
  assert.ok(out.includes('/x/.test'));
  assert.ok(!out.includes('註解 */') && !out.includes('// 註解'));
  assert.ok(CJK.test(stripJsComments("var s = '中';")));
  for (const ch of ['の', 'カ', '한', '：', '・', '。', '（']) assert.ok(CJK.test(ch), ch);
  assert.ok(!CJK.test('— … “ ” – •'));
  assert.throws(() => stripJsComments("var s = 'abc"));
});

// ---------------------------------------------------------------------------
// 字典
// ---------------------------------------------------------------------------

test('字典：語言恰為 zh-TW／en／ja，三者鍵集合完全一致', () => {
  assert.deepEqual(Object.keys(I18N).sort(), [...LANGS].sort());
  for (const lang of LANGS) {
    assert.deepEqual(Object.keys(I18N[lang]).sort(), [...KEYS].sort(), `${lang} 的鍵與 zh-TW 不同`);
  }
});

test('字典：每個值都是非空字串，佔位符三語一致', () => {
  for (const lang of LANGS) {
    for (const [k, v] of Object.entries(I18N[lang])) {
      assert.equal(typeof v, 'string', `${lang} ${k}`);
      assert.ok(v.trim().length > 0, `${lang} ${k} 是空的`);
    }
  }
  for (const k of KEYS) {
    const want = placeholders(I18N['zh-TW'][k]);
    for (const lang of LANGS) assert.deepEqual(placeholders(I18N[lang][k]), want, `${lang} ${k} 的佔位符不同`);
  }
});

test('字典：介面語言選項在三種語言都顯示各自的原名', () => {
  for (const code of LANGS) {
    const k = `uiLang.${code}`;
    assert.ok(KEYS.includes(k), k);
    for (const lang of LANGS) assert.equal(I18N[lang][k], I18N['zh-TW'][k], `${lang} ${k}`);
  }
  assert.deepEqual(KEYS.filter((k) => k.startsWith('uiLang.')).sort(), LANGS.map((c) => `uiLang.${c}`).sort());
});

test('字典：隔離自檢的每個 reasonCode 都有說明（清單取自 claude.js）', () => {
  assert.ok(Array.isArray(ISOLATION_REASON_CODES) && ISOLATION_REASON_CODES.length > 0);
  const have = KEYS.filter((k) => k.startsWith('isoReason.')).map((k) => k.slice('isoReason.'.length)).sort();
  assert.deepEqual(have, [...ISOLATION_REASON_CODES].sort());
});

// ---------------------------------------------------------------------------
// 鍵的使用
// ---------------------------------------------------------------------------

const htmlKeys = [...markup.matchAll(/\sdata-i18n(?:-aria-label|-placeholder|-title)?="([^"]*)"/g)].map((m) => m[1]);
const callMatches = [...mainCode.matchAll(/\b(?:t|msg|tk)\(\s*'([^']*)'\s*([,)+])/g)];
const callKeys = callMatches.filter((m) => m[2] !== '+').map((m) => m[1]);

test('HTML 的 data-i18n* 鍵與腳本裡 t()／msg()／tk() 的靜態鍵都存在於字典', () => {
  assert.ok(htmlKeys.length > 50, 'data-i18n 數量異常少，解析可能壞了');
  assert.ok(callKeys.length > 50, 't() 呼叫數量異常少，解析可能壞了');
  const missing = [...new Set([...htmlKeys, ...callKeys])].filter((k) => !KEYS.includes(k));
  assert.deepEqual(missing, []);
});

test('動態鍵前綴都在白名單內且真的有用到；字典沒有用不到的鍵', () => {
  const prefixLiterals = [...new Set(singleQuoted(mainCode).filter((s) => /^[A-Za-z]+\.$/.test(s)))].sort();
  assert.deepEqual(prefixLiterals, [...DYNAMIC_PREFIXES].sort(), '動態前綴與白名單不一致');
  for (const p of DYNAMIC_PREFIXES) assert.ok(KEYS.some((k) => k.startsWith(p)), `字典裡沒有 ${p} 開頭的鍵`);
  const used = new Set([...htmlKeys, ...callKeys]);
  const unused = KEYS.filter((k) => !used.has(k) && !DYNAMIC_PREFIXES.some((p) => k.startsWith(p)));
  assert.deepEqual(unused, []);
});

test('掛 data-i18n 的元素在 HTML 裡沒有殘留文字', () => {
  const stale = [...markup.matchAll(/<(\w+)\b[^>]*\sdata-i18n="([^"]+)"[^>]*>([^<]*)</g)]
    .filter((m) => m[3].trim() !== '')
    .map((m) => `${m[2]}: ${m[3].trim()}`);
  assert.deepEqual(stale, []);
});

// ---------------------------------------------------------------------------
// 殘留寫死文字
// ---------------------------------------------------------------------------

test('去掉字典與註解後，HTML 標記、樣式、腳本都沒有中日韓文字', () => {
  const hits = [
    ...cjkLines('markup', markup),
    ...styles.flatMap((s, i) => cjkLines(`style${i}`, s)),
    ...scriptsCode.flatMap((s, i) => cjkLines(`script${i}`, s)),
  ];
  assert.deepEqual(hits, []);
});

// ---------------------------------------------------------------------------
// 靜態安全檢查
// ---------------------------------------------------------------------------

test('不使用 innerHTML／outerHTML／insertAdjacentHTML／document.write', () => {
  for (const code of [markup, ...scriptsCode]) {
    assert.doesNotMatch(code, /\b(innerHTML|outerHTML|insertAdjacentHTML)\b|document\.write(ln)?\s*\(/);
  }
});

test('src／href／action 屬性、CSS 的 url() 與 @import 都不是絕對網址', () => {
  const attrs = [...markup.matchAll(/\s(src|href|xlink:href|action|formaction|poster|srcset)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)]
    .map((m) => ({ name: m[1], value: m[2] ?? m[3] ?? m[4] }));
  assert.ok(attrs.some((a) => a.name === 'href'), '找不到任何 href，解析可能壞了');
  for (const a of attrs) assert.ok(!isAbsoluteUrl(a.value), `${a.name}="${a.value}"`);
  const css = [...styles, ...[...markup.matchAll(/\sstyle\s*=\s*"([^"]*)"/gi)].map((m) => m[1])].join('\n');
  for (const m of css.matchAll(/url\(\s*(['"]?)([^'")]*)\1\s*\)/gi)) assert.ok(!isAbsoluteUrl(m[2]), `url(${m[2]})`);
  for (const m of css.matchAll(/@import\s+(?:url\(\s*)?(['"]?)([^'");\s]*)/gi)) assert.ok(!isAbsoluteUrl(m[2]), `@import ${m[2]}`);
});

test('腳本只用 fetch 連同源的相對路徑；不用其他連線方式', () => {
  for (const code of scriptsCode) {
    assert.doesNotMatch(code, /\bXMLHttpRequest\b|\bimport\s*\(|\bWebSocket\b|\bEventSource\b|\bsendBeacon\b|\bimportScripts\b/);
  }
  const fetches = [...mainCode.matchAll(/\bfetch\(\s*([^,)]+)/g)].map((m) => m[1].trim());
  assert.deepEqual(fetches, ['path'], 'fetch 只該出現在 api() 裡、對象是 api() 的 path 參數');
  const calls = [...mainCode.matchAll(/\bapi\(\s*'([A-Z]+)'\s*,\s*([^,)]+)/g)];
  assert.ok(calls.length >= 4, 'api() 呼叫數量異常少，解析可能壞了');
  for (const m of calls) {
    const target = m[2].trim();
    assert.match(target, /^'\/[^/'][^']*'$/, `api('${m[1]}', ${target}) 的對象必須是以單一 / 開頭的字面路徑`);
  }
});

// ---------------------------------------------------------------------------
// 介面語言下拉的選項（只把 renderOptions() 這一個函式抽出來、配假物件執行）
// ---------------------------------------------------------------------------

// 從主腳本抽出 renderOptions() 的原始碼，用假的下拉與小工具執行，回傳介面語言下拉拿到的代碼。
function uiLangOptionsFor(meta, currentLang) {
  const head = '  function renderOptions() {';
  const a = mainCode.indexOf(head);
  assert.ok(a >= 0, '找不到 renderOptions()，解析可能壞了');
  const b = mainCode.indexOf('\n  }\n', a);
  assert.ok(b > a, 'renderOptions() 沒有結束，解析可能壞了');
  const src = mainCode.slice(a, b + 4);
  const fake = () => ({ got: null, setOptions(o) { this.got = o; } });
  const env = {
    state: { meta }, uiLang: currentLang, UI_LANGS: LANGS,
    TARGET_LANG_FALLBACK: ['zh-TW'], MODEL_LABELS: { sonnet: 'Sonnet' }, THEME_OPTIONS: [], ORDER_OPTIONS: [],
    ddTarget: fake(), ddUiLang: fake(), ddTheme: fake(), ddOrder: fake(), modelDropdowns: {},
    codeLabel: (p, v) => p + v, t: (k) => k,
  };
  const names = Object.keys(env);
  // eslint-disable-next-line no-new-func
  new Function(...names, `${src}\nrenderOptions();`)(...names.map((k) => env[k]));
  return env.ddUiLang.got.map((o) => o.value);
}

test('介面語言下拉：伺服器沒回 meta.uiLangs 時只提供目前的語言，不退回三個固定值', () => {
  assert.deepEqual(uiLangOptionsFor({}, 'zh-TW'), ['zh-TW']);
  assert.deepEqual(uiLangOptionsFor({ uiLangs: [] }, 'zh-TW'), ['zh-TW']);
  assert.deepEqual(uiLangOptionsFor({ uiLangs: 'en' }, 'en'), ['en']);
  assert.deepEqual(uiLangOptionsFor({ uiLangs: ['fr'] }, 'ja'), ['ja'], '清單裡都是本頁沒有字典的語言，也只提供目前的語言');
  // 伺服器有回清單：行為不變，只列本頁有字典的語言
  assert.deepEqual(uiLangOptionsFor({ uiLangs: ['zh-TW', 'en', 'ja'] }, 'zh-TW'), ['zh-TW', 'en', 'ja']);
  assert.deepEqual(uiLangOptionsFor({ uiLangs: ['en', 'fr', 'zh-TW'] }, 'zh-TW'), ['en', 'zh-TW']);
});

// ---------------------------------------------------------------------------
// 字體
// ---------------------------------------------------------------------------

test('字體：介面語言為日文時另有字體規則，日文字體排在 Microsoft JhengHei 與 system-ui 之前', () => {
  const css = styles.join('\n');
  const rule = css.match(/html\[lang=(['"]?)ja\1\]\s*\{([^}]*)\}/);
  assert.ok(rule, '找不到 html[lang="ja"] 的規則');
  const font = rule[2].match(/--font\s*:\s*([^;]+)/);
  assert.ok(font, 'html[lang="ja"] 規則裡沒有設定 --font');
  const stack = font[1].split(',').map((f) => f.trim().replace(/^["']|["']$/g, '').toLowerCase());
  const jpIdx = stack.findIndex((f) => ['yu gothic ui', 'yu gothic', 'meiryo', 'meiryo ui', 'hiragino sans'].includes(f));
  assert.ok(jpIdx >= 0, `日文字體堆疊裡沒有日文字體：${font[1]}`);
  for (const bad of ['microsoft jhenghei', 'system-ui']) {
    const i = stack.indexOf(bad);
    assert.ok(i === -1 || i > jpIdx, `${bad} 排在日文字體之前：${font[1]}`);
  }
});

test('兩段 <script> 都能通過語法檢查（只編譯、不執行）', () => {
  assert.equal(parts.scripts.length, 2);
  for (const s of parts.scripts) {
    assert.doesNotThrow(() => new Function(s)); // eslint-disable-line no-new-func
  }
});
