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

// ---- 字幕位置可拖曳（plans/imt-lite-subtitle-drag.md 包 1、修訂 1 的 R3）----

test('字幕位置常數：儲存鍵 subPos、格式第 1 版、最多 20 個網站、離邊 4px、直播底邊下限 56px', () => {
  assert.equal(us.SUB_POS_STORE_KEY, 'subPos');
  assert.equal(us.SUB_POS_SCHEMA, 1);
  assert.equal(us.SUB_POS_MAX, 20);
  assert.equal(us.SUB_POS_EDGE_PX, 4);
  assert.equal(us.LIVE_SAFE_BOTTOM_PX, 56);
});

test('subPosKeyOf：live／pv＋主機名稱（轉小寫）；其他種類、空主機、含 | 或空白的主機回空字串', () => {
  assert.equal(us.subPosKeyOf('live', 'www.twitch.tv'), 'live|www.twitch.tv');
  assert.equal(us.subPosKeyOf('pv', 'WWW.PrimeVideo.com'), 'pv|www.primevideo.com');
  assert.equal(us.subPosKeyOf('live', 'm.twitch.tv'), 'live|m.twitch.tv');
  for (const [k, h] of [['web', 'www.twitch.tv'], ['', 'a.com'], [null, 'a.com'], ['live', ''], ['live', 'a|b.com'], ['live', 'a b.com'],
    ['live', ' a.com'], ['live', null], ['live', 42], ['pv', '__proto__'], ['live', 'x'.repeat(254)]]) {
    assert.equal(us.subPosKeyOf(k, h), '', `${k} ${h}`);
  }
});

test('readSubPos：壞值、版本不對、超出範圍、不是有限數字都回 null；__proto__ 鍵不生效；合法值原樣回傳', () => {
  const K = 'live|www.twitch.tv';
  const P = 'pv|www.primevideo.com';
  const doc = (sites, v = 1) => JSON.stringify({ v, sites });
  assert.deepEqual(us.readSubPos(doc({ [K]: { x: 0.5, b: 0.31, at: 1 } }), K), { x: 0.5, b: 0.31 });
  assert.deepEqual(us.readSubPos(doc({ [P]: { x: 0, b: -1 } }), P), { x: 0, b: -1 }, '邊界值可以');
  assert.deepEqual(us.readSubPos(doc({ [P]: { x: 1, b: 1 } }), P), { x: 1, b: 1 });
  assert.deepEqual(us.readSubPos({ v: 1, sites: { [K]: { x: 0.2, b: 0.3 } } }, K), { x: 0.2, b: 0.3 }, '已經是物件也可以（照 storedObjectOf）');
  const bad = [undefined, null, '', 'not json', '[]', '42', doc({ [K]: { x: 0.5, b: 0.3 } }, 2), doc({ [K]: { x: 0.5, b: 0.3 } }, '1'),
    JSON.stringify({ sites: { [K]: { x: 0.5, b: 0.3 } } }), JSON.stringify({ v: 1, sites: [] }), JSON.stringify({ v: 1, sites: 'x' }),
    doc({ [K]: { b: 0.3 } }), doc({ [K]: { x: 0.5 } }), doc({ [K]: { x: '0.5', b: 0.3 } }), doc({ [K]: { x: 0.5, b: '0.3' } }),
    doc({ [K]: { x: null, b: 0.3 } }), doc({ [K]: 'x' }), doc({ [K]: [0.5, 0.3] }), doc({ 'live|other.tv': { x: 0.5, b: 0.3 } })];
  for (const raw of bad) assert.equal(us.readSubPos(raw, K), null, String(raw));
  // Prime Video（pv|）的範圍不變：x ∈ [0, 1]、b ∈ [-1, 1]
  for (const e of [{ x: 1.01, b: 0.3 }, { x: -0.01, b: 0.3 }, { x: 0.5, b: -1.01 }, { x: 0.5, b: 1.01 }]) assert.equal(us.readSubPos(doc({ [P]: e }), P), null, JSON.stringify(e));
  assert.equal(us.readSubPos({ v: 1, sites: { [K]: { x: NaN, b: 0.3 } } }, K), null, 'NaN');
  assert.equal(us.readSubPos({ v: 1, sites: { [K]: { x: Infinity, b: 0.3 } } }, K), null, 'Infinity');
  // __proto__：JSON 解析出的自有鍵不讓它生效；繼承來的屬性不算
  const proto = '{"v":1,"sites":{"__proto__":{"x":0.5,"b":0.3},"live|www.twitch.tv":{"x":0.1,"b":0.2}}}';
  assert.equal(us.readSubPos(proto, '__proto__'), null);
  assert.deepEqual(us.readSubPos(proto, K), { x: 0.1, b: 0.2 });
  assert.equal(us.readSubPos('{"v":1,"sites":{"__proto__":{"live|www.twitch.tv":{"x":0.5,"b":0.3}}}}', K), null, '只認 sites 自己的鍵');
  assert.equal(us.readSubPos('{"v":1,"sites":{}}', 'toString'), null);
  assert.equal(us.readSubPos('{"v":1,"sites":{}}', ''), null);
  assert.equal(us.readSubPos(doc({ [K]: { x: 0.5, b: 0.3 } }), undefined), null);
});

