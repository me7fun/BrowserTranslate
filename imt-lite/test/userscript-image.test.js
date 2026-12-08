'use strict';
// 圖片翻譯（第七階段第 2 批）的腳本測試：純邏輯＋在 vm 裡給假的 DOM／GM／計時器／rAF／elementsFromPoint，
// 從 bootLoader() 進入（和真的一樣，所有模組都會啟動）。驗閒置零請求、找圖（含 X 的透明 <img>＋背景兄弟）、
// 按鈕事件不外漏、交件／取件、譯文框位置與 textContent、還原零殘留、不記結果、跟隨與清掉、換頁作廢、錯誤提示、播放器與全螢幕。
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
const HOST_ID = 'imt-lite-image';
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

test('validateImageResult：形狀正確才收（任何一塊不對整份不收）；空 blocks 合法；多出的欄位丟掉', () => {
  const ok = { width: 800, height: 600, blocks: [{ box: [0, 0, 800, 600], dir: 'v', src: '看板', dst: 'Sign', extra: 1 }, { box: [1.5, 2, 3, 4.5], dir: 'x', src: 'a', dst: 'b' }] };
  assert.deepEqual(us.validateImageResult(ok), { width: 800, height: 600, blocks: [{ box: [0, 0, 800, 600], dir: 'v', dst: 'Sign' }, { box: [1.5, 2, 3, 4.5], dir: 'h', dst: 'b' }] });
  assert.deepEqual(us.validateImageResult({ width: 10, height: 10, blocks: [] }), { width: 10, height: 10, blocks: [] });
  const blk = (b) => ({ width: 100, height: 100, blocks: [{ box: [10, 10, 20, 20], dir: 'h', dst: 'x', ...b }] });
  for (const bad of [null, [], { width: 10, height: 10 }, { width: 0, height: 10, blocks: [] }, { width: 10, height: -1, blocks: [] }, { width: 'a', height: 10, blocks: [] },
    { width: 10, height: 10, blocks: Array.from({ length: 81 }, () => ({ box: [0, 0, 1, 1], dst: 'x' })) },
    blk({ box: [20, 10, 10, 20] }), blk({ box: [10, 20, 20, 10] }), blk({ box: [-1, 0, 5, 5] }), blk({ box: [0, 0, 101, 5] }), blk({ box: [0, 0, 5, 101] }),
    blk({ box: [0, 0, 5] }), blk({ box: [0, 0, 5, NaN] }), blk({ box: '0,0,5,5' }), blk({ dst: '' }), blk({ dst: '   ' }), blk({ dst: 5 }), { width: 10, height: 10, blocks: [null] }]) {
    assert.equal(us.validateImageResult(bad), null, JSON.stringify(bad).slice(0, 80));
  }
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
  ];
  for (const [err, key] of cases) assert.equal(us.imageOutcome(err), key, JSON.stringify(err));
  // 每個提示鍵三語都有
  for (const key of new Set(cases.map((c) => c[1]).filter(Boolean))) for (const lang of ['zh-TW', 'en', 'ja']) assert.ok(us.MESSAGES[lang][key], `${lang} ${key}`);
  for (const lang of ['zh-TW', 'en', 'ja']) for (const k of ['imgTranslate', 'imgOriginal', 'imgNoText']) assert.ok(us.MESSAGES[lang][k], `${lang} ${k}`);
  assert.equal(us.MESSAGES['zh-TW'].imgFetch, '抓不到這張圖');
  assert.equal(us.MESSAGES['zh-TW'].imgTooLarge, '圖片太大，無法翻譯');
  assert.equal(us.MESSAGES['zh-TW'].imgNoText, '這張圖沒有需要翻譯的文字');
});

test('imageContentRect：fill／contain／cover 與位置（百分比、px、關鍵字、看不懂的置中）；尺寸不明回整個方框', () => {
  assert.deepEqual(us.imageContentRect(400, 300, 800, 600, 'fill', '50% 50%'), { left: 0, top: 0, width: 400, height: 300 });
  assert.deepEqual(us.imageContentRect(400, 400, 800, 600, 'contain', '50% 50%'), { left: 0, top: 50, width: 400, height: 300 });
  assert.deepEqual(us.imageContentRect(400, 400, 800, 600, 'contain', '0% 0%'), { left: 0, top: 0, width: 400, height: 300 });
  assert.deepEqual(us.imageContentRect(400, 400, 800, 600, 'contain', 'left bottom'), { left: 0, top: 100, width: 400, height: 300 });
  assert.deepEqual(us.imageContentRect(400, 400, 800, 600, 'contain', '0px 10px'), { left: 0, top: 10, width: 400, height: 300 });
  // cover：X 多圖網格的方形格子放 4:3 的圖 → 左右各裁 1/8
  assert.deepEqual(us.imageContentRect(300, 300, 800, 600, 'cover', '50% 50%'), { left: -50, top: 0, width: 400, height: 300 });
  assert.deepEqual(us.imageContentRect(300, 300, 800, 600, 'cover', '100% 0%'), { left: -100, top: 0, width: 400, height: 300 });
  assert.deepEqual(us.imageContentRect(300, 300, 800, 600, 'cover', 'calc(50% + 1px) 50%'), { left: -50, top: 0, width: 400, height: 300 }, '看不懂的當置中');
  // none／scale-down 當 contain
  assert.deepEqual(us.imageContentRect(400, 400, 800, 600, 'none', ''), { left: 0, top: 50, width: 400, height: 300 });
  for (const [w, h] of [[0, 600], [800, 0], [NaN, 600]]) assert.deepEqual(us.imageContentRect(400, 300, w, h, 'cover', ''), { left: 0, top: 0, width: 400, height: 300 });
});

