'use strict';
// 瀏覽器腳本純邏輯（給瀏覽器段用的判斷）：畫面範圍、字幕區塊位置與字級、停用網站、設定抽取、顯示決策、行的順序、提示鍵。
const test = require('node:test');
const assert = require('node:assert/strict');

const us = require('../userscript/translate.user.js');

test('pictureRect：object-fit:contain 置中（左右黑邊、上下黑邊、剛好）；影片尺寸未知回整個元素', () => {
  assert.deepEqual(us.pictureRect(1920, 1080, 1440, 1080), { left: 240, top: 0, width: 1440, height: 1080 });
  assert.deepEqual(us.pictureRect(1000, 1000, 1920, 1080), { left: 0, top: 218.75, width: 1000, height: 562.5 });
  assert.deepEqual(us.pictureRect(1280, 720, 1920, 1080), { left: 0, top: 0, width: 1280, height: 720 });
  assert.deepEqual(us.pictureRect(800, 600, 0, 0), { left: 0, top: 0, width: 800, height: 600 });
  assert.deepEqual(us.pictureRect(800, 600, NaN, 1080), { left: 0, top: 0, width: 800, height: 600 });
  assert.deepEqual(us.pictureRect(0, 0, 1920, 1080), { left: 0, top: 0, width: 0, height: 0 });
  assert.deepEqual(us.pictureRect(-5, undefined, 1, 1), { left: 0, top: 0, width: 0, height: 0 });
});

test('layerRect：相對於容器的位置＝影片方框位移＋畫面在影片元素內的位移', () => {
  const r = us.layerRect({ left: 10, top: 20, width: 1600, height: 900 }, { left: 0, top: 0 }, 1440, 1080);
  assert.deepEqual(r, { left: 210, top: 20, width: 1200, height: 900 });
  assert.deepEqual(us.layerRect({ left: 100, top: 50, width: 400, height: 300 }, { left: 100, top: 50 }, 0, 0),
    { left: 0, top: 0, width: 400, height: 300 });
  assert.deepEqual(us.layerRect(null, null, 0, 0), { left: 0, top: 0, width: 0, height: 0 });
});

test('subtitleFontPx：畫面寬 × 2.6% × fontPercent（實頁量到 1078 → 28px）', () => {
  assert.equal(us.BASE_FONT_RATIO, 0.026);
  assert.equal(us.subtitleFontPx(1078, 100), 28);
  assert.equal(us.subtitleFontPx(1200, 100), 31.2);
  assert.equal(us.subtitleFontPx(1200, 80), 25);
  assert.equal(us.subtitleFontPx(1000, 200), 52);
  assert.equal(us.subtitleFontPx(0, 100), 0);
  assert.equal(us.subtitleFontPx(1000, undefined), 26, '缺 fontPercent 當 100');
});

test('stackBottomPx：設定值；控制列顯示時抬到把手上緣 +24px 或畫面高 30%，取較大者，最多 80%', () => {
  assert.equal(us.CONTROLS_GAP_PX, 24);
  // 實頁量到：畫面高 610 × 10% = 61
  assert.equal(us.stackBottomPx({ pictureH: 610, bottomPercent: 10 }), 61);
  assert.equal(us.stackBottomPx({ pictureH: 900, bottomPercent: 0 }), 0);
  assert.equal(us.stackBottomPx({ pictureH: 900, bottomPercent: 10, controlsVisible: false, handleTopY: 100, pictureBottomY: 900 }), 90);
  // 把手上緣在 y=800、畫面底 y=900 → 抬高 100+24 = 124 > 90
  assert.equal(us.stackBottomPx({ pictureH: 900, bottomPercent: 10, controlsVisible: true, pictureBottomY: 900, handleTopY: 800 }), 124);
  // 設定值本來就比較高 → 用設定值
  assert.equal(us.stackBottomPx({ pictureH: 900, bottomPercent: 40, controlsVisible: true, pictureBottomY: 900, handleTopY: 800 }), 360);
  // 沒有把手 → 畫面高 30%
  assert.equal(us.stackBottomPx({ pictureH: 900, bottomPercent: 10, controlsVisible: true, pictureBottomY: 900, handleTopY: null }), 270);
  assert.equal(us.stackBottomPx({ pictureH: 900, bottomPercent: 10, controlsVisible: true }), 270);
  // 把手在畫面上方很遠（異常）→ 最多 80%
  assert.equal(us.stackBottomPx({ pictureH: 900, bottomPercent: 10, controlsVisible: true, pictureBottomY: 900, handleTopY: -500 }), 720);
  assert.equal(us.stackBottomPx({}), 0);
  assert.equal(us.stackBottomPx(null), 0);
});