test('writeSubPos：新增、覆蓋、null 刪除；別的網站保留；壞筆數丟掉；第 21 筆丟 at 最舊的；輸出讀得回來', () => {
  const A = 'live|www.twitch.tv';
  const B = 'pv|www.primevideo.com';
  let raw = us.writeSubPos(undefined, A, { x: 0.5, b: 0.31 }, 1000);
  assert.deepEqual(JSON.parse(raw), { v: 1, sites: { [A]: { x: 0.5, b: 0.31, at: 1000 } } });
  assert.deepEqual(us.readSubPos(raw, A), { x: 0.5, b: 0.31 });
  raw = us.writeSubPos(raw, B, { x: 0.2, b: 0.7 }, 2000);
  raw = us.writeSubPos(raw, A, { x: 0.25, b: 0.1 }, 3000);
  assert.deepEqual(us.readSubPos(raw, A), { x: 0.25, b: 0.1 }, '覆蓋');
  assert.deepEqual(us.readSubPos(raw, B), { x: 0.2, b: 0.7 }, '別的網站保留');
  raw = us.writeSubPos(raw, A, null, 4000);
  assert.equal(us.readSubPos(raw, A), null, 'null＝刪掉這一筆');
  assert.deepEqual(us.readSubPos(raw, B), { x: 0.2, b: 0.7 });
  assert.deepEqual(Object.keys(JSON.parse(raw).sites), [B]);
  // 壞掉的舊筆數、不合格式的鍵、__proto__ 順手丟掉
  const messy = JSON.stringify({ v: 1, sites: { [B]: { x: 2, b: 0 }, 'live|ok.tv': { x: 0.3, b: 0.3, at: 'x' }, junk: { x: 0.1, b: 0.1 } } })
    .replace('"junk"', '"__proto__"');
  const cleaned = JSON.parse(us.writeSubPos(messy, A, { x: 0.4, b: 0.4 }, 5));
  assert.deepEqual(Object.keys(cleaned.sites).sort(), ['live|ok.tv', A]);
  assert.equal(cleaned.sites['live|ok.tv'].at, 0, 'at 不是數字當 0');
  // 版本不對、整份壞掉：當成沒有，換成第 1 版
  assert.deepEqual(JSON.parse(us.writeSubPos('{"v":9,"sites":{"live|a.tv":{"x":0.1,"b":0.1}}}', A, { x: 0.5, b: 0.5 }, 7)),
    { v: 1, sites: { [A]: { x: 0.5, b: 0.5, at: 7 } } });
  assert.deepEqual(JSON.parse(us.writeSubPos('garbage', A, null, 7)), { v: 1, sites: {} });
  // 不合法的鍵或位置：不寫那一筆
  assert.deepEqual(JSON.parse(us.writeSubPos(undefined, 'bad key', { x: 0.5, b: 0.5 }, 1)).sites, {});
  assert.deepEqual(JSON.parse(us.writeSubPos(undefined, B, { x: 1.5, b: 0.5 }, 1)).sites, {});
  assert.deepEqual(JSON.parse(us.writeSubPos(undefined, A, { x: 101, b: 0.5 }, 1)).sites, {}, '直播：超過 100 是壞值');
  // 上限 20：第 21 筆丟 at 最舊的
  let many;
  for (let i = 0; i < 21; i++) many = us.writeSubPos(many, `live|s${i}.tv`, { x: 0.5, b: 0.5 }, 100 + (i === 0 ? 50 : i * 10));
  const keys = Object.keys(JSON.parse(many).sites);
  assert.equal(keys.length, 20);
  assert.ok(!keys.includes('live|s1.tv'), 'at 最舊的（s1：110）被丟');
  assert.ok(keys.includes('live|s0.tv') && keys.includes('live|s20.tv'));
});