test('fitBlockFontPx：面積除以字數，夾在 9px 與短邊的 0.9 之間、最多 64px', () => {
  assert.equal(us.fitBlockFontPx(200, 20, 5), 18);   // 短邊 20 × 0.9
  assert.equal(us.fitBlockFontPx(20, 200, 5), 18);   // 直排：短邊是寬
  assert.equal(us.fitBlockFontPx(10, 5, 50), 9, '下限 9px');
  assert.equal(us.fitBlockFontPx(1000, 1000, 1), 64, '上限 64px');
  const f = us.fitBlockFontPx(300, 100, 30);
  assert.ok(f > 9 && f < 90 && Math.abs(f - Math.sqrt(30000 / 39)) < 0.1, String(f));
  assert.equal(us.fitBlockFontPx(100, 100, 0), us.fitBlockFontPx(100, 100, 1), '字數 0 當 1');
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
  const ctl = { layout: null };
  class Node {
    constructor(type) { this.nodeType = type; this.parentNode = null; this.childNodes = []; makeTarget(this); }
    get isConnected() {
      let n = this;
      while (n) { if (n.isRoot) return true; n = n.parentNode || n.host || null; }
      return false;
    }
    get nextSibling() { const p = this.parentNode; return p ? p.childNodes[p.childNodes.indexOf(this) + 1] || null : null; }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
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
      this.css = {};
      this.rect = { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 };
      this.shadowRoot = null;
      this.host = null;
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

function makeEnv({ href = 'https://example.com/gallery', gmStore = {}, iframe = false } = {}) {
  const dom = makeDom();
  const clock = makeClock();
  const logs = [];
  const requests = [];
  const reads = {};
  const u = new URL(href);
  const loc = { href, origin: u.origin, protocol: u.protocol, hostname: u.hostname, pathname: u.pathname, search: u.search };
  const env = { rafq: [], at: () => [] };
  const win = makeTarget({ innerHeight: 800, innerWidth: 1200 });
  win.top = iframe ? {} : win;
  win.self = win;
  win.open = () => null;
  win.getSelection = () => ({ isCollapsed: true, rangeCount: 0, toString: () => '' });
  dom.document.elementsFromPoint = (x, y) => env.at(x, y);
  class MO { observe() {} disconnect() {} takeRecords() { return []; } }
  class IO { observe() {} unobserve() {} disconnect() {} }
  const ctx = {
    console: { info: (...a) => logs.push(a), log: () => {}, warn: () => {}, error: () => {} },
    performance, URL, Response, TextDecoder, TextEncoder, Promise, Math, JSON,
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
  const diags = () => logs.filter((a) => a[0] === '[imt-lite:diag]').map((a) => ({ event: a[2], data: JSON.parse(a[3]) }));
  const by = (e) => diags().filter((d) => d.event === e).map((d) => d.data);
  return Object.assign(env, { ctx, win, dom, clock, logs, diags, by, requests, reads, gmStore, loc });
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
const RESULT = { width: 800, height: 600, blocks: [{ box: [80, 60, 400, 120], dir: 'h', src: '看板', dst: '<img src=x onerror=alert(1)>Shop' }, { box: [600, 0, 680, 600], dir: 'v', src: '縦書き', dst: '直排譯文' }] };
async function done(env, rec, result = RESULT, cached = false) {
  reply(rec, 200, { status: 'done', result }, cached ? 'X-Cache: HIT' : 'X-Cache: MISS');
  await settle(env);
  frame(env);
}
const overlay = (env) => part(env, 'ov')[0] || null;
const blocks = (env) => { const o = overlay(env); return o ? o.children[0].children : []; };
const tip = (env) => part(env, 'tip')[0] || null;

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

test('設定頁與 iframe：不啟動圖片翻譯', () => {
  const s = makeEnv({ href: `${ORIGIN}/settings`, gmStore: paired() });
  assert.deepEqual(s.by('img-init'), []);
  const f = makeEnv({ gmStore: paired(), iframe: true });
  assert.deepEqual(f.by('img-init'), [], '只在最上層視窗（修訂 11）');
  assert.ok(!f.win.ls.some((l) => l.type === 'pointermove'));
});

test('找圖：一般 <img> 出粉紅按鈕（右上角）；太小、SVG、還沒載完、data: 網址、看不到的都不出；拖曳選取中不出', () => {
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
  for (const id of ['imt-lite-ball', 'imt-lite-selection', 'imt-lite-write']) {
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

test('點「譯」：先讀設定（快照沒有 image 區塊也照常出按鈕），再交件（X 換 large、目標語言、來源、urgent）；取件拿到結果 → closed shadow root 畫譯文框（百分比、textContent、直排）；按鈕變「原」', async () => {
  const env = makeEnv({ gmStore: paired() });
  const { img, a } = addX(env);
  env.at = () => [a, img];
  hover(env, a);
  assert.ok(env.reads.token === undefined, '出按鈕不讀通行碼');
  const sub = await trigger(env);
  assert.ok(btn(env).classList.contains('ld'), '載入中');
  assert.deepEqual(sub.body, { url: 'https://pbs.twimg.com/media/GabcDEF?format=jpg&name=large', targetLang: 'zh-TW', pageOrigin: 'https://example.com', urgent: true });
  assert.equal(sub.opts.headers['X-Token'], SECRET);
  assert.equal(sub.opts.anonymous, true);
  // 設定快照：寫入 image 區塊
  assert.deepEqual(JSON.parse(env.gmStore.settingsCache).image, { enabled: true, minSize: 100 });
  // 202 → 取件
  reply(sub, 202, { status: 'pending', ticket: TICKET, pollWaitMs: 1000 });
  await settle(env);
  const poll = last(env, POLL);
  assert.deepEqual(poll.body.tickets, [TICKET]);
  reply(poll, 200, { results: [{ ticket: TICKET, status: 'done', result: RESULT, cached: false }] });
  await settle(env);
  frame(env);
  const ov = overlay(env);
  assert.ok(ov, '譯文層');
  // X 的方框＝背景兄弟（300×300），cover：800×600 的圖放大成 400×300、左右各裁 50
  assert.deepEqual([ov.style.props.left, ov.style.props.top, ov.style.props.width, ov.style.props.height], ['100px', '100px', '300px', '300px']);
  const inn = ov.children[0];
  assert.deepEqual([inn.style.props.left, inn.style.props.top, inn.style.props.width, inn.style.props.height], ['-50px', '0px', '400px', '300px']);
  const [b1, b2] = blocks(env);
  assert.equal(b1.textContent, RESULT.blocks[0].dst, '譯文用 textContent（標記不被解讀）');
  assert.equal(b1.children.length, 0);
  assert.deepEqual([b1.style.props.left, b1.style.props.top, b1.style.props.width, b1.style.props.height], ['10%', '10%', '40%', '10%']);
  assert.equal(b1.getAttribute('lang'), 'zh-Hant-TW');
  assert.ok(!b1.classList.contains('v'));
  assert.ok(b2.classList.contains('v'), '目標是中文：直排框直書');
  assert.ok(Number.parseFloat(b1.style.props['font-size']) >= 9);
  assert.equal(btn(env).textContent, '↺');
  assert.equal(btn(env).getAttribute('title'), 'Show the original image');
  assert.ok(!btn(env).classList.contains('ld'));
  const res = env.by('img-result');
  assert.equal(res.length, 1);
  assert.equal(res[0].ok, true);
  assert.equal(res[0].blocks, 2);
  // 診斷不含網址與文字、console 不含通行碼
  const all = JSON.stringify(env.logs);
  for (const s of [SECRET, 'GabcDEF', 'pbs.twimg', 'Shop', '直排譯文', '看板']) assert.ok(!all.includes(s), s);
});

test('目標語言是英文：直排框也橫排（可讀性）；一般 <img> 的 object-fit:contain 照留白換算', async () => {
  const env = makeEnv({ gmStore: paired() });
  const img = addImg(env, { rect: rectAt(0, 0, 400, 400), css: { objectFit: 'contain', objectPosition: '50% 50%' }, nw: 250, nh: 188 });
  hover(env, img);
  const sub = await trigger(env, SETTINGS({ general: { targetLang: 'en' } }));
  assert.equal(sub.body.targetLang, 'en');
  await done(env, sub);
  const inn = overlay(env).children[0];
  // 比例用伺服器回的 800×600（不是 naturalWidth 250）：400×300、上下各留 50
  assert.deepEqual([inn.style.props.left, inn.style.props.top, inn.style.props.width, inn.style.props.height], ['0px', '50px', '400px', '300px']);
  assert.ok(!blocks(env)[1].classList.contains('v'));
  assert.equal(blocks(env)[1].getAttribute('lang'), 'en');
});

test('載入中重複點：忽略（只交件一次）；還原：再點一次 → 譯文層拿掉、按鈕變回「譯」；游標移開 → 零殘留（宿主裡只剩樣式、img 上沒有監聽、沒有計時器、rAF 停了）', async () => {
  const env = makeEnv({ gmStore: paired() });
  const img = addImg(env);
  hover(env, img);
  const sub = await trigger(env);
  clickBtn(env);
  clickBtn(env);
  assert.equal(env.requests.filter((r) => r.path === SUBMIT).length, 1);
  assert.equal(env.requests.filter((r) => r.path === '/api/settings').length, 1);
  await done(env, sub);
  assert.ok(overlay(env));
  clickBtn(env);
  assert.equal(overlay(env), null);
  assert.equal(btn(env).textContent, 'T');
  assert.deepEqual(env.by('img-toggle'), [{ to: 'original' }]);
  leave(env);
  assert.deepEqual(kids(env).map((k) => k.tagName), ['STYLE']);
  assert.equal(img.ls.length, 0);
  assert.equal(env.clock.timers.size, 0);
  assert.equal(env.rafq.length, 0);
  assert.deepEqual(env.by('img-error'), []);
});

test('腳本不記結果（修訂 5）：還原後再按「譯」重新讀設定、重新交件；伺服器快取命中（200＋X-Cache: HIT）直接畫', async () => {
  const env = makeEnv({ gmStore: paired() });
  const img = addImg(env);
  hover(env, img);
  await done(env, await trigger(env));
  clickBtn(env);
  const sub2 = await trigger(env);
  assert.ok(sub2, '第三次點重新交件');
  assert.equal(env.requests.filter((r) => r.path === SUBMIT).length, 2);
  await done(env, sub2, RESULT, true);
  assert.ok(overlay(env));
  assert.equal(env.by('img-result')[1].cached, true);
});

test('翻好後游標移開：譯文留著、按鈕藏起來；移回來按鈕再出現（「原」）', async () => {
  const env = makeEnv({ gmStore: paired() });
  const img = addImg(env);
  hover(env, img);
  await done(env, await trigger(env));
  leave(env);
  assert.ok(overlay(env));
  assert.ok(!shown(btn(env)));
  assert.ok(env.rafq.length > 0, '有譯文層就繼續逐格跟隨');
  hover(env, img);
  frame(env);
  assert.ok(shown(btn(env)));
  assert.equal(btn(env).textContent, '↺');
});

test('跟隨（游標不動、不捲動）：上方插入內容讓圖往下移 → 譯文跟著移；捲出視窗 → 藏；同尺寸換圖 → 清掉；load 事件換圖 → 清掉；圖被移除 → 清掉', async () => {
  const env = makeEnv({ gmStore: paired() });
  const img = addImg(env);
  hover(env, img);
  await done(env, await trigger(env));
  img.rect = rectAt(100, 180, 400, 300);
  frame(env);
  assert.equal(overlay(env).style.props.top, '180px');
  img.rect = rectAt(100, 100, 800, 600);   // 縮放視窗
  frame(env);
  assert.equal(overlay(env).style.props.width, '800px');
  img.rect = rectAt(100, -900, 400, 300);
  frame(env);
  assert.ok(!shown(overlay(env)), '捲出視窗就藏');
  img.rect = rectAt(100, 100, 400, 300);
  frame(env);
  assert.ok(shown(overlay(env)));
  img.currentSrc = 'https://upload.example.org/photo-2.jpg';
  frame(env);
  assert.equal(overlay(env), null, '同尺寸換圖');
  assert.deepEqual(env.by('img-clear').map((d) => d.why), ['swapped']);
  // load 事件
  img.currentSrc = PLAIN;
  hover(env, img);
  await done(env, await trigger(env));
  img.currentSrc = 'https://upload.example.org/photo-3.jpg';
  dispatch(env, img, 'load');
  assert.equal(overlay(env), null, 'load 換圖');
  // 移除
  img.currentSrc = PLAIN;
  hover(env, img);
  await done(env, await trigger(env));
  img.remove();
  frame(env);
  assert.equal(overlay(env), null, '移除');
  assert.deepEqual(env.by('img-clear').map((d) => d.why), ['swapped', 'swapped', 'removed']);
  assert.equal(env.rafq.length, 0, '都沒了就停');
});

test('換圖時作廢進行中的請求：交件中換圖 → 收掉；晚到的號碼牌請伺服器丟掉、不畫；游標還在同一張圖上 → 新圖照樣出按鈕', async () => {
  const env = makeEnv({ gmStore: paired() });
  const img = addImg(env);
  hover(env, img);
  const sub = await trigger(env);
  img.currentSrc = 'https://upload.example.org/other.jpg';
  frame(env);
  assert.equal(btn(env), null);
  reply(sub, 202, { status: 'pending', ticket: TICKET });
  await settle(env);
  assert.equal(overlay(env), null);
  assert.deepEqual(live(env, POLL).map((r) => r.body), [{ tickets: [TICKET], waitMs: 0, drop: [TICKET] }], '不等結果：只送一次 drop（Codex #1）');
  hover(env, img);
  assert.ok(shown(btn(env)), '游標沒離開過也要重新出按鈕');
});

test('站內換頁（pathname 變了，不包裝 history）：作廢在飛的請求、清光按鈕與譯文；換頁後晚到的回應不畫', async () => {
  const env = makeEnv({ gmStore: paired() });
  const img = addImg(env);
  const other = addImg(env, { url: 'https://upload.example.org/b.jpg', rect: rectAt(600, 100, 300, 300) });
  hover(env, other);
  await done(env, await trigger(env));
  assert.ok(overlay(env));
  hover(env, img);
  const sub = await trigger(env);
  env.loc.pathname = '/next';
  frame(env);
  assert.equal(kids(env).length, 1, '只剩樣式');
  assert.ok(sub.aborted);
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

test('錯誤提示：抓不到圖（取件 error）→「Couldn\'t get this image」4 秒；沒有文字 → 提示；功能關了（403 FEATURE_DISABLED）→ 提示；提示消失後游標不在就收掉', async () => {
  const env = makeEnv({ gmStore: paired() });
  const img = addImg(env);
  hover(env, img);
  const sub = await trigger(env);
  reply(sub, 202, { status: 'pending', ticket: TICKET });
  await settle(env);
  reply(last(env, POLL), 200, { results: [{ ticket: TICKET, status: 'error', httpStatus: 502, error: { code: 'IMAGE_FETCH_FAILED', message: 'x' } }] });
  await settle(env);
  assert.equal(tip(env).textContent, "Couldn't get this image");
  assert.equal(btn(env).textContent, 'T');
  assert.equal(overlay(env), null);
  leave(env);
  assert.ok(tip(env), '提示期間不收');
  env.clock.runTimers(4000);
  assert.equal(tip(env), null);
  assert.equal(btn(env), null, '游標不在：提示消失就收掉');
  const r = env.by('img-result')[0];
  assert.deepEqual([r.ok, r.status, r.code], [false, 502, 'IMAGE_FETCH_FAILED']);
  // 沒有文字
  hover(env, img);
  await done(env, await trigger(env), { width: 10, height: 10, blocks: [] });
  assert.equal(tip(env).textContent, 'No text to translate in this image');
  assert.equal(overlay(env), null);
  // 403 FEATURE_DISABLED（交件直接回錯）
  env.clock.runTimers(4000);
  hover(env, img);
  reply(await trigger(env), 403, { error: { code: 'FEATURE_DISABLED', message: 'x' } });
  await settle(env);
  assert.equal(tip(env).textContent, 'Image translation is turned off in settings');
  // 結果形狀不對
  env.clock.runTimers(4000);
  hover(env, img);
  await done(env, await trigger(env), { width: 10, height: 10, blocks: [{ box: [5, 5, 1, 1], dst: 'x' }] });
  assert.equal(tip(env).textContent, 'Translation failed. Try again in a moment.');
});

test('沒配對：不送任何請求，提示請開設定頁；設定讀不到（401）→ 通行碼不對；伺服器太舊（設定沒有 image）→ 需要更新、不交件；設定說關了 → 提示、不交件', async () => {
  let env = makeEnv({ gmStore: { uiLang: 'en' } });
  let img = addImg(env);
  hover(env, img);
  clickBtn(env);
  assert.equal(env.requests.length, 0);
  assert.equal(tip(env).textContent, 'Not paired yet. Open the settings page once.');
  env = makeEnv({ gmStore: paired() });
  img = addImg(env);
  hover(env, img);
  clickBtn(env);
  reply(last(env, '/api/settings'), 401, { error: { code: 'UNAUTHORIZED' } });
  await settle(env);
  assert.match(tip(env).textContent, /Access token rejected/);
  const old = SETTINGS();
  delete old.settings.image;
  for (const [s, re] of [[old, /needs an update/], [SETTINGS({ image: { enabled: false } }), /turned off in settings/]]) {
    env = makeEnv({ gmStore: paired() });
    img = addImg(env);
    hover(env, img);
    assert.equal(await trigger(env, s), undefined, '不交件');
    assert.match(tip(env).textContent, re);
  }
  // 停用的網站（general.disabledSites）：靜靜結束
  env = makeEnv({ gmStore: paired() });
  img = addImg(env);
  hover(env, img);
  assert.equal(await trigger(env, SETTINGS({ general: { disabledSites: ['example.com'] } })), undefined);
  assert.equal(tip(env), null);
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

test('全螢幕：清掉按鈕與譯文、中止請求；期間不出新按鈕（站內播放器的路徑只有靜態測試驗接線）', async () => {
  const env = makeEnv({ gmStore: paired() });
  const img = addImg(env);
  hover(env, img);
  const sub = await trigger(env);
  env.dom.document.fullscreenElement = env.dom.body;
  dispatch(env, env.dom.document, 'fullscreenchange');
  assert.ok(sub.aborted);
  assert.equal(btn(env), null);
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
// Codex 審查第 2 批：#1 放棄的號碼牌一定送 drop、#2 譯文層裁到捲動容器與被蓋住的塊藏起來、#5 交件前用新設定重驗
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

test('譯文層裁到 overflow 不是 visible 的祖先框：圖一部分在輪播容器外 → 只畫容器裡那一塊；整張在容器外 → 藏', async () => {
  const env = makeEnv({ gmStore: paired() });
  const box = env.dom.document.createElement('div');
  box.rect = rectAt(100, 100, 300, 300);
  box.css = { overflowX: 'hidden', overflowY: 'hidden' };
  const track = env.dom.document.createElement('div');   // 中間一層 overflow:visible 不裁
  box.appendChild(track);
  env.dom.body.appendChild(box);
  const img = addImg(env, { rect: rectAt(250, 50, 400, 300), parent: track });
  hover(env, img);
  await done(env, await trigger(env));
  const ov = overlay(env);
  assert.deepEqual([ov.style.props.left, ov.style.props.top, ov.style.props.width, ov.style.props.height], ['250px', '100px', '150px', '250px']);
  const inn = ov.children[0];
  assert.deepEqual([inn.style.props.left, inn.style.props.top, inn.style.props.width, inn.style.props.height], ['0px', '-50px', '400px', '300px'], '整張圖的位置照原本的框');
  img.rect = rectAt(450, 50, 400, 300);   // 輪播捲走：整張在容器外
  frame(env);
  assert.ok(!shown(overlay(env)));
  // 只裁一個方向（overflow-x: auto、overflow-y: visible）
  box.css = { overflowX: 'auto', overflowY: 'visible' };
  img.rect = rectAt(250, 50, 400, 300);
  frame(env);
  const o2 = overlay(env);
  assert.deepEqual([o2.style.props.left, o2.style.props.top, o2.style.props.width, o2.style.props.height], ['250px', '50px', '150px', '300px']);
});

test('被蓋住的譯文塊藏起來：塊上檢查的點最上層不是這張圖（例如固定頂欄）→ 那一塊藏；頂欄移開就再出現；透明覆蓋層與 X 的背景兄弟不算蓋住', async () => {
  const env = makeEnv({ gmStore: paired() });
  const img = addImg(env);   // 100,100 起 400×300；RESULT 第一塊中心 y≈145、第二塊中心 y=250
  const header = env.dom.document.createElement('div');
  header.css = { backgroundColor: 'rgb(255, 255, 255)' };
  env.dom.body.appendChild(header);
  env.at = (x, y) => (y < 160 && x < 300 ? [header, img] : [img]);   // 頂欄只蓋左半邊（第一塊 x≈220、第二塊 x=420）
  hover(env, img);
  await done(env, await trigger(env));
  frame(env);
  const [b1, b2] = blocks(env);
  assert.ok(b1.classList.contains('off'), '被頂欄蓋住的塊藏起來');
  assert.ok(!b2.classList.contains('off'));
  env.at = () => [img];
  frame(env);
  assert.ok(!b1.classList.contains('off'), '頂欄移開就再出現');
  // 透明覆蓋層（連結）在上面：不算蓋住
  const a = env.dom.document.createElement('a');
  env.dom.body.appendChild(a);
  env.at = () => [a, img];
  frame(env);
  assert.ok(!b1.classList.contains('off'));
  // X：最上層是透明 <img> 或背景兄弟都算這張圖
  const e2 = makeEnv({ gmStore: paired() });
  const x = addX(e2);
  e2.at = () => [x.a, x.img];
  hover(e2, x.a);
  await done(e2, await trigger(e2));
  frame(e2);
  assert.ok(blocks(e2).every((b) => !b.classList.contains('off')));
  e2.at = () => [x.bg];
  frame(e2);
  assert.ok(blocks(e2).every((b) => !b.classList.contains('off')), '背景兄弟');
  e2.at = () => [];
  frame(e2);
  assert.ok(blocks(e2).every((b) => b.classList.contains('off')), '點上什麼都沒有也藏');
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
    if (!sends) assert.equal(overlay(env), null, label);
  }
});

// ===========================================================================
// Codex 驗收：A 部分遮擋（每塊看上緣、中心、下緣三點）、B 裁切只算真的會裁到這張圖的祖先（包含塊鏈）
// ===========================================================================

test('部分遮擋：固定頂欄只蓋住塊的上緣（中心還打得到圖）→ 整塊藏；只蓋住下緣 → 也藏；三點都打到圖才顯示；視窗外的點略過', async () => {
  const env = makeEnv({ gmStore: paired() });
  const img = addImg(env);   // 100,100 起 400×300；第一塊畫面上 y 130–160、第二塊 y 100–400
  const bar = env.dom.document.createElement('div');
  bar.css = { backgroundColor: 'rgb(20, 20, 20)' };
  env.dom.body.appendChild(bar);
  env.at = () => [img];
  hover(env, img);
  await done(env, await trigger(env));
  frame(env);
  const [b1, b2] = blocks(env);
  assert.ok(!b1.classList.contains('off') && !b2.classList.contains('off'), '沒被蓋住：都顯示');
  const seen = [];
  env.at = (x, y) => { seen.push(y); return y < 135 ? [bar, img] : [img]; };   // 頂欄蓋到 y=135：第一塊只被蓋上緣 5px
  frame(env);
  assert.ok(b1.classList.contains('off'), '上緣被蓋：中心（y=145）雖打到圖，整塊照樣藏');
  assert.ok(b2.classList.contains('off'));
  assert.ok(seen.includes(132), '上緣往內縮 2px');
  seen.length = 0;
  env.at = (x, y) => { seen.push(y); return y > 395 ? [bar, img] : [img]; };   // 底欄只蓋第二塊的下緣
  frame(env);
  assert.ok(seen.includes(158) && seen.includes(145) && seen.includes(398), '第一塊三點都看（下緣往內縮 2px）；第二塊下緣 398');
  assert.ok(!b1.classList.contains('off'));
  assert.ok(b2.classList.contains('off'), '下緣被蓋也藏');
  // 圖往上捲出一部分：第二塊上緣在視窗外，那一點略過（不因為「點上什麼都沒有」而藏）
  img.rect = rectAt(100, -50, 400, 300);
  env.at = (x, y) => (y < 0 ? [] : [img]);
  frame(env);
  assert.ok(!b2.classList.contains('off'), '視窗外的點略過');
});

test('裁切只算包含塊鏈上的 overflow 祖先：absolute 的圖、包含塊在外框之外 → 不裁；外框就是包含塊 → 裁；static 照舊裁；fixed 不被裁，除非祖先有 transform 形成包含塊', async () => {
  async function overlayBox({ imgPos, framePos, frameTransform, wrapClip }) {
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
    await done(env, await trigger(env));
    const o = overlay(env);
    return [o.style.props.left, o.style.props.top, o.style.props.width, o.style.props.height];
  }
  const FULL = ['250px', '50px', '400px', '300px'];
  const CLIPPED = ['250px', '100px', '150px', '250px'];
  assert.deepEqual(await overlayBox({ imgPos: 'absolute' }), FULL, 'absolute、外框沒定位（包含塊是更外層）→ 外框不裁');
  assert.deepEqual(await overlayBox({ imgPos: 'absolute', framePos: 'relative' }), CLIPPED, '外框就是包含塊 → 裁');
  assert.deepEqual(await overlayBox({ imgPos: 'absolute', frameTransform: 'translateX(0px)' }), CLIPPED, '外框有 transform 也是包含塊 → 裁');
  assert.deepEqual(await overlayBox({ imgPos: 'absolute', wrapClip: true }), CLIPPED, '包含塊（定位的外層）在 overflow:hidden 的祖先裡 → 那個祖先照樣裁');
  assert.deepEqual(await overlayBox({ imgPos: 'static' }), CLIPPED, 'static 照舊裁');
  assert.deepEqual(await overlayBox({ imgPos: 'relative' }), CLIPPED, 'relative 也照舊裁');
  assert.deepEqual(await overlayBox({ imgPos: 'fixed', framePos: 'relative' }), FULL, 'fixed 不被祖先 overflow 裁');
  assert.deepEqual(await overlayBox({ imgPos: 'fixed', frameTransform: 'translateX(0px)' }), CLIPPED, 'fixed、祖先有 transform → 那個祖先是包含塊 → 裁');
});

// ===========================================================================
// Codex 最後驗收：取樣點先和視窗取交集；內縮量最多可見高度的一半（取樣點嚴格在可見範圍內）
// ===========================================================================

test('取樣點先和視窗取交集：塊的上半截在視窗外、頂欄蓋住視窗最上面 → 上緣取樣點落在 y≈2、被蓋 → 藏；下半截在視窗外、底欄蓋住視窗最下面 → 下緣取樣點落在 y≈798 → 藏', async () => {
  const env = makeEnv({ gmStore: paired() });
  const img = addImg(env, { rect: rectAt(100, -10, 400, 300) });   // 第二塊 y -10–290、第一塊 y 20–50
  const bar = env.dom.document.createElement('div');
  bar.css = { backgroundColor: 'rgb(20, 20, 20)' };
  env.dom.body.appendChild(bar);
  env.at = () => [img];
  hover(env, img);
  await done(env, await trigger(env));
  frame(env);
  const [b1, b2] = blocks(env);
  assert.ok(!b1.classList.contains('off') && !b2.classList.contains('off'));
  const seen = [];
  env.at = (x, y) => { seen.push(y); return y < 20 ? [bar, img] : [img]; };   // 頂欄 y 0–20
  frame(env);
  assert.ok(seen.includes(2), `第二塊的上緣取樣點從視窗上緣算（看到的 y：${seen.join(',')}）`);
  assert.ok(b2.classList.contains('off'), '上緣在視窗內的部分被頂欄蓋住 → 藏');
  assert.ok(!b1.classList.contains('off'), '第一塊（y 20–50）沒被蓋');
  // 下半截在視窗外（視窗高 800）
  img.rect = rectAt(100, 600, 400, 300);   // 第二塊 y 600–900
  seen.length = 0;
  env.at = (x, y) => { seen.push(y); return y > 780 ? [bar, img] : [img]; };   // 底欄 y 780–800
  frame(env);
  assert.ok(seen.includes(798), `第二塊的下緣取樣點從視窗下緣算（看到的 y：${seen.join(',')}）`);
  assert.ok(b2.classList.contains('off'), '下緣在視窗內的部分被底欄蓋住 → 藏');
  assert.ok(!b1.classList.contains('off'));
});

test('很薄的可見部分（只剩 1–2px）：內縮量最多可見高度的一半，取樣點都在可見範圍內，不會落在邊界上打到旁邊的東西而被誤藏', async () => {
  for (const visible of [2, 1, 0.5]) {
    const env = makeEnv({ gmStore: paired() });
    const img = addImg(env, { rect: rectAt(100, visible - 300, 400, 300) });   // 第二塊 y (visible-300)–visible：視窗裡只剩 visible px
    const below = env.dom.document.createElement('div');
    below.css = { backgroundColor: 'rgb(255, 255, 255)' };
    env.dom.body.appendChild(below);
    env.at = () => [img];
    hover(env, img);
    await done(env, await trigger(env));
    const seen = [];
    env.at = (x, y) => { seen.push(y); return y >= visible ? [below] : [img]; };   // 可見範圍（0–visible）外就是別的東西
    frame(env);
    const b2 = blocks(env)[1];
    assert.ok(seen.length > 0 && seen.every((y) => y > 0 && y < visible), `${visible}px：取樣點都嚴格在 0–${visible} 之間（${seen.join(',')}）`);
    assert.ok(!b2.classList.contains('off'), `${visible}px：沒被蓋，不藏`);
  }
});

// ===========================================================================
// 譯文塊排版（模擬排版：每字寬＝字級、行高 1.15、內距 2px 4px；只量譯文塊）
// ===========================================================================

function fakeLayout(el) {
  if (!el.classList.contains('b')) return null;
  const p = el.style.props;
  const num = (k) => (/px$/.test(p[k] || '') ? Number.parseFloat(p[k]) : null);
  const f = num('font-size') || 16;
  const n = [...el.textContent].length;
  const v = el.classList.contains('v');
  const padI = v ? 4 : 8;   // 行內方向的內距（橫排左右 4＋4、直排上下 2＋2）
  const padB = v ? 8 : 4;
  let inl = v ? num('height') : num('width');
  if (inl === null) inl = Math.min(Math.max(n * f + padI, num('min-width') || 0), num('max-width') ?? Infinity);   // 寬 auto：縮到內容
  const blk = Math.ceil(n / Math.max(1, Math.floor((inl - padI) / f))) * f * 1.15 + padB;
  const fixed = v ? num('width') : num('height');
  return v ? { w: fixed ?? blk, h: inl } : { w: inl, h: fixed ?? blk };
}
const LAY_W = 800;
const LAY_H = 600;
async function laidOut(blocksIn, { x = false } = {}) {
  const env = makeEnv({ gmStore: paired() });
  env.dom.ctl.layout = fakeLayout;
  let img;
  if (x) {
    const parts = addX(env);
    img = parts.img;
    env.at = () => [parts.a, img];
    hover(env, parts.a);
  } else {
    img = addImg(env);   // 100,100 起 400×300；800×600 的結果縮一半
    env.at = () => [img];
    hover(env, img);
  }
  await done(env, await trigger(env), { width: LAY_W, height: LAY_H, blocks: blocksIn });
  return { env, img };
}
// 塊在 .in 裡的 px 框（百分比照 .in 的大小換算；高度沒設＝內容高）
function boxOf(env, el) {
  const inn = overlay(env).children[0];
  const iw = Number.parseFloat(inn.style.props.width);
  const ih = Number.parseFloat(inn.style.props.height);
  const v = (k, d) => { const s = el.style.props[k]; return s === undefined ? null : (s.endsWith('%') ? (Number.parseFloat(s) / 100) * d : Number.parseFloat(s)); };
  const l = v('left', iw);
  const t = v('top', ih);
  const w = v('width', iw);
  const h = v('height', ih) ?? fakeLayout(el).h;
  return { l, t, r: l + w, b: t + h, w, h };
}
const overlaps = (a, b) => a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;
const LONG = '這是一段很長的中文譯文需要更多空間顯示';

test('排版：小框長譯文 → 字級不小於 12px、框長大到放得下全文、譯文塊的 CSS 沒有 overflow:hidden；遮擋取樣照新的框', async () => {
  const { env, img } = await laidOut([{ box: [100, 100, 160, 130], dir: 'h', src: 'x', dst: LONG }]);
  const [b] = blocks(env);
  assert.ok(Number.parseFloat(b.style.props['font-size']) >= 12, b.style.props['font-size']);
  const r = boxOf(env, b);
  assert.ok(r.w > 30 && r.h > 15, JSON.stringify(r));
  assert.ok(r.w <= 220 && r.w <= 400 * 0.45 + 0.1, `寬度上限 min(220, 可見寬 45%)：${r.w}`);
  assert.ok(r.h >= fakeLayout(b).h - 0.1, '框高至少是內容高（全文都在框裡）');
  const css = host(env)._shadow.children[0].textContent;
  const rule = /(^|\n)\.b\{[^}]*\}/.exec(css)[0];
  assert.ok(!/overflow\s*:\s*(hidden|clip)/.test(rule), rule);
  assert.match(rule, /padding:[2-4]px [2-4]px/);
  assert.match(rule, /border-radius:[2-4]px/);
  assert.ok(!b.classList.contains('off'));
  // 取樣點在新框的水平中心（.in 左上角在視窗 100,100）：只蓋住新框中心那一帶 → 藏
  const cx = 100 + (r.l + r.r) / 2;
  const header = env.dom.document.createElement('div');
  header.css = { backgroundColor: 'rgb(255, 255, 255)' };
  env.dom.body.appendChild(header);
  env.at = (px) => (Math.abs(px - cx) < 3 ? [header, img] : [img]);
  frame(env);
  assert.ok(b.classList.contains('off'), '新框中心被蓋住 → 藏');
});

test('排版：兩個相鄰小框都長大 → 不重疊（後處理的往下推）', async () => {
  const { env } = await laidOut([
    { box: [180, 100, 240, 130], dir: 'h', src: 'b', dst: LONG },
    { box: [100, 100, 160, 130], dir: 'h', src: 'a', dst: LONG },
  ]);
  const [right, left] = blocks(env).map((el) => boxOf(env, el));
  assert.ok(!overlaps(left, right), `${JSON.stringify(left)} ${JSON.stringify(right)}`);
  assert.ok(Math.abs(left.t - 50) < 0.1, '左邊的（同一列先處理）留在原框上緣');
  assert.ok(right.t >= left.b - 0.1, '右邊的被往下推');
});

test('排版：長大的框夾在圖片可見框內——左右不超出、超出下緣就往上移；X 的 cover 只看得到中間那段，也夾在看得到的範圍', async () => {
  const { env } = await laidOut([
    { box: [740, 100, 790, 130], dir: 'h', src: 'a', dst: LONG },
    { box: [100, 580, 160, 598], dir: 'h', src: 'b', dst: LONG },
    { box: [10, 300, 40, 320], dir: 'h', src: 'c', dst: LONG },
  ]);
  const [a, b, c] = blocks(env).map((el) => boxOf(env, el));
  for (const r of [a, b, c]) assert.ok(r.l >= -0.1 && r.r <= 400.1 && r.t >= -0.1 && r.b <= 300.1, JSON.stringify(r));
  assert.ok(b.b <= 300.1 && b.t < 290, '超出下緣 → 往上移');
  // X：300×300 的格子 cover 800×600 → .in 在 -50px、寬 400；看得到的是 .in 的 50–350。跨在可見邊上的塊夾進來；
  // 整塊在裁掉的部分的塊照原框（不拉進可見範圍蓋住別的字）
  const x = await laidOut([
    { box: [80, 200, 120, 230], dir: 'h', src: 'a', dst: LONG },
    { box: [680, 200, 720, 230], dir: 'h', src: 'b', dst: LONG },
    { box: [0, 400, 40, 430], dir: 'h', src: 'c', dst: LONG },
  ], { x: true });
  const [xl, xr] = blocks(x.env).map((el) => boxOf(x.env, el));
  assert.ok(xl.l >= 49.9 && xr.r <= 350.1, `${JSON.stringify(xl)} ${JSON.stringify(xr)}`);
  assert.ok(xl.w <= Math.ceil(300 * 0.45) + 0.1, '寬度上限用可見寬（300）的 45%');
  const cut = blocks(x.env)[2];
  assert.deepEqual([cut.style.props.left, cut.style.props.width, cut.style.props['z-index']], ['0%', '5%', undefined], '整塊被裁掉 → 照原框');
});

test('排版：直排放得進原框（12px 以上）照直排；放不下改橫排並長大', async () => {
  const { env } = await laidOut([
    { box: [600, 0, 680, 600], dir: 'v', src: '縦書き', dst: '直排譯文' },
    { box: [600, 0, 620, 60], dir: 'v', src: '縦', dst: '直排放不下的長譯文' },
  ]);
  const [ok, no] = blocks(env);
  assert.ok(ok.classList.contains('v'), '放得下 → 直排');
  assert.equal(ok.style.props.width, '10%');
  assert.ok(Number.parseFloat(ok.style.props['font-size']) >= 12);
  assert.ok(!no.classList.contains('v'), '放不下 → 橫排');
  assert.equal(no.style.props['font-size'], '12px');
  const r = boxOf(env, no);
  assert.ok(r.w > 10 && r.h >= fakeLayout(no).h - 0.1, JSON.stringify(r));
});

test('排版：原本放得下的大框行為不變（百分比框、不加 z-index、字級照估算）', async () => {
  const { env } = await laidOut([{ box: [80, 60, 720, 200], dir: 'h', src: '看板', dst: 'Big shop sign' }]);
  const [b] = blocks(env);
  assert.deepEqual([b.style.props.left, b.style.props.top, b.style.props.width, b.style.props.height], ['10%', '10%', '80%', `${(140 / 600) * 100}%`]);
  assert.equal(b.style.props['z-index'], undefined);
  assert.equal(b.style.props['min-width'], undefined);
  assert.ok(Number.parseFloat(b.style.props['font-size']) > 20, b.style.props['font-size']);
});
