'use strict';
// 瀏覽器腳本（關卡版）：靜態檢查＋純邏輯段的行為。TTML 樣本是自己寫的仿真內容，不是真字幕。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SCRIPT = path.join(__dirname, '..', 'userscript', 'translate.user.js');
const SOURCE = fs.readFileSync(SCRIPT, 'utf8');

// require 時若跑了瀏覽器段，會呼叫到這些全域；用間諜確認沒有被呼叫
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

test('require 腳本不會執行瀏覽器段，只匯出純邏輯', () => {
  assert.deepEqual(calls, []);
  assert.equal(typeof us, 'object');
  for (const fn of ['isSubtitleUrl', 'shortHash', 'countParagraphs', 'getXmlLang', 'firstCueText', 'readBodyBounded', 'createFetchWrapper']) {
    assert.equal(typeof us[fn], 'function', fn);
  }
  assert.equal(us.startBrowser, undefined);
});

test('第二階段純邏輯：匯出名稱齊全（瀏覽器段照這些名稱接），且純邏輯段不碰 window／document／GM／fetch／計時器', () => {
  const fns = ['normalizeLang', 'shouldSkipTranslation', 'parseTtml', 'chunkCues', 'chunkIndexAt', 'planOrder', 'buildCueIndex',
    'activeCues', 'renderKey', 'trackKey', 'pickTitle', 'classifyError', 'backoffDelay', 'createScheduler', 'nativeCaptionsNext',
    'nativeMissingStep', 'createLifecycle', 't', 'pickUiLang', 'extractSpeakers', 'validGlossaryEntries', 'glossaryHash'];
  for (const fn of fns) assert.equal(typeof us[fn], 'function', fn);
  for (const k of ['CHUNK_MAX_CUES', 'CHUNK_MAX_CHARS', 'CUE_MAX_CHARS', 'CONTEXT_MAX_CUES', 'CONTEXT_MAX_CHARS', 'NATIVE_OFF_AFTER_MS',
    'SPEAKER_MAX_CHARS', 'SPEAKERS_MAX_ITEMS', 'GLOSSARY_MAX_ENTRIES', 'GLOSSARY_SOURCE_MAX_CHARS', 'GLOSSARY_TARGET_MAX_CHARS', 'GLOSSARY_TIMEOUT_MS']) {
    assert.equal(typeof us[k], 'number', k);
  }
  assert.equal(typeof us.MESSAGES, 'object');
  // 純邏輯段＝「純邏輯段」標題到「瀏覽器段」標題之間；去掉註解後檢查
  const start = SOURCE.indexOf('// 純邏輯段');
  const end = SOURCE.indexOf('// 瀏覽器段');
  assert.ok(start > 0 && end > start);
  const pureCode = SOURCE.slice(start, end).split(/\r?\n/).filter((l) => !/^\s*\/\//.test(l)).join('\n');
  for (const re of [/\bwindow\b/, /\bdocument\b/, /\bGM_\w+/, /\bunsafeWindow\b/, /\bsetTimeout\b/, /\bsetInterval\b/,
    /\brequestAnimationFrame\b/, /\bconsole\./, /\blocation\b/, /\bnavigator\b/]) {
    assert.ok(!re.test(pureCode), `純邏輯段出現 ${re}`);
  }
  // fetch 只能出現在 createFetchWrapper（包裝函式本身）
  const fetchUses = pureCode.split('\n').filter((l) => /\bfetch\b/.test(l));
  assert.ok(fetchUses.every((l) => /fetch\(input\)|origFetch|holder\.fetch|fetch 的第一個參數/.test(l)), fetchUses.join('\n'));
});

test('標頭：版本、@connect、@grant、@match／@include、@run-at 與計畫 4.1 一致', () => {
  const h = us.parseUserscriptHeader(SOURCE);
  assert.deepEqual(h.version, ['0.3.4']);
  assert.equal(us.VERSION, h.version[0], '純邏輯段的 VERSION 要和標頭一致');
  assert.deepEqual(h.name, ['imt-lite']);
  assert.deepEqual(h.namespace, ['imt-lite']);
  assert.deepEqual(h.connect, ['127.0.0.1']);
  assert.deepEqual(h.grant, ['GM_xmlhttpRequest', 'GM_getValue', 'GM_setValue', 'GM_registerMenuCommand', 'unsafeWindow']);
  assert.deepEqual(h.match, ['https://www.primevideo.com/*', 'https://*.amazon.co.jp/*video*', 'https://*.amazon.com/*video*']);
  assert.deepEqual(h.include, ['/^http:\\/\\/127\\.0\\.0\\.1:\\d+\\/settings/']);
  assert.deepEqual(h['run-at'], ['document-start']);
  assert.deepEqual(h.downloadURL, ['http://127.0.0.1:8787/userscript/translate.user.js']);
  assert.deepEqual(h.updateURL, ['http://127.0.0.1:8787/userscript/translate.user.js']);
  // 沒有計畫以外的標頭
  assert.deepEqual(Object.keys(h).sort(), ['connect', 'downloadURL', 'grant', 'include', 'match', 'name', 'namespace', 'run-at', 'updateURL', 'version'].sort());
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
  // 印診斷的行不可出現通行碼相關的變數（只允許布林旗標 hasCredential）
  for (const l of SOURCE.split(/\r?\n/)) {
    if (/console\.|diag\(/.test(l)) assert.ok(!/token|credential/i.test(l.replace(/hasCredential/g, '')), l);
  }
  // unsafeWindow 上只動 fetch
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
  // unsafeWindow／pageWin 上只換 fetch，不掛任何東西、不用 Object.defineProperty／Object.assign 動它
  assert.deepEqual(code.match(/pageWin\.\w+\s*=(?!=)/g) || [], ['pageWin.fetch =']);
  assert.ok(!/pageWin\[/.test(code));
  assert.ok(!/(?:defineProperty|defineProperties|assign)\(\s*(?:pageWin|unsafeWindow)/.test(code));
  assert.ok(!/\bexportFunction\b|\bcloneInto\b/.test(code));
  // 不聽頁面的訊息或自訂事件
  assert.ok(!/postMessage/.test(SOURCE));
  assert.ok(!/addEventListener\(\s*['"]message['"]/.test(SOURCE));
  assert.ok(!/new\s+CustomEvent|dispatchEvent\(/.test(code));
  // 沒有動態執行
  assert.ok(!/\beval\s*\(/.test(SOURCE));
  const dyn = SOURCE.split(/\r?\n/).filter((l) => /new\s+Function\b/.test(l) && !/^\s*\/\//.test(l));
  assert.equal(dyn.length, 1, dyn.join('\n'));
  assert.ok(dyn[0].includes("new Function('return 1')()"), '只允許探針的固定字串');
  assert.ok(!/setTimeout\(\s*['"`]/.test(SOURCE));
  // shadow root 一律 open（主對話要用 JS 讀它驗證）
  const shadows = code.match(/attachShadow\(\s*\{[^}]*\}\s*\)/g) || [];
  assert.ok(shadows.length >= 1);
  for (const s of shadows) assert.match(s, /mode:\s*'open'/);
  // 隱藏原生字幕與原版擴充功能字幕框的選擇器
  assert.ok(SOURCE.includes('#dv-web-player p:has(.atvwebplayersdk-captions-text){display:none !important}'));
  assert.ok(SOURCE.includes('#immersive-translate-caption-window{display:none !important}'));
  // 外殼先 all:initial 再設其他行內樣式（都帶 important）
  assert.ok(/setImportant\(h, \{ all: 'initial' \}\);\s*\n\s*setImportant\(h, \{/.test(SOURCE));
  // 關卡版的四項檢查（含每集多送一次的 1 句翻譯）已移除
  for (const gone of ['runChecks', 'check-translate', 'checks-done', 'captions-fallback-classes', 'firstCueText(']) {
    assert.ok(!code.includes(gone), gone);
  }
  // 版本字串只在標頭與 VERSION 常數
  assert.equal((SOURCE.match(/0\.3\.4/g) || []).length, 2);
  assert.equal((SOURCE.match(/0\.3\.[123]/g) || []).length, 0, '舊版本字串不殘留');
});

test('靜態（人名對照表）：常數值、對照表請求只在一處、診斷只記說話者數量與對照表雜湊', () => {
  assert.equal(us.GLOSSARY_TIMEOUT_MS, 30000);
  assert.equal(us.GLOSSARY_MAX_ENTRIES, 80);
  assert.equal(us.GLOSSARY_SOURCE_MAX_CHARS, 60);
  assert.equal(us.GLOSSARY_TARGET_MAX_CHARS, 80);
  assert.equal((SOURCE.match(/'\/translate\/glossary'/g) || []).length, 1, '只有一個地方送對照表請求');
  const diagLines = SOURCE.split(/\r?\n/).filter((l) => /\bdiag\(/.test(l) && !/^\s*\/\//.test(l));
  for (const l of diagLines) {
    // 說話者只能記數量；對照表內容只能記雜湊
    const sp = l.replace(/\bspeakers:/g, '');
    assert.ok(!/\bspeakers\b(?!\.length)/.test(sp), l);
    assert.ok(!/\b(?:S|sess)\.glossary\b(?!State)/.test(l), l);
    // entries（對照表內容）只能用來判斷有沒有、算筆數、算雜湊
    const en = l.replace(/!!entries\b|\bentries \?|\bentries\.length\b|glossaryHash\(entries\)/g, '');
    assert.ok(!/\bentries\b/.test(en), l);
  }
  const g = diagLines.filter((l) => /diag\('glossary'/.test(l));
  assert.equal(g.length, 1);
  for (const k of ['ok', 'ms', 'count', 'xCache', 'status', 'hash']) assert.match(g[0], new RegExp(`\\b${k}\\b`), k);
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
  // 第一個 <p> 去掉標籤後是空的 → 取下一個有文字的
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

  // 串流超過上限：副本讀到上限就停（不是整份讀完才檢查）；原回應仍完整可讀
  const chunk = new Uint8Array(400).fill(120);
  const sr = streamResponse(Array.from({ length: 10 }, () => chunk));
  const rs = await us.readBodyBounded(sr, 1000);
  assert.equal(rs.ok, false);
  assert.equal(rs.reason, 'too-large');
  assert.equal(rs.bytes, 1200, '第 3 塊就超過上限，不再往下讀');
  assert.equal((await sr.arrayBuffer()).byteLength, 4000, '播放器那份不受影響');

  // 多位元組字元跨塊也能正確解碼（讀完才解）
  const bytes = enc.encode('あいう');
  const split = streamResponse([bytes.slice(0, 2), bytes.slice(2, 5), bytes.slice(5)]);
  const rm = await us.readBodyBounded(split, 100);
  assert.equal(rm.ok, true);
  assert.equal(rm.text, 'あいう');

  // 已被讀過的回應：clone 失敗 → 回 read-error，不拋例外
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

  // 原請求失敗：同一個拒絕原樣傳給呼叫端，觀察者不被呼叫、也不多出未處理的拒絕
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

  // 原 fetch 同步拋例外：原樣拋出（與原生行為一致）
  const sync = us.createFetchWrapper(() => { throw new TypeError('Illegal invocation'); }, () => {});
  assert.throws(() => sync('x'), /Illegal invocation/);

  // 回傳不是 Promise 也不出錯
  const odd = us.createFetchWrapper(() => 42, () => {});
  assert.equal(odd('x'), 42);

  // onCall：被呼叫的當下同步取值，原樣交給 inspect 的第三個參數（回應晚到時取的仍是當下的值）；onCall 出錯不影響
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

