'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { addPopover } = require('../test-fixtures/fake-popover');

const SCRIPT = path.join(__dirname, '..', 'userscript', 'translate.user.js');
const SOURCE = fs.readFileSync(SCRIPT, 'utf8');
const us = require(SCRIPT);

const ORIGIN = 'http://127.0.0.1:9123';
const SECRET = 'ab'.repeat(32);
const INPUT_PATH = '/translate/input';
const HOST_ID = 'yakuru-input';
const KNOWN_TYPES = ['password', 'email', 'number', 'tel', 'url', 'search', 'text', 'hidden', 'date', 'checkbox'];

// ---------------------------------------------------------------------------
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
  function fire(target, type, init = {}) {
    const full = [];
    for (let n = target; n; n = n.parentNode || n.host || null) full.push(n);
    if (full[full.length - 1] === html) full.push(document);
    if (full[full.length - 1] === document && win) full.push(win);
    const seen = pathOf(target);
    const ev = {
      type, isTrusted: true, ...init, target: retarget(target), defaultPrevented: false,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() { this.stopped = true; },
      composedPath: () => seen.slice(),
    };
    for (let i = full.length - 1; i >= 0; i--) for (const l of [...full[i].ls]) if (l.type === type && l.capture) l.fn(ev);
    const bubble = init.bubbles === false ? full.slice(0, 1) : full;
    for (const n of bubble) {
      if (ev.stopped) break;
      for (const l of [...n.ls]) if (l.type === type && !l.capture) l.fn(ev);
    }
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

function makeEnv({ href = 'https://example.com/chat', gmStore = {}, page = fieldsPage, iframe = false, execMode = 'ok', pageFetch, popover = true } = {}) {
  const rec = { dispatched: [], pageSets: [], nativeSets: [], ranges: [], focusCalls: [], execCalls: [] };
  const dom = makeDom(rec);
  const pop = popover ? addPopover(dom) : null;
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
  win.top = !iframe ? win : (iframe === 'same-large' || iframe === 'same-small')
    ? { location: { origin: u.origin }, innerWidth: 1200, innerHeight: 800, postMessage() {}, document: { documentElement: { getAttribute: () => null } } } : {};
  if (iframe === 'same-small') { win.innerWidth = 300; win.innerHeight = 150; }
  win.self = win;
  win.open = () => null;
  win.getSelection = () => ({ isCollapsed: true, rangeCount: 0, toString: () => '' });
  dom.setWin(win);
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
  const diags = () => logs.filter((a) => a[0] === '[yakuru:diag]').map((a) => ({ event: a[2], data: JSON.parse(a[3]) }));
  const by = (e) => diags().filter((d) => d.event === e).map((d) => d.data);
  return Object.assign(env, { ctx, win, dom, h, clock, logs, by, diags, requests, reads, gmStore, loc, rec, pop });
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
    models: { input: 'haiku' },
    ...(patch.noInput ? {} : { input: { enabled: true, targetLang: 'en', shortcut: 'Alt+I', blockedSites: [], ...(patch.input || {}) } }),
  },
  meta: {},
});
const cacheOf = (patch) => JSON.stringify(us.settingsCacheFrom(SETTINGS(patch).settings));
const paired = (extra = {}) => ({ serverOrigin: ORIGIN, token: SECRET, uiLang: 'en', ...extra });
const known = (patch, extra = {}) => paired({ settingsCache: cacheOf(patch), ...extra });

function focusType(env, el, text) {
  env.dom.document.activeElement = el;
  env.dom.fire(el, 'focusin');
  el._value = text;
  el.selectionStart = el.selectionEnd = text.length;
}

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
function altI(env, el, init = {}) { return press(env, el, { key: 'i', code: 'KeyI', altKey: true, ...init }); }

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

