'use strict';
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
const SEL_PATH = '/translate/selection/start';
const LEGACY_PATH = '/translate/selection';
const POLL_PATH = '/translate/selection/poll';
const CANCEL_PATH = '/translate/selection/cancel';
const HOST_ID = 'yakuru-selection';

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function makeTarget(obj) {
  obj.ls = [];
  obj.addEventListener = function add(type, fn, opts) {
    const capture = opts === true || !!(opts && opts.capture);
    this.ls.push({ type, fn, capture, passive: !!(opts && opts.passive) });
  };
  obj.removeEventListener = function rm(type, fn, opts) {
    const capture = opts === true || !!(opts && opts.capture);
    this.ls = this.ls.filter((l) => !(l.type === type && l.fn === fn && l.capture === capture));
  };
  obj.count = function count(type) { return this.ls.filter((l) => l.type === type).length; };
  return obj;
}

function makeDom() {
  let hook = () => {};
  const notify = (rec) => hook(rec);
  let docRef = null;
  const pop = { calls: [], throws: false, refuse: false };
  class Node {
    constructor(type) { this.nodeType = type; this.parentNode = null; this.childNodes = []; makeTarget(this); }
    getRootNode() {
      let n = this;
      while (n.parentNode) n = n.parentNode;
      return n.isRoot ? docRef : n;
    }
    get nextSibling() {
      const p = this.parentNode;
      if (!p) return null;
      return p.childNodes[p.childNodes.indexOf(this) + 1] || null;
    }
    get previousSibling() {
      const p = this.parentNode;
      if (!p) return null;
      return p.childNodes[p.childNodes.indexOf(this) - 1] || null;
    }
    get lastChild() { return this.childNodes[this.childNodes.length - 1] || null; }
    get isConnected() {
      let n = this;
      while (n) {
        if (n.isRoot) return true;
        n = n.parentNode || n.host || null;
      }
      return false;
    }
    get assignedSlot() {
      const p = this.parentNode;
      if (!p || !p.shadowRoot) return null;
      const name = this.nodeType === 1 ? (this.getAttribute('slot') || '') : '';
      return [...p.shadowRoot.descendants()].find((e) => e.tagName === 'SLOT' && (e.getAttribute('name') || '') === name) || null;
    }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  }
  class Text extends Node {
    constructor(v) { super(3); this._v = String(v); }
    get nodeValue() { return this._v; }
    set nodeValue(v) { this._v = String(v); notify({ type: 'characterData', target: this, addedNodes: [], removedNodes: [] }); }
    get data() { return this._v; }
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
    getPropertyValue(k) { return this.props[k] || ''; }
    removeProperty(k) { delete this.props[k]; }
  }
  class El extends Node {
    constructor(tag) {
      super(1);
      this.tagName = String(tag).toUpperCase();
      this.attrs = {};
      this.classList = new ClassList(this);
      this.style = new Style();
      this.css = {};
      this.rect = { top: 100, bottom: 120, left: 50, right: 150, width: 100, height: 20 };
      this.shadowRoot = null;
      this.host = null;
      this.value = '';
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
    removeAttribute(k) {
      if (k === 'class') this.classList.set.clear(); else delete this.attrs[k];
      if (k === 'popover') this._popOpen = false;
    }
    showPopover() {
      pop.calls.push(this);
      if (this.getAttribute('popover') === null) throw new Error('NotSupportedError');
      if (!this.isConnected) throw new Error('InvalidStateError');
      if (pop.throws) throw new Error('showPopover 丟例外');
      if (pop.refuse) return;
      this._popOpen = true;
    }
    hidePopover() {
      if (this.getAttribute('popover') === null) throw new Error('NotSupportedError');
      this._popOpen = false;
    }
    getClientRects() {
      if (this.noBox || !this.isConnected) return [];
      const p = this.parentNode;
      if (p && ['SVG', 'TEXT', 'TSPAN', 'G'].includes(p.tagName)) return [];
      if (p && p._shadow && ![...p._shadow.descendants()].some((s) => s.tagName === 'SLOT' && s.getAttribute('name') === null)) return [];
      return [this.getBoundingClientRect()];
    }
    assignedNodes() {
      const root = this.getRootNode();
      if (this.tagName !== 'SLOT' || root.nodeType !== 11 || !root.host) return [];
      return root.host.childNodes.filter((c) => c.assignedSlot === this);
    }
    hasAttribute(k) { return this.getAttribute(k) !== null; }
    get isContentEditable() {
      let n = this;
      while (n && n.nodeType === 1) {
        const v = n.attrs.contenteditable;
        if (v !== undefined) return v.toLowerCase() !== 'false';
        n = n.parentNode;
      }
      return false;
    }
    insertBefore(c, ref) {
      if (c.parentNode) c.parentNode.removeChild(c);
      const i = ref ? this.childNodes.indexOf(ref) : -1;
      if (i === -1) this.childNodes.push(c); else this.childNodes.splice(i, 0, c);
      c.parentNode = this;
      notify({ type: 'childList', target: this, addedNodes: [c], removedNodes: [] });
      return c;
    }
    appendChild(c) { return this.insertBefore(c, null); }
    removeChild(c) {
      const i = this.childNodes.indexOf(c);
      if (i !== -1) {
        this.childNodes.splice(i, 1);
        c.parentNode = null;
        c._popOpen = false;
        notify({ type: 'childList', target: this, addedNodes: [], removedNodes: [c] });
      }
      return c;
    }
    insertAdjacentElement(where, el) {
      assert.equal(where, 'afterend', '假 DOM 只支援 afterend');
      this.parentNode.insertBefore(el, this.nextSibling);
      return el;
    }
    get textContent() { return this.childNodes.map((c) => c.textContent).join(''); }
    set textContent(v) {
      const old = this.childNodes;
      for (const c of old) c.parentNode = null;
      this.childNodes = [];
      if (String(v) !== '') { const t = new Text(v); t.parentNode = this; this.childNodes.push(t); }
      notify({ type: 'childList', target: this, addedNodes: [...this.childNodes], removedNodes: old });
    }
    attachShadow(opts) {
      const r = new El('#shadow-root');
      r.nodeType = 11;
      r.host = this;
      r.mode = opts.mode;
      this.shadowRoot = opts.mode === 'open' ? r : null;
      this._shadow = r;
      return r;
    }
    select() { this.selected = true; }
    getBoundingClientRect() { return { ...this.rect }; }
    checkVisibility() { return this.vis !== false; }
    focus(opts) { (this.focusCalls = this.focusCalls || []).push(opts); }
    matches(sel) {
      if (sel === ':popover-open') return this._popOpen === true;
      const m = sel.match(/^([a-z0-9]+)?(?:#([\w-]+))?((?:\.[\w-]+)*)(?:\[([\w-]+)(?:="([^"]*)")?\])?$/i);
      if (!m) throw new Error(`假 DOM 不支援的選擇器：${sel}`);
      if (m[1] && this.tagName !== m[1].toUpperCase()) return false;
      if (m[2] && this.id !== m[2]) return false;
      for (const c of (m[3] || '').split('.').filter(Boolean)) if (!this.classList.contains(c)) return false;
      if (m[4]) {
        const v = this.getAttribute(m[4]);
        if (v === null || (m[5] !== undefined && v !== m[5])) return false;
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
  docRef = document;
  return { El, Text, html, head, body, document, pop, setHook: (fn) => { hook = fn; } };
}

function builder(dom) {
  return function h(tag, attrs, ...kids) {
    const el = new dom.El(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'css') Object.assign(el.css, v);
      else el.setAttribute(k, v);
    }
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
async function settle(env, rounds = 6) {
  for (let i = 0; i < rounds; i++) {
    await flush();
    env.clock.runTimers(250);
  }
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

const GM_PARAMS = ['GM_xmlhttpRequest', 'GM_getValue', 'GM_setValue', 'GM_registerMenuCommand', 'GM_info', 'unsafeWindow', '__IMT_LOADER__'];
const COLLAPSED = { isCollapsed: true, rangeCount: 0, toString: () => '', getRangeAt() { throw new Error('沒有範圍'); } };

function makeEnv({ href = 'https://example.com/article', gmStore = {}, page = articlePage, iframe = false, clipboard, execResult = true, pageFetch, abortKeepsReply = false } = {}) {
  const dom = makeDom();
  const h = builder(dom);
  if (page) page(h, dom);
  const clock = makeClock();
  const logs = [];
  const requests = [];
  const updates = [];
  const reads = {};
  const mos = [];
  const execCalls = [];
  const u = new URL(href);
  const loc = { href, origin: u.origin, protocol: u.protocol, hostname: u.hostname, pathname: u.pathname, search: u.search };
  const env = { sel: COLLAPSED };
  const win = makeTarget({ fetch: pageFetch, innerHeight: 800, innerWidth: 1200 });
  win.top = !iframe ? win : (iframe === 'same-large' || iframe === 'same-small')
    ? { location: { origin: u.origin }, innerWidth: 1200, innerHeight: 800, postMessage() {}, document: { documentElement: { getAttribute: () => null } } } : {};
  if (iframe === 'same-small') { win.innerWidth = 300; win.innerHeight = 150; }
  win.self = win;
  win.open = () => null;
  win.getSelection = () => env.sel;
  dom.document.execCommand = (cmd) => {
    const ta = [...(host(env) ? host(env)._shadow.descendants() : [])].find((e) => e.tagName === 'TEXTAREA') || null;
    execCalls.push({ cmd, value: ta ? ta.value : null, selected: !!(ta && ta.selected), inShadow: !!ta });
    return execResult;
  };
  const isInside = (n, root) => { while (n) { if (n === root) return true; n = n.parentNode || n.host || null; } return false; };
  class MO {
    constructor(cb) { this.cb = cb; this.targets = []; mos.push(this); }
    observe(target, opts) { this.targets.push({ target, opts }); }
    disconnect() { this.targets = []; }
  }
  dom.setHook((rec) => {
    for (const o of mos) {
      for (const { target, opts } of o.targets) {
        const inScope = rec.target === target || (opts.subtree && isInside(rec.target, target));
        if (!inScope) continue;
        if (rec.type === 'childList' && !opts.childList) continue;
        if (rec.type === 'characterData' && !opts.characterData) continue;
        if (rec.type === 'attributes' && (!opts.attributes || (opts.attributeFilter && !opts.attributeFilter.includes(rec.attributeName)))) continue;
        queueMicrotask(() => { if (o.targets.length) o.cb([rec]); });
        break;
      }
    }
  });
  class IO {
    constructor(cb) { this.cb = cb; this.els = new Set(); }
    observe(el) { this.els.add(el); }
    unobserve(el) { this.els.delete(el); }
    disconnect() { this.els.clear(); }
  }
  const ctx = {
    console: { info: (...a) => logs.push(a), log: () => {}, warn: () => {}, error: () => {} },
    performance, URL, Response, TextDecoder, TextEncoder, Promise, Math, JSON,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    MutationObserver: MO,
    IntersectionObserver: IO,
    Element: dom.El,
    ResizeObserver: class { observe() {} disconnect() {} },
    getComputedStyle: (el) => ({
      display: (el.css && el.css.display) || 'block',
      visibility: (() => { for (let n = el; n; n = n.parentNode || n.host || null) if (n.css && n.css.visibility) return n.css.visibility; return 'visible'; })(),
      cursor: (() => { for (let n = el; n; n = n.parentNode || n.host || null) if (n.css && n.css.cursor) return n.css.cursor; return 'auto'; })(),
      contentVisibility: (el.css && el.css.contentVisibility) || 'visible',
      ...Object.fromEntries(['userSelect', 'webkitUserSelect'].flatMap((k) => {
        for (let n = el; n; n = n.parentNode || n.host || null) if (n.css && n.css[k]) return [[k, n.css[k]]];
        return [];
      })),
      fontSize: '16px', lineHeight: '24px',
    }),
    location: loc,
    navigator: { language: 'en-US', ...(clipboard ? { clipboard } : {}) },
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
      const rec = { opts, path: new URL(opts.url).pathname, aborted: false, replied: false, body: opts.data ? JSON.parse(opts.data) : undefined };
      const ctl = { abort: () => { rec.aborted = true; if (opts.onabort && !abortKeepsReply) opts.onabort({}); } };
      if (rec.path === '/userscript/latest') { updates.push(rec); return ctl; }
      requests.push(rec);
      return ctl;
    },
  };
  vm.createContext(ctx);
  const run = vm.runInContext(`(function (${GM_PARAMS.join(', ')}) {\n${SOURCE}\n})`, ctx, { filename: 'translate.user.js' });
  run(gm.GM_xmlhttpRequest, gm.GM_getValue, gm.GM_setValue, gm.GM_registerMenuCommand, undefined, win, undefined);
  const diags = () => logs.filter((a) => a[0] === '[yakuru:diag]').map((a) => ({ event: a[2], data: JSON.parse(a[3]) }));
  const by = (e) => diags().filter((d) => d.event === e).map((d) => d.data);
  return Object.assign(env, { ctx, win, dom, h, clock, logs, by, diags, requests, updates, reads, gmStore, loc, mos, execCalls });
}

function reply(rec, status, json, headers = '') {
  if (rec.path === SEL_PATH && status === 200 && !(json && typeof json === 'object' && 'done' in json)) json = { done: true, result: json };
  rec.replied = true;
  rec.opts.onload({ status, responseText: JSON.stringify(json), responseHeaders: headers });
}

const upOf = (n) => n.parentNode || n.host || null;
const rootsOf = (n) => { const out = []; for (let x = n; x; x = upOf(x)) if (x.nodeType === 11) out.push(x); return out; };
const insideOf = (n, r) => { for (let x = n; x; x = upOf(x)) if (x === r) return true; return false; };
function dispatch(env, target, type, init = {}) {
  const p = [];
  for (let n = target; n; n = upOf(n)) p.push(n);
  if (p[p.length - 1] === env.dom.html) p.push(env.dom.document);
  if (p[p.length - 1] === env.dom.document) p.push(env.win);
  let cur = null;
  const seen = (n) => cur === null || rootsOf(n).every((r) => r.mode !== 'closed' || insideOf(cur, r));
  let stopped = false;
  const ev = {
    type, isTrusted: true, button: 0, ...init, defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { stopped = true; },
    get propagationStopped() { return stopped; },
    get currentTarget() { return cur; },
    get target() {
      let t = target;
      for (let r = t.getRootNode ? t.getRootNode() : null; r && r.nodeType === 11 && !(cur && insideOf(cur, r)); r = t.getRootNode()) t = r.host;
      return t;
    },
    composedPath: () => p.filter(seen),
  };
  const call = (n, l) => { cur = n; try { l.fn(ev); } finally { cur = null; } };
  for (let i = p.length - 1; i >= 0 && !stopped; i--) for (const l of [...p[i].ls]) if (l.type === type && l.capture) call(p[i], l);
  for (const n of p) {
    if (stopped) break;
    for (const l of [...n.ls]) if (l.type === type && !l.capture) call(n, l);
    if (typeof n[`on${type}`] === 'function') call(n, { fn: n[`on${type}`] });
  }
  return ev;
}
const fireDoc = (env, type, init = {}) => dispatch(env, env.dom.document, type, init);
const fireWin = (env, type, init = {}) => dispatch(env, env.win, type, init);

function rangeSel(env, el, { text, start, end, common, startOffset } = {}) {
  const first = el.childNodes.find((c) => c.nodeType === 3) || el;
  return {
    isCollapsed: false,
    rangeCount: 1,
    toString: () => (text !== undefined ? text : el.textContent),
    getRangeAt: () => ({
      startContainer: start || first, startOffset, endContainer: end || first, commonAncestorContainer: common || el,
      getBoundingClientRect: () => el.getBoundingClientRect(), getClientRects: () => [el.getBoundingClientRect()],
    }),
  };
}

function mouseSelect(env, el, opts = {}) {
  const trusted = opts.trusted !== false;
  dispatch(env, el, 'pointerdown', { isTrusted: trusted });
  env.sel = rangeSel(env, el, opts);
  fireDoc(env, 'selectionchange');
  dispatch(env, el, 'mouseup', { isTrusted: trusted });
}

function collapse(env, trusted = true) {
  env.sel = COLLAPSED;
  fireDoc(env, 'selectionchange', { isTrusted: trusted });
}

const host = (env) => env.dom.document.getElementById(HOST_ID);
const part = (env, cls) => host(env)._shadow.children.find((c) => c.classList.contains(cls));
const icon = (env) => part(env, 'icon');
const panel = (env) => part(env, 'panel');
const iconShown = (env) => !!host(env) && icon(env).classList.contains('show');
const panelShown = (env) => !!host(env) && panel(env).classList.contains('show');
const find = (root, cls) => [...root.descendants()].find((e) => e.classList.contains(cls)) || null;
const findAll = (root, cls) => [...root.descendants()].filter((e) => e.classList.contains(cls));
const panelBody = (env) => find(panel(env), 'body');
const copyBtn = (env) => find(panel(env), 'copy');
const noteText = (env) => find(panel(env), 'note').textContent;

function clickIcon(env, trusted = true) {
  const i = icon(env);
  const pd = dispatch(env, i, 'pointerdown', { isTrusted: trusted });
  const md = dispatch(env, i, 'mousedown', { isTrusted: trusted });
  dispatch(env, i, 'mouseup', { isTrusted: trusted });
  dispatch(env, i, 'click', { isTrusted: trusted });
  return { pd, md };
}

function clickCopy(env) {
  const b = copyBtn(env);
  const pd = dispatch(env, b, 'pointerdown');
  const md = dispatch(env, b, 'mousedown');
  dispatch(env, b, 'mouseup');
  dispatch(env, b, 'click');
  return { pd, md };
}

const live = (env, p) => env.requests.filter((r) => r.path === p && !r.replied && !r.aborted);
const selReqs = (env) => env.requests.filter((r) => r.path === SEL_PATH);
const settingsReqs = (env) => env.requests.filter((r) => r.path === '/api/settings');
const lastLive = (env, p) => { const l = live(env, p); return l[l.length - 1]; };

const SETTINGS = (patch = {}) => ({
  settings: {
    token: SECRET,
    general: { targetLang: 'zh-TW', uiLang: 'en', displayMode: 'dual', disabledSites: [], ...(patch.general || {}) },
    concurrency: 2,
    timeouts: { webpage: 60, selection: 30, subtitles: 180, image: 120, live: 60, ...(patch.timeouts || {}) },
    webpage: { scope: 'main', continuous: true, autoTranslate: false, minChars: 2, immediateChars: 4999, translateToBottom: false },
    floatingBall: { enabled: true, side: 'right', opacity: 85, hiddenSites: [] },
    selection: { enabled: true, trigger: 'click', blockedSites: [], translateSameLang: false, ...(patch.selection || {}) },
    models: { selection: 'haiku' },
  },
  meta: {},
});
const paired = (extra = {}) => ({ serverOrigin: ORIGIN, token: SECRET, uiLang: 'en', ...extra });
const cacheOf = (patch) => JSON.stringify(us.settingsCacheFrom(SETTINGS(patch).settings));

const WORD = { kind: 'word', translation: '銀行', reading: 'bæŋk', senses: [{ pos: 'n.', meaning: '銀行' }, { pos: 'n.', meaning: '河岸' }, { pos: 'v.', meaning: '存錢' }, { pos: 'v.', meaning: '傾斜' }] };

function articlePage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  dom.body.appendChild(h('main', {},
    h('p', { id: 'p1' }, 'The bank of the river was steep and muddy.'),
    h('p', { id: 'p2' }, 'Another paragraph about something else entirely.'),
    h('p', { id: 'zh' }, '中文段落'),
    h('p', { id: 'kana' }, 'ありがとう'),
    h('p', { id: 'ja', lang: 'ja' }, '勉強'),
    h('p', { id: 'num' }, '12345'),
    h('p', { id: 'tr', 'data-imt-tr': '1' }, 'Translated node words'),
    h('input', { id: 'in' }),
    h('textarea', { id: 'ta' }, 'Textarea words here'),
    h('div', { contenteditable: 'true', id: 'ed' }, h('p', { id: 'edp' }, 'Editable words here')),
    h('div', { id: 'dv-web-player' }, h('p', { id: 'pv' }, 'Player words here')),
  ));
}

async function sendBank(env, { settings = SETTINGS(), el = 'p1', text = 'bank', ...sel } = {}) {
  mouseSelect(env, env.dom.document.getElementById(el), { text, ...sel });
  clickIcon(env);
  reply(lastLive(env, '/api/settings'), 200, settings);
  await settle(env);
  return lastLive(env, SEL_PATH);
}

function noLeak(env, ...secrets) {
  const all = JSON.stringify(env.logs);
  for (const s of [SECRET, ...secrets]) assert.ok(!all.includes(s), `console 洩漏：${String(s).slice(0, 20)}…`);
}

const byId = (env, id) => env.dom.document.getElementById(id);

test('閒置：從 bootLoader 進入，反白模組有啟動、聽事件；0 請求、通行碼讀 0 次、沒有計時器、沒有掛宿主', async () => {
  const env = makeEnv({ gmStore: paired() });
  assert.deepEqual(env.by('sel-init'), [{ trigger: 'click', reason: null, available: true }]);
  assert.equal(host(env), null, '宿主延到第一次要顯示圖示時才掛');
  for (const t of ['mouseup', 'keyup', 'pointerdown', 'keydown']) assert.ok(env.win.ls.some((l) => l.type === t && l.capture), t);
  assert.equal(env.dom.document.count('selectionchange'), 1);
  await settle(env);
  assert.equal(env.requests.length, 0);
  assert.equal(env.reads.token || 0, 0);
  assert.equal(env.clock.timers.size, 0);
  dispatch(env, byId(env, 'p1'), 'pointerdown');
  dispatch(env, byId(env, 'p1'), 'mouseup');
  fireDoc(env, 'selectionchange');
  assert.equal(host(env), null);
  assert.equal(env.requests.length, 0);
  assert.equal(env.clock.timers.size, 0);
});

test('設定頁、跨網域 iframe、同源但不到最上層一半的 iframe：不啟動反白模組（0 監聽、0 讀設定快照、0 請求）', () => {
  const s = makeEnv({ href: 'http://127.0.0.1:9123/settings', gmStore: paired(), page: null });
  assert.deepEqual(s.by('sel-init'), []);
  assert.equal(s.win.count('mouseup'), 0);
  for (const iframe of [true, 'same-small']) {
    const f = makeEnv({ gmStore: paired(), iframe });
    assert.deepEqual(f.by('sel-init'), [], String(iframe));
    assert.equal(f.win.count('mouseup'), 0);
    assert.equal(f.reads.settingsCache || 0, 0);
    assert.equal(f.requests.length, 0);
  }
});

test('A126 同源而且佔最上層一半以上的 iframe（fancybox 詳細頁）：反白模組照常啟動——選取出圖示、點之前 0 請求、點了才讀設定再送選取文字；沒有懸浮球', async () => {
  const env = makeEnv({ gmStore: paired(), iframe: 'same-large' });
  assert.equal(env.by('sel-init').length, 1);
  assert.deepEqual(env.by('loader-boot').map((b) => b.mode), ['builtin']);
  mouseSelect(env, byId(env, 'p1'), { text: 'bank' });
  assert.ok(iconShown(env), '出圖示');
  await settle(env);
  assert.equal(env.requests.length, 0, '點之前 0 請求');
  assert.equal(env.reads.token || 0, 0, '點之前通行碼讀 0 次');
  clickIcon(env);
  const sr = settingsReqs(env);
  assert.equal(sr.length, 1, '點了才讀設定');
  reply(sr[0], 200, SETTINGS());
  await settle(env);
  assert.equal(selReqs(env).length, 1);
  assert.equal(selReqs(env)[0].body.text, 'bank');
  assert.equal(env.dom.document.getElementById('yakuru-ball'), null, '框架裡沒有懸浮球');
});

test('click（預設）：選取只出圖示（點之前 0 請求、通行碼讀 0 次）；點圖示才讀設定、再送選取文字與段落；單字的呈現', async () => {
  const env = makeEnv({ gmStore: paired() });
  mouseSelect(env, byId(env, 'p1'), { text: 'bank' });
  assert.ok(iconShown(env), '出圖示');
  assert.ok(!panelShown(env));
  assert.equal(host(env).parentNode, env.dom.html, '宿主掛在 <html> 下');
  assert.equal(host(env)._shadow.mode, 'closed');
  assert.equal(host(env).shadowRoot, null, '外面拿不到 shadow root');
  assert.equal(host(env).style.props.all, 'initial');
  assert.ok(host(env)._shadow.children.some((c) => c.tagName === 'STYLE'), '樣式自帶');
  assert.equal(icon(env).getAttribute('title'), 'Translate selection');
  assert.deepEqual(env.by('sel-icon'), [{ chars: 4, trigger: 'click' }]);
  await settle(env);
  assert.equal(env.requests.length, 0, '點之前 0 請求');
  assert.equal(env.reads.token || 0, 0, '點之前通行碼讀 0 次');
  assert.equal(env.clock.timers.size, 0);

  const { pd, md } = clickIcon(env);
  assert.equal(pd.defaultPrevented, true, 'pointerdown 被擋（頁面選取不收合）');
  assert.equal(md.defaultPrevented, true, 'mousedown 被擋');
  assert.ok(panelShown(env));
  assert.ok(!iconShown(env));
  assert.ok(find(panelBody(env), 'loading'), '載入中');
  assert.equal(find(panelBody(env), 'loading').textContent, 'Translating…');
  const sr = settingsReqs(env);
  assert.equal(sr.length, 1, '點了才讀設定');
  assert.equal(sr[0].opts.method, 'GET');
  assert.equal(sr[0].opts.data, undefined);
  assert.equal(selReqs(env).length, 0, '設定回來前不送文字');
  reply(sr[0], 200, SETTINGS());
  await settle(env);

  const reqs = selReqs(env);
  assert.equal(reqs.length, 1);
  const r = reqs[0];
  assert.equal(r.opts.method, 'POST');
  assert.match(r.opts.url, new RegExp(`^${ORIGIN}/translate/selection/start\\?_r=[0-9a-z]+$`), '本機請求帶不重複的 _r 參數（瀏覽器端並行）');
  assert.equal(r.opts.redirect, 'manual', '帶 redirect:manual（瀏覽器端並行）');
  assert.equal(Object.getPrototypeOf(r.opts), null, '選項是無原型物件');
  assert.equal(Object.getPrototypeOf(r.opts.headers), null, '標頭是無原型物件');
  assert.equal(r.opts.headers['X-Token'], SECRET);
  assert.equal(r.opts.headers['Content-Type'], 'application/json');
  assert.equal(r.opts.anonymous, true);
  assert.equal(r.opts.timeout, 45000, '逾時＝30 秒＋15 秒');
  assert.deepEqual(r.body, { text: 'bank', context: 'The bank of the river was steep and muddy.', targetLang: 'zh-TW' });
  assert.ok(find(panelBody(env), 'loading'), '回來前仍是載入中');

  reply(r, 200, WORD, 'X-Cache: MISS\r\n');
  await settle(env);
  const b = panelBody(env);
  assert.ok(!find(b, 'loading'), '載入狀態結束');
  const tr = find(b, 'tr');
  assert.equal(tr.textContent, '銀行');
  assert.equal(tr.getAttribute('lang'), 'zh-Hant-TW');
  assert.match(tr.style.props['font-family'], /JhengHei/);
  assert.equal(find(b, 'reading').textContent, 'bæŋk');
  const senses = findAll(b, 'sense');
  assert.equal(senses.length, 3, '最多 3 條');
  assert.deepEqual(senses.map((s) => [find(s, 'pos').textContent, find(s, 'meaning').textContent]), [['n.', '銀行'], ['n.', '河岸'], ['v.', '存錢']]);
  assert.ok(!find(panel(env), 'actions').classList.contains('off'), '有複製按鈕');
  assert.equal(copyBtn(env).textContent, 'Copy translation');
  assert.deepEqual(env.by('sel-result').map((d) => [d.ok, d.status, d.kind, d.cached]), [[true, 200, 'word', false]]);
  assert.deepEqual(env.by('sel-send').map((d) => [d.chars, d.ctx, d.timeoutMs, d.source]), [[4, 42, 45000, 'click']]);
  const snap = JSON.parse(env.gmStore.settingsCache);
  assert.deepEqual(snap.selection, { enabled: true, trigger: 'click', blockedSites: [], translateSameLang: false });
  assert.ok(!env.gmStore.settingsCache.includes(SECRET));
  noLeak(env, 'bank', 'river', '銀行', '河岸', 'bæŋk');
});

function hiddenCtxPage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  const noCv = h('span', {}, 'CheckVis secret. ');
  noCv.vis = false;
  noCv.checkVisibility = () => true;
  dom.body.appendChild(h('main', {},
    h('div', { id: 'ctx' },
      'The bank was steep. ',
      h('details', { id: 'det' }, h('summary', {}, 'More info'), 'Loose secret. ', h('p', {}, 'Para secret.'), h('summary', {}, 'Second summary secret.')),
      h('span', { css: { visibility: 'collapse' } }, 'Collapse secret. '),
      h('span', { css: { contentVisibility: 'hidden' } }, 'Cv secret. '),
      h('span', { inert: '' }, 'Inert secret. '),
      h('span', { role: 'textbox' }, 'Textbox secret. '),
      h('span', { role: 'combobox' }, 'Combobox secret. '),
      noCv,
      ' Visible tail.'),
    h('div', { id: 'ctx2' },
      'The bank was steep. ',
      h('span', { hidden: '' }, 'Hidden-attr secret. '),
      h('span', { 'aria-hidden': 'true' }, 'Aria secret. '),
      h('span', { css: { display: 'none' } }, 'Display secret. '),
      h('span', { css: { visibility: 'hidden' } }, 'Visibility secret. '),
      h('script', {}, 'Script secret.'), h('style', {}, 'Style secret.'), h('template', {}, 'Template secret.'), h('noscript', {}, 'Noscript secret.'),
      h('span', { 'data-imt-tr': '1' }, 'Own translation secret. '),
      h('span', { id: 'yakuru-ball' }, 'Own ball secret. '),
      h('input', {}), h('textarea', {}, 'Textarea secret.'), h('select', {}, h('option', {}, 'Option secret.')),
      h('span', { contenteditable: 'true' }, 'Editable secret. '),
      ' Visible tail.'),
  ));
}

test('上下文只收看得到的字：收合的 <details>（只算第一個 summary）、visibility:collapse、content-visibility:hidden、inert、role=textbox／combobox、checkVisibility()=false 都不收', async () => {
  const env = makeEnv({ gmStore: paired(), page: hiddenCtxPage });
  const r = await sendBank(env, { el: 'ctx' });
  assert.ok(r, '有送出');
  assert.ok(!/secret/i.test(r.body.context || ''), `上下文帶到看不到的字：${r.body.context}`);
  assert.equal(r.body.context, 'The bank was steep. More info Visible tail.');
  const env2 = makeEnv({ gmStore: paired(), page: hiddenCtxPage });
  byId(env2, 'det').setAttribute('open', '');
  const r2 = await sendBank(env2, { el: 'ctx' });
  assert.equal(r2.body.context, 'The bank was steep. More infoLoose secret. Para secret.Second summary secret. Visible tail.');
});

test('上下文不收（既有行為的確認）：hidden、aria-hidden、display:none、visibility:hidden、script／style／template／noscript、譯文節點、腳本自己的節點、表單、可編輯區', async () => {
  const env = makeEnv({ gmStore: paired(), page: hiddenCtxPage });
  const r = await sendBank(env, { el: 'ctx2' });
  assert.equal(r.body.context, 'The bank was steep. Visible tail.');
});

const LONG_HEAD = 'The river bank was muddy. ';
const LONG_FILL = 'filler '.repeat(120);
const LONG_TAIL = 'I deposited money at the bank today. ';
const LONG_MORE = 'more '.repeat(120);
function longPage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  dom.body.appendChild(h('main', {},
    h('p', { id: 'long' }, LONG_HEAD + LONG_FILL + LONG_TAIL + LONG_MORE),
    h('p', { id: 'multi' }, LONG_HEAD, h('b', {}, LONG_FILL), 'I deposited money at the ', h('i', { id: 'it' }, 'bank'), ' today. ', LONG_MORE),
    h('p', { id: 'ruby' }, LONG_HEAD, LONG_FILL, h('ruby', {}, '銀', h('rt', { id: 'rt' }, 'bank')), ' ', LONG_MORE),
  ));
}

test('重複的詞：以選取起點的實際位置為中心截上下文（選後面那次就送後面那段）；起點找不到 → 不送上下文', async () => {
  const want = (ctx) => {
    assert.ok(ctx, '有上下文');
    assert.ok(ctx.includes('money at the bank'), `上下文不是選取的那一處：${ctx.slice(0, 60)}…`);
    assert.ok(!ctx.includes('river bank'), '帶到前面那一次（河岸）');
  };
  const env = makeEnv({ gmStore: paired(), page: longPage });
  const p = byId(env, 'long');
  const r = await sendBank(env, { el: 'long', startOffset: p.textContent.lastIndexOf('bank') });
  want(r.body.context);
  const env2 = makeEnv({ gmStore: paired(), page: longPage });
  const it = byId(env2, 'it');
  const r2 = await sendBank(env2, { el: 'multi', start: it.childNodes[0], startOffset: 0 });
  want(r2.body.context);
  const env3 = makeEnv({ gmStore: paired(), page: longPage });
  const m = byId(env3, 'multi');
  const r3 = await sendBank(env3, { el: 'multi', start: m, startOffset: m.childNodes.indexOf(byId(env3, 'it')) });
  want(r3.body.context);
  const env4 = makeEnv({ gmStore: paired(), page: longPage });
  const r4 = await sendBank(env4, { el: 'ruby', start: byId(env4, 'rt').childNodes[0], startOffset: 0 });
  assert.deepEqual(Object.keys(r4.body).sort(), ['targetLang', 'text']);
  const env5 = makeEnv({ gmStore: paired() });
  const r5 = await sendBank(env5, { startOffset: 4 });
  assert.equal(r5.body.context, 'The bank of the river was steep and muddy.');
});

test('句子：只顯示譯文；逾時用設定的 timeouts.selection＋15 秒；找不到選取文字時不送上下文', async () => {
  const env = makeEnv({ gmStore: paired() });
  const r = await sendBank(env, { settings: SETTINGS({ timeouts: { selection: 60 } }), text: 'The bank of the river' });
  assert.equal(r.opts.timeout, 75000);
  reply(r, 200, { kind: 'text', translation: '河岸。' });
  await settle(env);
  const tr = find(panelBody(env), 'tr');
  assert.equal(tr.className, 'tr text');
  assert.equal(tr.textContent, '河岸。');
  assert.equal(find(panelBody(env), 'reading'), null);
  assert.equal(find(panelBody(env), 'senses'), null);
  const env2 = makeEnv({ gmStore: paired() });
  const r2 = await sendBank(env2, { text: 'words not in this paragraph' });
  assert.deepEqual(r2.body, { text: 'words not in this paragraph', targetLang: 'zh-TW' });
  const env3 = makeEnv({ gmStore: paired() });
  const r3 = await sendBank(env3, { text: 'The bank of the river was steep and muddy.' });
  assert.deepEqual(Object.keys(r3.body).sort(), ['targetLang', 'text']);
});

test('防 XSS：譯文、讀音、詞性、解釋含標記 → 只以文字出現，浮層沒有多出任何元素', async () => {
  const env = makeEnv({ gmStore: paired() });
  const r = await sendBank(env);
  const evil = '<img src=x onerror=alert(1)>';
  reply(r, 200, { kind: 'word', translation: evil, reading: '<b>r</b>', senses: [{ pos: '<i>n</i>', meaning: '<script>alert(2)</script>' }] });
  await settle(env);
  const b = panelBody(env);
  assert.equal(find(b, 'tr').textContent, evil);
  assert.equal(find(b, 'reading').textContent, '<b>r</b>');
  assert.equal(find(b, 'pos').textContent, '<i>n</i>');
  assert.equal(find(b, 'meaning').textContent, '<script>alert(2)</script>');
  const tags = [...host(env)._shadow.descendants()].map((e) => e.tagName);
  for (const bad of ['IMG', 'B', 'I', 'SCRIPT']) assert.ok(!tags.includes(bad), bad);
  assert.equal(find(b, 'tr').children.length, 0);
  const env2 = makeEnv({ gmStore: paired() });
  const r2 = await sendBank(env2);
  reply(r2, 502, { error: { code: 'SCHEMA_MISMATCH', message: '<img src=x onerror=alert(3)>' } });
  await settle(env2);
  assert.equal(find(panelBody(env2), 'err').textContent, us.t('selFailed', 'en'));
  assert.ok(![...host(env2)._shadow.descendants()].some((e) => e.tagName === 'IMG'));
});

test('複製：先用 navigator.clipboard.writeText，成功顯示「已複製」；按鈕按下去不讓選取收合', async () => {
  const writes = [];
  const clipboard = { writeText: (s) => { writes.push(s); return Promise.resolve(); } };
  const env = makeEnv({ gmStore: paired(), clipboard });
  const r = await sendBank(env);
  reply(r, 200, { kind: 'text', translation: '河岸的銀行' });
  await settle(env);
  const { pd, md } = clickCopy(env);
  assert.equal(pd.defaultPrevented, true);
  assert.equal(md.defaultPrevented, true);
  assert.ok(panelShown(env), '按複製不會關浮層');
  await settle(env);
  assert.deepEqual(writes, ['河岸的銀行']);
  assert.equal(noteText(env), 'Copied');
  assert.deepEqual(env.by('sel-copy'), [{ ok: true, via: 'clipboard' }]);
  assert.equal(env.execCalls.length, 0);
  noLeak(env, '河岸的銀行');
});

test('複製：沒有 clipboard API 或它失敗 → shadow root 裡的隱藏 textarea＋execCommand(copy)；都失敗顯示「無法複製」', async () => {
  const env = makeEnv({ gmStore: paired() });
  const r = await sendBank(env);
  reply(r, 200, { kind: 'text', translation: '譯文一' });
  await settle(env);
  const bodyBefore = env.dom.body.childNodes.length;
  clickCopy(env);
  await settle(env);
  assert.deepEqual(env.execCalls, [{ cmd: 'copy', value: '譯文一', selected: true, inShadow: true }]);
  assert.ok(![...host(env)._shadow.descendants()].some((e) => e.tagName === 'TEXTAREA'), '用完就拿掉');
  assert.equal(env.dom.body.childNodes.length, bodyBefore, '沒有動到頁面本身');
  assert.equal(noteText(env), 'Copied');
  assert.deepEqual(env.by('sel-copy'), [{ ok: true, via: 'execCommand' }]);

  const rejecting = { writeText: () => Promise.reject(new Error('NotAllowedError')) };
  const env2 = makeEnv({ gmStore: paired(), clipboard: rejecting, execResult: false });
  const r2 = await sendBank(env2);
  reply(r2, 200, { kind: 'text', translation: '譯文二' });
  await settle(env2);
  clickCopy(env2);
  await settle(env2);
  assert.equal(env2.execCalls.length, 1, 'clipboard 失敗 → 退回 execCommand');
  assert.equal(noteText(env2), "Couldn't copy");
  assert.deepEqual(env2.by('sel-copy'), [{ ok: false, via: 'execCommand' }]);
});

test('關閉：Esc、點外面關閉（作廢在飛的請求）；按在浮層裡不關；isTrusted=false 的 Esc 不理', async () => {
  const env = makeEnv({ gmStore: paired() });
  const r = await sendBank(env);
  reply(r, 200, WORD);
  await settle(env);
  dispatch(env, find(panelBody(env), 'tr'), 'pointerdown');
  dispatch(env, find(panelBody(env), 'tr'), 'mouseup');
  assert.ok(panelShown(env));
  fireWin(env, 'keydown', { key: 'Escape', isTrusted: false });
  assert.ok(panelShown(env), '假的 Esc 不理');
  fireWin(env, 'keydown', { key: 'a' });
  assert.ok(panelShown(env));
  fireWin(env, 'keydown', { key: 'Escape' });
  assert.ok(!panelShown(env));
  assert.deepEqual(env.by('sel-close').map((d) => d.why), ['esc']);

  const env2 = makeEnv({ gmStore: paired() });
  const r2 = await sendBank(env2);
  dispatch(env2, byId(env2, 'p2'), 'pointerdown');
  assert.ok(!panelShown(env2));
  assert.equal(r2.aborted, true);
  assert.deepEqual(env2.by('sel-close').map((d) => d.why), ['outside']);
  reply(r2, 200, WORD);
  await settle(env2);
  assert.ok(!panelShown(env2));
  assert.deepEqual(env2.by('sel-result'), []);
  const env3 = makeEnv({ gmStore: paired() });
  await sendBank(env3);
  dispatch(env3, byId(env3, 'p2'), 'pointerdown', { isTrusted: false });
  assert.ok(panelShown(env3));
});

test('選取消失：只有圖示 → 收掉；按在圖示上造成的不收；浮層開著時不收；假的 selectionchange 不理', async () => {
  const env = makeEnv({ gmStore: paired() });
  mouseSelect(env, byId(env, 'p1'), { text: 'bank' });
  assert.ok(iconShown(env));
  collapse(env, false);
  assert.ok(iconShown(env), '假的 selectionchange 不理');
  dispatch(env, icon(env), 'pointerdown');
  collapse(env);
  assert.ok(iconShown(env));
  dispatch(env, icon(env), 'mouseup');
  collapse(env);
  assert.ok(!iconShown(env));
  assert.deepEqual(env.by('sel-close').map((d) => d.why), ['collapsed']);
  mouseSelect(env, byId(env, 'p1'), { text: 'bank' });
  clickIcon(env);
  collapse(env);
  assert.ok(panelShown(env), '浮層開著不收');
  assert.equal(live(env, '/api/settings').length, 1, '請求也沒被作廢');
});

test('按在圖示上、在別處放開（沒有 mouseup、沒有 click）：pointerup 就結束「按在自己身上」，之後選取消失照樣收掉圖示', () => {
  const env = makeEnv({ gmStore: paired() });
  mouseSelect(env, byId(env, 'p1'), { text: 'bank' });
  const pd = dispatch(env, icon(env), 'pointerdown');
  assert.equal(pd.defaultPrevented, true);
  dispatch(env, byId(env, 'p2'), 'pointerup');
  collapse(env);
  assert.ok(!iconShown(env), '沒有卡在「按著」');
  assert.equal(env.requests.length, 0);
  mouseSelect(env, byId(env, 'p1'), { text: 'bank' });
  dispatch(env, icon(env), 'pointerdown');
  dispatch(env, icon(env), 'pointerup');
  dispatch(env, icon(env), 'click');
  assert.ok(panelShown(env));
  assert.equal(settingsReqs(env).length, 1);
});

test('位置：圖示放在選取結尾附近、浮層放在選取下方；靠近視窗右下角時翻到上方並夾在可視範圍內', async () => {
  const env = makeEnv({ gmStore: paired() });
  mouseSelect(env, byId(env, 'p1'), { text: 'bank' });
  assert.deepEqual([icon(env).style.props.left, icon(env).style.props.top], ['152px', '122px']);
  clickIcon(env);
  assert.deepEqual([panel(env).style.props.left, panel(env).style.props.top], ['50px', '126px']);
  fireWin(env, 'keydown', { key: 'Escape' });
  const p = byId(env, 'p2');
  p.rect = { left: 1150, right: 1190, top: 760, bottom: 780, width: 40, height: 20 };
  mouseSelect(env, p);
  assert.deepEqual([icon(env).style.props.left, icon(env).style.props.top], ['1168px', '734px']);
  clickIcon(env);
  assert.deepEqual([panel(env).style.props.left, panel(env).style.props.top], ['1092px', '734px']);
});

test('捲動：圖示顯示期間才聽 scroll（window、capture＋passive）；捲動時用目前的選取重新定位；選取捲出可視範圍先藏、捲回來再出現；不加計時器', async () => {
  const env = makeEnv({ gmStore: paired() });
  const scrollLs = () => env.win.ls.filter((l) => l.type === 'scroll');
  assert.equal(scrollLs().length, 0, '閒置不聽 scroll');
  const p = byId(env, 'p1');
  mouseSelect(env, p, { text: 'bank' });
  assert.deepEqual([icon(env).style.props.left, icon(env).style.props.top], ['152px', '122px']);
  assert.deepEqual(scrollLs().map((l) => [l.capture, l.passive]), [[true, true]], '圖示出現時掛上');
  p.rect = { left: 50, right: 150, top: 300, bottom: 320, width: 100, height: 20 };
  fireDoc(env, 'scroll');
  assert.deepEqual([icon(env).style.props.left, icon(env).style.props.top], ['152px', '322px'], '用目前的選取重新定位');
  assert.ok(iconShown(env));
  p.rect = { left: 50, right: 150, top: 400, bottom: 420, width: 100, height: 20 };
  fireDoc(env, 'scroll', { isTrusted: false });
  assert.equal(icon(env).style.props.top, '322px');
  p.rect = { left: 50, right: 150, top: -200, bottom: -180, width: 100, height: 20 };
  fireDoc(env, 'scroll');
  assert.ok(!iconShown(env), '選取看不到 → 圖示先藏');
  assert.equal(scrollLs().length, 1, '還在聽（捲回來要再出現）');
  assert.deepEqual(env.by('sel-close'), []);
  p.rect = { left: 50, right: 150, top: 200, bottom: 220, width: 100, height: 20 };
  fireDoc(env, 'scroll');
  assert.ok(iconShown(env), '捲回來再出現');
  assert.equal(icon(env).style.props.top, '222px');
  p.rect = { left: 50, right: 150, top: 500, bottom: 520, width: 100, height: 20 };
  dispatch(env, byId(env, 'p2'), 'scroll');
  assert.equal(icon(env).style.props.top, '522px');
  p.rect = { left: 50, right: 150, top: -200, bottom: -180, width: 100, height: 20 };
  fireDoc(env, 'scroll');
  assert.ok(!iconShown(env));
  p.rect = { left: 50, right: 150, top: 500, bottom: 520, width: 100, height: 20 };
  dispatch(env, p, 'mouseup');
  assert.ok(iconShown(env), '同一個選取：放開滑鼠時再出現');
  assert.equal(icon(env).style.props.top, '522px');
  assert.equal(env.by('sel-icon').length, 1, '同一個選取不重畫（不重記 sel-icon）');
  env.sel = rangeSel(env, byId(env, 'p2'));
  fireDoc(env, 'scroll');
  assert.ok(!iconShown(env));
  assert.equal(env.clock.timers.size, 0, '沒有加計時器');
  collapse(env);
  assert.equal(scrollLs().length, 0, '收掉時移除');
  mouseSelect(env, p, { text: 'bank' });
  assert.equal(scrollLs().length, 1);
  clickIcon(env);
  assert.equal(scrollLs().length, 0, '浮層開著不聽');
  fireWin(env, 'keydown', { key: 'Escape' });
  assert.equal(scrollLs().length, 0);
});

test('捲動後才點圖示：浮層用捲動後的選取位置開', () => {
  const env = makeEnv({ gmStore: paired() });
  const p = byId(env, 'p1');
  mouseSelect(env, p, { text: 'bank' });
  p.rect = { left: 50, right: 150, top: 300, bottom: 320, width: 100, height: 20 };
  fireDoc(env, 'scroll');
  clickIcon(env);
  assert.deepEqual([panel(env).style.props.left, panel(env).style.props.top], ['50px', '326px']);
});

async function openPanelAt(env, rect) {
  const p = byId(env, 'p1');
  p.rect = { ...rect, width: rect.right - rect.left, height: rect.bottom - rect.top };
  mouseSelect(env, p, { text: 'bank' });
  clickIcon(env);
  reply(lastLive(env, '/api/settings'), 200, SETTINGS());
  await settle(env);
  return { p, r: lastLive(env, SEL_PATH) };
}
const panelPos = (env) => [panel(env).style.props.left, panel(env).style.props.top];
const growPanel = (env, h) => { panel(env).rect = { left: 0, right: 100, top: 0, bottom: h, width: 100, height: h }; };

test('結果變高、沒捲動：選取還在畫面上 → 用目前的選取重新擺（下面放不下就放上面，不夾成蓋住選取）', async () => {
  const env = makeEnv({ gmStore: paired() });
  const { r } = await openPanelAt(env, { left: 50, right: 150, top: 600, bottom: 620 });
  assert.deepEqual(panelPos(env), ['50px', '626px'], '載入中：放在選取下方');
  growPanel(env, 300);
  reply(r, 200, WORD);
  await settle(env);
  assert.deepEqual(panelPos(env), ['50px', '294px'], '600-6-300：放到選取上方，不是夾成 492 蓋住選取');
  const env2 = makeEnv({ gmStore: paired() });
  const o2 = await openPanelAt(env2, { left: 50, right: 150, top: 770, bottom: 790 });
  assert.equal(panel(env2).style.props.top, '744px', '下面放不下：開在上方（770-6-20）');
  growPanel(env2, 300);
  reply(o2.r, 200, WORD);
  await settle(env2);
  assert.equal(panel(env2).style.props.top, '464px', '770-6-300');
  const env3 = makeEnv({ gmStore: paired() });
  const o3 = await openPanelAt(env3, { left: 50, right: 150, top: 770, bottom: 790 });
  growPanel(env3, 900);
  reply(o3.r, 200, WORD);
  await settle(env3);
  assert.equal(panel(env3).style.props.top, '8px');
  const env4 = makeEnv({ gmStore: paired() });
  const o4 = await openPanelAt(env4, { left: 50, right: 150, top: 600, bottom: 620 });
  growPanel(env4, 300);
  reply(o4.r, 503, { error: { code: 'QUEUE_FULL', message: 'm' } });
  await settle(env4);
  assert.equal(panel(env4).style.props.top, '294px');
});

test('請求進行中捲動、選取移到畫面別處且看得到 → 結果出現在選取的新位置旁（浮層開著不聽 scroll，只在結果回來時量一次）', async () => {
  const env = makeEnv({ gmStore: paired() });
  const { p, r } = await openPanelAt(env, { left: 50, right: 150, top: 600, bottom: 620 });
  assert.equal(env.win.ls.filter((l) => l.type === 'scroll').length, 0, '浮層開著不聽 scroll');
  p.rect = { left: 300, right: 400, top: 100, bottom: 120, width: 100, height: 20 };
  fireDoc(env, 'scroll');
  assert.deepEqual(panelPos(env), ['50px', '626px'], '捲動當下不跟著動');
  growPanel(env, 300);
  reply(r, 200, WORD);
  await settle(env);
  assert.deepEqual(panelPos(env), ['300px', '126px'], '結果放在選取的新位置下方');
  const env2 = makeEnv({ gmStore: paired() });
  const o2 = await openPanelAt(env2, { left: 50, right: 150, top: 100, bottom: 120 });
  o2.p.rect = { left: 50, right: 150, top: 400, bottom: 420, width: 100, height: 20 };
  reply(o2.r, 200, WORD);
  await settle(env2);
  assert.deepEqual(panelPos(env2), ['50px', '426px']);
});

test('（回歸守衛）選取已捲出畫面或已消失、或換成別的字 → 浮層留在原位，只夾回可視範圍', async () => {
  const env = makeEnv({ gmStore: paired() });
  const { p, r } = await openPanelAt(env, { left: 50, right: 150, top: 600, bottom: 620 });
  p.rect = { left: 50, right: 150, top: -300, bottom: -280, width: 100, height: 20 };
  growPanel(env, 300);
  reply(r, 200, WORD);
  await settle(env);
  assert.deepEqual(panelPos(env), ['50px', '492px'], '原位 626，夾回 800-300-8');
  const env2 = makeEnv({ gmStore: paired() });
  const o2 = await openPanelAt(env2, { left: 50, right: 150, top: 600, bottom: 620 });
  collapse(env2);
  growPanel(env2, 300);
  reply(o2.r, 200, WORD);
  await settle(env2);
  assert.deepEqual(panelPos(env2), ['50px', '492px']);
  const env3 = makeEnv({ gmStore: paired() });
  const o3 = await openPanelAt(env3, { left: 50, right: 150, top: 100, bottom: 120 });
  collapse(env3);
  reply(o3.r, 200, WORD);
  await settle(env3);
  assert.deepEqual(panelPos(env3), ['50px', '126px']);
  const env4 = makeEnv({ gmStore: paired() });
  const o4 = await openPanelAt(env4, { left: 50, right: 150, top: 600, bottom: 620 });
  const p2 = byId(env4, 'p2');
  p2.rect = { left: 300, right: 400, top: 100, bottom: 120, width: 100, height: 20 };
  env4.sel = rangeSel(env4, p2);
  growPanel(env4, 300);
  reply(o4.r, 200, WORD);
  await settle(env4);
  assert.deepEqual(panelPos(env4), ['50px', '492px']);
});

function detailsPage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  dom.body.appendChild(h('main', { id: 'm' },
    h('details', { id: 'det', open: '' }, h('summary', { id: 'sum' }, 'Summary bank words'),
      h('div', { id: 'wrap' }, h('p', { id: 'dp' }, 'The bank of the river was steep and muddy.'))),
  ));
}

test('觸發後、送出前容器變成看不到（<details> 收合、祖先 hidden／aria-hidden／inert／display:none／visibility／content-visibility）→ 這次作廢：不送任何文字、收掉浮層', async () => {
  const cases = [
    ['details 收合', (env) => byId(env, 'det').removeAttribute('open')],
    ['祖先 hidden', (env) => byId(env, 'wrap').setAttribute('hidden', '')],
    ['祖先 aria-hidden', (env) => byId(env, 'm').setAttribute('aria-hidden', 'true')],
    ['祖先 inert', (env) => byId(env, 'm').setAttribute('inert', '')],
    ['祖先 display:none', (env) => { byId(env, 'wrap').css.display = 'none'; }],
    ['祖先 visibility:hidden', (env) => { byId(env, 'm').css.visibility = 'hidden'; }],
    ['祖先 visibility:collapse', (env) => { byId(env, 'm').css.visibility = 'collapse'; }],
    ['祖先 content-visibility:hidden', (env) => { byId(env, 'wrap').css.contentVisibility = 'hidden'; }],
    ['容器自己 checkVisibility()=false', (env) => { byId(env, 'dp').vis = false; }],
  ];
  for (const [name, hide] of cases) {
    const env = makeEnv({ gmStore: paired(), page: detailsPage });
    mouseSelect(env, byId(env, 'dp'), { text: 'bank' });
    clickIcon(env);
    hide(env);
    reply(lastLive(env, '/api/settings'), 200, SETTINGS());
    await settle(env);
    assert.equal(selReqs(env).length, 0, `${name}：不送任何文字`);
    assert.ok(!panelShown(env) && !iconShown(env), `${name}：收掉`);
    assert.equal(env.by('sel-close').pop().why, 'hidden', name);
  }
  const env = makeEnv({ gmStore: paired(), page: detailsPage });
  mouseSelect(env, byId(env, 'sum'), { text: 'bank' });
  clickIcon(env);
  byId(env, 'det').removeAttribute('open');
  reply(lastLive(env, '/api/settings'), 200, SETTINGS());
  await settle(env);
  assert.equal(selReqs(env).length, 1, 'summary 看得到：照送');
  assert.equal(selReqs(env)[0].body.context, 'Summary bank words');
  const ok = makeEnv({ gmStore: paired(), page: detailsPage });
  mouseSelect(ok, byId(ok, 'dp'), { text: 'bank' });
  clickIcon(ok);
  reply(lastLive(ok, '/api/settings'), 200, SETTINGS());
  await settle(ok);
  assert.equal(selReqs(ok)[0].body.context, 'The bank of the river was steep and muddy.');
});

test('請求進行中選取換到另一處的同一個詞（起點不同）：結果不貼到新選取旁，留在原位只夾回', async () => {
  const env = makeEnv({ gmStore: paired(), page: longPage });
  const p = byId(env, 'long');
  p.rect = { left: 50, right: 150, top: 600, bottom: 620, width: 100, height: 20 };
  mouseSelect(env, p, { text: 'bank', startOffset: p.textContent.indexOf('bank') });
  clickIcon(env);
  reply(lastLive(env, '/api/settings'), 200, SETTINGS());
  await settle(env);
  const r = lastLive(env, SEL_PATH);
  assert.equal(panel(env).style.props.top, '626px');
  const it = byId(env, 'it');
  it.rect = { left: 300, right: 340, top: 100, bottom: 120, width: 40, height: 20 };
  env.sel = rangeSel(env, it, { text: 'bank', startOffset: 0 });
  fireDoc(env, 'selectionchange');
  growPanel(env, 300);
  reply(r, 200, WORD);
  await settle(env);
  assert.deepEqual(panelPos(env), ['50px', '492px'], '另一處的同一個詞：不是原本的選取 → 原位夾回');
  const env2 = makeEnv({ gmStore: paired(), page: longPage });
  const p2 = byId(env2, 'long');
  p2.rect = { left: 50, right: 150, top: 600, bottom: 620, width: 100, height: 20 };
  mouseSelect(env2, p2, { text: 'bank', startOffset: p2.textContent.indexOf('bank') });
  clickIcon(env2);
  reply(lastLive(env2, '/api/settings'), 200, SETTINGS());
  await settle(env2);
  const r2 = lastLive(env2, SEL_PATH);
  p2.rect = { left: 300, right: 400, top: 100, bottom: 120, width: 100, height: 20 };
  env2.sel = rangeSel(env2, p2, { text: 'bank', startOffset: p2.textContent.lastIndexOf('bank') });
  growPanel(env2, 300);
  reply(r2, 200, WORD);
  await settle(env2);
  assert.deepEqual(panelPos(env2), ['50px', '492px'], '同一段的另一次出現：原位夾回');
  const env3 = makeEnv({ gmStore: paired(), page: longPage });
  const p3 = byId(env3, 'long');
  p3.rect = { left: 50, right: 150, top: 600, bottom: 620, width: 100, height: 20 };
  const off = p3.textContent.indexOf('bank');
  mouseSelect(env3, p3, { text: 'bank', startOffset: off });
  clickIcon(env3);
  reply(lastLive(env3, '/api/settings'), 200, SETTINGS());
  await settle(env3);
  const r3 = lastLive(env3, SEL_PATH);
  p3.rect = { left: 300, right: 400, top: 100, bottom: 120, width: 100, height: 20 };
  env3.sel = rangeSel(env3, p3, { text: 'bank', startOffset: off });
  growPanel(env3, 300);
  reply(r3, 200, WORD);
  await settle(env3);
  assert.deepEqual(panelPos(env3), ['300px', '126px'], '同一處：跟著選取的新位置');
});

test('（回歸守衛）浮層開著時選取換到別處：這次請求的文字與上下文不被改寫（讀設定期間換、送出後換都試）', async () => {
  const env = makeEnv({ gmStore: paired(), page: longPage });
  const p = byId(env, 'long');
  mouseSelect(env, p, { text: 'bank', startOffset: p.textContent.indexOf('bank') });
  clickIcon(env);
  env.sel = rangeSel(env, p, { text: 'bank', startOffset: p.textContent.lastIndexOf('bank') });
  fireDoc(env, 'selectionchange');
  fireDoc(env, 'scroll');
  fireWin(env, 'keyup', { key: 'Shift', shiftKey: true });
  reply(lastLive(env, '/api/settings'), 200, SETTINGS());
  await settle(env);
  const r = lastLive(env, SEL_PATH);
  assert.equal(r.body.text, 'bank');
  assert.ok(r.body.context.includes('river bank') && !r.body.context.includes('money at the bank'), '上下文是觸發時那一處');
  env.sel = rangeSel(env, byId(env, 'multi'), { text: 'filler' });
  fireDoc(env, 'selectionchange');
  dispatch(env, byId(env, 'multi'), 'mouseup');
  reply(r, 200, { kind: 'text', translation: '河岸' });
  await settle(env);
  assert.equal(find(panelBody(env), 'tr').textContent, '河岸');
  assert.equal(selReqs(env).length, 1);
  assert.equal(settingsReqs(env).length, 1);
});

function visPage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  dom.body.appendChild(h('main', { id: 'vm', css: { visibility: 'hidden' } },
    h('p', { id: 'vp', css: { visibility: 'visible' } }, 'The bank of the river was steep and muddy.'),
    h('p', { id: 'vp2' }, 'Inherited hidden bank words.'),
  ));
  dom.body.appendChild(h('div', { id: 'vctx' },
    'The bank was steep. ',
    h('span', { css: { visibility: 'hidden' } }, 'Hidden outer. ', h('span', { css: { visibility: 'visible' } }, 'Shown inner. '), h('b', {}, 'Hidden nested. '), 'Hidden tail. '),
    ' End.'));
  dom.body.appendChild(h('div', { id: 'cctx' },
    'The bank was steep. ',
    h('span', { css: { visibility: 'collapse' } }, 'Collapse outer secret. ', h('i', { css: { visibility: 'visible' } }, 'Collapse inner secret. ')),
    ' End.'));
  dom.body.appendChild(h('div', { id: 'cm', css: { visibility: 'collapse' } },
    h('p', { id: 'cp', css: { visibility: 'visible' } }, 'Collapse bank words here.')));
  dom.body.appendChild(h('p', { id: 'brp' }, 'micro', h('span', { css: { visibility: 'hidden' } }, h('br', {})), 'scope bank words.'));
  dom.body.appendChild(h('p', { id: 'brlong' },
    LONG_HEAD, h('span', { css: { visibility: 'hidden' } }, h('br', {}), h('br', {}), h('br', {})), LONG_FILL,
    'I deposited money at the ', h('i', { id: 'brit' }, 'bank'), ' today. ', LONG_MORE));
}

test('visibility:collapse 比照 display:none：外層 collapse、裡層設回 visible 的字不收；選取在這種元素裡時觸發作廢', async () => {
  const env = makeEnv({ gmStore: paired(), page: visPage });
  const r = await sendBank(env, { el: 'cctx' });
  assert.equal(r.body.context, 'The bank was steep. End.');
  const env2 = makeEnv({ gmStore: paired(), page: visPage });
  mouseSelect(env2, byId(env2, 'cp'), { text: 'bank' });
  clickIcon(env2);
  reply(lastLive(env2, '/api/settings'), 200, SETTINGS());
  await settle(env2);
  assert.equal(selReqs(env2).length, 0, '祖先 collapse：不送任何文字');
  assert.equal(env2.by('sel-close').pop().why, 'hidden');
});

test('看不到的 <br>（在 visibility:hidden 的元素裡）不補空白、不算進位移', async () => {
  const env = makeEnv({ gmStore: paired(), page: visPage });
  const r = await sendBank(env, { el: 'brp' });
  assert.equal(r.body.context, 'microscope bank words.');
  const env2 = makeEnv({ gmStore: paired(), page: visPage });
  const r2 = await sendBank(env2, { el: 'brlong', start: byId(env2, 'brit').childNodes[0], startOffset: 0 });
  const ctx = r2.body.context;
  assert.ok(ctx && ctx.includes('money at the bank') && !ctx.includes('river bank'), `位移偏了：${String(ctx).slice(0, 50)}…`);
});

test('visibility 會繼承、可被後代覆寫：外層 hidden、選取所在段落設回 visible → 照送；上下文收設回 visible 的後代、不收沒覆寫的', async () => {
  const env = makeEnv({ gmStore: paired(), page: visPage });
  mouseSelect(env, byId(env, 'vp'), { text: 'bank' });
  clickIcon(env);
  reply(lastLive(env, '/api/settings'), 200, SETTINGS());
  await settle(env);
  assert.equal(selReqs(env).length, 1, '看得到的字：照送');
  assert.equal(selReqs(env)[0].body.context, 'The bank of the river was steep and muddy.');
  const env2 = makeEnv({ gmStore: paired(), page: visPage });
  const r2 = await sendBank(env2, { el: 'vctx' });
  assert.equal(r2.body.context, 'The bank was steep. Shown inner. End.');
  const env3 = makeEnv({ gmStore: paired(), page: visPage });
  mouseSelect(env3, byId(env3, 'vp2'), { text: 'bank' });
  clickIcon(env3);
  reply(lastLive(env3, '/api/settings'), 200, SETTINGS());
  await settle(env3);
  assert.equal(selReqs(env3).length, 0);
  assert.equal(env3.by('sel-close').pop().why, 'hidden');
});

test('同一段文字換了位置（尋找下一個）：捲動／放開按鍵重新評估／selectionchange 都把存的起點更新成目前的選取，送出的是新位置的上下文', async () => {
  const paths = [
    ['捲動', (env) => fireDoc(env, 'scroll')],
    ['放開按鍵重新評估', (env) => fireWin(env, 'keyup', { key: 'Shift', shiftKey: true })],
    ['放開滑鼠重新評估', (env) => dispatch(env, byId(env, 'long'), 'mouseup')],
    ['selectionchange', (env) => fireDoc(env, 'selectionchange')],
  ];
  for (const [name, act] of paths) {
    const env = makeEnv({ gmStore: paired(), page: longPage });
    const p = byId(env, 'long');
    mouseSelect(env, p, { text: 'bank', startOffset: p.textContent.indexOf('bank') });
    assert.ok(iconShown(env));
    env.sel = rangeSel(env, p, { text: 'bank', startOffset: p.textContent.lastIndexOf('bank') });
    act(env);
    assert.ok(iconShown(env), name);
    clickIcon(env);
    reply(lastLive(env, '/api/settings'), 200, SETTINGS());
    await settle(env);
    const ctx = lastLive(env, SEL_PATH).body.context;
    assert.ok(ctx && ctx.includes('money at the bank') && !ctx.includes('river bank'), `${name}：送的是舊位置的上下文：${String(ctx).slice(0, 50)}…`);
  }
});

test('isTrusted=false：網頁發的假 mouseup／keyup 不出圖示、假 click 不送、假 pointerenter 不啟動 hover', async () => {
  const env = makeEnv({ gmStore: paired() });
  mouseSelect(env, byId(env, 'p1'), { text: 'bank', trusted: false });
  assert.equal(host(env), null);
  env.sel = rangeSel(env, byId(env, 'p1'), { text: 'bank' });
  fireWin(env, 'keyup', { key: 'Shift', shiftKey: true, isTrusted: false });
  assert.equal(host(env), null);
  dispatch(env, byId(env, 'p1'), 'mouseup');
  assert.ok(iconShown(env));
  clickIcon(env, false);
  await settle(env);
  assert.equal(env.requests.length, 0, '假 click 不送');
  assert.ok(iconShown(env));
  const env2 = makeEnv({ gmStore: paired({ settingsCache: cacheOf({ selection: { trigger: 'hover' } }) }) });
  mouseSelect(env2, byId(env2, 'p1'), { text: 'bank' });
  dispatch(env2, icon(env2), 'pointerenter', { isTrusted: false });
  assert.equal(env2.clock.timers.size, 0);
});

test('鍵盤選取（Shift／Ctrl+A 放開）也出圖示；其他鍵不理', () => {
  const env = makeEnv({ gmStore: paired() });
  env.sel = rangeSel(env, byId(env, 'p1'), { text: 'bank' });
  fireWin(env, 'keyup', { key: 'x' });
  assert.equal(host(env), null);
  fireWin(env, 'keyup', { key: 'ArrowRight', shiftKey: true });
  assert.ok(iconShown(env));
  collapse(env);
  env.sel = rangeSel(env, byId(env, 'p2'));
  fireWin(env, 'keyup', { key: 'a', ctrlKey: true });
  assert.ok(iconShown(env));
});

test('鍵盤：圖示可 Tab 聚焦、有三語的可讀名稱；Enter／空白鍵觸發（同點擊、要 isTrusted、按住重複不算）；聚焦在圖示上時選取消失不收；複製鈕是原生按鈕且有焦點框', async () => {
  for (const [lang, name] of [['en', 'Translate selection'], ['zh-TW', '翻譯選取的文字'], ['ja', '選択したテキストを翻訳']]) {
    const e = makeEnv({ gmStore: paired({ uiLang: lang }) });
    mouseSelect(e, byId(e, 'p1'), { text: 'bank' });
    assert.equal(icon(e).getAttribute('aria-label'), name, lang);
  }
  const env = makeEnv({ gmStore: paired() });
  env.sel = rangeSel(env, byId(env, 'p1'), { text: 'bank' });
  fireWin(env, 'keyup', { key: 'ArrowRight', shiftKey: true });
  assert.ok(iconShown(env));
  assert.equal(icon(env).getAttribute('tabindex'), '0', '可 Tab 聚焦');
  assert.equal(icon(env).getAttribute('role'), 'button');
  env.dom.document.activeElement = host(env);
  dispatch(env, icon(env), 'focus');
  collapse(env);
  assert.ok(iconShown(env), '聚焦在圖示上：選取消失不收');
  dispatch(env, icon(env), 'keydown', { key: 'Enter', isTrusted: false });
  dispatch(env, icon(env), 'keydown', { key: 'a' });
  dispatch(env, icon(env), 'keydown', { key: 'Enter', repeat: true });
  assert.equal(env.requests.length, 0);
  const kd = dispatch(env, icon(env), 'keydown', { key: 'Enter' });
  assert.equal(kd.defaultPrevented, true);
  assert.ok(panelShown(env));
  assert.equal(settingsReqs(env).length, 1);
  assert.deepEqual(env.by('sel-trigger').map((d) => d.source), ['click']);
  assert.ok((panel(env).focusCalls || []).length === 1, '圖示收掉後焦點移到浮層（複製鈕下一個 Tab 就到）');
  reply(settingsReqs(env)[0], 200, SETTINGS());
  await settle(env);
  assert.equal(selReqs(env).length, 1);
  assert.equal(selReqs(env)[0].body.text, 'bank');
  assert.equal(copyBtn(env).tagName, 'BUTTON');
  assert.equal(copyBtn(env).getAttribute('tabindex'), null);
  const css = host(env)._shadow.children.find((c) => c.tagName === 'STYLE').textContent;
  assert.match(css, /\.copy:focus-visible\{[^}]*outline:/, '複製鈕 all:unset 後要補回焦點框');
  assert.match(css, /\.icon:focus-visible\{[^}]*outline:/);
  fireWin(env, 'keydown', { key: 'Escape' });
  assert.ok(!panelShown(env));
  const focused = [...env.dom.html.descendants(), ...host(env)._shadow.descendants()].filter((e) => (e.focusCalls || []).length);
  assert.deepEqual(focused, [panel(env)]);
  const env2 = makeEnv({ gmStore: paired() });
  mouseSelect(env2, byId(env2, 'p1'), { text: 'bank' });
  const sp = dispatch(env2, icon(env2), 'keydown', { key: ' ' });
  assert.equal(sp.defaultPrevented, true, '空白鍵不捲頁');
  assert.equal(settingsReqs(env2).length, 1);
  const env3 = makeEnv({ gmStore: paired() });
  mouseSelect(env3, byId(env3, 'p1'), { text: 'bank' });
  clickIcon(env3);
  assert.equal((panel(env3).focusCalls || []).length, 0, '滑鼠點擊不搬焦點');
  const env4 = makeEnv({ gmStore: paired() });
  mouseSelect(env4, byId(env4, 'p1'), { text: 'bank' });
  env4.dom.document.activeElement = host(env4);
  collapse(env4);
  assert.ok(iconShown(env4));
  env4.dom.document.activeElement = env4.dom.body;
  dispatch(env4, icon(env4), 'blur');
  assert.ok(!iconShown(env4), '焦點離開、選取也沒了 → 收掉');
  assert.equal(env4.by('sel-close').pop().why, 'collapsed');
});

test('hover：游標停在圖示上 300ms 才送；移出取消；新設定改成 click 時不送、改出圖示', async () => {
  const env = makeEnv({ gmStore: paired({ settingsCache: cacheOf({ selection: { trigger: 'hover' } }) }) });
  mouseSelect(env, byId(env, 'p1'), { text: 'bank' });
  assert.ok(iconShown(env));
  dispatch(env, icon(env), 'pointerenter');
  assert.equal(env.clock.timers.size, 1);
  assert.equal([...env.clock.timers.values()][0].ms, 300);
  dispatch(env, icon(env), 'pointerleave');
  assert.equal(env.clock.timers.size, 0, '移出取消');
  env.clock.runTimers();
  assert.equal(env.requests.length, 0);
  dispatch(env, icon(env), 'pointerenter');
  env.clock.runTimers();
  assert.equal(settingsReqs(env).length, 1);
  reply(settingsReqs(env)[0], 200, SETTINGS({ selection: { trigger: 'hover' } }));
  await settle(env);
  assert.equal(selReqs(env).length, 1);
  assert.deepEqual(env.by('sel-send').map((d) => d.source), ['hover']);

  const env2 = makeEnv({ gmStore: paired({ settingsCache: cacheOf({ selection: { trigger: 'hover' } }) }) });
  mouseSelect(env2, byId(env2, 'p1'), { text: 'bank' });
  dispatch(env2, icon(env2), 'pointerenter');
  env2.clock.runTimers();
  reply(settingsReqs(env2)[0], 200, SETTINGS());
  await settle(env2);
  assert.equal(selReqs(env2).length, 0);
  assert.ok(iconShown(env2) && !panelShown(env2));
  clickIcon(env2);
  reply(lastLive(env2, '/api/settings'), 200, SETTINGS());
  await settle(env2);
  assert.equal(selReqs(env2).length, 1, '點圖示一律准');
});

test('direct：一選取就讀設定並送（不出圖示）；同一個選取不重送；新設定改成 click 時不送、改出圖示', async () => {
  const env = makeEnv({ gmStore: paired({ settingsCache: cacheOf({ selection: { trigger: 'direct' } }) }) });
  mouseSelect(env, byId(env, 'p1'), { text: 'bank' });
  assert.ok(panelShown(env) && !iconShown(env));
  assert.equal(settingsReqs(env).length, 1);
  reply(settingsReqs(env)[0], 200, SETTINGS({ selection: { trigger: 'direct' } }));
  await settle(env);
  assert.equal(selReqs(env).length, 1);
  reply(selReqs(env)[0], 200, WORD);
  await settle(env);
  fireWin(env, 'keydown', { key: 'Escape' });
  dispatch(env, byId(env, 'p1'), 'mouseup');
  fireWin(env, 'keyup', { key: 'Shift', shiftKey: true });
  assert.equal(settingsReqs(env).length, 1);
  collapse(env);
  mouseSelect(env, byId(env, 'p1'), { text: 'bank' });
  assert.equal(settingsReqs(env).length, 2);

  const env2 = makeEnv({ gmStore: paired({ settingsCache: cacheOf({ selection: { trigger: 'direct' } }) }) });
  mouseSelect(env2, byId(env2, 'p1'), { text: 'bank' });
  reply(settingsReqs(env2)[0], 200, SETTINGS());
  await settle(env2);
  assert.equal(selReqs(env2).length, 0, '設定已改成 click：不送');
  assert.ok(iconShown(env2) && !panelShown(env2));
});

test('不觸發區：輸入框、textarea、可編輯區、[data-imt-tr]、腳本自己的節點、Prime 播放器、焦點在輸入框、全螢幕；文字太長／沒字母／同語言', async () => {
  const env = makeEnv({ gmStore: paired() });
  const d = env.dom.document;
  const ta = byId(env, 'ta');
  const cases = [
    ['textarea', () => mouseSelect(env, ta), 'editable'],
    ['contenteditable', () => mouseSelect(env, byId(env, 'edp')), 'editable'],
    ['譯文節點', () => mouseSelect(env, byId(env, 'tr')), 'own'],
    ['終點在譯文節點', () => mouseSelect(env, byId(env, 'p1'), { text: 'muddy. Translated', end: byId(env, 'tr').childNodes[0], common: d.querySelector('main') }), 'own'],
    ['起點在可編輯區', () => mouseSelect(env, byId(env, 'p1'), { text: 'Editable words', start: byId(env, 'edp').childNodes[0], common: d.querySelector('main') }), 'editable'],
    ['Prime 播放器', () => mouseSelect(env, byId(env, 'pv')), 'own'],
    ['懸浮球', () => mouseSelect(env, byId(env, 'p1'), { text: 'x y', common: byId(env, 'yakuru-ball') }), 'own'],
    ['太長', () => mouseSelect(env, byId(env, 'p1'), { text: 'a'.repeat(2001) }), 'too-long'],
    ['沒字母', () => mouseSelect(env, byId(env, 'num')), 'no-letters'],
    ['同語言（中文）', () => mouseSelect(env, byId(env, 'zh')), 'target-lang'],
  ];
  for (const [name, act, reason] of cases) {
    act();
    assert.ok(!iconShown(env), name);
    assert.equal(env.by('sel-skip').pop().reason, reason, name);
  }
  d.activeElement = byId(env, 'in');
  mouseSelect(env, byId(env, 'p1'), { text: 'bank' });
  assert.ok(!iconShown(env));
  assert.equal(env.by('sel-skip').pop().reason, 'editable');
  d.activeElement = d.body;
  d.fullscreenElement = d.body;
  mouseSelect(env, byId(env, 'p1'), { text: 'bank' });
  assert.ok(!iconShown(env));
  assert.equal(env.by('sel-skip').pop().reason, 'fullscreen');
  d.fullscreenElement = null;
  mouseSelect(env, byId(env, 'p1'), { text: 'bank' });
  assert.ok(iconShown(env));
  const inner = find(panel(env), 'body');
  env.sel = rangeSel(env, inner, { text: 'inside', common: host(env) });
  dispatch(env, byId(env, 'p2'), 'mouseup');
  assert.ok(!iconShown(env));
  assert.equal(env.by('sel-skip').pop().reason, 'own');
  mouseSelect(env, byId(env, 'kana'));
  assert.ok(iconShown(env), '假名');
  mouseSelect(env, byId(env, 'ja'));
  assert.ok(iconShown(env), '標成日文的全漢字照翻');
  await settle(env);
  assert.equal(env.requests.length, 0, '這些都沒有送出任何東西');
  assert.equal(env.reads.token || 0, 0);

  const same = makeEnv({ gmStore: paired({ settingsCache: cacheOf({ selection: { translateSameLang: true } }) }) });
  mouseSelect(same, byId(same, 'zh'));
  assert.ok(iconShown(same));
  const ja = makeEnv({ gmStore: paired({ settingsCache: cacheOf({ general: { targetLang: 'ja' } }) }) });
  mouseSelect(ja, byId(ja, 'kana'));
  assert.ok(!iconShown(ja));
  mouseSelect(ja, byId(ja, 'zh'));
  assert.ok(iconShown(ja), '全漢字：目標日文時照翻');
});

test('停用：快照說停用網站／不使用的網站／關閉 → 不出圖示；這一頁第一次選取重讀一次設定（只讀設定、不送文字），最多一次', async () => {
  for (const [patch, reason] of [
    [{ general: { disabledSites: ['example.com'] } }, 'site-disabled'],
    [{ selection: { blockedSites: ['https://www.example.com/x'] } }, 'site-blocked'],
    [{ selection: { enabled: false } }, 'off'],
  ]) {
    const env = makeEnv({ href: 'https://www.example.com/a', gmStore: paired({ settingsCache: cacheOf(patch) }) });
    assert.equal(env.by('sel-init')[0].reason, reason);
    mouseSelect(env, byId(env, 'p1'), { text: 'bank' });
    assert.ok(!iconShown(env), reason);
    assert.equal(env.by('sel-skip').pop().reason, reason);
    assert.equal(settingsReqs(env).length, 1, `${reason}：重讀一次設定`);
    assert.equal(settingsReqs(env)[0].opts.data, undefined, '只讀設定，不帶任何頁面文字');
    mouseSelect(env, byId(env, 'p2'));
    assert.equal(settingsReqs(env).length, 1, '每次載入最多一次');
    reply(settingsReqs(env)[0], 200, SETTINGS(patch));
    await settle(env);
    assert.ok(!iconShown(env));
    assert.equal(selReqs(env).length, 0);
  }
  const env = makeEnv({ gmStore: paired({ settingsCache: cacheOf({ selection: { enabled: false } }) }) });
  mouseSelect(env, byId(env, 'p1'), { text: 'bank' });
  reply(settingsReqs(env)[0], 200, SETTINGS());
  await settle(env);
  assert.ok(iconShown(env));
  assert.equal(selReqs(env).length, 0);
  assert.equal(JSON.parse(env.gmStore.settingsCache).selection.enabled, true);
  const lone = makeEnv({ gmStore: { settingsCache: cacheOf({ selection: { enabled: false } }) } });
  mouseSelect(lone, byId(lone, 'p1'), { text: 'bank' });
  assert.equal(lone.requests.length, 0);
  assert.equal(lone.reads.token || 0, 0);
});

test('點圖示時用新設定完整重判：網站被停用、反白被關、目標語言改了 → 不送文字、收掉', async () => {
  const cases = [
    [SETTINGS({ selection: { blockedSites: ['example.com'] } }), 'site-blocked'],
    [SETTINGS({ general: { disabledSites: ['example.com'] } }), 'site-disabled'],
    [SETTINGS({ selection: { enabled: false } }), 'off'],
  ];
  for (const [settings, reason] of cases) {
    const env = makeEnv({ gmStore: paired() });
    mouseSelect(env, byId(env, 'p1'), { text: 'bank' });
    clickIcon(env);
    reply(settingsReqs(env)[0], 200, settings);
    await settle(env);
    assert.equal(selReqs(env).length, 0, reason);
    assert.ok(!panelShown(env) && !iconShown(env), reason);
    assert.deepEqual(env.by('sel-settings').pop(), { ok: true, status: 200, pass: false, reason });
    assert.equal(env.by('sel-close').pop().why, 'setting');
  }
  const env = makeEnv({ gmStore: paired() });
  mouseSelect(env, byId(env, 'kana'));
  clickIcon(env);
  reply(settingsReqs(env)[0], 200, SETTINGS({ general: { targetLang: 'ja' } }));
  await settle(env);
  assert.equal(selReqs(env).length, 0);
  assert.equal(env.by('sel-settings').pop().reason, 'target-lang');
  const old = makeEnv({ gmStore: paired() });
  const s = SETTINGS();
  delete s.settings.selection;
  delete s.settings.timeouts;
  const r = await sendBank(old, { settings: s });
  assert.ok(r, '照送');
  assert.equal(r.opts.timeout, 45000);
  reply(r, 404, { error: { code: 'NOT_FOUND', message: 'x' } });
  reply(lastLive(old, LEGACY_PATH), 404, { error: { code: 'NOT_FOUND', message: 'x' } });
  await settle(old);
  assert.equal(find(panelBody(old), 'err').textContent, us.t('serverOutdated', 'en'));
});

test('錯誤狀態：每一種都顯示白話訊息並結束載入狀態（讀設定與送出兩段都試）', async () => {
  const en = (k) => us.t(k, 'en');
  const errText = (env) => {
    const b = panelBody(env);
    assert.equal(find(b, 'loading'), null, '不卡在載入中');
    return find(b, 'err').textContent;
  };
  const lone = makeEnv({ gmStore: {} });
  mouseSelect(lone, byId(lone, 'p1'), { text: 'bank' });
  clickIcon(lone);
  assert.equal(lone.requests.length, 0);
  assert.equal(errText(lone), en('notPaired'));
  for (const [act, key] of [
    [(r) => reply(r, 401, { error: { code: 'UNAUTHORIZED', message: 'x' } }), 'badToken'],
    [(r) => r.opts.onerror({}), 'serverDown'],
    [(r) => r.opts.ontimeout({}), 'serverDown'],
  ]) {
    const env = makeEnv({ gmStore: paired() });
    mouseSelect(env, byId(env, 'p1'), { text: 'bank' });
    clickIcon(env);
    act(settingsReqs(env)[0]);
    await settle(env);
    assert.equal(errText(env), en(key), key);
    assert.equal(selReqs(env).length, 0);
  }
  const cases = [
    [(r) => reply(r, 401, { error: { code: 'UNAUTHORIZED', message: 'm' } }), 'badToken'],
    [(r) => r.opts.onerror({}), 'serverDown'],
    [(r, env) => { reply(r, 404, { error: { code: 'NOT_FOUND', message: 'm' } }); reply(lastLive(env, LEGACY_PATH), 404, { error: { code: 'NOT_FOUND', message: 'm' } }); }, 'serverOutdated'],
    [(r) => reply(r, 504, { error: { code: 'TIMEOUT', message: 'm' } }), 'selTimeout'],
    [(r) => r.opts.ontimeout({}), 'selTimeout'],
    [(r) => reply(r, 502, { error: { code: 'INVALID_MODEL_JSON', message: 'm' } }), 'selFailed'],
    [(r) => reply(r, 503, { error: { code: 'QUEUE_FULL', message: 'm' } }), 'selBusy'],
    [(r) => reply(r, 503, { error: { code: 'ISOLATION_CHECK_FAILED', message: 'm' } }), 'isolationFailed'],
    [(r) => reply(r, 200, { kind: 'word', translation: 'x' }), 'selFailed'],
  ];
  for (const [act, key] of cases) {
    const env = makeEnv({ gmStore: paired() });
    const r = await sendBank(env);
    act(r, env);
    await settle(env);
    assert.equal(errText(env), en(key), key);
    assert.ok(find(panel(env), 'actions').classList.contains('off'), `${key}：沒有複製按鈕`);
    const d = env.by('sel-result').pop();
    assert.equal(d.ok, false);
    assert.equal(d.issue, key);
    noLeak(env, 'bank', 'river');
  }
  const ja = makeEnv({ gmStore: paired() });
  const rj = await sendBank(ja, { settings: SETTINGS({ general: { uiLang: 'ja' } }) });
  reply(rj, 503, { error: { code: 'QUEUE_FULL', message: 'm' } });
  await settle(ja);
  assert.equal(find(panelBody(ja), 'err').textContent, us.t('selBusy', 'ja'));
});

test('競態：快速連續選取只顯示最後一次的結果（舊請求被 abort，晚到的回應丟棄）；讀設定期間關掉也不送', async () => {
  const env = makeEnv({ gmStore: paired({ settingsCache: cacheOf({ selection: { trigger: 'direct' } }) }) });
  const D = SETTINGS({ selection: { trigger: 'direct' } });
  mouseSelect(env, byId(env, 'p1'), { text: 'bank' });
  reply(settingsReqs(env)[0], 200, D);
  await settle(env);
  const a = selReqs(env)[0];
  mouseSelect(env, byId(env, 'p2'), { text: 'paragraph' });
  assert.equal(a.aborted, true);
  reply(lastLive(env, '/api/settings'), 200, D);
  await settle(env);
  const b = lastLive(env, SEL_PATH);
  assert.equal(b.body.text, 'paragraph');
  a.opts.onload({ status: 200, responseText: JSON.stringify({ kind: 'text', translation: 'A 的譯文' }), responseHeaders: '' });
  await settle(env);
  assert.ok(find(panelBody(env), 'loading'), '仍在等 B');
  reply(b, 200, { kind: 'text', translation: 'B 的譯文' });
  await settle(env);
  assert.equal(find(panelBody(env), 'tr').textContent, 'B 的譯文');
  assert.equal(env.by('sel-result').length, 1);

  const env2 = makeEnv({ gmStore: paired() });
  mouseSelect(env2, byId(env2, 'p1'), { text: 'bank' });
  clickIcon(env2);
  const s = settingsReqs(env2)[0];
  fireWin(env2, 'keydown', { key: 'Escape' });
  assert.equal(s.aborted, true);
  s.opts.onload({ status: 200, responseText: JSON.stringify(SETTINGS()), responseHeaders: '' });
  await settle(env2);
  assert.equal(selReqs(env2).length, 0);
  assert.ok(!panelShown(env2));
});

test('換頁：網址變了之後晚到的回應被丟棄並收掉；下一次事件進來時舊浮層收掉；popstate／hashchange 收掉並中止請求', async () => {
  const env = makeEnv({ gmStore: paired() });
  const r = await sendBank(env);
  env.loc.href = 'https://example.com/other';
  reply(r, 200, WORD);
  await settle(env);
  assert.ok(!panelShown(env));
  assert.deepEqual(env.by('sel-result').map((d) => [d.ok, d.dropped]), [[false, 'nav']]);
  const env2 = makeEnv({ gmStore: paired() });
  const r2 = await sendBank(env2);
  reply(r2, 200, WORD);
  await settle(env2);
  assert.ok(panelShown(env2));
  env2.loc.href = 'https://example.com/next';
  fireWin(env2, 'keyup', { key: 'Shift', shiftKey: true });
  assert.ok(!panelShown(env2));
  assert.equal(env2.by('sel-close').pop().why, 'nav');
  for (const ev of ['popstate', 'hashchange']) {
    const e = makeEnv({ gmStore: paired() });
    const rr = await sendBank(e);
    fireWin(e, ev);
    assert.equal(rr.aborted, true, ev);
    assert.ok(!panelShown(e), ev);
    assert.equal(e.by('sel-close').pop().why, 'nav');
  }
});

test('整頁翻譯進行中：反白請求照樣送得出、結果正常顯示；整頁翻譯之後照常完成；浮層裡的字不會被整頁翻譯', async () => {
  const env = makeEnv({ gmStore: paired() });
  const ball = env.dom.document.getElementById('yakuru-ball');
  const ballEl = ball._shadow.children.find((c) => c.classList.contains('ball'));
  ballEl.fire = (type) => dispatch(env, ballEl, type);
  dispatch(env, ballEl, 'click');
  const panel = ball._shadow.children.find((c) => c.classList.contains('panel'));
  dispatch(env, [...panel.descendants()].find((c) => c.classList.contains('main')), 'click');
  reply(lastLive(env, '/api/settings'), 200, SETTINGS());
  await settle(env);
  for (let i = 0; i < 5; i++) {
    for (const t of env.requests.filter((x) => /\/translate\/webpage\/(?:submit|poll)$/.test(x.path) && !x.replied && !x.aborted)) {
      reply(t, 404, { error: { code: 'NOT_FOUND', message: 'x' } });
    }
    await settle(env);
  }
  const webLive = () => live(env, '/translate/webpage');
  assert.ok(webLive().length > 0, '整頁翻譯有請求在飛');
  const r = await sendBank(env);
  assert.ok(r, '反白請求送出了');
  reply(r, 200, { kind: 'text', translation: '反白的譯文' });
  await settle(env);
  assert.equal(find(panelBody(env), 'tr').textContent, '反白的譯文');
  for (let i = 0; i < 20 && webLive().length; i++) {
    for (const w of webLive()) reply(w, 200, { items: w.body.items.map((it) => ({ id: it.id, text: `譯:${it.text}` })) });
    await settle(env);
  }
  assert.ok(env.dom.document.querySelectorAll('[data-imt-tr]').length > 1, '譯文插回頁面');
  assert.ok(![...host(env)._shadow.descendants()].some((e) => e.getAttribute('data-imt-tr') !== null), '浮層裡沒有被插譯文');
  const sent = env.requests.filter((x) => x.path === '/translate/webpage').flatMap((x) => x.body.items.map((it) => it.text)).join('\n');
  assert.ok(!sent.includes('反白的譯文') && !sent.includes('Copy translation'), '浮層的字沒被送去整頁翻譯');
  assert.deepEqual(env.by('web-error'), []);
  assert.deepEqual(env.by('sel-error'), []);
});

test('Prime Video 播放器：開著時不出圖示；開播放器時已有的圖示／浮層收掉', async () => {
  const pageFetch = async () => new Response('{}');
  const pvPage = (open) => (h, dom) => {
    dom.body.appendChild(h('div', { id: 'dv-web-player', ...(open ? { class: 'dv-player-fullscreen' } : {}) }));
    dom.body.appendChild(h('p', { id: 'detail' }, 'A detail page synopsis sentence.'));
  };
  const opened = makeEnv({ href: 'https://www.primevideo.com/detail/x', gmStore: paired(), pageFetch, page: pvPage(true) });
  assert.deepEqual(opened.by('player-open').map((d) => d.open), [true]);
  mouseSelect(opened, byId(opened, 'detail'));
  assert.ok(!iconShown(opened));
  assert.equal(opened.by('sel-skip').pop().reason, 'player');
  const withBar = makeEnv({ href: 'https://www.primevideo.com/detail/x', gmStore: paired(), pageFetch, page: (h, dom) => {
    pvPage(true)(h, dom);
    dom.body.childNodes[0].appendChild(h('div', { class: 'atvwebplayersdk-title-text' }, 'Show'));
  } });
  assert.equal(withBar.dom.document.getElementById('yakuru-ball').style.props.display, 'block', '前提：控制列在、球在');
  mouseSelect(withBar, byId(withBar, 'detail'));
  assert.ok(!iconShown(withBar), '控制列出現時反白仍略過');
  assert.equal(withBar.by('sel-skip').pop().reason, 'player');

  const env = makeEnv({ href: 'https://www.primevideo.com/detail/x', gmStore: paired(), pageFetch, page: pvPage(false) });
  mouseSelect(env, byId(env, 'detail'));
  assert.ok(iconShown(env));
  env.dom.document.querySelectorAll('div').find((e) => e.id === 'dv-web-player').classList.add('dv-player-fullscreen');
  await settle(env);
  assert.equal(env.by('player-open').pop().open, true);
  assert.ok(!iconShown(env), '開播放器 → 圖示收掉');
  assert.equal(env.by('sel-close').pop().why, 'player');
  const env2 = makeEnv({ href: 'https://www.primevideo.com/detail/x', gmStore: paired(), pageFetch, page: pvPage(false) });
  mouseSelect(env2, byId(env2, 'detail'));
  clickIcon(env2);
  const s = lastLive(env2, '/api/settings');
  env2.dom.document.querySelectorAll('div').find((e) => e.id === 'dv-web-player').classList.add('dv-player-fullscreen');
  await settle(env2);
  assert.ok(!panelShown(env2));
  assert.equal(s.aborted, true);
});

test('宿主被網頁移除：下次顯示時補回（最多 3 次）；例外只停反白模組（不影響網頁翻譯）', async () => {
  const env = makeEnv({ gmStore: paired() });
  mouseSelect(env, byId(env, 'p1'), { text: 'bank' });
  const hEl = host(env);
  hEl.remove();
  collapse(env);
  mouseSelect(env, byId(env, 'p2'));
  assert.equal(hEl.parentNode, env.dom.html, '補回同一個宿主');
  assert.ok(iconShown(env));
  assert.deepEqual(env.by('sel-host').map((d) => d.action), ['mount', 'readd']);
  const env2 = makeEnv({ gmStore: paired() });
  const real = env2.win.getSelection;
  env2.win.getSelection = () => { throw new Error('網頁換掉的'); };
  env2.sel = rangeSel(env2, byId(env2, 'p1'), { text: 'bank' });
  dispatch(env2, byId(env2, 'p1'), 'mouseup');
  assert.ok(iconShown(env2));
  assert.deepEqual(env2.by('sel-error'), []);
  assert.equal(typeof real, 'function');
});

// 0.9.5 反白翻譯邊翻邊顯示（plans/imt-lite-selection-stream.md 第 5、7 節＋審查後修訂 D／E／F）

const SID = 'ab'.repeat(16);
const pollReqs = (env) => env.requests.filter((r) => r.path === POLL_PATH);
const cancelReqs = (env) => env.requests.filter((r) => r.path === CANCEL_PATH);
const legacyReqs = (env) => env.requests.filter((r) => r.path === LEGACY_PATH);
function pollReply(env, json, status = 200, headers = '') {
  const p = lastLive(env, POLL_PATH);
  assert.ok(p, '有一筆取件在等');
  reply(p, status, json, headers);
  return p;
}
function failPoll(env, kind) {
  const p = lastLive(env, POLL_PATH);
  assert.ok(p, '有一筆取件在等');
  p.replied = true;
  p.opts[kind]({});
}
const partial = (rev, text) => ({ done: false, rev, text });
const doneText = (translation) => ({ done: true, result: { kind: 'text', translation } });
async function streamBank(env, opts) {
  const r = await sendBank(env, opts);
  reply(r, 202, { id: SID });
  return r;
}
const partEl = (env) => find(panelBody(env), 'part');
const actionsOff = (env) => find(panel(env), 'actions').classList.contains('off');
function serial(n) {
  if (n.nodeType === 3) return JSON.stringify(n.nodeValue);
  return `<${n.tagName} ${n.className} ${JSON.stringify(n.attrs)} ${JSON.stringify(n.style.props)}>${n.childNodes.map(serial).join('')}</>`;
}

test('0.9.5 邊翻邊顯示：202 → 等待畫面 → 半截（文字節點、含標記字樣不當 HTML、保留換行、尾端等待標記、沒有複製）→ 完成後 DOM 與一次顯示相同', async () => {
  const FINAL = '<b>粗體</b>第一行。\n第二行<img src=x onerror=alert(1)>。';
  const env = makeEnv({ gmStore: paired() });
  const r = await streamBank(env, { text: 'The bank of the river' });
  assert.deepEqual(r.body, { text: 'The bank of the river', context: 'The bank of the river was steep and muddy.', targetLang: 'zh-TW' });
  assert.ok(find(panelBody(env), 'loading'), '拿到編號後仍是等待畫面');
  const p1 = lastLive(env, POLL_PATH);
  assert.equal(p1.opts.method, 'POST');
  assert.equal(new URL(p1.opts.url).pathname, POLL_PATH);
  assert.equal(p1.opts.timeout, 5000, '每一筆取件自己的逾時 5 秒');
  assert.equal(p1.opts.headers['X-Token'], SECRET);
  assert.deepEqual(p1.body, { id: SID });
  pollReply(env, partial(0, null));
  assert.equal(live(env, POLL_PATH).length, 0, '內容沒變：不馬上送下一筆');
  await settle(env, 1);
  assert.equal(live(env, POLL_PATH).length, 1, '等一下才送下一筆');
  assert.ok(find(panelBody(env), 'loading'));
  pollReply(env, partial(0, '<b>粗體</b>第一行。\n第'));
  const part = partEl(env);
  assert.ok(part, '半截顯示中');
  assert.equal(part.className, 'tr text part');
  assert.equal(part.getAttribute('lang'), 'zh-Hant-TW');
  assert.match(part.style.props['font-family'], /JhengHei/);
  assert.equal(part.childNodes[0].nodeType, 3, '半截是文字節點');
  assert.equal(part.childNodes[0].nodeValue, '<b>粗體</b>第一行。\n第');
  assert.deepEqual(part.children.map((c) => c.className), ['spin'], '只有尾端的等待標記一個元素');
  assert.ok(!find(panelBody(env), 'loading'));
  assert.ok(actionsOff(env), '完成前沒有複製');
  assert.ok(![...host(env)._shadow.descendants()].some((e) => ['B', 'IMG'].includes(e.tagName)), '標記字樣沒有變成元素');
  assert.equal(live(env, POLL_PATH).length, 1, '內容變了：馬上送下一筆');
  const node = part.childNodes[0];
  pollReply(env, partial(0, FINAL.slice(0, 20)));
  assert.equal(partEl(env).childNodes[0], node, '沿用同一個文字節點');
  assert.equal(node.nodeValue, FINAL.slice(0, 20));
  pollReply(env, doneText(FINAL), 200, 'X-Cache: MISS\r\n');
  await settle(env);
  assert.equal(partEl(env), null);
  assert.equal(find(panelBody(env), 'tr').textContent, FINAL);
  assert.ok(!actionsOff(env), '完成後有複製');
  assert.equal(live(env, POLL_PATH).length, 0, '完成後不再取件');
  assert.equal(cancelReqs(env).length, 0, '正常完成不送取消');
  assert.equal(env.clock.timers.size, 0, '計時器都收掉');
  const one = makeEnv({ gmStore: paired() });
  const r1 = await sendBank(one, { text: 'The bank of the river' });
  reply(r1, 200, { done: true, result: { kind: 'text', translation: FINAL } }, 'X-Cache: MISS\r\n');
  await settle(one);
  assert.equal(serial(panel(env)), serial(panel(one)), '最後的浮層 DOM 與一次顯示相同');
  assert.equal(pollReqs(one).length, 0, '交件直接完成：沒有取件');
  const res = env.by('sel-result');
  assert.deepEqual(res.map((d) => [d.ok, d.status, d.kind, d.cached]), [[true, 200, 'text', false]]);
  assert.deepEqual(Object.keys(res[0]).sort(), Object.keys(one.by('sel-result')[0]).sort());
  const ss = env.by('sel-stream');
  assert.equal(ss.length, 1);
  assert.deepEqual(Object.keys(ss[0]).sort(), ['done', 'first', 'polls', 'revs']);
  assert.equal(typeof ss[0].first, 'number');
  assert.equal(typeof ss[0].done, 'number');
  assert.ok(ss[0].first <= ss[0].done);
  assert.equal(ss[0].polls, 4);
  assert.equal(ss[0].revs, 0);
  assert.deepEqual(one.by('sel-stream').map((d) => [d.first, d.polls, d.revs]), [[null, 0, 0]]);
  noLeak(env, 'The bank of the river', '粗體', '第一行', '第二行', SID);
});

test('0.9.5 rev（審查後修訂 F）：rev 變了且有新半截 → 直接換成新的、不殘留舊字；rev 變了且 text 是 null → 回到等待畫面', async () => {
  const env = makeEnv({ gmStore: paired() });
  await streamBank(env);
  pollReply(env, partial(0, '舊的譯文前半'));
  assert.equal(partEl(env).textContent, '舊的譯文前半');
  pollReply(env, partial(1, '新'));
  assert.equal(partEl(env).textContent, '新', '只剩新的半截');
  assert.ok(!panelBody(env).textContent.includes('舊'), '沒有殘留舊字');
  pollReply(env, partial(1, '新的譯文'));
  assert.equal(partEl(env).textContent, '新的譯文');
  pollReply(env, partial(2, null));
  assert.equal(partEl(env), null);
  assert.ok(find(panelBody(env), 'loading'), 'rev 變了、沒有半截 → 等待畫面');
  assert.ok(actionsOff(env));
  pollReply(env, partial(2, '第三次'));
  assert.equal(partEl(env).textContent, '第三次', '等待畫面之後再出半截');
  pollReply(env, doneText('第三次的完整譯文'));
  await settle(env);
  assert.equal(find(panelBody(env), 'tr').textContent, '第三次的完整譯文');
  assert.deepEqual(env.by('sel-stream').map((d) => d.revs), [2]);
  noLeak(env, '舊的譯文', '新的譯文', '第三次');
});

test('0.9.5 單字：中途 text 一直是 null → 完成才一次顯示單字卡；交件直接 200 done → 一次顯示、沒有取件', async () => {
  const env = makeEnv({ gmStore: paired() });
  await streamBank(env);
  for (let i = 0; i < 3; i++) {
    pollReply(env, partial(0, null));
    await settle(env, 1);
    assert.ok(find(panelBody(env), 'loading'), `第 ${i + 1} 次：仍是等待畫面`);
    assert.equal(partEl(env), null);
  }
  pollReply(env, { done: true, result: WORD }, 200, 'X-Cache: MISS\r\n');
  await settle(env);
  assert.equal(find(panelBody(env), 'tr').textContent, '銀行');
  assert.equal(findAll(panelBody(env), 'sense').length, 3);
  assert.deepEqual(env.by('sel-stream').map((d) => [d.first, d.polls, d.revs]), [[null, 4, 0]]);
  const hit = makeEnv({ gmStore: paired() });
  const r = await sendBank(hit);
  reply(r, 200, { done: true, result: WORD }, 'X-Cache: HIT\r\n');
  await settle(hit);
  assert.equal(find(panelBody(hit), 'tr').textContent, '銀行');
  assert.equal(pollReqs(hit).length, 0);
  assert.deepEqual(hit.by('sel-result').map((d) => [d.ok, d.kind, d.cached]), [[true, 'word', true]]);
  const bad = makeEnv({ gmStore: paired() });
  await streamBank(bad);
  pollReply(bad, { done: true, result: { kind: 'word', translation: 'x' } });
  await settle(bad);
  assert.equal(find(panelBody(bad), 'err').textContent, us.t('selFailed', 'en'));
  assert.equal(bad.by('sel-result').pop().code, 'BAD_SHAPE');
});

test('0.9.5 停止：中途關浮層／選別的字／換頁 → 不再取件、送一次取消、晚到的回應不會動到新的浮層', async () => {
  const env = makeEnv({ gmStore: paired(), abortKeepsReply: true });
  await streamBank(env);
  pollReply(env, partial(0, '半截'));
  const p = lastLive(env, POLL_PATH);
  fireWin(env, 'keydown', { key: 'Escape' });
  assert.ok(!panelShown(env));
  assert.equal(p.aborted, true);
  assert.deepEqual(cancelReqs(env).map((c) => [c.opts.method, c.opts.headers['X-Token'] === SECRET, c.body]), [['POST', true, { id: SID }]]);
  await settle(env);
  assert.equal(live(env, POLL_PATH).length, 0, '不再取件');
  reply(p, 200, partial(0, '晚到的半截'));
  await settle(env);
  assert.ok(!panelShown(env));
  assert.equal(env.clock.timers.size, 0);
  assert.deepEqual(env.by('sel-stream'), [], '被關掉的不記 sel-stream');

  const w = makeEnv({ gmStore: paired() });
  await streamBank(w);
  pollReply(w, partial(0, null));
  assert.equal(w.clock.timers.size, 2, '下一筆的等待＋整體時限');
  fireWin(w, 'keydown', { key: 'Escape' });
  assert.equal(w.clock.timers.size, 0);
  assert.equal(cancelReqs(w).length, 1);
  await settle(w);
  assert.equal(pollReqs(w).length, 1);

  const D = SETTINGS({ selection: { trigger: 'direct' } });
  const d = makeEnv({ gmStore: paired({ settingsCache: cacheOf({ selection: { trigger: 'direct' } }) }), abortKeepsReply: true });
  mouseSelect(d, byId(d, 'p1'), { text: 'bank' });
  reply(settingsReqs(d)[0], 200, D);
  await settle(d);
  reply(lastLive(d, SEL_PATH), 202, { id: SID });
  const old = lastLive(d, POLL_PATH);
  mouseSelect(d, byId(d, 'p2'), { text: 'paragraph' });
  assert.deepEqual(cancelReqs(d).map((c) => c.body.id), [SID]);
  reply(lastLive(d, '/api/settings'), 200, D);
  await settle(d);
  const b = lastLive(d, SEL_PATH);
  assert.equal(b.body.text, 'paragraph');
  reply(old, 200, partial(0, 'A 的半截'));
  reply(old, 200, doneText('A 的譯文'));
  await settle(d);
  assert.ok(find(panelBody(d), 'loading'), '新的浮層仍在等 B');
  reply(b, 200, { kind: 'text', translation: 'B 的譯文' });
  await settle(d);
  assert.equal(find(panelBody(d), 'tr').textContent, 'B 的譯文');
  assert.equal(d.by('sel-result').length, 1);

  const n = makeEnv({ gmStore: paired() });
  await streamBank(n);
  fireWin(n, 'popstate');
  assert.equal(cancelReqs(n).length, 1);
  assert.equal(n.by('sel-close').pop().why, 'nav');
  const q = makeEnv({ gmStore: paired() });
  await streamBank(q);
  q.loc.href = 'https://example.com/other';
  pollReply(q, partial(0, '半截'));
  assert.ok(!panelShown(q));
  assert.deepEqual(q.by('sel-result').map((x) => [x.ok, x.dropped]), [[false, 'nav']]);
  assert.equal(cancelReqs(q).length, 1);
  await settle(q);
  assert.equal(live(q, POLL_PATH).length, 0);
});

test('0.9.5 還沒拿到編號就關浮層（審查後修訂 E）：交件被中止；回應仍然回來且是 202 → 用那個編號送一次取消、不取件；回應沒回來就不送', async () => {
  const env = makeEnv({ gmStore: paired(), abortKeepsReply: true });
  const r = await sendBank(env);
  fireWin(env, 'keydown', { key: 'Escape' });
  assert.equal(r.aborted, true, '交件被中止（伺服器在回應送出前斷線會自己撤銷）');
  assert.equal(cancelReqs(env).length, 0, '還沒有編號：不送取消');
  reply(r, 202, { id: SID });
  await settle(env);
  assert.deepEqual(cancelReqs(env).map((c) => c.body), [{ id: SID }]);
  assert.equal(pollReqs(env).length, 0, '不取件');
  assert.ok(!panelShown(env));
  const e2 = makeEnv({ gmStore: paired(), abortKeepsReply: true });
  const r2 = await sendBank(e2);
  fireWin(e2, 'keydown', { key: 'Escape' });
  reply(r2, 200, { done: true, result: WORD });
  await settle(e2);
  assert.equal(cancelReqs(e2).length, 0);
  assert.deepEqual(e2.by('sel-result'), []);
});

test('0.9.5 舊伺服器：交件 404／405 → 用舊端點重送這一筆、結果正常；之後同一頁不再試新端點。交件 503 → 照現有錯誤顯示、不退回', async () => {
  for (const status of [404, 405]) {
    const env = makeEnv({ gmStore: paired() });
    const r = await sendBank(env);
    reply(r, status, { error: { code: status === 404 ? 'NOT_FOUND' : 'METHOD_NOT_ALLOWED', message: 'x' } });
    const l = lastLive(env, LEGACY_PATH);
    assert.ok(l, `${status}：改用舊端點`);
    assert.deepEqual(l.body, r.body, '同一份內容');
    assert.equal(l.opts.timeout, 45000);
    assert.ok(find(panelBody(env), 'loading'));
    reply(l, 200, WORD, 'X-Cache: MISS\r\n');
    await settle(env);
    assert.equal(find(panelBody(env), 'tr').textContent, '銀行');
    assert.deepEqual(env.by('sel-result').map((d) => [d.ok, d.kind]), [[true, 'word']]);
    assert.deepEqual(env.by('sel-legacy'), [{ status }]);
    assert.deepEqual(env.by('sel-stream'), [], '舊端點不記 sel-stream');
    fireWin(env, 'keydown', { key: 'Escape' });
    const l2 = await sendBank(env, { el: 'p2', text: 'paragraph' });
    assert.equal(l2, undefined, '沒有再送交件');
    assert.equal(env.requests.filter((x) => x.path === SEL_PATH).length, 1);
    const l3 = lastLive(env, LEGACY_PATH);
    assert.equal(l3.body.text, 'paragraph');
    reply(l3, 200, { kind: 'text', translation: '段落' });
    await settle(env);
    assert.equal(find(panelBody(env), 'tr').textContent, '段落');
  }
  const busy = makeEnv({ gmStore: paired() });
  const r = await sendBank(busy);
  reply(r, 503, { error: { code: 'QUEUE_FULL', message: 'x' } });
  await settle(busy);
  assert.equal(find(panelBody(busy), 'err').textContent, us.t('selBusy', 'en'));
  assert.equal(legacyReqs(busy).length, 0, '不退回舊端點');
  assert.deepEqual(busy.by('sel-result').map((d) => [d.ok, d.code, d.issue]), [[false, 'QUEUE_FULL', 'selBusy']]);
  fireWin(busy, 'keydown', { key: 'Escape' });
  assert.ok(await sendBank(busy), '下一次照樣先交件');
});

test('0.9.5 取件失敗：失敗一次後成功 → 繼續（成功一次就歸零）；連續 2 次 → 顯示錯誤並送取消；UNKNOWN_TICKET → 失敗訊息、不重來', async () => {
  const env = makeEnv({ gmStore: paired() });
  await streamBank(env);
  failPoll(env, 'onerror');
  assert.equal(live(env, POLL_PATH).length, 0);
  await settle(env, 1);
  pollReply(env, partial(0, '半截'));
  assert.equal(partEl(env).textContent, '半截', '失敗一次後照常');
  failPoll(env, 'ontimeout');
  await settle(env, 1);
  pollReply(env, partial(0, '半截多一點'));
  failPoll(env, 'onerror');
  await settle(env, 1);
  assert.equal(partEl(env).textContent, '半截多一點', '中間成功過：沒有累計成兩次');
  pollReply(env, doneText('完整譯文'));
  await settle(env);
  assert.equal(find(panelBody(env), 'tr').textContent, '完整譯文');

  for (const [second, key] of [['onerror', 'serverDown'], ['ontimeout', 'selTimeout']]) {
    const e = makeEnv({ gmStore: paired() });
    await streamBank(e);
    pollReply(e, partial(0, '半截'));
    failPoll(e, 'onerror');
    await settle(e, 1);
    failPoll(e, second);
    await settle(e);
    assert.equal(find(panelBody(e), 'err').textContent, us.t(key, 'en'), second);
    assert.equal(partEl(e), null);
    assert.equal(live(e, POLL_PATH).length, 0, '不再取件');
    assert.deepEqual(cancelReqs(e).map((c) => c.body), [{ id: SID }], '送一次取消');
    assert.equal(e.clock.timers.size, 0);
    assert.deepEqual(e.by('sel-result').map((d) => [d.ok, d.issue]), [[false, key]]);
    assert.deepEqual(e.by('sel-stream').map((d) => d.polls), [3]);
  }

  const gone = makeEnv({ gmStore: paired() });
  await streamBank(gone);
  pollReply(gone, { error: { code: 'UNKNOWN_TICKET', message: 'x' } }, 404);
  await settle(gone);
  assert.equal(find(panelBody(gone), 'err').textContent, us.t('selFailed', 'en'), '不是「伺服器需要更新」');
  assert.equal(pollReqs(gone).length, 1, '不重來');
  assert.equal(gone.requests.filter((x) => x.path === SEL_PATH).length, 1);
  assert.equal(cancelReqs(gone).length, 0);
  const fail = makeEnv({ gmStore: paired() });
  await streamBank(fail);
  pollReply(fail, { error: { code: 'TIMEOUT', message: 'x' } }, 504);
  await settle(fail);
  assert.equal(find(panelBody(fail), 'err').textContent, us.t('selTimeout', 'en'));
});

test('0.9.5 整體時限：沿用反白翻譯的時限（從交件算起）→ 逾時錯誤、中止在飛的取件、送一次取消', async () => {
  const env = makeEnv({ gmStore: paired() });
  await streamBank(env, { settings: SETTINGS({ timeouts: { selection: 60 } }) });
  pollReply(env, partial(0, '半截'));
  const p = lastLive(env, POLL_PATH);
  const deadline = [...env.clock.timers.entries()].filter(([, t]) => t.ms > 70000 && t.ms <= 75000);
  assert.equal(deadline.length, 1, '整體時限的計時器（≈75 秒減掉已經過的）');
  env.clock.timers.delete(deadline[0][0]);
  deadline[0][1].fn();
  await settle(env);
  assert.equal(find(panelBody(env), 'err').textContent, us.t('selTimeout', 'en'));
  assert.equal(p.aborted, true);
  assert.deepEqual(cancelReqs(env).map((c) => c.body), [{ id: SID }]);
  assert.equal(live(env, POLL_PATH).length, 0);
  assert.equal(env.clock.timers.size, 0);
  assert.deepEqual(env.by('sel-result').map((d) => [d.ok, d.issue]), [[false, 'selTimeout']]);
  assert.equal(env.by('sel-stream').length, 1);
});

const pushState = (env, url) => { env.loc.href = new URL(url, env.loc.href).href; };

test('0.9.5 審查 #1：交件還在等時網站用 pushState 換頁，交件回 404／405 → 不送舊端點、照「換頁丟棄」收掉；回 202 → 丟棄並送一次取消', async () => {
  for (const status of [404, 405]) {
    const env = makeEnv({ gmStore: paired() });
    const r = await sendBank(env);
    pushState(env, '/next-page');
    reply(r, status, { error: { code: 'NOT_FOUND', message: 'x' } });
    await settle(env);
    assert.equal(legacyReqs(env).length, 0, `${status}：上一頁選的字沒有送去舊端點`);
    assert.ok(!panelShown(env), status);
    assert.deepEqual(env.by('sel-result').map((d) => [d.ok, d.dropped]), [[false, 'nav']], status);
    assert.equal(env.by('sel-close').pop().why, 'nav');
    assert.deepEqual(env.by('sel-legacy'), [{ status }], '伺服器是舊的：照記');
    await sendBank(env, { el: 'p2', text: 'paragraph' });
    assert.equal(env.requests.filter((x) => x.path === SEL_PATH).length, 1);
    assert.equal(lastLive(env, LEGACY_PATH).body.text, 'paragraph');
  }
  const env = makeEnv({ gmStore: paired() });
  const r = await sendBank(env);
  pushState(env, '/next-page');
  reply(r, 202, { id: SID });
  await settle(env);
  assert.ok(!panelShown(env));
  assert.deepEqual(env.by('sel-result').map((d) => [d.ok, d.dropped]), [[false, 'nav']]);
  assert.deepEqual(cancelReqs(env).map((c) => c.body), [{ id: SID }]);
  assert.equal(pollReqs(env).length, 0);
});

// ---- 網頁翻譯「僅顯示譯文」原地換字之後的反白（plans/imt-lite-web-redesign.md 核心 5、修訂 5）----
function inplaceSelPage(h, dom) {
  dom.html.setAttribute('lang', 'ja');
  dom.body.appendChild(h('main', {},
    h('p', { id: 'q1' }, '今日は', h('a', { href: '/x', id: 'qa' }, 'いい天気'), 'ですね。'),
    h('p', { id: 'q2' }, '明日も晴れるでしょう。'),
    h('p', { id: 'q4' }, h('code', {}, 'npm install')),
  ));
}

async function translateInPlace(env, { displayMode = 'translation', units = null } = {}) {
  const ball = env.dom.document.getElementById('yakuru-ball');
  const ballEl = ball._shadow.children.find((c) => c.classList.contains('ball'));
  dispatch(env, ballEl, 'click');
  const pnl = ball._shadow.children.find((c) => c.classList.contains('panel'));
  dispatch(env, [...pnl.descendants()].find((c) => c.classList.contains('main')), 'click');
  reply(lastLive(env, '/api/settings'), 200, SETTINGS({ general: { displayMode } }));
  await settle(env);
  for (let i = 0; i < 20; i++) {
    for (const t of env.requests.filter((x) => /\/translate\/webpage\/(?:submit|poll)$/.test(x.path) && !x.replied && !x.aborted)) {
      reply(t, 404, { error: { code: 'NOT_FOUND', message: 'x' } });
    }
    for (const w of live(env, '/translate/webpage')) {
      reply(w, 200, { items: w.body.items.map((it) => ({
        id: it.id,
        ...(it.units && units ? { inline: true } : {}),
        text: it.units && units ? units(it) : it.marks ? it.text.replace(/⟦(\d+)⟧([\s\S]*?)⟦\/\1⟧/g, (m, n, s) => `⟦${n}⟧譯:${s}⟦/${n}⟧`) : `譯:${it.text}`,
      })) });
    }
    await settle(env);
  }
}

function pickRange(env, sc, so, ec, eo) {
  const up = (n) => { const a = []; for (let x = n; x; x = x.parentNode) a.push(x); return a; };
  const ua = up(sc);
  const common = up(ec).find((x) => ua.includes(x));
  const box = env.dom.document.querySelector('main');
  const texts = [];
  const walk = (n) => { if (n.nodeType === 3) texts.push(n); else n.childNodes.forEach(walk); };
  walk(common);
  const shown = texts.map((t) => t.nodeValue).join('');
  dispatch(env, sc.nodeType === 3 ? sc.parentNode : sc, 'pointerdown');
  env.sel = {
    isCollapsed: false,
    rangeCount: 1,
    toString: () => (sc === ec && sc.nodeType === 3 ? sc.nodeValue.slice(so, eo) : shown),
    getRangeAt: () => ({
      startContainer: sc, startOffset: so, endContainer: ec, endOffset: eo, commonAncestorContainer: common,
      getBoundingClientRect: () => box.getBoundingClientRect(), getClientRects: () => [box.getBoundingClientRect()],
    }),
  };
  fireDoc(env, 'selectionchange');
  dispatch(env, sc.nodeType === 3 ? sc.parentNode : sc, 'mouseup');
}

async function sendPicked(env) {
  clickIcon(env);
  reply(lastLive(env, '/api/settings'), 200, SETTINGS());
  await settle(env);
  return lastLive(env, SEL_PATH);
}

test('原地換字後反白：選取整個涵蓋換過字的節點 → 送原文（上下文也是原文）；跨換過字與沒換字的節點 → 換過的用原文、沒換的照畫面上的字', async () => {
  const env = makeEnv({ gmStore: paired(), page: inplaceSelPage });
  await translateInPlace(env);
  const q1 = byId(env, 'q1');
  assert.deepEqual(q1.childNodes.map((n) => (n.nodeType === 3 ? n.nodeValue : n.textContent)), ['譯:今日は', '譯:いい天気', '譯:ですね。'], '前提：原地換字');
  pickRange(env, q1, 0, q1, 3);
  const r = await sendPicked(env);
  assert.ok(r, '送出了');
  assert.equal(r.body.text, '今日はいい天気ですね。', '整個選到的換過字節點用原文');
  assert.ok(!/譯:/.test(r.body.context || ''), `上下文也是原文：${r.body.context}`);
  closeSel(env);
  const q2t = byId(env, 'q2').childNodes[0];
  const code = byId(env, 'q4').childNodes[0].childNodes[0];
  assert.equal(code.nodeValue, 'npm install', '前提：程式碼沒翻');
  pickRange(env, q2t, 0, code, code.nodeValue.length);
  const r2 = await sendPicked(env);
  assert.equal(r2.body.text, '明日も晴れるでしょう。\nnpm install');
  assert.deepEqual(env.by('sel-error'), []);
  assert.deepEqual(env.by('web-error'), []);
});

test('原地換字後反白：只選到換過字節點的一部分 → 出圖示、送那一整段的原文；整段就是整個區塊，不另帶上下文', async () => {
  const env = makeEnv({ gmStore: paired(), page: inplaceSelPage });
  await translateInPlace(env);
  const q2t = byId(env, 'q2').childNodes[0];
  assert.equal(q2t.nodeValue, '譯:明日も晴れるでしょう。');
  pickRange(env, q2t, 0, q2t, 4);
  const r = await sendPicked(env);
  assert.equal(r.body.text, '明日も晴れるでしょう。');
  assert.equal(r.body.context, undefined);
});

const inl = { display: 'inline' };
const mk = (n, s) => `⟦${n}⟧${s}⟦/${n}⟧`;
const FOX = 'The quick fox met the lazy dog today.';
const HEN = 'Yesterday a red hen crossed the road.';
function partPage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  dom.body.appendChild(h('main', {},
    h('p', { id: 'fox' }, 'The ', h('b', { css: inl }, 'quick fox'), ' met the ', h('a', { href: '/d', css: inl }, 'lazy dog'), ' today.'), '\n',
    h('p', { id: 'mid' }, 'A middle paragraph stands here.'), '\n',
    h('p', { id: 'hen' }, 'Yesterday a ', h('b', { css: inl }, 'red hen'), ' crossed the road.'), '\n',
    h('p', { id: 'cat' }, h('b', { css: inl }, 'Old cats'), ' chased ', h('a', { href: '/m', css: inl }, 'young mice')), '\n',
    h('p', { id: 'brand' }, 'Install ', h('span', { translate: 'no', css: inl }, 'Foobar'), ' before you start the engine.'), '\n',
    h('p', { id: 'code' }, h('code', {}, 'npm install')),
  ));
}
const ZH = {
  [`The ${mk(1, 'quick fox')} met the ${mk(2, 'lazy dog')} today.`]: `今天${mk(2, '懶狗')}遇到${mk(1, '快狐狸')}了。`,
  [`${mk(1, 'Old cats')} chased ${mk(2, 'young mice')}`]: `那群${mk(2, '小老鼠')}被一群${mk(1, '老貓')}追著跑。`,
};
const zhOf = (it) => ZH[it.text] || it.text;
const under = (n) => (n.nodeType === 3 ? [n] : n.childNodes.flatMap(under));
const textIn = (env, id, s) => {
  const n = under(byId(env, id)).find((x) => x.nodeValue.includes(s));
  assert.ok(n, `${id} 裡有「${s}」：${under(byId(env, id)).map((x) => x.nodeValue).join('|')}`);
  return n;
};
const pickWord = (env, id, s) => { const n = textIn(env, id, s); const at = n.nodeValue.indexOf(s); pickRange(env, n, at, n, at + s.length); };
const clean = (env) => { assert.deepEqual(env.by('sel-error'), []); assert.deepEqual(env.by('web-error'), []); };

test('原地換字後反白一部分：行內重排過的段落（含連結、粗體）照原文順序送整段；選在新建的文字節點上也一樣；網頁上的選取與字都沒動', async () => {
  const env = makeEnv({ gmStore: paired(), page: partPage });
  await translateInPlace(env, { units: zhOf });
  assert.equal(byId(env, 'fox').textContent, '今天懶狗遇到快狐狸了。', '前提：重排過');
  for (const s of ['懶', '狐狸', '遇']) {
    pickWord(env, 'fox', s);
    const sel = env.sel;
    assert.ok(iconShown(env), s);
    const r = await sendPicked(env);
    assert.equal(r.body.text, FOX, s);
    assert.equal(r.body.context, undefined, s);
    assert.equal(env.sel, sel, '選取沒被換掉');
    closeSel(env);
  }
  assert.equal(byId(env, 'cat').textContent, '那群小老鼠被一群老貓追著跑。');
  assert.equal(env.by('web-inline').filter((d) => d.use).pop().made > 0, true, '前提：有新建的文字節點');
  for (const s of ['那', '一群', '追著']) {
    pickWord(env, 'cat', s);
    const r = await sendPicked(env);
    assert.equal(r.body.text, 'Old cats chased young mice', s);
    closeSel(env);
  }
  assert.equal(byId(env, 'fox').textContent, '今天懶狗遇到快狐狸了。');
  clean(env);
});

test('原地換字後反白一部分：段落裡標成不翻的字（translate="no"）也在送出的原文裡', async () => {
  const env = makeEnv({ gmStore: paired(), page: partPage });
  await translateInPlace(env, { units: zhOf });
  pickWord(env, 'brand', 'before');
  const r = await sendPicked(env);
  assert.equal(r.body.text, 'Install Foobar before you start the engine.');
});

const pickFull = (env, a, b = a) => pickRange(env, a, 0, b, b.nodeValue.length);
const shownNodes = (env, id) => under(byId(env, id)).filter((n) => /\S/.test(n.nodeValue));
const lines = (s) => s.replace(/\s*\n\s*/g, '\n');

test('原地換字後反白：重排過的段落剛好選滿新建的文字節點 → 送整段原文；只選滿一個有原文的節點 → 仍只送那個字', async () => {
  const env = makeEnv({ gmStore: paired(), page: partPage });
  const before = new Set(under(byId(env, 'cat')));
  await translateInPlace(env, { units: zhOf });
  const made = shownNodes(env, 'cat').filter((n) => !before.has(n));
  assert.ok(made.length > 0, '前提：有新建的文字節點');
  for (const n of made) {
    pickFull(env, n);
    assert.ok(iconShown(env), n.nodeValue);
    const r = await sendPicked(env);
    assert.equal(r.body.text, 'Old cats chased young mice', n.nodeValue);
    assert.equal(r.body.context, undefined);
    closeSel(env);
  }
  pickFull(env, textIn(env, 'fox', '懶狗'));
  assert.equal((await sendPicked(env)).body.text, 'lazy dog');
  clean(env);
});

test('原地換字後反白：重排過的段落選滿整段或選滿兩個以上節點 → 照原文順序送整段（含譯文沒變、沒換字的節點）', async () => {
  const env = makeEnv({ gmStore: paired(), page: partPage });
  const before = new Set(under(byId(env, 'fox')));
  await translateInPlace(env, { units: (it) => (it.text.includes('quick fox') ? `今天${mk(2, 'lazy dog')}遇到${mk(1, '快狐狸')}了。` : zhOf(it)) });
  const fox = shownNodes(env, 'fox');
  assert.deepEqual(fox.map((n) => n.nodeValue), ['今天', 'lazy dog', '遇到', '快狐狸', '了。'], '前提：重排過');
  assert.ok(fox.every((n) => before.has(n)), '前提：沒有新建的節點');
  for (const [a, b] of [[0, 4], [1, 2], [2, 3]]) {
    pickFull(env, fox[a], fox[b]);
    assert.equal((await sendPicked(env)).body.text, FOX, `${a}-${b}`);
    closeSel(env);
  }
  const cat = shownNodes(env, 'cat');
  pickFull(env, cat[0], cat[cat.length - 1]);
  assert.equal((await sendPicked(env)).body.text, 'Old cats chased young mice');
  clean(env);
});

test('原地換字後反白：沒重排的段落選滿 → 一字不變，選滿一個連結字只送那個字的原文，選滿兩個節點只送那兩個', async () => {
  const env = makeEnv({ gmStore: paired(), page: inplaceSelPage });
  await translateInPlace(env);
  const [a, link] = shownNodes(env, 'q1');
  pickFull(env, link);
  const r = await sendPicked(env);
  assert.equal(r.body.text, 'いい天気');
  assert.equal(r.body.context, '今日はいい天気ですね。');
  closeSel(env);
  pickFull(env, a, link);
  assert.equal((await sendPicked(env)).body.text, '今日はいい天気');
  clean(env);
});

test('原地換字後反白：跨多段選滿、中間段重排過（有、沒有新建節點都算）→ 中間段照原文順序，其他段照舊', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {},
      h('p', { id: 'top' }, 'The first paragraph stands here.'), '\n',
      h('p', { id: 'fox' }, 'The ', h('b', { css: inl }, 'quick fox'), ' met the ', h('a', { href: '/d', css: inl }, 'lazy dog'), ' today.'), '\n',
      h('p', { id: 'cat' }, h('b', { css: inl }, 'Old cats'), ' chased ', h('a', { href: '/m', css: inl }, 'young mice')), '\n',
      h('p', { id: 'end' }, 'The last paragraph stands here.'),
    ));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await translateInPlace(env, { units: zhOf });
  assert.equal(byId(env, 'fox').textContent, '今天懶狗遇到快狐狸了。', '前提：重排過');
  pickFull(env, shownNodes(env, 'top')[0], shownNodes(env, 'end')[0]);
  const r = await sendPicked(env);
  assert.equal(lines(r.body.text), `The first paragraph stands here.\n${FOX}\nOld cats chased young mice\nThe last paragraph stands here.`);
  clean(env);
});