test('siteHostOf／siteDisabled：清單項目可以是網址或網域；比對主機名或其子網域', () => {
  assert.equal(us.siteHostOf('example.com'), 'example.com');
  assert.equal(us.siteHostOf('  HTTPS://WWW.PrimeVideo.com/detail/x?y=1#z '), 'www.primevideo.com');
  assert.equal(us.siteHostOf('primevideo.com:443/path'), 'primevideo.com');
  assert.equal(us.siteHostOf('*.amazon.co.jp'), 'amazon.co.jp');
  assert.equal(us.siteHostOf('.example.com.'), 'example.com');
  assert.equal(us.siteHostOf('user@example.com'), 'example.com');
  for (const bad of ['', '   ', 'http://', 'exa mple.com', 'a..b', null, 42]) assert.equal(us.siteHostOf(bad), '', String(bad));

  assert.equal(us.siteDisabled('www.primevideo.com', ['primevideo.com']), true, '網域涵蓋子網域');
  assert.equal(us.siteDisabled('www.primevideo.com', ['https://www.primevideo.com/']), true);
  assert.equal(us.siteDisabled('www.primevideo.com', ['WWW.PRIMEVIDEO.COM']), true);
  assert.equal(us.siteDisabled('primevideo.com', ['www.primevideo.com']), false, '子網域不涵蓋上層');
  assert.equal(us.siteDisabled('www.primevideo.com', ['video.com']), false, '只比對整段標籤');
  assert.equal(us.siteDisabled('notprimevideo.com', ['primevideo.com']), false);
  assert.equal(us.siteDisabled('www.primevideo.com', []), false);
  assert.equal(us.siteDisabled('www.primevideo.com', undefined), false);
  assert.equal(us.siteDisabled('', ['primevideo.com']), false);
  assert.equal(us.siteDisabled('www.primevideo.com', [null, 3, 'example.com', 'primevideo.com']), true);
});

test('settingsView：只抽需要的欄位、逐欄驗證、不合法用預設；不帶出通行碼', () => {
  const secret = 'a'.repeat(64);
  const v = us.settingsView({
    token: secret,
    port: 8787,
    general: { targetLang: 'ja', uiLang: 'en', displayMode: 'translation', translationOrder: 'source-first', disabledSites: ['x.com', 5], learningMode: true },
    subtitles: {
      primeVideo: false, skipIfTargetLang: false, offsetMs: -500, bottomPercent: 25,
      translation: { fontPercent: 150, color: '#ABCDEF', bgOpacity: 0 },
      source: { fontPercent: 49, color: 'red', bgOpacity: 101 },
    },
  });
  assert.deepEqual(v, {
    targetLang: 'ja', uiLang: 'en', displayMode: 'translation', translationOrder: 'source-first', disabledSites: ['x.com'],
    primeVideo: false, skipIfTargetLang: false, offsetMs: -500, bottomPercent: 25,
    translation: { fontPercent: 150, color: '#abcdef', bgOpacity: 0 },
    source: { fontPercent: 80, color: '#d0d0d0', bgOpacity: 60 },
    concurrency: 2,
  });
  assert.ok(!JSON.stringify(v).includes(secret));
  const d = us.settingsView(null);
  assert.deepEqual(d, {
    targetLang: 'zh-TW', uiLang: '', displayMode: 'dual', translationOrder: 'translation-first', disabledSites: [],
    primeVideo: true, skipIfTargetLang: true, offsetMs: 0, bottomPercent: 10,
    translation: { fontPercent: 100, color: '#ffffff', bgOpacity: 60 },
    source: { fontPercent: 80, color: '#d0d0d0', bgOpacity: 60 },
    concurrency: 2,
  });
  const odd = us.settingsView({ general: { targetLang: 'fr', uiLang: 'toString', displayMode: 'x' }, subtitles: { offsetMs: 1.5, bottomPercent: 41 } });
  assert.equal(odd.targetLang, 'zh-TW');
  assert.equal(odd.uiLang, '');
  assert.equal(odd.displayMode, 'dual');
  assert.equal(odd.offsetMs, 0);
  assert.equal(odd.bottomPercent, 10);
});