test('閒置：從 bootLoader 進入，輸入框模組有啟動、聽事件；0 請求、通行碼讀 0 次、沒有計時器、沒有掛宿主；平常打字（含兩下空白）也一樣', async () => {
  const env = makeEnv({ gmStore: known() });
  assert.deepEqual(env.by('inp-init'), [{ known: true, reason: null }]);
  for (const t of ['keydown', 'compositionstart', 'compositionend', 'focusin']) assert.ok(env.win.ls.some((l) => l.type === t && l.capture), t);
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

test('設定頁、跨網域 iframe、同源但不到最上層一半的 iframe：不啟動輸入框模組', () => {
  const s = makeEnv({ href: 'http://127.0.0.1:9123/settings', gmStore: paired(), page: null });
  assert.deepEqual(s.by('inp-init'), []);
  for (const iframe of [true, 'same-small']) {
    const f = makeEnv({ gmStore: known(), iframe });
    assert.deepEqual(f.by('inp-init'), [], String(iframe));
    assert.equal(f.reads.settingsCache || 0, 0);
    assert.equal(f.requests.length, 0);
  }
});

test('A126 同源而且佔最上層一半以上的 iframe：輸入框模組照常啟動——Alt+I 攔下、讀設定再送輸入框的文字', async () => {
  const env = makeEnv({ gmStore: known(), iframe: 'same-large' });
  assert.equal(env.by('inp-init').length, 1);
  await settle(env);
  assert.equal(env.requests.length, 0, '閒置 0 請求');
  const el = byId(env, 'in');
  focusType(env, el, '你好嗎');
  assert.equal(altI(env, el).defaultPrevented, true);
  const post = await toPost(env, SETTINGS());
  assert.ok(post, '送出輸入框的文字');
});

test('Alt+I 主流程：preventDefault、讀設定再送輸入框的文字（目標語言用 input.targetLang）；主路徑寫回：選取整段＋insertText、提示「按 Ctrl+Z 復原」約 2 秒', async () => {
  const env = makeEnv({ gmStore: known() });
  const el = byId(env, 'in');
  focusType(env, el, '你好嗎');
  assert.equal(altI(env, el).defaultPrevented, true);
  assert.equal(el.value, '你好嗎');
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
  assert.equal(el.value, 'How are you?');
  assert.deepEqual(env.rec.ranges.pop(), [0, '你好嗎'.length]);
  assert.deepEqual(env.rec.execCalls.map((c) => [c.cmd, c.ui, c.value]), [['insertText', false, 'How are you?']]);
  assert.deepEqual(env.rec.nativeSets, [], '主路徑不用原生 setter');
  assert.deepEqual(env.rec.dispatched, [], '主路徑不自己派事件');
  assert.deepEqual(env.rec.focusCalls, [], '不呼叫 focus() 搶焦點');
  assert.equal(tipText(env), T('inpDone'));
  assert.ok(!undoShown(env), '主路徑沒有復原鈕（用原生 Ctrl+Z）');
  assert.deepEqual(env.by('inp-write'), [{ via: 'insertText', ok: true, exact: true }]);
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
  assert.deepEqual(env.by('inp-trigger'), [{ chars: '第一行\n第二行'.length, known: true }], '診斷不再帶觸發方式（只剩快捷鍵）');

  const env2 = makeEnv({ gmStore: known() });
  for (const id of ['btn', 'p1']) {
    env2.dom.document.activeElement = byId(env2, id);
    assert.equal(altI(env2, byId(env2, id)).defaultPrevented, false, id);
  }
  const el2 = byId(env2, 'in');
  focusType(env2, el2, '你好');
  assert.equal(altI(env2, el2, { ctrlKey: true }).defaultPrevented, false);
  assert.equal(altI(env2, el2, { shiftKey: true }).defaultPrevented, false);
  assert.equal(altI(env2, el2, { repeat: true }).defaultPrevented, false, '按住的自動重複不算');
  await settle(env2);
  assert.equal(env2.requests.length, 0);

  const env3 = makeEnv({ gmStore: known({ input: { shortcut: 'Alt+K' } }) });
  const el3 = byId(env3, 'in');
  focusType(env3, el3, '你好');
  assert.equal(altI(env3, el3).defaultPrevented, false);
  assert.equal(press(env3, el3, { key: 'k', code: 'KeyK', altKey: true }).defaultPrevented, true);
  const p3 = await toPost(env3, SETTINGS({ input: { shortcut: 'Alt+K' } }));
  assert.ok(p3);
  cleanRun(env3);
});

test('只收真按鍵：isTrusted=false 的 Alt+I 一律忽略（不攔、不送、不排計時器）', async () => {
  const env = makeEnv({ gmStore: known() });
  const el = byId(env, 'in');
  focusType(env, el, '你好');
  assert.equal(altI(env, el, { isTrusted: false }).defaultPrevented, false);
  await settle(env);
  assert.equal(env.requests.length, 0);
  assert.equal(env.clock.timers.size, 0);
  assert.deepEqual(env.by('inp-trigger'), []);
});

test('輸入法（修訂 2）：isComposing 或 compositionstart～end 之間的 Alt+I 不觸發；組字結束後照常；keyCode 229 但沒在組字的 Alt+I 照算', async () => {
  const env = makeEnv({ gmStore: known() });
  const el = byId(env, 'in');
  focusType(env, el, '你好');
  assert.equal(altI(env, el, { isComposing: true }).defaultPrevented, false, 'isComposing');
  env.dom.fire(el, 'compositionstart');
  assert.equal(altI(env, el).defaultPrevented, false, '組字中');
  env.dom.fire(el, 'compositionend');
  await settle(env);
  assert.deepEqual(env.by('inp-trigger'), []);
  assert.equal(env.requests.length, 0);
  assert.equal(altI(env, el).defaultPrevented, true, '組字結束後照常');
  assert.ok(await toPost(env));
  const env2 = makeEnv({ gmStore: known() });
  const el2 = byId(env2, 'in');
  focusType(env2, el2, '你好');
  assert.equal(altI(env2, el2, { keyCode: 229, which: 229 }).defaultPrevented, true, '229 不排除');
  assert.ok(await toPost(env2));
});

test('0.9.6 一般輸入連按三下空白：只是打了三個空白——不攔、不讀設定、0 請求、不觸發、不排計時器、不掛宿主（快照知道／不知道、快捷鍵不使用都一樣）', async () => {
  for (const [name, store] of [['快照知道', known()], ['快照不知道', paired()], ['快捷鍵不使用', known({ input: { shortcut: 'off' } })]]) {
    const env = makeEnv({ gmStore: store });
    const el = byId(env, 'in');
    focusType(env, el, '你好');
    const evs = [space(env, el), space(env, el), space(env, el)];
    assert.deepEqual(evs.map((e) => e.defaultPrevented), [false, false, false], `${name}：三下都不攔`);
    assert.equal(el.value, '你好   ', `${name}：欄位多了三個空白`);
    await settle(env);
    assert.equal(env.requests.length, 0, `${name}：0 請求`);
    assert.deepEqual(env.by('inp-trigger'), [], name);
    assert.deepEqual(env.by('inp-skip'), [], name);
    assert.equal(env.clock.timers.size, 0, name);
    assert.equal(host(env), null, name);
    assert.equal(el.count('input'), 0, `${name}：沒有掛等待用的監聽`);
    cleanRun(env);
  }
});

test('攔按鍵前先看快照（修訂 9）：功能關、全站停用、輸入框停用、快捷鍵 off → 不攔、不送、不提示', async () => {
  const cases = [
    ['功能關', { input: { enabled: false } }, 'off'],
    ['全站停用', { general: { disabledSites: ['example.com'] } }, 'site-disabled'],
    ['輸入框停用', { input: { blockedSites: ['example.com'] } }, 'site-blocked'],
    ['快捷鍵 off', { input: { shortcut: 'off' } }, null],
  ];
  for (const [name, patch, reason] of cases) {
    const env = makeEnv({ gmStore: known(patch) });
    const el = byId(env, 'in');
    focusType(env, el, '你好');
    const ev = altI(env, el);
    assert.equal(ev.defaultPrevented, false, `${name}：不攔`);
    await settle(env);
    assert.equal(env.requests.length, 0, `${name}：不請求`);
    assert.equal(host(env), null, `${name}：不提示`);
    assert.equal(env.clock.timers.size, 0, `${name}：不排計時器`);
    if (reason) assert.equal(env.by('inp-skip').pop().reason, reason, name);
  }
  const off = makeEnv({ gmStore: known({ input: { shortcut: 'off' } }) });
  assert.deepEqual(off.by('inp-init'), [{ known: true, reason: 'trigger-off' }]);
  const legacy = JSON.parse(cacheOf());
  legacy.input.triggerSpaces = false;
  const env = makeEnv({ gmStore: paired({ settingsCache: JSON.stringify(legacy) }) });
  const el = byId(env, 'in');
  focusType(env, el, '你好');
  assert.equal(altI(env, el).defaultPrevented, true);
});

test('快照不知道（從沒讀過設定／舊版腳本寫的快照）→ 不攔按鍵，但照樣讀設定、允許就送；之後快照有了 input 就會攔', async () => {
  for (const store of [paired(), paired({ settingsCache: JSON.stringify({ ...JSON.parse(cacheOf()), input: undefined }) })]) {
    const env = makeEnv({ gmStore: store });
    assert.equal(env.by('inp-init')[0].known, false);
    const el = byId(env, 'in');
    focusType(env, el, '你好');
    assert.equal(altI(env, el).defaultPrevented, false, '不攔');
    const post = await toPost(env);
    assert.ok(post, '照樣送');
    assert.deepEqual(post.body, { text: '你好', targetLang: 'en' });
    reply(post, 200, { translation: 'Hello', sameLang: false });
    assert.equal(el.value, 'Hello');
    assert.deepEqual(JSON.parse(env.gmStore.settingsCache).input, { ...SETTINGS().settings.input, triggerSpaces: false }, '快照補上 input（已退役的鍵固定 false，給還開著的 0.9.5 分頁）');
    el._value = '早安';
    el.selectionStart = el.selectionEnd = 2;
    assert.equal(altI(env, el).defaultPrevented, true);
    cleanRun(env);
  }
  const env = makeEnv({ gmStore: {} });
  const el = byId(env, 'in');
  focusType(env, el, '你好');
  assert.equal(altI(env, el).defaultPrevented, false);
  await settle(env);
  assert.equal(env.requests.length, 0);
  assert.equal(host(env), null);
  const env2 = makeEnv({ gmStore: { serverOrigin: ORIGIN, settingsCache: cacheOf() } });
  const el2 = byId(env2, 'in');
  focusType(env2, el2, '你好');
  assert.equal(altI(env2, el2).defaultPrevented, true);
  await settle(env2);
  assert.equal(env2.requests.length, 0);
  assert.equal(tipText(env2), T('notPaired'));
});

test('送出前用最新設定再核對：舊伺服器（沒有 input）→ 靜靜結束；快照說開但最新已關、網站剛被擋、快捷鍵剛改成不使用 → 不送、不提示', async () => {
  const cases = [
    ['舊伺服器', SETTINGS({ noInput: true }), 'no-input'],
    ['最新已關', SETTINGS({ input: { enabled: false } }), 'off'],
    ['網站剛被擋', SETTINGS({ input: { blockedSites: ['example.com'] } }), 'site-blocked'],
    ['快捷鍵剛改成不使用', SETTINGS({ input: { shortcut: 'off' } }), 'trigger-off'],
  ];
  for (const [name, settings, reason] of cases) {
    const env = makeEnv({ gmStore: known() });
    const el = byId(env, 'in');
    focusType(env, el, '你好');
    assert.equal(altI(env, el).defaultPrevented, true, `${name}：快照說開 → 攔`);
    const post = await toPost(env, settings);
    assert.equal(post, undefined, `${name}：不送`);
    assert.equal(inputReqs(env).length, 0);
    assert.ok(!host(env) || !tipShown(env), `${name}：不提示`);
    assert.equal(env.by('inp-settings').pop().reason, reason, name);
    assert.equal(el.value, '你好', `${name}：不動原文`);
    assert.equal(el.count('input'), 0, `${name}：監聽已拆`);
  }
  const env = makeEnv({ gmStore: known() });
  const el = byId(env, 'in');
  focusType(env, el, '你好');
  altI(env, el);
  await toPost(env, SETTINGS({ noInput: true }));
  assert.equal(JSON.parse(env.gmStore.settingsCache).input, null);
  el._value = '早安';
  el.selectionStart = el.selectionEnd = 2;
  assert.equal(altI(env, el).defaultPrevented, false);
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
    assert.equal(altI(env, el).defaultPrevented, false, `${id}：Alt+I 不攔`);
  }
  const pw = byId(env, 'pw');
  pw.setAttribute('type', 'text');
  focusType(env, pw, 'hunter2');
  assert.equal(altI(env, pw).defaultPrevented, false, '曾是密碼框');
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

  for (const id of ['search', 'txt']) {
    const e2 = makeEnv({ gmStore: known() });
    const el = byId(e2, id);
    focusType(e2, el, '你好');
    assert.equal(altI(e2, el).defaultPrevented, true, id);
  }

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
  const env4 = makeEnv({ gmStore: known() });
  const el4 = byId(env4, 'in');
  for (const v of ['', '   ']) {
    focusType(env4, el4, v);
    assert.equal(altI(env4, el4).defaultPrevented, false, JSON.stringify(v));
  }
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
  env.dom.document.activeElement = box;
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
  await settle(env2);
  assert.equal(env2.requests.length, 0);
});

test('延一拍取值（修訂 10）：值和觸發當下相同才繼續；這一拍內多了別的字（含一個空白）→ 取消、不送', async () => {
  for (const extra of ['x', ' ', '　']) {
    const env = makeEnv({ gmStore: known() });
    const el = byId(env, 'in');
    focusType(env, el, '你好');
    altI(env, el);
    el._value += extra;
    await settle(env);
    assert.equal(env.requests.length, 0, JSON.stringify(extra));
    assert.equal(tipText(env), T('inpCancelled'));
    assert.equal(env.by('inp-cancel').pop().why, 'typed');
    assert.equal(el.count('input'), 0);
  }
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
    altI(env, el);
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
  const env = makeEnv({ gmStore: known() });
  const el = byId(env, 'in');
  focusType(env, el, '你好');
  altI(env, el);
  await settle(env);
  env.dom.document.activeElement = byId(env, 'btn');
  reply(lastLive(env, '/api/settings'), 200, SETTINGS());
  assert.equal(inputReqs(env).length, 0);
  assert.equal(tipText(env), T('inpCancelled'));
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
    altI(env, el);
    const post = await toPost(env);
    reply(post, 200, { translation: 'Hello there', sameLang: false });
    return { env, el };
  };
  let { env, el } = await go('truncate');
  assert.equal(el.value, 'Hello', '尊重網站的結果');
  assert.deepEqual(env.rec.nativeSets, []);
  assert.deepEqual(env.rec.dispatched, []);
  assert.equal(tipText(env), T('inpRewritten'));
  assert.notEqual(tipText(env), T('inpDone'));
  assert.deepEqual(env.by('inp-write'), [{ via: 'insertText', ok: true, exact: false }]);
  env.clock.runTimers(4000);
  assert.ok(!tipShown(env), '約 4 秒後收掉');

  for (const mode of ['ok', 'truncate', 'false', 'throw']) {
    ({ env, el } = await go(mode, 8));
    assert.equal(el.value, '你好', `${mode}：原文不動`);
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
    altI(env, el);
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
  assert.equal(el.value, '你好 // 世界', '回到原文');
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
  }
  await settle(env);
  assert.equal(env.requests.length, 0);
  noLeak(env, '機密內容');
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
  altI(env, el);
  const post = await toPost(env);
  reply(post, 200, { translation: 'Already English', sameLang: true });
  assert.equal(el.value, 'Already English', '一字未改');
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
    altI(e, f);
    answer(await toPost(e));
    assert.equal(f.value, '你好', `${key}：不動原文`);
    assert.equal(tipText(e), T(key), key);
    assert.ok(tipEl(e).classList.contains('err'), key);
    e.clock.runTimers(4000);
    assert.ok(!tipShown(e), `${key}：錯誤提示約 4 秒後收掉`);
  }
  const e2 = makeEnv({ gmStore: known() });
  const f2 = byId(e2, 'in');
  focusType(e2, f2, '你好');
  altI(e2, f2);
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
  altI(env, el);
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
  assert.equal(el.value, '你好');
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
  altI(env, el);
  const post = await toPost(env);
  assert.deepEqual(Object.keys(post.body).sort(), ['targetLang', 'text']);
  reply(post, 200, { translation: 'My address is 123 Some Road, Taipei', sameLang: false });
  assert.equal(el.value, '前言 My address is 123 Some Road, Taipei');
  noLeak(env, text, '前言', 'My address', 'Some Road');
  assert.ok(!env.gmStore.settingsCache.includes(SECRET));
  const send = env.by('inp-send')[0];
  assert.deepEqual(Object.keys(send).sort(), ['chars', 'langCode', 'split', 'timeoutMs']);
  assert.equal(send.chars, text.length);
  const result = env.by('inp-result')[0];
  assert.deepEqual(Object.keys(result).sort(), ['ms', 'ok', 'sameLang', 'status']);
  cleanRun(env);
});

