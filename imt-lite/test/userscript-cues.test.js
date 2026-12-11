'use strict';
// 瀏覽器腳本純邏輯：找句子、畫面鍵、字幕軌識別、作品名、略過判斷、原生字幕開關推斷、生命週期、提示文字。
const test = require('node:test');
const assert = require('node:assert/strict');

const us = require('../userscript/translate.user.js');

const cue = (id, begin, end) => ({ id, begin, end, text: id, vertical: false });
const ids = (list) => list.map((c) => c.id);

// ---------------------------------------------------------------------------
// activeCues
// ---------------------------------------------------------------------------

test('activeCues：剛好等於 begin 算、等於 end 不算；兩句之間沒有句子；第一句之前；空索引', () => {
  const idx = us.buildCueIndex([cue('a', 1000, 2000), cue('b', 3000, 4000)]);
  assert.deepEqual(ids(us.activeCues(idx, 1000)), ['a']);
  assert.deepEqual(ids(us.activeCues(idx, 1999)), ['a']);
  assert.deepEqual(ids(us.activeCues(idx, 2000)), []);
  assert.deepEqual(ids(us.activeCues(idx, 2500)), []);
  assert.deepEqual(ids(us.activeCues(idx, 3000)), ['b']);
  assert.deepEqual(ids(us.activeCues(idx, 999)), []);
  assert.deepEqual(ids(us.activeCues(idx, -5000)), []);
  assert.deepEqual(ids(us.activeCues(idx, 99999)), []);
  assert.deepEqual(us.activeCues(us.buildCueIndex([]), 0), []);
  assert.deepEqual(us.activeCues(us.buildCueIndex(undefined), 0), []);
  assert.deepEqual(us.activeCues(null, 0), []);
  assert.deepEqual(us.activeCues(idx, NaN), []);
});

test('activeCues：重疊兩句都回傳，依輸入順序', () => {
  const idx = us.buildCueIndex([cue('a', 1000, 5000), cue('b', 2000, 3000), cue('c', 6000, 7000)]);
  assert.deepEqual(ids(us.activeCues(idx, 2500)), ['a', 'b']);
  assert.deepEqual(ids(us.activeCues(idx, 3500)), ['a']);
  // 輸入沒依 begin 排：仍依輸入順序回傳
  const rev = us.buildCueIndex([cue('late', 2000, 3000), cue('early', 1000, 5000)]);
  assert.deepEqual(ids(us.activeCues(rev, 2500)), ['late', 'early']);
});

test('activeCues：一句很長、跨過 12 句短句時仍被找到（不是固定往前看 N 句）', () => {
  const list = [cue('long', 0, 100000)];
  for (let i = 0; i < 12; i++) list.push(cue(`s${i}`, 1000 + i * 1000, 1500 + i * 1000));
  const idx = us.buildCueIndex(list);
  assert.deepEqual(ids(us.activeCues(idx, 12200)), ['long', 's11']);
  assert.deepEqual(ids(us.activeCues(idx, 12800)), ['long']);
  assert.deepEqual(ids(us.activeCues(idx, 50000)), ['long']);
  assert.deepEqual(ids(us.activeCues(idx, 100000)), []);
});

test('activeCues：與暴力解比對（隨機資料）', () => {
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const list = [];
  for (let i = 0; i < 400; i++) {
    const b = Math.floor(rnd() * 100000);
    list.push(cue(`r${i}`, b, b + 1 + Math.floor(rnd() * (rnd() < 0.05 ? 30000 : 3000))));
  }
  const idx = us.buildCueIndex(list);
  for (let k = 0; k < 500; k++) {
    const t = Math.floor(rnd() * 110000);
    const want = list.filter((c) => c.begin <= t && t < c.end).map((c) => c.id);
    assert.deepEqual(ids(us.activeCues(idx, t)), want, `t=${t}`);
  }
});

// ---------------------------------------------------------------------------
// renderKey／trackKey／pickTitle
// ---------------------------------------------------------------------------

