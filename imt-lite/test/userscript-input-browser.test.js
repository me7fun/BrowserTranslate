'use strict';
// 輸入框翻譯（第五階段第 2 批）的瀏覽器段測試：在 vm 裡給假的 DOM／GM／計時器／事件傳遞（含 composedPath 與 shadow root 的重定向）、
// 輸入框的值與選取範圍、execCommand('insertText')、原生 value setter，從 bootLoader() 進入（字幕、網頁翻譯、反白翻譯、輸入框翻譯都會啟動）。
// 驗：閒置零請求、只收真按鍵、輸入法、攔按鍵前先看快照（修訂 9）、排除欄位、composedPath（修訂 1）、延一拍與失效條件（修訂 10）、
// 寫回與備援（修訂 11）、復原（修訂 4）、// 與語言代碼（修訂 13）、錯誤、播放器與全螢幕（修訂 7）、隱私。
// 假 DOM 驗不到真的輸入法事件順序與各網站框架的反應：那些以真機為準（計畫「Claude 修訂」修訂 2）。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SCRIPT = path.join(__dirname, '..', 'userscript', 'translate.user.js');
const SOURCE = fs.readFileSync(SCRIPT, 'utf8');
const us = require(SCRIPT);

const ORIGIN = 'http://127.0.0.1:9123';
const SECRET = 'ab'.repeat(32);
const INPUT_PATH = '/translate/input';
const HOST_ID = 'imt-lite-input';
const KNOWN_TYPES = ['password', 'email', 'number', 'tel', 'url', 'search', 'text', 'hidden', 'date', 'checkbox'];

// ---------------------------------------------------------------------------
// 假 DOM：節點樹、屬性、classList、style、事件（捕獲／冒泡、穿過 shadow root 到宿主、composedPath）、輸入框的值與選取範圍
// ---------------------------------------------------------------------------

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

function makeDom(rec) {
  let hook = () => {};
  const notify = (r) => hook(r);
  class Node {
    constructor(type) { this.nodeType = type; this.parentNode = null; this.childNodes = []; makeTarget(this); }
    get isConnected() {
      let n = this;
      while (n) {
        if (n.isRoot) return true;
        n = n.parentNode || n.host || null;
      }
      return false;
    }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
    // 腳本只在備援寫回／復原時呼叫（派原生 input 事件）
    dispatchEvent(ev) {
      rec.dispatched.push({ target: this, type: ev.type, bubbles: ev.bubbles, composed: ev.composed, value: this.value });
      fire(this, ev.type, { isTrusted: false, bubbles: ev.bubbles });
      return true;
    }
  }
  class Text extends Node {
    constructor(v) { super(3); this._v = String(v); }
    get nodeValue() { return this._v; }
    get textContent() { return this._v; }
  }
  class ClassList {
    constructor(owner) { this.owner = owner; this.set = new Set(); }
    add(...c) { for (const x of c) this.set.add(x); notify({ type: 'attributes', target: this.owner, attributeName: 'class', addedNodes: [], removedNodes: [] }); }
    remove(...c) { for (const x of c) this.set.delete(x); notify({ type: 'attributes', target: this.owner, attributeName: 'class', addedNodes: [], removedNodes: [] }); }
    contains(c) { return this.set.has(c); }
    toString() { return [...this.set].join(' '); }
  }
  class Style {
    constructor() { this.props = {}; }
    setProperty(k, v) { this.props[k] = String(v); }
  }
  class El extends Node {
    constructor(tag) {
      super(1);
      this.tagName = String(tag).toUpperCase();
      this.attrs = {};
      this.classList = new ClassList(this);
      this.style = new Style();
      this.rect = { top: 100, bottom: 130, left: 50, right: 350, width: 300, height: 30 };
      this.shadowRoot = null;
      this.host = null;
      this._value = '';
      this.selectionStart = 0;
      this.selectionEnd = 0;
    }
    // 網頁看得到的 value（網站可能包過它的 setter；腳本的備援要繞過它，用原生的那一個）
    get value() { return this._value; }
    set value(v) { rec.pageSets.push(String(v)); this._value = String(v); this.selectionStart = this.selectionEnd = this._value.length; }
    get maxLength() {
      const v = this.attrs.maxlength;
      return v !== undefined && /^\d+$/.test(v) ? Number(v) : -1;
    }
    get type() {
      if (this.tagName === 'TEXTAREA') return 'textarea';
      const t = String(this.attrs.type || '').toLowerCase();
      return KNOWN_TYPES.includes(t) ? t : 'text';
    }
    get children() { return this.childNodes.filter((n) => n.nodeType === 1); }
    get id() { return this.attrs.id || ''; }
    set id(v) { this.attrs.id = String(v); }
    get className() { return this.classList.toString(); }
    set className(v) { this.classList.set = new Set(String(v).split(/\s+/).filter(Boolean)); }
    setAttribute(k, v) { if (k === 'class') this.className = v; else this.attrs[k] = String(v); }
    getAttribute(k) {
      if (k === 'class') return this.classList.set.size ? this.className : null;
      return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null;
    }
    removeAttribute(k) { delete this.attrs[k]; }
    get isContentEditable() {
      let n = this;
      while (n && n.nodeType === 1) {
        const v = n.attrs.contenteditable;
        if (v !== undefined) return v.toLowerCase() !== 'false';
        n = n.parentNode;
      }
      return false;
    }
    appendChild(c) {
      if (c.parentNode) c.parentNode.removeChild(c);
      this.childNodes.push(c);
      c.parentNode = this;
      notify({ type: 'childList', target: this, addedNodes: [c], removedNodes: [] });
      return c;
    }
    removeChild(c) {
      const i = this.childNodes.indexOf(c);
      if (i !== -1) {
        this.childNodes.splice(i, 1);
        c.parentNode = null;
        notify({ type: 'childList', target: this, addedNodes: [], removedNodes: [c] });
      }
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
      r.mode = opts.mode;
      r.activeElement = null;
      this.shadowRoot = opts.mode === 'open' ? r : null;
      this._shadow = r;
      return r;
    }
    setSelectionRange(a, b) {
      rec.ranges.push([a, b]);
      this.selectionStart = a;
      this.selectionEnd = b;
    }
    getBoundingClientRect() { return { ...this.rect }; }
    focus(opts) { rec.focusCalls.push(opts); }
    matches(sel) {
      const m = sel.match(/^([a-z0-9]+)?(?:#([\w-]+))?((?:\.[\w-]+)*)(?:\[([\w-]+)(?:="([^"]*)")?\])?$/i);
      if (!m) throw new Error(`假 DOM 不支援的選擇器：${sel}`);
      if (m[1] && this.tagName !== m[1].toUpperCase()) return false;
      if (m[2] && this.id !== m[2]) return false;
      for (const c of (m[3] || '').split('.').filter(Boolean)) if (!this.classList.contains(c)) return false;
      if (m[4]) {
        const v = this.getAttribute(m[4]);
        if (v === null || (m[5] !== undefined && v.toLowerCase() !== m[5].toLowerCase())) return false;
      }
      return true;
    }
    *descendants() {
      for (const c of this.childNodes) if (c.nodeType === 1) { yield c; yield* c.descendants(); }
    }
    // 支援「A B」後代選擇器（字幕模組用到）
    querySelectorAll(sel) {
      const out = [];
      for (const group of sel.split(',').map((s) => s.trim())) {
        const parts = group.split(/\s+/);
        for (const el of this.descendants()) {
          if (out.includes(el) || !el.matches(parts[parts.length - 1])) continue;
          let k = parts.length - 2;
          let n = el.parentNode;
          while (k >= 0 && n && n.matches) { if (n.matches(parts[k])) k--; n = n.parentNode; }
          if (k < 0) out.push(el);
        }
      }
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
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
    querySelector: (s) => html.querySelector(s),
    querySelectorAll: (s) => html.querySelectorAll(s),
  });
  let win = null;
  // 事件傳遞：路徑＝目標 → 祖先（shadow root 之後接宿主）→ document → window；closed shadow root 裡的節點對外看不到（路徑從宿主開始）。
  // e.target 照真的重定向成最外層的 shadow 宿主（window 捕獲階段看到的就是它）
  function pathOf(target) {
    const p = [];
    for (let n = target; n; n = n.parentNode || n.host || null) p.push(n);
    if (p[p.length - 1] === html) p.push(document);
    if (p[p.length - 1] === document && win) p.push(win);
    let cut = 0;
    for (let i = 0; i < p.length; i++) if (p[i].nodeType === 11 && p[i].mode === 'closed') cut = i + 1;
    return p.slice(cut);
  }
  function retarget(target) {
    let t = target;
    for (let n = target; n; n = n.parentNode || n.host || null) if (n.nodeType === 11) t = n.host;
    return t;
  }
  // 監聽一律照完整路徑呼叫（closed shadow root 裡自己的監聽照樣收得到）；composedPath() 回外面看得到的那一段
  function fire(target, type, init = {}) {
    const full = [];
    for (let n = target; n; n = n.parentNode || n.host || null) full.push(n);
    if (full[full.length - 1] === html) full.push(document);
    if (full[full.length - 1] === document && win) full.push(win);
    const seen = pathOf(target);
    const ev = {
      type, isTrusted: true, ...init, target: retarget(target), defaultPrevented: false,
      preventDefault() { this.defaultPrevented = true; },
      composedPath: () => seen.slice(),
    };
    for (let i = full.length - 1; i >= 0; i--) for (const l of [...full[i].ls]) if (l.type === type && l.capture) l.fn(ev);
    const bubble = init.bubbles === false ? full.slice(0, 1) : full;
    for (const n of bubble) for (const l of [...n.ls]) if (l.type === type && !l.capture) l.fn(ev);
    return ev;
  }
  return { El, Text, html, head, body, document, fire, setWin: (w) => { win = w; }, setHook: (fn) => { hook = fn; } };
}

function builder(dom) {
  return function h(tag, attrs, ...kids) {
    const el = new dom.El(tag);
    for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
    for (const k of kids.flat()) el.appendChild(typeof k === 'string' ? new dom.Text(k) : k);
    return el;
  };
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
  for (let i = 0; i < rounds; i++) {
    await flush();
    env.clock.runTimers(250);
  }
}

// ---------------------------------------------------------------------------
// 假環境
// ---------------------------------------------------------------------------

const GM_PARAMS = ['GM_xmlhttpRequest', 'GM_getValue', 'GM_setValue', 'GM_registerMenuCommand', 'GM_info', 'unsafeWindow', '__IMT_LOADER__'];

function fieldsPage(h, dom) {
  dom.html.setAttribute('lang', 'zh-Hant');
  dom.body.appendChild(h('main', {},
    h('p', { id: 'p1' }, '一段文字'),
    h('input', { id: 'in' }),
    h('input', { id: 'search', type: 'search' }),
    h('input', { id: 'txt', type: 'text' }),
    h('textarea', { id: 'ta' }),
    h('input', { id: 'other' }),
    h('button', { id: 'btn' }, 'OK'),
    h('input', { id: 'pw', type: 'password' }),
    h('input', { id: 'email', type: 'email' }),
    h('input', { id: 'num', type: 'number' }),
    h('input', { id: 'tel', type: 'tel' }),
    h('input', { id: 'url', type: 'url' }),
    h('input', { id: 'ro', readonly: '' }),
    h('input', { id: 'dis', disabled: '' }),
    h('input', { id: 'ac-pw', autocomplete: 'current-password' }),
    h('input', { id: 'ac-cc', autocomplete: 'cc-number' }),
    h('input', { id: 'ac-otp', autocomplete: 'one-time-code' }),
    h('div', { id: 'ce', contenteditable: 'true' }, '可編輯'),
  ));
}

// execMode：'ok'（插入、派 input、回 true）｜'truncate'（網站 maxlength：只插入前 5 個字）｜'false'（不動、回 false）｜
// 'throw'｜'false-changed'（回 false、值被悄悄改掉、沒有 input 事件）｜'false-edited'（回 false、但有插入且派了 input）
function makeEnv({ href = 'https://example.com/chat', gmStore = {}, page = fieldsPage, iframe = false, execMode = 'ok', pageFetch } = {}) {
  const rec = { dispatched: [], pageSets: [], nativeSets: [], ranges: [], focusCalls: [], execCalls: [] };
  const dom = makeDom(rec);
  const h = builder(dom);
  if (page) page(h, dom);
  const clock = makeClock();
  const logs = [];
  const requests = [];
  const reads = {};
  const u = new URL(href);
  const loc = { href, origin: u.origin, protocol: u.protocol, hostname: u.hostname, pathname: u.pathname, search: u.search };
  const env = { execMode };
  const win = makeTarget({ fetch: pageFetch, innerHeight: 800, innerWidth: 1200 });
  win.top = iframe ? {} : win;
  win.self = win;
  win.open = () => null;
  win.getSelection = () => ({ isCollapsed: true, rangeCount: 0, toString: () => '' });
  dom.setWin(win);
  // MutationObserver：只做字幕模組偵測播放器開關需要的部分（class 變動、子節點增減）
  const mos = [];
  const isInside = (n, root) => { while (n) { if (n === root) return true; n = n.parentNode || n.host || null; } return false; };
  class MO {
    constructor(cb) { this.cb = cb; this.targets = []; mos.push(this); }
    observe(target, opts) { this.targets.push({ target, opts }); }
    disconnect() { this.targets = []; }
  }
  dom.setHook((r) => {
    for (const o of mos) {
      for (const { target, opts } of o.targets) {
        if (!(r.target === target || (opts.subtree && isInside(r.target, target)))) continue;
        if (r.type === 'childList' && !opts.childList) continue;
        if (r.type === 'attributes' && (!opts.attributes || (opts.attributeFilter && !opts.attributeFilter.includes(r.attributeName)))) continue;
        queueMicrotask(() => { if (o.targets.length) o.cb([r]); });
        break;
      }
    }
  });
  const deepActive = () => {
    let a = dom.document.activeElement;
    while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
    return a;
  };
  dom.document.execCommand = (cmd, ui, value) => {
    const el = deepActive();
    rec.execCalls.push({ cmd, ui, value, start: el && el.selectionStart, end: el && el.selectionEnd });
    if (cmd !== 'insertText') return false;
    const mode = env.execMode;
    if (mode === 'throw') throw new Error('不支援');
    if (mode === 'false') return false;
    if (mode === 'false-changed') { el._value = 'site changed it'; return false; }
    const ins = mode === 'truncate' ? String(value).slice(0, 5) : String(value);
    el._value = el._value.slice(0, el.selectionStart) + ins + el._value.slice(el.selectionEnd);
    el.selectionStart = el.selectionEnd = el.selectionStart + ins.length;
    dom.fire(el, 'input', { inputType: 'insertText' });
    return mode !== 'false-edited';
  };
  // 原生 value setter（document-start 時被腳本留住的那一個）
  function HTMLInputElement() {}
  function HTMLTextAreaElement() {}
  const nativeDesc = {
    get() { return this._value; },
    set(v) { rec.nativeSets.push({ id: this.id, v: String(v) }); this._value = String(v); this.selectionStart = this.selectionEnd = this._value.length; },
    configurable: true,
  };
  Object.defineProperty(HTMLInputElement.prototype, 'value', nativeDesc);
  Object.defineProperty(HTMLTextAreaElement.prototype, 'value', nativeDesc);
  class FakeEvent {
    constructor(type, init = {}) { this.type = type; this.bubbles = !!init.bubbles; this.composed = !!init.composed; }
  }
  const ctx = {
    console: { info: (...a) => logs.push(a), log: () => {}, warn: () => {}, error: () => {} },
    performance, URL, Response, TextDecoder, TextEncoder, Promise, Math, JSON, WeakSet, Set, Map, Number,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    MutationObserver: MO,
    IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} },
    ResizeObserver: class { observe() {} disconnect() {} },
    Element: dom.El,
    HTMLInputElement,
    HTMLTextAreaElement,
    Event: FakeEvent,
    getComputedStyle: () => ({ display: 'block', visibility: 'visible', contentVisibility: 'visible', fontSize: '16px', lineHeight: '24px' }),
    location: loc,
    navigator: { language: 'en-US' },
    document: dom.document,
    window: win,
    fetch: pageFetch,
    queueMicrotask,
  };
  const gm = {
    GM_getValue: (k, d) => { reads[k] = (reads[k] || 0) + 1; return k in gmStore ? gmStore[k] : d; },
    GM_setValue: (k, v) => { gmStore[k] = v; },
    GM_registerMenuCommand: () => {},
    GM_xmlhttpRequest: (opts) => {
      const r = { opts, path: new URL(opts.url).pathname, aborted: false, replied: false, body: opts.data ? JSON.parse(opts.data) : undefined };
      const ctl = { abort: () => { r.aborted = true; if (opts.onabort) opts.onabort({}); } };
      if (r.path === '/userscript/latest') return ctl;
      requests.push(r);
      return ctl;
    },
  };
  vm.createContext(ctx);
  const run = vm.runInContext(`(function (${GM_PARAMS.join(', ')}) {\n${SOURCE}\n})`, ctx, { filename: 'translate.user.js' });
  run(gm.GM_xmlhttpRequest, gm.GM_getValue, gm.GM_setValue, gm.GM_registerMenuCommand, undefined, win, undefined);
  const diags = () => logs.filter((a) => a[0] === '[imt-lite:diag]').map((a) => ({ event: a[2], data: JSON.parse(a[3]) }));
  const by = (e) => diags().filter((d) => d.event === e).map((d) => d.data);
  return Object.assign(env, { ctx, win, dom, h, clock, logs, by, diags, requests, reads, gmStore, loc, rec });
}

