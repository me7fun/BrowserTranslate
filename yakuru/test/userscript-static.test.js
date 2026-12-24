'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SCRIPT = path.join(__dirname, '..', 'userscript', 'translate.user.js');
const SOURCE = fs.readFileSync(SCRIPT, 'utf8');

const GM_NAMES = ['GM_registerMenuCommand', 'GM_xmlhttpRequest', 'GM_getValue', 'GM_setValue'];
const calls = [];
for (const n of GM_NAMES) globalThis[n] = (...a) => { calls.push(n); return undefined; };
delete require.cache[require.resolve(SCRIPT)];
const us = require(SCRIPT);
for (const n of GM_NAMES) delete globalThis[n];

const SAMPLE = [
  '<?xml version="1.0" encoding="utf-8"?>',
  '<tt xmlns="http://www.w3.org/ns/ttml" xmlns:tts="http://www.w3.org/ns/ttml#styling" ttp:version="2" xml:lang="jp">',
  '  <head><styling><style xml:id="s2" tts:color="white"/></styling>',
  '  <layout><region xml:id="r1" tts:writingMode="tbrl"/></layout></head>',
  '  <body><div>',
  '    <p begin="00:00:01.000" end="00:00:02.000"><span style="s2">  </span></p>',
  '    <p begin="00:00:03.000" end="00:00:05.000"><span style="s2">（テスト）<br/>こんにちは &amp; さようなら</span></p>',
  '    <p begin="00:00:06.000" end="00:00:07.500" region="r1">二行目&#x3002;</p>',
  '  </div></body>',
  '</tt>',
].join('\n');

const INPUT_SECTION_MARK = '// 輸入框翻譯（輸入框打好字';
function inputSection() {
  const start = SOURCE.indexOf(INPUT_SECTION_MARK);
  const end = SOURCE.indexOf('// 分流');
  assert.ok(start > 0 && end > start && SOURCE.indexOf('function startSelection') < start, '找不到輸入框翻譯段的標記');
  return SOURCE.slice(start, end);
}

function loaderSection() {
  const start = SOURCE.indexOf('// 載入器（外層啟動器）');
  const end = SOURCE.indexOf('// 載入器（外層啟動器）到此');
  assert.ok(start > 0 && end > start, '找不到載入器段的標記');
  return SOURCE.slice(start, end);
}

test('require 腳本不會執行瀏覽器段，只匯出純邏輯', () => {
  assert.deepEqual(calls, []);
  assert.equal(typeof us, 'object');
  for (const fn of ['isSubtitleUrl', 'shortHash', 'countParagraphs', 'getXmlLang', 'firstCueText', 'readBodyBounded', 'createFetchWrapper']) {
    assert.equal(typeof us[fn], 'function', fn);
  }
  assert.equal(us.startBrowser, undefined);
  assert.equal(us.bootLoader, undefined, 'require 不會觸發也不會匯出 bootLoader');
});