test('subPosClamp：窄框照中心；貼邊推進 4px；框比範圍寬放正中；底邊下限；頂邊不超出；框比範圍高用下限；可停留範圍比字幕層大時底邊可以是負的', () => {
  const live = { W: 1000, H: 500, boxW: 200, boxH: 60, minBottom: 56 };
  assert.deepEqual(us.subPosClamp({ ...live, cx: 500, bottom: 100 }), { cx: 500, bottom: 100 }, '範圍內不動');
  assert.deepEqual(us.subPosClamp({ ...live, cx: 50, bottom: 100 }), { cx: 104, bottom: 100 }, '貼左邊：中心＝框寬一半＋4');
  assert.deepEqual(us.subPosClamp({ ...live, cx: 990, bottom: 100 }), { cx: 896, bottom: 100 }, '貼右邊');
  assert.deepEqual(us.subPosClamp({ ...live, boxW: 995, cx: 10, bottom: 100 }), { cx: 500, bottom: 100 }, '框比範圍寬（含邊距）→ 正中');
  assert.deepEqual(us.subPosClamp({ ...live, cx: 500, bottom: 10 }), { cx: 500, bottom: 56 }, '底邊下限');
  assert.deepEqual(us.subPosClamp({ ...live, minBottom: undefined, cx: 500, bottom: -30 }), { cx: 500, bottom: 4 }, '沒有下限：離底 4px');
  assert.deepEqual(us.subPosClamp({ ...live, cx: 500, bottom: 480 }), { cx: 500, bottom: 436 }, '頂邊不超出：500－60－4');
  assert.deepEqual(us.subPosClamp({ ...live, boxH: 480, cx: 500, bottom: 300 }), { cx: 500, bottom: 56 }, '框比範圍高 → 用下限');
  // Prime Video：字幕層＝畫面（上下黑邊 90px），可停留範圍＝容器（字幕層座標：top -90、bottom 590）
  const pv = { W: 1000, H: 500, area: { left: 0, top: -90, right: 1000, bottom: 590 }, boxW: 300, boxH: 50 };
  assert.deepEqual(us.subPosClamp({ ...pv, cx: 500, bottom: -200 }), { cx: 500, bottom: -86 }, '拖進下方黑邊：底邊可以是負的，但不出容器');
  assert.deepEqual(us.subPosClamp({ ...pv, cx: 500, bottom: 700 }), { cx: 500, bottom: 536 }, '上方黑邊：500＋90－50－4');
  // 量不到（字幕層或範圍不是正數）→ null
  assert.equal(us.subPosClamp({ W: 0, H: 500, boxW: 10, boxH: 10, cx: 1, bottom: 1 }), null);
  assert.equal(us.subPosClamp({ W: 100, H: NaN, boxW: 10, boxH: 10, cx: 1, bottom: 1 }), null);
  assert.equal(us.subPosClamp(null), null);
});

test('subPosRatio／subPosPixels：比例相對可停留範圍；量不到回 null；小數 4 位、夾在 0–1', () => {
  const f = { W: 1247, H: 493 };
  assert.deepEqual(us.subPosRatio(623.5, 59.16, f), { x: 0.5, b: 0.12 });
  assert.deepEqual(us.subPosRatio(100, 33.333333, { W: 300, H: 100 }), { x: 0.3333, b: 0.3333 }, '小數 4 位');
  assert.deepEqual(us.subPosRatio(-5, 120, { W: 300, H: 100 }), { x: 0, b: 1 }, '夾在 0–1');
  for (const bad of [{ W: 0, H: 100 }, { W: 100, H: 0 }, { W: NaN, H: 100 }, { W: 100, H: 100, area: { left: 5, top: 0, right: 5, bottom: 100 } }, null]) {
    assert.equal(us.subPosRatio(10, 10, bad), null, JSON.stringify(bad));
  }
  assert.equal(us.subPosRatio(NaN, 10, f), null);
  const back = us.subPosPixels({ x: 0.5, b: 0.12 }, f);
  assert.ok(Math.abs(back.cx - 623.5) < 1 && Math.abs(back.bottom - 59.16) < 1);
  assert.equal(us.subPosPixels({ x: 0.5, b: 0.1 }, { W: 0, H: 10 }), null);
  assert.equal(us.subPosPixels(null, f), null);
  // Prime Video：範圍＝容器（字幕層座標），左右黑邊 200px
  const pv = { W: 1200, H: 900, area: { left: -200, top: 0, right: 1400, bottom: 900 } };
  assert.deepEqual(us.subPosRatio(-200 + 160, 9, pv), { x: 0.1, b: 0.01 });
  assert.deepEqual(us.subPosPixels({ x: 0.1, b: 0.01 }, pv), { cx: -40, bottom: 9 });
});