function reply(r, status, json) {
  r.replied = true;
  r.opts.onload({ status, responseText: JSON.stringify(json), responseHeaders: '' });
}

const byId = (env, id) => env.dom.document.getElementById(id);
const live = (env, p) => env.requests.filter((r) => r.path === p && !r.replied && !r.aborted);
const lastLive = (env, p) => { const l = live(env, p); return l[l.length - 1]; };
const inputReqs = (env) => env.requests.filter((r) => r.path === INPUT_PATH);
const settingsReqs = (env) => env.requests.filter((r) => r.path === '/api/settings');

const SETTINGS = (patch = {}) => ({
  settings: {
    token: SECRET,
    general: { targetLang: 'zh-TW', uiLang: 'en', displayMode: 'dual', disabledSites: [], ...(patch.general || {}) },
    concurrency: 2,
    timeouts: { webpage: 60, selection: 30, input: 30, subtitles: 180, image: 120, live: 60, ...(patch.timeouts || {}) },
    webpage: { scope: 'main', continuous: true, autoTranslate: false, minChars: 2, immediateChars: 4999, translateToBottom: false },
    floatingBall: { enabled: true, side: 'right', opacity: 85, hiddenSites: [] },
    selection: { enabled: true, trigger: 'click', blockedSites: [], translateSameLang: false },
    ...(patch.noInput ? {} : { input: { enabled: true, targetLang: 'en', triggerSpaces: true, shortcut: 'Alt+I', blockedSites: [], ...(patch.input || {}) } }),
  },
  meta: {},
});
const cacheOf = (patch) => JSON.stringify(us.settingsCacheFrom(SETTINGS(patch).settings));
const paired = (extra = {}) => ({ serverOrigin: ORIGIN, token: SECRET, uiLang: 'en', ...extra });
const known = (patch, extra = {}) => paired({ settingsCache: cacheOf(patch), ...extra });

// 使用者把焦點放到欄位、打好字（游標在結尾）
function focusType(env, el, text) {
  env.dom.document.activeElement = el;
  env.dom.fire(el, 'focusin');
  el._value = text;
  el.selectionStart = el.selectionEnd = text.length;
}

// 按一個鍵：keydown 沒被攔、而且是會打字的鍵（insert）→ 照瀏覽器的預設動作插入字並派 input
let stamp = 1000;
function press(env, el, init, insert) {
  const ev = env.dom.fire(el, 'keydown', { key: '', code: '', altKey: false, ctrlKey: false, shiftKey: false, metaKey: false, repeat: false, isComposing: false, timeStamp: (stamp += 50), ...init });
  if (insert !== undefined && !ev.defaultPrevented && el._value !== undefined) {
    el._value = el._value.slice(0, el.selectionStart) + insert + el._value.slice(el.selectionEnd);
    el.selectionStart = el.selectionEnd = el.selectionStart + insert.length;
    env.dom.fire(el, 'input', { inputType: 'insertText' });
  }
  return ev;
}
const SPACE = { key: ' ', code: 'Space' };
function space(env, el, init = {}) { return press(env, el, { ...SPACE, ...init }, init.noInsert ? undefined : ' '); }
// 三下空白（相隔 50ms），回傳三個 keydown 事件
function spaces3(env, el, init = {}) { return [space(env, el, init), space(env, el, init), space(env, el, init)]; }
function altI(env, el, init = {}) { return press(env, el, { key: 'i', code: 'KeyI', altKey: true, ...init }); }

// 觸發後到送出：延一拍 → 回設定 → 回傳送出的那筆 POST
async function toPost(env, settings = SETTINGS()) {
  await settle(env);
  const s = lastLive(env, '/api/settings');
  assert.ok(s, '觸發後要先讀設定');
  reply(s, 200, settings);
  await settle(env);
  return lastLive(env, INPUT_PATH);
}

const host = (env) => env.dom.document.getElementById(HOST_ID);
const tipEl = (env) => host(env)._shadow.children.find((c) => c.classList.contains('tip'));
const tipShown = (env) => !!host(env) && tipEl(env).classList.contains('show');
const tipText = (env) => tipEl(env).children.find((c) => c.classList.contains('msg')).textContent;
const undoBtn = (env) => tipEl(env).children.find((c) => c.tagName === 'BUTTON');
const undoShown = (env) => tipShown(env) && undoBtn(env).classList.contains('show');
const T = (key) => us.t(key, 'en');