function imeKey(env, el, init = {}) { return press(env, el, { key: 'Process', code: 'Space', ...init }); }
function imeCommit(env, el, ins, data = ins) {
  env.dom.fire(el, 'compositionstart', { data: '' });
  if (ins) {
    el._value = el._value.slice(0, el.selectionStart) + ins + el._value.slice(el.selectionEnd);
    el.selectionStart = el.selectionEnd = el.selectionStart + ins.length;
    env.dom.fire(el, 'input', { inputType: 'insertCompositionText', data: ins });
  }
  return env.dom.fire(el, 'compositionend', { data });
}
function imeSpace(env, el, ch = ' ') {
  const ev = imeKey(env, el);
  imeCommit(env, el, ch);
  env.dom.fire(el, 'keyup', { key: 'Process', code: 'Space' });
  return ev;
}

test('0.9.6 注音輸入法（實機事件順序）連按三下空白：只是打了三個空白——不攔、0 請求、不觸發、沒有輸入法診斷；之後 Alt+I 照常（組字狀態已清掉）', async () => {
  for (const chars of [[' ', ' ', ' '], ['　', '　', '　'], [' ', '　', ' ']]) {
    const name = JSON.stringify(chars);
    const env = makeEnv({ gmStore: known() });
    const el = byId(env, 'in');
    focusType(env, el, '你好嗎');
    const evs = chars.map((c) => imeSpace(env, el, c));
    assert.deepEqual(evs.map((e) => e.defaultPrevented), [false, false, false], `${name}：三下都不攔`);
    assert.equal(el.value, `你好嗎${chars.join('')}`, `${name}：欄位多了三個空白`);
    await settle(env);
    assert.equal(env.requests.length, 0, `${name}：0 請求`);
    assert.deepEqual(env.by('inp-trigger'), [], name);
    assert.deepEqual(env.diags().filter((d) => d.event.startsWith('inp-') && d.event !== 'inp-init'), [], `${name}：除了啟動之外沒有任何 inp- 診斷`);
    assert.equal(env.clock.timers.size, 0, name);
    assert.equal(host(env), null, name);
    assert.equal(altI(env, el).defaultPrevented, true, `${name}：Alt+I 照常`);
    const post = await toPost(env);
    assert.deepEqual(post.body, { text: '你好嗎', targetLang: 'en' }, name);
    reply(post, 200, { translation: 'How are you?', sameLang: false });
    assert.equal(el.value, 'How are you?', name);
    assert.deepEqual(env.rec.ranges.pop(), [0, `你好嗎${chars.join('')}`.length]);
    cleanRun(env);
  }
  const env = makeEnv({ gmStore: known() });
  const el = byId(env, 'in');
  focusType(env, el, '你好');
  imeSpace(env, el);
  imeSpace(env, el);
  assert.equal(imeKey(env, el).defaultPrevented, false);
  await settle(env);
  assert.deepEqual(env.by('inp-trigger'), []);
  assert.equal(env.requests.length, 0);
  assert.equal(el.count('input'), 0);
});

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
    assert.equal(altI(env, el).defaultPrevented, true, '前提：觸發');
    let n = null;
    const swap = () => { el.remove(); n = addField(env, 'f1', WIKI_ATTRS, '你好', true); };
    if (when === 'tick') swap();
    const post = await toPost(env);
    assert.ok(post, `${when}：照送`);
    if (when === 'request') swap();
    reply(post, 200, { translation: 'Hello', sameLang: false });
    assert.equal(n.value, 'Hello', `${when}：寫到新欄位`);
    assert.equal(el._value, '你好', `${when}：舊欄位不動`);
    assert.deepEqual(env.by('inp-write'), [{ via: 'insertText', ok: true, exact: true }]);
    assert.equal(tipText(env), T('inpDone'));
    assert.equal(n.count('input'), 0, '監聽搬過去後也拆掉了');
    assert.equal(el.count('input'), 0, '舊欄位上的監聽已拆');
    cleanRun(env);
  }
});