test('原地換字後反白：跨段選取頭尾各選一部分 → 頭尾補成整段、中間照舊；只有一頭選一部分時另一頭照舊', async () => {
  const env = makeEnv({ gmStore: paired(), page: partPage });
  await translateInPlace(env, { units: zhOf });
  const from = textIn(env, 'fox', '懶');
  const hen = textIn(env, 'hen', 'red hen');
  pickRange(env, from, 1, hen, hen.nodeValue.length - 2);
  const r = await sendPicked(env);
  assert.equal(r.body.text.replace(/\s*\n\s*/g, '\n'), `${FOX}\nA middle paragraph stands here.\n${HEN}`);
  assert.ok(!r.body.context || !/[譯今懶]/.test(r.body.context), r.body.context);
  closeSel(env);
  const mid = textIn(env, 'mid', 'middle');
  pickRange(env, mid, 0, hen, hen.nodeValue.length - 2);
  const r2 = await sendPicked(env);
  assert.equal(r2.body.text.replace(/\s*\n\s*/g, '\n'), `A middle paragraph stands here.\n${HEN}`);
  closeSel(env);
  const code = textIn(env, 'code', 'npm');
  const brand = textIn(env, 'brand', 'before');
  pickRange(env, brand, 4, code, 3);
  const r3 = await sendPicked(env);
  assert.equal(r3.body.text.replace(/\s*\n\s*/g, '\n'), 'Install Foobar before you start the engine.\nnpm', '沒換過字的節點照選到的字');
  clean(env);
});

