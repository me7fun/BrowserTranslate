'use strict';
// 直播字幕（第八階段第 4 批）的腳本測試：純邏輯＋在 vm 裡給假的 DOM／GM／計時器／AudioContext／video.captureStream，
// 從 bootLoader() 進入（和真的一樣，所有模組都會啟動）。驗閒置零請求、手動開啟、上傳與取件交替、載入中不送音訊、
// standby 照送（伺服器靠 /chunk 重新載入）、佇列上限、字幕層、停止／暫停／換台／離開的清理、晚到的回應、錯誤處置。
// 假 DOM 驗不到真的 Twitch 播放器結構與直播標記：那些以真機為準。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SCRIPT = path.join(__dirname, '..', 'userscript', 'translate.user.js');
const SOURCE = fs.readFileSync(SCRIPT, 'utf8');
const us = require(SCRIPT);

const ORIGIN = 'http://127.0.0.1:9123';
const SECRET = 'cd'.repeat(32);
const HOST_ID = 'yakuru-live';
const START = '/translate/live/start';
const CHUNK = '/translate/live/chunk';
const POLL = '/translate/live/poll';
const STOP = '/translate/live/stop';
const SID = 'a1'.repeat(16);
const SID2 = 'b2'.repeat(16);
const LANGS = ['zh-TW', 'en', 'ja'];

// ===========================================================================
// 純邏輯
// ===========================================================================

test('twitchChannelOf：只認 www／m.twitch.tv/<頻道>（小寫）；VOD、剪輯、目錄、首頁、保留路徑、其他網域、http 都不算', () => {
  for (const [href, ch] of [['https://www.twitch.tv/SomeOne', 'someone'], ['https://www.twitch.tv/some_one/', 'some_one'],
    ['https://m.twitch.tv/abc?x=1', 'abc'], ['https://twitch.tv/abc#chat', 'abc']]) assert.equal(us.twitchChannelOf(href), ch, href);
  for (const href of ['https://www.twitch.tv/', 'https://www.twitch.tv/videos/123', 'https://www.twitch.tv/abc/clip/Xyz', 'https://www.twitch.tv/directory',
    'https://www.twitch.tv/directory/category/x', 'https://www.twitch.tv/settings', 'https://www.twitch.tv/search?term=a', 'https://www.twitch.tv/abc/videos',
    'https://www.twitch.tv/popout/abc/chat', 'https://www.twitch.tv/downloads', 'https://www.twitch.tv/a', 'https://clips.twitch.tv/abc',
    'http://www.twitch.tv/abc', 'https://www.twitch.tv.evil.com/abc', 'https://example.com/abc', '', null]) {
    assert.equal(us.twitchChannelOf(href), '', String(href));
  }
});

// Twitch 錄影與精華片段（plans/yakuru-twitch-vod.md 包 1）
const TW_SLUG = 'Abc_dEf-123_XyZ-abcdefghijklmnopqrstuvwxyzABCDEFGHIJ-xy_9';   // 實例長度 57、含 - 與 _、大小寫混合
test('twitchRouteOf：頻道頁的 id 和 twitchChannelOf 逐字相同；/videos/<數字>（www／m／無前綴、?t=、#、結尾斜線）→ twitch:v:<數字>；精華片段兩種網址同一個 id、保留大小寫；其他都是 null', () => {
  assert.equal(TW_SLUG.length, 57);
  for (const href of ['https://www.twitch.tv/SomeOne', 'https://www.twitch.tv/some_one/', 'https://m.twitch.tv/abc?x=1', 'https://twitch.tv/abc#chat']) {
    assert.deepEqual({ ...us.twitchRouteOf(href) }, { kind: 'channel', id: us.twitchChannelOf(href) }, href);
  }
  for (const href of ['https://www.twitch.tv/videos/2345678901', 'https://m.twitch.tv/videos/2345678901', 'https://twitch.tv/videos/2345678901',
    'https://www.twitch.tv/videos/2345678901?t=1h2m3s', 'https://www.twitch.tv/videos/2345678901#x', 'https://www.twitch.tv/videos/2345678901/']) {
    assert.deepEqual({ ...us.twitchRouteOf(href) }, { kind: 'video', id: 'twitch:v:2345678901' }, href);
  }
  for (const href of [`https://www.twitch.tv/somechan/clip/${TW_SLUG}`, `https://m.twitch.tv/SomeChan/clip/${TW_SLUG}?filter=clips`, `https://twitch.tv/somechan/clip/${TW_SLUG}/`,
    `https://www.twitch.tv/somechan/clip/${TW_SLUG}#t`, `https://clips.twitch.tv/${TW_SLUG}`, `https://clips.twitch.tv/${TW_SLUG}?tt_medium=x`]) {
    assert.deepEqual({ ...us.twitchRouteOf(href) }, { kind: 'clip', id: `twitch:clip:${TW_SLUG}` }, href);
  }
  assert.notEqual(us.twitchRouteOf('https://clips.twitch.tv/AbcD').id, us.twitchRouteOf('https://clips.twitch.tv/abcd').id, '保留大小寫');
  for (const href of ['https://www.twitch.tv/', 'https://www.twitch.tv/videos', 'https://www.twitch.tv/videos/', 'https://www.twitch.tv/videos/abc',
    'https://www.twitch.tv/videos/1234567890123', 'https://www.twitch.tv/somechan/videos', 'https://www.twitch.tv/somechan/clips', 'https://www.twitch.tv/somechan/clip/',
    'https://www.twitch.tv/directory', 'https://www.twitch.tv/directory/clip/abc', 'https://player.twitch.tv/?video=123', 'https://player.twitch.tv/?clip=abc',
    'https://clips.twitch.tv/embed?clip=abc', 'https://clips.twitch.tv/create', 'https://clips.twitch.tv/', 'https://www.twitch.tv/somechan/v/123',
    'http://www.twitch.tv/videos/123', 'http://clips.twitch.tv/abc', 'https://www.twitch.tv.evil.com/videos/123', 'https://evil.com/www.twitch.tv/videos/123',
    'https://example.com/videos/123', `https://www.twitch.tv/somechan/clip/${'a'.repeat(101)}`, '', null, undefined]) {
    assert.equal(us.twitchRouteOf(href), null, String(href));
  }
});

test('twitchIsLive：要有直播標記、影片已載入、沒結束，且 duration 不是有限值或大到不像錄影（修訂 12；條件以真機為準）', () => {
  const live = { badge: true, ready: true, ended: false, duration: Infinity };
  assert.equal(us.twitchIsLive(live), true);
  assert.equal(us.twitchIsLive({ ...live, duration: 2 ** 30 }), true, 'MSE 給的超大 duration');
  assert.equal(us.twitchIsLive({ ...live, badge: false }), false, '離線頻道（沒有直播標記）');
  assert.equal(us.twitchIsLive({ ...live, duration: 3600 }), false, '有限長度＝錄影／重播');
  assert.equal(us.twitchIsLive({ ...live, ready: false }), false, '還沒載入（預覽播放器）');
  assert.equal(us.twitchIsLive({ ...live, ended: true }), false, '同網址直播結束');
  assert.equal(us.twitchIsLive(null), false);
});

test('liveBlockOf／liveSettingsView／liveCacheView：沒有 live 區塊＝不知道（預設值）；逐欄驗證；快照帶 live 區塊、不含通行碼與 pythonPath；0.14.1 原文顯示看 general.displayMode、不看 live.bilingual', () => {
  assert.equal(us.liveBlockOf({ general: {} }), null);
  assert.deepEqual(us.liveBlockOf({ live: { enabled: false, displayLines: 2, bilingual: false, shortcut: 'off', pythonPath: 'C:/x', whisperModel: 'small' } }),
    { enabled: false, displayLines: 2, shortcut: 'off' });
  assert.deepEqual(us.liveBlockOf({ live: { enabled: 'x', displayLines: 5, bilingual: 1, shortcut: 'Alt+X' } }), { enabled: true, displayLines: 3, shortcut: 'Alt+L' });
  assert.equal(us.liveBlockOf({ live: { displayLines: 0 } }).displayLines, 3);
  const v = us.liveSettingsView({ general: { targetLang: 'ja', disabledSites: ['a.com'] }, live: { displayLines: 4 } });
  assert.deepEqual(v, { known: true, targetLang: 'ja', uiLang: '', displayMode: 'dual', disabledSites: ['a.com'], enabled: true, displayLines: 4, shortcut: 'Alt+L',
    translation: { fontPercent: 100, color: '#ffffff', bgOpacity: 60 }, source: { fontPercent: 80, color: '#d0d0d0', bgOpacity: 60 } });
  assert.equal(us.liveSettingsView({ general: { displayMode: 'translation' }, live: { bilingual: true } }).displayMode, 'translation');
  assert.equal(us.liveSettingsView({ general: { displayMode: 'dual' }, live: { bilingual: false } }).displayMode, 'dual');
  assert.equal(us.liveSettingsView({ general: { displayMode: 'x' }, live: {} }).displayMode, 'dual', '不認得的值＝雙語對照');
  assert.equal(us.liveSettingsView({}).known, false);
  const s = { token: SECRET, general: { targetLang: 'en', displayMode: 'translation' }, live: { enabled: true, displayLines: 1, bilingual: false, shortcut: 'Alt+Shift+L', pythonPath: 'C:/py' } };
  const cache = us.settingsCacheFrom(s);
  assert.deepEqual(cache.live, { enabled: true, displayLines: 1, shortcut: 'Alt+Shift+L' });
  assert.equal(us.liveCacheView(JSON.stringify(cache)).displayMode, 'translation', '快照讀回也帶閱讀方式');
  assert.ok(!JSON.stringify(cache).includes(SECRET) && !JSON.stringify(cache).includes('C:/py'));
  assert.deepEqual(us.liveCacheView(JSON.stringify(cache)), us.liveSettingsView(s));
  assert.equal(us.settingsCacheFrom({ general: {} }).live, null);
  for (const bad of [undefined, '', 'x', '{"schema":2,"live":{}}']) assert.equal(us.liveCacheView(bad).known, false, String(bad));
});

test('直播字幕外觀跟影片字幕共用（A132，plans/yakuru-live-sub-style.md）：liveSettingsView 帶出逐欄驗證過的 subtitles.translation／source；沒有 subtitles（舊伺服器）＝預設 100／80／60；live.fontPercent 不再讀、快照也不再帶', () => {
  const tr = { fontPercent: 150, color: '#FFCC00', bgOpacity: 30 };
  const so = { fontPercent: 60, color: '#00ffcc', bgOpacity: 0 };
  const v = us.liveSettingsView({ subtitles: { translation: tr, source: so }, live: { fontPercent: 200 } });
  assert.deepEqual([v.translation, v.source], [{ ...tr, color: '#ffcc00' }, so]);
  assert.equal('fontPercent' in v, false, 'live.fontPercent 不再讀');
  const def = us.liveSettingsView({ live: {} });
  assert.deepEqual([def.translation, def.source], [{ fontPercent: 100, color: '#ffffff', bgOpacity: 60 }, { fontPercent: 80, color: '#d0d0d0', bgOpacity: 60 }], '沒有 subtitles＝原本的直播預設外觀');
  const bad = us.liveSettingsView({ subtitles: { translation: { fontPercent: 300, color: 'red', bgOpacity: -1 } }, live: {} });
  assert.deepEqual(bad.translation, { fontPercent: 100, color: '#ffffff', bgOpacity: 60 }, '壞值逐欄退回預設');
  assert.equal(us.liveBlockOf({ live: { fontPercent: 150 } }).fontPercent, undefined);
  assert.equal('fontPercent' in us.settingsCacheFrom({ live: { fontPercent: 70 } }).live, false, '快照的 live 區塊不帶');
  assert.deepEqual(us.liveSettingsView({}).translation, def.translation, '不知道 live 區塊也有預設外觀');
});

test('matchLiveShortcut：看 code 與四個修飾鍵完全相同；off 與清單外的值永遠不中', () => {
  const ev = (o) => ({ code: 'KeyL', altKey: false, ctrlKey: false, shiftKey: false, metaKey: false, ...o });
  assert.equal(us.matchLiveShortcut(ev({ altKey: true }), 'Alt+L'), true);
  assert.equal(us.matchLiveShortcut(ev({ altKey: true, shiftKey: true }), 'Alt+L'), false);
  assert.equal(us.matchLiveShortcut(ev({ altKey: true, shiftKey: true }), 'Alt+Shift+L'), true);
  assert.equal(us.matchLiveShortcut(ev({ altKey: true, ctrlKey: true }), 'Alt+L'), false);
  assert.equal(us.matchLiveShortcut(ev({ altKey: true, metaKey: true }), 'Alt+L'), false);
  assert.equal(us.matchLiveShortcut(ev({ altKey: true, code: 'KeyK' }), 'Alt+L'), false);
  assert.equal(us.matchLiveShortcut(ev({ altKey: true }), 'off'), false);
  assert.equal(us.matchLiveShortcut(ev({ altKey: true }), 'Alt+W'), false);
  assert.equal(us.matchLiveShortcut(null, 'Alt+L'), false);
});

const decodePcm = (b64) => { const b = Buffer.from(b64, 'base64'); const out = []; for (let i = 0; i < b.length; i += 2) out.push(b.readInt16LE(i)); return out; };

test('createLiveChunker：48 kHz 每 3 點平均降到 16 kHz、每 8000 樣本（0.5 秒）一塊、餘數留到下一次；16-bit LE base64', () => {
  const c = us.createLiveChunker(48000);
  const blocks = [];
  // 4096 一塊（ScriptProcessor 的大小），直流 0.5：每塊算出來都要是同一個值，且總樣本數不掉
  for (let i = 0; i < 12; i++) blocks.push(...c.push(new Float32Array(4096).fill(0.5)));
  assert.equal(blocks.length, 2, '12×4096÷3＝16384 → 兩塊（8000＋8000），剩 384 留著');
  for (const b of blocks) {
    const s = decodePcm(b.pcmBase64);
    assert.equal(s.length, 8000);
    assert.ok(s.every((x) => x === s[0]));
    assert.equal(Buffer.from(b.pcmBase64, 'base64').length, 16000);
  }
  // 平均：交錯 1／0 → 每 3 點平均 2/3 或 1/3（不會是原本的 1 或 0）
  const c2 = us.createLiveChunker(48000);
  const alt = new Float32Array(24000).map((_, i) => (i % 2 ? 0 : 0.03));
  const [b] = c2.push(alt);
  const vals = new Set(decodePcm(b.pcmBase64));
  assert.ok(vals.size <= 2);
  // 44.1 kHz：長度依比例
  const c3 = us.createLiveChunker(44100);
  assert.equal(c3.push(new Float32Array(22050)).length, 1, '0.5 秒 44.1 kHz → 一塊');
});

test('createLiveChunker：受限增益——小聲放大到約 0.9（最多 20 倍）、大聲不爆音、靜音安全；增益看最近 3 秒的峰值', () => {
  const quiet = us.createLiveChunker(16000).push(new Float32Array(8000).map((_, i) => 0.09 * Math.sin(i / 5)))[0];
  assert.ok(Math.abs(quiet.gain - 10) < 0.2, String(quiet.gain));
  const qmax = Math.max(...decodePcm(quiet.pcmBase64).map(Math.abs));
  assert.ok(qmax > 28000 && qmax <= 32767, String(qmax));
  const tiny = us.createLiveChunker(16000).push(new Float32Array(8000).fill(0.001))[0];
  assert.equal(tiny.gain, 20, '上限 20 倍');
  assert.ok(decodePcm(tiny.pcmBase64).every((x) => Math.abs(x - 655) <= 1));
  const silent = us.createLiveChunker(16000).push(new Float32Array(8000))[0];
  assert.equal(silent.gain, 20);
  assert.ok(decodePcm(silent.pcmBase64).every((x) => x === 0));
  const loud = us.createLiveChunker(16000).push(new Float32Array(8000).fill(1.5))[0];
  assert.ok(decodePcm(loud.pcmBase64).every((x) => x <= 32767 && x >= 29000));
  // 一塊大聲之後接小聲：3 秒（6 塊）內仍用大聲的峰值，不會把小聲突然放大
  const c = us.createLiveChunker(16000);
  c.push(new Float32Array(8000).fill(0.9));
  const after = c.push(new Float32Array(8000).fill(0.01))[0];
  assert.ok(after.gain <= 1.01, String(after.gain));
  for (let i = 0; i < 6; i++) c.push(new Float32Array(8000).fill(0.01));
  assert.equal(c.push(new Float32Array(8000).fill(0.01))[0].gain, 20, '超過 3 秒後大聲的那塊不算了');
});

// ---- YouTube 一般影片（plans/imt-lite-vod-speech.md 包 4、修訂 1 的 R2／R4）：純邏輯 ----
const near = (a, b, eps = 1e-6) => Math.abs(a - b) < eps;

test('一般影片 分塊器：給了時間（回呼結尾的影片時間與倍速）→ 每塊帶 t0（第一個樣本的影片時間）、rate、t1；跨回呼的塊用前一個回呼的時間；沒給時間 → 塊和以前一樣只有 pcmBase64、gain', () => {
  const c = us.createLiveChunker(48000);
  const cb = 4096 / 48000;
  let t = 10;
  const out = [];
  for (let i = 0; i < 12; i++) { t += cb; out.push(...c.push(new Float32Array(4096).fill(0.1), { end: t, rate: 1 })); }
  assert.equal(out.length, 2);
  assert.ok(near(out[0].t0, 10), String(out[0].t0));
  assert.ok(near(out[0].t1, 10.5));
  assert.ok(near(out[1].t0, 10.5), '第二塊從第一塊結尾接著（第 6 個回呼的中間）');
  assert.equal(out[0].rate, 1);
  // 倍速 1.5：每個回呼前進 cb×1.5，0.5 秒的塊涵蓋 0.75 秒影片
  const f = us.createLiveChunker(48000);
  t = 100;
  const fast = [];
  for (let i = 0; i < 6; i++) { t += cb * 1.5; fast.push(...f.push(new Float32Array(4096).fill(0.1), { end: t, rate: 1.5 })); }
  assert.equal(fast.length, 1);
  assert.ok(near(fast[0].t0, 100) && near(fast[0].t1, 100.75) && fast[0].rate === 1.5, JSON.stringify(fast[0]));
  const plain = us.createLiveChunker(48000).push(new Float32Array(24000).fill(0.1));
  assert.deepEqual(Object.keys(plain[0]).sort(), ['gain', 'pcmBase64']);
});

test('一般影片 分塊器：drain() 把累積到一半的樣本當成一塊短塊交出（至少 10 ms＝160 個 16 kHz 樣本，不到就丟掉）；reset() 丟掉殘留、下一塊重新起算時間', () => {
  const c = us.createLiveChunker(48000);
  c.push(new Float32Array(4096).fill(0.1), { end: 5 + 4096 / 48000, rate: 1 });
  const d = c.drain();
  assert.equal(decodePcm(d.pcmBase64).length, 1365, '4096÷3 取整');
  assert.ok(near(d.t0, 5) && near(d.t1, 5 + 1365 / 16000));
  assert.equal(c.drain(), null, '已經交出去了');
  c.push(new Float32Array(300).fill(0.1), { end: 7, rate: 1 });
  assert.equal(c.drain(), null, '100 個樣本（6 ms）不到 10 ms：丟掉');
  c.push(new Float32Array(4000).fill(0.1), { end: 9, rate: 1 });
  c.reset();
  const after = c.push(new Float32Array(24000).fill(0.1), { end: 20.5, rate: 1 });
  assert.equal(after.length, 1);
  assert.ok(near(after[0].t0, 20), 'reset 之後不沿用舊的殘留與時間');
});

test('一般影片 vodSpanToMedia：塊內毫秒 × 那一塊的倍速 ＋ 那一塊的 t0；跨塊；倍速 1.5；塊不在紀錄裡 → null', () => {
  const log = { 3: { t0: 60, rate: 1, seg: 1 }, 4: { t0: 60.5, rate: 1, seg: 1 }, 9: { t0: 200, rate: 1.5, seg: 2 } };
  assert.deepEqual(us.vodSpanToMedia({ startSeq: 3, startMs: 120, endSeq: 4, endMs: 300 }, log), { start: 60.12, end: 60.8 });
  const f = us.vodSpanToMedia({ startSeq: 9, startMs: 100, endSeq: 9, endMs: 500 }, log);
  assert.ok(near(f.start, 200.15) && near(f.end, 200.75), JSON.stringify(f));
  assert.equal(us.vodSpanToMedia({ startSeq: 2, startMs: 0, endSeq: 3, endMs: 0 }, log), null);
  assert.equal(us.vodSpanToMedia({ startSeq: 3, startMs: 0, endSeq: 5, endMs: 0 }, log), null);
  assert.equal(us.vodSpanToMedia(null, log), null);
});

test('一般影片 區間集合：加入相鄰的併成一段；縫小於半塊（0.25 秒）視為相連、大於就分開；移除中間一段變兩段；has 的邊界 a ≤ t < b', () => {
  const { vodRangesAdd: add, vodRangesRemove: rm, vodRangesHas: has } = us;
  let r = add([], 10, 20);
  r = add(r, 20, 25);
  assert.deepEqual(r, [[10, 25]]);
  r = add(r, 25.2, 30);
  assert.deepEqual(r, [[10, 30]], '0.2 秒的縫：相連');
  r = add(r, 30.5, 40);
  assert.deepEqual(r, [[10, 30], [30.5, 40]], '0.5 秒的縫：分開');
  r = add(r, 5, 6);
  assert.deepEqual(r, [[5, 6], [10, 30], [30.5, 40]], '依起點排序');
  assert.deepEqual(add(r, 29, 31), [[5, 6], [10, 40]], '跨兩段：全部併起來');
  r = rm(r, 12, 18);
  assert.deepEqual(r, [[5, 6], [10, 12], [18, 30], [30.5, 40]]);
  assert.deepEqual(rm(r, 0, 100), []);
  assert.equal(has(r, 10), true);
  assert.equal(has(r, 12), false, '結尾不含');
  assert.equal(has(r, 11.999), true);
  assert.equal(has(r, 4.99), false);
  assert.deepEqual(add([[1, 2]], 3, 3), [[1, 2]], '空區間不加');
});

test('一般影片 vodCuesAt：start ≤ t < end＋2 秒；最多 max 句（留最晚開始的）；依開始時間排序', () => {
  const cues = [{ start: 10, end: 12, dst: 'b' }, { start: 5, end: 9, dst: 'a' }, { start: 11, end: 13, dst: 'c' }, { start: 20, end: 22, dst: 'd' }];
  assert.deepEqual(us.vodCuesAt(cues, 11.5, 3).map((c) => c.dst), ['b', 'c'], 'a 在 9＋2＝11 之後不顯示');
  assert.deepEqual(us.vodCuesAt(cues, 10.9, 3).map((c) => c.dst), ['a', 'b'], '句尾後 2 秒內照樣顯示（a 到 9＋2＝11）');
  assert.deepEqual(us.vodCuesAt(cues, 11, 3).map((c) => c.dst), ['b', 'c'], '11＝a 的 end＋2：不含');
  assert.deepEqual(us.vodCuesAt(cues, 11.5, 1).map((c) => c.dst), ['c'], '最多 1 句：留最晚開始的');
  assert.deepEqual(us.vodCuesAt(cues, 9.99, 3).map((c) => c.dst), ['a']);
  assert.deepEqual(us.vodCuesAt(cues, 4.99, 3), []);
});

test('一般影片 vodSettle（R2）：settled 位置之前的「等結果」塊整塊搬到已定案；位置落在一塊中間 → 搬前半、留後半；之後的不動', () => {
  const chunks = [{ seq: 0, t0: 10, t1: 10.5, rate: 1 }, { seq: 1, t0: 10.5, t1: 11, rate: 1 }, { seq: 2, t0: 11, t1: 11.75, rate: 1.5 }];
  const r = us.vodSettle(chunks, { seq: 2, ms: 200 });
  assert.deepEqual(r.moved.map((m) => m.map((x) => Math.round(x * 1000) / 1000)), [[10, 10.5], [10.5, 11], [11, 11.3]]);
  assert.equal(r.chunks.length, 1);
  assert.ok(r.chunks[0].t0 === 11 && near(r.chunks[0].done, 11.3) && r.chunks[0].t1 === 11.75, '留下後半：定案到哪另外記，t0 不改');
  assert.deepEqual(us.vodSettle(chunks, { seq: 0, ms: 0 }).moved, []);
  assert.equal(us.vodSettle(chunks, { seq: 5, ms: 0 }).chunks.length, 0);
});

test('一般影片 vodSettle（Codex 審 diff #1）：同一個 settled 連送幾次結果都和送一次相同（冪等、不改寫換算用的 t0）；同一塊內前進只多定案新的那一截；跨塊前進；倍速 1.5；較舊的 settled 晚到不倒退；輸入不被改動', () => {
  const r3 = (xs) => xs.map((m) => m.map((x) => Math.round(x * 1000) / 1000));
  const one = [{ seq: 0, t0: 10, t1: 10.5, rate: 1 }];
  const frozen = JSON.stringify(one);
  let s = us.vodSettle(one, { seq: 0, ms: 200 });
  assert.deepEqual(r3(s.moved), [[10, 10.2]]);
  const all = [...s.moved];
  for (let i = 0; i < 3; i++) { s = us.vodSettle(s.chunks, { seq: 0, ms: 200 }); all.push(...s.moved); }
  assert.deepEqual(r3(all), [[10, 10.2]], '重複收到同一個位置：不再多定案');
  assert.equal(s.chunks[0].t0, 10, '換算用的 t0 不改寫');
  assert.equal(JSON.stringify(one), frozen, '輸入不被改動');
  s = us.vodSettle(s.chunks, { seq: 0, ms: 350 });
  assert.deepEqual(r3(s.moved), [[10.2, 10.35]], '同一塊內前進：只多 10.2–10.35');
  const back = us.vodSettle(s.chunks, { seq: 0, ms: 200 });
  assert.deepEqual([back.moved, back.chunks.length], [[], 1], '較舊的 settled 晚到：不倒退');
  const two = [{ seq: 0, t0: 10, t1: 10.5, rate: 1 }, { seq: 1, t0: 10.5, t1: 11, rate: 1 }];
  let t = us.vodSettle(two, { seq: 0, ms: 200 });
  t = us.vodSettle(t.chunks, { seq: 1, ms: 100 });
  assert.deepEqual(r3(t.moved), [[10.2, 10.5], [10.5, 10.6]], '跨塊前進');
  assert.deepEqual(us.vodSettle(t.chunks, { seq: 0, ms: 400 }).moved, [], '較舊一塊的 settled 晚到：不出錯、不倒退');
  const fast = [{ seq: 4, t0: 20, t1: 20.75, rate: 1.5 }];
  let f = us.vodSettle(fast, { seq: 4, ms: 200 });
  assert.deepEqual(r3(f.moved), [[20, 20.3]]);
  f = us.vodSettle(f.chunks, { seq: 4, ms: 200 });
  assert.deepEqual(f.moved, []);
  f = us.vodSettle(f.chunks, { seq: 4, ms: 400 });
  assert.deepEqual(r3(f.moved), [[20.3, 20.6]], '倍速 1.5：塊內毫秒×1.5');
});

test('一般影片 字幕庫（R4）：加入的句子依開始時間可查；和舊句大半重疊（重新辨識同一段）→ 取代舊句；超過上限淘汰最早加入的，已定案範圍同步扣掉「它的起點到同一段裡下一句還留著的句子的起點」（沒有下一句到範圍結尾）', () => {
  let st = { cues: [], done: [[0, 100]], n: 0 };
  const cue = (start, end, dst) => ({ start, end, src: '', dst, lang: 'ja' });
  st = us.vodStoreAdd(st, cue(10, 12, 'a'), 3);
  st = us.vodStoreAdd(st, cue(20, 22, 'b'), 3);
  st = us.vodStoreAdd(st, cue(5, 7, 'c'), 3);
  assert.deepEqual(st.cues.map((c) => c.dst).sort(), ['a', 'b', 'c']);
  st = us.vodStoreAdd(st, cue(10.2, 12.1, 'a2'), 3);
  assert.deepEqual(st.cues.map((c) => c.dst).sort(), ['a2', 'b', 'c'], '同一段重新辨識：取代');
  assert.deepEqual(st.done, [[0, 100]]);
  st = us.vodStoreAdd(st, cue(30, 32, 'd'), 3);   // 超過 3 句：最早加入的 b（a 已被 a2 取代）被淘汰
  assert.deepEqual(st.cues.map((c) => c.dst).sort(), ['a2', 'c', 'd']);
  assert.deepEqual(st.done, [[0, 20], [30, 100]], 'b 的起點 20 到下一句 d 的起點 30 撤回');
  st = us.vodStoreAdd(st, cue(40, 42, 'e'), 3);   // 淘汰 c：5 到下一句 a2 的起點 10.2
  assert.deepEqual(st.done, [[0, 5], [10.2, 20], [30, 100]]);
  let tail = { cues: [], done: [[0, 50]], n: 0 };
  tail = us.vodStoreAdd(tail, cue(40, 42, 'x'), 1);
  tail = us.vodStoreAdd(tail, cue(60, 62, 'y'), 1);   // 淘汰 x：同一段（0–50）裡沒有下一句 → 撤回到範圍結尾
  assert.deepEqual(tail.done, [[0, 40]]);
  assert.equal(us.VOD_STORE_MAX, 5000);
});

test('一般影片 livePollView：項目的 span 四個非負整數才帶、不合法只丟這個欄位；settled／flushed 合法才帶；暫定的 startSeq；舊回應（沒有這些欄位）形狀照舊', () => {
  const span = { startSeq: 1, startMs: 20, endSeq: 3, endMs: 500 };
  const v = us.livePollView({ state: 'ready', cursor: 2, settled: { seq: 4, ms: 0 }, flushed: 3, interimRev: 1,
    interim: { uttId: 2, src: 'あ', dst: '', lang: 'ja', audioMs: 1, whisperMs: 1, startSeq: 5 },
    items: [{ id: 1, src: 'a', dst: 'b', lang: 'ja', skipped: false, error: null, span }, { id: 2, src: 'a', dst: 'b', lang: 'ja', skipped: false, error: null, span: { ...span, startMs: -1 } }] });
  assert.deepEqual(v.items[0].span, span);
  assert.ok(!('span' in v.items[1]), '不合法：只丟這個欄位');
  assert.equal(v.items.length, 2);
  assert.deepEqual([v.settled, v.flushed, v.interim.startSeq], [{ seq: 4, ms: 0 }, 3, 5]);
  const bad = us.livePollView({ state: 'ready', cursor: 0, items: [], settled: { seq: -1, ms: 0 }, flushed: 'x' });
  assert.deepEqual(Object.keys(bad).sort(), ['cursor', 'errorCode', 'items', 'state']);
  const old = us.livePollView({ state: 'ready', cursor: 1, items: [{ id: 1, src: 'a', dst: 'b', lang: 'ja', skipped: false, error: null }] });
  assert.deepEqual(Object.keys(old).sort(), ['cursor', 'errorCode', 'items', 'state']);
  assert.deepEqual(Object.keys(old.items[0]).sort(), ['dst', 'error', 'id', 'lang', 'reason', 'skipped', 'src']);
});

test('一般影片：具名常數（擷取延遲先用 0、相連縫 0.25 秒、句尾後保留 2 秒、上限 5000 句、最短塊 10 ms、閒時長輪詢 1500 ms、倍速提示門檻 1.5）', () => {
  assert.deepEqual([us.VOD_CAPTURE_LAG_S, us.VOD_JOIN_GAP_S, us.VOD_CUE_HOLD_S, us.VOD_STORE_MAX, us.VOD_MIN_CHUNK_SAMPLES, us.VOD_IDLE_WAIT_MS, us.VOD_FAST_RATE],
    [0, 0.25, 2, 5000, 160, 1500, 1.5]);
});

test('livePollView／liveLinesAfter：形狀不對回 null；只顯示有譯文、沒略過、沒錯誤的句子；最多 N 句、最新在後；超過 15 秒的舊句拿掉', () => {
  const j = { state: 'ready', errorCode: null, cursor: 3, droppedMs: 0, items: [
    { id: 1, src: 'こんにちは', dst: '你好', lang: 'ja', skipped: false, error: null, audioMs: 900, extra: 1 },
    { id: 2, src: 'えー', dst: '', lang: 'ja', skipped: true, error: null },
    { id: 3, src: 'x', dst: '', lang: 'ja', skipped: false, error: 'LIVE_DROPPED' }] };
  const v = us.livePollView(j);
  assert.equal(v.state, 'ready');
  assert.equal(v.cursor, 3);
  assert.deepEqual(v.items[0], { id: 1, src: 'こんにちは', dst: '你好', lang: 'ja', skipped: false, error: '', reason: '' });
  for (const bad of [null, [], { state: 'ready', cursor: 1 }, { state: 'ready', cursor: '1', items: [] }, { state: 1, cursor: 1, items: [] }, { state: 'ready', cursor: 1, items: [{ id: 'x' }] }]) {
    assert.equal(us.livePollView(bad), null, JSON.stringify(bad));
  }
  let lines = us.liveLinesAfter([], v.items, 3, 1000);
  assert.deepEqual(lines, [{ src: 'こんにちは', dst: '你好', lang: 'ja', at: 1000 }]);
  const more = [2, 3, 4].map((n) => ({ id: n + 10, src: `s${n}`, dst: `d${n}`, lang: 'en', skipped: false, error: '' }));
  lines = us.liveLinesAfter(lines, more, 3, 2000);
  assert.deepEqual(lines.map((l) => l.dst), ['d2', 'd3', 'd4']);
  assert.deepEqual(us.liveLinesAfter(lines, [], 2, 2000).map((l) => l.dst), ['d3', 'd4']);
  assert.deepEqual(us.liveLinesAfter(lines, [], 3, 2000 + 15001), [], '15 秒沒新句子就清掉');
});

test('0.11.1 livePollView／liveLinesAfter：原文已是目標語言的略過（reason target-lang）顯示一行（原文當主行、沒有小字原文）；雜訊略過照舊不顯示', () => {
  const v = us.livePollView({ state: 'ready', cursor: 3, items: [
    { id: 1, src: '大家好', dst: '', lang: 'zh', skipped: true, error: null, reason: 'target-lang' },
    { id: 2, src: 'えー', dst: '', lang: 'ja', skipped: true, error: null, reason: 'noise' },
    { id: 3, src: 'えー', dst: '', lang: 'ja', skipped: true, error: null },
    { id: 4, src: '   ', dst: '', lang: 'zh', skipped: true, error: null, reason: 'target-lang' }] });
  assert.equal(v.items[0].reason, 'target-lang');
  assert.equal(v.items[2].reason, '');
  assert.deepEqual(us.liveLinesAfter([], v.items, 3, 5), [{ src: '', dst: '大家好', lang: 'zh', at: 5 }]);
});

test('0.11.1 去重：譯文與原文去掉空白與標點後完全相同 → 一行（譯文當主行、沒有小字原文）；繁簡不同、真的翻了 → 照舊兩行', () => {
  const it = (id, src, dst) => ({ id, src, dst, lang: 'zh', skipped: false, error: '', reason: '' });
  const lines = us.liveLinesAfter([], [
    it(1, '大家好 歡迎來到直播', '大家好，歡迎來到直播！'),
    it(2, 'OK, let\'s go', 'OK let\'s go.'),
    it(3, '欢迎来到直播', '歡迎來到直播'),
    it(4, 'こんにちは', '你好')], 4, 9);
  assert.deepEqual(lines.map((l) => [l.src, l.dst]), [
    ['', '大家好，歡迎來到直播！'], ['', 'OK let\'s go.'], ['欢迎来到直播', '歡迎來到直播'], ['こんにちは', '你好']]);
});

test('0.11.1 去重只去掉句首句尾與詞之間的標點／空白：數字裡的小數點、千分位保留（2.5 和 25 不同、1,000 和 1000 不同）', () => {
  const it = (id, src, dst) => ({ id, src, dst, lang: 'zh', skipped: false, error: '', reason: '' });
  const lines = us.liveLinesAfter([], [
    it(1, '價格是 2.5 元', '價格是25元'),
    it(2, '價格是2.5元', '價格是 2.5 元。'),
    it(3, '有 1,000 人', '有1000人'),
    it(4, '有1,000人！', '有 1,000 人'),
    it(5, '版本 3.11', '版本 311')], 5, 1);
  assert.deepEqual(lines.map((l) => l.src === ''), [false, true, false, true, false]);
});

test('0.11.2 步驟1 liveLangsOf：頻道標籤 → 語言代碼（中日英韓粵、大小寫與全形括號、空白）；認不出的忽略、去重、最多 3 個；不是陣列回 []', () => {
  assert.deepEqual(us.liveLangsOf(['中文', 'Just Chatting', 'English']), ['zh', 'en']);
  assert.deepEqual(us.liveLangsOf(['Chinese', '中文', '華語', '國語', '普通话', '中文（繁體）', '繁體中文']), ['zh']);
  assert.deepEqual(us.liveLangsOf(['粵語', 'Cantonese']), ['yue']);
  assert.deepEqual(us.liveLangsOf(['日本語', 'japanese', '日文']), ['ja']);
  assert.deepEqual(us.liveLangsOf(['한국어', 'KOREAN', '韓文']), ['ko']);
  assert.deepEqual(us.liveLangsOf(['中文', '日本語', 'English', '한국어', '粵語']), ['zh', 'ja', 'en'], '最多 3 個');
  assert.deepEqual(us.liveLangsOf([' English ', '中文 (繁體)']), ['en', 'zh']);
  assert.deepEqual(us.liveLangsOf(['Gaming', 'VTuber', '中文字幕', 'Englishman', '']), []);
  assert.deepEqual(us.liveLangsOf(null), []);
  assert.deepEqual(us.liveLangsOf('中文'), []);
});

test('0.11.2 修訂2 近似重複：原文 zh、目標中文時，潤飾一字＋標點 → 一行；小數不同、否定字數不同、短字串（< 4 字）不完全相同 → 兩行；日→中高重疊、目標不是中文 → 不套用；短字串完全相同照舊一行', () => {
  const it = (id, src, dst, lang = 'zh') => ({ id, src, dst, lang, skipped: false, error: '', reason: '' });
  const two = (items, target = 'zh-TW') => us.liveLinesAfter([], items, 9, 1, target).map((l) => l.src !== '');
  assert.deepEqual(two([
    it(1, '我們今天就來玩這個遊戲啊', '我們今天就來玩這個遊戲！'),
    it(2, '嗯 我們今天要打王了', '我們今天要打王了。'),
    it(3, '價格是2.5元左右吧', '價格是25元左右吧'),
    it(4, '我有去過那邊的店', '我沒有去過那邊的店'),
    it(5, '好啊', '好'),
    it(6, '好！', '好'),
    it(7, '东京大学医学部附属病院', '東京大學醫學部附屬醫院', 'ja'),
    it(8, '東京大學醫學部附屬病院', '東京大學醫學部附屬醫院', 'ja'),
    it(9, '欢迎来到直播间', '歡迎來到直播間')]), [false, false, true, true, true, false, true, true, true]);
  assert.deepEqual(two([it(1, '我們今天就來玩這個遊戲啊', '我們今天就來玩這個遊戲！')], 'en'), [true], '目標不是中文不套用');
  assert.deepEqual(two([it(1, '我們今天就來玩這個遊戲啊', '我們今天就來玩這個遊戲！')], null), [true], '沒帶目標不套用');
  assert.equal(us.liveLinesAfter([], [it(1, '我們今天就來玩這個遊戲啊', '我們今天就來玩這個遊戲！')], 3, 1)[0].src !== '', true, '四個引數的舊呼叫不套用');
  assert.equal(us.liveNearSame('版本311更新', '版本3.11更新'), false);
  assert.equal(us.liveNearSame('甲乙丙丁戊', '甲乙丙丁己'), true, '4/5＝0.8 剛好到門檻');
  assert.equal(us.liveNearSame('甲乙丙丁', '甲乙戊己'), false);
});

test('0.11.2 Codex#1 近似重複的數字防護：中文數字、全形數字不同 → 兩行；數字相同只潤飾一字＋標點 → 一行', () => {
  const it = (id, src, dst) => ({ id, src, dst, lang: 'zh', skipped: false, error: '', reason: '' });
  const two = (items) => us.liveLinesAfter([], items, 9, 1, 'zh-TW').map((l) => l.src !== '');
  assert.deepEqual(two([
    it(1, '明天晚上八點開門', '明天晚上九點開門'),
    it(2, '我們有兩千人在看', '我們有三千人在看'),
    it(3, '價格是８元左右吧', '價格是９元左右吧'),
    it(4, '今天溫度是負三度左右', '今天溫度是三度左右'),
    it(5, '明天晚上八點開門啊', '明天晚上八點開門！'),
    it(6, '價格是８元左右吧', '價格是 8 元左右吧。')]), [true, true, true, true, false, false]);
});

test('0.11.2 Codex驗收#1#3 數字抽取：廿卅卌算數字；單獨的「一」（一直、一點）兩邊都忽略；十一／十二、一點／兩點仍兩行', () => {
  const it = (id, src, dst) => ({ id, src, dst, lang: 'zh', skipped: false, error: '', reason: '' });
  const two = (items) => us.liveLinesAfter([], items, 9, 1, 'zh-TW').map((l) => l.src !== '');
  assert.deepEqual(two([
    it(1, '這個問題一直都很難解決', '這個問題始終都很難解決'),
    it(2, '明天晚上一點開門', '明天晚上兩點開門'),
    it(3, '明天晚上十一點開門', '明天晚上十二點開門'),
    it(4, '本月廿日開始報名', '本月卅日開始報名'),
    it(5, '本月卌日開始報名', '本月廿日開始報名')]), [false, true, true, true, true]);
});

test('0.11.2 單獨的「一」後面接量詞（天、小時、半、個…）算數字 → 和沒有數字的一邊不同就兩行；一直、一起、一樣、一定照舊忽略', () => {
  const it = (id, src, dst) => ({ id, src, dst, lang: 'zh', skipped: false, error: '', reason: '' });
  const two = (items) => us.liveLinesAfter([], items, 9, 1, 'zh-TW').map((l) => l.src !== '');
  assert.deepEqual(two([
    it(1, '報名將於一天後正式截止', '報名將於稍後正式截止'),
    it(2, '大概要等一小時左右吧', '大概要等很久左右吧'),
    it(3, '我們先吃掉一半再說吧', '我們先吃掉大半再說吧'),
    it(4, '這個問題一直都很難解決', '這個問題始終都很難解決'),
    it(5, '我們等等一起去吃飯吧', '我們等等一同去吃飯吧'),
    it(6, '他明天一定會準時到的', '他明天肯定會準時到的')]), [true, true, true, false, false, false]);
});

test('0.11.3 liveClipRect：影片與裁切祖先的交集——祖先比影片小 → 裁到祖先；比影片大 → 影片本身；沒有裁切祖先 → 影片；分軸（±Infinity）；沒有交集 → null', () => {
  const R = (left, top, right, bottom) => ({ left, top, right, bottom });
  const video = R(240, 50, 1487, 752);
  assert.deepEqual(us.liveClipRect(video, [R(240, 50, 1487, 543), R(0, 0, 1827, 653)]), R(240, 50, 1487, 543));
  assert.deepEqual(us.liveClipRect(R(240, 50, 1487, 543), [R(0, 0, 1827, 2000)]), R(240, 50, 1487, 543));
  assert.deepEqual(us.liveClipRect(video, []), video);
  assert.deepEqual(us.liveClipRect(video, [R(-Infinity, 0, Infinity, 600)]), R(240, 50, 1487, 600));
  assert.equal(us.liveClipRect(video, [R(0, 800, 2000, 900)]), null);
});

test('liveStatusOf／liveIssueOf：狀態與請求結果 → 提示鍵與處置（停止＝不自動重開；SESSION_NOT_FOUND＝重開一次；連線失敗＝重試）', () => {
  assert.deepEqual(us.liveStatusOf('ready', null), { key: null, fatal: false });
  for (const s of ['isolation-check', 'loading', 'standby']) assert.deepEqual(us.liveStatusOf(s, null), { key: 'liveLoading', fatal: false }, s);
  assert.deepEqual(us.liveStatusOf('error', 'WHISPER_PYTHON_NOT_FOUND'), { key: 'livePython', fatal: true });
  assert.deepEqual(us.liveStatusOf('error', 'WHISPER_DEPS_MISSING'), { key: 'livePython', fatal: true });
  assert.deepEqual(us.liveStatusOf('error', 'WHISPER_MODEL_MISSING'), { key: 'livePython', fatal: true });
  assert.deepEqual(us.liveStatusOf('error', 'ISOLATION_CHECK_FAILED'), { key: 'isolationFailed', fatal: true });
  assert.deepEqual(us.liveStatusOf('error', 'WHISPER_UNAVAILABLE'), { key: 'liveRetry', fatal: false }, '冷卻後同一個會話會重試');
  assert.deepEqual(us.liveStatusOf('error', 'WHISPER_CRASHED'), { key: 'liveRetry', fatal: false });
  const r = (status, code) => ({ status, json: code ? { error: { code, message: 'm' } } : {} });
  assert.equal(us.liveIssueOf(r(200)), null);
  assert.equal(us.liveIssueOf(r(202)), null);
  assert.deepEqual(us.liveIssueOf({ status: 0, failure: 'network' }), { key: 'serverDown', act: 'retry', code: 'network' });
  assert.deepEqual(us.liveIssueOf({ status: 0, failure: 'timeout' }), { key: 'serverDown', act: 'retry', code: 'timeout' });
  assert.deepEqual(us.liveIssueOf(r(404, 'SESSION_NOT_FOUND')), { key: 'liveFailed', act: 'restart', code: 'SESSION_NOT_FOUND' });
  assert.deepEqual(us.liveIssueOf(r(409, 'SESSION_REPLACED')), { key: 'liveReplaced', act: 'stop', code: 'SESSION_REPLACED' });
  assert.deepEqual(us.liveIssueOf(r(403, 'FEATURE_DISABLED')), { key: 'liveOff', act: 'stop', code: 'FEATURE_DISABLED' });
  assert.deepEqual(us.liveIssueOf(r(401, 'UNAUTHORIZED')), { key: 'badToken', act: 'stop', code: 'UNAUTHORIZED' });
  assert.deepEqual(us.liveIssueOf(r(404)), { key: 'serverOutdated', act: 'stop', code: '' }, '舊伺服器沒有這些端點');
  assert.deepEqual(us.liveIssueOf(r(503, 'SHUTTING_DOWN')), { key: 'serverDown', act: 'stop', code: 'SHUTTING_DOWN' });
  assert.deepEqual(us.liveIssueOf(r(400, 'INVALID_REQUEST')), { key: 'liveFailed', act: 'stop', code: 'INVALID_REQUEST' });
});

test('提示文字：直播字幕用到的鍵三語都有；不寫「window」（純邏輯段的字樣守衛）', () => {
  const keys = ['liveTitle', 'liveLoading', 'livePython', 'liveRetry', 'liveFailed', 'liveReplaced', 'liveOff', 'liveNotLive', 'liveNoAudio', 'livePaused', 'liveAd'];
  for (const lang of LANGS) for (const k of keys) assert.ok(typeof us.MESSAGES[lang][k] === 'string' && us.MESSAGES[lang][k].trim(), `${lang} ${k}`);
  assert.equal(us.MESSAGES['zh-TW'].liveTitle, '直播字幕');
  assert.equal(us.MESSAGES['zh-TW'].liveLoading, '正在載入語音模型…');
});

// ===========================================================================
// 假環境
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
  obj.fire = function fire(type, init = {}) { for (const l of [...this.ls]) if (l.type === type) l.fn({ type, isTrusted: true, target: this, ...init }); };
  return obj;
}

// 複合選擇器：tag（可含 -）、#id、.class、[a]、[a="v"]、[a^="v"] 任意串接，以及以空白隔開的後代選擇器（0.11.2 頻道標籤、0.12.0 YouTube）
function oneMatch(el, s) {
  const re = /([a-z][\w-]*)|#([\w-]+)|\.([\w-]+)|\[([\w-]+)(?:(\^?)="([^"]*)")?\]/giy;
  let i = 0;
  while (i < s.length) {
    re.lastIndex = i;
    const m = re.exec(s);
    if (!m) return false;
    i = re.lastIndex;
    if (m[1] && (i - m[1].length !== 0 || el.tagName !== m[1].toUpperCase())) return false;
    if (m[2] && el.id !== m[2]) return false;
    if (m[3] && !el.classList.contains(m[3])) return false;
    if (m[4]) {
      const v = el.getAttribute(m[4]);
      if (v === null || (m[6] !== undefined && (m[5] ? !v.startsWith(m[6]) : v !== m[6]))) return false;
    }
  }
  return s.length > 0;
}
function simpleMatch(el, sel) {
  return String(sel).split(',').some((raw) => {
    const parts = raw.trim().split(/\s+/);
    if (!oneMatch(el, parts.pop())) return false;
    let n = el.parentNode;
    while (parts.length) {
      while (n && n.nodeType === 1 && !oneMatch(n, parts[parts.length - 1])) n = n.parentNode;
      if (!n || n.nodeType !== 1) return false;
      parts.pop();
      n = n.parentNode;
    }
    return true;
  });
}

function makeDom() {
  class Node {
    constructor(type) { this.nodeType = type; this.parentNode = null; this.childNodes = []; makeTarget(this); }
    get isConnected() {
      let n = this;
      while (n) { if (n.isRoot) return true; n = n.parentNode || n.host || null; }
      return false;
    }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  }
  class Text extends Node {
    constructor(v) { super(3); this._v = String(v); }
    get textContent() { return this._v; }
  }
  class ClassList {
    constructor() { this.set = new Set(); }
    add(...c) { for (const x of c) this.set.add(x); }
    remove(...c) { for (const x of c) this.set.delete(x); }
    contains(c) { return this.set.has(c); }
    toggle(c, on) { if (on === undefined ? !this.set.has(c) : on) this.set.add(c); else this.set.delete(c); }
    toString() { return [...this.set].join(' '); }
  }
  class Style {
    constructor() { this.props = {}; }
    setProperty(k, v) { this.props[k] = String(v); }
    getPropertyValue(k) { return this.props[k] || ''; }
    removeProperty(k) { delete this.props[k]; }
  }
  class El extends Node {
    constructor(tag) {
      super(1);
      this.tagName = String(tag).toUpperCase();
      this.attrs = {};
      this.classList = new ClassList();
      this.style = new Style();
      this.rect = { top: 0, bottom: 360, left: 0, right: 640, width: 640, height: 360 };
      this.shadowRoot = null;
      this.host = null;
    }
    get children() { return this.childNodes.filter((n) => n.nodeType === 1); }
    get id() { return this.attrs.id || ''; }
    set id(v) { this.attrs.id = String(v); }
    get className() { return this.classList.toString(); }
    set className(v) { this.classList.set = new Set(String(v).split(/\s+/).filter(Boolean)); }
    setAttribute(k, v) { if (k === 'class') this.className = v; else this.attrs[k] = String(v); }
    getAttribute(k) { if (k === 'class') return this.classList.set.size ? this.className : null; return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; }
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
    removeChild(c) { const i = this.childNodes.indexOf(c); if (i !== -1) { this.childNodes.splice(i, 1); c.parentNode = null; } return c; }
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
    getBoundingClientRect() { return { ...this.rect }; }
    // 字幕可拖曳：記下抓取／放開指標的呼叫
    setPointerCapture(id) { (this.captures = this.captures || []).push(['set', id]); }
    releasePointerCapture(id) { (this.captures = this.captures || []).push(['release', id]); }
    checkVisibility() { return true; }
    focus() {}
    matches(sel) { return simpleMatch(this, sel); }
    closest(sel) { for (let n = this; n && n.nodeType === 1; n = n.parentNode) if (simpleMatch(n, sel)) return n; return null; }
    *descendants() { for (const c of this.childNodes) if (c.nodeType === 1) { yield c; yield* c.descendants(); } }
    querySelectorAll(sel) { return [...this.descendants()].filter((e) => simpleMatch(e, sel)); }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  }
  const html = new El('html');
  html.isRoot = true;
  const head = new El('head');
  const body = new El('body');
  html.appendChild(head);
  html.appendChild(body);
  const document = makeTarget({
    nodeType: 9, documentElement: html, head, body, readyState: 'complete', fullscreenElement: null, activeElement: body, hidden: false,
    createElement: (t) => new El(t),
    createTextNode: (v) => new Text(v),
    getElementById: (id) => [...html.descendants()].find((e) => e.id === id) || null,
    querySelector: (s) => html.querySelector(s),
    querySelectorAll: (s) => html.querySelectorAll(s),
    elementsFromPoint: () => [],
  });
  return { El, html, body, document };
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
async function settle(env, rounds = 3) { for (let i = 0; i < rounds; i++) { await flush(); env.clock.runTimers(0); } }

const GM_PARAMS = ['GM_xmlhttpRequest', 'GM_getValue', 'GM_setValue', 'GM_registerMenuCommand', 'GM_info', 'unsafeWindow', '__IMT_LOADER__'];

// Twitch 頻道頁：播放器（data-a-target="video-player"）裡一個 <video>；live＝有直播標記
function newVideo(dom, duration = Infinity) {
  const video = dom.document.createElement('video');
  Object.assign(video, { duration, readyState: 4, ended: false, paused: false });
  const track = makeTarget({ kind: 'audio', stopped: false, stop() { this.stopped = true; } });
  const vtrack = makeTarget({ kind: 'video', stopped: false, stop() { this.stopped = true; } });
  video.captures = 0;
  video.captureStream = () => { video.captures++; return { getAudioTracks: () => [track], getTracks: () => [track, vtrack] }; };
  video.fire = function fire(type) { for (const l of [...this.ls]) if (l.type === type) l.fn({ type, isTrusted: true, target: this }); };
  return { video, track, vtrack };
}

function twitchPage(dom, { live = true, duration = Infinity } = {}) {
  const player = dom.document.createElement('div');
  player.setAttribute('data-a-target', 'video-player');
  const { video, track, vtrack } = newVideo(dom, duration);
  player.appendChild(video);
  dom.body.appendChild(player);
  if (live) {
    const badge = dom.document.createElement('p');
    badge.className = 'tw-channel-status-text-indicator';
    dom.body.appendChild(badge);
  }
  return { player, video, track, vtrack };
}

// YouTube 觀看頁（以真機結構為準）：ytd-watch-flexy[video-id] > #movie_player > .html5-video-container > video.html5-main-video；
// 控制列的 .ytp-live-badge（shown＝checkVisibility 的結果）；gvd＝播放器有沒有頁面加的 getVideoData（腳本跑在隔離環境時沒有）
const YT_ID = 'AbCdEfGhI_1';
const YT_ID2 = 'ZyXwVuTs-99';
function youtubePlayer(dom, { live = true, readyState = 4, duration = 6462, gvd = true, vid = YT_ID } = {}) {
  const player = dom.document.createElement('div');
  player.id = 'movie_player';
  player.className = 'html5-video-player ytp-autohide';
  const box = dom.document.createElement('div');
  box.className = 'html5-video-container';
  const { video, track, vtrack } = newVideo(dom, duration);
  video.className = 'video-stream html5-main-video';
  video.readyState = readyState;
  box.appendChild(video);
  player.appendChild(box);
  const badge = dom.document.createElement('button');
  badge.className = 'ytp-live-badge ytp-button';
  badge.shown = live;
  badge.checkVisibility = function vis() { return this.shown; };
  const bar = dom.document.createElement('div');
  bar.className = 'ytp-chrome-bottom';
  bar.appendChild(badge);
  player.appendChild(bar);
  const data = { vid };
  if (gvd) player.getVideoData = () => ({ video_id: data.vid, title: 't' });
  return { player, video, track, vtrack, badge, data };
}
function youtubePage(dom, opts = {}) {
  const flexy = dom.document.createElement('ytd-watch-flexy');
  flexy.setAttribute('video-id', opts.pageId === undefined ? YT_ID : opts.pageId);
  const p = youtubePlayer(dom, opts);
  flexy.appendChild(p.player);
  dom.body.appendChild(flexy);
  return { flexy, ...p };
}

function makeAudio() {
  const audio = { contexts: [], procs: [] };
  const node = (kind) => ({ kind, to: [], disconnected: 0, connect(t) { this.to.push(t); return t; }, disconnect() { this.disconnected++; } });
  audio.AC = class FakeAudioContext {
    constructor() { this.sampleRate = 48000; this.state = 'running'; this.closed = 0; this.destination = node('dest'); audio.contexts.push(this); }
    createMediaStreamSource(s) { const n = node('src'); n.stream = s; return n; }
    createScriptProcessor(size, i, o) { const n = node('proc'); n.size = size; n.ch = [i, o]; audio.procs.push(n); return n; }
    createGain() { const n = node('gain'); n.gain = { value: 1 }; return n; }
    close() { this.closed++; this.state = 'closed'; return Promise.resolve(); }
    resume() { this.state = 'running'; return Promise.resolve(); }
  };
  return audio;
}

// host：給了就當覆蓋版由 __IMT_LOADER__ 進入（外殼給的 host，例如記下 notifyPlayerOpen 的替身）；沒給＝內建版（bootLoader）
// build：腳本執行前先建好的網頁內容（其他網站的影片；回傳值放在 env.gen）；frame：在框架裡執行（最上層是別的視窗）
function makeEnv({ href = 'https://www.twitch.tv/somechan', gmStore = {}, page = {}, host, build, frame = false } = {}) {
  const dom = makeDom();
  const clock = makeClock();
  const audio = makeAudio();
  const logs = [];
  const requests = [];
  const updates = [];
  const menu = [];
  const u = new URL(href);
  const loc = { href, origin: u.origin, protocol: u.protocol, hostname: u.hostname, pathname: u.pathname, search: u.search };
  const win = makeTarget({ innerHeight: 800, innerWidth: 1200, AudioContext: audio.AC });
  win.top = frame ? makeTarget({}) : win;
  win.self = win;
  win.open = () => null;
  win.getSelection = () => ({ isCollapsed: true, rangeCount: 0, toString: () => '' });
  class MO { observe() {} disconnect() {} takeRecords() { return []; } }
  class IO { observe() {} unobserve() {} disconnect() {} }
  const ctx = {
    console: { info: (...a) => logs.push(a), log: () => {}, warn: () => {}, error: () => {} },
    performance, URL, Response, TextDecoder, TextEncoder, Promise, Math, JSON, btoa, atob, Float32Array,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    MutationObserver: MO,
    IntersectionObserver: IO,
    ResizeObserver: class { observe() {} disconnect() {} },
    Element: dom.El,
    getComputedStyle: () => ({ display: 'block', visibility: 'visible', position: 'relative', opacity: '1', backgroundColor: 'rgba(0, 0, 0, 0)', backgroundImage: 'none' }),
    location: loc,
    navigator: { language: 'en-US' },
    document: dom.document,
    window: win,
    queueMicrotask,
  };
  const tw = u.hostname.endsWith('twitch.tv') ? twitchPage(dom, page) : null;
  const yt = u.hostname === 'www.youtube.com' && page !== null && /^\/(?:watch|live\/)|\/live\/?$/.test(u.pathname) ? youtubePage(dom, page) : null;
  const gen = build ? build(dom) : null;
  const gm = {
    GM_getValue: (k, d) => (k in gmStore ? gmStore[k] : d),
    GM_setValue: (k, v) => { gmStore[k] = v; },
    GM_registerMenuCommand: (label, fn) => { menu.push({ label, fn }); },
    GM_xmlhttpRequest: (opts) => {
      const rec = { opts, method: opts.method, path: new URL(opts.url).pathname, aborted: false, replied: false, body: opts.data ? JSON.parse(opts.data) : undefined };
      // 0.15.50：載入器查新版的請求另外記（同 userscript-webpage-browser 的假環境），不混進字幕的請求
      if (rec.path === '/userscript/latest') { updates.push(rec); return { abort: () => { rec.aborted = true; } }; }
      requests.push(rec);
      return { abort: () => { rec.aborted = true; if (opts.onabort) opts.onabort({}); } };
    },
  };
  vm.createContext(ctx);
  const run = vm.runInContext(`(function (${GM_PARAMS.join(', ')}) {\n${SOURCE}\n})`, ctx, { filename: 'translate.user.js' });
  run(gm.GM_xmlhttpRequest, gm.GM_getValue, gm.GM_setValue, gm.GM_registerMenuCommand, undefined, win, host);
  const diags = () => logs.filter((a) => a[0] === '[yakuru:diag]').map((a) => ({ event: a[2], data: JSON.parse(a[3]), raw: a[3] }));
  const by = (e) => diags().filter((d) => d.event === e).map((d) => d.data);
  return { ctx, win, dom, clock, audio, logs, diags, by, requests, updates, menu, gmStore, loc, tw, yt, gen };
}

function reply(rec, status, json) {
  rec.replied = true;
  rec.opts.onload({ status, responseText: JSON.stringify(json), responseHeaders: '' });
}
const pending = (env, p) => env.requests.filter((r) => r.path === p && !r.replied && !r.aborted);
const last = (env, p) => { const l = pending(env, p); return l[l.length - 1]; };
const paths = (env) => env.requests.map((r) => r.path);
const paired = (extra = {}) => ({ serverOrigin: ORIGIN, token: SECRET, uiLang: 'en', ...extra });
const SETTINGS = (live = {}, general = {}) => ({
  settings: { token: SECRET, general: { targetLang: 'zh-TW', uiLang: 'en', disabledSites: [], ...general }, live: { enabled: true, displayLines: 3, bilingual: true, shortcut: 'Alt+L', ...live } },
  meta: {},
});
const hostEl = (env) => env.dom.document.getElementById(HOST_ID);
const shadow = (env) => (hostEl(env) ? hostEl(env)._shadow : null);
const find = (root, cls) => (root ? [...root.descendants()].filter((e) => e.classList.contains(cls)) : []);
const cues = (env) => find(shadow(env), 'cue').map((c) => c.children.map((l) => ({ text: l.textContent, lang: l.getAttribute('lang') })));
const toastText = (env) => { const t = find(shadow(env), 'toast')[0]; return t && !t.classList.contains('off') ? t.textContent : ''; };

function key(env, init = {}) {
  const ev = { type: 'keydown', isTrusted: true, code: 'KeyL', altKey: true, ctrlKey: false, shiftKey: false, metaKey: false, repeat: false,
    target: env.dom.body, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, ...init };
  for (const l of [...env.win.ls]) if (l.type === 'keydown') l.fn(ev);
  return ev;
}
// 0.5 秒 48 kHz（6 塊 4096＝24576 樣本 → 一塊 8000 樣本＋餘數）
function feed(env, blocks = 6, value = 0.05) {
  const p = env.audio.procs[env.audio.procs.length - 1];
  for (let i = 0; i < blocks; i++) p.onaudioprocess({ inputBuffer: { getChannelData: () => new Float32Array(4096).fill(value) } });
}
// 開啟：快捷鍵 → 回設定 → 回 /start
async function turnOn(env, { settings = SETTINGS(), state = 'ready', sid = SID } = {}) {
  key(env);
  reply(last(env, '/api/settings'), 200, settings);
  await settle(env);
  const st = last(env, START);
  if (st) reply(st, 200, { sessionId: sid, state, errorCode: null, whisperState: state === 'ready' ? 'ready' : 'loading', device: 'cuda' });
  await settle(env);
  return st;
}
// <video> 開始播放：playing 不冒泡，但 document 的捕獲階段收得到（新換上的元素也一樣）
function play(env, video) {
  for (const l of [...env.dom.document.ls]) if (l.type === 'playing' && l.capture) l.fn({ type: 'playing', isTrusted: true, target: video });
  video.fire('playing');
}
const cacheWith = (live) => JSON.stringify(us.settingsCacheFrom(SETTINGS(live).settings));
const pollReply = (state = 'ready', cursor = 0, items = [], errorCode = null) => ({ state, errorCode, whisperState: 'ready', device: 'cuda', cursor, droppedMs: 0, items });

// ===========================================================================
// 瀏覽器段
// ===========================================================================

test('閒置：Twitch 直播頁只聽快捷鍵與離開頁面；0 請求、不建 AudioContext、不抓音訊、沒有計時器、沒有字幕層；非 Twitch 網站根本不啟動', async () => {
  const env = makeEnv({ gmStore: paired() });
  await settle(env);
  assert.equal(env.by('live-init').length, 1);
  assert.equal(env.requests.length, 0);
  assert.equal(env.audio.contexts.length, 0);
  assert.equal(env.tw.video.captures, 0);
  assert.equal(hostEl(env), null);
  assert.equal(env.clock.timers.size, 0);
  assert.ok(env.menu.some((m) => m.label === us.MESSAGES.en.liveMenuYt), 'Twitch 上有選單項目（D1 a：和 YouTube 一樣是「直播／影片語音字幕」）');
  const other = makeEnv({ href: 'https://example.com/a', gmStore: paired() });
  await settle(other);
  assert.equal(other.by('live-init').length, 0);
  assert.ok(!other.menu.some((m) => m.label === us.MESSAGES.en.liveTitle || m.label === us.MESSAGES.en.liveMenuYt), '其他網站沒有直播字幕選單');
  // 網頁自己發的假按鍵、輸入框裡的按鍵、按住重複：都不啟動
  key(env, { isTrusted: false });
  const input = env.dom.document.createElement('input');
  key(env, { target: input });
  key(env, { repeat: true });
  key(env, { altKey: false });
  assert.equal(env.requests.length, 0);
});

test('開啟：讀設定 → 建音訊（captureStream → ScriptProcessor → 靜音 Gain → destination）→ /start；就緒後上傳與取件交替，取件 waitMs 0、after 用伺服器的 cursor', async () => {
  const env = makeEnv({ gmStore: paired() });
  await turnOn(env);
  assert.deepEqual(paths(env).slice(0, 2), ['/api/settings', START]);
  assert.deepEqual(env.requests[1].body, { targetLang: 'zh-TW' });
  assert.equal(env.requests[1].opts.headers['X-Token'], SECRET);
  assert.equal(env.audio.contexts.length, 1);
  const [ac] = env.audio.contexts;
  const proc = env.audio.procs[0];
  assert.equal(proc.size, 4096);
  assert.equal(proc.to[0].kind, 'gain');
  assert.equal(proc.to[0].gain.value, 0, '不重複播放');
  assert.equal(proc.to[0].to[0], ac.destination);
  // /start 回 ready → 立刻取件一次
  let p = last(env, POLL);
  assert.deepEqual(p.body, { sessionId: SID, after: 0, waitMs: 0 });
  reply(p, 200, pollReply('ready', 0));
  await settle(env);
  assert.equal(pending(env, POLL).length, 0, '下一次取件等 400 ms');
  // 0.5 秒音訊 → 一塊上傳（等待取件的計時器還在也先送）
  feed(env);
  const c = last(env, CHUNK);
  assert.equal(c.body.sessionId, SID);
  assert.equal(c.body.seq, 0);
  assert.equal(c.body.sampleRate, 16000);
  assert.equal(Buffer.from(c.body.pcmBase64, 'base64').length, 16000);
  // 上傳在飛時又來一塊：排隊，不同時送兩筆
  feed(env);
  assert.equal(pending(env, CHUNK).length, 1);
  reply(c, 202, { accepted: true, dropped: false, state: 'ready', errorCode: null });
  await settle(env);
  // 上傳之後必接一次取件（即使還有一塊在排隊）
  assert.equal(pending(env, CHUNK).length, 0);
  p = last(env, POLL);
  assert.ok(p);
  reply(p, 200, pollReply('ready', 2, [
    { id: 1, src: 'こんにちは', dst: '你好', lang: 'ja', skipped: false, error: null, audioMs: 800 },
    { id: 2, src: 'えー', dst: '', lang: 'ja', skipped: true, error: null, audioMs: 300 }]));
  await settle(env);
  // 接著送排隊的那一塊（seq 1），然後取件 after 2
  const c2 = last(env, CHUNK);
  assert.equal(c2.body.seq, 1);
  reply(c2, 202, { accepted: true, dropped: false, state: 'ready', errorCode: null });
  await settle(env);
  assert.equal(last(env, POLL).body.after, 2);
  // 字幕層：closed shadow root、雙語（原文小字＋譯文）、lang 屬性
  assert.equal(hostEl(env)._shadowMode, 'closed');
  assert.equal(hostEl(env).parentNode, env.dom.html, '不是全螢幕：掛在頁面最外層（page 模式，字幕可以拖到影片外；全螢幕時改掛播放器）');
  assert.deepEqual(cues(env), [[{ text: 'こんにちは', lang: 'ja' }, { text: '你好', lang: 'zh-Hant-TW' }]]);
  assert.equal(toastText(env), '');
  // 診斷不印辨識文字、譯文、音訊、通行碼
  for (const d of env.diags()) {
    for (const bad of ['こんにちは', '你好', 'えー', SECRET, c.body.pcmBase64.slice(0, 40), SID]) assert.ok(!d.raw.includes(bad), `${d.event} ${d.raw}`);
  }
});

test('0.11.1 中文直播、目標繁中（雙語模式）：claude 回 target-lang 略過 → 一行原文；譯文只多了標點 → 一行譯文；簡體原文、繁體譯文 → 兩行；日文照常兩行；雜訊不顯示', async () => {
  const env = makeEnv({ gmStore: paired() });
  await turnOn(env, { settings: SETTINGS({ displayLines: 4 }) });
  reply(last(env, POLL), 200, pollReply('ready', 5, [
    { id: 1, src: '大家好 歡迎來到直播', dst: '', lang: 'zh', skipped: true, error: null, reason: 'target-lang', audioMs: 900 },
    { id: 2, src: 'えー', dst: '', lang: 'ja', skipped: true, error: null, audioMs: 300 },
    { id: 3, src: '今天玩什麼', dst: '今天玩什麼？', lang: 'zh', skipped: false, error: null, audioMs: 700 },
    { id: 4, src: '欢迎来到直播', dst: '歡迎來到直播', lang: 'zh', skipped: false, error: null, audioMs: 700 },
    { id: 5, src: 'こんにちは', dst: '你好', lang: 'ja', skipped: false, error: null, audioMs: 800 }]));
  await settle(env);
  assert.deepEqual(cues(env), [
    [{ text: '大家好 歡迎來到直播', lang: 'zh-Hant-TW' }],
    [{ text: '今天玩什麼？', lang: 'zh-Hant-TW' }],
    [{ text: '欢迎来到直播', lang: 'zh' }, { text: '歡迎來到直播', lang: 'zh-Hant-TW' }],
    [{ text: 'こんにちは', lang: 'ja' }, { text: '你好', lang: 'zh-Hant-TW' }]]);
});

test('0.11.2 修訂2 畫面：中文台目標繁中，譯文只潤飾一字＋標點 → 一行譯文；目標英文時同樣的中文句照常兩行', async () => {
  const items = [{ id: 1, src: '我們今天就來玩這個遊戲啊', dst: '我們今天就來玩這個遊戲！', lang: 'zh', skipped: false, error: null, audioMs: 900 }];
  const env = makeEnv({ gmStore: paired() });
  await turnOn(env);
  reply(last(env, POLL), 200, pollReply('ready', 1, items));
  await settle(env);
  assert.deepEqual(cues(env), [[{ text: '我們今天就來玩這個遊戲！', lang: 'zh-Hant-TW' }]]);
  const en = makeEnv({ gmStore: paired() });
  await turnOn(en, { settings: SETTINGS({}, { targetLang: 'en' }) });
  reply(last(en, POLL), 200, pollReply('ready', 1, items));
  await settle(en);
  assert.equal(cues(en)[0].length, 2);
});

// 頻道資訊區（#live-channel-stream-information）裡放標籤連結；回傳資訊區
function addTags(env, texts, { inInfo = true } = {}) {
  let box = env.dom.document.getElementById('live-channel-stream-information');
  if (inInfo && !box) {
    box = env.dom.document.createElement('div');
    box.id = 'live-channel-stream-information';
    env.dom.body.appendChild(box);
  }
  const parent = inInfo ? box : env.dom.body;
  for (const t of texts) {
    const a = env.dom.document.createElement('a');
    a.setAttribute('href', `/directory/all/tags/${encodeURIComponent(t)}`);
    a.textContent = t;
    parent.appendChild(a);
  }
  return box;
}
// 送一塊音訊並回覆，再回覆接著的取件；回傳那一塊的請求內容
async function oneChunk(env) {
  feed(env);
  const c = last(env, CHUNK);
  reply(c, 202, { accepted: true, dropped: false, state: 'ready', errorCode: null });
  await settle(env);
  const p = last(env, POLL);
  if (p) { reply(p, 200, pollReply('ready', 0)); await settle(env); }
  return c.body;
}
async function readyOn(env) {
  await turnOn(env);
  reply(last(env, POLL), 200, pollReply('ready', 0));
  await settle(env);
}

test('0.11.2 修訂3：只讀目前頻道資訊區的標籤（頁上其他標籤連結不算）→ 每塊音訊帶 languages；/start 不帶；沒有可認的標籤就不帶；診斷只記代碼', async () => {
  const env = makeEnv({ gmStore: paired() });
  addTags(env, ['English', '한국어'], { inInfo: false });   // 推薦頻道等其他地方的標籤
  addTags(env, ['中文', 'Just Chatting', '日本語']);
  await readyOn(env);
  assert.deepEqual(env.requests.find((r) => r.path === START).body, { targetLang: 'zh-TW' });
  const b0 = await oneChunk(env);
  const b1 = await oneChunk(env);
  assert.deepEqual([b0.languages, b1.languages], [['zh', 'ja'], ['zh', 'ja']]);
  assert.deepEqual(env.by('live-langs'), [{ langs: ['zh', 'ja'] }]);
  const none = makeEnv({ gmStore: paired() });
  addTags(none, ['Gaming'], {});
  addTags(none, ['English'], { inInfo: false });
  await readyOn(none);
  const n0 = await oneChunk(none);
  assert.ok(!('languages' in n0), '認不出就不帶（同 0.11.1）');
});

test('0.11.2 修訂3：開始時讀不到（資訊區晚載入）→ 每 4 塊（約 2 秒）再讀，讀到就從下一塊開始帶；讀到後不再讀', async () => {
  const env = makeEnv({ gmStore: paired() });
  await readyOn(env);
  const got = [];
  got.push((await oneChunk(env)).languages);
  addTags(env, ['Chinese']);
  for (let i = 0; i < 4; i++) got.push((await oneChunk(env)).languages);
  assert.deepEqual(got, [undefined, undefined, undefined, undefined, ['zh']]);
  env.dom.document.getElementById('live-channel-stream-information').remove();
  assert.deepEqual((await oneChunk(env)).languages, ['zh'], '讀到後照用（不因資訊區不見而消失）');
});

test('0.11.2 修訂3：同一頻道關掉再開、資訊區不見（劇院模式）→ 沿用讀過的清單；換台後新頻道不沿用前一台', async () => {
  const env = makeEnv({ gmStore: paired() });
  const box = addTags(env, ['日本語']);
  await readyOn(env);
  assert.deepEqual((await oneChunk(env)).languages, ['ja']);
  key(env);   // 關
  box.remove();
  await settle(env);
  await turnOn(env, { sid: SID2 });
  reply(last(env, POLL), 200, pollReply('ready', 0));
  await settle(env);
  assert.deepEqual((await oneChunk(env)).languages, ['ja'], '劇院模式沿用');
  // 換台：網址變了 → 停止；在新頻道開啟，沒有資訊區
  env.loc.href = 'https://www.twitch.tv/otherchan';
  env.loc.pathname = '/otherchan';
  feed(env);
  await settle(env);
  await turnOn(env);
  reply(last(env, POLL), 200, pollReply('ready', 0));
  await settle(env);
  assert.ok(!('languages' in (await oneChunk(env))), '新頻道不沿用前一台');
});

// 0.11.3 字幕層位置：Twitch 一般模式的鏈（由外往內）persistent(hidden 50→543) > aspect(hidden 50→752) > player(visible 50→752) > inner(hidden 50→543) > video(50→543)
function clipEnv() {
  const env = makeEnv({ gmStore: paired() });
  const R = (left, top, right, bottom) => ({ left, top, right, bottom, width: right - left, height: bottom - top });
  const mkDiv = (ov, rect) => { const d = env.dom.document.createElement('div'); d.ov = ov; d.rect = rect; return d; };
  const { player, video } = env.tw;
  const persistent = mkDiv('hidden', R(240, 50, 1487, 543));
  const aspect = mkDiv('hidden', R(240, 50, 1487, 752));
  const inner = mkDiv('hidden', R(240, 50, 1487, 543));
  env.dom.body.appendChild(persistent);
  persistent.appendChild(aspect);
  aspect.appendChild(player);
  player.appendChild(inner);
  inner.appendChild(video);
  player.rect = R(240, 50, 1487, 752);
  video.rect = R(240, 50, 1487, 543);
  const base = env.ctx.getComputedStyle;
  env.ctx.getComputedStyle = (el) => ({ ...base(el), overflowX: el.ov || 'visible', overflowY: el.ov || 'visible' });
  const ro = { list: [] };
  env.ctx.ResizeObserver = class { constructor(cb) { this.cb = cb; this.els = []; this.off = false; ro.list.push(this); } observe(e) { this.els.push(e); } disconnect() { this.off = true; } };
  return { env, R, player, video, persistent, aspect, inner, ro };
}
const hostBox = (env) => { const p = hostEl(env).style.props; return ['top', 'left', 'width', 'height'].map((k) => p[k]); };

test('0.11.3 字幕層＝影片與裁切祖先的交集：外層裁到 543 時宿主高 493（不是播放器的 702），字幕底緣（交集下緣－12%）落在交集內；觀察 video 與裁切祖先；關掉時斷開', async () => {
  const { env, video, persistent, aspect, inner, player, ro } = clipEnv();
  await turnOn(env);
  // 0.15.51（plans/imt-lite-live-caption-ux.md 包 5）：不是全螢幕時宿主掛在頁面最外層、fixed，位置是交集的視窗座標
  assert.equal(hostEl(env).parentNode, env.dom.html, '宿主掛在 documentElement（page 模式）');
  assert.ok(player.children.every((c) => c.id !== HOST_ID), '不在播放器裡');
  assert.equal(hostEl(env).style.props.position, 'fixed');
  assert.deepEqual(hostBox(env), ['50px', '240px', '1247px', '493px']);
  assert.equal(hostEl(env).style.props.inset, 'auto');
  assert.equal(hostEl(env).style.props.overflow, 'visible', '字幕框可以超出影片（範圍由拖曳的夾限管）');
  const hp = hostEl(env).style.props;
  const margin = find(shadow(env), 'stack')[0].style.props.bottom;
  // 邊距照舊 12%（比例依交集高度）；字幕可拖曳起至少 56px（plans/imt-lite-subtitle-drag.md D1 a）：交集高 493 時 12% 已高於下限，位置和以前一樣
  assert.equal(margin, 'max(12%, 56px)');
  const marginPx = Math.max(parseFloat(hp.height) * 0.12, 56);
  assert.ok(Math.abs(marginPx - 493 * 0.12) < 1e-9);
  const subBottom = parseFloat(hp.top) + parseFloat(hp.height) - marginPx;
  assert.ok(subBottom > 50 && subBottom < 543, `字幕底緣 ${subBottom} 在交集內`);
  // 取件後重畫（render）也重新定位：外層再裁短到 500
  persistent.rect = { left: 240, top: 50, right: 1487, bottom: 500 };
  reply(last(env, POLL), 200, pollReply('ready', 1, [{ id: 1, src: 'hi', dst: '嗨', lang: 'en', t: 0 }]));
  await settle(env);
  assert.deepEqual(hostBox(env), ['50px', '240px', '1247px', '450px']);
  persistent.rect = { left: 240, top: 50, right: 1487, bottom: 543 };
  const obs = ro.list[ro.list.length - 1];
  assert.deepEqual(obs.els, [video, inner, aspect, persistent], '只觀察 video 與 overflow 非 visible 的祖先');
  assert.ok(!obs.els.includes(player));
  // 視窗變大（劇院模式）：外層不再裁 → ResizeObserver 通知後宿主跟著影片
  persistent.rect = { left: 0, top: 50, right: 1827, bottom: 1000 };
  inner.rect = { left: 0, top: 50, right: 1827, bottom: 1000 };
  aspect.rect = { left: 0, top: 50, right: 1827, bottom: 1000 };
  player.rect = { left: 0, top: 50, right: 1827, bottom: 1000 };
  video.rect = { left: 0, top: 50, right: 1827, bottom: 1000 };
  obs.cb([]);
  assert.deepEqual(hostBox(env), ['50px', '0px', '1827px', '950px']);
  key(env);
  assert.equal(hostEl(env), null);
  assert.ok(ro.list.every((o) => o.off), '字幕層拿掉時 ResizeObserver 都斷開');
});

test('0.11.3 字幕層：祖先比影片大 → 宿主＝影片矩形；沒有裁切祖先 → 影片矩形；全螢幕元素以上的祖先不算；影片沒大小 → 整個播放器（inset 0）', async () => {
  let c = clipEnv();
  for (const e of [c.persistent, c.aspect, c.inner]) e.rect = { left: 0, top: 0, right: 2000, bottom: 2000 };
  c.video.rect = { left: 240, top: 60, right: 1487, bottom: 543 };
  await turnOn(c.env);
  assert.deepEqual(hostBox(c.env), ['60px', '240px', '1247px', '483px'], 'page 模式：視窗座標');
  c = clipEnv();
  for (const e of [c.persistent, c.aspect, c.inner]) e.ov = '';
  await turnOn(c.env);
  assert.deepEqual(hostBox(c.env), ['50px', '240px', '1247px', '493px']);
  // 全螢幕：player 是全螢幕元素，外層 persistent／aspect 還回報舊的小矩形 → 不算；宿主掛在播放器裡（player 模式，相對播放器）
  c = clipEnv();
  c.env.dom.document.fullscreenElement = c.player;
  for (const e of [c.player, c.inner, c.video]) e.rect = { left: 0, top: 0, right: 1827, bottom: 1000 };
  await turnOn(c.env);
  assert.equal(hostEl(c.env).parentNode, c.player);
  assert.deepEqual(hostBox(c.env), ['0px', '0px', '1827px', '1000px']);
  assert.deepEqual(c.ro.list[c.ro.list.length - 1].els, [c.video, c.inner]);
  // 影片沒大小：全螢幕（player 模式）→ 整個播放器；不是全螢幕（page 模式）→ 看不到影片，字幕層藏起來
  c = clipEnv();
  c.env.dom.document.fullscreenElement = c.player;
  c.video.rect = { left: 0, top: 0, right: 0, bottom: 0 };
  await turnOn(c.env);
  assert.equal(hostEl(c.env).style.props.inset, '0');
  assert.equal(hostEl(c.env).style.props.height, 'auto');
  c = clipEnv();
  c.video.rect = { left: 0, top: 0, right: 0, bottom: 0 };
  await turnOn(c.env);
  assert.equal(hostEl(c.env).style.props.visibility, 'hidden');
});

test('0.14.1 閱讀方式「僅顯示譯文」（general.displayMode translation）→ 只顯示譯文行，live.bilingual 開著也一樣；顯示行數（displayLines）照設定', async () => {
  const env = makeEnv({ gmStore: paired() });
  await turnOn(env, { settings: SETTINGS({ bilingual: true, displayLines: 2 }, { displayMode: 'translation' }) });
  const items = [1, 2, 3].map((n) => ({ id: n, src: `s${n}`, dst: `d${n}`, lang: 'en', skipped: false, error: null }));
  reply(last(env, POLL), 200, pollReply('ready', 3, items));
  await settle(env);
  assert.deepEqual(cues(env), [[{ text: 'd2', lang: 'zh-Hant-TW' }], [{ text: 'd3', lang: 'zh-Hant-TW' }]]);
});

test('0.14.1 閱讀方式「雙語對照」（dual）→ 原文小字＋譯文兩行，live.bilingual 關著也一樣（直播不再有自己的「顯示原文」開關）', async () => {
  const env = makeEnv({ gmStore: paired() });
  await turnOn(env, { settings: SETTINGS({ bilingual: false }, { displayMode: 'dual' }) });
  reply(last(env, POLL), 200, pollReply('ready', 1, [{ id: 1, src: 'hello', dst: '你好', lang: 'en', skipped: false, error: null }]));
  await settle(env);
  assert.deepEqual(cues(env), [[{ text: 'hello', lang: 'en' }, { text: '你好', lang: 'zh-Hant-TW' }]]);
});

test('0.14.1 僅顯示譯文：譯文還沒回來的句子不先顯示原文（沒有 dst 的項目整句不畫）；已是目標語言（target-lang 略過）照舊一行；同語一行規則不變', async () => {
  const env = makeEnv({ gmStore: paired() });
  await turnOn(env, { settings: SETTINGS({}, { displayMode: 'translation' }) });
  reply(last(env, POLL), 200, pollReply('ready', 3, [
    { id: 1, src: 'waiting for translation', dst: '', lang: 'en', skipped: false, error: null },
    { id: 2, src: '已經是中文', dst: '', lang: 'zh', skipped: true, reason: 'target-lang', error: null },
    { id: 3, src: 'OK', dst: 'OK', lang: 'en', skipped: false, error: null },
  ]));
  await settle(env);
  assert.deepEqual(cues(env), [[{ text: '已經是中文', lang: 'zh-Hant-TW' }], [{ text: 'OK', lang: 'zh-Hant-TW' }]]);
  assert.ok(!JSON.stringify(cues(env)).includes('waiting for translation'), '原文沒有先出現');
});

test('載入中（isolation-check／loading）不送音訊、顯示「正在載入語音模型…」；standby 與 WHISPER_UNAVAILABLE 照送（伺服器靠 /chunk 重新載入）；佇列最多 2 塊', async () => {
  const env = makeEnv({ gmStore: paired() });
  await turnOn(env, { state: 'loading' });
  assert.equal(toastText(env), us.MESSAGES.en.liveLoading);
  reply(last(env, POLL), 200, pollReply('loading'));
  await settle(env);
  feed(env, 12);
  assert.equal(pending(env, CHUNK).length, 0, '載入中不送');
  env.clock.runTimers();
  reply(last(env, POLL), 200, pollReply('standby'));
  await settle(env);
  feed(env);
  assert.equal(pending(env, CHUNK).length, 1, 'standby 要送（不然永遠不會重新載入）');
  // 上傳在飛時來了 3 塊：只留最新 2 塊
  feed(env, 18);
  reply(last(env, CHUNK), 202, { accepted: false, dropped: false, state: 'loading', errorCode: null });
  await settle(env);
  reply(last(env, POLL), 200, pollReply('error', 0, [], 'WHISPER_UNAVAILABLE'));
  await settle(env);
  assert.equal(toastText(env), us.MESSAGES.en.liveRetry);
  const seqs = [];
  for (let i = 0; i < 4; i++) {
    const c = last(env, CHUNK);
    if (!c) break;
    seqs.push(c.body.seq);
    reply(c, 202, { accepted: true, dropped: false, state: 'error', errorCode: 'WHISPER_UNAVAILABLE' });
    await settle(env);
    const p = last(env, POLL);
    if (p) { reply(p, 200, pollReply('error', 0, [], 'WHISPER_UNAVAILABLE')); await settle(env); }
  }
  assert.equal(seqs.length, 2, '第 3 塊（最舊）丟掉');
  assert.ok(seqs[0] > 0 && seqs[1] === seqs[0] + 1, JSON.stringify(seqs));
});

test('關閉：中止在飛的請求、送 /stop（插隊）、斷開節點、關 AudioContext、停音軌、拿掉字幕層、作廢序號（晚到的回應不理）', async () => {
  const env = makeEnv({ gmStore: paired() });
  await turnOn(env);
  const p = last(env, POLL);
  const handler = env.audio.procs[0].onaudioprocess;
  key(env);
  assert.ok(p.aborted);
  const stop = last(env, STOP);
  assert.deepEqual(stop.body, { sessionId: SID });
  const [ac] = env.audio.contexts;
  assert.equal(ac.closed, 1);
  assert.ok(env.audio.procs[0].disconnected >= 1);
  assert.equal(env.audio.procs[0].onaudioprocess, null);
  assert.equal(env.tw.track.stopped, true);
  assert.equal(hostEl(env), null);
  reply(stop, 200, { ok: true });
  await settle(env);
  env.clock.runTimers();
  const n = env.requests.length;
  for (let i = 0; i < 12; i++) handler({ inputBuffer: { getChannelData: () => new Float32Array(4096).fill(0.05) } });   // 晚到的音訊回呼
  await settle(env);
  env.clock.runTimers();
  assert.equal(env.requests.length, n, '關掉後不再送任何請求');
  assert.deepEqual(env.by('live-stop').map((d) => d.reason), ['user']);
});

test('清理每一步各自收例外：disconnect 丟例外時照樣關 AudioContext、停音軌、送 /stop；擷取到的影像軌一開始就停掉', async () => {
  const env = makeEnv({ gmStore: paired() });
  await turnOn(env);
  assert.equal(env.tw.vtrack.stopped, true, '只要聲音');
  assert.equal(env.tw.track.stopped, false);
  env.audio.procs[0].disconnect = () => { throw new Error('boom'); };
  key(env);
  assert.equal(env.audio.contexts[0].closed, 1);
  assert.equal(env.tw.track.stopped, true);
  assert.deepEqual(last(env, STOP).body, { sessionId: SID });
  assert.deepEqual(env.by('live-error'), []);
});

test('暫停後換了頻道才播放：不自動開、開關變回關（下一次快捷鍵是開啟，不是關閉）', async () => {
  const env = makeEnv({ gmStore: paired() });
  await turnOn(env);
  env.tw.video.fire('pause');
  env.loc.href = 'https://www.twitch.tv/otherchan';
  play(env, env.tw.video);
  await settle(env);
  assert.equal(pending(env, '/api/settings').length, 0);
  key(env);
  assert.ok(last(env, '/api/settings'), '按一次就開始讀設定（開啟）');
  assert.deepEqual(env.by('live-toggle').map((d) => d.to), ['on', 'on']);
});

test('/start 還沒回就關掉：回來的會話照樣送 /stop；重新開啟是新會話（seq 與 after 從 0 開始）', async () => {
  const env = makeEnv({ gmStore: paired() });
  key(env);
  reply(last(env, '/api/settings'), 200, SETTINGS());
  await settle(env);
  const st = last(env, START);
  key(env);
  assert.equal(st.aborted, false, '/start 不中止（中止了就不知道伺服器開的會話編號）');
  reply(st, 200, { sessionId: SID, state: 'ready', errorCode: null });
  await settle(env);
  assert.deepEqual(last(env, STOP).body, { sessionId: SID });
  assert.equal(pending(env, POLL).length, 0);
  reply(last(env, STOP), 200, { ok: true });
  await turnOn(env, { sid: SID2 });
  const p = last(env, POLL);
  assert.deepEqual(p.body, { sessionId: SID2, after: 0, waitMs: 0 });
  reply(p, 200, pollReply('ready', 0));
  await settle(env);
  feed(env);
  assert.equal(last(env, CHUNK).body.seq, 0);
});

test('暫停：整個清掉並送 /stop；同一頻道再播放時自動開新會話（使用者的開關還開著）；使用者關掉後再播放不會開', async () => {
  const env = makeEnv({ gmStore: paired() });
  await turnOn(env);
  env.tw.video.fire('pause');
  assert.deepEqual(last(env, STOP).body, { sessionId: SID });
  assert.equal(env.audio.contexts[0].closed, 1);
  assert.equal(env.tw.track.stopped, true);
  assert.deepEqual(env.by('live-stop').map((d) => d.reason), ['pause']);
  play(env, env.tw.video);
  reply(last(env, '/api/settings'), 200, SETTINGS());
  await settle(env);
  reply(last(env, START), 200, { sessionId: SID2, state: 'ready', errorCode: null });
  await settle(env);
  assert.equal(env.audio.contexts.length, 2);
  assert.equal(last(env, POLL).body.sessionId, SID2);
  key(env);   // 使用者關掉
  const n = env.requests.filter((r) => r.path === START).length;
  env.tw.video.fire('pause');
  play(env, env.tw.video);
  await settle(env);
  assert.equal(env.requests.filter((r) => r.path === START).length, n);
  assert.equal(pending(env, '/api/settings').length, 0);
});

// ---- Codex 審查（第 3、4 批）的五點 ----

test('換台後舊音軌的 ended 先於下一次取件：不對新頻道重新開始（不讀設定、不擷取、不上傳），開關清掉；設定回來時頻道已換也不擷取', async () => {
  const env = makeEnv({ gmStore: paired() });
  await turnOn(env);
  reply(last(env, POLL), 200, pollReply('ready'));
  await settle(env);
  env.loc.href = 'https://www.twitch.tv/otherchan';
  env.tw.track.fire('ended');
  await settle(env);
  assert.deepEqual(last(env, STOP).body, { sessionId: SID });
  assert.equal(pending(env, '/api/settings').length, 0, '沒有對新頻道重新開始');
  assert.equal(env.tw.video.captures, 1);
  key(env);
  assert.deepEqual(env.by('live-toggle').map((d) => d.to), ['on', 'on'], '開關已清掉：下一次快捷鍵是開啟');
  // 讀設定期間換台：設定回來後不擷取
  const env2 = makeEnv({ gmStore: paired() });
  key(env2);
  env2.loc.href = 'https://www.twitch.tv/otherchan';
  reply(last(env2, '/api/settings'), 200, SETTINGS());
  await settle(env2);
  assert.equal(env2.audio.contexts.length, 0);
  assert.equal(env2.tw.video.captures, 0);
  assert.equal(pending(env2, START).length, 0);
});

test('emptied（播放器重置）→ 移除舊 <video> → 換上新的並播放：同頻道自動開新會話、擷取新元素', async () => {
  const env = makeEnv({ gmStore: paired() });
  await turnOn(env);
  env.tw.video.fire('emptied');
  assert.equal(env.audio.contexts[0].closed, 1);
  const nv = newVideo(env.dom);
  env.tw.player.removeChild(env.tw.video);
  env.tw.player.appendChild(nv.video);
  play(env, nv.video);
  reply(last(env, '/api/settings'), 200, SETTINGS());
  await settle(env);
  assert.equal(nv.video.captures, 1);
  reply(last(env, START), 200, { sessionId: SID2, state: 'ready', errorCode: null });
  await settle(env);
  assert.equal(last(env, POLL).body.sessionId, SID2);
  // 不是主播放器的 <video>（例如預覽小窗）開始播放：不理
  const env2 = makeEnv({ gmStore: paired() });
  await turnOn(env2);
  env2.tw.video.fire('pause');
  const other = newVideo(env2.dom).video;
  env2.dom.body.appendChild(other);
  play(env2, other);
  await settle(env2);
  assert.equal(pending(env2, '/api/settings').length, 0);
});

test('WHISPER_LOAD_FAILED：視為終止錯誤（停止擷取、送 /stop、顯示「語音模型載入失敗」），不再送音訊', async () => {
  assert.deepEqual(us.liveStatusOf('error', 'WHISPER_LOAD_FAILED'), { key: 'liveLoadFail', fatal: true });
  for (const lang of LANGS) assert.ok(us.MESSAGES[lang].liveLoadFail, lang);
  assert.equal(us.MESSAGES['zh-TW'].liveLoadFail, '語音模型載入失敗');
  const env = makeEnv({ gmStore: paired() });
  await turnOn(env, { state: 'loading' });
  reply(last(env, POLL), 200, pollReply('error', 0, [], 'WHISPER_LOAD_FAILED'));
  await settle(env);
  assert.equal(env.audio.contexts[0].closed, 1);
  assert.deepEqual(last(env, STOP).body, { sessionId: SID });
  assert.equal(toastText(env), us.MESSAGES.en.liveLoadFail);
});

test('上傳與取件分開計數：上傳一直逾時、取件一直成功 → 上傳連續失敗 3 次就顯示錯誤並停止', async () => {
  const env = makeEnv({ gmStore: paired() });
  await turnOn(env);
  reply(last(env, POLL), 200, pollReply('ready'));
  await settle(env);
  for (let i = 0; i < 3; i++) {
    feed(env);
    const c = last(env, CHUNK);
    assert.ok(c, `第 ${i + 1} 塊有送`);
    c.replied = true;
    c.opts.ontimeout();
    await settle(env);
    const p = last(env, POLL);
    if (p) { reply(p, 200, pollReply('ready')); await settle(env); }
  }
  assert.equal(env.audio.contexts[0].closed, 1, '上傳連續失敗達上限就停止');
  assert.equal(toastText(env), us.MESSAGES.en.serverDown);
});

test('快捷鍵：按任一支援的直播快捷鍵都先讀伺服器設定、照伺服器上的鍵決定要不要啟動並更新快取（快取過時、刷新快取失敗也對）；和快取不符或關閉時不攔鍵', async () => {
  const env = makeEnv({ gmStore: paired({ settingsCache: cacheWith({ shortcut: 'Alt+L' }) }) });
  env.gmStore.settingsCache = cacheWith({ shortcut: 'Alt+Shift+L' });   // 設定頁存檔後改寫了快取
  const oldKey = key(env);
  assert.equal(oldKey.defaultPrevented, false, '和快取不符的鍵不攔（網頁照常收到）');
  reply(last(env, '/api/settings'), 200, SETTINGS({ shortcut: 'Alt+Shift+L' }));
  await settle(env);
  assert.equal(env.audio.contexts.length, 0, '舊鍵：讀了伺服器設定、不符 → 不啟動');
  assert.equal(pending(env, START).length, 0);
  assert.equal(key(env, { shiftKey: true }).defaultPrevented, true);
  reply(last(env, '/api/settings'), 200, SETTINGS({ shortcut: 'Alt+Shift+L' }));
  await settle(env);
  assert.ok(last(env, START), '新鍵啟動');
  const off = makeEnv({ gmStore: paired({ settingsCache: cacheWith({ shortcut: 'off' }) }) });
  for (const shiftKey of [false, true]) {
    assert.equal(key(off, { shiftKey }).defaultPrevented, false, '關閉時不攔鍵');
    reply(last(off, '/api/settings'), 200, SETTINGS({ shortcut: 'off' }));
    await settle(off);
  }
  assert.equal(off.audio.contexts.length, 0, '關閉後不啟動');
  assert.equal(pending(off, START).length, 0);
  // 不是直播快捷鍵的組合（Ctrl+Alt+L、Alt+K）：完全不理
  key(off, { ctrlKey: true });
  key(off, { code: 'KeyK' });
  assert.equal(pending(off, '/api/settings').length, 0);
  // 快取還是 Alt+L，伺服器上已改成 off：讀到設定後不擷取、不送 /start
  const stale = makeEnv({ gmStore: paired({ settingsCache: cacheWith({ shortcut: 'Alt+L' }) }) });
  key(stale);
  reply(last(stale, '/api/settings'), 200, SETTINGS({ shortcut: 'off' }));
  await settle(stale);
  assert.equal(stale.audio.contexts.length, 0);
  assert.equal(pending(stale, START).length, 0);
  // 設定頁存檔成功、但刷新共用快取的請求失敗（快取還是 Alt+L、伺服器已是 Alt+Shift+L）：新鍵照樣啟動並更新快取，舊鍵不啟動
  const missed = makeEnv({ gmStore: paired({ settingsCache: cacheWith({ shortcut: 'Alt+L' }) }) });
  key(missed, { shiftKey: true });
  reply(last(missed, '/api/settings'), 200, SETTINGS({ shortcut: 'Alt+Shift+L' }));
  await settle(missed);
  assert.ok(last(missed, START), '新鍵啟動');
  assert.equal(JSON.parse(missed.gmStore.settingsCache).live.shortcut, 'Alt+Shift+L', '順便更新快取');
  const missedOld = makeEnv({ gmStore: paired({ settingsCache: cacheWith({ shortcut: 'Alt+L' }) }) });
  key(missedOld);
  reply(last(missedOld, '/api/settings'), 200, SETTINGS({ shortcut: 'Alt+Shift+L' }));
  await settle(missedOld);
  assert.equal(missedOld.audio.contexts.length, 0, '舊鍵不啟動');
  assert.equal(pending(missedOld, START).length, 0);
  assert.equal(JSON.parse(missedOld.gmStore.settingsCache).live.shortcut, 'Alt+Shift+L', '舊鍵也順便更新快取');
  // 選單與面板不是快捷鍵：伺服器設定 off 也照常啟動
  const menu = makeEnv({ gmStore: paired() });
  menu.menu.find((m) => m.label === us.MESSAGES.en.liveMenuYt).fn();
  reply(last(menu, '/api/settings'), 200, SETTINGS({ shortcut: 'off' }));
  await settle(menu);
  assert.ok(last(menu, START));
});

test('換台（網址變了）與離開頁面：立刻清掉並送 /stop，不自動重開', async () => {
  const env = makeEnv({ gmStore: paired() });
  await turnOn(env);
  reply(last(env, POLL), 200, pollReply('ready'));
  await settle(env);
  env.loc.href = 'https://www.twitch.tv/otherchan';
  env.loc.pathname = '/otherchan';
  env.clock.runTimers();
  assert.deepEqual(last(env, STOP).body, { sessionId: SID });
  assert.equal(hostEl(env), null);
  assert.equal(env.audio.contexts[0].closed, 1);
  assert.deepEqual(env.by('live-stop').map((d) => d.reason), ['nav']);
  const env2 = makeEnv({ gmStore: paired() });
  await turnOn(env2);
  env2.win.fire('pagehide');
  assert.deepEqual(last(env2, STOP).body, { sessionId: SID });
  assert.equal(env2.audio.contexts[0].closed, 1);
  assert.deepEqual(env2.by('live-stop').map((d) => d.reason), ['pagehide']);
});

test('播放器換了 <video>／音軌結束：舊的清乾淨（關 AudioContext、停音軌、送 /stop）、重抓新的、開新會話（seq 與 after 從 0）；沒就緒連續 5 次後停止並提示', async () => {
  const env = makeEnv({ gmStore: paired() });
  await turnOn(env);
  reply(last(env, POLL), 200, pollReply('ready', 4));
  await settle(env);
  // 換 <video>
  const old = env.tw;
  const nv = newVideo(env.dom);
  old.player.removeChild(old.video);
  old.player.appendChild(nv.video);
  env.clock.runTimers();
  reply(last(env, POLL), 200, pollReply('ready', 4));
  await settle(env);
  assert.equal(env.audio.contexts[0].closed, 1);
  assert.equal(old.track.stopped, true);
  assert.deepEqual(last(env, STOP).body, { sessionId: SID });
  reply(last(env, '/api/settings'), 200, SETTINGS());
  await settle(env);
  assert.equal(nv.video.captures, 1, '重抓新的 <video>');
  reply(last(env, START), 200, { sessionId: SID2, state: 'ready', errorCode: null });
  await settle(env);
  assert.deepEqual(last(env, POLL).body, { sessionId: SID2, after: 0, waitMs: 0 });
  reply(last(env, POLL), 200, pollReply('ready', 0));
  await settle(env);
  feed(env);
  assert.equal(last(env, CHUNK).body.seq, 0);
  assert.deepEqual(env.by('live-stop').map((d) => d.reason), ['rebind']);
  // 音軌結束：同樣重抓；一直沒就緒（loading）時連續 5 次後停止並提示
  for (let i = 0; i < 5; i++) {
    nv.track.fire('ended');
    reply(last(env, '/api/settings'), 200, SETTINGS());
    await settle(env);
    reply(last(env, START), 200, { sessionId: SID, state: 'loading', errorCode: null });
    await settle(env);
  }
  const starts = env.requests.filter((r) => r.path === START).length;
  nv.track.fire('ended');
  await settle(env);
  assert.equal(pending(env, '/api/settings').length, 0);
  assert.equal(env.requests.filter((r) => r.path === START).length, starts);
  assert.equal(toastText(env), us.MESSAGES.en.liveFailed);
});

test('0.15.50 使用者開字幕時通知外殼查新版：按鍵、選單「關→開」各呼叫 notifyPlayerOpen 一次；關字幕、換 <video> 自動重抓不呼叫；內建版送一筆 /userscript/latest；舊外殼沒有 notifyPlayerOpen 也照常開', async () => {
  const calls = [];
  const host = { isOverride: true, bootOk() {}, onRuntimeTeardown() {}, notifyPlayerOpen: () => calls.push('notify') };
  const env = makeEnv({ gmStore: paired(), host });
  await settle(env);
  assert.deepEqual(calls, [], '閒置不通知');
  await turnOn(env);
  assert.deepEqual(calls, ['notify'], '按鍵開：通知一次');
  reply(last(env, POLL), 200, pollReply('ready', 4));
  await settle(env);
  // 換 <video>：自動重抓（rebind）不是使用者動作
  const old = env.tw;
  const nv = newVideo(env.dom);
  old.player.removeChild(old.video);
  old.player.appendChild(nv.video);
  env.clock.runTimers();
  reply(last(env, POLL), 200, pollReply('ready', 4));
  await settle(env);
  reply(last(env, '/api/settings'), 200, SETTINGS());
  await settle(env);
  assert.deepEqual(env.by('live-stop').map((d) => d.reason), ['rebind'], '前提：走了自動重抓');
  assert.deepEqual(calls, ['notify'], '自動重抓不通知');
  // 關字幕：不通知
  key(env);
  await settle(env);
  assert.ok(env.by('live-toggle').some((d) => d.to === 'off'), '前提：關掉了');
  assert.deepEqual(calls, ['notify'], '關字幕不通知');
  // 選單再開：通知
  env.menu.find((m) => m.label === us.MESSAGES.en.liveMenuYt).fn();
  assert.deepEqual(calls, ['notify', 'notify'], '選單開：通知一次');

  // 內建版（外殼就是這一份）：開字幕時查一次新版（外殼自己節流）
  const builtin = makeEnv({ gmStore: paired() });
  await settle(builtin);
  assert.equal(builtin.updates.length, 0, '閒置不查');
  await turnOn(builtin);
  assert.equal(builtin.updates.length, 1, '開字幕時查一次新版');
  assert.equal(builtin.updates[0].method, 'GET');

  // 舊外殼（host 沒有 notifyPlayerOpen）：照常開、不出錯
  const oldShell = makeEnv({ gmStore: paired(), host: { isOverride: true, bootOk() {}, onRuntimeTeardown() {} } });
  const st = await turnOn(oldShell);
  assert.ok(st, '照常送 /start');
  assert.deepEqual(oldShell.by('live-error'), []);
});

test('同網址直播結束（影片 ended 或 duration 變成有限）：下一次取件就停止、送 /stop、提示、不自動重開', async () => {
  for (const end of [(v) => { v.ended = true; }, (v) => { v.duration = 7200; }]) {
    const env = makeEnv({ gmStore: paired() });
    await turnOn(env);
    end(env.tw.video);
    reply(last(env, POLL), 200, pollReply('ready', 0));
    await settle(env);
    assert.equal(env.audio.contexts[0].closed, 1);
    assert.deepEqual(last(env, STOP).body, { sessionId: SID });
    assert.equal(toastText(env), us.MESSAGES.en.liveNotLive);
    env.clock.runTimers();
    assert.equal(pending(env, '/api/settings').length + pending(env, START).length + pending(env, POLL).length, 0);
    assert.deepEqual(env.by('live-stop').map((d) => d.reason), ['ended']);
  }
});

test('錯誤：SESSION_REPLACED／FEATURE_DISABLED／找不到 Python → 停止、顯示原因、不自動重開；SESSION_NOT_FOUND → 重開一次（after 歸零）', async () => {
  for (const [status, code, msgKey] of [[409, 'SESSION_REPLACED', 'liveReplaced'], [403, 'FEATURE_DISABLED', 'liveOff']]) {
    const env = makeEnv({ gmStore: paired() });
    await turnOn(env);
    reply(last(env, POLL), status, { error: { code, message: 'x' } });
    await settle(env);
    assert.equal(env.audio.contexts[0].closed, 1, code);
    assert.equal(toastText(env), us.MESSAGES.en[msgKey], code);
    assert.equal(pending(env, START).length, 0, code);
    env.clock.runTimers();
    assert.equal(hostEl(env), null, `${code}：提示一陣子後拿掉字幕層`);
    assert.equal(pending(env, START).length + pending(env, POLL).length, 0);
  }
  const py = makeEnv({ gmStore: paired() });
  await turnOn(py, { state: 'loading' });
  reply(last(py, POLL), 200, pollReply('error', 0, [], 'WHISPER_PYTHON_NOT_FOUND'));
  await settle(py);
  assert.equal(py.audio.contexts[0].closed, 1);
  assert.equal(toastText(py), us.MESSAGES.en.livePython);
  assert.deepEqual(last(py, STOP).body, { sessionId: SID });
  // 伺服器重啟過或會話過期：重開一次
  const env = makeEnv({ gmStore: paired() });
  await turnOn(env);
  reply(last(env, POLL), 200, pollReply('ready', 5));
  await settle(env);
  env.clock.runTimers();
  reply(last(env, POLL), 404, { error: { code: 'SESSION_NOT_FOUND', message: 'x' } });
  await settle(env);
  const st = last(env, START);
  assert.ok(st, '重送 /start');
  reply(st, 200, { sessionId: SID2, state: 'ready', errorCode: null });
  await settle(env);
  assert.deepEqual(last(env, POLL).body, { sessionId: SID2, after: 0, waitMs: 0 });
  assert.equal(env.audio.contexts.length, 1, '音訊不重建');
  reply(last(env, POLL), 404, { error: { code: 'SESSION_NOT_FOUND', message: 'x' } });
  await settle(env);
  assert.equal(pending(env, START).length, 0, '只重開一次');
  assert.equal(env.audio.contexts[0].closed, 1);
});

test('不是直播（沒有直播標記或長度有限）、設定關閉、沒配對：不建音訊、不送 /start；目錄等非影片頁連快捷鍵都不讀設定', async () => {
  const off = makeEnv({ gmStore: paired(), page: { live: false } });
  key(off);
  reply(last(off, '/api/settings'), 200, SETTINGS());
  await settle(off);
  assert.equal(off.audio.contexts.length, 0);
  assert.equal(pending(off, START).length, 0);
  assert.equal(off.tw.video.captures, 0);
  const vodLen = makeEnv({ gmStore: paired(), page: { duration: 5400 } });
  key(vodLen);
  reply(last(vodLen, '/api/settings'), 200, SETTINGS());
  await settle(vodLen);
  assert.equal(vodLen.audio.contexts.length, 0);
  const disabled = makeEnv({ gmStore: paired() });
  key(disabled);
  reply(last(disabled, '/api/settings'), 200, SETTINGS({ enabled: false }));
  await settle(disabled);
  assert.equal(disabled.audio.contexts.length, 0);
  assert.equal(pending(disabled, START).length, 0);
  const dir = makeEnv({ href: 'https://www.twitch.tv/directory', gmStore: paired() });
  key(dir);
  assert.equal(dir.requests.length, 0);
  const unpaired = makeEnv({});
  key(unpaired);
  assert.equal(unpaired.requests.length, 0);
});

test('懸浮球小面板：只在 Twitch 直播頁多一列「直播字幕」開關；點了（isTrusted）才開啟', async () => {
  const env = makeEnv({ gmStore: paired() });
  await settle(env);
  const ball = env.dom.document.getElementById('yakuru-ball');
  assert.ok(ball, '懸浮球有掛');
  const root = ball._shadow;
  const ballEl = find(root, 'ball')[0];
  const click = (el, init = {}) => { for (const l of [...el.ls]) if (l.type === 'click') l.fn({ type: 'click', isTrusted: true, target: el, preventDefault() {}, stopPropagation() {}, ...init }); };
  click(ballEl);
  const sw = [...root.descendants()].find((e) => e.getAttribute('aria-label') === us.MESSAGES.en.liveTitle);
  assert.ok(sw, '有直播字幕開關');
  assert.equal(sw.getAttribute('aria-checked'), 'false');
  const before = env.requests.length;
  click(sw, { isTrusted: false });
  assert.equal(env.requests.length, before, '假點擊不理');
  click(sw);
  const s = last(env, '/api/settings');
  assert.ok(s);
  reply(s, 200, SETTINGS());
  await settle(env);
  assert.ok(last(env, START));
  // 一般網站的面板沒有這一列
  const other = makeEnv({ href: 'https://example.com/a', gmStore: paired() });
  const ob = other.dom.document.getElementById('yakuru-ball');
  click(find(ob._shadow, 'ball')[0]);
  assert.ok(![...ob._shadow.descendants()].some((e) => e.getAttribute('aria-label') === us.MESSAGES.en.liveTitle));
});

test('靜態：startLive 在圖片翻譯段之前；一個 closed shadow root；文字只用 textContent；診斷不印文字／音訊；網頁翻譯與反白翻譯排除宿主；startBrowser 接上', () => {
  const start = SOURCE.indexOf('// 直播字幕（Twitch');
  const end = SOURCE.indexOf('// 圖片翻譯（游標移到圖上');
  assert.ok(start > SOURCE.indexOf('function startPrimeVideo') && end > start, '直播字幕段在 Prime Video 之後、圖片翻譯之前');
  const code = SOURCE.slice(start, end).split(/\r?\n/).filter((l) => !/^\s*\/\//.test(l)).join('\n');
  assert.equal((code.match(/attachShadow\(\s*\{\s*mode:\s*'closed'\s*\}\s*\)/g) || []).length, 1);
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML|unsafeWindow|pageWin|postMessage|AudioWorklet/.test(code));
  const diagLines = code.split('\n').filter((l) => /\bdiag\(/.test(l));
  assert.ok(diagLines.length >= 4);
  for (const l of diagLines) {
    // 事件名：直播字幕 live-*；一般影片的語音字幕另有 vod-*（plans/imt-lite-vod-speech.md 包 5）
    assert.match(l, /diag\('(?:live|vod)-[a-z-]+'/, l);
    const stripped = l.replace(/diag\('(?:live|vod)-[a-z-]+'/, '');
    assert.ok(!/\b(?:src|dst|text|textContent|items|lines|pcm|pcmBase64|href|origin|json|body|settings|sid|sessionId)\b/.test(stripped), l);
    assert.ok(!/token|credential/i.test(l), l);
  }
  for (const p of [START, CHUNK, POLL, STOP]) assert.equal((SOURCE.match(new RegExp(`'${p.replace(/\//g, '\\/')}'`, 'g')) || []).length, 1, p);
  assert.ok(SOURCE.includes(`const LIVE_HOST_ID = '${HOST_ID}';`));
  const web = SOURCE.slice(SOURCE.indexOf('function startWebpage'), SOURCE.indexOf('function startSelection'));
  assert.match(web.slice(web.indexOf('function skipOf'), web.indexOf('function isHiddenEl')), /id === LIVE_HOST_ID/);
  assert.match(web.slice(web.indexOf('function isOwnNode'), web.indexOf('function onMutations')), /n\.id === LIVE_HOST_ID/);
  const sel = SOURCE.slice(SOURCE.indexOf('function startSelection'), SOURCE.indexOf('// 輸入框翻譯（輸入框打好字'));
  assert.match(sel.slice(sel.indexOf('function blockedReason'), sel.indexOf('function focusInEditable')), /id === LIVE_HOST_ID/);
  assert.match(sel.slice(sel.indexOf('function skipForContext'), sel.indexOf('function hiddenEl')), /id === LIVE_HOST_ID/);
  const sb = SOURCE.slice(SOURCE.indexOf('function startBrowser'), SOURCE.indexOf('function registerMenu'));
  assert.match(sb, /live = startLive\(diag, host\);/);
  assert.match(sb, /startWebpage\(diag, host, live\)/);
  assert.match(SOURCE, /live: liveBlockOf\(settings\),/);
});

// ===========================================================================
// 0.12.0 YouTube 直播（plans/imt-lite-m8-youtube.md 與審查後修訂 1–5）
// ===========================================================================

const YT_WATCH = `https://www.youtube.com/watch?v=${YT_ID}`;
const YT_WATCH2 = `https://www.youtube.com/watch?v=${YT_ID2}`;
const ytEnv = (page = {}, href = YT_WATCH) => makeEnv({ href, gmStore: paired(), page });
const goTo = (env, href) => { env.loc.href = href; env.loc.pathname = new URL(href).pathname; };
const ytItem = { id: 1, src: 'こんにちは', dst: '你好', lang: 'ja', skipped: false, error: null, audioMs: 800 };

test('0.12.0 步驟1 youtubeRouteOf：只認 www.youtube.com 的 watch?v=、live/<id>、@handle/live；shorts、music、m.、嵌入、首頁、頻道頁、http、ID 長度不對都不算', () => {
  const R = us.youtubeRouteOf;
  assert.deepEqual(R(YT_WATCH), { id: YT_ID });
  assert.deepEqual(R(`https://www.youtube.com/watch?app=desktop&v=${YT_ID}&t=10s`), { id: YT_ID });
  assert.deepEqual(R(`https://www.youtube.com/live/${YT_ID}?si=x`), { id: YT_ID });
  assert.deepEqual(R('https://www.youtube.com/@SomeNews/live'), { id: '' });
  assert.deepEqual(R('https://www.youtube.com/@SomeNews/live?app=desktop'), { id: '' });
  for (const href of [`https://www.youtube.com/shorts/${YT_ID}`, `https://music.youtube.com/watch?v=${YT_ID}`, `https://m.youtube.com/watch?v=${YT_ID}`,
    `https://www.youtube.com/embed/${YT_ID}`, 'https://www.youtube.com/', 'https://www.youtube.com/@SomeNews', 'https://www.youtube.com/@SomeNews/lives',
    'https://www.youtube.com/@SomeNews/streams', `http://www.youtube.com/watch?v=${YT_ID}`, 'https://www.youtube.com/watch?v=short',
    `https://www.youtube.com/watch?v=${YT_ID}x`, `https://www.youtube.com.evil.com/watch?v=${YT_ID}`, `https://www.youtube.com/watch?xv=${YT_ID}`, '', null]) {
    assert.equal(R(href), null, String(href));
  }
});

test('0.13.1 真機 youtubeRouteOf：頻道直播的舊式路徑（/<handle>/live 沒有 @、/c/、/user/、/channel/<id>/live）也算、ID 以播放器為準；第一段是保留字（feed、results、shorts、watch…）或第二段不是 live 不算', () => {
  const R = us.youtubeRouteOf;
  for (const href of ['https://www.youtube.com/weathernews/live', 'https://www.youtube.com/weathernews/live/', 'https://www.youtube.com/weathernews/live?app=desktop',
    'https://www.youtube.com/c/SomeName/live', 'https://www.youtube.com/user/SomeUser/live', 'https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv/live#x']) {
    assert.deepEqual(R(href), { id: '' }, href);
  }
  for (const href of ['https://www.youtube.com/feed/live', 'https://www.youtube.com/results/live', 'https://www.youtube.com/shorts/live', 'https://www.youtube.com/watch/live',
    'https://www.youtube.com/live/live', 'https://www.youtube.com/playlist/live', 'https://www.youtube.com/c/live', 'https://www.youtube.com/channel/live',
    'https://www.youtube.com/weathernews/lives', 'https://www.youtube.com/weathernews/live/extra', 'https://www.youtube.com/weathernews', 'https://www.youtube.com/feed/subscriptions',
    'https://www.youtube.com/c/SomeName/videos', 'https://music.youtube.com/weathernews/live', 'http://www.youtube.com/weathernews/live']) {
    assert.equal(R(href), null, href);
  }
  assert.ok(/^const YT_RESERVED_RE = /m.test(SOURCE), '保留字清單集中成常數');
});

test('0.13.1 真機：網址被改寫成 /weathernews/live（沒有 @）照樣開得起來（ID 用播放器的）；直播最前端時直播標記有 disabled（值是空字串）仍算可見直播', async () => {
  const env = makeEnv({ href: 'https://www.youtube.com/weathernews/live', gmStore: paired() });
  env.yt.badge.setAttribute('disabled', '');
  await turnOn(env);
  assert.equal(env.yt.video.captures, 1);
  assert.ok(last(env, POLL), '/start 成功、開始取件');
  assert.equal(env.by('live-probe')[0].badge, true, 'disabled 的標記算看得到');
  reply(last(env, POLL), 200, pollReply('ready', 1, [ytItem]));
  await settle(env);
  assert.equal(cues(env).length, 1);
  assert.deepEqual(env.by('live-stop'), []);
});

test('0.13.1 真機：YouTube 上按了開關但這頁不是可用的直播頁 → 一定有提示（沒有播放器的首頁、訂閱頁也顯示在頁面上；有播放器的非直播頁顯示在播放器上），不靜默', async () => {
  // 0.15.48（YouTube 一般影片的語音字幕）：沒有可以開的影片時提示 vodNoPlayer；有播放器但不是直播也不是一般影片（長度不是有限值）也一樣
  for (const href of ['https://www.youtube.com/', 'https://www.youtube.com/feed/subscriptions', `https://www.youtube.com/shorts/${YT_ID}`]) {
    const env = makeEnv({ href, gmStore: paired() });
    key(env);
    assert.equal(toastText(env), us.MESSAGES.en.vodNoPlayer, href);
    assert.equal(hostEl(env).parentNode, env.dom.body, `${href}：掛在頁面上`);
    assert.equal(hostEl(env).style.props.position, 'fixed', href);
    assert.equal(env.requests.length, 0, href);
    env.clock.runTimers();
    assert.equal(hostEl(env), null, `${href}：提示一陣子後拿掉`);
  }
  const vod = ytEnv({ live: false, duration: Infinity });
  key(vod);
  reply(last(vod, '/api/settings'), 200, SETTINGS());
  await settle(vod);
  assert.equal(toastText(vod), us.MESSAGES.en.vodNoPlayer);
  assert.equal(hostEl(vod).parentNode, vod.dom.html, '有播放器：疊在影片上（page 模式，跟著影片矩形）');
  assert.equal(hostEl(vod).style.props.inset, 'auto');
  // 在頁面上顯示過提示，之後到直播頁開啟：字幕層重建、改成跟著影片矩形（不是蓋滿整頁的提示層）
  const home = makeEnv({ href: 'https://www.youtube.com/', gmStore: paired() });
  key(home);
  const noteHost = hostEl(home);
  goTo(home, YT_WATCH);
  youtubePage(home.dom);
  await turnOn(home);
  assert.notEqual(hostEl(home), noteHost, '重建');
  assert.equal(hostEl(home).parentNode, home.dom.html);
  assert.equal(hostEl(home).style.props.inset, 'auto');
  assert.deepEqual(hostBox(home), ['0px', '0px', '640px', '360px']);
});

test('0.13.1 Codex：不可用頁面的提示，鍵盤觸發要符合快取的快捷鍵（設成關閉、按了不符的組合 → 不提示）；選單照舊一定提示', async () => {
  const HOME = 'https://www.youtube.com/';
  const tried = (shortcut, shiftKey) => {
    const env = makeEnv({ href: HOME, gmStore: paired(shortcut ? { settingsCache: cacheWith({ shortcut }) } : {}) });
    key(env, { shiftKey });
    return { shown: toastText(env) === us.MESSAGES.en.vodNoPlayer, host: hostEl(env), requests: env.requests.length };
  };
  for (const [shortcut, shiftKey, want] of [['off', false, false], ['off', true, false], ['', true, false], ['', false, true],
    ['Alt+L', true, false], ['Alt+L', false, true], ['Alt+Shift+L', false, false], ['Alt+Shift+L', true, true]]) {
    const r = tried(shortcut, shiftKey);
    const label = `快取 ${shortcut || '（沒有，預設 Alt+L）'}、按 ${shiftKey ? 'Alt+Shift+L' : 'Alt+L'}`;
    assert.equal(r.shown, want, label);
    if (!want) assert.equal(r.host, null, label);
    assert.equal(r.requests, 0, label);
  }
  const menu = makeEnv({ href: HOME, gmStore: paired({ settingsCache: cacheWith({ shortcut: 'off' }) }) });
  menu.menu.find((m) => m.label === us.MESSAGES.en.liveMenuYt).fn();   // 0.15.48：YouTube 的選單是「直播／影片語音字幕」
  assert.equal(toastText(menu), us.MESSAGES.en.vodNoPlayer, '選單：快捷鍵關閉也提示');
});

test('0.12.0 修訂2 youtubeIdOf：網址有 ID 以網址為準、播放器回報別支（換片途中）回空；@handle/live 先用播放器再用頁面標記；廣告中不看播放器', () => {
  const I = us.youtubeIdOf;
  const w = { id: YT_ID };
  const h = { id: '' };
  assert.equal(I(w, YT_ID, YT_ID, false), YT_ID);
  assert.equal(I(w, '', '', false), YT_ID, '隔離環境拿不到 getVideoData：用網址');
  assert.equal(I(w, YT_ID2, YT_ID, false), '', '換片途中');
  assert.equal(I(w, YT_ID2, '', true), YT_ID, '廣告中播放器可能回報廣告的 ID：不看');
  assert.equal(I(h, YT_ID2, YT_ID, false), YT_ID2, '@handle/live：播放器實際載入的');
  assert.equal(I(h, undefined, YT_ID, false), YT_ID, '拿不到播放器的：頁面標記');
  assert.equal(I(h, YT_ID2, YT_ID, true), YT_ID, '廣告中：頁面標記');
  assert.equal(I(h, 'bad', null, false), '');
  assert.equal(I(null, YT_ID, YT_ID, false), '');
  assert.equal(I(w, YT_ID2, YT_ID, false, true), YT_ID, '已綁定的會話只看網址（廣告前後播放器可能回報廣告的 ID）');
  assert.equal(I(h, YT_ID2, YT_ID, false, true), YT_ID2, '@handle/live 沒有網址 ID：照舊以播放器為準');
});

test('0.12.0 修訂2 閒置：www.youtube.com 整個網域都初始化（首頁、shorts 也是）、0 請求、0 計時器、有選單項目；首頁／shorts 按快捷鍵只提示不讀設定；music／m.youtube.com 不啟動', async () => {
  for (const href of ['https://www.youtube.com/', `https://www.youtube.com/shorts/${YT_ID}`, YT_WATCH]) {
    const env = makeEnv({ href, gmStore: paired() });
    await settle(env);
    assert.equal(env.by('live-init').length, 1, href);
    assert.ok(env.menu.some((m) => m.label === us.MESSAGES.en.liveMenuYt), href);   // 0.15.48：YouTube 的選單是「直播／影片語音字幕」
    env.dom.document.fire('yt-navigate-finish');
    await settle(env);
    assert.equal(env.clock.timers.size, 0, href);
    assert.equal(hostEl(env), null, href);
    if (!env.yt) {   // 按快捷鍵：不讀設定，只顯示提示（0.13.1 起不靜默），一陣子後拿掉
      key(env);
      await settle(env);
      assert.equal(toastText(env), us.MESSAGES.en.vodNoPlayer, href);
      env.clock.runTimers();
      assert.equal(hostEl(env), null, href);
    }
    assert.equal(env.requests.length, 0, href);
    assert.equal(env.clock.timers.size, 0, href);
    assert.equal(env.audio.contexts.length, 0, href);
  }
  for (const href of [`https://music.youtube.com/watch?v=${YT_ID}`, `https://m.youtube.com/watch?v=${YT_ID}`]) {
    const env = makeEnv({ href, gmStore: paired() });
    await settle(env);
    assert.equal(env.by('live-init').length, 0, href);
    assert.ok(!env.menu.some((m) => m.label === us.MESSAGES.en.liveTitle || m.label === us.MESSAGES.en.liveMenuYt), href);
  }
});

test('0.12.0 開啟（YouTube 直播）：擷取 #movie_player 的 video.html5-main-video → /start 不帶 languages；字幕層掛在 #movie_player、照影片矩形；每塊都不帶 languages（頁上有標籤連結也不讀）；診斷不印影片 ID', async () => {
  const env = ytEnv();
  addTags(env, ['中文', '日本語']);
  await readyOn(env);
  assert.deepEqual(env.requests.find((r) => r.path === START).body, { targetLang: 'zh-TW' });
  assert.equal(env.yt.video.captures, 1);
  assert.equal(env.yt.vtrack.stopped, true, '只要聲音');
  assert.equal(hostEl(env).parentNode, env.dom.html, '不是全螢幕：宿主掛在頁面最外層（page 模式）');
  assert.deepEqual(hostBox(env), ['0px', '0px', '640px', '360px']);
  env.dom.document.fullscreenElement = env.yt.player;
  for (const l of [...env.dom.document.ls]) if (l.type === 'fullscreenchange') l.fn({ type: 'fullscreenchange' });
  assert.equal(hostEl(env).parentNode, env.yt.player, '全螢幕：宿主掛在 #movie_player（全螢幕元素）');
  env.dom.document.fullscreenElement = null;
  for (const l of [...env.dom.document.ls]) if (l.type === 'fullscreenchange') l.fn({ type: 'fullscreenchange' });
  for (let i = 0; i < 5; i++) assert.ok(!('languages' in (await oneChunk(env))), `第 ${i + 1} 塊`);
  assert.deepEqual(env.by('live-langs'), []);
  env.clock.runTimers();
  reply(last(env, POLL), 200, pollReply('ready', 1, [ytItem]));
  await settle(env);
  assert.deepEqual(cues(env), [[{ text: 'こんにちは', lang: 'ja' }, { text: '你好', lang: 'zh-Hant-TW' }]]);
  assert.deepEqual(env.by('live-probe'), [{ badge: true, ready: true, dur: 'finite', videos: 1, ad: false, gvd: true }]);
  for (const d of env.diags()) for (const bad of [YT_ID, 'こんにちは', '你好', SID]) assert.ok(!d.raw.includes(bad), `${d.event} ${d.raw}`);
});

test('0.12.0 修訂4 直播判斷：直播標記看得到才開——標記有 disabled（直播邊緣）、往回拖（DVR，duration 有限）、控制列自動隱藏都算；標記看不到（回放、一般影片）→ 提示不是直播、不擷取', async () => {
  const edge = ytEnv();
  edge.yt.badge.setAttribute('disabled', '');
  await turnOn(edge);
  assert.equal(edge.yt.video.captures, 1, '直播邊緣');
  assert.ok(last(edge, POLL));
  const dvr = ytEnv({ duration: 7200 });
  dvr.yt.video.currentTime = 100;
  await turnOn(dvr);
  reply(last(dvr, POLL), 200, pollReply('ready', 1, [ytItem]));
  await settle(dvr);
  assert.equal(dvr.audio.contexts[0].closed, 0, '往回拖仍是直播');
  assert.equal(cues(dvr).length, 1);
  assert.ok(dvr.yt.player.classList.contains('ytp-autohide'), '控制列自動隱藏（checkVisibility 不看透明度）');
  // 0.15.48：標記看不到、長度有限（回放、一般影片）→ 一般影片模式（/start 帶 mode:vod）；長度不是有限值（看不出是什麼）→ 提示沒有可以開的影片
  const vod = ytEnv({ live: false });
  key(vod);
  reply(last(vod, '/api/settings'), 200, SETTINGS());
  await settle(vod);
  assert.equal(vod.yt.video.captures, 1);
  assert.deepEqual(last(vod, START).body, { targetLang: 'zh-TW', mode: 'vod' });
  const odd = ytEnv({ live: false, duration: NaN });
  key(odd);
  reply(last(odd, '/api/settings'), 200, SETTINGS());
  await settle(odd);
  assert.equal(odd.yt.video.captures, 0);
  assert.equal(pending(odd, START).length, 0);
  assert.equal(toastText(odd), us.MESSAGES.en.vodNoPlayer);
});

test('0.12.0 修訂4 媒體就緒：readyState < 2 每 0.5 秒再看、就緒才擷取（診斷只記一次）；還沒有音軌也再等（先停掉這次的音軌）；10 秒（20 次）沒就緒 → 提示抓不到聲音；等待中關掉 → 計時器清掉', async () => {
  const env = ytEnv({ readyState: 1 });
  key(env);
  reply(last(env, '/api/settings'), 200, SETTINGS());
  await settle(env);
  assert.equal(env.yt.video.captures, 0, '載入中不擷取');
  env.clock.runTimers(500);
  assert.equal(env.yt.video.captures, 0);
  env.yt.video.readyState = 3;
  env.clock.runTimers(500);
  assert.equal(env.yt.video.captures, 1);
  assert.ok(last(env, START));
  assert.equal(env.by('live-probe').length, 1);
  const na = ytEnv();
  const orig = na.yt.video.captureStream;
  const early = makeTarget({ kind: 'video', stopped: false, stop() { this.stopped = true; } });
  na.yt.video.captureStream = () => { na.yt.video.captureStream = orig; return { getAudioTracks: () => [], getTracks: () => [early] }; };
  key(na);
  reply(last(na, '/api/settings'), 200, SETTINGS());
  await settle(na);
  assert.equal(early.stopped, true);
  assert.equal(pending(na, START).length, 0);
  na.clock.runTimers(500);
  assert.equal(na.yt.video.captures, 1);
  assert.ok(last(na, START), '有音軌了才開始');
  const slow = ytEnv({ readyState: 0 });
  key(slow);
  reply(last(slow, '/api/settings'), 200, SETTINGS());
  await settle(slow);
  for (let i = 0; i < 19; i++) slow.clock.runTimers(500);
  assert.equal(toastText(slow), '');
  slow.clock.runTimers(500);
  assert.equal(toastText(slow), us.MESSAGES.en.liveNoAudio);
  assert.equal(slow.yt.video.captures, 0);
  assert.equal(pending(slow, START).length, 0);
  assert.deepEqual(slow.by('live-stop').map((d) => d.reason), ['not-ready']);
  assert.equal(slow.audio.contexts.length, 0);
  const moved = ytEnv({ readyState: 1 });
  key(moved);
  reply(last(moved, '/api/settings'), 200, SETTINGS());
  await settle(moved);
  goTo(moved, YT_WATCH2);
  moved.yt.video.readyState = 4;
  moved.clock.runTimers(500);
  assert.equal(moved.yt.video.captures, 0, '等待中換片：擷取前比對影片 ID');
  assert.deepEqual(moved.by('live-stop').map((d) => d.reason), ['nav']);
  const quit = ytEnv({ readyState: 1 });
  key(quit);
  reply(last(quit, '/api/settings'), 200, SETTINGS());
  await settle(quit);
  key(quit);
  assert.equal(quit.clock.timers.size, 0);
  quit.yt.video.readyState = 4;
  quit.clock.runTimers();
  assert.equal(quit.yt.video.captures, 0);
});

test('0.12.0 修訂4 直播結束：影片 ended → 下一次取件停止；直播標記消失持續 3 秒 → 停止並提示、不自動重開；3 秒內又出現 → 繼續；廣告中標記不見不算', async () => {
  const a = ytEnv();
  await turnOn(a);
  a.yt.video.ended = true;
  reply(last(a, POLL), 200, pollReply('ready', 0));
  await settle(a);
  assert.equal(a.audio.contexts[0].closed, 1);
  assert.equal(toastText(a), us.MESSAGES.en.liveNotLive);
  assert.deepEqual(a.by('live-stop').map((d) => d.reason), ['ended']);
  const b = ytEnv();
  await turnOn(b);
  b.yt.badge.shown = false;
  reply(last(b, POLL), 200, pollReply('ready', 0));
  await settle(b);
  assert.equal(b.audio.contexts[0].closed, 0, '還沒 3 秒');
  b.clock.runTimers(3000);
  assert.equal(b.audio.contexts[0].closed, 1);
  assert.deepEqual(last(b, STOP).body, { sessionId: SID });
  assert.equal(toastText(b), us.MESSAGES.en.liveNotLive);
  assert.deepEqual(b.by('live-stop').map((d) => d.reason), ['ended']);
  b.clock.runTimers();
  assert.equal(pending(b, '/api/settings').length + pending(b, START).length, 0, '不自動重開');
  const c = ytEnv();
  await turnOn(c);
  c.yt.badge.shown = false;
  reply(last(c, POLL), 200, pollReply('ready', 0));
  await settle(c);
  c.yt.badge.shown = true;
  c.clock.runTimers(400);
  reply(last(c, POLL), 200, pollReply('ready', 0));
  await settle(c);
  c.clock.runTimers(3000);
  assert.equal(c.audio.contexts[0].closed, 0, '標記回來了');
  assert.deepEqual(c.by('live-stop'), []);
});

test('0.12.0 Codex#3 直播標記消失 3 秒計時到期時重新看播放器：標記消失 1 秒後回來、下一次取件延遲超過 3 秒 → 不關；到期時在廣告中 → 不當直播結束', async () => {
  const env = ytEnv();
  await turnOn(env);
  env.yt.badge.shown = false;
  reply(last(env, POLL), 200, pollReply('ready', 0));
  await settle(env);
  env.yt.badge.shown = true;   // 1 秒後回來，取件延遲（沒有回覆）
  env.clock.runTimers(3000);
  assert.equal(env.audio.contexts[0].closed, 0, '標記已回來：不關');
  assert.deepEqual(env.by('live-stop'), []);
  const ad = ytEnv();
  await turnOn(ad);
  ad.yt.badge.shown = false;
  reply(last(ad, POLL), 200, pollReply('ready', 0));
  await settle(ad);
  ad.yt.player.classList.add('ad-showing');
  ad.clock.runTimers(3000);
  assert.ok(!ad.by('live-stop').some((x) => x.reason === 'ended'), '廣告中：不當直播結束');
});

test('0.12.0 Codex驗收#2 標記消失計時到期時播放器 ID 剛好變成別支（轉場、沒有 ad-showing、到期前沒有音訊回呼或送件）→ 不關字幕、走轉場；ID 回來後恢復', async () => {
  const env = ytEnv();
  await turnOn(env);
  env.yt.badge.shown = false;
  reply(last(env, POLL), 200, pollReply('ready', 0));
  await settle(env);
  env.yt.data.vid = YT_ID2;   // 計時器設好之後才轉場
  env.clock.runTimers(3000);   // 先到期的是 3 秒計時器（比取件計時器早排）
  assert.deepEqual(env.by('live-stop').map((d) => d.reason), ['switch'], '當轉場，不是直播結束');
  assert.notEqual(toastText(env), us.MESSAGES.en.liveNotLive);
  env.yt.data.vid = YT_ID;
  env.yt.badge.shown = true;
  env.clock.runTimers(500);
  reply(last(env, '/api/settings'), 200, SETTINGS());
  await settle(env);
  assert.equal(env.yt.video.captures, 2, 'ID 回來後恢復');
  assert.ok(last(env, START));
});

test('0.12.0 Codex#2 暫停或廣告暫停期間換頁離開那支直播：取消待恢復監聽與廣告計時器、開關關掉；回到同一支再播放不自動開', async () => {
  const p = ytEnv();
  await turnOn(p);
  p.yt.video.fire('pause');
  goTo(p, 'https://www.youtube.com/');
  p.dom.document.fire('yt-navigate-finish');
  goTo(p, YT_WATCH);
  p.dom.document.fire('yt-navigate-finish');
  play(p, p.yt.video);
  await settle(p);
  assert.equal(pending(p, '/api/settings').length, 0, '暫停 → 首頁 → 回到同一支 → 播放：不自動開');
  key(p);
  assert.deepEqual(p.by('live-toggle').map((d) => d.to), ['on', 'on'], '開關已關（下一次快捷鍵是開啟）');
  const a = ytEnv();
  await turnOn(a);
  a.yt.player.classList.add('ad-showing');
  feed(a, 1);
  goTo(a, 'https://www.youtube.com/');
  a.dom.document.fire('yt-navigate-finish');
  assert.equal(a.clock.timers.size, 0, '廣告計時器取消');
  goTo(a, YT_WATCH);
  a.dom.document.fire('yt-navigate-finish');
  a.yt.player.classList.remove('ad-showing');
  a.clock.runTimers();
  assert.equal(pending(a, '/api/settings').length, 0, '廣告暫停 → 首頁 → 回到同一支：不自動開');
  const s = ytEnv();
  await turnOn(s);
  s.yt.video.fire('pause');
  s.dom.document.fire('yt-navigate-finish');   // 同一支影片內的換頁事件（例如留言區連結）不算離開
  play(s, s.yt.video);
  assert.ok(last(s, '/api/settings'), '沒離開：照常恢復');
});

test('0.12.0 修訂2 影片身分：設定回來時已換片 → 不擷取；進行中換到別支（yt-navigate-finish、下一次送件、取件後渲染前）→ 停止並清掉開關；網址沒變、播放器換成別支（loadedmetadata）→ 停止；播放器回報和網址不同（換片途中）→ 不開', async () => {
  const a = ytEnv();
  key(a);
  goTo(a, YT_WATCH2);
  reply(last(a, '/api/settings'), 200, SETTINGS());
  await settle(a);
  assert.equal(a.yt.video.captures, 0);
  assert.equal(pending(a, START).length, 0);
  const b = ytEnv();
  await turnOn(b);
  goTo(b, YT_WATCH2);
  b.yt.data.vid = YT_ID2;
  b.dom.document.fire('yt-navigate-finish');
  assert.deepEqual(last(b, STOP).body, { sessionId: SID });
  assert.deepEqual(b.by('live-stop').map((d) => d.reason), ['nav']);
  key(b);
  assert.deepEqual(b.by('live-toggle').map((d) => d.to), ['on', 'on'], '開關已清掉');
  const c = ytEnv();
  await turnOn(c);
  c.yt.data.vid = YT_ID2;
  c.yt.video.fire('loadedmetadata');
  reply(last(c, POLL), 200, pollReply('ready', 1, [ytItem]));
  await settle(c);
  assert.deepEqual(c.by('live-stop').map((x) => x.reason), ['switch'], '/watch 綁定後播放器回報別支（可能是廣告）＝轉場：停掉會話但不當換頁');
  key(c);
  assert.deepEqual(c.by('live-toggle').map((x) => x.to), ['on', 'off'], '開關留著（下一次快捷鍵是關閉）');
  const ch = makeEnv({ href: 'https://www.youtube.com/@news/live', gmStore: paired() });
  await turnOn(ch);
  ch.yt.data.vid = YT_ID2;
  ch.yt.video.fire('loadedmetadata');
  assert.deepEqual(last(ch, STOP).body, { sessionId: SID });
  assert.deepEqual(ch.by('live-stop').map((d) => d.reason), ['nav'], '@handle/live 以播放器為準：loadedmetadata 換片 → 停');
  const d = ytEnv();
  await readyOn(d);
  goTo(d, YT_WATCH2);
  feed(d);
  assert.equal(pending(d, CHUNK).length, 0, '送件前比對');
  assert.deepEqual(d.by('live-stop').map((x) => x.reason), ['nav']);
  const e = ytEnv();
  await turnOn(e);
  goTo(e, YT_WATCH2);
  const made = [];
  const ce = e.dom.document.createElement;
  e.dom.document.createElement = (t) => { made.push(t); return ce(t); };
  reply(last(e, POLL), 200, pollReply('ready', 1, [ytItem]));
  await settle(e);
  assert.ok(!made.includes('span'), '渲染前比對：舊影片的句子一句都沒畫');
  assert.deepEqual(cues(e), []);
  assert.deepEqual(e.by('live-stop').map((x) => x.reason), ['nav']);
  const f = ytEnv();
  f.yt.data.vid = YT_ID2;
  key(f);
  assert.equal(f.requests.length, 0, '換片途中不開');
});

test('0.12.0 修訂2 @handle/live 以播放器載入的影片 ID 為準（拿不到 getVideoData 用頁面標記）、都拿不到不開；從首頁（沒有播放器）換頁進直播也能開', async () => {
  const HANDLE = 'https://www.youtube.com/@news/live';
  const h = makeEnv({ href: HANDLE, gmStore: paired() });
  await turnOn(h);
  assert.equal(h.yt.video.captures, 1);
  h.yt.data.vid = YT_ID2;
  reply(last(h, POLL), 200, pollReply('ready', 1, [ytItem]));
  await settle(h);
  assert.deepEqual(h.by('live-stop').map((x) => x.reason), ['nav'], '播放器換成別支');
  const iso = makeEnv({ href: HANDLE, gmStore: paired(), page: { gvd: false } });
  await turnOn(iso);
  assert.equal(iso.yt.video.captures, 1, '用頁面標記');
  assert.equal(iso.by('live-probe')[0].gvd, false);
  const none = makeEnv({ href: HANDLE, gmStore: paired(), page: { gvd: false, pageId: '' } });
  key(none);
  assert.equal(none.requests.length, 0);
  const home = makeEnv({ href: 'https://www.youtube.com/', gmStore: paired() });
  await settle(home);
  assert.equal(home.yt, null);
  goTo(home, YT_WATCH);
  const pg = youtubePage(home.dom);
  home.dom.document.fire('yt-navigate-finish');
  await turnOn(home);
  assert.equal(pg.video.captures, 1);
  assert.equal(last(home, POLL).body.sessionId, SID);
});

test('0.12.0 修訂3 廣告：進行中出現 ad-showing → 停掉會話（中止在飛的請求、送 /stop、關 AudioContext、停音軌）、提示廣告中、開關留著、晚到的回應不理；廣告結束 → 同一支影片才讀設定開新會話', async () => {
  const env = ytEnv();
  await readyOn(env);
  feed(env);
  const c = last(env, CHUNK);
  env.yt.player.classList.add('ad-showing');
  feed(env, 1);
  assert.ok(c.aborted);
  assert.deepEqual(last(env, STOP).body, { sessionId: SID });
  assert.equal(env.audio.contexts[0].closed, 1);
  assert.equal(env.yt.track.stopped, true);
  assert.equal(toastText(env), us.MESSAGES.en.liveAd);
  assert.deepEqual(env.by('live-stop').map((d) => d.reason), ['ad']);
  const n = env.requests.length;
  reply(c, 202, { accepted: true, dropped: false, state: 'ready', errorCode: null });
  await settle(env);
  env.clock.runTimers(500);
  env.clock.runTimers(500);
  assert.equal(env.requests.length, n, '晚到的回應與廣告中都不送');
  env.yt.player.classList.remove('ad-showing');
  env.clock.runTimers(500);
  reply(last(env, '/api/settings'), 200, SETTINGS());
  await settle(env);
  assert.equal(env.yt.video.captures, 2);
  reply(last(env, START), 200, { sessionId: SID2, state: 'ready', errorCode: null });
  await settle(env);
  assert.deepEqual(last(env, POLL).body, { sessionId: SID2, after: 0, waitMs: 0 });
  assert.deepEqual(env.by('live-toggle').map((d) => d.trigger), ['key', 'ad-end']);
});

test('0.12.0 修訂3 廣告中啟動、廣告中關閉、廣告中換片、播放器被替換、暫停後廣告的 playing', async () => {
  const s = ytEnv();
  s.yt.player.classList.add('ad-showing');
  key(s);
  reply(last(s, '/api/settings'), 200, SETTINGS());
  await settle(s);
  assert.equal(s.yt.video.captures, 0, '廣告中啟動：不擷取');
  assert.equal(pending(s, START).length, 0);
  assert.equal(toastText(s), us.MESSAGES.en.liveAd);
  s.yt.player.classList.remove('ad-showing');
  s.clock.runTimers(500);
  reply(last(s, '/api/settings'), 200, SETTINGS());
  await settle(s);
  assert.equal(s.yt.video.captures, 1);
  assert.ok(last(s, START));

  const q = ytEnv();
  await turnOn(q);
  q.yt.player.classList.add('ad-showing');
  feed(q, 1);
  key(q);
  assert.equal(q.clock.timers.size, 0, '廣告中關閉：計時器清掉');
  q.yt.player.classList.remove('ad-showing');
  q.clock.runTimers();
  assert.equal(pending(q, '/api/settings').length, 0);
  assert.deepEqual(q.by('live-toggle').map((d) => d.to), ['on', 'off']);

  const m = ytEnv();
  await turnOn(m);
  m.yt.player.classList.add('ad-showing');
  feed(m, 1);
  goTo(m, YT_WATCH2);
  m.yt.player.classList.remove('ad-showing');
  m.clock.runTimers(500);
  assert.equal(pending(m, '/api/settings').length, 0, '廣告中換片：不開');
  key(m);
  assert.deepEqual(m.by('live-toggle').map((d) => d.to), ['on', 'on'], '開關已清掉');

  const r = ytEnv();
  await turnOn(r);
  r.yt.player.classList.add('ad-showing');
  feed(r, 1);
  r.yt.flexy.removeChild(r.yt.player);
  const np = youtubePlayer(r.dom);
  r.yt.flexy.appendChild(np.player);
  r.clock.runTimers(500);
  reply(last(r, '/api/settings'), 200, SETTINGS());
  await settle(r);
  assert.equal(np.video.captures, 1, '播放器被替換：擷取新的');
  assert.equal(hostEl(r).parentNode, r.dom.html, '字幕層留在頁面上（page 模式），改跟著新的影片');
  assert.equal(hostEl(r).style.props.visibility, 'visible');

  const p = ytEnv();
  await turnOn(p);
  p.yt.video.fire('emptied');
  p.yt.player.classList.add('ad-showing');
  play(p, p.yt.video);
  reply(last(p, '/api/settings'), 200, SETTINGS());
  await settle(p);
  assert.equal(p.yt.video.captures, 1, '廣告的 playing 不擷取廣告聲音');
  assert.equal(pending(p, START).length, 0);
  p.yt.player.classList.remove('ad-showing');
  p.clock.runTimers(500);
  reply(last(p, '/api/settings'), 200, SETTINGS());
  await settle(p);
  assert.equal(p.yt.video.captures, 2);

  const z = ytEnv();
  await turnOn(z);
  z.yt.player.classList.add('ad-showing');
  feed(z, 1);
  z.yt.video.paused = true;   // 廣告中使用者按了暫停
  z.yt.player.classList.remove('ad-showing');
  z.clock.runTimers(500);
  assert.equal(pending(z, '/api/settings').length, 0, '廣告結束但暫停中：先不開');
  z.yt.video.paused = false;
  z.clock.runTimers(500);
  assert.ok(last(z, '/api/settings'), '繼續播放才開');
});

test('0.12.0 修訂3 廣告：送件前（pump）也檢查——沒有新音訊、只有取件計時器到時也停；Codex#1 轉場：ad-showing 出現前、拿掉後播放器回報別支 ID → 兩側都不上傳、不重開，開關留著；播放器回到綁定的影片才開新會話', async () => {
  const pp = ytEnv();
  await readyOn(pp);
  pp.yt.player.classList.add('ad-showing');
  pp.clock.runTimers(400);
  assert.deepEqual(pp.by('live-stop').map((d) => d.reason), ['ad']);
  assert.equal(pending(pp, POLL).length, 0);
  const env = ytEnv();
  await readyOn(env);
  const chunks = () => env.requests.filter((r) => r.path === CHUNK).length;
  env.yt.data.vid = YT_ID2;   // 廣告開始：播放器先換成廣告的 ID、class 還沒加
  const h = env.audio.procs[env.audio.procs.length - 1].onaudioprocess;   // 送滿 0.5 秒（停掉後的回呼照樣呼叫）
  for (let i = 0; i < 6; i++) h({ inputBuffer: { getChannelData: () => new Float32Array(4096).fill(0.05) } });
  assert.equal(chunks(), 0, 'class 出現前：不上傳');
  assert.equal(env.audio.contexts[0].closed, 1, '丟掉累積到一半的音訊');
  assert.deepEqual(last(env, STOP).body, { sessionId: SID });
  env.yt.player.classList.add('ad-showing');
  env.clock.runTimers(500);
  env.yt.player.classList.remove('ad-showing');   // 廣告結束：class 先拿掉、播放器還回報廣告的 ID
  env.clock.runTimers(500);
  env.clock.runTimers(500);
  assert.equal(pending(env, '/api/settings').length, 0, 'class 拿掉後播放器仍是別支：不重開');
  assert.equal(env.yt.video.captures, 1);
  assert.equal(chunks(), 0);
  env.yt.data.vid = YT_ID;   // 播放器回到綁定的影片
  env.clock.runTimers(500);
  reply(last(env, '/api/settings'), 200, SETTINGS());
  await settle(env);
  assert.equal(env.yt.video.captures, 2);
  assert.ok(last(env, START), '回到同一支才開新會話');
  assert.deepEqual(env.by('live-toggle').map((d) => d.to), ['on', 'on'], '開關沒被清掉（沒有使用者關閉）');
  assert.deepEqual(env.by('live-stop').map((d) => d.reason), ['switch']);
});

test('0.12.0 懸浮球小面板：YouTube 直播頁有「直播字幕」列；0.15.48 起一般影片（直播標記看不到）有「影片語音字幕」列；首頁沒有', async () => {
  const click = (el) => { for (const l of [...el.ls]) if (l.type === 'click') l.fn({ type: 'click', isTrusted: true, target: el, preventDefault() {}, stopPropagation() {} }); };
  const hasRow = async (env, label = us.MESSAGES.en.liveTitle) => {
    await settle(env);
    const root = env.dom.document.getElementById('yakuru-ball')._shadow;
    click(find(root, 'ball')[0]);
    return [...root.descendants()].some((e) => e.getAttribute('aria-label') === label);
  };
  assert.equal(await hasRow(ytEnv()), true);
  assert.equal(await hasRow(ytEnv({ live: false })), false, '一般影片不是「直播字幕」');
  assert.equal(await hasRow(ytEnv({ live: false }), us.MESSAGES.en.vodTitle), true, '一般影片是「影片語音字幕」');
  assert.equal(await hasRow(makeEnv({ href: 'https://www.youtube.com/', gmStore: paired() })), false);
  assert.equal(await hasRow(makeEnv({ href: 'https://www.youtube.com/', gmStore: paired() }), us.MESSAGES.en.vodTitle), false);
});

test('0.12.0 靜態：YouTube 的選擇器與 class 名稱集中成常數（各只出現一次）', () => {
  for (const s of ["'#movie_player'", "'video.html5-main-video'", "'.ytp-live-badge'", "'ad-showing'", "'ytd-watch-flexy[video-id]'", "'yt-navigate-finish'"]) {
    assert.equal(SOURCE.split(s).length - 1, 1, s);
  }
});

test('0.13.0 快速模式：PLAMO_* 錯誤碼＝停止並提示改回 Claude（三語都有 livePlamo）；不在清單的碼照舊是可重試', () => {
  for (const code of ['PLAMO_MISSING', 'PLAMO_LOAD_FAILED', 'PLAMO_CRASHED', 'PLAMO_LANG_UNSUPPORTED']) {
    assert.deepEqual(us.liveStatusOf('error', code), { key: 'livePlamo', fatal: true }, code);
  }
  assert.deepEqual(us.liveStatusOf('error', 'PLAMO_SOMETHING_NEW'), { key: 'liveRetry', fatal: false });
  for (const lang of ['zh-TW', 'en', 'ja']) assert.match(us.MESSAGES[lang].livePlamo, /Claude/, lang);
  assert.equal(us.VERSION, '0.15.77');
});
test('0.15.27 辨識引擎 Haas：HAAS_UNAVAILABLE／HAAS_MODEL_MISSING＝終止並顯示專屬提示（三語都寫明 speech serve 與改回 Whisper）；/start 就回錯誤、中途才出錯都一樣停止、送 /stop、不再送音訊', async () => {
  assert.deepEqual(us.liveStatusOf('error', 'HAAS_UNAVAILABLE'), { key: 'liveHaas', fatal: true });
  assert.deepEqual(us.liveStatusOf('error', 'HAAS_MODEL_MISSING'), { key: 'liveHaasModel', fatal: true });
  assert.deepEqual(us.liveStatusOf('error', 'HAAS_SOMETHING_NEW'), { key: 'liveRetry', fatal: false }, '不在清單的碼照舊是可重試');
  assert.deepEqual(us.liveIssueOf({ status: 503, json: { error: { code: 'HAAS_UNAVAILABLE' } } }), { key: 'liveHaas', act: 'stop', code: 'HAAS_UNAVAILABLE' });
  for (const lang of LANGS) {
    for (const k of ['liveHaas', 'liveHaasModel']) {
      assert.ok(us.MESSAGES[lang][k].includes('speech serve'), `${lang} ${k}：寫明要開 speech serve`);
      assert.ok(us.MESSAGES[lang][k].includes('Whisper'), `${lang} ${k}：寫明可改回 Whisper`);
    }
    assert.notEqual(us.MESSAGES[lang].liveHaas, us.MESSAGES[lang].liveHaasModel, lang);
  }
  assert.equal(us.MESSAGES['zh-TW'].liveHaas, '連不上 Haas：請先啟動 speech serve，或到設定頁把辨識引擎改回 Whisper');
  // /start 就回錯誤（服務沒開）：不進「稍後自動重試」，直接停
  const env = makeEnv({ gmStore: paired() });
  key(env);
  reply(last(env, '/api/settings'), 200, SETTINGS());
  await settle(env);
  reply(last(env, START), 200, { sessionId: SID, state: 'error', errorCode: 'HAAS_UNAVAILABLE', whisperState: 'error', device: null });
  await settle(env);
  assert.equal(toastText(env), us.MESSAGES.en.liveHaas);
  assert.deepEqual(last(env, STOP).body, { sessionId: SID });
  assert.equal(env.audio.contexts[0].closed, 1, '停止擷取');
  assert.equal(pending(env, POLL).length + pending(env, CHUNK).length, 0, '不再取件、不再送音訊');
  assert.ok(env.by('live-stop').length >= 1);
  // 中途才出錯（speech serve 被關掉、連續幾段失敗）：取件回來是 error
  const env2 = makeEnv({ gmStore: paired() });
  await turnOn(env2);
  reply(last(env2, POLL), 200, pollReply('error', 0, [], 'HAAS_UNAVAILABLE'));
  await settle(env2);
  assert.equal(toastText(env2), us.MESSAGES.en.liveHaas);
  assert.deepEqual(last(env2, STOP).body, { sessionId: SID });
  assert.equal(pending(env2, POLL).length + pending(env2, CHUNK).length, 0);
  // 上傳音訊的回應帶 error 也一樣
  const env3 = makeEnv({ gmStore: paired() });
  await turnOn(env3);
  reply(last(env3, POLL), 200, pollReply('ready'));
  await settle(env3);
  feed(env3);
  await settle(env3);
  reply(last(env3, CHUNK), 202, { accepted: false, dropped: false, state: 'error', errorCode: 'HAAS_MODEL_MISSING', whisperState: 'error', device: null });
  await settle(env3);
  assert.equal(toastText(env3), us.MESSAGES.en.liveHaasModel);
  assert.deepEqual(last(env3, STOP).body, { sessionId: SID });
});

test('0.15.41 伺服器這次沒有實例（noInstance: true，錯誤碼仍是 WHISPER_LOAD_FAILED）：顯示「請重新啟動伺服器」並停止；舊伺服器（不帶旗標）照舊「語音模型載入失敗」；舊腳本配新伺服器照錯誤碼停', async () => {
  // 純邏輯
  assert.deepEqual(us.liveStatusOf('error', 'WHISPER_LOAD_FAILED', true), { key: 'liveNoInstance', fatal: true });
  assert.deepEqual(us.liveStatusOf('error', 'PLAMO_LOAD_FAILED', true), { key: 'liveNoInstance', fatal: true });
  assert.deepEqual(us.liveStatusOf('error', 'WHISPER_LOAD_FAILED'), { key: 'liveLoadFail', fatal: true }, '舊伺服器＋新腳本');
  assert.deepEqual(us.liveStatusOf('error', 'WHISPER_LOAD_FAILED', false), { key: 'liveLoadFail', fatal: true });
  assert.deepEqual(us.liveStatusOf('ready', null, true), { key: null, fatal: false }, '只有 error 才看旗標');
  assert.deepEqual(us.liveStatusOf('loading', null, true), { key: 'liveLoading', fatal: false });
  const base = { state: 'error', errorCode: 'WHISPER_LOAD_FAILED', cursor: 0, items: [] };
  assert.deepEqual(us.livePollView({ ...base, noInstance: true }), { state: 'error', errorCode: 'WHISPER_LOAD_FAILED', cursor: 0, items: [], noInstance: true });
  assert.deepEqual(us.livePollView(base), { state: 'error', errorCode: 'WHISPER_LOAD_FAILED', cursor: 0, items: [] }, '沒帶旗標：形狀和以前一樣');
  assert.ok(!('noInstance' in us.livePollView({ ...base, noInstance: 'yes' })), '只認 true');
  // 舊腳本（0.15.18 快照）配新伺服器：不認得 noInstance，照錯誤碼停在「語音模型載入失敗」
  const old = require(path.join(__dirname, '..', 'test-fixtures', 'translate-0.15.18.user.js'));
  const ov = old.livePollView({ ...base, noInstance: true });
  assert.deepEqual(old.liveStatusOf(ov.state, ov.errorCode, true), { key: 'liveLoadFail', fatal: true }, '舊腳本＋新伺服器');
  // 三語
  for (const lang of LANGS) {
    const m = us.MESSAGES[lang].liveNoInstance;
    assert.ok(typeof m === 'string' && m.trim(), lang);
    assert.notEqual(m, us.MESSAGES[lang].liveLoadFail, lang);
  }
  assert.equal(us.MESSAGES['zh-TW'].liveNoInstance, '語音辨識這次沒有啟動，請重新啟動伺服器');
  assert.match(us.MESSAGES.en.liveNoInstance, /Restart the server/);
  assert.match(us.MESSAGES.ja.liveNoInstance, /サーバーを再起動/);
  // 瀏覽器段：/start 就回、取件回來、上傳音訊回來，三條路都停止並顯示專屬提示（介面語言照設定）
  for (const lang of LANGS) {
    const env = makeEnv({ gmStore: paired({ uiLang: lang }) });
    key(env);
    reply(last(env, '/api/settings'), 200, SETTINGS({}, { uiLang: lang }));
    await settle(env);
    reply(last(env, START), 200, { sessionId: SID, state: 'error', errorCode: 'WHISPER_LOAD_FAILED', whisperState: 'error', device: null, noInstance: true });
    await settle(env);
    assert.equal(toastText(env), us.MESSAGES[lang].liveNoInstance, lang);
    assert.deepEqual(last(env, STOP).body, { sessionId: SID });
    assert.equal(env.audio.contexts[0].closed, 1, '停止擷取');
    assert.equal(pending(env, POLL).length + pending(env, CHUNK).length, 0, '不再取件、不再送音訊');
  }
  const env2 = makeEnv({ gmStore: paired() });
  await turnOn(env2, { state: 'loading' });
  reply(last(env2, POLL), 200, { ...pollReply('error', 0, [], 'WHISPER_LOAD_FAILED'), whisperState: 'error', noInstance: true });
  await settle(env2);
  assert.equal(toastText(env2), us.MESSAGES.en.liveNoInstance);
  assert.deepEqual(last(env2, STOP).body, { sessionId: SID });
  assert.equal(pending(env2, POLL).length + pending(env2, CHUNK).length, 0);
  assert.ok(env2.by('live-state').some((d) => d.noInstance === true), '診斷記 noInstance');
  const env3 = makeEnv({ gmStore: paired() });
  await turnOn(env3);
  reply(last(env3, POLL), 200, pollReply('ready'));
  await settle(env3);
  feed(env3);
  await settle(env3);
  reply(last(env3, CHUNK), 202, { accepted: false, dropped: false, state: 'error', errorCode: 'WHISPER_LOAD_FAILED', whisperState: 'error', device: null, noInstance: true });
  await settle(env3);
  assert.equal(toastText(env3), us.MESSAGES.en.liveNoInstance);
  assert.deepEqual(last(env3, STOP).body, { sessionId: SID });
  // 舊伺服器（同樣的錯誤、不帶旗標）：照舊「語音模型載入失敗」並停止
  const env4 = makeEnv({ gmStore: paired() });
  await turnOn(env4, { state: 'loading' });
  reply(last(env4, POLL), 200, pollReply('error', 0, [], 'WHISPER_LOAD_FAILED'));
  await settle(env4);
  assert.equal(toastText(env4), us.MESSAGES.en.liveLoadFail);
  assert.deepEqual(last(env4, STOP).body, { sessionId: SID });
  assert.ok(!env4.by('live-state').some((d) => 'noInstance' in d), '沒旗標時診斷形狀照舊');
});

test('0.15.29 字幕層的提示框帶介面語言的 lang 與字型（宿主是 all:initial，不設就是瀏覽器預設的襯線字）：三種介面語言各自一套、和字幕行同一份字型表', async () => {
  const want = { 'zh-TW': 'zh-Hant-TW', en: 'en', ja: 'ja' };
  const fonts = new Set();
  for (const lang of LANGS) {
    const env = makeEnv({ gmStore: paired({ uiLang: lang }) });
    key(env);
    reply(last(env, '/api/settings'), 200, SETTINGS({}, { uiLang: lang }));
    await settle(env);
    reply(last(env, START), 200, { sessionId: SID, state: 'error', errorCode: 'HAAS_UNAVAILABLE', whisperState: 'error', device: null });
    await settle(env);
    assert.equal(toastText(env), us.MESSAGES[lang].liveHaas, lang);
    const el = find(shadow(env), 'toast')[0];
    assert.equal(el.getAttribute('lang'), want[lang], lang);
    const font = el.style.getPropertyValue('font-family');
    assert.equal(font, us.fontFamilyFor(want[lang]), lang);
    assert.ok(/sans-serif$/.test(font), `${lang}：無襯線`);
    fonts.add(font);
  }
  assert.equal(fonts.size, 3, '三種語言字型各不相同');
});

test('0.15.27 Haas 錯誤後可恢復：停止後不自動重開（不會一直重試）；使用者再按一次 → 新的 /start，這次 ready 就照常取件、出字；還是錯就再顯示一次提示', async () => {
  const env = makeEnv({ gmStore: paired() });
  await turnOn(env, { state: 'loading' });
  reply(last(env, POLL), 200, pollReply('error', 0, [], 'HAAS_UNAVAILABLE'));
  await settle(env);
  reply(last(env, STOP), 200, { ok: true });
  const starts = () => env.requests.filter((r) => r.path === START).length;
  assert.equal(starts(), 1);
  // 放著不管：沒有任何重試（擷取已經停了，也沒有音訊可送）
  assert.equal(env.audio.contexts[0].closed, 1);
  env.clock.runTimers(60000);
  await settle(env);
  assert.equal(starts(), 1, '不自動重開');
  assert.equal(pending(env, POLL).length + pending(env, CHUNK).length, 0);
  // 再按一次，伺服器還是連不上 Haas（/start 直接回 error）
  key(env);
  reply(last(env, '/api/settings'), 200, SETTINGS());
  await settle(env);
  assert.equal(starts(), 2, '使用者再按才送新的 /start');
  reply(last(env, START), 200, { sessionId: SID2, state: 'error', errorCode: 'HAAS_UNAVAILABLE', whisperState: 'error', device: null });
  await settle(env);
  assert.equal(toastText(env), us.MESSAGES.en.liveHaas);
  assert.deepEqual(last(env, STOP).body, { sessionId: SID2 });
  reply(last(env, STOP), 200, { ok: true });
  // 開了 speech serve（或在設定頁改回 Whisper）之後再按：照常
  const SID3 = 'c3'.repeat(16);
  await turnOn(env, { sid: SID3 });
  assert.equal(starts(), 3);
  const p = last(env, POLL);
  assert.deepEqual(p.body, { sessionId: SID3, after: 0, waitMs: 0 });
  reply(p, 200, pollReply('ready', 1, [{ id: 1, src: 'こんにちは', dst: '你好', lang: 'ja', skipped: false, error: null, audioMs: 900 }]));
  await settle(env);
  assert.ok(cues(env).some((c) => c.some((l) => l.text === '你好')), '恢復後照常出字');
  assert.equal(toastText(env), '', '錯誤提示收掉');
});
test('Codex#4 終止錯誤和退回原文的最後一句同一次回來：先畫出最後一句，停止時保留它並顯示錯誤提示（不清空字幕）', async () => {
  const env = makeEnv({ gmStore: paired() });
  await turnOn(env);
  reply(last(env, POLL), 200, pollReply('error', 1, [
    { id: 1, src: '今日はここまで', dst: '今日はここまで', lang: 'ja', skipped: false, error: null, audioMs: 900 }], 'PLAMO_CRASHED'));
  await settle(env);
  assert.deepEqual(cues(env), [[{ text: '今日はここまで', lang: 'zh-Hant-TW' }]], '最後一句（原文）留在畫面上');
  assert.equal(toastText(env), us.MESSAGES.en.livePlamo);
  assert.ok(env.by('live-stop').length >= 1, '已停止');
  // 沒有新句子的終止錯誤：照舊只顯示提示
  const env2 = makeEnv({ gmStore: paired() });
  await turnOn(env2);
  reply(last(env2, POLL), 200, pollReply('error', 0, [], 'PLAMO_CRASHED'));
  await settle(env2);
  assert.deepEqual(cues(env2), []);
  assert.equal(toastText(env2), us.MESSAGES.en.livePlamo);
});
// ===========================================================================
// 暫定字幕（plans/imt-lite-live-interim.md 包 5、修訂 2）
// ===========================================================================

test('暫定字幕 livePollView：舊伺服器（沒有 interimRev）→ 輸出不帶 interim 鍵、形狀不變；有 interimRev → interimRev＋interim（null 或整理過的物件，形狀不對當 null）；定稿項目的 uttId／送出時間有才帶', () => {
  const base = { state: 'ready', errorCode: null, cursor: 1, droppedMs: 0, items: [{ id: 1, src: 'a', dst: 'b', lang: 'ja', skipped: false, error: null }] };
  const old = us.livePollView(base);
  assert.deepEqual(Object.keys(old).sort(), ['cursor', 'errorCode', 'items', 'state']);
  assert.deepEqual(old.items[0], { id: 1, src: 'a', dst: 'b', lang: 'ja', skipped: false, error: '', reason: '' });
  assert.deepEqual(us.livePollView({ ...base, interimRev: 'x', interim: { uttId: 1, src: 'a' } }).interim, undefined, 'interimRev 不是整數＝舊伺服器');
  const v0 = us.livePollView({ ...base, interimRev: 3, interim: null });
  assert.deepEqual([v0.interimRev, v0.interim], [3, null]);
  const v1 = us.livePollView({ ...base, interimRev: 4, interim: { uttId: 2, src: '今日は', dst: '', lang: 'ja', audioMs: 1500, whisperMs: 30, firstSentAt: 1000, lastSentAt: 2000, extra: 1 } });
  assert.deepEqual(v1.interim, { uttId: 2, src: '今日は', dst: '', lang: 'ja', audioMs: 1500, whisperMs: 30, firstSentAt: 1000 });
  for (const bad of [{ src: 'a' }, { uttId: 'x', src: 'a' }, { uttId: 1, src: 3 }, 'x', []]) assert.equal(us.livePollView({ ...base, interimRev: 5, interim: bad }).interim, null, JSON.stringify(bad));
  const v2 = us.livePollView({ ...base, items: [{ id: 1, src: 'a', dst: 'b', lang: 'ja', skipped: false, error: null, uttId: 2, firstSentAt: 1000, lastSentAt: 3000, waitedMs: 5 }] });
  assert.deepEqual(v2.items[0], { id: 1, src: 'a', dst: 'b', lang: 'ja', skipped: false, error: '', reason: '', uttId: 2, firstSentAt: 1000, lastSentAt: 3000 });
});

test('暫定字幕 liveInterimNext：舊伺服器不動；版本比手上新才採用（舊快照整份不採用）；null＝清除；內容沒變不更新時間；8 秒沒更新自動清掉；同一次回來的定稿編號 ≥ 暫定 → 清掉', () => {
  const it = (uttId, src, dst = '') => ({ uttId, src, dst, lang: 'ja', audioMs: 1, whisperMs: 1, firstSentAt: 0 });
  const view = (interimRev, interim, items = []) => ({ state: 'ready', items, ...(interimRev === undefined ? {} : { interimRev, interim }) });
  assert.equal(us.liveInterimNext(null, view(undefined), 0), null);
  let s = us.liveInterimNext(null, view(1, it(1, 'あ')), 100);
  assert.deepEqual(s, { rev: 1, it: it(1, 'あ'), at: 100 });
  assert.equal(us.liveInterimNext(s, view(0, null), 200), s, '舊快照：不採用');
  const same = us.liveInterimNext(s, view(2, it(1, 'あ')), 300);
  assert.deepEqual([same.rev, same.at], [2, 100], '內容沒變：時間不更新');
  s = us.liveInterimNext(same, view(3, it(1, 'あい', '啊')), 400);
  assert.deepEqual([s.rev, s.it.src, s.it.dst, s.at], [3, 'あい', '啊', 400]);
  assert.equal(us.liveInterimNext(s, view(3, it(1, 'あい', '啊')), 400 + 8001).it, null, '8 秒沒更新 → 清掉');
  assert.equal(us.liveInterimNext(s, view(4, null), 500).it, null);
  assert.equal(us.liveInterimNext(s, view(4, it(1, 'あい')), 500, 8000).it.uttId, 1);
  assert.equal(us.liveInterimNext(s, view(4, it(1, 'あいう'), [{ id: 1, uttId: 1 }]), 500).it, null, '同一次回來的定稿 ≥ 暫定的編號');
  assert.equal(us.liveInterimNext(s, view(4, it(2, 'か'), [{ id: 1, uttId: 1 }]), 500).it.uttId, 2, '較舊句的定稿不清新句的暫定');
});

test('暫定字幕 liveWantsInterim／liveTailFit：只有 settings.live.interim === true 才要；太長的暫定只留結尾（全形字算 1、其他算 0.55 個字寬）前面補 …', () => {
  assert.equal(us.liveWantsInterim({ live: { interim: true } }), true);
  for (const s of [{ live: { interim: 'true' } }, { live: {} }, {}, null]) assert.equal(us.liveWantsInterim(s), false, JSON.stringify(s));
  assert.equal(us.liveTailFit('今日はいい天気', 20), '今日はいい天気');
  assert.equal(us.liveTailFit('一二三四五六七八九十', 5), '…七八九十');
  const en = us.liveTailFit('the quick brown fox jumps over the lazy dog', 10);
  assert.ok(en.startsWith('…') && 'the quick brown fox jumps over the lazy dog'.endsWith(en.slice(1)) && en.length - 1 <= Math.floor(9 / 0.55), en);
});

const INTERIM_SETTINGS = (live = {}, general = {}) => SETTINGS({ interim: true, ...live }, general);
const interimCue = (env) => find(shadow(env), 'cue').filter((c) => c.classList.contains('interim')).map((c) => c.children.map((l) => ({ text: l.textContent, lang: l.getAttribute('lang') })));
const finalCues = (env) => find(shadow(env), 'cue').filter((c) => !c.classList.contains('interim')).map((c) => c.children.map((l) => l.textContent));
const pollIR = (cursor, items, interimRev, interim) => ({ ...pollReply('ready', cursor, items), interimRev, interim });

test('暫定字幕（畫面）：設定開著 → /start 帶 interim:true；伺服器回 interimRev 後取件原樣帶回；暫定畫在定稿下方一列（有譯文用譯文、沒有用原文；僅顯示譯文模式也顯示原文）；同句定稿回來時暫定那列消失、定稿出現；診斷記首字與定稿的毫秒數、不含文字', async () => {
  const env = makeEnv({ gmStore: paired() });
  await turnOn(env, { settings: INTERIM_SETTINGS({}, { displayMode: 'translation' }) });
  assert.deepEqual(env.requests[1].body, { targetLang: 'zh-TW', interim: true });
  let p = last(env, POLL);
  assert.deepEqual(p.body, { sessionId: SID, after: 0, waitMs: 0 }, '還不知道伺服器支不支援：照舊');
  const now = Date.now();
  reply(p, 200, pollIR(1, [{ id: 1, src: '前の文', dst: '上一句', lang: 'ja', skipped: false, error: null, audioMs: 900, uttId: 1, firstSentAt: now - 3000, lastSentAt: now - 1000 }],
    2, { uttId: 2, src: '今日は', dst: '', lang: 'ja', audioMs: 1500, whisperMs: 30, firstSentAt: now - 800 }));
  await settle(env);
  assert.deepEqual(finalCues(env), [['上一句']]);
  assert.deepEqual(interimCue(env), [[{ text: '今日は', lang: 'ja' }]], '沒有譯文：顯示原文（僅顯示譯文模式也一樣）');
  const stack = find(shadow(env), 'stack')[0];
  assert.ok(stack.classList.contains('on'));
  assert.equal(stack.children[stack.children.length - 1].classList.contains('interim'), true, '暫定在最下面');
  feed(env);
  reply(last(env, CHUNK), 202, { accepted: true, dropped: false, state: 'ready', errorCode: null });
  await settle(env);
  p = last(env, POLL);
  assert.deepEqual(p.body, { sessionId: SID, after: 1, waitMs: 0, interimRev: 2 }, '伺服器的 interimRev 原樣帶回');
  reply(p, 200, pollIR(1, [], 3, { uttId: 2, src: '今日はいい', dst: '今天很好', lang: 'ja', audioMs: 2000, whisperMs: 30, firstSentAt: now - 800 }));
  await settle(env);
  assert.deepEqual(interimCue(env), [[{ text: '今天很好', lang: 'zh-Hant-TW' }]], '有譯文：顯示譯文、一列');
  feed(env);
  reply(last(env, CHUNK), 202, { accepted: true, dropped: false, state: 'ready', errorCode: null });
  await settle(env);
  reply(last(env, POLL), 200, pollIR(2, [{ id: 2, src: '今日はいい天気', dst: '今天天氣很好', lang: 'ja', skipped: false, error: null, audioMs: 2500, uttId: 2, firstSentAt: now - 800, lastSentAt: now - 300 }], 4, null));
  await settle(env);
  assert.deepEqual(interimCue(env), [], '暫定那列消失');
  assert.deepEqual(finalCues(env), [['上一句'], ['今天天氣很好']]);
  const ints = env.by('live-interim');
  assert.equal(ints.filter((d) => d.first).length, 1, '同一句的首字只記一次');
  const first = ints.find((d) => d.first);
  assert.equal(first.uttId, 2);
  assert.ok(Number.isFinite(first.firstCharMs) && first.firstCharMs >= 800, JSON.stringify(first));
  assert.ok(ints.some((d) => d.dstFirst === true), '暫定譯文第一次出現也記一筆');
  const finals = env.by('live-final');
  assert.deepEqual(finals.map((d) => [d.uttId, d.hadInterim]), [[1, false], [2, true]]);
  assert.ok(Number.isFinite(finals[1].savedMs) && finals[1].savedMs >= 0);
  assert.ok(finals.every((d) => Number.isFinite(d.endToFinalMs)), JSON.stringify(finals));
  assert.ok(Number.isFinite(finals[0].firstCharMs) && finals[1].firstCharMs === null, '沒有暫定的句子：首字＝定稿');
  for (const d of env.diags()) for (const bad of ['今日は', '今天', '前の文', '上一句']) assert.ok(!d.raw.includes(bad), `${d.event} ${d.raw}`);
});

test('暫定字幕（畫面）：設定關著（或沒有這個鍵）→ /start 與取件和以前逐字相同、不畫暫定、不記 live-final；開著但伺服器是舊版（回應沒有 interimRev）→ 照舊出字、取件不帶 interimRev', async () => {
  const env = makeEnv({ gmStore: paired() });
  await turnOn(env);
  assert.deepEqual(env.requests[1].body, { targetLang: 'zh-TW' });
  reply(last(env, POLL), 200, pollReply('ready', 1, [{ id: 1, src: 'こんにちは', dst: '你好', lang: 'ja', skipped: false, error: null, audioMs: 900 }]));
  await settle(env);
  feed(env);
  reply(last(env, CHUNK), 202, { accepted: true, dropped: false, state: 'ready', errorCode: null });
  await settle(env);
  assert.deepEqual(last(env, POLL).body, { sessionId: SID, after: 1, waitMs: 0 });
  assert.deepEqual(interimCue(env), []);
  assert.deepEqual(env.by('live-final'), []);
  const env2 = makeEnv({ gmStore: paired() });
  await turnOn(env2, { settings: INTERIM_SETTINGS() });
  assert.deepEqual(env2.requests[1].body, { targetLang: 'zh-TW', interim: true });
  reply(last(env2, POLL), 200, pollReply('ready', 1, [{ id: 1, src: 'こんにちは', dst: '你好', lang: 'ja', skipped: false, error: null, audioMs: 900 }]));
  await settle(env2);
  assert.deepEqual(finalCues(env2), [['こんにちは', '你好']]);
  feed(env2);
  reply(last(env2, CHUNK), 202, { accepted: true, dropped: false, state: 'ready', errorCode: null });
  await settle(env2);
  assert.deepEqual(last(env2, POLL).body, { sessionId: SID, after: 1, waitMs: 0 }, '舊伺服器：不帶 interimRev');
});

test('暫定字幕（版面）：顯示行數是定稿的上限，暫定另算一列——定稿已滿時出現暫定也不擠掉最舊的定稿；只有暫定時字幕層也打開；暫定很長時只留結尾一列；亂序回來的舊版本不採用', async () => {
  const env = makeEnv({ gmStore: paired() });
  await turnOn(env, { settings: INTERIM_SETTINGS({ displayLines: 2 }) });
  reply(last(env, POLL), 200, pollIR(0, [], 1, { uttId: 1, src: 'あ', dst: '', lang: 'ja', audioMs: 500, whisperMs: 30, firstSentAt: Date.now() }));
  await settle(env);
  assert.ok(find(shadow(env), 'stack')[0].classList.contains('on'), '只有暫定也打開');
  assert.deepEqual(finalCues(env), []);
  const item = (id) => ({ id, src: `s${id}`, dst: `d${id}`, lang: 'en', skipped: false, error: null, audioMs: 900, uttId: id });
  feed(env);
  reply(last(env, CHUNK), 202, { accepted: true, dropped: false, state: 'ready', errorCode: null });
  await settle(env);
  const long = '一二三四五六七八九十'.repeat(10);
  reply(last(env, POLL), 200, pollIR(2, [item(1), item(2)], 3, { uttId: 3, src: long, dst: '', lang: 'ja', audioMs: 4000, whisperMs: 30, firstSentAt: Date.now() }));
  await settle(env);
  assert.deepEqual(finalCues(env), [['s1', 'd1'], ['s2', 'd2']], '兩句定稿都在');
  const [[line]] = interimCue(env);
  assert.ok(line.text.startsWith('…') && long.endsWith(line.text.slice(1)) && line.text.length < long.length, line.text);
  assert.equal(interimCue(env)[0].length, 1, '一列');
  feed(env);
  reply(last(env, CHUNK), 202, { accepted: true, dropped: false, state: 'ready', errorCode: null });
  await settle(env);
  reply(last(env, POLL), 200, pollIR(2, [], 2, null));   // 比手上（3）舊的快照：不採用
  await settle(env);
  assert.equal(interimCue(env).length, 1, '舊快照沒有清掉暫定');
});

// 外觀（A132：跟影片字幕的 subtitles.translation／source 共用）：每一行 span 的字級、字色、底色；
// 回傳 { w, fin: [[原文, 譯文]…], int: 暫定那一列, intText }。interimDst＝暫定有譯文（用譯文外觀）
async function liveLooks({ live = {}, subtitles, interimDst = '' } = {}) {
  const env = makeEnv({ gmStore: paired() });
  const settings = INTERIM_SETTINGS(live);
  if (subtitles) settings.settings.subtitles = subtitles;
  await turnOn(env, { settings });
  const long = '一二三四五六七八九十'.repeat(10);
  reply(last(env, POLL), 200, pollIR(1, [{ id: 1, src: 'こんにちは', dst: '你好', lang: 'ja', skipped: false, error: null, audioMs: 900, uttId: 1 }],
    2, { uttId: 2, src: long, dst: interimDst ? long : '', lang: 'ja', audioMs: 4000, whisperMs: 30, firstSentAt: Date.now() }));
  await settle(env);
  const look = (l) => ['font-size', 'color', 'background'].map((k) => l.children[0].style.getPropertyValue(k));
  const all = find(shadow(env), 'cue');
  const fin = all.filter((c) => !c.classList.contains('interim')).map((c) => c.children.map(look));
  const int = all.filter((c) => c.classList.contains('interim')).map((c) => c.children.map(look));
  return { w: hostEl(env).getBoundingClientRect().width, fin, int, intText: interimCue(env)[0][0].text };
}

test('外觀（畫面，A132）：沒有 subtitles（舊伺服器）→ 和改動前逐字相同（原文 80%／#d0d0d0、譯文 100%／#ffffff、暫定 90%、底色 60%）', async () => {
  const px = (w, pct) => `${Math.max(14, us.subtitleFontPx(w, pct))}px`;
  const bg = us.bgColorOf(60);
  const base = await liveLooks();
  assert.deepEqual(base.fin, [[[px(base.w, 80), '#d0d0d0', bg], [px(base.w, 100), '#ffffff', bg]]]);
  assert.deepEqual(base.int, [[[px(base.w, 90), '#d0d0d0', bg]]], '暫定只有原文：原文色');
  const old = await liveLooks({ live: { fontPercent: 200 } });
  assert.deepEqual(old.fin, base.fin, 'live.fontPercent 不再影響直播字級');
  assert.deepEqual(old.int, base.int);
});

test('外觀（畫面，A132）：照影片字幕的 subtitles.translation／source——譯文、原文各自的字級、字色、底色；暫定列字級＝譯文字級 × 0.9、顏色與底色跟著用的那一種；下限 14px；暫定列只留結尾的預算照放大後的字級算', async () => {
  const px = (w, pct) => `${Math.max(14, us.subtitleFontPx(w, pct))}px`;
  const subtitles = { translation: { fontPercent: 150, color: '#ffcc00', bgOpacity: 30 }, source: { fontPercent: 60, color: '#00ffcc', bgOpacity: 0 } };
  const r = await liveLooks({ subtitles });
  assert.deepEqual(r.fin, [[[px(r.w, 60), '#00ffcc', us.bgColorOf(0)], [px(r.w, 150), '#ffcc00', us.bgColorOf(30)]]]);
  assert.deepEqual(r.int, [[[px(r.w, 135), '#00ffcc', us.bgColorOf(0)]]], '暫定只有原文：150×0.9、原文色與原文底色');
  const rd = await liveLooks({ subtitles, interimDst: true });
  assert.deepEqual(rd.int, [[[px(rd.w, 135), '#ffcc00', us.bgColorOf(30)]]], '暫定有譯文：譯文色與譯文底色');
  const base = await liveLooks();
  assert.ok(r.intText.length < base.intText.length, `字越大暫定留的字越少：${r.intText.length} < ${base.intText.length}`);
  const small = await liveLooks({ subtitles: { translation: { fontPercent: 50 }, source: { fontPercent: 50 } } });
  assert.deepEqual(small.fin.map((c) => c.map((l) => l[0])), [['14px', '14px']], `寬 ${small.w}px 的播放器上 50% 被 14px 下限擋住`);
  assert.deepEqual(small.int.map((c) => c.map((l) => l[0])), [['14px']]);
});

test('暫定字幕 liveInterimNext（Codex 審查）：過期是「這個版本已經顯示夠久」——同一個 interimRev 的快照過期後再來仍然不顯示；年齡從第一次採用算起，重複收到同一份快照不重設；版本變大（新的暫定、同一句更新）才再顯示；過期後同一句的定稿照常取代', () => {
  const it = (uttId, src, dst = '') => ({ uttId, src, dst, lang: 'ja', audioMs: 1, whisperMs: 1, firstSentAt: 0 });
  const view = (interimRev, interim, items = []) => ({ state: 'ready', items, interimRev, interim });
  let s = us.liveInterimNext(null, view(5, it(3, 'あい')), 0);
  s = us.liveInterimNext(s, view(5, it(3, 'あい')), 4000);
  assert.equal(s.at, 0, '沒過期時重複收到同一份快照：時間戳不重設');
  s = us.liveInterimNext(s, view(5, it(3, 'あい')), 8001);
  assert.equal(s.it, null, '從第一次採用算起 8 秒 → 過期');
  for (const t of [8500, 9000, 20000]) {
    s = us.liveInterimNext(s, view(5, it(3, 'あい')), t);
    assert.equal(s.it, null, `同一個版本的快照在 ${t} ms 又來：不復活`);
  }
  const upd = us.liveInterimNext(s, view(6, it(3, 'あいう')), 21000);
  assert.deepEqual([upd.it && upd.it.src, upd.at], ['あいう', 21000], '同一句的新版本：顯示、年齡從這次算');
  const next = us.liveInterimNext(s, view(6, it(4, 'か')), 21000);
  assert.equal(next.it && next.it.uttId, 4, '新的一句：顯示');
  const fin = us.liveInterimNext(s, view(6, null, [{ id: 9, uttId: 3 }]), 21000);
  assert.equal(fin.it, null, '過期後同一句的定稿到：暫定照舊是空的');
  assert.equal(us.liveLinesAfter([], [{ id: 9, src: 'あいう', dst: '啊', lang: 'ja', skipped: false, error: '', uttId: 3 }], 3, 21000).length, 1, '定稿照常上畫面');
});

// ===========================================================================
// YouTube 一般影片的語音字幕（plans/imt-lite-vod-speech.md 包 5、修訂 1 的 R1–R5）
// ===========================================================================
const CB = 4096 / 48000;   // 一個回呼的長度（秒）
function vodEnv(opts = {}) {
  const env = ytEnv({ live: false, duration: 600, ...opts });
  Object.assign(env.yt.video, { currentTime: 30, playbackRate: 1, seeking: false });
  return env;
}
// 回呼：播放中每個回呼 currentTime 前進 CB×倍速（still＝不前進，例如暫停中、拖曳中）
function vfeed(env, blocks = 6, { still = false, value = 0.05 } = {}) {
  const v = (env.yt || env.tw).video;   // YouTube 或 Twitch 錄影／精華片段
  const p = env.audio.procs[env.audio.procs.length - 1];
  for (let i = 0; i < blocks; i++) {
    if (!still) v.currentTime += CB * (v.playbackRate || 1);
    p.onaudioprocess({ inputBuffer: { getChannelData: () => new Float32Array(4096).fill(value) } });
  }
}
const VOD_START = (extra = {}) => ({ sessionId: SID, state: 'ready', errorCode: null, whisperState: 'ready', device: 'cuda', mode: 'vod', ...extra });
const LEGACY_START = { sessionId: SID, state: 'ready', errorCode: null, whisperState: 'ready', device: 'cuda' };
async function vodOn(env, { settings = SETTINGS(), start = VOD_START() } = {}) {
  key(env);
  reply(last(env, '/api/settings'), 200, settings);
  await settle(env);
  const st = last(env, START);
  reply(st, 200, start);
  await settle(env);
  return st;
}
const OK202 = { accepted: true, dropped: false, state: 'ready', errorCode: null };
// 擷取 0.5 秒（一塊）並讓伺服器收下；之後會接一次取件（留給呼叫端回）
async function vodChunk(env, json = OK202) {
  vfeed(env, 6);
  const c = last(env, CHUNK);
  assert.ok(c, '有送出一塊');
  reply(c, 202, json);
  await settle(env);
  return c;
}
async function vodPoll(env, json) {
  const p = last(env, POLL);
  assert.ok(p, '有取件');
  reply(p, 200, json);
  await settle(env);
  return p;
}
const pollV = (cursor = 0, items = [], extra = {}) => ({ ...pollReply('ready', cursor, items), ...extra });
const spanOf = (a, b) => ({ startSeq: a, startMs: 0, endSeq: b, endMs: 500 });
const timer400 = (env) => [...env.clock.timers.values()].some((t) => t.ms === 400);
const chunkCount = (env) => env.requests.filter((r) => r.path === CHUNK).length;
function seekTo(env, t) {
  const v = (env.yt || env.tw).video;
  v.seeking = true;
  v.fire('seeking');
  v.currentTime = t;
  vfeed(env, 2, { still: true });   // 拖曳中的回呼
  v.seeking = false;
  v.fire('seeked');
}
// 0:30 起講了兩塊（30–31 秒），伺服器回一句定稿（span 對到這兩塊）並回報這兩塊都有結果了（字幕庫有一句、已定案 30–31）
async function vodHeard(env) {
  await vodChunk(env);
  await vodPoll(env, pollV(0));
  await vodChunk(env);
  await vodPoll(env, pollV(1, [{ ...ytItem, span: spanOf(0, 1) }], { settled: { seq: 2, ms: 0 } }));
}

test('一般影片 開啟：選單／快捷鍵 → /start 帶 mode:vod；伺服器確認後沒在擷取時取件用長輪詢（waitMs 1500、不排 400 ms 計時器）；開始擷取就取消在等的長輪詢，每塊帶段號；YouTube 直播照舊不帶 mode', async () => {
  const env = vodEnv();
  const st = await vodOn(env);
  assert.deepEqual(st.body, { targetLang: 'zh-TW', mode: 'vod' });
  assert.equal(env.yt.video.captures, 1);
  const p = last(env, POLL);
  assert.deepEqual(p.body, { sessionId: SID, after: 0, waitMs: 1500 });
  assert.equal(timer400(env), false);
  vfeed(env, 1);
  assert.equal(p.aborted, true, '開始擷取：在等的長輪詢取消，音訊不用等它回來');
  vfeed(env, 5);
  const c = last(env, CHUNK);
  assert.deepEqual([c.body.seq, c.body.seg, c.body.sampleRate], [0, 1, 16000]);
  reply(c, 202, OK202);
  await settle(env);
  assert.deepEqual(last(env, POLL).body, { sessionId: SID, after: 0, waitMs: 0 }, '擷取中照舊短輪詢');
  assert.deepEqual(env.by('live-mode'), [{ mode: 'vod', server: 'vod' }]);
  const live = ytEnv();
  await turnOn(live);
  assert.deepEqual(live.requests.find((r) => r.path === START).body, { targetLang: 'zh-TW' }, '直播：請求和以前逐字相同');
  assert.deepEqual(live.by('live-mode'), []);
});

test('一般影片 名稱（D3 a）：懸浮球面板的列在一般影片是「影片語音字幕」、直播是「直播字幕」、首頁沒有；YouTube 與 Twitch 的選單都是「直播／影片語音字幕」；沒有播放器的頁面提示 vodNoPlayer（Twitch 照舊 liveNotLive）', async () => {
  const click = (el) => { for (const l of [...el.ls]) if (l.type === 'click') l.fn({ type: 'click', isTrusted: true, target: el, preventDefault() {}, stopPropagation() {} }); };
  const rowLabel = async (env) => {
    await settle(env);
    const root = env.dom.document.getElementById('yakuru-ball')._shadow;
    click(find(root, 'ball')[0]);
    const sw = [...root.descendants()].find((e) => e.getAttribute('aria-label') === us.MESSAGES.en.liveTitle || e.getAttribute('aria-label') === us.MESSAGES.en.vodTitle);
    return sw ? sw.getAttribute('aria-label') : null;
  };
  assert.equal(await rowLabel(vodEnv()), us.MESSAGES.en.vodTitle);
  assert.equal(await rowLabel(ytEnv()), us.MESSAGES.en.liveTitle);
  assert.equal(await rowLabel(makeEnv({ href: 'https://www.youtube.com/', gmStore: paired() })), null);
  const yt = vodEnv();
  assert.ok(yt.menu.some((m) => m.label === us.MESSAGES.en.liveMenuYt));
  assert.ok(!yt.menu.some((m) => m.label === us.MESSAGES.en.liveTitle));
  const tw = makeEnv({ gmStore: paired() });
  assert.ok(tw.menu.some((m) => m.label === us.MESSAGES.en.liveMenuYt), 'Twitch 也是「直播／影片語音字幕」（plans/yakuru-twitch-vod.md D1 a）');
  const home = makeEnv({ href: 'https://www.youtube.com/', gmStore: paired() });
  home.menu.find((m) => m.label === us.MESSAGES.en.liveMenuYt).fn();
  assert.equal(toastText(home), us.MESSAGES.en.vodNoPlayer);
  assert.equal(us.MESSAGES['zh-TW'].vodTitle, '影片語音字幕');
  assert.equal(us.MESSAGES['zh-TW'].liveMenuYt, '直播／影片語音字幕');
});

test('一般影片 暫停（R1）：不送 /stop、不關音訊；交出累積到一半的那塊，送完後的下一次取件帶 flushSeg（段號），伺服器回 flushed 才不再帶；暫停中長輪詢、不排計時器、不送音；恢復播放 → 新的一段（段號加一）照常送', async () => {
  const env = vodEnv();
  await vodOn(env);
  await vodChunk(env);
  await vodPoll(env, pollV(0));
  vfeed(env, 3);
  const v = env.yt.video;
  v.paused = true;
  v.fire('pause');
  const tail = last(env, CHUNK);
  assert.deepEqual([tail.body.seq, tail.body.seg], [1, 1], '累積到一半的尾巴（短塊）也送出去');
  assert.ok(Buffer.from(tail.body.pcmBase64, 'base64').length < 16000);
  reply(tail, 202, OK202);
  await settle(env);
  let p = last(env, POLL);
  assert.deepEqual(p.body, { sessionId: SID, after: 0, waitMs: 1500, flushSeg: 1 });
  assert.equal(pending(env, STOP).length + env.requests.filter((r) => r.path === STOP).length, 0, '不送 /stop');
  assert.equal(env.audio.contexts[0].closed, 0);
  reply(p, 200, pollV(1, [{ ...ytItem, span: spanOf(0, 1) }], { flushed: 1 }));
  await settle(env);
  assert.deepEqual(cues(env), [[{ text: 'こんにちは', lang: 'ja' }, { text: '你好', lang: 'zh-Hant-TW' }]], '暫停中：跟播畫面凍住、切出的最後一句照樣加上');
  p = last(env, POLL);
  assert.deepEqual(p.body, { sessionId: SID, after: 1, waitMs: 1500 }, '伺服器回 flushed 之後不再帶');
  assert.equal(timer400(env), false, '長輪詢的回應一到就接著發下一次，不經計時器');
  vfeed(env, 12, { still: true });
  assert.equal(pending(env, CHUNK).length, 0, '暫停中不送音');
  assert.deepEqual(env.by('vod-cut').map((d) => d.why), ['pause']);
  v.paused = false;
  v.fire('playing');
  vfeed(env, 6);
  const c = last(env, CHUNK);
  assert.deepEqual([c.body.seq, c.body.seg], [2, 2], '恢復：新的一段');
  assert.equal(p.aborted, true);
});

test('一般影片 暫停（R1）：伺服器沒回 flushed（例如辨識程式重啟中）→ 下一次取件再帶同一個 flushSeg', async () => {
  const env = vodEnv();
  await vodOn(env);
  await vodChunk(env);
  await vodPoll(env, pollV(0));
  env.yt.video.paused = true;
  env.yt.video.fire('pause');
  reply(last(env, CHUNK), 202, OK202);
  await settle(env);
  assert.equal(last(env, POLL).body.flushSeg, 1);
  await vodPoll(env, pollV(0));
  assert.equal(last(env, POLL).body.flushSeg, 1, '沒回 flushed：再帶');
});

test('一般影片 拖曳：拖曳中的回呼不送音；拖回聽過的段落 → 照影片時間顯示字幕庫的句子（時間到出現、句尾＋2 秒後消失），不重新送音；拖到沒聽過的地方 → 清空、重新送；不發事件的跳轉（連續性檢查）同樣收尾換段', async () => {
  const env = vodEnv();
  await vodOn(env);
  await vodHeard(env);
  assert.deepEqual(cues(env), [[{ text: 'こんにちは', lang: 'ja' }, { text: '你好', lang: 'zh-Hant-TW' }]], '第一次聽：到了就顯示');
  const before = chunkCount(env);
  seekTo(env, 30.2);
  const tail = pending(env, CHUNK)[0];
  assert.ok(tail && Buffer.from(tail.body.pcmBase64, 'base64').length < 16000, '收尾：交出累積到一半的短塊');
  reply(tail, 202, OK202);
  await settle(env);
  const afterSeek = chunkCount(env);
  assert.equal(afterSeek - before, 1, '拖曳中只送出收尾的短塊');
  assert.deepEqual(env.by('vod-state').pop(), { from: 'roll', to: 'align', why: 'seeked' });
  assert.deepEqual(cues(env), [[{ text: 'こんにちは', lang: 'ja' }, { text: '你好', lang: 'zh-Hant-TW' }]], '照影片時間顯示');
  vfeed(env, 6);
  assert.equal(chunkCount(env), afterSeek, '聽過的段落不重新送音');
  env.yt.video.currentTime = 32.9;
  env.yt.video.fire('timeupdate');
  assert.equal(cues(env).length, 1, '句尾（31 秒）後 2 秒內還在');
  env.yt.video.currentTime = 33.5;
  env.yt.video.fire('timeupdate');
  assert.deepEqual(cues(env), [], '過了就消失');
  seekTo(env, 100);
  assert.deepEqual(cues(env), []);
  vfeed(env, 6);
  const c = last(env, CHUNK);
  assert.ok(c.body.seg >= 2, '沒聽過的地方：新的一段照常送');
  reply(c, 202, OK202);
  await settle(env);
  const cuts = env.by('vod-cut').length;
  env.yt.video.currentTime += 5;   // 沒有任何事件就跳了
  vfeed(env, 1);
  assert.equal(env.by('vod-cut').length, cuts + 1);
  assert.equal(env.by('vod-cut').pop().why, 'jump');
});

test('一般影片 廣告：ad-showing → 收尾、不 /stop、不關音訊、照常取件（長輪詢）、顯示廣告中；廣告結束 → 新的一段', async () => {
  const env = vodEnv();
  await vodOn(env);
  await vodChunk(env);
  await vodPoll(env, pollV(0));
  env.yt.player.classList.add('ad-showing');
  vfeed(env, 1);
  assert.deepEqual(env.by('vod-cut').map((d) => d.why), ['ad']);
  assert.equal(toastText(env), us.MESSAGES.en.liveAd);
  const tail = last(env, CHUNK);
  reply(tail, 202, OK202);
  await settle(env);
  await vodPoll(env, pollV(0, [], { flushed: 1 }));
  assert.equal(last(env, POLL).body.waitMs, 1500, '廣告中照常取件');
  assert.equal(toastText(env), us.MESSAGES.en.liveAd, '取件回來也維持廣告中提示');
  assert.equal(env.requests.filter((r) => r.path === STOP).length, 0);
  assert.equal(env.audio.contexts[0].closed, 0);
  vfeed(env, 6);
  assert.equal(pending(env, CHUNK).length, 0, '廣告中不送音');
  env.yt.player.classList.remove('ad-showing');
  vfeed(env, 6);
  assert.equal(last(env, CHUNK).body.seg, 2);
  assert.equal(toastText(env), '');
});

test('一般影片 廣告（驗收 #1）：中插廣告用同一個 <video>、自己的 currentTime 從 0 起算——落在已定案範圍也不切去照時間顯示、不把正片的字幕畫在廣告上（timeupdate／seeked 也一樣）；廣告期間不送音、不 /stop', async () => {
  const env = vodEnv();
  await vodOn(env);
  await vodHeard(env);                       // 30–31 已定案、字幕庫一句
  const v = env.yt.video;
  env.yt.player.classList.add('ad-showing');
  v.currentTime = 30.2;                      // 廣告自己的時間剛好落在已定案範圍
  vfeed(env, 3);
  v.fire('timeupdate');
  v.fire('seeked');
  v.fire('playing');
  vfeed(env, 3);
  assert.ok(!env.by('vod-state').some((d) => d.to === 'align'), '廣告中不切去照時間顯示');
  assert.deepEqual(cues(env), [], '廣告上不畫正片的字幕');
  assert.equal(toastText(env), us.MESSAGES.en.liveAd);
  assert.equal(env.requests.filter((r) => r.path === STOP).length, 0);
  assert.ok(env.requests.filter((r) => r.path === CHUNK).every((r) => r.body.seg === 1), '廣告中沒有開新段送音');
});

test('一般影片 廣告（驗收 #2）：廣告開始時跟播的舊行不蓋在廣告上（只顯示廣告中）；廣告結束回到聽過的位置 → 照時間顯示，回到沒聽過的位置 → 清掉舊行、開新段跟播', async () => {
  const env = vodEnv();
  await vodOn(env);
  await vodChunk(env);
  await vodPoll(env, pollV(1, [{ ...ytItem, span: spanOf(0, 0) }], { settled: { seq: 1, ms: 0 } }));   // 30–30.5 已定案
  assert.equal(cues(env).length, 1);
  env.yt.player.classList.add('ad-showing');
  vfeed(env, 1);
  assert.deepEqual(cues(env), [], '廣告中不畫舊的跟播行');
  assert.equal(toastText(env), us.MESSAGES.en.liveAd);
  reply(last(env, CHUNK), 202, OK202);
  await settle(env);
  await vodPoll(env, pollV(1, [], { flushed: 1 }));
  assert.deepEqual(cues(env), [], '取件回來也不畫');
  // 廣告結束、回到正片聽過的地方（30.1）→ 照時間顯示
  env.yt.player.classList.remove('ad-showing');
  env.yt.video.currentTime = 30.05;
  vfeed(env, 1);
  assert.equal(env.by('vod-state').pop().to, 'align');
  assert.deepEqual(cues(env), [[{ text: 'こんにちは', lang: 'ja' }, { text: '你好', lang: 'zh-Hant-TW' }]]);
  // 再一次廣告，結束後回到沒聽過的位置（100）→ 跟播、舊行不留、開新段
  env.yt.player.classList.add('ad-showing');
  vfeed(env, 1);
  env.yt.player.classList.remove('ad-showing');
  env.yt.video.currentTime = 100;
  vfeed(env, 6);
  assert.equal(env.by('vod-state').pop().to, 'roll');
  assert.deepEqual(cues(env), []);
  assert.ok(env.requests.some((r) => r.path === CHUNK && r.body.seg === 2), '開新段送音');
});

test('一般影片 倍速（D2 a）：ratechange → 收尾再開（一段裡不混兩種倍速）；倍速超過 1.5 照常辨識、每部影片只提示一次「倍速較快」', async () => {
  const env = vodEnv();
  await vodOn(env);
  await vodChunk(env);
  await vodPoll(env, pollV(0));
  env.yt.video.playbackRate = 2;
  env.yt.video.fire('ratechange');
  assert.deepEqual(env.by('vod-cut').map((d) => d.why), ['rate']);
  assert.equal(toastText(env), us.MESSAGES.en.vodFast);
  reply(last(env, CHUNK), 202, OK202);
  await settle(env);
  await vodPoll(env, pollV(0, [], { flushed: 1 }));
  vfeed(env, 6);
  const c = last(env, CHUNK);
  assert.equal(c.body.seg, 2, '照常送（新的一段）');
  env.yt.video.playbackRate = 1.25;
  env.yt.video.fire('ratechange');
  env.yt.video.playbackRate = 1.75;
  env.yt.video.fire('ratechange');
  assert.equal(env.by('vod-notice').filter((d) => d.key === 'vodFast').length, 1, '每部影片只提示一次');
});

test('一般影片 伺服器拒收（/chunk 回 dropped）→ 那塊不算送過（拖回去會重新送），每段提示一次辨識跟不上；LIVE_DROPPED 的句子（帶 span）→ 那段改回沒送過', async () => {
  const env = vodEnv();
  await vodOn(env);
  await vodChunk(env, { accepted: false, dropped: true, state: 'ready', errorCode: null });
  assert.equal(toastText(env), us.MESSAGES.en.vodBehind);
  await vodPoll(env, pollV(0, [], { settled: { seq: 1, ms: 0 } }));
  seekTo(env, 30.1);
  const t1 = last(env, CHUNK);   // 收尾的短塊（第二塊，伺服器收下）
  assert.equal(t1.body.seq, 1);
  reply(t1, 202, OK202);
  await settle(env);
  await vodPoll(env, pollV(0, [], { flushed: 1 }));
  vfeed(env, 6);
  assert.equal(env.requests.filter((r) => r.path === CHUNK && r.body.seg === 2).length, 1, '拒收的那塊不算送過：拖回去重新送');
  const d = vodEnv();
  await vodOn(d);
  await vodChunk(d);
  await vodPoll(d, pollV(0));
  await vodChunk(d);
  await vodPoll(d, pollV(1, [{ id: 1, src: 'x', dst: '', lang: 'ja', skipped: false, error: 'LIVE_DROPPED', audioMs: 1000, span: spanOf(0, 1) }], { settled: { seq: 2, ms: 0 } }));
  seekTo(d, 30.1);
  reply(pending(d, CHUNK)[0], 202, OK202);
  await settle(d);
  await vodPoll(d, pollV(1, [], { flushed: 1 }));
  vfeed(d, 6);
  assert.equal(d.requests.filter((r) => r.path === CHUNK && r.body.seg === 2).length, 1, '被丟的句子那段改回沒送過：重新送');
  assert.ok(!d.by('vod-state').some((s) => s.to === 'align'), '不是照時間顯示');
});

test('一般影片 SESSION_NOT_FOUND（伺服器重啟、過期）：暫停中 → 不立刻 /start；播放、條件都成立時才 /start（不算重開一次的次數）', async () => {
  const env = vodEnv();
  await vodOn(env);
  await vodChunk(env);
  await vodPoll(env, pollV(0));
  env.yt.video.paused = true;
  env.yt.video.fire('pause');
  reply(last(env, CHUNK), 202, OK202);
  await settle(env);
  reply(last(env, POLL), 404, { error: { code: 'SESSION_NOT_FOUND', message: 'x' } });
  await settle(env);
  const starts = () => env.requests.filter((r) => r.path === START).length;
  assert.equal(starts(), 1, '暫停中不立刻開');
  vfeed(env, 6, { still: true });
  assert.equal(starts(), 1);
  env.yt.video.paused = false;
  vfeed(env, 1);
  assert.equal(starts(), 2, '播放時才開');
  assert.deepEqual(last(env, START).body, { targetLang: 'zh-TW', mode: 'vod' });
  reply(last(env, START), 200, VOD_START({ sessionId: SID2 }));
  await settle(env);
  vfeed(env, 6);
  assert.equal(last(env, CHUNK).body.sessionId, SID2);
  assert.equal(last(env, CHUNK).body.seq, 0, '新會話從 0 起算');
});

test('一般影片 字幕庫：同一部影片關掉再開 → 沿用（回看照樣照時間顯示、不重新送）；換片 → 停止、清空字幕庫', async () => {
  const env = vodEnv();
  await vodOn(env);
  await vodHeard(env);
  key(env);
  assert.deepEqual(env.by('live-stop').map((d) => d.reason), ['user']);
  env.yt.video.currentTime = 30.2;
  await vodOn(env, { start: VOD_START({ sessionId: SID2 }) });
  vfeed(env, 1);
  assert.deepEqual(cues(env), [[{ text: 'こんにちは', lang: 'ja' }, { text: '你好', lang: 'zh-Hant-TW' }]], '沿用字幕庫');
  vfeed(env, 5);
  assert.equal(pending(env, CHUNK).length, 0, '不重新送');
  goTo(env, YT_WATCH2);
  env.yt.data.vid = YT_ID2;
  env.dom.document.fire('yt-navigate-finish');
  assert.deepEqual(env.by('live-stop').map((d) => d.reason), ['user', 'nav']);
  goTo(env, YT_WATCH);
  env.yt.data.vid = YT_ID;
  env.yt.video.currentTime = 30.2;
  await vodOn(env);
  vfeed(env, 6);
  assert.ok(last(env, CHUNK), '換片之後回來：字幕庫已清空，重新送');
  assert.deepEqual(cues(env), []);
});

test('一般影片（R2）：辨識中（還沒定案）關掉再開 → 那段不算聽過、重播會重新送音；settled 之前的才算', async () => {
  const env = vodEnv();
  await vodOn(env);
  await vodChunk(env);
  await vodPoll(env, pollV(0, [], { settled: { seq: 0, ms: 250 } }));   // 第一塊只有前一半定案
  await vodChunk(env);
  key(env);
  env.yt.video.currentTime = 30.1;
  await vodOn(env, { start: VOD_START({ sessionId: SID2 }) });
  vfeed(env, 2);
  assert.equal(env.by('vod-state').filter((d) => d.to === 'align').length, 1, '30.1 在定案範圍（30–30.25）裡：照時間顯示');
  vfeed(env, 4);
  vfeed(env, 6);
  // 舊的「等結果」（30.25–31）若還算送過，要到 30.87 秒才會開始擷取，這 12 個回呼湊不滿一塊
  assert.equal(env.requests.filter((r) => r.path === CHUNK && r.body.sessionId === SID2).length, 1, '還沒定案的部分：重新送');
});

test('一般影片（R2）：播放器重綁（音軌結束）→ 舊的「等結果」撤回、已定案與字幕庫保留：聽過的照時間顯示，還沒定案的重新送', async () => {
  const env = vodEnv();
  await vodOn(env);
  await vodHeard(env);          // 30–31 已定案、字幕庫一句
  await vodChunk(env);          // 31–31.5 伺服器收下、還沒定案
  env.yt.track.fire('ended');
  assert.deepEqual(env.by('live-stop').map((d) => d.reason), ['rebind']);
  reply(last(env, '/api/settings'), 200, SETTINGS());
  await settle(env);
  reply(last(env, START), 200, VOD_START({ sessionId: SID2 }));
  await settle(env);
  env.yt.video.currentTime = 30.2;
  vfeed(env, 1);
  assert.equal(cues(env).length, 1, '字幕庫保留：照時間顯示');
  env.yt.video.currentTime = 31.0;
  vfeed(env, 6);
  // 舊的等結果（31–31.5）若還算送過，要到約 31.37 秒才開始擷取，這 6 個回呼湊不滿一塊
  assert.equal(env.requests.filter((r) => r.path === CHUNK && r.body.sessionId === SID2).length, 1);
});

test('一般影片（Codex 審 diff #1）：翻譯還沒回來時伺服器一直回同一個 settled（30.2 秒）→ 只有 30–30.2 算已定案；這時關掉再開、播到 30.3 → 重新送音（不是照時間顯示）；之後到的句子換算的影片時間不受影響', async () => {
  const env = vodEnv();
  await vodOn(env);
  await vodChunk(env);                       // 第 0 塊：30–30.5
  for (let i = 0; i < 3; i++) {
    await vodPoll(env, pollV(0, [], { settled: { seq: 0, ms: 200 } }));
    env.clock.runTimers(400);                // 下一次取件
  }
  await vodPoll(env, pollV(1, [{ ...ytItem, span: { startSeq: 0, startMs: 0, endSeq: 0, endMs: 500 } }], { settled: { seq: 0, ms: 200 } }));
  key(env);
  env.yt.video.currentTime = 30.3;
  await vodOn(env, { start: VOD_START({ sessionId: SID2 }) });
  vfeed(env, 6);
  assert.ok(!env.by('vod-state').some((d) => d.to === 'align'), '30.3 不在已定案範圍');
  assert.equal(env.requests.filter((r) => r.path === CHUNK && r.body.sessionId === SID2).length, 1, '重新送音');
  key(env);
  env.yt.video.currentTime = 30.05;
  await vodOn(env, { start: VOD_START({ sessionId: SID }) });
  vfeed(env, 1);
  assert.deepEqual(cues(env), [[{ text: 'こんにちは', lang: 'ja' }, { text: '你好', lang: 'zh-Hant-TW' }]], '句子照 30–30.5 存進字幕庫：30.1 秒照時間顯示');
});

test('一般影片（Codex 審 diff #2）：暫停時跟播畫面凍住——過了 15 秒以上（多次取件回應）原有的行與暫停後才補上的那句都還在；恢復播放後從恢復那一刻起算 15 秒才淡出；照時間顯示不受影響', async () => {
  const env = vodEnv();
  let now = 1e6;
  env.ctx.performance = { now: () => now };
  await vodOn(env);
  await vodChunk(env);
  await vodPoll(env, pollV(1, [{ ...ytItem, span: spanOf(0, 0) }]));
  assert.equal(cues(env).length, 1);
  vfeed(env, 3);
  env.yt.video.paused = true;
  env.yt.video.fire('pause');
  reply(last(env, CHUNK), 202, OK202);
  await settle(env);
  await vodPoll(env, pollV(2, [{ ...ytItem, id: 2, src: 'さようなら', dst: '再見', span: spanOf(1, 1) }], { flushed: 1 }));
  assert.equal(cues(env).length, 2, '暫停後補上的最後一句加上去');
  for (let i = 0; i < 3; i++) {
    now += 20000;
    await vodPoll(env, pollV(2));
    assert.equal(cues(env).length, 2, `暫停中過了 ${(i + 1) * 20} 秒：畫面凍住`);
  }
  env.yt.video.paused = false;
  env.yt.video.fire('playing');
  vfeed(env, 6);
  reply(last(env, CHUNK), 202, OK202);
  await settle(env);
  await vodPoll(env, pollV(2));
  assert.equal(cues(env).length, 2, '一恢復不會整批消失');
  now += 16000;
  env.clock.runTimers(400);
  await vodPoll(env, pollV(2));
  assert.equal(cues(env).length, 0, '恢復後過了 15 秒照常淡出');
});

test('一般影片（R2 延伸）：辨識程式重啟（伺服器回 resetSeq）→ 重啟前送出、還沒定案的塊撤回，新的 worker 回報的 settled 不會把它們定案；重啟之後才送的塊照常定案；之後重播到撤回的那段會重新送音', async () => {
  const env = vodEnv();
  await vodOn(env);
  await vodChunk(env);                       // 第 0 塊：30–30.5（還沒定案）
  await vodPoll(env, pollV(0));
  await vodChunk(env);                       // 第 1 塊：30.5–31（還沒定案）
  await vodPoll(env, pollV(0, [], { resetSeq: 2 }));   // 兩次取件之間 worker 重啟完成：狀態已回到 ready
  await vodChunk(env);                       // 第 2 塊：31–31.5（重啟之後送的）
  await vodPoll(env, pollV(0, [], { resetSeq: 2, settled: { seq: 3, ms: 0 } }));
  key(env);
  env.yt.video.currentTime = 31.05;
  await vodOn(env, { start: VOD_START({ sessionId: SID2 }) });
  vfeed(env, 1);
  assert.equal(env.by('vod-state').filter((d) => d.to === 'align').length, 1, '重啟之後送的 31–31.5 照常定案：照時間顯示');
  key(env);
  env.yt.video.currentTime = 30.1;
  await vodOn(env, { start: VOD_START({ sessionId: SID }) });
  vfeed(env, 6);
  assert.equal(env.by('vod-state').filter((d) => d.to === 'align').length, 1, '30.1 不算已定案');
  assert.ok(env.requests.slice(-3).some((r) => r.path === CHUNK && r.body.sessionId === SID && r.body.seq === 0), '重啟前的那段：重新送音');
  assert.equal(us.livePollView({ state: 'ready', cursor: 0, items: [], resetSeq: -1 }).resetSeq, undefined, '不合法的 resetSeq 不收');
});

test('一般影片（R3）：跳轉前送出、跳轉後才回來的句子不出現在新段的畫面，但進了字幕庫；拖回那裡 → 照時間顯示它', async () => {
  const env = vodEnv();
  await vodOn(env);
  await vodChunk(env);
  await vodPoll(env, pollV(0));
  await vodChunk(env);
  seekTo(env, 100);
  for (const r of pending(env, CHUNK)) reply(r, 202, OK202);
  await settle(env);
  vfeed(env, 6);
  assert.ok(env.by('vod-cut').some((d) => d.why === 'seek'));
  await vodPoll(env, pollV(1, [{ ...ytItem, span: spanOf(0, 1) }], { settled: { seq: 2, ms: 0 } }));
  assert.deepEqual(cues(env), [], '舊段的句子不出現在新段');
  seekTo(env, 30.3);
  assert.deepEqual(cues(env), [[{ text: 'こんにちは', lang: 'ja' }, { text: '你好', lang: 'zh-Hant-TW' }]]);
});

test('一般影片＋暫定：擷取中（跟播）畫暫定列；照時間顯示時不畫暫定列', async () => {
  const env = vodEnv();
  await vodOn(env, { settings: INTERIM_SETTINGS() });
  await vodChunk(env);
  await vodPoll(env, pollIR(0, [], 1, { uttId: 1, src: '今日は', dst: '', lang: 'ja', audioMs: 500, whisperMs: 30, firstSentAt: Date.now(), startSeq: 0 }));
  assert.deepEqual(interimCue(env), [[{ text: '今日は', lang: 'ja' }]]);
  await vodChunk(env);
  await vodPoll(env, { ...pollIR(1, [{ ...ytItem, span: spanOf(0, 1) }], 2, { uttId: 2, src: '次', dst: '', lang: 'ja', audioMs: 500, whisperMs: 30, firstSentAt: Date.now(), startSeq: 1 }), settled: { seq: 2, ms: 0 } });
  seekTo(env, 30.2);
  assert.equal(finalCues(env).length, 1);
  assert.deepEqual(interimCue(env), [], '照時間顯示：不畫暫定');
});

test('一般影片（R5）舊伺服器（/start 回應沒有 mode）：照直播的做法——暫停送 /stop、恢復開新會話；拖曳也是；請求不帶 seg／flushSeg、取件照舊短輪詢', async () => {
  const env = vodEnv();
  const st = await vodOn(env, { start: LEGACY_START });
  assert.deepEqual(st.body, { targetLang: 'zh-TW', mode: 'vod' });
  assert.deepEqual(last(env, POLL).body, { sessionId: SID, after: 0, waitMs: 0 });
  await vodPoll(env, pollV(0));
  vfeed(env, 6);
  const c = last(env, CHUNK);
  assert.ok(!('seg' in c.body));
  reply(c, 202, OK202);
  await settle(env);
  await vodPoll(env, pollV(1, [{ ...ytItem }]));
  assert.equal(cues(env).length, 1, '照到了就顯示');
  env.yt.video.paused = true;
  env.yt.video.fire('pause');
  assert.deepEqual(last(env, STOP).body, { sessionId: SID });
  assert.equal(env.audio.contexts[0].closed, 1);
  env.yt.video.paused = false;
  play(env, env.yt.video);
  reply(last(env, '/api/settings'), 200, SETTINGS());
  await settle(env);
  reply(last(env, START), 200, { ...LEGACY_START, sessionId: SID2 });
  await settle(env);
  assert.equal(env.yt.video.captures, 2, '恢復：開新會話');
  const v = env.yt.video;
  v.seeking = true;
  v.fire('seeking');
  assert.deepEqual(last(env, STOP).body, { sessionId: SID2 }, '拖曳：照直播流程結束會話');
  v.seeking = false;
  v.fire('seeked');
  play(env, v);
  reply(last(env, '/api/settings'), 200, SETTINGS());
  await settle(env);
  assert.ok(last(env, START), '拖完開新會話');
  assert.ok(env.requests.filter((r) => r.path === POLL).every((r) => !('flushSeg' in r.body) && r.body.waitMs === 0));
  assert.ok(env.requests.filter((r) => r.path === CHUNK).every((r) => !('seg' in r.body)));
});

test('一般影片 診斷：live-mode／vod-state／vod-cut／vod-notice 只帶列舉值與數字；任何診斷都不含文字、影片 ID、會話編號', async () => {
  const env = vodEnv();
  await vodOn(env);
  await vodHeard(env);
  seekTo(env, 30.2);
  env.yt.video.playbackRate = 2;
  env.yt.video.fire('ratechange');
  for (const d of env.by('vod-state')) assert.deepEqual(Object.keys(d).sort(), ['from', 'to', 'why']);
  for (const d of env.by('vod-cut')) assert.deepEqual(Object.keys(d), ['why']);
  for (const d of env.by('vod-notice')) assert.deepEqual(Object.keys(d), ['key']);
  for (const d of env.diags()) for (const bad of [YT_ID, 'こんにちは', '你好', SID]) assert.ok(!d.raw.includes(bad), `${d.event} ${d.raw}`);
});

test('一般影片 提示文字：新鍵三語都有（vodTitle、liveMenuYt、vodNoPlayer、vodFast、vodBehind）', () => {
  for (const lang of LANGS) for (const k of ['vodTitle', 'liveMenuYt', 'vodNoPlayer', 'vodFast', 'vodBehind']) {
    assert.ok(typeof us.MESSAGES[lang][k] === 'string' && us.MESSAGES[lang][k].trim(), `${lang} ${k}`);
  }
});

// ===========================================================================
// Twitch 錄影與精華片段（plans/yakuru-twitch-vod.md 包 2–5）：沿用一般影片模式
// ===========================================================================
const TW_VOD = 'https://www.twitch.tv/videos/2345678901';
const TW_VOD2 = 'https://www.twitch.tv/videos/2345678999';
const TW_CLIP = `https://www.twitch.tv/somechan/clip/${TW_SLUG}`;
const TW_CLIP2 = 'https://www.twitch.tv/somechan/clip/OtherClip-Xyz_42';
const CLIP_SRC = 'https://production.assets.clips.twitchcdn.net/v2/media/1111/video.mp4?sig=aa';
const CLIP_SRC2 = 'https://production.assets.clips.twitchcdn.net/v2/media/2222/video.mp4?sig=bb';
// 錄影頁（實測）：播放器裡唯一一個 <video>、duration 有限、currentSrc 是 blob:（MSE）；live＝整頁找得到直播標記（頻道正在直播時錄影頁上也有）
function twVodEnv({ href = TW_VOD, live = false, duration = 22162, src = 'blob:https://www.twitch.tv/0a1b2c' } = {}) {
  const env = makeEnv({ href, gmStore: paired(), page: { live, duration } });
  Object.assign(env.tw.video, { currentTime: 30, playbackRate: 1, seeking: false, currentSrc: src });
  return env;
}
// 精華片段的 <video>（實測）：currentSrc 是跨來源的 MP4，captureStream 丟 SecurityError；來源換成 blob:（下載下來的同一個片段）才擷取得到
// （still＝換了也照丟）。設 src 會重新載入（和真的一樣：paused 變 true、時間歸零、倍速回 1、readyState 0）；載入完成由測試送 loadedmetadata。
// 下載用假的 fetch／AbortController／Blob／URL.createObjectURL（clipNet），回應由測試決定
function clipify(env, { src = CLIP_SRC, still = false } = {}) {
  const v = env.tw.video;
  const log = [];
  let cur = src;
  Object.defineProperty(v, 'crossOrigin', { configurable: true, get() { return this.getAttribute('crossorigin'); }, set(x) { log.push(['crossOrigin', x]); this.setAttribute('crossorigin', x); } });
  Object.defineProperty(v, 'src', { configurable: true, get() { return cur; },
    set(x) { cur = String(x); log.push(['src', cur]); Object.assign(this, { currentSrc: cur, paused: true, currentTime: 0, playbackRate: 1, readyState: 0 }); } });
  Object.assign(v, { currentSrc: src, currentTime: 12, playbackRate: 1, seeking: false, loop: false, duration: 30 });
  v.play = function play() { log.push(['play']); this.paused = false; return Promise.resolve(); };
  v.pause = function pause() { log.push(['pause']); this.paused = true; };
  v.load = function load() { log.push(['load']); };
  const ok = v.captureStream;
  v.captureStream = () => {
    if (still || !/^blob:/.test(String(v.currentSrc))) {
      v.captures++;
      const e = new Error('Failed to execute captureStream: the element has cross-origin data');
      e.name = 'SecurityError';
      throw e;
    }
    return ok();
  };
  return { v, log, net: clipNet(env) };
}
// 假的下載：fetches＝每次 fetch（網址、選項、有沒有被 abort；resolve／reject 由測試呼叫）；made＝建出的 blob 網址、revoked＝收回的
function clipNet(env) {
  const fetches = [];
  const made = [];
  const revoked = [];
  env.ctx.AbortController = AbortController;
  env.ctx.Blob = Blob;
  env.ctx.fetch = (url, opts = {}) => {
    const f = { url: String(url), opts, aborted: false };
    fetches.push(f);
    return new Promise((resolve, reject) => {
      f.resolve = resolve;
      f.reject = reject;
      if (opts.signal) opts.signal.addEventListener('abort', () => { f.aborted = true; const e = new Error('The operation was aborted'); e.name = 'AbortError'; reject(e); });
    });
  };
  env.ctx.URL = class extends URL {
    static createObjectURL(b) { const u = `blob:https://www.twitch.tv/c${made.length + 1}`; made.push({ url: u, blob: b }); return u; }
    static revokeObjectURL(u) { revoked.push(String(u)); }
  };
  return { fetches, made, revoked };
}
const MB = 1024 * 1024;
// 假的回應：parts＝分幾塊讀（大塊用 { byteLength } 代替，超過上限就中止、不會拿去建 Blob）；len＝content-length（null＝沒有這個標頭）
function clipRes({ status = 200, len, parts = [new Uint8Array(1000)] } = {}) {
  const h = new Map([['content-type', 'video/mp4']]);
  if (len !== null) h.set('content-length', String(len === undefined ? parts.reduce((n, p) => n + p.byteLength, 0) : len));
  const read = { n: 0, cancelled: false };
  return { ok: status >= 200 && status < 300, status, read, headers: { get: (k) => (h.has(String(k).toLowerCase()) ? h.get(String(k).toLowerCase()) : null) },
    body: { getReader: () => ({ read: () => Promise.resolve(read.n < parts.length ? { done: false, value: parts[read.n++] } : { done: true, value: undefined }), cancel: () => { read.cancelled = true; return Promise.resolve(); } }) } };
}
// 最近一次下載回應（預設 1000 位元組的成功回應）
async function fetched(env, net, res = clipRes()) {
  net.fetches[net.fetches.length - 1].resolve(res);
  await settle(env);
  return res;
}
const corsSteps = (env) => env.by('live-cors').map((d) => (d.why ? `${d.step}:${d.why}` : d.step));
function loaded(v, readyState = 1) { v.readyState = readyState; v.fire('loadedmetadata'); }
async function pressOn(env) {
  key(env);
  reply(last(env, '/api/settings'), 200, SETTINGS());
  await settle(env);
}
const startCount = (env) => env.requests.filter((r) => r.path === START).length;
const has10s = (env) => [...env.clock.timers.values()].some((t) => t.ms === 10000);
const has20s = (env) => [...env.clock.timers.values()].some((t) => t.ms === 20000);
async function panelRow(env) {
  await settle(env);
  const root = env.dom.document.getElementById('yakuru-ball')._shadow;
  for (const l of [...find(root, 'ball')[0].ls]) if (l.type === 'click') l.fn({ type: 'click', isTrusted: true, target: find(root, 'ball')[0], preventDefault() {}, stopPropagation() {} });
  const sw = [...root.descendants()].find((e) => e.getAttribute('aria-label') === us.MESSAGES.en.liveTitle || e.getAttribute('aria-label') === us.MESSAGES.en.vodTitle);
  return sw ? sw.getAttribute('aria-label') : null;
}

test('Twitch 閒置：錄影頁與精華片段頁也只聽快捷鍵與離開頁面——0 請求、0 計時器、不建 AudioContext、不抓音訊、沒有字幕層、播放器上沒有監聽', async () => {
  for (const href of [TW_VOD, TW_CLIP]) {
    const env = twVodEnv({ href });
    await settle(env);
    assert.equal(env.by('live-init').length, 1, href);
    assert.equal(env.requests.length, 0, href);
    assert.equal(env.clock.timers.size, 0, href);
    assert.equal(env.audio.contexts.length, 0, href);
    assert.equal(env.tw.video.captures, 0, href);
    assert.equal(env.tw.video.ls.length, 0, `${href} 閒置不碰播放器`);
    assert.equal(hostEl(env), null, href);
  }
});

test('Twitch 錄影 開啟：/start 帶 mode:vod、記 live-mode、長輪詢、每塊帶段號；句子照影片時間進字幕庫並畫在影片上；同一個測試的 Twitch 直播頁照舊不帶 mode', async () => {
  const env = twVodEnv();
  const st = await vodOn(env);
  assert.deepEqual(st.body, { targetLang: 'zh-TW', mode: 'vod' });
  assert.equal(env.tw.video.captures, 1);
  assert.deepEqual(env.by('live-mode'), [{ mode: 'vod', server: 'vod' }]);
  assert.deepEqual(last(env, POLL).body, { sessionId: SID, after: 0, waitMs: 1500 });
  const c = await vodChunk(env);
  assert.deepEqual([c.body.seq, c.body.seg, c.body.sampleRate], [0, 1, 16000]);
  await vodPoll(env, pollV(0));
  await vodChunk(env);
  await vodPoll(env, pollV(1, [{ ...ytItem, span: spanOf(0, 1) }], { settled: { seq: 2, ms: 0 } }));
  assert.deepEqual(cues(env), [[{ text: 'こんにちは', lang: 'ja' }, { text: '你好', lang: 'zh-Hant-TW' }]]);
  assert.equal(hostEl(env).parentNode, env.dom.html, 'page 模式：掛在頁面最外層');
  assert.deepEqual(hostBox(env), ['0px', '0px', '640px', '360px'], '字幕層跟著播放器裡的影片');
  const live = makeEnv({ gmStore: paired() });
  await turnOn(live);
  assert.deepEqual(live.requests.find((r) => r.path === START).body, { targetLang: 'zh-TW' }, 'Twitch 直播：請求和以前逐字相同');
  assert.deepEqual(live.by('live-mode'), []);
});

test('Twitch 模式看網址不看直播標記：錄影頁同時找得到整頁直播標記（實測）→ 仍是一般影片；錄影頁 duration 是 Infinity → 不開、提示 vodNoPlayer；頻道頁 duration 有限 → 照舊不開、提示 liveNotLive', async () => {
  const both = twVodEnv({ live: true });
  const st = await vodOn(both);
  assert.equal(st.body.mode, 'vod');
  assert.deepEqual(both.by('live-mode'), [{ mode: 'vod', server: 'vod' }]);
  const inf = twVodEnv({ duration: Infinity, live: true });
  await pressOn(inf);
  assert.equal(startCount(inf), 0);
  assert.equal(inf.audio.contexts.length, 0);
  assert.equal(toastText(inf), us.MESSAGES.en.vodNoPlayer);
  const ch = makeEnv({ gmStore: paired(), page: { duration: 5400 } });
  await pressOn(ch);
  assert.equal(startCount(ch), 0);
  assert.equal(ch.audio.contexts.length, 0);
  assert.equal(toastText(ch), us.MESSAGES.en.liveNotLive);
});

test('Twitch 錄影：媒體還沒就緒（readyState < 2）每 0.5 秒再看、就緒才擷取；沒有播放器 → 提示 vodNoPlayer（目錄等非影片頁按快捷鍵照舊不讀設定、提示 liveNotLive）', async () => {
  const env = twVodEnv();
  env.tw.video.readyState = 1;
  await pressOn(env);
  assert.equal(env.tw.video.captures, 0);
  assert.ok([...env.clock.timers.values()].some((t) => t.ms === 500));
  env.tw.video.readyState = 4;
  env.clock.runTimers(500);
  await settle(env);
  assert.equal(env.tw.video.captures, 1);
  assert.deepEqual(last(env, START).body, { targetLang: 'zh-TW', mode: 'vod' });
  assert.equal(env.by('live-probe').length, 1, '診斷只記一次');
  const none = twVodEnv();
  none.tw.player.remove();
  await pressOn(none);
  assert.equal(startCount(none), 0);
  assert.equal(toastText(none), us.MESSAGES.en.vodNoPlayer);
  const dir = makeEnv({ href: 'https://www.twitch.tv/directory', gmStore: paired() });
  key(dir);
  assert.equal(dir.requests.length, 0);
  assert.equal(toastText(dir), us.MESSAGES.en.liveNotLive, 'D2 a：非影片頁照舊');
});

test('Twitch 錄影：暫停不送 /stop、不關音訊；拖回聽過的段落 → 照影片時間顯示、不重新送音；倍速 2 → 收尾換段、提示倍速較快', async () => {
  const env = twVodEnv();
  await vodOn(env);
  await vodHeard(env);
  const v = env.tw.video;
  v.paused = true;
  v.fire('pause');
  for (const c of pending(env, CHUNK)) reply(c, 202, OK202);
  await settle(env);
  assert.equal(env.requests.filter((r) => r.path === STOP).length, 0, '不送 /stop');
  assert.equal(env.audio.contexts[0].closed, 0);
  v.paused = false;
  v.fire('playing');
  seekTo(env, 30.2);
  for (const c of pending(env, CHUNK)) reply(c, 202, OK202);
  await settle(env);
  assert.equal(env.by('vod-state').pop().to, 'align');
  assert.deepEqual(cues(env), [[{ text: 'こんにちは', lang: 'ja' }, { text: '你好', lang: 'zh-Hant-TW' }]], '照影片時間顯示');
  const n = chunkCount(env);
  vfeed(env, 6);
  assert.equal(chunkCount(env), n, '聽過的段落不重新送音');
  seekTo(env, 500);
  v.playbackRate = 2;
  v.fire('ratechange');
  vfeed(env, 6);
  const c = last(env, CHUNK);
  assert.ok(c && c.body.seg >= 2, '沒聽過的地方：新的一段照常送');
  assert.ok(env.by('vod-notice').some((d) => d.key === 'vodFast'));
});

test('Twitch 錄影（舊伺服器，/start 回應沒有 mode）：照直播的做法——暫停送 /stop、恢復播放開新會話', async () => {
  const env = twVodEnv();
  await vodOn(env, { start: LEGACY_START });
  const v = env.tw.video;
  v.paused = true;
  v.fire('pause');
  assert.deepEqual(last(env, STOP).body, { sessionId: SID });
  v.paused = false;
  play(env, v);
  reply(last(env, '/api/settings'), 200, SETTINGS());
  await settle(env);
  assert.deepEqual(last(env, START).body, { targetLang: 'zh-TW', mode: 'vod' }, '恢復：開新會話');
  assert.equal(v.captures, 2);
});

test('Twitch 錄影 換頁（實測：同一個 <video>、網址先變）：下一個音訊回呼就停（nav）、新片的聲音不送、字幕庫清空；loadedmetadata 先到也一樣停', async () => {
  const env = twVodEnv();
  await vodOn(env);
  await vodHeard(env);
  const n = chunkCount(env);
  goTo(env, TW_VOD2);
  const proc = env.audio.procs[env.audio.procs.length - 1];
  vfeed(env, 1);
  assert.deepEqual(env.by('live-stop').map((d) => d.reason), ['nav'], '換片後第一個音訊回呼就停');
  assert.equal(proc.onaudioprocess, null, '之後的音訊不再處理');
  assert.equal(chunkCount(env), n, '新片的聲音不送');
  assert.equal(hostEl(env), null, '字幕層拿掉');
  // 回到原來的錄影：字幕庫已清空，聽過的地方也重新送
  goTo(env, TW_VOD);
  env.tw.video.currentTime = 30.2;
  await vodOn(env, { start: VOD_START({ sessionId: SID2 }) });
  vfeed(env, 6);
  assert.ok(pending(env, CHUNK).length, '換片之後回來：重新送');
  const e2 = twVodEnv();
  await vodOn(e2);
  goTo(e2, TW_VOD2);
  for (const type of ['pause', 'emptied', 'loadstart', 'loadedmetadata']) e2.tw.video.fire(type);
  assert.deepEqual(e2.by('live-stop').map((d) => d.reason), ['nav']);
});

test('Twitch 名稱（D1 a）：選單在頻道頁與錄影頁都是「直播／影片語音字幕」；懸浮球面板的列在錄影、精華片段頁是「影片語音字幕」、頻道頁照舊「直播字幕」、目錄頁沒有', async () => {
  for (const env of [makeEnv({ gmStore: paired() }), twVodEnv(), twVodEnv({ href: TW_CLIP })]) {
    assert.ok(env.menu.some((m) => m.label === us.MESSAGES.en.liveMenuYt));
    assert.ok(!env.menu.some((m) => m.label === us.MESSAGES.en.liveTitle));
  }
  assert.equal(await panelRow(twVodEnv()), us.MESSAGES.en.vodTitle);
  assert.equal(await panelRow(twVodEnv({ href: TW_CLIP })), us.MESSAGES.en.vodTitle);
  assert.equal(await panelRow(twVodEnv({ live: true })), us.MESSAGES.en.vodTitle, '錄影頁有整頁直播標記也是影片');
  assert.equal(await panelRow(makeEnv({ gmStore: paired() })), us.MESSAGES.en.liveTitle);
  assert.equal(await panelRow(makeEnv({ href: 'https://www.twitch.tv/directory', gmStore: paired() })), null);
  const on = twVodEnv();
  await vodOn(on);
  assert.equal(await panelRow(on), us.MESSAGES.en.vodTitle, '開著時照目前的模式');
});

test('Twitch 精華片段：captureStream 丟 SecurityError（跨來源 MP4）→ 先把整個片段下載下來（cors、不帶 cookie、不加標頭；下載中播放器完全不碰），下載完 src 換成 blob:、載入後回到換之前的時間與倍速、原本在播就 play()，第二次擷取成功並開成一般影片；成功後保留 blob 來源（關掉再開直接擷取、不再下載）', async () => {
  const env = twVodEnv({ href: TW_CLIP, duration: 30 });
  const { v, log, net } = clipify(env);
  v.playbackRate = 1.25;
  await pressOn(env);
  assert.equal(v.captures, 1);
  assert.equal(net.fetches.length, 1);
  const f = net.fetches[0];
  assert.equal(f.url, CLIP_SRC);
  assert.deepEqual([f.opts.mode, f.opts.credentials, !!f.opts.signal, 'headers' in f.opts], ['cors', 'omit', true, false], '不加 Range 等標頭（會觸發預檢而失敗）');
  assert.deepEqual(log, [], '下載中播放器完全不碰');
  assert.ok(has20s(env), '下載最多 20 秒');
  assert.equal(startCount(env), 0, '載入完成前不開會話');
  assert.equal(env.audio.contexts.length, 0);
  v.currentTime = 13;   // 下載中照常播放
  await fetched(env, net);
  assert.equal(net.made.length, 1);
  const u = net.made[0].url;
  assert.equal(net.made[0].blob.size, 1000, '下載到的整個片段');
  assert.deepEqual(log, [['src', u]], '換成 blob:');
  assert.equal(has20s(env), false);
  assert.ok(has10s(env), '等載入最多 10 秒');
  v.fire('emptied');
  v.fire('loadstart');
  assert.deepEqual(net.revoked, [], '自己換上的 blob 不收回');
  loaded(v);
  assert.deepEqual([v.currentTime, v.playbackRate], [13, 1.25], '回到換之前的時間與倍速');
  assert.deepEqual(log.slice(1), [['play']], '原本在播：繼續播');
  assert.equal(has10s(env), false);
  assert.equal(v.count('loadedmetadata') + v.count('error'), 0, '切換用的監聽清掉');
  v.readyState = 4;
  env.clock.runTimers(500);
  await settle(env);
  assert.equal(v.captures, 2);
  const st = last(env, START);
  assert.deepEqual(st.body, { targetLang: 'zh-TW', mode: 'vod' });
  reply(st, 200, VOD_START());
  await settle(env);
  vfeed(env, 6);
  assert.ok(last(env, CHUNK), '片段的聲音照常送');
  assert.deepEqual(corsSteps(env), ['fetch', 'swap', 'reloaded']);
  key(env);
  assert.equal(v.src, u, '關掉後不換回');
  assert.deepEqual(net.revoked, []);
  const n = log.length;
  await vodOn(env, { start: VOD_START({ sessionId: SID2 }) });
  assert.equal(log.length, n, '再開：直接擷取、不再換來源');
  assert.equal(net.fetches.length, 1, '不再下載');
  assert.equal(v.captures, 3);
  // 原本暫停中：換來源後不播放
  const ps = twVodEnv({ href: TW_CLIP, duration: 30 });
  const p = clipify(ps);
  p.v.paused = true;
  await pressOn(ps);
  await fetched(ps, p.net);
  loaded(p.v, 4);
  assert.ok(!p.log.some((e) => e[0] === 'play'), '原本暫停：不 play()');
  assert.equal(p.v.currentTime, 12);
  await settle(ps);
  assert.ok(last(ps, START));
});

test('Twitch 精華片段：下載失敗（網路錯、非 2xx、20 秒逾時、content-length 超過 200 MB、沒有長度但讀到超過 200 MB）→ 播放器完全沒被碰（src、crossOrigin、時間、倍速、播放）、不建 blob，提示抓不到聲音', async () => {
  const cases = {
    network: (env, net) => net.fetches[0].reject(new TypeError('Failed to fetch')),
    status: (env, net) => net.fetches[0].resolve(clipRes({ status: 403 })),
    timeout: (env) => env.clock.runTimers(20000),
    size: (env, net) => net.fetches[0].resolve(clipRes({ len: 200 * MB + 1 })),
    stream: (env, net) => net.fetches[0].resolve(clipRes({ len: null, parts: [{ byteLength: 150 * MB }, { byteLength: 60 * MB }, new Uint8Array(10)] })),
  };
  const why = { network: 'network', status: 'status', timeout: 'timeout', size: 'size', stream: 'size' };
  for (const how of Object.keys(cases)) {
    const env = twVodEnv({ href: TW_CLIP, duration: 30 });
    const { v, log, net } = clipify(env);
    v.playbackRate = 1.5;
    const seeks = seekLog(v);
    await pressOn(env);
    cases[how](env, net);
    await settle(env);
    assert.deepEqual(log, [], `${how}：沒換 src、沒設 crossOrigin、沒 play／pause`);
    assert.deepEqual(seeks, [], `${how}：沒 seek`);
    assert.deepEqual([v.src, v.getAttribute('crossorigin'), v.playbackRate, v.paused], [CLIP_SRC, null, 1.5, false], how);
    assert.equal(net.made.length, 0, how);
    assert.equal(toastText(env), us.MESSAGES.en.liveNoAudio, how);
    assert.deepEqual(env.by('live-stop').map((d) => d.reason), ['no-audio'], how);
    assert.equal(startCount(env), 0, how);
    assert.equal(has20s(env) || has10s(env), false, how);
    assert.deepEqual(corsSteps(env), ['fetch', `fetch-fail:${why[how]}`], how);
    if (how === 'timeout' || how === 'size' || how === 'stream') assert.equal(net.fetches[0].aborted, true, `${how}：下載中止`);
  }
  const big = twVodEnv({ href: TW_CLIP, duration: 30 });
  const b = clipify(big);
  await pressOn(big);
  const r = clipRes({ len: 200 * MB + 1 });
  b.net.fetches[0].resolve(r);
  await settle(big);
  assert.equal(r.read.n, 0, 'content-length 超過上限：一塊都不讀');
  const st = twVodEnv({ href: TW_CLIP, duration: 30 });
  const s = clipify(st);
  await pressOn(st);
  const r2 = clipRes({ len: null, parts: [{ byteLength: 150 * MB }, { byteLength: 60 * MB }, new Uint8Array(10)] });
  s.net.fetches[0].resolve(r2);
  await settle(st);
  assert.equal(r2.read.n, 2, '累計超過上限就停、不再讀');
});

test('Twitch 精華片段：換成 blob 後擷取仍丟錯 → src 設回原本的網址、還原時間與倍速、原本在播的繼續播、收回 blob，然後才提示抓不到聲音；再按一次不重試同一個來源', async () => {
  const env = twVodEnv({ href: TW_CLIP, duration: 30 });
  const { v, log, net } = clipify(env, { still: true });
  await pressOn(env);
  await fetched(env, net);
  const u = net.made[0].url;
  loaded(v, 4);
  await settle(env);
  assert.equal(v.captures, 2);
  assert.deepEqual(log, [['src', u], ['play'], ['src', CLIP_SRC], ['play']]);
  assert.equal(v.currentTime, 12);
  assert.deepEqual(net.revoked, [u], 'blob 收回');
  assert.equal(toastText(env), us.MESSAGES.en.liveNoAudio);
  assert.equal(startCount(env), 0);
  assert.deepEqual(corsSteps(env), ['fetch', 'swap', 'reloaded', 'restore']);
  v.readyState = 4;
  await pressOn(env);
  assert.equal(v.captures, 3);
  assert.equal(net.fetches.length, 1, '同一個來源不再重試');
  assert.equal(log.length, 4);
  assert.equal(toastText(env), us.MESSAGES.en.liveNoAudio);
  assert.equal(startCount(env), 0);
});

test('Twitch 精華片段：換成 blob 後載入出錯或 10 秒逾時 → src 設回原本的網址、還原時間與倍速、原本在播的繼續播、收回 blob，然後才提示抓不到聲音；錄影（blob:）與直播頁的 SecurityError 不下載', async () => {
  for (const how of ['error', 'timeout']) {
    const env = twVodEnv({ href: TW_CLIP, duration: 30 });
    const { v, log, net } = clipify(env);
    v.playbackRate = 1.5;
    await pressOn(env);
    await fetched(env, net);
    const u = net.made[0].url;
    if (how === 'error') v.fire('error');
    else env.clock.runTimers(10000);
    assert.deepEqual(log, [['src', u], ['src', CLIP_SRC], ['play']], how);
    assert.deepEqual([v.currentTime, v.playbackRate], [12, 1.5], how);
    assert.deepEqual(net.revoked, [u], how);
    assert.equal(toastText(env), us.MESSAGES.en.liveNoAudio, how);
    assert.equal(startCount(env), 0, how);
    assert.equal(has10s(env), false, how);
    assert.equal(v.count('loadedmetadata') + v.count('error'), 0, how);
    assert.deepEqual(corsSteps(env), ['fetch', 'swap', how], how);
  }
  const securityError = (v) => () => { v.captures++; const e = new Error('cross-origin'); e.name = 'SecurityError'; throw e; };
  const blob = twVodEnv();
  const bn = clipNet(blob);
  blob.tw.video.captureStream = securityError(blob.tw.video);
  await pressOn(blob);
  assert.equal(blob.tw.video.captures, 1);
  assert.equal(bn.fetches.length, 0);
  assert.equal(toastText(blob), us.MESSAGES.en.liveNoAudio);
  const live = makeEnv({ gmStore: paired() });
  const ln = clipNet(live);
  live.tw.video.currentSrc = CLIP_SRC;
  live.tw.video.captureStream = securityError(live.tw.video);
  await pressOn(live);
  assert.equal(ln.fetches.length, 0);
  assert.equal(toastText(live), us.MESSAGES.en.liveNoAudio);
});

// 記下播放器被 seek 到哪些時間（clipify 重設 src 時的歸零也會記到）
function seekLog(v) {
  const seeks = [];
  let t = v.currentTime;
  Object.defineProperty(v, 'currentTime', { configurable: true, get() { return t; }, set(x) { seeks.push(x); t = x; } });
  return seeks;
}

test('Twitch 精華片段 下載中關掉字幕：中止下載、播放器什麼都不碰、不提示；這次不算試過，再開會重新下載', async () => {
  const env = twVodEnv({ href: TW_CLIP, duration: 30 });
  const { v, log, net } = clipify(env);
  const seeks = seekLog(v);
  await pressOn(env);
  key(env);
  assert.deepEqual(env.by('live-stop').map((d) => d.reason), ['user']);
  assert.equal(net.fetches[0].aborted, true, '下載中止');
  assert.equal(has20s(env), false);
  await settle(env);
  env.clock.runTimers();
  await settle(env);
  assert.deepEqual(log, []);
  assert.deepEqual(seeks, []);
  assert.equal(net.made.length, 0);
  assert.notEqual(toastText(env), us.MESSAGES.en.liveNoAudio);
  assert.deepEqual(env.by('live-stop').map((d) => d.reason), ['user'], '不再關一次');
  assert.deepEqual(corsSteps(env), ['fetch']);
  await pressOn(env);
  assert.equal(net.fetches.length, 2, '再開：重新下載');
  assert.equal(net.fetches[1].aborted, false);
});

test('Twitch 精華片段 換成 blob 之後（等載入中）關掉字幕：會話相關的全部取消，但播放器照樣還原——之後 loadedmetadata 到 → 回到原時間與倍速、原本在播就 play()、保留 blob；不重試擷取、不開會話、不再關一次', async () => {
  const env = twVodEnv({ href: TW_CLIP, duration: 30 });
  const { v, log, net } = clipify(env);
  v.playbackRate = 1.25;
  await pressOn(env);
  await fetched(env, net);
  const u = net.made[0].url;
  key(env);
  assert.deepEqual(env.by('live-stop').map((d) => d.reason), ['user']);
  loaded(v, 4);
  await settle(env);
  assert.deepEqual([v.currentTime, v.playbackRate], [12, 1.25], '回到原時間與倍速');
  assert.deepEqual(log, [['src', u], ['play']], '原本在播：繼續播');
  assert.equal(v.src, u, '載入成功：保留 blob');
  assert.deepEqual(net.revoked, []);
  assert.equal(v.captures, 1, '不重試擷取');
  assert.equal(startCount(env), 0, '不開會話');
  assert.equal(has10s(env), false, '逾時計時器清掉');
  assert.equal(v.count('loadedmetadata') + v.count('error'), 0, '監聽清掉');
  assert.deepEqual(env.by('live-stop').map((d) => d.reason), ['user'], '不再關一次');
  env.clock.runTimers();
  await settle(env);
  assert.equal(log.length, 2);
  // 原本暫停中：只還原時間、不播放
  const ps = twVodEnv({ href: TW_CLIP, duration: 30 });
  const p = clipify(ps);
  p.v.paused = true;
  await pressOn(ps);
  await fetched(ps, p.net);
  key(ps);
  loaded(p.v, 4);
  assert.equal(p.v.currentTime, 12);
  assert.ok(!p.log.some((e) => e[0] === 'play'), '原本暫停：不 play()');
});

test('Twitch 精華片段 換成 blob 之後關掉字幕、接著載入出錯或 10 秒逾時：播放器照樣還原（src 設回原網址、時間與倍速、原本在播的繼續播、收回 blob），但不提示、不關會話（已經關了）', async () => {
  for (const how of ['error', 'timeout']) {
    const env = twVodEnv({ href: TW_CLIP, duration: 30 });
    const { v, log, net } = clipify(env);
    v.playbackRate = 1.5;
    await pressOn(env);
    await fetched(env, net);
    const u = net.made[0].url;
    key(env);
    if (how === 'error') v.fire('error');
    else env.clock.runTimers(10000);
    await settle(env);
    assert.deepEqual(log, [['src', u], ['src', CLIP_SRC], ['play']], how);
    assert.deepEqual([v.currentTime, v.playbackRate], [12, 1.5], how);
    assert.deepEqual(net.revoked, [u], how);
    assert.notEqual(toastText(env), us.MESSAGES.en.liveNoAudio, how);
    assert.deepEqual(env.by('live-stop').map((d) => d.reason), ['user'], how);
    assert.equal(startCount(env), 0, how);
    assert.equal(has10s(env), false, how);
    assert.equal(v.count('loadedmetadata') + v.count('error'), 0, how);
  }
});

test('Twitch 精華片段 換成 blob 之後關掉字幕、接著換到別的片段（網址與 src 都變）：舊的還原回呼什麼都不碰（時間、src、播放），blob 在播放器換來源時收回、監聽拿掉', async () => {
  for (const how of ['loaded', 'error', 'timeout']) {
    const env = twVodEnv({ href: TW_CLIP, duration: 30 });
    const { v, log, net } = clipify(env);
    await pressOn(env);
    await fetched(env, net);
    const u = net.made[0].url;
    key(env);
    goTo(env, TW_CLIP2);
    v.src = CLIP_SRC2;
    v.currentTime = 3;
    v.fire('emptied');
    v.fire('loadstart');
    assert.deepEqual(net.revoked, [u], `${how}：播放器換了來源 → 收回 blob`);
    assert.equal(v.count('emptied') + v.count('loadstart'), 0, `${how}：回收用的監聽拿掉`);
    if (how === 'loaded') loaded(v, 4);
    else if (how === 'error') v.fire('error');
    else env.clock.runTimers(10000);
    await settle(env);
    assert.equal(v.currentTime, 3, how);
    assert.deepEqual(log, [['src', u], ['src', CLIP_SRC2]], how);
    assert.deepEqual(net.revoked, [u], how);
    assert.equal(has10s(env), false, how);
    assert.equal(v.count('loadedmetadata') + v.count('error'), 0, how);
    assert.deepEqual(env.by('live-stop').map((d) => d.reason), ['user'], how);
  }
});

test('Twitch 精華片段 換成 blob 之後關掉又馬上再開：新會話接手同一次切換——不再下載、不再換來源、載入後只 seek 一次、只 play 一次、開成新會話；之後的逾時與 error 不關新會話。載入失敗時只還原一次、新會話照實提示抓不到聲音', async () => {
  const env = twVodEnv({ href: TW_CLIP, duration: 30 });
  const { v, log, net } = clipify(env);
  await pressOn(env);
  await fetched(env, net);
  const u = net.made[0].url;
  key(env);
  const seeks = seekLog(v);
  await pressOn(env);
  assert.equal(net.fetches.length, 1, '不再下載');
  assert.deepEqual(log, [['src', u]], '不再換來源');
  assert.equal(v.captures, 1, '載入完成前不擷取');
  loaded(v, 4);
  await settle(env);
  assert.deepEqual(seeks, [12], '只 seek 一次');
  assert.deepEqual(log.slice(1), [['play']], '只 play 一次');
  assert.equal(v.captures, 2);
  reply(last(env, START), 200, VOD_START());
  await settle(env);
  env.clock.runTimers(10000);
  v.fire('error');
  await settle(env);
  assert.deepEqual(env.by('live-stop').map((d) => d.reason), ['user'], '新會話沒被關掉');
  assert.equal(v.src, u);
  assert.equal(v.count('error'), 0, '切換用的監聽都清掉');
  for (const how of ['error', 'timeout']) {
    const e2 = twVodEnv({ href: TW_CLIP, duration: 30 });
    const c2 = clipify(e2);
    await pressOn(e2);
    await fetched(e2, c2.net);
    const u2 = c2.net.made[0].url;
    key(e2);
    await pressOn(e2);
    if (how === 'error') c2.v.fire('error');
    else e2.clock.runTimers(10000);
    await settle(e2);
    assert.deepEqual(c2.log, [['src', u2], ['src', CLIP_SRC], ['play']], how);
    assert.equal(c2.v.currentTime, 12, how);
    assert.deepEqual(c2.net.revoked, [u2], how);
    assert.equal(c2.net.fetches.length, 1, how);
    assert.equal(toastText(e2), us.MESSAGES.en.liveNoAudio, how);
    assert.deepEqual(e2.by('live-stop').map((d) => d.reason), ['user', 'no-audio'], how);
    assert.equal(startCount(e2), 0, how);
    assert.equal(has10s(e2), false, how);
  }
});

test('Twitch 精華片段 切換中的身分：下載中換到別的片段（網址與 src 都變）→ 下載完不建 blob、不碰播放器、舊會話收掉；換成 blob 後載入中換片段 → 舊回呼不碰新片段；新片段自己下載一次、舊的 blob 收回（同一元素最多一個），舊的計時器不關新會話', async () => {
  const e1 = twVodEnv({ href: TW_CLIP, duration: 30 });
  const c1 = clipify(e1);
  await pressOn(e1);
  goTo(e1, TW_CLIP2);
  c1.v.src = CLIP_SRC2;
  c1.v.currentTime = 3;
  await fetched(e1, c1.net);
  assert.equal(c1.net.made.length, 0, '身分不符：不建 blob');
  assert.deepEqual(c1.log, [['src', CLIP_SRC2]], '不碰播放器');
  assert.equal(c1.v.currentTime, 3);
  assert.equal(startCount(e1), 0);
  assert.deepEqual(e1.by('live-stop').map((d) => d.reason), ['nav']);
  assert.deepEqual(corsSteps(e1), ['fetch', 'stale']);
  assert.equal(has10s(e1) || has20s(e1), false);
  // 換成 blob 後、等載入中換片段（Twitch 換網址、設新的 src，同一個元素）
  const e2 = twVodEnv({ href: TW_CLIP, duration: 30 });
  const c2 = clipify(e2);
  await pressOn(e2);
  await fetched(e2, c2.net);
  const u1 = c2.net.made[0].url;
  goTo(e2, TW_CLIP2);
  c2.v.src = CLIP_SRC2;
  c2.v.currentTime = 3;
  loaded(c2.v, 4);
  await settle(e2);
  assert.equal(c2.v.currentTime, 3, '新片段的時間不動');
  assert.deepEqual(c2.log, [['src', u1], ['src', CLIP_SRC2]], '不 play、不還原、不把 src 設回舊片段');
  assert.equal(startCount(e2), 0, '舊的會話不在新片段開');
  assert.equal(has10s(e2), false);
  // 在新片段開：新的來源自己下載一次；舊的 blob 換新的時收回
  c2.v.paused = false;
  await pressOn(e2);
  assert.equal(c2.net.fetches.length, 2);
  assert.equal(c2.net.fetches[1].url, CLIP_SRC2);
  await fetched(e2, c2.net);
  assert.deepEqual(c2.net.revoked, [u1], '同一個元素最多留一個 blob');
  loaded(c2.v, 4);
  await settle(e2);
  reply(last(e2, START), 200, VOD_START());
  await settle(e2);
  const stops = e2.by('live-stop').length;
  e2.clock.runTimers(10000);
  await settle(e2);
  assert.equal(e2.by('live-stop').length, stops, '新會話沒被關掉');
});

test('Twitch 精華片段 下載暫時失敗（網路錯、20 秒逾時）：不自己重試，使用者再按開啟會重新下載同一個來源；永久失敗（非 2xx、超過 200 MB、建不出 blob）再按不重試同一個來源', async () => {
  const fails = {
    network: (env, net) => net.fetches[0].reject(new TypeError('Failed to fetch')),
    timeout: (env) => env.clock.runTimers(20000),
    status: (env, net) => net.fetches[0].resolve(clipRes({ status: 403 })),
    size: (env, net) => net.fetches[0].resolve(clipRes({ len: 200 * MB + 1 })),
    blob: (env, net) => { env.ctx.URL.createObjectURL = () => { throw new Error('no blob'); }; net.fetches[0].resolve(clipRes()); },
  };
  for (const how of Object.keys(fails)) {
    const env = twVodEnv({ href: TW_CLIP, duration: 30 });
    const { v, log, net } = clipify(env);
    await pressOn(env);
    fails[how](env, net);
    await settle(env);
    assert.equal(toastText(env), us.MESSAGES.en.liveNoAudio, how);
    env.clock.runTimers();
    await settle(env);
    assert.equal(net.fetches.length, 1, `${how}：不會自己重試`);
    assert.equal(startCount(env), 0, how);
    await pressOn(env);
    if (how === 'network' || how === 'timeout') {
      assert.equal(net.fetches.length, 2, `${how}：再按開啟 → 重新下載`);
      assert.equal(net.fetches[1].url, CLIP_SRC, how);
      await fetched(env, net);
      const u = net.made[0].url;
      assert.deepEqual(log, [['src', u]], `${how}：這次下載成功 → 換成 blob`);
      loaded(v, 4);
      await settle(env);
      assert.ok(last(env, START), `${how}：開成會話`);
    } else {
      assert.equal(net.fetches.length, 1, `${how}：同一個來源不再重試`);
      assert.deepEqual(log, [], how);
      assert.equal(toastText(env), us.MESSAGES.en.liveNoAudio, how);
      assert.equal(startCount(env), 0, how);
    }
  }
});

test('Twitch 精華片段 持有 blob 的 <video> 被網站整個移除（沒換來源）：關掉字幕、播放器重綁、下一次開始切換時收回 blob、拿掉監聽；還接在頁面上的不收', async () => {
  // 先開成功（src 換成 blob、會話開著）
  const ready = async () => {
    const env = twVodEnv({ href: TW_CLIP, duration: 30 });
    const c = clipify(env);
    await pressOn(env);
    await fetched(env, c.net);
    loaded(c.v, 4);
    await settle(env);
    reply(last(env, START), 200, VOD_START());
    await settle(env);
    return { env, ...c, u: c.net.made[0].url };
  };
  const gone = (v) => v.count('emptied') + v.count('loadstart');
  // 關掉字幕
  const a = await ready();
  a.env.tw.player.removeChild(a.v);
  assert.equal(a.v.isConnected, false);
  assert.deepEqual(a.net.revoked, [], '前提：移除元素本身不觸發回收');
  key(a.env);
  assert.deepEqual(a.net.revoked, [a.u], '關掉字幕：持有者已不在頁面 → 收回');
  assert.equal(gone(a.v), 0, '回收用的監聽拿掉');
  // 播放器重綁（音軌結束時 <video> 已不在頁面）
  const b = await ready();
  b.env.tw.player.removeChild(b.v);
  b.env.tw.track.fire('ended');
  assert.ok(b.env.by('live-stop').some((d) => d.reason === 'rebind'), '前提：走了重綁');
  assert.deepEqual(b.net.revoked, [b.u], '重綁：收回');
  assert.equal(gone(b.v), 0);
  // 關掉時還在頁面（保留 blob），之後網站換成新的 <video>（新片段）：下一次開始切換時收回舊的
  const c = await ready();
  key(c.env);
  assert.deepEqual(c.net.revoked, [], '還接在頁面上：不收');
  c.env.tw.player.removeChild(c.v);
  goTo(c.env, TW_CLIP2);
  const nv = newVideo(c.env.dom, 30);
  c.env.tw.player.appendChild(nv.video);
  c.env.tw.video = nv.video;
  const c2 = clipify(c.env, { src: CLIP_SRC2 });
  await pressOn(c.env);
  assert.equal(c2.net.fetches.length, 1, '前提：新元素開始切換');
  assert.deepEqual(c2.net.revoked, [c.u], '開始切換：收回不在頁面上的舊持有者');
  assert.equal(gone(c.v), 0);
});

test('Twitch 診斷：live-mode／live-cors 只帶列舉值；任何診斷都不含錄影編號、片段 slug、影片來源網址、blob 網址', async () => {
  const env = twVodEnv();
  await vodOn(env);
  await vodHeard(env);
  seekTo(env, 30.2);
  const clip = twVodEnv({ href: TW_CLIP, duration: 30 });
  const { v, net } = clipify(clip);
  await pressOn(clip);
  await fetched(clip, net);
  loaded(v, 4);
  await settle(clip);
  const bad = twVodEnv({ href: TW_CLIP, duration: 30 });
  const b = clipify(bad);
  await pressOn(bad);
  b.net.fetches[0].resolve(clipRes({ status: 404 }));
  await settle(bad);
  const STEPS = ['fetch', 'fetch-fail', 'swap', 'reloaded', 'error', 'timeout', 'stale', 'restore'];
  const WHY = ['network', 'status', 'timeout', 'size', 'blob', 'none'];
  for (const e of [clip, bad]) {
    for (const d of e.by('live-cors')) {
      assert.ok(STEPS.includes(d.step), d.step);
      if (d.step === 'fetch-fail') { assert.deepEqual(Object.keys(d), ['step', 'why']); assert.ok(WHY.includes(d.why), d.why); } else assert.deepEqual(Object.keys(d), ['step']);
    }
  }
  assert.deepEqual(corsSteps(bad), ['fetch', 'fetch-fail:status']);
  for (const e of [env, clip, bad]) {
    for (const d of e.diags()) for (const s of ['2345678901', TW_SLUG, 'somechan', 'twitchcdn', 'blob:', 'sig=', SID]) assert.ok(!d.raw.includes(s), `${d.event} ${d.raw}`);
  }
});

// ===========================================================================
// 字幕可拖曳（plans/imt-lite-subtitle-drag.md 包 2、修訂 1 的 R1／R2／R4）
// ===========================================================================

const SUB_KEY = 'live|www.twitch.tv';
const stackOf = (env) => find(shadow(env), 'stack')[0];
const sprops = (env) => ({ ...stackOf(env).style.props });
const RECT = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
const onSub = (env) => [hostEl(env), env.tw.player, env.dom.body, env.dom.html, env.dom.document, env.win];
const onVideo = (env) => [env.tw.video, env.tw.player, env.dom.body, env.dom.html, env.dom.document, env.win];
const DRAG_TYPES = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'lostpointercapture', 'mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu', 'wheel'];
// 指標／滑鼠事件：照註冊順序送給 window 的監聽，stopImmediatePropagation 之後的收不到（和真的一樣）；回傳事件物件
function ptr(env, type, init = {}) {
  const { path = [], ...rest } = init;
  const ev = { type, isTrusted: true, button: 0, isPrimary: true, pointerType: 'mouse', pointerId: 1, clientX: 0, clientY: 0, detail: 1,
    target: path[0] || env.dom.body, prevented: false, stopped: false,
    composedPath() { return path.slice(); }, preventDefault() { this.prevented = true; }, stopImmediatePropagation() { this.stopped = true; }, stopPropagation() {},
    ...rest };
  for (const l of [...env.win.ls]) {
    if (l.type !== type) continue;
    l.fn(ev);
    if (ev.stopped) break;
  }
  return ev;
}
// 播放器（網頁）的監聽：在腳本之後註冊（document-start 的腳本排在前面）
function playerSpy(env) {
  const got = [];
  for (const t of DRAG_TYPES) env.win.addEventListener(t, (e) => got.push(t), true);
  return got;
}
// 開字幕、宿主 1000×500、字幕框 200×60，出一句字幕
async function subOn(env, { host = RECT(0, 0, 1000, 500), box = RECT(400, 380, 200, 60), items = [{ id: 1, src: 'hi', dst: '嗨', lang: 'en', skipped: false, error: null, audioMs: 500 }] } = {}) {
  await turnOn(env);
  hostEl(env).rect = host;
  stackOf(env).rect = box;
  reply(last(env, POLL), 200, pollReply('ready', items.length, items));
  await settle(env);
}
// 一次完整的按壓：按下 → （移動）→ 放開 → click（放開在影片上時 click 的目標是共同祖先，路徑裡不一定有宿主）
function pressSub(env, { from = [500, 400], to = null, id = 1, clickPath } = {}) {
  const down = ptr(env, 'pointerdown', { clientX: from[0], clientY: from[1], pointerId: id, path: onSub(env) });
  const move = to ? ptr(env, 'pointermove', { clientX: to[0], clientY: to[1], pointerId: id }) : null;
  const end = to || from;
  const up = ptr(env, 'pointerup', { clientX: end[0], clientY: end[1], pointerId: id });
  const click = ptr(env, 'click', { clientX: end[0], clientY: end[1], path: clickPath || [env.tw.player, env.dom.body, env.dom.html] });
  return { down, move, up, click };
}
const storedPos = (env) => us.readSubPos(env.gmStore.subPos, SUB_KEY);
// 下一次取件（閒時 400 ms 一次）帶來新的一句
async function moreSub(env, id) {
  env.clock.runTimers(400);
  reply(last(env, POLL), 200, pollReply('ready', id, [{ id, src: 'yo', dst: '唷', lang: 'en', skipped: false, error: null, audioMs: 500 }]));
  await settle(env);
}

test('字幕可拖曳 1／2：按住字幕框起拖——5px 內不動、6px 起跟著動；放開存 live|www.twitch.tv；播放器收不到這次的按下／移動／放開／click；診斷 moved 只有數字', async () => {
  const env = makeEnv({ gmStore: paired() });
  await subOn(env);
  const got = playerSpy(env);
  assert.deepEqual(sprops(env), { bottom: 'max(12%, 56px)' }, '沒拖過：只有預設的底邊');
  const down = ptr(env, 'pointerdown', { clientX: 500, clientY: 400, path: onSub(env) });
  assert.ok(down.prevented && down.stopped, '按在字幕框上：取消預設（不送相容滑鼠事件）並停止傳遞');
  assert.deepEqual(hostEl(env).captures, [['set', 1]], '指標抓在宿主上（.cue 會被重畫）');
  const m5 = ptr(env, 'pointermove', { clientX: 503, clientY: 404 });
  assert.ok(m5.stopped);
  assert.deepEqual(sprops(env), { bottom: 'max(12%, 56px)' }, '剛好 5px：還算點擊，不動');
  ptr(env, 'pointermove', { clientX: 506, clientY: 400 });
  assert.equal(sprops(env).left, '506px', '6px 起：中心跟著滑鼠（預設中心 500）');
  assert.equal(sprops(env).bottom, '60px', '底邊從預設位置（500×12%＝60）起算');
  assert.equal(hostEl(env).style.props.cursor, 'grabbing');
  ptr(env, 'pointermove', { clientX: 350, clientY: 200 });
  assert.deepEqual([sprops(env).left, sprops(env).bottom], ['350px', '260px']);
  assert.deepEqual([sprops(env).transform, sprops(env).width, sprops(env)['max-width'], sprops(env).right], ['translateX(-50%)', 'max-content', '92%', 'auto']);
  const up = ptr(env, 'pointerup', { clientX: 350, clientY: 200 });
  assert.ok(up.stopped);
  assert.equal(hostEl(env).style.props.cursor, undefined, '放開：游標樣式拿掉');
  assert.deepEqual(hostEl(env).captures, [['set', 1], ['release', 1]]);
  assert.deepEqual(storedPos(env), { x: 0.35, b: 0.52 });
  const click = ptr(env, 'click', { path: [env.tw.player, env.dom.body, env.dom.html] });
  assert.ok(click.prevented && click.stopped, '放開後緊接的 click 不給播放器（目標是共同祖先也一樣）');
  assert.deepEqual(got, [], '播放器一個事件都沒收到');
  assert.deepEqual(env.by('live-subpos').filter((d) => d.action === 'moved'), [{ action: 'moved', x: 0.35, b: 0.52 }]);
  // 接著點影片：照常交給播放器
  const vdown = ptr(env, 'pointerdown', { path: onVideo(env) });
  const vclick = ptr(env, 'click', { path: onVideo(env) });
  assert.ok(!vdown.prevented && !vdown.stopped && !vclick.prevented && !vclick.stopped);
  assert.deepEqual(got, ['pointerdown', 'click']);
});

test('字幕可拖曳：連續拖兩次後的 dblclick 播放器也收不到（兩次 click 都吞了，不能只收到 dblclick 而進出全螢幕）；拖過不算回預設', async () => {
  const env = makeEnv({ gmStore: paired() });
  await subOn(env);
  const got = playerSpy(env);
  pressSub(env, { to: [420, 300] });
  pressSub(env, { from: [420, 300], to: [600, 250] });
  const dbl = ptr(env, 'dblclick', { path: onSub(env) });
  assert.ok(dbl.prevented && dbl.stopped);
  assert.deepEqual(got, []);
  assert.ok(storedPos(env), '拖過的連按兩下不回預設');
  assert.equal(env.by('live-subpos').filter((d) => d.action === 'reset').length, 0);
  assert.equal(env.by('live-subpos').filter((d) => d.action === 'moved').length, 2);
});

test('字幕可拖曳 3／8／R2：路徑沒有宿主、不受信任、右鍵、中鍵、非主要指標、觸控、筆一律不攔；上一次按在字幕、這一次按在影片 → 這次的 click 照常給播放器', async () => {
  const env = makeEnv({ gmStore: paired() });
  await subOn(env);
  const got = playerSpy(env);
  const passes = (ev) => !ev.prevented && !ev.stopped;
  for (const t of ['pointerdown', 'click', 'dblclick', 'mousedown', 'mouseup']) assert.ok(passes(ptr(env, t, { path: onVideo(env) })), t);
  for (const init of [{ isTrusted: false }, { button: 2 }, { button: 1 }, { isPrimary: false }, { pointerType: 'touch' }, { pointerType: 'pen' }]) {
    const d = ptr(env, 'pointerdown', { ...init, path: onSub(env) });
    const m = ptr(env, 'pointermove', { ...init, clientX: 300, clientY: 100 });
    const u = ptr(env, 'pointerup', { ...init, clientX: 300, clientY: 100 });
    assert.ok(passes(d) && passes(m) && passes(u), JSON.stringify(init));
  }
  assert.deepEqual(sprops(env), { bottom: 'max(12%, 56px)' }, '位置不變');
  assert.equal(env.gmStore.subPos, undefined, '沒有寫入');
  assert.equal(hostEl(env).captures, undefined, '沒有抓指標');
  // 按在字幕上（沒拖）→ 那次的 click 吞掉；下一次按在影片上 → click 給播放器
  pressSub(env);
  got.length = 0;
  const d2 = ptr(env, 'pointerdown', { path: onVideo(env) });
  const c2 = ptr(env, 'click', { path: onVideo(env) });
  assert.ok(passes(d2) && passes(c2));
  assert.deepEqual(got, ['pointerdown', 'click']);
  // 鍵盤觸發的 click（detail 0）不算按壓的 click
  pressSub(env, { clickPath: [] });
  got.length = 0;
  ptr(env, 'pointerdown', { path: onSub(env) });
  ptr(env, 'pointerup', {});
  assert.ok(passes(ptr(env, 'click', { detail: 0, path: [env.tw.player] })), '鍵盤觸發的 click 照常');
});

test('字幕可拖曳 R4：在字幕上按右鍵／中鍵、捲滾輪 → mousedown／mouseup／contextmenu／wheel 播放器都收得到（只吞控制器接手的左鍵按壓）', async () => {
  const env = makeEnv({ gmStore: paired() });
  await subOn(env);
  const got = playerSpy(env);
  for (const button of [2, 1]) {
    for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'contextmenu']) {
      const ev = ptr(env, t, { button, path: onSub(env) });
      assert.ok(!ev.prevented && !ev.stopped, `${button} ${t}`);
    }
  }
  assert.ok(!ptr(env, 'wheel', { path: onSub(env) }).stopped);
  assert.deepEqual(got, ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'contextmenu', 'pointerdown', 'mousedown', 'pointerup', 'mouseup', 'contextmenu', 'wheel']);
  // 左鍵接手的那一次：保險用的 mousedown／mouseup 也吞（正常瀏覽器不會送，pointerdown 已取消預設）
  ptr(env, 'pointerdown', { path: onSub(env) });
  assert.ok(ptr(env, 'mousedown', { path: onSub(env) }).stopped);
  ptr(env, 'pointerup', {});
  assert.ok(ptr(env, 'mouseup', { path: onSub(env) }).stopped);
  assert.ok(ptr(env, 'click', { path: onSub(env) }).stopped);
  assert.ok(!ptr(env, 'mouseup', { path: onSub(env) }).stopped, '那次按壓的 click 之後不再吞');
});

test('字幕可拖曳 4：重新整理（同一份 GM 儲存重建環境）→ 出字幕時用存的位置；Twitch 的鍵不影響別的網站', async () => {
  const gmStore = paired({ subPos: us.writeSubPos(undefined, SUB_KEY, { x: 0.3, b: 0.5 }, 1) });
  const env = makeEnv({ gmStore });
  await subOn(env);
  assert.deepEqual(sprops(env), { bottom: '250px', left: '300px', right: 'auto', width: 'max-content', 'max-width': '92%', transform: 'translateX(-50%)' });
  const yt = makeEnv({ href: `https://www.youtube.com/watch?v=${YT_ID}`, gmStore: paired({ subPos: gmStore.subPos }) });
  await settle(yt);
  assert.equal(us.readSubPos(yt.gmStore.subPos, 'live|www.youtube.com'), null, '鍵含主機名稱：YouTube 沒有存過');
});

test('字幕可拖曳 5：兩次沒拖的點擊＋dblclick → 刪掉這個網站的紀錄、回預設位置（bottom 回 max(12%, 56px)、拿掉 left／transform／width）、diag reset、播放器收不到', async () => {
  const other = us.writeSubPos(undefined, 'pv|www.primevideo.com', { x: 0.1, b: 0.1 }, 1);
  const env = makeEnv({ gmStore: paired({ subPos: us.writeSubPos(other, SUB_KEY, { x: 0.3, b: 0.5 }, 2) }) });
  await subOn(env);
  assert.equal(sprops(env).left, '300px');
  const got = playerSpy(env);
  const a = pressSub(env, { clickPath: onSub(env) });
  const b = pressSub(env, { clickPath: onSub(env) });
  const dbl = ptr(env, 'dblclick', { path: onSub(env) });
  assert.ok(a.click.stopped && b.click.stopped && dbl.prevented && dbl.stopped);
  assert.deepEqual(got, []);
  assert.deepEqual(sprops(env), { bottom: 'max(12%, 56px)' });
  assert.equal(storedPos(env), null);
  assert.deepEqual(us.readSubPos(env.gmStore.subPos, 'pv|www.primevideo.com'), { x: 0.1, b: 0.1 }, '別的紀錄還在');
  assert.deepEqual(env.by('live-subpos').filter((d) => d.action === 'reset'), [{ action: 'reset' }]);
  // 只有一次點在字幕上（另一次點在影片）→ dblclick 照常給播放器
  ptr(env, 'pointerdown', { path: onVideo(env) });
  ptr(env, 'click', { path: onVideo(env) });
  pressSub(env, { clickPath: onSub(env) });
  got.length = 0;
  assert.ok(!ptr(env, 'dblclick', { path: onSub(env) }).stopped);
  assert.deepEqual(got, ['dblclick']);
});

test('字幕可拖曳 6：拖曳中新字幕到（render 重建 .cue）→ 留在拖曳中的位置；放開存的是拖曳位置', async () => {
  const env = makeEnv({ gmStore: paired() });
  await subOn(env);
  ptr(env, 'pointerdown', { clientX: 500, clientY: 400, path: onSub(env) });
  ptr(env, 'pointermove', { clientX: 300, clientY: 250 });
  const at = [sprops(env).left, sprops(env).bottom];
  assert.deepEqual(at, ['300px', '210px']);
  await moreSub(env, 2);
  assert.equal(cues(env).length, 2, '字幕照常更新');
  assert.deepEqual([sprops(env).left, sprops(env).bottom], at);
  ptr(env, 'pointerup', { clientX: 300, clientY: 250 });
  assert.deepEqual(storedPos(env), { x: 0.3, b: 0.42 });
});

test('字幕可拖曳 7／R4：pointercancel、失去抓取、視窗失焦 → 回到按下前的位置、不寫入、diag cancel；之後在影片上的點擊照常給播放器', async () => {
  for (const [how, fire] of [['cancel', (env) => ptr(env, 'pointercancel', {})], ['lost', (env) => ptr(env, 'lostpointercapture', {})],
    ['blur', (env) => { for (const l of [...env.win.ls]) if (l.type === 'blur') l.fn({ type: 'blur' }); }]]) {
    const env = makeEnv({ gmStore: paired({ subPos: us.writeSubPos(undefined, SUB_KEY, { x: 0.3, b: 0.5 }, 1) }) });
    await subOn(env);
    const before = sprops(env);
    const raw = env.gmStore.subPos;
    ptr(env, 'pointerdown', { clientX: 500, clientY: 400, path: onSub(env) });
    ptr(env, 'pointermove', { clientX: 100, clientY: 100 });
    assert.notDeepEqual(sprops(env), before, how);
    fire(env);
    assert.deepEqual(sprops(env), before, `${how}：回到按下前`);
    assert.equal(env.gmStore.subPos, raw, `${how}：沒有寫入`);
    assert.equal(hostEl(env).style.props.cursor, undefined);
    assert.deepEqual(env.by('live-subpos').filter((d) => d.action === 'cancel'), [{ action: 'cancel', why: how }]);
    const got = playerSpy(env);
    assert.ok(!ptr(env, 'pointermove', { clientX: 120, clientY: 100 }).stopped, `${how}：所有權已清掉`);
    assert.ok(!ptr(env, 'pointerup', {}).stopped);
    assert.ok(!ptr(env, 'pointerdown', { path: onVideo(env) }).stopped);
    assert.ok(!ptr(env, 'click', { path: onVideo(env) }).stopped);
    assert.deepEqual(got, ['pointermove', 'pointerup', 'pointerdown', 'click']);
    assert.deepEqual(sprops(env), before);
  }
});

test('字幕可拖曳 9：閒置（字幕層還沒掛上）時事件全部放行；非直播網站沒有這些監聽', async () => {
  const env = makeEnv({ gmStore: paired() });
  await settle(env);
  for (const t of DRAG_TYPES) {
    const ev = ptr(env, t, { path: onVideo(env) });
    assert.ok(!ev.prevented && !ev.stopped, t);
  }
  assert.equal(env.clock.timers.size, 0, '閒置不排計時器');
  assert.equal(env.requests.length, 0);
  const other = makeEnv({ href: 'https://example.com/a', gmStore: paired() });
  await settle(other);
  const base = makeEnv({ gmStore: paired() });
  await settle(base);
  assert.equal(base.win.count('dblclick') - other.win.count('dblclick'), 1, '直播網站多一個 dblclick 監聽（拖曳控制器）');
});

test('字幕可拖曳 10：subPos 是壞值 → 預設位置；拖完寫入後別的網站的紀錄還在、壞掉的被丟掉', async () => {
  for (const bad of ['garbage', '{"v":1,"sites":{"live|www.twitch.tv":{"x":700,"b":0}}}', '{"v":2,"sites":{}}']) {
    const env = makeEnv({ gmStore: paired({ subPos: bad }) });
    await subOn(env);
    assert.deepEqual(sprops(env), { bottom: 'max(12%, 56px)' }, bad);
  }
  const keep = JSON.stringify({ v: 1, sites: { 'live|m.twitch.tv': { x: 0.2, b: 0.2, at: 5 }, [SUB_KEY]: { x: 900, b: 9 } } });
  const env = makeEnv({ gmStore: paired({ subPos: keep }) });
  await subOn(env);
  pressSub(env, { to: [300, 300] });
  const sites = JSON.parse(env.gmStore.subPos).sites;
  assert.deepEqual(Object.keys(sites).sort(), ['live|m.twitch.tv', SUB_KEY]);
  assert.deepEqual(storedPos(env), { x: 0.3, b: 0.32 });
});

test('字幕可拖曳 11：拖曳的事件處理丟例外 → 控制器停用（之後一律放行、字幕框回到不收滑鼠）、diag error，字幕照常、直播字幕沒有被關', async () => {
  const env = makeEnv({ gmStore: paired() });
  await subOn(env);
  const host = hostEl(env);
  const real = host.getBoundingClientRect;
  host.getBoundingClientRect = () => { throw new Error('boom'); };
  const down = ptr(env, 'pointerdown', { path: onSub(env) });
  host.getBoundingClientRect = real;
  assert.ok(!down.stopped, '出錯的這一下也沒攔');
  const err = env.by('live-subpos').find((d) => d.action === 'error');
  assert.deepEqual(err, { action: 'error', where: 'pointerdown', message: 'boom' });
  assert.equal(env.by('live-stop').length, 0, '直播字幕沒有被關');
  assert.equal(env.by('live-error').length, 0);
  const grip = shadow(env).children.filter((c) => c.tagName === 'STYLE').map((s) => s.textContent);
  assert.ok(!grip.some((t) => t.includes('pointer-events:auto;cursor:grab')), '字幕框不再收滑鼠');
  await moreSub(env, 2);
  assert.equal(cues(env).length, 2, '字幕照常更新');
  const got = playerSpy(env);
  for (const t of ['pointerdown', 'pointermove', 'pointerup', 'click', 'dblclick']) assert.ok(!ptr(env, t, { path: onSub(env), clientX: 300 }).stopped, t);
  assert.deepEqual(got, ['pointerdown', 'pointermove', 'pointerup', 'click', 'dblclick']);
});

test('字幕可拖曳 12：拖曳中關掉直播字幕 → 當成取消、不寫入、宿主的游標樣式拿掉、放掉指標', async () => {
  const env = makeEnv({ gmStore: paired() });
  await subOn(env);
  const host = hostEl(env);
  ptr(env, 'pointerdown', { clientX: 500, clientY: 400, path: onSub(env) });
  ptr(env, 'pointermove', { clientX: 300, clientY: 300 });
  assert.equal(host.style.props.cursor, 'grabbing');
  key(env);   // 關
  assert.equal(hostEl(env), null);
  assert.equal(host.style.props.cursor, undefined);
  assert.deepEqual(host.captures, [['set', 1], ['release', 1]]);
  assert.equal(env.gmStore.subPos, undefined);
  assert.deepEqual(env.by('live-subpos').filter((d) => d.action === 'cancel'), [{ action: 'cancel', why: 'off' }]);
  assert.ok(!ptr(env, 'pointerup', {}).stopped, '之後的放開不攔');
  assert.ok(!ptr(env, 'click', {}).stopped);
});

test('字幕可拖曳 13（0.15.51 改寫）：播放器縮小（ResizeObserver → place）→ 照比例換算；視窗縮小（resize）→ 字幕被夾在視窗內、subPos 不變；放大回來回到原處', async () => {
  const env = makeEnv({ gmStore: paired({ subPos: us.writeSubPos(undefined, SUB_KEY, { x: 0.9, b: 0.8 }, 1) }) });
  const ro = [];
  env.ctx.ResizeObserver = class { constructor(cb) { this.cb = cb; ro.push(this); } observe() {} disconnect() {} };
  env.ctx.requestAnimationFrame = (fn) => { fn(); return 1; };
  await subOn(env);
  assert.deepEqual([sprops(env).left, sprops(env).bottom], ['900px', '400px'], '可停留範圍是整個視窗（1200×800）：900 不用夾');
  const raw = env.gmStore.subPos;
  hostEl(env).rect = RECT(0, 0, 600, 300);
  ro[ro.length - 1].cb([]);
  assert.deepEqual([sprops(env).left, sprops(env).bottom], ['540px', '236px'], '播放器縮小：照比例（540、240），但框頂會碰到視窗頂 → 夾到離邊 4px');
  hostEl(env).rect = RECT(0, 0, 1000, 500);
  Object.assign(env.win, { innerWidth: 900, innerHeight: 450 });
  for (const l of [...env.win.ls]) if (l.type === 'resize') l.fn({ type: 'resize' });
  assert.deepEqual([sprops(env).left, sprops(env).bottom], ['796px', '400px'], '視窗縮小：右邊 900－100－4');
  assert.equal(env.gmStore.subPos, raw, '夾限不改儲存值');
  Object.assign(env.win, { innerWidth: 1200, innerHeight: 800 });
  for (const l of [...env.win.ls]) if (l.type === 'resize') l.fn({ type: 'resize' });
  assert.deepEqual([sprops(env).left, sprops(env).bottom], ['900px', '400px'], '放大回來：回到使用者放的位置');
});

test('字幕可拖曳 14（0.15.51 改寫）：預設位置 max(12%, 56px)；控制列帶取代底邊下限——拖曳中跟著滑鼠（可以拖到播放器下方），放開時壓在帶子上就移到較近的一邊；沒有儲存值時 .stack 只有預設的 bottom、宿主照舊不收滑鼠', async () => {
  const env = makeEnv({ gmStore: paired() });
  await subOn(env, { host: RECT(0, 0, 640, 360) });   // 播放器（假 DOM 預設 640×360、在 0,0）＝影片
  assert.deepEqual(sprops(env), { bottom: 'max(12%, 56px)' });
  assert.equal(hostEl(env).style.props['pointer-events'], 'none', '宿主照舊不收滑鼠');
  assert.equal(us.LIVE_SAFE_BOTTOM_PX, 56);
  ptr(env, 'pointerdown', { clientX: 320, clientY: 300, path: onSub(env) });
  ptr(env, 'pointermove', { clientX: 320, clientY: 310 });
  assert.equal(sprops(env).bottom, '46px', '起點 56（不是 43.2）；拖曳中不擋');
  ptr(env, 'pointermove', { clientX: 320, clientY: 330 });
  ptr(env, 'pointerup', { clientX: 320, clientY: 330 });
  assert.deepEqual(storedPos(env), { x: 0.5, b: 0.0722 }, '存的是放開的位置（26px）');
  assert.equal(sprops(env).bottom, '56px', '畫面上：壓在控制列帶（0–56）上 → 較近的上方');
});

test('字幕可拖曳 R1：place／render 時量測丟例外 → 字幕照樣顯示在預設位置、之後照常更新、模組沒有被關、diag error（只有階段名）；同一次掛載不再套用儲存的位置也不能拖，重新開啟恢復', async () => {
  const saved = us.writeSubPos(undefined, SUB_KEY, { x: 0.3, b: 0.5 }, 1);
  // render：第一次出字幕時量字幕框就丟例外
  const env = makeEnv({ gmStore: paired({ subPos: saved }) });
  await turnOn(env);
  hostEl(env).rect = RECT(0, 0, 1000, 500);
  stackOf(env).getBoundingClientRect = () => { throw new Error('measure'); };
  reply(last(env, POLL), 200, pollReply('ready', 1, [{ id: 1, src: 'hi', dst: '嗨', lang: 'en', skipped: false, error: null, audioMs: 500 }]));
  await settle(env);
  assert.deepEqual(cues(env).length, 1, '字幕照樣顯示');
  assert.deepEqual(sprops(env), { bottom: 'max(12%, 56px)' }, '退回預設位置');
  assert.deepEqual(env.by('live-subpos').filter((d) => d.action === 'error'), [{ action: 'error', where: 'render' }]);
  assert.equal(env.by('live-stop').length, 0);
  delete stackOf(env).getBoundingClientRect;
  stackOf(env).rect = RECT(400, 380, 200, 60);
  await moreSub(env, 2);
  assert.equal(cues(env).length, 2, '之後照常更新');
  assert.deepEqual(sprops(env), { bottom: 'max(12%, 56px)' }, '同一次掛載不再套用儲存的位置');
  assert.ok(!ptr(env, 'pointerdown', { path: onSub(env) }).stopped, '這次掛載不能拖');
  ptr(env, 'pointerup', {});
  assert.equal(env.gmStore.subPos, saved);
  // 關掉再開：新的掛載恢復
  key(env);
  await subOn(env);
  assert.equal(sprops(env).left, '300px', '重新掛載恢復儲存的位置');
  // place：ResizeObserver 觸發時量測丟例外
  const env2 = makeEnv({ gmStore: paired({ subPos: saved }) });
  const ro = [];
  env2.ctx.ResizeObserver = class { constructor(cb) { this.cb = cb; ro.push(this); } observe() {} disconnect() {} };
  await subOn(env2);
  assert.equal(sprops(env2).left, '300px');
  stackOf(env2).getBoundingClientRect = () => { throw new Error('measure'); };
  ro[ro.length - 1].cb([]);
  assert.deepEqual(env2.by('live-subpos').filter((d) => d.action === 'error'), [{ action: 'error', where: 'place' }]);
  assert.deepEqual(sprops(env2), { bottom: 'max(12%, 56px)' });
  assert.equal(env2.by('live-stop').length, 0);
  assert.equal(env2.by('live-error').length, 0);
});

test('字幕可拖曳：命中檢查——第一次出字幕時看字幕框中心點最上面是不是宿主（ours／other），每次掛載只記一次', async () => {
  const env = makeEnv({ gmStore: paired() });
  const hits = [];
  env.dom.document.elementFromPoint = (x, y) => { hits.push([x, y]); return hostEl(env); };
  await subOn(env);
  await moreSub(env, 2);
  assert.deepEqual(env.by('live-subpos').filter((d) => d.action === 'hit'), [{ action: 'hit', top: 'ours' }]);
  assert.equal(hits.length, 1);
  const other = makeEnv({ gmStore: paired() });
  other.dom.document.elementFromPoint = () => other.tw.video;
  await subOn(other);
  assert.deepEqual(other.by('live-subpos').filter((d) => d.action === 'hit'), [{ action: 'hit', top: 'other' }]);
});

test('字幕可拖曳 15 靜態：直播層 shadow 樣式裡只有 .cue 是 pointer-events:auto；直播段的 live-subpos 診斷在靜態檢查掃得到的範圍內；拖曳控制器不包在 g() 裡', async () => {
  const env = makeEnv({ gmStore: paired() });
  await subOn(env);
  const css = shadow(env).children.filter((c) => c.tagName === 'STYLE').map((s) => s.textContent).join('\n');
  const finalPe = new Map();
  for (const m of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    const pe = /pointer-events:\s*(\w+)/.exec(m[2]);
    if (!pe) continue;
    for (const sel of m[1].split(',')) finalPe.set(sel.trim(), pe[1]);
  }
  assert.deepEqual([...finalPe].filter(([, v]) => v === 'auto').map(([s]) => s), ['.cue']);
  const start = SOURCE.indexOf('// 直播字幕（Twitch');
  const end = SOURCE.indexOf('// 圖片翻譯（游標移到圖上');
  const section = SOURCE.slice(start, end);
  assert.match(section, /diag\('live-subpos', \{ action, \.\.\.d \}\)/);
  assert.ok(!/g\(\s*createSubDrag|createSubDrag\([^)]*\bg\(/.test(section));
  const ctl = SOURCE.slice(SOURCE.indexOf('function createSubDrag('), SOURCE.indexOf('function startPrimeVideo('));
  assert.ok(!/\bdiag\(|\bguard\(|textContent\s*=(?!\s*(?:disabled|''))/.test(ctl.replace(/gripEl\.textContent = ''/g, '')), '控制器自己不記診斷、不用 guard、不寫文字');
});

// ---- Codex 審 diff：拖曳中字幕被狀態藏掉（廣告、關掉）要取消；只是字幕行沒了（過期、ALIGN／ROLL 切換）照常拖、放開就存 ----
const ytSub = (env) => [hostEl(env), env.yt.player, env.dom.body, env.dom.html, env.dom.document, env.win];
const ytVideoPath = (env) => [env.yt.video, env.yt.player, env.dom.body, env.dom.html, env.dom.document, env.win];
const ytKey = 'live|www.youtube.com';
function setRects(env) {
  hostEl(env).rect = RECT(0, 0, 1000, 500);
  stackOf(env).rect = RECT(400, 380, 200, 60);
}

test('字幕可拖曳（Codex 審查 a）：一般影片拖曳中廣告開始（render 不畫字幕行）→ 這次拖曳取消：之後的移動、放開、第一次點影片都交給播放器、不寫入；廣告結束還能再拖', async () => {
  for (const saved of [undefined, us.writeSubPos(undefined, ytKey, { x: 0.3, b: 0.5 }, 1)]) {
    const env = vodEnv();
    if (saved) env.gmStore.subPos = saved;
    await vodOn(env);
    await vodChunk(env);
    await vodPoll(env, pollV(1, [{ ...ytItem, span: spanOf(0, 0) }], { settled: { seq: 1, ms: 0 } }));
    setRects(env);
    await moreSub(env, 2);
    const before = sprops(env);
    assert.equal(cues(env).length > 0, true, '前提：字幕顯示中');
    ptr(env, 'pointerdown', { clientX: 500, clientY: 400, path: ytSub(env) });
    ptr(env, 'pointermove', { clientX: 300, clientY: 250 });
    assert.notDeepEqual(sprops(env), before);
    env.yt.player.classList.add('ad-showing');
    vfeed(env, 1);
    assert.deepEqual(cues(env), [], '前提：廣告中不畫字幕行');
    const got = playerSpy(env);
    assert.ok(!ptr(env, 'pointermove', { clientX: 250, clientY: 200 }).stopped, '拖曳已取消：移動交給播放器');
    assert.ok(!ptr(env, 'pointerup', { clientX: 250, clientY: 200 }).stopped, '放開交給播放器');
    const c = ptr(env, 'click', { path: ytVideoPath(env) });
    assert.ok(!c.stopped && !c.prevented, '廣告開始後第一次點影片照常給播放器');
    assert.deepEqual(got, ['pointermove', 'pointerup', 'click']);
    assert.equal(env.gmStore.subPos, saved, '不寫入');
    assert.deepEqual(env.by('live-subpos').filter((d) => d.action === 'cancel'), [{ action: 'cancel', why: 'ad' }]);
    assert.equal(env.by('live-subpos').filter((d) => d.action === 'moved').length, 0);
    // 廣告結束、回到聽過的地方 → 字幕在拖曳前的位置，還能再拖
    env.yt.player.classList.remove('ad-showing');
    env.yt.video.currentTime = 30.05;
    vfeed(env, 1);
    assert.ok(cues(env).length > 0, '前提：字幕再出現');
    assert.deepEqual(sprops(env), before, '位置是拖曳前的（有存值用存值、沒有用預設）');
    ptr(env, 'pointerdown', { clientX: 500, clientY: 400, path: ytSub(env) });
    ptr(env, 'pointermove', { clientX: 450, clientY: 400 });
    assert.ok(ptr(env, 'pointerup', { clientX: 450, clientY: 400 }).stopped);
    assert.equal(env.by('live-subpos').filter((d) => d.action === 'moved').length, 1, '還能再拖');
  }
});

test('字幕可拖曳（Codex 審查 b）：YouTube 直播拖曳中廣告開始（adWait → off）→ 取消、不寫入、之後的放開與點擊交給播放器', async () => {
  const env = ytEnv();
  await readyOn(env);
  setRects(env);
  await moreSub(env, 1);
  assert.equal(cues(env).length, 1, '前提：字幕顯示中');
  ptr(env, 'pointerdown', { clientX: 500, clientY: 400, path: ytSub(env) });
  ptr(env, 'pointermove', { clientX: 300, clientY: 250 });
  env.yt.player.classList.add('ad-showing');
  feed(env, 1);
  assert.deepEqual(env.by('live-stop').map((d) => d.reason), ['ad'], '前提：廣告停掉會話');
  const got = playerSpy(env);
  assert.ok(!ptr(env, 'pointerup', { clientX: 300, clientY: 250 }).stopped);
  assert.ok(!ptr(env, 'click', { path: ytVideoPath(env) }).stopped);
  assert.deepEqual(got, ['pointerup', 'click']);
  assert.equal(env.gmStore.subPos, undefined);
  assert.deepEqual(env.by('live-subpos').filter((d) => d.action === 'cancel'), [{ action: 'cancel', why: 'off' }]);
});

test('字幕可拖曳（Codex 審查 c）：拖曳中字幕行過期被清空（沒有 .cue 了）→ 照常拖；移動過並放開就存放開時的位置（框的大小用最後量到的）', async () => {
  const env = makeEnv({ gmStore: paired() });
  await subOn(env);
  ptr(env, 'pointerdown', { clientX: 500, clientY: 400, path: onSub(env) });
  ptr(env, 'pointermove', { clientX: 300, clientY: 250 });
  // 15 秒後的取件：舊行過期、沒有新行 → 字幕區塊沒有字幕框
  const real = env.ctx.performance;
  const t0 = real.now();
  env.ctx.performance = { now: () => t0 + 20000 };
  env.clock.runTimers(400);
  reply(last(env, POLL), 200, pollReply('ready', 1, []));
  await settle(env);
  env.ctx.performance = real;
  assert.deepEqual(cues(env), [], '前提：字幕行過期、沒有字幕框');
  assert.ok(!stackOf(env).classList.contains('on'));
  const mv = ptr(env, 'pointermove', { clientX: 200, clientY: 150 });
  assert.ok(mv.stopped, '使用者還按著：照常拖（不交給播放器）');
  const up = ptr(env, 'pointerup', { clientX: 200, clientY: 150 });
  assert.ok(up.stopped);
  assert.ok(ptr(env, 'click', { path: onSub(env) }).stopped, '這次按壓的 click 照樣吞');
  assert.deepEqual(storedPos(env), { x: 0.2, b: 0.62 }, '存放開時的位置：中心 200、底邊 60＋250');
  assert.deepEqual(env.by('live-subpos').filter((d) => d.action === 'moved'), [{ action: 'moved', x: 0.2, b: 0.62 }]);
});

test('字幕可拖曳（Codex 審查 d）：一般影片拖曳中跳轉造成 ROLL／ALIGN 切換、字幕重畫 → 照常拖、不跳回；放開存放開時的位置', async () => {
  const env = vodEnv();
  await vodOn(env);
  await vodHeard(env);
  setRects(env);
  seekTo(env, 100);
  seekTo(env, 30.2);
  assert.equal(env.by('vod-state').pop().to, 'align', '前提：回到聽過的地方照時間顯示');
  assert.ok(cues(env).length > 0);
  ptr(env, 'pointerdown', { clientX: 500, clientY: 400, path: ytSub(env) });
  ptr(env, 'pointermove', { clientX: 300, clientY: 250 });
  const at = [sprops(env).left, sprops(env).bottom];
  seekTo(env, 200);
  assert.equal(env.by('vod-state').pop().to, 'roll', '前提：跳到沒聽過的地方切回跟播');
  seekTo(env, 30.3);
  assert.equal(env.by('vod-state').pop().to, 'align');
  assert.deepEqual([sprops(env).left, sprops(env).bottom], at, '重畫不跳回');
  assert.ok(ptr(env, 'pointermove', { clientX: 320, clientY: 260 }).stopped);
  ptr(env, 'pointerup', { clientX: 320, clientY: 260 });
  assert.deepEqual(us.readSubPos(env.gmStore.subPos, ytKey), { x: 0.32, b: 0.4 });
  assert.equal(env.by('live-subpos').filter((d) => d.action === 'cancel').length, 0);
});

// ===========================================================================
// 語音字幕拖出影片範圍（plans/imt-lite-live-caption-ux.md 包 5）：page 模式（documentElement、fixed、可停留範圍＝視窗）、
// player 模式（全螢幕：播放器盒子裡、可停留範圍＝播放器）、控制列帶、捲動與全螢幕追蹤。視窗＝假環境的 1200×800
// ===========================================================================

// 宿主的矩形照 place 寫進去的樣式（page 模式＝視窗座標；player 模式的測試把播放器放在 0,0，所以也等於視窗座標）
function followHost(env) {
  hostEl(env).getBoundingClientRect = function rect() {
    const n = (k) => parseFloat(this.style.props[k]) || 0;
    return RECT(n('left'), n('top'), n('width'), n('height'));
  };
}
const fireDoc = (env, type) => { for (const l of [...env.dom.document.ls]) if (l.type === type) l.fn({ type, isTrusted: true, target: env.dom.document }); };
// 開字幕：影片與播放器的矩形（視窗座標）先放好、宿主跟著樣式、字幕框 200×60、出一句字幕；捲動與縮放視窗的「下一個畫面」同步執行
async function pageOn(env, { video = RECT(100, 50, 640, 360), player = video, box = RECT(0, 0, 200, 60), fs = false } = {}) {
  env.tw.video.rect = video;
  env.tw.player.rect = player;
  if (fs) env.dom.document.fullscreenElement = env.tw.player;
  env.ctx.requestAnimationFrame = (fn) => { fn(); return 1; };
  await turnOn(env);
  followHost(env);
  stackOf(env).rect = box;
  reply(last(env, POLL), 200, pollReply('ready', 1, [{ id: 1, src: 'hi', dst: '嗨', lang: 'en', skipped: false, error: null, audioMs: 500 }]));
  await settle(env);
}
const at = (env) => [sprops(env).left, sprops(env).bottom];
// 按住字幕框拖 dx、dy 放開，接著的 click（目標是共同祖先）
function dragBy(env, dx, dy) {
  ptr(env, 'pointerdown', { clientX: 420, clientY: 380, path: onSub(env) });
  ptr(env, 'pointermove', { clientX: 420 + dx, clientY: 380 + dy });
  const up = ptr(env, 'pointerup', { clientX: 420 + dx, clientY: 380 + dy });
  const click = ptr(env, 'click', { path: [env.dom.body, env.dom.html] });
  return { up, click };
}

test('包 5-1：不是全螢幕 → 宿主掛 documentElement、fixed、top/left/width/height＝影片可見矩形（視窗座標）、overflow:visible；預設位置的樣式和以前相同；診斷 mode page、frame 只有數字', async () => {
  const env = makeEnv({ gmStore: paired() });
  await pageOn(env);
  const h = hostEl(env);
  assert.equal(h.parentNode, env.dom.html);
  assert.equal(h.style.props.position, 'fixed');
  assert.equal(h.style.props.overflow, 'visible');
  assert.equal(h.style.props.visibility, 'visible');
  assert.deepEqual(hostBox(env), ['50px', '100px', '640px', '360px']);
  assert.deepEqual(sprops(env), { bottom: 'max(12%, 56px)' }, '沒有 left／transform：和 0.15.50 相同');
  const sub = env.by('live-subpos');
  assert.deepEqual(sub.filter((d) => d.action === 'mode'), [{ action: 'mode', to: 'page' }]);
  assert.deepEqual(sub.filter((d) => d.action === 'frame'), [{ action: 'frame', fw: 640, fh: 360, pw: 640, ph: 360 }]);
  for (const d of env.diags().filter((x) => x.event === 'live-subpos')) {
    for (const v of Object.values(d.data)) assert.ok(typeof v === 'number' || v === null || /^[a-z]+$/.test(v), d.raw);
  }
});

test('包 5-2：全螢幕時開字幕 → 宿主在播放器盒子裡（overflow:visible）；fullscreenchange 進出 → 宿主在兩處之間搬、shadow 內容與存的位置不變、ResizeObserver 重綁；閒置時 fullscreenchange 什麼都不做', async () => {
  const env = makeEnv({ gmStore: paired({ subPos: us.writeSubPos(undefined, SUB_KEY, { x: 0.5, b: -0.4 }, 1) }) });
  const ro = [];
  env.ctx.ResizeObserver = class { constructor(cb) { this.cb = cb; this.els = []; this.off = false; ro.push(this); } observe(e) { this.els.push(e); } disconnect() { this.off = true; } };
  fireDoc(env, 'fullscreenchange');
  assert.equal(hostEl(env), null, '閒置：不建字幕層');
  await pageOn(env, { video: RECT(0, 0, 1200, 800), fs: true });
  const h = hostEl(env);
  assert.equal(h.parentNode, env.tw.player, '全螢幕：在播放器裡');
  assert.equal(h.style.props.position, 'absolute');
  assert.equal(h.style.props.overflow, 'visible');
  const sh = h._shadow;
  const raw = env.gmStore.subPos;
  // 退出全螢幕：播放器回到頁面上的大小 → page 模式
  env.dom.document.fullscreenElement = null;
  env.tw.video.rect = RECT(100, 50, 640, 360);
  env.tw.player.rect = RECT(100, 50, 640, 360);
  const before = ro.length;
  fireDoc(env, 'fullscreenchange');
  assert.equal(hostEl(env), h, '同一個宿主（沒有重建）');
  assert.equal(h.parentNode, env.dom.html);
  assert.equal(h.style.props.position, 'fixed');
  assert.equal(h._shadow, sh);
  assert.equal(cues(env).length, 1, 'shadow 內容還在');
  assert.equal(env.gmStore.subPos, raw, '存的位置不變');
  assert.ok(ro.length === before + 1 && ro[before - 1].off && ro[before].els[0] === env.tw.video, 'ResizeObserver 重綁');
  assert.deepEqual(at(env), ['320px', '-144px'], '回到頁面上：影片下方');
  assert.deepEqual(env.by('live-subpos').filter((d) => d.action === 'mode').map((d) => d.to), ['player', 'page']);
  // 再進全螢幕
  env.dom.document.fullscreenElement = env.tw.player;
  fireDoc(env, 'fullscreenchange');
  assert.equal(h.parentNode, env.tw.player);
});

test('包 5-3：拖到影片下方（播放器外、視窗內）放開 → 存 b < 0；重新整理後出現在同一個位置；播放器收不到這次的 click', async () => {
  const env = makeEnv({ gmStore: paired() });
  await pageOn(env);
  const got = playerSpy(env);
  const { click } = dragBy(env, 0, 200);
  assert.ok(click.stopped, '放開後緊接的 click 不給網頁');
  assert.deepEqual(got, []);
  assert.deepEqual(storedPos(env), { x: 0.5, b: -0.4 }, '底邊從 56 往下 200 → -144（影片底下方 144px）');
  assert.deepEqual(at(env), ['320px', '-144px']);
  const again = makeEnv({ gmStore: env.gmStore });
  await pageOn(again);
  assert.deepEqual(at(again), ['320px', '-144px'], '重新整理：同一個位置');
});

test('包 5-4：拖到視窗外放開 → 框夾在視窗內、離邊 4px，存的是夾限後的位置；拖到影片上方（b>1）→ 重新整理後還在影片上方', async () => {
  const env = makeEnv({ gmStore: paired() });
  await pageOn(env);
  dragBy(env, 2000, -2000);
  // 視窗 1200×800、影片在 (100,50)：字幕層座標的範圍 left -100、top -50、right 1100；中心最右 1100－100－4、框頂最高 -50＋4
  assert.deepEqual(at(env), ['996px', '346px']);
  const p = storedPos(env);
  assert.ok(Math.abs(p.x - 996 / 640) < 1e-4 && p.b === 0.9611, JSON.stringify(p));
  const low = makeEnv({ gmStore: paired() });
  await pageOn(low, { video: RECT(100, 400, 640, 360) });
  dragBy(low, 0, -340);
  assert.deepEqual(storedPos(low), { x: 0.5, b: 1.1 }, '底邊 396 > 影片高 360：在影片上方');
  const again = makeEnv({ gmStore: low.gmStore });
  await pageOn(again, { video: RECT(100, 400, 640, 360) });
  assert.deepEqual(at(again), ['320px', '396px']);
});

test('包 5-4b：沒拖過、影片下半捲出視窗 → 預設位置的字幕被夾回視窗內；捲回來 → 回到預設樣式；儲存裡沒有多出紀錄', async () => {
  const env = makeEnv({ gmStore: paired() });
  await pageOn(env, { video: RECT(100, 500, 640, 360) });   // 影片底 860 > 視窗 800
  assert.deepEqual(at(env), ['320px', '64px'], '框底 ≤ 視窗底－4：底邊至少 360－300＋4');
  assert.equal(sprops(env).transform, 'translateX(-50%)');
  env.tw.video.rect = RECT(100, 300, 640, 360);
  env.tw.player.rect = env.tw.video.rect;
  fireDoc(env, 'scroll');
  assert.deepEqual(sprops(env), { bottom: 'max(12%, 56px)' }, '整個放得下：回到預設樣式');
  assert.equal(env.gmStore.subPos, undefined, '臨時夾限不寫入');
});

test('包 5-4d（Codex 審 diff）：沒拖過、影片右半或左半在視窗外（橫向捲動）→ 預設位置的字幕框整個留在視窗內（離邊 4px）；捲回完全在視窗內 → 回到預設樣式；儲存沒有多出紀錄', async () => {
  const env = makeEnv({ gmStore: paired() });
  await pageOn(env, { video: RECT(800, 50, 640, 360) });   // 影片右緣 1440 > 視窗 1200
  assert.deepEqual(at(env), ['296px', '56px'], '中心最右＝視窗右緣（字幕層座標 400）－框寬一半－4');
  assert.ok(800 + 296 + 100 <= 1196, '框右緣在視窗內');
  env.tw.video.rect = RECT(-300, 50, 640, 360);   // 左半在視窗外
  env.tw.player.rect = env.tw.video.rect;
  fireDoc(env, 'scroll');
  assert.deepEqual(at(env), ['404px', '56px'], '中心最左＝視窗左緣（字幕層座標 300）＋框寬一半＋4');
  env.tw.video.rect = RECT(100, 50, 640, 360);
  env.tw.player.rect = env.tw.video.rect;
  fireDoc(env, 'scroll');
  assert.deepEqual(sprops(env), { bottom: 'max(12%, 56px)' }, '完全在視窗內：預設樣式（像素和 0.15.50 相同）');
  assert.equal(env.gmStore.subPos, undefined, '臨時夾限不寫入');
});

test('包 5-4e（Codex 審 diff）：要不要臨時夾限只看預設版面的框（寬＝字幕層 92%、置中），和現在是預設樣式還是像素定位無關——同一個輸入連續重算多次，結果不變（不在兩種定位之間來回切換）', async () => {
  const env = makeEnv({ gmStore: paired() });
  // 影片右緣超出視窗 140px：預設版面的框（92%）放不下，但內容寬 200 的框置中放得下（舊寫法會在兩種定位之間來回切換）
  await pageOn(env, { video: RECT(700, 50, 640, 360) });
  // 和真的一樣：預設樣式下 .stack 寬＝字幕層 92%，像素定位（有 left）時寬＝內容寬
  stackOf(env).getBoundingClientRect = function rect() { return RECT(0, 0, this.style.props.left ? 200 : 640 * 0.92, 60); };
  fireDoc(env, 'scroll');
  const first = sprops(env);
  assert.equal(first.left, '320px', '中心照預設（放得下就不用移），但改成像素定位');
  assert.equal(first.transform, 'translateX(-50%)');
  for (let i = 0; i < 4; i++) {
    fireDoc(env, 'scroll');
    assert.deepEqual(sprops(env), first, `第 ${i + 2} 次重算結果相同`);
  }
  env.tw.video.rect = RECT(100, 50, 640, 360);
  env.tw.player.rect = env.tw.video.rect;
  for (let i = 0; i < 3; i++) {
    fireDoc(env, 'scroll');
    assert.deepEqual(sprops(env), { bottom: 'max(12%, 56px)' }, `完全在視窗內：第 ${i + 1} 次都是預設樣式`);
  }
});

test('包 5-4c：播放器底貼近視窗頂（只露出底部 90px＝1/4，再少就藏）且存的位置壓在控制列帶上 → 字幕留在視窗內，不會被推到視窗外；只露出 20px → 藏起來', async () => {
  const env = makeEnv({ gmStore: paired({ subPos: us.writeSubPos(undefined, SUB_KEY, { x: 0.5, b: 0.0833 }, 1) }) });
  await pageOn(env, { video: RECT(100, -270, 640, 360) });
  const bottom = parseFloat(sprops(env).bottom);
  const top = -270 + 360 - bottom - 60;   // 框頂的視窗座標
  assert.ok(top >= 4 && top + 60 <= 796, `框在視窗內：top ${top}`);
  assert.equal(hostEl(env).style.props.visibility, 'visible');
  env.tw.video.rect = RECT(100, -340, 640, 360);
  env.tw.player.rect = env.tw.video.rect;
  fireDoc(env, 'scroll');
  assert.equal(hostEl(env).style.props.visibility, 'hidden', '露出不到 1/4（LIVE_MIN_VISIBLE_RATIO）');
});

test('包 5-5：存的位置在影片下方 → 進全螢幕變成控制列帶上方（離播放器底 56px）；退出全螢幕回到影片下方', async () => {
  const env = makeEnv({ gmStore: paired({ subPos: us.writeSubPos(undefined, SUB_KEY, { x: 0.5, b: -0.4 }, 1) }) });
  await pageOn(env);
  assert.deepEqual(at(env), ['320px', '-144px']);
  // 全螢幕：播放器 1200×800、影片上下有黑邊（62.5px）
  env.dom.document.fullscreenElement = env.tw.player;
  env.tw.player.rect = RECT(0, 0, 1200, 800);
  env.tw.video.rect = RECT(0, 62.5, 1200, 675);
  fireDoc(env, 'fullscreenchange');
  const hb = hostEl(env).getBoundingClientRect();
  const fromPlayerBottom = parseFloat(sprops(env).bottom) + (800 - hb.bottom);
  assert.ok(Math.abs(fromPlayerBottom - 56) < 1e-6, `底邊離播放器底 56px：${fromPlayerBottom}`);
  env.dom.document.fullscreenElement = null;
  env.tw.player.rect = RECT(100, 50, 640, 360);
  env.tw.video.rect = RECT(100, 50, 640, 360);
  fireDoc(env, 'fullscreenchange');
  assert.deepEqual(at(env), ['320px', '-144px'], '退出全螢幕：回到影片下方');
});

test('包 5-6：放開時壓在控制列帶上 → 放到較近的一邊；在播放器左右兩側 → 不受帶子影響', async () => {
  const env = makeEnv({ gmStore: paired() });
  await pageOn(env);
  dragBy(env, 0, 40);   // 底邊 56 → 16：在帶子（0–56）裡，離上方 40、離下方（-64）80
  assert.deepEqual(at(env), ['320px', '56px']);
  assert.deepEqual(storedPos(env), { x: 0.5, b: 0.0444 }, '存的是放開的位置');
  dragBy(env, 0, 82);   // 起點是畫面上的 56 → -26：離上方 82、離下方 38 → 下方（框頂＝播放器底下 4px）
  assert.deepEqual(at(env), ['320px', '-64px']);
  const side = makeEnv({ gmStore: paired() });
  await pageOn(side, { video: RECT(400, 50, 640, 360) });
  dragBy(side, -470, 40);   // 中心 -150：框在播放器左邊（-250 到 -50），底邊 16
  assert.deepEqual(at(side), ['-150px', '16px']);
});

test('包 5-7：捲動（doc 捕獲階段的 scroll）→ 字幕層跟著影片矩形；影片整個捲出視窗 → visibility:hidden；捲回來恢復', async () => {
  const env = makeEnv({ gmStore: paired() });
  await pageOn(env);
  assert.ok(env.dom.document.ls.some((l) => l.type === 'scroll' && l.capture), '捕獲階段聽 scroll');
  env.tw.video.rect = RECT(100, -100, 640, 360);
  fireDoc(env, 'scroll');
  assert.deepEqual(hostBox(env), ['-100px', '100px', '640px', '360px']);
  assert.equal(hostEl(env).style.props.visibility, 'visible');
  env.tw.video.rect = RECT(100, -400, 640, 360);
  fireDoc(env, 'scroll');
  assert.equal(hostEl(env).style.props.visibility, 'hidden', '整個捲出視窗：藏起來');
  env.tw.video.rect = RECT(100, 50, 640, 360);
  fireDoc(env, 'scroll');
  assert.equal(hostEl(env).style.props.visibility, 'visible');
  assert.deepEqual(hostBox(env), ['50px', '100px', '640px', '360px']);
});

test('包 5-8：影片元素被站方拿掉 → 字幕層藏起來（page 模式的宿主不會跟著被拔掉）；影片接回來後回到相對位置', async () => {
  const env = makeEnv({ gmStore: paired({ subPos: us.writeSubPos(undefined, SUB_KEY, { x: 0.5, b: -0.4 }, 1) }) });
  const ro = [];
  env.ctx.ResizeObserver = class { constructor(cb) { this.cb = cb; ro.push(this); } observe() {} disconnect() {} };
  await pageOn(env);
  // 重新定位的時機（ResizeObserver、捲動、每次 render）碰到影片已經不在頁面上（之後的重綁流程另有測試）
  env.tw.player.removeChild(env.tw.video);
  ro[ro.length - 1].cb([]);
  assert.equal(hostEl(env).parentNode, env.dom.html, '宿主還在頁面上');
  assert.equal(hostEl(env).style.props.visibility, 'hidden', '藏起來：不會留在原地變成浮在頁面上的字幕');
  fireDoc(env, 'scroll');
  assert.equal(hostEl(env).style.props.visibility, 'hidden');
  env.tw.player.appendChild(env.tw.video);
  ro[ro.length - 1].cb([]);
  assert.equal(hostEl(env).style.props.visibility, 'visible');
  assert.deepEqual(at(env), ['320px', '-144px']);
});

test('包 5-9：關掉之後 scroll／resize 的監聽都拿掉、沒有殘留的字幕層；fullscreenchange 是常駐的一個（閒置第一行就返回）', async () => {
  const env = makeEnv({ gmStore: paired() });
  await settle(env);
  const count = () => [env.dom.document.ls.filter((l) => l.type === 'scroll').length, env.win.count('resize'), env.dom.document.ls.filter((l) => l.type === 'fullscreenchange').length];
  const idle = count();
  await pageOn(env);
  const opened = count();
  assert.deepEqual([opened[0] - idle[0], opened[1] - idle[1], opened[2] - idle[2]], [1, 1, 0]);
  key(env);
  assert.equal(hostEl(env), null);
  assert.deepEqual(count(), idle);
  assert.equal(env.dom.html.querySelectorAll(`#${HOST_ID}`).length, 0);
});

// 0.15.54：Twitch 的主內容在 overflow:auto 的捲動容器裡（視窗頂 50 起到視窗底）。往下捲時影片上緣被容器裁掉——那是「影片被捲走」，
// 不是影片變小：錨點（比例換算與夾限的基準）只取到最近的捲動容器為止；藏不藏仍用全部裁切＋視窗
function scrollerEnv(subPos, { box = null, rect = RECT(0, 50, 1200, 750) } = {}) {
  const env = makeEnv({ gmStore: paired(subPos ? { subPos: us.writeSubPos(undefined, SUB_KEY, subPos, 1) } : {}) });
  const scroller = env.dom.document.createElement('div');
  scroller.ov = 'auto';
  scroller.rect = rect;
  env.dom.body.appendChild(scroller);
  let inner = scroller;
  if (box) { inner = env.dom.document.createElement('div'); inner.ov = 'hidden'; inner.rect = box; scroller.appendChild(inner); }
  inner.appendChild(env.tw.player);
  const base = env.ctx.getComputedStyle;
  env.ctx.getComputedStyle = (el) => ({ ...base(el), overflowX: el.ov || 'visible', overflowY: el.ov || 'visible' });
  return { env, scroller, box: box ? inner : null };
}
const scrollTo = (env, video, extra = []) => {
  env.tw.video.rect = video;
  env.tw.player.rect = video;
  for (const [el, r] of extra) el.rect = r;
  fireDoc(env, 'scroll');
};
// 字幕框（200×60）的視窗座標：宿主（字幕層）的矩形＋ .stack 的 bottom
const subBox = (env) => {
  const hb = hostEl(env).getBoundingClientRect();
  const bottom = hb.top + hb.height - parseFloat(sprops(env).bottom);
  return { top: bottom - 60, bottom };
};

test('0.15.54 捲動容器 1：page 模式、存在影片下方（b<0），往下捲到影片上緣被捲動容器裁掉 → 字幕上緣和影片下緣的距離和沒捲時相同（不會縮上去壓在影片上）', async () => {
  const { env } = scrollerEnv({ x: 0.5, b: -0.4 });
  await pageOn(env, { video: RECT(100, 100, 640, 360) });
  const gap0 = subBox(env).top - env.tw.video.rect.bottom;
  assert.equal(gap0, 84, '沒捲：影片底下方 144 − 框高 60');
  scrollTo(env, RECT(100, -200, 640, 360));   // 影片只剩 50–160 這一截在捲動容器裡
  assert.equal(hostEl(env).style.props.visibility, 'visible');
  assert.deepEqual(hostBox(env), ['-200px', '100px', '640px', '360px'], '錨點＝整個影片（捲動容器的裁切不算）');
  const gap = subBox(env).top - env.tw.video.rect.bottom;
  assert.ok(Math.abs(gap - gap0) <= 1, `字幕上緣離影片下緣 ${gap}（沒捲時 ${gap0}）`);
  assert.equal(sprops(env).left, '320px', '水平位置也照整個影片換算');
});

test('0.15.54 捲動容器 2：存在影片內（b>0），影片上緣被捲動容器裁掉 → 字幕仍在影片內同一個相對位置', async () => {
  const { env } = scrollerEnv({ x: 0.5, b: 0.3 });
  await pageOn(env, { video: RECT(100, 100, 640, 360) });
  scrollTo(env, RECT(100, -100, 640, 360));   // 影片 -100–260，容器裡看得到 50–260
  const v = env.tw.video.rect;
  const s = subBox(env);
  assert.ok(s.top >= v.top && s.bottom <= v.bottom, `字幕框 ${s.top}–${s.bottom} 在影片 ${v.top}–${v.bottom} 內`);
  assert.ok(Math.abs((v.bottom - s.bottom) - 0.3 * 360) <= 1, `底邊離影片底 ${v.bottom - s.bottom}（應為 108）`);
});

test('0.15.54 捲動容器 3：影片整個捲出捲動容器（還在視窗裡、被容器上緣以外的地方蓋住）→ 字幕藏起來；捲回來恢復', async () => {
  const { env } = scrollerEnv({ x: 0.5, b: -0.4 });
  await pageOn(env, { video: RECT(100, 100, 640, 360) });
  scrollTo(env, RECT(100, -330, 640, 360));   // 影片底 30：在視窗內，但在捲動容器（50 起）外
  assert.equal(hostEl(env).style.props.visibility, 'hidden', '藏不藏照全部裁切＋視窗');
  scrollTo(env, RECT(100, 100, 640, 360));
  assert.equal(hostEl(env).style.props.visibility, 'visible');
  assert.deepEqual(hostBox(env), ['100px', '100px', '640px', '360px']);
});

test('0.15.54 捲動容器 4：捲動容器裡真正裁切影片的祖先（overflow:hidden 的播放器盒子）照舊算進錨點；捲動後只有它裁的部分算', async () => {
  const { env, box } = scrollerEnv(null, { box: RECT(100, 100, 640, 300) });
  await pageOn(env, { video: RECT(100, 100, 640, 360) });
  assert.deepEqual(hostBox(env), ['100px', '100px', '640px', '300px'], '盒子裁到 300 高');
  // 盒子 -150–150，容器裡看得到 50–150（1/3，超過 LIVE_MIN_VISIBLE_RATIO，不藏）
  scrollTo(env, RECT(100, -150, 640, 360), [[box, RECT(100, -150, 640, 300)]]);
  assert.deepEqual(hostBox(env), ['-150px', '100px', '640px', '300px'], '盒子的裁切算、捲動容器的不算');
  assert.equal(hostEl(env).style.props.visibility, 'visible');
});

// 宿主 clip-path（polygon，px，相對宿主左上角）換回視窗座標的矩形；沒有 clip-path 回 null
const clipOf = (env) => {
  const p = hostEl(env).style.props;
  if (!p['clip-path']) return null;
  const n = (p['clip-path'].match(/-?[\d.]+(?=px)/g) || []).map(Number);
  const xs = [n[0], n[2], n[4], n[6]];
  const ys = [n[1], n[3], n[5], n[7]];
  const t = parseFloat(p.top);
  const l = parseFloat(p.left);
  return { left: l + Math.min(...xs), top: t + Math.min(...ys), right: l + Math.max(...xs), bottom: t + Math.max(...ys) };
};

test('0.15.54 捲動容器 5：page 模式，字幕經過捲動容器上緣以上（Twitch 頂部導覽列那段）→ 宿主裁到「捲動容器可見區∩視窗」，那段不畫；裁切範圍可以在錨點框外（影片下方的字幕不被裁）', async () => {
  const { env } = scrollerEnv({ x: 0.5, b: 0.45 });
  await pageOn(env, { video: RECT(100, 100, 640, 360) });
  assert.deepEqual(clipOf(env), { left: 0, top: 50, right: 1200, bottom: 800 }, '捲動容器（0,50）–（1200,800）∩視窗');
  scrollTo(env, RECT(100, -150, 640, 360));
  // 照存的比例會落在 4–64（跨過容器上緣 50）；可停留範圍＝裁切區（測試 7），所以先被夾到容器上緣下 4px，裁切是最後一道防線
  const s = subBox(env);
  assert.ok(s.top >= 50, `字幕框 ${s.top}–${s.bottom} 不畫在容器上緣 50 以上（導覽列）`);
  assert.deepEqual(clipOf(env), { left: 0, top: 50, right: 1200, bottom: 800 }, '50 以上那段被裁掉（錨點框頂在 -150，裁切照樣對準容器）');
  const below = scrollerEnv({ x: 0.5, b: -0.4 }).env;
  await pageOn(below, { video: RECT(100, 100, 640, 360) });
  const sb = subBox(below);
  const cb = clipOf(below);
  assert.ok(sb.top >= cb.top && sb.bottom <= cb.bottom, `影片下方的字幕 ${sb.top}–${sb.bottom} 在裁切範圍 ${cb.top}–${cb.bottom} 內（不被錨點框裁）`);
});

test('0.15.54 捲動容器 6：沒有捲動容器（YouTube）→ 宿主不設 clip-path；進全螢幕（player 模式）→ 拿掉 clip-path，退出再裁', async () => {
  const yt = makeEnv({ gmStore: paired() });
  await pageOn(yt);
  assert.equal(hostEl(yt).style.props['clip-path'], undefined);
  const { env } = scrollerEnv({ x: 0.5, b: -0.4 });
  await pageOn(env, { video: RECT(100, 100, 640, 360) });
  assert.ok(clipOf(env));
  env.dom.document.fullscreenElement = env.tw.player;
  env.tw.player.rect = RECT(0, 0, 1200, 800);
  env.tw.video.rect = RECT(0, 0, 1200, 800);
  fireDoc(env, 'fullscreenchange');
  assert.equal(hostEl(env).parentNode, env.tw.player);
  assert.equal(hostEl(env).style.props['clip-path'], undefined, 'player 模式不裁');
  env.dom.document.fullscreenElement = null;
  env.tw.player.rect = RECT(100, 100, 640, 360);
  env.tw.video.rect = RECT(100, 100, 640, 360);
  fireDoc(env, 'fullscreenchange');
  assert.deepEqual(clipOf(env), { left: 0, top: 50, right: 1200, bottom: 800 });
});

test('影片露出不到 1/4 就藏 1（Twitch 捲動容器）：字幕存在影片下方，往下捲到影片露出 >1/4 → 顯示；剛好 1/4 → 顯示；<1/4（只剩 5px 也算）→ visibility:hidden；捲回來 → 顯示、位置和存的值都沒變', async () => {
  const { env } = scrollerEnv({ x: 0.5, b: -0.4 });
  await pageOn(env, { video: RECT(100, 100, 640, 360) });
  const raw = env.gmStore.subPos;
  const at0 = at(env);
  scrollTo(env, RECT(100, -150, 640, 360));   // 容器裡看得到 50–210：160/360
  assert.equal(hostEl(env).style.props.visibility, 'visible', '露出 44%');
  scrollTo(env, RECT(100, -220, 640, 360));   // 50–140：90/360＝剛好 1/4
  assert.equal(hostEl(env).style.props.visibility, 'visible', '剛好 1/4 不藏');
  scrollTo(env, RECT(100, -230, 640, 360));   // 50–130：80/360
  assert.equal(hostEl(env).style.props.visibility, 'hidden', '露出 22%：藏起來');
  scrollTo(env, RECT(100, -305, 640, 360));   // 50–55：影片幾乎整個捲到導覽列後面（回報的症狀）
  assert.equal(hostEl(env).style.props.visibility, 'hidden', '只剩 5px：藏起來，不懸在頁面內容上');
  scrollTo(env, RECT(100, 100, 640, 360));
  assert.equal(hostEl(env).style.props.visibility, 'visible', '捲回來：再顯示');
  assert.deepEqual(hostBox(env), ['100px', '100px', '640px', '360px']);
  assert.deepEqual(at(env), at0, '畫的位置和捲之前相同');
  assert.equal(env.gmStore.subPos, raw, '存的位置沒被改寫');
  assert.equal(env.by('live-subpos').filter((d) => d.action === 'moved').length, 0);
});

test('影片露出不到 1/4 就藏 2（YouTube，沒有捲動容器）：照視窗算——上緣捲出、露出 <1/4 → 藏；>1/4 → 顯示；橫向露出 <1/4 也藏；全螢幕（player 模式）不受影響', async () => {
  const env = makeEnv({ gmStore: paired({ subPos: us.writeSubPos(undefined, SUB_KEY, { x: 0.5, b: -0.4 }, 1) }) });
  await pageOn(env);
  const raw = env.gmStore.subPos;
  const at0 = at(env);
  env.tw.video.rect = RECT(100, -260, 640, 360);   // 視窗裡 0–100：100/360
  fireDoc(env, 'scroll');
  assert.equal(hostEl(env).style.props.visibility, 'visible');
  env.tw.video.rect = RECT(100, -280, 640, 360);   // 0–80：80/360
  fireDoc(env, 'scroll');
  assert.equal(hostEl(env).style.props.visibility, 'hidden');
  env.tw.video.rect = RECT(-500, 50, 640, 360);    // 橫向只露出 0–140：140/640
  fireDoc(env, 'scroll');
  assert.equal(hostEl(env).style.props.visibility, 'hidden');
  env.tw.video.rect = RECT(100, 50, 640, 360);
  fireDoc(env, 'scroll');
  assert.equal(hostEl(env).style.props.visibility, 'visible');
  assert.deepEqual(at(env), at0);
  assert.equal(env.gmStore.subPos, raw);
  const fs = makeEnv({ gmStore: paired() });
  await pageOn(fs, { video: RECT(0, -700, 1200, 800), fs: true });   // player 模式：不看露出比例
  assert.equal(hostEl(fs).style.props.visibility, 'visible');
});

// 字幕框（200 寬）左右的視窗座標（像素定位時 .stack 的 left 是中心）
const subX = (env) => { const c = parseFloat(hostEl(env).style.props.left) + parseFloat(sprops(env).left); return { left: c - 100, right: c + 100 }; };

test('0.15.54 捲動容器 7（Codex 審 diff）：捲動容器只到 900（右邊是側欄）——拖到容器外放開 → 畫的、存的位置都夾在裁切區（容器可見區∩視窗）內、看得到；舊的容器外存檔位置套用時也夾回裁切區', async () => {
  const side = RECT(0, 50, 900, 750);
  const { env } = scrollerEnv(null, { rect: side });
  await pageOn(env, { video: RECT(100, 100, 640, 360) });
  dragBy(env, 700, 0);   // 中心 420 → 1120：在側欄上
  const x = subX(env);
  assert.ok(x.left >= 0 && x.right <= 900, `放開後字幕框 ${x.left}–${x.right} 在容器內`);
  const p = storedPos(env);
  assert.ok(100 + p.x * 640 + 100 <= 900, `存的位置（x ${p.x}）換回像素也在容器內`);
  const again = scrollerEnv(null, { rect: side }).env;
  again.gmStore.subPos = env.gmStore.subPos;
  await pageOn(again, { video: RECT(100, 100, 640, 360) });
  assert.ok(subX(again).right <= 900, '重新整理：看得到');
  const old = scrollerEnv({ x: 1.5, b: 0.5 }, { rect: side }).env;   // 舊的存檔：中心在 1060（側欄上）
  await pageOn(old, { video: RECT(100, 100, 640, 360) });
  const o = subX(old);
  assert.ok(o.left >= 0 && o.right <= 900, `舊的容器外位置夾回容器內：${o.left}–${o.right}`);
});

test('包 5-10：舊的 v1 直播位置（x 0.5、b 0.31）→ 畫在和 0.15.50 相同的像素位置（錨點都是影片可見矩形）', async () => {
  const env = makeEnv({ gmStore: paired({ subPos: us.writeSubPos(undefined, SUB_KEY, { x: 0.5, b: 0.31 }, 1) }) });
  env.tw.player.rect = RECT(0, 0, 1000, 500);   // 播放器＝影片（控制列帶在 0–56，不影響這個位置）
  await subOn(env);
  assert.deepEqual(at(env), ['500px', '155px'], '1000×500 的字幕層：中心 500、底邊 155（同 0.15.50）');
});

test('0.15.61 Claude Code 無法使用：會話開始回 fallback:plamo → 就緒後提示「暫時用本機模型」；會話錯誤 CLAUDE_NOT_LOGGED_IN／CLAUDE_NOT_FOUND → 停止並顯示原因', async () => {
  const env = makeEnv({ gmStore: paired() });
  key(env);
  reply(last(env, '/api/settings'), 200, SETTINGS());
  await settle(env);
  reply(last(env, START), 200, { sessionId: SID, state: 'loading', errorCode: null, whisperState: 'loading', device: 'cuda', fallback: 'plamo' });
  await settle(env);
  assert.equal(toastText(env), us.MESSAGES.en.liveLoading, '載入中照舊');
  reply(last(env, POLL), 200, pollReply('ready'));
  await settle(env);
  assert.equal(toastText(env), us.MESSAGES.en.fallbackPlamo, '就緒後提示暫時用本機模型');
  assert.deepEqual(env.by('live-fallback'), [{ engine: 'plamo' }]);
  // 就緒 8 秒後的取件：提示收掉
  const real = env.ctx.performance;
  const t0 = real.now();
  env.ctx.performance = { now: () => t0 + 9000 };
  env.clock.runTimers(400);
  reply(last(env, POLL), 200, pollReply('ready'));
  await settle(env);
  env.ctx.performance = real;
  assert.equal(toastText(env), '', '提示一陣子後收掉');

  for (const [code, k] of [['CLAUDE_NOT_LOGGED_IN', 'claudeNotLoggedIn'], ['CLAUDE_NOT_FOUND', 'claudeMissing']]) {
    const e = makeEnv({ gmStore: paired() });
    await turnOn(e, { state: 'loading' });
    reply(last(e, POLL), 200, pollReply('error', 0, [], code));
    await settle(e);
    assert.deepEqual(last(e, STOP).body, { sessionId: SID }, code);
    assert.equal(toastText(e), us.MESSAGES.en[k], code);
  }
});

// ---- 字幕開始時提示用哪個引擎（plans/yakuru-engine-hint.md）：直播字幕層左上角的新標籤 ----
const engHint = (env) => { const e = find(shadow(env), 'status')[0]; return e && e.classList.contains('on') ? e.textContent : ''; };
const engItem = (id, extra = {}) => ({ id, src: `src${id}`, dst: `譯${id}`, lang: 'ja', skipped: false, error: null, audioMs: 500, ...extra });
async function pollWith(env, cursor, items, state = 'ready') {
  env.clock.runTimers(400);
  reply(last(env, POLL), 200, pollReply(state, cursor, items));
  await settle(env);
}

test('0.15.63 引擎提示（直播）：載入中左上角沒東西（上方正中照舊「載入中」）；ready 之後也還沒有（H2）；第一句有譯文的字幕上畫面才出現「Live captions: Google Translate」、上方正中照舊空；5 秒後收起', async () => {
  const env = makeEnv({ gmStore: paired() });
  await turnOn(env, { state: 'loading' });
  assert.equal(toastText(env), us.MESSAGES.en.liveLoading);
  assert.equal(engHint(env), '');
  reply(last(env, POLL), 200, pollReply('ready'));
  await settle(env);
  assert.equal(engHint(env), '', 'ready 還不算');
  // ready 之後很久才來第一句：中間的取件都沒有句子
  for (let i = 0; i < 5; i++) await pollWith(env, 0, []);
  env.clock.runTimers(5000);
  await settle(env);
  await pollWith(env, 1, [engItem(1, { engine: 'google' })]);
  assert.equal(engHint(env), 'Live captions: Google Translate');
  assert.equal(toastText(env), '');
  assert.deepEqual(cues(env).pop().map((l) => l.text), ['src1', '譯1']);
  assert.deepEqual(env.by('live-engine-hint'), [{ engine: 'google', mode: 'live' }]);
  env.clock.runTimers(5000);
  await settle(env);
  assert.equal(engHint(env), '');
  await pollWith(env, 2, [engItem(2, { engine: 'google' })]);
  assert.equal(engHint(env), '', '同一次開啟只提示一次');
  assert.equal(env.by('live-engine-hint').length, 1);
});

test('0.15.63 引擎提示（直播，H2）：略過的句子（語氣詞、已是目標語言）、失敗的句子、退回原文（沒標引擎）都不觸發；之後第一句真的有譯文的才觸發，用那一句的引擎', async () => {
  const env = makeEnv({ gmStore: paired({ uiLang: 'zh-TW' }) });
  await turnOn(env, { settings: SETTINGS({}, { uiLang: 'zh-TW' }) });
  await pollWith(env, 4, [
    engItem(1, { skipped: true, dst: '', reason: 'noise' }),
    engItem(2, { skipped: true, dst: '', reason: 'target-lang', src: '你好' }),
    engItem(3, { error: 'LIVE_DROPPED', dst: '' }),
    engItem(4, { dst: 'src4' }),
  ]);
  assert.equal(engHint(env), '');
  await pollWith(env, 5, [engItem(5, { engine: 'haiku' })]);
  assert.equal(engHint(env), '直播字幕：Claude（Haiku）');
});

test('0.15.63 引擎提示（一般影片）：mode:vod → 「影片語音字幕：…」（ja：動画の音声字幕：…）', async () => {
  const env = vodEnv();
  env.gmStore.uiLang = 'ja';
  await vodOn(env, { settings: SETTINGS({}, { uiLang: 'ja' }) });
  await vodChunk(env);
  await vodPoll(env, pollV(0));
  await vodChunk(env);
  await vodPoll(env, pollV(1, [{ ...ytItem, span: spanOf(0, 1), engine: 'plamo' }], { settled: { seq: 2, ms: 0 } }));
  assert.equal(engHint(env), '動画の音声字幕：ローカルモデル（PLaMo）');
  assert.deepEqual(env.by('live-engine-hint'), [{ engine: 'plamo', mode: 'vod' }]);
});

test('0.15.63 引擎提示（一般影片，Codex 審 diff）：關掉字幕、拖回已翻過的範圍再開 → 字幕庫的句子照時間畫出來時提示一次，引擎是那一句當時用的；同一次開啟不再提示；再關掉立刻收起', async () => {
  const env = vodEnv();
  await vodOn(env);
  await vodChunk(env);
  await vodPoll(env, pollV(0));
  await vodChunk(env);
  await vodPoll(env, pollV(1, [{ ...ytItem, span: spanOf(0, 1), engine: 'plamo' }], { settled: { seq: 2, ms: 0 } }));
  const first = engHint(env);
  assert.match(first, /PLaMo/);
  env.clock.runTimers(us.ENGINE_HINT_MS);
  await settle(env);
  assert.equal(engHint(env), '');
  key(env);   // 使用者關掉
  await settle(env);
  env.yt.video.currentTime = 30.2;   // 拖回已翻過的範圍
  await vodOn(env, { start: VOD_START({ sessionId: SID2 }) });
  vfeed(env, 1);
  assert.deepEqual(cues(env), [[{ text: 'こんにちは', lang: 'ja' }, { text: '你好', lang: 'zh-Hant-TW' }]], '字幕庫的句子照時間畫出來');
  assert.equal(engHint(env), first, '再開這一次提示一次，引擎是那一句當時用的（PLaMo）');
  assert.deepEqual(env.by('live-engine-hint'), [{ engine: 'plamo', mode: 'vod' }, { engine: 'plamo', mode: 'vod' }]);
  vfeed(env, 3);
  env.clock.runTimers(us.ENGINE_HINT_MS);
  await settle(env);
  vfeed(env, 2);
  assert.equal(engHint(env), '', '到期收起、同一次開啟不再提示');
  assert.equal(env.by('live-engine-hint').length, 2);
  key(env);
  await settle(env);
  env.yt.video.currentTime = 30.2;
  await vodOn(env, { start: VOD_START({ sessionId: SID }) });
  vfeed(env, 1);
  assert.equal(engHint(env), first);
  key(env);
  assert.equal(engHint(env), '', '關掉立刻收起');
});

test('0.15.63 引擎提示（直播）：暫停後恢復播放（自動重開）不再提示；使用者關掉再開 → 再提示一次', async () => {
  const env = makeEnv({ gmStore: paired() });
  await turnOn(env);
  await pollWith(env, 1, [engItem(1, { engine: 'google' })]);
  assert.equal(engHint(env), 'Live captions: Google Translate');
  env.tw.video.fire('pause');
  assert.equal(engHint(env), '', '暫停（停止的一條路）：立刻收起');
  play(env, env.tw.video);
  reply(last(env, '/api/settings'), 200, SETTINGS());
  await settle(env);
  reply(last(env, START), 200, { sessionId: SID2, state: 'ready', errorCode: null });
  await settle(env);
  await pollWith(env, 1, [engItem(1, { engine: 'google' })]);
  assert.equal(engHint(env), '', '自動重開不再提示');
  assert.equal(env.by('live-engine-hint').length, 1);
  key(env);   // 使用者關掉
  await settle(env);
  await turnOn(env);
  await pollWith(env, 1, [engItem(1, { engine: 'sonnet' })]);
  assert.equal(engHint(env), 'Live captions: Claude (Sonnet)');
  assert.equal(env.by('live-engine-hint').length, 2);
});

test('0.15.63 引擎提示（直播）：開始回 fallback:plamo → 只有既有的備援提示，左上角沒有引擎提示（句子帶 engine:plamo 也一樣）；沒有 engine → 不提示', async () => {
  const env = makeEnv({ gmStore: paired() });
  key(env);
  reply(last(env, '/api/settings'), 200, SETTINGS());
  await settle(env);
  reply(last(env, START), 200, { sessionId: SID, state: 'ready', errorCode: null, whisperState: 'ready', device: 'cuda', fallback: 'plamo' });
  await settle(env);
  await pollWith(env, 1, [engItem(1, { engine: 'plamo' })]);
  assert.equal(toastText(env), us.MESSAGES.en.fallbackPlamo);
  assert.equal(engHint(env), '');
  const old = makeEnv({ gmStore: paired() });
  await turnOn(old);
  await pollWith(old, 1, [engItem(1)]);
  assert.deepEqual(cues(old).pop().map((l) => l.text), ['src1', '譯1']);
  assert.equal(engHint(old), '', '舊伺服器（沒有 engine）');
  assert.equal(old.by('live-engine-hint').length, 0);
});

test('0.15.63 引擎提示（直播，H3）：顯示中按停止 → 立刻消失、計時器取消；停止後馬上重開 → 新提示不會被舊計時器提前收掉；致命錯誤（留字幕層顯示原因）也立刻收起', async () => {
  const env = makeEnv({ gmStore: paired() });
  await turnOn(env);
  await pollWith(env, 1, [engItem(1, { engine: 'google' })]);
  assert.equal(engHint(env), 'Live captions: Google Translate');
  const hintTimers = () => [...env.clock.timers.values()].filter((t) => t.ms === us.ENGINE_HINT_MS).length;
  assert.equal(hintTimers(), 1);
  key(env);   // 停止
  assert.equal(engHint(env), '');
  assert.equal(hintTimers(), 0, '計時器取消');
  await turnOn(env);   // 馬上重開
  assert.equal(engHint(env), '');
  await pollWith(env, 1, [engItem(1, { engine: 'haiku' })]);
  assert.equal(engHint(env), 'Live captions: Claude (Haiku)');
  assert.equal(hintTimers(), 1, '只有新提示的計時器');
  env.clock.runTimers(400);
  await settle(env);
  assert.equal(engHint(env), 'Live captions: Claude (Haiku)', '5 秒到之前不收');
  // 致命錯誤：字幕層留著顯示原因（6 秒），引擎提示立刻收起
  reply(last(env, POLL), 200, pollReply('error', 1, [], 'CLAUDE_NOT_LOGGED_IN'));
  await settle(env);
  assert.equal(toastText(env), us.MESSAGES.en.claudeNotLoggedIn);
  assert.equal(engHint(env), '');
  assert.equal(hintTimers(), 0);
});

// ===========================================================================
// 其他網站的影片（plans/yakuru-asr-any-site.md）：通用網站介面、晚啟動（有影片開始播放才註冊選單）
// ===========================================================================
const GEN_URL = 'https://example.com/watch/12?ep=3#t=5';
const GEN_SRC = 'blob:https://example.com/6b1d2f';
const GEN_LIVE_START = { sessionId: SID, state: 'ready', errorCode: null, whisperState: 'ready', device: 'cuda' };
// 一支 <video>（外面包一層 div，像一般網站的播放器盒子）：w×h 是畫面上的大小、(x, y) 是位置；parent 預設 body
function genVideo(dom, { w = 640, h = 360, x = 0, y = 0, duration = Infinity, paused = false, src = GEN_SRC, parent } = {}) {
  const { video, track, vtrack } = newVideo(dom, duration);
  video.rect = { left: x, top: y, right: x + w, bottom: y + h, width: w, height: h };
  Object.assign(video, { paused, currentSrc: src, currentTime: 30, playbackRate: 1, seeking: false, mediaKeys: null });
  const box = dom.document.createElement('div');
  box.className = 'player';
  box.appendChild(video);
  (parent || dom.body).appendChild(box);
  return { video, track, vtrack, box };
}
const genEnv = (opts = {}) => makeEnv({ href: GEN_URL, gmStore: paired(), ...opts });
const genMenu = (env) => env.menu.filter((m) => m.label === us.MESSAGES.en.liveMenuYt || m.label === us.MESSAGES.en.liveTitle);
const docPlaying = (env) => env.dom.document.ls.filter((l) => l.type === 'playing');
// 影片開始播放（playing 不冒泡：document 的捕獲階段收得到）
function startPlaying(env, video) { video.paused = false; play(env, video); }
// 選單開啟 → 回設定；start 給了就回 /start
async function genOn(env, { settings = SETTINGS(), start } = {}) {
  genMenu(env)[0].fn();
  reply(last(env, '/api/settings'), 200, settings);
  await settle(env);
  const st = last(env, START);
  if (st && start) { reply(st, 200, start); await settle(env); }
  return st;
}
// 一般影片的音訊回呼：每個回呼影片時間前進一個回呼的長度
function gfeed(env, video, blocks = 6) {
  const p = env.audio.procs[env.audio.procs.length - 1];
  for (let i = 0; i < blocks; i++) {
    video.currentTime += CB * (video.playbackRate || 1);
    p.onaudioprocess({ inputBuffer: { getChannelData: () => new Float32Array(4096).fill(0.05) } });
  }
}
async function genChunk(env, video) {
  gfeed(env, video, 6);
  const c = last(env, CHUNK);
  assert.ok(c, '有送出一塊');
  reply(c, 202, OK202);
  await settle(env);
  return c;
}
// 30 秒起聽了兩塊，伺服器回一句定稿並回報都有結果了（字幕庫有一句、已定案）
async function genHeard(env, video) {
  await genChunk(env, video);
  await vodPoll(env, pollV(0));
  await genChunk(env, video);
  await vodPoll(env, pollV(1, [{ ...ytItem, span: spanOf(0, 1) }], { settled: { seq: 2, ms: 0 } }));
}

test('其他網站 閒置：沒有影片的頁面——沒有選單項目、面板沒有那一列、Alt+L 不攔、0 請求、0 計時器；document 上只有一個捕獲階段的 playing 監聽（全螢幕、按鍵、離開頁面、拖曳的監聽都還沒掛）', async () => {
  const env = genEnv();
  await settle(env);
  assert.equal(genMenu(env).length, 0, '沒有選單項目');
  assert.deepEqual(docPlaying(env).map((l) => l.capture), [true], '只有一個捕獲階段的 playing 監聽');
  assert.equal(env.by('live-init').length, 0);
  assert.equal(env.clock.timers.size, 0);
  assert.equal(hostEl(env), null);
  const ev = key(env);
  assert.equal(ev.defaultPrevented, false, 'Alt+L 不被攔');
  await settle(env);
  assert.equal(env.requests.length, 0);
  assert.equal(await panelRow(env), null, '面板沒有那一列');
  // 和開始播放之後比：按鍵、離開頁面、拖曳控制器（視窗）與全螢幕（document）的監聽各多一個，playing 少一個
  const after = genEnv();
  await settle(after);
  startPlaying(after, genVideo(after.dom).video);
  await settle(after);
  assert.deepEqual(['keydown', 'pagehide', 'dblclick'].map((t) => after.win.count(t) - env.win.count(t)), [1, 1, 1]);
  assert.deepEqual(['fullscreenchange', 'playing'].map((t) => after.dom.document.count(t) - env.dom.document.count(t)), [1, -1]);
});

test('其他網站 影片開始播放（面積夠大）→ 註冊選單、playing 監聽拿掉、掛上全螢幕與按鍵監聽、Alt+L 開始攔；面板出現那一列；再播放不重複註冊；註冊本身不發請求', async () => {
  const env = genEnv();
  await settle(env);
  const { video } = genVideo(env.dom);
  assert.equal(genMenu(env).length, 0, '影片出現但還沒播放：不註冊');
  const fsBefore = env.dom.document.count('fullscreenchange');
  startPlaying(env, video);
  await settle(env);
  assert.deepEqual(genMenu(env).map((m) => m.label), [us.MESSAGES.en.liveMenuYt]);
  assert.equal(docPlaying(env).length, 0, '晚啟動的監聽拿掉');
  assert.equal(env.dom.document.count('fullscreenchange') - fsBefore, 1);
  assert.deepEqual(env.by('live-init').map((d) => d.site), ['gen']);
  assert.equal(env.requests.length, 0);
  video.paused = true;
  startPlaying(env, video);
  await settle(env);
  assert.equal(genMenu(env).length, 1, '不重複註冊');
  assert.equal(await panelRow(env), us.MESSAGES.en.liveTitle, '直播（duration 無限大）：面板那一列是直播字幕');
  const vod = genEnv({ build: (dom) => genVideo(dom, { duration: 600 }) });
  assert.equal(await panelRow(vod), us.MESSAGES.en.vodTitle, '一般影片：影片語音字幕');
  const k = genEnv({ build: (dom) => genVideo(dom) });
  await settle(k);
  assert.equal(key(k).defaultPrevented, true, '選單註冊之後才攔 Alt+L');
  assert.ok(last(k, '/api/settings'));
});

test('其他網站 直播（duration 無限大）：/start 不帶 mode；字幕層掛在頁面最外層；暫停就關（送 /stop、提示已暫停）、同一支再播放就開新會話', async () => {
  const env = genEnv({ build: (dom) => genVideo(dom) });
  await settle(env);
  const { video, track } = env.gen;
  const st = await genOn(env, { start: GEN_LIVE_START });
  assert.deepEqual(st.body, { targetLang: 'zh-TW' });
  assert.equal(video.captures, 1);
  assert.equal(hostEl(env).parentNode, env.dom.html);
  reply(last(env, POLL), 200, pollReply('ready', 0));
  await settle(env);
  feed(env);
  assert.ok(last(env, CHUNK), '直播照到達送音');
  video.paused = true;
  video.fire('pause');
  await settle(env);
  assert.deepEqual(env.by('live-stop').map((d) => d.reason), ['pause']);
  assert.equal(track.stopped, true);
  assert.equal(toastText(env), us.MESSAGES.en.livePaused);
  startPlaying(env, video);
  await settle(env);
  assert.equal(pending(env, '/api/settings').length, 1, '再播放：自動開新會話（先讀設定）');
  assert.deepEqual(env.by('live-toggle').map((d) => d.trigger), ['menu', 'resume']);
});

test('其他網站 一般影片（duration 有限）：/start 帶 mode:vod；每塊帶段號；暫停不關會話；面板那一列照模式', async () => {
  const env = genEnv({ build: (dom) => genVideo(dom, { duration: 1500 }) });
  await settle(env);
  const { video } = env.gen;
  const st = await vodOn(env);
  assert.deepEqual(st.body, { targetLang: 'zh-TW', mode: 'vod' });
  const c = await genChunk(env, video);
  assert.ok(Number.isInteger(c.body.seg), '帶段號');
  video.paused = true;
  video.fire('pause');
  await settle(env);
  assert.deepEqual(env.by('live-stop'), [], '暫停不關會話');
  assert.equal(await panelRow(env), us.MESSAGES.en.vodTitle);
  // 還讀不到長度（NaN）：照「影片還沒就緒」等，就緒後才判斷
  const nan = genEnv({ build: (dom) => genVideo(dom, { duration: NaN }) });
  await settle(nan);
  genMenu(nan)[0].fn();
  reply(last(nan, '/api/settings'), 200, SETTINGS());
  await settle(nan);
  assert.equal(nan.gen.video.captures, 0, 'NaN：還不擷取');
  assert.equal(last(nan, START), undefined);
  nan.gen.video.duration = 900;
  nan.clock.runTimers(500);
  await settle(nan);
  assert.deepEqual(last(nan, START).body, { targetLang: 'zh-TW', mode: 'vod' }, '就緒後判斷為一般影片');
});

test('其他網站 挑影片：先挑正在播放的（較大的暫停、較小但合格的在播 → 選在播的）；都在播取看得到面積最大的；0×0 與小於門檻的不算；只有暫停的不註冊；shadow root 裡的不算', async () => {
  // 較大的暫停、較小的在播
  const a = genEnv({ build: (dom) => ({ big: genVideo(dom, { w: 1280, h: 720, paused: true }).video, small: genVideo(dom, { w: 320, h: 180, y: 720 }).video }) });
  await settle(a);
  assert.equal(genMenu(a).length, 1);
  await genOn(a, { start: GEN_LIVE_START });
  assert.deepEqual([a.gen.big.captures, a.gen.small.captures], [0, 1], '選在播的');
  // 都在播：看得到的面積最大的（畫面外的大影片輸給畫面內的小影片）
  const b = genEnv({ build: (dom) => ({ big: genVideo(dom, { w: 1280, h: 720 }).video, small: genVideo(dom, { w: 320, h: 180, y: 720 }).video }) });
  await genOn(b, { start: GEN_LIVE_START });
  assert.deepEqual([b.gen.big.captures, b.gen.small.captures], [1, 0]);
  const c = genEnv({ build: (dom) => ({ off: genVideo(dom, { w: 1280, h: 720, y: 3000 }).video, on: genVideo(dom, { w: 320, h: 180 }).video }) });
  await genOn(c, { start: GEN_LIVE_START });
  assert.deepEqual([c.gen.off.captures, c.gen.on.captures], [0, 1], '捲出畫面的大影片看得到的面積是 0');
  // 0×0（Kick 的跨來源小影片）與小於 160×90 的：不算
  const d = genEnv();
  await settle(d);
  for (const [w, h] of [[0, 0], [150, 90], [160, 80]]) startPlaying(d, genVideo(d.dom, { w, h }).video);
  await settle(d);
  assert.equal(genMenu(d).length, 0, '太小的影片播放不註冊');
  assert.equal(docPlaying(d).length, 1, '繼續等');
  startPlaying(d, genVideo(d.dom, { w: 160, h: 90 }).video);
  await settle(d);
  assert.equal(genMenu(d).length, 1, '剛好 160×90 算');
  // 只有暫停的影片：不註冊（playing 事件來了、但影片已經又暫停）
  const e = genEnv({ build: (dom) => genVideo(dom, { paused: true }) });
  await settle(e);
  assert.equal(genMenu(e).length, 0);
  play(e, e.gen.video);
  await settle(e);
  assert.equal(genMenu(e).length, 0, '只有暫停的影片不註冊');
  // shadow root 裡的影片：不算
  const f = genEnv();
  await settle(f);
  const hostDiv = f.dom.document.createElement('div');
  f.dom.body.appendChild(hostDiv);
  const sv = genVideo(f.dom, { parent: hostDiv.attachShadow({ mode: 'open' }) }).video;
  startPlaying(f, sv);
  await settle(f);
  assert.equal(genMenu(f).length, 0, 'shadow root 裡的影片不算');
});

test('其他網站 影片晚出現、頁面載入時已經在播：兩種都註冊選單', async () => {
  const late = genEnv();
  await settle(late);
  const v = genVideo(late.dom).video;
  startPlaying(late, v);
  await settle(late);
  assert.equal(genMenu(late).length, 1, '晚出現的影片開始播放');
  const early = genEnv({ build: (dom) => genVideo(dom) });
  await settle(early);
  assert.equal(genMenu(early).length, 1, '載入時已經在播');
  assert.equal(docPlaying(early).length, 0, '不用再等 playing');
});

test('其他網站 抓不到聲音的原因：有 mediaKeys 或 NotSupportedError → 版權保護；SecurityError → 影片來自別的網域（不走下載成 blob 的路）；AudioContext 一直是 suspended → 請先點一下網頁（關掉這次、送 /stop）', async () => {
  // 版權保護：mediaKeys 不是 null → 不擷取
  const drm = genEnv({ build: (dom) => genVideo(dom) });
  drm.gen.video.mediaKeys = {};
  await genOn(drm);
  assert.equal(drm.gen.video.captures, 0);
  assert.equal(last(drm, START), undefined);
  assert.equal(toastText(drm), us.MESSAGES.en.liveDrm);
  // captureStream 丟 NotSupportedError
  const ns = genEnv({ build: (dom) => genVideo(dom) });
  ns.gen.video.captureStream = () => { const e = new Error('not supported'); e.name = 'NotSupportedError'; throw e; };
  await genOn(ns);
  assert.equal(toastText(ns), us.MESSAGES.en.liveDrm);
  // 跨網域：SecurityError，https 來源、一般影片也不下載
  const xo = genEnv({ build: (dom) => genVideo(dom, { duration: 300, src: 'https://cdn.example.net/v.mp4?sig=zz' }) });
  const fetches = [];
  xo.ctx.fetch = (u) => { fetches.push(u); return new Promise(() => {}); };
  xo.gen.video.captureStream = () => { const e = new Error('cross-origin'); e.name = 'SecurityError'; throw e; };
  await genOn(xo);
  assert.equal(toastText(xo), us.MESSAGES.en.liveCrossOrigin);
  assert.deepEqual(fetches, [], '不下載');
  assert.deepEqual(xo.by('live-cors'), []);
  // 其他錯：照舊「抓不到播放器的聲音」
  const other = genEnv({ build: (dom) => genVideo(dom) });
  other.gen.video.captureStream = () => { throw new TypeError('x'); };
  await genOn(other);
  assert.equal(toastText(other), us.MESSAGES.en.liveNoAudio);
  // AudioContext 一直是 suspended（resume() 不回）
  const sus = genEnv({ build: (dom) => genVideo(dom) });
  const resumes = [];
  sus.win.AudioContext = class extends sus.audio.AC {
    constructor() { super(); this.state = 'suspended'; }
    resume() { resumes.push(1); return new Promise(() => {}); }
  };
  await genOn(sus, { start: GEN_LIVE_START });
  assert.equal(resumes.length, 1);
  assert.ok(sus.requests.some((r) => r.path === START), '先照常開始');
  assert.deepEqual(sus.by('live-stop'), []);
  sus.clock.runTimers(us.LIVE_WAKE_MS);
  await settle(sus);
  assert.equal(toastText(sus), us.MESSAGES.en.liveNeedClick);
  assert.deepEqual(sus.by('live-stop').map((d) => d.reason), ['no-audio']);
  assert.deepEqual(last(sus, STOP).body, { sessionId: SID });
  assert.equal(sus.audio.contexts[0].closed, 1);
  // resume() 之後變成 running：不提示
  const ok = genEnv({ build: (dom) => genVideo(dom) });
  ok.win.AudioContext = class extends ok.audio.AC {
    constructor() { super(); this.state = 'suspended'; }
  };
  await genOn(ok, { start: GEN_LIVE_START });
  ok.clock.runTimers(us.LIVE_WAKE_MS);
  await settle(ok);
  assert.deepEqual(ok.by('live-stop'), []);
  // 只有 iframe 播放器的頁面：沒有選單、沒有提示
  const fr = genEnv({ build: (dom) => { const f = dom.document.createElement('iframe'); f.rect = RECT(0, 0, 1280, 720); dom.body.appendChild(f); return f; } });
  await settle(fr);
  play(fr, fr.gen);
  await settle(fr);
  assert.equal(genMenu(fr).length, 0);
  assert.equal(key(fr).defaultPrevented, false);
  assert.equal(hostEl(fr), null, '沒有提示');
  assert.equal(fr.requests.length, 0);
});

test('Twitch 與 YouTube 也適用：AudioContext 一直是 suspended → 提示先點一下網頁並關掉這次（以前沒有任何反應）', async () => {
  for (const env of [makeEnv({ gmStore: paired() }), ytEnv()]) {
    env.win.AudioContext = class extends env.audio.AC {
      constructor() { super(); this.state = 'suspended'; }
      resume() { return Promise.reject(new Error('not allowed')); }
    };
    await turnOn(env);
    env.clock.runTimers(us.LIVE_WAKE_MS);
    await settle(env);
    assert.equal(toastText(env), us.MESSAGES.en.liveNeedClick);
    assert.deepEqual(env.by('live-stop').map((d) => d.reason), ['no-audio']);
  }
});

test('其他網站 影片身分：路徑、只有查詢字串、只有 # 後面變了 → 會話停止（nav）、再開是新會話；同一個網址原地換來源（loadedmetadata）→ 停止、一般影片不沿用上一支的字幕庫（同樣的時間範圍重新送音）；診斷沒有網址與來源', async () => {
  for (const to of ['https://example.com/watch/13?ep=3#t=5', 'https://example.com/watch/12?ep=4#t=5', 'https://example.com/watch/12?ep=3#t=9']) {
    const env = genEnv({ build: (dom) => genVideo(dom, { duration: 1500 }) });
    const { video } = env.gen;
    await vodOn(env);
    await genChunk(env, video);
    env.loc.href = to;
    gfeed(env, video, 1);
    assert.deepEqual(env.by('live-stop').map((d) => d.reason), ['nav'], to);
    assert.equal(hostEl(env), null, to);
    await vodOn(env, { start: VOD_START({ sessionId: SID2 }) });
    assert.equal(env.requests.filter((r) => r.path === START).length, 2, `${to} 再開是新會話`);
  }
  // 直播也一樣（取件回來時比對）
  const live = genEnv({ build: (dom) => genVideo(dom) });
  await genOn(live, { start: GEN_LIVE_START });
  live.loc.href = 'https://example.com/watch/99';
  reply(last(live, POLL), 200, pollReply('ready', 0));
  await settle(live);
  assert.deepEqual(live.by('live-stop').map((d) => d.reason), ['nav']);
  // 對照：同一支關掉再開 → 沿用字幕庫，聽過的範圍不重新送
  const same = genEnv({ build: (dom) => genVideo(dom, { duration: 1500 }) });
  await vodOn(same);
  await genHeard(same, same.gen.video);
  key(same);
  same.gen.video.currentTime = 30.2;
  await vodOn(same, { start: VOD_START({ sessionId: SID2 }) });
  gfeed(same, same.gen.video, 6);
  assert.equal(pending(same, CHUNK).length, 0, '同一支：不重新送');
  // 原地換來源：loadedmetadata → 停止；再開後同樣的時間範圍重新送
  const env = genEnv({ build: (dom) => genVideo(dom, { duration: 1500 }) });
  const { video } = env.gen;
  await vodOn(env);
  await genHeard(env, video);
  video.currentSrc = 'blob:https://example.com/77aa01';
  video.duration = 1400;
  video.fire('loadedmetadata');
  assert.deepEqual(env.by('live-stop').map((d) => d.reason), ['nav'], '換來源就停');
  video.currentTime = 30.2;
  await vodOn(env, { start: VOD_START({ sessionId: SID2 }) });
  gfeed(env, video, 6);
  assert.ok(last(env, CHUNK), '換了來源：字幕庫不沿用，同樣的時間範圍重新送');
  assert.deepEqual(cues(env), []);
  // emptied 時來源已經換了也停
  const em = genEnv({ build: (dom) => genVideo(dom, { duration: 1500 }) });
  await vodOn(em);
  em.gen.video.currentSrc = 'blob:https://example.com/88bb02';
  em.gen.video.fire('emptied');
  assert.deepEqual(em.by('live-stop').map((d) => d.reason), ['nav']);
  // 診斷：沒有查詢字串、#、路徑、來源
  for (const e of [env, same, live]) {
    for (const d of e.diags()) for (const bad of ['ep=', 'example.com', '/watch', '#t', '6b1d2f', '77aa01', 'blob:']) assert.ok(!d.raw.includes(bad), `${d.event} ${d.raw}`);
  }
  const probe = env.by('live-probe')[0];
  assert.match(probe.idh, /^[0-9a-f]{8}$/, '身分只記短雜湊');
  assert.equal(probe.proto, 'blob');
});

test('其他網站 字幕層掛點：全螢幕元素包著影片 → 掛進全螢幕元素；全螢幕的是影片本身 → 照 page 掛（已知限制）；離開全螢幕回到頁面最外層', async () => {
  const env = genEnv({ build: (dom) => genVideo(dom) });
  await genOn(env, { start: GEN_LIVE_START });
  const { box, video } = env.gen;
  assert.equal(hostEl(env).parentNode, env.dom.html);
  env.dom.document.fullscreenElement = box;
  env.dom.document.fire('fullscreenchange');
  assert.equal(hostEl(env).parentNode, box, '全螢幕元素包著影片：掛進去');
  env.dom.document.fullscreenElement = video;
  env.dom.document.fire('fullscreenchange');
  assert.equal(hostEl(env).parentNode, env.dom.html, '全螢幕的是影片本身：照 page 掛');
  const outside = env.dom.document.createElement('div');
  env.dom.body.appendChild(outside);
  env.dom.document.fullscreenElement = outside;
  env.dom.document.fire('fullscreenchange');
  assert.equal(hostEl(env).parentNode, env.dom.html, '全螢幕元素不包影片：照 page 掛');
  env.dom.document.fullscreenElement = null;
  env.dom.document.fire('fullscreenchange');
  assert.equal(hostEl(env).parentNode, env.dom.html);
});

test('其他網站 不啟動：Prime Video、設定頁、框架裡——沒有 live-init、連 playing 監聽也沒有', async () => {
  const cases = [
    genEnv({ href: 'https://www.primevideo.com/detail/0ABC', build: (dom) => genVideo(dom) }),
    genEnv({ href: `${ORIGIN}/settings`, build: (dom) => genVideo(dom) }),
    genEnv({ frame: true, build: (dom) => genVideo(dom) }),
  ];
  for (const env of cases) {
    await settle(env);
    startPlaying(env, env.gen.video);
    await settle(env);
    assert.equal(env.by('live-init').length, 0, env.loc.href);
    assert.equal(genMenu(env).length, 0, env.loc.href);
    assert.equal(env.dom.document.ls.filter((l) => l.type === 'playing' && l.capture).length, 0, env.loc.href);
  }
});

test('其他網站 提示文字：新鍵三語都有（liveDrm、liveCrossOrigin、liveNeedClick）', () => {
  for (const lang of LANGS) for (const k of ['liveDrm', 'liveCrossOrigin', 'liveNeedClick']) {
    assert.ok(typeof us.MESSAGES[lang][k] === 'string' && us.MESSAGES[lang][k].trim(), `${lang} ${k}`);
  }
  assert.equal(typeof us.LIVE_WAKE_MS, 'number');
});

// ---- Codex 整份審查（2 條 medium）----
// 藏起來的影片：checkVisibility() 不帶選項時算看得到（和真的瀏覽器一樣），帶 checkVisibilityCSS／checkOpacity 才算看不到
// 媒體事件不冒泡：document 的捕獲階段先收到、再到元素本身（和真的瀏覽器一樣）
function mediaEv(env, v, type) {
  for (const l of [...env.dom.document.ls]) if (l.type === type && l.capture) l.fn({ type, isTrusted: true, target: v });
  v.fire(type);
}
function hideVideo(v) { v.checkVisibility = (o) => !(o && (o.checkVisibilityCSS || o.checkOpacity)); return v; }

test('Codex 審查①：visibility:hidden／opacity:0 的影片不算——藏起來、在播、框比較大的輸給看得到、在播、比較小但合格的；只有藏起來的在播時不註冊選單', async () => {
  const a = genEnv({ build: (dom) => ({ hid: hideVideo(genVideo(dom, { w: 1280, h: 720 }).video), seen: genVideo(dom, { w: 320, h: 180, y: 720 }).video }) });
  await settle(a);
  await genOn(a, { start: GEN_LIVE_START });
  assert.deepEqual([a.gen.hid.captures, a.gen.seen.captures], [0, 1], '選看得到的那支');
  const b = genEnv({ build: (dom) => hideVideo(genVideo(dom, { w: 1280, h: 720 }).video) });
  await settle(b);
  play(b, b.gen);
  await settle(b);
  assert.equal(genMenu(b).length, 0, '只有藏起來的影片在播：不註冊');
});

test('Codex 審查②（一般影片）：同一個網址、同一個來源，影片發 emptied → loadedmetadata（長度也變了）＝換了內容 → 會話停止；再開後同樣的時間範圍重新送音、不顯示上一支的譯文', async () => {
  const env = genEnv({ build: (dom) => genVideo(dom, { duration: 1500 }) });
  const { video } = env.gen;
  await vodOn(env);
  await genHeard(env, video);
  video.readyState = 0;
  mediaEv(env, video, 'emptied');
  video.duration = 1320;
  video.readyState = 4;
  mediaEv(env, video, 'loadedmetadata');
  assert.deepEqual(env.by('live-stop').map((d) => d.reason), ['nav'], '換了內容就停');
  video.currentTime = 30.2;
  await vodOn(env, { start: VOD_START({ sessionId: SID2 }) });
  gfeed(env, video, 6);
  assert.ok(last(env, CHUNK), '同樣的時間範圍重新送');
  assert.deepEqual(cues(env), [], '不顯示上一支的譯文');
});

test('Codex 審查②（一般影片，延伸）：開著時影片元素被換成同來源的新元素 → 當成換片停止；關著時同一個元素載入了新內容（同來源）→ 再開不沿用字幕庫', async () => {
  const env = genEnv({ build: (dom) => genVideo(dom, { duration: 1500 }) });
  await vodOn(env);
  await genHeard(env, env.gen.video);
  env.gen.box.remove();
  const nv = genVideo(env.dom, { duration: 1500 }).video;
  if (!last(env, POLL)) { env.clock.runTimers(400); await settle(env); }
  reply(last(env, POLL), 200, pollV(1));
  await settle(env);
  assert.deepEqual(env.by('live-stop').map((d) => d.reason), ['nav'], '元素換掉：停（不沿用）');
  nv.currentTime = 30.2;
  await vodOn(env, { start: VOD_START({ sessionId: SID2 }) });
  gfeed(env, nv, 6);
  assert.ok(last(env, CHUNK), '新元素：同樣的時間範圍重新送');
  const off = genEnv({ build: (dom) => genVideo(dom, { duration: 1500 }) });
  const v = off.gen.video;
  await vodOn(off);
  await genHeard(off, v);
  key(off);   // 關
  mediaEv(off, v, 'emptied');
  mediaEv(off, v, 'loadedmetadata');
  v.currentTime = 30.2;
  await vodOn(off, { start: VOD_START({ sessionId: SID2 }) });
  gfeed(off, v, 6);
  assert.ok(last(off, CHUNK), '關著時換了內容：再開重新送');
  assert.deepEqual(cues(off), []);
});

test('Codex 審查②（直播）：來源換成另一個 blob 並發 emptied → loadedmetadata → playing（播放器重新接上媒體源）→ 不以 nav 結束，重綁後繼續送音；網址變了照舊停止', async () => {
  const env = genEnv({ build: (dom) => genVideo(dom) });
  const { video } = env.gen;
  await genOn(env, { start: GEN_LIVE_START });
  reply(last(env, POLL), 200, pollReply('ready', 0));
  await settle(env);
  video.currentSrc = 'blob:https://example.com/9c9c9c';
  video.readyState = 0;
  mediaEv(env, video, 'emptied');
  video.readyState = 4;
  mediaEv(env, video, 'loadedmetadata');
  startPlaying(env, video);
  await settle(env);
  const s = last(env, '/api/settings');
  assert.ok(s, '重綁：讀設定開新會話');
  reply(s, 200, SETTINGS());
  await settle(env);
  reply(last(env, START), 200, { ...GEN_LIVE_START, sessionId: SID2 });
  await settle(env);
  assert.ok(!env.by('live-stop').some((d) => d.reason === 'nav'), '不是換台');
  assert.equal(video.captures, 2, '重新擷取');
  reply(last(env, POLL), 200, pollReply('ready', 0));
  await settle(env);
  feed(env);
  assert.equal(last(env, CHUNK).body.sessionId, SID2, '繼續送音');
  env.loc.href = 'https://example.com/live/other';
  reply(last(env, CHUNK), 202, OK202);
  await settle(env);
  assert.equal(env.by('live-stop').pop().reason, 'nav', '網址變了照舊停止');
});

// ---- Codex 驗收：同一個 MediaSource 裡換內容（不發 emptied／loadedmetadata），只看得到影片長度改變 ----
test('Codex 驗收（一般影片）：同網址、同元素、同來源、不發 emptied／loadedmetadata，只有長度 600 → 1500（durationchange）→ 會話停止；再開後同樣的時間範圍重新送、不顯示上一支的譯文', async () => {
  const env = genEnv({ build: (dom) => genVideo(dom, { duration: 600 }) });
  const { video } = env.gen;
  await vodOn(env);
  await genHeard(env, video);
  video.duration = 1500;
  mediaEv(env, video, 'durationchange');
  assert.deepEqual(env.by('live-stop').map((d) => d.reason), ['nav'], '長度變了一塊以上：換片');
  video.currentTime = 30.2;
  await vodOn(env, { start: VOD_START({ sessionId: SID2 }) });
  gfeed(env, video, 6);
  assert.ok(last(env, CHUNK), '同樣的時間範圍重新送');
  assert.deepEqual(cues(env), [], '不顯示上一支的譯文');
});

test('Codex 驗收（一般影片）：長度只差 0.02 秒 → 不停、字幕庫照用；長度變成無限大或 NaN → 換片；關著時長度變了 → 再開不沿用', async () => {
  const env = genEnv({ build: (dom) => genVideo(dom, { duration: 600 }) });
  const { video } = env.gen;
  await vodOn(env);
  await genHeard(env, video);
  video.duration = 600.02;
  mediaEv(env, video, 'durationchange');
  assert.deepEqual(env.by('live-stop'), [], '差不到一塊：不理');
  key(env);   // 關
  video.currentTime = 30.2;
  await vodOn(env, { start: VOD_START({ sessionId: SID2 }) });
  gfeed(env, video, 6);
  assert.equal(pending(env, CHUNK).length, 0, '小修正不算換內容：再開照用字幕庫');
  for (const d of [Infinity, NaN]) {
    const e = genEnv({ build: (dom) => genVideo(dom, { duration: 600 }) });
    await vodOn(e);
    e.gen.video.duration = d;
    mediaEv(e, e.gen.video, 'durationchange');
    assert.deepEqual(e.by('live-stop').map((x) => x.reason), ['nav'], String(d));
  }
  const off = genEnv({ build: (dom) => genVideo(dom, { duration: 600 }) });
  const v = off.gen.video;
  await vodOn(off);
  await genHeard(off, v);
  key(off);   // 關
  v.duration = 1500;
  mediaEv(off, v, 'durationchange');
  v.currentTime = 30.2;
  await vodOn(off, { start: VOD_START({ sessionId: SID2 }) });
  gfeed(off, v, 6);
  assert.ok(last(off, CHUNK), '關著時長度變了：再開重新送');
  assert.deepEqual(cues(off), []);
});