test('R3 性質：隨機的可停留範圍、字幕框與拖曳終點 → 夾限後的像素 → 比例 → 存讀 → 換回像素再夾限，誤差在 1px 內', () => {
  let seed = 12345;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  let exact = 0;
  for (let i = 0; i < 2000; i++) {
    const W = 200 + rnd() * 3640;
    const H = 120 + rnd() * 2040;
    const bars = rnd() < 0.5;
    const area = bars ? { left: -rnd() * 300, top: -rnd() * 300, right: W + rnd() * 300, bottom: H + rnd() * 300 } : undefined;
    const o = { W, H, area, boxW: rnd() * W * 0.95, boxH: 20 + rnd() * H * 0.4, minBottom: bars ? undefined : us.LIVE_SAFE_BOTTOM_PX,
      cx: (rnd() * 1.6 - 0.3) * W, bottom: (rnd() * 1.6 - 0.3) * H };
    const c = us.subPosClamp(o);
    const r = us.subPosRatio(c.cx, c.bottom, o);
    assert.ok(r.x >= 0 && r.x <= 1 && r.b >= 0 && r.b <= 1, JSON.stringify({ o, r }));
    const key = 'pv|www.primevideo.com';
    const read = us.readSubPos(us.writeSubPos(undefined, key, r, 1), key);
    assert.deepEqual(read, r, '拖得到的位置一定存得回來');
    const px = us.subPosPixels(read, o);
    if (Math.abs(px.cx - c.cx) < 1 && Math.abs(px.bottom - c.bottom) < 1) exact++;
    const again = us.subPosClamp({ ...o, cx: px.cx, bottom: px.bottom });
    assert.ok(Math.abs(again.cx - c.cx) < 1 && Math.abs(again.bottom - c.bottom) < 1, JSON.stringify({ o, c, px, again }));
  }
  assert.ok(exact > 1900, `絕大多數不必重新夾限就在 1px 內（${exact}）`);
});

// ---- 語音字幕拖出影片範圍（plans/imt-lite-live-caption-ux.md 包 4）----

test('live| 鍵的存檔範圍只擋壞值：有限數字、絕對值 ≤ 100 都收（影片上方、只露出一條的影片）；超過、Infinity、NaN、字串、null → null；pv| 照舊', () => {
  const K = 'live|www.twitch.tv';
  const doc = (e) => JSON.stringify({ v: 1, sites: { [K]: e } });
  assert.equal(us.LIVE_POS_RATIO_MAX, 100);
  for (const e of [{ x: -1, b: -2 }, { x: 2, b: 1 }, { x: 0.5, b: 1.4 }, { x: -3, b: 0.2 }, { x: 0.5, b: -12 }, { x: 100, b: -100 }, { x: 0, b: 0 }]) {
    assert.deepEqual(us.readSubPos(doc(e), K), e, JSON.stringify(e));
  }
  assert.equal(us.readSubPos(doc({ x: 101, b: 0 }), K), null, '字串形式也擋');
  for (const e of [{ x: 101, b: 0 }, { x: 0.5, b: -100.01 }, { x: Infinity, b: 0 }, { x: 0.5, b: NaN }, { x: '0.5', b: 0 }, { x: 0.5, b: null }]) {
    assert.equal(us.readSubPos({ v: 1, sites: { [K]: e } }, K), null, `${String(e.x)} ${String(e.b)}`);
  }
  // writeSubPos：直播筆數在新範圍內的保留、超出的丟掉；pv 照舊；別的網站保留
  const raw = JSON.stringify({ v: 1, sites: { [K]: { x: -2, b: 1.5, at: 1 }, 'live|m.twitch.tv': { x: 200, b: 0, at: 2 },
    'pv|www.primevideo.com': { x: 1.5, b: 0, at: 3 }, 'pv|www.amazon.com': { x: 0.5, b: -1, at: 4 } } });
  const out = JSON.parse(us.writeSubPos(raw, 'live|www.youtube.com', { x: 0.5, b: -3.25 }, 9));
  assert.deepEqual(out.sites, { [K]: { x: -2, b: 1.5, at: 1 }, 'pv|www.amazon.com': { x: 0.5, b: -1, at: 4 }, 'live|www.youtube.com': { x: 0.5, b: -3.25, at: 9 } });
  assert.deepEqual(JSON.parse(us.writeSubPos(undefined, K, { x: 0.5, b: 101 }, 1)).sites, {}, '超過 100：這次不存');
});