function slotTextPage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  const slot = (...kids) => h('slot', { css: { display: 'contents' } }, ...kids);
  const badge = (id, css, light, ...inner) => {
    const el = h('x-badge', { id, css }, ...light);
    el.attachShadow({ mode: 'open' }).appendChild(h('span', { css }, ...inner));
    return el;
  };
  dom.body.appendChild(h('main', {},
    badge('plain', {}, ['Limited edition release'], slot()), '\n',
    badge('around', {}, ['limited edition'], 'Buy the ', slot(), ' release today'), '\n',
    badge('fallback', {}, ['Autumn sale begins'], slot('Default words here')), '\n',
    h('p', { id: 'host' }, 'Read about ', badge('inner', inl, ['the winter event'], slot('Default words here')), ' before you go.'), '\n',
    h('ul', {}, h('li', {}, 'Outer words ', badge('item', inl, ['limited edition'], 'of the ', slot('Default words here'), ' item'), h('p', {}, 'Inner paragraph of the item.'))),
  ));
}
test('原地換字後反白一部分：字放在 open shadow root 的 slot 裡（只有 slot、slot 前後還有字、預設內容被蓋掉、段落中間）→ 出圖示、送整段原文', async () => {
  const env = makeEnv({ gmStore: paired(), page: slotTextPage });
  await translateInPlace(env);
  for (const [id, want, context] of [
    ['plain', 'Limited edition release'],
    ['around', 'Buy the limited edition release today'],
    ['fallback', 'Autumn sale begins'],
    ['inner', 'Read about the winter event before you go.'],
    ['item', 'Outer words of the limited edition item', 'Outer words of the limited edition item Inner paragraph of the item.'],
  ]) {
    const n = byId(env, id).childNodes[0];
    assert.ok(n.nodeValue.startsWith('譯:'), `${id}：前提：換過字`);
    pickRange(env, n, 1, n, 3);
    assert.ok(iconShown(env), id);
    const r = await sendPicked(env);
    assert.equal(r.body.text, want, id);
    assert.equal(r.body.context, context, id);
    closeSel(env);
  }
  clean(env);
});

