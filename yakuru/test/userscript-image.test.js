'use strict';
// 圖片翻譯（第七階段第 2 批）的腳本測試：純邏輯＋在 vm 裡給假的 DOM／GM／計時器／rAF／elementsFromPoint，
// 從 bootLoader() 進入（和真的一樣，所有模組都會啟動）。驗閒置零請求、找圖（含 X 的透明 <img>＋背景兄弟）、
// 按鈕事件不外漏、交件／取件、狀態框、先驗證再換圖（blob → data）、只還原腳本寫入的項目、網站自己改了就不干預、
// 還原零殘留、不記結果、換頁作廢、過期結果丟棄、錯誤訊息、播放器與全螢幕。
// 假 DOM 驗不到真的版面與 elementsFromPoint 的命中規則：那些以真機為準。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SCRIPT = path.join(__dirname, '..', 'userscript', 'translate.user.js');
const SOURCE = fs.readFileSync(SCRIPT, 'utf8');
const us = require(SCRIPT);

const ORIGIN = 'http://127.0.0.1:9123';
const SECRET = 'ef'.repeat(32);
const HOST_ID = 'yakuru-image';
const SUBMIT = '/translate/image/submit';
const POLL = '/translate/image/poll';
const TICKET = 'a'.repeat(24);

// ===========================================================================
// 純邏輯
// ===========================================================================

test('imageBlockOf／imageSettingsView／imageCacheView：沒有 image 區塊＝不知道（預設值）；逐欄驗證；逾時＝timeouts.image＋30 秒；快照來回不變', () => {
  assert.equal(us.imageBlockOf({ general: {} }), null);
  assert.equal(us.imageBlockOf(null), null);
  assert.deepEqual(us.imageBlockOf({ image: { enabled: false, minSize: 200, thinking: true, token: SECRET } }), { enabled: false, minSize: 200, follow: true });
  assert.deepEqual(us.imageBlockOf({ image: { enabled: 'no', minSize: 31 } }), { enabled: true, minSize: 100, follow: true });
  assert.deepEqual(us.imageBlockOf({ image: { minSize: 1001 } }).minSize, 100);
  const unknown = us.imageSettingsView({ general: { targetLang: 'ja' } });
  assert.deepEqual(unknown, { known: false, targetLang: 'ja', uiLang: '', disabledSites: [], enabled: true, minSize: 100, follow: true, timeoutMs: 150000 });
  const v = us.imageSettingsView({ general: { targetLang: 'en', disabledSites: ['a.com'] }, timeouts: { image: 10 }, image: { enabled: false, minSize: 32 } });
  assert.deepEqual(v, { known: true, targetLang: 'en', uiLang: '', disabledSites: ['a.com'], enabled: false, minSize: 32, follow: true, timeoutMs: 40000 });
  // 快照：settingsCacheFrom 帶 image 區塊（不含 thinking、不含通行碼），讀回同一份（快照沒有 timeouts → 預設）
  const s = { token: SECRET, general: { targetLang: 'ko' }, image: { enabled: false, minSize: 300, thinking: true } };
  const cache = us.settingsCacheFrom(s);
  assert.deepEqual(cache.image, { enabled: false, minSize: 300, follow: true });
  assert.ok(!JSON.stringify(cache).includes(SECRET));
  assert.deepEqual(us.imageCacheView(JSON.stringify(cache)), { ...us.imageSettingsView(s), timeoutMs: 150000 });
  assert.equal(us.settingsCacheFrom({ general: {} }).image, null, '伺服器沒有 image 區塊 → null');
  for (const bad of [undefined, '', 'x', '{"schema":2,"image":{"enabled":false}}']) assert.equal(us.imageCacheView(bad).known, false, String(bad));
});

test('isEligibleImageUrl：只收 http(s)、不是 SVG、不超過 4096 字元', () => {
  for (const ok of ['https://a.com/x.png', 'http://a.com/x.jpg?y=1', 'https://pbs.twimg.com/media/Ab?format=jpg&name=small', 'https://a.com/x.svgz']) assert.equal(us.isEligibleImageUrl(ok), true, ok);
  for (const no of ['', 'data:image/png;base64,AAAA', 'blob:https://a.com/1', 'https://a.com/x.svg', 'https://a.com/x.SVG?v=2', 'ftp://a.com/x.png', `https://a.com/${'x'.repeat(4100)}`, null, 'https:///x.png']) {
    assert.equal(us.isEligibleImageUrl(no), false, String(no).slice(0, 40));
  }
});

test('imageRequestUrl：X 只有 pbs.twimg.com/media/ 且 name 是 small／medium 才換 large；900x900、120x120、沒有查詢字串、其他網站一律不改（修訂 4、12）', () => {
  const X = 'https://pbs.twimg.com/media/GabcDEF';
  assert.equal(us.imageRequestUrl(`${X}?format=jpg&name=small`), `${X}?format=jpg&name=large`);
  assert.equal(us.imageRequestUrl(`${X}?format=png&name=medium`), `${X}?format=png&name=large`);
  assert.equal(us.imageRequestUrl(`${X}?name=small&format=jpg`), `${X}?name=large&format=jpg`);
  for (const same of [`${X}?format=jpg&name=900x900`, `${X}?format=jpg&name=120x120`, `${X}?format=jpg&name=large`, `${X}?format=jpg&name=orig`,
    'https://pbs.twimg.com/media/GabcDEF.jpg', `${X}?format=jpg&name=smaller`, 'https://pbs.twimg.com/profile_images/1/x?name=small',
    'https://example.com/media/x?name=small', 'http://pbs.twimg.com/media/GabcDEF?name=small']) {
    assert.equal(us.imageRequestUrl(same), same, same);
  }
});

test('sameImageFile：比網址最後一段；空的或太短的最後一段不算（includes(\'\') 永遠成立的陷阱）', () => {
  assert.equal(us.sameImageFile('url("https://pbs.twimg.com/media/GabcDEF?format=jpg&name=small")', 'https://pbs.twimg.com/media/GabcDEF?format=jpg&name=small'), true);
  assert.equal(us.sameImageFile('url("https://pbs.twimg.com/media/GabcDEF?name=large")', 'https://pbs.twimg.com/media/GabcDEF?name=small'), true, '同一張、尺寸參數不同');
  assert.equal(us.sameImageFile('url("https://a.com/other.jpg")', 'https://a.com/x/photo.jpg'), false);
  assert.equal(us.sameImageFile('url("https://a.com/")', 'https://a.com/'), false, '最後一段是空的');
  assert.equal(us.sameImageFile('url("https://a.com/a.b")', 'https://a.com/a.b'.slice(0, 15)), false, '太短');
  assert.equal(us.sameImageFile('none', 'https://a.com/photo.jpg'), false);
  assert.equal(us.sameImageFile(undefined, 'https://a.com/photo.jpg'), false);
});

test('validateImageResult：形狀正確才收（任何一塊不對、譯圖格式不對整份不收）；空 blocks 合法；沒有 rendered（舊伺服器）→ rendered: null；多出的欄位丟掉', () => {
  const R = { mediaType: 'image/png', base64: 'iVBORw0KGgo=' };
  const ok = { width: 800, height: 600, rendered: { ...R, extra: 1 }, blocks: [{ box: [0, 0, 800, 600], dir: 'v', src: '看板', dst: 'Sign', extra: 1 }, { box: [1.5, 2, 3, 4.5], dir: 'x', src: 'a', dst: 'b' }] };
  assert.deepEqual(us.validateImageResult(ok), { width: 800, height: 600, rendered: R, blocks: [{ box: [0, 0, 800, 600], dir: 'v', dst: 'Sign' }, { box: [1.5, 2, 3, 4.5], dir: 'h', dst: 'b' }] });
  assert.deepEqual(us.validateImageResult({ width: 10, height: 10, blocks: [], rendered: null }), { width: 10, height: 10, blocks: [], rendered: null });
  assert.deepEqual(us.validateImageResult({ width: 10, height: 10, blocks: [{ box: [0, 0, 1, 1], dst: 'x' }] }).rendered, null, '舊伺服器沒有 rendered');
  assert.equal(us.validateImageResult({ width: 10, height: 10, blocks: [], rendered: { mediaType: 'image/jpeg', base64: '/9j/4AAQ' } }).rendered.mediaType, 'image/jpeg');
  const blk = (b) => ({ width: 100, height: 100, blocks: [{ box: [10, 10, 20, 20], dir: 'h', dst: 'x', ...b }] });
  for (const bad of [null, [], { width: 10, height: 10 }, { width: 0, height: 10, blocks: [] }, { width: 10, height: -1, blocks: [] }, { width: 'a', height: 10, blocks: [] },
    { width: 10, height: 10, blocks: Array.from({ length: 201 }, () => ({ box: [0, 0, 1, 1], dst: 'x' })) },
    blk({ box: [20, 10, 10, 20] }), blk({ box: [10, 20, 20, 10] }), blk({ box: [-1, 0, 5, 5] }), blk({ box: [0, 0, 101, 5] }), blk({ box: [0, 0, 5, 101] }),
    blk({ box: [0, 0, 5] }), blk({ box: [0, 0, 5, NaN] }), blk({ box: '0,0,5,5' }), blk({ dst: '' }), blk({ dst: '   ' }), blk({ dst: 5 }), { width: 10, height: 10, blocks: [null] },
    { width: 10, height: 10, blocks: [], rendered: { mediaType: 'image/svg+xml', base64: 'AAAA' } },
    { width: 10, height: 10, blocks: [], rendered: { mediaType: 'image/png', base64: '' } },
    { width: 10, height: 10, blocks: [], rendered: { mediaType: 'image/png', base64: '<script>' } },
    { width: 10, height: 10, blocks: [], rendered: { mediaType: 'image/png', base64: 'A'.repeat(12 * 1024 * 1024 + 4) } },
    { width: 10, height: 10, blocks: [], rendered: 'data:image/png;base64,AAAA' }]) {
    assert.equal(us.validateImageResult(bad), null, JSON.stringify(bad).slice(0, 80));
  }
});

test('imageDensity：檔案寬 ÷ naturalWidth（接近 1 回 1、取小數 3 位；尺寸不明回 1）；cssUrlOf 跳脫引號與反斜線', () => {
  assert.equal(us.imageDensity(800, 800), 1);
  assert.equal(us.imageDensity(803, 800), 1, '差不到 1% 當 1');
  assert.equal(us.imageDensity(1600, 800), 2);
  assert.equal(us.imageDensity(2048, 680), 3.012);
  assert.equal(us.imageDensity(400, 800), 0.5);
  for (const [a, b] of [[0, 800], [800, 0], [NaN, 800], [800, undefined]]) assert.equal(us.imageDensity(a, b), 1);
  assert.equal(us.cssUrlOf('blob:https://a.com/1-2'), 'url("blob:https://a.com/1-2")');
  assert.equal(us.cssUrlOf('a"b\\c\nd'), 'url("a\\"b\\\\cd")');
});

test('imageOutcome：傳輸層錯誤 → 提示鍵；FEATURE_DISABLED（403）先於通行碼判斷；中止 → null', () => {
  const http = (status, code) => ({ kind: 'http', status, code });
  const cases = [
    [{ kind: 'abort' }, null], [{ kind: 'unsupported' }, 'serverOutdated'], [{ kind: 'timeout' }, 'selTimeout'], [{ kind: 'network' }, 'serverDown'], [null, 'serverDown'],
    [http(403, 'FEATURE_DISABLED'), 'imgOff'], [http(401, 'UNAUTHORIZED'), 'badToken'], [http(403, ''), 'badToken'],
    [http(502, 'IMAGE_FETCH_FAILED'), 'imgFetch'], [http(504, 'IMAGE_FETCH_TIMEOUT'), 'imgFetch'], [http(400, 'IMAGE_URL_BLOCKED'), 'imgFetch'],
    [http(413, 'IMAGE_TOO_LARGE'), 'imgTooLarge'], [http(415, 'IMAGE_UNSUPPORTED'), 'imgFormat'], [http(503, 'QUEUE_FULL'), 'selBusy'],
    [http(503, 'ISOLATION_CHECK_FAILED'), 'isolationFailed'], [http(503, 'SHUTTING_DOWN'), 'serverDown'], [http(504, 'TIMEOUT'), 'selTimeout'],
    [http(504, ''), 'selTimeout'], [http(502, 'CLAUDE_EXIT_ERROR'), 'selFailed'], [http(410, 'TICKET_UNKNOWN'), 'selFailed'], [http(400, 'INVALID_REQUEST'), 'selFailed'],
    [http(503, 'IMAGE_RENDER_UNAVAILABLE'), 'imgRenderOff'], [http(502, 'IMAGE_RENDER_FAILED'), 'imgRenderFail'],
  ];
  for (const [err, key] of cases) assert.equal(us.imageOutcome(err), key, JSON.stringify(err));
  // 每個提示鍵三語都有
  for (const key of new Set(cases.map((c) => c[1]).filter(Boolean))) for (const lang of ['zh-TW', 'en', 'ja']) assert.ok(us.MESSAGES[lang][key], `${lang} ${key}`);
  for (const lang of ['zh-TW', 'en', 'ja']) for (const k of ['imgTranslate', 'imgOriginal', 'imgNoText', 'imgWorking', 'imgBlocked']) assert.ok(us.MESSAGES[lang][k], `${lang} ${k}`);
  assert.equal(us.MESSAGES['zh-TW'].imgBlocked, '這個網站不允許顯示譯圖');
  assert.equal(us.MESSAGES['zh-TW'].imgWorking, '翻譯中…');
  assert.equal(us.MESSAGES['zh-TW'].imgFetch, '抓不到這張圖');
  assert.equal(us.MESSAGES['zh-TW'].imgTooLarge, '圖片太大，無法翻譯');
  assert.equal(us.MESSAGES['zh-TW'].imgNoText, '這張圖沒有需要翻譯的文字');
});

test('createTicketTransport：validResult 讓物件結果過關（交件直接 done、取件 done 都用它）；send 的 deadlineMs 只換這一筆的總期限；不傳時字幕行為不變', () => {
  const sent = [];
  const timers = [];
  const make = (opts) => us.createTicketTransport({
    request: (p, body, ms, cb) => { sent.push({ p, body, cb }); return { abort() {} }; },
    setTimer: (fn, ms) => { timers.push(ms); return timers.length; }, clearTimer: () => {},
    submitPath: SUBMIT, pollPath: POLL, resultField: 'result', ...opts,
  });
  const results = [];
  let t = make({ validResult: (v) => v !== null && typeof v === 'object' && !Array.isArray(v) });
  t.send({ url: 'u1' }, { urgent: true, deadlineMs: 5000 }).promise.then((v) => results.push(v));
  assert.equal(timers[0], 5000);
  sent[0].cb({ status: 200, json: { status: 'done', result: { width: 1, height: 1, blocks: [] } }, xCache: 'HIT' });
  t.send({ url: 'u2' }).promise.then((v) => results.push(v));
  assert.equal(timers[1], 10 * 60 * 1000, '沒給 deadlineMs → 原本的總期限');
  sent[1].cb({ status: 202, json: { status: 'pending', ticket: TICKET, pollWaitMs: 1000 } });
  assert.equal(sent[2].p, POLL);
  sent[2].cb({ status: 200, json: { results: [{ ticket: TICKET, status: 'done', result: { width: 2, height: 2, blocks: [] }, cached: false }] } });
  return Promise.resolve().then(() => {
    assert.deepEqual(results, [{ result: { width: 1, height: 1, blocks: [] }, cached: true }, { result: { width: 2, height: 2, blocks: [] }, cached: false }]);
    // 預設 validResult＝Array.isArray：物件結果被當成格式不對（字幕、網頁不受影響）
    sent.length = 0;
    const errs = [];
    t = make({});
    t.send({}).promise.catch((e) => errs.push(e));
    sent[0].cb({ status: 200, json: { status: 'done', result: { width: 1 } } });
    return Promise.resolve().then(() => assert.equal(errs[0].kind, 'http'));
  });
});

// ---- 翻譯畫面這一頁（plans/yakuru-page-capture.md）：純邏輯 ----

test('isBlobImageUrl：只收 blob:http(s)://…、不超過 4096 字元；isEligibleImageUrl 照舊不收 blob', () => {
  for (const ok of ['blob:https://a.com/1-2-3', 'blob:http://localhost:8080/x', 'BLOB:https://a.com/1']) assert.equal(us.isBlobImageUrl(ok), true, ok);
  for (const no of ['', null, 5, 'https://a.com/x.png', 'blob:', 'blob:null/1', 'blob:file:///x', 'data:image/png;base64,AAAA', `blob:https://a.com/${'x'.repeat(4100)}`]) {
    assert.equal(us.isBlobImageUrl(no), false, String(no).slice(0, 40));
  }
  assert.equal(us.isEligibleImageUrl('blob:https://a.com/1'), false);
});

test('pageBgSource：單層 blob 背景、no-repeat、scroll、contain／cover／100% 100%、沒有 padding 與 border 才收；對應成 object-fit／object-position', () => {
  const base = { backgroundImage: 'url("blob:https://comic.example/abc")', backgroundRepeat: 'no-repeat', backgroundAttachment: 'scroll', backgroundSize: 'contain', backgroundPosition: '50% 50%',
    paddingTop: '0px', paddingRight: '0px', paddingBottom: '0px', paddingLeft: '0px', borderTopWidth: '0px', borderRightWidth: '0px', borderBottomWidth: '0px', borderLeftWidth: '0px' };
  assert.deepEqual(us.pageBgSource(base), { url: 'blob:https://comic.example/abc', fit: 'contain', pos: '50% 50%' });
  assert.equal(us.pageBgSource({ ...base, backgroundSize: 'cover' }).fit, 'cover');
  assert.equal(us.pageBgSource({ ...base, backgroundSize: '100% 100%' }).fit, 'fill');
  assert.equal(us.pageBgSource({ ...base, backgroundRepeat: 'no-repeat no-repeat', backgroundPosition: 'center top' }).pos, 'center top');
  assert.equal(us.pageBgSource({ ...base, backgroundImage: "url('blob:https://comic.example/q')" }).url, 'blob:https://comic.example/q');
  for (const [label, patch] of [
    ['網址不是 blob', { backgroundImage: 'url("https://comic.example/a.jpg")' }],
    ['沒有背景', { backgroundImage: 'none' }],
    ['兩層背景', { backgroundImage: 'url("blob:https://comic.example/a"), url("blob:https://comic.example/b")' }],
    ['漸層', { backgroundImage: 'linear-gradient(red, blue)' }],
    ['repeat', { backgroundRepeat: 'repeat' }],
    ['repeat-x', { backgroundRepeat: 'repeat-x' }],
    ['兩層 repeat', { backgroundRepeat: 'no-repeat, no-repeat' }],
    ['fixed', { backgroundAttachment: 'fixed' }],
    ['local', { backgroundAttachment: 'local' }],
    ['auto 大小', { backgroundSize: 'auto' }],
    ['px 大小', { backgroundSize: '300px 400px' }],
    ['兩層位置', { backgroundPosition: '0% 0%, 50% 50%' }],
    ['padding', { paddingLeft: '4px' }],
    ['border', { borderBottomWidth: '1px' }],
  ]) assert.equal(us.pageBgSource({ ...base, ...patch }), null, label);
  assert.equal(us.pageBgSource(null), null);
});

test('pageSigOf／pageSigDiff／pageSigFlat：RGBA 疊白底轉灰階；平均差；一片同色（含全透明）算空白', () => {
  const rgba = (px) => Uint8ClampedArray.from(px.flat());
  const sig = us.pageSigOf(rgba([[255, 255, 255, 255], [0, 0, 0, 255], [255, 0, 0, 255], [0, 0, 0, 0]]));
  assert.deepEqual([...sig], [255, 0, 76, 255], '白、黑、紅（灰階 76）、全透明（疊白底＝白）');
  assert.equal(us.pageSigDiff(Uint8Array.from([0, 10, 20, 30]), Uint8Array.from([0, 10, 20, 30])), 0);
  assert.equal(us.pageSigDiff(Uint8Array.from([0, 10, 20, 30]), Uint8Array.from([4, 6, 20, 34])), 3);
  assert.equal(us.pageSigDiff(Uint8Array.from([1, 2]), Uint8Array.from([1, 2, 3])), Infinity, '長度不同＝不同');
  assert.equal(us.pageSigDiff(null, Uint8Array.from([1])), Infinity);
  assert.equal(us.pageSigFlat(new Uint8Array(1024).fill(255)), true);
  assert.equal(us.pageSigFlat(Uint8Array.from({ length: 1024 }, (_, i) => 250 + (i % 3))), true, '差不到門檻也算一片同色');
  assert.equal(us.pageSigFlat(Uint8Array.from({ length: 1024 }, (_, i) => (i % 7 ? 255 : 0))), false);
  assert.ok(us.PAGE_SIG_TOL > 0 && us.PAGE_SIG_TOL < 32);
  assert.equal(us.PAGE_SIG_MS, 500);
  assert.equal(us.PAGE_SIG_SIDE, 32);
});

test('pageScaleDims：單邊 ≤ 4096、總像素 ≤ 12M（同伺服器 render 上限）；等比例縮；不放大', () => {
  assert.deepEqual(us.pageScaleDims(1600, 2400), { w: 1600, h: 2400 });
  assert.deepEqual(us.pageScaleDims(8192, 2048), { w: 4096, h: 1024 });
  const big = us.pageScaleDims(4000, 4000);
  assert.ok(big.w * big.h <= 12000000 && big.w <= 4096 && big.h <= 4096, JSON.stringify(big));
  assert.ok(Math.abs(big.w - big.h) <= 1);
  const tall = us.pageScaleDims(1000, 20000);
  assert.ok(tall.h <= 4096 && tall.w >= 1 && Math.abs(tall.w / tall.h - 0.05) < 0.01, JSON.stringify(tall));
  assert.deepEqual(us.pageScaleDims(0, 100), null);
  assert.deepEqual(us.pageScaleDims(NaN, 100), null);
  const render = require('../image-render');
  assert.equal(us.PAGE_MAX_SIDE, render.MAX_RENDER_SIDE, '同伺服器 render 的單邊上限');
  assert.equal(us.PAGE_MAX_PIXELS, render.MAX_RENDER_PIXELS, '同伺服器 render 的總像素上限');
  assert.equal(us.PAGE_MAX_BYTES, require('../image-fetch').DEFAULT_MAX_BYTES, '內容上限同伺服器的下載上限');
});

test('pageVisibleArea／pageGridPoints／pagePick：只算視窗裡的面積；5×5 格點；最小尺寸＋看得到至少視窗 10%；照面積由大到小取前 4 個', () => {
  assert.equal(us.pageVisibleArea({ left: -100, top: 0, right: 100, bottom: 50 }, 1200, 800), 5000);
  assert.equal(us.pageVisibleArea({ left: 1300, top: 0, right: 1400, bottom: 50 }, 1200, 800), 0);
  const pts = us.pageGridPoints(1000, 500);
  assert.equal(pts.length, 25);
  assert.deepEqual(pts[0], { x: 100, y: 50 });
  assert.deepEqual(pts[24], { x: 900, y: 450 });
  const r = (l, t, w, h) => ({ left: l, top: t, right: l + w, bottom: t + h, width: w, height: h });
  const c = (name, rect) => ({ name, rect });
  const picks = us.pagePick([
    c('small-view', r(0, 0, 200, 300)),          // 60000 < 96000（視窗 1200×800 的 10%）
    c('a', r(0, 0, 400, 600)),
    c('b', r(400, 0, 500, 800)),
    c('c', r(0, 0, 1200, 800)),
    c('d', r(100, 100, 300, 400)),
    c('e', r(850, 0, 350, 800)),
    c('thin', r(0, 0, 1200, 90)),                // 寬夠但高度不到最小尺寸 100
    c('offscreen', r(0, 900, 800, 800)),
  ], 1200, 800, 100);
  assert.deepEqual(picks.map((p) => p.name), ['c', 'b', 'e', 'a'], '面積由大到小、最多 4 個');
  assert.equal(picks[0].area, 960000);
  assert.equal(us.PAGE_MAX_ITEMS, 4);
  assert.equal(us.PAGE_MIN_VIEW, 0.1);
  assert.equal(us.pagePick([c('a', r(0, 0, 400, 600)), c('b', r(0, 0, 500, 800))], 1200, 800, 100, 1).length, 1, 'limit');
});

test('bytesToBase64：和 Buffer 的 base64 相同（含超過一個分段的長度）；pageKeyMatch：只認 Alt+P（不帶 Ctrl／Shift／Meta）', () => {
  for (const n of [0, 1, 2, 3, 100, 0x8000 + 7]) {
    const u8 = Uint8Array.from({ length: n }, (_, i) => (i * 37 + 11) & 255);
    assert.equal(us.bytesToBase64(u8), Buffer.from(u8).toString('base64'), String(n));
  }
  const k = (o) => ({ altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, code: 'KeyP', key: 'p', ...o });
  assert.equal(us.pageKeyMatch(k()), true);
  assert.equal(us.pageKeyMatch(k({ key: 'π' })), true, 'Mac 的 Option+P：看 code');
  assert.equal(us.pageKeyMatch(k({ code: '', key: 'P' })), true);
  for (const bad of [k({ altKey: false }), k({ ctrlKey: true }), k({ shiftKey: true }), k({ metaKey: true }), k({ code: 'KeyA', key: 'a' }), null]) {
    assert.equal(us.pageKeyMatch(bad), false, JSON.stringify(bad));
  }
});

// ===========================================================================
// 假環境（從反白翻譯測試的假 DOM 簡化而來，加上 rAF、elementsFromPoint、事件的 stopPropagation）
// ===========================================================================

function makeTarget(obj) {
  obj.ls = [];
  obj.addEventListener = function add(type, fn, opts) {
    const capture = opts === true || !!(opts && opts.capture);
    this.ls.push({ type, fn, capture });
  };
  obj.removeEventListener = function rm(type, fn, opts) {
    const capture = opts === true || !!(opts && opts.capture);
    this.ls = this.ls.filter((l) => !(l.type === type && l.fn === fn && l.capture === capture));
  };
  obj.count = function count(type) { return this.ls.filter((l) => l.type === type).length; };
  return obj;
}

function makeDom() {
  // decode：驗證譯圖網址用（預設成功；測試可換成依網址失敗或一直不回）；probes 記下每個驗證用的 <img>
  // ctx2d：設成 null → canvas.getContext('2d') 回 null；drawThrows：drawImage 拋錯（模擬 context 掉了）
  // 翻譯畫面這一頁（讀像素）：每個 canvas／圖的內容用 content（字串）代表，tainted＝被跨來源圖污染；畫到別的 canvas 會帶過去。
  // getImageData 依 content 產生固定的像素（'blank'＝全白）；contexts 記下每一次 getContext 的 canvas（驗不碰網頁的 canvas）；
  // jpegSize(q, canvas)：toBlob 回的大小（預設 50000）；images：背景圖用獨立 <img> 載入時，依網址給 { w, h, content } 或 { fail: true }
  const ctl = { layout: null, decode: null, probes: [], ctx2d: undefined, drawThrows: false, contexts: [], jpegSize: () => 50000, toBlobs: [], images: {} };
  // 分頁畫面（plans/yakuru-tab-capture.md）：<video> 的 requestVideoFrameCallback 記在 vfc（noVfc＝沒有這個 API）；
  // frameSize(video) 回影片畫面的 { w, h }；frameDraw(video, 參數) 決定畫到 canvas 上的內容（沒設＝'video'）；videos 記下建過的 <video>
  Object.assign(ctl, { vfc: [], noVfc: false, frameSize: null, frameDraw: null, frameTaint: false, videos: [] });
  ctl.decode = (el) => {
    const im = ctl.images[el.getAttribute('src')];
    if (!im) return Promise.resolve();
    if (im.fail) return Promise.reject(new Error('decode'));
    Object.assign(el, { naturalWidth: im.w, naturalHeight: im.h, content: im.content });
    return Promise.resolve();
  };
  const securityError = () => Object.assign(new Error('tainted'), { name: 'SecurityError' });
  // content → RGBA（同一個 content 每次相同；不同的 content 差很多）
  const pixels = (content, n) => {
    if (typeof content === 'function') return content(n);   // 測試自己給像素（局部改動）
    const out = new Uint8ClampedArray(n * 4);
    let seed = 0;
    for (const ch of String(content)) seed = (seed * 31 + ch.charCodeAt(0)) % 9973;
    for (let i = 0; i < n; i++) {
      const v = content === 'blank' ? 255 : (i * 37 + seed * 7) % 256;
      out.set([v, v, v, 255], i * 4);
    }
    return out;
  };
  class Node {
    constructor(type) { this.nodeType = type; this.parentNode = null; this.childNodes = []; makeTarget(this); }
    get isConnected() {
      let n = this;
      while (n) { if (n.isRoot) return true; n = n.parentNode || n.host || null; }
      return false;
    }
    get nextSibling() { const p = this.parentNode; return p ? p.childNodes[p.childNodes.indexOf(this) + 1] || null : null; }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
    contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }
  }
  class Text extends Node {
    constructor(v) { super(3); this._v = String(v); }
    get nodeValue() { return this._v; }
    set nodeValue(v) { this._v = String(v); }
    get data() { return this._v; }
    get textContent() { return this._v; }
  }
  class ClassList {
    constructor() { this.set = new Set(); }
    add(...c) { for (const x of c) this.set.add(x); }
    remove(...c) { for (const x of c) this.set.delete(x); }
    contains(c) { return this.set.has(c); }
    toString() { return [...this.set].join(' '); }
  }
  class Style {
    constructor() { this.props = {}; this.prio = {}; }
    setProperty(k, v, p) { this.props[k] = String(v); if (p) this.prio[k] = p; else delete this.prio[k]; }
    getPropertyValue(k) { return this.props[k] || ''; }
    getPropertyPriority(k) { return this.prio[k] || ''; }
    removeProperty(k) { delete this.props[k]; delete this.prio[k]; }
  }
  class El extends Node {
    constructor(tag) {
      super(1);
      this.tagName = String(tag).toUpperCase();
      this.attrs = {};
      this.classList = new ClassList();
      this.style = new Style();
      this.css = {};
      this.rect = { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 };
      this.shadowRoot = null;
      this.host = null;
      if (this.tagName === 'CANVAS') { this.width = 300; this.height = 150; this.ops = []; }
      if (this.tagName === 'VIDEO') { this.srcObject = null; ctl.videos.push(this); }
    }
    // 假的 <video>（分頁畫面用）：播放、影片畫面大小、新畫面的通知
    play() { this.playing = true; return Promise.resolve(); }
    pause() { this.playing = false; }
    get videoWidth() { const f = this.srcObject && ctl.frameSize ? ctl.frameSize(this) : null; return f ? f.w : 0; }
    get videoHeight() { const f = this.srcObject && ctl.frameSize ? ctl.frameSize(this) : null; return f ? f.h : 0; }
    get requestVideoFrameCallback() {
      if (this.tagName !== 'VIDEO' || ctl.noVfc) return undefined;
      return (cb) => { ctl.vfc.push({ video: this, cb }); return ctl.vfc.length; };
    }
    // 假的 2D context：記下 clearRect／drawImage（drawImage 連同當下的 canvas 寬高）
    getContext(kind) {
      if (this.tagName !== 'CANVAS' || kind !== '2d' || ctl.ctx2d === null) return null;
      ctl.contexts.push(this);
      const c = this;
      if (!this.ctx) {
        this.ctx = {
          clearRect: (...a) => { c.ops.push(['clear', ...a]); },
          drawImage: (b, ...a) => {
            if (ctl.drawThrows) throw new Error('context lost');
            if (b && b.tagName === 'VIDEO') {   // 分頁畫面：內容由測試的 frameDraw 決定（不會被污染）
              c.drawn = b;
              c.ops.push(['video', c.width, c.height, ...a]);
              c.content = ctl.frameDraw ? ctl.frameDraw(b, a) : 'video';
              if (ctl.frameTaint) c.tainted = true;   // 模擬瀏覽器不給讀分頁畫面
              return;
            }
            c.drawn = b;
            c.ops.push(['draw', c.width, c.height, ...a]);
            c.content = b.content === undefined ? 'img' : b.content;
            if (b.tainted) c.tainted = true;
          },
          fillRect: () => {},
          getImageData: (x, y, w, h) => {
            if (c.tainted) throw securityError();
            return { data: pixels(c.content === undefined ? 'blank' : c.content, w * h) };
          },
        };
      }
      return this.ctx;
    }
    toBlob(cb, type, q) {
      if (this.tainted) throw securityError();
      const size = ctl.jpegSize(q, this);
      const bytes = Uint8Array.from(Buffer.from(`JPEG:${this.content}:${q}`));
      ctl.toBlobs.push({ canvas: this, type, q, w: this.width, h: this.height, size });
      Promise.resolve().then(() => cb({ size, type, arrayBuffer: () => Promise.resolve(bytes.buffer.slice(0)) }));
    }
    get children() { return this.childNodes.filter((n) => n.nodeType === 1); }
    get previousElementSibling() {
      const p = this.parentNode;
      if (!p) return null;
      const kids = p.children;
      return kids[kids.indexOf(this) - 1] || null;
    }
    get id() { return this.attrs.id || ''; }
    set id(v) { this.attrs.id = String(v); }
    get src() { return this.attrs.src || ''; }
    get className() { return this.classList.toString(); }
    set className(v) { this.classList.set = new Set(String(v).split(/\s+/).filter(Boolean)); }
    setAttribute(k, v) { if (k === 'class') this.className = v; else this.attrs[k] = String(v); }
    getAttribute(k) {
      if (k === 'class') return this.classList.set.size ? this.className : null;
      return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null;
    }
    removeAttribute(k) { delete this.attrs[k]; }
    hasAttribute(k) { return this.getAttribute(k) !== null; }
    get isContentEditable() { return false; }
    insertBefore(c, ref) {
      if (c.parentNode) c.parentNode.removeChild(c);
      const i = ref ? this.childNodes.indexOf(ref) : -1;
      if (i === -1) this.childNodes.push(c); else this.childNodes.splice(i, 0, c);
      c.parentNode = this;
      return c;
    }
    appendChild(c) { return this.insertBefore(c, null); }
    removeChild(c) {
      const i = this.childNodes.indexOf(c);
      if (i !== -1) { this.childNodes.splice(i, 1); c.parentNode = null; }
      return c;
    }
    get textContent() { return this.childNodes.map((c) => c.textContent).join(''); }
    set textContent(v) {
      for (const c of this.childNodes) c.parentNode = null;
      this.childNodes = [];
      if (String(v) !== '') { const t = new Text(v); t.parentNode = this; this.childNodes.push(t); }
    }
    attachShadow(opts) {
      const r = new El('#shadow-root');
      r.nodeType = 11;
      r.host = this;
      this.shadowRoot = opts.mode === 'open' ? r : null;
      this._shadow = r;
      this._shadowMode = opts.mode;
      return r;
    }
    // 譯文塊的大小：ctl.layout 有設才照模擬排版量（排版測試），沒設＝0（所有塊都當放得下）
    getBoundingClientRect() {
      const m = ctl.layout && ctl.layout(this);
      return m ? { ...this.rect, width: m.w, height: m.h } : { ...this.rect };
    }
    checkVisibility() { return this.visible !== false; }   // 測試可設 visible = false（祖先藏起來、透明）
    decode() { ctl.probes.push(this); return ctl.decode(this); }
    focus() {}
    matches() { return false; }
    *descendants() { for (const c of this.childNodes) if (c.nodeType === 1) { yield c; yield* c.descendants(); } }
    querySelectorAll() { return []; }
    querySelector() { return null; }
  }
  const html = new El('html');
  html.isRoot = true;
  const head = new El('head');
  const body = new El('body');
  html.appendChild(head);
  html.appendChild(body);
  const document = makeTarget({
    nodeType: 9, documentElement: html, head, body, readyState: 'complete', fullscreenElement: null, activeElement: body,
    createElement: (t) => new El(t),
    createTextNode: (v) => new Text(v),
    getElementById: (id) => [...html.descendants()].find((e) => e.id === id) || null,
    querySelector: () => null,
    // 只認「標籤名, 標籤名」這種選擇器（翻譯畫面這一頁列舉 canvas／img 用），其他照舊回空
    querySelectorAll: (sel) => {
      if (!/^[a-z]+(\s*,\s*[a-z]+)*$/i.test(String(sel))) return [];
      const tags = String(sel).split(',').map((x) => x.trim().toLowerCase());
      return [...html.descendants()].filter((e) => tags.includes(String(e.tagName).toLowerCase()));
    },
  });
  return { El, Text, html, head, body, document, ctl };
}

function makeClock() {
  let id = 1;
  const timers = new Map();
  return {
    timers,
    setTimeout: (fn, ms) => { const h = id++; timers.set(h, { fn, ms: Number(ms) || 0 }); return h; },
    clearTimeout: (h) => { timers.delete(h); },
    runTimers(maxMs = Infinity) {
      const list = [...timers.entries()].filter(([, t]) => t.ms <= maxMs);
      for (const [h] of list) timers.delete(h);
      for (const [, t] of list) t.fn();
      return list.length;
    },
  };
}

const flush = () => new Promise((r) => setImmediate(r));
async function settle(env, rounds = 4) {
  for (let i = 0; i < rounds; i++) { await flush(); env.clock.runTimers(0); }
}

const GM_PARAMS = ['GM_xmlhttpRequest', 'GM_getValue', 'GM_setValue', 'GM_registerMenuCommand', 'GM_info', 'unsafeWindow', '__IMT_LOADER__'];

// bitmap：true＝提供 createImageBitmap（呼叫 env.makeBitmap，預設回 800×600 的假 bitmap、記在 env.bitmaps）；dpr＝devicePixelRatio
// fakeNow：true＝performance.now() 回 env.t（測試自己推時間；canvas 的取樣間隔用）
// media：navigator.mediaDevices（分頁畫面的測試給假的 getDisplayMedia；沒給＝沒有這個 API）
// restrict：true＝提供 RestrictionTarget（只拍某個元素；plans/yakuru-tab-element-capture.md）。fromElement 記在 env.lims.from，
// 行為看 env.scr.fromMode：'ok'（預設，回 { __el }）｜'reject'｜'hang'（一直不回）
function makeEnv({ href = 'https://example.com/gallery', gmStore = {}, iframe = false, bitmap = false, dpr, fakeNow = false, media, restrict = false } = {}) {
  const dom = makeDom();
  const clock = makeClock();
  const logs = [];
  const requests = [];
  const reads = {};
  const u = new URL(href);
  const loc = { href, origin: u.origin, protocol: u.protocol, hostname: u.hostname, pathname: u.pathname, search: u.search };
  const env = { rafq: [], at: () => [], bitmaps: [], bitmapArgs: [], mos: [], menu: [], t: 0 };
  env.makeBitmap = () => Promise.resolve(fakeBitmap(env));
  const win = makeTarget({ innerHeight: 800, innerWidth: 1200 });
  if (dpr !== undefined) win.devicePixelRatio = dpr;
  // iframe：true＝跨網域框架（讀不到最上層）；'same-large'／'same-small'＝和最上層同源、佔最上層 1200×800 視窗一半以上／不到一半（A126）
  win.top = !iframe ? win : (iframe === 'same-large' || iframe === 'same-small')
    ? { location: { origin: u.origin }, innerWidth: 1200, innerHeight: 800, postMessage() {}, document: { documentElement: { getAttribute: () => null } } } : {};
  if (iframe === 'same-small') { win.innerWidth = 300; win.innerHeight = 150; }
  win.self = win;
  win.open = () => null;
  win.getSelection = () => ({ isCollapsed: true, rangeCount: 0, toString: () => '' });
  dom.document.elementsFromPoint = (x, y) => env.at(x, y);
  // MutationObserver：記下每個實例（回呼、看哪個節點、選項、還在不在看），測試可以手動觸發
  class MO {
    constructor(cb) { this.cb = cb; this.on = false; env.mos.push(this); }
    observe(target, opts) { this.target = target; this.opts = opts; this.on = true; }
    disconnect() { this.on = false; }
    takeRecords() { return []; }
  }
  // blob：記下建了哪些、收回了哪些
  const blobs = { created: [], revoked: [], types: [] };
  class FakeBlob { constructor(parts, opts) { this.size = parts.reduce((n, p) => n + p.length, 0); this.type = (opts && opts.type) || ''; } }
  class FakeURL extends URL {
    static createObjectURL(b) { const u = `blob:https://example.com/${blobs.created.length + 1}`; blobs.created.push(u); blobs.types.push(b.type); return u; }
    static revokeObjectURL(u) { blobs.revoked.push(u); }
  }
  class IO { observe() {} unobserve() {} disconnect() {} }
  const ctx = {
    console: { info: (...a) => logs.push(a), log: () => {}, warn: () => {}, error: () => {} },
    performance: fakeNow ? { now: () => env.t } : performance, URL: FakeURL, Blob: FakeBlob, atob, btoa, Response, TextDecoder, TextEncoder, Promise, Math, JSON,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    requestAnimationFrame: (fn) => { env.rafq.push(fn); return env.rafq.length; },
    cancelAnimationFrame: () => {},
    MutationObserver: MO,
    IntersectionObserver: IO,
    ResizeObserver: class { observe() {} disconnect() {} },
    Element: dom.El,
    // 行內的 isolation 蓋過 css（被測程式寫的是行內樣式；替身判斷堆疊環境也讀這裡）
    getComputedStyle: (el) => ({
      display: 'block', visibility: 'visible', contentVisibility: 'visible', fontSize: '16px', lineHeight: '24px',
      overflowX: 'visible', overflowY: 'visible', opacity: '1', objectFit: 'fill', objectPosition: '50% 50%', backgroundImage: 'none', backgroundSize: 'auto', backgroundPosition: '0% 0%',
      backgroundColor: 'rgba(0, 0, 0, 0)', ...(env.cssAll || {}), ...(el.css || {}),
      ...(el.style && el.style.props && el.style.props.isolation ? { isolation: el.style.props.isolation } : {}),
    }),
    location: loc,
    navigator: media ? { language: 'en-US', mediaDevices: media } : { language: 'en-US' },
    document: dom.document,
    window: win,
    queueMicrotask,
  };
  if (bitmap) ctx.createImageBitmap = (b) => { env.bitmapArgs.push(b); return env.makeBitmap(b); };
  env.lims = { from: [], to: [] };
  if (restrict) {
    ctx.RestrictionTarget = {
      fromElement(el) {
        env.lims.from.push(el);
        const m = (env.scr && env.scr.fromMode) || 'ok';
        if (m === 'hang') return new Promise(() => {});
        if (m === 'reject') return Promise.reject(Object.assign(new Error('x'), { name: 'NotSupportedError' }));
        return Promise.resolve({ __el: el });
      },
    };
  }
  const gm = {
    GM_getValue: (k, d) => { reads[k] = (reads[k] || 0) + 1; return k in gmStore ? gmStore[k] : d; },
    GM_setValue: (k, v) => { gmStore[k] = v; },
    GM_registerMenuCommand: (label, fn) => { env.menu.push({ label, fn }); },
    GM_xmlhttpRequest: (opts) => {
      const rec = { opts, path: new URL(opts.url).pathname, aborted: false, replied: false, body: opts.data ? JSON.parse(opts.data) : undefined };
      requests.push(rec);
      return { abort: () => { rec.aborted = true; if (opts.onabort) opts.onabort({}); } };
    },
  };
  vm.createContext(ctx);
  const run = vm.runInContext(`(function (${GM_PARAMS.join(', ')}) {\n${SOURCE}\n})`, ctx, { filename: 'translate.user.js' });
  run(gm.GM_xmlhttpRequest, gm.GM_getValue, gm.GM_setValue, gm.GM_registerMenuCommand, undefined, win, undefined);
  const diags = () => logs.filter((a) => a[0] === '[yakuru:diag]').map((a) => ({ event: a[2], data: JSON.parse(a[3]) }));
  const by = (e) => diags().filter((d) => d.event === e).map((d) => d.data);
  return Object.assign(env, { ctx, win, dom, clock, logs, diags, by, requests, reads, gmStore, loc, blobs, probes: dom.ctl.probes });
}

function fakeBitmap(env, width = 800, height = 600) {
  const b = { width, height, closed: false, close() { this.closed = true; } };
  env.bitmaps.push(b);
  return b;
}

function reply(rec, status, json, headers = '') {
  rec.replied = true;
  rec.opts.onload({ status, responseText: JSON.stringify(json), responseHeaders: headers });
}

// 事件傳遞：目標 → 祖先（shadow root 之後接宿主）→ document → window；先捕獲再冒泡；stopPropagation 之後不再往下傳
function dispatch(env, target, type, init = {}) {
  const p = [];
  for (let n = target; n; n = n.parentNode || n.host || null) p.push(n);
  if (p[p.length - 1] === env.dom.html) p.push(env.dom.document);
  if (p[p.length - 1] === env.dom.document) p.push(env.win);
  let stopped = false;
  const ev = {
    type, isTrusted: true, button: 0, buttons: 0, clientX: 0, clientY: 0, ...init, target, defaultPrevented: false, reached: [],
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { stopped = true; this.stopped = true; },
    composedPath: () => p.slice(),
  };
  for (let i = p.length - 1; i >= 0 && !stopped; i--) for (const l of [...p[i].ls]) if (l.type === type && l.capture) { ev.reached.push(p[i]); l.fn(ev); }
  for (let i = 0; i < p.length && !stopped; i++) for (const l of [...p[i].ls]) if (l.type === type && !l.capture) { ev.reached.push(p[i]); l.fn(ev); }
  return ev;
}

const frame = (env) => { const q = env.rafq.splice(0); for (const f of q) f(); };
const paired = (extra = {}) => ({ serverOrigin: ORIGIN, token: SECRET, uiLang: 'en', ...extra });
const SETTINGS = (patch = {}) => ({
  settings: {
    token: SECRET,
    general: { targetLang: 'zh-TW', uiLang: 'en', displayMode: 'dual', disabledSites: [], ...(patch.general || {}) },
    timeouts: { image: 120, ...(patch.timeouts || {}) },
    image: { enabled: true, minSize: 100, thinking: false, ...(patch.image || {}) },
    ...(patch.top || {}),
  },
  meta: {},
});
const X_URL = 'https://pbs.twimg.com/media/GabcDEF?format=jpg&name=small';
const PLAIN = 'https://upload.example.org/photo-1.jpg';

function rectAt(left, top, width, height) { return { left, top, width, height, right: left + width, bottom: top + height }; }
function addImg(env, { url = PLAIN, rect = rectAt(100, 100, 400, 300), css = {}, nw = 400, nh = 300, parent = env.dom.body, complete = true } = {}) {
  const img = env.dom.document.createElement('img');
  img.setAttribute('src', url);
  Object.assign(img, { complete, naturalWidth: nw, naturalHeight: nh, currentSrc: url, rect, css });
  parent.appendChild(img);
  return img;
}
// X 的推文照片：<div 背景圖>＋<img 透明>，上面蓋一個透明的 <a>
function addX(env, { url = X_URL, rect = rectAt(100, 100, 300, 300), size = 'cover', pos = '50% 50%' } = {}) {
  const wrap = env.dom.document.createElement('div');
  const bg = env.dom.document.createElement('div');
  bg.rect = rect;
  bg.css = { backgroundImage: `url("${url}")`, backgroundSize: size, backgroundPosition: pos };
  wrap.appendChild(bg);
  env.dom.body.appendChild(wrap);
  const img = addImg(env, { url, rect, css: { opacity: '0', objectFit: 'fill' }, parent: wrap });
  const a = env.dom.document.createElement('a');
  a.rect = rect;
  env.dom.body.appendChild(a);
  return { img, bg, a };
}
const host = (env) => env.dom.document.getElementById(HOST_ID);
const kids = (env) => (host(env) ? host(env)._shadow.children : []);
const part = (env, cls) => kids(env).filter((c) => c.classList.contains(cls));
// 看得到的按鈕優先（翻好、游標移開的那張按鈕是藏著的）
const btn = (env) => { const all = part(env, 'btn'); return all.filter((b) => !b.classList.contains('off')).pop() || all[0] || null; };
const shown = (el) => !!el && !el.classList.contains('off');
const live = (env, p) => env.requests.filter((r) => r.path === p && !r.replied && !r.aborted);
const last = (env, p) => { const l = live(env, p); return l[l.length - 1]; };

// 游標移到 el 上（e.target＝el），推進一格
function hover(env, el, init = {}) {
  dispatch(env, el, 'pointermove', { clientX: 150, clientY: 150, ...init });
  frame(env);
}
// 游標移到空白處（elementsFromPoint 只有 body），推進一格、跑完 150ms 緩衝
function leave(env) {
  env.at = () => [env.dom.body, env.dom.html];
  dispatch(env, env.dom.body, 'pointermove', { clientX: 1000, clientY: 700 });
  frame(env);
  env.clock.runTimers(150);
  frame(env);
}
function clickBtn(env, init = {}) {
  const b = btn(env);
  return ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].map((t) => dispatch(env, b, t, init));
}
// 點「譯」→ 回設定 → 回傳交件那一筆
async function trigger(env, settings = SETTINGS()) {
  clickBtn(env);
  reply(last(env, '/api/settings'), 200, settings);
  await settle(env);
  return last(env, SUBMIT);
}
const RESULT = {
  width: 800, height: 600, rendered: { mediaType: 'image/png', base64: 'iVBORw0KGgoAAAANSUhEUg==' },
  blocks: [{ box: [80, 60, 400, 120], dir: 'h', src: '看板', dst: '<img src=x onerror=alert(1)>Shop' }, { box: [600, 0, 680, 600], dir: 'v', src: '縦書き', dst: '直排譯文' }],
};
async function done(env, rec, result = RESULT, cached = false) {
  reply(rec, 200, { status: 'done', result }, cached ? 'X-Cache: HIT' : 'X-Cache: MISS');
  await settle(env);
  frame(env);
}
const status = (env) => part(env, 'st')[0] || null;

// ===========================================================================
// 瀏覽器段
// ===========================================================================

test('閒置：模組啟動、只聽 pointermove／popstate／fullscreenchange；0 請求、通行碼讀 0 次、沒有計時器、沒有宿主、沒有在跑的 rAF', async () => {
  const env = makeEnv({ gmStore: paired() });
  assert.deepEqual(env.by('img-init'), [{ enabled: true, known: false, minSize: 100 }]);
  assert.ok(env.win.ls.some((l) => l.type === 'pointermove' && l.capture));
  assert.equal(env.win.count('popstate') >= 1, true);
  assert.equal(env.dom.document.count('fullscreenchange') >= 1, true);
  await settle(env);
  assert.equal(host(env), null);
  assert.equal(env.requests.length, 0);
  assert.equal(env.reads.token || 0, 0);
  assert.equal(env.clock.timers.size, 0);
  assert.equal(env.rafq.length, 0);
  // 游標在沒有圖的地方動：推一格就停，不掛宿主、不排計時器、不再要下一格
  leave(env);
  assert.equal(host(env), null);
  assert.equal(env.rafq.length, 0);
  assert.equal(env.clock.timers.size, 0);
  assert.deepEqual(env.by('img-error'), []);
});

test('設定頁、跨網域 iframe、同源但不到最上層一半的 iframe：不啟動圖片翻譯', () => {
  const s = makeEnv({ href: `${ORIGIN}/settings`, gmStore: paired() });
  assert.deepEqual(s.by('img-init'), []);
  for (const iframe of [true, 'same-small']) {
    const f = makeEnv({ gmStore: paired(), iframe });
    assert.deepEqual(f.by('img-init'), [], `${iframe}：最上層視窗與同源大框架以外不啟動（修訂 11、A126）`);
    assert.ok(!f.win.ls.some((l) => l.type === 'pointermove'));
    assert.equal(f.requests.length, 0);
  }
});

test('A126 同源而且佔最上層一半以上的 iframe：圖片翻譯照常啟動——移到圖上出「譯」按鈕；閒置 0 請求', async () => {
  const env = makeEnv({ gmStore: paired(), iframe: 'same-large' });
  assert.equal(env.by('img-init').length, 1);
  hover(env, addImg(env));
  assert.ok(shown(btn(env)), '出按鈕');
  await settle(env);
  assert.equal(env.requests.length, 0);
  assert.equal(env.reads.token || 0, 0);
});

test('找圖：一般 <img> 出紫色按鈕（右上角）；太小、SVG、還沒載完、data: 網址、看不到的都不出；拖曳選取中不出', () => {
  const env = makeEnv({ gmStore: paired() });
  const img = addImg(env);
  hover(env, img);
  assert.ok(host(env), '宿主延到第一次要出按鈕才掛');
  assert.equal(host(env).parentNode, env.dom.html, '宿主掛在 documentElement，不改網頁 DOM');
  assert.equal(host(env)._shadowMode, 'closed');
  assert.equal(host(env).style.props['z-index'], '2147483645', '在懸浮球與反白浮層（2147483647）之下');
  const b = btn(env);
  assert.ok(shown(b));
  assert.equal(b.textContent, 'T');
  assert.equal(b.getAttribute('title'), 'Translate this image');
  assert.equal(b.getAttribute('tabindex'), null, '不能用 Tab 聚焦（焦點不落到宿主）');
  assert.equal(b.style.props.left, `${500 - 32}px`);
  assert.equal(b.style.props.top, '106px');
  for (const [label, opts] of [
    ['太小', { rect: rectAt(0, 0, 99, 300) }], ['太矮', { rect: rectAt(0, 0, 300, 99) }], ['SVG', { url: 'https://a.com/x.svg' }],
    ['還沒載完', { complete: false }], ['data:', { url: 'data:image/png;base64,AAAA' }], ['寬是 0', { nw: 0 }],
    ['display:none', { css: { display: 'none' } }], ['visibility:hidden', { css: { visibility: 'hidden' } }], ['透明、沒有背景兄弟', { css: { opacity: '0' } }],
  ]) {
    const e2 = makeEnv({ gmStore: paired() });
    hover(e2, addImg(e2, opts));
    assert.equal(btn(e2), null, label);
  }
  const e3 = makeEnv({ gmStore: paired() });
  hover(e3, addImg(e3), { buttons: 1 });
  assert.equal(btn(e3), null, '拖曳中');
  // Prime Video 播放器裡的圖不出
  const e4 = makeEnv({ gmStore: paired() });
  const player = e4.dom.document.createElement('div');
  player.id = 'dv-web-player';
  e4.dom.body.appendChild(player);
  hover(e4, addImg(e4, { parent: player }));
  assert.equal(btn(e4), null, '播放器裡');
});

test('找圖（X）：透明的 <a> 蓋在上面 → 穿過去找到圖；透明 <img>＋前一個兄弟背景是同一張圖 → 收；不透明的遮罩、別的模組的宿主、影片在上面 → 不出', () => {
  const env = makeEnv({ gmStore: paired() });
  const { img, a } = addX(env);
  env.at = () => [a, img, img.parentNode, env.dom.body, env.dom.html];
  hover(env, a);
  assert.ok(shown(btn(env)), '穿過透明連結、透明 img 也收（X 結構）');
  for (const [label, top] of [['有底色的遮罩', { backgroundColor: 'rgb(0, 0, 0)' }], ['半透明遮罩', { backgroundColor: 'rgba(0, 0, 0, 0.5)' }], ['背景圖遮罩', { backgroundImage: 'linear-gradient(red, blue)' }]]) {
    const e2 = makeEnv({ gmStore: paired() });
    const x = addX(e2);
    const cover = e2.dom.document.createElement('div');
    cover.css = top;
    e2.dom.body.appendChild(cover);
    e2.at = () => [cover, x.a, x.img];
    hover(e2, cover);
    assert.equal(btn(e2), null, label);
  }
  for (const id of ['yakuru-ball', 'yakuru-selection', 'yakuru-write']) {
    const e2 = makeEnv({ gmStore: paired() });
    const x = addX(e2);
    const other = e2.dom.document.createElement('div');
    other.id = id;
    e2.dom.html.appendChild(other);
    e2.at = () => [other, x.img];
    hover(e2, other);
    assert.equal(btn(e2), null, id);
  }
  const e3 = makeEnv({ gmStore: paired() });
  const x3 = addX(e3);
  const video = e3.dom.document.createElement('video');
  e3.dom.body.appendChild(video);
  e3.at = () => [video, x3.img];
  hover(e3, video);
  assert.equal(btn(e3), null, '影片');
  // 最多往下看 12 層
  const e4 = makeEnv({ gmStore: paired() });
  const x4 = addX(e4);
  const layers = Array.from({ length: 12 }, () => e4.dom.document.createElement('span'));
  e4.at = () => [...layers, x4.img];
  hover(e4, layers[0]);
  assert.equal(btn(e4), null, '第 13 層不看');
});

test('按鈕事件不外漏：pointerdown／mousedown／click 都 preventDefault＋stopPropagation（網頁的監聽收不到、X 不開燈箱）；不是使用者親手按的不動作', async () => {
  const env = makeEnv({ gmStore: paired() });
  const img = addImg(env);
  hover(env, img);
  const seen = [];
  for (const t of ['pointerdown', 'mousedown', 'click']) {
    env.dom.document.addEventListener(t, () => seen.push(t));
    env.dom.body.addEventListener(t, () => seen.push(`body-${t}`));
  }
  const fake = clickBtn(env, { isTrusted: false });
  assert.equal(env.requests.length, 0, '合成的點擊不送');
  for (const ev of [fake[0], fake[1], fake[4]]) assert.ok(ev.defaultPrevented && ev.stopped, ev.type);
  const evs = clickBtn(env);
  for (const ev of [evs[0], evs[1], evs[4]]) {
    assert.ok(ev.defaultPrevented, `${ev.type} preventDefault`);
    assert.ok(ev.stopped, `${ev.type} stopPropagation`);
    assert.ok(!ev.reached.includes(env.dom.document), `${ev.type} 沒有傳到 document 的冒泡監聽`);
  }
  assert.deepEqual(seen.filter((s) => /down|click/.test(s)), [], '網頁的 pointerdown／mousedown／click 冒泡監聽都沒收到');
  assert.equal(live(env, '/api/settings').length, 1, '真的點擊才讀設定');
});

test('點「譯」（X）：圖中央出「翻譯中…」狀態框；先讀設定、再交件（X 換 large、目標語言、來源、urgent）；取件拿到譯圖 → 先驗證 blob 網址 → 換掉背景兄弟的 background-image（透明 <img> 不動）；按鈕變「原」', async () => {
  const env = makeEnv({ gmStore: paired() });
  const { img, bg, a } = addX(env);
  bg.style.setProperty('background-image', `url("${X_URL}")`);
  env.at = () => [a, img];
  hover(env, a);
  assert.ok(env.reads.token === undefined, '出按鈕不讀通行碼');
  const sub = await trigger(env);
  assert.ok(btn(env).classList.contains('ld'), '載入中');
  const st = status(env);
  assert.equal(st.textContent, 'Translating…');
  assert.ok(st.classList.contains('ld'), '轉圈');
  assert.deepEqual([st.style.props.left, st.style.props.top], ['250px', '250px'], '背景兄弟（100,100 起 300×300）的中央');
  assert.deepEqual(sub.body, { url: 'https://pbs.twimg.com/media/GabcDEF?format=jpg&name=large', targetLang: 'zh-TW', pageOrigin: 'https://example.com', maxBlocks: 200, urgent: true });
  assert.equal(sub.opts.headers['X-Token'], SECRET);
  assert.equal(sub.opts.anonymous, true);
  assert.deepEqual(JSON.parse(env.gmStore.settingsCache).image, { enabled: true, minSize: 100, follow: true });
  // 202 → 取件 → done
  reply(sub, 202, { status: 'pending', ticket: TICKET, pollWaitMs: 1000 });
  await settle(env);
  const poll = last(env, POLL);
  assert.deepEqual(poll.body.tickets, [TICKET]);
  const imgAttrs = { ...img.attrs };
  reply(poll, 200, { results: [{ ticket: TICKET, status: 'done', result: RESULT, cached: false }] });
  await settle(env);
  frame(env);
  // 先驗證：獨立的 <img>（不在網頁上）載入 blob 網址、decode 成功
  assert.equal(env.probes.length, 1);
  assert.match(env.probes[0].getAttribute('src'), /^blob:/);
  assert.equal(env.probes[0].isConnected, false, '驗證用的 <img> 不放進網頁');
  const blobUrl = env.blobs.created[0];
  assert.equal(env.blobs.types[0], 'image/png');
  assert.equal(bg.style.getPropertyValue('background-image'), `url("${blobUrl}")`);
  assert.equal(bg.style.getPropertyPriority('background-image'), 'important');
  assert.deepEqual(img.attrs, imgAttrs, 'X 的透明 <img> 一個屬性都不動');
  assert.equal(status(env), null, '換好就收起狀態框');
  assert.equal(btn(env).textContent, '↺');
  assert.equal(btn(env).getAttribute('title'), 'Show the original image');
  assert.ok(!btn(env).classList.contains('ld'));
  assert.deepEqual(env.by('img-swap').map((d) => [d.ok, d.kind]), [[true, 'blob']]);
  const res = env.by('img-result');
  assert.deepEqual([res.length, res[0].ok, res[0].blocks], [1, true, 2]);
  // 還原：背景寫回原值（含優先順序）、blob 收回
  clickBtn(env);
  assert.equal(bg.style.getPropertyValue('background-image'), `url("${X_URL}")`);
  assert.equal(bg.style.getPropertyPriority('background-image'), '');
  assert.deepEqual(env.blobs.revoked, [blobUrl]);
  // 診斷不含網址與文字、console 不含通行碼
  const all = JSON.stringify(env.logs);
  for (const s of [SECRET, 'GabcDEF', 'pbs.twimg', 'Shop', '直排譯文', '看板', 'blob:', 'iVBOR']) assert.ok(!all.includes(s), s);
});

test('一般 <img>（<picture> 裡、有 srcset／sizes）：<source> 的 srcset 拿掉、sizes 拿掉、srcset 換成帶密度的譯圖（顯示大小不變）、src 換成譯圖；還原 → 每一項回到原值（原本沒有的屬性照樣沒有）', async () => {
  const env = makeEnv({ gmStore: paired() });
  const pic = env.dom.document.createElement('picture');
  env.dom.body.appendChild(pic);
  const s1 = env.dom.document.createElement('source');
  s1.setAttribute('srcset', 'https://upload.example.org/a.webp 1x, https://upload.example.org/a2.webp 2x');
  s1.setAttribute('type', 'image/webp');
  pic.appendChild(s1);
  const img = addImg(env, { parent: pic, nw: 400 });
  img.setAttribute('srcset', 'https://upload.example.org/photo-1.jpg 1x, https://upload.example.org/photo-2x.jpg 2x');
  img.setAttribute('sizes', '50vw');
  img.setAttribute('alt', 'x');
  const before = { img: { ...img.attrs }, s1: { ...s1.attrs } };
  hover(env, img);
  await done(env, await trigger(env));   // 伺服器回 800 寬，naturalWidth 400 → 密度 2
  const u = env.blobs.created[0];
  assert.equal(img.getAttribute('src'), u);
  assert.equal(img.getAttribute('srcset'), `${u} 2x`);
  assert.equal(img.getAttribute('sizes'), null);
  assert.equal(img.getAttribute('alt'), 'x', '其他屬性不動');
  assert.equal(s1.getAttribute('srcset'), null, '<source> 的 srcset 拿掉（不讓它蓋過譯圖）');
  assert.equal(s1.getAttribute('type'), 'image/webp');
  assert.deepEqual(pic.children.map((c) => c.tagName), ['SOURCE', 'IMG'], '不增刪節點');
  clickBtn(env);
  assert.deepEqual(img.attrs, before.img);
  assert.deepEqual(s1.attrs, before.s1);
  assert.deepEqual(env.blobs.revoked, [u]);
  // 沒有 srcset、naturalWidth 等於檔案寬 → 不加 srcset
  const e2 = makeEnv({ gmStore: paired() });
  const i2 = addImg(e2, { nw: 800 });
  hover(e2, i2);
  await done(e2, await trigger(e2));
  assert.equal(i2.getAttribute('srcset'), null);
  assert.equal(i2.getAttribute('src'), e2.blobs.created[0]);
  clickBtn(e2);
  assert.deepEqual(Object.keys(i2.attrs), ['src']);
  assert.equal(i2.getAttribute('src'), PLAIN);
});

test('先驗證再換：blob 網址驗證失敗（網站安全政策擋掉）→ 改試 data 網址；兩種都失敗 → 原圖一個屬性都不動、提示「這個網站不允許顯示譯圖」；驗證逾時 5 秒算失敗', async () => {
  // blob 不行、data 可以
  let env = makeEnv({ gmStore: paired() });
  env.dom.ctl.decode = (el) => (el.getAttribute('src').startsWith('blob:') ? Promise.reject(new Error('csp')) : Promise.resolve());
  let img = addImg(env);
  hover(env, img);
  await done(env, await trigger(env));
  assert.deepEqual(env.probes.map((p) => p.getAttribute('src').slice(0, 5)), ['blob:', 'data:']);
  assert.equal(img.getAttribute('src'), `data:image/png;base64,${RESULT.rendered.base64}`);
  assert.deepEqual(env.blobs.revoked, env.blobs.created, '沒用到的 blob 立刻收回');
  assert.deepEqual(env.by('img-swap').map((d) => [d.ok, d.kind]), [[true, 'data']]);
  assert.equal(btn(env).textContent, '↺');
  // 兩種都不行
  env = makeEnv({ gmStore: paired() });
  env.dom.ctl.decode = () => Promise.reject(new Error('csp'));
  img = addImg(env);
  const attrs = { ...img.attrs };
  hover(env, img);
  await done(env, await trigger(env));
  assert.deepEqual(img.attrs, attrs, '原圖不動');
  assert.equal(status(env).textContent, "This site doesn't allow showing the translated image");
  assert.equal(btn(env).textContent, 'T');
  assert.deepEqual(env.blobs.revoked, env.blobs.created);
  assert.deepEqual(env.by('img-swap'), [{ ok: false, tried: 2 }]);
  // 逾時：decode 一直不回 → 5 秒後試下一個
  env = makeEnv({ gmStore: paired() });
  env.dom.ctl.decode = (el) => (el.getAttribute('src').startsWith('blob:') ? new Promise(() => {}) : Promise.resolve());
  img = addImg(env);
  hover(env, img);
  await done(env, await trigger(env));
  assert.equal(img.getAttribute('src'), PLAIN, '還在等 blob 的驗證');
  env.clock.runTimers(5000);
  await settle(env);
  assert.match(img.getAttribute('src'), /^data:image\/png;base64,/);
});

test('過期結果丟棄：驗證譯圖期間換頁、圖被換掉或收掉 → 驗證回來也不換、blob 收回；取件中重按不可能（載入中忽略）', async () => {
  for (const [label, mutate] of [
    ['換頁', (env) => { env.loc.pathname = '/next'; frame(env); }],
    ['網站換圖', (env, img) => { img.currentSrc = 'https://upload.example.org/other.jpg'; frame(env); }],
    ['全螢幕', (env) => { env.dom.document.fullscreenElement = env.dom.body; dispatch(env, env.dom.document, 'fullscreenchange'); }],
  ]) {
    const env = makeEnv({ gmStore: paired() });
    let open;
    env.dom.ctl.decode = () => new Promise((r) => { open = r; });
    const img = addImg(env);
    hover(env, img);
    await done(env, await trigger(env));
    assert.equal(env.probes.length, 1, label);
    mutate(env, img);
    open();
    await settle(env);
    assert.equal(img.getAttribute('src'), PLAIN, label);
    assert.equal(img.getAttribute('srcset'), null, label);
    assert.deepEqual(env.blobs.revoked, env.blobs.created, `${label}：blob 收回`);
    assert.equal(env.by('img-swap').length, 0, label);
  }
});

test('載入中重複點：忽略（只交件一次）；還原：再點一次 → 換回原圖、按鈕變回「譯」；游標移開 → 零殘留（宿主裡只剩樣式、img 上沒有監聽、沒有計時器、rAF 停了、blob 都收回）', async () => {
  const env = makeEnv({ gmStore: paired() });
  const img = addImg(env);
  hover(env, img);
  const sub = await trigger(env);
  clickBtn(env);
  clickBtn(env);
  assert.equal(env.requests.filter((r) => r.path === SUBMIT).length, 1);
  assert.equal(env.requests.filter((r) => r.path === '/api/settings').length, 1);
  await done(env, sub);
  assert.match(img.getAttribute('src'), /^blob:/);
  clickBtn(env);
  assert.equal(img.getAttribute('src'), PLAIN);
  assert.equal(btn(env).textContent, 'T');
  assert.deepEqual(env.by('img-toggle'), [{ to: 'original' }]);
  leave(env);
  assert.deepEqual(kids(env).map((k) => k.tagName), ['STYLE']);
  assert.equal(img.ls.length, 0);
  assert.equal(env.clock.timers.size, 0);
  assert.equal(env.rafq.length, 0);
  assert.deepEqual(env.blobs.revoked, env.blobs.created);
  assert.deepEqual(env.by('img-error'), []);
});

test('腳本不記結果（修訂 5）：還原後再按「譯」重新讀設定、重新交件；伺服器快取命中（200＋X-Cache: HIT）直接換', async () => {
  const env = makeEnv({ gmStore: paired() });
  const img = addImg(env);
  hover(env, img);
  await done(env, await trigger(env));
  clickBtn(env);
  const sub2 = await trigger(env);
  assert.ok(sub2, '第三次點重新交件');
  assert.equal(env.requests.filter((r) => r.path === SUBMIT).length, 2);
  await done(env, sub2, RESULT, true);
  assert.match(img.getAttribute('src'), /^blob:/);
  assert.equal(env.by('img-result')[1].cached, true);
});

test('換好後游標移開：譯圖留著、按鈕藏起來；移回來（網址已是譯圖、不再是 http）按鈕照樣出現（「原」）', async () => {
  const env = makeEnv({ gmStore: paired() });
  const img = addImg(env);
  hover(env, img);
  await done(env, await trigger(env));
  img.currentSrc = img.getAttribute('src');   // 真瀏覽器換完 currentSrc 就是 blob:
  leave(env);
  assert.match(img.getAttribute('src'), /^blob:/);
  assert.ok(!shown(btn(env)));
  assert.ok(env.rafq.length > 0, '換過的圖逐格檢查（網站有沒有改掉）');
  hover(env, img);
  frame(env);
  assert.ok(shown(btn(env)));
  assert.equal(btn(env).textContent, '↺');
  clickBtn(env);
  assert.equal(img.getAttribute('src'), PLAIN);
});

test('換過圖之後網站自己動了：改 src → 不寫回、收掉狀態、blob 收回；只改 srcset → src 寫回原值、srcset 保留網站的；圖被移除 → 收掉；X 背景兄弟被換掉樣式 → 不寫回', async () => {
  // 網站改 src
  let env = makeEnv({ gmStore: paired() });
  let img = addImg(env);
  hover(env, img);
  await done(env, await trigger(env));
  img.setAttribute('src', 'https://upload.example.org/new.jpg');
  frame(env);
  assert.equal(img.getAttribute('src'), 'https://upload.example.org/new.jpg', '網站的新值保留');
  assert.equal(btn(env), null);
  assert.deepEqual(env.by('img-clear').map((d) => d.why), ['site']);
  assert.deepEqual(env.blobs.revoked, env.blobs.created);
  assert.equal(env.rafq.length, 0, '都沒了就停');
  // 網站只改 srcset
  env = makeEnv({ gmStore: paired() });
  img = addImg(env, { nw: 400 });
  img.setAttribute('srcset', 'https://upload.example.org/p.jpg 1x');
  hover(env, img);
  await done(env, await trigger(env));
  img.setAttribute('srcset', 'https://upload.example.org/site.jpg 1x');
  frame(env);
  assert.equal(img.getAttribute('src'), PLAIN, '沒被網站改的 src 寫回原值');
  assert.equal(img.getAttribute('srcset'), 'https://upload.example.org/site.jpg 1x', '網站改過的 srcset 保留');
  assert.deepEqual(env.by('img-clear').map((d) => d.why), ['site']);
  // 圖被移除
  env = makeEnv({ gmStore: paired() });
  img = addImg(env);
  hover(env, img);
  await done(env, await trigger(env));
  img.remove();
  frame(env);
  assert.deepEqual(env.by('img-clear').map((d) => d.why), ['removed']);
  assert.deepEqual(env.blobs.revoked, env.blobs.created);
  // X：背景兄弟的樣式被網站換掉
  env = makeEnv({ gmStore: paired() });
  const x = addX(env);
  env.at = () => [x.a, x.img];
  hover(env, x.a);
  await done(env, await trigger(env));
  x.bg.style.setProperty('background-image', 'url("https://pbs.twimg.com/media/Other?name=small")');
  frame(env);
  assert.equal(x.bg.style.getPropertyValue('background-image'), 'url("https://pbs.twimg.com/media/Other?name=small")');
  assert.deepEqual(env.by('img-clear').map((d) => d.why), ['site']);
});

test('X 換過背景之後（Codex #3）：X 重用同一組節點、只換透明 <img> 的來源（背景兄弟的 inline 樣式沒動）→ 清掉替換、背景寫回原值；透明 <img> 前面換成別的兄弟 → 也清掉', async () => {
  for (const [label, mutate] of [
    ['只換透明 img 的來源', (x) => { x.img.setAttribute('src', 'https://pbs.twimg.com/media/Next?format=jpg&name=small'); x.img.currentSrc = 'https://pbs.twimg.com/media/Next?format=jpg&name=small'; }],
    ['背景兄弟換人', (x, env) => { const d = env.dom.document.createElement('div'); x.img.parentNode.insertBefore(d, x.img); }],
  ]) {
    const env = makeEnv({ gmStore: paired() });
    const x = addX(env);
    x.bg.style.setProperty('background-image', `url("${X_URL}")`);
    env.at = () => [x.a, x.img];
    hover(env, x.a);
    await done(env, await trigger(env));
    assert.match(x.bg.style.getPropertyValue('background-image'), /blob:/, label);
    mutate(x, env);
    frame(env);
    assert.equal(x.bg.style.getPropertyValue('background-image'), `url("${X_URL}")`, `${label}：背景寫回原值`);
    assert.deepEqual(env.by('img-clear').map((d) => d.why), ['site'], label);
    assert.deepEqual(env.blobs.revoked, env.blobs.created, label);
  }
});

test('換圖時作廢進行中的請求：交件中換圖 → 收掉；晚到的號碼牌請伺服器丟掉、不換；游標還在同一張圖上 → 新圖照樣出按鈕', async () => {
  const env = makeEnv({ gmStore: paired() });
  const img = addImg(env);
  hover(env, img);
  const sub = await trigger(env);
  img.currentSrc = 'https://upload.example.org/other.jpg';
  frame(env);
  assert.equal(btn(env), null);
  reply(sub, 202, { status: 'pending', ticket: TICKET });
  await settle(env);
  assert.equal(img.getAttribute('src'), PLAIN);
  assert.equal(env.probes.length, 0);
  assert.deepEqual(live(env, POLL).map((r) => r.body), [{ tickets: [TICKET], waitMs: 0, drop: [TICKET] }], '不等結果：只送一次 drop（Codex #1）');
  hover(env, img);
  assert.ok(shown(btn(env)), '游標沒離開過也要重新出按鈕');
});

test('站內換頁（pathname 變了，不包裝 history）：作廢在飛的請求、清光按鈕、換過的圖換回原圖；換頁後晚到的回應不換', async () => {
  const env = makeEnv({ gmStore: paired() });
  const img = addImg(env);
  const other = addImg(env, { url: 'https://upload.example.org/b.jpg', rect: rectAt(600, 100, 300, 300) });
  hover(env, other);
  await done(env, await trigger(env));
  assert.match(other.getAttribute('src'), /^blob:/);
  hover(env, img);
  const sub = await trigger(env);
  env.loc.pathname = '/next';
  frame(env);
  assert.equal(kids(env).length, 1, '只剩樣式');
  assert.ok(sub.aborted);
  assert.equal(other.getAttribute('src'), 'https://upload.example.org/b.jpg', '換回原圖');
  assert.ok(env.by('img-clear').every((d) => d.why === 'nav'));
  // popstate 也會檢查
  const e2 = makeEnv({ gmStore: paired() });
  const i2 = addImg(e2);
  hover(e2, i2);
  const s2 = await trigger(e2);
  e2.loc.pathname = '/back';
  dispatch(e2, e2.win, 'popstate');
  assert.ok(s2.aborted);
  assert.equal(btn(e2), null);
});

test('錯誤訊息（圖中央的狀態框，1.5 秒起、長訊息照字數延長，最多 4 秒）：抓不到圖、沒有文字、功能關了、結果不對、譯圖失敗、伺服器沒有譯圖元件、舊伺服器沒有譯圖；消失後游標不在就收掉', async () => {
  const env = makeEnv({ gmStore: paired() });
  const img = addImg(env);
  hover(env, img);
  const sub = await trigger(env);
  reply(sub, 202, { status: 'pending', ticket: TICKET });
  await settle(env);
  reply(last(env, POLL), 200, { results: [{ ticket: TICKET, status: 'error', httpStatus: 502, error: { code: 'IMAGE_FETCH_FAILED', message: 'x' } }] });
  await settle(env);
  const st = status(env);
  assert.equal(st.textContent, "Couldn't get this image");
  assert.ok(!st.classList.contains('ld'));
  assert.deepEqual([st.style.props.left, st.style.props.top], ['300px', '250px'], '圖（100,100 起 400×300）的中央');
  assert.equal(btn(env).textContent, 'T');
  leave(env);
  assert.ok(status(env), '訊息期間不收');
  env.clock.runTimers(1499);
  assert.ok(status(env), '至少 1.5 秒');
  env.clock.runTimers(4000);
  assert.equal(status(env), null);
  assert.equal(btn(env), null, '游標不在：訊息消失就收掉');
  const r = env.by('img-result')[0];
  assert.deepEqual([r.ok, r.status, r.code], [false, 502, 'IMAGE_FETCH_FAILED']);
  const cases = [
    [{ width: 10, height: 10, blocks: [], rendered: null }, 'No text to translate in this image'],
    [{ width: 10, height: 10, blocks: [{ box: [5, 5, 1, 1], dst: 'x' }] }, 'Translation failed. Try again in a moment.'],
    [{ width: 10, height: 10, blocks: [{ box: [1, 1, 5, 5], dst: 'x' }] }, /needs an update/],
  ];
  for (const [result, text] of cases) {
    hover(env, img);
    await done(env, await trigger(env), result);
    if (text instanceof RegExp) assert.match(status(env).textContent, text); else assert.equal(status(env).textContent, text);
    assert.equal(img.getAttribute('src'), PLAIN);
    env.clock.runTimers(4000);
  }
  for (const [code, httpStatus, text] of [['FEATURE_DISABLED', 403, 'Image translation is turned off in settings'],
    ['IMAGE_RENDER_FAILED', 502, "Couldn't make the translated image"], ['IMAGE_RENDER_UNAVAILABLE', 503, "Can't make translated images: the server's computer needs the Python environment (%LOCALAPPDATA%\\Yakuru\\whisper-venv, with opencv and pillow)"]]) {
    hover(env, img);
    reply(await trigger(env), httpStatus, { error: { code, message: 'x' } });
    await settle(env);
    assert.equal(status(env).textContent, text, code);
    env.clock.runTimers(4000);
  }
});

test('腳本太舊（426 SCRIPT_TOO_OLD）：顯示「腳本太舊」；這一頁之後再按「譯」只讀設定、不再交件，照樣顯示同一句；請求都帶 X-Imt-Script', async () => {
  const env = makeEnv({ gmStore: paired() });
  const img = addImg(env);
  hover(env, img);
  const rec = await trigger(env);
  assert.equal(rec.opts.headers['X-Imt-Script'], '0.15.79');
  reply(rec, 426, { error: { code: 'SCRIPT_TOO_OLD', message: 'x', minVersion: '0.15.50' } });
  await settle(env);
  const TEXT = "This userscript is too old. Reload this page; if that doesn't help, update the userscript from the settings page";
  assert.equal(status(env).textContent, TEXT);
  env.clock.runTimers(4000);
  const submits = env.requests.filter((r) => r.path === SUBMIT).length;
  hover(env, img);
  clickBtn(env);
  const settingsReq = last(env, '/api/settings');
  assert.ok(settingsReq, '/api/settings 照常送');
  assert.equal(settingsReq.opts.headers['X-Imt-Script'], '0.15.79');
  reply(settingsReq, 200, SETTINGS());
  await settle(env);
  assert.equal(env.requests.filter((r) => r.path === SUBMIT).length, submits, '不再交件');
  assert.equal(status(env).textContent, TEXT);
});

test('沒配對：不送任何請求，提示請開設定頁；設定讀不到（401）→ 通行碼不對；伺服器太舊（設定沒有 image）→ 需要更新、不交件；設定說關了 → 提示、不交件', async () => {
  let env = makeEnv({ gmStore: { uiLang: 'en' } });
  let img = addImg(env);
  hover(env, img);
  clickBtn(env);
  assert.equal(env.requests.length, 0);
  assert.equal(status(env).textContent, 'Not paired yet. Open the settings page once.');
  env = makeEnv({ gmStore: paired() });
  img = addImg(env);
  hover(env, img);
  clickBtn(env);
  reply(last(env, '/api/settings'), 401, { error: { code: 'UNAUTHORIZED' } });
  await settle(env);
  assert.match(status(env).textContent, /Access token rejected/);
  const old = SETTINGS();
  delete old.settings.image;
  for (const [s, re] of [[old, /needs an update/], [SETTINGS({ image: { enabled: false } }), /turned off in settings/]]) {
    env = makeEnv({ gmStore: paired() });
    img = addImg(env);
    hover(env, img);
    assert.equal(await trigger(env, s), undefined, '不交件');
    assert.match(status(env).textContent, re);
  }
  // 停用的網站（general.disabledSites）：靜靜結束
  env = makeEnv({ gmStore: paired() });
  img = addImg(env);
  hover(env, img);
  assert.equal(await trigger(env, SETTINGS({ general: { disabledSites: ['example.com'] } })), undefined);
  assert.equal(status(env), null);
});

test('設定快照說關了／這個網站停用／最小尺寸較大：不出按鈕（閒置不讀伺服器）', () => {
  const cache = (patch) => JSON.stringify(us.settingsCacheFrom(SETTINGS(patch).settings));
  for (const [label, patch, rect] of [['關了', { image: { enabled: false } }], ['停用的網站', { general: { disabledSites: ['example.com'] } }],
    ['最小尺寸 500', { image: { minSize: 500 } }, rectAt(0, 0, 499, 600)]]) {
    const env = makeEnv({ gmStore: paired({ settingsCache: cache(patch) }) });
    hover(env, addImg(env, rect ? { rect } : {}));
    assert.equal(btn(env), null, label);
    assert.equal(env.requests.length, 0);
  }
  const env = makeEnv({ gmStore: paired({ settingsCache: cache({ image: { minSize: 500 } }) }) });
  hover(env, addImg(env, { rect: rectAt(0, 0, 500, 500) }));
  assert.ok(btn(env), '剛好 500 出');
});

test('全螢幕：清掉按鈕、中止請求、換過的圖換回原圖；期間不出新按鈕（站內播放器的路徑只有靜態測試驗接線）', async () => {
  const env = makeEnv({ gmStore: paired() });
  const img = addImg(env);
  const other = addImg(env, { url: 'https://upload.example.org/b.jpg', rect: rectAt(600, 100, 300, 300) });
  hover(env, other);
  await done(env, await trigger(env));
  hover(env, img);
  const sub = await trigger(env);
  env.dom.document.fullscreenElement = env.dom.body;
  dispatch(env, env.dom.document, 'fullscreenchange');
  assert.ok(sub.aborted);
  assert.equal(btn(env), null);
  assert.equal(other.getAttribute('src'), 'https://upload.example.org/b.jpg');
  hover(env, img);
  assert.equal(btn(env), null, '全螢幕中不出');
  env.dom.document.fullscreenElement = null;
  hover(env, img);
  assert.ok(btn(env));
});

test('游標移到自己的按鈕上：按鈕不閃掉——不論 elementsFromPoint 回不回宿主（真瀏覽器裡宿主是 pointer-events:none），以按鈕自己的 pointerenter／pointerleave 為準', () => {
  const env = makeEnv({ gmStore: paired() });
  const img = addImg(env);
  hover(env, img);
  const b = btn(env);
  // 1) elementsFromPoint 回宿主（closed shadow root 裡的按鈕從外面看是宿主）
  env.at = () => [host(env), img];
  dispatch(env, b, 'pointerenter');
  dispatch(env, b, 'pointermove', { clientX: 480, clientY: 110 });
  frame(env);
  env.clock.runTimers(150);
  assert.ok(shown(btn(env)));
  // 2) elementsFromPoint 什麼都不回（略過 pointer-events:none 的宿主）、目標是宿主：照樣不收
  env.at = () => [];
  dispatch(env, b, 'pointermove', { clientX: 481, clientY: 111 });
  frame(env);
  env.clock.runTimers(150);
  assert.ok(shown(btn(env)), '游標在按鈕上（pointerenter 之後）就不收');
  // 離開按鈕到空白處 → 150ms 後收
  dispatch(env, b, 'pointerleave');
  leave(env);
  assert.equal(btn(env), null);
});

// ===========================================================================
// Codex 審查第 2 批：#1 放棄的號碼牌一定送 drop、#5 交件前用新設定重驗；可見框只算包含塊鏈上的祖先
// ===========================================================================

test('createTicketTransport（flushDrops，圖片翻譯用）：放棄最後一張號碼牌 → 送一次只帶 drop 的取件；reset 不清掉待送的 drop；不開時行為不變', () => {
  const sent = [];
  const make = (o) => us.createTicketTransport({
    request: (p, body, ms, cb) => { const r = { p, body, cb, aborted: false }; sent.push(r); return { abort() { r.aborted = true; cb({ status: 0, failure: 'abort' }); } }; },
    setTimer: () => 1, clearTimer: () => {}, submitPath: SUBMIT, pollPath: POLL, resultField: 'result', validResult: (v) => !!v, ...o,
  });
  const DROP_ONLY = { tickets: [TICKET], waitMs: 0, drop: [TICKET] };
  // 1) 取件在飛時放棄：取件回來後送一次只帶 drop 的取件，之後就停
  let t = make({ flushDrops: true });
  let h = t.send({ url: 'a' });
  h.promise.catch(() => {});
  sent[0].cb({ status: 202, json: { status: 'pending', ticket: TICKET } });
  assert.equal(sent[1].p, POLL);
  h.abort();
  sent[1].cb({ status: 200, json: { results: [{ ticket: TICKET, status: 'pending' }] } });
  assert.deepEqual(sent[2].body, DROP_ONLY);
  sent[2].cb({ status: 200, json: { results: [{ ticket: TICKET, status: 'unknown' }] } });
  assert.equal(sent.length, 3, '送一次就停');
  // 2) 放棄之後馬上 reset（換頁）：在飛的取件中止，待送的 drop 留著並送出
  sent.length = 0;
  t = make({ flushDrops: true });
  h = t.send({ url: 'b' });
  h.promise.catch(() => {});
  sent[0].cb({ status: 202, json: { status: 'pending', ticket: TICKET } });
  h.abort();
  t.reset();
  assert.ok(sent[1].aborted);
  assert.deepEqual(sent[sent.length - 1].body, DROP_ONLY);
  // 3) 不開 flushDrops（字幕、網頁）：reset 照舊清掉，不送只帶 drop 的取件
  sent.length = 0;
  t = make({});
  h = t.send({ url: 'c' });
  h.promise.catch(() => {});
  sent[0].cb({ status: 202, json: { status: 'pending', ticket: TICKET } });
  h.abort();
  t.reset();
  assert.equal(sent.filter((r) => r.body && r.body.waitMs === 0).length, 0);
});

test('放棄已拿到號碼牌的工作後不再翻任何圖：伺服器仍收到 drop（換頁、換圖、全螢幕）', async () => {
  const DROP_ONLY = { tickets: [TICKET], waitMs: 0, drop: [TICKET] };
  const drops = (env) => env.requests.filter((r) => r.path === POLL && r.body.drop && r.body.drop.includes(TICKET));
  async function held() {
    const env = makeEnv({ gmStore: paired() });
    const img = addImg(env);
    hover(env, img);
    reply(await trigger(env), 202, { status: 'pending', ticket: TICKET });
    await settle(env);
    assert.ok(last(env, POLL), '取件在飛');
    return { env, img };
  }
  let { env, img } = await held();
  env.loc.pathname = '/next';
  frame(env);
  assert.deepEqual(drops(env).map((r) => r.body), [DROP_ONLY], '換頁');
  ({ env, img } = await held());
  img.currentSrc = 'https://upload.example.org/other.jpg';
  frame(env);
  reply(last(env, POLL), 200, { results: [{ ticket: TICKET, status: 'pending' }] });
  await settle(env);
  assert.deepEqual(drops(env).map((r) => r.body), [DROP_ONLY], '換圖（唯一進行中的那張）');
  ({ env, img } = await held());
  env.dom.document.fullscreenElement = env.dom.body;
  dispatch(env, env.dom.document, 'fullscreenchange');
  assert.deepEqual(drops(env).map((r) => r.body), [DROP_ONLY], '全螢幕');
});

test('讀設定回來時重新驗證：換頁、換圖、圖被移除、新的最小尺寸下不合格 → 不交件；都沒變才交件', async () => {
  const cases = [
    ['沒變', () => {}, SETTINGS(), true],
    ['換頁', (env) => { env.loc.pathname = '/other'; }, SETTINGS(), false],
    ['換圖', (env, img) => { img.currentSrc = 'https://upload.example.org/other.jpg'; }, SETTINGS(), false],
    ['移除', (env, img) => { img.remove(); }, SETTINGS(), false],
    ['新的最小尺寸', () => {}, SETTINGS({ image: { minSize: 500 } }), false],
  ];
  for (const [label, mutate, settings, sends] of cases) {
    const env = makeEnv({ gmStore: paired() });
    const img = addImg(env);
    hover(env, img);
    clickBtn(env);
    mutate(env, img);
    reply(last(env, '/api/settings'), 200, settings);
    await settle(env);
    assert.equal(env.requests.filter((r) => r.path === SUBMIT).length, sends ? 1 : 0, label);
    if (!sends) assert.equal(img.getAttribute('src'), PLAIN, label);
  }
});

test('狀態框在可見框中央：圖一部分在輪播容器外 → 以容器裡那一塊的中央；整張在容器外 → 藏；可見框只算包含塊鏈上的 overflow 祖先（absolute／fixed 的規則）', async () => {
  async function centerOf({ imgPos, framePos, frameTransform, wrapClip, imgRect = rectAt(250, 50, 400, 300) }) {
    const env = makeEnv({ gmStore: paired() });
    const outer = env.dom.document.createElement('div');
    outer.css = { position: 'relative' };
    const frameEl = env.dom.document.createElement('div');
    frameEl.rect = rectAt(100, 100, 300, 300);
    frameEl.css = { overflowX: 'hidden', overflowY: 'hidden', position: framePos || 'static', transform: frameTransform || 'none' };
    outer.appendChild(frameEl);
    if (wrapClip) {
      const wrap = env.dom.document.createElement('div');
      wrap.rect = rectAt(100, 100, 300, 300);
      wrap.css = { overflowX: 'hidden', overflowY: 'hidden' };
      wrap.appendChild(outer);
      env.dom.body.appendChild(wrap);
    } else env.dom.body.appendChild(outer);
    const img = addImg(env, { rect: rectAt(250, 50, 400, 300), parent: frameEl, css: { position: imgPos } });
    hover(env, img);
    await trigger(env);
    img.rect = imgRect;
    frame(env);
    const st = status(env);
    return shown(st) ? [st.style.props.left, st.style.props.top] : null;
  }
  const FULL = ['450px', '200px'];      // 250,50 起 400×300 的中央
  const CLIPPED = ['325px', '225px'];   // 裁到 250,100 起 150×250 的中央
  assert.deepEqual(await centerOf({ imgPos: 'static' }), CLIPPED, 'static 照舊裁');
  assert.equal(await centerOf({ imgPos: 'static', imgRect: rectAt(450, 50, 400, 300) }), null, '整張在容器外 → 藏');
  assert.deepEqual(await centerOf({ imgPos: 'absolute' }), FULL, 'absolute、外框沒定位（包含塊是更外層）→ 外框不裁');
  assert.deepEqual(await centerOf({ imgPos: 'absolute', framePos: 'relative' }), CLIPPED, '外框就是包含塊 → 裁');
  assert.deepEqual(await centerOf({ imgPos: 'absolute', frameTransform: 'translateX(0px)' }), CLIPPED, '外框有 transform 也是包含塊 → 裁');
  assert.deepEqual(await centerOf({ imgPos: 'absolute', wrapClip: true }), CLIPPED, '包含塊在 overflow:hidden 的祖先裡 → 照樣裁');
  assert.deepEqual(await centerOf({ imgPos: 'fixed', framePos: 'relative' }), FULL, 'fixed 不被祖先 overflow 裁');
  assert.deepEqual(await centerOf({ imgPos: 'fixed', frameTransform: 'translateX(0px)' }), CLIPPED, 'fixed、祖先有 transform → 裁');
});

// ===========================================================================
// 0.14.4 字多的大圖
// ===========================================================================

test('0.14.4 validateImageResult：最多 200 塊（舊 80）；partial: true 照傳（其他值不收這個旗標）；交件宣告 maxBlocks: 200', async () => {
  const many = (n, extra = {}) => ({ width: 1200, height: 800, rendered: null, blocks: Array.from({ length: n }, () => ({ box: [0, 0, 1, 1], dst: 'x' })), ...extra });
  assert.equal(us.validateImageResult(many(200)).blocks.length, 200);
  assert.equal(us.validateImageResult(many(201)), null);
  assert.equal(us.validateImageResult(many(3, { partial: true })).partial, true);
  for (const v of [false, 'true', 1, undefined]) assert.equal('partial' in us.validateImageResult(many(3, { partial: v })), false, String(v));
  const env = makeEnv({ gmStore: paired() });
  hover(env, addImg(env));
  const sub = await trigger(env);
  assert.equal(sub.body.maxBlocks, 200);
});

test('0.14.4 等待文案依已等時間更新：15 秒後改成「圖片字多，翻譯中…（已等 15 秒）」、之後每 5 秒更新；拿到結果就收掉、不留計時器（修訂 8）', async () => {
  for (const lang of ['zh-TW', 'en', 'ja']) for (const k of ['imgSlow', 'imgPartial']) assert.ok(us.MESSAGES[lang][k], `${lang} ${k}`);
  assert.equal(us.MESSAGES['zh-TW'].imgSlow, '圖片字多，翻譯中…（已等 {sec} 秒）');
  const env = makeEnv({ gmStore: paired({ uiLang: 'zh-TW' }) });
  const img = addImg(env);
  hover(env, img);
  const sub = await trigger(env, SETTINGS({ general: { uiLang: 'zh-TW' } }));
  assert.equal(status(env).textContent, '翻譯中…');
  env.clock.runTimers(14999);
  assert.equal(status(env).textContent, '翻譯中…', '還沒到 15 秒');
  env.clock.runTimers(15000);
  assert.equal(status(env).textContent, '圖片字多，翻譯中…（已等 15 秒）');
  assert.ok(status(env).classList.contains('ld'), '還在轉圈');
  env.clock.runTimers(5000);
  assert.equal(status(env).textContent, '圖片字多，翻譯中…（已等 20 秒）');
  await done(env, sub);
  assert.equal(status(env), null);
  assert.equal(btn(env).textContent, '原');
  leave(env);
  assert.equal(env.clock.timers.size, 0, '沒有殘留的計時器');
  // 等待中放棄（游標移開不算；換頁才算）→ 計時器一起收掉
  const env2 = makeEnv({ gmStore: paired() });
  hover(env2, addImg(env2));
  await trigger(env2);
  env2.clock.runTimers(15000);
  env2.loc.pathname = '/next';
  hover(env2, env2.dom.body);
  assert.equal(status(env2), null);
  assert.equal([...env2.clock.timers.values()].filter((t) => t.ms === 5000).length, 0, '換頁後不再更新文案');
});

test('0.14.4 部分結果（partial）：照常換上譯圖，圖中央提示「部分文字未翻譯」幾秒後收起（譯圖留著、按鈕是「原」）', async () => {
  // render-v6 起 partial 也代表「有塊沒畫上去」（框對不上、譯文畫不出），不一定是字太多：提示改成通用說法（三語）
  assert.deepEqual(['zh-TW', 'en', 'ja'].map((l) => us.MESSAGES[l].imgPartial),
    ['部分文字未翻譯', "Some text wasn't translated", '一部の文字は翻訳していません']);
  const env = makeEnv({ gmStore: paired({ uiLang: 'zh-TW' }) });
  const img = addImg(env);
  hover(env, img);
  const sub = await trigger(env, SETTINGS({ general: { uiLang: 'zh-TW' } }));
  await done(env, sub, { ...RESULT, partial: true });
  assert.match(img.getAttribute('src'), /^blob:/, '照常換圖');
  assert.equal(btn(env).textContent, '原');
  const st = status(env);
  assert.equal(st.textContent, us.MESSAGES['zh-TW'].imgPartial);
  assert.ok(!st.classList.contains('ld'));
  env.clock.runTimers(4000);
  assert.equal(status(env), null);
  assert.match(img.getAttribute('src'), /^blob:/, '提示收起後譯圖留著');
  assert.equal(env.by('img-result')[0].partial, true);
  // 部分結果但一塊譯文都沒有（只剩同文塊或壞掉的塊）→ 提示「部分文字未翻譯」，不說「沒有需要翻譯的文字」
  const env3 = makeEnv({ gmStore: paired({ uiLang: 'zh-TW' }) });
  const img3 = addImg(env3);
  hover(env3, img3);
  await done(env3, await trigger(env3, SETTINGS({ general: { uiLang: 'zh-TW' } })), { ...RESULT, blocks: [], rendered: undefined, partial: true });
  assert.equal(status(env3).textContent, us.MESSAGES['zh-TW'].imgPartial);
  assert.doesNotMatch(String(img3.getAttribute('src')), /^blob:/, '沒有譯圖可換');
  // 沒有 partial：不提示
  const env2 = makeEnv({ gmStore: paired() });
  hover(env2, addImg(env2));
  await done(env2, await trigger(env2));
  assert.equal(status(env2), null);
});

// ===========================================================================
// 換圖被擋時的 canvas 疊層（plans/yakuru-image-canvas-fallback.md）
// ===========================================================================

test('canvas 疊層（純邏輯）parseObjectPos：百分比、px、關鍵字（含寫反）、calc 一次式；一個值另一軸置中；認不得整個退回置中', () => {
  const P = (pct, px = 0) => ({ pct, px });
  const MID = [P(50), P(50)];
  const cases = [
    ['50% 50%', MID], ['0% 0%', [P(0), P(0)]], ['100% 100%', [P(100), P(100)]], ['left bottom', [P(0), P(100)]], ['bottom left', [P(0), P(100)]],
    ['center top', [P(50), P(0)]], ['top center', [P(50), P(0)]], ['10px 20px', [P(0, 10), P(0, 20)]], ['12.5% -4px', [P(12.5), P(0, -4)]],
    ['calc(100% - 10px) calc(50% + 5px)', [P(100, -10), P(50, 5)]], ['calc(-10px + 100%) top', [P(100, -10), P(0)]],
    ['right', [P(100), P(50)]], ['top', [P(50), P(0)]], ['30px', [P(0, 30), P(50)]],
  ];
  for (const [pos, want] of cases) assert.deepEqual(us.parseObjectPos(pos), want, pos);
  for (const bad of ['', null, undefined, 'foo bar', '1em 2em', 'left right', 'top bottom', '1px 2px 3px', 'calc(100% * 2) 0%', 'right 10px bottom 20px']) {
    assert.deepEqual(us.parseObjectPos(bad), MID, String(bad));
  }
});

test('canvas 疊層（純邏輯）imageContentBox：外框扣掉 border 與 padding；讀不到當 0', () => {
  const css = { borderLeftWidth: '2px', paddingLeft: '10px', borderTopWidth: '1px', paddingTop: '4px', borderRightWidth: '3px', paddingRight: '5px', borderBottomWidth: '0px', paddingBottom: '6px' };
  assert.deepEqual(us.imageContentBox(rectAt(100, 100, 400, 300), css), { left: 112, top: 105, right: 492, bottom: 394 });
  assert.deepEqual(us.imageContentBox(rectAt(100, 100, 400, 300), {}), { left: 100, top: 100, right: 500, bottom: 400 });
  assert.deepEqual(us.imageContentBox(rectAt(0, 0, 10, 10), null), { left: 0, top: 0, right: 10, bottom: 10 });
});

test('canvas 疊層（純邏輯）imageCanvasLayout：五種 object-fit（寬／長／方圖、2x 圖的 CSS 大小）、object-position、overflow 與視窗裁切（dx／dy 為負）、看不到回 null', () => {
  const C = { left: 0, top: 0, right: 400, bottom: 300 };
  const ALL = { left: -1e4, top: -1e4, right: 1e4, bottom: 1e4 };
  const L = (content, nw, nh, fit, pos = '50% 50%', clip = ALL, vw = 1200, vh = 800) => us.imageCanvasLayout(content, clip, vw, vh, nw, nh, fit, pos);
  const box = (left, top, width, height, dx, dy, dw, dh) => ({ left, top, width, height, dx, dy, dw, dh });
  assert.deepEqual(L(C, 800, 600, 'fill'), box(0, 0, 400, 300, 0, 0, 400, 300));
  assert.deepEqual(L(C, 800, 200, 'fill'), box(0, 0, 400, 300, 0, 0, 400, 300), 'fill 不管比例');
  assert.deepEqual(L(C, 800, 600, 'bogus'), box(0, 0, 400, 300, 0, 0, 400, 300), '認不得的 fit 當 fill');
  assert.deepEqual(L(C, 800, 200, 'contain'), box(0, 100, 400, 100, 0, 0, 400, 100), 'contain 寬圖：上下留白、canvas 只蓋圖');
  assert.deepEqual(L(C, 100, 600, 'contain'), box(175, 0, 50, 300, 0, 0, 50, 300), 'contain 長圖');
  assert.deepEqual(L(C, 800, 200, 'cover'), box(0, 0, 400, 300, -400, 0, 1200, 300), 'cover 寬圖：左右裁掉');
  assert.deepEqual(L(C, 100, 100, 'cover'), box(0, 0, 400, 300, 0, -50, 400, 400), 'cover 方圖：上下裁掉');
  assert.deepEqual(L(C, 200, 100, 'none'), box(100, 100, 200, 100, 0, 0, 200, 100), 'none：原始大小置中');
  assert.deepEqual(L(C, 1000, 1000, 'none', '0% 0%'), box(0, 0, 400, 300, 0, 0, 1000, 1000), 'none 比框大：裁在 content-box 裡');
  assert.deepEqual(L(C, 400, 300, 'none'), box(0, 0, 400, 300, 0, 0, 400, 300), '2x 圖：natW／natH 是 CSS 大小（naturalWidth 已換算）');
  assert.deepEqual(L(C, 200, 100, 'scale-down'), box(100, 100, 200, 100, 0, 0, 200, 100), 'scale-down 比框小＝none');
  assert.deepEqual(L(C, 800, 200, 'scale-down'), box(0, 100, 400, 100, 0, 0, 400, 100), 'scale-down 比框大＝contain');
  assert.deepEqual(L(C, 800, 200, 'contain', 'left bottom'), box(0, 200, 400, 100, 0, 0, 400, 100));
  assert.deepEqual(L(C, 200, 100, 'none', '10px 20px'), box(10, 20, 200, 100, 0, 0, 200, 100));
  assert.deepEqual(L(C, 200, 100, 'none', 'calc(100% - 10px) calc(50% + 5px)'), box(190, 105, 200, 100, 0, 0, 200, 100));
  assert.deepEqual(L(C, 200, 100, 'none', 'nonsense'), box(100, 100, 200, 100, 0, 0, 200, 100), '認不得的位置置中');
  // 裁切：overflow 祖先、視窗
  const C2 = { left: 100, top: 100, right: 500, bottom: 400 };
  assert.deepEqual(L(C2, 400, 300, 'fill', '', { left: 250, top: 100, right: 400, bottom: 350 }), box(250, 100, 150, 250, -150, 0, 400, 300));
  assert.deepEqual(L({ left: -100, top: -50, right: 300, bottom: 250 }, 400, 300, 'fill'), box(0, 0, 300, 250, -100, -50, 400, 300), '超出視窗左上');
  assert.deepEqual(L(C, 400, 300, 'fill', '', ALL, 200, 800), box(0, 0, 200, 300, 0, 0, 400, 300), '超出視窗右邊');
  // 看不到
  assert.equal(L(C2, 400, 300, 'fill', '', { left: 600, top: 0, right: 900, bottom: 900 }), null, '整張在裁切框外');
  assert.equal(L({ left: 1300, top: 0, right: 1500, bottom: 100 }, 1, 1, 'fill'), null, '在視窗外');
  assert.equal(L(C, 0, 300, 'fill'), null, '原始大小不明');
  assert.equal(L({ left: 0, top: 0, right: 0, bottom: 300 }, 400, 300, 'fill'), null, 'content-box 是 0');
  assert.equal(L(C, 800, 200, 'contain', '50% 50%', { left: 0, top: 0, right: 400, bottom: 90 }), null, '可見的部分剛好是留白');
});

// 網站的安全政策擋掉 blob:／data:（兩個候選都 decode 失敗）、有 createImageBitmap
function cspEnv(opts = {}) {
  const env = makeEnv({ gmStore: paired(), bitmap: true, ...opts });
  env.dom.ctl.decode = () => Promise.reject(new Error('csp'));
  return env;
}
const ovOf = (env) => part(env, 'ov')[0] || null;
const draws = (c) => c.ops.filter((o) => o[0] === 'draw');
// 最後一次畫之後挖掉的方框
const holesOf = (c) => { const i = c.ops.map((o) => o[0]).lastIndexOf('draw'); return c.ops.slice(i + 1).filter((o) => o[0] === 'clear').map((o) => o.slice(1)); };
const cssBox = (c) => ['left', 'top', 'width', 'height'].map((k) => c.style.props[k]);
// 畫布在的時候才掛的 DOM 變動監看（document 的 childList／attributes／subtree）
const occMos = (env) => env.mos.filter((m) => m.on && m.target === env.dom.document && m.opts && m.opts.childList && m.opts.attributes && m.opts.subtree);
// 網站 DOM 變了（開了 modal、選單）：觸發監看，下一格重新取樣遮擋
const poke = (env) => { for (const m of occMos(env)) m.cb([{ type: 'attributes' }], m); };
async function canvasDone(env, imgOpts = {}, result = RESULT) {
  const img = addImg(env, imgOpts);
  hover(env, img);
  await done(env, await trigger(env), result);
  return img;
}

test('canvas 疊層：blob:／data: 都被擋 → 用 createImageBitmap 畫在宿主裡的 canvas（pointer-events:none、層級低於按鈕）；原圖一個屬性都不動；按鈕變「原」；blob 全收回；診斷 kind: canvas、不帶網址', async () => {
  const env = cspEnv();
  const img = addImg(env);
  const attrs = { ...img.attrs };
  hover(env, img);
  await done(env, await trigger(env));
  assert.deepEqual(img.attrs, attrs, '原圖不動');
  assert.deepEqual(env.probes.map((p) => p.getAttribute('src').slice(0, 5)), ['blob:', 'data:'], '先照舊驗兩個網址');
  assert.equal(env.bitmapArgs.length, 1);
  assert.equal(env.bitmapArgs[0].type, 'image/png', '解碼的是譯圖的 Blob');
  const c = ovOf(env);
  assert.ok(c, '宿主裡有 canvas');
  assert.equal(c.tagName, 'CANVAS');
  assert.equal(c.parentNode, host(env)._shadow, '掛在圖片翻譯自己的 closed shadow root，網頁 DOM 不動');
  assert.ok(shown(c));
  const css = kids(env).find((k) => k.tagName === 'STYLE').textContent;
  assert.match(css, /\.ov\{position:fixed;z-index:1;pointer-events:none;/, '點得穿、在按鈕（z-index 2）與狀態框（3）下面');
  assert.deepEqual(cssBox(c), ['100px', '100px', '400px', '300px'], '疊在原圖上');
  assert.equal(c.style.props.opacity, undefined, '不設行內透明度（＝1）');
  assert.deepEqual([c.width, c.height], [400, 300]);
  assert.deepEqual(draws(c), [['draw', 400, 300, 0, 0, 400, 300]]);
  assert.equal(c.drawn, env.bitmaps[0]);
  assert.equal(btn(env).textContent, '↺');
  assert.equal(status(env), null, '不提示「不允許」');
  assert.deepEqual(env.blobs.revoked, env.blobs.created, '沒用到的 blob 網址收回');
  assert.deepEqual(env.by('img-swap').map((d) => [d.ok, d.kind, typeof d.ms]), [[true, 'canvas', 'number']]);
  for (const s of ['blob:', 'iVBOR', 'upload.example.org', 'Shop']) assert.ok(!JSON.stringify(env.logs).includes(s), s);
  // 還原：canvas 拿掉、bitmap 收回；游標移開 → 零殘留
  clickBtn(env);
  assert.equal(ovOf(env), null);
  assert.equal(env.bitmaps[0].closed, true);
  assert.equal(btn(env).textContent, 'T');
  assert.deepEqual(img.attrs, attrs);
  leave(env);
  assert.deepEqual(kids(env).map((k) => k.tagName), ['STYLE']);
  assert.equal(env.clock.timers.size, 0);
  assert.equal(env.rafq.length, 0);
  assert.deepEqual(env.by('img-error'), []);
  // 網址驗證過得了 → 照舊換網址，不走 canvas
  const ok = makeEnv({ gmStore: paired(), bitmap: true });
  const i2 = await canvasDone(ok);
  assert.match(i2.getAttribute('src'), /^blob:/);
  assert.equal(ok.bitmapArgs.length, 0);
  assert.equal(ovOf(ok), null);
});

test('canvas 疊層：部分結果照常畫上、提示幾秒後收起（canvas 留著）；高解析螢幕（devicePixelRatio 2）用實體像素畫、CSS 大小不變', async () => {
  const env = cspEnv();
  await canvasDone(env, {}, { ...RESULT, partial: true });
  assert.ok(shown(ovOf(env)));
  assert.equal(status(env).textContent, "Some text wasn't translated");
  env.clock.runTimers(4000);
  assert.equal(status(env), null);
  frame(env);
  assert.ok(shown(ovOf(env)), '提示收起後譯圖留著');
  const hi = cspEnv({ dpr: 2 });
  await canvasDone(hi);
  const c = ovOf(hi);
  assert.deepEqual(cssBox(c), ['100px', '100px', '400px', '300px']);
  assert.deepEqual([c.width, c.height], [800, 600]);
  assert.deepEqual(draws(c), [['draw', 800, 600, 0, 0, 800, 600]]);
});

test('canvas 疊層：X 的背景兄弟不做備援——兩個網址都被擋時不呼叫 createImageBitmap、不建 canvas，照舊提示「這個網站不允許顯示譯圖」', async () => {
  const env = cspEnv();
  const x = addX(env);
  env.at = () => [x.a, x.img];
  hover(env, x.a);
  await done(env, await trigger(env));
  assert.equal(env.bitmapArgs.length, 0);
  assert.equal(ovOf(env), null);
  assert.equal(status(env).textContent, "This site doesn't allow showing the translated image");
  assert.deepEqual(env.by('img-swap'), [{ ok: false, tried: 2 }]);
  assert.deepEqual(env.blobs.revoked, env.blobs.created);
});

test('canvas 疊層：游標移開後每格跟著原圖——位置、大小、overflow 裁切、object-fit／object-position、padding；單純平移不重畫', async () => {
  const env = cspEnv();
  const clipEl = env.dom.document.createElement('div');
  clipEl.rect = rectAt(0, 0, 1200, 800);
  clipEl.css = { overflowX: 'hidden', overflowY: 'hidden' };
  env.dom.body.appendChild(clipEl);
  const img = await canvasDone(env, { parent: clipEl });
  leave(env);
  const c = ovOf(env);
  assert.ok(shown(c), '游標移開譯圖留著');
  assert.ok(env.rafq.length > 0, '逐格檢查');
  // 平移（捲動）：位置跟著、不重畫
  img.rect = rectAt(150, 120, 400, 300);
  frame(env);
  assert.deepEqual(cssBox(c), ['150px', '120px', '400px', '300px']);
  assert.equal(draws(c).length, 1, '畫的參數沒變不重畫');
  // 大小變了：重畫
  img.rect = rectAt(150, 120, 200, 150);
  frame(env);
  assert.deepEqual(cssBox(c), ['150px', '120px', '200px', '150px']);
  assert.deepEqual(draws(c).pop(), ['draw', 200, 150, 0, 0, 200, 150]);
  // object-fit: contain（400×150 的框裡放 400×300 的圖 → 200×150 置中）、再改 object-position
  img.rect = rectAt(150, 120, 400, 150);
  img.css = { objectFit: 'contain' };
  frame(env);
  assert.deepEqual(cssBox(c), ['250px', '120px', '200px', '150px']);
  img.css = { objectFit: 'contain', objectPosition: '0% 0%' };
  frame(env);
  assert.deepEqual(cssBox(c), ['150px', '120px', '200px', '150px']);
  // padding／border：只蓋 content-box
  img.rect = rectAt(100, 100, 400, 300);
  img.css = { paddingLeft: '10px', paddingTop: '20px', borderRightWidth: '5px', borderBottomWidth: '5px' };
  frame(env);
  assert.deepEqual(cssBox(c), ['110px', '120px', '385px', '275px']);
  // overflow 祖先裁切：canvas 只蓋可見的部分，譯圖照原本的位置畫（dx 為負）
  img.css = {};
  clipEl.rect = rectAt(100, 100, 200, 300);
  img.rect = rectAt(0, 100, 400, 300);
  frame(env);
  assert.deepEqual(cssBox(c), ['100px', '100px', '200px', '300px']);
  assert.deepEqual(draws(c).pop(), ['draw', 200, 300, -100, 0, 400, 300]);
  // 捲出可見範圍 → 藏；捲回來 → 出現
  img.rect = rectAt(400, 100, 400, 300);
  frame(env);
  assert.ok(!shown(c), '整張在裁切框外');
  img.rect = rectAt(100, 100, 400, 300);
  frame(env);
  assert.ok(shown(c));
  assert.deepEqual(env.by('img-error'), []);
});

test('canvas 疊層：遮擋——透明 <a> 蓋在上面照常顯示；原圖 pointer-events:none、後面的容器有底色 → 照常顯示（祖先不算遮擋）；全蓋住的 modal → 藏、關掉恢復；局部擋住（固定頁首、右上選單）→ 挖空；自己的宿主與完全透明的元素不算', async () => {
  const env = cspEnv();
  const wrap = env.dom.document.createElement('div');
  wrap.css = { backgroundColor: 'rgb(255, 255, 255)' };
  wrap.rect = rectAt(0, 0, 1200, 2000);
  env.dom.body.appendChild(wrap);
  const img = await canvasDone(env, { parent: wrap });
  leave(env);
  frame(env);
  const c = ovOf(env);
  const { body, html } = env.dom;
  const el = (css, rect) => { const e = env.dom.document.createElement('div'); e.css = css; e.rect = rect; env.dom.body.appendChild(e); return e; };
  // 透明連結
  const a = env.dom.document.createElement('a');
  a.rect = img.rect;
  env.dom.body.appendChild(a);
  env.at = () => [a, img, wrap, body, html];
  poke(env);
  frame(env);
  assert.ok(shown(c));
  assert.deepEqual(holesOf(c), [], '透明覆蓋層不挖');
  // 原圖 pointer-events:none：清單裡沒有原圖，一路看到有底色的容器（祖先）
  img.css = { pointerEvents: 'none' };
  env.at = () => [wrap, body, html];
  poke(env);
  frame(env);
  assert.ok(shown(c), '祖先在原圖後面，不算擋');
  assert.deepEqual(holesOf(c), []);
  img.css = {};
  // 全蓋住的 modal（半透明、不透明）→ 藏；關掉 → 下一格恢復
  for (const bg of ['rgba(0, 0, 0, 0.5)', 'rgb(0, 0, 0)']) {
    const modal = el({ backgroundColor: bg }, rectAt(0, 0, 1200, 800));
    env.at = () => [modal, img, wrap, body, html];
    poke(env);
    frame(env);
    assert.ok(!shown(c), bg);
    modal.remove();
    env.at = () => [img, wrap, body, html];
    poke(env);
    frame(env);
    assert.ok(shown(c), `${bg}：關掉恢復`);
  }
  // 固定頁首蓋住上面 50px → 挖掉 canvas 上面那一條
  const header = el({ backgroundColor: 'rgb(255, 255, 255)' }, rectAt(0, 0, 1200, 150));
  env.at = (x, y) => (y < 150 ? [header, img, wrap, body, html] : [img, wrap, body, html]);
  poke(env);
  frame(env);
  assert.ok(shown(c));
  assert.deepEqual(holesOf(c), [[0, 0, 400, 50]]);
  // 右上的下拉選單（背景圖）
  const menu = el({ backgroundImage: 'linear-gradient(red, blue)' }, rectAt(400, 100, 200, 100));
  env.at = (x, y) => (x >= 400 && y < 200 ? [menu, img, wrap, body, html] : [img, wrap, body, html]);
  poke(env);
  frame(env);
  assert.deepEqual(holesOf(c), [[300, 0, 100, 100]]);
  // 選單關掉 → 重畫、不再挖
  env.at = () => [img, wrap, body, html];
  poke(env);
  frame(env);
  assert.deepEqual(holesOf(c), []);
  // 自己的懸浮球、完全透明的有底色元素：不算擋
  const ball = el({ backgroundColor: 'rgb(124, 58, 237)' }, rectAt(0, 0, 1200, 800));
  ball.id = 'yakuru-ball';
  const ghost = el({ backgroundColor: 'rgb(0, 0, 0)', opacity: '0' }, rectAt(0, 0, 1200, 800));
  env.at = () => [ball, ghost, img, wrap, body, html];
  poke(env);
  frame(env);
  assert.ok(shown(c));
  assert.deepEqual(holesOf(c), []);
  // 另一張圖、影片蓋在上面 → 擋
  for (const tag of ['img', 'video']) {
    const top = env.dom.document.createElement(tag);
    top.rect = rectAt(0, 0, 1200, 800);
    env.dom.body.appendChild(top);
    env.at = () => [top, img, wrap, body, html];
    poke(env);
    frame(env);
    assert.ok(!shown(c), tag);
  }
  assert.deepEqual(env.by('img-error'), []);
});

test('canvas 疊層：原圖或祖先的透明度——畫布不跟著淡（opacity 一律 1，原圖在底下不透出來）；連乘到 0 → 藏，淡回來再出現', async () => {
  const env = cspEnv();
  const outer = env.dom.document.createElement('div');
  const inner = env.dom.document.createElement('div');
  outer.appendChild(inner);
  env.dom.body.appendChild(outer);
  const img = await canvasDone(env, { parent: inner });
  leave(env);
  const c = ovOf(env);
  outer.css = { opacity: '0.5' };
  inner.css = { opacity: '0.5' };
  frame(env);
  assert.equal(c.style.props.opacity, undefined, '祖先 0.5×0.5：畫布照樣不透明（不讓原圖的字透出來）');
  assert.ok(shown(c));
  outer.css = { opacity: '0' };
  frame(env);
  assert.ok(!shown(c), '祖先淡出到 0');
  outer.css = {};
  inner.css = {};
  frame(env);
  assert.ok(shown(c));
  assert.equal(c.style.props.opacity, undefined);
  img.css = { opacity: '0.3' };
  frame(env);
  assert.equal(c.style.props.opacity, undefined, '原圖 0.3：畫布仍是 1');
  assert.ok(shown(c));
  img.css = { visibility: 'hidden' };
  frame(env);
  assert.ok(!shown(c), 'visibility:hidden');
});

test('canvas 疊層：每一條還原路徑都拿掉 canvas、收回 bitmap、零殘留——「原」、換頁（pathname／popstate）、圖被移除、網站換圖（currentSrc／src／srcset／<source>）、全螢幕、模組出錯', async () => {
  const cases = [
    ['原', (env) => { clickBtn(env); }, null],
    ['換頁', (env) => { env.loc.pathname = '/next'; frame(env); }, 'nav'],
    ['popstate', (env) => { env.loc.pathname = '/back'; dispatch(env, env.win, 'popstate'); }, 'nav'],
    ['圖被移除', (env, img) => { img.remove(); frame(env); }, 'removed'],
    ['換 currentSrc', (env, img) => { img.currentSrc = 'https://upload.example.org/other.jpg'; frame(env); }, 'site'],
    ['改 src', (env, img) => { img.setAttribute('src', 'https://upload.example.org/other.jpg'); frame(env); }, 'site'],
    ['改 srcset', (env, img) => { img.setAttribute('srcset', 'https://upload.example.org/other.jpg 2x'); frame(env); }, 'site'],
    ['改 <source>', (env, img) => { img.parentNode.children[0].setAttribute('srcset', 'https://upload.example.org/o.webp'); frame(env); }, 'site'],
    ['全螢幕', (env) => { env.dom.document.fullscreenElement = env.dom.body; dispatch(env, env.dom.document, 'fullscreenchange'); }, 'fullscreen'],
    ['模組出錯', (env, img) => { img.getBoundingClientRect = () => { throw new Error('boom'); }; frame(env); }, null],
  ];
  for (const [label, mutate, why] of cases) {
    const env = cspEnv();
    const pic = env.dom.document.createElement('picture');
    env.dom.body.appendChild(pic);
    const s1 = env.dom.document.createElement('source');
    s1.setAttribute('srcset', 'https://upload.example.org/a.webp');
    pic.appendChild(s1);
    const img = await canvasDone(env, { parent: pic });
    assert.ok(shown(ovOf(env)), label);
    const before = { img: { ...img.attrs }, s1: { ...s1.attrs } };
    mutate(env, img);
    assert.equal(ovOf(env), null, `${label}：canvas 拿掉`);
    assert.equal(env.bitmaps[0].closed, true, `${label}：bitmap 收回`);
    if (why) assert.deepEqual(env.by('img-clear').map((d) => d.why), [why], label);
    if (label === '模組出錯') {
      assert.equal(env.by('img-error').length, 1, label);
      assert.equal(host(env), null, '模組停用、宿主拿掉');
      continue;
    }
    if (why !== 'site') assert.deepEqual([img.attrs, s1.attrs], [before.img, before.s1], `${label}：原圖沒被動過`);
    leave(env);
    frame(env);
    assert.deepEqual(kids(env).map((k) => k.tagName), ['STYLE'], `${label}：宿主只剩樣式`);
    assert.equal(env.rafq.length, 0, `${label}：rAF 停了`);
    assert.equal(env.clock.timers.size, 0, label);
    assert.deepEqual(env.by('img-error'), [], label);
  }
});

test('canvas 疊層：解碼還沒好就換頁、網站換圖、圖被移除（下一格還沒檢查）、全螢幕、模組停用 → 解碼好了立刻收回 bitmap、不掛 canvas、不記成功', async () => {
  const cases = [
    ['換頁', (env) => { env.loc.pathname = '/next'; frame(env); }],
    ['網站換圖', (env, img) => { img.currentSrc = 'https://upload.example.org/other.jpg'; frame(env); }],
    ['網站換圖（下一格還沒跑）', (env, img) => { img.currentSrc = 'https://upload.example.org/other.jpg'; }],
    ['圖被移除（下一格還沒跑）', (env, img) => { img.remove(); }],
    ['全螢幕', (env) => { env.dom.document.fullscreenElement = env.dom.body; dispatch(env, env.dom.document, 'fullscreenchange'); }],
    ['模組停用', (env, img) => { img.getBoundingClientRect = () => { throw new Error('boom'); }; frame(env); }],
  ];
  for (const [label, mutate] of cases) {
    const env = cspEnv();
    let open;
    env.makeBitmap = () => new Promise((r) => { open = r; });
    const img = await canvasDone(env);
    assert.equal(env.bitmapArgs.length, 1, label);
    assert.equal(ovOf(env), null, `${label}：還在解碼`);
    mutate(env, img);
    const bmp = fakeBitmap(env);
    open(bmp);
    await settle(env);
    assert.equal(bmp.closed, true, `${label}：bitmap 收回`);
    assert.equal(ovOf(env), null, label);
    assert.equal(env.by('img-swap').length, 0, `${label}：不記成功或失敗`);
    assert.equal(img.getAttribute('src'), PLAIN, label);
  }
  // 解碼失敗回來時已經換頁 → 只記一行、不提示
  const env = cspEnv();
  let fail;
  env.makeBitmap = () => new Promise((r, j) => { fail = j; });
  await canvasDone(env);
  env.loc.pathname = '/next';
  frame(env);
  fail(new Error('decode'));
  await settle(env);
  assert.equal(status(env), null);
  assert.deepEqual(env.by('img-bitmap'), [{ ok: false, stale: true }]);
  assert.equal(env.by('img-swap').length, 0);
  assert.deepEqual(env.by('img-error'), []);
});

test('canvas 疊層：解碼失敗、bitmap 寬高 0、getContext 回 null、drawImage 拋錯 → 收回 bitmap、提示「這個網站不允許顯示譯圖」、原圖不動、模組照常', async () => {
  const cases = [
    ['解碼失敗', (env) => { env.makeBitmap = () => Promise.reject(new Error('decode')); }],
    ['寬高 0', (env) => { env.makeBitmap = () => Promise.resolve(fakeBitmap(env, 0, 600)); }],
    ['getContext 回 null', (env) => { env.dom.ctl.ctx2d = null; }],
    ['drawImage 拋錯', (env) => { env.dom.ctl.drawThrows = true; }],
  ];
  for (const [label, setup] of cases) {
    const env = cspEnv();
    setup(env);
    const img = addImg(env);
    const attrs = { ...img.attrs };
    hover(env, img);
    await done(env, await trigger(env));
    assert.equal(ovOf(env), null, label);
    for (const b of env.bitmaps) assert.equal(b.closed, true, `${label}：bitmap 收回`);
    assert.equal(status(env).textContent, "This site doesn't allow showing the translated image", label);
    assert.equal(btn(env).textContent, 'T', label);
    assert.deepEqual(img.attrs, attrs, label);
    assert.ok(!env.by('img-swap').some((d) => d.ok), `${label}：不記成功`);
    if (label === 'drawImage 拋錯') assert.deepEqual(env.by('img-canvas'), [{ ok: false, where: 'draw' }]);
    else assert.deepEqual(env.by('img-swap'), [{ ok: false, tried: 2, kind: 'canvas' }], label);
    assert.deepEqual(env.by('img-error'), [], `${label}：模組沒停`);
    // 提示過後還能再翻（模組照常）
    env.clock.runTimers(4000);
    env.dom.ctl.ctx2d = undefined;
    env.dom.ctl.drawThrows = false;
    env.makeBitmap = () => Promise.resolve(fakeBitmap(env));
    hover(env, img);
    await done(env, await trigger(env));
    assert.ok(shown(ovOf(env)), `${label}：再按一次照常畫上`);
  }
});

test('canvas 疊層：A126 同源大內嵌框裡一樣能用（canvas 掛在框自己的宿主、座標用框自己的視窗）', async () => {
  const env = cspEnv({ iframe: 'same-large' });
  await canvasDone(env);
  const c = ovOf(env);
  assert.ok(shown(c));
  assert.equal(c.parentNode, host(env)._shadow);
  assert.deepEqual(cssBox(c), ['100px', '100px', '400px', '300px']);
});
// ===========================================================================
// Codex 審查 8b5ef10：小遮擋漏挖、transform 縮放、透明度
// ===========================================================================

test('canvas 疊層（純邏輯）縮放倍率：imageContentBox 的 padding／border 乘倍率再扣；imageCanvasLayout 的原始大小與 object-position 的 px 乘倍率', () => {
  const css = { paddingLeft: '10px', paddingTop: '10px', paddingRight: '10px', paddingBottom: '10px' };
  assert.deepEqual(us.imageContentBox(rectAt(0, 0, 840, 640), css, 2, 2), { left: 20, top: 20, right: 820, bottom: 620 }, 'scale(2)');
  assert.deepEqual(us.imageContentBox(rectAt(0, 0, 840, 640), css), { left: 10, top: 10, right: 830, bottom: 630 }, '沒給倍率＝1');
  const C = { left: 0, top: 0, right: 800, bottom: 600 };
  const ALL = { left: -1e4, top: -1e4, right: 1e4, bottom: 1e4 };
  assert.deepEqual(us.imageCanvasLayout(C, ALL, 1200, 800, 200, 100, 'none', '50% 50%', 2, 2),
    { left: 200, top: 200, width: 400, height: 200, dx: 0, dy: 0, dw: 400, dh: 200 }, 'none：畫面上是原始大小×2');
  assert.deepEqual(us.imageCanvasLayout(C, ALL, 1200, 800, 200, 100, 'none', '10px 0%', 2, 2),
    { left: 20, top: 0, width: 400, height: 200, dx: 0, dy: 0, dw: 400, dh: 200 }, 'px 位移也×2');
  assert.deepEqual(us.imageCanvasLayout(C, ALL, 1200, 800, 400, 300, 'contain', '50% 50%', 2, 2),
    { left: 0, top: 0, width: 800, height: 600, dx: 0, dy: 0, dw: 800, dh: 600 }, 'contain 不受影響');
});

test('canvas 疊層：transform 縮放——用 getBoundingClientRect ÷ offsetWidth 算倍率；scale(2)＋padding 對準內容；object-fit:none 的大小跟著放大；量不到 offsetWidth 當 1', async () => {
  const env = cspEnv();
  const img = await canvasDone(env);
  leave(env);
  const c = ovOf(env);
  // scale(2)：版面上 420×320（內容 400×300＋padding 10），畫面上 840×640
  Object.assign(img, { offsetWidth: 420, offsetHeight: 320 });
  img.rect = rectAt(0, 0, 840, 640);
  img.css = { paddingLeft: '10px', paddingTop: '10px', paddingRight: '10px', paddingBottom: '10px' };
  frame(env);
  assert.deepEqual(cssBox(c), ['20px', '20px', '800px', '600px'], '內容在畫面上是 (20,20)–(820,620)');
  // object-fit:none、原始 200×100：畫面上是 400×200 置中
  Object.assign(img, { offsetWidth: 400, offsetHeight: 300, naturalWidth: 200, naturalHeight: 100 });
  img.rect = rectAt(0, 0, 800, 600);
  img.css = { objectFit: 'none' };
  frame(env);
  assert.deepEqual(cssBox(c), ['200px', '200px', '400px', '200px']);
  // offsetWidth 是 0（量不到）→ 倍率 1
  Object.assign(img, { offsetWidth: 0, offsetHeight: 0 });
  frame(env);
  assert.deepEqual(cssBox(c), ['300px', '250px', '200px', '100px']);
});

test('canvas 疊層：小遮擋（不透明選單落在舊的九個取樣點之間）也要挖空——取樣是間距從 32px 起的網格（總點數最多 430）', async () => {
  const env = cspEnv();
  const img = await canvasDone(env);
  leave(env);
  frame(env);
  const c = ovOf(env);
  const { body, html } = env.dom;
  const menu = env.dom.document.createElement('div');
  menu.css = { backgroundColor: 'rgb(255, 255, 255)' };
  menu.rect = rectAt(180, 160, 80, 50);
  env.dom.body.appendChild(menu);
  const inMenu = (x, y) => x >= 180 && x <= 260 && y >= 160 && y <= 210;
  let calls = 0;
  env.at = (x, y) => { calls++; return inMenu(x, y) ? [menu, img, body, html] : [img, body, html]; };
  poke(env);
  frame(env);
  assert.ok(shown(c));
  assert.deepEqual(holesOf(c), [[80, 60, 80, 50]], '選單那一塊挖空');
  assert.ok(calls > 9 && calls <= 430, `取樣點數 ${calls}`);
  // 大圖：點數不超過 430
  const big = cspEnv();
  const bimg = await canvasDone(big, { rect: rectAt(0, 0, 1200, 800), nw: 1200, nh: 800 });
  leave(big);
  let n = 0;
  big.at = () => { n++; return [bimg, big.dom.body, big.dom.html]; };
  poke(big);
  frame(big);
  assert.ok(n > 100 && n <= 430, `大圖取樣點數 ${n}`);
});

test('canvas 疊層：遮擋不每格取樣——只在版面變了、捲動、縮放視窗、DOM 變動、滑到的元素換了（mouseover／mouseout）之後的下一格重取一次；pointermove 不觸發；監看只在有畫布時掛', async () => {
  const env = cspEnv();
  const img = addImg(env);
  hover(env, img);
  assert.equal(occMos(env).length, 0, '還沒有畫布：不看 DOM');
  const sr = () => env.win.ls.filter((l) => l.type === 'scroll' || l.type === 'resize').length;
  const MOUSE = ['mouseover', 'mouseout'];
  const ms = () => env.dom.document.ls.filter((l) => MOUSE.includes(l.type) && l.capture).length;
  const srIdle = sr();
  const msIdle = ms();
  await done(env, await trigger(env));
  assert.equal(sr(), srIdle + 2, '有畫布：多聽捲動與縮放視窗');
  assert.equal(ms(), msIdle + 2, '有畫布：document 捕獲 mouseover／mouseout');
  const watch = occMos(env);
  assert.equal(watch.length, 1, '有畫布：看 document 的 childList／attributes／subtree');
  leave(env);
  frame(env);
  let calls = 0;
  const { body, html } = env.dom;
  // 只算畫布範圍裡的點（游標移動時找圖的 scan 在畫布外）
  env.at = (x, y) => { if (x >= 100 && x <= 500 && y >= 100 && y <= 400) calls++; return [img, body, html]; };
  frame(env);
  frame(env);
  frame(env);
  assert.equal(calls, 0, '沒有觸發：不重取');
  const step = (label, fire) => {
    const before = calls;
    fire();
    frame(env);
    assert.ok(calls > before, `${label}：下一格重取`);
    const after = calls;
    frame(env);
    frame(env);
    assert.equal(calls, after, `${label}：只取一次、之後用快取`);
  };
  step('DOM 變動', () => poke(env));
  step('捲動', () => dispatch(env, env.win, 'scroll'));
  step('縮放視窗', () => dispatch(env, env.win, 'resize'));
  step('滑進別的元素（mouseover）', () => dispatch(env, env.dom.body, 'mouseover', { clientX: 1000, clientY: 700 }));
  step('滑出元素（mouseout）', () => dispatch(env, env.dom.body, 'mouseout', { clientX: 1000, clientY: 700 }));
  // pointermove（同一個元素上移動，:hover 不會變）：不重取
  const pm = calls;
  dispatch(env, env.dom.body, 'pointermove', { clientX: 1000, clientY: 700 });
  frame(env);
  frame(env);
  assert.equal(calls, pm, 'pointermove 不觸發重取');
  step('版面變了', () => { img.rect = rectAt(110, 100, 400, 300); });
  // 收掉畫布 → 監看與捲動／縮放監聽都拿掉
  hover(env, img);
  clickBtn(env);
  assert.equal(ovOf(env), null);
  assert.equal(watch[0].on, false, '畫布全收掉就 disconnect');
  assert.equal(sr(), srIdle, '捲動／縮放監聽拿掉');
  assert.equal(ms(), msIdle, 'mouseover／mouseout 監聽拿掉');
  assert.deepEqual(env.by('img-error'), []);
});

// ===========================================================================
// Codex 驗收 8b5ef10 之後：大圖的一般選單、CSS 動畫期間的遮擋
// ===========================================================================

test('canvas 疊層：大圖（1200×800）上 (180,160)、80×50 的不透明選單也要挖空（點數上限 430、間距從 32px 起放大）', async () => {
  const env = cspEnv();
  const img = await canvasDone(env, { rect: rectAt(0, 0, 1200, 800), nw: 1200, nh: 800 });
  leave(env);
  frame(env);
  const c = ovOf(env);
  const { body, html } = env.dom;
  const menu = env.dom.document.createElement('div');
  menu.css = { backgroundColor: 'rgb(255, 255, 255)' };
  menu.rect = rectAt(180, 160, 80, 50);
  env.dom.body.appendChild(menu);
  let n = 0;
  env.at = (x, y) => { n++; return x >= 180 && x <= 260 && y >= 160 && y <= 210 ? [menu, img, body, html] : [img, body, html]; };
  poke(env);
  frame(env);
  assert.ok(shown(c));
  assert.deepEqual(holesOf(c), [[180, 160, 80, 50]], '選單那一塊挖空');
  assert.ok(n > 100 && n <= 430, `取樣點數 ${n}`);
});

test('canvas 疊層：CSS 動畫／transition 期間每格重取遮擋（挖空跟著滑進來的選單走）；結束、取消或元素被移除後回到只在觸發時重取；自己的宿主不算；畫布收掉就拆監聽、清空', async () => {
  const env = cspEnv();
  const img = addImg(env);
  hover(env, img);
  const ANIM = ['transitionrun', 'animationstart', 'transitionend', 'transitioncancel', 'animationend', 'animationcancel'];
  const an = () => env.dom.document.ls.filter((l) => ANIM.includes(l.type) && l.capture).length;
  const anIdle = an();
  await done(env, await trigger(env));
  assert.equal(an(), anIdle + ANIM.length, '有畫布：document 捕獲動畫開始／結束');
  assert.equal(env.dom.document.ls.filter((l) => l.type === 'transitionstart').length, 0, 'transitionstart 不聽（和 transitionrun 同一個屬性會各來一次）');
  leave(env);
  frame(env);
  const c = ovOf(env);
  const { body, html } = env.dom;
  const menu = env.dom.document.createElement('div');
  menu.css = { backgroundColor: 'rgb(255, 255, 255)' };
  menu.rect = rectAt(100, 40, 120, 60);
  env.dom.body.appendChild(menu);
  let calls = 0;
  const inside = (r, x, y) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  env.at = (x, y) => {
    if (x >= 100 && x <= 500 && y >= 100 && y <= 400) calls++;
    return inside(menu.rect, x, y) ? [menu, img, body, html] : [img, body, html];
  };
  // 選單往下滑進來：只有開始那一下有事件（class 變了的 DOM 變動也只有一次），之後每格挖空跟著走
  dispatch(env, menu, 'transitionrun');
  dispatch(env, menu, 'transitionstart');
  for (const top of [60, 80, 100]) {
    menu.rect = rectAt(100, top, 120, 60);
    frame(env);
    assert.deepEqual(holesOf(c), [[0, 0, 120, top + 60 - 100]], `選單 top=${top}`);
  }
  // 結束 → 不再每格取樣
  dispatch(env, menu, 'transitionend');
  frame(env);
  const after = calls;
  frame(env);
  frame(env);
  assert.equal(calls, after, '動畫結束後不每格取樣');
  // 取消也一樣
  dispatch(env, menu, 'animationstart');
  frame(env);
  const a1 = calls;
  frame(env);
  assert.ok(calls > a1, '動畫中每格取樣');
  dispatch(env, menu, 'animationcancel');
  frame(env);
  const a2 = calls;
  frame(env);
  assert.equal(calls, a2, '取消後不每格取樣');
  // 動畫中的元素被網站移除（收不到結束事件）→ 下一格從集合拿掉
  const spinner = env.dom.document.createElement('div');
  spinner.rect = rectAt(200, 200, 40, 40);   // 在畫布上
  env.dom.body.appendChild(spinner);
  dispatch(env, spinner, 'animationstart');
  frame(env);
  spinner.remove();
  frame(env);
  const r1 = calls;
  frame(env);
  frame(env);
  assert.equal(calls, r1, '被移除的元素不再讓每格取樣');
  // 自己宿主上的動畫（按鈕的轉圈）不算
  dispatch(env, host(env), 'animationstart');
  frame(env);
  const h1 = calls;
  frame(env);
  frame(env);
  assert.equal(calls, h1, '自己的宿主不算');
  // 動畫中收掉畫布 → 拆監聽；之後再翻一次，舊的動畫元素不殘留
  dispatch(env, menu, 'animationstart');
  hover(env, img);
  clickBtn(env);
  assert.equal(ovOf(env), null);
  assert.equal(an(), anIdle, '畫布收掉：拆掉動畫監聽');
  hover(env, img);
  await done(env, await trigger(env));
  leave(env);
  frame(env);
  const z = calls;
  frame(env);
  frame(env);
  assert.equal(calls, z, '集合已清空：重新換上後不每格取樣');
  assert.deepEqual(env.by('img-error'), []);
});

// ===========================================================================
// 最後一輪：只有和畫布重疊的動畫才每格重取、同一個元素多個屬性的 transition、50px 選單保證碰得到
// ===========================================================================

test('canvas 疊層：1200×800 的畫布上，50px 高的選單不論放在哪個高度都碰得到（點數上限 430 → 間距不超過 50px）', async () => {
  const env = cspEnv();
  const img = await canvasDone(env, { rect: rectAt(0, 0, 1200, 800), nw: 1200, nh: 800 });
  leave(env);
  frame(env);
  const c = ovOf(env);
  const { body, html } = env.dom;
  const menu = env.dom.document.createElement('div');
  menu.css = { backgroundColor: 'rgb(255, 255, 255)' };
  env.dom.body.appendChild(menu);
  const missed = [];
  for (let top = 2; top <= 748; top++) {
    menu.rect = rectAt(180, top, 80, 50);
    env.at = (x, y) => (x >= 180 && x <= 260 && y >= top && y <= top + 50 ? [menu, img, body, html] : [img, body, html]);
    poke(env);
    frame(env);
    if (holesOf(c).length !== 1) missed.push(top);
  }
  assert.deepEqual(missed, [], '沒有漏掉的高度');
});

test('canvas 疊層：只有和畫布重疊的動畫才每格重取——畫布外的無限動畫（頁首載入圈）每格 0 次 elementsFromPoint、只量它的框；選單從外面滑進來才開始重取，滑出去那一格再取一次就停', async () => {
  const env = cspEnv();
  const img = await canvasDone(env);
  leave(env);
  frame(env);
  const c = ovOf(env);
  const { body, html } = env.dom;
  let calls = 0;
  const inside = (r, x, y) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  const menu = env.dom.document.createElement('div');
  menu.css = { backgroundColor: 'rgb(255, 255, 255)' };
  menu.rect = rectAt(100, 0, 120, 60);   // 畫布（100,100 起 400×300）上面、不重疊
  env.dom.body.appendChild(menu);
  env.at = (x, y) => { calls++; return inside(menu.rect, x, y) ? [menu, img, body, html] : [img, body, html]; };
  // 頁首的載入圈：無限動畫、在畫布外
  const spinner = env.dom.document.createElement('div');
  spinner.rect = rectAt(10, 10, 30, 30);
  let measured = 0;
  spinner.getBoundingClientRect = () => { measured++; return { ...spinner.rect }; };
  env.dom.body.appendChild(spinner);
  dispatch(env, spinner, 'animationstart', { animationName: 'spin' });
  frame(env);
  const base = calls;
  const m0 = measured;
  frame(env);
  frame(env);
  frame(env);
  assert.equal(calls, base, '畫布外的無限動畫：每格 0 次 elementsFromPoint');
  assert.ok(measured > m0, '只量動畫元素的框');
  // 選單開始滑（還在畫布外）：不重取
  dispatch(env, menu, 'transitionrun', { propertyName: 'transform' });
  frame(env);
  frame(env);
  assert.equal(calls, base, '還沒碰到畫布');
  // 滑進來：開始每格重取，挖空跟著走
  for (const top of [60, 80]) {
    menu.rect = rectAt(100, top, 120, 60);
    const before = calls;
    frame(env);
    assert.ok(calls > before, `top=${top}：重疊就重取`);
    assert.deepEqual(holesOf(c), [[0, 0, 120, top - 40]], `top=${top}`);
  }
  // 滑出去（動畫還沒結束）：那一格再取一次、挖空補回，之後就停
  menu.rect = rectAt(100, 20, 120, 60);
  const out = calls;
  frame(env);
  assert.ok(calls > out, '滑出去那一格再取一次');
  assert.deepEqual(holesOf(c), [], '挖空補回');
  const stop = calls;
  frame(env);
  frame(env);
  assert.equal(calls, stop, '之後不再每格取樣');
  assert.deepEqual(env.by('img-error'), []);
});

test('canvas 疊層：同一個元素兩個屬性在 transition——transitionrun 與 transitionstart 不重複算；只結束一個仍在動畫中，兩個都結束才停', async () => {
  const env = cspEnv();
  const img = await canvasDone(env);
  leave(env);
  frame(env);
  const { body, html } = env.dom;
  let calls = 0;
  const menu = env.dom.document.createElement('div');
  menu.css = { backgroundColor: 'rgb(255, 255, 255)' };
  menu.rect = rectAt(100, 100, 120, 60);   // 在畫布上
  env.dom.body.appendChild(menu);
  env.at = () => { calls++; return [menu, img, body, html]; };
  for (const prop of ['opacity', 'transform']) {
    dispatch(env, menu, 'transitionrun', { propertyName: prop });
    dispatch(env, menu, 'transitionstart', { propertyName: prop });
  }
  const still = (label) => { const b = calls; frame(env); assert.ok(calls > b, label); };
  still('兩個屬性都在跑');
  dispatch(env, menu, 'transitionend', { propertyName: 'opacity' });
  still('只結束一個：仍在動畫中');
  still('只結束一個：下一格也照樣取');
  dispatch(env, menu, 'transitioncancel', { propertyName: 'transform' });
  frame(env);   // 結束後補取一次
  const done2 = calls;
  frame(env);
  frame(env);
  assert.equal(calls, done2, '兩個都結束才停');
  // 沒看到開始的結束事件（畫布出現前就開始的動畫）不影響
  dispatch(env, menu, 'transitionend', { propertyName: 'color' });
  frame(env);
  const z = calls;
  frame(env);
  assert.equal(calls, z);
  assert.deepEqual(env.by('img-error'), []);
});

// ===========================================================================
// 翻譯畫面這一頁（plans/yakuru-page-capture.md）：canvas、blob: 圖、blob: 背景圖；Alt+P、選單、懸浮球面板
// ===========================================================================

const CONTENT_SETTINGS = (patch) => ({ ...SETTINGS(patch), meta: { imageContent: true } });
// 翻頁後自動翻譯（跟讀）關掉：0.16.17 起「按一次翻一頁」的測試照舊（plans/yakuru-page-follow.md E）
const NOFOLLOW = () => CONTENT_SETTINGS({ image: { follow: false } });
// 設定快照就說關了（Alt+P 當下就不進跟讀；還沒讀回設定之前的行為也照舊）
const NOFOLLOW_CACHE = () => JSON.stringify(us.settingsCacheFrom({ general: {}, image: { enabled: true, minSize: 100, follow: false } }));
const BLOB_URL = 'blob:https://example.com/page-1';
const BG_URL = 'blob:https://comic.example/p1';
const PAGE_MENU = us.MESSAGES.en.menuTranslatePageImage;
const pageEnv = (opts = {}) => makeEnv({ gmStore: paired(), bitmap: true, fakeNow: true, ...opts });
function addCanvas(env, { rect = rectAt(200, 0, 800, 800), w = 1600, h = 1600, content = 'page-1', css = {}, tainted = false, parent = env.dom.body } = {}) {
  const c = env.dom.document.createElement('canvas');
  Object.assign(c, { rect, css, content, tainted, page: true });
  c.width = w;
  c.height = h;
  parent.appendChild(c);
  return c;
}
function addBlobImg(env, opts = {}) {
  const img = addImg(env, { url: BLOB_URL, nw: 1600, nh: 2400, rect: rectAt(300, 0, 533, 800), ...opts });
  img.content = 'blob-page';
  return img;
}
function addBg(env, { url = BG_URL, rect = rectAt(100, 0, 1000, 800), css = {} } = {}) {
  const d = env.dom.document.createElement('div');
  d.rect = rect;
  d.css = { backgroundImage: `url("${url}")`, backgroundRepeat: 'no-repeat', backgroundAttachment: 'scroll', backgroundSize: 'contain', backgroundPosition: '50% 50%', ...css };
  env.dom.ctl.images[url] = { w: 1275, h: 1800, content: `bg:${url}` };
  env.dom.body.appendChild(d);
  return d;
}
// elementsFromPoint：照 els 的順序（上層在前）回包含那一點的元素，最後是 body、html
function stack(env, els) {
  env.at = (x, y) => [...els.filter((e) => x >= e.rect.left && x < e.rect.right && y >= e.rect.top && y < e.rect.bottom), env.dom.body, env.dom.html];
}
const pageKey = (env, init = {}) => dispatch(env, env.dom.body, 'keydown', { altKey: true, code: 'KeyP', key: 'p', ...init });
// Alt+P → 每一筆設定請求回伺服器設定 → 等擷取 → 回 { ev, subs（在飛的交件；號碼牌傳輸層對本機一次只放行一筆，所以最多一筆）}
async function pageGo(env, settings = CONTENT_SETTINGS()) {
  const ev = pageKey(env);
  for (const r of live(env, '/api/settings')) reply(r, 200, settings);
  await settle(env, 8);
  return { ev, subs: live(env, SUBMIT) };
}
// 交件一筆一筆回 done（下一筆才會送出），回全部交件的 body
async function doneAll(env, result = RESULT) {
  const out = [];
  for (let i = 0, s = last(env, SUBMIT); s && i < 10; i++, s = last(env, SUBMIT)) {
    out.push(s.body);
    await done(env, s, result);
  }
  return out;
}
const pageCanvases = (env) => env.dom.ctl.contexts.filter((c) => c.page);
const jpegOf = (b64) => Buffer.from(b64, 'base64').toString();

test('翻譯畫面這一頁（閒置）：多一個 keydown 監聽；沒有任何計時器、請求、取樣；選單沒有多一項', async () => {
  const env = pageEnv();
  addCanvas(env);
  await settle(env);
  assert.ok(env.win.ls.some((l) => l.type === 'keydown' && l.capture), 'Alt+P 在捕獲階段聽');
  assert.equal(env.requests.length, 0);
  assert.equal(env.clock.timers.size, 0);
  assert.equal(env.dom.ctl.contexts.length, 0, '閒置不讀像素');
  assert.ok(!env.menu.some((m) => m.label === PAGE_MENU));
  assert.deepEqual(env.by('img-page'), []);
});

test('翻譯畫面這一頁：Alt+P 挑到 canvas、blob 圖、背景圖各送一筆內容（JPEG、不帶網址）；畫成疊層／換 src；絕不對網頁的 canvas 呼叫 getContext', async () => {
  const env = pageEnv();
  const cv = addCanvas(env, { rect: rectAt(0, 0, 400, 800) });
  const img = addBlobImg(env, { rect: rectAt(400, 0, 400, 800) });
  const bg = addBg(env, { rect: rectAt(800, 0, 400, 800) });
  stack(env, [cv, img, bg]);
  const { ev } = await pageGo(env);
  assert.equal(ev.defaultPrevented, true, '找到候選才攔下');
  assert.equal(env.requests.filter((r) => r.path === '/api/settings').length, 3, '三張各按一次「譯」');
  const bodies = await doneAll(env);
  assert.equal(bodies.length, 3);
  for (const b of bodies) {
    assert.deepEqual(Object.keys(b).sort(), ['imageBase64', 'maxBlocks', 'mediaType', 'pageOrigin', 'targetLang', 'urgent']);
    assert.equal(b.mediaType, 'image/jpeg');
    assert.equal(b.url, undefined);
  }
  assert.deepEqual(bodies.map((b) => jpegOf(b.imageBase64)).sort(), ['JPEG:bg:blob:https://comic.example/p1:0.92', 'JPEG:blob-page:0.92', 'JPEG:page-1:0.92']);
  assert.deepEqual(env.by('img-page').filter((d) => d.action === 'start').map((d) => [d.n, d.kinds.split(',').sort().join(','), d.unreadable, d.trigger]),
    [[3, 'bg,blob,canvas', 0, 'key']]);
  assert.deepEqual(env.by('img-capture').map((d) => [d.ok, d.kind, d.q]).sort(), [[true, 'bg', 0.92], [true, 'blob', 0.92], [true, 'canvas', 0.92]]);
  // 擷取：照來源原始大小（canvas 的 width／height、圖的 naturalWidth／Height、背景圖載入後的自然尺寸）
  assert.deepEqual(env.dom.ctl.toBlobs.map((b) => `${b.w}x${b.h}`).sort(), ['1275x1800', '1600x1600', '1600x2400']);
  frame(env);
  // canvas 與背景圖：疊層；blob 圖：換 src（網頁的 canvas 與背景圖的元素一個屬性都不動）
  assert.equal(part(env, 'ov').length, 2);
  assert.ok(part(env, 'ov').every(shown));
  assert.match(img.getAttribute('src'), /^blob:https:\/\/example\.com\/\d+$/);
  assert.notEqual(img.getAttribute('src'), BLOB_URL);
  assert.deepEqual(Object.keys(cv.attrs), []);
  assert.equal(bg.style.getPropertyValue('background-image'), '');
  assert.deepEqual(pageCanvases(env), [], '從頭到尾沒有對網頁的 canvas 呼叫 getContext');
  assert.deepEqual(env.by('img-error'), []);
  // 診斷不帶網址與內容
  const all = JSON.stringify(env.logs);
  for (const s of ['comic.example', 'page-1', 'JPEG', bodies[0].imageBase64.slice(0, 12)]) assert.ok(!all.includes(s), s);
});

test('翻譯畫面這一頁：再按一次 Alt+P → 畫面上在翻、翻好的全部還原（疊層拿掉、blob 圖寫回原網址、請求作廢）', async () => {
  const env = pageEnv();
  const cv = addCanvas(env, { rect: rectAt(0, 0, 600, 800) });
  const img = addBlobImg(env, { rect: rectAt(600, 0, 600, 800) });
  stack(env, [cv, img]);
  const { subs } = await pageGo(env);
  const first = jpegOf(subs[0].body.imageBase64);
  await done(env, subs[0]);   // 一張翻好、一張還在翻
  const second = last(env, SUBMIT);
  assert.ok(second);
  frame(env);
  assert.ok(first === 'JPEG:page-1:0.92' ? shown(ovOf(env)) : img.getAttribute('src') !== BLOB_URL, '第一張翻好了');
  const ev = pageKey(env);
  assert.equal(ev.defaultPrevented, true);
  assert.equal(ovOf(env), null);
  assert.equal(img.getAttribute('src'), BLOB_URL);
  assert.deepEqual(env.by('img-page').filter((d) => d.action === 'restore').map((d) => d.n), [2]);
  // 還在翻的那筆作廢：晚到的結果不換、不記結果
  const results = env.by('img-result').length;
  await done(env, second);
  frame(env);
  assert.equal(ovOf(env), null);
  assert.equal(img.getAttribute('src'), BLOB_URL);
  assert.equal(env.by('img-result').length, results);
  await settle(env);
  frame(env);
  assert.deepEqual(kids(env).map((k) => k.tagName), ['STYLE'], '宿主只剩樣式');
  // 再按一次又開始翻
  await pageGo(env);
  assert.equal((await doneAll(env)).length, 2);
});

test('翻譯畫面這一頁：超過 4 個只取看得到面積最大的 4 個；被不透明元素擋住的不挑、透明覆蓋層穿過去；空白 canvas 不挑；沒有候選時不攔 Alt+P', async () => {
  {
    const env = pageEnv();
    const cs = [800, 700, 600, 500, 400].map((h, i) => addCanvas(env, { rect: rectAt(i * 240, 0, 240, h), content: `p${i}` }));
    stack(env, cs);
    await pageGo(env);
    assert.deepEqual((await doneAll(env)).map((b) => jpegOf(b.imageBase64)).sort(), ['JPEG:p0:0.92', 'JPEG:p1:0.92', 'JPEG:p2:0.92', 'JPEG:p3:0.92']);
  }
  {
    const env = pageEnv();
    const cv = addCanvas(env, { rect: rectAt(0, 0, 1200, 800) });
    const cover = env.dom.document.createElement('div');
    cover.rect = rectAt(0, 0, 1200, 800);
    cover.css = { backgroundColor: 'rgb(255, 255, 255)' };
    env.dom.body.appendChild(cover);
    stack(env, [cover, cv]);
    const ev = pageKey(env);
    assert.equal(ev.defaultPrevented, false, '沒有候選：不攔、什麼都不做');
    assert.equal(env.requests.length, 0);
    assert.deepEqual(env.by('img-page').map((d) => d.action), ['none']);
    cover.css = {};   // 透明的操作層：穿過去
    const { ev: ev2, subs } = await pageGo(env);
    assert.equal(ev2.defaultPrevented, true);
    assert.equal(subs.length, 1);
  }
  {
    const env = pageEnv();
    const blank = addCanvas(env, { rect: rectAt(0, 0, 600, 800), content: 'blank' });
    stack(env, [blank]);
    const ev = pageKey(env);
    assert.equal(ev.defaultPrevented, false, '一片同色（還沒畫）不算候選');
    assert.equal(env.requests.length, 0);
    const small = pageEnv();
    stack(small, [addCanvas(small, { rect: rectAt(0, 0, 300, 300) })]);   // 90000 < 視窗的 10%（96000）
    assert.equal(pageKey(small).defaultPrevented, false);
    assert.equal(small.clock.timers.size, 0);
  }
});

test('翻譯畫面這一頁：被跨來源圖污染的 canvas → 那一張顯示「讀不到」、不送請求，幾秒後收起；其他可讀的照常送', async () => {
  const env = pageEnv();
  const bad = addCanvas(env, { rect: rectAt(0, 0, 600, 800), tainted: true });
  const ok = addCanvas(env, { rect: rectAt(600, 0, 600, 800), content: 'ok-page' });
  stack(env, [bad, ok]);
  const { ev, subs } = await pageGo(env);
  assert.equal(ev.defaultPrevented, true);
  assert.equal(subs.length, 1);
  assert.equal(jpegOf(subs[0].body.imageBase64), 'JPEG:ok-page:0.92');
  assert.equal(env.requests.filter((r) => r.path === '/api/settings').length, 1, '讀不到的那張連設定都不讀');
  const tips = part(env, 'st').map((s) => s.textContent);
  assert.ok(tips.includes(us.MESSAGES.en.imgPageUnreadable), tips.join('|'));
  assert.equal(env.by('img-page').find((d) => d.action === 'start').unreadable, 1);
  env.clock.runTimers(4000);
  frame(env);
  assert.ok(!part(env, 'st').map((s) => s.textContent).includes(us.MESSAGES.en.imgPageUnreadable), '幾秒後收起');
  // 全部讀不到：照樣攔下（有候選），只顯示提示
  const env2 = pageEnv();
  stack(env2, [addCanvas(env2, { rect: rectAt(0, 0, 1200, 800), tainted: true })]);
  assert.equal(pageKey(env2).defaultPrevented, true);
  assert.equal(env2.requests.length, 0);
  assert.equal(status(env2).textContent, us.MESSAGES.en.imgPageUnreadable);
  assert.deepEqual(pageCanvases(env2), []);
});

test('翻譯畫面這一頁（canvas 換頁）：請求進行中簽章變了 → 請求作廢；疊層在、簽章沒變 → 留著；翻頁（簽章變、寬高變）→ 拿掉（swapped）；取樣每 500ms 一次', async () => {
  // 進行中
  {
    const env = pageEnv();
    const cv = addCanvas(env);
    stack(env, [cv]);
    const { subs } = await pageGo(env, NOFOLLOW());
    cv.content = 'page-2';
    frame(env);
    assert.deepEqual(env.by('img-clear'), [], '不到 500ms 不取樣');
    env.t = 600;
    frame(env);
    assert.deepEqual(env.by('img-clear').map((d) => [d.why, d.phase]), [['swapped', 'loading']], '換頁：請求作廢');
    await done(env, subs[0]);
    assert.equal(ovOf(env), null, '晚到的結果不裝');
    assert.deepEqual(env.by('img-result'), []);
  }
  // 翻好之後
  const env = pageEnv();
  const cv = addCanvas(env);
  stack(env, [cv]);
  const { subs } = await pageGo(env, NOFOLLOW());
  await done(env, subs[0]);
  assert.ok(shown(ovOf(env)));
  const samples = () => env.dom.ctl.contexts.length;
  let n = samples();
  frame(env);
  frame(env);
  assert.equal(samples(), n, '500ms 內不重取樣');
  env.t = 700;
  cv.content = 'page-1';   // 重畫同一頁
  frame(env);
  assert.equal(samples(), n + 1, '到了間隔取樣一次');
  assert.ok(shown(ovOf(env)), '簽章沒變：疊層留著');
  n = samples();
  cv.content = 'page-2';
  env.t = 1300;
  frame(env);
  assert.equal(ovOf(env), null, '翻頁：疊層拿掉');
  assert.equal(env.bitmaps[0].closed, true);
  assert.deepEqual(env.by('img-clear').map((d) => d.why), ['swapped']);
  // 寬高變了也算（不用等取樣）
  const env2 = pageEnv();
  const c2 = addCanvas(env2);
  stack(env2, [c2]);
  await done(env2, (await pageGo(env2, NOFOLLOW())).subs[0]);
  c2.width = 1200;
  frame(env2);
  assert.equal(ovOf(env2), null);
  // 疊層都拿掉之後（閒置）不再取樣
  leave(env2);
  const z = env2.dom.ctl.contexts.length;
  env2.t = 99999;
  frame(env2);
  frame(env2);
  assert.equal(env2.dom.ctl.contexts.length, z);
  assert.equal(env2.rafq.length, 0);
  assert.deepEqual(pageCanvases(env), []);
});

test('翻譯畫面這一頁（canvas）：擷取之後、回應回來之前重畫 → 譯圖不裝；譯圖解碼期間重畫 → 不裝、bitmap 收回', async () => {
  {
    const env = pageEnv();
    const cv = addCanvas(env);
    stack(env, [cv]);
    const { subs } = await pageGo(env, NOFOLLOW());
    cv.content = 'page-2';   // 不到取樣間隔：逐格檢查還沒發現
    await done(env, subs[0]);
    assert.equal(ovOf(env), null);
    assert.equal(env.bitmapArgs.length, 0, '連解碼都沒做');
    assert.deepEqual(env.by('img-clear').map((d) => d.why), ['swapped']);
  }
  {
    const env = pageEnv();
    const cv = addCanvas(env);
    stack(env, [cv]);
    let open;
    env.makeBitmap = () => new Promise((r) => { open = r; });
    const { subs } = await pageGo(env, NOFOLLOW());
    await done(env, subs[0]);
    assert.equal(env.bitmapArgs.length, 1);
    cv.content = 'page-2';
    const bmp = fakeBitmap(env);
    open(bmp);
    await settle(env);
    frame(env);
    assert.equal(bmp.closed, true);
    assert.equal(ovOf(env), null);
    assert.equal(env.by('img-swap').length, 0);
    assert.deepEqual(env.by('img-clear').map((d) => d.why), ['swapped']);
  }
});

test('翻譯畫面這一頁（背景圖）：疊層照 background-size／position 擺；背景圖換了 → 拿掉；有 padding、border、兩層、repeat、fixed 的不挑；載不進來 → 抓不到', async () => {
  const env = pageEnv();
  const bg = addBg(env);
  stack(env, [bg]);
  const { subs } = await pageGo(env);
  assert.equal(subs.length, 1);
  await done(env, subs[0]);
  const ov = ovOf(env);
  assert.ok(shown(ov));
  // contain：1275×1800 放進 1000×800 → 高 800、寬 566.7，水平置中
  assert.deepEqual(cssBox(ov), ['316.7px', '0px', '566.7px', '800px']);
  assert.equal(env.dom.ctl.probes.length, 1, '背景圖用獨立的 <img> 載入一次');
  assert.equal(env.dom.ctl.probes[0].parentNode, null, '不放進網頁');
  bg.css = { ...bg.css, backgroundImage: 'url("blob:https://comic.example/p2")' };
  frame(env);
  assert.equal(ovOf(env), null);
  assert.deepEqual(env.by('img-clear').map((d) => d.why), ['swapped']);
  for (const [label, css] of [['padding', { paddingTop: '8px' }], ['border', { borderLeftWidth: '2px' }],
    ['兩層', { backgroundImage: `url("${BG_URL}"), url("${BG_URL}")` }], ['repeat', { backgroundRepeat: 'repeat' }], ['fixed', { backgroundAttachment: 'fixed' }],
    ['不是 blob', { backgroundImage: 'url("https://comic.example/p1.jpg")' }]]) {
    const e = pageEnv();
    stack(e, [addBg(e, { css })]);
    assert.equal(pageKey(e).defaultPrevented, false, label);
    assert.equal(e.requests.length, 0, label);
  }
  const f = pageEnv();
  const b2 = addBg(f);
  f.dom.ctl.images[BG_URL] = { fail: true };
  stack(f, [b2]);
  const r = await pageGo(f);
  assert.equal(r.subs.length, 0);
  assert.equal(status(f).textContent, us.MESSAGES.en.imgFetch);
});

test('翻譯畫面這一頁：太大 → 先縮到單邊 4096；JPEG 超過 3.5 MB 降到 0.8 再試；還是太大 → 圖片太大、不送', async () => {
  const env = pageEnv();
  const cv = addCanvas(env, { rect: rectAt(0, 0, 1200, 800), w: 8000, h: 3000 });
  stack(env, [cv]);
  env.dom.ctl.jpegSize = (q) => (q > 0.85 ? 4 * 1024 * 1024 : 3 * 1024 * 1024);
  const { subs } = await pageGo(env);
  assert.equal(subs.length, 1);
  assert.deepEqual(env.dom.ctl.toBlobs.map((b) => [b.w, b.h, b.q, b.type]), [[4096, 1536, 0.92, 'image/jpeg'], [4096, 1536, 0.8, 'image/jpeg']]);
  assert.equal(jpegOf(subs[0].body.imageBase64), 'JPEG:page-1:0.8');
  const big = pageEnv();
  stack(big, [addCanvas(big)]);
  big.dom.ctl.jpegSize = () => 4 * 1024 * 1024;
  const r = await pageGo(big);
  assert.equal(r.subs.length, 0);
  assert.equal(status(big).textContent, us.MESSAGES.en.imgTooLarge);
  assert.deepEqual(big.by('img-capture').map((d) => [d.ok, d.issue]), [[false, 'imgTooLarge']]);
});

test('翻譯畫面這一頁：一般網址的 <img>（長條漫畫）走既有的網址交件；焦點在輸入框、按住連發、只按 Alt+Shift+P、網頁自己發的按鍵、圖片翻譯關掉、網站停用、全螢幕時都不動作', async () => {
  const env = pageEnv();
  const a = addImg(env, { rect: rectAt(200, 0, 800, 500) });
  stack(env, [a]);
  const { subs } = await pageGo(env, SETTINGS());
  assert.equal(subs.length, 1);
  assert.equal(subs[0].body.url, PLAIN);
  assert.equal(subs[0].body.imageBase64, undefined);
  assert.equal(env.dom.ctl.contexts.length, 0, '網址路徑不讀像素');
  const quiet = (label, setup, init = {}) => {
    const e = pageEnv(setup.opts || {});
    stack(e, [addCanvas(e)]);
    if (setup.fn) setup.fn(e);
    const ev = pageKey(e, init);
    assert.equal(ev.defaultPrevented, false, label);
    assert.equal(e.requests.length, 0, label);
  };
  quiet('輸入框', { fn: (e) => { const i = e.dom.document.createElement('input'); e.dom.body.appendChild(i); e.dom.document.activeElement = i; } });
  quiet('contenteditable', { fn: (e) => { const d = e.dom.document.createElement('div'); d.setAttribute('contenteditable', 'true'); e.dom.body.appendChild(d); e.dom.document.activeElement = d; } });
  quiet('連發', {}, { repeat: true });
  quiet('Alt+Shift+P', {}, { shiftKey: true });
  quiet('Ctrl+Alt+P', {}, { ctrlKey: true });
  quiet('不是親手按的', {}, { isTrusted: false });
  quiet('關掉', { opts: { gmStore: paired({ settingsCache: JSON.stringify(us.settingsCacheFrom({ general: {}, image: { enabled: false, minSize: 100 } })) }) } });
  quiet('停用', { opts: { gmStore: paired({ settingsCache: JSON.stringify(us.settingsCacheFrom({ general: { disabledSites: ['example.com'] }, image: { enabled: true, minSize: 100 } })) }) } });
  quiet('全螢幕', { fn: (e) => { e.dom.document.fullscreenElement = e.dom.body; } });
});

test('翻譯畫面這一頁（blob 圖的游標按鈕）：出「譯」、送的是內容、換 src、按「原」寫回；伺服器沒有 imageContent → 提示伺服器太舊、記下來，之後 blob 圖不出按鈕；Alt+P 重讀設定、仍是舊的就不送', async () => {
  const env = pageEnv();
  const img = addBlobImg(env);
  hover(env, img);
  assert.ok(shown(btn(env)), 'blob 圖也出按鈕');
  const sub = await trigger(env, CONTENT_SETTINGS());
  assert.equal(sub.body.mediaType, 'image/jpeg');
  assert.equal(jpegOf(sub.body.imageBase64), 'JPEG:blob-page:0.92');
  assert.equal(sub.body.url, undefined);
  assert.equal(env.gmStore.imageContent, '1');
  await done(env, sub);
  assert.notEqual(img.getAttribute('src'), BLOB_URL);
  clickBtn(env);
  assert.equal(img.getAttribute('src'), BLOB_URL);
  // 舊伺服器
  const old = pageEnv();
  const i2 = addBlobImg(old);
  hover(old, i2);
  clickBtn(old);
  reply(last(old, '/api/settings'), 200, SETTINGS());
  await settle(old);
  assert.equal(status(old).textContent, us.MESSAGES.en.serverOutdated);
  assert.equal(old.requests.filter((r) => r.path === SUBMIT).length, 0);
  assert.equal(old.gmStore.imageContent, '0');
  old.clock.runTimers(5000);
  leave(old);
  hover(old, i2);
  assert.ok(!shown(btn(old)), '確定舊伺服器：blob 圖不出按鈕');
  stack(old, [addCanvas(old)]);
  const before = old.requests.filter((r) => r.path === '/api/settings').length;
  const r2 = await pageGo(old, SETTINGS());
  assert.equal(r2.ev.defaultPrevented, true, 'Alt+P 重讀設定（伺服器可能已更新）');
  assert.equal(old.requests.filter((r) => r.path === '/api/settings').length, before + 1);
  assert.equal(r2.subs.length, 0, '仍是舊的：不送');
  // 一開始就知道是舊伺服器（別的分頁讀過）
  const known = pageEnv({ gmStore: paired({ imageContent: '0' }) });
  hover(known, addBlobImg(known));
  assert.equal(btn(known), null);
});

test('翻譯畫面這一頁：選單與懸浮球面板列在游標經過新來源的候選之前不存在、之後存在；一般網址的圖不算；面板列帶（Alt+P）、點了照開關；沒有候選時球旁提示', async () => {
  const env = pageEnv();
  const plain = addImg(env, { rect: rectAt(0, 0, 600, 800) });
  const cv = addCanvas(env, { rect: rectAt(600, 0, 600, 800) });
  stack(env, [plain]);   // canvas 還不在命中清單裡（面板打開時挑不到）
  const openPanel = () => {
    const root = env.dom.document.getElementById('yakuru-ball')._shadow;
    const ball = [...root.descendants()].find((e) => e.classList.contains('ball'));
    for (const l of [...ball.ls]) if (l.type === 'click') l.fn({ type: 'click', isTrusted: true, target: ball, preventDefault() {}, stopPropagation() {} });
    return [...root.descendants()].find((e) => e.getAttribute('aria-label') === `${PAGE_MENU} (Alt+P)`) || null;
  };
  const closePanel = () => { for (const l of [...env.win.ls]) if (l.type === 'pointerdown' && l.capture) l.fn({ type: 'pointerdown', isTrusted: true, target: env.dom.body, composedPath: () => [env.dom.body] }); };
  await settle(env);
  assert.equal(openPanel(), null, '還沒經過、面板打開時也挑不到：面板沒有這一列');
  closePanel();
  hover(env, plain, { clientX: 100, clientY: 100 });
  assert.ok(!env.menu.some((m) => m.label === PAGE_MENU), '一般網址的圖不算');
  env.at = () => [cv, env.dom.body, env.dom.html];
  dispatch(env, cv, 'pointermove', { clientX: 900, clientY: 300 });
  frame(env);
  assert.equal(env.menu.filter((m) => m.label === PAGE_MENU).length, 1, '經過 canvas：選單多一項');
  assert.deepEqual(env.by('img-page').filter((d) => d.action === 'arm').map((d) => d.kind), ['canvas']);
  assert.equal(btn(env) && shown(btn(env)) && env.by('img-page').length, 1, 'canvas 不出游標按鈕');
  stack(env, [plain, cv]);
  const row = openPanel();
  assert.ok(row, '面板多一列');
  assert.equal(row.getAttribute('aria-checked'), 'false');
  for (const l of [...row.ls]) if (l.type === 'click') l.fn({ type: 'click', isTrusted: true, target: row });
  for (const r of live(env, '/api/settings')) reply(r, 200, CONTENT_SETTINGS());
  await settle(env, 8);
  assert.equal(env.by('img-trigger').length, 2, '面板列＝Alt+P：兩張各按一次');
  assert.equal(live(env, SUBMIT).length, 1);
  const row2 = openPanel();
  assert.equal(row2.getAttribute('aria-checked'), 'true', '畫面上有在翻的：開著');
  closePanel();
  // 選單：畫面上有在翻的 → 還原；之後沒有候選 → 球旁提示
  env.menu.find((m) => m.label === PAGE_MENU).fn();
  assert.deepEqual(env.by('img-page').filter((d) => d.action === 'restore').map((d) => [d.n, d.trigger]), [[2, 'menu']]);
  stack(env, []);
  env.menu.find((m) => m.label === PAGE_MENU).fn();
  const bubble = [...env.dom.document.getElementById('yakuru-ball')._shadow.descendants()].find((e) => e.classList.contains('bubble'));
  assert.equal(bubble.textContent, us.MESSAGES.en.imgPageNone);
  assert.deepEqual(env.by('img-error'), []);
});

test('翻譯畫面這一頁：同源大框架裡 Alt+P 處理框架自己的文件（沒有選單）', async () => {
  const env = pageEnv({ iframe: 'same-large' });
  const cv = addCanvas(env, { rect: rectAt(0, 0, 1200, 800) });
  stack(env, [cv]);
  const { ev, subs } = await pageGo(env);
  assert.equal(ev.defaultPrevented, true);
  assert.equal(subs.length, 1);
  assert.deepEqual(env.menu, []);
});

test('翻譯畫面這一頁：三語訊息齊全（讀不到、沒有候選、選單名稱）', () => {
  for (const lang of ['zh-TW', 'en', 'ja']) for (const k of ['imgPageUnreadable', 'imgPageNone', 'menuTranslatePageImage']) assert.ok(us.MESSAGES[lang][k], `${lang} ${k}`);
  assert.equal(us.MESSAGES['zh-TW'].imgPageUnreadable, '這個網站把畫面保護起來，讀不到內容');
  assert.equal(us.MESSAGES['zh-TW'].imgPageNone, '畫面上沒有找到可以翻的圖');
  assert.equal(us.MESSAGES['zh-TW'].menuTranslatePageImage, '翻譯畫面上的圖');
  assert.equal(us.MESSAGES.en.menuTranslatePageImage, 'Translate images on screen');
  assert.equal(us.MESSAGES.ja.menuTranslatePageImage, '画面の画像を翻訳');
});

// ---- Codex 審查（翻譯畫面這一頁）----

// 灰階格子：dark 裡的格子是黑（0），其餘白（255）
const cells = (dark) => (n) => {
  const out = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) { const v = dark(i) ? 0 : 255; out.set([v, v, v, 255], i * 4); }
  return out;
};

test('翻譯畫面這一頁（Codex #1）：記著舊伺服器（imageContent=0）後伺服器升級了——Alt+P 重查設定，支援就改回 1 照常送；仍不支援才在圖上提示；閒置不發請求', async () => {
  {
    const env = pageEnv({ gmStore: paired({ imageContent: '0' }) });
    const cv = addCanvas(env);
    stack(env, [cv]);
    await settle(env);
    assert.equal(env.requests.length, 0, '閒置不查');
    const { ev, subs } = await pageGo(env);
    assert.equal(ev.defaultPrevented, true, 'Alt+P 攔下');
    assert.equal(env.gmStore.imageContent, '1', '查到支援 → 改回 1');
    assert.equal(subs.length, 1);
    assert.equal(subs[0].body.mediaType, 'image/jpeg');
    assert.equal(subs[0].body.url, undefined);
  }
  {
    const env = pageEnv({ gmStore: paired({ imageContent: '0' }) });
    stack(env, [addCanvas(env)]);
    const { ev, subs } = await pageGo(env, SETTINGS());
    assert.equal(ev.defaultPrevented, true);
    assert.equal(subs.length, 0, '仍不支援：不送');
    assert.equal(status(env).textContent, us.MESSAGES.en.serverOutdated, '仍不支援：提示伺服器太舊');
    assert.equal(env.gmStore.imageContent, '0');
  }
  {
    // 沒有新來源的候選：不查
    const env = pageEnv({ gmStore: paired({ imageContent: '0' }) });
    stack(env, []);
    assert.equal(pageKey(env).defaultPrevented, false);
    assert.equal(env.requests.length, 0);
  }
});

test('翻譯畫面這一頁（Codex #1）：記著舊伺服器時，游標經過 blob 圖或 canvas 重查設定一次——支援就出按鈕／選單；仍不支援之後不再查；一般網址的圖不查', async () => {
  {
    const env = pageEnv({ gmStore: paired({ imageContent: '0' }) });
    const img = addBlobImg(env);
    hover(env, img);
    assert.equal(live(env, '/api/settings').length, 1, '經過 blob 圖：重查一次');
    reply(last(env, '/api/settings'), 200, CONTENT_SETTINGS());
    await settle(env);
    frame(env);
    assert.equal(env.gmStore.imageContent, '1');
    assert.ok(shown(btn(env)), '支援 → 出「譯」');
  }
  {
    const env = pageEnv({ gmStore: paired({ imageContent: '0' }) });
    const cv = addCanvas(env, { rect: rectAt(0, 0, 1200, 800) });
    env.at = () => [cv, env.dom.body, env.dom.html];
    dispatch(env, cv, 'pointermove', { clientX: 600, clientY: 400 });
    frame(env);
    assert.equal(live(env, '/api/settings').length, 1, '經過 canvas：重查一次');
    reply(last(env, '/api/settings'), 200, CONTENT_SETTINGS());
    await settle(env);
    frame(env);
    assert.equal(env.menu.filter((m) => m.label === PAGE_MENU).length, 1, '支援 → 選單出現');
  }
  {
    const env = pageEnv({ gmStore: paired({ imageContent: '0' }) });
    const img = addBlobImg(env);
    hover(env, img);
    reply(last(env, '/api/settings'), 200, SETTINGS());
    await settle(env);
    frame(env);
    assert.equal(btn(env), null, '仍不支援：不出按鈕');
    leave(env);
    hover(env, img);
    hover(env, img);
    assert.equal(env.requests.filter((r) => r.path === '/api/settings').length, 1, '這一頁查過一次就不再查');
  }
  {
    const env = pageEnv({ gmStore: paired({ imageContent: '0' }) });
    hover(env, addImg(env));
    assert.equal(env.requests.filter((r) => r.path === '/api/settings').length, 0, '一般網址的圖不查');
  }
});

test('翻譯畫面這一頁（Codex #2）：pageBgSource 只收 parseObjectPos 解得出來的 background-position；三、四個值的寫法不當候選', () => {
  const base = { backgroundImage: 'url("blob:https://comic.example/abc")', backgroundRepeat: 'no-repeat', backgroundAttachment: 'scroll', backgroundSize: 'contain',
    paddingTop: '0px', paddingRight: '0px', paddingBottom: '0px', paddingLeft: '0px', borderTopWidth: '0px', borderRightWidth: '0px', borderBottomWidth: '0px', borderLeftWidth: '0px' };
  for (const pos of ['right 10px bottom 20px', 'right 10px top', 'left 5% top 0px', 'calc(50% + 2em) 0px', 'foo bar', '10px 20px 30px']) {
    assert.equal(us.pageBgSource({ ...base, backgroundPosition: pos }), null, pos);
  }
  for (const pos of ['50% 50%', 'center top', 'right bottom', '0px 0px', 'calc(50% + 10px) 0%', 'left']) {
    assert.ok(us.pageBgSource({ ...base, backgroundPosition: pos }), pos);
  }
});

test('翻譯畫面這一頁（Codex #3）：pageSigChanged——平均差超過門檻，或差很大的格子達到門檻都算換頁；完全相同、小雜訊、少數幾格不算', () => {
  const N = us.PAGE_SIG_SIDE * us.PAGE_SIG_SIDE;
  const sig = (f) => Uint8Array.from({ length: N }, (_, i) => f(i));
  const base = sig((i) => (i < 100 ? 0 : 255));
  assert.equal(us.pageSigChanged(base, sig((i) => (i < 100 ? 0 : 255))), false, '完全相同');
  assert.equal(us.pageSigChanged(base, sig((i) => (i < 100 ? 3 : 250))), false, '每格差個位數（重畫的取樣誤差）');
  const local = sig((i) => (i < 100 || (i >= 200 && i < 230) ? 0 : 255));
  assert.ok(us.pageSigDiff(base, local) <= us.PAGE_SIG_TOL, '平均差在門檻內（30 格白變黑）');
  assert.equal(us.pageSigChanged(base, local), true, '局部大改：算換頁');
  assert.equal(us.pageSigChanged(base, sig((i) => (i < 100 || (i >= 200 && i < 200 + us.PAGE_SIG_CELLS - 1) ? 0 : 255))), false, '差很大的格子少於門檻：不算');
  assert.equal(us.pageSigChanged(base, sig((i) => (i < 100 || (i >= 200 && i < 200 + us.PAGE_SIG_CELLS) ? 0 : 255))), true, '剛好達到門檻：算');
  assert.equal(us.pageSigChanged(base, sig(() => 128)), true, '整張不同');
  assert.equal(us.pageSigChanged(null, base), true);
});

test('翻譯畫面這一頁（Codex #3）：canvas 局部大改（30 格白變黑、平均差在門檻內）→ 疊層拿掉；同一個畫面連續取樣很多次 → 疊層一直留著', async () => {
  const page1 = cells((i) => i < 100);
  {
    const env = pageEnv();
    const cv = addCanvas(env, { content: page1 });
    stack(env, [cv]);
    const { subs } = await pageGo(env);
    await done(env, subs[0]);
    assert.ok(shown(ovOf(env)));
    for (let k = 1; k <= 30; k++) {
      env.t = k * 600;
      cv.content = cells((i) => i < 100);   // 同一個畫面重畫
      frame(env);
    }
    assert.ok(shown(ovOf(env)), '同畫面連續取樣 30 次：疊層留著');
    assert.deepEqual(env.by('img-clear'), []);
    cv.content = cells((i) => i < 100 || (i >= 200 && i < 230));
    env.t = 99999;
    frame(env);
    assert.equal(ovOf(env), null, '局部大改：疊層拿掉');
    assert.deepEqual(env.by('img-clear').map((d) => d.why), ['swapped']);
  }
});

// ---- Edge 驗收後的修正（翻譯畫面這一頁）----

test('翻譯畫面這一頁（E2）：同一張 canvas 翻好 → 重畫成下一頁、疊層拿掉 → 按一次 Alt+P 就送出新的一筆（不被當成還原）', async () => {
  const env = pageEnv();
  const cv = addCanvas(env, { rect: rectAt(0, 0, 1200, 800) });
  stack(env, [cv]);
  const first = await pageGo(env, NOFOLLOW());
  await done(env, first.subs[0]);
  assert.ok(shown(ovOf(env)));
  cv.content = 'page-2';
  env.t = 4000;
  frame(env);
  assert.equal(ovOf(env), null, '翻頁：疊層拿掉');
  env.t = 8000;
  frame(env);
  const again = await pageGo(env);
  assert.deepEqual(env.by('img-page').filter((d) => d.action !== 'arm').map((d) => d.action), ['start', 'start'], '第二次也是開始翻，不是還原');
  assert.equal(again.ev.defaultPrevented, true);
  assert.equal(again.subs.length, 1, '送出新的一筆');
  assert.equal(jpegOf(again.subs[0].body.imageBase64), 'JPEG:page-2:0.92');
});

test('翻譯畫面這一頁（E2）：翻好的 canvas 被網站藏起來或被別張 canvas 蓋住（疊層跟著藏）→ 按一次 Alt+P 就翻畫面上看得到的那張（看不到的不算「畫面上已翻」）', async () => {
  for (const [label, hideA] of [
    ['換到上面另一張 canvas', (env, a, b) => stack(env, [b, a])],
    ['visibility:hidden', (env, a, b) => { a.css = { ...a.css, visibility: 'hidden' }; stack(env, [b, a]); }],
  ]) {
    const env = pageEnv();
    const a = addCanvas(env, { rect: rectAt(0, 0, 1200, 800), content: 'page-1' });
    stack(env, [a]);
    const first = await pageGo(env, NOFOLLOW());
    await done(env, first.subs[0]);
    assert.ok(shown(ovOf(env)), label);
    const b = addCanvas(env, { rect: rectAt(0, 0, 1200, 800), content: 'page-2' });
    hideA(env, a, b);
    poke(env);   // 網站動了 DOM：下一格重取遮擋
    env.t = 1000;
    frame(env);
    assert.ok(!shown(ovOf(env)), `${label}：疊層藏起來`);
    const again = await pageGo(env);
    assert.deepEqual(env.by('img-page').filter((d) => d.action !== 'arm').map((d) => d.action), ['start', 'start'], label);
    assert.equal(again.subs.length, 1, label);
    assert.equal(jpegOf(again.subs[0].body.imageBase64), 'JPEG:page-2:0.92', label);
  }
});

test('翻譯畫面這一頁（E2）：同一個 blob 圖、同一個背景圖元素換成下一頁 → 譯圖拿掉 → 按一次 Alt+P 就送出新的一筆', async () => {
  {
    const env = pageEnv();
    const img = addBlobImg(env, { rect: rectAt(0, 0, 1200, 800) });
    stack(env, [img]);
    const first = await pageGo(env, NOFOLLOW());
    await done(env, first.subs[0]);
    assert.notEqual(img.getAttribute('src'), BLOB_URL);
    img.setAttribute('src', 'blob:https://example.com/page-2');
    img.content = 'blob-page-2';
    frame(env);
    assert.deepEqual(env.by('img-clear').map((d) => d.why), ['site']);
    const again = await pageGo(env);
    assert.deepEqual(env.by('img-page').filter((d) => d.action !== 'arm').map((d) => d.action), ['start', 'start'], 'blob');
    assert.equal(again.subs.length, 1);
    assert.equal(jpegOf(again.subs[0].body.imageBase64), 'JPEG:blob-page-2:0.92');
  }
  {
    const env = pageEnv();
    const bg = addBg(env, { rect: rectAt(0, 0, 1200, 800) });
    stack(env, [bg]);
    const first = await pageGo(env, NOFOLLOW());
    await done(env, first.subs[0]);
    assert.ok(shown(ovOf(env)));
    const next = 'blob:https://comic.example/p2';
    env.dom.ctl.images[next] = { w: 1275, h: 1800, content: 'bg:p2' };
    bg.css = { ...bg.css, backgroundImage: `url("${next}")` };
    frame(env);
    assert.equal(ovOf(env), null);
    const again = await pageGo(env);
    assert.deepEqual(env.by('img-page').filter((d) => d.action !== 'arm').map((d) => d.action), ['start', 'start'], 'bg');
    assert.equal(again.subs.length, 1);
    assert.equal(jpegOf(again.subs[0].body.imageBase64), 'JPEG:bg:p2:0.92');
  }
});

// 命中測試找不到的 canvas（Comici、GigaViewer：canvas 與祖先都是 pointer-events:none，elementsFromPoint 的清單裡沒有它）
function unhitReader(env, { lefts = [283, -700, -1400], w = 633, h = 900, tainted = false } = {}) {
  const nav = env.dom.document.createElement('div');   // 閱讀器透明的導覽層
  nav.rect = rectAt(0, 0, 1200, 800);
  env.dom.body.appendChild(nav);
  const wrap = env.dom.document.createElement('div');
  wrap.css = { pointerEvents: 'none' };
  wrap.rect = rectAt(0, 0, 1200, 800);
  env.dom.body.appendChild(wrap);
  const cvs = lefts.map((left) => addCanvas(env, { rect: rectAt(left, 0, w, h), w: Math.round(w * 1.5), h: Math.round(h * 1.5), content: `p${left}`, tainted, css: { pointerEvents: 'none' }, parent: wrap }));
  env.at = () => [nav, env.dom.body, env.dom.html];
  return { nav, wrap, cvs };
}

test('翻譯畫面這一頁（E1）：pointer-events:none、不在命中清單裡的 canvas 也挑得到（Comici：三張只有一張在視窗裡）；Alt+P 攔下、送一筆、選單晚註冊', async () => {
  const env = pageEnv();
  unhitReader(env);
  const { ev, subs } = await pageGo(env);
  assert.equal(ev.defaultPrevented, true);
  assert.equal(subs.length, 1);
  assert.equal(jpegOf(subs[0].body.imageBase64), 'JPEG:p283:0.92', '只挑視窗裡的那張');
  assert.deepEqual(env.by('img-page').filter((d) => d.action === 'start').map((d) => [d.n, d.kinds]), [[1, 'canvas']]);
  assert.equal(env.menu.filter((m) => m.label === PAGE_MENU).length, 1, 'Alt+P 挑到 → 選單出現');
  assert.deepEqual(pageCanvases(env), [], '不碰網頁的 canvas');
});

test('翻譯畫面這一頁（E1）：列舉到的元素——看不到的（checkVisibility）、pointer-events 不是 none 卻不在清單裡的、在清單裡但中心點被不透明元素蓋住的都不挑', async () => {
  {
    const env = pageEnv();
    const { cvs } = unhitReader(env, { lefts: [283] });
    cvs[0].visible = false;
    assert.equal(pageKey(env).defaultPrevented, false, '看不到');
    assert.equal(env.requests.length, 0);
  }
  {
    const env = pageEnv();
    const { cvs } = unhitReader(env, { lefts: [283] });
    cvs[0].css = {};
    assert.equal(pageKey(env).defaultPrevented, false, 'pointer-events 不是 none 卻不在清單裡');
  }
  {
    const env = pageEnv();
    const { cvs } = unhitReader(env, { lefts: [283] });
    cvs[0].css = {};
    const cover = env.dom.document.createElement('div');
    cover.css = { backgroundColor: 'rgb(0, 0, 0)' };
    cover.rect = rectAt(0, 0, 1200, 800);
    env.at = () => [cover, cvs[0], env.dom.body, env.dom.html];
    assert.equal(pageKey(env).defaultPrevented, false, '被蓋住');
  }
});

test('翻譯畫面這一頁（E1）：不在命中清單裡的來源，疊層的遮擋取樣判斷不了 → 整張畫（後面有底色的兄弟元素不算擋、不挖洞、不藏）', async () => {
  const env = pageEnv();
  const { nav } = unhitReader(env, { lefts: [283] });
  const back = env.dom.document.createElement('div');   // 閱讀器的黑底（canvas 的兄弟、在後面）
  back.css = { backgroundColor: 'rgb(0, 0, 0)' };
  back.rect = rectAt(0, 0, 1200, 800);
  env.dom.body.insertBefore(back, env.dom.body.childNodes[0]);
  env.at = () => [nav, back, env.dom.body, env.dom.html];
  const { subs } = await pageGo(env);
  await done(env, subs[0]);
  poke(env);
  frame(env);
  const c = ovOf(env);
  assert.ok(shown(c), '不藏');
  assert.deepEqual(holesOf(c), [], '不挖洞');
});

test('翻譯畫面這一頁（E1）：GigaViewer——兩張 pointer-events:none、被跨來源圖污染的 canvas → 各自顯示讀不到、不送請求', async () => {
  const env = pageEnv();
  unhitReader(env, { lefts: [52, 600], w: 548, h: 800, tainted: true });
  const { ev, subs } = await pageGo(env);
  assert.equal(ev.defaultPrevented, true);
  assert.equal(subs.length, 0);
  assert.equal(env.requests.filter((r) => r.path === SUBMIT).length, 0);
  assert.deepEqual(part(env, 'st').map((e) => e.textContent), [us.MESSAGES.en.imgPageUnreadable, us.MESSAGES.en.imgPageUnreadable]);
});

test('翻譯畫面這一頁（E1）：游標經過不到候選的網站——懸浮球面板打開時挑一次候選，有就出那一列', async () => {
  const env = pageEnv();
  unhitReader(env);
  await settle(env);
  const root = env.dom.document.getElementById('yakuru-ball')._shadow;
  const ball = [...root.descendants()].find((e) => e.classList.contains('ball'));
  for (const l of [...ball.ls]) if (l.type === 'click') l.fn({ type: 'click', isTrusted: true, target: ball, preventDefault() {}, stopPropagation() {} });
  const row = [...root.descendants()].find((e) => e.getAttribute('aria-label') === `${PAGE_MENU} (Alt+P)`) || null;
  assert.ok(row, '面板有這一列');
  assert.equal(env.requests.filter((r) => r.path === SUBMIT).length, 0, '只挑、不翻');
  assert.deepEqual(pageCanvases(env), []);
});

test('canvas 疊層（既有 <img> 路徑不變）：取樣點的命中清單裡沒有原圖（例如被祖先的圓角／clip-path 裁掉）、有非祖先的不透明元素 → 照舊算遮擋：局部挖洞、全蓋住就藏', async () => {
  const env = cspEnv();
  const wrap = env.dom.document.createElement('div');
  wrap.rect = rectAt(0, 0, 1200, 2000);
  env.dom.body.appendChild(wrap);
  await canvasDone(env, { parent: wrap });
  leave(env);
  frame(env);
  const c = ovOf(env);
  const { body, html } = env.dom;
  const el = (css, rect) => { const e = env.dom.document.createElement('div'); e.css = css; e.rect = rect; env.dom.body.appendChild(e); return e; };
  const header = el({ backgroundColor: 'rgb(255, 255, 255)' }, rectAt(0, 0, 1200, 150));
  env.at = (x, y) => (y < 150 ? [header, wrap, body, html] : [wrap, body, html]);
  poke(env);
  frame(env);
  assert.ok(shown(c));
  assert.deepEqual(holesOf(c), [[0, 0, 400, 50]], '局部：挖洞');
  header.remove();
  const modal = el({ backgroundColor: 'rgb(0, 0, 0)' }, rectAt(0, 0, 1200, 800));
  env.at = () => [modal, wrap, body, html];
  poke(env);
  frame(env);
  assert.ok(!shown(c), '全蓋住：藏');
});

// ---- Codex 第二輪（翻譯畫面這一頁）----

// pointer-events:none 的 canvas 放在 overflow:hidden 的容器裡（容器的方框＝裁切框）
function clippedCanvas(env, { clip, rect, content }) {
  const box = env.dom.document.createElement('div');
  box.css = { pointerEvents: 'none', overflowX: 'hidden', overflowY: 'hidden' };
  box.rect = clip;
  env.dom.body.appendChild(box);
  return addCanvas(env, { rect, content, css: { pointerEvents: 'none' }, parent: box });
}

test('翻譯畫面這一頁（Codex 第二輪）：被祖先 overflow 完全裁掉的 pointer-events:none canvas 不當候選——四張裁掉的＋一張看得到的 → 只送看得到的那張', async () => {
  const env = pageEnv();
  for (let i = 0; i < 4; i++) clippedCanvas(env, { clip: rectAt(0, 0, 0, 0), rect: rectAt(0, 0, 1200, 800), content: `hidden-${i}` });
  addCanvas(env, { rect: rectAt(300, 0, 500, 700), content: 'shown', css: { pointerEvents: 'none' } });
  env.at = () => [env.dom.body, env.dom.html];
  const { ev } = await pageGo(env);
  assert.equal(ev.defaultPrevented, true);
  assert.deepEqual(env.by('img-page').filter((d) => d.action === 'start').map((d) => d.n), [1]);
  assert.deepEqual((await doneAll(env)).map((b) => jpegOf(b.imageBase64)), ['JPEG:shown:0.92']);
});

test('翻譯畫面這一頁（Codex 第二輪）：祖先只裁掉一部分 → 看得到的面積照裁完的算（排序跟著變）；裁完不到視窗 10% 就不挑', async () => {
  {
    const env = pageEnv();
    clippedCanvas(env, { clip: rectAt(0, 0, 1200, 120), rect: rectAt(0, 0, 1200, 800), content: 'strip' });   // 裁完 1200×120＝144000
    addCanvas(env, { rect: rectAt(400, 0, 400, 800), content: 'page', css: { pointerEvents: 'none' } });         // 400×800＝320000
    env.at = () => [env.dom.body, env.dom.html];
    await pageGo(env);
    assert.deepEqual((await doneAll(env)).map((b) => jpegOf(b.imageBase64)), ['JPEG:page:0.92', 'JPEG:strip:0.92'], '面積大的先送');
  }
  {
    const env = pageEnv();
    clippedCanvas(env, { clip: rectAt(0, 0, 1200, 60), rect: rectAt(0, 0, 1200, 800), content: 'strip' });    // 裁完 72000 < 96000
    addCanvas(env, { rect: rectAt(400, 0, 400, 800), content: 'page', css: { pointerEvents: 'none' } });
    env.at = () => [env.dom.body, env.dom.html];
    await pageGo(env);
    assert.deepEqual(env.by('img-page').filter((d) => d.action === 'start').map((d) => d.n), [1]);
    assert.deepEqual((await doneAll(env)).map((b) => jpegOf(b.imageBase64)), ['JPEG:page:0.92']);
  }
});

test('翻譯畫面這一頁（Codex 第二輪）：格點命中的候選排序也照裁完的面積', async () => {
  const env = pageEnv();
  const strip = clippedCanvas(env, { clip: rectAt(0, 0, 1200, 120), rect: rectAt(0, 0, 1200, 800), content: 'strip' });
  strip.css = {};
  const page = addCanvas(env, { rect: rectAt(400, 120, 400, 680), content: 'page' });
  env.at = (x, y) => (y < 120 ? [strip, env.dom.body, env.dom.html] : (x >= 400 && x < 800 ? [page, env.dom.body, env.dom.html] : [env.dom.body, env.dom.html]));
  await pageGo(env);
  assert.deepEqual((await doneAll(env)).map((b) => jpegOf(b.imageBase64)), ['JPEG:page:0.92', 'JPEG:strip:0.92']);
});

// ---- Codex 驗收（包含塊）----

test('pageContainingBlock：哪些樣式讓元素成為 absolute／fixed 後代的包含塊（定位以外）——表格', () => {
  const yes = [
    { transform: 'matrix(1, 0, 0, 1, 0, 0)' }, { filter: 'blur(2px)' },
    { contain: 'paint' }, { contain: 'layout' }, { contain: 'strict' }, { contain: 'content' }, { contain: 'layout style' },
    { willChange: 'transform' }, { willChange: 'opacity, transform' }, { willChange: 'perspective' }, { willChange: 'filter' }, { willChange: 'backdrop-filter' },
    { willChange: 'translate' }, { willChange: 'rotate' }, { willChange: 'scale' },
    { perspective: '500px' }, { backdropFilter: 'blur(4px)' },
    { translate: '10px' }, { rotate: '45deg' }, { scale: '2' },
  ];
  const no = [
    {}, null, { transform: 'none', filter: 'none', contain: 'none', willChange: 'auto', perspective: 'none', backdropFilter: 'none', containerType: 'normal', translate: 'none', rotate: 'none', scale: 'none' },
    { containerType: 'inline-size' }, { containerType: 'size' },   // container-type 不建立 absolute／fixed 的包含塊（Edge 實測）
    { contain: 'style' }, { contain: 'size' }, { willChange: 'opacity' }, { willChange: 'scroll-position, contents' }, { willChange: 'top' },
  ];
  for (const s of yes) assert.equal(us.pageContainingBlock(s), true, JSON.stringify(s));
  for (const s of no) assert.equal(us.pageContainingBlock(s), false, JSON.stringify(s));
});

// pointer-events:none、position:absolute 的 canvas 放在 position:static、高度 0、overflow:hidden 的包裝層裡（包裝層的 css 由 wrapCss 給）
function wrappedAbs(env, wrapCss, content) {
  const w = env.dom.document.createElement('div');
  w.css = { pointerEvents: 'none', overflowX: 'hidden', overflowY: 'hidden', position: 'static', ...wrapCss };
  w.rect = rectAt(0, 0, 1200, 0);
  env.dom.body.appendChild(w);
  return addCanvas(env, { rect: rectAt(0, 0, 1200, 800), content, css: { pointerEvents: 'none', position: 'absolute' }, parent: w });
}

test('翻譯畫面這一頁（Codex 驗收）：will-change: transform 的包裝層是 absolute canvas 的包含塊、把它完全裁掉 → 不當候選；四張裁掉的＋一張看得到的 → 只送看得到的', async () => {
  const env = pageEnv();
  for (let i = 0; i < 4; i++) wrappedAbs(env, { willChange: 'transform' }, `hidden-${i}`);
  addCanvas(env, { rect: rectAt(300, 0, 500, 700), content: 'shown', css: { pointerEvents: 'none' } });
  env.at = () => [env.dom.body, env.dom.html];
  await pageGo(env);
  assert.deepEqual(env.by('img-page').filter((d) => d.action === 'start').map((d) => d.n), [1]);
  assert.deepEqual((await doneAll(env)).map((b) => jpegOf(b.imageBase64)), ['JPEG:shown:0.92']);
});

test('翻譯畫面這一頁（Codex 驗收）：contain: paint 的包裝層同樣裁掉 absolute canvas → 只送看得到的', async () => {
  const env = pageEnv();
  for (let i = 0; i < 4; i++) wrappedAbs(env, { contain: 'paint' }, `hidden-${i}`);
  addCanvas(env, { rect: rectAt(300, 0, 500, 700), content: 'shown', css: { pointerEvents: 'none' } });
  env.at = () => [env.dom.body, env.dom.html];
  await pageGo(env);
  assert.deepEqual((await doneAll(env)).map((b) => jpegOf(b.imageBase64)), ['JPEG:shown:0.92']);
});

test('既有 <img> 路徑：absolute 的圖放在沒有包含塊屬性的 static、overflow:hidden 容器裡 → 按鈕位置照舊（容器不裁）；容器有 will-change: transform → 照容器裁', async () => {
  for (const [label, wrapCss, want] of [
    ['沒有包含塊屬性', {}, ['468px', '106px']],
    ['will-change: transform', { willChange: 'transform' }, ['268px', '106px']],
  ]) {
    const env = makeEnv({ gmStore: paired() });
    const w = env.dom.document.createElement('div');
    w.css = { overflowX: 'hidden', overflowY: 'hidden', position: 'static', ...wrapCss };
    w.rect = rectAt(100, 100, 200, 100);
    env.dom.body.appendChild(w);
    const img = addImg(env, { parent: w });
    img.css = { position: 'absolute' };
    hover(env, img);
    assert.ok(shown(btn(env)), label);
    assert.deepEqual([btn(env).style.props.left, btn(env).style.props.top], want, label);
  }
});

test('翻譯畫面這一頁（Codex 最後驗收）：container-type: inline-size 的 static 包裝層（高度 0、overflow:hidden）不是 absolute canvas 的包含塊 → 不裁、照樣是候選、會送出', async () => {
  const env = pageEnv();
  wrappedAbs(env, { containerType: 'inline-size' }, 'inside');
  env.at = () => [env.dom.body, env.dom.html];
  const { ev } = await pageGo(env);
  assert.equal(ev.defaultPrevented, true);
  assert.deepEqual((await doneAll(env)).map((b) => jpegOf(b.imageBase64)), ['JPEG:inside:0.92']);
});

// ===========================================================================
// 讀不到畫面的閱讀器改請瀏覽器分享這個分頁（plans/yakuru-tab-capture.md）
// ===========================================================================

test('分頁畫面（純邏輯）tabFullyVisible：可見框（裁切 ∩ 視窗）和方框各邊差不超過 2 px 才算整張看得到', () => {
  const box = rectAt(52, 0, 548, 800);
  assert.equal(us.tabFullyVisible(box, box, 1200, 800), true);
  assert.equal(us.tabFullyVisible(box, rectAt(52, 0, 548, 800), 1200, 801.5), true);
  assert.equal(us.tabFullyVisible(rectAt(52, -1.5, 548, 801.5), rectAt(52, -1.5, 548, 801.5), 1200, 800), true, '小數像素的捨入不算');
  assert.equal(us.tabFullyVisible(rectAt(52, -3, 548, 800), rectAt(52, -3, 548, 800), 1200, 800), false, '上緣在視窗外 3 px');
  assert.equal(us.tabFullyVisible(box, box, 1200, 760), false, '下緣被視窗切掉（開始分享後視窗變矮）');
  assert.equal(us.tabFullyVisible(rectAt(900, 0, 548, 800), rectAt(900, 0, 548, 800), 1200, 800), false, '右邊在視窗外');
  assert.equal(us.tabFullyVisible(box, { left: 52, top: 0, right: 500, bottom: 800 }, 1200, 800), false, '被祖先裁掉一部分');
  assert.equal(us.tabFullyVisible(box, { left: 52, top: 0, right: 52, bottom: 800 }, 1200, 800), false, '完全裁掉');
  assert.equal(us.tabFullyVisible(null, box, 1200, 800), false);
  assert.equal(us.tabFullyVisible(box, null, 1200, 800), false);
  assert.equal(us.TAB_FULL_TOL, 2);
});

test('分頁畫面（純邏輯）tabScale：影片畫面÷視窗的兩軸倍率；差超過 2% 或尺寸不明回 null；tabCropRect：方框乘倍率、取整數、限在畫面內', () => {
  assert.deepEqual(us.tabScale(2550, 1220, 2550, 1220), { sx: 1, sy: 1 }, '實測：影片和視窗 1:1');
  assert.deepEqual(us.tabScale(2400, 1600, 1200, 800), { sx: 2, sy: 2 });
  assert.ok(us.tabScale(1920, 1081, 1200, 675), '捨入誤差不算');
  assert.equal(us.tabScale(2550, 1308, 2550, 1220), null, '影片還是開始分享前的高度（視窗已經變矮）');
  assert.equal(us.tabScale(1920, 1080, 1200, 800), null, '別的分頁或螢幕：比例不同');
  assert.equal(us.tabScale(0, 0, 1200, 800), null, '還沒有畫面');
  assert.equal(us.tabScale(1200, 800, 0, 800), null);
  assert.equal(us.tabScale(NaN, 800, 1200, 800), null);
  assert.equal(us.TAB_RATIO_TOL, 0.02);
  assert.deepEqual(us.tabCropRect(rectAt(52, 0, 548, 800), { sx: 1, sy: 1 }, 2550, 1220), { x: 52, y: 0, w: 548, h: 800 });
  assert.deepEqual(us.tabCropRect(rectAt(52.4, 10.6, 548, 780), { sx: 2, sy: 2 }, 2400, 1600), { x: 105, y: 21, w: 1096, h: 1560 });
  assert.deepEqual(us.tabCropRect(rectAt(-10, -5, 100, 100), { sx: 1, sy: 1 }, 1200, 800), { x: 0, y: 0, w: 90, h: 95 }, '限在畫面內');
  assert.deepEqual(us.tabCropRect(rectAt(1150, 750, 100, 100), { sx: 1, sy: 1 }, 1200, 800), { x: 1150, y: 750, w: 50, h: 50 });
  assert.equal(us.tabCropRect(rectAt(1300, 0, 100, 100), { sx: 1, sy: 1 }, 1200, 800), null);
  assert.equal(us.tabCropRect(rectAt(0, 0, 100, 100), null, 1200, 800), null);
});

test('只拍閱讀器容器（純邏輯）tabCropRect 的原點：不給＝(0,0)、結果逐一和原本相同；給了＝先減原點再乘倍率、限在影格內；tabLimDims：縮回建立當下的整頁倍率、只縮不放；常數', () => {
  // 不給原點：和 (0,0) 逐一相同（舊路的呼叫不變）
  for (const [box, sc, w, h] of [[rectAt(52, 0, 548, 800), { sx: 1, sy: 1 }, 2550, 1220], [rectAt(52.4, 10.6, 548, 780), { sx: 2, sy: 2 }, 2400, 1600],
    [rectAt(-10, -5, 100, 100), { sx: 1, sy: 1 }, 1200, 800], [rectAt(1300, 0, 100, 100), { sx: 1, sy: 1 }, 1200, 800]]) {
    assert.deepEqual(us.tabCropRect(box, sc, w, h), us.tabCropRect(box, sc, w, h, { left: 0, top: 0 }));
  }
  // 容器在 (100, 50)、影格是容器看得到的那塊 × 2
  assert.deepEqual(us.tabCropRect(rectAt(152, 50, 548, 600), { sx: 2, sy: 2 }, 2000, 1200, { left: 100, top: 50 }), { x: 104, y: 0, w: 1096, h: 1200 });
  assert.deepEqual(us.tabCropRect(rectAt(90, 40, 100, 100), { sx: 1, sy: 1 }, 500, 500, { left: 100, top: 50 }), { x: 0, y: 0, w: 90, h: 90 }, '限在影格內');
  assert.deepEqual(us.tabCropRect(rectAt(550, 0, 100, 100), { sx: 1, sy: 1 }, 500, 500, { left: 100, top: 50 }), { x: 450, y: 0, w: 50, h: 50 });
  assert.equal(us.tabCropRect(rectAt(0, 0, 50, 50), { sx: 1, sy: 1 }, 500, 500, { left: 100, top: 50 }), null, '整個在影格外');
  // 輸出尺寸：k＝k0 → 裁切區原樣（再照伺服器上限縮）；k 比 k0 大 → 縮回 k0；k 比 k0 小 → 不放大
  assert.deepEqual(us.tabLimDims(1096, 1600, 2, 2), { w: 1096, h: 1600 });
  assert.deepEqual(us.tabLimDims(1096, 1600, 2, 1.5), { w: 822, h: 1200 });
  assert.deepEqual(us.tabLimDims(1096, 1600, 1.5, 2), { w: 1096, h: 1600 }, '不放大');
  assert.deepEqual(us.tabLimDims(8192, 2048, 1, 1), us.pageScaleDims(8192, 2048), '照伺服器的上限縮');
  assert.deepEqual(us.tabLimDims(500, 400, 0, 2), { w: 500, h: 400 }, '倍率不明＝不縮');
  assert.equal(us.tabLimDims(0, 400, 1, 1), null);
  assert.equal(us.TAB_LIM_TRIES, 5);
  assert.equal(us.TAB_ISO_READD, 3);
  assert.equal(us.TAB_PING_MS, 100);
  assert.equal(us.TAB_MOVE_MAX, 3 * us.FOLLOW_HOLD_MS);
  assert.equal(us.TAB_PART_MIN, 0.4);
  assert.equal(us.TAB_STALL_MS, 500);
  assert.ok(us.TAB_STALL_MS < us.TAB_FRAME_MS, '停頓的門檻比等待的上限短：一格停頓就算，不會先被當成等滿');
  assert.equal(us.TAB_REF_KEEP, 4);
});

test('分頁畫面（純邏輯）校準標記：四角的錨點與讀色中心；顏色是飽和色（灰階頁面對不上）、避開 0 與 255；tabColorMatch 每個色頻差不超過容許', () => {
  assert.equal(us.TAB_MARK_PX, 8);
  assert.deepEqual(us.tabMarkSpots(1185, 760), [
    { h: 'left', v: 'top', x: 4, y: 4 }, { h: 'right', v: 'top', x: 1181, y: 4 },
    { h: 'left', v: 'bottom', x: 4, y: 756 }, { h: 'right', v: 'bottom', x: 1181, y: 756 }]);
  let s = 7;
  const rand = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let round = 0; round < 200; round++) {
    const cs = us.tabMarkColors(rand);
    assert.equal(cs.length, 4);
    for (const c of cs) {
      assert.equal(c.length, 3);
      for (const v of c) assert.ok(Number.isInteger(v) && v >= 36 && v <= 220, String(c));
      assert.ok(Math.max(...c) - Math.min(...c) >= us.TAB_MARK_SPREAD, `飽和色 ${c}`);
      for (let g = 0; g <= 255; g++) assert.equal(us.tabColorMatch([g, g, g, 255], c), false, `灰階 ${g} 不會對上 ${c}`);
    }
  }
  assert.deepEqual(us.tabMarkColors(() => 0.999999999).length, 4, '亂數接近 1 也在範圍內');
  assert.equal(us.tabColorMatch([200, 60, 130, 255], [200, 60, 130]), true);
  assert.equal(us.tabColorMatch([200 + us.TAB_MARK_TOL, 60 - us.TAB_MARK_TOL, 130, 255], [200, 60, 130]), true);
  assert.equal(us.tabColorMatch([200 + us.TAB_MARK_TOL + 1, 60, 130, 255], [200, 60, 130]), false);
  assert.equal(us.tabColorMatch(null, [1, 2, 3]), false);
  assert.equal(us.tabColorMatch([1, 2], [1, 2, 3]), false);
});

test('分頁畫面（純邏輯）tabUserAct：方向鍵、一般鍵、pointerdown、wheel 算「使用者動了」；單獨的修飾鍵、Alt+P、網頁自己發的、游標移動、目標在 Yakuru 宿主裡不算', () => {
  const page = { id: '', parentNode: null };
  const inBall = { id: '', parentNode: { id: 'yakuru-ball', parentNode: null } };
  const ev = (type, init = {}) => ({ type, isTrusted: true, target: page, ...init });
  assert.equal(us.tabUserAct(ev('keydown', { key: 'ArrowLeft', code: 'ArrowLeft' })), true);
  assert.equal(us.tabUserAct(ev('keydown', { key: ' ', code: 'Space' })), true);
  assert.equal(us.tabUserAct(ev('keydown', { key: 'p', code: 'KeyP' })), true, '沒按 Alt 的 P');
  assert.equal(us.tabUserAct(ev('pointerdown')), true);
  assert.equal(us.tabUserAct(ev('wheel')), true);
  for (const key of ['Alt', 'Control', 'Shift', 'Meta', 'AltGraph', 'CapsLock']) assert.equal(us.tabUserAct(ev('keydown', { key })), false, key);
  assert.equal(us.tabUserAct(ev('keydown', { key: 'p', code: 'KeyP', altKey: true })), false, 'Alt+P 是觸發鍵');
  assert.equal(us.tabUserAct(ev('keydown', { key: 'ArrowLeft', isTrusted: false })), false, '網頁自己發的');
  for (const type of ['pointermove', 'mousemove', 'pointerup', 'scroll', 'click']) assert.equal(us.tabUserAct(ev(type)), false, type);
  assert.equal(us.tabUserAct(ev('pointerdown', { target: { id: 'yakuru-image', parentNode: null } })), false, '自己的宿主');
  assert.equal(us.tabUserAct(ev('pointerdown', { target: inBall })), false, '宿主裡面');
  assert.equal(us.tabUserAct(ev('wheel', { target: { id: '', parentNode: null, host: { id: 'yakuru-write' } } })), false, 'shadow root 接宿主');
  assert.equal(us.tabUserAct(null), false);
});

test('分頁畫面（純邏輯）要求參數只用實測過的那一組加上會被略過的成員；不帶 cursor 限制；具名常數', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(us.TAB_ASK_OPTIONS)), { video: { displaySurface: 'browser' }, audio: false, preferCurrentTab: true,
    selfBrowserSurface: 'include', surfaceSwitching: 'exclude', monitorTypeSurfaces: 'exclude' });
  assert.ok(Object.isFrozen(us.TAB_ASK_OPTIONS) && Object.isFrozen(us.TAB_ASK_OPTIONS.video));
  assert.equal(us.TAB_SETTLE_FRAMES, 30);
  assert.equal(us.TAB_FRAME_MS, 1000);
  assert.equal(typeof us.TAB_MARK_TOL, 'number');
});

// ---- 分頁畫面：假環境 ----
// getDisplayMedia：記下每次呼叫（參數、this），回的 Promise 由測試決定（grant／deny／一直不回）；假串流一條 video track
// （getSettings、stop、ended 事件）。影片畫面：vframe() 照「當下」的 DOM 拍一格——自己宿主裡的校準標記（照 style 的錨點與顏色）、
// 自己的東西（懸浮球、按鈕、狀態框、疊層）看不看得到、頁面上的 canvas——再通知 requestVideoFrameCallback。
// 之後畫這個 <video>：1×1 的讀色回那一點的顏色（標記或灰色的頁面）；其他回 'tab:<那一區重疊最多的 canvas 的 content>'，
// 拍到自己的東西加 '+self'、裁切區裡有標記加 '+mark'（送出去的 JPEG 內容看得到）
const GRAY = [200, 200, 200];
const ASK_OPTS = { video: { displaySurface: 'browser' }, audio: false, preferCurrentTab: true, selfBrowserSurface: 'include', surfaceSwitching: 'exclude', monitorTypeSurfaces: 'exclude' };
const HIDE_CSS = /\.btn,\.st,\.ov\{display:none !important;\}/;
const M = us.MESSAGES.en;

// 只拍閱讀器容器（plans/yakuru-tab-element-capture.md）的替身：
// - restrict：提供 RestrictionTarget 與 track.restrictTo。env.scr.limMode（restrictTo(rt)）／unlimMode（restrictTo(null)）：
//   'ok'｜'reject'（OperationError: Not implemented.）｜'hang'；unlimMode 另有 'noop'（resolve 了但限制沒解除，之後照限制拍）。
//   'ok' 時 env.scr.limit＝限制的元素（null＝整個分頁）；呼叫記在 env.lims.to
// - 限制中：元素不是堆疊環境、silent → 不出格、<video> 留著上一格；noEffect → 照整個分頁拍；V＝元素方框 ∩ 視窗，空的不出格；
//   影格大小 V × scale（cap 截住；limSize 固定成這個大小）、沒有標記、看不到自己的東西、只有元素子樹裡的 canvas、原點 off＝V 的左上角
// - lazy：只在有重畫時出格（頁面 canvas 的內容、元素方框、標記、自己的東西、視窗大小、被限制元素的 isolation 變了，或 ping 換色
//   而且沒被宿主裡層級更高的不透明元素蓋住）；限制狀態改變本身不出格。missPing＝接下來幾次 ping 不出格；oldSize＝接下來幾次 ping 後
//   的那一格照上一格的大小與內容拍；stale＝下一格帶「早於最近一次 ping」的 captureTime 和上一格的內容；race＝接下來幾格通知之後
//   <video> 換成另一個大小（比例不對）的一格、它的通知晚一格才送到；noCaptureTime＝通知不帶 captureTime；cap＝影格的大小上限
let TAB_VARIANT = null;   // 等同性（包 1 測試 22）：既有的分頁畫面測試再跑一輪時套用的參數（'reject'｜'notarget'｜'nofollow'）
const TAB_TRACE = [];     // 每個 tabEnv 建好就登記（等同性比對用）
const TAB_TESTS = [];     // 既有的分頁畫面與跟讀 tab 測試（等同性：檔尾用參數再跑一輪、比對軌跡）
function tabTest(name, fn) { TAB_TESTS.push({ name, fn }); return test(name, fn); }

function tabEnv({ surface = 'browser', scale = 1, other = false, opts = {}, restrict = false, lazy = false } = {}) {
  const variant = TAB_VARIANT;
  const media = { calls: [] };
  media.getDisplayMedia = function getDisplayMedia(o) {
    const call = { opts: o, self: this };
    media.calls.push(call);
    if (media.throwName) throw Object.assign(new Error('x'), { name: media.throwName });   // 同步丟例外（腳本啟動時就留住這個函式）
    return new Promise((resolve, reject) => { call.resolve = resolve; call.reject = reject; });
  };
  const withLim = restrict || !!variant;
  const env = pageEnv({ media, restrict: withLim, ...opts });
  const ctl = env.dom.ctl;
  Object.assign(env, { media, tracks: [], crops: [], scr: { scale, other, skipMark: -1, size: null, snap: null, snaps: [],
    lazy, limit: null, fromMode: 'ok', limMode: 'ok', unlimMode: 'ok', silent: false, noEffect: false, limSize: null, cap: null,
    missPing: 0, oldSize: 0, stale: false, race: 0, noCaptureTime: false, last: null, pend: null, n: 0, prevT: 0, pingAt: 0 } });
  if (variant === 'reject') env.scr.limMode = 'reject';
  if (variant === 'notarget') env.cssAll = { transformStyle: 'preserve-3d' };   // 沒有一個祖先合格（只有選容器看這個屬性）
  TAB_TRACE.push(env);
  env.makeStream = (s = surface) => {
    const track = makeTarget({ kind: 'video', readyState: 'live', stops: 0,
      stop() { this.stops++; this.readyState = 'ended'; },
      getSettings: () => ({ displaySurface: s, cursor: 'motion', frameRate: 30 }) });
    if (withLim) {
      track.restrictTo = (rt) => {
        env.lims.to.push(rt ? rt.__el : null);
        const mode = rt ? env.scr.limMode : env.scr.unlimMode;
        if (mode === 'hang') return new Promise(() => {});
        if (mode === 'reject') return Promise.reject(Object.assign(new Error('Not implemented.'), { name: 'OperationError' }));
        if (!(mode === 'noop' && !rt)) env.scr.limit = rt ? rt.__el : null;
        return Promise.resolve();
      };
    }
    env.scr.limit = null;
    env.tracks.push(track);
    return { getTracks: () => [track], getVideoTracks: () => [track] };
  };
  env.grant = async (s, i = media.calls.length - 1) => { media.calls[i].resolve(env.makeStream(s)); await settle(env); };
  env.deny = async (name = 'NotAllowedError', i = media.calls.length - 1) => { media.calls[i].reject(Object.assign(new Error('denied'), { name })); await settle(env); };
  env.endTrack = () => {
    const tr = env.tracks[env.tracks.length - 1];
    tr.readyState = 'ended';
    for (const l of [...tr.ls]) if (l.type === 'ended') l.fn({ type: 'ended' });
  };
  const notify = (snap, cap) => {
    if (env.scr.mute) return;   // <video> 有 requestVideoFrameCallback 卻從不通知（畫面照樣換）
    const meta = { mediaTime: env.t, width: snap.w, height: snap.h, presentedFrames: ++env.scr.n, captureTime: cap };
    if (env.scr.noCaptureTime) delete meta.captureTime;
    for (const r of ctl.vfc.splice(0)) r.cb(env.t, meta);
  };
  env.vframe = () => {
    const s = env.scr;
    const prevT = s.prevT;
    s.prevT = env.t;
    if (s.pend) { const p = s.pend; s.pend = null; notify(p, p.cap); }   // race：那一格的通知晚一格動畫幀才送到
    let snap = tabSnap(env);
    if (!snap) return;   // 限制後不出格：<video> 留著上一格
    let cap = env.t;
    if (s.lazy) {
      const cur = { scene: sceneOf(env), ping: pingOf(env) };
      const sceneNew = !s.last || s.last.scene !== cur.scene;
      const pingNew = !!s.last && s.last.ping !== cur.ping;
      if (pingNew) s.pingAt = prevT;   // ping 換色發生在上一次拍之後的那一格動畫幀
      if (!sceneNew && !pingNew) return;
      if (!sceneNew && s.missPing > 0) { s.missPing--; s.last = cur; return; }
      if (pingNew && !sceneNew && s.oldSize > 0 && s.older) { s.oldSize--; snap = { ...s.older }; }   // 捲到一半的那一格（再上一格）
      if (s.stale && s.snap) {   // ping 之前拍、之後才送到：內容是上一格的，下一次照常再拍
        s.stale = false;
        snap = { ...s.snap, w: snap.w, h: snap.h, k: snap.k, off: snap.off };
        cap = s.pingAt - 1;
      } else s.last = cur;
    }
    if (s.snap && !s.snap.race) s.older = s.snap;
    s.snap = { ...snap, cap };
    s.snaps.push(s.snap);
    notify(snap, cap);
    if (s.race > 0) {   // 通知之後、下一格動畫幀之前 <video> 換成另一個大小（比例不對）的一格
      s.race--;
      s.races = (s.races || 0) + 1;
      s.snap = { ...snap, w: Math.round(snap.w * 1.5), race: true };
      s.pend = { ...s.snap, cap: env.t };
    }
  };
  // 捲動：所有頁面元素的方框往上移 dy（視窗不動）
  env.shift = (dy) => {
    for (const e of env.dom.body.descendants()) if (e.rect && (e.rect.width || e.rect.height)) e.rect = rectAt(e.rect.left, e.rect.top - dy, e.rect.width, e.rect.height);
  };
  env.scrollBy = async (dy, frames = 1) => { for (let i = 0; i < frames; i++) { env.shift(dy / frames); await pump(env, 1); } };
  ctl.frameSize = () => env.scr.size || (env.scr.snap ? { w: env.scr.snap.w, h: env.scr.snap.h } : null);
  ctl.frameDraw = (video, a) => tabDraw(env, a);
  return env;
}

const ballOf = (env) => env.dom.document.getElementById('yakuru-ball');
const hideOn = (env) => kids(env).some((k) => k.tagName === 'STYLE' && HIDE_CSS.test(k.textContent));
const marksOf = (env) => kids(env).filter((k) => k.classList.contains('mk'));
const pingEl = (env) => kids(env).find((k) => k.classList.contains('pg')) || null;
// 替身的堆疊環境：isolation、transform、定位＋z-index、fixed／sticky、透明度、filter
function stackingOf(env, el) {
  const s = env.ctx.getComputedStyle(el);
  const pos = s.position || 'static';
  return s.isolation === 'isolate' || (!!s.transform && s.transform !== 'none') || pos === 'fixed' || pos === 'sticky'
    || (pos !== 'static' && !!s.zIndex && s.zIndex !== 'auto') || Number(s.opacity) < 1 || (!!s.filter && s.filter !== 'none');
}
// 自己宿主裡元素的層級（行內 z-index；沒有就照 IMG_CSS：.ov 1、.btn 2、.st 3）與方框（行內的 left／top／width／height）
const zOf = (k) => Number(k.style.props['z-index'] || (k.classList.contains('ov') ? 1 : k.classList.contains('btn') ? 2 : k.classList.contains('st') ? 3 : 0));
// ping 的顏色；被宿主裡層級不低於它、看得到的不透明元素（疊層、按鈕、狀態框、標記）蓋住＝'covered'（換色也拍不到）
function pingOf(env) {
  const p = pingEl(env);
  if (!p) return '';
  const vh = env.win.innerHeight;
  const x = 0.5;
  const y = p.style.props.top === '50%' ? vh / 2 : parseFloat(p.style.props.top) + 0.5;
  const hidden = hideOn(env);
  const cover = kids(env).some((k) => k !== p && ['ov', 'btn', 'st', 'mk'].some((c) => k.classList.contains(c)) && shown(k)
    && !(hidden && !k.classList.contains('mk')) && zOf(k) >= zOf(p) && (() => {
    const q = k.style.props;
    const l = parseFloat(q.left);
    const t = parseFloat(q.top);
    return x >= l && x < l + parseFloat(q.width) && y >= t && y < t + parseFloat(q.height);
  })());
  return cover ? 'covered' : p.style.props['background-color'];
}
// 畫面上看得到的東西（不含 ping）：視窗、所有元素的方框、頁面 canvas 的內容、標記、自己的東西、被限制元素的 isolation
function sceneOf(env) {
  const snap = tabSnap(env, true);
  const rects = [...env.dom.body.descendants()].filter((e) => e.rect).map((e) => [e.rect.left, e.rect.top, e.rect.width, e.rect.height].join(','));
  const lim = env.scr.limit;
  return JSON.stringify([env.win.innerWidth, env.win.innerHeight, rects, snap.pages, snap.marks, snap.self, lim ? env.ctx.getComputedStyle(lim).isolation || '' : '']);
}

function tabSnap(env, full = false) {
  const { scale, other, skipMark, limit, cap } = env.scr;
  const vw = env.win.innerWidth;
  const vh = env.win.innerHeight;
  const fit = (w, h) => {
    const f = cap ? Math.min(1, cap.w / w, cap.h / h) : 1;
    return { w: Math.round(w * f), h: Math.round(h * f) };
  };
  const hidden = hideOn(env);
  const allPages = [...env.dom.html.descendants()].filter((e) => e.tagName === 'CANVAS' && e.page && e.isConnected);
  if (limit && !full && !env.scr.noEffect) {
    if (env.scr.silent || limit.isConnected === false || !stackingOf(env, limit)) return null;
    const r = limit.getBoundingClientRect();
    const V = { left: Math.max(r.left, 0), top: Math.max(r.top, 0), right: Math.min(r.right, vw), bottom: Math.min(r.bottom, vh) };
    if (!(V.right > V.left && V.bottom > V.top)) return null;
    const d = env.scr.limSize || fit((V.right - V.left) * scale, (V.bottom - V.top) * scale);
    const pages = allPages.filter((e) => limit.contains(e)).map((e) => ({ rect: e.getBoundingClientRect(), content: e.content }));
    return { w: d.w, h: d.h, k: d.w / (V.right - V.left), off: { left: V.left, top: V.top }, marks: [], self: false, hidden, pages, lim: true };
  }
  const ball = ballOf(env);
  const selfShown = (!!ball && ball.style.getPropertyValue('display') !== 'none')
    || (!hidden && kids(env).some((k) => ['btn', 'st', 'ov'].some((c) => k.classList.contains(c)) && shown(k)));
  const marks = other ? [] : marksOf(env).map((k, i) => {
    const p = k.style.props;
    const w = parseFloat(p.width);
    const h = parseFloat(p.height);
    const left = p.left !== undefined ? parseFloat(p.left) : vw - parseFloat(p.right) - w;
    const top = p.top !== undefined ? parseFloat(p.top) : vh - parseFloat(p.bottom) - h;
    return { left, top, right: left + w, bottom: top + h, color: p['background-color'].match(/\d+/g).map(Number), i };
  }).filter((m) => m.i !== skipMark);
  const pages = allPages.map((e) => ({ rect: e.getBoundingClientRect(), content: e.content }));
  const d = fit(vw * scale, vh * scale);
  return { w: d.w, h: d.h, k: d.w / vw, off: { left: 0, top: 0 }, marks, self: selfShown, hidden, pages };
}

function tabDraw(env, a) {
  const snap = env.scr.snap;
  if (!snap) return 'blank';
  const k = snap.k || env.scr.scale;
  const off = snap.off || { left: 0, top: 0 };
  const [sx, sy, sw, sh] = a;
  if (sw * sh <= 4) {
    const x = (sx + 0.5) / k + off.left;
    const y = (sy + 0.5) / k + off.top;
    const m = snap.marks.find((r) => x >= r.left && x < r.right && y >= r.top && y < r.bottom);
    const c = m ? m.color : GRAY;
    return (n) => { const out = new Uint8ClampedArray(n * 4); for (let i = 0; i < n; i++) out.set([...c, 255], i * 4); return out; };
  }
  const box = { left: sx / k + off.left, top: sy / k + off.top, right: (sx + sw) / k + off.left, bottom: (sy + sh) / k + off.top };
  const ov = (r) => Math.max(0, Math.min(r.right, box.right) - Math.max(r.left, box.left)) * Math.max(0, Math.min(r.bottom, box.bottom) - Math.max(r.top, box.top));
  const best = snap.pages.map((p) => ({ p, a: ov(p.rect) })).filter((x) => x.a > 0).sort((x, y) => y.a - x.a)[0];
  const flags = (snap.self ? '+self' : '') + (snap.marks.some((m) => ov(m) > 0) ? '+mark' : '');
  const label = best ? best.p.content : 'blank';
  env.crops.push({ a: a.slice(), label, flags, lim: !!snap.lim, race: !!snap.race, cap: snap.cap, t: env.t });
  return label === 'blank' && !flags ? 'blank' : `tab:${label}${flags}`;
}

// 推進：每一輪先拍一格影片畫面（frames: false＝不拍、也不通知）、跑一格動畫幀、時間 +17ms、讓 Promise 跑完。before(i)：每輪開始前
async function pump(env, n = 40, { frames = true, before } = {}) {
  for (let i = 0; i < n; i++) {
    if (before) before(i);
    if (frames) env.vframe();
    frame(env);
    env.t += 17;
    await flush();
  }
}

// GigaViewer：兩張 548×800、pointer-events:none、被跨來源圖污染的 canvas
const giga = (env, o = {}) => unhitReader(env, { lefts: [52, 600], w: 548, h: 800, tainted: true, ...o });
// Alt+P →（允許）→ 每一筆設定請求回伺服器設定 → 推進到擷取送出
async function tabGo(env, { settings = CONTENT_SETTINGS(), grant = true } = {}) {
  const ev = pageKey(env);
  if (grant) await env.grant();
  for (const r of live(env, '/api/settings')) reply(r, 200, settings);
  await settle(env);
  await pump(env);
  return { ev, subs: live(env, SUBMIT) };
}
// 交件一筆一筆回 done（下一筆才會送出），每筆之後推進（裝上之前要再取一格分頁畫面驗）；回全部交件的 body
async function tabDoneAll(env, result = RESULT) {
  const out = [];
  for (let i = 0, s = last(env, SUBMIT); s && i < 10; i++, s = last(env, SUBMIT)) {
    out.push(s.body);
    reply(s, 200, { status: 'done', result }, 'X-Cache: MISS');
    await settle(env);
    await pump(env);
  }
  return out;
}
const tabActs = (env) => env.by('img-page').map((d) => d.action).filter((a) => /^tab-/.test(a));
const winCount = (env, type) => env.win.ls.filter((l) => l.type === type).length;
const tips = (env) => part(env, 'st').map((s) => s.textContent);

tabTest('分頁畫面（閒置）：有 getDisplayMedia 也不多任何監聽、不建 <video>、不呼叫', async () => {
  const env = tabEnv();
  giga(env);
  await settle(env);
  const plain = pageEnv();
  await settle(plain);
  for (const type of ['keydown', 'pointerdown', 'wheel', 'pagehide']) assert.equal(winCount(env, type), winCount(plain, type), type);
  assert.equal(env.media.calls.length, 0);
  assert.equal(env.dom.ctl.videos.length, 0);
  assert.equal(env.clock.timers.size, 0);
  assert.deepEqual(env.by('img-page'), []);
});

tabTest('分頁畫面：GigaViewer 兩頁 → Alt+P 的事件處理函式裡同步呼叫 getDisplayMedia（實測過的參數）、兩張提示請按允許；允許後各自讀設定、藏宿主、校準、裁切、送內容（kind: tab）；送出去的圖沒有自己的東西與標記；宿主恢復', async () => {
  const env = tabEnv();
  giga(env);
  await settle(env);
  const ev = pageKey(env);
  assert.equal(env.media.calls.length, 1, '事件處理函式返回時已經呼叫過');
  assert.equal(ev.defaultPrevented, true);
  assert.deepEqual(JSON.parse(JSON.stringify(env.media.calls[0].opts)), ASK_OPTS);
  assert.equal(env.media.calls[0].self, env.media, '照 mediaDevices 呼叫');
  assert.deepEqual(tips(env), [M.imgTabAsk, M.imgTabAsk]);
  assert.equal(env.requests.length, 0, '允許之前不讀設定、不送');
  assert.deepEqual(tabActs(env), ['tab-ask']);
  assert.equal(env.by('img-page').find((d) => d.action === 'tab-ask').trigger, 'key');
  await env.grant();
  assert.equal(env.requests.filter((r) => r.path === '/api/settings').length, 2, '允許後兩張各按一次「譯」');
  assert.equal(env.dom.ctl.videos.length, 1);
  assert.equal(env.dom.ctl.videos[0].srcObject.getTracks()[0], env.tracks[0]);
  for (const r of live(env, '/api/settings')) reply(r, 200, CONTENT_SETTINGS());
  await settle(env);
  await pump(env);
  const bodies = await tabDoneAll(env);
  assert.equal(bodies.length, 2);
  for (const b of bodies) {
    assert.deepEqual(Object.keys(b).sort(), ['imageBase64', 'maxBlocks', 'mediaType', 'pageOrigin', 'targetLang', 'urgent']);
    assert.equal(b.mediaType, 'image/jpeg');
  }
  assert.deepEqual(bodies.map((b) => jpegOf(b.imageBase64)).sort(), ['JPEG:tab:p52:0.92', 'JPEG:tab:p600:0.92'], '沒有 +self／+mark');
  assert.deepEqual(env.by('img-capture').map((d) => [d.ok, d.kind, d.w, d.h]), [[true, 'tab', 548, 800], [true, 'tab', 548, 800]]);
  // 裁切區＝方框 × 倍率（1:1）
  const cropped = env.crops.filter((c) => c.a[2] > 2).map((c) => c.a.slice(0, 4).join(','));
  assert.ok(cropped.includes('52,0,548,800') && cropped.includes('600,0,548,800'), cropped.join('|'));
  // 擷取用的那幾格：自己的東西都藏著
  assert.ok(env.scr.snaps.some((s) => s.marks.length === 4 && !s.self), '校準那一格：標記在、自己的東西藏著');
  assert.equal(ballOf(env).style.getPropertyValue('display'), 'block', '懸浮球恢復');
  assert.equal(hideOn(env), false, '藏按鈕的樣式拿掉');
  assert.deepEqual(marksOf(env), [], '標記拿掉');
  assert.equal(host(env).style.getPropertyValue('z-index'), '2147483645', '宿主層級恢復');
  // 兩張都裝上疊層（一對一蓋在內容區）
  frame(env);
  const ovs = part(env, 'ov');
  assert.equal(ovs.length, 2);
  assert.ok(ovs.every(shown));
  assert.deepEqual(ovs.map(cssBox).sort(), [['52px', '0px', '548px', '800px'], ['600px', '0px', '548px', '800px']]);
  assert.deepEqual(pageCanvases(env), [], '不碰網頁的 canvas');
  assert.equal(env.tracks[0].stops, 0, '串流保留');
  assert.deepEqual(env.by('img-error'), []);
  const acts = tabActs(env);
  assert.deepEqual(acts.slice(0, 2), ['tab-ask', 'tab-ok']);
  assert.equal(acts.filter((a) => a === 'tab-grab').length, 4, '擷取兩次＋裝上之前再驗兩次');
  assert.deepEqual(env.by('img-page').filter((d) => d.action === 'tab-recheck').map((d) => [d.ok, d.same]), [[true, true], [true, true]]);
  // 診斷不帶內容與顏色
  const all = JSON.stringify(env.logs);
  for (const s of ['p52', 'p600', 'JPEG', 'rgb(']) assert.ok(!all.includes(s), s);
});

tabTest('分頁畫面：高解析螢幕（影片畫面是視窗的兩倍）→ 裁切區乘倍率、送出的大小是實際像素；疊層照 CSS 方框蓋回', async () => {
  const env = tabEnv({ scale: 2 });
  giga(env, { lefts: [52] });
  await tabGo(env);
  await tabDoneAll(env);
  const cropped = env.crops.filter((c) => c.a[2] > 2).map((c) => c.a.slice(0, 4).join(','));
  assert.ok(cropped.length && cropped.every((c) => c === '104,0,1096,1600'), cropped.join('|'));
  assert.deepEqual(env.dom.ctl.toBlobs.map((b) => `${b.w}x${b.h}`), ['1096x1600']);
  frame(env);
  assert.deepEqual(cssBox(ovOf(env)), ['52px', '0px', '548px', '800px']);
});

tabTest('分頁畫面：開始分享後版面位移（多一條分享列、視窗變矮、頁面重新置中）→ 等版面穩定、照新的方框裁', async () => {
  const env = tabEnv();
  const { cvs } = giga(env, { h: 700 });
  for (const c of cvs) c.rect = rectAt(c.rect.left, 50, 548, 700);
  pageKey(env);
  await env.grant();
  for (const r of live(env, '/api/settings')) reply(r, 200, CONTENT_SETTINGS());
  await settle(env);
  // 前兩格動畫幀版面還在動
  await pump(env, 40, { before: (i) => {
    if (i === 0) env.win.innerHeight = 780;
    if (i === 1) { env.win.innerHeight = 760; for (const c of cvs) c.rect = rectAt(c.rect.left, 30, 548, 700); }
  } });
  const bodies = await tabDoneAll(env);
  assert.equal(bodies.length, 2);
  const cropped = env.crops.filter((c) => c.a[2] > 2).map((c) => c.a.slice(0, 4).join(','));
  assert.ok(cropped.length >= 2 && cropped.every((c) => /^(52|600),30,548,700$/.test(c)), cropped.join('|'));
});

tabTest('分頁畫面：版面一直在動 → 最多等 30 格動畫幀，照當下的方框做', async () => {
  const env = tabEnv();
  const { cvs } = giga(env, { lefts: [52], h: 700 });
  cvs[0].rect = rectAt(52, 50, 548, 700);
  pageKey(env);
  await env.grant();
  reply(last(env, '/api/settings'), 200, CONTENT_SETTINGS());
  await settle(env);
  let first = -1;
  await pump(env, 60, { before: (i) => {
    if (first === -1 && marksOf(env).length) first = i;
    if (first === -1) cvs[0].rect = rectAt(52, 50 + (i % 2), 548, 700);
  } });
  assert.ok(first >= us.TAB_SETTLE_FRAMES && first <= us.TAB_SETTLE_FRAMES + 2, String(first));
  assert.equal(live(env, SUBMIT).length, 1, '照當下的方框做了');
});

tabTest('分頁畫面：同一頁第二次（已有串流）不再呼叫 getDisplayMedia；選單觸發也直接擷取', async () => {
  const env = tabEnv();
  giga(env, { lefts: [52] });
  await tabGo(env, { settings: NOFOLLOW() });
  await tabDoneAll(env);
  frame(env);
  assert.ok(shown(ovOf(env)));
  dispatch(env, env.dom.body, 'keydown', { key: 'ArrowLeft', code: 'ArrowLeft' });   // 翻頁：譯圖收掉
  assert.equal(ovOf(env), null);
  const { ev, subs } = await tabGo(env, { grant: false, settings: NOFOLLOW() });
  assert.equal(ev.defaultPrevented, true);
  assert.equal(env.media.calls.length, 1, '不再問');
  assert.equal(subs.length, 1);
  assert.ok(tabActs(env).includes('tab-reuse'));
  await tabDoneAll(env);
  frame(env);
  dispatch(env, env.dom.body, 'wheel');
  assert.equal(ovOf(env), null);
  // 選單：已有串流 → 直接擷取
  env.menu.find((m) => m.label === PAGE_MENU).fn();
  for (const r of live(env, '/api/settings')) reply(r, 200, CONTENT_SETTINGS());
  await settle(env);
  await pump(env);
  assert.equal(env.media.calls.length, 1);
  assert.equal(live(env, SUBMIT).length, 1, '選單照樣擷取');
});

tabTest('分頁畫面：譯圖裝上後，使用者動了（方向鍵、pointerdown、wheel）就收掉；游標移動、單獨按 Alt、事件目標在自己的宿主裡、網頁自己發的不算；監聽只在有 tab 紀錄時掛', async () => {
  const env = tabEnv();
  giga(env, { lefts: [52] });
  await settle(env);
  const base = Object.fromEntries(['keydown', 'pointerdown', 'wheel'].map((t) => [t, winCount(env, t)]));
  await tabGo(env, { settings: NOFOLLOW() });
  for (const t of ['keydown', 'pointerdown', 'wheel']) assert.equal(winCount(env, t), base[t] + 1, `擷取、交件中就掛上 ${t}`);
  await tabDoneAll(env);
  frame(env);
  assert.ok(shown(ovOf(env)));
  dispatch(env, env.dom.body, 'pointermove', { clientX: 300, clientY: 300 });
  dispatch(env, env.dom.body, 'mousemove');
  dispatch(env, env.dom.body, 'keydown', { key: 'Alt', altKey: true });
  dispatch(env, ballOf(env), 'pointerdown');
  dispatch(env, host(env), 'wheel');
  dispatch(env, env.dom.body, 'keydown', { key: 'ArrowRight', isTrusted: false });
  frame(env);
  assert.ok(shown(ovOf(env)), '以上都不算');
  // 站內換頁、全螢幕收掉時監聽也拆（不等下一格）
  env.loc.pathname = '/episode/2';
  dispatch(env, env.win, 'popstate');
  assert.equal(ovOf(env), null);
  for (const t of ['keydown', 'pointerdown', 'wheel']) assert.equal(winCount(env, t), base[t], `換頁後拆掉 ${t}`);
  await tabGo(env, { grant: false, settings: NOFOLLOW() });
  await tabDoneAll(env);
  frame(env);
  env.dom.document.fullscreenElement = env.dom.body;
  dispatch(env, env.dom.document, 'fullscreenchange');
  env.dom.document.fullscreenElement = null;
  for (const t of ['keydown', 'pointerdown', 'wheel']) assert.equal(winCount(env, t), base[t], `全螢幕後拆掉 ${t}`);
  assert.equal(env.tracks[0].stops, 1, '全螢幕停掉串流');
  const noStream = () => !env.tracks.some((t) => t.readyState === 'live');
  for (const [type, init] of [['keydown', { key: 'ArrowRight', code: 'ArrowRight' }], ['pointerdown', {}], ['wheel', {}]]) {
    if (!ovOf(env)) { await tabGo(env, { grant: noStream(), settings: NOFOLLOW() }); await tabDoneAll(env); frame(env); }
    assert.ok(shown(ovOf(env)));
    dispatch(env, env.dom.body, type, init);
    assert.equal(ovOf(env), null, type);
    for (const t of ['keydown', 'pointerdown', 'wheel']) assert.equal(winCount(env, t), base[t], `收掉後拆掉 ${t}`);
  }
  assert.deepEqual(env.by('img-page').filter((d) => d.action === 'tab-user').map((d) => d.type), ['keydown', 'pointerdown', 'wheel']);
  assert.equal(env.by('img-clear').filter((d) => d.why === 'user').length, 3);
  // 請求進行中（交件還沒回來）也算：請求作廢
  await tabGo(env, { grant: false, settings: NOFOLLOW() });
  const sub = last(env, SUBMIT);
  assert.ok(sub);
  dispatch(env, env.dom.body, 'keydown', { key: 'PageDown', code: 'PageDown' });
  assert.equal(env.by('img-clear').filter((d) => d.why === 'user').length, 4);
  assert.deepEqual(part(env, 'btn').concat(part(env, 'st')), [], '紀錄收掉');
  reply(sub, 200, { status: 'done', result: RESULT }, 'X-Cache: MISS');
  await settle(env);
  await pump(env);
  assert.equal(ovOf(env), null, '晚到的結果不裝');
  assert.equal(env.media.calls.length, 2);
});

tabTest('分頁畫面：再按一次 Alt+P → 全部收掉、track.stop()；之後再按會重新要求；track 的 ended、全螢幕、網頁卸載也停掉串流', async () => {
  const env = tabEnv();
  giga(env);
  await tabGo(env);
  await tabDoneAll(env);
  frame(env);
  assert.equal(part(env, 'ov').length, 2);
  const ev = pageKey(env);
  assert.equal(ev.defaultPrevented, true);
  assert.equal(part(env, 'ov').length, 0);
  assert.equal(env.tracks[0].stops, 1, '還原＝停掉串流');
  assert.equal(env.dom.ctl.videos[0].srcObject, null);
  assert.deepEqual(env.by('img-page').filter((d) => d.action === 'tab-stop').map((d) => d.why), ['restore']);
  pageKey(env);
  assert.equal(env.media.calls.length, 2, '下次要再按一次允許');
  await env.grant();
  for (const r of live(env, '/api/settings')) reply(r, 200, CONTENT_SETTINGS());
  await settle(env);
  await pump(env);
  // 使用者按瀏覽器的「停止分享」
  env.endTrack();
  assert.deepEqual(env.by('img-page').filter((d) => d.action === 'tab-stop').map((d) => d.why), ['restore', 'ended']);
  await tabDoneAll(env);
  frame(env);
  assert.equal(part(env, 'ov').length, 0, '串流沒了：裝上之前再驗取不到畫面 → 不裝');
  assert.ok(tips(env).includes(M.imgPageUnreadable), tips(env).join('|'));
  env.clock.runTimers(5000);
  frame(env);
  pageKey(env);
  assert.equal(env.media.calls.length, 3, 'ended 之後再按會重新要求');
  await env.grant();
  env.dom.document.fullscreenElement = env.dom.body;
  dispatch(env, env.dom.document, 'fullscreenchange');
  assert.equal(env.tracks[2].stops, 1, '全螢幕停掉');
  env.dom.document.fullscreenElement = null;
  // 網頁卸載
  const env2 = tabEnv();
  giga(env2, { lefts: [52] });
  const before = winCount(env2, 'pagehide');
  await tabGo(env2);
  assert.equal(winCount(env2, 'pagehide'), before + 1);
  dispatch(env2, env2.dom.body, 'pagehide');
  assert.equal(env2.tracks[0].stops, 1);
  assert.equal(winCount(env2, 'pagehide'), before, '監聽跟著拆');
});

tabTest('分頁畫面：使用者按取消（NotAllowedError）或任何錯誤 → 提示沒有取得許可、不讀設定、不重試；同步丟例外也一樣', async () => {
  for (const name of ['NotAllowedError', 'NotSupportedError', 'InvalidStateError', 'AbortError']) {
    const env = tabEnv();
    giga(env);
    pageKey(env);
    await env.deny(name);
    assert.equal(env.media.calls.length, 1, `${name} 不重試`);
    assert.equal(env.requests.length, 0);
    assert.deepEqual(tips(env), [M.imgTabDenied, M.imgTabDenied], name);
    assert.deepEqual(env.by('img-page').filter((d) => d.action === 'tab-denied').map((d) => d.err), [name]);
    env.clock.runTimers(5000);
    frame(env);
    assert.deepEqual(part(env, 'st'), [], '幾秒後收起');
  }
  const env = tabEnv();
  giga(env, { lefts: [52] });
  env.media.throwName = 'TypeError';
  assert.equal(pageKey(env).defaultPrevented, true);
  assert.equal(env.media.calls.length, 1);
  assert.deepEqual(env.by('img-page').filter((d) => d.action === 'tab-denied').map((d) => d.err), ['TypeError']);
  assert.equal(status(env).textContent, M.imgTabDenied);
  assert.equal(env.requests.length, 0);
});

tabTest('分頁畫面：分享的不是瀏覽器分頁（displaySurface）→ 立刻停掉、提示選錯；是分頁但四角標記讀不回來（別的分頁、一角被蓋住）或比例不對 → 停掉、提示選錯、不送', async () => {
  {
    const env = tabEnv({ surface: 'window' });
    giga(env);
    pageKey(env);
    await env.grant();
    assert.equal(env.tracks[0].stops, 1);
    assert.equal(env.requests.length, 0, '不用做標記、不讀設定');
    assert.deepEqual(tips(env), [M.imgTabWrong, M.imgTabWrong]);
    assert.deepEqual(env.by('img-page').filter((d) => d.action === 'tab-wrong').map((d) => d.why), ['surface']);
    assert.equal(env.dom.ctl.videos.length, 0);
  }
  for (const [why, setup] of [['mark', (env) => { env.scr.other = true; }], ['ratio', (env) => { env.scr.size = { w: 1920, h: 1080 }; }], ['mark', (env) => { env.scr.skipMark = 3; }]]) {
    const env = tabEnv();
    setup(env);
    giga(env);
    await tabGo(env);
    await pump(env, 40);   // 標記段等滿 TAB_FRAME_MS
    assert.equal(live(env, SUBMIT).length, 0);
    assert.equal(env.tracks[0].stops, 1, '停掉串流');
    assert.ok(tips(env).length >= 1 && tips(env).every((s) => s === M.imgTabWrong), tips(env).join('|'));
    assert.ok(env.by('img-page').some((d) => d.action === 'tab-stop' && d.why === 'wrong'));
    assert.deepEqual(env.by('img-page').filter((d) => d.action === 'tab-wrong').map((d) => d.why), [why]);
    assert.equal(ballOf(env).style.getPropertyValue('display'), 'block');
    assert.equal(hideOn(env), false);
    assert.deepEqual(marksOf(env), []);
    assert.equal(env.requests.filter((r) => r.path === SUBMIT).length, 0);
  }
});

tabTest('分頁畫面：沒有 getDisplayMedia、或在框架裡 → 照舊提示讀不到（0.16.16）；不是整張看得到 → 提示請讓整頁在畫面裡、不呼叫；選單觸發又沒有串流 → 提示請按 Alt+P、不呼叫', async () => {
  {
    const env = pageEnv();
    giga(env);
    pageKey(env);
    assert.deepEqual(tips(env), [M.imgPageUnreadable, M.imgPageUnreadable]);
  }
  {
    const env = tabEnv({ opts: { iframe: 'same-large' } });
    giga(env);
    assert.equal(pageKey(env).defaultPrevented, true);
    assert.equal(env.media.calls.length, 0);
    assert.deepEqual(tips(env), [M.imgPageUnreadable, M.imgPageUnreadable]);
  }
  {
    const env = tabEnv();
    giga(env, { lefts: [52, 900] });   // 右邊那張超出視窗
    pageKey(env);
    assert.equal(env.media.calls.length, 1, '整張看得到的那張照樣要');
    assert.deepEqual(tips(env).sort(), [M.imgTabAsk, M.imgTabPartly].sort());
    const env2 = tabEnv();
    const { cvs } = giga(env2, { lefts: [52] });
    cvs[0].rect = rectAt(52, -40, 548, 800);   // 上緣被捲出去
    assert.equal(pageKey(env2).defaultPrevented, true);
    assert.equal(env2.media.calls.length, 0);
    assert.equal(status(env2).textContent, M.imgTabPartly);
    assert.deepEqual(env2.by('img-page').filter((d) => d.action === 'tab-partly').map((d) => d.n), [1]);
  }
  {
    const env = tabEnv();
    giga(env);
    pageKey(env);   // 讓選單出現（Alt+P 找到候選就晚註冊）
    await env.deny();
    env.clock.runTimers(5000);
    frame(env);
    env.menu.find((m) => m.label === PAGE_MENU).fn();
    assert.equal(env.media.calls.length, 1, '選單不呼叫');
    assert.deepEqual(tips(env), [M.imgTabUseKey, M.imgTabUseKey]);
  }
});

tabTest('分頁畫面：懸浮球面板那一列也是使用者手勢——點擊的處理函式裡同步呼叫 getDisplayMedia', async () => {
  const env = tabEnv();
  giga(env);
  await settle(env);
  const root = ballOf(env)._shadow;
  const ball = [...root.descendants()].find((e) => e.classList.contains('ball'));
  for (const l of [...ball.ls]) if (l.type === 'click') l.fn({ type: 'click', isTrusted: true, target: ball, preventDefault() {}, stopPropagation() {} });
  const row = [...root.descendants()].find((e) => e.getAttribute('aria-label') === `${PAGE_MENU} (Alt+P)`);
  assert.ok(row);
  for (const l of [...row.ls]) if (l.type === 'click') l.fn({ type: 'click', isTrusted: true, target: row });
  assert.equal(env.media.calls.length, 1, '點擊的處理函式返回時已經呼叫過');
  assert.equal(env.by('img-page').find((d) => d.action === 'tab-ask').trigger, 'panel');
});

tabTest('分頁畫面：等允許期間還原（再按 Alt+P）、全螢幕、站內換頁、候選被移除 → 要求作廢；之後才回來的串流立刻停掉、不擷取；等待中再按不會發第二個要求', async () => {
  const cases = {
    key: (env) => { const ev = pageKey(env); assert.equal(ev.defaultPrevented, true); },
    fullscreen: (env) => { env.dom.document.fullscreenElement = env.dom.body; dispatch(env, env.dom.document, 'fullscreenchange'); },
    nav: (env) => { env.loc.pathname = '/episode/2'; dispatch(env, env.win, 'popstate'); },
    removed: (env, cvs) => { for (const c of cvs) c.remove(); frame(env); },
  };
  for (const [name, act] of Object.entries(cases)) {
    const env = tabEnv();
    const { cvs } = giga(env);
    pageKey(env);
    act(env, cvs);
    assert.equal(env.media.calls.length, 1, `${name}：不會發第二個要求`);
    assert.ok(!tips(env).includes(M.imgTabAsk), `${name}：等待提示收掉`);
    await env.grant();
    assert.equal(env.tracks[0].stops, 1, `${name}：晚回來的串流停掉`);
    assert.equal(env.dom.ctl.videos.length, 0, name);
    assert.equal(env.requests.length, 0, name);
    assert.ok(tabActs(env).includes('tab-stale'), name);
  }
  // 拒絕也一樣晚回來：作廢的不提示
  const env = tabEnv();
  giga(env);
  pageKey(env);
  pageKey(env);
  await env.deny();
  assert.ok(!tips(env).includes(M.imgTabDenied));
});

tabTest('分頁畫面：等不到新的一格（1000 ms）、擷取中 track 結束 → 放棄、提示讀不到；宿主最後一定恢復顯示；沒有 requestVideoFrameCallback 時每兩格動畫幀看一次', async () => {
  {
    const env = tabEnv();
    giga(env, { lefts: [52] });
    pageKey(env);
    await env.grant();
    reply(last(env, '/api/settings'), 200, CONTENT_SETTINGS());
    await settle(env);
    await pump(env, 4, { frames: false });
    assert.equal(ballOf(env).style.getPropertyValue('display'), 'none', '擷取中：懸浮球藏著');
    assert.equal(hideOn(env), true);
    await pump(env, 80, { frames: false });
    assert.equal(ballOf(env).style.getPropertyValue('display'), 'block');
    assert.equal(hideOn(env), false);
    assert.deepEqual(marksOf(env), []);
    assert.equal(status(env).textContent, M.imgPageUnreadable);
    assert.equal(env.requests.filter((r) => r.path === SUBMIT).length, 0);
    assert.equal(env.tracks[0].stops, 0, '等不到畫面不算選錯');
    const gr = env.by('img-page').find((d) => d.action === 'tab-grab');
    assert.deepEqual([gr.ok, gr.issue, gr.stage], [false, 'imgPageUnreadable', 'mark']);
  }
  {
    const env = tabEnv();
    giga(env, { lefts: [52] });
    pageKey(env);
    await env.grant();
    reply(last(env, '/api/settings'), 200, CONTENT_SETTINGS());
    await settle(env);
    await pump(env, 4, { frames: false });
    assert.equal(hideOn(env), true);
    env.endTrack();
    await pump(env, 3);
    assert.equal(ballOf(env).style.getPropertyValue('display'), 'block');
    assert.equal(hideOn(env), false);
    assert.equal(status(env).textContent, M.imgPageUnreadable);
  }
  {
    const env = tabEnv();
    env.dom.ctl.noVfc = true;
    giga(env, { lefts: [52] });
    const { subs } = await tabGo(env);
    assert.equal(subs.length, 1);
    assert.equal(jpegOf(subs[0].body.imageBase64), 'JPEG:tab:p52:0.92');
  }
});

tabTest('分頁畫面：擷取中丟例外（畫影片時 context 掉了）→ 宿主在 finally 恢復、串流停掉、模組照既有規則停用', async () => {
  const env = tabEnv();
  giga(env, { lefts: [52] });
  pageKey(env);
  await env.grant();
  reply(last(env, '/api/settings'), 200, CONTENT_SETTINGS());
  await settle(env);
  await pump(env, 4, { frames: false });
  assert.equal(ballOf(env).style.getPropertyValue('display'), 'none');
  env.dom.ctl.drawThrows = true;
  await pump(env, 4);
  assert.equal(ballOf(env).style.getPropertyValue('display'), 'block', '懸浮球恢復');
  assert.equal(env.tracks[0].stops, 1, '串流停掉');
  assert.equal(env.by('img-error').length, 1);
  assert.equal(host(env), null, '模組停用、宿主拿掉（既有規則）');
  // 讀分頁畫面丟 SecurityError：當成讀不到，不停用模組
  const env2 = tabEnv();
  giga(env2, { lefts: [52] });
  env2.dom.ctl.frameTaint = true;
  await tabGo(env2);
  assert.equal(status(env2).textContent, M.imgPageUnreadable);
  assert.deepEqual(env2.by('img-error'), []);
  assert.equal(ballOf(env2).style.getPropertyValue('display'), 'block');
  assert.equal(hideOn(env2), false);
});

tabTest('分頁畫面：擷取之後、譯圖回來之前網站自己換了頁（再取一格的簽章不同）→ 不裝、收掉；沒換的那張照裝', async () => {
  const env = tabEnv();
  const { cvs } = giga(env);
  await tabGo(env);
  const first = last(env, SUBMIT);
  const which = jpegOf(first.body.imageBase64) === 'JPEG:tab:p52:0.92' ? 0 : 1;
  cvs[which].content = 'next-page';   // 網站自己翻頁（沒有使用者操作）
  await tabDoneAll(env);
  frame(env);
  assert.equal(part(env, 'ov').length, 1, '只裝沒換的那張');
  assert.deepEqual(env.by('img-page').filter((d) => d.action === 'tab-recheck').map((d) => d.same), [false, true]);
  assert.equal(env.by('img-clear').filter((d) => d.why === 'swapped').length, 1);
  assert.equal(env.bitmaps.filter((b) => b.closed).length, 1, '沒裝的 bitmap 收回');
});

tabTest('分頁畫面：讀得到的候選和讀不到的同時在 → 讀得到的照舊各走各的（不經過分頁畫面）；tab 那張方框大小變了也算換頁', async () => {
  const env = tabEnv();
  const { cvs } = giga(env, { lefts: [52] });
  addCanvas(env, { rect: rectAt(600, 0, 548, 800), content: 'clean', css: { pointerEvents: 'none' }, parent: cvs[0].parentNode });
  await tabGo(env);
  assert.equal(env.media.calls.length, 1);
  const bodies = await tabDoneAll(env);
  assert.deepEqual(bodies.map((b) => jpegOf(b.imageBase64)).sort(), ['JPEG:clean:0.92', 'JPEG:tab:p52:0.92']);
  assert.deepEqual(env.by('img-capture').map((d) => d.kind).sort(), ['canvas', 'tab']);
  frame(env);
  assert.equal(part(env, 'ov').length, 2);
  cvs[0].rect = rectAt(52, 0, 600, 800);
  frame(env);
  assert.equal(part(env, 'ov').length, 1, 'tab 那張拿掉（swapped）、canvas 那張留著');
});

test('分頁畫面：三語訊息齊全', () => {
  for (const lang of ['zh-TW', 'en', 'ja']) for (const k of ['imgTabAsk', 'imgTabDenied', 'imgTabWrong', 'imgTabPartly', 'imgTabUseKey']) assert.ok(us.MESSAGES[lang][k], `${lang} ${k}`);
  assert.equal(us.MESSAGES['zh-TW'].imgTabAsk, '請在瀏覽器跳出的視窗按「允許」，讓 Yakuru 讀這個分頁的畫面');
  assert.equal(us.MESSAGES['zh-TW'].imgTabDenied, '沒有取得分享畫面的許可，這一頁沒有翻譯');
  assert.equal(us.MESSAGES['zh-TW'].imgTabWrong, '分享的不是這個分頁，請再按一次 Alt+P 並選這個分頁');
  assert.equal(us.MESSAGES['zh-TW'].imgTabPartly, '請讓整頁都在畫面裡再按一次');
  assert.equal(us.MESSAGES['zh-TW'].imgTabUseKey, '這個網站要請瀏覽器分享畫面，請按 Alt+P');
  for (const lang of ['en', 'ja']) for (const k of ['imgTabWrong', 'imgTabUseKey']) assert.match(us.MESSAGES[lang][k], /Alt\+P/, `${lang} ${k}`);
});

// ---- Codex 審查（分頁畫面）----

tabTest('分頁畫面（Codex #1）：校準期間兩張一樣大的頁面互換位置 → 每張照自己的元素在裁切那一格的方框裁（不會兩次都讀到同一頁），疊層蓋在各自的元素上', async () => {
  const env = tabEnv();
  const { cvs } = giga(env);
  pageKey(env);
  await env.grant();
  for (const r of live(env, '/api/settings')) reply(r, 200, CONTENT_SETTINGS());
  await settle(env);
  let swapped = false;
  await pump(env, 40, { before: () => {
    if (swapped || !marksOf(env).length) return;
    swapped = true;
    [cvs[0].rect, cvs[1].rect] = [cvs[1].rect, cvs[0].rect];   // 標記出現時兩頁對調
  } });
  assert.ok(swapped);
  const bodies = await tabDoneAll(env);
  assert.deepEqual(bodies.map((b) => jpegOf(b.imageBase64)).sort(), ['JPEG:tab:p52:0.92', 'JPEG:tab:p600:0.92'], '兩張各是自己的頁');
  frame(env);
  assert.equal(part(env, 'ov').length, 2);
});

tabTest('分頁畫面（Codex #1）：裝上之前再驗——元素現在的方框和擷取時不同（內容沒換、只是位置動了）→ 不裝、照原圖換了收掉；相同才裝', async () => {
  const env = tabEnv();
  const { cvs } = giga(env, { lefts: [52] });
  await tabGo(env);
  assert.equal(live(env, SUBMIT).length, 1);
  cvs[0].rect = rectAt(62, 0, 548, 800);   // 往右移 10 px（超過容許）
  await tabDoneAll(env);
  frame(env);
  assert.equal(ovOf(env), null, '位置變了：不裝');
  assert.deepEqual(env.by('img-clear').filter((d) => d.why === 'swapped').length, 1);
  assert.deepEqual(env.bitmaps.filter((b) => !b.closed), [], 'bitmap 收回');
  // 容許內（1 px）照裝
  const env2 = tabEnv();
  const g2 = giga(env2, { lefts: [52] });
  await tabGo(env2);
  g2.cvs[0].rect = rectAt(53, 0, 548, 800);
  await tabDoneAll(env2);
  frame(env2);
  assert.ok(shown(ovOf(env2)), '容許內照裝');
});

tabTest('分頁畫面（Codex #2）：響應式閱讀器在分享列出現、視窗變矮時重設 canvas 內部尺寸 → 不當成換圖，照常擷取送出；裁切那一格記下的尺寸之後才比（裝上後再變就拿掉）', async () => {
  const env = tabEnv();
  const { cvs } = giga(env, { h: 700 });
  for (const c of cvs) c.rect = rectAt(c.rect.left, 0, 548, 700);
  pageKey(env);
  await env.grant();
  env.win.innerHeight = 760;
  for (const c of cvs) { c.width = 900; c.height = 1150; }   // 閱讀器照新的視窗重設內部尺寸
  frame(env);
  for (const r of live(env, '/api/settings')) reply(r, 200, CONTENT_SETTINGS());
  await settle(env);
  await pump(env);
  assert.deepEqual(env.by('img-clear').filter((d) => d.why === 'swapped'), [], '沒有被當成換圖丟掉');
  const bodies = await tabDoneAll(env);
  assert.equal(bodies.length, 2);
  frame(env);
  assert.equal(part(env, 'ov').length, 2);
  cvs[0].width = 960;   // 裝上之後內部尺寸變了 → 換頁
  frame(env);
  assert.equal(part(env, 'ov').length, 1);
});

tabTest('分頁畫面（Codex #2）：送出之前被丟掉的 tab 紀錄——使用者動了要提示、元素被移除；都沒有在等或在用的 tab 紀錄時串流停掉（不會沒翻到、分享還開著）', async () => {
  {
    const env = tabEnv({ opts: { gmStore: paired({ settingsCache: NOFOLLOW_CACHE() }) } });
    giga(env);
    pageKey(env);
    await env.grant();   // 讀設定中
    dispatch(env, env.dom.body, 'keydown', { key: 'ArrowRight', code: 'ArrowRight' });
    assert.deepEqual(tips(env), [M.imgTabPartly, M.imgTabPartly], '被丟掉的那張有提示');
    assert.equal(env.tracks[0].stops, 1, '串流停掉');
    for (const r of live(env, '/api/settings')) reply(r, 200, CONTENT_SETTINGS());
    await settle(env);
    await pump(env);
    assert.equal(env.requests.filter((r) => r.path === SUBMIT).length, 0, '晚到的設定不再送');
  }
  {
    const env = tabEnv({ opts: { gmStore: paired({ settingsCache: NOFOLLOW_CACHE() }) } });
    const { cvs } = giga(env);
    pageKey(env);
    await env.grant();
    for (const c of cvs) c.remove();
    frame(env);
    assert.equal(env.tracks[0].stops, 1, '元素都被移除：串流停掉');
  }
  {
    // 一張還在用（已送出）、另一張送出前被移除 → 串流留著
    const env = tabEnv();
    const { cvs } = giga(env);
    await tabGo(env);
    assert.equal(live(env, SUBMIT).length, 1);
    const which = jpegOf(last(env, SUBMIT).body.imageBase64) === 'JPEG:tab:p52:0.92' ? 1 : 0;
    cvs[which].remove();
    frame(env);
    assert.equal(env.tracks[0].stops, 0, '還有在用的 tab 紀錄：串流留著');
  }
});

tabTest('分頁畫面（Codex #2）：翻過一次沒成（提示還在、紀錄還留著）就再按 Alt+P → 沿用的紀錄不拿上一次裁切記下的尺寸比；等版面穩定時閱讀器重設 canvas 內部尺寸也照常送', async () => {
  const env = tabEnv();
  const { cvs } = giga(env, { lefts: [52] });
  await tabGo(env, { settings: NOFOLLOW() });
  reply(last(env, SUBMIT), 200, { status: 'done', result: { ...RESULT, blocks: [] } }, 'X-Cache: MISS');
  await settle(env);
  await pump(env, 2);
  assert.deepEqual(tips(env), [M.imgNoText], '第一次沒成：提示還在');
  const n0 = env.requests.filter((r) => r.path === SUBMIT).length;
  pageKey(env);   // 分享還開著：直接照「譯」的流程
  cvs[0].width = 900;   // 閱讀器重設內部尺寸
  cvs[0].height = 1150;
  frame(env);
  for (const r of live(env, '/api/settings')) reply(r, 200, CONTENT_SETTINGS());
  await settle(env);
  await pump(env);
  assert.deepEqual(env.by('img-clear').filter((d) => d.why === 'swapped'), [], '沒有被當成換圖丟掉');
  assert.equal(env.requests.filter((r) => r.path === SUBMIT).length, n0 + 1, '照常送出');
});

// ===========================================================================
// 跟讀：翻頁後自動翻新的一頁（plans/yakuru-page-follow.md 測試 1–22；16 在 settings-i18n／config）
// ===========================================================================

const bubbleOf = (env) => [...ballOf(env)._shadow.descendants()].find((e) => e.classList.contains('bubble')) || null;
// 圖片模組按了幾次「譯」（每次各讀一次設定；懸浮球面板打開時網頁翻譯也會讀設定，所以不直接數請求）
const starts = (env) => env.by('img-trigger').length;
const submits = (env) => env.requests.filter((r) => r.path === SUBMIT).length;
// 推進時間 ms 再跑一格（canvas 的取樣與跟讀的取樣都用 performance.now() 比）
function step(env, ms) {
  env.t += ms;
  frame(env);
}
// 跟讀自動開始的那一張：回設定 → 等擷取 → 回交件那一筆
async function autoGo(env, settings = CONTENT_SETTINGS()) {
  for (const r of live(env, '/api/settings')) reply(r, 200, settings);
  await settle(env, 8);
  return last(env, SUBMIT);
}
// canvas 換成 content：check 收掉舊的、跟讀第一次看到（600 ms）→ 第二次相同（500 ms）→ 自動開始
async function turn(env, cv, content) {
  cv.content = content;
  step(env, 600);
  step(env, 500);
  return autoGo(env);
}
// 懸浮球面板那一列的開關（pageOn）：打開面板讀 aria-checked，再點一次球關掉
function pageRowChecked(env) {
  const root = ballOf(env)._shadow;
  const ball = [...root.descendants()].find((e) => e.classList.contains('ball'));
  const click = () => { for (const l of [...ball.ls]) if (l.type === 'click') l.fn({ type: 'click', isTrusted: true, target: ball, preventDefault() {}, stopPropagation() {} }); };
  click();
  const row = [...root.descendants()].find((e) => e.getAttribute('aria-label') === `${PAGE_MENU} (Alt+P)`);
  const on = row ? row.getAttribute('aria-checked') : null;
  click();
  return on;
}
// 假的分頁畫面把「看得到的懸浮球」當成整格都變了（真的懸浮球只佔頁面幾格，差不到門檻）：跟讀的分頁測試先把它藏起來
function hideBall(env) { ballOf(env).style.setProperty('display', 'none'); }
async function canvasFollow(env, opts = {}) {
  const cv = addCanvas(env, opts);
  stack(env, [cv]);
  const { subs } = await pageGo(env);
  await done(env, subs[0]);
  return cv;
}
async function tabFollow(env, o = {}) {
  const { cvs } = giga(env, { lefts: [52], ...o });
  hideBall(env);
  await tabGo(env);
  await tabDoneAll(env);
  frame(env);
  return cvs[0];
}
const arrow = (env) => dispatch(env, env.dom.body, 'keydown', { key: 'ArrowRight', code: 'ArrowRight' });

test('跟讀 [1]：Alt+P 翻了一張讀得到的 canvas → 進跟讀（面板那一列開著、懸浮球旁提示一次）；canvas 換頁 → 舊譯圖收掉，連續兩次取樣相同後自動送出新的一頁、裝上譯圖；全程只按一次', async () => {
  const env = pageEnv();
  const cv = addCanvas(env);
  stack(env, [cv]);
  const { subs } = await pageGo(env);
  assert.equal(subs.length, 1);
  assert.deepEqual(env.by('img-follow'), [{ on: true }]);
  assert.equal(bubbleOf(env).textContent, M.imgFollowOn);
  assert.equal(pageRowChecked(env), 'true');
  await done(env, subs[0]);
  assert.ok(shown(ovOf(env)));
  bubbleOf(env).textContent = '';
  cv.content = 'page-2';
  step(env, 600);
  assert.equal(ovOf(env), null, '換頁：舊譯圖收掉');
  assert.equal(starts(env), 1, '第一次看到新的一頁：還不送');
  step(env, 500);
  assert.equal(starts(env), 2, '連續兩次相同：自動開始（讀設定）');
  const sub = await autoGo(env);
  assert.equal(jpegOf(sub.body.imageBase64), 'JPEG:page-2:0.92');
  await done(env, sub);
  assert.ok(shown(ovOf(env)), '新的一頁裝上譯圖');
  assert.deepEqual(env.by('img-follow').filter((d) => d.auto), [{ auto: true, n: 1 }]);
  assert.equal(env.by('img-page').filter((d) => d.action === 'start').length, 1, '只按了一次 Alt+P');
  assert.equal(bubbleOf(env).textContent, '', '提示只出一次');
  assert.deepEqual(pageCanvases(env), [], '不碰網頁的 canvas');
  assert.deepEqual(env.by('img-error'), []);
});

test('跟讀 [2]：新的一頁還在變（每次取樣都不同）→ 不送；穩定後才送', async () => {
  const env = pageEnv();
  const cv = await canvasFollow(env);
  cv.content = 'p2-a';
  step(env, 600);
  for (const c of ['p2-b', 'p2-c', 'p2-d']) {
    cv.content = c;
    step(env, 500);
    assert.equal(starts(env), 1, c);
  }
  step(env, 500);
  assert.equal(starts(env), 2);
  assert.equal(jpegOf((await autoGo(env)).body.imageBase64), 'JPEG:p2-d:0.92');
});

test('跟讀 [3]：換頁後又換回原本那一頁 → 會再送（腳本不記結果）；同一頁沒換 → 不重送', async () => {
  const env = pageEnv();
  const cv = await canvasFollow(env);
  await done(env, await turn(env, cv, 'page-2'));
  const back = await turn(env, cv, 'page-1');
  assert.equal(jpegOf(back.body.imageBase64), 'JPEG:page-1:0.92', '換回第一頁照樣送');
  await done(env, back);
  assert.ok(shown(ovOf(env)));
  const n = starts(env);
  for (let i = 0; i < 10; i++) step(env, 500);
  assert.equal(starts(env), n, '同一頁：不重送');
  assert.equal(submits(env), 3);
});

test('跟讀 [4]：翻出來沒有字（imgNoText）的那一頁不會自動重試；再翻下一頁照常自動翻', async () => {
  const env = pageEnv();
  const cv = await canvasFollow(env);
  await done(env, await turn(env, cv, 'page-2'), { ...RESULT, blocks: [] });
  assert.equal(status(env).textContent, M.imgNoText);
  const n = starts(env);
  for (let i = 0; i < 6; i++) { step(env, 500); env.clock.runTimers(5000); }
  assert.equal(starts(env), n, '同一頁不重試');
  const sub = await turn(env, cv, 'page-3');
  assert.equal(jpegOf(sub.body.imageBase64), 'JPEG:page-3:0.92');
});

test('跟讀 [5]：再按 Alt+P → 還原、跟讀結束、rAF 迴圈停（閒置沒有 rAF）；之後換頁不再翻', async () => {
  const env = pageEnv();
  const cv = await canvasFollow(env);
  const ev = pageKey(env);
  assert.equal(ev.defaultPrevented, true);
  assert.equal(ovOf(env), null);
  assert.deepEqual(env.by('img-follow').slice(-1), [{ on: false, why: 'toggle' }]);
  assert.deepEqual(env.by('img-page').filter((d) => d.action === 'restore').map((d) => d.trigger), ['key']);
  assert.equal(pageRowChecked(env), 'false');
  frame(env);
  assert.equal(env.rafq.length, 0, '閒置：沒有 rAF');
  cv.content = 'page-2';
  for (let i = 0; i < 4; i++) step(env, 500);
  assert.equal(starts(env), 1);
  assert.equal(env.rafq.length, 0);
});

test('跟讀 [6]：<img> 換 src（同一個元素）、換成新的 <img> 元素（舊的被移除、新的在同一個位置）→ 都會自動翻；新的圖還沒載完不送', async () => {
  const env = pageEnv();
  const img = addImg(env, { rect: rectAt(300, 0, 600, 800), nw: 600, nh: 800 });
  stack(env, [img]);
  const { subs } = await pageGo(env);
  assert.equal(subs[0].body.url, PLAIN);
  await done(env, subs[0]);
  assert.match(img.getAttribute('src'), /^blob:/, '換上譯圖');
  // 網站換到下一頁：同一個元素換 src
  const P2 = 'https://upload.example.org/photo-2.jpg';
  img.setAttribute('src', P2);
  img.currentSrc = P2;
  step(env, 600);
  assert.deepEqual(env.by('img-clear').map((d) => d.why), ['site']);
  step(env, 500);
  const s2 = await autoGo(env);
  assert.equal(s2.body.url, P2);
  await done(env, s2);
  // 換成新的 <img> 元素：還沒載完不送
  const P3 = 'https://upload.example.org/photo-3.jpg';
  img.remove();
  const img2 = addImg(env, { url: P3, rect: rectAt(300, 0, 600, 800), nw: 0, nh: 0, complete: false });
  stack(env, [img2]);
  const n = starts(env);
  for (let i = 0; i < 4; i++) step(env, 500);
  assert.equal(starts(env), n, '還沒載完：不送');
  Object.assign(img2, { complete: true, naturalWidth: 600, naturalHeight: 800 });
  step(env, 500);
  step(env, 500);
  assert.equal(starts(env), n + 1);
  assert.equal((await autoGo(env)).body.url, P3);
});

test('跟讀 [7]：範圍——跟讀中畫面別處出現一張夠大的圖（不在 anchors、和範圍重疊不到一半）→ 不翻', async () => {
  const env = pageEnv();
  const cv = await canvasFollow(env, { rect: rectAt(200, 0, 800, 800) });
  const side = addCanvas(env, { rect: rectAt(1000, 0, 200, 800), content: 'side' });   // 完全在範圍外
  const half = addCanvas(env, { rect: rectAt(850, 0, 350, 800), content: 'half' });   // 和範圍重疊 150／350
  stack(env, [side, half, cv]);
  for (let i = 0; i < 6; i++) step(env, 500);
  assert.equal(starts(env), 1, '範圍外的不翻');
  assert.ok(shown(ovOf(env)), '自己那一頁的譯圖留著');
  // 對照：範圍裡的那一張換頁照常自動翻（只翻它）
  cv.content = 'page-2';
  step(env, 600);
  step(env, 500);
  assert.equal(starts(env), 2);
  assert.equal(jpegOf((await autoGo(env)).body.imageBase64), 'JPEG:page-2:0.92');
  for (let i = 0; i < 4; i++) step(env, 500);
  assert.equal(starts(env), 2, '範圍外的照樣不翻');
});

test('跟讀 [8]：連續 20 次取樣沒有候選 → 取樣間隔變 2000 ms；候選出現後恢復 500 ms', async () => {
  const env = pageEnv();
  const cv = await canvasFollow(env);
  const reads = () => env.dom.ctl.contexts.length;
  cv.content = 'blank';   // 換頁中：一片空白（不算候選）
  step(env, 600);
  assert.equal(ovOf(env), null);
  for (let i = 2; i <= us.FOLLOW_MISS_MAX; i++) {
    const n = reads();
    step(env, 500);
    assert.equal(reads(), n + 1, `第 ${i} 次取樣`);
  }
  let n = reads();
  for (let i = 0; i < 3; i++) step(env, 500);
  assert.equal(reads(), n, '放慢之後 1500 ms 內不取樣');
  step(env, 500);
  assert.equal(reads(), n + 1, '每 2000 ms 取樣一次');
  cv.content = 'page-3';
  n = reads();
  step(env, 2000);
  assert.equal(reads(), n + 1, '看到候選');
  step(env, 500);
  assert.equal(reads(), n + 2, '恢復每 500 ms');
  assert.equal(starts(env), 2, '連續兩次相同：送');
  assert.equal([us.FOLLOW_MISS_MAX, us.FOLLOW_IDLE_MS, us.FOLLOW_HOLD_MS].join(','), '20,2000,3000');
  assert.deepEqual([...us.FOLLOW_PEEKS], [2000, 5000, 10000]);
});

test('跟讀 [9]：設定 image.follow: false → Alt+P 不進跟讀、和 0.15.77 相同；跟讀中讀到設定被關 → 結束；舊伺服器（沒有這個鍵）→ 當成開', async () => {
  // 設定快照說關了
  {
    const env = pageEnv({ gmStore: paired({ settingsCache: NOFOLLOW_CACHE() }) });
    const cv = addCanvas(env);
    stack(env, [cv]);
    await done(env, (await pageGo(env, NOFOLLOW())).subs[0]);
    assert.deepEqual(env.by('img-follow'), []);
    assert.equal(bubbleOf(env).textContent, '', '不提示');
    cv.content = 'page-2';
    step(env, 600);
    assert.equal(ovOf(env), null);
    for (let i = 0; i < 4; i++) step(env, 500);
    assert.equal(starts(env), 1, '不自動翻');
    assert.equal(env.rafq.length, 0, '閒置：沒有 rAF');
  }
  // 還沒讀過設定（快照不知道）：讀回的設定說關了 → 當場結束、不提示
  {
    const env = pageEnv();
    const cv = addCanvas(env);
    stack(env, [cv]);
    await done(env, (await pageGo(env, NOFOLLOW())).subs[0]);
    assert.deepEqual(env.by('img-follow'), [{ on: true }, { on: false, why: 'off' }]);
    assert.equal(bubbleOf(env).textContent, '');
    cv.content = 'page-2';
    for (let i = 0; i < 4; i++) step(env, 500);
    assert.equal(starts(env), 1);
  }
  // 跟讀中（自動翻下一頁時讀回的設定）被關 → 結束；那一頁照常翻完，之後不再自動翻
  {
    const env = pageEnv();
    const cv = await canvasFollow(env);
    cv.content = 'page-2';
    step(env, 600);
    step(env, 500);
    const sub = await autoGo(env, NOFOLLOW());
    assert.deepEqual(env.by('img-follow').slice(-1), [{ on: false, why: 'off' }]);
    await done(env, sub);
    assert.ok(shown(ovOf(env)));
    cv.content = 'page-3';
    for (let i = 0; i < 4; i++) step(env, 500);
    assert.equal(starts(env), 2);
  }
  // 舊伺服器：image 區塊沒有 follow → 開；只有明寫 false 才關
  assert.equal(us.imageBlockOf({ image: { enabled: true, minSize: 100 } }).follow, true);
  assert.equal(us.imageBlockOf({ image: { follow: 'no' } }).follow, true);
  assert.equal(us.imageBlockOf({ image: { follow: false } }).follow, false);
  assert.equal(us.imageSettingsView({ general: {} }).follow, true);
  assert.equal(us.imageCacheView(NOFOLLOW_CACHE()).follow, false, '快照帶得回來');
});

test('跟讀 [10]：全螢幕、播放器打開 → 跟讀結束；站內換頁：anchor 還在 → 繼續並自動翻新頁；anchor 都不在 → 結束', async () => {
  {
    const env = pageEnv();
    const cv = await canvasFollow(env);
    env.dom.document.fullscreenElement = env.dom.body;
    dispatch(env, env.dom.document, 'fullscreenchange');
    env.dom.document.fullscreenElement = null;
    assert.deepEqual(env.by('img-follow').slice(-1), [{ on: false, why: 'off' }]);
    cv.content = 'page-2';
    for (let i = 0; i < 4; i++) step(env, 500);
    assert.equal(starts(env), 1);
  }
  // 播放器打開（Prime Video 的路徑只有靜態驗）：清掉之後結束跟讀
  assert.match(SOURCE, /if \(playerOpen\) \{ clearAll\('player'\); followEnd\('off'\); \}/);
  {
    const env = pageEnv();
    const cv = await canvasFollow(env);
    env.loc.pathname = '/gallery/2';
    dispatch(env, env.win, 'popstate');
    assert.equal(ovOf(env), null, '換頁照舊清掉');
    assert.deepEqual(env.by('img-follow'), [{ on: true }], '同一個閱讀器元素還在：繼續');
    cv.content = 'page-2';
    step(env, 500);
    step(env, 500);
    assert.equal(jpegOf((await autoGo(env)).body.imageBase64), 'JPEG:page-2:0.92');
  }
  {
    const env = pageEnv();
    const cv = await canvasFollow(env);
    cv.remove();
    const other = addCanvas(env, { content: 'other-episode' });
    stack(env, [other]);
    env.loc.pathname = '/gallery/3';
    dispatch(env, env.win, 'popstate');
    assert.deepEqual(env.by('img-follow').slice(-1), [{ on: false, why: 'nav' }]);
    for (let i = 0; i < 4; i++) step(env, 500);
    assert.equal(starts(env), 1);
  }
});

tabTest('跟讀 [11]：分享分頁——譯圖裝上後按方向鍵 → 疊層藏起來（不是收掉）；串流畫面連續兩次取樣相同而且和原頁不同 → 舊紀錄收掉、重用串流自動擷取並翻新頁', async () => {
  const env = tabEnv();
  const cv = await tabFollow(env);
  assert.deepEqual(env.by('img-follow'), [{ on: true }]);
  const ov = ovOf(env);
  assert.ok(shown(ov));
  arrow(env);
  assert.equal(ovOf(env), ov, '紀錄還在');
  assert.ok(!shown(ov), '疊層藏起來');
  assert.deepEqual(env.by('img-clear'), []);
  cv.content = 'p52-next';
  const n = starts(env);
  await pump(env, 70);
  assert.deepEqual(env.by('img-clear').map((d) => d.why), ['swapped']);
  assert.equal(starts(env), n + 1, '自動開始');
  for (const r of live(env, '/api/settings')) reply(r, 200, CONTENT_SETTINGS());
  await settle(env);
  await pump(env);
  assert.equal(jpegOf(last(env, SUBMIT).body.imageBase64), 'JPEG:tab:p52-next:0.92');
  assert.equal(env.media.calls.length, 1, '重用串流、不再呼叫 getDisplayMedia');
  await tabDoneAll(env);
  frame(env);
  assert.ok(shown(ovOf(env)));
  assert.deepEqual(env.by('img-error'), []);
});

tabTest('跟讀 [12]：分享分頁——使用者動了但畫面沒換 → 藏滿 3 秒疊層顯示回來，沒有新的請求', async () => {
  const env = tabEnv();
  await tabFollow(env);
  const ov = ovOf(env);
  const n = env.requests.length;
  arrow(env);
  await pump(env, 120);   // 約 2 秒
  assert.ok(!shown(ov), '還沒滿 3 秒：藏著');
  await pump(env, 90);    // 約 3.6 秒
  assert.equal(ovOf(env), ov);
  assert.ok(shown(ov), '顯示回來');
  assert.equal(env.requests.length, n);
  assert.deepEqual(env.by('img-clear'), []);
});

tabTest('跟讀 [13]：分享分頁——跟讀期間沒有作用中的 tab 紀錄時串流不停；按 Alt+P 還原 → 串流停；使用者從瀏覽器停止分享 → 跟讀結束、提示一次', async () => {
  {
    const env = tabEnv();
    giga(env, { lefts: [52] });
    pageKey(env);
    await env.grant();   // 讀設定中
    arrow(env);          // 送出之前作廢
    assert.deepEqual(tips(env), [M.imgTabPartly]);
    assert.equal(env.tracks[0].stops, 0, '跟讀中：串流留著');
    const ev = pageKey(env);
    assert.equal(ev.defaultPrevented, true);
    assert.equal(env.tracks[0].stops, 1, '還原：串流停');
    assert.deepEqual(env.by('img-follow').slice(-1), [{ on: false, why: 'toggle' }]);
    assert.deepEqual(env.by('img-page').filter((d) => d.action === 'tab-stop').map((d) => d.why), ['restore']);
  }
  {
    const env = tabEnv();
    await tabFollow(env);
    env.endTrack();
    assert.deepEqual(env.by('img-follow').slice(-1), [{ on: false, why: 'stream' }]);
    assert.equal(bubbleOf(env).textContent, M.imgFollowOff);
  }
});

tabTest('跟讀 [14]：分享分頁沒在跟讀（設定關）→ 使用者一動照舊收掉', async () => {
  const env = tabEnv({ opts: { gmStore: paired({ settingsCache: NOFOLLOW_CACHE() }) } });
  giga(env, { lefts: [52] });
  await tabGo(env, { settings: NOFOLLOW() });
  await tabDoneAll(env);
  frame(env);
  assert.ok(shown(ovOf(env)));
  arrow(env);
  assert.equal(ovOf(env), null);
  assert.deepEqual(env.by('img-clear').map((d) => d.why), ['user']);
  assert.deepEqual(env.by('img-follow'), []);
});

tabTest('跟讀 [15]：tabPeek 和 tabGrab 對同一格畫面、同一個元素算出的裁切區相同（高解析螢幕：倍率 2）', async () => {
  const env = tabEnv({ scale: 2 });
  await tabFollow(env);
  const grabs = env.crops.filter((c) => c.a[2] > 2);
  assert.ok(grabs.length >= 2);
  const want = grabs[0].a.join(',');
  assert.ok(want.startsWith('104,0,1096,1600,'), want);
  assert.ok(grabs.every((c) => c.a.join(',') === want));
  const n = env.crops.length;
  arrow(env);
  await pump(env, 60);
  const peeks = env.crops.slice(n);
  assert.ok(peeks.length >= 1, '藏著的期間看了串流畫面');
  assert.ok(peeks.every((c) => c.a.join(',') === want), peeks.map((c) => c.a.join(',')).join('|'));
});

tabTest('跟讀 [17]：藏著的 tab 紀錄——連跑好幾格定位（check／place）疊層仍然藏著；看串流畫面時疊層是藏的（拍到的是底下的頁面）', async () => {
  const env = tabEnv();
  await tabFollow(env);
  const ov = ovOf(env);
  const n = env.crops.length;
  arrow(env);
  for (let i = 0; i < 5; i++) {
    frame(env);
    assert.ok(!shown(ov), `第 ${i + 1} 格`);
  }
  let seen = 0;
  await pump(env, 60, { before: () => { if (shown(ov)) seen++; } });
  assert.equal(seen, 0, '一直藏著');
  const peeks = env.crops.slice(n);
  assert.ok(peeks.length >= 1);
  assert.ok(peeks.every((c) => c.label === 'p52' && c.flags === ''), peeks.map((c) => c.label + c.flags).join('|'));
});

test('跟讀 [18]：站內換頁由 tick() 自己發現（沒有其他事件叫醒）、anchor 還在 → 下一格照樣排了、之後新頁自動翻', async () => {
  const env = pageEnv();
  const cv = await canvasFollow(env);
  assert.equal(env.rafq.length, 1, '跟讀中：有一格在排');
  env.loc.pathname = '/gallery/2';   // 沒有 popstate、沒有游標事件：這一格自己發現
  frame(env);
  assert.equal(ovOf(env), null, '換頁照舊清掉');
  assert.equal(env.rafq.length, 1, '下一格照樣排了');
  assert.deepEqual(env.by('img-follow'), [{ on: true }]);
  cv.content = 'page-2';
  step(env, 500);
  step(env, 500);
  assert.equal(jpegOf((await autoGo(env)).body.imageBase64), 'JPEG:page-2:0.92');
});

tabTest('跟讀 [19]：跟讀中 pageActive 是空的三種情況（沒有字的那一頁之後、兩頁之間、tab 疊層藏著）再按 Alt+P → 都是結束跟讀', async () => {
  // 沒有字的那一頁之後
  {
    const env = pageEnv();
    const cv = addCanvas(env);
    stack(env, [cv]);
    await done(env, (await pageGo(env)).subs[0], { ...RESULT, blocks: [] });
    env.clock.runTimers(5000);
    frame(env);
    const n = env.requests.length;
    const ev = pageKey(env);
    assert.equal(ev.defaultPrevented, true);
    assert.deepEqual(env.by('img-page').filter((d) => d.action !== 'arm').map((d) => d.action), ['start', 'restore']);
    assert.deepEqual(env.by('img-follow').slice(-1), [{ on: false, why: 'toggle' }]);
    assert.equal(env.requests.length, n, '沒有新的請求');
  }
  // 兩頁之間（舊的收掉了、新的還沒穩定）
  {
    const env = pageEnv();
    const cv = await canvasFollow(env);
    cv.content = 'page-2';
    step(env, 600);
    assert.equal(ovOf(env), null);
    const n = env.requests.length;
    assert.equal(pageKey(env).defaultPrevented, true);
    assert.deepEqual(env.by('img-follow').slice(-1), [{ on: false, why: 'toggle' }]);
    for (let i = 0; i < 4; i++) step(env, 500);
    assert.equal(env.requests.length, n);
  }
  // tab 疊層藏著
  {
    const env = tabEnv();
    await tabFollow(env);
    arrow(env);
    assert.ok(!shown(ovOf(env)));
    const n = env.requests.length;
    assert.equal(pageKey(env).defaultPrevented, true);
    assert.equal(ovOf(env), null, '藏著的紀錄也收掉');
    assert.equal(env.tracks[0].stops, 1, '串流停');
    assert.deepEqual(env.by('img-follow').slice(-1), [{ on: false, why: 'toggle' }]);
    await pump(env, 60);
    assert.equal(env.requests.length, n);
  }
});

test('跟讀 [20]：穩定判斷——處理過 A 之後取樣依序是 B、A、B → 最後那個 B 不能直接送；B、（候選消失一輪）、B → 也不能送；B、B → 送', async () => {
  const env = pageEnv();
  const cv = await canvasFollow(env);   // A＝page-1
  cv.content = 'page-2';
  step(env, 600);   // B
  cv.content = 'page-1';
  step(env, 500);   // A
  cv.content = 'page-2';
  step(env, 500);   // B（和上一輪的 A 不同）
  assert.equal(starts(env), 1, 'B、A、B 不送');
  cv.content = 'blank';
  step(env, 500);   // 候選消失一輪
  cv.content = 'page-2';
  step(env, 500);   // B（上一個 B 隔了一輪）
  assert.equal(starts(env), 1, 'B、（沒有）、B 不送');
  step(env, 500);   // B、B
  assert.equal(starts(env), 2);
  assert.equal(jpegOf((await autoGo(env)).body.imageBase64), 'JPEG:page-2:0.92');
});

tabTest('跟讀 [21]：分享分頁晚換頁——按鍵 → 藏起來；3 秒內畫面都和原頁相同 → 顯示回來；之後（沒有任何使用者事件）畫面換了 → 第 2／5／10 秒的補看發現 → 收掉、自動翻新頁；補看時畫面沒換 → 立刻顯示回來、沒有請求；三次之後不再補看', async () => {
  {
    const env = tabEnv();
    const cv = await tabFollow(env);
    const ov = ovOf(env);
    arrow(env);
    await pump(env, 200);   // 約 3.4 秒
    assert.ok(shown(ov), '畫面沒換：顯示回來');
    const n = starts(env);
    cv.content = 'p52-late';   // 網站晚一點才換頁，之後使用者沒有再動
    let hid = false;
    await pump(env, 240, { before: () => { if (ovOf(env) === ov && !shown(ov)) hid = true; } });
    assert.ok(hid, '補看時藏起來');
    assert.deepEqual(env.by('img-clear').map((d) => d.why), ['swapped']);
    assert.equal(starts(env), n + 1, '自動翻新頁');
  }
  {
    const env = tabEnv();
    await tabFollow(env);
    const ov = ovOf(env);
    arrow(env);
    await pump(env, 200);
    assert.ok(shown(ov));
    const n = env.requests.length;
    let hides = 0;
    let was = true;
    let longest = 0;
    let run = 0;
    await pump(env, 1000, { before: () => {   // 約 17 秒
      const now = shown(ov);
      if (was && !now) hides++;
      run = now ? 0 : run + 1;
      longest = Math.max(longest, run);
      was = now;
    } });
    assert.equal(hides, 3, '第 2／5／10 秒各補看一次，之後不再補看');
    assert.ok(longest <= 32, `補看沒換：下一輪就顯示回來（最長藏 ${longest} 格）`);
    assert.ok(shown(ov));
    assert.equal(env.requests.length, n, '沒有請求');
  }
});

test('跟讀 [22]：pageCandidates 回傳的 canvas 候選帶簽章，followTick 一輪取樣對每張 canvas 只讀一次像素', async () => {
  const env = pageEnv();
  const a = addCanvas(env, { rect: rectAt(0, 0, 600, 800), content: 'a1' });
  const b = addCanvas(env, { rect: rectAt(600, 0, 600, 800), content: 'b1' });
  stack(env, [a, b]);
  await pageGo(env);
  await doneAll(env);
  assert.equal(part(env, 'ov').length, 2);
  a.content = 'a2';
  b.content = 'b2';
  step(env, 600);   // check 收掉兩張；跟讀第一次看到
  assert.equal(part(env, 'ov').length, 0);
  const reads = () => env.dom.ctl.contexts.length;
  const n = reads();
  step(env, 500);   // 穩定 → 兩張都自動開始
  assert.equal(reads(), n + 2, '兩張各讀一次（啟動不再讀）');
  assert.equal(env.by('img-follow').filter((d) => d.auto).map((d) => d.n).join(), '2');
  assert.equal(starts(env), 4);
});

test('跟讀：三語訊息齊全', () => {
  for (const lang of ['zh-TW', 'en', 'ja']) for (const k of ['imgFollowOn', 'imgFollowOff']) assert.ok(us.MESSAGES[lang][k], `${lang} ${k}`);
  assert.equal(us.MESSAGES['zh-TW'].imgFollowOn, '翻頁後會自動翻譯；再按 Alt+P 結束');
  assert.equal(us.MESSAGES['zh-TW'].imgFollowOff, '分享已停止，自動翻譯結束');
  assert.equal(us.MESSAGES.en.imgFollowOn, 'Pages will be translated as you turn them. Press Alt+P again to stop.');
  assert.equal(us.MESSAGES.en.imgFollowOff, 'Sharing stopped; automatic translation ended.');
});

// ---- Codex 審查（跟讀）：「處理過」的紀錄不能把譯圖已經不在、或請求沒做完的那一頁永遠擋掉；手動開始時快取說關、伺服器說開 ----

test('跟讀 [23]：翻了 A → 顯示 B 的時間夠把 A 的譯圖收掉、B 還沒穩定就翻回 A → A 照穩定規則再翻一次（只一次）；沒有字的頁停在原頁、或翻走再翻回都不重試', async () => {
  {
    const env = pageEnv();
    const cv = await canvasFollow(env);
    cv.content = 'page-2';
    step(env, 600);
    assert.equal(ovOf(env), null, 'A 的譯圖收掉');
    cv.content = 'page-1';   // B 只被看到一次就翻回 A
    step(env, 500);
    assert.equal(starts(env), 1, '翻回 A 的第一次取樣：還不送');
    step(env, 500);
    assert.equal(starts(env), 2, 'A 連續兩次相同：再翻一次');
    const sub = await autoGo(env);
    assert.equal(jpegOf(sub.body.imageBase64), 'JPEG:page-1:0.92');
    await done(env, sub);
    assert.ok(shown(ovOf(env)), 'A 的譯圖裝回來');
    for (let i = 0; i < 8; i++) step(env, 500);
    assert.equal(starts(env), 2, '只再翻一次');
    assert.equal(env.by('img-page').filter((d) => d.action === 'start').length, 1, '只按了一次 Alt+P');
  }
  {
    const env = pageEnv();
    const cv = await canvasFollow(env);
    await done(env, await turn(env, cv, 'page-2'), { ...RESULT, blocks: [] });
    assert.equal(status(env).textContent, M.imgNoText);
    const n = starts(env);
    for (let i = 0; i < 6; i++) { step(env, 500); env.clock.runTimers(5000); }
    assert.equal(starts(env), n, '沒有字：停在原頁不重試');
    cv.content = 'page-x';
    step(env, 500);
    cv.content = 'page-2';
    for (let i = 0; i < 6; i++) step(env, 500);
    assert.equal(starts(env), n, '沒有字：翻走（沒穩定）再翻回也不重試');
  }
});

tabTest('跟讀 [24]：分享分頁——自動翻的那一頁已送出、結果回來前使用者動了 → 請求收掉；畫面沒換 → 穩定後重送一次並裝上譯圖；畫面換了 → 翻新的一頁；還沒送出就被作廢的也一樣重試', async () => {
  // 讓跟讀自動開始翻 p52-next，回設定、推進到送出（還沒回結果）
  async function autoSent(env, cv) {
    arrow(env);
    cv.content = 'p52-next';
    const n = starts(env);
    await pump(env, 70);
    assert.equal(starts(env), n + 1, '自動開始');
    for (const r of live(env, '/api/settings')) reply(r, 200, CONTENT_SETTINGS());
    await settle(env);
    await pump(env);
    const sub = last(env, SUBMIT);
    assert.equal(jpegOf(sub.body.imageBase64), 'JPEG:tab:p52-next:0.92');
    return sub;
  }
  // 被收掉的那一筆結果晚到（號碼牌傳輸層對本機一次只放行一筆，回了下一筆才送得出去）：不裝上
  async function late(env, sub) {
    if (sub.replied || sub.aborted) return;
    reply(sub, 200, { status: 'done', result: RESULT }, 'X-Cache: MISS');
    await settle(env);
    frame(env);
    assert.equal(ovOf(env), null, '晚到的結果不裝上');
  }
  {
    const env = tabEnv();
    const cv = await tabFollow(env);
    const sub = await autoSent(env, cv);
    const n = starts(env);
    arrow(env);   // 結果回來之前動了，畫面沒換
    assert.ok(env.by('img-clear').some((d) => d.why === 'user'), '已送出的收掉');
    await late(env, sub);
    await pump(env, 70);
    assert.equal(starts(env), n + 1, '畫面沒換：穩定後重試一次');
    for (const r of live(env, '/api/settings')) reply(r, 200, CONTENT_SETTINGS());
    await settle(env);
    await pump(env);
    assert.equal(jpegOf(last(env, SUBMIT).body.imageBase64), 'JPEG:tab:p52-next:0.92');
    await tabDoneAll(env);
    frame(env);
    assert.ok(shown(ovOf(env)), '裝上譯圖');
    const m = starts(env);
    await pump(env, 120);
    assert.equal(starts(env), m, '之後同一頁不再送');
    assert.equal(env.media.calls.length, 1, '重用串流');
  }
  {
    const env = tabEnv();
    const cv = await tabFollow(env);
    const sub = await autoSent(env, cv);
    const n = starts(env);
    arrow(env);
    cv.content = 'p52-third';   // 這次畫面換了
    await late(env, sub);
    await pump(env, 70);
    assert.equal(starts(env), n + 1);
    for (const r of live(env, '/api/settings')) reply(r, 200, CONTENT_SETTINGS());
    await settle(env);
    await pump(env);
    assert.equal(jpegOf(last(env, SUBMIT).body.imageBase64), 'JPEG:tab:p52-third:0.92');
  }
  {
    const env = tabEnv();
    const cv = await tabFollow(env);
    arrow(env);
    cv.content = 'p52-next';
    const n = starts(env);
    await pump(env, 70);
    assert.equal(starts(env), n + 1, '自動開始（讀設定中）');
    arrow(env);   // 還沒送出：作廢
    assert.deepEqual(tips(env), [M.imgTabPartly]);
    await pump(env, 70);
    assert.equal(starts(env), n + 2, '畫面沒換：穩定後重試一次');
    for (const r of live(env, '/api/settings')) reply(r, 200, CONTENT_SETTINGS());
    await settle(env);
    await pump(env);
    assert.equal(jpegOf(last(env, SUBMIT).body.imageBase64), 'JPEG:tab:p52-next:0.92');
  }
});

test('跟讀 [25]：快取裡 follow=false、伺服器讀回 true → 這次 Alt+P 之後換頁會自動翻（設定確認後提示一次）；伺服器也說關 → 不進跟讀；先還原再讓設定晚回來 → 不會偷偷進跟讀', async () => {
  const cached = () => pageEnv({ gmStore: paired({ settingsCache: NOFOLLOW_CACHE() }) });
  {
    const env = cached();
    const cv = addCanvas(env);
    stack(env, [cv]);
    const { subs } = await pageGo(env);   // 伺服器：follow 預設開
    assert.equal(subs.length, 1);
    assert.deepEqual(env.by('img-follow'), [{ on: true }]);
    assert.equal(bubbleOf(env).textContent, M.imgFollowOn);
    await done(env, subs[0]);
    const sub = await turn(env, cv, 'page-2');
    assert.equal(starts(env), 2, '換頁自動翻');
    assert.equal(jpegOf(sub.body.imageBase64), 'JPEG:page-2:0.92');
  }
  {
    const env = cached();
    const cv = addCanvas(env);
    stack(env, [cv]);
    const { subs } = await pageGo(env, NOFOLLOW());
    await done(env, subs[0]);
    cv.content = 'page-2';
    for (let i = 0; i < 4; i++) step(env, 500);
    assert.equal(starts(env), 1, '伺服器也說關：不跟讀');
    assert.deepEqual(env.by('img-follow'), []);
  }
  {
    const env = cached();
    const cv = addCanvas(env);
    stack(env, [cv]);
    pageKey(env);                       // 開始（讀設定中）
    const pending = live(env, '/api/settings');
    pageKey(env);                       // 還原
    assert.deepEqual(env.by('img-page').map((d) => d.action).filter((a) => a === 'start' || a === 'restore'), ['start', 'restore']);
    for (const r of pending) reply(r, 200, CONTENT_SETTINGS());   // 設定晚回來，而且說開
    await settle(env, 8);
    cv.content = 'page-2';
    for (let i = 0; i < 4; i++) step(env, 500);
    assert.equal(starts(env), 1);
    assert.deepEqual(env.by('img-follow'), [], '沒有偷偷進跟讀');
    // 之後在別張圖按「譯」（同一個網頁）讀回開著：也不會因為上一次留下的意圖進跟讀
    const img = addImg(env);
    stack(env, [img]);
    hover(env, img);
    clickBtn(env);
    for (const r of live(env, '/api/settings')) reply(r, 200, CONTENT_SETTINGS());
    await settle(env, 8);
    assert.deepEqual(env.by('img-follow'), []);
  }
});

// ---- 跟讀：同一次換頁裡看得到的每一張都要各翻一次（heros-web／Comici 實測的閱讀器行為當替身）----
// 視窗 2550×1261；固定 5 個 canvas（pointer-events:none，顯示 633×900、內部 950×1350），位置（left）由「槽」決定：
// 槽 0＝3170（上一跨頁，視窗外）、槽 1＝1267（右頁）、槽 2＝634（左頁）、槽 3＝−1269、槽 4＝−1902（下一跨頁，先畫好、在視窗外）。
// 翻一頁：槽 2、3、4 的元素滑到槽 0、1、2（內容跟著元素走）；槽 0、1 的元素被回收：換上更後面那一跨頁的內容、直接放到槽 4、3。
const HEROS_SLOTS = [3170, 1267, 634, -1269, -1902];
const herosPage = (n) => `pg-${String.fromCharCode(65 + n)}`;   // 單一字母：假像素的種子彼此不撞
const sentOf = (q) => jpegOf(q.body.imageBase64).replace(/^JPEG:|:0\.92$/g, '');
function herosEnv() {
  const env = pageEnv();
  env.win.innerWidth = 2550;
  env.win.innerHeight = 1261;
  const { nav, wrap, cvs } = unhitReader(env, { lefts: HEROS_SLOTS, w: 633, h: 900 });
  nav.rect = rectAt(0, 0, 2550, 1261);
  wrap.rect = rectAt(0, 0, 2550, 1261);
  cvs.forEach((c, i) => { c.content = herosPage(i); });
  return { env, order: cvs.slice(), next: 5, moves: [], t0: 0, dur: 0, late: null };
}
const herosAt = (c, left) => { c.rect = rectAt(left, 0, 633, 900); };
// 翻一頁（dur＝滑動動畫的毫秒數；late＝左頁晚幾毫秒才畫好，之前一片空白）；回這一跨頁的 [右頁, 左頁] 內容
function herosTurn(r, dur, late = null) {
  const [a, b, c, d, e] = r.order;
  b.content = herosPage(r.next);
  a.content = herosPage(r.next + 1);
  r.next += 2;
  herosAt(b, HEROS_SLOTS[3]);
  herosAt(a, HEROS_SLOTS[4]);
  r.order = [c, d, e, b, a];
  r.moves = [[c, HEROS_SLOTS[2], HEROS_SLOTS[0]], [d, HEROS_SLOTS[3], HEROS_SLOTS[1]], [e, HEROS_SLOTS[4], HEROS_SLOTS[2]]];
  r.t0 = r.env.t;
  r.dur = dur;
  const want = [d.content, e.content];
  if (late !== null) { r.late = { el: e, content: e.content, at: r.env.t + late }; e.content = 'blank'; }
  herosMove(r);
  return want;
}
function herosMove(r) {
  const f = r.dur > 0 ? Math.min(1, (r.env.t - r.t0) / r.dur) : 1;
  for (const [el, from, to] of r.moves) herosAt(el, Math.round(from + (to - from) * f));
  if (r.late && r.env.t >= r.late.at) { r.late.el.content = r.late.content; r.late = null; }
}
// 推進 ms（每 50 ms 一格）：照動畫搬位置、回所有設定與交件（交件一律翻好），記下送出的內容
async function herosRun(r, ms, sent) {
  const env = r.env;
  for (let t = 0; t < ms; t += 50) {
    env.t += 50;
    herosMove(r);
    frame(env);
    for (let k = 0; k < 6; k++) {
      const rs = live(env, '/api/settings');
      const ss = live(env, SUBMIT);
      if (!rs.length && !ss.length) break;
      for (const q of rs) reply(q, 200, CONTENT_SETTINGS());
      for (const s of ss) {
        sent.push(sentOf(s));
        reply(s, 200, { status: 'done', result: RESULT }, 'X-Cache: MISS');
      }
      await settle(env, 8);
    }
  }
}
// 一個組合：Alt+P 翻好第一跨頁 → 連翻 turns 次（每次在取樣節拍之後 phase ms 按）；回不合的描述（空＝都對）
async function herosCase(dur, phase, { turns = 4, late = null } = {}) {
  const r = herosEnv();
  const env = r.env;
  const sent = [];
  const t0 = env.t;   // 跟讀開始的時刻＝取樣節拍的起點（之後每 PAGE_SIG_MS 一次）
  await pageGo(env);
  await doneAll(env);
  const bad = [];
  const init = env.requests.filter((q) => q.path === SUBMIT).map(sentOf).sort();
  if (init.join() !== [herosPage(1), herosPage(2)].sort().join()) bad.push(`起始送了 ${init.join('+')}`);
  for (let i = 1; i <= turns; i++) {
    await herosRun(r, ((phase - ((env.t - t0) % 500)) + 500) % 500, sent);   // 對齊：距離上一個取樣節拍 phase ms
    const want = herosTurn(r, dur, late);
    await herosRun(r, 5000, sent);
    const got = sent.splice(0);
    if (!(got.length === 2 && got.slice().sort().join() === want.slice().sort().join())) bad.push(`第${i}次 要 ${want.join('+')} 送了 ${got.join('+') || '（無）'}`);
  }
  return bad;
}

test('跟讀 [26]：heros-web 替身——滑動動畫 {0,150,300,450,600,900} ms × 按翻頁的相位 {0,100,200,300,400} ms × 連翻 4 次：每次換頁 5 秒內畫面上的兩頁各送一次、不多送、不翻視窗外的', async () => {
  const fails = [];
  for (const dur of [0, 150, 300, 450, 600, 900]) {
    for (const phase of [0, 100, 200, 300, 400]) {
      const bad = await herosCase(dur, phase);
      if (bad.length) fails.push(`動畫${dur}/相位${phase}：${bad.join('；')}`);
    }
  }
  assert.deepEqual(fails, []);
});

// 直向捲動的閱讀器：一欄 600 寬、每頁 850 高、間隔 20，元素不回收；一次往下捲 600（動畫 dur ms）。
// 每次捲完 5 秒內：畫面上（看得到的面積到視窗 10%）的每一張都已送過；全程每一張最多送一次
async function scrollCase(dur, phase, turns = 6) {
  const env = pageEnv();
  const { nav, wrap, cvs } = unhitReader(env, { lefts: [0, 1, 2, 3, 4, 5, 6, 7], w: 600, h: 850 });
  nav.rect = rectAt(0, 0, 1200, 800);
  wrap.rect = rectAt(0, 0, 1200, 800);
  cvs.forEach((c, i) => { c.content = herosPage(i); });
  let from = 0;
  let to = 0;
  let at = 0;
  const place = () => {
    const f = dur > 0 ? Math.min(1, (env.t - at) / dur) : 1;
    const s = Math.round(from + (to - from) * f);
    cvs.forEach((c, i) => { c.rect = rectAt(300, 870 * i - s, 600, 850); });
  };
  place();
  const sent = [];
  const t0 = env.t;
  await pageGo(env);
  await doneAll(env);
  sent.push(...env.requests.filter((q) => q.path === SUBMIT).map(sentOf));
  const bad = [];
  const seenNow = () => cvs.filter((c) => visArea(c.getBoundingClientRect(), 1200, 800) >= 0.1 * 1200 * 800).map((c) => c.content);
  const run = async (ms) => {
    for (let t = 0; t < ms; t += 50) {
      env.t += 50;
      place();
      frame(env);
      for (let k = 0; k < 6; k++) {
        const rs = live(env, '/api/settings');
        const ss = live(env, SUBMIT);
        if (!rs.length && !ss.length) break;
        for (const q of rs) reply(q, 200, CONTENT_SETTINGS());
        for (const s of ss) { sent.push(sentOf(s)); reply(s, 200, { status: 'done', result: RESULT }, 'X-Cache: MISS'); }
        await settle(env, 8);
      }
    }
  };
  for (let i = 1; i <= turns; i++) {
    await run(((phase - ((env.t - t0) % 500)) + 500) % 500);
    from = to;
    to += 600;
    at = env.t;
    await run(5000);
    const miss = seenNow().filter((p) => !sent.includes(p));
    if (miss.length) bad.push(`第${i}次 沒翻 ${miss.join('+')}`);
  }
  const dup = sent.filter((p, i) => sent.indexOf(p) !== i);
  if (dup.length) bad.push(`重送 ${dup.join('+')}`);
  return bad;
}
const visArea = (r, vw, vh) => Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));

test('跟讀 [28]：直向捲動的閱讀器（同時看得到 2–3 張、一張張往上捲）——捲動動畫 {0,300,600} ms × 相位 {0,250} × 連捲 6 次：每次捲完畫面上的每一張都翻到、沒有重送', async () => {
  const fails = [];
  for (const dur of [0, 300, 600]) {
    for (const phase of [0, 250]) {
      const bad = await scrollCase(dur, phase);
      if (bad.length) fails.push(`動畫${dur}/相位${phase}：${bad.join('；')}`);
    }
  }
  assert.deepEqual(fails, []);
});

// 分享分頁（讀不到像素、從串流看）：跨頁兩張翻好 → 使用者翻頁：一張翻過的元素換上新內容留在畫面上、另一個沒翻過的元素搬進來 → 兩張都翻
tabTest('跟讀 [29]：分享分頁——翻頁後畫面上一張是翻過的元素（新內容）、一張是沒翻過的元素 → 兩張都自動翻', async () => {
  const env = tabEnv();
  const { cvs } = giga(env, { lefts: [52, 600, -1200] });
  hideBall(env);
  await tabGo(env);
  await tabDoneAll(env);
  frame(env);
  const [A, B, C] = cvs;
  assert.equal(part(env, 'ov').filter(shown).length, 2, '跨頁兩張翻好');
  arrow(env);
  B.rect = rectAt(-1800, 0, 548, 800);
  A.content = 'p-next';
  A.rect = rectAt(600, 0, 548, 800);
  C.rect = rectAt(52, 0, 548, 800);
  const sent = [];
  for (let i = 0; i < 12; i++) {
    await pump(env, 20);
    for (const q of live(env, '/api/settings')) reply(q, 200, CONTENT_SETTINGS());
    await settle(env);
    for (const s of live(env, SUBMIT)) { sent.push(sentOf(s)); reply(s, 200, { status: 'done', result: RESULT }, 'X-Cache: MISS'); }
    await settle(env);
  }
  assert.deepEqual(sent.slice().sort(), ['tab:p-1200', 'tab:p-next']);
  assert.equal(env.media.calls.length, 1, '重用串流');
});

// 分享分頁：自動翻的新一頁回「沒有字」或失敗 → 圖中央出提示框（我們自己畫在頁面上的，分享的畫面裡看得到）。
// 假的分頁畫面：宿主裡有看得到的狀態框時，每一格裁切都帶 +self（＝提示框大到蓋過簽章門檻）
tabTest('跟讀 [30]：分享分頁——新的一頁翻完沒有字／失敗，提示框出現在被取樣的那張上：提示期間與提示收起後都不再送同一頁；真的換頁照常翻', async () => {
  for (const [label, answer] of [
    ['沒有字', (s) => reply(s, 200, { status: 'done', result: { ...RESULT, blocks: [] } }, 'X-Cache: MISS')],
    ['失敗', (s) => reply(s, 500, { error: { code: 'INTERNAL', message: 'x' } })],
  ]) {
    const env = tabEnv();
    const cv = await tabFollow(env);
    arrow(env);
    cv.content = 'p52-next';
    await pump(env, 70);
    for (const r of live(env, '/api/settings')) reply(r, 200, CONTENT_SETTINGS());
    await settle(env);
    await pump(env);
    const sub = last(env, SUBMIT);
    assert.equal(jpegOf(sub.body.imageBase64), 'JPEG:tab:p52-next:0.92', label);
    answer(sub);
    await settle(env);
    assert.equal(tips(env).length, 1, `${label}：圖中央有提示框`);
    const n = submits(env) + live(env, SUBMIT).length;
    const s0 = starts(env);
    await pump(env, 600);   // 約 10 秒，提示框一直在
    assert.equal(starts(env), s0, `${label}：提示期間不重送同一頁`);
    env.clock.runTimers(5000);   // 提示收起
    await settle(env);
    assert.deepEqual(tips(env), [], `${label}：提示收起`);
    await pump(env, 120);
    assert.equal(starts(env), s0, `${label}：提示收起後也不重送`);
    assert.equal(submits(env) + live(env, SUBMIT).length, n);
    cv.content = 'p52-third';   // 網站自己換頁（沒有使用者動作）
    await pump(env, 70);
    assert.equal(starts(env), s0 + 1, `${label}：真的換頁照常翻`);
    for (const r of live(env, '/api/settings')) reply(r, 200, CONTENT_SETTINGS());
    await settle(env);
    await pump(env);
    assert.equal(jpegOf(last(env, SUBMIT).body.imageBase64), 'JPEG:tab:p52-third:0.92', label);
  }
});

// ---- 閱讀區跟著版面：視窗大小變了、翻好的頁停在新位置；單頁變跨頁；站內換網址後閱讀器藏起來；自動開始的那一頁擷取時版面動了 ----

test('跟讀 [31]：視窗變小、翻好的 <img> 停在新位置 → 閱讀區跟著它；閱讀器把它換成新的 <img> 放在新位置 → 照常自動翻（對照：視窗沒變）', async () => {
  for (const resize of [false, true]) {
    const label = resize ? '視窗變小' : '對照';
    const env = pageEnv();
    env.win.innerWidth = 2000;
    const img = addImg(env, { rect: rectAt(700, 0, 600, 800), nw: 600, nh: 800 });
    stack(env, [img]);
    await done(env, (await pageGo(env)).subs[0]);
    let left = 700;
    if (resize) {
      env.win.innerWidth = 1000;
      left = 200;
      img.rect = rectAt(left, 0, 600, 800);
    }
    for (let i = 0; i < 5; i++) step(env, 500);   // 停在新位置 2 秒以上
    const n = starts(env);
    img.remove();
    const P2 = 'https://upload.example.org/photo-2.jpg';
    const img2 = addImg(env, { url: P2, rect: rectAt(left, 0, 600, 800), nw: 600, nh: 800 });
    stack(env, [img2]);
    for (let i = 0; i < 20; i++) step(env, 500);
    assert.equal(starts(env), n + 1, `${label}：新的一頁自動翻`);
    assert.equal((await autoGo(env)).body.url, P2, label);
  }
});

test('跟讀 [32]：翻好的頁一路滑過去（每次取樣位置都不同）再停回原位 → 滑過的位置不算閱讀區：之後出現在那裡的大圖不翻', async () => {
  const env = pageEnv();
  env.win.innerWidth = 2000;
  const cv = await canvasFollow(env, { rect: rectAt(200, 0, 800, 800) });
  for (let x = 300; x <= 1100; x += 100) { cv.rect = rectAt(x, 0, 800, 800); step(env, 500); }
  cv.rect = rectAt(200, 0, 800, 800);
  for (let i = 0; i < 4; i++) step(env, 500);
  const ad = addCanvas(env, { rect: rectAt(1100, 0, 800, 800), content: 'ad' });
  stack(env, [ad, cv]);
  for (let i = 0; i < 8; i++) step(env, 500);
  assert.equal(starts(env), 1, '滑道上的大圖不翻');
  assert.ok(shown(ovOf(env)), '自己那一頁的譯圖留著');
});

test('跟讀 [33]：封面單張置中翻好 → 下一頁變跨頁（兩張新元素、各約一半在原閱讀區）→ 兩張都翻；只沾到閱讀區邊的大圖不翻', async () => {
  {
    const env = pageEnv();
    const cover = await canvasFollow(env, { rect: rectAt(301, 0, 598, 800) });
    cover.remove();
    const L = addCanvas(env, { rect: rectAt(0, 0, 598, 800), content: 'spread-L' });
    const R = addCanvas(env, { rect: rectAt(602, 0, 598, 800), content: 'spread-R' });
    stack(env, [L, R]);
    for (let i = 0; i < 20; i++) step(env, 500);
    assert.equal(starts(env), 3, '跨頁兩張都自動開始');
  }
  {
    const env = pageEnv();
    const cover = await canvasFollow(env, { rect: rectAt(301, 0, 598, 800) });
    cover.remove();
    const ad = addCanvas(env, { rect: rectAt(880, 0, 320, 800), content: 'ad' });   // 和原閱讀區只重疊 19 px
    stack(env, [ad]);
    for (let i = 0; i < 20; i++) step(env, 500);
    assert.equal(starts(env), 1, '只沾到邊的不翻');
  }
});

test('跟讀 [34]：站內換網址後閱讀器藏起來（canvas 還在文件裡：方框歸零、或搬到視窗外）→ 跟讀結束；新頁面中央的輪播圖換幾次都不翻（閱讀器還看得到的對照在 [10]）', async () => {
  for (const [label, hide] of [
    ['方框歸零', (cv) => { cv.rect = rectAt(0, 0, 0, 0); cv.visible = false; }],
    ['搬到視窗外', (cv) => { cv.rect = rectAt(-3000, 0, 800, 800); }],
  ]) {
    const env = pageEnv();
    const cv = await canvasFollow(env);
    hide(cv);
    const banner = addCanvas(env, { rect: rectAt(250, 200, 700, 400), content: 'banner-1' });
    stack(env, [banner]);
    env.loc.pathname = '/home';
    dispatch(env, env.win, 'popstate');
    assert.deepEqual(env.by('img-follow').slice(-1), [{ on: false, why: 'nav' }], label);
    for (const c of ['banner-2', 'banner-3', 'banner-4']) {
      banner.content = c;
      for (let i = 0; i < 4; i++) step(env, 500);
    }
    assert.equal(starts(env), 1, `${label}：輪播圖不翻`);
  }
});

tabTest('跟讀 [35]：分享分頁——自動開始的那一頁讀設定期間版面動了（擷取時不是整張看得到）→ 不提示、不記成處理過；回到整張看得到、穩定後再試一次', async () => {
  const env = tabEnv();
  const cv = await tabFollow(env);
  arrow(env);
  cv.content = 'p52-next';
  const n = starts(env);
  await pump(env, 70);
  assert.equal(starts(env), n + 1, '自動開始（讀設定中）');
  const subs0 = env.requests.filter((q) => q.path === SUBMIT).length;
  cv.rect = rectAt(-100, 0, 548, 800);   // 讀設定期間：左邊出了視窗
  for (const r of live(env, '/api/settings')) reply(r, 200, CONTENT_SETTINGS());
  await settle(env);
  await pump(env);
  assert.deepEqual(tips(env), [], '自動開始的：不提示');
  assert.equal(env.requests.filter((q) => q.path === SUBMIT).length, subs0, '沒有送出');
  cv.rect = rectAt(52, 0, 548, 800);
  await pump(env, 70);
  assert.equal(starts(env), n + 2, '回到整張看得到：穩定後再試一次');
  for (const r of live(env, '/api/settings')) reply(r, 200, CONTENT_SETTINGS());
  await settle(env);
  await pump(env);
  assert.equal(jpegOf(last(env, SUBMIT).body.imageBase64), 'JPEG:tab:p52-next:0.92');
});

// ---- 閱讀器還在不在（換網址時與之後兩輪、容器不見了）、閱讀區併入的條件（視窗改大小、祖先裁切）----
const navTo = (env, p) => { env.loc.pathname = p; dispatch(env, env.win, 'popstate'); };
const followEnded = (env) => env.by('img-follow').some((d) => d.on === false);
// 閱讀器：一個 div 裡有工具列和頁面（頁面放在裡面）
function readerBox(env, { rect = rectAt(0, 0, 1200, 800), parent = env.dom.body, css = {} } = {}) {
  const reader = env.dom.document.createElement('div');
  reader.rect = rect;
  reader.css = css;
  parent.appendChild(reader);
  const bar = env.dom.document.createElement('div');
  bar.rect = rectAt(rect.left, rect.top, 10, 10);
  reader.appendChild(bar);
  return reader;
}

test('跟讀 [36]：每翻一頁改一次網址的閱讀器——翻頁那一刻翻過的元素都在視窗外（瞬間換頁同時改網址、動畫結束時才改網址）→ 跟讀結束、新的一頁不自動翻（已知不處理 ⑬，往安全方向）', async () => {
  for (const [label, dur, navAt] of [['瞬間換頁同時改網址', 0, 0], ['動畫結束時才改網址', 600, 650]]) {
    const r = herosEnv();
    const env = r.env;
    await pageGo(env);
    await doneAll(env);
    const sent = [];
    const want = herosTurn(r, dur);
    if (navAt) await herosRun(r, navAt, sent);
    navTo(env, '/episode/1/p2');
    await herosRun(r, 5000, sent);
    assert.deepEqual(env.by('img-follow').slice(-1), [{ on: false, why: 'nav' }], `${label}：跟讀結束`);
    for (const p of want) assert.ok(!sent.includes(p), `${label}：${p} 沒送`);
  }
});

// checkVisibility() 不帶選項時算看得到（和真的瀏覽器一樣）；透明度 0 帶 checkOpacity、visibility:hidden 帶 checkVisibilityCSS 才算看不到
const fadeOut = (el) => { el.checkVisibility = (o) => !(o && o.checkOpacity); };
const cssHide = (el) => { el.checkVisibility = (o) => !(o && o.checkVisibilityCSS); };

test('跟讀 [37]：同一張 canvas 改網址那一格剛好淡出到透明度 0、一頁一個 <img> 舊的 display:none 留在文件裡 → 跟讀結束、新的一頁不自動翻（已知不處理 ⑬，往安全方向）', async () => {
  {
    const env = pageEnv();
    const reader = readerBox(env);
    const img = addImg(env, { rect: rectAt(300, 0, 600, 800), nw: 600, nh: 800, parent: reader });
    stack(env, [img]);
    await done(env, (await pageGo(env)).subs[0]);
    Object.assign(img, { visible: false, rect: rectAt(0, 0, 0, 0) });   // display:none
    const P2 = 'https://upload.example.org/photo-2.jpg';
    const img2 = addImg(env, { url: P2, rect: rectAt(300, 0, 600, 800), nw: 600, nh: 800, parent: reader });
    stack(env, [img2]);
    navTo(env, '/viewer/2');
    assert.deepEqual(env.by('img-follow').slice(-1), [{ on: false, why: 'nav' }], '<img> display:none：跟讀結束');
    for (let i = 0; i < 6; i++) step(env, 500);
    assert.equal(starts(env), 1, '<img> display:none：新的一頁不自動翻');
  }
  {
    const env = pageEnv();
    const reader = readerBox(env);
    const cv = addCanvas(env, { parent: reader });
    stack(env, [cv]);
    await done(env, (await pageGo(env)).subs[0]);
    fadeOut(cv);   // 淡出到 opacity 0 的那一格改網址
    cv.content = 'page-2';
    navTo(env, '/viewer/2');
    delete cv.checkVisibility;
    assert.deepEqual(env.by('img-follow').slice(-1), [{ on: false, why: 'nav' }], 'canvas 淡出：跟讀結束');
    for (let i = 0; i < 6; i++) step(env, 500);
    assert.equal(starts(env), 1, 'canvas 淡出：新的一頁不自動翻');
  }
});

test('跟讀 [38]：閱讀器靠祖先收合藏起來（祖先高度 0＋overflow:hidden，canvas 自己的方框還在）、或容器還在但頁面元素全被拿掉（網站換掉內容、只留外框）→ 換網址後跟讀結束，新頁面的橫幅不翻', async () => {
  for (const [label, hide] of [
    ['祖先收合', ({ fold }) => Object.assign(fold, { rect: rectAt(0, 0, 1200, 0), css: { overflowX: 'hidden', overflowY: 'hidden' } })],
    ['頁面元素全被拿掉', ({ cv }) => cv.remove()],
  ]) {
    const env = pageEnv();
    const fold = env.dom.document.createElement('div');
    fold.rect = rectAt(0, 0, 1200, 800);
    env.dom.body.appendChild(fold);
    const reader = readerBox(env, { parent: fold });
    const cv = addCanvas(env, { parent: reader });
    stack(env, [cv]);
    await done(env, (await pageGo(env)).subs[0]);
    hide({ fold, cv });
    const banner = addCanvas(env, { rect: rectAt(250, 200, 700, 400), content: 'banner-1', parent: label === '祖先收合' ? env.dom.body : reader });
    stack(env, [banner]);
    navTo(env, '/home');
    assert.deepEqual(env.by('img-follow').slice(-1), [{ on: false, why: 'nav' }], label);
    for (const c of ['banner-2', 'banner-3']) {
      banner.content = c;
      for (let i = 0; i < 4; i++) step(env, 500);
    }
    assert.equal(starts(env), 1, `${label}：橫幅不翻`);
  }
});

// 網站外框：#app 有 header＋main，main 只有那張圖（容器往上找到的是整個 #app）；翻好之後 hide(cv) 把舊頁面藏起來、換網址、
// 新頁面的橫幅落在閱讀區 → 跟讀要結束、橫幅換幾張都不翻
async function shellCase(hide) {
  const env = pageEnv();
  const app = env.dom.document.createElement('div');
  app.rect = rectAt(0, 0, 1200, 800);
  env.dom.body.appendChild(app);
  const header = env.dom.document.createElement('div');
  header.rect = rectAt(0, 0, 1200, 50);
  app.appendChild(header);
  const main = env.dom.document.createElement('div');
  main.rect = rectAt(0, 50, 1200, 750);
  app.appendChild(main);
  const cv = addCanvas(env, { parent: main });
  stack(env, [cv]);
  await done(env, (await pageGo(env)).subs[0]);
  hide(cv);
  const banner = addCanvas(env, { rect: rectAt(250, 100, 700, 500), content: 'banner-1', parent: app });
  stack(env, [banner]);
  navTo(env, '/home');
  const ended = env.by('img-follow').slice(-1);
  for (const c of ['banner-2', 'banner-3']) {
    banner.content = c;
    for (let i = 0; i < 4; i++) step(env, 500);
  }
  return { ended, starts: starts(env) };
}

test('跟讀 [42]：網站外框（容器是整個 #app）、換網址後舊圖 display:none 留在文件裡、新頁面的橫幅落在閱讀區 → 跟讀結束、橫幅不翻', async () => {
  const r = await shellCase((cv) => Object.assign(cv, { visible: false, rect: rectAt(0, 0, 0, 0) }));
  assert.deepEqual(r.ended, [{ on: false, why: 'nav' }]);
  assert.equal(r.starts, 1, '橫幅不翻');
});

test('跟讀 [43]：網站外框、舊頁面用 display:none 以外的方法藏著留在文件裡（透明度 0、visibility:hidden、搬到視窗外）→ 換網址後跟讀結束、橫幅不翻', async () => {
  for (const [label, hide] of [
    ['透明度 0', (cv) => fadeOut(cv)],
    ['visibility:hidden', (cv) => cssHide(cv)],
    ['搬到視窗外', (cv) => { cv.rect = rectAt(-3000, 0, 800, 800); }],
  ]) {
    const r = await shellCase(hide);
    assert.deepEqual(r.ended, [{ on: false, why: 'nav' }], label);
    assert.equal(r.starts, 1, `${label}：橫幅不翻`);
  }
});

// 不改網址的閱讀器：翻一頁＝move(k) 把頁面元素（和容器）搬到第 k 頁的位置；之後等穩定、回完自動開始的交件
async function noNavPages(env, move, turns) {
  for (let k = 1; k <= turns; k++) {
    move(k);
    for (let i = 0; i < 6; i++) step(env, 500);
    for (let j = 0; j < 4; j++) {
      const s = await autoGo(env);
      if (!s) break;
      await done(env, s);
      step(env, 500);
    }
  }
}

test('跟讀 [44]：不改網址的閱讀器結構——軌道和視窗同寬、整條平移（軌道自己的方框翻過去就在畫面外）、高度 0 的容器（子元素全是絕對定位）、每個跨頁有自己的外包層 → 每一輪的「閱讀器不見了」檢查不誤判，每頁都翻', async () => {
  {
    const env = pageEnv();
    const reader = readerBox(env, { css: { overflowX: 'hidden', overflowY: 'hidden' } });
    const track = env.dom.document.createElement('div');
    reader.appendChild(track);
    const cvs = [0, 1, 2, 3].map((i) => addCanvas(env, { rect: rectAt(300 + 1200 * i, 0, 600, 800), content: herosPage(i), parent: track }));
    const move = (k) => {
      track.rect = rectAt(-1200 * k, 0, 1200, 800);
      cvs.forEach((c, i) => { c.rect = rectAt(300 + 1200 * (i - k), 0, 600, 800); });
    };
    move(0);
    stack(env, cvs);
    await done(env, (await pageGo(env)).subs[0]);
    await noNavPages(env, move, 3);
    assert.equal(followEnded(env), false, '軌道平移：跟讀還在');
    assert.equal(starts(env), 4, '軌道平移：每頁都翻');
  }
  {
    const env = pageEnv();
    const reader = readerBox(env, { rect: rectAt(0, 0, 1200, 0) });
    const cvs = [0, 1, 2, 3].map((i) => addCanvas(env, { rect: rectAt(i ? 1500 : 300, 0, 600, 800), content: herosPage(i), parent: reader }));
    const move = (k) => { cvs.forEach((c, i) => { c.rect = rectAt(i === k ? 300 : (i < k ? -900 : 1500), 0, 600, 800); }); };
    stack(env, cvs);
    await done(env, (await pageGo(env)).subs[0]);
    await noNavPages(env, move, 3);
    assert.equal(followEnded(env), false, '高度 0 的容器：跟讀還在');
    assert.equal(starts(env), 4, '高度 0 的容器：每頁都翻');
  }
  {
    const env = pageEnv();
    const reader = readerBox(env);
    const spreads = [0, 1, 2].map((s) => {
      const wrap = env.dom.document.createElement('div');
      reader.appendChild(wrap);
      return { wrap, L: addCanvas(env, { content: herosPage(2 * s), parent: wrap }), R: addCanvas(env, { content: herosPage(2 * s + 1), parent: wrap }) };
    });
    const move = (k) => spreads.forEach((sp, s) => {
      const x = 1200 * (s - k);
      sp.wrap.rect = rectAt(x, 0, 1200, 800);
      sp.L.rect = rectAt(x, 0, 598, 800);
      sp.R.rect = rectAt(x + 602, 0, 598, 800);
    });
    move(0);
    stack(env, spreads.flatMap((sp) => [sp.L, sp.R]));
    await pageGo(env);
    await doneAll(env);
    await noNavPages(env, move, 2);
    assert.equal(followEnded(env), false, '跨頁外包層：跟讀還在');
    assert.equal(starts(env), 6, '跨頁外包層：每頁都翻');
  }
});

test('跟讀 [45]：在閱讀器按上一頁——popstate 當下閱讀器還完整，網站隨後才把它移除或淡出 → 兩輪取樣內結束跟讀；落在閱讀區的橫幅、和閱讀區重疊 48% 的大圖都不翻', async () => {
  for (const [label, inReader, after] of [
    ['容器隨後被移除', true, ({ reader }) => reader.remove()],
    ['容器隨後淡出', true, ({ reader, cv }) => { fadeOut(reader); fadeOut(cv); }],
    ['沒有容器、頁面隨後被移除', false, ({ cv }) => cv.remove()],
  ]) {
    const env = pageEnv();
    env.win.innerWidth = 2000;
    const reader = readerBox(env, { rect: rectAt(0, 0, 2000, 800) });
    const cv = addCanvas(env, { rect: rectAt(200, 0, 800, 800), parent: inReader ? reader : env.dom.body });
    stack(env, [cv]);
    await done(env, (await pageGo(env)).subs[0]);
    navTo(env, '/back');
    assert.equal(followEnded(env), false, `${label}：popstate 當下閱讀器還在`);
    after({ reader, cv });
    const banner = addCanvas(env, { rect: rectAt(250, 200, 700, 400), content: 'banner-1' });
    const big = addCanvas(env, { rect: rectAt(616, 0, 800, 800), content: 'big-1' });   // 384/800：48% 落在閱讀區、蓋住閱讀區 48%
    stack(env, [banner, big]);
    step(env, 500);
    step(env, 500);
    assert.equal(followEnded(env), true, `${label}：兩輪內結束`);
    for (let i = 0; i < 8; i++) step(env, 500);
    assert.equal(starts(env), 1, `${label}：橫幅、大圖都不翻`);
  }
});

test('跟讀 [46]：不改網址，閱讀器容器被移除或藏起來（display:none）→ 結束跟讀（gone）；容器只是整個平移出畫面、或高度變 0 → 不結束', async () => {
  for (const [label, act, end] of [
    ['容器被移除', ({ reader }) => reader.remove(), true],
    ['容器 display:none', ({ reader }) => { reader.visible = false; }, true],
    ['容器平移出畫面', ({ reader, cv }) => { reader.rect = rectAt(-3000, 0, 1200, 800); cv.rect = rectAt(-2800, 0, 800, 800); }, false],
    ['容器高度 0', ({ reader }) => { reader.rect = rectAt(0, 0, 1200, 0); }, false],
  ]) {
    const env = pageEnv();
    const reader = readerBox(env);
    const cv = addCanvas(env, { parent: reader });
    stack(env, [cv]);
    await done(env, (await pageGo(env)).subs[0]);
    act({ reader, cv });
    for (let i = 0; i < 4; i++) step(env, 500);
    assert.deepEqual(env.by('img-follow').filter((d) => d.on === false), end ? [{ on: false, why: 'gone' }] : [], label);
  }
});

test('跟讀 [47]：閱讀器容器是 display:contents（沒有自己的方框，瀏覽器的 checkVisibility 對它回 false）、裡面的頁看得到 → 跟讀不結束、換頁照翻；它往上第一個有方框的祖先被藏起來、或容器被移除 → 結束（gone）', async () => {
  const build = () => {
    const env = pageEnv();
    const outer = env.dom.document.createElement('div');
    outer.rect = rectAt(0, 0, 1200, 800);
    env.dom.body.appendChild(outer);
    const reader = env.dom.document.createElement('div');
    reader.css = { display: 'contents' };
    reader.visible = false;   // 真的瀏覽器：沒有方框的元素 checkVisibility() 一律 false
    reader.rect = rectAt(0, 0, 0, 0);
    outer.appendChild(reader);
    const L = addCanvas(env, { rect: rectAt(0, 0, 598, 800), content: herosPage(0), parent: reader });
    const R = addCanvas(env, { rect: rectAt(602, 0, 598, 800), content: herosPage(1), parent: reader });
    stack(env, [L, R]);
    return { env, outer, reader, L, R };
  };
  {
    const { env, L, R } = build();
    await pageGo(env);
    await doneAll(env);
    for (let i = 0; i < 4; i++) step(env, 500);
    assert.deepEqual(env.by('img-follow').filter((d) => d.on === false), [], 'display:contents 的容器：跟讀不結束');
    L.content = herosPage(2);
    R.content = herosPage(3);
    await noNavPages(env, () => {}, 1);
    assert.equal(starts(env), 4, '換頁照翻');
  }
  for (const [label, act] of [['有方框的祖先被藏起來', ({ outer }) => { outer.visible = false; }], ['容器被移除', ({ reader }) => reader.remove()]]) {
    const b = build();
    await pageGo(b.env);
    await doneAll(b.env);
    act(b);
    for (let i = 0; i < 3; i++) step(b.env, 500);
    assert.deepEqual(b.env.by('img-follow').filter((d) => d.on === false), [{ on: false, why: 'gone' }], label);
  }
});

tabTest('跟讀 [48]：開始時的頁讀得到，之後換上讀不到的 canvas（被跨來源圖污染）、沒有分享中的串流 → 連續兩輪後結束跟讀、懸浮球旁提示一次「請按 Alt+P」（不自動請分享）；之後按一次 Alt+P 就請瀏覽器分享', async () => {
  const env = tabEnv();
  const reader = readerBox(env);
  const cv = addCanvas(env, { rect: rectAt(200, 0, 800, 800), parent: reader });
  stack(env, [cv]);
  await done(env, (await pageGo(env)).subs[0]);
  assert.equal(env.media.calls.length, 0, '讀得到的頁不請分享');
  bubbleOf(env).textContent = '';
  cv.remove();
  const cv2 = addCanvas(env, { rect: rectAt(200, 0, 800, 800), content: 'locked-2', tainted: true, parent: reader });
  stack(env, [cv2]);
  for (let i = 0; i < 3; i++) step(env, 500);
  assert.deepEqual(env.by('img-follow').slice(-1), [{ on: false, why: 'unreadable' }], '兩輪後結束');
  assert.equal(bubbleOf(env).textContent, M.imgTabUseKey, '提示請按 Alt+P');
  assert.equal(env.media.calls.length, 0, '不自動請分享');
  for (let i = 0; i < 6; i++) step(env, 500);
  assert.equal(env.by('img-follow').filter((d) => d.on === false).length, 1, '只結束、提示一次');
  pageKey(env);
  assert.equal(env.media.calls.length, 1, '按一次 Alt+P 就請瀏覽器分享');
});

tabTest('跟讀 [49]：跨頁一頁有譯圖、另一頁換成讀不到的 canvas（沒有串流）→ 結束並提示請按 Alt+P → 按一次就請瀏覽器分享（有譯圖的那頁留著、不重送，照常進跟讀）；讀不到的那張之後被移除、或變成讀得到 → 這一下照一般規則還原', async () => {
  const setup = async () => {
    const env = tabEnv();
    const reader = readerBox(env);
    const L = addCanvas(env, { rect: rectAt(0, 0, 598, 800), content: herosPage(0), parent: reader });
    const R = addCanvas(env, { rect: rectAt(602, 0, 598, 800), content: herosPage(1), parent: reader });
    stack(env, [L, R]);
    await pageGo(env);
    await doneAll(env);
    R.remove();
    const R2 = addCanvas(env, { rect: rectAt(602, 0, 598, 800), content: 'locked-2', tainted: true, parent: reader });
    stack(env, [L, R2]);
    for (let i = 0; i < 3; i++) step(env, 500);
    return { env, L, R2 };
  };
  {
    const { env } = await setup();
    assert.deepEqual(env.by('img-follow').slice(-1), [{ on: false, why: 'unreadable' }]);
    assert.equal(bubbleOf(env).textContent, M.imgTabUseKey);
    const n = submits(env);
    pageKey(env);
    assert.equal(env.media.calls.length, 1, '按一次 Alt+P 就請瀏覽器分享');
    assert.ok(shown(ovOf(env)), '有譯圖的那頁留著');
    assert.equal(submits(env), n, '不重送');
    assert.deepEqual(env.by('img-follow').slice(-1), [{ on: true }], '照常進跟讀');
  }
  for (const [label, act] of [['讀不到的那張被移除', ({ env, L, R2 }) => { R2.remove(); stack(env, [L]); }], ['讀不到的那張變成讀得到', ({ R2 }) => { R2.tainted = false; }]]) {
    const s = await setup();
    act(s);
    pageKey(s.env);
    assert.equal(s.env.media.calls.length, 0, `${label}：不請分享`);
    assert.equal(s.env.by('img-page').slice(-1)[0].action, 'restore', `${label}：照一般規則還原`);
  }
});

test('跟讀 [39]：跨頁兩張、一張翻好一張沒有字，視窗高度變了（頁面跟著縮）→ 閱讀區兩個位置都留著：下一頁換成新元素兩張都翻', async () => {
  const env = pageEnv();
  const L = addCanvas(env, { rect: rectAt(0, 0, 598, 800), content: 'L1' });
  const R = addCanvas(env, { rect: rectAt(602, 0, 598, 800), content: 'R1' });
  stack(env, [L, R]);
  pageKey(env);
  for (const q of live(env, '/api/settings')) reply(q, 200, CONTENT_SETTINGS());
  await settle(env, 8);
  await done(env, last(env, SUBMIT));
  await done(env, last(env, SUBMIT), { ...RESULT, blocks: [] });
  assert.equal(env.requests.filter((q) => q.path === SUBMIT).length, 2);
  env.win.innerHeight = 760;
  L.rect = rectAt(30, 0, 570, 760);
  R.rect = rectAt(600, 0, 570, 760);
  for (let i = 0; i < 4; i++) step(env, 500);
  L.remove();
  R.remove();
  const L2 = addCanvas(env, { rect: rectAt(30, 0, 570, 760), content: 'L2' });
  const R2 = addCanvas(env, { rect: rectAt(600, 0, 570, 760), content: 'R2' });
  stack(env, [L2, R2]);
  for (let i = 0; i < 20; i++) step(env, 500);
  assert.equal(starts(env), 4, '新的一頁兩張都自動開始');
});

tabTest('跟讀 [40]：分享分頁——允許後瀏覽器的分享列讓視窗高度 900→850、跨頁其中一張沒有字 → 下一頁換成新元素兩張都送', async () => {
  const env = tabEnv();
  env.win.innerHeight = 900;
  const { wrap, cvs } = giga(env, { lefts: [52, 600] });
  hideBall(env);
  pageKey(env);
  await env.grant();
  env.win.innerHeight = 850;   // 分享列出現
  for (const q of live(env, '/api/settings')) reply(q, 200, CONTENT_SETTINGS());
  await settle(env);
  await pump(env);
  const answers = [RESULT, { ...RESULT, blocks: [] }];
  for (let i = 0; i < 2; i++) {
    const s = last(env, SUBMIT);
    assert.ok(s, `第 ${i + 1} 張送出`);
    reply(s, 200, { status: 'done', result: answers[i] }, 'X-Cache: MISS');
    await settle(env);
    await pump(env);
  }
  await pump(env, 120);
  env.clock.runTimers(5000);   // 沒有字的提示收起
  await settle(env);
  await pump(env, 20);
  for (const c of cvs) c.remove();
  for (const left of [52, 600]) addCanvas(env, { rect: rectAt(left, 0, 548, 800), w: 822, h: 1200, content: `n${left}`, tainted: true, css: { pointerEvents: 'none' }, parent: wrap });
  const sent = [];
  for (let i = 0; i < 12; i++) {
    await pump(env, 20);
    for (const q of live(env, '/api/settings')) reply(q, 200, CONTENT_SETTINGS());
    await settle(env);
    for (const s of live(env, SUBMIT)) { sent.push(sentOf(s)); reply(s, 200, { status: 'done', result: RESULT }, 'X-Cache: MISS'); }
    await settle(env);
  }
  assert.deepEqual(sent.slice().sort(), ['tab:n52', 'tab:n600']);
});

test('跟讀 [41]：翻好的頁滑到 overflow:hidden 的閱讀器外面（仍在視窗內）停著 → 那個位置不算閱讀區：容器外側邊欄的大圖不送', async () => {
  const env = pageEnv();
  env.win.innerWidth = 2000;
  const reader = readerBox(env, { rect: rectAt(200, 0, 800, 800), css: { overflowX: 'hidden', overflowY: 'hidden' } });
  const cv = addCanvas(env, { rect: rectAt(200, 0, 800, 800), parent: reader });
  stack(env, [cv]);
  await done(env, (await pageGo(env)).subs[0]);
  cv.rect = rectAt(1100, 0, 800, 800);   // 滑出閱讀器（被裁掉、看不到），停著
  for (let i = 0; i < 6; i++) step(env, 500);
  const side = addCanvas(env, { rect: rectAt(1100, 0, 800, 800), content: 'side-ad' });
  stack(env, [side]);
  for (let i = 0; i < 8; i++) step(env, 500);
  assert.equal(starts(env), 1, '側邊欄大圖不送');
});

test('跟讀 [27]：同一次換頁兩張差一輪才穩定（左頁晚 600 ms 才畫好）→ 兩張都翻（開始跟讀那一次兩張一起啟動）', async () => {
  const fails = [];
  for (const phase of [0, 100, 200, 300, 400]) {
    const bad = await herosCase(0, phase, { turns: 2, late: 600 });
    if (bad.length) fails.push(`相位${phase}：${bad.join('；')}`);
  }
  assert.deepEqual(fails, []);
});

// ---- 跨頁的另一半（plans/yakuru-page-follow.md「跨頁的另一半」）----
// comic-walker 的形狀（實測：視窗 2550×1261）：整話的 canvas 一次建好，每一格一個 li：li > _root > _pageN > _pageCanvasWrapper >
// _frame（canvas＋一個兄弟），左右兩頁在同一個 li 的不同 _page 分支。單頁＝一張 781×1121 的 canvas 在 x=487、y=30（閱讀器左半，右半空白）；
// 跨頁＝左右各一張緊鄰（x=487／1268），內部 836×1200。翻頁＝每一格整個平移一個視窗寬（舊的那格還在文件裡、看得到，只是在視窗外）
const CW = { w: 781, h: 1121, top: 30, L: 487, R: 1268 };
function cwReader(slides, { vw = 2550, vh = 1261 } = {}) {
  const env = pageEnv();
  env.win.innerWidth = vw;
  env.win.innerHeight = vh;
  const div = (parent) => { const n = env.dom.document.createElement('div'); parent.appendChild(n); return n; };
  const reader = div(env.dom.body);
  reader.rect = rectAt(0, 0, vw, vh);
  reader.css = { overflowX: 'hidden', overflowY: 'hidden' };
  const track = div(reader);
  let n = 0;
  const pages = slides.map((xs) => {
    const root = div(div(track));   // li > _root
    return xs.map((x) => {
      const frame = div(div(div(root)));   // _pageN > _pageCanvasWrapper > _frame
      const cv = addCanvas(env, { w: 836, h: 1200, content: herosPage(n++), parent: frame });
      div(frame);   // _frame 的第二個子元素
      return { cv, x };
    });
  });
  const r = { env, pages, extra: [], moves: [], t0: 0, dur: 0, late: null };
  r.go = (k) => {
    pages.forEach((sl, s) => sl.forEach((p) => { p.cv.rect = rectAt(p.x + vw * (s - k), CW.top, CW.w, CW.h); }));
    stack(env, [...pages.flat().map((p) => p.cv), ...r.extra]);
  };
  r.go(0);
  return r;
}
// 推進 ms（每 50 ms 一格）：回所有設定與交件（一律翻好；lag＝交件送出後過這麼久才回），記下送出的內容（canvas＝畫面內容、<img>＝網址）
async function cwRun(r, ms, lag = 0) {
  const env = r.env;
  const sent = [];
  const at = new Map();
  for (let t = 0; t < ms; t += 50) {
    step(env, 50);
    for (let k = 0; k < 6; k++) {
      const rs = live(env, '/api/settings');
      for (const s of live(env, SUBMIT)) {
        if (at.has(s)) continue;
        at.set(s, env.t);
        sent.push(s.body.imageBase64 ? sentOf(s) : s.body.url);
      }
      const ss = live(env, SUBMIT).filter((s) => env.t - at.get(s) >= lag);
      if (!rs.length && !ss.length) break;
      for (const q of rs) reply(q, 200, CONTENT_SETTINGS());
      for (const s of ss) reply(s, 200, { status: 'done', result: RESULT }, 'X-Cache: MISS');
      await settle(env, 8);
    }
  }
  return sent.sort();
}
async function cwStart(r) {
  await pageGo(r.env);
  await doneAll(r.env);
  assert.equal(submits(r.env), 1, '按 Alt+P 時只有單頁那一張');
}
const cwWant = (r, s) => r.pages[s].map((p) => p.cv.content).sort();

test('跟讀 [50]：comic-walker 的形狀——在單頁（閱讀器左半）按 Alt+P → 翻到跨頁（左頁在原位、右頁緊鄰、和閱讀區重疊 0）→ 兩頁都自動翻；再翻下一個跨頁也是兩頁都翻；跟讀不結束', async () => {
  const r = cwReader([[CW.L], [CW.L, CW.R], [CW.L, CW.R]]);
  await cwStart(r);
  for (const k of [1, 2]) {
    r.go(k);
    assert.deepEqual(await cwRun(r, 5000), cwWant(r, k), `第 ${k} 格（跨頁）：兩頁都送、各一次`);
  }
  assert.equal(followEnded(r.env), false, '閱讀器還在：跟讀不結束');
  r.go(2);
  assert.deepEqual(await cwRun(r, 3000), [], '停著不重送');
});

test('跟讀 [51]：跨頁的另一半——對稱情況：單頁在閱讀器右半開始，翻到跨頁（右頁在原位、新的一半在左邊緊鄰）→ 兩頁都自動翻', async () => {
  const r = cwReader([[CW.R], [CW.L, CW.R], [CW.L, CW.R]]);
  await cwStart(r);
  for (const k of [1, 2]) {
    r.go(k);
    assert.deepEqual(await cwRun(r, 5000), cwWant(r, k), `第 ${k} 格（跨頁）：兩頁都送`);
  }
});

test('跟讀 [52]：跨頁的另一半——反例都不翻：同大小但隔著明顯空隙、緊鄰但寬或高不同（側欄廣告）、上緣沒對齊、緊鄰同大小但不是同一種元素、上下相疊（直向）、旁邊那張不屬於閱讀區（只是畫面上別的圖）', async () => {
  const cv = (rect) => (env) => addCanvas(env, { rect, w: 836, h: 1200, content: 'side-ad' });
  const cases = [
    ['同大小、隔著 40 px 空隙', {}, [cv(rectAt(CW.R + 40, CW.top, CW.w, CW.h))]],
    ['緊鄰、寬度不同', {}, [cv(rectAt(CW.R, CW.top, 400, CW.h))]],
    ['緊鄰、高度不同', {}, [cv(rectAt(CW.R, CW.top, CW.w, 900))]],
    ['緊鄰、上緣差 40 px', {}, [cv(rectAt(CW.R, CW.top + 40, CW.w, CW.h))]],
    ['緊鄰同大小、但是 <img>', {}, [(env) => addImg(env, { rect: rectAt(CW.R, CW.top, CW.w, CW.h), nw: 836, nh: 1200 })]],
    ['上下相疊（直向）的同款 canvas', { vh: 2400 }, [cv(rectAt(CW.L, CW.top + CW.h, CW.w, CW.h))]],
    ['旁邊那張不屬於閱讀區', {}, [
      (env) => addCanvas(env, { rect: rectAt(1400, 100, 550, 800), content: 'other-1' }),
      (env) => addCanvas(env, { rect: rectAt(1950, 100, 550, 800), content: 'other-2' }),
    ]],
  ];
  for (const [label, opt, adds] of cases) {
    const r = cwReader([[CW.L], [CW.L]], opt);
    await cwStart(r);
    r.extra = adds.map((f) => f(r.env));
    r.go(1);
    assert.deepEqual(await cwRun(r, 6000), cwWant(r, 1), `${label}：只翻閱讀區那一頁`);
  }
});

test('跟讀 [53]：跨頁的另一半不連鎖——一列三張同款緊鄰並排（視窗夠寬、三張都整張看得到）：單頁開始 → 只補上緊鄰閱讀區的那一張，第三張不因為「和剛補上的那張並排」而翻（補上的那張馬上翻好、或翻 3 秒都一樣）；再翻一格（閱讀區已經是兩頁寬）第三張也不翻', async () => {
  const third = CW.R + CW.w;
  for (const lag of [0, 3000]) {
    const r = cwReader([[CW.L], [CW.L, CW.R, third], [CW.L, CW.R, third]], { vw: 3200 });
    await cwStart(r);
    for (const k of [1, 2]) {
      r.go(k);
      assert.deepEqual(await cwRun(r, 10000, lag), r.pages[k].slice(0, 2).map((p) => p.cv.content).sort(), `翻 ${lag} ms、第 ${k} 格：前兩張翻、第三張不翻`);
    }
  }
});

test('跟讀 [54]：跨頁的另一半有疑義就不收——單頁的閱讀區變成三張同款並排的中間那張（左右兩側都有緊鄰的同款）→ 只翻中間那張，左右都不翻', async () => {
  const r = cwReader([[CW.R], [CW.L, CW.R, CW.R + CW.w]], { vw: 3200 });
  await cwStart(r);
  r.go(1);
  assert.deepEqual(await cwRun(r, 8000), [r.pages[1][1].cv.content], '只翻中間那張');
});

// ===========================================================================
// 只拍閱讀器容器（plans/yakuru-tab-element-capture.md 包 1，測試 1–44）
// ===========================================================================

const limEnv = (o = {}) => tabEnv({ restrict: true, lazy: true, ...o });
const grabsOf = (env) => env.by('img-page').filter((d) => d.action === 'tab-grab');
const limDrops = (env) => env.by('img-page').filter((d) => d.action === 'tab-lim-drop');
const unlims = (env) => env.by('img-page').filter((d) => d.action === 'tab-unlim');
const isoOf = (el) => [el.style.props.isolation, el.style.prio.isolation];
const nullTo = (env) => env.lims.to.filter((x) => x === null).length;
const limCrops = (env) => env.crops.filter((c) => c.lim && c.a[2] > 2);
const pingColor = (env) => { const p = pingEl(env); return p ? p.style.props['background-color'] : null; };
// GigaViewer 跟讀開著、譯圖裝上（tabFollow 的同款）；回 { cvs, wrap, nav }
async function limFollow(env, o = {}) {
  const r = giga(env, { lefts: [52], ...o });
  hideBall(env);
  await tabGo(env);
  await tabDoneAll(env);
  frame(env);
  return r;
}
// 自動開始的那幾張：回設定、推進到擷取送出、全部回 done
async function autoDone(env, n = 40) {
  for (const r of live(env, '/api/settings')) reply(r, 200, CONTENT_SETTINGS());
  await settle(env);
  await pump(env, n);
  return tabDoneAll(env);
}
// 一段操作的軌跡（等同性比對）：請求路徑、診斷（拿掉時間與限制相關的行與欄位）、疊層、串流停了幾次
function traceOf(env) {
  const strip = (d) => { const o = { ...d }; for (const k of ['ms', 'lim', 'k', 'limMs', 'tag', 'limFails']) delete o[k]; return o; };
  return {
    req: env.requests.map((r) => r.path),
    diags: env.diags().filter((d) => !/^tab-(lim|unlim)/.test(d.data.action || '')).map((d) => [d.event, strip(d.data)]),
    ov: part(env, 'ov').map(shown),
    stops: (env.tracks || []).map((t) => t.stops),
  };
}

test('只拍閱讀器容器 [1]：沒開跟讀 → 擷取、交件、使用者動作全程 fromElement 0 次、沒有 isolation 寫入；請求、診斷、疊層和沒有 RestrictionTarget 時相同', async () => {
  const run = async (restrict) => {
    const env = tabEnv({ restrict, opts: { gmStore: paired({ settingsCache: NOFOLLOW_CACHE() }) } });
    const { wrap } = giga(env);
    await tabGo(env, { settings: NOFOLLOW() });
    await tabDoneAll(env);
    frame(env);
    arrow(env);
    await pump(env, 30);
    return { env, wrap };
  };
  const a = await run(true);
  const b = await run(false);
  assert.equal(a.env.lims.from.length, 0);
  assert.equal(a.env.lims.to.length, 0);
  assert.deepEqual(isoOf(a.wrap), [undefined, undefined]);
  assert.deepEqual(a.env.by('img-clear').map((d) => d.why), ['user', 'user'], '使用者動了照舊收掉');
  assert.deepEqual(JSON.parse(JSON.stringify(a.env.diags())), JSON.parse(JSON.stringify(b.env.diags())), '診斷逐行相同');
  assert.deepEqual(traceOf(a.env), traceOf(b.env));
});

test('只拍閱讀器容器 [2]：閒置有 RestrictionTarget、沒有任何擷取 → 沒有任何呼叫、沒有 isolation 寫入', async () => {
  const env = limEnv();
  const { wrap } = giga(env);
  await settle(env);
  await pump(env, 30);
  assert.equal(env.lims.from.length, 0);
  assert.deepEqual(isoOf(wrap), [undefined, undefined]);
  assert.equal(pingEl(env), null);
});

test('只拍閱讀器容器 [3]／[19]：跟讀中建立成功（兩張同時擷取只試一次）——第一次擷取照舊藏宿主＋標記，標記段後 lim ok、k 符合倍率、容器是最外層的 wrap；送出的圖和舊路同尺寸、拍的是限制後的那一格；下一次擷取不藏、不放標記、不藏懸浮球，送出去的沒有 +self／+mark', async () => {
  const env = limEnv({ scale: 2 });
  const { wrap, cvs } = giga(env);
  hideBall(env);
  ballOf(env).style.setProperty('display', 'block');   // 懸浮球看得到（舊路擷取會藏它）
  pageKey(env);
  await env.grant();
  for (const r of live(env, '/api/settings')) reply(r, 200, CONTENT_SETTINGS());
  await settle(env);
  let hid = 0;
  let mk = 0;
  let ball = 0;
  let span = 0;
  let after = false;
  await pump(env, 60, { before: () => {
    if (!after && grabsOf(env).length >= 1) after = true;
    if (after && grabsOf(env).length < 2) {   // 第二張的擷取期間
      span++;
      if (hideOn(env)) hid++;
      if (marksOf(env).length) mk++;
      if (ballOf(env).style.getPropertyValue('display') === 'none') ball++;
    }
  } });
  const g = grabsOf(env);
  assert.equal(g[0].lim, 'ok', JSON.stringify(g[0]));
  assert.equal(g[0].k, 2);
  assert.equal(g[0].tag, 'div');
  assert.equal(g[1].stage, 'lim', '第二張走限制後的軌道');
  assert.deepEqual(env.lims.from, [wrap], '容器是最外層的 wrap（不是 body、不是每頁）');
  assert.deepEqual(env.lims.to, [wrap]);
  assert.deepEqual(isoOf(wrap), ['isolate', 'important']);
  assert.ok(span >= 1, String(span));
  assert.deepEqual([hid, mk, ball], [0, 0, 0], '第二張擷取期間不藏、不放標記、不藏懸浮球');
  const bodies = await tabDoneAll(env);
  assert.deepEqual(bodies.map((b) => jpegOf(b.imageBase64)).sort(), ['JPEG:tab:p52:0.92', 'JPEG:tab:p600:0.92']);
  assert.deepEqual(env.dom.ctl.toBlobs.map((b) => `${b.w}x${b.h}`), ['1096x1600', '1096x1600'], '和舊路同尺寸（倍率 2）');
  assert.deepEqual(env.by('img-capture').map((d) => d.via), ['lim', 'lim']);
  assert.ok(limCrops(env).length >= 4, '擷取與裝上前再驗都從限制後的影格裁');
  assert.equal(env.crops.filter((c) => c.a[2] > 2 && !c.lim).length, 0);
  frame(env);
  assert.equal(part(env, 'ov').filter(shown).length, 2);
  assert.equal(host(env).style.getPropertyValue('z-index'), '2147483645');
  assert.deepEqual(marksOf(env), []);
  assert.ok(pingEl(env), 'ping 元素在宿主裡');
  assert.deepEqual([pingEl(env).style.props.left, pingEl(env).style.props.top, pingEl(env).style.props['z-index']], ['0px', '50%', '5']);
  assert.deepEqual(env.by('img-error'), []);
  void cvs;
});

test('只拍閱讀器容器 [4]：跟讀結束（不是 Alt+P：讀回的設定說關）→ restrictTo(null)、isolation 還原、ping 拿掉；顯示中的 tab 譯圖照「使用者動了」收掉；之後沒開跟讀的擷取 fromElement 0 次；再按 Alt+P 還原 → 串流停', async () => {
  const env = limEnv();
  const { wrap, cvs } = await limFollow(env, { lefts: [52, 600] });
  assert.equal(grabsOf(env)[0].lim, 'ok');
  arrow(env);   // 兩張藏起來
  cvs[1].content = 'p600-next';
  await pump(env, 200);   // 第二張換頁 → 收掉、自動開始（設定還沒回）；第一張沒換 → 3 秒後顯示回來
  assert.deepEqual(env.by('img-clear').map((d) => d.why), ['swapped']);
  assert.ok(shown(part(env, 'ov')[0]), '第一張顯示回來');
  const from = env.lims.from.length;
  for (const r of live(env, '/api/settings')) reply(r, 200, NOFOLLOW());
  await settle(env);
  assert.deepEqual(env.by('img-follow').slice(-1), [{ on: false, why: 'off' }]);
  assert.deepEqual(env.by('img-clear').map((d) => d.why), ['swapped', 'user'], '顯示中的那張收掉');
  assert.deepEqual(limDrops(env).map((d) => d.why), ['follow']);
  await pump(env, 40);
  assert.equal(nullTo(env), 1, '解除限制');
  assert.deepEqual(unlims(env).map((d) => d.ok), [true]);
  assert.deepEqual(isoOf(wrap), [undefined, undefined]);
  assert.equal(pingEl(env), null);
  assert.deepEqual(marksOf(env), []);
  assert.equal(host(env).style.getPropertyValue('z-index'), '2147483645');
  assert.equal(jpegOf(last(env, SUBMIT).body.imageBase64), 'JPEG:tab:p600-next:0.92', '第二張照舊路擷取');
  assert.equal(env.lims.from.length, from, '沒開跟讀：不再試');
  assert.equal(env.tracks[0].stops, 0);
  pageKey(env);
  assert.equal(env.tracks[0].stops, 1, '再按 Alt+P 還原：串流停');
});

test('只拍閱讀器容器 [6]：watchTab 的防線——建立中跟讀就結束了（另一張讀回的設定說關），建立完成時限制在、跟讀不在 → 下一次 watchTab 解除（restrictTo(null)、isolation 還原、理由 follow）', async () => {
  const env = limEnv();
  const { wrap } = giga(env);
  hideBall(env);
  pageKey(env);
  await env.grant();
  const reqs = live(env, '/api/settings');
  assert.equal(reqs.length, 2);
  reply(reqs[0], 200, CONTENT_SETTINGS());
  await settle(env);
  let ended = false;
  await pump(env, 80, { before: () => {
    if (!ended && env.lims.from.length === 1) { ended = true; reply(reqs[1], 200, NOFOLLOW()); }
  } });
  assert.ok(ended);
  assert.deepEqual(env.by('img-follow').slice(-1), [{ on: false, why: 'off' }]);
  assert.equal(grabsOf(env)[0].lim, 'ok', '建立照樣完成');
  assert.deepEqual(limDrops(env).map((d) => d.why), ['follow']);
  assert.equal(nullTo(env), 1);
  assert.deepEqual(isoOf(wrap), [undefined, undefined]);
  assert.equal(pingEl(env), null);
  assert.equal(env.tracks[0].stops, 0);
});

test('只拍閱讀器容器 [7]：不支援（沒有 RestrictionTarget、沒有 restrictTo、沒有 requestVideoFrameCallback）→ 不呼叫 fromElement；同一條串流之後不再試；照舊路擷取', async () => {
  for (const kind of ['no-rt', 'no-restrictTo', 'no-rvfc']) {
    const env = kind === 'no-rt' ? tabEnv({ lazy: true }) : limEnv();
    if (kind === 'no-rvfc') env.dom.ctl.noVfc = true;
    giga(env);
    hideBall(env);
    pageKey(env);
    await env.grant();
    if (kind === 'no-restrictTo') delete env.tracks[0].restrictTo;
    for (const r of live(env, '/api/settings')) reply(r, 200, CONTENT_SETTINGS());
    await settle(env);
    await pump(env, 80);
    const g = grabsOf(env);
    assert.equal(env.lims.from.length, 0, kind);
    assert.equal(g[0].lim, 'unsupported', kind);
    assert.equal(g[1].lim, undefined, `${kind}：第二張不再試`);
    assert.equal(g[0].limFails, 0, kind);
    assert.deepEqual((await tabDoneAll(env)).map((b) => jpegOf(b.imageBase64)).sort(), ['JPEG:tab:p52:0.92', 'JPEG:tab:p600:0.92'], kind);
  }
});

test('只拍閱讀器容器 [8]：沒有合格的容器（canvas 直接在 body 底下、容器沒有整個在視窗內）→ notarget：不呼叫 fromElement、不計次、照舊路；捲回來後下一次擷取建立成功', async () => {
  {
    const env = limEnv();
    const nav = env.dom.document.createElement('div');
    nav.rect = rectAt(0, 0, 1200, 800);
    env.dom.body.appendChild(nav);
    addCanvas(env, { rect: rectAt(52, 0, 548, 800), w: 822, h: 1200, content: 'p52', tainted: true, css: { pointerEvents: 'none' } });
    env.at = () => [nav, env.dom.body, env.dom.html];
    hideBall(env);
    await tabGo(env);
    assert.deepEqual(grabsOf(env).map((d) => [d.lim, d.limFails]), [['notarget', 0]]);
    assert.equal(env.lims.from.length, 0);
    assert.deepEqual((await tabDoneAll(env)).map((b) => jpegOf(b.imageBase64)), ['JPEG:tab:p52:0.92']);
  }
  {
    const env = limEnv();
    const { wrap } = giga(env);
    wrap.rect = rectAt(0, -50, 1200, 900);   // 頁面捲動中：容器上緣在視窗外
    hideBall(env);
    pageKey(env);
    await env.grant();
    for (const r of live(env, '/api/settings')) reply(r, 200, CONTENT_SETTINGS());
    await settle(env);
    await pump(env, 80, { before: () => { if (grabsOf(env).length >= 1) wrap.rect = rectAt(0, 0, 1200, 800); } });
    assert.deepEqual(grabsOf(env).map((d) => [d.lim, d.limFails]), [['notarget', 0], ['ok', 0]]);
    assert.deepEqual(env.lims.from, [wrap]);
  }
});

// 不貼齊視窗、和視窗同比例的容器（1000×667 在 1200×800 裡）
function insetReader(env) {
  const r = unhitReader(env, { lefts: [], tainted: true });
  r.wrap.rect = rectAt(100, 67, 1000, 667);
  r.cvs = [152, 600].map((left) => addCanvas(env, { rect: rectAt(left, 67, 448, 667), w: 672, h: 1000, content: `p${left}`, tainted: true, css: { pointerEvents: 'none' }, parent: r.wrap }));
  return r;
}

test('只拍閱讀器容器 [9]–[13]：建立失敗——被拒（Not implemented.）、一格都不出（silent，含同比例內縮的容器：留著的整頁舊格不可當成生效）、整頁影格（noeffect）、大小不合（ratio）、沒有 captureTime（nocapt）→ 解除、isolation 還原、這次照舊路成功；計次與不再試', async () => {
  const cases = [
    ['reject', (env) => { env.scr.limMode = 'reject'; }, 1, true],
    ['silent', (env) => { env.scr.silent = true; }, 1, true],
    ['silent', (env) => { env.scr.silent = true; }, 1, true, insetReader],
    ['noeffect', (env) => { env.scr.noEffect = true; }, 0, false],
    ['ratio', (env) => { env.scr.limSize = { w: 1000, h: 300 }; }, 1, true],
    ['nocapt', (env) => { env.scr.noCaptureTime = true; }, 0, false],
  ];
  for (const [why, set, fails, again, fixture] of cases) {
    const env = limEnv();
    set(env);
    const { wrap } = (fixture || giga)(env);
    hideBall(env);
    pageKey(env);
    await env.grant();
    for (const r of live(env, '/api/settings')) reply(r, 200, CONTENT_SETTINGS());
    await settle(env);
    await pump(env, 200);
    const g = grabsOf(env);
    assert.deepEqual([g[0].lim, g[0].limFails], [why, fails], why);
    assert.equal(g[0].ok, true, `${why}：這次照舊路成功`);
    assert.equal(nullTo(env), again ? 2 : 1, `${why}：每次失敗都解除`);
    assert.deepEqual(unlims(env).map((d) => d.ok), again ? [true, true] : [true], why);
    assert.deepEqual(isoOf(wrap), [undefined, undefined], why);
    assert.equal(pingEl(env), null, why);
    assert.equal(env.tracks[0].stops, 0, why);
    assert.equal(g[1].lim, again ? why : undefined, `${why}：第二張${again ? '再試' : '不再試'}`);
    const sent = (await tabDoneAll(env)).map((b) => jpegOf(b.imageBase64)).sort();
    assert.equal(sent.length, 2, why);
    assert.ok(sent.every((s) => /^JPEG:tab:p\d+:0\.92$/.test(s)), `${why}：${sent.join('|')}`);
    assert.equal(env.crops.filter((c) => c.lim).length, 0, `${why}：沒有用限制後的影格`);
    assert.deepEqual(marksOf(env), [], why);
    assert.equal(host(env).style.getPropertyValue('z-index'), '2147483645', why);
  }
});

test('只拍閱讀器容器 [14]：堆疊環境——容器已有 transform → 不寫 isolation；原本就有行內 isolation: auto !important → 還原後值與優先順序逐一相同；網站中途把值改掉 → 不覆寫回去', async () => {
  {
    const env = limEnv();
    const { wrap } = giga(env, { lefts: [52] });
    wrap.css = { ...wrap.css, transform: 'translateZ(0px)' };
    hideBall(env);
    await tabGo(env);
    assert.equal(grabsOf(env)[0].lim, 'ok');
    assert.deepEqual(isoOf(wrap), [undefined, undefined], '已經是堆疊環境：不寫');
    assert.deepEqual(env.by('img-capture').map((d) => d.via), ['lim'], '擷取用的是限制後的那一格');
    assert.equal(env.crops.filter((c) => c.a[2] > 2 && !c.lim).length, 0, '沒有從整頁影格裁');
  }
  {
    const env = limEnv();
    const { wrap } = giga(env, { lefts: [52] });
    wrap.style.setProperty('isolation', 'auto', 'important');
    hideBall(env);
    await tabGo(env);
    assert.equal(grabsOf(env)[0].lim, 'ok');
    assert.deepEqual(isoOf(wrap), ['isolate', 'important']);
    pageKey(env);   // 還原
    assert.deepEqual(isoOf(wrap), ['auto', 'important'], '值與優先順序逐一相同');
  }
  {
    const env = limEnv();
    const { wrap } = giga(env, { lefts: [52] });
    hideBall(env);
    await tabGo(env);
    assert.deepEqual(isoOf(wrap), ['isolate', 'important']);
    wrap.style.setProperty('isolation', 'auto');   // 網站改掉
    pageKey(env);
    assert.deepEqual(isoOf(wrap), ['auto', undefined], '網站改過的保留');
  }
});

test('只拍閱讀器容器 [15]：三個 await 不回（fromElement、restrictTo(rt)、restrictTo(null)）→ 佇列不卡；前兩個這次照舊路有結果、後續擷取照常；restrictTo(null) 不回或被拒 → 停掉串流（limit）、跟讀結束、提示 imgFollowOff', async () => {
  for (const mode of ['from', 'lim']) {
    const env = limEnv();
    if (mode === 'from') env.scr.fromMode = 'hang'; else env.scr.limMode = 'hang';
    giga(env);
    hideBall(env);
    pageKey(env);
    await env.grant();
    for (const r of live(env, '/api/settings')) reply(r, 200, CONTENT_SETTINGS());
    await settle(env);
    await pump(env, 200);
    const g = grabsOf(env);
    assert.deepEqual(g.slice(0, 2).map((d) => [d.ok, d.lim]), [[true, 'timeout'], [true, 'timeout']], mode);
    assert.equal(nullTo(env), mode === 'from' ? 0 : 2, `${mode}：呼叫過 restrictTo(rt) 才解除`);
    assert.equal(env.tracks[0].stops, 0);
    assert.equal((await tabDoneAll(env)).length, 2, mode);
  }
  for (const unlim of ['hang', 'reject']) {
    const env = limEnv();
    env.scr.limMode = 'reject';   // 建立失敗 → 解除
    env.scr.unlimMode = unlim;
    giga(env);
    hideBall(env);
    pageKey(env);
    await env.grant();
    for (const r of live(env, '/api/settings')) reply(r, 200, CONTENT_SETTINGS());
    await settle(env);
    await pump(env, 150);
    assert.deepEqual(env.by('img-page').filter((d) => d.action === 'tab-stop').map((d) => d.why), ['limit'], unlim);
    assert.equal(env.tracks[0].stops, 1, unlim);
    assert.deepEqual(env.by('img-follow').slice(-1), [{ on: false, why: 'stream' }], unlim);
    assert.equal(bubbleOf(env).textContent, M.imgFollowOff, unlim);
    assert.equal(live(env, SUBMIT).length, 0, unlim);
    assert.deepEqual(tips(env), [M.imgPageUnreadable, M.imgPageUnreadable], `${unlim}：兩張都有結果（佇列沒卡住）`);
    assert.deepEqual(marksOf(env), [], unlim);
    assert.equal(host(env).style.getPropertyValue('z-index'), '2147483645', unlim);
  }
});

test('只拍閱讀器容器 [16]：解除後等不到合格的整頁影格（restrictTo(null) 成功但一直照限制拍）→ 停掉串流（limit）；解除放的標記拿掉、宿主層級回原值、isolation 還原、跟讀結束、提示 imgFollowOff', async () => {
  const env = limEnv();
  const { wrap } = await limFollow(env);
  env.scr.unlimMode = 'noop';
  const h = host(env);
  wrap.appendChild(h);   // 圖片宿主被搬進容器 → host 退回
  await pump(env, 40);
  assert.deepEqual(limDrops(env).map((d) => d.why), ['host']);
  assert.ok(marksOf(env).length === 4, '解除時四角放標記');
  assert.equal(h.style.getPropertyValue('z-index'), '2147483647');
  await pump(env, 80);
  assert.deepEqual(unlims(env).map((d) => d.ok), [false]);
  assert.deepEqual(env.by('img-page').filter((d) => d.action === 'tab-stop').map((d) => d.why), ['limit']);
  assert.deepEqual(marksOf(env), []);
  assert.equal(h.style.getPropertyValue('z-index'), '2147483645');
  assert.deepEqual(isoOf(wrap), [undefined, undefined]);
  assert.equal(pingEl(env), null);
  assert.deepEqual(env.by('img-follow').slice(-1), [{ on: false, why: 'stream' }]);
  assert.equal(bubbleOf(env).textContent, M.imgFollowOff);
});

test('只拍閱讀器容器 [17]：限制段進行中（restrictTo 還沒回）按 Alt+P 還原、track 結束、進全螢幕 → 標記、懸浮球、宿主層級、isolation 都還原；緊接著開新串流，舊串流的收尾不停掉新串流', async () => {
  for (const how of ['restore', 'ended', 'fullscreen']) {
    const env = limEnv();
    env.scr.limMode = 'hang';
    const { wrap } = giga(env, { lefts: [52] });
    const h = () => host(env);
    pageKey(env);
    await env.grant();
    for (const r of live(env, '/api/settings')) reply(r, 200, CONTENT_SETTINGS());
    await settle(env);
    await pump(env, 60, { before: () => {
      if (env.lims.to.length !== 1 || env.scr.done) return;
      env.scr.done = true;
      assert.ok(marksOf(env).length === 4 && hideOn(env), `${how}：限制段中標記在、宿主藏著`);
      if (how === 'restore') pageKey(env);
      if (how === 'ended') env.endTrack();
      if (how === 'fullscreen') { env.dom.document.fullscreenElement = env.dom.body; dispatch(env, env.dom.document, 'fullscreenchange'); }
    } });
    assert.ok(env.scr.done, how);
    assert.deepEqual(marksOf(env), [], how);
    assert.equal(hideOn(env), false, how);
    assert.equal(ballOf(env).style.getPropertyValue('display'), 'block', how);
    assert.equal(h().style.getPropertyValue('z-index'), '2147483645', how);
    assert.deepEqual(isoOf(wrap), [undefined, undefined], how);
    // 新串流（舊的 restrictTo(rt) 還掛著，1 秒後才逾時）
    env.dom.document.fullscreenElement = null;
    env.scr.limMode = 'ok';
    for (let i = 0; i < 2 && env.media.calls.length < 2; i++) pageKey(env);
    assert.equal(env.media.calls.length, 2, how);
    await env.grant();
    for (const r of live(env, '/api/settings')) reply(r, 200, CONTENT_SETTINGS());
    await settle(env);
    await pump(env, 120);
    assert.equal(env.tracks[1].stops, 0, `${how}：新串流沒被停`);
    assert.equal(grabsOf(env).slice(-1)[0].lim, 'ok', how);
    assert.equal(jpegOf(last(env, SUBMIT).body.imageBase64), 'JPEG:tab:p52:0.92', how);
    assert.equal(h().style.getPropertyValue('z-index'), '2147483645', how);
  }
});

test('只拍閱讀器容器 [18]：解除進行中串流被停、緊接著開新串流 → 舊的解除結束時不停串流、不拿掉新串流的標記、不動新的宿主層級；新串流的擷取照常、結束後宿主層級回到最初的值', async () => {
  for (const unlim of ['hang', 'noop']) {
    const env = limEnv();
    const { wrap } = await limFollow(env);
    env.scr.unlimMode = unlim;
    env.scr.silent = true;   // 看門狗退回 → 解除
    for (let i = 0; i < 120 && !limDrops(env).length; i++) await pump(env, 1);
    env.scr.silent = false;
    await pump(env, 5);
    assert.deepEqual(limDrops(env).map((d) => d.why), ['silent'], unlim);
    assert.equal(marksOf(env).length, unlim === 'noop' ? 4 : 0, `${unlim}：解除還在等（noop：放了標記在等整頁影格；hang：還在等 restrictTo(null)）`);
    env.endTrack();   // 解除還沒結束
    env.scr.unlimMode = 'ok';
    for (let i = 0; i < 2 && env.media.calls.length < 2; i++) pageKey(env);
    assert.equal(env.media.calls.length, 2, unlim);
    await env.grant();
    for (const r of live(env, '/api/settings')) reply(r, 200, CONTENT_SETTINGS());
    await settle(env);
    let zs = 0;
    await pump(env, 120, { before: () => { if (marksOf(env).length && host(env).style.getPropertyValue('z-index') !== '2147483647') zs++; } });
    assert.equal(zs, 0, `${unlim}：新擷取放標記期間宿主層級一直是最高`);
    assert.deepEqual(env.by('img-page').filter((d) => d.action === 'tab-stop').map((d) => d.why), ['ended'], unlim);
    assert.equal(env.tracks[1].stops, 0, unlim);
    assert.equal(jpegOf(last(env, SUBMIT).body.imageBase64), 'JPEG:tab:p52:0.92', unlim);
    assert.deepEqual(marksOf(env), [], unlim);
    assert.equal(host(env).style.getPropertyValue('z-index'), '2147483645', unlim);
    void wrap;
  }
});

// 下一格動畫幀最先讀 innerWidth 的人丟一次例外（模組的逐格檢查包在 g() 裡 → 照既有規則停用）
function boom(env) {
  env.rafq.unshift(() => {
    const w = env.win;
    const v = w.innerWidth;
    let armed = true;
    Object.defineProperty(w, 'innerWidth', { configurable: true, get() { if (armed) { armed = false; throw new Error('boom'); } return v; } });
  });
}

test('只拍閱讀器容器 [20]：模組出錯（tabCleanup 路徑）——限制段中、或限制生效中 → 標記拿掉、宿主恢復、isolation 還原、ping 拿掉（模組已停用，不是被 g() 擋掉）', async () => {
  {
    const env = limEnv();
    env.scr.fromMode = 'hang';
    const { wrap, cvs } = giga(env, { lefts: [52] });
    pageKey(env);
    const h = host(env);
    await env.grant();
    for (const r of live(env, '/api/settings')) reply(r, 200, CONTENT_SETTINGS());
    await settle(env);
    await pump(env, 60, { before: () => {
      if (env.lims.from.length === 1 && !env.scr.done) {
        env.scr.done = true;
        assert.ok(marksOf(env).length === 4 && hideOn(env), '限制段中');
        boom(env);
      }
    } });
    assert.equal(env.by('img-error').length, 1);
    assert.deepEqual(isoOf(wrap), [undefined, undefined]);
    assert.ok(!h._shadow.children.some((k) => k.classList.contains('mk') || (k.tagName === 'STYLE' && HIDE_CSS.test(k.textContent))), '標記、藏東西的樣式都拿掉');
    assert.equal(h.style.getPropertyValue('z-index'), '2147483645');
    assert.equal(ballOf(env).style.getPropertyValue('display'), 'block');
    assert.equal(env.tracks[0].stops, 1);
  }
  {
    const env = limEnv();
    const { wrap, cvs } = await limFollow(env);
    const h = host(env);
    assert.ok(pingEl(env));
    boom(env);
    frame(env);
    void cvs;
    assert.equal(env.by('img-error').length, 1);
    assert.deepEqual(isoOf(wrap), [undefined, undefined]);
    assert.ok(!h._shadow.children.some((k) => k.classList.contains('pg') || k.classList.contains('mk')), 'ping、標記都拿掉');
    assert.equal(h.style.getPropertyValue('z-index'), '2147483645');
    assert.equal(env.tracks[0].stops, 1);
  }
});

test('只拍閱讀器容器 [21]：讀得到的 canvas、blob 圖、背景圖在有 RestrictionTarget 的環境下 → fromElement 0 次、沒有 isolation 寫入', async () => {
  const noIso = (env) => assert.ok(![...env.dom.html.descendants()].some((e) => e.style.props.isolation), '沒有任何 isolation 寫入');
  {
    const env = pageEnv({ restrict: true });
    const cv = await canvasFollow(env);
    assert.equal(jpegOf((await turn(env, cv, 'page-2')).body.imageBase64), 'JPEG:page-2:0.92');
    assert.equal(env.lims.from.length, 0);
    noIso(env);
  }
  for (const add of [addBlobImg, addBg]) {
    const env = pageEnv({ restrict: true });
    const el = add(env);
    stack(env, [el]);
    const { subs } = await pageGo(env);
    assert.equal(subs.length, 1);
    await done(env, subs[0]);
    for (let i = 0; i < 6; i++) step(env, 500);
    assert.equal(env.lims.from.length, 0);
    noIso(env);
  }
});

test('只拍閱讀器容器 [5]：限制生效中直接按 Alt+P 還原 → 不呼叫 restrictTo(null)；紀錄收掉、串流停；沒有殘留標記、宿主層級回原值、isolation 還原、ping 拿掉', async () => {
  const env = limEnv();
  const { wrap } = await limFollow(env);
  assert.equal(grabsOf(env)[0].lim, 'ok');
  pageKey(env);
  await pump(env, 30);
  assert.equal(nullTo(env), 0);
  assert.equal(ovOf(env), null);
  assert.equal(env.tracks[0].stops, 1);
  assert.deepEqual(marksOf(env), []);
  assert.equal(host(env).style.getPropertyValue('z-index'), '2147483645');
  assert.deepEqual(isoOf(wrap), [undefined, undefined]);
  assert.equal(pingEl(env), null);
});

// 小容器：600×400 在 (300, 200)，一張 260×380 的頁
function smallReader(env) {
  const r = unhitReader(env, { lefts: [], tainted: true });
  r.wrap.rect = rectAt(300, 200, 600, 400);
  r.cvs = [addCanvas(env, { rect: rectAt(320, 210, 260, 380), w: 390, h: 570, content: 'p320', tainted: true, css: { pointerEvents: 'none' }, parent: r.wrap })];
  return r;
}
// 可以捲動的閱讀器：容器貼齊視窗頂、頁在容器裡（往下捲 100 px 頁仍整張看得到）
function scrollReader(env) {
  const r = unhitReader(env, { lefts: [], tainted: true });
  r.cvs = [addCanvas(env, { rect: rectAt(52, 150, 548, 600), w: 822, h: 900, content: 'p52', tainted: true, css: { pointerEvents: 'none' }, parent: r.wrap })];
  return r;
}
// 推進並記下 ping 換色（換色發生在上一格動畫幀）；回換色時刻的清單
async function pumpPings(env, n, before) {
  const at = [];
  let last = pingColor(env);
  await pump(env, n, { before: (i) => {
    const c = pingColor(env);
    if (c && last && c !== last) at.push({ t: env.t - 17, c });
    last = c;
    if (before) before(i);
  } });
  return at;
}

test('只拍閱讀器容器 [23]：容器不在 (0,0)、倍率 2 → 建立那一格、裝上前再驗（tabGrabLim）與跟讀取樣（tabPeek）的裁切區相同', async () => {
  const env = limEnv({ scale: 2 });
  insetReader(env);
  hideBall(env);
  await tabGo(env);
  await tabDoneAll(env);
  frame(env);
  arrow(env);
  await pump(env, 60);
  const want = '104,0,896,1334,0,0,896,1334';   // (152 − 100) × 2、高 667 × 2；輸出縮回 k0＝2（不縮）
  const mine = limCrops(env).filter((c) => c.label === 'p152');
  assert.ok(mine.length >= 3, String(mine.length));
  assert.ok(mine.every((c) => c.a.join(',') === want), mine.map((c) => c.a.join(',')).join('|'));
  assert.ok(env.by('img-page').some((d) => d.action === 'tab-recheck' && d.same === true));
});

test('只拍閱讀器容器 [24]：輸出尺寸——整頁被大小上限截住（k0 1.5）、限制後沒被截（k 2）→ 縮回 k0，和舊路同尺寸；之後限制後的影格也被截住（k 比 k0 小）→ 不放大', async () => {
  const sizes = async (restrict, cap) => {
    const env = restrict ? limEnv({ scale: 2 }) : tabEnv({ scale: 2, lazy: true });
    env.scr.cap = cap;
    smallReader(env);
    hideBall(env);
    await tabGo(env);
    return env;
  };
  const a = await sizes(true, { w: 1800, h: 1200 });
  const b = await sizes(false, { w: 1800, h: 1200 });
  assert.equal(grabsOf(a)[0].lim, 'ok');
  assert.equal(grabsOf(a)[0].k, 2);
  assert.deepEqual(b.dom.ctl.toBlobs.map((x) => `${x.w}x${x.h}`), ['390x570'], '舊路：k0＝1.5');
  assert.deepEqual(a.dom.ctl.toBlobs.map((x) => `${x.w}x${x.h}`), ['390x570'], '限制路縮回 k0：和舊路同尺寸');
  // k0＝2 建立，之後限制後的影格被截住（1200×800 → 1000×667，k≈1.667）→ 裝上前再驗照裁切區的大小，不放大回 2
  const c = await sizes(true, null);
  assert.deepEqual(c.dom.ctl.toBlobs.map((x) => `${x.w}x${x.h}`), ['520x760']);
  c.scr.cap = { w: 1000, h: 1000 };
  const n = c.crops.length;
  await tabDoneAll(c);
  const re = c.crops.slice(n).filter((x) => x.lim && x.a[2] > 2);
  assert.ok(re.length >= 1);
  assert.deepEqual(re[0].a.slice(2, 4), re[0].a.slice(6, 8), '輸出＝裁切區（不放大）');
  assert.ok(re[0].a[6] < 520 && re[0].a[6] > 400, re[0].a.join(','));
});

test('只拍閱讀器容器 [25]：ping——一直沒回應時每滿 TAB_PING_MS 才換下一色、三色輪替；ping 在宿主裡、視窗左緣垂直置中、層級 5；解除時沿用擷取中的標記、只靠 ping 製造的重畫也拿得到整頁影格', async () => {
  const env = limEnv();
  await limFollow(env);
  env.scr.missPing = 1000;   // 換色都拍不到
  const at = await pumpPings(env, 50);
  assert.ok(at.length >= 4, String(at.length));
  for (let i = 1; i < at.length; i++) {
    assert.ok(at[i].t - at[i - 1].t >= us.TAB_PING_MS, `第 ${i} 次：隔 ${at[i].t - at[i - 1].t} ms`);
    assert.notEqual(at[i].c, at[i - 1].c);
  }
  assert.equal(new Set(at.map((x) => x.c)).size, 3, '三色輪替');
  const p = pingEl(env);
  assert.equal(p.parentNode, host(env)._shadow);
  assert.deepEqual(['position', 'left', 'top', 'width', 'height', 'z-index', 'pointer-events'].map((k) => p.style.props[k]), ['fixed', '0px', '50%', '1px', '1px', '5', 'none']);
  // 解除沿用擷取中的標記：限制狀態改變本身不出格，拿到整頁影格只能靠 ping
  const e2 = limEnv();
  e2.scr.limMode = 'reject';
  giga(e2, { lefts: [52] });
  hideBall(e2);
  await tabGo(e2);
  assert.equal(grabsOf(e2)[0].lim, 'reject');
  assert.deepEqual(unlims(e2).map((d) => d.ok), [true]);
});

async function limFollowWith(env, fixture) {
  const r = fixture(env);
  hideBall(env);
  await tabGo(env);
  await tabDoneAll(env);
  frame(env);
  return r;
}

test('只拍閱讀器容器 [26]：ping 沒回應就重發——捲動停下後這一輪的第一個 ping 沒出格 → TAB_PING_MS 後換色重發、拿到取樣時刻（用的那一格晚於這一輪的第一個 ping）；有回應但大小還是捲到一半的 → 照 TAB_PING_MS 重發、大小對上才取樣；都沒有 silent', async () => {
  for (const kind of ['miss', 'old']) {
    const env = limEnv();
    await limFollowWith(env, scrollReader);
    assert.equal(grabsOf(env)[0].lim, 'ok', kind);
    arrow(env);   // 藏起來：每一輪都看一眼這張
    await pump(env, 10);
    await env.scrollBy(100, 5);
    if (kind === 'miss') env.scr.missPing = 1; else env.scr.oldSize = 1;
    const n = env.crops.length;
    const at = await pumpPings(env, 60);
    const crops = env.crops.slice(n).filter((c) => c.lim && c.a[2] > 2);
    assert.ok(crops.length >= 1, kind);
    const first = crops[0];
    const round = at.filter((x) => x.t <= first.t && x.t > first.t - 400);
    assert.ok(round.length >= 2, `${kind}：重發過（${round.map((x) => x.t).join(',')}，取樣 ${first.t}）`);
    assert.ok(round[1].t - round[0].t >= us.TAB_PING_MS, kind);
    assert.ok(first.cap > round[0].t, `${kind}：取樣用的那一格晚於這一輪的第一個 ping`);
    assert.equal(first.label, 'p52', kind);
    assert.equal(first.a[3], 600, `${kind}：照捲動後的大小裁`);
    assert.deepEqual(limDrops(env), [], kind);
  }
});

test('只拍閱讀器容器 [27]：ping 的層級——頁貼到視窗左緣、譯圖疊層蓋住視窗左緣中點 → 限制生效 20 秒內每一輪照樣出格、沒有 silent', async () => {
  const env = limEnv();
  await limFollowWith(env, (e) => unhitReader(e, { lefts: [0], w: 600, h: 800, tainted: true }));
  assert.equal(grabsOf(env)[0].lim, 'ok');
  const ov = ovOf(env);
  assert.ok(shown(ov));
  assert.deepEqual(cssBox(ov), ['0px', '0px', '600px', '800px'], '疊層蓋住左緣中點');
  const at = await pumpPings(env, 1180);
  assert.deepEqual(limDrops(env), []);
  assert.ok(at.length >= 35, String(at.length));
});

test('只拍閱讀器容器 [28]：同一格多個呼叫端——限制取樣開新一輪與擷取（tabGrabLim）開始等影格落在各種相位（含同一格動畫幀）→ 都沒有 silent、擷取都成功', async () => {
  for (let d = 0; d <= 31; d++) {
    const env = limEnv();
    const { cvs } = await limFollow(env);
    arrow(env);
    cvs[0].content = 'p52-next';
    await pump(env, 70);
    assert.deepEqual(env.by('img-clear').map((x) => x.why), ['swapped'], `d=${d}`);
    await pump(env, d);
    for (const r of live(env, '/api/settings')) reply(r, 200, CONTENT_SETTINGS());
    await settle(env);
    await pump(env, 40);
    assert.equal(jpegOf(last(env, SUBMIT).body.imageBase64), 'JPEG:tab:p52-next:0.92', `d=${d}`);
    assert.equal(grabsOf(env).slice(-1)[0].stage, 'lim', `d=${d}`);
    assert.deepEqual(limDrops(env), [], `d=${d}`);
  }
});

test('只拍閱讀器容器 [29]：新鮮度——新的一輪開始的那一格網站換了頁，下一格是 ping 之前拍、之後才送到的舊頁（captureTime 早於 ping）→ 那一格不拿來取樣，取樣用的是後一格（新頁）', async () => {
  const env = limEnv();
  const { cvs } = await limFollow(env);
  arrow(env);
  let sampleT = null;
  let changedAt = null;
  let seen = env.crops.length;
  await pump(env, 120, { before: () => {
    if (changedAt === null && env.crops.slice(seen).some((c) => c.lim)) sampleT = env.t - 17;
    seen = env.crops.length;
    if (changedAt === null && sampleT !== null) {
      env.rafq.unshift(() => {   // 這一格動畫幀裡、新的一輪開始之前
        if (changedAt !== null || env.t - sampleT < us.PAGE_SIG_MS) return;
        changedAt = env.crops.length;
        cvs[0].content = 'p52-next';
        env.scr.stale = true;
      });
    }
  } });
  assert.ok(changedAt !== null);
  const after = env.crops.slice(changedAt).filter((c) => c.lim && c.a[2] > 2);
  assert.ok(after.length >= 1);
  assert.deepEqual(after.filter((c) => c.label === 'p52').map((c) => c.cap), [], '舊頁那一格不拿來取樣');
  assert.equal(after[0].label, 'p52-next');
  assert.deepEqual(env.by('img-clear').map((x) => x.why), ['swapped']);
});

test('只拍閱讀器容器 [30]：裁切前確認 <video> 上的就是記下的那一格——<video> 換成另一格（比例不對）、它的通知晚一格才到 → 那幾格不裁切、等下一格；擷取與取樣的裁切區、內容和沒有這種情況時相同', async () => {
  const run = async (race) => {
    const env = limEnv();
    giga(env);
    hideBall(env);
    pageKey(env);
    await env.grant();
    for (const r of live(env, '/api/settings')) reply(r, 200, CONTENT_SETTINGS());
    await settle(env);
    await pump(env, 60, { before: () => { if (race && grabsOf(env).length === 1 && !env.scr.armed) { env.scr.armed = 1; env.scr.race = 1; } } });
    await tabDoneAll(env);
    frame(env);
    arrow(env);
    await pumpPings(env, 60, () => { if (race && env.scr.armed === 1) { env.scr.armed = 2; env.scr.race = 3; } });
    return env;
  };
  const a = await run(true);
  const b = await run(false);
  assert.ok(a.scr.races >= 2, String(a.scr.races));
  assert.deepEqual(a.crops.filter((c) => c.race), [], '換成別格的那幾格動畫幀沒有裁切');
  const key = (env) => [...new Set(limCrops(env).map((c) => `${c.a.join(',')}:${c.label}`))].sort();
  assert.deepEqual(key(a), key(b));
  assert.deepEqual(a.requests.filter((r) => r.path === SUBMIT).map((r) => jpegOf(r.body.imageBase64)), b.requests.filter((r) => r.path === SUBMIT).map((r) => jpegOf(r.body.imageBase64)));
});

test('只拍閱讀器容器 [31]：看門狗——限制生效、疊層顯示中，限制後的軌道不再出格（silent）而網站換了頁 → 約 1.5 秒內退回 silent、疊層藏起來，之後舊路取樣發現換頁 → swapped → 自動翻新頁', async () => {
  const env = limEnv();
  const { cvs } = await limFollow(env);
  const ov = ovOf(env);
  assert.ok(shown(ov));
  env.scr.silent = true;
  cvs[0].content = 'p52-next';
  const t0 = env.t;
  let dropT = null;
  let hidAtDrop = null;
  await pump(env, 100, { before: () => { if (dropT === null && limDrops(env).length) { dropT = env.t; hidAtDrop = !shown(ov); } } });
  assert.deepEqual(limDrops(env).map((d) => [d.why, d.limFails]), [['silent', 1]]);
  assert.ok(dropT - t0 <= 1600, String(dropT - t0));
  assert.equal(hidAtDrop, true, '退回當下疊層藏起來');
  const n = starts(env);
  await pump(env, 120);
  assert.deepEqual(env.by('img-clear').map((d) => d.why), ['swapped']);
  assert.equal(starts(env), n + 1, '自動翻新頁');
  const bodies = await autoDone(env, 150);   // 這次擷取會再試建立一次（還是 silent → 1 秒後解除、照舊路）
  assert.deepEqual(bodies.map((b) => jpegOf(b.imageBase64)), ['JPEG:tab:p52-next:0.92']);
  assert.ok(grabsOf(env).some((d) => d.lim === 'silent' && d.limFails === 2), '新頁那次擷取再試了一次建立');
});

const wiggle = (env) => (i) => env.shift(i % 2 ? -1 : 1);   // 每格動畫幀都動 1 px（來回，不會跑走）

test('只拍閱讀器容器 [32]：中途退回（limCheck）——容器被移除（含捲動進行中）→ gone；網站拿掉 isolation → 補寫並記一行、那一段不開新的一輪，連續超過 3 次 → iso；圖片宿主被搬進容器 → host；track 結束 → 照既有規則結束跟讀', async () => {
  for (const moving of [false, true]) {
    const env = limEnv();
    const { wrap } = await limFollow(env);
    const w = wiggle(env);
    await pump(env, 5, { before: moving ? w : undefined });
    wrap.remove();
    await pump(env, 40, { before: moving ? w : undefined });
    assert.deepEqual(limDrops(env).map((d) => d.why), ['gone'], `捲動中：${moving}`);
  }
  {
    const env = limEnv();
    const { wrap } = await limFollow(env);
    let firstIso = null;
    let dropAt = null;
    const at = await pumpPings(env, 150, () => {
      if (wrap.style.props.isolation) wrap.style.removeProperty('isolation');   // 網站一直洗掉
      if (firstIso === null && env.by('img-page').some((d) => d.action === 'tab-lim-iso')) firstIso = env.t;
      if (dropAt === null && limDrops(env).length) dropAt = env.t;
    });
    assert.deepEqual(env.by('img-page').filter((d) => d.action === 'tab-lim-iso').map((d) => d.n), [1, 2, 3]);
    assert.deepEqual(limDrops(env).map((d) => [d.why, d.limFails]), [['iso', 1]]);
    assert.deepEqual(at.filter((x) => x.t > firstIso && x.t < dropAt - 17), [], '補寫之後那幾段沒有開新的一輪（沒有 ping）');
  }
  {
    const env = limEnv();
    const { wrap } = await limFollow(env);
    wrap.appendChild(host(env));
    await pump(env, 40);
    assert.deepEqual(limDrops(env).map((d) => d.why), ['host']);
  }
  {
    const env = limEnv();
    const { wrap } = await limFollow(env);
    env.endTrack();
    assert.deepEqual(env.by('img-follow').slice(-1), [{ on: false, why: 'stream' }]);
    assert.deepEqual(isoOf(wrap), [undefined, undefined]);
    assert.equal(pingEl(env), null);
    assert.equal(nullTo(env), 0, '串流停了不用解除');
  }
});

test('只拍閱讀器容器 [32]／[37]：看得到夠多的頁不在容器裡 → outside（ban 容器），同一張照舊路擷取成功；只露出一點點（< TAB_PART_MIN）的不算', async () => {
  {
    const env = limEnv();
    const { wrap, cvs } = await limFollow(env, { lefts: [52, 600] });
    const other = env.dom.document.createElement('div');
    other.rect = rectAt(600, 0, 600, 800);
    env.dom.body.appendChild(other);
    arrow(env);
    other.appendChild(cvs[1]);   // 第二張被搬到別的容器、換了頁
    cvs[1].content = 'p600-next';
    await pump(env, 120);
    assert.deepEqual(limDrops(env).map((d) => d.why), ['outside']);
    // 第一張藏著、舊路取樣時替身把畫面上任何一個自己的狀態框都當成整格（+self），會被當成換頁再翻一次（替身的簡化，不檢查）
    const bodies = await autoDone(env, 80);
    assert.equal(jpegOf(bodies[0].imageBase64), 'JPEG:tab:p600-next:0.92', '照舊路擷取成功');
    assert.equal(env.crops.filter((c) => c.label === 'p600-next' && c.lim).length, 0, '新頁不是從限制後的影格裁的');
    assert.equal(env.tracks[0].stops, 0);
    assert.equal(tabActs(env).includes('tab-wrong'), false);
    assert.equal(env.lims.from.filter((x) => x === wrap).length, 1, 'ban 了：不再選這個容器');
  }
  for (const [vis, out] of [[0.5, true], [0.3, false]]) {
    const env = limEnv();
    const { cvs } = await limFollow(env, { lefts: [52, 600] });
    const other = env.dom.document.createElement('div');
    other.rect = rectAt(-548, 0, 1200, 800);
    env.dom.body.appendChild(other);
    other.appendChild(cvs[1]);
    cvs[1].rect = rectAt(-548 * (1 - vis), 0, 548, 800);   // 只露出左緣這一截
    await pump(env, 40);
    assert.deepEqual(limDrops(env).map((d) => d.why), out ? ['outside'] : [], `露出 ${vis}`);
  }
});

test('只拍閱讀器容器 [33]：擷取（tabGrabLim）等影格時取樣端退回 gone → 沒有 tab-wrong、串流沒停、同一次擷取等解除後改走舊路成功', async () => {
  const env = limEnv();
  const { wrap, cvs } = await limFollow(env);
  arrow(env);
  cvs[0].content = 'p52-next';
  await pump(env, 70);
  assert.deepEqual(env.by('img-clear').map((x) => x.why), ['swapped']);
  for (const r of live(env, '/api/settings')) reply(r, 200, CONTENT_SETTINGS());
  env.scr.missPing = 1000;   // 擷取等不到影格
  wrap.visible = false;      // 容器被藏起來（頁還看得到）
  await settle(env);
  await pump(env, 80);
  assert.deepEqual(limDrops(env).map((d) => d.why), ['gone']);
  assert.ok(grabsOf(env).some((d) => d.stage === 'lim' && d.ok === false), '限制路的那次擷取被收掉');
  assert.equal(jpegOf(last(env, SUBMIT).body.imageBase64), 'JPEG:tab:p52-next:0.92', '同一次擷取改走舊路成功');
  assert.equal(tabActs(env).includes('tab-wrong'), false);
  assert.equal(env.tracks[0].stops, 0);
});

test('只拍閱讀器容器 [34]：裝上前再驗期間版面一直在動（±1 px 抖動，整張都看得到）、總共等超過 FOLLOW_HOLD_MS → 當成換了收掉，不提示 imgTabPartly；停下後這一頁再翻一次並裝上；不退回、不計次、限制還在', async () => {
  const env = limEnv();
  giga(env, { lefts: [52] });
  hideBall(env);
  await tabGo(env);
  assert.equal(grabsOf(env)[0].lim, 'ok');
  reply(last(env, SUBMIT), 200, { status: 'done', result: RESULT }, 'X-Cache: MISS');
  await settle(env);
  let partly = false;
  await pump(env, 220, { before: (i) => { wiggle(env)(i); if (tips(env).includes(M.imgTabPartly)) partly = true; } });
  assert.ok(grabsOf(env).some((d) => d.stage === 'lim' && d.issue === 'imgTabPartly'), '再驗等不到靜止的一格');
  assert.equal(partly, false, '不提示 imgTabPartly（整張都看得到）');
  assert.deepEqual(env.by('img-clear').map((d) => d.why), ['swapped'], '當成換了收掉');
  const n = submits(env);
  await pump(env, 80);   // 停下來：跟讀照常取樣、緊鄰兩輪穩定後再翻
  const bodies = await autoDone(env, 80);
  assert.equal(submits(env), n + 1, '這一頁再翻一次');
  assert.deepEqual(bodies.map((b) => jpegOf(b.imageBase64)), ['JPEG:tab:p52:0.92']);
  assert.ok(shown(ovOf(env)), '裝上');
  assert.deepEqual(limDrops(env), []);
  assert.equal(nullTo(env), 0, '限制還在');
});

test('只拍閱讀器容器（審查 2）：送出之後容器整個捲出畫面、版面靜止，結果回來時裝上前再驗 → 當場判成換了（不等 1 秒、不退回 silent、不計次、不閃四角標記）', async () => {
  const env = limEnv();
  giga(env, { lefts: [52] });
  hideBall(env);
  await tabGo(env);
  assert.equal(grabsOf(env)[0].lim, 'ok');
  env.shift(900);   // 容器與頁一起整個捲出畫面
  await pump(env, 40);
  assert.deepEqual(limDrops(env), [], '容器不在畫面裡：暫停，不退回');
  reply(last(env, SUBMIT), 200, { status: 'done', result: RESULT }, 'X-Cache: MISS');
  await settle(env);
  let mk = 0;
  await pump(env, 100, { before: () => { if (marksOf(env).length) mk++; } });
  assert.deepEqual(env.by('img-clear').map((d) => d.why), ['swapped']);
  assert.deepEqual(limDrops(env), [], '不退回');
  assert.equal(mk, 0, '沒有放四角標記');
  assert.equal(nullTo(env), 0, '限制還在');
});

test('只拍閱讀器容器（審查 3）：<video> 有 requestVideoFrameCallback 卻從不通知 → 不呼叫 restrictTo（理由 novfc、不計次）、不停分享；兩張照舊路擷取成功，之後的擷取也一樣', async () => {
  const env = limEnv();
  env.scr.mute = true;
  const { cvs } = giga(env);
  hideBall(env);
  pageKey(env);
  await env.grant();
  for (const r of live(env, '/api/settings')) reply(r, 200, CONTENT_SETTINGS());
  await settle(env);
  await pump(env, 200);
  assert.equal(env.lims.to.length, 0, '不呼叫 restrictTo');
  assert.equal(tabActs(env).includes('tab-stop'), false, '不停分享');
  assert.deepEqual(grabsOf(env).map((d) => [d.ok, d.lim, d.limFails]), [[true, 'novfc', 0], [true, 'novfc', 0]]);
  assert.deepEqual((await tabDoneAll(env)).map((b) => jpegOf(b.imageBase64)).sort(), ['JPEG:tab:p52:0.92', 'JPEG:tab:p600:0.92']);
  const bodies = await turnBoth(env, cvs, 1);
  assert.deepEqual(bodies.map((b) => jpegOf(b.imageBase64)).sort(), ['JPEG:tab:p52-n1:0.92', 'JPEG:tab:p600-n1:0.92']);
  assert.equal(env.lims.to.length, 0);
  assert.equal(env.tracks[0].stops, 0);
});

// 分頁切到背景、視窗最小化、鎖定螢幕再回來：先停 hold 格不出影格（等待停在進行中），再讓下一格動畫幀的時間戳一次跳 ms；
// 回來的那一格動畫幀還沒有新的影格
async function stallNow(env, ms = 5000, hold = 2) {
  await pump(env, hold, { frames: false });
  env.t += ms;
  await pump(env, 1, { frames: false });
}

test('只拍閱讀器容器（審查 4a）：取樣一輪進行中動畫幀停了 5 秒再回來 → 不退回、不計次、不停分享；之後每一輪照常', async () => {
  const env = limEnv();
  await limFollow(env);
  await pump(env, 20);
  const c0 = pingColor(env);
  for (let i = 0; i < 60 && pingColor(env) === c0; i++) await pump(env, 1, { frames: false });   // 一輪開始、ping 了，影格還沒來
  assert.notEqual(pingColor(env), c0);
  await stallNow(env, 5000, 1);
  const at = await pumpPings(env, 120);
  assert.deepEqual(limDrops(env), []);
  assert.equal(nullTo(env), 0);
  assert.equal(env.tracks[0].stops, 0);
  assert.ok(at.length >= 3, String(at.length));
});

test('只拍閱讀器容器（審查 4b）：建立限制、等第一格合格影格時動畫幀停了 5 秒再回來 → 照樣建立成功、不計次、不停分享', async () => {
  const env = limEnv();
  giga(env, { lefts: [52] });
  hideBall(env);
  pageKey(env);
  await env.grant();
  for (const r of live(env, '/api/settings')) reply(r, 200, CONTENT_SETTINGS());
  await settle(env);
  for (let i = 0; i < 200 && env.lims.to.length === 0; i++) await pump(env, 1);
  assert.equal(env.lims.to.length, 1);
  await stallNow(env);
  await pump(env, 80);
  assert.deepEqual(grabsOf(env).map((d) => [d.ok, d.lim, d.limFails]), [[true, 'ok', 0]]);
  assert.equal(nullTo(env), 0);
  assert.equal(env.tracks[0].stops, 0);
});

test('只拍閱讀器容器（審查 4c）：裝上前再驗（tabGrabLim）等影格時動畫幀停了 5 秒再回來 → 照樣驗過、裝上；不退回、不收掉、不停分享', async () => {
  const env = limEnv();
  giga(env, { lefts: [52] });
  hideBall(env);
  await tabGo(env);
  assert.equal(grabsOf(env)[0].lim, 'ok');
  reply(last(env, SUBMIT), 200, { status: 'done', result: RESULT }, 'X-Cache: MISS');
  await settle(env);
  await stallNow(env);
  await pump(env, 80);
  assert.deepEqual(env.by('img-page').filter((d) => d.action === 'tab-recheck').map((d) => d.same), [true]);
  assert.ok(shown(ovOf(env)));
  assert.deepEqual(env.by('img-clear'), []);
  assert.deepEqual(limDrops(env), []);
  assert.equal(env.tracks[0].stops, 0);
});

test('只拍閱讀器容器（審查 4d）：解除限制（limOff）等整頁影格時動畫幀停了 5 秒再回來 → 照樣解除成功、不停分享', async () => {
  const env = limEnv();
  const { wrap } = await limFollow(env);
  wrap.appendChild(host(env));   // 圖片宿主被搬進容器 → 退回 host → 解除
  for (let i = 0; i < 60 && !limDrops(env).length; i++) await pump(env, 1);
  assert.deepEqual(limDrops(env).map((d) => d.why), ['host']);
  await stallNow(env);
  await pump(env, 80);
  assert.deepEqual(unlims(env).map((d) => d.ok), [true]);
  assert.equal(tabActs(env).includes('tab-stop'), false);
  assert.equal(env.tracks[0].stops, 0);
  assert.deepEqual(marksOf(env), []);
});

test('只拍閱讀器容器 [35]：跟讀中版面一直在動——期間每 PAGE_SIG_MS 仍跑一次不取鍵的跟讀取樣（中途進全螢幕 → 跟讀結束）；最近一輪完成後超過 TAB_MOVE_MAX → moving 退回、計次，之後照舊路、分享不停', async () => {
  {
    const env = limEnv();
    await limFollow(env);
    await pump(env, 60, { before: wiggle(env) });
    env.dom.document.fullscreenElement = env.dom.body;   // 沒有 fullscreenchange 事件：只有跟讀取樣看得到
    await pump(env, 40, { before: wiggle(env) });
    assert.deepEqual(env.by('img-follow').slice(-1), [{ on: false, why: 'off' }]);
    assert.deepEqual(limDrops(env).map((d) => d.why), ['follow']);
  }
  {
    const env = limEnv();
    await limFollow(env);
    await untilRound(env);
    const t0 = env.t - 17;   // 最近一輪完成的時刻
    let dropT = null;
    await pump(env, 600, { before: (i) => { wiggle(env)(i); if (dropT === null && limDrops(env).length) dropT = env.t; } });
    assert.deepEqual(limDrops(env).map((d) => [d.why, d.limFails]), [['moving', 1]]);
    assert.ok(dropT - t0 >= us.TAB_MOVE_MAX && dropT - t0 <= us.TAB_MOVE_MAX + 100, String(dropT - t0));
    assert.deepEqual(unlims(env).map((d) => d.ok), [true]);
    assert.equal(env.tracks[0].stops, 0);
  }
});

test('只拍閱讀器容器 [36]：限制中視窗改大（隱藏分享列；或寬高都改大、被串流大小上限截住）後退回 → 解除時四角標記讀得到、串流沒停、沒有 tab-stop；之後舊路擷取照常、標記拿掉', async () => {
  for (const big of [false, true]) {
    const env = limEnv({ scale: 2 });
    const { cvs } = await limFollow(env);
    if (big) { env.win.innerWidth = 1600; env.win.innerHeight = 1000; env.scr.cap = { w: 2000, h: 1300 }; } else env.win.innerHeight = 850;
    env.scr.silent = true;   // 看門狗退回
    await pump(env, 120);
    assert.deepEqual(limDrops(env).map((d) => d.why), ['silent'], String(big));
    assert.deepEqual(unlims(env).map((d) => d.ok), [true], String(big));
    assert.equal(tabActs(env).includes('tab-stop'), false, String(big));
    env.scr.silent = false;
    arrow(env);
    cvs[0].content = 'p52-next';
    await pump(env, 100);
    const bodies = await autoDone(env, 150);
    assert.deepEqual(bodies.map((b) => jpegOf(b.imageBase64)), ['JPEG:tab:p52-next:0.92'], String(big));
    assert.deepEqual(marksOf(env), [], String(big));
    assert.equal(env.tracks[0].stops, 0, String(big));
  }
});

// 每頁一個外包層、翻頁時整條軌道平移的閱讀器（軌道與外層都比視窗寬）；go(dx)＝整條平移
function trackReader(env) {
  const mk = (rect, parent) => { const d = env.dom.document.createElement('div'); d.rect = rect; parent.appendChild(d); return d; };
  const nav = mk(rectAt(0, 0, 1200, 800), env.dom.body);
  const reader = mk(rectAt(-1200, 0, 3600, 800), env.dom.body);
  reader.css = { pointerEvents: 'none' };
  const track = mk(rectAt(-1200, 0, 3600, 800), reader);
  const pages = [0, 1, 2].map((i) => {
    const w = mk(rectAt((i - 1) * 1200, 0, 1200, 800), track);
    const cv = addCanvas(env, { rect: rectAt((i - 1) * 1200 + 52, 0, 548, 800), w: 822, h: 1200, content: `pg${i}`, tainted: true, css: { pointerEvents: 'none' }, parent: w });
    return { w, cv };
  });
  env.at = () => [nav, env.dom.body, env.dom.html];
  const go = (dx) => { for (const e of [reader, track, ...pages.flatMap((p) => [p.w, p.cv])]) e.rect = rectAt(e.rect.left + dx, 0, e.rect.width, 800); };
  return { nav, reader, track, pages, go };
}

test('只拍閱讀器容器 [37]／[38]：容器選到每頁的外包層、翻頁讓它整個移出畫面（V 空）→ outside（不是暫停停住）、ban；照舊路翻出新頁，下一次擷取選到沒被 ban 的外包層、建立成功；翻回被 ban 的那頁 → 它不再被選（notarget）', async () => {
  const env = limEnv();
  const r = trackReader(env);
  hideBall(env);
  await tabGo(env);
  await tabDoneAll(env);
  frame(env);
  assert.deepEqual(env.lims.from, [r.pages[1].w], '外層都比視窗寬：選到這一頁的外包層');
  r.go(-1200);   // 翻到下一頁（瞬間換頁）
  await pump(env, 120);
  assert.deepEqual(limDrops(env).map((d) => d.why), ['outside']);
  const b1 = await autoDone(env, 80);
  assert.deepEqual(b1.map((b) => jpegOf(b.imageBase64)), ['JPEG:tab:pg2:0.92'], '新頁照常翻');
  assert.deepEqual(env.lims.from, [r.pages[1].w, r.pages[2].w], '下一次擷取選到沒被 ban 的外包層');
  assert.equal(grabsOf(env).filter((d) => d.lim === 'ok').length, 2);
  r.pages[1].cv.content = 'pg1-next';
  r.go(1200);   // 翻回去（那一頁也換了內容）
  await pump(env, 150);
  await autoDone(env, 120);
  assert.deepEqual(limDrops(env).map((d) => d.why), ['outside', 'outside']);
  assert.equal(env.lims.from.filter((x) => x === r.pages[1].w).length, 1, '被 ban 的不再選');
  assert.ok(grabsOf(env).some((d) => d.lim === 'notarget'));
  assert.equal(jpegOf(last(env, SUBMIT) ? last(env, SUBMIT).body.imageBase64 : env.requests.filter((x) => x.path === SUBMIT).slice(-1)[0].body.imageBase64), 'JPEG:tab:pg1-next:0.92');
});

test('只拍閱讀器容器（補）：跟讀要看的頁（跨頁的另一半：不在閱讀區、靠並排規則進來）不在容器裡 → 這一輪做完就退回 outside、照舊路翻（不會一直拿不到鍵而永遠不翻）', async () => {
  const env = limEnv();
  const r = trackReader(env);
  hideBall(env);
  await tabGo(env);
  await tabDoneAll(env);
  frame(env);
  assert.deepEqual(env.lims.from, [r.pages[1].w]);
  // 另一半緊鄰第一頁的右邊、同大小、上緣對齊，但掛在下一頁的外包層底下
  addCanvas(env, { rect: rectAt(600, 0, 548, 800), w: 822, h: 1200, content: 'pair', tainted: true, css: { pointerEvents: 'none' }, parent: r.pages[2].w });
  await pump(env, 120);
  assert.deepEqual(limDrops(env).map((d) => d.why), ['outside']);
  const bodies = await autoDone(env, 120);
  assert.ok(bodies.map((b) => jpegOf(b.imageBase64)).includes('JPEG:tab:pair:0.92'), bodies.map((b) => jpegOf(b.imageBase64)).join('|'));
});

test('只拍閱讀器容器 [38]：gone、silent 退回（不 ban）→ 下一次擷取在同一個容器上重建、lim ok', async () => {
  for (const why of ['silent', 'gone']) {
    const env = limEnv();
    const { wrap, cvs } = await limFollow(env);
    if (why === 'silent') env.scr.silent = true; else wrap.visible = false;
    await pump(env, 100);
    assert.deepEqual(limDrops(env).map((d) => d.why), [why]);
    env.scr.silent = false;
    wrap.visible = true;
    arrow(env);
    cvs[0].content = 'p52-next';
    await pump(env, 120);
    await autoDone(env, 80);
    assert.deepEqual(env.lims.from, [wrap, wrap], why);
    assert.deepEqual(grabsOf(env).filter((d) => d.lim).map((d) => d.lim), ['ok', 'ok'], why);
  }
});

// 兩頁都翻到下一頁（使用者按鍵 → 藏起來；畫面換了 → 收掉、自動翻）
async function turnBoth(env, cvs, k, n = 120) {
  arrow(env);
  for (const c of cvs) c.content = `${c.content.split('-')[0]}-n${k}`;
  await pump(env, n);
  return autoDone(env, 120);
}

test('只拍閱讀器容器 [39]：計次——計次的理由累積到 5 次後這條串流不再試；診斷帶 limFails', async () => {
  const env = limEnv();
  env.scr.limMode = 'reject';
  const { cvs } = await limFollow(env, { lefts: [52, 600] });
  await turnBoth(env, cvs, 1);
  await turnBoth(env, cvs, 2);
  assert.equal(env.by('img-capture').filter((d) => d.ok).length, 6, '六次擷取都成功');
  assert.deepEqual(grabsOf(env).filter((d) => d.lim).map((d) => [d.lim, d.limFails]), [1, 2, 3, 4, 5].map((n) => ['reject', n]));
  assert.equal(env.lims.from.length, 5, '第六次不再試');
  assert.equal(env.tracks[0].stops, 0);
});

test('只拍閱讀器容器 [40]：跨路——第一張舊路擷取（建立被拒）、第二張建立成功：裝上前再驗跨路沒換 → 裝；第一張翻好之後才建立限制：跨路的「沒換」只有一輪不算數（藏起來），緊鄰的下一輪才換基準（留下基準圖）、顯示回來；跨路換了 → swapped', async () => {
  {
    // 第一張翻好、顯示著（整頁路），之後第二張出現、建立限制：第一張在限制後的每一輪都要比，跨路的第一輪不算數
    const env = limEnv();
    env.scr.limMode = 'reject';
    const { wrap } = giga(env, { lefts: [52] });
    hideBall(env);
    await tabGo(env);
    await tabDoneAll(env);
    frame(env);
    const o1 = ovOf(env);
    assert.ok(shown(o1));
    assert.deepEqual(env.by('img-capture').map((d) => d.via), ['full']);
    env.scr.limMode = 'ok';
    addCanvas(env, { rect: rectAt(600, 0, 548, 800), w: 822, h: 1200, content: 'p600', tainted: true, css: { pointerEvents: 'none' }, parent: wrap });
    await pump(env, 80);
    for (const r of live(env, '/api/settings')) reply(r, 200, CONTENT_SETTINGS());
    await settle(env);
    const seq = [];
    let prev = null;
    const rec = () => { const s = shown(o1); if (s !== prev) seq.push([s, env.t]); prev = s; };
    await pump(env, 60, { before: rec });
    assert.equal(grabsOf(env).filter((d) => d.lim === 'ok').length, 1, '第二張建立限制');
    for (let i = 0, s = last(env, SUBMIT); s && i < 10; i++, s = last(env, SUBMIT)) {
      reply(s, 200, { status: 'done', result: RESULT }, 'X-Cache: MISS');
      await settle(env);
      await pump(env, 40, { before: rec });
    }
    await pump(env, 60, { before: rec });
    assert.deepEqual(seq.map((x) => x[0]), [true, false, true], '跨路的第一輪不算數（藏），緊鄰的下一輪換基準、顯示回來');
    const gap = seq[2][1] - seq[1][1];
    assert.ok(gap >= us.PAGE_SIG_MS - 20 && gap <= us.PAGE_SIG_MS + 300, `隔一輪：${gap}`);
    assert.deepEqual(env.by('img-clear'), []);
    assert.equal(submits(env), 2, '第一張沒有重送');
    // 換了基準之後是這一路的：之後只露出一部分也比得了（有基準圖）
    env.shift(400);
    await pump(env, 60);
    assert.ok(shown(o1), '只露出一半：比基準圖的同一截、沒換 → 照常顯示');
  }
  const setup = async (change) => {
    const env = limEnv();
    env.scr.limMode = 'reject';
    const { cvs } = giga(env);
    hideBall(env);
    pageKey(env);
    await env.grant();
    for (const r of live(env, '/api/settings')) reply(r, 200, CONTENT_SETTINGS());
    await settle(env);
    await pump(env, 80, { before: () => { if (grabsOf(env).length >= 1) env.scr.limMode = 'ok'; } });
    assert.deepEqual(env.by('img-capture').map((d) => d.via), ['full', 'lim']);
    if (change) cvs[0].content = 'p52-next';
    await tabDoneAll(env);
    frame(env);
    return { env, cvs };
  };
  {
    const { env } = await setup(false);
    assert.deepEqual(env.by('img-page').filter((d) => d.action === 'tab-recheck').map((d) => d.same), [true, true], '裝上前再驗（第一張跨路）沒換 → 裝');
    const ovs = part(env, 'ov');
    const [o1, o2] = [52, 600].map((l) => ovs.find((o) => o.style.props.left === `${l}px`));
    await pump(env, 60);
    assert.ok(shown(o1) && shown(o2));
    assert.deepEqual(env.by('img-clear'), []);
  }
  {
    const { env } = await setup(true);
    assert.deepEqual(env.by('img-page').filter((d) => d.action === 'tab-recheck').map((d) => d.same), [false, true], '裝上前再驗（跨路）換了 → 不裝');
    assert.deepEqual(env.by('img-clear').map((d) => d.why), ['swapped']);
  }
  {
    const { env, cvs } = await setup(false);
    arrow(env);
    cvs[0].content = 'p52-next';
    await pump(env, 80);
    assert.deepEqual(env.by('img-clear').map((d) => d.why), ['swapped'], '跨路換了');
  }
});

test('只拍閱讀器容器 [40]：跨路——退回後藏著的限制路紀錄在舊路取樣：緊鄰兩輪沒換才換基準，之後照舊路規則滿 3 秒顯示回來、沒有請求', async () => {
  const env = limEnv();
  await limFollow(env);
  const ov = ovOf(env);
  env.scr.silent = true;
  let dropT = null;
  let backT = null;
  const n = env.requests.length;
  await pump(env, 330, { before: () => {
    if (dropT === null && limDrops(env).length) dropT = env.t;
    if (dropT !== null && backT === null && shown(ov)) backT = env.t;
  } });
  assert.ok(dropT !== null && backT !== null);
  assert.ok(backT - dropT >= us.FOLLOW_HOLD_MS && backT - dropT <= us.FOLLOW_HOLD_MS + 600, String(backT - dropT));
  assert.deepEqual(env.by('img-clear'), []);
  assert.equal(env.requests.filter((r) => r.path === SUBMIT).length, env.requests.slice(0, n).filter((r) => r.path === SUBMIT).length, '沒有請求');
});

test('只拍閱讀器容器 [41]：靜止的頁（沒有任何操作）→ 限制後 20 秒內每一輪都拿得到取樣時刻、不誤退回', async () => {
  const env = limEnv();
  await limFollow(env);
  const at = await pumpPings(env, 1180);
  assert.deepEqual(limDrops(env), []);
  assert.ok(at.length >= 35, String(at.length));
  assert.equal(nullTo(env), 0);
});

test('只拍閱讀器容器 [42]：跟讀由取樣帶動——新頁照常要緊鄰兩輪穩定才翻；容器整個捲出畫面（暫停）期間每 PAGE_SIG_MS 仍跑一次不取鍵的跟讀取樣（閱讀器容器藏起來 → 跟讀結束）；換網址後兩輪的複查照常；讀得到的候選照常翻', async () => {
  {
    const env = limEnv();
    const { cvs } = await limFollow(env);
    arrow(env);
    await pump(env, 5);
    cvs[0].content = 'p52-next';
    const n0 = env.crops.length;
    let at = null;
    const s0 = starts(env);
    await pump(env, 80, { before: () => { if (at === null && starts(env) > s0) at = env.crops.slice(n0).filter((c) => c.lim && c.label === 'p52-next').length; } });
    assert.equal(at, 2, '看到新頁的第二輪才開始翻');
  }
  {
    // 容器（最外層）裡還有一層 wrap：閱讀器容器（followRootOf）是 wrap，限制的容器是外層
    const env = limEnv();
    const outer = env.dom.document.createElement('div');
    outer.rect = rectAt(0, 0, 1200, 800);
    env.dom.body.appendChild(outer);
    const r = giga(env);
    outer.appendChild(r.wrap);
    hideBall(env);
    await tabGo(env);
    await tabDoneAll(env);
    frame(env);
    assert.deepEqual(env.lims.from, [outer]);
    env.shift(900);   // 整個捲出畫面
    await pump(env, 40);
    assert.deepEqual(limDrops(env), [], '暫停，不退回');
    r.wrap.visible = false;
    await pump(env, 40);
    assert.deepEqual(env.by('img-follow').slice(-1), [{ on: false, why: 'gone' }], '暫停中照樣發現閱讀器不見了');
    assert.deepEqual(limDrops(env).map((d) => d.why), ['follow']);
  }
  {
    const env = limEnv();
    const { cvs } = await limFollow(env);
    navTo(env, '/gallery/2');
    assert.deepEqual(env.by('img-follow').slice(-1), [{ on: true }]);
    cvs[0].visible = false;   // 換網址之後網站才把閱讀器拿掉
    await pump(env, 80);
    assert.deepEqual(env.by('img-follow').slice(-1), [{ on: false, why: 'nav' }]);
  }
  {
    const env = limEnv();
    const { wrap, cvs } = await limFollow(env);
    cvs[0].remove();
    addCanvas(env, { rect: rectAt(52, 0, 548, 800), w: 822, h: 1200, content: 'r1', css: { pointerEvents: 'none' }, parent: wrap });
    const s0 = starts(env);
    await pump(env, 80);
    assert.equal(starts(env), s0 + 1, '讀得到的新頁照常自動開始');
    const sub = await autoGo(env);
    assert.equal(jpegOf(sub.body.imageBase64), 'JPEG:r1:0.92');
  }
});

test('只拍閱讀器容器 [43]：提示框蓋在被取樣的那張上（新頁翻完沒有字）→ 限制生效時照常從限制後的影格取樣（提示框不在影格裡），同一頁不重送', async () => {
  const env = limEnv();
  const { cvs } = await limFollow(env);
  arrow(env);
  cvs[0].content = 'p52-next';
  await pump(env, 80);
  for (const r of live(env, '/api/settings')) reply(r, 200, CONTENT_SETTINGS());
  await settle(env);
  await pump(env, 40);
  reply(last(env, SUBMIT), 200, { status: 'done', result: { ...RESULT, blocks: [] } }, 'X-Cache: MISS');
  await settle(env);
  const n = env.crops.length;
  let during = 0;
  await pump(env, 60, { before: () => { if (tips(env).includes(M.imgNoText)) during = env.crops.slice(n).filter((c) => c.lim && c.label === 'p52-next').length; } });
  assert.ok(during >= 1, '提示期間照常取樣');
  assert.equal(env.requests.filter((r) => r.path === SUBMIT).length, 2, '同一頁不重送');
});

test('只拍閱讀器容器 [44]：退回而且次數用完之後照舊路——之後按鍵 → 藏 3 秒、2／5／10 秒補看，和不給 RestrictionTarget 時同一段操作的序列（請求、img-clear、疊層藏顯）相同', async () => {
  const run = async (restrict) => {
    const env = restrict ? limEnv() : tabEnv({ lazy: true });
    if (restrict) env.scr.limMode = 'reject';
    const { cvs } = await limFollow(env, { lefts: [52, 600] });
    await turnBoth(env, cvs, 1);
    await turnBoth(env, cvs, 2);
    await pump(env, 120);
    const n = env.requests.length;
    const c = env.by('img-clear').length;
    const ovs = part(env, 'ov');
    const seq = [];
    let prev = '';
    arrow(env);
    await pump(env, 1100, { before: () => {
      const s = ovs.map((o) => (shown(o) ? 1 : 0)).join('');
      if (s !== prev) seq.push(s);
      prev = s;
    } });
    return { env, seq, req: env.requests.slice(n).map((r) => r.path), clear: env.by('img-clear').slice(c) };
  };
  const a = await run(true);
  const b = await run(false);
  assert.equal(a.env.lims.from.length, 5, '次數用完');
  assert.deepEqual(a.seq, b.seq);
  assert.deepEqual(a.seq, ['00', '11', '00', '11', '00', '11', '00', '11'], '藏 → 3 秒後顯示 → 2／5／10 秒補看');
  assert.deepEqual(a.req, b.req);
  assert.deepEqual(a.clear, b.clear);
});

// ===========================================================================
// 只拍閱讀器容器（plans/yakuru-tab-element-capture.md 包 2，測試 45–55）：有有效判定時不藏；每一輪比對底下；只露出一部分也判定
// ===========================================================================

const keptOf = (env) => env.by('img-page').filter((d) => d.action === 'tab-user').map((d) => d.kept || 0);
const holdsOf = (env) => env.by('img-page').filter((d) => d.action === 'tab-lim-hold').map((d) => [d.why, d.n]);
const judgesOf = (env) => env.by('img-page').filter((d) => d.action === 'tab-lim-judge');
const blank = (env) => dispatch(env, env.dom.body, 'pointerdown', { clientX: 1000, clientY: 400 });   // 點空白處
const wheel = (env) => dispatch(env, env.dom.body, 'wheel', { deltaY: 100 });
// 推進 n 格，回疊層藏著的格數
async function pumpHid(env, n, ov, before) {
  let hid = 0;
  await pump(env, n, { before: (i) => { if (before) before(i); if (!shown(ov)) hid++; } });
  return hid;
}
// 動動停停：偶數格動 1 px（來回）、奇數格靜止——每段靜止都短到一輪做不完
const jitter = (env) => (i) => { if (i % 2 === 0) env.shift(i % 4 === 0 ? 1 : -1); };

test('只拍閱讀器容器 [45]：症狀——限制生效、跟讀中：方向鍵（沒翻頁）、點空白、滾輪（沒有捲動）各一次，推進約 17 秒 → 疊層全程顯示、沒有新請求、沒有 img-clear；同一段操作在沒有 RestrictionTarget 時會藏起來', async () => {
  const run = async (restrict) => {
    const env = restrict ? limEnv() : tabEnv({ lazy: true });
    await limFollow(env);
    const ov = ovOf(env);
    const n = env.requests.length;
    const acts = { 0: () => arrow(env), 180: () => blank(env), 360: () => wheel(env) };
    const hid = await pumpHid(env, 1000, ov, (i) => { if (acts[i]) acts[i](); });
    return { env, hid, req: env.requests.slice(n).map((r) => r.path) };
  };
  const a = await run(true);
  assert.equal(grabsOf(a.env)[0].lim, 'ok');
  assert.equal(a.hid, 0, '疊層全程顯示');
  assert.deepEqual(a.req, [], '沒有新請求');
  assert.deepEqual(a.env.by('img-clear'), []);
  assert.deepEqual(keptOf(a.env), [1, 1, 1], '三次都有有效判定：不藏不收');
  assert.deepEqual(limDrops(a.env), []);
  const b = await run(false);
  assert.ok(b.hid > 100, `沒有限制時照舊藏起來（症狀）：${b.hid}`);
});

test('只拍閱讀器容器 [46]：滾輪真的捲動整頁（頁上緣捲出視窗）——捲 100、200、300 px 每次都發 wheel → 疊層全程顯示、跟著元素移動、沒有新請求、每次停下後都有取樣；捲到看得到的不到 TAB_PART_MIN → 藏起來；捲回來一輪內顯示', async () => {
  const env = limEnv();
  const { cvs } = await limFollowWith(env, scrollReader);
  assert.equal(grabsOf(env)[0].lim, 'ok');
  const ov = ovOf(env);
  const cv = cvs[0];
  const n = env.requests.length;
  const scroll = async (dy, frames) => {
    wheel(env);
    let hid = 0;
    for (let i = 0; i < frames; i++) { env.shift(dy / frames); await pump(env, 1); if (!shown(ov)) hid++; }   // 平滑捲動
    return hid;
  };
  let hid = 0;
  const tops = [];
  for (let k = 0; k < 3; k++) {
    hid += await scroll(100, 6);
    const c0 = limCrops(env).filter((c) => c.label === 'p52').length;
    hid += await pumpHid(env, 50, ov);
    assert.ok(limCrops(env).filter((c) => c.label === 'p52').length > c0, `捲 ${(k + 1) * 100} px：停下後有取樣`);
    const b = cssBox(ov).map((x) => Math.round(parseFloat(x)));
    tops.push(`${b[1]}+${b[3]}`);   // 疊層的上緣與高（只畫看得到的那一截）
  }
  assert.equal(hid, 0, '捲 100、200、300 px：疊層全程顯示');
  assert.deepEqual(tops, ['50+600', '0+550', '0+450'], '疊層跟著頁移動、只蓋看得到的那一截');
  assert.ok(Math.abs(cv.rect.top + 150) < 0.5);
  assert.deepEqual(env.requests.slice(n), [], '沒有新請求');
  assert.deepEqual(env.by('img-clear'), []);
  assert.deepEqual(limDrops(env), []);
  assert.ok(judgesOf(env).some((d) => d.part === 1 && d.same === 1), '頁上緣捲出視窗後：比基準圖的同一截');
  await scroll(300, 18);   // 共捲 600：頁只露出 150／600
  await pump(env, 50);
  assert.equal(shown(ov), false, '看得到的不到 TAB_PART_MIN：藏起來');
  await scroll(-300, 18);
  let back = null;
  await pump(env, 60, { before: (i) => { if (back === null && shown(ov)) back = i; } });
  assert.ok(back !== null && back * 17 <= us.PAGE_SIG_MS + 100, `捲回來一輪內顯示：${back}`);
  assert.deepEqual(env.by('img-clear'), []);
  assert.deepEqual(env.requests.slice(n), []);
});

test('只拍閱讀器容器 [47]：只露出一部分——約一半：同一頁每一輪都沒換、疊層顯示，換頁一輪內 swapped；約 30%（不到 TAB_PART_MIN）→ 沒有判定、藏起來，捲回來顯示；那一截一片同色而基準圖不是 → 換了；兩截都一片同色 → 沒有判定（藏起來、不收）', async () => {
  {
    const env = limEnv();
    const { cvs } = await limFollow(env);
    const ov = ovOf(env);
    env.shift(400);   // 容器與頁一起往上捲 400：頁只露出下半
    assert.equal(await pumpHid(env, 120, ov), 0, '同一頁：疊層一直顯示');
    assert.ok(judgesOf(env).some((d) => d.part === 1 && d.same === 1), JSON.stringify(judgesOf(env)));
    assert.deepEqual(env.by('img-clear'), []);
    cvs[0].content = 'p52-next';
    const t0 = env.t;
    let at = null;
    await pump(env, 60, { before: () => { if (at === null && env.by('img-clear').length) at = env.t; } });
    assert.deepEqual(env.by('img-clear').map((d) => d.why), ['swapped'], '只露出一半也看得出換頁');
    assert.ok(at - t0 <= us.PAGE_SIG_MS + 200, String(at - t0));
  }
  {
    const env = limEnv();
    await limFollow(env);
    const ov = ovOf(env);
    env.shift(560);   // 只露出 240／800＝30%
    await pump(env, 60);
    assert.equal(shown(ov), false, '不到 TAB_PART_MIN：沒有判定 → 藏起來');
    const j = judgesOf(env).slice(-1)[0];
    assert.deepEqual([j.same, j.changed, j.none, j.part], [0, 0, 1, 0]);
    assert.equal(await pumpHid(env, 60, ov), 60, '之後每一輪都還藏著');
    env.shift(-560);
    let back = null;
    await pump(env, 60, { before: (i) => { if (back === null && shown(ov)) back = i; } });
    assert.ok(back !== null && back * 17 <= us.PAGE_SIG_MS + 100, `捲回來一輪內顯示：${back}`);
    assert.deepEqual(env.by('img-clear'), []);
  }
  {
    const env = limEnv();
    const { cvs } = await limFollow(env);
    env.shift(400);
    await pump(env, 40);
    cvs[0].content = 'blank';   // 頁變成一片白：影格那一截一片同色，基準圖那一截不是
    await pump(env, 60);
    assert.deepEqual(env.by('img-clear').map((d) => d.why), ['swapped'], '一截一片同色、另一截不是 → 換了');
  }
  {
    const env = limEnv();
    const { cvs } = await limFollow(env);
    const ref = env.dom.ctl.toBlobs[0].canvas;   // 送出去的那張＝基準圖
    assert.ok(ref.width > 0, '基準圖留著');
    env.shift(400);
    await pump(env, 40);
    ref.content = 'blank';   // 基準圖那一截也是一片白
    cvs[0].content = 'blank';
    await pump(env, 60);
    assert.deepEqual(env.by('img-clear'), [], '兩截都一片同色：沒有判定，不收');
    assert.equal(shown(ovOf(env)), false, '沒有判定 → 藏起來');
  }
});

test('只拍閱讀器容器 [48]：症狀——真的翻頁：內容換了 → 約 600 ms 內 swapped（之前疊層沒有整張藏起來），收掉後緊鄰的下一輪就自動翻新頁、重用串流、走限制後的軌道', async () => {
  const env = limEnv();
  const { cvs } = await limFollow(env);
  const ov = ovOf(env);
  await pump(env, 13);
  cvs[0].content = 'p52-next';
  const t0 = env.t;
  const s0 = starts(env);
  let at = null;
  let hid = 0;
  let startAt = null;
  await pump(env, 100, { before: () => {
    if (at === null) { if (env.by('img-clear').length) at = env.t; else if (!shown(ov)) hid++; }
    if (startAt === null && starts(env) > s0) startAt = env.t;
  } });
  assert.deepEqual(env.by('img-clear').map((d) => d.why), ['swapped']);
  assert.ok(at - t0 <= 600, String(at - t0));
  assert.equal(hid, 0, '收掉之前沒有整張藏起來');
  assert.ok(startAt !== null && startAt - at <= us.PAGE_SIG_MS + 200, `收掉後緊鄰的下一輪就翻：${startAt - at}`);
  const bodies = await autoDone(env, 80);
  assert.deepEqual(bodies.map((b) => jpegOf(b.imageBase64)), ['JPEG:tab:p52-next:0.92']);
  assert.equal(env.media.calls.length, 1, '重用串流');
  assert.equal(grabsOf(env).slice(-1)[0].stage, 'lim');
  assert.ok(shown(ovOf(env)));
});

// 推到剛完成一輪取樣（這張的判定裁切多了一次）
async function untilRound(env, label = 'p52') {
  const c0 = limCrops(env).filter((c) => c.label === label).length;
  for (let i = 0; i < 80 && limCrops(env).filter((c) => c.label === label).length === c0; i++) await pump(env, 1);
}

test('只拍閱讀器容器 [49]：幾何在動——連續捲動同時限制後的軌道不出格 → 不開新的一輪、不退回（看門狗不計時）、最近一輪完成後未滿 FOLLOW_HOLD_MS 時有效判定不逾期（中途的滾輪不藏）；停下後才由看門狗退回。最近一輪完成後滿 FOLLOW_HOLD_MS（一直在動）→ 翻好的藏起來一次，停下後一輪內顯示回來', async () => {
  {
    const env = limEnv();
    await limFollow(env);
    const ov = ovOf(env);
    await untilRound(env);
    await pump(env, 25);   // 上一輪完成後已靜止約 0.4 秒
    env.scr.silent = true;
    const w = wiggle(env);
    let pings = 0;
    let last = pingColor(env);
    const hid = await pumpHid(env, 82, ov, (i) => {   // 約 1.4 秒：不凍結的話有效判定早就逾期
      w(i);
      if (i === 80) wheel(env);
      const c = pingColor(env);
      if (c !== last) pings++;
      last = c;
    });
    assert.equal(hid, 0, '在動時疊層一直顯示');
    assert.equal(pings, 0, '在動時不開新的一輪');
    assert.deepEqual(limDrops(env), [], '看門狗不計時');
    assert.deepEqual(keptOf(env), [1], '有效判定不逾期：滾輪不藏');
    let drop = null;
    await pump(env, 120, { before: (i) => { if (drop === null && limDrops(env).length) drop = i; } });
    assert.deepEqual(limDrops(env).map((d) => d.why), ['silent'], '停下後一輪內補判：軌道不出格 → 看門狗退回');
    assert.ok(drop * 17 >= us.TAB_FRAME_MS, `停下後才開始計時：${drop * 17}`);
  }
  {
    const env = limEnv();
    await limFollow(env);
    const ov = ovOf(env);
    await untilRound(env);
    const t0 = env.t - 17;   // 最近一輪完成的時刻
    let hideT = null;
    await pump(env, 200, { before: (i) => { wiggle(env)(i); if (hideT === null && !shown(ov)) hideT = env.t; } });
    assert.deepEqual(holdsOf(env), [['lapse', 1]], '藏起來一次');
    assert.ok(hideT - t0 >= us.FOLLOW_HOLD_MS && hideT - t0 <= us.FOLLOW_HOLD_MS + 100, String(hideT - t0));
    let back = null;
    await pump(env, 60, { before: (i) => { if (back === null && shown(ov)) back = i; } });
    assert.ok(back !== null && back * 17 <= us.PAGE_SIG_MS + 100, `停下後一輪內顯示回來：${back}`);
    assert.deepEqual(env.by('img-clear'), []);
    assert.deepEqual(limDrops(env), []);
  }
});

test('只拍閱讀器容器 [50]：一直在動、動動停停——每格都動：最近一輪完成後 FOLLOW_HOLD_MS 藏起來一次（不重複），TAB_MOVE_MAX 後退回 moving、之後照舊路；動動停停（每段靜止都短到一輪做不完）：判定逾期的當下藏起來、沒有 silent，停下後一輪內顯示回來', async () => {
  {
    const env = limEnv();
    await limFollow(env);
    const ov = ovOf(env);
    const n = env.requests.length;
    let drop = null;
    await pump(env, 800, { before: (i) => { if (drop === null) { wiggle(env)(i); if (limDrops(env).length) drop = env.t; } } });
    assert.deepEqual(holdsOf(env), [['lapse', 1]], '只藏一次（已經藏著的不重複）');
    assert.deepEqual(limDrops(env).map((d) => [d.why, d.limFails]), [['moving', 1]]);
    assert.ok(shown(ov), '退回後照舊路比過、沒換 → 顯示回來');
    assert.deepEqual(env.by('img-clear'), []);
    assert.deepEqual(env.requests.slice(n).filter((r) => r.path === SUBMIT), []);
  }
  {
    const env = limEnv();
    await limFollow(env);
    const ov = ovOf(env);
    await untilRound(env);
    const t0 = env.t;
    let hideT = null;
    const j = jitter(env);
    await pump(env, 450, { before: (i) => { j(i); if (hideT === null && !shown(ov)) hideT = env.t; } });
    assert.deepEqual(holdsOf(env), [['lapse', 1]], '判定逾期的當下藏起來');
    assert.ok(hideT - t0 >= 2 * (us.PAGE_SIG_MS + us.TAB_FRAME_MS) - 100, `只算靜止的格：${hideT - t0}`);
    assert.deepEqual(limDrops(env), [], '沒有 silent');
    let back = null;
    await pump(env, 60, { before: (i) => { if (back === null && shown(ov)) back = i; } });
    assert.ok(back !== null && back * 17 <= us.PAGE_SIG_MS + 100, `停下後一輪內顯示回來：${back}`);
  }
});

test('只拍閱讀器容器 [51]：使用者動作——有有效判定 → 不藏不收（等結果中的也不收）；基準是整頁路的（沒有有效判定）→ 翻好的藏起來、等結果中的收掉；判定逾期 → 等結果中的收掉；還沒送出的照舊作廢', async () => {
  // 第一張整頁路（建立被拒）、第二張建立限制，兩張都在等結果
  const env = limEnv();
  env.scr.limMode = 'reject';
  giga(env);
  hideBall(env);
  pageKey(env);
  await env.grant();
  for (const r of live(env, '/api/settings')) reply(r, 200, CONTENT_SETTINGS());
  await settle(env);
  // 第二張一送出就按（還沒有任何一輪判定：整頁路的那張還是跨路）
  for (let i = 0; i < 80 && env.by('img-capture').length < 2; i++) { if (grabsOf(env).length >= 1) env.scr.limMode = 'ok'; await pump(env, 1); }
  assert.deepEqual(env.by('img-capture').map((d) => d.via), ['full', 'lim']);
  assert.deepEqual(judgesOf(env), [], '還沒有任何一輪判定');
  arrow(env);
  assert.deepEqual(env.by('img-clear').map((d) => [d.why, d.phase]), [['user', 'loading']], '整頁路的那張收掉');
  assert.deepEqual(keptOf(env), [1], '限制路的那張不收');
  {
    // 判定逾期：等結果中的收掉
    const e2 = limEnv();
    giga(e2, { lefts: [52] });
    hideBall(e2);
    await tabGo(e2);
    arrow(e2);
    assert.deepEqual(keptOf(e2), [1]);
    await untilRound(e2);
    await pump(e2, 450, { before: jitter(e2) });
    arrow(e2);
    assert.deepEqual(e2.by('img-clear').map((d) => [d.why, d.phase]), [['user', 'loading']], '逾期：照舊路收掉');
  }
  {
    // 第一張翻好（整頁路）之後才建立限制：還沒有一輪判定時按鍵 → 第一張藏起來；第二張擷取中按 → 照舊作廢
    for (const when of ['sent', 'unsent']) {
      const e3 = limEnv();
      e3.scr.limMode = 'reject';
      const { wrap } = giga(e3, { lefts: [52] });
      hideBall(e3);
      await tabGo(e3);
      await tabDoneAll(e3);
      frame(e3);
      const o1 = ovOf(e3);
      e3.scr.limMode = 'ok';
      addCanvas(e3, { rect: rectAt(600, 0, 548, 800), w: 822, h: 1200, content: 'p600', tainted: true, css: { pointerEvents: 'none' }, parent: wrap });
      await pump(e3, 80);
      for (const r of live(e3, '/api/settings')) reply(r, 200, CONTENT_SETTINGS());
      await settle(e3);
      if (when === 'sent') for (let i = 0; i < 40 && !live(e3, SUBMIT).length; i++) await pump(e3, 1);
      assert.equal(live(e3, SUBMIT).length, when === 'sent' ? 1 : 0, when);
      arrow(e3);
      assert.equal(shown(o1), false, `${when}：第一張沒有有效判定 → 藏起來`);
      const u = e3.by('img-page').filter((d) => d.action === 'tab-user').slice(-1)[0];
      if (when === 'sent') assert.deepEqual([u.n, u.unsent, u.kept], [2, 0, 1], '第二張（限制路、剛送出）不收');
      else assert.deepEqual([u.n, u.unsent, u.kept], [2, 1, undefined], '擷取中的照舊作廢');
      assert.deepEqual(e3.by('img-clear'), [], when);
    }
  }
});

test('只拍閱讀器容器 [52]：藏著的譯圖——限制生效時這一輪比過沒換 → 當場顯示（不等 3 秒）；之後不補看（12 秒內不再藏）', async () => {
  const env = limEnv();
  await limFollow(env);
  const ov = ovOf(env);
  await untilRound(env);
  let hideT = null;
  const j = jitter(env);
  for (let i = 0; i < 500 && hideT === null; i++) { j(i); await pump(env, 1); if (!shown(ov)) hideT = env.t; }   // 逾期 → 藏起來
  assert.deepEqual(holdsOf(env), [['lapse', 1]]);
  let backT = null;
  await pump(env, 60, { before: () => { if (backT === null && shown(ov)) backT = env.t; } });
  assert.ok(backT !== null && backT - hideT < us.FOLLOW_HOLD_MS, `沒換 → 當場顯示，不等 3 秒：${backT - hideT}`);
  const n = env.requests.length;
  assert.equal(await pumpHid(env, 720, ov), 0, '顯示回來之後不補看');
  assert.deepEqual(env.requests.slice(n), []);
});

test('只拍閱讀器容器 [53]：基準圖——第 5 張限制路的紀錄進來後最舊那張的基準圖放掉，它只露出一部分時沒有判定（藏起來）、其他張照常比；紀錄收掉時基準圖放掉', async () => {
  const env = limEnv();
  const nav = env.dom.document.createElement('div');
  nav.rect = rectAt(0, 0, 1200, 800);
  env.dom.body.appendChild(nav);
  const wrap = env.dom.document.createElement('div');
  wrap.css = { pointerEvents: 'none' };
  wrap.rect = rectAt(0, 0, 1200, 800);
  env.dom.body.appendChild(wrap);
  const at = [[0, 0], [600, 0], [0, 400], [600, 400]];
  const cvs = at.map(([l, t], i) => addCanvas(env, { rect: rectAt(l, t, 590, 390), w: 885, h: 585, content: `q${i}`, tainted: true, css: { pointerEvents: 'none' }, parent: wrap }));
  env.at = () => [nav, env.dom.body, env.dom.html];
  hideBall(env);
  await tabGo(env);
  await tabDoneAll(env);
  frame(env);
  assert.deepEqual(env.by('img-capture').map((d) => d.via), ['lim', 'lim', 'lim', 'lim']);
  const refOf = (label) => env.dom.ctl.toBlobs.find((b) => b.canvas.content === `tab:${label}`).canvas;
  assert.ok(['q0', 'q1', 'q2', 'q3'].every((q) => refOf(q).width > 0), '四張都留著基準圖');
  // 第五張：疊在閱讀區中間、比其他張大一點（候選照面積取前 4 張；在閱讀區裡，跟讀照常翻）
  cvs.push(addCanvas(env, { rect: rectAt(300, 200, 600, 400), w: 900, h: 600, content: 'q4', tainted: true, css: { pointerEvents: 'none' }, parent: wrap }));
  await pump(env, 80);
  await autoDone(env, 80);
  assert.equal(env.by('img-capture').length, 5);
  assert.ok(refOf('q4').width > 0);
  const gone = ['q0', 'q1', 'q2', 'q3'].filter((q) => refOf(q).width === 0);
  assert.equal(gone.length, 1, `放掉一張：${gone}`);
  const old = Number(gone[0].slice(1));
  const keep = [0, 1, 2, 3].find((i) => i !== old);
  // 最舊那張與另一張各自往上挪出視窗一半（只露出一半）
  for (const i of [old, keep]) cvs[i].rect = rectAt(at[i][0], -195, 590, 390);
  await pump(env, 80);
  const ovs = part(env, 'ov');
  const ovOld = ovs.find((o) => o.style.props.left === `${at[old][0]}px` && o.style.props.top === '0px' && Math.round(parseFloat(o.style.props.height)) === 195 && !shown(o));
  assert.ok(ovOld, '最舊那張沒有基準圖：沒有判定 → 藏起來');
  assert.equal(ovs.filter((o) => Math.round(parseFloat(o.style.props.height)) === 195 && shown(o)).length, 1, '另一張有基準圖：比同一截、沒換 → 照常顯示');
  assert.deepEqual(env.by('img-clear'), []);
  // 收掉：基準圖放掉
  cvs[4].remove();
  await pump(env, 5);
  assert.deepEqual(env.by('img-clear').map((d) => d.why), ['removed']);
  assert.equal(refOf('q4').width, 0, '收掉時基準圖放掉');
});

test('只拍閱讀器容器 [54]：退回時已貼的譯圖——顯示著的全部藏起來，之後照舊路 3 秒＋2／5／10 秒補看、沒有請求；已經藏著的從退回這一刻重新算 3 秒（審查 B）', async () => {
  {
    const env = limEnv();
    await limFollow(env, { lefts: [52, 600] });
    const ovs = part(env, 'ov');
    assert.equal(ovs.filter(shown).length, 2);
    env.scr.silent = true;   // 看門狗退回（解除不受影響）
    const n = env.requests.length;
    const seq = [];
    let prev = '';
    let dropT = null;
    let backT = null;
    await pump(env, 1100, { before: () => {
      const s = ovs.map((o) => (shown(o) ? 1 : 0)).join('');
      if (s !== prev) seq.push(s);
      prev = s;
      if (dropT === null && limDrops(env).length) dropT = env.t;
      if (dropT !== null && backT === null && s === '11') backT = env.t;
    } });
    assert.deepEqual(limDrops(env).map((d) => d.why), ['silent']);
    assert.deepEqual(seq, ['11', '00', '11', '00', '11', '00', '11', '00', '11'], '退回 → 藏 → 3 秒後顯示 → 2／5／10 秒補看');
    assert.ok(backT - dropT >= us.FOLLOW_HOLD_MS, String(backT - dropT));
    assert.deepEqual(env.requests.slice(n), []);
    assert.deepEqual(env.by('img-clear'), []);
  }
  {
    // 一直在動：3 秒時已經藏起來；9 秒退回 moving 時已經藏著的也從退回這一刻重新算 3 秒（限制期間被略過或沒看到的動作，舊路從頭驗）
    const env = limEnv();
    await limFollow(env);
    const ov = ovOf(env);
    let dropT = null;
    let backT = null;
    await pump(env, 800, { before: (i) => {
      if (dropT === null) { wiggle(env)(i); if (limDrops(env).length) dropT = env.t; }
      if (dropT !== null && backT === null && shown(ov)) backT = env.t;
    } });
    assert.deepEqual(holdsOf(env), [['lapse', 1]]);
    assert.deepEqual(limDrops(env).map((d) => d.why), ['moving']);
    assert.ok(backT !== null && backT - dropT >= us.FOLLOW_HOLD_MS, `重新計時：${backT === null ? '沒顯示回來' : backT - dropT}`);
    assert.deepEqual(env.by('img-clear'), []);
  }
});

// ===========================================================================
// 只拍閱讀器容器：包 2 的實機驗收（F1）與獨立審查（A：有效判定的壽命與出口、B：被略過的使用者動作留痕）
// ===========================================================================

test('只拍閱讀器容器（實機 F1）：只露出一部分時，影格看得到的那一截先裁到自己的 canvas（和整張看得到、基準圖同一條取樣管線）再算簽章，不直接把 <video> 縮成 32×32；基準圖照比例裁同一截', async () => {
  const env = limEnv();
  await limFollow(env);
  const ctl = env.dom.ctl;
  env.shift(400);   // 頁只露出下半（400／800）
  const c0 = ctl.contexts.length;
  await pump(env, 120);
  assert.ok(judgesOf(env).some((d) => d.part === 1 && d.same === 1), JSON.stringify(judgesOf(env)));
  const S = us.PAGE_SIG_SIDE;
  const made = ctl.contexts.slice(c0);
  const direct = made.filter((c) => c.ops.some((op) => op[0] === 'video' && op[1] === S && op[2] === S));
  assert.equal(direct.length, 0, '沒有直接把 <video> 縮成 32×32 的簽章');
  // 影格那一截：裁到和基準圖同倍率的 canvas（548×400），再從這張 canvas 縮成簽章
  const cuts = made.filter((c) => c.ops.some((op) => op[0] === 'video' && op[2] === 400 && op[6] === 400));
  assert.ok(cuts.length >= 3, `每一輪都先裁出那一截：${cuts.length}`);
  const sigs = made.filter((c) => c.ops.length && c.ops[0][1] === S && c.ops[0][2] === S);
  assert.ok(sigs.length >= 6 && sigs.every((c) => c.drawn && c.drawn.tagName === 'CANVAS'), '簽章一律從自己的 canvas 縮');
  // 基準圖（548×800）裁的是下半那一截
  assert.ok(sigs.some((c) => c.ops[0].slice(3, 7).map(Math.round).join(',') === '0,400,548,400'), sigs.map((c) => c.ops[0].slice(3, 7).join(',')).join('|'));
});

const ovOn = (env, ov) => part(env, 'ov').includes(ov) && shown(ov);   // 這個疊層還在而且顯示著

test('只拍閱讀器容器（審查 A1）：版面動動停停（動 30 格停 1 格、動 3 格停 1 格）、中途按方向鍵並換頁 → 舊譯圖最晚在最近一輪完成後 FOLLOW_HOLD_MS 藏起來、之後不再顯示在新頁上；之後的滾輪不算有效判定', async () => {
  for (const run of [30, 3]) {
    const env = limEnv();
    const { cvs } = await limFollow(env);
    const ov = ovOf(env);
    await untilRound(env);
    const roundT = env.t - 17;   // 剛完成的那一輪
    let actT = null;
    let hideT = null;
    let back = 0;
    let dir = 1;
    await pump(env, 520, { before: (i) => {
      if (i % (run + 1) !== run) { env.shift(dir); dir = -dir; }
      if (i === 62) { arrow(env); cvs[0].content = 'p52-next'; actT = env.t; }
      if (i === 262 || i === 462) wheel(env);
      if (hideT === null) { if (!ovOn(env, ov)) hideT = env.t; } else if (ovOn(env, ov)) back++;
    } });
    assert.ok(hideT !== null && hideT - roundT <= us.FOLLOW_HOLD_MS + 34, `動 ${run} 停 1：${hideT === null ? '一直沒藏' : hideT - roundT}`);
    assert.ok(hideT - actT <= us.FOLLOW_HOLD_MS, `換頁後 ${hideT - actT} ms`);
    assert.equal(back, 0, '藏起來之後不再顯示在新頁上');
    assert.deepEqual(keptOf(env), [1, 0, 0], '換頁前那一下有有效判定；之後的滾輪沒有');
  }
});

test('只拍閱讀器容器（審查 A2）：隔格動一直不停（中途換頁）→ 最近一輪完成後 TAB_MOVE_MAX 退回 moving、計次；之後照舊路——換了的頁收掉、自動翻新的一頁', async () => {
  const env = limEnv();
  const { cvs } = await limFollow(env);
  await untilRound(env);
  const roundT = env.t - 17;
  const j = jitter(env);
  const s0 = starts(env);
  let dropT = null;
  await pump(env, 900, { before: (i) => {
    j(i);
    if (i === 100) cvs[0].content = 'p52-next';
    if (dropT === null && limDrops(env).length) dropT = env.t - 17;
  } });
  assert.deepEqual(limDrops(env).map((d) => [d.why, d.limFails]), [['moving', 1]]);
  assert.ok(dropT - roundT > us.TAB_MOVE_MAX && dropT - roundT <= us.TAB_MOVE_MAX + 40, String(dropT - roundT));
  assert.deepEqual(env.by('img-clear').map((d) => d.why), ['swapped'], '舊路看出換了');
  assert.ok(starts(env) > s0, '自動翻新的一頁');
});

test('只拍閱讀器容器（審查 A3a）：動畫幀停頓（10 分鐘）回來、第一格之前按鍵 → 不是 kept、譯圖藏起來；之後一輪內照常判、換了收掉，停頓本身不退回', async () => {
  {
    const env = limEnv();
    const { cvs } = await limFollow(env);
    const ov = ovOf(env);
    await untilRound(env);
    cvs[0].content = 'p52-next';
    env.t += 600000;
    arrow(env);
    assert.deepEqual(keptOf(env), [0], '停頓前的判定不算數');
    assert.equal(shown(ov), false, '藏起來');
    await pump(env, 60);
    assert.deepEqual(env.by('img-clear').map((d) => d.why), ['swapped'], '回來後一輪內判出換了');
    assert.deepEqual(limDrops(env), [], '停頓本身不退回');
  }
});

test('只拍閱讀器容器（審查 A3b）：停頓前 ping、停頓中才送到的影格不拿來判（回來那一格進行中的一輪作廢重開、不裁不判），回來後按鍵不是 kept、譯圖藏起來', async () => {
  {
    const env = limEnv();
    const { cvs } = await limFollow(env);
    const ov = ovOf(env);
    await untilRound(env);
    const c0 = pingColor(env);
    for (let i = 0; i < 60 && pingColor(env) === c0; i++) await pump(env, 1, { frames: false });   // 下一輪開始、ping 了，影格還沒來
    assert.notEqual(pingColor(env), c0);
    env.vframe();               // 停頓前拍的一格（晚於這一輪的 ping、內容是舊頁），回來時才處理
    env.scr.silent = true;      // 之後限制後的軌道不再出格
    cvs[0].content = 'p52-next';
    const n = limCrops(env).length;
    await stallNow(env, 600000, 0);
    assert.equal(limCrops(env).length, n, '回來那一格不拿停頓前的影格判');
    arrow(env);
    assert.deepEqual(keptOf(env), [0]);
    assert.equal(shown(ov), false);
    assert.deepEqual(env.by('img-clear'), []);
  }
});

test('只拍閱讀器容器（審查 A3c）：看得見的頁面一直每格都隔超過 TAB_STALL_MS（每格都是停頓格、一輪都做不完）→ 不會一直藏著不退回：連續停頓的第一格起超過 TAB_MOVE_MAX 退回 moving，之後照舊路', async () => {
  const env = limEnv();
  await limFollow(env);
  await untilRound(env);
  let firstT = null;
  let dropT = null;
  for (let i = 0; i < 40 && dropT === null; i++) {
    env.t += us.TAB_STALL_MS + 100 - 17;   // 每格動畫幀隔 600 ms
    if (firstT === null) firstT = env.t;
    await pump(env, 1);
    if (limDrops(env).length) dropT = env.t - 17;
  }
  assert.deepEqual(limDrops(env).map((d) => d.why), ['moving']);
  assert.ok(dropT - firstT > us.TAB_MOVE_MAX && dropT - firstT <= us.TAB_MOVE_MAX + 600, String(dropT - firstT));
  assert.equal(env.tracks[0].stops, 0, '不停分享');
});

test('只拍閱讀器容器（審查 A：正常情況不變）：滾輪 1～3 格連續捲（每格動畫約 0.3 秒）、捲完靜止、靜止時點空白 → 每一下都 kept、疊層全程顯示、沒有新請求、不退回', async () => {
  for (const notches of [1, 2, 3]) {
    const env = limEnv();
    await limFollowWith(env, scrollReader);
    const ov = ovOf(env);
    const n = env.requests.length;
    let hid = 0;
    for (let k = 0; k < notches; k++) {
      wheel(env);
      hid += await pumpHid(env, 18, ov, () => env.shift(100 / 18));
    }
    hid += await pumpHid(env, 120, ov);
    blank(env);
    hid += await pumpHid(env, 60, ov);
    assert.equal(hid, 0, `${notches} 格：疊層全程顯示`);
    assert.deepEqual(keptOf(env), Array(notches + 1).fill(1), `${notches} 格`);
    assert.deepEqual(env.by('img-clear'), []);
    assert.deepEqual(env.requests.slice(n), []);
    assert.deepEqual(limDrops(env), []);
  }
});

test('只拍閱讀器容器（審查 A：正常情況不變）：連續慢捲 → 最近一輪完成後滿 FOLLOW_HOLD_MS 才藏（之前一直顯示），停下後一輪內顯示回來、不收不重翻', async () => {
  const env = limEnv();
  await limFollowWith(env, scrollReader);
  const ov = ovOf(env);
  await untilRound(env);
  const roundT = env.t - 17;
  const n = env.requests.length;
  let hideT = null;
  await pump(env, 240, { before: () => { env.shift(1); if (hideT === null && !shown(ov)) hideT = env.t - 17; } });
  assert.ok(hideT !== null && hideT - roundT > us.FOLLOW_HOLD_MS && hideT - roundT <= us.FOLLOW_HOLD_MS + 40, String(hideT - roundT));
  let back = null;
  await pump(env, 60, { before: (i) => { if (back === null && shown(ov)) back = i; } });
  assert.ok(back !== null && back * 17 <= us.PAGE_SIG_MS + 100, `停下後一輪內顯示回來：${back}`);
  assert.deepEqual(env.by('img-clear'), []);
  assert.deepEqual(env.requests.slice(n), []);
});

test('只拍閱讀器容器（審查 B1）：按鍵被略過（kept）→ 換頁 → 下一輪比過之前分享被停 → 翻好的與等結果中的都照舊路「使用者動了」收掉、跟讀以 stream 結束；下一輪比過沒換之後才停的照 0.15.78 留著', async () => {
  {
    const env = limEnv();
    const { cvs } = await limFollow(env);
    const ov = ovOf(env);
    await untilRound(env);
    arrow(env);
    assert.deepEqual(keptOf(env), [1]);
    cvs[0].content = 'p52-next';
    env.endTrack();
    await pump(env, 600);
    assert.deepEqual(env.by('img-follow').slice(-1), [{ on: false, why: 'stream' }]);
    assert.deepEqual(env.by('img-clear').map((d) => [d.why, d.phase]), [['user', 'done']]);
    assert.equal(ovOn(env, ov), false, '疊層不在');
  }
  {
    const env = limEnv();
    giga(env, { lefts: [52] });
    hideBall(env);
    await tabGo(env);
    assert.equal(live(env, SUBMIT).length, 1);
    await untilRound(env);
    arrow(env);
    assert.deepEqual(keptOf(env), [1]);
    env.endTrack();
    assert.deepEqual(env.by('img-clear').map((d) => [d.why, d.phase]), [['user', 'loading']], '等結果中的也收掉');
  }
  {
    const env = limEnv();
    await limFollow(env);
    const ov = ovOf(env);
    await untilRound(env);
    arrow(env);
    await untilRound(env);   // 這一輪比過、沒換：那一下算驗過
    env.endTrack();
    await pump(env, 60);
    assert.deepEqual(env.by('img-follow').slice(-1), [{ on: false, why: 'stream' }]);
    assert.deepEqual(env.by('img-clear'), []);
    assert.equal(ovOn(env, ov), true, '顯示中的留著');
  }
});

test('只拍閱讀器容器（審查 B2）：等結果中的紀錄按鍵被略過（kept）之後、下一輪比過之前退回 → 照舊路「使用者動了」收掉；下一輪比過沒換之後才退回的不收', async () => {
  for (const verified of [false, true]) {
    const env = limEnv();
    giga(env, { lefts: [52] });
    hideBall(env);
    await tabGo(env);
    assert.equal(live(env, SUBMIT).length, 1);
    await untilRound(env);
    arrow(env);
    assert.deepEqual(keptOf(env), [1]);
    if (verified) await untilRound(env);
    env.scr.silent = true;   // 之後一輪都比不成 → 看門狗退回
    for (let i = 0; i < 200 && !limDrops(env).length; i++) await pump(env, 1);
    assert.deepEqual(limDrops(env).map((d) => d.why), ['silent']);
    assert.deepEqual(env.by('img-clear').map((d) => [d.why, d.phase]), verified ? [] : [['user', 'loading']], `比過：${verified}`);
  }
});

test('只拍閱讀器容器（審查 B3）：一輪 ping 之後拍到舊頁 → 按鍵被略過（kept）並換頁 → 這一輪用那格舊頁判沒換 → 下一輪之前分享被停 → 那一輪不算驗過那一下，照舊路「使用者動了」收掉', async () => {
  const env = limEnv();
  const { cvs } = await limFollow(env);
  const ov = ovOf(env);
  await untilRound(env);
  const c0 = pingColor(env);
  for (let i = 0; i < 60 && pingColor(env) === c0; i++) await pump(env, 1, { frames: false });   // 下一輪開始、ping 了，影格還沒來
  assert.notEqual(pingColor(env), c0);
  env.vframe();               // 限制後的軌道拍到一格（晚於這一輪的 ping、內容是舊頁）
  env.t += 3;
  arrow(env);
  assert.deepEqual(keptOf(env), [1]);
  cvs[0].content = 'p52-next';
  env.t += 3;
  const n = limCrops(env).length;
  await pump(env, 1, { frames: false });   // 這一輪用那格舊頁完成、判沒換（顯示著）
  assert.ok(limCrops(env).length > n, '這一輪用那格舊頁判過');
  assert.equal(ovOn(env, ov), true);
  assert.deepEqual(judgesOf(env).slice(-1).map((d) => [d.same, d.changed]), [[1, 0]]);
  env.endTrack();
  await pump(env, 600);
  assert.deepEqual(env.by('img-follow').slice(-1), [{ on: false, why: 'stream' }]);
  assert.deepEqual(env.by('img-clear').map((d) => [d.why, d.phase]), [['user', 'done']]);
  assert.equal(ovOn(env, ov), false, '疊層不在');
});

// [22] 等同性：既有的分頁畫面與跟讀 tab 測試（tabTest 登記的）在有 RestrictionTarget 的環境下用參數再跑一輪——
// reject（建立一律被拒：每次都解除後照舊路，直到計次用完）、notarget（沒有合格的容器）、nofollow（限制 API 一切正常，只比全程沒開過跟讀的
// 那些：不給 RestrictionTarget 跑一輪時任何一個環境開過跟讀就略過）。
// 測試本身的斷言照舊要過；另外逐個環境比對軌跡（請求、拿掉時間與限制相關行與欄位的診斷、疊層、串流停了幾次）要和不給 RestrictionTarget 時相同
for (const variant of ['reject', 'notarget', 'nofollow']) {
  for (const { name, fn } of TAB_TESTS) {
    test(`只拍閱讀器容器 [22] 等同性（${variant}）：${name}`, async (t) => {
      TAB_TRACE.length = 0;
      await fn();
      const base = TAB_TRACE.splice(0);
      if (variant === 'nofollow' && base.some((env) => env.by('img-follow').some((d) => d.on === true))) { t.skip('開過跟讀'); return; }
      TAB_VARIANT = variant;
      try { await fn(); } finally { TAB_VARIANT = null; }
      const got = TAB_TRACE.splice(0);
      assert.equal(got.length, base.length);
      got.forEach((env, i) => {
        assert.deepEqual(traceOf(env), traceOf(base[i]), `第 ${i + 1} 個環境`);
        if (variant !== 'reject') assert.equal(env.lims.to.length, 0, '沒有呼叫 restrictTo');
        if (variant === 'nofollow') assert.equal(env.lims.from.length, 0);
      });
    });
  }
}