test('settingsView：concurrency（伺服器同時翻幾段）要是 1–16 的整數，再限制在 1–4；讀不到或不合法用 2', () => {
  const c = (v) => us.settingsView({ concurrency: v }).concurrency;
  assert.equal(c(1), 1);
  assert.equal(c(3), 3);
  assert.equal(c(4), 4);
  assert.equal(c(5), 4, '超過 4 限制在 4');
  assert.equal(c(16), 4);
  for (const bad of [0, 17, 2.5, '3', null, undefined, NaN, -1]) assert.equal(c(bad), 2, String(bad));
});

test('featureDecision：使用者關 → off；設定未讀 → unknown；Prime Video 關或網域停用 → off；其餘 on', () => {
  const view = us.settingsView({});
  assert.deepEqual(us.featureDecision({ userEnabled: false, view, hostname: 'www.primevideo.com' }), { state: 'off', reason: 'user-off' });
  assert.deepEqual(us.featureDecision({ userEnabled: true, view: null, hostname: 'www.primevideo.com' }), { state: 'unknown', reason: 'settings-pending' });
  assert.deepEqual(us.featureDecision({ userEnabled: false, view: null }), { state: 'off', reason: 'user-off' }, '設定沒讀到但使用者關了 → 不做副本');
  assert.deepEqual(us.featureDecision({ userEnabled: true, view: { ...view, primeVideo: false }, hostname: 'www.primevideo.com' }), { state: 'off', reason: 'primevideo-off' });
  assert.deepEqual(us.featureDecision({ userEnabled: true, view: { ...view, disabledSites: ['primevideo.com'] }, hostname: 'www.primevideo.com' }), { state: 'off', reason: 'site-disabled' });
  assert.deepEqual(us.featureDecision({ userEnabled: true, view, hostname: 'www.primevideo.com' }), { state: 'on', reason: 'enabled' });
});

test('overlayDecision：依序檢查，第一個不符的是原因；停止且沒有任何譯文才藏（有部分譯文照常顯示）', () => {
  const ok = { dead: false, feature: 'on', playerOpen: true, hasCues: true, skipped: false, native: 'on', schedState: 'translating', hasAnyTranslation: false, hostReady: true };
  assert.deepEqual(us.overlayDecision(ok), { show: true, reason: 'active' });
  const cases = [
    [{ dead: true }, 'error'],
    [{ feature: 'off' }, 'disabled'],
    [{ feature: 'unknown' }, 'settings-pending'],
    [{ playerOpen: false }, 'player-closed'],
    [{ hasCues: false }, 'no-subtitles'],
    [{ skipped: true }, 'skipped'],
    [{ native: 'off' }, 'native-off'],
    [{ schedState: 'stopped' }, 'stopped'],
    [{ hostReady: false }, 'no-picture'],
  ];
  for (const [patch, reason] of cases) assert.deepEqual(us.overlayDecision({ ...ok, ...patch }), { show: false, reason }, reason);
  assert.deepEqual(us.overlayDecision({ ...ok, schedState: 'stopped', hasAnyTranslation: true }), { show: true, reason: 'active' });
  assert.deepEqual(us.overlayDecision({ ...ok, schedState: 'idle' }), { show: true, reason: 'active' }, '還沒開始送也先顯示原文');
  assert.equal(us.overlayDecision(null).show, false);
});