function listPage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  dom.body.appendChild(h('main', {}, h('ul', {}, h('li', { id: 'li' }, 'Outer words of the item ', h('b', { css: inl }, 'in bold'), h('p', { id: 'in' }, 'Inner paragraph of the item.')))));
}
test('原地換字後反白一部分：段落只是區塊的一部分 → 只送那一段，上下文是整個區塊的原文、沒有譯文', async () => {
  const env = makeEnv({ gmStore: paired(), page: listPage });
  await translateInPlace(env);
  pickWord(env, 'li', 'words');
  const r = await sendPicked(env);
  assert.equal(r.body.text, 'Outer words of the item in bold');
  assert.equal(r.body.context, 'Outer words of the item in bold Inner paragraph of the item.');
  clean(env);
});

test('原地換字後反白一部分：同一段換選別的字 → 圖示跟到新位置；direct 觸發時換選別的字會再翻一次', async () => {
  const env = makeEnv({ gmStore: paired(), page: partPage });
  await translateInPlace(env);
  const box = env.dom.document.querySelector('main');
  pickWord(env, 'mid', 'middle');
  const at = () => [icon(env).style.props.left, icon(env).style.props.top].join();
  const first = at();
  const n = textIn(env, 'mid', 'stands');
  box.rect = { top: 400, bottom: 420, left: 500, right: 600, width: 100, height: 20 };
  const o = n.nodeValue.indexOf('stands');
  const range = { startContainer: n, startOffset: o, endContainer: n, endOffset: o + 6, commonAncestorContainer: n, getBoundingClientRect: () => box.getBoundingClientRect(), getClientRects: () => [box.getBoundingClientRect()] };
  env.sel = { isCollapsed: false, rangeCount: 1, toString: () => 'stands', getRangeAt: () => range };
  fireDoc(env, 'selectionchange');
  dispatch(env, env.dom.document.body, 'keyup', { key: 'Shift' });
  assert.ok(iconShown(env));
  assert.notEqual(at(), first);

  const d = makeEnv({ gmStore: paired({ settingsCache: cacheOf({ selection: { trigger: 'direct' } }) }), page: partPage });
  await translateInPlace(d);
  d.gmStore.settingsCache = cacheOf({ selection: { trigger: 'direct' } });
  for (const s of ['middle', 'stands']) {
    pickWord(d, 'mid', s);
    const q = lastLive(d, '/api/settings');
    assert.ok(q, `${s}：直接觸發`);
    reply(q, 200, SETTINGS({ selection: { trigger: 'direct' } }));
    await settle(d);
    assert.equal(lastLive(d, SEL_PATH).body.text, 'A middle paragraph stands here.', s);
    dispatch(d, d.dom.document.body, 'keydown', { key: 'Escape' });
  }
});