test('renderKey：譯文到達前後不同；設定版本不同就不同；同樣句子與狀態則相同；Map 與物件都可', () => {
  const active = [cue('c1', 0, 1), cue('c2', 0, 1)];
  const before = us.renderKey(active, new Map(), 1);
  const after = us.renderKey(active, new Map([['c1', '譯文']]), 1);
  assert.notEqual(before, after, '暫停中譯文到了也要重畫');
  assert.notEqual(after, us.renderKey(active, new Map([['c1', '譯文'], ['c2', '譯文二']]), 1));
  assert.notEqual(after, us.renderKey(active, new Map([['c1', '譯文']]), 2));
  assert.equal(after, us.renderKey([cue('c1', 5, 6), cue('c2', 5, 6)], new Map([['c1', '別的譯文']]), 1), '只看 id 與有沒有譯文');
  assert.equal(after, us.renderKey(active, { c1: '譯文' }, 1));
  assert.notEqual(us.renderKey([cue('c1', 0, 1)], {}, 1), us.renderKey([cue('c2', 0, 1)], {}, 1));
  assert.notEqual(us.renderKey([], {}, 1), us.renderKey([cue('c1', 0, 1)], {}, 1));
  assert.equal(us.renderKey([cue('toString', 0, 1)], {}, 1), us.renderKey([cue('toString', 0, 1)], null, 1), '原型上的鍵不算譯文');
  // id 裡有分隔字元也不會撞鍵
  assert.notEqual(us.renderKey([cue('a,b', 0, 1)], {}, 1), us.renderKey([cue('a', 0, 1), cue('b', 0, 1)], {}, 1));
});

test('trackKey：去掉查詢字串與 #；內容長度＋雜湊；網址壞了也不拋例外', () => {
  const text = '<tt>…</tt>';
  const a = us.trackKey('https://cdn.example/x/1.ttml2?sig=A&exp=1', text);
  const b = us.trackKey('https://cdn.example/x/1.ttml2?sig=B#frag', text);
  assert.equal(a, b, '簽章不同仍是同一軌');
  assert.ok(a.startsWith('https://cdn.example/x/1.ttml2|'));
  assert.ok(a.includes(`|${text.length}|`));
  assert.ok(a.endsWith(us.shortHash(text)));
  assert.notEqual(a, us.trackKey('https://cdn.example/x/2.ttml2', text), '路徑不同');
  assert.notEqual(a, us.trackKey('https://cdn.example/x/1.ttml2', `${text} `), '內容不同');
  for (const bad of ['not a url', '', null, undefined, 42, {}]) {
    assert.doesNotThrow(() => us.trackKey(bad, text));
    assert.equal(typeof us.trackKey(bad, text), 'string');
  }
  assert.doesNotThrow(() => us.trackKey('https://a/b', undefined));
});

test('pickTitle：先 h1 再播放器標題；壓空白；最長 200 字元；都沒有 → 空字串', () => {
  assert.equal(us.pickTitle({ h1: '  灯台の\n  ふたり  ', playerTitle: '別的' }), '灯台の ふたり');
  assert.equal(us.pickTitle({ h1: '   ', playerTitle: ' 播放器 標題 ' }), '播放器 標題');
  assert.equal(us.pickTitle({ h1: null, playerTitle: 'P' }), 'P');
  assert.equal(us.pickTitle({}), '');
  assert.equal(us.pickTitle(undefined), '');
  assert.equal(us.pickTitle({ h1: 42 }), '');
  const long = us.pickTitle({ h1: 'あ'.repeat(300) });
  assert.equal(long.length, 200);
  assert.equal(us.TITLE_MAX_CHARS, 200);
  // 截斷點落在代理對中間 → 不切壞字元
  const emoji = us.pickTitle({ h1: `${'a'.repeat(199)}😀😀` });
  assert.equal(emoji, 'a'.repeat(199));
});

// ---------------------------------------------------------------------------
// shouldSkipTranslation／nativeCaptionsNext
// ---------------------------------------------------------------------------