test('langTagFor／fontFamilyFor：與設定頁預覽同一套；日文字體在中文字體前', () => {
  assert.equal(us.langTagFor('zh-TW'), 'zh-Hant-TW');
  assert.equal(us.langTagFor('zh-CN'), 'zh-Hans-CN');
  assert.equal(us.langTagFor('ja'), 'ja');
  assert.equal(us.langTagFor('jp'), 'ja');
  assert.equal(us.langTagFor('en-US'), 'en');
  assert.equal(us.langTagFor(''), '');
  assert.equal(us.langTagFor('toString'), 'tostring', '原型上的鍵不算，當一般語言碼處理');
  const ja = us.fontFamilyFor('ja');
  assert.ok(ja.indexOf('Yu Gothic UI') !== -1);
  assert.ok(!/JhengHei|YaHei|PingFang/.test(ja), '日文清單裡沒有中文字體');
  assert.ok(us.fontFamilyFor('zh-Hant-TW').indexOf('Microsoft JhengHei') !== -1);
  assert.ok(us.fontFamilyFor('zh-Hans-CN').indexOf('Microsoft YaHei') !== -1);
  assert.ok(us.fontFamilyFor('ko').indexOf('Malgun Gothic') !== -1);
  assert.equal(us.fontFamilyFor('en'), '"Segoe UI", system-ui, sans-serif');
  assert.equal(us.fontFamilyFor(undefined), '"Segoe UI", system-ui, sans-serif');
});

test('cueLines：譯文沒回來只有原文；雙語依順序；只顯示譯文；lang 標記', () => {
  const cue = { id: 'c1', text: 'こんにちは\n二行目' };
  const dual = us.settingsView({ general: { targetLang: 'zh-TW' } });
  assert.deepEqual(us.cueLines(cue, undefined, dual, 'ja'), [{ role: 'source', text: 'こんにちは\n二行目', lang: 'ja' }]);
  assert.deepEqual(us.cueLines(cue, '', dual, 'ja').map((l) => l.role), ['source'], '空譯文當沒有');
  assert.deepEqual(us.cueLines(cue, '你好', dual, 'ja'), [
    { role: 'translation', text: '你好', lang: 'zh-Hant-TW' },
    { role: 'source', text: 'こんにちは\n二行目', lang: 'ja' },
  ]);
  const srcFirst = { ...dual, translationOrder: 'source-first' };
  assert.deepEqual(us.cueLines(cue, '你好', srcFirst, 'ja').map((l) => l.role), ['source', 'translation']);
  const trOnly = { ...dual, displayMode: 'translation' };
  assert.deepEqual(us.cueLines(cue, '你好', trOnly, 'ja').map((l) => l.role), ['translation']);
  assert.deepEqual(us.cueLines(cue, undefined, trOnly, 'ja').map((l) => l.role), ['source'], '只顯示譯文模式下譯文還沒回來 → 先顯示原文');
  assert.deepEqual(us.cueLines({ id: 'x', text: '' }, undefined, dual, 'ja'), []);
  assert.deepEqual(us.cueLines(null, undefined, dual, 'ja'), []);
});