test('subPosAnchorRatio／subPosAnchorPixels：比例相對錨點（影片可見矩形＝字幕層），不夾在 0–1；小數 4 位；錨點量不到、超過 100 回 null；v1 直播值換出來的像素和 subPosPixels（沒給 area）完全相同', () => {
  const f = { W: 640, H: 360, area: { left: -100, top: -200, right: 1100, bottom: 600 } };
  assert.deepEqual(us.subPosAnchorRatio(320, 72, f), { x: 0.5, b: 0.2 });
  assert.deepEqual(us.subPosAnchorRatio(320, -144, f), { x: 0.5, b: -0.4 }, '影片下方：b 是負的');
  assert.deepEqual(us.subPosAnchorRatio(-64, 540, f), { x: -0.1, b: 1.5 }, '影片左上方');
  assert.deepEqual(us.subPosAnchorRatio(100, 120, { W: 300, H: 360 }), { x: 0.3333, b: 0.3333 }, '小數 4 位');
  for (const bad of [{ W: 0, H: 100 }, { W: 100, H: 0 }, { W: NaN, H: 100 }, null]) assert.equal(us.subPosAnchorRatio(10, 10, bad), null, JSON.stringify(bad));
  assert.equal(us.subPosAnchorRatio(NaN, 10, f), null);
  assert.equal(us.subPosAnchorRatio(1000, 10, { W: 5, H: 300 }), null, '比例超過 100（影片小到幾個像素）：這次不存');
  assert.deepEqual(us.subPosAnchorPixels({ x: -0.1, b: 1.5 }, f), { cx: -64, bottom: 540 });
  assert.equal(us.subPosAnchorPixels({ x: 0.5, b: 0.1 }, { W: 0, H: 10 }), null);
  assert.equal(us.subPosAnchorPixels({ x: 101, b: 0.1 }, f), null);
  assert.equal(us.subPosAnchorPixels(null, f), null);
  for (const pos of [{ x: 0.5, b: 0.31 }, { x: 0, b: 0 }, { x: 1, b: 1 }, { x: 0.137, b: 0.8823 }]) {
    for (const fr of [{ W: 1247, H: 493 }, { W: 320, H: 180 }]) assert.deepEqual(us.subPosAnchorPixels(pos, { ...fr, area: f.area }), us.subPosPixels(pos, fr), JSON.stringify([pos, fr]));
  }
});

test('subPosClamp（直播不給 minBottom）：框比可停留範圍高 → 底邊貼齊範圍底（離邊 4px）、頂端溢出；比範圍寬 → 水平置中', () => {
  // 視窗 1200×800，影片在 (100,100)–(740,460)：字幕層座標的範圍 left -100、top -100、right 1100、bottom 700
  const o = { W: 640, H: 360, area: { left: -100, top: -100, right: 1100, bottom: 700 } };
  assert.deepEqual(us.subPosClamp({ ...o, boxW: 300, boxH: 900, cx: 320, bottom: 100 }), { cx: 320, bottom: 360 - 700 + 4 }, '底邊＝範圍底＋4');
  assert.deepEqual(us.subPosClamp({ ...o, boxW: 1300, boxH: 50, cx: 10, bottom: 100 }), { cx: 500, bottom: 100 }, '水平置中（範圍正中）');
});

test('subPosAvoidBand：框和控制列帶左右、上下都重疊 → 放到較近的一邊；放不進可停留範圍的那邊不用；兩邊都放不進就不移；左右不重疊、已在帶子上方或整個在播放器下方都不動；黑邊時用播放器底', () => {
  // 影片＝播放器＝640×360，視窗很大：帶子＝播放器底往上 56px（底邊距離 0–56）
  const area = { left: -500, top: -500, right: 1500, bottom: 1500 };
  const base = { W: 640, H: 360, area, boxW: 300, boxH: 60, band: { left: 0, right: 640, bottom: 360 } };
  assert.deepEqual(us.subPosAvoidBand({ ...base, cx: 320, bottom: 40 }), { cx: 320, bottom: 56 }, '離上方近：底邊抬到帶子上緣');
  assert.deepEqual(us.subPosAvoidBand({ ...base, cx: 320, bottom: -30 }), { cx: 320, bottom: -64 }, '離下方近：框頂＝播放器底下 4px');
  assert.deepEqual(us.subPosAvoidBand({ ...base, cx: 320, bottom: 56 }), { cx: 320, bottom: 56 }, '已在帶子上方');
  assert.deepEqual(us.subPosAvoidBand({ ...base, cx: 320, bottom: -60 }), { cx: 320, bottom: -60 }, '整個在播放器下方');
  assert.deepEqual(us.subPosAvoidBand({ ...base, cx: -151, bottom: 10 }), { cx: -151, bottom: 10 }, '在播放器左邊（左右不重疊）');
  assert.deepEqual(us.subPosAvoidBand({ ...base, cx: 791, bottom: 10 }), { cx: 791, bottom: 10 }, '在播放器右邊');
  assert.deepEqual(us.subPosAvoidBand({ ...base, cx: 320, bottom: 10, band: null }), { cx: 320, bottom: 10 }, '沒有帶子（量不到）');
  // 下方放不進（播放器底貼近視窗底）→ 上方
  const lowArea = { left: -500, top: -500, right: 1500, bottom: 380 };
  assert.deepEqual(us.subPosAvoidBand({ ...base, area: lowArea, cx: 320, bottom: -10 }), { cx: 320, bottom: 56 });
  // 上方放不進（播放器底貼近視窗頂：視窗只看得到播放器底下 30px 以上的地方）→ 下方
  const topArea = { left: -500, top: 330, right: 1500, bottom: 1500 };
  assert.deepEqual(us.subPosAvoidBand({ ...base, area: topArea, cx: 320, bottom: 40 }), { cx: 320, bottom: -64 });
  // 兩邊都放不進 → 不移
  const tight = { left: -500, top: 320, right: 1500, bottom: 380 };
  assert.deepEqual(us.subPosAvoidBand({ ...base, area: tight, boxH: 50, cx: 320, bottom: 0 }), { cx: 320, bottom: 0 });
  // 黑邊：播放器底比影片底低 40px（band.bottom 400）→ 帶子是底邊距離 -40–16
  const bars = { ...base, band: { left: -100, right: 740, bottom: 400 } };
  assert.deepEqual(us.subPosAvoidBand({ ...bars, cx: 320, bottom: 10 }), { cx: 320, bottom: 16 });
  assert.deepEqual(us.subPosAvoidBand({ ...bars, cx: 320, bottom: 20 }), { cx: 320, bottom: 20 }, '影片底上方 20px 已在帶子上方');
});

