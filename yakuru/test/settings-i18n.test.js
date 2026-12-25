'use strict';
// settings.html 的靜態檢查：介面語言字典、殘留的寫死文字、外部資源與危險 API、腳本語法。
// 不啟動伺服器、不需要瀏覽器；只把個別函式或欄位表（renderOptions()、影片字幕與瀏覽器腳本的函式等）
// 單獨抽出來配假物件執行，不執行整份頁面腳本。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { ISOLATION_REASON_CODES } = require('../claude');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'settings.html'), 'utf8');
const LANGS = ['zh-TW', 'en', 'ja'];
// 以代碼動態組出的鍵（例如 'err.' + 錯誤碼）。這些前綴下的鍵不做「沒用到」檢查。
// sample.*：字幕預覽依目標語言代碼挑的示範句。
const DYNAMIC_PREFIXES = ['lang.', 'uiLang.', 'task.', 'err.', 'isoReason.', 'field.', 'detail.', 'sample.'];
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
  // 例外：標誌與分頁小圖示是寫在頁面裡的 PNG（data:image/png;base64,…，不連網；CSP 的 img-src 本來就允許 data:）
  const inlinePng = (v) => /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(v);
  for (const a of attrs) assert.ok(!isAbsoluteUrl(a.value) || ((a.name === 'src' || a.name === 'href') && inlinePng(a.value)), `${a.name}="${a.value}"`);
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
    // 字面路徑，或字面路徑開頭再接上查詢字串／編碼過的鍵（開頭固定是同源的 /，接什麼都出不了同源）
    assert.match(target, /^'\/[^/'][^']*'( \+ .+)?$/, `api('${m[1]}', ${target}) 的對象必須是以單一 / 開頭的字面路徑`);
  }
});

// ---------------------------------------------------------------------------
// 介面語言下拉的選項（只把 renderOptions() 這一個函式抽出來、配假物件執行）
// ---------------------------------------------------------------------------

// 從主腳本抽出 renderOptions() 的原始碼，用假的下拉與小工具執行，回傳介面語言下拉拿到的代碼。
function uiLangOptionsFor(meta, currentLang, opts = {}) {
  const head = '  function renderOptions() {';
  const a = mainCode.indexOf(head);
  assert.ok(a >= 0, '找不到 renderOptions()，解析可能壞了');
  const b = mainCode.indexOf('\n  }\n', a);
  assert.ok(b > a, 'renderOptions() 沒有結束，解析可能壞了');
  const src = mainCode.slice(a, b + 4);
  const fake = (value = null) => ({ got: null, setOptions(o) { this.got = o; }, getValue() { return value; } });
  const env = {
    state: { meta, settings: opts.settings }, uiLang: currentLang, UI_LANGS: LANGS, UI_FOLLOW: 'follow',
    TARGET_LANG_FALLBACK: ['zh-TW'], MODEL_LABELS: { sonnet: 'Sonnet' }, THEME_OPTIONS: [], ORDER_OPTIONS: [],
    ddTarget: fake(opts.target), ddUiLang: fake(), ddTheme: fake(), ddOrder: fake(), modelDropdowns: {},
    codeLabel: (p, v) => p + v, t: (k, vars) => (vars ? `${k}|${JSON.stringify(vars)}` : k),
    gen: (x) => (x && x.general) || {}, uiLangForTarget: (x) => (LANGS.includes(x) ? x : 'en'),
    renderModelOptions() {}, renderLiveAsr() {}, // 模型下拉另有測試（G3、PLaMo）
  };
  const names = Object.keys(env);
  // eslint-disable-next-line no-new-func
  new Function(...names, `${src}\nrenderOptions();`)(...names.map((k) => env[k]));
  return opts.full ? env.ddUiLang.got : env.ddUiLang.got.map((o) => o.value);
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
// 介面語言「跟著預設目標語言」（plans/yakuru-ui-lang-follow.md）
// ---------------------------------------------------------------------------

test('跟著預設目標語言：字典三語都有 prefs.uiLangFollow、佔位符只有 {lang}；不放在 uiLang.*（那裡只能是三個原名）；說明寫到其他語言用 English', () => {
  for (const lang of LANGS) {
    const d = I18N[lang];
    assert.ok(typeof d['prefs.uiLangFollow'] === 'string' && d['prefs.uiLangFollow'].trim(), lang);
    assert.deepEqual(placeholders(d['prefs.uiLangFollow']), ['{lang}'], lang);
    assert.match(d['prefs.uiLangDesc'], /English/, `${lang} 說明寫到其他語言用 English`);
  }
  assert.equal(I18N['zh-TW']['prefs.uiLangFollow'], '跟著預設目標語言（目前：{lang}）');
  assert.equal(I18N.en['prefs.uiLangFollow'], 'Follow default target language ({lang})');
  assert.equal(I18N.ja['prefs.uiLangFollow'], '既定の翻訳先言語に合わせる（現在：{lang}）');
  // 和「預設目標語言」欄位同名
  assert.ok(I18N['zh-TW']['prefs.uiLangFollow'].includes(I18N['zh-TW']['prefs.targetTitle']));
  assert.ok(I18N.ja['prefs.uiLangFollow'].includes(I18N.ja['prefs.targetTitle']));
  assert.ok(I18N.en['prefs.uiLangFollow'].toLowerCase().includes(I18N.en['prefs.targetTitle'].toLowerCase()));
});

test('跟著預設目標語言：舊伺服器（沒有 meta.uiLangFollow）不列「跟著」；新伺服器列在第一項，括號是照目標語言算出的介面語言', () => {
  const uiLangs = ['zh-TW', 'en', 'ja'];
  assert.deepEqual(uiLangOptionsFor({ uiLangs }, 'zh-TW'), ['zh-TW', 'en', 'ja']);
  assert.deepEqual(uiLangOptionsFor({ uiLangs, uiLangFollow: 'yes' }, 'zh-TW'), ['zh-TW', 'en', 'ja'], '只認 true');
  assert.deepEqual(uiLangOptionsFor({ uiLangs, uiLangFollow: true }, 'zh-TW'), ['follow', 'zh-TW', 'en', 'ja']);
  // 括號：目標語言下拉的值優先，還沒設時用伺服器設定
  const label = (o) => uiLangOptionsFor({ uiLangs, uiLangFollow: true }, 'zh-TW', { ...o, full: true })[0].label;
  assert.equal(label({ target: 'ko' }), 'prefs.uiLangFollow|{"lang":"uiLang.en"}');
  assert.equal(label({ target: 'ja', settings: { general: { targetLang: 'en' } } }), 'prefs.uiLangFollow|{"lang":"uiLang.ja"}');
  assert.equal(label({ settings: { general: { targetLang: 'zh-TW' } } }), 'prefs.uiLangFollow|{"lang":"uiLang.zh-TW"}');
});

test('跟著預設目標語言：設定頁的 uiLangForTarget 和伺服器 config.js 的結果一致', () => {
  const config = require('../config');
  const fn = run({ fns: ['uiLangForTarget'], env: { UI_LANGS: LANGS } }, 'uiLangForTarget');
  for (const tgt of [...config.TARGET_LANGS, 'fr', '', undefined]) assert.equal(fn(tgt), config.uiLangForTarget(tgt), String(tgt));
  assert.deepEqual([...config.UI_LANGS], LANGS);
});

// 抽出基本設定的兩個下拉（ddTarget、ddUiLang）的定義，用假的 createDropdown 執行，回傳兩個 onChange 與紀錄
function prefsDropdowns({ meta = { uiLangFollow: true }, settings = { general: { targetLang: 'zh-TW', uiLangFollow: true } }, uiValue = 'follow', targetValue = 'zh-TW' } = {}) {
  const a = mainCode.indexOf('\n  var ddTarget = createDropdown({');
  const b = mainCode.indexOf('\n  var ddTheme = createDropdown({');
  assert.ok(a >= 0 && b > a, '找不到 ddTarget／ddUiLang，解析可能壞了');
  const log = [];
  const made = [];
  const env = {
    state: { meta, settings }, UI_LANGS: LANGS, UI_FOLLOW: 'follow',
    createDropdown: (opts) => { const d = { opts, getValue: () => d.value }; made.push(d); return d; },
    gen: (x) => (x && x.general) || {},
    applyUiLang: (l) => log.push(['applyUiLang', l]),
    renderOptions: () => log.push(['renderOptions']),
    save: (section, patch) => log.push(['save', section, patch]),
  };
  const src = [extractFn('uiLangForTarget'), extractFn('followSupported'), extractFn('followSelected'), mainCode.slice(a + 1, b)].join('\n');
  const names = Object.keys(env);
  // eslint-disable-next-line no-new-func
  new Function(...names, `${src}\nreturn [ddTarget, ddUiLang];`)(...names.map((k) => env[k]));
  const [target, ui] = made;
  target.value = targetValue;
  ui.value = uiValue;
  return { log, target, ui };
}

test('跟著預設目標語言：介面語言跟著時改目標語言 → 先照新目標切畫面再存；沒跟著只重畫選項、不換語言', () => {
  for (const [v, want] of [['en', 'en'], ['ja', 'ja'], ['ko', 'en'], ['zh-CN', 'en'], ['zh-TW', 'zh-TW']]) {
    const d = prefsDropdowns();
    d.target.value = v;
    d.target.opts.onChange(v);
    assert.deepEqual(d.log, [['applyUiLang', want], ['save', 'prefs', { general: { targetLang: v } }]], v);
  }
  const fixed = prefsDropdowns({ uiValue: 'ja' });
  fixed.target.opts.onChange('en');
  assert.deepEqual(fixed.log, [['renderOptions'], ['save', 'prefs', { general: { targetLang: 'en' } }]]);
  // 舊伺服器：下拉不會是「跟著」，就算是也不當跟著
  const old = prefsDropdowns({ meta: {}, uiValue: 'follow' });
  old.target.opts.onChange('ja');
  assert.deepEqual(old.log[0], ['renderOptions']);
});

test('跟著預設目標語言：選「跟著」送 { uiLangFollow: true } 並照目前目標切畫面；選固定語言——新伺服器一起送 uiLangFollow:false，舊伺服器只送 uiLang（舊伺服器遇到不認得的鍵回 400）', () => {
  const d = prefsDropdowns({ uiValue: 'zh-TW', targetValue: 'ko' });
  d.ui.opts.onChange('follow');
  assert.deepEqual(d.log, [['applyUiLang', 'en'], ['save', 'prefs', { general: { uiLangFollow: true } }]]);
  const f = prefsDropdowns();
  f.ui.opts.onChange('ja');
  assert.deepEqual(f.log, [['applyUiLang', 'ja'], ['save', 'prefs', { general: { uiLang: 'ja', uiLangFollow: false } }]]);
  const old = prefsDropdowns({ meta: {}, uiValue: 'zh-TW' });
  old.ui.opts.onChange('en');
  assert.deepEqual(old.log, [['applyUiLang', 'en'], ['save', 'prefs', { general: { uiLang: 'en' } }]]);
  assert.ok(!('uiLangFollow' in old.log[1][2].general));
});

test('跟著預設目標語言：renderAll 先設目標語言下拉再套語言（括號照它算），介面語言下拉在跟著時顯示「跟著」', () => {
  const src = extractFn('renderAll');
  const iTarget = src.indexOf('ddTarget.setValue(g.targetLang);');
  const iApply = src.indexOf('applyUiLang(lang);');
  assert.ok(iTarget >= 0 && iApply > iTarget, '先 ddTarget.setValue 再 applyUiLang');
  assert.match(src, /ddUiLang\.setValue\(followSupported\(\) && g\.uiLangFollow === true \? UI_FOLLOW : lang\);/);
  assert.match(src, /storeLang\(lang\);/, '記下的是實際語言（重新整理前的畫面不會閃成別的語言）');
});

// ---------------------------------------------------------------------------
// 字體
// ---------------------------------------------------------------------------

// 字體堆疊裡要有日文字體，且排在中文字體與 system-ui（繁中 Windows 會解析成正黑體）之前
function assertJapaneseFirst(stackText) {
  const stack = stackText.split(',').map((f) => f.trim().replace(/^["']|["']$/g, '').toLowerCase());
  const jpIdx = stack.findIndex((f) => ['yu gothic ui', 'yu gothic', 'meiryo', 'meiryo ui', 'hiragino sans'].includes(f));
  assert.ok(jpIdx >= 0, `日文字體堆疊裡沒有日文字體：${stackText}`);
  for (const bad of ['microsoft jhenghei', 'microsoft yahei', 'pingfang tc', 'pingfang sc', 'system-ui']) {
    const i = stack.indexOf(bad);
    assert.ok(i === -1 || i > jpIdx, `${bad} 排在日文字體之前：${stackText}`);
  }
}

test('字體：介面語言為日文時另有字體規則，日文字體排在 Microsoft JhengHei 與 system-ui 之前', () => {
  const css = styles.join('\n');
  const rule = css.match(/html\[lang=(['"]?)ja\1\]\s*\{([^}]*)\}/);
  assert.ok(rule, '找不到 html[lang="ja"] 的規則');
  const font = rule[2].match(/--font\s*:\s*([^;]+)/);
  assert.ok(font, 'html[lang="ja"] 規則裡沒有設定 --font');
  assertJapaneseFirst(font[1]);
});

// ---------------------------------------------------------------------------
// 影片字幕分頁與瀏覽器腳本列（把函式／表格單獨抽出來、配假物件執行）
// ---------------------------------------------------------------------------

// 抽出主腳本裡一個頂層函式（兩格縮排的 `function name(` 到第一個兩格縮排的 `}`）
function extractFn(name) {
  const head = `\n  function ${name}(`;
  const a = mainCode.indexOf(head);
  assert.ok(a >= 0, `找不到 ${name}()，解析可能壞了`);
  assert.equal(mainCode.indexOf(head, a + 1), -1, `${name}() 出現不只一次`);
  const b = mainCode.indexOf('\n  }\n', a + 1);
  assert.ok(b > a, `${name}() 沒有結束，解析可能壞了`);
  return mainCode.slice(a + 1, b + 4);
}
// 抽出主腳本裡一個頂層的 `var NAME = …;`（單行，或以兩格縮排的 `];`／`};` 結束的多行）
function extractVar(name) {
  const head = `\n  var ${name} = `;
  const a = mainCode.indexOf(head);
  assert.ok(a >= 0, `找不到 var ${name}，解析可能壞了`);
  const lineEnd = mainCode.indexOf('\n', a + 1);
  const firstLine = mainCode.slice(a + 1, lineEnd);
  if (/;\s*$/.test(firstLine)) return firstLine;
  const b = mainCode.slice(a + 1).search(/\n  [\]}];\n/);
  assert.ok(b > 0, `var ${name} 沒有結束，解析可能壞了`);
  return mainCode.slice(a + 1, a + 1 + b + 5);
}
// 在只有指定函式／變數與 env 的環境裡執行 expr，回傳結果
function run({ fns = [], vars = [], env = {} }, expr) {
  const src = [...vars.map(extractVar), ...fns.map(extractFn)].join('\n');
  const names = Object.keys(env);
  // eslint-disable-next-line no-new-func
  return new Function(...names, `${src}\nreturn (${expr});`)(...names.map((k) => env[k]));
}
const tkId = (k) => k;
const markupTag = (id) => {
  const m = markup.match(new RegExp(`<[a-z]+\\b[^>]*\\sid="${id}"[^>]*>`));
  assert.ok(m, `HTML 裡找不到 id="${id}"`);
  return m[0];
};
const attrOf = (tag, name) => {
  const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`));
  return m ? m[1] : null;
};

// 資料約定：GET /api/settings 的 settings.subtitles（伺服器端正本是 config.js）
const SAMPLE_SUBTITLES = {
  primeVideo: true,
  skipIfTargetLang: false,
  thinking: true,
  offsetMs: -1200,
  bottomPercent: 12,
  translation: { fontPercent: 110, color: '#ffcc00', bgOpacity: 40 },
  source: { fontPercent: 70, color: '#d0d0d0', bgOpacity: 55 },
};

test('影片字幕：側欄項目在「服務與功能」群組、「模型」上方；側欄項目與分頁一開始都是隱藏的', () => {
  const nav = markupTag('nav-subtitles');
  assert.equal(attrOf(nav, 'href'), '#subtitles');
  assert.equal(attrOf(nav, 'data-page'), 'subtitles');
  assert.match(nav, /\shidden[\s>]/, '側欄項目要預設隱藏，伺服器有 settings.subtitles 才顯示');
  const group = markup.match(/<div class="imt-nav-group">(?:(?!<div class="imt-nav-group">)[\s\S])*?data-i18n="nav\.groupServices"[\s\S]*?<\/div>/);
  assert.ok(group, '找不到「服務與功能」群組');
  const iSub = group[0].indexOf('id="nav-subtitles"');
  const iModels = group[0].indexOf('href="#models"');
  assert.ok(iSub >= 0 && iModels > iSub, '影片字幕要在同一群組、模型的上方');
  const page = markupTag('page-subtitles');
  assert.match(page, /\shidden[\s>]/);
  assert.equal(attrOf(page, 'data-page'), 'subtitles');
  const PAGES = run({ vars: ['PAGES'] }, 'PAGES');
  assert.deepEqual(PAGES, ['general', 'subtitles', 'models', 'env', 'server']);
});

test('影片字幕：舊伺服器（沒有 settings.subtitles）時 #subtitles 落在基本設定、其他分頁照常', () => {
  const { resolvePage, subtitlesAvailable } = run({ vars: ['PAGES'], fns: ['subtitlesAvailable', 'resolvePage'] }, '{ resolvePage, subtitlesAvailable }');
  const oldServer = { general: { targetLang: 'zh-TW' } };
  for (const s of [null, undefined, oldServer, { subtitles: null }, { subtitles: [] }, { subtitles: 'yes' }, { subtitles: true }]) {
    assert.equal(subtitlesAvailable(s), false, JSON.stringify(s));
    assert.equal(resolvePage('#subtitles', s), 'general', JSON.stringify(s));
    assert.equal(resolvePage('#models', s), 'models');
    assert.equal(resolvePage('#server', s), 'server');
  }
  const fresh = { subtitles: SAMPLE_SUBTITLES };
  assert.equal(subtitlesAvailable(fresh), true);
  assert.equal(resolvePage('#subtitles', fresh), 'subtitles');
  assert.equal(resolvePage('subtitles', fresh), 'subtitles');
  for (const h of ['', '#', '#nope', '#__proto__', '#constructor']) assert.equal(resolvePage(h, fresh), 'general', h);
  // route() 真的用這個函式、並帶入目前的設定（設定還沒載入時是 null → 落在基本設定）
  assert.match(extractFn('route'), /var page = resolvePage\(location\.hash, state\.settings\);/);
});

test('影片字幕：syncSubtitlesPage() 依伺服器有沒有字幕設定切換側欄與分頁，正在看這頁時會轉回基本設定', () => {
  function scenario(settings, page) {
    const nodes = { 'nav-subtitles': { hidden: true }, 'page-subtitles': { hidden: false } };
    const calls = { route: 0 };
    const env = { $: (id) => nodes[id], state: { settings, page }, route: () => { calls.route++; } };
    const on = run({ fns: ['subtitlesAvailable', 'syncSubtitlesPage'], env }, 'syncSubtitlesPage()');
    return { on, nodes, calls };
  }
  let r = scenario({ general: {} }, 'subtitles');
  assert.equal(r.on, false);
  assert.equal(r.nodes['nav-subtitles'].hidden, true);
  assert.equal(r.nodes['page-subtitles'].hidden, true);
  assert.equal(r.calls.route, 1);
  r = scenario({ general: {} }, 'models');
  assert.equal(r.on, false);
  assert.equal(r.calls.route, 0);
  r = scenario({ general: {}, subtitles: SAMPLE_SUBTITLES }, 'general');
  assert.equal(r.on, true);
  assert.equal(r.nodes['nav-subtitles'].hidden, false);
  assert.equal(r.calls.route, 0);
});

test('影片字幕：舊伺服器時 renderAll() 不丟例外、也不碰字幕欄位；新伺服器時會畫字幕欄位', () => {
  function renderWith(settings) {
    const nodes = { 'nav-subtitles': { hidden: true }, 'page-subtitles': { hidden: true } };
    const calls = { renderSubtitles: 0 };
    const dd = () => ({ setValue() {} });
    const env = {
      state: { settings, meta: {}, page: 'general', listeningPort: 8787 },
      gen: (s) => (s && s.general) || {}, mdl: (s) => (s && s.models) || {},
      normLang: (v) => v || 'zh-TW', applyUiLang() {}, storeLang() {}, applyTheme() {},
      ddTarget: dd(), ddUiLang: dd(), ddTheme: dd(), ddOrder: dd(), followSupported: () => false, UI_FOLLOW: 'follow',
      setSwitch() {}, swLearning: {}, swWorkTerms: {}, renderMode() {}, modelDropdowns: {}, renderModelOptions() {}, renderLiveAsr() {},
      NUMBER_FIELDS: [], syncNumber() {}, $: (id) => nodes[id], route() {},
      renderSubtitles: () => { calls.renderSubtitles++; },
    };
    run({ fns: ['subtitlesAvailable', 'syncSubtitlesPage', 'renderAll'], env }, 'renderAll()');
    return { nodes, calls };
  }
  let r = renderWith({ general: { uiLang: 'en' } });
  assert.equal(r.calls.renderSubtitles, 0);
  assert.equal(r.nodes['nav-subtitles'].hidden, true);
  r = renderWith({ general: { uiLang: 'en' }, subtitles: SAMPLE_SUBTITLES });
  assert.equal(r.calls.renderSubtitles, 1);
  assert.equal(r.nodes['nav-subtitles'].hidden, false);
});

test('影片字幕：欄位表的設定路徑、範圍與 HTML 一致，送出的部分更新照資料約定', () => {
  const fns = ['subtitlesAvailable', 'subs', 'subStyle'];
  const t = run({ fns, vars: ['SUB_SWITCHES', 'SUB_NUMBER_FIELDS', 'SUB_COLOR_FIELDS'] }, '{ SUB_SWITCHES, SUB_NUMBER_FIELDS, SUB_COLOR_FIELDS }');
  const s = { subtitles: SAMPLE_SUBTITLES };
  const old = { general: {} };

  const sw = Object.fromEntries(t.SUB_SWITCHES.map((f) => [f.id, f]));
  assert.deepEqual(Object.keys(sw).sort(), ['sw-sub-pv', 'sw-sub-skip', 'sw-sub-thinking']);
  assert.deepEqual(sw['sw-sub-pv'].patch(false), { subtitles: { primeVideo: false } });
  assert.deepEqual(sw['sw-sub-skip'].patch(true), { subtitles: { skipIfTargetLang: true } });
  assert.equal(sw['sw-sub-pv'].get(s), true);
  assert.equal(sw['sw-sub-skip'].get(s), false);

  const want = {
    'in-sub-tr-font': { min: 50, max: 200, section: 'sub-style', path: ['translation', 'fontPercent'] },
    'in-sub-tr-bg': { min: 0, max: 100, section: 'sub-style', path: ['translation', 'bgOpacity'] },
    'in-sub-src-font': { min: 50, max: 200, section: 'sub-style', path: ['source', 'fontPercent'] },
    'in-sub-src-bg': { min: 0, max: 100, section: 'sub-style', path: ['source', 'bgOpacity'] },
    'in-sub-bottom': { min: 0, max: 40, section: 'sub-style', path: ['bottomPercent'] },
    'in-sub-offset': { min: -10000, max: 10000, section: 'sub-time', path: ['offsetMs'] },
  };
  assert.deepEqual(t.SUB_NUMBER_FIELDS.map((f) => f.id).sort(), Object.keys(want).sort());
  const nest = (p, v) => p.reduceRight((acc, k) => ({ [k]: acc }), v);
  for (const f of t.SUB_NUMBER_FIELDS) {
    const w = want[f.id];
    assert.equal(f.min, w.min, f.id);
    assert.equal(f.max, w.max, f.id);
    assert.equal(f.section, w.section, f.id);
    assert.ok(markup.includes(`id="st-${f.section}"`), `${f.id} 的狀態區塊 st-${f.section} 不存在`);
    assert.deepEqual(f.patch(7), { subtitles: nest(w.path, 7) }, f.id);
    assert.equal(f.get(s), w.path.reduce((o, k) => o[k], SAMPLE_SUBTITLES), f.id);
    assert.equal(f.get(old), undefined, `${f.id} 在舊伺服器設定上要回 undefined、不丟例外`);
    assert.ok(f.def >= f.min && f.def <= f.max, `${f.id} 的預設值超出範圍`);
    const tag = markupTag(f.id);
    assert.equal(attrOf(tag, 'type'), 'number', f.id);
    assert.equal(Number(attrOf(tag, 'min')), f.min, `${f.id} 的 min`);
    assert.equal(Number(attrOf(tag, 'max')), f.max, `${f.id} 的 max`);
    assert.ok(attrOf(tag, 'aria-labelledby'), `${f.id} 沒有 aria-labelledby`);
  }

  const col = Object.fromEntries(t.SUB_COLOR_FIELDS.map((f) => [f.id, f]));
  assert.deepEqual(Object.keys(col).sort(), ['in-sub-src-color', 'in-sub-tr-color']);
  assert.deepEqual(col['in-sub-tr-color'].patch('#ffcc00'), { subtitles: { translation: { color: '#ffcc00' } } });
  assert.deepEqual(col['in-sub-src-color'].patch('#123456'), { subtitles: { source: { color: '#123456' } } });
  assert.equal(col['in-sub-tr-color'].get(s), '#ffcc00');
  assert.equal(col['in-sub-src-color'].get(old), undefined);
  for (const f of t.SUB_COLOR_FIELDS) {
    const tag = markupTag(f.id);
    assert.equal(attrOf(tag, 'type'), 'color', f.id);
    assert.ok(attrOf(tag, 'aria-labelledby'), `${f.id} 沒有 aria-labelledby`);
    markupTag(f.textId);
  }
  for (const f of t.SUB_SWITCHES) {
    const tag = markupTag(f.id);
    assert.equal(attrOf(tag, 'role'), 'switch', f.id);
    assert.ok(attrOf(tag, 'aria-labelledby'), `${f.id} 沒有 aria-labelledby`);
  }
});

test('影片字幕：數字欄位存到自己的區塊、時間軸偏移可以是負數；超出範圍顯示紅字並還原（連線設定的欄位照舊）', () => {
  function bind(f, settings, typed) {
    const handlers = {};
    const input = { value: '', dataset: {}, addEventListener(ev, fn) { handlers[ev] = fn; } };
    const calls = { save: [], status: [], preview: 0 };
    const env = {
      $: () => input, state: { settings },
      setStatus: (section, kind) => calls.status.push([section, kind]),
      msg: (k) => k, save: (section, patch) => calls.save.push([section, patch]),
      renderPreview: () => { calls.preview++; },
    };
    run({ fns: ['bindNumber'], env }, 'bindNumber')(f);
    input.value = typed;
    handlers.change();
    return { input, calls, handlers };
  }
  const offset = { id: 'in-sub-offset', section: 'sub-time', min: -10000, max: 10000, get: (s) => s.subtitles.offsetMs, patch: (n) => ({ subtitles: { offsetMs: n } }) };
  const s = { subtitles: { offsetMs: 0 } };
  let r = bind(offset, s, '-200');
  assert.deepEqual(r.calls.save, [['sub-time', { subtitles: { offsetMs: -200 } }]]);
  assert.deepEqual(r.calls.status, []);
  r = bind(offset, s, '20000');
  assert.deepEqual(r.calls.save, []);
  assert.deepEqual(r.calls.status, [['sub-time', 'error']]);
  assert.equal(r.input.value, '0', '超出範圍要還原成伺服器值');
  r = bind(offset, s, '1.5');
  assert.deepEqual(r.calls.status, [['sub-time', 'error']]);

  const font = { id: 'in-sub-tr-font', section: 'sub-style', min: 50, max: 200, preview: true, get: () => 100, patch: (n) => ({ subtitles: { translation: { fontPercent: n } } }) };
  r = bind(font, {}, '120');
  assert.deepEqual(r.calls.save, [['sub-style', { subtitles: { translation: { fontPercent: 120 } } }]]);
  assert.equal(r.calls.preview, 1, '預覽欄位存檔後重畫預覽');
  assert.equal(typeof r.handlers.input, 'function', '預覽欄位輸入中就更新預覽');

  // 既有的連線設定欄位：沒寫 section → 仍歸 conn；負數一樣被拒、提示在 conn
  const port = { id: 'in-port', min: 1024, max: 65535, get: () => 8787, patch: (n) => ({ port: n }) };
  r = bind(port, {}, '-5');
  assert.deepEqual(r.calls.save, []);
  assert.deepEqual(r.calls.status, [['conn', 'error']]);
  assert.equal(r.input.value, '8787');
  assert.equal(r.handlers.input, undefined, '連線設定的欄位不掛預覽');
  r = bind(port, {}, '9000');
  assert.deepEqual(r.calls.save, [['conn', { port: 9000 }]]);
});

test('色碼正規化：一律回小寫 #rrggbb，其他格式回 null', () => {
  const normColor = run({ fns: ['normColor'] }, 'normColor');
  assert.equal(normColor('#ffffff'), '#ffffff');
  assert.equal(normColor('#FFCC00'), '#ffcc00');
  assert.equal(normColor('#A1b2C3'), '#a1b2c3');
  assert.equal(normColor('#abc'), '#aabbcc');
  for (const bad of ['ffffff', '#ffff', '#fffffff', '#gggggg', 'red', '', ' #ffffff', '#ffffff ', 'rgb(0,0,0)', '#ff ff ff', '##ffffff', null, undefined, 0xffffff, ['#ffffff']]) {
    assert.equal(normColor(bad), null, JSON.stringify(bad));
  }
});

test('腳本版本：只收 x.y.z 且不超過 20 字元；不合法的當成沒有', () => {
  const validScriptVersion = run({ fns: ['validScriptVersion'] }, 'validScriptVersion');
  for (const ok of ['0.3.0', '1.2.3', '10.20.30', '1234567.1234567.123']) assert.equal(validScriptVersion(ok), ok, ok);
  assert.equal('1234567.1234567.123'.length, 19);
  for (const bad of ['', '0.3', '1.2.3.4', 'v1.2.3', '1.2.3-beta', ' 1.2.3', '1.2.3 ', '1.2.3\n', '1..3', 'a.b.c',
    '<b>1.2.3</b>', '12345678.12345678.1234', '1.2.3' + 'x'.repeat(20), null, undefined, 1.2, {}, ['1.2.3']]) {
    assert.equal(validScriptVersion(bad), null, JSON.stringify(bad));
  }
  assert.equal(validScriptVersion('1234567.1234567.1234'), '1234567.1234567.1234', '剛好 20 字元可以');
  assert.equal(validScriptVersion('1234567.1234567.12345'), null, '21 字元不行');
});

test('瀏覽器腳本列：依已安裝版本與伺服器上的版本決定文字與是否給安裝連結', () => {
  const scriptStatus = run({ fns: ['validScriptVersion', 'compareVersions', 'scriptStatus'], env: { tk: tkId } }, 'scriptStatus');
  const pick = (r) => [r.key, r.vars, r.canInstall];
  assert.deepEqual(pick(scriptStatus('0.3.0', '0.3.0')), ['us.installed', { v: '0.3.0' }, true]);
  assert.deepEqual(pick(scriptStatus(null, '0.3.0')), ['us.notDetected', null, true]);
  assert.deepEqual(pick(scriptStatus('<img src=x>', '0.3.0')), ['us.notDetected', null, true], '不像版本號的屬性值當成未偵測到');
  assert.deepEqual(pick(scriptStatus('9'.repeat(21), '0.3.0')), ['us.notDetected', null, true]);
  assert.deepEqual(pick(scriptStatus('0.2.0', '0.3.0')), ['us.update', { latest: '0.3.0', current: '0.2.0' }, true]);
  assert.deepEqual(pick(scriptStatus('0.7.9', '0.7.10')), ['us.update', { latest: '0.7.10', current: '0.7.9' }, true], '版本要依數字比，不是字串');
  assert.deepEqual(pick(scriptStatus('0.4.0', '0.3.0')), ['us.newer', { latest: '0.3.0', current: '0.4.0' }, true]);
  // 伺服器沒提供腳本檔（舊伺服器沒有這欄、或為 null／不合法）→ 不給安裝連結
  for (const served of [undefined, null, '', 'latest', 3]) {
    assert.deepEqual(pick(scriptStatus(null, served)), ['us.noServe', null, false], String(served));
    assert.deepEqual(pick(scriptStatus('0.3.0', served)), ['us.noServeInstalled', { v: '0.3.0' }, false], String(served));
  }
  for (const k of ['us.installed', 'us.notDetected', 'us.update', 'us.newer', 'us.noServe', 'us.noServeInstalled']) assert.ok(KEYS.includes(k), k);
});

test('瀏覽器腳本列：安裝連結是相對路徑、新分頁開啟；用 MutationObserver 盯 <html data-imt-userscript>', () => {
  const a = markupTag('us-install');
  assert.ok(a.startsWith('<a '), '安裝連結要是 <a>');
  assert.equal(attrOf(a, 'href'), '/userscript/translate.user.js');
  assert.equal(attrOf(a, 'target'), '_blank');
  assert.ok((attrOf(a, 'rel') || '').split(/\s+/).includes('noopener'));
  assert.match(mainCode, /new MutationObserver\(renderUserscript\)\.observe\(document\.documentElement,\s*\{\s*attributes:\s*true,\s*attributeFilter:\s*\['data-imt-userscript', 'data-imt-shell'\]\s*\}\)/);
  // 切換介面語言時要重畫這一列
  assert.match(extractFn('applyUiLang'), /renderUserscript\(\);/);
  // 版本字串只用 textContent 顯示
  assert.match(extractFn('renderUserscript'), /\$\('us-state'\)\.textContent = t\(st\.key, st\.vars\);/);
});

// ---------------------------------------------------------------------------
// 裝完腳本回來自動重新載入（bindInstallReturn() 配假的 document／window／sessionStorage 執行）
// ---------------------------------------------------------------------------

function fakeSessionStorage({ broken = false } = {}) {
  const mem = {};
  if (broken) {
    const deny = () => { throw new Error('denied'); };
    return { mem, getItem: deny, setItem: deny, removeItem: deny };
  }
  return { mem, getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
}

// 一次頁面載入：像頁面腳本一樣執行 bindInstallReturn()。storage／clock／attr 傳同一份物件就是「同一個分頁重新載入」
function installReturnPage({
  storage = fakeSessionStorage(), clock = { now: 1000 }, attr = { v: '0.15.49' },
  savesPending = 0, editing = null, glossary = null, inputs = [], ceq = '', ceOffset = 0,
} = {}) {
  const docL = {};
  const winL = {};
  const add = (store) => (type, fn) => { (store[type] = store[type] || []).push(fn); };
  const nodes = {};
  const $ = (id) => (nodes[id] = nodes[id] || { hidden: true, value: '', dataset: {} });
  if (glossary) nodes['m-plamo-gl-text'] = { value: glossary.value, dataset: glossary.synced === undefined ? {} : { synced: glossary.synced } };
  $('ce-q').value = ceq;
  const root = { getAttribute: (n) => (n === 'data-imt-userscript' ? attr.v : null) };
  const document = { hidden: false, documentElement: root, addEventListener: add(docL), querySelectorAll: () => inputs };
  const window = { addEventListener: add(winL) };
  const calls = { reload: 0, render: 0 };
  const ce = { editing, offset: ceOffset };
  const env = {
    document, window, $, savesPending, ce, CE_PAGE: 50, sessionStorage: storage, Date: { now: () => clock.now },
    location: { reload() { calls.reload++; } },
    renderUserscript() { calls.render++; },
  };
  run({
    vars: ['USERSCRIPT_PATH', 'INSTALL_WAIT_KEY', 'INSTALL_WAIT_MS', 'INSTALL_WAIT_MAX_RELOADS', 'INSTALL_HINT_IDS'],
    fns: ['validScriptVersion', 'isInstallClick', 'parseInstallWait', 'hasUnsavedEdits', 'bindInstallReturn'],
    env,
  }, 'bindInstallReturn()');
  const fire = (store, type, ev) => (store[type] || []).forEach((fn) => fn(ev));
  const target = (href) => ({ closest: (sel) => (sel === 'a' ? { getAttribute: (n) => (n === 'href' ? href : null) } : null) });
  return {
    calls, nodes, docL, winL, ce, storage,
    click(href = '/userscript/translate.user.js', { type = 'click', button = 0, altKey = false, ctrlKey = false } = {}) {
      fire(docL, type, { type, button, altKey, ctrlKey, target: target(href) });
    },
    hide() { document.hidden = true; fire(docL, 'visibilitychange', {}); },
    show() { document.hidden = false; fire(docL, 'visibilitychange', {}); },
    away() { this.hide(); this.show(); },
    blur() { fire(winL, 'blur', { target: window }); },
    focus() { fire(winL, 'focus', { target: window }); },
  };
}
const WAIT_MIN = 60 * 1000;

test('裝完腳本回來：按了安裝連結 → 變看不見 → 回來看得見，重新載入一次；一按當下與離開時都不載入', () => {
  const p = installReturnPage();
  p.click();
  assert.equal(p.calls.reload, 0, '一按當下不載入');
  p.hide();
  assert.equal(p.calls.reload, 0, '離開時不載入');
  p.show();
  assert.equal(p.calls.reload, 1, '回來看得見就重新載入');
  assert.equal(p.calls.render, 0);
  // 只聽 document 的 click／auxclick 與 visibilitychange，不聽視窗的 blur／focus
  assert.deepEqual(Object.keys(p.docL).sort(), ['auxclick', 'click', 'visibilitychange']);
  assert.deepEqual(Object.keys(p.winL), []);
});

test('裝完腳本回來：版本沒變（先回來看一眼、還沒裝）→ 新的一頁仍在等，再離開回來照樣重載；裝好（版本變了）就清掉、不再重載', () => {
  const tab = { storage: fakeSessionStorage(), clock: { now: 1000 }, attr: { v: '0.15.49' } };
  let p = installReturnPage(tab);
  p.click();
  p.away();
  assert.equal(p.calls.reload, 1, '第一次回來');
  p = installReturnPage(tab); // 重新載入後的新頁面，版本還是 0.15.49
  assert.equal(p.calls.reload, 0, '載入當下不重載');
  p.show();
  assert.equal(p.calls.reload, 0, '沒離開過不算');
  p.away();
  assert.equal(p.calls.reload, 1, '還在等：離開再回來照樣重載');
  tab.attr.v = '0.15.50'; // 這次在 Tampermonkey 裝好了
  p = installReturnPage(tab);
  p.away();
  assert.equal(p.calls.reload, 0, '版本變了：目的達成，不再重載');
  assert.deepEqual(tab.storage.mem, {}, '紀錄清掉');
  p.away();
  assert.equal(p.calls.reload, 0);
});

test('裝完腳本回來：從沒裝過（屬性不存在，記成空字串）到裝好也算版本變了', () => {
  const tab = { storage: fakeSessionStorage(), clock: { now: 1000 }, attr: { v: null } };
  let p = installReturnPage(tab);
  p.click();
  p.away();
  assert.equal(p.calls.reload, 1);
  p = installReturnPage(tab);
  p.away();
  assert.equal(p.calls.reload, 1, '還沒裝：再等');
  tab.attr.v = '0.15.50';
  p = installReturnPage(tab);
  p.away();
  assert.equal(p.calls.reload, 0);
  assert.deepEqual(tab.storage.mem, {});
});

test('裝完腳本回來：同一次按下最多自動重載 3 次（版本一直沒變也不會無限重載）', () => {
  const tab = { storage: fakeSessionStorage(), clock: { now: 1000 }, attr: { v: '0.15.49' } };
  let p = installReturnPage(tab);
  p.click();
  let total = 0;
  for (let i = 0; i < 5; i++) {
    p.away();
    total += p.calls.reload;
    p = installReturnPage(tab);
  }
  assert.equal(total, 3);
  assert.deepEqual(tab.storage.mem, {}, '到上限就清掉');
  assert.equal(run({ vars: ['INSTALL_WAIT_MAX_RELOADS'] }, 'INSTALL_WAIT_MAX_RELOADS'), 3);
});

test('裝完腳本回來：按下後超過 10 分鐘就不再重載（同一頁或重新載入後都一樣）', () => {
  assert.equal(run({ vars: ['INSTALL_WAIT_MS'] }, 'INSTALL_WAIT_MS'), 10 * WAIT_MIN);
  // 同一頁：按了之後隔很久才離開再回來
  let tab = { storage: fakeSessionStorage(), clock: { now: 1000 }, attr: { v: '0.15.49' } };
  let p = installReturnPage(tab);
  p.click();
  tab.clock.now += 10 * WAIT_MIN + 1;
  p.away();
  assert.equal(p.calls.reload, 0, '過期');
  assert.deepEqual(tab.storage.mem, {});
  // 重新載入後的新頁面：載入時就清掉過期的紀錄
  tab = { storage: fakeSessionStorage(), clock: { now: 1000 }, attr: { v: '0.15.49' } };
  p = installReturnPage(tab);
  p.click();
  p.away();
  assert.equal(p.calls.reload, 1);
  tab.clock.now += 10 * WAIT_MIN; // 剛好 10 分鐘還算
  p = installReturnPage(tab);
  p.away();
  assert.equal(p.calls.reload, 1, '10 分鐘內仍在等');
  tab.clock.now += 1;
  p = installReturnPage(tab);
  assert.deepEqual(tab.storage.mem, {}, '載入時就清掉過期的紀錄');
  p.away();
  assert.equal(p.calls.reload, 0);
});

test('裝完腳本回來：sessionStorage 不能用（丟例外）→ 退回一次性：這一頁回來重載一次，重新載入後不再等，也不報錯', () => {
  const tab = { storage: fakeSessionStorage({ broken: true }), clock: { now: 1000 }, attr: { v: '0.15.49' } };
  let p = installReturnPage(tab);
  p.click();
  p.away();
  assert.equal(p.calls.reload, 1);
  p = installReturnPage(tab);
  p.away();
  assert.equal(p.calls.reload, 0);
});

test('裝完腳本回來：沒按安裝連結就不重新載入；別的連結、右鍵、Alt＋點（下載、不開分頁）都不算', () => {
  let p = installReturnPage();
  p.away(); p.blur(); p.focus();
  assert.equal(p.calls.reload, 0, '沒按過');
  p = installReturnPage();
  p.click('#models');
  p.click('/userscript/translate.user.js', { type: 'auxclick', button: 2 });
  p.click('/userscript/translate.user.js', { altKey: true });
  p.away();
  assert.equal(p.calls.reload, 0);
  assert.deepEqual(p.storage.mem, {}, '沒有開始等');
});

test('裝完腳本回來：只認變成看不見再看得見；視窗失焦再聚焦不算離開（Ctrl＋點、中鍵開背景分頁時不會太早重載）', () => {
  let p = installReturnPage();
  p.click('/userscript/translate.user.js', { ctrlKey: true });
  p.blur();
  p.focus();
  p.show();
  assert.equal(p.calls.reload, 0, 'Ctrl＋點：點網址列、Alt+Tab 之類的失焦再聚焦不算');
  p.away();
  assert.equal(p.calls.reload, 1, '真的切到安裝分頁再回來才重載');
  p = installReturnPage();
  p.click('/userscript/translate.user.js', { type: 'auxclick', button: 1 });
  p.blur();
  p.focus();
  assert.equal(p.calls.reload, 0, '中鍵開背景分頁：失焦／聚焦不算');
  p.away();
  assert.equal(p.calls.reload, 1);
});

test('裝完腳本回來：有還沒存的內容時不重載，在每個分頁都看得到的全域提示與兩個安裝按鈕旁顯示提示', () => {
  const num = (value, synced) => ({ type: 'number', value, dataset: synced === undefined ? {} : { synced } });
  const text = (value) => ({ type: 'text', value, dataset: {} });
  const cases = [
    ['存檔還在送', { savesPending: 1 }],
    ['快取編輯器開著', { editing: { key: 'k', draft: 'x', busy: false } }],
    ['快取搜尋框有字', { ceq: 'ハチワレ' }],
    ['快取載入過第二頁', { ceOffset: 100 }],
    ['詞彙表改了還沒存', { glossary: { value: 'a=b', synced: '' } }],
    ['網站輸入框打了字', { inputs: [text(' example.com ')] }],
    ['數字欄位還沒送出', { inputs: [num('12', '10')] }],
    ['顏色欄位還沒送出', { inputs: [{ type: 'color', value: '#ffffff', dataset: { synced: '#ffcc00' } }] }],
  ];
  for (const [label, opt] of cases) {
    const p = installReturnPage(opt);
    p.click();
    p.away();
    assert.equal(p.calls.reload, 0, `${label}：不重新載入`);
    assert.equal(p.calls.render, 1, `${label}：照屬性重畫一次`);
    for (const id of ['us-reload-banner', 'gs-us-reload', 'us-reload']) assert.equal(p.nodes[id].hidden, false, `${label}：${id} 顯示提示`);
  }
  // 對照組：這些不算沒存
  const clean = installReturnPage({
    glossary: { value: '', synced: undefined }, ceq: '  ', ceOffset: 50,
    inputs: [text('   '), num('10', '10'), num('', undefined), { type: 'color', value: '#000000', dataset: {} }],
  });
  clean.click();
  clean.away();
  assert.equal(clean.calls.reload, 1, '空白的輸入框、只載入第一頁、和同步值相同或從沒同步過的欄位不擋重載');
});

test('裝完腳本回來：被未存內容擋下的那次不清掉「還在等」、不算重載次數；存好後再離開回來就重載', () => {
  const tab = { storage: fakeSessionStorage(), clock: { now: 1000 }, attr: { v: '0.15.49' } };
  const site = { type: 'text', value: 'example.com', dataset: {} };
  const p = installReturnPage({ ...tab, inputs: [site] });
  p.click();
  p.away();
  p.away();
  assert.equal(p.calls.reload, 0);
  assert.equal(p.nodes['us-reload-banner'].hidden, false);
  site.value = ''; // 按了加入（或清掉）
  p.away();
  assert.equal(p.calls.reload, 1, '存好後離開再回來 → 重載');
  const rec = JSON.parse(tab.storage.mem[run({ vars: ['INSTALL_WAIT_KEY'] }, 'INSTALL_WAIT_KEY')]);
  assert.equal(rec.reloads, 1, '擋下的兩次不算進重載次數');
  assert.equal(rec.from, '0.15.49');
});

test('裝完腳本回來：hasUnsavedEdits() 的選擇器對得上頁面上真的欄位', () => {
  const src = extractFn('hasUnsavedEdits');
  const m = src.match(/querySelectorAll\('([^']+)'\)/);
  assert.ok(m, '找不到 hasUnsavedEdits() 的選擇器');
  const parts = m[1].split(',').map((s) => s.trim());
  const matches = (tag, sel) => {
    const p = sel.match(/^([a-z]+)((?:\.[\w-]+)*)((?:\[[\w-]+="[^"]*"\])*)$/);
    assert.ok(p, `看不懂的選擇器：${sel}`);
    if (!new RegExp(`^<${p[1]}\\b`).test(tag)) return false;
    const cls = (attrOf(tag, 'class') || '').split(/\s+/);
    if (!p[2].split('.').filter(Boolean).every((c) => cls.includes(c))) return false;
    return [...p[3].matchAll(/\[([\w-]+)="([^"]*)"\]/g)].every((a) => attrOf(tag, a[1]) === a[2]);
  };
  const inputs = [...markup.matchAll(/<input\b[^>]*>/g)].map((x) => x[0]);
  const covered = (tag) => parts.some((s) => matches(tag, s));
  const hasClass = (tag, c) => (attrOf(tag, 'class') || '').split(/\s+/).includes(c);
  // 6 個網站清單輸入框：type="text" 且有 imt-input，選擇器選得到；type="text" 的也只有它們（hasUnsavedEdits 對 text 只看有沒有打字）
  const site = inputs.filter((tag) => /(^|-)site-input$/.test(attrOf(tag, 'id') || ''));
  assert.equal(site.length, 6);
  for (const tag of site) {
    assert.equal(attrOf(tag, 'type'), 'text', tag);
    assert.ok(hasClass(tag, 'imt-input'), tag);
    assert.ok(covered(tag), `選擇器選不到 ${tag}`);
  }
  assert.deepEqual(inputs.filter((tag) => attrOf(tag, 'type') === 'text'), site);
  // 數字欄位：每個 imt-num 都是 type="number"，都選得到
  const nums = inputs.filter((tag) => hasClass(tag, 'imt-num'));
  assert.ok(nums.length >= 20, '數字欄位數量異常少');
  for (const tag of nums) { assert.equal(attrOf(tag, 'type'), 'number', tag); assert.ok(covered(tag), tag); }
  assert.deepEqual(inputs.filter((tag) => attrOf(tag, 'type') === 'number'), nums, 'type="number" 的都要有 imt-num');
  // 顏色欄位：兩個，type="color"，都選得到
  const colors = inputs.filter((tag) => hasClass(tag, 'imt-color'));
  assert.equal(colors.length, 2);
  for (const tag of colors) { assert.equal(attrOf(tag, 'type'), 'color', tag); assert.ok(covered(tag), tag); }
  // 選擇器沒選到的是 API 金鑰欄與快取搜尋框，另外用 $('in-credit-key')、$('ce-q') 檢查
  assert.deepEqual(inputs.filter((tag) => !covered(tag)).map((tag) => attrOf(tag, 'id')), ['in-credit-key', 'ce-q']);
  assert.match(src, /\$\('in-credit-key'\)/);
  assert.equal(attrOf(markupTag('ce-q'), 'type'), 'search');
  assert.match(src, /\$\('ce-q'\)/);
  // 頁面上固定的文字框只有詞彙表（快取編輯器的文字框是動態產生的，由 ce.editing 判斷）
  assert.deepEqual([...markup.matchAll(/<textarea\b[^>]*>/g)].map((x) => attrOf(x[0], 'id')), ['m-plamo-gl-text']);
  assert.match(src, /\$\('m-plamo-gl-text'\)/);
  assert.match(src, /ce\.editing/);
});

test('裝完腳本回來：安裝按鈕與提示的標記；提示是 role="status" aria-live="polite"；全域提示在每個分頁之外；頁面腳本執行時就綁好', () => {
  const scriptPath = run({ vars: ['USERSCRIPT_PATH'] }, 'USERSCRIPT_PATH');
  for (const id of ['gs-us-install', 'us-install']) assert.equal(attrOf(markupTag(id), 'href'), scriptPath, `${id} 指向 USERSCRIPT_PATH`);
  const hintIds = run({ vars: ['INSTALL_HINT_IDS'] }, 'INSTALL_HINT_IDS');
  assert.deepEqual([...hintIds].sort(), ['gs-us-reload', 'us-reload', 'us-reload-banner']);
  for (const id of hintIds) {
    const tag = markupTag(id);
    assert.match(tag, /\shidden[\s>]/, `${id} 一開始隱藏`);
    assert.equal(attrOf(tag, 'role'), 'status', id);
    assert.equal(attrOf(tag, 'aria-live'), 'polite', id);
  }
  for (const id of ['gs-us-reload', 'us-reload']) assert.equal(attrOf(markupTag(id), 'data-i18n'), 'us.reloadHint');
  // 全域提示緊接在上方橘色提示之後、第一個分頁之前（不在任何分頁裡），文字同一個鍵
  const iOut = markup.indexOf('id="us-outdated"');
  const iBanner = markup.indexOf('id="us-reload-banner"');
  const iFirstPage = markup.indexOf('class="imt-page"');
  assert.ok(iOut > 0 && iBanner > iOut && iBanner < iFirstPage, '全域提示在 #us-outdated 之後、分頁之前');
  assert.match(markup.slice(iBanner, markup.indexOf('</div>', iBanner)), /data-i18n="us\.reloadHint"/);
  for (const lang of LANGS) assert.ok(typeof I18N[lang]['us.reloadHint'] === 'string' && I18N[lang]['us.reloadHint'].trim(), `${lang} 缺 us.reloadHint`);
  assert.match(extractFn('bindInstallReturn'), /location\.reload\(\);/, '照原網址（含 #分頁）重載');
  assert.doesNotMatch(extractFn('bindInstallReturn'), /localStorage|GM_|addEventListener\('(blur|focus)'/);
  assert.match(mainCode, /\n  bindInstallReturn\(\);\n/);
});

test('裝完腳本回來：說明改成回到這一頁會自己更新，並留著「沒有更新就重新整理」的退路', () => {
  const auto = { 'zh-TW': /回到這一頁，畫面會自己更新/, en: /come back to this page and it updates by itself|come back to this page: it updates by itself/, ja: /このページに戻ると、?表示が自動で更新され/ };
  const fallback = { 'zh-TW': /沒有更新的話，請重新整理這一頁/, en: /[Ii]f it doesn't, reload this page/, ja: /更新されない場合は、このページを再読み込みしてください/ };
  for (const lang of LANGS) {
    for (const k of ['us.notDetected', 'gs.s3Desc']) {
      assert.match(I18N[lang][k], auto[lang], `${lang} ${k}`);
      assert.match(I18N[lang][k], fallback[lang], `${lang} ${k}`);
      assert.ok(I18N[lang][k].search(auto[lang]) < I18N[lang][k].search(fallback[lang]), `${lang} ${k}：退路接在後面`);
    }
  }
});

test('字幕預覽：示範句涵蓋每個目標語言、三種介面語言的值相同；原文行標 lang="ja" 並用日文字體在前的字體', () => {
  const fallback = run({ vars: ['TARGET_LANG_FALLBACK'] }, 'TARGET_LANG_FALLBACK');
  const tags = run({ vars: ['PREVIEW_LANG_TAG'] }, 'PREVIEW_LANG_TAG');
  const sampleCodes = KEYS.filter((k) => k.startsWith('sample.')).map((k) => k.slice('sample.'.length)).sort();
  assert.deepEqual(sampleCodes, [...fallback].sort());
  assert.deepEqual(Object.keys(tags).sort(), [...fallback].sort());
  for (const k of [...KEYS.filter((x) => x.startsWith('sample.')), 'sub.previewSource']) {
    for (const lang of LANGS) assert.equal(I18N[lang][k], I18N['zh-TW'][k], `${lang} ${k} 要與 zh-TW 相同（示範句不隨介面語言變）`);
  }
  assert.equal(attrOf(markupTag('sub-pv-src'), 'lang'), 'ja');
  assert.equal(tags.ja, 'ja', '目標語言是日文時，譯文行也要套到日文字體規則');
  const css = styles.join('\n');
  const rule = css.match(/\.imt-pv-line\[lang=(['"]?)ja\1\]\s*\{([^}]*)\}/);
  assert.ok(rule, '找不到 .imt-pv-line[lang="ja"] 的規則');
  const font = rule[2].match(/font-family\s*:\s*([^;]+)/);
  assert.ok(font, '.imt-pv-line[lang="ja"] 沒有設定 font-family');
  assertJapaneseFirst(font[1]);
  // 其他語言的規則都要有，且每個 lang 標籤都有對應規則（英文用預設）
  for (const tag of Object.values(tags).filter((x) => x !== 'en')) {
    assert.match(css, new RegExp(`\\.imt-pv-line\\[lang="${tag}"\\]\\s*\\{[^}]*font-family`), `缺 ${tag} 的字體規則`);
  }
});

test('既有文字：不再寫「等字幕功能上線／公開後才生效」；學習模式仍標示尚未生效', () => {
  const stale = { 'zh-TW': /上線後才生效/, en: /once subtitles ship/, ja: /公開後に有効/ };
  for (const lang of LANGS) {
    for (const [k, v] of Object.entries(I18N[lang])) assert.doesNotMatch(v, stale[lang], `${lang} ${k}`);
  }
  assert.match(I18N['zh-TW']['reading.learningDesc'], /尚未生效/);
  assert.match(I18N.en['reading.learningDesc'], /not active yet/);
  assert.match(I18N.ja['reading.learningDesc'], /まだ機能しません/);
});

// ---------------------------------------------------------------------------
// 第三階段：網頁翻譯、懸浮球、同時翻譯多段（ticketMode）、存檔事件
// 欄位的範圍與型別以 config.js 為正本：欄位表送出的部分更新要真的過得了伺服器的驗證。
// ---------------------------------------------------------------------------

const config = require('../config');

// 把一份部分更新套到完整預設設定上，回傳伺服器端驗證的結果（sanitizePatch → deepMerge → validateSettings）
function serverAccepts(patch) {
  const { errors: e1, patch: clean } = config.sanitizePatch(patch);
  if (e1.length) return false;
  const full = config.deepMerge({ ...config.defaultConfig(), token: 'x'.repeat(32) }, clean);
  return config.validateSettings(full).errors.length === 0;
}
// 物件的葉節點路徑（陣列當成葉）
function leafPaths(obj, prefix) {
  return Object.entries(obj).flatMap(([k, v]) => {
    const p = `${prefix}.${k}`;
    return v && typeof v === 'object' && !Array.isArray(v) ? leafPaths(v, p) : [p];
  });
}
const SAMPLE_WEBPAGE = { scope: 'main-and-sidebar', continuous: false, autoTranslate: true, minChars: 5, immediateChars: 3000, translateToBottom: true, thinking: true };
const SAMPLE_BALL = { enabled: false, side: 'left', opacity: 40, hiddenSites: ['x.com'] };
const NEW_TABLES = ['WEB_SWITCHES', 'WEB_NUMBER_FIELDS', 'BALL_SWITCHES', 'BALL_NUMBER_FIELDS', 'TICKET_SWITCH', 'SCOPE_OPTIONS', 'SIDE_OPTIONS'];
const NEW_FNS = ['webpageAvailable', 'floatingBallAvailable', 'ticketModeAvailable', 'wp', 'ball', 'wpThinkingAvailable', 'markThinkingNA', 'mdl'];
const newTables = () => run({ fns: NEW_FNS, vars: NEW_TABLES, env: { tk: tkId } }, `{ ${NEW_TABLES.join(', ')} }`);
// load() 是 async function，extractFn() 認不得；另外切出它的原始碼
function loadSrc() {
  const a = mainCode.indexOf('\n  async function load(');
  assert.ok(a >= 0, '找不到 load()，解析可能壞了');
  const b = mainCode.indexOf('\n  }\n', a + 1);
  assert.ok(b > a, 'load() 沒有結束，解析可能壞了');
  return mainCode.slice(a + 1, b + 4);
}

test('懸浮球：側欄項目在「基礎功能」群組、基本設定下方；側欄項目與分頁一開始都是隱藏的；PAGES 不變、ALL_PAGES 多了 floating-ball', () => {
  const nav = markupTag('nav-floating-ball');
  assert.equal(attrOf(nav, 'href'), '#floating-ball');
  assert.equal(attrOf(nav, 'data-page'), 'floating-ball');
  assert.match(nav, /\shidden[\s>]/, '側欄項目要預設隱藏，伺服器有 settings.floatingBall 才顯示');
  const group = markup.match(/<div class="imt-nav-group">(?:(?!<div class="imt-nav-group">)[\s\S])*?data-i18n="nav\.groupBasic"[\s\S]*?<\/div>/);
  assert.ok(group, '找不到「基礎功能」群組');
  const iGeneral = group[0].indexOf('href="#general"');
  const iBall = group[0].indexOf('id="nav-floating-ball"');
  assert.ok(iGeneral >= 0 && iBall > iGeneral, '懸浮球要在基礎功能群組、基本設定的下方');
  const page = markupTag('page-floating-ball');
  assert.match(page, /\shidden[\s>]/);
  assert.equal(attrOf(page, 'data-page'), 'floating-ball');
  const ALL_PAGES = run({ vars: ['PAGES', 'ALL_PAGES'] }, 'ALL_PAGES');
  assert.deepEqual([...ALL_PAGES].sort(), ['env', 'floating-ball', 'general', 'image', 'input', 'live', 'models', 'selection', 'server', 'start', 'subtitles', 'write']);
  // route() 與 load() 藏／顯分頁時要涵蓋懸浮球分頁
  assert.match(extractFn('route'), /ALL_PAGES\.forEach\(function \(p\) \{ \$\('page-' \+ p\)\.hidden = p !== page; \}\);/);
  assert.match(loadSrc(), /ALL_PAGES\.forEach\(function \(p\) \{ \$\('page-' \+ p\)\.hidden = true; \}\);/);
  assert.doesNotMatch(mainCode, /\bPAGES\.forEach/, '藏／顯分頁一律用 ALL_PAGES');
});

test('懸浮球：舊伺服器（沒有 settings.floatingBall）時 #floating-ball 落在基本設定；新伺服器時可以進入', () => {
  const { resolvePage, floatingBallAvailable, webpageAvailable, ticketModeAvailable } = run(
    { vars: ['PAGES'], fns: ['subtitlesAvailable', ...NEW_FNS, 'resolvePage'] },
    '{ resolvePage, floatingBallAvailable, webpageAvailable, ticketModeAvailable }',
  );
  for (const s of [null, undefined, { general: {} }, { floatingBall: null }, { floatingBall: [] }, { floatingBall: 'yes' }]) {
    assert.equal(floatingBallAvailable(s), false, JSON.stringify(s));
    assert.equal(resolvePage('#floating-ball', s), 'general', JSON.stringify(s));
  }
  for (const s of [null, { general: {} }, { webpage: null }, { webpage: [] }, { webpage: 1 }]) assert.equal(webpageAvailable(s), false, JSON.stringify(s));
  for (const s of [null, {}, { ticketMode: 'true' }, { ticketMode: 1 }]) assert.equal(ticketModeAvailable(s), false, JSON.stringify(s));
  const fresh = { floatingBall: SAMPLE_BALL, webpage: SAMPLE_WEBPAGE, ticketMode: false };
  assert.equal(floatingBallAvailable(fresh), true);
  assert.equal(webpageAvailable(fresh), true);
  assert.equal(ticketModeAvailable(fresh), true);
  assert.equal(resolvePage('#floating-ball', fresh), 'floating-ball');
  assert.equal(resolvePage('#general', fresh), 'general');
  assert.equal(resolvePage('#subtitles', fresh), 'general', '沒有字幕設定時照舊落在基本設定');
});

test('網頁翻譯／懸浮球：renderWebpage() 依伺服器有沒有新設定藏／顯卡片、分頁、模型列、逾時列、ticketMode 開關，並畫上目前的值', () => {
  function scenario(settings, page) {
    const ids = ['sec-webpage', 'scene-m-webpage', 'row-to-webpage', 'row-ticket', 'nav-floating-ball', 'page-floating-ball', 'row-wp-thinking'];
    const nodes = Object.fromEntries(ids.map((id) => [id, { hidden: id !== 'page-floating-ball' }]));
    const switches = {};
    const numbers = {};
    const dd = () => ({ value: 'unset', setValue(v) { this.value = v; } });
    const calls = { route: 0 };
    const env = {
      tk: tkId, state: { settings, page },
      $: (id) => nodes[id] || { id },
      hasOwn: (o, k) => Object.prototype.hasOwnProperty.call(o, k),
      mdl: (s) => (s && s.models) || {},
      setSwitch: (btn, on) => { switches[btn.id] = on; },
      syncNumber: (input, v) => { numbers[input.id] = v; },
      route: () => { calls.route++; },
      ddScope: dd(), ddSide: dd(),
      renderSelection() {}, // 反白翻譯分頁另有測試（見檔尾）
      renderInput() {}, // 輸入框翻譯分頁另有測試（見檔尾）
    };
    run({ fns: [...NEW_FNS, 'renderWebpage'], vars: NEW_TABLES, env }, 'renderWebpage()');
    return { nodes, switches, numbers, calls, env };
  }
  // 舊伺服器：全部藏起來、不丟例外；正在看懸浮球分頁 → 轉回
  let r = scenario({ general: {}, models: { subtitles: 'sonnet' }, timeouts: { subtitles: 180 } }, 'floating-ball');
  for (const id of ['sec-webpage', 'scene-m-webpage', 'row-to-webpage', 'row-ticket', 'nav-floating-ball', 'page-floating-ball', 'row-wp-thinking']) {
    assert.equal(r.nodes[id].hidden, true, id);
  }
  assert.equal(r.calls.route, 1);
  assert.equal(r.env.ddScope.value, 'unset', '舊伺服器不碰網頁翻譯欄位');
  assert.deepEqual(r.numbers, {});
  // 新伺服器：全部出現、值照伺服器
  const cfg = config.toPublicSettings({ ...config.defaultConfig(), webpage: SAMPLE_WEBPAGE, floatingBall: SAMPLE_BALL, ticketMode: true });
  r = scenario(cfg, 'general');
  for (const id of ['sec-webpage', 'scene-m-webpage', 'row-to-webpage', 'row-ticket', 'nav-floating-ball', 'row-wp-thinking']) assert.equal(r.nodes[id].hidden, false, id);
  assert.equal(r.calls.route, 0);
  assert.equal(r.env.ddScope.value, 'main-and-sidebar');
  assert.equal(r.env.ddSide.value, 'left');
  assert.deepEqual(r.switches, { 'sw-ticket': true, 'sw-wp-continuous': false, 'sw-wp-auto': true, 'sw-wp-bottom': true, 'sw-wp-thinking': true, 'sw-ball-enabled': false });
  assert.deepEqual(r.numbers, { 'in-wp-min': 5, 'in-wp-immediate': 3000, 'in-ball-opacity': 40 });
  // 存檔後與初次載入都要跟在 renderAll() 後面呼叫（renderAll() 本身不碰新欄位）
  assert.match(extractFn('save'), /renderAll\(\); renderWebpage\(\);/);
  assert.match(loadSrc(), /renderAll\(\);[^\n]*\n\s*renderWebpage\(\);/);
  assert.match(extractFn('applyUiLang'), /renderOptions\(\);\s*renderWebpageOptions\(\);/);
});

test('網頁翻譯／懸浮球／ticketMode：欄位表送出的部分更新過得了伺服器驗證（config.js），範圍與 HTML 一致、超出一格就被拒', () => {
  const T = newTables();
  const cfg = config.toPublicSettings({ ...config.defaultConfig(), webpage: SAMPLE_WEBPAGE, floatingBall: SAMPLE_BALL, ticketMode: true });
  const old = { general: {} };
  const switches = [...T.WEB_SWITCHES, ...T.BALL_SWITCHES, T.TICKET_SWITCH];
  assert.deepEqual(switches.map((f) => f.id).sort(), ['sw-ball-enabled', 'sw-ticket', 'sw-wp-auto', 'sw-wp-bottom', 'sw-wp-continuous', 'sw-wp-thinking']);
  const wantSwitch = {
    'sw-wp-continuous': ['webpage', 'continuous'], 'sw-wp-auto': ['webpage', 'autoTranslate'], 'sw-wp-bottom': ['webpage', 'translateToBottom'],
    'sw-wp-thinking': ['webpage', 'thinking'],
    'sw-ball-enabled': ['floatingBall', 'enabled'], 'sw-ticket': ['ticketMode'],
  };
  const nest = (p, v) => p.reduceRight((acc, k) => ({ [k]: acc }), v);
  const at = (o, p) => p.reduce((x, k) => x[k], o);
  for (const f of switches) {
    const p = wantSwitch[f.id];
    assert.deepEqual(f.patch(true), nest(p, true), f.id);
    assert.ok(serverAccepts(f.patch(true)) && serverAccepts(f.patch(false)), `${f.id} 的部分更新伺服器不收`);
    assert.equal(f.get(cfg), at(cfg, p), f.id);
    if (f.id !== 'sw-ticket') assert.equal(f.get(old), undefined, `${f.id} 在舊伺服器設定上要回 undefined、不丟例外`);
    assert.ok(markup.includes(`id="st-${f.section}"`), `${f.id} 的狀態區塊 st-${f.section} 不存在`);
    const tag = markupTag(f.id);
    assert.equal(attrOf(tag, 'role'), 'switch', f.id);
    assert.ok(attrOf(tag, 'aria-labelledby'), `${f.id} 沒有 aria-labelledby`);
  }

  // 數字欄位：新的三個加上連線設定裡的網頁翻譯逾時
  const NUMBER_FIELDS = run({ vars: ['NUMBER_FIELDS'] }, 'NUMBER_FIELDS');
  const toWebpage = NUMBER_FIELDS.find((f) => f.id === 'in-to-webpage');
  assert.ok(toWebpage, 'NUMBER_FIELDS 缺網頁翻譯逾時');
  const numbers = [...T.WEB_NUMBER_FIELDS, ...T.BALL_NUMBER_FIELDS, toWebpage];
  const wantNum = {
    'in-wp-min': ['webpage', 'minChars'], 'in-wp-immediate': ['webpage', 'immediateChars'],
    'in-ball-opacity': ['floatingBall', 'opacity'], 'in-to-webpage': ['timeouts', 'webpage'],
  };
  assert.deepEqual(numbers.map((f) => f.id).sort(), Object.keys(wantNum).sort());
  for (const f of numbers) {
    const p = wantNum[f.id];
    assert.deepEqual(f.patch(f.min), nest(p, f.min), f.id);
    assert.ok(serverAccepts(f.patch(f.min)), `${f.id} 下限 ${f.min} 伺服器不收`);
    assert.ok(serverAccepts(f.patch(f.max)), `${f.id} 上限 ${f.max} 伺服器不收`);
    assert.ok(!serverAccepts(f.patch(f.min - 1)), `${f.id} 下限減一伺服器卻收了（頁面範圍比伺服器寬？）`);
    assert.ok(!serverAccepts(f.patch(f.max + 1)), `${f.id} 上限加一伺服器卻收了（頁面範圍比伺服器窄？）`);
    assert.equal(f.get(cfg), at(cfg, p), f.id);
    assert.ok(markup.includes(`id="st-${f.section || 'conn'}"`), `${f.id} 的狀態區塊不存在`);
    const tag = markupTag(f.id);
    assert.equal(attrOf(tag, 'type'), 'number', f.id);
    assert.equal(Number(attrOf(tag, 'min')), f.min, `${f.id} 的 min`);
    assert.equal(Number(attrOf(tag, 'max')), f.max, `${f.id} 的 max`);
    assert.ok(attrOf(tag, 'aria-labelledby'), `${f.id} 沒有 aria-labelledby`);
  }
  assert.equal(T.WEB_NUMBER_FIELDS[0].get(old), undefined, '舊伺服器設定上要回 undefined、不丟例外');

  // 下拉選項：值的集合照 config.js，每個值都過得了驗證
  assert.deepEqual(T.SCOPE_OPTIONS.map((o) => o.value), [...config.WEBPAGE_SCOPES]);
  assert.deepEqual(T.SIDE_OPTIONS.map((o) => o.value).sort(), [...config.BALL_SIDES].sort());
  for (const o of T.SCOPE_OPTIONS) assert.ok(serverAccepts({ webpage: { scope: o.value } }), o.value);
  for (const o of T.SIDE_OPTIONS) assert.ok(serverAccepts({ floatingBall: { side: o.value } }), o.value);
  for (const o of [...T.SCOPE_OPTIONS, ...T.SIDE_OPTIONS]) assert.ok(KEYS.includes(o.key), o.key);
  // 下拉的存檔內容
  assert.match(mainCode, /save\('webpage', \{ webpage: \{ scope: v \} \}\)/);
  assert.match(mainCode, /save\('ball', \{ floatingBall: \{ side: v \} \}\)/);
  for (const id of ['slot-wp-scope', 'slot-ball-side', 'lbl-wp-scope', 'lbl-ball-side']) markupTag(id);
});

test('ticketMode：伺服器頁有「同時翻譯多段」開關，存到 ticketMode；標籤白話、說明寫明關掉會一段一段排隊', () => {
  const tag = markupTag('sw-ticket');
  assert.equal(attrOf(tag, 'role'), 'switch');
  assert.equal(attrOf(tag, 'aria-labelledby'), 'lbl-ticket');
  assert.equal(attrOf(markupTag('lbl-ticket'), 'data-i18n'), 'conn.ticketTitle');
  assert.match(markupTag('row-ticket'), /\shidden[\s>]/, '舊伺服器沒有 ticketMode 時不顯示，預設藏起來');
  // 開關在伺服器頁的連線設定卡片裡
  const page = HTML.slice(HTML.indexOf('id="page-server"'), HTML.indexOf('id="h-cache"'));
  assert.ok(page.includes('id="sw-ticket"'), '開關要在伺服器頁');
  assert.equal(I18N['zh-TW']['conn.ticketTitle'], '同時翻譯多段');
  assert.match(I18N['zh-TW']['conn.ticketDesc'], /關掉會回到一段一段排隊/);
  assert.match(mainCode, /bindSwitch\(TICKET_SWITCH\);/);
  const { TICKET_SWITCH } = newTables();
  assert.deepEqual(TICKET_SWITCH.patch(false), { ticketMode: false });
});

test('網頁翻譯卡片：在基本設定、閱讀方式之後，一開始隱藏；「總是自動翻譯」的說明寫明預設關、會用掉較多額度', () => {
  const sec = markupTag('sec-webpage');
  assert.match(sec, /\shidden[\s>]/);
  const general = HTML.slice(HTML.indexOf('id="page-general"'), HTML.indexOf('id="page-floating-ball"'));
  assert.ok(general.indexOf('id="h-reading"') < general.indexOf('id="sec-webpage"'), '網頁翻譯卡片要在閱讀方式之後');
  assert.match(I18N['zh-TW']['webpage.autoDesc'], /預設關/);
  assert.match(I18N['zh-TW']['webpage.autoDesc'], /額度/);
  assert.match(I18N.en['webpage.autoDesc'], /Off by default/);
  assert.match(I18N.en['webpage.autoDesc'], /quota/);
  assert.match(I18N.ja['webpage.autoDesc'], /既定はオフ/);
  // 閱讀方式：同時套用網頁與字幕；原譯文順序只用於字幕
  assert.match(I18N['zh-TW']['reading.desc'], /網頁/);
  assert.match(I18N['zh-TW']['reading.desc'], /字幕/);
  assert.match(I18N['zh-TW']['reading.orderDesc'], /只用於字幕/);
  assert.match(I18N.en['reading.orderDesc'], /subtitles only/);
  assert.match(I18N.ja['reading.orderDesc'], /字幕のみ/);
});

test('字典：每個新設定欄位都有 field.* 與 detail.*（清單取自 config.js 的預設值）', () => {
  const def = config.defaultConfig();
  const paths = [
    ...leafPaths(def.webpage, 'webpage'),
    ...leafPaths(def.floatingBall, 'floatingBall'),
    'models.webpage', 'timeouts.webpage', 'ticketMode',
  ].map((p) => p.replace(/^\./, ''));
  assert.ok(paths.includes('webpage.scope') && paths.includes('floatingBall.hiddenSites'), '葉節點清單解析可能壞了');
  for (const p of paths) {
    assert.ok(KEYS.includes(`field.${p}`), `缺 field.${p}`);
    assert.ok(KEYS.includes(`detail.${p}`), `缺 detail.${p}`);
  }
  assert.ok(KEYS.includes('detail.floatingBall.hiddenSites[*]'));
  for (const k of ['field.webpage', 'field.floatingBall', 'task.webpage', 'conn.toWebpageTitle', 'nav.floatingBall']) assert.ok(KEYS.includes(k), k);
});

test('字典：驗證明細照欄位路徑顯示該語言的說明（新欄位）', () => {
  const env = { I18N, uiLang: 'zh-TW', hasOwn: (o, k) => Object.prototype.hasOwnProperty.call(o, k) };
  const formatDetail = run({ fns: ['hasKey', 't', 'fieldLabel', 'formatDetail'], env }, 'formatDetail');
  assert.equal(formatDetail({ path: 'floatingBall.opacity', message: 'x' }), '懸浮球不透明度：必須是 10 到 100 之間的整數');
  assert.equal(formatDetail({ path: 'floatingBall.hiddenSites[3]', message: 'x' }), '不顯示懸浮球的網站：必須是非空字串，長度不可超過 256 個字元');
  assert.equal(formatDetail({ path: 'webpage.immediateChars', message: 'x' }), '一開始就翻的字數：必須是 0 到 50000 之間的整數');
  assert.equal(formatDetail({ path: 'ticketMode', message: 'x' }), '同時翻譯多段：必須是布林值（true 或 false）');
  assert.equal(formatDetail({ path: 'models.webpage', message: 'x' }), '網頁翻譯模型：必須是可用的模型');
});

test('模型：用途清單和 config.js 的 TASKS 相同（含 webpage）；網頁翻譯那一列預設隱藏', () => {
  const m = mainCode.match(/\n  (\[[^\]\n]*\])\.forEach\(function \(task\) \{\n\s*var dd = createDropdown/);
  assert.ok(m, '找不到模型用途清單');
  const tasks = JSON.parse(m[1].replace(/'/g, '"'));
  assert.ok(tasks.includes('webpage'));
  assert.deepEqual([...tasks].sort(), [...config.TASKS].sort());
  for (const task of tasks) {
    markupTag(`slot-m-${task}`);
    markupTag(`lbl-m-${task}`);
    assert.ok(KEYS.includes(`task.${task}`), `task.${task}`);
  }
  assert.match(markupTag('scene-m-webpage'), /\shidden[\s>]/);
  assert.match(markupTag('row-to-webpage'), /\shidden[\s>]/);
});

test('不顯示懸浮球的網站：網站清單元件存到 floatingBall.hiddenSites（自己的狀態區塊），停用的網站照舊', () => {
  function makeList(cfgName, settings) {
    const nodes = {};
    const node = (id) => (nodes[id] ||= {
      id, value: '', hidden: false, children: [], handlers: {},
      addEventListener(ev, fn) { this.handlers[ev] = fn; },
      replaceChildren() { this.children = []; }, appendChild(c) { this.children.push(c); }, focus() {},
    });
    const calls = { save: [], status: [] };
    const env = {
      $: node, state: { settings },
      el: (tag, cls, text) => ({ tag, text, appendChild() {}, setAttribute() {}, addEventListener() {} }),
      cloneTpl: () => ({}), t: (k) => k, msg: (k) => k,
      setStatus: (section, kind) => calls.status.push([section, kind]),
      save: (section, patchFn, after) => calls.save.push([section, typeof patchFn === 'function' ? patchFn() : patchFn, after]),
      SITE_MAX_LEN: 256, SITE_MAX_COUNT: 500,
      gen: (s) => (s && s.general) || {},
      ball: (s) => (s && s.floatingBall) || {},
    };
    // 抽出 createSiteList 與兩份設定（設定以 `  var xxx = createSiteList({` 開頭、`  });` 結尾）
    const a = mainCode.indexOf(`\n  var ${cfgName} = createSiteList({`);
    assert.ok(a >= 0, `找不到 ${cfgName}`);
    const b = mainCode.indexOf('\n  });\n', a);
    const decl = mainCode.slice(a + 1, b + 6);
    const names = Object.keys(env);
    // eslint-disable-next-line no-new-func
    const list = new Function(...names, `${extractFn('createSiteList')}\n${decl}\nreturn ${cfgName};`)(...names.map((k) => env[k]));
    return { list, nodes, calls };
  }
  let r = makeList('hiddenSiteList', { general: { disabledSites: ['a.com'] }, floatingBall: { hiddenSites: ['x.com'] } });
  r.list.render();
  assert.equal(r.nodes['ball-site-list'].children.length, 1);
  assert.equal(r.nodes['ball-site-empty'].hidden, true);
  r.nodes['ball-site-input'].value = '  y.com ';
  r.nodes['ball-site-add'].handlers.click();
  assert.equal(r.calls.save.length, 1);
  assert.equal(r.calls.save[0][0], 'ball-sites');
  assert.deepEqual(r.calls.save[0][1], { floatingBall: { hiddenSites: ['x.com', 'y.com'] } });
  assert.ok(serverAccepts(r.calls.save[0][1]));
  r.nodes['ball-site-input'].value = 'x.com';
  r.nodes['ball-site-add'].handlers.click();
  assert.deepEqual(r.calls.status, [['ball-sites', 'error']], '重複的網站提示在自己的區塊');
  assert.ok(markup.includes('id="st-ball-sites"'));

  r = makeList('disabledSiteList', { general: { disabledSites: [] }, floatingBall: { hiddenSites: ['x.com'] } });
  r.list.render();
  assert.equal(r.nodes['site-empty'].hidden, false);
  r.nodes['site-input'].value = 'b.com';
  r.nodes['site-add'].handlers.click();
  assert.deepEqual(r.calls.save.map((c) => [c[0], c[1]]), [['sites', { general: { disabledSites: ['b.com'] } }]]);
  for (const id of ['ball-site-input', 'ball-site-add', 'ball-site-list', 'ball-site-empty']) markupTag(id);
  assert.match(extractFn('renderSites'), /disabledSiteList\.render\(\);\s*hiddenSiteList\.render\(\);/);
});

test('改名 Yakuru：存檔事件名在設定頁（發）與腳本（聽）是同一個字串、都以 yakuru: 開頭；設定頁存在瀏覽器裡的鍵（localStorage／sessionStorage）都以 yakuru. 開頭', () => {
  const US = fs.readFileSync(path.join(__dirname, '..', 'userscript', 'translate.user.js'), 'utf8');
  const sent = [...HTML.matchAll(/new CustomEvent\('([^']+)'\)/g)].map((m) => m[1]);
  const heard = [...US.matchAll(/document\.addEventListener\('([^']*settings-saved)'/g)].map((m) => m[1]);
  assert.deepEqual(sent, ['yakuru:settings-saved'], '設定頁只發這一個自訂事件');
  assert.deepEqual(heard, sent, '腳本聽的事件名和設定頁發的一樣');
  const keys = [...HTML.matchAll(/var (\w+_KEY) = '([^']+)';/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(keys, [['LANG_STORE_KEY', 'yakuru.uiLang'], ['GUIDE_STORE_KEY', 'yakuru.guideDone'], ['INSTALL_WAIT_KEY', 'yakuru.installWait']]);
  const oldName = ['imt', 'lite'].join('-'); // 不寫出舊名字（收尾檢查 rename-residue.test.js 查整個 repo）
  for (const src of [HTML, US]) assert.doesNotMatch(src, new RegExp(`${oldName}[.:]`), '沒有舊名字的事件或儲存鍵');
});

test('存檔事件：PUT /api/settings 成功後對 document 發 yakuru:settings-saved（不帶資料）；失敗時不發；頁面只有一個 PUT 路徑', () => {
  const puts = [...mainCode.matchAll(/api\(\s*'PUT',\s*'\/api\/settings'/g)];
  assert.equal(puts.length, 1, '送 PUT /api/settings 的地方不只一處：每個存檔成功的路徑都要發 yakuru:settings-saved');
  const otherPuts = [...mainCode.matchAll(/api\(\s*'PUT',\s*([^,]+)/g)].map((m) => m[1].trim()).filter((x) => !x.startsWith("'/api/settings'"));
  assert.deepEqual(otherPuts, ["'/api/cache/webpage/' + encodeURIComponent(key)"], '其他 PUT 只有修改網頁翻譯快取（不是設定，不發存檔事件）');
  assert.match(extractFn('save'), /api\('PUT', '\/api\/settings', patch\)/);
  assert.match(extractFn('save'), /document\.dispatchEvent\(new CustomEvent\('yakuru:settings-saved'\)\);/);

  async function runSave(putOk, patch) {
    const events = [];
    let finish;
    const finished = new Promise((r) => { finish = r; });
    const afterCalls = [];
    const env = {
      saveChain: Promise.resolve(), savesPending: 0,
      state: { settings: { general: {} }, meta: {} },
      setStatus() {}, setErrorStatus() {}, setRestart() {}, msg: (k) => k,
      hasOwn: (o, k) => Object.prototype.hasOwnProperty.call(o, k),
      api: async (method) => {
        if (method === 'PUT') {
          if (!putOk) throw Object.assign(new Error('x'), { code: 'INVALID_SETTINGS' });
          return { ok: true, settings: { general: { theme: 'dark' } }, restartRequired: false };
        }
        return { settings: { general: {} }, meta: {} };
      },
      document: { dispatchEvent: (e) => { events.push(e); return true; } },
      CustomEvent: class { constructor(type, init) { this.type = type; this.init = init; } },
      renderAll: () => {}, renderWebpage: () => finish(),
      renderWrite() {}, // 寫作輔助分頁另有測試（見檔尾）
      renderImage() {}, // 圖片翻譯分頁另有測試（見檔尾）
      renderChat() {},
      renderLive() {}, // 直播字幕分頁另有測試（見檔尾）
    };
    run({ fns: ['save', 'plamoPage'], env }, 'save')('prefs', patch, (ok) => afterCalls.push(ok));
    await finished;
    return { events, afterCalls };
  }
  return (async () => {
    let r = await runSave(true, { general: { theme: 'dark' } });
    assert.equal(r.events.length, 1);
    assert.equal(r.events[0].type, 'yakuru:settings-saved');
    assert.equal(r.events[0].init, undefined, '事件不帶任何資料');
    assert.deepEqual(r.afterCalls, [true]);
    r = await runSave(true, () => ({ webpage: { scope: 'all' } })); // 執行當下才組的部分更新（網站清單用）也一樣
    assert.equal(r.events.length, 1);
    r = await runSave(false, { general: { theme: 'pink' } });
    assert.deepEqual(r.events, [], '存檔失敗不發事件');
    assert.deepEqual(r.afterCalls, [false]);
    r = await runSave(true, () => null); // 沒有要送的內容：不送 PUT、不發事件
    assert.deepEqual(r.events, []);
  })();
});

test('兩段 <script> 都能通過語法檢查（只編譯、不執行）', () => {
  assert.equal(parts.scripts.length, 2);
  for (const s of parts.scripts) {
    assert.doesNotThrow(() => new Function(s)); // eslint-disable-line no-new-func
  }
});

// ---------------------------------------------------------------------------
// 腳本版本提示（網頁翻譯卡片與懸浮球分頁：已安裝的腳本 < 0.6.0 或沒偵測到時提示重新安裝）
// ---------------------------------------------------------------------------

const GATE_IDS = ['wp-us-gate', 'ball-us-gate'];

test('腳本版本提示：三語都有新字典鍵、佔位符一致；舊版文字帶 {version}，沒偵測到的文字不帶', () => {
  for (const k of ['us.gateOld', 'us.gateNone', 'us.reinstall']) {
    for (const lang of LANGS) assert.ok(typeof I18N[lang][k] === 'string' && I18N[lang][k].trim(), `${lang} ${k}`);
  }
  for (const lang of LANGS) {
    assert.deepEqual(placeholders(I18N[lang]['us.gateOld']), ['{version}'], `${lang} us.gateOld`);
    assert.deepEqual(placeholders(I18N[lang]['us.gateNone']), [], `${lang} us.gateNone`);
    for (const k of ['us.gateOld', 'us.gateNone']) assert.match(I18N[lang][k], /0\.6\.0/, `${lang} ${k} 要寫明 0.6.0`);
  }
  assert.equal(I18N['zh-TW']['us.gateOld'], '這些設定要瀏覽器腳本 0.6.0 以上才會在一般網站生效。目前安裝的是 {version}。請在 Tampermonkey 重新安裝一次。');
  assert.equal(I18N['zh-TW']['us.gateNone'], '沒有偵測到瀏覽器腳本。這些設定要安裝腳本（0.6.0 以上）才會生效。');
  assert.equal(I18N['zh-TW']['us.reinstall'], '重新安裝腳本');
});

test('腳本版本提示：版本比較——< 0.6.0 提示舊版、>= 0.6.0 不提示、空字串／亂碼／沒有屬性當成沒偵測到（底線與點兩種寫法都收）', () => {
  const gate = run({ fns: ['validScriptVersion', 'compareVersions', 'scriptGateNotice'], env: { tk: tkId } }, 'scriptGateNotice');
  assert.deepEqual(gate('0_5_0'), { key: 'us.gateOld', vars: { version: '0.5.0' } });
  assert.deepEqual(gate('0.5.0'), { key: 'us.gateOld', vars: { version: '0.5.0' } }, '腳本實際寫的是帶點的版本');
  assert.deepEqual(gate('0_5_9'), { key: 'us.gateOld', vars: { version: '0.5.9' } });
  for (const ok of ['0_6_0', '0_6_1', '0_10_0', '1_0_0', '0.6.0', '0.10.0']) assert.equal(gate(ok), null, ok);
  for (const none of ['', 'abc', '<img src=x>', '0_6', '0_6_0_1', 'v0_6_0', '9'.repeat(21), null, undefined, 6]) {
    assert.deepEqual(gate(none), { key: 'us.gateNone', vars: null }, JSON.stringify(none));
  }
});

test('腳本版本提示：兩處都有提示元素（沿用 .imt-banner、預設隱藏、在卡片之前），連結指向 /userscript/translate.user.js', () => {
  for (const id of GATE_IDS) {
    const tag = markupTag(id);
    assert.match(tag, /\sclass="imt-banner"/, `${id} 要用現有的 .imt-banner 樣式`);
    assert.match(tag, /\shidden[\s>]/, `${id} 要預設隱藏`);
    markupTag(`${id}-text`);
    const block = markup.slice(markup.indexOf(`id="${id}"`), markup.indexOf('</div>', markup.indexOf(`id="${id}"`)));
    const link = block.match(/<a\b[^>]*>/);
    assert.ok(link, `${id} 裡要有安裝連結`);
    assert.equal(attrOf(link[0], 'href'), '/userscript/translate.user.js');
    assert.equal(attrOf(link[0], 'data-i18n'), 'us.reinstall');
  }
  // 在網頁翻譯卡片／懸浮球分頁的標題之後、第一張卡片之前
  const wp = HTML.slice(HTML.indexOf('id="sec-webpage"'));
  assert.ok(wp.indexOf('id="wp-us-gate"') < wp.indexOf('class="imt-card"'), '網頁翻譯：提示要在卡片上方');
  const ball = HTML.slice(HTML.indexOf('id="page-floating-ball"'));
  assert.ok(ball.indexOf('id="ball-us-gate"') < ball.indexOf('class="imt-card"'), '懸浮球：提示要在卡片上方');
});

test('腳本版本提示：renderScriptGate() 依 <html data-imt-userscript> 顯示／隱藏兩處提示並填文字；跟著 renderUserscript() 重畫（MutationObserver 與切換語言都會走到）', () => {
  function scenario(attr) {
    const nodes = {};
    for (const id of [...GATE_IDS, 'sel-us-gate', 'inp-us-gate']) { nodes[id] = { hidden: true }; nodes[`${id}-text`] = { textContent: '' }; }
    const env = {
      tk: tkId,
      t: (k, v) => (v ? `${k}|${JSON.stringify(v)}` : k),
      $: (id) => nodes[id],
      document: { documentElement: { getAttribute: (n) => (n === 'data-imt-userscript' ? attr : null) } },
    };
    run({ fns: ['validScriptVersion', 'compareVersions', 'scriptGateNotice', 'renderScriptGate'], env }, 'renderScriptGate()');
    return nodes;
  }
  let n = scenario('0.5.0');
  for (const id of GATE_IDS) {
    assert.equal(n[id].hidden, false, id);
    assert.equal(n[`${id}-text`].textContent, 'us.gateOld|{"version":"0.5.0"}');
  }
  n = scenario(null);
  for (const id of GATE_IDS) {
    assert.equal(n[id].hidden, false, id);
    assert.equal(n[`${id}-text`].textContent, 'us.gateNone');
  }
  n = scenario('0.6.0');
  for (const id of GATE_IDS) assert.equal(n[id].hidden, true, id);
  // 屬性晚到或改變：既有的 MutationObserver 呼叫 renderUserscript()，它會重畫提示
  assert.match(extractFn('renderUserscript'), /renderScriptGate\(\);/);
  // 只是提示：不停用、不隱藏任何欄位
  assert.doesNotMatch(extractFn('renderScriptGate'), /disabled|sec-webpage|page-floating-ball|nav-floating-ball/);
});

// ---------------------------------------------------------------------------
// 字幕翻譯的思考開關 subtitles.thinking（影片字幕分頁；舊伺服器沒有這個鍵時那一列藏起來）
// ---------------------------------------------------------------------------

const SUB_FNS = ['subtitlesAvailable', 'subs', 'subStyle', 'subThinkingAvailable', 'markThinkingNA', 'mdl'];
const SUB_TABLES = ['SUB_SWITCHES', 'SUB_NUMBER_FIELDS', 'SUB_COLOR_FIELDS'];

test('思考開關：在 Prime Video 卡片、「已是目標語言時略過」之後；那一列預設隱藏；開關存到 subtitles.thinking 且過得了伺服器驗證', () => {
  const row = markupTag('row-sub-thinking');
  assert.match(row, /\shidden[\s>]/, '舊伺服器沒有 subtitles.thinking 時不顯示，預設藏起來');
  const tag = markupTag('sw-sub-thinking');
  assert.equal(attrOf(tag, 'role'), 'switch');
  assert.equal(attrOf(tag, 'aria-labelledby'), 'lbl-sub-thinking');
  assert.equal(attrOf(markupTag('lbl-sub-thinking'), 'data-i18n'), 'sub.thinkingTitle');
  assert.ok(markup.includes('data-i18n="sub.thinkingDesc"'));
  const card = HTML.slice(HTML.indexOf('id="h-sub-pv"'), HTML.indexOf('id="st-sub-pv"'));
  assert.ok(card.indexOf('id="sw-sub-skip"') >= 0 && card.indexOf('id="row-sub-thinking"') > card.indexOf('id="sw-sub-skip"'), '要在同一張卡片、略過開關之後');

  const t = run({ fns: SUB_FNS, vars: SUB_TABLES }, '{ SUB_SWITCHES }');
  const f = t.SUB_SWITCHES.find((x) => x.id === 'sw-sub-thinking');
  assert.ok(f, 'SUB_SWITCHES 要有 sw-sub-thinking（點擊與存檔沿用既有迴圈，存到 st-sub-pv）');
  assert.deepEqual(f.patch(false), { subtitles: { thinking: false } });
  assert.deepEqual(f.patch(true), { subtitles: { thinking: true } });
  assert.equal(serverAccepts(f.patch(false)), true);
  assert.equal(serverAccepts(f.patch(true)), true);
  assert.equal(serverAccepts({ subtitles: { thinking: 'false' } }), false);
  assert.equal(f.get({ subtitles: { ...SAMPLE_SUBTITLES, thinking: false } }), false);
  assert.equal(f.get({ subtitles: SAMPLE_SUBTITLES }), true);
  assert.equal(f.get({ general: {} }), undefined);
});

test('思考開關：subThinkingAvailable() 只在伺服器的 settings.subtitles.thinking 是布林值時成立', () => {
  const { subThinkingAvailable } = run({ fns: SUB_FNS }, '{ subThinkingAvailable }');
  const { thinking, ...noThinking } = SAMPLE_SUBTITLES; // eslint-disable-line no-unused-vars
  for (const s of [null, undefined, {}, { general: {} }, { subtitles: null }, { subtitles: noThinking },
    { subtitles: { ...noThinking, thinking: 'true' } }, { subtitles: { ...noThinking, thinking: 1 } }, { subtitles: { ...noThinking, thinking: null } }]) {
    assert.equal(subThinkingAvailable(s), false, JSON.stringify(s));
  }
  assert.equal(subThinkingAvailable({ subtitles: SAMPLE_SUBTITLES }), true);
  assert.equal(subThinkingAvailable({ subtitles: { ...noThinking, thinking: false } }), true);
});

test('思考開關：renderSubtitles() 依伺服器有沒有這個鍵藏／顯那一列，並畫上目前的值', () => {
  function renderWith(settings) {
    const nodes = {};
    const node = (id) => (nodes[id] = nodes[id] || { id, hidden: true });
    const switches = {};
    const env = {
      $: node,
      state: { settings },
      setSwitch: (n, on) => { switches[n.id] = on; },
      syncNumber() {}, syncColor() {}, renderPreview() {},
    };
    run({ fns: [...SUB_FNS, 'renderSubtitles'], vars: SUB_TABLES, env }, 'renderSubtitles()');
    return { nodes, switches };
  }
  const { thinking, ...noThinking } = SAMPLE_SUBTITLES; // eslint-disable-line no-unused-vars
  let r = renderWith({ subtitles: noThinking });
  assert.equal(r.nodes['row-sub-thinking'].hidden, true, '舊伺服器：有字幕設定但沒有 thinking → 藏起來、不丟例外');
  r = renderWith({ subtitles: { ...noThinking, thinking: 'yes' } });
  assert.equal(r.nodes['row-sub-thinking'].hidden, true);
  r = renderWith({ subtitles: { ...noThinking, thinking: false } });
  assert.equal(r.nodes['row-sub-thinking'].hidden, false);
  assert.equal(r.switches['sw-sub-thinking'], false);
  r = renderWith({ subtitles: SAMPLE_SUBTITLES });
  assert.equal(r.nodes['row-sub-thinking'].hidden, false);
  assert.equal(r.switches['sw-sub-thinking'], true);
  assert.equal(r.switches['sw-sub-pv'], true, '既有開關照畫');
});

test('思考開關：三語文案——開＝照預設、關＝不思考；不寫倍數與術語；驗證明細照欄位路徑顯示', () => {
  for (const lang of LANGS) {
    const d = I18N[lang];
    for (const k of ['sub.thinkingTitle', 'sub.thinkingDesc', 'field.subtitles.thinking', 'detail.subtitles.thinking']) {
      assert.ok(typeof d[k] === 'string' && d[k].length > 0, `${lang} 缺 ${k}`);
    }
    for (const k of ['sub.thinkingTitle', 'sub.thinkingDesc']) {
      assert.doesNotMatch(d[k], /token|MAX_THINKING|extended thinking|\d+\s*(倍|x\b|×)/i, `${lang} ${k} 不寫術語或倍數`);
    }
    assert.equal(d['detail.subtitles.thinking'], d['detail.subtitles.skipIfTargetLang'], `${lang} 布林欄位的驗證明細與同區一致`);
  }
  assert.match(I18N['zh-TW']['sub.thinkingDesc'], /預設/);
  assert.match(I18N['zh-TW']['sub.thinkingDesc'], /快取/);
  const env = { I18N, uiLang: 'zh-TW', hasOwn: (o, k) => Object.prototype.hasOwnProperty.call(o, k) };
  const formatDetail = run({ fns: ['hasKey', 't', 'fieldLabel', 'formatDetail'], env }, 'formatDetail');
  assert.equal(formatDetail({ path: 'subtitles.thinking', message: 'x' }),
    `${I18N['zh-TW']['field.subtitles.thinking']}：必須是布林值（true 或 false）`);
});

// ---------------------------------------------------------------------------
// 反白翻譯（settings.selection、models.selection、timeouts.selection；舊伺服器沒有這些鍵時整個藏起來）
// 欄位的範圍與型別以 config.js 為正本：送出的部分更新要真的過得了伺服器的驗證。
// ---------------------------------------------------------------------------

const SEL_FNS = ['selectionAvailable', 'sel', 'selThinkingAvailable', 'markThinkingNA', 'mdl'];
const SEL_SAMPLE = { enabled: false, trigger: 'hover', blockedSites: ['x.com'], translateSameLang: true, thinking: true };
const selPublic = (selection = SEL_SAMPLE) => config.toPublicSettings({ ...config.defaultConfig(), selection });
const SEL_UI_KEYS = [
  'nav.selection', 'task.selection', 'conn.toSelectionTitle', 'us.selGateOld', 'us.selGateNone',
  'sel.title', 'sel.desc', 'sel.enabledTitle', 'sel.enabledDesc', 'sel.triggerTitle',
  'sel.clickTitle', 'sel.clickDesc', 'sel.hoverTitle', 'sel.hoverDesc', 'sel.directTitle', 'sel.directDesc',
  'sel.sameLangTitle', 'sel.sameLangDesc', 'sel.sitesTitle', 'sel.sitesDesc', 'sel.sitesEmpty',
  'sel.thinkingTitle', 'sel.thinkingDesc',
];

test('反白翻譯：字典三語都有新鍵；每個 selection.*、models.selection、timeouts.selection 都有 field.* 與 detail.*（清單取自 config.js）', () => {
  for (const k of SEL_UI_KEYS) {
    for (const lang of LANGS) assert.ok(typeof I18N[lang][k] === 'string' && I18N[lang][k].trim(), `${lang} 缺 ${k}`);
  }
  const paths = [...leafPaths(config.defaultConfig().selection, 'selection'), 'models.selection', 'timeouts.selection'];
  assert.ok(paths.includes('selection.trigger') && paths.includes('selection.blockedSites'), '葉節點清單解析可能壞了');
  for (const p of paths) {
    assert.ok(KEYS.includes(`field.${p}`), `缺 field.${p}`);
    assert.ok(KEYS.includes(`detail.${p}`), `缺 detail.${p}`);
  }
  for (const k of ['field.selection', 'detail.selection.blockedSites[*]']) assert.ok(KEYS.includes(k), k);
  const env = { I18N, uiLang: 'zh-TW', hasOwn: (o, k) => Object.prototype.hasOwnProperty.call(o, k) };
  const formatDetail = run({ fns: ['hasKey', 't', 'fieldLabel', 'formatDetail'], env }, 'formatDetail');
  assert.equal(formatDetail({ path: 'selection.trigger', message: 'x' }), `${I18N['zh-TW']['field.selection.trigger']}：必須是可用的選項`);
  assert.equal(formatDetail({ path: 'selection.blockedSites[2]', message: 'x' }), '不使用反白翻譯的網站：必須是非空字串，長度不可超過 256 個字元');
  assert.equal(formatDetail({ path: 'timeouts.selection', message: 'x' }), '反白翻譯逾時：必須是 1 到 3600 之間的整數');
  assert.equal(formatDetail({ path: 'models.selection', message: 'x' }), '反白翻譯模型：必須是可用的模型');
});

test('反白翻譯：介面文字寫明送出的是「選取的文字和它所在的段落」、什麼時候送；不出現技術名詞', () => {
  const want = {
    'zh-TW': { sent: [/選取的文字/, /段落/], click: /點了才/, hover: /游標停在圖示上/, direct: /一選取/, same: [/簡體/, /繁體/] },
    en: { sent: [/selected text/, /paragraph/], click: /Only when you click/, hover: /Resting the pointer/, direct: /moment you select/, same: [/Simplified/, /Traditional/] },
    ja: { sent: [/選択した文字/, /段落/], click: /クリックしたときだけ/, hover: /乗せるだけ/, direct: /選択した時点/, same: [/簡体字/, /繁体字/] },
  };
  for (const lang of LANGS) {
    const d = I18N[lang];
    const w = want[lang];
    for (const k of ['sel.clickDesc', 'sel.hoverDesc', 'sel.directDesc']) {
      for (const re of w.sent) assert.match(d[k], re, `${lang} ${k} 要寫明送出選取的文字與所在段落`);
      assert.match(d[k], /AI/, `${lang} ${k} 要寫明送給誰`);
    }
    assert.match(d['sel.clickDesc'], w.click, `${lang} 點圖示：點了才送`);
    assert.match(d['sel.hoverDesc'], w.hover, `${lang} 移到圖示上：停在圖示上就送`);
    assert.match(d['sel.directDesc'], w.direct, `${lang} 選取後直接顯示：一選取就送`);
    for (const re of w.same) assert.match(d['sel.sameLangDesc'], re, `${lang} 同語言說明要提簡轉繁`);
    for (const k of SEL_UI_KEYS) {
      assert.doesNotMatch(d[k], /trigger|hover|direct|blockedSites|translateSameLang|context|token/i, `${lang} ${k} 不寫技術名詞`);
    }
    for (const k of ['us.selGateOld', 'us.selGateNone']) assert.match(d[k], /0\.7\.0/, `${lang} ${k} 要寫明 0.7.0`);
    assert.deepEqual(placeholders(d['us.selGateOld']), ['{version}'], `${lang} us.selGateOld`);
    assert.deepEqual(placeholders(d['us.selGateNone']), [], `${lang} us.selGateNone`);
  }
  assert.match(I18N['zh-TW']['sel.clickTitle'], /預設/);
  assert.match(I18N['zh-TW']['sel.sameLangDesc'], /預設關/);
});

test('反白翻譯：側欄項目在「基礎功能」群組、懸浮球下方；側欄項目與分頁一開始都是隱藏的；PAGES 不變', () => {
  const nav = markupTag('nav-selection');
  assert.equal(attrOf(nav, 'href'), '#selection');
  assert.equal(attrOf(nav, 'data-page'), 'selection');
  assert.match(nav, /\shidden[\s>]/, '側欄項目要預設隱藏，伺服器有 settings.selection 才顯示');
  const group = markup.match(/<div class="imt-nav-group">(?:(?!<div class="imt-nav-group">)[\s\S])*?data-i18n="nav\.groupBasic"[\s\S]*?<\/div>/);
  assert.ok(group, '找不到「基礎功能」群組');
  const iBall = group[0].indexOf('id="nav-floating-ball"');
  const iSel = group[0].indexOf('id="nav-selection"');
  assert.ok(iBall >= 0 && iSel > iBall, '反白翻譯要在基礎功能群組、懸浮球的下方');
  const page = markupTag('page-selection');
  assert.match(page, /\shidden[\s>]/);
  assert.equal(attrOf(page, 'data-page'), 'selection');
  assert.deepEqual(run({ vars: ['PAGES'] }, 'PAGES'), ['general', 'subtitles', 'models', 'env', 'server']);
  assert.ok(run({ vars: ['PAGES', 'ALL_PAGES'] }, 'ALL_PAGES').includes('selection'));
  for (const id of ['st-selection', 'st-sel-sites']) markupTag(id);
  assert.ok(markup.includes('id="h-sel-trigger"'), '觸發方式的標題要在');
});

test('反白翻譯：舊伺服器（沒有 settings.selection）時 #selection 落在基本設定；新伺服器時可以進入，其他分頁照常', () => {
  const { resolvePage, selectionAvailable } = run(
    { vars: ['PAGES'], fns: ['subtitlesAvailable', ...NEW_FNS, ...SEL_FNS, 'resolvePage'] },
    '{ resolvePage, selectionAvailable }',
  );
  for (const s of [null, undefined, { general: {} }, { selection: null }, { selection: [] }, { selection: 'yes' }, { selection: true }]) {
    assert.equal(selectionAvailable(s), false, JSON.stringify(s));
    assert.equal(resolvePage('#selection', s), 'general', JSON.stringify(s));
  }
  const fresh = selPublic();
  assert.equal(selectionAvailable(fresh), true);
  assert.equal(resolvePage('#selection', fresh), 'selection');
  assert.equal(resolvePage('#floating-ball', fresh), 'floating-ball');
  assert.equal(resolvePage('#models', fresh), 'models');
  assert.equal(resolvePage('#subtitles', fresh), 'subtitles');
  assert.equal(resolvePage('#nope', fresh), 'general');
});

// 假的單選卡片：只記 aria-checked 與 tabIndex
function fakeRadios(values) {
  return values.map((v) => ({ dataset: { value: v }, attrs: {}, tabIndex: -1, setAttribute(k, x) { this.attrs[k] = x; }, getAttribute(k) { return this.attrs[k]; } }));
}
const TRIGGER_VALUES = () => {
  const block = markup.slice(markup.indexOf('id="sel-trigger-group"'), markup.indexOf('id="lbl-sel-same-lang"'));
  return [...block.matchAll(/\sdata-value="([^"]*)"/g)].map((m) => m[1]);
};

test('反白翻譯：renderSelection() 依伺服器有沒有 settings.selection 藏／顯側欄與分頁（正在看這頁時轉回基本設定），新伺服器時畫上目前的值', () => {
  function scenario(settings, page) {
    const nodes = { 'nav-selection': { hidden: true }, 'page-selection': { hidden: false } };
    const switches = {};
    const calls = { route: 0 };
    const radios = fakeRadios(TRIGGER_VALUES());
    const env = {
      state: { settings, page }, $: (id) => nodes[id] || { id },
      setSwitch: (btn, on) => { switches[btn.id] = on; },
      route: () => { calls.route++; },
      selTriggerButtons: radios,
    };
    run({ fns: [...SEL_FNS, 'renderSelTrigger', 'renderSelection'], vars: ['SEL_SWITCHES'], env }, 'renderSelection()');
    return { nodes, switches, calls, radios };
  }
  let r = scenario({ general: {} }, 'selection');
  assert.equal(r.nodes['nav-selection'].hidden, true);
  assert.equal(r.nodes['page-selection'].hidden, true);
  assert.equal(r.calls.route, 1);
  assert.deepEqual(r.switches, {}, '舊伺服器不碰反白翻譯欄位');
  r = scenario({ general: {} }, 'models');
  assert.equal(r.calls.route, 0);
  r = scenario(selPublic(), 'general');
  assert.equal(r.nodes['nav-selection'].hidden, false);
  assert.equal(r.calls.route, 0);
  assert.deepEqual(r.switches, { 'sw-sel-enabled': false, 'sw-sel-same-lang': true, 'sw-sel-thinking': true });
  assert.deepEqual(r.radios.map((b) => [b.dataset.value, b.attrs['aria-checked'], b.tabIndex]), [['click', 'false', -1], ['hover', 'true', 0], ['direct', 'false', -1]]);
  r = scenario(selPublic(config.defaultConfig().selection), 'selection');
  assert.deepEqual(r.switches, { 'sw-sel-enabled': true, 'sw-sel-same-lang': false, 'sw-sel-thinking': false }, '預設：啟用、同語言不翻、不思考');
  assert.equal(r.radios[0].attrs['aria-checked'], 'true', '預設是點圖示');
  // renderWebpage() 最後呼叫它（存檔後與初次載入都會走到）；load() 在 route() 之前呼叫 renderWebpage()
  assert.match(extractFn('renderWebpage'), /renderSelection\(\);\n  \}$/);
});

test('反白翻譯：模型列與逾時列預設隱藏，伺服器有 models.selection／timeouts.selection 才顯示（renderWebpage()）', () => {
  assert.match(markupTag('scene-m-selection'), /\shidden[\s>]/);
  assert.match(markupTag('row-to-selection'), /\shidden[\s>]/);
  const server = HTML.slice(HTML.indexOf('id="page-server"'), HTML.indexOf('id="h-cache"'));
  assert.ok(server.includes('id="in-to-selection"'), '逾時欄位要在伺服器頁');
  function scenario(settings) {
    const nodes = {};
    const calls = { renderSelection: 0 };
    const env = {
      tk: tkId, state: { settings, page: 'general' },
      $: (id) => (nodes[id] ||= { id, hidden: true }),
      hasOwn: (o, k) => Object.prototype.hasOwnProperty.call(o, k),
      mdl: (s) => (s && s.models) || {},
      setSwitch() {}, syncNumber() {}, route() {},
      ddScope: { setValue() {} }, ddSide: { setValue() {} },
      renderSelection: () => { calls.renderSelection++; },
      renderInput() {},
    };
    run({ fns: NEW_FNS.concat('renderWebpage'), vars: NEW_TABLES, env }, 'renderWebpage()');
    return { nodes, calls };
  }
  let r = scenario({ general: {}, models: { webpage: 'haiku', subtitles: 'sonnet' }, timeouts: { webpage: 60, subtitles: 180 } });
  assert.equal(r.nodes['scene-m-selection'].hidden, true);
  assert.equal(r.nodes['row-to-selection'].hidden, true);
  assert.equal(r.nodes['scene-m-webpage'].hidden, false, '網頁翻譯那一列照舊');
  assert.equal(r.calls.renderSelection, 1);
  r = scenario(selPublic());
  assert.equal(r.nodes['scene-m-selection'].hidden, false);
  assert.equal(r.nodes['row-to-selection'].hidden, false);
});

test('反白翻譯：開關、觸發方式、逾時、模型送出的部分更新過得了伺服器驗證（config.js），範圍與 HTML 一致', () => {
  const { SEL_SWITCHES } = run({ fns: SEL_FNS, vars: ['SEL_SWITCHES'] }, '{ SEL_SWITCHES }');
  const cfg = selPublic();
  const want = { 'sw-sel-enabled': 'enabled', 'sw-sel-same-lang': 'translateSameLang', 'sw-sel-thinking': 'thinking' };
  assert.deepEqual(SEL_SWITCHES.map((f) => f.id).sort(), Object.keys(want).sort());
  for (const f of SEL_SWITCHES) {
    assert.deepEqual(f.patch(true), { selection: { [want[f.id]]: true } }, f.id);
    assert.ok(serverAccepts(f.patch(true)) && serverAccepts(f.patch(false)), `${f.id} 的部分更新伺服器不收`);
    assert.equal(f.get(cfg), SEL_SAMPLE[want[f.id]], f.id);
    assert.equal(f.get({ general: {} }), undefined, `${f.id} 在舊伺服器設定上要回 undefined、不丟例外`);
    assert.equal(f.section, 'selection');
    const tag = markupTag(f.id);
    assert.equal(attrOf(tag, 'role'), 'switch', f.id);
    assert.ok(attrOf(tag, 'aria-labelledby'), `${f.id} 沒有 aria-labelledby`);
  }
  assert.match(mainCode, /SEL_SWITCHES\.forEach\(bindSwitch\);/);

  // 觸發方式：單選卡片的值＝config.js 的 SELECTION_TRIGGERS（順序也相同，預設的點圖示在最前面）
  assert.deepEqual(TRIGGER_VALUES(), [...config.SELECTION_TRIGGERS]);
  for (const v of TRIGGER_VALUES()) assert.ok(serverAccepts({ selection: { trigger: v } }), v);
  assert.ok(!serverAccepts({ selection: { trigger: 'auto' } }), '對照組：不認得的值伺服器會拒');
  assert.match(extractFn('selectSelTrigger'), /save\('selection', \{ selection: \{ trigger: v \} \}\);/);
  const group = markupTag('sel-trigger-group');
  assert.equal(attrOf(group, 'role'), 'radiogroup');
  assert.equal(attrOf(group, 'aria-labelledby'), 'h-sel-trigger');

  // 逾時：NUMBER_FIELDS 裡的一列，上下限與伺服器一致
  const f = run({ vars: ['NUMBER_FIELDS'] }, 'NUMBER_FIELDS').find((x) => x.id === 'in-to-selection');
  assert.ok(f, 'NUMBER_FIELDS 缺反白翻譯逾時');
  assert.deepEqual(f.patch(45), { timeouts: { selection: 45 } });
  assert.ok(serverAccepts(f.patch(f.min)) && serverAccepts(f.patch(f.max)));
  assert.ok(!serverAccepts(f.patch(f.min - 1)) && !serverAccepts(f.patch(f.max + 1)));
  assert.equal(f.get(cfg), config.defaultConfig().timeouts.selection);
  const tag = markupTag('in-to-selection');
  assert.equal(Number(attrOf(tag, 'min')), f.min);
  assert.equal(Number(attrOf(tag, 'max')), f.max);
  assert.equal(attrOf(tag, 'aria-labelledby'), 'lbl-to-selection');

  // 模型：用途清單迴圈組出的部分更新
  for (const m of config.ALLOWED_MODELS || ['haiku', 'sonnet', 'opus']) assert.ok(serverAccepts({ models: { selection: m } }), m);
});

test('不使用反白翻譯的網站：網站清單元件存到 selection.blockedSites（自己的狀態區塊），併入 renderSites()', () => {
  const nodes = {};
  const node = (id) => (nodes[id] ||= {
    id, value: '', hidden: false, children: [], handlers: {},
    addEventListener(ev, fn) { this.handlers[ev] = fn; },
    replaceChildren() { this.children = []; }, appendChild(c) { this.children.push(c); }, focus() {},
  });
  const calls = { save: [], status: [] };
  const env = {
    $: node, state: { settings: selPublic() },
    el: (tag, cls, text) => ({ tag, text, appendChild() {}, setAttribute() {}, addEventListener() {} }),
    cloneTpl: () => ({}), t: (k) => k, msg: (k) => k,
    setStatus: (section, kind) => calls.status.push([section, kind]),
    save: (section, patchFn) => calls.save.push([section, typeof patchFn === 'function' ? patchFn() : patchFn]),
    SITE_MAX_LEN: 256, SITE_MAX_COUNT: 500,
  };
  const a = mainCode.indexOf('\n  var blockedSiteList = createSiteList({');
  assert.ok(a >= 0, '找不到 blockedSiteList');
  const decl = mainCode.slice(a + 1, mainCode.indexOf('\n  });\n', a) + 6);
  const names = Object.keys(env);
  const src = [extractFn('selectionAvailable'), extractFn('sel'), extractFn('createSiteList'), decl].join('\n');
  // eslint-disable-next-line no-new-func
  const list = new Function(...names, `${src}\nreturn blockedSiteList;`)(...names.map((k) => env[k]));
  list.render();
  assert.equal(nodes['sel-site-list'].children.length, 1);
  assert.equal(nodes['sel-site-empty'].hidden, true);
  nodes['sel-site-input'].value = ' y.com ';
  nodes['sel-site-add'].handlers.click();
  assert.deepEqual(calls.save, [['sel-sites', { selection: { blockedSites: ['x.com', 'y.com'] } }]]);
  assert.ok(serverAccepts(calls.save[0][1]));
  nodes['sel-site-input'].value = 'x.com';
  nodes['sel-site-add'].handlers.click();
  assert.deepEqual(calls.status, [['sel-sites', 'error']], '重複的網站提示在自己的區塊');
  // 舊伺服器：清單是空的、不丟例外
  env.state.settings = { general: {} };
  list.render();
  assert.equal(nodes['sel-site-empty'].hidden, false);
  assert.match(extractFn('renderSites'), /disabledSiteList\.render\(\);\s*hiddenSiteList\.render\(\);\s*blockedSiteList\.render\(\);/);
});

test('反白翻譯的版本提示：< 0.7.0 顯示太舊、偵測不到顯示沒裝、>= 0.7.0 隱藏；網頁翻譯與懸浮球的 0.6.0 提示不變', () => {
  const gate = run({ fns: ['validScriptVersion', 'compareVersions', 'scriptGateNotice'], env: { tk: tkId } }, 'scriptGateNotice');
  const SEL = { min: '0.7.0', oldKey: 'us.selGateOld', noneKey: 'us.selGateNone' };
  for (const old of ['0.6.9', '0_6_2', '0.5.0', '0.6.10']) {
    assert.deepEqual(gate(old, SEL), { key: 'us.selGateOld', vars: { version: old.replace(/_/g, '.') } }, old);
  }
  for (const ok of ['0.7.0', '0_7_0', '0.7.1', '0.10.0', '1.0.0']) assert.equal(gate(ok, SEL), null, ok);
  for (const none of ['', 'abc', null, undefined, '0.7']) assert.deepEqual(gate(none, SEL), { key: 'us.selGateNone', vars: null }, JSON.stringify(none));
  // 一個參數＝原本的 0.6.0 行為
  assert.equal(gate('0.6.2'), null);
  assert.deepEqual(gate('0.5.9'), { key: 'us.gateOld', vars: { version: '0.5.9' } });
  assert.deepEqual(gate(null), { key: 'us.gateNone', vars: null });
  // 實際呼叫時帶的最低版本與文字
  assert.match(extractFn('renderScriptGate'), /scriptGateNotice\(attr, \{ min: '0\.7\.0', oldKey: tk\('us\.selGateOld'\), noneKey: tk\('us\.selGateNone'\) \}\)/);

  function scenario(attr) {
    const ids = ['wp-us-gate', 'ball-us-gate', 'sel-us-gate', 'inp-us-gate'];
    const nodes = {};
    for (const id of ids) { nodes[id] = { hidden: true }; nodes[`${id}-text`] = { textContent: '' }; }
    const env = {
      tk: tkId, t: (k, v) => (v ? `${k}|${JSON.stringify(v)}` : k), $: (id) => nodes[id],
      document: { documentElement: { getAttribute: (n) => (n === 'data-imt-userscript' ? attr : null) } },
    };
    run({ fns: ['validScriptVersion', 'compareVersions', 'scriptGateNotice', 'renderScriptGate'], env }, 'renderScriptGate()');
    return Object.fromEntries(ids.map((id) => [id, nodes[id].hidden ? null : nodes[`${id}-text`].textContent]));
  }
  assert.deepEqual(scenario('0.6.2'), {
    'wp-us-gate': null, 'ball-us-gate': null, 'sel-us-gate': 'us.selGateOld|{"version":"0.6.2"}', 'inp-us-gate': 'us.inpGateOld|{"version":"0.6.2"}',
  });
  assert.deepEqual(scenario('0.5.0'), {
    'wp-us-gate': 'us.gateOld|{"version":"0.5.0"}', 'ball-us-gate': 'us.gateOld|{"version":"0.5.0"}', 'sel-us-gate': 'us.selGateOld|{"version":"0.5.0"}',
    'inp-us-gate': 'us.inpGateOld|{"version":"0.5.0"}',
  });
  assert.deepEqual(scenario(null), { 'wp-us-gate': 'us.gateNone', 'ball-us-gate': 'us.gateNone', 'sel-us-gate': 'us.selGateNone', 'inp-us-gate': 'us.inpGateNone' });
  assert.deepEqual(scenario('0.7.0'), { 'wp-us-gate': null, 'ball-us-gate': null, 'sel-us-gate': null, 'inp-us-gate': 'us.inpGateOld|{"version":"0.7.0"}' });
  // 只是提示：不停用、不隱藏任何欄位
  assert.doesNotMatch(extractFn('renderScriptGate'), /disabled|page-selection|nav-selection/);

  // 提示元素：沿用 .imt-banner、預設隱藏、在分頁第一張卡片之前，連結指向腳本
  const tag = markupTag('sel-us-gate');
  assert.match(tag, /\sclass="imt-banner"/);
  assert.match(tag, /\shidden[\s>]/);
  markupTag('sel-us-gate-text');
  const block = markup.slice(markup.indexOf('id="sel-us-gate"'), markup.indexOf('</div>', markup.indexOf('id="sel-us-gate"')));
  const link = block.match(/<a\b[^>]*>/);
  assert.ok(link, 'sel-us-gate 裡要有安裝連結');
  assert.equal(attrOf(link[0], 'href'), '/userscript/translate.user.js');
  assert.equal(attrOf(link[0], 'data-i18n'), 'us.reinstall');
  const page = HTML.slice(HTML.indexOf('id="page-selection"'));
  assert.ok(page.indexOf('id="sel-us-gate"') < page.indexOf('class="imt-card"'), '提示要在卡片上方');
});

// ---------------------------------------------------------------------------
// 網頁翻譯與反白翻譯的思考開關 webpage.thinking／selection.thinking（預設關；舊伺服器沒有這個鍵時那一列藏起來）
// ---------------------------------------------------------------------------

const THINKING_ROWS = [
  {
    section: 'webpage', row: 'row-wp-thinking', sw: 'sw-wp-thinking', lbl: 'lbl-wp-thinking', keyPrefix: 'webpage',
    // 網頁翻譯卡片裡、「立即翻譯到底」之後、「最短段落字數」之前
    card: () => HTML.slice(HTML.indexOf('id="h-webpage"'), HTML.indexOf('id="st-webpage"')), after: 'id="sw-wp-bottom"', before: 'id="in-wp-min"',
  },
  {
    section: 'selection', row: 'row-sel-thinking', sw: 'sw-sel-thinking', lbl: 'lbl-sel-thinking', keyPrefix: 'sel',
    // 反白翻譯分頁第一張卡片裡、「已是目標語言時也翻譯」之後
    card: () => HTML.slice(HTML.indexOf('id="h-sel"'), HTML.indexOf('id="st-selection"')), after: 'id="sw-sel-same-lang"', before: null,
  },
];

test('網頁／反白思考開關：位置對、那一列預設隱藏、不寫死文字；開關存到 <section>.thinking 且過得了伺服器驗證', () => {
  const T = newTables();
  const { SEL_SWITCHES } = run({ fns: SEL_FNS, vars: ['SEL_SWITCHES'] }, '{ SEL_SWITCHES }');
  for (const r of THINKING_ROWS) {
    const row = markupTag(r.row);
    assert.match(row, /\shidden[\s>]/, `${r.row}：舊伺服器沒有 ${r.section}.thinking 時不顯示，預設藏起來`);
    const tag = markupTag(r.sw);
    assert.equal(attrOf(tag, 'role'), 'switch', r.sw);
    assert.equal(attrOf(tag, 'aria-checked'), 'false', r.sw);
    assert.equal(attrOf(tag, 'aria-labelledby'), r.lbl, r.sw);
    assert.equal(attrOf(markupTag(r.lbl), 'data-i18n'), `${r.keyPrefix}.thinkingTitle`);
    assert.ok(markup.includes(`data-i18n="${r.keyPrefix}.thinkingDesc"`));
    const card = r.card();
    const iRow = card.indexOf(`id="${r.row}"`);
    assert.ok(card.indexOf(r.after) >= 0 && iRow > card.indexOf(r.after), `${r.row} 要在同一張卡片、${r.after} 之後`);
    if (r.before) assert.ok(iRow < card.indexOf(r.before), `${r.row} 要在 ${r.before} 之前`);

    const table = r.section === 'webpage' ? T.WEB_SWITCHES : SEL_SWITCHES;
    const f = table.find((x) => x.id === r.sw);
    assert.ok(f, `${r.sw} 要在欄位表裡（點擊與存檔沿用既有迴圈）`);
    assert.equal(f.section, r.section, `存檔狀態顯示在 st-${r.section}`);
    assert.deepEqual(f.patch(true), { [r.section]: { thinking: true } });
    assert.deepEqual(f.patch(false), { [r.section]: { thinking: false } });
    assert.equal(serverAccepts(f.patch(true)), true);
    assert.equal(serverAccepts(f.patch(false)), true);
    assert.equal(serverAccepts({ [r.section]: { thinking: 'true' } }), false, '對照組：非布林伺服器會拒');
    assert.equal(f.get({ [r.section]: { thinking: true } }), true);
    assert.equal(f.get({ [r.section]: { thinking: false } }), false);
    assert.equal(f.get({ general: {} }), undefined, '舊伺服器設定上回 undefined、不丟例外');
  }
});

test('網頁／反白思考開關：wpThinkingAvailable()／selThinkingAvailable() 只在伺服器的 <section>.thinking 是布林值時成立', () => {
  const fns = run({ fns: [...NEW_FNS, ...SEL_FNS] }, '{ wpThinkingAvailable, selThinkingAvailable }');
  for (const [name, section, sample] of [['wpThinkingAvailable', 'webpage', SAMPLE_WEBPAGE], ['selThinkingAvailable', 'selection', SEL_SAMPLE]]) {
    const fn = fns[name];
    const { thinking, ...noThinking } = sample; // eslint-disable-line no-unused-vars
    for (const s of [null, undefined, {}, { general: {} }, { [section]: null }, { [section]: [] }, { [section]: noThinking },
      { [section]: { ...noThinking, thinking: 'true' } }, { [section]: { ...noThinking, thinking: 1 } }, { [section]: { ...noThinking, thinking: null } }]) {
      assert.equal(fn(s), false, `${name} ${JSON.stringify(s)}`);
    }
    assert.equal(fn({ [section]: sample }), true, name);
    assert.equal(fn({ [section]: { ...noThinking, thinking: false } }), true, name);
  }
});

test('網頁／反白思考開關：renderWebpage()／renderSelection() 依伺服器有沒有這個鍵藏／顯那一列，並畫上目前的值', () => {
  function renderWp(webpage) {
    const nodes = {};
    const switches = {};
    const env = {
      tk: tkId, state: { settings: { ...config.toPublicSettings(config.defaultConfig()), webpage }, page: 'general' },
      $: (id) => (nodes[id] ||= { id, hidden: true }),
      hasOwn: (o, k) => Object.prototype.hasOwnProperty.call(o, k),
      mdl: (s) => (s && s.models) || {},
      setSwitch: (btn, on) => { switches[btn.id] = on; },
      syncNumber() {}, route() {},
      ddScope: { setValue() {} }, ddSide: { setValue() {} },
      renderSelection() {}, renderInput() {},
    };
    run({ fns: [...NEW_FNS, 'renderWebpage'], vars: NEW_TABLES, env }, 'renderWebpage()');
    return { nodes, switches };
  }
  function renderSel(selection) {
    const nodes = {};
    const switches = {};
    const env = {
      state: { settings: { general: {}, selection }, page: 'selection' },
      $: (id) => (nodes[id] ||= { id, hidden: true }),
      setSwitch: (btn, on) => { switches[btn.id] = on; },
      route() {},
      selTriggerButtons: fakeRadios(TRIGGER_VALUES()),
    };
    run({ fns: [...SEL_FNS, 'renderSelTrigger', 'renderSelection'], vars: ['SEL_SWITCHES'], env }, 'renderSelection()');
    return { nodes, switches };
  }
  for (const [render, row, sw, sample, other] of [
    [renderWp, 'row-wp-thinking', 'sw-wp-thinking', SAMPLE_WEBPAGE, 'sw-wp-bottom'],
    [renderSel, 'row-sel-thinking', 'sw-sel-thinking', SEL_SAMPLE, 'sw-sel-same-lang'],
  ]) {
    const { thinking, ...noThinking } = sample; // eslint-disable-line no-unused-vars
    let r = render(noThinking);
    assert.equal(r.nodes[row].hidden, true, `${row}：舊伺服器有區塊但沒有 thinking → 藏起來、不丟例外`);
    assert.equal(r.switches[other], true, '既有開關照畫');
    r = render({ ...noThinking, thinking: 'yes' });
    assert.equal(r.nodes[row].hidden, true, row);
    r = render({ ...noThinking, thinking: false });
    assert.equal(r.nodes[row].hidden, false, row);
    assert.equal(r.switches[sw], false, sw);
    r = render(sample);
    assert.equal(r.nodes[row].hidden, false, row);
    assert.equal(r.switches[sw], true, sw);
  }
});

test('網頁／反白思考開關：三語文案寫明預設關、開著照 Claude 的預設、各有快取；網頁那則寫明切換只影響之後翻的段落、慢很多、額度、字幕變慢與每批等待上限，反白那則寫明變慢較易逾時；不宣稱品質、不寫術語', () => {
  const want = {
    webpage: {
      'zh-TW': [/關（預設）/, /照 Claude 的預設/, /通常/, /慢很多/, /約 2 分鐘/, /額度/, /影片字幕/, /最多等 4 分鐘/, /「伺服器」分頁/, /各有自己的快取/, /只影響之後翻的段落/],
      en: [/Off \(default\)/, /Claude's default/, /usually/, /much slower/, /about 2 minutes/, /quota/, /subtitles/, /up to 4 minutes/, /Server tab/, /own cache/, /translated afterwards/],
      ja: [/オフ（既定）/, /Claude の既定/, /通常/, /かなり遅く/, /約 2 分/, /使用量/, /動画字幕/, /最大 4 分/, /「サーバー」タブ/, /キャッシュは別々/, /これから翻訳する/],
    },
    sel: {
      'zh-TW': [/關（預設）/, /照 Claude 的預設/, /通常/, /變慢/, /逾時/, /「伺服器」分頁/, /各有自己的快取/],
      en: [/Off \(default\)/, /Claude's default/, /usually/, /slower/, /time out/, /Server tab/, /own cache/],
      ja: [/オフ（既定）/, /Claude の既定/, /通常/, /遅く/, /タイムアウト/, /「サーバー」タブ/, /キャッシュは別々/],
    },
  };
  // 網頁那則寫的「最多等 4 分鐘」要與 webpage.js 的期限下限一致
  const wpSrc = fs.readFileSync(path.join(__dirname, '..', 'webpage.js'), 'utf8');
  const m = wpSrc.match(/const THINKING_MIN_TIMEOUT_MS = (\d+) \* 1000;/);
  assert.ok(m, '找不到 THINKING_MIN_TIMEOUT_MS');
  assert.equal(Number(m[1]) / 60, 4, '期限下限改了，說明文字的「4 分鐘」要跟著改');
  const serverTab = { 'zh-TW': '伺服器', en: 'Server', ja: 'サーバー' };
  for (const lang of LANGS) {
    const d = I18N[lang];
    assert.equal(d['nav.server'], serverTab[lang], `${lang} 說明裡提到的分頁名稱要與側欄一致`);
    for (const p of ['webpage', 'sel']) {
      for (const k of [`${p}.thinkingTitle`, `${p}.thinkingDesc`]) {
        assert.ok(typeof d[k] === 'string' && d[k].trim(), `${lang} 缺 ${k}`);
        assert.doesNotMatch(d[k], /token|MAX_THINKING|extended thinking|\d+\s*(倍|x\b|×)/i, `${lang} ${k} 不寫術語或倍數`);
        assert.doesNotMatch(d[k], /品質|更好|較好|更準|quality|better|accura|精度|より良/i, `${lang} ${k} 不宣稱品質較好`);
        assert.deepEqual(placeholders(d[k]), [], `${lang} ${k} 沒有佔位符`);
      }
      for (const re of want[p][lang]) assert.match(d[`${p}.thinkingDesc`], re, `${lang} ${p}.thinkingDesc`);
    }
    // 數字：兩個標題一個都沒有；反白那則只有 Haiku 開思考的實測 10–30（秒）；
    // 網頁那則只有實測的 2（分鐘）、等待上限的 4（分鐘）與 Haiku 開思考的 10–30（秒）
    for (const k of ['webpage.thinkingTitle', 'sel.thinkingTitle']) assert.doesNotMatch(d[k], /\d/, `${lang} ${k} 不寫數字`);
    assert.deepEqual(d['sel.thinkingDesc'].match(/\d+/g), ['10', '30'], `${lang} sel.thinkingDesc 的數字`);
    assert.deepEqual(d['webpage.thinkingDesc'].match(/\d+/g), ['2', '4', '10', '30'], `${lang} webpage.thinkingDesc 的數字`);
    for (const section of ['webpage', 'selection']) {
      for (const k of [`field.${section}.thinking`, `detail.${section}.thinking`]) assert.ok(typeof d[k] === 'string' && d[k].trim(), `${lang} 缺 ${k}`);
    }
    assert.equal(d['detail.webpage.thinking'], d['detail.webpage.continuous'], `${lang} 布林欄位的驗證明細與同區一致`);
    assert.equal(d['detail.selection.thinking'], d['detail.selection.translateSameLang'], `${lang} 布林欄位的驗證明細與同區一致`);
  }
  const env = { I18N, uiLang: 'zh-TW', hasOwn: (o, k) => Object.prototype.hasOwnProperty.call(o, k) };
  const formatDetail = run({ fns: ['hasKey', 't', 'fieldLabel', 'formatDetail'], env }, 'formatDetail');
  assert.equal(formatDetail({ path: 'webpage.thinking', message: 'x' }), `${I18N['zh-TW']['field.webpage.thinking']}：必須是布林值（true 或 false）`);
  assert.equal(formatDetail({ path: 'selection.thinking', message: 'x' }), `${I18N['zh-TW']['field.selection.thinking']}：必須是布林值（true 或 false）`);
});

// ---------------------------------------------------------------------------
// 輸入框翻譯（settings.input、models.input、timeouts.input；舊伺服器沒有這些鍵時整個藏起來）
// 欄位的範圍與型別以 config.js 為正本：送出的部分更新要真的過得了伺服器的驗證。
// ---------------------------------------------------------------------------

const INP_FNS = ['inputAvailable', 'inp'];
const INP_SAMPLE = { enabled: false, targetLang: 'ja', shortcut: 'Alt+K', blockedSites: ['x.com'] };
const inpPublic = (input = INP_SAMPLE) => config.toPublicSettings({ ...config.defaultConfig(), input });
const INP_UI_KEYS = [
  'nav.input', 'task.input', 'conn.toInputTitle', 'us.inpGateOld', 'us.inpGateNone',
  'inp.title', 'inp.desc', 'inp.enabledTitle', 'inp.enabledDesc', 'inp.targetTitle', 'inp.targetDesc',
  'inp.shortcutTitle', 'inp.shortcutDesc', 'inp.shortcutOff',
  'inp.splitTitle', 'inp.splitDesc', 'inp.langTitle', 'inp.langDesc', 'inp.undoTitle', 'inp.undoDesc',
  'inp.sitesTitle', 'inp.sitesDesc', 'inp.sitesEmpty',
];
const usInput = require(path.join(__dirname, '..', 'userscript', 'translate.user.js'));

test('輸入框翻譯：字典三語都有新鍵；每個 input.*、models.input、timeouts.input 都有 field.* 與 detail.*（清單取自 config.js）', () => {
  for (const k of INP_UI_KEYS) {
    for (const lang of LANGS) assert.ok(typeof I18N[lang][k] === 'string' && I18N[lang][k].trim(), `${lang} 缺 ${k}`);
  }
  const paths = [...leafPaths(config.defaultConfig().input, 'input'), 'models.input', 'timeouts.input'];
  assert.ok(paths.includes('input.shortcut') && paths.includes('input.blockedSites'), '葉節點清單解析可能壞了');
  for (const p of paths) {
    assert.ok(KEYS.includes(`field.${p}`), `缺 field.${p}`);
    assert.ok(KEYS.includes(`detail.${p}`), `缺 detail.${p}`);
  }
  for (const k of ['field.input', 'detail.input.blockedSites[*]']) assert.ok(KEYS.includes(k), k);
  const env = { I18N, uiLang: 'zh-TW', hasOwn: (o, k) => Object.prototype.hasOwnProperty.call(o, k) };
  const formatDetail = run({ fns: ['hasKey', 't', 'fieldLabel', 'formatDetail'], env }, 'formatDetail');
  assert.equal(formatDetail({ path: 'input.shortcut', message: 'x' }), '輸入框翻譯的快捷鍵：必須是可用的選項');
  assert.equal(formatDetail({ path: 'input.blockedSites[2]', message: 'x' }), '不使用輸入框翻譯的網站：必須是非空字串，長度不可超過 256 個字元');
  assert.equal(formatDetail({ path: 'input.targetLang', message: 'x' }), '輸入框翻譯的目標語言：必須是可用的語言');
  assert.equal(formatDetail({ path: 'timeouts.input', message: 'x' }), '輸入框翻譯逾時：必須是 1 到 3600 之間的整數');
  assert.equal(formatDetail({ path: 'models.input', message: 'x' }), '輸入框翻譯模型：必須是可用的模型');
});

test('輸入框翻譯：介面文字白話——寫明送給誰、// 前面要有空白或放在最前面、Ctrl+Z 復原、分不出的密碼欄要小心；語言代碼與腳本一致；不寫技術名詞', () => {
  const want = {
    'zh-TW': { split: /前面要有空白，或放在最前面/, url: /網址/, undo: /Ctrl\+Z/, pwd: /密碼/, off: /選「不使用」就等於不觸發/, spaces: /三下|空白鍵/ },
    en: { split: /Put a space before \/\/, or put it at the very start/, url: /web addresses/, undo: /Ctrl\+Z/, pwd: /Password/, off: /Choose "Don't use" to turn off triggering/, spaces: /three times|space bar|three spaces/i },
    ja: { split: /の前にはスペースを入れるか、先頭に置いて/, url: /Web アドレス/, undo: /Ctrl\+Z/, pwd: /パスワード/, off: /「使わない」を選ぶと翻訳が起動しなくなります/, spaces: /3 回|スペースキー|スペース 3/ },
  };
  for (const lang of LANGS) {
    const d = I18N[lang];
    const w = want[lang];
    assert.match(d['inp.enabledDesc'], /AI/, `${lang} 寫明送給誰`);
    assert.match(d['inp.enabledDesc'], w.pwd, `${lang} 提醒網站沒標明的密碼欄`);
    assert.match(d['inp.splitDesc'], w.split, `${lang} // 的規則`);
    assert.match(d['inp.splitDesc'], w.url, `${lang} 網址裡的 // 不算`);
    // 0.9.6 拿掉三下空白：說明不再提連按空白；快捷鍵選「不使用」寫明就不會觸發（目前只有快捷鍵一個入口）
    for (const k of ['inp.desc', 'inp.enabledDesc', 'inp.shortcutDesc']) assert.doesNotMatch(d[k], w.spaces, `${lang} ${k} 不提連按空白`);
    assert.match(d['inp.shortcutDesc'], w.off, `${lang} 選「不使用」就不觸發`);
    for (const k of ['inp.spaces' + 'Title', 'inp.spaces' + 'Desc', 'field.input.trigger' + 'Spaces', 'detail.input.trigger' + 'Spaces']) {
      assert.ok(!Object.prototype.hasOwnProperty.call(d, k), `${lang} 不留 ${k}`);
    }
    assert.match(d['inp.undoDesc'], w.undo, `${lang} 復原寫 Ctrl+Z`);
    assert.match(d['inp.undoDesc'], /10/, `${lang} 復原鈕的 10 秒`);
    for (const k of INP_UI_KEYS) {
      assert.doesNotMatch(d[k], /Esc\b|contenteditable|execCommand|setter|token|triggerSpaces|blockedSites|targetLang|keyCode|\bIME\b/i, `${lang} ${k} 不寫技術名詞`);
    }
    for (const k of ['us.inpGateOld', 'us.inpGateNone']) assert.match(d[k], /0\.8\.0/, `${lang} ${k} 要寫明 0.8.0`);
    assert.deepEqual(placeholders(d['us.inpGateOld']), ['{version}'], `${lang} us.inpGateOld`);
    assert.deepEqual(placeholders(d['us.inpGateNone']), [], `${lang} us.inpGateNone`);
    // 說明裡列的語言代碼，腳本都認得（反過來：說明沒寫的不承諾）
    const codes = [...d['inp.langDesc'].matchAll(/\/([a-z]{2})\b/g)].map((m) => m[1]);
    assert.deepEqual([...new Set(codes)].sort(), ['cn', 'en', 'ja', 'ko', 'zh'], `${lang} 列出的代碼`);
    for (const c of codes) assert.equal(usInput.parseInputText(`你好 /${c}`, 'en').langFromCode, true, `${lang} /${c} 腳本要認得`);
  }
  // 說明裡的 // 例子照腳本的規則真的會分割
  const ex = usInput.parseInputText('Hi // 明天見', 'en');
  assert.equal(ex.text, '明天見');
  assert.match(I18N['zh-TW']['inp.splitDesc'], /「Hi \/\/ 明天見」只翻「明天見」/);
  assert.match(I18N['zh-TW']['inp.targetDesc'], /預設英文/);
});

test('輸入框翻譯：側欄項目在「基礎功能」群組、反白翻譯下方；側欄項目與分頁一開始都是隱藏的；PAGES 不變', () => {
  const nav = markupTag('nav-input');
  assert.equal(attrOf(nav, 'href'), '#input');
  assert.equal(attrOf(nav, 'data-page'), 'input');
  assert.match(nav, /\shidden[\s>]/, '側欄項目要預設隱藏，伺服器有 settings.input 才顯示');
  const group = markup.match(/<div class="imt-nav-group">(?:(?!<div class="imt-nav-group">)[\s\S])*?data-i18n="nav\.groupBasic"[\s\S]*?<\/div>/);
  assert.ok(group, '找不到「基礎功能」群組');
  const iSel = group[0].indexOf('id="nav-selection"');
  const iInp = group[0].indexOf('id="nav-input"');
  assert.ok(iSel >= 0 && iInp > iSel, '輸入框翻譯要在基礎功能群組、反白翻譯的下方');
  const page = markupTag('page-input');
  assert.match(page, /\shidden[\s>]/);
  assert.equal(attrOf(page, 'data-page'), 'input');
  assert.deepEqual(run({ vars: ['PAGES'] }, 'PAGES'), ['general', 'subtitles', 'models', 'env', 'server']);
  assert.ok(run({ vars: ['PAGES', 'ALL_PAGES'] }, 'ALL_PAGES').includes('input'));
  for (const id of ['st-input', 'st-inp-sites', 'slot-inp-target', 'slot-inp-shortcut', 'lbl-inp-target', 'lbl-inp-shortcut']) markupTag(id);
  assert.ok(markup.includes('<symbol id="i-input"'), '圖示');
});

test('輸入框翻譯：舊伺服器（沒有 settings.input）時 #input 落在基本設定；新伺服器時可以進入，其他分頁照常', () => {
  const { resolvePage, inputAvailable } = run(
    { vars: ['PAGES'], fns: ['subtitlesAvailable', ...NEW_FNS, ...SEL_FNS, ...INP_FNS, 'resolvePage'] },
    '{ resolvePage, inputAvailable }',
  );
  for (const s of [null, undefined, { general: {} }, { input: null }, { input: [] }, { input: 'yes' }, { input: true }, selPublic()]) {
    if (s && s.input && typeof s.input === 'object' && !Array.isArray(s.input)) continue;
    assert.equal(inputAvailable(s), false, JSON.stringify(s));
    assert.equal(resolvePage('#input', s), 'general', JSON.stringify(s));
  }
  const old = { general: {}, selection: SEL_SAMPLE };
  assert.equal(resolvePage('#input', old), 'general', '有反白翻譯、沒有輸入框翻譯的伺服器');
  assert.equal(resolvePage('#selection', old), 'selection');
  const fresh = inpPublic();
  assert.equal(inputAvailable(fresh), true);
  assert.equal(resolvePage('#input', fresh), 'input');
  assert.equal(resolvePage('#selection', fresh), 'selection');
  assert.equal(resolvePage('#models', fresh), 'models');
  assert.equal(resolvePage('#nope', fresh), 'general');
});

test('輸入框翻譯：renderInput() 依伺服器有沒有 settings.input 藏／顯側欄與分頁（正在看這頁時轉回基本設定），新伺服器時畫上目前的值；renderWebpage() 呼叫它', () => {
  function scenario(settings, page) {
    const nodes = { 'nav-input': { hidden: true }, 'page-input': { hidden: false } };
    const switches = {};
    const calls = { route: 0 };
    const dd = () => ({ value: 'unset', setValue(v) { this.value = v; } });
    const env = {
      state: { settings, page }, $: (id) => nodes[id] || { id },
      setSwitch: (btn, on) => { switches[btn.id] = on; },
      route: () => { calls.route++; },
      ddInpTarget: dd(), ddInpShortcut: dd(),
    };
    run({ fns: [...INP_FNS, 'renderInput'], vars: ['INP_SWITCHES'], env }, 'renderInput()');
    return { nodes, switches, calls, env };
  }
  let r = scenario({ general: {}, selection: SEL_SAMPLE }, 'input');
  assert.equal(r.nodes['nav-input'].hidden, true);
  assert.equal(r.nodes['page-input'].hidden, true);
  assert.equal(r.calls.route, 1);
  assert.deepEqual(r.switches, {}, '舊伺服器不碰輸入框翻譯欄位');
  assert.equal(r.env.ddInpTarget.value, 'unset');
  r = scenario({ general: {} }, 'models');
  assert.equal(r.calls.route, 0);
  r = scenario(inpPublic(), 'general');
  assert.equal(r.nodes['nav-input'].hidden, false);
  assert.equal(r.calls.route, 0);
  assert.deepEqual(r.switches, { 'sw-inp-enabled': false });
  assert.equal(r.env.ddInpTarget.value, 'ja');
  assert.equal(r.env.ddInpShortcut.value, 'Alt+K');
  r = scenario(inpPublic(config.defaultConfig().input), 'input');
  assert.deepEqual(r.switches, { 'sw-inp-enabled': true }, '預設：啟用');
  // 伺服器回應固定帶已退役的 triggerSpaces:false（給舊腳本）：設定頁不顯示、不受影響
  r = scenario(inpPublic({ ...config.defaultConfig().input, triggerSpaces: false }), 'input');
  assert.deepEqual(r.switches, { 'sw-inp-enabled': true });
  assert.equal(r.env.ddInpTarget.value, 'en', '預設目標英文');
  assert.equal(r.env.ddInpShortcut.value, 'Alt+I', '預設 Alt+I');
  // renderWebpage() 在 renderSelection() 之前呼叫它（存檔後與初次載入都會走到）
  assert.match(extractFn('renderWebpage'), /renderInput\(\);\n    renderSelection\(\);\n  \}$/);
});

test('輸入框翻譯：模型列與逾時列預設隱藏，伺服器有 models.input／timeouts.input 才顯示（renderWebpage()）', () => {
  assert.match(markupTag('scene-m-input'), /\shidden[\s>]/);
  assert.match(markupTag('row-to-input'), /\shidden[\s>]/);
  const server = HTML.slice(HTML.indexOf('id="page-server"'), HTML.indexOf('id="h-cache"'));
  assert.ok(server.includes('id="in-to-input"'), '逾時欄位要在伺服器頁');
  const models = HTML.slice(HTML.indexOf('id="page-models"'), HTML.indexOf('id="page-server"'));
  assert.ok(models.indexOf('id="scene-m-selection"') < models.indexOf('id="scene-m-input"'), '模型列在反白翻譯之後');
  function scenario(settings) {
    const nodes = {};
    const calls = { renderInput: 0 };
    const env = {
      tk: tkId, state: { settings, page: 'general' },
      $: (id) => (nodes[id] ||= { id, hidden: true }),
      hasOwn: (o, k) => Object.prototype.hasOwnProperty.call(o, k),
      mdl: (s) => (s && s.models) || {},
      setSwitch() {}, syncNumber() {}, route() {},
      ddScope: { setValue() {} }, ddSide: { setValue() {} },
      renderSelection() {}, renderInput: () => { calls.renderInput++; },
    };
    run({ fns: NEW_FNS.concat('renderWebpage'), vars: NEW_TABLES, env }, 'renderWebpage()');
    return { nodes, calls };
  }
  let r = scenario({ general: {}, models: { selection: 'haiku', subtitles: 'sonnet' }, timeouts: { selection: 30, subtitles: 180 } });
  assert.equal(r.nodes['scene-m-input'].hidden, true);
  assert.equal(r.nodes['row-to-input'].hidden, true);
  assert.equal(r.nodes['scene-m-selection'].hidden, false, '反白翻譯那一列照舊');
  assert.equal(r.calls.renderInput, 1);
  r = scenario(inpPublic());
  assert.equal(r.nodes['scene-m-input'].hidden, false);
  assert.equal(r.nodes['row-to-input'].hidden, false);
});

test('輸入框翻譯：開關、目標語言、快捷鍵、逾時、模型送出的部分更新過得了伺服器驗證（config.js），範圍與 HTML 一致', () => {
  const { INP_SWITCHES, INP_SHORTCUT_OPTIONS } = run({ fns: INP_FNS, vars: ['INP_SWITCHES', 'INP_SHORTCUT_OPTIONS'], env: { tk: tkId } }, '{ INP_SWITCHES, INP_SHORTCUT_OPTIONS }');
  const cfg = inpPublic();
  const want = { 'sw-inp-enabled': 'enabled' };
  // 0.9.6：三下空白的開關列整個拿掉（字樣用拼接，免得這一行自己被全目錄搜尋搜到）
  for (const id of ['sw-inp-' + 'spaces', 'lbl-inp-' + 'spaces']) assert.ok(!HTML.includes(id), `設定頁不留 ${id}`);
  assert.deepEqual(INP_SWITCHES.map((f) => f.id).sort(), Object.keys(want).sort());
  for (const f of INP_SWITCHES) {
    assert.deepEqual(f.patch(true), { input: { [want[f.id]]: true } }, f.id);
    assert.ok(serverAccepts(f.patch(true)) && serverAccepts(f.patch(false)), `${f.id} 的部分更新伺服器不收`);
    assert.equal(f.get(cfg), INP_SAMPLE[want[f.id]], f.id);
    assert.equal(f.get({ general: {} }), undefined, `${f.id} 在舊伺服器設定上要回 undefined、不丟例外`);
    assert.equal(f.section, 'input');
    const tag = markupTag(f.id);
    assert.equal(attrOf(tag, 'role'), 'switch', f.id);
    assert.ok(attrOf(tag, 'aria-labelledby'), `${f.id} 沒有 aria-labelledby`);
  }
  assert.match(mainCode, /INP_SWITCHES\.forEach\(bindSwitch\);/);

  // 快捷鍵：選項的值＝config.js 的 INPUT_SHORTCUTS（順序也相同，預設 Alt+I 在最前面）；只有「不使用」查字典
  assert.deepEqual(INP_SHORTCUT_OPTIONS.map((o) => o.value), [...config.INPUT_SHORTCUTS]);
  for (const o of INP_SHORTCUT_OPTIONS) {
    assert.ok(serverAccepts({ input: { shortcut: o.value } }), o.value);
    if (o.value === 'off') assert.equal(o.key, 'inp.shortcutOff');
    else assert.equal(o.label, o.value, '按鍵名稱三種語言相同');
  }
  assert.ok(!serverAccepts({ input: { shortcut: 'Alt+A' } }), '對照組：網頁翻譯的 Alt+A 伺服器會拒');
  assert.match(mainCode, /save\('input', \{ input: \{ shortcut: v \} \}\)/);
  // 目標語言：與基本設定共用 meta.targetLangs；每個值伺服器都收
  for (const v of config.TARGET_LANGS) assert.ok(serverAccepts({ input: { targetLang: v } }), v);
  assert.ok(!serverAccepts({ input: { targetLang: 'fr' } }));
  assert.match(mainCode, /save\('input', \{ input: \{ targetLang: v \} \}\)/);
  const opts = run({ fns: ['renderInputOptions'], env: {
    state: { meta: { targetLangs: ['en', 'ja'] } }, TARGET_LANG_FALLBACK: ['zh-TW'], INP_SHORTCUT_OPTIONS,
    codeLabel: (p, v) => `${p}${v}`, t: (k) => `t:${k}`,
    ddInpTarget: { setOptions(a) { this.opts = a; } }, ddInpShortcut: { setOptions(a) { this.opts = a; } },
  } }, '(renderInputOptions(), { target: ddInpTarget.opts, shortcut: ddInpShortcut.opts })');
  assert.deepEqual(opts.target, [{ value: 'en', label: 'lang.en' }, { value: 'ja', label: 'lang.ja' }]);
  assert.deepEqual(opts.shortcut.map((o) => o.label), ['Alt+I', 'Alt+K', 'Alt+U', 'Alt+Shift+I', 'Ctrl+Shift+I', 't:inp.shortcutOff']);
  assert.match(extractFn('applyUiLang'), /renderWebpageOptions\(\);\s*renderInputOptions\(\);/);

  // 逾時：NUMBER_FIELDS 裡的一列，上下限與伺服器一致
  const f = run({ vars: ['NUMBER_FIELDS'] }, 'NUMBER_FIELDS').find((x) => x.id === 'in-to-input');
  assert.ok(f, 'NUMBER_FIELDS 缺輸入框翻譯逾時');
  assert.deepEqual(f.patch(45), { timeouts: { input: 45 } });
  assert.ok(serverAccepts(f.patch(f.min)) && serverAccepts(f.patch(f.max)));
  assert.ok(!serverAccepts(f.patch(f.min - 1)) && !serverAccepts(f.patch(f.max + 1)));
  assert.equal(f.get(cfg), config.defaultConfig().timeouts.input);
  const tag = markupTag('in-to-input');
  assert.equal(Number(attrOf(tag, 'min')), f.min);
  assert.equal(Number(attrOf(tag, 'max')), f.max);
  assert.equal(attrOf(tag, 'aria-labelledby'), 'lbl-to-input');

  // 模型：用途清單迴圈組出的部分更新
  for (const m of config.ALLOWED_MODELS || ['haiku', 'sonnet', 'opus']) assert.ok(serverAccepts({ models: { input: m } }), m);
});

test('不使用輸入框翻譯的網站：網站清單元件存到 input.blockedSites（自己的狀態區塊），併入 renderSites()', () => {
  const nodes = {};
  const node = (id) => (nodes[id] ||= {
    id, value: '', hidden: false, children: [], handlers: {},
    addEventListener(ev, fn) { this.handlers[ev] = fn; },
    replaceChildren() { this.children = []; }, appendChild(c) { this.children.push(c); }, focus() {},
  });
  const calls = { save: [], status: [] };
  const env = {
    $: node, state: { settings: inpPublic() },
    el: (tag, cls, text) => ({ tag, text, appendChild() {}, setAttribute() {}, addEventListener() {} }),
    cloneTpl: () => ({}), t: (k) => k, msg: (k) => k,
    setStatus: (section, kind) => calls.status.push([section, kind]),
    save: (section, patchFn) => calls.save.push([section, typeof patchFn === 'function' ? patchFn() : patchFn]),
    SITE_MAX_LEN: 256, SITE_MAX_COUNT: 500,
  };
  const a = mainCode.indexOf('\n  var inputBlockedSiteList = createSiteList({');
  assert.ok(a >= 0, '找不到 inputBlockedSiteList');
  const decl = mainCode.slice(a + 1, mainCode.indexOf('\n  });\n', a) + 6);
  const names = Object.keys(env);
  const src = [extractFn('inputAvailable'), extractFn('inp'), extractFn('createSiteList'), decl].join('\n');
  // eslint-disable-next-line no-new-func
  const list = new Function(...names, `${src}\nreturn inputBlockedSiteList;`)(...names.map((k) => env[k]));
  list.render();
  assert.equal(nodes['inp-site-list'].children.length, 1);
  assert.equal(nodes['inp-site-empty'].hidden, true);
  nodes['inp-site-input'].value = ' y.com ';
  nodes['inp-site-add'].handlers.click();
  assert.deepEqual(calls.save, [['inp-sites', { input: { blockedSites: ['x.com', 'y.com'] } }]]);
  assert.ok(serverAccepts(calls.save[0][1]));
  nodes['inp-site-input'].value = 'x.com';
  nodes['inp-site-add'].handlers.click();
  assert.deepEqual(calls.status, [['inp-sites', 'error']], '重複的網站提示在自己的區塊');
  env.state.settings = { general: {} };
  list.render();
  assert.equal(nodes['inp-site-empty'].hidden, false, '舊伺服器：清單是空的、不丟例外');
  assert.match(extractFn('renderSites'), /blockedSiteList\.render\(\);\s*inputBlockedSiteList\.render\(\);/);
  for (const id of ['inp-site-input', 'inp-site-add', 'inp-site-list', 'inp-site-empty']) markupTag(id);
});

test('輸入框翻譯的版本提示：< 0.8.0 顯示太舊、偵測不到顯示沒裝、>= 0.8.0 隱藏；提示元素在分頁第一張卡片之前', () => {
  const gate = run({ fns: ['validScriptVersion', 'compareVersions', 'scriptGateNotice'], env: { tk: tkId } }, 'scriptGateNotice');
  const INP = { min: '0.8.0', oldKey: 'us.inpGateOld', noneKey: 'us.inpGateNone' };
  for (const old of ['0.7.0', '0_7_9', '0.6.0', '0.7.10']) {
    assert.deepEqual(gate(old, INP), { key: 'us.inpGateOld', vars: { version: old.replace(/_/g, '.') } }, old);
  }
  for (const ok of ['0.8.0', '0_8_0', '0.8.1', '0.10.0', '1.0.0']) assert.equal(gate(ok, INP), null, ok);
  for (const none of ['', 'abc', null, undefined, '0.8']) assert.deepEqual(gate(none, INP), { key: 'us.inpGateNone', vars: null }, JSON.stringify(none));
  assert.match(extractFn('renderScriptGate'), /scriptGateNotice\(attr, \{ min: '0\.8\.0', oldKey: tk\('us\.inpGateOld'\), noneKey: tk\('us\.inpGateNone'\) \}\)/);
  assert.match(extractFn('renderScriptGate'), /\['inp-us-gate', inpGate\]/);
  assert.doesNotMatch(extractFn('renderScriptGate'), /disabled|page-input|nav-input/, '只是提示：不停用、不隱藏任何欄位');
  // 腳本本身的版本號不低於提示的門檻（0.9.0 起寫作輔助另有自己的門檻，見檔尾）
  assert.ok(usInput.compareVersions(usInput.VERSION, '0.8.0') >= 0, usInput.VERSION);
  const tag = markupTag('inp-us-gate');
  assert.match(tag, /\sclass="imt-banner"/);
  assert.match(tag, /\shidden[\s>]/);
  markupTag('inp-us-gate-text');
  const block = markup.slice(markup.indexOf('id="inp-us-gate"'), markup.indexOf('</div>', markup.indexOf('id="inp-us-gate"')));
  const link = block.match(/<a\b[^>]*>/);
  assert.ok(link, 'inp-us-gate 裡要有安裝連結');
  assert.equal(attrOf(link[0], 'href'), '/userscript/translate.user.js');
  assert.equal(attrOf(link[0], 'data-i18n'), 'us.reinstall');
  const page = HTML.slice(HTML.indexOf('id="page-input"'));
  assert.ok(page.indexOf('id="inp-us-gate"') < page.indexOf('class="imt-card"'), '提示要在卡片上方');
});

// ---------------------------------------------------------------------------
// 寫作輔助（settings.write、models.write、timeouts.write；舊伺服器沒有這些鍵時整個藏起來）
// 欄位的範圍與型別以 config.js 為正本：送出的部分更新要真的過得了伺服器的驗證。
// ---------------------------------------------------------------------------

const WRT_FNS = ['writeAvailable', 'wrt'];
const WRT_SAMPLE = { enabled: false, shortcut: 'Alt+J', targetLang: 'ja', tone: 'formal', thinking: false, blockedSites: ['x.com'] };
const wrtPublic = (write = WRT_SAMPLE) => config.toPublicSettings({ ...config.defaultConfig(), write });
const WRT_UI_KEYS = [
  'nav.write', 'task.write', 'conn.toWriteTitle', 'us.wrtGateOld', 'us.wrtGateNone',
  'wrt.title', 'wrt.desc', 'wrt.enabledTitle', 'wrt.enabledDesc', 'wrt.shortcutTitle', 'wrt.shortcutDesc', 'wrt.shortcutOff',
  'wrt.targetTitle', 'wrt.targetDesc', 'wrt.targetAuto', 'wrt.toneTitle', 'wrt.toneDesc', 'wrt.toneNeutral', 'wrt.toneFormal', 'wrt.toneCasual',
  'wrt.thinkingTitle', 'wrt.thinkingDesc', 'wrt.howTitle', 'wrt.howDesc', 'wrt.replyTitle', 'wrt.replyDesc', 'wrt.insertTitle', 'wrt.insertDesc',
  'wrt.sitesTitle', 'wrt.sitesDesc', 'wrt.sitesEmpty',
];

test('寫作輔助：字典三語都有新鍵；每個 write.*、models.write、timeouts.write 都有 field.* 與 detail.*（清單取自 config.js）', () => {
  for (const k of WRT_UI_KEYS) {
    for (const lang of LANGS) assert.ok(typeof I18N[lang][k] === 'string' && I18N[lang][k].trim(), `${lang} 缺 ${k}`);
  }
  const paths = [...leafPaths(config.defaultConfig().write, 'write'), 'models.write', 'timeouts.write'];
  assert.ok(paths.includes('write.shortcut') && paths.includes('write.thinking') && paths.includes('write.blockedSites'), '葉節點清單解析可能壞了');
  for (const p of paths) {
    assert.ok(KEYS.includes(`field.${p}`), `缺 field.${p}`);
    assert.ok(KEYS.includes(`detail.${p}`), `缺 detail.${p}`);
  }
  for (const k of ['field.write', 'detail.write.blockedSites[*]']) assert.ok(KEYS.includes(k), k);
  const env = { I18N, uiLang: 'zh-TW', hasOwn: (o, k) => Object.prototype.hasOwnProperty.call(o, k) };
  const formatDetail = run({ fns: ['hasKey', 't', 'fieldLabel', 'formatDetail'], env }, 'formatDetail');
  assert.equal(formatDetail({ path: 'write.shortcut', message: 'x' }), '寫作輔助的快速鍵：必須是可用的選項');
  assert.equal(formatDetail({ path: 'write.blockedSites[2]', message: 'x' }), '不使用寫作輔助的網站：必須是非空字串，長度不可超過 256 個字元');
  assert.equal(formatDetail({ path: 'write.targetLang', message: 'x' }), '寫作輔助的預設輸出語言：必須是可用的語言');
  assert.equal(formatDetail({ path: 'timeouts.write', message: 'x' }), '寫作輔助逾時：必須是 1 到 3600 之間的整數');
  assert.equal(formatDetail({ path: 'models.write', message: 'x' }), '寫作輔助模型：必須是可用的模型');
});

test('寫作輔助：介面文字——思考開關寫明預設開與快多少；可排版的輸入框不能插入只能複製；回覆別人的兩種流程；自動判斷的規則；寫明送給誰、不存檔；不寫技術名詞', () => {
  const want = {
    'zh-TW': { think: '寫作重品質，預設開；關掉約快 1–3 秒。模型選 Haiku 又開思考會很慢，常要 10–30 秒', rich: /可排版的輸入框（例如 Gmail、X 的回覆框）不能插入，只能複製/, flow1: /反白對方的話 → 按快速鍵 → 產生 → 複製 → 貼到回覆框/, flow2: /在回覆框裡按快速鍵 → 把對方的話貼進參考內容 → 產生 → 插入/, auto: [/潤飾用草稿的語言/, /回覆對方用對方的語言/, /草稿是中文就翻成英文/, /台灣繁體中文/] },
    en: { think: /on by default.*1–3 seconds faster/, rich: /Rich text boxes \(such as the reply boxes in Gmail or X\) can't be inserted into, only copied to/, flow1: /select their message → press the shortcut → Generate → Copy → paste into the reply box/, flow2: /press the shortcut in the reply box → paste their message into the reference → Generate → Insert/, auto: [/Polish keeps the draft's language/, /reply in the other person's language/, /Chinese into English/, /Traditional Chinese \(Taiwan\)/] },
    ja: { think: /既定でオン.*1～3 秒ほど速く/, rich: /書式を付けられる入力欄（Gmail や X の返信欄など）には挿入できず、コピーだけ/, flow1: /相手の文を選択 → ショートカットキー → 生成 → コピー → 返信欄に貼り付け/, flow2: /返信欄でショートカットキー → 相手の文を参考内容に貼り付け → 生成 → 挿入/, auto: [/推敲は下書きと同じ言語/, /相手の言語で返信/, /中国語なら英語/, /台湾の繁体字中国語/] },
  };
  for (const lang of LANGS) {
    const d = I18N[lang];
    const w = want[lang];
    if (typeof w.think === 'string') assert.equal(d['wrt.thinkingDesc'], `${w.think}。`);
    else assert.match(d['wrt.thinkingDesc'], w.think, `${lang} 思考開關`);
    assert.match(d['wrt.insertDesc'], w.rich, `${lang} 可排版的輸入框只能複製`);
    assert.match(d['wrt.insertDesc'], /Ctrl\+Z/, `${lang} 插入後可復原`);
    assert.match(d['wrt.replyDesc'], w.flow1, `${lang} 流程一`);
    assert.match(d['wrt.replyDesc'], w.flow2, `${lang} 流程二`);
    for (const re of w.auto) assert.match(d['wrt.targetDesc'], re, `${lang} 自動判斷的規則`);
    assert.match(d['wrt.enabledDesc'], /AI/, `${lang} 寫明送給誰`);
    assert.match(d['wrt.howDesc'], /Alt\+W/, `${lang} 寫明預設快速鍵`);
    assert.match(d['wrt.howDesc'], /6000/, `${lang} 參考內容上限`);
    assert.match(d['wrt.howDesc'], /Ctrl\+Enter/);
    for (const k of ['us.wrtGateOld', 'us.wrtGateNone']) assert.match(d[k], /0\.9\.0/, `${lang} ${k} 要寫明 0.9.0`);
    assert.deepEqual(placeholders(d['us.wrtGateOld']), ['{version}']);
    assert.deepEqual(placeholders(d['us.wrtGateNone']), []);
    for (const k of WRT_UI_KEYS) {
      assert.doesNotMatch(d[k], /contenteditable|execCommand|setter|token|blockedSites|targetLang|keyCode|MAX_THINKING|\bIME\b|shadow/i, `${lang} ${k} 不寫技術名詞`);
    }
    // 快速鍵與語氣的文字和腳本面板上的一致（使用者在兩邊看到同一個名稱）
    assert.equal(d['wrt.toneFormal'], require(path.join(__dirname, '..', 'userscript', 'translate.user.js')).MESSAGES[lang].wrtToneFormal);
  }
});

test('寫作輔助：側欄項目在「基礎功能」群組、輸入框翻譯下方；側欄項目與分頁一開始都是隱藏的；PAGES 不變、ALL_PAGES 多了 write', () => {
  const nav = markupTag('nav-write');
  assert.equal(attrOf(nav, 'href'), '#write');
  assert.equal(attrOf(nav, 'data-page'), 'write');
  assert.match(nav, /\shidden[\s>]/);
  const group = markup.match(/<div class="imt-nav-group">(?:(?!<div class="imt-nav-group">)[\s\S])*?data-i18n="nav\.groupBasic"[\s\S]*?<\/div>/);
  assert.ok(group);
  const iInp = group[0].indexOf('id="nav-input"');
  const iWrt = group[0].indexOf('id="nav-write"');
  assert.ok(iInp >= 0 && iWrt > iInp, '寫作輔助要在基礎功能群組、輸入框翻譯的下方');
  const page = markupTag('page-write');
  assert.match(page, /\shidden[\s>]/);
  assert.equal(attrOf(page, 'data-page'), 'write');
  assert.deepEqual(run({ vars: ['PAGES'] }, 'PAGES'), ['general', 'subtitles', 'models', 'env', 'server']);
  assert.ok(run({ vars: ['PAGES', 'ALL_PAGES'] }, 'ALL_PAGES').includes('write'));
  for (const id of ['st-write', 'st-wrt-sites', 'slot-wrt-shortcut', 'slot-wrt-target', 'slot-wrt-tone', 'lbl-wrt-shortcut', 'lbl-wrt-target', 'lbl-wrt-tone',
    'row-wrt-how', 'row-wrt-reply', 'row-wrt-insert']) markupTag(id);
  assert.ok(markup.includes('<symbol id="i-write"'), '圖示');
  // 卡片裡的順序：啟用 → 快速鍵 → 預設輸出語言 → 預設語氣 → 思考開關 → 用法說明
  const card = HTML.slice(HTML.indexOf('id="h-wrt"'), HTML.indexOf('id="st-write"'));
  const order = ['sw-wrt-enabled', 'slot-wrt-shortcut', 'slot-wrt-target', 'slot-wrt-tone', 'sw-wrt-thinking', 'row-wrt-how', 'row-wrt-reply', 'row-wrt-insert'].map((id) => card.indexOf(`id="${id}"`));
  assert.ok(order.every((x, i) => x >= 0 && (i === 0 || x > order[i - 1])), JSON.stringify(order));
  assert.equal(attrOf(markupTag('sw-wrt-thinking'), 'aria-labelledby'), 'lbl-wrt-thinking');
});

test('寫作輔助：舊伺服器（沒有 settings.write）時 #write 落在基本設定；新伺服器時可以進入，其他分頁照常', () => {
  const { resolvePage, writeAvailable } = run(
    { vars: ['PAGES'], fns: ['subtitlesAvailable', ...NEW_FNS, ...SEL_FNS, ...INP_FNS, ...WRT_FNS, 'resolvePage'] },
    '{ resolvePage, writeAvailable }',
  );
  for (const s of [null, undefined, { general: {} }, { write: null }, { write: [] }, { write: 'yes' }, { write: true }, inpPublic()]) {
    if (s && s.write && typeof s.write === 'object' && !Array.isArray(s.write)) continue;
    assert.equal(writeAvailable(s), false, JSON.stringify(s));
    assert.equal(resolvePage('#write', s), 'general', JSON.stringify(s));
  }
  const old = { general: {}, input: INP_SAMPLE };
  assert.equal(resolvePage('#write', old), 'general', '有輸入框翻譯、沒有寫作輔助的伺服器');
  assert.equal(resolvePage('#input', old), 'input');
  const fresh = wrtPublic();
  assert.equal(writeAvailable(fresh), true);
  assert.equal(resolvePage('#write', fresh), 'write');
  assert.equal(resolvePage('#input', fresh), 'input');
  assert.equal(resolvePage('#nope', fresh), 'general');
});

test('寫作輔助：renderWrite() 依伺服器有沒有 settings.write 藏／顯側欄、分頁、模型列、逾時列（正在看這頁時轉回基本設定），新伺服器時畫上目前的值；存檔後與初次載入都會呼叫', () => {
  function scenario(settings, page) {
    const nodes = { 'nav-write': { hidden: true }, 'page-write': { hidden: false }, 'scene-m-write': { hidden: true }, 'row-to-write': { hidden: true },
      'sw-wrt-thinking': { id: 'sw-wrt-thinking', disabled: false }, 'wrt-thinking-na-google': { hidden: true }, 'wrt-google-note': { hidden: true } };
    const switches = {};
    const calls = { route: 0 };
    const dd = () => ({ value: 'unset', setValue(v) { this.value = v; } });
    const env = {
      tk: tkId, state: { settings, page }, $: (id) => nodes[id] || { id },
      hasOwn: (o, k) => Object.prototype.hasOwnProperty.call(o, k),
      mdl: (s) => (s && s.models) || {},
      setSwitch: (btn, on) => { switches[btn.id] = on; },
      route: () => { calls.route++; },
      ddWrtShortcut: dd(), ddWrtTarget: dd(), ddWrtTone: dd(),
    };
    run({ fns: [...WRT_FNS, 'renderWrite', 'markThinkingNA'], vars: ['WRT_SWITCHES'], env }, 'renderWrite()');
    return { nodes, switches, calls, env };
  }
  let r = scenario({ general: {}, input: INP_SAMPLE, models: { input: 'haiku' }, timeouts: { input: 30 } }, 'write');
  for (const id of ['nav-write', 'page-write', 'scene-m-write', 'row-to-write']) assert.equal(r.nodes[id].hidden, true, id);
  assert.equal(r.calls.route, 1);
  assert.deepEqual(r.switches, {}, '舊伺服器不碰寫作輔助欄位');
  assert.equal(r.env.ddWrtShortcut.value, 'unset');
  r = scenario({ general: {} }, 'models');
  assert.equal(r.calls.route, 0);
  r = scenario(wrtPublic(), 'general');
  for (const id of ['nav-write', 'scene-m-write', 'row-to-write']) assert.equal(r.nodes[id].hidden, false, id);
  assert.equal(r.calls.route, 0);
  assert.deepEqual(r.switches, { 'sw-wrt-enabled': false, 'sw-wrt-thinking': false });
  assert.equal(r.env.ddWrtShortcut.value, 'Alt+J');
  assert.equal(r.env.ddWrtTarget.value, 'ja');
  assert.equal(r.env.ddWrtTone.value, 'formal');
  r = scenario(wrtPublic(config.defaultConfig().write), 'write');
  assert.deepEqual(r.switches, { 'sw-wrt-enabled': true, 'sw-wrt-thinking': true }, '預設：啟用、思考開');
  assert.equal(r.env.ddWrtShortcut.value, 'Alt+W');
  assert.equal(r.env.ddWrtTarget.value, 'auto');
  assert.equal(r.env.ddWrtTone.value, 'neutral');
  assert.deepEqual([r.nodes['sw-wrt-thinking'].disabled, r.nodes['wrt-thinking-na-google'].hidden, r.nodes['wrt-google-note'].hidden], [false, true, true], 'Claude：思考開關可用、沒有 Google 說明');
  // 寫作選了 Google 翻譯（plans/yakuru-google-all-tasks.md 步驟 5）：思考開關灰掉＋「不適用」、頁首說明只能用「翻譯」
  r = scenario({ ...wrtPublic(config.defaultConfig().write), models: { ...config.defaultConfig().models, write: 'google' } }, 'write');
  assert.deepEqual([r.nodes['sw-wrt-thinking'].disabled, r.nodes['wrt-thinking-na-google'].hidden, r.nodes['wrt-google-note'].hidden], [true, false, false], 'Google：灰掉＋兩個說明');
  assert.equal(attrOf(markupTag('wrt-google-note'), 'role'), 'status');
  assert.match(markup, /id="wrt-google-note"[^>]*hidden>[\s\S]*?<span data-i18n="wrt\.googleOnly"><\/span>/);
  assert.match(markupTag('wrt-thinking-na-google'), /\shidden[\s>]/);
  assert.equal(attrOf(markupTag('wrt-thinking-na-google'), 'data-i18n'), 'google.thinkingNA');
  assert.equal(run({ fns: [...WRT_FNS, 'renderWrite'], vars: ['WRT_SWITCHES'], env: { tk: tkId, state: { settings: null } } }, 'renderWrite()'), undefined, '還沒載入：不動');
  // 存檔後與初次載入都在 renderWebpage() 之後呼叫（renderWebpage() 本身不動）
  assert.match(extractFn('save'), /renderAll\(\); renderWebpage\(\); renderWrite\(\);/);
  assert.match(loadSrc(), /renderWebpage\(\);[^\n]*\n\s*renderWrite\(\);/);
  assert.match(extractFn('applyUiLang'), /renderInputOptions\(\);\s*renderWriteOptions\(\);/);
  for (const id of ['scene-m-write', 'row-to-write']) assert.match(markupTag(id), /\shidden[\s>]/);
  const models = HTML.slice(HTML.indexOf('id="page-models"'), HTML.indexOf('id="page-server"'));
  assert.ok(models.indexOf('id="scene-m-input"') < models.indexOf('id="scene-m-write"'), '模型列在輸入框翻譯之後');
  const server = HTML.slice(HTML.indexOf('id="page-server"'), HTML.indexOf('id="h-cache"'));
  assert.ok(server.indexOf('id="in-to-input"') < server.indexOf('id="in-to-write"'), '逾時列在伺服器頁、輸入框翻譯之後');
});

test('寫作輔助：開關、快速鍵、輸出語言、語氣、逾時、模型送出的部分更新過得了伺服器驗證（config.js），選項與 config.js 一致、範圍與 HTML 一致', () => {
  const T2 = run({ fns: WRT_FNS, vars: ['WRT_SWITCHES', 'WRT_SHORTCUT_OPTIONS', 'WRT_TONE_OPTIONS'], env: { tk: tkId } }, '{ WRT_SWITCHES, WRT_SHORTCUT_OPTIONS, WRT_TONE_OPTIONS }');
  const cfg = wrtPublic();
  const want = { 'sw-wrt-enabled': 'enabled', 'sw-wrt-thinking': 'thinking' };
  assert.deepEqual(T2.WRT_SWITCHES.map((f) => f.id).sort(), Object.keys(want).sort());
  for (const f of T2.WRT_SWITCHES) {
    assert.deepEqual(f.patch(true), { write: { [want[f.id]]: true } }, f.id);
    assert.ok(serverAccepts(f.patch(true)) && serverAccepts(f.patch(false)), `${f.id} 的部分更新伺服器不收`);
    assert.equal(f.get(cfg), WRT_SAMPLE[want[f.id]], f.id);
    assert.equal(f.get({ general: {} }), undefined, `${f.id} 在舊伺服器設定上要回 undefined`);
    assert.equal(f.section, 'write');
    const tag = markupTag(f.id);
    assert.equal(attrOf(tag, 'role'), 'switch');
    assert.ok(attrOf(tag, 'aria-labelledby'));
  }
  assert.match(mainCode, /WRT_SWITCHES\.forEach\(bindSwitch\);/);
  // 快速鍵：選項的值＝config.js 的 WRITE_SHORTCUTS（順序也相同）；只有「不使用」查字典
  assert.deepEqual(T2.WRT_SHORTCUT_OPTIONS.map((o) => o.value), [...config.WRITE_SHORTCUTS]);
  for (const o of T2.WRT_SHORTCUT_OPTIONS) {
    assert.ok(serverAccepts({ write: { shortcut: o.value } }), o.value);
    if (o.value === 'off') assert.equal(o.key, 'wrt.shortcutOff');
    else assert.equal(o.label, o.value);
  }
  assert.ok(!serverAccepts({ write: { shortcut: 'Alt+E' } }), '對照組：Alt+E 伺服器會拒');
  assert.match(mainCode, /save\('write', \{ write: \{ shortcut: v \} \}\)/);
  // 語氣：＝config.js 的 WRITE_TONES
  assert.deepEqual(T2.WRT_TONE_OPTIONS.map((o) => o.value), [...config.WRITE_TONES]);
  for (const o of T2.WRT_TONE_OPTIONS) assert.ok(serverAccepts({ write: { tone: o.value } }), o.value);
  assert.match(mainCode, /save\('write', \{ write: \{ tone: v \} \}\)/);
  // 輸出語言：「自動判斷」＋ meta.targetLangs；合起來＝config.js 的 WRITE_TARGET_LANGS
  const opts = run({ fns: ['renderWriteOptions'], env: {
    state: { meta: { targetLangs: config.TARGET_LANGS } }, TARGET_LANG_FALLBACK: ['zh-TW'],
    WRT_SHORTCUT_OPTIONS: T2.WRT_SHORTCUT_OPTIONS, WRT_TONE_OPTIONS: T2.WRT_TONE_OPTIONS,
    codeLabel: (p, v) => `${p}${v}`, t: (k) => `t:${k}`,
    ddWrtShortcut: { setOptions(a) { this.opts = a; } }, ddWrtTarget: { setOptions(a) { this.opts = a; } }, ddWrtTone: { setOptions(a) { this.opts = a; } },
  } }, '(renderWriteOptions(), { shortcut: ddWrtShortcut.opts, target: ddWrtTarget.opts, tone: ddWrtTone.opts })');
  assert.deepEqual(opts.target.map((o) => o.value), [...config.WRITE_TARGET_LANGS]);
  assert.equal(opts.target[0].label, 't:wrt.targetAuto');
  assert.equal(opts.target[1].label, `lang.${config.TARGET_LANGS[0]}`);
  for (const o of opts.target) assert.ok(serverAccepts({ write: { targetLang: o.value } }), o.value);
  assert.deepEqual(opts.shortcut.map((o) => o.label), ['Alt+W', 'Alt+J', 'Alt+Shift+W', 't:wrt.shortcutOff']);
  assert.deepEqual(opts.tone.map((o) => o.label), ['t:wrt.toneNeutral', 't:wrt.toneFormal', 't:wrt.toneCasual']);
  assert.match(mainCode, /save\('write', \{ write: \{ targetLang: v \} \}\)/);
  // 逾時：NUMBER_FIELDS 裡的一列，上下限與伺服器一致
  const f = run({ vars: ['NUMBER_FIELDS'] }, 'NUMBER_FIELDS').find((x) => x.id === 'in-to-write');
  assert.ok(f, 'NUMBER_FIELDS 缺寫作輔助逾時');
  assert.deepEqual(f.patch(90), { timeouts: { write: 90 } });
  assert.ok(serverAccepts(f.patch(f.min)) && serverAccepts(f.patch(f.max)));
  assert.ok(!serverAccepts(f.patch(f.min - 1)) && !serverAccepts(f.patch(f.max + 1)));
  assert.equal(f.get(cfg), config.defaultConfig().timeouts.write);
  const tag = markupTag('in-to-write');
  assert.equal(Number(attrOf(tag, 'min')), f.min);
  assert.equal(Number(attrOf(tag, 'max')), f.max);
  assert.equal(attrOf(tag, 'aria-labelledby'), 'lbl-to-write');
  // 模型：用途清單迴圈組出的部分更新
  for (const m of config.ALLOWED_MODELS || ['haiku', 'sonnet', 'opus']) assert.ok(serverAccepts({ models: { write: m } }), m);
});

test('不使用寫作輔助的網站：網站清單元件存到 write.blockedSites（自己的狀態區塊），併入 renderSites()', () => {
  const nodes = {};
  const node = (id) => (nodes[id] ||= {
    id, value: '', hidden: false, children: [], handlers: {},
    addEventListener(ev, fn) { this.handlers[ev] = fn; },
    replaceChildren() { this.children = []; }, appendChild(c) { this.children.push(c); }, focus() {},
  });
  const calls = { save: [], status: [] };
  const env = {
    $: node, state: { settings: wrtPublic() },
    el: (tag, cls, text) => ({ tag, text, appendChild() {}, setAttribute() {}, addEventListener() {} }),
    cloneTpl: () => ({}), t: (k) => k, msg: (k) => k,
    setStatus: (section, kind) => calls.status.push([section, kind]),
    save: (section, patchFn) => calls.save.push([section, typeof patchFn === 'function' ? patchFn() : patchFn]),
    SITE_MAX_LEN: 256, SITE_MAX_COUNT: 500,
  };
  const a = mainCode.indexOf('\n  var writeBlockedSiteList = createSiteList({');
  assert.ok(a >= 0, '找不到 writeBlockedSiteList');
  const decl = mainCode.slice(a + 1, mainCode.indexOf('\n  });\n', a) + 6);
  const names = Object.keys(env);
  const src = [extractFn('writeAvailable'), extractFn('wrt'), extractFn('createSiteList'), decl].join('\n');
  // eslint-disable-next-line no-new-func
  const list = new Function(...names, `${src}\nreturn writeBlockedSiteList;`)(...names.map((k) => env[k]));
  list.render();
  assert.equal(nodes['wrt-site-list'].children.length, 1);
  assert.equal(nodes['wrt-site-empty'].hidden, true);
  nodes['wrt-site-input'].value = ' y.com ';
  nodes['wrt-site-add'].handlers.click();
  assert.deepEqual(calls.save, [['wrt-sites', { write: { blockedSites: ['x.com', 'y.com'] } }]]);
  assert.ok(serverAccepts(calls.save[0][1]));
  nodes['wrt-site-input'].value = 'x.com';
  nodes['wrt-site-add'].handlers.click();
  assert.deepEqual(calls.status, [['wrt-sites', 'error']], '重複的網站提示在自己的區塊');
  env.state.settings = { general: {} };
  list.render();
  assert.equal(nodes['wrt-site-empty'].hidden, false, '舊伺服器：清單是空的、不丟例外');
  assert.match(extractFn('renderSites'), /inputBlockedSiteList\.render\(\);\s*writeBlockedSiteList\.render\(\);/);
  for (const id of ['wrt-site-input', 'wrt-site-add', 'wrt-site-list', 'wrt-site-empty']) markupTag(id);
});

test('寫作輔助的版本提示：< 0.9.0 顯示太舊、偵測不到顯示沒裝、>= 0.9.0 隱藏；跟著 renderUserscript() 重畫；提示元素在分頁第一張卡片之前；腳本本身不低於 0.9.0', () => {
  function scenario(attr) {
    const nodes = { 'wrt-us-gate': { hidden: true }, 'wrt-us-gate-text': { textContent: '' } };
    const env = {
      tk: tkId, t: (k, v) => (v ? `${k}|${JSON.stringify(v)}` : k), $: (id) => nodes[id], state: {},
      document: { documentElement: { getAttribute: (n) => (n === 'data-imt-userscript' ? attr : null) } },
    };
    run({ fns: ['validScriptVersion', 'compareVersions', 'scriptGateNotice', 'renderWriteGate'], env }, 'renderWriteGate()');
    return nodes['wrt-us-gate'].hidden ? null : nodes['wrt-us-gate-text'].textContent;
  }
  for (const old of ['0.8.0', '0_8_9', '0.7.0', '0.8.10']) assert.equal(scenario(old), `us.wrtGateOld|${JSON.stringify({ version: old.replace(/_/g, '.') })}`, old);
  for (const ok of ['0.9.0', '0_9_0', '0.9.1', '0.10.0', '1.0.0']) assert.equal(scenario(ok), null, ok);
  for (const none of ['', 'abc', null, '0.9']) assert.equal(scenario(none), 'us.wrtGateNone', JSON.stringify(none));
  assert.match(extractFn('renderUserscript'), /renderScriptGate\(\);\s*renderWriteGate\(\);/);
  assert.doesNotMatch(extractFn('renderWriteGate'), /disabled|page-write|nav-write/, '只是提示：不停用、不隱藏任何欄位');
  assert.ok(usInput.compareVersions(usInput.VERSION, '0.9.0') >= 0, `腳本本身的版本號不低於寫作輔助的門檻：${usInput.VERSION}`);
  assert.equal(scenario(usInput.VERSION), null, '裝的是這支腳本時不顯示提示');
  const tag = markupTag('wrt-us-gate');
  assert.match(tag, /\sclass="imt-banner"/);
  assert.match(tag, /\shidden[\s>]/);
  markupTag('wrt-us-gate-text');
  const block = markup.slice(markup.indexOf('id="wrt-us-gate"'), markup.indexOf('</div>', markup.indexOf('id="wrt-us-gate"')));
  const link = block.match(/<a\b[^>]*>/);
  assert.ok(link);
  assert.equal(attrOf(link[0], 'href'), '/userscript/translate.user.js');
  assert.equal(attrOf(link[0], 'data-i18n'), 'us.reinstall');
  const page = HTML.slice(HTML.indexOf('id="page-write"'));
  assert.ok(page.indexOf('id="wrt-us-gate"') < page.indexOf('class="imt-card"'), '提示要在卡片上方');
});

// ---------------------------------------------------------------------------
// 0.9.3 G3（模型選單順序）、G4（Haiku 開思考很慢的提醒）
// ---------------------------------------------------------------------------

// 用設定頁真的 renderOptions() 與 MODEL_LABELS 畫模型下拉，回傳每個下拉拿到的選項
// 模型下拉的選項與值（renderModelOptions）用到的函式
const MODEL_OPT_FNS = ['renderModelOptions', 'modelOptions', 'modelValue', 'modelPatch', 'plamoSelectable', 'plamoTaskList', 'plamoFound', 'plamoFilesFound', 'liveAvailable', 'lv', 'mdl', 'renderPlamoSize', 'plamoSizeOptions', 'renderPlamoParallel',
  'plamoUsable', 'gateMissing', 'compAvailable', 'renderGoogleNote', 'imageAvailable', 'img', 'mangaLocalInstalled', 'imgTranslatorOptions', 'renderMangaGate'];
// 元件沒裝時變灰（A128）用到的表
const GATE_VARS = ['GATE_NEEDS', 'GATE_PLAMO_MODELS'];
const gateEnv = () => ({ ...run({ vars: GATE_VARS }, `{ ${GATE_VARS.join(', ')} }`), hasOwn: (o, k) => Object.prototype.hasOwnProperty.call(o, k) });
// 選項 → [值, 文字]（變灰的多一個 'disabled'）
const optRow = (o) => (o.disabled ? [o.value, o.label.replace(/^<|>$/g, ''), 'disabled'] : [o.value, o.label.replace(/^<|>$/g, '')]);
function modelOptionsFor(meta, { settings, plamoStatus = null, liveStatus = null, comp = null } = {}) {
  const head = '  function renderOptions() {';
  const a = mainCode.indexOf(head);
  assert.ok(a >= 0, '找不到 renderOptions()，解析可能壞了');
  const b = mainCode.indexOf('\n  }\n', a);
  const src = [mainCode.slice(a, b + 4), ...MODEL_OPT_FNS.map(extractFn)].join('\n');
  const fake = () => ({ got: null, value: null, setOptions(o) { this.got = o; }, setValue(v) { this.value = v; } });
  const tasks = Object.keys(config.defaultConfig().models);
  const modelDropdowns = Object.fromEntries(tasks.map((k) => [k, fake()]));
  const nodes = { 'm-plamo-note': { hidden: true }, 'm-google-note': { hidden: true, textContent: '' }, 'm-google-limits': { hidden: true, textContent: '' }, 'row-m-plamo-size': { hidden: true }, 'm-plamo-size-override': { hidden: true },
    'm-plamo-size-gate': { hidden: true }, 'row-m-plamo-parallel': { hidden: true }, 'm-plamo-parallel-actual': { hidden: true, textContent: '' },
    'm-img-gate': { hidden: true, warn: null, classList: { toggle(c, on) { assert.equal(c, 'imt-row-warn'); nodes['m-img-gate'].warn = on; } } }, 'm-img-gate-tip': {}, 'm-img-gate-missing': {}, 'm-img-experimental': { hidden: true } };
  const env = {
    ...gateEnv(), renderVram() {}, // 顯示卡記憶體卡片另有測試
    state: { meta, settings, plamoStatus, liveStatus, comp }, uiLang: 'zh-TW', UI_LANGS: LANGS,
    TARGET_LANG_FALLBACK: ['zh-TW'], MODEL_LABELS: run({ vars: ['MODEL_LABELS'] }, 'MODEL_LABELS'), THEME_OPTIONS: [], ORDER_OPTIONS: [],
    ddTarget: fake(), ddUiLang: fake(), ddTheme: fake(), ddOrder: fake(), modelDropdowns,
    PLAMO_SIZES: run({ vars: ['PLAMO_SIZES'] }, 'PLAMO_SIZES'), ddPlamoSize: { ...fake(), setDisabled() {} }, // 模型大小下拉（renderModelOptions 一起重畫；行為見 plamo-size.test.js）
    PLAMO_PARALLEL: run({ vars: ['PLAMO_PARALLEL'] }, 'PLAMO_PARALLEL'), ddPlamoParallel: fake(), // 同時翻幾段下拉（行為見 plamo-parallel.test.js）
    codeLabel: (p, v) => p + v, t: (k, vars) => (vars ? `<${k}|${Object.entries(vars).map(([n, v]) => `${n}=${v}`).join('|')}>` : `<${k}>`), tk: tkId, $: (id) => nodes[id],
  };
  const names = Object.keys(env);
  // eslint-disable-next-line no-new-func
  new Function(...names, `${src}\nrenderOptions();`)(...names.map((k) => env[k]));
  const out = Object.fromEntries(tasks.map((k) => [k, modelDropdowns[k].got.map(optRow)]));
  Object.defineProperty(out, '_values', { value: Object.fromEntries(tasks.map((k) => [k, modelDropdowns[k].value])) });
  Object.defineProperty(out, '_raw', { value: Object.fromEntries(tasks.map((k) => [k, modelDropdowns[k].got])) });
  Object.defineProperty(out, '_note', { value: nodes['m-plamo-note'].hidden });
  Object.defineProperty(out, '_googleNote', { value: nodes['m-google-note'].hidden });
  Object.defineProperty(out, '_googleNoteText', { value: nodes['m-google-note'].textContent });
  Object.defineProperty(out, '_imgGate', { value: nodes['m-img-gate'].hidden ? null : [nodes['m-img-gate'].warn, ...['tip', 'missing'].filter((k) => !nodes[`m-img-gate-${k}`].hidden)] });
  Object.defineProperty(out, '_imgExperimental', { value: !nodes['m-img-experimental'].hidden });
  Object.defineProperty(out, '_googleLimits', { value: nodes['m-google-limits'].hidden ? null : nodes['m-google-limits'].textContent });
  return out;
}

test('模型分頁沒有 Google 金鑰欄位（plans/imt-lite-google-pa.md 拿掉使用者自填金鑰）：頁面、程式、三語文字都沒有；設定裡殘留 google 區塊也照常畫模型下拉', () => {
  assert.ok(!/m-google-key/.test(markup), '頁面沒有金鑰區塊');
  assert.ok(!/m-google-key|renderGoogleKey|saveGoogleKey|apiKey/.test(mainCode), '程式沒有金鑰的讀寫');
  for (const lang of LANGS) assert.deepEqual(Object.keys(I18N[lang]).filter((k) => /^google\.key/.test(k)), [], lang);
  const base = config.defaultConfig();
  const meta = { allowedModels: ['opus', 'sonnet', 'haiku'], plamoTasks: [], googleTasks: ['webpage'] };
  const out = modelOptionsFor(meta, { settings: { ...config.toPublicSettings(base), google: { apiKeySet: true } } });
  assert.ok(out.webpage.some((o) => o[0] === 'google'));
});

test('模型分頁的 Google 選項（plans/imt-lite-google.md）：meta.googleTasks 列出的用途（只有網頁）多一個「Google 翻譯」，其他用途沒有（圖片看 image.translator，另有測試）；舊伺服器沒有這個鍵 → 不列；網頁選了 google 才顯示送到 Google 的說明', () => {
  const base = config.defaultConfig();
  const meta = { allowedModels: ['opus', 'sonnet', 'haiku'], plamoTasks: [], googleTasks: ['webpage'] };
  const on = modelOptionsFor(meta, { settings: { ...base, models: { ...base.models, webpage: 'google' } } });
  assert.deepEqual(on.webpage.map((o) => o[0]), ['opus', 'sonnet', 'haiku', 'google']);
  assert.equal(on.webpage[3][1], 'model.google');
  for (const task of Object.keys(base.models)) if (task !== 'webpage' && task !== 'image') assert.ok(!on[task].some((o) => o[0] === 'google'), task);
  assert.equal(on._values.webpage, 'google');
  assert.equal(on._googleNote, false, '選了 google：顯示說明');
  const off = modelOptionsFor(meta, { settings: base });
  assert.equal(off._googleNote, true, '沒選 google：不顯示');
  const old = modelOptionsFor({ allowedModels: ['opus', 'sonnet', 'haiku'], plamoTasks: [] }, { settings: base });
  assert.ok(!old.webpage.some((o) => o[0] === 'google'), '舊伺服器：不列');
  assert.ok(config.validateSettings({ ...base, token: 't'.repeat(64), models: { ...base.models, webpage: 'google' } }).errors.length === 0, '送出的值過得了伺服器驗證');
});

test('模型分頁的 Google 說明（models.googleNote）如實寫「先走公開金鑰端點、失敗退回免費端點」，保留非官方、限流或失效、自動翻譯也送、代理連不上、詞彙表與思考開關不適用；三語都不寫出金鑰', () => {
  const { PA_API_KEY } = require('../google-translate');
  const expect = {
    'zh-TW': ['公開金鑰端點', '退回免費端點', '非官方', '限流或失效', '自動翻譯的網站也會送', '代理伺服器', '詞彙表與思考開關不適用'],
    en: ['public-key endpoint', 'falls back to the free endpoint', 'unofficial', 'rate-limited or stop working', 'translate automatically are sent too', 'proxy', "glossary and the thinking switch don't apply"],
    ja: ['公開キーのエンドポイント', '無料エンドポイントに切り替え', '非公式', '制限されたり使えなくなったり', '自動翻訳のサイトも送られます', 'プロキシ', '用語集と思考のスイッチは使われません'],
  };
  for (const lang of LANGS) {
    const s = I18N[lang]['models.googleNote'];
    assert.equal(typeof s, 'string', lang);
    for (const part of expect[lang]) assert.ok(s.includes(part), `${lang} 缺「${part}」`);
    assert.ok(!/非官方的免費端點|an unofficial free endpoint|非公式の無料エンドポイントのため/.test(s), `${lang} 還是舊說法`);
    assert.deepEqual(s.match(/\{\w+\}/g), ['{list}'], `${lang} 只有功能清單一個佔位符（選了 Google 的功能，plans/yakuru-google-all-tasks.md）`);
    assert.ok(!/AIza/.test(s), `${lang} 不可寫出金鑰`);
    assert.ok(typeof PA_API_KEY === 'string' && PA_API_KEY.length > 0 && !s.includes(PA_API_KEY), `${lang} 不可寫出金鑰`);
  }
});

test('各功能都能選 Google（plans/yakuru-google-all-tasks.md 步驟 5）：新伺服器的 googleTasks（反白、輸入框、影片字幕、寫作、直播）各下拉多一個 Google；直播選 Google＝live.engine google；舊伺服器的 googleTasks 沒有 live → 直播不列', () => {
  const base = config.toPublicSettings(config.defaultConfig());
  const meta = { allowedModels: ['opus', 'sonnet', 'haiku'], plamoTasks: [], googleTasks: [...config.GOOGLE_TASKS, 'live'] };
  const got = modelOptionsFor(meta, { settings: base });
  for (const task of ['webpage', 'selection', 'input', 'subtitles', 'write']) assert.deepEqual(got[task].map((o) => o[0]), ['opus', 'sonnet', 'haiku', 'google'], task);
  assert.deepEqual(got.live.map((o) => o[0]), ['opus', 'sonnet', 'haiku', 'plamo', 'google'], 'live（有 plamoTasks 與 live.engine 時也列 PLaMo）');
  assert.equal(got._googleNote, true, '都沒選 Google：說明藏起來');
  assert.equal(got._googleLimits, null);
  // 直播：值存在 live.engine
  const liveG = config.toPublicSettings(config.deepMerge(config.defaultConfig(), { live: { engine: 'google' } }));
  assert.equal(modelOptionsFor(meta, { settings: liveG })._values.live, 'google', '直播下拉顯示 live.engine＝google');
  const T = run({ fns: ['modelPatch', 'liveAvailable', 'lv', 'mdl'] }, 'modelPatch');
  assert.deepEqual(T('live', 'google', base), { live: { engine: 'google' } });
  assert.deepEqual(T('live', 'sonnet', liveG), { models: { live: 'sonnet' }, live: { engine: 'claude' } }, '從 Google 改回 Claude 模型');
  for (const task of config.GOOGLE_TASKS) assert.deepEqual(T(task, 'google', base), { models: { [task]: 'google' } }, task);
  for (const p of [T('live', 'google', base), ...config.GOOGLE_TASKS.map((task) => T(task, 'google', base))]) assert.ok(serverAccepts(p), JSON.stringify(p));
  assert.ok(!serverAccepts({ models: { live: 'google' } }) && !serverAccepts({ models: { image: 'google' } }), 'models.live／models.image 不收 google');
  // 舊伺服器（googleTasks 只有網頁、或沒有 live）：直播不列
  const old = modelOptionsFor({ allowedModels: ['opus', 'sonnet', 'haiku'], plamoTasks: [], googleTasks: ['webpage', 'selection'] }, { settings: base });
  assert.ok(!old.live.some((o) => o[0] === 'google'), '舊伺服器：直播不列');
  assert.ok(old.selection.some((o) => o[0] === 'google'));
});

test('模型分頁的 Google 說明：任何一個功能選了 Google 就顯示，列出那些功能（照模型分頁的順序、直播看 live.engine）；反白、影片字幕、寫作選了才列各自的限制；三語都有限制句與寫作的頁首說明', () => {
  const meta = { allowedModels: ['opus', 'sonnet', 'haiku'], plamoTasks: [], googleTasks: [...config.GOOGLE_TASKS, 'live'] };
  const pick = (models, live) => config.toPublicSettings(config.deepMerge(config.defaultConfig(), { models, ...(live ? { live: { engine: live } } : {}) }));
  let got = modelOptionsFor(meta, { settings: pick({ input: 'google' }) });
  assert.equal(got._googleNote, false, '只有輸入框選 Google 也顯示');
  assert.equal(got._googleNoteText, '<models.googleNote|list=<task.input>>');
  assert.equal(got._googleLimits, null, '輸入框沒有限制句');
  got = modelOptionsFor(meta, { settings: pick({ subtitles: 'google', write: 'google', selection: 'google', webpage: 'google' }, 'google') });
  assert.equal(got._googleNoteText, '<models.googleNote|list=<task.webpage><comp.listSep><task.selection><comp.listSep><task.write><comp.listSep><task.subtitles><comp.listSep><task.live>>');
  assert.equal(got._googleLimits, '<models.googleLimitSel> <models.googleLimitWrite> <models.googleLimitSub>');
  got = modelOptionsFor(meta, { settings: pick({}, 'google') });
  assert.equal(got._googleNoteText, '<models.googleNote|list=<task.live>>', '只有直播（live.engine）選 Google');
  assert.equal(modelOptionsFor(meta, { settings: pick({}) })._googleNoteText, '', '都沒選：清空');
  // 元素沒有 data-i18n（文字由程式組，切換語言時 applyStatic 不會蓋掉）
  assert.equal(attrOf(markupTag('m-google-note'), 'data-i18n'), null);
  assert.equal(attrOf(markupTag('m-google-limits'), 'data-i18n'), null);
  assert.match(markupTag('m-google-limits'), /\shidden[\s>]/);
  const expect = {
    'zh-TW': { 'models.googleLimitSel': /讀音與詞義/, 'models.googleLimitSub': /人名對照表/, 'models.googleLimitWrite': /「翻譯」.*AI 模型/, 'wrt.googleOnly': /Google 翻譯.*「翻譯」.*草稿會送到 Google 翻譯.*潤飾與照要點寫要改選 AI 模型.*語氣與參考內容不會送出/ },
    en: { 'models.googleLimitSel': /readings and meanings/, 'models.googleLimitSub': /name list/, 'models.googleLimitWrite': /Translate.*AI model/, 'wrt.googleOnly': /Google Translate.*Translate.*draft is sent to Google Translate.*Polish.*AI model.*tone and reference text aren't sent/ },
    ja: { 'models.googleLimitSel': /読みや語義/, 'models.googleLimitSub': /人名対照表/, 'models.googleLimitWrite': /「翻訳」.*AI モデル/, 'wrt.googleOnly': /Google 翻訳.*「翻訳」.*下書きは Google 翻訳に送られます.*AI モデル.*トーンと参考内容は送られません/ },
  };
  for (const lang of LANGS) for (const [k, re] of Object.entries(expect[lang])) assert.match(I18N[lang][k] || '', re, `${lang} ${k}`);
});

test('找不到 Claude Code 時的文案（plans/yakuru-google-all-tasks.md 步驟 5）：不再寫「只有網頁能選 Google」「寫作輔助一定要 Claude Code」；改成各功能可改用 GPT、Gemini（直播字幕除外）或 Google、圖片翻譯裝了元件會暫時改用 Google（只送文字）；直播的提示多「或 Google 翻譯」', () => {
  const want = {
    'zh-TW': [/GPT、Gemini、Google 翻譯/, /本機模型/, /圖片[^。]*「漫畫本機翻譯」/],
    en: [/GPT, Gemini(,| or) Google Translate/, /local model/, /images? [^.]*"Local manga translation"|"Local manga translation"[^.]*images/i],
    ja: [/GPT、Gemini、Google 翻訳/, /ローカルモデル/, /画像翻訳[^。]*「漫画のローカル翻訳」/],
  };
  for (const lang of LANGS) {
    for (const k of ['claude.envNotice', 'claude.envNoticeRecheck', 'gs.engineMissing', 'gs.engineNotFound']) for (const re of want[lang]) assert.match(I18N[lang][k], re, `${lang} ${k}`);
    assert.match(I18N[lang]['claude.needLive'], /Google/, `${lang} claude.needLive`);
  }
  assert.match(I18N['zh-TW']['claude.needLive'], /PLaMo 3（本機）或 Google 翻譯。$/);
  // 頂端提示另外寫明：直播字幕不能用 GPT、Gemini；寫作輔助不能用本機模型
  const limits = {
    'zh-TW': [/直播字幕不能用 GPT、Gemini/, /本機模型（[^）]*寫作輔助不行）/, /圖片翻譯裝了「漫畫本機翻譯」會暫時改用 Google 翻譯（只送文字）/],
    en: [/no GPT or Gemini for live captions/, /local model \([^)]*not for writing\)/, /With "Local manga translation" installed, images switch to Google Translate for now \(text only\)/],
    ja: [/ライブ字幕は GPT・Gemini 不可/, /ローカルモデルも可（[^）]*文章作成は不可）/, /画像翻訳は「漫画のローカル翻訳」があれば一時的に Google 翻訳を使います（文字だけ送信）/],
  };
  const after = { 'zh-TW': /裝好 Claude Code 後/, en: /After installing Claude Code,/, ja: /Claude Code の導入後は/ };
  for (const lang of LANGS) for (const k of ['claude.envNotice', 'claude.envNoticeRecheck']) {
    for (const re of [...limits[lang], after[lang]]) assert.match(I18N[lang][k], re, `${lang} ${k}`);
  }
  for (const k of ['claude.envNotice', 'claude.envNoticeRecheck']) assert.match(I18N['zh-TW'][k], /在下方安裝本機模型/, k);
});

test('功能頁的「找不到 Claude Code」提示叫人按「重新檢查」，不叫人重新啟動伺服器；日文「選んだ」等前後沒有多餘空格；繁中本機模型說明有逗號', () => {
  const restart = { 'zh-TW': /重新啟動/, en: /restart/i, ja: /再起動/ };
  for (const lang of LANGS) for (const k of ['claude.needPage', 'claude.needLive']) {
    assert.ok(I18N[lang][k].includes(I18N[lang]['env.recheck']), `${lang} ${k} 提到「${I18N[lang]['env.recheck']}」`);
    assert.doesNotMatch(I18N[lang][k], restart[lang], `${lang} ${k}`);
  }
  for (const k of ['sel.clickDesc', 'sel.hoverDesc', 'sel.directDesc', 'inp.enabledDesc', 'wrt.enabledDesc', 'cache.desc', 'live.desc']) {
    assert.doesNotMatch(I18N.ja[k], /[\u3040-\u30ff\u4e00-\u9fff] [\u3040-\u30ff\u4e00-\u9fff]/, `ja ${k}`);
  }
  assert.match(I18N['zh-TW']['plamo.desc'], /改用別的模型，約 1 分鐘後/);
});

test('G3 模型選單由強到弱：伺服器的 ALLOWED_MODELS 與設定頁的 MODEL_LABELS 備援都是 Opus → Sonnet → Haiku；每個功能的模型下拉都照這個順序', () => {
  assert.deepEqual([...config.ALLOWED_MODELS], ['opus', 'sonnet', 'haiku']);
  assert.deepEqual(Object.keys(run({ vars: ['MODEL_LABELS'] }, 'MODEL_LABELS')), ['opus', 'sonnet', 'haiku'], '伺服器沒給 meta.allowedModels 時的備援順序');
  for (const meta of [{ allowedModels: [...config.ALLOWED_MODELS] }, {}]) {
    const got = modelOptionsFor(meta);
    assert.ok(Object.keys(got).length >= 6, '每個功能都有模型下拉');
    for (const [task, opts] of Object.entries(got)) {
      assert.deepEqual(opts, [['opus', 'Opus'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku']], `${JSON.stringify(meta)} ${task}`);
    }
  }
});

test('G4 三個思考開關（網頁、反白、寫作）三語都提醒 Haiku 開思考會很慢、常要 10–30 秒；反白那則另寫可能逾時；字幕那則不動；不寫術語、倍數、不宣稱品質較好', () => {
  const want = {
    'zh-TW': { slow: /模型選 Haiku 又開思考會很慢，常要 10–30 秒/, timeout: /反白翻譯可能逾時/ },
    en: { slow: /Choosing Haiku with thinking on is very slow, often 10–30 seconds/, timeout: /translating selected text may time out/ },
    ja: { slow: /Haiku を選んで思考をオンにするとかなり遅く、10～30 秒ほど/, timeout: /選択テキスト翻訳がタイムアウト/ },
  };
  for (const lang of LANGS) {
    const d = I18N[lang];
    for (const k of ['webpage.thinkingDesc', 'sel.thinkingDesc', 'wrt.thinkingDesc']) {
      assert.match(d[k], want[lang].slow, `${lang} ${k}`);
      assert.equal(d[k].indexOf('Haiku'), d[k].lastIndexOf('Haiku'), `${lang} ${k} 只提一次`);
      assert.doesNotMatch(d[k], /token|MAX_THINKING|extended thinking|\d+\s*(倍|x\b|×)/i, `${lang} ${k} 不寫術語或倍數`);
      assert.deepEqual(placeholders(d[k]), [], `${lang} ${k} 沒有佔位符`);
    }
    for (const k of ['webpage.thinkingDesc', 'sel.thinkingDesc']) {
      assert.doesNotMatch(d[k], /品質|更好|較好|更準|quality|better|accura|精度|より良/i, `${lang} ${k} 不宣稱品質較好`);
    }
    assert.match(d['sel.thinkingDesc'], want[lang].timeout, `${lang} 反白那則寫明可能逾時`);
    for (const k of ['webpage.thinkingDesc', 'wrt.thinkingDesc']) assert.doesNotMatch(d[k], want[lang].timeout, `${lang} ${k} 不寫反白逾時`);
    assert.deepEqual(d['wrt.thinkingDesc'].match(/\d+/g), ['1', '3', '10', '30'], `${lang} wrt.thinkingDesc 的數字`);
    assert.doesNotMatch(d['sub.thinkingDesc'], /Haiku/, `${lang} 字幕那則不動`);
  }
});

// ---------------------------------------------------------------------------
// 總是自動翻譯的網站（webpage.autoTranslateSites）：基本設定的網頁翻譯那一組；寫入前先重讀最新設定
// ---------------------------------------------------------------------------

const AUTO_SITE_KEYS = ['webpage.sitesTitle', 'webpage.sitesDesc', 'webpage.sitesEmpty'];

test('總是自動翻譯的網站：三語都有欄位名稱與驗證訊息（含每一筆的 [*]）、清單標題／說明／空狀態；文案白話、寫明面板開關', () => {
  for (const lang of LANGS) {
    for (const k of ['field.webpage.autoTranslateSites', 'detail.webpage.autoTranslateSites', 'detail.webpage.autoTranslateSites[*]', ...AUTO_SITE_KEYS]) {
      assert.ok(typeof I18N[lang][k] === 'string' && I18N[lang][k].trim() !== '', `${lang} 缺 ${k}`);
    }
  }
  assert.equal(I18N['zh-TW']['webpage.sitesTitle'], '總是自動翻譯的網站');
  assert.equal(I18N['zh-TW']['field.webpage.autoTranslateSites'], '總是自動翻譯的網站');
  assert.match(I18N['zh-TW']['webpage.sitesDesc'], /自動開始翻譯整頁/);
  assert.match(I18N['zh-TW']['webpage.sitesDesc'], /懸浮球/);
  assert.match(I18N['zh-TW']['webpage.sitesDesc'], /面板/);
  assert.match(I18N.en['webpage.sitesDesc'], /floating ball/);
  assert.match(I18N.en['webpage.sitesDesc'], /panel/);
  assert.match(I18N.ja['webpage.sitesDesc'], /パネル/);
  // 驗證訊息和其他網站清單相同
  for (const lang of LANGS) {
    assert.equal(I18N[lang]['detail.webpage.autoTranslateSites'], I18N[lang]['detail.floatingBall.hiddenSites'], lang);
    assert.equal(I18N[lang]['detail.webpage.autoTranslateSites[*]'], I18N[lang]['detail.floatingBall.hiddenSites[*]'], lang);
  }
  const env = { I18N, uiLang: 'zh-TW', hasOwn: (o, k) => Object.prototype.hasOwnProperty.call(o, k) };
  const formatDetail = run({ fns: ['hasKey', 't', 'fieldLabel', 'formatDetail'], env }, 'formatDetail');
  assert.equal(formatDetail({ path: 'webpage.autoTranslateSites[2]', message: 'x' }), '總是自動翻譯的網站：必須是非空字串，長度不可超過 256 個字元');
  assert.equal(formatDetail({ path: 'webpage.autoTranslateSites', message: 'x' }), '總是自動翻譯的網站：必須是字串陣列，最多 500 筆');
  // 不寫技術名詞
  for (const k of AUTO_SITE_KEYS) assert.doesNotMatch(I18N['zh-TW'][k], /autoTranslateSites|PATCH|API|hostname/i, k);
});

test('懸浮球分頁的說明：三語都改成「點一下開小面板、再按面板裡的按鈕翻譯整頁」；不再寫點一下就翻譯／還原', () => {
  assert.match(I18N['zh-TW']['ball.desc'], /小面板/);
  assert.match(I18N['zh-TW']['ball.desc'], /翻譯整頁/);
  assert.doesNotMatch(I18N['zh-TW']['ball.desc'], /點一下翻譯本頁|再點一下還原/);
  assert.match(I18N.en['ball.desc'], /panel/);
  assert.doesNotMatch(I18N.en['ball.desc'], /click it to translate the page/);
  assert.match(I18N.ja['ball.desc'], /パネル/);
  assert.doesNotMatch(I18N.ja['ball.desc'], /押すとページを翻訳し/);
});

test('總是自動翻譯的網站：區塊在基本設定、網頁翻譯卡片之後、停用的網站之前；一開始隱藏；元素與狀態區塊齊全', () => {
  const sec = markupTag('sec-wp-sites');
  assert.match(sec, /\shidden[\s>]/, '舊伺服器沒有這個鍵時不顯示，預設藏起來');
  assert.equal(attrOf(sec, 'aria-labelledby'), 'h-wp-sites');
  const general = HTML.slice(HTML.indexOf('id="page-general"'), HTML.indexOf('id="page-floating-ball"'));
  const iWeb = general.indexOf('id="sec-webpage"');
  const iAuto = general.indexOf('id="sec-wp-sites"');
  const iSites = general.indexOf('id="h-sites"');
  assert.ok(iWeb >= 0 && iAuto > iWeb && iSites > iAuto, '位置：網頁翻譯卡片 → 總是自動翻譯的網站 → 停用的網站');
  assert.match(markup, /<h2 class="imt-sec-title" id="h-wp-sites" data-i18n="webpage\.sitesTitle"><\/h2>/); // markupTag() 認不得 h2
  assert.equal(attrOf(markupTag('wp-site-empty'), 'data-i18n'), 'webpage.sitesEmpty');
  assert.equal(attrOf(markupTag('wp-site-input'), 'aria-labelledby'), 'h-wp-sites');
  assert.equal(attrOf(markupTag('wp-site-input'), 'maxlength'), '256');
  for (const id of ['wp-site-add', 'wp-site-list', 'st-wp-sites']) markupTag(id);
});

test('總是自動翻譯的網站：renderWebpage() 只在伺服器的 settings.webpage.autoTranslateSites 是陣列時顯示區塊', () => {
  function shown(settings) {
    const nodes = {};
    const env = {
      tk: tkId, state: { settings, page: 'general' },
      $: (id) => (nodes[id] ||= { id, hidden: true }),
      hasOwn: (o, k) => Object.prototype.hasOwnProperty.call(o, k),
      mdl: (s) => (s && s.models) || {},
      setSwitch() {}, syncNumber() {}, route() {},
      ddScope: { setValue() {} }, ddSide: { setValue() {} },
      renderSelection() {}, renderInput() {},
    };
    run({ fns: [...NEW_FNS, 'renderWebpage'], vars: NEW_TABLES, env }, 'renderWebpage()');
    return nodes['sec-wp-sites'] ? !nodes['sec-wp-sites'].hidden : false;
  }
  const fresh = config.toPublicSettings(config.defaultConfig());
  assert.equal(shown(fresh), true, '新伺服器顯示');
  assert.equal(shown({ ...fresh, webpage: { ...fresh.webpage, autoTranslateSites: ['a.com'] } }), true);
  assert.equal(shown({ ...fresh, webpage: SAMPLE_WEBPAGE }), false, '舊伺服器（webpage 沒有這個鍵）不顯示');
  assert.equal(shown({ ...fresh, webpage: { ...SAMPLE_WEBPAGE, autoTranslateSites: 'a.com' } }), false);
  assert.equal(shown({ general: {} }), false, '更舊的伺服器（沒有 webpage）不顯示、不丟例外');
});

// 抽出 createSiteList 與指定清單的設定，配假物件執行；save 會等 patchFn（可能是 async）算完
function makeAutoSiteList(settings, serverSettings, name = 'webpageAutoSiteList') {
  const nodes = {};
  const node = (id) => (nodes[id] ||= {
    id, value: '', hidden: false, children: [], handlers: {},
    addEventListener(ev, fn) { this.handlers[ev] = fn; },
    replaceChildren() { this.children = []; }, appendChild(c) { this.children.push(c); }, focus() {},
  });
  const calls = { save: [], status: [], api: [], errors: [], els: [], skipped: [] };
  const pending = [];
  const env = {
    $: node, state: { settings },
    el: (tag, cls, text) => { const o = { tag, text, handlers: {}, appendChild() {}, setAttribute() {}, addEventListener(ev, fn) { this.handlers[ev] = fn; } }; calls.els.push(o); return o; },
    cloneTpl: () => ({}), t: (k) => k, msg: (k) => k,
    setStatus: (section, kind) => calls.status.push([section, kind]),
    setErrorStatus: (section, err) => calls.errors.push([section, err]),
    save: (section, patchFn, after) => {
      pending.push((async () => {
        const patch = typeof patchFn === 'function' ? await patchFn() : patchFn;
        if (!patch) { calls.skipped.push([section, patch]); return; } // 同 save()：沒有內容就不送 PUT
        calls.save.push([section, patch]);
        if (after) after(true);
      })());
    },
    api: async (method, p) => {
      calls.api.push([method, p]);
      if (serverSettings instanceof Error) throw serverSettings;
      return { settings: serverSettings, meta: {} };
    },
    SITE_MAX_LEN: 256, SITE_MAX_COUNT: 500,
    wp: (s) => (s && s.webpage) || {},
    gen: (s) => (s && s.general) || {},
  };
  const a = mainCode.indexOf(`\n  var ${name} = createSiteList({`);
  assert.ok(a >= 0, `找不到 ${name}`);
  const b = mainCode.indexOf('\n  });\n', a);
  const decl = mainCode.slice(a + 1, b + 6);
  const names = Object.keys(env);
  // eslint-disable-next-line no-new-func
  const list = new Function(...names, `${extractFn('createSiteList')}\n${decl}\nreturn ${name};`)(...names.map((k) => env[k]));
  return { list, nodes, calls, env, settle: () => Promise.all(pending) };
}

test('總是自動翻譯的網站：新增／刪除／重複都照網站清單元件；存到 webpage.autoTranslateSites（自己的狀態區塊）', async () => {
  const pub = (sites) => ({ general: {}, webpage: { ...SAMPLE_WEBPAGE, autoTranslateSites: sites } });
  let r = makeAutoSiteList(pub(['x.com']), pub(['x.com']));
  r.list.render();
  assert.equal(r.nodes['wp-site-list'].children.length, 1);
  assert.equal(r.nodes['wp-site-empty'].hidden, true);
  r.nodes['wp-site-input'].value = '  y.com ';
  r.nodes['wp-site-add'].handlers.click();
  await r.settle();
  assert.deepEqual(r.calls.save, [['wp-sites', { webpage: { autoTranslateSites: ['x.com', 'y.com'] } }]]);
  assert.ok(serverAccepts(r.calls.save[0][1]), '伺服器收得下');
  assert.equal(r.nodes['wp-site-input'].value, '', '存好後清掉輸入框');
  // 重複：提示在自己的區塊、不送
  r.nodes['wp-site-input'].value = 'x.com';
  r.nodes['wp-site-add'].handlers.click();
  await r.settle();
  assert.equal(r.calls.save.length, 1);
  assert.deepEqual(r.calls.status, [['wp-sites', 'error']]);
  // 刪除：按某一筆的刪除鍵
  r = makeAutoSiteList(pub(['x.com', 'z.com']), pub(['x.com', 'z.com']));
  r.list.render();
  const dels = r.calls.els.filter((e) => e.tag === 'button');
  assert.equal(dels.length, 2);
  dels[0].handlers.click();
  await r.settle();
  assert.deepEqual(r.calls.save, [['wp-sites', { webpage: { autoTranslateSites: ['z.com'] } }]]);
  assert.ok(serverAccepts(r.calls.save[0][1]));
});

test('總是自動翻譯的網站：新增或刪除之前先向伺服器重讀最新設定（面板後來加的網站不會被蓋掉）；重讀失敗就不送、顯示錯誤', async () => {
  const pub = (sites) => ({ general: {}, webpage: { ...SAMPLE_WEBPAGE, autoTranslateSites: sites } });
  // 設定頁載入時只有 x.com；之後面板在伺服器端加了 panel.com
  let r = makeAutoSiteList(pub(['x.com']), pub(['x.com', 'panel.com']));
  r.nodes['wp-site-input'].value = 'mine.com';
  r.nodes['wp-site-add'].handlers.click();
  await r.settle();
  assert.deepEqual(r.calls.api, [['GET', '/api/settings']], '送出前重讀一次');
  assert.deepEqual(r.calls.save, [['wp-sites', { webpage: { autoTranslateSites: ['x.com', 'panel.com', 'mine.com'] } }]], '送出的清單兩筆都在');
  assert.deepEqual(r.env.state.settings.webpage.autoTranslateSites, ['x.com', 'panel.com'], '重讀的結果更新到頁面狀態');

  // 面板已經加過同一個網站 → 重讀後判斷為重複：提示、不送
  r = makeAutoSiteList(pub(['x.com']), pub(['x.com', 'mine.com']));
  r.nodes['wp-site-input'].value = 'mine.com';
  r.nodes['wp-site-add'].handlers.click();
  await r.settle();
  assert.deepEqual(r.calls.save, []);
  assert.deepEqual(r.calls.status, [['wp-sites', 'error']]);

  // 刪除也先重讀：刪掉 x.com，面板後來加的 panel.com 留著
  r = makeAutoSiteList(pub(['x.com']), pub(['x.com', 'panel.com']));
  r.list.render();
  r.calls.els.filter((e) => e.tag === 'button')[0].handlers.click();
  await r.settle();
  assert.deepEqual(r.calls.api, [['GET', '/api/settings']]);
  assert.deepEqual(r.calls.save, [['wp-sites', { webpage: { autoTranslateSites: ['panel.com'] } }]]);

  // 重讀失敗：丟錯給 save()（save() 顯示錯誤、不送 PUT）
  r = makeAutoSiteList(pub(['x.com']), Object.assign(new Error('down'), { code: 'NETWORK' }));
  r.nodes['wp-site-input'].value = 'mine.com';
  r.nodes['wp-site-add'].handlers.click();
  await assert.rejects(r.settle(), /down/);

  // 只有這一個清單先重讀：其他清單的設定裡沒有 refresh
  for (const name of ['disabledSiteList', 'hiddenSiteList', 'blockedSiteList', 'inputBlockedSiteList', 'writeBlockedSiteList']) {
    const a = mainCode.indexOf(`\n  var ${name} = createSiteList({`);
    const b = mainCode.indexOf('\n  });\n', a);
    assert.doesNotMatch(mainCode.slice(a, b), /refresh|api\(/, `${name} 不該重讀`);
  }
});

test('總是自動翻譯的網站：save() 會等「執行當下才組的部分更新」算完（可以是 async）；算的過程丟錯 → 顯示錯誤、after(false)、不送 PUT、不發事件', async () => {
  async function runSave(patchFn) {
    const events = [];
    const calls = { put: 0, errors: [], after: [] };
    let finish;
    const finished = new Promise((res) => { finish = res; });
    const env = {
      saveChain: Promise.resolve(), savesPending: 0,
      state: { settings: { general: {} }, meta: {} },
      setStatus() {}, setErrorStatus: (section, err) => calls.errors.push([section, err && err.message]), setRestart() {}, msg: (k) => k,
      hasOwn: (o, k) => Object.prototype.hasOwnProperty.call(o, k),
      api: async (method, p, body) => {
        if (method === 'PUT') { calls.put++; calls.body = body; return { ok: true, settings: { general: {} }, restartRequired: false }; }
        return { settings: { general: {} }, meta: {} };
      },
      document: { dispatchEvent: (e) => { events.push(e); return true; } },
      CustomEvent: class { constructor(type) { this.type = type; } },
      renderAll: () => {}, renderWebpage: () => finish(), renderWrite() {}, renderImage() {}, renderLive() {}, renderChat() {},
    };
    run({ fns: ['save', 'plamoPage'], env }, 'save')('wp-sites', patchFn, (ok) => calls.after.push(ok));
    await finished;
    return { events, calls };
  }
  let r = await runSave(async () => { await new Promise((res) => setTimeout(res, 5)); return { webpage: { autoTranslateSites: ['a.com'] } }; });
  assert.equal(r.calls.put, 1);
  assert.deepEqual(r.calls.body, { webpage: { autoTranslateSites: ['a.com'] } }, '送出的是算好的物件，不是 Promise');
  assert.equal(r.events.length, 1);
  assert.deepEqual(r.calls.after, [true]);
  r = await runSave(async () => { throw new Error('reload failed'); });
  assert.equal(r.calls.put, 0, '重讀失敗不送 PUT');
  assert.deepEqual(r.events, []);
  assert.deepEqual(r.calls.errors[0], ['wp-sites', 'reload failed']);
  assert.deepEqual(r.calls.after, [false]);
});

test('總是自動翻譯的網站：併入 renderSites()，排在最後；既有清單的順序不變', () => {
  const src = extractFn('renderSites');
  assert.match(src, /disabledSiteList\.render\(\);\s*hiddenSiteList\.render\(\);\s*blockedSiteList\.render\(\);\s*inputBlockedSiteList\.render\(\);\s*writeBlockedSiteList\.render\(\);\s*webpageAutoSiteList\.render\(\);/);
});

test('總是自動翻譯的網站：「重複」與「滿 500 筆」等重讀之後才判斷（頁面狀態過時不會誤擋）；重讀後真的重複／真的滿了 → 照舊提示、不送', async () => {
  const pub = (sites) => ({ general: {}, webpage: { ...SAMPLE_WEBPAGE, autoTranslateSites: sites } });
  // 1. 頁面載入時有 a.com；之後別處把它移除了 → 從設定頁加回 a.com：不顯示重複、送出的清單含 a.com
  let r = makeAutoSiteList(pub(['a.com', 'x.com']), pub(['x.com']));
  r.nodes['wp-site-input'].value = 'a.com';
  r.nodes['wp-site-add'].handlers.click();
  await r.settle();
  assert.deepEqual(r.calls.api, [['GET', '/api/settings']], '有去問伺服器');
  assert.deepEqual(r.calls.status, [], '不顯示重複');
  assert.deepEqual(r.calls.save, [['wp-sites', { webpage: { autoTranslateSites: ['x.com', 'a.com'] } }]]);

  // 2. 頁面載入時 500 筆；伺服器端之後少了一筆 → 新增一筆新的：成功、送出 500 筆
  const full = Array.from({ length: 500 }, (_, i) => `s${i}.com`);
  r = makeAutoSiteList(pub(full), pub(full.slice(1)));
  r.nodes['wp-site-input'].value = 'new.com';
  r.nodes['wp-site-add'].handlers.click();
  await r.settle();
  assert.deepEqual(r.calls.status, [], '不顯示已滿');
  assert.equal(r.calls.save.length, 1);
  const sent = r.calls.save[0][1].webpage.autoTranslateSites;
  assert.equal(sent.length, 500);
  assert.equal(sent[499], 'new.com');
  assert.ok(serverAccepts(r.calls.save[0][1]));

  // 3. 重讀之後真的重複 → 重複提示、不送 PUT
  r = makeAutoSiteList(pub(['x.com']), pub(['x.com', 'a.com']));
  r.nodes['wp-site-input'].value = 'a.com';
  r.nodes['wp-site-add'].handlers.click();
  await r.settle();
  assert.deepEqual(r.calls.api, [['GET', '/api/settings']]);
  assert.deepEqual(r.calls.save, [], '不送 PUT');
  assert.deepEqual(r.calls.status, [['wp-sites', 'error']]);
  assert.equal(r.nodes['wp-site-input'].value, 'a.com', '輸入框保留');
  //    重讀之後真的滿了 → 已滿提示、不送 PUT
  r = makeAutoSiteList(pub(full.slice(1)), pub(full));
  r.nodes['wp-site-input'].value = 'new.com';
  r.nodes['wp-site-add'].handlers.click();
  await r.settle();
  assert.deepEqual(r.calls.save, []);
  assert.deepEqual(r.calls.status, [['wp-sites', 'error']]);
});

test('其他清單（停用的網站）重複或已滿時照舊立刻擋下：不重讀、不發任何請求', async () => {
  const s = { general: { disabledSites: ['a.com'] }, webpage: { ...SAMPLE_WEBPAGE, autoTranslateSites: [] } };
  let r = makeAutoSiteList(s, s, 'disabledSiteList');
  r.nodes['site-input'].value = 'a.com';
  r.nodes['site-add'].handlers.click();
  assert.deepEqual(r.calls.status, [['sites', 'error']], '點下去當下就提示（同步）');
  await r.settle();
  assert.deepEqual(r.calls.api, []);
  assert.deepEqual(r.calls.save, []);
  assert.deepEqual(r.calls.skipped, [], '連 save() 都沒呼叫');
  const full = { general: { disabledSites: Array.from({ length: 500 }, (_, i) => `s${i}.com`) } };
  r = makeAutoSiteList(full, full, 'disabledSiteList');
  r.nodes['site-input'].value = 'new.com';
  r.nodes['site-add'].handlers.click();
  assert.deepEqual(r.calls.status, [['sites', 'error']]);
  await r.settle();
  assert.deepEqual(r.calls.api, []);
  assert.deepEqual(r.calls.save, []);
  assert.deepEqual(r.calls.skipped, []);
});

test('save()：「執行當下才組的部分更新」回傳 false ＝ 它自己已經顯示了提示：不送 PUT、不清掉提示；回傳 null 照舊清掉狀態', async () => {
  async function runSave(patchFn) {
    const status = [];
    const calls = { put: 0, after: [] };
    let finish;
    const finished = new Promise((res) => { finish = res; });
    const env = {
      saveChain: Promise.resolve(), savesPending: 0,
      state: { settings: { general: {} }, meta: {} },
      setStatus: (section, kind) => status.push([section, kind]), setErrorStatus() {}, setRestart() {}, msg: (k) => k,
      hasOwn: (o, k) => Object.prototype.hasOwnProperty.call(o, k),
      api: async (method) => { if (method === 'PUT') calls.put++; return { settings: { general: {} }, meta: {} }; },
      document: { dispatchEvent() { return true; } }, CustomEvent: class {},
      renderAll: () => {}, renderWebpage: () => finish(), renderWrite() {}, renderImage() {}, renderLive() {}, renderChat() {},
    };
    run({ fns: ['save', 'plamoPage'], env }, 'save')('wp-sites', patchFn, (ok) => calls.after.push(ok));
    await finished;
    return { status, calls };
  }
  let r = await runSave(async () => false);
  assert.equal(r.calls.put, 0);
  assert.deepEqual(r.status, [['wp-sites', 'pending']], '不再把狀態清掉（提示由組內容的函式自己設）');
  r = await runSave(() => null);
  assert.equal(r.calls.put, 0);
  assert.deepEqual(r.status, [['wp-sites', 'pending'], ['wp-sites', '']], 'null 照舊清掉狀態');
});

// ---------------------------------------------------------------------------
// 圖片翻譯（settings.image；舊伺服器沒有這區時整個藏起來）。模型與逾時沿用既有的 models.image、timeouts.image。
// ---------------------------------------------------------------------------

const IMG_FNS = ['imageAvailable', 'img'];
const IMG_SAMPLE = { enabled: false, minSize: 240, thinking: true };
const imgPublic = (image = IMG_SAMPLE) => config.toPublicSettings({ ...config.defaultConfig(), image });
const IMG_UI_KEYS = ['nav.image', 'us.imgGateOld', 'us.imgGateNone', 'img.title', 'img.desc', 'img.enabledTitle', 'img.enabledDesc', 'img.minSizeTitle', 'img.minSizeDesc',
  'img.thinkingTitle', 'img.thinkingDesc', 'img.followTitle', 'img.followDesc', 'img.howTitle', 'img.howDesc',
  'img.translatorTitle', 'img.translatorDesc', 'img.localShort', 'img.localTip', 'img.localMissing'];

test('圖片翻譯：字典三語都有新鍵；每個 image.* 都有 field.* 與 detail.*（清單取自 config.js）；錯誤代碼 FEATURE_DISABLED／IMAGE_* 都有說明', () => {
  for (const k of IMG_UI_KEYS) for (const lang of LANGS) assert.ok(typeof I18N[lang][k] === 'string' && I18N[lang][k].trim(), `${lang} 缺 ${k}`);
  const paths = leafPaths(config.defaultConfig().image, 'image');
  assert.deepEqual(paths.sort(), ['image.enabled', 'image.follow', 'image.minSize', 'image.thinking', 'image.translator']);
  for (const p of [...paths, 'models.image', 'timeouts.image']) {
    assert.ok(KEYS.includes(`field.${p}`), `缺 field.${p}`);
    assert.ok(KEYS.includes(`detail.${p}`), `缺 detail.${p}`);
  }
  assert.ok(KEYS.includes('field.image'));
  for (const code of ['FEATURE_DISABLED', 'IMAGE_URL_BLOCKED', 'IMAGE_TOO_LARGE', 'IMAGE_UNSUPPORTED', 'IMAGE_FETCH_FAILED', 'IMAGE_FETCH_TIMEOUT',
    'IMAGE_RENDER_UNAVAILABLE', 'IMAGE_RENDER_FAILED', 'MANGA_LOCAL_NOT_INSTALLED']) {
    assert.ok(KEYS.includes(`err.${code}`), code);
    for (const lang of LANGS) assert.ok(typeof I18N[lang][`err.${code}`] === 'string' && I18N[lang][`err.${code}`].trim(), `${lang} 缺 err.${code}`);
  }
  // 沒有 Python 環境時：錯誤說明寫清楚要什麼、在哪裡；分頁說明只點名要裝的兩個元件（名稱和「環境」分頁一致）
  for (const lang of LANGS) {
    for (const s of ['Python', '%LOCALAPPDATA%\\Yakuru\\whisper-venv', 'opencv', 'pillow']) assert.ok(I18N[lang]['err.IMAGE_RENDER_UNAVAILABLE'].includes(s), `${lang} 缺 ${s}`);
    for (const k of ['comp.namePython', 'comp.nameImage', 'nav.env']) assert.ok(I18N[lang]['img.desc'].includes(I18N[lang][k]), `${lang} img.desc 缺 ${k}`);
  }
  assert.equal(I18N['zh-TW']['err.MANGA_LOCAL_NOT_INSTALLED'], '缺「漫畫本機翻譯」元件，請到設定頁安裝，或把圖片翻譯改成 Claude');
  for (const [lang, name] of [['zh-TW', '漫畫本機翻譯'], ['en', 'Local manga translation'], ['ja', '漫画のローカル翻訳']]) {
    for (const s of [name, 'Claude']) assert.ok(I18N[lang]['err.MANGA_LOCAL_NOT_INSTALLED'].includes(s), `${lang} 缺 ${s}`);
    assert.ok(I18N[lang]['comp.nameMangaLocal'].startsWith(name), lang);
  }
  // 說明改成「伺服器產生譯圖、換上去」（不再是半透明框疊在原文上）
  for (const [lang, re] of [['zh-TW', /換成一樣大的譯圖/], ['en', /swaps in a translated copy of the same size/], ['ja', /同じ大きさの翻訳画像に差し替えます/]]) {
    assert.match(I18N[lang]['img.desc'], re, lang);
    assert.doesNotMatch(I18N[lang]['img.desc'], /半透明|semi-transparent/, lang);
  }
  const env = { I18N, uiLang: 'zh-TW', hasOwn: (o, k) => Object.prototype.hasOwnProperty.call(o, k) };
  const formatDetail = run({ fns: ['hasKey', 't', 'fieldLabel', 'formatDetail'], env }, 'formatDetail');
  assert.equal(formatDetail({ path: 'image.minSize', message: 'x' }), '最小圖片尺寸：必須是 32 到 1000 之間的整數');
  assert.equal(formatDetail({ path: 'image.enabled', message: 'x' }), '啟用圖片翻譯：必須是布林值（true 或 false）');
});

test('圖片翻譯：分頁開頭寫明「按了的那張由本機伺服器下載、交給選的翻譯引擎；沒按的不送」（修訂 9）；思考開關提醒 Haiku 很慢；模型說明不再寫圖片翻譯還沒上線；不寫技術名詞', () => {
  const want = {
    'zh-TW': [/按了「譯」的圖片/, /本機伺服器/, /用下面選的翻譯引擎/, /沒按的圖片不會送出，但裝了「漫畫本機翻譯」時，上下緊貼的圖也可能一起處理/],
    en: [/press "T" on an image/, /local server downloads it/, /the engine you choose below/, /Images you don't press aren't sent, but with "Local manga translation" installed, images directly above or below may be processed too/],
    ja: [/「訳」を押した画像/, /ローカルサーバー/, /下で選んだ翻訳エンジン/, /押していない画像は送信されませんが、「漫画のローカル翻訳」があると、すぐ上や下の画像も処理することがあります/],
  };
  const slow = { 'zh-TW': /模型選 Haiku 又開思考會很慢，常要 10–30 秒/, en: /Choosing Haiku with thinking on is very slow, often 10–30 seconds/, ja: /Haiku を選んで思考をオンにするとかなり遅く、10～30 秒ほど/ };
  for (const lang of LANGS) {
    const d = I18N[lang];
    for (const re of want[lang]) assert.match(d['img.desc'], re, `${lang} img.desc`);
    assert.match(d['img.thinkingDesc'], slow[lang]);
    assert.match(d['img.minSizeDesc'], /32/);
    assert.match(d['img.minSizeDesc'], /1000/);
    for (const k of ['us.imgGateOld', 'us.imgGateNone']) assert.match(d[k], /0\.10\.0/, `${lang} ${k}`);
    assert.deepEqual(placeholders(d['us.imgGateOld']), ['{version}']);
    assert.deepEqual(placeholders(d['us.imgGateNone']), []);
    assert.doesNotMatch(d['models.sceneDesc'], /圖片|Image|画像/, `${lang} 模型說明不再寫圖片翻譯還沒上線`);
    for (const k of IMG_UI_KEYS) assert.doesNotMatch(d[k], /token|minSize|MAX_THINKING|shadow|base64|SSRF|currentSrc/i, `${lang} ${k} 不寫技術名詞`);
    // 按鈕上的字和腳本一致
    assert.match(d['img.howDesc'], lang === 'en' ? /"T"/ : (lang === 'ja' ? /「訳」/ : /「譯」/));
  }
});

test('圖片翻譯：說明寫明漫畫閱讀器按 Alt+P 翻畫面上的頁面、這時是瀏覽器把畫面內容交給本機伺服器；用法寫選單與面板的名稱和腳本一致、讀不到時會提示', () => {
  const want = {
    'zh-TW': { desc: [/漫畫閱讀器/, /Alt\+P/, /瀏覽器把畫面上的內容交給本機伺服器/], how: [/按 Alt\+P，畫面上看得到的頁面一起翻/, /「翻譯畫面上的圖」/, /再按一次 Alt\+P 換回原圖/, /讀不到內容/] },
    en: { desc: [/comic readers/, /Alt\+P/, /the browser hands what's on screen to the local server/], how: [/press Alt\+P to translate the pages you can see at once/, /"Translate images on screen"/, /press Alt\+P again to switch back/, /can't be read/] },
    ja: { desc: [/漫画ビューアー/, /Alt\+P/, /ブラウザーが画面の内容をローカルサーバーに渡します/], how: [/Alt\+P を押すと、見えているページをまとめて翻訳します/, /「画面の画像を翻訳」/, /もう一度 Alt\+P を押すと元に戻ります/, /読み取れない/] },
  };
  for (const lang of LANGS) {
    for (const re of want[lang].desc) assert.match(I18N[lang]['img.desc'], re, `${lang} img.desc`);
    for (const re of want[lang].how) assert.match(I18N[lang]['img.howDesc'], re, `${lang} img.howDesc`);
    assert.ok(I18N[lang]['img.howDesc'].includes(usInput.MESSAGES[lang].menuTranslatePageImage), `${lang} 選單名稱和腳本一致`);
  }
});

test('圖片翻譯：側欄項目在「服務與功能」群組、影片字幕之後、模型之前；側欄項目與分頁一開始都隱藏；PAGES 不變、ALL_PAGES 多了 image；卡片的順序與元素', () => {
  const nav = markupTag('nav-image');
  assert.equal(attrOf(nav, 'href'), '#image');
  assert.equal(attrOf(nav, 'data-page'), 'image');
  assert.match(nav, /\shidden[\s>]/);
  const group = markup.match(/<div class="imt-nav-group">(?:(?!<div class="imt-nav-group">)[\s\S])*?data-i18n="nav\.groupServices"[\s\S]*?<\/div>/);
  assert.ok(group);
  const iSub = group[0].indexOf('id="nav-subtitles"');
  const iImg = group[0].indexOf('id="nav-image"');
  const iModels = group[0].indexOf('href="#models"');
  assert.ok(iSub >= 0 && iImg > iSub && iModels > iImg, '影片字幕 → 圖片翻譯 → 模型');
  assert.match(group[0], /id="nav-image" hidden><svg[^>]*><use href="#i-image"\/>/, '沿用 #i-image 圖示');
  const page = markupTag('page-image');
  assert.match(page, /\shidden[\s>]/);
  assert.equal(attrOf(page, 'data-page'), 'image');
  assert.deepEqual(run({ vars: ['PAGES'] }, 'PAGES'), ['general', 'subtitles', 'models', 'env', 'server']);
  assert.ok(run({ vars: ['PAGES', 'ALL_PAGES'] }, 'ALL_PAGES').includes('image'));
  const card = HTML.slice(HTML.indexOf('id="h-img"'), HTML.indexOf('id="st-image"'));
  const order = ['img-us-gate', 'sw-img-enabled', 'row-img-translator', 'in-img-min-size', 'sw-img-thinking', 'sw-img-follow', 'row-img-how'].map((id) => card.indexOf(`id="${id}"`));
  assert.ok(order.every((x, i) => x >= 0 && (i === 0 || x > order[i - 1])), JSON.stringify(order));
  assert.equal(attrOf(markupTag('sw-img-thinking'), 'aria-labelledby'), 'lbl-img-thinking');
  assert.match(markupTag('row-img-thinking'), /^<div class="imt-row" id="row-img-thinking">$/);
  const tag = markupTag('img-us-gate');
  assert.match(tag, /\sclass="imt-banner"/);
  assert.match(tag, /\shidden[\s>]/);
  markupTag('img-us-gate-text');
});

test('圖片翻譯：舊伺服器（沒有 settings.image）時 #image 落在基本設定；新伺服器時可以進入，其他分頁照常', () => {
  const { resolvePage, imageAvailable } = run(
    { vars: ['PAGES'], fns: ['subtitlesAvailable', ...NEW_FNS, ...SEL_FNS, ...INP_FNS, ...WRT_FNS, ...IMG_FNS, 'resolvePage'] },
    '{ resolvePage, imageAvailable }',
  );
  for (const s of [null, undefined, { general: {} }, { image: null }, { image: [] }, { image: 'yes' }, { general: {}, write: WRT_SAMPLE }]) {
    assert.equal(imageAvailable(s), false, JSON.stringify(s));
    assert.equal(resolvePage('#image', s), 'general', JSON.stringify(s));
  }
  const fresh = imgPublic();
  assert.equal(imageAvailable(fresh), true);
  assert.equal(resolvePage('#image', fresh), 'image');
  assert.equal(resolvePage('#write', fresh), 'write');
});

test('圖片翻譯：renderImage() 依伺服器有沒有 settings.image 藏／顯側欄與分頁（正在看這頁時轉回基本設定），新伺服器時畫上目前的值；存檔後與初次載入都會呼叫', () => {
  function scenario(settings, page) {
    const nodes = { 'nav-image': { hidden: true }, 'page-image': { hidden: false }, 'row-img-thinking': { hidden: true } };
    const switches = {};
    const numbers = {};
    const calls = { route: 0 };
    const env = {
      tk: tkId, state: { settings, page }, $: (id) => nodes[id] || { id },
      setSwitch: (b, on) => { switches[b.id] = on; }, syncNumber: (input, v) => { numbers[input.id] = v; },
      route: () => { calls.route++; },
    };
    run({ fns: [...IMG_FNS, 'renderImage'], vars: ['IMG_SWITCHES', 'IMG_NUMBER_FIELDS'], env }, 'renderImage()');
    return { nodes, switches, numbers, calls };
  }
  let r = scenario({ general: {}, write: WRT_SAMPLE }, 'image');
  assert.equal(r.nodes['nav-image'].hidden, true);
  assert.equal(r.nodes['page-image'].hidden, true);
  assert.equal(r.calls.route, 1);
  assert.deepEqual(r.switches, {}, '舊伺服器不碰欄位');
  r = scenario(imgPublic(), 'general');
  assert.equal(r.nodes['nav-image'].hidden, false);
  assert.equal(r.nodes['row-img-thinking'].hidden, false);
  assert.equal(r.calls.route, 0);
  assert.deepEqual(r.switches, { 'sw-img-enabled': false, 'sw-img-thinking': true, 'sw-img-follow': false });
  assert.deepEqual(r.numbers, { 'in-img-min-size': 240 });
  r = scenario(imgPublic(config.defaultConfig().image), 'image');
  assert.deepEqual(r.switches, { 'sw-img-enabled': true, 'sw-img-thinking': false, 'sw-img-follow': true }, '預設：開啟、不思考');
  assert.deepEqual(r.numbers, { 'in-img-min-size': 100 });
  r = scenario({ general: {}, image: { enabled: true, minSize: 100 } }, 'image');
  assert.equal(r.nodes['row-img-thinking'].hidden, true, '伺服器沒有 thinking 鍵就不顯示那一列');
  assert.equal(run({ fns: [...IMG_FNS, 'renderImage'], vars: ['IMG_SWITCHES', 'IMG_NUMBER_FIELDS'], env: { tk: tkId, state: { settings: null } } }, 'renderImage()'), undefined);
  assert.match(extractFn('save'), /renderAll\(\); renderWebpage\(\); renderWrite\(\); renderImage\(\);/);
  assert.match(loadSrc(), /renderWrite\(\);[^\n]*\n\s*renderImage\(\);/);
  assert.match(mainCode, /IMG_SWITCHES\.forEach\(bindSwitch\);/);
  assert.match(mainCode, /IMG_NUMBER_FIELDS\.forEach\(bindNumber\);/);
});

test('圖片翻譯：開關與最小尺寸送出的部分更新過得了伺服器驗證（config.js），範圍與 HTML 一致、超出一格就被拒；狀態區塊存在', () => {
  const T = run({ fns: IMG_FNS, vars: ['IMG_SWITCHES', 'IMG_NUMBER_FIELDS'], env: { tk: tkId } }, '{ IMG_SWITCHES, IMG_NUMBER_FIELDS }');
  const cfg = imgPublic();
  const want = { 'sw-img-enabled': 'enabled', 'sw-img-thinking': 'thinking', 'sw-img-follow': 'follow' };
  assert.deepEqual(T.IMG_SWITCHES.map((f) => f.id).sort(), Object.keys(want).sort());
  for (const f of T.IMG_SWITCHES) {
    assert.deepEqual(f.patch(true), { image: { [want[f.id]]: true } });
    assert.ok(serverAccepts(f.patch(true)) && serverAccepts(f.patch(false)), f.id);
    assert.equal(f.get(cfg), IMG_SAMPLE[want[f.id]]);
    assert.equal(f.get({ general: {} }), undefined);
    assert.equal(f.section, 'image');
    assert.equal(attrOf(markupTag(f.id), 'role'), 'switch');
  }
  const [n] = T.IMG_NUMBER_FIELDS;
  assert.equal(n.id, 'in-img-min-size');
  assert.deepEqual(n.patch(64), { image: { minSize: 64 } });
  assert.ok(serverAccepts(n.patch(n.min)) && serverAccepts(n.patch(n.max)));
  assert.ok(!serverAccepts(n.patch(n.min - 1)) && !serverAccepts(n.patch(n.max + 1)));
  assert.equal(n.get(cfg), 240);
  const tag = markupTag('in-img-min-size');
  assert.equal(Number(attrOf(tag, 'min')), n.min);
  assert.equal(Number(attrOf(tag, 'max')), n.max);
  assert.equal(attrOf(tag, 'aria-labelledby'), 'lbl-img-min-size');
  assert.ok(markup.includes('id="st-image"'));
});

test('圖片翻譯：翻頁後自動翻譯（image.follow，plans/yakuru-page-follow.md D）——在思考之後、用法之前多一列開關；三語文字；伺服器沒有這個鍵時那一列藏起來；開關送得過伺服器驗證', () => {
  const row = markupTag('row-img-follow');
  assert.match(row, /^<div class="imt-row" id="row-img-follow">$/);
  const sw = markupTag('sw-img-follow');
  assert.equal(attrOf(sw, 'role'), 'switch');
  assert.equal(attrOf(sw, 'aria-labelledby'), 'lbl-img-follow');
  const card = HTML.slice(HTML.indexOf('id="h-img"'), HTML.indexOf('id="st-image"'));
  const at = ['row-img-thinking', 'row-img-follow', 'row-img-how'].map((id) => card.indexOf(`id="${id}"`));
  assert.ok(at[0] >= 0 && at[1] > at[0] && at[2] > at[1], JSON.stringify(at));
  const want = {
    'zh-TW': ['翻頁後自動翻譯', '按 Alt+P 翻了畫面上的圖之後，換頁會自動翻新的一頁，再按一次 Alt+P 結束。每一頁都會用掉一次圖片翻譯。'],
    en: ['Translate the next page automatically', 'After Alt+P, each new page is translated automatically until you press Alt+P again. Every page uses one image translation.'],
    ja: ['ページをめくったら自動で翻訳', 'Alt+P のあと、ページをめくるたびに自動で翻訳します。もう一度 Alt+P で終了。ページごとに画像翻訳を 1 回使います。'],
  };
  for (const lang of LANGS) {
    assert.deepEqual([I18N[lang]['img.followTitle'], I18N[lang]['img.followDesc']], want[lang], lang);
    assert.equal(I18N[lang]['field.image.follow'], want[lang][0], `${lang} 錯誤訊息的欄位名`);
    assert.equal(I18N[lang]['detail.image.follow'], I18N[lang]['detail.image.thinking'], `${lang} 只收布林`);
  }
  function scenario(image) {
    const nodes = { 'nav-image': { hidden: true }, 'page-image': { hidden: false }, 'row-img-thinking': { hidden: true }, 'row-img-follow': { hidden: false } };
    const switches = {};
    const env = { tk: tkId, state: { settings: { general: {}, image }, page: 'image' }, $: (id) => nodes[id] || { id },
      setSwitch: (b, on) => { switches[b.id] = on; }, syncNumber: () => {}, route: () => {} };
    run({ fns: [...IMG_FNS, 'renderImage'], vars: ['IMG_SWITCHES', 'IMG_NUMBER_FIELDS'], env }, 'renderImage()');
    return { hidden: nodes['row-img-follow'].hidden, on: switches['sw-img-follow'] };
  }
  assert.deepEqual(scenario({ enabled: true, minSize: 100, thinking: false }), { hidden: true, on: false }, '舊伺服器沒有這個鍵：藏起來');
  assert.deepEqual(scenario({ enabled: true, minSize: 100, thinking: false, follow: true }), { hidden: false, on: true });
  assert.deepEqual(scenario({ enabled: true, minSize: 100, thinking: false, follow: false }), { hidden: false, on: false });
  const T = run({ fns: IMG_FNS, vars: ['IMG_SWITCHES', 'IMG_NUMBER_FIELDS'], env: { tk: tkId } }, '{ IMG_SWITCHES }');
  const f = T.IMG_SWITCHES.find((x) => x.id === 'sw-img-follow');
  assert.deepEqual(f.patch(false), { image: { follow: false } });
  assert.ok(serverAccepts(f.patch(true)) && serverAccepts(f.patch(false)));
  assert.equal(f.get(imgPublic(config.defaultConfig().image)), true, '預設開');
});

// 翻譯引擎（image.translator，plans/yakuru-image-one-pipeline.md 第 1 節）
const IMG_TR_FNS = ['imageAvailable', 'img', 'renderImageTranslator', 'mangaLocalInstalled', 'imgTranslatorOptions', 'renderMangaGate', 'compAvailable', 'gateMissing', 'haasGateOff', 'setGated'];
const IMG_ON = { enabled: true, minSize: 100, thinking: false, follow: true, translator: 'claude' };
const imgWith = (translator) => ({ ...IMG_ON, translator });
function imgTrScenario(image, { comp = null, meta = {}, plamo = null } = {}) {
  const nodes = {};
  const node = (id) => (nodes[id] = nodes[id] || { id, hidden: true, inert: false, _cls: new Set(), get classList() { const s = this._cls; return { toggle: (c, on) => (on ? s.add(c) : s.delete(c)) }; } });
  const dd = { opts: null, value: undefined, setOptions(o) { this.opts = o; }, setValue(v) { this.value = v; } };
  const env = {
    state: { settings: image === undefined ? { general: {} } : { general: {}, image }, meta, comp, haasStatus: null }, $: node,
    t: (k) => `<${k}>`, tk: tkId, hasOwn: (o, k) => Object.prototype.hasOwnProperty.call(o, k), plamoUsable: () => plamo, ddImgTranslator: dd,
  };
  run({ fns: IMG_TR_FNS, vars: GATE_VARS, env }, 'renderImageTranslator()');
  const hint = nodes['img-local-gate'] && {
    shown: !nodes['img-local-gate'].hidden, warn: nodes['img-local-gate']._cls.has('imt-row-warn'),
    text: ['tip', 'missing'].filter((k) => !nodes[`img-local-gate-${k}`].hidden).join(),
  };
  return {
    nodes, dd, hint, disabled: (dd.opts || []).filter((o) => o.disabled).map((o) => o.value),
    thinkingOff: Boolean(nodes['row-img-thinking'] && nodes['row-img-thinking'].inert && nodes['row-img-thinking']._cls.has('imt-gated')),
    plamoGate: nodes['img-plamo-gate'] && !nodes['img-plamo-gate'].hidden,
  };
}

test('圖片翻譯的卡片只有一個「翻譯引擎」下拉（總開關下面、預設隱藏）；舊的漫畫開關與兩列拿掉；下拉送出 image.translator；提示各有「去安裝」', () => {
  const card = HTML.slice(HTML.indexOf('id="h-img"'), HTML.indexOf('id="st-image"'));
  assert.equal(card.split('id="slot-').length - 1, 1);
  assert.doesNotMatch(HTML, /img-manga|img\.manga|mangaEngine|mangaTranslator|image\.manga/);
  assert.match(markupTag('row-img-translator'), /^<div class="imt-row" id="row-img-translator" hidden>$/);
  assert.match(markup, /id="img-local-gate" hidden>.*<a href="#env" data-gate="mangaLocal" data-i18n="gate\.goInstall"><\/a><\/div>/);
  assert.match(markup, /id="img-plamo-gate" hidden>.*<a href="#env" data-gate="plamo" data-i18n="gate\.goInstall"><\/a><\/div>/);
  assert.match(mainCode, /labelId: 'lbl-img-translator',\n    onChange: function \(v\) \{ save\('image', \{ image: \{ translator: v \} \}\); \}/);
  assert.match(mainCode, /\$\('slot-img-translator'\)\.appendChild\(ddImgTranslator\.el\);/);
  assert.match(extractFn('renderCompGates'), /renderLiveAsr\(\);\n\s*renderImageTranslator\(\);/);
  assert.match(extractFn('route'), /page === 'image'\) renderImageTranslator\(\);/);
  for (const [from, to] of [['save', 'renderAll'], ['renderAll', 'applyUiLang'], ['applyUiLang', 'renderEnv'], ['renderEnv', 'renderCompGates']]) {
    assert.ok(extractFn(from).includes(`${to}(`), `存檔、換語言後要重畫：${from} → ${to}`);
  }
  assert.doesNotMatch(extractFn('renderImageTranslator'), /save\(|api\(|state\.settings\s*=/, '只改畫面、不送設定');
});

test('翻譯引擎的文字：三語都說清楚送出什麼、試用、元件名稱一致；不用術語，也不寫「本機模式」', () => {
  const want = {
    'zh-TW': [/只送出讀到的文字，不送圖片/, /不會用到 Claude/, /試用，翻譯可能不準/, /選 Claude 會把圖片交給 Claude/],
    en: [/only the text that was read is sent, not the image/, /Neither uses Claude/, /experimental, so translations may be inaccurate/, /the image itself goes to Claude/],
    ja: [/文字だけを送り、画像は送りません/, /Claude は使わず/, /試験提供中で、翻訳が正確でない/, /画像を Claude に渡します/],
  };
  const name = { 'zh-TW': '「漫畫本機翻譯」', en: '"Local manga translation"', ja: '「漫画のローカル翻訳」' };
  for (const lang of LANGS) {
    const d = I18N[lang];
    for (const re of want[lang]) assert.match(d['img.translatorDesc'], re, lang);
    for (const k of ['img.localTip', 'img.localMissing']) assert.ok(d[k].includes(name[lang]), `${lang} ${k}`);
    assert.ok(d['comp.nameMangaLocal'].startsWith(name[lang].slice(1, -1)), lang);
    assert.equal(d['field.image.translator'], d['img.translatorTitle']);
    assert.equal(d['detail.image.translator'], d['detail.live.engine']);
    for (const k of ['img.translatorDesc', 'img.localTip', 'img.localMissing']) assert.doesNotMatch(d[k], /manga-local|llama|torch|CUDA|VRAM|OCR/i, `${lang} ${k}`);
    for (const [k, v] of Object.entries(d)) assert.doesNotMatch(v, /本機模式|\blocal mode\b|ローカルモード|選「本機」/, `${lang} ${k}`);
  }
});

test('翻譯引擎的選項與提示：舊伺服器藏起來；元件沒裝時 Google、PLaMo 不能選——選 Claude 是一行提示，選 Google／PLaMo 是醒目的「不能翻」；裝好都可選；PLaMo 用不了只擋 PLaMo', () => {
  assert.equal(run({ fns: IMG_TR_FNS, vars: GATE_VARS, env: { state: { settings: null } } }, 'renderImageTranslator()'), undefined);
  for (const image of [undefined, { enabled: true, minSize: 100, manga: true, mangaEngine: 'local' }]) {
    const old = imgTrScenario(image);
    assert.deepEqual([old.nodes['row-img-translator'].hidden, old.dd.opts, old.thinkingOff], [true, null, false]);
  }
  for (const meta of [{}, { mangaLocal: { installed: false } }, { mangaLocal: null }, { mangaLocal: { installed: 'yes' } }]) {
    const r = imgTrScenario(IMG_ON, { meta });
    assert.deepEqual([r.nodes['row-img-translator'].hidden, r.dd.value, r.disabled], [false, 'claude', ['google', 'plamo']]);
    assert.deepEqual(r.hint, { shown: true, warn: false, text: 'tip' });
  }
  for (const v of ['google', 'plamo']) {
    const r = imgTrScenario(imgWith(v));
    assert.deepEqual([r.dd.value, r.disabled, r.hint], [v, ['google', 'plamo'], { shown: true, warn: true, text: 'missing' }]);
  }
  const ok = { mangaLocal: { installed: true } };
  let r = imgTrScenario(IMG_ON, { meta: ok, plamo: true });
  assert.deepEqual([r.disabled, r.hint.shown, r.plamoGate], [[], false, false]);
  assert.deepEqual(r.dd.opts, [
    { value: 'google', label: '<model.google>', short: '<model.google.short>' }, { value: 'plamo', label: '<model.plamo>' }, { value: 'claude', label: 'Claude' },
  ]);
  r = imgTrScenario(imgWith('plamo'), { meta: ok, plamo: false });
  assert.deepEqual([r.dd.value, r.disabled, r.dd.opts[1].label, r.plamoGate], ['plamo', ['plamo'], '<model.plamoMissing>', true]);
  assert.equal(imgTrScenario(imgWith('plamo'), { plamo: false }).plamoGate, false, '元件沒裝時只留一行提示');
  for (const v of ['claude', 'google']) assert.equal(imgTrScenario(imgWith(v), { meta: ok, plamo: false }).plamoGate, false, `選 ${v}：沒有顯示卡的人不該一直看到 PLaMo 的提示`);
});

test('翻譯引擎：元件裝了沒以環境頁的清單為準，清單沒有這一項才看 meta', () => {
  const all = (status) => Object.fromEntries(componentsMod.COMPONENT_IDS.map((id) => [id, status]));
  const shown = (comp, installed) => imgTrScenario(IMG_ON, { comp: compList(comp), meta: { mangaLocal: { installed } } }).hint.shown;
  assert.equal(shown(all('installed'), false), false, '環境頁剛裝好');
  assert.equal(shown({ ...all('installed'), 'manga-local': 'missing' }, true), true, '環境頁剛移除');
  assert.equal(shown({ 'python-env': 'installed', 'image-render': 'installed' }, true), false, '舊伺服器的清單沒有這一項');
});

test('「先思考」只有選 Claude 才能按；圖片翻譯的套件沒裝時跟著整張卡變灰', () => {
  const all = Object.fromEntries(componentsMod.COMPONENT_IDS.map((id) => [id, 'installed']));
  const off = (v, comp = all) => imgTrScenario(imgWith(v), { comp: compList(comp) }).thinkingOff;
  assert.deepEqual([off('google'), off('plamo'), off('claude')], [true, true, false]);
  assert.equal(off('claude', { ...all, 'image-render': 'missing' }), true);
});

test('翻譯紀錄表：模型欄 local（圖片翻譯選 Google／PLaMo）顯示三語的「本機」短名，不顯示原字串；Google 與 Claude 模型照舊', () => {
  const mk = (tag, cls, text) => ({ tag, cls, textContent: text, title: '', children: [], appendChild(c) { this.children.push(c); } });
  const nodes = { 'history-body': { children: [], replaceChildren() { this.children = []; }, appendChild(c) { this.children.push(c); } }, 'history-wrap': {}, 'history-empty': {} };
  const env = {
    $: (id) => nodes[id], el: mk, formatTime: () => 'T', codeLabel: (p, v) => `${p}${v}`, formatDuration: () => 'D',
    t: (k) => `<${k}>`, tk: tkId, hasKey: () => true, setTitle: () => {},
  };
  run({ fns: ['renderHistory'], vars: ['MODEL_LABELS'], env }, `renderHistory(${JSON.stringify([
    { task: 'image', model: 'local', ok: true }, { task: 'image', model: 'google', ok: true }, { task: 'image', model: 'sonnet', ok: true }, { task: 'image', model: 'qwen', ok: true },
  ])})`);
  assert.deepEqual(nodes['history-body'].children.map((tr) => tr.children[2].textContent), ['<img.localShort>', 'Google', 'Sonnet', 'qwen']);
  for (const lang of LANGS) assert.ok(I18N[lang]['img.localShort'] && I18N[lang]['img.localShort'] !== 'local', lang);
});

test('圖片翻譯：找不到 Claude 時，選 Google／PLaMo → 圖片頁不提示、模型分頁不標、環境頁不列為暫停；選 Claude 或舊伺服器照舊', () => {
  function marks(image, iso = { ok: false, reasonCode: 'CLAUDE_NOT_FOUND' }) {
    const nodes = {};
    const $ = (id) => (nodes[id] = nodes[id] || { hidden: true });
    const settings = { ...config.toPublicSettings(config.defaultConfig()), image };
    run({ fns: ['liveAvailable', 'lv', 'mdl', 'plamoTaskList', 'plamoSelectable', 'claudeMissing', 'claudeOnlyTask', 'renderClaudeMarks'], env: { state: { settings, meta: {}, iso, comp: null }, $ } }, 'renderClaudeMarks()');
    return [nodes['img-claude-gate'].hidden, nodes['m-claude-image'].hidden];
  }
  const paused = (image) => /圖片翻譯/.test(fallbackText(clState('missing'), { ...config.toPublicSettings(config.defaultConfig()), image }));
  for (const [image, hidden] of [[imgWith('google'), true], [imgWith('plamo'), true], [IMG_ON, false], [{ enabled: true, minSize: 100 }, false]]) {
    assert.deepEqual(marks(image), [hidden, hidden], JSON.stringify(image));
    assert.equal(paused(image), !hidden, JSON.stringify(image));
  }
  assert.deepEqual(marks(IMG_ON, null), [true, true], 'Claude 找得到：都不顯示');
});

test('圖片翻譯：Claude 沒裝或沒登入而暫時改用 Google（plans/yakuru-image-one-pipeline.md 第 1 節）：圖片頁說明只送文字、不標「需要 Claude Code」；沒有替代引擎照舊標；三語文案', () => {
  let fallbackShown = null;
  function marks(image, iso = { ok: false, reasonCode: 'CLAUDE_NOT_FOUND' }, claude = null) {
    const nodes = {};
    const $ = (id) => (nodes[id] = nodes[id] || { hidden: true });
    const settings = { ...config.toPublicSettings(config.defaultConfig()), image };
    run({ fns: ['liveAvailable', 'lv', 'mdl', 'plamoTaskList', 'plamoSelectable', 'claudeMissing', 'claudeOnlyTask', 'renderClaudeMarks'], env: { state: { settings, meta: {}, iso, comp: null, claude }, $ } }, 'renderClaudeMarks()');
    fallbackShown = !nodes['img-claude-fallback'].hidden;
    return [nodes['img-claude-gate'].hidden, nodes['m-claude-image'].hidden];
  }
  const google = { ...CL_NONE, image: 'google' };
  for (const st of ['missing', 'not-logged-in']) {
    assert.deepEqual(marks(IMG_ON, undefined, clState(st, google)), [true, true], st);
    assert.equal(fallbackShown, true, st);
    assert.equal(fallbackText(clState(st, google), { models: { image: 'opus' }, image: IMG_ON }), '目前暫時改用：圖片翻譯→Google 翻譯');
  }
  assert.deepEqual(marks(IMG_ON, undefined, clState('missing')), [false, false], '沒有替代引擎：照舊標');
  assert.equal(fallbackShown, false);
  marks(imgWith('google'), undefined, clState('missing', google));
  assert.equal(fallbackShown, false, '剛改選 Google、狀態還是舊的：不說暫時改用');
  assert.match(markupTag('img-claude-fallback'), /\shidden[\s>]/);
  for (const [lang, words] of [['zh-TW', ['Google', '不送圖片']], ['en', ['Google', 'not the image']], ['ja', ['Google', '画像は送りません']]]) {
    for (const w of words) assert.ok(I18N[lang]['img.claudeFallback'].includes(w) && I18N[lang]['img.needClaude'].includes(w), `${lang} ${w}`);
    assert.ok(/沒裝或沒登入|isn't installed or signed in|ログインしていない/.test(I18N[lang]['img.translatorDesc']), lang);
    // 暫時改用 Google 時長圖也翻得了：plans/yakuru-webtoon.md〈走哪條路〉
    for (const [k, v] of Object.entries(I18N[lang])) assert.doesNotMatch(v, /很長的圖除外|很長的圖要等|not very long images|very long images (are not covered|have to wait)|とても長い画像(は|を除く)/i, `${lang} ${k}`);
  }
});

test('翻譯引擎的文字：三語都寫明選 Claude 會送圖片、裝了元件時漫畫與部分條漫通常只送文字；選 Google、PLaMo 與暫時改用 Google 都要這個元件', () => {
  const want = {
    'zh-TW': [/選 Claude 會把圖片交給 Claude；有這個元件時，漫畫與部分條漫通常只送文字。/, /兩個都要裝「漫畫本機翻譯」/, /日文條漫可用，韓文還不穩/, /沒裝或沒登入時，有元件就暫時改用 Google 翻譯/],
    en: [/the image itself goes to Claude; with that component installed, usually only the text is sent for comics and some webtoons\./, /both need "Local manga translation"/, /Korean is still unreliable/, /isn't installed or signed in, Google Translate is used for the time being if you have the component/],
    ja: [/画像を Claude に渡します。このコンポーネントがあれば、漫画と一部の縦読み漫画は通常、文字だけを渡します。/, /どちらも「漫画のローカル翻訳」が必要/, /韓国語はまだ不安定/, /ログインしていない間は、コンポーネントがあれば一時的に Google 翻訳を使います/],
  };
  for (const lang of LANGS) for (const re of want[lang]) assert.match(I18N[lang]['img.translatorDesc'], re, lang);
});

test('翻譯引擎的選項過得了伺服器驗證（config.js）、和伺服器的清單一樣；亂填被拒；預設 Claude', () => {
  const values = run({ fns: ['imgTranslatorOptions'], env: { t: (k) => k, tk: tkId } }, 'imgTranslatorOptions(true, true)').map((o) => o.value);
  assert.deepEqual(values, [...config.IMAGE_TRANSLATORS]);
  for (const v of values) assert.ok(serverAccepts({ image: { translator: v } }), v);
  assert.ok(!serverAccepts({ image: { translator: 'deepl' } }));
  assert.equal(imgPublic(config.defaultConfig().image).image.translator, 'claude');
});

const imgSettings = (image, models = {}) => config.toPublicSettings(config.deepMerge(config.defaultConfig(), { models, image }));
const IMG_META = (installed) => ({ allowedModels: [...config.ALLOWED_MODELS], plamoTasks: [...config.PLAMO_TASKS], googleTasks: [...config.GOOGLE_TASKS, 'live'], mangaLocal: { installed } });

test('模型分頁的圖片那一格：也列 PLaMo 3 與 Google（變灰規則和圖片翻譯頁同一套）、選著的照常顯示；變灰時下面一行說明＋「去安裝」；舊伺服器只有 Claude', () => {
  const claude = [['opus', 'Opus'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku']];
  const all = (over = {}) => compList({ ...Object.fromEntries(componentsMod.COMPONENT_IDS.map((id) => [id, 'installed'])), ...over });
  const found = { state: 'stopped', serverFound: true, modelFound: true };
  const on = [...claude, ['plamo', 'model.plamo'], ['google', 'model.google']];
  const off = [...claude, ['plamo', 'model.plamo', 'disabled'], ['google', 'model.google', 'disabled']];
  const noPlamo = [...claude, PLAMO_OFF, ['google', 'model.google']];
  const cases = [
    ['裝好、選 Claude', { translator: 'claude' }, IMG_META(true), { plamoStatus: found }, on, 'sonnet', null],
    ['裝好、選 Google', { translator: 'google' }, IMG_META(true), { plamoStatus: found }, on, 'google', null],
    ['裝好、選 PLaMo', { translator: 'plamo' }, IMG_META(true), { plamoStatus: found }, on, 'plamo', null],
    ['沒裝、選 Claude', { translator: 'claude' }, IMG_META(false), { plamoStatus: found }, off, 'sonnet', [false, 'tip']],
    ['沒裝、選著 Google', { translator: 'google' }, IMG_META(false), { plamoStatus: found }, off, 'google', [true, 'missing']],
    ['裝好、PLaMo 找不到檔、選著 PLaMo', { translator: 'plamo' }, IMG_META(true), { plamoStatus: { ...found, modelFound: false } }, noPlamo, 'plamo', null],
    ['清單：剛裝好', { translator: 'claude' }, IMG_META(false), { plamoStatus: found, comp: all() }, on, 'sonnet', null],
    ['清單：剛移除', { translator: 'google' }, IMG_META(true), { plamoStatus: found, comp: all({ 'manga-local': 'missing' }) }, off, 'google', [true, 'missing']],
    ['清單：沒有 llama-server', { translator: 'claude' }, IMG_META(true), { plamoStatus: found, comp: all({ 'llama-server': 'missing' }) }, noPlamo, 'sonnet', null],
  ];
  for (const [name, image, meta, ctx, opts, value, gate] of cases) {
    const got = modelOptionsFor(meta, { settings: imgSettings(image, { image: 'sonnet' }), ...ctx });
    assert.deepEqual([got.image, got._values.image, got._imgGate], [opts, value, gate], name);
  }
  assert.equal(modelOptionsFor(IMG_META(true), { settings: imgSettings({}) })._raw.image.find((o) => o.value === 'google').short, '<model.google.short>');
  const old = modelOptionsFor(IMG_META(false), { settings: imgPublic({ enabled: true, minSize: 100 }) });
  assert.deepEqual([old.image, old._values.image, old._imgGate], [claude, 'opus', null], '舊伺服器');
  const row = HTML.slice(HTML.indexOf('id="slot-m-image"'), HTML.indexOf('id="slot-m-live"'));
  assert.match(row, /id="m-img-gate" hidden><span id="m-img-gate-tip" data-i18n="img\.localTip"><\/span><span id="m-img-gate-missing" data-i18n="img\.localMissing" hidden><\/span> <a href="#env" data-gate="mangaLocal" data-i18n="gate\.goInstall"><\/a>/);
});

test('模型分頁的圖片那一格：選著 Google／PLaMo 而且漫畫元件裝好時，下面提示還在試用；選 Claude、沒裝元件、舊伺服器不提示；三語', () => {
  const all = (over = {}) => compList({ ...Object.fromEntries(componentsMod.COMPONENT_IDS.map((id) => [id, 'installed'])), ...over });
  const shown = (image, installed, comp = null) => modelOptionsFor(IMG_META(installed), { settings: imgSettings(image), comp })._imgExperimental;
  for (const translator of ['google', 'plamo']) {
    assert.equal(shown({ translator }, true), true, translator);
    assert.equal(shown({ translator }, false), false, `${translator} 沒裝`);
    assert.equal(shown({ translator }, false, all()), true, `${translator} 清單：剛裝好`);
    assert.equal(shown({ translator }, true, all({ 'manga-local': 'missing' })), false, `${translator} 清單：剛移除`);
  }
  assert.equal(shown({ translator: 'claude' }, true), false, 'Claude');
  assert.equal(modelOptionsFor(IMG_META(true), { settings: imgPublic({ enabled: true, minSize: 100 }) })._imgExperimental, false, '舊伺服器');
  const row = HTML.slice(HTML.indexOf('id="slot-m-image"'), HTML.indexOf('id="slot-m-live"'));
  assert.match(row, /<p class="imt-row-desc" id="m-img-experimental" data-i18n="img\.experimental" hidden><\/p>/);
  assert.deepEqual(LANGS.map((lang) => I18N[lang]['img.experimental']), [
    '圖片翻譯用 Google 翻譯或 PLaMo 3 還在試用，可能不準。',
    'Translating images with Google Translate or PLaMo 3 is still experimental and may be inaccurate.',
    '画像翻訳での Google 翻訳と PLaMo 3 は試用中です。正確でない場合があります。',
  ]);
});

test('模型分頁的圖片那一格送出：Google／PLaMo 只改 image.translator；Claude 模型同一次送 models.image 與 translator claude；舊伺服器只送 models.image；都過得了伺服器驗證', () => {
  const T = run({ fns: ['modelPatch', 'liveAvailable', 'lv', 'mdl', 'imageAvailable', 'img'] }, 'modelPatch');
  const s = imgSettings({ translator: 'google' });
  const sent = [[T('image', 'google', s), { image: { translator: 'google' } }], [T('image', 'plamo', s), { image: { translator: 'plamo' } }],
    [T('image', 'sonnet', s), { models: { image: 'sonnet' }, image: { translator: 'claude' } }],
    [T('image', 'sonnet', imgPublic({ enabled: true, minSize: 100 })), { models: { image: 'sonnet' } }]];
  for (const [got, want] of sent) { assert.deepEqual(got, want); assert.ok(serverAccepts(got), JSON.stringify(got)); }
});

test('模型分頁與圖片翻譯頁是同一個設定：任一邊改、存檔成功或失敗、重讀之後兩邊都一致', async () => {
  const dd = () => ({ opts: [], value: null, setOptions(o) { this.opts = o; }, setValue(v) { this.value = v; } });
  const node = () => ({ hidden: true, classList: { toggle() {} } });
  const nodes = {};
  let server = imgSettings({ translator: 'claude' }, { image: 'opus' });
  let refuse = false;
  const state = { settings: server, meta: IMG_META(true), comp: null, page: 'models', plamoStatus: null, liveStatus: null, haasStatus: null };
  const tab = dd();
  const page = dd();
  const errors = [];
  let redrawn;
  const env = {
    ...gateEnv(), state, $: (id) => (nodes[id] ||= node()), t: tkId, tk: tkId, modelDropdowns: { image: tab }, ddImgTranslator: page, saveChain: Promise.resolve(), savesPending: 0,
    MODEL_LABELS: run({ vars: ['MODEL_LABELS'] }, 'MODEL_LABELS'), msg: tkId, setStatus() {}, setRestart() {}, plamoPage: () => false, refreshLiveStatus() {},
    setErrorStatus: (section, e) => errors.push([section, e.details[0].path]), document: { dispatchEvent() {} }, CustomEvent: class {},
    renderPlamoSize() {}, renderPlamoParallel() {}, renderVram() {}, renderAll() {}, renderWebpage() {}, renderWrite() {}, renderImage() {}, renderLive() {}, renderChat: () => redrawn(),
    api: async (method, p, patch) => {
      if (method === 'GET') return { settings: server, meta: state.meta };
      if (refuse) throw Object.assign(new Error('x'), { code: 'INVALID_SETTINGS', details: [{ path: 'image.translator' }] });
      assert.ok(serverAccepts(patch), JSON.stringify(patch));
      server = config.deepMerge(server, patch);
      return { settings: server, restartRequired: false };
    },
  };
  const own = ['renderPlamoSize', 'plamoSizeOptions', 'renderPlamoParallel'];
  const page$ = run({ fns: ['save', 'renderImageTranslator', 'haasGateOff', 'setGated', ...MODEL_OPT_FNS.filter((n) => !own.includes(n))], env }, '{ save, modelPatch, renderModelOptions, renderImageTranslator }');
  const go = async (section, patch) => {
    await new Promise((r) => { redrawn = r; page$.save(section, patch); });
    page$.renderModelOptions();
    page$.renderImageTranslator();
    return [tab.value, page.value, server.models.image];
  };
  const pick = (v) => go('models', page$.modelPatch('image', v, state.settings));
  assert.deepEqual(await pick('google'), ['google', 'google', 'opus']);
  assert.deepEqual(await pick('sonnet'), ['sonnet', 'claude', 'sonnet']);
  assert.deepEqual(await go('image', { image: { translator: 'plamo' } }), ['plamo', 'plamo', 'sonnet']);
  assert.deepEqual(await go('image', { image: { translator: 'claude' } }), ['sonnet', 'claude', 'sonnet']);
  refuse = true;
  assert.deepEqual(await pick('google'), ['sonnet', 'claude', 'sonnet'], '存檔失敗：兩邊都還原');
  assert.deepEqual(errors, [['models', 'image.translator']]);
  server = config.deepMerge(server, { image: { translator: 'google' } });
  assert.deepEqual(await pick('haiku'), ['google', 'google', 'sonnet'], '失敗後重讀到別處改的值');
});

test('模型分頁的 Google 說明也列出圖片翻譯（看 image.translator）', () => {
  const got = modelOptionsFor(IMG_META(true), { settings: imgSettings({ translator: 'google' }) });
  assert.equal(got._googleNoteText, '<models.googleNote|list=<task.image>>');
});

test('圖片翻譯的版本提示：< 0.10.0 顯示太舊、偵測不到顯示沒裝、>= 0.10.0 隱藏；跟著 renderUserscript() 重畫；腳本本身就是 0.10.0 以上', () => {
  function scenario(attr) {
    const nodes = { 'img-us-gate': { hidden: true }, 'img-us-gate-text': { textContent: '' } };
    const env = {
      tk: tkId, t: (k, v) => (v ? `${k}|${JSON.stringify(v)}` : k), $: (id) => nodes[id], state: {},
      document: { documentElement: { getAttribute: (x) => (x === 'data-imt-userscript' ? attr : null) } },
    };
    run({ fns: ['validScriptVersion', 'compareVersions', 'scriptGateNotice', 'renderImageGate'], env }, 'renderImageGate()');
    return nodes['img-us-gate'].hidden ? null : nodes['img-us-gate-text'].textContent;
  }
  for (const old of ['0.9.9', '0_9_9', '0.9.10', '0.8.0']) assert.equal(scenario(old), `us.imgGateOld|${JSON.stringify({ version: old.replace(/_/g, '.') })}`, old);
  for (const ok of ['0.10.0', '0_10_0', '0.10.1', '1.0.0']) assert.equal(scenario(ok), null, ok);
  for (const none of ['', 'abc', null]) assert.equal(scenario(none), 'us.imgGateNone');
  assert.match(extractFn('renderUserscript'), /renderWriteGate\(\);\s*renderImageGate\(\);/);
  assert.doesNotMatch(extractFn('renderImageGate'), /disabled|page-image|nav-image/);
  assert.equal(scenario(usInput.VERSION), null);
  const pageHtml = HTML.slice(HTML.indexOf('id="page-image"'));
  assert.ok(pageHtml.indexOf('id="img-us-gate"') < pageHtml.indexOf('class="imt-card"'));
});

// ---------------------------------------------------------------------------
// 載入器自動更新時的柔性提示：設定頁上載入器刻意只跑內建版，<html data-imt-userscript> 永遠是安裝時的版本；
// 0.8.0 以上的安裝會把伺服器上的新版下載下來在其他網頁跑（X 等禁止動態執行的網站除外）。
// 前提是伺服器開了 userscriptAutoUpdate（預設 true；關著時 /userscript/latest 回 403、不會自動更新）
// ---------------------------------------------------------------------------

// GET /api/settings 實際回的設定形狀；auto＝userscriptAutoUpdate 的值，'missing'＝舊伺服器沒有這欄
function serverSettings(auto) {
  const s = config.toResponseSettings({ ...config.defaultConfig(), token: 'x'.repeat(32), userscriptAutoUpdate: auto === 'missing' ? false : auto });
  if (auto === 'missing') delete s.userscriptAutoUpdate;
  return s;
}

function autoGateScenario(fn, attr, served, loader, settings = serverSettings(true)) {
  const prefix = fn === 'renderWriteGate' ? 'wrt' : 'img';
  const nodes = { [`${prefix}-us-gate`]: { hidden: true }, [`${prefix}-us-gate-text`]: { textContent: '' } };
  const attrs = { 'data-imt-userscript': attr, 'data-imt-loader': loader };
  const env = {
    tk: tkId, t: (k, v) => (v ? `${k}|${JSON.stringify(v)}` : k), $: (id) => nodes[id],
    state: { meta: served === undefined ? {} : { userscriptVersion: served }, settings },
    document: { documentElement: { getAttribute: (x) => (x in attrs && attrs[x] !== undefined ? attrs[x] : null) } },
  };
  run({ fns: ['validScriptVersion', 'compareVersions', 'scriptGateNotice', fn], env }, `${fn}()`);
  return nodes[`${prefix}-us-gate`].hidden ? null : nodes[`${prefix}-us-gate-text`].textContent;
}

test('自動更新提示：已裝 0.8.0 以上、伺服器上的腳本達門檻 → 寫作／圖片分頁不叫重裝，改出自動更新提示（帶伺服器版本與偵測到的版本）', () => {
  assert.equal(autoGateScenario('renderImageGate', '0.8.0', '0.10.0'), `us.imgGateAuto|${JSON.stringify({ latest: '0.10.0', version: '0.8.0' })}`);
  assert.equal(autoGateScenario('renderWriteGate', '0.8.0', '0.10.0'), `us.wrtGateAuto|${JSON.stringify({ latest: '0.10.0', version: '0.8.0' })}`);
  assert.equal(autoGateScenario('renderImageGate', '0_9_5', '0.10.2'), `us.imgGateAuto|${JSON.stringify({ latest: '0.10.2', version: '0.9.5' })}`);
  // 載入器沒停用（none＝還沒下載、或已存覆蓋版的版本）都算會自動更新
  for (const loader of ['none', '0.10.0', 'invalid']) {
    assert.equal(autoGateScenario('renderImageGate', '0.8.0', '0.10.0', loader), `us.imgGateAuto|${JSON.stringify({ latest: '0.10.0', version: '0.8.0' })}`, loader);
  }
  // 伺服器上的版本只到寫作輔助的門檻：寫作出柔性提示、圖片照舊
  assert.equal(autoGateScenario('renderWriteGate', '0.8.0', '0.9.0'), `us.wrtGateAuto|${JSON.stringify({ latest: '0.9.0', version: '0.8.0' })}`);
  assert.equal(autoGateScenario('renderImageGate', '0.8.0', '0.9.0'), `us.imgGateOld|${JSON.stringify({ version: '0.8.0' })}`);
  // 已達門檻 → 不提示
  assert.equal(autoGateScenario('renderImageGate', '0.10.0', '0.10.0'), null);
  assert.equal(autoGateScenario('renderWriteGate', '0.9.0', '0.10.0'), null);
  // 實際畫面的文字（繁中）：寫出伺服器版本與偵測版本；背景下載（開設定頁就會檢查）、下載完回該網頁重新整理、最晚約 10 分鐘；
  // 想立即生效或在 X 等網站用就按「重新安裝腳本」。不再寫「重新整理兩次」（一般網站載入時不查新版）
  const zh = (k, v) => I18N['zh-TW'][k].replace(/\{(\w+)\}/g, (m, n) => v[n]);
  const text = zh('us.imgGateAuto', { latest: '0.10.0', version: '0.8.0' });
  assert.match(text, /0\.10\.0/);
  assert.match(text, /0\.8\.0/);
  assert.match(text, /背景下載/);
  assert.match(text, /開這個設定頁時會檢查/);
  assert.match(text, /距上次檢查不到 10 分鐘時會略過/);
  assert.match(text, /10 分鐘後再重新整理一次這個設定頁/);
  assert.match(text, /下載完後回到該網頁重新整理即可/);
  assert.doesNotMatch(text, /最晚/, '光等 10 分鐘不會觸發下載，不能寫「最晚約 10 分鐘」');
  assert.match(text, /想立即生效/);
  assert.doesNotMatch(text, /兩次/);
  assert.notEqual(text, zh('us.imgGateOld', { version: '0.8.0' }));
});

test('自動更新提示：伺服器沒開 userscriptAutoUpdate（false、舊伺服器沒有這欄、設定還沒載入）→ 寫作／圖片分頁照舊叫重裝；開了才出自動更新提示', () => {
  for (const fn of ['renderImageGate', 'renderWriteGate']) {
    const old = fn === 'renderImageGate' ? 'us.imgGateOld' : 'us.wrtGateOld';
    const auto = fn === 'renderImageGate' ? 'us.imgGateAuto' : 'us.wrtGateAuto';
    for (const [label, settings] of [['false', serverSettings(false)], ['缺少', serverSettings('missing')], ['字串 true', { ...serverSettings(true), userscriptAutoUpdate: 'true' }], ['settings 為 null', null], ['settings 沒有', undefined]]) {
      assert.equal(autoGateScenario(fn, '0.8.0', '0.10.0', 'none', settings === undefined ? {} : settings), `${old}|${JSON.stringify({ version: '0.8.0' })}`, `${fn} ${label}`);
    }
    assert.equal(autoGateScenario(fn, '0.8.0', '0.10.0', 'none', serverSettings(true)), `${auto}|${JSON.stringify({ latest: '0.10.0', version: '0.8.0' })}`, `${fn} true`);
    assert.match(extractFn(fn), /\(state\.settings \|\| \{\}\)\.userscriptAutoUpdate === true/);
  }
  assert.equal(serverSettings(false).userscriptAutoUpdate, false, '伺服器關著');
  assert.ok(!('userscriptAutoUpdate' in serverSettings('missing')));
});

test('自動更新提示：沒有載入器的舊安裝（< 0.8.0）、載入器被停用、伺服器版本讀不到或也不夠新 → 照舊叫重裝；沒偵測到腳本 → 照舊', () => {
  for (const fn of ['renderImageGate', 'renderWriteGate']) {
    const old = fn === 'renderImageGate' ? 'us.imgGateOld' : 'us.wrtGateOld';
    const none = fn === 'renderImageGate' ? 'us.imgGateNone' : 'us.wrtGateNone';
    for (const v of ['0.7.0', '0.7.9', '0.6.0', '0.4.0']) assert.equal(autoGateScenario(fn, v, '0.10.0'), `${old}|${JSON.stringify({ version: v })}`, `${fn} ${v}`);
    assert.equal(autoGateScenario(fn, '0.8.0', '0.10.0', 'off'), `${old}|${JSON.stringify({ version: '0.8.0' })}`, `${fn} 載入器停用`);
    for (const served of [undefined, null, '', 'latest', '0.10', 3]) {
      assert.equal(autoGateScenario(fn, '0.8.0', served), `${old}|${JSON.stringify({ version: '0.8.0' })}`, `${fn} served=${JSON.stringify(served)}`);
    }
    assert.equal(autoGateScenario(fn, '0.8.0', '0.8.5'), `${old}|${JSON.stringify({ version: '0.8.0' })}`, `${fn} 伺服器也太舊`);
    for (const attr of [null, '', 'abc']) assert.equal(autoGateScenario(fn, attr, '0.10.0'), none, `${fn} ${JSON.stringify(attr)}`);
  }
  // 伺服器版本取自 meta.userscriptVersion、載入器狀態取自 <html data-imt-loader>
  for (const fn of ['renderImageGate', 'renderWriteGate']) {
    assert.match(extractFn(fn), /\(state\.meta \|\| \{\}\)\.userscriptVersion/);
    assert.match(extractFn(fn), /getAttribute\('data-imt-loader'\)/);
  }
});

test('自動更新提示：伺服器頁「瀏覽器腳本」一列——已裝 0.8.0 以上、伺服器開了 userscriptAutoUpdate 且較新時說明會自動更新（仍給安裝連結）；< 0.8.0、載入器停用、伺服器沒開自動更新照舊顯示有新版', () => {
  const scriptStatus = run({ fns: ['validScriptVersion', 'compareVersions', 'scriptStatus'], env: { tk: tkId } }, 'scriptStatus');
  const pick = (r) => [r.key, r.vars, r.canInstall];
  const on = serverSettings(true).userscriptAutoUpdate === true;
  assert.deepEqual(pick(scriptStatus('0.8.0', '0.10.0', null, on)), ['us.autoUpdate', { latest: '0.10.0', current: '0.8.0' }, true]);
  assert.deepEqual(pick(scriptStatus('0.8.0', '0.10.0', 'none', on)), ['us.autoUpdate', { latest: '0.10.0', current: '0.8.0' }, true]);
  assert.deepEqual(pick(scriptStatus('0.8.0', '0.10.0', 'off', on)), ['us.update', { latest: '0.10.0', current: '0.8.0' }, true]);
  assert.deepEqual(pick(scriptStatus('0.7.0', '0.10.0', 'none', on)), ['us.update', { latest: '0.10.0', current: '0.7.0' }, true]);
  for (const auto of [false, 'missing']) {
    const s = serverSettings(auto);
    assert.deepEqual(pick(scriptStatus('0.8.0', '0.10.0', 'none', s.userscriptAutoUpdate === true)), ['us.update', { latest: '0.10.0', current: '0.8.0' }, true], String(auto));
  }
  assert.deepEqual(pick(scriptStatus('0.8.0', '0.10.0', 'none')), ['us.update', { latest: '0.10.0', current: '0.8.0' }, true], '沒傳自動更新開關＝沒開');
  assert.deepEqual(pick(scriptStatus('0.10.0', '0.10.0', 'none', on)), ['us.installed', { v: '0.10.0' }, true]);
  assert.match(extractFn('renderUserscript'), /scriptStatus\(el\.getAttribute\('data-imt-userscript'\), \(state\.meta \|\| \{\}\)\.userscriptVersion, el\.getAttribute\('data-imt-loader'\), \(state\.settings \|\| \{\}\)\.userscriptAutoUpdate === true\)/);
});

test('自動更新提示：三語都有新鍵、佔位符一致；寫明門檻、自動更新、禁止動態執行的網站（X）要按「重新安裝」連結', () => {
  const MIN = { 'us.wrtGateAuto': '0.9.0', 'us.imgGateAuto': '0.10.0' };
  for (const lang of LANGS) {
    const d = I18N[lang];
    for (const k of ['us.wrtGateAuto', 'us.imgGateAuto', 'us.autoUpdate']) {
      assert.ok(typeof d[k] === 'string' && d[k].trim(), `${lang} 缺 ${k}`);
      assert.match(d[k], /\bX\b/, `${lang} ${k} 要點名 X`);
    }
    for (const k of ['us.wrtGateAuto', 'us.imgGateAuto']) {
      assert.deepEqual(placeholders(d[k]), ['{latest}', '{version}'], `${lang} ${k}`);
      assert.ok(d[k].includes(MIN[k]), `${lang} ${k} 要寫明 ${MIN[k]}`);
      assert.ok(d[k].includes(d['us.reinstall']), `${lang} ${k} 要提到「${d['us.reinstall']}」連結`);
      assert.match(d[k], { 'zh-TW': /10 分鐘後再重新整理一次這個設定頁/, en: /10 minutes/, ja: /10 分/ }[lang], `${lang} ${k} 要寫距上次檢查不到 10 分鐘會略過、之後再重新整理這個設定頁`);
      assert.doesNotMatch(d[k], { 'zh-TW': /最晚/, en: /at most/, ja: /遅くとも/ }[lang], `${lang} ${k} 不能寫最晚約 10 分鐘`);
      assert.match(d[k], { 'zh-TW': /這個設定頁）/, en: /this settings page again/, ja: /この設定ページをもう一度/ }[lang], `${lang} ${k} 要叫使用者再重新整理這個設定頁`);
      assert.doesNotMatch(d[k], { 'zh-TW': /兩次/, en: /twice/, ja: /2 回/ }[lang], `${lang} ${k} 不再寫重新整理兩次`);
    }
    assert.deepEqual(placeholders(d['us.autoUpdate']), ['{current}', '{latest}'], `${lang} us.autoUpdate`);
  }
});

test('安裝版較舊的提醒（每個分頁上方）：伺服器上的腳本比安裝的新才提醒；會自動更新的說明 YouTube／X 要重裝、不會的直接請重裝；一樣新、較舊、沒裝、伺服器沒腳本都不提醒', () => {
  const notice = run({ fns: ['validScriptVersion', 'compareVersions', 'scriptStatus', 'scriptOutdatedNotice'], env: { tk: tkId } }, 'scriptOutdatedNotice');
  const vars = { latest: '0.20.2', current: '0.20.1' };
  assert.deepEqual(notice('0.20.1', '0.20.2', 'none', true), { key: 'us.outdatedAuto', vars });
  assert.deepEqual(notice('0.20.1', '0.20.2', '0.20.2', true), { key: 'us.outdatedAuto', vars }, '覆蓋版已經是新的，安裝版還是舊的：照樣提醒');
  assert.deepEqual(notice('0.20.1', '0.20.2', 'off', true), { key: 'us.outdated', vars }, '載入器停用');
  assert.deepEqual(notice('0.20.1', '0.20.2', 'none', false), { key: 'us.outdated', vars }, '伺服器沒開自動更新');
  assert.deepEqual(notice('0.7.0', '0.20.2', 'none', true), { key: 'us.outdated', vars: { latest: '0.20.2', current: '0.7.0' } }, '0.8.0 以前沒有載入器');
  assert.equal(notice('0.20.2', '0.20.2', 'none', true), null);
  assert.equal(notice('0.20.3', '0.20.2', 'none', true), null, '安裝的比較新');
  assert.equal(notice(null, '0.20.2', 'none', true), null, '沒裝：另有「未偵測到」的提示');
  assert.equal(notice('<img src=x>', '0.20.2', 'none', true), null);
  assert.equal(notice('0.20.1', null, 'none', true), null, '伺服器沒有提供腳本');
  // 畫面：#us-outdated 在各分頁之前（每個分頁都看得到）、帶重新安裝連結；renderUserscript() 一起重畫
  const at = HTML.indexOf('id="us-outdated"');
  assert.ok(at > 0 && at < HTML.indexOf('id="page-general"'), '提醒放在所有分頁之前');
  assert.match(HTML.slice(at, at + 600), /id="us-outdated-text"><\/span> <a href="\/userscript\/translate\.user\.js" target="_blank" rel="noopener" data-i18n="us\.reinstall">/);
  assert.match(HTML.slice(at - 60, at + 60), /role="status" hidden>/);
  assert.match(extractFn('renderUserscript'), /renderOutdated\(\);/);
  assert.match(extractFn('renderOutdated'), /scriptOutdatedNotice\(el\.getAttribute\('data-imt-userscript'\), \(state\.meta \|\| \{\}\)\.userscriptVersion, el\.getAttribute\('data-imt-loader'\), \(state\.settings \|\| \{\}\)\.userscriptAutoUpdate === true\)/);
  assert.match(extractFn('renderOutdated'), /textContent = t\(n\.key, n\.vars\)/);
  for (const lang of LANGS) {
    const d = I18N[lang];
    for (const k of ['us.outdated', 'us.outdatedAuto']) {
      assert.ok(typeof d[k] === 'string' && d[k].trim(), `${lang} 缺 ${k}`);
      assert.deepEqual(placeholders(d[k]), ['{current}', '{latest}'], `${lang} ${k}`);
      assert.ok(d[k].includes(d['us.reinstall']), `${lang} ${k} 要提到「${d['us.reinstall']}」連結`);
    }
    assert.match(d['us.outdatedAuto'], /YouTube/, `${lang} us.outdatedAuto 要點名 YouTube`);
    assert.match(d['us.outdatedAuto'], /\bX\b/, `${lang} us.outdatedAuto 要點名 X`);
  }
});

// ---------------------------------------------------------------------------
// 直播字幕（settings.live；舊伺服器沒有這區時整個藏起來）。模型與逾時沿用 models.live、timeouts.live。
// 修訂 5：pythonPath 設定頁不能改（只從 /api/status 的 live.pythonPath／pythonFound 唯讀顯示）；whisperModel 只收白名單（下拉）。
// ---------------------------------------------------------------------------

const LIVE_FNS = ['liveAvailable', 'lv'];
const LIVE_SAMPLE = { enabled: false, whisperModel: 'medium', displayLines: 2, bilingual: false, shortcut: 'Alt+Shift+L' };
const livePublic = (live = LIVE_SAMPLE) => config.toPublicSettings({ ...config.defaultConfig(), live: { ...live, pythonPath: 'C:/secret/python.exe' } });
const LIVE_UI_KEYS = ['nav.live', 'us.liveGateOld', 'us.liveGateNone', 'us.liveGateAuto', 'live.title', 'live.desc', 'live.enabledTitle', 'live.enabledDesc',
  'live.modelTitle', 'live.modelDesc', 'live.asrTitle', 'live.asrDesc', 'live.linesTitle', 'live.linesDesc', 'live.bilingualTitle', 'live.bilingualDesc',
  'live.shortcutTitle', 'live.shortcutDesc', 'live.shortcutOff', 'live.pythonTitle', 'live.pythonDesc', 'live.pythonFound', 'live.pythonMissing', 'live.pythonUnknown',
  'live.howTitle', 'live.howDesc'];
const LIVE_TABLES = ['LIVE_SWITCHES', 'LIVE_NUMBER_FIELDS', 'LIVE_SHORTCUT_OPTIONS', 'LIVE_WHISPER_MODELS'];

test('直播字幕：字典三語都有新鍵；設定頁看得到的 live.* 每個都有 field.* 與 detail.*（清單取自 config.js）；錯誤代碼 WHISPER_*／SESSION_* 都有說明', () => {
  for (const k of LIVE_UI_KEYS) for (const lang of LANGS) assert.ok(typeof I18N[lang][k] === 'string' && I18N[lang][k].trim(), `${lang} 缺 ${k}`);
  const paths = leafPaths(livePublic().live, 'live');
  assert.deepEqual(paths.sort(), ['live.bilingual', 'live.displayLines', 'live.enabled', 'live.shortcut', 'live.whisperModel'], 'pythonPath 不在設定頁看得到的設定裡');
  for (const p of [...paths, 'models.live', 'timeouts.live']) {
    assert.ok(KEYS.includes(`field.${p}`), `缺 field.${p}`);
    assert.ok(KEYS.includes(`detail.${p}`), `缺 detail.${p}`);
  }
  assert.ok(KEYS.includes('field.live'));
  for (const code of ['WHISPER_PYTHON_NOT_FOUND', 'WHISPER_DEPS_MISSING', 'WHISPER_MODEL_MISSING', 'WHISPER_LOAD_FAILED', 'WHISPER_UNAVAILABLE', 'WHISPER_CRASHED',
    'WHISPER_TIMEOUT', 'WHISPER_TRANSCRIBE_ERROR', 'SESSION_REPLACED', 'SESSION_NOT_FOUND']) {
    for (const lang of LANGS) assert.ok(typeof I18N[lang][`err.${code}`] === 'string' && I18N[lang][`err.${code}`].trim(), `${lang} 缺 err.${code}`);
  }
  const env = { I18N, uiLang: 'zh-TW', hasOwn: (o, k) => Object.prototype.hasOwnProperty.call(o, k) };
  const formatDetail = run({ fns: ['hasKey', 't', 'fieldLabel', 'formatDetail'], env }, 'formatDetail');
  assert.equal(formatDetail({ path: 'live.displayLines', message: 'x' }), `${I18N['zh-TW']['field.live.displayLines']}：必須是 1 到 4 之間的整數`);
});

test('直播字幕：分頁開頭寫明隱私（語音只在本機轉文字、不錄音不存檔、文字交給 Claude、支援 Twitch 與 YouTube（直播與一般影片）與其他網站的影片、要手動開啟）；快捷鍵與用法說明也寫兩個網站；Python 路徑只能手動改 config.json；模型說明不再寫即時語音還沒上線', () => {
  // plans/yakuru-asr-any-site.md：「只支援 Twitch 與 YouTube」改成也支援其他網站上瀏覽器讀得到聲音的影片（另一則測試驗那一句）
  const want = {
    'zh-TW': [/只在這台電腦/, /不錄音、不存檔/, /Claude/, /支援 Twitch、YouTube（直播、Twitch 的錄影與精華片段、YouTube 一般影片）/, /手動開啟/],
    en: [/only on this computer/, /not recorded or saved/, /Claude/, /Twitch and YouTube \(live streams, Twitch past broadcasts and clips, and regular YouTube videos\)/, /turn it on yourself/],
    ja: [/このパソコンの中だけ/, /録音も保存もしません/, /Claude/, /Twitch と YouTube（配信、Twitch のアーカイブとクリップ、YouTube の通常の動画）/, /手動でオン/],
  };
  for (const lang of LANGS) {
    const d = I18N[lang];
    for (const re of want[lang]) assert.match(d['live.desc'], re, `${lang} live.desc`);
    for (const k of ['live.shortcutDesc', 'live.howDesc']) assert.ok(d[k].includes('Twitch') && d[k].includes('YouTube'), `${lang} ${k}`);
    assert.ok(d['live.pythonDesc'].includes('config.json') && d['live.pythonDesc'].includes('live.pythonPath'), `${lang} live.pythonDesc`);
    // 0.15.48（plans/imt-lite-vod-speech.md 包 6）：快捷鍵與用法說明也寫 YouTube 一般影片——暫停、拖曳保留已翻的字幕，往回拖直接顯示、不重新辨識
    const vod = { 'zh-TW': [/一般影片/, /保留已翻的字幕/, /往回拖/, /不重新辨識/], en: [/regular YouTube videos?/, /keep(?:s)? the translated captions/, /drag back/, /without recognizing (?:it|them) again/],
      ja: [/通常の動画/, /訳した字幕は残/, /巻き戻す/, /認識し直さず/] }[lang];
    assert.match(d['live.shortcutDesc'], vod[0], `${lang} live.shortcutDesc：一般影片`);
    for (const re of vod) assert.match(d['live.howDesc'], re, `${lang} live.howDesc`);
    assert.doesNotMatch(d['models.sceneDesc'], /即時語音|Live voice|リアルタイム音声|直播|Live captions|ライブ字幕/, `${lang} 模型說明不再寫即時語音還沒上線`);
    for (const k of ['us.liveGateOld', 'us.liveGateNone', 'us.liveGateAuto']) assert.match(d[k], /0\.11\.0/, `${lang} ${k}`);
    for (const k of ['us.liveGateOld', 'us.liveGateNone', 'us.liveGateAuto']) assert.ok(/0\.12\.0/.test(d[k]) && d[k].includes('YouTube'), `${lang} ${k}：YouTube 要 0.12.0`);
    assert.deepEqual(placeholders(d['us.liveGateOld']), ['{version}']);
    assert.deepEqual(placeholders(d['us.liveGateNone']), []);
    assert.deepEqual(placeholders(d['us.liveGateAuto']), ['{latest}', '{version}']);
    for (const k of LIVE_UI_KEYS.filter((x) => x !== 'live.pythonDesc')) assert.doesNotMatch(d[k], /token|MAX_THINKING|shadow|base64|AudioContext|ScriptProcessor|Silero|pythonPath/i, `${lang} ${k} 不寫技術名詞`);
  }
});

test('直播字幕：側欄項目在「服務與功能」群組、圖片翻譯之後、模型之前；預設隱藏；ALL_PAGES 多了 live；卡片元素順序；沒有 Python 路徑輸入框', () => {
  const nav = markupTag('nav-live');
  assert.equal(attrOf(nav, 'href'), '#live');
  assert.equal(attrOf(nav, 'data-page'), 'live');
  assert.match(nav, /\shidden[\s>]/);
  const group = markup.match(/<div class="imt-nav-group">(?:(?!<div class="imt-nav-group">)[\s\S])*?data-i18n="nav\.groupServices"[\s\S]*?<\/div>/);
  const iImg = group[0].indexOf('id="nav-image"');
  const iLive = group[0].indexOf('id="nav-live"');
  const iModels = group[0].indexOf('href="#models"');
  assert.ok(iImg >= 0 && iLive > iImg && iModels > iLive, '圖片翻譯 → 直播字幕 → 模型');
  assert.match(group[0], /id="nav-live" hidden><svg[^>]*><use href="#i-mic"\/>/, '沿用 #i-mic 圖示');
  const page = markupTag('page-live');
  assert.match(page, /\shidden[\s>]/);
  assert.equal(attrOf(page, 'data-page'), 'live');
  assert.ok(run({ vars: ['PAGES', 'ALL_PAGES'] }, 'ALL_PAGES').includes('live'));
  const card = HTML.slice(HTML.indexOf('id="h-live"'), HTML.indexOf('id="st-live"'));
  const order = ['live-us-gate', 'sw-live-enabled', 'slot-live-model', 'slot-live-asr', 'in-live-lines', 'row-live-bilingual', 'slot-live-shortcut',
    'row-live-python', 'live-python-path', 'live-python-state', 'row-live-how'].map((id) => card.indexOf(`id="${id}"`));
  assert.ok(order.every((x, i) => x >= 0 && (i === 0 || x > order[i - 1])), JSON.stringify(order));
  assert.doesNotMatch(card, /<input[^>]*type="text"/, '修訂 5：沒有可輸入的 Python 路徑或模型名');
  assert.doesNotMatch(HTML, /in-live-python|in-live-whisper-model/);
  const tag = markupTag('live-us-gate');
  assert.match(tag, /\sclass="imt-banner"/);
  assert.match(tag, /\shidden[\s>]/);
  const lines = markupTag('in-live-lines');
  assert.equal(attrOf(lines, 'min'), '1');
  assert.equal(attrOf(lines, 'max'), '4');
  assert.equal(attrOf(lines, 'aria-labelledby'), 'lbl-live-lines');
});

test('0.14.1 直播字幕的原文顯示跟「閱讀方式」：直播分頁拿掉「顯示原文」開關（只留說明列、沒有控制項），三語說明寫明依「閱讀方式」；「閱讀方式」說明也寫到直播字幕', () => {
  assert.doesNotMatch(HTML, /sw-live-bilingual/, '開關拿掉了');
  const T = run({ fns: LIVE_FNS, vars: LIVE_TABLES, env: { tk: tkId } }, '{ LIVE_SWITCHES }');
  assert.ok(T.LIVE_SWITCHES.every((f) => !JSON.stringify(f.patch(true)).includes('bilingual')), '設定頁不再送 live.bilingual');
  const at = HTML.indexOf('id="row-live-bilingual"');
  const row = HTML.slice(at, HTML.indexOf('id="lbl-live-shortcut"', at));
  assert.ok(row.includes('data-i18n="live.bilingualTitle"') && row.includes('data-i18n="live.bilingualDesc"'));
  assert.doesNotMatch(row, /<button|<input|imt-row-ctl/, '只是說明，沒有控制項');
  for (const lang of LANGS) {
    const d = I18N[lang];
    assert.ok(d['live.bilingualDesc'].includes(d['reading.title']), `${lang} live.bilingualDesc 要寫「${d['reading.title']}」`);
    assert.ok(d['live.bilingualDesc'].includes(d['nav.general']), `${lang} live.bilingualDesc 要寫在哪一頁（${d['nav.general']}）`);
    for (const k of ['reading.dualTitle', 'reading.translationTitle']) assert.ok(d['live.bilingualDesc'].includes(d[k]), `${lang} live.bilingualDesc 要寫 ${d[k]}`);
    assert.ok(d['reading.desc'].includes(d['live.title']), `${lang} reading.desc 要寫到${d['live.title']}`);
  }
});

test('直播字幕：舊伺服器（沒有 settings.live）時 #live 落在基本設定；新伺服器時可以進入', () => {
  const { resolvePage, liveAvailable } = run(
    { vars: ['PAGES'], fns: ['subtitlesAvailable', ...NEW_FNS, ...SEL_FNS, ...INP_FNS, ...WRT_FNS, ...IMG_FNS, ...LIVE_FNS, 'resolvePage'] },
    '{ resolvePage, liveAvailable }',
  );
  for (const s of [null, undefined, { general: {} }, { live: null }, { live: [] }, { live: 'yes' }, imgPublic()]) {
    if (s && s.live && typeof s.live === 'object' && !Array.isArray(s.live)) continue;
    assert.equal(liveAvailable(s), false, JSON.stringify(s));
    assert.equal(resolvePage('#live', s), 'general', JSON.stringify(s));
  }
  const old = { ...imgPublic() };
  delete old.live;
  assert.equal(resolvePage('#live', old), 'general');
  assert.equal(resolvePage('#image', old), 'image');
  assert.equal(liveAvailable(livePublic()), true);
  assert.equal(resolvePage('#live', livePublic()), 'live');
});

test('直播字幕：開關、行數、快捷鍵、Whisper 模型、翻譯模型送出的部分更新都過得了伺服器驗證；超出範圍被拒；pythonPath 任何寫法都被拒、也沒有欄位會送出它', () => {
  const T = run({ fns: LIVE_FNS, vars: LIVE_TABLES, env: { tk: tkId } }, `{ ${LIVE_TABLES.join(', ')} }`);
  const cfg = livePublic();
  const want = { 'sw-live-enabled': 'enabled' };
  assert.deepEqual(T.LIVE_SWITCHES.map((f) => f.id).sort(), Object.keys(want).sort());
  for (const f of T.LIVE_SWITCHES) {
    assert.deepEqual(f.patch(true), { live: { [want[f.id]]: true } });
    assert.ok(serverAccepts(f.patch(true)) && serverAccepts(f.patch(false)), f.id);
    assert.equal(f.get(cfg), LIVE_SAMPLE[want[f.id]]);
    assert.equal(f.get({ general: {} }), undefined);
    assert.equal(f.section, 'live');
    assert.equal(attrOf(markupTag(f.id), 'role'), 'switch');
  }
  const [n] = T.LIVE_NUMBER_FIELDS;
  assert.equal(n.id, 'in-live-lines');
  assert.deepEqual(n.patch(2), { live: { displayLines: 2 } });
  assert.ok(serverAccepts(n.patch(n.min)) && serverAccepts(n.patch(n.max)));
  assert.ok(!serverAccepts(n.patch(n.min - 1)) && !serverAccepts(n.patch(n.max + 1)));
  assert.equal(n.get(cfg), 2);
  assert.deepEqual(T.LIVE_SHORTCUT_OPTIONS.map((o) => o.value), [...config.LIVE_SHORTCUTS]);
  assert.deepEqual([...T.LIVE_WHISPER_MODELS], [...config.WHISPER_MODELS]);
  for (const v of config.LIVE_SHORTCUTS) assert.ok(serverAccepts({ live: { shortcut: v } }), v);
  for (const v of config.WHISPER_MODELS) assert.ok(serverAccepts({ live: { whisperModel: v } }), v);
  assert.ok(!serverAccepts({ live: { whisperModel: 'tiny' } }));
  assert.ok(serverAccepts({ models: { live: 'sonnet' } }));
  // 修訂 5：pythonPath 不能經設定頁改
  for (const p of ['', 'C:/x/python.exe', 'x']) assert.ok(!serverAccepts({ live: { pythonPath: p } }), p);
  const sent = [...T.LIVE_SWITCHES.flatMap((f) => [f.patch(true), f.patch(false)]), n.patch(3)];
  for (const p of sent) assert.ok(!JSON.stringify(p).includes('pythonPath'));
  // 三個下拉與存檔（語音辨識的合併下拉另有測試）
  for (const [fn, patch] of [['ddLiveModel', /save\('live', modelPatch\('live', v, state\.settings\)\)/], ['ddLiveAsr', /save\('live', liveAsrPatch\(v, state\.settings\)\)/], ['ddLiveShortcut', /save\('live', \{ live: \{ shortcut: v \} \}\)/]]) {
    const at = mainCode.indexOf(`var ${fn} = createDropdown(`);
    assert.ok(at > 0, fn);
    assert.match(mainCode.slice(at, at + 260), patch, fn);
  }
  assert.ok(markup.includes('id="st-live"'));
  assert.match(mainCode, /LIVE_SWITCHES\.forEach\(bindSwitch\);/);
  assert.match(mainCode, /LIVE_NUMBER_FIELDS\.forEach\(bindNumber\);/);
});

test('直播字幕：renderLive() 依伺服器有沒有 settings.live 藏／顯側欄與分頁，新伺服器時畫上目前的值（翻譯模型和「模型」分頁同一份 models.live）；存檔後與初次載入都會呼叫', () => {
  function scenario(settings, page) {
    const nodes = { 'nav-live': { hidden: true }, 'page-live': { hidden: false } };
    const switches = {};
    const numbers = {};
    const values = {};
    const calls = { route: 0 };
    const dd = (name) => ({ setValue: (v) => { values[name] = v; } });
    const env = {
      tk: tkId, state: { settings, page }, $: (id) => nodes[id] || { id },
      setSwitch: (b, on) => { switches[b.id] = on; }, syncNumber: (input, v) => { numbers[input.id] = v; },
      route: () => { calls.route++; }, mdl: (s) => (s && s.models) || {},
      ddLiveShortcut: dd('shortcut'),
      renderLiveModel: () => { calls.model = (calls.model || 0) + 1; }, // 翻譯模型合併下拉另有測試（和「模型」分頁同一套）
      renderLiveFast: () => {}, // 釋放秒數的列另有測試
      renderLiveAsr: () => { calls.asr = (calls.asr || 0) + 1; }, // 語音辨識合併下拉另有測試
      renderLiveInterim: () => {}, // 暫定字幕的列另有測試
      renderClaudeMarks: () => {}, // 「需要 Claude Code」的標示另有測試
    };
    run({ fns: [...LIVE_FNS, 'renderLive'], vars: ['LIVE_SWITCHES', 'LIVE_NUMBER_FIELDS'], env }, 'renderLive()');
    return { nodes, switches, numbers, values, calls };
  }
  const old = { ...imgPublic() };
  delete old.live;
  let r = scenario(old, 'live');
  assert.equal(r.nodes['nav-live'].hidden, true);
  assert.equal(r.nodes['page-live'].hidden, true);
  assert.equal(r.calls.route, 1);
  assert.deepEqual(r.switches, {}, '舊伺服器不碰欄位');
  const s = livePublic();
  s.models.live = 'sonnet';
  r = scenario(s, 'general');
  assert.equal(r.nodes['nav-live'].hidden, false);
  assert.equal(r.calls.route, 0);
  assert.deepEqual(r.switches, { 'sw-live-enabled': false });
  assert.deepEqual(r.numbers, { 'in-live-lines': 2 });
  assert.deepEqual(r.values, { shortcut: 'Alt+Shift+L' }, '語音辨識下拉不在這裡畫（由 renderLiveAsr() 畫）');
  assert.equal(r.calls.model, 1, '翻譯模型下拉由 renderLiveModel() 畫');
  assert.equal(r.calls.asr, 1, '語音辨識下拉由 renderLiveAsr() 畫');
  r = scenario(config.toPublicSettings(config.defaultConfig()), 'live');
  assert.deepEqual(r.switches, { 'sw-live-enabled': true }, '預設：開啟');
  assert.deepEqual(r.values, { shortcut: 'Alt+L' });
  assert.match(extractFn('save'), /renderAll\(\); renderWebpage\(\); renderWrite\(\); renderImage\(\); renderLive\(\);/);
  assert.match(loadSrc(), /renderImage\(\);[^\n]*\n\s*renderLive\(\);/);
  assert.match(extractFn('applyUiLang'), /renderLiveOptions\(\);/);
});

test('直播字幕：Python 環境一列唯讀顯示 /api/status 的 live.pythonPath 與找不找得到；舊伺服器（沒有 live）顯示 —；Whisper 錯誤代碼照字典說明；進到 #live 時另外讀一次狀態', async () => {
  function scenario(liveStatus) {
    const nodes = { 'live-python-path': { textContent: '' }, 'live-python-state': { textContent: '' } };
    const env = {
      tk: tkId, state: { liveStatus }, $: (id) => nodes[id], t: (k) => `<${k}>`,
      formatApiError: (e) => `err:${e.code}`,
    };
    run({ fns: ['renderLivePython'], env }, 'renderLivePython()');
    return [nodes['live-python-path'].textContent, nodes['live-python-state'].textContent];
  }
  assert.deepEqual(scenario(null), ['—', '<live.pythonUnknown>']);
  assert.deepEqual(scenario({ pythonPath: 'C:\\Users\\x\\python.exe', pythonFound: true, errorCode: null }), ['C:\\Users\\x\\python.exe', '<live.pythonFound>']);
  assert.deepEqual(scenario({ pythonPath: 'C:\\p.exe', pythonFound: false, errorCode: 'WHISPER_PYTHON_NOT_FOUND' }), ['C:\\p.exe', '<live.pythonMissing><iso.sep>err:WHISPER_PYTHON_NOT_FOUND']);
  // 讀狀態：成功存 st.live、舊伺服器（沒有 live）或失敗存 null，之後都重畫
  async function refresh(apiImpl) {
    const state = { liveStatus: 'x' };
    let drawn = 0;
    const env = { state, api: apiImpl, renderLivePython: () => { drawn++; }, renderLiveFast: () => {}, renderLiveModel: () => {}, renderModelOptions: () => {}, renderLiveAsr: () => {}, renderModelsPlamo: () => {}, renderLiveWhisper: () => {} };
    const fn = new Function(...Object.keys(env), `${liveRefreshSrc()}\nreturn refreshLiveStatus;`)(...Object.values(env));
    await fn();
    return { status: state.liveStatus, drawn };
  }
  assert.deepEqual(await refresh(async (m, p) => { assert.equal(m, 'GET'); assert.equal(p, '/api/status'); return { live: { pythonFound: true } }; }), { status: { pythonFound: true }, drawn: 1 });
  assert.deepEqual(await refresh(async () => ({ ok: true })), { status: null, drawn: 1 });
  assert.deepEqual(await refresh(async () => { throw new Error('x'); }), { status: null, drawn: 1 });
  assert.match(extractFn('route'), /if \(state\.loaded && changed && plamoPage\(page\)\) refreshLiveStatus\(\);/);
  const plamoPage = run({ fns: ['plamoPage'] }, 'plamoPage');
  assert.deepEqual(['live', 'models', 'general', 'server'].map(plamoPage), [true, true, false, false], '進直播或模型分頁時讀狀態');
  assert.match(loadSrc(), /state\.page = null;\s*route\(\);/, '直接開 #models：載入完先清掉 page 再 route()，一定算「換頁」而讀一次狀態');
});

function liveRefreshSrc() {
  const a = mainCode.indexOf('\n  async function refreshLiveStatus(');
  assert.ok(a >= 0, '找不到 refreshLiveStatus()');
  const b = mainCode.indexOf('\n  }\n', a + 1);
  return mainCode.slice(a + 1, b + 4);
}

test('直播字幕的版本提示：< 0.11.0 顯示太舊、偵測不到顯示沒裝、>= 0.11.0 隱藏；會自動更新時改柔性提示；跟著 renderUserscript() 重畫；腳本本身就是 0.11.0 以上', () => {
  function scenario(attr, served, auto) {
    const nodes = { 'live-us-gate': { hidden: true }, 'live-us-gate-text': { textContent: '' } };
    const attrs = { 'data-imt-userscript': attr, 'data-imt-loader': 'none' };
    const env = {
      tk: tkId, t: (k, v) => (v ? `${k}|${JSON.stringify(v)}` : k), $: (id) => nodes[id],
      state: { meta: { userscriptVersion: served }, settings: { userscriptAutoUpdate: auto === true } },
      document: { documentElement: { getAttribute: (x) => (attrs[x] === undefined ? null : attrs[x]) } },
    };
    run({ fns: ['validScriptVersion', 'compareVersions', 'scriptGateNotice', 'renderLiveGate'], env }, 'renderLiveGate()');
    return nodes['live-us-gate'].hidden ? null : nodes['live-us-gate-text'].textContent;
  }
  for (const old of ['0.10.2', '0_10_2', '0.9.0']) assert.equal(scenario(old, '0.10.2'), `us.liveGateOld|${JSON.stringify({ version: old.replace(/_/g, '.') })}`, old);
  for (const ok of ['0.11.0', '0_11_0', '0.11.3', '1.0.0']) assert.equal(scenario(ok, '0.11.0'), null, ok);
  for (const none of ['', 'abc', null]) assert.equal(scenario(none, '0.11.0'), 'us.liveGateNone');
  assert.equal(scenario('0.10.2', '0.11.0', true), `us.liveGateAuto|${JSON.stringify({ latest: '0.11.0', version: '0.10.2' })}`);
  assert.equal(scenario('0.10.2', '0.11.0', false), `us.liveGateOld|${JSON.stringify({ version: '0.10.2' })}`);
  assert.match(extractFn('renderUserscript'), /renderImageGate\(\);\s*renderLiveGate\(\);/);
  assert.equal(scenario(usInput.VERSION, usInput.VERSION), null);
  const pageHtml = HTML.slice(HTML.indexOf('id="page-live"'));
  assert.ok(pageHtml.indexOf('id="live-us-gate"') < pageHtml.indexOf('class="imt-card"'));
});

// ---------------------------------------------------------------------------
// 直播字幕「快速模式」（plans/imt-lite-live-fast.md）：live.engine、live.releaseAfterSec、live.plamoGlossary。
// 路徑鍵 plamoServerPath／plamoModelPath 同 pythonPath 不經設定頁；引擎選項依 /api/status 的 plamoServerFound／plamoModelFound。
// ---------------------------------------------------------------------------

const LIVE_FAST_UI_KEYS = ['live.enginePlamoMissing',
  'live.releaseTitle', 'live.releaseDesc', 'plamo.glTitle', 'plamo.glDesc', 'plamo.glPlaceholder', 'plamo.glSave', 'plamo.glErrLine', 'plamo.glErrMax'];
const LIVE_FAST_FNS = ['plamoFilesFound', 'glossaryToText', 'parseGlossary'];

test('快速模式：字典三語都有新鍵與 err.PLAMO_*；新的 live.* 都有 field.* 與 detail.*（詞彙表含 [*] 路徑）；翻譯模型說明寫明 PLaMo 快、但俚語可能錯', () => {
  for (const k of LIVE_FAST_UI_KEYS) for (const lang of LANGS) assert.ok(typeof I18N[lang][k] === 'string' && I18N[lang][k].trim(), `${lang} 缺 ${k}`);
  const pub = config.toPublicSettings(config.defaultConfig()).live;
  const paths = leafPaths({ engine: pub.engine, releaseAfterSec: pub.releaseAfterSec, plamoGlossary: pub.plamoGlossary }, 'live');
  assert.deepEqual(paths, ['live.engine', 'live.releaseAfterSec', 'live.plamoGlossary']);
  assert.ok(!('plamoServerPath' in pub) && !('plamoModelPath' in pub), 'PLaMo 路徑不在設定頁看得到的設定裡');
  for (const p of [...paths, 'live.plamoGlossary[*]', 'live.plamoGlossary[*].source', 'live.plamoGlossary[*].target']) {
    assert.ok(KEYS.includes(`detail.${p}`), `缺 detail.${p}`);
  }
  for (const p of paths) assert.ok(KEYS.includes(`field.${p}`), `缺 field.${p}`);
  for (const code of ['PLAMO_MISSING', 'PLAMO_LOAD_FAILED', 'PLAMO_CRASHED', 'PLAMO_LANG_UNSUPPORTED']) {
    for (const lang of LANGS) assert.ok(typeof I18N[lang][`err.${code}`] === 'string' && I18N[lang][`err.${code}`].trim(), `${lang} 缺 err.${code}`);
  }
  const env = { I18N, uiLang: 'zh-TW', hasOwn: (o, k) => Object.prototype.hasOwnProperty.call(o, k) };
  const formatDetail = run({ fns: ['hasKey', 't', 'fieldLabel', 'formatDetail'], env }, 'formatDetail');
  assert.equal(formatDetail({ path: 'live.plamoGlossary[3].source', message: 'x' }),
    `${I18N['zh-TW']['field.live.plamoGlossary']}：${I18N['zh-TW']['detail.live.plamoGlossary[*].source']}`);
  assert.equal(formatDetail({ path: 'live.releaseAfterSec', message: 'x' }), `${I18N['zh-TW']['field.live.releaseAfterSec']}：必須是 0 到 600 之間的整數`);
  const want = { 'zh-TW': [/0\.1 秒/, /俚語/, /Claude/], en: [/0\.1 seconds/, /slang/, /Claude/], ja: [/0\.1 秒/, /スラング/, /Claude/] };
  for (const lang of LANGS) {
    for (const re of want[lang]) assert.match(I18N[lang]['live.modelDesc'], re, `${lang} live.modelDesc`);
    assert.match(I18N[lang]['live.releaseDesc'], /600/, `${lang} live.releaseDesc`);
    assert.match(I18N[lang]['live.enginePlamoMissing'], /Yakuru\\plamo/, `${lang} 寫出要放的位置`);
    assert.match(I18N[lang]['live.desc'], /Claude/, `${lang} live.desc`);
  }
});

test('快速模式：本機檔案在不在（plamoFilesFound）；讀不到狀態不擋；引擎與釋放秒數送出的部分更新過得了伺服器驗證', () => {
  const T = run({ fns: LIVE_FAST_FNS, vars: ['LIVE_FAST_NUMBER_FIELDS', 'LIVE_GL_MAX', 'LIVE_GL_TERM_MAX'], env: { tk: tkId, t: (k) => `<${k}>`, lv: (s) => (s && s.live) || {}, hasOwn: (o, k) => Object.prototype.hasOwnProperty.call(o, k) } },
    '{ plamoFilesFound, LIVE_FAST_NUMBER_FIELDS }');
  assert.equal(T.plamoFilesFound(null), null);
  assert.equal(T.plamoFilesFound({ pythonFound: true }), null, '舊伺服器沒有這兩欄：不知道');
  assert.equal(T.plamoFilesFound({ plamoServerFound: true, plamoModelFound: true }), true);
  assert.equal(T.plamoFilesFound({ plamoServerFound: true, plamoModelFound: false }), false);
  for (const v of config.LIVE_ENGINES) assert.ok(serverAccepts({ live: { engine: v } }), v);
  assert.ok(!serverAccepts({ live: { engine: 'local' } }));
  const [n] = T.LIVE_FAST_NUMBER_FIELDS;
  assert.equal(n.id, 'in-live-release');
  assert.deepEqual(n.patch(30), { live: { releaseAfterSec: 30 } });
  assert.ok(serverAccepts(n.patch(n.min)) && serverAccepts(n.patch(n.max)));
  assert.ok(!serverAccepts(n.patch(n.min - 1)) && !serverAccepts(n.patch(n.max + 1)));
  assert.deepEqual([n.min, n.max], [0, config.MAX_RELEASE_AFTER_SEC]);
  assert.equal(n.get({ live: { releaseAfterSec: 15 } }), 15);
  const tag = markupTag('in-live-release');
  assert.deepEqual([attrOf(tag, 'min'), attrOf(tag, 'max'), attrOf(tag, 'aria-labelledby')], ['0', '600', 'lbl-live-release']);
  assert.match(mainCode, /LIVE_FAST_NUMBER_FIELDS\.forEach\(bindNumber\);/);
  for (const p of ['plamoServerPath', 'plamoModelPath']) assert.ok(!serverAccepts({ live: { [p]: 'C:/x.exe' } }), p);
  assert.doesNotMatch(HTML, /plamoServerPath|plamoModelPath/, '設定頁不碰 PLaMo 路徑');
});

test('快速模式：詞彙表文字 ↔ 清單——一行一條「原文 = 譯文」、空行略過、同原文（不分大小寫）留第一筆、以第一個 = 分開；格式錯回行號、超過上限不送；送出的內容過得了伺服器驗證', () => {
  const T = run({ fns: LIVE_FAST_FNS, vars: ['LIVE_GL_MAX', 'LIVE_GL_TERM_MAX'], env: { tk: tkId, t: (k) => k, hasOwn: (o, k) => Object.prototype.hasOwnProperty.call(o, k) } },
    '{ glossaryToText, parseGlossary, LIVE_GL_MAX, LIVE_GL_TERM_MAX }');
  assert.deepEqual([T.LIVE_GL_MAX, T.LIVE_GL_TERM_MAX], [config.MAX_PLAMO_GLOSSARY, config.MAX_PLAMO_TERM_CHARS]);
  const r = T.parseGlossary(' エイム = 瞄準 \r\n\r\ncracked=超強\nCracked = 別的\na = b = c\n');
  assert.deepEqual(r, { list: [{ source: 'エイム', target: '瞄準' }, { source: 'cracked', target: '超強' }, { source: 'a', target: 'b = c' }] });
  assert.ok(serverAccepts({ live: { plamoGlossary: r.list } }));
  assert.equal(T.glossaryToText(r.list), 'エイム = 瞄準\ncracked = 超強\na = b = c');
  assert.deepEqual(T.parseGlossary(T.glossaryToText(r.list)), r, '來回一致');
  assert.deepEqual(T.parseGlossary(''), { list: [] });
  for (const [text, line] of [['x = y\nno-equals', 2], ['= y', 1], ['x =', 1], [`${'字'.repeat(41)} = y`, 1], ['x = <|plamo:tag|>', 1]]) {
    assert.deepEqual(T.parseGlossary(text), { error: { key: 'plamo.glErrLine', vars: { line, max: 40 } } }, text);
  }
  assert.deepEqual(T.parseGlossary(`${'字'.repeat(40)} = y`).list.length, 1, '剛好 40 字可以');
  const many = Array.from({ length: 201 }, (_, i) => `w${i} = t`).join('\n');
  assert.deepEqual(T.parseGlossary(many), { error: { key: 'plamo.glErrMax', vars: { max: 200 } } });
  assert.equal(T.glossaryToText(null), '');
});

test('快速模式：renderLiveFast() 依伺服器有沒有 live.releaseAfterSec 藏／顯釋放秒數；版面（詞彙表與本機模型狀態搬到「模型」分頁）；renderLive／讀狀態／切語言都會叫它', () => {
  function scenario(settings, liveStatus) {
    const nodes = { 'row-live-release': { hidden: true }, 'in-live-release': { id: 'in-live-release' } };
    const numbers = {};
    const env = {
      tk: tkId, t: (k) => `<${k}>`, state: { settings, liveStatus }, $: (id) => nodes[id],
      syncNumber: (input, v) => { numbers[input.id] = v; }, document: { activeElement: null },
      hasOwn: (o, k) => Object.prototype.hasOwnProperty.call(o, k),
    };
    run({ fns: ['liveAvailable', 'lv', ...LIVE_FAST_FNS, 'renderLiveFast'], vars: ['LIVE_FAST_NUMBER_FIELDS'], env }, 'renderLiveFast()');
    return { nodes, numbers };
  }
  // 舊伺服器（live 沒有新鍵）：藏
  let r = scenario(livePublic(), null);
  assert.equal(r.nodes['row-live-release'].hidden, true);
  assert.deepEqual(r.numbers, {});
  // 新伺服器、預設值
  const fresh = config.toPublicSettings(config.defaultConfig());
  r = scenario(fresh, { plamoServerFound: true, plamoModelFound: true });
  assert.equal(r.nodes['row-live-release'].hidden, false);
  assert.deepEqual(r.numbers, { 'in-live-release': 300 }, 'Whisper 釋放秒數預設 300');
  assert.doesNotMatch(extractFn('renderLiveFast'), /engine|ddLive/, '不再畫翻譯引擎（併進翻譯模型下拉）');
  // 版面
  const card = HTML.slice(HTML.indexOf('id="h-live"'), HTML.indexOf('id="st-live"'));
  for (const id of ['row-live-release', 'in-live-release']) assert.ok(card.includes(`id="${id}"`), id);
  const page = HTML.slice(HTML.indexOf('id="page-live"'), HTML.indexOf('id="page-models"'));
  for (const id of ['sec-live-gl', 'live-gl-text', 'row-live-plamo', 'live-plamo-release', 'm-plamo-gl-text', 'm-plamo-release']) assert.ok(!page.includes(`id="${id}"`), `直播分頁不再有 ${id}（搬到模型分頁）`);
  assert.match(markupTag('row-live-release'), /\shidden[\s>]/, 'row-live-release 預設隱藏');
  assert.match(extractFn('renderLive'), /renderLiveFast\(\);/);
  assert.match(liveRefreshSrc(), /renderLivePython\(\);\s*renderLiveFast\(\);\s*renderLiveModel\(\);\s*renderModelOptions\(\);\s*renderModelsPlamo\(\);/);
  assert.match(extractFn('applyUiLang'), /renderLivePython\(\);\s*renderLiveFast\(\);\s*renderModelsPlamo\(\);/);
});

// PLaMo 選項變灰（找不到檔或元件沒裝）時的那一列
const PLAMO_OFF = ['plamo', 'model.plamoMissing', 'disabled'];
// 假的 GET /api/components：{ 代號: 狀態 }（effective 可另外給）
function compList(statuses, effective = {}) {
  return { env: {}, components: Object.entries(statuses).map(([id, status]) => ({ id, status, effective: effective[id] || { using: 'managed' } })) };
}

// ---- 直播分頁的翻譯引擎＋翻譯模型併成一個「翻譯模型」下拉（plans/imt-lite-live-caption-ux.md 包 1）----
// 選項、值、送出的更新和「模型」分頁的直播那一列是同一套（modelOptions／modelValue／modelPatch）；底層鍵 live.engine／models.live 不變
const LIVE_MODEL_FNS = ['liveAvailable', 'lv', 'mdl', 'plamoTaskList', 'plamoSelectable', 'modelValue', 'plamoFound', 'plamoFilesFound', 'modelOptions', 'renderLiveModel',
  'plamoUsable', 'gateMissing', 'compAvailable'];
const LIVE_ENGINE_DELETED_KEYS = ['live.engineTitle', 'live.engineDesc', 'live.engineClaude', 'live.enginePlamo', 'live.enginePlamoMissingLabel'];

function liveModelFor(meta, { settings, plamoStatus = null, liveStatus = null, comp = null } = {}) {
  const nodes = { 'live-engine-note': { hidden: true, textContent: '' } };
  const dd = { options: null, value: null, setOptions(o) { this.options = o; }, setValue(v) { this.value = v; } };
  const env = {
    ...gateEnv(),
    state: { meta, settings, plamoStatus, liveStatus, comp }, MODEL_LABELS: run({ vars: ['MODEL_LABELS'] }, 'MODEL_LABELS'),
    t: (k) => `<${k}>`, tk: tkId, $: (id) => nodes[id], ddLiveModel: dd,
  };
  run({ fns: LIVE_MODEL_FNS, env }, 'renderLiveModel()');
  return {
    options: dd.options.map(optRow),
    value: dd.value,
    note: nodes['live-engine-note'].hidden ? null : nodes['live-engine-note'].textContent,
  };
}

test('翻譯模型合併下拉：版面——直播分頁沒有翻譯引擎列；#row-live-model 在啟用開關之後、辨識引擎之前，裡面有找不到本機模型的說明行（預設隱藏）', () => {
  const card = HTML.slice(HTML.indexOf('id="h-live"'), HTML.indexOf('id="st-live"'));
  for (const id of ['row-live-engine', 'slot-live-engine', 'lbl-live-engine']) assert.ok(!HTML.includes(`id="${id}"`), `不再有 ${id}`);
  const order = ['sw-live-enabled', 'row-live-model', 'lbl-live-model', 'live-engine-note', 'slot-live-model', 'row-live-asr'].map((id) => card.indexOf(`id="${id}"`));
  assert.ok(order.every((x, i) => x >= 0 && (i === 0 || x > order[i - 1])), JSON.stringify(order));
  assert.doesNotMatch(markupTag('row-live-model'), /\shidden[\s>]/, '翻譯模型列一直顯示');
  assert.match(markupTag('live-engine-note'), /\shidden[\s>]/, '說明行預設隱藏');
  const row = card.slice(card.indexOf('id="row-live-model"'), card.indexOf('id="row-live-asr"'));
  for (const k of ['live.modelTitle', 'live.modelDesc']) assert.ok(row.includes(`data-i18n="${k}"`), k);
});

test('翻譯模型合併下拉：選項與值——Claude 三個＋PLaMo 3（本機）；檔案不在或元件沒裝時 PLaMo 變灰（A128；已選就照常顯示、標示找不到並顯示原因）；讀不到狀態不擋；舊伺服器（沒有 live.engine）只有 Claude；和「模型」分頁的直播下拉畫出相同結果', () => {
  const meta = { allowedModels: [...config.ALLOWED_MODELS], plamoTasks: [...config.PLAMO_TASKS] };
  const claudeOnly = [['opus', 'Opus'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku']];
  const fresh = config.toPublicSettings(config.defaultConfig());
  const withPlamo = config.toPublicSettings(config.deepMerge(config.defaultConfig(), { live: { engine: 'plamo' } }));
  const sonnet = config.toPublicSettings(config.deepMerge(config.defaultConfig(), { models: { live: 'sonnet' } }));
  const ok = { state: 'stopped', serverFound: true, modelFound: true };
  const missing = { state: 'error', errorCode: 'PLAMO_MISSING', serverFound: true, modelFound: false };
  const cases = [
    ['預設、檔案在', meta, { settings: fresh, plamoStatus: ok }, [...claudeOnly, ['plamo', 'model.plamo']], 'haiku', null],
    ['選 Sonnet', meta, { settings: sonnet, plamoStatus: ok }, [...claudeOnly, ['plamo', 'model.plamo']], 'sonnet', null],
    ['選 PLaMo', meta, { settings: withPlamo, plamoStatus: ok }, [...claudeOnly, ['plamo', 'model.plamo']], 'plamo', null],
    ['讀不到狀態：不擋', meta, { settings: fresh }, [...claudeOnly, ['plamo', 'model.plamo']], 'haiku', null],
    ['檔案不在、沒選：變灰並顯示原因', meta, { settings: fresh, plamoStatus: missing }, [...claudeOnly, PLAMO_OFF], 'haiku', '<live.enginePlamoMissing>'],
    ['檔案不在、已選：照常顯示並標示', meta, { settings: withPlamo, plamoStatus: missing }, [...claudeOnly, PLAMO_OFF], 'plamo', '<live.enginePlamoMissing>'],
    ['只有舊的 live.plamoServerFound 也看得懂', meta, { settings: fresh, liveStatus: { plamoServerFound: false, plamoModelFound: true } }, [...claudeOnly, PLAMO_OFF], 'haiku', '<live.enginePlamoMissing>'],
    ['A128 元件清單說 llama-server 沒裝：檔案檢查說在也變灰', meta, { settings: fresh, plamoStatus: ok, comp: compList({ 'llama-server': 'missing', 'plamo-2b': 'installed' }) }, [...claudeOnly, PLAMO_OFF], 'haiku', '<live.enginePlamoMissing>'],
    ['A128 三個大小的模型都沒裝：變灰', meta, { settings: fresh, plamoStatus: ok, comp: compList({ 'llama-server': 'installed', 'plamo-2b': 'missing', 'plamo-8b': 'missing', 'plamo-31b': 'blocked' }) }, [...claudeOnly, PLAMO_OFF], 'haiku', '<live.enginePlamoMissing>'],
    ['A128 有一個大小裝好（手動放的也算）：照常可選', meta, { settings: fresh, plamoStatus: ok, comp: compList({ 'llama-server': 'installed', 'plamo-2b': 'missing', 'plamo-8b': 'external', 'plamo-31b': 'missing' }) }, [...claudeOnly, ['plamo', 'model.plamo']], 'haiku', null],
    ['A128 元件功能停用（沒有安裝位置）：不擋', meta, { settings: fresh, plamoStatus: ok, comp: { manifestError: { code: 'NO_ROOT' }, components: [] } }, [...claudeOnly, ['plamo', 'model.plamo']], 'haiku', null],
    ['A128 llama-server 用設定檔的自訂路徑、找得到：不擋', meta, { settings: fresh, plamoStatus: ok, comp: compList({ 'llama-server': 'missing', 'plamo-2b': 'installed' }, { 'llama-server': { using: 'custom', customFound: true } }) }, [...claudeOnly, ['plamo', 'model.plamo']], 'haiku', null],
    ['舊伺服器（沒有 live.engine）', meta, { settings: livePublic(), plamoStatus: missing }, claudeOnly, 'haiku', null],
    ['舊伺服器（沒有 plamoTasks）', { allowedModels: [...config.ALLOWED_MODELS] }, { settings: fresh, plamoStatus: missing }, claudeOnly, 'haiku', null],
  ];
  for (const [name, m, ctx, opts, value, note] of cases) {
    const got = liveModelFor(m, ctx);
    assert.deepEqual(got.options, opts, `${name}：選項`);
    assert.equal(got.value, value, `${name}：值`);
    assert.equal(got.note, note, `${name}：說明行`);
    const tab = modelOptionsFor(m, ctx);
    assert.deepEqual(got.options, tab.live, `${name}：和「模型」分頁的選項相同`);
    assert.equal(got.value, tab._values.live, `${name}：和「模型」分頁的值相同`);
  }
  // 設定還沒讀到：只畫選項、不設值
  const none = liveModelFor(meta, { settings: null });
  assert.equal(none.value, null);
  assert.deepEqual(none.options, claudeOnly);
});

test('翻譯模型合併下拉：送出——選 PLaMo 送 live.engine＝plamo、選 Claude 模型送 models.live＋live.engine＝claude、舊伺服器只送 models.live，都過得了伺服器驗證；直播分頁、讀完狀態、切換語言都會重畫這個下拉；舊的引擎下拉與選項都拿掉', () => {
  assert.match(mainCode, /var ddLiveModel = createDropdown\(\{[\s\S]{0,120}save\('live', modelPatch\('live', v, state\.settings\)\)/);
  const T = run({ fns: ['modelPatch', 'liveAvailable', 'lv', 'mdl'] }, 'modelPatch');
  const fresh = config.toPublicSettings(config.defaultConfig());
  const sent = [[T('live', 'plamo', fresh), { live: { engine: 'plamo' } }], [T('live', 'haiku', fresh), { models: { live: 'haiku' }, live: { engine: 'claude' } }],
    [T('live', 'haiku', livePublic()), { models: { live: 'haiku' } }]];
  for (const [got, want] of sent) {
    assert.deepEqual(got, want);
    assert.ok(serverAccepts(got), JSON.stringify(got));
  }
  assert.match(extractFn('renderLive'), /renderLiveModel\(\);/);
  assert.doesNotMatch(extractFn('renderLive'), /ddLiveModel/);
  assert.match(liveRefreshSrc(), /renderLiveModel\(\);/, '讀完 /api/status 後重畫（檔案在不在會改選項）');
  assert.match(extractFn('renderLiveOptions'), /renderLiveModel\(\);/, '切換語言時選項文字跟著重畫');
  assert.doesNotMatch(extractFn('renderLiveOptions'), /ddLiveModel/, '不再自己組 Claude 選項');
  assert.doesNotMatch(mainCode, /ddLiveEngine|liveEngineOptions|LIVE_ENGINES|slot-live-engine|row-live-engine/);
  // 讀完狀態：檔案從在變成不在 → 直播分頁的下拉跟著拿掉 PLaMo
  const meta = { allowedModels: [...config.ALLOWED_MODELS], plamoTasks: [...config.PLAMO_TASKS] };
  assert.deepEqual(liveModelFor(meta, { settings: fresh, plamoStatus: { serverFound: true, modelFound: true } }).options.map((o) => o[2] || o[0]), ['opus', 'sonnet', 'haiku', 'plamo']);
  assert.deepEqual(liveModelFor(meta, { settings: fresh, plamoStatus: { serverFound: false, modelFound: true } }).options.map((o) => o[2] || o[0]), ['opus', 'sonnet', 'haiku', 'disabled'], '檔案不在 → PLaMo 變灰');
});

test('翻譯模型合併下拉：字典——拿掉的引擎鍵三語都不存在；翻譯模型說明寫到 Claude 三個模型、PLaMo 3（本機）、額度、俚語、顯示卡、「模型」分頁、下次開始時生效，不寫死釋放時間；其他說明不再提快速模式與翻譯引擎', () => {
  for (const k of LIVE_ENGINE_DELETED_KEYS) for (const lang of LANGS) assert.ok(!(k in I18N[lang]), `${lang} 還有 ${k}`);
  for (const k of ['live.enginePlamoMissing', 'field.live.engine', 'detail.live.engine']) for (const lang of LANGS) assert.ok(I18N[lang][k], `${lang} 保留 ${k}`);
  const want = {
    'zh-TW': [/Opus/, /Sonnet/, /Haiku/, /PLaMo 3（本機）/, /Claude 額度/, /俚語/, /顯示卡/, /「模型」分頁/, /下次開始直播字幕時生效/],
    en: [/Opus/, /Sonnet/, /Haiku/, /PLaMo 3 \(local\)/, /Claude quota/, /slang/, /graphics/, /Models page/, /next time live captions start/],
    ja: [/Opus/, /Sonnet/, /Haiku/, /PLaMo 3（ローカル）/, /Claude の利用枠/, /スラング/, /グラフィック/, /「モデル」ページ/, /次にライブ字幕を始めたとき/],
  };
  const fast = /快速模式|fast mode|高速モード/i;
  const engine = { 'zh-TW': /翻譯引擎/, en: /translation engine/i, ja: /翻訳エンジン/ };
  const model = { 'zh-TW': /翻譯模型/, en: /translation model/i, ja: /翻訳モデル/ };
  const plamo = { 'zh-TW': /PLaMo 3（本機）/, en: /PLaMo 3 \(local\)/, ja: /PLaMo 3（ローカル）/ };
  for (const lang of LANGS) {
    const d = I18N[lang];
    for (const re of want[lang]) assert.match(d['live.modelDesc'], re, `${lang} live.modelDesc ${re}`);
    assert.doesNotMatch(d['live.modelDesc'], /1 (分鐘|minute|分)/, `${lang} 不寫死 1 分鐘釋放`);
    for (const k of ['live.modelDesc', 'live.interimDesc', 'live.desc', 'claude.needLive', 'plamo.glDesc', 'live.enginePlamoMissing']) {
      assert.doesNotMatch(d[k], fast, `${lang} ${k} 不再提快速模式`);
      assert.doesNotMatch(d[k], engine[lang], `${lang} ${k} 不再提翻譯引擎`);
    }
    assert.match(d['claude.needLive'], model[lang], `${lang} claude.needLive 改成翻譯模型`);
    for (const k of ['claude.needLive', 'live.interimDesc', 'live.enginePlamoMissing']) assert.match(d[k], plamo[lang], `${lang} ${k} 寫 PLaMo 3（本機）`);
    assert.match(d['live.enginePlamoMissing'], /Yakuru\\plamo/, `${lang} 寫出要放的位置`);
  }
});

test('Codex#2 詞彙表儲存中又編輯：成功回呼不蓋掉新編輯、只把基準更新成送出的值（之後的重畫也不覆蓋）；送出後沒再編輯才換成正規化的文字', () => {
  function scenario(editDuring) {
    const ta = { value: ' エイム=瞄準 ', dataset: { synced: '' } };
    let after = null;
    let sent = null;
    const env = {
      $: (id) => (id === 'm-plamo-gl-text' ? ta : null), tk: tkId, msg: (k) => k, setStatus() {},
      hasOwn: (o, k) => Object.prototype.hasOwnProperty.call(o, k),
      save: (k, p, cb) => { sent = { k, p }; after = cb; },
    };
    const f = run({ fns: ['glossaryToText', 'parseGlossary', 'syncGlossary', 'saveGlossary'], vars: ['LIVE_GL_MAX', 'LIVE_GL_TERM_MAX'], env }, '{ saveGlossary, syncGlossary }');
    f.saveGlossary();
    assert.deepEqual(sent, { k: 'm-plamo-gl', p: { live: { plamoGlossary: [{ source: 'エイム', target: '瞄準' }] } } });
    if (editDuring) ta.value = 'エイム = 瞄準\ncracked = 超強';
    after(true);
    f.syncGlossary(sent.p.live.plamoGlossary); // 存檔後的重畫（伺服器回的是送出的清單）
    return ta;
  }
  let ta = scenario(false);
  assert.deepEqual([ta.value, ta.dataset.synced], ['エイム = 瞄準', 'エイム = 瞄準'], '沒再編輯：換成正規化文字並標成已同步');
  ta = scenario(true);
  assert.equal(ta.value, 'エイム = 瞄準\ncracked = 超強', '送出後的新編輯留著');
  assert.equal(ta.dataset.synced, 'エイム = 瞄準', '基準更新成送出的值（新編輯仍算沒存）');
});

test('模型分頁的本機翻譯模型區塊：狀態文字三語（已載入／約 N 秒後釋放／未載入…）；「立即釋放」只在倒數中（沒人在用）亮；「重新載入」只在 error 時出現；檔案不在顯示原因；倒數或載入中、正在看模型分頁才每 5 秒重讀；舊伺服器（沒有 plamo）區塊藏起來；詞彙表跟著 live.plamoGlossary', async () => {
  function scenario(plamoStatus, { page = 'models', settings = config.toPublicSettings(config.defaultConfig()), instanceStatus, reloadBusy } = {}) {
    const nodes = {
      'sec-m-plamo': { hidden: true }, 'sec-m-plamo-gl': { hidden: true }, 'm-plamo-state': { textContent: '' },
      'm-plamo-release': { disabled: false }, 'm-plamo-reload': { hidden: true }, 'm-plamo-missing': { hidden: true },
      'm-plamo-gl-text': { value: '', dataset: {} },
    };
    const timers = [];
    const env = {
      tk: tkId, t: (k, v) => (v ? `${k}|${JSON.stringify(v)}` : k), $: (id) => nodes[id],
      state: { settings, plamoStatus, page, liveStatus: null, instanceStatus, plamoReloadBusy: reloadBusy }, document: { hidden: false },
      formatApiError: (e) => `err:${e.code}`, refreshLiveStatus: () => {},
      setTimeout: (fn, ms) => { timers.push(ms); return timers.length; }, clearTimeout: () => {},
      plamoPollTimer: null,
    };
    run({ fns: ['liveAvailable', 'lv', 'plamoFilesFound', 'plamoFound', 'glossaryToText', 'syncGlossary', 'plamoBlockedKey', 'plamoStateText', 'plamoCanRelease', 'renderModelsPlamo'], vars: ['PLAMO_POLL_MS', 'PLAMO_IDLE_POLL_MS', 'PLAMO_STOPPED_POLL_MS'], env }, 'renderModelsPlamo()');
    return {
      hidden: nodes['sec-m-plamo'].hidden, glHidden: nodes['sec-m-plamo-gl'].hidden, gl: nodes['m-plamo-gl-text'].value,
      text: nodes['m-plamo-state'].textContent, disabled: nodes['m-plamo-release'].disabled,
      reload: !nodes['m-plamo-reload'].hidden, reloadDisabled: nodes['m-plamo-reload'].disabled === true, missing: !nodes['m-plamo-missing'].hidden, timers,
    };
  }
  const base = { releaseInMs: null, inUse: false, features: [], errorCode: null, serverFound: true, modelFound: true };
  let r = scenario(null);
  assert.deepEqual([r.hidden, r.glHidden], [true, false], '舊伺服器／讀不到狀態：狀態區塊藏起來（詞彙表照設定）');
  r = scenario(null, { settings: livePublic() });
  assert.equal(r.glHidden, true, '設定沒有 live.plamoGlossary：詞彙表藏起來');
  r = scenario({ ...base, state: 'loaded', features: ['webpage'] });
  assert.deepEqual([r.hidden, r.text, r.disabled, r.reload, r.missing, r.timers], [false, 'plamo.loaded', true, false, false, [15000]], 'Codex#4：已載入也每 15 秒看一次');
  // 已載入但實際段數比啟動時要的少（伺服器回報 slotsReduced）：也給「重新載入」（照設定的段數再載入一次）；載入中帶著這個欄位不算
  r = scenario({ ...base, state: 'loaded', slots: 1, slotsReduced: true, features: ['webpage'] });
  assert.deepEqual([r.text, r.reload], ['plamo.loaded', true], '段數被降低：重新載入出現');
  r = scenario({ ...base, state: 'loaded', slots: 3, features: ['webpage'] });
  assert.equal(r.reload, false, '段數正常：不出現');
  r = scenario({ ...base, state: 'loading', slotsReduced: true, features: ['webpage'] });
  assert.equal(r.reload, false);
  r = scenario({ ...base, state: 'releasing', releaseInMs: 41200 });
  assert.deepEqual([r.text, r.disabled, r.timers], ['plamo.releasing|{"sec":42}', false, [5000]], '倒數中：按鈕亮、5 秒後重讀');
  r = scenario({ ...base, state: 'releasing', releaseInMs: 41200 }, { page: 'live' });
  assert.deepEqual(r.timers, [], '不在模型分頁不輪詢');
  r = scenario({ ...base, state: 'releasing', releaseInMs: 0, inUse: true });
  assert.deepEqual([r.text, r.disabled], ['plamo.releasingWait', true], '還有請求在用：灰掉');
  r = scenario({ ...base, state: 'stopped' });
  assert.deepEqual([r.text, r.disabled, r.timers], ['plamo.stopped', true, [30000]], '未載入：30 秒重讀可用性（Codex#4）');
  r = scenario({ ...base, state: 'loading', features: ['live'] });
  assert.deepEqual([r.text, r.disabled, r.timers], ['plamo.loading', true, [5000]]);
  r = scenario({ ...base, state: 'error', errorCode: 'PLAMO_CRASHED', features: ['live'] });
  assert.deepEqual([r.text, r.disabled, r.reload], ['plamo.erroriso.seperr:PLAMO_CRASHED', true, true], 'error：顯示「重新載入」');
  r = scenario({ ...base, state: 'error', errorCode: 'PLAMO_MISSING', modelFound: false, features: ['webpage'] });
  assert.deepEqual([r.missing, r.reload], [true, true], '檔案不在：顯示原因');
  // A94：伺服器這次沒有實例（/api/status 的 instance.ok=false）＝本機模型不會啟動、按「重新載入」也沒用 →
  // 狀態改寫原因與做法（重新啟動伺服器），「重新載入」照舊出現但不能按；instance.ok=true 或舊伺服器（沒有這一欄）照舊
  const failed = { ...base, state: 'error', errorCode: 'PLAMO_LOAD_FAILED', features: ['webpage'] };
  r = scenario(failed, { instanceStatus: { ok: false, reasonCode: 'CLEANUP_INCOMPLETE', reason: 'READ_INSTANCE: instance-0123456789ab.json EISDIR' } });
  assert.deepEqual([r.text, r.reload, r.reloadDisabled, r.timers], ['plamo.noInstanceCleanup', true, true, [15000]], '殘留沒清乾淨：寫原因、重新載入不能按、照舊輪詢');
  r = scenario(failed, { instanceStatus: { ok: false, reasonCode: 'INSTANCE_FILE', reason: 'EACCES' } });
  assert.deepEqual([r.text, r.reloadDisabled], ['plamo.noInstanceFile', true], '實例檔寫不進去：另一句');
  r = scenario(failed, { instanceStatus: { ok: false, reasonCode: 'SOMETHING_NEW', reason: null } });
  assert.deepEqual([r.text, r.reloadDisabled], ['plamo.noInstanceFile', true], '不認得的原因代碼：用通用那句');
  r = scenario({ ...base, state: 'stopped' }, { instanceStatus: { ok: false, reasonCode: 'CLEANUP_INCOMPLETE', reason: 'x' } });
  assert.deepEqual([r.text, r.reload], ['plamo.noInstanceCleanup', false], '還沒有功能選本機模型（未載入）也先寫原因');
  r = scenario(failed, { instanceStatus: { ok: true, reasonCode: null, reason: null } });
  assert.deepEqual([r.text, r.reload, r.reloadDisabled], ['plamo.erroriso.seperr:PLAMO_LOAD_FAILED', true, false], '實例正常：照舊，重新載入可以按');
  r = scenario(failed);
  assert.deepEqual([r.text, r.reloadDisabled], ['plamo.erroriso.seperr:PLAMO_LOAD_FAILED', false], '舊伺服器沒有 instance：照舊');
  r = scenario(failed, { instanceStatus: null, reloadBusy: true });
  assert.equal(r.reloadDisabled, true, '重新載入的請求還在途：重畫不把按鈕打開');
  // 這兩句的鍵是函式回傳的（測試裡的 t 只回鍵名），字典裡有沒有要另外驗：真機上漏過一次，畫面直接印出鍵名
  for (const lang of LANGS) {
    for (const k of ['plamo.noInstanceCleanup', 'plamo.noInstanceFile']) assert.ok(typeof I18N[lang][k] === 'string' && I18N[lang][k].length > 10, `${lang} 缺 ${k}`);
  }
  // 詞彙表畫進文字框；使用者改了還沒存（沒有焦點也算）不覆蓋
  const withGl = config.toPublicSettings(config.deepMerge(config.defaultConfig(), { live: { plamoGlossary: [{ source: 'エイム', target: '瞄準' }] } }));
  r = scenario({ ...base, state: 'loaded' }, { settings: withGl });
  assert.equal(r.gl, 'エイム = 瞄準');
  const dirty = (() => {
    const nodes = { 'm-plamo-gl-text': { value: '打到一半 = x', dataset: { synced: 'エイム = 瞄準' } } };
    run({ fns: ['glossaryToText', 'syncGlossary'], env: { $: (id) => nodes[id], document: { activeElement: null } } }, 'syncGlossary([{ source: \'エイム\', target: \'瞄準\' }])');
    return nodes['m-plamo-gl-text'].value;
  })();
  assert.equal(dirty, '打到一半 = x');
  // 按下「立即釋放」／「重新載入」：POST 後重讀；失敗顯示錯誤（狀態列在 st-m-plamo）
  async function press(fnName, path, ok, code) {
    const calls = [];
    const btn = { disabled: false };
    const env = {
      $: () => btn, state: {}, msg: (k) => k,
      api: async (m, p, b) => { calls.push([m, p, b]); if (!ok) throw Object.assign(new Error('x'), { code }); return { ok: true, plamo: { state: 'stopped' } }; },
      setStatus: (k, kind) => calls.push(['status', k, kind]), setErrorStatus: (k, e) => calls.push(['error', k, e.code]),
      refreshLiveStatus: async () => { calls.push(['refresh']); },
    };
    const fn = new Function(...Object.keys(env), `${extractAsyncFn(fnName)}\nreturn ${fnName};`)(...Object.values(env));
    await fn();
    return { calls, state: env.state };
  }
  let p = await press('releasePlamoNow', '/api/plamo/release', true);
  assert.deepEqual(p.calls, [['POST', '/api/plamo/release', {}], ['status', 'm-plamo', 'success'], ['refresh']]);
  assert.deepEqual(p.state.plamoStatus, { state: 'stopped' });
  p = await press('releasePlamoNow', '/api/plamo/release', false, 'PLAMO_NOT_RELEASING');
  assert.deepEqual(p.calls, [['POST', '/api/plamo/release', {}], ['error', 'm-plamo', 'PLAMO_NOT_RELEASING'], ['refresh']]);
  p = await press('reloadPlamoNow', '/api/plamo/reload', true);
  assert.deepEqual(p.calls, [['POST', '/api/plamo/reload', {}], ['status', 'm-plamo', 'success'], ['refresh']]);
  p = await press('reloadPlamoNow', '/api/plamo/reload', false, 'PLAMO_NOT_WANTED');
  assert.deepEqual(p.calls, [['POST', '/api/plamo/reload', {}], ['error', 'm-plamo', 'PLAMO_NOT_WANTED'], ['refresh']]);
  // 版面與接線：兩個區塊都在模型分頁、模型選單之後；預設隱藏；按鈕預設灰／藏；詞彙表用 textarea
  const page = HTML.slice(HTML.indexOf('id="page-models"'), HTML.indexOf('id="page-server"'));
  for (const id of ['sec-m-plamo', 'm-plamo-state', 'm-plamo-release', 'm-plamo-reload', 'm-plamo-missing', 'st-m-plamo', 'sec-m-plamo-gl', 'm-plamo-gl-text', 'm-plamo-gl-save', 'st-m-plamo-gl']) {
    assert.ok(page.includes(`id="${id}"`), id);
  }
  assert.ok(page.indexOf('id="st-models"') < page.indexOf('id="sec-m-plamo"') && page.indexOf('id="sec-m-plamo"') < page.indexOf('id="sec-m-plamo-gl"'), '在模型選單之後：狀態、詞彙表');
  assert.match(markupTag('m-plamo-release'), /\sdisabled[\s>]/, '預設灰掉');
  for (const id of ['sec-m-plamo', 'sec-m-plamo-gl', 'm-plamo-reload', 'm-plamo-missing']) assert.match(markupTag(id), /\shidden[\s>]/, id);
  assert.match(markupTag('m-plamo-gl-text'), /^<textarea\s/);
  assert.match(liveRefreshSrc(), /state\.plamoStatus = st && st\.plamo/);
  assert.match(mainCode, /\$\('m-plamo-release'\)\.addEventListener\('click', releasePlamoNow\);/);
  assert.match(mainCode, /\$\('m-plamo-reload'\)\.addEventListener\('click', reloadPlamoNow\);/);
  assert.match(mainCode, /save\('m-plamo-gl', \{ live: \{ plamoGlossary: r\.list \} \}, function \(ok\) \{\s*if \(!ok\) return;/, '存成功才算已同步；config 鍵不變');
  const keys = ['plamo.title', 'plamo.desc', 'plamo.stateTitle', 'plamo.stateDesc', 'plamo.loaded', 'plamo.loading', 'plamo.releasing', 'plamo.releasingWait', 'plamo.stopped',
    'plamo.error', 'plamo.release', 'plamo.reload', 'plamo.missing', 'plamo.scopeTitle', 'plamo.scopeDesc', 'plamo.thinkingNA', 'model.plamo', 'model.plamoMissing', 'models.plamoNote',
    'err.PLAMO_NOT_RELEASING', 'err.PLAMO_IN_USE', 'err.PLAMO_NOT_WANTED', 'err.PLAMO_NOT_READY', 'err.PLAMO_TRUNCATED', 'err.PLAMO_EMPTY', 'err.PLAMO_HTTP_ERROR'];
  for (const k of keys) for (const lang of LANGS) assert.ok(typeof I18N[lang][k] === 'string' && I18N[lang][k].trim(), `${lang} 缺 ${k}`);
  const scope = { 'zh-TW': [/寫作輔助/, /圖片翻譯/, /Sonnet/, /讀音/], en: [/writing assistant/, /image translation/i, /Sonnet/, /readings/], ja: [/文章作成アシスト/, /画像翻訳/, /Sonnet/, /読み/] };
  for (const lang of LANGS) {
    assert.deepEqual(placeholders(I18N[lang]['plamo.releasing']), ['{sec}'], lang);
    for (const re of scope[lang]) assert.match(I18N[lang]['plamo.scopeDesc'], re, `${lang} 寫明不提供的功能與人名對照表用 Sonnet、字典模式不可用`);
    assert.match(I18N[lang]['plamo.desc'], /2 GB/, `${lang} 寫常駐約 2 GB`);
    assert.match(I18N[lang]['plamo.desc'], /1 (分鐘|minute|分)/, `${lang} 寫全部改回 Claude 約 1 分鐘後釋放`);
    assert.match(I18N[lang]['plamo.missing'], /Yakuru\\plamo/, `${lang} 寫出要放的位置`);
    assert.doesNotMatch(I18N[lang]['live.releaseDesc'], /本機翻譯|local translation|ローカル翻訳/, `${lang} 釋放秒數只講語音辨識`);
    assert.match(I18N[lang]['live.releaseDesc'], /300/, `${lang} 寫預設 300`);
  }
});

function extractAsyncFn(name) {
  const head = `\n  async function ${name}(`;
  const a = mainCode.indexOf(head);
  assert.ok(a >= 0, `找不到 ${name}()`);
  const b = mainCode.indexOf('\n  }\n', a + 1);
  return mainCode.slice(a + 1, b + 4);
}

test('Codex#4 模型分頁可見且有功能選 PLaMo 時持續輪詢：loaded／error 每 15 秒、loading／releasing 每 5 秒；沒有功能選、不在模型分頁或分頁不可見就停；分頁重新可見時重讀', () => {
  function timersFor(plamoStatus, { page = 'models', hidden = false } = {}) {
    const nodes = {
      'sec-m-plamo': { hidden: true }, 'sec-m-plamo-gl': { hidden: true }, 'm-plamo-state': { textContent: '' },
      'm-plamo-release': { disabled: false }, 'm-plamo-reload': { hidden: true }, 'm-plamo-missing': { hidden: true },
      'm-plamo-gl-text': { value: '', dataset: {} },
    };
    const timers = [];
    const env = {
      tk: tkId, t: (k) => k, $: (id) => nodes[id], document: { hidden },
      state: { settings: config.toPublicSettings(config.defaultConfig()), plamoStatus, page, liveStatus: null },
      formatApiError: (e) => e.code, refreshLiveStatus: () => {},
      setTimeout: (fn, ms) => { timers.push(ms); return timers.length; }, clearTimeout: () => {}, plamoPollTimer: null,
    };
    run({ fns: ['liveAvailable', 'lv', 'plamoFilesFound', 'plamoFound', 'glossaryToText', 'syncGlossary', 'plamoBlockedKey', 'plamoStateText', 'plamoCanRelease', 'renderModelsPlamo'], vars: ['PLAMO_POLL_MS', 'PLAMO_IDLE_POLL_MS', 'PLAMO_STOPPED_POLL_MS'], env }, 'renderModelsPlamo()');
    return timers;
  }
  const base = { releaseInMs: null, inUse: false, errorCode: null, serverFound: true, modelFound: true };
  assert.deepEqual(timersFor({ ...base, state: 'loaded', features: ['webpage'] }), [15000], 'loaded：15 秒一次（之後崩潰、重啟用完也看得到）');
  assert.deepEqual(timersFor({ ...base, state: 'error', errorCode: 'PLAMO_CRASHED', features: ['webpage'] }), [15000]);
  assert.deepEqual(timersFor({ ...base, state: 'loading', features: ['webpage'] }), [5000]);
  assert.deepEqual(timersFor({ ...base, state: 'releasing', releaseInMs: 30000, features: [] }), [5000]);
  assert.deepEqual(timersFor({ ...base, state: 'loaded', features: [] }), [], '沒有功能選 PLaMo（例如倒數剛結束的瞬間）不輪詢');
  assert.deepEqual(timersFor({ ...base, state: 'stopped', features: [] }), [30000], '未載入：30 秒重讀可用性（Codex#4）');
  assert.deepEqual(timersFor({ ...base, state: 'loaded', features: ['webpage'] }, { page: 'live' }), [], '不在模型分頁');
  assert.deepEqual(timersFor({ ...base, state: 'loading', features: ['webpage'] }, { hidden: true }), [], '分頁不可見就停');
  assert.equal(run({ vars: ['PLAMO_IDLE_POLL_MS'] }, 'PLAMO_IDLE_POLL_MS'), 15000);
  assert.match(mainCode, /document\.addEventListener\('visibilitychange', function \(\) \{\s*if \(!document\.hidden && state\.loaded && state\.page === 'models'\) refreshLiveStatus\(\);\s*\}\);/, '重新可見時重讀');
});

test('Codex 驗收#1 模型分頁輪詢時 /api/status 讀不到：保留上次的狀態並標「讀不到狀態」、區塊不藏、照排下一次；之後讀到了就恢復', async () => {
  const nodes = {
    'sec-m-plamo': { hidden: true }, 'sec-m-plamo-gl': { hidden: true }, 'm-plamo-state': { textContent: '' },
    'm-plamo-release': { disabled: false }, 'm-plamo-reload': { hidden: true }, 'm-plamo-missing': { hidden: true },
    'm-plamo-gl-text': { value: '', dataset: {} },
  };
  const timers = [];
  let fail = true;
  const base = { releaseInMs: null, inUse: false, errorCode: null, serverFound: true, modelFound: true, features: ['webpage'] };
  const state = { settings: config.toPublicSettings(config.defaultConfig()), page: 'models', liveStatus: null, plamoStatus: { ...base, state: 'loaded' } };
  const env = {
    tk: tkId, t: (k) => k, $: (id) => nodes[id], document: { hidden: false }, state,
    api: async () => { if (fail) throw new Error('down'); return { live: {}, plamo: { ...base, state: 'loaded' } }; },
    formatApiError: (e) => e.code, renderLivePython() {}, renderLiveFast() {}, renderLiveModel() {}, renderModelOptions() {}, renderLiveAsr() {}, renderLiveWhisper() {},
    setTimeout: (fn, ms) => { timers.push(ms); return timers.length; }, clearTimeout: () => {}, plamoPollTimer: null,
  };
  const fns = ['liveAvailable', 'lv', 'plamoFilesFound', 'plamoFound', 'glossaryToText', 'syncGlossary', 'plamoBlockedKey', 'plamoStateText', 'plamoCanRelease', 'renderModelsPlamo'];
  const src = [extractVar('PLAMO_POLL_MS'), extractVar('PLAMO_IDLE_POLL_MS'), extractVar('PLAMO_STOPPED_POLL_MS'), ...fns.map(extractFn), liveRefreshSrc()].join('\n');
  const names = Object.keys(env);
  const f = new Function(...names, `${src}\nreturn { refreshLiveStatus };`)(...names.map((k) => env[k]));
  await f.refreshLiveStatus();
  assert.equal(nodes['sec-m-plamo'].hidden, false, '不整塊藏起來');
  assert.equal(nodes['m-plamo-state'].textContent, 'plamo.loadediso.sepplamo.unreachable', '保留上次狀態、標讀不到');
  assert.deepEqual(timers, [15000], '照排下一次');
  fail = false;
  await f.refreshLiveStatus();
  assert.equal(nodes['m-plamo-state'].textContent, 'plamo.loaded', '讀到了就恢復');
  for (const lang of LANGS) assert.ok(typeof I18N[lang]['plamo.unreachable'] === 'string' && I18N[lang]['plamo.unreachable'].trim(), lang);
});

test('Codex#1 模型（或直播）分頁開著時存設定成功後重讀一次狀態：loaded → 改回 Claude → releasing、「立即釋放」亮並開始每 5 秒重讀；stopped → 改 plamo → loading；不在這兩頁不重讀', async () => {
  async function scenario(page, before, after) {
    const nodes = {
      'sec-m-plamo': { hidden: true }, 'sec-m-plamo-gl': { hidden: true }, 'm-plamo-state': { textContent: '' },
      'm-plamo-release': { disabled: true }, 'm-plamo-reload': { hidden: true }, 'm-plamo-missing': { hidden: true }, 'm-plamo-gl-text': { value: '', dataset: {} },
    };
    const timers = [];
    const calls = [];
    let finish;
    const finished = new Promise((r) => { finish = r; });
    const state = { settings: config.toPublicSettings(config.defaultConfig()), meta: {}, page, plamoStatus: before, liveStatus: null };
    const env = {
      state, saveChain: Promise.resolve(), savesPending: 0, tk: tkId, t: (k, v) => (v ? `${k}|${JSON.stringify(v)}` : k), msg: (k) => k,
      $: (id) => nodes[id], hasOwn: (o, k) => Object.prototype.hasOwnProperty.call(o, k),
      setStatus() {}, setErrorStatus() {}, setRestart() {}, formatApiError: (e) => e.code,
      document: { dispatchEvent: () => true, activeElement: null }, CustomEvent: class { constructor(type) { this.type = type; } },
      api: async (m, p) => {
        calls.push(`${m} ${p}`);
        if (m === 'PUT') return { ok: true, settings: state.settings, restartRequired: false };
        return { live: { pythonFound: true }, plamo: after };
      },
      renderAll() {}, renderWebpage() {}, renderWrite() {}, renderImage() {}, renderLive() { finish(); }, renderChat() {},
      renderLivePython() {}, renderLiveFast() {}, renderLiveModel() {}, renderModelOptions() {}, renderLiveAsr() {}, renderLiveWhisper() {},
      setTimeout: (fn, ms) => { timers.push(ms); return timers.length; }, clearTimeout: () => {}, plamoPollTimer: null,
    };
    const fns = ['liveAvailable', 'lv', 'plamoFilesFound', 'plamoFound', 'glossaryToText', 'syncGlossary', 'plamoBlockedKey', 'plamoStateText', 'plamoCanRelease', 'renderModelsPlamo', 'save', 'plamoPage'];
    const src = [extractVar('PLAMO_POLL_MS'), extractVar('PLAMO_IDLE_POLL_MS'), extractVar('PLAMO_STOPPED_POLL_MS'), ...fns.map(extractFn), liveRefreshSrc()].join('\n');
    const names = Object.keys(env);
    const f = new Function(...names, `${src}\nreturn { save };`)(...names.map((k) => env[k]));
    f.save('models', { models: { webpage: after.features.length ? 'plamo' : 'haiku' } });
    await finished;
    for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
    return { nodes, timers, calls, state };
  }
  const base = { releaseInMs: null, inUse: false, errorCode: null, serverFound: true, modelFound: true };
  let r = await scenario('models', { ...base, state: 'loaded', features: ['webpage'] }, { ...base, state: 'releasing', releaseInMs: 59800, features: [] });
  assert.deepEqual(r.calls, ['PUT /api/settings', 'GET /api/status'], '存檔成功後重讀狀態');
  assert.equal(r.state.plamoStatus.state, 'releasing');
  assert.equal(r.nodes['m-plamo-state'].textContent, 'plamo.releasing|{"sec":60}');
  assert.equal(r.nodes['m-plamo-release'].disabled, false, '「立即釋放」亮起');
  assert.ok(r.timers.includes(5000), '倒數中開始每 5 秒重讀');
  r = await scenario('models', { ...base, state: 'stopped', features: [] }, { ...base, state: 'loading', features: ['webpage'] });
  assert.equal(r.nodes['m-plamo-state'].textContent, 'plamo.loading');
  assert.equal(r.nodes['m-plamo-release'].disabled, true);
  r = await scenario('live', { ...base, state: 'loaded', features: ['live'] }, { ...base, state: 'releasing', releaseInMs: 59800, features: [] });
  assert.deepEqual(r.calls, ['PUT /api/settings', 'GET /api/status'], '直播分頁也重讀（引擎下拉看檔案檢查）');
  assert.deepEqual(r.timers, [], '不在模型分頁不輪詢');
  r = await scenario('general', { ...base, state: 'loaded', features: ['webpage'] }, { ...base, state: 'releasing', releaseInMs: 59800, features: [] });
  assert.deepEqual(r.calls, ['PUT /api/settings'], '不在這兩頁不重讀');
});

test('模型分頁的 PLaMo 選項：meta.plamoTasks 的用途（網頁、反白、輸入框、影片字幕）與直播（有 live.engine）多一個「PLaMo 3（本機）」，寫作沒有；檔案不在時變灰（已選就照常顯示、標示找不到）；直播下拉值看 live.engine；送出的更新過得了伺服器驗證', () => {
  const meta = { allowedModels: [...config.ALLOWED_MODELS], plamoTasks: [...config.PLAMO_TASKS] };
  const fresh = config.toPublicSettings(config.defaultConfig());
  const claudeOnly = [['opus', 'Opus'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku']];
  let got = modelOptionsFor(meta, { settings: fresh, plamoStatus: { state: 'stopped', serverFound: true, modelFound: true } });
  for (const task of ['webpage', 'selection', 'input', 'subtitles', 'live']) assert.deepEqual(got[task], [...claudeOnly, ['plamo', 'model.plamo']], task);
  assert.deepEqual(got.write, claudeOnly, '寫作不提供 PLaMo');
  assert.equal(got._note, false, '有 plamoTasks 才顯示說明');
  // 舊伺服器（沒有 plamoTasks）：都只有 Claude、說明藏起來
  got = modelOptionsFor({ allowedModels: [...config.ALLOWED_MODELS] }, { settings: fresh });
  for (const task of Object.keys(got)) if (task !== 'image') assert.deepEqual(got[task], claudeOnly, task);
  assert.equal(got._note, true);
  // 檔案不在：一律變灰（A128：看得到但不能選）；已選的照常顯示（值不改）
  const chosen = config.toPublicSettings(config.deepMerge(config.defaultConfig(), { models: { webpage: 'plamo' }, live: { engine: 'plamo' } }));
  got = modelOptionsFor(meta, { settings: chosen, plamoStatus: { state: 'error', errorCode: 'PLAMO_MISSING', serverFound: true, modelFound: false } });
  assert.deepEqual(got.webpage, [...claudeOnly, PLAMO_OFF]);
  assert.deepEqual(got.live, [...claudeOnly, PLAMO_OFF]);
  assert.deepEqual(got.selection, [...claudeOnly, PLAMO_OFF], '沒選的也列出但不能選');
  assert.deepEqual([got._values.webpage, got._values.live, got._values.selection], ['plamo', 'plamo', 'haiku'], '直播下拉顯示 live.engine');
  // 只有舊的 live.plamoServerFound 也看得懂
  got = modelOptionsFor(meta, { settings: fresh, liveStatus: { plamoServerFound: false, plamoModelFound: true } });
  assert.deepEqual(got.webpage, [...claudeOnly, PLAMO_OFF]);
  // A128：元件清單說沒裝 → 變灰；元件功能停用 → 不擋
  got = modelOptionsFor(meta, { settings: fresh, plamoStatus: { state: 'stopped', serverFound: true, modelFound: true }, comp: compList({ 'llama-server': 'missing' }) });
  assert.deepEqual(got.subtitles, [...claudeOnly, PLAMO_OFF]);
  got = modelOptionsFor(meta, { settings: fresh, plamoStatus: { state: 'stopped', serverFound: true, modelFound: true }, comp: { manifestError: { code: 'NO_ROOT' } } });
  assert.deepEqual(got.subtitles, [...claudeOnly, ['plamo', 'model.plamo']]);
  // 送出的部分更新
  const T = run({ fns: ['modelPatch', 'liveAvailable', 'lv', 'mdl'] }, 'modelPatch');
  assert.deepEqual(T('webpage', 'plamo', fresh), { models: { webpage: 'plamo' } });
  assert.deepEqual(T('live', 'plamo', fresh), { live: { engine: 'plamo' } });
  assert.deepEqual(T('live', 'sonnet', chosen), { models: { live: 'sonnet' }, live: { engine: 'claude' } });
  assert.deepEqual(T('live', 'sonnet', livePublic()), { models: { live: 'sonnet' } }, '舊伺服器沒有 live.engine：照舊只改 models.live');
  for (const p of [T('webpage', 'plamo', fresh), T('subtitles', 'plamo', fresh), T('live', 'plamo', fresh), T('live', 'sonnet', chosen)]) assert.ok(serverAccepts(p), JSON.stringify(p));
  assert.ok(!serverAccepts({ models: { write: 'plamo' } }) && !serverAccepts({ models: { image: 'plamo' } }));
  assert.match(mainCode, /onChange: function \(v\) \{ save\('models', modelPatch\(task, v, state\.settings\)\); \}/);
  assert.match(extractFn('renderOptions'), /renderModelOptions\(\);/);
});

test('思考開關：網頁、反白、影片字幕選了 PLaMo 3（本機）或 Google 翻譯、寫作選了 Google 翻譯時開關灰掉並顯示各自的「不適用」，改回 Claude 恢復；說明列預設隱藏', () => {
  function mark(engine, withPlamoNote = true) {
    const nodes = { sw: { disabled: false }, 'note-google': { hidden: true } };
    if (withPlamoNote) nodes.note = { hidden: true };
    run({ fns: ['markThinkingNA'], env: { $: (id) => nodes[id] } }, `markThinkingNA('sw', 'note', ${JSON.stringify(engine)})`);
    return [nodes.sw.disabled, nodes.note ? nodes.note.hidden : null, nodes['note-google'].hidden];
  }
  assert.deepEqual(mark('plamo'), [true, false, true]);
  assert.deepEqual(mark('google'), [true, true, false]);
  assert.deepEqual(mark('sonnet'), [false, true, true]);
  assert.deepEqual(mark(undefined), [false, true, true]);
  assert.deepEqual(mark('google', false), [true, null, false], '寫作沒有 PLaMo 的說明列：略過');
  for (const [sw, note, fn, task] of [['sw-wp-thinking', 'wp-thinking-na', 'renderWebpage', 'webpage'], ['sw-sel-thinking', 'sel-thinking-na', 'renderSelection', 'selection'], ['sw-sub-thinking', 'sub-thinking-na', 'renderSubtitles', 'subtitles'], ['sw-wrt-thinking', 'wrt-thinking-na', 'renderWrite', 'write']]) {
    assert.match(extractFn(fn), new RegExp(`markThinkingNA\\('${sw}', '${note}', mdl\\(s\\)\\.${task}\\);`), fn);
    if (task !== 'write') {
      assert.match(markupTag(note), /\shidden[\s>]/, note);
      assert.equal(attrOf(markupTag(note), 'data-i18n'), 'plamo.thinkingNA');
    }
    assert.match(markupTag(`${note}-google`), /\shidden[\s>]/, `${note}-google`);
    assert.equal(attrOf(markupTag(`${note}-google`), 'data-i18n'), 'google.thinkingNA');
  }
  for (const lang of LANGS) assert.ok(!/網頁翻譯|Web page translation|ウェブページ翻訳/.test(I18N[lang]['google.thinkingNA']), `${lang} google.thinkingNA 是通用句（不寫死網頁）`);
  assert.match(HTML, /\.imt-switch:disabled \{/, '灰掉的樣式');
});

// 直播字幕分頁的語音辨識狀態列（A62：Whisper 也要「立即釋放」）
const WHISPER_FNS = ['liveAvailable', 'plamoBlockedKey', 'whisperStateText', 'whisperEngineLabel', 'whisperCanRelease', 'renderLiveWhisper'];
const WHISPER_VARS = ['WHISPER_POLL_MS', 'WHISPER_IDLE_POLL_MS', 'WHISPER_STOPPED_POLL_MS', 'LIVE_ASR_NAMES'];
function whisperNodes() {
  return { 'row-live-whisper-state': { hidden: true }, 'live-whisper-state': { textContent: '' }, 'live-whisper-release': { disabled: false } };
}

test('語音辨識狀態列：伺服器這次沒有實例（/api/status 的 instance.ok=false）→ 狀態改寫原因與做法（和「模型」分頁同一句，不論哪個辨識引擎）；「立即釋放」照原本的規則（這時狀態只會是出錯或未載入，本來就不能按）；實例正常、舊伺服器（沒有這一欄）照舊', () => {
  function scenario(whisperStatus, instanceStatus, { stale = false } = {}) {
    const nodes = whisperNodes();
    const env = {
      tk: tkId, t: (k, v) => (v ? `${k}|${JSON.stringify(v)}` : k), $: (id) => nodes[id],
      state: { settings: config.toPublicSettings(config.defaultConfig()), whisperStatus, instanceStatus, whisperStale: stale, page: 'live' }, document: { hidden: false },
      formatApiError: (e) => `err:${e.code}`, refreshLiveStatus: () => {},
      setTimeout: () => 1, clearTimeout: () => {}, whisperPollTimer: null,
    };
    run({ fns: WHISPER_FNS, vars: WHISPER_VARS, env }, 'renderLiveWhisper()');
    return { hidden: nodes['row-live-whisper-state'].hidden, text: nodes['live-whisper-state'].textContent, disabled: nodes['live-whisper-release'].disabled };
  }
  const base = { releaseInMs: null, inUse: false, errorCode: null };
  let r = scenario({ ...base, state: 'error', errorCode: 'WHISPER_LOAD_FAILED', engine: 'whisper' }, { ok: false, reasonCode: 'CLEANUP_INCOMPLETE', reason: 'x' });
  assert.deepEqual([r.hidden, r.text, r.disabled], [false, 'plamo.noInstanceCleanup', true], '殘留沒清乾淨：寫原因（不再只寫載入失敗）');
  r = scenario({ ...base, state: 'stopped', engine: 'haas' }, { ok: false, reasonCode: 'INSTANCE_FILE', reason: 'x' });
  assert.deepEqual([r.text, r.disabled], ['plamo.noInstanceFile', true], '實例檔寫不進去、另一個引擎、還沒載入過：也寫原因');
  r = scenario({ ...base, state: 'stopped' }, { ok: false, reasonCode: 'CLEANUP_INCOMPLETE' }, { stale: true });
  assert.equal(r.text, 'plamo.noInstanceCleanupiso.seplive.whisperUnreachable', '讀不到最新狀態的標示照舊接在後面');
  r = scenario({ ...base, state: 'loaded' }, { ok: true, reasonCode: null, reason: null });
  assert.deepEqual([r.text, r.disabled], ['live.whisperLoaded', false], '實例正常：照舊');
  r = scenario({ ...base, state: 'loaded' }, null);
  assert.deepEqual([r.text, r.disabled], ['live.whisperLoaded', false], '舊伺服器沒有這一欄：照舊');
});

test('語音辨識狀態列（A62）：狀態文字（已載入／使用中／約 N 秒後釋放／載入中／未載入／出錯）；「立即釋放」只在沒有會話在用且已載入、載入中或倒數中時亮；直播分頁可見時 loading／releasing 每 5 秒、loaded 每 15 秒重讀，別的分頁或不可見就停；舊伺服器（沒有 whisper）或沒有 settings.live 整列藏起來', () => {
  function scenario(whisperStatus, { page = 'live', hidden = false, stale = false, settings = config.toPublicSettings(config.defaultConfig()) } = {}) {
    const nodes = whisperNodes();
    const timers = [];
    const env = {
      tk: tkId, t: (k, v) => (v ? `${k}|${JSON.stringify(v)}` : k), $: (id) => nodes[id],
      state: { settings, whisperStatus, whisperStale: stale, page }, document: { hidden },
      formatApiError: (e) => `err:${e.code}`, refreshLiveStatus: () => {},
      setTimeout: (fn, ms) => { timers.push(ms); return timers.length; }, clearTimeout: () => {}, whisperPollTimer: null,
    };
    run({ fns: WHISPER_FNS, vars: WHISPER_VARS, env }, 'renderLiveWhisper()');
    return { hidden: nodes['row-live-whisper-state'].hidden, text: nodes['live-whisper-state'].textContent, disabled: nodes['live-whisper-release'].disabled, timers };
  }
  const base = { releaseInMs: null, inUse: false, errorCode: null };
  let r = scenario(null);
  assert.deepEqual([r.hidden, r.timers], [true, []], '舊伺服器／從沒讀到：整列藏起來');
  r = scenario({ ...base, state: 'loaded' }, { settings: {} });
  assert.equal(r.hidden, true, '沒有 settings.live：藏起來');
  r = scenario({ ...base, state: 'loaded' });
  assert.deepEqual([r.hidden, r.text, r.disabled, r.timers], [false, 'live.whisperLoaded', false, [15000]], '已載入沒會話：可放、15 秒重讀');
  r = scenario({ ...base, state: 'loaded', inUse: true });
  assert.deepEqual([r.text, r.disabled, r.timers], ['live.whisperLoadediso.seplive.whisperInUse', true, [15000]], '會話在用：灰掉');
  r = scenario({ ...base, state: 'releasing', releaseInMs: 41200 });
  assert.deepEqual([r.text, r.disabled, r.timers], ['live.whisperReleasing|{"sec":42}', false, [5000]], '倒數中：亮、5 秒重讀');
  r = scenario({ ...base, state: 'loading', inUse: true });
  assert.deepEqual([r.text, r.disabled, r.timers], ['live.whisperLoading', true, [5000]]);
  r = scenario({ ...base, state: 'loading' });
  assert.equal(r.disabled, false, '載入中但沒會話：可放');
  r = scenario({ ...base, state: 'stopped' });
  assert.deepEqual([r.text, r.disabled, r.timers], ['live.whisperStopped', true, [30000]]);
  r = scenario({ ...base, state: 'error', errorCode: 'WHISPER_UNAVAILABLE' });
  assert.deepEqual([r.text, r.disabled, r.timers], ['live.whisperErroriso.seperr:WHISPER_UNAVAILABLE', true, [30000]]);
  r = scenario({ ...base, state: 'releasing', releaseInMs: 41200 }, { page: 'models' });
  assert.deepEqual(r.timers, [], '不在直播分頁不輪詢');
  r = scenario({ ...base, state: 'loading' }, { hidden: true });
  assert.deepEqual(r.timers, [], '分頁不可見就停');
  r = scenario({ ...base, state: 'loaded' }, { stale: true });
  assert.equal(r.text, 'live.whisperLoadediso.seplive.whisperUnreachable', '讀不到：保留上次狀態並標示');
});

test('語音辨識狀態列（A62）：/api/status 讀不到時保留上次的 whisper 狀態並標示、照排下一次；讀到了就恢復；按「立即釋放」POST /api/whisper/release 後重讀，失敗顯示錯誤；版面、接線與三語', async () => {
  // refreshLiveStatus：讀不到 → 保留上次、標讀不到
  const nodes = whisperNodes();
  const timers = [];
  let fail = true;
  const base = { releaseInMs: null, inUse: false, errorCode: null };
  const state = { settings: config.toPublicSettings(config.defaultConfig()), page: 'live', liveStatus: null, plamoStatus: null, whisperStatus: { ...base, state: 'loaded' } };
  const env = {
    tk: tkId, t: (k) => k, $: (id) => nodes[id], document: { hidden: false }, state,
    api: async () => { if (fail) throw new Error('down'); return { live: {}, whisper: { ...base, state: 'releasing', releaseInMs: 9000 } }; },
    formatApiError: (e) => e.code, renderLivePython() {}, renderLiveFast() {}, renderLiveModel() {}, renderModelOptions() {}, renderLiveAsr() {}, renderModelsPlamo() {},
    setTimeout: (fn, ms) => { timers.push(ms); return timers.length; }, clearTimeout: () => {}, whisperPollTimer: null,
  };
  const src = [...WHISPER_VARS.map(extractVar), ...WHISPER_FNS.map(extractFn), liveRefreshSrc()].join('\n');
  const names = Object.keys(env);
  const f = new Function(...names, `${src}\nreturn { refreshLiveStatus };`)(...names.map((k) => env[k]));
  await f.refreshLiveStatus();
  assert.equal(nodes['row-live-whisper-state'].hidden, false, '不藏起來');
  assert.equal(nodes['live-whisper-state'].textContent, 'live.whisperLoadediso.seplive.whisperUnreachable');
  assert.deepEqual(timers, [15000], '照排下一次');
  fail = false;
  await f.refreshLiveStatus();
  assert.equal(state.whisperStale, false);
  assert.equal(nodes['live-whisper-state'].textContent, 'live.whisperReleasing');
  assert.equal(nodes['live-whisper-release'].disabled, false);
  // 按「立即釋放」
  async function press(ok, code) {
    const calls = [];
    const btn = { disabled: false };
    const env2 = {
      $: () => btn, state: {}, msg: (k) => k,
      api: async (m, p, b) => { calls.push([m, p, b]); if (!ok) throw Object.assign(new Error('x'), { code }); return { ok: true, whisper: { state: 'stopped' } }; },
      setStatus: (k, kind) => calls.push(['status', k, kind]), setErrorStatus: (k, e) => calls.push(['error', k, e.code]),
      refreshLiveStatus: async () => { calls.push(['refresh']); },
    };
    const fn = new Function(...Object.keys(env2), `${extractAsyncFn('releaseWhisperNow')}\nreturn releaseWhisperNow;`)(...Object.values(env2));
    await fn();
    return { calls, state: env2.state, btn };
  }
  let p = await press(true);
  assert.deepEqual(p.calls, [['POST', '/api/whisper/release', {}], ['status', 'live', 'success'], ['refresh']]);
  assert.deepEqual(p.state.whisperStatus, { state: 'stopped' });
  p = await press(false, 'WHISPER_IN_USE');
  assert.deepEqual(p.calls, [['POST', '/api/whisper/release', {}], ['error', 'live', 'WHISPER_IN_USE'], ['refresh']]);
  // 版面：直播分頁卡片裡、釋放秒數那列之後；整列預設藏、按鈕預設灰
  const card = HTML.slice(HTML.indexOf('id="h-live"'), HTML.indexOf('id="st-live"'));
  for (const id of ['row-live-whisper-state', 'live-whisper-state', 'live-whisper-release']) assert.ok(card.includes(`id="${id}"`), id);
  assert.ok(card.indexOf('id="row-live-release"') < card.indexOf('id="row-live-whisper-state"') && card.indexOf('id="row-live-whisper-state"') < card.indexOf('id="row-live-python"'), '在釋放秒數之後、Python 環境之前');
  assert.match(markupTag('row-live-whisper-state'), /\shidden[\s>]/);
  assert.match(markupTag('live-whisper-release'), /\sdisabled[\s>]/);
  assert.equal(attrOf(markupTag('live-whisper-release'), 'data-i18n'), 'live.whisperRelease');
  // 接線
  assert.match(liveRefreshSrc(), /state\.whisperStatus = st && st\.whisper/);
  assert.match(liveRefreshSrc(), /renderModelsPlamo\(\);\s*renderLiveWhisper\(\);/);
  assert.match(extractFn('applyUiLang'), /renderModelsPlamo\(\);\s*renderLiveWhisper\(\);/);
  assert.match(mainCode, /\$\('live-whisper-release'\)\.addEventListener\('click', releaseWhisperNow\);/);
  assert.match(mainCode, /document\.addEventListener\('visibilitychange', function \(\) \{\s*if \(!document\.hidden && state\.loaded && state\.page === 'live'\) refreshLiveStatus\(\);\s*\}\);/, '直播分頁重新可見時重讀');
  // 三語
  const keys = ['live.whisperStateTitle', 'live.whisperStateDesc', 'live.whisperLoaded', 'live.whisperInUse', 'live.whisperLoading', 'live.whisperReleasing',
    'live.whisperStopped', 'live.whisperError', 'live.whisperRelease', 'live.whisperUnreachable', 'err.WHISPER_IN_USE', 'err.WHISPER_NOT_LOADED'];
  for (const k of keys) for (const lang of LANGS) assert.ok(typeof I18N[lang][k] === 'string' && I18N[lang][k].trim(), `${lang} 缺 ${k}`);
  for (const lang of LANGS) {
    assert.deepEqual(placeholders(I18N[lang]['live.whisperReleasing']), ['{sec}'], lang);
    assert.match(I18N[lang]['live.whisperStateDesc'], /2\.6 GB/, `${lang} 寫約 2.6 GB`);
  }
});

test('Codex#1 語音辨識狀態列：直播分頁可見時 stopped／error／第一次讀取失敗也每 30 秒重讀；回應成功但沒有 whisper（舊伺服器）不重讀、整列藏；stopping 顯示「釋放中」、灰、5 秒重讀', async () => {
  function scenario(whisperStatus, { page = 'live', failed = false } = {}) {
    const nodes = whisperNodes();
    const timers = [];
    const env = {
      tk: tkId, t: (k, v) => (v ? `${k}|${JSON.stringify(v)}` : k), $: (id) => nodes[id],
      state: { settings: config.toPublicSettings(config.defaultConfig()), whisperStatus, whisperStale: false, whisperFailed: failed, page }, document: { hidden: false },
      formatApiError: (e) => `err:${e.code}`, refreshLiveStatus: () => {},
      setTimeout: (fn, ms) => { timers.push(ms); return timers.length; }, clearTimeout: () => {}, whisperPollTimer: null,
    };
    run({ fns: WHISPER_FNS, vars: WHISPER_VARS, env }, 'renderLiveWhisper()');
    return { hidden: nodes['row-live-whisper-state'].hidden, text: nodes['live-whisper-state'].textContent, disabled: nodes['live-whisper-release'].disabled, timers };
  }
  const base = { releaseInMs: null, inUse: false, errorCode: null };
  assert.deepEqual(scenario({ ...base, state: 'stopped' }).timers, [30000], 'stopped：30 秒重讀（之後開字幕看得到）');
  assert.deepEqual(scenario({ ...base, state: 'error', errorCode: 'WHISPER_UNAVAILABLE' }).timers, [30000]);
  assert.deepEqual(scenario({ ...base, state: 'stopped' }, { page: 'models' }).timers, [], '不在直播分頁不輪詢');
  let r = scenario(null, { failed: true });
  assert.deepEqual([r.hidden, r.timers], [true, [30000]], '第一次就讀不到：還沒有狀態可畫，但 30 秒後重試');
  r = scenario(null, { failed: false });
  assert.deepEqual([r.hidden, r.timers], [true, []], '回應成功但沒有 whisper（舊伺服器）：藏起來、不重讀');
  r = scenario({ ...base, state: 'stopping' });
  assert.deepEqual([r.text, r.disabled, r.timers], ['live.whisperStopping', true, [5000]], '釋放中：灰、5 秒重讀');
  assert.equal(run({ vars: ['WHISPER_STOPPED_POLL_MS'] }, 'WHISPER_STOPPED_POLL_MS'), 30000);
  // refreshLiveStatus：第一次讀取失敗 → whisperFailed、排重試；之後成功但沒有 whisper → 不再重讀
  const nodes = whisperNodes();
  const timers = [];
  let mode = 'fail';
  const state = { settings: config.toPublicSettings(config.defaultConfig()), page: 'live', liveStatus: null, plamoStatus: null, whisperStatus: null };
  const env = {
    tk: tkId, t: (k) => k, $: (id) => nodes[id], document: { hidden: false }, state,
    api: async () => { if (mode === 'fail') throw new Error('down'); return { live: {} }; },
    formatApiError: (e) => e.code, renderLivePython() {}, renderLiveFast() {}, renderLiveModel() {}, renderModelOptions() {}, renderLiveAsr() {}, renderModelsPlamo() {},
    setTimeout: (fn, ms) => { timers.push(ms); return timers.length; }, clearTimeout: () => {}, whisperPollTimer: null,
  };
  const src = [...WHISPER_VARS.map(extractVar), ...WHISPER_FNS.map(extractFn), liveRefreshSrc()].join('\n');
  const names = Object.keys(env);
  const f = new Function(...names, `${src}\nreturn { refreshLiveStatus };`)(...names.map((k) => env[k]));
  await f.refreshLiveStatus();
  assert.equal(state.whisperFailed, true);
  assert.deepEqual(timers, [30000], '第一次失敗也重試');
  mode = 'old';
  await f.refreshLiveStatus();
  assert.equal(state.whisperFailed, false);
  assert.deepEqual(timers, [30000], '舊伺服器：不再排');
  assert.equal(nodes['row-live-whisper-state'].hidden, true);
  for (const k of ['live.whisperStopping', 'plamo.stopping']) for (const lang of LANGS) assert.ok(typeof I18N[lang][k] === 'string' && I18N[lang][k].trim(), `${lang} 缺 ${k}`);
});

test('Codex#2 立即釋放的競態：釋放前送出、釋放後才回來的狀態讀取作廢（不把 stopped 蓋回 releasing）；POST 進行中重畫按鈕也一律灰；PLaMo 的立即釋放同樣', async () => {
  const nodes = {
    ...whisperNodes(),
    'sec-m-plamo': { hidden: true }, 'sec-m-plamo-gl': { hidden: true }, 'm-plamo-state': { textContent: '' },
    'm-plamo-release': { disabled: false }, 'm-plamo-reload': { hidden: true }, 'm-plamo-missing': { hidden: true }, 'm-plamo-gl-text': { value: '', dataset: {} },
  };
  const pending = [];
  const base = { releaseInMs: null, inUse: false, errorCode: null };
  const state = { settings: config.toPublicSettings(config.defaultConfig()), page: 'live', liveStatus: null, plamoStatus: null, whisperStatus: { ...base, state: 'releasing', releaseInMs: 9000 } };
  const env = {
    tk: tkId, t: (k) => k, msg: (k) => k, $: (id) => nodes[id], document: { hidden: false }, state,
    api: (m, p) => new Promise((resolve) => { pending.push({ m, p, resolve }); }),
    formatApiError: (e) => e.code, renderLivePython() {}, renderLiveFast() {}, renderLiveModel() {}, renderModelOptions() {}, renderLiveAsr() {}, setStatus() {}, setErrorStatus() {},
    setTimeout: () => 0, clearTimeout: () => {}, whisperPollTimer: null, plamoPollTimer: null,
  };
  const plamoFns = ['lv', 'plamoFilesFound', 'plamoFound', 'glossaryToText', 'syncGlossary', 'plamoBlockedKey', 'plamoStateText', 'plamoCanRelease', 'renderModelsPlamo'];
  const src = [...WHISPER_VARS.map(extractVar), extractVar('PLAMO_POLL_MS'), extractVar('PLAMO_IDLE_POLL_MS'), extractVar('PLAMO_STOPPED_POLL_MS'), ...WHISPER_FNS.map(extractFn), ...plamoFns.map(extractFn),
    liveRefreshSrc(), extractAsyncFn('releaseWhisperNow'), extractAsyncFn('releasePlamoNow')].join('\n');
  const names = Object.keys(env);
  const f = new Function(...names, `${src}\nreturn { refreshLiveStatus, releaseWhisperNow, releasePlamoNow, renderLiveWhisper, renderModelsPlamo };`)(...names.map((k) => env[k]));
  const tick = () => new Promise((r) => setImmediate(r));
  // 語音辨識
  const stale = f.refreshLiveStatus();                // 釋放前送出的讀取（伺服器回的會是 releasing）
  const rel = f.releaseWhisperNow();
  assert.deepEqual(pending.map((x) => `${x.m} ${x.p}`), ['GET /api/status', 'POST /api/whisper/release']);
  assert.equal(nodes['live-whisper-release'].disabled, true);
  f.renderLiveWhisper();
  assert.equal(nodes['live-whisper-release'].disabled, true, 'POST 進行中重畫也灰');
  pending[1].resolve({ ok: true, whisper: { ...base, state: 'stopped' } });
  await tick();
  assert.equal(pending.length, 3, '釋放後重讀');
  pending[0].resolve({ live: {}, whisper: { ...base, state: 'releasing', releaseInMs: 8000 } });
  await stale;
  assert.equal(state.whisperStatus.state, 'stopped', '舊的讀取作廢：不蓋回 releasing');
  assert.equal(nodes['live-whisper-release'].disabled, true);
  pending[2].resolve({ live: {}, whisper: { ...base, state: 'stopped' } });
  await rel;
  assert.equal(state.whisperStatus.state, 'stopped');
  assert.equal(nodes['live-whisper-release'].disabled, true);
  // PLaMo
  pending.length = 0;
  state.page = 'models';
  state.plamoStatus = { ...base, state: 'releasing', releaseInMs: 9000, features: [], serverFound: true, modelFound: true };
  f.renderModelsPlamo();
  assert.equal(nodes['m-plamo-release'].disabled, false);
  const staleP = f.refreshLiveStatus();
  const relP = f.releasePlamoNow();
  assert.deepEqual(pending.map((x) => `${x.m} ${x.p}`), ['GET /api/status', 'POST /api/plamo/release']);
  f.renderModelsPlamo();
  assert.equal(nodes['m-plamo-release'].disabled, true, 'PLaMo：POST 進行中重畫也灰');
  pending[1].resolve({ ok: true, plamo: { ...base, state: 'stopped', features: [] } });
  await tick();
  pending[0].resolve({ live: {}, plamo: { ...base, state: 'releasing', releaseInMs: 8000, features: [], serverFound: true, modelFound: true } });
  await staleP;
  assert.equal(state.plamoStatus.state, 'stopped', 'PLaMo：舊的讀取作廢');
  assert.equal(nodes['m-plamo-release'].disabled, true);
  pending[2].resolve({ live: {}, plamo: { ...base, state: 'stopped', features: [], serverFound: true, modelFound: true } });
  await relP;
  assert.equal(nodes['m-plamo-release'].disabled, true);
});

// ---------------------------------------------------------------------------
// 直播字幕的辨識引擎（plans/imt-lite-live-haas.md 階段 2）：live.asrEngine＝whisper｜haas。
// A76=b：Haas 沒開就停下來顯示錯誤、不自動改用 Whisper；A77=b：非日文直播照設定走；
// A79=a：live.haasUrl／live.haasModel 設定頁只顯示（來源是 /api/status 的 haas）、不能改。
// ---------------------------------------------------------------------------

const ASR_UI_KEYS = ['live.asrTitle', 'live.asrDesc', 'live.asrHaas', 'live.asrHaasDesc', 'live.asrHaasOk', 'live.asrHaasDown',
  'live.asrHaasNoModel', 'live.asrHaasUnknown', 'live.asrHaasLocked',
  // 伺服器自己開關 Haas-ja（plans/yakuru-components-memory.md A133）
  'live.asrHaasNotInstalled', 'live.asrHaasReady', 'live.asrHaasStarting', 'live.asrHaasReleasing', 'live.asrHaasIdle', 'live.asrHaasError',
  'live.asrHaasMissing', 'live.asrHaasRestart', 'live.asrHaasManaged', 'gate.haas', 'gate.goInstall'];
// 語音辨識合併下拉（plans/imt-lite-live-caption-ux.md 包 1b）拿掉的鍵：原本「辨識引擎」與「語音辨識模型」兩列各自的標題、說明、選項
const ASR_DELETED_KEYS = ['live.whisperTitle', 'live.whisperDesc', 'live.whisperDescHaas', 'live.asrWhisper'];
const ASR_FNS = ['liveAvailable', 'lv', 'liveAsrOptions', 'liveAsrValue', 'haasStateText', 'renderLiveAsr', 'haasMode', 'haasShowsAddress', 'haasGateOff',
  'compAvailable', 'vramModels'];
const ASR_VARS = ['LIVE_ASR_NAMES'];

test('辨識引擎（Haas）：字典三語都有新鍵、佔位符一致；live.asrEngine 有 field.* 與 detail.*；err.HAAS_* 有說明；文案白話寫明只懂日文、裝好元件就自己開關（不用自己開程式、切回 Whisper 也會自動關）、主說明不提 config.json 與指令；位址只能改 config.json 與原因', () => {
  for (const k of ASR_UI_KEYS) for (const lang of LANGS) assert.ok(typeof I18N[lang][k] === 'string' && I18N[lang][k].trim(), `${lang} 缺 ${k}`);
  for (const lang of LANGS) {
    const d = I18N[lang];
    assert.deepEqual(placeholders(d['live.asrHaasDown']), ['{url}'], `${lang} live.asrHaasDown`);
    assert.deepEqual(placeholders(d['live.asrHaasNoModel']), ['{model}'], `${lang} live.asrHaasNoModel`);
    assert.deepEqual(placeholders(d['live.asrHaasReleasing']), ['{sec}'], `${lang} live.asrHaasReleasing`);
    for (const k of ['live.asrTitle', 'live.asrDesc', 'live.asrHaas', 'live.asrHaasOk', 'live.asrHaasUnknown', 'live.asrHaasDesc', 'live.asrHaasLocked', 'live.asrHaasNotInstalled',
      'live.asrHaasReady', 'live.asrHaasStarting', 'live.asrHaasIdle', 'live.asrHaasError', 'live.asrHaasMissing', 'live.asrHaasRestart', 'live.asrHaasManaged', 'gate.haas']) assert.deepEqual(placeholders(d[k]), [], `${lang} ${k}`);
    for (const code of ['HAAS_UNAVAILABLE', 'HAAS_MODEL_MISSING', 'HAAS_PORT_IN_USE', 'HAAS_MODEL_MISMATCH', 'HAAS_START_FAILED', 'HAAS_CRASHED', 'HAAS_NOT_WANTED']) {
      assert.ok(typeof d[`err.${code}`] === 'string' && d[`err.${code}`].trim(), `${lang} 缺 err.${code}`);
    }
    // 主說明白話：不寫指令、不寫設定檔（config.json 只在「你自己開的 speech」那幾行小字提）
    assert.doesNotMatch(d['live.asrHaasDesc'], /speech|config\.json|serve|haasUrl/, `${lang} live.asrHaasDesc 不寫指令與設定檔`);
    assert.ok(d['live.asrHaasDesc'].includes('Whisper'), `${lang} 寫明切回 Whisper`);
    assert.ok(d['gate.haas'].includes('Haas-ja'), `${lang} gate.haas`);
    for (const code of ['HAAS_PORT_IN_USE', 'HAAS_START_FAILED', 'HAAS_CRASHED']) assert.ok(d[`err.${code}`].includes(d['live.asrHaasRestart']), `${lang} err.${code} 指向「${d['live.asrHaasRestart']}」按鈕`);
    assert.ok(d['live.asrHaasLocked'].includes('config.json') && d['live.asrHaasLocked'].includes('live.haasUrl') && d['live.asrHaasLocked'].includes('live.haasModel'), `${lang} live.asrHaasLocked`);
    assert.ok(d['live.asrHaasLocked'].includes(d['conn.tokenTitle']) || d['live.asrHaasLocked'].toLowerCase().includes(d['conn.tokenTitle'].toLowerCase()), `${lang} live.asrHaasLocked 寫明原因（${d['conn.tokenTitle']}）`);
    assert.ok(d['err.HAAS_UNAVAILABLE'].includes('speech serve') && d['err.HAAS_UNAVAILABLE'].includes('Whisper'), `${lang} err.HAAS_UNAVAILABLE 寫出兩條出路`);
    assert.ok(d['err.HAAS_MODEL_MISSING'].includes('speech serve'), `${lang} err.HAAS_MODEL_MISSING`);
  }
  const want = {
    'zh-TW': { only: /只聽得懂日文/, garbled: /亂七八糟的日文/, auto: /自己開關它/, noStart: /不用另外開任何程式/, autoOff: /自動關掉/, why: /別的連接埠/ },
    en: { only: /only Japanese/, garbled: /garbled Japanese/, auto: /turns it on and off by itself/, noStart: /don't need to start anything else/, autoOff: /turns off on its own/, why: /another port/ },
    ja: { only: /日本語しか聞き取れません/, garbled: /でたらめな日本語/, auto: /自動で起動・終了/, noStart: /ほかに何かを起動する必要はありません/, autoOff: /自動的に終了/, why: /別のポート/ },
  };
  for (const lang of LANGS) {
    const d = I18N[lang];
    for (const k of ['only', 'garbled', 'autoOff']) assert.match(d['live.asrHaasDesc'], want[lang][k], `${lang} live.asrHaasDesc：${k}`);
    // 「裝好元件會自己開關、不用另外開程式」不寫在注意事項（沒裝時 gate.haas 已說、裝了時 live.asrHaasManaged 說），免得同一件事講兩次
    for (const k of ['auto', 'noStart']) {
      assert.doesNotMatch(d['live.asrHaasDesc'], want[lang][k], `${lang} live.asrHaasDesc 不重複：${k}`);
      assert.match(d['live.asrHaasManaged'], want[lang][k], `${lang} live.asrHaasManaged：${k}`);
    }
    assert.match(d['gate.haas'], want[lang].auto, `${lang} gate.haas 說明裝好會自己開關`);
    assert.match(d['live.asrHaasLocked'], want[lang].why, `${lang} live.asrHaasLocked 寫明為什麼不開放`);
  }
  for (const p of ['live.asrEngine']) {
    assert.ok(KEYS.includes(`field.${p}`), `缺 field.${p}`);
    assert.ok(KEYS.includes(`detail.${p}`), `缺 detail.${p}`);
  }
  const pub = config.toPublicSettings(config.defaultConfig()).live;
  assert.equal(pub.asrEngine, 'whisper', '預設仍是 Whisper');
  assert.ok(!('haasUrl' in pub) && !('haasModel' in pub), 'Haas 的位址與模型名不在設定頁看得到的設定裡');
  const env = { I18N, uiLang: 'zh-TW', hasOwn: (o, k) => Object.prototype.hasOwnProperty.call(o, k) };
  const formatDetail = run({ fns: ['hasKey', 't', 'fieldLabel', 'formatDetail'], env }, 'formatDetail');
  assert.equal(formatDetail({ path: 'live.asrEngine', message: 'x' }), `${I18N['zh-TW']['field.live.asrEngine']}：${I18N['zh-TW']['detail.live.asrEngine']}`);
});

// 語音辨識合併下拉（plans/imt-lite-live-caption-ux.md 包 1b）：原本「辨識引擎」與「語音辨識模型」兩列併成一個下拉。
// 底層鍵不變：選 Whisper 某個大小＝live.asrEngine 'whisper'＋live.whisperModel；選 Haas＝live.asrEngine 'haas'（whisperModel 不動，切回時用）；
// 舊伺服器沒有 live.asrEngine → 只列 Whisper、只送 whisperModel
const asrWithEngine = (v, extra = {}) => config.toPublicSettings(config.deepMerge(config.defaultConfig(), { live: { asrEngine: v, ...extra } }));
const ASR_WHISPER_OPTS = config.WHISPER_MODELS.map((m) => [m, '<ai.tagged>']);

test('語音辨識合併下拉：選項（新伺服器＝Whisper 各大小＋Haas-ja；舊伺服器只有 Whisper）、值（選 Haas 顯示 Haas，否則顯示 Whisper 大小）', () => {
  const T = run({ fns: ['liveAvailable', 'lv', 'liveAsrOptions', 'liveAsrValue'], vars: ['LIVE_WHISPER_MODELS', ...ASR_VARS], env: { tk: tkId, t: (k) => `<${k}>` } },
    '{ LIVE_ASR_NAMES, liveAsrOptions, liveAsrValue }');
  assert.deepEqual(Object.keys(T.LIVE_ASR_NAMES).sort(), [...config.LIVE_ASR_ENGINES].sort(), '每個引擎都有顯示名稱');
  assert.deepEqual([...config.LIVE_ASR_ENGINES], ['whisper', 'haas'], '伺服器多了引擎要回來改合併下拉');
  const opts = (s) => T.liveAsrOptions(s).map((o) => [o.value, o.label]);
  // 新伺服器：Whisper 的大小照 config.js 的 WHISPER_MODELS 順序，Haas-ja 在最後
  assert.deepEqual(opts(asrWithEngine('whisper')), [...ASR_WHISPER_OPTS, ['haas', '<live.asrHaas>']]);
  assert.deepEqual(opts(asrWithEngine('haas')), [...ASR_WHISPER_OPTS, ['haas', '<live.asrHaas>']]);
  // 舊伺服器（live 沒有 asrEngine）、設定還沒讀到：只有 Whisper
  for (const old of [livePublic(), null, { general: {} }]) assert.deepEqual(opts(old), ASR_WHISPER_OPTS, JSON.stringify(old));
  // 值
  assert.equal(T.liveAsrValue(asrWithEngine('whisper', { whisperModel: 'medium' })), 'medium');
  assert.equal(T.liveAsrValue(asrWithEngine('haas', { whisperModel: 'medium' })), 'haas', '選 Haas：顯示 Haas（whisperModel 留著不顯示）');
  assert.equal(T.liveAsrValue(config.toPublicSettings(config.defaultConfig())), 'large-v3-turbo', '預設');
  assert.equal(T.liveAsrValue(livePublic()), 'medium', '舊伺服器：顯示 whisperModel');
});

test('語音辨識合併下拉的短標：Whisper 四個大小都有說明、不在表裡的大小只有名稱（不加冒號）；按鈕用短名（名稱＋記憶體）；Haas-ja 沒裝也有說明、仍不能選；三語', () => {
  const vt = { 'whisper:large-v3-turbo': { mb: 2662 }, 'whisper:medium': { mb: 2048 }, 'haas:ja': { mb: 1024 } };
  const want = {
    'zh-TW': ['Whisper large-v3-turbo：快，偶爾聽錯', 'Haas-ja：更快，較準，只有日文', 'Haas-ja（未安裝）', '・約 2.6 GB', 'Whisper medium：慢，較常聽錯', 'Whisper small：快，常聽錯', 'Whisper large-v3：慢，偶爾聽錯'],
    en: ['Whisper large-v3-turbo: fast, some mistakes', 'Haas-ja: faster, more accurate, Japanese only', 'Haas-ja (not installed)', ' · about 2.6 GB', 'Whisper medium: slow, more mistakes', 'Whisper small: fast, many mistakes', 'Whisper large-v3: slow, some mistakes'],
    ja: ['Whisper large-v3-turbo：速い・聞き間違いあり', 'Haas-ja：より速い・より正確・日本語のみ', 'Haas-ja（未インストール）', '・約 2.6 GB', 'Whisper medium：遅い・聞き間違いやや多い', 'Whisper small：速い・聞き間違い多い', 'Whisper large-v3：遅い・聞き間違いあり'],
  };
  for (const [lang, [turbo, haas, missing, gb, medium, small, large]] of Object.entries(want)) {
    const t = (k, vars) => { assert.ok(k in I18N[lang], `${lang} ${k}`); return I18N[lang][k].replace(/\{(\w+)\}/g, (m, n) => (vars && n in vars ? String(vars[n]) : m)); };
    const T = run({ fns: ['liveAvailable', 'lv', 'liveAsrOptions'], vars: ['LIVE_WHISPER_MODELS', ...ASR_VARS], env: { tk: tkId, t } }, '{ liveAsrOptions }');
    const fresh = config.toPublicSettings(config.defaultConfig());
    const list = T.liveAsrOptions(fresh, { vt });
    assert.deepEqual(list.map((o) => o.value), ['large-v3-turbo', 'large-v3', 'medium', 'small', 'haas'], lang);
    assert.equal(list[0].label, turbo + gb, lang);
    assert.equal(list[0].short, `Whisper large-v3-turbo${gb}`, lang);
    assert.deepEqual([list[1].label, list[1].short], [large, 'Whisper large-v3'], `${lang}：沒估計`);
    const sizeOf = (n) => t('vram.optSuffix', { gb: n });
    assert.deepEqual([list[2].label, list[2].short], [medium + sizeOf('2.0'), `Whisper medium${sizeOf('2.0')}`], lang);
    assert.deepEqual([list[3].label, list[3].short], [small, 'Whisper small'], `${lang}：沒估計`);
    assert.equal(list[4].label, haas + sizeOf('1.0'), lang);
    assert.equal(list[4].short, `Haas-ja${sizeOf('1.0')}`, lang);
    const off = T.liveAsrOptions(fresh, { vt, haasOff: true })[4];
    assert.deepEqual(off, { value: 'haas', label: haas + missing.slice('Haas-ja'.length), short: missing, disabled: true }, lang);
    assert.doesNotMatch(JSON.stringify([list, off]), /undefined/, lang);
    assert.equal(T.liveAsrOptions(fresh)[0].label, turbo, `${lang} 沒有估計表`);
    assert.deepEqual(T.liveAsrOptions(livePublic()).map((o) => o.value), ['large-v3-turbo', 'large-v3', 'medium', 'small'], `${lang} 舊伺服器`);
    // 短標表裡沒有的大小：只有名稱＋記憶體、不加冒號，按鈕不另給短名
    const U = run({ fns: ['liveAvailable', 'lv', 'liveAsrOptions'], vars: ASR_VARS, env: { tk: tkId, t, LIVE_WHISPER_MODELS: ['unlisted'] } }, '{ liveAsrOptions }');
    assert.deepEqual(U.liveAsrOptions(livePublic(), { vt: { 'whisper:unlisted': { mb: 1024 } } }), [{ value: 'unlisted', label: `Whisper unlisted${sizeOf('1.0')}` }], lang);
  }
});

test('語音辨識合併下拉：送出——選 Whisper 大小送 asrEngine＋whisperModel、選 Haas 只送 asrEngine、舊伺服器只送 whisperModel，都過得了伺服器驗證；haasUrl／haasModel 任何寫法都不送、也被伺服器拒；切換語言時重畫', () => {
  const T = run({ fns: ['liveAvailable', 'lv', 'liveAsrOptions', 'liveAsrPatch'], vars: ['LIVE_WHISPER_MODELS', ...ASR_VARS], env: { tk: tkId, t: (k) => `<${k}>` } },
    '{ liveAsrOptions, liveAsrPatch }');
  const fresh = config.toPublicSettings(config.defaultConfig());
  const sent = [
    [T.liveAsrPatch('medium', fresh), { live: { asrEngine: 'whisper', whisperModel: 'medium' } }],
    [T.liveAsrPatch('large-v3-turbo', asrWithEngine('haas')), { live: { asrEngine: 'whisper', whisperModel: 'large-v3-turbo' } }],
    [T.liveAsrPatch('haas', fresh), { live: { asrEngine: 'haas' } }],
    [T.liveAsrPatch('small', livePublic()), { live: { whisperModel: 'small' } }],
  ];
  for (const [got, want] of sent) {
    assert.deepEqual(got, want);
    assert.ok(serverAccepts(got), JSON.stringify(got));
  }
  // 每個看得到的選項（新舊伺服器）送出的內容都過得了驗證，而且不帶 haasUrl／haasModel
  for (const s of [fresh, asrWithEngine('haas'), livePublic()]) {
    for (const o of T.liveAsrOptions(s)) {
      const p = T.liveAsrPatch(o.value, s);
      assert.ok(serverAccepts(p), JSON.stringify(p));
      assert.ok(!/haasUrl|haasModel/.test(JSON.stringify(p)), JSON.stringify(p));
      assert.deepEqual(Object.keys(p), ['live']);
    }
  }
  for (const bad of ['auto', '', 'Haas', null, 1]) assert.ok(!serverAccepts({ live: { asrEngine: bad } }), String(bad));
  assert.ok(!serverAccepts({ live: { whisperModel: 'tiny' } }));
  for (const [k, v] of [['haasUrl', 'http://127.0.0.1:8080'], ['haasUrl', 'http://127.0.0.1:9999'], ['haasModel', 'Haas-ja-v1.0'], ['haasModel', 'x']]) {
    assert.ok(!serverAccepts({ live: { [k]: v } }), `${k}=${v}`);
  }
  assert.doesNotMatch(mainCode, /haasUrl|haasModel/, '設定頁的程式不讀寫這兩個鍵（位址與模型名只從 /api/status 的 haas 顯示）');
  assert.match(mainCode, /var ddLiveAsr = createDropdown\(\{[\s\S]{0,120}save\('live', liveAsrPatch\(v, state\.settings\)\)/);
  assert.match(mainCode, /\$\('slot-live-asr'\)\.appendChild\(ddLiveAsr\.el\);/);
  assert.doesNotMatch(mainCode, /ddLiveWhisper|slot-live-whisper|lbl-live-whisper|live-whisper-desc/, '舊的語音辨識模型下拉拿掉了');
  assert.doesNotMatch(extractFn('renderLiveOptions'), /ddLiveAsr/, '選項由 renderLiveAsr() 畫');
  assert.match(extractFn('applyUiLang'), /renderLiveAsr\(\);/, '切換語言時選項文字跟著重畫');
});

test('語音辨識合併下拉：版面——直播分頁只有一列語音辨識（在翻譯模型之後、暫定字幕之前，一直顯示）；Haas 的注意事項、服務狀態、唯讀位址掛在這一列（預設隱藏、沒有可輸入的欄位）；沒有語音辨識模型那一列', () => {
  const card = HTML.slice(HTML.indexOf('id="h-live"'), HTML.indexOf('id="st-live"'));
  const order = ['slot-live-model', 'row-live-asr', 'lbl-live-asr', 'live-asr-haas', 'live-asr-haas-managed', 'live-asr-haas-state', 'live-asr-haas-url', 'live-asr-haas-model', 'slot-live-asr',
    'row-live-interim'].map((id) => card.indexOf(`id="${id}"`));
  assert.ok(order.every((x, i) => x >= 0 && (i === 0 || x > order[i - 1])), JSON.stringify(order));
  assert.doesNotMatch(markupTag('row-live-asr'), /\shidden[\s>]/, '語音辨識列一直顯示（舊伺服器也要選 Whisper 大小）');
  assert.match(markupTag('live-asr-haas'), /\shidden[\s>]/, 'Haas 的三行預設隱藏');
  for (const id of ['lbl-live-whisper', 'slot-live-whisper', 'live-whisper-desc', 'live-whisper-desc-haas']) assert.ok(!HTML.includes(`id="${id}"`), `不再有 ${id}`);
  const row = card.slice(card.indexOf('id="row-live-asr"'), card.indexOf('id="row-live-interim"'));
  assert.doesNotMatch(row, /<input|<textarea|contenteditable/, '位址與模型名唯讀：這一列沒有可輸入的欄位');
  for (const k of ['live.asrTitle', 'live.asrDesc', 'live.asrHaasDesc', 'live.asrHaasManaged', 'live.asrHaasLocked']) assert.ok(row.includes(`data-i18n="${k}"`), k);
  assert.match(markupTag('live-asr-haas-managed'), /\shidden[\s>]/, '「會自己開關」預設隱藏（只有裝了元件才顯示）');
  assert.equal((row.match(/class="imt-row-ctl"/g) || []).length, 1, '只有一個控制項');
  assert.doesNotMatch(HTML, /in-live-haas|in-live-asr/);
});

test('語音辨識合併下拉：renderLiveAsr()——畫選項與值；選 Haas 顯示注意事項、服務狀態（已連上／連不上＋位址／找不到模型＋模型名／還沒讀到）、唯讀的位址與模型名；選 Whisper 或舊伺服器藏起來；設定還沒讀到不設值', () => {
  function scenario(settings, haasStatus, { comp = null, meta = null } = {}) {
    const nodes = {
      'live-asr-haas': { hidden: true }, 'live-asr-haas-state': { textContent: '' },
      'live-asr-haas-url': { textContent: '' }, 'live-asr-haas-model': { textContent: '' },
      'live-asr-haas-gate': { hidden: true }, 'live-asr-haas-ext': { hidden: true }, 'live-asr-haas-restart': { hidden: true, disabled: false },
      'live-asr-haas-managed': { hidden: true },
    };
    const dd = { options: null, value: undefined, setOptions(o) { this.options = o; }, setValue(v) { this.value = v; } };
    const polls = [];
    const env = {
      tk: tkId, t: (k, v) => (v ? `${k}|${JSON.stringify(v)}` : k), state: { settings, haasStatus, comp, meta }, $: (id) => nodes[id], ddLiveAsr: dd,
      formatApiError: (e) => `err:${e.code}`, scheduleHaasPoll: (on) => polls.push(on),
    };
    run({ fns: ASR_FNS, vars: ['LIVE_WHISPER_MODELS', ...ASR_VARS], env }, 'renderLiveAsr()');
    return { nodes, dd, polls, values: dd.options.map((o) => o.value), disabled: dd.options.filter((o) => o.disabled).map((o) => o.value) };
  }
  const ok = { url: 'http://127.0.0.1:8080', model: 'Haas-ja-v1.0', reachable: true, modelFound: true };
  const whisperVals = [...config.WHISPER_MODELS];
  // 舊伺服器（live 沒有 asrEngine）：只有 Whisper、值＝whisperModel、Haas 三行藏著
  let r = scenario(livePublic(), ok);
  assert.deepEqual([r.values, r.dd.value, r.nodes['live-asr-haas'].hidden], [whisperVals, 'medium', true]);
  // 沒有 live、設定還沒讀到：只畫選項、不設值
  for (const none of [{ general: {} }, null]) {
    r = scenario(none, ok);
    assert.equal(r.dd.value, undefined, JSON.stringify(none));
    assert.equal(r.nodes['live-asr-haas'].hidden, true);
  }
  // Whisper：值＝大小，Haas 三行藏著、不畫狀態
  r = scenario(asrWithEngine('whisper', { whisperModel: 'small' }), null);
  assert.deepEqual([r.values, r.dd.value, r.nodes['live-asr-haas'].hidden], [[...whisperVals, 'haas'], 'small', true]);
  assert.equal(r.nodes['live-asr-haas-state'].textContent, '', '沒選 Haas 不畫狀態');
  // Haas：四種狀態
  r = scenario(asrWithEngine('haas', { whisperModel: 'small' }), ok);
  assert.deepEqual([r.values, r.dd.value, r.nodes['live-asr-haas'].hidden], [[...whisperVals, 'haas'], 'haas', false]);
  assert.deepEqual([r.nodes['live-asr-haas-state'].textContent, r.nodes['live-asr-haas-url'].textContent, r.nodes['live-asr-haas-model'].textContent],
    ['live.asrHaasOk', 'http://127.0.0.1:8080', 'Haas-ja-v1.0']);
  r = scenario(asrWithEngine('haas'), { ...ok, reachable: false, modelFound: false });
  assert.equal(r.nodes['live-asr-haas-state'].textContent, 'live.asrHaasDown|{"url":"http://127.0.0.1:8080"}');
  r = scenario(asrWithEngine('haas'), { ...ok, modelFound: false });
  assert.equal(r.nodes['live-asr-haas-state'].textContent, 'live.asrHaasNoModel|{"model":"Haas-ja-v1.0"}');
  for (const none of [null, undefined, {}, { url: 'http://127.0.0.1:8080' }]) {
    r = scenario(asrWithEngine('haas'), none);
    assert.equal(r.nodes['live-asr-haas-state'].textContent, 'live.asrHaasUnknown', JSON.stringify(none));
    assert.equal(r.nodes['live-asr-haas-model'].textContent, '—');
  }
  // 舊伺服器的 haas（沒有 host）＝使用者自己開的：位址那幾行顯示、沒有「重新啟動」
  r = scenario(asrWithEngine('haas'), ok);
  assert.deepEqual([r.nodes['live-asr-haas-ext'].hidden, r.nodes['live-asr-haas-restart'].hidden, r.nodes['live-asr-haas-gate'].hidden], [false, true, true]);
  assert.equal(r.nodes['live-asr-haas-managed'].hidden, true, '自己開的：不寫「會自己開關」');
  assert.deepEqual(r.polls, [true]);
  // 伺服器自己開關（A133）：狀態一行照 host；位址那幾行藏著（不用看位址）
  const managed = (host, extra = {}) => ({ ...ok, reachable: false, modelFound: false, installed: true, host: { errorCode: null, releaseInMs: null, ...host }, ...extra });
  const cases = [
    [{ state: 'ready' }, 'live.asrHaasReady', true, true],
    [{ state: 'starting' }, 'live.asrHaasStarting', true, true],
    [{ state: 'releasing', releaseInMs: 4200 }, 'live.asrHaasReleasing|{"sec":5}', true, true],
    [{ state: 'stopped' }, 'live.asrHaasIdle', true, true],
    [{ state: 'error', errorCode: 'HAAS_CRASHED' }, 'live.asrHaasError' + 'iso.sep' + 'err:HAAS_CRASHED', true, false],
    [{ state: 'error', errorCode: 'HAAS_START_FAILED' }, 'live.asrHaasError' + 'iso.sep' + 'err:HAAS_START_FAILED', true, false],
    // 埠被占用、模型名對不上：要改 config.json 或關掉占用的程式，位址那幾行跟著顯示
    [{ state: 'error', errorCode: 'HAAS_PORT_IN_USE' }, 'live.asrHaasError' + 'iso.sep' + 'err:HAAS_PORT_IN_USE', false, false],
    [{ state: 'error', errorCode: 'HAAS_MODEL_MISMATCH' }, 'live.asrHaasError' + 'iso.sep' + 'err:HAAS_MODEL_MISMATCH', false, false],
  ];
  for (const [host, text, extHidden, restartHidden] of cases) {
    r = scenario(asrWithEngine('haas'), managed(host), { comp: compList({ 'haas-ja': 'installed' }) });
    assert.deepEqual([r.nodes['live-asr-haas-state'].textContent, r.nodes['live-asr-haas-ext'].hidden, r.nodes['live-asr-haas-restart'].hidden, r.nodes['live-asr-haas-gate'].hidden, r.disabled],
      [text, extHidden, restartHidden, true, []], JSON.stringify(host));
    assert.equal(r.nodes['live-asr-haas-managed'].hidden, false, '裝了元件：顯示「會自己開關」 ' + JSON.stringify(host));
  }
  // 裝了元件但埠上是使用者自己開的 speech（host external）＝自己開的：照舊顯示位址
  r = scenario(asrWithEngine('haas'), managed({ state: 'external' }, { reachable: true, modelFound: true }));
  assert.deepEqual([r.nodes['live-asr-haas-state'].textContent, r.nodes['live-asr-haas-ext'].hidden, r.nodes['live-asr-haas-restart'].hidden, r.nodes['live-asr-haas-managed'].hidden], ['live.asrHaasOk', false, true, true]);
  // 沒裝元件、也沒有自己開的服務：選項變灰＋「去安裝」那一行；已經選了 Haas 的狀態寫「還沒安裝」、不顯示位址
  const missing = { ...ok, reachable: false, modelFound: false, installed: false, host: { state: 'missing', errorCode: null, releaseInMs: null } };
  r = scenario(asrWithEngine('haas'), missing, { comp: compList({ 'haas-ja': 'missing' }) });
  assert.deepEqual([r.nodes['live-asr-haas-state'].textContent, r.nodes['live-asr-haas-ext'].hidden, r.nodes['live-asr-haas-gate'].hidden, r.disabled, r.dd.value],
    ['live.asrHaasMissing', true, false, ['haas'], 'haas']);
  assert.equal(r.nodes['live-asr-haas-managed'].hidden, true, '沒裝：「會自己開關」由 gate.haas 那一行說，不重複');
  assert.equal(r.dd.options.find((o) => o.value === 'haas').label, 'live.asrHaasNotInstalled');
  r = scenario(asrWithEngine('whisper', { whisperModel: 'small' }), missing, { comp: compList({ 'haas-ja': 'missing' }) });
  assert.deepEqual([r.nodes['live-asr-haas-gate'].hidden, r.nodes['live-asr-haas'].hidden, r.disabled, r.polls], [false, true, ['haas'], [false]]);
  // 沒裝元件但探到使用者自己開的服務：不擋（舊用法照舊）
  r = scenario(asrWithEngine('whisper'), { ...missing, reachable: true, modelFound: true }, { comp: compList({ 'haas-ja': 'missing' }) });
  assert.deepEqual([r.nodes['live-asr-haas-gate'].hidden, r.disabled], [true, []]);
  // 還沒讀到元件清單、元件功能停用：不擋
  for (const comp of [null, { manifestError: { code: 'NO_ROOT' } }]) {
    r = scenario(asrWithEngine('whisper'), missing, { comp });
    assert.deepEqual([r.nodes['live-asr-haas-gate'].hidden, r.disabled], [true, []], JSON.stringify(comp));
  }
  r = scenario(asrWithEngine('haas'), missing, { comp: { manifestError: { code: 'NO_ROOT' } } });
  assert.deepEqual([r.nodes['live-asr-haas-state'].textContent, r.nodes['live-asr-haas-ext'].hidden], ['live.asrHaasDown|{"url":"http://127.0.0.1:8080"}', false], '元件功能停用＝只能用自己開的');
  // 舊伺服器沒有 live.asrEngine：不畫 Haas 也不擋
  r = scenario(livePublic(), missing, { comp: compList({ 'haas-ja': 'missing' }) });
  assert.deepEqual([r.nodes['live-asr-haas-gate'].hidden, r.values.includes('haas')], [true, false]);
  // 顯示卡記憶體估計加在選項後面（meta.vram）
  r = scenario(asrWithEngine('whisper'), ok, { meta: { vram: { models: { 'whisper:small': { mb: 1024 }, 'haas:ja': { mb: 2048 } } } } });
  assert.equal(r.dd.options.find((o) => o.value === 'small').label, 'ai.tagged|{"model":"Whisper small","tag":"live.asrTagSmall"}' + 'vram.optSuffix|{"gb":"1.0"}');
  assert.equal(r.dd.options.find((o) => o.value === 'haas').label, 'live.asrHaas' + 'vram.optSuffix|{"gb":"2.0"}');
  assert.equal(r.dd.options.find((o) => o.value === 'medium').label, 'ai.tagged|{"model":"Whisper medium","tag":"live.asrTagMedium"}', '表裡沒有的不加');
  // 位址與模型名只用 textContent 寫進畫面
  assert.doesNotMatch(extractFn('renderLiveAsr'), /innerHTML|setAttribute/);
});

test('Haas-ja 狀態輪詢：只在伺服器自己開的正在啟動、倒數或停止中，而且在直播分頁、分頁看得到時才排下一次（WHISPER_POLL_MS）；其他情況清掉', () => {
  function sched(haas, h, { page = 'live', hidden = false } = {}) {
    const timers = [];
    const cleared = [];
    const env = {
      state: { haasStatus: h, page, comp: null }, document: { hidden }, WHISPER_POLL_MS: 1500, refreshLiveStatus() {},
      setTimeout: (fn, ms) => { timers.push(ms); return timers.length; }, clearTimeout: (x) => cleared.push(x),
    };
    run({ fns: ['haasMode', 'scheduleHaasPoll'], vars: ['haasPollTimer'], env }, 'scheduleHaasPoll(' + JSON.stringify(haas) + ')');
    return { timers, cleared };
  }
  const managed = (state) => ({ url: 'u', model: 'm', reachable: false, modelFound: false, installed: true, host: { state, errorCode: null, releaseInMs: null } });
  for (const st of ['starting', 'releasing', 'stopping']) assert.deepEqual(sched(true, managed(st)).timers, [1500], st);
  for (const st of ['ready', 'stopped', 'error', 'external']) assert.deepEqual(sched(true, managed(st)).timers, [], st);
  assert.deepEqual(sched(false, managed('starting')).timers, [], '沒選 Haas');
  assert.deepEqual(sched(true, managed('starting'), { page: 'models' }).timers, [], '不在直播分頁');
  assert.deepEqual(sched(true, managed('starting'), { hidden: true }).timers, [], '分頁看不到');
  assert.deepEqual(sched(true, { url: 'u', model: 'm', reachable: true, modelFound: true }).timers, [], '自己開的不輪詢');
  assert.match(extractFn('renderLiveAsr'), /scheduleHaasPoll\(haas\);/);
  assert.match(mainCode, /async function restartHaasNow\(\) \{[\s\S]{0,200}api\('POST', '\/api\/haas\/restart', \{\}\)/);
  assert.match(mainCode, /\$\('live-asr-haas-restart'\)\.addEventListener\('click', restartHaasNow\);/);
});

test('語音辨識合併下拉：字典——拿掉的鍵三語都不存在；驗證錯誤用的 field.*／detail.* 保留；標題三語是「語音辨識」；說明合併重寫（Whisper 多國語言、大小與顯示卡記憶體、要先下載、Haas-ja 只有日文較快、改了馬上生效：開著的字幕會停下來重新載入），不寫「辨識引擎」與產品名', () => {
  for (const k of ASR_DELETED_KEYS) for (const lang of LANGS) assert.ok(!(k in I18N[lang]), `${lang} 還有 ${k}`);
  for (const k of ['field.live.asrEngine', 'detail.live.asrEngine', 'field.live.whisperModel', 'detail.live.whisperModel']) for (const lang of LANGS) assert.ok(I18N[lang][k], `${lang} 保留 ${k}`);
  const title = { 'zh-TW': '語音辨識', en: 'Speech recognition', ja: '音声認識' };
  // 伺服器實際行為（live.js onSettingsChange → live-whisper.js onConfigChange）：whisperModel／asrEngine 一改就停掉辨識程式，
  // 字幕正開著就馬上用新設定重開（載入完才再收音訊）；沒開著就等下次開始。所以說明寫「馬上生效」，不寫「下次開始時」
  const want = {
    'zh-TW': [/Whisper/, /多國語言/, /建議用 large-v3-turbo/, /越大越吃顯示卡記憶體/, /下載/, /Haas-ja/, /只聽得懂日文/, /馬上生效/, /重新載入/],
    en: [/Whisper/, /many languages/, /large-v3-turbo is recommended/, /bigger sizes use more graphics memory/, /download/, /Haas-ja/, /only Japanese/, /right away/, /reload/],
    ja: [/Whisper/, /多くの言語/, /おすすめは large-v3-turbo/, /大きいほどグラフィックメモリを多く/, /ダウンロード/, /Haas-ja/, /日本語だけ/, /すぐに反映/, /読み込み直/],
  };
  const nextTime = { 'zh-TW': /下次開始/, en: /next time/i, ja: /次に/ };
  const engine = { 'zh-TW': /辨識引擎|引擎/, en: /engine/i, ja: /エンジン/ };
  for (const lang of LANGS) {
    const d = I18N[lang];
    assert.equal(d['live.asrTitle'], title[lang], `${lang} live.asrTitle`);
    for (const re of want[lang]) assert.match(d['live.asrDesc'], re, `${lang} live.asrDesc ${re}`);
    assert.doesNotMatch(d['live.asrDesc'], nextTime[lang], `${lang} live.asrDesc 不寫「下次開始時」（實際是馬上生效）`);
    for (const k of ['live.asrTitle', 'live.asrDesc']) {
      assert.doesNotMatch(d[k], engine[lang], `${lang} ${k} 不寫「引擎」`);
      assert.doesNotMatch(d[k], /Yakuru|yakuru|asrEngine|whisperModel/, `${lang} ${k} 不寫產品名與內部代號`);
    }
    assert.ok(d['live.asrHaas'].includes('Haas-ja'), `${lang} live.asrHaas`);
  }
});

test('語音辨識合併下拉：三語字典沒有任何一句再指向已經不存在的「辨識引擎」那一列；連不上 Haas 的說明指向「直播字幕」分頁的「語音辨識」；驗證錯誤的欄位名和新列標題一致', () => {
  // 「語音辨識模型」本身是一般名詞（模型要先下載、載入失敗等說明照用），不在這裡擋；舊列名當欄位名的 field.live.whisperModel 由下面另外鎖
  const oldName = { 'zh-TW': /辨識引擎/, en: /recognition engine/i, ja: /認識エンジン/ };
  for (const lang of LANGS) {
    const d = I18N[lang];
    const stale = Object.keys(d).filter((k) => oldName[lang].test(d[k]));
    assert.deepEqual(stale, [], `${lang} 還有指向舊列名的句子`);
    // 連不上 Haas：兩條出路——先開 speech serve，或到「直播字幕」分頁把「語音辨識」改成 Whisper 的任一個
    const err = d['err.HAAS_UNAVAILABLE'];
    for (const part of ['speech serve', 'Whisper', d['nav.live'], d['live.asrTitle']]) assert.ok(err.includes(part), `${lang} err.HAAS_UNAVAILABLE 要寫「${part}」`);
    // 驗證錯誤的欄位名：都包含新列標題（大小寫不計）
    for (const k of ['field.live.asrEngine', 'field.live.whisperModel']) {
      assert.ok(d[k].toLowerCase().includes(d['live.asrTitle'].toLowerCase()), `${lang} ${k}「${d[k]}」要包含「${d['live.asrTitle']}」`);
    }
    assert.ok(d['field.live.whisperModel'].includes('Whisper'), `${lang} field.live.whisperModel 寫明是 Whisper 的大小`);
  }
});

test('辨識引擎：讀狀態時存下 /api/status 的 haas（沒有或讀不到 → null）並重畫；renderLive()、切換語言也會重畫；語音辨識狀態列前面標出實際在跑的引擎（舊伺服器沒有 engine 就不標）、HAAS_* 錯誤照字典說明', async () => {
  async function refresh(apiImpl) {
    const state = { haasStatus: 'x' };
    let drawn = 0;
    const env = { state, api: apiImpl, renderLivePython() {}, renderLiveFast() {}, renderLiveModel() {}, renderModelOptions() {}, renderModelsPlamo() {}, renderLiveWhisper() {}, renderLiveAsr: () => { drawn++; } };
    const fn = new Function(...Object.keys(env), `${liveRefreshSrc()}\nreturn refreshLiveStatus;`)(...Object.values(env));
    await fn();
    return { haas: state.haasStatus, drawn };
  }
  const h = { url: 'http://127.0.0.1:8080', model: 'Haas-ja-v1.0', reachable: true, modelFound: true };
  assert.deepEqual(await refresh(async () => ({ live: {}, whisper: {}, haas: h })), { haas: h, drawn: 1 });
  assert.deepEqual(await refresh(async () => ({ live: {}, whisper: {} })), { haas: null, drawn: 1 }, '設定不是 Haas：伺服器不回 haas');
  assert.deepEqual(await refresh(async () => ({ live: {}, haas: 'yes' })), { haas: null, drawn: 1 });
  assert.deepEqual(await refresh(async () => { throw new Error('down'); }), { haas: null, drawn: 1 }, '讀不到：不留舊狀態（畫成「還沒讀到」）');
  assert.match(liveRefreshSrc(), /renderLiveWhisper\(\);\s*renderLiveAsr\(\);/);
  assert.match(extractFn('applyUiLang'), /renderLiveWhisper\(\);\s*renderLiveAsr\(\);/);
  assert.match(extractFn('renderLive'), /renderLiveFast\(\);[^\n]*\n\s*renderLiveAsr\(\);/, '舊伺服器也要走到（把整列藏起來）');
  // 狀態列：實際在跑的引擎
  function stateText(whisperStatus) {
    const nodes = whisperNodes();
    const env = {
      tk: tkId, t: (k, v) => (v ? `${k}|${JSON.stringify(v)}` : k), $: (id) => nodes[id],
      state: { settings: config.toPublicSettings(config.defaultConfig()), whisperStatus, whisperStale: false, page: 'models' }, document: { hidden: false },
      formatApiError: (e) => `err:${e.code}`, refreshLiveStatus: () => {}, setTimeout: () => 0, clearTimeout: () => {}, whisperPollTimer: null,
    };
    run({ fns: WHISPER_FNS, vars: WHISPER_VARS, env }, 'renderLiveWhisper()');
    return nodes['live-whisper-state'].textContent;
  }
  const base = { releaseInMs: null, inUse: false, errorCode: null };
  assert.equal(stateText({ ...base, state: 'loaded', engine: 'haas' }), 'Haas-jaiso.seplive.whisperLoaded');
  assert.equal(stateText({ ...base, state: 'loaded', engine: 'whisper', inUse: true }), 'Whisperiso.seplive.whisperLoadediso.seplive.whisperInUse');
  assert.equal(stateText({ ...base, state: 'stopped', engine: 'haas' }), 'Haas-jaiso.seplive.whisperStopped');
  assert.equal(stateText({ ...base, state: 'error', engine: 'haas', errorCode: 'HAAS_UNAVAILABLE' }), 'Haas-jaiso.seplive.whisperErroriso.seperr:HAAS_UNAVAILABLE');
  for (const none of [undefined, null, 'other', 3]) assert.equal(stateText({ ...base, state: 'loaded', engine: none }), 'live.whisperLoaded', `engine=${none}：不標`);
  // 錯誤代碼真的查得到字典（不是顯示代碼本身）
  for (const lang of LANGS) {
    const env = { I18N, uiLang: lang, hasOwn: (o, k) => Object.prototype.hasOwnProperty.call(o, k) };
    const hasKey = run({ fns: ['hasKey', 't'], env }, 'hasKey');
    for (const code of ['HAAS_UNAVAILABLE', 'HAAS_MODEL_MISSING']) assert.equal(hasKey(`err.${code}`), true, `${lang} err.${code}`);
  }
});

// ---------------------------------------------------------------------------
// 瀏覽與修改網頁翻譯快取（plans/imt-lite-cache-edit.md）
// ---------------------------------------------------------------------------

test('修改快取：區塊預設收合、在快取區塊裡；模型標籤、查詢字串、錯誤訊息；刪掉一筆時計數與分頁位置一起減', () => {
  const fold = markupTag('ce-fold');
  assert.doesNotMatch(fold, /\sopen[\s>]/, '預設收合（展開才載入）');
  const sec = markup.match(/<section aria-labelledby="h-cache">[\s\S]*?<\/section>/)[0];
  for (const id of ['ce-fold', 'ce-q', 'ce-summary', 'ce-list', 'ce-more', 'st-ce']) assert.ok(sec.includes(`id="${id}"`), id);
  assert.equal(attrOf(markupTag('ce-q'), 'maxlength'), '200');

  const { ceModelLabel, ceListQuery } = run({ vars: ['MODEL_LABELS', 'CE_PAGE'], fns: ['ceModelLabel', 'ceListQuery'] }, '{ ceModelLabel, ceListQuery }');
  assert.deepEqual(['haiku', 'sonnet', 'opus', 'plamo', 'google'].map(ceModelLabel), ['Haiku', 'Sonnet', 'Opus', 'PLaMo', 'Google']);
  assert.equal(ceListQuery('', 0), '?limit=50&offset=0');
  assert.equal(ceListQuery('a&b=c', 50), '?limit=50&offset=50&q=a%26b%3Dc', '搜尋字串要編碼');

  const errText = (lang, err) => run({ fns: ['ceErrorText'], env: {
    uiLang: lang, t: (k) => `<${k}>`, serverText: (e) => (e && e.serverMessage) || '', formatApiError: (e) => `fmt:${e.code}`,
  } }, 'ceErrorText')(err);
  const bad = { code: 'INVALID_TRANSLATION', serverMessage: '⟦2⟧…⟦/2⟧ 不見了或重複了' };
  assert.equal(errText('zh-TW', bad), bad.serverMessage, '繁中介面顯示伺服器的固定訊息');
  assert.equal(errText('en', bad), '<ce.badText>');
  assert.equal(errText('ja', bad), '<ce.badText>');
  assert.equal(errText('zh-TW', { code: 'NOT_FOUND' }), '<ce.gone>');
  assert.equal(errText('en', { code: 'NETWORK' }), 'fmt:NETWORK');

  const env = { drawCe() {} };
  const ce = run({ vars: ['ce'], fns: ['ceForget'], env }, '(ce.entries = [{ key: "a" }, { key: "b" }], ce.keys = { a: true, b: true }, ce.total = 7, ce.offset = 2, ce.editing = { key: "a" }, ceForget("a"), ceForget("zz"), ce)');
  assert.deepEqual(ce.entries.map((e) => e.key), ['b']);
  assert.equal(ce.total, 6, '不在列表裡的鍵不重複扣');
  assert.equal(ce.offset, 1);
  assert.equal(ce.editing, null);
  assert.deepEqual(ce.keys, { b: true });
});

test('修改快取：原文與譯文都只經 el()／textContent／value 寫進畫面；api 只打 /api/cache/webpage', () => {
  const row = extractFn('ceRow');
  assert.match(row, /el\('div', 'imt-ce-src', src\)/);
  assert.match(row, /el\('div', 'imt-ce-dst', e\.text\)/);
  const ed = extractFn('ceEditor');
  assert.match(ed, /el\('div', 'imt-ce-full', src\)/);
  assert.match(ed, /ta\.value = ed\.draft;/);
  const calls = [...mainCode.matchAll(/api\(\s*'(GET|PUT|DELETE)',\s*'\/api\/cache\/webpage[^']*'/g)].map((m) => m[1]).sort();
  assert.deepEqual(calls, ['DELETE', 'GET', 'PUT']);
});

// 頁面標題（plans/imt-lite-web-page-title-context.md 步驟 3）：帶 source.pageTitle 的項目在 meta 那行多一段「頁面：<標題>」
test('修改快取：source.pageTitle 是字串時 meta 多一段「頁面：…」（最多 40 個字、多的用…，完整標題放 title 屬性）；三語都有 ce.page；只經 el()／textContent', () => {
  for (const [lang, want] of [['zh-TW', '頁面：{title}'], ['en', 'Page: {title}'], ['ja', 'ページ：{title}']]) {
    assert.equal(I18N[lang]['ce.page'], want, lang);
  }
  // 搜尋框的提示字也說得出能搜頁面標題
  assert.equal(I18N['zh-TW']['ce.search'], '搜尋原文、譯文或頁面標題');
  assert.equal(I18N.en['ce.search'], 'Search original, translation, or page title');
  assert.equal(I18N.ja['ce.search'], '原文・訳文・ページタイトルで検索');
  const { cePageText } = run({ vars: ['CE_PAGE_MAX'], fns: ['cePageText'] }, '{ cePageText }');
  assert.equal(cePageText('ちいかわクリニック'), 'ちいかわクリニック');
  assert.equal(cePageText('あ'.repeat(40)), 'あ'.repeat(40), '剛好 40 個字不截');
  assert.equal(cePageText('あ'.repeat(41)), `${'あ'.repeat(40)}…`);
  assert.equal(cePageText(`${'a'.repeat(39)}😀😀`), `${'a'.repeat(39)}😀…`, '以字（code point）計，不切斷表情符號');
  const row = extractFn('ceRow');
  assert.match(row, /typeof e\.source\.pageTitle === 'string'/);
  assert.match(row, /t\('ce\.page', \{ title: cePageText\(e\.source\.pageTitle\) \}\)/);
  assert.match(row, /setTitle\(page, e\.source\.pageTitle\)/, '完整標題放 title 屬性');
  assert.ok(!/innerHTML/.test(row), '不用 innerHTML');
});

// 抽出主腳本裡的 async function（extractFn 只認一般 function）
function extractAsyncFn(name) {
  const head = `\n  async function ${name}(`;
  const a = mainCode.indexOf(head);
  assert.ok(a >= 0, `找不到 async ${name}()，解析可能壞了`);
  const b = mainCode.indexOf('\n  }\n', a + 1);
  return mainCode.slice(a + 1, b + 4);
}
function ceHarness(apiImpl) {
  const statuses = [];
  const env = {
    api: apiImpl, LOAD_TIMEOUT_MS: 8000, drawCe() {}, t: (k) => k, msg: (k) => () => k, serverText: () => '', formatApiError: (e) => e.code, uiLang: 'en',
    setStatus: (key, kind, text) => statuses.push({ key, kind, text: typeof text === 'function' ? text() : text }),
  };
  const src = [extractVar('CE_PAGE'), extractVar('ce'), extractFn('ceListQuery'), extractFn('ceFind'), extractFn('ceErrorText'), extractFn('ceReportLost'), extractAsyncFn('ceLoad'), extractAsyncFn('ceSave')].join('\n');
  const names = Object.keys(env);
  // eslint-disable-next-line no-new-func
  const api = new Function(...names, `${src}\nreturn { ce, ceLoad, ceSave };`)(...names.map((k) => env[k]));
  return { ...api, statuses };
}

test('修改快取：重新查詢失敗（含別的分頁造成的 SUPERSEDED）不留上一次查詢的列與分頁位置', async () => {
  const replies = [];
  const h = ceHarness(async (method, url) => { const r = replies.shift(); if (r instanceof Error) throw r; return r; });
  replies.push({ entries: [{ key: 'a' }, { key: 'b' }], total: 120 });
  h.ce.q = 'foo';
  await h.ceLoad(true);
  assert.equal(h.ce.offset, 2);
  for (const code of ['REQUEST_TIMEOUT', 'SUPERSEDED']) {
    replies.push(Object.assign(new Error(code), { code }));
    h.ce.q = 'bar';
    await h.ceLoad(true);
    assert.deepEqual(h.ce.entries, [], code);
    assert.equal(h.ce.offset, 0, code);
    assert.equal(h.ce.total, 0, code);
    assert.equal(h.ce.err.code, code, '別的分頁同時在列也要顯示錯誤，不能默默留著空列');
    assert.equal(h.ce.loading, false);
  }
});

test('修改快取：重新查詢後，正在修改的那筆還在結果裡就保留草稿，不在就關掉；送出中換頁也不丟', async () => {
  const replies = [];
  const h = ceHarness(async () => replies.shift());
  replies.push({ entries: [{ key: 'a', text: 'x' }, { key: 'b', text: 'y' }], total: 2 });
  await h.ceLoad(true);
  h.ce.editing = { key: 'b', draft: '草稿', busy: false };
  replies.push({ entries: [{ key: 'b', text: 'y' }], total: 1 });
  await h.ceLoad(true);
  assert.equal(h.ce.editing.draft, '草稿');
  replies.push({ entries: [{ key: 'a', text: 'x' }], total: 1 });
  await h.ceLoad(true);
  assert.equal(h.ce.editing, null);
});

test('修改快取：儲存失敗 → 留著草稿與錯誤；送出後已換到別筆 → 錯誤改由狀態列報', async () => {
  let fail;
  const h = ceHarness(async (method) => { if (method === 'PUT') { await new Promise((r) => setTimeout(r, 5)); throw fail; } return { entries: [{ key: 'a', text: 'x' }, { key: 'b', text: 'y' }], total: 2 }; });
  await h.ceLoad(true);
  fail = Object.assign(new Error(), { code: 'INVALID_TRANSLATION' });
  const ed = { key: 'a', draft: '新譯文', busy: false, err: null };
  h.ce.editing = ed;
  await h.ceSave('a');
  assert.equal(h.ce.editing, ed);
  assert.equal(ed.draft, '新譯文');
  assert.equal(ed.err.code, 'INVALID_TRANSLATION');
  assert.equal(ed.busy, false);
  assert.deepEqual(h.statuses, []);
  const p = h.ceSave('a');
  h.ce.editing = null;   // 送出途中被重新搜尋關掉
  await p;
  assert.deepEqual(h.statuses, [{ key: 'ce', kind: 'error', text: 'ce.badText' }]);
});

// ---------------------------------------------------------------------------
// 環境分頁與可選元件（plans/imt-lite-dist-stage2.md 第 2 包「2b 設定頁與 Claude 可選」）
// ---------------------------------------------------------------------------

const COMPONENTS_SRC = fs.readFileSync(path.join(__dirname, '..', 'components.js'), 'utf8');
const componentsMod = require('../components');

// 只夠 buildCompRow()／renderCompList() 用的假 DOM（元素、文字節點、data-act 查詢、焦點）
function fakeDom() {
  const doc = { activeElement: null };
  class FakeNode {
    constructor(tag) {
      this.tagName = tag; this.children = []; this.attrs = {}; this.dataset = {}; this.className = ''; this._text = '';
      this.listeners = {}; this.style = {}; this.parentNode = null; this.disabled = false; this.hidden = false;
      const self = this;
      const list = () => self.className.split(/\s+/).filter(Boolean);
      this.classList = {
        add: (c) => { if (!list().includes(c)) self.className = [...list(), c].join(' '); },
        remove: (c) => { self.className = list().filter((x) => x !== c).join(' '); },
        contains: (c) => list().includes(c),
        toggle: (c, on) => { if (on === undefined ? !list().includes(c) : on) self.classList.add(c); else self.classList.remove(c); },
      };
    }
    appendChild(n) { if (n.parentNode) n.parentNode._detach(n); n.parentNode = this; this.children.push(n); return n; }
    _detach(n) { this.children = this.children.filter((x) => x !== n); n.parentNode = null; }
    insertBefore(n, ref) {
      if (n.parentNode) n.parentNode._detach(n);
      const i = ref ? this.children.indexOf(ref) : -1;
      n.parentNode = this;
      if (i < 0) this.children.push(n); else this.children.splice(i, 0, n);
      return n;
    }
    replaceChild(n, old) { const i = this.children.indexOf(old); n.parentNode = this; old.parentNode = null; this.children[i] = n; return old; }
    replaceChildren(...nodes) { this.children.forEach((c) => { c.parentNode = null; }); this.children = []; nodes.forEach((n) => this.appendChild(n)); }
    remove() { if (this.parentNode) this.parentNode._detach(this); }
    get firstChild() { return this.children[0] || null; }
    get nextSibling() { if (!this.parentNode) return null; const s = this.parentNode.children; return s[s.indexOf(this) + 1] || null; }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    removeAttribute(k) { delete this.attrs[k]; }
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; }
    addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
    click() { (this.listeners.click || []).forEach((fn) => fn({})); }
    get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
    set textContent(v) { this._text = String(v); this.children = []; }
    focus() { doc.activeElement = this; }
    contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }
    all() { return this.children.flatMap((c) => (c instanceof FakeNode ? [c, ...c.all()] : [])); }
    querySelector(sel) {
      const m = /^\[data-act="([^"]+)"\]$/.exec(sel);
      assert.ok(m, `假 DOM 只認 [data-act="..."]：${sel}`);
      return this.all().find((n) => n.dataset.act === m[1]) || null;
    }
    buttons() { return this.all().filter((n) => n.tagName === 'button'); }
    links() { return this.all().filter((n) => n.tagName === 'a'); }
  }
  doc.createElement = (tag) => new FakeNode(tag);
  doc.createTextNode = (s) => ({ textContent: String(s), parentNode: null });
  return { document: doc, FakeNode };
}

const COMP_VARS = ['COMP_ACTIONS', 'COMP_NAMES', 'COMP_STATUS', 'COMP_PHASES', 'COMP_BLOCKERS', 'COMP_WARNINGS', 'COMP_FEATURES', 'COMP_MANUAL', 'COMP_PLAMO_FILES', 'COMP_VRAM_KEYS', 'COMP_CF_NOTES'];
const COMP_ROW_FNS = ['el', 'hasOwn', 'setTitle', 'formatSize', 'compSize', 'compName', 'compStatusText', 'compBadgeClass', 'compPhaseText', 'compProgressPct', 'compList',
  'compMetaLine', 'compUsesLine', 'compNotes', 'safeHttpsUrl', 'siteName', 'compButton', 'compLinkLine', 'compExtraLine', 'compRowSig', 'buildCompRow', 'updateCompProgress',
  'compRestoreFocus', 'renderCompList', 'vramModels', 'compTakeover', 'compTakeoverLines', 'compElapsedText', 'scheduleCompTick'];
const tVars = (k, vars) => (vars ? `${k}|${JSON.stringify(vars)}` : k);
// 組一個能畫元件列的環境；回傳畫列的函式與假 DOM
function compHarness({ state = {}, calls = [], recheckBusy = false } = {}) {
  const dom = fakeDom();
  const list = dom.document.createElement('div');
  const env = {
    document: dom.document, state: { compBusy: null, compConfirm: null, comp: null, compErr: null, meta: null, ...state }, uiLang: 'zh-TW',
    t: tVars, tk: tkId, formatApiError: (e) => `err:${e.code}`, serverText: () => '', $: (id) => (id === 'comp-list' ? list : null),
    compRows: {}, compPlaceholder: false, compRecheckBusy: recheckBusy,
    compTickTimer: null, setTimeout: (fn, ms) => { calls.push(['timer', ms, fn]); return calls.length; }, clearTimeout() {},
    compSend: (id, action) => calls.push(['send', id, action]),
    compOpenConfirm: (id, action) => calls.push(['open', id, action]),
    compCloseConfirm: (focusBack) => calls.push(['close', focusBack]),
  };
  const src = [...COMP_VARS.map(extractVar), ...COMP_ROW_FNS.map(extractFn)].join('\n');
  const names = Object.keys(env);
  // eslint-disable-next-line no-new-func
  const api = new Function(...names, `${src}\nreturn { buildCompRow, renderCompList, compNotes, compRowSig, scheduleCompTick, rows: () => compRows };`)(...names.map((k) => env[k]));
  return { ...api, env, dom, list, calls };
}
const compBase = (over = {}) => ({
  id: 'python-env', status: 'missing', version: null, availableVersion: null, downloadSize: null, installedSize: null, sourcePage: null, licensePage: null,
  features: ['image', 'live'], deps: [], blockers: [], warnings: [], errorCode: null, effective: { using: 'managed' },
  actions: { install: false, remove: false, cancel: false }, job: null, ...over,
});

test('環境分頁：側欄項目在「更多」群組、伺服器之前，固定顯示（不藏）；分頁一開始隱藏；PAGES 有 env、#env 可以直接進', () => {
  assert.match(markup, /<a class="imt-nav-item" href="#env" data-page="env">/, '側欄有 #env 項目，而且沒有 hidden');
  const group = markup.match(/<div class="imt-nav-group">(?:(?!<div class="imt-nav-group">)[\s\S])*?data-i18n="nav\.groupMore"[\s\S]*?<\/div>/);
  assert.ok(group && group[0].indexOf('href="#env"') >= 0 && group[0].indexOf('href="#env"') < group[0].indexOf('href="#server"'), '在「更多」群組、伺服器上方');
  assert.match(markupTag('page-env'), /\shidden[\s>]/);
  assert.ok(run({ vars: ['PAGES'] }, 'PAGES').includes('env'));
  const { resolvePage } = run({ vars: ['PAGES'], fns: ['subtitlesAvailable', 'floatingBallAvailable', 'selectionAvailable', 'inputAvailable', 'writeAvailable', 'imageAvailable', 'liveAvailable', 'resolvePage'] }, '{ resolvePage }');
  assert.equal(resolvePage('#env', {}), 'env', '舊伺服器（設定沒有新區塊）也進得去');
  assert.equal(resolvePage('#env', null), 'env');
  for (const id of ['env-recheck', 'env-node', 'env-claude', 'env-claude-reason', 'env-gpu', 'env-disk', 'env-notices', 'comp-list', 'st-env', 'st-comp', 'env-claude-banner']) markupTag(id);
  assert.equal(attrOf(markupTag('env-claude-banner'), 'class'), 'imt-banner', '提示沿用 .imt-banner');
  assert.match(markup, /<a href="#models" data-i18n="claude\.envNoticeLink"><\/a>/, '環境頁的提示附到「模型」分頁的連結');
});

test('可選元件的字典：每個請求錯誤碼與工作失敗碼（取自 components.js）都有 err.*，COMPONENT_MAINTENANCE 也有；不認得的碼顯示通用句＋代碼', () => {
  const codes = new Set(['COMPONENT_MAINTENANCE', 'RECOVERY_INCOMPLETE', 'COMPONENT_DAMAGED', 'CONFIRM_REQUIRED', 'COMPONENTS_DISABLED']);
  for (const m of COMPONENTS_SRC.matchAll(/new ComponentError\('([A-Z_]+)'/g)) codes.add(m[1]);
  for (const m of COMPONENTS_SRC.matchAll(/httpErr\(\d{3}, '([A-Z_]+)'/g)) codes.add(m[1]);
  for (const m of COMPONENTS_SRC.matchAll(/'(COMPONENT_[A-Z_]+)'/g)) codes.add(m[1]);
  assert.ok(codes.has('COMPONENT_PIN_CONFLICT') && codes.has('COMPONENT_BUSY') && codes.has('COMPONENT_HASH_MISMATCH') && codes.has('COMPONENT_EXTRACT_FAILED'), '抽取壞了');
  const missing = [...codes].filter((c) => !KEYS.includes(`err.${c}`));
  assert.deepEqual(missing, []);
  assert.equal(I18N['zh-TW']['err.COMPONENT_MAINTENANCE'], componentsMod.MAINTENANCE_MESSAGE, '和伺服器的訊息同一句');
  const formatApiError = run({ fns: ['formatApiError'], env: { hasKey: (k) => k === 'err.COMPONENT_BUSY', t: tVars } }, 'formatApiError');
  assert.equal(formatApiError({ code: 'COMPONENT_BUSY' }), 'err.COMPONENT_BUSY');
  assert.equal(formatApiError({ code: 'COMPONENT_SOMETHING_NEW' }), 'error.generic|{"code":"COMPONENT_SOMETHING_NEW"}');
});

test('可選元件的對照表：代號、狀態、階段、原因碼、功能都和 components.js 一致（每個都有字典鍵）', () => {
  const v = run({ vars: COMP_VARS, env: { tk: tkId } }, `{ ${COMP_VARS.join(', ')} }`);
  assert.deepEqual(Object.keys(v.COMP_NAMES).sort(), [...componentsMod.COMPONENT_IDS].sort());
  assert.deepEqual(Object.keys(v.COMP_STATUS).sort(), ['blocked', 'external', 'failed', 'installed', 'installing', 'missing', 'removing', 'unavailable']);
  const phases = new Set();
  for (const m of COMPONENTS_SRC.matchAll(/setPhase\('([a-z-]+)'\)|phase: '([a-z-]+)'/g)) phases.add(m[1] || m[2]);
  assert.ok(phases.size >= 14, '抽取壞了');
  assert.deepEqual([...phases].filter((p) => !Object.prototype.hasOwnProperty.call(v.COMP_PHASES, p)), [], '每個階段都有文字');
  const blockers = new Set();
  for (const m of COMPONENTS_SRC.matchAll(/blockers\.push\('([A-Z_]+)'\)/g)) blockers.add(m[1]);
  for (const def of Object.values(componentsMod.DEFS)) for (const d of def.deps) blockers.add(`NEEDS_${d.toUpperCase().replace(/-/g, '_')}`);
  assert.deepEqual([...blockers].sort(), Object.keys(v.COMP_BLOCKERS).sort());
  const warnings = [...COMPONENTS_SRC.matchAll(/warnings\.push\('([A-Z_]+)'\)/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(warnings)].sort(), Object.keys(v.COMP_WARNINGS).sort());
  const feats = new Set(Object.values(componentsMod.DEFS).flatMap((d) => d.features));
  assert.deepEqual([...feats].sort(), Object.keys(v.COMP_FEATURES).sort());
  assert.deepEqual(Object.keys(v.COMP_MANUAL).sort(), [...componentsMod.COMPONENT_IDS].sort());
  const { PLAMO_MODEL_FILES } = require('../live-plamo');
  assert.deepEqual(v.COMP_PLAMO_FILES, { 'plamo-2b': PLAMO_MODEL_FILES['2b'], 'plamo-8b': PLAMO_MODEL_FILES['8b'], 'plamo-31b': PLAMO_MODEL_FILES['31b'] }, '手動放檔的檔名＝live-plamo.js 找的檔名');
  // 元件列的顯示卡記憶體：每個鍵都在 vram.js 的估計表裡、代號都是真的元件
  const { publicTable } = require('../vram');
  const vt = publicTable().models;
  for (const [id, key] of Object.entries(v.COMP_VRAM_KEYS)) {
    assert.ok(componentsMod.COMPONENT_IDS.includes(id), id);
    assert.ok(vt[key] && typeof vt[key].mb === 'number', key);
  }
  for (const table of [v.COMP_NAMES, v.COMP_STATUS, v.COMP_PHASES, v.COMP_BLOCKERS, v.COMP_WARNINGS, v.COMP_FEATURES, v.COMP_MANUAL]) {
    for (const k of Object.values(table)) assert.ok(KEYS.includes(k), k);
  }
  for (const lang of LANGS) {
    assert.ok(I18N[lang]['comp.manualPlamo'].includes('{file}') && I18N[lang]['comp.manualPlamo'].includes('plamo\\models\\'), `${lang} PLaMo 手動放檔的位置`);
    assert.ok(I18N[lang]['comp.manualLlama'].includes('plamo\\llama\\'), `${lang} llama-server 手動放檔的位置`);
  }
});

test('可選元件的文案：external／unavailable／EXTERNAL_ENV／自訂路徑失效／沒有顯示卡／Claude 提示照計畫寫；err.SPAWN_ERROR 指到「環境」、CLAUDE_NOT_FOUND 寫做法', () => {
  const zh = I18N['zh-TW'];
  assert.equal(zh['comp.stExternal'], '已經有了（不是由這裡安裝）');
  assert.equal(zh['comp.stUnavailable'], '還不能自動安裝');
  assert.equal(zh['comp.bkExternalEnv'], '語音字幕用的舊環境不能加裝這個功能，要先換成新的');
  assert.match(zh['comp.customMissing'], /找不到；在這裡安裝不會讓功能恢復，要先把 config\.json 裡那個鍵清空/);
  assert.equal(zh['comp.warnNoGpu'], '沒有顯示卡會用 CPU，很慢');
  assert.match(zh['claude.envNotice'], /沒有 Claude Code 也能用.*Google 翻譯.*NVIDIA 顯示卡.*本機模型/);
  assert.equal(zh['claude.needTag'], '需要 Claude Code');
  assert.equal(zh['err.SPAWN_ERROR'], '無法啟動 Claude Code。請到設定頁的「環境」分頁看原因');
  assert.equal(zh['isoReason.CLAUDE_NOT_FOUND'], '找不到 Claude Code。請安裝 Claude Code，或到「模型」改用其他引擎');
  assert.match(I18N.en['err.SPAWN_ERROR'], /Environment/);
  assert.match(I18N.ja['err.SPAWN_ERROR'], /環境/);
  for (const lang of LANGS) assert.match(I18N[lang]['isoReason.CLAUDE_NOT_FOUND'], /Claude Code/);
});

test('formatSize：1 GB 以上用 GB（一位小數），以下用 MB（100 MB 以上取整數）；不是數字回 null', () => {
  const formatSize = run({ fns: ['formatSize'] }, 'formatSize');
  assert.equal(formatSize(0), '0.0 MB');
  assert.equal(formatSize(25 * 1048576), '25.0 MB');
  assert.equal(formatSize(512.4 * 1048576), '512 MB');
  assert.equal(formatSize(1073741824), '1.0 GB');
  assert.equal(formatSize(2.56 * 1073741824), '2.6 GB');
  for (const bad of [null, undefined, '', 'x', -1, NaN, Infinity]) assert.equal(formatSize(bad), null, String(bad));
});

test('環境頁的輪詢：有工作、在環境頁、分頁可見才每秒排一次；沒有工作、別的分頁、不可見都不排；離開環境頁會停', () => {
  function timersFor(comp, { page = 'env', hidden = false, loaded = true } = {}) {
    const timers = [];
    const env = {
      state: { comp, page, loaded }, document: { hidden }, compPollTimer: null,
      setTimeout: (fn, ms) => { timers.push(ms); return timers.length; }, clearTimeout: () => {}, refreshComponents() {},
    };
    run({ vars: ['COMP_POLL_MS'], fns: ['compHasJob', 'stopCompPolling', 'scheduleCompPoll'], env }, 'scheduleCompPoll()');
    return timers;
  }
  const job = { id: 'asr', action: 'install', phase: 'download', progress: { done: 1, total: 2 }, cancelRequested: false, cancellable: true };
  assert.deepEqual(timersFor({ job, components: [] }), [1000]);
  assert.deepEqual(timersFor({ job: null, components: [{ id: 'asr', job }] }), [1000], '只有元件上有 job 也算');
  assert.deepEqual(timersFor({ job: { ...job, action: 'recover', phase: 'recovering' }, components: [] }), [1000], '啟動時的復原也輪詢');
  assert.deepEqual(timersFor({ job: null, components: [{ id: 'asr', job: null }] }), [], '沒有工作不輪詢');
  assert.deepEqual(timersFor(null), []);
  assert.deepEqual(timersFor({ job, components: [] }, { page: 'server' }), [], '不在環境頁');
  assert.deepEqual(timersFor({ job, components: [] }, { hidden: true }), [], '分頁不可見');
  assert.deepEqual(timersFor({ job, components: [] }, { loaded: false }), []);
  const route = extractFn('route');
  assert.match(route, /if \(state\.loaded && changed && page === 'env'\) \{ refreshComponents\(false\); refreshClaudeStatus\(\); \}/, '進環境頁讀一次');
  assert.match(route, /if \(page !== 'env'\) \{\s*stopCompPolling\(\);/, '離開就停');
});

test('環境頁的讀取：成功就畫、排下一次；讀不到保留上次資料；「重新檢查」帶 ?recheck=1；舊的回應（之後又送出新的讀取）作廢', async () => {
  const calls = [];
  const replies = [];
  const statuses = [];
  const state = { comp: null, compErr: null, page: 'env', loaded: true };
  const env = {
    state, statusData: {}, compSeq: 0, compRecheckBusy: false, claudeRecheckBusy: false, compRefreshQueued: false, COMP_LOAD_TIMEOUT_MS: 120000, renderCompList() {},
    api: (method, url) => { calls.push(`${method} ${url}`); return replies.shift()(); },
    $: () => ({ disabled: false }), msg: (k) => () => k, formatApiError: (e) => e.code, serverText: () => '',
    setStatus: (key, kind, text) => statuses.push([key, kind, typeof text === 'function' ? text() : text]),
    renderEnv: () => calls.push('render'), scheduleCompPoll: () => calls.push('schedule'), stopCompPolling() {},
  };
  const names = Object.keys(env);
  // eslint-disable-next-line no-new-func
  const refresh = new Function(...names, `${extractAsyncFn('refreshComponents')}\nreturn refreshComponents;`)(...names.map((k) => env[k]));
  replies.push(async () => ({ components: [{ id: 'asr' }] }));
  await refresh(false);
  assert.deepEqual(calls, ['GET /api/components', 'render', 'schedule']);
  assert.deepEqual(state.comp, { components: [{ id: 'asr' }] });
  calls.length = 0;
  replies.push(async () => { throw Object.assign(new Error('x'), { code: 'NETWORK' }); });
  await refresh(false);
  assert.deepEqual(state.comp, { components: [{ id: 'asr' }] }, '讀不到保留上次的資料');
  assert.equal(state.compErr.code, 'NETWORK');
  assert.deepEqual(statuses.pop(), ['env', 'error', 'NETWORK']);
  calls.length = 0;
  replies.push(async () => ({ components: [] }));
  await refresh(true);
  assert.deepEqual(calls, ['GET /api/components?recheck=1', 'render', 'schedule']);
  assert.deepEqual(statuses.slice(-2), [['env', 'pending', 'env.rechecking'], ['env', 'success', 'status.refreshed']]);
  let release;
  replies.push(() => new Promise((r) => { release = () => r({ components: [{ id: 'old' }] }); }));
  replies.push(async () => ({ components: [{ id: 'new' }] }));
  const p1 = refresh(false);
  await refresh(false);
  release();
  await p1;
  assert.deepEqual(state.comp, { components: [{ id: 'new' }] }, '先送出、後回來的舊讀取作廢');
});

test('安裝／移除／取消：POST 的路徑與內文只有 { id, confirm: true }（取消只有 { id }）；錯誤碼照字典顯示；送出後重讀；不認得的動作不送', async () => {
  async function send(id, action, fail) {
    const calls = [];
    const statuses = [];
    const state = { compBusy: null, compConfirm: { id, action }, comp: null };
    const env = {
      state, COMP_ACTIONS: run({ vars: ['COMP_ACTIONS'] }, 'COMP_ACTIONS'), LOAD_TIMEOUT_MS: 8000, COMP_LOAD_TIMEOUT_MS: 120000, compRecheckBusy: false,
      api: async (method, url, body) => { calls.push([method, url, body]); if (fail) throw Object.assign(new Error(), { code: fail }); return { ok: true }; },
      msg: (k) => () => k, formatApiError: (e) => `err:${e.code}`, serverText: () => '',
      setStatus: (key, kind, text) => statuses.push([key, kind, typeof text === 'function' ? text() : text]),
      renderCompList() { calls.push(['render', state.compBusy && state.compBusy.action, state.compConfirm]); },
      refreshComponents: async () => { calls.push(['refresh', state.compBusy]); },
    };
    const names = Object.keys(env);
    // eslint-disable-next-line no-new-func
    const f = new Function(...names, `${extractAsyncFn('compSend')}\nreturn compSend;`)(...names.map((k) => env[k]));
    await f(id, action);
    return { calls, statuses };
  }
  let r = await send('image-render', 'install');
  assert.deepEqual(r.calls, [['render', 'install', null], ['POST', '/api/components/install', { id: 'image-render', confirm: true }], ['refresh', null]], '送出前收起確認框、標示送出中；送完重讀');
  r = await send('asr', 'remove');
  assert.deepEqual(r.calls[1], ['POST', '/api/components/remove', { id: 'asr', confirm: true }]);
  r = await send('asr', 'cancel');
  assert.deepEqual(r.calls[1], ['POST', '/api/components/cancel', { id: 'asr' }]);
  r = await send('asr', 'install', 'COMPONENT_IN_USE');
  assert.deepEqual(r.statuses.pop(), ['comp', 'error', 'err:COMPONENT_IN_USE']);
  assert.deepEqual(r.calls.pop(), ['refresh', null], '失敗也重讀');
  r = await send('asr', 'upgrade');
  assert.deepEqual(r.calls, [], '不認得的動作不送');
});

test('元件列：external 只顯示「已經有了」沒有按鈕；unavailable 寫手動放檔的位置；blocked 逐條列原因；按鈕照 actions', () => {
  let h = compHarness();
  let row = h.buildCompRow(compBase({ status: 'external', version: '3.13.1', availableVersion: '3.13.1' })).node;
  assert.deepEqual(row.buttons(), []);
  assert.ok(!row.textContent.includes('comp.version'), 'external 不列版本（伺服器回的是清單上的版本，不是手動裝的那一份）');
  assert.ok(h.buildCompRow(compBase({ status: 'missing', version: '3.13.1', availableVersion: '3.13.1' })).node.textContent.includes('comp.version|{"v":"3.13.1"}'), '沒裝的列可以裝的版本');
  assert.match(row.textContent, /comp\.stExternal/);
  assert.ok(row.textContent.includes('comp.usedBy|{"list":"task.imagecomp.listSeptask.live"}'), '列出用到它的功能');
  row = h.buildCompRow(compBase({ id: 'plamo-2b', status: 'unavailable', features: ['plamo'], deps: ['llama-server'], blockers: ['NEEDS_LLAMA_SERVER'] })).node;
  assert.deepEqual(row.buttons(), []);
  assert.ok(row.textContent.includes('comp.manualPlamo|{"file":"plamo-3-translate-2b-Q4_K_M.gguf"}'));
  assert.ok(row.textContent.includes('comp.needs|{"list":"comp.nameLlama"}'));
  row = h.buildCompRow(compBase({ id: 'image-render', status: 'blocked', blockers: ['EXTERNAL_ENV', 'LOW_DISK', 'SOMETHING_NEW'] })).node;
  assert.deepEqual(row.buttons(), []);
  const text = row.textContent;
  assert.ok(text.includes('comp.bkExternalEnv') && text.includes('comp.bkLowDisk') && text.includes('comp.bkUnknown|{"code":"SOMETHING_NEW"}'), '每條原因都列、不認得的顯示代碼');
  row = h.buildCompRow(compBase({ status: 'installed', version: '3.13.1', downloadSize: 26214400, installedSize: 104857600, actions: { install: false, remove: true, cancel: false } })).node;
  assert.deepEqual(row.buttons().map((b) => [b.dataset.act, b.textContent]), [['remove', 'comp.remove']]);
  assert.ok(row.textContent.includes('comp.version|{"v":"3.13.1"}iso.sepcomp.download|{"size":"25.0 MB"}iso.sepcomp.installedSize|{"size":"100 MB"}'));
  row = h.buildCompRow(compBase({ actions: { install: true, remove: false, cancel: false } })).node;
  assert.deepEqual(row.buttons().map((b) => b.textContent), ['comp.install']);
  row.buttons()[0].click();
  assert.deepEqual(h.calls.pop(), ['open', 'python-env', 'install'], '按安裝先打開確認框，不直接送');
  row = h.buildCompRow(compBase({ status: 'failed', errorCode: 'COMPONENT_HASH_MISMATCH', actions: { install: true, remove: false, cancel: false } })).node;
  assert.deepEqual(row.buttons().map((b) => b.textContent), ['comp.retry'], '失敗＝再試一次');
  assert.ok(row.textContent.includes('comp.failedReason|{"reason":"err:COMPONENT_HASH_MISMATCH"}'));
  row = h.buildCompRow(compBase({ status: 'failed', errorCode: 'RECOVERY_INCOMPLETE', actions: { install: true, remove: true, cancel: false } })).node;
  assert.deepEqual(row.buttons().map((b) => b.textContent), ['comp.repair', 'comp.remove'], '沒收完＝修復');
  h = compHarness({ state: { compBusy: { id: 'asr', action: 'install' } } });
  row = h.buildCompRow(compBase({ actions: { install: true, remove: false, cancel: false } })).node;
  assert.equal(row.buttons()[0].disabled, true, '送出中其他按鈕都灰');
});

test('元件列：自訂路徑（有效／失效）、沒有顯示卡的提醒、上次移除失敗的原因', () => {
  const h = compHarness();
  let notes = h.compNotes(compBase({ status: 'external', effective: { using: 'custom', customFound: true } }));
  assert.deepEqual(notes, [{ kind: '', text: 'comp.customOk' }]);
  notes = h.compNotes(compBase({ id: 'asr', status: 'external', effective: { using: 'custom', customFound: false }, warnings: ['NO_NVIDIA_GPU'] }));
  assert.deepEqual(notes, [{ kind: 'bad', text: 'comp.customMissing' }, { kind: 'warn', text: 'comp.warnNoGpu' }]);
  notes = h.compNotes(compBase({ status: 'installed', errorCode: 'COMPONENT_PIP_FAILED' }));
  assert.deepEqual(notes, [{ kind: 'bad', text: 'comp.lastError|{"reason":"err:COMPONENT_PIP_FAILED"}' }]);
  notes = h.compNotes(compBase({ status: 'installing', errorCode: 'X', job: { action: 'install', phase: 'download' } }));
  assert.deepEqual(notes, [], '進行中不顯示舊的錯誤');
});

test('元件列：進行中顯示階段文字＋進度條（有數字就是百分比、沒有就是不確定進度），「取消」照 actions.cancel 可按，取消中顯示「取消中…」', () => {
  const h = compHarness();
  const job = { id: 'asr', action: 'install', phase: 'download', progress: { done: 524288000, total: 1048576000 }, cancelRequested: false, cancellable: true };
  let rec = h.buildCompRow(compBase({ id: 'asr', status: 'installing', job, actions: { install: false, remove: false, cancel: true } }));
  assert.deepEqual(rec.node.buttons().map((b) => [b.textContent, b.disabled]), [['comp.cancel', false]]);
  assert.match(rec.node.textContent, /comp\.phDownload/);
  rec.node.buttons()[0].click();
  assert.deepEqual(h.calls.pop(), ['send', 'asr', 'cancel'], '取消直接送（不用確認）');
  const fmt = run({ fns: ['formatSize'] }, 'formatSize');
  // eslint-disable-next-line no-new-func
  const update = new Function('formatSize', 't', 'tk', `${extractFn('compProgressPct')}\n${extractFn('updateCompProgress')}\nreturn updateCompProgress;`)(fmt, tVars, tkId);
  update(rec, job);
  assert.equal(rec.bar.style.width, '50%');
  assert.equal(rec.track.getAttribute('aria-valuenow'), '50');
  assert.equal(rec.track.classList.contains('is-indeterminate'), false);
  assert.equal(rec.num.textContent, 'comp.progress|{"done":"500 MB","total":"1000 MB","pct":50}');
  update(rec, { ...job, progress: null });
  assert.equal(rec.track.classList.contains('is-indeterminate'), true, '沒有數字＝不確定進度');
  assert.equal(rec.track.getAttribute('aria-valuenow'), null);
  rec = h.buildCompRow(compBase({ id: 'asr', status: 'installing', job: { ...job, phase: 'pip-install', cancellable: false }, actions: { install: false, remove: false, cancel: true } }));
  assert.equal(rec.node.buttons()[0].disabled, false, '不能中途停的階段也可以按（伺服器會延到安全點）');
  rec = h.buildCompRow(compBase({ id: 'asr', status: 'installing', job: { ...job, phase: 'pip-install', cancellable: false, cancelRequested: true }, actions: { install: false, remove: false, cancel: false } }));
  assert.deepEqual(rec.node.buttons().map((b) => [b.textContent, b.disabled]), [['comp.cancelling', true]]);
  assert.match(rec.node.textContent, /comp\.cancelDeferred/, '取消會等到這一步做完');
  rec = h.buildCompRow(compBase({ status: 'removing', job: { ...job, action: 'remove', phase: 'removing', progress: null, cancellable: false } }));
  assert.deepEqual(rec.node.buttons(), [], '移除沒有取消鈕');
  rec = h.buildCompRow(compBase({ status: 'installing', job: { ...job, action: 'recover', phase: 'recovering', progress: null, cancellable: false } }));
  assert.match(rec.node.textContent, /comp\.stRecovering/);
  assert.match(rec.node.textContent, /comp\.phRecovering/);
});

test('確認框：安裝寫下載大小、裝好後占多少、來源（網站名稱＋https 連結）、授權連結；不是 https 的網址不做成連結；移除也要確認；Esc＝取消', () => {
  const c = compBase({ downloadSize: 26214400, installedSize: 1610612736, sourcePage: 'https://www.python.org/downloads/', licensePage: 'https://docs.python.org/3/license.html', actions: { install: true, remove: false, cancel: false } });
  let h = compHarness({ state: { compConfirm: { id: 'python-env', action: 'install' } } });
  let row = h.buildCompRow(c).node;
  const text = row.textContent;
  assert.ok(text.includes('comp.cfInstall|{"name":"comp.namePython"}'));
  assert.ok(text.includes('comp.cfDownload|{"size":"25.0 MB"}'));
  assert.ok(text.includes('comp.cfInstalled|{"size":"1.5 GB"}'));
  assert.deepEqual(row.links().map((a) => [a.textContent, a.href, a.target, a.rel]), [
    ['python.org', 'https://www.python.org/downloads/', '_blank', 'noopener noreferrer'],
    ['comp.cfLicenseLink', 'https://docs.python.org/3/license.html', '_blank', 'noopener noreferrer'],
  ]);
  assert.deepEqual(row.buttons().map((b) => b.dataset.act), ['install', 'cf-cancel', 'cf-ok']);
  row.querySelector('[data-act="cf-ok"]').click();
  assert.deepEqual(h.calls.pop(), ['send', 'python-env', 'install'], '按確定才送');
  const confirmBox = row.all().find((n) => n.className === 'imt-confirm');
  confirmBox.listeners.keydown[0]({ key: 'Escape', preventDefault() {} });
  assert.deepEqual(h.calls.pop(), ['close', true], 'Esc 收起確認框、焦點回按鈕');
  row = h.buildCompRow({ ...c, sourcePage: 'javascript:alert(1)', licensePage: 'http://example.com/', downloadSize: null }).node;
  assert.deepEqual(row.links(), [], '不是 https 的網址不做成連結');
  assert.ok(row.textContent.includes('comp.cfDownload|{"size":"comp.cfUnknown"}'), '大小不明寫「不明」');
  h = compHarness({ state: { compConfirm: { id: 'python-env', action: 'remove' } } });
  row = h.buildCompRow({ ...c, status: 'installed', actions: { install: false, remove: true, cancel: false } }).node;
  assert.ok(row.textContent.includes('comp.cfRemove|{"name":"comp.namePython"}'));
  assert.equal(row.querySelector('[data-act="cf-ok"]').textContent, 'comp.cfOkRemove');
});

test('確認框：元件另外列的來源與授權（extraSources）在來源／授權下面多一行：名稱連到來源、括號裡是授權連結；不是 https 的不做成連結；沒有就不加這一行', () => {
  const extraSources = [
    { name: 'Whisper model', url: 'https://huggingface.co/x/y', license: 'MIT', licenseUrl: 'https://huggingface.co/x/y/license' },
    { name: 'NVIDIA cuDNN', url: 'https://pypi.org/project/nvidia-cudnn-cu12/', licenseUrl: 'https://pypi.org/project/nvidia-cudnn-cu12/' },
    { name: 'Bad', url: 'http://example.com/', license: 'X', licenseUrl: 'javascript:alert(1)' },
  ];
  const c = compBase({ id: 'asr', sourcePage: 'https://github.com/SYSTRAN/faster-whisper', licensePage: 'https://github.com/SYSTRAN/faster-whisper/blob/master/LICENSE', extraSources, actions: { install: true, remove: false, cancel: false } });
  const h = compHarness({ state: { compConfirm: { id: 'asr', action: 'install' } } });
  const row = h.buildCompRow(c).node;
  assert.deepEqual(row.links().map((a) => [a.textContent, a.href, a.target, a.rel]), [
    ['github.com', 'https://github.com/SYSTRAN/faster-whisper', '_blank', 'noopener noreferrer'],
    ['comp.cfLicenseLink', 'https://github.com/SYSTRAN/faster-whisper/blob/master/LICENSE', '_blank', 'noopener noreferrer'],
    ['Whisper model', 'https://huggingface.co/x/y', '_blank', 'noopener noreferrer'],
    ['MIT', 'https://huggingface.co/x/y/license', '_blank', 'noopener noreferrer'],
    ['NVIDIA cuDNN', 'https://pypi.org/project/nvidia-cudnn-cu12/', '_blank', 'noopener noreferrer'],
    ['comp.cfExtraLicense', 'https://pypi.org/project/nvidia-cudnn-cu12/', '_blank', 'noopener noreferrer'],
  ]);
  const lines = row.all().filter((n) => n.className === 'imt-comp-cf-line').map((n) => n.textContent);
  assert.equal(lines.length, 5, '下載大小、占用、來源、授權、另外會下載');
  assert.equal(lines[4], 'comp.cfExtraWhisper model (MIT)comp.cfExtraSepNVIDIA cuDNN (comp.cfExtraLicense)comp.cfExtraSepBad (X)');
  const row2 = h.buildCompRow({ ...c, extraSources: [] }).node;
  assert.equal(row2.all().filter((n) => n.className === 'imt-comp-cf-line').length, 4);
});

test('確認框（漫畫本機翻譯）：按下安裝前多一行說明（內容、非官方來源的提醒），放在「另外會下載」上面；三語都點名個人帳號發佈的 lama_large_512px.ckpt、不再提 big-lama.pt', () => {
  const extraSources = [{ name: 'lama_large_512px.ckpt: unofficial, personal upload (dreMaz/AnimeMangaInpainting)', url: 'https://huggingface.co/dreMaz/AnimeMangaInpainting', license: 'MIT (model card)' }];
  for (const id of ['manga-local', 'manga-ocr-vl']) {
    const c = compBase({ id, features: ['image'], sourcePage: 'https://pytorch.org/', licensePage: 'https://github.com/pytorch/pytorch/blob/main/LICENSE', extraSources, actions: { install: true, remove: false, cancel: false } });
    const h = compHarness({ state: { compConfirm: { id, action: 'install' } } });
    const lines = h.buildCompRow(c).node.all().filter((n) => n.className === 'imt-comp-cf-line').map((n) => n.textContent);
    assert.equal(lines.length, 6, '下載大小、占用、來源、授權、說明、另外會下載');
    assert.equal(lines[4], id === 'manga-local' ? 'comp.cfNoteMangaLocal' : 'comp.cfNoteMangaOcrVl');
    assert.match(lines[5], /^comp\.cfExtra/);
    // 移除的確認框不加
    const h2 = compHarness({ state: { compConfirm: { id, action: 'remove' } } });
    assert.ok(!h2.buildCompRow({ ...c, status: 'installed' }).node.textContent.includes('comp.cfNote'));
  }
  // 別的元件不加
  const h3 = compHarness({ state: { compConfirm: { id: 'asr', action: 'install' } } });
  assert.ok(!h3.buildCompRow(compBase({ id: 'asr', actions: { install: true, remove: false, cancel: false } })).node.textContent.includes('comp.cfNote'));
  const v = run({ vars: COMP_VARS, env: { tk: tkId } }, '{ COMP_CF_NOTES }');
  for (const [id, k] of Object.entries(v.COMP_CF_NOTES)) {
    assert.ok(componentsMod.COMPONENT_IDS.includes(id), id);
    assert.ok(KEYS.includes(k), k);
  }
  for (const lang of LANGS) {
    const d = I18N[lang];
    assert.ok(d['comp.cfNoteMangaLocal'].includes('lama_large_512px.ckpt') && !d['comp.cfNoteMangaLocal'].includes('big-lama'), `${lang} 只點名漫畫版權重`);
    assert.match(d['comp.cfNoteMangaLocal'], { 'zh-TW': /由個人帳號發佈，不是原作者的官方來源/, en: /published by a personal account, not by the original authors/, ja: /個人アカウントの公開で、原作者の公式配布ではありません/ }[lang], lang);
    assert.match(d['env.gpuDesc'], { 'zh-TW': /圖片翻譯的「漫畫本機翻譯」有顯示卡會快很多、沒有也能用/, en: /"Local manga translation" component for images is much faster with one but works without it/, ja: /「漫画のローカル翻訳」は、あるとずっと速くなります（なくても使えます）/ }[lang], lang);
    assert.ok(d['comp.cfNoteMangaLocal'].includes(d['comp.cfExtra'].replace(/[：:]\s*$/, '')), `${lang} 說明裡指到的「另外會下載」和那一行的標籤同一個詞`);
    assert.ok(/PaddleOCR-VL/.test(d['comp.nameMangaOcrVl']), lang);
    // PaddleOCR-VL 的說明照實測：整體和內建的差不多準（不說「比較準」），強項是對話框外的字與橫排字；寫出約 4.6 GB
    assert.doesNotMatch(d['comp.cfNoteMangaOcrVl'], /比內建的讀字模型準|more accurately than the built-in|より漫画の文字を正確に/, `${lang} 不說比內建的準`);
    assert.match(d['comp.cfNoteMangaOcrVl'], { 'zh-TW': /差不多準.*不在對話框裡的字、橫排字/, en: /about as accurate.*outside speech bubbles and horizontal text/, ja: /ほぼ同じ.*吹き出しの外の文字や横書きの文字/ }[lang], lang);
    assert.ok(d['comp.cfNoteMangaOcrVl'].includes('4.6 GB'), `${lang} 寫出約 4.6 GB`);
    // 內建讀字模型讀不了韓文：plans/yakuru-webtoon.md〈韓文〉
    assert.match(d['comp.cfNoteMangaOcrVl'], { 'zh-TW': /韓文要靠它才讀得了/, en: /Korean can only be read with it/, ja: /韓国語を読むにはこのモデルが必要/ }[lang], `${lang} 寫出韓文限制`);
  }
});

test('元件清單：內容沒變的列不重建（進度條原地更新、焦點不掉）；變了才重建並把焦點放回同一個按鈕；沒有資料時顯示一行字', () => {
  const h = compHarness();
  const job = { id: 'asr', action: 'install', phase: 'download', progress: { done: 1, total: 4 }, cancelRequested: false, cancellable: true };
  const comps = (j) => [compBase({ status: 'external' }), compBase({ id: 'asr', status: 'installing', job: j, actions: { install: false, remove: false, cancel: true } })];
  h.renderCompList();
  assert.equal(h.list.textContent, 'comp.loading');
  h.env.state.comp = { components: comps(job) };
  h.renderCompList();
  assert.equal(h.list.children.length, 2);
  const node = h.rows().asr.node;
  const cancel = node.querySelector('[data-act="cancel"]');
  cancel.focus();
  h.env.state.comp = { components: comps({ ...job, progress: { done: 3, total: 4 } }) };
  h.renderCompList();
  assert.equal(h.rows().asr.node, node, '只有進度變了：同一個節點');
  assert.equal(h.rows().asr.bar.style.width, '75%');
  assert.equal(h.dom.document.activeElement, cancel);
  h.env.state.comp = { components: comps({ ...job, phase: 'pip-download' }) };
  h.renderCompList();
  assert.notEqual(h.rows().asr.node, node, '階段變了：重建');
  assert.equal(h.dom.document.activeElement, h.rows().asr.node.querySelector('[data-act="cancel"]'), '焦點放回新的「取消」');
  assert.deepEqual(h.list.children.map((n) => n.dataset.id), ['python-env', 'asr'], '順序照伺服器');
  h.env.state.comp = { manifestError: { code: 'MANIFEST_INVALID', details: [] }, components: [] };
  h.renderCompList();
  assert.equal(h.list.textContent, 'comp.disabled');
  h.env.state.comp = null;
  h.env.state.compErr = { code: 'NOT_FOUND' };
  h.renderCompList();
  assert.equal(h.list.textContent, 'err:NOT_FOUND', '從來沒讀到：顯示原因');
});

test('元件列的進度文字：有總量、沒有總量、幾個套件、沒有數字時寫經過多久；舊伺服器沒有新欄位時照舊', (t) => {
  let clock = 1000;
  t.mock.method(Date, 'now', () => clock);
  const h = compHarness({ state: { compAt: 1000 } });
  const show = (job) => {
    h.env.state.comp = { components: [compBase({ id: 'asr', status: 'installing', job: { id: 'asr', action: 'install', phase: 'pip-download', cancelRequested: false, cancellable: true, ...job } })] };
    h.renderCompList();
    const r = h.rows().asr;
    return [r.num.textContent, r.track.classList.contains('is-indeterminate'), r.track.getAttribute('aria-valuenow')];
  };
  const step = { step: 3, steps: 7, elapsedMs: 80000 };
  assert.deepEqual(show({ ...step, progress: { done: 536870912, total: 1503238553, unit: 'bytes' } }), ['comp.progress|{"done":"512 MB","total":"1.4 GB","pct":35}', false, '35']);
  assert.ok(h.rows().asr.node.textContent.includes('comp.step|{"step":3,"steps":7,"phase":"comp.phPipDownload"}'));
  assert.deepEqual(show({ ...step, progress: { done: 536870912, total: null, unit: 'bytes' } }), ['512 MB', true, null]);
  assert.deepEqual(show({ ...step, progress: { done: 12, total: 31, unit: 'packages' } }), ['comp.progressPackages|{"done":12,"total":31}', false, '38']);
  assert.deepEqual(show({ ...step, progress: null }), ['comp.elapsedMin|{"m":1,"s":20}', true, null]);
  assert.deepEqual(show({ ...step, elapsedMs: 59999, progress: null }), ['comp.elapsedSec|{"s":59}', true, null]);
  clock = 2500;
  assert.deepEqual(show({ ...step, elapsedMs: 59999, progress: null }), ['comp.elapsedMin|{"m":1,"s":1}', true, null], '加上收到之後又過的時間');
  assert.deepEqual(show({ progress: null }), ['', true, null], '舊伺服器');
  assert.ok(!h.rows().asr.node.textContent.includes('comp.step'));
  assert.deepEqual(show({ progress: { done: 1048576, total: 2097152 } }), ['comp.progress|{"done":"1.0 MB","total":"2.0 MB","pct":50}', false, '50'], '舊伺服器的下載');
  assert.deepEqual(show({ phase: 'rollback', step: null, steps: null, elapsedMs: 0, progress: null }), ['comp.elapsedSec|{"s":1}', true, null]);
  assert.ok(!h.rows().asr.node.textContent.includes('comp.step'), '還原沒有步數');
});

test('元件列的秒數：每秒原地更新，不重建列、焦點不掉、不在會被念出來的區域；伺服器的新值來了就以它為準；離開分頁就停', (t) => {
  let clock = 50000;
  t.mock.method(Date, 'now', () => clock);
  const job = takeoverJob({ phase: 'venv', step: 3, steps: 8, elapsedMs: 4300, progress: null });
  const comps = (j) => ({ job: { ...j, elapsedMs: j.elapsedMs + 5 }, components: [compBase({ status: 'installing', job: j, actions: { install: false, remove: false, cancel: true } }), mangaBlocked()] });
  const h = compHarness({ state: { page: 'env', compAt: clock, comp: comps(job) } });
  h.renderCompList();
  h.scheduleCompTick();
  const [node, manga] = [h.rows()['python-env'].node, h.rows()['manga-local'].node];
  const num = () => h.rows()['python-env'].num.textContent;
  node.querySelector('[data-act="cancel"]').focus();
  assert.equal(num(), 'comp.elapsedSec|{"s":4}');
  const tick = () => { const [, ms, fn] = h.calls.pop(); clock += ms; fn(); return ms; };
  assert.equal(tick(), 700, '對齊列上那個秒數的下一秒（頂層的 job 晚幾毫秒才算）');
  assert.equal(num(), 'comp.elapsedSec|{"s":5}');
  assert.equal(tick(), 1000);
  assert.equal(num(), 'comp.elapsedSec|{"s":6}');
  h.env.state.comp = comps({ ...job, elapsedMs: 9000 });
  h.env.state.compAt = clock;
  h.renderCompList();
  assert.equal(num(), 'comp.elapsedSec|{"s":9}');
  assert.equal(h.rows()['python-env'].node, node);
  assert.equal(h.rows()['manga-local'].node, manga, '漫畫那一列也不重建');
  assert.ok(manga.textContent.includes('comp.tkRunning|{"phase":"comp.step|{\\"step\\":3,\\"steps\\":8,\\"phase\\":\\"comp.phVenv\\"}","name":"comp.namePython"}'), manga.textContent);
  assert.equal(h.dom.document.activeElement, node.querySelector('[data-act="cancel"]'));
  assert.doesNotMatch(markupTag('comp-list'), /aria-live|role=/);
  assert.ok(node.all().every((n) => n.getAttribute('aria-live') === null && n.getAttribute('role') !== 'status'));
  h.calls.length = 0;
  for (const over of [{ page: 'server' }, { comp: comps({ ...job, elapsedMs: undefined }) }, { comp: { job: null, components: [] } }, { comp: null }]) {
    Object.assign(h.env.state, { page: 'env', comp: comps(job) }, over);
    h.scheduleCompTick();
  }
  h.env.state.comp = comps(job);
  h.dom.document.hidden = true;
  h.scheduleCompTick();
  assert.deepEqual(h.calls, []);
  assert.match(extractFn('renderEnv'), /scheduleCompTick\(\);/);
  assert.match(extractAsyncFn('refreshComponents'), /state\.comp = d;\s*state\.compAt = Date\.now\(\);/);
});

test('進度的三語句子', () => {
  const say = (lang, key, vars) => Object.entries(vars).reduce((s, [k, v]) => s.replace(`{${k}}`, v), I18N[lang][key]);
  const all = (key, vars) => LANGS.map((lang) => say(lang, key, vars));
  assert.deepEqual(LANGS, ['zh-TW', 'en', 'ja']);
  assert.deepEqual(all('comp.step', { step: 3, steps: 7, phase: 'X' }), ['第 3 步，共 7 步・X', 'Step 3 of 7 · X', '手順 3／7・X']);
  assert.deepEqual(all('comp.progress', { done: '512 MB', total: '1.4 GB', pct: 36 }), ['512 MB／1.4 GB・36%', '512 MB / 1.4 GB · 36%', '512 MB／1.4 GB・36%']);
  assert.deepEqual(all('comp.progressPackages', { done: 12, total: 31 }), ['12／31 個', '12 / 31 packages', '12／31 個']);
  assert.deepEqual(all('comp.elapsedSec', { s: 20 }), ['已 20 秒', '20 sec elapsed', '20 秒経過']);
  assert.deepEqual(all('comp.elapsedMin', { m: 1, s: 20 }), ['已 1 分 20 秒', '1 min 20 sec elapsed', '1 分 20 秒経過']);
});

const TAKEOVER = { available: true, downloadSize: 1610612736, installedSize: 4617089843, restores: ['image-render', 'asr'], blockers: [] };
const oldEnv = (over = {}) => compBase({ status: 'external', takeover: TAKEOVER, ...over });
const mangaBlocked = (over = {}) => compBase({ id: 'manga-local', status: 'blocked', features: ['image'], deps: ['python-env', 'image-render'], blockers: ['EXTERNAL_ENV'], ...over });
const takeoverState = (env, over = {}) => ({ comp: { job: null, recovery: null, components: [env, mangaBlocked()], ...over } });
const takeoverJob = (over = {}) => ({ id: 'python-env', action: 'takeover', phase: 'download', progress: { done: 1, total: 4 }, cancelRequested: false, cancellable: true, ...over });

test('換成新的：被舊環境擋住的元件列和 Python 環境那一列都有按鈕，開同一個確認框，兩邊都送 python-env', () => {
  const env = oldEnv();
  const h = compHarness({ state: takeoverState(env) });
  for (const c of [env, mangaBlocked()]) {
    const row = h.buildCompRow(c).node;
    assert.deepEqual(row.buttons().map((b) => [b.dataset.act, b.textContent, b.disabled]), [['takeover', 'comp.takeover', false]], c.id);
    row.buttons()[0].click();
    assert.deepEqual(h.calls.pop(), ['open', c.id, 'takeover']);
    const open = compHarness({ state: { ...takeoverState(env), compConfirm: { id: c.id, action: 'takeover' } } });
    const box = open.buildCompRow(c).node;
    const text = box.textContent;
    for (const s of ['comp.tkConfirm', 'comp.cfDownload|{"size":"1.5 GB"}', 'comp.cfInstalled|{"size":"4.3 GB"}', 'comp.tkCfLive', 'comp.tkCfKeep', 'comp.tkCfRestores|{"list":"comp.nameImagecomp.listSepcomp.nameAsrShort"}', 'comp.tkCfModel']) {
      assert.ok(text.includes(s), `${c.id} 確認框缺 ${s}`);
    }
    assert.equal(text.includes('comp.tkCfThen|{"name":"comp.nameMangaLocal"}'), c.id === 'manga-local');
    assert.equal(box.querySelector('[data-act="cf-ok"]').textContent, 'comp.tkOk');
    box.querySelector('[data-act="cf-ok"]').click();
    assert.deepEqual(open.calls.pop(), ['send', 'python-env', 'takeover']);
  }
  assert.ok(h.compNotes(env).some((n) => n.text === 'comp.tkOld'));
  const both = mangaBlocked({ blockers: ['EXTERNAL_ENV', 'NO_NVIDIA_GPU'] });
  const other = compHarness({ state: { ...takeoverState(env), compConfirm: { id: both.id, action: 'takeover' } } });
  assert.ok(!other.buildCompRow(both).node.textContent.includes('comp.tkCfThen'), '還有別的原因擋著：不說換好就能裝');
});

test('換成新的：裝回的功能照 restores 列、不認得的代號不列；舊環境不能用時不說字幕照常能用', () => {
  const textOf = (env) => compHarness({ state: { ...takeoverState(env), compConfirm: { id: 'python-env', action: 'takeover' } } }).buildCompRow(env).node.textContent;
  let text = textOf(oldEnv({ takeover: { ...TAKEOVER, restores: ['image-render', 'x'] } }));
  assert.ok(text.includes('comp.tkCfRestores|{"list":"comp.nameImage"}') && !text.includes('comp.tkCfModel'));
  text = textOf(oldEnv({ takeover: { ...TAKEOVER, restores: [] } }));
  assert.ok(!text.includes('comp.tkCfRestores'));
  const broken = oldEnv({ status: 'blocked', blockers: ['TARGET_EXISTS'] });
  text = textOf(broken);
  assert.ok(text.includes('comp.tkBroken') && !text.includes('comp.bkTargetExists') && !text.includes('comp.tkCfLive'));
  assert.ok(text.includes('comp.takeover'));
});

test('換成新的：不能換時沒有按鈕、寫原因；別的工作進行中時沒有按鈕也不寫原因；開著的確認框跟著收掉', () => {
  const env = oldEnv({ takeover: { ...TAKEOVER, available: false, blockers: ['LOW_DISK', 'NEW_CODE'] } });
  const h = compHarness({ state: { ...takeoverState(env), compConfirm: { id: 'manga-local', action: 'takeover' } } });
  for (const c of [env, mangaBlocked()]) {
    const row = h.buildCompRow(c).node;
    assert.deepEqual(row.buttons(), [], c.id);
    assert.ok(row.textContent.includes('comp.tkCannot|{"reason":"comp.bkLowDisk"}'), c.id);
    assert.ok(row.textContent.includes('comp.tkCannot|{"reason":"comp.bkUnknown|{\\"code\\":\\"NEW_CODE\\"}"}'), c.id);
  }
  const none = compHarness({ state: takeoverState(oldEnv({ takeover: null })) });
  assert.deepEqual(none.compNotes(mangaBlocked()).map((n) => n.text), ['comp.bkExternalEnv', 'comp.tkCannotNow']);
  assert.deepEqual(none.compNotes(oldEnv({ takeover: null })), []);
  const job = { id: 'llama-server', action: 'install', phase: 'download', progress: null };
  const busy = compHarness({ state: takeoverState(oldEnv(), { job }) });
  assert.deepEqual(busy.buildCompRow(oldEnv()).node.buttons(), []);
  assert.deepEqual(busy.compNotes(mangaBlocked()).map((n) => n.text), ['comp.bkExternalEnv']);
  const sending = compHarness({ state: { ...takeoverState(oldEnv()), compBusy: { id: 'asr', action: 'remove' } } });
  assert.equal(sending.buildCompRow(mangaBlocked()).node.buttons()[0].disabled, true);
});

test('換成新的：進行中 Python 環境那一列有階段、進度、取消；漫畫那一列也寫正在換，階段變了會重畫', () => {
  const job = takeoverJob({ phase: 'waiting', progress: null });
  const env = oldEnv({ status: 'installing', takeover: null, job, actions: { install: false, remove: false, cancel: true } });
  const h = compHarness({ state: takeoverState(env, { job }) });
  const row = h.buildCompRow(env).node;
  assert.ok(row.textContent.includes('comp.stTakeover') && row.textContent.includes('comp.phWaiting'));
  assert.deepEqual(row.buttons().map((b) => [b.textContent, b.disabled]), [['comp.cancel', false]]);
  row.buttons()[0].click();
  assert.deepEqual(h.calls.pop(), ['send', 'python-env', 'cancel']);
  assert.doesNotMatch(h.buildCompRow({ ...env, downloadSize: 26214400, installedSize: 104857600 }).node.textContent, /comp\.(download|installedSize)\|/);
  const running = 'comp.tkRunning|{"phase":"comp.phWaiting","name":"comp.namePython"}';
  assert.deepEqual(h.compNotes(mangaBlocked()).map((n) => n.text), [running]);
  assert.deepEqual(h.compNotes(mangaBlocked({ blockers: ['EXTERNAL_ENV', 'NEEDS_PYTHON_ENV', 'LOW_DISK'] })).map((n) => n.text), [running, 'comp.bkLowDisk']);
  assert.deepEqual(h.buildCompRow(mangaBlocked()).node.buttons(), []);
  const before = h.compRowSig(mangaBlocked());
  h.env.state.comp.job = takeoverJob({ phase: 'swap' });
  assert.notEqual(h.compRowSig(mangaBlocked()), before);
});

test('換成新的：完成後寫舊的保留在哪個資料夾；失敗寫舊的沒動、可以再按；復原沒做完時不說舊的沒動', () => {
  const h = compHarness();
  const kept = h.compNotes(compBase({ status: 'installed', takeover: null, keptOldEnv: 'whisper-venv.old-20261224-ab12' })).map((n) => n.text);
  assert.deepEqual(kept, ['comp.tkKept|{"dir":"%LOCALAPPDATA%\\\\Yakuru\\\\whisper-venv.old-20261224-ab12"}']);
  const failed = oldEnv({ errorCode: 'COMPONENT_FILE_LOCKED' });
  const f = compHarness({ state: takeoverState(failed) });
  const want = 'comp.tkFailed|{"reason":"err:COMPONENT_FILE_LOCKED"}';
  assert.deepEqual(f.compNotes(failed).map((n) => n.text), [want, 'comp.tkAgain', 'comp.tkOld']);
  assert.deepEqual(f.compNotes(mangaBlocked()).map((n) => n.text), ['comp.bkExternalEnv', want, 'comp.tkAgain']);
  const pending = oldEnv({ status: 'failed', errorCode: 'RECOVERY_INCOMPLETE', actions: { install: true, remove: false, cancel: false } });
  const p = compHarness({ state: takeoverState(pending, { recovery: { id: 'python-env' } }) });
  const text = [pending, mangaBlocked()].map((c) => p.buildCompRow(c).node.textContent).join();
  assert.ok(!text.includes('comp.tkFailed') && !text.includes('comp.tkAgain') && text.includes('comp.failedReason|{"reason":"err:RECOVERY_INCOMPLETE"}'));
  assert.deepEqual(p.buildCompRow(pending).node.buttons().map((b) => [b.dataset.act, b.textContent]), [['takeover', 'comp.repair']]);
  for (const takeover of [null, { ...TAKEOVER, available: false, blockers: [] }, { ...TAKEOVER, available: false, blockers: ['LOW_DISK'] }]) {
    const stuck = { ...pending, takeover };
    const q = compHarness({ state: takeoverState(stuck, { recovery: { id: 'python-env' } }) });
    const row = q.buildCompRow(stuck).node;
    assert.deepEqual(row.buttons().map((b) => [b.dataset.act, b.textContent]), [['install', 'comp.repair']]);
    assert.ok(!(row.textContent + q.buildCompRow(mangaBlocked()).node.textContent).includes('comp.tkCannot'));
  }
});

test('換成新的：打開確認框、送出 takeover 都收；換環境期間直播與圖片設定不變灰', async () => {
  const state = { compBusy: null, compConfirm: null, comp: null };
  run({ fns: ['compOpenConfirm'], env: { state, compRecheckBusy: false, renderCompList() {}, compFocus() {} } }, 'compOpenConfirm("manga-local", "takeover")');
  assert.deepEqual(state.compConfirm, { id: 'manga-local', action: 'takeover' });
  assert.ok(run({ vars: ['COMP_ACTIONS'] }, 'COMP_ACTIONS').includes('takeover'));
  const avail = (job, components) => run({ fns: ['compAvailable'], env: { state: { comp: { job, components } } } }, 'compAvailable');
  const comps = [{ id: 'python-env', status: 'installing' }, { id: 'asr', status: 'blocked', blockers: ['NEEDS_PYTHON_ENV'] }, { id: 'image-render', status: 'blocked', blockers: ['EXTERNAL_ENV'] }];
  let f = avail(takeoverJob(), comps);
  assert.deepEqual(['python-env', 'asr', 'image-render'].map(f), [null, null, false]);
  f = avail(takeoverJob({ action: 'install' }), comps);
  assert.deepEqual(['python-env', 'asr'].map(f), [false, false]);
});

test('換成新的：三語都有字、按鈕名稱和句子裡提到的一致；元件區給一般人看的進度與錯誤不寫套件、虛擬環境', () => {
  for (const lang of LANGS) {
    const d = I18N[lang];
    for (const k of ['comp.tkAgain', 'comp.desc']) assert.ok(d[k].includes(d['comp.takeover']), `${lang} ${k}`);
    assert.ok(d['comp.tkKept'].includes('{dir}'), lang);
    assert.ok(d['comp.tkCfKeep'].includes('whisper-venv.old-'), `${lang} 確認框寫舊資料夾名的開頭`);
    assert.doesNotMatch(d['comp.nameAsrShort'] || '模型', /模型|model|モデル/i, `${lang} 換環境不下載模型，確認框的名稱不提模型`);
    assert.match(d['comp.nameAsr'], /模型|model|モデル/i, `${lang} 元件列的名稱照舊`);
    for (const k of ['comp.bkExternalEnv', 'comp.phPipDownload', 'comp.phVenv', 'comp.phPipInstall', 'err.COMPONENT_PIP_FAILED', 'err.COMPONENT_VENV_FAILED', 'err.COMPONENT_PIN_CONFLICT']) {
      assert.doesNotMatch(d[k], /套件|虛擬環境|packages?\b|virtual environment|パッケージ|仮想環境/i, `${lang} ${k}`);
    }
  }
});

test('環境頁的頁首提示：清單無效、找不到安裝位置、安裝紀錄讀不懂、上次的工作沒收完（有代號／讀不懂）各一則，都帶代碼', () => {
  const envNotices = run({ vars: ['COMP_NAMES'], fns: ['hasOwn', 'compName', 'envNotices'], env: { t: tVars, tk: tkId } }, 'envNotices');
  assert.deepEqual(envNotices(null), []);
  assert.deepEqual(envNotices({ manifestError: null, recovery: null, stateUnreadable: false, components: [] }), []);
  assert.deepEqual(envNotices({ manifestError: { code: 'MANIFEST_INVALID', details: [] } }), ['comp.noticeManifest|{"code":"MANIFEST_INVALID"}']);
  assert.deepEqual(envNotices({ manifestError: { code: 'NO_ROOT', details: [] } }), ['comp.noticeNoRoot|{"code":"NO_ROOT"}']);
  assert.deepEqual(envNotices({ manifestError: null, stateUnreadable: true, recovery: { id: 'asr' } }), [
    'comp.noticeState|{"code":"COMPONENT_STATE_UNREADABLE"}', 'comp.noticeRecovery|{"name":"comp.nameAsr","code":"RECOVERY_INCOMPLETE"}',
  ]);
  assert.deepEqual(envNotices({ recovery: { id: null } }), ['comp.noticeRecoveryBad|{"code":"COMPONENT_RECOVERY_PENDING"}']);
  for (const k of ['comp.noticeManifest', 'comp.noticeNoRoot', 'comp.noticeState', 'comp.noticeRecovery', 'comp.noticeRecoveryBad']) {
    for (const lang of LANGS) assert.ok(I18N[lang][k].includes('{code}'), `${lang} ${k} 帶代碼`);
  }
});

test('環境頁的上半：Node、Claude Code（找到與版本／找不到＋原因）、顯示卡與顯示卡記憶體（沒有就寫沒有 NVIDIA 顯示卡）、磁碟剩餘空間', () => {
  function draw(comp, iso = null) {
    const nodes = {};
    const $ = (id) => (nodes[id] = nodes[id] || { textContent: '', hidden: false, removeAttribute() {} });
    run({ fns: ['isoReasonText', 'claudeMissing', 'setTitle', 'formatSize', 'claudeFallbackText', 'renderEnvInfo'],
      env: { state: { comp, iso }, $, t: tVars, tk: tkId, hasKey: (k) => k === 'isoReason.CLAUDE_NOT_FOUND' } }, 'renderEnvInfo()');
    return Object.fromEntries(['env-node', 'env-claude', 'env-claude-reason', 'env-gpu', 'env-disk'].map((k) => [k, nodes[k].hidden ? '(hidden)' : nodes[k].textContent]));
  }
  assert.deepEqual(draw({ env: { node: 'v22.12.0', claude: { found: true, version: '2.1.0' }, gpu: { name: 'NVIDIA GeForce RTX 4070', vramMb: 12282 }, diskFreeBytes: 214748364800 } }), {
    'env-node': 'v22.12.0', 'env-claude': 'env.claudeFound|{"v":"2.1.0"}', 'env-claude-reason': '(hidden)',
    'env-gpu': 'env.gpuValue|{"name":"NVIDIA GeForce RTX 4070","vram":"12.0 GB"}', 'env-disk': '200.0 GB',
  });
  assert.deepEqual(draw({ env: { node: 'v22.12.0', claude: { found: false, version: null }, gpu: null, diskFreeBytes: null } }, { ok: false, reasonCode: 'CLAUDE_NOT_FOUND', reason: '...' }), {
    'env-node': 'v22.12.0', 'env-claude': 'env.claudeMissing', 'env-claude-reason': 'iso.reason|{"msg":"isoReason.CLAUDE_NOT_FOUND"}',
    'env-gpu': 'env.gpuNone', 'env-disk': '—',
  });
  assert.equal(draw({ manifestError: { code: 'NO_ROOT' }, env: { node: 'v22', claude: null, gpu: null, diskFreeBytes: null } })['env-gpu'], '—', '沒有安裝位置時伺服器不查顯示卡');
  assert.equal(draw(null)['env-node'], '—');
});

test('找不到 Claude Code 的標示：環境頁、寫作輔助、圖片翻譯、直播字幕（引擎是 Claude 時）的頁首提示，與模型分頁只能選 Claude 的那幾列', () => {
  const TASKS = ['webpage', 'selection', 'input', 'write', 'subtitles', 'image', 'live'];
  function marks({ iso = null, comp = null, engine = 'claude', write = null, meta = { plamoTasks: ['webpage', 'selection', 'input', 'subtitles'], googleTasks: ['webpage'] } } = {}) {
    const nodes = {};
    const $ = (id) => (nodes[id] = nodes[id] || { hidden: true });
    const settings = { ...config.toPublicSettings(config.defaultConfig()) };
    settings.live = { ...settings.live, engine };
    if (write) settings.models = { ...settings.models, write };
    run({ fns: ['liveAvailable', 'lv', 'mdl', 'plamoTaskList', 'plamoSelectable', 'claudeMissing', 'claudeOnlyTask', 'renderClaudeMarks'], env: { state: { settings, meta, iso, comp }, $ } }, 'renderClaudeMarks()');
    return Object.keys(nodes).filter((k) => !nodes[k].hidden).sort();
  }
  const ALL = ['env-claude-banner', 'img-claude-gate', 'live-claude-gate', 'm-claude-image', 'm-claude-write', 'wrt-claude-gate'];
  assert.deepEqual(marks(), [], 'Claude 找得到：都不顯示');
  assert.deepEqual(marks({ iso: { ok: false, reasonCode: 'TOOLS_NOT_EMPTY' } }), [], '別的自檢原因不算');
  assert.deepEqual(marks({ iso: { ok: false, reasonCode: 'CLAUDE_NOT_FOUND' } }), ALL);
  assert.deepEqual(marks({ iso: { ok: false, reasonCode: 'CLAUDE_NOT_FOUND' }, engine: 'plamo' }), ALL.filter((k) => k !== 'live-claude-gate'), '直播選 PLaMo 3（本機）不提示');
  // 各功能都能選 Google（plans/yakuru-google-all-tasks.md）：直播選 Google 不提示；寫作選 Google 不顯示頁首「需要 Claude Code」；
  // 伺服器的 googleTasks 列了寫作 → 模型分頁的寫作列不再是「只能選 Claude」
  const NEW_META = { plamoTasks: ['webpage', 'selection', 'input', 'subtitles'], googleTasks: ['webpage', 'selection', 'input', 'subtitles', 'write', 'live'] };
  const NF = { ok: false, reasonCode: 'CLAUDE_NOT_FOUND' };
  assert.deepEqual(marks({ iso: NF, meta: NEW_META }), ['env-claude-banner', 'img-claude-gate', 'live-claude-gate', 'm-claude-image', 'wrt-claude-gate']);
  assert.deepEqual(marks({ iso: NF, meta: NEW_META, engine: 'google' }), ['env-claude-banner', 'img-claude-gate', 'm-claude-image', 'wrt-claude-gate'], '直播選 Google 不提示');
  assert.deepEqual(marks({ iso: NF, meta: NEW_META, write: 'google' }), ['env-claude-banner', 'img-claude-gate', 'live-claude-gate', 'm-claude-image'], '寫作選 Google 不提示');
  assert.deepEqual(marks({ write: 'google', meta: NEW_META }), [], 'Claude 找得到：都不顯示');
  assert.deepEqual(marks({ comp: { env: { claude: { found: false } } } }), ALL, '元件清單的 env.claude.found=false 也算');
  assert.deepEqual(marks({ iso: { ok: false, reasonCode: 'CLAUDE_NOT_FOUND' }, meta: {} }).filter((k) => k.startsWith('m-claude-')), TASKS.map((k) => `m-claude-${k}`).sort(), '舊伺服器（沒有 PLaMo／Google 選項）：每一列都只能選 Claude');
  for (const task of TASKS) {
    const tag = markupTag(`m-claude-${task}`);
    assert.equal(attrOf(tag, 'data-i18n'), 'claude.needTag');
    assert.match(tag, /\shidden[\s>]/);
    assert.match(markup, new RegExp(`<span class="imt-scene-name" id="lbl-m-${task}">(?:(?!</span></span>).)*id="m-claude-${task}"`), `${task} 的標籤在那一列的名稱裡`);
  }
  for (const [id, page, gate] of [['wrt-claude-gate', 'write', 'wrt-us-gate'], ['img-claude-gate', 'image', 'img-us-gate'], ['live-claude-gate', 'live', 'live-us-gate']]) {
    const tag = markupTag(id);
    assert.equal(attrOf(tag, 'class'), 'imt-banner', `${id} 沿用 .imt-banner`);
    assert.match(tag, /\shidden[\s>]/);
    const pageAt = markup.indexOf(`id="page-${page}"`);
    const cardAt = markup.indexOf('class="imt-card"', pageAt);
    const at = markup.indexOf(`id="${id}"`);
    assert.ok(at > markup.indexOf(`id="${gate}"`) && at < cardAt, `${id} 在分頁上方、第一張卡片之前`);
  }
  assert.match(extractFn('renderLive'), /renderClaudeMarks\(\);/, '存檔後與初次載入都重畫（直播看翻譯引擎）');
  assert.match(extractFn('receiveStatus'), /noteIsolation\(st\);/, '伺服器分頁的定時更新也更新標示');
  assert.match(loadSrc(), /refreshClaudeStatus\(\);/, '載入時讀一次 /api/status');
});

test('讀 Claude 狀態：隔離自檢還在跑（ok 是 null）就隔一會再讀、有上限；讀不到保留上次的判斷；呼叫端開始的一輪先歸零、只有計時器的重讀才累加', async () => {
  const replies = [];
  const timers = [];
  const state = { iso: { ok: false, reasonCode: 'CLAUDE_NOT_FOUND' } };
  const env = {
    state, LOAD_TIMEOUT_MS: 8000, CLAUDE_STATUS_RETRY_MS: 3000, CLAUDE_STATUS_TRIES: 2, claudeStatusTimer: null, claudeStatusTries: 0,
    api: async () => { const r = replies.shift(); if (r instanceof Error) throw r; return r; },
    renderClaudeMarks() {}, renderEnvInfo() {}, renderGuide() {}, refreshCredit() {},
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout() {},
  };
  const src = [extractFn('noteIsolation'), extractAsyncFn('refreshClaudeStatus')].join('\n');
  const names = Object.keys(env);
  // eslint-disable-next-line no-new-func
  const refresh = new Function(...names, `${src}\nreturn refreshClaudeStatus;`)(...names.map((k) => env[k]));
  const pending = () => ({ isolation: { ok: null, reasonCode: null } });
  // 計時器觸發的重讀：等它讀完
  async function fire() {
    const t = timers.shift();
    assert.ok(t, '應該排了下一次');
    assert.equal(t.ms, 3000);
    replies.push(pending());
    await t.fn();
    await new Promise((r) => setImmediate(r));
  }
  replies.push(new Error('down'));
  await refresh();
  assert.deepEqual(state.iso, { ok: false, reasonCode: 'CLAUDE_NOT_FOUND' }, '讀不到：保留');
  assert.equal(timers.length, 0);
  replies.push(pending());
  await refresh();
  await fire();
  await fire();
  assert.equal(timers.length, 0, '計時器的重讀最多 CLAUDE_STATUS_TRIES 次');
  // 再由呼叫端（進環境頁、重新檢查）開始一輪：重新從 0 算
  replies.push(pending());
  await refresh();
  assert.equal(timers.length, 1, '新的一輪又可以重讀');
  await fire();
  await fire();
  assert.equal(timers.length, 0);
  replies.push({ isolation: { ok: true, reasonCode: null } });
  await refresh();
  assert.equal(state.iso.ok, true);
});

// ---------------------------------------------------------------------------
// Claude Code 沒裝／沒登入（plans/yakuru-claude-onboarding.md 第 4 步）：環境頁的「重新檢查」、暫時改用的一列
// ---------------------------------------------------------------------------

const CL_NONE = { webpage: null, selection: null, input: null, subtitles: null, live: null };
const clState = (state, fallback = CL_NONE, probing = false) => ({ state, since: 1, probing, fallback });

// claudeFallbackText() 配真的字典（某一種介面語言）執行
function fallbackText(cl, s, lang = 'zh-TW') {
  const dict = I18N[lang];
  const t = (k, vars) => String(dict[k]).replace(/\{(\w+)\}/g, (m, n) => (vars && n in vars ? vars[n] : m));
  return run({ vars: ['CLAUDE_FALLBACK_ORDER'], fns: ['liveAvailable', 'lv', 'mdl', 'imageAvailable', 'img', 'modelValue', 'claudeUsesTask', 'claudeFallbackText'], env: { t, tk: tkId } }, `claudeFallbackText(${JSON.stringify(cl)}, ${JSON.stringify(s)})`);
}

test('暫時改用的一列：字典三語都有、佔位符一致；只在沒裝／沒登入時有字，列出有備援的功能（只列非 null）與設定用 Claude 而沒有替代引擎的功能（暫停）', () => {
  const want = { 'env.fallbackUsing': ['{list}'], 'env.fallbackPaused': ['{list}'], 'env.fallbackNone': [], 'env.fallbackGoogle': ['{task}'], 'env.fallbackPlamo': ['{task}'], 'env.fallbackJoin': [] };
  for (const lang of LANGS) for (const [k, ph] of Object.entries(want)) assert.deepEqual(placeholders(I18N[lang][k] || ''), ph, `${lang} ${k}`);
  assert.equal(I18N['zh-TW']['env.fallbackUsing'], '目前暫時改用：{list}');
  assert.equal(I18N['zh-TW']['env.fallbackPlamo'], '{task}→本機模型');

  const settings = { ...config.toPublicSettings(config.defaultConfig()) }; // 預設全部用 Claude
  const fb = { webpage: 'google', selection: 'plamo', input: null, subtitles: null, live: null };
  assert.equal(fallbackText(clState('missing', fb), settings),
    '目前暫時改用：網頁翻譯→Google 翻譯、反白翻譯→本機模型；暫停：輸入框翻譯、影片字幕、直播字幕、寫作輔助、圖片翻譯');
  assert.equal(fallbackText(clState('not-logged-in', fb), settings, 'en'),
    'Temporarily using: Web page translation → Google Translate, Selected text → local model; Paused: Input box, Video subtitles, Live captions, Writing assistant, Image translation');
  assert.equal(fallbackText(clState('missing', fb), settings, 'ja'),
    '一時的に切り替え中：Web ページ翻訳→Google 翻訳、選択テキスト翻訳→ローカルモデル；停止中：入力欄翻訳、動画字幕、ライブ字幕、文章作成アシスト、画像翻訳');
  // 設定不是 Claude 的功能（選了 Google／PLaMo）不算暫停
  const mixed = { ...settings, models: { ...settings.models, input: 'plamo', subtitles: 'plamo', write: 'sonnet', image: 'sonnet' }, live: { ...settings.live, engine: 'plamo' } };
  assert.equal(fallbackText(clState('missing', { ...CL_NONE, webpage: 'google' }), mixed), '目前暫時改用：網頁翻譯→Google 翻譯；暫停：反白翻譯、寫作輔助、圖片翻譯');
  // 沒有任何備援：只列暫停
  assert.equal(fallbackText(clState('not-logged-in'), settings), '暫停：網頁翻譯、反白翻譯、輸入框翻譯、影片字幕、直播字幕、寫作輔助、圖片翻譯');
  // 設定還沒讀到又沒有備援：通用一句
  assert.equal(fallbackText(clState('missing'), null), '用到 Claude 的功能目前暫停');
  // 其他狀態、舊伺服器：沒有這一列
  for (const st of ['ok', 'unusable', null]) assert.equal(fallbackText(clState(st, fb), settings), '', String(st));
  assert.equal(fallbackText(null, settings), '');
  // 怪值不列成備援
  assert.equal(fallbackText(clState('missing', { webpage: 'bing' }), mixed), '暫停：網頁翻譯、反白翻譯、寫作輔助、圖片翻譯');
});

// renderEnvInfo() 配假 DOM
function envInfo({ comp = { env: { node: 'v22', claude: { found: true, version: '2.1.0' }, gpu: null, diskFreeBytes: null } }, iso = { ok: true, reasonCode: null }, claude = null, settings = null } = {}) {
  const nodes = {};
  const $ = (id) => (nodes[id] = nodes[id] || { textContent: '', hidden: false, removeAttribute() {} });
  run({ vars: ['CLAUDE_FALLBACK_ORDER'], fns: ['isoReasonText', 'claudeMissing', 'setTitle', 'formatSize', 'liveAvailable', 'lv', 'mdl', 'imageAvailable', 'img', 'modelValue', 'claudeUsesTask', 'claudeFallbackText', 'renderEnvInfo'],
    env: { state: { comp, iso, claude, settings }, $, t: tVars, tk: tkId, hasKey: (k) => k === 'isoReason.CLAUDE_NOT_FOUND' } }, 'renderEnvInfo()');
  return nodes;
}

test('環境頁 Claude Code 那一列：沒登入時原因行教登入；沒裝／沒登入時多一列「目前暫時改用」；最上面的提示新伺服器叫人按「重新檢查」、舊伺服器照舊叫人重開伺服器', () => {
  let n = envInfo({ claude: clState('not-logged-in', { ...CL_NONE, webpage: 'google' }), settings: { models: { webpage: 'sonnet' } } });
  assert.equal(n['env-claude'].textContent, 'env.claudeFound|{"v":"2.1.0"}');
  assert.equal(n['env-claude-reason'].hidden, false);
  assert.equal(n['env-claude-reason'].textContent, 'gs.engineLogin');
  assert.equal(n['env-claude-fallback'].hidden, false);
  assert.match(n['env-claude-fallback'].textContent, /^env\.fallbackUsing\|/);
  assert.equal(n['env-claude-notice'].textContent, 'claude.envNoticeRecheck');

  n = envInfo({ claude: clState('ok'), settings: { models: { webpage: 'sonnet' } } });
  assert.equal(n['env-claude-reason'].hidden, true);
  assert.equal(n['env-claude-fallback'].hidden, true);

  n = envInfo({ comp: { env: { node: 'v22', claude: { found: false }, gpu: null, diskFreeBytes: null } }, iso: { ok: false, reasonCode: 'CLAUDE_NOT_FOUND', reason: '...' }, claude: clState('missing'), settings: { models: { write: 'sonnet' } } });
  assert.equal(n['env-claude'].textContent, 'env.claudeMissing');
  assert.equal(n['env-claude-reason'].textContent, 'iso.reason|{"msg":"isoReason.CLAUDE_NOT_FOUND"}', '沒裝：原因行照舊');
  assert.equal(n['env-claude-fallback'].textContent, 'env.fallbackPaused|{"list":"task.write"}');

  // 舊伺服器（沒有 claude）：沒有新的一列、提示照舊
  n = envInfo({ iso: { ok: false, reasonCode: 'CLAUDE_NOT_FOUND', reason: '...' } });
  assert.equal(n['env-claude-fallback'].hidden, true);
  assert.equal(n['env-claude-notice'].textContent, 'claude.envNotice');
  const tag = markupTag('env-claude-fallback');
  assert.match(tag, /\shidden[\s>]/);
  assert.ok(markup.indexOf('id="env-claude-fallback"') > markup.indexOf('id="env-claude-reason"') && markup.indexOf('id="env-claude-fallback"') < markup.indexOf('id="env-claude"'), '在 Claude Code 那一列的說明裡');
  assert.equal(attrOf(markupTag('env-claude-notice'), 'data-i18n'), null, '提示文字由腳本設定（換語言時 applyStatic 不會蓋掉）');
});

test('找不到 Claude Code 的判斷：新伺服器以 claude.state 為準（沒裝＝找不到；可以用、沒登入＝找得到）；還沒確認、unusable、舊伺服器照舊看自檢與元件清單', () => {
  const f = (st) => run({ fns: ['claudeMissing'], env: { state: st } }, 'claudeMissing()');
  const stale = { env: { claude: { found: false } } };
  assert.equal(f({ claude: clState('missing'), iso: { ok: null } }), true);
  assert.equal(f({ claude: clState('ok'), iso: { ok: true }, comp: stale }), false, '裝好按了重新檢查：元件清單還是舊的也不標');
  assert.equal(f({ claude: clState('not-logged-in'), iso: { ok: true } }), false);
  assert.equal(f({ claude: clState(null), iso: { ok: false, reasonCode: 'CLAUDE_NOT_FOUND' } }), true, '還沒確認：照舊');
  assert.equal(f({ claude: clState('unusable'), iso: { ok: false, reasonCode: 'CLAUDE_UNUSABLE' }, comp: stale }), false);
  assert.equal(f({ claude: null, iso: { ok: false, reasonCode: 'CLAUDE_NOT_FOUND' } }), true, '舊伺服器');
  assert.equal(f({ claude: null, iso: null, comp: stale }), true);
});

test('讀 Claude 狀態：noteIsolation 記下 /api/status 的 claude（舊伺服器沒有 → null）；claude.state 還沒確認或正在確認時也隔一會再讀', async () => {
  const replies = [];
  const timers = [];
  const state = { iso: null, claude: null };
  const env = {
    state, LOAD_TIMEOUT_MS: 8000, CLAUDE_STATUS_RETRY_MS: 3000, CLAUDE_STATUS_TRIES: 3, claudeStatusTimer: null, claudeStatusTries: 0,
    api: async () => replies.shift(),
    renderClaudeMarks() {}, renderEnvInfo() {}, renderGuide() {}, refreshCredit() {},
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout() {},
  };
  const src = [extractFn('noteIsolation'), extractAsyncFn('refreshClaudeStatus')].join('\n');
  const names = Object.keys(env);
  // eslint-disable-next-line no-new-func
  const refresh = new Function(...names, `${src}\nreturn refreshClaudeStatus;`)(...names.map((k) => env[k]));
  replies.push({ isolation: { ok: true }, claude: clState(null) });
  await refresh();
  assert.deepEqual(state.claude, clState(null));
  assert.equal(timers.length, 1, '還沒確認：再讀');
  timers.length = 0;
  replies.push({ isolation: { ok: true }, claude: clState('ok', CL_NONE, true) });
  await refresh();
  assert.equal(timers.length, 1, '正在確認：再讀');
  timers.length = 0;
  replies.push({ isolation: { ok: true }, claude: clState('not-logged-in') });
  await refresh();
  assert.equal(timers.length, 0, '確認好了就不再讀');
  replies.push({ isolation: { ok: true } });
  await refresh();
  assert.equal(state.claude, null, '舊伺服器');
  assert.equal(timers.length, 0);
  replies.push({ isolation: { ok: true }, claude: 'x' });
  await refresh();
  assert.equal(state.claude, null, '不是物件就當沒有');
});

// recheckClaude() 與兩個「重新檢查」按鈕的處理，配假物件執行
function recheckHarness({ claude = clState('not-logged-in'), reply = { ok: true, claude: clState('ok') }, compBusy = false } = {}) {
  const calls = [];
  const statuses = [];
  const nodes = {};
  const handlers = {};
  const $ = (id) => (nodes[id] = nodes[id] || { disabled: false, addEventListener: (ev, fn) => { handlers[id] = fn; } });
  const state = { claude, iso: { ok: true } };
  const env = {
    state, $, CLAUDE_RECHECK_TIMEOUT_MS: 45000, compRecheckBusy: compBusy,
    api: async (method, p, body, timeout) => {
      calls.push(['api', method, p, body, timeout, nodes['env-recheck'] && nodes['env-recheck'].disabled]);
      if (reply instanceof Error) throw reply;
      return reply;
    },
    msg: (k) => () => k,
    setStatus: (key, kind, text) => statuses.push([key, kind, typeof text === 'function' ? text() : text]),
    setErrorStatus: (key, err) => statuses.push([key, 'error', err.code]),
    renderClaudeMarks: () => calls.push('marks'), renderEnvInfo: () => calls.push('envInfo'), renderGuide: () => calls.push('guide'),
    refreshClaudeStatus: async () => calls.push('status'),
    refreshComponents: async (recheck) => { calls.push(['components', recheck]); statuses.push(['env', 'success', 'status.refreshed']); },
  };
  const a = mainCode.indexOf('\n  var claudeRecheckBusy = false;');
  const b = mainCode.indexOf("\n  document.addEventListener('visibilitychange'", a);
  assert.ok(a > 0 && b > a, '找不到重新檢查的程式，解析可能壞了');
  const names = Object.keys(env);
  // eslint-disable-next-line no-new-func
  const api = new Function(...names, `${mainCode.slice(a + 1, b)}\nreturn { recheckClaude, busy: () => claudeRecheckBusy };`)(...names.map((k) => env[k]));
  return { ...api, calls, statuses, nodes, handlers, state };
}

test('重新檢查（環境頁）：新伺服器先 POST /api/claude/recheck（內容 {}、長逾時、在途時按鈕停用並顯示「檢查中…」），再讀狀態、重讀元件；舊伺服器照舊不送 POST', async () => {
  let h = recheckHarness();
  await h.handlers['env-recheck']();
  assert.deepEqual(h.calls.filter((c) => Array.isArray(c) && c[0] === 'api'), [['api', 'POST', '/api/claude/recheck', {}, 45000, true]]);
  assert.deepEqual(h.state.claude, clState('ok'), '用回應的 claude');
  const order = h.calls.map((c) => (Array.isArray(c) ? c[0] : c));
  assert.ok(order.indexOf('api') < order.indexOf('status') && order.indexOf('status') < order.indexOf('components'), `先重新檢查、再讀狀態、再重讀元件：${order}`);
  assert.deepEqual(h.calls.find((c) => Array.isArray(c) && c[0] === 'components'), ['components', true]);
  assert.deepEqual(h.statuses[0], ['env', 'pending', 'env.rechecking']);
  assert.equal(h.nodes['env-recheck'].disabled, false, '做完按鈕恢復');
  assert.equal(h.busy(), false);

  // 失敗：顯示錯誤（元件讀完也不被蓋掉）、照樣讀狀態與元件
  h = recheckHarness({ reply: Object.assign(new Error('x'), { code: 'REQUEST_TIMEOUT' }) });
  await h.handlers['env-recheck']();
  assert.deepEqual(h.statuses[h.statuses.length - 1], ['env', 'error', 'REQUEST_TIMEOUT']);
  assert.deepEqual(h.state.claude, clState('not-logged-in'), '失敗時保留上次的狀態');
  assert.ok(h.calls.includes('status'));

  // 舊伺服器：不送 POST，照舊重讀元件與狀態
  h = recheckHarness({ claude: null });
  await h.handlers['env-recheck']();
  assert.deepEqual(h.calls, [['components', true], 'status']);

  // 元件的重新檢查在途：不重複送
  h = recheckHarness({ compBusy: true });
  await h.handlers['env-recheck']();
  assert.deepEqual(h.calls, []);
});

test('重新檢查（開始使用第 4 步）：POST /api/claude/recheck 後重畫第 4 步並讀狀態；在途時再按不重複送；狀態寫在第 4 步下面（st-gs）', async () => {
  const h = recheckHarness();
  const p = h.recheckClaude('gs');
  assert.equal(h.busy(), true);
  assert.equal(h.nodes['env-recheck'].disabled, true, '在途時環境頁的按鈕也停用');
  h.handlers['gs-recheck']();
  await p;
  assert.equal(h.calls.filter((c) => Array.isArray(c) && c[0] === 'api').length, 1, '在途時再按不重複送');
  assert.deepEqual(h.statuses, [['gs', 'pending', 'env.rechecking'], ['gs', '', null]]);
  assert.ok(h.calls.includes('guide') && h.calls.includes('status'));
  const h2 = recheckHarness({ claude: null });
  h2.handlers['gs-recheck']();
  assert.equal(h2.calls.length, 0, '舊伺服器不送');
});

test('重新檢查：元件的重新檢查回來時，Claude 的重新檢查還在途就不放開環境頁的按鈕', () => {
  assert.match(extractAsyncFn('refreshComponents'), /compRecheckBusy = false;\s*\$\('env-recheck'\)\.disabled = claudeRecheckBusy;/);
  assert.match(extractAsyncFn('recheckClaude'), /api\('POST', '\/api\/claude\/recheck', \{\}, CLAUDE_RECHECK_TIMEOUT_MS\)/);
});

// ---------------------------------------------------------------------------
// 環境分頁：獨立審查的 8 條（plans/imt-lite-dist-stage2.md 第 2 包的修正）
// ---------------------------------------------------------------------------

test('審查#1 有裝但不能用（CLAUDE_UNUSABLE）：原因行寫「無法啟動 Claude Code」＋伺服器的細節（看得到，不只在 title）；不叫人安裝、不標「需要 Claude Code」', () => {
  for (const lang of LANGS) {
    const v = I18N[lang]['isoReason.CLAUDE_UNUSABLE'];
    assert.match(v, /Claude Code/, lang);
    assert.doesNotMatch(v, /安裝|install|インストール|モデル|Models|模型/i, `${lang}：不叫人安裝、不叫人換引擎`);
    assert.ok(I18N[lang]['iso.reasonDetail'].includes('{msg}') && I18N[lang]['iso.reasonDetail'].includes('{detail}'), lang);
  }
  assert.equal(I18N['zh-TW']['isoReason.CLAUDE_UNUSABLE'], '無法啟動 Claude Code');
  const detail = '不支援用 .cmd 包裝檔啟動 claude（必須經 shell，引數無法安全跳脫）：請改指向 claude.exe 或 cli.js';
  const unusable = { ok: false, reasonCode: 'CLAUDE_UNUSABLE', reason: detail };
  const isoReasonText = run({ fns: ['isoReasonText'], env: { t: tVars, hasKey: (k) => k === 'isoReason.CLAUDE_UNUSABLE' || k === 'isoReason.CLAUDE_NOT_FOUND' } }, 'isoReasonText');
  assert.equal(isoReasonText(unusable), `iso.reasonDetail|${JSON.stringify({ msg: 'isoReason.CLAUDE_UNUSABLE', detail })}`, '細節直接寫出來（伺服器分頁的狀態卡與環境頁都用這個）');
  assert.equal(isoReasonText({ ok: false, reasonCode: 'CLAUDE_UNUSABLE', reason: null }), 'isoReason.CLAUDE_UNUSABLE', '沒有細節就只寫代碼的說明');
  assert.equal(isoReasonText({ ok: false, reasonCode: 'CLAUDE_NOT_FOUND', reason: '找不到…' }), 'isoReason.CLAUDE_NOT_FOUND', '找不到：照舊（細節只放 title）');
  assert.match(extractFn('drawStatus'), /var why = isoReasonText\(iso\);/, '伺服器分頁的狀態卡也走 isoReasonText');

  // 環境頁 Claude 那一列：寫「無法啟動」，不寫「找不到」也不寫「找到了」
  const nodes = {};
  const $ = (id) => (nodes[id] = nodes[id] || { textContent: '', hidden: false, removeAttribute() {} });
  run({ fns: ['isoReasonText', 'claudeMissing', 'setTitle', 'formatSize', 'claudeFallbackText', 'renderEnvInfo'],
    env: { state: { comp: { env: { node: 'v22', claude: { found: true, version: null }, gpu: null, diskFreeBytes: null } }, iso: unusable }, $, t: tVars, tk: tkId,
      hasKey: (k) => k === 'isoReason.CLAUDE_UNUSABLE' } }, 'renderEnvInfo()');
  assert.equal(nodes['env-claude'].textContent, 'env.claudeUnusable');
  assert.equal(nodes['env-claude-reason'].hidden, false);
  assert.ok(nodes['env-claude-reason'].textContent.includes(detail), '原因行看得到細節');

  // 「需要 Claude Code」的標示：不能用≠沒裝
  function marks(iso, comp = null) {
    const ns = {};
    const $$ = (id) => (ns[id] = ns[id] || { hidden: true });
    const settings = { ...config.toPublicSettings(config.defaultConfig()) };
    run({ fns: ['liveAvailable', 'lv', 'mdl', 'plamoTaskList', 'plamoSelectable', 'claudeMissing', 'claudeOnlyTask', 'renderClaudeMarks'],
      env: { state: { settings, meta: { plamoTasks: [], googleTasks: [] }, iso, comp }, $: $$ } }, 'renderClaudeMarks()');
    return Object.keys(ns).filter((k) => !ns[k].hidden);
  }
  assert.deepEqual(marks(unusable), []);
  assert.deepEqual(marks(unusable, { env: { claude: { found: false } } }), [], '舊伺服器把不能用也回 found:false：以自檢的代碼為準');
  assert.ok(marks({ ok: false, reasonCode: 'CLAUDE_NOT_FOUND' }).includes('env-claude-banner'), '找不到才標');
  for (const lang of LANGS) assert.ok(I18N[lang]['env.claudeUnusable'], lang);
});

test('審查#2 大小：0 當成不知道（不顯示；確認框寫「不明」）；external／unavailable 不列大小；unavailable 不列 blockers——用 components.js 真的 describe() 輸出', async () => {
  const os = require('node:os');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-settings-comp-'));
  const ids = [...componentsMod.COMPONENT_IDS];
  const comps = componentsMod.createComponents({
    root, hfHubDir: path.join(root, 'hf'), manifest: { schema: 1, components: Object.fromEntries(ids.map((id) => [id, { available: false }])) },
    execGpu: async () => null, diskFree: () => 500 * 1073741824, log: { info() {}, warn() {} },
  });
  const d = await comps.describe();
  fs.rmSync(root, { recursive: true, force: true });
  const plamo = d.components.find((c) => c.id === 'plamo-2b');
  assert.equal(plamo.status, 'unavailable');
  assert.equal(plamo.downloadSize, 0, '伺服器真的回 0');
  assert.equal(plamo.installedSize, null);
  assert.ok(plamo.blockers.length > 0, '伺服器還是會回 blockers（NEEDS_LLAMA_SERVER／NO_NVIDIA_GPU）');
  const h = compHarness();
  for (const c of d.components) {
    const text = h.buildCompRow(c).node.textContent;
    assert.ok(!text.includes('comp.download') && !text.includes('comp.installedSize'), `${c.id}：不列「下載 0.0 MB」`);
    assert.ok(!text.includes('0.0 MB'), c.id);
    if (c.status === 'unavailable') assert.ok(!/comp\.bk[A-Z]/.test(text), `${c.id}：不能裝就不列前置條件`);
  }
  assert.deepEqual(h.compNotes(plamo).map((n) => n.text), ['comp.manualPlamo|{"file":"plamo-3-translate-2b-Q4_K_M.gguf"}'], 'unavailable 只留手動放檔說明');
  // missing 但大小是 0／null：不列；確認框寫「不明」
  const h2 = compHarness({ state: { compConfirm: { id: 'python-env', action: 'install' } } });
  const row = h2.buildCompRow(compBase({ downloadSize: 0, installedSize: null, actions: { install: true, remove: false, cancel: false } })).node;
  assert.ok(!row.textContent.includes('comp.download|'));
  assert.ok(row.textContent.includes('comp.cfDownload|{"size":"comp.cfUnknown"}'));
  assert.ok(row.textContent.includes('comp.cfInstalled|{"size":"comp.cfUnknown"}'));
  // external／unavailable 就算有大小也不列
  for (const status of ['external', 'unavailable']) {
    const t = h.buildCompRow(compBase({ status, downloadSize: 26214400, installedSize: 104857600 })).node.textContent;
    assert.ok(!t.includes('comp.download') && !t.includes('comp.installedSize'), status);
  }
  const t2 = h.buildCompRow(compBase({ status: 'missing', downloadSize: 26214400, installedSize: 104857600 })).node.textContent;
  assert.ok(t2.includes('comp.download|{"size":"25.0 MB"}') && t2.includes('comp.installedSize|{"size":"100 MB"}'), '有值的照列');
});

test('審查#3 重新檢查在途時，一般重讀（切回分頁、進環境頁、送出後重讀）不發、等它回來再讀；「檢查中…」不會留在畫面上', async () => {
  const calls = [];
  const replies = [];
  const statusData = {};
  const state = { comp: null, compErr: null, page: 'env', loaded: true };
  const env = {
    state, statusData, compSeq: 0, compRecheckBusy: false, claudeRecheckBusy: false, compRefreshQueued: false, COMP_LOAD_TIMEOUT_MS: 120000,
    api: (method, url) => { calls.push(`${method} ${url}`); return replies.shift()(); },
    $: () => ({ disabled: false }), msg: (k) => () => k, formatApiError: (e) => e.code, serverText: () => '',
    setStatus: (key, kind, text) => { statusData[key] = text ? { kind, text: typeof text === 'function' ? text() : text } : null; },
    renderEnv() {}, renderCompList() {}, scheduleCompPoll() {}, stopCompPolling() {},
  };
  const names = Object.keys(env);
  // eslint-disable-next-line no-new-func
  const refresh = new Function(...names, `${extractAsyncFn('refreshComponents')}\nreturn refreshComponents;`)(...names.map((k) => env[k]));
  let release;
  replies.push(() => new Promise((r) => { release = () => r({ components: [{ id: 'rechecked' }] }); }));
  replies.push(async () => ({ components: [{ id: 'after' }] }));
  const p1 = refresh(true);
  assert.equal(statusData.env.kind, 'pending');
  await refresh(false); // visibilitychange 的重讀
  assert.deepEqual(calls, ['GET /api/components?recheck=1'], '重新檢查在途：一般重讀不發');
  release();
  await p1;
  await new Promise((r) => setImmediate(r));
  assert.notEqual(statusData.env && statusData.env.kind, 'pending', '「檢查中…」清掉了');
  assert.equal(statusData.env.kind, 'success');
  assert.deepEqual(calls, ['GET /api/components?recheck=1', 'GET /api/components'], '重新檢查回來後補讀一次');
  assert.deepEqual(state.comp, { components: [{ id: 'after' }] });

  // 舊的一般讀取被新的取代時，若 env 還掛著 pending 也清掉
  statusData.env = { kind: 'pending', text: 'env.rechecking' };
  let releaseOld;
  replies.push(() => new Promise((r) => { releaseOld = () => r({ components: [{ id: 'old' }] }); }));
  replies.push(async () => ({ components: [{ id: 'new' }] }));
  const p2 = refresh(false);
  await refresh(false);
  releaseOld();
  await p2;
  assert.equal(statusData.env, null, '讀取結束時沒有重新檢查在途：pending 清掉');
});

test('審查#4 復原沒做完（state.comp.recovery 指到這個元件）時按鈕是「修復」，不是「再試一次」', () => {
  const h = compHarness({ state: { comp: { recovery: { id: 'python-env' } } } });
  let row = h.buildCompRow(compBase({ status: 'failed', errorCode: 'COMPONENT_HASH_MISMATCH', actions: { install: true, remove: false, cancel: false } })).node;
  assert.deepEqual(row.buttons().map((b) => b.textContent), ['comp.repair']);
  row = h.buildCompRow(compBase({ id: 'asr', status: 'failed', errorCode: 'COMPONENT_HASH_MISMATCH', actions: { install: true, remove: false, cancel: false } })).node;
  assert.deepEqual(row.buttons().map((b) => b.textContent), ['comp.retry'], '別的元件照舊');
});

test('審查#5 動作的 POST 用元件的長逾時；重新檢查在途時各列的動作按鈕停用；逾時後重讀看到工作在跑就清掉那則錯誤', async () => {
  async function send(id, action, { fail, after } = {}) {
    const calls = [];
    const statuses = [];
    const state = { compBusy: null, compConfirm: null, comp: null };
    const env = {
      state, COMP_ACTIONS: ['install', 'remove', 'cancel'], LOAD_TIMEOUT_MS: 8000, COMP_LOAD_TIMEOUT_MS: 120000, compRecheckBusy: false,
      api: async (method, url, body, timeout) => { calls.push([method, url, timeout]); if (fail) throw Object.assign(new Error(), { code: fail }); return { ok: true }; },
      msg: (k) => () => k, formatApiError: (e) => `err:${e.code}`, serverText: () => '',
      setStatus: (key, kind, text) => statuses.push([key, kind, typeof text === 'function' ? text() : text]),
      renderCompList() {},
      refreshComponents: async () => { if (after) state.comp = after; },
    };
    const names = Object.keys(env);
    // eslint-disable-next-line no-new-func
    const f = new Function(...names, `${extractAsyncFn('compSend')}\nreturn compSend;`)(...names.map((k) => env[k]));
    await f(id, action);
    return { calls, statuses };
  }
  let r = await send('asr', 'install');
  assert.deepEqual(r.calls, [['POST', '/api/components/install', 120000]], '和元件 GET 一樣的長逾時');
  const running = { job: { id: 'asr', action: 'install', phase: 'stopping' }, components: [] };
  r = await send('asr', 'install', { fail: 'REQUEST_TIMEOUT', after: running });
  assert.deepEqual(r.statuses.pop(), ['comp', '', null], '逾時但工作其實開始了：清掉錯誤');
  r = await send('asr', 'install', { fail: 'REQUEST_TIMEOUT', after: { job: null, components: [] } });
  assert.deepEqual(r.statuses.pop(), ['comp', 'error', 'err:REQUEST_TIMEOUT'], '沒有工作：錯誤留著');
  r = await send('asr', 'install', { fail: 'COMPONENT_IN_USE', after: running });
  assert.deepEqual(r.statuses.pop(), ['comp', 'error', 'err:COMPONENT_IN_USE'], '不是逾時的錯誤不清');

  const h = compHarness({ recheckBusy: true });
  let row = h.buildCompRow(compBase({ status: 'installed', actions: { install: false, remove: true, cancel: false } })).node;
  assert.deepEqual(row.buttons().map((b) => [b.dataset.act, b.disabled]), [['remove', true]], '重新檢查在途：動作按鈕停用');
  const job = { id: 'asr', action: 'install', phase: 'download', progress: null, cancelRequested: false, cancellable: true };
  row = h.buildCompRow(compBase({ id: 'asr', status: 'installing', job, actions: { install: false, remove: false, cancel: true } })).node;
  assert.equal(row.querySelector('[data-act="cancel"]').disabled, true);
  const h2 = compHarness();
  assert.notEqual(h2.env.compRecheckBusy, true);
  assert.match(extractAsyncFn('refreshComponents'), /compRecheckBusy = true;[\s\S]*?renderCompList\(\);/, '開始重新檢查時重畫清單（按鈕才會停用）');
  assert.match(extractFn('compRowSig'), /compRecheckBusy/, '列的簽名含重新檢查在途');
});

test('審查#6 延後取消：actions.cancel 就可按；不能中途停的階段按了顯示「已要求取消…」；取消中停用；取消後的還原寫「正在取消並還原」', async () => {
  const h = compHarness();
  const job = { id: 'asr', action: 'install', phase: 'pip-install', progress: null, cancelRequested: false, cancellable: false };
  let row = h.buildCompRow(compBase({ id: 'asr', status: 'installing', job, actions: { install: false, remove: false, cancel: true } })).node;
  const btn = row.querySelector('[data-act="cancel"]');
  assert.equal(btn.disabled, false);
  btn.click();
  assert.deepEqual(h.calls.pop(), ['send', 'asr', 'cancel']);
  row = h.buildCompRow(compBase({ id: 'asr', status: 'installing', job: { ...job, cancelRequested: true }, actions: { install: false, remove: false, cancel: false } })).node;
  assert.deepEqual(row.buttons().map((b) => [b.textContent, b.disabled]), [['comp.cancelling', true]]);
  row = h.buildCompRow(compBase({ id: 'asr', status: 'installing', job: { ...job, phase: 'rollback', cancelRequested: true }, actions: { install: false, remove: false, cancel: false } })).node;
  assert.ok(row.textContent.includes('comp.phCancelRollback') && !row.textContent.includes('comp.phRollback'), '使用者要求取消後的還原');
  row = h.buildCompRow(compBase({ id: 'asr', status: 'installing', job: { ...job, phase: 'rollback' }, actions: { install: false, remove: false, cancel: true } })).node;
  assert.ok(row.textContent.includes('comp.phRollback'), '失敗後的還原照舊');

  // 送出取消：伺服器回 deferred → 狀態列寫「已要求取消，會在這個步驟結束後停下並還原」
  const statuses = [];
  const state = { compBusy: null, compConfirm: null, comp: null };
  const env = {
    state, COMP_ACTIONS: ['install', 'remove', 'cancel'], LOAD_TIMEOUT_MS: 8000, COMP_LOAD_TIMEOUT_MS: 120000, compRecheckBusy: false,
    api: async () => ({ ok: true, id: 'asr', cancelRequested: true, deferred: true }),
    msg: (k) => () => k, formatApiError: (e) => `err:${e.code}`, serverText: () => '',
    setStatus: (key, kind, text) => statuses.push([key, kind, typeof text === 'function' ? text() : text]),
    renderCompList() {}, refreshComponents: async () => {},
  };
  const names = Object.keys(env);
  // eslint-disable-next-line no-new-func
  const f = new Function(...names, `${extractAsyncFn('compSend')}\nreturn compSend;`)(...names.map((k) => env[k]));
  await f('asr', 'cancel');
  assert.deepEqual(statuses.pop(), ['comp', 'success', 'comp.cancelQueued']);
  assert.equal(I18N['zh-TW']['comp.cancelQueued'], '已要求取消，會在這個步驟結束後停下並還原');
  assert.equal(I18N['zh-TW']['comp.phCancelRollback'], '正在取消並還原');
  for (const lang of LANGS) assert.ok(I18N[lang]['comp.cancelQueued'] && I18N[lang]['comp.phCancelRollback'], lang);
});

test('審查#8 離開環境頁時，開著的確認框收起並重畫清單（回來不會還留著、還能按）', () => {
  function go(hash, { page = 'env', confirm = { id: 'asr', action: 'install' } } = {}) {
    const calls = [];
    const state = { page, loaded: true, settings: {}, compConfirm: confirm };
    const env = {
      state, location: { hash }, navLinks: [], openDropdown: null, ALL_PAGES: ['env', 'server'], statusData: {}, window: { scrollTo() {} },
      $: () => ({ hidden: false }), resolvePage: (h) => h.slice(1), fitStatusBox() {}, plamoPage: () => false, refreshLiveStatus() {},
      refreshComponents: () => calls.push('refreshComponents'), refreshClaudeStatus: () => calls.push('refreshClaudeStatus'),
      stopCompPolling: () => calls.push('stop'), renderCompList: () => calls.push(['render', state.compConfirm]), syncPolling() {},
    };
    run({ fns: ['route'], env }, 'route()');
    return { calls, state };
  }
  let r = go('#server');
  assert.deepEqual(r.calls, ['stop', ['render', null]], '確認框收起後重畫');
  assert.equal(r.state.compConfirm, null);
  r = go('#server', { confirm: null });
  assert.deepEqual(r.calls, ['stop'], '沒有確認框就不重畫');
});

// ---------------------------------------------------------------------------
// 開始使用（安裝引導，plans/imt-lite-dist-stage3.md 3c）與側欄版本
// ---------------------------------------------------------------------------

const GS_KEYS = [
  'nav.start', 'gs.title', 'gs.desc', 'gs.stepDone',
  'gs.s1Title', 'gs.s1Desc', 'gs.s1Edge', 'gs.s1Chrome',
  'gs.s2Title', 'gs.s2Desc',
  'gs.s3Title', 'gs.s3Desc', 'gs.autoOn', 'gs.autoOff', 'gs.autoHow',
  'gs.s4Title', 'gs.s4Desc', 'gs.engineChecking', 'gs.engineOk', 'gs.engineMissing', 'gs.engineUnusable', 'gs.engineFailed',
  'gs.toModels', 'gs.toEnv', 'gs.doneDesc', 'gs.doneBtn', 'gs.doneAlready',
];
const GS_IDS = [
  'page-start', 'nav-start', 'gs-tm-edge', 'gs-tm-chrome', 'gs-us-install', 'gs-us-state', 'gs-auto-state', 'gs-engine', 'gs-to-env',
  'gs-to-models', 'gs-done', 'gs-done-desc', 'gs-s1-ok', 'gs-s2-ok', 'gs-s3-ok', 'gs-s4-ok',
];

test('開始使用：側欄項目固定顯示、在所有群組最上面；分頁一開始隱藏；#start 新舊伺服器都進得去；ALL_PAGES 有 start、PAGES 不變', () => {
  const nav = markupTag('nav-start');
  assert.equal(attrOf(nav, 'href'), '#start');
  assert.equal(attrOf(nav, 'data-page'), 'start');
  assert.doesNotMatch(nav, /\shidden[\s>]/, '側欄入口永遠看得到');
  const iStart = markup.indexOf('id="nav-start"');
  const iBasic = markup.indexOf('data-i18n="nav.groupBasic"');
  assert.ok(iStart > markup.indexOf('<nav class="imt-nav">') && iStart < iBasic, '在「基礎功能」群組之前');
  const page = markupTag('page-start');
  assert.match(page, /\shidden[\s>]/);
  assert.equal(attrOf(page, 'data-page'), 'start');
  assert.ok(markup.indexOf('id="page-start"') < markup.indexOf('id="page-general"'), '分頁放在基本設定之前');
  assert.deepEqual(run({ vars: ['PAGES'] }, 'PAGES'), ['general', 'subtitles', 'models', 'env', 'server']);
  assert.ok(run({ vars: ['PAGES', 'ALL_PAGES'] }, 'ALL_PAGES').includes('start'));
  const { resolvePage } = run({ vars: ['PAGES'], fns: ['subtitlesAvailable', 'floatingBallAvailable', 'selectionAvailable', 'inputAvailable', 'writeAvailable', 'imageAvailable', 'liveAvailable', 'resolvePage'] }, '{ resolvePage }');
  assert.equal(resolvePage('#start', {}), 'start', '舊伺服器也進得去');
  assert.equal(resolvePage('#start', null), 'start', '設定還沒載入也認得');
  assert.equal(resolvePage('', {}), 'general', '沒指定分頁仍是基本設定（自動顯示由 load() 決定）');
});

test('開始使用：字典三語都有新鍵；四步的元素都在；安裝按鈕沿用 /userscript/translate.user.js 與 us.install；「模型」「環境」是頁內連結', () => {
  for (const lang of LANGS) for (const k of GS_KEYS) assert.ok(typeof I18N[lang][k] === 'string' && I18N[lang][k].trim(), `${lang} 缺 ${k}`);
  for (const id of GS_IDS) markupTag(id);
  const inst = markupTag('gs-us-install');
  assert.equal(attrOf(inst, 'href'), '/userscript/translate.user.js');
  assert.equal(attrOf(inst, 'target'), '_blank');
  assert.equal(attrOf(inst, 'data-i18n'), 'us.install', '和伺服器分頁的安裝按鈕同一個文字');
  assert.equal(attrOf(markupTag('gs-to-models'), 'href'), '#models');
  assert.equal(attrOf(markupTag('gs-to-env'), 'href'), '#env');
  for (const id of ['gs-tm-edge', 'gs-tm-chrome']) {
    const tag = markupTag(id);
    assert.equal(attrOf(tag, 'href'), null, '商店網址由腳本設定（標記裡不放絕對網址）');
    assert.equal(attrOf(tag, 'target'), '_blank');
    assert.equal(attrOf(tag, 'rel'), 'noopener noreferrer');
  }
  for (const id of ['gs-s1-ok', 'gs-s2-ok', 'gs-s3-ok', 'gs-s4-ok']) {
    assert.match(markupTag(id), /\shidden[\s>]/, `${id} 一開始隱藏`);
    assert.equal(attrOf(markupTag(id), 'data-i18n'), 'gs.stepDone');
  }
});

test('開始使用：Tampermonkey 商店連結只指向 Edge／Chrome 官方商店的 https 網址，載入時設定到兩個按鈕上', () => {
  const links = run({ vars: ['GS_TM_LINKS'] }, 'GS_TM_LINKS');
  assert.deepEqual(Object.keys(links).sort(), ['gs-tm-chrome', 'gs-tm-edge']);
  assert.match(links['gs-tm-edge'], /^https:\/\/microsoftedge\.microsoft\.com\/addons\/detail\/tampermonkey\/[a-z]{32}$/);
  assert.match(links['gs-tm-chrome'], /^https:\/\/chromewebstore\.google\.com\/detail\/tampermonkey\/[a-z]{32}$/);
  const nodes = { 'gs-tm-edge': {}, 'gs-tm-chrome': {}, 'gs-claude-install': {} };
  run({ vars: ['GS_TM_LINKS', 'GS_CLAUDE_SETUP_URL'], fns: ['initGuideLinks'], env: { $: (id) => nodes[id] } }, 'initGuideLinks()');
  assert.equal(nodes['gs-tm-edge'].href, links['gs-tm-edge']);
  assert.equal(nodes['gs-tm-chrome'].href, links['gs-tm-chrome']);
  assert.equal(nodes['gs-claude-install'].href, 'https://code.claude.com/docs/en/setup', '第 4 步的 Claude Code 安裝說明也在這裡設定');
  assert.match(mainCode, /\n  initGuideLinks\(\);\n/, '頁面腳本執行時就設定');
});

test('開始使用：guideAutoShow()——沒有完成標記而且網址沒指定分頁才自動顯示；指定了分頁照指定；有標記就不顯示', () => {
  const guideAutoShow = run({ fns: ['guideAutoShow'] }, 'guideAutoShow');
  assert.equal(guideAutoShow(false, ''), true);
  assert.equal(guideAutoShow(false, '#'), true);
  assert.equal(guideAutoShow(false, '#env'), false, '從別處帶著分頁連過來時照指定');
  assert.equal(guideAutoShow(false, '#start'), false, '本來就要去開始使用');
  assert.equal(guideAutoShow(true, ''), false, '按過完成就不再自動顯示');
  assert.equal(guideAutoShow(true, '#start'), false);
});

test('開始使用：完成標記存在 localStorage 的 yakuru.guideDone（不進設定檔）；存不了時這次開著的期間仍記得', () => {
  function harness(storage) {
    return run({ vars: ['GUIDE_STORE_KEY', 'guideDoneMem'], fns: ['readGuideDone', 'storeGuideDone'], env: { localStorage: storage } }, '{ readGuideDone, storeGuideDone }');
  }
  const mem = {};
  const ok = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); } };
  let g = harness(ok);
  assert.equal(g.readGuideDone(), false, '第一次：沒有標記');
  g.storeGuideDone();
  assert.deepEqual(mem, { 'yakuru.guideDone': '1' });
  assert.equal(g.readGuideDone(), true);
  g = harness(ok);
  assert.equal(g.readGuideDone(), true, '重新整理（新的頁面腳本）後仍然記得');
  const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  g = harness(broken);
  assert.equal(g.readGuideDone(), false);
  g.storeGuideDone();
  assert.equal(g.readGuideDone(), true, '存不了也不丟例外，這次開著的期間不再顯示');
  // 不經 API：完成按鈕的處理只寫 localStorage
  const a = mainCode.indexOf("$('gs-done').addEventListener");
  assert.ok(a > 0, '找不到完成按鈕的處理');
  const handler = mainCode.slice(a, mainCode.indexOf('\n  });', a));
  assert.match(handler, /storeGuideDone\(\)/);
  assert.doesNotMatch(handler, /\bapi\(|saveSettings|putSettings/, '不送設定');
});

test('開始使用：load() 在 route() 之前依 guideAutoShow() 把網址換成 #start（不新增瀏覽紀錄），並畫側欄版本', () => {
  const src = loadSrc();
  const iAuto = src.indexOf('guideAutoShow(readGuideDone(), location.hash)');
  const iReplace = src.indexOf("history.replaceState(null, '', '#start')");
  const iRoute = src.indexOf('route();');
  assert.ok(iAuto > 0 && iReplace > iAuto && iRoute > iReplace, '先判斷、換網址，再 route()');
  assert.ok(src.indexOf('state.loaded = true;') < iAuto, '設定讀到之後才判斷（讀不到設定時停在錯誤畫面）');
  assert.match(src, /renderBrandVersion\(\);/);
});

test('開始使用：guideEngineState()——找不到／檢查中／可以用／無法啟動／自檢沒過', () => {
  const f = run({ fns: ['guideEngineState'] }, 'guideEngineState');
  assert.equal(f({ ok: false, reasonCode: 'CLAUDE_NOT_FOUND' }, true), 'missing');
  assert.equal(f(null, true), 'missing', '元件清單說找不到');
  assert.equal(f(null, false), 'checking', '還沒讀到狀態');
  assert.equal(f({ ok: null, reasonCode: null }, false), 'checking', '自檢還在跑');
  assert.equal(f({ ok: true, reasonCode: null }, false), 'ok');
  assert.equal(f({ ok: false, reasonCode: 'CLAUDE_UNUSABLE' }, false), 'unusable');
  assert.equal(f({ ok: false, reasonCode: 'NO_INIT' }, false), 'failed');
  const table = run({ vars: ['GS_ENGINE'], env: { tk: tkId } }, 'GS_ENGINE');
  assert.deepEqual(Object.keys(table).sort(), ['checking', 'credit', 'failed', 'login', 'missing', 'notFound', 'ok', 'otherAi', 'unusable']);
  assert.equal(table.missing.env, true, '找不到時帶到「環境」分頁');
  assert.equal(table.ok.env, false);
  assert.deepEqual(Object.keys(table).filter((k) => table[k].install).sort(), ['missing', 'notFound'], '只有沒裝時給官方安裝說明');
  assert.deepEqual(Object.keys(table).filter((k) => table[k].badge === 'is-ok'), ['ok', 'credit'], '只有可以用（含用 API 額度）是綠的');
  for (const k of ['missing', 'notFound', 'login', 'unusable', 'failed']) assert.equal(table[k].badge, 'is-warn', `${k} 是橘的`);
  assert.equal(table.checking.badge, 'is-wait');
});

test('開始使用：guideEngineState()——新伺服器（/api/status 有 claude）照 claude.state 分可以用／沒登入／沒裝；還沒確認或確認中是檢查中；unusable 照舊看自檢的原因', () => {
  const f = run({ fns: ['guideEngineState'] }, 'guideEngineState');
  const cl = (state, probing = false) => ({ state, since: 1, probing, fallback: { webpage: null, selection: null, input: null, subtitles: null, live: null } });
  const isoOk = { ok: true, reasonCode: null };
  assert.equal(f(isoOk, false, cl('ok')), 'ok');
  assert.equal(f(isoOk, false, cl('not-logged-in')), 'login', '沒登入時自檢是過的，不能顯示「可以用」');
  assert.equal(f({ ok: false, reasonCode: 'CLAUDE_NOT_FOUND' }, true, cl('missing')), 'notFound');
  assert.equal(f(isoOk, true, cl('ok')), 'ok', '元件清單還留著舊的「找不到」：以 claude.state 為準');
  assert.equal(f(isoOk, false, cl(null)), 'checking', '還沒確認');
  assert.equal(f(isoOk, false, cl('not-logged-in', true)), 'checking', '確認中');
  assert.equal(f({ ok: false, reasonCode: 'CLAUDE_UNUSABLE' }, false, cl('unusable')), 'unusable');
  assert.equal(f({ ok: false, reasonCode: 'NO_INIT' }, false, cl('unusable')), 'failed');
  assert.equal(f(isoOk, false, cl('unusable')), 'failed', '自檢過了但無法確認登入：不說可以用');
  // 舊伺服器（沒有 claude）：照舊
  assert.equal(f(isoOk, false, null), 'ok');
  assert.equal(f({ ok: false, reasonCode: 'CLAUDE_NOT_FOUND' }, true, null), 'missing');
});

// renderGuide() 配假 DOM 執行
function guideRender({ attr = null, served = '0.15.46', autoUpdate = true, iso = null, comp = null, claude = null, busy = false, done = false, settings } = {}) {
  const nodes = {};
  const $ = (id) => (nodes[id] = nodes[id] || { hidden: false, textContent: '', className: '' });
  const root = { getAttribute: (n) => (n === 'data-imt-userscript' ? attr : null) };
  const state = { settings: settings === undefined ? { userscriptAutoUpdate: autoUpdate } : settings, meta: { userscriptVersion: served }, iso, comp, claude };
  run({
    vars: ['GS_ENGINE'],
    fns: ['validScriptVersion', 'compareVersions', 'scriptStatus', 'claudeMissing', 'guideEngineState', 'setGuideState', 'renderGuide'],
    env: { $, state, document: { documentElement: root }, t: (k, v) => (v ? `${k}${JSON.stringify(v)}` : k), tk: tkId, readGuideDone: () => done, claudeRecheckBusy: busy },
  }, 'renderGuide()');
  return nodes;
}

test('開始使用：renderGuide() 依腳本屬性畫第 3 步（沒偵測到／已安裝），偵測到時前三步標「已完成」', () => {
  let n = guideRender({ attr: null });
  assert.equal(n['gs-us-state'].textContent, 'us.notDetected');
  assert.match(n['gs-us-state'].className, /\bimt-badge\b.*\bis-wait\b/);
  assert.equal(n['gs-us-install'].hidden, false);
  for (const id of ['gs-s1-ok', 'gs-s2-ok', 'gs-s3-ok']) assert.equal(n[id].hidden, true, `${id} 沒偵測到時不標`);
  n = guideRender({ attr: '0.15.46' });
  assert.equal(n['gs-us-state'].textContent, 'us.installed{"v":"0.15.46"}');
  assert.match(n['gs-us-state'].className, /\bis-ok\b/);
  for (const id of ['gs-s1-ok', 'gs-s2-ok', 'gs-s3-ok']) assert.equal(n[id].hidden, false, `${id} 偵測到時標已完成`);
  n = guideRender({ attr: null, served: null });
  assert.equal(n['gs-us-install'].hidden, true, '伺服器沒有腳本檔時不給安裝按鈕（同伺服器分頁）');
  assert.equal(guideRender({ settings: null })['gs-us-state'], undefined, '設定還沒載入時不畫');
});

test('開始使用：renderGuide() 照 settings.userscriptAutoUpdate 寫自動更新開著或關著', () => {
  assert.equal(guideRender({ autoUpdate: true })['gs-auto-state'].textContent, 'gs.autoOn');
  assert.equal(guideRender({ autoUpdate: false })['gs-auto-state'].textContent, 'gs.autoOff');
});

test('開始使用：renderGuide() 依 Claude 狀態畫第 4 步；找不到或不能用時多一個「環境」分頁的連結，可以用時第 4 步標已完成', () => {
  let n = guideRender({ iso: { ok: false, reasonCode: 'CLAUDE_NOT_FOUND' } });
  assert.equal(n['gs-engine'].textContent, 'gs.engineMissing');
  assert.match(n['gs-engine'].className, /\bis-warn\b/);
  assert.equal(n['gs-to-env'].hidden, false);
  assert.equal(n['gs-s4-ok'].hidden, true);
  n = guideRender({ iso: null, comp: { env: { claude: { found: false } } } });
  assert.equal(n['gs-engine'].textContent, 'gs.engineMissing', '環境頁讀到的「找不到」也算');
  n = guideRender({ iso: { ok: true } });
  assert.equal(n['gs-engine'].textContent, 'gs.engineOk');
  assert.match(n['gs-engine'].className, /\bis-ok\b/);
  assert.equal(n['gs-to-env'].hidden, true);
  assert.equal(n['gs-s4-ok'].hidden, false);
  n = guideRender({ iso: { ok: null } });
  assert.equal(n['gs-engine'].textContent, 'gs.engineChecking');
  assert.match(n['gs-engine'].className, /\bis-wait\b/);
  n = guideRender({ iso: { ok: false, reasonCode: 'CLAUDE_UNUSABLE' } });
  assert.equal(n['gs-engine'].textContent, 'gs.engineUnusable');
  assert.equal(n['gs-to-env'].hidden, false);
  // 舊伺服器：沒有「重新檢查」（沒有 POST /api/claude/recheck）；找不到時一樣給官方安裝說明
  assert.equal(guideRender({ iso: { ok: false, reasonCode: 'CLAUDE_NOT_FOUND' } })['gs-recheck'].hidden, true);
  assert.equal(guideRender({ iso: { ok: false, reasonCode: 'CLAUDE_NOT_FOUND' } })['gs-claude-install'].hidden, false);
  assert.equal(guideRender({ iso: { ok: true } })['gs-claude-install'].hidden, true);
});

test('開始使用：renderGuide() 新伺服器的三種狀態——可以用（綠、標已完成）／沒登入（橘、教登入＋重新檢查）／沒裝（橘、官方安裝說明＋重新檢查＋環境分頁）；檢查中與重新檢查在途時按鈕不能按', () => {
  const cl = (state, probing = false) => ({ state, since: 1, probing, fallback: { webpage: null, selection: null, input: null, subtitles: null, live: null } });
  const isoOk = { ok: true, reasonCode: null };
  let n = guideRender({ iso: isoOk, claude: cl('ok') });
  assert.equal(n['gs-engine'].textContent, 'gs.engineOk');
  assert.match(n['gs-engine'].className, /\bis-ok\b/);
  assert.equal(n['gs-s4-ok'].hidden, false);
  assert.equal(n['gs-recheck'].hidden, true, '可以用時不給重新檢查');
  assert.equal(n['gs-claude-install'].hidden, true);

  n = guideRender({ iso: isoOk, claude: cl('not-logged-in') });
  assert.equal(n['gs-engine'].textContent, 'gs.engineLogin');
  assert.match(n['gs-engine'].className, /\bis-warn\b/);
  assert.equal(n['gs-s4-ok'].hidden, true, '沒登入不算完成');
  assert.equal(n['gs-recheck'].hidden, false);
  assert.equal(n['gs-recheck'].disabled, false);
  assert.equal(n['gs-claude-install'].hidden, true, '沒登入不叫人安裝');
  assert.equal(n['gs-to-env'].hidden, true);

  n = guideRender({ iso: { ok: false, reasonCode: 'CLAUDE_NOT_FOUND' }, claude: cl('missing') });
  assert.equal(n['gs-engine'].textContent, 'gs.engineNotFound');
  assert.match(n['gs-engine'].className, /\bis-warn\b/);
  assert.equal(n['gs-claude-install'].hidden, false);
  assert.equal(n['gs-recheck'].hidden, false);
  assert.equal(n['gs-to-env'].hidden, false, '本機模型要到「環境」分頁安裝');

  n = guideRender({ iso: isoOk, claude: cl(null) });
  assert.equal(n['gs-engine'].textContent, 'gs.engineChecking');
  assert.match(n['gs-engine'].className, /\bis-wait\b/);
  assert.equal(n['gs-recheck'].disabled, true, '檢查中不能按');

  n = guideRender({ iso: isoOk, claude: cl('not-logged-in'), busy: true });
  assert.equal(n['gs-recheck'].disabled, true, '重新檢查在途');
  n = guideRender({ iso: isoOk, claude: cl('ok'), busy: true });
  assert.equal(n['gs-recheck'].hidden, false, '按了重新檢查之後變成可以用：在途期間按鈕不消失（焦點不掉）');

  n = guideRender({ iso: { ok: false, reasonCode: 'CLAUDE_UNUSABLE', reason: 'x' }, claude: cl('unusable') });
  assert.equal(n['gs-engine'].textContent, 'gs.engineUnusable', 'unusable 照舊');
  assert.equal(n['gs-recheck'].hidden, false);
});

test('開始使用：第 4 步的三語文案——沒登入教人在終端機執行 claude 再按「重新檢查」；沒裝說要照安裝說明裝、按「重新檢查」、也可以到「模型」分頁改用 Google 或本機模型；按鈕名稱和環境頁的「重新檢查」一致；安裝說明連結是官方網址、在新分頁開', () => {
  for (const lang of LANGS) {
    const d = I18N[lang];
    const recheck = d['env.recheck'];
    const login = d['gs.engineLogin'];
    assert.ok(/\bclaude\b/.test(login), `${lang} gs.engineLogin 寫出要執行的指令 claude`);
    assert.ok(login.includes(recheck), `${lang} gs.engineLogin 提到「${recheck}」`);
    const nf = d['gs.engineNotFound'];
    assert.ok(nf.includes(recheck), `${lang} gs.engineNotFound 提到「${recheck}」`);
    assert.ok(nf.includes('Google'), `${lang} gs.engineNotFound 提到 Google`);
    assert.ok(nf.includes(d['gs.claudeInstall']), `${lang} gs.engineNotFound 提到按鈕「${d['gs.claudeInstall']}」`);
    assert.ok(d['claude.envNoticeRecheck'].includes(recheck), `${lang} claude.envNoticeRecheck 提到「${recheck}」`);
    for (const k of ['gs.engineLogin', 'gs.engineNotFound', 'gs.claudeInstall', 'claude.envNoticeRecheck']) assert.deepEqual(placeholders(d[k]), [], `${lang} ${k} 沒有佔位符`);
  }
  assert.match(I18N['zh-TW']['gs.engineLogin'], /終端機.*claude.*登入.*「重新檢查」/);
  assert.match(I18N['zh-TW']['gs.engineNotFound'], /「模型」分頁.*Google 翻譯.*本機模型/);
  assert.match(I18N['zh-TW']['gs.engineNotFound'], /不用重新啟動伺服器/);
  assert.match(I18N.en['gs.engineLogin'], /terminal.*claude.*log in.*Recheck/);
  assert.match(I18N.ja['gs.engineLogin'], /ターミナル.*claude.*ログイン.*「再チェック」/);
  assert.match(I18N.en['gs.engineNotFound'], /Models tab/);
  assert.match(I18N.ja['gs.engineNotFound'], /「モデル」タブ.*Google 翻訳.*ローカルモデル/);
  // 連結：只在腳本裡設網址（標記不放絕對網址），新分頁、不帶來源
  assert.equal(run({ vars: ['GS_CLAUDE_SETUP_URL'] }, 'GS_CLAUDE_SETUP_URL'), 'https://code.claude.com/docs/en/setup');
  const inst = markupTag('gs-claude-install');
  assert.equal(attrOf(inst, 'href'), null);
  assert.equal(attrOf(inst, 'target'), '_blank');
  assert.equal(attrOf(inst, 'rel'), 'noopener noreferrer');
  assert.equal(attrOf(inst, 'data-i18n'), 'gs.claudeInstall');
  assert.match(inst, /\shidden[\s>]/);
  const btn = markupTag('gs-recheck');
  assert.equal(attrOf(btn, 'type'), 'button');
  assert.match(btn, /\shidden[\s>]/);
  assert.match(markup, /id="gs-recheck"[^>]*>(?:(?!<\/button>).)*data-i18n="env\.recheck"/, '按鈕文字和環境頁同一個鍵');
  markupTag('st-gs');
});

test('開始使用：renderGuide() 按過完成後藏起完成按鈕、說明改成「已完成」', () => {
  let n = guideRender({ done: false });
  assert.equal(n['gs-done'].hidden, false);
  assert.equal(n['gs-done-desc'].textContent, 'gs.doneDesc');
  n = guideRender({ done: true });
  assert.equal(n['gs-done'].hidden, true);
  assert.equal(n['gs-done-desc'].textContent, 'gs.doneAlready');
});

test('開始使用：腳本屬性變動、切換語言（renderUserscript）、Claude 狀態更新（noteIsolation）、進到這一頁（route）都會重畫', () => {
  assert.match(extractFn('renderUserscript'), /renderShellGate\(\);\s*renderGuide\(\);/);
  assert.match(extractFn('noteIsolation'), /renderGuide\(\);/);
  assert.match(extractFn('route'), /if \(state\.loaded && page === 'start'\) renderGuide\(\);/);
});

test('開始使用：文案——三語都寫出 userscriptAutoUpdate、config.json 與設定檔位置，說明設定頁沒有開關；第 4 步提到 Claude Code 與 Google 翻譯；第 2 步寫出擴充功能頁的網址', () => {
  for (const lang of LANGS) {
    const how = I18N[lang]['gs.autoHow'] || '';
    for (const s of ['userscriptAutoUpdate', 'config.json', '%LOCALAPPDATA%\\Yakuru\\data\\', 'false']) assert.ok(how.includes(s), `${lang} gs.autoHow 缺 ${s}`);
    const s2 = I18N[lang]['gs.s2Desc'] || '';
    assert.ok(s2.includes('edge://extensions') && s2.includes('chrome://extensions'), `${lang} gs.s2Desc`);
    const s4 = I18N[lang]['gs.s4Desc'] || '';
    assert.ok(s4.includes('Claude Code') && s4.includes('Google'), `${lang} gs.s4Desc`);
  }
  assert.match(I18N['zh-TW']['gs.autoHow'] || '', /設定頁/);
  assert.match(I18N['zh-TW']['gs.doneDesc'] || '', /不寫進設定檔/);
});

test('側欄版本：不再寫死 0.1.0；brandVersion() 用程式版本 meta.appVersion（舊伺服器沒有這個鍵才用 meta.userscriptVersion），只收 x.y.z，拿不到回空字串；元素一開始隱藏', () => {
  const tag = markupTag('brand-ver');
  assert.equal(attrOf(tag, 'class'), 'imt-brand-ver');
  assert.match(tag, /\shidden[\s>]/);
  assert.doesNotMatch(markup, /0\.1\.0/);
  const BV = ['validScriptVersion', 'brandVersion'];
  const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const brandVersion = run({ fns: BV, env: { hasOwn } }, 'brandVersion');
  // 新伺服器：程式版本優先，和腳本版本不同也照程式版本
  assert.equal(brandVersion({ appVersion: '0.15.50', userscriptVersion: '0.15.49' }), '0.15.50');
  assert.equal(brandVersion({ appVersion: '2.0.0', userscriptVersion: null }), '2.0.0');
  // 新伺服器但程式版本不明（null、格式不對）：不顯示，不退回腳本版本
  assert.equal(brandVersion({ appVersion: null, userscriptVersion: '0.15.49' }), '');
  assert.equal(brandVersion({ appVersion: '<b>1</b>', userscriptVersion: '0.15.49' }), '');
  // 舊伺服器（沒有 appVersion 鍵）：照舊用腳本版本
  assert.equal(brandVersion({ userscriptVersion: '0.15.46' }), '0.15.46');
  assert.equal(brandVersion({ userscriptVersion: null }), '');
  assert.equal(brandVersion({}), '');
  assert.equal(brandVersion(null), '');
  assert.equal(brandVersion({ userscriptVersion: '<b>1</b>' }), '');
  const node = { hidden: true, textContent: '' };
  const render = (meta) => run({ fns: [...BV, 'renderBrandVersion'], env: { $: () => node, hasOwn, state: { meta } } }, 'renderBrandVersion()');
  render({ userscriptVersion: '1.2.3' });
  assert.deepEqual(node, { hidden: false, textContent: '1.2.3' });
  render({});
  assert.deepEqual(node, { hidden: true, textContent: '' });
  render({ appVersion: '0.15.50', userscriptVersion: '0.15.49' });
  assert.deepEqual(node, { hidden: false, textContent: '0.15.50' });
  render({ appVersion: null, userscriptVersion: '0.15.49' });
  assert.deepEqual(node, { hidden: true, textContent: '' });
});

// ---------------------------------------------------------------------------
// 伺服器分頁的「版本」一列與檢查更新（plans/imt-lite-dist-stage3.md 3d）：POST /api/update/check → { current, latest, hasUpdate, isRelease }
// ---------------------------------------------------------------------------

test('檢查更新：結果 → 說明文字（有新版：公開版叫人在右下角的圖示先選「檢查更新」再選「更新到 x.y.z」、git clone 給 git pull 的說明；沒有新版；回應看不懂）', () => {
  const updateCheckText = run({ fns: ['validScriptVersion', 'updateCheckText'], env: { tk: tkId } }, 'updateCheckText');
  assert.deepEqual(updateCheckText({ current: '1.0.0', latest: '1.2.0', hasUpdate: true, isRelease: true }), { key: 'upd.available', vars: { latest: '1.2.0' } });
  assert.deepEqual(updateCheckText({ current: '1.0.0', latest: '1.2.0', hasUpdate: true, isRelease: false }), { key: 'upd.availableGit', vars: { latest: '1.2.0' } });
  assert.deepEqual(updateCheckText({ current: '1.2.0', latest: '1.2.0', hasUpdate: false, isRelease: true }), { key: 'upd.upToDate', vars: { v: '1.2.0' } });
  assert.deepEqual(updateCheckText({ current: null, latest: '1.2.0', hasUpdate: false, isRelease: false }), { key: 'upd.upToDate', vars: { v: '1.2.0' } });
  for (const bad of [null, {}, { latest: '<b>1</b>', hasUpdate: true }, { latest: 3 }]) assert.deepEqual(updateCheckText(bad), { key: 'upd.badResponse', vars: null }, JSON.stringify(bad));
  for (const k of ['upd.available', 'upd.availableGit', 'upd.upToDate', 'upd.badResponse', 'upd.checking', 'upd.noRelease', 'upd.failed', 'upd.current', 'upd.currentWithScript', 'upd.currentUnknown']) assert.ok(KEYS.includes(k), k);
  const zh = I18N['zh-TW'];
  assert.match(zh['upd.available'], /右下角/);
  // 圖示的「更新到 x.y.z」要等圖示自己按過「檢查更新」才會出現（伺服器查到的結果不會通知圖示）：先「檢查更新」再「更新到」
  for (const lang of LANGS) {
    const s = I18N[lang]['upd.available'];
    assert.ok(s.includes('「檢查更新」') || s.includes('"檢查更新"'), `${lang}：要先叫人在圖示選「檢查更新」：${s}`);
    assert.ok(s.indexOf('檢查更新') < s.indexOf('更新到 {latest}'), `${lang}：先「檢查更新」再「更新到」：${s}`);
  }
  assert.match(zh['upd.availableGit'], /git pull/);
  assert.match(I18N.en['upd.availableGit'], /git pull/);
  assert.match(I18N.ja['upd.availableGit'], /git pull/);
});

test('檢查更新：GitHub 上還沒有發佈任何版本（UPDATE_NO_RELEASE）顯示「目前沒有新版」，不是「檢查更新失敗」、不放除錯原文；其他錯誤碼照舊是「檢查更新失敗：…」', () => {
  const FNS = ['validScriptVersion', 'brandVersion', 'formatApiError', 'serverText', 'renderUpdateRow'];
  const show = (lang, err) => {
    const dict = I18N[lang];
    const nodes = { 'upd-current': {}, 'upd-state': {}, 'upd-check': {} };
    const titles = [];
    run({ fns: FNS, env: {
      $: (id) => nodes[id],
      hasOwn: (o, k) => Object.prototype.hasOwnProperty.call(o, k),
      state: { meta: { userscriptVersion: '1.2.3' }, upd: { err } },
      t: (k, v) => dict[k].replace(/\{(\w+)\}/g, (m, n) => v[n]),
      hasKey: (k) => Object.prototype.hasOwnProperty.call(dict, k),
      setTitle: (node, s) => titles.push(s),
    } }, 'renderUpdateRow()');
    return { text: nodes['upd-state'].textContent, hidden: nodes['upd-state'].hidden, title: titles[titles.length - 1] };
  };
  const failWord = { 'zh-TW': /失敗/, en: /fail|couldn't/i, ja: /できませんでした|失敗/ };
  for (const lang of LANGS) {
    assert.deepEqual(placeholders(I18N[lang]['upd.noRelease']), [], `${lang} upd.noRelease 沒有佔位符`);
    const r = show(lang, { code: 'UPDATE_NO_RELEASE', serverMessage: 'GitHub 上還沒有發佈任何版本' });
    assert.equal(r.text, I18N[lang]['upd.noRelease'], lang);
    assert.equal(r.hidden, false);
    assert.equal(r.title, '', `${lang}：和「已經是最新版」一樣不放除錯原文`);
    assert.doesNotMatch(r.text, failWord[lang], `${lang}：不寫失敗：${r.text}`);
    assert.doesNotMatch(r.text, /\d+\.\d+\.\d+/, `${lang}：目前版本已在上一行，不重複：${r.text}`);
    const f = show(lang, { code: 'UPDATE_CHECK_FAILED', serverMessage: 'x' });
    assert.ok(f.text.startsWith(I18N[lang]['upd.failed'].replace('{msg}', '')), `${lang}：其他錯誤碼照舊是失敗：${f.text}`);
    assert.ok(f.text.endsWith(I18N[lang]['err.UPDATE_CHECK_FAILED']), f.text);
    assert.equal(f.title, 'x');
  }
  assert.equal(show('zh-TW', { code: 'UPDATE_NO_RELEASE' }).text, '目前沒有新版：GitHub 上還沒有發佈任何版本。');
  assert.equal(show('zh-TW', { code: 'NETWORK' }).text.indexOf('檢查更新失敗：'), 0);
  // 用錯誤碼判斷，不比對訊息文字：別的錯誤碼帶著同樣的原文也還是失敗
  assert.equal(show('zh-TW', { code: 'UPDATE_CHECK_TIMEOUT', serverMessage: 'GitHub 上還沒有發佈任何版本' }).text.indexOf('檢查更新失敗：'), 0);
});

test('版本一行（renderUpdateRow）：新伺服器同時顯示程式版本與伺服器附的腳本版本；程式版本不明 →「目前版本不明」（不拿腳本版本頂替）；舊伺服器（沒有 appVersion 鍵）照舊只顯示一個版本', () => {
  const FNS = ['validScriptVersion', 'brandVersion', 'formatApiError', 'serverText', 'renderUpdateRow'];
  const line = (lang, meta) => {
    const dict = I18N[lang];
    const nodes = { 'upd-current': {}, 'upd-state': {}, 'upd-check': {} };
    run({ fns: FNS, env: {
      $: (id) => nodes[id],
      hasOwn: (o, k) => Object.prototype.hasOwnProperty.call(o, k),
      state: { meta, upd: null },
      t: (k, v) => dict[k].replace(/\{(\w+)\}/g, (m, n) => v[n]),
      hasKey: (k) => Object.prototype.hasOwnProperty.call(dict, k),
      setTitle() {},
    } }, 'renderUpdateRow()');
    return nodes['upd-current'].textContent;
  };
  for (const lang of LANGS) {
    const d = I18N[lang];
    assert.deepEqual(placeholders(d['upd.currentWithScript']), ['{script}', '{v}'], `${lang} upd.currentWithScript 的佔位符`);
    assert.deepEqual(placeholders(d['upd.current']), ['{v}'], `${lang} upd.current 的佔位符`);
    assert.ok(d['upd.currentWithScript'].startsWith(d['upd.current'].replace('{v}', '')), `${lang}：兩種寫法的「程式版本」說法一致`);
    // 新伺服器：兩個版本都在
    assert.equal(line(lang, { appVersion: '0.15.50', userscriptVersion: '0.15.49' }), d['upd.currentWithScript'].replace('{v}', '0.15.50').replace('{script}', '0.15.49'), lang);
    // 腳本版本讀不到：只顯示程式版本
    assert.equal(line(lang, { appVersion: '0.15.50', userscriptVersion: null }), d['upd.current'].replace('{v}', '0.15.50'), lang);
    assert.equal(line(lang, { appVersion: '0.15.50', userscriptVersion: '<b>1</b>' }), d['upd.current'].replace('{v}', '0.15.50'), lang);
    // 程式版本不明：不拿腳本版本頂替
    assert.equal(line(lang, { appVersion: null, userscriptVersion: '0.15.49' }), d['upd.currentUnknown'], lang);
    // 舊伺服器：照舊只顯示一個版本（腳本版本＝舊伺服器的整包版本）
    assert.equal(line(lang, { userscriptVersion: '0.15.49' }), d['upd.current'].replace('{v}', '0.15.49'), lang);
    assert.equal(line(lang, {}), d['upd.currentUnknown'], lang);
    assert.equal(line(lang, null), d['upd.currentUnknown'], `${lang}：還沒讀到設定`);
  }
  assert.equal(line('zh-TW', { appVersion: '0.15.50', userscriptVersion: '0.15.49' }), '程式版本 0.15.50・瀏覽器腳本 0.15.49');
  assert.equal(line('en', { appVersion: '0.15.50', userscriptVersion: '0.15.49' }), 'App version 0.15.50 · Browser script 0.15.49');
  assert.equal(line('ja', { appVersion: '0.15.50', userscriptVersion: '0.15.49' }), 'アプリのバージョン 0.15.50・ブラウザスクリプト 0.15.49');
  // 腳本相關的判斷（瀏覽器腳本一列、橘色落後提示、開始使用）仍只看 meta.userscriptVersion，不看程式版本
  for (const fn of ['renderUserscript', 'renderOutdated', 'renderGuide']) {
    assert.match(extractFn(fn), /\(state\.meta \|\| \{\}\)\.userscriptVersion/, fn);
    assert.doesNotMatch(extractFn(fn), /appVersion|brandVersion/, fn);
  }
});

test('檢查更新：「伺服器」分頁的狀態卡有版本一列（目前版本＋「檢查更新」按鈕）；按鈕送 POST /api/update/check；文字只用 textContent；切換語言時重畫', () => {
  const btn = markupTag('upd-check');
  assert.ok(btn.startsWith('<button '), '檢查更新要是按鈕');
  assert.equal(attrOf(btn, 'type'), 'button');
  markupTag('upd-current');
  markupTag('upd-state');
  const page = markup.slice(markup.indexOf('id="page-server"'));
  assert.ok(page.indexOf('id="upd-check"') > 0 && page.indexOf('id="upd-check"') < page.indexOf('id="h-history"'), '在伺服器分頁的狀態卡裡');
  const cu = /\n {2}async function checkUpdate\(\) \{[\s\S]*?\n {2}\}\n/.exec(mainCode);
  assert.ok(cu, '找不到 checkUpdate()');
  assert.match(cu[0], /api\('POST', '\/api\/update\/check', \{\}/);
  assert.match(mainCode, /\$\('upd-check'\)\.addEventListener\('click', checkUpdate\)/);
  const r = extractFn('renderUpdateRow');
  assert.match(r, /\$\('upd-state'\)\.textContent = /);
  assert.match(r, /\$\('upd-check'\)\.disabled = /, '進行中不能重複按');
  assert.match(extractFn('applyUiLang'), /renderUpdateRow\(\);/);
});

test('檢查更新：伺服器回的每個錯誤碼都有三種語言的說明', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'update-check.js'), 'utf8');
  const codes = [...new Set([...src.matchAll(/'(UPDATE_[A-Z_]+)'/g)].map((m) => m[1]))];
  assert.ok(codes.length >= 6, codes.join(','));
  for (const c of codes) for (const lang of LANGS) assert.ok(I18N[lang][`err.${c}`], `${lang} 少了 err.${c}`);
});

// ---- 暫定字幕（live.interim，plans/imt-lite-live-interim.md 包 1）----
const INTERIM_UI_KEYS = ['live.interimTitle', 'live.interimDesc', 'field.live.interim', 'detail.live.interim'];

test('暫定字幕：字典三語都有新鍵、沒有佔位符；說明寫到顯示卡負擔、Claude 只先出原文（不多用額度）、PLaMo 3（本機）先出暫定譯文、下次開啟生效、預設開（不需要可以關掉）', () => {
  for (const k of INTERIM_UI_KEYS) for (const lang of LANGS) {
    assert.ok(typeof I18N[lang][k] === 'string' && I18N[lang][k].trim(), `${lang} 缺 ${k}`);
    assert.deepEqual(placeholders(I18N[lang][k]), [], `${lang} ${k} 沒有佔位符`);
  }
  const want = {
    'zh-TW': [/顯示卡/, /Claude/, /原文/, /額度/, /PLaMo 3（本機）/, /譯文/, /下次開啟/, /預設開/, /關掉/],
    en: [/graphics card/i, /Claude/, /original/i, /usage/i, /PLaMo 3 \(local\)/, /translation/i, /next time/i, /on by default/i, /turn it off/i],
    ja: [/グラフィックボード/, /Claude/, /原文/, /利用枠/, /PLaMo 3（ローカル）/, /訳/, /次に/, /既定ではオン/, /オフに/],
  };
  const stale = { 'zh-TW': /預設關/, en: /off by default/i, ja: /既定ではオフ/ };
  for (const lang of LANGS) for (const re of want[lang]) assert.match(I18N[lang]['live.interimDesc'], re, `${lang} live.interimDesc ${re}`);
  for (const lang of LANGS) assert.doesNotMatch(I18N[lang]['live.interimDesc'], stale[lang], `${lang} 不再寫預設關`);
  for (const lang of LANGS) assert.equal(I18N[lang]['detail.live.interim'], I18N[lang]['detail.live.enabled'], `${lang} 布林值的說明和其他開關相同`);
  assert.ok(serverAccepts({ live: { interim: true } }) && serverAccepts({ live: { interim: false } }));
  assert.ok(!serverAccepts({ live: { interim: 'yes' } }));
});

test('暫定字幕：開關列在語音辨識之後、顯示行數之前，預設隱藏；開關送 { live: { interim } }、和其他開關一樣綁 bindSwitch；renderLive() 會呼叫 renderLiveInterim()', () => {
  const card = HTML.slice(HTML.indexOf('id="h-live"'), HTML.indexOf('id="st-live"'));
  const order = ['slot-live-asr', 'row-live-interim', 'lbl-live-interim', 'sw-live-interim', 'in-live-lines'].map((id) => card.indexOf(`id="${id}"`));
  assert.ok(order.every((x, i) => x >= 0 && (i === 0 || x > order[i - 1])), JSON.stringify(order));
  assert.match(markupTag('row-live-interim'), /\shidden[\s>]/, '預設隱藏（舊伺服器看不到）');
  const sw = markupTag('sw-live-interim');
  assert.equal(attrOf(sw, 'role'), 'switch');
  assert.equal(attrOf(sw, 'aria-labelledby'), 'lbl-live-interim');
  assert.equal(attrOf(markupTag('lbl-live-interim'), 'data-i18n'), 'live.interimTitle');
  const row = card.slice(card.indexOf('id="row-live-interim"'), card.indexOf('id="lbl-live-lines"'));
  assert.ok(row.includes('data-i18n="live.interimDesc"'));
  const T = run({ fns: LIVE_FNS, vars: ['LIVE_INTERIM_SWITCH'], env: { tk: tkId } }, 'LIVE_INTERIM_SWITCH');
  assert.equal(T.id, 'sw-live-interim');
  assert.equal(T.section, 'live');
  assert.deepEqual(T.patch(true), { live: { interim: true } });
  assert.deepEqual(T.patch(false), { live: { interim: false } });
  assert.match(mainCode, /bindSwitch\(LIVE_INTERIM_SWITCH\);/);
  assert.match(extractFn('renderLive'), /renderLiveInterim\(\);/);
  const L = run({ fns: LIVE_FNS, vars: LIVE_TABLES, env: { tk: tkId } }, 'LIVE_SWITCHES');
  assert.ok(L.every((f) => f.id !== 'sw-live-interim'), '不在 LIVE_SWITCHES 裡（舊伺服器不該碰它）');
});

test('暫定字幕：renderLiveInterim()——伺服器回應沒有布林的 live.interim（舊伺服器、沒有 live）→ 整列藏、不碰開關；有 → 顯示並畫上目前的值', () => {
  function scenario(settings) {
    const nodes = { 'row-live-interim': { id: 'row-live-interim', hidden: true }, 'sw-live-interim': { id: 'sw-live-interim' } };
    const switches = {};
    const env = { tk: tkId, state: { settings }, $: (id) => nodes[id], setSwitch: (b, on) => { switches[b.id] = on; } };
    run({ fns: [...LIVE_FNS, 'renderLiveInterim'], env }, 'renderLiveInterim()');
    return { hidden: nodes['row-live-interim'].hidden, switches };
  }
  for (const old of [livePublic(), { general: {} }, null, config.toPublicSettings(config.deepMerge(config.defaultConfig(), { live: { interim: 'x' } }))]) {
    const r = scenario(old);
    assert.equal(r.hidden, true, JSON.stringify(old && old.live));
    assert.deepEqual(r.switches, {}, '不碰開關');
  }
  const on = scenario(config.toPublicSettings(config.deepMerge(config.defaultConfig(), { live: { interim: true } })));
  assert.deepEqual([on.hidden, on.switches], [false, { 'sw-live-interim': true }]);
  const off = scenario(config.toPublicSettings(config.deepMerge(config.defaultConfig(), { live: { interim: false } })));
  assert.deepEqual([off.hidden, off.switches], [false, { 'sw-live-interim': false }]);
  const def = scenario(config.toPublicSettings(config.defaultConfig()));
  assert.deepEqual([def.hidden, def.switches], [false, { 'sw-live-interim': true }], '預設開');
  assert.doesNotMatch(extractFn('renderLiveInterim'), /innerHTML/);
});

// ---- 直播字幕外觀跟「影片字幕」分頁共用（A132，plans/yakuru-live-sub-style.md）；「最多顯示幾句」的說法（plans/imt-lite-live-caption-ux.md 包 2）----
const LIVE_STYLE_KEYS = ['live.styleTitle', 'live.styleDesc', 'live.styleLink'];

test('直播字幕外觀（A132）：直播分頁沒有自己的字級列（row-live-font／in-live-font／LIVE_FONT_FIELD／renderLiveFont 都拿掉），改成「最多顯示幾句」之後一列說明＋連到 #subtitles 的連結；文字走 data-i18n、不用 innerHTML', () => {
  for (const id of ['row-live-font', 'in-live-font', 'lbl-live-font']) assert.ok(!HTML.includes(`id="${id}"`), `沒有 ${id}`);
  assert.doesNotMatch(mainCode, /LIVE_FONT_FIELD|renderLiveFont/);
  for (const lang of LANGS) for (const k of ['live.fontTitle', 'live.fontDesc']) assert.ok(!(k in I18N[lang]), `${lang} 舊鍵 ${k} 已刪`);
  const card = HTML.slice(HTML.indexOf('id="h-live"'), HTML.indexOf('id="st-live"'));
  const order = ['in-live-lines', 'row-live-style', 'live-to-subtitles', 'row-live-bilingual'].map((id) => card.indexOf(`id="${id}"`));
  assert.ok(order.every((x, i) => x >= 0 && (i === 0 || x > order[i - 1])), JSON.stringify(order));
  assert.doesNotMatch(markupTag('row-live-style'), /\shidden[\s>]/, '一直顯示（不靠伺服器的鍵）');
  const link = markupTag('live-to-subtitles');
  assert.deepEqual([attrOf(link, 'href'), attrOf(link, 'data-i18n')], ['#subtitles', 'live.styleLink']);
  const row = card.slice(card.indexOf('id="row-live-style"'), card.indexOf('id="row-live-bilingual"'));
  assert.ok(row.includes('data-i18n="live.styleTitle"') && row.includes('data-i18n="live.styleDesc"'));
  assert.ok(HTML.includes('href="#subtitles" data-page="subtitles"'), '#subtitles 是「影片字幕」分頁的路由');
});

test('直播字幕外觀（A132）：說明三語都有、沒有佔位符、不寫內部代號；說明寫到跟「影片字幕」共用；連結文字點名「影片字幕」分頁（和側欄同名）；影片字幕的外觀說明補一句「也套用到直播字幕」', () => {
  for (const k of LIVE_STYLE_KEYS) for (const lang of LANGS) {
    assert.ok(typeof I18N[lang][k] === 'string' && I18N[lang][k].trim(), `${lang} 缺 ${k}`);
    assert.deepEqual(placeholders(I18N[lang][k]), [], `${lang} ${k} 沒有佔位符`);
    assert.doesNotMatch(I18N[lang][k], /fontPercent|subtitles\.|px\b/, `${lang} ${k} 不寫內部代號`);
  }
  const want = {
    'zh-TW': { desc: [/字級/, /字色/, /底色/, /共用/], sub: /直播字幕/ },
    en: { desc: [/font size/i, /color/i, /background/i, /shared/i], sub: /live captions/i },
    ja: { desc: [/文字サイズ/, /文字色/, /背景/, /共通/], sub: /ライブ字幕/ },
  };
  for (const lang of LANGS) {
    const d = I18N[lang];
    for (const re of want[lang].desc) assert.match(d['live.styleDesc'], re, `${lang} live.styleDesc ${re}`);
    assert.ok(d['live.styleDesc'].includes(d['nav.subtitles']), `${lang} 說明點名「${d['nav.subtitles']}」`);
    assert.ok(d['live.styleLink'].includes(d['nav.subtitles']), `${lang} 連結點名「${d['nav.subtitles']}」`);
    assert.match(d['sub.styleDesc'], want[lang].sub, `${lang} sub.styleDesc 寫到也套用到直播字幕`);
  }
});

test('直播字幕字級的錯誤訊息仍保留（A132）：伺服器仍驗 live.fontPercent（舊腳本相容），舊設定檔值不合時欄位名與範圍照樣顯示', () => {
  for (const lang of LANGS) for (const k of ['field.live.fontPercent', 'detail.live.fontPercent']) assert.ok(typeof I18N[lang][k] === 'string' && I18N[lang][k].trim(), `${lang} 缺 ${k}`);
  for (const lang of LANGS) assert.equal(I18N[lang]['detail.live.fontPercent'], I18N[lang]['detail.subtitles.translation.fontPercent'], `${lang} 範圍說明和影片字幕的字級相同`);
  const env = { I18N, uiLang: 'zh-TW', hasOwn: (o, k) => Object.prototype.hasOwnProperty.call(o, k) };
  const formatDetail = run({ fns: ['hasKey', 't', 'fieldLabel', 'formatDetail'], env }, 'formatDetail');
  assert.equal(formatDetail({ path: 'live.fontPercent', message: 'x' }), `${I18N['zh-TW']['field.live.fontPercent']}：必須是 50 到 200 之間的整數`);
});

test('「最多顯示幾句」：標題與說明三語都寫明數的是句、雙語對照時每句兩行、長句會換行、暫定字幕另佔一行，並列出把字幕壓低的方法', () => {
  const want = {
    'zh-TW': { title: /最多顯示幾句/, desc: [/句/, /1 到 4/, /兩行/, /換行/, /暫定字幕另佔一行/, /減少句數/, /字級/, /僅顯示譯文/, /關掉暫定字幕/, /拖到影片外/] },
    en: { title: /sentences/i, desc: [/sentences/i, /1 to 4/, /two lines/, /wrap/, /one more line/, /fewer sentences/, /smaller/, /Translation only/, /turn off provisional captions/, /outside the video/] },
    ja: { title: /文の数/, desc: [/文/, /1～4/, /2 行/, /折り返/, /さらに 1 行/, /文の数を減らす/, /文字を小さく/, /訳文のみ表示/, /暫定字幕をオフ/, /動画の外/] },
  };
  for (const lang of LANGS) {
    const d = I18N[lang];
    assert.match(d['live.linesTitle'], want[lang].title, `${lang} live.linesTitle`);
    for (const re of want[lang].desc) assert.match(d['live.linesDesc'], re, `${lang} live.linesDesc ${re}`);
    assert.ok(d['live.linesDesc'].includes(d['reading.translationTitle']), `${lang} 「僅顯示譯文」和閱讀方式的選項同名`);
    assert.doesNotMatch(d['live.linesTitle'], /行數|Lines shown|行数/, `${lang} 標題不再寫行數`);
  }
});

test('小修：直播字幕分頁開頭也寫到 YouTube 一般影片（三語）', () => {
  const want = { 'zh-TW': /YouTube 一般影片/, en: /regular YouTube video/, ja: /YouTube[^。]*通常の動画/ };
  const stale = { 'zh-TW': /只支援 Twitch 與 YouTube 直播頁/, en: /Only Twitch and YouTube live pages/, ja: /Twitch と YouTube の配信ページだけ/ };
  for (const lang of LANGS) {
    assert.match(I18N[lang]['live.desc'], want[lang], `${lang} live.desc 寫到一般影片`);
    assert.doesNotMatch(I18N[lang]['live.desc'], stale[lang], `${lang} 不再寫只支援直播頁`);
  }
});

test('Twitch 錄影與精華片段（plans/yakuru-twitch-vod.md 包 6）：直播字幕分頁的開頭、快捷鍵、用法說明三語都寫到錄影與精華片段；用法說明寫明片段第一次開字幕時會先下載片段、影片短暫停頓一次，錄影的廣告偵測不到；腳本更新提示改成「直播或影片頁」', () => {
  const want = {
    'zh-TW': { vod: /錄影/, clip: /精華片段/, reload: /第一次開字幕時會先下載這個片段.*短暫停頓一次/, ad: /廣告偵測不到/, gate: /Twitch 或 YouTube 的直播或影片頁/ },
    en: { vod: /past broadcasts?/, clip: /clips?\b/, reload: /the clip is downloaded first.*pauses briefly once/, ad: /ads in Twitch past broadcasts can't be detected/, gate: /Twitch or YouTube live or video page/ },
    ja: { vod: /アーカイブ/, clip: /クリップ/, reload: /先にそのクリップをダウンロード.*一度だけ短く止まります/, ad: /広告は検出できない/, gate: /Twitch または YouTube の配信または動画のページ/ },
  };
  const stale = { 'zh-TW': /回到 Twitch 或 YouTube 的直播頁/, en: /go back to the Twitch or YouTube live page/, ja: /Twitch または YouTube の配信ページを再読み込み/ };
  for (const lang of LANGS) {
    const d = I18N[lang];
    const w = want[lang];
    for (const k of ['live.desc', 'live.shortcutDesc', 'live.howDesc']) {
      assert.match(d[k], w.vod, `${lang} ${k} 錄影`);
      assert.match(d[k], w.clip, `${lang} ${k} 精華片段`);
    }
    assert.match(d['live.howDesc'], w.reload, `${lang} 片段第一次開字幕時先下載、短暫停頓`);
    assert.match(d['live.howDesc'], w.ad, `${lang} 錄影的廣告偵測不到`);
    assert.match(d['us.liveGateAuto'], w.gate, `${lang} us.liveGateAuto`);
    assert.doesNotMatch(d['us.liveGateAuto'], stale[lang], `${lang} 不再只寫直播頁`);
  }
});

test('小修：快取列表的「頁面：標題」單行、放不下用…收尾（不換行剩兩個字）；完整標題照舊放 title 屬性', () => {
  const css = styles.join('\n');
  const rule = css.match(/\.imt-ce-page\s*\{([^}]*)\}/);
  assert.ok(rule, '找不到 .imt-ce-page 的樣式');
  for (const re of [/white-space:\s*nowrap/, /overflow:\s*hidden/, /text-overflow:\s*ellipsis/, /display:\s*inline-block/, /max-width:\s*100%/]) assert.match(rule[1], re, String(re));
  const row = extractFn('ceRow');
  assert.match(row, /el\('span', 'imt-ce-page', (?:'· ' \+ )?t\('ce\.page'/);
  assert.match(row, /setTitle\(page, e\.source\.pageTitle\)/, '完整標題放 title 屬性');
  assert.equal(run({ vars: ['CE_PAGE_MAX'] }, 'CE_PAGE_MAX'), 40, 'CE_PAGE_MAX 不變');
});

test('快取列表（plans/yakuru-backlog-batch1.md 步驟 3）：有頁面標題的列，分隔符「· 」在 .imt-ce-page 裡（跟著標題一起換行，上一行尾不留孤單的「·」）；沒有頁面標題的列不變', () => {
  class N {
    constructor(tag) { this.tagName = tag; this.children = []; this.attrs = {}; this.listeners = {}; this.className = ''; this.textContent = ''; this.dataset = {}; }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    removeAttribute(k) { delete this.attrs[k]; delete this.title; }
    appendChild(c) { this.children.push(c); return c; }
    addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
  }
  const zh = I18N['zh-TW'];
  const env = {
    document: { createElement: (tag) => new N(tag), createTextNode: (text) => ({ nodeType: 3, textContent: text }) },
    t: (k, v) => (v ? zh[k].replace(/\{(\w+)\}/g, (m, n) => String(v[n])) : zh[k]),
    ce: { editing: null }, ceModelLabel: (m) => m, formatTime: () => 'T',
  };
  const ceRow = run({ fns: ['el', 'setTitle', 'cePageText', 'ceRow'], vars: ['CE_PAGE_MAX'], env }, 'ceRow');
  const metaOf = (e) => ceRow({ key: 'k', text: '譯', model: 'opus', targetLang: 'zh-TW', createdAt: 1, ...e }).children[0].children[0].children[2];
  const shape = (meta) => meta.children.map((c) => (c.nodeType === 3 ? ['text', c.textContent] : [c.className, c.textContent, c.title || null]));
  const title = '很長的頁面標題'.repeat(3);
  assert.deepEqual(shape(metaOf({ source: { text: '原', pageTitle: title } })), [
    ['text', 'opus · zh-TW · T'], ['text', ' '], ['imt-ce-page', `· 頁面：${title}`, title],
  ]);
  assert.deepEqual(shape(metaOf({ source: { text: '原', pageTitle: title }, editedAt: 2 })).slice(1), [
    ['text', ' '], ['imt-ce-page', `· 頁面：${title}`, title], ['text', ' · '], ['is-edited', '已修改', null],
  ], '「已修改」那段不動');
  assert.deepEqual(shape(metaOf({ source: { text: '原' } })), [['text', 'opus · zh-TW · T']], '沒有頁面標題');
  assert.deepEqual(shape(metaOf({ source: { text: '原' }, editedAt: 2 })), [['text', 'opus · zh-TW · T'], ['text', ' · '], ['is-edited', '已修改', null]]);
});

// ---------------------------------------------------------------------------
// 元件沒裝時變灰（plans/yakuru-components-memory.md A128）與顯示卡記憶體卡片（A130／A131）
// ---------------------------------------------------------------------------

// 假 DOM：createDropdown 用到的最小集合
function ddHarness() {
  class N {
    constructor(tag) { this.tagName = tag; this.children = []; this.attrs = {}; this.listeners = {}; this.hidden = false; this.id = ''; this.className = ''; this.textContent = ''; this.parentNode = null; this.disabled = false; this._cls = new Set(); }
    get classList() { const s = this._cls; return { add: (c) => s.add(c), remove: (c) => s.delete(c), toggle: (c, on) => (on ? s.add(c) : s.delete(c)), contains: (c) => s.has(c) }; }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; }
    removeAttribute(k) { delete this.attrs[k]; }
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
    replaceChildren() { this.children = []; }
    addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
    fire(type, e = {}) { for (const fn of this.listeners[type] || []) fn({ preventDefault() {}, stopPropagation() {}, ...e }); }
    focus() {}
    scrollIntoView() {}
    getBoundingClientRect() { return { top: 0, bottom: 10 }; }
    contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }
  }
  const env = {
    document: { createElement: (tag) => new N(tag) }, window: { innerHeight: 1000 }, Date,
    $: () => ({ content: { firstElementChild: { cloneNode: () => new N('svg') } } }),
  };
  return run({ fns: ['el', 'cloneTpl', 'createDropdown'], vars: ['openDropdown', 'ddSeq'], env }, '{ createDropdown }');
}

test('下拉選單：noDot 的目前值（「請重新選擇」）不顯示圓點；換回一般值又出現；單純 disabled 的照常有圓點', () => {
  const { createDropdown } = ddHarness();
  const dd = createDropdown({ labelId: 'lbl', variant: 'scene', onChange: () => {} });
  dd.setOptions([{ value: 'a', label: 'Alpha' }, { value: 'p', label: 'PLaMo', disabled: true }, { value: 'x', label: '請重新選擇', disabled: true, noDot: true }]);
  const dot = dd.el.children[0].children[0];
  dd.setValue('x');
  assert.deepEqual([dot.hidden, dot.textContent], [true, '']);
  dd.setValue('a');
  assert.deepEqual([dot.hidden, dot.textContent], [false, 'A']);
  dd.setValue('p');
  assert.deepEqual([dot.hidden, dot.textContent], [false, 'P']);
});

test('下拉選單：選項可帶 disabled——標 aria-disabled、點了／滑過去沒反應、方向鍵與 Home／End 跳過、打開時目前值不能選就停在第一個能選的；全部不能選也不壞', () => {
  const { createDropdown } = ddHarness();
  const changes = [];
  const dd = createDropdown({ labelId: 'lbl', onChange: (v) => changes.push(v) });
  dd.setOptions([{ value: 'a', label: 'A' }, { value: 'b', label: 'B', disabled: true }, { value: 'c', label: 'C' }, { value: 'd', label: 'D', disabled: true }]);
  dd.setValue('a');
  const [btn, list] = dd.el.children;
  const lis = () => list.children;
  assert.deepEqual(lis().map((li) => li.getAttribute('aria-disabled')), [null, 'true', null, 'true']);
  const active = () => lis().findIndex((li) => li.classList.contains('is-active'));
  btn.fire('click');
  assert.equal(list.hidden, false);
  assert.equal(active(), 0);
  list.fire('keydown', { key: 'ArrowDown' });
  assert.equal(active(), 2, '跳過 B');
  list.fire('keydown', { key: 'ArrowDown' });
  assert.equal(active(), 2, '後面只剩不能選的 → 留在 C');
  list.fire('keydown', { key: 'ArrowUp' });
  assert.equal(active(), 0);
  list.fire('keydown', { key: 'End' });
  assert.equal(active(), 2, 'End 停在最後一個能選的');
  list.fire('keydown', { key: 'Home' });
  assert.equal(active(), 0);
  lis()[1].fire('mousemove');
  assert.equal(active(), 0, '滑過不能選的不改反白');
  lis()[1].fire('click');
  assert.deepEqual([changes, dd.getValue(), list.hidden], [[], 'a', false], '點不能選的沒反應、選單不關');
  lis()[2].fire('click');
  assert.deepEqual([changes, dd.getValue(), list.hidden], [['c'], 'c', true]);
  // 目前值本身不能選（例：已選的 PLaMo 檔案不見了）：顯示照舊，打開時反白第一個能選的
  dd.setValue('b');
  assert.equal(btn.children[0].textContent, 'B', '照常顯示目前值');
  btn.fire('keydown', { key: 'ArrowDown' }); // 剛選完 400ms 內點按鈕不重開（防連點），改用鍵盤打開
  assert.equal(active(), 0);
  list.fire('keydown', { key: 'Enter' });
  assert.deepEqual(changes, ['c', 'a']);
  // 全部不能選：打開不反白、Enter 不送
  dd.setOptions([{ value: 'x', label: 'X', disabled: true }]);
  dd.setValue('x');
  btn.fire('keydown', { key: 'Enter' });
  assert.equal(list.hidden, false, '打得開');
  assert.equal(active(), -1);
  list.fire('keydown', { key: 'Enter' });
  assert.deepEqual(changes, ['c', 'a']);
  assert.match(HTML, /\.imt-dd-opt\[aria-disabled="true"\]\s*\{[^}]*opacity/, '不能選的選項看起來是灰的');
});

test('下拉選單：選項可帶 short（plans/yakuru-backlog-batch1.md 步驟 2）——按鈕顯示短名、title 是完整說明；選單列照舊完整說明；切到沒有 short 的選項就移除 title；沒有 short 的選項顯示不變；short 改了算選項有變', () => {
  const { createDropdown } = ddHarness();
  for (const lang of LANGS) {
    const full = I18N[lang]['model.google'];
    const short = I18N[lang]['model.google.short'];
    assert.ok(typeof short === 'string' && short.trim() && short.length < full.length, `${lang} model.google.short`);
    const dd = createDropdown({ labelId: 'lbl', onChange() {} });
    dd.setOptions([{ value: 'opus', label: 'Opus' }, { value: 'google', label: full, short }]);
    const [btn, list] = dd.el.children;
    const shown = () => btn.children[0].textContent;
    dd.setValue('opus');
    assert.deepEqual([shown(), btn.getAttribute('title')], ['Opus', null], `${lang} 沒有 short：顯示不變、沒有 title`);
    dd.setValue('google');
    assert.deepEqual([shown(), btn.getAttribute('title')], [short, full], `${lang} 按鈕：短名＋完整說明的 title`);
    assert.deepEqual(list.children.map((li) => li.textContent), ['Opus', full], `${lang} 選單列是完整說明`);
    list.children[0].fire('click');
    assert.deepEqual([dd.getValue(), shown(), btn.getAttribute('title')], ['opus', 'Opus', null], `${lang} 從 google 切走：title 移除`);
  }
  assert.deepEqual(LANGS.map((l) => I18N[l]['model.google.short']), ['Google 翻譯', 'Google Translate', 'Google 翻訳']);
  // short 改了（例：切介面語言、label 相同）也算選項有變 → 按鈕跟著更新
  const dd = createDropdown({ labelId: 'lbl', onChange() {} });
  dd.setOptions([{ value: 'g', label: 'Same', short: 'S1' }]);
  dd.setValue('g');
  dd.setOptions([{ value: 'g', label: 'Same', short: 'S2' }]);
  assert.equal(dd.el.children[0].children[0].textContent, 'S2');
  // 模型分頁：Google 選項帶 short（model.google.short），其他選項不帶
  const base = config.defaultConfig();
  const out = modelOptionsFor({ allowedModels: ['opus', 'sonnet', 'haiku'], plamoTasks: ['webpage'], googleTasks: ['webpage', 'live'] }, { settings: base });
  for (const task of ['webpage', 'live']) {
    const g = out._raw[task].find((o) => o.value === 'google');
    assert.deepEqual([g.label, g.short], ['<model.google>', '<model.google.short>'], task);
    for (const o of out._raw[task]) if (o.value !== 'google') assert.ok(!('short' in o), `${task} ${o.value} 不帶 short`);
  }
  assert.match(HTML, /\.imt-dd-value\s*\{[^}]*max-width:\s*240px/, '.imt-dd-value 寬度不變');
});

test('A128 元件判斷：compAvailable（裝好、手動放的、自訂路徑找得到＝可用；確定沒裝＝false；不知道＝null）與 gateMissing（各功能缺哪個元件；不知道就不擋）', () => {
  function T(comp, haasStatus = null) {
    return run({ fns: ['compAvailable', 'gateMissing', 'haasGateOff'], vars: GATE_VARS, env: { state: { comp, haasStatus }, hasOwn: (o, k) => Object.prototype.hasOwnProperty.call(o, k) } }, '{ compAvailable, gateMissing }');
  }
  let g = T(compList({ a: 'installed', b: 'external', c: 'missing', d: 'blocked', e: 'unavailable', f: 'failed', h: 'installing', i: 'missing' }, { i: { using: 'custom', customFound: true } }));
  assert.deepEqual(['a', 'b', 'c', 'd', 'e', 'f', 'h', 'i', 'zz'].map(g.compAvailable), [true, true, false, false, false, false, false, true, null]);
  for (const comp of [null, undefined, {}, { manifestError: { code: 'NO_ROOT' }, components: [] }, { components: 'x' }]) {
    g = T(comp);
    assert.equal(g.compAvailable('python-env'), null, JSON.stringify(comp));
    for (const k of ['live', 'img', 'plamo', 'plamoSize', 'haas']) assert.equal(g.gateMissing(k), '', `${JSON.stringify(comp)} ${k}`);
  }
  const all = (status) => Object.fromEntries(componentsMod.COMPONENT_IDS.map((id) => [id, status]));
  g = T(compList(all('installed')));
  for (const k of ['live', 'img', 'plamo', 'plamoSize', 'haas']) assert.equal(g.gateMissing(k), '', k);
  g = T(compList({ ...all('installed'), asr: 'missing' }));
  assert.deepEqual([g.gateMissing('live'), g.gateMissing('img')], ['asr', '']);
  g = T(compList({ ...all('installed'), 'python-env': 'missing' }));
  assert.deepEqual([g.gateMissing('live'), g.gateMissing('img')], ['python-env', 'python-env'], '缺的是共用的 Python 環境 → 先捲到它');
  g = T(compList({ ...all('installed'), 'image-render': 'blocked' }));
  assert.deepEqual([g.gateMissing('live'), g.gateMissing('img')], ['', 'image-render']);
  g = T(compList({ ...all('installed'), 'llama-server': 'missing' }));
  assert.equal(g.gateMissing('plamo'), 'llama-server');
  g = T(compList({ ...all('installed'), 'plamo-2b': 'missing', 'plamo-8b': 'missing', 'plamo-31b': 'missing' }));
  assert.deepEqual([g.gateMissing('plamo'), g.gateMissing('plamoSize')], ['plamo-2b', 'plamo-2b'], '三個大小都沒裝');
  g = T(compList({ ...all('installed'), 'plamo-2b': 'missing', 'plamo-31b': 'blocked' }));
  assert.deepEqual([g.gateMissing('plamo'), g.gateMissing('plamoSize')], ['', 'plamo-2b'], '有一個大小裝好：PLaMo 可用、只有沒裝的大小變灰');
  g = T(compList({ ...all('installed'), 'haas-ja': 'missing' }));
  assert.equal(g.gateMissing('haas'), 'haas-ja');
  g = T(compList({ ...all('installed'), 'haas-ja': 'missing' }), { reachable: true, modelFound: true });
  assert.equal(g.gateMissing('haas'), '', '探到使用者自己開的服務 → 不擋');
  const tables = run({ vars: GATE_VARS }, `{ ${GATE_VARS.join(', ')} }`);
  assert.deepEqual(tables, {
    GATE_NEEDS: { live: ['python-env', 'asr'], img: ['python-env', 'image-render'], plamo: ['llama-server'], haas: ['haas-ja'], mangaLocal: ['python-env', 'image-render', 'manga-local'] },
    GATE_PLAMO_MODELS: ['plamo-2b', 'plamo-8b', 'plamo-31b'],
  });
  for (const id of [...Object.values(tables.GATE_NEEDS).flat(), ...tables.GATE_PLAMO_MODELS]) assert.ok(componentsMod.COMPONENT_IDS.includes(id), id);
});

test('A128 renderCompGates：缺元件的功能變灰（class＋inert，不改也不送設定值；直播與圖片翻譯的總開關那一列除外）＋一行「去安裝」；不缺就恢復；PLaMo 只在伺服器有 PLaMo 時才提示；畫完重畫各下拉；「去安裝」記下要捲到的元件', () => {
  function R(comp, { plamoTasks = ['webpage'], settings = {} } = {}) {
    const nodes = {};
    const node = (id) => (nodes[id] = nodes[id] || { id, hidden: true, inert: false, children: [], _cls: new Set(), get classList() { const s = this._cls; return { toggle: (c, on) => (on ? s.add(c) : s.delete(c)) }; } });
    node('live-card').children = [node('row-live-enabled'), node('live-card-rest')];
    node('img-card').children = [node('row-img-enabled'), node('img-card-rest')];
    const redraw = [];
    const env = {
      state: { comp, settings, meta: { plamoTasks }, haasStatus: null }, $: node, hasOwn: (o, k) => Object.prototype.hasOwnProperty.call(o, k),
      renderModelOptions: () => redraw.push('models'), renderLiveModel: () => redraw.push('liveModel'), renderLiveAsr: () => redraw.push('liveAsr'),
      renderImageTranslator: () => redraw.push('imageTranslator'), renderChat: () => {},
    };
    run({ fns: ['compAvailable', 'gateMissing', 'haasGateOff', 'setGated', 'setGatedRows', 'renderCompGates', 'plamoTaskList'], vars: GATE_VARS, env }, 'renderCompGates()');
    const gated = (id) => [nodes[id]._cls.has('imt-gated'), nodes[id].inert];
    return { nodes, gated, redraw };
  }
  const all = (status) => Object.fromEntries(componentsMod.COMPONENT_IDS.map((id) => [id, status]));
  let r = R(compList(all('missing')));
  assert.deepEqual([r.nodes['live-comp-gate'].hidden, r.gated('live-card-rest'), r.nodes['img-comp-gate'].hidden, r.gated('img-card-rest')], [false, [true, true], false, [true, true]]);
  for (const id of ['live-card', 'row-live-enabled', 'img-card', 'row-img-enabled']) assert.deepEqual(r.gated(id), [false, false], `總開關按得到 ${id}`);
  assert.deepEqual([r.nodes['m-plamo-gate'].hidden, r.nodes['m-plamo-comp-gate'].hidden, r.gated('m-plamo-card'), r.gated('m-plamo-gl-card')], [false, false, [true, true], [true, true]]);
  assert.deepEqual(r.redraw, ['models', 'liveModel', 'liveAsr', 'imageTranslator'], '翻譯引擎最後畫（變灰蓋在整張卡的變灰之後）');
  r = R(compList(all('missing')), { plamoTasks: [] });
  assert.deepEqual([r.nodes['m-plamo-gate'].hidden, r.gated('m-plamo-card')], [true, [false, false]], '舊伺服器沒有 PLaMo：不提示');
  r = R(compList(all('installed')));
  for (const id of ['live-comp-gate', 'img-comp-gate', 'm-plamo-gate', 'm-plamo-comp-gate']) assert.equal(r.nodes[id].hidden, true, id);
  for (const id of ['live-card-rest', 'img-card-rest', 'm-plamo-card', 'm-plamo-gl-card']) assert.deepEqual(r.gated(id), [false, false], id);
  r = R({ manifestError: { code: 'NO_ROOT' }, components: [] });
  for (const id of ['live-card-rest', 'img-card-rest', 'm-plamo-card']) assert.deepEqual(r.gated(id), [false, false], `元件功能停用不擋 ${id}`);
  assert.doesNotMatch(extractFn('renderCompGates'), /save\(|api\(|state\.settings\s*=/, '只改畫面、不送設定');
  // 「去安裝」連結：都是 #env、帶 data-gate；點了記下要捲到的元件（環境頁讀完元件清單時捲過去）
  const links = [...markup.matchAll(/<a href="([^"]*)" data-gate="([^"]+)" data-i18n="gate\.goInstall"><\/a>/g)];
  assert.deepEqual(links.map((m) => m[2]).sort(), ['haas', 'img', 'live', 'live', 'mangaLocal', 'mangaLocal', 'plamo', 'plamo', 'plamo', 'plamoSize']);
  assert.ok(links.every((m) => m[1] === '#env'));
  assert.match(mainCode, /closest\('a\[data-gate\]'\)[\s\S]{0,120}state\.compScrollTo = gateMissing\(a\.getAttribute\('data-gate'\)\) \|\| null;/);
  assert.match(extractFn('renderCompList'), /state\.compScrollTo/, '環境頁畫完元件清單時捲過去');
  for (const id of ['live-comp-gate', 'live-asr-note', 'img-comp-gate', 'm-plamo-gate', 'm-plamo-comp-gate', 'm-plamo-size-gate', 'live-asr-haas-gate']) assert.match(markupTag(id), /\shidden[\s>]/, `${id} 預設隱藏`);
  for (const id of ['live-card', 'img-card', 'm-plamo-card', 'm-plamo-gl-card']) markupTag(id);
  assert.match(HTML, /\.imt-gated\s*\{[^}]*opacity/);
  assert.match(extractFn('renderEnv'), /renderCompGates\(\);/, '讀完元件清單就重畫變灰');
});

test('元件壓灰保守版：總開關永遠能按；直播卡只有 Python 環境確定沒有才壓灰其餘列，語音辨識認不出只顯示一行提醒＋去安裝、控制項照常可用；圖片翻譯缺元件時總開關照樣能按', () => {
  function R(comp) {
    const nodes = {};
    const node = (id) => (nodes[id] = nodes[id] || { id, hidden: true, inert: false, children: [], _cls: new Set(), get classList() { const s = this._cls; return { toggle: (c, on) => (on ? s.add(c) : s.delete(c)) }; } });
    for (const [card, master] of [['live-card', 'row-live-enabled'], ['img-card', 'row-img-enabled']]) {
      node(card).children = [node(master), node(`${card}-r1`), node(`${card}-r2`)];
    }
    const env = {
      state: { comp, settings: {}, meta: { plamoTasks: ['webpage'] }, haasStatus: null }, $: node, hasOwn: (o, k) => Object.prototype.hasOwnProperty.call(o, k),
      renderModelOptions: () => {}, renderLiveModel: () => {}, renderLiveAsr: () => {}, renderImageTranslator: () => {}, renderChat: () => {},
    };
    const helpers = ['setGated', 'setGatedRows'].filter((n) => mainCode.includes(`\n  function ${n}(`));
    run({ fns: ['compAvailable', 'gateMissing', 'haasGateOff', ...helpers, 'renderCompGates', 'plamoTaskList'], vars: GATE_VARS, env }, 'renderCompGates()');
    const gated = (id) => [nodes[id]._cls.has('imt-gated'), nodes[id].inert];
    return { nodes, gated };
  }
  const all = (status) => Object.fromEntries(componentsMod.COMPONENT_IDS.map((id) => [id, status]));
  const OFF = [false, false];
  const ON = [true, true];
  // Python 環境有、語音辨識認不出（手動裝的套件、別的大小的 Whisper、只用 Haas）→ 不壓灰，只提醒
  let r = R(compList({ ...all('installed'), asr: 'missing' }));
  assert.equal(r.nodes['live-comp-gate'].hidden, true, '不顯示「設定不能用」那行');
  assert.equal(r.nodes['live-asr-note'].hidden, false, '顯示語音辨識的提醒');
  for (const id of ['live-card', 'row-live-enabled', 'live-card-r1', 'live-card-r2']) assert.deepEqual(r.gated(id), OFF, id);
  // Python 環境確定沒有 → 其餘列壓灰，總開關那一列照常
  r = R(compList({ ...all('installed'), 'python-env': 'missing' }));
  assert.deepEqual([r.nodes['live-comp-gate'].hidden, r.nodes['live-asr-note'].hidden], [false, true]);
  assert.deepEqual(r.gated('live-card'), OFF, '卡片本身不 inert（不然總開關也按不到）');
  assert.deepEqual(r.gated('row-live-enabled'), OFF, '總開關能按、至少能關掉');
  assert.deepEqual([r.gated('live-card-r1'), r.gated('live-card-r2')], [ON, ON]);
  // 自訂 Python 路徑找得到 → 不算沒有
  r = R(compList({ ...all('installed'), 'python-env': 'missing', asr: 'missing' }, { 'python-env': { using: 'custom', customFound: true }, asr: { using: 'custom', customFound: true } }));
  assert.deepEqual([r.nodes['live-comp-gate'].hidden, r.gated('live-card-r1')], [true, OFF]);
  // 圖片翻譯缺套件 → 其餘列壓灰，總開關照樣能按
  r = R(compList({ ...all('installed'), 'image-render': 'missing' }));
  assert.equal(r.nodes['img-comp-gate'].hidden, false);
  assert.deepEqual([r.gated('img-card'), r.gated('row-img-enabled'), r.gated('img-card-r1'), r.gated('img-card-r2')], [OFF, OFF, ON, ON]);
  // 裝回來 → 全部恢復
  r = R(compList(all('installed')));
  for (const id of ['live-card-r1', 'img-card-r1', 'row-live-enabled', 'row-img-enabled']) assert.deepEqual(r.gated(id), OFF, id);
  assert.equal(r.nodes['live-asr-note'].hidden, true);
  // 標記：總開關確實在那一列裡；提醒預設隱藏、帶「去安裝」
  assert.match(markup, /<div class="imt-row" id="row-live-enabled">[\s\S]{0,400}id="sw-live-enabled"/);
  assert.match(markup, /<div class="imt-row" id="row-img-enabled">[\s\S]{0,400}id="sw-img-enabled"/);
  assert.match(markupTag('live-asr-note'), /\shidden[\s>]/);
  assert.match(markup, /id="live-asr-note"[^>]*>[\s\S]{0,300}data-i18n="gate\.liveAsr"[\s\S]{0,120}data-gate="live" data-i18n="gate\.goInstall"/);
});

test('A131 顯示卡記憶體：設定頁的估計（vramEstimate）和伺服器 vram.js 的 estimateSelectionVramMb 同一套規則（PLaMo 大小＋同時翻幾段、Whisper 大小、Haas-ja、自己開的 Haas 不算）', () => {
  const vramMod = require('../vram');
  const vt = vramMod.publicTable().models;
  const vramEstimate = run({ fns: ['vramEstimate', 'mdl', 'lv', 'liveAvailable', 'imageAvailable', 'img', 'plamoTaskList'], vars: ['LIVE_ASR_NAMES'], env: { state: { meta: { plamoTasks: [...config.PLAMO_TASKS] } } } }, 'vramEstimate');
  const cases = [
    {},
    { models: { webpage: 'plamo' } },
    { models: { subtitles: 'plamo' }, plamo: { size: '8b', parallel: 3 } },
    { live: { engine: 'plamo' }, plamo: { size: '31b', parallel: 4 } },
    { live: { enabled: true, whisperModel: 'medium' } },
    { live: { enabled: true, asrEngine: 'haas' } },
    { live: { enabled: true, asrEngine: 'haas', engine: 'plamo' }, plamo: { size: '2b', parallel: 2 } },
    { live: { enabled: false, asrEngine: 'haas' }, models: { input: 'plamo' } },
    { chat: { engine: 'plamo' } },
    { chat: { enabled: false, engine: 'plamo' }, plamo: { size: '8b', parallel: 2 } },
    { image: { translator: 'plamo' }, plamo: { size: '8b' } },
    { image: { enabled: false, translator: 'plamo' } },
    { image: { translator: 'google' } },
  ];
  for (const c of cases) {
    const s = config.toPublicSettings(config.deepMerge(config.defaultConfig(), c));
    for (const own of [false, true]) {
      const page = vramEstimate(s, vt, own);
      const server = vramMod.estimateSelectionVramMb(s, { haasExternal: own });
      assert.deepEqual([page.totalMb, page.items.length], [server.totalMb, server.items.length], `${JSON.stringify(c)} own=${own}`);
    }
  }
  assert.deepEqual(vramEstimate(config.toPublicSettings(config.defaultConfig()), null, false), { totalMb: 0, items: [] }, '舊伺服器沒有表');
});

test('A131 顯示卡記憶體卡片：總量／估計／實際已用；估計超過總量、已用到 95% 各自標紅；查不到寫「查不到」不標紅；不定時查（只在進模型分頁與按「重新整理」時查 /api/gpu）', () => {
  const vt = require('../vram').publicTable().models;
  function V(settings, gpu, { busy = false, meta = { plamoTasks: [...config.PLAMO_TASKS], vram: { models: vt } } } = {}) {
    const nodes = {};
    const node = (id) => (nodes[id] = nodes[id] || { id, hidden: false, disabled: false, textContent: '', _cls: new Set(), get classList() { const s = this._cls; return { toggle: (c, on) => (on ? s.add(c) : s.delete(c)) }; } });
    const env = {
      state: { settings, meta, gpu, gpuBusy: busy, haasStatus: null, comp: null }, $: node, t: (k, v) => (v ? `${k}|${JSON.stringify(v)}` : k), tk: tkId,
    };
    run({ fns: ['vramModels', 'vramGb', 'vramEstimate', 'renderVram', 'haasMode', 'mdl', 'lv', 'liveAvailable', 'imageAvailable', 'img', 'plamoTaskList'], vars: ['LIVE_ASR_NAMES', 'VRAM_FULL_RATIO'], env }, 'renderVram()');
    const red = (id) => nodes[id]._cls.has('imt-vram-over');
    return { nodes, red };
  }
  const s = config.toPublicSettings(config.deepMerge(config.defaultConfig(), { models: { webpage: 'plamo' }, plamo: { size: '8b', parallel: 1 }, live: { enabled: true } }));
  const estMb = vt['plamo:8b'].mb + vt['whisper:large-v3-turbo'].mb;
  const gb = (mb) => (mb / 1024).toFixed(1) + ' GB';
  let r = V(s, { available: true, name: 'NVIDIA GeForce RTX 4070', totalMb: 12282, usedMb: 3000 });
  assert.deepEqual([r.nodes['sec-vram'].hidden, r.nodes['vram-total'].textContent, r.nodes['vram-gpu-name'].textContent, r.nodes['vram-used'].textContent],
    [false, '12.0 GB', 'NVIDIA GeForce RTX 4070', '2.9 GB']);
  assert.equal(r.nodes['vram-est'].textContent, `vram.estValue|${JSON.stringify({ gb: gb(estMb) })}`);
  assert.equal(r.nodes['vram-est-items'].textContent, 'PLaMo 8B + Whisper large-v3-turbo');
  assert.deepEqual([r.nodes['vram-over-est'].hidden, r.red('vram-est'), r.nodes['vram-over-used'].hidden, r.red('vram-used')], [true, false, true, false]);
  r = V(s, { available: true, name: 'small', totalMb: 6144, usedMb: 5900 });
  assert.deepEqual([r.nodes['vram-over-est'].hidden, r.red('vram-est'), r.nodes['vram-over-used'].hidden, r.red('vram-used')], [false, true, false, true], '估計 > 總量、已用 ≥ 95%');
  r = V(s, { available: true, name: 'x', totalMb: 10000, usedMb: 9499 });
  assert.equal(r.red('vram-used'), false, '95% 以下不標紅');
  for (const g of [null, { available: false, code: 'GPU_UNAVAILABLE' }, { available: true, totalMb: 0 }]) {
    r = V(s, g);
    assert.deepEqual([r.nodes['vram-total'].textContent, r.nodes['vram-used'].textContent, r.red('vram-est'), r.red('vram-used'), r.nodes['vram-over-est'].hidden],
      ['vram.unknown', 'vram.unknown', false, false, true], JSON.stringify(g));
  }
  r = V(s, null, { busy: true });
  assert.deepEqual([r.nodes['vram-total'].textContent, r.nodes['vram-refresh'].disabled], ['vram.checking', true]);
  r = V(config.toPublicSettings(config.deepMerge(config.defaultConfig(), { live: { enabled: false } })), null);
  assert.equal(r.nodes['vram-est-items'].textContent, 'vram.estNone', '沒有要放上顯示卡的模型');
  r = V(s, null, { meta: { plamoTasks: [] } });
  assert.equal(r.nodes['sec-vram'].hidden, true, '舊伺服器（沒有 meta.vram）整段藏起來');
  // 不定時查：refreshGpu 只在進模型分頁（route）與按「重新整理」時呼叫
  assert.equal([...mainCode.matchAll(/refreshGpu\b/g)].length, 3, '定義＋route＋按鈕，沒有別處');
  assert.match(extractFn('route'), /if \(state\.loaded && changed && page === 'models'\) refreshGpu\(\);/);
  assert.match(mainCode, /\$\('vram-refresh'\)\.addEventListener\('click', refreshGpu\);/);
  assert.match(mainCode, /async function refreshGpu\(\) \{\n    if \(state\.gpuBusy\) return;[\s\S]{0,200}api\('GET', '\/api\/gpu'/);
  assert.doesNotMatch(extractFn('renderVram'), /innerHTML|setInterval|setTimeout/);
  assert.ok(HTML.includes('id="h-vram"'));
  for (const id of ['sec-vram', 'vram-refresh', 'vram-card', 'vram-gpu-name', 'vram-total', 'vram-est-items', 'vram-over-est', 'vram-est', 'vram-over-used', 'vram-used']) markupTag(id);
  assert.match(markupTag('sec-vram'), /\shidden[\s>]/);
});

test('A128／A130／A131 字典：變灰提示、顯示卡記憶體、PLaMo 31B、新元件的鍵三語都有、佔位符一致；白話（不寫 VRAM、nvidia-smi、元件代號）', () => {
  const keys = ['gate.live', 'gate.image', 'gate.plamo', 'gate.plamoSize', 'gate.haas', 'gate.goInstall', 'vram.title', 'vram.desc', 'vram.refresh', 'vram.totalTitle', 'vram.estTitle',
    'vram.usedTitle', 'vram.usedDesc', 'vram.overEst', 'vram.overUsed', 'vram.unknown', 'vram.checking', 'vram.estValue', 'vram.estNone', 'vram.optSuffix', 'comp.namePlamo31b',
    'comp.nameHaas', 'comp.vram', 'comp.license', 'comp.manualHaas', 'plamo.size31b', 'plamo.size31bMissing'];
  const ph = { 'vram.estValue': ['{gb}'], 'vram.optSuffix': ['{gb}'], 'comp.vram': ['{gb}'], 'comp.license': ['{name}'] };
  for (const lang of LANGS) {
    const d = I18N[lang];
    for (const k of keys) {
      assert.ok(typeof d[k] === 'string' && d[k].trim(), `${lang} 缺 ${k}`);
      assert.deepEqual(placeholders(d[k]), ph[k] || [], `${lang} ${k}`);
      if (!/^comp\.manual/.test(k)) assert.doesNotMatch(d[k], /VRAM|nvidia-smi|python-env|image-render|llama-server|haas-ja|plamo-31b/, `${lang} ${k} 白話`);
    }
  }
});

test('語音字幕擴大到其他網站（plans/yakuru-asr-any-site.md）：分頁開頭三語不再寫「只支援 Twitch 與 YouTube」，改寫其他網站上瀏覽器讀得到聲音的影片也行、有版權保護的網站（Netflix、Prime Video）與框架裡的影片不行；快捷鍵說明寫到其他網站；用法說明寫明影片開始播放後才出現、抓不到聲音會說原因', () => {
  const want = {
    'zh-TW': { other: /其他網站上瀏覽器讀得到聲音的影片/, no: /有版權保護的網站（Netflix、Prime Video 等）和內嵌在框架裡的影片不行/, key: /其他網站正在播放的影片/,
      how: [/其他網站：影片開始播放後，小面板與 Tampermonkey 選單才會出現這一項/, /版權保護、影片來自別的網域、要先在網頁上點一下/] },
    en: { other: /videos on other sites whose sound the browser can read/, no: /copy-protected sites \(Netflix, Prime Video, etc\.\) and videos embedded in a frame don't work/, key: /a video playing on another site/,
      how: [/On other sites, the item appears in the panel and the Tampermonkey menu once a video starts playing/, /copy protection, a video from another domain, or you need to click the page first/] },
    ja: { other: /ほかのサイトでブラウザが音声を読み取れる動画/, no: /著作権保護のあるサイト（Netflix、Prime Video など）や、フレームに埋め込まれた動画では使えません/, key: /ほかのサイトで再生中の動画/,
      how: [/ほかのサイトでは、動画の再生が始まるとパネルと Tampermonkey のメニューにこの項目が出ます/, /著作権保護、別のドメインの動画、先にページをクリックする/] },
  };
  const stale = { 'zh-TW': /只支援 Twitch 與 YouTube/, en: /Only Twitch and YouTube/, ja: /Twitch と YouTube（[^）]*）だけ/ };
  for (const lang of LANGS) {
    const d = I18N[lang];
    const w = want[lang];
    assert.match(d['live.desc'], w.other, `${lang} live.desc 其他網站`);
    assert.match(d['live.desc'], w.no, `${lang} live.desc 不行的情況`);
    assert.doesNotMatch(d['live.desc'], stale[lang], `${lang} 不再寫只支援兩個網站`);
    assert.match(d['live.shortcutDesc'], w.key, `${lang} live.shortcutDesc`);
    for (const re of w.how) assert.match(d['live.howDesc'], re, `${lang} live.howDesc ${re}`);
  }
});

test('圖片翻譯（分頁畫面）：用法寫明保護畫面的網站按 Alt+P 時瀏覽器會問要不要分享這個分頁、按允許才讀得到、同一頁之後不用再按；按鍵點擊滾輪會收掉；網站自己換頁時舊譯圖可能留著；用螢幕上的大小、字小先放大', () => {
  const want = {
    'zh-TW': [/少年ジャンプ＋/, /按 Alt\+P 時瀏覽器會問要不要分享這個分頁，按允許才讀得到/, /同一頁之後不用再按/, /只要按鍵、點擊或滾輪，譯圖就會收掉，要再按一次 Alt\+P/, /網站自己換頁.*舊譯圖可能留著/, /螢幕上顯示的大小，字太小時先把頁面放大/],
    en: [/Shonen Jump\+/, /the browser asks whether to share this tab, and the page can be read only if you allow it/, /won't be asked again on the same page/, /any key press, click, or scroll removes the translated images, so press Alt\+P again/, /turns the page by itself.*the old translation may stay/, /size shown on screen, so zoom in on the page first/],
    ja: [/少年ジャンプ＋/, /Alt\+P を押すとブラウザーがこのタブを共有するか確認します。許可すると読み取れます/, /同じページでは次から押す必要はありません/, /キー操作・クリック・スクロールをすると翻訳画像が消える/, /サイトが自分でページを切り替えたとき.*古い翻訳画像が残る/, /画面に表示されている大きさ.*先にページを拡大/],
  };
  for (const lang of LANGS) for (const re of want[lang]) assert.match(I18N[lang]['img.howDesc'], re, `${lang} img.howDesc`);
});

test('圖片翻譯（分頁畫面＋翻頁後自動翻譯）：用法寫明開關開著時——新版 Edge／Chrome 上一動譯圖不閃回原圖、換了頁約半秒內舊譯圖收掉、新的一頁接著自動翻譯；只剩一小部分看得到或瀏覽器不支援時照舊先藏起來、換了頁就翻新的一頁、沒換就顯示回來；關著時一動就收掉；開關名稱和那一列的標題一致', () => {
  const want = {
    'zh-TW': [/開著「翻頁後自動翻譯」時：在新版的 Edge 或 Chrome 上，按鍵、點擊或滾輪不會讓譯圖閃回原圖，換了頁約半秒內舊的譯圖會收掉，新的一頁接著自動翻譯/,
      /頁面捲到只剩一小部分看得到、或瀏覽器不支援時，按鍵、點擊或滾輪照舊會讓譯圖先藏起來，換了頁就翻新的一頁、沒換就顯示回來/,
      /關著時只要按鍵、點擊或滾輪，譯圖就會收掉，要再按一次 Alt\+P/, /動一下就會藏起來或收掉/],
    en: [/with "Translate the next page automatically" on: in recent versions of Edge or Chrome, a key press, click, or scroll doesn't make the translated images flash back to the original, and when the page changes, the old translated images are removed within about half a second and the new page is then translated automatically/,
      /if the page is scrolled so that only a small part of it is visible, or the browser doesn't support this, a key press, click, or scroll still hides the translated images first: if the page changed, the new page is translated; if not, they come back/,
      /With it off, any key press, click, or scroll removes the translated images, so press Alt\+P again/],
    ja: [/「ページをめくったら自動で翻訳」がオンのとき、新しい Edge や Chrome では、キー操作・クリック・スクロールをしても翻訳画像が原画像に戻ってちらつくことはなく、ページが変わると約 0\.5 秒で古い翻訳画像が消え、続けて新しいページを自動で翻訳します/,
      /ページのごく一部しか見えないところまでスクロールしたときや、ブラウザーが対応していないときは、これまでどおりキー操作・クリック・スクロールをすると翻訳画像がいったん隠れ、ページが変わっていれば新しいページを翻訳し、変わっていなければ元に戻ります/,
      /オフのときは、キー操作・クリック・スクロールをすると翻訳画像が消える/, /操作すると隠れるか消えます/],
  };
  for (const lang of LANGS) {
    const d = I18N[lang]['img.howDesc'];
    for (const re of want[lang]) assert.match(d, re, `${lang} img.howDesc`);
    assert.ok(d.includes(I18N[lang]['img.followTitle']), `${lang} 開關名稱和標題一致`);
  }
});

test('YouTube 聊天室翻譯（plans/yakuru-youtube-chat.md）：卡片在網頁翻譯下面、預設隱藏；三語齊全、寫明選 Google 會送到 Google；開關與引擎送得過伺服器驗證', () => {
  const sec = markupTag('sec-chat');
  assert.match(sec, /\shidden[\s>]/);
  const general = HTML.slice(HTML.indexOf('id="page-general"'), HTML.indexOf('id="page-floating-ball"'));
  const at = ['sec-webpage', 'sec-chat', 'sw-chat-enabled', 'slot-chat-engine', 'slot-chat-display', 'st-chat', 'sec-wp-sites'].map((id) => general.indexOf(`id="${id}"`));
  assert.ok(at.every((x, i) => x >= 0 && (i === 0 || x > at[i - 1])), JSON.stringify(at));
  assert.equal(attrOf(markupTag('sw-chat-enabled'), 'aria-labelledby'), 'lbl-chat-enabled');
  for (const lang of LANGS) {
    for (const k of ['chat.title', 'chat.desc', 'chat.enabledTitle', 'chat.enabledDesc', 'chat.engineTitle', 'chat.engineDesc', 'chat.displayTitle', 'chat.displayDesc', 'chat.display.follow', 'chat.display.dual', 'chat.display.translation']) assert.ok(I18N[lang][k] && I18N[lang][k].trim(), `${lang} 缺 ${k}`);
    for (const p of leafPaths(config.defaultConfig().chat, 'chat')) for (const kind of ['field', 'detail']) assert.ok(I18N[lang][`${kind}.${p}`], `${lang} 缺 ${kind}.${p}`);
    assert.match(I18N[lang]['chat.engineDesc'], /Google/);
  }
  assert.match(I18N['zh-TW']['chat.engineDesc'], /留言會送到 Google/);
  assert.match(I18N['zh-TW']['chat.desc'], /看直播時也能在懸浮球面板開關/);
  for (const display of ['follow', 'dual', 'translation']) assert.ok(serverAccepts({ chat: { display } }), display);
  const sw = run({ fns: ['chatAvailable', 'chatOf'], vars: ['CHAT_SWITCH'], env: { tk: tkId } }, 'CHAT_SWITCH');
  assert.deepEqual(sw.patch(false), { chat: { enabled: false } });
  assert.ok(serverAccepts(sw.patch(true)) && serverAccepts({ chat: { engine: 'google' } }) && serverAccepts({ chat: { engine: 'plamo' } }));
  assert.match(extractFn('save'), /renderLive\(\); renderChat\(\);/);
  assert.match(loadSrc(), /renderChat\(\);/);
  assert.match(extractFn('applyUiLang'), /renderChat\(\);/);
});

test('YouTube 聊天室翻譯：renderChat() 依伺服器有沒有 settings.chat 藏／顯整張卡片；引擎只有 Google 與 PLaMo，本機模型確定不在時 PLaMo 變灰', () => {
  function scenario(settings, usable = null) {
    const nodes = { 'sec-chat': { hidden: null } };
    const seen = { opts: null, value: null, on: null, modes: null, mode: null };
    const env = {
      tk: tkId, t: tkId, state: { settings }, $: (id) => nodes[id] || { id }, setSwitch: (b, on) => { seen.on = on; }, plamoUsable: () => usable,
      ddChatEngine: { setOptions: (o) => { seen.opts = o.map((x) => [x.value, !!x.disabled]); }, setValue: (v) => { seen.value = v; } },
      ddChatDisplay: { setOptions: (o) => { seen.modes = o.map((x) => x.value); }, setValue: (v) => { seen.mode = v; } },
    };
    run({ fns: ['chatAvailable', 'chatOf', 'renderChat'], vars: ['CHAT_SWITCH'], env }, 'renderChat()');
    return { hidden: nodes['sec-chat'].hidden, ...seen };
  }
  assert.deepEqual(scenario({ general: {} }), { hidden: true, opts: null, value: null, on: null, modes: null, mode: null });
  const modes = ['follow', 'dual', 'translation'];
  assert.deepEqual(scenario({ chat: { enabled: true, engine: 'google', display: 'follow' } }), { modes, mode: 'follow', hidden: false, opts: [['google', false], ['plamo', false]], value: 'google', on: true });
  assert.deepEqual(scenario({ chat: { enabled: false, engine: 'plamo', display: 'translation' } }, false), { modes, mode: 'translation', hidden: false, opts: [['google', false], ['plamo', true]], value: 'plamo', on: false });
  assert.doesNotThrow(() => scenario(null));
});

test('翻譯前先查作品譯名的開關（plans/yakuru-work-terms.md）：在語言那張卡片、名稱指到標題；三語的說明都寫到 Claude 與 15 秒', () => {
  const card = HTML.slice(HTML.indexOf('id="h-prefs"'), HTML.indexOf('id="h-reading"'));
  assert.match(card, /id="sw-work-terms" role="switch" aria-checked="false" aria-labelledby="lbl-work-terms"/);
  assert.match(card, /id="lbl-work-terms" data-i18n="prefs\.workTermsTitle"/);
  assert.match(HTML, /save\('prefs', \{ general: \{ workTerms: next \} \}\)/);
  assert.match(HTML, /setSwitch\(swWorkTerms, g\.workTerms === true\)/);
  const descs = [...HTML.matchAll(/"prefs\.workTermsDesc": "([^\n]*)",/g)].map((m) => m[1]);
  assert.equal(descs.length, 3);
  for (const d of descs) { assert.match(d, /Claude/); assert.match(d, /15/); }
  assert.ok(HTML.includes('"prefs.workTermsTitle": "翻譯前先查作品的人名與專有名詞"'));
});