function noLeak(env, ...secrets) {
  const all = JSON.stringify(env.logs);
  for (const s of [SECRET, ...secrets]) assert.ok(!all.includes(s), `console 洩漏：${String(s).slice(0, 20)}…`);
}

function cleanRun(env) {
  assert.deepEqual(env.by('inp-error'), [], '輸入框翻譯沒有出錯');
  assert.deepEqual(env.by('sel-error'), []);
  assert.deepEqual(env.by('web-error'), []);
}

// ===========================================================================

test('閒置：從 bootLoader 進入，輸入框模組有啟動、聽事件；0 請求、通行碼讀 0 次、沒有計時器、沒有掛宿主；平常打字（含兩下空白）也一樣', async () => {
  const env = makeEnv({ gmStore: known() });
  assert.deepEqual(env.by('inp-init'), [{ known: true, reason: null }]);
  for (const t of ['keydown', 'compositionstart', 'compositionend', 'focusin', 'pointerdown']) assert.ok(env.win.ls.some((l) => l.type === t && l.capture), t);
  assert.equal(host(env), null);
  await settle(env);
  assert.equal(env.requests.length, 0);
  assert.equal(env.reads.token || 0, 0);
  assert.equal(env.clock.timers.size, 0);
  const el = byId(env, 'in');
  focusType(env, el, 'hello');
  for (const k of 'abc') press(env, el, { key: k, code: `Key${k.toUpperCase()}` }, k);
  space(env, el);
  press(env, el, { key: 'x', code: 'KeyX' }, 'x');
  space(env, el);
  space(env, el);
  await settle(env);
  assert.equal(el.value, 'helloabc x  ');
  assert.equal(env.requests.length, 0);
  assert.equal(env.reads.token || 0, 0);
  assert.equal(env.clock.timers.size, 0);
  assert.equal(host(env), null);
  assert.deepEqual(env.by('inp-trigger'), []);
  cleanRun(env);
});

test('設定頁與 iframe：不啟動輸入框模組', () => {
  const s = makeEnv({ href: 'http://127.0.0.1:9123/settings', gmStore: paired(), page: null });
  assert.deepEqual(s.by('inp-init'), []);
  const f = makeEnv({ gmStore: known(), iframe: true });
  assert.deepEqual(f.by('inp-init'), []);
});

test('三下空白：第三下 preventDefault、讀設定再送輸入框的文字（目標語言用 input.targetLang）；主路徑寫回：選取整段＋insertText、提示「按 Ctrl+Z 復原」約 2 秒', async () => {
  const env = makeEnv({ gmStore: known() });
  const el = byId(env, 'in');
  focusType(env, el, '你好嗎');
  const evs = spaces3(env, el);
  assert.deepEqual(evs.map((e) => e.defaultPrevented), [false, false, true], '只攔第三下');
  assert.equal(el.value, '你好嗎  ', '前兩下照常打進去');
  assert.equal(env.requests.length, 0, '延一拍之前不發請求');
  const post = await toPost(env, SETTINGS({ general: { targetLang: 'ja' }, input: { targetLang: 'ko' } }));
  assert.ok(post);
  assert.deepEqual(post.body, { text: '你好嗎', targetLang: 'ko' }, '只送要翻的文字與 input.targetLang（不是 general.targetLang）');
  assert.equal(Object.getPrototypeOf(post.opts.headers), null, '標頭是無原型物件');
  assert.equal(Object.getPrototypeOf(post.opts), null, '選項是無原型物件');
  assert.equal(post.opts.headers['X-Token'], SECRET);
  assert.equal(post.opts.timeout, 45000, '等待上限＝timeouts.input＋15 秒');
  assert.equal(post.opts.anonymous, true);
  assert.ok(tipShown(env));
  assert.equal(tipText(env), T('inpLoading'));
  reply(post, 200, { translation: 'How are you?', sameLang: false });
  assert.equal(el.value, 'How are you?', '尾端空白一起換掉');
  assert.deepEqual(env.rec.ranges.pop(), [0, '你好嗎  '.length]);
  assert.deepEqual(env.rec.execCalls.map((c) => [c.cmd, c.ui, c.value]), [['insertText', false, 'How are you?']]);
  assert.deepEqual(env.rec.nativeSets, [], '主路徑不用原生 setter');
  assert.deepEqual(env.rec.dispatched, [], '主路徑不自己派事件');
  assert.deepEqual(env.rec.focusCalls, [], '不呼叫 focus() 搶焦點');
  assert.equal(tipText(env), T('inpDone'));
  assert.ok(!undoShown(env), '主路徑沒有復原鈕（用原生 Ctrl+Z）');
  assert.deepEqual(env.by('inp-write'), [{ via: 'insertText', ok: true, exact: true }]);
  // 原生 Ctrl+Z 不攔
  const z = press(env, el, { key: 'z', code: 'KeyZ', ctrlKey: true });
  assert.equal(z.defaultPrevented, false);
  env.clock.runTimers(2000);
  assert.ok(!tipShown(env), '約 2 秒後提示自己收掉');
  assert.equal(env.clock.timers.size, 0);
  assert.equal(el.count('input'), 0, '等待期間的 input 監聽已拆掉');
  noLeak(env, '你好嗎', 'How are you?');
  cleanRun(env);
});

test('Alt+I：合格的輸入框裡 preventDefault 並觸發（游標不必在結尾）；焦點不在輸入框、AltGr、Alt+Shift+I 不攔；換成 Alt+K 時 Alt+I 不攔', async () => {
  const env = makeEnv({ gmStore: known() });
  const el = byId(env, 'ta');
  focusType(env, el, '第一行\n第二行');
  el.selectionStart = el.selectionEnd = 2;
  const ev = altI(env, el);
  assert.equal(ev.defaultPrevented, true, '不讓瀏覽器打出 i');
  const post = await toPost(env);
  assert.deepEqual(post.body, { text: '第一行\n第二行', targetLang: 'en' });
  reply(post, 200, { translation: 'Line one\nLine two', sameLang: false });
  assert.equal(el.value, 'Line one\nLine two');
  assert.equal(env.by('inp-trigger')[0].source, 'shortcut');

  // 焦點不在輸入框（按鈕、段落、body）：不攔、不送
  const env2 = makeEnv({ gmStore: known() });
  for (const id of ['btn', 'p1']) {
    env2.dom.document.activeElement = byId(env2, id);
    assert.equal(altI(env2, byId(env2, id)).defaultPrevented, false, id);
  }
  // AltGr（Ctrl+Alt）、Alt+Shift+I：不是 Alt+I
  const el2 = byId(env2, 'in');
  focusType(env2, el2, '你好');
  assert.equal(altI(env2, el2, { ctrlKey: true }).defaultPrevented, false);
  assert.equal(altI(env2, el2, { shiftKey: true }).defaultPrevented, false);
  assert.equal(altI(env2, el2, { repeat: true }).defaultPrevented, false, '按住的自動重複不算');
  await settle(env2);
  assert.equal(env2.requests.length, 0);

  // 設定改成 Alt+K：Alt+I 不攔；Alt+K 攔
  const env3 = makeEnv({ gmStore: known({ input: { shortcut: 'Alt+K' } }) });
  const el3 = byId(env3, 'in');
  focusType(env3, el3, '你好');
  assert.equal(altI(env3, el3).defaultPrevented, false);
  assert.equal(press(env3, el3, { key: 'k', code: 'KeyK', altKey: true }).defaultPrevented, true);
  const p3 = await toPost(env3, SETTINGS({ input: { shortcut: 'Alt+K' } }));
  assert.ok(p3);
  cleanRun(env3);
});

test('只收真按鍵：isTrusted=false 的三下空白與 Alt+I 一律忽略（不攔、不送、不排計時器）', async () => {
  const env = makeEnv({ gmStore: known() });
  const el = byId(env, 'in');
  focusType(env, el, '你好');
  const evs = spaces3(env, el, { isTrusted: false });
  assert.ok(evs.every((e) => !e.defaultPrevented));
  assert.equal(altI(env, el, { isTrusted: false }).defaultPrevented, false);
  // 假的空白也不算進真的連按
  space(env, el);
  space(env, el, { isTrusted: false });
  space(env, el);
  await settle(env);
  assert.equal(env.requests.length, 0);
  assert.equal(env.clock.timers.size, 0);
  assert.deepEqual(env.by('inp-trigger'), []);
});

test('輸入法（修訂 2）：isComposing 或 compositionstart～end 之間的空白不算並歸零；keyCode 229 但沒在組字的空白照算', async () => {
  const env = makeEnv({ gmStore: known() });
  const el = byId(env, 'in');
  focusType(env, el, '你好');
  space(env, el);
  space(env, el);
  space(env, el, { isComposing: true, noInsert: true });
  space(env, el);
  await settle(env);
  assert.deepEqual(env.by('inp-trigger'), [], '組字中的那一下把次數歸零');
  // compositionstart～compositionend 之間（isComposing 沒設的瀏覽器）
  env.dom.fire(el, 'compositionstart');
  const mid = spaces3(env, el, { noInsert: true });
  assert.ok(mid.every((e) => !e.defaultPrevented));
  env.dom.fire(el, 'compositionend');
  await settle(env);
  assert.deepEqual(env.by('inp-trigger'), []);
  // 輸入法開著但沒在組字：keyCode 229 的空白照樣算
  el._value = '你好';
  el.selectionStart = el.selectionEnd = 2;
  const evs = spaces3(env, el, { keyCode: 229, which: 229 });
  assert.equal(evs[2].defaultPrevented, true, '229 不排除');
  assert.ok(await toPost(env));
  // 組字中的 Alt+I 也不觸發
  const env2 = makeEnv({ gmStore: known() });
  const el2 = byId(env2, 'in');
  focusType(env2, el2, '你好');
  assert.equal(altI(env2, el2, { isComposing: true }).defaultPrevented, false);
});