const SENTS = (n, pad) => Array.from({ length: n }, (_, k) => Array.from({ length: 10 }, (_, i) => [`link${k}x${i}${pad}`, i === 9 ? ` ends sentence number ${k + 100}. ` : ` w${i} `]));
const sentText = (list) => list.map((s) => s.flat().join('')).join('').replace(/\s+/g, ' ').trim();
const sentsPage = (sents) => (h, dom) => {
  dom.html.setAttribute('lang', 'en');
  dom.body.appendChild(h('main', {}, h('p', { id: 'long' }, ...sents.flat().flatMap(([a, t]) => [h('a', { href: '#x', css: inl }, a), t]))));
};
test('原地換字後反白一部分：切成句段的長段落先送整段；整段超過字數上限 → 退到選到的句段；連句段都超過 → 照舊略過', async () => {
  const run = async (sents, word) => {
    const env = makeEnv({ gmStore: paired(), page: sentsPage(sents) });
    await translateInPlace(env);
    assert.ok(env.by('web-piece').some((d) => d.pieces > 1), `前提：切成句段 ${JSON.stringify(env.by('web-piece'))}`);
    pickWord(env, 'long', word);
    clean(env);
    return env;
  };
  const short = SENTS(5, '');
  assert.ok(sentText(short).length < us.SELECTION_MAX_CHARS);
  assert.equal((await sendPicked(await run(short, 'link4x3'))).body.text, sentText(short));
  const mid = SENTS(5, 'abcdefghij'.repeat(3));
  assert.ok(sentText(mid).length > us.SELECTION_MAX_CHARS);
  const env = await run(mid, 'link4x3');
  const r = await sendPicked(env);
  assert.ok(r.body.text.length < us.SELECTION_MAX_CHARS && r.body.text.includes('link4x3') && !r.body.text.includes('link0x0'), r.body.text);
  assert.ok(sentText(mid).includes(r.body.text), '是原文裡連續的一段');
  assert.ok(!/譯:/.test(r.body.context || ''));
  const huge = await run([Array.from({ length: 28 }, (_, i) => [`big${i}${'abcdefghij'.repeat(7)}`, i === 27 ? ' ends the big sentence. ' : ' and ']), ...SENTS(1, '')], 'big3');
  assert.ok(!iconShown(huge));
  assert.equal(huge.by('sel-skip').pop().reason, 'too-long');
});

