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
  assert.deepEqual(us.imageBlockOf({ image: { enabled: false, minSize: 200, thinking: true, token: SECRET } }), { enabled: false, minSize: 200 });
  assert.deepEqual(us.imageBlockOf({ image: { enabled: 'no', minSize: 31 } }), { enabled: true, minSize: 100 });
  assert.deepEqual(us.imageBlockOf({ image: { minSize: 1001 } }).minSize, 100);
  const unknown = us.imageSettingsView({ general: { targetLang: 'ja' } });
  assert.deepEqual(unknown, { known: false, targetLang: 'ja', uiLang: '', disabledSites: [], enabled: true, minSize: 100, timeoutMs: 150000 });
  const v = us.imageSettingsView({ general: { targetLang: 'en', disabledSites: ['a.com'] }, timeouts: { image: 10 }, image: { enabled: false, minSize: 32 } });
  assert.deepEqual(v, { known: true, targetLang: 'en', uiLang: '', disabledSites: ['a.com'], enabled: false, minSize: 32, timeoutMs: 40000 });
  // 快照：settingsCacheFrom 帶 image 區塊（不含 thinking、不含通行碼），讀回同一份（快照沒有 timeouts → 預設）
  const s = { token: SECRET, general: { targetLang: 'ko' }, image: { enabled: false, minSize: 300, thinking: true } };
  const cache = us.settingsCacheFrom(s);
  assert.deepEqual(cache.image, { enabled: false, minSize: 300 });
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
  const ctl = { layout: null, decode: () => Promise.resolve(), probes: [], ctx2d: undefined, drawThrows: false };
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
    }
    // 假的 2D context：記下 clearRect／drawImage（drawImage 連同當下的 canvas 寬高）
    getContext(kind) {
      if (this.tagName !== 'CANVAS' || kind !== '2d' || ctl.ctx2d === null) return null;
      const c = this;
      if (!this.ctx) {
        this.ctx = {
          clearRect: (...a) => { c.ops.push(['clear', ...a]); },
          drawImage: (b, ...a) => { if (ctl.drawThrows) throw new Error('context lost'); c.drawn = b; c.ops.push(['draw', c.width, c.height, ...a]); },
        };
      }
      return this.ctx;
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
    checkVisibility() { return true; }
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
    querySelectorAll: () => [],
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
function makeEnv({ href = 'https://example.com/gallery', gmStore = {}, iframe = false, bitmap = false, dpr } = {}) {
  const dom = makeDom();
  const clock = makeClock();
  const logs = [];
  const requests = [];
  const reads = {};
  const u = new URL(href);
  const loc = { href, origin: u.origin, protocol: u.protocol, hostname: u.hostname, pathname: u.pathname, search: u.search };
  const env = { rafq: [], at: () => [], bitmaps: [], bitmapArgs: [], mos: [] };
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
    performance, URL: FakeURL, Blob: FakeBlob, atob, Response, TextDecoder, TextEncoder, Promise, Math, JSON,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    requestAnimationFrame: (fn) => { env.rafq.push(fn); return env.rafq.length; },
    cancelAnimationFrame: () => {},
    MutationObserver: MO,
    IntersectionObserver: IO,
    ResizeObserver: class { observe() {} disconnect() {} },
    Element: dom.El,
    getComputedStyle: (el) => ({
      display: 'block', visibility: 'visible', contentVisibility: 'visible', fontSize: '16px', lineHeight: '24px',
      overflowX: 'visible', overflowY: 'visible', opacity: '1', objectFit: 'fill', objectPosition: '50% 50%', backgroundImage: 'none', backgroundSize: 'auto', backgroundPosition: '0% 0%',
      backgroundColor: 'rgba(0, 0, 0, 0)', ...(el.css || {}),
    }),
    location: loc,
    navigator: { language: 'en-US' },
    document: dom.document,
    window: win,
    queueMicrotask,
  };
  if (bitmap) ctx.createImageBitmap = (b) => { env.bitmapArgs.push(b); return env.makeBitmap(b); };
  const gm = {
    GM_getValue: (k, d) => { reads[k] = (reads[k] || 0) + 1; return k in gmStore ? gmStore[k] : d; },
    GM_setValue: (k, v) => { gmStore[k] = v; },
    GM_registerMenuCommand: () => {},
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
  assert.deepEqual(JSON.parse(env.gmStore.settingsCache).image, { enabled: true, minSize: 100 });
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
  assert.equal(rec.opts.headers['X-Imt-Script'], '0.15.62');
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
  assert.equal(settingsReq.opts.headers['X-Imt-Script'], '0.15.62');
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
