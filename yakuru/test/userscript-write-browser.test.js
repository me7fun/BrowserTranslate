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
const WRITE_PATH = '/write';
const HOST_ID = 'yakuru-write';
const KNOWN_TYPES = ['password', 'email', 'number', 'tel', 'url', 'search', 'text', 'hidden', 'date', 'checkbox'];

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function makeTarget(obj) {
  obj.ls = [];
  obj.addEventListener = function add(type, fn, opts) {
    if (this.throwOn && this.throwOn.includes(type)) throw new Error(`假環境：不給聽 ${type}`);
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
  let document = null;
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
      this.hidden = false;
    }
    get value() { return this._value; }
    set value(v) { rec.pageSets.push(String(v)); this._value = String(v); this.selectionStart = this.selectionEnd = this._value.length; }
    get maxLength() {
      const v = this.attrs.maxlength;
      return v !== undefined && /^\d+$/.test(v) ? Number(v) : -1;
    }
    get readOnly() { return this.attrs.readonly !== undefined; }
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
    select() { rec.selects.push(this); }
    getBoundingClientRect() { return { ...this.rect }; }
    focus(opts) {
      rec.focusCalls.push({ el: this, opts });
      if (this.noFocus || !this.isConnected) return;
      let n = this;
      let inner = this;
      for (let p = this.parentNode; p; p = p.parentNode || null) {
        if (p.nodeType === 11) { p.activeElement = inner; inner = p.host; n = p.host; p = p.host; }
        if (!p) break;
      }
      document.activeElement = n;
    }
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
  document = makeTarget({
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
  class DomEvt {
    constructor(type, init = {}) { this.type = type; this.bubbles = !!init.bubbles; this.composed = !!init.composed; }
    preventDefault() { this.defaultPrevented = true; }
    stopPropagation() { this.stopped = true; }
    stopImmediatePropagation() { this.stopped = true; this.stoppedNow = true; }
  }
  function fire(target, type, init = {}) {
    const full = [];
    for (let n = target; n; n = n.parentNode || n.host || null) full.push(n);
    if (full[full.length - 1] === html) full.push(document);
    if (full[full.length - 1] === document && win) full.push(win);
    const seen = pathOf(target);
    const ev = Object.assign(new DomEvt(type, init), { isTrusted: true }, init, {
      target: retarget(target), defaultPrevented: false, stopped: false, stoppedNow: false, composedPath: () => seen.slice(),
    });
    const order = [];
    for (let i = full.length - 1; i >= 0; i--) order.push([full[i], true]);
    const bubble = init.bubbles === false ? full.slice(0, 1) : full;
    for (const n of bubble) order.push([n, false]);
    let last = null;
    for (const [node, capture] of order) {
      if (ev.stopped && node !== last) break;
      last = node;
      for (const l of [...node.ls]) {
        if (ev.stoppedNow) break;
        if (l.type === type && l.capture === capture) l.fn(ev);
      }
      if (ev.stoppedNow) break;
    }
    return ev;
  }
  return { El, Text, DomEvt, html, head, body, document, fire, setWin: (w) => { win = w; }, setHook: (fn) => { hook = fn; } };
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
async function settle(env, rounds = 3) {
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
    h('p', { id: 'p1' }, '一段可以反白的文字'),
    h('form', { id: 'form' },
      h('input', { id: 'in' }),
      h('textarea', { id: 'ta' }),
    ),
    h('input', { id: 'other' }),
    h('input', { id: 'pw', type: 'password' }),
    h('input', { id: 'email', type: 'email' }),
    h('div', { id: 'ce', contenteditable: 'true' }, '可編輯'),
    h('button', { id: 'btn' }, 'OK'),
  ));
}

function makeEnv({ href = 'https://example.com/chat', gmStore = {}, page = fieldsPage, execMode = 'ok', pageFetch, clipboard = 'ok', winThrowOn, beforeScript, iframe = false, popover = true } = {}) {
  const rec = { dispatched: [], pageSets: [], nativeSets: [], ranges: [], focusCalls: [], execCalls: [], selects: [], clip: [] };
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
  const env = { execMode, selText: '' };
  const win = makeTarget({ fetch: pageFetch, innerHeight: 800, innerWidth: 1200 });
  if (winThrowOn) win.throwOn = winThrowOn;
  win.top = !iframe ? win : (iframe === 'same-large' || iframe === 'same-small')
    ? { location: { origin: u.origin }, innerWidth: 1200, innerHeight: 800, postMessage() {}, document: { documentElement: { getAttribute: () => null } } } : {};
  if (iframe === 'same-small') { win.innerWidth = 300; win.innerHeight = 150; }
  win.self = win;
  win.open = () => null;
  win.getSelection = () => {
    const text = env.selText;
    const p1 = dom.document.getElementById('p1') || dom.body;
    const range = {
      startContainer: p1, endContainer: p1, commonAncestorContainer: p1, startOffset: 0, endOffset: 1,
      getBoundingClientRect: () => ({ top: 10, bottom: 20, left: 10, right: 50, width: 40, height: 10 }),
      getClientRects: () => [],
    };
    return { isCollapsed: !text, rangeCount: text ? 1 : 0, getRangeAt: () => range, toString: () => text };
  };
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
    rec.execCalls.push({ cmd, ui, value, el, start: el && el.selectionStart, end: el && el.selectionEnd });
    if (cmd === 'copy') return env.copyOk !== false;
    if (cmd !== 'insertText') return false;
    const mode = env.execMode;
    if (mode === 'false') return false;
    if (mode === 'false-changed') { el._value = 'site changed it'; return false; }
    let ins = mode === 'truncate' ? String(value).slice(0, 5) : String(value);
    if (el.tagName === 'INPUT') ins = ins.replace(/[\r\n]/g, '');
    el._value = el._value.slice(0, el.selectionStart) + ins + el._value.slice(el.selectionEnd);
    el.selectionStart = el.selectionEnd = el.selectionStart + ins.length;
    dom.fire(el, 'input', { inputType: 'insertText' });
    return true;
  };
  function HTMLInputElement() {}
  function HTMLTextAreaElement() {}
  const nativeDesc = {
    get() { return this._value; },
    set(v) {
      rec.nativeSets.push({ id: this.id, v: String(v) });
      this._value = this.tagName === 'INPUT' ? String(v).replace(/[\r\n]/g, '') : String(v);
      this.selectionStart = this.selectionEnd = this._value.length;
    },
    configurable: true,
  };
  Object.defineProperty(HTMLInputElement.prototype, 'value', nativeDesc);
  Object.defineProperty(HTMLTextAreaElement.prototype, 'value', nativeDesc);
  const navigator = { language: 'en-US' };
  if (clipboard) {
    navigator.clipboard = {
      writeText: (s) => { rec.clip.push(s); return clipboard === 'ok' ? Promise.resolve() : Promise.reject(new Error('denied')); },
    };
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
    Event: dom.DomEvt,
    getComputedStyle: () => ({ display: 'block', visibility: 'visible', contentVisibility: 'visible', fontSize: '16px', lineHeight: '24px' }),
    location: loc,
    navigator,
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
  if (beforeScript) beforeScript(win, dom);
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
const writeReqs = (env) => env.requests.filter((r) => r.path === WRITE_PATH);
const settingsReqs = (env) => env.requests.filter((r) => r.path === '/api/settings');

const SETTINGS = (patch = {}) => ({
  settings: {
    token: SECRET,
    general: { targetLang: 'zh-TW', uiLang: 'en', displayMode: 'dual', disabledSites: [], ...(patch.general || {}) },
    concurrency: 2,
    timeouts: { webpage: 60, selection: 30, input: 30, write: 60, subtitles: 180, image: 120, live: 60, ...(patch.timeouts || {}) },
    webpage: { scope: 'main', continuous: true, autoTranslate: false, minChars: 2, immediateChars: 4999, translateToBottom: false },
    floatingBall: { enabled: true, side: 'right', opacity: 85, hiddenSites: [] },
    selection: { enabled: true, trigger: 'click', blockedSites: [], translateSameLang: false },
    input: { enabled: true, targetLang: 'en', shortcut: 'Alt+I', blockedSites: [], ...(patch.input || {}) },
    ...(patch.noWrite ? {} : { write: { enabled: true, shortcut: 'Alt+W', targetLang: 'auto', tone: 'neutral', thinking: true, blockedSites: [], ...(patch.write || {}) } }),
  },
  meta: {},
});
const cacheOf = (patch) => JSON.stringify(us.settingsCacheFrom(SETTINGS(patch).settings));
const paired = (extra = {}) => ({ serverOrigin: ORIGIN, token: SECRET, uiLang: 'en', ...extra });
const known = (patch, extra = {}) => paired({ settingsCache: cacheOf(patch), ...extra });

function focusType(env, el, text) {
  el.focus();
  env.dom.fire(el, 'focusin');
  if (text !== undefined) {
    el._value = text;
    el.selectionStart = el.selectionEnd = text.length;
  }
}

let stamp = 1000;
function press(env, el, init) {
  return env.dom.fire(el, 'keydown', { key: '', code: '', altKey: false, ctrlKey: false, shiftKey: false, metaKey: false, repeat: false, isComposing: false, timeStamp: (stamp += 50), ...init });
}
const altW = (env, el, init = {}) => press(env, el, { key: 'w', code: 'KeyW', altKey: true, ...init });

const host = (env) => env.dom.document.getElementById(HOST_ID);
const root = (env) => host(env)._shadow;
const q = (env, cls) => [...root(env).descendants()].find((n) => n.classList.contains(cls));
const panel = (env) => q(env, 'panel');
const shown = (env) => !!host(env) && panel(env).classList.contains('show');
const draft = (env) => q(env, 'draft');
const ref = (env) => q(env, 'ref');
const res = (env) => q(env, 'res');
const statusText = (env) => q(env, 'status').textContent;
const buttons = (env) => [...root(env).descendants()].filter((n) => n.tagName === 'BUTTON');
const btn = (env, key) => buttons(env).find((b) => b.textContent === T(key));
const actBtn = (env, key) => buttons(env).find((b) => b.classList.contains('act') && b.textContent === T(key));
const selects = (env) => [...root(env).descendants()].filter((n) => n.tagName === 'SELECT');
const toast = (env) => q(env, 'toast');
const T = (key) => us.t(key, 'en');
const typeIn = (env, ta, text) => { ta._value = text; env.dom.fire(ta, 'input', { inputType: 'insertText' }); };
const click = (env, b, init = {}) => env.dom.fire(b, 'click', init);

async function openOn(env, id, text, settings = SETTINGS()) {
  const el = id ? byId(env, id) : env.dom.body;
  if (id) focusType(env, el, text);
  else env.dom.document.activeElement = env.dom.body;
  const ev = altW(env, el);
  assert.equal(ev.defaultPrevented, true, '快照知道：攔下快速鍵');
  assert.ok(shown(env), '面板馬上出現');
  await settle(env);
  if (settings) reply(lastLive(env, '/api/settings'), 200, settings);
  return { el, ev };
}

function generate(env) {
  click(env, btn(env, 'wrtGenerate'));
  return lastLive(env, WRITE_PATH);
}

function noLeak(env, ...secrets) {
  const all = JSON.stringify(env.logs);
  for (const s of [SECRET, ...secrets]) assert.ok(!all.includes(s), `console 洩漏：${String(s).slice(0, 20)}…`);
}

function cleanRun(env) {
  for (const e of ['wrt-error', 'inp-error', 'sel-error', 'web-error']) assert.deepEqual(env.by(e), [], e);
}

test('閒置：從 bootLoader 進入，寫作模組有啟動、在 window 捕獲階段聽 keydown／keyup／keypress；0 請求、通行碼讀 0 次、沒有計時器、沒有掛宿主；平常打字不叫出', async () => {
  const env = makeEnv({ gmStore: known() });
  assert.deepEqual(env.by('wrt-init'), [{ known: true, reason: null, insert: true }]);
  for (const t of ['keydown', 'keyup', 'keypress']) assert.ok(env.win.ls.some((l) => l.type === t && l.capture), t);
  assert.equal(host(env), null);
  await settle(env);
  assert.equal(env.requests.length, 0);
  assert.equal(env.reads.token || 0, 0);
  assert.equal(env.clock.timers.size, 0);
  const el = byId(env, 'in');
  focusType(env, el, 'hello');
  for (const k of 'wjk') assert.equal(press(env, el, { key: k, code: `Key${k.toUpperCase()}` }).defaultPrevented, false);
  assert.equal(press(env, el, { key: 'w', code: 'KeyW', ctrlKey: true, altKey: true }).defaultPrevented, false, 'AltGr+W');
  assert.equal(altW(env, el, { isTrusted: false }).defaultPrevented, false, '假按鍵');
  assert.equal(altW(env, el, { repeat: true }).defaultPrevented, false, '按住重複');
  assert.equal(altW(env, el, { isComposing: true }).defaultPrevented, false, '組字中');
  await settle(env);
  assert.equal(env.requests.length, 0);
  assert.equal(host(env), null);
  assert.equal(env.clock.timers.size, 0);
  assert.equal(env.reads.token || 0, 0);
  cleanRun(env);
});

test('A126 同源而且佔最上層一半以上的 iframe：寫作模組照常啟動（帶「插入」）、Alt+W 叫出面板；跨網域、同源但不到一半的 iframe 不啟動', async () => {
  const env = makeEnv({ gmStore: known(), iframe: 'same-large' });
  assert.deepEqual(env.by('wrt-init'), [{ known: true, reason: null, insert: true }], '和輸入框翻譯接上「插入」');
  await settle(env);
  assert.equal(env.requests.length, 0);
  const el = byId(env, 'in');
  focusType(env, el, '我想約明天開會');
  assert.equal(altW(env, el).defaultPrevented, true);
  assert.ok(shown(env), '面板出現');
  assert.equal(settingsReqs(env).length, 1);
  for (const iframe of [true, 'same-small']) {
    const f = makeEnv({ gmStore: known(), iframe });
    assert.deepEqual(f.by('wrt-init'), [], String(iframe));
    assert.equal(f.reads.settingsCache || 0, 0);
    assert.equal(f.requests.length, 0);
  }
});

test('叫出（快照知道）：Alt+W 攔下、面板馬上出現（closed shadow root、all:initial、焦點進草稿），焦點輸入框的值放進草稿；同時讀一次最新設定', async () => {
  const env = makeEnv({ gmStore: known() });
  env.selText = '頁面上的選取（焦點在輸入框時不讀）';
  const el = byId(env, 'in');
  focusType(env, el, '我想約明天開會');
  const ev = altW(env, el);
  assert.equal(ev.defaultPrevented, true);
  assert.equal(ev.stoppedNow, true, '網頁收不到這個快速鍵');
  const hEl = host(env);
  assert.equal(hEl.parentNode, env.dom.html);
  assert.equal(hEl._shadow.mode, 'closed');
  assert.equal(hEl.shadowRoot, null);
  assert.equal(hEl.style.props.all, 'initial');
  assert.ok(shown(env));
  assert.equal(panel(env).getAttribute('role'), 'dialog');
  assert.equal(draft(env)._value, '我想約明天開會');
  assert.equal(ref(env)._value, '', '焦點在輸入框：不讀選取文字');
  assert.equal(env.dom.document.activeElement, hEl, '焦點進了面板');
  assert.equal(root(env).activeElement, draft(env), '焦點在草稿欄');
  assert.equal(settingsReqs(env).length, 1, '開面板時讀一次設定');
  assert.equal(writeReqs(env).length, 0);
  assert.deepEqual(env.by('wrt-open'), [{ fresh: false, target: true, insert: true, draftChars: 7, refChars: 0, refTrimmed: false }]);
  assert.ok(btn(env, 'wrtInsert').hidden, '還沒有結果：沒有插入鈕');
  assert.ok(btn(env, 'wrtCopy').hidden);
  assert.equal(q(env, 'count').textContent, '0/6000');
  cleanRun(env);
});

test('拿到最新設定之前不送（修訂 15）：先按產生 → 顯示確認設定中、按鈕變取消；設定回來才送 POST（body 白名單、無原型標頭、等待上限＝timeouts.write＋15 秒）；結果放進可改的結果欄', async () => {
  const env = makeEnv({ gmStore: known() });
  const el = byId(env, 'in');
  focusType(env, el, '我想約明天開會');
  altW(env, el);
  await settle(env);
  click(env, btn(env, 'wrtGenerate'));
  assert.equal(writeReqs(env).length, 0, '設定還沒回來：不送');
  assert.equal(statusText(env), T('wrtChecking'));
  assert.ok(btn(env, 'wrtCancel'), '等待中按鈕變「取消」');
  reply(lastLive(env, '/api/settings'), 200, SETTINGS({ timeouts: { write: 90 }, write: { tone: 'formal', targetLang: 'en' } }));
  const post = lastLive(env, WRITE_PATH);
  assert.ok(post, '設定回來後送出');
  assert.deepEqual(post.body, { action: 'polish', text: '我想約明天開會', targetLang: 'en', tone: 'formal' }, '沒選過的語言與語氣照最新設定；沒有參考內容就不帶');
  assert.equal(Object.getPrototypeOf(post.opts), null);
  assert.equal(Object.getPrototypeOf(post.opts.headers), null);
  assert.equal(post.opts.headers['X-Token'], SECRET);
  assert.equal(post.opts.method, 'POST');
  assert.equal(post.opts.timeout, 90 * 1000 + 15000);
  assert.equal(post.opts.anonymous, true);
  assert.equal(statusText(env), T('wrtLoading'));
  reply(post, 200, { text: 'Could we meet tomorrow?' });
  assert.equal(res(env)._value, 'Could we meet tomorrow?');
  assert.equal(statusText(env), T('wrtDone'));
  assert.ok(!btn(env, 'wrtInsert').hidden && !btn(env, 'wrtCopy').hidden && !btn(env, 'wrtRegenerate').hidden);
  assert.ok(btn(env, 'wrtGenerate'), '按鈕變回「產生」');
  assert.equal(el._value, '我想約明天開會', '產生不動網頁');
  assert.deepEqual(env.by('wrt-send').map((d) => Object.keys(d).sort()), [['action', 'chars', 'lang', 'refChars', 'timeoutMs', 'tone']]);
  cleanRun(env);
});

test('設定讀不到 → 提示、不送（再按一次會重讀）；最新設定說停用／這個網站被擋／舊伺服器 → 關面板並提示，焦點還給原輸入框', async () => {
  const env = makeEnv({ gmStore: known() });
  const el = byId(env, 'in');
  focusType(env, el, '草稿');
  altW(env, el);
  await settle(env);
  reply(lastLive(env, '/api/settings'), 500, {});
  assert.equal(statusText(env), T('serverDown'));
  click(env, btn(env, 'wrtGenerate'));
  assert.equal(writeReqs(env).length, 0);
  assert.equal(settingsReqs(env).length, 2, '再按產生：重讀一次設定');
  reply(lastLive(env, '/api/settings'), 200, SETTINGS());
  assert.ok(lastLive(env, WRITE_PATH), '重讀成功就送');

  for (const [name, settings, key] of [
    ['剛關掉', SETTINGS({ write: { enabled: false } }), 'wrtTurnedOff'],
    ['網站剛被擋', SETTINGS({ write: { blockedSites: ['example.com'] } }), 'wrtTurnedOff'],
    ['全站停用', SETTINGS({ general: { disabledSites: ['example.com'] } }), 'wrtTurnedOff'],
    ['舊伺服器', SETTINGS({ noWrite: true }), 'serverOutdated'],
  ]) {
    const e2 = makeEnv({ gmStore: known() });
    const el2 = byId(e2, 'in');
    focusType(e2, el2, '草稿');
    altW(e2, el2);
    await settle(e2);
    click(e2, btn(e2, 'wrtGenerate'));
    reply(lastLive(e2, '/api/settings'), 200, settings);
    assert.ok(!shown(e2), `${name}：關面板`);
    assert.equal(writeReqs(e2).length, 0, `${name}：不送`);
    assert.ok(toast(e2).classList.contains('show'), name);
    assert.equal(toast(e2).textContent, T(key), name);
    assert.equal(e2.dom.document.activeElement, el2, `${name}：焦點還給原輸入框`);
    assert.equal(draft(e2)._value, '', `${name}：草稿不留`);
    e2.clock.runTimers(4000);
    assert.ok(!toast(e2).classList.contains('show'), '提示約 4 秒後收掉');
    cleanRun(e2);
  }
});

test('攔鍵前先看快照：功能關、全站停用、寫作輔助停用、快速鍵不使用 → 不攔、不叫出、不請求；換成 Alt+J 時 Alt+W 不攔、Alt+J 才叫出', async () => {
  for (const [name, patch] of [
    ['功能關', { write: { enabled: false } }],
    ['全站停用', { general: { disabledSites: ['example.com'] } }],
    ['寫作輔助停用', { write: { blockedSites: ['example.com'] } }],
    ['快速鍵不使用', { write: { shortcut: 'off' } }],
  ]) {
    const env = makeEnv({ gmStore: known(patch) });
    const el = byId(env, 'in');
    focusType(env, el, '你好');
    assert.equal(altW(env, el).defaultPrevented, false, name);
    await settle(env);
    assert.equal(env.requests.length, 0, name);
    assert.equal(host(env), null, name);
  }
  const env = makeEnv({ gmStore: known({ write: { shortcut: 'Alt+J' } }) });
  const el = byId(env, 'in');
  focusType(env, el, '你好');
  assert.equal(altW(env, el).defaultPrevented, false);
  assert.equal(host(env), null);
  assert.equal(press(env, el, { key: 'j', code: 'KeyJ', altKey: true }).defaultPrevented, true);
  assert.ok(shown(env));
});

test('快照不知道（從沒讀過設定、舊版腳本寫的快照）：不攔按鍵、先讀設定；上下文在按鍵當下就抄下（之後焦點與值變了也一樣）；允許才開面板、這時不再讀第二次', async () => {
  const env = makeEnv({ gmStore: paired() });
  assert.deepEqual(env.by('wrt-init'), [{ known: false, reason: null, insert: true }]);
  const el = byId(env, 'in');
  focusType(env, el, '按鍵當下的字');
  const ev = altW(env, el);
  assert.equal(ev.defaultPrevented, false, '快照不知道：不攔');
  assert.equal(host(env), null);
  await settle(env);
  focusType(env, byId(env, 'other'), '後來的字');
  el._value = '按鍵當下的字w';
  reply(lastLive(env, '/api/settings'), 200, SETTINGS());
  assert.ok(shown(env));
  assert.equal(draft(env)._value, '按鍵當下的字', '草稿是按鍵當下的值');
  assert.equal(settingsReqs(env).length, 1, '剛讀到的就是最新設定：不再讀');
  assert.ok(env.gmStore.settingsCache.includes('"write"'), '快照寫進 write 區塊');
  assert.ok(!env.gmStore.settingsCache.includes(SECRET));
  const post = generate(env);
  assert.ok(post);
  reply(post, 200, { text: 'Result' });
  click(env, btn(env, 'wrtInsert'));
  assert.equal(statusText(env), T('wrtInsertChanged'), '值在叫出之後變了：不插入');
  assert.equal(el._value, '按鍵當下的字w');
  assert.ok(shown(env), '面板留著，可以改用複製');
  click(env, btn(env, 'wrtClose'));
  focusType(env, el, 'x');
  assert.equal(altW(env, el).defaultPrevented, true);

  const old = makeEnv({ gmStore: paired() });
  focusType(old, byId(old, 'in'), 'a');
  altW(old, byId(old, 'in'));
  await settle(old);
  reply(lastLive(old, '/api/settings'), 200, SETTINGS({ noWrite: true }));
  assert.equal(host(old), null);
  assert.equal(old.by('wrt-settings').pop().reason, 'no-write');
  const np = makeEnv({ gmStore: {} });
  focusType(np, byId(np, 'in'), 'a');
  altW(np, byId(np, 'in'));
  await settle(np);
  assert.equal(np.requests.length, 0);
  assert.equal(host(np), null);
});

test('參考內容（修訂 5）：焦點不在輸入框時讀頁面的選取文字、預選「照要點寫／回覆」、沒有插入鈕；超過 6000 字截斷並提示；焦點在密碼欄、可編輯區塊、email 欄時不讀也不能插入', async () => {
  const env = makeEnv({ gmStore: known() });
  env.selText = '  Could you send me the report   by Friday?  ';
  await openOn(env, null);
  assert.equal(ref(env)._value, 'Could you send me the report by Friday?');
  assert.equal(draft(env)._value, '');
  assert.equal(actBtn(env, 'wrtActCompose').getAttribute('aria-pressed'), 'true');
  assert.equal(statusText(env), T('wrtHint'));
  typeIn(env, draft(env), '好，週五前寄');
  const post = generate(env);
  assert.deepEqual(post.body, { action: 'compose', text: '好，週五前寄', reference: 'Could you send me the report by Friday?', targetLang: 'auto', tone: 'neutral' });
  reply(post, 200, { text: 'Sure, I will send it by Friday.' });
  assert.ok(btn(env, 'wrtInsert').hidden, '沒有目標輸入框：沒有插入');
  assert.ok(!btn(env, 'wrtCopy').hidden);
  click(env, btn(env, 'wrtRefClear'));
  assert.equal(ref(env)._value, '');

  const big = makeEnv({ gmStore: known() });
  big.selText = 'a'.repeat(7000);
  await openOn(big, null);
  assert.equal(ref(big)._value.length, 6000);
  assert.equal(statusText(big), T('wrtRefTrimmed'));
  assert.equal(big.by('wrt-open')[0].refTrimmed, true);

  for (const id of ['pw', 'ce', 'email']) {
    const e = makeEnv({ gmStore: known() });
    e.selText = 'secret-ish selection';
    const el = byId(e, id);
    focusType(e, el, id === 'ce' ? undefined : 'p@ss');
    altW(e, el);
    assert.ok(shown(e), id);
    assert.equal(ref(e)._value, '', `${id}：焦點在輸入框，不讀選取`);
    assert.equal(draft(e)._value, '', `${id}：不合格的欄位不帶進草稿`);
    assert.equal(e.by('wrt-open')[0].target, false, id);
  }
});

test('草稿檢查：空的不送、超過 4000 字不送、參考內容超過 6000 字不送（都提示）；字數顯示超過時變紅', async () => {
  const env = makeEnv({ gmStore: known() });
  await openOn(env, 'in', '');
  click(env, btn(env, 'wrtGenerate'));
  assert.equal(statusText(env), T('wrtEmpty'));
  typeIn(env, draft(env), 'x'.repeat(4001));
  assert.ok([...root(env).descendants()].some((n) => n.classList.contains('count') && n.classList.contains('over')));
  click(env, btn(env, 'wrtGenerate'));
  assert.equal(statusText(env), T('wrtDraftTooLong'));
  typeIn(env, draft(env), 'x'.repeat(4000));
  typeIn(env, ref(env), 'y'.repeat(6001));
  click(env, btn(env, 'wrtGenerate'));
  assert.equal(statusText(env), T('wrtRefTooLong'));
  assert.equal(writeReqs(env).length, 0);
  typeIn(env, ref(env), 'y'.repeat(6000));
  assert.ok(generate(env), '剛好等於上限可以送');
});

test('編號失效（修訂 18）：取消後舊回應丟掉；Ctrl+Enter 等待中＝取消；關面板中止請求，重開後舊的設定回應不影響新面板；換頁關閉', async () => {
  const env = makeEnv({ gmStore: known() });
  await openOn(env, 'in', '草稿');
  const p1 = generate(env);
  click(env, btn(env, 'wrtCancel'));
  assert.equal(p1.aborted, true);
  assert.equal(statusText(env), T('wrtCancelled'));
  reply(p1, 200, { text: 'late' });
  assert.equal(res(env)._value, '', '取消後回來的結果丟掉');
  const e1 = press(env, draft(env), { key: 'Enter', code: 'Enter', ctrlKey: true });
  assert.equal(e1.defaultPrevented, true);
  const p2 = lastLive(env, WRITE_PATH);
  assert.ok(p2 && p2 !== p1);
  press(env, draft(env), { key: 'Enter', code: 'Enter', metaKey: true });
  assert.equal(p2.aborted, true, 'Cmd+Enter 也算');
  const p3 = generate(env);
  reply(p3, 200, { text: 'first' });
  click(env, btn(env, 'wrtRegenerate'));
  const p4 = lastLive(env, WRITE_PATH);
  assert.ok(p4 && p4 !== p3);
  reply(p4, 200, { text: 'second' });
  assert.equal(res(env)._value, 'second');
  const p5 = generate(env);
  click(env, btn(env, 'wrtClose'));
  assert.equal(p5.aborted, true);
  assert.ok(!shown(env));
  const el = byId(env, 'in');
  focusType(env, el, '新的');
  altW(env, el);
  const s1 = lastLive(env, '/api/settings');
  click(env, btn(env, 'wrtClose'));
  assert.equal(s1.aborted, true, '關面板也中止設定請求');
  altW(env, el);
  const s2 = lastLive(env, '/api/settings');
  reply(s1, 200, SETTINGS({ write: { enabled: false } }));
  assert.ok(shown(env), '舊面板的設定回應丟掉');
  reply(s2, 200, SETTINGS());
  const p6 = generate(env);
  env.loc.href = 'https://example.com/chat/other';
  env.dom.fire(env.win, 'popstate', { bubbles: false });
  assert.ok(!shown(env));
  assert.equal(p6.aborted, true);
  assert.equal(env.by('wrt-close').pop().why, 'nav');
  cleanRun(env);
});

test('按鍵隔離（修訂 8）：面板裡打空白、字母、Alt+A、Alt+I 不 preventDefault、網頁（window 捕獲與 document）收不到；Esc／叫出鍵關閉並把焦點還給原輸入框；組字中的 Esc、假的 Esc 不關；面板元素沒有 keydown 監聽', async () => {
  const env = makeEnv({ gmStore: known() });
  const seen = [];
  env.win.addEventListener('keydown', (e) => seen.push(['win', e.key]), true);
  env.dom.document.addEventListener('keydown', (e) => seen.push(['doc', e.key]));
  env.dom.body.addEventListener('keyup', (e) => seen.push(['body-up', e.key]));
  env.win.addEventListener('keypress', (e) => seen.push(['win-press', e.key]), true);
  const { el } = await openOn(env, 'in', '草稿');
  seen.length = 0;
  const d = draft(env);
  for (const init of [{ key: ' ', code: 'Space' }, { key: 'a', code: 'KeyA' }, { key: 'j', code: 'KeyJ' }, { key: 'k', code: 'KeyK' }, { key: 'Tab', code: 'Tab' },
    { key: 'a', code: 'KeyA', altKey: true }, { key: 'i', code: 'KeyI', altKey: true }, { key: 'v', code: 'KeyV', ctrlKey: true }]) {
    const ev = press(env, d, init);
    assert.equal(ev.defaultPrevented, false, `${init.code}：不擋預設行為（打字、貼上、Tab 照常）`);
    assert.equal(ev.stoppedNow, true, init.code);
    const up = env.dom.fire(d, 'keyup', init);
    const kp = env.dom.fire(d, 'keypress', init);
    assert.equal(up.defaultPrevented || kp.defaultPrevented, false);
  }
  assert.deepEqual(seen, [], '網頁的監聽一個都沒收到');
  for (const n of [root(env), ...root(env).descendants()]) {
    for (const t of ['keydown', 'keyup', 'keypress']) assert.equal(n.count(t), 0, `${n.tagName}.${t}`);
  }
  assert.equal(press(env, d, { key: 'Escape', code: 'Escape', isComposing: true }).defaultPrevented, false);
  assert.equal(press(env, d, { key: 'Escape', code: 'Escape', isTrusted: false }).defaultPrevented, false);
  assert.ok(shown(env));
  const esc = press(env, d, { key: 'Escape', code: 'Escape' });
  assert.equal(esc.defaultPrevented, true);
  assert.ok(!shown(env));
  assert.equal(env.dom.document.activeElement, el, '焦點還給原輸入框');
  assert.equal(env.by('wrt-close').pop().why, 'esc');
  altW(env, el);
  assert.ok(shown(env));
  const again = altW(env, draft(env));
  assert.equal(again.defaultPrevented, true);
  assert.ok(!shown(env));
  assert.equal(env.dom.document.activeElement, el);
  seen.length = 0;
  press(env, el, { key: 'a', code: 'KeyA' });
  assert.deepEqual(seen, [['win', 'a'], ['doc', 'a']]);
  cleanRun(env);
});

test('自家模組防誤動（修訂 9）：焦點在面板裡時 Alt+A 不翻整頁、Alt+I 不觸發輸入框翻譯（連按空白也不會）、Shift 選字不出反白圖示；網頁翻譯不翻面板裡的字', async () => {
  const env = makeEnv({ gmStore: known() });
  await openOn(env, 'in', '你好');
  const d = draft(env);
  typeIn(env, d, '你好');
  press(env, d, { key: 'a', code: 'KeyA', altKey: true });
  for (let i = 0; i < 3; i++) press(env, d, { key: ' ', code: 'Space' });
  press(env, d, { key: 'i', code: 'KeyI', altKey: true });
  env.selText = 'hello world';
  env.dom.fire(d, 'keyup', { key: 'ArrowLeft', code: 'ArrowLeft', shiftKey: true });
  env.dom.fire(d, 'mouseup', { button: 0 });
  await settle(env);
  assert.deepEqual(env.by('web-trigger'), [], 'Alt+A 不翻整頁');
  assert.deepEqual(env.by('web-start'), []);
  assert.deepEqual(env.by('inp-trigger'), [], 'Alt+I（與連按空白）不觸發');
  assert.ok(env.by('sel-skip').some((s) => s.reason === 'own'), '反白翻譯當成自己的節點');
  assert.equal(env.dom.document.getElementById('yakuru-selection'), null, '沒有出反白圖示');
  assert.equal(env.requests.filter((r) => r.path !== '/api/settings').length, 0);
  click(env, btn(env, 'wrtClose'));
  const el = byId(env, 'in');
  el._value = '你好';
  assert.equal(press(env, el, { key: 'i', code: 'KeyI', altKey: true }).defaultPrevented, true);
  cleanRun(env);
});

test('插入（修訂 6、7、16）：元素還在、網址沒變、仍合格、值沒變 → focus() → 再驗一次 → insertText 換掉整個欄位；面板關閉、焦點留在輸入框、提示可按 Ctrl+Z；不送出表單、不模擬 Enter', async () => {
  const env = makeEnv({ gmStore: known() });
  const form = byId(env, 'form');
  const submits = [];
  form.submit = () => submits.push('submit');
  form.requestSubmit = () => submits.push('requestSubmit');
  form.addEventListener('submit', () => submits.push('event'));
  const { el } = await openOn(env, 'in', '我想約明天開會');
  env.dom.document.activeElement = env.dom.body;
  const post = generate(env);
  reply(post, 200, { text: 'Could we meet tomorrow?' });
  const keysBefore = env.rec.dispatched.length;
  click(env, btn(env, 'wrtInsert'));
  assert.equal(el._value, 'Could we meet tomorrow?');
  assert.deepEqual(env.rec.ranges.pop(), [0, '我想約明天開會'.length], '選取整個欄位');
  assert.deepEqual(env.rec.execCalls.filter((c) => c.cmd === 'insertText').map((c) => [c.value, c.el]), [['Could we meet tomorrow?', el]], 'insertText 只在焦點在目標上時呼叫');
  assert.deepEqual(env.rec.nativeSets.filter((s) => s.id), [], '主路徑不用原生 setter');
  assert.equal(env.rec.dispatched.length, keysBefore, '主路徑不自己派事件');
  assert.ok(!shown(env), '插入後面板關閉');
  assert.equal(env.dom.document.activeElement, el, '焦點留在輸入框');
  const tip = env.dom.document.getElementById('yakuru-input');
  assert.ok(tip, '借用輸入框翻譯的提示');
  assert.equal(us.t('wrtInserted', 'en'), [...tip._shadow.descendants()].find((n) => n.classList.contains('msg')).textContent);
  assert.deepEqual(env.by('wrt-insert'), [{ ok: true, via: 'insertText' }]);
  assert.deepEqual(env.by('inp-write'), [{ via: 'insertText', ok: true, exact: true, from: 'write' }]);
  assert.deepEqual(submits, [], '不送出表單');
  assert.ok(!env.rec.dispatched.some((d) => d.type === 'keydown'), '不模擬按鍵');
  noLeak(env, '我想約明天開會', 'Could we meet tomorrow?');
  cleanRun(env);
});

test('插入條件不成立就不寫（主路徑與備援都不寫），面板留著提示改用複製：值變了、元素被移除、變成不合格、焦點過不去（聚焦後再驗）、超過 maxlength；網址變了 → 面板關閉', async () => {
  const cases = [
    ['值變了', (env, el) => { el._value = '別的字'; }, 'wrtInsertChanged', 'check'],
    ['元素被移除', (env, el) => { el.remove(); }, 'wrtInsertChanged', 'check'],
    ['變成唯讀', (env, el) => { el.setAttribute('readonly', ''); }, 'wrtInsertChanged', 'check'],
    ['焦點過不去', (env, el) => { el.noFocus = true; }, 'wrtInsertChanged', 'write'],
    ['超過 maxlength', (env, el) => { el.setAttribute('maxlength', '5'); }, 'wrtInsertTooLong', 'write'],
  ];
  for (const [name, mutate, key, stage] of cases) {
    const env = makeEnv({ gmStore: known() });
    const { el } = await openOn(env, 'in', '原本的字');
    reply(generate(env), 200, { text: 'Result text' });
    mutate(env, el);
    const before = el._value;
    click(env, btn(env, 'wrtInsert'));
    assert.equal(el._value, before, `${name}：不寫`);
    assert.deepEqual(env.rec.execCalls.filter((c) => c.cmd === 'insertText'), [], `${name}：沒有 insertText`);
    assert.deepEqual(env.rec.nativeSets.filter((s) => s.id), [], `${name}：沒有備援寫入`);
    assert.ok(shown(env), `${name}：面板留著`);
    assert.equal(statusText(env), T(key), name);
    assert.equal(res(env)._value, 'Result text', `${name}：結果還在，可以複製`);
    assert.equal(env.by('wrt-insert').pop().stage, stage, name);
    cleanRun(env);
  }
  const env = makeEnv({ gmStore: known() });
  await openOn(env, 'in', '原本的字');
  reply(generate(env), 200, { text: 'Result' });
  env.loc.href = 'https://example.com/elsewhere';
  click(env, btn(env, 'wrtInsert'));
  assert.ok(!shown(env), '網址變了：關閉');
  assert.equal(byId(env, 'in')._value, '原本的字');
});

test('插入的備援與復原（審查後修訂 17）：insertText 沒動到欄位 → 原生 setter＋input 事件、提示帶復原鈕；10 秒內 Ctrl+Z 復原；欄位變成不合格就不復原；網站悄悄改值 → 不補寫', async () => {
  const go = async (execMode) => {
    const env = makeEnv({ gmStore: known(), execMode });
    const { el } = await openOn(env, 'in', '原文');
    reply(generate(env), 200, { text: 'Inserted text' });
    click(env, btn(env, 'wrtInsert'));
    return { env, el };
  };
  let { env, el } = await go('false');
  assert.equal(el._value, 'Inserted text');
  assert.deepEqual(env.rec.nativeSets.filter((s) => s.id), [{ id: 'in', v: 'Inserted text' }]);
  assert.equal(env.rec.dispatched.length, 1);
  assert.deepEqual(env.by('inp-write'), [{ via: 'setter', from: 'write' }]);
  const tip = () => env.dom.document.getElementById('yakuru-input')._shadow;
  const undo = () => [...tip().descendants()].find((n) => n.tagName === 'BUTTON');
  assert.ok(undo().classList.contains('show'), '帶復原鈕');
  const z = press(env, el, { key: 'z', code: 'KeyZ', ctrlKey: true });
  assert.equal(z.defaultPrevented, true);
  assert.equal(el._value, '原文', 'Ctrl+Z 回到原本的文字');

  ({ env, el } = await go('false'));
  el.setAttribute('readonly', '');
  assert.equal(press(env, el, { key: 'z', code: 'KeyZ', ctrlKey: true }).defaultPrevented, false, '不合格：不攔、不復原');
  assert.equal(el._value, 'Inserted text');
  ({ env, el } = await go('false'));
  el.setAttribute('readonly', '');
  click(env, undo());
  assert.equal(el._value, 'Inserted text', '復原鈕也一樣');

  ({ env, el } = await go('false-changed'));
  assert.equal(el._value, 'site changed it');
  assert.deepEqual(env.rec.nativeSets.filter((s) => s.id), []);
  assert.ok(shown(env), '沒插入：面板留著');
  assert.equal(statusText(env), T('wrtInsertChanged'));

  ({ env, el } = await go('truncate'));
  assert.equal(el._value, 'Inser');
  assert.ok(!shown(env));
  assert.equal(us.t('wrtInsertRewritten', 'en'), [...tip().descendants()].find((n) => n.classList.contains('msg')).textContent);
});

test('複製：先用 navigator.clipboard（複製的是結果欄裡手改過的字）；被拒退回選取結果欄＋execCommand("copy")；沒有剪貼簿 API 直接退回', async () => {
  const env = makeEnv({ gmStore: known() });
  await openOn(env, 'in', '草稿');
  reply(generate(env), 200, { text: 'Generated' });
  typeIn(env, res(env), 'Generated, edited by me');
  click(env, btn(env, 'wrtCopy'));
  await flush();
  assert.deepEqual(env.rec.clip, ['Generated, edited by me']);
  assert.equal(statusText(env), T('wrtCopied'));
  assert.deepEqual(env.by('wrt-copy'), [{ ok: true, via: 'clipboard' }]);

  const denied = makeEnv({ gmStore: known(), clipboard: 'deny' });
  await openOn(denied, 'in', '草稿');
  reply(generate(denied), 200, { text: 'Generated' });
  click(denied, btn(denied, 'wrtCopy'));
  await flush();
  await flush();
  assert.ok(denied.rec.selects.includes(res(denied)), '選取結果欄');
  assert.ok(denied.rec.execCalls.some((c) => c.cmd === 'copy'));
  assert.equal(statusText(denied), T('wrtCopied'));

  const none = makeEnv({ gmStore: known(), clipboard: null });
  await openOn(none, 'in', '草稿');
  reply(generate(none), 200, { text: 'Generated' });
  none.copyOk = false;
  click(none, btn(none, 'wrtCopy'));
  assert.equal(statusText(none), T('wrtCopyFailed'));
  cleanRun(none);
});

test('錯誤：401、連不上、逾時、忙碌、FEATURE_DISABLED、413、502、404 都在狀態列提示、不動網頁；回應的文字只當文字', async () => {
  const cases = [
    [401, { error: { code: 'UNAUTHORIZED' } }, 'badToken'],
    [403, { error: { code: 'FEATURE_DISABLED' } }, 'wrtDisabled'],
    [503, { error: { code: 'QUEUE_FULL' } }, 'wrtBusy'],
    [504, { error: { code: 'TIMEOUT' } }, 'wrtTimeout'],
    [413, { error: { code: 'PAYLOAD_TOO_LARGE' } }, 'wrtTooLong'],
    [502, { error: { code: 'SCHEMA_MISMATCH' } }, 'wrtFailed'],
    [404, {}, 'serverOutdated'],
  ];
  for (const [status, json, key] of cases) {
    const env = makeEnv({ gmStore: known() });
    const { el } = await openOn(env, 'in', '草稿');
    reply(generate(env), status, json);
    assert.equal(statusText(env), T(key), `${status}`);
    assert.ok(q(env, 'status').classList.contains('err'));
    assert.equal(el._value, '草稿');
    assert.ok(btn(env, 'wrtGenerate'), '按鈕變回產生');
  }
  const env = makeEnv({ gmStore: known() });
  await openOn(env, 'in', '草稿');
  const p = generate(env);
  p.opts.ontimeout();
  assert.equal(statusText(env), T('wrtTimeout'));
  const p2 = generate(env);
  p2.opts.onerror();
  assert.equal(statusText(env), T('serverDown'));
  const html = '<img src=x onerror="alert(1)">';
  reply(generate(env), 200, { text: html });
  assert.equal(res(env)._value, html, '結果只當文字放進文字欄');
  assert.equal(root(env).querySelector('img'), null);
});

test('播放器、全螢幕：開著時不叫出；面板開著時遇到就關閉並中止請求', async () => {
  const pageFetch = async () => new Response('{}');
  const pvPage = (open) => (h, dom) => {
    dom.body.appendChild(h('div', { id: 'dv-web-player', ...(open ? { class: 'dv-player-fullscreen' } : {}) }));
    dom.body.appendChild(h('input', { id: 'in' }));
  };
  const opened = makeEnv({ href: 'https://www.primevideo.com/detail/x', gmStore: known(), pageFetch, page: pvPage(true) });
  const el = byId(opened, 'in');
  focusType(opened, el, '你好');
  assert.equal(altW(opened, el).defaultPrevented, false);
  assert.equal(opened.by('wrt-skip').pop().reason, 'player');
  assert.equal(host(opened), null);

  const env = makeEnv({ href: 'https://www.primevideo.com/detail/x', gmStore: known(), pageFetch, page: pvPage(false) });
  const el2 = byId(env, 'in');
  focusType(env, el2, '你好');
  altW(env, el2);
  await settle(env);
  reply(env.requests.filter((r) => r.path === '/api/settings').pop(), 200, SETTINGS());
  const post = generate(env);
  env.dom.document.querySelectorAll('div').find((e) => e.id === 'dv-web-player').classList.add('dv-player-fullscreen');
  await settle(env);
  assert.ok(!shown(env));
  assert.equal(post.aborted, true);
  assert.equal(env.by('wrt-close').pop().why, 'player');

  const fs2 = makeEnv({ gmStore: known() });
  const el3 = byId(fs2, 'in');
  focusType(fs2, el3, '你好');
  fs2.dom.document.fullscreenElement = byId(fs2, 'p1');
  assert.equal(altW(fs2, el3).defaultPrevented, false);
  assert.equal(fs2.by('wrt-skip').pop().reason, 'fullscreen');
  fs2.dom.document.fullscreenElement = null;
  await openOn(fs2, 'in', '你好');
  const p3 = generate(fs2);
  fs2.dom.document.fullscreenElement = byId(fs2, 'p1');
  fs2.dom.fire(fs2.dom.document, 'fullscreenchange', { bubbles: false });
  assert.ok(!shown(fs2));
  assert.equal(p3.aborted, true);
});

test('輸入框翻譯沒啟動成功：寫作面板照常可用、可以產生與複製，只是沒有「插入」', async () => {
  const env = makeEnv({ gmStore: known(), winThrowOn: ['focusin'] });
  assert.equal(env.by('inp-error').length, 1, '輸入框翻譯啟動失敗（假環境擋掉 focusin）');
  assert.deepEqual(env.by('wrt-init'), [{ known: true, reason: null, insert: false }]);
  const el = byId(env, 'in');
  focusType(env, el, '草稿');
  altW(env, el);
  assert.ok(shown(env));
  assert.equal(draft(env)._value, '', '沒有欄位小工具：不帶進草稿、不當成插入目標');
  await settle(env);
  reply(lastLive(env, '/api/settings'), 200, SETTINGS());
  typeIn(env, draft(env), '手打的草稿');
  reply(generate(env), 200, { text: 'Result' });
  assert.ok(btn(env, 'wrtInsert').hidden);
  assert.ok(!btn(env, 'wrtCopy').hidden);
  assert.deepEqual(env.by('wrt-error'), []);
});

test('面板介面：三種動作、輸出語言（自動＋五種）、語氣三種；文字照介面語言（日文）；寬度不超出小視窗；深淺色跟著 prefers-color-scheme', async () => {
  const env = makeEnv({ gmStore: known({ general: { uiLang: 'ja' } }) });
  await openOn(env, 'in', '下書き', SETTINGS({ general: { uiLang: 'ja' } }));
  const J = (k) => us.t(k, 'ja');
  assert.equal(q(env, 'title').textContent, J('wrtTitle'));
  assert.deepEqual(buttons(env).filter((b) => b.classList.contains('act')).map((b) => b.textContent), [J('wrtActPolish'), J('wrtActCompose'), J('wrtActTranslate')]);
  const [lang, tone] = selects(env);
  assert.deepEqual(lang.children.map((o) => o.value), ['auto', 'zh-TW', 'zh-CN', 'en', 'ja', 'ko']);
  assert.deepEqual(lang.children.map((o) => o.textContent), ['wrtLangAuto', 'wrtLangZhTW', 'wrtLangZhCN', 'wrtLangEn', 'wrtLangJa', 'wrtLangKo'].map(J));
  assert.deepEqual(tone.children.map((o) => o.value), ['neutral', 'formal', 'casual']);
  assert.equal(draft(env).getAttribute('placeholder'), J('wrtDraftPlaceholder'));
  assert.equal(panel(env).style.props['font-family'], us.fontFamilyFor('ja'));
  click(env, buttons(env).find((b) => b.textContent === J('wrtActTranslate')));
  lang._value = 'ko';
  env.dom.fire(lang, 'change');
  tone._value = 'casual';
  env.dom.fire(tone, 'change');
  click(env, buttons(env).find((b) => b.textContent === J('wrtGenerate')));
  assert.deepEqual(lastLive(env, WRITE_PATH).body, { action: 'translate', text: '下書き', targetLang: 'ko', tone: 'casual' });
  const before = writeReqs(env).length;
  env.dom.fire(buttons(env).find((b) => b.textContent === J('wrtCancel')), 'click', { isTrusted: false });
  assert.equal(writeReqs(env).length, before);
  assert.ok(!lastLive(env, WRITE_PATH).aborted, '假的點擊不會取消');
  const css = root(env).children.find((c) => c.tagName === 'STYLE').textContent;
  assert.match(css, /@media \(prefers-color-scheme: dark\)/);
  assert.match(css, /width:min\(560px, calc\(100vw - 16px\)\)/);
  assert.match(css, /max-height:calc\(100vh - 32px\)/);
  assert.equal(host(env).style.props['z-index'], '2147483647');
  click(env, buttons(env).find((b) => b.textContent === J('wrtClose')));
  host(env).remove();
  focusType(env, byId(env, 'in'), 'x');
  altW(env, byId(env, 'in'));
  assert.ok(shown(env));
  assert.deepEqual(env.by('wrt-host').map((d) => d.action), ['mount', 'readd']);
});

test('隱私：console 不出現草稿、參考內容、結果、通行碼；儲存區只多了設定快照（不存草稿與結果）；關面板後欄位清空', async () => {
  const env = makeEnv({ gmStore: known() });
  const keysBefore = Object.keys(env.gmStore).sort();
  env.selText = '對方的私人訊息：我的電話是 0912-345-678';
  await openOn(env, null);
  typeIn(env, draft(env), '回覆他我明天打給他');
  const post = generate(env);
  assert.deepEqual(Object.keys(post.body).sort(), ['action', 'reference', 'targetLang', 'text', 'tone']);
  reply(post, 200, { text: '好的，我明天打給你。' });
  click(env, btn(env, 'wrtCopy'));
  await flush();
  click(env, btn(env, 'wrtClose'));
  noLeak(env, '0912-345-678', '私人訊息', '明天打給他', '我明天打給你');
  assert.deepEqual(Object.keys(env.gmStore).filter((k) => !k.startsWith('loader.')).sort(), keysBefore, '沒有新的儲存鍵');
  for (const v of Object.values(env.gmStore)) {
    for (const s of ['0912-345-678', '明天打給他', '我明天打給你']) assert.ok(!String(v).includes(s), '儲存區不含內容');
  }
  assert.equal(draft(env)._value, '');
  assert.equal(ref(env)._value, '');
  assert.equal(res(env)._value, '');
  for (const d of env.diags().filter((x) => x.event.startsWith('wrt-'))) {
    for (const v of Object.values(d.data)) assert.ok(typeof v !== 'string' || v.length <= 40, `${d.event} 的值太長，可能是內容`);
  }
  cleanRun(env);
});

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

test('審查 #1：面板裡的 input／beforeinput／paste／copy／cut／組字／拖放事件不讓網頁看到（window 捕獲、document、body 都收不到；不擋預設行為）；字數照常更新', async () => {
  const env = makeEnv({ gmStore: known() });
  const TYPES = ['input', 'beforeinput', 'textInput', 'paste', 'copy', 'cut', 'compositionstart', 'compositionupdate', 'compositionend', 'drop', 'dragstart'];
  const seen = [];
  for (const t of TYPES) {
    env.win.addEventListener(t, (e) => seen.push(['win', t, e.data]), true);
    env.dom.document.addEventListener(t, (e) => seen.push(['doc', t, e.data]), true);
    env.dom.body.addEventListener(t, (e) => seen.push(['body', t, e.data]));
  }
  await openOn(env, 'in', '');
  seen.length = 0;
  for (const ta of [draft(env), ref(env), res(env)]) {
    for (const t of TYPES) {
      const ev = env.dom.fire(ta, t, { data: '我的私人草稿', clipboardData: { getData: () => '貼上的私人內容' } });
      assert.equal(ev.defaultPrevented, false, `${t}：不擋預設行為（文字照常進欄位）`);
    }
  }
  assert.deepEqual(seen, [], '網頁的監聽一個都沒收到');
  draft(env)._value = '12345';
  env.dom.fire(draft(env), 'input', { data: '5' });
  assert.ok([...root(env).descendants()].some((n) => n.classList.contains('count') && n.textContent === '5/4000'));
  click(env, btn(env, 'wrtClose'));
  env.dom.fire(byId(env, 'in'), 'input', { data: 'x' });
  assert.ok(seen.some((x) => x[0] === 'win' && x[1] === 'input'));
  cleanRun(env);
});

test('審查 #2：按產生時設定還沒回來、網站用 pushState 換頁（沒有 popstate）→ 設定回來後不送出舊頁的草稿，面板關閉', async () => {
  const env = makeEnv({ gmStore: known() });
  const el = byId(env, 'in');
  focusType(env, el, '舊頁的草稿');
  altW(env, el);
  await settle(env);
  click(env, btn(env, 'wrtGenerate'));
  assert.equal(writeReqs(env).length, 0);
  env.loc.href = 'https://example.com/chat/another-thread';
  reply(lastLive(env, '/api/settings'), 200, SETTINGS());
  assert.equal(writeReqs(env).length, 0, '換頁後不送');
  assert.ok(!shown(env), '面板關閉');
  assert.equal(env.by('wrt-close').pop().why, 'nav');
});

test('審查 #3：多行結果遇到單行輸入框 → 不插入（換行會被瀏覽器去掉），面板與結果都留著、提示改用複製；改成一行後就能插入；多行輸入框照常插入', async () => {
  const env = makeEnv({ gmStore: known() });
  const { el } = await openOn(env, 'in', '原本的字');
  reply(generate(env), 200, { text: 'Line one\nLine two' });
  click(env, btn(env, 'wrtInsert'));
  assert.equal(el._value, '原本的字', '不寫');
  assert.deepEqual(env.rec.execCalls.filter((c) => c.cmd === 'insertText'), []);
  assert.ok(shown(env), '面板留著');
  assert.equal(res(env)._value, 'Line one\nLine two', '結果留著');
  assert.equal(statusText(env), T('wrtInsertMultiline'));
  assert.ok(q(env, 'status').classList.contains('err'));
  typeIn(env, res(env), 'Line one Line two');
  click(env, btn(env, 'wrtInsert'));
  assert.equal(el._value, 'Line one Line two', '改成一行就能插入');
  assert.ok(!shown(env));

  const env2 = makeEnv({ gmStore: known() });
  const { el: ta } = await openOn(env2, 'ta', '原本');
  reply(generate(env2), 200, { text: 'Line one\nLine two' });
  click(env2, btn(env2, 'wrtInsert'));
  assert.equal(ta._value, 'Line one\nLine two', '多行輸入框照常');
  assert.ok(!shown(env2));
});

test('審查 #4：剪貼簿被拒時，面板已關或已重新產生 → 備援什麼都不做（不聚焦、不選取、不複製）', async () => {
  for (const after of ['close', 'regenerate']) {
    const env = makeEnv({ gmStore: known(), clipboard: 'deny' });
    await openOn(env, 'in', '草稿');
    reply(generate(env), 200, { text: 'Generated' });
    env.rec.focusCalls.length = 0;
    click(env, btn(env, 'wrtCopy'));
    if (after === 'close') click(env, btn(env, 'wrtClose'));
    else click(env, btn(env, 'wrtRegenerate'));
    const focusBefore = env.rec.focusCalls.length;
    await flush();
    await flush();
    assert.deepEqual(env.rec.selects, [], `${after}：不選取`);
    assert.equal(env.rec.execCalls.filter((c) => c.cmd === 'copy').length, 0, `${after}：不複製`);
    assert.equal(env.rec.focusCalls.length, focusBefore, `${after}：不聚焦`);
    assert.deepEqual(env.by('wrt-copy'), [], after);
  }
});

const SHIELD_TYPES = ['input', 'beforeinput', 'paste', 'compositionend', 'keydown'];
function firePrivate(env) {
  for (const t of SHIELD_TYPES) env.dom.fire(draft(env), t, { key: 'a', code: 'KeyA', data: '我的私人草稿' });
}

test('審查 #1（註冊順序）：網頁在腳本之後才在 window 掛捕獲監聽（document-start 之後執行的一般網頁程式）→ 收不到面板裡的內容', async () => {
  const env = makeEnv({ gmStore: known() });
  const seen = [];
  for (const t of SHIELD_TYPES) env.win.addEventListener(t, (e) => seen.push([t, e.data]), true);
  await openOn(env, 'in', '');
  seen.length = 0;
  firePrivate(env);
  assert.deepEqual(seen, []);
});

test('審查 #1（已知極限）：網頁比腳本更早在 window 掛捕獲監聽（例如比 document-start 更早注入的程式）→ 仍收得到面板裡的內容；這個做法只降低、不保證', async () => {
  const seen = [];
  const env = makeEnv({
    gmStore: known(),
    beforeScript: (win) => { for (const t of SHIELD_TYPES) win.addEventListener(t, (e) => seen.push([t, e.data]), true); },
  });
  await openOn(env, 'in', '');
  seen.length = 0;
  firePrivate(env);
  assert.deepEqual(seen.map((x) => x[0]), SHIELD_TYPES);
  assert.ok(seen.every((x) => x[1] === '我的私人草稿'));
});

test('審查 #1（原型被改）：網頁在腳本之後把 Event.prototype.stopImmediatePropagation 換成空函式 → 腳本用 document-start 時留住的原生方法，網頁後掛的監聽照樣收不到', async () => {
  const env = makeEnv({ gmStore: known() });
  const seen = [];
  env.ctx.Event.prototype.stopImmediatePropagation = function noop() {};
  env.ctx.Event.prototype.stopPropagation = function noop() {};
  for (const t of SHIELD_TYPES) env.win.addEventListener(t, (e) => seen.push([t, e.data]), true);
  env.dom.document.addEventListener('input', (e) => seen.push(['doc-input', e.data]), true);
  await openOn(env, 'in', '');
  seen.length = 0;
  firePrivate(env);
  assert.deepEqual(seen, []);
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
function addField(env, parentId, attrs, value) {
  const n = env.h('input', attrs);
  byId(env, parentId).appendChild(n);
  n._value = value;
  n.selectionStart = n.selectionEnd = value.length;
  return n;
}
async function openAndGenerate(env, id, text) {
  const { el } = await openOn(env, id, text);
  if (!text) typeIn(env, draft(env), '幫我寫一句');
  reply(generate(env), 200, { text: 'Result text' });
  return el;
}

test('G2 寫作面板插入：原欄位離開文件、唯一一個同名同值的新欄位 → 聚焦新欄位並插入；面板關閉、焦點留在新欄位', async () => {
  const env = makeEnv({ gmStore: known(), page: wikiPage });
  const el = await openAndGenerate(env, 'q', '原本的字');
  el.remove();
  const n = addField(env, 'f1', WIKI_ATTRS, '原本的字');
  click(env, btn(env, 'wrtInsert'));
  assert.equal(n._value, 'Result text', '寫到新欄位');
  assert.equal(el._value, '原本的字', '舊欄位不動');
  assert.deepEqual(env.rec.execCalls.filter((c) => c.cmd === 'insertText').map((c) => c.el), [n]);
  assert.deepEqual(env.by('wrt-insert'), [{ ok: true, via: 'insertText' }]);
  assert.ok(!shown(env), '插入後面板關閉');
  assert.equal(env.dom.document.activeElement, n, '焦點留在新欄位');
  cleanRun(env);
});

test('G2 寫作面板插入不接手：兩個同名同值、沒有替身、原欄位還在但值變了（另有同值欄位）、只剩不同名的欄位、值是空的（另一個表單裡有同名的空欄位）、舊欄位沒有 name／placeholder／aria-label → changed（stage check），面板留著', async () => {
  const cases = [
    ['兩個同名同值', 'q', '原本的字', (env, el) => { el.remove(); addField(env, 'f1', WIKI_ATTRS, '原本的字'); addField(env, 'f2', WIKI_ATTRS, '原本的字'); }],
    ['沒有替身', 'q', '原本的字', (env, el) => { el.remove(); }],
    ['原欄位還在但值變了', 'q', '原本的字', (env, el) => { el._value = '別的字'; addField(env, 'f2', WIKI_ATTRS, '原本的字'); }],
    ['只剩不同名的欄位', 'q', '原本的字', (env, el) => { el.remove(); addField(env, 'f1', { ...WIKI_ATTRS, name: 'go' }, '原本的字'); }],
    ['值是空的', 'q', '', (env, el) => { el.remove(); addField(env, 'f2', WIKI_ATTRS, ''); }],
    ['舊欄位沒有三個屬性', 'bare', '原本的字', (env, el) => { el.remove(); addField(env, 'box', {}, '原本的字'); }],
  ];
  for (const [name, id, text, change] of cases) {
    const env = makeEnv({ gmStore: known(), page: wikiPage });
    const el = await openAndGenerate(env, id, text);
    assert.equal(res(env)._value, 'Result text', `${name}：前提：有結果`);
    change(env, el);
    click(env, btn(env, 'wrtInsert'));
    assert.deepEqual(env.rec.execCalls.filter((c) => c.cmd === 'insertText'), [], `${name}：沒有 insertText`);
    assert.deepEqual(env.rec.nativeSets.filter((s) => s.id), [], `${name}：沒有備援寫入（面板自己的結果欄不算）`);
    assert.ok(![...env.dom.html.descendants()].some((x) => x._value === 'Result text'), `${name}：哪裡都沒寫`);
    assert.ok(shown(env), `${name}：面板留著`);
    assert.equal(statusText(env), T('wrtInsertChanged'), name);
    assert.deepEqual(env.by('wrt-insert').pop(), { ok: false, reason: 'changed', stage: 'check' }, name);
    cleanRun(env);
  }
});

test('G6 面板開著、焦點在網頁 <input> 按 Alt+W：攔下（不打出 w）、停止傳遞、記到重開；欄位的值不變', async () => {
  const env = makeEnv({ gmStore: known() });
  const { el } = await openOn(env, 'in', '原本的字');
  focusType(env, el);
  assert.equal(env.dom.document.activeElement, el, '前提：焦點在網頁輸入框');
  const opens = env.by('wrt-open').length;
  const ev = altW(env, el);
  assert.equal(ev.defaultPrevented, true, '攔下：瀏覽器不會把 w 打進欄位');
  assert.equal(ev.stoppedNow, true, '網頁收不到這個按鍵');
  assert.equal(env.by('wrt-close').pop().why, 'reopen');
  assert.equal(env.by('wrt-open').length, opens + 1, '重新叫出');
  assert.ok(shown(env));
  assert.equal(el._value, '原本的字', '欄位的值不變');
  cleanRun(env);
});

// ---- 寫作輔助選了 Google 翻譯（plans/yakuru-google-all-tasks.md 步驟 4、D4）----
const withModel = (settings, write) => ({ ...settings, settings: { ...settings.settings, models: { webpage: 'sonnet', write } } });
const googleCache = (extra = {}) => paired({ settingsCache: JSON.stringify(us.settingsCacheFrom(withModel(SETTINGS(), 'google').settings)), ...extra });

test('Google（D4）：快照說 models.write＝google → 潤飾、照要點寫停用，動作固定「翻譯」（按鈕改名）、語氣變灰、狀態列說明；參考內容照樣可貼但不送；假點擊、點停用的按鈕都換不了動作', async () => {
  const env = makeEnv({ gmStore: googleCache() });
  env.selText = 'Reference from the page';
  await openOn(env, null, undefined, withModel(SETTINGS(), 'google'));
  assert.equal(ref(env)._value, 'Reference from the page', '參考內容照樣帶進來');
  assert.ok(actBtn(env, 'wrtActPolish').disabled, '潤飾停用');
  assert.ok(actBtn(env, 'wrtActCompose').disabled, '照要點寫停用');
  const tr = actBtn(env, 'wrtActTranslateGoogle');
  assert.ok(tr, '翻譯按鈕改名');
  assert.ok(!tr.disabled);
  assert.equal(tr.getAttribute('aria-pressed'), 'true', '有參考內容也固定翻譯');
  const [, tone] = selects(env);
  assert.equal(tone.disabled, true, '語氣變灰');
  assert.equal(statusText(env), T('wrtGoogleOnlyTranslate'));
  click(env, actBtn(env, 'wrtActPolish'));
  assert.equal(tr.getAttribute('aria-pressed'), 'true', '點停用的按鈕不換動作');
  typeIn(env, draft(env), 'Hello there');
  const post = generate(env);
  assert.deepEqual(post.body, { action: 'translate', text: 'Hello there', targetLang: 'auto', tone: 'neutral' }, '參考內容不送');
  reply(post, 200, { text: '你好' });
  assert.equal(res(env)._value, '你好');
  cleanRun(env);
});

test('Google：快照還是 Claude、最新設定說 google → 回來後改成只能翻譯；最新設定換回 Claude → 按鈕恢復、文字換回「翻譯並潤飾」', async () => {
  const env = makeEnv({ gmStore: known() });
  const el = byId(env, 'in');
  focusType(env, el, '草稿');
  altW(env, el);
  await settle(env);
  assert.ok(!actBtn(env, 'wrtActPolish').disabled, '快照不是 google：先照 Claude');
  assert.equal(actBtn(env, 'wrtActPolish').getAttribute('aria-pressed'), 'true');
  reply(lastLive(env, '/api/settings'), 200, withModel(SETTINGS(), 'google'));
  assert.ok(actBtn(env, 'wrtActPolish').disabled);
  assert.equal(actBtn(env, 'wrtActTranslateGoogle').getAttribute('aria-pressed'), 'true');
  assert.equal(statusText(env), T('wrtGoogleOnlyTranslate'));
  assert.equal(lastLive(env, WRITE_PATH), undefined);
  assert.equal(generate(env).body.action, 'translate');
  const env2 = makeEnv({ gmStore: googleCache() });
  await openOn(env2, 'in', 'x', withModel(SETTINGS(), 'sonnet'));
  assert.ok(!actBtn(env2, 'wrtActPolish').disabled);
  assert.ok(actBtn(env2, 'wrtActTranslate'), '文字換回翻譯並潤飾');
  assert.equal(selects(env2)[1].disabled, false);
  assert.equal(statusText(env2), T('wrtHint'));
  cleanRun(env);
  cleanRun(env2);
});

test('Google：伺服器回 WRITE_ACTION_NEEDS_CLAUDE（面板還沒拿到設定就送了潤飾）→ 狀態列說明只能用翻譯；GOOGLE_RATE_LIMITED → 限流提示', async () => {
  const env = makeEnv({ gmStore: known() });
  await openOn(env, 'in', 'draft text');
  const post = generate(env);
  reply(post, 400, { error: { code: 'WRITE_ACTION_NEEDS_CLAUDE', message: 'x' } });
  assert.equal(statusText(env), T('wrtGoogleOnlyTranslate'));
  const post2 = generate(env);
  reply(post2, 503, { error: { code: 'GOOGLE_RATE_LIMITED', message: 'x' } });
  assert.equal(statusText(env), T('googleRateLimited'));
  cleanRun(env);
});

// 網站小視窗裡的寫作面板（plans/yakuru-hosts-in-dialogs.md 步驟 3）
const boxPage = (tag, attrs, { shadow, field = 'textarea' } = {}) => (h, dom) => {
  fieldsPage(h, dom);
  const input = h(field, field === 'div' ? { id: 'din', contenteditable: 'true' } : { id: 'din' });
  const row = h('div', { id: 'row' }, input);
  dom.row = row;
  dom.input = input;
  if (shadow) {
    const comp = h('x-form', { id: 'comp' });
    comp.attachShadow({ mode: shadow }).appendChild(row);
    dom.comp = comp;
  }
  dom.box = h(tag, { id: 'dlg', ...attrs }, dom.comp || row, h('button', { id: 'x' }, 'Close'));
  dom.body.appendChild(dom.box);
};
const inBox = (env) => (env.dom.comp ? [...env.dom.comp._shadow.descendants()] : [...env.dom.html.descendants()]).find((n) => n.id === HOST_ID) || host(env);
const tr = (env) => inBox(env)._shadow;
const tq = (env, cls) => [...tr(env).descendants()].find((n) => n.classList.contains(cls));
const tShown = (env) => tq(env, 'panel').classList.contains('show');
const tBtn = (env, key) => [...tr(env).descendants()].find((b) => b.tagName === 'BUTTON' && b.textContent === T(key));
const atHtml = (env, note) => {
  assert.equal(host(env).parentNode, env.dom.html, `${note}：在最外層`);
  assert.equal(host(env).getAttribute('popover'), null, `${note}：沒有 popover`);
};
async function openIn(env, text = '我想約明天開會') {
  const el = env.dom.input;
  focusType(env, el, text);
  env.rec.focusCalls.length = 0;
  altW(env, el);
  assert.ok(tShown(env));
  await flush();
  reply(lastLive(env, '/api/settings'), 200, SETTINGS());
  return el;
}
const keys = (env) => {
  const seen = [];
  for (const t of ['keydown', 'keyup']) env.dom.document.addEventListener(t, (e) => seen.push(`${t}:${e.key}`), true);
  return seen;
};
const ESC = { key: 'Escape', code: 'Escape' };

test('小視窗：在 role=dialog、原生 dialog、開著的 popover 裡叫出 → 先搬進輸入框旁邊再對焦；點面板的事件路徑含小視窗、點擊不往上冒泡；關掉後焦點還原、宿主搬回', async () => {
  for (const [tag, attrs, open, kind] of [['div', { role: 'dialog' }, false, 'role'], ['dialog', { open: '' }, false, 'dialog'], ['div', { popover: 'auto' }, true, 'popover']]) {
    const env = makeEnv({ gmStore: known(), page: boxPage(tag, attrs) });
    if (open) env.dom.box._popOpen = true;
    const trap = [];
    env.dom.El.prototype.focus = ((orig) => function focus(o) {
      if (this.classList.contains('draft')) trap.push(env.dom.box.childNodes.length && host(env).parentNode === env.dom.row && host(env)._popOpen === true);
      return orig.call(this, o);
    })(env.dom.El.prototype.focus);
    const el = await openIn(env);
    assert.deepEqual(trap, [true], `${kind}：對焦時宿主已經在小視窗裡`);
    assert.equal(host(env).parentNode, env.dom.row);
    assert.equal(host(env).matches(':popover-open'), true);
    assert.deepEqual(env.by('wrt-host'), [{ action: 'mount' }, { action: 'into', kind }]);
    assert.equal(env.dom.document.activeElement, host(env));
    const paths = [];
    const bubbled = [];
    env.dom.document.addEventListener('pointerdown', (e) => paths.push(e.composedPath().includes(env.dom.box)), true);
    env.dom.row.addEventListener('click', () => bubbled.push('row'));
    env.dom.fire(draft(env), 'pointerdown');
    env.dom.fire(draft(env), 'click');
    assert.deepEqual(paths, [true]);
    click(env, btn(env, 'wrtClose'));
    assert.deepEqual(bubbled, []);
    assert.ok(!shown(env));
    assert.equal(env.dom.document.activeElement, el, '焦點還給原欄位');
    atHtml(env, '關掉後');
    assert.equal(env.by('wrt-host').pop().action, 'back');
    env.clock.runTimers();
    assert.equal(env.clock.timers.size, 0, '搬回後不再檢查');
    cleanRun(env);
  }
});

test('小視窗：不在小視窗裡叫出 → 宿主在最外層、沒有 popover、沒有多的計時器；面板外的 Esc 不關面板；Esc 之後的 keyup 照常給網頁；點擊照常冒泡', async () => {
  const env = makeEnv({ gmStore: known(), page: boxPage('div', { role: 'dialog' }) });
  await openOn(env, 'in', '草稿');
  atHtml(env, '一般頁面');
  assert.equal(env.pop.calls.length, 0);
  assert.equal(env.clock.timers.size, 0);
  const seen = keys(env);
  const bubbled = [];
  env.dom.document.addEventListener('click', () => bubbled.push('doc'));
  env.dom.fire(draft(env), 'click');
  assert.deepEqual(bubbled, ['doc']);
  byId(env, 'other').focus();
  assert.equal(press(env, byId(env, 'other'), ESC).defaultPrevented, false);
  assert.ok(shown(env));
  draft(env).focus();
  press(env, draft(env), ESC);
  assert.ok(!shown(env));
  env.dom.fire(byId(env, 'in'), 'keyup', ESC);
  assert.deepEqual(seen, ['keydown:Escape', 'keyup:Escape']);
  assert.deepEqual(env.by('wrt-host'), [{ action: 'mount' }]);
  cleanRun(env);
});

test('小視窗：面板開著時 Esc（焦點在面板或在網站的欄位）只關面板——按下、按住重複、放開都不傳給網站、預設動作也擋；關著時的下一次 Esc 完全不碰；組字中與假的 Esc 不算', async () => {
  for (const where of ['panel', 'site']) {
    const env = makeEnv({ gmStore: known(), page: boxPage('dialog', { open: '' }) });
    const el = await openIn(env);
    const seen = keys(env);
    const at = where === 'panel' ? draft(env) : byId(env, 'x');
    at.focus();
    press(env, at, { ...ESC, isComposing: true });
    press(env, at, { ...ESC, isTrusted: false });
    assert.ok(shown(env), '組字中、假的不關');
    seen.length = 0;
    assert.equal(press(env, at, ESC).defaultPrevented, true);
    assert.ok(!shown(env));
    const now = where === 'panel' ? el : at;
    assert.equal(env.dom.document.activeElement, now, where);
    assert.equal(press(env, now, { ...ESC, repeat: true }).defaultPrevented, true);
    assert.equal(env.dom.fire(now, 'keyup', ESC).defaultPrevented, true);
    assert.deepEqual(seen, [], where);
    assert.equal(press(env, now, ESC).defaultPrevented, false);
    assert.equal(env.dom.fire(now, 'keyup', ESC).defaultPrevented, false);
    assert.deepEqual(seen, ['keydown:Escape', 'keyup:Escape'], '面板關著：網站照常收到');
    cleanRun(env);
  }
});

test('小視窗：面板開著時小視窗被移除、被隱藏（close、display:none）、只有宿主被網站清掉 → 面板搬回最外層、草稿與結果留著、焦點回草稿、插入說欄位變了；之後照常關', async () => {
  const cases = [['移除', (env) => env.dom.box.remove()], ['隱藏', (env) => { env.dom.box.noBox = true; }], ['清掉宿主', (env) => host(env).remove()]];
  for (const [name, lose] of cases) {
    const env = makeEnv({ gmStore: known(), page: boxPage('div', { role: 'dialog' }) });
    await openIn(env);
    typeIn(env, draft(env), '改過的草稿');
    reply(generate(env), 200, { text: 'Let us meet tomorrow.' });
    draft(env).focus();
    env.clock.runTimers();
    assert.equal(host(env).parentNode, env.dom.row, `${name}：還在時不動`);
    lose(env);
    env.dom.document.activeElement = env.dom.body;
    env.clock.runTimers();
    atHtml(env, name);
    assert.ok(shown(env), name);
    assert.equal(draft(env)._value, '改過的草稿', name);
    assert.equal(res(env)._value, 'Let us meet tomorrow.', name);
    assert.equal(root(env).activeElement, draft(env), name);
    assert.equal(env.dom.document.activeElement, host(env), `${name}：焦點回面板`);
    if (name === '移除') {
      click(env, btn(env, 'wrtInsert'));
      assert.equal(statusText(env), T('wrtInsertChanged'));
    }
    env.clock.runTimers();
    assert.equal(env.clock.timers.size, 0, '不再檢查');
    click(env, btn(env, 'wrtClose'));
    assert.ok(!shown(env));
    assert.ok(!env.by('wrt-host').some((d) => d.action === 'readd'), '不扣補回次數');
    cleanRun(env);
  }
});

test('小視窗：被關掉時焦點本來就在網站那邊 → 面板搬回，不搶焦點', async () => {
  const env = makeEnv({ gmStore: known(), page: boxPage('div', { role: 'dialog' }) });
  await openIn(env);
  byId(env, 'x').focus();
  env.clock.runTimers();
  env.dom.box.remove();
  env.dom.document.activeElement = env.dom.body;
  env.clock.runTimers();
  atHtml(env, '移除');
  assert.ok(shown(env));
  assert.equal(env.dom.document.activeElement, env.dom.body);
  cleanRun(env);
});

test('小視窗：瀏覽器沒有 popover、開不起來、丟例外 → 面板照樣在最外層開、對焦、關', async () => {
  for (const mode of ['none', 'refuse', 'throws']) {
    const env = makeEnv({ gmStore: known(), page: boxPage('div', { role: 'dialog' }), popover: mode !== 'none' });
    if (env.pop) env.pop[mode] = true;
    const el = await openIn(env);
    atHtml(env, mode);
    assert.equal(env.dom.document.activeElement, host(env));
    assert.equal(env.clock.timers.size, 0);
    press(env, draft(env), ESC);
    assert.ok(!shown(env));
    assert.equal(env.dom.document.activeElement, el);
    cleanRun(env);
  }
});

test('小視窗：欄位在網站的 open shadow root 裡 → 宿主搬進那個 shadow root；關掉、插入後焦點回原欄位；面板裡的 Alt+A／Alt+I／Alt+P 不觸發別的功能', async () => {
  const deep = (env) => { let a = env.dom.document.activeElement; while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement; return a; };
  const env = makeEnv({ gmStore: known(), page: boxPage('div', { role: 'dialog' }, { shadow: 'open' }) });
  const el = await openIn(env);
  const hEl = inBox(env);
  assert.equal(hEl.parentNode, env.dom.row);
  assert.equal(env.dom.document.activeElement, env.dom.comp, '從外面只看得到網站的元件');
  assert.equal(deep(env), hEl);
  for (const [k, code] of [['a', 'KeyA'], ['i', 'KeyI'], ['p', 'KeyP'], ['l', 'KeyL']]) {
    assert.equal(press(env, tq(env, 'draft'), { key: k, code, altKey: true }).defaultPrevented, false, k);
  }
  env.selText = 'hello world';
  env.dom.fire(tq(env, 'draft'), 'mouseup', { button: 0 });
  await settle(env);
  for (const e of ['web-trigger', 'inp-trigger', 'img-page', 'live-toggle']) assert.deepEqual(env.by(e), [], e);
  assert.equal(byId(env, 'yakuru-selection'), null, '不出反白圖示');
  env.selText = '';
  click(env, tBtn(env, 'wrtClose'));
  assert.equal(deep(env), el, '關掉：焦點回原欄位');
  atHtml(env, '關掉後');
  altW(env, el);
  await flush();
  reply(lastLive(env, '/api/settings'), 200, SETTINGS());
  click(env, tBtn(env, 'wrtGenerate'));
  reply(lastLive(env, WRITE_PATH), 200, { text: 'Hello there' });
  click(env, tBtn(env, 'wrtInsert'));
  assert.equal(el._value, 'Hello there');
  assert.equal(deep(env), el, '插入後：焦點在原欄位');
  assert.equal(host(env).parentNode, env.dom.html);
  cleanRun(env);
  const closed = makeEnv({ gmStore: known(), page: boxPage('div', { role: 'dialog' }, { shadow: 'closed' }) });
  focusType(closed, closed.dom.input, 'x');
  closed.dom.document.activeElement = closed.dom.input;
  altW(closed, closed.dom.input);
  atHtml(closed, 'closed shadow root');
  cleanRun(closed);
});

test('小視窗：焦點在可編輯區塊（contenteditable）裡 → 宿主不放進可編輯內容，掛在它外面', async () => {
  const env = makeEnv({ gmStore: known(), page: boxPage('div', { role: 'dialog' }, { field: 'div' }) });
  const p = new env.dom.El('p');
  env.dom.input.appendChild(p);
  p.focus();
  altW(env, p);
  assert.ok(shown(env));
  assert.equal(host(env).parentNode, env.dom.row);
  cleanRun(env);
});

test('小視窗：讀回設定說關掉了 → 面板關、短提示也在小視窗裡看得到，收起後搬回', async () => {
  const env = makeEnv({ gmStore: known(), page: boxPage('dialog', { open: '' }) });
  focusType(env, env.dom.input, '草稿');
  altW(env, env.dom.input);
  await flush();
  reply(lastLive(env, '/api/settings'), 200, SETTINGS({ write: { enabled: false } }));
  assert.ok(!shown(env));
  assert.ok(toast(env).classList.contains('show'));
  assert.equal(host(env).parentNode, env.dom.row);
  env.clock.runTimers();
  env.clock.runTimers();
  assert.ok(!toast(env).classList.contains('show'));
  atHtml(env, '提示收起');
  assert.equal(env.clock.timers.size, 0);
  cleanRun(env);
});

// 焦點不在小視窗裡、但小視窗開著（plans/yakuru-hosts-in-dialogs.md 步驟 3）
const VIEW = { left: 0, top: 0, right: 1200, bottom: 800, width: 1200, height: 800 };
const area = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
function paint(env, layers) {
  env.dom.document.elementsFromPoint = (x, y) => layers.filter((e) => x >= e.rect.left && x < e.rect.right && y >= e.rect.top && y < e.rect.bottom);
  env.ctx.getComputedStyle = (e) => ({ display: 'block', visibility: 'visible', contentVisibility: 'visible', fontSize: '16px', lineHeight: '24px', position: e.pos || 'static' });
}
function modalEnv({ attrs = { role: 'dialog', 'aria-modal': 'true' }, rect = area(300, 200, 600, 400), backdrop = true, wrap = false, tag = 'div', field = 'textarea' } = {}) {
  const env = makeEnv({ gmStore: known(), page: boxPage(tag, attrs, { field }) });
  const { dom } = env;
  dom.box.rect = rect;
  dom.input.rect = area(rect.left + 5, rect.top + 5, 40, 20);
  const layers = [dom.input, dom.box];
  if (backdrop) {
    dom.back = new dom.El('div');
    dom.back.rect = VIEW;
    dom.back.pos = 'fixed';
    dom.body.appendChild(dom.back);
    if (wrap) dom.back.appendChild(dom.box);
    layers.push(dom.back);
  }
  const main = dom.body.children[0];
  main.rect = VIEW;
  dom.body.rect = VIEW;
  dom.html.rect = VIEW;
  env.layers = [...layers, main, dom.body, dom.html];
  paint(env, env.layers);
  return env;
}
const closedBack = (env, note) => {
  press(env, env.dom.document.activeElement, ESC);
  assert.ok(!shown(env), note);
  atHtml(env, note);
  cleanRun(env);
};

test('小視窗：焦點在小視窗的外層容器（MUI 按 Esc 之後）→ 宿主搬進裡面看得見的小視窗，Esc 只關面板', () => {
  for (const attrs of [{ role: 'dialog', 'aria-modal': 'true' }, { role: 'dialog' }]) {
    const env = modalEnv({ attrs, wrap: true });
    env.dom.back.focus();
    const seen = keys(env);
    altW(env, env.dom.back);
    seen.length = 0;
    assert.ok(shown(env));
    assert.equal(host(env).parentNode, env.dom.box);
    assert.equal(env.dom.document.activeElement, host(env));
    press(env, draft(env), ESC);
    assert.deepEqual(seen, [], 'Esc 不傳給網站');
    assert.ok(!shown(env));
    atHtml(env, '關掉後');
    cleanRun(env);
  }
});

test('小視窗：焦點在 body、html 或沒有焦點 → 搬進看得見的 modal：原生 showModal、aria-modal、蓋住頁面的 role=dialog（中心沒被小視窗佔到也算）', () => {
  const cases = [
    ['aria-modal 置中', {}],
    ['aria-modal 在右上角、有背景', { rect: area(680, 5, 480, 280) }],
    ['role=dialog 有背景', { attrs: { role: 'dialog' } }],
    ['role=dialog 被背景包著', { attrs: { role: 'dialog' }, wrap: true }],
    ['showModal', { tag: 'dialog', attrs: { open: '' }, backdrop: false }],
  ];
  for (const [name, o] of cases) {
    for (const focus of ['body', 'html', 'none']) {
      const env = modalEnv(o);
      env.dom.box._modal = o.tag === 'dialog';
      env.dom.document.activeElement = focus === 'none' ? null : env.dom[focus];
      altW(env, env.dom.body);
      assert.ok(shown(env), name);
      assert.equal(host(env).parentNode, env.dom.box, `${name}／${focus}`);
      closedBack(env, name);
    }
  }
});

test('小視窗：焦點在 body 或整頁容器時，cookie 橫幅、聊天小工具、看不見的小視窗都不搬', () => {
  const banner = area(0, 680, 1200, 120);
  const cases = [
    ['橫幅 role=dialog', { attrs: { role: 'dialog' }, rect: banner, backdrop: false }],
    ['橫幅自稱 aria-modal 但沒擋住頁面', { rect: banner, backdrop: false }],
    ['橫幅 aria-modal=false', { attrs: { role: 'dialog', 'aria-modal': 'false' }, rect: banner, backdrop: false }],
    ['聊天小工具', { attrs: { role: 'dialog' }, rect: area(800, 400, 360, 380), backdrop: false }],
    ['置中的非 modal', { attrs: { role: 'dialog' }, backdrop: false }],
    ['非 modal 的 dialog open', { tag: 'dialog', attrs: { open: '' }, backdrop: false }],
    ['畫不出來的 modal', { hide: true }],
  ];
  for (const [name, o] of cases) {
    for (const focus of ['body', 'main']) {
      const env = modalEnv(o);
      const main = env.dom.body.children[0];
      if (focus === 'main') main.appendChild(env.dom.box);
      if (o.hide) { env.dom.box.noBox = true; paint(env, env.layers.filter((e) => e !== env.dom.box && e !== env.dom.input)); }
      env.dom.document.activeElement = focus === 'main' ? main : env.dom.body;
      altW(env, env.dom.document.activeElement);
      assert.ok(shown(env), name);
      atHtml(env, `${name}／${focus}`);
      assert.equal(env.pop.calls.length, 0, name);
      cleanRun(env);
    }
  }
});

test('小視窗：好幾層時搬進最上面那個（疊在上面的、包在裡面的），不看文件順序；上面還蓋著 cookie 橫幅也照樣認得', () => {
  for (const how of ['later', 'earlier', 'nested', 'banner']) {
    const env = modalEnv();
    const { dom } = env;
    const top = new dom.El('div');
    top.setAttribute('role', 'dialog');
    if (how !== 'banner') top.setAttribute('aria-modal', 'true');
    top.rect = how === 'banner' ? area(900, 600, 290, 190) : area(400, 300, 400, 200);
    if (how === 'nested') dom.box.appendChild(top);
    else dom.body.appendChild(top);
    if (how === 'earlier') { dom.body.removeChild(dom.box); dom.body.appendChild(dom.box); }
    paint(env, [top, ...env.layers]);
    dom.document.activeElement = dom.body;
    altW(env, dom.body);
    assert.equal(host(env).parentNode, how === 'banner' ? dom.box : top, how);
    closedBack(env, how);
  }
});

test('小視窗：焦點在頁面的欄位（不在小視窗裡）→ 就算有 modal 開著也照舊在最外層', () => {
  const env = modalEnv();
  byId(env, 'in').focus();
  altW(env, byId(env, 'in'));
  assert.ok(shown(env));
  atHtml(env, '頁面欄位');
  cleanRun(env);
});

test('小視窗：從小視窗裡不能插入的欄位（email）叫出 → Esc、關閉鈕都把焦點還給它，再叫出一樣正常；不在小視窗裡的 email 欄照舊不還', () => {
  for (const how of ['esc', 'button']) {
    const env = modalEnv({ field: 'input' });
    const el = env.dom.input;
    el.setAttribute('type', 'email');
    for (let i = 0; i < 2; i++) {
      el.focus();
      altW(env, el);
      assert.equal(host(env).parentNode, env.dom.row);
      if (how === 'esc') press(env, draft(env), ESC);
      else click(env, btn(env, 'wrtClose'));
      assert.ok(!shown(env));
      assert.equal(env.dom.document.activeElement, el, how);
    }
    const page = byId(env, 'email');
    page.focus();
    altW(env, page);
    atHtml(env, '一般頁面');
    press(env, draft(env), ESC);
    assert.equal(env.dom.document.activeElement, host(env), '一般頁面：不碰焦點');
    cleanRun(env);
  }
});

// ---- 面板開著時換 AI（plans/yakuru-settings-live-apply.md、plans/yakuru-other-ai.md）----
let savedNo = 0;
const look = (env) => env.dom.fire(env.dom.document, 'visibilitychange');
const saveWrite = (env, settings) => {
  env.gmStore.settingsCache = JSON.stringify(us.settingsCacheFrom(settings.settings));
  env.gmStore.settingsStamp = `w${++savedNo}`;
  look(env);
};
const openVisible = async (model, text) => {
  const s = withModel(SETTINGS(), model);
  const env = makeEnv({ gmStore: paired({ settingsCache: JSON.stringify(us.settingsCacheFrom(s.settings)) }) });
  env.dom.document.visibilityState = 'visible';
  look(env);
  await openOn(env, 'in', text, s);
  return env;
};
const fields = (env) => [draft(env)._value, ref(env)._value, res(env)._value];
const modeOf = (env) => ({ polish: !actBtn(env, 'wrtActPolish').disabled, compose: !actBtn(env, 'wrtActCompose').disabled, tone: !selects(env)[1].disabled, google: !!actBtn(env, 'wrtActTranslateGoogle') });
const AI_MODE = { polish: true, compose: true, tone: true, google: false };
const GOOGLE_MODE = { polish: false, compose: false, tone: false, google: true };

test('面板開著時換 AI（Google→GPT→Gemini→Google→停用）：模式與說明跟著換；草稿、參考內容、結果都留著；0 翻譯請求、不迴圈', async () => {
  const env = await openVisible('google', '草稿文字');
  typeIn(env, ref(env), '參考內容');
  assert.deepEqual(modeOf(env), GOOGLE_MODE);
  reply(generate(env), 200, { text: '結果文字' });
  const kept = fields(env);
  assert.deepEqual(kept, ['草稿文字', '參考內容', '結果文字']);
  const n = writeReqs(env).length;
  for (const [model, mode] of [['gpt-astra', AI_MODE], ['gemini-helium', AI_MODE], ['google', GOOGLE_MODE], ['ai-disabled', AI_MODE], ['google', GOOGLE_MODE]]) {
    const next = withModel(SETTINGS(), model);
    const reads = settingsReqs(env).length;
    saveWrite(env, next);
    assert.equal(settingsReqs(env).length, reads + 1, model);
    reply(lastLive(env, '/api/settings'), 200, next);
    assert.deepEqual(modeOf(env), mode, model);
    if (model !== 'gemini-helium') assert.equal(statusText(env), T(mode === GOOGLE_MODE ? 'wrtGoogleOnlyTranslate' : 'wrtHint'), model);
    assert.deepEqual(fields(env), kept, model);
    for (let i = 0; i < 5; i++) env.clock.runTimers(2000);
    assert.equal(settingsReqs(env).length, reads + 1, '不迴圈');
    assert.ok(shown(env));
  }
  assert.equal(writeReqs(env).length, n);
  cleanRun(env);
});

test('面板開著時換 AI：換好後送的是新模式——Google→GPT 可以潤飾並帶參考內容；GPT→Google 固定翻譯、不帶', async () => {
  const env = await openVisible('google', 'draft');
  typeIn(env, ref(env), 'reference');
  saveWrite(env, withModel(SETTINGS(), 'gpt-astra'));
  reply(lastLive(env, '/api/settings'), 200, withModel(SETTINGS(), 'gpt-astra'));
  click(env, actBtn(env, 'wrtActPolish'));
  const a = generate(env);
  assert.deepEqual([a.body.action, a.body.reference], ['polish', 'reference']);
  reply(a, 200, { text: 'ok' });
  saveWrite(env, withModel(SETTINGS(), 'google'));
  reply(lastLive(env, '/api/settings'), 200, withModel(SETTINGS(), 'google'));
  const b = generate(env);
  assert.deepEqual([b.body.action, b.body.reference], ['translate', undefined]);
  cleanRun(env);
});

test('面板開著時換 AI：產生中不打斷，完成（或取消）後才更新；結果留著', async () => {
  for (const end of ['done', 'cancel']) {
    const env = await openVisible('gpt-astra', 'draft');
    const post = generate(env);
    const reads = settingsReqs(env).length;
    const next = withModel(SETTINGS(), 'google');
    saveWrite(env, next);
    env.clock.runTimers(2000);
    assert.equal(post.aborted, false);
    assert.deepEqual([settingsReqs(env).length, modeOf(env)], [reads, AI_MODE], '產生中：不讀、不換');
    if (end === 'done') reply(post, 200, { text: 'the result' });
    else click(env, btn(env, 'wrtCancel'));
    assert.equal(settingsReqs(env).length, reads + 1);
    reply(lastLive(env, '/api/settings'), 200, next);
    assert.deepEqual(modeOf(env), GOOGLE_MODE);
    assert.deepEqual(fields(env), ['draft', '', end === 'done' ? 'the result' : '']);
    assert.equal(statusText(env), T('wrtGoogleOnlyTranslate'));
    assert.equal(writeReqs(env).length, 1);
    cleanRun(env);
  }
});

test('面板開著時換 AI：讀設定途中按了產生 → 先不套，產生完再讀；剛開面板還在讀時存檔 → 讀完再讀一次', async () => {
  const env = await openVisible('gpt-astra', 'draft');
  const next = withModel(SETTINGS(), 'google');
  saveWrite(env, next);
  const read = lastLive(env, '/api/settings');
  const post = generate(env);
  reply(read, 200, next);
  assert.deepEqual(modeOf(env), AI_MODE, '產生中不換');
  reply(post, 200, { text: 'r' });
  reply(lastLive(env, '/api/settings'), 200, next);
  assert.deepEqual(modeOf(env), GOOGLE_MODE);
  cleanRun(env);

  const early = makeEnv({ gmStore: known() });
  early.dom.document.visibilityState = 'visible';
  look(early);
  focusType(early, byId(early, 'in'), 'draft');
  altW(early, byId(early, 'in'));
  const old = lastLive(early, '/api/settings');
  saveWrite(early, next);
  assert.equal(live(early, '/api/settings').length, 1);
  reply(old, 200, withModel(SETTINGS(), 'sonnet'));
  early.clock.runTimers(2000);
  reply(lastLive(early, '/api/settings'), 200, next);
  assert.deepEqual(modeOf(early), GOOGLE_MODE);
  cleanRun(early);
});

test('面板開著時存別的設定（模型沒變、連寫作輔助都關掉）→ 面板、語言、語氣、說明都不動；沒開面板時存檔不讀設定', async () => {
  const env = await openVisible('gpt-astra', 'draft');
  const next = withModel(SETTINGS({ write: { enabled: false, targetLang: 'ja', tone: 'formal' } }), 'gpt-astra');
  const before = [selects(env).map((x) => x.value), statusText(env), modeOf(env), fields(env)];
  saveWrite(env, next);
  reply(lastLive(env, '/api/settings'), 200, next);
  assert.ok(shown(env));
  assert.deepEqual([selects(env).map((x) => x.value), statusText(env), modeOf(env), fields(env)], before);
  click(env, btn(env, 'wrtClose'));
  const n = settingsReqs(env).length;
  saveWrite(env, withModel(SETTINGS(), 'google'));
  for (let i = 0; i < 3; i++) env.clock.runTimers(2000);
  assert.equal(settingsReqs(env).length, n);
  cleanRun(env);
});

test('換 AI 前的額度提示：面板開著換了 AI → 換成新模式的說明，不留舊 AI 的錯誤', async () => {
  const env = await openVisible('gpt-astra', 'draft');
  reply(generate(env), 503, { error: { code: 'AI_QUOTA', message: 'x' } });
  assert.equal(statusText(env), T('aiQuota'));
  saveWrite(env, withModel(SETTINGS(), 'gemini-helium'));
  reply(lastLive(env, '/api/settings'), 200, withModel(SETTINGS(), 'gemini-helium'));
  assert.equal(statusText(env), T('wrtHint'));
  assert.ok(!q(env, 'status').classList.contains('err'));
  cleanRun(env);
});

const errorThenSwitch = async (from, to, fail) => {
  const env = await openVisible(from, 'draft');
  fail(env);
  const before = [statusText(env), q(env, 'status').classList.contains('err')];
  const next = withModel(SETTINGS(), to);
  saveWrite(env, next);
  const read = lastLive(env, '/api/settings');
  assert.ok(read, '換模型後有重讀設定');
  reply(read, 200, next);
  cleanRun(env);
  return { before, after: [statusText(env), q(env, 'status').classList.contains('err')] };
};
const byCode = (code, status = 503) => (env) => reply(generate(env), status, { error: { code } });

test('面板開著時換 AI：選用的引擎造成的錯誤換成新模型的說明', async () => {
  const cases = [
    ['sonnet', 'gpt-astra', 'CLAUDE_NOT_LOGGED_IN', 'claudeNotLoggedIn', 'wrtHint'],
    ['sonnet', 'gpt-astra', 'CLAUDE_NOT_FOUND', 'claudeMissing', 'wrtHint'],
    ['sonnet', 'gpt-astra', 'ISOLATION_CHECK_FAILED', 'isolationFailed', 'wrtHint'],
    ['gpt-astra', 'gemini-helium', 'AI_FAILED', 'aiFailed', 'wrtHint'],
    ['gpt-astra', 'sonnet', 'AI_RATE_LIMITED', 'aiRateLimited', 'wrtHint'],
    ['google', 'gpt-astra', 'GOOGLE_UNAVAILABLE', 'googleUnavailable', 'wrtHint'],
    ['google', 'gpt-astra', 'GOOGLE_RATE_LIMITED', 'googleRateLimited', 'wrtHint'],
    ['sonnet', 'google', 'CLAUDE_NOT_LOGGED_IN', 'claudeNotLoggedIn', 'wrtGoogleOnlyTranslate'],
    ['google', 'gpt-astra', 'WRITE_ACTION_NEEDS_CLAUDE', 'wrtGoogleOnlyTranslate', 'wrtHint'],
  ];
  for (const [from, to, code, key, hint] of cases) {
    const r = await errorThenSwitch(from, to, byCode(code));
    assert.deepEqual(r.before, [T(key), true], code);
    assert.deepEqual(r.after, [T(hint), false], `${code}：${from}→${to}`);
  }
});

test('面板開著時換 AI：和引擎無關的錯誤留著（換不換得到 Google 都一樣）', async () => {
  const cases = [
    ['badToken', byCode('UNAUTHORIZED', 401)],
    ['serverDown', (env) => generate(env).opts.onerror()],
    ['wrtTooLong', byCode('PAYLOAD_TOO_LARGE', 413)],
    ['wrtFailed', byCode('SCHEMA_MISMATCH', 502)],
    ['wrtEmpty', (env) => { typeIn(env, draft(env), ''); click(env, btn(env, 'wrtGenerate')); }],
  ];
  for (const to of ['gemini-helium', 'google']) {
    for (const [key, fail] of cases) {
      const r = await errorThenSwitch('gpt-astra', to, fail);
      assert.deepEqual(r.before, [T(key), true], key);
      assert.deepEqual(r.after, [T(key), true], `${key}：→${to}`);
    }
  }
});

test('面板開著時存檔但寫作模型沒變：引擎造成的錯誤留著', async () => {
  for (const [model, code, key] of [['sonnet', 'CLAUDE_NOT_LOGGED_IN', 'claudeNotLoggedIn'], ['gpt-astra', 'AI_FAILED', 'aiFailed']]) {
    const r = await errorThenSwitch(model, model, byCode(code));
    assert.deepEqual(r.after, [T(key), true], code);
  }
});