test('反白一部分：本來就是中文的段落、沒翻譯的段落、雙語模式照選到的字', async () => {
  const page = (h, dom) => {
    partPage(h, dom);
    dom.body.childNodes[0].appendChild(h('p', { id: 'zh' }, '這一段本來就是中文的內容。'));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await translateInPlace(env);
  pickWord(env, 'zh', '本來');
  assert.ok(!iconShown(env));
  assert.equal(env.by('sel-skip').pop().reason, 'target-lang');
  pickWord(env, 'code', 'install');
  assert.equal((await sendPicked(env)).body.text, 'install');
  const dual = makeEnv({ gmStore: paired(), page });
  await translateInPlace(dual, { displayMode: 'dual' });
  assert.ok(dual.dom.document.querySelectorAll('[data-imt-tr]').length > 0, '前提：雙語');
  pickWord(dual, 'mid', 'middle');
  const r = await sendPicked(dual);
  assert.equal(r.body.text, 'middle');
  assert.equal(r.body.context, 'A middle paragraph stands here.');
  clean(dual);
});

function closeSel(env) {
  env.sel = COLLAPSED;
  fireDoc(env, 'selectionchange');
  dispatch(env, env.dom.document.body, 'keydown', { key: 'Escape' });
  fireWin(env, 'keydown', { key: 'Escape' });
}

test('0.15.61 Claude Code 無法使用：帶 fallback:plamo 的結果在譯文下多一行「暫時用本機模型」；CLAUDE_NOT_LOGGED_IN／CLAUDE_NOT_FOUND 顯示原因', async () => {
  const env = makeEnv({ gmStore: paired() });
  const r = await sendBank(env);
  reply(r, 200, { kind: 'text', translation: '河岸。', fallback: 'plamo' });
  await settle(env);
  assert.equal(find(panelBody(env), 'tr').textContent, '河岸。');
  assert.equal(find(panelBody(env), 'fb').textContent, us.t('fallbackPlamo', 'en'));
  const plain = makeEnv({ gmStore: paired() });
  const r1 = await sendBank(plain);
  reply(r1, 200, { kind: 'text', translation: '河岸。' });
  await settle(plain);
  assert.equal(find(panelBody(plain), 'fb'), null, '沒換引擎：沒有這一行');
  for (const [code, key] of [['CLAUDE_NOT_LOGGED_IN', 'claudeNotLoggedIn'], ['CLAUDE_NOT_FOUND', 'claudeMissing']]) {
    const e = makeEnv({ gmStore: paired() });
    const rr = await sendBank(e);
    reply(rr, 503, { error: { code, message: 'x' } });
    await settle(e);
    assert.equal(find(panelBody(e), 'err').textContent, us.t(key, 'en'), code);
  }
});

// 0.15.77 對話框類容器（點外面就關的小視窗）裡的反白（plans/yakuru-sel-dialog.md 測試 1–17）

function dialogPage(h, dom) {
  articlePage(h, dom);
  dom.body.appendChild(h('div', { id: 'dlg', role: 'dialog' },
    h('p', { id: 'dp' }, 'The bank inside the dialog box.'),
    h('p', { id: 'dp2' }, 'Another river line in the dialog.')));
  dom.body.appendChild(h('div', { id: 'dlg2', role: 'dialog' }, h('p', { id: 'ep' }, 'The bank in the second dialog.')));
}

function boxPage(container) {
  return (h, dom) => {
    articlePage(h, dom);
    const p = h('p', { id: 'bp' }, 'The bank inside the box text.');
    const box = container(h, p, dom);
    dom.body.appendChild(box);
    dom.refs = { box, p };
  };
}

function closesOnOutside(env, dlg) {
  const closed = [];
  env.win.addEventListener('pointerdown', (e) => {
    if (dlg.css.display !== 'none' && !e.composedPath().includes(dlg)) { dlg.css.display = 'none'; closed.push(e.isTrusted); }
  }, true);
  return closed;
}

function keySelect(env, el, opts) {
  env.sel = rangeSel(env, el, opts);
  fireDoc(env, 'selectionchange');
  fireWin(env, 'keyup', { key: 'ArrowRight', shiftKey: true });
}

function deepHost(env) {
  const walk = (n) => {
    for (const c of n.childNodes) {
      if (c.nodeType !== 1) continue;
      if (c.id === HOST_ID) return c;
      const r = walk(c) || (c._shadow && c._shadow.mode === 'open' ? walk(c._shadow) : null);
      if (r) return r;
    }
    return null;
  };
  return walk(env.dom.html);
}
const hostActions = (env) => env.by('sel-host').map((d) => d.action);
const atHome = (env, hEl) => {
  assert.equal(hEl.parentNode, env.dom.html, '宿主在 <html> 底下');
  assert.equal(hEl.getAttribute('popover'), null, '沒有 popover 屬性');
  assert.equal(hEl.matches(':popover-open'), false);
};

test('0.15.77 [1] 選取在 role="dialog" 裡：宿主搬進那個 dialog（popover="manual"、showPopover 一次）；點圖示的事件路徑含 dialog → 網站的「點外面就關」不觸發、照常送出；點 dialog 空白處面板關、dialog 還在', async () => {
  const env = makeEnv({ gmStore: paired(), page: dialogPage });
  const dlg = byId(env, 'dlg');
  const closed = closesOnOutside(env, dlg);
  mouseSelect(env, byId(env, 'dp'), { text: 'bank' });
  assert.ok(iconShown(env));
  const hEl = host(env);
  assert.equal(hEl.parentNode, byId(env, 'dp'), '宿主在選取的元素裡（dialog 裡面）');
  assert.equal(hEl.getAttribute('popover'), 'manual');
  assert.deepEqual(env.dom.pop.calls, [hEl], 'showPopover 呼叫一次');
  assert.equal(hEl.matches(':popover-open'), true);
  assert.deepEqual(env.by('sel-host'), [{ action: 'mount' }, { action: 'into', kind: 'role' }]);
  const seen = [];
  env.win.addEventListener('pointerdown', (e) => seen.push(e.composedPath().includes(dlg)), true);
  clickIcon(env);
  assert.deepEqual(seen, [true], '網站看到的路徑含 dialog');
  assert.deepEqual(closed, [], 'dialog 沒被關');
  reply(lastLive(env, '/api/settings'), 200, SETTINGS());
  await settle(env);
  assert.deepEqual(env.by('sel-skip'), []);
  assert.equal(selReqs(env).length, 1, '送出');
  reply(selReqs(env)[0], 200, WORD);
  await settle(env);
  assert.ok(panelShown(env));
  assert.equal(hEl.parentNode, byId(env, 'dp'), '面板開著時仍在 dialog 裡');
  dispatch(env, find(panelBody(env), 'tr'), 'pointerdown');
  assert.ok(panelShown(env), '點面板裡的字：面板還在');
  assert.deepEqual(closed, []);
  dispatch(env, dlg, 'pointerdown');
  assert.ok(!panelShown(env), '點 dialog 空白處：面板關');
  assert.deepEqual(closed, [], 'dialog 還在');
  atHome(env, hEl);
});

test('0.15.77 [2] 選取不在任何對話框裡：宿主留在 <html>、沒有 popover 屬性、沒呼叫 showPopover；關掉也不多記診斷', async () => {
  const env = makeEnv({ gmStore: paired(), page: dialogPage });
  const r = await sendBank(env);
  reply(r, 200, WORD);
  await settle(env);
  const hEl = host(env);
  atHome(env, hEl);
  assert.deepEqual(env.dom.pop.calls, []);
  fireWin(env, 'keydown', { key: 'Escape' });
  atHome(env, hEl);
  assert.deepEqual(hostActions(env), ['mount']);
});

test('0.15.77 [3] 認得的容器：<dialog open>、開著的 popover、aria-modal="true"、role="alertdialog"（大小寫不拘）；<dialog> 沒有 open、popover 沒開、aria-modal="false"、role="menu" 不算', () => {
  const yes = [
    ['<dialog open>', (h, p) => h('dialog', { open: '' }, p), 'dialog'],
    ['開著的 popover', (h, p) => { const d = h('div', { popover: 'auto' }, p); d._popOpen = true; return d; }, 'popover'],
    ['aria-modal="true"', (h, p) => h('div', { 'aria-modal': 'true' }, p), 'modal'],
    ['role="alertdialog"', (h, p) => h('div', { role: 'alertdialog' }, p), 'role'],
    ['role="Dialog"', (h, p) => h('section', { role: 'Dialog' }, p), 'role'],
  ];
  for (const [name, make, kind] of yes) {
    const env = makeEnv({ gmStore: paired(), page: boxPage(make) });
    mouseSelect(env, env.dom.refs.p, { text: 'bank' });
    assert.ok(iconShown(env), name);
    assert.equal(host(env).parentNode, env.dom.refs.p, name);
    assert.equal(env.by('sel-host').pop().kind, kind, name);
  }
  const no = [
    ['<dialog> 沒有 open', (h, p) => h('dialog', {}, p)],
    ['popover 沒開', (h, p) => h('div', { popover: 'auto' }, p)],
    ['aria-modal="false"', (h, p) => h('div', { 'aria-modal': 'false' }, p)],
    ['role="menu"', (h, p) => h('div', { role: 'menu' }, p)],
  ];
  for (const [name, make] of no) {
    const env = makeEnv({ gmStore: paired(), page: boxPage(make) });
    mouseSelect(env, env.dom.refs.p, { text: 'bank' });
    assert.ok(iconShown(env), name);
    atHome(env, host(env));
    assert.deepEqual(env.dom.pop.calls, [], name);
  }
});

test('0.15.77 [4] 巢狀：外層 role="dialog"、裡層 <dialog open> → 搬進最近的那一個（裡層）', () => {
  const env = makeEnv({ gmStore: paired(), page: boxPage((h, p, dom) => { const inner = h('dialog', { open: '' }, p); dom.inner = inner; return h('div', { role: 'dialog' }, h('div', {}, inner)); }) });
  mouseSelect(env, env.dom.refs.p, { text: 'bank' });
  assert.equal(host(env).parentNode, env.dom.refs.p);
  assert.equal(env.by('sel-host').pop().kind, 'dialog', '容器認的是最近的裡層');
});

const shadowDialogPage = boxPage((h, p, dom) => {
  const box = h('div', { role: 'dialog' });
  const sr = box.attachShadow({ mode: 'open' });
  sr.appendChild(h('slot', {}));
  sr.appendChild(h('div', {}, p));
  dom.sr = sr;
  return box;
});

test('0.15.77 [5] 選取在容器的 shadow tree 裡 → 宿主掛進那個 ShadowRoot；點圖示照常送出', async () => {
  const env = makeEnv({ gmStore: paired(), page: shadowDialogPage });
  mouseSelect(env, env.dom.refs.p, { text: 'bank' });
  const hEl = deepHost(env);
  assert.ok(hEl, '找得到宿主');
  assert.equal(hEl.parentNode, env.dom.refs.p, '掛在選取的元素裡（在容器的 shadow tree 裡）');
  assert.equal(hEl.getRootNode(), env.dom.sr);
  assert.equal(hEl.matches(':popover-open'), true);
  const iconEl = hEl._shadow.children.find((c) => c.classList.contains('icon'));
  assert.ok(iconEl.classList.contains('show'));
  for (const type of ['pointerdown', 'mousedown', 'mouseup', 'click']) dispatch(env, iconEl, type);
  reply(lastLive(env, '/api/settings'), 200, SETTINGS());
  await settle(env);
  assert.equal(selReqs(env).length, 1);
  const env2 = makeEnv({ gmStore: paired(), page: boxPage((h, p, dom) => {
    const box = h('div', { role: 'dialog' });
    dom.sr = box.attachShadow({ mode: 'open' });
    dom.sr.appendChild(h('a', { href: '/x' }, p));
    return box;
  }) });
  mouseSelect(env2, env2.dom.refs.p, { text: 'bank' });
  assert.equal(deepHost(env2).parentNode, env2.dom.sr, '掛進容器的 shadow root');
});

test('0.15.77 [6] 關掉（outside、esc、nav、collapsed、hidden）之後宿主回到 <html>、popover 屬性拿掉', async () => {
  const cases = [
    ['outside', (env) => dispatch(env, byId(env, 'p2'), 'pointerdown')],
    ['esc', (env) => fireWin(env, 'keydown', { key: 'Escape' })],
    ['nav', (env) => fireWin(env, 'popstate')],
    ['collapsed', (env) => collapse(env)],
    ['hidden', async (env) => {
      clickIcon(env);
      byId(env, 'dlg').css.display = 'none';
      reply(lastLive(env, '/api/settings'), 200, SETTINGS());
      await settle(env);
    }],
  ];
  for (const [why, act] of cases) {
    const env = makeEnv({ gmStore: paired(), page: dialogPage });
    mouseSelect(env, byId(env, 'dp'), { text: 'bank' });
    const hEl = host(env);
    assert.equal(hEl.parentNode, byId(env, 'dp'), why);
    await act(env);
    assert.equal(env.by('sel-close').pop().why, why);
    atHome(env, hEl);
    assert.equal(hostActions(env).pop(), 'back', why);
  }
});

test('0.15.77 [7] 容器被網站整個移除 → 下一次選字宿主回到 <html>、圖示照常、不算補回額度（之後仍可補回 3 次）', () => {
  for (const via of ['key', 'mouse']) {
    const env = makeEnv({ gmStore: paired(), page: dialogPage });
    keySelect(env, byId(env, 'dp'), { text: 'bank' });
    const hEl = host(env);
    assert.equal(hEl.parentNode, byId(env, 'dp'), via);
    byId(env, 'dlg').remove();
    if (via === 'key') keySelect(env, byId(env, 'p1'), { text: 'river' });
    else mouseSelect(env, byId(env, 'p1'), { text: 'river' });
    assert.ok(iconShown(env), via);
    atHome(env, hEl);
    assert.deepEqual(env.by('sel-host').filter((d) => d.action === 'evicted'), [{ action: 'evicted', banned: false }], via);
    for (let i = 0; i < 4; i++) {
      hEl.remove();
      collapse(env);
      mouseSelect(env, byId(env, 'p2'));
    }
    assert.deepEqual(env.by('sel-host').filter((d) => d.action === 'readd').map((d) => d.count), [1, 2, 3], via);
  }
});

test('0.15.77 [8] 只有宿主被網站從容器裡拿掉（容器還在）→ 回 <html>、這個容器之後不再搬進去、不算補回額度', () => {
  for (const via of ['key', 'mouse']) {
    const env = makeEnv({ gmStore: paired(), page: dialogPage });
    keySelect(env, byId(env, 'dp'), { text: 'bank' });
    const hEl = host(env);
    assert.equal(hEl.parentNode, byId(env, 'dp'), via);
    hEl.remove();
    if (via === 'key') keySelect(env, byId(env, 'dp'), { text: 'dialog' });
    else mouseSelect(env, byId(env, 'dp'), { text: 'dialog' });
    assert.ok(iconShown(env), via);
    atHome(env, hEl);
    assert.deepEqual(env.by('sel-host').filter((d) => d.action === 'evicted'), [{ action: 'evicted', banned: true }], via);
    collapse(env);
    mouseSelect(env, byId(env, 'dp'), { text: 'bank' });
    atHome(env, hEl);
    assert.equal(env.dom.pop.calls.length, 1, `${via}：這個父節點不再搬進去`);
    assert.ok(!hostActions(env).includes('readd'), via);
    collapse(env);
    mouseSelect(env, byId(env, 'dp2'), { text: 'river' });
    assert.equal(hEl.parentNode, byId(env, 'dp2'), via);
    collapse(env);
    mouseSelect(env, byId(env, 'ep'), { text: 'bank' });
    assert.equal(hEl.parentNode, byId(env, 'ep'), via);
  }
});

test('0.15.77 [9] 沒有 showPopover 的瀏覽器 → 不搬；showPopover 丟例外 → 回 <html>、不再搬進那個容器（別的容器照搬）', () => {
  const old = makeEnv({ gmStore: paired(), page: dialogPage });
  delete old.dom.El.prototype.showPopover;
  mouseSelect(old, byId(old, 'dp'), { text: 'bank' });
  assert.ok(iconShown(old));
  atHome(old, host(old));
  assert.deepEqual(hostActions(old), ['mount']);

  const env = makeEnv({ gmStore: paired(), page: dialogPage });
  mouseSelect(env, byId(env, 'dp'), { text: 'bank' });
  const hEl = host(env);
  assert.equal(hEl.parentNode, byId(env, 'dp'));
  env.dom.pop.throws = true;
  mouseSelect(env, byId(env, 'ep'), { text: 'bank' });
  assert.ok(iconShown(env));
  atHome(env, hEl);
  assert.deepEqual(hostActions(env), ['mount', 'into', 'back', 'refused']);
  env.dom.pop.throws = false;
  collapse(env);
  mouseSelect(env, byId(env, 'ep'), { text: 'bank' });
  atHome(env, hEl);
  assert.equal(env.dom.pop.calls.length, 2, '失敗過的容器不再試');
  collapse(env);
  mouseSelect(env, byId(env, 'dp'), { text: 'bank' });
  assert.equal(hEl.parentNode, byId(env, 'dp'), '別的容器照搬');
});

test('0.15.77 [10] 搬進去後沒被畫出來（選取在 SVG 的 <text> 裡：放進去的 div 不排進版面，getClientRects 空）→ 回 <html>、圖示照常、之後不再搬進去', () => {
  const page = (h, dom) => {
    articlePage(h, dom);
    const p = h('text', { id: 'st' }, 'The bank inside the svg text.');
    const box = h('div', { role: 'dialog' }, h('svg', {}, p));
    dom.body.appendChild(box);
    dom.refs = { box, p };
  };
  const env = makeEnv({ gmStore: paired(), page });
  mouseSelect(env, env.dom.refs.p, { text: 'bank' });
  assert.ok(iconShown(env));
  const hEl = host(env);
  atHome(env, hEl);
  assert.deepEqual(hostActions(env), ['mount', 'into', 'back']);
  collapse(env);
  mouseSelect(env, env.dom.refs.p, { text: 'bank' });
  atHome(env, hEl);
  assert.equal(env.dom.pop.calls.length, 1);
});

test('0.15.77 [11] 直接觸發（direct）、hover 觸發在對話框裡：面板出現時宿主已在對話框裡', async () => {
  const env = makeEnv({ gmStore: paired({ settingsCache: cacheOf({ selection: { trigger: 'direct' } }) }), page: dialogPage });
  mouseSelect(env, byId(env, 'dp'), { text: 'bank' });
  assert.ok(panelShown(env) && !iconShown(env));
  assert.equal(host(env).parentNode, byId(env, 'dp'));
  assert.equal(host(env).matches(':popover-open'), true);
  reply(settingsReqs(env)[0], 200, SETTINGS({ selection: { trigger: 'direct' } }));
  await settle(env);
  assert.equal(selReqs(env).length, 1);

  const hv = makeEnv({ gmStore: paired({ settingsCache: cacheOf({ selection: { trigger: 'hover' } }) }), page: dialogPage });
  mouseSelect(hv, byId(hv, 'dp'), { text: 'bank' });
  dispatch(hv, icon(hv), 'pointerenter');
  hv.clock.runTimers(300);
  assert.ok(panelShown(hv));
  assert.equal(host(hv).parentNode, byId(hv, 'dp'));
});

test('0.15.77 [12] 宿主在對話框裡時，網頁翻譯的掃描不把它當成新內容（不多送、不插譯文、不出錯）', async () => {
  const env = makeEnv({ gmStore: paired(), page: dialogPage });
  const ball = env.dom.document.getElementById('yakuru-ball');
  const ballEl = ball._shadow.children.find((c) => c.classList.contains('ball'));
  dispatch(env, ballEl, 'click');
  const bp = ball._shadow.children.find((c) => c.classList.contains('panel'));
  dispatch(env, [...bp.descendants()].find((c) => c.classList.contains('main')), 'click');
  reply(lastLive(env, '/api/settings'), 200, SETTINGS());
  await settle(env);
  const webReqs = () => env.requests.filter((x) => /\/translate\/webpage/.test(x.path));
  for (let i = 0; i < 20; i++) {
    const open = webReqs().filter((x) => !x.replied && !x.aborted);
    if (!open.length) break;
    for (const t of open) {
      if (/\/(?:submit|poll)$/.test(t.path)) reply(t, 404, { error: { code: 'NOT_FOUND', message: 'x' } });
      else reply(t, 200, { items: t.body.items.map((it) => ({ id: it.id, text: `譯:${it.text}` })) });
    }
    await settle(env);
  }
  const before = webReqs().length;
  assert.ok(env.dom.document.querySelectorAll('[data-imt-tr]').length > 1, '整頁翻譯做完了');
  keySelect(env, byId(env, 'dp'), { text: 'bank' });
  const hEl = host(env);
  assert.equal(hEl.parentNode, byId(env, 'dp'));
  await settle(env);
  env.clock.runTimers(1000);
  await settle(env);
  assert.equal(webReqs().length, before, '沒有多送');
  assert.equal(hEl.getAttribute('data-imt-tr'), null);
  const next = hEl.nextSibling;
  assert.ok(!next || next.getAttribute('data-imt-tr') === null, '宿主旁邊沒插譯文');
  assert.deepEqual(env.by('web-error'), []);
  assert.deepEqual(env.by('sel-error'), []);
});

test('0.15.77 [13] 宿主在容器的 shadow tree 裡、焦點在圖示上（document.activeElement 是外層宿主）：選取消失不收', () => {
  const env = makeEnv({ gmStore: paired(), page: shadowDialogPage });
  env.sel = rangeSel(env, env.dom.refs.p, { text: 'bank' });
  fireWin(env, 'keyup', { key: 'ArrowRight', shiftKey: true });
  const hEl = deepHost(env) || host(env);
  const iconEl = hEl._shadow.children.find((c) => c.classList.contains('icon'));
  assert.ok(iconEl.classList.contains('show'));
  if (hEl.getRootNode() === env.dom.sr) env.dom.sr.activeElement = hEl;
  env.dom.document.activeElement = env.dom.refs.box;
  collapse(env);
  assert.ok(iconEl.classList.contains('show'), '聚焦在圖示上：選取消失不收');
});

test('0.15.77 [14] 第一次搬就失敗（showPopover 丟例外）→ 回 <html>、沒有 popover 屬性、記成沒搬過（關掉不記 back）、那個容器不再試', () => {
  const env = makeEnv({ gmStore: paired(), page: dialogPage });
  env.dom.pop.throws = true;
  mouseSelect(env, byId(env, 'dp'), { text: 'bank' });
  assert.ok(iconShown(env));
  const hEl = host(env);
  atHome(env, hEl);
  assert.deepEqual(hostActions(env), ['mount', 'refused']);
  env.dom.pop.throws = false;
  fireWin(env, 'keydown', { key: 'Escape' });
  assert.deepEqual(hostActions(env), ['mount', 'refused'], '已經在 <html>：不記 back');
  mouseSelect(env, byId(env, 'dp'), { text: 'bank' });
  atHome(env, hEl);
  assert.equal(env.dom.pop.calls.length, 1);
});

test('0.15.77 [15] showPopover 沒丟例外但沒開（beforetoggle 被取消）→ 和丟例外一樣：回 <html>、不再試', () => {
  const env = makeEnv({ gmStore: paired(), page: dialogPage });
  env.dom.pop.refuse = true;
  mouseSelect(env, byId(env, 'dp'), { text: 'bank' });
  assert.ok(iconShown(env));
  const hEl = host(env);
  atHome(env, hEl);
  assert.deepEqual(hostActions(env), ['mount', 'refused']);
  env.dom.pop.refuse = false;
  collapse(env);
  mouseSelect(env, byId(env, 'dp'), { text: 'bank' });
  atHome(env, hEl);
  assert.equal(env.dom.pop.calls.length, 1);
});

test('0.15.77 [16] 已在同一個容器裡但 popover 被關掉了 → 下一次顯示圖示（換選取、捲動重新定位）會重新開，不沿用', () => {
  const env = makeEnv({ gmStore: paired(), page: dialogPage });
  keySelect(env, byId(env, 'dp'), { text: 'bank' });
  const hEl = host(env);
  assert.equal(hEl.matches(':popover-open'), true);
  hEl.hidePopover();
  keySelect(env, byId(env, 'dp'), { text: 'dialog' });
  assert.equal(hEl.parentNode, byId(env, 'dp'));
  assert.equal(hEl.matches(':popover-open'), true, '換選取：重新開');
  assert.equal(env.dom.pop.calls.length, 2);
  hEl.hidePopover();
  fireWin(env, 'scroll');
  assert.equal(hEl.matches(':popover-open'), true, '捲動重新定位：重新開');
  assert.equal(env.dom.pop.calls.length, 3);
  fireWin(env, 'scroll');
  assert.equal(env.dom.pop.calls.length, 3, '開著的時候不重開');
});

test('0.15.77 [17] closed shadow root 後面的不搬（選取在容器的 closed shadow tree 裡、或容器本身在 closed shadow root 裡）；open shadow root 照搬、點圖示照常；假 DOM 的 composedPath 照真實規則', async () => {
  const closedIn = boxPage((h, p) => {
    const box = h('div', { role: 'dialog' });
    box.attachShadow({ mode: 'closed' }).appendChild(h('div', {}, p));
    return box;
  });
  const closedOut = boxPage((h, p) => {
    const comp = h('x-comp', {});
    comp.attachShadow({ mode: 'closed' }).appendChild(h('div', { role: 'dialog' }, p));
    return comp;
  });
  for (const [name, page] of [['選取在 closed shadow tree 裡', closedIn], ['容器在 closed shadow root 裡', closedOut]]) {
    const env = makeEnv({ gmStore: paired(), page });
    mouseSelect(env, env.dom.refs.p, { text: 'bank' });
    assert.ok(iconShown(env), name);
    atHome(env, host(env));
    assert.deepEqual(env.dom.pop.calls, [], name);
  }
  const fx = makeEnv({ gmStore: paired(), page: closedIn });
  let got = null;
  fx.win.addEventListener('pointerdown', (e) => { got = { path: e.composedPath(), target: e.target }; }, true);
  dispatch(fx, fx.dom.refs.p, 'pointerdown');
  assert.ok(!got.path.includes(fx.dom.refs.p), 'closed root 裡的節點不在路徑上');
  assert.equal(got.target, fx.dom.refs.box, 'target 是外層宿主');
  assert.ok(got.path.includes(fx.dom.refs.box));
  const openOut = boxPage((h, p, dom) => {
    const comp = h('x-comp', {});
    const dlg = h('div', { role: 'dialog' }, p);
    comp.attachShadow({ mode: 'open' }).appendChild(dlg);
    dom.dlg = dlg;
    return comp;
  });
  const env = makeEnv({ gmStore: paired(), page: openOut });
  mouseSelect(env, env.dom.refs.p, { text: 'bank' });
  const hEl = deepHost(env) || host(env);
  assert.equal(hEl.parentNode, env.dom.refs.p, 'open shadow root 裡的容器照搬（掛在選取的元素裡）');
  const iconEl = hEl._shadow.children.find((c) => c.classList.contains('icon'));
  let path = null;
  env.win.addEventListener('pointerdown', (e) => { path = e.composedPath(); }, true);
  for (const type of ['pointerdown', 'mousedown', 'mouseup', 'click']) dispatch(env, iconEl, type);
  assert.ok(path.includes(env.dom.dlg) && path.includes(hEl) && !path.includes(iconEl));
  assert.deepEqual(env.by('sel-close'), [], '點圖示沒被當成點外面');
  assert.equal(settingsReqs(env).length, 1, '點圖示照常讀設定');
});

test('0.15.77 [18] Headless UI 的結構（[role=dialog] 外層 > 包一層 > panel > p）：宿主掛在 p 裡、不掛外層；網站「點在 panel 外面就關」不觸發', async () => {
  const page = (h, dom) => {
    articlePage(h, dom);
    const p = h('p', { id: 'hp' }, 'The bank inside the panel.');
    const panel = h('div', { id: 'panel' }, p);
    const outer = h('div', { role: 'dialog', id: 'outer' }, h('div', { id: 'wrap' }, panel));
    dom.body.appendChild(outer);
  };
  const env = makeEnv({ gmStore: paired(), page });
  const panelEl = byId(env, 'panel');
  const closed = closesOnOutside(env, panelEl);
  mouseSelect(env, byId(env, 'hp'), { text: 'bank' });
  const hEl = host(env);
  assert.equal(hEl.parentNode, byId(env, 'hp'), '掛在選取的元素裡');
  assert.equal(env.by('sel-host').pop().kind, 'role');
  clickIcon(env);
  assert.deepEqual(closed, [], 'panel 沒被關');
  reply(lastLive(env, '/api/settings'), 200, SETTINGS());
  await settle(env);
  assert.equal(selReqs(env).length, 1);
});

test('0.15.77 [19] 選取在 a[href] 裡 → 掛在連結的上一層；連結外面還有 cursor:pointer 的卡片 → 掛在卡片的上一層；一路到容器都是可點的 → 掛在容器', () => {
  const cases = [
    ['連結', (h, p, dom) => { dom.want = h('p', {}, h('a', { href: '/x' }, p)); return h('div', { role: 'dialog' }, dom.want); }],
    ['可點的卡片', (h, p, dom) => {
      dom.want = h('section', {}, h('div', { css: { cursor: 'pointer' } }, h('div', {}, h('a', { href: '/x' }, p))));
      return h('div', { role: 'dialog' }, dom.want);
    }],
    ['一路到容器都可點', (h, p, dom) => { dom.want = h('div', { role: 'dialog' }, h('button', {}, p)); return dom.want; }],
    ['<a> 沒有 href 不算', (h, p, dom) => { const a = h('a', {}, p); dom.want = p; return h('div', { role: 'dialog' }, a); }],
  ];
  for (const [name, make] of cases) {
    const env = makeEnv({ gmStore: paired(), page: boxPage(make) });
    mouseSelect(env, env.dom.refs.p, { text: 'bank' });
    assert.equal(host(env).parentNode, env.dom.want, name);
  }
});

test('0.15.77 [20] 會有動作的元素：role="button"、onclick、<label>、<summary> → 掛在它的上一層', () => {
  const cases = [
    ['role=button', (h, p) => h('div', { role: 'button' }, p)],
    ['onclick', (h, p) => h('div', { onclick: 'go()' }, p)],
    ['label', (h, p) => h('label', {}, p)],
    ['summary', (h, p) => h('details', { open: '' }, h('summary', {}, p))],
  ];
  for (const [name, make] of cases) {
    const env = makeEnv({ gmStore: paired(), page: boxPage((h, p, dom) => { dom.want = h('div', { id: 'wrap' }, make(h, p)); return h('div', { role: 'dialog' }, dom.want); }) });
    mouseSelect(env, env.dom.refs.p, { text: 'bank' });
    const want = name === 'summary' ? env.dom.want.children[0] : env.dom.want;
    assert.equal(host(env).parentNode, want, name);
  }
});

test('0.15.77 [21] 同一個對話框裡換一段選字 → 宿主跟著搬到新的那一段（重新開 popover）', () => {
  const env = makeEnv({ gmStore: paired(), page: dialogPage });
  keySelect(env, byId(env, 'dp'), { text: 'bank' });
  const hEl = host(env);
  assert.equal(hEl.parentNode, byId(env, 'dp'));
  keySelect(env, byId(env, 'dp2'), { text: 'river' });
  assert.ok(iconShown(env));
  assert.equal(hEl.parentNode, byId(env, 'dp2'), '跟著搬到新的那一段');
  assert.equal(hEl.matches(':popover-open'), true);
  assert.equal(env.dom.pop.calls.length, 2);
  assert.ok(!byId(env, 'dp').childNodes.includes(hEl), '舊的那段不留宿主');
});

test('0.15.77 [22] 選取的段落／對話框上網頁自己掛的 click 處理（addEventListener、指定 onclick 屬性）：點圖示、點「複製譯文」都不會呼叫到', async () => {
  for (const via of ['addEventListener', 'onclick']) {
    const env = makeEnv({ gmStore: paired(), page: dialogPage, clipboard: { writeText: () => Promise.resolve() } });
    const hits = [];
    for (const id of ['dp', 'dlg']) {
      const fn = (e) => hits.push([id, e.type]);
      if (via === 'onclick') byId(env, id).onclick = fn;
      else byId(env, id).addEventListener('click', fn);
    }
    mouseSelect(env, byId(env, 'dp'), { text: 'bank' });
    assert.equal(host(env).parentNode, byId(env, 'dp'), via);
    clickIcon(env);
    assert.deepEqual(hits, [], `${via}：點圖示`);
    assert.equal(settingsReqs(env).length, 1, `${via}：圖示自己照常動作`);
    reply(lastLive(env, '/api/settings'), 200, SETTINGS());
    await settle(env);
    reply(selReqs(env)[0], 200, WORD);
    await settle(env);
    clickCopy(env);
    await settle(env);
    assert.deepEqual(hits, [], `${via}：點複製譯文`);
    assert.deepEqual(env.by('sel-copy').map((d) => d.ok), [true], `${via}：複製照常`);
    dispatch(env, byId(env, 'dp'), 'click');
    assert.deepEqual(hits, [['dp', 'click'], ['dlg', 'click']], via);
  }
});

test('0.15.77 [23] 宿主在對話框裡：document 上捕獲階段的 click 監聽仍收得到圖示的點擊，composedPath 含對話框容器', () => {
  const env = makeEnv({ gmStore: paired(), page: dialogPage });
  const got = [];
  env.dom.document.addEventListener('click', (e) => got.push(e.composedPath().includes(byId(env, 'dlg'))), true);
  mouseSelect(env, byId(env, 'dp'), { text: 'bank' });
  assert.equal(host(env).parentNode, byId(env, 'dp'));
  clickIcon(env);
  assert.deepEqual(got, [true]);
});

test('0.15.77 [24] 宿主在 <html> 底下（不在對話框裡）：document 上冒泡階段的 click 監聽仍收得到圖示的點擊（行為不變）', () => {
  const env = makeEnv({ gmStore: paired(), page: dialogPage });
  const got = [];
  env.dom.document.addEventListener('click', (e) => got.push(e.type));
  mouseSelect(env, byId(env, 'p1'), { text: 'bank' });
  assert.equal(host(env).parentNode, env.dom.html);
  clickIcon(env);
  assert.deepEqual(got, ['click']);
  assert.equal(settingsReqs(env).length, 1);
});

test('反白送 pageTitle（plans/yakuru-work-terms.md）：頁面標題整理後（去未讀數、最長 200 字）一起送；沒有標題就不帶這個鍵；標題不進 log', async () => {
  const env = makeEnv({ gmStore: paired() });
  env.dom.document.title = ' (3)  QZTITLE\n No Way Home ';
  assert.equal((await sendBank(env)).body.pageTitle, 'QZTITLE No Way Home');
  noLeak(env, 'QZTITLE');
  const long = makeEnv({ gmStore: paired() });
  long.dom.document.title = 'あ'.repeat(900);
  assert.equal((await sendBank(long)).body.pageTitle.length, 200);
  const none = makeEnv({ gmStore: paired() });
  none.dom.document.title = '   ';
  assert.ok(!('pageTitle' in (await sendBank(none)).body));
});

test('API 額度提示：反白的回應帶 X-Yakuru-Notice → 網頁上跳一次提示；頁面不可見時不領（plans/yakuru-api-credit.md）', async () => {
  const noticeTexts = (env) => {
    const n = env.dom.document.getElementById('yakuru-notice');
    return n ? findAll(n._shadow, 'toast').map((e) => e.textContent) : [];
  };
  const env = makeEnv({ gmStore: paired() });
  env.dom.document.visibilityState = 'visible';
  const r = await sendBank(env);
  assert.equal(r.opts.headers['X-Yakuru-Caps'], 'credit-notice');
  reply(r, 200, WORD, 'X-Yakuru-Notice: credit-exhausted\r\n');
  await settle(env);
  assert.deepEqual(noticeTexts(env), [us.t('creditExhausted', 'en')]);
  assert.equal(panelShown(env), true, '反白結果照常');

  const hidden = makeEnv({ gmStore: paired() });
  hidden.dom.document.visibilityState = 'hidden';
  assert.equal('X-Yakuru-Caps' in (await sendBank(hidden)).opts.headers, false);
});

test('GPT 沒有逐段顯示：讀到設定後等待提示寫「GPT 會整批翻完再顯示」；其他模型照舊；暫時改用時寫 GPT（plans/yakuru-other-ai.md）', async () => {
  const go = async (model) => {
    const env = makeEnv({ gmStore: paired() });
    mouseSelect(env, byId(env, 'p1'), { text: 'bank' });
    clickIcon(env);
    const s = SETTINGS();
    s.settings.models = { selection: model };
    reply(settingsReqs(env)[0], 200, s);
    await settle(env);
    return env;
  };
  const gpt = await go('gpt-astra');
  assert.equal(find(panelBody(gpt), 'loading').textContent, us.t('selLoadingGpt', 'en'));
  for (const m of ['haiku', 'gemini-helium']) assert.equal(find(panelBody(await go(m)), 'loading').textContent, 'Translating…', m);
  const r = selReqs(gpt)[0] || gpt.requests[gpt.requests.length - 1];
  assert.ok(r.path.startsWith(SEL_PATH), r.path);
});

function tripleDom(env) {
  const p1 = byId(env, 'p1');
  const p2 = byId(env, 'p2');
  const text = p1.childNodes[0];
  const nextText = p2.childNodes[0];
  text.box = { left: 640, right: 850, top: 74, bottom: 94, width: 210, height: 20 };
  nextText.box = { left: 900, right: 1037, top: 440, bottom: 460, width: 137, height: 20 };
  return { p1, p2, text, nextText, main: p1.parentNode };
}

function textsIn(root) {
  if (root.nodeType === 3) return [root];
  return root.childNodes.flatMap(textsIn);
}

function fakeRange(env, root, start, startOffset, end, endOffset, { strayWidth = 137, calls = [] } = {}) {
  const order = [];
  (function walk(n) { order.push(n); for (const c of n.childNodes) walk(c); }(root));
  const after = (n) => { let x = n; while (x.childNodes.length) x = x.childNodes[x.childNodes.length - 1]; return order.indexOf(x) + 1; };
  const point = (n, o) => {
    if (n.nodeType === 3) return order.indexOf(n) + o / (n.nodeValue.length + 1);
    return (o < n.childNodes.length ? order.indexOf(n.childNodes[o]) : after(n)) - 0.001;
  };
  const make = (sc, so, ec, eo, original) => ({
    startContainer: sc, startOffset: so, endContainer: ec, endOffset: eo,
    get commonAncestorContainer() {
      let n = this.startContainer;
      while (!insideOf(this.endContainer, n)) n = n.parentNode;
      return n;
    },
    get collapsed() { return this.startContainer === this.endContainer && this.startOffset === this.endOffset; },
    cloneRange() { return make(this.startContainer, this.startOffset, this.endContainer, this.endOffset, false); },
    setStart(n, o) {
      assert.ok(!original, '不可改動使用者的選取');
      this.startContainer = n; this.startOffset = o;
      if (point(n, o) > point(this.endContainer, this.endOffset)) { this.endContainer = n; this.endOffset = o; }
    },
    setEnd(n, o) {
      assert.ok(!original, '不可改動使用者的選取');
      calls.push([n, o]);
      this.endContainer = n; this.endOffset = o;
      if (point(n, o) < point(this.startContainer, this.startOffset)) { this.startContainer = n; this.startOffset = o; }
    },
    getClientRects() {
      const a = point(this.startContainer, this.startOffset);
      const b = point(this.endContainer, this.endOffset);
      const out = [];
      for (const t of textsIn(root)) {
        const i = order.indexOf(t);
        if (t.box && Math.max(a, i) < Math.min(b, i + t.nodeValue.length / (t.nodeValue.length + 1))) out.push({ ...t.box });
      }
      if (this.endOffset === 0 && !this.collapsed) {
        const next = textsIn(this.endContainer).find((t) => t.box);
        if (next) out.push({ ...next.box, width: strayWidth, right: next.box.left + strayWidth });
      }
      return out;
    },
    getBoundingClientRect() {
      const list = this.getClientRects();
      if (!list.length) return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
      const left = Math.min(...list.map((r) => r.left));
      const top = Math.min(...list.map((r) => r.top));
      const right = Math.max(...list.map((r) => r.right));
      const bottom = Math.max(...list.map((r) => r.bottom));
      return { left, top, right, bottom, width: right - left, height: bottom - top };
    },
  });
  return make(start, startOffset, end, endOffset, true);
}

function selectRange(env, el, range, text = 'bank') {
  env.sel = { isCollapsed: false, rangeCount: 1, toString: () => text, getRangeAt: () => range };
  fireDoc(env, 'selectionchange');
  dispatch(env, el, 'mouseup');
}

const posOf = (el) => [el.style.props.left, el.style.props.top];

function measured(range, el, env) {
  selectRange(env, el, range);
  const iconAt = posOf(icon(env));
  clickIcon(env);
  return { iconAt, panelAt: posOf(panel(env)) };
}

const AT_SELECTED = { iconAt: ['852px', '96px'], panelAt: ['640px', '100px'] };

test('三連點：結尾在下一塊 offset 0 → 圖示放在選到的字尾、浮層量的範圍不含下一塊（多出的方框整塊或寬 0 都一樣）', () => {
  for (const strayWidth of [137, 0]) {
    const env = makeEnv({ gmStore: paired() });
    const d = tripleDom(env);
    const calls = [];
    const range = fakeRange(env, d.main, d.text, 0, d.p2, 0, { strayWidth, calls });
    assert.deepEqual(measured(range, d.p1, env), AT_SELECTED);
    assert.ok(calls.length > 0);
    assert.equal(range.endContainer, d.p2);
    assert.equal(range.endOffset, 0);
  }
});

test('結尾在元素節點上（前面夾空白節點、display:none 的字）→ 退回最後一段看得到的字', () => {
  const env = makeEnv({ gmStore: paired() });
  const d = tripleDom(env);
  d.main.insertBefore(new env.dom.Text('\n  '), d.p2);
  d.main.insertBefore(env.h('span', {}, 'hidden words'), d.p2);
  const range = fakeRange(env, d.main, d.text, 0, d.p2, 0);
  assert.deepEqual(measured(range, d.p1, env), AT_SELECTED);
});

test('跨多段選取、結尾在下一塊開頭 → 圖示在最後一段有字的地方、浮層量整個有字的範圍', () => {
  const env = makeEnv({ gmStore: paired() });
  const d = tripleDom(env);
  d.nextText.box = { left: 100, right: 300, top: 200, bottom: 220, width: 200, height: 20 };
  const p3 = byId(env, 'zh');
  p3.childNodes[0].box = { left: 900, right: 1037, top: 440, bottom: 460, width: 137, height: 20 };
  const range = fakeRange(env, d.main, d.text, 0, p3, 0);
  assert.deepEqual(measured(range, d.p1, env), { iconAt: ['302px', '222px'], panelAt: ['100px', '226px'] });
});

test('結尾在文字中間（一般拖曳選字）：位置照舊、不建副本', () => {
  const env = makeEnv({ gmStore: paired() });
  const d = tripleDom(env);
  const range = fakeRange(env, d.main, d.text, 0, d.text, 8);
  range.cloneRange = () => assert.fail('不該建副本');
  assert.deepEqual(measured(range, d.p1, env), AT_SELECTED);
});

function modalPage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  dom.body.appendChild(h('main', {},
    h('button', { id: 'launch' }, 'Launch the bank demo modal'),
    h('div', { id: 'modal', role: 'dialog', lang: 'fr' },
      h('p', { id: 'mp' }, 'The bank inside the modal.'),
      h('button', { id: 'close' }, 'Close')),
    h('button', { id: 'launch2' }, 'Launch the centered bank modal'),
    h('pre', { id: 'pre' }, 'const bank = 1;')));
}

