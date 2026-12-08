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
const HOST_ID = 'imt-lite-live';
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

test('liveBlockOf／liveSettingsView／liveCacheView：沒有 live 區塊＝不知道（預設值）；逐欄驗證；快照帶 live 區塊、不含通行碼與 pythonPath', () => {
  assert.equal(us.liveBlockOf({ general: {} }), null);
  assert.deepEqual(us.liveBlockOf({ live: { enabled: false, displayLines: 2, bilingual: false, shortcut: 'off', pythonPath: 'C:/x', whisperModel: 'small' } }),
    { enabled: false, displayLines: 2, bilingual: false, shortcut: 'off' });
  assert.deepEqual(us.liveBlockOf({ live: { enabled: 'x', displayLines: 5, bilingual: 1, shortcut: 'Alt+X' } }), { enabled: true, displayLines: 3, bilingual: true, shortcut: 'Alt+L' });
  assert.equal(us.liveBlockOf({ live: { displayLines: 0 } }).displayLines, 3);
  const v = us.liveSettingsView({ general: { targetLang: 'ja', disabledSites: ['a.com'] }, live: { displayLines: 4 } });
  assert.deepEqual(v, { known: true, targetLang: 'ja', uiLang: '', disabledSites: ['a.com'], enabled: true, displayLines: 4, bilingual: true, shortcut: 'Alt+L' });
  assert.equal(us.liveSettingsView({}).known, false);
  const s = { token: SECRET, general: { targetLang: 'en' }, live: { enabled: true, displayLines: 1, bilingual: false, shortcut: 'Alt+Shift+L', pythonPath: 'C:/py' } };
  const cache = us.settingsCacheFrom(s);
  assert.deepEqual(cache.live, { enabled: true, displayLines: 1, bilingual: false, shortcut: 'Alt+Shift+L' });
  assert.ok(!JSON.stringify(cache).includes(SECRET) && !JSON.stringify(cache).includes('C:/py'));
  assert.deepEqual(us.liveCacheView(JSON.stringify(cache)), us.liveSettingsView(s));
  assert.equal(us.settingsCacheFrom({ general: {} }).live, null);
  for (const bad of [undefined, '', 'x', '{"schema":2,"live":{}}']) assert.equal(us.liveCacheView(bad).known, false, String(bad));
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
  const keys = ['liveTitle', 'liveLoading', 'livePython', 'liveRetry', 'liveFailed', 'liveReplaced', 'liveOff', 'liveNotLive', 'liveNoAudio', 'livePaused'];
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

function simpleMatch(el, sel) {
  return String(sel).split(',').some((raw) => {
    const s = raw.trim();
    let m = /^\[([\w-]+)="([^"]*)"\]$/.exec(s);
    if (m) return el.getAttribute(m[1]) === m[2];
    m = /^\.([\w-]+)$/.exec(s);
    if (m) return el.classList.contains(m[1]);
    return /^[a-z]+$/i.test(s) && el.tagName === s.toUpperCase();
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

function makeEnv({ href = 'https://www.twitch.tv/somechan', gmStore = {}, page = {} } = {}) {
  const dom = makeDom();
  const clock = makeClock();
  const audio = makeAudio();
  const logs = [];
  const requests = [];
  const menu = [];
  const u = new URL(href);
  const loc = { href, origin: u.origin, protocol: u.protocol, hostname: u.hostname, pathname: u.pathname, search: u.search };
  const win = makeTarget({ innerHeight: 800, innerWidth: 1200, AudioContext: audio.AC });
  win.top = win;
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
  const gm = {
    GM_getValue: (k, d) => (k in gmStore ? gmStore[k] : d),
    GM_setValue: (k, v) => { gmStore[k] = v; },
    GM_registerMenuCommand: (label, fn) => { menu.push({ label, fn }); },
    GM_xmlhttpRequest: (opts) => {
      const rec = { opts, method: opts.method, path: new URL(opts.url).pathname, aborted: false, replied: false, body: opts.data ? JSON.parse(opts.data) : undefined };
      requests.push(rec);
      return { abort: () => { rec.aborted = true; if (opts.onabort) opts.onabort({}); } };
    },
  };
  vm.createContext(ctx);
  const run = vm.runInContext(`(function (${GM_PARAMS.join(', ')}) {\n${SOURCE}\n})`, ctx, { filename: 'translate.user.js' });
  run(gm.GM_xmlhttpRequest, gm.GM_getValue, gm.GM_setValue, gm.GM_registerMenuCommand, undefined, win, undefined);
  const diags = () => logs.filter((a) => a[0] === '[imt-lite:diag]').map((a) => ({ event: a[2], data: JSON.parse(a[3]), raw: a[3] }));
  const by = (e) => diags().filter((d) => d.event === e).map((d) => d.data);
  return { ctx, win, dom, clock, audio, logs, diags, by, requests, menu, gmStore, loc, tw };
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
  assert.ok(env.menu.some((m) => m.label === us.MESSAGES.en.liveTitle), 'Twitch 上有選單項目');
  const other = makeEnv({ href: 'https://example.com/a', gmStore: paired() });
  await settle(other);
  assert.equal(other.by('live-init').length, 0);
  assert.ok(!other.menu.some((m) => m.label === us.MESSAGES.en.liveTitle), '其他網站沒有直播字幕選單');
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
  assert.equal(hostEl(env).parentNode, env.tw.player, '掛在播放器裡（全螢幕也看得到）');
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

test('只顯示譯文（bilingual:false）、顯示行數（displayLines）照設定', async () => {
  const env = makeEnv({ gmStore: paired() });
  await turnOn(env, { settings: SETTINGS({ bilingual: false, displayLines: 2 }) });
  const items = [1, 2, 3].map((n) => ({ id: n, src: `s${n}`, dst: `d${n}`, lang: 'en', skipped: false, error: null }));
  reply(last(env, POLL), 200, pollReply('ready', 3, items));
  await settle(env);
  assert.deepEqual(cues(env), [[{ text: 'd2', lang: 'zh-Hant-TW' }], [{ text: 'd3', lang: 'zh-Hant-TW' }]]);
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
  menu.menu.find((m) => m.label === us.MESSAGES.en.liveTitle).fn();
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

test('不是直播（沒有直播標記或長度有限）、設定關閉、沒配對：不建音訊、不送 /start；VOD 網址連快捷鍵都不讀設定', async () => {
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
  const vod = makeEnv({ href: 'https://www.twitch.tv/videos/12345', gmStore: paired() });
  key(vod);
  assert.equal(vod.requests.length, 0);
  const unpaired = makeEnv({});
  key(unpaired);
  assert.equal(unpaired.requests.length, 0);
});

test('懸浮球小面板：只在 Twitch 直播頁多一列「直播字幕」開關；點了（isTrusted）才開啟', async () => {
  const env = makeEnv({ gmStore: paired() });
  await settle(env);
  const ball = env.dom.document.getElementById('imt-lite-ball');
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
  const ob = other.dom.document.getElementById('imt-lite-ball');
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
    assert.match(l, /diag\('live-[a-z-]+'/, l);
    const stripped = l.replace(/diag\('live-[a-z-]+'/, '');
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
  assert.match(sb, /live = startLive\(diag\);/);
  assert.match(sb, /startWebpage\(diag, host, live\)/);
  assert.match(SOURCE, /live: liveBlockOf\(settings\),/);
});