test('shouldSkipTranslation：開關、主語言比對、字幕語言空', () => {
  assert.equal(us.shouldSkipTranslation('zh', 'zh-TW', true), true);
  assert.equal(us.shouldSkipTranslation('zh-Hans', 'zh-TW', true), true);
  assert.equal(us.shouldSkipTranslation('zh-TW', 'zh-TW', true), true);
  assert.equal(us.shouldSkipTranslation('ja', 'zh-TW', true), false);
  assert.equal(us.shouldSkipTranslation('jp', 'ja', true), true);
  assert.equal(us.shouldSkipTranslation('zh', 'zh-TW', false), false, '開關關著');
  assert.equal(us.shouldSkipTranslation('', 'zh-TW', true), false);
  assert.equal(us.shouldSkipTranslation(undefined, 'zh-TW', true), false);
  assert.equal(us.shouldSkipTranslation('en-US', 'en', true), true);
});

test('nativeCaptionsNext：每個分支', () => {
  assert.equal(us.NATIVE_OFF_AFTER_MS, 1000);
  const N = (prev, o) => us.nativeCaptionsNext(prev, o);
  // 看得到原生節點 → on（不論其他條件）
  assert.equal(N('off', { nativePresent: true, playing: false, cueActiveMs: null }), 'on');
  assert.equal(N('on', { nativePresent: true, playing: true, cueActiveMs: 5000 }), 'on');
  // 在播、有台詞、超過 1 秒、看不到 → off
  assert.equal(N('on', { nativePresent: false, playing: true, cueActiveMs: 1001 }), 'off');
  // 剛好 1 秒不算
  assert.equal(N('on', { nativePresent: false, playing: true, cueActiveMs: 1000 }), 'on');
  // 沒在播 → 維持
  assert.equal(N('on', { nativePresent: false, playing: false, cueActiveMs: 5000 }), 'on');
  assert.equal(N('off', { nativePresent: false, playing: false, cueActiveMs: 5000 }), 'off');
  // 沒有台詞 → 維持
  assert.equal(N('on', { nativePresent: false, playing: true, cueActiveMs: null }), 'on');
  assert.equal(N('off', { nativePresent: false, playing: true, cueActiveMs: null }), 'off');
  // 台詞剛開始 → 維持
  assert.equal(N('off', { nativePresent: false, playing: true, cueActiveMs: 200 }), 'off');
  // 暫停中的狀態判定（pausedOff）→ off；看得到節點仍優先 on
  assert.equal(N('on', { nativePresent: false, playing: false, cueActiveMs: null, pausedOff: true }), 'off');
  assert.equal(N('off', { nativePresent: true, playing: false, pausedOff: true }), 'on');
  // 壞輸入 → 維持（初始 on）
  assert.equal(N('on', undefined), 'on');
  assert.equal(N(undefined, {}), 'on');
});

// ---------------------------------------------------------------------------
// createLifecycle
// ---------------------------------------------------------------------------

test('createLifecycle：teardown 只執行一次；guard 接住例外並 teardown；之後被包的函式不執行；onTeardown 丟例外不外洩；reset', async () => {
  const torn = [];
  const logs = [];
  const lc = us.createLifecycle({ onTeardown: (r) => torn.push(r), log: (label, e) => logs.push([label, e && e.message]) });
  assert.equal(lc.isDead(), false);

  let calls = 0;
  const ok = lc.guard(function (a, b) { calls++; return [this && this.tag, a + b]; }, 'ok');
  assert.deepEqual(ok.call({ tag: 'T' }, 1, 2), ['T', 3], '保留 this、參數與回傳值');

  const bad = lc.guard(() => { throw new Error('壞了'); }, 'cb');
  assert.doesNotThrow(() => bad());
  assert.deepEqual(logs, [['cb', '壞了']]);
  assert.deepEqual(torn, ['error']);
  assert.equal(lc.isDead(), true);

  assert.equal(ok(1, 2), undefined, 'teardown 之後不執行');
  assert.equal(calls, 1);
  bad();
  assert.equal(logs.length, 1, 'teardown 之後被包的函式連執行都不會');

  assert.equal(lc.teardown('again'), false);
  assert.deepEqual(torn, ['error'], 'teardown 只執行第一次');

  lc.reset();
  assert.equal(lc.isDead(), false);
  assert.deepEqual(ok(2, 3), [undefined, 5]);
  assert.equal(lc.teardown('user'), true);
  assert.deepEqual(torn, ['error', 'user']);

  // 非同步函式的拒絕也接得住
  lc.reset();
  const asyncBad = lc.guard(async () => { throw new Error('非同步壞了'); }, 'async');
  const p = asyncBad();
  assert.equal(typeof p.then, 'function');
  assert.equal(await p, undefined);
  assert.deepEqual(torn, ['error', 'user', 'error']);
  assert.deepEqual(logs[logs.length - 1], ['async', '非同步壞了']);
});