function modalEnv(prop = 'userSelect', value = 'none') {
  const env = makeEnv({ gmStore: paired(), page: modalPage });
  const box = (id, left, top) => { byId(env, id).childNodes[0].box = { left, right: left + 210, top, bottom: top + 20, width: 210, height: 20 }; };
  box('mp', 640, 74);
  box('close', 700, 140);
  box('launch2', 300, 440);
  box('pre', 300, 500);
  if (prop) for (const id of ['launch', 'close', 'launch2']) byId(env, id).css[prop] = value;
  const text = byId(env, 'mp').childNodes[0];
  const rangeTo = (end, offset) => fakeRange(env, env.dom.body, text, 0, end, offset);
  return { env, mp: byId(env, 'mp'), toPre: () => rangeTo(byId(env, 'pre'), 0), toButton: () => rangeTo(byId(env, 'launch2').childNodes[0], 25) };
}

test('三連點小視窗內文、結尾在視窗外的 <pre> offset 0 → 往回找時跳過不能選的按鈕文字（user-select、-webkit-user-select）', () => {
  for (const prop of ['userSelect', 'webkitUserSelect']) {
    const m = modalEnv(prop);
    assert.deepEqual(measured(m.toPre(), m.mp, m.env), AT_SELECTED, prop);
  }
});