test('第二階段純邏輯：匯出名稱齊全（瀏覽器段照這些名稱接），且純邏輯段不碰 window／document／GM／fetch／計時器', () => {
  const fns = ['normalizeLang', 'shouldSkipTranslation', 'parseTtml', 'chunkCues', 'chunkIndexAt', 'planOrder', 'buildCueIndex',
    'activeCues', 'renderKey', 'trackKey', 'pickTitle', 'classifyError', 'backoffDelay', 'createScheduler', 'nativeCaptionsNext',
    'nativeMissingStep', 'createLifecycle', 't', 'pickUiLang', 'extractSpeakers', 'validGlossaryEntries', 'glossaryHash',
    'sha256Bytes', 'hmacSha256Bytes', 'hmacSha256Hex', 'equalHex', 'parseSemver', 'compareVersions', 'validateOverrideRecord',
    'validateUpdateResponse', 'decideBoot', 'parseBadList', 'addBadEntry'];
  for (const fn of fns) assert.equal(typeof us[fn], 'function', fn);
  for (const k of ['CHUNK_MAX_CUES', 'CHUNK_MAX_CHARS', 'CUE_MAX_CHARS', 'CONTEXT_MAX_CUES', 'CONTEXT_MAX_CHARS', 'NATIVE_OFF_AFTER_MS',
    'SPEAKER_MAX_CHARS', 'SPEAKERS_MAX_ITEMS', 'GLOSSARY_MAX_ENTRIES', 'GLOSSARY_SOURCE_MAX_CHARS', 'GLOSSARY_TARGET_MAX_CHARS', 'GLOSSARY_TIMEOUT_MS']) {
    assert.equal(typeof us[k], 'number', k);
  }
  assert.equal(typeof us.MESSAGES, 'object');
  const start = SOURCE.indexOf('// 純邏輯段');
  const end = SOURCE.indexOf('// 瀏覽器段');
  assert.ok(start > 0 && end > start);
  const pureCode = SOURCE.slice(start, end).split(/\r?\n/).filter((l) => !/^\s*\/\//.test(l)).join('\n');
  for (const re of [/\bwindow\b/, /\bdocument\b/, /\bGM_\w+/, /\bunsafeWindow\b/, /\bsetTimeout\b/, /\bsetInterval\b/,
    /\brequestAnimationFrame\b/, /\bconsole\./, /\blocation\b/, /\bnavigator\b/]) {
    assert.ok(!re.test(pureCode), `純邏輯段出現 ${re}`);
  }
  const fetchUses = pureCode.split('\n').filter((l) => /\bfetch\b/.test(l));
  assert.ok(fetchUses.every((l) => /fetch\(input\)|origFetch|holder\.fetch|fetch 的第一個參數/.test(l)), fetchUses.join('\n'));
});

test('標頭：版本、@connect、@grant、@match／@include、@run-at 與計畫 4.1 一致', () => {
  const h = us.parseUserscriptHeader(SOURCE);
  assert.deepEqual(h.version, ['0.15.83']);
  assert.equal(us.VERSION, h.version[0], '純邏輯段的 VERSION 要和標頭一致');
  assert.deepEqual(h.name, ['Yakuru']);
  assert.deepEqual(h.namespace, ['yakuru']);
  assert.deepEqual(h['name:zh-TW'], ['Yakuru - 網頁、字幕、圖片翻譯']);
  assert.deepEqual(h['name:zh-CN'], ['Yakuru - 网页、字幕、图片翻译']);
  assert.deepEqual(h['name:ja'], ['Yakuru - ウェブ・字幕・画像翻訳']);
  assert.deepEqual(h['name:en'], ['Yakuru - web page, subtitle & image translation']);
  assert.deepEqual(h.connect, ['127.0.0.1']);
  assert.deepEqual(h.grant, ['GM_xmlhttpRequest', 'GM_getValue', 'GM_setValue', 'GM_registerMenuCommand', 'unsafeWindow']);
  assert.deepEqual(h.match, ['http://*/*', 'https://*/*']);
  assert.deepEqual(h.include, ['/^http:\\/\\/127\\.0\\.0\\.1:\\d+\\/settings/']);
  assert.deepEqual(h['run-at'], ['document-start']);
  assert.deepEqual(h.downloadURL, ['http://127.0.0.1:8787/userscript/translate.user.js']);
  assert.deepEqual(h.updateURL, ['http://127.0.0.1:8787/userscript/translate.user.js']);
  assert.deepEqual(Object.keys(h).sort(), ['connect', 'downloadURL', 'grant', 'icon', 'icon64', 'include', 'match', 'name', 'name:en', 'name:ja', 'name:zh-CN', 'name:zh-TW', 'namespace', 'run-at', 'updateURL', 'version'].sort());
});

test('標頭：@icon／@icon64 是 assets/icon-32.png／icon-64.png 原檔的 PNG data URI（不連 127.0.0.1，伺服器沒開也看得到），各只有一行、幾 KB 以內', () => {
  const h = us.parseUserscriptHeader(SOURCE);
  for (const [key, file, px] of [['icon', 'icon-32.png', 32], ['icon64', 'icon-64.png', 64]]) {
    assert.equal(h[key].length, 1, key);
    const m = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(h[key][0]);
    assert.ok(m, `${key} 是 PNG data URI`);
    const bytes = Buffer.from(m[1], 'base64');
    assert.ok(bytes.equals(fs.readFileSync(path.join(__dirname, '..', 'assets', file))), `${key} 和 assets/${file} 一模一樣`);
    assert.equal(bytes.readUInt32BE(16), px, `${key} 寬 ${px}`);
    assert.equal(bytes.readUInt32BE(20), px, `${key} 高 ${px}`);
    assert.ok(h[key][0].length <= 4096, `${key} 的 data URI 不超過 4 KB（${h[key][0].length}）`);
  }
});

test('改名 Yakuru：強調色是紫色（#7c3aed、滑過 #6d28d9），舊的粉紅一個都不剩；網頁上的元素 id／class 都以 yakuru- 開頭', () => {
  for (const old of [/ea4c89/i, /d63d78/i, /b8326b/i, /234,\s*76,\s*137/, /236,\s*94,\s*149/, /\bpink\b/i]) assert.doesNotMatch(SOURCE, old);
  assert.ok((SOURCE.match(/#7c3aed/g) || []).length >= 8, '懸浮球、轉圈、面板選中、「譯」按鈕、反白圖示都用紫色');
  assert.ok((SOURCE.match(/#6d28d9/g) || []).length >= 2, '「譯」按鈕與反白圖示滑過');
  assert.ok(SOURCE.includes("'.ball.on,.ball.paused{background:#5b21b6;}',"), '懸浮球翻好／暫停時是深一點的紫（原本是深一點的粉紅 #b8326b）');
  const ids = [...SOURCE.matchAll(/^const \w+_ID = '([^']+)';/gm)].map((m) => m[1]);
  assert.ok(ids.length >= 10, ids.join(','));
  for (const id of ids) assert.match(id, /^yakuru-/, id);
  assert.ok(SOURCE.includes("el.className = 'yakuru-tr';") && SOURCE.includes("'.yakuru-tr{"));
  assert.match(SOURCE, /^const DIAG_PREFIX = '\[yakuru:diag\]';$/m);
  assert.match(SOURCE, /^const LOADER_TT_POLICY_NAME = 'yakuru-loader';$/m);
});

test('標頭守衛：除了 @version 那一行，標頭逐行和寫死的清單一字不差（標頭一變，新版就送不到已裝的瀏覽器）', () => {
  const lines = SOURCE.split(/\r?\n/);
  const start = lines.indexOf('// ==UserScript==');
  const end = lines.indexOf('// ==/UserScript==');
  assert.equal(start, 0, '標頭在檔案第一行');
  assert.ok(end > start);
  const header = lines.slice(start, end + 1);
  const versionLines = header.filter((l) => /^\/\/ @version\b/.test(l));
  assert.equal(versionLines.length, 1);
  assert.match(versionLines[0], /^\/\/ @version      \d+\.\d+\.\d+$/);
  assert.deepEqual(header.filter((l) => !/^\/\/ @version\b/.test(l)), [
    '// ==UserScript==',
    '// @name         Yakuru',
    '// @namespace    yakuru',
    '// @name:zh-TW   Yakuru - 網頁、字幕、圖片翻譯',
    '// @name:zh-CN   Yakuru - 网页、字幕、图片翻译',
    '// @name:ja      Yakuru - ウェブ・字幕・画像翻訳',
    '// @name:en      Yakuru - web page, subtitle & image translation',
    `// @icon         data:image/png;base64,${fs.readFileSync(path.join(__dirname, '..', 'assets', 'icon-32.png')).toString('base64')}`,
    `// @icon64       data:image/png;base64,${fs.readFileSync(path.join(__dirname, '..', 'assets', 'icon-64.png')).toString('base64')}`,
    '// @match        http://*/*',
    '// @match        https://*/*',
    '// @include      /^http:\\/\\/127\\.0\\.0\\.1:\\d+\\/settings/',
    '// @run-at       document-start',
    '// @grant        GM_xmlhttpRequest',
    '// @grant        GM_getValue',
    '// @grant        GM_setValue',
    '// @grant        GM_registerMenuCommand',
    '// @grant        unsafeWindow',
    '// @connect      127.0.0.1',
    '// @downloadURL  http://127.0.0.1:8787/userscript/translate.user.js',
    '// @updateURL    http://127.0.0.1:8787/userscript/translate.user.js',
    '// ==/UserScript==',
  ]);
  assert.equal(header.indexOf(versionLines[0]), 3, '@version 仍在第 4 行（只改數字）');
  assert.ok(!/GM_setClipboard|GM\.setClipboard|GM_download|GM_openInTab|GM_notification/.test(SOURCE));
});

test('0.9.4 靜態：腳本大小不超過載入器與伺服器的上限（524,288 位元組）；腳本不送 PUT（寫設定只走 PATCH /api/settings/quick，路徑常數只出現一次）', () => {
  assert.equal(us.LOADER_MAX_CODE_BYTES, 2097152);
  assert.ok(Buffer.byteLength(SOURCE, 'utf8') <= us.LOADER_MAX_CODE_BYTES, String(Buffer.byteLength(SOURCE, 'utf8')));
  assert.ok(!/['"]PUT['"]/.test(SOURCE), '沒有 PUT 請求');
  assert.equal((SOURCE.match(/'\/api\/settings\/quick'/g) || []).length, 1);
  assert.equal((SOURCE.match(/QUICK_SETTINGS_PATH/g) || []).length, 3, '定義、匯出、送出各一處');
});

test('靜態：腳本檔不含 CR（換行固定 LF；.gitattributes 釘住 yakuru/userscript/*.user.js text eol=lf）', () => {
  const raw = fs.readFileSync(SCRIPT);
  assert.equal(raw.indexOf(0x0d), -1, '腳本檔含 CR：請在乾淨的工作區刪掉這個檔再 git checkout -- 取出（.gitattributes 會用 LF）');
  const attrs = fs.readFileSync(path.join(__dirname, '..', '..', '.gitattributes'), 'utf8');
  assert.ok(attrs.split(/\r?\n/).includes('yakuru/userscript/*.user.js text eol=lf'), '.gitattributes 有腳本檔的 LF 規則');
});

test('標頭：放寬 @match 時沒有多要權限——@grant／@connect 清單和 0.5.0 完全相同', () => {
  const h = us.parseUserscriptHeader(SOURCE);
  assert.deepEqual(h.grant, ['GM_xmlhttpRequest', 'GM_getValue', 'GM_setValue', 'GM_registerMenuCommand', 'unsafeWindow']);
  assert.deepEqual(h.connect, ['127.0.0.1']);
});

test('靜態：沒有 innerHTML、沒有改 XHR 原型、沒有注入 script、console 只在 diag 一處且不碰通行碼', () => {
  assert.ok(!SOURCE.includes('innerHTML'));
  assert.ok(!SOURCE.includes('XMLHttpRequest.prototype'));
  assert.ok(!/createElement\(\s*['"]script/i.test(SOURCE));
  assert.ok(!SOURCE.includes('localStorage'));
  assert.ok(!SOURCE.includes('outerHTML'));
  assert.ok(!/\beval\s*\(/.test(SOURCE));
  const consoleLines = SOURCE.split(/\r?\n/).filter((l) => /console\./.test(l) && !/^\s*\/\//.test(l));
  assert.equal(consoleLines.length, 1, consoleLines.join('\n'));
  for (const l of SOURCE.split(/\r?\n/)) {
    if (/console\.|diag\(/.test(l)) assert.ok(!/token|credential/i.test(l.replace(/hasCredential/g, '')), l);
  }
  const uwAssign = SOURCE.match(/pageWin\.\w+\s*=(?!=)/g) || [];
  assert.deepEqual(uwAssign, ['pageWin.fetch =']);
  assert.ok(!/unsafeWindow\.\w+\s*=(?!=)/.test(SOURCE));
  assert.ok(!/unsafeWindow\[/.test(SOURCE));
});

test('靜態（瀏覽器段）：不開頁面可呼叫的入口、沒有動態執行、shadow root 是 open、隱藏樣式的選擇器在、關卡版檢查已移除', () => {
  const start = SOURCE.indexOf('// 瀏覽器段');
  const end = SOURCE.indexOf('// 分流');
  assert.ok(start > 0 && end > start);
  const code = SOURCE.slice(start, end).split(/\r?\n/).filter((l) => !/^\s*\/\//.test(l)).join('\n');
  assert.deepEqual(code.match(/pageWin\.\w+\s*=(?!=)/g) || [], ['pageWin.fetch =']);
  assert.ok(!/pageWin\[/.test(code));
  assert.ok(!/(?:defineProperty|defineProperties|assign)\(\s*(?:pageWin|unsafeWindow)/.test(code));
  assert.ok(!/\bexportFunction\b|\bcloneInto\b/.test(code));
  // 頁面訊息只用在框架握手（plans/imt-lite-web-embedded.md 第 4 項；之前是「完全不用」）：送出的一律是 frameMsg(...)
  const posts = code.match(/\.postMessage\([^\n]*/g) || [];
  assert.equal(posts.length, 4);
  for (const p of posts) assert.match(p, /^\.postMessage\(frameMsg\('(?:hello|sid|ping|toggle)'/);
  assert.equal((SOURCE.match(/addEventListener\(\s*['"]message['"]/g) || []).length, 0, '框架啟動流程的事件一律經外殼的 host.on');
  assert.equal((SOURCE.match(/host\.on\(window, 'message',/g) || []).length, 1);
  assert.equal((SOURCE.match(/listen\(idleListeners, win, 'message', (?:onFrameSid|onFrameHello)\)/g) || []).length, 2);
  assert.equal((SOURCE.match(/['"]message['"]/g) || []).length, 3);
  assert.ok(!/new\s+CustomEvent/.test(code));
  const dispatches = code.split('\n').filter((l) => /dispatchEvent\(/.test(l));
  assert.equal(dispatches.length, 1, dispatches.join('\n'));
  assert.ok(dispatches[0].includes("el.dispatchEvent(new EventCtor('input', { bubbles: true, composed: true }))"), dispatches[0]);
  assert.ok(inputSection().includes(dispatches[0]), 'dispatchEvent 不在 startInput 裡');
  assert.ok(!/\beval\s*\(/.test(SOURCE));
  const loaderCodeLines = SOURCE.split(/\r?\n/).filter((l) => !/^\s*\/\//.test(l));
  const dyn = loaderCodeLines.filter((l) => /new\s+Function\b/.test(l));
  assert.equal(dyn.length, 2, dyn.join('\n'));
  assert.ok(dyn[0].includes("new Function('')"), '第一處只能是探測的固定空字串');
  assert.ok(dyn[1].includes('new Function(...params, code)'), '第二處只能是共用編譯函式');
  const evals = loaderCodeLines.filter((l) => /(?<![\w$-])eval(?![\w$-])/.test(l));
  assert.equal(evals.length, 1, evals.join('\n'));
  assert.ok(evals[0].includes('fn = (0, eval)(script);'), '間接 eval 只能用在共用編譯函式的 Trusted Types 備援');
  const loader = loaderSection();
  for (const l of [...dyn, ...evals]) assert.ok(loader.includes(l), `動態執行不在載入器段：${l}`);
  const compiler = loader.slice(loader.indexOf('function compileLoaderFn('), loader.indexOf('function loaderWrite('));
  assert.ok(compiler.includes(dyn[1]) && compiler.includes(evals[0]), 'new Function 與 eval 都在 compileLoaderFn 裡');
  const compileCalls = loaderCodeLines.filter((l) => /compileLoaderFn\(/.test(l) && !/function compileLoaderFn\(/.test(l));
  assert.deepEqual(compileCalls.map((l) => l.trim()), ["const c = compileLoaderFn(['host'], rec.code);", 'const c = compileLoaderFn(LOADER_PARAMS, rec.code);'],
    'compileLoaderFn 只用在執行框架啟動片段與執行覆蓋版');
  assert.ok(!/setTimeout\(\s*['"`]/.test(SOURCE));
  const shadows = code.match(/attachShadow\(\s*\{[^}]*\}\s*\)/g) || [];
  assert.ok(shadows.length >= 5);
  assert.equal(shadows.filter((s) => /mode:\s*'closed'/.test(s)).length, 7, '只有懸浮球、反白宿主、輸入框提示宿主、寫作面板宿主、圖片翻譯宿主、直播字幕層與 API 額度提示是 closed');
  const closedRe = /attachShadow\(\s*\{\s*mode:\s*'closed'\s*\}\s*\)/g;
  const selShadow = code.slice(code.indexOf('function startSelection'), code.indexOf('function startInput'));
  assert.equal((selShadow.match(closedRe) || []).length, 1, '反白宿主只建一個 closed shadow root');
  const inpShadow = code.slice(code.indexOf('function startInput'));
  assert.equal((inpShadow.match(closedRe) || []).length, 1, '輸入框提示宿主只建一個 closed shadow root');
  for (const s of shadows) assert.match(s, /mode:\s*'(?:open|closed)'/);
  const layerShadow = code.slice(code.indexOf('function mountHost'), code.indexOf('function unmountHost'));
  assert.match(layerShadow, /attachShadow\(\s*\{\s*mode:\s*'open'\s*\}\s*\)/, '字幕層仍是 open');
  assert.ok(SOURCE.includes('#dv-web-player p:has(.atvwebplayersdk-captions-text){display:none !important}'));
  assert.ok(SOURCE.includes('#immersive-translate-caption-window{display:none !important}'));
  assert.ok(/setImportant\(h, \{ all: 'initial' \}\);\s*\n\s*setImportant\(h, \{/.test(SOURCE));
  for (const gone of ['runChecks', 'check-translate', 'checks-done', 'captions-fallback-classes', 'firstCueText(']) {
    assert.ok(!code.includes(gone), gone);
  }
  assert.equal((SOURCE.match(/0\.15\.83\b/g) || []).length, 2);
  assert.equal((SOURCE.match(/0\.15\.82\b/g) || []).length, 0, '上一版（0.15.82）的版本字串不殘留');
  assert.equal((SOURCE.match(/0\.14\.\d/g) || []).length, 0, '上一版（0.14.x）的版本字串不殘留');
  assert.equal((SOURCE.match(/0\.13\.\d/g) || []).length, 0, '上一版（0.13.x）的版本字串不殘留');
  assert.equal((SOURCE.match(/0\.1[12]\.\d/g) || []).length, 0, '上一版（0.11.x、0.12.x）的版本字串不殘留');
  assert.equal((SOURCE.match(/0\.10\.\d/g) || []).length, 0, '上一版（0.10.x）的版本字串不殘留');
  assert.equal((SOURCE.match(/0\.9\.[0123]/g) || []).length, 0, '上一版（0.9.0／0.9.1／0.9.2／0.9.3）的版本字串不殘留');
  const codeLines = SOURCE.split(/\r?\n/).map((l) => l.replace(/^\s*\/\/.*$/, '')).join('\n');
  assert.equal((codeLines.match(/0\.9\.[456789]/g) || []).length, 0, '上一版（0.9.4～0.9.9）的版本字串不殘留在程式裡');
  assert.equal((SOURCE.match(/0\.8\.\d/g) || []).length, 0, '上一版（0.8.x）的版本字串不殘留');
  assert.equal((SOURCE.match(/0\.7\.\d/g) || []).length, 0, '上一版（0.7.x）的版本字串不殘留');
  assert.equal((SOURCE.match(/0\.[34]\.\d/g) || []).length, 0, '舊版本字串不殘留');
  assert.equal((SOURCE.match(/0\.6\.\d/g) || []).length, 0, '上一版的版本字串不殘留');
  assert.ok(!SOURCE.includes('probeRuntime'));
});

test('靜態（人名對照表）：常數值、對照表請求只在一處、診斷只記說話者數量與對照表雜湊', () => {
  assert.equal(us.GLOSSARY_TIMEOUT_MS, 30000);
  assert.equal(us.GLOSSARY_MAX_ENTRIES, 80);
  assert.equal(us.GLOSSARY_SOURCE_MAX_CHARS, 60);
  assert.equal(us.GLOSSARY_TARGET_MAX_CHARS, 80);
  assert.equal((SOURCE.match(/'\/translate\/glossary'/g) || []).length, 1, '只有一個地方送對照表請求');
  const diagLines = SOURCE.split(/\r?\n/).filter((l) => /\bdiag\(/.test(l) && !/^\s*\/\//.test(l));
  for (const l of diagLines) {
    const sp = l.replace(/\bspeakers:/g, '');
    assert.ok(!/\bspeakers\b(?!\.length)/.test(sp), l);
    assert.ok(!/\b(?:S|sess)\.glossary\b(?!State)/.test(l), l);
    const en = l.replace(/!!entries\b|\bentries \?|\bentries\.length\b|glossaryHash\(entries\)/g, '');
    assert.ok(!/\bentries\b/.test(en), l);
  }
  const g = diagLines.filter((l) => /diag\('glossary'/.test(l));
  assert.equal(g.length, 1);
  for (const k of ['ok', 'ms', 'count', 'xCache', 'status', 'hash']) assert.match(g[0], new RegExp(`\\b${k}\\b`), k);
});

test('靜態（反白翻譯）：診斷不印選取文字／上下文／譯文；只有一處送反白請求；整頁翻譯認得反白宿主；浮層文字都用 textContent', () => {
  const start = SOURCE.indexOf('function startSelection');
  const end = SOURCE.indexOf(INPUT_SECTION_MARK);
  assert.ok(start > 0 && end > start);
  const sel = SOURCE.slice(start, end);
  const selCode = sel.split(/\r?\n/).filter((l) => !/^\s*\/\//.test(l)).join('\n');
  const diagLines = selCode.split('\n').filter((l) => /\bdiag\(/.test(l));
  assert.ok(diagLines.length >= 8, String(diagLines.length));
  for (const l of diagLines) {
    assert.match(l, /diag\('sel-[a-z-]+'/, l);
    const stripped = l.replace(/diag\('sel-[a-z-]+'/, '').replace(/[\w.]+\.length\b/g, '');
    assert.ok(!/\b(?:text|raw|context|translation|reading|senses|meaning|resultText|value|body|settings|href|origin|json)\b/.test(stripped), l);
    assert.ok(!/token|credential/i.test(l), l);
  }
  assert.ok(SOURCE.includes("diag('sel-error', { where: 'start', message: errMsg(e) });"));
  assert.equal((selCode.match(/SELECTION_PATH/g) || []).length, 1);
  assert.equal((SOURCE.match(/'\/translate\/selection'/g) || []).length, 1);
  assert.ok(SOURCE.includes("const SELECTION_HOST_ID = 'yakuru-selection';"));
  assert.match(selCode, /setImportant\(h, \{ all: 'initial' \}\);/);
  assert.ok(!/insertAdjacentHTML|DOMParser|createContextualFragment|\.srcdoc|document\.write/.test(SOURCE));
  const web = SOURCE.slice(SOURCE.indexOf('function startWebpage'), start);
  const skipOf = web.slice(web.indexOf('function skipOf'), web.indexOf('function isHiddenEl'));
  assert.match(skipOf, /id === SELECTION_HOST_ID/);
  const own = web.slice(web.indexOf('function isOwnNode'), web.indexOf('function onMutations'));
  assert.match(own, /n\.id === SELECTION_HOST_ID/);
  assert.match(selCode, /const headers = noProto\(\);/);
  assert.match(selCode, /const opts = noProto\(\);/);
  assert.ok(!/pushState|replaceState/.test(selCode));
  const css = SOURCE.slice(SOURCE.indexOf('const SEL_CSS = ['), SOURCE.indexOf('function startSelection'));
  assert.ok(css.includes('@media (prefers-color-scheme: dark)'));
  assert.match(css, /\.icon\{[^}]*width:24px;height:24px;border-radius:50%/);
  assert.ok(css.includes('max-width:${SEL_PANEL_MAX_W}px'));
  assert.ok(SOURCE.includes('const SEL_PANEL_MAX_W = 360;'));
  assert.ok(SOURCE.includes('const SEL_ICON_PX = 24;'));
  assert.equal((selCode.match(/\bsetTimeout\(/g) || []).length, 3);
  for (const p of ['start', 'poll', 'cancel']) assert.equal((SOURCE.match(new RegExp(`'/translate/selection/${p}'`, 'g')) || []).length, 1, p);
  assert.equal((selCode.match(/\bsetInterval\(|requestAnimationFrame\(/g) || []).length, 0);
});

test('靜態（輸入框翻譯）：診斷不印原文／譯文／欄位內容；只有一處送輸入框請求；其他模組認得提示宿主；提示文字都用 textContent；閒置不排計時器', () => {
  const inp = inputSection();
  const code = inp.split(/\r?\n/).filter((l) => !/^\s*\/\//.test(l)).join('\n');
  const diagLines = code.split('\n').filter((l) => /\bdiag\(/.test(l));
  assert.ok(diagLines.length >= 12, String(diagLines.length));
  for (const l of diagLines) {
    assert.match(l, /diag\('inp-[a-z-]+'/, l);
    const stripped = l.replace(/diag\('inp-[a-z-]+'/, '').replace(/[\w.]+\.length\b/g, '');
    assert.ok(!/\b(?:text|raw|translation|value|v0|v1|before|after|expected|prefix|body|settings|href|origin|json|el)\b/.test(stripped), l);
    assert.ok(!/token|credential/i.test(l), l);
  }
  assert.ok(SOURCE.includes("diag('inp-error', { where: 'start', message: errMsg(e) });"));
  assert.equal((code.match(/INPUT_PATH/g) || []).length, 1);
  assert.equal((SOURCE.match(/'\/translate\/input'/g) || []).length, 1);
  assert.match(code, /const headers = noProto\(\);/);
  assert.match(code, /const opts = noProto\(\);/);
  assert.ok(SOURCE.includes("const INPUT_HOST_ID = 'yakuru-input';"));
  assert.match(code, /setImportant\(h, \{ all: 'initial' \}\);/);
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(inp));
  assert.ok(!/\.focus\(/.test(code), '不呼叫 focus() 搶焦點');
  assert.ok(!/Escape|'Esc'/.test(code), '復原不用 Esc');
  assert.ok(!/keyCode/.test(code), '不看 keyCode');
  assert.match(code, /e\.isTrusted !== true/);
  assert.match(code, /e\.isComposing === true \|\| composing/);
  assert.match(code, /e\.composedPath\(\)/);
  assert.equal((code.match(/\bsetTimeout\(/g) || []).length, 2);
  for (const gone of ['INPUT_SPACE' + '_GAP_MS', "'inp-" + "ime'", 'caret' + 'AtEnd', 'function on' + 'Space', 'function reset' + 'Spaces']) {
    assert.ok(!SOURCE.includes(gone), gone);
  }
  const OLD = 'trigger' + 'Spaces';
  const cbStart = SOURCE.indexOf('// 快照的 input 區塊：');
  const cbEnd = SOURCE.indexOf('\n}\n', SOURCE.indexOf('function inputCacheBlock(settings) {')) + 3;
  assert.ok(cbStart > 0 && cbEnd > cbStart, '找不到 inputCacheBlock');
  const cb = SOURCE.slice(cbStart, cbEnd);
  assert.equal((cb.match(new RegExp(OLD, 'g')) || []).length, 2, '註解一次、補 false 一次');
  assert.ok(cb.includes(`if (blk) blk.${OLD} = false;`));
  assert.ok(!(SOURCE.slice(0, cbStart) + SOURCE.slice(cbEnd)).includes(OLD), '其他地方不出現');
  assert.match(SOURCE, /input: inputCacheBlock\(settings\),/);
  assert.ok(!/listen\(win, 'pointerdown'/.test(inp.slice(inp.indexOf('// ---- 啟動（閒置）'))), '輸入框翻譯不再聽 pointerdown');
  assert.match(code, /function onCompositionStart\(\) \{ composing = true; \}/);
  assert.match(code, /function onCompositionEnd\(\) \{ composing = false; \}/);
  assert.equal((code.match(/\bsetInterval\(|requestAnimationFrame\(|MutationObserver|IntersectionObserver/g) || []).length, 0);
  assert.match(code, /el\.setSelectionRange\(p\.replaceStart, String\(el\.value\)\.length\);/);
  assert.match(code, /execCmd\.call\(doc, 'insertText', false, translation\)/);
  assert.match(code, /Object\.getOwnPropertyDescriptor\(proto, 'value'\)/);
  const web = SOURCE.slice(SOURCE.indexOf('function startWebpage'), SOURCE.indexOf('function startSelection'));
  assert.match(web.slice(web.indexOf('function skipOf'), web.indexOf('function isHiddenEl')), /id === INPUT_HOST_ID/);
  assert.match(web.slice(web.indexOf('function isOwnNode'), web.indexOf('function onMutations')), /n\.id === INPUT_HOST_ID/);
  const sel = SOURCE.slice(SOURCE.indexOf('function startSelection'), SOURCE.indexOf(INPUT_SECTION_MARK));
  assert.match(sel.slice(sel.indexOf('function blockedReason'), sel.indexOf('function focusInEditable')), /id === INPUT_HOST_ID/);
  assert.match(sel.slice(sel.indexOf('function skipForContext'), sel.indexOf('function hiddenEl')), /id === INPUT_HOST_ID/);
  const sb = SOURCE.slice(SOURCE.indexOf('function startBrowser'), SOURCE.indexOf('function registerMenu'));
  assert.match(sb, /inp = startInput\(diag, host\);/);
  assert.match(sb, /if \(inp\) inp\.setSitePlayerOpen\(open\);/);
});

test('靜態（寫作輔助）：診斷不印草稿／參考內容／結果；只有一處送寫作請求；面板裡沒有 keydown 邏輯；其他三個模組都排除面板宿主；startBrowser 接上', () => {
  const start = SOURCE.indexOf('// 寫作輔助面板（快速鍵叫出');
  const end = SOURCE.indexOf('\n// 網頁文字翻譯（懸浮球＋Alt+A');
  assert.ok(start > 0 && end > start, '找不到寫作輔助段的標記');
  const wrt = SOURCE.slice(start, end);
  const code = wrt.split(/\r?\n/).filter((l) => !/^\s*\/\//.test(l)).join('\n');
  const diagLines = code.split('\n').filter((l) => /\bdiag\(/.test(l));
  assert.ok(diagLines.length >= 14, String(diagLines.length));
  for (const l of diagLines) {
    assert.match(l, /diag\('wrt-[a-z-]+'/, l);
    const stripped = l.replace(/diag\('wrt-[a-z-]+'/, '').replace(/[\w.]+\.length\b/g, '');
    assert.ok(!/\b(?:text|str|raw|draft|ref|reference|result|value|body|settings|href|origin|json|ctx)\b/.test(stripped), l);
    assert.ok(!/token|credential/i.test(l), l);
  }
  const open = code.slice(code.indexOf("diag('wrt-open'"), code.indexOf('});', code.indexOf("diag('wrt-open'")));
  assert.ok(!/\b(?:draft|ref|text|value)\b(?!\.length|Chars|Trimmed)/.test(open.replace(/target\.value\.length|ctx\.ref\.length|ctx\.refTrimmed/g, '')), open);
  assert.ok(SOURCE.includes("diag('wrt-error', { where: 'start', message: errMsg(e) });"));
  assert.equal((code.match(/WRITE_PATH/g) || []).length, 1);
  assert.equal((SOURCE.match(/'\/write'/g) || []).length, 1);
  assert.match(code, /const headers = noProto\(\);/);
  assert.match(code, /const opts = noProto\(\);/);
  // 不存草稿與結果：寫進儲存區的只有設定快照，和跟著設定回應更新的介面語言（plans/yakuru-ui-lang-follow.md D3）
  const puts = code.split('\n').filter((l) => /writeStored\(/.test(l) && !/const writeStored/.test(l));
  assert.ok(puts.length >= 1 && puts.every((l) => l.includes('writeStored(SETTINGS_CACHE_KEY, toJson(settingsCacheFrom(settings)))')
    || l.trim() === "if (uiNow) writeStored('uiLang', uiNow);"), puts.join('\n'));
  assert.ok(puts.some((l) => l.includes('SETTINGS_CACHE_KEY')));
  assert.ok(SOURCE.includes("const WRITE_HOST_ID = 'yakuru-write';"));
  assert.equal((code.match(/attachShadow\(\s*\{\s*mode:\s*'closed'\s*\}\s*\)/g) || []).length, 1);
  assert.match(code, /setImportant\(h, \{ all: 'initial' \}\);/);
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(wrt));
  for (const t of ['keydown', 'keyup', 'keypress']) {
    assert.equal((code.match(new RegExp(`listen\\(win, '${t}', \\w+, true\\);`, 'g')) || []).length, 1, t);
  }
  assert.ok(!/addEventListener\(\s*'key/.test(code), '面板元素不聽按鍵事件');
  assert.match(code, /e\.stopImmediatePropagation\(\)/);
  assert.match(code, /e\.isTrusted === true && !\(e\.isComposing === true \|\| composing\)/);
  assert.equal((code.match(/\bsetTimeout\(/g) || []).length, 1);
  assert.equal((code.match(/\bsetInterval\(|requestAnimationFrame\(|MutationObserver|IntersectionObserver/g) || []).length, 0);
  assert.ok(!/insertText|dispatchEvent|\b(?:tg|target|a)\.el\.value\s*=(?!=)|\ba\.value\s*=(?!=)/.test(code), '寫入一律經 replaceValue');
  assert.match(code, /tools\.replaceValue\(tg\.el, str, tg\.value\)/);
  const web = SOURCE.slice(SOURCE.indexOf('function startWebpage'), SOURCE.indexOf('function startSelection'));
  assert.match(web.slice(web.indexOf('function skipOf'), web.indexOf('function isHiddenEl')), /id === WRITE_HOST_ID/);
  assert.match(web.slice(web.indexOf('function isOwnNode'), web.indexOf('function onMutations')), /n\.id === WRITE_HOST_ID/);
  const webKey = web.slice(web.lastIndexOf('function onKeyDown'), web.indexOf('function samplePage'));
  assert.match(webKey, /if \(isWriteHost\(e\.target\) \|\| isWriteHost\(doc\.activeElement\)\) return;/);
  const sel = SOURCE.slice(SOURCE.indexOf('function startSelection'), SOURCE.indexOf(INPUT_SECTION_MARK));
  assert.match(sel.slice(sel.indexOf('function blockedReason'), sel.indexOf('function focusInEditable')), /id === WRITE_HOST_ID/);
  assert.match(sel.slice(sel.indexOf('function skipForContext'), sel.indexOf('function hiddenEl')), /id === WRITE_HOST_ID/);
  assert.match(sel.slice(sel.indexOf('function evaluate'), sel.indexOf('function recheck')), /if \(isWriteHost\(doc\.activeElement\)\) \{ skip\('own'\); return; \}/);
  const inp = inputSection();
  const inpKey = inp.slice(inp.indexOf('function onKeyDown'), inp.indexOf('function onCompositionStart'));
  assert.match(inpKey, /if \(isWriteHost\(targetOf\(e\)\) \|\| isWriteHost\(doc\.activeElement\)\) return;/);
  assert.ok(inpKey.indexOf('isWriteHost') < inpKey.indexOf('onUndoKey'), '先排除面板，再看復原鍵');
  assert.match(inp, /field: \{\s*eligible: g\(eligible, 'inp-field-eligible'\),\s*deepActive: g\(deepActive, 'inp-field-active'\),\s*replaceValue: g\(replaceValue, 'inp-field-replace'\),\s*resolveField: g\(resolveField, 'inp-field-resolve'\),\s*\}/);
  assert.match(inp.slice(inp.indexOf('function undoUsable'), inp.indexOf('function doUndo')), /&& eligible\(u\.el\);/);
  const rv = inp.slice(inp.indexOf('function replaceValue'), inp.indexOf('// ---- 復原'));
  assert.match(rv, /deepActive\(\) !== el \|\| !eligible\(el\) \|\| String\(el\.value\) !== expected/, '聚焦之後再驗一次');
  assert.match(rv, /ok = !!execCmd && deepActive\(\) === el && execCmd\.call\(doc, 'insertText', false, s\) === true;/, 'insertText 只在焦點在目標上時呼叫');
  assert.ok(!/\.focus\(|submit|Enter/.test(rv), '不搶焦點（由寫作面板 focus）、不送出表單、不模擬 Enter');
  const sb = SOURCE.slice(SOURCE.indexOf('function startBrowser'), SOURCE.indexOf('function registerMenu'));
  assert.match(sb, /wrt = startWrite\(diag, host, inp && inp\.field \? inp\.field : null\);/);
  assert.match(sb, /if \(wrt\) wrt\.setSitePlayerOpen\(open\);/);
  assert.ok(sb.indexOf('startInput(diag, host)') < sb.indexOf('startWrite(diag, host'), '輸入框翻譯先啟動（才拿得到欄位小工具）');
});

test('靜態（圖片翻譯）：診斷不印網址／原文／譯文；交件／取件路徑各定義一次；一個 closed shadow root；文字只用 textContent；不包裝 history、不碰 unsafeWindow；其他模組排除宿主；startBrowser 接上', () => {
  const start = SOURCE.indexOf('// 圖片翻譯（游標移到圖上');
  const end = SOURCE.indexOf('// 寫作輔助面板（快速鍵叫出');
  assert.ok(start > 0 && end > start, '找不到圖片翻譯段（要在寫作輔助段之前、不落在其他模組的切片裡）');
  assert.ok(start > SOURCE.indexOf('// 瀏覽器段') && end < SOURCE.indexOf('function startWebpage'), '在瀏覽器段、網頁翻譯之前');
  const img = SOURCE.slice(start, end);
  const code = img.split(/\r?\n/).filter((l) => !/^\s*\/\//.test(l)).join('\n');
  const diagLines = code.split('\n').filter((l) => /\bdiag\(/.test(l));
  assert.ok(diagLines.length >= 8, String(diagLines.length));
  for (const l of diagLines) {
    assert.match(l, /diag\('img-[a-z-]+'/, l);
    const stripped = l.replace(/diag\('img-[a-z-]+'/, '').replace(/[\w.]+\.length\b/g, '');
    assert.ok(!/\b(?:url|src|currentSrc|dst|text|textContent|href|origin|json|body|settings|result)\b/.test(stripped), l);
    assert.ok(!/\bres\b/.test(stripped.replace(/!!res\b|\bres \?/g, '')), l);
    assert.ok(!/token|credential/i.test(l), l);
  }
  assert.ok(SOURCE.includes("diag('img-error', { where: 'start', message: errMsg(e) });"));
  assert.equal((SOURCE.match(/'\/translate\/image\/submit'/g) || []).length, 1);
  assert.equal((SOURCE.match(/'\/translate\/image\/poll'/g) || []).length, 1);
  assert.match(code, /createTicketTransport\(\{/);
  assert.match(code, /validResult: isObj,/);
  assert.match(code, /const headers = noProto\(\);/);
  assert.match(code, /const opts = noProto\(\);/);
  assert.ok(SOURCE.includes("const IMAGE_HOST_ID = 'yakuru-image';"));
  assert.equal((code.match(/attachShadow\(\s*\{\s*mode:\s*'closed'\s*\}\s*\)/g) || []).length, 1);
  assert.match(code, /setImportant\(h, \{ all: 'initial' \}\);/);
  assert.match(code, /'z-index': '2147483645'/);
  assert.match(code, /doc\.documentElement\.appendChild\(h\)/);
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(img));
  assert.ok(!/pushState|replaceState|unsafeWindow|pageWin/.test(code));
  assert.ok(!/\.focus\(|setAttribute\('tabindex'/.test(code), '不搶焦點、按鈕不進 Tab 順序');
  assert.match(code, /function stop\(e\) \{\s*e\.preventDefault\(\);\s*e\.stopPropagation\(\);\s*\}/);
  assert.match(code, /if \(e\.isTrusted !== true \|\|/);
  assert.equal((code.match(/\bsetTimeout\(/g) || []).length, 6);
  const attrs = [...code.matchAll(/setAttr\([^,]+, '([a-z-]+)'/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(attrs)].sort(), ['sizes', 'src', 'srcset']);
  assert.match(code, /s\.setProperty\('background-image', cssUrlOf\(c\.url\), 'important'\)/);
  assert.ok(!/setInterval\(/.test(code));
  const web = SOURCE.slice(SOURCE.indexOf('function startWebpage'), SOURCE.indexOf('function startSelection'));
  assert.match(web.slice(web.indexOf('function skipOf'), web.indexOf('function isHiddenEl')), /id === IMAGE_HOST_ID/);
  assert.match(web.slice(web.indexOf('function isOwnNode'), web.indexOf('function onMutations')), /n\.id === IMAGE_HOST_ID/);
  const sel = SOURCE.slice(SOURCE.indexOf('function startSelection'), SOURCE.indexOf(INPUT_SECTION_MARK));
  assert.match(sel.slice(sel.indexOf('function blockedReason'), sel.indexOf('function focusInEditable')), /id === IMAGE_HOST_ID/);
  assert.match(sel.slice(sel.indexOf('function skipForContext'), sel.indexOf('function hiddenEl')), /id === IMAGE_HOST_ID/);
  const sb = SOURCE.slice(SOURCE.indexOf('function startBrowser'), SOURCE.indexOf('function registerMenu'));
  assert.match(sb, /img = startImage\(diag, host\);/);
  assert.match(sb, /if \(img\) img\.setSitePlayerOpen\(open\);/);
  assert.match(SOURCE, /image: imageBlockOf\(settings\),/);
});

test('isSubtitleUrl：正例與反例', () => {
  const yes = [
    'https://cf-timedtext.aux.pv-cdn.net/a/b/1234-abcd.ttml2',
    'https://cf-timedtext.aux.pv-cdn.net/x.ttml2?sig=abc&exp=1',
    'https://example.com/x.TTML2#frag',
  ];
  const no = [
    'http://cf-timedtext.aux.pv-cdn.net/x.ttml2',
    'https://example.com/x.ttml',
    'https://example.com/x.ttml2x',
    'https://example.com/x.ttml2/more',
    'https://example.com/play?file=x.ttml2',
    'https://example.com/#x.ttml2',
    'not a url .ttml2',
    '',
    null,
    undefined,
    42,
  ];
  for (const u of yes) assert.equal(us.isSubtitleUrl(u), true, String(u));
  for (const u of no) assert.equal(us.isSubtitleUrl(u), false, String(u));
});

test('requestUrlOf／stripQuery', () => {
  assert.equal(us.requestUrlOf('https://a/b'), 'https://a/b');
  assert.equal(us.requestUrlOf(new URL('https://a/b?c')), 'https://a/b?c');
  assert.equal(us.requestUrlOf({ url: 'https://a/r' }), 'https://a/r');
  assert.equal(us.requestUrlOf(undefined), '');
  assert.equal(us.stripQuery('https://h.example/p/x.ttml2?sig=1#f'), 'https://h.example/p/x.ttml2');
});

test('shortHash：穩定、8 位十六進位、不同輸入不同結果', () => {
  const a = us.shortHash('hello');
  assert.match(a, /^[0-9a-f]{8}$/);
  assert.equal(us.shortHash('hello'), a);
  assert.equal(us.shortHash(''), '811c9dc5');
  assert.notEqual(us.shortHash('hello'), us.shortHash('hellp'));
  assert.notEqual(us.shortHash('こんにちは'), us.shortHash('こんばんは'));
});

test('字幕小函式：<p 次數、xml:lang、第一句文字、是否為 TTML', () => {
  assert.equal(us.countParagraphs(SAMPLE), 3);
  assert.equal(us.countParagraphs('<param x="1"/><pre>'), 0);
  assert.equal(us.getXmlLang(SAMPLE), 'jp');
  assert.equal(us.getXmlLang("<tt xml:lang='en-US'><p>x</p></tt>"), 'en-US');
  assert.equal(us.getXmlLang('<tt><p xml:lang="ja">x</p></tt>'), null, '只看 <tt> 本身');
  assert.equal(us.getXmlLang('no tt here'), null);
  assert.equal(us.firstCueText(SAMPLE), '（テスト）\nこんにちは & さようなら');
  assert.equal(us.firstCueText('<tt><body><p begin="1">a&lt;b&#12354;</p></body></tt>'), 'a<bあ');
  assert.equal(us.firstCueText('<tt></tt>'), '');
  assert.equal(us.looksLikeTtml(SAMPLE), true);
  assert.equal(us.looksLikeTtml('<html><body></body></html>'), false);
  assert.equal(us.looksLikeTtml('<tt:tt xmlns:tt="x">'), true);
});

test('hasCjk／getHeader／errorCodeOf／sortedKeys', () => {
  assert.equal(us.hasCjk('你好'), true);
  assert.equal(us.hasCjk('ひらがな'), true);
  assert.equal(us.hasCjk('한국어'), true);
  assert.equal(us.hasCjk('hello'), false);
  assert.equal(us.hasCjk(''), false);
  const raw = 'content-type: application/json\r\nX-Cache: HIT\r\n';
  assert.equal(us.getHeader(raw, 'x-cache'), 'HIT');
  assert.equal(us.getHeader(raw, 'X-Missing'), null);
  assert.equal(us.getHeader(undefined, 'x'), null);
  assert.equal(us.errorCodeOf({ error: { code: 'QUEUE_FULL', message: 'm' } }), 'QUEUE_FULL');
  assert.equal(us.errorCodeOf({}), null);
  assert.deepEqual(us.sortedKeys({ b: 1, a: 2 }), ['a', 'b']);
  assert.equal(us.sortedKeys(null), null);
  assert.equal(us.sortedKeys([1]), null);
});

test('isAllowedServerOrigin／isSettingsPage', () => {
  assert.equal(us.isAllowedServerOrigin('http://127.0.0.1:8787'), true);
  for (const o of ['https://127.0.0.1:8787', 'http://localhost:8787', 'http://127.0.0.1:8787/', 'http://127.0.0.1.evil.com:1', '', null]) {
    assert.equal(us.isAllowedServerOrigin(o), false, String(o));
  }
  assert.equal(us.isSettingsPage('http://127.0.0.1:8787/settings'), true);
  assert.equal(us.isSettingsPage('http://127.0.0.1:9000/settings?x=1#y'), true);
  for (const h of ['http://127.0.0.1:8787/settingsx', 'http://127.0.0.1:8787/settings/', 'http://localhost:8787/settings', 'https://127.0.0.1:8787/settings']) {
    assert.equal(us.isSettingsPage(h), false, h);
  }
});

function streamResponse(chunks, { headers = {}, onCancel } = {}) {
  let i = 0;
  const body = new ReadableStream({
    pull(ctrl) {
      if (i < chunks.length) ctrl.enqueue(chunks[i++]);
      else ctrl.close();
    },
    cancel() { if (onCancel) onCancel(); },
  });
  return new Response(body, { headers });
}

test('readBodyBounded：正常讀完、宣告過大不讀、串流超過上限就 cancel、原回應仍可讀', async () => {
  const enc = new TextEncoder();
  const res = new Response(SAMPLE, { headers: { 'Content-Type': 'application/ttml+xml' } });
  const r = await us.readBodyBounded(res, us.MAX_SUBTITLE_BYTES);
  assert.equal(r.ok, true);
  assert.equal(r.text, SAMPLE);
  assert.equal(r.bytes, enc.encode(SAMPLE).length);
  assert.equal(await res.text(), SAMPLE, '原回應的內容不受影響');

  const big = new Response('x', { headers: { 'Content-Length': String(us.MAX_SUBTITLE_BYTES + 1) } });
  const rb = await us.readBodyBounded(big, us.MAX_SUBTITLE_BYTES);
  assert.deepEqual(rb, { ok: false, reason: 'too-large-declared', bytes: us.MAX_SUBTITLE_BYTES + 1 });

  const chunk = new Uint8Array(400).fill(120);
  const sr = streamResponse(Array.from({ length: 10 }, () => chunk));
  const rs = await us.readBodyBounded(sr, 1000);
  assert.equal(rs.ok, false);
  assert.equal(rs.reason, 'too-large');
  assert.equal(rs.bytes, 1200, '第 3 塊就超過上限，不再往下讀');
  assert.equal((await sr.arrayBuffer()).byteLength, 4000, '播放器那份不受影響');

  const bytes = enc.encode('あいう');
  const split = streamResponse([bytes.slice(0, 2), bytes.slice(2, 5), bytes.slice(5)]);
  const rm = await us.readBodyBounded(split, 100);
  assert.equal(rm.ok, true);
  assert.equal(rm.text, 'あいう');

  const used = new Response('abc');
  await used.text();
  const ru = await us.readBodyBounded(used, 100);
  assert.equal(ru.ok, false);
  assert.equal(ru.reason, 'read-error');
});

test('createFetchWrapper：保留 this 與參數、回傳同一個 Promise、觀察者出錯不影響、拒絕原樣傳出', async () => {
  const seen = [];
  const resp = new Response('ok');
  const p = Promise.resolve(resp);
  function fakeFetch(...args) { seen.push({ self: this, args }); return p; }
  const inspected = [];
  const w = us.createFetchWrapper(fakeFetch, (res, input) => { inspected.push([res, input]); throw new Error('觀察者壞了'); });
  assert.equal(w.name, 'fetch');
  assert.equal(w.length, 1);
  assert.equal(w.prototype, undefined);

  const self = { tag: 'page-window' };
  const init = { method: 'GET' };
  const out = w.call(self, 'https://a/x.ttml2', init);
  assert.equal(out, p, '回傳原本的 Promise');
  assert.equal(await out, resp);
  assert.equal(seen[0].self, self);
  assert.deepEqual(seen[0].args, ['https://a/x.ttml2', init]);
  await new Promise((r) => setImmediate(r));
  assert.equal(inspected.length, 1);
  assert.equal(inspected[0][1], 'https://a/x.ttml2');

  const unhandled = [];
  const onUnhandled = (e) => unhandled.push(e);
  process.on('unhandledRejection', onUnhandled);
  try {
    const err = new TypeError('Failed to fetch');
    const rejecting = us.createFetchWrapper(() => Promise.reject(err), () => { throw new Error('不該被呼叫'); });
    await assert.rejects(rejecting('https://a/b'), (e) => e === err);
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(unhandled, []);
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }

  const sync = us.createFetchWrapper(() => { throw new TypeError('Illegal invocation'); }, () => {});
  assert.throws(() => sync('x'), /Illegal invocation/);

  const odd = us.createFetchWrapper(() => 42, () => {});
  assert.equal(odd('x'), 42);

  let seq = 1;
  const tags = [];
  let resolveLate;
  const late = us.createFetchWrapper(() => new Promise((r) => { resolveLate = r; }), (res, input, tag) => tags.push(tag), () => seq);
  assert.equal(late.length, 1);
  const pl = late('https://a/x.ttml2');
  seq = 2;
  resolveLate(new Response('x'));
  await pl;
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(tags, [1]);
  const boom = us.createFetchWrapper(() => Promise.resolve(resp), () => {}, () => { throw new Error('x'); });
  assert.equal(await boom('y'), resp);
});


const crypto = require('node:crypto');
const nodeHmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest('hex');
const hexOf = (u8) => Buffer.from(u8).toString('hex');

test('靜態（載入器）：用到的每個 GM_* 與 unsafeWindow 都在 new Function 的參數名單裡，且照同樣順序傳入', () => {
  const m = SOURCE.match(/const LOADER_PARAMS = \[([^\]]*)\];/);
  assert.ok(m, '找不到 LOADER_PARAMS');
  const params = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
  assert.equal(params[params.length - 1], '__IMT_LOADER__');
  const code = SOURCE.split(/\r?\n/).filter((l) => !/^\s*\/\//.test(l)).join('\n');
  const used = new Set(code.match(/\b(?:GM_\w+|unsafeWindow)\b/g));
  assert.ok(used.has('GM_info') && used.has('unsafeWindow') && used.has('GM_xmlhttpRequest'));
  for (const id of used) assert.ok(params.includes(id), `${id} 沒有傳給覆蓋版`);
  const body = SOURCE.match(/function loaderArgs\(host\) \{([\s\S]*?)\n\}/);
  assert.ok(body, '找不到 loaderArgs');
  const order = [...body[1].matchAll(/typeof (\w+) !== 'undefined' \? \1 : undefined/g)].map((x) => x[1]);
  assert.deepEqual(order, params.slice(0, -1));
  assert.match(body[1], /\bhost,?\s*\]/, '最後傳入 host（即 __IMT_LOADER__）');
  assert.ok(loaderSection().includes('fn.apply(undefined, loaderArgs(ohost))'), '呼叫時用 loaderArgs 傳入');
});

test('靜態（載入器）：檔尾分流三路、覆蓋版不再跑 bootLoader；診斷不印通行碼、簽章、程式內容、例外訊息', () => {
  const tail = SOURCE.slice(SOURCE.indexOf('// 分流'));
  assert.match(tail, /typeof module === 'object' && module\.exports/);
  assert.match(tail, /typeof __IMT_LOADER__ !== 'undefined'/, '外層沒有這個變數，不可直接引用');
  assert.match(tail, /__IMT_LOADER__\.isOverride === true\) \{\s*\n\s*startBrowser\(__IMT_LOADER__\);/);
  assert.match(tail, /bootLoader\(\)/);
  assert.equal((SOURCE.match(/(?<!function )\bbootLoader\(\)/g) || []).length, 1, 'bootLoader 只在分流的一處被呼叫');
  const loader = loaderSection();
  const diagLines = loader.split(/\r?\n/).filter((l) => /\bdiag\(/.test(l) && !/^\s*\/\//.test(l));
  assert.ok(diagLines.length >= 5);
  for (const l of diagLines) {
    assert.ok(!/token|credential|signature|\bcode\b|errMsg|message/i.test(l), l);
  }
  assert.ok(!/console\./.test(loader));
});

test('sha256Bytes：與 node:crypto 一致（含填充邊界 55／56／63／64／65／119／120 位元組）', () => {
  for (const n of [0, 1, 3, 55, 56, 57, 63, 64, 65, 119, 120, 121, 1000, 70000]) {
    const data = crypto.randomBytes(n);
    assert.equal(hexOf(us.sha256Bytes(new Uint8Array(data))), crypto.createHash('sha256').update(data).digest('hex'), `長度 ${n}`);
  }
  assert.equal(hexOf(us.sha256Bytes(new TextEncoder().encode('abc'))), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test('hmacSha256：RFC 4231 測試向量（第 1–4、6、7 組）', () => {
  const enc = (s) => new TextEncoder().encode(s);
  const fill = (n, b) => new Uint8Array(n).fill(b);
  const seq = (from, to) => Uint8Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const cases = [
    [fill(20, 0x0b), enc('Hi There'), 'b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7'],
    [enc('Jefe'), enc('what do ya want for nothing?'), '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843'],
    [fill(20, 0xaa), fill(50, 0xdd), '773ea91e36800e46854db8ebd09181a72959098b3ef8c122d9635514ced565fe'],
    [seq(1, 25), fill(50, 0xcd), '82558a389a443c0ea4cc819899f2083a85f0faa3e578f8077a2e3ff46729665b'],
    [fill(131, 0xaa), enc('Test Using Larger Than Block-Size Key - Hash Key First'), '60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54'],
    [fill(131, 0xaa), enc('This is a test using a larger than block-size key and a larger than block-size data. The key needs to be hashed before being used by the HMAC algorithm.'),
      '9b09ffa71b942fcb27635fbcd5b0e944bfdc63644f0713938a7f51535c3a35e2'],
  ];
  for (const [key, data, want] of cases) {
    assert.equal(hexOf(us.hmacSha256Bytes(key, data)), want);
    assert.equal(nodeHmac(Buffer.from(key), Buffer.from(data)), want, '向量本身與 node:crypto 一致');
  }
});

test('hmacSha256Hex：字串版與 node:crypto 一致（空字串、中日文、超過 64 位元組的金鑰、整份 translate.user.js）', () => {
  const tok = 'a1'.repeat(32);
  const longKey = '金鑰'.repeat(40);
  for (const [k, d] of [[tok, ''], ['', 'x'], [tok, '字幕テスト、こんにちは'], [longKey, 'data'], ['k'.repeat(64), 'd'], ['k'.repeat(65), 'd'], [tok, SOURCE]]) {
    const got = us.hmacSha256Hex(k, d);
    assert.match(got, /^[0-9a-f]{64}$/);
    assert.equal(got, nodeHmac(Buffer.from(k, 'utf8'), Buffer.from(d, 'utf8')), `金鑰長 ${k.length}、資料長 ${d.length}`);
  }
});

test('equalHex：只有長度相同且每個字元相同才是 true', () => {
  const a = 'ab'.repeat(32);
  assert.equal(us.equalHex(a, 'ab'.repeat(32)), true);
  assert.equal(us.equalHex(a, 'ab'.repeat(31) + 'ac'), false);
  assert.equal(us.equalHex(a, a.slice(1)), false);
  for (const x of [null, undefined, 1, {}]) assert.equal(us.equalHex(a, x), false);
});

test('parseSemver／compareVersions：嚴格 x.y.z、總長 ≤ 20、超大數字也比得對', () => {
  assert.deepEqual(us.parseSemver('0.4.0'), ['0', '4', '0']);
  for (const v of ['1.2', '1.2.3.4', '1.2.3-beta', 'v1.2.3', ' 1.2.3', '1.2.3 ', '', null, 123, '1..2', `1.2.${'9'.repeat(17)}`]) {
    assert.equal(us.parseSemver(v), null, String(v));
  }
  assert.ok(us.parseSemver(`1.2.${'9'.repeat(16)}`), '剛好 20 字元可以');
  assert.equal(us.compareVersions('0.4.1', '0.4.0'), 1);
  assert.equal(us.compareVersions('0.4.0', '0.4.0'), 0);
  assert.equal(us.compareVersions('0.4.0', '0.10.0'), -1);
  assert.equal(us.compareVersions('1.0.0', '0.99.99'), 1);
  assert.equal(us.compareVersions('0.4.01', '0.4.1'), 0, '前導零不影響大小');
  assert.equal(us.compareVersions('1.1.9999999999999999', '1.1.9999999999999998'), 1, '超過安全整數也比得對');
  assert.equal(us.compareVersions('x', '0.4.0'), null);
  assert.equal(us.compareVersions('0.4.0', undefined), null);
});

const TOK = 'c3'.repeat(32);
const ORIGIN = 'http://127.0.0.1:8787';
const codeOf = (version, extra = '') => `// ==UserScript==\n// @name Yakuru\n// @version      ${version}\n// ==/UserScript==\n'use strict';\n${extra}`;
function makeRecord({ version = '0.4.1', code, token = TOK, origin = ORIGIN, schema = 1, signature } = {}) {
  const c = code === undefined ? codeOf(version) : code;
  return JSON.stringify({ schema, version, code: c, signature: signature || nodeHmac(Buffer.from(token), Buffer.from(c, 'utf8')), origin, savedAt: 1 });
}
const OPTS = { builtinVersion: '0.4.0', token: TOK, origin: ORIGIN, maxBytes: 2 * 1024 * 1024 };

test('validateOverrideRecord：合法 → ok；只有「沒配對（沒有通行碼或伺服器）」保留紀錄，其餘一律清除', () => {
  const ok = us.validateOverrideRecord(makeRecord({ code: codeOf('0.4.1', "const s = '日本語';") }), OPTS);
  assert.equal(ok.ok, true);
  assert.equal(ok.version, '0.4.1');
  assert.match(ok.signature, /^[0-9a-f]{64}$/);
  assert.ok(ok.code.includes('日本語'));

  const bad = (raw, opts, reason, keep = false) => {
    const r = us.validateOverrideRecord(raw, { ...OPTS, ...opts });
    assert.equal(r.ok, false, reason);
    assert.equal(r.reason, reason);
    assert.equal(r.keep, keep, reason);
  };
  bad('{not json', {}, 'bad-json');
  bad('[]', {}, 'bad-schema');
  bad(makeRecord({ schema: 2 }), {}, 'bad-schema');
  bad(makeRecord({ version: '0.4' }), {}, 'bad-version');
  bad(makeRecord({ version: '0.4.0' }), {}, 'not-newer');
  bad(makeRecord({ version: '0.2.9' }), {}, 'not-newer');
  bad(makeRecord({ code: '' }), {}, 'bad-code');
  bad(makeRecord({ code: codeOf('0.4.1', 'x'.repeat(100)) }), { maxBytes: 100 }, 'too-large');
  bad(makeRecord({ version: '0.4.1', code: codeOf('0.4.2') }), {}, 'header-mismatch');
  bad(makeRecord({ version: '0.4.1', code: "'use strict';" }), {}, 'header-mismatch');
  bad(makeRecord(), { token: '' }, 'not-paired', true);
  bad(makeRecord(), { origin: '' }, 'not-paired', true);
  bad(makeRecord({ origin: 'http://127.0.0.1:9999' }), {}, 'origin-mismatch');
  bad(makeRecord({ token: 'd4'.repeat(32) }), {}, 'bad-signature');
  bad(makeRecord({ signature: 'F'.repeat(64) }), {}, 'bad-signature');
  const rec = JSON.parse(makeRecord());
  rec.code += '\n// 改過';
  bad(JSON.stringify(rec), {}, 'bad-signature');
});

test('validateUpdateResponse：形狀、版本（大於內建版與儲存裡的覆蓋版）、大小、標頭、隔離簽章、HMAC', () => {
  const resp = (version = '0.4.2', { code, token = TOK, signature } = {}) => {
    const c = code === undefined ? codeOf(version) : code;
    return { version, code: c, signature: signature || nodeHmac(Buffer.from(token), Buffer.from(c, 'utf8')) };
  };
  const o = { builtinVersion: '0.4.0', storedOverrideVersion: '0.4.1', token: TOK, badSignatures: [], maxBytes: 2 * 1024 * 1024 };
  const ok = us.validateUpdateResponse(resp(), o);
  assert.equal(ok.ok, true);
  assert.equal(ok.version, '0.4.2');
  assert.equal(us.validateUpdateResponse(resp('0.4.1'), { ...o, storedOverrideVersion: '' }).ok, true, '儲存裡沒有覆蓋版：大於內建版即可');

  const bad = (json, opts, reason) => {
    const r = us.validateUpdateResponse(json, { ...o, ...opts });
    assert.equal(r.ok, false, reason);
    assert.equal(r.reason, reason);
  };
  for (const j of [null, [], 'x', {}, { ...resp(), version: 1 }, { ...resp(), code: null }, { ...resp(), signature: 'A'.repeat(64) }, { ...resp(), signature: 'ab' }]) {
    bad(j, {}, 'bad-shape');
  }
  bad(resp('0.4'), {}, 'bad-version');
  bad(resp('0.4.0'), {}, 'not-newer');
  bad(resp('0.4.1'), {}, 'not-newer-than-stored');
  bad(resp('0.4.2'), { storedOverrideVersion: '0.5.0' }, 'not-newer-than-stored');
  bad(resp('0.4.2', { code: '' }), {}, 'bad-code');
  bad(resp('0.4.2', { code: codeOf('0.4.2', 'y'.repeat(200)) }), { maxBytes: 150 }, 'too-large');
  bad(resp('0.4.2', { code: codeOf('0.4.3') }), {}, 'header-mismatch');
  bad(resp(), { token: '' }, 'not-paired');
  const r = resp();
  bad(r, { badSignatures: ['e'.repeat(64), r.signature] }, 'quarantined');
  assert.equal(us.validateUpdateResponse(r, { ...o, badSignatures: ['e'.repeat(64)] }).ok, true, '隔離清單裡是別的簽章');
  bad(resp('0.4.2', { token: 'd4'.repeat(32) }), {}, 'bad-signature');
});

test('decideBoot：設定頁、停用、沒有、合法、保留、清除、被隔離', () => {
  const base = { isSettings: false, disabled: false, record: '', bad: '', token: TOK, origin: ORIGIN, builtinVersion: '0.4.0', maxBytes: 2 * 1024 * 1024 };
  const good = makeRecord();
  const d = (patch) => us.decideBoot({ ...base, ...patch });

  assert.deepEqual(d({ isSettings: true, record: good }), { run: 'builtin', reason: 'settings-page', clearOverride: false });
  assert.deepEqual(d({ isSettings: true, record: good, disabled: true }), { run: 'builtin', reason: 'settings-page', clearOverride: false }, '設定頁不動已存的覆蓋版');
  assert.deepEqual(d({ disabled: true, record: good }), { run: 'builtin', reason: 'disabled', clearOverride: true });
  assert.deepEqual(d({ disabled: true }), { run: 'builtin', reason: 'disabled', clearOverride: false });
  for (const record of ['', undefined, null, 0]) assert.deepEqual(d({ record }), { run: 'builtin', reason: 'none', clearOverride: false });

  const run = d({ record: good });
  assert.equal(run.run, 'override');
  assert.equal(run.reason, 'valid');
  assert.equal(run.clearOverride, false);
  assert.equal(run.rec.version, '0.4.1');
  assert.equal(run.rec.code, JSON.parse(good).code);

  assert.deepEqual(d({ record: good, token: '' }), { run: 'builtin', reason: 'not-paired', clearOverride: false });
  assert.deepEqual(d({ record: '{oops' }), { run: 'builtin', reason: 'bad-json', clearOverride: true });
  assert.deepEqual(d({ record: good, builtinVersion: '0.4.1' }), { run: 'builtin', reason: 'not-newer', clearOverride: true }, '內建版被更新到同版');
  const sig = JSON.parse(good).signature;
  assert.deepEqual(d({ record: good, bad: JSON.stringify({ signature: sig, version: '0.4.1', reason: 'boot-threw', at: 1 }) }),
    { run: 'builtin', reason: 'quarantined', clearOverride: true });
  assert.equal(d({ record: good, bad: JSON.stringify({ signature: 'e'.repeat(64) }) }).run, 'override', '隔離的是別的簽章');
  assert.equal(d({ record: good, bad: '{broken' }).run, 'override', 'loader.bad 壞掉當作沒有');
  const list = (...sigs) => JSON.stringify(sigs.map((signature, i) => ({ signature, version: '0.4.1', reason: 'boot-threw', at: i })));
  assert.deepEqual(d({ record: good, bad: list('e'.repeat(64), sig, 'f'.repeat(64)) }), { run: 'builtin', reason: 'quarantined', clearOverride: true });
  assert.equal(d({ record: good, bad: list('e'.repeat(64), 'f'.repeat(64)) }).run, 'override', '清單裡都是別的簽章');
});

test('parseBadList／addBadEntry：最多 8 筆、新的在前、同一個簽章不重複；舊格式單一物件當一筆；壞資料當空清單', () => {
  const sig = (i) => i.toString(16).padStart(64, '0');
  const entry = (i) => ({ signature: sig(i), version: '0.4.1', reason: 'boot-threw', at: i });
  for (const raw of ['', undefined, null, 0, '{broken', '"x"', '123', 'null', '{}', JSON.stringify({ signature: 5 }), JSON.stringify({ signature: 'XYZ' })]) {
    assert.deepEqual(us.parseBadList(raw), [], String(raw));
  }
  assert.deepEqual(us.parseBadList(JSON.stringify(entry(1))), [entry(1)]);
  assert.deepEqual(us.parseBadList(JSON.stringify([entry(1), null, 'x', { signature: 'bad' }, entry(2)])), [entry(1), entry(2)]);
  const ten = Array.from({ length: 10 }, (_, i) => entry(i));
  assert.deepEqual(us.parseBadList(JSON.stringify(ten)), ten.slice(0, 8));

  assert.deepEqual(us.addBadEntry('', entry(1)), [entry(1)]);
  assert.deepEqual(us.addBadEntry(JSON.stringify(entry(1)), entry(2)), [entry(2), entry(1)], '舊格式的那一筆保留');
  let raw = '';
  for (let i = 1; i <= 8; i += 1) raw = JSON.stringify(us.addBadEntry(raw, entry(i)));
  assert.deepEqual(JSON.parse(raw).map((e) => e.at), [8, 7, 6, 5, 4, 3, 2, 1]);
  const nine = us.addBadEntry(raw, entry(9));
  assert.deepEqual(nine.map((e) => e.at), [9, 8, 7, 6, 5, 4, 3, 2], '最舊的 1 被擠掉');
  const again = us.addBadEntry(raw, { ...entry(3), reason: 'runtime-crash', at: 99 });
  assert.equal(again.length, 8);
  assert.deepEqual(again.map((e) => e.signature), [sig(3), sig(8), sig(7), sig(6), sig(5), sig(4), sig(2), sig(1)]);
  assert.equal(again[0].reason, 'runtime-crash');
  assert.deepEqual(us.addBadEntry('{broken', entry(1)), [entry(1)]);
});

test('靜態（網站小視窗）：搬進小視窗的邏輯只有共用的 createDialogHome 一份，反白用它、不再自帶', () => {
  const at = SOURCE.indexOf('function createDialogHome(');
  const start = SOURCE.indexOf('function startSelection');
  assert.ok(at > 0 && at < start, 'createDialogHome 在 startSelection 之前');
  const sel = SOURCE.slice(start, SOURCE.indexOf(INPUT_SECTION_MARK));
  assert.match(sel, /createDialogHome\(\{[^}]*name: 'sel'/);
  assert.equal((SOURCE.match(/\.showPopover\(\)/g) || []).length, 2, '共用一處、額度提示一處');
  assert.ok(!/function (?:dialogHomeOf|homeHost|homeReset)\b/.test(sel));
});