test('G2 輸入框翻譯不接手：兩個同名同值、沒有替身、原欄位還在但值變了（另有同值欄位）、只剩不同名的欄位、舊欄位沒有 name／placeholder／aria-label → 照舊取消（changed）', async () => {
  const cases = [
    ['兩個同名同值', 'q', (env, el) => { el.remove(); addField(env, 'f1', WIKI_ATTRS, '你好', true); addField(env, 'f2', WIKI_ATTRS, '你好', false); }],
    ['沒有替身', 'q', (env, el) => { el.remove(); }],
    ['原欄位還在但值變了', 'q', (env, el) => { el._value = '別的字'; addField(env, 'f2', WIKI_ATTRS, '你好', false); }],
    ['只剩不同名的欄位', 'q', (env, el) => { el.remove(); addField(env, 'f1', { ...WIKI_ATTRS, name: 'go' }, '你好', true); }],
    ['舊欄位沒有三個屬性', 'bare', (env, el) => { el.remove(); addField(env, 'box', {}, '你好', true); }],
  ];
  for (const [name, id, change] of cases) {
    const env = makeEnv({ gmStore: known(), page: wikiPage });
    const el = byId(env, id);
    focusType(env, el, '你好');
    assert.equal(altI(env, el).defaultPrevented, true, `${name}：前提：觸發`);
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

test('0.15.61 Claude Code 無法使用：帶 fallback:plamo 的結果寫回後提示多一行「暫時用本機模型」；CLAUDE_NOT_LOGGED_IN 顯示原因', async () => {
  const env = makeEnv({ gmStore: known() });
  const el = byId(env, 'in');
  focusType(env, el, '你好嗎');
  altI(env, el);
  const post = await toPost(env, SETTINGS());
  reply(post, 200, { translation: 'How are you?', sameLang: false, fallback: 'plamo' });
  assert.equal(el.value, 'How are you?');
  assert.equal(tipText(env), `${T('inpDone')}\n${T('fallbackPlamo')}`);
  const bad = makeEnv({ gmStore: known() });
  const el2 = byId(bad, 'in');
  focusType(bad, el2, '你好嗎');
  altI(bad, el2);
  const post2 = await toPost(bad, SETTINGS());
  reply(post2, 503, { error: { code: 'CLAUDE_NOT_LOGGED_IN', message: 'x' } });
  assert.equal(el2.value, '你好嗎');
  assert.equal(tipText(bad), T('claudeNotLoggedIn'));
});

// 網站小視窗裡的提示（plans/yakuru-hosts-in-dialogs.md 步驟 2）
const boxPage = (tag, attrs, make) => (h, dom) => {
  fieldsPage(h, dom);
  const field = h('input', { id: 'din' });
  const row = h('div', { id: 'row' }, make ? make(h, field) : field);
  dom.box = h(tag, { id: 'dlg', ...attrs }, row, h('p', { id: 'dtext' }, '小視窗裡的字'));
  dom.body.appendChild(dom.box);
};
const atHtml = (env, note) => {
  assert.equal(host(env).parentNode, env.dom.html, `${note}：在最外層`);
  assert.equal(host(env).getAttribute('popover'), null, `${note}：沒有 popover`);
};
async function translateIn(env, id, reqReply) {
  const el = byId(env, id);
  focusType(env, el, '你好嗎');
  altI(env, el);
  const post = await toPost(env);
  if (reqReply) reply(post, 200, { translation: 'How are you?', sameLang: false });
  return { el, post };
}

test('小視窗：輸入框在 role=dialog、原生 dialog、開著的 popover 裡 → 提示搬到輸入框旁邊、popover 開著；時間到收起就搬回；網站「點外面就關」不觸發、點擊不往上冒泡', async () => {
  for (const [tag, attrs, open, kind] of [['div', { role: 'dialog' }, false, 'role'], ['dialog', { open: '' }, false, 'dialog'], ['div', { popover: 'auto' }, true, 'popover']]) {
    const env = makeEnv({ gmStore: known(), page: boxPage(tag, attrs), execMode: 'false' });
    if (open) env.dom.box._popOpen = true;
    await translateIn(env, 'din', true);
    const hEl = host(env);
    assert.ok(tipShown(env));
    assert.equal(hEl.parentNode, byId(env, 'row'), `${kind}：掛在輸入框的上一層`);
    assert.equal(hEl.getAttribute('popover'), 'manual');
    assert.equal(hEl.matches(':popover-open'), true);
    assert.deepEqual(env.by('inp-host'), [{ action: 'mount' }, { action: 'into', kind }]);
    assert.equal(env.pop.calls.length, 1, '同一個位置不重開');
    const paths = [];
    const bubbled = [];
    env.dom.document.addEventListener('pointerdown', (e) => paths.push(e.composedPath().includes(env.dom.box)), true);
    byId(env, 'row').addEventListener('click', () => bubbled.push('row'));
    assert.ok(undoShown(env));
    env.dom.fire(undoBtn(env), 'pointerdown');
    env.dom.fire(undoBtn(env), 'click');
    assert.deepEqual(paths, [true]);
    assert.deepEqual(bubbled, []);
    assert.equal(byId(env, 'din').value, '你好嗎', '復原有做');
    env.clock.runTimers();
    assert.ok(!tipShown(env));
    atHtml(env, '收起後');
    assert.equal(env.by('inp-host').pop().action, 'back');
    cleanRun(env);
  }
});

test('小視窗：輸入框不在小視窗裡、小視窗沒開 → 提示宿主在最外層、沒有 popover、不呼叫 showPopover、點擊照常冒泡', async () => {
  for (const [page, id] of [[boxPage('div', { role: 'dialog' }), 'in'], [boxPage('dialog', {}), 'din'], [boxPage('div', { popover: 'auto' }), 'din']]) {
    const env = makeEnv({ gmStore: known(), page, execMode: 'false' });
    await translateIn(env, id, true);
    assert.ok(tipShown(env));
    atHtml(env, id);
    const bubbled = [];
    env.dom.document.addEventListener('click', () => bubbled.push('doc'));
    env.dom.fire(undoBtn(env), 'click');
    assert.deepEqual(bubbled, ['doc']);
    env.clock.runTimers();
    assert.deepEqual(env.by('inp-host'), [{ action: 'mount' }]);
    assert.equal(env.pop.calls.length, 0);
    cleanRun(env);
  }
});

test('小視窗：瀏覽器沒有 popover、開不起來、丟例外 → 提示照樣在最外層出現', async () => {
  for (const mode of ['none', 'refuse', 'throws']) {
    const env = makeEnv({ gmStore: known(), page: boxPage('div', { role: 'dialog' }), popover: mode !== 'none' });
    if (env.pop) env.pop[mode] = true;
    await translateIn(env, 'din', true);
    assert.ok(tipShown(env), mode);
    atHtml(env, mode);
    if (env.pop) assert.equal(env.pop.calls.length, 1, '同一個位置不再試');
    cleanRun(env);
  }
});

test('小視窗：宿主被網站從小視窗清掉 → 下一個提示在最外層、不再搬進同一個位置、不扣補回次數；整個小視窗被移除也一樣回最外層', async () => {
  const env = makeEnv({ gmStore: known(), page: boxPage('div', { role: 'dialog' }) });
  const { post } = await translateIn(env, 'din');
  host(env).remove();
  reply(post, 200, { translation: 'How are you?', sameLang: false });
  assert.ok(tipShown(env));
  atHtml(env, '被清掉');
  assert.deepEqual(env.by('inp-host').map((d) => d.action), ['mount', 'into', 'evicted']);
  const gone = makeEnv({ gmStore: known(), page: boxPage('div', { role: 'dialog' }) });
  await translateIn(gone, 'din', true);
  gone.dom.box.remove();
  await translateIn(gone, 'in', true);
  assert.ok(tipShown(gone));
  atHtml(gone, '小視窗移除');
  assert.ok(!gone.by('inp-host').some((d) => d.action === 'readd'));
  cleanRun(env);
  cleanRun(gone);
});

test('小視窗：輸入框外面包著可點的 label、按鈕 → 提示掛在它們外面', async () => {
  const env = makeEnv({ gmStore: known(), page: boxPage('div', { role: 'dialog' }, (h, field) => h('label', {}, field)) });
  await translateIn(env, 'din', true);
  assert.equal(host(env).parentNode, byId(env, 'row'));
  cleanRun(env);
});