test('cueActiveMsOf：最早開始的那句已經開始多久；沒有句子回 null', () => {
  assert.equal(us.cueActiveMsOf([{ begin: 1000 }, { begin: 2500 }], 3000), 2000);
  assert.equal(us.cueActiveMsOf([{ begin: 2500 }], 3000), 500);
  assert.equal(us.cueActiveMsOf([], 3000), null);
  assert.equal(us.cueActiveMsOf(null, 3000), null);
  assert.equal(us.cueActiveMsOf([{ begin: 1 }], NaN), null);
  // 和 nativeCaptionsNext 接起來：在播、句子已開始 1.5 秒、看不到原生字幕 → off
  const ms = us.cueActiveMsOf([{ begin: 1000 }], 2500);
  assert.equal(us.nativeCaptionsNext('on', { nativePresent: false, playing: true, cueActiveMs: ms }), 'off');
  assert.equal(us.nativeCaptionsNext('on', { nativePresent: false, playing: true, cueActiveMs: us.cueActiveMsOf([], 2500) }), 'on');
});

test('nativeMissingStep：「有台詞卻沒有原生字幕」累計——只有看到節點才歸零；空檔凍結（不歸零也不累計）；跳轉起點不早於 anchor', () => {
  const step = us.nativeMissingStep;
  const cue = (b, e) => ({ begin: b, end: e });
  // 看到節點 → 歸零（記下這次觀察的位置）
  let s = step({ accMs: 800, atMs: 400 }, { nativePresent: true, tMs: 500, active: [cue(0, 700)], anchorMs: 0 });
  assert.equal(s.accMs, 0);
  assert.equal(s.activeMs, null);
  assert.equal(s.atMs, 500);
  // 節點在句子中間不見：從最後一次看到節點的位置起算，不是從這句開始
  assert.equal(step(s, { tMs: 650, active: [cue(0, 700)], anchorMs: 0 }).activeMs, 150);
  // 剛開始：從最早那句的開始時間起算
  s = step(null, { tMs: 500, active: [cue(0, 700)], anchorMs: 0 });
  assert.equal(s.activeMs, 500);
  // 跨句子交界不歸零；上一句結束到這句開始之間不算
  s = step(s, { tMs: 900, active: [cue(733, 1400)], anchorMs: 0 });
  assert.equal(s.activeMs, 667);
  s = step(s, { tMs: 1300, active: [cue(733, 1400)], anchorMs: 0 });
  assert.equal(s.activeMs, 1067);
  assert.equal(us.nativeCaptionsNext('on', { nativePresent: false, playing: true, cueActiveMs: s.activeMs }), 'off', '一連串短句也判得出來');
  assert.equal(us.nativeCaptionsNext('on', { nativePresent: false, playing: false, cueActiveMs: s.activeMs }), 'on', '暫停中不靠累計判定');
  // 空檔被觀察到（沒有台詞）→ 凍結：不歸零、不累計、不判定；下一句從它開始的時間接著累計（空檔不算）
  s = step({ accMs: 600, atMs: 5000 }, { tMs: 5500, active: [], anchorMs: 0 });
  assert.equal(s.accMs, 600);
  assert.equal(s.activeMs, null);
  s = step(s, { tMs: 5900, active: [], anchorMs: 0 });
  assert.equal(s.accMs, 600);
  assert.equal(step(s, { tMs: 6500, active: [cue(6000, 7500)], anchorMs: 0 }).activeMs, 1100);
  // 跳轉／開始播放（prev＝null）：起點不早於 anchor
  assert.equal(step(null, { tMs: 7200, active: [cue(6000, 7500)], anchorMs: 7200 }).activeMs, 0);
  assert.equal(step(null, { tMs: 1300, active: [cue(700, 1400)], anchorMs: 1000 }).activeMs, 300);
  // 時間倒退（沒有跳轉事件）→ 重算
  assert.equal(step({ accMs: 900, atMs: 5000 }, { tMs: 1300, active: [cue(700, 1400)], anchorMs: 0 }).activeMs, 600);
  // 不合法的輸入 → 重新開始、不判定
  assert.deepEqual(step({ accMs: 900, atMs: 5000 }, { tMs: NaN, active: [] }), { accMs: 0, atMs: null, seenAtMs: null, activeMs: null, pausedOff: false });
});