test('subPosPlace：視窗夾限 → 控制列帶避開 → 再夾一次；結果一定在可停留範圍內（框放得下時）；播放器底在視窗頂附近時留在視窗內不避開', () => {
  let seed = 777;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const m = us.SUB_POS_EDGE_PX;
  for (let i = 0; i < 2000; i++) {
    const vw = 400 + rnd() * 2000;
    const vh = 300 + rnd() * 1200;
    const W = 160 + rnd() * vw;
    const H = 90 + rnd() * vh * 0.8;
    const L = (rnd() * 1.4 - 0.2) * vw;
    const T = (rnd() * 1.6 - 0.6) * vh;
    const area = { left: -L, top: -T, right: vw - L, bottom: vh - T };
    const boxW = 50 + rnd() * Math.min(W, vw) * 0.9;
    const boxH = 20 + rnd() * vh * 0.5;
    const band = { left: 0, right: W, bottom: H + (rnd() < 0.3 ? rnd() * 60 : 0) };
    const o = { W, H, area, boxW, boxH, band, cx: (rnd() * 3 - 1) * W, bottom: (rnd() * 4 - 2) * H };
    const p = us.subPosPlace(o);
    const fits = boxH + 2 * m <= vh && boxW + 2 * m <= vw;
    if (!fits) continue;
    const top = H - p.bottom - boxH;   // 框頂（字幕層座標，往下為正）
    assert.ok(top >= area.top + m - 1e-6 && H - p.bottom <= area.bottom - m + 1e-6, JSON.stringify({ o, p }));
    assert.ok(p.cx - boxW / 2 >= area.left + m - 1e-6 && p.cx + boxW / 2 <= area.right - m + 1e-6, JSON.stringify({ o, p }));
  }
  // 4c：播放器底貼近視窗頂（只剩底部 20px 在視窗內），存的位置壓在帶子上 → 留在視窗內
  const o = { W: 640, H: 360, area: { left: -100, top: 340, right: 1100, bottom: 1140 }, boxW: 300, boxH: 60, band: { left: 0, right: 640, bottom: 360 }, cx: 320, bottom: 30 };
  const p = us.subPosPlace(o);
  assert.ok(360 - p.bottom - 60 >= 340 + m - 1e-6, `框頂在視窗內：${JSON.stringify(p)}`);
  assert.deepEqual(p, { cx: 320, bottom: -64 }, '上方放不進、下方放得進 → 下方');
  const o2 = { ...o, area: { left: -100, top: 340, right: 1100, bottom: 400 }, boxH: 40 };
  const p2 = us.subPosPlace(o2);
  assert.ok(360 - p2.bottom - 40 >= 340 + m - 1e-6 && 360 - p2.bottom <= 400 - m + 1e-6, `兩邊都放不進：留在視窗夾限後的位置 ${JSON.stringify(p2)}`);
});