test('三下空白的節奏：相隔超過 300ms 不算、中間按別的鍵或點滑鼠歸零、按住重複不算、有修飾鍵不算、游標不在結尾不算、換了欄位重算', async () => {
  const env = makeEnv({ gmStore: known() });
  const el = byId(env, 'in');
  focusType(env, el, '你好');
  space(env, el, { timeStamp: 10000 });
  space(env, el, { timeStamp: 10200 });
  space(env, el, { timeStamp: 10501 });
  assert.deepEqual(env.by('inp-trigger'), [], '第三下距第二下 301ms');
  space(env, el, { timeStamp: 10700 });
  assert.equal(space(env, el, { timeStamp: 10900 }).defaultPrevented, true, '從 10501 起算連三下（相隔 ≤300ms）');
  await settle(env);
  reply(lastLive(env, '/api/settings'), 200, SETTINGS({ input: { enabled: false } }));   // 結束這一輪
  const cases = [
    ['別的鍵', () => press(env, el, { key: 'a', code: 'KeyA' }, 'a')],
    ['點滑鼠', () => env.dom.fire(el, 'pointerdown')],
    ['重複', () => space(env, el, { repeat: true })],
    ['Shift', () => space(env, el, { shiftKey: true })],
  ];
  for (const [name, between] of cases) {
    el._value = '你好';
    el.selectionStart = el.selectionEnd = 2;
    space(env, el);
    space(env, el);
    between();
    const ev = space(env, el);
    assert.equal(ev.defaultPrevented, false, name);
  }
  // 游標不在結尾（後面還有字）
  el._value = '你好世界';
  el.selectionStart = el.selectionEnd = 2;
  const mid = spaces3(env, el);
  assert.ok(mid.every((e) => !e.defaultPrevented), '游標在中間');
  // 換了欄位：重算
  const other = byId(env, 'other');
  el._value = '你好';
  el.selectionStart = el.selectionEnd = 2;
  space(env, el);
  space(env, el);
  focusType(env, other, '早安');
  assert.equal(space(env, other).defaultPrevented, false);
  await settle(env);
  assert.equal(inputReqs(env).length, 0);
});

test('攔按鍵前先看快照（修訂 9）：功能關、全站停用、輸入框停用、三下空白關、快捷鍵 off → 不攔、不送、不提示', async () => {
  const cases = [
    ['功能關', { input: { enabled: false } }, 'spaces', 'off'],
    ['功能關（快捷鍵）', { input: { enabled: false } }, 'shortcut', 'off'],
    ['全站停用', { general: { disabledSites: ['example.com'] } }, 'spaces', 'site-disabled'],
    ['輸入框停用', { input: { blockedSites: ['example.com'] } }, 'shortcut', 'site-blocked'],
    ['三下空白關', { input: { triggerSpaces: false } }, 'spaces', 'trigger-off'],
    ['快捷鍵 off', { input: { shortcut: 'off' } }, 'shortcut', null],
  ];
  for (const [name, patch, how, reason] of cases) {
    const env = makeEnv({ gmStore: known(patch) });
    const el = byId(env, 'in');
    focusType(env, el, '你好');
    const ev = how === 'spaces' ? spaces3(env, el)[2] : altI(env, el);
    assert.equal(ev.defaultPrevented, false, `${name}：不攔`);
    await settle(env);
    assert.equal(env.requests.length, 0, `${name}：不請求`);
    assert.equal(host(env), null, `${name}：不提示`);
    assert.equal(env.clock.timers.size, 0, `${name}：不排計時器`);
    if (reason) assert.equal(env.by('inp-skip').pop().reason, reason, name);
  }
  // 三下空白關著時快捷鍵照用；快捷鍵 off 時三下空白照用
  const env = makeEnv({ gmStore: known({ input: { triggerSpaces: false } }) });
  const el = byId(env, 'in');
  focusType(env, el, '你好');
  assert.equal(altI(env, el).defaultPrevented, true);
  const env2 = makeEnv({ gmStore: known({ input: { shortcut: 'off' } }) });
  const el2 = byId(env2, 'in');
  focusType(env2, el2, '你好');
  assert.equal(spaces3(env2, el2)[2].defaultPrevented, true);
});

test('快照不知道（從沒讀過設定／舊版腳本寫的快照）→ 不攔按鍵，但照樣讀設定、允許就送；之後快照有了 input 就會攔', async () => {
  for (const store of [paired(), paired({ settingsCache: JSON.stringify({ ...JSON.parse(cacheOf()), input: undefined }) })]) {
    const env = makeEnv({ gmStore: store });
    assert.equal(env.by('inp-init')[0].known, false);
    const el = byId(env, 'in');
    focusType(env, el, '你好');
    const evs = spaces3(env, el);
    assert.equal(evs[2].defaultPrevented, false, '不攔：第三下空白照常打進去');
    assert.equal(el.value, '你好   ');
    const post = await toPost(env);
    assert.ok(post, '照樣送');
    assert.deepEqual(post.body, { text: '你好', targetLang: 'en' });
    reply(post, 200, { translation: 'Hello', sameLang: false });
    assert.equal(el.value, 'Hello');
    assert.deepEqual(JSON.parse(env.gmStore.settingsCache).input, SETTINGS().settings.input, '快照補上 input');
    // 下一次：快照知道了 → 攔
    el._value = '早安';
    el.selectionStart = el.selectionEnd = 2;
    assert.equal(spaces3(env, el)[2].defaultPrevented, true);
    cleanRun(env);
  }
  // 從沒配對過、也沒有快照：不攔、不提示（不在每個網站跳「還沒配對」）
  const env = makeEnv({ gmStore: {} });
  const el = byId(env, 'in');
  focusType(env, el, '你好');
  assert.equal(spaces3(env, el)[2].defaultPrevented, false);
  await settle(env);
  assert.equal(env.requests.length, 0);
  assert.equal(host(env), null);
  // 快照知道、但通行碼不見了：提示要配對
  const env2 = makeEnv({ gmStore: { serverOrigin: ORIGIN, settingsCache: cacheOf() } });
  const el2 = byId(env2, 'in');
  focusType(env2, el2, '你好');
  assert.equal(spaces3(env2, el2)[2].defaultPrevented, true);
  await settle(env2);
  assert.equal(env2.requests.length, 0);
  assert.equal(tipText(env2), T('notPaired'));
});

test('送出前用最新設定再核對：舊伺服器（沒有 input）→ 靜靜結束；快照說開但最新已關、網站剛被擋、快捷鍵剛換掉 → 不送、不提示', async () => {
  const cases = [
    ['舊伺服器', SETTINGS({ noInput: true }), 'no-input'],
    ['最新已關', SETTINGS({ input: { enabled: false } }), 'off'],
    ['網站剛被擋', SETTINGS({ input: { blockedSites: ['example.com'] } }), 'site-blocked'],
    ['三下空白剛關', SETTINGS({ input: { triggerSpaces: false } }), 'trigger-off'],
  ];
  for (const [name, settings, reason] of cases) {
    const env = makeEnv({ gmStore: known() });
    const el = byId(env, 'in');
    focusType(env, el, '你好');
    assert.equal(spaces3(env, el)[2].defaultPrevented, true, `${name}：快照說開 → 攔`);
    const post = await toPost(env, settings);
    assert.equal(post, undefined, `${name}：不送`);
    assert.equal(inputReqs(env).length, 0);
    assert.ok(!host(env) || !tipShown(env), `${name}：不提示`);
    assert.equal(env.by('inp-settings').pop().reason, reason, name);
    assert.equal(el.value, '你好  ', `${name}：不動原文`);
    assert.equal(el.count('input'), 0, `${name}：監聽已拆`);
  }
  // 舊伺服器：快照記下 input:null（下次仍當成不知道：不攔）
  const env = makeEnv({ gmStore: known() });
  const el = byId(env, 'in');
  focusType(env, el, '你好');
  spaces3(env, el);
  await toPost(env, SETTINGS({ noInput: true }));
  assert.equal(JSON.parse(env.gmStore.settingsCache).input, null);
  el._value = '早安';
  el.selectionStart = el.selectionEnd = 2;
  assert.equal(spaces3(env, el)[2].defaultPrevented, false);
  // 快捷鍵在等待設定時被改成別組：不送
  const env2 = makeEnv({ gmStore: known() });
  const el2 = byId(env2, 'in');
  focusType(env2, el2, '你好');
  altI(env2, el2);
  assert.equal(await toPost(env2, SETTINGS({ input: { shortcut: 'Alt+U' } })), undefined);
  assert.equal(env2.by('inp-settings').pop().reason, 'trigger-off');
});

test('排除欄位：密碼、曾是密碼（顯示密碼後）、敏感 autocomplete、email／number／tel／url、唯讀、停用、contenteditable 都不碰；超過 2000 字提示且不送', async () => {
  const env = makeEnv({ gmStore: known() });
  for (const id of ['pw', 'email', 'num', 'tel', 'url', 'ro', 'dis', 'ac-pw', 'ac-cc', 'ac-otp', 'ce']) {
    const el = byId(env, id);
    focusType(env, el, '秘密的內容');
    const evs = spaces3(env, el);
    assert.ok(evs.every((e) => !e.defaultPrevented), `${id}：三下空白不攔`);
    assert.equal(altI(env, el).defaultPrevented, false, `${id}：Alt+I 不攔`);
  }
  // 顯示密碼：頁面載入時是 password，之後 type 改成 text
  const pw = byId(env, 'pw');
  pw.setAttribute('type', 'text');
  focusType(env, pw, 'hunter2');
  assert.equal(altI(env, pw).defaultPrevented, false, '曾是密碼框');
  // 動態加入的密碼框：聚焦時看到 type=password 就記下來
  const late = env.h('input', { id: 'late', type: 'password' });
  env.dom.body.appendChild(late);
  focusType(env, late, 'x');
  late.setAttribute('type', 'text');
  focusType(env, late, 'hunter2');
  assert.equal(altI(env, late).defaultPrevented, false, '聚焦時是密碼框');
  await settle(env);
  assert.equal(env.requests.length, 0);
  assert.equal(host(env), null);
  noLeak(env, '秘密的內容', 'hunter2');

  // search 與 type=text 照常
  for (const id of ['search', 'txt']) {
    const e2 = makeEnv({ gmStore: known() });
    const el = byId(e2, id);
    focusType(e2, el, '你好');
    assert.equal(altI(e2, el).defaultPrevented, true, id);
  }

  // 超過 2000 字：提示、不送、不動原文
  const env3 = makeEnv({ gmStore: known() });
  const long = '字'.repeat(2001);
  const el3 = byId(env3, 'in');
  focusType(env3, el3, long);
  assert.equal(altI(env3, el3).defaultPrevented, true);
  await settle(env3);
  assert.equal(env3.requests.length, 0);
  assert.equal(tipText(env3), T('inpTooLong'));
  assert.ok(tipEl(env3).classList.contains('err'));
  assert.equal(el3.value, long);
  // 空的輸入框：三下空白就是三個空白（不攔、不送）
  const env4 = makeEnv({ gmStore: known() });
  const el4 = byId(env4, 'in');
  focusType(env4, el4, '');
  assert.equal(spaces3(env4, el4)[2].defaultPrevented, false);
  assert.equal(el4.value, '   ');
  await settle(env4);
  assert.equal(env4.requests.length, 0);
});