test('createLifecycle：onTeardown 自己丟例外 → 記 log、不外洩；log 本身壞了也不外洩', () => {
  const logs = [];
  const lc = us.createLifecycle({ onTeardown: () => { throw new Error('收尾壞了'); }, log: (label, e) => logs.push([label, e.message]) });
  assert.doesNotThrow(() => lc.teardown('user'));
  assert.deepEqual(logs, [['teardown', '收尾壞了']]);
  assert.equal(lc.isDead(), true);

  const lc2 = us.createLifecycle({ onTeardown: () => { throw new Error('x'); }, log: () => { throw new Error('log 也壞了'); } });
  const g = lc2.guard(() => { throw new Error('y'); }, 'z');
  assert.doesNotThrow(() => g());
  assert.equal(lc2.isDead(), true);

  // 沒給任何選項也能用
  const lc3 = us.createLifecycle();
  assert.doesNotThrow(() => lc3.guard(() => { throw new Error('q'); })());
  assert.equal(lc3.isDead(), true);
});

test('createLifecycle：guard 的回呼裡 teardown 執行收尾（模擬：插入隱藏樣式後回呼出錯 → 樣式被移除）', () => {
  const page = { hideStyle: false };
  const lc = us.createLifecycle({ onTeardown: () => { page.hideStyle = false; } });
  lc.guard(() => { page.hideStyle = true; })();
  assert.equal(page.hideStyle, true);
  lc.guard(() => { throw new Error('畫面更新出錯'); })();
  assert.equal(page.hideStyle, false);
});

// ---------------------------------------------------------------------------
// 提示文字
// ---------------------------------------------------------------------------

const REQUIRED_KEYS = ['needSubtitles', 'serverDown', 'badToken', 'notPaired', 'isolationFailed', 'translating', 'partialFailed',
  'unreadable', 'scriptError', 'menuOpenSettings', 'menuToggle', 'menuSetToken', 'toggledOn', 'toggledOff'];

test('MESSAGES：三語鍵一致、必備鍵都在、佔位符一致、沒有空字串', () => {
  assert.deepEqual(Object.keys(us.MESSAGES).sort(), ['en', 'ja', 'zh-TW']);
  const base = Object.keys(us.MESSAGES['zh-TW']).sort();
  for (const k of REQUIRED_KEYS) assert.ok(base.includes(k), k);
  const ph = (s) => (s.match(/\{[A-Za-z0-9_]+\}/g) || []).sort();
  for (const lang of ['en', 'ja']) {
    assert.deepEqual(Object.keys(us.MESSAGES[lang]).sort(), base, lang);
    for (const k of base) {
      assert.equal(typeof us.MESSAGES[lang][k], 'string');
      assert.ok(us.MESSAGES[lang][k].trim().length > 0, `${lang}.${k}`);
      assert.deepEqual(ph(us.MESSAGES[lang][k]), ph(us.MESSAGES['zh-TW'][k]), `${lang}.${k} 佔位符`);
    }
  }
  assert.deepEqual(ph(us.MESSAGES['zh-TW'].translating), ['{done}', '{total}']);
  // 英文不該混進中日文字；日文不可直接沿用繁中字串
  for (const k of base) {
    assert.ok(!us.hasCjk(us.MESSAGES.en[k]), `en.${k}`);
    assert.notEqual(us.MESSAGES.ja[k], us.MESSAGES['zh-TW'][k], `ja.${k} 和繁中一樣`);
  }
});