test('subPosFitsY：框在可停留範圍內（上下、離邊 4px）才算放得下', () => {
  const o = { W: 640, H: 360, area: { left: -100, top: -100, right: 1100, bottom: 400 }, boxW: 300, boxH: 60 };
  assert.equal(us.subPosFitsY({ ...o, bottom: 56 }), true);
  assert.equal(us.subPosFitsY({ ...o, bottom: -36 }), true, '底邊剛好離範圍底 4px');
  assert.equal(us.subPosFitsY({ ...o, bottom: -37 }), false, '超出範圍底');
  assert.equal(us.subPosFitsY({ ...o, bottom: 396 }), true, '頂邊剛好離範圍頂 4px');
  assert.equal(us.subPosFitsY({ ...o, bottom: 397 }), false);
  assert.equal(us.subPosFitsY({ ...o, W: 0, bottom: 56 }), false, '量不到');
});

test('subPosFits：上下左右都在可停留範圍內（離邊 4px）才算放得下；預設版面的框寬常數＝92%（同 .stack 的 left:4%;right:4%）', () => {
  assert.equal(us.SUB_STACK_WIDTH_PCT, 92);
  const o = { W: 640, H: 360, area: { left: -100, top: -100, right: 500, bottom: 400 }, boxW: 300, boxH: 60, bottom: 56 };
  assert.equal(us.subPosFits({ ...o, cx: 320 }), true);
  assert.equal(us.subPosFits({ ...o, cx: 346 }), true, '右緣剛好離範圍右 4px');
  assert.equal(us.subPosFits({ ...o, cx: 347 }), false, '超出範圍右');
  assert.equal(us.subPosFits({ ...o, cx: 54 }), true, '左緣剛好離範圍左 4px');
  assert.equal(us.subPosFits({ ...o, cx: 53 }), false);
  assert.equal(us.subPosFits({ ...o, cx: 320, bottom: -37 }), false, '上下也看');
  assert.equal(us.subPosFits({ ...o, cx: NaN }), false);
  assert.equal(us.subPosFits({ ...o, W: 0, cx: 320 }), false, '量不到');
});

test('liveRectVisible：影片完全在視窗外（上、下、左、右）→ false；部分在內 → true；寬高 0 → false', () => {
  const V = [1200, 800];
  assert.equal(us.liveRectVisible({ left: 100, top: 100, right: 740, bottom: 460 }, ...V), true);
  assert.equal(us.liveRectVisible({ left: 100, top: -300, right: 740, bottom: 60 }, ...V), true, '上半捲出');
  for (const r of [{ left: 100, top: -400, right: 740, bottom: -40 }, { left: 100, top: 800, right: 740, bottom: 1160 },
    { left: -700, top: 100, right: -60, bottom: 460 }, { left: 1200, top: 100, right: 1840, bottom: 460 },
    { left: 100, top: 100, right: 100, bottom: 460 }, { left: 100, top: 100, right: 740, bottom: 100 }, null]) {
    assert.equal(us.liveRectVisible(r, ...V), false, JSON.stringify(r));
  }
  assert.equal(us.liveRectVisible({ left: 0, top: 0, right: 10, bottom: 10 }, 0, 0), false, '視窗量不到');
});

test('liveVisibleRatio：影片看得到的部分（再和視窗取交集）占錨點面積的比例——全部、一半、不到 1/4、0、視窗外、退化矩形、量不到', () => {
  const V = [1200, 800];
  const A = { left: 100, top: 100, right: 740, bottom: 460 };   // 640×360
  assert.equal(us.LIVE_MIN_VISIBLE_RATIO, 0.25);
  assert.equal(us.liveVisibleRatio(A, A, ...V), 1, '全部看得到');
  assert.equal(us.liveVisibleRatio({ ...A, top: 280 }, A, ...V), 0.5, '裁切祖先裁掉上半');
  assert.equal(us.liveVisibleRatio({ left: 100, top: -80, right: 740, bottom: 100 }, { left: 100, top: -80, right: 740, bottom: 280 }, ...V), 100 / 360, '上緣捲出視窗：只算視窗內那截');
  assert.equal(us.liveVisibleRatio({ left: 100, top: -300, right: 740, bottom: 60 }, { left: 100, top: -300, right: 740, bottom: 60 }, ...V), 60 / 360, '不到 1/4');
  assert.equal(us.liveVisibleRatio({ left: -500, top: 100, right: 140, bottom: 460 }, { left: -500, top: 100, right: 140, bottom: 460 }, ...V), 140 / 640, '橫向也看');
  assert.equal(us.liveVisibleRatio({ left: 100, top: 50, right: 740, bottom: 140 }, { left: 100, top: -220, right: 740, bottom: 140 }, ...V), 0.25, '剛好 1/4');
  assert.equal(us.liveVisibleRatio({ left: 0, top: 0, right: 2400, bottom: 1600 }, { left: 0, top: 0, right: 2400, bottom: 1600 }, ...V), 0.25, '比視窗大：只算視窗內');
  for (const seen of [{ left: 100, top: -400, right: 740, bottom: -40 }, { left: 100, top: 800, right: 740, bottom: 1160 },
    { left: 1200, top: 100, right: 1840, bottom: 460 }, { left: 100, top: 100, right: 100, bottom: 460 }, { left: 100, top: 100, right: 740, bottom: 100 },
    { left: 100, top: NaN, right: 740, bottom: 460 }, null]) {
    assert.equal(us.liveVisibleRatio(seen, A, ...V), 0, JSON.stringify(seen));
  }
  assert.equal(us.liveVisibleRatio(A, { left: 100, top: 100, right: 100, bottom: 460 }, ...V), 0, '錨點寬 0');
  assert.equal(us.liveVisibleRatio(A, null, ...V), 0, '錨點量不到');
  assert.equal(us.liveVisibleRatio(A, A, 0, 0), 0, '視窗量不到');
  assert.equal(us.liveVisibleRatio(A, { left: 200, top: 200, right: 300, bottom: 300 }, ...V), 1, '最多 1');
});