test('composedPath（修訂 1）：open shadow root 裡的輸入框照常（焦點沿 shadow root 取）；closed shadow root 裡的拿不到、不碰', async () => {
  const env = makeEnv({ gmStore: known() });
  const box = env.h('div', { id: 'box' });
  env.dom.body.appendChild(box);
  const root = box.attachShadow({ mode: 'open' });
  const el = env.h('input', { id: 'inner' });
  root.appendChild(el);
  focusType(env, el, '你好');
  env.dom.document.activeElement = box;   // 對外的焦點是宿主
  root.activeElement = el;
  const ev = altI(env, el);
  assert.equal(ev.target, box, '假事件照真的重定向成宿主');
  assert.equal(ev.defaultPrevented, true);
  const post = await toPost(env);
  assert.deepEqual(post.body, { text: '你好', targetLang: 'en' });
  reply(post, 200, { translation: 'Hello', sameLang: false });
  assert.equal(el.value, 'Hello');

  const env2 = makeEnv({ gmStore: known() });
  const box2 = env2.h('div', { id: 'box2' });
  env2.dom.body.appendChild(box2);
  const root2 = box2.attachShadow({ mode: 'closed' });
  const el2 = env2.h('input', { id: 'inner2' });
  root2.appendChild(el2);
  focusType(env2, el2, '你好');
  env2.dom.document.activeElement = box2;
  assert.equal(altI(env2, el2).defaultPrevented, false);
  assert.ok(spaces3(env2, el2).every((e) => !e.defaultPrevented));
  await settle(env2);
  assert.equal(env2.requests.length, 0);
});

test('延一拍取值（修訂 10）：擋不住的那個空白（半形、全形）照樣翻、結果相同；這一拍內多打了別的字 → 取消、不送', async () => {
  for (const extra of [' ', '　']) {
    const env = makeEnv({ gmStore: known() });
    const el = byId(env, 'in');
    focusType(env, el, '你好');
    spaces3(env, el);
    el._value += extra;   // 輸入法處理過的按鍵：preventDefault 擋不住
    const post = await toPost(env);
    assert.deepEqual(post.body, { text: '你好', targetLang: 'en' });
    reply(post, 200, { translation: 'Hello', sameLang: false });
    assert.equal(el.value, 'Hello', `多出 ${JSON.stringify(extra)} 也一起換掉`);
    assert.deepEqual(env.rec.ranges.pop(), [0, `你好  ${extra}`.length]);
  }
  const env = makeEnv({ gmStore: known() });
  const el = byId(env, 'in');
  focusType(env, el, '你好');
  altI(env, el);
  el._value += 'x';
  await settle(env);
  assert.equal(env.requests.length, 0);
  assert.equal(tipText(env), T('inpCancelled'));
  assert.equal(env.by('inp-cancel').pop().why, 'typed');
  assert.equal(el.count('input'), 0);
});

test('等待期間的失效條件（修訂 10）：焦點移到按鈕／別的輸入框、改字後又改回、元素被移除、換頁 → 丟棄並提示「已取消」約 2 秒；游標在同一個欄位裡移動 → 照樣寫回', async () => {
  const scenarios = [
    ['焦點移到按鈕', (env) => { env.dom.document.activeElement = byId(env, 'btn'); }],
    ['焦點移到別的輸入框', (env) => { env.dom.document.activeElement = byId(env, 'other'); }],
    ['改字後又改回', (env, el) => {
      const v = el._value;
      press(env, el, { key: 'a', code: 'KeyA' }, 'a');
      el._value = v;
      env.dom.fire(el, 'input');
    }],
    ['元素被移除', (env, el) => { el.remove(); }],
    ['換頁', (env) => { env.loc.href = 'https://example.com/other'; }],
  ];
  for (const [name, change] of scenarios) {
    const env = makeEnv({ gmStore: known() });
    const el = byId(env, 'in');
    focusType(env, el, '你好');
    spaces3(env, el);
    const post = await toPost(env);
    assert.ok(post, name);
    change(env, el);
    reply(post, 200, { translation: 'Hello', sameLang: false });
    assert.notEqual(el.value, 'Hello', `${name}：不寫回`);
    assert.deepEqual(env.rec.execCalls, [], `${name}：沒有呼叫 insertText`);
    assert.deepEqual(env.rec.nativeSets, [], name);
    assert.equal(tipText(env), T('inpCancelled'), name);
    assert.equal(env.by('inp-result').pop().dropped, 'changed', name);
    assert.deepEqual(env.rec.focusCalls, [], `${name}：不搶焦點`);
    env.clock.runTimers(2000);
    assert.ok(!tipShown(env), `${name}：提示約 2 秒後收掉`);
  }
  // 讀設定期間就變了：不送
  const env = makeEnv({ gmStore: known() });
  const el = byId(env, 'in');
  focusType(env, el, '你好');
  spaces3(env, el);
  await settle(env);
  env.dom.document.activeElement = byId(env, 'btn');
  reply(lastLive(env, '/api/settings'), 200, SETTINGS());
  assert.equal(inputReqs(env).length, 0);
  assert.equal(tipText(env), T('inpCancelled'));
  // 游標移動不算
  const env2 = makeEnv({ gmStore: known() });
  const el2 = byId(env2, 'in');
  focusType(env2, el2, '前文 // 你好');
  altI(env2, el2);
  const post2 = await toPost(env2);
  el2.selectionStart = el2.selectionEnd = 1;
  reply(post2, 200, { translation: 'Hello', sameLang: false });
  assert.equal(el2.value, '前文 Hello');
});

test('// 與語言代碼（修訂 13）：只送 // 之後、前文保留；/ja 換這一次的目標語言；網址裡的 // 不分割', async () => {
  const run1 = async (text, translation, settings) => {
    const env = makeEnv({ gmStore: known() });
    const el = byId(env, 'in');
    focusType(env, el, text);
    altI(env, el);
    const post = await toPost(env, settings);
    reply(post, 200, { translation, sameLang: false });
    return { env, el, post };
  };
  let r = await run1('Thanks! // 明天見', 'See you tomorrow');
  assert.deepEqual(r.post.body, { text: '明天見', targetLang: 'en' });
  assert.equal(r.el.value, 'Thanks! See you tomorrow');
  assert.deepEqual(r.env.rec.ranges.pop(), [8, 'Thanks! // 明天見'.length]);
  assert.equal(r.env.by('inp-send')[0].split, true);
  r = await run1('Hi // 明天見 /ja', 'また明日');
  assert.deepEqual(r.post.body, { text: '明天見', targetLang: 'ja' });
  assert.equal(r.el.value, 'Hi また明日');
  assert.equal(r.env.by('inp-send')[0].langCode, true);
  r = await run1('/KO 謝謝', '감사합니다', SETTINGS({ input: { targetLang: 'ja' } }));
  assert.deepEqual(r.post.body, { text: '謝謝', targetLang: 'ko' }, '代碼優先於設定');
  r = await run1('看 https://a.com/x//y 這個', 'Look at https://a.com/x//y');
  assert.deepEqual(r.post.body, { text: '看 https://a.com/x//y 這個', targetLang: 'en' });
  // // 後面是空的：當成一般按鍵（不攔、不送）
  const env = makeEnv({ gmStore: known() });
  const el = byId(env, 'in');
  focusType(env, el, '前文 //');
  assert.equal(altI(env, el).defaultPrevented, false);
  await settle(env);
  assert.equal(env.requests.length, 0);
});

test('寫回（修訂 11）：insertText 成功但網站改寫（截短）→ 不補寫、提示欄位改了內容；回 false 且值沒變 → 原生 setter＋composed 的 input 事件；拋錯一樣；回 false 但值變了或有編輯 → 不補寫', async () => {
  const go = async (execMode, maxlength) => {
    const env = makeEnv({ gmStore: known(), execMode });
    const el = byId(env, 'in');
    if (maxlength !== undefined) el.setAttribute('maxlength', String(maxlength));
    focusType(env, el, '你好');
    spaces3(env, el);
    const post = await toPost(env);
    reply(post, 200, { translation: 'Hello there', sameLang: false });
    return { env, el };
  };
  // 網站自己改寫了結果（沒有 maxlength 可以事先知道）：尊重網站、不補寫，但不顯示一般的成功訊息
  let { env, el } = await go('truncate');
  assert.equal(el.value, 'Hello', '尊重網站的結果');
  assert.deepEqual(env.rec.nativeSets, []);
  assert.deepEqual(env.rec.dispatched, []);
  assert.equal(tipText(env), T('inpRewritten'));
  assert.notEqual(tipText(env), T('inpDone'));
  assert.deepEqual(env.by('inp-write'), [{ via: 'insertText', ok: true, exact: false }]);
  env.clock.runTimers(4000);
  assert.ok(!tipShown(env), '約 4 秒後收掉');

  // 欄位有 maxlength、譯文寫進去會超過：兩條路徑都不寫、原文一字不動
  for (const mode of ['ok', 'truncate', 'false', 'throw']) {
    ({ env, el } = await go(mode, 8));
    assert.equal(el.value, '你好  ', `${mode}：原文不動`);
    assert.deepEqual(env.rec.execCalls, [], `${mode}：沒有呼叫 insertText`);
    assert.deepEqual(env.rec.ranges, [], `${mode}：沒有改選取範圍`);
    assert.deepEqual(env.rec.nativeSets, [], `${mode}：沒有用原生 setter`);
    assert.deepEqual(env.rec.dispatched, [], mode);
    assert.equal(tipText(env), T('inpTooLongForField'), mode);
    assert.ok(tipEl(env).classList.contains('err'));
    assert.deepEqual(env.by('inp-write'), [{ via: 'none', reason: 'maxlength' }], mode);
    env.clock.runTimers(4000);
    assert.ok(!tipShown(env), `${mode}：約 4 秒後收掉`);
  }
  // 剛好等於上限（含 // 前保留的文字）：照寫
  ({ env, el } = await go('ok', 'Hello there'.length));
  assert.equal(el.value, 'Hello there');
  assert.equal(tipText(env), T('inpDone'));
  ({ env, el } = await go('false', 'Hello there'.length));
  assert.equal(el.value, 'Hello there', '備援路徑也照上限檢查（剛好等於可以寫）');

  for (const mode of ['false', 'throw']) {
    ({ env, el } = await go(mode));
    assert.equal(el.value, 'Hello there', mode);
    assert.deepEqual(env.rec.nativeSets, [{ id: 'in', v: 'Hello there' }], `${mode}：用原生 setter（不經網站包過的 setter）`);
    assert.deepEqual(env.rec.pageSets, [], mode);
    assert.equal(env.rec.dispatched.length, 1, mode);
    const d = env.rec.dispatched[0];
    assert.deepEqual([d.target, d.type, d.bubbles, d.composed, d.value], [el, 'input', true, true, 'Hello there'], mode);
    assert.equal(tipText(env), T('inpDoneUndo'));
    assert.ok(undoShown(env), `${mode}：提示帶復原鈕`);
    assert.deepEqual(env.by('inp-write'), [{ via: 'setter' }]);
  }

  ({ env, el } = await go('false-changed'));
  assert.equal(el.value, 'site changed it');
  assert.deepEqual(env.rec.nativeSets, []);
  assert.deepEqual(env.rec.dispatched, []);
  assert.deepEqual(env.by('inp-write'), [{ via: 'none' }]);

  ({ env, el } = await go('false-edited'));
  assert.equal(el.value, 'Hello there');
  assert.deepEqual(env.rec.nativeSets, [], '編輯次數增加＝網站已收到：不補寫');
  assert.deepEqual(env.by('inp-write'), [{ via: 'insertText', ok: false, exact: true }]);
  cleanRun(env);
});