test('nativeMissingStep：字幕開著、一連串 0.7 秒短句、每句延遲 0.2 秒才出現節點（空檔沒有節點）→ 不判成關了', () => {
  let s = null;
  let state = 'on';
  for (let t = 0; t <= 12000; t += 50) {
    const i = Math.floor(t / 1000);
    const into = t - i * 1000;
    const active = into < 700 ? [{ begin: i * 1000, end: i * 1000 + 700 }] : [];
    const present = into >= 200 && into < 700;
    s = us.nativeMissingStep(s, { nativePresent: present, tMs: t, active, anchorMs: 0, paused: false, seeking: false });
    state = us.nativeCaptionsNext(state, { nativePresent: present, playing: true, cueActiveMs: s.activeMs, pausedOff: s.pausedOff });
    assert.equal(state, 'on', `t=${t}`);
  }
});

test('nativeMissingStep：暫停中用狀態判定——在目前位置看到過節點、之後不見而位置沒變 → pausedOff；跳轉中、跳到新位置還沒看到、沒有台詞的位置都不判定', () => {
  const step = us.nativeMissingStep;
  const active = [{ begin: 3000, end: 5000 }];
  const obs = (o) => ({ tMs: 3500, active, anchorMs: 0, paused: true, seeking: false, ...o });
  // 暫停中看到節點 → 記下位置；節點不見、位置沒變 → pausedOff
  let s = step(null, obs({ nativePresent: true }));
  assert.equal(s.seenAtMs, 3500);
  const off = step(s, obs({ nativePresent: false }));
  assert.equal(off.pausedOff, true);
  assert.equal(us.nativeCaptionsNext('on', { nativePresent: false, playing: false, cueActiveMs: off.activeMs, pausedOff: off.pausedOff }), 'off');
  assert.equal(us.nativeCaptionsNext('off', { nativePresent: true, playing: false, pausedOff: false }), 'on', '再看到節點 → on');
  // 在播（瀏覽器段在影片結束時也傳 paused=false）→ 不用這條
  assert.equal(step(s, obs({ nativePresent: false, paused: false })).pausedOff, false);
  // 位置變了 → 不判定
  assert.equal(step(s, obs({ nativePresent: false, tMs: 4200 })).pausedOff, false);
  // 跳轉中 → 不判定；跳轉中看到的節點不記位置（可能還是舊位置那句）
  assert.equal(step(s, obs({ nativePresent: false, seeking: true })).pausedOff, false);
  assert.equal(step(null, obs({ nativePresent: true, seeking: true })).seenAtMs, null);
  // 跳到新位置後還沒看到過節點（prev＝null）→ 不判定
  assert.equal(step(null, obs({ nativePresent: false })).pausedOff, false);
  // 沒有台詞的位置看到的節點不記位置
  assert.equal(step(null, obs({ nativePresent: true, active: [] })).seenAtMs, null);
});

test('nativeMissingStep：暫停中跳轉後還看到跳轉前留下的節點（staleNode）→ 不記位置，播放器換句的空檔不判 off；換成新節點後才記', () => {
  const step = us.nativeMissingStep;
  const active = [{ begin: 6000, end: 7500 }];
  const obs = (o) => ({ tMs: 6200, active, anchorMs: 6200, paused: true, seeking: false, ...o });
  // 跳轉完成（prev＝null）時舊位置那句的節點還掛著 → 不記
  let s = step(null, obs({ nativePresent: true, staleNode: true }));
  assert.equal(s.seenAtMs, null);
  // 播放器先拿掉舊節點、再畫新的：中間沒有節點 → 不判定
  s = step(s, obs({ nativePresent: false }));
  assert.equal(s.pausedOff, false);
  assert.equal(us.nativeCaptionsNext('on', { nativePresent: false, playing: false, cueActiveMs: s.activeMs, pausedOff: s.pausedOff }), 'on');
  // 新位置那句的節點出現 → 記位置；之後不見（位置沒變）→ pausedOff
  s = step(s, obs({ nativePresent: true, staleNode: false }));
  assert.equal(s.seenAtMs, 6200);
  assert.equal(step(s, obs({ nativePresent: false })).pausedOff, true);
});