test('性質（包 4）：放在視窗內任何位置（影片上方、左右、下方；小播放器配大視窗）→ 夾限 → 比例 → 存讀 → 換回像素再夾限，和放開時的位置差 1px 內', () => {
  let seed = 4242;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const key = 'live|www.youtube.com';
  const cases = [];
  for (let i = 0; i < 2000; i++) {
    const vw = 800 + rnd() * 1400;
    const vh = 500 + rnd() * 700;
    const W = 320 + rnd() * (vw - 320);
    const H = W * 9 / 16;
    const L = rnd() * (vw - W);
    const T = (rnd() * 1.4 - 0.4) * vh;
    cases.push({ W, H, area: { left: -L, top: -T, right: vw - L, bottom: vh - T }, boxW: 40 + rnd() * W * 0.9, boxH: 20 + rnd() * 200,
      cx: (rnd() * 2 - 0.5) * vw - L, bottom: H - ((rnd() * 2 - 0.5) * vh - T) });
  }
  // 小播放器 320×180 在 1920×1080 視窗的正中，放在四個角落
  for (const [x, y] of [[0, 0], [1920, 0], [0, 1080], [1920, 1080]]) {
    cases.push({ W: 320, H: 180, area: { left: -800, top: -450, right: 1120, bottom: 630 }, boxW: 200, boxH: 50, cx: x - 800, bottom: 180 - (y - 450) });
  }
  for (const o of cases) {
    const c = us.subPosClamp(o);
    const r = us.subPosAnchorRatio(c.cx, c.bottom, o);
    assert.ok(r, JSON.stringify(o));
    const read = us.readSubPos(us.writeSubPos(undefined, key, r, 1), key);
    assert.deepEqual(read, r, '放得到的位置一定存得回來');
    const px = us.subPosAnchorPixels(read, o);
    const again = us.subPosClamp({ ...o, cx: px.cx, bottom: px.bottom });
    assert.ok(Math.abs(again.cx - c.cx) < 1 && Math.abs(again.bottom - c.bottom) < 1, JSON.stringify({ o, c, px, again }));
  }
});

test('controlsLiftPx：控制列沒出現回 0；出現時抬到把手上緣＋24px（沒把手 30%），最多 80%；stackBottomPx 取設定值與它的較大者', () => {
  assert.equal(us.controlsLiftPx({ pictureH: 900, controlsVisible: false, pictureBottomY: 900, handleTopY: 800 }), 0);
  assert.equal(us.controlsLiftPx({ pictureH: 900, controlsVisible: true, pictureBottomY: 900, handleTopY: 800 }), 124);
  assert.equal(us.controlsLiftPx({ pictureH: 900, controlsVisible: true }), 270);
  assert.equal(us.controlsLiftPx({ pictureH: 900, controlsVisible: true, pictureBottomY: 900, handleTopY: -500 }), 720);
  assert.equal(us.controlsLiftPx(null), 0);
  for (const o of [{ pictureH: 900, bottomPercent: 10, controlsVisible: true, pictureBottomY: 900, handleTopY: 800 },
    { pictureH: 900, bottomPercent: 40, controlsVisible: true, pictureBottomY: 900, handleTopY: 800 }]) {
    assert.equal(us.stackBottomPx(o), Math.max(us.stackBottomPx({ ...o, controlsVisible: false }), us.controlsLiftPx(o)));
  }
});