test('復原（修訂 4）：備援寫回後 10 秒內、值還是譯文 → Ctrl+Z／Cmd+Z 攔下來復原、「復原」鈕也行；超過 10 秒、值被改過、別的欄位 → 不攔；Esc 不做事', async () => {
  const go = async () => {
    const env = makeEnv({ gmStore: known(), execMode: 'false' });
    const el = byId(env, 'in');
    focusType(env, el, '你好 // 世界');
    spaces3(env, el);
    const post = await toPost(env);
    reply(post, 200, { translation: 'world', sameLang: false });
    assert.equal(el.value, '你好 world');
    return { env, el };
  };
  let { env, el } = await go();
  assert.equal(press(env, el, { key: 'Escape', code: 'Escape' }).defaultPrevented, false, 'Esc 不復原');
  assert.equal(el.value, '你好 world');
  assert.equal(press(env, byId(env, 'other'), { key: 'z', code: 'KeyZ', ctrlKey: true }).defaultPrevented, false, '別的欄位');
  assert.equal(press(env, el, { key: 'Z', code: 'KeyZ', ctrlKey: true, shiftKey: true }).defaultPrevented, false, 'Ctrl+Shift+Z（重做）不攔');
  const z = press(env, el, { key: 'z', code: 'KeyZ', ctrlKey: true });
  assert.equal(z.defaultPrevented, true);
  assert.equal(el.value, '你好 // 世界', '回到原文（去掉觸發的空白）');
  assert.equal(env.rec.dispatched.length, 2, '復原也派 input 事件');
  assert.equal(tipText(env), T('inpUndone'));
  assert.equal(press(env, el, { key: 'z', code: 'KeyZ', ctrlKey: true }).defaultPrevented, false, '只復原一次，之後交給瀏覽器');

  ({ env, el } = await go());
  assert.equal(press(env, el, { key: 'z', code: 'KeyZ', metaKey: true }).defaultPrevented, true, 'Cmd+Z');
  assert.equal(el.value, '你好 // 世界');

  ({ env, el } = await go());
  const b = undoBtn(env);
  assert.equal(env.dom.fire(b, 'pointerdown').defaultPrevented, true, '按下復原鈕不讓輸入框失焦');
  assert.equal(env.dom.fire(b, 'mousedown').defaultPrevented, true);
  env.dom.fire(b, 'click', { isTrusted: false });
  assert.equal(el.value, '你好 world', '假的點擊不算');
  env.dom.fire(b, 'click');
  assert.equal(el.value, '你好 // 世界');
  assert.deepEqual(env.by('inp-undo'), [{ via: 'button' }]);

  ({ env, el } = await go());
  env.clock.runTimers(10000);
  assert.ok(!tipShown(env), '10 秒後提示收掉');
  assert.equal(press(env, el, { key: 'z', code: 'KeyZ', ctrlKey: true }).defaultPrevented, false, '超過 10 秒不攔');
  assert.equal(el.value, '你好 world');

  ({ env, el } = await go());
  press(env, el, { key: '!', code: 'Digit1', shiftKey: true }, '!');
  assert.equal(press(env, el, { key: 'z', code: 'KeyZ', ctrlKey: true }).defaultPrevented, false, '值被改過不攔');
  assert.equal(el.value, '你好 world!');
  noLeak(env, '世界', 'world');
});

test('敏感欄位的名稱判斷：name／id／placeholder／aria-label 像密碼、驗證碼、金鑰、卡號 → 不碰；同一個表單裡有同名的密碼欄（顯示密碼換成的 text 欄）→ 不碰；不加觀察器', async () => {
  const page = (h, dom) => {
    dom.body.appendChild(h('main', {},
      h('input', { id: 'n-pass', name: 'user_password' }),
      h('input', { id: 'n-otp', placeholder: 'Enter OTP' }),
      h('input', { id: 'n-key', 'aria-label': 'API key' }),
      h('input', { id: 'n-zh', placeholder: '請輸入驗證碼' }),
      h('input', { id: 'n-pin', name: 'pin' }),
      h('input', { id: 'pinyin', name: 'pinyin' }),
      h('input', { id: 'ship', name: 'shipping_note' }),
      h('input', { id: 'q', name: 'search', placeholder: 'Search' }),
      h('form', {},
        h('input', { type: 'password', name: 'loginfield', id: 'pw-real' }),
        h('input', { type: 'text', name: 'loginfield', id: 'pw-shown' }),
        h('input', { type: 'text', name: 'nickname', id: 'nick' })),
    ));
  };
  const env = makeEnv({ gmStore: known(), page });
  const mosBefore = env.win.ls.length;
  for (const id of ['n-pass', 'n-otp', 'n-key', 'n-zh', 'n-pin', 'pw-shown']) {
    const el = byId(env, id);
    focusType(env, el, '機密內容');
    assert.equal(altI(env, el).defaultPrevented, false, `${id}：Alt+I 不攔`);
    assert.ok(spaces3(env, el).every((e) => !e.defaultPrevented), `${id}：三下空白不攔`);
  }
  await settle(env);
  assert.equal(env.requests.length, 0);
  noLeak(env, '機密內容');
  // 不該擋到的：pinyin、shipping_note、search、同表單裡名稱不同的欄位
  for (const id of ['pinyin', 'ship', 'q', 'nick']) {
    const e2 = makeEnv({ gmStore: known(), page });
    const el = byId(e2, id);
    focusType(e2, el, '你好');
    assert.equal(altI(e2, el).defaultPrevented, true, `${id}：照常`);
  }
  assert.equal(env.win.ls.length, mosBefore, '沒有多掛監聽');
  assert.equal(env.clock.timers.size, 0);
});

test('同語言、XSS、錯誤：sameLang → 不動原文、提示已是目標語言；譯文只當文字；401／連不上／逾時／忙碌／502／404／413 都提示原因、不動原文', async () => {
  const env = makeEnv({ gmStore: known() });
  const el = byId(env, 'in');
  focusType(env, el, 'Already English');
  spaces3(env, el);
  const post = await toPost(env);
  reply(post, 200, { translation: 'Already English', sameLang: true });
  assert.equal(el.value, 'Already English  ', '一字未改（觸發的空白也留著）');
  assert.deepEqual(env.rec.execCalls, []);
  assert.equal(tipText(env), T('inpSameLang'));
  assert.ok(!tipEl(env).classList.contains('err'));

  const xss = makeEnv({ gmStore: known() });
  const ex = byId(xss, 'in');
  focusType(xss, ex, '你好');
  altI(xss, ex);
  reply(await toPost(xss), 200, { translation: '<img src=x onerror=alert(1)>', sameLang: false });
  assert.equal(ex.value, '<img src=x onerror=alert(1)>', '寫進輸入框的是純文字');
  assert.ok(tipEl(xss).children.every((c) => c.tagName !== 'IMG'));

  const cases = [
    [(r) => reply(r, 401, { error: { code: 'UNAUTHORIZED' } }), 'badToken'],
    [(r) => r.opts.onerror({}), 'serverDown'],
    [(r) => r.opts.ontimeout({}), 'inpTimeout'],
    [(r) => reply(r, 504, { error: { code: 'TIMEOUT' } }), 'inpTimeout'],
    [(r) => reply(r, 503, { error: { code: 'QUEUE_FULL' } }), 'inpBusy'],
    [(r) => reply(r, 502, { error: { code: 'SCHEMA_MISMATCH' } }), 'inpFailed'],
    [(r) => reply(r, 404, { error: { code: 'NOT_FOUND' } }), 'serverOutdated'],
    [(r) => reply(r, 413, { error: { code: 'PAYLOAD_TOO_LARGE' } }), 'inpTooLong'],
    [(r) => reply(r, 200, { translation: 'x' }), 'inpFailed'],
  ];
  for (const [answer, key] of cases) {
    const e = makeEnv({ gmStore: known() });
    const f = byId(e, 'in');
    focusType(e, f, '你好');
    spaces3(e, f);
    answer(await toPost(e));
    assert.equal(f.value, '你好  ', `${key}：不動原文`);
    assert.equal(tipText(e), T(key), key);
    assert.ok(tipEl(e).classList.contains('err'), key);
    e.clock.runTimers(4000);
    assert.ok(!tipShown(e), `${key}：錯誤提示約 4 秒後收掉`);
  }
  // 讀設定就失敗（伺服器沒開）
  const e2 = makeEnv({ gmStore: known() });
  const f2 = byId(e2, 'in');
  focusType(e2, f2, '你好');
  spaces3(e2, f2);
  await settle(e2);
  lastLive(e2, '/api/settings').opts.onerror({});
  assert.equal(tipText(e2), T('serverDown'));
  assert.equal(inputReqs(e2).length, 0);
});

test('提示宿主：延到第一次顯示才掛、closed shadow root、all:initial、文字用 textContent、介面語言照設定；整頁翻譯與反白翻譯把它當自己的節點', async () => {
  const env = makeEnv({ gmStore: known({ general: { uiLang: 'ja' } }) });
  const el = byId(env, 'in');
  focusType(env, el, '你好');
  assert.equal(host(env), null);
  altI(env, el);
  await toPost(env, SETTINGS({ general: { uiLang: 'ja' } }));
  const hEl = host(env);
  assert.equal(hEl.parentNode, env.dom.html);
  assert.equal(hEl._shadow.mode, 'closed');
  assert.equal(hEl.shadowRoot, null);
  assert.equal(hEl.style.props.all, 'initial');
  assert.ok(hEl._shadow.children.some((c) => c.tagName === 'STYLE'));
  assert.equal(tipText(env), us.t('inpLoading', 'ja'));
  assert.equal(undoBtn(env).textContent, us.t('inpUndo', 'ja'));
  assert.equal(tipEl(env).getAttribute('role'), 'status');
  assert.deepEqual(env.by('inp-host'), [{ action: 'mount' }]);
  // 宿主被網頁移除：下次顯示時補回
  hEl.remove();
  reply(lastLive(env, INPUT_PATH), 200, { translation: 'Hello', sameLang: false });
  assert.equal(hEl.parentNode, env.dom.html);
  assert.deepEqual(env.by('inp-host').map((d) => d.action), ['mount', 'readd']);
  cleanRun(env);
});