test('三連點小視窗內文、結尾落在視窗外不能選的按鈕文字中間 → 圖示仍在選到的字尾', () => {
  for (const prop of ['userSelect', 'webkitUserSelect']) {
    const m = modalEnv(prop);
    assert.deepEqual(measured(m.toButton(), m.mp, m.env), AT_SELECTED, prop);
  }
});

test('結尾落在能選的按鈕文字中間 → 照舊以那個結尾為準', () => {
  const m = modalEnv('');
  assert.deepEqual(measured(m.toButton(), m.mp, m.env).iconAt, ['512px', '462px']);
});

test('選取結尾跑出小視窗：宿主仍搬進選到的字所在的小視窗，捲動重新定位、點圖示後都還在裡面、小視窗不被當成點外面', () => {
  for (const end of ['toPre', 'toButton']) {
    const m = modalEnv();
    const { env } = m;
    const dlg = byId(env, 'modal');
    const closed = closesOnOutside(env, dlg);
    selectRange(env, m.mp, m[end]());
    const hEl = host(env);
    assert.equal(hEl.parentNode, m.mp, end);
    fireWin(env, 'scroll');
    assert.equal(hEl.parentNode, m.mp, `${end} 捲動後`);
    clickIcon(env);
    assert.ok(panelShown(env), end);
    assert.equal(hEl.parentNode, m.mp, `${end} 面板`);
    assert.deepEqual(closed, [], end);
    assert.deepEqual(env.by('sel-host'), [{ action: 'mount' }, { action: 'into', kind: 'role' }], end);
  }
});

test('面板在小視窗裡（可能落在原選取範圍內）：譯文不跟著被塗成選取色；在譯文上按下就能選；不在小視窗裡的面板照舊', () => {
  const m = modalEnv();
  selectRange(m.env, m.mp, m.toPre());
  clickIcon(m.env);
  const style = panel(m.env).style;
  assert.equal(style.getPropertyValue('user-select'), 'none');
  let cleared = 0;
  m.env.sel.removeAllRanges = () => { cleared++; };
  dispatch(m.env, copyBtn(m.env), 'pointerdown');
  assert.equal(style.getPropertyValue('user-select'), 'none', '按複製鈕不改');
  assert.equal(cleared, 0);
  dispatch(m.env, panelBody(m.env), 'pointerdown');
  dispatch(m.env, panelBody(m.env), 'pointerdown');
  assert.equal(cleared, 1, '第一次按下放掉網頁上的選取，之後不清掉在譯文上選的字');
  assert.equal(style.getPropertyValue('user-select'), '');
  assert.ok(panelShown(m.env));

  const plain = makeEnv({ gmStore: paired() });
  mouseSelect(plain, byId(plain, 'p1'), { text: 'bank' });
  clickIcon(plain);
  assert.equal(panel(plain).style.getPropertyValue('user-select'), '');
});

test('選取結尾跑出小視窗：送翻的文字與前後文和修正終點前一樣（前後文仍取自原本的選取範圍）', async () => {
  for (const end of ['toPre', 'toButton']) {
    const m = modalEnv();
    const { env } = m;
    selectRange(env, m.mp, m[end](), 'The bank inside the modal.');
    fireWin(env, 'scroll');
    clickIcon(env);
    reply(lastLive(env, '/api/settings'), 200, SETTINGS());
    await settle(env);
    const { text, context } = lastLive(env, SEL_PATH).body;
    assert.equal(text, 'The bank inside the modal.');
    assert.equal(context, 'Launch the bank demo modalThe bank inside the modal.CloseLaunch the centered bank modalconst bank = 1;', end);
  }
});

test('選取結尾跑出小視窗：同語言判斷用選到的字所在元素的 lang，不用外層的', () => {
  const m = modalEnv();
  m.env.dom.html.setAttribute('lang', 'zh-TW');
  byId(m.env, 'modal').setAttribute('lang', 'ja');
  selectRange(m.env, m.mp, m.toPre(), '勉強');
  assert.ok(iconShown(m.env));
});

test('退回原量法：cloneRange 丟例外、沒有文字節點、往回超過上限、選取開頭之後沒有字', () => {
  const stray = { iconAt: ['1039px', '462px'], panelAt: ['640px', '466px'] };
  const thrown = makeEnv({ gmStore: paired() });
  const a = tripleDom(thrown);
  const r1 = fakeRange(thrown, a.main, a.text, 0, a.p2, 0);
  r1.cloneRange = () => { throw new Error('cloneRange'); };
  assert.deepEqual(measured(r1, a.p1, thrown), stray);

  const far = makeEnv({ gmStore: paired() });
  const b = tripleDom(far);
  for (let i = 0; i < 600; i++) b.main.insertBefore(new far.dom.Text(' '), b.p2);
  assert.deepEqual(measured(fakeRange(far, b.main, b.text, 0, b.p2, 0), b.p1, far), stray);

  const noText = { iconAt: ['1039px', '462px'], panelAt: ['900px', '466px'] };
  for (const startOffset of [1, 0]) {
    const env = makeEnv({ gmStore: paired() });
    const c = tripleDom(env);
    if (startOffset === 0) c.p1.appendChild(env.h('img'));
    const range = startOffset === 0
      ? fakeRange(env, c.main, c.p1, 1, c.p2, 0)
      : fakeRange(env, c.main, c.text, c.text.nodeValue.length, c.p2, 0);
    assert.deepEqual(measured(range, c.p1, env), noText);
  }
});

test('輸入框提示、寫作、圖片的宿主搬進搬出小視窗時，網頁翻譯不把它們當新內容（plans/yakuru-hosts-in-dialogs.md 步驟 5）', async () => {
  const env = makeEnv({ gmStore: paired(), page: (h, dom) => { dialogPage(h, dom); dom.document.querySelector('main').appendChild(dom.document.getElementById('dlg')); } });
  env.ctx.IntersectionObserver = class {
    constructor(cb) { this.cb = cb; }
    observe(el) { queueMicrotask(() => this.cb([{ target: el, isIntersecting: true, intersectionRatio: 1, boundingClientRect: el.getBoundingClientRect() }], this)); }
    unobserve() {}
    disconnect() {}
  };
  const ball = byId(env, 'yakuru-ball');
  dispatch(env, ball._shadow.children.find((c) => c.classList.contains('ball')), 'click');
  dispatch(env, find(ball._shadow, 'main'), 'click');
  reply(lastLive(env, '/api/settings'), 200, SETTINGS());
  const web = () => env.requests.filter((r) => /\/translate\/webpage/.test(r.path));
  const answer = async () => {
    for (let i = 0; i < 12; i++) {
      await settle(env);
      env.clock.runTimers(1000);
      await settle(env, 1);
      for (const r of web().filter((x) => !x.replied && !x.aborted)) {
        if (/\/(?:submit|poll)$/.test(r.path)) reply(r, 404, { error: { code: 'NOT_FOUND', message: 'x' } });
        else reply(r, 200, { items: r.body.items.map((it) => ({ id: it.id, text: `譯:${it.text}` })) });
      }
    }
  };
  await answer();
  assert.ok(env.dom.document.querySelectorAll('[data-imt-tr]').length > 1, '整頁翻譯做完了');
  assert.ok([...byId(env, 'dlg').descendants()].some((e) => e.getAttribute('data-imt-tr') !== null), '小視窗裡的字也翻了');
  const before = web().length;
  for (const id of ['yakuru-input', 'yakuru-write', 'yakuru-image']) {
    const hEl = env.h('div', { id }, 'Words inside our own panel.');
    env.dom.html.appendChild(hEl);
    byId(env, 'dp').appendChild(hEl);
    hEl.setAttribute('popover', 'manual');
    hEl.showPopover();
    await answer();
    env.dom.html.appendChild(hEl);
    await answer();
    assert.equal(web().length, before, `${id}：沒有多送`);
    assert.equal(hEl.querySelectorAll('[data-imt-tr]').length, 0, id);
  }
  const other = env.h('div', { id: 'site-new' }, env.h('p', {}, 'Fresh words from the site itself.'));
  byId(env, 'dlg').appendChild(other);
  await answer();
  assert.ok(web().length > before, '對照：網站自己加的內容會送');
  assert.deepEqual(env.by('web-error'), []);
});