test('toastKeyForStatus：停止原因對應提示；部分失敗；翻譯中；完成與使用者停止不提示', () => {
  const st = (state, stopReason = null) => ({ state, done: 1, failed: 0, total: 3, stopReason });
  assert.equal(us.toastKeyForStatus(st('stopped', 'auth')), 'badToken');
  assert.equal(us.toastKeyForStatus(st('stopped', 'isolation')), 'isolationFailed');
  assert.equal(us.toastKeyForStatus(st('stopped', 'unreachable')), 'serverDown');
  assert.equal(us.toastKeyForStatus(st('stopped', 'shutdown')), 'serverDown');
  assert.equal(us.toastKeyForStatus(st('stopped', null)), null);
  assert.equal(us.toastKeyForStatus(st('partial')), 'partialFailed');
  assert.equal(us.toastKeyForStatus(st('translating')), 'translating');
  assert.equal(us.toastKeyForStatus(st('done')), null);
  assert.equal(us.toastKeyForStatus(st('idle')), null);
  assert.equal(us.toastKeyForStatus(undefined), null);
  for (const k of ['badToken', 'isolationFailed', 'serverDown', 'partialFailed', 'translating']) assert.ok(us.MESSAGES.en[k], k);
});

test('settingsOutcome：沒通行碼、401／403、連不上、5xx、壞 JSON、成功', () => {
  assert.deepEqual(us.settingsOutcome({ hasCredential: false }), { ok: false, issue: 'notPaired', retry: 'credential' });
  assert.deepEqual(us.settingsOutcome({ hasCredential: true, status: 401 }), { ok: false, issue: 'badToken', retry: 'credential' });
  assert.deepEqual(us.settingsOutcome({ hasCredential: true, status: 403 }), { ok: false, issue: 'badToken', retry: 'credential' });
  assert.deepEqual(us.settingsOutcome({ hasCredential: true, status: 0, failure: 'network' }), { ok: false, issue: 'serverDown', retry: 'poll' });
  assert.deepEqual(us.settingsOutcome({ hasCredential: true, status: 503, json: { error: {} } }), { ok: false, issue: 'serverDown', retry: 'poll' });
  assert.deepEqual(us.settingsOutcome({ hasCredential: true, status: 200, json: undefined }), { ok: false, issue: 'serverDown', retry: 'poll' });
  assert.deepEqual(us.settingsOutcome({ hasCredential: true, status: 200, json: { settings: {} } }), { ok: true });
  assert.deepEqual(us.settingsOutcome(null), { ok: false, issue: 'notPaired', retry: 'credential' });
});

test('isPlausibleToken：16–512 個可見 ASCII 字元', () => {
  assert.equal(us.isPlausibleToken('f'.repeat(64)), true);
  assert.equal(us.isPlausibleToken('x'.repeat(16)), true);
  assert.equal(us.isPlausibleToken('x'.repeat(15)), false);
  assert.equal(us.isPlausibleToken('x'.repeat(513)), false);
  assert.equal(us.isPlausibleToken('abc def ghi jkl mno'), false);
  assert.equal(us.isPlausibleToken('通行碼通行碼通行碼通行碼通行碼通行碼'), false);
  assert.equal(us.isPlausibleToken(null), false);
});

test('MESSAGES：出錯提示有「重新整理頁面可再試」的意思；新鍵三語都有', () => {
  assert.match(us.MESSAGES['zh-TW'].scriptError, /重新整理頁面可再試/);
  assert.match(us.MESSAGES.en.scriptError, /reload/i);
  assert.match(us.MESSAGES.ja.scriptError, /再読み込み/);
  for (const lang of ['zh-TW', 'en', 'ja']) assert.equal(typeof us.MESSAGES[lang].tokenInvalid, 'string');
});