test('同一個輸入框翻譯中再觸發：不重送（Alt+I 照樣攔）；換到別的輸入框觸發：舊的作廢、新的照送', async () => {
  const env = makeEnv({ gmStore: known() });
  const el = byId(env, 'in');
  focusType(env, el, '你好');
  spaces3(env, el);
  const post = await toPost(env);
  assert.equal(altI(env, el).defaultPrevented, true);
  await settle(env);
  assert.equal(settingsReqs(env).length, 1, '沒有再讀一次設定');
  assert.equal(inputReqs(env).length, 1, '沒有重送');
  assert.equal(env.by('inp-skip').pop().reason, 'busy');
  const other = byId(env, 'other');
  focusType(env, other, '早安');
  altI(env, other);
  assert.equal(post.aborted, true, '舊的請求作廢');
  assert.ok(!tipShown(env), '舊的「翻譯中」提示收掉');
  assert.equal(env.by('inp-cancel').pop().why, 'replaced');
  const post2 = await toPost(env);
  assert.deepEqual(post2.body, { text: '早安', targetLang: 'en' });
  reply(post2, 200, { translation: 'Good morning', sameLang: false });
  assert.equal(other.value, 'Good morning');
  assert.equal(el.value, '你好  ');
});

test('播放器與全螢幕（修訂 7，同反白翻譯）：Prime Video 播放器開著時不觸發；開播放器時在飛的請求作廢、提示收掉；全螢幕時不觸發', async () => {
  const pageFetch = async () => new Response('{}');
  const pvPage = (open) => (h, dom) => {
    dom.body.appendChild(h('div', { id: 'dv-web-player', ...(open ? { class: 'dv-player-fullscreen' } : {}) }));
    dom.body.appendChild(h('input', { id: 'in' }));
  };
  const opened = makeEnv({ href: 'https://www.primevideo.com/detail/x', gmStore: known(), pageFetch, page: pvPage(true) });
  assert.deepEqual(opened.by('player-open').map((d) => d.open), [true]);
  const el = byId(opened, 'in');
  focusType(opened, el, '你好');
  assert.equal(altI(opened, el).defaultPrevented, false);
  assert.equal(opened.by('inp-skip').pop().reason, 'player');
  assert.deepEqual(opened.by('inp-trigger'), []);

  const env = makeEnv({ href: 'https://www.primevideo.com/detail/x', gmStore: known(), pageFetch, page: pvPage(false) });
  const el2 = byId(env, 'in');
  focusType(env, el2, '你好');
  altI(env, el2);
  await settle(env);
  const mine = env.requests.filter((r) => r.path === '/api/settings').pop();
  reply(mine, 200, SETTINGS());
  const post = lastLive(env, INPUT_PATH);
  assert.ok(post);
  assert.ok(tipShown(env));
  env.dom.document.querySelectorAll('div').find((e) => e.id === 'dv-web-player').classList.add('dv-player-fullscreen');
  await settle(env);
  assert.equal(env.by('player-open').pop().open, true);
  assert.equal(post.aborted, true);
  assert.ok(!tipShown(env));
  assert.equal(env.by('inp-cancel').pop().why, 'player');
  assert.equal(el2.value, '你好');

  const fs2 = makeEnv({ gmStore: known() });
  const el3 = byId(fs2, 'in');
  focusType(fs2, el3, '你好');
  fs2.dom.document.fullscreenElement = byId(fs2, 'p1');
  assert.equal(altI(fs2, el3).defaultPrevented, false);
  assert.equal(fs2.by('inp-skip').pop().reason, 'fullscreen');
});

test('隱私：console 不出現原文、譯文、欄位內容、通行碼；請求只帶 text 與 targetLang；快照不含通行碼', async () => {
  const env = makeEnv({ gmStore: known() });
  const el = byId(env, 'ta');
  const text = '我的地址是台北市某某路 123 號';
  focusType(env, el, `前言 // ${text}`);
  spaces3(env, el);
  const post = await toPost(env);
  assert.deepEqual(Object.keys(post.body).sort(), ['targetLang', 'text']);
  reply(post, 200, { translation: 'My address is 123 Some Road, Taipei', sameLang: false });
  assert.equal(el.value, '前言 My address is 123 Some Road, Taipei');
  noLeak(env, text, '前言', 'My address', 'Some Road');
  assert.ok(!env.gmStore.settingsCache.includes(SECRET));
  // 診斷只有長度、狀態、毫秒、原因
  const send = env.by('inp-send')[0];
  assert.deepEqual(Object.keys(send).sort(), ['chars', 'langCode', 'source', 'split', 'timeoutMs']);
  assert.equal(send.chars, text.length);
  const result = env.by('inp-result')[0];
  assert.deepEqual(Object.keys(result).sort(), ['ms', 'ok', 'sameLang', 'status']);
  cleanRun(env);
});

// ===========================================================================
// 0.9.3 G1：輸入法開著時的三下空白（輸入法送完字才觸發）
// 實機（Edge＋微軟注音）每按一下空白：keydown（key=Process、code=Space、isComposing=false）→ compositionstart →
// 值多一個半形空白並派 input（insertCompositionText）→ compositionend（data＝那個空白）→ keyup
// ===========================================================================

// 輸入法接手的空白鍵：只有 keydown（瀏覽器不自己插字，字由輸入法的組字送進來）
function imeKey(env, el, init = {}) { return press(env, el, { key: 'Process', code: 'Space', ...init }); }
// 一次組字：compositionstart → （ins 有字才）值加上 ins 並派 input → compositionend（data 預設＝ins）
function imeCommit(env, el, ins, data = ins) {
  env.dom.fire(el, 'compositionstart', { data: '' });
  if (ins) {
    el._value = el._value.slice(0, el.selectionStart) + ins + el._value.slice(el.selectionEnd);
    el.selectionStart = el.selectionEnd = el.selectionStart + ins.length;
    env.dom.fire(el, 'input', { inputType: 'insertCompositionText', data: ins });
  }
  return env.dom.fire(el, 'compositionend', { data });
}
// 注音的一下空白（ch＝輸入法送出的空白：半形或全形）
function imeSpace(env, el, ch = ' ') {
  const ev = imeKey(env, el);
  imeCommit(env, el, ch);
  env.dom.fire(el, 'keyup', { key: 'Process', code: 'Space' });
  return ev;
}

test('G1 注音輸入法（實機事件順序）連按三下空白：第三下的 keydown 不攔、組字結束後才觸發（inp-trigger ime:true）；送出的原文不含結尾空白、寫回蓋掉三個空白；備援路徑的復原回到不含空白的原文', async () => {
  const env = makeEnv({ gmStore: known() });
  const el = byId(env, 'in');
  focusType(env, el, '你好嗎');
  const evs = [imeSpace(env, el), imeSpace(env, el)];
  const third = imeKey(env, el);
  evs.push(third);
  assert.deepEqual(evs.map((e) => e.defaultPrevented), [false, false, false], '三下的 keydown 都不攔（字由輸入法送）');
  assert.deepEqual(env.by('inp-trigger'), [], '第三下組字結束前不觸發');
  assert.equal(env.clock.timers.size, 0, '等這一下送字時沒有計時器');
  const end = imeCommit(env, el, ' ');
  assert.equal(el.value, '你好嗎   ', '三個空白都已在欄位裡');
  assert.deepEqual(env.by('inp-trigger'), [{ source: 'spaces', chars: '你好嗎   '.length, known: true, ime: true }]);
  assert.ok(end, '觸發點是組字結束');
  assert.deepEqual(env.by('inp-ime'), [
    { kind: 'space', out: 'keep' }, { kind: 'space', out: 'keep' }, { kind: 'none', out: 'wait' }, { kind: 'space', out: 'go' },
  ]);
  const post = await toPost(env);
  assert.ok(post, '照常讀設定再送');
  assert.deepEqual(post.body, { text: '你好嗎', targetLang: 'en' }, '送出的原文不含結尾空白');
  reply(post, 200, { translation: 'How are you?', sameLang: false });
  assert.equal(el.value, 'How are you?', '三個空白一起換掉');
  assert.deepEqual(env.rec.ranges.pop(), [0, '你好嗎   '.length]);
  assert.deepEqual(env.by('inp-write'), [{ via: 'insertText', ok: true, exact: true }]);
  assert.equal(el.count('input'), 0);
  noLeak(env, '你好嗎', 'How are you?');
  cleanRun(env);

  // 備援路徑（insertText 沒動到欄位 → 原生 setter）：Ctrl+Z 回到不含結尾空白的原文
  const fb = makeEnv({ gmStore: known(), execMode: 'false' });
  const el2 = byId(fb, 'in');
  focusType(fb, el2, '你好嗎');
  imeSpace(fb, el2);
  imeSpace(fb, el2);
  imeSpace(fb, el2);
  reply(await toPost(fb), 200, { translation: 'How are you?', sameLang: false });
  assert.equal(el2.value, 'How are you?');
  assert.equal(fb.by('inp-write').pop().via, 'setter');
  assert.equal(press(fb, el2, { key: 'z', code: 'KeyZ', ctrlKey: true }).defaultPrevented, true);
  assert.equal(el2.value, '你好嗎', '復原回到原文、不含三個空白');
  cleanRun(fb);

  // 不開輸入法的三下空白：照原路（第三下攔）、inp-trigger 帶 ime:false
  const plain = makeEnv({ gmStore: known() });
  const el3 = byId(plain, 'in');
  focusType(plain, el3, '你好');
  assert.equal(spaces3(plain, el3)[2].defaultPrevented, true);
  assert.equal(plain.by('inp-trigger')[0].ime, false);
  assert.deepEqual(plain.by('inp-ime'), [], '平常打字不記 inp-ime');
});

test('G1 全形空白、半形全形混用：一樣觸發，送出前去掉結尾的全形空白、寫回蓋掉全部', async () => {
  for (const chars of [['\u3000', '\u3000', '\u3000'], [' ', '\u3000', ' '], ['\u3000', ' ', '\u3000']]) {
    const env = makeEnv({ gmStore: known() });
    const el = byId(env, 'in');
    focusType(env, el, '你好');
    for (const c of chars) imeSpace(env, el, c);
    const name = JSON.stringify(chars);
    assert.equal(env.by('inp-trigger').length, 1, `${name}：觸發`);
    assert.equal(env.by('inp-trigger')[0].ime, true);
    const post = await toPost(env);
    assert.deepEqual(post.body, { text: '你好', targetLang: 'en' }, name);
    reply(post, 200, { translation: 'Hello', sameLang: false });
    assert.equal(el.value, 'Hello', name);
    assert.deepEqual(env.rec.ranges.pop(), [0, `你好${chars.join('')}`.length]);
    assert.equal(env.by('inp-ime').pop().kind, chars[2] === ' ' ? 'space' : 'fullspace');
    cleanRun(env);
  }
});