test('連不到伺服器（serverDown）三語最後多一句「已經移除 Yakuru 就到 Tampermonkey 刪除這個腳本」；其他提示（逾時、通行碼、忙碌…）都不提 Tampermonkey', () => {
  const tail = {
    'zh-TW': '如果已經移除 Yakuru，請到 Tampermonkey 刪除這個腳本。',
    en: 'If you have uninstalled Yakuru, remove this script in Tampermonkey.',
    ja: 'Yakuru をアンインストール済みの場合は、Tampermonkey でこのスクリプトを削除してください。',
  };
  const head = { 'zh-TW': '連不上翻譯伺服器', en: "Can't reach the translation server.", ja: '翻訳サーバーに接続できません。' };
  for (const lang of ['zh-TW', 'en', 'ja']) {
    const s = us.MESSAGES[lang].serverDown;
    assert.ok(s.startsWith(head[lang]), `${lang} 原本的那句還在最前面：${s}`);
    assert.ok(s.endsWith(tail[lang]), `${lang} 最後是刪腳本的那一句：${s}`);
    assert.equal(s.split(tail[lang]).length, 2, `${lang} 只出現一次`);
    const others = Object.keys(us.MESSAGES[lang]).filter((k) => k !== 'serverDown' && /Tampermonkey/.test(us.MESSAGES[lang][k]));
    assert.deepEqual(others, [], `${lang} 只有連不到伺服器那一句提 Tampermonkey`);
  }
  // 逾時、通行碼錯、忙碌這幾類各自是別的鍵，不會借用 serverDown
  for (const k of ['badToken', 'selTimeout', 'selBusy', 'serverOutdated', 'scriptTooOld']) assert.ok(us.MESSAGES['zh-TW'][k], k);
});

test('t：取字、帶入參數、缺鍵退回繁中再退回鍵名、未知語言退回繁中', () => {
  assert.equal(us.t('translating', 'zh-TW', { done: 3, total: 12 }), '翻譯中 3/12');
  assert.equal(us.t('translating', 'en', { done: 0, total: 1 }), 'Translating 0/1');
  assert.equal(us.t('translating', 'ja', { done: 3, total: 12 }), '翻訳中 3/12');
  assert.equal(us.t('translating', 'en', { done: 1 }), 'Translating 1/{total}', '缺參數保留佔位符');
  assert.equal(us.t('needSubtitles', 'ko'), us.MESSAGES['zh-TW'].needSubtitles);
  assert.equal(us.t('needSubtitles', undefined), us.MESSAGES['zh-TW'].needSubtitles);
  assert.equal(us.t('noSuchKey', 'en'), 'noSuchKey');
  assert.equal(us.t('toString', 'en'), 'toString', '原型上的鍵不算');
  assert.equal(us.t('menuToggle', 'ja'), us.MESSAGES.ja.menuToggle);
});

test('pickUiLang：設定合法用設定；否則依瀏覽器語言', () => {
  assert.equal(us.pickUiLang('ja', 'en-US'), 'ja');
  assert.equal(us.pickUiLang('en', 'ja'), 'en');
  assert.equal(us.pickUiLang('zh-TW', 'ja'), 'zh-TW');
  assert.equal(us.pickUiLang(undefined, 'ja-JP'), 'ja');
  assert.equal(us.pickUiLang('fr', 'EN-gb'), 'en');
  assert.equal(us.pickUiLang('', 'zh-CN'), 'zh-TW');
  assert.equal(us.pickUiLang(null, undefined), 'zh-TW');
  assert.equal(us.pickUiLang('toString', 'ko'), 'zh-TW');
});