test('G1 兩下空白後真的組字送出別的字 → 歸零，再按一下空白不觸發（選字時按的鍵、輸入法自己開始的組字都一樣）', async () => {
  // (1) 中間有打字的按鍵（組字中的選字空白 isComposing=true）
  const env = makeEnv({ gmStore: known() });
  const el = byId(env, 'in');
  focusType(env, el, '你好');
  imeSpace(env, el);
  imeSpace(env, el);
  imeKey(env, el, { code: 'KeyS' });   // 注音的ㄋ
  env.dom.fire(el, 'compositionstart', { data: '' });
  imeKey(env, el, { isComposing: true });   // 選字的空白
  el._value += '是';
  el.selectionStart = el.selectionEnd = el._value.length;
  env.dom.fire(el, 'input', { inputType: 'insertCompositionText', data: '是' });
  env.dom.fire(el, 'compositionend', { data: '是' });
  imeSpace(env, el);
  await settle(env);
  assert.deepEqual(env.by('inp-trigger'), []);
  assert.equal(env.requests.length, 0);
  // (2) 沒有按鍵、輸入法自己開始組字送出別的字（compositionend 歸零）
  const env2 = makeEnv({ gmStore: known() });
  const el2 = byId(env2, 'in');
  focusType(env2, el2, '你好');
  imeSpace(env2, el2);
  imeSpace(env2, el2);
  imeCommit(env2, el2, '嗎');
  assert.equal(env2.by('inp-ime').pop().out, 'reset');
  imeSpace(env2, el2);
  await settle(env2);
  assert.deepEqual(env2.by('inp-trigger'), [], '歸零後只算一下');
  assert.equal(env2.requests.length, 0);
  cleanRun(env2);
});

test('G1 第三下 Process 之後沒有任何組字事件：不觸發、沒有工作留下；接著按別的鍵記 drop；再按空白從 1 重新數（第四下不觸發）', async () => {
  const env = makeEnv({ gmStore: known() });
  const el = byId(env, 'in');
  focusType(env, el, '你好');
  imeSpace(env, el);
  imeSpace(env, el);
  assert.equal(imeKey(env, el).defaultPrevented, false);
  await settle(env);
  assert.deepEqual(env.by('inp-trigger'), []);
  assert.equal(env.requests.length, 0);
  assert.equal(env.clock.timers.size, 0, '沒有計時器');
  assert.equal(el.count('input'), 0, '沒有掛監聽');
  assert.equal(host(env), null, '沒有提示');
  press(env, el, { key: 'a', code: 'KeyA' }, 'a');
  assert.deepEqual(env.by('inp-ime').pop(), { kind: 'none', out: 'drop' });
  // 吃掉一下之後再按空白：從 1 數起
  el._value = '你好';
  el.selectionStart = el.selectionEnd = 2;
  imeSpace(env, el);
  imeSpace(env, el);
  imeKey(env, el);   // 第三下被輸入法吃掉
  imeSpace(env, el);   // 第四下：重新從 1 數
  assert.deepEqual(env.by('inp-trigger'), [], '第四下不觸發');
  assert.equal(env.by('inp-ime').filter((x) => x.out === 'drop').length, 2);
  imeSpace(env, el);
  imeSpace(env, el);
  assert.equal(env.by('inp-trigger').length, 1, '重新數到三才觸發');
  // 點滑鼠也清掉等待
  const env2 = makeEnv({ gmStore: known() });
  const el2 = byId(env2, 'in');
  focusType(env2, el2, '你好');
  imeSpace(env2, el2);
  imeSpace(env2, el2);
  imeKey(env2, el2);
  env2.dom.fire(el2, 'pointerdown');
  assert.deepEqual(env2.by('inp-ime').pop(), { kind: 'none', out: 'drop' });
  imeCommit(env2, el2, ' ');
  assert.deepEqual(env2.by('inp-trigger'), []);
  cleanRun(env);
  cleanRun(env2);
});

test('G1 第三下 Process 之後，另一個欄位結束組字 → 不觸發', async () => {
  const env = makeEnv({ gmStore: known() });
  const el = byId(env, 'in');
  const other = byId(env, 'other');
  focusType(env, el, '你好');
  imeSpace(env, el);
  imeSpace(env, el);
  imeKey(env, el);
  other._value = '早安';
  other.selectionStart = other.selectionEnd = 2;
  imeCommit(env, other, ' ');
  await settle(env);
  assert.deepEqual(env.by('inp-trigger'), []);
  assert.equal(env.requests.length, 0);
  // 之後原欄位才結束組字：等待已經清掉，不觸發
  imeCommit(env, el, ' ');
  await settle(env);
  assert.deepEqual(env.by('inp-trigger'), []);
  cleanRun(env);
});

test('G1 第三下 Process 之後的組字結束時欄位的值沒有多出空白（e.data 說是空白也不採信）→ 不觸發、歸零', async () => {
  const env = makeEnv({ gmStore: known() });
  const el = byId(env, 'in');
  focusType(env, el, '你好');
  imeSpace(env, el);
  imeSpace(env, el);
  imeKey(env, el);
  imeCommit(env, el, '', ' ');
  await settle(env);
  assert.deepEqual(env.by('inp-trigger'), []);
  assert.deepEqual(env.by('inp-ime').pop(), { kind: 'space', out: 'reset' });
  imeSpace(env, el);
  assert.deepEqual(env.by('inp-trigger'), [], '歸零後只算一下');
  // 多出的是兩個空白：也不算「只送一個空白」
  const env2 = makeEnv({ gmStore: known() });
  const el2 = byId(env2, 'in');
  focusType(env2, el2, '你好');
  imeSpace(env2, el2);
  imeSpace(env2, el2);
  imeKey(env2, el2);
  imeCommit(env2, el2, '  ', ' ');
  assert.deepEqual(env2.by('inp-trigger'), []);
  cleanRun(env);
  cleanRun(env2);
});

// ===========================================================================
// 0.9.3 G2：網站把輸入框換掉（例如維基百科搜尋框第一次聚焦）→ 唯一一個「長得像同一個欄位」的替身接手
// ===========================================================================

const WIKI_ATTRS = { name: 'search', placeholder: 'Search Wikipedia', type: 'search' };
function wikiPage(h, dom) {
  dom.html.setAttribute('lang', 'zh-Hant');
  dom.body.appendChild(h('main', {},
    h('form', { id: 'f1' }, h('input', { id: 'q', ...WIKI_ATTRS })),
    h('form', { id: 'f2' }),
    h('div', { id: 'box' }, h('input', { id: 'bare' })),
    h('button', { id: 'btn' }, 'OK'),
  ));
}
// 網站放進來的新欄位：值設好（網站自己 set，不派 input）、focus＝焦點給它
function addField(env, parentId, attrs, value, focus) {
  const n = env.h('input', attrs);
  byId(env, parentId).appendChild(n);
  n._value = value;
  n.selectionStart = n.selectionEnd = value.length;
  if (focus) env.dom.document.activeElement = n;
  return n;
}

test('G2 輸入框翻譯：原欄位離開文件、唯一一個同名同值的新欄位且焦點在它身上 → 寫回新欄位（請求中換掉、延一拍前換掉都一樣）', async () => {
  for (const when of ['request', 'tick']) {
    const env = makeEnv({ gmStore: known(), page: wikiPage });
    const el = byId(env, 'q');
    focusType(env, el, '你好');
    assert.equal(spaces3(env, el)[2].defaultPrevented, true, '前提：觸發');
    let n = null;
    const swap = () => { el.remove(); n = addField(env, 'f1', WIKI_ATTRS, '你好  ', true); };
    if (when === 'tick') swap();
    const post = await toPost(env);
    assert.ok(post, `${when}：照送`);
    if (when === 'request') swap();
    reply(post, 200, { translation: 'Hello', sameLang: false });
    assert.equal(n.value, 'Hello', `${when}：寫到新欄位`);
    assert.equal(el._value, '你好  ', `${when}：舊欄位不動`);
    assert.deepEqual(env.by('inp-write'), [{ via: 'insertText', ok: true, exact: true }]);
    assert.equal(tipText(env), T('inpDone'));
    assert.equal(n.count('input'), 0, '監聽搬過去後也拆掉了');
    assert.equal(el.count('input'), 0, '舊欄位上的監聽已拆');
    cleanRun(env);
  }
});

test('G2 輸入框翻譯不接手：兩個同名同值、沒有替身、原欄位還在但值變了（另有同值欄位）、只剩不同名的欄位、舊欄位沒有 name／placeholder／aria-label → 照舊取消（changed）', async () => {
  const cases = [
    ['兩個同名同值', 'q', (env, el) => { el.remove(); addField(env, 'f1', WIKI_ATTRS, '你好  ', true); addField(env, 'f2', WIKI_ATTRS, '你好  ', false); }],
    ['沒有替身', 'q', (env, el) => { el.remove(); }],
    ['原欄位還在但值變了', 'q', (env, el) => { el._value = '別的字'; addField(env, 'f2', WIKI_ATTRS, '你好  ', false); }],
    ['只剩不同名的欄位', 'q', (env, el) => { el.remove(); addField(env, 'f1', { ...WIKI_ATTRS, name: 'go' }, '你好  ', true); }],
    ['舊欄位沒有三個屬性', 'bare', (env, el) => { el.remove(); addField(env, 'box', {}, '你好  ', true); }],
  ];
  // 值是空的：輸入框翻譯不會觸發（沒有要翻的字），這一種只在寫作面板的插入測
  for (const [name, id, change] of cases) {
    const env = makeEnv({ gmStore: known(), page: wikiPage });
    const el = byId(env, id);
    focusType(env, el, '你好');
    assert.equal(spaces3(env, el)[2].defaultPrevented, true, `${name}：前提：觸發`);
    const post = await toPost(env);
    assert.ok(post, name);
    change(env, el);
    reply(post, 200, { translation: 'Hello', sameLang: false });
    assert.deepEqual(env.rec.execCalls, [], `${name}：沒有呼叫 insertText`);
    assert.deepEqual(env.rec.nativeSets, [], name);
    assert.ok(![...env.dom.html.descendants()].some((x) => x._value === 'Hello'), `${name}：哪裡都沒寫`);
    assert.equal(env.by('inp-result').pop().dropped, 'changed', name);
    assert.equal(tipText(env), T('inpCancelled'), name);
    cleanRun(env);
  }
});

test('G1 組字結束的事件不是使用者真的操作（isTrusted=false）→ 不觸發、歸零（inp-ime out 記 reset）', async () => {
  const env = makeEnv({ gmStore: known() });
  const el = byId(env, 'in');
  focusType(env, el, '你好嗎');
  imeSpace(env, el);
  imeSpace(env, el);
  imeKey(env, el);
  env.dom.fire(el, 'compositionstart', { data: '' });
  el._value += ' ';
  el.selectionStart = el.selectionEnd = el._value.length;
  env.dom.fire(el, 'input', { inputType: 'insertCompositionText', data: ' ' });
  env.dom.fire(el, 'compositionend', { data: ' ', isTrusted: false });
  await settle(env);
  assert.deepEqual(env.by('inp-trigger'), [], '假的組字結束不觸發');
  assert.equal(env.requests.length, 0);
  assert.deepEqual(env.by('inp-ime').pop(), { kind: 'space', out: 'reset' });
  imeSpace(env, el);
  assert.deepEqual(env.by('inp-trigger'), [], '歸零後只算一下');
  cleanRun(env);
});
